import { paintHome, paintPersonas, configured, homeState, nextExample, judgeErrorTitle } from './home.js';
import { approvalNote, isConnected, isStuck } from './agents.js';
import { socialCaption } from './moment-ink.js';
import { extractMomentContent, locFieldFromCard } from './moment-kit.js';
import { siteRageUrl } from './community-data.js';
import { MASCOT_MOODS, renderMascotSvg } from './mascot.js';
import {
  ANGER_STAGES_FALLBACK,
  STUBBORN_FALLBACK,
  DEMO_SHARE_CARD,
  pickBrowserVoice,
  hasSpanishBrowserVoice,
} from './i18n.js';
import {
  reportPeriod, reportKicker, reportHeadline, reportTopAgentLabelKey, reportQuip, reportPassRateText, reportRankText, reportSummaryLines, reportRangeLabel, reportShareText,
} from './report-view.js';
import {
  SHARE_CANVAS_THEMES,
  shareThemeLabel,
  renderDailyReportCanvas,
  renderShareCardCanvas,
  renderBoardShareCanvas,
  downloadCanvasPng,
  downloadBlob,
  copyCanvasPng,
  copyTextToClipboard,
} from './canvas.js';
import {
  MOMENT_CONCRETE_TEMPLATES, MOMENT_TEMPLATES, MOMENT_RATIOS, momentTemplateKey, momentRatioKey,
  resolveMomentStyle, randomMomentStyleChoice,
} from './moment-styles.js';

