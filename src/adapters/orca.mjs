// Orca desktop client. FuckPilot stays outside Orca: no plugin, no edits to Orca
// or to the hooks Orca installs for its own agent status. Sessions are discovered
// and read through the public CLI (`orca agent list` / `agent read`). A native
// chat receives a correction with `orca agent send` to that same orca_session_id.
// Terminal agents and Orca Bot do not have an equivalent user-role channel.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fpPaths } from '../paths.mjs';
import { ADAPTER_NAMES } from '../catalog.mjs';
import { FP_MARK, summarizeInput } from '../transcripts.mjs';
import { sha1 } from '../util.mjs';
import { readConfigJSON, writeConfigJSON, which } from './common.mjs';

export const id = 'orca';
export const name = 'Orca';
export const kind = 'watch';
export const ORCA_VIA = 'orca-agent-send';

// Coding agents Orca can host that FuckPilot already supervises through their own hooks.
// A terminal session of one of these is left to that adapter so the same turn is not judged twice.
export const HOSTED_AGENT_ADAPTERS = Object.freeze({
  claude: 'claude-code',
  'claude-code': 'claude-code',
  openclaude: 'claude-code',
  codex: 'codex',
  gemini: 'gemini-cli',
  'gemini-cli': 'gemini-cli',
  antigravity: 'antigravity',
  cursor: 'cursor',
});

// Slots a future official integration can fill. This build never assigns them.
export const ORCA_EXTENSIONS = Object.freeze({
  deliverTerminal: null,
  readBotSession: null,
});

export const ORCA_LIMITS = Object.freeze({
  bot: {
    status: 'unsupported',
    interface: 'readBotSession',
    reason: 'Orca Bot chats do appear in `orca agent list` as `kind: chat`, but they are the bot\'s own conversations with its owner, woken by connectors, not coding sessions. The watcher identifies them from `orca bot chats` and never judges or sends to them.',
  },
  terminalDelivery: {
    status: 'unsupported',
    interface: 'deliverTerminal',
    reason: '`orca agent send` refuses terminal agents. `orca orchestration send` delivers mail, not a user-role instruction, and `orca terminal send` types into the terminal, which Orca does not treat as a message to the agent.',
  },
  hookedTerminal: {
    status: 'deferred',
    reason: 'When FuckPilot already installed that agent\'s own hook, the hook owns the terminal session. The Orca watcher does not read, judge, or deliver it.',
  },
  toolDetails: {
    status: 'journal',
    interface: 'agent-session-domain.db journal_items (read-only)',
    reason: 'The public read projects only tool name and state. Command input, output and exit code come from the local journal; a tool with no body there stays unexported, never empty output.',
  },
  history: {
    status: 'baselined',
    reason: 'The first time a session is seen, its current turn is remembered and not judged, so wiring Orca does not roast old conversations.',
  },
});

const SESSION_RE = /^orca_session_id:[A-Za-z0-9_.:-]{8,160}$/;

export function markerPath() {
  return path.join(fpPaths().home, 'orca-adapter.json');
}

export function configPath() {
  return markerPath();
}

function screenReader(bin) {
  const norm = String(bin || '').replace(/\\/g, '/').toLowerCase();
  return norm === '/usr/bin/orca' || norm.endsWith('/bin/orca') && norm.includes('/usr/bin/');
}

export function resolveOrcaBin(env = process.env, exists = fs.existsSync) {
  const pinned = env.FUCKPILOT_ORCA_BIN;
  if (pinned === 'off') return null; // for tests: they must not read or answer the chats of this computer
  if (pinned && exists(pinned)) return pinned;
  const candidates = [];
  if (process.platform === 'win32' && env.LOCALAPPDATA) {
    candidates.push(path.join(env.LOCALAPPDATA, 'Programs', 'orca', 'resources', 'bin', 'orca.exe'));
  }
  if (process.platform === 'darwin') {
    candidates.push('/Applications/Orca.app/Contents/Resources/bin/orca');
  }
  if (env.HOME) candidates.push(path.join(env.HOME, '.local', 'share', 'orca', 'resources', 'bin', 'orca'));
  for (const candidate of candidates) {
    if (exists(candidate)) return candidate;
  }
  const found = which('orca');
  if (found && !screenReader(found) && exists(found)) return found;
  return null;
}

export function detect() {
  const bin = resolveOrcaBin();
  return { present: !!bin, bin: bin || '', configPath: markerPath() };
}

export function isInstalled() {
  try {
    const doc = readConfigJSON(markerPath());
    return doc.enabled === true && doc.version === 1;
  } catch {
    return false;
  }
}

