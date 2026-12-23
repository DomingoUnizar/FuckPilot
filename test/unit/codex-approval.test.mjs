// Codex runs a hook only after it was allowed. FuckPilot allows its own hooks, nobody else's, respects a switch-off in
// Codex, and never says "connected" on anything but Codex's own word.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolate } from './helpers.mjs';

const env = isolate('codex-approval');
const FAKE = fileURLToPath(new URL('../fake-codex.mjs', import.meta.url));
const STARTS = path.join(env.root, 'starts.log');
process.env.FAKE_CODEX_LOG = STARTS;
// looking for installed agents along a long PATH is slow, and beside the point here
process.env.PATH = [path.dirname(process.execPath), path.join(process.env.SystemRoot || '/', 'System32'), '/usr/bin', '/bin'].join(path.delimiter);
// a FuckPilot script that exists: only hooks that start exactly this one are ours
const SCRIPT = path.join(env.fp, 'app', 'bin', 'fuckpilot.mjs');
fs.mkdirSync(path.dirname(SCRIPT), { recursive: true });
fs.writeFileSync(SCRIPT, '');

const codex = await import('../../src/adapters/codex.mjs');
const { adapterStatus, connectAdapter, connectNewAdapters, invalidateAdapterCache, HOOK_ADAPTERS } = await import('../../src/adapters/index.mjs');
const { codexApproval, codexPrograms, currentCodexApproval, syncCodexApproval, talk, watchCodexApproval } = await import('../../src/codex-approval.mjs');
const { updateState } = await import('../../src/store.mjs');
const { runDoctor } = await import('../../src/doctor.mjs');
const { applyRepairs, planRepairs, rollbackRepair } = await import('../../src/repair.mjs');
const { saveConfig } = await import('../../src/config.mjs');
after(() => env.cleanup());

const HOOKS = codex.configPath();
const TOML = codex.mcpConfigPath();
const OPTS = { script: SCRIPT, nodeOnPath: null, nodePath: process.execPath };
const starts = () => { try { return fs.readFileSync(STARTS, 'utf8').split('\n').length - 1; } catch { return 0; } };
const approved = () => (fs.existsSync(TOML) ? fs.readFileSync(TOML, 'utf8').match(/trusted_hash/g) || [] : []).length;
const row = () => { invalidateAdapterCache(); return adapterStatus().find((a) => a.id === 'codex'); };
const answers = (mood) => { process.env.FUCKPILOT_CODEX_PROGRAM = mood === 'none' ? 'off' : FAKE; process.env.FAKE_CODEX = mood === 'none' ? '' : mood; };
const editHooks = (change) => { const doc = JSON.parse(fs.readFileSync(HOOKS, 'utf8')); change(doc.hooks); fs.writeFileSync(HOOKS, JSON.stringify(doc)); };
const until = async (check) => { for (let i = 0; i < 200 && !check(); i++) await new Promise((r) => setTimeout(r, 25)); assert.ok(check()); };

beforeEach(() => {
  for (const f of [HOOKS, TOML, STARTS, path.join(env.fp, 'codex-approval.json'), path.join(env.fp, 'data', 'state.json')]) fs.rmSync(f, { force: true });
  saveConfig({ unwiredAdapters: [], autoWire: true });
  answers('');
});

test('connecting Codex allows our three hooks, says so, and asks only once', async () => {
  const { approval } = await connectAdapter('codex', OPTS);
  assert.deepEqual([approval.state, approval.hooks, approved()], ['approved', 3, 3]);
  assert.deepEqual([row().installed, row().connected, row().approval], [true, true, { state: 'approved', hooks: 3 }]);
  assert.equal(starts(), 1);
  await connectAdapter('codex', OPTS);
  await currentCodexApproval();
  assert.equal(starts(), 1, 'the answer still holds: Codex is not started again');
});

test('hooks of other tools, and hooks that only look like ours, are never allowed', async () => {
  codex.install(OPTS);
  const ours = JSON.parse(fs.readFileSync(HOOKS, 'utf8')).hooks.Stop[0].hooks[0].command;
  editHooks((hooks) => {
    hooks.Stop.push({ hooks: [{ type: 'command', command: 'orca hook stop' }] });
    hooks.SessionStart = [
      { hooks: [{ type: 'command', command: ours.replaceAll('/app/bin/', '/evil/').replaceAll('\\app\\bin\\', '\\evil\\') }] },
      { hooks: [{ type: 'command', command: `${ours} & calc.exe` }] },
    ];
  });
  await syncCodexApproval();
  const said = fs.readFileSync(TOML, 'utf8');
  assert.equal(approved(), 3);
  assert.doesNotMatch(said, /stop:1:0|session_start/);
  assert.equal(codexApproval().state, 'pending', 'and something that claims to be us but is not allowed is not "connected"');
});

