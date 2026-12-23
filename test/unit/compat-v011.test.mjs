import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate } from './helpers.mjs';

const env = isolate('compat-v011');
const prevEnv = {
  APPDATA: process.env.APPDATA,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  FUCKPILOT_AUTOSTART_REG_VALUE: process.env.FUCKPILOT_AUTOSTART_REG_VALUE,
  FUCKPILOT_NO_HOTKEY: process.env.FUCKPILOT_NO_HOTKEY,
};

process.env.APPDATA = path.join(env.root, 'appdata');
process.env.XDG_CONFIG_HOME = path.join(env.root, 'xdg');
process.env.FUCKPILOT_AUTOSTART_REG_VALUE = 'FuckPilotCompatV011Test';
process.env.FUCKPILOT_NO_HOTKEY = '1';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(REPO_ROOT, 'bin', 'fuckpilot.mjs');

const { hookCommand, isValidNodeCommand, normalizeCommandPath } = await import('../../src/adapters/common.mjs');
const { migrateConfig, DEFAULT_CONFIG, loadConfig } = await import('../../src/config.mjs');
const { runDoctor } = await import('../../src/doctor.mjs');
const {
  formatDesktopExec,
  getAutostartState,
  registerGlobalShortcut,
  setAutostart,
  unregisterGlobalShortcuts,
} = await import('../../desktop/src/bootstrap.mjs');
const { computeNextTestVersion } = await import('../../desktop/test/e2e-win-installer.mjs');

test('computeNextTestVersion derives next test version across release and prerelease inputs', () => {
  assert.equal(computeNextTestVersion('0.1.1'), '0.1.2-test.1');
  assert.equal(computeNextTestVersion('1.0.0'), '1.0.1-test.1');
  assert.equal(computeNextTestVersion('0.1.0-alpha'), '0.1.1-test.1');
  assert.equal(computeNextTestVersion('v0.1.1'), '0.1.2-test.1');
});