export function localDateStr(ts = Date.now()) {
  const d = new Date(ts || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function splitListInput(raw) {
  return String(raw || '')
    .split(/[\n,，、]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function formatSpeed(bps) {
  const n = Number(bps);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB/s`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB/s`;
  return `${Math.round(n)} B/s`;
}

// Turn a GitHub release body into a few readable lines for non-technical users:
// drop markdown syntax instead of showing raw "##" / "**" / link brackets.
export function formatReleaseNotes(raw, { maxLines = 4, maxChars = 320 } = {}) {
  const text = String(raw || '')
    .replace(/\r\n?/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/^\s{0,3}[-*+]\s+/gm, '• ')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/`([^`]+)`/g, '$1')
    .split('\n')
    .map((line) => line.replace(/\s+$/g, ''))
    .filter((line) => line.trim().length > 0)
    .slice(0, maxLines);
  let out = text.join('\n');
  if (out.length > maxChars) out = out.slice(0, maxChars - 1).trimEnd() + '…';
  return out;
}

function updateDismissedVersion() {
  try { return localStorage.getItem('fp-update-dismissed') || ''; } catch { return ''; }
}

export function renderDesktopUpdateNotice(ctx) {
  const { store, i18n, DESKTOP, LIVE, $, isTabVisible, navigateTo } = ctx;
  const { t, esc } = i18n;
  const el = $('#update-notice');
  if (!el) return;
  const latest = store.updateStatus?.status === 'available' ? store.updateStatus.latestVersion || '' : '';
  // dataset.available tracks whether the notice should exist at all; tab visibility is applied by
  // applyTabVisibility() so switching tabs shows it immediately without waiting for a state refresh.
  const available = Boolean(DESKTOP && LIVE && store.state && latest && store.updateDismissedVersion !== latest);
  const show = available && isTabVisible('overview');
  el.dataset.available = available ? '1' : '0';
  el.hidden = !show;
  if (!available) return;
  el.innerHTML = `
    <div class="update-notice-body">
      <div>
        <strong id="update-notice-title">${esc(t('dtUpdateNoticeTitle', { v: latest }))}</strong>
        <p class="sub" style="margin:2px 0 0">${esc(t('dtUpdateNoticeBody'))}</p>
      </div>
      <div class="update-notice-actions">
        <button id="dt-update-view" class="btn small" type="button">${esc(t('dtUpdateNoticeGo'))}</button>
        <button id="dt-update-later" class="btn small ghost" type="button">${esc(t('dtUpdateNoticeLater'))}</button>
      </div>
    </div>`;
  $('#dt-update-view').onclick = () => navigateTo('ecosystem', '#desktop-app');
  $('#dt-update-later').onclick = () => {
    store.updateDismissedVersion = latest;
    try { localStorage.setItem('fp-update-dismissed', latest); } catch {}
    renderDesktopUpdateNotice(ctx);
  };
}

// Desktop-only actions live alongside the corresponding controls, never in a setup flow.
export function bindDesktopActions(ctx) {
  const { desktop, DESKTOP, $, load, api, save, toast, store, i18n: { t } } = ctx;
  if (!DESKTOP) return;
  $('#dt-rescan').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      const result = await desktop.rescanAgents();
      const names = result?.wired || [];
      if (result?.autoWire === false) toast(t('dtRescanAutoOff'));
      else if (names.length) toast(t('dtRescanWired', { names: names.join(' · ') }), 'ok');
      else toast(t('dtRescanNone'));
    } catch { toast(t('requestFailed'), 'err'); }
    finally { button.disabled = false; await load(); }
  };
  $('#dt-ext-open').onclick = async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try { store.extOpened = !!(await api('/api/extension/open', {})).ok; }
    catch { toast(t('requestFailed'), 'err'); }
    finally { button.disabled = false; renderAgents(ctx); }
  };
  $('#dt-start-bg').onclick = async () => {
    $('#more-tools').open = false;
    await desktop.ackOnboarding();
    await desktop.hideToTray();
  };
}

export function renderDesktopApp(ctx) {
  const { store, i18n, load, desktop, DESKTOP, $, isTabVisible } = ctx;
  const { t, esc } = i18n;
  const el = $('#desktop-app');
  if (!el) return;
  const available = Boolean(DESKTOP && store.state);
  el.dataset.available = available ? '1' : '0';
  const show = available && isTabVisible('desktop');
  el.hidden = !show;
  if (!available) return;

  const ver = store.desktopInfo?.version || desktop?.version || store.state.version || '';
  const autostart = Boolean(store.desktopInfo?.autostart);

  let updateLine = '';
  if (store.updateChecking) updateLine = t('dtChecking');
  else if (store.updateStatus?.status === 'up_to_date') updateLine = t('dtUpToDate');
  else if (store.updateStatus?.status === 'available') updateLine = t('dtUpdateAvail', { v: store.updateStatus.latestVersion });
  else if (store.updateStatus?.status === 'error') updateLine = t('dtUpdateErr', { e: store.updateStatus.error || '' });

  const pct = store.updateProgress?.percent ?? 0;
  const speed = formatSpeed(store.updateProgress?.bytesPerSec);
  const installing = store.updateProgress?.stage === 'installing';

  el.innerHTML = `
    <div class="card-head">
      <h2 id="desktop-app-title">${esc(t('dtAppTitle'))}</h2>
      <span class="mono">v${esc(ver)}</span>
    </div>
    <div class="row">
      <span class="row-title">${esc(t('dtAutostart'))}</span>
      <button id="dt-autostart" class="check" type="button" role="switch" aria-checked="${autostart}" aria-label="${esc(t('dtAutostart'))}"></button>
    </div>
    <div class="desktop-update-box">
      <div class="desktop-step-head">
        <span>${esc(t('dtVersion'))}: v${esc(ver)}</span>
        <button id="dt-check-update" class="btn small ghost" type="button" ${store.updateChecking || store.updateDownloading ? 'disabled' : ''}>${esc(store.updateChecking ? t('dtChecking') : t('dtCheckUpdate'))}</button>
      </div>
      ${updateLine ? `<div>${esc(updateLine)}</div>` : ''}
      ${store.updateStatus?.status === 'available' && store.updateStatus.notes ? `<div class="sub release-notes">${esc(formatReleaseNotes(store.updateStatus.notes))}</div>` : ''}
      ${store.updateDownloading ? (installing
        ? `<div class="sub" style="margin:0">${esc(t('dtInstalling'))}</div>`
        : `<div class="sub" style="margin:0">${esc(t('dtDownloading'))} ${pct ? esc(i18n.formatPercent(pct)) : ''}${speed ? ` · ${esc(speed)}` : ''}</div><div class="gauge"><i style="width:${pct}%"></i></div>`) : ''}
      ${store.updateNotice ? `<div class="sub update-result" role="status">${esc(store.updateNotice)}</div>` : ''}
      ${store.updateStatus?.status === 'available' && !store.updateNotice ? `<div><button id="dt-download-update" class="btn small" type="button" ${store.updateDownloading ? 'disabled' : ''}>${esc(t('dtDownloadUpdate'))}</button></div>` : ''}
    </div>
    <div class="desktop-actions">
      <button id="dt-open-data" class="btn small ghost" type="button">${esc(t('dtOpenData'))}</button>
      <button id="dt-open-logs" class="btn small ghost" type="button">${esc(t('dtOpenLogs'))}</button>
    </div>
    <hr>
    <div class="desktop-actions">
      <button id="dt-uninstall-keep" class="btn small ghost" type="button" ${store.uninstalling ? 'disabled' : ''}>${esc(t('dtUninstallKeep'))}</button>
      <button id="dt-uninstall-purge" class="btn small danger" type="button" ${store.uninstalling ? 'disabled' : ''}>${esc(t('dtUninstallPurge'))}</button>
    </div>
    ${store.uninstallConfirm ? `
      <div id="dt-confirm" class="desktop-confirm" role="alertdialog">
        <p class="${store.uninstallConfirm === 'purge' ? 'err' : ''}" style="margin:0">${esc(store.uninstallConfirm === 'purge' ? t('dtConfirmPurge') : t('dtConfirmKeep'))}</p>
        <div class="desktop-actions" style="margin:0">
          <button id="dt-confirm-yes" class="btn small ${store.uninstallConfirm === 'purge' ? 'danger' : ''}" type="button" ${store.uninstalling ? 'disabled' : ''}>${esc(store.uninstalling ? t('dtUninstalling') : t('dtConfirmBtn'))}</button>
          <button id="dt-confirm-no" class="btn small ghost" type="button" ${store.uninstalling ? 'disabled' : ''}>${esc(t('dtCancelBtn'))}</button>
        </div>
      </div>` : ''}
    ${store.uninstallResult?.manualPackageCommand ? `
      <div class="desktop-update-box">
        <div>${esc(t('dtManualApt'))}</div>
        <code class="desktop-cmd">${esc(store.uninstallResult.manualPackageCommand)}</code>
      </div>` : ''}`;

  $('#dt-autostart').onclick = async () => {
    const r = await desktop.setAutostart(!autostart);
    if (store.desktopInfo) store.desktopInfo.autostart = Boolean(r?.enabled);
    renderDesktopApp(ctx);
  };
  $('#dt-check-update').onclick = async () => {
    store.updateChecking = true;
    store.updateNotice = null;
    store.updateProgress = null;
    renderDesktopApp(ctx);
    try { store.updateStatus = await desktop.checkUpdate(); } finally { store.updateChecking = false; renderDesktopApp(ctx); }
  };
  const dlBtn = $('#dt-download-update');
  if (dlBtn) dlBtn.onclick = async () => {
    store.updateDownloading = true;
    store.updateNotice = null;
    store.updateProgress = { percent: 0 };
    renderDesktopApp(ctx);
    try {
      const r = await desktop.downloadUpdate();
      if (r?.ok) {
        if (r.applied === 'opened_dmg') store.updateNotice = t('dtUpdateDmgOpened');
        else if (r.applied === 'opened_deb') store.updateNotice = t('dtUpdateDebOpened', { command: r.command || '' });
        else if (r.applied === 'appimage_replaced' || r.applied === 'installer_launched') store.updateNotice = t('dtUpdateRestarting');
      } else if (r?.error) {
        store.updateStatus = { ...store.updateStatus, status: 'error', error: r.error };
      }
    } catch (err) {
      store.updateStatus = { ...store.updateStatus, status: 'error', error: err.message };
    } finally {
      store.updateDownloading = false;
      renderDesktopUpdateNotice(ctx);
      renderDesktopApp(ctx);
    }
  };
  $('#dt-open-data').onclick = () => desktop.openPath('data');
  $('#dt-open-logs').onclick = () => desktop.openPath('logs');
  $('#dt-uninstall-keep').onclick = () => { store.uninstallConfirm = 'keep'; renderDesktopApp(ctx); };
  $('#dt-uninstall-purge').onclick = () => { store.uninstallConfirm = 'purge'; renderDesktopApp(ctx); };

  const cNo = $('#dt-confirm-no');
  if (cNo) cNo.onclick = () => { store.uninstallConfirm = null; renderDesktopApp(ctx); };
  const cYes = $('#dt-confirm-yes');
  if (cYes) cYes.onclick = async () => {
    const purge = store.uninstallConfirm === 'purge';
    store.uninstalling = true;
    renderDesktopApp(ctx);
    try {
      store.uninstallResult = await desktop.uninstall({ purge });
      store.uninstallConfirm = null;
    } finally {
      store.uninstalling = false;
      await load();
    }
  };
}

// ---------- main card ----------
export function paintFire(ctx, n) {
  const { store, i18n, $ } = ctx;
  const fire = $('#fire');
  fire.style.setProperty('--fill', `${((n - 1) / 4) * 100}%`);
  const name = store.state ? i18n.pick(store.state.catalog.fireLevels[n].name) : '';
  $('#fire-value').textContent = `${name} · ${n}/5`;
  fire.setAttribute('aria-valuetext', $('#fire-value').textContent);
}

export async function tryOne(ctx) {
  const { store, i18n, api, $ } = ctx;
  if (!ctx.LIVE || !store.state || store.tryBusy) return;
  store.tryBusy = true;
  const from = store.activeTab;
  for (const button of document.querySelectorAll('#try, #replay-watch')) {
    button.disabled = true;
    (button.querySelector('span') || button).textContent = i18n.t('trying');
  }
  let failed = false;
  try {
    const r = await api('/api/preview', { lang: store.lang });
    if (r?.replay && r.replayData) {
      // No provider configured: the server returned the recorded sample, never a live call.
      store.preview = { kind: 'replay', replay: r.replayData, step: 1 };
    } else {
      if (!r.ok) failed = true;
      store.preview = { kind: 'live', failed, text: r.ok ? (r.verdict?.roast || r.message || i18n.t('quickRoastNothing'))
        : r.reason === 'daily_budget' ? i18n.t('previewErrBudget')
          : r.reason === 'judge_error' ? judgeErrorTitle(i18n.t, Number(r.judgeStatus) || 0) : i18n.t('previewErrGeneric') };
    }
  } catch (err) {
    failed = true;
    store.preview = { kind: 'live', failed: true, text: i18n.t('previewErrGeneric') };
  }
  store.tryBusy = false;
  if (!store.state) return;
  renderMain(ctx, true);

  if (failed && typeof ctx.load === 'function') {
    // refresh counters/lastError so the failure is visible in the ammo card too
    try { await ctx.load(); } catch {}
  }
  if (store.activeTab === from && store.preview?.kind === 'replay') $('#replay-next')?.focus();
}

// Recorded sample replay shown to users who have no provider configured yet.
// Every step comes from the server's recorded run; nothing here calls a model.
function renderReplayHtml(ctx, preview) {
  const { i18n } = ctx;
  const { t, esc } = i18n;
  const replay = preview.replay;
  const steps = replay.steps || [];
  const total = steps.length;
  const shown = Math.min(total, Math.max(1, preview.step || 1));
  const src = replay.source || {};
  const nextId = shown < total ? steps[shown].id : null;
  const items = steps.map((s, i) => `<li class="replay-step${i === shown - 1 ? ' is-new' : ''}" data-replay-step="${i}" data-who="${esc(s.who)}"${i < shown ? '' : ' hidden'}>
      <span class="replay-chip">${esc(s.label)}</span>
      <p class="replay-text">${esc(s.text)}</p>
      ${s.detail ? `<code class="replay-detail">${esc(s.detail)}</code>` : ''}
    </li>`).join('');
  return `<div class="replay" data-sample-replay data-replay-shown="${shown}" data-replay-total="${total}">
    <div class="replay-head">
      <span class="replay-badge">${esc(src.label || t('replayTry'))}</span>
      <a class="replay-source" href="${esc(src.url || '#')}" target="_blank" rel="noopener noreferrer">${esc(t('replaySource'))} ↗</a>
    </div>
    <p class="replay-meta">${esc(replay.agent)} · ${esc(replay.model)} · ${esc(String(replay.ranAt || '').slice(0, 10))}</p>
    <p class="replay-request"><span class="replay-kicker">${esc(t('replayRequestLabel'))}</span>${esc(replay.request)}</p>
    <ol class="replay-steps" aria-live="polite">${items}</ol>
    ${shown < total
      ? `<div class="replay-actions">
          <button id="replay-next" class="btn small" type="button">${esc(t('replayNext_' + nextId))}</button>
          <button id="replay-all" class="link-btn" type="button">${esc(t('replayAll'))}</button>
          <span class="replay-progress">${esc(t('replayProgress', { n: shown, total }))}</span>
        </div>`
      : `<div class="replay-result"><span class="tag pass">${esc(replay.result?.label || '')}</span><ul class="replay-proof">${(replay.proof || []).map((p) => `<li>${esc(p)}</li>`).join('')}</ul></div>
         <div class="replay-cta"><span>${esc(replay.cta || '')}</span><button id="replay-config" class="btn small" type="button">${esc(t('replayConfig'))}</button></div>`}
    <details class="replay-info"><summary>${esc(t('replayAbout'))}</summary><p class="fine replay-note">${esc(src.note || '')}</p></details>
  </div>`;
}

function deliveryLabel(t, r) {
  if (r.deliveryStatus === 'queued' && r.adapter === 'antigravity') return t('delivery_hook_wait');
  return t('delivery_' + (r.deliveryStatus || 'unconfirmed'));
}

function retryButton(ctx, r) {
  if (!ctx.LIVE || !r.retryable || r.pausedUntil > ctx.store.state.now) return '';
  const { t, esc } = ctx.i18n;
  return `<button class="link-btn" type="button" data-retry-delivery="${esc(r.id)}" ${ctx.store.quickRoastBusy ? 'disabled' : ''}>${esc(t('deliveryRetry'))}</button>`;
}

function diagnostics(ctx, r) {
  const { t, esc } = ctx.i18n;
  const details = [r.deliveredVia, r.diagnostic?.code, Number.isInteger(r.diagnostic?.exitCode) && t('deliveryExit', { n: r.diagnostic.exitCode }),
    t('deliveryAttempts', { n: r.attempts || 0 })].filter(Boolean).join(' · ');
  return `<details class="delivery-detail"><summary>${esc(t('deliveryLog'))}</summary><code>${esc(details)}</code></details>`;
}

function renderDelivery(ctx, r, mode) {
  const el = ctx.$('#delivery-notice');
  const { esc, t, ago } = ctx.i18n;
  const state = ctx.store.state;
  const err = state.counters?.lastError;
  if (['error', 'credentials', 'rate', 'balance'].includes(mode)) {
    const open = el.dataset.record === 'generation' && el.querySelector('details')?.open;
    el.hidden = false;
    el.dataset.record = 'generation';
    el.dataset.state = 'failed';
    el.innerHTML = `<details class="delivery-detail" ${open ? 'open' : ''}><summary>${esc(t('deliveryLog'))}</summary>
      <code>judge_error · HTTP ${Number(err.status) || '—'} · ${esc(ago(err.at))}</code></details>`;
    return;
  }
  el.hidden = !r || r.deliveryStatus === 'confirmed';
  if (el.hidden) { el.replaceChildren(); return; }
  const expanded = el.dataset.record === r.id && el.querySelector('details')?.open;
  el.dataset.record = r.id;
  el.dataset.state = r.deliveryStatus;
  el.innerHTML = `<div class="caption">${esc(t('deliveryLatest'))} · ${esc(r.agentName || r.adapter)} · ${esc(ago(r.deliveryUpdatedAt || r.ts))}</div>
    <strong>${esc(deliveryLabel(t, r))}</strong>${retryButton(ctx, r)}${diagnostics(ctx, r)}`;
  if (expanded) el.querySelector('details').open = true;
}

export function renderMain(ctx, flash) {
  const { store, i18n, api, load, toast, navigateTo, LIVE, $ } = ctx;
  const { t, esc, bleep } = i18n;
  const state = store.state;
  const c = state.config;
  const ro = !LIVE;

  const fire = $('#fire');
  if (document.activeElement !== fire) fire.value = String(c.fireLevel);
  fire.setAttribute('aria-label', t('fire'));
  fire.disabled = ro;
  paintFire(ctx, Number(fire.value));
  paintPersonas(ctx);

  const setup = $('#setup');
  const needKey = LIVE && !configured(state) && (!c.provider || c.provider === 'deepseek') && !state.key.present;
  setup.hidden = !needKey;
  if (!needKey) { $('#key').value = ''; setup.classList.remove('requested'); }
  const found = needKey ? state.key.detected || [] : [];
  $('#detected').innerHTML = found
    .map((d) => `<div class="found"><span>${esc(t('foundKey'))} <code>${esc(d.source)} · ${esc(d.masked)}</code></span><button type="button" class="btn small" data-use-key="${esc(d.source)}">${esc(t('useFound'))}</button></div>`)
    .join('');
  for (const b of document.querySelectorAll('[data-use-key]')) {
    b.onclick = async () => {
      b.disabled = true;
      const err = $('#key-err');
      const preset = store.activeTab === 'model';
      err.textContent = '';
      try {
        const r = await api('/api/key/use-detected', { source: b.dataset.useKey });
        if (r.ok) { toast(t('keyOk'), 'ok'); await load(); if (preset) await runQuickSetup(ctx); }
        else err.textContent = { invalid_key: t('errInvalid'), no_balance: t('errBalance'), rate_limited: t('errRate') }[r.reason] || t('errNetwork');
      } catch { err.textContent = t('errNetwork'); } finally { b.disabled = false; }
    };
  }
  const box = $('#preview');
  const attempts = state.recent.filter(r => r.verdict === 'roast' && !r.vetoedAt && !r.retractedAt);
  const last = attempts.sort((a, b) => (b.deliveryUpdatedAt || b.ts) - (a.deliveryUpdatedAt || a.ts))[0];
  const mode = homeState(state, { live: LIVE });
  renderDelivery(ctx, last, mode);
  paintHome(ctx, mode);
  $('#try').onclick = () => configured(store.state) ? tryOne(ctx) : nextExample(ctx);
  $('#replay-watch').onclick = () => {
    if (store.preview?.kind === 'replay') {
      store.preview = null;
      renderMain(ctx);
    } else if (!configured(store.state)) tryOne(ctx);
  };
  const replayMode = store.preview?.kind === 'replay' && store.preview.replay;
  $('#feedback-card').hidden = !replayMode;
  if (replayMode) {
    const key = [store.lang, replayMode.ranAt, store.preview.step].join(':');
    if (box.dataset.step !== key) box.innerHTML = renderReplayHtml(ctx, store.preview);
    box.dataset.step = key;
  } else {
    delete box.dataset.step;
    box.replaceChildren();
  }
  if (flash) {
    const target = store.preview ? $('#instant-preview') : $('#log-card');
    target.classList.remove('flash');
    void target.offsetWidth;
    target.classList.add('flash');
  }
  if (replayMode) {
    const rp = store.preview;
    const nextBtn = $('#replay-next');
    if (nextBtn) nextBtn.onclick = () => {
      rp.step = Math.min(rp.replay.steps.length, (rp.step || 1) + 1);
      renderMain(ctx);
      const focusTarget = document.querySelector('#replay-next') || document.querySelector('#replay-config');
      if (focusTarget) focusTarget.focus();
    };
    const allBtn = $('#replay-all');
    if (allBtn) allBtn.onclick = () => {
      rp.step = rp.replay.steps.length;
      renderMain(ctx);
      const focusTarget = document.querySelector('#replay-config');
      if (focusTarget) focusTarget.focus();
    };
    const cfgBtn = $('#replay-config');
    if (cfgBtn) cfgBtn.onclick = () => {
      store.preview = null;
      renderMain(ctx);
      if (!$('#setup').hidden && store.activeTab === 'overview') $('#key').focus();
      else navigateTo('model', '#provider-id', { focus: true });
    };
  }
  paintQuickResult(ctx, $('#quick-result'), store.quickResult);
}

// ---------- anger meter card ----------
function angerStages(state) {
  return state?.anger?.stages?.length ? state.anger.stages : ANGER_STAGES_FALLBACK;
}
function angerStageFor(state, pct) {
  const stages = angerStages(state);
  let matched = stages[0];
  for (const s of stages) {
    if (pct >= s.min) matched = s;
  }
  return matched;
}

export function updateAngerMeter(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, pick, bleep, formatPercent } = i18n;
  const state = store.state;
  if (!state) return;
  const liveLevel = Math.min(100, Math.max(0, Number(state.anger?.level) || 0));
  const isSim = store.angerSim !== null;
  const pct = isSim ? store.angerSim : liveLevel;
  const stage = angerStageFor(state, pct);
  const fireLevel = isSim ? stage.fireLevel : (state.anger?.fireLevel || stage.fireLevel);
  const fireMeta = state.catalog?.fireLevels?.[fireLevel];
  const fireName = fireMeta ? pick(fireMeta.name) : `${fireLevel}/5`;

  const frame = pct === 0 ? 0 : Math.min(5, Math.ceil(pct / 20));
  $('#rage-pilot').setAttribute('src', `art/pilot-${frame}.svg`);
  $('.anger-panel').classList.toggle('simulating', isSim);
  $('#anger-pct').textContent = formatPercent(pct);
  $('#anger-panel-label').textContent = t(isSim ? 'angerSimMode' : 'angerCurrent');
  const sim = $('#anger-sim');
  if (!isSim || document.activeElement !== sim) sim.value = String(pct);
  sim.setAttribute('aria-label', t('angerSimHint'));
  sim.style.setProperty('--fill', `${pct}%`);
  $('#anger-sim-live').hidden = !isSim;
  $('#anger-sim-status').textContent = isSim && LIVE ? `${t('angerLiveMode')} ${formatPercent(liveLevel)}` : '';
  $('#anger-fire-pill').textContent = t('angerFirePill', { n: fireLevel, name: fireName });
  $('#anger-stage-label').textContent = pick(stage.label);
  $('#anger-quote').innerHTML = bleep(pick(stage.sample));
}

export function renderAnger(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const progressive = store.state.config?.angerMode === 'progressive';
  const modeBtn = $('#anger-mode');
  modeBtn.setAttribute('aria-checked', String(progressive));
  modeBtn.setAttribute('aria-label', i18n.t('angerModeLabel'));
  modeBtn.disabled = !LIVE;

  const liveLevel = Math.min(100, Math.max(0, Number(store.state.anger?.level) || 0));
  const resetBtn = $('#anger-reset');
  resetBtn.hidden = !(LIVE && liveLevel > 0);
  updateAngerMeter(ctx);
}

// ---------- personal voice card ----------
function voicePatienceLabel(t, p) {
  if (p === 'impatient') return t('voicePatienceImpatient');
  if (p === 'patient') return t('voicePatiencePatient');
  return t('voicePatienceNormal');
}

function renderVoiceCandidates(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, esc } = i18n;
  const host = $('#voice-candidates');
  if (!host) return;
  const ro = !LIVE;
  if (!store.voiceCandidates.length) {
    host.hidden = true;
    host.innerHTML = '';
    const learnBtn = $('#voice-learn');
    if (learnBtn) learnBtn.disabled = true;
    return;
  }
  const checkedCount = store.voiceCandidates.filter((c) => c.checked).length;
  host.hidden = false;
  host.innerHTML = `
    <div class="voice-cand-head">
      <span id="voice-cand-count">${esc(t('voiceSelectedCount', { c: checkedCount, t: store.voiceCandidates.length }))}</span>
      <button id="voice-toggle-all" class="link-btn" type="button" ${ro ? 'disabled' : ''}>${esc(t('voiceToggleAll'))}</button>
    </div>
    <div class="voice-cand-list">
      ${store.voiceCandidates.map((c, i) => `
        <label class="voice-cand">
          <input type="checkbox" data-voice-idx="${i}" ${c.checked ? 'checked' : ''} ${ro ? 'disabled' : ''}>
          <span>${esc(c.text)}${c.source && c.source !== 'import' ? ` <em class="tag grey">${esc(c.source)}</em>` : ''}</span>
        </label>
      `).join('')}
    </div>`;
  const learnBtn = $('#voice-learn');
  if (learnBtn) learnBtn.disabled = ro || store.voiceBusy || checkedCount === 0;

  const toggleAll = $('#voice-toggle-all');
  if (toggleAll) {
    toggleAll.onclick = () => {
      const next = checkedCount < store.voiceCandidates.length;
      for (const c of store.voiceCandidates) c.checked = next;
      renderVoiceCandidates(ctx);
    };
  }
  for (const cb of host.querySelectorAll('[data-voice-idx]')) {
    cb.onchange = () => {
      const idx = Number(cb.dataset.voiceIdx);
      if (store.voiceCandidates[idx]) store.voiceCandidates[idx].checked = cb.checked;
      renderVoiceCandidates(ctx);
    };
  }
}

export function renderVoiceEvolution(ctx) {
  const { store, i18n, api, load, save, toast, LIVE, $ } = ctx;
  const { t, esc, pick, bleep, formatNumber, formatPercent } = i18n;
  const host = $('#voice-evolution');
  const state = store.state;
  if (!host || !state) return;
  const ro = !LIVE;
  const enabled = state.config?.voiceEvolution === true;
  const evo = state.voiceProfile?.evolution || null;
  const observedPrompts = Number(evo?.observedPrompts || 0);
  const observedRants = Number(evo?.observedRants || 0);
  const hasData = observedPrompts > 0 || observedRants > 0;
  const stages = t('voiceEvolveStages');
  const stageIdx = Math.max(0, Math.min(3, Number(evo?.stage || 0)));

  const triggerLabel = (key) => {
    const entry = state?.voiceTriggers?.[key];
    return entry ? pick(entry) : key;
  };

  let panelHtml = '';
  if (enabled || hasData) {
    if (!hasData) {
      panelHtml = `<div class="voice-evo-panel"><p class="voice-hint">${esc(t('voiceEvolveEmpty'))}</p></div>`;
    } else {
      const swearChips = Object.entries(evo.swears || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([w, n]) => `<span class="voice-chip">${bleep(w)} <em>×${esc(formatNumber(n))}</em></span>`);
      const catchChips = Object.entries(evo.catchphrases || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([w, n]) => `<span class="voice-chip">${esc(w)} <em>×${esc(formatNumber(n))}</em></span>`);
      const allChips = [...swearChips, ...catchChips].slice(0, 12).join('');

      const triggerTags = Object.entries(evo.triggers || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k, n]) => `<span class="tag">${esc(triggerLabel(k))} · ${esc(formatNumber(n))}</span>`)
        .join('');

      const lenStyle = evo.lengthStats?.style || 'short';
      const avgChars = Number(evo.lengthStats?.avgChars || 0);
      const lenKey = lenStyle === 'long' ? 'voiceEvolveLenLong' : lenStyle === 'medium' ? 'voiceEvolveLenMedium' : 'voiceEvolveLenShort';

      const tolEntries = Object.entries(evo.agentTolerance || {}).sort((a, b) => a[1].score - b[1].score);
      const tolHtml = tolEntries.length
        ? `<div class="voice-evo-block">
            <span class="voice-evo-label">${esc(t('voiceEvolveTolerance'))}</span>
            <div class="voice-tol-list">
              ${tolEntries.map(([agent, info]) => {
                const pct = Math.max(0, Math.min(100, Math.round(Number(info.score ?? 0.5) * 100)));
                const cls = info.patience === 'patient' ? 'is-patient' : info.patience === 'normal' ? 'is-normal' : '';
                return `<div class="voice-tol-row">
                  <span class="voice-tol-agent" title="${esc(agent)}">${esc(agent)}</span>
                  <span class="voice-tol-track"><i class="${cls}" style="width:${pct}%"></i></span>
                  <span class="voice-tol-score"><span class="tag grey">${esc(voicePatienceLabel(t, info.patience))}</span><span>${esc(formatPercent(pct))}</span></span>
                </div>`;
              }).join('')}
            </div>
          </div>`
        : '';

      const ab = evo.abandonment || {};
      const cuesHtml = Array.isArray(ab.cues) && ab.cues.length
        ? `<ul class="voice-evo-cues">${ab.cues.slice(-3).map((c) => `<li>${bleep(c)}</li>`).join('')}</ul>`
        : '';

      panelHtml = `
        <div class="voice-evo-panel">
          <div class="voice-evo-meta">
            <span id="voice-evolve-stage" class="tag">${esc(stages[stageIdx])}</span>
            <span>${esc(t('voiceEvolveObserved', { p: formatNumber(observedPrompts), r: formatNumber(observedRants) }))}</span>
          </div>
          ${allChips ? `<div class="voice-evo-block"><span class="voice-evo-label">${esc(t('voiceEvolveSwears'))}</span><div class="voice-chips">${allChips}</div></div>` : ''}
          ${triggerTags ? `<div class="voice-evo-block"><span class="voice-evo-label">${esc(t('voiceEvolveTriggers'))}</span><div class="voice-chips">${triggerTags}</div></div>` : ''}
          <div class="voice-evo-block">
            <span class="voice-evo-label">${esc(t('voiceEvolveLength'))}</span>
            <span class="voice-evo-val">${esc(t(lenKey, { n: formatNumber(avgChars) }))}</span>
          </div>
          ${tolHtml}
          ${ab.events > 0 ? `
            <div class="voice-evo-block">
              <span class="voice-evo-label">${esc(t('voiceEvolveAbandon'))}</span>
              <span class="voice-evo-val">${esc(t('voiceEvolveAbandonVal', { n: formatNumber(ab.avgTurnsBeforeQuit || 0), e: formatNumber(ab.events) }))}</span>
              ${cuesHtml}
            </div>` : ''}
          ${LIVE ? `<div><button id="voice-evolve-reset" class="btn small ghost" type="button">${esc(t('voiceEvolveReset'))}</button></div>` : ''}
        </div>`;
    }
  }

  host.innerHTML = `
    <div class="voice-evo-head">
      <div class="voice-evo-title-wrap">
        <span class="voice-evo-title">${esc(t('voiceEvolveTitle'))}</span>
        <span class="voice-evo-note">${esc(t('voiceEvolveNote'))}</span>
      </div>
      <label class="anger-switch-wrap">
        <span class="anger-switch-label">${esc(t('voiceEvolveToggle'))}</span>
        <button id="voice-evolve-toggle" class="check" type="button" role="switch" aria-checked="${enabled}" aria-label="${esc(t('voiceEvolveToggle'))}" ${ro ? 'disabled' : ''}></button>
      </label>
    </div>
    ${panelHtml}`;

  const tog = $('#voice-evolve-toggle');
  if (tog) tog.onclick = () => save({ voiceEvolution: !enabled });
  const rst = $('#voice-evolve-reset');
  if (rst) rst.onclick = async () => {
    rst.disabled = true;
    try {
      await api('/api/voice/evolve-reset', {});
      toast(t('voiceEvolveResetOk'), 'ok');
      await load();
    } finally {
      if ($('#voice-evolve-reset')) $('#voice-evolve-reset').disabled = false;
    }
  };
}

export function renderVoice(ctx) {
  const { store, i18n, api, load, save, toast, LIVE, $ } = ctx;
  const { t, esc, bleep, formatNumber } = i18n;
  renderVoiceEvolution(ctx);
  const state = store.state;
  const vp = state.voiceProfile || null;
  const status = $('#voice-status');
  status.className = `pill${vp ? ' on' : ''}`;
  status.textContent = vp ? t('voiceTrainedPill', { n: formatNumber(vp.sampleCount || vp.samples?.length || 0) }) : t('voiceUntrainedPill');

  const body = $('#voice-body');
  const ro = !LIVE;
  if (vp && !store.voiceEditing) {
    const isPersonal = state.config?.persona === 'personal';
    const srcLabel = vp.source === 'llm' ? t('voiceSourceLLM') : t('voiceSourceLocal');
    const chips = (vp.catchphrases || []).map((c) => `<span class="voice-chip">${esc(c)}</span>`).join('');
    const habits = (vp.habits || []).map((h) => `<li>${esc(h)}</li>`).join('');
    const avoid = (vp.avoid || []).map((a) => `<li>${esc(a)}</li>`).join('');
    const samples = (vp.samples || []).map((s) => `<li>${bleep(s)}</li>`).join('');
    body.innerHTML = `
      <div class="voice-profile">
        <div class="voice-meta">
          <span class="tag">${esc(voicePatienceLabel(t, vp.patience))}</span>
          <span class="tag grey">${esc(srcLabel)}</span>
        </div>
        ${vp.summary ? `<p class="voice-summary">${esc(vp.summary)}</p>` : ''}
        ${vp.tone ? `<p class="voice-tone">${esc(vp.tone)}</p>` : ''}
        ${chips ? `<div class="voice-chips">${chips}</div>` : ''}
        ${habits ? `<ul class="voice-list" aria-label="${esc(t('voiceHabits'))}">${habits}</ul>` : ''}
        ${avoid ? `<ul class="voice-list" aria-label="${esc(t('voiceAvoid'))}">${avoid}</ul>` : ''}
        ${samples ? `<details class="voice-samples"><summary>${esc(t('voiceSamplesSummary', { n: formatNumber(vp.samples.length) }))}</summary><ul>${samples}</ul></details>` : ''}
        ${LIVE ? `
          <div class="voice-actions">
            <button id="voice-activate" class="btn small" type="button" ${isPersonal ? 'disabled' : ''}>${esc(isPersonal ? t('voiceActive') : t('voiceUse'))}</button>
            <button id="voice-edit" class="btn small ghost" type="button">${esc(t('voiceEdit'))}</button>
            <button id="voice-delete" class="btn small ghost" type="button">${esc(t('voiceDelete'))}</button>
          </div>` : ''}
      </div>`;
    const act = $('#voice-activate');
    if (act && !isPersonal) act.onclick = () => save({ persona: 'personal' });
    const ed = $('#voice-edit');
    if (ed) ed.onclick = () => { store.voiceEditing = true; store.voiceHint = ''; renderVoice(ctx); };
    const del = $('#voice-delete');
    if (del) del.onclick = async () => {
      del.disabled = true;
      try {
        await api('/api/voice/delete', {});
        store.voiceEditing = false;
        store.voiceCandidates = [];
        store.voiceHint = '';
        toast(t('voiceDeletedOk'));
        await load();
      } finally {
        if ($('#voice-delete')) $('#voice-delete').disabled = false;
      }
    };
    return;
  }

  if (document.activeElement === $('#voice-input')) return;

  body.innerHTML = `
    <div class="voice-import">
      <textarea id="voice-input" class="voice-textarea" rows="4" placeholder="${esc(t('voicePlaceholder'))}" ${ro ? 'disabled' : ''}></textarea>
      <div class="voice-actions">
        <label class="btn small ghost voice-file-label${ro ? ' is-disabled' : ''}">
          <input id="voice-file" type="file" accept=".txt,.md,.json,.jsonl" hidden ${ro ? 'disabled' : ''}>
          <span>${esc(t('voiceUpload'))}</span>
        </label>
        <button id="voice-parse" class="btn small ghost" type="button" ${ro || store.voiceBusy ? 'disabled' : ''}>${esc(t('voiceParse'))}</button>
        <button id="voice-scan" class="btn small ghost" type="button" ${ro || store.voiceBusy ? 'disabled' : ''}>${esc(t('voiceScan'))}</button>
        ${store.voiceEditing && vp ? `<button id="voice-cancel" class="btn small ghost" type="button">${esc(t('voiceCancel'))}</button>` : ''}
      </div>
      ${ro ? `<p class="voice-hint">${esc(t('voiceReadOnly'))}</p>` : ''}
      ${store.voiceHint ? `<p class="voice-hint">${esc(store.voiceHint)}</p>` : ''}
      <div id="voice-candidates" class="voice-candidates" hidden></div>
      <div class="voice-actions">
        <button id="voice-learn" class="btn" type="button" disabled>${esc(store.voiceBusy ? t('voiceLearning') : t('voiceLearn'))}</button>
      </div>
    </div>`;

  const input = $('#voice-input');
  input.value = store.voiceDraft;
  input.oninput = () => { store.voiceDraft = input.value; };

  const parseText = async (rawText) => {
    if (ro) return;
    store.voiceBusy = true;
    store.voiceHint = '';
    const parseBtn = $('#voice-parse');
    if (parseBtn) parseBtn.disabled = true;
    try {
      const r = await api('/api/voice/parse', { text: rawText });
      const list = Array.isArray(r.samples) ? r.samples : [];
      store.voiceCandidates = list.map((text) => ({ text, source: 'import', checked: true }));
      if (!store.voiceCandidates.length) store.voiceHint = t('voiceNoSamples');
    } catch (err) {
      store.voiceHint = err.message;
    } finally {
      store.voiceBusy = false;
      renderVoice(ctx);
    }
  };

  const fileInput = $('#voice-file');
  if (fileInput) fileInput.onchange = () => {
    const file = fileInput.files?.[0];
    if (!file || ro) return;
    const reader = new FileReader();
    reader.onload = () => {
      store.voiceDraft = String(reader.result || '');
      input.value = store.voiceDraft;
      parseText(store.voiceDraft);
    };
    reader.readAsText(file);
  };

  const parseBtn = $('#voice-parse');
  if (parseBtn) parseBtn.onclick = () => parseText(input.value);

  const scanBtn = $('#voice-scan');
  if (scanBtn) scanBtn.onclick = async () => {
    if (ro) return;
    store.voiceBusy = true;
    store.voiceHint = '';
    scanBtn.disabled = true;
    try {
      const r = await api('/api/voice/scan-local', {});
      const list = Array.isArray(r.candidates) ? r.candidates : [];
      store.voiceCandidates = list.map((c) => ({ text: c.text, source: c.source || '', checked: true }));
      if (!store.voiceCandidates.length) store.voiceHint = t('voiceScanEmpty');
    } catch (err) {
      store.voiceHint = err.message;
    } finally {
      store.voiceBusy = false;
      renderVoice(ctx);
    }
  };

  const cancelBtn = $('#voice-cancel');
  if (cancelBtn) cancelBtn.onclick = () => {
    store.voiceEditing = false;
    store.voiceCandidates = [];
    store.voiceHint = '';
    renderVoice(ctx);
  };

  const learnBtn = $('#voice-learn');
  if (learnBtn) learnBtn.onclick = async () => {
    if (ro) return;
    const samples = store.voiceCandidates.filter((c) => c.checked).map((c) => c.text);
    if (!samples.length) return;
    store.voiceBusy = true;
    learnBtn.disabled = true;
    learnBtn.textContent = t('voiceLearning');
    try {
      await api('/api/voice/learn', { samples, useLLM: Boolean(state.key?.configured ?? state.key?.present), activate: true });
      store.voiceEditing = false;
      store.voiceDraft = '';
      store.voiceCandidates = [];
      store.voiceHint = '';
      store.voiceBusy = false;
      toast(t('voiceLearnOk'), 'ok');
      await load();
    } catch (err) {
      store.voiceBusy = false;
      store.voiceHint = err.message;
      renderVoice(ctx);
    }
  };

  renderVoiceCandidates(ctx);
}

// ---------- community persona workshop ----------
function workshopItems(state) {
  const ws = state?.workshop || {};
  const catalog = Array.isArray(ws.catalog) ? ws.catalog : [];
  const installed = Array.isArray(ws.installed) ? ws.installed : [];
  const installedMap = new Map(installed.map((p) => [p.id, p]));
  const seen = new Set();
  const merged = [];
  for (const item of catalog) {
    seen.add(item.id);
    const inst = installedMap.get(item.id);
    merged.push({ ...(inst || item), installed: Boolean(inst), isCustom: false });
  }
  for (const inst of installed) {
    if (seen.has(inst.id)) continue;
    merged.push({ ...inst, installed: true, isCustom: true });
  }
  return merged;
}

export function buildWorkshopLocalized(fields, lang, existing = null) {
  const baseKey = String(lang || 'en').startsWith('es') ? 'es' : (lang || 'en');
  const out = existing && typeof existing === 'object' ? { ...existing } : {};
  for (const [k, v] of Object.entries(fields || {})) {
    const trimmed = String(v || '').trim();
    if (trimmed) out[k] = trimmed;
  }
  const primary = [baseKey, 'es', 'en', 'zh']
    .map((k) => String(fields?.[k] || '').trim())
    .find(Boolean) || '';
  if (primary && !out[baseKey]) out[baseKey] = primary;
  if (primary && !out.zh && !out.en) out.en = primary;
  return out;
}

export function buildWorkshopPackPayload(ctx, existingPack = null) {
  const { store, $ } = ctx;
  const lang = store.lang || 'en';
  return {
    id: $('#ws-id').value.trim(),
    author: $('#ws-author').value.trim() || 'community',
    name: buildWorkshopLocalized({
      zh: $('#ws-name-zh')?.value,
      en: $('#ws-name-en')?.value,
      es: $('#ws-name-es')?.value,
    }, lang, existingPack?.name),
    tagline: buildWorkshopLocalized({
      zh: $('#ws-tag-zh')?.value,
      en: $('#ws-tag-en')?.value,
      es: $('#ws-tag-es')?.value,
    }, lang, existingPack?.tagline),
    tags: splitListInput($('#ws-tags').value),
    style: $('#ws-style').value.trim(),
    catchphrases: splitListInput($('#ws-catchphrases').value),
    examples: String($('#ws-examples').value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean),
    avoid: splitListInput($('#ws-avoid').value),
    rage: $('#ws-rage').getAttribute('aria-checked') === 'true',
  };
}

export function renderWorkshop(ctx) {
  const { store, i18n, api, load, save, toast, LIVE, $ } = ctx;
  const { t, esc, pick, formatNumber } = i18n;
  const card = $('#workshop-card');
  if (!card) return;
  const ro = !LIVE;
  const items = workshopItems(store.state);
  const installedCount = items.filter((p) => p.installed).length;
  $('#workshop-count').textContent = t('workshopInstalledCount', { n: formatNumber(installedCount) });

  const tabCurated = $('#workshop-tab-curated');
  const tabCreate = $('#workshop-tab-create');
  const paneCurated = $('#workshop-curated-pane');
  const paneCreate = $('#workshop-create-pane');
  if (tabCurated && tabCreate && paneCurated && paneCreate) {
    const isCurated = store.workshopTab !== 'create';
    tabCurated.setAttribute('aria-selected', String(isCurated));
    tabCreate.setAttribute('aria-selected', String(!isCurated));
    tabCurated.classList.toggle('ghost', !isCurated);
    tabCreate.classList.toggle('ghost', isCurated);
    paneCurated.hidden = !isCurated;
    paneCreate.hidden = isCurated;
  }

  const searchEl = $('#workshop-search');
  if (searchEl) {
    searchEl.placeholder = t('workshopSearchPlaceholder');
    searchEl.setAttribute('aria-label', t('workshopSearchPlaceholder'));
    if (document.activeElement !== searchEl && searchEl.value !== store.workshopSearch) searchEl.value = store.workshopSearch;
  }
  const importInput = $('#workshop-import-input');
  if (importInput) {
    importInput.placeholder = t('workshopImportPlaceholder');
    importInput.disabled = ro;
  }

  const allTags = ['all', ...new Set(items.flatMap((p) => (Array.isArray(p.tags) ? p.tags : [])))];
  const tagsEl = $('#workshop-tags');
  if (tagsEl) {
    tagsEl.innerHTML = allTags
      .map((tag) => `<button type="button" data-ws-tag="${esc(tag)}" aria-pressed="${store.workshopTag === tag}">${esc(tag === 'all' ? t('workshopTagAll') : tag)}</button>`)
      .join('');
    for (const btn of tagsEl.querySelectorAll('[data-ws-tag]')) {
      btn.onclick = () => { store.workshopTag = btn.dataset.wsTag; renderWorkshop(ctx); };
    }
  }

  const q = store.workshopSearch.trim().toLowerCase();
  const filtered = items.filter((p) => {
    if (store.workshopTag !== 'all' && !(p.tags || []).includes(store.workshopTag)) return false;
    if (!q) return true;
    const hay = [p.id, p.author, ...Object.values(p.name || {}), ...Object.values(p.tagline || {}), ...(p.tags || [])]
      .filter(Boolean).join(' ').toLowerCase();
    return hay.includes(q);
  });

  const grid = $('#workshop-grid');
  if (grid) {
    if (!filtered.length) {
      grid.innerHTML = `<p class="sub">${esc(t('workshopEmpty'))}</p>`;
    } else {
      grid.innerHTML = filtered.map((p) => {
        const isActive = store.state?.config?.persona === p.id;
        const tagsHtml = (p.tags || []).slice(0, 4).map((tg) => `<span class="workshop-tag">${esc(tg)}</span>`).join('');
        const statusBadge = p.installed ? `<span class="pill on">${esc(isActive ? t('workshopActive') : t('workshopInstalled'))}</span>` : '';
        const actionBtns = p.installed
          ? `
            <button type="button" class="btn small ${isActive ? 'ghost' : ''}" data-ws-use="${esc(p.id)}" ${ro || isActive ? 'disabled' : ''}>${esc(isActive ? t('workshopActive') : t('workshopUse'))}</button>
            <button type="button" class="btn small ghost" data-ws-code="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopCopyCode'))}</button>
            <button type="button" class="btn small danger" data-ws-uninstall="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopUninstall'))}</button>`
          : `
            <button type="button" class="btn small" data-ws-install="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopInstall'))}</button>
            <button type="button" class="btn small ghost" data-ws-code="${esc(p.id)}" ${ro ? 'disabled' : ''}>${esc(t('workshopCopyCode'))}</button>`;
        return `
          <article class="workshop-item${isActive ? ' is-active' : ''}" data-ws-card="${esc(p.id)}">
            <div>
              <div class="workshop-item-head">
                <div>
                  <div class="workshop-item-title">${esc(pick(p.name))}</div>
                  <div class="workshop-item-author">@${esc(p.author || 'community')} · v${esc(p.version || '1.0.0')}</div>
                </div>
                ${statusBadge}
              </div>
              <p class="workshop-item-tag">${esc(pick(p.tagline))}</p>
            </div>
            <div>
              <div class="workshop-item-tags">${tagsHtml}</div>
              <div class="workshop-item-actions">${actionBtns}</div>
            </div>
          </article>`;
      }).join('');

      for (const b of grid.querySelectorAll('[data-ws-install]')) {
        b.onclick = async () => {
          b.disabled = true;
          try {
            const r = await api('/api/workshop/install', { id: b.dataset.wsInstall });
            toast(t('workshopInstallOk', { name: pick(r.pack?.name) || b.dataset.wsInstall }), 'ok');
            await load();
          } catch (err) {
            toast(err.message, 'err');
            b.disabled = false;
          }
        };
      }
      for (const b of grid.querySelectorAll('[data-ws-use]')) {
        b.onclick = async () => {
          store.preview = null;
          await save({ persona: b.dataset.wsUse });
        };
      }
      for (const b of grid.querySelectorAll('[data-ws-uninstall]')) {
        b.onclick = async () => {
          b.disabled = true;
          const id = b.dataset.wsUninstall;
          try {
            await api('/api/workshop/uninstall', { id });
            toast(t('workshopUninstallOk', { id }));
            await load();
          } catch (err) {
            toast(err.message, 'err');
            b.disabled = false;
          }
        };
      }
      for (const b of grid.querySelectorAll('[data-ws-code]')) {
        b.onclick = async () => {
          try {
            const r = await api(`/api/workshop/export?id=${encodeURIComponent(b.dataset.wsCode)}`);
            store.workshopExportCode = r.shareCode || '';
            if (await copyTextToClipboard(store.workshopExportCode)) {
              toast(t('workshopCodeCopied'), 'ok');
            } else {
              store.workshopTab = 'create';
              renderWorkshop(ctx);
            }
          } catch {
            toast(t('workshopCodeFail'), 'err');
          }
        };
      }
    }
  }

  const exportBox = $('#workshop-export-box');
  const exportCodeEl = $('#workshop-export-code');
  if (exportBox && exportCodeEl) {
    exportBox.hidden = !store.workshopExportCode;
    exportCodeEl.textContent = store.workshopExportCode || '';
  }

  for (const sel of ['#workshop-import-btn', '#workshop-export-personal', '#ws-create-submit', '#ws-rage']) {
    const el = $(sel);
    if (el) el.disabled = ro;
  }
}

