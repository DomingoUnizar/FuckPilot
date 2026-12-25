import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkForUpdates, downloadAndApplyUpdate } from '../src/updater.mjs';
import { bootstrapDesktop } from '../src/bootstrap.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DESKTOP_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(DESKTOP_DIR, '..');
const DESKTOP_PKG = JSON.parse(fs.readFileSync(path.join(DESKTOP_DIR, 'package.json'), 'utf8'));
const CURRENT_VERSION = DESKTOP_PKG.version;

export function computeNextTestVersion(currentVersion) {
  const clean = String(currentVersion || '').trim().replace(/^v/i, '');
  const m = /^(\d+)\.(\d+)\.(\d+)/.exec(clean);
  if (!m) throw new Error(`Invalid version: ${currentVersion}`);
  return `${Number(m[1])}.${Number(m[2])}.${Number(m[3]) + 1}-test.1`;
}

const NEXT_TEST_VERSION = computeNextTestVersion(CURRENT_VERSION);
const STAGE_CORE_SCRIPT = path.join(DESKTOP_DIR, 'scripts', 'stage-core.mjs');
const FETCH_RUNTIME_SCRIPT = path.join(DESKTOP_DIR, 'scripts', 'fetch-runtime.mjs');
const ELECTRON_BUILDER_CLI = path.join(DESKTOP_DIR, 'node_modules', 'electron-builder', 'cli.js');
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const UNINSTALL_ROOT = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall';
const AUTOSTART_VALUE = 'FuckPilotE2ETest';

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function snapshotHostFiles() {
  const home = os.homedir();
  const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
  const targets = [
    path.join(home, '.fuckpilot', 'config.json'),
    path.join(home, '.fuckpilot', 'secrets.json'),
    path.join(home, '.fuckpilot', 'daemon.json'),
    path.join(home, '.fuckpilot', 'prompts', '破甲提示词.md'),
    path.join(home, '.claude', 'settings.json'),
    path.join(home, '.codex', 'hooks.json'),
    path.join(home, '.gemini', 'config', 'hooks.json'),
    path.join(home, '.cursor', 'hooks.json'),
    path.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'FuckPilot.vbs'),
  ];
  return targets.map((filePath) => ({
    filePath,
    exists: fs.existsSync(filePath),
    sha256: fs.existsSync(filePath) ? sha256File(filePath) : null,
  }));
}

function assertHostFilesUnchanged(before) {
  for (const entry of before) {
    const existsNow = fs.existsSync(entry.filePath);
    assert.equal(existsNow, entry.exists, `Host file existence changed: ${entry.filePath}`);
    if (entry.exists) {
      assert.equal(sha256File(entry.filePath), entry.sha256, `Host file modified: ${entry.filePath}`);
    }
  }
}

