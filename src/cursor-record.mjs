// Cursor's own record of a conversation names every tool call and says nothing about what came of it. Its hooks do, at
// the time: what a command printed, and which edits went through. That is kept here until the turn is judged and then
// put back next to the call it belongs to, so Cursor's agent is judged by the same facts as any other.
// One small file per conversation on this computer. Secrets are taken out of the output; messages, commands and edits
// are only kept as fingerprints; a conversation that has been quiet for a day is forgotten.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { ensureDir, sha1 } from './util.mjs';
import { redactSensitive } from './redaction.mjs';

const KEEP_MS = 24 * 3600e3;
const MAX_ENTRIES = 400;
const MAX_OUTPUT = 8000; // the end of it, where a test run says how it went

const folder = () => fpPaths().cursorResults;
const fileOf = (conversation) => path.join(folder(), `${sha1(String(conversation))}.jsonl`);
const fingerprint = (...parts) => sha1(JSON.stringify(parts.map((p) => String(p ?? '').replace(/\r\n/g, '\n').trim())));

/** One spelling for a path: Cursor writes the same folder as C:\app and as /C:/app. */
const plain = (file) => {
  const p = path.posix.normalize(String(file || '').replace(/\\/g, '/').replace(/^\/(?=[a-z]:)/i, ''));
  return process.platform === 'win32' || /^[a-z]:/i.test(p) ? p.toLowerCase() : p;
};
/** What a call may name the file a hook reports: the whole path, or the path inside the project. */
function namesOf(file, roots) {
  const whole = plain(file);
  const inside = (Array.isArray(roots) ? roots : []).map((r) => `${plain(r).replace(/\/$/, '')}/`).filter((r) => whole.startsWith(r)).map((r) => whole.slice(r.length));
  return [whole, ...inside].map((name) => fingerprint(name));
}

/**
 * What an edit takes out and puts in, without the text around it. The agent quotes as many lines as it likes to find the
 * place; Cursor's hook reports the changed lines only.
 */
function changeOf(edits) {
  return fingerprint(...edits.flatMap((e) => {
    const [from, to] = [e?.old_string, e?.new_string ?? e?.contents].map((text) => String(text ?? '').replace(/\r\n/g, '\n'));
    let start = 0;
    while (start < from.length && start < to.length && from[start] === to[start]) start++;
    let end = 0;
    while (end < from.length - start && end < to.length - start && from.at(-1 - end) === to.at(-1 - end)) end++;
    return [from.slice(start, from.length - end), to.slice(start, to.length - end)];
  }));
}
/** The edits a call asks for; nothing for a call that does not write to a file. */
const editsIn = (input) => (Array.isArray(input?.edits) ? input.edits : typeof (input?.new_string ?? input?.contents) === 'string' ? [input] : []);

function entryOf(j) {
  if (j.hook_event_name === 'beforeSubmitPrompt') return { said: fingerprint(j.prompt) };
  if (j.hook_event_name === 'afterShellExecution') {
    return { id: j.tool_use_id, ran: fingerprint(j.command), output: redactSensitive(j.output).slice(-MAX_OUTPUT) };
  }
  if (j.hook_event_name === 'afterFileEdit' && Array.isArray(j.edits)) return { edited: namesOf(j.file_path, j.workspace_roots), change: changeOf(j.edits) };
  return null;
}

/** Keep what one hook event reports. */
export function rememberCursorEvent(j) {
  const conversation = j?.conversation_id || j?.session_id;
  const entry = conversation && j.generation_id ? entryOf(j) : null;
  if (!entry) return;
  const file = fileOf(conversation);
  ensureDir(folder());
  if (entry.said) tidy(file);
  fs.appendFileSync(file, `${JSON.stringify({ turn: j.generation_id, ...entry })}\n`);
}

/** Forget conversations that have been quiet for a day. The background service does this too: Cursor may never be used again. */
export function forgetQuietConversations() {
  let names = [];
  try { names = fs.readdirSync(folder()); } catch {}
  for (const name of names) {
    const file = path.join(folder(), name);
    try { if (Date.now() - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true }); } catch {}
  }
}

/** With each new message: forget quiet conversations and the far past of this one. */
function tidy(current) {
  forgetQuietConversations();
  const lines = fs.existsSync(current) ? fs.readFileSync(current, 'utf8').trimEnd().split('\n') : [];
  if (lines.length > MAX_ENTRIES) fs.writeFileSync(current, `${lines.slice(-MAX_ENTRIES / 2).join('\n')}\n`);
}

/** What the hooks reported in this conversation, oldest first. */
export function cursorEvents(conversation) {
  let text = '';
  try { text = fs.readFileSync(fileOf(conversation), 'utf8'); } catch {}
  const seen = new Set();
  const out = [];
  for (const line of text.split('\n')) {
    let e;
    try { e = JSON.parse(line); } catch { continue; }
    // connected twice (for the user and in a project), everything is reported twice; only a run has a number of its own
    const before = out.at(-1);
    if (e.id ? seen.has(e.id) : e.edited && e.turn === before?.turn && String(e.edited) === String(before.edited) && e.change === before.change) continue;
    if (e.id) seen.add(e.id);
    out.push(e);
  }
  return out;
}

