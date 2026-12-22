import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { isolate, releaseKey } from './helpers.mjs';

const env = isolate('desktop');
const prevEnv = {
  APPDATA: process.env.APPDATA,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  FUCKPILOT_AUTOSTART_REG_VALUE: process.env.FUCKPILOT_AUTOSTART_REG_VALUE,
  FUCKPILOT_NO_DESKTOP_REVIVE: process.env.FUCKPILOT_NO_DESKTOP_REVIVE,
  FUCKPILOT_UPDATE_FEED_URL: process.env.FUCKPILOT_UPDATE_FEED_URL,
};

process.env.APPDATA = path.join(env.root, 'appdata');
process.env.XDG_CONFIG_HOME = path.join(env.root, 'xdg');
process.env.FUCKPILOT_AUTOSTART_REG_VALUE = 'FuckPilotDesktopUnitTest';
process.env.FUCKPILOT_NO_DESKTOP_REVIVE = '1';

const { fpPaths } = await import('../../src/paths.mjs');
const { loadConfig, saveConfig, saveApiKey, sanitizeConfig } = await import('../../src/config.mjs');
const { syncRuntime, install, uninstall } = await import('../../src/installer.mjs');
const {
  compareVersions,
  parseSha256Sums,
  validateDownloadUrl,
  selectReleaseAsset,
  checkForUpdates,
  downloadAndApplyUpdate,
} = await import('../../desktop/src/updater.mjs');
const { createPetController, resolvePetBounds } = await import('../../desktop/src/pet.mjs');
const { resolveMainWindowBounds } = await import('../../desktop/src/window-bounds.mjs');
const { createTray } = await import('../../desktop/src/tray.mjs');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function sha256Bytes(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function seedAgents() {
  fs.rmSync(env.claude, { recursive: true, force: true });
  fs.rmSync(env.codex, { recursive: true, force: true });
  fs.rmSync(env.gemini, { recursive: true, force: true });
  fs.mkdirSync(env.claude, { recursive: true });
  fs.mkdirSync(env.codex, { recursive: true });
  fs.mkdirSync(path.join(env.gemini, 'antigravity'), { recursive: true });
  fs.mkdirSync(path.join(env.gemini, 'config'), { recursive: true });
  const preClaude = { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify.sh' }] }] } };
  const preGemini = { mine: { Stop: [{ type: 'command', command: 'python x.py' }] } };
  fs.writeFileSync(path.join(env.claude, 'settings.json'), JSON.stringify(preClaude));
  fs.writeFileSync(path.join(env.gemini, 'config', 'hooks.json'), JSON.stringify(preGemini));
  return { preClaude, preGemini };
}

test('syncRuntime copies node binary, skips when SHA-256 matches, and sets POSIX mode', () => {
  const first = syncRuntime(process.execPath);
  assert.equal(first.copied, true);
  assert.equal(first.nodeBin, fpPaths().nodeBin);
  assert.ok(fs.existsSync(first.nodeBin));
  assert.equal(sha256File(first.nodeBin), sha256File(process.execPath));
  if (process.platform !== 'win32') {
    assert.notEqual(fs.statSync(first.nodeBin).mode & 0o111, 0);
  }

  const second = syncRuntime(process.execPath);
  assert.equal(second.copied, false);
  assert.equal(second.nodeBin, first.nodeBin);
});

const key = releaseKey();

test('updater compareVersions orders prerelease, release, and v-prefixed versions', () => {
  assert.equal(compareVersions('0.1.0-alpha', '0.1.0') < 0, true);
  assert.equal(compareVersions('0.1.0', '0.1.1-test.1') < 0, true);
  assert.equal(compareVersions('0.1.1-test.1', '0.1.1') < 0, true);
  assert.equal(compareVersions('v0.2.0', '0.1.9') > 0, true);
  assert.equal(compareVersions('0.1.0', 'v0.1.0'), 0);
});

test('updater selectReleaseAsset matches all target platforms and SHA256SUMS.txt', () => {
  const assets = [
    { name: 'FuckPilot-Setup-0.2.0-x64.exe', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot-Setup-0.2.0-x64.exe' },
    { name: 'FuckPilot-0.2.0-arm64.dmg', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot-0.2.0-arm64.dmg' },
    { name: 'FuckPilot-0.2.0-x64.dmg', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot-0.2.0-x64.dmg' },
    { name: 'FuckPilot-0.2.0-x64.AppImage', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot-0.2.0-x64.AppImage' },
    { name: 'FuckPilot-0.2.0-amd64.deb', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot-0.2.0-amd64.deb' },
    { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/SHA256SUMS.txt' },
  ];

  const win = selectReleaseAsset(assets, { platform: 'win32', arch: 'x64', isAppImage: false });
  assert.equal(win.asset?.name, 'FuckPilot-Setup-0.2.0-x64.exe');
  assert.equal(win.shaAsset?.name, 'SHA256SUMS.txt');

  const macArm = selectReleaseAsset(assets, { platform: 'darwin', arch: 'arm64', isAppImage: false });
  assert.equal(macArm.asset?.name, 'FuckPilot-0.2.0-arm64.dmg');
  assert.equal(macArm.shaAsset?.name, 'SHA256SUMS.txt');

  const macX64 = selectReleaseAsset(assets, { platform: 'darwin', arch: 'x64', isAppImage: false });
  assert.equal(macX64.asset?.name, 'FuckPilot-0.2.0-x64.dmg');
  assert.equal(macX64.shaAsset?.name, 'SHA256SUMS.txt');

  const linuxAppImage = selectReleaseAsset(assets, { platform: 'linux', arch: 'x64', isAppImage: true });
  assert.equal(linuxAppImage.asset?.name, 'FuckPilot-0.2.0-x64.AppImage');
  assert.equal(linuxAppImage.shaAsset?.name, 'SHA256SUMS.txt');

  const linuxX8664Assets = [
    { name: 'FuckPilot-0.2.0-x86_64.AppImage', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot-0.2.0-x86_64.AppImage' },
    { name: 'SHA256SUMS.txt', browser_download_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/SHA256SUMS.txt' },
  ];
  const linuxX8664AppImage = selectReleaseAsset(linuxX8664Assets, { platform: 'linux', arch: 'x64', isAppImage: true });
  assert.equal(linuxX8664AppImage.asset?.name, 'FuckPilot-0.2.0-x86_64.AppImage');
  assert.equal(linuxX8664AppImage.shaAsset?.name, 'SHA256SUMS.txt');

  const linuxDeb = selectReleaseAsset(assets, { platform: 'linux', arch: 'x64', isAppImage: false });
  assert.equal(linuxDeb.asset?.name, 'FuckPilot-0.2.0-amd64.deb');
  assert.equal(linuxDeb.shaAsset?.name, 'SHA256SUMS.txt');
});

test('updater parseSha256Sums parses standard and binary checksum formats', () => {
  const h1 = 'a'.repeat(64);
  const h2 = 'B'.repeat(64);
  const parsed = parseSha256Sums([
    '# comment',
    '',
    `${h1}  ./FuckPilot-Setup-0.2.0-x64.exe`,
    `${h2} *FuckPilot-0.2.0-amd64.deb`,
  ].join('\n'));
  assert.equal(parsed.get('FuckPilot-Setup-0.2.0-x64.exe'), h1);
  assert.equal(parsed.get('FuckPilot-0.2.0-amd64.deb'), h2.toLowerCase());
});

test('updater validateDownloadUrl enforces trusted HTTPS hosts', () => {
  assert.throws(() => validateDownloadUrl('https://evil.example.com/FuckPilot.exe'), /Untrusted update host/);
  assert.throws(() => validateDownloadUrl('https://github.com/OtherUser/FuckPilot/releases/download/v1/x.exe'), /Untrusted update host/);
  assert.throws(() => validateDownloadUrl('http://github.com/DomingoUnizar/FuckPilot/releases/download/v1/x.exe'), /Untrusted URL protocol/);
  assert.throws(() => validateDownloadUrl('http://evil.example.com/x.exe', { allowLocalhost: true }), /Untrusted URL protocol/);

  assert.equal(
    validateDownloadUrl('https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot.exe'),
    'https://github.com/DomingoUnizar/FuckPilot/releases/download/v0.2.0/FuckPilot.exe'
  );
  assert.equal(
    validateDownloadUrl('https://objects.githubusercontent.com/github-production-release-asset/123/installer.exe'),
    'https://objects.githubusercontent.com/github-production-release-asset/123/installer.exe'
  );
});

test('updater checkForUpdates and downloadAndApplyUpdate verify SHA-256 and reject tampered payloads', async () => {
  const validPayload = Buffer.from('valid-fuckpilot-installer-binary-payload');
  const tamperedPayload = Buffer.from('tampered-fuckpilot-installer-binary-payload');
  const validSha = sha256Bytes(validPayload);
  const assetName = 'FuckPilot-Setup-0.2.0-x64.exe';
  let serveTampered = false;
  let serverPort = 0;

  const server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        tag_name: 'v0.2.0',
        html_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/tag/v0.2.0',
        body: 'Release notes',
        assets: [
          {
            name: assetName,
            size: validPayload.length,
            browser_download_url: `http://127.0.0.1:${serverPort}/asset/${assetName}`,
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url: `http://127.0.0.1:${serverPort}/SHA256SUMS.txt`,
          },
          {
            name: 'SHA256SUMS.txt.sig',
            browser_download_url: `http://127.0.0.1:${serverPort}/SHA256SUMS.txt.sig`,
          },
        ],
      }));
    }
    if (req.url === '/SHA256SUMS.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`${validSha}  ${assetName}\n`);
    }
    if (req.url === '/SHA256SUMS.txt.sig') return res.end(key.sign(`${validSha}  ${assetName}\n`));
    if (req.url === `/asset/${assetName}`) {
      const buf = serveTampered ? tamperedPayload : validPayload;
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.length) });
      return res.end(buf);
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  serverPort = server.address().port;
  process.env.FUCKPILOT_UPDATE_FEED_URL = `http://127.0.0.1:${serverPort}/latest`;

  const dlDir = path.join(env.root, 'downloads');
  const spawned = [];
  const expectedPart = process.platform === 'win32'
    ? path.join(os.tmpdir(), `${assetName}.part`)
    : path.join(dlDir, `${assetName}.part`);
  let appliedDest = null;

  try {
    const info = await checkForUpdates({
      currentVersion: '0.1.0-alpha',
      publicKey: key.publicKey,
      platform: 'win32',
      arch: 'x64',
      isAppImage: false,
    });
    assert.equal(info.status, 'available');
    assert.equal(info.latestVersion, '0.2.0');
    assert.equal(info.sha256, validSha);

    const res = await downloadAndApplyUpdate({
      updateInfo: info,
      platform: 'win32',
      installDir: path.join(env.root, 'install-dir'),
      app: { getPath: () => dlDir },
      spawnFn: (cmd, args) => {
        spawned.push({ cmd, args });
        return { unref() {} };
      },
      onBeforeQuit: async () => {},
    });
    appliedDest = res.path;
    assert.equal(res.applied, 'installer_launched');
    assert.equal(sha256File(appliedDest), validSha);
    assert.equal(spawned.length, 1);
    assert.ok(spawned[0].args.includes('/S'));

    serveTampered = true;
    await assert.rejects(
      downloadAndApplyUpdate({
        updateInfo: info,
        platform: 'win32',
        app: { getPath: () => dlDir },
        spawnFn: () => ({ unref() {} }),
      }),
      /SHA-256 mismatch/
    );
    assert.equal(fs.existsSync(expectedPart), false);
    assert.equal(fs.existsSync(path.join(os.tmpdir(), `${assetName}.part`)), false);
  } finally {
    if (appliedDest) fs.rmSync(appliedDest, { force: true });
    fs.rmSync(expectedPart, { force: true });
    delete process.env.FUCKPILOT_UPDATE_FEED_URL;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('updater checkForUpdates handles array releases feeds with draft/prerelease filtering and empty feeds', async () => {
  const asset020 = 'FuckPilot-Setup-0.2.0-x64.exe';
  const asset030Beta = 'FuckPilot-Setup-0.3.0-beta.1-x64.exe';
  const sha020 = '1'.repeat(64);
  const sha030Beta = '2'.repeat(64);
  let serverPort = 0;
  let feedMode = 'mixed';

  const server = http.createServer((req, res) => {
    if (req.url === '/releases') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      if (feedMode === 'empty') {
        return res.end(JSON.stringify([]));
      }
      return res.end(JSON.stringify([
        {
          tag_name: 'v9.9.9',
          draft: true,
          prerelease: false,
          html_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/tag/v9.9.9',
          body: 'Draft release',
          assets: [{ name: 'FuckPilot-Setup-9.9.9-x64.exe', browser_download_url: `http://127.0.0.1:${serverPort}/asset/draft` }],
        },
        {
          tag_name: 'not-a-semver',
          draft: false,
          prerelease: false,
          html_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/tag/invalid',
          body: 'Unparseable tag',
          assets: [],
        },
        {
          tag_name: 'v0.3.0-beta.1',
          draft: false,
          prerelease: true,
          html_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/tag/v0.3.0-beta.1',
          body: 'Beta release',
          assets: [
            { name: asset030Beta, browser_download_url: `http://127.0.0.1:${serverPort}/asset/${asset030Beta}` },
            { name: 'SHA256SUMS.txt', browser_download_url: `http://127.0.0.1:${serverPort}/sums-beta` },
            { name: 'SHA256SUMS.txt.sig', browser_download_url: `http://127.0.0.1:${serverPort}/sums-beta.sig` },
          ],
        },
        {
          tag_name: 'v0.2.0',
          draft: false,
          prerelease: false,
          html_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/tag/v0.2.0',
          body: 'Stable release',
          assets: [
            { name: asset020, browser_download_url: `http://127.0.0.1:${serverPort}/asset/${asset020}` },
            { name: 'SHA256SUMS.txt', browser_download_url: `http://127.0.0.1:${serverPort}/sums-stable` },
            { name: 'SHA256SUMS.txt.sig', browser_download_url: `http://127.0.0.1:${serverPort}/sums-stable.sig` },
          ],
        },
      ]));
    }
    if (req.url === '/sums-stable') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`${sha020}  ${asset020}\n`);
    }
    if (req.url === '/sums-beta') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`${sha030Beta}  ${asset030Beta}\n`);
    }
    if (req.url === '/sums-stable.sig') return res.end(key.sign(`${sha020}  ${asset020}\n`));
    if (req.url === '/sums-beta.sig') return res.end(key.sign(`${sha030Beta}  ${asset030Beta}\n`));
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  serverPort = server.address().port;
  process.env.FUCKPILOT_UPDATE_FEED_URL = `http://127.0.0.1:${serverPort}/releases`;

  try {
    const stableInfo = await checkForUpdates({
      currentVersion: '0.1.0',
      publicKey: key.publicKey,
      platform: 'win32',
      arch: 'x64',
      isAppImage: false,
    });
    assert.equal(stableInfo.status, 'available');
    assert.equal(stableInfo.latestVersion, '0.2.0');
    assert.equal(stableInfo.sha256, sha020);
    assert.equal(stableInfo.asset?.name, asset020);

    const preInfo = await checkForUpdates({
      currentVersion: '0.1.0-alpha',
      publicKey: key.publicKey,
      platform: 'win32',
      arch: 'x64',
      isAppImage: false,
    });
    assert.equal(preInfo.status, 'available');
    assert.equal(preInfo.latestVersion, '0.3.0-beta.1');
    assert.equal(preInfo.sha256, sha030Beta);
    assert.equal(preInfo.asset?.name, asset030Beta);

    feedMode = 'empty';
    const emptyInfo = await checkForUpdates({
      currentVersion: '0.1.0-alpha',
      publicKey: key.publicKey,
      platform: 'win32',
      arch: 'x64',
      isAppImage: false,
    });
    assert.equal(emptyInfo.status, 'up_to_date');
    assert.equal(emptyInfo.latestVersion, '0.1.0-alpha');
    assert.equal(emptyInfo.asset, null);
    assert.equal(emptyInfo.error, null);
  } finally {
    delete process.env.FUCKPILOT_UPDATE_FEED_URL;
    await new Promise((resolve) => server.close(resolve));
  }
});

test('desktop install wires bundled node, keeps Codex hooks byte-identical across reinstalls and CLI migration, and cleanly uninstalls', async () => {
  fs.rmSync(env.fp, { recursive: true, force: true });
  const { preClaude, preGemini } = seedAgents();
  const fakeExe = path.join(env.root, process.platform === 'win32' ? 'FuckPilot.exe' : 'FuckPilot');
  fs.writeFileSync(fakeExe, '');

  await install({
    preferBundledNode: true,
    runtimeNodeSrc: process.execPath,
    installMode: 'desktop',
    desktopExecutable: fakeExe,
    autostart: false,
    start: false,
  });

  const p = fpPaths();
  const expectedScript = path.join(p.app, 'bin', 'fuckpilot.mjs').replace(/\\/g, '/');
  const expectedNode = p.nodeBin.replace(/\\/g, '/');

  const claude = JSON.parse(fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8'));
  const claudeCmd = claude.hooks.Stop[1].hooks[0].command.replace(/\\/g, '/');
  assert.ok(claudeCmd.includes(expectedNode), `expected Claude hook to use ${expectedNode}: ${claudeCmd}`);
  assert.ok(claudeCmd.includes(expectedScript), `expected Claude hook to use ${expectedScript}: ${claudeCmd}`);

  const codexFile = path.join(env.codex, 'hooks.json');
  const codex = JSON.parse(fs.readFileSync(codexFile, 'utf8'));
  const codexCmd = codex.hooks.Stop[0].hooks[0].command.replace(/\\/g, '/');
  assert.ok(codexCmd.includes(expectedNode), `expected Codex hook to use ${expectedNode}: ${codexCmd}`);
  assert.ok(codexCmd.includes(expectedScript), `expected Codex hook to use ${expectedScript}: ${codexCmd}`);

  const gemini = JSON.parse(fs.readFileSync(path.join(env.gemini, 'config', 'hooks.json'), 'utf8'));
  const geminiCmd = gemini.fuckpilot.Stop[0].command.replace(/\\/g, '/');
  assert.ok(geminiCmd.includes(expectedNode), `expected Antigravity hook to use ${expectedNode}: ${geminiCmd}`);
  assert.ok(geminiCmd.includes(expectedScript), `expected Antigravity hook to use ${expectedScript}: ${geminiCmd}`);

  const codexHash1 = sha256File(codexFile);
  await install({
    preferBundledNode: true,
    runtimeNodeSrc: process.execPath,
    installMode: 'desktop',
    desktopExecutable: fakeExe,
    autostart: false,
    start: false,
  });
  assert.equal(sha256File(codexFile), codexHash1);

  fs.rmSync(env.fp, { recursive: true, force: true });
  seedAgents();
  await install({ autostart: false, start: false });
  const cliCodexHash = sha256File(codexFile);
  assert.equal(loadConfig().installMode, 'cli');

  await install({
    preferBundledNode: true,
    runtimeNodeSrc: process.execPath,
    installMode: 'desktop',
    desktopExecutable: fakeExe,
    autostart: false,
    start: false,
  });
  assert.equal(sha256File(codexFile), cliCodexHash);
  const migratedCfg = loadConfig();
  assert.equal(migratedCfg.installMode, 'desktop');
  assert.equal(migratedCfg.installedRuntime, p.nodeBin);
  const migratedClaude = JSON.parse(fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8'));
  assert.ok(migratedClaude.hooks.Stop[1].hooks[0].command.replace(/\\/g, '/').includes(expectedNode));
  const migratedGemini = JSON.parse(fs.readFileSync(path.join(env.gemini, 'config', 'hooks.json'), 'utf8'));
  assert.ok(migratedGemini.fuckpilot.Stop[0].command.replace(/\\/g, '/').includes(expectedNode));

  saveConfig({ fireLevel: 3, persona: 'yin_yang' });
  saveApiKey('sk-testkeytestkeytestkey');
  fs.mkdirSync(p.data, { recursive: true });
  fs.writeFileSync(p.records, JSON.stringify({ id: 'r1', verdict: 'roast' }) + '\n');
  fs.writeFileSync(p.daemonInfo, JSON.stringify({ pid: 999999, port: 23999 }));

  await uninstall({ desktop: true, purge: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8')), preClaude);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(env.gemini, 'config', 'hooks.json'), 'utf8')), preGemini);
  assert.equal(fs.existsSync(codexFile), false);
  assert.equal(fs.existsSync(p.app), false);
  assert.equal(fs.existsSync(p.runtime), false);
  assert.equal(fs.existsSync(p.bin), false);
  assert.equal(fs.existsSync(p.daemonInfo), false);
  assert.ok(fs.existsSync(p.config));
  assert.ok(fs.existsSync(p.secrets));
  assert.ok(fs.existsSync(p.records));

  await uninstall({ desktop: true, purge: true });
  assert.equal(fs.existsSync(p.home), false);
});

test('pet controller: resolves/clamps bounds, syncs show/hide/clickThrough, debounces moved, and resets position', async () => {
  const fakeScreen = {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
  };
  const def = resolvePetBounds(null, fakeScreen);
  assert.deepEqual(def, { x: 1920 - 430 - 24, y: 1040 - 184 - 24, width: 430, height: 184 });

  const clamped = resolvePetBounds({ x: 9999, y: -200 }, fakeScreen);
  assert.deepEqual(clamped, { x: 1920 - 430, y: 0, width: 430, height: 184 });

  const events = {};
  const calls = { showInactive: 0, hide: 0, ignoreArgs: [], loadedUrl: '', alwaysOnTop: [] };
  let winPos = [def.x, def.y];
  let visible = false;
  class FakeBrowserWindow {
    constructor(opts) {
      this.opts = opts;
      winPos = [opts.x, opts.y];
      this.webContents = { on: () => {}, setWindowOpenHandler: () => {} };
    }
    setAlwaysOnTop(flag, level) { calls.alwaysOnTop.push([flag, level]); }
    setIgnoreMouseEvents(ignore, opts) { calls.ignoreArgs.push([ignore, opts]); }
    setPosition(x, y) { winPos = [x, y]; }
    getPosition() { return winPos; }
    showInactive() { visible = true; calls.showInactive++; }
    hide() { visible = false; calls.hide++; }
    isVisible() { return visible; }
    isDestroyed() { return false; }
    loadURL(u) { calls.loadedUrl = u; return Promise.resolve(); }
    on(ev, fn) { events[ev] = fn; }
    destroy() { visible = false; }
  }

  let cfg = { desktopPet: false, desktopPetClickThrough: true, desktopPetPosition: null };
  const ctrl = createPetController({
    BrowserWindow: FakeBrowserWindow,
    screen: fakeScreen,
    dashboardOrigin: 'http://127.0.0.1:2333',
    getConfig: () => cfg,
    saveConfig: (patch) => { cfg = { ...cfg, ...patch }; },
  });

  assert.equal(ctrl.getStatus().created, false);
  cfg.desktopPet = true;
  ctrl.sync();
  assert.equal(calls.showInactive, 1);
  assert.equal(calls.loadedUrl, 'http://127.0.0.1:2333/pet.html');
  assert.equal(calls.alwaysOnTop[0][0], true);
  assert.equal(calls.ignoreArgs.at(-1)[0], true);

  cfg.desktopPetClickThrough = false;
  ctrl.sync();
  assert.equal(calls.ignoreArgs.at(-1)[0], false);

  winPos = [300, 400];
  events.moved();
  await new Promise((r) => setTimeout(r, 460));
  assert.deepEqual(cfg.desktopPetPosition, { x: 300, y: 400 });

  ctrl.resetPosition();
  assert.equal(cfg.desktopPetPosition, null);
  assert.deepEqual(winPos, [def.x, def.y]);

  cfg.desktopPet = false;
  ctrl.sync();
  assert.equal(calls.hide, 1);
  ctrl.destroy();
});

test('tray: renders bilingual floating pet controls and fires pet callbacks', async () => {
  let template = [];
  class FakeTray {
    setImage() {}
    setToolTip() {}
    setContextMenu(m) { template = m; }
    on() {}
    destroy() {}
  }
  const FakeMenu = { buildFromTemplate: (t) => t };
  const FakeImage = { createFromPath: () => ({}) };

  let cfg = { enabled: true, fireLevel: 5, uiLanguage: 'zh', desktopPet: true, desktopPetClickThrough: false };
  const toggled = [];
  const ctrl = await createTray({
    coreDir: path.resolve('.'),
    Tray: FakeTray,
    Menu: FakeMenu,
    nativeImage: FakeImage,
    getConfig: () => cfg,
    getState: () => ({ hasKey: true, todayRoasts: 1, anger: { level: 0 } }),
    onTogglePet: (v) => toggled.push(['pet', v]),
    onTogglePetClickThrough: (v) => toggled.push(['ct', v]),
    onResetPetPosition: () => toggled.push(['reset']),
  });

  const petItem = template.find((i) => i.label === '桌面嘴替宠物');
  const ctItem = template.find((i) => i.label === '宠物鼠标穿透');
  const resetItem = template.find((i) => i.label === '重置宠物位置');
  assert.ok(petItem && petItem.checked === true);
  assert.ok(ctItem && ctItem.checked === false && ctItem.enabled === true);
  assert.ok(resetItem);

  petItem.click();
  ctItem.click();
  resetItem.click();
  assert.deepEqual(toggled, [['pet', false], ['ct', true], ['reset']]);

  cfg = { enabled: true, fireLevel: 5, uiLanguage: 'en', desktopPet: false, desktopPetClickThrough: true };
  ctrl.refresh();
  const enPet = template.find((i) => i.label === 'Desktop Floating Pet');
  const enCt = template.find((i) => i.label === 'Pet Click-Through');
  assert.ok(enPet && enPet.checked === false);
  assert.ok(enCt && enCt.enabled === false);
});

test('config & window bounds: sanitizes desktopWindowBounds and clamps off-screen bounds to display workArea', () => {
  assert.equal(sanitizeConfig({ desktopWindowBounds: null }).desktopWindowBounds, null);
  assert.equal(sanitizeConfig({ desktopWindowBounds: 'bad' }).desktopWindowBounds, null);
  assert.equal(sanitizeConfig({ desktopWindowBounds: { x: 'NaN', y: 10, width: 700, height: 800 } }).desktopWindowBounds, null);

  const clampedCfg = sanitizeConfig({ desktopWindowBounds: { x: 10.6, y: -40.2, width: 120, height: 9999 } });
  assert.deepEqual(clampedCfg.desktopWindowBounds, { x: 11, y: -40, width: 420, height: 1800 });

  const wideCfg = sanitizeConfig({ desktopWindowBounds: { x: 0, y: 0, width: 5000, height: 200 } });
  assert.deepEqual(wideCfg.desktopWindowBounds, { x: 0, y: 0, width: 2400, height: 600 });

  const fakeScreen = {
    getPrimaryDisplay: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
    getDisplayMatching: () => ({ workArea: { x: 0, y: 0, width: 1920, height: 1040 } }),
  };
  assert.deepEqual(resolveMainWindowBounds(null, fakeScreen), { width: 960, height: 812 });
  assert.deepEqual(
    resolveMainWindowBounds({ x: 3500, y: -300, width: 900, height: 900 }, fakeScreen),
    { x: 1920 - 900, y: 0, width: 900, height: 900 }
  );
  assert.deepEqual(
    resolveMainWindowBounds({ x: 100, y: 100, width: 2400, height: 1600 }, fakeScreen),
    { x: 0, y: 0, width: 1920, height: 1040 }
  );

  saveConfig({ desktopWindowBounds: { x: 120, y: 80, width: 820, height: 900 } });
  assert.deepEqual(loadConfig().desktopWindowBounds, { x: 120, y: 80, width: 820, height: 900 });
});

test('updater retries once on transient network errors, reports bytesPerSec, and cleans .part on stream abort', async () => {
  const validPayload = Buffer.alloc(64 * 1024, 'a');
  const validSha = sha256Bytes(validPayload);
  const assetName = 'FuckPilot-Setup-0.4.0-x64.exe';
  let feedAttempts = 0;
  let assetAttempts = 0;
  let dropMidStream = false;
  let serverPort = 0;

  const server = http.createServer((req, res) => {
    if (req.url === '/latest') {
      feedAttempts++;
      if (feedAttempts === 1) {
        req.socket.destroy();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        tag_name: 'v0.4.0',
        html_url: 'https://github.com/DomingoUnizar/FuckPilot/releases/tag/v0.4.0',
        body: 'Retry notes',
        assets: [
          {
            name: assetName,
            size: validPayload.length,
            browser_download_url: `http://127.0.0.1:${serverPort}/asset/${assetName}`,
          },
          {
            name: 'SHA256SUMS.txt',
            browser_download_url: `http://127.0.0.1:${serverPort}/SHA256SUMS.txt`,
          },
          {
            name: 'SHA256SUMS.txt.sig',
            browser_download_url: `http://127.0.0.1:${serverPort}/SHA256SUMS.txt.sig`,
          },
        ],
      }));
    }
    if (req.url === '/SHA256SUMS.txt') {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      return res.end(`${validSha}  ${assetName}\n`);
    }
    if (req.url === '/SHA256SUMS.txt.sig') return res.end(key.sign(`${validSha}  ${assetName}\n`));
    if (req.url === `/asset/${assetName}`) {
      assetAttempts++;
      if (!dropMidStream && assetAttempts === 1) {
        req.socket.destroy();
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(validPayload.length) });
      if (dropMidStream) {
        res.write(validPayload.subarray(0, 1024));
        setTimeout(() => res.destroy(), 20);
        return;
      }
      return res.end(validPayload);
    }
    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  serverPort = server.address().port;
  process.env.FUCKPILOT_UPDATE_FEED_URL = `http://127.0.0.1:${serverPort}/latest`;

  const dlDir = path.join(env.root, 'downloads-retry');
  const expectedPart = process.platform === 'win32'
    ? path.join(os.tmpdir(), `${assetName}.part`)
    : path.join(dlDir, `${assetName}.part`);
  let appliedDest = null;

  try {
    const info = await checkForUpdates({
      currentVersion: '0.3.0',
      publicKey: key.publicKey,
      platform: 'win32',
      arch: 'x64',
      isAppImage: false,
    });
    assert.equal(info.status, 'available');
    assert.equal(feedAttempts, 2);

    const progressEvents = [];
    const res = await downloadAndApplyUpdate({
      updateInfo: info,
      platform: 'win32',
      app: { getPath: () => dlDir },
      onProgress: (p) => progressEvents.push(p),
      spawnFn: () => ({ unref() {} }),
      onBeforeQuit: async () => {},
    });
    appliedDest = res.path;
    assert.equal(assetAttempts, 2);
    assert.ok(progressEvents.length >= 1);
    assert.ok(progressEvents.every((p) => Number.isFinite(p.bytesPerSec) && p.bytesPerSec >= 0));
    assert.equal(progressEvents.at(-1).percent, 100);

    dropMidStream = true;
    await assert.rejects(
      downloadAndApplyUpdate({
        updateInfo: info,
        platform: 'win32',
        app: { getPath: () => dlDir },
        spawnFn: () => ({ unref() {} }),
      })
    );
    assert.equal(fs.existsSync(expectedPart), false);
  } finally {
    if (appliedDest) fs.rmSync(appliedDest, { force: true });
    fs.rmSync(expectedPart, { force: true });
    delete process.env.FUCKPILOT_UPDATE_FEED_URL;
    await new Promise((resolve) => server.close(resolve));
  }
});

test.after(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  env.cleanup();
});