function buildNoNodePath() {
  const sysRoot = process.env.SystemRoot || 'C:\\Windows';
  const filtered = [
    path.join(sysRoot, 'System32'),
    sysRoot,
    path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0'),
  ].join(';');
  const probe = spawnSync('where.exe', ['node'], {
    env: { ...process.env, PATH: filtered },
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.notEqual(probe.status, 0, 'where.exe node must fail under NO-NODE PATH');
  return filtered;
}

function findUninstallRegistryKey(installDir) {
  const res = spawnSync('reg.exe', ['query', UNINSTALL_ROOT, '/s'], {
    encoding: 'utf8',
    windowsHide: true,
  });
  if (res.status !== 0) return null;
  const normInstall = path.resolve(installDir).toLowerCase();
  let currentKey = null;
  for (const line of String(res.stdout || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed.startsWith('HKEY_CURRENT_USER\\')) {
      currentKey = trimmed;
    } else if (currentKey && (trimmed.toLowerCase().includes(normInstall) || /DisplayName\s+REG_SZ\s+FuckPilot$/i.test(trimmed))) {
      return currentKey;
    }
  }
  return null;
}

function queryRunValue(name) {
  const res = spawnSync('reg.exe', ['query', RUN_KEY, '/v', name], {
    encoding: 'utf8',
    windowsHide: true,
  });
  return res.status === 0 ? res.stdout : null;
}

function deleteRunValue(name) {
  try {
    execFileSync('reg.exe', ['delete', RUN_KEY, '/v', name, '/f'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  } catch {}
}

function runSyncChecked(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    encoding: 'utf8',
    windowsHide: true,
    ...opts,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
  }
  return res;
}

function runHook(shellKind, command, payload, env) {
  const input = JSON.stringify(payload);
  const res = shellKind === 'powershell'
    ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
        input,
        env,
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true,
      })
    : spawnSync(command, [], {
        shell: true,
        input,
        env,
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true,
      });
  if (res.error) throw res.error;
  assert.equal(res.status, 0, `Hook failed (${shellKind}): ${command}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
  return res.stdout;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pollUntil(fn, timeoutMs = 20000, intervalMs = 250) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fn()) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function pollUntilAsync(fn, timeoutMs = 20000, intervalMs = 300) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await fn()) return true;
    await sleep(intervalMs);
  }
  return false;
}

async function pingOk(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/ping`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

function listAppProcesses(installDir) {
  const escaped = installDir.replace(/'/g, "''");
  const script = `Get-CimInstance Win32_Process -Filter "Name='FuckPilot.exe'" | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.StartsWith('${escaped}', [System.StringComparison]::OrdinalIgnoreCase) } | ForEach-Object { "$($_.ProcessId)|$($_.CommandLine)" }`;
  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
  });
  if (res.status !== 0) return [];
  return String(res.stdout || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const idx = line.indexOf('|');
      return { pid: Number(line.slice(0, idx)), cmd: idx >= 0 ? line.slice(idx + 1) : '' };
    })
    .filter((p) => Number.isFinite(p.pid) && p.pid > 0);
}

function killProcesses(procs) {
  for (const p of procs || []) {
    try {
      spawnSync('taskkill.exe', ['/PID', String(p.pid), '/F', '/T'], { windowsHide: true, stdio: 'ignore', timeout: 10000 });
    } catch {}
  }
}

async function buildInstaller({ version, outDir }) {
  fs.mkdirSync(outDir, { recursive: true });
  const stageArgs = version === CURRENT_VERSION ? [STAGE_CORE_SCRIPT] : [STAGE_CORE_SCRIPT, '--version', version];
  runSyncChecked(process.execPath, stageArgs, { cwd: REPO_ROOT });
  const builderArgs = [
    ELECTRON_BUILDER_CLI,
    '--win',
    'nsis',
    '--x64',
    `-c.directories.output=${outDir}`,
  ];
  if (version !== CURRENT_VERSION) {
    builderArgs.push(`-c.extraMetadata.version=${version}`);
  }
  const builderEnv = { ...process.env, NO_UPDATE_NOTIFIER: '1' };
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      runSyncChecked(process.execPath, builderArgs, { cwd: DESKTOP_DIR, env: builderEnv });
      break;
    } catch (err) {
      if (attempt === 2) throw err;
      console.warn(`electron-builder attempt ${attempt} failed (${err.message.split('\n')[0]}); cleaning outDir and retrying...`);
      try { fs.rmSync(outDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch {}
      fs.mkdirSync(outDir, { recursive: true });
      await sleep(2500);
    }
  }
  const exe = fs.readdirSync(outDir).find((f) => /^FuckPilot-Setup-.*-x64\.exe$/i.test(f));
  assert.ok(exe, `Installer .exe missing in ${outDir}`);
  return path.join(outDir, exe);
}

async function main() {
  if (process.platform !== 'win32') {
    console.error('desktop/test/e2e-win-installer.mjs requires Windows');
    process.exit(1);
  }
  const hostBefore = snapshotHostFiles();
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-win-e2e-'));
  const distV1 = path.join(root, 'dist-v1');
  const distV2 = path.join(root, 'dist-v2');
  const installDir = path.join(root, 'install-dir');
  const fpDir = path.join(root, 'fp');
  const claudeDir = path.join(root, 'claude');
  const codexDir = path.join(root, 'codex');
  const geminiDir = path.join(root, 'gemini');
  const cursorDir = path.join(root, 'cursor');
  const appDataDir = path.join(root, 'appdata');
  const smokeFile = path.join(root, 'smoke.json');

  const noNodePath = buildNoNodePath();
  let downloadedUpdateExe = null;
  const savedProcessEnv = { ...process.env };

  for (const d of [fpDir, claudeDir, codexDir, path.join(geminiDir, 'antigravity'), path.join(geminiDir, 'config'), cursorDir, appDataDir]) {
    fs.mkdirSync(d, { recursive: true });
  }
  const preClaude = { theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'notify.sh' }] }] } };
  const preGemini = { mine: { Stop: [{ type: 'command', command: 'python x.py' }] } };
  fs.writeFileSync(path.join(claudeDir, 'settings.json'), JSON.stringify(preClaude));
  fs.writeFileSync(path.join(geminiDir, 'config', 'hooks.json'), JSON.stringify(preGemini));

  const cleanEnv = { ...process.env };
  delete cleanEnv.FUCKPILOT_NO_AUTOSTART;
  delete cleanEnv.DEEPSEEK_API_KEY;
  const e2eEnv = {
    ...cleanEnv,
    PATH: noNodePath,
    FUCKPILOT_HOME: fpDir,
    CLAUDE_CONFIG_DIR: claudeDir,
    CODEX_HOME: codexDir,
    FUCKPILOT_CODEX_PROGRAM: 'off',
    FUCKPILOT_ORCA_BIN: 'off',
    FUCKPILOT_GEMINI_DIR: geminiDir,
    FUCKPILOT_CURSOR_DIR: cursorDir,
    APPDATA: appDataDir,
    FUCKPILOT_PORT: '23955',
    FUCKPILOT_AUTOSTART_REG_VALUE: AUTOSTART_VALUE,
    FUCKPILOT_NO_REVIVE: '1',
    FUCKPILOT_NO_DESKTOP_REVIVE: '1',
    FUCKPILOT_NO_HOTKEY: '1',
    FUCKPILOT_ALLOW_MULTI_INSTANCE: '1',
  };

  try {
    if (!fs.existsSync(path.join(DESKTOP_DIR, 'stage', 'runtime', 'node.exe'))) {
      runSyncChecked(process.execPath, [FETCH_RUNTIME_SCRIPT, '--platform', 'win32', '--arch', 'x64'], { cwd: REPO_ROOT });
    }

    const prebuiltV1 = process.env.FUCKPILOT_E2E_V1_INSTALLER;
    const prebuiltV2 = process.env.FUCKPILOT_E2E_V2_INSTALLER;
    if (!prebuiltV1 || !prebuiltV2) {
      console.log(`Building v${CURRENT_VERSION} and v${NEXT_TEST_VERSION} NSIS installers...`);
    }
    const v1Installer = prebuiltV1 && fs.existsSync(prebuiltV1)
      ? path.resolve(prebuiltV1)
      : await buildInstaller({ version: CURRENT_VERSION, outDir: distV1 });
    const v2Installer = prebuiltV2 && fs.existsSync(prebuiltV2)
      ? path.resolve(prebuiltV2)
      : await buildInstaller({ version: NEXT_TEST_VERSION, outDir: distV2 });

    console.log(`Phase 1: Silent NSIS install v${CURRENT_VERSION}`);
    runSyncChecked(v1Installer, ['/S', `/D=${installDir}`], { env: e2eEnv });
    const appExe = path.join(installDir, 'FuckPilot.exe');
    const uninstallerExe = path.join(installDir, 'Uninstall FuckPilot.exe');
    assert.ok(fs.existsSync(appExe), 'FuckPilot.exe missing after install');
    assert.ok(fs.existsSync(uninstallerExe), 'Uninstall FuckPilot.exe missing after install');
    assert.ok(fs.existsSync(path.join(installDir, 'resources', 'runtime', 'node.exe')), 'Bundled node.exe missing');
    assert.ok(fs.existsSync(path.join(installDir, 'resources', 'core', 'bin', 'fuckpilot.mjs')), 'Bundled core missing');
    assert.ok(findUninstallRegistryKey(installDir), 'HKCU Uninstall registry entry missing');

    console.log('Phase 2: Real FuckPilot.exe --smoke-test + hook commands under NO-NODE PATH');
    runSyncChecked(appExe, ['--smoke-test'], { env: { ...e2eEnv, FUCKPILOT_SMOKE_REPORT: smokeFile } });
    await sleep(1500);
    const smoke1 = JSON.parse(fs.readFileSync(smokeFile, 'utf8'));
    assert.equal(smoke1.ok, true);
    assert.equal(smoke1.preloadOk, true);
    assert.equal(smoke1.pingOk, true);
    assert.equal(smoke1.petReady, true);
    assert.equal(smoke1.version, CURRENT_VERSION);
    assert.equal(smoke1.port, 23955);
    assert.equal(smoke1.autostartRegistered, true);
    assert.ok(queryRunValue(AUTOSTART_VALUE)?.includes('--background'), 'Autostart Run key missing');

    const deployedNode = path.join(fpDir, 'runtime', 'node.exe');
    assert.ok(fs.existsSync(deployedNode), 'Deployed fp/runtime/node.exe missing');
    const normNode = deployedNode.replace(/\\/g, '/');

    const claudeDoc = JSON.parse(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8'));
    const claudeCmd = claudeDoc.hooks.Stop[1].hooks[0].command;
    assert.ok(claudeCmd.replace(/\\/g, '/').includes(normNode));
    assert.equal(runHook('cmd', claudeCmd, { hook_event_name: 'Stop', session_id: 'e2e-c', last_assistant_message: 'ok' }, e2eEnv), '');

    const codexFile = path.join(codexDir, 'hooks.json');
    const codexDoc = JSON.parse(fs.readFileSync(codexFile, 'utf8'));
    const codexCmd = codexDoc.hooks.Stop[0].hooks[0].command;
    assert.ok(codexCmd.replace(/\\/g, '/').includes(normNode));
    assert.equal(runHook('powershell', codexCmd, { hook_event_name: 'Stop', session_id: 'e2e-x', last_assistant_message: 'ok' }, e2eEnv).trim(), '{}');

    const geminiDoc = JSON.parse(fs.readFileSync(path.join(geminiDir, 'config', 'hooks.json'), 'utf8'));
    const geminiCmd = geminiDoc.fuckpilot.Stop[0].command;
    assert.ok(geminiCmd.replace(/\\/g, '/').includes(normNode));
    assert.equal(runHook('cmd', geminiCmd, { hookEventName: 'Stop', conversationId: 'e2e-g', fullyIdle: true }, e2eEnv).trim(), '{}');

    console.log('Phase 3: Seed user config, secrets, roasts, and custom prompt');
    const cfgPath = path.join(fpDir, 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.fireLevel = 3;
    cfg.persona = 'yin_yang';
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    const secretsPath = path.join(fpDir, 'secrets.json');
    fs.writeFileSync(secretsPath, JSON.stringify({ deepseekApiKey: 'sk-testkeytestkeytestkey' }, null, 2));
    const roastsPath = path.join(fpDir, 'data', 'roasts.jsonl');
    fs.mkdirSync(path.dirname(roastsPath), { recursive: true });
    const roastsContent = JSON.stringify({ id: 'e2e-1', verdict: 'roast' }) + '\n';
    fs.writeFileSync(roastsPath, roastsContent);
    const promptPath = path.join(fpDir, 'prompts', '破甲提示词.md');
    fs.writeFileSync(promptPath, '# custom e2e prompt\n');
    const codexHashBeforeUpgrade = sha256File(codexFile);

    console.log('Phase 4: Real upgrade via local Mock GitHub Releases HTTP server');
    const v2Name = path.basename(v2Installer);
    const v2Sha = sha256File(v2Installer);
    let serveWrongSha = true;
    const sums = () => `${serveWrongSha ? '0'.repeat(64) : v2Sha}  ${v2Name}\n`;
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519'); // stands in for the release key
    let feedPort = 0;

    const server = http.createServer((req, res) => {
      if (req.url === '/latest') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          tag_name: `v${NEXT_TEST_VERSION}`,
          html_url: `https://github.com/DomingoUnizar/FuckPilot/releases/tag/v${NEXT_TEST_VERSION}`,
          body: 'Test upgrade',
          assets: [
            {
              name: v2Name,
              size: fs.statSync(v2Installer).size,
              browser_download_url: `http://127.0.0.1:${feedPort}/asset/${v2Name}`,
            },
            {
              name: 'SHA256SUMS.txt',
              browser_download_url: `http://127.0.0.1:${feedPort}/SHA256SUMS.txt`,
            },
            {
              name: 'SHA256SUMS.txt.sig',
              browser_download_url: `http://127.0.0.1:${feedPort}/SHA256SUMS.txt.sig`,
            },
          ],
        }));
      }
      if (req.url === '/SHA256SUMS.txt') {
        res.writeHead(200, { 'Content-Type': 'text/plain' });
        return res.end(sums());
      }
      if (req.url === '/SHA256SUMS.txt.sig') return res.end(crypto.sign(null, Buffer.from(sums()), privateKey));
      if (req.url === `/asset/${v2Name}`) {
        res.writeHead(200, {
          'Content-Type': 'application/octet-stream',
          'Content-Length': String(fs.statSync(v2Installer).size),
        });
        return fs.createReadStream(v2Installer).pipe(res);
      }
      res.writeHead(404);
      res.end();
    });

    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    feedPort = server.address().port;
    process.env.FUCKPILOT_UPDATE_FEED_URL = `http://127.0.0.1:${feedPort}/latest`;

    try {
      console.log('Phase 4a: verifying bad SHA-256 rejection');
      const badUpdate = await checkForUpdates({ currentVersion: CURRENT_VERSION, platform: 'win32', arch: 'x64', publicKey });
      assert.equal(badUpdate.status, 'available');
      await assert.rejects(
        downloadAndApplyUpdate({ updateInfo: badUpdate, installDir, platform: 'win32' }),
        /SHA-256 mismatch/
      );
      assert.equal(fs.existsSync(path.join(os.tmpdir(), `${v2Name}.part`)), false);

      // Real self-upgrade path: the v1 app is actually running, the updater launches the installer
      // with its production args (/S /RELAUNCH /D=...), the installer stops the running app,
      // installs v2 and relaunches it via customInstall (StdUtils ExecShellAsUser) with --updated.
      console.log(`Phase 4b: running v${CURRENT_VERSION} app + real self-upgrade to v${NEXT_TEST_VERSION} (/RELAUNCH)`);
      const runningV1 = spawn(appExe, [], { env: e2eEnv, stdio: 'ignore', windowsHide: true });
      const v1Ready = await pollUntilAsync(() => pingOk(23955), 30000, 300);
      assert.ok(v1Ready, 'v1 desktop app did not answer on its local port');
      const v1Pids = new Set(listAppProcesses(installDir).map((p) => p.pid));
      assert.ok(v1Pids.size > 0, 'v1 desktop app process not found before upgrade');

      serveWrongSha = false;
      const goodUpdate = await checkForUpdates({ currentVersion: CURRENT_VERSION, platform: 'win32', arch: 'x64', publicKey });
      assert.equal(goodUpdate.status, 'available');
      assert.equal(goodUpdate.sha256, v2Sha);

      const updateProgress = [];
      const applyRes = await downloadAndApplyUpdate({
        updateInfo: goodUpdate,
        installDir,
        platform: 'win32',
        env: e2eEnv,
        onProgress: (p) => updateProgress.push(p),
      });
      downloadedUpdateExe = applyRes.path;
      assert.equal(applyRes.applied, 'installer_launched');
      assert.equal(updateProgress.at(-1)?.stage, 'installing', 'installer hand-off stage must be reported');

      const corePkgPath = path.join(installDir, 'resources', 'core', 'package.json');
      const installedV2 = await pollUntilAsync(() => {
        try {
          return JSON.parse(fs.readFileSync(corePkgPath, 'utf8')).version === NEXT_TEST_VERSION;
        } catch {
          return false;
        }
      }, 120000, 500);
      assert.ok(installedV2, 'upgrade installer did not install the new version');

      let relaunched = [];
      const relaunchSeen = await pollUntilAsync(() => {
        relaunched = listAppProcesses(installDir);
        return relaunched.some((p) => /--updated\b/.test(p.cmd)) && !relaunched.some((p) => v1Pids.has(p.pid));
      }, 45000, 1000);
      if (!relaunchSeen) {
        assert.fail(`app was not relaunched with --updated after upgrade; processes=${JSON.stringify(relaunched)}`);
      }
      const relaunchReady = await pollUntilAsync(() => pingOk(23955), 30000, 300);
      assert.ok(relaunchReady, 'relaunched app did not start its local server');
      console.log('Phase 4c: real /RELAUNCH upgrade relaunched the app with --updated');
      killProcesses(listAppProcesses(installDir));
      try { runningV1.kill(); } catch {}
      await pollUntilAsync(async () => (await pingOk(23955)) === false, 15000, 300);

      console.log('Phase 4d: post-upgrade smoke test & data preservation');
      fs.rmSync(smokeFile, { force: true });
      runSyncChecked(appExe, ['--smoke-test'], { env: { ...e2eEnv, FUCKPILOT_SMOKE_REPORT: smokeFile } });
      await sleep(1500);
      const smoke2 = JSON.parse(fs.readFileSync(smokeFile, 'utf8'));
      assert.equal(smoke2.ok, true);
      assert.equal(smoke2.petReady, true);
      assert.equal(smoke2.version, NEXT_TEST_VERSION);
      const upgradedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      assert.equal(upgradedCfg.fireLevel, 3);
      assert.equal(upgradedCfg.persona, 'yin_yang');
      assert.equal(JSON.parse(fs.readFileSync(secretsPath, 'utf8')).deepseekApiKey, 'sk-testkeytestkeytestkey');
      assert.equal(fs.readFileSync(roastsPath, 'utf8'), roastsContent);
      assert.equal(sha256File(codexFile), codexHashBeforeUpgrade, 'Codex hooks.json must stay byte-identical across upgrade');
      const backups = fs.readdirSync(path.join(fpDir, 'prompts')).filter((f) => f.endsWith('.bak.md'));
      assert.ok(backups.length >= 1, 'Custom prompt backup missing after upgrade');
    } finally {
      delete process.env.FUCKPILOT_UPDATE_FEED_URL;
      await new Promise((resolve) => server.close(resolve));
    }

    console.log('Phase 5: Real standard NSIS uninstall (keep data)');
    runSyncChecked(uninstallerExe, ['/S'], { env: e2eEnv });
    const uninstalledOk = await pollUntil(() => !fs.existsSync(installDir) && !findUninstallRegistryKey(installDir), 120000);
    if (!uninstalledOk) {
      const remInstall = fs.existsSync(installDir) ? fs.readdirSync(installDir).slice(0, 20) : null;
      const remFp = fs.existsSync(fpDir) ? fs.readdirSync(fpDir).slice(0, 20) : null;
      const remReg = findUninstallRegistryKey(installDir);
      const remFpApp = fs.existsSync(path.join(fpDir, 'app'));
      assert.fail(`installDir or Uninstall registry remained after standard NSIS uninstall: installDir=${JSON.stringify(remInstall)}, fpDir=${JSON.stringify(remFp)}, fpApp=${remFpApp}, reg=${remReg}`);
    }
    assert.equal(queryRunValue(AUTOSTART_VALUE), null, 'Autostart Run key remained after uninstall');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8')), preClaude);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(geminiDir, 'config', 'hooks.json'), 'utf8')), preGemini);
    assert.equal(fs.existsSync(codexFile), false);
    assert.equal(fs.existsSync(path.join(fpDir, 'app')), false);
    assert.equal(fs.existsSync(path.join(fpDir, 'runtime')), false);
    assert.equal(fs.existsSync(path.join(fpDir, 'bin')), false);
    assert.ok(fs.existsSync(cfgPath), 'config.json must be preserved on standard uninstall');
    assert.ok(fs.existsSync(secretsPath), 'secrets.json must be preserved on standard uninstall');
    assert.ok(fs.existsSync(roastsPath), 'roasts.jsonl must be preserved on standard uninstall');

    console.log('Phase 6: Real purge NSIS uninstall');
    runSyncChecked(v2Installer, ['/S', `/D=${installDir}`], { env: e2eEnv });
    runSyncChecked(appExe, ['--smoke-test'], { env: { ...e2eEnv, FUCKPILOT_SMOKE_REPORT: smokeFile } });
    await sleep(1500);
    runSyncChecked(uninstallerExe, ['/S', '/PURGE'], { env: e2eEnv });
    const purgedOk = await pollUntil(() => !fs.existsSync(installDir) && !fs.existsSync(fpDir) && !findUninstallRegistryKey(installDir), 120000);
    if (!purgedOk) {
      const remInstall = fs.existsSync(installDir) ? fs.readdirSync(installDir).slice(0, 20) : null;
      const remFp = fs.existsSync(fpDir) ? fs.readdirSync(fpDir).slice(0, 20) : null;
      const remReg = findUninstallRegistryKey(installDir);
      assert.fail(`installDir or FUCKPILOT_HOME remained after /PURGE uninstall: installDir=${JSON.stringify(remInstall)}, fpDir=${JSON.stringify(remFp)}, reg=${remReg}`);
    }

    console.log('Phase 7: CLI compatibility & CLI -> Desktop migration');
    const p7Root = path.join(root, 'phase7');
    const p7Fp = path.join(p7Root, 'fp');
    const p7Claude = path.join(p7Root, 'claude');
    const p7Codex = path.join(p7Root, 'codex');
    const p7Gemini = path.join(p7Root, 'gemini');
    const p7Cursor = path.join(p7Root, 'cursor');
    const p7AppData = path.join(p7Root, 'appdata');
    for (const d of [p7Fp, p7Claude, p7Codex, path.join(p7Gemini, 'antigravity'), path.join(p7Gemini, 'config'), p7Cursor, p7AppData]) {
      fs.mkdirSync(d, { recursive: true });
    }
    const p7Vbs = path.join(p7AppData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'FuckPilot.vbs');
    fs.mkdirSync(path.dirname(p7Vbs), { recursive: true });
    fs.writeFileSync(p7Vbs, "' fake cli vbs\n");

    const p7Env = {
      ...cleanEnv,
      FUCKPILOT_HOME: p7Fp,
      CLAUDE_CONFIG_DIR: p7Claude,
      CODEX_HOME: p7Codex,
      FUCKPILOT_CODEX_PROGRAM: 'off',
      FUCKPILOT_ORCA_BIN: 'off',
      FUCKPILOT_GEMINI_DIR: p7Gemini,
      FUCKPILOT_CURSOR_DIR: p7Cursor,
      APPDATA: p7AppData,
      FUCKPILOT_PORT: '23956',
      FUCKPILOT_AUTOSTART_REG_VALUE: AUTOSTART_VALUE,
      FUCKPILOT_NO_REVIVE: '1',
      FUCKPILOT_NO_DESKTOP_REVIVE: '1',
      FUCKPILOT_NO_HOTKEY: '1',
    };

    runSyncChecked(process.execPath, [path.join(REPO_ROOT, 'bin', 'fuckpilot.mjs'), 'install', '--no-autostart', '--no-start', '--no-key-prompt'], {
      cwd: REPO_ROOT,
      env: p7Env,
    });
    const p7CfgPath = path.join(p7Fp, 'config.json');
    const p7Cfg = JSON.parse(fs.readFileSync(p7CfgPath, 'utf8'));
    p7Cfg.fireLevel = 2;
    fs.writeFileSync(p7CfgPath, JSON.stringify(p7Cfg, null, 2));
    const p7SecretsPath = path.join(p7Fp, 'secrets.json');
    fs.writeFileSync(p7SecretsPath, JSON.stringify({ deepseekApiKey: 'sk-testkeytestkeytestkey' }, null, 2));
    const p7CodexFile = path.join(p7Codex, 'hooks.json');
    const p7CodexHash = sha256File(p7CodexFile);

    Object.assign(process.env, p7Env);
    delete process.env.FUCKPILOT_NO_AUTOSTART;
    const fakeDesktopExe = path.join(p7Root, 'FuckPilot.exe');
    fs.writeFileSync(fakeDesktopExe, '');
    await bootstrapDesktop({
      coreDir: REPO_ROOT,
      bundledNode: path.join(DESKTOP_DIR, 'stage', 'runtime', 'node.exe'),
      desktopExecutable: fakeDesktopExe,
    });

    assert.equal(sha256File(p7CodexFile), p7CodexHash, 'Codex hooks.json changed during CLI -> Desktop migration');
    const p7MigratedCfg = JSON.parse(fs.readFileSync(p7CfgPath, 'utf8'));
    assert.equal(p7MigratedCfg.fireLevel, 2);
    assert.equal(p7MigratedCfg.installMode, 'desktop');
    assert.equal(JSON.parse(fs.readFileSync(p7SecretsPath, 'utf8')).deepseekApiKey, 'sk-testkeytestkeytestkey');
    assert.equal(fs.existsSync(p7Vbs), false, 'Startup FuckPilot.vbs must be removed after desktop migration');
    assert.ok(queryRunValue(AUTOSTART_VALUE)?.includes('--background'), 'Desktop autostart key missing after migration');

    const shimCmd = path.join(p7Fp, 'bin', 'fuckpilot.cmd');
    const statusRes = runSyncChecked('cmd.exe', ['/d', '/c', shimCmd, 'status'], { env: p7Env });
    assert.match(statusRes.stdout, /Claude Code/);

    console.log('ALL 7 WINDOWS INSTALLER E2E PHASES PASSED');
  } catch (err) {
    console.error('Windows installer E2E failed:', err);
    throw err;
  } finally {
    for (const k of Object.keys(process.env)) {
      if (!(k in savedProcessEnv)) delete process.env[k];
    }
    Object.assign(process.env, savedProcessEnv);

    if (fs.existsSync(installDir)) {
      killProcesses(listAppProcesses(installDir));
    }
    if (fs.existsSync(path.join(installDir, 'Uninstall FuckPilot.exe'))) {
      try {
        spawnSync(path.join(installDir, 'Uninstall FuckPilot.exe'), ['/S', '/PURGE'], { env: e2eEnv, windowsHide: true });
        await pollUntil(() => !fs.existsSync(installDir), 20000);
      } catch {}
    }
    deleteRunValue(AUTOSTART_VALUE);
    if (downloadedUpdateExe) {
      try {
        fs.rmSync(downloadedUpdateExe, { force: true, maxRetries: 10, retryDelay: 300 });
      } catch {}
    }
    try {
      runSyncChecked(process.execPath, [STAGE_CORE_SCRIPT], { cwd: REPO_ROOT });
    } catch {}
    try {
      fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
    } catch (rmErr) {
      console.error('Cleanup warning:', rmErr.message);
    }
    assertHostFilesUnchanged(hostBefore);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // Installing the test build removes the FuckPilot that is already on the machine, wherever it is installed.
  assert.ok(process.env.CI, 'this test installs and removes FuckPilot on the machine; it only runs in CI');
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
