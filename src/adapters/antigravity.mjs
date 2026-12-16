// Google Antigravity (App, CLI): hooks.json maps hook names to event lists.
// A Stop hook that answers {"decision":"continue","reason": ...} re-enters the agent loop and
// injects the reason into the conversation. Only App-managed sidecars can use --as-user.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { geminiDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, hookCommand, isOurCommand } from './common.mjs';

export const id = 'antigravity';
export const name = 'Antigravity';
export const kind = 'hook';
const HOOK_NAME = 'fuckpilot';
const SIDECAR = 'fuckpilot-delivery';

function files() {
  const root = path.join(geminiDir(), 'config');
  return { manifest: path.join(root, 'sidecars', SIDECAR, 'sidecar.json'), settings: path.join(root, 'config.json') };
}

function managed(doc) {
  return doc.display_name === 'FuckPilot' && Array.isArray(doc.args) && doc.args[1] === 'antigravity-sidecar'
    && doc.args[2] === '--managed-v1' && /(^|[\\/])fuckpilot\.mjs$/i.test(doc.args[0]);
}

// Only the application installer wires the App integration. No runtime hook
// edits global settings. Existing disabled or third-party entries stay intact.
export function installSidecar({ script, nodePath = process.execPath } = {}) {
  if (!script || !agentApiPath()) return { configured: false, reason: 'not_app' };
  const { manifest, settings } = files();
  const cfg = readConfigJSON(settings);
  const old = readConfigJSON(manifest);
  const exists = fs.existsSync(manifest);
  if (cfg.sidecars != null && (typeof cfg.sidecars !== 'object' || Array.isArray(cfg.sidecars))) throw new Error('invalid_sidecar_settings');
  if (exists && !managed(old) || !exists && cfg.sidecars?.[SIDECAR] != null) {
    return { configured: false, reason: 'sidecar_name_in_use' };
  }
  const doc = { display_name: 'FuckPilot', command: path.resolve(nodePath),
    args: [path.resolve(script), 'antigravity-sidecar', '--managed-v1'], restart_policy: 'on-failure' };
  if (JSON.stringify(doc) !== JSON.stringify(old)) {
    if (exists) backupFile(manifest);
    writeConfigJSON(manifest, doc);
  }
  if (!cfg.sidecars?.[SIDECAR]) {
    backupFile(settings);
    (cfg.sidecars ||= {})[SIDECAR] = { enabled: true };
    writeConfigJSON(settings, cfg);
  }
  return { configured: cfg.sidecars[SIDECAR].enabled === true };
}

export function uninstallSidecar() {
  const { manifest, settings } = files();
  if (!fs.existsSync(manifest) || !managed(readConfigJSON(manifest))) return false;
  const cfg = readConfigJSON(settings);
  if (cfg.sidecars?.[SIDECAR]) {
    backupFile(settings);
    delete cfg.sidecars[SIDECAR];
    if (!Object.keys(cfg.sidecars).length) delete cfg.sidecars;
    writeConfigJSON(settings, cfg);
  }
  backupFile(manifest);
  fs.unlinkSync(manifest);
  const parent = path.dirname(manifest);
  if (!fs.readdirSync(parent).length) fs.rmdirSync(parent);
  return true;
}

export function configPaths() {
  const g = geminiDir();
  // Current CLI, IDE and App share the customization file. Remove our legacy CLI
  // entry on uninstall, but never install two callbacks for a single execution.
  return ['config', 'antigravity', 'antigravity-cli', 'antigravity-ide'].some(dir => fs.existsSync(path.join(g, dir)))
    ? [path.join(g, 'config', 'hooks.json')] : [];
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
  return h && h.enabled !== false && Array.isArray(h.Stop) && h.Stop.some((x) => isOurCommand(x?.command));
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
      UserPromptSubmit: [{ type: 'command', command: cmd, timeout: 15 }],
      Stop: [{ type: 'command', command: cmd, timeout: 120 }],
    };
    writeConfigJSON(file, doc);
    results.push({ file, backup });
  }
  const sidecar = opts.command ? undefined : installSidecar(opts);
  return { sidecar, file: results.map((r) => r.file).join(' + '), backup: results.map((r) => r.backup).filter(Boolean).join(' + ') || null, command: cmd, note: null };
}