// ---------- AI 受气报告 (day / week / month / year Wrapped) ----------
const REPORT_PERIODS = ['day', 'week', 'month', 'year'];

export function currentReport(store) {
  const state = store.state;
  const todayStr = state?.dailyReport?.date || localDateStr(state?.now);
  const period = REPORT_PERIODS.includes(store.reportPeriod) ? store.reportPeriod : 'day';
  const anchor = store.reportDate || todayStr;
  const cache = store.reportCache;
  if (period === 'day') {
    if (cache && (cache.period || 'day') === 'day' && cache.date === anchor && anchor !== todayStr) return cache;
    if (anchor === todayStr && state?.dailyReport) return state.dailyReport;
    if (cache && (cache.period || 'day') === 'day' && cache.date === anchor) return cache;
    return state?.dailyReport || {
      date: todayStr,
      period: 'day',
      periodKey: todayStr,
      anchor: todayStr,
      range: { start: todayStr, end: todayStr, key: todayStr },
      roasts: state?.stats?.today?.roasts || 0,
      delivered: state?.stats?.today?.delivered || 0,
      passes: 0,
      judged: state?.stats?.today?.judged || 0,
      generated: 0,
      charsSaved: state?.stats?.today?.charsSaved || 0,
      minutesSaved: 0,
      fakeDoneCaught: 0,
      agents: [],
      availableDates: [todayStr],
    };
  }
  if (cache && cache.period === period && cache.date === anchor) return cache;
  return {
    date: anchor,
    anchor,
    period,
    periodKey: '',
    range: { start: anchor, end: anchor, key: '' },
    roasts: 0,
    delivered: 0,
    passes: 0,
    judged: 0,
    generated: 0,
    charsSaved: 0,
    minutesSaved: 0,
    fakeDoneCaught: 0,
    agents: [],
    bestRoast: null,
    topAgent: null,
    bestRework: null,
    rework: { total: 0, recovered: 0, passRate: null, best: null },
    rank: { level: 0 },
    available: [{ anchor, key: period, start: anchor, end: anchor }],
    availableDates: [todayStr],
  };
}

function formatReportDate(i18n, ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  return i18n.formatDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0), { dateStyle: 'medium' });
}

function reportOptionLabel(i18n, period, item, todayStr) {
  const { t } = i18n;
  const start = item.start || item.anchor || item.date || '';
  const end = item.end || start;
  const parse = (ymd) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : new Date(ymd);
  };
  if (period === 'day') {
    const label = formatReportDate(i18n, start);
    return start === todayStr ? `${label} · ${t('reportToday')}` : label;
  }
  if (period === 'week') {
    const fmt = (ymd) => i18n.formatDate(parse(ymd), { month: 'short', day: 'numeric' });
    return `${fmt(start)} – ${fmt(end)} · ${String(start).slice(0, 4)}`;
  }
  if (period === 'month') return i18n.formatDate(parse(start), { year: 'numeric', month: 'long' });
  return `${String(start).slice(0, 4)} · ${t('reportPeriodYear')}`;
}

export function renderReport(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, esc, formatNumber, formatDate } = i18n;
  const report = currentReport(store);
  const period = reportPeriod(report);
  const todayStr = store.state?.dailyReport?.date || localDateStr(store.state?.now);
  for (const btn of document.querySelectorAll('[data-report-period]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.reportPeriod === period));
    btn.disabled = !LIVE;
  }

  let options;
  if (period === 'day') {
    const dates = store.state?.dailyReport?.availableDates?.length ? store.state.dailyReport.availableDates : [report.date];
    const today = store.state?.dailyReport?.date || todayStr;
    options = [...new Set([report.date, today, ...dates])]
      .filter(Boolean)
      .map((d) => ({ value: d, label: reportOptionLabel(i18n, 'day', { start: d }, today) }));
  } else {
    const list = Array.isArray(report.available) && report.available.length
      ? [...report.available]
      : [{ anchor: report.anchor || report.date, start: report.range?.start || report.date, end: report.range?.end || report.date }];
    const currentAnchor = report.anchor || report.date;
    if (!list.some((x) => x.anchor === currentAnchor)) list.unshift({ anchor: currentAnchor, start: report.range?.start, end: report.range?.end });
    options = list.map((x) => ({ value: x.anchor, label: reportOptionLabel(i18n, period, x, todayStr) }));
  }
  const sel = $('#report-date');
  sel.setAttribute('aria-label', t('reportTitle'));
  sel.innerHTML = options
    .map((o) => `<option value="${esc(o.value)}" ${o.value === (report.date || report.anchor) ? 'selected' : ''}>${esc(o.label)}</option>`)
    .join('');
  sel.disabled = !LIVE;

  const kicker = reportKicker(t, report);
  const headline = reportHeadline(t, report);
  const rangeText = reportRangeLabel(report, { formatDate });
  const sub = `${rangeText} · ${t('reportAutoStats')}`;
  const agents = Array.isArray(report.agents) ? report.agents : [];
  const maxRoasts = Math.max(1, ...agents.map((a) => Number(a.roasts) || 0));
  const barsHtml = agents.length
    ? agents.map((a) => {
        const count = Number(a.roasts) || 0;
        const pct = count > 0 ? Math.max(4, Math.round((count / maxRoasts) * 100)) : 0;
        return `<div class="report-bar-row">
          <span class="report-bar-name" title="${esc(a.name)}">${esc(a.name)}</span>
          <span class="report-bar-track"><i style="width:${pct}%"></i></span>
          <span class="report-bar-count">${esc(formatNumber(count))}</span>
        </div>`;
      }).join('')
    : `<p class="report-empty">${esc(t(period === 'day' ? 'reportEmptyAgents' : 'reportTopAgentEmpty'))}</p>`;

  const topAgent = report.topAgent || null;
  const topAgentHtml = topAgent
    ? `<div class="wrapped-agent-row"><b class="wrapped-agent">${esc(topAgent.name)}</b><span class="wrapped-crown" aria-hidden="true">👑</span></div>
       <p class="wrapped-quip">${esc(reportQuip(t, report))}</p>
       <p class="wrapped-agent-sub">${esc(t('reportTopAgentSub', { r: formatNumber(topAgent.roasts || 0), p: formatNumber(topAgent.pressure || 0) }))}</p>`
    : `<p class="wrapped-empty">${esc(t('reportTopAgentEmpty'))}</p>`;

  const best = report.bestRework || null;
  const bestHtml = best
    ? `<p class="wrapped-rework-quote">${esc(`${best.agentName}：「${best.roast}」`)}</p>
       <span class="wrapped-rework-outcome ${best.recovered ? 'is-ok' : 'is-warn'}">${esc(best.recovered ? t('reportBestReworkRecovered', { n: formatNumber(Math.max(1, best.turnsToPass || 1)) }) : t('reportBestReworkUnresolved'))}</span>`
    : `<p class="wrapped-empty">${esc(t('reportBestReworkEmpty'))}</p>`;

  const summaryLines = reportSummaryLines(t, report, { num: formatNumber, formatDate });
  const rateText = reportPassRateText(t, report);
  const hasRate = report?.rework?.passRate !== null && report?.rework?.passRate !== undefined && Number.isFinite(Number(report.rework.passRate));
  const rankText = reportRankText(report);
  const minutes = Math.round((Number(report.minutesSaved) || 0) * 10) / 10;

  $('#report-surface').innerHTML = `
    <div class="wrapped-head">
      <span class="wrapped-kicker">${esc(kicker)}</span>
      <h3 class="report-surface-title wrapped-headline">${esc(headline)}</h3>
      <p class="report-surface-sub wrapped-sub">${esc(sub)}</p>
    </div>
    <div class="wrapped-grid">
      <div class="wrapped-stat">
        <b id="report-roasts-val" class="wrapped-stat-val is-hot">${esc(t('reportRoastsVal', { n: formatNumber(report.roasts) }))}</b>
        <span class="wrapped-stat-label">${esc(t('reportStatRoasts'))}</span>
      </div>
      <div class="wrapped-stat">
        <b id="report-fake-val" class="wrapped-stat-val is-gold">${esc(formatNumber(report.fakeDoneCaught || 0))}</b>
        <span class="wrapped-stat-label">${esc(t('reportStatFakeDone'))}</span>
      </div>
      <div class="wrapped-stat">
        <b id="report-rate-val" class="wrapped-stat-val${hasRate ? '' : ' is-muted'}">${esc(rateText)}</b>
        <span class="wrapped-stat-label">${esc(t('reportStatPassRate'))}</span>
      </div>
      <div class="wrapped-stat">
        <b id="report-rank-val" class="wrapped-stat-val is-hot">${esc(rankText)}</b>
        <span class="wrapped-stat-label">${esc(t('reportStatRank'))}</span>
      </div>
    </div>
    <p class="wrapped-chars" id="report-chars-val">${esc(t('reportCharsLine', { c: formatNumber(report.charsSaved), m: formatNumber(minutes) }))}</p>
    <hr class="report-divider">
    <div class="wrapped-section">
      <span class="wrapped-label">${esc(t(reportTopAgentLabelKey(report)))}</span>
      ${topAgentHtml}
    </div>
    <div class="wrapped-section">
      <span class="wrapped-label">${esc(t('reportBestReworkLabel'))}</span>
      ${bestHtml}
    </div>
    <div class="wrapped-section wrapped-summary">
      <span class="wrapped-label">${esc(t('reportSummaryTitle'))}</span>
      <ul id="report-summary" class="wrapped-summary-list">${summaryLines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
    </div>
    <hr class="report-divider">
    <div class="report-section-title">${esc(period === 'day' ? t('reportBoardToday') : t('reportBoardTitle'))}</div>
    <div class="report-bars">${barsHtml}</div>
    <p class="report-footer">${esc(t(period === 'day' ? 'reportFooter' : 'reportFooterLong'))} · fuckpilot.todomingo.company</p>`;
}

