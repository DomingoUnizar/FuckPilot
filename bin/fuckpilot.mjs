#!/usr/bin/env node
// FuckPilot CLI. Install once, give it a DeepSeek key once, then forget it exists: it starts at login,
// brings itself back if it dies, and never asks you to copy or paste anything again.
import { fileURLToPath } from 'node:url';

const [, , cmd = 'help', ...rest] = process.argv;

if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
  const fs = await import('node:fs');
  console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  process.exit(0);
} else if (cmd === 'antigravity-sidecar') {
  const { startSidecar } = await import('../src/antigravity-sidecar.mjs');
  await startSidecar();
} else if (cmd === 'hook') {
  // hot path: keep imports minimal
  const { runHook } = await import('../src/hooks.mjs');
  await runHook(rest[0]);
} else if (cmd === 'mcp') {
  // stdio MCP server for agents that want to ask their human for help
  const { runMcpServer } = await import('../src/mcp.mjs');
  await runMcpServer(rest);
} else {
  await main(cmd, rest);
}

function flag(args, name) {
  return args.includes(`--${name}`);
}

function opt(args, name) {
  const i = args.indexOf(`--${name}`);
  if (i >= 0 && args[i + 1] && !args[i + 1].startsWith('--')) return args[i + 1];
  const eq = args.find((a) => a.startsWith(`--${name}=`));
  return eq ? eq.slice(name.length + 3) : null;
}

async function ask(question) {
  const readline = await import('node:readline/promises');
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(question)).trim();
  } finally {
    rl.close();
  }
}

const yes = (a, dflt) => {
  const v = String(a ?? '').trim();
  return v === '' ? dflt : /^(y|yes|s|si|sí|vale|dale|va|claro|是|好|要)$/i.test(v);
};

