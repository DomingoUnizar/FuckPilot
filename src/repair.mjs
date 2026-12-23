// One-click repair: turn doctor findings into explicit, reversible fix items.
// Safe fixes run after a single click; riskier fixes (resetting a corrupt config, copying a
// detected credential) require explicit confirmation and explain their impact first.
// The whole repair can be rolled back and re-verified. Files are snapshotted under ~/.fuckpilot/backups/<journal>/
// before they change. An agent's settings also belong to the agent and the user, who keep writing to them, so undoing
// takes our part out again, or puts the old file back only when nobody wrote to it since.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fpPaths, geminiDir } from './paths.mjs';
import { loadConfig, saveConfig, saveProviderApiKey, detectKeys, detectedKey, DEFAULT_CONFIG } from './config.mjs';
import { ensureDir, fileDigest, readJSON, writeJSONAtomic } from './util.mjs';
import { runDoctor } from './doctor.mjs';
import { HOOK_ADAPTERS, connectAdapter, invalidateAdapterCache, adapterInstallOptions } from './adapters/index.mjs';
import { codexStep } from './codex-approval.mjs';
import { defaultScriptPath } from './adapters/common.mjs';
import { appScript, daemonInfo, startDaemon, stopDaemon, ping } from './installer.mjs';
import { verifyKey } from './deepseek.mjs';
import { providerInfo } from './providers.mjs';
import { serverT } from './i18n/server.mjs';
import { createCliT } from './i18n/cli.mjs';
import { resolveUiLocale } from './i18n/index.mjs';

const MAX_JOURNALS = 20;

function repairsDir() {
  return path.join(fpPaths().home, 'repairs');
}

function issueKey(i) {
  return `${i?.code || ''}:${i?.adapter || ''}`;
}

export function findExistingScript(cfg = loadConfig()) {
  const candidates = [cfg.installedScript, appScript(), defaultScriptPath()].filter(Boolean);
  for (const c of candidates) {
    try { if (fs.existsSync(c)) return c; } catch {}
  }
  return '';
}

/** The files an agent's adapter changes. */
function adapterFiles(a) {
  const out = [];
  try {
    if (typeof a.configPaths === 'function') {
      const multi = a.configPaths();
      if (Array.isArray(multi)) out.push(...multi);
    }
  } catch {}
  try {
    const single = typeof a.configPath === 'function' ? a.configPath() : '';
    for (const p of String(single || '').split(' + ')) if (p) out.push(p);
  } catch {}
  if (a.mcpConfigPath) out.push(a.mcpConfigPath());
  if (a.id === 'antigravity') {
    const root = path.join(geminiDir(), 'config');
    out.push(path.join(root, 'config.json'), path.join(root, 'sidecars', 'fuckpilot-delivery', 'sidecar.json'));
  }
  const seen = new Set();
  const files = [];
  for (const p of out) {
    const abs = path.resolve(p);
    if (!seen.has(abs)) { seen.add(abs); files.push(abs); }
  }
  return files;
}

function snapshotter(journal) {
  const backupDir = path.join(fpPaths().backups, journal.id);
  const seen = new Set();
  let copies = 0;
  const copy = (file) => {
    const existed = fs.existsSync(file);
    if (!existed) return { file, existed, backup: null };
    ensureDir(backupDir);
    const backup = path.join(backupDir, `${String(copies++).padStart(2, '0')}-${path.basename(file)}.bak`);
    fs.copyFileSync(file, backup);
    return { file, existed, backup };
  };
  return {
    backupDir,
    file(p) {
      const abs = path.resolve(p);
      if (seen.has(abs)) return;
      seen.add(abs);
      journal.entries.push({ kind: 'file', ...copy(abs) });
    },
    /** Do `change`, which connects or repairs this agent, so that it can be undone. */
    async agent(a, change) {
      if (a.kind === 'hook' && !a.isInstalled()) {
        journal.entries.push({ kind: 'agent', id: a.id });
        return change();
      }
      const before = adapterFiles(a).map((file) => ({ ...copy(file), was: fileDigest(file) }));
      try {
        return await change();
      } finally {
        const changed = [];
        for (const { was, ...saved } of before) {
          const after = fileDigest(saved.file);
          if (after !== was) changed.push({ ...saved, after });
          else if (saved.backup) fs.rmSync(saved.backup, { force: true });
        }
        // Codex keeps its approvals in one file, by the place each hook has in the other: put back both or neither
        const together = a.id === 'codex' ? [changed] : changed.map((file) => [file]);
        for (const files of together) if (files.length) journal.entries.push({ kind: 'files', files });
      }
    },
    record(entry) { journal.entries.push(entry); },
  };
}

