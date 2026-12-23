// Out-of-the-box setup: a small, verified preset for first-time users, plus one call that
// applies it, wires every detected agent, and re-runs doctor to prove the install is ready.
// Everything here is reversible through the repair journal (rollbackRepair).
import fs from 'node:fs';
import { fpPaths } from './paths.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { HOOK_ADAPTERS, connectAdapter, invalidateAdapterCache, adapterInstallOptions, shouldAutoWireAdapter } from './adapters/index.mjs';
import { beginRepairJournal, findExistingScript } from './repair.mjs';
import { appScript, startDaemon, ping } from './installer.mjs';
import { runDoctor } from './doctor.mjs';
import { serverT } from './i18n/server.mjs';
import { resolveUiLocale } from './i18n/index.mjs';

// Chosen for a first-time, non-technical user and verified by test/unit/usability.test.mjs:
// - fireLevel 4: strong roasts without maxing out on the very first slip
// - angerMode progressive: anger builds up instead of resetting every turn
// - judgeMode smart: skips paid judge calls on locally verified clean turns
// - standard privacy + continue on judge failure (never marks a turn as passed)
// - conservative spend guards (300 calls / $0.5 / 2M tokens per day)
export const QUICK_SETUP_PRESET = Object.freeze({
  enabled: true,
  fireLevel: 4,
  angerMode: 'progressive',
  minSeverity: 2,
  judgeMode: 'smart',
  maxChase: 2,
  privacy: 'standard',
  unreviewedPolicy: 'continue',
  dailyCallLimit: 300,
  dailyBudgetUSD: 0.5,
  dailyTokenLimit: 2000000,
  stubbornDetector: true,
  autoCheckUpdates: true,
  daemon: 'on',
});

export const QUICK_SETUP_PRESET_HIGHLIGHTS = Object.freeze([
  'balancedFire',
  'progressiveAnger',
  'smartCostSaver',
  'safePrivacy',
  'guardedBudget',
]);

/**
 * Apply the preset, wire detected-but-unwired adapters, make sure the daemon runs (CLI),
 * and verify with doctor. Provider keys and the selected provider/model are never touched here.
 * @param {{ locale?: string|null, verifyRemote?: boolean, wireAdapters?: boolean, ensureDaemon?: boolean }} [opts]
 */
export async function applyQuickSetup({
  locale = null,
  verifyRemote = true,
  wireAdapters = true,
  ensureDaemon = true,
} = {}) {
  const cfgBefore = loadConfig();
  const loc = locale || resolveUiLocale(cfgBefore);
  const t = serverT(loc);
  const before = await runDoctor({ verifyRemote: false, locale: loc });
  const { snap, finish } = beginRepairJournal([{ id: 'quick_setup', code: 'quick_setup', risk: 'safe' }]);

  snap.file(fpPaths().config);
  saveConfig({ ...QUICK_SETUP_PRESET });

  const wired = [];
  if (wireAdapters) {
    let cfg = loadConfig();
    const script = findExistingScript(cfg);
    // A stale installedScript path breaks every hook; quietly relink it to the script that exists.
    if (script && cfg.installedScript && !fs.existsSync(cfg.installedScript)) {
      saveConfig({ installedScript: script });
      cfg = loadConfig();
    }
    const found = new Map((before.adapters || []).map((a) => [a.id, a]));
    for (const a of Object.values(HOOK_ADAPTERS)) {
      try {
        if (a.kind === 'hook' && !script) continue;
        const installedNow = a.isInstalled();
        const broken = found.get(a.id)?.valid === false || found.get(a.id)?.connected === false;
        if (!a.detect().present || (installedNow && !broken)) continue;
        if (!shouldAutoWireAdapter(a.id, cfg)) continue;
        snap.agent(a);
        const { approval } = await connectAdapter(a.id, adapterInstallOptions(a.id, cfg, { preserveCodex: true }));
        if (!approval || approval.state === 'approved') wired.push({ id: a.id, name: a.name });
      } catch {
        // One stubborn host config must not abort the whole setup; doctor reports it afterwards.
      }
    }
  }
  invalidateAdapterCache();

  if (ensureDaemon) {
    const cfg = loadConfig();
    const script = findExistingScript(cfg);
    if (cfg.installMode !== 'desktop' && script && cfg.daemon !== 'off' && !(await currentDaemonAlive())) {
      try {
        const nodePath = cfg.installedRuntime && fs.existsSync(cfg.installedRuntime) ? cfg.installedRuntime : process.execPath;
        const r = await startDaemon(script || appScript(), { nodePath });
        if (r?.started && r.port && (await ping(r.port))) {
          snap.record({ kind: 'daemon_started', pid: r.pid || null, port: r.port });
        }
      } catch {
        // Doctor verification below reports a still-stopped daemon as an issue.
      }
    }
  }

  const verification = await runDoctor({ verifyRemote, locale: loc });
  const journal = finish({ afterOk: verification.ok, items: [{ id: 'quick_setup', code: 'quick_setup', risk: 'safe' }] });
  const ready = verification.issues.length === 0;
  const message = ready
    ? t('quickSetupVerifyOk', { count: wired.length })
    : t('quickSetupVerifyIssues', { count: verification.issues.length });
  return {
    ok: verification.ok,
    ready,
    applied: { preset: { ...QUICK_SETUP_PRESET }, highlights: [...QUICK_SETUP_PRESET_HIGHLIGHTS], wired },
    beforeIssues: before.issues.length,
    verification,
    journalId: journal.id,
    rollbackAvailable: journal.entries.length > 0,
    message,
  };
}

async function currentDaemonAlive() {
  try {
    const info = (await import('./installer.mjs')).daemonInfo();
    return Boolean(info && (await ping(info.port)));
  } catch {
    return false;
  }
}