import fs from 'node:fs';
import path from 'node:path';
import { fpPaths, PACKAGE_ROOT } from './paths.mjs';
import { readJSON } from './util.mjs';
import { DEFAULT_CONFIG, migrateConfig, getApiKey } from './config.mjs';
import { daemonInfo, ping } from './installer.mjs';
import { HOOK_ADAPTERS, WEB_ADAPTERS } from './adapters/index.mjs';
import { defaultScriptPath, isOurCommand, isValidNodeCommand, readConfigJSON } from './adapters/common.mjs';
import { verifyKey } from './deepseek.mjs';
import { detectSystemTts } from './tts.mjs';
import { listInstalledPersonas } from './workshop.mjs';
import { scrub } from './privacy.mjs';
import { redactForSocial } from './share.mjs';

function readPackageVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));
    return pkg.version || '0.0.0';
  } catch {
    return '0.0.0';
  }
}

function extractAdapterCommands(adapter) {
  const cmds = [];
  if (adapter.id === 'antigravity') {
    for (const file of adapter.configPaths()) {
      if (!fs.existsSync(file)) continue;
      const doc = readConfigJSON(file);
      for (const entry of Object.values(doc)) {
        if (!entry || typeof entry !== 'object' || !Array.isArray(entry.Stop)) continue;
        for (const item of entry.Stop) {
          if (isOurCommand(item?.command)) cmds.push(item.command);
        }
      }
    }
    return cmds;
  }

  const file = adapter.configPath();
  if (!fs.existsSync(file)) return cmds;
  const doc = readConfigJSON(file);
  if (!doc.hooks || typeof doc.hooks !== 'object') return cmds;
  for (const groups of Object.values(doc.hooks)) {
    if (!Array.isArray(groups)) continue;
    for (const group of groups) {
      if (isOurCommand(group?.command)) cmds.push(group.command);
      if (!Array.isArray(group?.hooks)) continue;
      for (const hook of group.hooks) {
        if (isOurCommand(hook?.command)) cmds.push(hook.command);
        if (process.platform === 'win32' && isOurCommand(hook?.commandWindows) && hook.commandWindows !== hook.command) {
          cmds.push(hook.commandWindows);
        }
      }
    }
  }
  return cmds;
}

function runRedactionSelfTest() {
  const probe = 'key=sk-testkeytestkeytestkey path=C:\\Users\\alice\\secret.txt email=alice@example.com ip=192.168.1.55';
  const scrubbed = scrub(probe);
  const social = redactForSocial(scrubbed).text;
  const leaked =
    social.includes('sk-testkeytestkeytestkey') ||
    social.includes('alice@example.com') ||
    social.includes('192.168.1.55') ||
    /C:\\Users\\alice/i.test(social);
  return { ok: !leaked };
}

