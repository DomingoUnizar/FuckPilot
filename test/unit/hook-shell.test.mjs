// A hook command must run in the shell its host really uses. A quoted path without "&" is a syntax error in PowerShell,
// and the host drops that error silently, so nobody notices that FuckPilot is not watching.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isolate } from './helpers.mjs';

const env = isolate('hook-shell');
test.after(() => env.cleanup());
const claude = await import('../../src/adapters/claude-code.mjs');
const codex = await import('../../src/adapters/codex.mjs');
const gemini = await import('../../src/adapters/gemini-cli.mjs');

const WIN = process.platform === 'win32';
const SCRIPT = path.resolve(import.meta.dirname, '../../bin/fuckpilot.mjs');
// the desktop app always writes the full path of its own runtime, which is the case that broke
const desktop = { script: SCRIPT, nodeOnPath: null, nodePath: process.execPath };
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const ours = (groups) => groups.flatMap((g) => g.hooks).find((h) => /fuckpilot\.mjs/.test(h.command));

const POWERSHELL = ['powershell.exe', ['-NoProfile', '-NonInteractive', '-Command']];
const GIT_BASH = [path.join(process.env.ProgramFiles || '', 'Git', 'bin', 'bash.exe'), ['-c']];

function run([exe, args], command, payload) {
  return spawnSync(exe, [...args, command], {
    input: JSON.stringify({ session_id: 's', cwd: env.root, ...payload }),
    env: { ...process.env, FUCKPILOT_NO_REVIVE: '1' },
    encoding: 'utf8',
    windowsHide: true,
  });
}

test('Gemini CLI: the hook command runs in PowerShell, the shell Gemini CLI uses on Windows', { skip: !WIN }, () => {
  gemini.install(desktop);
  const { hooks } = read(gemini.configPath());
  const commands = new Set(['AfterAgent', 'AfterTool', 'BeforeAgent'].map((event) => ours(hooks[event]).command));
  assert.equal(commands.size, 1);
  const r = run(POWERSHELL, [...commands][0], { hook_event_name: 'AfterAgent', prompt: '你好', prompt_response: '好的' });
  assert.equal(r.status, 0, r.stderr);
  assert.doesNotThrow(() => JSON.parse(r.stdout || '{}'));
});

test('Claude Code without Git Bash: the hook names PowerShell and runs there', { skip: !WIN }, () => {
  claude.install({ ...desktop, gitBash: false });
  const { hooks } = read(claude.configPath());
  for (const event of ['Stop', 'StopFailure', 'PostToolUse', 'PostToolUseFailure', 'PermissionDenied', 'UserPromptSubmit']) {
    assert.equal(ours(hooks[event]).shell, 'powershell', event);
  }
  const r = run(POWERSHELL, ours(hooks.Stop).command, { hook_event_name: 'Stop' });
  assert.equal(r.status, 0, r.stderr);
});

test('Claude Code with Git Bash: the hook runs in bash and does not name a shell', { skip: !WIN || !fs.existsSync(GIT_BASH[0]) }, () => {
  claude.install({ ...desktop, gitBash: true });
  const h = ours(read(claude.configPath()).hooks.Stop);
  assert.equal(h.shell, undefined);
  const r = run(GIT_BASH, h.command, { hook_event_name: 'Stop' });
  assert.equal(r.status, 0, r.stderr);
});

test('Codex: the hook command runs in PowerShell on Windows', { skip: !WIN }, () => {
  codex.install(desktop);
  const r = run(POWERSHELL, ours(read(codex.configPath()).hooks.Stop).commandWindows, { hook_event_name: 'Stop' });
  assert.equal(r.status, 0, r.stderr);
});

test('macOS and Linux keep the plain sh form for every host', { skip: WIN }, () => {
  for (const a of [claude, codex, gemini]) a.install(desktop);
  const list = [read(claude.configPath()).hooks.Stop, read(codex.configPath()).hooks.Stop, read(gemini.configPath()).hooks.AfterAgent];
  for (const groups of list) {
    const h = ours(groups);
    assert.match(h.command, /^"[^"]+" "[^"]+fuckpilot\.mjs" hook /);
    assert.equal(h.shell, undefined);
    assert.equal(run(['sh', ['-c']], h.command, { hook_event_name: 'Stop' }).status, 0);
  }
});

test('Git Bash is found where Claude Code looks: its own setting, Program Files, next to git on PATH', () => {
  const root = path.join(env.root, 'git-bash');
  const put = (...parts) => { const f = path.join(root, ...parts); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, ''); return f; };
  const none = () => null;
  assert.equal(claude.hasGitBash({}, {}, none), false);
  assert.equal(claude.hasGitBash({}, { ProgramFiles: path.join(root, 'empty') }, none), false);
  put('pf', 'Git', 'bin', 'bash.exe');
  assert.equal(claude.hasGitBash({}, { ProgramFiles: path.join(root, 'pf') }, none), true);
  const custom = put('custom', 'bash.exe');
  assert.equal(claude.hasGitBash({ env: { CLAUDE_CODE_GIT_BASH_PATH: custom } }, {}, none), true);
  assert.equal(claude.hasGitBash({}, { CLAUDE_CODE_GIT_BASH_PATH: custom }, none), true);
  const git = put('user', 'Git', 'cmd', 'git.exe');
  assert.equal(claude.hasGitBash({}, {}, () => git), false, 'git without bash next to it');
  put('user', 'Git', 'bin', 'bash.exe');
  assert.equal(claude.hasGitBash({}, {}, () => git), true);
});