test('hookCommand and isValidNodeCommand handle spaces, Unicode, quoted/unquoted node, mixed slashes, and safety checks', () => {
  const spaceDir = path.join(env.root, 'path with spaces 测试目录');
  fs.mkdirSync(spaceDir, { recursive: true });
  const binName = process.platform === 'win32' ? 'node.exe' : 'node';
  const copiedNode = path.join(spaceDir, binName);
  fs.copyFileSync(process.execPath, copiedNode);
  if (process.platform !== 'win32') fs.chmodSync(copiedNode, 0o755);

  const scriptPath = path.join(spaceDir, 'app dir', 'bin', 'fuckpilot.mjs');
  fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
  fs.writeFileSync(scriptPath, 'console.log("ok");\n');

  const psCmd = hookCommand('codex', {
    script: scriptPath,
    nodeOnPath: null,
    nodePath: copiedNode,
    shell: 'powershell',
  });
  assert.ok(psCmd.startsWith('& "'), psCmd);
  assert.ok(psCmd.includes('测试目录'), psCmd);
  assert.equal(isValidNodeCommand(psCmd, scriptPath), true);

  const cmdExeCmd = hookCommand('claude-code', {
    script: scriptPath,
    nodeOnPath: null,
    nodePath: copiedNode,
    shell: 'cmd',
  });
  assert.ok(cmdExeCmd.startsWith('"'), cmdExeCmd);
  assert.equal(isValidNodeCommand(cmdExeCmd, scriptPath), true);

  const posixCmd = hookCommand('claude-code', {
    script: '/home/测试 user/my app/bin/fuckpilot.mjs',
    nodeOnPath: null,
    nodePath: '/opt/my node/bin/node',
    shell: 'posix',
  });
  assert.equal(posixCmd, '"/opt/my node/bin/node" "/home/测试 user/my app/bin/fuckpilot.mjs" hook claude-code');

  // Quoted and unquoted `node`, arbitrary whitespace, mixed slashes, and case-insensitive Windows drive letters
  const fakeWhich = () => copiedNode;
  assert.equal(isValidNodeCommand(`node "${scriptPath}" hook claude-code`, scriptPath, { whichNode: fakeWhich }), true);
  assert.equal(isValidNodeCommand(`"node"   "${scriptPath}"   hook   codex`, scriptPath, { whichNode: fakeWhich }), true);
  assert.equal(isValidNodeCommand(`& "node" "${scriptPath}" hook codex`, scriptPath, { whichNode: fakeWhich }), true);

  if (process.platform === 'win32') {
    const mixedNode = copiedNode.replace(/\\/g, '/').replace(/^[A-Za-z]:/, (d) => d.toLowerCase());
    const mixedScript = scriptPath.replace(/\//g, '\\').replace(/^[A-Za-z]:/, (d) => d.toUpperCase());
    const noisyPs = `  &   "${mixedNode}"   "${mixedScript}"   hook   codex  `;
    assert.equal(isValidNodeCommand(noisyPs, scriptPath), true);
    assert.equal(
      normalizeCommandPath('c:\\Users\\测试\\App\\./bin\\..\\bin\\fuckpilot.mjs'),
      normalizeCommandPath('C:/Users/测试/App/bin/fuckpilot.mjs')
    );

    const wrapperCmd = path.join(spaceDir, 'node wrapper.cmd');
    fs.writeFileSync(wrapperCmd, `@echo off\r\n"${process.execPath}" %*\r\n`);
    assert.equal(isValidNodeCommand(`"${wrapperCmd}" "${scriptPath}" hook claude-code`, scriptPath), true);
  }

  // Safety checks: reject embedded quotes, unclosed quotes, and unquoted shell chaining
  assert.throws(() => hookCommand('claude-code', { script: '/bad/"quote/fuckpilot.mjs', nodeOnPath: null, nodePath: copiedNode }), /Unsafe characters/);
  assert.throws(() => hookCommand('claude-code', { script: '/bad\nline/fuckpilot.mjs', nodeOnPath: null, nodePath: copiedNode }), /Unsafe characters/);
  assert.equal(isValidNodeCommand(`"${copiedNode}" "${scriptPath}" hook claude-code && echo pwned`, scriptPath), false);
  assert.equal(isValidNodeCommand(`"${copiedNode}" "${scriptPath}" hook claude-code; ls`, scriptPath), false);
  assert.equal(isValidNodeCommand(`"${copiedNode}" "${scriptPath}`, scriptPath), false);
});

test('a Node that is slow to start on a busy computer does not make the hook command invalid', () => {
  const dir = fs.mkdtempSync(path.join(env.root, 'slow-'));
  const script = path.join(dir, 'fuckpilot.mjs');
  const node = path.join(dir, process.platform === 'win32' ? 'node.cmd' : 'node');
  const quick = path.join(dir, 'quick');
  fs.writeFileSync(script, '');
  // an outdated Node, so that its answer differs from the benefit of the doubt
  fs.writeFileSync(node, process.platform === 'win32'
    ? `@echo off\r\nif not exist "${quick}" ping -n 6 127.0.0.1 >nul\r\necho 18\r\n`
    : `#!/bin/sh\n[ -e "${quick}" ] || sleep 5\necho 18\n`, { mode: 0o755 });
  const check = () => isValidNodeCommand(`node "${script}" hook codex`, script, { whichNode: () => node });
  assert.equal(check(), true);
  fs.writeFileSync(quick, '');
  assert.equal(check(), false, 'the slow start is not remembered: the next answer counts');
});

test('bootstrap Linux desktop autostart quotes paths with spaces and guards Windows/macOS autostart and globalShortcut failures', async () => {
  const xdgDir = process.env.XDG_CONFIG_HOME;
  const appImagePath = '/tmp/My Apps/FuckPilot 0.1.1.AppImage';

  assert.equal(formatDesktopExec(appImagePath), '"/tmp/My Apps/FuckPilot 0.1.1.AppImage" --background');
  assert.equal(formatDesktopExec('/tmp/100% $app/`test`/App'), '"/tmp/100%% \\$app/\\`test\\`/App" --background');

  const enabled = await setAutostart(true, {
    platform: 'linux',
    desktopExecutable: appImagePath,
    coreDir: REPO_ROOT,
  });
  assert.equal(enabled, true);

  const desktopFile = path.join(xdgDir, 'autostart', 'fuckpilot.desktop');
  assert.ok(fs.existsSync(desktopFile));
  const content = fs.readFileSync(desktopFile, 'utf8');
  assert.match(content, /^Exec="\/tmp\/My Apps\/FuckPilot 0\.1\.1\.AppImage" --background$/m);
  assert.equal(getAutostartState({ platform: 'linux' }), true);

  const disabled = await setAutostart(false, {
    platform: 'linux',
    desktopExecutable: appImagePath,
    coreDir: REPO_ROOT,
  });
  assert.equal(disabled, false);
  assert.equal(fs.existsSync(desktopFile), false);

  // Windows & macOS autostart must not crash when login-item APIs deny permission or throw
  const prevOverride = process.env.FUCKPILOT_AUTOSTART_REG_VALUE;
  delete process.env.FUCKPILOT_AUTOSTART_REG_VALUE;
  try {
    const throwingApp = {
      setLoginItemSettings() { throw new Error('Permission denied'); },
      getLoginItemSettings() { throw new Error('Permission denied'); },
    };
    assert.equal(await setAutostart(true, { app: throwingApp, platform: 'win32', desktopExecutable: 'C:\\FuckPilot.exe', coreDir: REPO_ROOT }), false);
    assert.equal(await setAutostart(true, { app: throwingApp, platform: 'darwin', desktopExecutable: '/Applications/FuckPilot.app', coreDir: REPO_ROOT }), false);
  } finally {
    if (prevOverride !== undefined) process.env.FUCKPILOT_AUTOSTART_REG_VALUE = prevOverride;
  }

  // Headless and failing globalShortcut calls never crash
  assert.deepEqual(
    registerGlobalShortcut({ register: () => true }, 'CommandOrControl+Alt+Shift+F', () => {}, { env: { FUCKPILOT_NO_HOTKEY: '1' }, platform: 'win32' }),
    { ok: false, skipped: 'env' }
  );
  assert.deepEqual(
    registerGlobalShortcut({ register: () => true }, 'CommandOrControl+Alt+Shift+F', () => {}, { env: {}, platform: 'linux' }),
    { ok: false, skipped: 'headless' }
  );
  assert.deepEqual(
    registerGlobalShortcut({ register: () => { throw new Error('WM unavailable'); } }, 'CommandOrControl+Alt+Shift+F', () => {}, { env: { DISPLAY: ':0' }, platform: 'linux' }),
    { ok: false, error: 'WM unavailable' }
  );
  assert.equal(unregisterGlobalShortcuts({ unregisterAll: () => { throw new Error('WM unavailable'); } }), false);
});

test('migrateConfig preserves v0.1.0-alpha settings, initializes missing defaults, and sets configVersion: 2', () => {
  const legacy = {
    fireLevel: 3,
    persona: 'yin_yang',
    adapters: { codex: false },
    hotkey: { enabled: false },
    installedAt: 1700000000000,
    installedScript: 'C:/Users/demo/.fuckpilot/app/bin/fuckpilot.mjs',
    installedRuntime: 'C:/Users/demo/.fuckpilot/runtime/node.exe',
    installMode: 'desktop',
    desktopExecutable: 'C:/Program Files/FuckPilot/FuckPilot.exe',
    customLegacyNote: 'keep-me',
  };

  const migrated = migrateConfig(legacy);
  assert.equal(migrated.configVersion, 2);
  assert.equal(DEFAULT_CONFIG.configVersion, 2);
  assert.equal(migrated.fireLevel, 3);
  assert.equal(migrated.persona, 'yin_yang');
  assert.equal(migrated.adapters.codex, false);
  assert.equal(migrated.adapters['claude-code'], true);
  assert.equal(migrated.hotkey.enabled, false);
  assert.equal(migrated.hotkey.combo, DEFAULT_CONFIG.hotkey.combo);
  assert.equal(migrated.desktopPet, false);
  assert.equal(migrated.voiceEvolution, false);
  assert.equal(migrated.installedAt, 1700000000000);
  assert.equal(migrated.installedScript, legacy.installedScript);
  assert.equal(migrated.installedRuntime, legacy.installedRuntime);
  assert.equal(migrated.installMode, 'desktop');
  assert.equal(migrated.desktopExecutable, legacy.desktopExecutable);
  assert.equal(migrated.customLegacyNote, 'keep-me');

  // Corrupt values are sanitized safely without dropping keys
  const repaired = migrateConfig({ configVersion: 'bad', fireLevel: 99, customTag: 42 });
  assert.equal(repaired.configVersion, 2);
  assert.equal(repaired.fireLevel, 5);
  assert.equal(repaired.customTag, 42);
});

test('runDoctor and CLI doctor --json diagnose isolated environment, wired adapters, and errors', async () => {
  fs.rmSync(env.fp, { recursive: true, force: true });
  fs.mkdirSync(env.fp, { recursive: true });
  fs.writeFileSync(path.join(env.claude, 'settings.json'), JSON.stringify({ theme: 'dark' }));
  fs.mkdirSync(path.join(env.gemini, 'antigravity'), { recursive: true });
  fs.mkdirSync(path.join(env.gemini, 'config'), { recursive: true });
  fs.writeFileSync(path.join(env.gemini, 'config', 'hooks.json'), JSON.stringify({}));

  const installRes = spawnSync(
    process.execPath,
    [CLI, 'install', '--no-autostart', '--no-start', '--no-key-prompt'],
    { env: { ...process.env, ...env.env }, encoding: 'utf8' }
  );
  assert.equal(installRes.status, 0, installRes.stderr);

  const report = await runDoctor();
  assert.equal(report.ok, true, JSON.stringify(report.issues));
  assert.equal(report.version, JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version);
  assert.equal(report.nodeVersion, process.versions.node);
  assert.equal(report.configVersion, 2);
  assert.equal(report.keyPresent, false);
  assert.equal(report.daemon.running, false);
  assert.equal(typeof report.bundledRuntime.present, 'boolean');

  const claudeAdapter = report.adapters.find((a) => a.id === 'claude-code');
  const codexAdapter = report.adapters.find((a) => a.id === 'codex');
  const geminiAdapter = report.adapters.find((a) => a.id === 'antigravity');
  assert.equal(claudeAdapter?.installed, true);
  assert.equal(claudeAdapter?.valid, true);
  assert.equal(codexAdapter?.installed, true);
  assert.equal(codexAdapter?.valid, true);
  assert.equal(geminiAdapter?.installed, true);
  assert.equal(geminiAdapter?.valid, true);
  assert.equal(loadConfig().configVersion, 2);

  const cliOk = spawnSync(process.execPath, [CLI, 'doctor', '--json'], {
    env: { ...process.env, ...env.env },
    encoding: 'utf8',
  });
  assert.equal(cliOk.status, 0, cliOk.stderr);
  const parsedCli = JSON.parse(cliOk.stdout);
  assert.equal(parsedCli.ok, true);
  assert.equal(parsedCli.configVersion, 2);
  assert.equal(parsedCli.version, report.version);

  // Break Claude hook command and verify doctor catches it
  const claudeSettingsPath = path.join(env.claude, 'settings.json');
  const claudeDoc = JSON.parse(fs.readFileSync(claudeSettingsPath, 'utf8'));
  claudeDoc.hooks.Stop[0].hooks[0].command = '"C:/nonexistent/node.exe" "C:/nonexistent/fuckpilot.mjs" hook claude-code';
  fs.writeFileSync(claudeSettingsPath, JSON.stringify(claudeDoc));

  const brokenAdapterReport = await runDoctor();
  assert.equal(brokenAdapterReport.ok, false);
  assert.equal(brokenAdapterReport.adapters.find((a) => a.id === 'claude-code')?.valid, false);
  assert.ok(brokenAdapterReport.issues.some((i) => i.severity === 'error' && i.code === 'invalid_hook_command' && i.adapter === 'claude-code'));

  const cliFail = spawnSync(process.execPath, [CLI, 'doctor', '--json'], {
    env: { ...process.env, ...env.env },
    encoding: 'utf8',
  });
  assert.equal(cliFail.status, 1);
  assert.equal(JSON.parse(cliFail.stdout).ok, false);

  // Break config.json and verify doctor reports invalid_config
  fs.writeFileSync(path.join(env.fp, 'config.json'), '{not-valid-json');
  const brokenCfgReport = await runDoctor();
  assert.equal(brokenCfgReport.ok, false);
  assert.ok(brokenCfgReport.issues.some((i) => i.severity === 'error' && i.code === 'invalid_config'));
});

test.after(() => {
  for (const [k, v] of Object.entries(prevEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  env.cleanup();
});
