// Auto-wiring must respect explicit user choices: disconnected agents stay off across
// startup install(), background/manual rescans and quick setup, while explicit Wire still works.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';

const env = isolate('auto-wire-preference');
process.env.FUCKPILOT_NO_HOTKEY = '1';
delete process.env.DEEPSEEK_API_KEY;

const { sanitizeConfig, loadConfig, saveConfig } = await import('../../src/config.mjs');
const {
  HOOK_ADAPTERS,
  shouldAutoWireAdapter,
  isAdapterOptedOut,
  recordAdapterUnwired,
  recordAdapterWired,
} = await import('../../src/adapters/index.mjs');
const { install } = await import('../../src/installer.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

test.after(() => env.cleanup());

test('config defaults and sanitization for autoWire / unwiredAdapters', () => {
  const d = sanitizeConfig({});
  assert.equal(d.autoWire, true);
  assert.deepEqual(d.unwiredAdapters, []);
  assert.equal(sanitizeConfig({ autoWire: false }).autoWire, false);
  assert.equal(sanitizeConfig({ autoWire: 'nope' }).autoWire, true);
  assert.deepEqual(sanitizeConfig({ unwiredAdapters: [' cursor ', 'cursor', '', 42, 'codex'] }).unwiredAdapters, ['cursor', 'codex']);
  assert.deepEqual(sanitizeConfig({ unwiredAdapters: 'cursor' }).unwiredAdapters, []);
});

test('helper semantics: global autoWire, paused adapters and explicit disconnect', () => {
  const cfg = { autoWire: true, adapters: { cursor: true, codex: false }, unwiredAdapters: ['cursor'] };
  assert.equal(isAdapterOptedOut('cursor', cfg), true);
  assert.equal(shouldAutoWireAdapter('cursor', cfg), false);
  assert.equal(shouldAutoWireAdapter('codex', cfg), false, 'paused adapter is an explicit choice');
  assert.equal(shouldAutoWireAdapter('claude-code', cfg), true);
  assert.equal(shouldAutoWireAdapter('claude-code', { ...cfg, autoWire: false }), false);
  recordAdapterUnwired('cursor');
  recordAdapterUnwired('cursor');
  assert.deepEqual(loadConfig().unwiredAdapters, ['cursor']);
  recordAdapterWired('cursor');
  assert.deepEqual(loadConfig().unwiredAdapters, []);
});

test('startup install() skips disconnected/paused agents but still refreshes existing wires', async () => {
  const script = path.join(env.root, 'bin', 'fuckpilot.mjs');
  fs.mkdirSync(path.dirname(script), { recursive: true });
  fs.writeFileSync(script, '// stub\n');
  saveConfig({ installedScript: script, installedRuntime: process.execPath });

  // First automatic install wires all detected agents.
  const first = await install({ script, sourceRoot: env.root, preferBundledNode: false, autostart: false, start: false, installMode: 'cli' });
  assert.ok(Array.isArray(first.adapters));
  assert.equal(HOOK_ADAPTERS.cursor.isInstalled(), true);
  assert.equal(HOOK_ADAPTERS['claude-code'].isInstalled(), true);

  // Disconnect Cursor: it must stay off across automatic startup installs.
  HOOK_ADAPTERS.cursor.uninstall();
  recordAdapterUnwired('cursor');
  const second = await install({ script, sourceRoot: env.root, preferBundledNode: false, autostart: false, start: false, installMode: 'cli' });
  assert.equal(HOOK_ADAPTERS.cursor.isInstalled(), false, 'disconnected agent must not be auto-rewired');
  assert.equal(HOOK_ADAPTERS['claude-code'].isInstalled(), true, 'existing wires are still refreshed');
  const row = second.adapters.find((a) => a.id === 'cursor');
  assert.equal(row.installed, false);

  // Explicit install clears the disconnect and wires it again.
  const explicit = await install({ script, sourceRoot: env.root, adapters: ['cursor'], preferBundledNode: false, autostart: false, start: false, installMode: 'cli' });
  assert.equal(explicit.adapters.find((a) => a.id === 'cursor').installed, true);
  assert.equal(HOOK_ADAPTERS.cursor.isInstalled(), true);
  assert.equal(loadConfig().unwiredAdapters.includes('cursor'), false);

  // Turning automatic wiring off keeps existing wires on refresh but adds no new ones.
  saveConfig({ autoWire: false });
  HOOK_ADAPTERS.cursor.uninstall(); // raw removal, not a user UI choice
  const off = await install({ script, sourceRoot: env.root, preferBundledNode: false, autostart: false, start: false, installMode: 'cli' });
  assert.equal(off.adapters.find((a) => a.id === 'cursor').installed, false, 'autoWire:false disables automatic wiring');
  assert.equal(HOOK_ADAPTERS['claude-code'].isInstalled(), true, 'existing wires stay refreshed with autoWire:false');

  // Paused agent (supervision muted) is also respected by automatic wiring.
  saveConfig({ autoWire: true, adapters: { ...loadConfig().adapters, cursor: false } });
  const paused = await install({ script, sourceRoot: env.root, preferBundledNode: false, autostart: false, start: false, installMode: 'cli' });
  assert.equal(paused.adapters.find((a) => a.id === 'cursor').installed, false, 'paused agent is not auto-wired');
});

test('daemon routes: uninstall records the choice, rescan respects it and autoWire, explicit install clears it', async () => {
  // Start from a clean slate regardless of what the previous installer test left behind.
  for (const a of Object.values(HOOK_ADAPTERS)) { try { a.uninstall(); } catch {} }
  saveConfig({ autoWire: true, unwiredAdapters: [], adapters: { ...loadConfig().adapters, cursor: true, 'claude-code': true } });
  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const req = async (p, method = 'GET', body = undefined) => {
    const r = await fetch(`${base}${p}`, {
      method,
      headers: { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: r.status, json: await r.json() };
  };
  try {
    const before = await req('/api/state');
    assert.equal(before.json.config.autoWire, true);
    assert.equal(before.json.adapters.find((a) => a.id === 'cursor').installed, false);

    // Manual rescan wires detected agents by default.
    const r1 = await req('/api/adapters/rescan', 'POST', {});
    assert.equal(r1.status, 200);
    assert.equal(r1.json.autoWire, true);
    assert.ok(r1.json.wired.length > 0);
    assert.equal(r1.json.adapters.find((a) => a.id === 'cursor').installed, true);

    // User disconnects Cursor from the dashboard; subsequent rescans must never reconnect it.
    const un = await req('/api/adapters/cursor/uninstall', 'POST', {});
    assert.equal(un.status, 200);
    assert.ok(loadConfig().unwiredAdapters.includes('cursor'));
    const st = await req('/api/state');
    const c = st.json.adapters.find((a) => a.id === 'cursor');
    assert.equal(c.installed, false);
    assert.equal(c.optedOut, true);

    const r2 = await req('/api/adapters/rescan', 'POST', {});
    assert.equal(r2.json.adapters.find((a) => a.id === 'cursor').installed, false, 'rescan must respect explicit disconnect');
    assert.equal(r2.json.wired.length, 0);

    // Explicit Wire button overrides the disconnect.
    const ins = await req('/api/adapters/cursor/install', 'POST', {});
    assert.equal(ins.status, 200);
    assert.equal(loadConfig().unwiredAdapters.includes('cursor'), false);
    assert.equal(HOOK_ADAPTERS.cursor.isInstalled(), true);
    // Raw uninstall (not through the API) simulates a hook removed by another tool.
    HOOK_ADAPTERS.cursor.uninstall();

    // autoWire:false blocks automatic rescan entirely.
    const off = await req('/api/config', 'POST', { autoWire: false });
    assert.equal(off.status, 200);
    assert.equal(off.json.config.autoWire, false);
    const r3 = await req('/api/adapters/rescan', 'POST', {});
    assert.equal(r3.json.autoWire, false);
    assert.equal(r3.json.wired.length, 0);
    assert.equal(HOOK_ADAPTERS.cursor.isInstalled(), false);
    const offState = await req('/api/state');
    assert.equal(offState.json.config.autoWire, false);
    // Existing wires are not removed when autoWire is switched off.
    assert.equal(HOOK_ADAPTERS['claude-code'].isInstalled(), true);

    // Back on: rescan wires the detected agent again.
    await req('/api/config', 'POST', { autoWire: true });
    const r4 = await req('/api/adapters/rescan', 'POST', {});
    assert.equal(r4.json.autoWire, true);
    assert.ok(r4.json.adapters.find((a) => a.id === 'cursor').installed);
  } finally {
    await srv.close();
  }
});

test('quick setup and doctor respect a disconnected agent', async () => {
  for (const a of Object.values(HOOK_ADAPTERS)) { try { a.uninstall(); } catch {} }
  saveConfig({ autoWire: true, unwiredAdapters: [], adapters: { ...loadConfig().adapters, cursor: true, 'claude-code': true } });
  recordAdapterUnwired('cursor');
  const { applyQuickSetup } = await import('../../src/setup.mjs');
  const r = await applyQuickSetup({ verifyRemote: false, ensureDaemon: false, wireAdapters: true, locale: 'en' });
  assert.equal(r.applied.wired.some((x) => x.id === 'cursor'), false, 'quick setup must not rewire a disconnected agent');
  assert.equal(HOOK_ADAPTERS.cursor.isInstalled(), false);
  assert.equal(r.applied.wired.some((x) => x.id === 'claude-code'), true, 'other detected agents are still wired');
  assert.equal(r.verification.issues.some((i) => i.code === 'adapter_not_wired' && i.adapter === 'cursor'), false, 'doctor must not nag about the explicit choice');
  const c = r.verification.adapters.find((a) => a.id === 'cursor');
  assert.equal(c.optedOut, true);
});