/**
 * Cursor's record with the known results put back as tool results. A call only gets one when there is no doubt which
 * result is its own; the others stay calls without a result.
 * @param {Array} lines Claude-style lines: { type: 'user' | 'assistant', message: { content } }
 * @param {Array} events from cursorEvents()
 * @param {string} [turn] the message the agent has just answered, as Cursor numbers it
 */
export function withCursorResults(lines, events = [], turn = '') {
  // each message, and the calls made in answer to it
  const asked = [{ said: '', calls: [] }];
  const record = lines.map((l, step) => {
    if (l?.type === 'user' && typeof l.message?.content === 'string') asked.push({ said: fingerprint(l.message.content), calls: [] });
    if (l?.type !== 'assistant' || !Array.isArray(l.message?.content)) return l;
    const content = l.message.content.map((b) => {
      if (b?.type !== 'tool_use') return b;
      const call = { ...b, id: b.id || `cursor-${asked.length}-${asked.at(-1).calls.length}` };
      asked.at(-1).calls.push({ call, step });
      return call;
    });
    return { ...l, message: { ...l.message, content } };
  });

  const turns = [...new Set(events.map((e) => e.turn))];
  const results = new Map();
  let before = turns.length;
  for (let i = asked.length - 1; i >= 0; i--) {
    const at = i === asked.length - 1 && turn ? turns.indexOf(turn)
      : turns.findLastIndex((t, n) => n < before && events.some((e) => e.turn === t && e.said === asked[i].said));
    if (at < 0) continue;
    before = at;
    match(asked[i].calls, events.filter((e) => e.turn === turns[at]), results);
  }
  return record.flatMap((l) => {
    const known = l?.type === 'assistant' && Array.isArray(l.message?.content) ? l.message.content.filter((b) => results.has(b)) : [];
    // as stdout: it is what the command printed, and Cursor does not say how it ended
    return [l, ...known.map((b) => ({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: b.id }] }, toolUseResult: { stdout: results.get(b) } }))];
  });
}

function match(calls, events, results) {
  const reports = events.map((e, at) => ({ ...e, at }));
  const runs = calls.filter(({ call }) => typeof call.input?.command === 'string').map((c) => ({ ...c, ran: fingerprint(c.call.input.command) }));
  const known = [];
  for (const command of new Set(runs.map((r) => r.ran))) {
    const same = runs.filter((r) => r.ran === command);
    const reported = reports.filter((e) => e.ran === command);
    // one report too few or too many, and nobody can say which run it belongs to
    if (reported.length !== same.length) continue;
    same.forEach(({ call, step }, i) => {
      call.id = reported[i].id || call.id;
      results.set(call, reported[i].output);
      known.push({ step, at: reported[i].at });
    });
  }
  const edits = calls.filter(({ call }) => editsIn(call.input).length).map((c) => {
    const file = c.call.input.path ?? c.call.input.file_path;
    return { ...c, file, name: fingerprint(plain(file)), whole: typeof c.call.input.contents === 'string', change: changeOf(editsIn(c.call.input)) };
  });
  for (const file of new Set(reports.filter((e) => e.edited).map((e) => String(e.edited)))) {
    const reported = reports.filter((e) => String(e.edited) === file);
    const same = edits.filter((e) => reported[0].edited.includes(e.name));
    for (const e of wentThrough(same, reported, known)) results.set(e.call, `The file ${e.file} has been updated.`);
  }
}

/**
 * The edits of one file that worked. Cursor reports those, in their order, and says nothing about one that failed. So the
 * reports are lined up with the calls in every possible way, and a call is only known to have worked if all ways agree.
 * @param {Array} runs the commands whose result is known: they tell what came before and what came after
 */
function wentThrough(edits, reports, runs) {
  const spelled = (one, others) => others.some((o) => o.change === one.change);
  const fits = (e, r) => {
    // calls of one step may overlap; between two steps there is an order
    if (!runs.every((run) => run.step === e.step || (run.step < e.step) === (run.at < r.at))) return false;
    // Nobody can tell from the call what writing a whole file changes. Neither can we for an edit in several places, but
    // then no report says the same as the call.
    return e.whole || e.change === r.change || (!spelled(e, reports) && !spelled(r, edits));
  };
  const lineUp = (some, others, test) => {
    const at = [];
    let i = 0;
    for (const r of others) {
      while (i < some.length && !test(some[i], r)) i++;
      if (i === some.length) return null;
      at.push(some[i++]);
    }
    return at;
  };
  const earliest = lineUp(edits, reports, fits);
  const latest = lineUp(edits.toReversed(), reports.toReversed(), fits)?.reverse();
  return (earliest || []).filter((e, i) => e === latest[i]);
}
