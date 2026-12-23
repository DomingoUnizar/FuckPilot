// Codex only runs the hooks its user has allowed. Opening FuckPilot is meant to be enough, so FuckPilot allows its own
// hooks through Codex's local interface (`codex app-server`) and says so on screen; disconnecting takes it back.
// Whether Codex really listens to us is Codex's answer and never our guess: without a yes it is "one step left".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { codexDir, fpPaths } from './paths.mjs';
import { appendLog, fileDigest, readJSON, writeJSONAtomic } from './util.mjs';
import { loadConfig } from './config.mjs';
import { readState } from './store.mjs';
import * as codex from './adapters/codex.mjs';
import { hookSpots } from './adapters/codex-config.mjs';
import { defaultScriptPath, isOurCommand, isValidNodeCommand, normalizeCommandPath, readConfigJSON, which, whichNode } from './adapters/common.mjs';

const WINDOWS = process.platform === 'win32';
// The first start of a program this size can take many seconds while a virus scanner reads it; later ones take 0.3 s.
const ANSWER_MS = 30000;
const ALL_ANSWERS_MS = 45000;
// Without plugins Codex does not begin to download its plugin list just because we ask something.
const INTERFACE = ['app-server', '-c', 'features.plugins=false'];

// ---- which Codex can we ask? ------------------------------------------------------------------

const isFile = (file) => { try { return fs.statSync(file).isFile(); } catch { return false; } };
const names = (dir) => { try { return fs.readdirSync(dir); } catch { return []; } };

/** Existing files at dir/step/step…, newest first. A step is a name or a pattern. */
function find(dir, ...steps) {
  return steps
    .reduce((dirs, step) => dirs.flatMap((d) => (typeof step === 'string' ? [step] : names(d).filter((n) => step.test(n))).map((n) => path.join(d, n))), [dir])
    .filter(isFile)
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
}

function registry(...args) {
  return new Promise((resolve) => execFile('reg.exe', ['query', ...args], { encoding: 'utf8', windowsHide: true, timeout: 5000 }, (_, out) => resolve(out || '')));
}

/** The Codex desktop app. Windows keeps Store apps in a folder that cannot be listed, but the registry knows it. */
async function desktopApps() {
  if (process.platform === 'darwin') return ['/Applications', path.join(os.homedir(), 'Applications')].flatMap((d) => find(d, 'Codex.app', 'Contents', 'Resources', 'codex'));
  if (!WINDOWS) return [];
  const packages = 'HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\Repository\\Packages';
  const keys = (await registry(packages, '/f', 'OpenAI.Codex_', '/k')).match(/HKEY_[^\r\n]*\\OpenAI\.Codex_\S+/g) || [];
  const folders = await Promise.all(keys.map(async (key) => /REG_SZ\s+(.+?)\s*$/m.exec(await registry(key, '/v', 'PackageRootFolder'))?.[1]));
  return folders.filter(Boolean).flatMap((d) => find(d, 'app', 'resources', 'codex.exe'));
}