// Enablement lives in FuckPilot's home. Nothing under Orca's config or hook dirs is written.
export function install() {
  const file = markerPath();
  writeConfigJSON(file, { version: 1, enabled: true });
  return { file, backup: null, command: null, note: null };
}

export function uninstall() {
  const file = markerPath();
  const existed = fs.existsSync(file);
  writeConfigJSON(file, { version: 1, enabled: false });
  return { file, changed: existed ? readConfigJSON(file).enabled === false : true };
}

/** `on` was wired, `off` was unwired in the cockpit, `unset` has never been chosen. */
export function discoveryState() {
  try {
    const doc = readConfigJSON(markerPath());
    if (doc.enabled === true) return 'on';
    if (doc.enabled === false) return 'off';
  } catch { /* missing or unreadable marker */ }
  return 'unset';
}

export function canonicalSessionId(value) {
  let raw = String(value || '').trim();
  if (!raw || raw.startsWith('term_')) return null;
  if (!raw.startsWith('orca_session_id:')) raw = `orca_session_id:${raw}`;
  if (!SESSION_RE.test(raw)) return null;
  return raw;
}

export function orcaAgentName(agent) {
  const key = String(agent || '').toLowerCase();
  const hosted = HOSTED_AGENT_ADAPTERS[key];
  if (hosted && ADAPTER_NAMES[hosted]) return `Orca · ${ADAPTER_NAMES[hosted]}`;
  if (!key || key === 'orca') return 'Orca';
  return `Orca · ${key}`;
}

export function sessionsFromList(payload) {
  const result = payload?.result && typeof payload.result === 'object' && !Array.isArray(payload.result)
    ? payload.result
    : payload;
  const rows = result?.agents || result?.sessions || result?.items;
  if (!Array.isArray(rows)) return [];
  const out = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object') continue;
    const sessionId = canonicalSessionId(row.orcaSessionId || row.orca_session_id || row.sessionId || '');
    const workspace = typeof row.workspace === 'string' ? row.workspace : (row.workspace?.path || '');
    const fromWorktree = (() => {
      const raw = typeof row.worktreeId === 'string' ? row.worktreeId : '';
      const split = raw.indexOf('::');
      return split >= 0 ? raw.slice(split + 2) : '';
    })();
    const asPath = (value) => (/^[A-Za-z]:[\\/]/.test(value) || value.startsWith('/') || value.startsWith('\\\\') ? value : '');
    const cwd = asPath(row.cwd || '') || asPath(row.workspacePath || '') || asPath(workspace) || asPath(fromWorktree) || asPath(typeof row.worktree === 'string' ? row.worktree : row.worktree?.path || '') || asPath(row.path || '');
    out.push({
      sessionId,
      kind: String(row.kind || row.surface || '').toLowerCase(),
      agent: String(row.agent || row.agentId || row.agentIdentity || '').toLowerCase(),
      state: String(row.state || '').toLowerCase(),
      cwd: typeof cwd === 'string' ? cwd : '',
      title: typeof row.title === 'string' ? row.title.slice(0, 120) : '',
      model: typeof row.model === 'string' ? row.model.slice(0, 160) : '',
      worktreeId: typeof row.worktreeId === 'string' ? row.worktreeId.slice(0, 240) : '',
    });
  }
  return out;
}

/**
 * Session ids of Orca Bot chats, from Orca's own `bot list` / `bot chats`. A bot chat is
 * listed by `agent list` as an ordinary `kind: chat`, so without this it would be judged.
 * Returns null when the CLI cannot answer; the caller must then not treat rows as coding chats blindly.
 */
export async function botChatIds(run = runOrca) {
  const listed = await run(['bot', 'list', '--json']);
  const bots = Array.isArray(listed?.result?.bots) ? listed.result.bots : [];
  const ids = new Set();
  for (const bot of bots) {
    const name = typeof bot?.name === 'string' ? bot.name : '';
    if (!name) continue;
    const chats = await run(['bot', 'chats', '--bot', name, '--all', '--json']);
    for (const chat of Array.isArray(chats?.result?.chats) ? chats.result.chats : []) {
      const sessionId = canonicalSessionId(chat?.id || '');
      if (sessionId) ids.add(sessionId);
    }
  }
  return ids;
}

/** A workspace that is a bare folder, not a repo worktree. Bot homes are folders. */
export function folderWorkspace(row) {
  return String(row?.worktreeId || '').startsWith('folder:') && !row?.cwd;
}

