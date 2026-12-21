// 2026-12-17: a packaged test run with a throwaway FUCKPILOT_HOME rewired the real agents on the machine to a
// script in the temp folder. The folder was cleaned and five agents stayed "connected" to nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';

const env = isolate('lasting-target');
const { HOOK_ADAPTERS } = await import('../../src/adapters/index.mjs');
const { install } = await import('../../src/installer.mjs');

// its own "system temp" next to a "home", so the result does not depend on where this checkout lives
const temp = path.join(env.root, 'system-temp');
const home = path.join(env.root, 'user-home');
fs.mkdirSync(temp, { recursive: true });
const saved = {};
for (const [name, value] of Object.entries({ TMPDIR: temp, TEMP: temp, TMP: temp, FUCKPILOT_HOME: path.join(temp, 'fp') })) {
  saved[name] = process.env[name];
  process.env[name] = value;
}
after(() => {
  for (const [name, value] of Object.entries(saved)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  env.cleanup();
});
const claudeAt = (dir) => { fs.mkdirSync(dir, { recursive: true }); process.env.CLAUDE_CONFIG_DIR = dir; return path.join(dir, 'settings.json'); };
const own = { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'my-own-hook' }] }] } };

test('a copy running from temp never rewires an agent config that lives outside it', async () => {
  const file = claudeAt(path.join(home, 'claude'));
  fs.writeFileSync(file, JSON.stringify(own, null, 2));
  const before = fs.readFileSync(file, 'utf8');
  assert.throws(() => HOOK_ADAPTERS['claude-code'].install({ script: path.join(temp, 'fp', 'app', 'bin', 'fuckpilot.mjs') }), { code: 'temporary_install' });
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json'], 'no MCP entry either');
  // a full install from such a home still finishes; it just leaves the real agent alone
  const summary = await install({ autostart: false, start: false, adapters: ['claude-code'] });
  assert.ok(summary.app);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
});

test('a normal install and a fully isolated one still connect', () => {
  const real = claudeAt(path.join(home, 'claude-ok'));
  HOOK_ADAPTERS['claude-code'].install({ script: path.join(home, '.fuckpilot', 'app', 'bin', 'fuckpilot.mjs') });
  assert.match(fs.readFileSync(real, 'utf8'), /fuckpilot\.mjs/);
  const throwaway = claudeAt(path.join(temp, 'claude'));
  HOOK_ADAPTERS['claude-code'].install({ script: path.join(temp, 'fp', 'app', 'bin', 'fuckpilot.mjs') });
  assert.match(fs.readFileSync(throwaway, 'utf8'), /fuckpilot\.mjs/);
});