async function main(cmd, args) {
  // the agents found on this machine, then the user's pick (Enter wires them all, like before)
  async function chooseAdapters() {
    const { HOOK_ADAPTERS } = await import('../src/adapters/index.mjs');
    const { parseAdapterChoice } = await import('../src/consent.mjs');
    const found = Object.values(HOOK_ADAPTERS).flatMap((a) => {
      try {
        const d = a.detect();
        return d.present ? [{ id: a.id, name: a.name, configPath: d.configPath || '' }] : [];
      } catch {
        return [];
      }
    });
    console.log(t('installConsentHeader'));
    if (!found.length) {
      console.log(t('installConsentNone'));
      return { picked: [], found: [] };
    }
    found.forEach((a, i) => console.log(`  ${i + 1}. ${a.name.padEnd(12)} ${a.configPath}`));
    for (;;) {
      const picked = parseAdapterChoice(await ask(t('installConsentPrompt')), found);
      if (picked) return { picked, found: found.map((a) => a.id) };
    }
  }

  const installer = await import('../src/installer.mjs');
  const { loadConfig, saveConfig, getApiKey, saveApiKey, maskKey, availableProviders } = await import('../src/config.mjs');
  const { verifyKey } = await import('../src/deepseek.mjs');
  const { LANGUAGES, FIRE_LEVELS, allPersonas, resolvePersona } = await import('../src/catalog.mjs');
  const {
    resolveUiLocale,
    systemUiLocale,
    localize,
    formatNumber,
    formatUSD,
    formatDate,
    UI_LOCALES,
    UI_LOCALE_NAMES,
    SLANGS,
    resolveSpanish,
  } = await import('../src/i18n/index.mjs');
  const { createCliT } = await import('../src/i18n/cli.mjs');

  const getLocale = () => {
    try {
      return resolveUiLocale(loadConfig());
    } catch {
      return systemUiLocale();
    }
  };
  let locale = getLocale();
  let t = createCliT(locale);
  const loc = (o) => localize(o, locale);

  switch (cmd) {
    case 'install': {
      console.log(t('installHeader'));
      const keyArg = opt(args, 'key') || '';
      const adapters = opt(args, 'adapters');
      const firstInstall = !loadConfig().installedAt;
      // ask before wiring anything into the user's agents; scripts (no TTY, --yes, --adapters) keep the old behaviour
      let chosen = adapters ? adapters.split(',').map((s) => s.trim()) : null;
      let offered = [];
      if (!chosen && process.stdin.isTTY && !flag(args, 'yes') && !flag(args, 'non-interactive')) {
        ({ picked: chosen, found: offered } = await chooseAdapters());
      }
      const summary = await installer.install({
        dev: flag(args, 'dev'),
        autostart: !flag(args, 'no-autostart'),
        start: !flag(args, 'no-start'),
        apiKey: '',
        adapters: chosen,
        log: (m) => console.log('  · ' + m),
      });
      console.log('');
      for (const a of summary.adapters) {
        const stuck = a.installed && a.connected === false;
        const state = stuck ? t('adapterAlmostWired') : a.installed ? t('adapterWired') : a.error ? a.error : t('adapterNotFound');
        const shown = !a.installed && !a.error && offered.includes(a.id) ? t('installConsentSkipped') : state;
        console.log(`  ${stuck ? '⚠️ ' : a.installed ? '✅' : a.error ? '❌' : '➖'} ${a.name.padEnd(12)} ${shown}${a.installed && a.file ? `  ${a.file}` : ''}`);
      }
      console.log(t('installUndoHeader'));
      console.log(t('installUndoPause'));
      console.log(t('installUndoUninstall', { dir: (await import('../src/paths.mjs')).fpPaths().backups }));
      const url = summary.daemon?.port ? `http://127.0.0.1:${summary.daemon.port}/` : '';
      if (url) console.log(`\n  🛩️  ${t('dashboardLabel')}: ${url}`);
      for (const n of summary.notes) console.log(`\n  ⚠️  ${n}`);

      const interactive = process.stdin.isTTY && !flag(args, 'no-key-prompt');
      let key = keyArg;
      if (!key && interactive && !availableProviders().length && loadConfig().provider === 'deepseek') {
        // a DeepSeek key may already be on this machine (e.g. set up for Codex); offer it, never take it silently
        const { detectKeys, detectedKey } = await import('../src/config.mjs');
        for (const d of detectKeys()) {
          if (yes(await ask(t('installFoundKey', { source: d.source, masked: d.masked })), true)) {
            key = detectedKey(d.source);
            break;
          }
        }
        if (!key) {
          console.log(t('installNeedKey'));
          key = await ask(t('installPasteOrOpen'));
          if (!key) {
            await openUrl('https://platform.deepseek.com/api_keys');
            key = await ask(t('installPasteAfterOpen'));
          }
        }
      }
      if (key) await setKey(key);

      if (interactive && !flag(args, 'no-extension-prompt')) {
        const want = yes(await ask(t('installBrowserPrompt')), false);
        if (want) extensionHelp(installer.openExtensionSetup());
      }

      if (!availableProviders().length) {
        console.log(t('installNoKeyYet', { target: url || 'fuckpilot open' }));
        if (url && interactive && !flag(args, 'no-open')) await openUrl(url);
      } else if (firstInstall && url && interactive && !flag(args, 'no-open')) {
        await openUrl(url);
      }
      console.log(t('installDone'));
      break;
    }
    case 'extension': {
      // the browser extension cannot be installed silently; open everything needed for the two clicks
      const r = flag(args, 'print') ? installer.openExtensionSetup({ dryRun: true }) : installer.openExtensionSetup();
      if (!r.ok) {
        console.log(t('extensionMissing'));
        process.exitCode = 1;
        break;
      }
      extensionHelp(r);
      break;
    }
    case 'uninstall': {
      const r = await installer.uninstall({ purge: flag(args, 'purge'), desktop: flag(args, 'desktop') });
      for (const a of r.adapters) {
        console.log(`  ${a.changed ? '🧹' : '➖'} ${a.id}${a.file ? `  ${a.file}` : ''}${a.error ? `  ${a.error}` : ''}`);
      }
      console.log(r.purged ? t('uninstallPurged') : t('uninstallKept'));
      break;
    }
    case 'key':
    case 'setup': {
      const { detectKeys, detectedKey } = await import('../src/config.mjs');
      let key = args[0] && !args[0].startsWith('--') ? args[0] : '';
      if (!key && flag(args, 'detected')) {
        // adopt a DeepSeek key that is already in this machine's environment, e.g. the one set up for Codex
        const found = detectKeys();
        const source = opt(args, 'detected') || found[0]?.source;
        key = source ? detectedKey(source) : '';
        if (!key) {
          console.log(t('keyNotFoundEnv'));
          process.exitCode = 1;
          break;
        }
        console.log(`  ${t('keyUsingSource', { source })}`);
      }
      if (!key) key = await ask(t('keyPrompt'));
      await setKey(key);
      break;
    }
    case 'start': {
      const r = await installer.startDaemon(currentScript());
      console.log(r.port ? `🛩️  http://127.0.0.1:${r.port}/ (pid ${r.pid})` : `❌ ${r.error}`);
      break;
    }
    case 'stop': {
      const r = await installer.stopDaemon({ forGood: true });
      console.log(r.stopped ? t('daemonStopped') : t('daemonNotRunning'));
      break;
    }
    case 'restart': {
      await installer.stopDaemon();
      const r = await installer.startDaemon(currentScript());
      console.log(r.port ? `🛩️  http://127.0.0.1:${r.port}/ (pid ${r.pid})` : `❌ ${r.error}`);
      break;
    }
    case 'open': {
      let info = installer.daemonInfo();
      if (!info) info = await installer.startDaemon(currentScript());
      const url = `http://127.0.0.1:${info.port}/`;
      console.log(url);
      if (!flag(args, 'print')) await openUrl(url);
      break;
    }
    case 'daemon': {
      const { startServer } = await import('../src/daemon/server.mjs');
      await startServer({ quiet: flag(args, 'quiet') });
      break;
    }
    case 'status': {
      const { adapterStatus } = await import('../src/adapters/index.mjs');
      const { currentCodexApproval, codexStep } = await import('../src/codex-approval.mjs');
      const { readState } = await import('../src/store.mjs');
      const { blockedResult } = await import('../src/blockers.mjs');
      const { activeJudgeQuota, judgeQuotaKey } = await import('../src/guard.mjs');
      const c = loadConfig();
      const [route] = availableProviders(c);
      const k = getApiKey(route?.provider || c.provider);
      const info = installer.daemonInfo();
      console.log(
        `FuckPilot ${c.enabled ? t('stateRoasting') : t('statePaused')}  ${t('labelFire')} ${formatNumber(c.fireLevel, locale)}/${formatNumber(5, locale)}  ${t('labelPersona')} ${loc(resolvePersona(c.persona).name)}  ${t('labelLanguage')} ${c.language}  ${t('labelUi')} ${c.uiLanguage}  ${t('labelPrivacy')} ${c.privacy}  ${t('labelJudge')} ${c.judgeMode}  ${t('labelBudget')} ${formatUSD(c.dailyBudgetUSD, locale)}`
      );
      if (c.installedAt) {
        console.log(`${t('labelInstalledAt')}: ${formatDate(c.installedAt, locale, { dateStyle: 'medium' })}`);
      }
      console.log(`${route?.provider || c.provider} · ${route?.model || c.model} · ${t('labelApiKey')}: ${k.key ? `${maskKey(k.key)} (${k.source})` : route ? t('apiKeyOptional') : t('apiKeyMissing')}`);
      console.log(`${t('labelDaemon')}: ${info ? `http://127.0.0.1:${info.port}/ (pid ${info.pid})` : t('daemonNotRunningBadge')}`);
      const st = readState();
      const { muteSummary } = await import('../src/mute.mjs');
      const mutes = muteSummary(c, st);
      await currentCodexApproval();
      for (const a of adapterStatus()) {
        if (a.kind === 'browser') continue;
        const paused = a.installed && mutes.pausedAgents.includes(a.id);
        const state = a.installed
          ? t(a.connected ? 'adapterWired' : 'adapterAlmostWired') + (paused ? ` · ⚪ ${t('statusAgentPaused')}` : '')
          : a.present
            ? t('adapterFoundNotWired')
            : t('adapterNotInstalled');
        console.log(`  ${paused ? '⏸️ ' : a.connected ? '✅' : a.present || a.installed ? '⚠️ ' : '➖'} ${a.name.padEnd(12)} ${state}  ${a.configPath}`);
        if (a.installed && !a.connected) console.log(`     ${codexStep(a.approval?.state, t)}`);
      }
      if (mutes.mutedSessions.length) {
        console.log(t('statusMutedSessions'));
        for (const m of mutes.mutedSessions) console.log(`  ⏸️  ${m.adapter} · ${m.sessionId}`);
      }
      console.log(c.enabled ? t('statusHowToPause') : t('statusHowToResume'));
      // turns the judge never looked at are not passes; say how many and the latest reason
      // outages only: a turn a local rule passed is not news here (`fuckpilot acceptance` still reports it)
      const unrev = Object.values(st.sessions || {}).filter((s) => s.review?.state === 'unreviewed' && s.review.kind !== 'not_judged');
      if (unrev.length) {
        const { unreviewedMessage } = await import('../src/review.mjs');
        const last = unrev.sort((a, b) => (b.review.at || 0) - (a.review.at || 0))[0];
        console.log(`  ⚠️  ${unrev.length} · ${unreviewedMessage(last.review.kind, c.language, { strict: c.unreviewedPolicy === 'strict' })}`);
      }
      const quota = activeJudgeQuota(st, judgeQuotaKey(route || c, k.key));
      if (quota) console.log('  · ' + blockedResult({ blocker: quota }, locale).guidance);
      for (const s of Object.values(st.sessions)) {
        for (const blocker of s.blocks || []) console.log('  · ' + (s.agentName || s.adapter) + ' · ' + blockedResult({ blocker }, locale).guidance);
      }
      break;
    }
    case 'diagnose': {
      // Voluntary diagnostics: preview always, save with --out, upload only with --send plus a typed yes.
      const diag = await import('../src/diagnostics.mjs');
      const report = await diag.buildDiagnosticReport({ note: opt(args, 'note') || '', locale });
      const text = JSON.stringify(report, null, 2);
      console.log(t('diagCliIntro'));
      console.log(text);
      const out = opt(args, 'out');
      if (out) {
        const fs = await import('node:fs');
        fs.writeFileSync(out, text + '\n');
        console.log(t('diagCliSaved', { file: out }));
      }
      if (!flag(args, 'send')) break;
      if (!process.stdin.isTTY) { console.log(t('diagCliNeedsTty')); process.exitCode = 1; break; }
      let host = '';
      try { host = new URL(diag.diagnosticsEndpoint()).host; } catch {}
      const kb = (Buffer.byteLength(JSON.stringify(report)) / 1024).toFixed(1);
      if (!yes(await ask(t('diagCliConfirm', { kb, host })), false)) { console.log(t('diagCliNotSent')); break; }
      const { VERSION } = await import('../src/daemon/snapshot.mjs');
      const r = await diag.sendDiagnosticReport(report, { version: VERSION });
      if (r.ok) console.log(t(r.duplicate ? 'diagCliSentDuplicate' : 'diagCliSent', { id: r.id }));
      else { console.log(t('diagCliFailed', { code: r.code })); process.exitCode = 1; }
      break;
    }
    case 'acceptance': {
      // Exit 0 only when the last hand-back was reviewed and passed. Unreviewed is never a pass.
      const { readState } = await import('../src/store.mjs');
      const { acceptanceOf } = await import('../src/review.mjs');
      const st = readState();
      const want = (() => { const i = args.indexOf('--session'); return i >= 0 ? args[i + 1] : ''; })();
      const entries = Object.entries(st.sessions || {})
        .filter(([key]) => !want || key.endsWith(`:${want}`) || key === want)
        .sort((a, b) => (b[1].review?.at || b[1].lastSeen || 0) - (a[1].review?.at || a[1].lastSeen || 0));
      const [key, session] = entries[0] || [];
      const out = { session: key || null, ...acceptanceOf(session), policy: loadConfig().unreviewedPolicy, unreviewedTurns: st.counters?.unreviewed || 0 };
      if (args.includes('--json')) console.log(JSON.stringify(out));
      else console.log(`${out.session || '-'} · ${out.state}${out.kind ? ` (${out.kind})` : ''}`);
      process.exitCode = out.state === 'accepted' ? 0 : out.state === 'rejected' ? 1 : out.state === 'unreviewed' ? 2 : 3;
      break;
    }
    case 'doctor': {
      const { runDoctor } = await import('../src/doctor.mjs');
      const jsonOut = flag(args, 'json');
      const report = await runDoctor({ verifyRemote: !jsonOut && availableProviders().length > 0 });
      if (jsonOut) {
        console.log(JSON.stringify(report, null, 2));
        if (!report.ok) process.exitCode = 1;
        break;
      }
      const c = loadConfig();
      const [route] = availableProviders(c);
      const k = getApiKey(route?.provider || c.provider);
      console.log(
        t('doctorHeader', {
          version: report.version,
          nodeVersion: report.nodeVersion,
          configVersion: report.configVersion ?? t('configInvalidLabel'),
        })
      );
      console.log(
        `${c.enabled ? t('stateRoasting') : t('statePaused')}  ${t('labelFire')} ${formatNumber(c.fireLevel, locale)}/${formatNumber(5, locale)}  ${t('labelPersona')} ${loc(resolvePersona(c.persona).name)}  ${t('labelLanguage')} ${c.language}  ${t('labelUi')} ${c.uiLanguage}  ${t('labelPrivacy')} ${c.privacy}  ${t('labelBudget')} ${formatUSD(c.dailyBudgetUSD, locale)}`
      );
      if (c.installedAt) {
        console.log(`${t('labelInstalledAt')}: ${formatDate(c.installedAt, locale, { dateStyle: 'medium' })}`);
      }
      console.log(`${route?.provider || c.provider} · ${route?.model || c.model} · ${t('labelApiKey')}: ${k.key ? `${maskKey(k.key)} (${k.source})` : route ? t('apiKeyOptional') : t('apiKeyMissing')}`);
      console.log(
        `${t('labelDaemon')}: ${report.daemon.running ? `http://127.0.0.1:${report.daemon.port}/ (pid ${report.daemon.pid})` : t('daemonNotRunningBadge')}`
      );
      console.log(
        `${t('doctorRuntimeLabel')}: ${report.bundledRuntime.present ? report.bundledRuntime.path : t('systemNodeLabel')}`
      );
      console.log(
        `${t('doctorTtsLabel')}: ${report.tts?.available ? `${report.tts.backend} (${report.tts.enabled ? t('ttsOn') : t('ttsOff')})` : t('noSystemTts')}`
      );
      console.log(
        t('doctorWorkshopSummary', {
          packs: formatNumber(report.workshop?.installedCount ?? 0, locale),
          enabled: formatNumber(report.webhooks?.enabled ?? 0, locale),
          total: formatNumber(report.webhooks?.total ?? 0, locale),
          redaction: report.redactionSelfTest?.ok ? '✅' : '❌',
        })
      );
      for (const a of report.adapters) {
        if (a.kind === 'browser') continue;
        const badge = a.installed ? (a.valid === false ? '❌' : a.connected ? '✅' : '⚠️ ') : a.present ? '⚠️ ' : '➖';
        const state = a.installed
          ? a.valid === false
            ? t('adapterInvalidHook')
            : t(a.connected ? 'adapterWired' : 'adapterAlmostWired')
          : a.present
            ? t('adapterFoundNotWired')
            : t('adapterNotInstalled');
        console.log(`  ${badge} ${a.name.padEnd(12)} ${state}  ${a.configPath}`);
        const step = report.issues.find((i) => i.code === 'codex_not_approved' && i.adapter === a.id);
        if (step) console.log(`     ${step.message}`);
      }
      for (const issue of report.issues) {
        if (issue.severity === 'error') console.log(`  ❌ [${issue.code}] ${issue.message}`);
      }
      if (!report.ok) process.exitCode = 1;
      if (report.issues.length) console.log(`  · ${t('doctorRepairHint', { count: report.issues.length })}`);
      break;
    }
    case 'repair': {
      const { planRepairs, applyRepairs, rollbackRepair, publicRepairItem } = await import('../src/repair.mjs');
      const jsonOut = flag(args, 'json');
      const remote = !flag(args, 'no-remote');
      if (flag(args, 'undo')) {
        const undoId = opt(args, 'undo') || null;
        const r = await rollbackRepair({ journalId: undoId, verifyRemote: remote });
        if (jsonOut) {
          console.log(JSON.stringify(r, null, 2));
          process.exitCode = r.ok ? 0 : 1;
          break;
        }
        console.log(`${r.ok ? '✅' : '⚠️'} ${r.message}`);
        if (r.verification) {
          console.log(r.verification.ok ? t('repairCliVerifiedOk') : t('repairCliVerifiedFail', { count: r.verification.issues.length }));
        }
        process.exitCode = r.ok ? 0 : 1;
        break;
      }
      const plan = await planRepairs({ verifyRemote: remote });
      if (jsonOut) {
        console.log(JSON.stringify({ ...plan, doctor: undefined, items: plan.items.map(publicRepairItem) }, null, 2));
        break;
      }
      console.log(`🔧 ${plan.summary}`);
      for (const item of plan.items) {
        const badge = item.fixable ? (item.requiresConfirm ? '⚠️ ' : '🛠️ ') : '•';
        console.log(`  ${badge} ${item.title}`);
        if (item.detail) console.log(`      ${item.detail}`);
        for (const line of item.impact || []) console.log(`      → ${line}`);
        if (item.riskNote) console.log(`      ⚠ ${item.riskNote}`);
      }
      const fixable = plan.items.filter((i) => i.fixable);
      if (!fixable.length) break;
      const risky = fixable.filter((i) => i.requiresConfirm);
      let confirm = flag(args, 'yes');
      let ids = fixable.map((i) => i.id);
      if (risky.length && !confirm) {
        if (process.stdin.isTTY) {
          console.log(t('repairCliConfirmRisk'));
          for (const r of risky) console.log(`  ⚠ ${r.title}: ${r.riskNote}`);
          const ok = yes(await ask(t('repairCliConfirmPrompt')), false);
          if (ok) confirm = true;
          else {
            ids = fixable.filter((i) => !i.requiresConfirm).map((i) => i.id);
            console.log(t('repairCliSkippedRisky', { count: risky.length }));
          }
        } else {
          ids = fixable.filter((i) => !i.requiresConfirm).map((i) => i.id);
          console.log(t('repairCliSkippedRisky', { count: risky.length }));
        }
        if (!ids.length) break;
      }
      const r = await applyRepairs({ ids, confirm, verifyRemote: remote });
      if (!r.ok && r.code === 'confirmation_required') {
        console.log(r.message);
        break;
      }
      for (const x of r.results) console.log(`  ${x.ok ? '✅' : '❌'} ${x.title} — ${x.message}`);
      console.log(r.message);
      if (r.verification) {
        console.log(r.verification.ok ? t('repairCliVerifiedOk') : t('repairCliVerifiedFail', { count: r.verification.issues.length }));
      }
      if (r.rollbackAvailable) console.log(`  ↩︎ ${t('repairCliUndoHint', { id: r.journalId })}`);
      if (!r.verification?.ok) process.exitCode = 1;
      break;
    }
    case 'quickstart': {
      const { applyQuickSetup } = await import('../src/setup.mjs');
      const r = await applyQuickSetup({ locale, verifyRemote: !flag(args, 'no-remote') });
      if (flag(args, 'json')) {
        console.log(JSON.stringify({
          ok: r.ok, applied: r.applied, journalId: r.journalId, rollbackAvailable: r.rollbackAvailable,
          doctorOk: r.verification?.ok, issues: r.verification?.issues?.length ?? 0, message: r.message,
        }, null, 2));
        if (!r.ok) process.exitCode = 1;
        break;
      }
      console.log(`🚀 ${t('quickstartCliPreset')}`);
      for (const a of r.applied.wired) console.log(`  ✅ ${a.name}`);
      console.log(`${r.verification.ok ? '✅' : '⚠️'} ${r.message}`);
      if (r.journalId) console.log(`  ↩︎ ${t('repairCliUndoHint', { id: r.journalId })}`);
      if (!r.ok) process.exitCode = 1;
      break;
    }
    case 'stats': {
      const { readRecords, computeStats } = await import('../src/store.mjs');
      const s = computeStats(readRecords());
      console.log(
        t('statsSummary', {
          delivered: formatNumber(s.totals.delivered, locale),
          judged: formatNumber(s.totals.judged, locale),
          chars: formatNumber(s.totals.charsSaved, locale),
          minutes: formatNumber(s.totals.minutesSaved, locale),
        })
      );
      s.leaderboard.slice(0, 5).forEach((b, i) => {
        console.log(
          `  #${i + 1} ${b.agent}  ${t('labelRoastedCount')} ${formatNumber(b.roasts, locale)}  ${t('labelDumbRate')} ${formatNumber(Math.round(b.dumbRate * 100), locale)}%`
        );
      });
      if (s.best) console.log(`\n${t('bestRoastSoFar')}:\n${s.best.roast}`);
      break;
    }
    case 'anger': {
      const sub = args[0] || 'status';
      const { readState, updateState } = await import('../src/store.mjs');
      const { currentAngerSummary, PATIENCE_PROFILES } = await import('../src/anger.mjs');
      const { loadVoiceProfile } = await import('../src/voice.mjs');
      if (sub === 'on') {
        saveConfig({ angerMode: 'progressive' });
        console.log(t('angerOn'));
      } else if (sub === 'off') {
        saveConfig({ angerMode: 'fixed' });
        console.log(t('angerOff'));
      } else if (sub === 'reset') {
        const now = Date.now();
        updateState((state) => {
          for (const s of Object.values(state.sessions || {})) {
            if (s && typeof s === 'object') {
              s.anger = 0;
              s.angerUpdatedAt = now;
            }
          }
        });
        console.log(t('angerReset'));
      } else if (sub === 'status') {
        const c = loadConfig();
        const vp = loadVoiceProfile();
        const patience = vp?.patience || 'normal';
        const summary = currentAngerSummary(readState(), { patience, ceiling: c.fireLevel });
        console.log(
          t('angerStatus', {
            mode: c.angerMode,
            level: formatNumber(summary.level, locale),
            stage: loc(summary.stage.label),
            fire: formatNumber(summary.fireLevel, locale),
            ceiling: formatNumber(c.fireLevel, locale),
            patience: loc(PATIENCE_PROFILES[patience]),
          })
        );
        for (const s of summary.sessions.slice(0, 5)) {
          console.log(`  · ${(s.agentName || s.adapter || s.key).padEnd(18)} ${formatNumber(s.level, locale)}%`);
        }
      } else {
        console.log('fuckpilot anger [on|off|reset|status]');
        process.exitCode = 1;
      }
      break;
    }
    case 'stubborn': {
      const sub = args[0] || 'status';
      const { readRecords } = await import('../src/store.mjs');
      const { STUBBORN_PATTERNS, stubbornStats } = await import('../src/stubborn.mjs');
      if (sub === 'on') {
        saveConfig({ stubbornDetector: true });
        console.log(t('stubbornOn'));
      } else if (sub === 'off') {
        saveConfig({ stubbornDetector: false });
        console.log(t('stubbornOff'));
      } else if (sub === 'status') {
        const c = loadConfig();
        const stats = stubbornStats(readRecords());
        console.log(
          t('stubbornStatus', {
            state: c.stubbornDetector !== false ? t('toggleOn') : t('toggleOff'),
            hits: formatNumber(stats.totalHits, locale),
          })
        );
        for (const p of STUBBORN_PATTERNS) {
          const hits = stats.byPattern[p.id] || 0;
          console.log(`  · ${p.id.padEnd(20)} ${loc(p.name)}  (${formatNumber(hits, locale)})`);
        }
      } else {
        console.log('fuckpilot stubborn [on|off|status]');
        process.exitCode = 1;
      }
      break;
    }
    case 'voice': {
      const sub = args[0] || 'status';
      const {
        loadVoiceProfile,
        deleteVoiceProfile,
        parseImportedRants,
        scanLocalRantCandidates,
        learnVoiceProfile,
        formatVoicePromptSection,
        resetVoiceEvolution,
        TRIGGER_LABELS,
      } = await import('../src/voice.mjs');
      const { PATIENCE_PROFILES } = await import('../src/anger.mjs');
      if (sub === 'status') {
        const p = loadVoiceProfile();
        if (!p) {
          console.log(t('voiceNone'));
          break;
        }
        console.log(t('voiceProfileHeader', { source: p.source, count: formatNumber(p.sampleCount, locale) }));
        console.log(`  ${t('labelPatience')}: ${loc(PATIENCE_PROFILES[p.patience])}`);
        if (p.tone) console.log(`  ${t('labelTone')}: ${p.tone}`);
        if (p.catchphrases?.length) console.log(`  ${t('labelCatchphrases')}: ${p.catchphrases.join('、')}`);
        if (p.habits?.length) console.log(`  ${t('labelHabits')}: ${p.habits.join('；')}`);
        if (p.avoid?.length) console.log(`  ${t('labelAvoid')}: ${p.avoid.join('；')}`);
      } else if (sub === 'import') {
        const fs = await import('node:fs');
        const path = await import('node:path');
        const file = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!file) {
          console.log('fuckpilot voice import <file>');
          process.exitCode = 1;
          break;
        }
        let raw;
        try {
          raw = fs.readFileSync(path.resolve(file), 'utf8');
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
          break;
        }
        const samples = parseImportedRants(raw);
        if (!samples.length) {
          console.log(t('voiceNoSamples'));
          process.exitCode = 1;
          break;
        }
        const { profile, usedLLM } = await learnVoiceProfile({
          samples,
          config: loadConfig(),
          apiKey: getApiKey().key,
          useLLM: !flag(args, 'no-llm'),
        });
        saveConfig({ persona: 'personal' });
        console.log(
          t('voiceLearned', {
            count: formatNumber(profile.sampleCount, locale),
            method: usedLLM ? t('voiceMethodLlm') : t('voiceMethodHeuristic'),
          })
        );
        if (profile.catchphrases?.length) console.log(`  ${t('labelCatchphrases')}: ${profile.catchphrases.join('、')}`);
      } else if (sub === 'scan') {
        const candidates = scanLocalRantCandidates();
        if (!candidates.length) {
          console.log(t('voiceScanNone'));
          break;
        }
        console.log(t('voiceScanFound', { count: formatNumber(candidates.length, locale) }));
        candidates.forEach((c, i) => console.log(`  ${String(i + 1).padStart(2)}. [${c.source}] ${c.text}`));
      } else if (sub === 'clear') {
        const { DEFAULT_PERSONA } = await import('../src/catalog.mjs');
        deleteVoiceProfile();
        if (loadConfig().persona === 'personal') saveConfig({ persona: DEFAULT_PERSONA });
        console.log(t('voiceCleared'));
      } else if (sub === 'evolve') {
        const evoSub = args[1] || 'status';
        if (evoSub === 'on') {
          saveConfig({ voiceEvolution: true });
          console.log(t('voiceEvolveOn'));
        } else if (evoSub === 'off') {
          saveConfig({ voiceEvolution: false });
          console.log(t('voiceEvolveOff'));
        } else if (evoSub === 'reset') {
          const { DEFAULT_PERSONA } = await import('../src/catalog.mjs');
          const res = resetVoiceEvolution();
          if (!loadVoiceProfile() && loadConfig().persona === 'personal') saveConfig({ persona: DEFAULT_PERSONA });
          if (res.reset) {
            console.log(res.deleted ? t('voiceEvolveResetDeleted') : t('voiceEvolveResetPreserved'));
          } else {
            console.log(t('voiceEvolveResetEmpty'));
          }
        } else if (evoSub === 'status') {
          const c = loadConfig();
          const p = loadVoiceProfile();
          const evo = p?.evolution;
          console.log(
            t('voiceEvolveHeader', { state: c.voiceEvolution === true ? t('toggleOn') : t('toggleOff') }) +
              (evo
                ? t('voiceEvolveStage', {
                    stage: formatNumber(evo.stage, locale),
                    observed: formatNumber(evo.observedPrompts, locale),
                    rants: formatNumber(evo.observedRants, locale),
                  })
                : '')
          );
          if (!evo || evo.observedPrompts === 0) {
            console.log(t('voiceEvolveEmpty'));
          } else {
            const swears = Object.entries(evo.swears || {}).slice(0, 6).map(([k, n]) => `${k}(${n})`);
            const catches = Object.entries(evo.catchphrases || {}).slice(0, 6).map(([k, n]) => `${k}(${n})`);
            const triggers = Object.entries(evo.triggers || {})
              .slice(0, 6)
              .map(([k, n]) => `${loc(TRIGGER_LABELS[k]) || k}(${n})`);
            console.log(`  ${t('labelSwears')}: ${swears.length ? swears.join(', ') : '-'}`);
            console.log(`  ${t('labelCatchphrases')}: ${catches.length ? catches.join(', ') : '-'}`);
            console.log(`  ${t('labelTriggers')}: ${triggers.length ? triggers.join(', ') : '-'}`);
            console.log(
              `  ${t('labelLengthStyle')}: ${evo.lengthStats?.style || 'short'} (${t('labelAvg')} ${formatNumber(evo.lengthStats?.avgChars || 0, locale)})`
            );
            const agents = Object.entries(evo.agentTolerance || {});
            if (agents.length) {
              console.log(`  ${t('labelPerAgentTolerance')}:`);
              for (const [ag, tol] of agents) {
                console.log(
                  t('voiceAgentToleranceRow', {
                    agent: ag,
                    patience: loc(PATIENCE_PROFILES[tol.patience]) || tol.patience,
                    turns: formatNumber(tol.turns, locale),
                    rants: formatNumber(tol.rants, locale),
                    abandons: formatNumber(tol.abandons, locale),
                  })
                );
              }
            } else {
              console.log(`  ${t('labelPerAgentTolerance')}: -`);
            }
            console.log(
              `  ${t('labelAbandonmentThreshold')}: ` +
                (evo.abandonment?.events > 0
                  ? t('voiceAbandonStats', {
                      avg: formatNumber(evo.abandonment.avgTurnsBeforeQuit, locale),
                      events: formatNumber(evo.abandonment.events, locale),
                    })
                  : t('voiceAbandonNone'))
            );
          }
        } else {
          console.log('fuckpilot voice evolve [on|off|status|reset]');
          process.exitCode = 1;
        }
      } else if (sub === 'preview') {
        const p = loadVoiceProfile();
        const section = formatVoicePromptSection(p);
        if (!section) {
          console.log(t('voicePreviewNone'));
        } else {
          console.log(section);
        }
      } else {
        console.log('fuckpilot voice [status|import <file>|scan|clear|evolve [on|off|status|reset]|preview]');
        process.exitCode = 1;
      }
      break;
    }
    case 'report': {
      const { readRecords, computeDailyReport } = await import('../src/store.mjs');
      const { crimeName } = await import('../src/lang.mjs');
      const dateArg = opt(args, 'date');
      if (dateArg) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateArg)) {
          console.log(t('reportBadDateFormat'));
          process.exitCode = 1;
          break;
        }
        const [y, m, d] = dateArg.split('-').map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d));
        if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
          console.log(t('reportInvalidDate'));
          process.exitCode = 1;
          break;
        }
      }
      const r = computeDailyReport(readRecords(), dateArg ? { date: dateArg } : {});
      console.log(t('reportHeader', { date: r.date }));
      console.log(
        t('reportSummary', {
          roasts: formatNumber(r.roasts, locale),
          delivered: formatNumber(r.delivered, locale),
          passes: formatNumber(r.passes, locale),
          judged: formatNumber(r.judged, locale),
          chars: formatNumber(r.charsSaved, locale),
          minutes: formatNumber(r.minutesSaved, locale),
        })
      );
      for (const a of r.agents) {
        const crime = a.topCrime ? crimeName(a.topCrime, t('crimeLangCode')) : '-';
        console.log(
          t('reportAgentRow', {
            name: a.name.padEnd(16),
            roasts: formatNumber(a.roasts, locale),
            pct: formatNumber(a.pct, locale),
            crime,
          })
        );
      }
      if (r.bestRoast) console.log(`${t('reportBestRoast', { agent: r.bestRoast.agent })}\n${r.bestRoast.roast}`);
      break;
    }
    case 'on':
    case 'off': {
      const { setMute, findSessionKey } = await import('../src/mute.mjs');
      const { HOOK_ADAPTERS } = await import('../src/adapters/index.mjs');
      const { ADAPTER_NAMES } = await import('../src/catalog.mjs');
      const agentId = opt(args, 'agent');
      const sessionId = opt(args, 'session');
      const known = Object.keys(loadConfig().adapters);
      if (agentId && !known.includes(agentId)) {
        console.log(t('cliAgentUnknown', { id: agentId, ids: known.join(', ') }));
        process.exitCode = 1;
        break;
      }
      if (sessionId) {
        const sessionKey = findSessionKey(sessionId, { adapterId: agentId });
        if (!sessionKey) {
          console.log(t('cliSessionUnknown', { session: sessionId }));
          process.exitCode = 1;
          break;
        }
        setMute({ action: cmd, scope: 'session', adapterId: sessionKey.split(':')[0], sessionKey });
        console.log(t(cmd === 'off' ? 'cliSessionPaused' : 'cliSessionResumed', { session: sessionId }));
      } else if (agentId) {
        setMute({ action: cmd, scope: 'agent', adapterId: agentId });
        const agent = ADAPTER_NAMES[agentId] || HOOK_ADAPTERS[agentId]?.name || agentId;
        console.log(t(cmd === 'off' ? 'cliAgentPaused' : 'cliAgentResumed', { agent, id: agentId }));
      } else {
        saveConfig({ enabled: cmd === 'on' });
        console.log(cmd === 'on' ? t('statusOn') : t('statusOff'));
      }
      break;
    }
    case 'fire': {
      const n = Number(args[0]);
      if (!FIRE_LEVELS[n]) {
        console.log('fuckpilot fire <1-5>');
        break;
      }
      saveConfig({ fireLevel: n });
      console.log(`🔥 ${t('labelFire')} ${formatNumber(n, locale)}/${formatNumber(5, locale)} ${loc(FIRE_LEVELS[n].name)}`);
      break;
    }
    case 'persona': {
      const personas = allPersonas();
      if (!personas[args[0]]) {
        for (const [id, p] of Object.entries(personas)) {
          console.log(`  ${id.padEnd(22)} ${loc(p.name)} — ${loc(p.tagline)}`);
        }
        break;
      }
      saveConfig({ persona: args[0] });
      console.log(`🎭 ${loc(personas[args[0]].name)}`);
      break;
    }
    case 'moments': {
      const { readRecords, readState, isCountedRoast } = await import('../src/store.mjs');
      const { buildShareCards, renderMomentsMarkdown } = await import('../src/share.mjs');
      const rawLimit = Number(opt(args, 'limit'));
      const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.round(rawLimit)) : 5;
      const rawFilter = opt(args, 'filter') || 'all';
      const filter = ['all', 'pinned', 'stubborn'].includes(rawFilter) ? rawFilter : 'all';
      const records = readRecords();
      const cards = buildShareCards(records.filter(isCountedRoast), { limit, pinnedIds: readState().pinnedMoments, filter, contextRecords: records });
      if (flag(args, 'md')) {
        console.log(renderMomentsMarkdown(cards, { lang: t('momentsMarkdownLang') }).trimEnd());
        break;
      }
      if (!cards.length) {
        console.log(t('momentsNone'));
        break;
      }
      for (const c of cards) {
        const pinMark = c.pinned ? ' ⭐' : '';
        console.log(`${c.tag} · ${c.agentName}${pinMark}  (${loc(c.wastedLabel)})`);
        if (c.agentQuote) console.log(`  AI: ${c.agentQuote}`);
        console.log(`  🔥 ${c.roast}`);
      }
      break;
    }
    case 'dossier': {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const { dossierSummary, findDossierSubject } = await import('../src/dossier.mjs');
      const badgeKey = { clean: 'dossierBadgeClean', first: 'dossierBadgeFirst', record: 'dossierBadgeRecord', habitual: 'dossierBadgeHabitual' };
      const catKeys = {
        fake_done: 'dossierCatFakeDone',
        scope_cut: 'dossierCatScopeCut',
        manual_handoff: 'dossierCatManualHandoff',
        futile_retry: 'dossierCatFutileRetry',
        architecture_rot: 'dossierCatArchitectureRot',
      };
      const catLabel = (id) => t(catKeys[id] || 'dossierTopNone');
      const positional = [];
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--export') { i++; continue; }
        if (a.startsWith('--')) continue;
        positional.push(a);
      }
      const query = positional.join(' ').trim();
      const wantJson = flag(args, 'json');
      const exportFile = opt(args, 'export');
      const dossier = dossierSummary();
      const subject = query ? findDossierSubject(dossier, query) : null;
      if (query && !subject) {
        if (wantJson) console.log(JSON.stringify({ ok: false, error: 'dossier_subject_not_found', query }));
        else console.log(t('dossierNotFound', { query }));
        process.exitCode = 1;
        break;
      }
      const scoped = subject ? { ...dossier, subjects: [subject] } : dossier;
      if (exportFile) {
        const out = path.resolve(exportFile);
        fs.mkdirSync(path.dirname(out), { recursive: true });
        fs.writeFileSync(out, JSON.stringify(scoped, null, 2));
        console.log(t('dossierExported', { file: out }));
      }
      if (wantJson) {
        console.log(JSON.stringify(scoped, null, 2));
      } else if (!subject) {
        if (!dossier.subjects.length) {
          console.log(t('dossierNone'));
        } else {
          console.log(t('dossierHeader', { subjects: formatNumber(dossier.subjects.length, locale), offenses: formatNumber(dossier.totalOffenses, locale) }));
          for (const s of dossier.subjects) {
            const topRow = s.topCategory ? s.categories.find((c) => c.id === s.topCategory) : null;
            const top = topRow ? `${catLabel(topRow.id)} ${topRow.score}` : t('dossierTopNone');
            console.log(t('dossierSubjectRow', {
              badge: t(badgeKey[s.status]),
              subject: s.key,
              offenses: formatNumber(s.offenses, locale),
              top,
            }));
          }
          console.log(t('dossierDisclaimer'));
        }
      } else {
        console.log(t('dossierDetailTitle', { subject: subject.key }));
        const last = subject.lastAt ? formatDate(subject.lastAt, locale, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
        console.log(t('dossierMeta', {
          badge: t(badgeKey[subject.status]),
          offenses: formatNumber(subject.offenses, locale),
          sessions: formatNumber(subject.sessions, locale),
          last,
        }));
        for (const row of subject.categories) {
          const filled = Math.round(row.score / 10);
          const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
          console.log(t('dossierCategoryRow', {
            label: catLabel(row.id),
            bar,
            score: formatNumber(row.score, locale),
            count: formatNumber(row.count, locale),
          }));
        }
        console.log(t('dossierDisclaimer'));
      }
      break;
    }
    case 'community': {
      const data = await import('../dashboard/js/community-data.js');
      const lang = data.pickLang(locale);
      const txt = (value) => data.text(value, lang);
      if (flag(args, 'json')) {
        console.log(JSON.stringify({
          lang,
          page: data.siteCommunityUrl(lang),
          guide: data.docUrl('contributing', lang),
          discussions: data.LINKS.discussions,
          starterTasks: data.LINKS.goodFirstIssues,
          noCodeTasks: data.LINKS.noCodeIssues,
          ways: data.WAYS.filter((way) => way.href).map((way) => ({ id: way.id, title: txt(way.title), noCode: way.noCode, url: way.href })),
        }, null, 2));
        break;
      }
      console.log(`🔥 FuckPilot · ${txt(data.COPY.heading)}\n${txt(data.COPY.lede)}\n`);
      for (const way of data.WAYS.filter((item) => item.href)) {
        const tag = way.noCode ? txt(data.COPY.noCode) : txt(data.COPY.code);
        console.log(`  ${txt(way.title)}  ·  ${txt(way.tagline)}  [${tag}]\n    ${way.href}`);
      }
      console.log(`\n  ${txt(data.COPY.starterGood)}: ${data.LINKS.goodFirstIssues}`);
      console.log(`  ${txt(data.COPY.starterNoCode)}: ${data.LINKS.noCodeIssues}`);
      console.log(`  ${txt(data.COPY.discussions)}: ${data.LINKS.discussions}`);
      console.log(`  ${txt(data.COPY.roadmapTitle)}: ${data.docUrl('roadmap', lang)}`);
      console.log(`  ${txt(data.COPY.guide)}: ${data.docUrl('contributing', lang)}`);
      console.log(`  ${txt(data.COPY.website)}: ${data.siteCommunityUrl(lang)}`);
      console.log(`\n${txt(data.COPY.safety)}`);
      break;
    }
    case 'workshop': {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const sub = args[0] || 'list';
      const {
        WORKSHOP_CATALOG,
        listInstalledPersonas,
        installPersonaPack,
        uninstallPersonaPack,
        exportPersonaPack,
      } = await import('../src/workshop.mjs');

      if (sub === 'list') {
        const installed = listInstalledPersonas();
        const installedIds = new Set(installed.map((p) => p.id));
        console.log(t('workshopHeader'));
        const badge = t('workshopInstalledBadge');
        for (const p of WORKSHOP_CATALOG) {
          const mark = installedIds.has(p.id) ? badge : '[ ]';
          console.log(`  ${mark.padEnd(11)} ${p.id.padEnd(22)} ${loc(p.name)} — ${loc(p.tagline)}`);
        }
        const custom = installed.filter((p) => !WORKSHOP_CATALOG.some((c) => c.id === p.id));
        if (custom.length) {
          console.log(t('workshopCustomHeader'));
          for (const p of custom) {
            console.log(`  ${badge.padEnd(11)} ${p.id.padEnd(22)} ${loc(p.name)} — ${loc(p.tagline)}`);
          }
        }
      } else if (sub === 'install') {
        const target = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!target) {
          console.log('fuckpilot workshop install <id|file|code>');
          process.exitCode = 1;
          break;
        }
        let input = target;
        if (!target.startsWith('fp-persona:') && !target.startsWith('{')) {
          const resolved = path.resolve(target);
          if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            input = fs.readFileSync(resolved, 'utf8');
          }
        }
        try {
          const { pack } = installPersonaPack(input);
          console.log(t('workshopInstalledMsg', { name: loc(pack.name), id: pack.id }));
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else if (sub === 'uninstall') {
        const id = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!id) {
          console.log('fuckpilot workshop uninstall <id>');
          process.exitCode = 1;
          break;
        }
        try {
          const r = uninstallPersonaPack(id);
          console.log(
            r.removed
              ? t('workshopUninstalledMsg', { id }) + (r.resetPersona ? t('workshopUninstalledResetSuffix') : '')
              : t('workshopNotInstalledMsg', { id })
          );
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else if (sub === 'export') {
        const id = args[1] && !args[1].startsWith('--') ? args[1] : '';
        if (!id) {
          console.log('fuckpilot workshop export <id>');
          process.exitCode = 1;
          break;
        }
        try {
          const { pack, shareCode } = exportPersonaPack(id);
          if (flag(args, 'json')) console.log(JSON.stringify(pack, null, 2));
          else console.log(shareCode);
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else {
        console.log('fuckpilot workshop [list|install <id|file|code>|uninstall <id>|export <id>]');
        process.exitCode = 1;
      }
      break;
    }
    case 'lang': {
      const options = Object.keys(LANGUAGES).join(' ');
      const arg = args[0] && !args[0].startsWith('--') ? args[0].trim() : '';
      if (!arg) {
        const c = loadConfig();
        console.log(t('langCurrent', { current: c.language, options }));
        break;
      }
      if (!LANGUAGES[arg]) {
        console.log(t('langUnknown', { code: arg, options }));
        process.exitCode = 1;
        break;
      }
      saveConfig({ language: arg });
      console.log(t('langUpdated', { code: arg, name: loc(LANGUAGES[arg].name) }));
      break;
    }
    case 'ui': {
      const valid = ['auto', ...UI_LOCALES];
      const raw = args[0] && !args[0].startsWith('--') ? args[0].trim() : '';
      if (!raw) {
        const c = loadConfig();
        console.log(t('uiCurrent', { current: c.uiLanguage, options: valid.join(' | ') }));
        break;
      }
      const aliasMap = new Map([
        ['auto', 'auto'],
        ['zh', 'zh'],
        ['zh-cn', 'zh'],
        ['en', 'en'],
        ['es', 'es-ES'],
        ['es-es', 'es-ES'],
        ['es-419', 'es-419'],
      ]);
      const picked = aliasMap.get(raw.toLowerCase());
      if (!picked) {
        console.log(t('uiUsage'));
        process.exitCode = 1;
        break;
      }
      saveConfig({ uiLanguage: picked });
      locale = getLocale();
      t = createCliT(locale);
      const displayName = picked === 'auto' ? `${locale} (${UI_LOCALE_NAMES[locale] || locale})` : UI_LOCALE_NAMES[picked] || picked;
      console.log(t('uiUpdated', { value: picked, name: displayName }));
      break;
    }
    case 'slang': {
      const valid = ['auto', ...SLANGS];
      const raw = args[0] && !args[0].startsWith('--') ? args[0].trim() : '';
      if (!raw) {
        const c = loadConfig();
        const effective = resolveSpanish(c, { uiLocale: locale }).slang;
        console.log(t('slangCurrent', { current: c.spanishSlang, effective, options: valid.join(' | ') }));
        break;
      }
      const aliasMap = new Map([
        ['auto', 'auto'],
        ['neutral', 'neutral'],
        ['mx', 'MX'],
        ['ar', 'AR'],
        ['co', 'CO'],
        ['cl', 'CL'],
      ]);
      const picked = aliasMap.get(raw.toLowerCase());
      if (!picked) {
        console.log(t('slangUsage'));
        process.exitCode = 1;
        break;
      }
      saveConfig({ spanishSlang: picked });
      console.log(t('slangUpdated', { value: picked }));
      break;
    }
    case 'privacy': {
      if (args[0] === 'standard' || args[0] === 'strict') saveConfig({ privacy: args[0] });
      const mode = loadConfig().privacy;
      console.log(`🔒 ${mode}`);
      console.log(mode === 'strict' ? t('privacyStrict') : t('privacyStandard'));
      break;
    }
    case 'mode':
    case 'judge-mode': {
      const valid = ['every_turn', 'smart', 'suspicious'];
      if (args[0]) {
        if (!valid.includes(args[0])) {
          console.log(`fuckpilot mode [${valid.join('|')}]`);
          process.exitCode = 1;
          break;
        }
        saveConfig({ judgeMode: args[0] });
      }
      const mode = loadConfig().judgeMode;
      const labels = {
        every_turn: t('judgeEveryTurn'),
        smart: t('judgeSmart'),
        suspicious: t('judgeSuspicious'),
      };
      console.log(`⚖️ ${labels[mode] || mode}`);
      break;
    }
    case 'sent': {
      // exactly what the last DeepSeek request contained
      const fs = await import('node:fs');
      const { fpPaths } = await import('../src/paths.mjs');
      try {
        process.stdout.write(fs.readFileSync(fpPaths().lastSent, 'utf8'));
      } catch {
        console.log(t('sentNothing'));
      }
      break;
    }
    case 'export': {
      const path = await import('node:path');
      const { exportSnapshot } = await import('../src/daemon/server.mjs');
      const out = path.resolve(args.find((a) => !a.startsWith('--')) || 'fuckpilot-snapshot');
      const r = exportSnapshot(out, { redact: flag(args, 'redact') });
      console.log(
        t('exportSummary', {
          records: formatNumber(r.records, locale),
          dir: r.dir,
          redacted: flag(args, 'redact') ? t('exportRedactedSuffix') : '',
        })
      );
      break;
    }
    case 'backup': {
      const fs = await import('node:fs');
      const path = await import('node:path');
      const sub = args[0] || 'export';
      const { exportPortableBundle, importPortableBundle } = await import('../src/backup.mjs');
      if (sub === 'export') {
        const fileArg = args.slice(1).find((a) => !a.startsWith('--'));
        const bundle = exportPortableBundle();
        if (flag(args, 'stdout')) {
          console.log(JSON.stringify(bundle, null, 2));
        } else {
          const out = path.resolve(fileArg || 'fuckpilot-bundle.json');
          fs.writeFileSync(out, JSON.stringify(bundle, null, 2));
          console.log(t('backupExported', { out }));
        }
      } else if (sub === 'import') {
        const fileArg = args.slice(1).find((a) => !a.startsWith('--'));
        if (!fileArg) {
          console.log('fuckpilot backup import <file> [--replace]');
          process.exitCode = 1;
          break;
        }
        try {
          const parsed = JSON.parse(fs.readFileSync(path.resolve(fileArg), 'utf8'));
          const r = importPortableBundle(parsed, { merge: !flag(args, 'replace') });
          console.log(
            t('backupImported', {
              personas: formatNumber(r.personasInstalled.length, locale),
              voice: r.voiceRestored ? t('backupVoiceRestored') : t('backupVoiceUnchanged'),
              pinned: formatNumber(r.pinnedCount, locale),
            })
          );
        } catch (err) {
          console.log(`❌ ${err.message}`);
          process.exitCode = 1;
        }
      } else {
        console.log('fuckpilot backup [export [file]|import <file>]');
        process.exitCode = 1;
      }
      break;
    }
    case 'veto': {
      const { vetoVerdict, findLatestRecord, vetoMessage, readOverrides } = await import('../src/override.mjs');
      if (flag(args, 'list')) {
        const items = readOverrides({ limit: 50 }).reverse();
        if (flag(args, 'json')) console.log(JSON.stringify(items, null, 2));
        else if (!items.length) console.log(t('vetoListEmpty'));
        else for (const o of items) console.log(`${new Date(o.vetoedAt).toISOString()}  ${o.record?.adapter || '?'}  ${o.outcome}  ${o.source || ''}  ${o.id}`);
        break;
      }
      const explicit = opt(args, 'record') || args.find((a) => !a.startsWith('--') && a !== 'last');
      const target = explicit ? { id: explicit } : findLatestRecord();
      const result = target
        ? vetoVerdict({ recordId: target.id, source: 'cli', note: opt(args, 'note') || '' })
        : { ok: false, code: 'record_not_found' };
      console.log(vetoMessage(result, locale));
      if (!result.ok) process.exitCode = 1;
      break;
    }
    case 'roast-now': {
      const { roastNow } = await import('../src/daemon/server.mjs');
      const r = await roastNow();
      console.log(
        r.ok
          ? `🔥 ${r.delivery === 'confirmed' ? t('roastNowDelivered') : t('roastNowLoaded')} → ${r.target}`
          : r.reason === 'paused'
            ? t('roastNowPaused', { scope: t({ global: 'muteScopeGlobal', agent: 'muteScopeThisAgent', session: 'muteScopeSession' }[r.scope]) })
            : '➖ ' + (r.guidance || r.reason)
      );
      break;
    }
    case 'tts': {
      const sub = args[0] || 'status';
      const { detectSystemTts, listVoices, createTtsController } = await import('../src/tts.mjs');
      const { getTtsApiKey } = await import('../src/config.mjs');
      const c = loadConfig();
      const callDaemonTts = async (endpointPath, body = {}) => {
        const info = installer.daemonInfo();
        if (!info?.port || !info?.token) return null;
        try {
          const res = await fetch(`http://127.0.0.1:${info.port}${endpointPath}`, {
            method: 'POST',
            headers: { 'x-fuckpilot-token': info.token, 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          return await res.json();
        } catch {
          return null;
        }
      };

      if (sub === 'on') {
        saveConfig({ tts: { ...(c.tts || {}), enabled: true } });
        console.log(t('ttsOnMsg'));
      } else if (sub === 'off') {
        saveConfig({ tts: { ...(c.tts || {}), enabled: false } });
        await callDaemonTts('/api/tts/stop');
        console.log(t('ttsOffMsg'));
      } else if (sub === 'status') {
        const sys = detectSystemTts();
        const tt = c.tts || {};
        console.log(
          t('ttsStatusLine', {
            state: tt.enabled ? t('toggleOn') : t('toggleOff'),
            engine: tt.engine || 'system',
            backend: sys.available ? sys.backend : t('ttsUnavailable'),
          })
        );
        console.log(
          t('ttsDetailsLine', {
            voice: tt.voice || 'auto',
            rate: formatNumber(tt.rate ?? 1.0, locale),
            volume: formatNumber(tt.volume ?? 85, locale),
            minSeverity: formatNumber(tt.minSeverity ?? 2, locale),
          })
        );
        console.log(
          t('ttsPolicyLine', {
            sfw: tt.sfwBleep ? t('ttsFlagOn') : t('ttsFlagOff'),
            quiet: tt.quietHours?.enabled ? `${tt.quietHours.start}-${tt.quietHours.end}` : t('ttsFlagOff'),
          })
        );
        if (tt.engine === 'custom') {
          console.log(
            t('ttsCustomLine', {
              endpoint: tt.endpoint || t('ttsEndpointUnset'),
              model: tt.model || 'tts-1',
              keyState: getTtsApiKey().key ? t('ttsKeySet') : t('ttsKeyNone'),
            })
          );
        }
      } else if (sub === 'voices') {
        const voices = await listVoices();
        const sys = detectSystemTts();
        console.log(t('ttsVoicesHeader', { backend: sys.available ? sys.backend : t('ttsNoLocalBackend') }));
        for (const v of voices) {
          console.log(`  · ${v.id}${v.lang ? ` (${v.lang})` : ''}`);
        }
      } else if (sub === 'test') {
        const sample = t('ttsSampleText');
        const sampleLang = t('ttsLangCode');
        const daemonRes = await callDaemonTts('/api/tts/test', { text: sample, lang: sampleLang });
        if (daemonRes) {
          console.log(daemonRes.ok ? t('ttsDaemonSpoke', { text: daemonRes.text || sample }) : `❌ ${daemonRes.reason || 'failed'}`);
          if (!daemonRes.ok) process.exitCode = 1;
        } else {
          const ctrl = createTtsController();
          const res = await ctrl.speak({
            text: sample,
            lang: sampleLang,
            slang: resolveSpanish(c, { uiLocale: locale }).slang,
            config: c,
            apiKey: getTtsApiKey().key,
            force: true,
          });
          console.log(res.ok ? t('ttsLocalSpoke', { text: res.text || sample }) : `❌ ${res.reason || 'failed'}`);
          if (!res.ok) process.exitCode = 1;
        }
      } else if (sub === 'stop') {
        const daemonRes = await callDaemonTts('/api/tts/stop');
        console.log(daemonRes?.ok ? t('ttsStopped') : t('ttsNothingSpeaking'));
      } else {
        console.log('fuckpilot tts [on|off|status|voices|test|stop]');
        process.exitCode = 1;
      }
      break;
    }
    case 'version':
    case '--version':
    case '-v': {
      const fs = await import('node:fs');
      console.log(JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
      break;
    }
    default:
      console.log(t('helpText'));
  }

  function extensionHelp(r) {
    console.log(t(r.opened?.length ? 'extensionHelpOpened' : 'extensionHelpClosed', { dir: r.dir }));
  }

  async function setKey(key) {
    const c = loadConfig();
    process.stdout.write(t('keyChecking'));
    const v = c.providers.deepseek.baseUrl ? await verifyKey({ apiKey: key, ...c.providers.deepseek }) : { ok: false, reason: 'invalid_base_url' };
    if (!v.ok) {
      console.log(`❌ ${v.reason}${v.status ? ` (HTTP ${v.status})` : ''}`);
      process.exitCode = 1;
      return;
    }
    saveApiKey(key, 'deepseek');
    console.log(`✅ ${maskKey(key)} — ${t('keyAmmoLoaded')}`);
  }

  function currentScript() {
    return loadConfig().installedScript || fileURLToPath(import.meta.url);
  }

  async function openUrl(url) {
    // only ever a loopback dashboard URL built by us or the DeepSeek key page; no shell interpretation
    const { spawn } = await import('node:child_process');
    const quiet = { detached: true, stdio: 'ignore', windowsHide: true };
    try {
      if (process.platform === 'win32') spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], quiet).on('error', () => {}).unref();
      else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], quiet).on('error', () => {}).unref();
    } catch {}
  }
}
