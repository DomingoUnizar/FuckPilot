// `fuckpilot mcp`: a tiny stdio MCP server so agents can ask their human for help.
// It exposes `request_human` (creates a "Notes for my human" todo and pauses supervision for this
// session) and `resolve_human_note` (marks the ask settled). No SDK dependency: JSON-RPC over stdio.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readState, updateState } from './store.mjs';
import { MAX_AGENT_NOTES_PER_HOUR, agentNoteInput, humanNoteKey, humanNotes, resolveAgentNote, upsertHumanNote } from './notes.mjs';
import { cancelWaitingLocked } from './queue-cancel.mjs';
import { ADAPTER_NAMES } from './catalog.mjs';

const VERSION = JSON.parse(fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'package.json'), 'utf8')).version;

const TOOLS = [
  {
    name: 'request_human',
    description: 'Create a "Notes for my human" todo when you are blocked by something only the human can do: a missing API key or credential, a login, permission/approval, a purchase or quota, or a decision that is theirs to make. Use this instead of guessing credentials or retrying the same failing step — not for ordinary questions you can answer yourself. FuckPilot records the note, puts this session on hold (no nagging or roasting), and waits for the human. One open request per session; repeated calls dedupe, and excessive requests are refused without pausing supervision. After calling it, stop and briefly tell the user what you need.',
    inputSchema: {
      type: 'object',
      properties: {
        title: { type: 'string', description: 'Short one-line todo for the human, e.g. "Provide the Cloudflare API key — deployment is waiting".' },
        detail: { type: 'string', description: 'Optional details: what you tried, what exactly the human should provide or decide, and what is waiting.' },
        key: { type: 'string', description: 'Optional stable key for the same blocker, so repeated calls dedupe into one note.' },
        session_id: { type: 'string', description: 'Optional host session id if you know it; otherwise the active session is inferred.' },
      },
      required: ['title'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
  {
    name: 'resolve_human_note',
    description: 'Mark the open "Notes for my human" request for this session as resolved after the human provided what you needed or you found another way. FuckPilot resumes normal supervision.',
    inputSchema: {
      type: 'object',
      properties: {
        note_id: { type: 'string', description: 'Id returned by request_human (optional).' },
        key: { type: 'string', description: 'The same key you passed to request_human (optional).' },
        resolution: { type: 'string', description: 'Short reason, e.g. "api_key_provided".' },
        session_id: { type: 'string', description: 'Optional host session id.' },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  },
];

function normPath(p) {
  return path.resolve(String(p || '.')).replace(/[\\/]+$/, '').toLowerCase();
}

/** Find the transcript-backed session this MCP call belongs to (explicit id > cwd > latest for adapter). */
export function resolveMcpSession(state, { adapter = '', sessionId = '', cwd = process.cwd() } = {}) {
  const sessions = state.sessions || {};
  const keys = Object.keys(sessions).filter((k) => sessions[k] && typeof sessions[k] === 'object');
  const matchAdapter = (k) => !adapter || sessions[k].adapter === adapter || k.split(':')[0] === adapter;
  if (sessionId) {
    const matches = keys.filter((k) => matchAdapter(k) && (sessions[k].sessionId || k.slice(k.indexOf(':') + 1)) === sessionId);
    // An explicit session is authoritative. Never fall through to a different
    // session in the same folder (or the latest session on another adapter).
    const key = matches.length === 1 ? matches[0] : null;
    return { key, session: key ? sessions[key] : null };
  }
  const usable = keys.filter(matchAdapter).sort((a, b) => (sessions[b].lastSeen || 0) - (sessions[a].lastSeen || 0));
  if (!usable.length) return { key: null, session: null };
  const here = normPath(cwd);
  const exact = usable.find((k) => sessions[k].cwd && normPath(sessions[k].cwd) === here);
  if (exact) return { key: exact, session: sessions[exact] };
  const inside = usable.find((k) => {
    if (!sessions[k].cwd) return false;
    const dir = normPath(sessions[k].cwd);
    return here.startsWith(dir + path.sep) || dir.startsWith(here + path.sep);
  });
  if (inside) return { key: inside, session: sessions[inside] };
  return { key: usable[0], session: sessions[usable[0]] };
}

export function requestHuman(args = {}, { adapter = '', sessionId = '', cwd = process.cwd() } = {}) {
  const title = String(args.title || '').trim();
  if (!title) return { ok: false, text: 'A non-empty title is required.' };
  const wantedSession = String(sessionId || args.session_id || '').trim();
  const out = updateState((state) => {
    const now = Date.now();
    const found = resolveMcpSession(state, { adapter, sessionId: wantedSession, cwd });
    if (wantedSession && !found.key) return { unmatched: true };
    const session = found.session;
    const input = agentNoteInput({
      adapter: adapter || session?.adapter || '',
      agentName: session?.agentName,
      model: session?.model,
      sessionKey: found.key || '',
      title,
      detail: args.detail,
      key: args.key,
    });
    const wantedKey = humanNoteKey(input.dedupeKey);
    const notes = humanNotes(state);
    const existingOpen = found.key
      ? notes.find((n) => n.status === 'open' && n.mode === 'agent' && n.kind === 'request' && n.sessionKey === found.key) || null
      : null;
    if (existingOpen && existingOpen.key !== wantedKey) {
      // One open ask per session. Keep the first one visible to the human instead of stacking notes
      // or letting a new title silently replace the issue they are already looking at.
      if (session) {
        session.humanHold = { noteId: existingOpen.id, anchor: '', reason: 'agent_request', at: now };
        session.chain = 0;
        cancelWaitingLocked(state, found.key);
      }
      return { note: existingOpen, created: false, deduped: true, limited: true, reason: 'open_request_exists', sessionKey: found.key || '' };
    }
    const sameKey = notes.find((n) => n.key === wantedKey) || null;
    if (found.key && !sameKey) {
      const recent = notes.filter((n) => n.mode === 'agent' && n.kind === 'request' && n.sessionKey === found.key && (n.createdAt || 0) > now - 3600_000).length;
      if (recent >= MAX_AGENT_NOTES_PER_HOUR) {
        return { note: null, created: false, deduped: false, limited: true, reason: 'rate_limited', sessionKey: found.key || '' };
      }
    }
    const { note, created } = upsertHumanNote(state, input, now);
    if (found.key && session && note.status === 'open') {
      session.humanHold = { noteId: note.id, anchor: '', reason: 'agent_request', at: now };
      session.chain = 0;
      cancelWaitingLocked(state, found.key);
    }
    return { note, created, deduped: false, limited: false, reason: '', sessionKey: found.key || '' };
  });
  if (out.unmatched) return { ok: false, text: 'No unique session matched the supplied session ID.' };
  if (out.limited) {
    const n = out.note;
    const text = out.reason === 'open_request_exists'
      ? `Already waiting on the human for: "${n.title}". Wait for them instead of opening another request; this session stays on hold.`
      : `Too many human-help requests from this session this hour (${MAX_AGENT_NOTES_PER_HOUR}). FuckPilot did not create another note or pause supervision. Continue with what you can do yourself, or put the question in your final reply.`;
    return { ok: true, limited: true, reason: out.reason, accepted: false, text, noteId: n?.id || null, status: n?.status || 'rejected', created: false, deduped: !!(n && out.reason === 'open_request_exists') };
  }
  const n = out.note;
  const sessionNote = out.sessionKey ? ' This session is on hold for the issue.' : '';
  const text = n.status === 'open'
    ? `${out.created ? 'Noted for the human' : 'Already noted for the human'}: "${n.title}". FuckPilot will not nudge or roast this issue until the human responds or checks the note off.${sessionNote} Stop here and briefly tell the user what you need.`
    : `Already on the human's list: "${n.title}" (status: ${n.status}). This ask is closed — do not keep retrying it; continue or put it in your final reply.`;
  return { ok: true, limited: false, reason: '', text, noteId: n.id, status: n.status, created: out.created, deduped: !out.created };
}

export function resolveHuman(args = {}, { adapter = '', sessionId = '', cwd = process.cwd() } = {}) {
  const wantedSession = String(sessionId || args.session_id || '').trim();
  const out = updateState((state) => {
    const found = resolveMcpSession(state, { adapter, sessionId: wantedSession, cwd });
    if (wantedSession && !found.key) return null;
    const note = resolveAgentNote(state, {
      adapter,
      sessionKey: found.key || '',
      noteId: String(args.note_id || '').trim(),
      key: String(args.key || '').trim(),
      resolution: String(args.resolution || 'agent_resolved'),
    });
    return note ? { id: note.id, title: note.title } : null;
  });
  if (!out) return { ok: false, text: 'No open "Notes for my human" request matched.' };
  return { ok: true, text: `Marked resolved: "${out.title}". Normal supervision can resume.` };
}

function toolResult(text, extra = {}, isError = false) {
  // Some MCP clients (Claude Code) surface structuredContent as the tool result and drop content text,
  // so keep the human-readable guidance inside the structured payload too.
  return { content: [{ type: 'text', text }], ...(Object.keys(extra).length ? { structuredContent: { message: text, ...extra } } : {}), isError };
}

export async function handleRpc(message, ctx = {}) {
  if (!message || typeof message !== 'object' || message.jsonrpc !== '2.0') return null;
  const { id, method, params } = message;
  const isNotification = id === undefined || id === null;
  const reply = (result) => (isNotification ? null : { jsonrpc: '2.0', id, result });
  const fail = (code, msg) => (isNotification ? null : { jsonrpc: '2.0', id, error: { code, message: msg } });

  if (method === 'initialize') {
    return reply({
      protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2024-11-05',
      capabilities: { tools: {} },
      serverInfo: { name: 'fuckpilot', version: VERSION },
      instructions: 'FuckPilot is watching this session. When you are blocked by something only the human can do (API key, login, permission, purchase, decision), call request_human instead of guessing or looping. Do not use it for ordinary questions you can solve yourself. One open request per session; then stop and wait.',
    });
  }
  if (method === 'notifications/initialized' || method === 'initialized' || method?.startsWith?.('notifications/')) return null;
  if (method === 'ping') return reply({});
  if (method === 'tools/list') return reply({ tools: TOOLS });
  if (method === 'tools/call') {
    const name = params?.name;
    const args = params?.arguments && typeof params.arguments === 'object' ? params.arguments : {};
    if (name === 'request_human') {
      const r = requestHuman(args, ctx);
      if (!r.ok) return reply(toolResult(r.text, { ok: false }, true));
      return reply(toolResult(r.text, {
        ok: true, noteId: r.noteId, status: r.status, created: r.created, deduped: r.deduped,
        ...(r.limited ? { limited: true, reason: r.reason, accepted: false } : {}),
      }));
    }
    if (name === 'resolve_human_note') {
      const r = resolveHuman(args, ctx);
      return reply(toolResult(r.text, { ok: r.ok }, !r.ok));
    }
    return fail(-32602, `Unknown tool: ${name}`);
  }
  if (method === 'resources/list') return reply({ resources: [] });
  if (method === 'prompts/list') return reply({ prompts: [] });
  return fail(-32601, `Method not found: ${method}`);
}

/** Parse line-delimited JSON-RPC (standard MCP stdio) and tolerate Content-Length framing too. */
function createMessageReader(onMessage) {
  let buf = Buffer.alloc(0);
  const drain = () => {
    for (;;) {
      if (!buf.length) return;
      const head = buf.subarray(0, Math.min(buf.length, 32)).toString('utf8');
      if (/^Content-Length:/i.test(head)) {
        const end = buf.indexOf('\r\n\r\n');
        if (end < 0) return;
        const m = /Content-Length:\s*(\d+)/i.exec(buf.subarray(0, end).toString('utf8'));
        if (!m) { buf = buf.subarray(end + 4); continue; }
        const len = Number(m[1]);
        if (buf.length < end + 4 + len) return;
        const body = buf.subarray(end + 4, end + 4 + len).toString('utf8');
        buf = buf.subarray(end + 4 + len);
        try { onMessage(JSON.parse(body)); } catch {}
        continue;
      }
      const nl = buf.indexOf(10);
      if (nl < 0) return;
      const line = buf.subarray(0, nl).toString('utf8').replace(/\r$/, '').trim();
      buf = buf.subarray(nl + 1);
      if (!line) continue;
      if (/^Content-Length:/i.test(line)) {
        buf = Buffer.concat([Buffer.from(line + '\r\n'), buf]);
        continue;
      }
      try { onMessage(JSON.parse(line)); } catch {}
    }
  };
  return {
    push(chunk) { buf = Buffer.concat([buf, Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8')]); drain(); },
  };
}

export async function runMcpServer(argv = []) {
  const argOf = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : '';
  };
  const adapter = argOf('agent') || process.env.FUCKPILOT_MCP_AGENT || '';
  const ctx = { adapter, cwd: argOf('cwd') || process.cwd() };
  const write = (obj) => { if (obj) process.stdout.write(JSON.stringify(obj) + '\n'); };
  const reader = createMessageReader((msg) => {
    Promise.resolve(handleRpc(msg, ctx)).then(write).catch((err) => {
      if (msg && msg.id !== undefined && msg.id !== null) write({ jsonrpc: '2.0', id: msg.id, error: { code: -32603, message: String(err?.message || err) } });
    });
  });
  process.stdin.on('data', (chunk) => reader.push(chunk));
  await new Promise((resolve) => process.stdin.on('end', resolve));
}

export { TOOLS }; // exported for tests and docs