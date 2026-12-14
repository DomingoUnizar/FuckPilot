// The real CLI install/uninstall flow, run against throwaway agent config folders.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate } from './helpers.mjs';

const env = isolate('installer');
const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');
// The uninstaller also cleans OS login entries. Never address a real user's
// registry value or Startup folder, even when testing a --no-autostart install.
const sandbox = {
  ...process.env, ...env.env, HOME: env.root, USERPROFILE: env.root, APPDATA: path.join(env.root, 'appdata'),
  XDG_CONFIG_HOME: path.join(env.root, 'xdg'), FUCKPILOT_AUTOSTART_REG_VALUE: path.basename(env.root),
};
const cli = (...args) => spawnSync(process.execPath, [CLI, ...args], { env: sandbox, encoding: 'utf8' });

// pretend these agents are installed, each with settings of their own
fs.writeFileSync(path.join(env.claude, 'settings.json'), JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify.sh' }] }] } }));
fs.mkdirSync(path.join(env.gemini, 'antigravity'), { recursive: true });
fs.mkdirSync(path.join(env.gemini, 'config'), { recursive: true });
fs.writeFileSync(path.join(env.gemini, 'config', 'hooks.json'), JSON.stringify({ mine: { Stop: [{ type: 'command', command: 'x.py' }] } }));
const before = {
  claude: fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8'),
  gemini: fs.readFileSync(path.join(env.gemini, 'config', 'hooks.json'), 'utf8'),
};

test('install copies the app, deploys the persona prompt and wires every agent it finds', () => {
  const r = cli('install', '--no-autostart', '--no-start', '--no-key-prompt');
  assert.equal(r.status, 0, r.stderr);
  assert.ok(fs.existsSync(path.join(env.fp, 'app', 'bin', 'fuckpilot.mjs')));
  assert.ok(fs.existsSync(path.join(env.fp, 'app', 'extension', 'manifest.json')));
  assert.ok(fs.existsSync(path.join(env.fp, 'app', 'schema', 'adapter-v1.schema.json')));
  assert.match(fs.readFileSync(path.join(env.fp, 'prompts', '破甲提示词.md'), 'utf8'), /破甲声明/);
  const claude = JSON.parse(fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8'));
  assert.equal(claude.theme, 'dark');
  assert.equal(claude.hooks.Stop.length, 2);
  const cmd = claude.hooks.Stop[1].hooks[0].command;
  assert.match(cmd, /[\\/]app[\\/]bin[\\/]fuckpilot\.mjs" hook claude-code$/, cmd);
  assert.ok(cmd.replace(/\\/g, '/').includes(env.fp.replace(/\\/g, '/')), 'points at the copied app, not the repo');
  const codex = JSON.parse(fs.readFileSync(path.join(env.codex, 'hooks.json'), 'utf8'));
  assert.ok(codex.hooks.Stop[0].hooks[0].command.includes('hook codex'));
  const gem = JSON.parse(fs.readFileSync(path.join(env.gemini, 'config', 'hooks.json'), 'utf8'));
  assert.ok(gem.mine && gem.fuckpilot);
  assert.ok(fs.existsSync(path.join(env.fp, 'bin', process.platform === 'win32' ? 'fuckpilot.cmd' : 'fuckpilot')));
});

test('the installed hook command actually runs from the copied app', () => {
  const codex = JSON.parse(fs.readFileSync(path.join(env.codex, 'hooks.json'), 'utf8'));
  const cmd = codex.hooks.Stop[0].hooks[0].command;
  // When the installing Node differs from PATH, the first quoted path is the runtime.
  const match = /^(?:node|(?:& )?"([^"]+)") "([^"]+)" hook codex$/.exec(cmd);
  assert.ok(match, cmd);
  const [, runtime = 'node', script] = match;
  if (runtime !== 'node') assert.equal(path.resolve(runtime), path.resolve(process.execPath));
  assert.equal(path.resolve(script), path.join(env.fp, 'app', 'bin', 'fuckpilot.mjs'));
  const r = spawnSync(runtime, [script, 'hook', 'codex'], { input: JSON.stringify({ hook_event_name: 'Stop', session_id: 'x', last_assistant_message: 'hi' }), env: { ...process.env, ...env.env }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, '{}');
});

test('a user-edited persona prompt is backed up before reinstall restores the official one', () => {
  const file = path.join(env.fp, 'prompts', '破甲提示词.md');
  fs.writeFileSync(file, '# my own roaster\n' + 'x'.repeat(300));
  const r = cli('install', '--no-autostart', '--no-start', '--no-key-prompt');
  assert.equal(r.status, 0, r.stderr);
  assert.match(fs.readFileSync(file, 'utf8'), /破甲声明/);
  const backups = fs.readdirSync(path.join(env.fp, 'prompts')).filter((f) => f.endsWith('.bak.md'));
  assert.equal(backups.length, 1);
  assert.match(fs.readFileSync(path.join(env.fp, 'prompts', backups[0]), 'utf8'), /my own roaster/);
});

test('uninstall puts every agent config back the way it was', () => {
  const r = cli('uninstall');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8')), JSON.parse(before.claude));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(env.gemini, 'config', 'hooks.json'), 'utf8')), JSON.parse(before.gemini));
  assert.equal(fs.existsSync(path.join(env.codex, 'hooks.json')), false);
  // data stays unless --purge
  assert.ok(fs.existsSync(path.join(env.fp, 'config.json')));
  assert.equal(cli('uninstall', '--purge').status, 0);
  assert.equal(fs.existsSync(env.fp), false);
});

test.after(() => env.cleanup());
