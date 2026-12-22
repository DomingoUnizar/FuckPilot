// An update is offered only when our release key vouches for it. Every other case here is someone who can edit the
// release page (or the traffic to it) but does not hold the key.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isolate, releaseKey } from './helpers.mjs';

const env = isolate('release-signature');
test.after(() => env.cleanup());
const { checkForUpdates } = await import('../../desktop/src/updater.mjs');
const { desktopT } = await import('../../desktop/src/i18n.mjs');

const ours = releaseKey();
const theirs = releaseKey();
const listOf = (name, content = 'installer') => `${crypto.createHash('sha256').update(content).digest('hex')}  ${name}\n`;
const installer = (v) => `FuckPilot-Setup-${v}-x64.exe`;

/** Offers version 2.0.0 to a 1.0.0 install. A file set to a number answers with that HTTP status. */
async function offer({ name = installer('2.0.0'), sums, sig, publicKey = ours.publicKey }) {
  const files = { [name]: 'installer', 'SHA256SUMS.txt': sums, 'SHA256SUMS.txt.sig': sig };
  const server = http.createServer((req, res) => {
    const base = `http://127.0.0.1:${server.address().port}/`;
    const file = files[decodeURIComponent(req.url.slice(1))];
    if (req.url === '/latest') {
      return res.end(JSON.stringify({ tag_name: 'v2.0.0', assets: Object.keys(files).filter((f) => files[f] !== undefined).map((f) => ({ name: f, browser_download_url: base + f })) }));
    }
    if (typeof file === 'number') res.writeHead(file);
    res.end(typeof file === 'number' ? '' : file);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  process.env.FUCKPILOT_UPDATE_FEED_URL = `http://127.0.0.1:${server.address().port}/latest`;
  try {
    return await checkForUpdates({ currentVersion: '1.0.0', platform: 'win32', arch: 'x64', ...(publicKey ? { publicKey } : {}) });
  } finally {
    delete process.env.FUCKPILOT_UPDATE_FEED_URL;
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
}

function assertBlocked(info) {
  assert.equal(info.status, 'error');
  assert.equal(info.error, desktopT('en')('updater.notSigned', { v: '2.0.0' }));
  assert.equal(info.asset, null, 'nothing is left to download');
  assert.equal(info.sha256, null);
}

const good = listOf(installer('2.0.0'));

test('a release signed with our key is offered', async () => {
  const info = await offer({ sums: good, sig: ours.sign(good) });
  assert.equal(info.status, 'available');
  assert.equal(info.sha256, good.slice(0, 64));
});

test('no signature, no update', async () => {
  assertBlocked(await offer({ sums: good }));
  assertBlocked(await offer({ sig: ours.sign(good) }));
});

test('a swapped installer with a rewritten hash list is blocked', async () => {
  assertBlocked(await offer({ sums: listOf(installer('2.0.0'), 'malware'), sig: ours.sign(good) }));
});

test('someone else\'s signature is blocked, and the app itself trusts only the real release key', async () => {
  assertBlocked(await offer({ sums: good, sig: theirs.sign(good) }));
  assertBlocked(await offer({ sums: good, sig: 'not a signature' }));
  assertBlocked(await offer({ sums: good, sig: ours.sign(good), publicKey: null }));
});

test('an old signed release cannot come back as a newer version', async () => {
  for (const v of ['1.3.0', '2.0.0-beta.1', '12.0.0']) {
    const old = listOf(installer(v));
    assertBlocked(await offer({ name: installer(v), sums: old, sig: ours.sign(old) }));
  }
  const old = listOf(installer('1.3.0'));
  assertBlocked(await offer({ sums: old, sig: ours.sign(old) })); // same old file, renamed to the new version
});

test('a server error is reported as such, not as tampering', async () => {
  const info = await offer({ sums: good, sig: 503 });
  assert.equal(info.status, 'error');
  assert.match(info.error, /HTTP 503/);
});

test('the installer names we really publish all carry their version where the updater looks', async () => {
  const { selectReleaseAsset } = await import('../../desktop/src/updater.mjs');
  for (const v of ['1.4.0', '1.4.0-beta.2']) {
    const names = [`FuckPilot-Setup-${v}-x64.exe`, `FuckPilot-${v}-arm64.dmg`, `FuckPilot-${v}-x64.dmg`, `FuckPilot-${v}-x86_64.AppImage`, `FuckPilot-${v}-amd64.deb`];
    const sums = names.map((n) => listOf(n)).join('');
    const targets = [['win32', 'x64'], ['darwin', 'arm64'], ['darwin', 'x64'], ['linux', 'x64', true], ['linux', 'x64', false]];
    const server = http.createServer((req, res) => {
      const base = `http://127.0.0.1:${server.address().port}/`;
      if (req.url === '/latest') return res.end(JSON.stringify({ tag_name: `v${v}`, assets: [...names, 'SHA256SUMS.txt', 'SHA256SUMS.txt.sig'].map((f) => ({ name: f, browser_download_url: base + f })) }));
      res.end(req.url.endsWith('.sig') ? ours.sign(sums) : sums);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    process.env.FUCKPILOT_UPDATE_FEED_URL = `http://127.0.0.1:${server.address().port}/latest`;
    try {
      for (const [i, [platform, arch, isAppImage = false]] of targets.entries()) {
        const info = await checkForUpdates({ currentVersion: '1.3.0', platform, arch, isAppImage, publicKey: ours.publicKey });
        assert.equal(info.status, 'available', `${names[i]}: ${info.error}`);
        assert.equal(info.asset.name, names[i]);
        assert.equal(selectReleaseAsset(names.map((name) => ({ name })), { platform, arch, isAppImage }).asset.name, names[i]);
      }
    } finally {
      delete process.env.FUCKPILOT_UPDATE_FEED_URL;
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  }
});

test('the signing script writes nothing without the real key', () => {
  const script = path.resolve(import.meta.dirname, '../../desktop/scripts/sign-release.mjs');
  const sums = path.join(env.root, 'SHA256SUMS.txt');
  fs.writeFileSync(sums, good);
  const wrong = crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' });
  for (const [key, message] of [['', /is empty/], ['garbage', /not a private key/], [wrong, /not the key the app trusts/]]) {
    for (const target of [sums, '--check']) {
      const run = spawnSync(process.execPath, [script, target], { env: { ...process.env, FUCKPILOT_RELEASE_KEY: key }, encoding: 'utf8' });
      assert.equal(run.status, 1);
      assert.match(run.stderr, message);
      assert.equal(run.stdout, '');
    }
  }
  assert.equal(fs.existsSync(`${sums}.sig`), false);
});
