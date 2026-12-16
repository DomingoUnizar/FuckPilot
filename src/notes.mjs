// "Notes for my human": small, persistent todos for things that genuinely need the user.
// Two ways in: an agent asks for help through the MCP tool (mode "agent"), or FuckPilot stops
// pushing because a blocker is objectively human-only / more intervention has no value (mode "auto").
// Notes are grouped by agent, deduped per issue, and closed again when the issue clears or the human replies.
import { newId, oneLine, sha1 } from './util.mjs';
import { scrub } from './privacy.mjs';
import { cancelWaitingLocked } from './queue-cancel.mjs';
import { ADAPTER_NAMES } from './catalog.mjs';

export const HUMAN_NOTE_POLICIES = new Set(['rework_budget', 'no_new_evidence']);
export const HUMAN_BLOCKER_KINDS = new Set(['approval', 'login', 'quota', 'access', 'ssh', 'disk', 'readonly', 'policy']);
export const MAX_HUMAN_NOTES = 200;
// Lightweight abuse brake for the MCP tool: one open ask per session, and at most this many new
// agent notes per session per hour. No semantic judging of what counts as a "real" blocker.
export const MAX_AGENT_NOTES_PER_HOUR = 6;

const cleanLine = (value, max = 160) => oneLine(scrub(String(value ?? '')), max);
const cleanBody = (value, max = 1200) => {
  const text = scrub(String(value ?? '')).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

export function humanNoteKey(dedupe) {
  return sha1('human-note:' + String(dedupe || '')).slice(0, 20);
}

export function humanNotes(state) {
  if (!Array.isArray(state.humanNotes)) state.humanNotes = [];
  return state.humanNotes;
}

function adapterOf(sessionKey, session, fallback = '') {
  return session?.adapter || fallback || (String(sessionKey || '').includes(':') ? String(sessionKey).split(':')[0] : '');
}

function agentOf(sessionKey, session, fallback = '') {
  const adapter = adapterOf(sessionKey, session, fallback);
  return cleanLine(session?.agentName || ADAPTER_NAMES[adapter] || adapter || 'Agent', 80);
}

function pruneClosed(notes) {
  const closed = notes.filter((n) => n.status !== 'open').sort((a, b) => (a.resolvedAt || a.updatedAt || 0) - (b.resolvedAt || b.updatedAt || 0));
  while (notes.length > MAX_HUMAN_NOTES && closed.length) {
    const old = closed.shift();
    const i = notes.indexOf(old);
    if (i >= 0) notes.splice(i, 1);
  }
}

/**
 * Create a note, or fold a repeated sighting into the existing one with the same dedupe key.
 * A closed note stays closed (checking a todo off should not be undone by the next poll of the same issue).
 */
export function upsertHumanNote(state, input, now = Date.now()) {
  const notes = humanNotes(state);
  const dedupe = String(input.dedupeKey || input.key || input.title || '');
  const key = humanNoteKey(dedupe);
  const existing = notes.find((n) => n.key === key);
  if (existing) {
    existing.lastSeenAt = now;
    existing.occurrences = (existing.occurrences || 1) + 1;
    if (existing.status === 'open') {
      existing.updatedAt = now;
      for (const field of ['title', 'detail', 'summary', 'operation', 'blockerKind', 'policy', 'rule', 'roasts', 'anchor']) {
        if (input[field] !== undefined && input[field] !== null) existing[field] = input[field];
      }
    }
    return { note: existing, created: false };
  }
  const note = {
    id: newId('n'),
    key,
    status: 'open',
    mode: input.mode === 'agent' ? 'agent' : 'auto',
    kind: input.kind || (input.mode === 'agent' ? 'request' : 'stalled'),
    rule: input.rule || input.policy || input.kind || '',
    policy: input.policy || '',
    agentName: input.agentName || 'Agent',
    adapter: input.adapter || '',
    model: input.model || '',
    sessionKey: input.sessionKey || '',
    title: input.title || '',
    detail: input.detail || '',
    summary: input.summary || '',
    operation: input.operation || '',
    blockerKind: input.blockerKind || '',
    anchor: input.anchor || '',
    roasts: Number.isFinite(Number(input.roasts)) ? Number(input.roasts) : null,
    createdAt: now,
    updatedAt: now,
    lastSeenAt: now,
    occurrences: 1,
    resolvedAt: null,
    resolvedBy: '',
    resolution: '',
  };
  notes.push(note);
  pruneClosed(notes);
  return { note, created: true };
}

export function findHumanNote(state, id) {
  return humanNotes(state).find((n) => n.id === id) || null;
}

/** A blocker observed by the automatic supervision path. Only human-solvable kinds get a note. */
export function upsertBlockerNote(state, sessionKey, session, blocker, now = Date.now()) {
  if (!blocker || !HUMAN_BLOCKER_KINDS.has(blocker.kind)) return null;
  const rev = session?.blockRevision || 0;
  return upsertHumanNote(state, {
    dedupeKey: `blocker|${sessionKey}|${blocker.kind}|${blocker.key || blocker.operation || ''}|${rev}`,
    mode: 'auto',
    kind: 'blocker',
    rule: 'blocker',
    agentName: agentOf(sessionKey, session),
    adapter: adapterOf(sessionKey, session),
    model: session?.model || '',
    sessionKey,
    blockerKind: blocker.kind,
    operation: cleanLine(blocker.operation || '', 160),
  }, now);
}

export function resolveBlockerNotes(state, sessionKey, resolution = 'cleared', now = Date.now()) {
  let resolved = 0;
  for (const n of humanNotes(state)) {
    if (n.status !== 'open' || n.kind !== 'blocker' || n.sessionKey !== sessionKey) continue;
    n.status = 'resolved';
    n.resolvedBy = 'auto';
    n.resolution = resolution;
    n.resolvedAt = now;
    n.updatedAt = now;
    resolved++;
  }
  return resolved;
}

/**
 * FuckPilot stops pushing for this issue: make the note and put the session on hold until a
 * human replies or checks the note off. Any queued roast for the session is dropped.
 */
export function upsertEscalationNote(state, sessionKey, session, input, now = Date.now()) {
  const rule = input.rule || input.policy || 'stalled';
  const anchor = input.anchor || 'turn';
  const { note, created } = upsertHumanNote(state, {
    dedupeKey: `escalation|${sessionKey}|${rule}|${anchor}`,
    mode: 'auto',
    kind: rule === 'awaiting_human' ? 'awaiting_human' : 'stalled',
    rule,
    policy: input.policy || (rule === 'awaiting_human' ? '' : rule),
    agentName: agentOf(sessionKey, session),
    adapter: adapterOf(sessionKey, session),
    model: session?.model || '',
    sessionKey,
    summary: cleanLine(input.summary || '', 400),
    roasts: input.roasts,
    anchor,
  }, now);
  if (session) session.humanHold = { noteId: note.id, anchor, reason: rule, at: now };
  cancelWaitingLocked(state, sessionKey);
  return { note, created };
}

/** A human sent a new prompt: they took over, so agent requests and automatic escalations are settled. */
export function onHumanPrompt(state, sessionKey, now = Date.now()) {
  let resolved = 0;
  for (const n of humanNotes(state)) {
    if (n.status !== 'open' || n.sessionKey !== sessionKey) continue;
    if (n.kind === 'blocker') continue; // wait until the blocker actually clears or recurs
    n.status = 'resolved';
    n.resolvedBy = 'auto';
    n.resolution = 'human_replied';
    n.resolvedAt = now;
    n.updatedAt = now;
    resolved++;
  }
  const session = state.sessions?.[sessionKey];
  if (session?.humanHold) delete session.humanHold;
  return resolved;
}

/**
 * Auto-resolve automatic escalations whose human turn is over, and drop stale holds.
 * (The hook process also calls onHumanPrompt; this keeps direct engine calls consistent.)
 */
export function reconcileNotesForTurn(state, sessionKey, anchor, now = Date.now()) {
  const session = state.sessions?.[sessionKey];
  for (const n of humanNotes(state)) {
    if (n.status !== 'open' || n.sessionKey !== sessionKey) continue;
    if (n.mode !== 'auto' || n.kind === 'blocker') continue;
    if (anchor && n.anchor && n.anchor !== anchor) {
      n.status = 'resolved';
      n.resolvedBy = 'auto';
      n.resolution = 'human_replied';
      n.resolvedAt = now;
      n.updatedAt = now;
    }
  }
  if (session?.humanHold) {
    const held = humanNotes(state).find((n) => n.id === session.humanHold.noteId);
    if (!held || held.status !== 'open') delete session.humanHold;
  }
}

/** The open note currently pausing supervision for a session, if any. */
export function activeHumanHold(state, sessionKey) {
  const session = state.sessions?.[sessionKey];
  const hold = session?.humanHold;
  if (!hold) return null;
  const note = humanNotes(state).find((n) => n.id === hold.noteId);
  if (!note || note.status !== 'open') {
    delete session.humanHold;
    return null;
  }
  return note;
}

export function clearHoldForNote(state, note) {
  if (!note?.sessionKey) return;
  const session = state.sessions?.[note.sessionKey];
  if (session?.humanHold?.noteId === note.id) delete session.humanHold;
}

/** Check / uncheck a note from the dashboard. Unchecking reopens it. */
export function setHumanNoteDone(state, id, done = true, now = Date.now()) {
  const note = findHumanNote(state, id);
  if (!note) return null;
  if (done) {
    note.status = 'done';
    note.resolvedBy = 'user';
    note.resolution = 'completed';
    note.resolvedAt = note.resolvedAt || now;
    note.updatedAt = now;
    clearHoldForNote(state, note);
  } else {
    note.status = 'open';
    note.resolvedBy = '';
    note.resolution = '';
    note.resolvedAt = null;
    note.updatedAt = now;
    const session = note.sessionKey ? state.sessions?.[note.sessionKey] : null;
    if (session?.humanHold?.noteId === note.id) delete session.humanHold;
  }
  return note;
}

/** An agent says the issue it asked about is resolved. Only agent requests, only in their own session. */
export function resolveAgentNote(state, input = {}, now = Date.now()) {
  const notes = humanNotes(state);
  const sessionKey = input.sessionKey || '';
  const eligible = (n) => n && n.mode === 'agent' && n.kind === 'request' &&
    (n.sessionKey || '') === sessionKey && (!input.adapter || n.adapter === input.adapter);
  let note;
  if (input.noteId) {
    // An explicit id must match exactly: never fall back to some other open request on a mismatch.
    note = notes.find((n) => n.id === input.noteId) || null;
    if (!eligible(note)) return null;
  } else {
    if (input.key) {
      const key = humanNoteKey(input.key.startsWith('agent|') ? input.key : `agent|${sessionKey}|${input.key}`);
      note = notes.find((n) => n.key === key && eligible(n)) || null;
    }
    if (!input.key && sessionKey) note = notes.filter((n) => n.status === 'open' && eligible(n) && n.sessionKey === sessionKey).at(-1) || null;
  }
  if (!note || note.status !== 'open') return null;
  note.status = 'resolved';
  note.resolvedBy = 'auto';
  note.resolution = cleanLine(input.resolution || 'agent_resolved', 80);
  note.resolvedAt = now;
  note.updatedAt = now;
  clearHoldForNote(state, note);
  return note;
}

/** Build the input for an agent's MCP request (mode "agent"). */
export function agentNoteInput({ adapter, agentName, model, sessionKey, title, detail, key }) {
  const cleanTitle = cleanLine(title, 140) || 'Needs your help';
  const cleanDetail = cleanBody(detail || '', 1200);
  const cleanKey = cleanLine(key || '', 120);
  return {
    dedupeKey: `agent|${sessionKey || adapter || 'mcp'}|${cleanKey || cleanTitle.toLowerCase()}`,
    mode: 'agent',
    kind: 'request',
    rule: 'agent_request',
    agentName: cleanLine(agentName || ADAPTER_NAMES[adapter] || adapter || 'Agent', 80),
    adapter: adapter || '',
    model: model || '',
    sessionKey: sessionKey || '',
    title: cleanTitle,
    detail: cleanDetail,
  };
}