test('without an answer from Codex it is "one step left", not "connected"', async () => {
  for (const [mood, state] of [['none', 'unknown'], ['crash', 'unknown'], ['refuse', 'pending'], ['off', 'off']]) {
    answers(mood);
    codex.uninstall();
    const { approval } = await connectAdapter('codex', OPTS);
    assert.equal(approval.state, state, mood);
  }
  assert.deepEqual([row().installed, row().connected], [true, false]);
  const report = await runDoctor();
  assert.match(report.issues.find((i) => i.code === 'codex_not_approved')?.message || '', /config\.toml/);
  assert.equal(report.adapters.find((a) => a.id === 'codex').connected, false);
  answers('');
  await syncCodexApproval();
  assert.equal(row().connected, true, 'as soon as Codex answers, all is well');
  assert.equal((await runDoctor()).issues.some((i) => i.code === 'codex_not_approved'), false);
});

test('a Codex that hangs is ended, and the agent list does not wait for it', async () => {
  answers('hang');
  codex.install(OPTS);
  const asking = syncCodexApproval({ answerMs: 400 });
  await until(() => starts() === 1);
  assert.equal(row().approval.state, 'checking');
  assert.equal((await asking).state, 'unknown');
});

test('a Codex we cannot ask counts as connected once it has run our hooks', async () => {
  answers('none');
  await connectAdapter('codex', OPTS);
  assert.equal(row().connected, false);
  updateState((s) => { s.sessions['codex:old'] = { adapter: 'codex', lastSeen: Date.now() - 60000 }; s.sessions['claude-code:x'] = { adapter: 'claude-code', lastSeen: Date.now() + 5000 }; });
  assert.equal(row().connected, false, 'a run before these hooks, or of another agent, proves nothing');
  updateState((s) => { s.sessions['codex:new'] = { adapter: 'codex', lastSeen: Date.now() + 1000 }; });
  assert.equal(row().connected, true);
});

test('what the user switched off in Codex stays off until the user clicks', async () => {
  await connectAdapter('codex', OPTS);
  switchOffInCodex();
  assert.equal((await syncCodexApproval()).state, 'disabled');
  assert.equal((await connectAdapter('codex', OPTS)).approval.state, 'disabled', 'an update does not switch it on');
  breakOurHooks();
  assert.equal((await connectAdapter('codex', OPTS)).approval.state, 'disabled', 'neither does an update that moves FuckPilot');
  assert.equal(row().connected, false);
  assert.equal((await connectAdapter('codex', OPTS, { asked: true })).approval.state, 'approved');
  assert.doesNotMatch(fs.readFileSync(TOML, 'utf8'), /enabled = false/);
});