export function uninstall() {
  let changed = uninstallSidecar();
  const files = [];
  for (const file of [...configPaths(), path.join(geminiDir(), 'antigravity-cli', 'hooks.json')]) {
    if (!fs.existsSync(file)) continue;
    const doc = readConfigJSON(file);
    if (!doc[HOOK_NAME]?.Stop?.some(x => isOurCommand(x?.command))) continue;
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
    hookEvent: j.hookEventName || j.hook_event_name || 'Stop',
    adapter: id,
    sessionId: j.conversationId || j.session_id || '',
    transcriptPath: expandHome(j.transcriptPath || ''),
    cwd: j.cwd || (Array.isArray(j.workspacePaths) ? j.workspacePaths[0] : '') || '',
    model: j.modelName || '',
    lastUserInput: typeof j.prompt === 'string' ? j.prompt : typeof j.lastUserInput === 'string' ? j.lastUserInput : '',
    lastAssistantMessage: '',
    continuation: !!j.continuationActive || /^\s*\[FuckPilot\b/.test(j.lastUserInput || ''),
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
  if (!evt.fullyIdle || !evt.sessionId || evt.raw?.error) return false;
  return !['USER_CANCELED', 'ERROR', 'MAX_TOKEN_BUDGET_EXCEEDED', 'MAX_INVOCATIONS', 'MAX_FORCED_INVOCATIONS'].includes(evt.terminationReason);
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

export function probeStandaloneFailure() {
  const cmd = agentApiCommand();
  if (!cmd || process.env.ANTIGRAVITY_LS_ADDRESS) throw new Error('standalone_probe_unavailable');
  return executeAgentApi(cmd, '00000000-0000-0000-0000-000000000000', 'local-delivery-check');
}

// Called only by the optional App sidecar. A zero exit is a submission, never a receipt.
export function sendAsUser(conversationId, text) {
  const cmd = agentApiCommand();
  if (!cmd) return Promise.resolve({ status: 'failed', code: 'agentapi_missing' });
  if (!/^[a-z0-9][a-z0-9-]{7,79}$/i.test(conversationId) || !text || text.includes('\0')) {
    return Promise.resolve({ status: 'failed', code: 'invalid_target' });
  }
  if (!process.env.ANTIGRAVITY_LS_ADDRESS) return Promise.resolve({ status: 'failed', code: 'sidecar_required' });
  return executeAgentApi(cmd, conversationId, text);
}

// Kept separate so a non-sidecar regression check can run the actual bundled
// executable against a nonexistent target, without exposing stdout or stderr.
function executeAgentApi(cmd, conversationId, text) {
  return new Promise(resolve => {
    execFile(cmd.file, [...cmd.prefix, 'send-message', '--as-user', conversationId, text],
      { shell: false, windowsHide: true, timeout: 30000, maxBuffer: 65536 }, (err, stdout, stderr) => {
        const exitCode = Number.isInteger(err?.code) ? err.code : undefined;
        // agentapi returns JSON errors on stdout. Node's err.message embeds every argument.
        const output = [stdout, stderr].map(v => String(v || '').trim()).filter(Boolean);
        if (err?.killed || err?.signal) return resolve({ status: 'unconfirmed', code: 'agentapi_timeout' });
        if (output.some(v => /ANTIGRAVITY_LS_ADDRESS|only available to sidecars/i.test(v))) {
          return resolve({ status: 'failed', code: 'sidecar_required', exitCode });
        }
        for (const value of output) {
          let result;
          try { result = JSON.parse(value); } catch { continue; }
          if (result?.error || result?.ok === false || result?.success === false) {
            return resolve({ status: 'failed', code: 'agentapi_rejected', exitCode });
          }
        }
        if (err) {
          if (['ENOENT', 'EACCES', 'EPERM'].includes(err.code)) return resolve({ status: 'failed', code: 'agentapi_spawn' });
          return resolve({ status: 'unconfirmed', code: 'agentapi_exit', exitCode });
        }
        if (stderr.trim() || /^error\b/i.test(stdout.trim())) return resolve({ status: 'unconfirmed', code: 'agentapi_invalid_response' });
        resolve({ status: 'sent' });
      });
  });
}
