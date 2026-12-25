// Security software can forbid FuckPilot to start another program. Node then throws at once (EPERM) and never sends the
// `error` event. Seen on Windows 11 with Kaspersky on 2026-12-25: the hotkey helper was refused and took the whole
// background service with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import http from 'node:http';
import { syncBuiltinESMExports } from 'node:module';
import { isolate } from './helpers.mjs';

const env = isolate('refused-programs');
delete process.env.FUCKPILOT_NO_HOTKEY;
const real = { spawn: childProcess.spawn, execFile: childProcess.execFile };
const refuse = () => { throw Object.assign(new Error('spawn EPERM'), { code: 'EPERM', syscall: 'spawn' }); };
Object.assign(childProcess, { spawn: refuse, execFile: refuse });
syncBuiltinESMExports();
test.after(() => {
  Object.assign(childProcess, real);
  syncBuiltinESMExports();
  env.cleanup();
});

test('the background service starts although it may not start any other program', async () => {
  const { startServer } = await import('../../src/daemon/server.mjs');
  const { prefetchHostPaths } = await import('../../src/adapters/common.mjs');
  const daemon = await startServer({ quiet: true });
  try {
    await prefetchHostPaths();
    const status = await new Promise((resolve, reject) => http.get(`http://127.0.0.1:${daemon.port}/api/ping`, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject));
    assert.equal(status, 200);
  } finally {
    await daemon.close();
  }
});