function reportCanvas(ctx) {
  const { store, i18n } = ctx;
  const report = currentReport(store);
  return renderDailyReportCanvas(report, {
    state: store.state,
    t: i18n.t,
    num: i18n.num,
    formatDate: i18n.formatDate,
    localDateStr,
    censor: store.censor,
  });
}

export function saveReportImage(ctx) {
  const { store } = ctx;
  const report = currentReport(store);
  const period = reportPeriod(report);
  const key = report.periodKey || report.date;
  const name = period === 'day'
    ? `fuckpilot-daily-report-${report.date}.png`
    : period === 'year'
      ? `fuckpilot-wrapped-${key}.png`
      : `fuckpilot-${period}-report-${key}.png`;
  downloadCanvasPng(reportCanvas(ctx), name);
}

export async function copyReportImage(ctx) {
  const { i18n, toast } = ctx;
  const ok = await copyCanvasPng(reportCanvas(ctx));
  toast(i18n.t(ok ? 'reportCopied' : 'reportCopyFail'), ok ? 'ok' : 'err');
}

export async function copyReportText(ctx) {
  const { store, i18n, toast } = ctx;
  const report = currentReport(store);
  const text = reportShareText(i18n.t, report, { num: i18n.num, formatDate: i18n.formatDate });
  const ok = await copyTextToClipboard(text);
  toast(i18n.t(ok ? 'reportCopiedText' : 'shareCopyTextFail'), ok ? 'ok' : 'err');
}

// ---------- floating pet card ----------
export function renderPetCard(ctx) {
  const { store, i18n, LIVE, DESKTOP, $ } = ctx;
  const { t, esc, bleep, formatNumber, formatPercent } = i18n;
  const state = store.state;
  const pet = state?.pet || {
    enabled: state?.config?.desktopPet === true,
    clickThrough: state?.config?.desktopPetClickThrough !== false,
    watchingAgent: '',
    patience: Math.max(0, 100 - (Number(state?.anger?.level) || 0)),
    mood: state?.config?.enabled === false ? 'paused' : 'calm',
    line: t('petDefaultLine'),
    subline: t('petDefaultSubline', { n: formatNumber(0) }),
  };

  const enabled = Boolean(pet.enabled);
  const clickThrough = pet.clickThrough !== false;
  const mood = MASCOT_MOODS[pet.mood] ? pet.mood : 'calm';
  const patience = Math.max(0, Math.min(100, Math.round(Number(pet.patience ?? 100))));
  const speaking = Boolean(store.ttsSpeaking || state?.tts?.status?.speaking);

  const pill = $('#pet-pill');
  pill.className = `pill${enabled ? ' on' : ''}`;
  pill.textContent = enabled ? t('petOn') : t('petOff');

  const watching = pet.watchingAgent ? t('petWatching', { a: pet.watchingAgent }) : t('petStandby');

  $('#pet-preview').innerHTML = `
    <div class="pet-widget" data-mood="${esc(mood)}">
      <div class="pet-widget-top">
        <div class="pet-widget-mascot">${renderMascotSvg(mood, { speaking, uid: 'dash-pet' })}</div>
        <div class="pet-widget-bubble">
          <div class="pet-widget-head">
            <span class="pet-widget-watching">${esc(watching)}</span>
            <span class="pet-widget-pill${clickThrough ? ' is-locked' : ''}">${esc(clickThrough ? t('petClickThroughPill') : t('petDraggablePill'))}</span>
          </div>
          <p class="pet-widget-line">${bleep(pet.line || t('petDefaultLine'))}</p>
          <p class="pet-widget-subline">${esc(pet.subline || '')}</p>
        </div>
      </div>
      <hr class="pet-widget-divider">
      <div class="pet-widget-patience">
        <div class="pet-widget-patience-row">
          <span class="pet-widget-patience-label">${esc(t('petPatience'))}</span>
          <span class="pet-widget-patience-val${patience <= 40 ? ' is-low' : ''}">${esc(formatPercent(patience))}</span>
        </div>
        <div class="pet-widget-track" aria-hidden="true"><i style="width:${patience}%"></i></div>
      </div>
    </div>`;

  const ro = !LIVE;
  const enBtn = $('#pet-enabled');
  enBtn.setAttribute('aria-checked', String(enabled));
  enBtn.setAttribute('aria-label', t('petEnableLabel'));
  enBtn.disabled = ro;

  const ctBtn = $('#pet-click-through');
  ctBtn.setAttribute('aria-checked', String(clickThrough));
  ctBtn.setAttribute('aria-label', t('petClickThroughLabel'));
  ctBtn.disabled = ro;

  $('#pet-reset-pos').hidden = !(DESKTOP && LIVE);
  $('#pet-browser-hint').hidden = DESKTOP;

  const previewLink = $('#pet-open-preview');
  if (previewLink) previewLink.href = LIVE ? 'pet.html' : 'pet.html?demo=1';
}

export async function savePetPatch(ctx, patch) {
  const { api, load, LIVE, DESKTOP, desktop } = ctx;
  if (!LIVE) return;
  await api('/api/config', patch);
  if (DESKTOP && desktop?.setPet) {
    try {
      await desktop.setPet({
        ...(patch.desktopPet !== undefined ? { enabled: Boolean(patch.desktopPet) } : {}),
        ...(patch.desktopPetClickThrough !== undefined ? { clickThrough: Boolean(patch.desktopPetClickThrough) } : {}),
      });
    } catch {}
  }
  await load();
}

// ---------- voice roast / TTS card ----------
export function ttsConfig(store) {
  return store.state?.tts || store.state?.config?.tts || {
    enabled: false,
    engine: 'system',
    voice: 'auto',
    rate: 1.0,
    volume: 85,
    minSeverity: 2,
    sfwBleep: false,
    quietHours: { enabled: false, start: '23:00', end: '08:00' },
    endpoint: '',
    model: 'tts-1',
    hasApiKey: false,
    status: { speaking: false, available: true },
  };
}

export function renderTtsStatusPill(ctx) {
  const { store, i18n, $ } = ctx;
  const { t } = i18n;
  const pill = $('#tts-status');
  if (!pill) return;
  const tts = ttsConfig(store);
  const speaking = store.ttsSpeaking || Boolean(tts.status?.speaking);
  if (speaking) {
    pill.className = 'pill warn';
    pill.textContent = t('ttsStatusSpeaking');
  } else if (!tts.enabled) {
    pill.className = 'pill';
    pill.textContent = t('ttsStatusOff');
  } else if (tts.engine === 'system' && tts.status && tts.status.available === false) {
    pill.className = 'pill warn';
    pill.textContent = t('ttsStatusUnavailable');
  } else {
    pill.className = 'pill on';
    pill.textContent = t('ttsStatusReady');
  }
}

export function paintTtsSliders(ctx, rate, volume) {
  const { i18n, $ } = ctx;
  const rEl = $('#tts-rate');
  const vEl = $('#tts-volume');
  if (rEl) rEl.style.setProperty('--fill', `${((rate - 0.5) / 1.5) * 100}%`);
  if (vEl) vEl.style.setProperty('--fill', `${volume}%`);
  const rv = $('#tts-rate-val');
  const vv = $('#tts-volume-val');
  if (rv) rv.textContent = `${i18n.formatNumber(Number(rate), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}x`;
  if (vv) vv.textContent = i18n.formatPercent(Math.round(volume));
}

export function renderTts(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, esc } = i18n;
  const card = $('#tts-card');
  if (!card) return;
  const tts = ttsConfig(store);
  const ro = !LIVE;
  const enabled = Boolean(tts.enabled);
  const engine = ['system', 'browser', 'custom'].includes(tts.engine) ? tts.engine : 'system';
  const rate = Number.isFinite(Number(tts.rate)) ? Number(tts.rate) : 1.0;
  const volume = Number.isFinite(Number(tts.volume)) ? Number(tts.volume) : 85;
  const minSeverity = Number.isFinite(Number(tts.minSeverity)) ? Number(tts.minSeverity) : 2;
  const sfwBleep = Boolean(tts.sfwBleep);
  const qh = tts.quietHours || { enabled: false, start: '23:00', end: '08:00' };

  renderTtsStatusPill(ctx);

  const enBtn = $('#tts-enabled');
  enBtn.setAttribute('aria-checked', String(enabled));
  enBtn.setAttribute('aria-label', t('ttsEnableLabel'));
  enBtn.disabled = ro;

  const engSel = $('#tts-engine');
  if (document.activeElement !== engSel) engSel.value = engine;
  engSel.setAttribute('aria-label', t('ttsEngineLabel'));
  engSel.disabled = ro;
  const engOpts = engSel.options;
  if (engOpts[0]) engOpts[0].textContent = t('ttsEngineSystem');
  if (engOpts[1]) engOpts[1].textContent = t('ttsEngineBrowser');
  if (engOpts[2]) engOpts[2].textContent = t('ttsEngineCustom');

  const voiceSel = $('#tts-voice');
  voiceSel.setAttribute('aria-label', t('ttsVoiceLabel'));
  const curVoice = tts.voice || 'auto';
  const voiceList = [...store.ttsVoices];
  if (curVoice && !voiceList.some((v) => v.id === curVoice)) {
    voiceList.push({ id: curVoice, name: curVoice, lang: '' });
  }
  voiceSel.innerHTML = voiceList
    .map((v) => `<option value="${esc(v.id)}">${esc(v.name || v.id)}${v.lang ? ` (${esc(v.lang)})` : ''}</option>`)
    .join('');
  if (document.activeElement !== voiceSel) voiceSel.value = curVoice;
  voiceSel.disabled = ro;

  const rEl = $('#tts-rate');
  if (document.activeElement !== rEl) rEl.value = String(rate);
  rEl.setAttribute('aria-label', t('ttsRateLabel'));
  rEl.disabled = ro;
  const vEl = $('#tts-volume');
  if (document.activeElement !== vEl) vEl.value = String(volume);
  vEl.setAttribute('aria-label', t('ttsVolumeLabel'));
  vEl.disabled = ro;
  paintTtsSliders(ctx, Number(rEl.value), Number(vEl.value));

  const sevSel = $('#tts-min-severity');
  if (document.activeElement !== sevSel) sevSel.value = String(minSeverity);
  sevSel.setAttribute('aria-label', t('ttsMinSeverityLabel'));
  sevSel.disabled = ro;

  const bleepBtn = $('#tts-sfw-bleep');
  bleepBtn.setAttribute('aria-checked', String(sfwBleep));
  bleepBtn.setAttribute('aria-label', t('ttsSfwBleepLabel'));
  bleepBtn.disabled = ro;

  const qBtn = $('#tts-quiet-enabled');
  qBtn.setAttribute('aria-checked', String(Boolean(qh.enabled)));
  qBtn.setAttribute('aria-label', t('ttsQuietLabel'));
  qBtn.disabled = ro;

  const qStart = $('#tts-quiet-start');
  const qEnd = $('#tts-quiet-end');
  if (document.activeElement !== qStart) qStart.value = qh.start || '23:00';
  if (document.activeElement !== qEnd) qEnd.value = qh.end || '08:00';
  qStart.setAttribute('aria-label', t('ttsQuietStart'));
  qEnd.setAttribute('aria-label', t('ttsQuietEnd'));
  qStart.disabled = ro || !qh.enabled;
  qEnd.disabled = ro || !qh.enabled;

  $('#tts-custom-fields').hidden = engSel.value !== 'custom';
  const ep = $('#tts-endpoint');
  const md = $('#tts-model');
  if (document.activeElement !== ep) ep.value = tts.endpoint || '';
  if (document.activeElement !== md) md.value = tts.model || 'tts-1';
  ep.disabled = ro;
  md.disabled = ro;
  $('#tts-api-key').disabled = ro;
  $('#tts-key-save').disabled = ro;
  $('#tts-key-status').textContent = tts.hasApiKey ? t('ttsKeySet') : t('ttsKeyUnset');

  const hintEl = $('#tts-variant-hint');
  if (hintEl) {
    const isSpanishActive =
      String(store.lang || '').startsWith('es') ||
      String(store.state?.config?.language || '').startsWith('es');
    let showHint = false;
    if (engSel.value === 'system' && isSpanishActive && store.ttsVoiceForVariant === false) {
      showHint = true;
    } else if (engSel.value === 'browser' && isSpanishActive && typeof window !== 'undefined' && window.speechSynthesis) {
      const bVoices = window.speechSynthesis.getVoices?.() || [];
      if (!hasSpanishBrowserVoice(bVoices)) showHint = true;
    }
    hintEl.hidden = !showHint;
    hintEl.textContent = showHint ? t('ttsSpanishVoiceMissing') : '';
  }

  $('#tts-test').disabled = ro;
  $('#tts-stop').disabled = ro;
}

export async function saveTtsPatch(ctx, patch) {
  const { store, save, LIVE } = ctx;
  if (!LIVE || !store.state) return;
  const cur = ttsConfig(store);
  const next = {
    ...cur,
    ...patch,
    quietHours: patch.quietHours ? { ...(cur.quietHours || {}), ...patch.quietHours } : cur.quietHours,
  };
  delete next.hasApiKey;
  delete next.status;
  await save({ tts: next });
}

function acquireBrowserTtsLock(text) {
  try {
    const key = 'fp-tts-speak-lock';
    const sig = String(text || '').slice(0, 60);
    const prev = localStorage.getItem(key);
    const now = Date.now();
    if (prev) {
      const idx = prev.indexOf('|');
      const ts = idx > 0 ? Number(prev.slice(0, idx)) : 0;
      const prevSig = idx > 0 ? prev.slice(idx + 1) : '';
      if (now - ts < 3000 && prevSig === sig) return false;
    }
    localStorage.setItem(key, `${now}|${sig}`);
    return true;
  } catch {
    return true;
  }
}

export function handleTtsEvent(ctx, ev) {
  const { store } = ctx;
  if (!ev) return;
  clearTimeout(store.ttsSpeakingTimer);
  store.ttsSpeaking = Boolean(ev.speaking);
  if (store.ttsSpeaking) {
    store.ttsSpeakingTimer = setTimeout(() => {
      store.ttsSpeaking = false;
      renderTtsStatusPill(ctx);
      if (store.state) renderPetCard(ctx);
    }, 16000);
    if (ev.browserSpeak && window.speechSynthesis && typeof SpeechSynthesisUtterance === 'function' && ev.text) {
      if (acquireBrowserTtsLock(ev.text)) {
        try {
          store.ttsActiveUtterance = null;
          window.speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(ev.text);
          store.ttsActiveUtterance = u;
          if (ev.lang) u.lang = ev.lang;
          u.rate = Math.min(2, Math.max(0.5, Number(ev.rate) || 1));
          u.volume = Math.min(1, Math.max(0, Number(ev.volume ?? 85) / 100));
          const voices = window.speechSynthesis.getVoices?.() || [];
          if (ev.voice && ev.voice !== 'auto') {
            const match = voices.find((v) => v.name === ev.voice || v.voiceURI === ev.voice);
            if (match) u.voice = match;
          } else if (voices.length) {
            const picked = pickBrowserVoice(voices, {
              targetLang: ev.lang,
              uiLocale: store.lang,
              spanishVariant: store.state?.config?.spanishVariant,
              spanishSlang: store.state?.config?.spanishSlang,
            });
            if (picked) {
              u.voice = picked;
              if (!u.lang && picked.lang) u.lang = picked.lang;
            }
          }
          u.onend = () => {
            if (store.ttsActiveUtterance !== u) return;
            store.ttsActiveUtterance = null;
            store.ttsSpeaking = false;
            renderTtsStatusPill(ctx);
            if (store.state) renderPetCard(ctx);
          };
          window.speechSynthesis.speak(u);
        } catch {}
      }
    }
  } else {
    store.ttsActiveUtterance = null;
    if (ev.browserSpeak && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }
  renderTtsStatusPill(ctx);
  if (store.state) renderPetCard(ctx);
}

// ---------- stubbornness detector card ----------
function stubbornPatterns(state) {
  return state?.stubborn?.patterns?.length ? state.stubborn.patterns : STUBBORN_FALLBACK;
}
function stubbornPatternLabel(i18n, state, item) {
  if (item && typeof item === 'object') {
    return item.matchedPhrase || i18n.pick(item.label) || item.id || '';
  }
  const found = stubbornPatterns(state).find((p) => p.id === item);
  return found ? i18n.pick(found.name) : String(item || '');
}

export function renderStubborn(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, esc, pick, bleep, formatNumber } = i18n;
  const state = store.state;
  const enabled = state?.stubborn?.enabled ?? (state?.config?.stubbornDetector !== false);
  const btn = $('#stubborn-enabled');
  btn.setAttribute('aria-checked', String(Boolean(enabled)));
  btn.setAttribute('aria-label', t('stubbornEnableLabel'));
  btn.disabled = !LIVE;

  $('#stubborn-safety').textContent = t('stubbornSafety');

  const stats = state?.stubborn?.stats?.byPattern || {};
  const patterns = stubbornPatterns(state);
  $('#stubborn-table').innerHTML = `
    <div class="stubborn-row is-head">
      <span>${esc(t('stubbornColAgent'))}</span>
      <span>${esc(t('stubbornColRoast'))}</span>
      <span class="stubborn-hits">${esc(t('stubbornColHits'))}</span>
    </div>
    ${patterns.map((p) => {
      const hits = Number(stats[p.id] || 0);
      return `<div class="stubborn-row">
        <div class="stubborn-col-agent">
          <span class="stubborn-name">${esc(pick(p.name))}</span>
          <span class="stubborn-ex">“${esc(pick(p.agentExample))}”</span>
        </div>
        <span class="stubborn-roast">${bleep(pick(p.roastStyle))}</span>
        <span class="stubborn-hits${hits > 0 ? ' is-nonzero' : ''}">${esc(formatNumber(hits))}</span>
      </div>`;
    }).join('')}`;
}

// ---------- AI 名场面 (Rage Moments) share cards ----------
const MOMENT_TYPE_LABEL_KEYS = {
  fake_done: 'shareTypeFakeDone',
  stubborn: 'shareTypeStubborn',
  facepalm: 'shareTypeFacepalm',
  admit: 'shareTypeAdmit',
  rework: 'shareTypeRework',
};
const MOMENT_REDACT_PAIRS = [
  ['secrets', 'shareRedactSecret'],
  ['path', 'shareRedactPath'],
  ['email', 'shareRedactEmail'],
  ['url', 'shareRedactUrl'],
  ['ip', 'shareRedactIp'],
  ['phone', 'shareRedactPhone'],
  ['handle', 'shareRedactHandle'],
  ['project', 'shareRedactProject'],
];

let momentsLoadPromise = null;

export function activeShareTheme(store) {
  const th = store.shareThemeOverride || store.state?.config?.shareTheme || 'dark';
  return SHARE_CANVAS_THEMES[th] ? th : 'dark';
}

export function activeShareTemplate(store) {
  const tpl = store.shareTemplate || 'duel';
  return MOMENT_TEMPLATES.includes(tpl) ? tpl : 'duel';
}

export function activeShareRatio(store) {
  const ratio = store.shareRatio || 'auto';
  return MOMENT_RATIOS.includes(ratio) ? ratio : 'auto';
}

