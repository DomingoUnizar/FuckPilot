import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isolate } from './helpers.mjs';

const env = isolate('quality-phase2');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const { fpPaths } = await import('../../src/paths.mjs');
const { readJSON, readJSONRecoverable } = await import('../../src/util.mjs');
const { loadConfig, saveConfig } = await import('../../src/config.mjs');
const {
  withLock,
  readState,
  appendRecord,
  readRecords,
  updateRecord,
  getRecordsRevision,
  compactRecords,
  setMomentPinned,
} = await import('../../src/store.mjs');
const { redactSecrets } = await import('../../src/privacy.mjs');
const { validateWebhookUrl, sanitizeWebhooks } = await import('../../src/webhook.mjs');
const { adapterStatus, invalidateAdapterCache, HOOK_ADAPTERS } = await import('../../src/adapters/index.mjs');
const { startServer, publicState, exportSnapshot } = await import('../../src/daemon/server.mjs');

test('readRecords() uses mtime+size cache and invalidates revision on appendRecord() and updateRecord()', () => {
  appendRecord({ id: 'cache_1', ts: Date.now(), verdict: 'roast', severity: 3, roast: 'first' });
  const revAfterAppend = getRecordsRevision();
  const firstRead = readRecords();
  assert.equal(firstRead.length, 1);
  const revAfterFirstRead = getRecordsRevision();
  assert.ok(revAfterFirstRead >= revAfterAppend);

  const secondRead = readRecords();
  const thirdRead = readRecords();
  assert.equal(getRecordsRevision(), revAfterFirstRead);
  assert.equal(secondRead.length, 1);
  assert.equal(thirdRead[0].id, 'cache_1');

  appendRecord({ id: 'cache_2', ts: Date.now(), verdict: 'pass' });
  const revAfterSecondAppend = getRecordsRevision();
  assert.ok(revAfterSecondAppend > revAfterFirstRead);

  const fourthRead = readRecords();
  assert.equal(fourthRead.length, 2);
  const revAfterFourthRead = getRecordsRevision();

  assert.equal(updateRecord('cache_1', { delivered: true, deliveredVia: 'test' }), true);
  const revAfterUpdate = getRecordsRevision();
  assert.ok(revAfterUpdate > revAfterFourthRead);

  const updated = readRecords().find((r) => r.id === 'cache_1');
  assert.equal(updated.delivered, true);
  assert.equal(updated.deliveredVia, 'test');
});

test('withLock() recovers a dead-PID lock file in under 400ms', () => {
  const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
  assert.equal(dead.status, 0);
  const deadPid = dead.pid;
  assert.ok(Number.isInteger(deadPid) && deadPid > 0);

  const p = fpPaths();
  fs.mkdirSync(p.data, { recursive: true });
  fs.writeFileSync(p.lock, String(deadPid));

  const t0 = Date.now();
  const res = withLock(() => 'acquired');
  const elapsed = Date.now() - t0;

  assert.equal(res, 'acquired');
  assert.ok(elapsed < 400, `expected dead-PID lock recovery < 400ms, got ${elapsed}ms`);
  assert.equal(fs.existsSync(p.lock), false);
});

test('withLock() waits while Windows still deletes the last lock file, and gives up on a folder it may not write to', (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' });
  t.after(() => Object.defineProperty(process, 'platform', platform));
  const open = fs.openSync;
  let refusals = 3;
  t.mock.method(fs, 'openSync', (file, ...rest) => {
    if (file === fpPaths().lock && refusals-- > 0) throw Object.assign(new Error('operation not permitted'), { code: 'EPERM' });
    return open(file, ...rest);
  });
  assert.equal(withLock(() => 'acquired'), 'acquired');
  assert.equal(refusals, -1);

  refusals = Infinity;
  assert.throws(() => withLock(() => assert.fail('ran without the lock')), { code: 'EPERM' });
});

