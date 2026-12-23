import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

function parseArgs(argv) {
  const out = {
    appExec: '',
    expectedVersion: '',
    mode: '',
    upgradeExec: '',
    upgradeVersion: '',
    noSandbox: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--app-exec' && argv[i + 1]) out.appExec = argv[++i];
    else if (a.startsWith('--app-exec=')) out.appExec = a.slice('--app-exec='.length);
    else if (a === '--expected-version' && argv[i + 1]) out.expectedVersion = argv[++i];
    else if (a.startsWith('--expected-version=')) out.expectedVersion = a.slice('--expected-version='.length);
    else if (a === '--mode' && argv[i + 1]) out.mode = argv[++i];
    else if (a.startsWith('--mode=')) out.mode = a.slice('--mode='.length);
    else if (a === '--upgrade-exec' && argv[i + 1]) out.upgradeExec = argv[++i];
    else if (a.startsWith('--upgrade-exec=')) out.upgradeExec = a.slice('--upgrade-exec='.length);
    else if (a === '--upgrade-version' && argv[i + 1]) out.upgradeVersion = argv[++i];
    else if (a.startsWith('--upgrade-version=')) out.upgradeVersion = a.slice('--upgrade-version='.length);
    else if (a === '--no-sandbox') out.noSandbox = true;
  }
  if (!out.appExec || !out.expectedVersion) {
    throw new Error('Usage: node desktop/test/ci-smoke.mjs --app-exec <path> --expected-version <ver> [--mode <mode>] [--upgrade-exec <path>] [--upgrade-version <ver>] [--no-sandbox]');
  }
  if (out.upgradeExec && !out.upgradeVersion) {
    throw new Error('--upgrade-version is required when --upgrade-exec is provided');
  }
  return out;
}

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function buildNoNodePath(tempRoot) {
  if (process.platform === 'win32') {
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
    assert.notEqual(probe.status, 0, `Expected where.exe node to fail under filtered PATH: ${filtered}`);
    return filtered;
  }

  const binDir = path.join(tempRoot, 'no-node-bin');
  fs.mkdirSync(binDir, { recursive: true });
  const skip = new Set(['node', 'nodejs', 'npm', 'npx', 'corepack', 'git']);
  for (const dir of ['/bin', '/usr/bin', '/sbin', '/usr/sbin']) {
    if (!fs.existsSync(dir)) continue;
    for (const entry of fs.readdirSync(dir)) {
      if (skip.has(entry)) continue;
      const dest = path.join(binDir, entry);
      if (fs.existsSync(dest)) continue;
      try {
        fs.symlinkSync(path.join(dir, entry), dest);
      } catch {}
    }
  }
  const probe = spawnSync('sh', ['-c', 'command -v node'], {
    env: { ...process.env, PATH: binDir },
    encoding: 'utf8',
  });
  assert.notEqual(probe.status, 0, `Expected command -v node to fail under filtered PATH: ${binDir}`);
  return binDir;
}