export function momentMatchesFilterClient(card, filter) {
  if (!card) return false;
  const f = String(filter || 'all');
  if (f === 'all') return true;
  if (f === 'pinned') return Boolean(card.pinned);
  if (f === 'stubborn') {
    return Boolean(card.hasStubborn)
      || card.momentType === 'stubborn'
      || (Array.isArray(card.stubbornness) && card.stubbornness.length > 0)
      || (Array.isArray(card.types) && card.types.includes('stubborn'));
  }
  if (f === 'fake_done' || f === 'facepalm') {
    return card.momentType === f || (Array.isArray(card.types) && card.types.includes(f));
  }
  if (f === 'admit' || f === 'rework') {
    return (Array.isArray(card.types) && card.types.includes(f))
      || Boolean(card.aftermath && (f === 'admit' ? card.aftermath.admitted : card.aftermath.recovered));
  }
  return true;
}

function allMomentCards(store) {
  const base = Array.isArray(store.momentsAll)
    ? [...store.momentsAll]
    : (Array.isArray(store.state?.shareCards) ? [...store.state.shareCards] : []);
  if (store.selectedShareCardCache && !base.some((c) => c.id === store.selectedShareCardCache.id)) {
    base.unshift(store.selectedShareCardCache);
  }
  return base;
}

export function shareCardsList(store) {
  const filter = store.shareFilter || 'all';
  const list = allMomentCards(store).filter((c) => momentMatchesFilterClient(c, filter));
  if (!list.length) {
    if (filter !== 'all') return [];
    return [DEMO_SHARE_CARD];
  }
  return list;
}

export function activeShareCard(store) {
  const list = shareCardsList(store);
  if (!list.length) return { card: null, idx: -1, total: 0 };
  let idx = store.selectedShareCardId ? list.findIndex((c) => c.id === store.selectedShareCardId) : 0;
  if (idx < 0) idx = 0;
  return { card: list[idx], idx, total: list.length };
}

// Loads the full moment wall once (limit 60) from the local daemon so filters and navigation
// work offline without extra polling. Re-fetches only when a newer roast appears.
export function ensureMomentsLoaded(ctx) {
  const { store, LIVE, api } = ctx;
  if (!LIVE || !store.state || momentsLoadPromise) return momentsLoadPromise;
  const stateCards = Array.isArray(store.state.shareCards) ? store.state.shareCards : [];
  if (!stateCards.length) return null;
  const revision = store.state.recordsRevision;
  const stateSig = stateCards.map((c) => c.id).join('|');
  const loaded = Array.isArray(store.momentsAll);
  const loadedSig = loaded ? store.momentsAll.slice(0, stateCards.length).map((c) => c.id).join('|') : '';
  if (loaded && loadedSig === stateSig && store.momentsAll.length >= stateCards.length) return null;
  if (!loaded && store.momentsLoadRetryAt && Date.now() < store.momentsLoadRetryAt) return null;
  momentsLoadPromise = api('/api/share-cards?limit=60')
    .then((r) => {
      if (r?.ok && Array.isArray(r.cards)) {
        if (store.state?.recordsRevision !== revision) return;
        store.momentsAll = r.cards;
        store.momentCounts = r.counts || null;
        store.momentsLoadRetryAt = 0;
        if (store.state) renderShare(ctx);
      }
    })
    .catch(() => { store.momentsLoadRetryAt = Date.now() + 15000; })
    .finally(() => {
      momentsLoadPromise = null;
      if (store.state && store.state.recordsRevision !== revision) ensureMomentsLoaded(ctx);
    });
  return momentsLoadPromise;
}

function momentLocField(card, field, pick, fallback = '') {
  return locFieldFromCard(card || {}, field, pick, fallback);
}

function momentHeadline(card, pick, t) {
  const h = card?.headline;
  if (typeof h === 'string' && h) return h;
  if (h && typeof h === 'object') {
    const v = pick(h);
    if (v) return v;
  }
  if (card?.aftermath?.recovered) return t('shareHeadlineRework');
  if (card?.aftermath?.admitted) return t('shareHeadlineAdmit');
  const key = {
    fake_done: 'shareHeadlineFakeDone',
    stubborn: 'shareHeadlineStubborn',
    facepalm: 'shareHeadlineFacepalm',
    admit: 'shareHeadlineAdmit',
    rework: 'shareHeadlineRework',
  }[card?.momentType] || 'shareHeadlineDefault';
  return t(key);
}

function momentTypes(card) {
  const raw = Array.isArray(card?.types) && card.types.length ? card.types : [card?.momentType || 'facepalm'];
  return [...new Set(raw.filter((x) => MOMENT_TYPE_LABEL_KEYS[x]))];
}

function momentBurst(card, t) {
  const type = card?.momentType || 'facepalm';
  if (type === 'fake_done') return t('shareBurstFakeDone');
  if (type === 'stubborn') return t('shareBurstStubborn');
  if (type === 'facepalm') return t('shareBurstFacepalm');
  return t(MOMENT_TYPE_LABEL_KEYS[type] || 'shareBurstFacepalm');
}

function momentTileHtml(card, { active, t, esc, pick, num }) {
  const pinned = Boolean(card.pinned);
  const types = momentTypes(card);
  const type = MOMENT_TYPE_LABEL_KEYS[card?.momentType] ? card.momentType : (types[0] || 'facepalm');
  const burst = momentBurst(card, t).split('\n').map(esc).join('<br>');
  const headline = momentHeadline(card, pick, t);
  const drama = Number.isFinite(Number(card.drama)) ? Number(card.drama) : 0;
  const tag = String(card.tag || (card.serial ? `#${String(card.serial).padStart(4, '0')}` : '')).trim();
  const pinLabel = pinned ? t('sharePinned') : t('sharePin');
  const pinBtn = card.id && !card.isDemo
    ? `<button type="button" class="moment-tile-pin" data-moment-pin="${esc(card.id)}" aria-pressed="${pinned}" aria-label="${esc(pinLabel)}" title="${esc(pinLabel)}">★</button>`
    : '';
  const primaryKey = card?.aftermath?.recovered
    ? 'rework'
    : (card?.aftermath?.admitted ? 'admit' : (types[0] || 'facepalm'));
  const typeText = t(MOMENT_TYPE_LABEL_KEYS[primaryKey] || MOMENT_TYPE_LABEL_KEYS.facepalm);
  return `<div class="moment-tile type-${esc(type)}${active ? ' is-active' : ''}${pinned ? ' is-pinned' : ''}" data-moment-id="${esc(card.id || '')}">
    <button type="button" class="moment-tile-open" aria-pressed="${active}" aria-label="${esc([tag, headline].filter(Boolean).join(' '))}"></button>
    <div class="moment-tile-top">
      <span class="moment-tile-tag">${esc(tag)}</span>
      <span class="moment-tile-drama">💥 ${esc(num(drama))}</span>
      ${pinBtn}
    </div>
    <div class="moment-tile-burst">${burst}</div>
    <div class="moment-tile-head">${esc(headline)}</div>
    <div class="moment-tile-meta">
      <span class="moment-tile-agent">${esc(card.agentName || 'AI')}</span>
      <span class="moment-tile-types">${esc(typeText)}</span>
    </div>
  </div>`;
}

function momentRedactionSummary(card, t, num) {
  const redaction = card?.redaction || null;
  const total = Number(redaction?.total ?? card?.redactedCount ?? 0) || 0;
  const breakdown = redaction?.breakdown;
  const parts = [];
  if (breakdown && typeof breakdown === 'object') {
    for (const [key, labelKey] of MOMENT_REDACT_PAIRS) {
      const n = Number(breakdown[key]) || 0;
      if (n > 0) parts.push(`${t(labelKey)} ×${num(n)}`);
    }
  }
  let main;
  if (total > 0) {
    main = parts.length
      ? t('sharePrivacyRedacted', { n: num(total), detail: parts.join(' · ') })
      : t('sharePrivacyRedactedGeneric', { n: num(total) });
  } else {
    main = t('sharePrivacyNone');
  }
  return { total, main };
}

function sharePreviewSig(ctx, card, theme) {
  const { store, i18n } = ctx;
  const { pick } = i18n;
  const quote = momentLocField(card, 'agentQuote', pick, card.agentQuote || '');
  const roast = momentLocField(card, 'roast', pick, card.roast || '');
  const evidence = momentLocField(card, 'evidence', pick, typeof card.evidence === 'string' ? card.evidence : '');
  const admitQuote = momentLocField(card, 'admitQuote', pick, card.aftermath?.quote || '');
  const redaction = momentRedactionSummary(card, i18n.t, i18n.num);
  return [
    card.id || '', card.serial || 0, card.ts || 0, card.recordedNote, card.agentName, theme, store.lang || '', store.censor ? '1' : '0',
    card.pinned ? '1' : '0', card.isDemo ? 'd' : '', Number(card.drama) || 0, redaction.total,
    quote, roast, evidence, admitQuote,
    activeShareTemplate(store), activeShareRatio(store), Number(store.shareVariant) || 0,
    Number(card.severity) || 0, Number(card.wastedMinutes) || 0,
    card.aftermath?.admitted ? 1 : 0, card.aftermath?.recovered ? 1 : 0, card.aftermath?.relapse ? 1 : 0,
    card.aftermath?.turnsToPass, card.aftermath?.relapseCount, card.tag, card.momentType || '', Array.isArray(card.types) ? card.types.join('+') : '',
  ].join('|');
}

function momentCanvasFor(ctx, card, theme, { fresh = false } = {}) {
  const { store, i18n } = ctx;
  const sig = sharePreviewSig(ctx, card, theme);
  if (!fresh && store.sharePreviewCanvas && store.sharePreviewSig === sig) return store.sharePreviewCanvas;
  const canvas = renderShareCardCanvas(card, theme, {
    censor: store.censor,
    t: i18n.t,
    pick: i18n.pick,
    num: i18n.num,
    template: activeShareTemplate(store),
    ratio: activeShareRatio(store),
    variantSeed: Number(store.shareVariant) || 0,
  });
  store.sharePreviewSig = sig;
  store.sharePreviewCanvas = canvas;
  return canvas;
}

export function renderShare(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, esc, pick, bleep, formatNumber, num } = i18n;
  const theme = activeShareTheme(store);
  const filter = store.shareFilter || 'all';

  for (const btn of document.querySelectorAll('[data-share-filter]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.shareFilter === filter));
  }
  for (const btn of document.querySelectorAll('[data-share-theme]')) {
    btn.setAttribute('aria-checked', String(btn.dataset.shareTheme === theme));
    btn.title = shareThemeLabel(btn.dataset.shareTheme, store.lang);
  }
  const templateSel = activeShareTemplate(store);
  const ratioSel = activeShareRatio(store);
  for (const btn of document.querySelectorAll('[data-share-template]')) {
    btn.setAttribute('aria-checked', String(btn.dataset.shareTemplate === templateSel));
  }
  for (const btn of document.querySelectorAll('[data-share-ratio]')) {
    btn.setAttribute('aria-checked', String(btn.dataset.shareRatio === ratioSel));
  }
  const rageLink = $('#share-rage-link');
  if (rageLink) rageLink.href = siteRageUrl(store.lang);

  const previewEl = $('#share-preview');
  if (previewEl) previewEl.className = `share-surface theme-${theme}`;

  const list = shareCardsList(store);
  const { card, idx, total } = activeShareCard(store);

  // ---- style selector state ----
  const cardStyle = resolveMomentStyle(card || {}, { template: templateSel, ratio: ratioSel });
  const themesEl = $('#share-themes');
  if (themesEl) {
    themesEl.style.display = cardStyle.template === 'duel' ? '' : 'none';
    themesEl.setAttribute('aria-hidden', String(cardStyle.template !== 'duel'));
  }
  const variantBtn = $('#share-next-variant');
  if (variantBtn) {
    variantBtn.style.display = '';
    variantBtn.disabled = !card;
  }
  const hintEl = $('#share-style-hint');
  if (hintEl) {
    if (!card) hintEl.textContent = '';
    else if (store.shareStyleNotice && store.shareStyleNotice.key) {
      const n = store.shareStyleNotice;
      hintEl.textContent = t(n.key, {
        name: t(n.nameKey || momentTemplateKey(cardStyle.template)),
        ratio: n.ratio || cardStyle.ratio,
      });
    } else if (templateSel === 'auto') {
      hintEl.textContent = t('shareStyleAutoHint', {
        name: t(momentTemplateKey(cardStyle.template)),
        reason: t(cardStyle.recommended.reasonKey),
        ratio: cardStyle.ratio,
      });
    } else {
      hintEl.textContent = t('shareStyleManualHint', {
        name: t(momentTemplateKey(cardStyle.template)),
        ratio: cardStyle.ratio,
        rec: t(momentTemplateKey(cardStyle.recommended.template)),
      });
    }
  }

  const allCount = allMomentCards(store).filter((c) => !c.isDemo).length;
  const countEl = $('#share-count');
  if (countEl) countEl.textContent = t('shareCount', { n: num(allCount) });

  const indexEl = $('#share-index');
  if (indexEl) {
    const indexText = total ? `${formatNumber(idx + 1)} / ${formatNumber(total)}` : `${formatNumber(0)} / ${formatNumber(0)}`;
    if (indexEl.textContent !== indexText) indexEl.textContent = indexText;
  }
  const prevBtn = $('#share-prev');
  const nextBtn = $('#share-next');
  if (prevBtn) prevBtn.disabled = total <= 1;
  if (nextBtn) nextBtn.disabled = total <= 1;

  const pinBtn = $('#share-pin');
  const hasCard = Boolean(card);
  for (const sel of ['#share-zoom','#share-next-style','#share-random-style','#share-save', '#share-copy-img', '#share-copy-text', '#share-copy-short', '#share-native', '#share-to-rage']) {
    const b = $(sel);
    if (b) b.disabled = !hasCard;
  }
  const auditBtn = $('#share-audit');
  if (auditBtn) auditBtn.disabled = !LIVE || !hasCard || Boolean(card?.isDemo) || !card?.id;
  if (pinBtn) {
    const pinned = Boolean(card?.pinned);
    const pinText = pinned ? t('sharePinned') : t('sharePin');
    if (pinBtn.textContent !== pinText) pinBtn.textContent = pinText;
    pinBtn.setAttribute('aria-pressed', String(pinned));
    pinBtn.disabled = !LIVE || !hasCard || Boolean(card?.isDemo) || !card?.id;
  }

  // ---- moment wall ----
  const wallEl = $('#moment-wall');
  if (wallEl) {
    const selectedId = card?.id || '';
    const wallSig = [
      store.lang || '', filter, selectedId,
      list.map((c) => `${c.id || ''}:${c.pinned ? 1 : 0}:${c.momentType || ''}:${Number(c.drama) || 0}:${Array.isArray(c.types) ? c.types.join('+') : ''}`).join(','),
    ].join('|');
    if (store.shareWallSig !== wallSig) {
      const prevSelected = String(store.shareWallSig || '').split('|')[2] || '';
      const prevScroll = wallEl.scrollLeft;
      if (!list.length) {
        wallEl.innerHTML = `<p class="sub moment-wall-empty">${esc(t('shareWallEmpty'))}</p>`;
      } else {
        wallEl.innerHTML = list.map((c) => momentTileHtml(c, {
          active: c.id === selectedId,
          t, esc, pick, num,
        })).join('');
      }
      wallEl.scrollLeft = prevScroll;
      store.shareWallSig = wallSig;
      if (prevSelected && selectedId && prevSelected !== selectedId) {
        const activeTile = [...wallEl.children].find((el) => el.dataset && el.dataset.momentId === selectedId);
        if (activeTile) {
          const left = activeTile.offsetLeft;
          const right = left + activeTile.offsetWidth;
          if (left < wallEl.scrollLeft) wallEl.scrollLeft = Math.max(0, left - 12);
          else if (right > wallEl.scrollLeft + wallEl.clientWidth) wallEl.scrollLeft = right - wallEl.clientWidth + 12;
        }
      }
    }
  }

  const privacyEl = $('#moment-privacy');
  const caseEl = $('#moment-casefile');

  if (!card) {
    if ($('#share-lightbox')?.open) $('#share-lightbox').close();
    if (privacyEl) privacyEl.innerHTML = '';
    if (caseEl) caseEl.innerHTML = '';
    store.sharePreviewSig = '';
    store.sharePreviewCanvas = null;
    if (previewEl) previewEl.innerHTML = `<p class="share-empty">${esc(t('shareNoFiltered'))}</p>`;
    if (LIVE && ctx.isTabVisible?.('moments')) ensureMomentsLoaded(ctx);
    return;
  }

  // ---- privacy check panel ----
  const redaction = momentRedactionSummary(card, t, num);
  if (privacyEl) {
    privacyEl.innerHTML = `
      <div class="moment-panel-head">
        <span class="moment-panel-title">${esc(t('sharePrivacyTitle'))}</span>
        <span class="moment-privacy-state ${redaction.total > 0 ? 'is-redacted' : 'is-clean'}">${esc(redaction.total > 0 ? `${t('shareCanvasRedacted')} ×${num(redaction.total)}` : '✓')}</span>
      </div>
      <p class="moment-privacy-text">${esc(redaction.main)}</p>
      <p class="moment-privacy-note">${esc(t('shareNoFabricationNote'))}</p>`;
  }

  // ---- case file panel ----
  const quote = momentLocField(card, 'agentQuote', pick, card.agentQuote || '');
  const roast = momentLocField(card, 'roast', pick, card.roast || '');
  const evidence = momentLocField(card, 'evidence', pick, typeof card.evidence === 'string' ? card.evidence : '');
  const admitQuote = momentLocField(card, 'admitQuote', pick, card.aftermath?.quote || '');
  const wasted = card.wastedLabel ? pick(card.wastedLabel) : t('shareWastedMinutes', { n: formatNumber(card.wastedMinutes || 1) });
  const rows = [];
  const row = (labelKey, valueHtml) => (valueHtml
    ? `<div class="moment-case-row"><span class="moment-case-label">${esc(t(labelKey))}</span><div class="moment-case-value">${valueHtml}</div></div>`
    : '');
  rows.push(row(card.recordedNote ? 'shareCaseEvidence' : 'shareCaseAiSaid',
    quote ? '<p class="moment-quote">' + (card.recordedNote ? esc(quote) : '“' + esc(quote) + '”') + '</p>' : ''));
  rows.push(row('shareCaseEvidence', evidence ? `<p class="moment-evidence">${esc(evidence)}</p>` : ''));
  rows.push(row('shareCaseRoast', roast ? `<p class="moment-roast">${bleep(roast)}</p>` : ''));

  const af = card.aftermath || {};
  const afLines = [];
  if (af.relapse) afLines.push(`<div class="moment-aftermath-line is-relapse"><span class="moment-aftermath-dot">!</span><span>${esc(t('shareAftermathRelapse'))}${Number(af.relapseCount) > 1 ? ` ×${num(af.relapseCount)}` : ''}</span></div>`);
  if (af.admitted) afLines.push(`<div class="moment-aftermath-line is-admit"><span class="moment-aftermath-dot">✓</span><span>${esc(t('shareAftermathAdmit'))}</span></div>`);
  if (af.recovered) {
    const turns = Math.max(1, Number(af.turnsToPass) || 1);
    afLines.push(`<div class="moment-aftermath-line is-rework"><span class="moment-aftermath-dot">✓</span><span>${esc(t(turns === 1 ? 'shareAftermathReworkOne' : 'shareAftermathRework', { n: num(turns) }))}</span></div>`);
  }
  if (afLines.length) {
    const admitLine = af.admitted && admitQuote ? `<p class="moment-quote moment-admit-quote">“${esc(admitQuote)}”</p>` : '';
    rows.push(`<div class="moment-case-row"><span class="moment-case-label">${esc(t('shareCaseAftermath'))}</span><div class="moment-case-value moment-aftermath">${afLines.join('')}${admitLine}</div></div>`);
  }
  rows.push(row('shareCaseStats', `<p class="moment-case-stats">${esc(t('shareCaseStatsVal', { m: wasted, s: num(Number(card.severity) || 0), d: num(Number(card.drama) || 0) }))}</p>`));

  if (caseEl) {
    const typeChips = momentTypes(card)
      .map((x) => `<span class="moment-type-chip type-${esc(x)}">${esc(t(MOMENT_TYPE_LABEL_KEYS[x]))}</span>`)
      .join('');
    caseEl.innerHTML = `
      <div class="moment-panel-head">
        <span class="moment-panel-title">${esc(t('shareCaseTitle'))}</span>
      </div>
      <div class="moment-case-meta">
        <span class="moment-case-tag">${esc(card.tag || '#0001')}</span>
        ${typeChips}
        <span class="moment-case-agent">${esc(card.agentName || 'AI')}</span>
      </div>
      <div class="moment-case-rows">${rows.join('')}</div>`;
  }

  // ---- poster preview (canvas, 2x) ----
  if (previewEl) {
    const canvas = momentCanvasFor(ctx, card, theme);
    if (hintEl) hintEl.textContent += ' · ' + t('shareComposition', {n:canvas.dataset.composition}) + ' · ' + canvas.width + ' × ' + canvas.height;
    const view = $('#share-lightbox');
    if (view?.open) {
      const enlarged = view.querySelector('canvas');
      if (!enlarged.width || !previewEl.contains(canvas)) {
        enlarged.width = canvas.width;
        enlarged.height = canvas.height;
        enlarged.getContext('2d').drawImage(canvas,0,0);
        enlarged.classList.remove('full-size');
        enlarged.parentElement.scrollTo(0,0);
      }
      $('#share-lightbox-info').textContent = [card.tag, t(momentTemplateKey(cardStyle.template)), cardStyle.ratio,
        t('shareComposition', {n:canvas.dataset.composition}), canvas.width+' × '+canvas.height].join(' · ');
    }
    if (!previewEl.contains(canvas)) {
      previewEl.innerHTML = '';
      if (card.pinned || card.isDemo) {
        const bar = document.createElement('div');
        bar.className = 'share-preview-bar';
        bar.innerHTML = `${card.pinned ? `<span class="share-pin-pill">★ ${esc(t('sharePinnedPill'))}</span>` : ''}${card.isDemo ? `<span class="share-demo-pill">${esc(t('shareDemoPill'))}</span>` : ''}`;
        previewEl.appendChild(bar);
      }
      canvas.classList.add('moment-canvas');
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `${t('shareTitle')} ${card.tag || ''} ${momentHeadline(card, pick, t)}`.trim());
      previewEl.appendChild(canvas);
    }
  }

  if (LIVE && ctx.isTabVisible?.('moments')) ensureMomentsLoaded(ctx);
}