test('corrupt state.json and config.json are backed up to *.corrupt.* and safely recovered', () => {
  const p = fpPaths();
  fs.mkdirSync(p.data, { recursive: true });
  fs.writeFileSync(p.state, '{"broken": [');
  fs.writeFileSync(p.config, '{truncated json');

  assert.throws(() => readJSON(p.config), SyntaxError);
  assert.equal(readJSONRecoverable(path.join(p.data, 'does-not-exist.json'), 'missing'), 'missing');

  const recoveredState = readState();
  assert.equal(recoveredState.version, 1);
  assert.deepEqual(recoveredState.sessions, {});
  const stateCorrupt = fs.readdirSync(p.data).filter((f) => f.startsWith('state.json.corrupt.'));
  assert.ok(stateCorrupt.length >= 1);
  assert.equal(fs.readFileSync(path.join(p.data, stateCorrupt[0]), 'utf8'), '{"broken": [');

  const recoveredCfg = loadConfig();
  assert.equal(recoveredCfg.configVersion, 2);
  assert.equal(recoveredCfg.enabled, true);
  const cfgCorrupt = fs.readdirSync(p.home).filter((f) => f.startsWith('config.json.corrupt.'));
  assert.ok(cfgCorrupt.length >= 1);

  const saved = saveConfig({ fireLevel: 3 });
  assert.equal(saved.fireLevel, 3);
  assert.equal(loadConfig().fireLevel, 3);
});

test('compactRecords() archives overflow records by YYYY-MM into data/archive/ and shrinks active log', () => {
  const p = fpPaths();
  fs.rmSync(p.records, { force: true });
  fs.rmSync(path.join(p.data, 'archive'), { recursive: true, force: true });

  const jan = new Date(2025, 0, 15, 12, 0, 0).getTime();
  const feb = new Date(2025, 1, 20, 12, 0, 0).getTime();
  const mar = new Date(2025, 2, 10, 12, 0, 0).getTime();

  appendRecord({ id: 'cmp_1', ts: jan, verdict: 'roast', roast: 'jan 1' });
  appendRecord({ id: 'cmp_2', ts: jan + 1000, verdict: 'roast', roast: 'jan 2' });
  appendRecord({ id: 'cmp_3', ts: feb, verdict: 'roast', roast: 'feb 1' });
  appendRecord({ id: 'cmp_4', ts: mar, verdict: 'roast', roast: 'mar 1' });
  appendRecord({ id: 'cmp_5', ts: mar + 1000, verdict: 'roast', roast: 'mar 2' });

  const noop = compactRecords({ maxBytes: 1024 * 1024, keepCount: 50 });
  assert.equal(noop.compacted, false);

  const res = compactRecords({ maxBytes: 1024 * 1024, keepCount: 2 });
  assert.equal(res.compacted, true);
  assert.equal(res.kept, 2);
  assert.equal(res.archived, 3);

  const active = readRecords();
  assert.deepEqual(active.map((r) => r.id), ['cmp_4', 'cmp_5']);

  const janArchive = fs.readFileSync(path.join(p.data, 'archive', 'roasts.2025-01.jsonl'), 'utf8')
    .trim().split('\n').map((l) => JSON.parse(l));
  const febArchive = fs.readFileSync(path.join(p.data, 'archive', 'roasts.2025-02.jsonl'), 'utf8')
    .trim().split('\n').map((l) => JSON.parse(l));

  assert.deepEqual(janArchive.map((r) => r.id), ['cmp_1', 'cmp_2']);
  assert.deepEqual(febArchive.map((r) => r.id), ['cmp_3']);
});