/** How to start this file. npm's `codex` is a script that needs a Node; other Windows package managers leave a .cmd. */
function startable(file) {
  let real = file;
  try { real = fs.realpathSync(file); } catch { /* not there: the checks below say so */ }
  const script = [real, path.join(path.dirname(file), 'node_modules', '@openai', 'codex', 'bin', 'codex.js')].find((f) => /\.m?js$/.test(f) && isFile(f));
  if (script) {
    // inside the desktop app process.execPath is the app itself
    const node = !process.versions.electron ? process.execPath : isFile(fpPaths().nodeBin) ? fpPaths().nodeBin : whichNode();
    return node && { cmd: node, args: [script, ...INTERFACE] };
  }
  if (!WINDOWS) return isFile(real) && { cmd: real, args: INTERFACE };
  const exe = [real, `${file}.exe`].find((f) => /\.exe$/i.test(f) && isFile(f));
  if (exe) return { cmd: exe, args: INTERFACE };
  const batch = [real, `${file}.cmd`].find((f) => /\.(cmd|bat)$/i.test(f) && isFile(f) && !/[%"&|<>^]/.test(f));
  return batch && { cmd: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', `""${batch}" ${INTERFACE.join(' ')}"`], windowsVerbatimArguments: true };
}

/** Every Codex on this computer we could ask, the one that updates itself first. They share one config and one kind of approval. */
export async function codexPrograms() {
  const chosen = process.env.FUCKPILOT_CODEX_PROGRAM;
  if (chosen) return chosen === 'off' ? [] : [startable(chosen)].filter(Boolean);
  const home = os.homedir();
  const name = WINDOWS ? 'codex.exe' : 'codex';
  const platform = { win32: /^windows-/, darwin: /^macos-/ }[process.platform] || /^linux-/;
  const files = [
    ...await desktopApps(),
    which('codex'),
    // an app started from the dock or a menu does not see the PATH of the terminal
    ...(WINDOWS ? find(process.env.LOCALAPPDATA || '', 'OpenAI', 'Codex', 'bin', /./, name) : [
      ...['/opt/homebrew/bin', '/usr/local/bin', ...['.local', '.npm-global', '.volta', '.bun'].map((d) => path.join(home, d, 'bin'))].flatMap((d) => find(d, name)),
      ...find(path.join(home, '.nvm', 'versions', 'node'), /./, 'bin', name),
    ]),
    ...['.vscode', '.vscode-insiders', '.cursor', '.windsurf'].flatMap((d) => find(path.join(home, d, 'extensions'), /^openai\.chatgpt-/, 'bin', platform, name)),
  ];
  return [...new Set(files.filter(Boolean))].map(startable).filter(Boolean);
}

// ---- one short conversation --------------------------------------------------------------------

/** Start this Codex's local interface, do `work(call)` with it and end it again. Settles when it has ended. */
export function talk({ cmd, args, windowsVerbatimArguments }, answerMs, work) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: codexDir(), env: { ...process.env, CODEX_HOME: codexDir() }, windowsHide: true, windowsVerbatimArguments, stdio: ['pipe', 'pipe', 'ignore'] });
    const waiting = new Map();
    let sent = 0;
    let buffer = '';
    let done = false;
    const finish = (settle) => (value) => {
      if (done) return;
      done = true;
      clearTimeout(limit);
      if (!child.pid || child.exitCode !== null) return settle(value);
      const force = setTimeout(() => {
        if (WINDOWS) execFile('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { windowsHide: true }, () => {});
        else child.kill();
        setTimeout(() => settle(value), 2000);
      }, 3000);
      child.once('exit', () => { clearTimeout(force); settle(value); });
      child.stdin.end(); // Codex leaves by itself when nobody talks to it any more
    };
    const fail = finish(reject);
    const limit = setTimeout(() => fail(new Error('no answer')), answerMs);
    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
    const call = (method, params) => new Promise((ok, no) => { waiting.set(++sent, { ok, no }); send({ id: sent, method, params }); });
    child.on('error', fail);
    child.on('exit', (code) => fail(new Error(`ended with ${code}`)));
    child.stdin.on('error', () => {});
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      for (let end; (end = buffer.indexOf('\n')) >= 0; buffer = buffer.slice(end + 1)) {
        let message;
        try { message = JSON.parse(buffer.slice(0, end)); } catch { continue; }
        const asked = !message.method && waiting.get(message.id);
        if (!asked) continue;
        waiting.delete(message.id);
        if (message.error) asked.no(new Error(String(message.error.message || 'refused').slice(0, 200)));
        else asked.ok(message.result);
      }
    });
    (async () => {
      await call('initialize', { clientInfo: { name: 'fuckpilot', title: 'FuckPilot', version: '1' } });
      send({ method: 'initialized' });
      return work(call);
    })().then(finish(resolve), fail);
  });
}

const realPath = (file) => { try { return normalizeCommandPath(fs.realpathSync(file)); } catch { return normalizeCommandPath(file); } };

/** What Codex says about our hooks, after allowing those that are exactly the ones we installed. */
async function askAbout(program, { approve, enable, script, answerMs }) {
  return talk(program, answerMs, async (call) => {
    const ours = async () => {
      const { data } = await call('hooks/list', { cwds: [codexDir()] });
      const hooks = data.flatMap((entry) => entry.hooks).filter((h) => h.handlerType === 'command' && isOurCommand(h.command) && realPath(h.sourcePath) === realPath(codex.configPath()));
      return [...new Map(hooks.map((h) => [h.key, h])).values()];
    };
    const hooks = await ours();
    const wanted = hooks.filter((h) => !h.isManaged && isValidNodeCommand(h.command, script) && (h.enabled ? needsApproval(h) : enable));
    if (!approve || !wanted.length) return hooks;
    const value = Object.fromEntries(wanted.map((h) => [h.key, { trusted_hash: h.currentHash, ...(h.enabled ? {} : { enabled: true }) }]));
    try {
      await call('config/batchWrite', { edits: [{ keyPath: 'hooks.state', value, mergeStrategy: 'upsert' }], reloadUserConfig: true });
    } catch (err) {
      appendLog(fpPaths().daemonLog, `codex approval: not accepted, ${err.message}`);
    }
    return ours();
  });
}

const needsApproval = (hook) => ['untrusted', 'modified'].includes(hook.trustStatus);

// ---- what we know, and keeping it current --------------------------------------------------------