function runApp(execPath, extraArgs, env) {
  const res = spawnSync(execPath, extraArgs, {
    env,
    encoding: 'utf8',
    timeout: 60000,
    windowsHide: true,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`${execPath} ${extraArgs.join(' ')} exited ${res.status}\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
  }
  return res;
}

function runHookCommand(shellKind, command, payload, env) {
  const input = JSON.stringify(payload);
  let res;
  if (process.platform === 'win32') {
    if (shellKind === 'powershell') {
      res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
        input,
        env,
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true,
      });
    } else {
      res = spawnSync(command, [], {
        shell: true,
        input,
        env,
        encoding: 'utf8',
        timeout: 15000,
        windowsHide: true,
      });
    }
  } else {
    res = spawnSync('sh', ['-c', command], {
      input,
      env,
      encoding: 'utf8',
      timeout: 15000,
    });
  }
  if (res.error) throw res.error;
  assert.equal(res.status, 0, `Hook command failed (${shellKind}): ${command}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
  return res.stdout;
}

function runSmokePass(execPath, opts, baseEnv, smokeFile) {
  fs.rmSync(smokeFile, { force: true });
  const args = ['--smoke-test', ...(opts.noSandbox ? ['--no-sandbox'] : [])];
  runApp(execPath, args, { ...baseEnv, FUCKPILOT_SMOKE_REPORT: smokeFile });
  assert.ok(fs.existsSync(smokeFile), `Smoke report missing: ${smokeFile}`);
  return JSON.parse(fs.readFileSync(smokeFile, 'utf8'));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-ci-smoke-'));
  const fpDir = path.join(root, 'fp');
  const claudeDir = path.join(root, 'claude');
  const codexDir = path.join(root, 'codex');
  const geminiDir = path.join(root, 'gemini');
  const cursorDir = path.join(root, 'cursor');
  const appDataDir = path.join(root, 'appdata');
  const xdgDir = path.join(root, 'xdg');
  const smokeFile = path.join(root, 'smoke.json');
  const autostartRegValue = 'FuckPilotCISmoke';

  for (const d of [fpDir, claudeDir, codexDir, cursorDir, path.join(geminiDir, 'antigravity'), path.join(geminiDir, 'config'), appDataDir, xdgDir]) {
    fs.mkdirSync(d, { recursive: true });
  }

  const preClaude = { theme: 'dark' };
  const preGemini = { mine: { Stop: [{ type: 'command', command: 'python x.py' }] } };
  fs.writeFileSync(path.join(claudeDir, 'settings.json'), JSON.stringify(preClaude));
  fs.writeFileSync(path.join(geminiDir, 'config', 'hooks.json'), JSON.stringify(preGemini));

  try {
    const noNodePath = buildNoNodePath(root);
    console.log(`ci-smoke mode=${opts.mode || process.platform} filtered PATH=${noNodePath}`);

    const cleanEnv = { ...process.env };
    delete cleanEnv.FUCKPILOT_NO_AUTOSTART;
    delete cleanEnv.DEEPSEEK_API_KEY;

    const smokeEnv = {
      ...cleanEnv,
      PATH: noNodePath,
      FUCKPILOT_HOME: fpDir,
      CLAUDE_CONFIG_DIR: claudeDir,
      CODEX_HOME: codexDir,
      FUCKPILOT_CODEX_PROGRAM: fileURLToPath(new URL('../../test/fake-codex.mjs', import.meta.url)),
      FUCKPILOT_ORCA_BIN: 'off',
      FUCKPILOT_GEMINI_DIR: geminiDir,
      FUCKPILOT_CURSOR_DIR: cursorDir,
      APPDATA: appDataDir,
      XDG_CONFIG_HOME: xdgDir,
      FUCKPILOT_PORT: '23945',
      FUCKPILOT_AUTOSTART_REG_VALUE: autostartRegValue,
      FUCKPILOT_NO_REVIVE: '1',
      FUCKPILOT_NO_DESKTOP_REVIVE: '1',
      FUCKPILOT_NO_HOTKEY: '1',
      FUCKPILOT_ALLOW_MULTI_INSTANCE: '1',
    };

    const report1 = runSmokePass(opts.appExec, opts, smokeEnv, smokeFile);
    assert.equal(report1.ok, true, `smoke.json ok=false: ${JSON.stringify(report1)}`);
    assert.equal(report1.preloadOk, true);
    assert.equal(report1.pingOk, true);
    assert.equal(report1.version, opts.expectedVersion);
    assert.equal(report1.port, 23945);
    if (process.platform === 'win32' || process.platform === 'linux') {
      assert.equal(report1.autostartRegistered, true, 'autostart should be registered on first desktop launch');
    }

    const nodeBin = path.join(fpDir, 'runtime', process.platform === 'win32' ? 'node.exe' : 'node');
    const deployedScript = path.join(fpDir, 'app', 'bin', 'fuckpilot.mjs');
    const promptFile = path.join(fpDir, 'prompts', '破甲提示词.md');
    assert.ok(fs.existsSync(nodeBin), `Missing deployed node runtime: ${nodeBin}`);
    assert.ok(fs.existsSync(deployedScript), `Missing deployed script: ${deployedScript}`);
    assert.ok(fs.existsSync(promptFile), `Missing deployed prompt: ${promptFile}`);

    const normNode = nodeBin.replace(/\\/g, '/');
    const claudeDoc = JSON.parse(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8'));
    assert.equal(claudeDoc.theme, 'dark');
    const claudeStopCmd = claudeDoc.hooks.Stop[0].hooks[0].command;
    assert.ok(claudeStopCmd.replace(/\\/g, '/').includes(normNode), `Claude hook missing bundled node: ${claudeStopCmd}`);

    const codexFile = path.join(codexDir, 'hooks.json');
    const codexDoc = JSON.parse(fs.readFileSync(codexFile, 'utf8'));
    const codexStopCmd = codexDoc.hooks.Stop[0].hooks[0].command;
    assert.ok(codexStopCmd.replace(/\\/g, '/').includes(normNode), `Codex hook missing bundled node: ${codexStopCmd}`);
    // opening the app is enough: it has Codex allow the three hooks, and an uninstall takes that back
    const codexApprovals = () => fs.readFileSync(path.join(codexDir, 'config.toml'), 'utf8').match(/^trusted_hash/gm)?.length || 0;
    assert.equal(report1.codex, 'approved');
    assert.equal(codexApprovals(), 3);

    const geminiDoc = JSON.parse(fs.readFileSync(path.join(geminiDir, 'config', 'hooks.json'), 'utf8'));
    assert.deepEqual(geminiDoc.mine, preGemini.mine);
    const geminiStopCmd = geminiDoc.fuckpilot.Stop[0].command;
    assert.ok(geminiStopCmd.replace(/\\/g, '/').includes(normNode), `Antigravity hook missing bundled node: ${geminiStopCmd}`);

    const claudeOut = runHookCommand('cmd', claudeStopCmd, { hook_event_name: 'Stop', session_id: 'ci-claude', last_assistant_message: 'ok' }, smokeEnv);
    assert.equal(claudeOut, '');

    const codexOut = runHookCommand('powershell', codexStopCmd, { hook_event_name: 'Stop', session_id: 'ci-codex', last_assistant_message: 'ok' }, smokeEnv);
    assert.equal(codexOut.trim(), '{}');

    const geminiOut = runHookCommand('cmd', geminiStopCmd, { hookEventName: 'Stop', conversationId: 'ci-antigravity', fullyIdle: true }, smokeEnv);
    assert.equal(geminiOut.trim(), '{}');

    const cfgPath = path.join(fpDir, 'config.json');
    const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
    cfg.fireLevel = 3;
    cfg.persona = 'yin_yang';
    fs.writeFileSync(cfgPath, JSON.stringify(cfg, null, 2));
    const secretsPath = path.join(fpDir, 'secrets.json');
    fs.writeFileSync(secretsPath, JSON.stringify({ deepseekApiKey: 'sk-testkeytestkeytestkey' }, null, 2));
    const dataDir = path.join(fpDir, 'data');
    fs.mkdirSync(dataDir, { recursive: true });
    const roastsPath = path.join(dataDir, 'roasts.jsonl');
    const roastSample = JSON.stringify({ id: 'ci-r1', verdict: 'roast', summary: 'smoke' }) + '\n';
    fs.writeFileSync(roastsPath, roastSample);
    fs.writeFileSync(promptFile, '# custom ci prompt\n');

    const codexHashBeforeUpgrade = sha256File(codexFile);
    let activeExec = opts.appExec;

    if (opts.upgradeExec) {
      const report2 = runSmokePass(opts.upgradeExec, opts, smokeEnv, smokeFile);
      assert.equal(report2.ok, true);
      assert.equal(report2.version, opts.upgradeVersion);
      const upgradedCfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      assert.equal(upgradedCfg.fireLevel, 3);
      assert.equal(upgradedCfg.persona, 'yin_yang');
      assert.equal(JSON.parse(fs.readFileSync(secretsPath, 'utf8')).deepseekApiKey, 'sk-testkeytestkeytestkey');
      assert.equal(fs.readFileSync(roastsPath, 'utf8'), roastSample);
      assert.equal(sha256File(codexFile), codexHashBeforeUpgrade, 'Codex hooks.json must stay byte-identical across upgrade');
      assert.equal(report2.codex, 'approved');
      const backups = fs.readdirSync(path.join(fpDir, 'prompts')).filter((f) => f.endsWith('.bak.md'));
      assert.ok(backups.length >= 1, 'Expected customized prompt backup during upgrade');
      activeExec = opts.upgradeExec;
    }

    runApp(activeExec, ['--uninstall-cleanup', ...(opts.noSandbox ? ['--no-sandbox'] : [])], smokeEnv);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(claudeDir, 'settings.json'), 'utf8')), preClaude);
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(geminiDir, 'config', 'hooks.json'), 'utf8')), preGemini);
    assert.equal(fs.existsSync(codexFile), false);
    assert.equal(fs.existsSync(path.join(codexDir, 'config.toml')), false, 'Codex config held only our entries');
    assert.equal(fs.existsSync(path.join(fpDir, 'app')), false);
    assert.equal(fs.existsSync(path.join(fpDir, 'runtime')), false);
    assert.equal(fs.existsSync(path.join(fpDir, 'bin')), false);
    assert.ok(fs.existsSync(cfgPath), 'config.json must be kept on non-purge uninstall');
    assert.ok(fs.existsSync(secretsPath), 'secrets.json must be kept on non-purge uninstall');
    assert.ok(fs.existsSync(roastsPath), 'roasts.jsonl must be kept on non-purge uninstall');

    const reportReinstall = runSmokePass(activeExec, opts, smokeEnv, smokeFile);
    assert.equal(reportReinstall.ok, true);

    runApp(activeExec, ['--uninstall-cleanup', '--purge', ...(opts.noSandbox ? ['--no-sandbox'] : [])], smokeEnv);
    assert.equal(fs.existsSync(fpDir), false, 'FUCKPILOT_HOME must be deleted completely on --purge');

    console.log(`ci-smoke PASSED (${opts.mode || process.platform}, v${opts.upgradeVersion || opts.expectedVersion})`);
  } finally {
    if (process.platform === 'win32') {
      try {
        execFileSync('reg.exe', ['delete', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', '/v', autostartRegValue, '/f'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } catch {}
    }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