/** Somebody wrote to this file of an agent after we did. Versions before beta.3 noted no digest, only when they were done. */
function changedSince({ file, after }, journal) {
  if (after !== undefined) return fileDigest(file) !== after;
  const at = (f) => fs.statSync(f, { throwIfNoEntry: false })?.mtimeMs || 0;
  return file !== path.resolve(fpPaths().config) && at(file) > at(journalPath(journal.id));
}

/** Start a journal shared by repair and quick setup, so both can be rolled back the same way. */
export function beginRepairJournal(items = []) {
  const journal = {
    id: `rp_${Date.now().toString(36)}_${crypto.randomBytes(3).toString('hex')}`,
    at: Date.now(),
    items,
    entries: [],
    rolledBack: false,
  };
  return {
    journal,
    snap: snapshotter(journal),
    finish(extra = {}) {
      Object.assign(journal, extra);
      saveJournal(journal);
      return journal;
    },
  };
}

function journalPath(id) {
  return path.join(repairsDir(), `${id}.json`);
}

export function listRepairJournals() {
  let names = [];
  try { names = fs.readdirSync(repairsDir()).filter((n) => n.endsWith('.json')); } catch { return []; }
  const list = [];
  for (const name of names) {
    try {
      const j = readJSON(path.join(repairsDir(), name), null);
      if (j && typeof j === 'object' && j.id) list.push(j);
    } catch {}
  }
  list.sort((a, b) => (b.at || 0) - (a.at || 0));
  return list;
}

function saveJournal(journal) {
  ensureDir(repairsDir());
  writeJSONAtomic(journalPath(journal.id), journal);
  const journals = listRepairJournals();
  for (const old of journals.slice(MAX_JOURNALS)) {
    try { fs.rmSync(journalPath(old.id), { force: true }); } catch {}
    try { fs.rmSync(path.join(fpPaths().backups, old.id), { recursive: true, force: true }); } catch {}
  }
}

/** Latest repair for the "undo last repair" affordance. Never contains secrets. */
export function lastRepairSummary() {
  const j = listRepairJournals()[0];
  if (!j) return null;
  return {
    id: j.id,
    at: j.at,
    items: Array.isArray(j.items) ? j.items.length : 0,
    rolledBack: Boolean(j.rolledBack),
    rolledBackAt: j.rolledBackAt || null,
    canRollback: !j.rolledBack && Array.isArray(j.entries) && j.entries.length > 0,
  };
}

function manualItem(code, title, detail, extra = {}) {
  return {
    id: null,
    code,
    severity: extra.severity || 'warning',
    fixable: false,
    requiresConfirm: false,
    risk: 'manual',
    title,
    detail,
    target: extra.target || '',
    impact: [],
    action: extra.action || 'none',
  };
}

function fixableItem({ id, code, severity = 'error', title, detail, target = '', risk = 'safe', requiresConfirm = false, impact = [], riskNote = '', run }) {
  return { id, code, severity, fixable: true, requiresConfirm, risk, title, detail, target, impact, riskNote, run };
}

/** Strip non-serializable runner from a plan item before sending it to clients. */
export function publicRepairItem(item) {
  const { run, ...rest } = item;
  return rest;
}

/**
 * Diagnose the installation and map findings to concrete, explainable fix items.
 * @param {{ verifyRemote?: boolean, locale?: string|null, doctor?: object }} [opts]
 */