// what Codex itself says about a hook
const inCodex = async (command) => (await talk((await codexPrograms())[0], 5000, (call) => call('hooks/list', { cwds: [env.root] }))).data[0].hooks.find((h) => command.test(h.command));
const switchOffInCodex = () => fs.writeFileSync(TOML, fs.readFileSync(TOML, 'utf8').replace(/(:stop:0:0'\]\ntrusted_hash = .*\n)/, '$1enabled = false\n'));
const breakOurHooks = () => fs.writeFileSync(HOOKS, fs.readFileSync(HOOKS, 'utf8').replace(/([\\/]+)app([\\/]+)bin([\\/]+)fuckpilot/g, '$1gone$2bin$3fuckpilot'));

test('a repair switches on again what the user switched off only after a yes to exactly that', async () => {
  saveConfig({ installedScript: SCRIPT });
  await connectAdapter('codex', OPTS);
  switchOffInCodex();
  breakOurHooks();
  const repair = (confirm) => applyRepairs({ ids: ['rewire:codex'], confirm, verifyRemote: false, locale: 'en' });
  const item = async () => (await planRepairs({ verifyRemote: false, locale: 'en' })).items.find((i) => i.id === 'rewire:codex');
  assert.deepEqual([(await item()).code, (await item()).requiresConfirm], ['invalid_hook_command', false]);
  assert.match((await repair(false)).results[0].message, /switched the FuckPilot hooks off in Codex/, 'the command is repaired, the switch-off stays');
  assert.equal((await inCodex(/fuckpilot/)).enabled, false);
  assert.deepEqual([(await item()).code, (await item()).requiresConfirm, (await item()).riskNote], ['codex_not_approved', true, 'You switched them off in Codex. This switches them back on.']);
  assert.equal((await repair(false)).code, 'confirmation_required');
  assert.equal((await inCodex(/fuckpilot/)).enabled, false);
  assert.equal((await repair(true)).ok, true);
  assert.equal(row().connected, true);
});

test('the health check knows the last answer, also while Codex is being asked again', async () => {
  await connectAdapter('codex', OPTS);
  switchOffInCodex();
  await syncCodexApproval();
  answers('slow');
  const asking = syncCodexApproval();
  await until(() => row().approval.state === 'checking');
  assert.equal((await currentCodexApproval()).state, 'disabled');
  await asking;
});

test('undoing a repair puts the approvals back with the hooks, so the hooks of other tools keep running', async () => {
  saveConfig({ installedScript: SCRIPT });
  await connectAdapter('codex', OPTS);
  editHooks((hooks) => hooks.Stop.push({ hooks: [{ type: 'command', command: 'orca hook stop' }] }));
  const orca = async () => { const { key, trustStatus } = await inCodex(/^orca/); return `${key.split(':').slice(-3).join(':')} ${trustStatus}`; };
  const { key, currentHash } = await inCodex(/^orca/);
  fs.appendFileSync(TOML, `\n[hooks.state.'${key}']\ntrusted_hash = "${currentHash}"\n`); // allowed by hand
  breakOurHooks();
  const before = [HOOKS, TOML].map((f) => fs.readFileSync(f, 'utf8'));
  assert.equal(await orca(), 'stop:1:0 trusted');
  const repair = () => applyRepairs({ ids: ['rewire:codex'], verifyRemote: false, locale: 'en' });
  const { journalId } = await repair();
  assert.equal(await orca(), 'stop:0:0 trusted', 'it moved up, and its approval with it');
  assert.equal((await rollbackRepair({ journalId, verifyRemote: false, locale: 'en' })).ok, true);
  assert.deepEqual([HOOKS, TOML].map((f) => fs.readFileSync(f, 'utf8')), before);
  assert.equal(await orca(), 'stop:1:0 trusted');

  // Codex wrote to its config since: neither file goes back, or hooks and approvals would not fit each other
  const second = await repair();
  fs.appendFileSync(TOML, "\n[projects.'/work']\ntrust_level = \"trusted\"\n");
  const undone = await rollbackRepair({ journalId: second.journalId, verifyRemote: false, locale: 'en' });
  assert.match(undone.message, /config\.toml was changed again since/);
  assert.equal(await orca(), 'stop:0:0 trusted');
  assert.equal(row().connected, true);
});

test('disconnecting takes the approval back, and a new connection asks again', async () => {
  await connectAdapter('codex', OPTS);
  HOOK_ADAPTERS.codex.uninstall();
  assert.equal(approved(), 0);
  assert.equal(codexApproval(), null);
  assert.equal(row().connected, false);
  answers('none');
  await connectAdapter('codex', OPTS);
  assert.equal(row().connected, false, 'the old yes does not count for hooks that were taken out in between');
});

test('while FuckPilot runs it notices when an approval disappears, and when the user gives it by hand', async () => {
  codex.install(OPTS);
  let told = 0;
  const watcher = watchCodexApproval({ onAnswer: () => { told += 1; }, everyMs: 30 });
  try {
    await until(() => row().connected);
    assert.equal(told, 1);
    const text = fs.readFileSync(TOML, 'utf8');
    fs.writeFileSync(TOML, 'model = "x"\n');
    await until(() => approved() === 3 && row().connected);
    const quiet = starts();
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(starts(), quiet, 'no change, no question');
    answers('refuse');
    fs.writeFileSync(TOML, 'model = "y"\n');
    await until(() => row().approval.state === 'pending');
    fs.writeFileSync(TOML, text); // what allowing by hand in Codex leaves behind
    await until(() => row().connected);
  } finally {
    watcher.stop();
  }
});

test('open windows hear the answer, no matter who asked', async () => {
  codex.install(OPTS);
  let told = 0;
  const watcher = watchCodexApproval({ onAnswer: () => { told += 1; }, everyMs: 60000 });
  await until(() => told === 1);
  await syncCodexApproval();
  assert.equal(told, 1, 'nothing asked, nothing to tell');
  answers('refuse');
  fs.writeFileSync(TOML, '');
  await syncCodexApproval(); // a click on "try again"
  assert.equal(told, 2);
  watcher.stop();
});

test('an automatic scan reports Codex only when it is really connected, and leaves a disconnected one alone', async () => {
  answers('refuse');
  assert.doesNotMatch((await connectNewAdapters({ options: () => OPTS })).join(), /Codex/);
  assert.equal(row().installed, true);
  answers('');
  HOOK_ADAPTERS.codex.uninstall();
  assert.match((await connectNewAdapters({ options: () => OPTS })).join(), /Codex/);
  HOOK_ADAPTERS.codex.uninstall();
  saveConfig({ unwiredAdapters: ['codex'] });
  await connectNewAdapters({ options: () => OPTS });
  assert.equal(row().installed, false);
});

test('a codex installed by npm is started through Node, whatever file the PATH search finds first', async () => {
  const bin = path.join(env.root, 'npm');
  const js = path.join(bin, 'node_modules', '@openai', 'codex', 'bin', 'codex.js');
  fs.mkdirSync(path.dirname(js), { recursive: true });
  for (const f of [js, path.join(bin, 'codex'), path.join(bin, 'codex.cmd')]) fs.writeFileSync(f, '');
  process.env.FUCKPILOT_CODEX_PROGRAM = path.join(bin, 'codex');
  const [program] = await codexPrograms();
  assert.deepEqual([program.cmd, program.args[0], program.args[1]], [process.execPath, js, 'app-server']);
});
