import fs from 'node:fs';
import path from 'node:path';
import { fpPaths, PACKAGE_ROOT } from './paths.mjs';
import { readJSON } from './util.mjs';
import { DEFAULT_CONFIG, migrateConfig, getApiKey, loadConfig, availableProviders } from './config.mjs';
import { resolveUiLocale } from './i18n/index.mjs';
import { createCliT } from './i18n/cli.mjs';
import { daemonInfo, ping } from './installer.mjs';
import { HOOK_ADAPTERS, WEB_ADAPTERS, isAdapterOptedOut } from './adapters/index.mjs';
import { currentCodexApproval, codexStep } from './codex-approval.mjs';
import { defaultScriptPath, isOurCommand, isValidNodeCommand, prefetchHostPaths, readConfigJSON } from './adapters/common.mjs';
import { probeProvider } from './model-client.mjs';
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
  const probe = 'key=sk-testkeytestkeytestkey path=C:\\Users\\alice\\secret.txt email=alice@example.com ip=192.168.1.55 @private_probe https://example.com/?token=private_probe';
  const scrubbed = scrub(probe);
  const social = redactForSocial(scrubbed).text;
  const leaked =
    social.includes('sk-testkeytestkeytestkey') ||
    social.includes('alice@example.com') ||
    social.includes('192.168.1.55') || social.includes('private_probe') || social.includes(']]') ||
    /C:\\Users\\alice/i.test(social);
  return { ok: !leaked };
}

/** Run local diagnostics across runtime, config schema, daemon, key, and wired adapters. */
export async function runDoctor({ verifyRemote = false, locale = null } = {}) {
  const p = fpPaths();
  let t = createCliT(locale || resolveUiLocale(loadConfig()));
  await prefetchHostPaths(); // an agent installed a minute ago has to be found now, not at the second try
  const issues = [];
  const version = readPackageVersion();
  const nodeVersion = process.versions.node;
  const nodeMajor = Number.parseInt(nodeVersion.split('.')[0], 10);
  if (!Number.isFinite(nodeMajor) || nodeMajor < 20) {
    issues.push({
      severity: 'error',
      code: 'unsupported_node',
      message: t('docUnsupportedNode', { version: nodeVersion }),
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
          message: t('docInvalidConfigObject'),
        });
      } else {
        if (raw.configVersion !== undefined && (!Number.isFinite(Number(raw.configVersion)) || Number(raw.configVersion) < 1)) {
          issues.push({
            severity: 'warning',
            code: 'invalid_config_version',
            path: p.config,
            message: t('docInvalidConfigVersion', { version: String(raw.configVersion) }),
          });
        }
        cfg = migrateConfig(raw);
        configVersion = cfg.configVersion;
        if (!locale) t = createCliT(resolveUiLocale(cfg));
      }
    } catch (err) {
      configValid = false;
      configVersion = null;
      issues.push({
        severity: 'error',
        code: 'invalid_config',
        path: p.config,
        message: t('docInvalidConfigParse', { error: err.message }),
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
      message: t('docBundledRuntimeMissing', { path: runtimePath }),
    });
  }

  const info = daemonInfo();
  // The doctor usually runs while this process is busy — right after a repair, with adapters being
  // installed — and ping() aborts after 1.5 s. A blocked event loop can make a live daemon look
  // dead and hand the user a false "background service is not running" (seen in the repair flow:
  // the re-plan after an apply reported it, a plan fetched a minute later was clean). Confirm with
  // one slower attempt before claiming the service is down; a missing daemon.json still fails fast.
  let running = Boolean(info && (await ping(info.port)));
  if (info && !running) {
    await new Promise((resolve) => setTimeout(resolve, 300));
    running = await ping(info.port, { timeoutMs: 4000 });
  }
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
      message: t('docDaemonNotRunning'),
    });
  }

  const keyInfo = getApiKey();
  const keyPresent = Boolean(keyInfo.key);
  const [route] = availableProviders(cfg);
  if (!route) {
    issues.push({
      severity: 'warning',
      code: cfg.provider === 'deepseek' && !keyPresent ? 'missing_api_key' : 'provider_not_ready',
      message: cfg.provider === 'deepseek' && !keyPresent
        ? t('docMissingApiKey')
        : t('docInvalidApiKey', { reason: cfg.provider, detail: ' (' + (!cfg.baseUrl ? 'URL' : !cfg.model ? 'model' : 'API key') + ')' }),
    });
  } else if (verifyRemote) {
    const res = await probeProvider(route);
    if (!res.ready) {
      issues.push({
        severity: res.ok ? 'warning' : 'error',
        code: res.code === 'invalid_key' ? 'invalid_api_key' : 'provider_not_ready',
        message: t('docInvalidApiKey', { reason: res.reason || res.code, detail: ` (${route.provider})` }),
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
    const optedOut = isAdapterOptedOut(a.id, cfg) || (cfg.adapters && cfg.adapters[a.id] === false);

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
        message: t('docAdapterConfigInvalid', { name: a.name, error: err.message }),
      };
      adapterIssues.push(issue);
      issues.push(issue);
    }

    if (a.kind !== 'hook') {
      if (installed && adapterIssues.length === 0) valid = Boolean(det.present);
      else if (!installed && det.present && adapterIssues.length === 0 && !optedOut) {
        issues.push({
          severity: 'warning',
          code: 'adapter_not_wired',
          adapter: a.id,
          path: det.configPath || '',
          message: t('docAdapterNotWired', { name: a.name }),
        });
      }
    } else if (installed && adapterIssues.length === 0) {
      valid = true;
      if (!scriptExists) {
        valid = false;
        const issue = {
          severity: 'error',
          code: 'missing_installed_script',
          adapter: a.id,
          path: expectedScript,
          message: t('docMissingInstalledScript', { path: expectedScript }),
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
          message: t('docAdapterMissingCommand', { name: a.name }),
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
              message: t('docAdapterInvalidCommand', { name: a.name, cmd }),
            };
            adapterIssues.push(issue);
            issues.push(issue);
          }
        }
      }
    } else if (!installed && det.present && adapterIssues.length === 0 && !optedOut) {
      issues.push({
        severity: 'warning',
        code: 'adapter_not_wired',
        adapter: a.id,
        path: det.configPath || '',
        message: t('docAdapterNotWired', { name: a.name }),
      });
    }

    // Hooks that Codex does not run are not a connection, however right they are.
    const approval = a.id === 'codex' && installed && valid ? await currentCodexApproval() : null;
    const connected = installed && valid !== false && (!approval || approval.state === 'approved');
    if (approval && !connected) {
      issues.push({ severity: 'warning', code: 'codex_not_approved', adapter: a.id, state: approval.state, path: det.configPath || '', message: codexStep(approval.state, t) });
    }

    adapters.push({
      id: a.id,
      name: a.name,
      kind: a.kind,
      present: Boolean(det.present),
      installed,
      connected,
      optedOut,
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
      message: t('docRedactionSelfTestFailed'),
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
    configured: Boolean(route),
    configVersion,
    tts,
    workshop,
    webhooks,
    redactionSelfTest,
    adapters,
    issues,
  };
}
