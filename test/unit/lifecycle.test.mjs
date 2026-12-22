// Lifecycle regressions: updater hand-off/stall behavior, release-note readability, and installer script ergonomics.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isolate, releaseKey } from './helpers.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');
const env = isolate('lifecycle');

process.env.FUCKPILOT_NO_DESKTOP_REVIVE = '1';

const { checkForUpdates, downloadAndApplyUpdate } = await import('../../desktop/src/updater.mjs');
const { desktopT } = await import('../../desktop/src/i18n.mjs');
const { formatReleaseNotes } = await import('../../dashboard/js/cards.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('downloadAndApplyUpdate reports the installing stage, forwards env, and aborts a stalled download', async () => {
  const payload = Buffer.from('lifecycle-installer-payload-'.repeat(64));
  const sha = crypto.createHash('sha256').update(payload).digest('hex');
  const version = `9.9.${process.pid}`; // unique, so two runs never share a file in the temp folder
  const assetName = `FuckPilot-Setup-${version}-x64.exe`;
  const sums = `${sha}  ${assetName}\n`;
  const key = releaseKey();
  let mode = 'stall';
  let port = 0;
  const sockets = new Set();

  const server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        tag_name: `v${version}`,
        html_url: `https://github.com/DomingoUnizar/FuckPilot/releases/tag/v${version}`,
        body: '## Fixes\n- **Update** flow',
        assets: [
          { name: assetName, size: payload.length, browser_download_url: `http://127.0.0.1:${port}/asset/${assetName}` },
          { name: 'SHA256SUMS.txt', browser_download_url: `http://127.0.0.1:${port}/SHA256SUMS.txt` },
          { name: 'SHA256SUMS.txt.sig', browser_download_url: `http://127.0.0.1:${port}/SHA256SUMS.txt.sig` },
        ],
      }));
    }
    if (req.url === '/SHA256SUMS.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(sums);
    }
    if (req.url === '/SHA256SUMS.txt.sig') return res.end(key.sign(sums));
    if (req.url === `/asset/${assetName}`) {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(payload.length) });
      if (mode === 'stall') {
        res.write(payload.subarray(0, 16));
        return; // deliberately never end the response
      }
      return res.end(payload);
    }
    res.writeHead(404);
    res.end();
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = server.address().port;
  process.env.FUCKPILOT_UPDATE_FEED_URL = `http://127.0.0.1:${port}/latest`;

  const dest = path.join(os.tmpdir(), assetName);
  const part = `${dest}.part`;
  try {
    const info = await checkForUpdates({ currentVersion: '1.0.0', platform: 'win32', arch: 'x64', locale: 'en', publicKey: key.publicKey });
    assert.equal(info.status, 'available');
    assert.equal(info.sha256, sha);

    const stalledAt = Date.now();
    await assert.rejects(
      downloadAndApplyUpdate({
        updateInfo: info,
        platform: 'win32',
        locale: 'en',
        stallTimeoutMs: 200,
        spawnFn: () => ({ unref() {} }),
        onBeforeQuit: async () => {},
      }),
      /Download stalled/
    );
    assert.ok(Date.now() - stalledAt < 5000, 'stalled download must fail fast instead of hanging');
    assert.equal(fs.existsSync(part), false, 'partial file must be cleaned up after a stall');

    mode = 'ok';
    const progress = [];
    const spawned = [];
    const res = await downloadAndApplyUpdate({
      updateInfo: info,
      platform: 'win32',
      installDir: path.join(env.root, 'install dir'),
      locale: 'en',
      env: { ...process.env, FUCKPILOT_PROBE: '1' },
      onProgress: (p) => progress.push(p),
      spawnFn: (cmd, args, opts) => {
        spawned.push({ cmd, args, opts });
        return { unref() {} };
      },
      onBeforeQuit: async () => {},
    });
    assert.equal(res.applied, 'installer_launched');
    assert.equal(spawned.length, 1);
    assert.ok(spawned[0].args.includes('/S'));
    assert.ok(spawned[0].args.includes('/RELAUNCH'));
    assert.ok(spawned[0].args.includes(`/D=${path.join(env.root, 'install dir')}`));
    assert.equal(spawned[0].opts.env.FUCKPILOT_PROBE, '1');
    const last = progress.at(-1);
    assert.equal(last.stage, 'installing');
    assert.equal(last.percent, 100);
    assert.ok(Number.isFinite(last.bytesPerSec) && last.bytesPerSec >= 0);
    fs.rmSync(res.path, { force: true });
  } finally {
    delete process.env.FUCKPILOT_UPDATE_FEED_URL;
    for (const s of sockets) {
      try { s.destroy(); } catch {}
    }
    await new Promise((resolve) => server.close(resolve));
    await sleep(20);
    fs.rmSync(dest, { force: true });
    fs.rmSync(part, { force: true });
  }
});