export async function planRepairs({ verifyRemote = true, locale = null, doctor = null } = {}) {
  const cfg = loadConfig();
  const loc = locale || resolveUiLocale(cfg);
  const t = serverT(loc);
  const report = doctor || await runDoctor({ verifyRemote, locale: loc });
  const issues = Array.isArray(report.issues) ? report.issues : [];
  const items = [];
  const seen = new Set();
  const add = (item) => {
    const key = item.fixable ? `${item.code}:${item.id}` : `${item.code}:${item.target || item.title}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push(item);
  };

  const adapterById = new Map((report.adapters || []).filter((a) => a.kind !== 'browser').map((a) => [a.id, a]));
  const configValid = !issues.some((i) => i.code === 'invalid_config');
  const scriptCandidate = findExistingScript(cfg);

  for (const issue of issues) {
    const code = issue.code;
    if (code === 'invalid_config') {
      add(fixableItem({
        id: 'reset_corrupt_config',
        code,
        severity: 'error',
        title: t('repairItemResetConfigTitle'),
        detail: issue.message,
        target: issue.path || fpPaths().config,
        risk: 'caution',
        requiresConfirm: true,
        impact: [t('repairItemResetConfigImpact')],
        riskNote: t('repairItemResetConfigRisk'),
      }));
      continue;
    }
    if (code === 'invalid_config_version') {
      add(fixableItem({
        id: 'fix_config_version',
        code,
        severity: issue.severity || 'warning',
        title: t('repairItemConfigVersionTitle'),
        detail: t('repairItemConfigVersionDetail', { version: String(readConfigVersionRaw() ?? '?') }),
        target: issue.path || fpPaths().config,
        impact: [t('repairItemConfigVersionImpact')],
      }));
      continue;
    }
    if (code === 'missing_installed_script') {
      if (scriptCandidate) {
        add(fixableItem({
          id: 'relink_installed_script',
          code,
          severity: issue.severity || 'error',
          title: t('repairItemRelinkTitle'),
          detail: t('repairItemRelinkDetail', { path: cfg.installedScript || appScript(), candidate: scriptCandidate }),
          target: issue.path || cfg.installedScript || appScript(),
          impact: [t('repairItemRelinkImpact')],
        }));
      } else {
        add(manualItem(code, t('repairManualScriptTitle'), t('repairManualScriptDetail'), { severity: 'error', action: 'reinstall' }));
      }
      continue;
    }
    if (code === 'invalid_hook_command') {
      const adapterId = issue.adapter;
      const a = adapterId ? HOOK_ADAPTERS[adapterId] : null;
      if (a && scriptCandidate) {
        add(fixableItem({
          id: `rewire:${a.id}`,
          code,
          severity: issue.severity || 'error',
          title: t('repairItemRewireTitle', { name: a.name }),
          detail: t('repairItemRewireDetail', { name: a.name, cmd: extractCommandFromMessage(issue.message) }),
          target: adapterById.get(a.id)?.configPath || '',
          impact: [t('repairItemRewireImpact', { name: a.name })],
        }));
      } else {
        add(manualItem(code, t('repairManualGenericTitle'), issue.message, { severity: 'error', target: adapterId || '' }));
      }
      continue;
    }
    if (code === 'adapter_not_wired') {
      const a = issue.adapter ? HOOK_ADAPTERS[issue.adapter] : null;
      if (a && (a.kind === 'hook' || a.kind === 'watch') && (a.kind !== 'hook' || scriptCandidate)) {
        add(fixableItem({
          id: `wire:${a.id}`,
          code,
          severity: issue.severity || 'warning',
          title: t('repairItemWireTitle', { name: a.name }),
          detail: t('repairItemWireDetail', { name: a.name }),
          target: issue.path || adapterById.get(a.id)?.configPath || '',
          impact: [t('repairItemWireImpact', { name: a.name })],
        }));
      }
      continue;
    }
    if (code === 'codex_not_approved' && scriptCandidate) {
      const switchedOff = issue.state === 'disabled';
      add(fixableItem({
        id: `rewire:${issue.adapter}`,
        code,
        severity: issue.severity,
        title: t('repairItemCodexTitle'),
        detail: issue.message,
        target: issue.path,
        impact: [t('repairItemCodexImpact')],
        ...(switchedOff ? { risk: 'caution', requiresConfirm: true, riskNote: t('repairItemCodexSwitchedOff') } : {}),
      }));
      continue;
    }
    if (code === 'adapter_config_invalid') {
      add(manualItem(code, t('repairManualAdapterConfigTitle', { name: issue.adapter || '' }), t('repairManualAdapterConfigDetail', { path: issue.path || '' }), { severity: 'error', target: issue.adapter || issue.path || '' }));
      continue;
    }
    if (code === 'daemon_not_running') {
      if (cfg.installMode === 'desktop') {
        add(manualItem(code, t('repairManualDesktopTitle'), t('repairManualDesktopDetail'), { action: 'restart_desktop' }));
      } else {
        add(fixableItem({
          id: 'start_daemon',
          code,
          severity: issue.severity || 'warning',
          title: t('repairItemStartDaemonTitle'),
          detail: t('repairItemStartDaemonDetail'),
          target: '',
          impact: [t('repairItemStartDaemonImpact', { port: cfg.port })],
        }));
      }
      continue;
    }
    if (code === 'missing_api_key') {
      const provider = cfg.provider;
      const info = providerInfo(provider);
      const found = detectKeys(provider)[0] || null;
      if (found) {
        add(fixableItem({
          id: `adopt_key:${provider}`,
          code,
          severity: issue.severity || 'warning',
          title: t('repairItemAdoptKeyTitle', { provider: info?.label || provider }),
          detail: t('repairItemAdoptKeyDetail', { source: found.source, masked: found.masked }),
          target: provider,
          risk: 'caution',
          requiresConfirm: true,
          impact: [t('repairItemAdoptKeyImpact')],
          riskNote: t('repairItemAdoptKeyRisk'),
        }));
      } else {
        add(manualItem(code, t('repairManualOpenProviderTitle'), t('repairManualOpenProviderDetail'), { action: 'open_provider' }));
      }
      continue;
    }
    if (code === 'provider_not_ready' || code === 'invalid_api_key') {
      add(manualItem(code, t('repairManualOpenProviderTitle'), issue.message, { severity: issue.severity || 'warning', action: 'open_provider' }));
      continue;
    }
    add(manualItem(code, t('repairManualGenericTitle'), issue.message, { severity: issue.severity || 'warning' }));
  }

  // An unreadable config means every other conclusion was drawn from defaults; say so once.
  const fixable = items.filter((i) => i.fixable);
  const summary = items.length === 0
    ? t('repairPlanClean')
    : t('repairPlanSummary', { issues: items.length, fixable: fixable.length });
  return {
    ok: report.ok,
    generatedAt: Date.now(),
    doctor: report,
    items,
    fixableCount: fixable.length,
    requiresConfirmCount: fixable.filter((i) => i.requiresConfirm).length,
    summary,
    configValid,
    lastRepair: lastRepairSummary(),
  };
}

function readConfigVersionRaw() {
  try {
    const raw = readJSON(fpPaths().config, null);
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw.configVersion : null;
  } catch { return null; }
}

function extractCommandFromMessage(message) {
  const m = /`([^`]+)`/.exec(String(message || ''));
  return m ? m[1] : '';
}

async function applyItem(item, ctx) {
  const { snap, t, loc } = ctx;
  const cfg = loadConfig();
  const [op, arg] = String(item.id).split(/:(.+)/, 2);
  if (op === 'reset_corrupt_config') {
    snap.file(fpPaths().config);
    try { fs.rmSync(fpPaths().config, { force: true }); } catch {}
    saveConfig({});
    return { message: t('repairResetDone') };
  }
  if (op === 'fix_config_version') {
    snap.file(fpPaths().config);
    saveConfig({ configVersion: DEFAULT_CONFIG.configVersion });
    return { message: t('repairConfigVersionDone') };
  }
  if (op === 'relink_installed_script') {
    const candidate = findExistingScript(cfg);
    if (!candidate) throw new Error(t('repairManualScriptTitle'));
    snap.file(fpPaths().config);
    saveConfig({ installedScript: candidate });
    const nextCfg = loadConfig();
    const rewired = [];
    for (const a of Object.values(HOOK_ADAPTERS)) {
      let installed = false;
      try { installed = a.kind === 'hook' && a.isInstalled(); } catch {}
      if (!installed) continue;
      try {
        await snap.agent(a, () => connectAdapter(a.id, adapterInstallOptions(a.id, nextCfg, { preserveCodex: true })));
        rewired.push(a.name);
      } catch {}
    }
    return { message: rewired.length ? t('repairRelinkedDone', { name: rewired.join(', ') }) : t('repairRelinkedOnly') };
  }
  if (op === 'rewire' || op === 'wire') {
    const a = HOOK_ADAPTERS[arg];
    if (!a) throw new Error(t('repairRewireUnsupported', { name: String(arg || '') }));
    if (a.kind !== 'hook') {
      await snap.agent(a, () => a.install());
      return { message: t('repairRewired', { name: a.name }) };
    }
    let nextCfg = cfg;
    if (!findExistingScript(cfg)) throw new Error(t('repairManualScriptTitle'));
    if (cfg.installedScript && !fs.existsSync(cfg.installedScript)) {
      snap.file(fpPaths().config);
      saveConfig({ installedScript: findExistingScript(cfg) });
      nextCfg = loadConfig();
    } else if (!cfg.installedScript && !fs.existsSync(defaultScriptPath())) {
      snap.file(fpPaths().config);
      saveConfig({ installedScript: findExistingScript(cfg) });
      nextCfg = loadConfig();
    }
    // only a yes to exactly this switches on again what the user switched off in Codex
    const asked = item.requiresConfirm;
    const { approval } = await snap.agent(a, () => connectAdapter(a.id, adapterInstallOptions(a.id, nextCfg, { preserveCodex: true }), { asked }));
    if (approval && approval.state !== 'approved') throw new Error(codexStep(approval.state, createCliT(loc)));
    return { message: t('repairRewired', { name: a.name }) };
  }
  if (op === 'start_daemon') {
    const script = findExistingScript(cfg) || appScript();
    const r = await startDaemon(script, { nodePath: cfg.installedRuntime && fs.existsSync(cfg.installedRuntime) ? cfg.installedRuntime : process.execPath });
    if (!r || !(await ping(r.port || 0))) throw new Error(r?.error || t('repairDaemonStartFailed'));
    const info = daemonInfo() || r;
    if (r.started) {
      snap.record({ kind: 'daemon_started', pid: info.pid || r.pid || null, port: info.port || r.port });
    }
    return { message: t('repairDaemonStarted', { port: r.port }) };
  }
  if (op === 'adopt_key') {
    const provider = arg || cfg.provider;
    const found = detectKeys(provider)[0];
    if (!found) throw new Error(t('repairKeyMissing'));
    const key = detectedKey(found.source, provider);
    if (!key) throw new Error(t('repairKeyMissing'));
    const profile = cfg.providers?.[provider] || {};
    const info = providerInfo(provider);
    const verified = await verifyKey({ apiKey: key, baseUrl: profile.baseUrl || info.baseUrl, model: profile.model || info.defaultModel });
    if (!verified.ok) throw new Error(t('repairKeyInvalid'));
    const hadStored = Boolean(readStoredProviderKey(provider));
    saveProviderApiKey(provider, key);
    if (!hadStored) snap.record({ kind: 'provider_key', provider });
    return { message: t('repairKeyAdopted', { source: found.source }) };
  }
  throw new Error(t('repairRewireUnsupported', { name: String(item.id || '') }));
}

function readStoredProviderKey(provider) {
  try {
    const secrets = readJSON(fpPaths().secrets, {}) || {};
    return secrets.providerApiKeys?.[provider] || (provider === 'deepseek' ? secrets.deepseekApiKey : '') || '';
  } catch { return ''; }
}

/**
 * Apply selected fix items (default: every fixable item), then re-run doctor to verify.
 * Risky items require `confirm: true`; without it nothing is executed and the risky items are returned.
 */
export async function applyRepairs({ ids = null, confirm = false, verifyRemote = true, locale = null } = {}) {
  const cfg = loadConfig();
  const loc = locale || resolveUiLocale(cfg);
  const t = serverT(loc);
  const before = await runDoctor({ verifyRemote: false, locale: loc });
  const plan = await planRepairs({ verifyRemote: false, locale: loc, doctor: before });
  const fixable = plan.items.filter((i) => i.fixable);
  const selected = Array.isArray(ids) ? fixable.filter((i) => ids.includes(i.id)) : fixable;

  if (!selected.length) {
    const verification = verifyRemote ? await runDoctor({ verifyRemote: true, locale: loc }) : before;
    return {
      ok: true, applied: [], journalId: null, results: [], resolvedCount: 0,
      verification, remaining: plan.items.filter((i) => !i.fixable), rollbackAvailable: false,
      message: t('repairNothingToFix'),
    };
  }

  const risky = selected.filter((i) => i.requiresConfirm);
  if (risky.length && confirm !== true) {
    return {
      ok: false,
      code: 'confirmation_required',
      requiresConfirm: risky.map(publicRepairItem),
      message: t('repairConfirmRequired', { count: risky.length }),
    };
  }

  const { snap, finish } = beginRepairJournal(selected.map((i) => ({ id: i.id, code: i.code, risk: i.risk })));
  const results = [];
  for (const item of selected) {
    try {
      const r = await applyItem(item, { snap, t, loc });
      results.push({ id: item.id, code: item.code, ok: true, title: item.title, message: r?.message || t('repairItemOk') });
    } catch (err) {
      results.push({ id: item.id, code: item.code, ok: false, title: item.title, message: t('repairItemFailed', { error: err?.message || String(err) }) });
    }
  }
  invalidateAdapterCache();
  const verification = await runDoctor({ verifyRemote, locale: loc });
  const afterPlan = await planRepairs({ verifyRemote: false, locale: loc, doctor: verification });
  const beforeKeys = new Set(before.issues.map(issueKey));
  const afterKeys = new Set(verification.issues.map(issueKey));
  let resolvedCount = 0;
  for (const k of beforeKeys) if (!afterKeys.has(k)) resolvedCount += 1;
  const journal = finish({ afterOk: verification.ok, resolvedCount });

  const anyOk = results.some((r) => r.ok);
  return {
    ok: anyOk,
    journalId: journal.id,
    results,
    resolvedCount,
    verification,
    remaining: afterPlan.items,
    rollbackAvailable: journal.entries.length > 0,
    message: anyOk ? t('repairApplied', { count: results.filter((r) => r.ok).length }) : t('repairApplyFailed'),
  };
}

/** Undo the given repair journal (or the latest one). Restores files, stops a daemon it started, clears a key it adopted. */
export async function rollbackRepair({ journalId = null, verifyRemote = true, locale = null } = {}) {
  const cfg = loadConfig();
  const loc = locale || resolveUiLocale(cfg);
  const t = serverT(loc);
  const journals = listRepairJournals();
  const journal = journalId ? journals.find((j) => j.id === journalId) : journals.find((j) => !j.rolledBack);
  if (!journal) return { ok: false, code: 'no_rollback_available', message: t('repairNoRollback') };
  if (journal.rolledBack) return { ok: false, code: 'already_rolled_back', message: t('repairAlreadyRolledBack') };

  const restored = [];
  const errors = [];
  const changed = [];
  for (const entry of [...journal.entries].reverse()) {
    try {
      if (entry.kind === 'agent') {
        const a = HOOK_ADAPTERS[entry.id];
        if (!a.isInstalled()) continue;
        a.uninstall();
        restored.push(a.name);
      } else if (entry.kind === 'file' || entry.kind === 'files') {
        const files = entry.files || [entry];
        const newer = files.filter((f) => changedSince(f, journal)).map((f) => path.basename(f.file));
        if (newer.length) {
          changed.push(...newer);
          throw new Error('changed since');
        }
        const lost = files.find((f) => f.existed && !(f.backup && fs.existsSync(f.backup)));
        if (lost) throw new Error(`missing backup for ${lost.file}`);
        for (const { file, existed, backup } of files) {
          if (existed) {
            ensureDir(path.dirname(file));
            fs.copyFileSync(backup, file);
          } else if (fs.existsSync(file)) fs.rmSync(file, { force: true });
          else continue;
          restored.push(path.basename(file));
        }
      } else if (entry.kind === 'daemon_started') {
        const info = daemonInfo();
        if (info && (!entry.pid || info.pid === entry.pid)) await stopDaemon();
      } else if (entry.kind === 'provider_key') {
        saveProviderApiKey(entry.provider, '');
      }
    } catch (err) {
      errors.push({ entry: entry.file || entry.files?.[0].file || entry.kind, error: err?.message || String(err) });
    }
  }
  journal.rolledBack = true;
  journal.rolledBackAt = Date.now();
  saveJournal(journal);
  invalidateAdapterCache();
  const verification = await runDoctor({ verifyRemote, locale: loc });
  return {
    ok: errors.length === 0,
    journalId: journal.id,
    restored,
    errors,
    verification,
    message: !errors.length ? t('repairRolledBack')
      : t('repairRollbackPartial', { count: errors.length }) + (changed.length ? t('repairKeptChanged', { files: changed.join(', ') }) : ''),
  };
}