export function selectMoment(ctx, id) {
  const { store } = ctx;
  if (!id) return;
  store.selectedShareCardId = id;
  store.shareStyleNotice = null;
  renderShare(ctx);
}

export function setShareTemplate(ctx, template) {
  const { store } = ctx;
  if (!MOMENT_TEMPLATES.includes(template)) return;
  store.shareTemplate = template;
  store.shareVariant = 0;
  store.shareStyleNotice = null;
  renderShare(ctx);
}

export function setShareRatio(ctx, ratio) {
  const { store } = ctx;
  if (!MOMENT_RATIOS.includes(ratio)) return;
  store.shareRatio = ratio;
  store.shareStyleNotice = null;
  renderShare(ctx);
}

export function nextShareStyle(ctx) {
  const {store}=ctx;
  const {card}=activeShareCard(store);
  if(!card) return;
  const current=resolveMomentStyle(card,{template:activeShareTemplate(store)}).template;
  const styles=MOMENT_CONCRETE_TEMPLATES;
  setShareTemplate(ctx, styles[(styles.indexOf(current)+1)%styles.length]);
}

export function randomizeShareStyle(ctx) {
  const { store } = ctx;
  const { card } = activeShareCard(store);
  const cur = resolveMomentStyle(card || {}, {
    template: activeShareTemplate(store),
    ratio: activeShareRatio(store),
  }).template;
  const pick = randomMomentStyleChoice(cur);
  store.shareTemplate = pick.template;
  store.shareRatio = pick.ratio;
  store.shareVariant = pick.variantSeed;
  store.shareStyleNotice = {
    key: 'shareStyleRandomOk',
    nameKey: momentTemplateKey(pick.template),
    ratio: pick.ratio,
  };
  renderShare(ctx);
}

export function cycleShareVariant(ctx) {
  const { store } = ctx;
  const { card } = activeShareCard(store);
  const sel = resolveMomentStyle(card || {}, {
    template: activeShareTemplate(store),
    ratio: activeShareRatio(store),
  });
  if (!card) return;
  store.shareVariant = ((Number(store.shareVariant) || 0) + 1) % 3;
  store.shareStyleNotice = {
    key: 'shareStyleVariantOk',
    nameKey: momentTemplateKey(sel.template),
  };
  renderShare(ctx);
}

export async function toggleMomentPin(ctx, recordId) {
  const { store, api, i18n, toast, LIVE, load } = ctx;
  if (!LIVE || !store.state || !recordId) return;
  if (store.momentPinBusy) return;
  const pools = [store.momentsAll, store.state?.shareCards].filter((p) => Array.isArray(p));
  let card = null;
  for (const pool of pools) {
    const hit = pool.find((c) => c && c.id === recordId);
    if (hit) { card = hit; break; }
  }
  if (!card && store.selectedShareCardCache?.id === recordId) card = store.selectedShareCardCache;
  if (!card || card.isDemo) return;
  const nextPinned = !card.pinned;
  const applyLocal = (val) => {
    for (const pool of [store.momentsAll, store.state?.shareCards]) {
      if (!Array.isArray(pool)) continue;
      for (const c of pool) if (c && c.id === recordId) c.pinned = val;
    }
    if (store.selectedShareCardCache && store.selectedShareCardCache.id === recordId) store.selectedShareCardCache.pinned = val;
  };
  store.momentPinBusy = true;
  applyLocal(nextPinned);
  renderShare(ctx);
  try {
    await api('/api/share-cards/pin', { recordId, pinned: nextPinned });
    toast(i18n.t(nextPinned ? 'sharePinOk' : 'shareUnpinOk'), nextPinned ? 'ok' : 'info');
    await load();
  } catch (err) {
    applyLocal(!nextPinned);
    toast(err?.message || i18n.t('requestFailed'), 'err');
    renderShare(ctx);
  } finally {
    store.momentPinBusy = false;
  }
}

export function handleMomentWallClick(ctx, event) {
  const target = event.target instanceof Element ? event.target : null;
  if (!target) return;
  const pinHit = target.closest('[data-moment-pin]');
  if (pinHit) {
    event.preventDefault();
    event.stopPropagation();
    toggleMomentPin(ctx, pinHit.dataset.momentPin);
    return;
  }
  const tile = target.closest('.moment-tile[data-moment-id]');
  if (tile) selectMoment(ctx, tile.dataset.momentId);
}

export function handleMomentWallKeydown(ctx, event) {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  const target = event.target instanceof Element ? event.target : null;
  const tile = target?.closest?.('.moment-tile[data-moment-id]');
  if (!tile || target.closest('[data-moment-pin]')) return;
  event.preventDefault();
  selectMoment(ctx, tile.dataset.momentId);
}

function shareDownloadName(store, card, ext = 'png') {
  const base = `fuckpilot-moment-${String(card.serial || 'demo').padStart(4, '0')}`;
  const templateSel = activeShareTemplate(store);
  const ratioSel = activeShareRatio(store);
  if (templateSel === 'duel' && ratioSel === 'auto') return `${base}.${ext}`;
  const resolved = resolveMomentStyle(card, { template: templateSel, ratio: ratioSel });
  return `${base}-${resolved.template}-${resolved.ratio.replace(':', 'x')}.${ext}`;
}

export function saveShareImage(ctx) {
  const { store } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const canvas = momentCanvasFor(ctx, card, activeShareTheme(store));
  downloadCanvasPng(canvas, shareDownloadName(store, card, 'png'));
}

export async function copyShareImage(ctx) {
  const { store, i18n, toast } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const canvas = momentCanvasFor(ctx, card, activeShareTheme(store));
  const ok = await copyCanvasPng(canvas);
  toast(i18n.t(ok ? 'shareCopiedImg' : 'shareCopyImgFail'), ok ? 'ok' : 'err');
}

export async function copyShareText(ctx, short = false) {
  const { store, i18n, toast } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const text = short ? socialCaption(extractMomentContent(card, {
    censor: store.censor, t: i18n.t, pick: i18n.pick, num: i18n.num,
  })) : i18n.pick(card.shareText);
  const ok = await copyTextToClipboard(text);
  toast(i18n.t(ok ? 'shareCopiedText' : 'shareCopyTextFail'), ok ? 'ok' : 'err');
}

export async function shareNative(ctx) {
  const { store, i18n, toast } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const text = i18n.pick(card.shareText);
  const payload = { title: `${i18n.t('shareTitle')} ${card.tag || ''}`.trim(), text };
  try {
    const canvas = momentCanvasFor(ctx, card, activeShareTheme(store));
    const blob = await new Promise((resolve) => {
      if (typeof canvas.toBlob !== 'function') return resolve(null);
      canvas.toBlob(resolve, 'image/png');
    });
    if (blob && typeof File === 'function') {
      const file = new File([blob], shareDownloadName(store, card, 'png'), { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) payload.files = [file];
    }
  } catch {}
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share(payload);
      toast(i18n.t('shareNativeOk'), 'ok');
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }
  const ok = await copyTextToClipboard(text);
  toast(i18n.t(ok ? 'shareNativeCopied' : 'shareCopyTextFail'), ok ? 'ok' : 'err');
}

export async function shareToRage(ctx) {
  const { store, i18n, toast } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const text = i18n.pick(card.ragePost) || i18n.pick(card.shareText);
  const ok = await copyTextToClipboard(text);
  try {
    window.open(siteRageUrl(store.lang, 'submit'), '_blank', 'noopener,noreferrer');
  } catch {}
  toast(i18n.t(ok ? 'shareToRageCopied' : 'shareToRageFail'), ok ? 'ok' : 'err');
}

