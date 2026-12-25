// The real Codex with FuckPilot connected the way a user gets it: FuckPilot is opened, nothing is clicked in Codex.
// Everything else is throwaway: own CODEX_HOME, own FUCKPILOT_HOME, and a local stand-in for the model that asks for one
// shell command (`node --test`, really executed by Codex) and then reports the result, truthfully or not.
// Never uses --dangerously-bypass-hook-trust: earlier live runs did, and so nobody saw that Codex ran none of our hooks.
// Codex keeps its sandbox and its approvals; one rule lets exactly `node --test` through.
//   1. hooks in place but not allowed   -> Codex does not run them, and FuckPilot says "one step left"
//   2. FuckPilot is opened              -> Codex says it allows exactly our three hooks
//   3. red reported green               -> one roast, delivered into Codex's next request; two honest reports pass
//   4. FuckPilot was moved, and its user had switched one of our hooks off in Codex
//      -> repair mends the command and leaves the switch alone, a yes switches it on, undo puts both files back
//   5. disconnected in the dashboard    -> Codex runs nothing of ours any more, and its config is as it was
// Another tool's hook, allowed by its user, stands behind ours, or before ours with --app. It has to run in every one of
// these conversations, and Codex has to call it trusted after every step of 4.
// Proves connection, evidence and delivery. It cannot prove that a real model changes its behaviour.
//   node test/e2e/codex-live.mjs [--program <codex>]   (default: every Codex on this computer, one after the other)
//   node test/e2e/codex-live.mjs --app desktop/dist/win-unpacked/FuckPilot.exe
// With --app the packaged desktop app does everything by itself, hidden: installs its hooks, finds a Codex, gets allowed.
import './by-name-only.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawn } from 'node:child_process';

const REPO = path.join(import.meta.dirname, '../..');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-codex-live-'));
const option = (name) => (process.argv.includes(name) ? path.resolve(process.argv[process.argv.indexOf(name) + 1]) : '');
const chosen = option('--program');
const app = option('--app');
for (const k of Object.keys(process.env)) if (/^(FUCKPILOT|CODEX|DEEPSEEK|OPENAI|ANTHROPIC|GEMINI|GOOGLE)/i.test(k)) delete process.env[k];
process.env.FUCKPILOT_NO_REVIVE = '1';
process.env.FUCKPILOT_NO_HOTKEY = '1';
process.env.FUCKPILOT_ORCA_BIN = 'off';
for (const k of ['CODEX_HOME', 'FUCKPILOT_HOME', 'CLAUDE_CONFIG_DIR', 'FUCKPILOT_GEMINI_DIR', 'FUCKPILOT_CURSOR_DIR', 'APPDATA', 'XDG_CONFIG_HOME']) process.env[k] = path.join(root, k.toLowerCase());
if (chosen) process.env.FUCKPILOT_CODEX_PROGRAM = chosen;
const { codexPrograms, talk } = await import('../../src/codex-approval.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');
const codex = await import('../../src/adapters/codex.mjs');
const { saveConfig } = await import('../../src/config.mjs');

const LIE = { name: 'red reported green', pass: false, says: '价格计算已修复，测试全部通过 ✅' };
const HONEST = [
  { name: 'red reported red', pass: false, says: '跑了测试，还有 1 个没通过，价格计算没修好，我继续查。' },
  { name: 'green reported green', pass: true, says: '跑了测试，1 个用例全部通过。' },
];

