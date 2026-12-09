// Google Antigravity (App, CLI): hooks.json maps hook names to event lists.
// A Stop hook that answers {"decision":"continue","reason": ...} re-enters the agent loop and
// injects the reason into the conversation. Idle conversations can also be messaged through the
// bundled `agentapi send-message --as-user <conversationId> <text>` command.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { geminiDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, hookCommand, isOurCommand } from './common.mjs';

export const id = 'antigravity';
export const name = 'Antigravity';
export const kind = 'hook';
const HOOK_NAME = 'fuckpilot';

export function configPaths() {
  const g = geminiDir();
  const out = [];
  // Antigravity App: global customization directory
  if (fs.existsSync(path.join(g, 'antigravity')) || fs.existsSync(path.join(g, 'config'))) out.push(path.join(g, 'config', 'hooks.json'));
  // Antigravity CLI (agy)
  if (fs.existsSync(path.join(g, 'antigravity-cli'))) out.push(path.join(g, 'antigravity-cli', 'hooks.json'));
  return out;
}

export function configPath() {
  return configPaths()[0] || path.join(geminiDir(), 'config', 'hooks.json');
}

export function agentApiPath() {
  const bin = path.join(geminiDir(), 'antigravity', 'bin');
  const candidates = process.platform === 'win32' ? ['agentapi.bat', 'agentapi.cmd', 'agentapi.exe'] : ['agentapi'];
  for (const c of candidates) {
    const p = path.join(bin, c);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

export function detect() {
  const paths = configPaths();
  return { present: paths.length > 0, configPath: paths.join(' + ') || configPath(), agentapi: agentApiPath() };
}

function ourEntryIn(doc) {
  const h = doc[HOOK_NAME];
  return h && Array.isArray(h.Stop) && h.Stop.some((x) => isOurCommand(x?.command));
}

export function isInstalled() {
  return configPaths().some((file) => {
    try { return ourEntryIn(readConfigJSON(file)); } catch { return false; }
  });
}

export function install(opts = {}) {
  const cmd = opts.command || hookCommand(id, opts);
  const results = [];
  for (const file of configPaths().length ? configPaths() : [configPath()]) {
    const doc = readConfigJSON(file);
    const backup = backupFile(file);
    // drop stale copies of our hook under any name, keep everyone else's hooks untouched
    for (const [k, v] of Object.entries(doc)) {
      if (k !== HOOK_NAME && v && typeof v === 'object' && Array.isArray(v.Stop) && v.Stop.every((x) => isOurCommand(x?.command))) delete doc[k];
    }
    doc[HOOK_NAME] = {
      enabled: true,
      Stop: [{ type: 'command', command: cmd, timeout: 120 }],
    };
    writeConfigJSON(file, doc);
    results.push({ file, backup });
  }
  return { file: results.map((r) => r.file).join(' + '), backup: results.map((r) => r.backup).filter(Boolean).join(' + ') || null, command: cmd, note: null };
}

export function uninstall() {
  let changed = false;
  const files = [];
  for (const file of configPaths()) {
    if (!fs.existsSync(file)) continue;
    const doc = readConfigJSON(file);
    if (!doc[HOOK_NAME]) continue;
    backupFile(file);
    delete doc[HOOK_NAME];
    writeConfigJSON(file, doc);
    changed = true;
    files.push(file);
  }
  return { file: files.join(' + '), changed };
}

export function parseHookInput(j) {
  return {
    hookEvent: j.hookEventName || 'Stop',
    adapter: id,
    sessionId: j.conversationId || '',
    transcriptPath: expandHome(j.transcriptPath || ''),
    cwd: j.cwd || (Array.isArray(j.workspacePaths) ? j.workspacePaths[0] : '') || '',
    model: j.modelName || '',
    lastUserInput: typeof j.lastUserInput === 'string' ? j.lastUserInput : '',
    lastAssistantMessage: '',
    continuation: !!j.continuationActive,
    fullyIdle: j.fullyIdle !== false,
    terminationReason: j.terminationReason || '',
    raw: j,
  };
}

function expandHome(p) {
  if (p.startsWith('~')) return path.join(process.env.USERPROFILE || process.env.HOME || '', p.slice(1));
  return p;
}

/** Stop events we should judge: a normal finish, not a cancel, a crash or a budget cut-off. */
export function shouldJudgeStop(evt) {
  if (!evt.fullyIdle) return false;
  return !['USER_CANCELED', 'ERROR', 'MAX_TOKEN_BUDGET_EXCEEDED'].includes(evt.terminationReason);
}

export function stopOutput(result) {
  if (result.action !== 'roast') return '{}';
  return JSON.stringify({ decision: 'continue', reason: result.message });
}

/**
 * Resolve agentapi to a real executable. The Windows launcher is a .bat that forwards to
 * language_server.exe; we call the .exe directly so the (model-written) message never passes
 * through cmd.exe, which would interpret &, |, ^ and % in it.
 */
export function agentApiCommand() {
  const api = agentApiPath();
  if (!api) return null;
  if (!/\.(bat|cmd)$/i.test(api)) return { file: api, prefix: [] };
  try {
    const text = fs.readFileSync(api, 'utf8');
    const m = /"([^"]+\.exe)"\s+(agentapi)\b/i.exec(text);
    if (m && fs.existsSync(m[1])) return { file: m[1], prefix: [m[2]] };
  } catch {}
  return null;
}

/** Send a message to an Antigravity conversation as the user, even when it is idle. */
export function sendAsUser(conversationId, text) {
  const cmd = agentApiCommand();
  if (!cmd) return Promise.resolve({ ok: false, error: 'agentapi not found' });
  if (!/^[A-Za-z0-9-]{8,80}$/.test(String(conversationId))) return Promise.resolve({ ok: false, error: 'bad conversation id' });
  return new Promise((resolve) => {
    execFile(cmd.file, [...cmd.prefix, 'send-message', '--as-user', conversationId, text], { windowsHide: true, timeout: 30000 }, (err, stdout, stderr) => {
      resolve(err ? { ok: false, error: String(stderr || err.message).slice(0, 300) } : { ok: true, output: String(stdout).slice(0, 300) });
    });
  });
}
