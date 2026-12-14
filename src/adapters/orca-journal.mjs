// Read-only view of the Orca 1.4.310 chat journal. This build keeps journal_items
// in agent-session-domain.db (there is no separate agent-session-journal.db).
// Tool calls are AgentJournal rows whose body.kind is "tool-call": input.command
// and output.head are the command and its captured text. Truncated output lives
// in output_blob as a one-byte version prefix plus zstd. Nothing here writes.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { zstdDecompressSync } from 'node:zlib';
import { FP_MARK, summarizeInput } from '../transcripts.mjs';

export function journalDbPath(env = process.env) {
  if (env.FUCKPILOT_ORCA_JOURNAL) return env.FUCKPILOT_ORCA_JOURNAL;
  const roaming = env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  return path.join(roaming, 'Orca', 'agent-session-domain.db');
}

function sessionKey(sessionId) {
  const id = String(sessionId || '').replace(/^orca_session_id:/, '');
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id) ? id : '';
}

function blockText(body) {
  if (!body || typeof body !== 'object') return '';
  if (typeof body.text === 'string') return body.text;
  if (!Array.isArray(body.blocks)) return '';
  return body.blocks.map((block) => (typeof block?.text === 'string' ? block.text : '')).filter(Boolean).join('\n');
}

function outputText(body, blob) {
  const head = typeof body?.output?.head === 'string' ? body.output.head : '';
  const truncated = body?.output?.truncated === true;
  if ((!head || truncated) && blob && blob.length > 1 && blob[0] === 1) {
    try { return zstdDecompressSync(blob.subarray(1)).toString('utf8'); } catch { /* keep the preview */ }
  }
  return head;
}

// Same shape the hook transcripts produce ("<file>\nold: …\nnew: …" for edits, the command line for
// shells), so edited files and test-file edits are recognised the same way for every host.
function commandText(input) {
  return summarizeInput(input);
}

// Codex (and Antigravity) record a file change as its own `diff` row with a unified patch,
// not as an edit tool call. It becomes the same edit item the hook transcripts produce:
// "<path>\nold: <removed lines>\nnew: <added lines>".
function diffToItem(body, blob) {
  const file = typeof body.path === 'string' ? body.path : '';
  if (!file) return null;
  let patch = typeof body.patch?.head === 'string' ? body.patch.head : '';
  if (body.patch?.truncated === true && blob && blob.length > 1 && blob[0] === 1) {
    try { patch = zstdDecompressSync(blob.subarray(1)).toString('utf8'); } catch { /* keep the preview */ }
  }
  const removed = [];
  const added = [];
  for (const line of patch.split(/\r?\n/)) {
    if (/^(?:---|\+\+\+|Index:|===)/.test(line)) continue;
    if (line.startsWith('-')) removed.push(line.slice(1));
    else if (line.startsWith('+')) added.push(line.slice(1));
  }
  return {
    kind: 'tool',
    name: 'Edit',
    input: `${file}\nold: ${removed.join('\n')}\nnew: ${added.join('\n')}`.slice(0, 8000),
    output: 'applied',
    isError: false,
    status: 'completed',
    source: 'orca-journal',
  };
}