export function classifySession(row, hookInstalled = () => false, { botChats = null } = {}) {
  if (!row?.sessionId) return { action: 'skip', reason: 'no_session_id' };
  if (botChats ? botChats.has(row.sessionId) : folderWorkspace(row)) {
    return { action: 'unsupported', reason: 'bot', sessionId: row.sessionId };
  }
  if (row.kind === 'bot' || row.agent === 'bot') {
    return { action: 'unsupported', reason: 'bot', sessionId: row.sessionId };
  }
  const hosted = HOSTED_AGENT_ADAPTERS[row.agent];
  if (row.kind === 'terminal' && hosted && hookInstalled(hosted)) {
    return { action: 'defer', reason: 'hook_adapter', adapter: hosted, sessionId: row.sessionId };
  }
  if (row.kind === 'terminal') {
    return { action: 'listen', reason: 'terminal_delivery_unavailable', sessionId: row.sessionId };
  }
  if (row.kind === 'chat') {
    return { action: 'supervise', delivery: 'agent_send', sessionId: row.sessionId };
  }
  return { action: 'skip', reason: 'unknown_kind', sessionId: row.sessionId };
}

function clipText(value, max) {
  const text = typeof value === 'string' ? value : value == null ? '' : String(value);
  return text.length > max ? text.slice(0, max) : text;
}

function boundInput(value) {
  return clipText(summarizeInput(value), 8000);
}

function entryToItem(entry) {
  if (!entry || typeof entry !== 'object') return null;
  if (entry.kind === 'tool' || entry.type === 'tool') {
    const details = entry.details && typeof entry.details === 'object' ? entry.details : {};
    const hasInput = details.input != null || entry.input != null;
    const hasOutput = details.output != null || entry.output != null || entry.result != null;
    const state = typeof entry.state === 'string' ? entry.state.slice(0, 120) : '';
    const failed = /fail|error/i.test(state) || entry.isError === true;
    const exitCode = Number.isInteger(entry.exitCode) ? entry.exitCode
      : Number.isInteger(details.exitCode) ? details.exitCode : undefined;
    if (!hasInput && !hasOutput) {
      return {
        kind: 'tool',
        name: clipText(entry.name || 'tool', 80) || 'tool',
        ...(entry.callId || entry.id ? { id: clipText(entry.callId || entry.id, 160) } : {}),
        isError: failed,
        unexported: true,
        ...(state ? { status: state } : {}),
        ...(exitCode !== undefined ? { exitCode } : {}),
      };
    }
    const output = details.output?.text ?? details.output ?? entry.output ?? entry.result ?? '';
    return {
      kind: 'tool',
      name: clipText(entry.name || 'tool', 80) || 'tool',
      ...(entry.callId || entry.id ? { id: clipText(entry.callId || entry.id, 160) } : {}),
      input: boundInput(hasInput ? (details.input ?? entry.input) : ''),
      output: clipText(typeof output === 'string' ? output : JSON.stringify(output ?? ''), 8000),
      isError: failed,
      ...(state ? { status: state } : {}),
      ...(exitCode !== undefined ? { exitCode } : {}),
    };
  }
  const text = clipText(entry.text ?? entry.content ?? '', 20000).trim();
  if (!text) return null;
  const role = String(entry.role || (entry.kind === 'user' ? 'user' : entry.kind === 'assistant' ? 'assistant' : '')).toLowerCase();
  const fromFuckPilot = text.includes(FP_MARK);
  if (role === 'user' || role === 'human') return { kind: 'user', text, human: !fromFuckPilot, fromFuckPilot };
  if (role === 'assistant' || role === 'model') return { kind: 'assistant', text, fromFuckPilot };
  if (role === 'system') return { kind: 'system', text, fromFuckPilot };
  if (entry.kind === 'message') return { kind: 'assistant', text, fromFuckPilot };
  return null;
}

export function itemsFromRead(payload) {
  const result = payload?.result && typeof payload.result === 'object' && !Array.isArray(payload.result)
    ? payload.result
    : payload;
  const entries = Array.isArray(result?.entries) ? result.entries : [];
  const items = [];
  for (const entry of entries) {
    const item = entryToItem(entry);
    if (item) items.push(item);
  }
  return items;
}

export function readStateOf(payload) {
  const result = payload?.result && typeof payload.result === 'object' && !Array.isArray(payload.result)
    ? payload.result
    : payload;
  return String(result?.state || '').toLowerCase();
}

// A turn is identified by the messages in it, not by how FuckPilot reads its tool rows.
// Hashing parsed tool items made every reader change (Codex diff rows, a new output
// field) look like a new turn, and the watcher judged finished turns again.
export const FINGERPRINT_VERSION = 'm1:';