test('privacy.mjs redacts HuggingFace, xAI, and URL query-string secrets', () => {
  const hf = ['hf', '_', 'A'.repeat(24)].join('');
  const xai = ['xai', '-', 'B'.repeat(24)].join('');
  const text = [
    `token=${hf}`,
    `xai=${xai}`,
    'https://api.example.com/v1?api_key=supersecret123&model=fast',
    'https://api.example.com/v2?token=tok_abcdef123456&page=2',
    'https://api.example.com/v3?access_token=acc_987654321&ok=1',
    'https://api.example.com/v4?auth=myauth999&key=k12345',
  ].join('\n');

  const out = redactSecrets(text);
  assert.ok(!out.includes(hf));
  assert.ok(!out.includes(xai));
  assert.ok(!out.includes('supersecret123'));
  assert.ok(!out.includes('tok_abcdef123456'));
  assert.ok(!out.includes('acc_987654321'));
  assert.ok(!out.includes('myauth999'));
  assert.ok(!out.includes('k12345'));

  assert.match(out, /\[REDACTED huggingface token\]/);
  assert.match(out, /\[REDACTED xai key\]/);
  assert.match(out, /\?api_key=\[REDACTED\]&model=fast/);
  assert.match(out, /\?token=\[REDACTED\]&page=2/);
  assert.match(out, /\?access_token=\[REDACTED\]&ok=1/);
  assert.match(out, /\?auth=\[REDACTED\]&key=\[REDACTED\]/);
});

test('webhook.mjs blocks SSRF metadata and private IPs while permitting loopback and public HTTPS', () => {
  const blocked = [
    'http://169.254.169.254/latest/meta-data',
    'https://169.254.169.254/latest/meta-data',
    'https://10.0.0.1/hook',
    'https://192.168.1.50/hook',
    'https://172.16.0.1/hook',
    'https://172.31.255.10/hook',
    'https://0.0.0.0/hook',
    'https://[fe80::1]/hook',
    'https://[fc00::1]/hook',
    'https://[::]/hook',
    'https://[::ffff:10.0.0.1]/hook',
  ];
  for (const url of blocked) {
    const check = validateWebhookUrl(url);
    assert.equal(check.ok, false, `expected blocked: ${url}`);
    assert.ok(check.error.length > 0);
    assert.throws(() => sanitizeWebhooks([{ url }], { strict: true }), /not allowed/i);
  }

  const allowed = [
    'http://127.0.0.1:9999/hook',
    'http://localhost:9999/hook',
    'http://[::1]:9999/hook',
    'https://discord.com/api/webhooks/1/2',
  ];
  for (const url of allowed) {
    const check = validateWebhookUrl(url);
    assert.equal(check.ok, true, `expected allowed: ${url} (${check.error || ''})`);
  }
});

test('adapterStatus() caches within 5s, honors invalidateAdapterCache(), and tracks env dir switches', () => {
  invalidateAdapterCache();
  const claudeSettings = HOOK_ADAPTERS['claude-code'].configPath();
  fs.writeFileSync(claudeSettings, JSON.stringify({ hooks: {} }));

  const s1 = adapterStatus();
  assert.equal(s1.find((a) => a.id === 'claude-code').installed, false);

  // Modify config on disk directly without invalidateAdapterCache(): cache returns stale false
  fs.writeFileSync(claudeSettings, JSON.stringify({
    hooks: { Stop: [{ matcher: '*', hooks: [{ type: 'command', command: 'node "/app/bin/fuckpilot.mjs" hook claude-code' }] }] },
  }));
  const s2 = adapterStatus();
  assert.equal(s2.find((a) => a.id === 'claude-code').installed, false);

  invalidateAdapterCache();
  const s3 = adapterStatus();
  assert.equal(s3.find((a) => a.id === 'claude-code').installed, true);

  // Switching CLAUDE_CONFIG_DIR bypasses stale cache immediately
  const prevDir = process.env.CLAUDE_CONFIG_DIR;
  const altClaude = path.join(env.root, 'claude-alt');
  fs.mkdirSync(altClaude, { recursive: true });
  fs.writeFileSync(path.join(altClaude, 'settings.json'), JSON.stringify({ hooks: {} }));
  try {
    process.env.CLAUDE_CONFIG_DIR = altClaude;
    const s4 = adapterStatus();
    assert.equal(s4.find((a) => a.id === 'claude-code').installed, false);
  } finally {
    process.env.CLAUDE_CONFIG_DIR = prevDir;
    invalidateAdapterCache();
  }
});