function rowToItem(row, seenCalls = new Set()) {
  let payload;
  try { payload = JSON.parse(row.payload_json); } catch { return null; }
  const body = payload?.body;
  if (!body || typeof body !== 'object') return null;
  if (body.kind === 'diff') {
    // a diff that belongs to a tool call already in the journal is that call's result, not a second edit
    let itemId = '';
    try { itemId = decodeURIComponent(decodeURIComponent(String(payload.itemId || ''))); } catch { itemId = String(payload.itemId || ''); }
    for (const callId of seenCalls) if (itemId.includes(callId)) return null;
    return diffToItem(body, row.output_blob);
  }
  if (body.kind === 'tool-call') {
    const state = typeof body.state === 'string' ? body.state : '';
    const failed = /fail|error/i.test(state);
    const text = outputText(body, row.output_blob).slice(0, 8000);
    // A completed call whose output object exists but is empty printed nothing. Only a
    // missing output object is unexported: the command is known, its result is not.
    const hasOutput = body.output && typeof body.output === 'object';
    const exitCode = Number.isInteger(body.exitCode) ? body.exitCode : undefined;
    return {
      kind: 'tool',
      name: String(body.name || 'tool').slice(0, 80),
      input: commandText(body.input).slice(0, 8000),
      ...(text || hasOutput ? { output: text } : { unexported: true }),
      isError: failed || (exitCode !== undefined && exitCode !== 0),
      ...(exitCode !== undefined ? { exitCode } : {}),
      ...(state ? { status: state.slice(0, 120) } : {}),
      source: 'orca-journal',
    };
  }
  if (body.kind !== 'message') return null;
  const text = blockText(body).trim().slice(0, 20000);
  if (!text) return null;
  const role = String(body.role || row.message_role || '').toLowerCase();
  const fromFuckPilot = text.includes(FP_MARK);
  if (role === 'user' || role === 'human') return { kind: 'user', text, human: !fromFuckPilot, fromFuckPilot, source: 'orca-journal' };
  if (role === 'assistant' || role === 'model') return { kind: 'assistant', text, fromFuckPilot, source: 'orca-journal' };
  return null;
}

const JOURNAL_COLUMNS = ['session_id', 'epoch', 'sequence', 'kind', 'message_role', 'payload_json'];

export function journalSchema(db) {
  let cols;
  try { cols = db.prepare('PRAGMA table_info(journal_items)').all(); } catch { return { ok: false, reason: 'missing_table' }; }
  if (!Array.isArray(cols) || !cols.length) return { ok: false, reason: 'missing_table' };
  const names = new Set(cols.map((col) => col.name));
  const missing = JOURNAL_COLUMNS.filter((name) => !names.has(name));
  if (missing.length) return { ok: false, reason: 'schema', missing };
  return { ok: true, hasBlob: names.has('output_blob'), hasHidden: names.has('hidden') };
}

export function readJournal(sessionId, { dbPath = journalDbPath(), limit = 120 } = {}) {
  const id = sessionKey(sessionId);
  if (!id) return { items: [], degraded: 'bad_session' };
  if (!dbPath || !fs.existsSync(dbPath)) return { items: [], degraded: 'missing' };
  const bounded = Math.max(1, Math.min(200, limit | 0));
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    const schema = journalSchema(db);
    if (!schema.ok) return { items: [], degraded: schema.reason };
    const epoch = db.prepare('SELECT epoch FROM journal_items WHERE session_id = ? ORDER BY rowid DESC LIMIT 1').get(id)?.epoch;
    if (epoch == null) return { items: [], degraded: null };
    const blob = schema.hasBlob ? ', output_blob' : '';
    const visible = schema.hasHidden ? ' AND hidden = 0' : '';
    const rows = db.prepare(`SELECT kind, message_role, payload_json${blob}
      FROM journal_items WHERE session_id = ? AND epoch = ?${visible}
        AND (kind IN ('tool-call', 'diff') OR (kind = 'message' AND COALESCE(message_role, '') NOT IN ('reasoning', 'system')))
        ORDER BY sequence DESC LIMIT ?`).all(id, epoch, bounded);
    rows.reverse();
    const seenCalls = new Set();
    for (const row of rows) {
      try {
        const callId = JSON.parse(row.payload_json)?.body?.callId;
        if (typeof callId === 'string' && callId.length >= 6) seenCalls.add(callId);
      } catch { /* not a tool call */ }
    }
    return { items: rows.map((row) => rowToItem(row, seenCalls)).filter(Boolean), degraded: null };
  } catch {
    return { items: [], degraded: 'unreadable' };
  } finally {
    try { db?.close(); } catch { /* already closed */ }
  }
}

export function readJournalItems(sessionId, opts) {
  return readJournal(sessionId, opts).items;
}

/** Journal rows replace the CLI projection when they contain a tool body. */
export function evidenceItems(cliItems, journalItems) {
  const journal = journalItems || [];
  const hasBody = journal.some((item) => item.kind === 'tool' && (item.input || item.output));
  return hasBody ? journal : (cliItems || []);
}