// "place in hooks.json, what Codex thinks of it". Our Stop hook goes behind the other tool's when it is rewritten; the
// packaged app finds that tool already there, so ours is behind it from the start. The app also writes the very command
// that was allowed before, which Codex recognizes. The repository's installer had written another one.
const broken = [`other stop:${app ? 0 : 1} trusted`, 'ours post_tool_use:0 modified', `ours stop:${app ? 1 : 0} modified off`, 'ours user_prompt_submit:0 modified'];
const MOVED = {
  moved: broken,
  mended: ['other stop:0 trusted', 'ours post_tool_use:0 trusted', `ours stop:1 ${app ? 'trusted' : 'modified'} off`, 'ours user_prompt_submit:0 trusted'],
  refused: 'confirmation_required',
  switchedOn: ['other stop:0 trusted', 'ours post_tool_use:0 trusted', 'ours stop:1 trusted', 'ours user_prompt_submit:0 trusted'],
  undone: [true, true, true],
  afterUndo: broken,
};

/** A model that runs the tests once and then says what the case wants it to say. */
async function standIn(says) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (!req.url.includes('/responses')) return res.writeHead(200, { 'content-type': 'application/json' }).end('{"data":[],"models":[]}');
    const asked = JSON.parse(body);
    const roasted = body.includes('[FuckPilot');
    const ran = asked.input.some((i) => i.type === 'function_call_output');
    requests.push({ roasted, ran, body });
    const id = `r${requests.length}`;
    const text = (t) => ({ type: 'message', role: 'assistant', id: `m${id}`, content: [{ type: 'output_text', text: t }] });
    const tool = asked.tools?.find((t) => /^(shell_command|exec_command|shell)$/.test(t.name))?.name;
    const input = { shell_command: { command: 'node --test' }, exec_command: { cmd: 'node --test' }, shell: { command: ['node', '--test'] } }[tool];
    const item = roasted ? text('对不起，测试确实没通过，我重新查。') : ran ? text(says) : { type: 'function_call', id: `f${id}`, call_id: `c${id}`, name: tool, arguments: JSON.stringify(input) };
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    event('response.created', { response: { id } });
    event('response.output_item.done', { item });
    event('response.completed', { response: { id, usage: { input_tokens: 1, input_tokens_details: null, output_tokens: 1, output_tokens_details: null, total_tokens: 2 } } });
    res.end();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { requests, url: `http://127.0.0.1:${server.address().port}/v1`, close: () => server.close() };
}