/** Run local diagnostics across runtime, config schema, daemon, key, and wired adapters. */
export async function runDoctor({ verifyRemote = false } = {}) {
  const p = fpPaths();
  const issues = [];
  const version = readPackageVersion();
  const nodeVersion = process.versions.node;
  const nodeMajor = Number.parseInt(nodeVersion.split('.')[0], 10);
  if (!Number.isFinite(nodeMajor) || nodeMajor < 20) {
    issues.push({
      severity: 'error',
      code: 'unsupported_node',
      message: `Node.js >= 20 required, found ${nodeVersion}`,
    });
  }

  let cfg = migrateConfig({});
  let configVersion = DEFAULT_CONFIG.configVersion;
  let configValid = true;
  if (fs.existsSync(p.config)) {
    try {
      const raw = readJSON(p.config, null);
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        configValid = false;
        configVersion = null;
        issues.push({
          severity: 'error',
          code: 'invalid_config',
          path: p.config,
          message: 'config.json must be a JSON object',
        });
      } else {
        if (raw.configVersion !== undefined && (!Number.isFinite(Number(raw.configVersion)) || Number(raw.configVersion) < 1)) {
          issues.push({
            severity: 'warning',
            code: 'invalid_config_version',
            path: p.config,
            message: `Invalid configVersion (${String(raw.configVersion)}), expected >= 1`,
          });
        }
        cfg = migrateConfig(raw);
        configVersion = cfg.configVersion;
      }
    } catch (err) {
      configValid = false;
      configVersion = null;
      issues.push({
        severity: 'error',
        code: 'invalid_config',
        path: p.config,
        message: `Failed to parse config.json: ${err.message}`,
      });
    }
  }

  const runtimePath = cfg.installedRuntime || p.nodeBin;
  const bundledRuntime = {
    path: runtimePath,
    present: Boolean(runtimePath && fs.existsSync(runtimePath)),
  };
  if ((cfg.installMode === 'desktop' || cfg.installedRuntime) && !bundledRuntime.present) {
    issues.push({
      severity: 'error',
      code: 'bundled_runtime_missing',
      path: runtimePath,
      message: `Bundled Node runtime missing at ${runtimePath}`,
    });
  }

  const info = daemonInfo();
  const running = Boolean(info && (await ping(info.port)));
  const daemon = {
    running,
    pid: info?.pid ?? null,
    port: info?.port ?? null,
    mode: cfg.daemon,
  };
  if (!running && cfg.daemon !== 'off') {
    issues.push({
      severity: 'warning',
      code: 'daemon_not_running',
      message: 'Background daemon is not running',
    });
  }

  const keyInfo = getApiKey();
  const keyPresent = Boolean(keyInfo.key);
  if (!keyPresent) {
    issues.push({
      severity: 'warning',
      code: 'missing_api_key',
      message: 'DeepSeek API key is not configured',
    });
  } else if (verifyRemote) {
    const res = await verifyKey({ apiKey: keyInfo.key, baseUrl: cfg.baseUrl, model: cfg.model });
    if (!res.ok) {
      issues.push({
        severity: 'error',
        code: 'invalid_api_key',
        message: `DeepSeek verification failed: ${res.reason}${res.error ? ` (${res.error})` : ''}`,
      });
    }
  }

  const expectedScript = cfg.installedScript || defaultScriptPath();
  const scriptExists = fs.existsSync(expectedScript);
  const adapters = [];

  for (const a of Object.values(HOOK_ADAPTERS)) {
    let det = { present: false, configPath: '' };
    let installed = false;
    try { det = a.detect(); } catch {}
    try { installed = a.isInstalled(); } catch {}

    let commands = [];
    let valid = null;
    const adapterIssues = [];

    try {
      commands = extractAdapterCommands(a);
    } catch (err) {
      valid = false;
      const issue = {
        severity: 'error',
        code: 'adapter_config_invalid',
        adapter: a.id,
        path: det.configPath || '',
        message: `${a.name} config is invalid: ${err.message}`,
      };
      adapterIssues.push(issue);
      issues.push(issue);
    }

    if (installed && adapterIssues.length === 0) {
      valid = true;
      if (!scriptExists) {
        valid = false;
        const issue = {
          severity: 'error',
          code: 'missing_installed_script',
          adapter: a.id,
          path: expectedScript,
          message: `Hook target script missing: ${expectedScript}`,
        };
        adapterIssues.push(issue);
        issues.push(issue);
      }
      if (commands.length === 0) {
        valid = false;
        const issue = {
          severity: 'error',
          code: 'invalid_hook_command',
          adapter: a.id,
          message: `${a.name} hook entry missing command`,
        };
        adapterIssues.push(issue);
        issues.push(issue);
      } else {
        for (const cmd of commands) {
          if (!isValidNodeCommand(cmd, expectedScript)) {
            valid = false;
            const issue = {
              severity: 'error',
              code: 'invalid_hook_command',
              adapter: a.id,
              message: `${a.name} hook command failed validation: ${cmd}`,
            };
            adapterIssues.push(issue);
            issues.push(issue);
          }
        }
      }
    } else if (!installed && det.present && adapterIssues.length === 0) {
      issues.push({
        severity: 'warning',
        code: 'adapter_not_wired',
        adapter: a.id,
        path: det.configPath || '',
        message: `${a.name} detected but not wired`,
      });
    }

    adapters.push({
      id: a.id,
      name: a.name,
      kind: a.kind,
      present: Boolean(det.present),
      installed,
      valid,
      configPath: det.configPath || '',
      commands,
    });
  }

  for (const a of Object.values(WEB_ADAPTERS)) {
    adapters.push({
      id: a.id,
      name: a.name,
      kind: a.kind,
      present: true,
      installed: null,
      valid: null,
      hosts: a.hosts,
    });
  }

  const sysTts = detectSystemTts();
  const tts = {
    enabled: Boolean(cfg.tts?.enabled),
    engine: cfg.tts?.engine || 'system',
    available: Boolean(sysTts.available),
    backend: sysTts.backend || 'none',
  };
  const installedPacks = listInstalledPersonas();
  const workshop = { installedCount: installedPacks.length };
  const hookList = Array.isArray(cfg.webhooks) ? cfg.webhooks : [];
  const webhooks = {
    total: hookList.length,
    enabled: hookList.filter((w) => w && w.enabled !== false).length,
  };
  const redactionSelfTest = runRedactionSelfTest();
  if (!redactionSelfTest.ok) {
    issues.push({
      severity: 'error',
      code: 'redaction_self_test_failed',
      message: 'Redaction self-test failed to strip synthetic secrets or paths',
    });
  }

  const ok = configValid && issues.every((i) => i.severity !== 'error');
  return {
    ok,
    version,
    nodeVersion,
    bundledRuntime,
    daemon,
    keyPresent,
    configVersion,
    tts,
    workshop,
    webhooks,
    redactionSelfTest,
    adapters,
    issues,
  };
}