/** Codex's answer holds for exactly these files. */
function files() {
  const at = fs.statSync(codex.configPath(), { throwIfNoEntry: false })?.mtimeMs || 0;
  return { at, hooks: `${at}:${fileDigest(codex.configPath())}`, config: fileDigest(codex.mcpConfigPath()) };
}

function hookCount() {
  try { return [...hookSpots(readConfigJSON(codex.configPath()).hooks).keys()].filter((h) => isOurCommand(h?.command)).length; } catch { return 0; }
}

const STEPS = { pending: 'codexPending', disabled: 'codexDisabled', off: 'codexOff' };
/** What is left to do for the user, in the words of the command line. */
export const codexStep = (state, t) => t(STEPS[state] || 'codexUnknown');

let asking = false;
const watching = new Set(); // whoever shows the answer on screen, told after every question no matter who asked it

function lastAnswer() {
  const hooks = hookCount();
  if (!hooks) return null;
  const now = files();
  const saved = readJSON(fpPaths().codexApproval, null);
  const last = saved?.hooks === now.hooks ? saved : null;
  let state = last?.state || 'unknown';
  // A Codex we cannot ask may still run our hooks. One that ran since they were installed is proof enough.
  if (state === 'unknown' && Object.values(readState().sessions || {}).some((s) => s.adapter === 'codex' && s.lastSeen > now.at)) state = 'approved';
  return { state, hooks, current: last?.config === now.config };
}

/**
 * Codex's last word on our hooks, or null while they are not installed.
 *   approved  Codex runs them
 *   pending   not allowed yet, and allowing them did not work
 *   disabled  the user switched them off in Codex; only the user switches them on again
 *   off       Codex does not load them at all (its hooks feature is off, or only managed hooks are permitted)
 *   unknown   no Codex on this computer answered
 *   checking  being asked right now
 */
export function codexApproval() {
  const last = lastAnswer();
  return last && asking && last.state !== 'approved' ? { ...last, state: 'checking' } : last;
}

async function sync(options) {
  const known = codexApproval();
  if (!known || (known.current && known.state === 'approved')) return known;
  let hooks = null;
  const until = Date.now() + ALL_ANSWERS_MS;
  asking = true;
  try {
    for (const program of await codexPrograms()) {
      if (Date.now() > until) break;
      try {
        hooks = await askAbout(program, options);
        break;
      } catch (err) {
        appendLog(fpPaths().daemonLog, `codex approval: ${path.basename(program.cmd)} ${err.message}`);
      }
    }
  } finally {
    asking = false;
  }
  if (hooks || known.state === 'unknown') {
    const state = !hooks ? 'unknown'
      : hooks.length < hookCount() ? 'off'
        : hooks.some((h) => !h.enabled) ? 'disabled'
          : hooks.some(needsApproval) ? 'pending' : 'approved';
    const { hooks: spot, config } = files();
    writeJSONAtomic(fpPaths().codexApproval, { state, hooks: spot, config });
  }
  for (const tell of watching) tell();
  return codexApproval();
}

let queue = Promise.resolve();

/**
 * Make Codex run our hooks, and remember its answer. `approve: false` only asks. `enable` is for a click by the user:
 * it also switches on what was switched off in Codex.
 */
export function syncCodexApproval({ approve = true, enable = false, script = loadConfig().installedScript || defaultScriptPath(), answerMs = ANSWER_MS } = {}) {
  const turn = queue.then(() => sync({ approve, enable, script, answerMs }));
  queue = turn.catch(() => {});
  return turn;
}

/** Codex's word as of now, never "checking". Changes nothing, and only asks when one of the two files changed since the last answer. */
export async function currentCodexApproval() {
  const last = lastAnswer();
  return last && !last.current ? syncCodexApproval({ approve: false }) : last;
}

/** While FuckPilot runs: ask at once when one of the two files changed, and now and then after a failure. */
export function watchCodexApproval({ onAnswer = () => {}, everyMs = 5000 } = {}) {
  let tried = '';
  let failures = 0;
  let next = 0;
  let busy = false;
  const look = async () => {
    if (busy) return;
    busy = true;
    try {
      const known = codexApproval();
      const open = known && (!known.current || ['unknown', 'pending'].includes(known.state));
      if (!open || (JSON.stringify(files()) === tried && Date.now() < next)) return;
      const answer = await syncCodexApproval();
      tried = JSON.stringify(files());
      failures = answer?.state === 'approved' ? 0 : failures + 1;
      next = Date.now() + Math.min(30, 2 ** (failures - 1)) * 60000;
    } catch (err) {
      appendLog(fpPaths().daemonLog, `codex approval: ${err.message}`);
    } finally {
      busy = false;
    }
  };
  const timer = setInterval(look, everyMs);
  timer.unref();
  watching.add(onAnswer);
  void look();
  return { stop: () => { clearInterval(timer); watching.delete(onAnswer); } };
}
