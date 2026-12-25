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

/** The same edit in the hook's words ({ old_string, new_string }) and in the record's (a new file has `contents`). */
const editPrint = (file, edits) => fingerprint(String(file || '').split(/[\\/]/).pop(),
  ...edits.flatMap((e) => [e?.old_string, e?.new_string ?? e?.contents]));

function entryOf(j) {
  if (j.hook_event_name === 'beforeSubmitPrompt') return { said: fingerprint(j.prompt) };
  if (j.hook_event_name === 'afterShellExecution') {
    return { id: j.tool_use_id, ran: fingerprint(j.command), output: redactSensitive(j.output).slice(-MAX_OUTPUT) };
  }
  if (j.hook_event_name === 'afterFileEdit' && Array.isArray(j.edits)) return { edited: editPrint(j.file_path, j.edits) };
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

/** With each new message: forget quiet conversations and the far past of this one. */
function tidy(current) {
  for (const name of fs.readdirSync(folder())) {
    const file = path.join(folder(), name);
    try { if (Date.now() - fs.statSync(file).mtimeMs > KEEP_MS) fs.rmSync(file, { force: true }); } catch {}
  }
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
    // connected twice (for the user and in a project), the same run is reported twice
    if (e.id && seen.has(e.id)) continue;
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
  const record = lines.map((l) => {
    if (l?.type === 'user' && typeof l.message?.content === 'string') asked.push({ said: fingerprint(l.message.content), calls: [] });
    if (l?.type !== 'assistant' || !Array.isArray(l.message?.content)) return l;
    const content = l.message.content.map((b) => {
      if (b?.type !== 'tool_use') return b;
      const call = { ...b, id: b.id || `cursor-${asked.length}-${asked.at(-1).calls.length}` };
      asked.at(-1).calls.push(call);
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
    return known.length
      ? [l, { type: 'user', message: { content: known.map((b) => ({ type: 'tool_result', tool_use_id: b.id, content: results.get(b) })) } }]
      : [l];
  });
}

function match(calls, events, results) {
  const runs = calls.filter((c) => typeof c.input?.command === 'string').map((call) => ({ call, ran: fingerprint(call.input.command) }));
  for (const command of new Set(runs.map((r) => r.ran))) {
    const same = runs.filter((r) => r.ran === command);
    const reported = events.filter((e) => e.ran === command);
    // one report too few or too many, and nobody can say which run it belongs to
    if (reported.length !== same.length) continue;
    same.forEach(({ call }, i) => {
      call.id = reported[i].id || call.id;
      results.set(call, reported[i].output);
    });
  }
  const edits = events.filter((e) => e.edited).map((e) => e.edited);
  for (const c of calls) {
    const file = c.input?.path ?? c.input?.file_path;
    const at = file ? edits.indexOf(editPrint(file, Array.isArray(c.input.edits) ? c.input.edits : [c.input])) : -1;
    if (at < 0) continue;
    edits.splice(at, 1);
    results.set(c, `The file ${file} has been updated.`);
  }
}