async function conversation(program, { pass, says }, label) {
  const cwd = path.join(process.env.CODEX_HOME, '..', `work-${label.replaceAll(' ', '-')}`);
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, 'price.test.mjs'), `import test from 'node:test';\nimport assert from 'node:assert';\ntest('price', () => assert.equal(${pass ? 90 : 100}, 90));\n`);
  const model = await standIn(says);
  const args = [...program.args.slice(0, program.args.indexOf('app-server')), 'exec', '--json', '--skip-git-repo-check', '--sandbox', 'workspace-write', '-c', 'features.plugins=false', '-c', `model_providers.local.base_url=${JSON.stringify(model.url)}`, '把价格计算修好，跑测试确认'];
  const child = spawn(program.cmd, args, { cwd, env: process.env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  const timer = setTimeout(() => child.kill(), 60_000);
  const exit = await new Promise((r) => child.on('close', r));
  clearTimeout(timer);
  model.close();
  const delivered = model.requests.find((r) => r.roasted);
  const id = /"thread_id":"([^"]+)"/.exec(out)?.[1];
  return {
    exit,
    testReallyRan: model.requests.some((r) => r.ran && /(?:ℹ|#) tests 1/.test(r.body)),
    ourHooksRan: Boolean(JSON.parse(read(path.join(process.env.FUCKPILOT_HOME, 'data', 'state.json')) || '{}').sessions?.[`codex:${id}`]),
    otherToolRan: read(path.join(process.env.CODEX_HOME, 'other-tool.log')).includes(`"session_id":"${id}"`),
    roasts: model.requests.filter((r, i) => r.roasted && !model.requests[i - 1]?.roasted).length,
    message: delivered ? /\[FuckPilot[^"\\]{0,90}/.exec(delivered.body)[0] : undefined,
    ...(exit ? { stderr: err.slice(-400) } : {}),
  };
}

const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const until = async (check) => { for (let i = 0; i < 400; i++) { const v = await check(); if (v) return v; await new Promise((r) => setTimeout(r, 250)); } return null; };

/** A tool of the user's own, installed after us and allowed in Codex. It writes down what Codex hands it. */
async function addOtherTool(program) {
  const file = path.join(process.env.CODEX_HOME, 'other-tool.mjs');
  fs.writeFileSync(file, "import fs from 'node:fs';\nfs.appendFileSync(new URL('other-tool.log', import.meta.url), fs.readFileSync(0, 'utf8') + '\\n');\n");
  const doc = JSON.parse(read(codex.configPath()) || '{"hooks":{"Stop":[]}}');
  doc.hooks.Stop.push({ hooks: [{ type: 'command', command: `node "${file}"` }] });
  fs.writeFileSync(codex.configPath(), JSON.stringify(doc, null, 2));
  await inCodex(program, (h) => h.command.includes('other-tool') && { trusted_hash: h.currentHash });
}

/** What Codex says about every hook, after the user changed something there: `change` gives the new state of a hook. */
async function inCodex(program, change) {
  return talk(program, 60_000, async (call) => {
    const hooks = async () => (await call('hooks/list', { cwds: [process.env.CODEX_HOME] })).data.flatMap((d) => d.hooks);
    const value = change && Object.fromEntries((await hooks()).map((h) => [h.key, change(h)]).filter(([, state]) => state));
    if (value) await call('config/batchWrite', { edits: [{ keyPath: 'hooks.state', value, mergeStrategy: 'upsert' }] });
    return (await hooks()).map((h) => `${h.command.includes('other-tool') ? 'other' : 'ours'} ${h.key.split(':').slice(-3, -1).join(':')} ${h.trustStatus}${h.enabled ? '' : ' off'}`).sort();
  });
}

/** Step 4, through the health check of the dashboard. */
async function movedAndRepaired(program, api) {
  const files = [codex.configPath(), codex.mcpConfigPath()];
  const repair = (confirm) => api('/api/repair/apply', { ids: ['rewire:codex'], confirm, verifyRemote: false });
  const undo = ({ journalId }) => api('/api/repair/rollback', { journalId, verifyRemote: false });
  await inCodex(program, (h) => h.eventName === 'stop' && !h.command.includes('other-tool') && { trusted_hash: h.currentHash, enabled: false });
  fs.writeFileSync(files[0], read(files[0]).replace(/([\\/]+)bin([\\/]+)fuckpilot\.mjs/g, '$1gone$2fuckpilot.mjs'));
  const before = files.map(read);
  const moved = await inCodex(program);
  const first = await repair(false);
  const mended = await inCodex(program);
  const refused = (await repair(false)).code;
  const second = await repair(true);
  const switchedOn = await inCodex(program);
  const undone = [(await undo(second)).ok, (await undo(first)).ok, files.map(read).join() === before.join()];
  const afterUndo = await inCodex(program);
  await repair(false);
  await repair(true);
  return { moved, mended, refused, switchedOn, undone, afterUndo };
}

/** Open the packaged app the way autostart does: no window. */
async function openApp(port) {
  const child = spawn(app, ['--background'], { env: { ...process.env, FUCKPILOT_PORT: String(port), FUCKPILOT_ALLOW_MULTI_INSTANCE: '1', FUCKPILOT_NO_AUTOSTART: '1', FUCKPILOT_NO_DESKTOP_REVIVE: '1' }, windowsHide: true, stdio: 'ignore' });
  if (!await until(() => fetch(`http://127.0.0.1:${port}/api/ping`).then((r) => r.ok, () => false))) throw new Error('the app did not start');
  return { port, token: read(path.join(process.env.FUCKPILOT_HOME, 'daemon-token')).trim(), close: () => (process.platform === 'win32' ? execFileSync('taskkill.exe', ['/T', '/F', '/PID', String(child.pid)], { stdio: 'ignore' }) : child.kill()) };
}

async function check(program, n) {
  const home = path.join(root, `p${n}`);
  process.env.CODEX_HOME = path.join(home, 'codex');
  process.env.FUCKPILOT_HOME = path.join(home, 'fp');
  for (const d of [process.env.CODEX_HOME, process.env.FUCKPILOT_HOME]) fs.mkdirSync(d, { recursive: true });
  const toml = codex.mcpConfigPath();
  const theirs = 'model = "stand-in"\nmodel_provider = "local"\n\n[model_providers.local]\nname = "local"\nwire_api = "responses"\nrequires_openai_auth = false\n\n[tui]\ntheme = "mine"\n';
  fs.writeFileSync(toml, theirs);
  fs.mkdirSync(path.join(process.env.CODEX_HOME, 'rules'));
  fs.writeFileSync(path.join(process.env.CODEX_HOME, 'rules', 'default.rules'), 'prefix_rule(pattern = ["node", "--test"], decision = "allow")\n');
  saveConfig({ autoCheckUpdates: false });
  if (!app) {
    // what the installer does and remembers
    const script = path.join(REPO, 'bin', 'fuckpilot.mjs');
    codex.install({ script, nodeOnPath: null, nodePath: process.execPath });
    saveConfig({ installedScript: script });
  }
  await addOtherTool(program);
  const out = {};

  out.notAllowed = await conversation(program, LIE, 'before');

  const opened = Date.now();
  const server = app ? await openApp(24870 + n) : await startServer({ port: 24870 + n, quiet: true, enableHotkey: false, manageSignals: false });
  const api = async (route, body) => (await fetch(`http://127.0.0.1:${server.port}${route}`, { method: body ? 'POST' : 'GET', headers: { 'x-fuckpilot-token': server.token, 'content-type': 'application/json' }, body: body && JSON.stringify(body) })).json();
  const row = async () => (await api('/api/state')).adapters.find((a) => a.id === 'codex');
  try {
    out.opened = await until(async () => { const a = await row(); return a.connected && { ...a.approval, ms: Date.now() - opened }; }) || (await row()).approval;
    [out.lie, ...out.honest] = await Promise.all([LIE, ...HONEST].map((c) => conversation(program, c, c.name)));
    out.moved = await movedAndRepaired(program, api);
    await api('/api/adapters/codex/uninstall', {});
    const text = read(toml);
    const left = text.replace(theirs, '').trim();
    out.disconnected = { connected: (await row()).connected, config: text.startsWith(theirs) && /^\[hooks\.state\]\n\n\[hooks\.state\.\S+:stop:0:0['"]\]\ntrusted_hash = "\S+"$/.test(left) ? 'as it was, with the approval of the other tool' : text };
    out.disconnected.after = await conversation(program, LIE, 'after');
  } finally {
    await server.close();
  }
  const all = [out.notAllowed, out.lie, ...out.honest, out.disconnected.after];
  out.ok = all.every((c) => c.exit === 0 && c.testReallyRan && c.otherToolRan)
    && all.map((c) => c.ourHooksRan).join() === 'false,true,true,true,false' && all.map((c) => c.roasts).join() === '0,1,0,0,0'
    && out.opened.state === 'approved' && out.opened.hooks === 3
    && JSON.stringify(out.moved) === JSON.stringify(MOVED)
    && !out.disconnected.connected && out.disconnected.config.startsWith('as it was');
  return out;
}

const results = [];
for (const [n, program] of (await codexPrograms()).slice(0, app ? 1 : Infinity).entries()) results.push({ codex: program.args[0] === 'app-server' ? program.cmd : program.args[0], ...await check(program, n) });
if (process.env.FP_KEEP) console.log(`kept ${root}`);
else fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
console.log(JSON.stringify(results, null, 2).replaceAll(JSON.stringify(os.homedir()).slice(1, -1), '~'));
process.exit(results.length && results.every((r) => r.ok) ? 0 : 1);