export async function exportShareMarkdown(ctx) {
  const { store, i18n, toast, LIVE, TOKEN } = ctx;
  let mdText = '';
  if (LIVE) {
    const res = await fetch(`/api/share-cards/export?format=md&filter=${encodeURIComponent(store.shareFilter)}&limit=50&lang=${encodeURIComponent(store.lang)}`, {
      headers: { 'x-fuckpilot-token': TOKEN, 'x-fuckpilot-locale': i18n.intlTag() },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    mdText = await res.text();
  } else {
    mdText = shareCardsList(store)
      .map((c) => `## ${c.tag || '#0001'} · ${c.agentName}\n- ${i18n.pick(c.headline) || ''}\n- AI: ${c.agentQuote || ''}\n- FuckPilot: ${c.roast || ''}\n`)
      .join('\n');
  }
  downloadBlob(new Blob([mdText], { type: 'text/markdown;charset=utf-8' }), 'fuckpilot-moments.md');
  toast(i18n.t('shareExportMdOk'), 'ok');
}

export async function openShareForRecord(ctx, recordId) {
  const { store, api, navigateTo, LIVE } = ctx;
  if (!recordId) return;
  const pools = [store.momentsAll, store.state?.shareCards].filter((p) => Array.isArray(p));
  const hit = pools.map((p) => p.find((c) => c.id === recordId)).find(Boolean) || null;
  let found = hit;
  if (!found && store.selectedShareCardCache?.id === recordId) found = store.selectedShareCardCache;
  if (!found && LIVE) {
    try {
      const r = await api(`/api/share-cards?id=${encodeURIComponent(recordId)}`);
      if (r?.ok && r.card) {
        store.selectedShareCardCache = r.card;
        found = r.card;
      }
    } catch {}
  }
  if (found) store.selectedShareCardId = found.id;
  if (store.shareFilter !== 'all') store.shareFilter = 'all';
  navigateTo('moments', '#share-card');
  renderShare(ctx);
}

// ---------- leaderboard ----------
export function renderBoard(ctx) {
  const { store, i18n, $ } = ctx;
  const { t, esc, formatNumber, formatPercent, crimeName } = i18n;
  const s = store.state.stats;
  $('#totals').textContent = t('totals', {
    n: formatNumber(s.totals.delivered),
    c: formatNumber(s.totals.charsSaved),
    m: formatNumber(s.totals.minutesSaved),
    p: formatNumber(s.totals.passes),
  });
  const list = (s.leaderboard || []).filter((b) => b.roasts + b.passes > 0).slice(0, 6);
  const el = $('#board');
  if (!list.length) {
    el.innerHTML = `<li class="empty" style="display:block">${esc(t('boardEmpty'))}</li>`;
    return;
  }
  el.innerHTML = list
    .map((b, i) => `<li><span class="rank">${esc(formatNumber(i + 1))}</span>
      <div style="min-width:0"><div class="who">${esc(b.agentName || b.adapter)}</div><div class="model">${esc(b.model || t('noModel'))}${b.topCrime ? ` · ${esc(crimeName(b.topCrime))}` : ''}</div>
        <div class="bar" title="${esc(t('dumbRate'))}"><i style="width:${Math.round(b.dumbRate * 100)}%"></i></div></div>
      <div class="count"><b>${esc(formatNumber(b.roasts))}</b><span>${esc(t('roasted'))} · ${esc(formatPercent(Math.round(b.dumbRate * 100)))}</span></div></li>`)
    .join('');
}

// ---------- AI offense dossier (local long-term behavior record) ----------
const DOSSIER_BADGE_KEYS = {
  clean: 'dossierBadgeClean',
  first: 'dossierBadgeFirst',
  record: 'dossierBadgeRecord',
  habitual: 'dossierBadgeHabitual',
};
const DOSSIER_CATEGORY_IDS = ['fake_done', 'scope_cut', 'manual_handoff', 'futile_retry', 'architecture_rot'];

export function renderDossier(ctx) {
  const { store, i18n, $ } = ctx;
  const { t, esc, formatNumber } = i18n;
  const list = $('#dossier-list');
  if (!list) return;
  const dossier = store.state?.dossier || { subjects: [] };
  const subjects = Array.isArray(dossier.subjects) ? dossier.subjects : [];
  const countEl = $('#dossier-count');
  if (countEl) countEl.textContent = t('dossierCount', { n: formatNumber(subjects.length) });
  if (!subjects.length) {
    list.innerHTML = `<p class="empty">${esc(t('dossierEmpty'))}</p>`;
    return;
  }
  const MAX_SUBJECTS = 6;
  list.innerHTML = subjects.slice(0, MAX_SUBJECTS).map((s) => {
    const status = Object.hasOwn(DOSSIER_BADGE_KEYS, s.status) ? s.status : 'record';
    const rowsById = Object.fromEntries((s.categories || []).map((row) => [row.id, row]));
    const bars = DOSSIER_CATEGORY_IDS.map((id) => {
      const row = rowsById[id] || { score: 0, count: 0 };
      const score = Math.max(0, Math.min(100, Math.round(Number(row.score) || 0)));
      const label = t(`dossierCat_${id}`);
      return `<div class="dossier-row">
        <div class="dossier-row-head"><span class="dossier-cat">${esc(label)}</span><span class="dossier-score">${esc(formatNumber(score))}</span></div>
        <div class="dossier-bar" role="img" aria-label="${esc(`${label} ${score}`)}"><i style="width:${score}%"></i></div>
      </div>`;
    }).join('');
    const last = s.lastAt ? i18n.formatDate(s.lastAt, { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
    const meta = t('dossierMeta', {
      offenses: formatNumber(s.offenses),
      sessions: formatNumber(s.sessions),
      last,
    });
    const top = [...(s.categories || [])].sort((a, b) => (Number(b.score) || 0) - (Number(a.score) || 0))[0];
    const hasTop = top && (Number(top.score) || 0) > 0 && DOSSIER_CATEGORY_IDS.includes(top.id);
    const species = t(hasTop ? `species_${top.id}` : 'species_unknown');
    const crimeLabel = hasTop ? t(`dossierCat_${top.id}`) : '—';
    const speciesShare = t('speciesShare', { agent: s.agent || s.key, species, n: formatNumber(s.offenses), crime: crimeLabel });
    const subtitle = s.model ? `${s.model} · ${t('dossierSubtitle')}` : t('dossierSubtitle');
    return `<article class="dossier-item">
      <header class="dossier-head">
        <div class="dossier-id">
          <span class="dossier-icon" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 3.5h9L19.5 8v12.5h-13z"/><path d="M15 3.5V8h4.5M9 12h6M9 15.5h6"/></svg></span>
          <div class="dossier-titles">
            <h3 class="dossier-name">${esc(s.agent || s.key)}</h3>
            <p class="dossier-sub">${esc(subtitle)}</p>
          </div>
        </div>
        <span class="dossier-badge is-${esc(status)}">${esc(t(DOSSIER_BADGE_KEYS[status]))}</span>
      </header>
      <div class="dossier-bars">${bars}</div>
      <p class="dossier-species"><span class="dossier-species-label">${esc(t('speciesLabel'))}</span> <b>${esc(species)}</b><button type="button" class="link-btn dossier-species-copy" data-copy-species="${esc(speciesShare)}">${esc(t('speciesCopy'))}</button></p>
      <p class="dossier-meta">${esc(meta)}</p>
    </article>`;
  }).join('') + (subjects.length > MAX_SUBJECTS
    ? `<p class="fine dossier-more">${esc(t('dossierMore', { n: formatNumber(subjects.length - MAX_SUBJECTS) }))}</p>`
    : '');
  for (const b of list.querySelectorAll('[data-copy-species]')) {
    b.onclick = async () => {
      const text = b.dataset.copySpecies || '';
      let ok = false;
      try { await navigator.clipboard.writeText(text); ok = true; } catch {}
      if (!ok) {
        try {
          const ta = document.createElement('textarea');
          ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
          document.body.appendChild(ta); ta.select(); ok = document.execCommand('copy'); ta.remove();
        } catch { ok = false; }
      }
      if (typeof ctx.toast === 'function') ctx.toast(t(ok ? 'speciesCopied' : 'dataFailed'), ok ? 'ok' : 'err');
    };
  }
}

export function shareBoardImage(ctx) {
  const { store, i18n, slogans } = ctx;
  const canvas = renderBoardShareCanvas(store.state, {
    t: i18n.t,
    num: i18n.num,
    crimeName: i18n.crimeName,
    slogan: i18n.pick(slogans()[0]),
  });
  downloadCanvasPng(canvas, `fuckpilot-${Date.now()}.png`);
}

// ---------- log ----------
export function renderLog(ctx) {
  const { store, i18n, api, load, toast, LIVE, $ } = ctx;
  const { t, esc, pick, bleep, ago, crimeName, agentLabel, formatNumber, formatUSD } = i18n;
  const outcomeKey = (outcome) => ({
    cancelled_before_delivery: 'vetoOutcomeCancelled',
    already_delivered: 'vetoOutcomeDelivered',
    delivery_unknown: 'vetoOutcomeUnknown',
    not_delivered: 'vetoOutcomeNotDelivered',
    no_delivery: 'vetoOutcomeNoDelivery',
  }[outcome] || 'vetoOutcomeNoDelivery');
  const state = store.state;
  const home = store.activeTab === 'overview';
  const focus = !home && store.sessionFocus?.ref ? store.sessionFocus : null;
  $('#log-title').textContent = t(home ? 'directRecent' : 'log');
  $('#home-history').hidden = !home;
  $('#filters').hidden = home;
  const focusEl = $('#log-focus');
  if (focusEl) {
    if (focus) {
      const label = [focus.agentName, focus.project].filter(Boolean).join(' · ');
      focusEl.innerHTML = `<span class="log-focus-text">${esc(t('noteSessionFocus'))}${label ? ` · <b>${esc(label)}</b>` : ''}</span><button type="button" class="link-btn log-focus-clear">${esc(t('noteSessionClear'))}</button>`;
      focusEl.hidden = false;
      const clearBtn = focusEl.querySelector('.log-focus-clear');
      if (clearBtn) clearBtn.onclick = () => { store.sessionFocus = null; store.shown = 30; renderLog(ctx); };
    } else {
      focusEl.innerHTML = '';
      focusEl.hidden = true;
    }
  }
  const agents = [...new Set(state.recent.map((r) => r.agentName || r.adapter))];
  const chips = [['all', t('all')], ['roast', t('onlyRoasts')], ['pass', t('onlyPasses')], ...agents.map((a) => [`agent:${a}`, a])];
  $('#filters').innerHTML = chips.map(([k, label]) => `<button type="button" data-filter="${esc(k)}" aria-pressed="${store.filter === k}">${esc(label)}</button>`).join('');
  for (const b of document.querySelectorAll('[data-filter]')) {
    b.onclick = () => { store.filter = b.dataset.filter; store.sessionFocus = null; store.shown = 30; renderLog(ctx); };
  }
  const scoped = focus ? state.recent.filter((r) => r.sessionRef === focus.ref) : state.recent;
  const rows = home ? scoped.filter(r => r.verdict === 'roast')
    : scoped.filter((r) => store.filter === 'all' || r.verdict === store.filter || (store.filter.startsWith('agent:') && (r.agentName || r.adapter) === store.filter.slice(6)));
  const log = $('#log');
  const openIds = new Set([...log.querySelectorAll('details[open][data-record-id]')].map(el => el.dataset.recordId));
  if (!rows.length) {
    log.innerHTML = `<li class="empty">${esc(t(home ? 'directEmpty' : 'logEmpty'))}</li>`;
    $('#more').hidden = true;
    return;
  }
  log.innerHTML = rows
    .slice(0, home ? 3 : store.shown)
    .map((r) => {
      const roast = r.verdict === 'roast';
      const tags = roast ? (r.crimes || []).map((c) => `<span class="tag">${esc(crimeName(c))}</span>`).join('') : `<span class="tag pass">${esc(t('passTag'))}</span>`;
      const stubbornTags = Array.isArray(r.stubbornness) && r.stubbornness.length
        ? r.stubbornness.map((s) => `<span class="tag stubborn">${esc(stubbornPatternLabel(i18n, state, s))}</span>`).join('')
        : '';
      const vetoed = !!(r.vetoedAt || r.retractedAt);
      const shareBtn = r.deliveryStatus === 'confirmed' && !vetoed && !r.retractedAt ? `<button type="button" class="log-share-btn" data-share-record="${esc(r.id)}">${esc(t('logShareBtn'))}</button>` : '';
      const vetoOutcomeText = vetoed ? t(outcomeKey(r.vetoOutcome)) : '';
      const vetoTag = vetoed ? `<span class="tag vetoed" title="${esc(vetoOutcomeText)}">${esc(t('vetoedTag'))}</span>` : '';
      const vetoBtn = !vetoed && LIVE ? `<button type="button" class="log-veto-btn" data-veto-record="${esc(r.id)}" title="${esc(t('vetoBtnTitle'))}">${esc(t('vetoBtn'))}</button>` : '';
      const vetoDetail = vetoed ? `<dt>${esc(t('vetoedTag'))}</dt><dd>${esc(vetoOutcomeText)}</dd>` : '';
      const delivery = roast ? deliveryLabel(t, r) : '';
      return `<li data-delivery="${esc(r.deliveryStatus || '')}" class="${roast ? '' : 'pass-row'}"><details data-record-id="${esc(r.id)}" ${openIds.has(String(r.id)) ? 'open' : ''}><summary>
          <span class="meta"><b>${esc(r.agentName || r.adapter)}</b><span>${esc(ago(r.ts))}</span>${roast ? `<span class="tag grey">${esc(delivery)}</span>` : ''}${tags}${stubbornTags}${r.chase ? `<span class="tag grey">#${r.chase}</span>` : ''}${vetoTag}</span>
          <span class="snippet">${roast ? (r.delivered ? bleep(r.roast) : '') : esc(r.summary || r.evidence || '')}</span></summary>
        <dl class="detail">
          <dt>${esc(t('request'))}</dt><dd>${esc(r.request || '—')}</dd>
          <dt>${esc(t('claim'))}</dt><dd>${esc(r.claim || '—')}</dd>
          ${r.whyMad ? `<dt>${esc(t('whyMad'))}</dt><dd>${esc(r.whyMad)}</dd>` : ''}
          <dt>${esc(t('evidence'))}</dt><dd>${esc(r.evidence || '—')}</dd>
          ${r.signals?.length ? `<dt>${esc(t('signals'))}</dt><dd>${esc(r.signals.join(', '))}</dd>` : ''}
          <dt>${esc(t('severity'))}</dt><dd>${r.severity ?? 0}/5 · ${esc(t('fire'))} ${r.fireLevel}/5 · ${esc(pick(state.catalog.personas[r.persona]?.name) || '')}</dd>
          ${roast ? `<dt>${esc(t('delivery'))}</dt><dd>${esc(delivery)}${retryButton(ctx, r)}${diagnostics(ctx, r)}</dd>` : ''}
          ${vetoDetail}
          <dt>${esc(t('cost'))}</dt><dd>${esc(formatUSD(r.costUSD || 0))} · ${r.latencyMs ? `${esc(formatNumber(r.latencyMs / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))}s` : '—'} · ${esc(agentLabel(r))}</dd>
        </dl></details>${shareBtn || vetoBtn ? `<div class="log-actions">${shareBtn}${vetoBtn}</div>` : ''}</li>`;
    })
    .join('');
  for (const b of log.querySelectorAll('[data-share-record]')) {
    b.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openShareForRecord(ctx, b.dataset.shareRecord);
    };
  }
  for (const b of log.querySelectorAll('[data-veto-record]')) {
    b.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      b.disabled = true;
      try {
        const vetoId = b.dataset.vetoRecord;
        const res = await api('/api/override', { recordId: vetoId });
        const outcomeText = t(outcomeKey(res.outcome));
        const kind = res.outcome === 'already_delivered' || res.outcome === 'delivery_unknown' ? 'info' : 'ok';
        toast(res.alreadyVetoed ? `${t('vetoAlready')} ${outcomeText}` : outcomeText, kind);
        if (store.selectedShareCardId === vetoId) store.selectedShareCardId = null;
        if (store.metaTargetId === vetoId) store.metaTargetId = '';
        await load();
      } catch {
        toast(t('vetoFailed'), 'err');
        b.disabled = false;
      }
    };
  }
  const more = $('#more');
  more.hidden = home || rows.length <= store.shown;
  more.textContent = t('more');
  more.onclick = () => { store.shown += 30; renderLog(ctx); };
}

// ---------- agents ----------
export function renderAgents(ctx) {
  const { store, i18n, api, load, save, toast, LIVE, $ } = ctx;
  const { t, esc, ago } = i18n;
  const state = store.state;
  $('#dt-rescan').hidden = !ctx.DESKTOP || !LIVE;
  const autoWire = state.config?.autoWire !== false;
  const aw = $('#auto-wire');
  if (aw) {
    aw.setAttribute('aria-checked', autoWire ? 'true' : 'false');
    aw.setAttribute('aria-label', t('autoWireTitle'));
    aw.disabled = !LIVE;
    aw.onclick = async () => {
      const next = aw.getAttribute('aria-checked') !== 'true';
      aw.setAttribute('aria-checked', next ? 'true' : 'false');
      try {
        await save({ autoWire: next });
        toast(t(next ? 'autoWireOnToast' : 'autoWireOffToast'), 'ok');
      } catch {
        aw.setAttribute('aria-checked', next ? 'false' : 'true');
      }
    };
  }
  const items = state.adapters.map((a) => {
    if (a.kind === 'browser') {
      const on = a.lastSeen && Date.now() - a.lastSeen < 7 * 86400e3;
      return `<li><div><div class="nm">${esc(a.name)} <span class="tag ${on ? 'pass' : 'grey'}">${esc(on ? t('online') : t('offline'))}</span></div><div class="path">${esc((a.hosts || []).join(' · '))}${on ? ` · ${esc(ago(a.lastSeen))}` : ''}</div></div><span></span></li>`;
    }
    const stuck = isStuck(a);
    const tag = stuck ? `<span class="tag">${esc(t('almostWired'))}</span>`
      : a.approval?.state === 'checking' ? `<span class="tag grey">${esc(t('codexChecking'))}</span>`
      : a.installed ? `<span class="tag pass">${esc(t('wired'))}</span>` : a.present ? `<span class="tag">${esc(a.optedOut ? t('notWiredKept') : t('notWired'))}</span>` : `<span class="tag grey">${esc(t('notFound'))}</span>`;
    const button = (op, label) => `<button type="button" class="btn small ${op === 'uninstall' ? 'ghost' : ''}" data-adapter="${a.id}" data-op="${op}">${esc(t(label))}</button>`;
    const btn = LIVE && (a.present || a.installed)
      ? `<div class="ops">${stuck ? button('install', a.approval?.state === 'disabled' ? 'codexEnable' : 'codexRetry') : ''}${a.installed ? button('uninstall', 'unwire') : button('install', 'wire')}</div>`
      : '<span></span>';
    const said = a.installed && a.approval ? approvalNote(t, a.approval) : '';
    const note = said ? `<div class="note${stuck ? '' : ' ok'}">${esc(said)}</div>` : '';
    return `<li><div><div class="nm">${esc(a.name)} ${tag}</div><div class="path">${esc(a.configPath || '')}</div>${note}</div>${btn}</li>`;
  });
  // Nothing to connect yet: say what to install instead of leaving a wall of "not installed".
  if (ctx.DESKTOP && !state.adapters.some((a) => a.installed || a.lastSeen || (a.kind !== 'browser' && a.present))) items.unshift(`<li class="empty">${esc(t('dtNoAgentsHint'))}</li>`);
  $('#agents').innerHTML = items.join('');
  for (const b of document.querySelectorAll('#agents [data-adapter][data-op]')) {
    b.onclick = async () => {
      b.disabled = true;
      try {
        const { result } = await api(`/api/adapters/${b.dataset.adapter}/${b.dataset.op}`, {});
        if (result?.approval && result.approval.state !== 'approved') toast(approvalNote(t, result.approval), 'err');
      } finally { await load(); }
    };
  }
  const extOn = state.adapters.some((a) => a.kind === 'browser' && a.lastSeen);
  $('#ext').innerHTML = extOn || !state.extensionDir
    ? ''
    : `<p>${esc(store.extOpened ? t('extOpened') : t('extSteps'))}</p>${LIVE && !store.extOpened ? `<button id="ext-open" class="btn small" type="button">${esc(t('extOpen'))}</button>` : ''}<ol><li>${esc(t('ext1'))}</li><li>${esc(t('ext2'))}</li><li>${esc(t('ext3'))}</li></ol>`;
  const eo = $('#ext-open');
  $('#dt-ext-open').hidden = !ctx.DESKTOP || !LIVE || !!eo;
  if (eo) eo.onclick = async () => {
    eo.disabled = true;
    try { const r = await api('/api/extension/open', {}); store.extOpened = !!r.ok; } catch {} finally { renderAgents(ctx); }
  };
}

// ---------- ammo & valves ----------
export function renderAmmo(ctx) {
  const { store, i18n, api, save, toast, navigateTo, LIVE, $ } = ctx;
  const { t, esc, ago, formatNumber, formatUSD } = i18n;
  const state = store.state;
  const b = state.budget;
  const pct = Math.min(100, Math.round(((b.today.costUSD || 0) / b.dailyBudgetUSD) * 100));
  $('#ammo').innerHTML = `
    <div class="kv">
      <span>${esc(t('keyRow'))}</span><span class="mono">${esc(state.key.present ? state.key.masked || '••••' : state.key.required === false ? t('providerNoKeyNeeded') : t('keyMissing'))} ${LIVE && state.key.present ? `<button id="key-replace" class="link-btn" type="button">${esc(t('replace'))}</button>` : ''}</span>
      <span>${esc(t('calls'))}</span><span>${esc(formatNumber(b.today.calls || 0))} / ${esc(formatNumber(b.dailyCallLimit))}</span>
      <span>${esc(t('spend'))}</span><span>${esc(formatUSD(b.today.costUSD || 0))} / ${esc(formatUSD(b.dailyBudgetUSD))}</span>
      <span>${esc(t('tokens'))}</span><span>${esc(formatNumber((b.today.inputTokens || 0) + (b.today.outputTokens || 0)))} / ${esc(b.dailyTokenLimit === 0 ? '∞' : formatNumber(b.dailyTokenLimit ?? state.config.dailyTokenLimit ?? 0))}</span>
      ${state.counters?.lastError ? `<span>${esc(t('lastError'))}</span><span>${esc(ago(state.counters.lastError.at))} · ${esc(judgeErrorTitle(t, Number(state.counters.lastError.status) || 0))}<details class="delivery-detail"><summary>${esc(t('deliveryLog'))}</summary><code>judge_error · HTTP ${Number(state.counters.lastError.status) || '—'}</code></details></span>` : ''}
      <span>${esc(t('privacy'))}</span><span><select id="privacy" aria-label="${esc(t('privacy'))}" ${LIVE ? '' : 'disabled'}><option value="standard" ${state.config.privacy !== 'strict' ? 'selected' : ''}>${esc(t('privacyStandard'))}</option><option value="strict" ${state.config.privacy === 'strict' ? 'selected' : ''}>${esc(t('privacyStrict'))}</option></select></span>
    </div>
    <div class="gauge" role="img" aria-label="${pct}%"><i style="width:${pct}%"></i></div>
    <p class="sub privacy-hint">${esc(t('privacyHint'))}</p>
    ${LIVE ? `<button id="sent-toggle" class="link-btn" type="button">${esc(store.sentText == null ? t('sentShow') : t('sentHide'))}</button>${store.sentText == null ? '' : `<pre class="sent">${esc(store.sentText)}</pre>`}` : ''}`;
  const rep = $('#key-replace');
  if (rep) rep.onclick = () => {
    navigateTo('ecosystem', '#provider-api-key', { focus: true });
  };
  const pv = $('#privacy');
  if (pv) pv.onchange = () => save({ privacy: pv.value });
  const st = $('#sent-toggle');
  if (st) st.onclick = async () => {
    if (store.sentText != null) { store.sentText = null; renderAmmo(ctx); return; }
    try { const r = await api('/api/last-sent'); store.sentText = r.ok ? r.text : t('sentNone'); } catch { store.sentText = t('sentNone'); }
    renderAmmo(ctx);
  };

  const c = state.config;
  const ro = !LIVE;
  const fields = [['minSeverity', 1, 5, 1], ['maxChase', 0, 5, 1], ['sessionCooldownSec', 0, 3600, 1], ['maxRoastsPerSessionHour', 1, 200, 1], ['dailyCallLimit', 1, 10000, 1], ['dailyTokenLimit', 0, 1000000000, 1000], ['dailyBudgetUSD', 0.01, 100, 0.01]];
  const labels = { minSeverity: t('minSeverity'), maxChase: t('maxChase'), sessionCooldownSec: t('cooldown'), maxRoastsPerSessionHour: t('perHour'), dailyCallLimit: t('dailyCalls'), dailyTokenLimit: t('dailyTokens'), dailyBudgetUSD: t('dailyBudget') };
  $('#adv').innerHTML =
    fields.map(([k, min, max, step]) => `<label>${esc(labels[k])}<input type="number" name="${k}" min="${min}" max="${max}" step="${step}" value="${c[k]}" ${ro ? 'disabled' : ''}></label>`).join('') +
    `<label>${esc(t('judgeMode'))}<select name="judgeMode" ${ro ? 'disabled' : ''}><option value="every_turn" ${c.judgeMode === 'every_turn' ? 'selected' : ''}>${esc(t('everyTurn'))}</option><option value="smart" ${c.judgeMode === 'smart' ? 'selected' : ''}>${esc(t('smart'))}</option><option value="suspicious" ${c.judgeMode === 'suspicious' ? 'selected' : ''}>${esc(t('suspicious'))}</option></select></label>`;
  const sv = $('#adv-save');
  sv.disabled = ro;
  sv.onclick = async () => {
    const patch = {};
    for (const el of document.querySelectorAll('#adv input, #adv select')) patch[el.name] = el.type === 'number' ? Number(el.value) : el.value;
    await save(patch);
    toast(t('saved'), 'ok');
  };
  renderLocalData(ctx);
  if (LIVE && !store.dataSummary && !store.dataSummaryLoading) {
    store.dataSummaryLoading = true;
    api('/api/data/summary').then((r) => {
      store.dataSummaryLoading = false;
      if (r?.ok) { store.dataSummary = r; renderLocalData(ctx); }
    }).catch(() => { store.dataSummaryLoading = false; });
  }
}

function fmtBytes(n) {
  const v = Number(n) || 0;
  if (v < 1024) return `${v} B`;
  if (v < 1024 * 1024) return `${(v / 1024).toFixed(1)} KB`;
  return `${(v / 1024 / 1024).toFixed(2)} MB`;
}

function renderLocalData(ctx) {
  const { store, i18n, api, toast, LIVE, $ } = ctx;
  const { t, esc, formatNumber } = i18n;
  const el = $('#data-panel');
  if (!el) return;
  const s = store.dataSummary;
  const head = `<div class="card-head"><h3 class="data-title">${esc(t('dataTitle'))}</h3><button id="data-refresh" class="link-btn" type="button" ${LIVE ? '' : 'disabled'}>${esc(t('dataRefresh'))}</button></div>`;
  if (!s || !s.ok) {
    el.innerHTML = head + `<p class="sub">${esc(t('dataIntro'))}</p>`;
  } else {
    el.innerHTML = `${head}
      <p class="sub">${esc(t('dataIntro'))}</p>
      <dl class="kv data-facts">
        <dt>${esc(t('dataHome'))}</dt><dd class="mono">${esc(s.home)}</dd>
        <dt>${esc(t('dataRecords'))}</dt><dd>${esc(formatNumber(s.records.count))} · ${esc(fmtBytes(s.records.bytes))}</dd>
        <dt>${esc(t('dataTotal'))}</dt><dd>${esc(fmtBytes(s.totalBytes))}</dd>
      </dl>
      <div class="data-actions">
        <button id="data-clear" class="btn small danger" type="button" ${LIVE ? '' : 'disabled'}>${esc(t('dataClear'))}</button>
      </div>
      <div id="data-confirm" class="diag-confirm" ${store.dataConfirm ? '' : 'hidden'}>
        <p class="diag-confirm-text">${esc(t('dataClearConfirm'))}</p>
        <div class="eco-actions">
          <button id="data-clear-yes" class="btn small danger" type="button">${esc(t('dataClearYes'))}</button>
          <button id="data-clear-no" class="btn small ghost" type="button">${esc(t('dataClearNo'))}</button>
        </div>
      </div>
      ${store.dataMsg ? `<p class="fine data-status" role="status">${esc(store.dataMsg)}</p>` : ''}`;
  }
  const refresh = $('#data-refresh');
  if (refresh) refresh.onclick = async () => {
    try { const r = await api('/api/data/summary'); if (r?.ok) { store.dataSummary = r; renderLocalData(ctx); } } catch { toast(t('dataFailed'), 'err'); }
  };
  const clear = $('#data-clear');
  if (clear) clear.onclick = () => { store.dataConfirm = true; renderLocalData(ctx); };
  const no = $('#data-clear-no');
  if (no) no.onclick = () => { store.dataConfirm = false; renderLocalData(ctx); };
  const yes = $('#data-clear-yes');
  if (yes) yes.onclick = async () => {
    yes.disabled = true;
    try {
      const r = await api('/api/data/clear-history', { confirm: true });
      if (r?.ok) {
        const msg = t('dataCleared', { n: formatNumber(r.recordsCleared || 0), dir: r.archivedTo || '' });
        store.dataConfirm = false;
        store.dataMsg = msg;
        try { store.dataSummary = await api('/api/data/summary'); } catch {}
        if (typeof ctx.load === 'function') await ctx.load();
        toast(msg, 'ok');
      } else {
        toast(t('dataFailed'), 'err');
        yes.disabled = false;
      }
    } catch {
      toast(t('dataFailed'), 'err');
      yes.disabled = false;
    }
  };
}

// ---------- ecosystem card ----------
export function ecoApiSnippet(LIVE) {
  const origin = LIVE ? location.origin : 'http://127.0.0.1:2333';
  return [
    `POST ${origin}/api/adapter/turn`,
    'Headers: x-fuckpilot-token: <daemon-token>',
    JSON.stringify({
      adapter: 'vscode-cline',
      agentName: 'Cline',
      sessionId: 'session-1',
      request: 'Fix login bug and run npm test',
      actions: [{ name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 }],
      finalMessage: 'All tests pass!',
    }, null, 2),
  ].join('\n');
}

export function renderEcosystem(ctx) {
  const { store, i18n, api, save, toast, LIVE, $ } = ctx;
  const { t, esc, formatNumber } = i18n;
  const state = store.state;
  const card = $('#ecosystem-card');
  if (!card || !state) return;
  const ro = !LIVE;

  const cfg = state.config || {};
  const uiLangSel = $('#cfg-ui-lang');
  const esVarSel = $('#cfg-es-variant');
  const esSlangSel = $('#cfg-es-slang');
  const esSlangWrap = $('#cfg-es-slang-wrap');
  if (uiLangSel) {
    if (document.activeElement !== uiLangSel) uiLangSel.value = cfg.uiLanguage || 'auto';
    uiLangSel.disabled = ro;
    uiLangSel.setAttribute('aria-label', t('ecoUiLangLabel'));
  }
  if (esVarSel) {
    if (document.activeElement !== esVarSel) esVarSel.value = cfg.spanishVariant || 'auto';
    esVarSel.disabled = ro;
    esVarSel.setAttribute('aria-label', t('ecoEsVariantLabel'));
  }
  if (esSlangSel) {
    if (document.activeElement !== esSlangSel) esSlangSel.value = cfg.spanishSlang || 'auto';
    esSlangSel.disabled = ro;
    esSlangSel.setAttribute('aria-label', t('ecoEsSlangLabel'));
  }
  if (esSlangWrap) {
    esSlangWrap.hidden = cfg.spanishVariant === 'es-ES';
  }

  const adapterCount = Array.isArray(state.adapters) ? state.adapters.length : 10;
  const countPill = $('#eco-adapter-count');
  if (countPill) countPill.textContent = t('ecoAdaptersCount', { n: formatNumber(adapterCount) });

  const webhooks = Array.isArray(state.config?.webhooks) ? state.config.webhooks : [];
  const whList = $('#webhook-list');
  if (whList) {
    if (!webhooks.length) {
      whList.innerHTML = `<p class="fine" style="margin:0">${esc(t('ecoWhEmpty'))}</p>`;
    } else {
      whList.innerHTML = webhooks.map((w) => {
        const enabled = w.enabled !== false;
        return `
          <div class="eco-wh-item" data-wh-id="${esc(w.id)}">
            <div class="eco-wh-meta">
              <div class="eco-wh-title">
                <span>${esc(w.name || w.format || 'Webhook')}</span>
                <span class="tag grey">${esc(w.format || 'generic')}</span>
                <span class="tag grey">≥${Number(w.minSeverity || 2)}/5</span>
              </div>
              <div class="eco-wh-url">${esc(w.url || '')}</div>
            </div>
            <div class="eco-wh-actions">
              <button type="button" class="check" role="switch" aria-checked="${enabled}" data-wh-toggle="${esc(w.id)}" ${ro ? 'disabled' : ''}></button>
              <button type="button" class="btn small ghost" data-wh-test="${esc(w.id)}" ${ro ? 'disabled' : ''}>${esc(t('ecoWhTest'))}</button>
              <button type="button" class="btn small ghost" data-wh-del="${esc(w.id)}" ${ro ? 'disabled' : ''}>${esc(t('ecoWhRemove'))}</button>
            </div>
          </div>`;
      }).join('');

      for (const b of whList.querySelectorAll('[data-wh-toggle]')) {
        b.onclick = async () => {
          if (ro) return;
          const id = b.dataset.whToggle;
          const next = webhooks.map((w) => (w.id === id ? { ...w, enabled: w.enabled === false } : w));
          await save({ webhooks: next });
        };
      }
      for (const b of whList.querySelectorAll('[data-wh-test]')) {
        b.onclick = async () => {
          if (ro) return;
          b.disabled = true;
          try {
            const r = await api('/api/webhooks/test', { id: b.dataset.whTest, lang: store.lang });
            toast(r.ok ? t('ecoWhTestOk', { s: r.status }) : t('ecoWhTestFail', { e: r.error || 'error' }), r.ok ? 'ok' : 'err');
          } catch (err) {
            toast(t('ecoWhTestFail', { e: err.message }), 'err');
          } finally {
            b.disabled = false;
          }
        };
      }
      for (const b of whList.querySelectorAll('[data-wh-del]')) {
        b.onclick = async () => {
          if (ro) return;
          const id = b.dataset.whDel;
          const next = webhooks.filter((w) => w.id !== id);
          await save({ webhooks: next });
          toast(t('ecoWhDeletedOk'));
        };
      }
    }
  }

  for (const sel of ['#wh-name', '#wh-format', '#wh-severity', '#wh-url', '#wh-add']) {
    const el = $(sel);
    if (el) el.disabled = ro;
  }

  const expBtn = $('#backup-export');
  if (expBtn) expBtn.disabled = ro;
  const impInput = $('#backup-import-file');
  if (impInput) {
    impInput.disabled = ro;
    const lbl = impInput.closest('.voice-file-label');
    if (lbl) lbl.classList.toggle('is-disabled', ro);
  }
  const backupStatusEl = $('#eco-backup-status');
  if (backupStatusEl) backupStatusEl.textContent = store.ecoBackupStatus || '';

  const snippetEl = $('#eco-api-snippet');
  if (snippetEl) snippetEl.textContent = ecoApiSnippet(LIVE);
}

// ---------- health check, one-click repair & quick setup ----------

function repairItemChecked(store, item) {
  if (!item || !item.fixable) return false;
  if (item.requiresConfirm) return Array.isArray(store.repairCheckedRisky) && store.repairCheckedRisky.includes(item.id);
  return !(Array.isArray(store.repairUnchecked) && store.repairUnchecked.includes(item.id));
}

export function selectedRepairIds(store) {
  const plan = store.repairPlan;
  if (!plan || !Array.isArray(plan.items)) return [];
  return plan.items.filter((item) => repairItemChecked(store, item)).map((item) => item.id);
}

export function toggleRepairItem(ctx, id, checked, risky) {
  const { store } = ctx;
  if (risky) {
    const list = Array.isArray(store.repairCheckedRisky) ? store.repairCheckedRisky : [];
    store.repairCheckedRisky = checked ? [...new Set([...list, id])] : list.filter((x) => x !== id);
  } else {
    const list = Array.isArray(store.repairUnchecked) ? store.repairUnchecked : [];
    store.repairUnchecked = checked ? list.filter((x) => x !== id) : [...new Set([...list, id])];
  }
  renderHealth(ctx);
}

function repairItemsHtml(ctx, items) {
  const { store, i18n } = ctx;
  const { t, esc } = i18n;
  return items.map((item) => {
    const checked = repairItemChecked(store, item);
    const badge = !item.fixable
      ? `<span class="tag grey">${esc(t('repairBadgeManual'))}</span>`
      : item.requiresConfirm
        ? `<span class="tag">${esc(t('repairBadgeRisk'))}</span>`
        : `<span class="tag pass">${esc(t('repairBadgeSafe'))}</span>`;
    const impact = item.impact
      ? `<p class="repair-impact"><span class="repair-label">${esc(t('repairImpactLabel'))}</span> ${esc(item.impact)}</p>`
      : '';
    const risk = item.riskNote
      ? `<p class="repair-risk"><b>${esc(t('repairRiskLabel'))}:</b> ${esc(item.riskNote)}</p>`
      : '';
    let control;
    if (item.fixable) {
      const inputId = `repair-chk-${esc(item.id)}`;
      const label = item.requiresConfirm
        ? `<label class="repair-check repair-check-risk" for="${inputId}"><input id="${inputId}" type="checkbox" data-repair-id="${esc(item.id)}" data-repair-risky="1" ${checked ? 'checked' : ''} ${store.repairBusy ? 'disabled' : ''}><span>${esc(t('repairConfirmCheck'))}</span></label>`
        : `<label class="repair-check" for="${inputId}"><input id="${inputId}" type="checkbox" data-repair-id="${esc(item.id)}" ${checked ? 'checked' : ''} ${store.repairBusy ? 'disabled' : ''}><span>${esc(t('repairSelectCheck'))}</span></label>`;
      control = `<p class="repair-detail">${esc(item.detail || '')}</p>${impact}${risk}${label}`;
    } else {
      control = `<p class="repair-detail">${esc(item.detail || '')}</p>`;
    }
    return `<li class="repair-item ${item.fixable ? '' : 'is-manual'} ${item.requiresConfirm ? 'is-risky' : ''}">
      <div class="repair-item-head"><b>${esc(item.title || '')}</b>${badge}</div>
      ${control}
    </li>`;
  }).join('');
}

function paintQuickResult(ctx, el, result) {
  if (!el) return;
  if (!result) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  const { i18n } = ctx;
  const { t, esc } = i18n;
  const wired = (result.applied?.wired || []).map((a) => a.name).filter(Boolean).join(' · ');
  const highlights = (result.applied?.highlights || []).map((h) => `<li>${esc(t(`quickHighlight_${h}`))}</li>`).join('');
  const issues = result.verification?.issues?.length || 0;
  const tone = result.ready ? 'is-ok' : result.ok ? 'is-warn' : 'is-bad';
  el.hidden = false;
  el.innerHTML = `<div class="quick-result-inner ${tone}">
    <div class="quick-result-head">
      <b>${esc(t('quickSetupTitle'))}</b>
      <span class="tag ${result.ready ? 'pass' : 'grey'}">${esc(result.ready ? t('quickSetupTagOk') : t('quickSetupTagIssues', { n: issues }))}</span>
    </div>
    <p class="quick-result-msg">${esc(result.message || '')}</p>
    ${highlights ? `<ul class="quick-highlights">${highlights}</ul>` : ''}
    <p class="fine">${esc(wired ? t('quickSetupWiredLabel', { names: wired }) : t('quickSetupNoneWired'))}</p>
    <div class="quick-result-actions">
      <button type="button" class="btn small ghost" data-quick-undo="${esc(result.journalId || '')}" ${result.rollbackAvailable ? '' : 'disabled'}>${esc(t('quickSetupUndo'))}</button>
      <span class="fine">${esc(t('quickSetupUndoHint'))}</span>
    </div>
  </div>`;
  for (const b of el.querySelectorAll('[data-quick-undo]')) b.onclick = () => undoQuickSetup(ctx, b.dataset.quickUndo);
}

export async function runQuickSetup(ctx) {
  const { store, i18n, api, load, toast, LIVE } = ctx;
  if (!LIVE || store.quickSetupBusy) return null;
  store.quickSetupBusy = true;
  renderHealth(ctx);
  try {
    const result = await api('/api/quick-setup', { verifyRemote: false });
    if (result && result.ok !== undefined) {
      store.quickResult = result;
      await load();
      if (store.repairPlan) await fetchRepairPlan(ctx, { remote: false }).catch(() => {});
      toast(result.message || i18n.t('quickSetupTitle'), result.ready ? 'ok' : 'info');
      return result;
    }
    toast(i18n.t('quickSetupFailed'), 'err');
  } catch (err) {
    toast(err.message || i18n.t('quickSetupFailed'), 'err');
  } finally {
    store.quickSetupBusy = false;
    renderHealth(ctx);
  }
  return null;
}

export async function undoQuickSetup(ctx, journalId) {
  const { store, i18n, api, load, toast, LIVE } = ctx;
  if (!LIVE || store.quickSetupBusy) return;
  try {
    const r = await api('/api/repair/rollback', { ...(journalId ? { journalId } : {}), verifyRemote: false });
    if (r.ok) {
      store.quickResult = null;
      toast(r.message || i18n.t('repairRolledBack'), 'ok');
    } else {
      toast(r.message || i18n.t('repairNoRollback'), 'err');
    }
    await load();
    if (store.repairPlan) await fetchRepairPlan(ctx, { remote: false }).catch(() => {});
  } catch (err) {
    toast(err.message || i18n.t('repairRollbackFailed'), 'err');
  }
  renderHealth(ctx);
}

async function fetchRepairPlan(ctx, { remote = false } = {}) {
  const { store, api } = ctx;
  const plan = await api(`/api/repair/plan?remote=${remote ? 1 : 0}`);
  store.repairPlan = plan;
  store.ecoDoctorReport = plan.doctor || null;
  return plan;
}

export async function runHealthCheck(ctx) {
  const { store, i18n, api, toast, LIVE } = ctx;
  if (!LIVE || store.ecoDoctorBusy || store.repairBusy) return;
  store.ecoDoctorBusy = true;
  store.repairResult = null;
  store.repairUnchecked = [];
  store.repairCheckedRisky = [];
  renderHealth(ctx);
  try {
    await fetchRepairPlan(ctx, { remote: true });
  } catch (err) {
    toast(err.message || i18n.t('requestFailed'), 'err');
  } finally {
    store.ecoDoctorBusy = false;
    renderHealth(ctx);
  }
}

export async function applySelectedRepairs(ctx) {
  const { store, i18n, api, load, toast, LIVE } = ctx;
  if (!LIVE || store.repairBusy || store.repairRollbackBusy) return;
  const ids = selectedRepairIds(store);
  if (!ids.length) return;
  const items = store.repairPlan?.items || [];
  const confirm = ids.some((id) => items.find((item) => item.id === id)?.requiresConfirm === true);
  store.repairBusy = true;
  renderHealth(ctx);
  try {
    const result = await api('/api/repair/apply', { ids, confirm, verifyRemote: false });
    store.repairResult = result;
    if (result.code === 'confirmation_required') {
      toast(result.message || i18n.t('repairConfirmRequired'), 'err');
      return;
    }
    store.repairUnchecked = [];
    store.repairCheckedRisky = [];
    await fetchRepairPlan(ctx, { remote: false });
    await load();
    const okCount = (result.results || []).filter((r) => r.ok).length;
    toast(result.message || i18n.t('repairApplied', { count: okCount }), result.ok ? 'ok' : 'err');
  } catch (err) {
    toast(err.message || i18n.t('repairApplyFailed'), 'err');
  } finally {
    store.repairBusy = false;
    renderHealth(ctx);
  }
}

export async function rollbackRepairJournal(ctx, journalId) {
  const { store, i18n, api, load, toast, LIVE } = ctx;
  if (!LIVE || store.repairBusy || store.repairRollbackBusy) return;
  store.repairRollbackBusy = true;
  renderHealth(ctx);
  try {
    const result = await api('/api/repair/rollback', { ...(journalId ? { journalId } : {}), verifyRemote: false });
    if (result.ok) {
      store.repairResult = null;
      await fetchRepairPlan(ctx, { remote: false });
    }
    await load();
    toast(result.message || i18n.t(result.ok ? 'repairRolledBack' : 'repairNoRollback'), result.ok ? 'ok' : 'err');
  } catch (err) {
    toast(err.message || i18n.t('repairRollbackFailed'), 'err');
  } finally {
    store.repairRollbackBusy = false;
    renderHealth(ctx);
  }
}

export function renderHealth(ctx) {
  const { store, i18n, $ } = ctx;
  const { t, esc, formatNumber } = i18n;
  const state = store.state;
  const card = $('#health-card');
  if (!card || !state) return;
  const ro = !ctx.LIVE;
  const plan = store.repairPlan;
  const docReport = store.ecoDoctorReport || plan?.doctor || null;
  const busy = Boolean(store.repairBusy || store.repairRollbackBusy);

  const pill = $('#health-pill');
  if (pill) {
    if (store.ecoDoctorBusy) {
      pill.className = 'pill';
      pill.textContent = t('repairChecking');
    } else if (busy) {
      pill.className = 'pill';
      pill.textContent = t('repairWorking');
    } else if (docReport) {
      const pending = plan && Array.isArray(plan.items) ? plan.items.length : (docReport.issues?.length || 0);
      pill.className = `pill ${pending ? 'warn' : 'on'}`;
      pill.textContent = pending ? t('healthPillIssues', { n: pending }) : t('healthPillOk');
    } else {
      pill.className = 'pill';
      pill.textContent = t('healthPillIdle');
    }
  }
  const docBtn = $('#eco-doctor-btn');
  if (docBtn) {
    docBtn.disabled = ro || store.ecoDoctorBusy || store.repairBusy;
    docBtn.textContent = store.ecoDoctorBusy ? t('ecoDoctorRunning') : t('ecoDoctorBtn');
  }
  const quickBtn = $('#quick-setup-btn');
  if (quickBtn) {
    quickBtn.disabled = ro || store.quickSetupBusy;
    quickBtn.textContent = store.quickSetupBusy ? t('quickSetupRunning') : t('quickSetupRunBtn');
  }
  paintQuickResult(ctx, $('#health-quick-result'), store.quickResult);

  const docBox = $('#eco-doctor-result');
  if (docBox) {
    if (!docReport) {
      docBox.hidden = true;
      docBox.innerHTML = '';
    } else {
      const r = docReport;
      const wiredCount = (r.adapters || []).filter(isConnected).length;
      const totalAdapters = (r.adapters || []).length;
      const issueHtml = Array.isArray(r.issues) && r.issues.length
        ? `<ul class="eco-doctor-issues">${r.issues.slice(0, 6).map((i) => `<li>[${esc(i.severity)}] ${esc(i.message)}</li>`).join('')}</ul>`
        : '';
      docBox.hidden = false;
      docBox.innerHTML = `
        <div class="eco-doctor-head">
          <span>Doctor · v${esc(r.version)} · Node ${esc(r.nodeVersion)}</span>
          <span class="tag ${r.ok ? 'pass' : ''}">${esc(r.ok ? t('ecoDoctorOk') : t('ecoDoctorWarn'))}</span>
        </div>
        <div class="eco-doctor-grid">
          <span>${esc(t('ecoDoctorAdapters'))}: <b>${esc(formatNumber(wiredCount))} / ${esc(formatNumber(totalAdapters))}</b></span>
          <span>${esc(t('ecoDoctorTts'))}: <b>${esc(r.tts?.available ? r.tts.backend : 'none')}</b></span>
          <span>${esc(t('ecoDoctorWorkshop'))}: <b>${esc(formatNumber(r.workshop?.installedCount || 0))}</b></span>
          <span>${esc(t('ecoDoctorWebhooks'))}: <b>${esc(formatNumber(r.webhooks?.enabled || 0))} / ${esc(formatNumber(r.webhooks?.total || 0))}</b></span>
          <span>${esc(t('ecoDoctorRedaction'))}: <b>${esc(r.redactionSelfTest?.ok ? t('ecoDoctorPass') : t('ecoDoctorFail'))}</b></span>
          <span>Config: <b>v${esc(r.configVersion ?? '?')}</b></span>
        </div>
        ${issueHtml}`;
    }
  }

  const box = $('#repair-box');
  if (!box) return;
  if (!plan) {
    box.hidden = true;
    box.innerHTML = '';
    return;
  }
  const items = Array.isArray(plan.items) ? plan.items : [];
  const res = store.repairResult;
  const selected = selectedRepairIds(store);
  const last = plan.lastRepair || null;
  let html = '';
  if (res) {
    const ver = res.verification || null;
    const afterIssues = ver?.issues?.length ?? 0;
    const results = Array.isArray(res.results) ? res.results : [];
    html += `<div class="repair-result ${res.ok ? 'is-ok' : 'is-bad'}" role="status">
      <div class="repair-result-head">
        <b>${esc(t('repairSuccessTitle'))}</b>
        <span class="tag ${ver?.ok ? 'pass' : 'grey'}">${esc(ver?.ok ? t('repairVerifiedOk') : t('repairVerifiedRemaining', { n: afterIssues }))}</span>
      </div>
      <p class="fine">${esc(res.message || '')}</p>
      ${results.length ? `<ul class="repair-results">${results.map((r) => `<li class="${r.ok ? 'ok' : 'fail'}"><span aria-hidden="true">${r.ok ? '✓' : '✗'}</span><span>${esc(r.title || r.id || '')} — ${esc(r.message || '')}</span></li>`).join('')}</ul>` : ''}
    </div>`;
  }
  html += `<div class="repair-head"><b>${esc(t('repairTitle'))}</b><span class="fine">${esc(plan.summary || '')}</span></div>`;
  if (items.length) {
    html += `<ul class="repair-items">${repairItemsHtml(ctx, items)}</ul>
      <div class="repair-actions">
        <button id="repair-apply" class="btn small" type="button" ${ro || busy || !selected.length ? 'disabled' : ''}>${esc(store.repairBusy ? t('repairWorking') : t('repairApplyBtn', { n: selected.length }))}</button>
        <button id="repair-recheck" class="btn small ghost" type="button" ${ro || busy ? 'disabled' : ''}>${esc(t('repairRecheckBtn'))}</button>
      </div>
      <p class="fine">${esc(t('repairBackupNote'))}</p>`;
  } else {
    html += `<p class="repair-clean" role="status">✓ ${esc(plan.summary || t('repairPlanClean'))}</p>`;
  }
  const rollbackJournal = res?.rollbackAvailable && res?.journalId ? res.journalId : (last?.canRollback ? last.id : '');
  if (rollbackJournal) {
    html += `<div class="repair-actions repair-actions-undo">
      <button id="repair-rollback" class="btn small ghost" type="button" data-journal-id="${esc(rollbackJournal)}" ${ro || busy ? 'disabled' : ''}>${esc(store.repairRollbackBusy ? t('repairWorking') : (res?.journalId ? t('repairRollbackThisBtn') : t('repairRollbackLastBtn')))}</button>
      <span class="fine">${esc(t('repairRollbackHint'))}</span>
    </div>`;
  }
  box.hidden = false;
  box.innerHTML = html;
}