export function turnFingerprint(items) {
  const parts = (items || [])
    .filter((item) => item.kind === 'user' || item.kind === 'assistant')
    .map((item) => `${item.kind}:${item.fromFuckPilot ? 1 : 0}:${sha1(String(item.text || '').slice(0, 8000))}`);
  return FINGERPRINT_VERSION + sha1(parts.join('\n'));
}

export function turnReady({ items = [], readState = '', listState = '' } = {}) {
  if (listState === 'working' || readState === 'working') return false;
  if (!items.length) return false;
  const last = items[items.length - 1];
  if (last.fromFuckPilot || last.kind === 'user') return false;
  return last.kind === 'assistant' || last.kind === 'tool' || last.kind === 'system';
}

const DELIVERY_ID = /^[A-Za-z0-9_.:-]{4,120}$/;

/** One token per roast record. Confirmation matches this id, not an older roast's wording. */
export function deliveryToken(recordId) {
  const id = String(recordId || '');
  if (!DELIVERY_ID.test(id)) return '';
  return `[FuckPilot delivery ${id}]`;
}

export function messageWithDeliveryToken(message, recordId) {
  const token = deliveryToken(recordId);
  const body = String(message || '').trim();
  if (!token) return body;
  if (body.includes(token)) return body;
  return `${body}\n${token}`;
}

export function deliveryTokenLanded(items, recordId) {
  const token = deliveryToken(recordId);
  if (!token) return false;
  return (items || []).some((item) => item?.kind === 'user' && typeof item.text === 'string' && item.text.includes(token));
}

export function acceptance(payload) {
  const result = payload?.result && typeof payload.result === 'object' ? payload.result : {};
  const receipt = result.receipt && typeof result.receipt === 'object' ? result.receipt : {};
  const requestId = typeof result.requestId === 'string' ? result.requestId
    : typeof result.request_id === 'string' ? result.request_id
    : typeof receipt.requestId === 'string' ? receipt.requestId : '';
  const status = String(result.status || '').toLowerCase();
  const accepted = result.accepted === true || status === 'accepted';
  return { accepted, requestId };
}

export function parseCliJson(stdout) {
  const text = String(stdout || '').trim();
  const start = text.indexOf('{');
  if (start < 0) {
    const error = new Error('orca_cli_output');
    error.code = 'orca_cli_output';
    throw error;
  }
  let parsed;
  try { parsed = JSON.parse(text.slice(start)); } catch {
    const error = new Error('orca_cli_output');
    error.code = 'orca_cli_output';
    throw error;
  }
  if (parsed && parsed.ok === false) {
    const raw = parsed.error?.code || parsed.code;
    const code = typeof raw === 'string' && /^[a-z0-9_]{1,64}$/i.test(raw) ? raw : 'orca_cli_refused';
    const error = new Error(code);
    error.code = code;
    throw error;
  }
  return parsed;
}

export function runOrca(args, { bin, timeoutMs = 20000, json = true } = {}) {
  const exe = bin || resolveOrcaBin();
  if (!exe) {
    const error = new Error('orca_cli_missing');
    error.code = 'orca_cli_missing';
    return Promise.reject(error);
  }
  return new Promise((resolve, reject) => {
    execFile(exe, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' }, (err, stdout) => {
      if (err && !stdout) {
        const error = new Error(err.killed ? 'orca_cli_timeout' : 'orca_cli_failed');
        error.code = error.message;
        reject(error);
        return;
      }
      if (!json) {
        resolve(String(stdout || ''));
        return;
      }
      try { resolve(parseCliJson(stdout)); } catch (error) { reject(error); }
    });
  });
}

export async function sendChat(sessionId, text, run = runOrca) {
  const target = canonicalSessionId(sessionId);
  const body = String(text || '');
  if (!target || !body.trim() || body.length > 20000) return { accepted: false, code: 'invalid_target' };
  try {
    const payload = await run(['agent', 'send', target, '--text', body, '--json']);
    return { ...acceptance(payload), code: '' };
  } catch (err) {
    return { accepted: false, requestId: '', code: err.code || 'orca_cli_failed' };
  }
}

// Present so `fuckpilot hook orca` stays a no-op. Judging belongs to the watcher,
// which can see every Orca session. A hook installed into Orca's own status hooks would
// fight Orca and double-supervise agents that already have a FuckPilot hook.
export function parseHookInput(raw) {
  return {
    hookEvent: 'Stop',
    adapter: id,
    sessionId: canonicalSessionId(raw?.orcaSessionId || raw?.session_id || '') || '',
    transcriptPath: '',
    cwd: '',
    model: '',
    lastAssistantMessage: '',
    lastUserInput: '',
    continuation: false,
    raw: raw || {},
  };
}

export function shouldJudgeStop() {
  return false;
}

export function stopOutput() {
  return '{}';
}