test('adapterStatus() remembers a scan for five seconds from its end, however long it took', (t) => {
  const file = HOOK_ADAPTERS['claude-code'].configPath();
  const { now } = Date;
  const read = fs.readFileSync;
  let later = 0;
  let scans = 0;
  t.mock.method(Date, 'now', () => now() + later);
  t.mock.method(fs, 'readFileSync', (from, ...rest) => {
    if (from === file) { scans++; later += 8000; }
    return read(from, ...rest);
  });
  invalidateAdapterCache();
  adapterStatus();
  assert.equal(scans, 1);
  adapterStatus();
  assert.equal(scans, 1);
  later += 6000;
  adapterStatus();
  assert.equal(scans, 2);
});

test('daemon static traversal guard, SSE cap, publicState memoization, and recursive exportSnapshot', async () => {
  saveConfig({ port: 0 });
  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });

  try {
    const rawGet = (reqPath) =>
      new Promise((resolve, reject) => {
        const req = http.request(
          { host: '127.0.0.1', port: srv.port, path: reqPath, headers: { Host: `127.0.0.1:${srv.port}` } },
          (res) => {
            res.resume();
            resolve(res.statusCode);
          }
        );
        req.on('error', reject);
        req.end();
      });

    assert.equal(await rawGet('/../package.json'), 404);
    assert.equal(await rawGet('/..%2fpackage.json'), 403);
    assert.equal(await rawGet('/..%2fdashboard-evil/secret.txt'), 403);
    assert.equal(await rawGet('/..%5cdashboard-evil/secret.txt'), process.platform === 'win32' ? 403 : 404);
    assert.equal(await rawGet('/'), 200);

    // publicState memoizes stats/shareCards until records or pinnedMoments change
    const st1 = publicState();
    const st2 = publicState();
    assert.equal(st1.stats, st2.stats);
    assert.equal(st1.dailyReport, st2.dailyReport);
    assert.equal(st1.shareCards, st2.shareCards);

    setMomentPinned('cmp_4', true);
    const st3 = publicState();
    assert.equal(st3.stats, st1.stats);
    assert.notEqual(st3.shareCards, st1.shareCards);

    // Recursive exportSnapshot copies nested subdirectories
    const customDash = path.join(env.root, 'nested-dash');
    fs.mkdirSync(path.join(customDash, 'js', 'views'), { recursive: true });
    fs.writeFileSync(path.join(customDash, 'index.html'), '<html></html>');
    fs.writeFileSync(path.join(customDash, 'js', 'views', 'panel.js'), 'export const ok = true;');
    const outSnap = path.join(env.root, 'snap-recursive');
    exportSnapshot(outSnap, { redact: true, dashboardDir: customDash });
    assert.equal(fs.existsSync(path.join(outSnap, 'js', 'views', 'panel.js')), true);
    assert.equal(fs.existsSync(path.join(outSnap, 'state.json')), true);

    // SSE cap (MAX_SSE_CLIENTS = 50)
    const openSse = () =>
      new Promise((resolve, reject) => {
        const req = http.get(`http://127.0.0.1:${srv.port}/api/events?token=${srv.token}`, (res) => {
          resolve({ req, res });
        });
        req.on('error', reject);
      });

    const streams = [];
    try {
      for (let i = 0; i < 50; i++) {
        const s = await openSse();
        assert.equal(s.res.statusCode, 200);
        streams.push(s);
      }
      const extra = await openSse();
      assert.equal(extra.res.statusCode, 429);
      extra.res.resume();
      extra.req.destroy();
    } finally {
      for (const s of streams) {
        s.res.destroy();
        s.req.destroy();
      }
    }
  } finally {
    await srv.close();
  }
});

test.after(() => {
  env.cleanup();
});
