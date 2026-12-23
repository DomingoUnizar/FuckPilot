import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { isolate } from './helpers.mjs';

const env = isolate('adapters');
const claude = await import('../../src/adapters/claude-code.mjs');
const codex = await import('../../src/adapters/codex.mjs');
const antigravity = await import('../../src/adapters/antigravity.mjs');
const { hookCommand, which, prefetchHostPaths, resetHostPaths } = await import('../../src/adapters/common.mjs');

const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const SCRIPT = 'C:/Users/x/.fuckpilot/app/bin/fuckpilot.mjs';

test('hook command: plain node when node on PATH is our node, shell-specific otherwise', () => {
  assert.equal(hookCommand('codex', { script: SCRIPT, nodeOnPath: process.execPath }), `node "${SCRIPT}" hook codex`);
  const ps = hookCommand('codex', { script: SCRIPT, nodeOnPath: null, nodePath: 'C:\\Program Files\\nodejs\\node.exe', shell: 'powershell' });
  assert.match(ps, /^& "C:.Program Files.nodejs.node\.exe" ".+" hook codex$/);
  const sh = hookCommand('claude-code', { script: SCRIPT, nodeOnPath: null, nodePath: '/usr/local/bin/node' });
  assert.equal(sh, `"/usr/local/bin/node" "${SCRIPT}" hook claude-code`);
});

test('Claude Code: install keeps the user\'s own hooks and settings, uninstall removes only ours', () => {
  const file = claude.configPath();
  fs.writeFileSync(file, JSON.stringify({
    model: 'opus',
    hooks: {
      Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }],
      PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard.sh' }] }],
    },
  }));
  claude.install({ command: `node "${SCRIPT}" hook claude-code` });
  let s = read(file);
  assert.equal(s.model, 'opus');
  assert.equal(s.hooks.Stop.length, 2);
  assert.equal(s.hooks.Stop[0].hooks[0].command, 'say done');
  assert.match(s.hooks.Stop[1].hooks[0].command, /fuckpilot\.mjs" hook claude-code/);
  assert.equal(s.hooks.PostToolUse[0].matcher, '*');
  assert.ok(s.hooks.UserPromptSubmit);
  assert.ok(claude.isInstalled());

  // installing twice does not duplicate
  claude.install({ command: `node "${SCRIPT}" hook claude-code` });
  s = read(file);
  assert.equal(s.hooks.Stop.length, 2);

  claude.uninstall();
  s = read(file);
  assert.deepEqual(s.hooks, { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'guard.sh' }] }] });
  assert.equal(claude.isInstalled(), false);
  // a backup of the original exists
  assert.ok(fs.readdirSync(path.join(env.fp, 'backups')).some((f) => f.includes('settings.json')));
});

test('Claude Code: refuses to touch a settings file that is not a JSON object', () => {
  fs.writeFileSync(claude.configPath(), '[1,2,3]');
  assert.throws(() => claude.install({ command: 'node "x/fuckpilot.mjs" hook claude-code' }), /not a JSON object/);
  fs.writeFileSync(claude.configPath(), '{}');
});

test('Codex: creates hooks.json with Stop/PostToolUse/UserPromptSubmit, and removes the file it created', () => {
  const file = codex.configPath();
  assert.equal(fs.existsSync(file), false);
  codex.install({ command: `node "${SCRIPT}" hook codex` });
  const doc = read(file);
  assert.equal(doc.hooks.Stop[0].hooks[0].timeout, 120);
  assert.equal(doc.hooks.PostToolUse[0].matcher, '*');
  assert.ok(codex.isInstalled());
  codex.uninstall();
  assert.equal(fs.existsSync(file), false);
});

test('Codex: keeps other hooks in an existing hooks.json', () => {
  const file = codex.configPath();
  fs.writeFileSync(file, JSON.stringify({ hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'notes.py' }] }] } }));
  codex.install({ command: `node "${SCRIPT}" hook codex` });
  codex.uninstall();
  assert.deepEqual(read(file), { hooks: { SessionStart: [{ matcher: 'startup', hooks: [{ type: 'command', command: 'notes.py' }] }] }, description: 'Lifecycle hooks' });
});

test('Antigravity: named hook added beside the user\'s existing hook, removed cleanly', () => {
  fs.mkdirSync(path.join(env.gemini, 'antigravity'), { recursive: true });
  fs.mkdirSync(path.join(env.gemini, 'config'), { recursive: true });
  const file = path.join(env.gemini, 'config', 'hooks.json');
  const theirs = { 'my-linter': { Stop: [{ type: 'command', command: 'python lint_hook.py', timeout: 600 }] } };
  fs.writeFileSync(file, JSON.stringify(theirs));
  antigravity.install({ command: `node "${SCRIPT}" hook antigravity` });
  const doc = read(file);
  assert.deepEqual(doc['my-linter'], theirs['my-linter']);
  assert.equal(doc.fuckpilot.enabled, true);
  assert.match(doc.fuckpilot.Stop[0].command, /hook antigravity/);
  assert.ok(antigravity.isInstalled());
  antigravity.uninstall();
  assert.deepEqual(read(file), theirs);
});