test('updater stall error is localized in all desktop locales', () => {
  for (const loc of ['zh', 'en', 'es-ES', 'es-419']) {
    const msg = desktopT(loc)('updater.downloadStalled');
    assert.ok(msg && msg !== 'updater.downloadStalled', `${loc} missing updater.downloadStalled`);
  }
});

test('formatReleaseNotes turns raw GitHub markdown into short readable lines', () => {
  const notes = [
    '## FuckPilot v1.2.2',
    '',
    '- **Fix** the [update flow](https://github.com/DomingoUnizar/FuckPilot/releases) bug',
    '- Add `repair` rollback',
    '- Third bullet',
    '- Fourth bullet',
    '- Fifth bullet should be cut',
    '<!-- hidden -->',
  ].join('\n');
  const out = formatReleaseNotes(notes);
  assert.doesNotMatch(out, /[#*`]|https:\/\/|<!--/);
  assert.match(out, /^FuckPilot v1\.2\.2/);
  assert.match(out, /• Fix the update flow bug/);
  assert.match(out, /• Add repair rollback/);
  assert.ok(out.split('\n').length <= 4, `expected at most 4 lines, got:\n${out}`);
  assert.equal(formatReleaseNotes(''), '');
  const capped = formatReleaseNotes('x'.repeat(600), { maxLines: 1, maxChars: 50 });
  assert.equal(capped.length, 50);
  assert.ok(capped.endsWith('…'));
});

test('CLI install scripts support branch and tag refs with localized download errors', () => {
  const ps1 = fs.readFileSync(path.join(ROOT, 'scripts', 'install.ps1'), 'utf8');
  const sh = fs.readFileSync(path.join(ROOT, 'scripts', 'install.sh'), 'utf8');

  assert.match(ps1, /refs\/heads\/\$Ref/);
  assert.match(ps1, /refs\/tags\/\$Ref/);
  assert.equal((ps1.match(/DownloadFailed = /g) || []).length, 4, 'install.ps1 needs 4 localized DownloadFailed messages');
  assert.match(ps1, /\$env:Path -split ';'.*-notcontains \$bin/);
  assert.match(sh, /refs\/heads\/\$REF/);
  assert.match(sh, /refs\/tags\/\$REF/);
  assert.equal((sh.match(/MSG_DOWNLOAD_FAILED=/g) || []).length, 4, 'install.sh needs 4 localized download error messages');
  assert.match(sh, /echo "\$MSG_DOWNLOAD_FAILED" >&2/);
});

test('desktop exposes update-state and adapters-changed events and the dashboard renders update notices', () => {
  const preload = fs.readFileSync(path.join(ROOT, 'desktop', 'src', 'preload.cjs'), 'utf8');
  assert.match(preload, /onUpdateState:/);
  assert.match(preload, /fp:update-state/);
  assert.match(preload, /onAdaptersChanged:/);
  assert.match(preload, /fp:adapters-changed/);

  const main = fs.readFileSync(path.join(ROOT, 'desktop', 'src', 'main.mjs'), 'utf8');
  assert.match(main, /fp:update-state/);
  assert.match(main, /fp:adapters-changed/);
  assert.match(main, /autoRescanAdapters/);
  assert.match(main, /notify\.updatedTitle/);

  const cards = fs.readFileSync(path.join(ROOT, 'dashboard', 'js', 'cards.js'), 'utf8');
  assert.match(cards, /export function renderDesktopUpdateNotice/);
  assert.match(cards, /dtNoAgentsHint/);
  assert.match(cards, /dtRescanNone/);
  const html = fs.readFileSync(path.join(ROOT, 'dashboard', 'index.html'), 'utf8');
  assert.match(html, /id="update-notice"/);

  const nsis = fs.readFileSync(path.join(ROOT, 'desktop', 'build', 'installer.nsh'), 'utf8');
  assert.match(nsis, /\/RELAUNCH/);
  assert.match(nsis, /Exec '"\$INSTDIR\\\$\{APP_EXECUTABLE_FILENAME\}" --updated'/);
  assert.doesNotMatch(nsis, /ExecShellAsUser/, 'relaunch must inherit the updater environment (tests, custom homes, ports)');

  const e2e = fs.readFileSync(path.join(ROOT, 'desktop', 'test', 'e2e-win-installer.mjs'), 'utf8');
  assert.match(e2e, /path\.join\(home, '\.cursor', 'hooks\.json'\)/);
  assert.equal((e2e.match(/FUCKPILOT_CURSOR_DIR:/g) || []).length, 2, 'both E2E environments must isolate Cursor hooks');
});