// 2026-12-17: a packaged test run with a throwaway FUCKPILOT_HOME rewired the real agents on the machine to a
// script in the temp folder. The folder was cleaned and five agents stayed "connected" to nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';

const env = isolate('lasting-target');
const lasting = fs.mkdtempSync(path.join(path.resolve('test-results') + path.sep, 'lasting-'));
const { HOOK_ADAPTERS } = await import('../../src/adapters/index.mjs');
const { install } = await import('../../src/installer.mjs');
after(() => { env.cleanup(); fs.rmSync(lasting, { recursive: true, force: true }); });

const own = { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'my-own-hook' }] }] } };

test('a copy running from temp never rewires an agent config that lives outside it', async () => {
  const real = path.join(lasting, 'claude');
  fs.mkdirSync(real, { recursive: true });
  const file = path.join(real, 'settings.json');
  fs.writeFileSync(file, JSON.stringify(own, null, 2));
  const before = fs.readFileSync(file, 'utf8');
  const saved = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = real;
  try {
    const script = path.join(env.fp, 'app', 'bin', 'fuckpilot.mjs');
    assert.throws(() => HOOK_ADAPTERS['claude-code'].install({ script }), { code: 'temporary_install' });
    assert.equal(fs.readFileSync(file, 'utf8'), before);
    assert.deepEqual(fs.readdirSync(real), ['settings.json'], 'no MCP entry either');
    // a full install from such a home still finishes; it just leaves the real agent alone
    const summary = await install({ autostart: false, start: false, adapters: ['claude-code'] });
    assert.ok(summary.app);
    assert.equal(fs.readFileSync(file, 'utf8'), before);
  } finally { process.env.CLAUDE_CONFIG_DIR = saved; }
});

test('a normal install and a fully isolated one still connect', () => {
  const saved = process.env.CLAUDE_CONFIG_DIR;
  try {
    process.env.CLAUDE_CONFIG_DIR = path.join(lasting, 'claude-ok');
    fs.mkdirSync(process.env.CLAUDE_CONFIG_DIR, { recursive: true });
    HOOK_ADAPTERS['claude-code'].install({ script: path.join(lasting, 'app', 'bin', 'fuckpilot.mjs') });
    assert.match(fs.readFileSync(path.join(process.env.CLAUDE_CONFIG_DIR, 'settings.json'), 'utf8'), /fuckpilot\.mjs/);
  } finally { process.env.CLAUDE_CONFIG_DIR = saved; }
  HOOK_ADAPTERS['claude-code'].install({ script: path.join(env.fp, 'app', 'bin', 'fuckpilot.mjs') });
  assert.match(fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8'), /fuckpilot\.mjs/);
});