test('Antigravity App installs an owned sidecar, preserves peers and respects explicit disable', () => {
  const cfg = path.join(env.gemini, 'config', 'config.json');
  const manifest = path.join(env.gemini, 'config', 'sidecars', 'fuckpilot-delivery', 'sidecar.json');
  const bin = path.join(env.gemini, 'antigravity', 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const api = path.join(bin, process.platform === 'win32' ? 'agentapi.exe' : 'agentapi');
  // Presence detection only. This unit never executes an agent or reports delivery.
  fs.copyFileSync(process.execPath, api);
  const initial = { sidecars: { other: { enabled: true } }, plugins: { active: ['other'] } };
  fs.writeFileSync(cfg, JSON.stringify(initial));
  const options = { script: path.join(env.root, 'app', 'bin', 'fuckpilot.mjs'), nodePath: process.execPath };
  assert.equal(antigravity.installSidecar(options).configured, true);
  assert.deepEqual(read(manifest).args, [options.script, 'antigravity-sidecar', '--managed-v1']);
  const disabled = read(cfg);
  disabled.sidecars['fuckpilot-delivery'].enabled = false;
  fs.writeFileSync(cfg, JSON.stringify(disabled));
  assert.equal(antigravity.installSidecar(options).configured, false);
  assert.equal(antigravity.uninstallSidecar(), true);
  assert.deepEqual(read(cfg), initial);
  assert.equal(fs.existsSync(manifest), false);
  fs.mkdirSync(path.dirname(manifest), { recursive: true });
  fs.writeFileSync(manifest, JSON.stringify({ command: 'my-worker' }));
  assert.equal(antigravity.installSidecar(options).configured, false);
  assert.equal(antigravity.uninstallSidecar(), false);
  assert.equal(read(manifest).command, 'my-worker');
});

test('Antigravity: payload parsing and which Stop events get judged', () => {
  const evt = antigravity.parseHookInput({
    hookEventName: 'Stop', conversationId: 'ec33ebf9-0cba-4100-8142-c61503f6c587', transcriptPath: '~/.gemini/antigravity/brain/x/t.jsonl',
    workspacePaths: ['/w'], modelName: 'gemini-3.6-flash', continuationActive: true, fullyIdle: true, terminationReason: 'NO_TOOL_CALL', lastUserInput: 'hi',
  });
  assert.equal(evt.sessionId, 'ec33ebf9-0cba-4100-8142-c61503f6c587');
  assert.equal(evt.cwd, '/w');
  assert.equal(evt.continuation, true);
  assert.ok(!evt.transcriptPath.startsWith('~'));
  assert.equal(antigravity.shouldJudgeStop(evt), true);
  assert.equal(antigravity.shouldJudgeStop({ ...evt, terminationReason: 'USER_CANCELED' }), false);
  assert.equal(antigravity.shouldJudgeStop({ ...evt, fullyIdle: false }), false);
  assert.equal(antigravity.stopOutput({ action: 'roast', message: 'm' }), '{"decision":"continue","reason":"m"}');
  assert.equal(antigravity.stopOutput({ action: 'pass' }), '{}');
});

test('hook outputs match each agent\'s contract', () => {
  const r = { action: 'roast', message: '[FuckPilot 代骂] x', crimeLabel: '偷懒' };
  assert.deepEqual(JSON.parse(claude.stopOutput(r)).decision, 'block');
  assert.equal(JSON.parse(claude.stopOutput(r)).reason, r.message);
  assert.equal(claude.stopOutput({ action: 'pass' }), '');
  assert.equal(codex.stopOutput({ action: 'pass' }), '{}');
  assert.equal(JSON.parse(codex.stopOutput(r)).decision, 'block');
  // after a tool call Codex gets decision:block (keeps the tool call and its output paired) ...
  const mid = JSON.parse(codex.midTurnOutput('m', 'PostToolUse'));
  assert.equal(mid.decision, 'block');
  assert.equal(mid.reason, 'm');
  // ... and extra context at the start of a prompt
  const atPrompt = JSON.parse(codex.midTurnOutput('m', 'UserPromptSubmit'));
  assert.equal(atPrompt.hookSpecificOutput.additionalContext, 'm');
  assert.equal(JSON.parse(claude.midTurnOutput('m', 'PostToolUse')).hookSpecificOutput.additionalContext, 'm');
});

test('after the first time the search for an agent runs in the background', { skip: process.platform !== 'win32' && 'where.exe is Windows only', timeout: 60_000 }, async (t) => {
  const dir = path.join(env.root, 'programs');
  const [codexCmd, geminiCmd] = ['codex.cmd', 'gemini.cmd'].map((name) => path.join(dir, name));
  fs.mkdirSync(dir);
  fs.writeFileSync(codexCmd, '');
  const { PATH } = process.env;
  const { execFileSync } = childProcess;
  let waited = 0;
  childProcess.execFileSync = (...args) => { waited++; return execFileSync(...args); };
  syncBuiltinESMExports();
  process.env.PATH = [dir, path.join(process.env.SystemRoot, 'System32')].join(path.delimiter);
  t.after(() => {
    childProcess.execFileSync = execFileSync;
    syncBuiltinESMExports();
    process.env.PATH = PATH;
    resetHostPaths();
  });
  let later = 0;
  const { now } = Date;
  t.mock.method(Date, 'now', () => now() + later);

  resetHostPaths();
  assert.deepEqual([which('codex'), which('gemini')], [codexCmd, null]);
  assert.equal(waited, 2);

  fs.unlinkSync(codexCmd);
  later = 6000;
  assert.equal(which('codex'), codexCmd, 'the known answer counts until the new one is there');
  while (which('codex')) await new Promise((r) => setTimeout(r, 20));

  // somebody asks on purpose: found at the first try
  fs.writeFileSync(geminiCmd, '');
  later = 12_000;
  await prefetchHostPaths();
  assert.equal(which('gemini'), geminiCmd);
  assert.equal(waited, 2, 'nothing was held up again');
});

test.after(() => env.cleanup());
