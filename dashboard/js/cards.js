import { MASCOT_MOODS, renderMascotSvg } from './mascot.js';
import {
  ANGER_STAGES_FALLBACK,
  STUBBORN_FALLBACK,
  DEMO_SHARE_CARD,
  pickBrowserVoice,
  hasSpanishBrowserVoice,
} from './i18n.js';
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

// ---------- desktop onboarding & app card ----------
export function isOnboardingAvailable(ctx) {
  const { store, LIVE, DESKTOP } = ctx;
  const s = store.state;
  return Boolean(DESKTOP && LIVE && s && (!s.config.onboardingDone || !(s.key.configured ?? s.key.present)));
}

function onboardingSteps(store) {
  const state = store.state;
  const step1Done = Boolean(state.key?.configured ?? state.key?.present);
  const wired = (state.adapters || []).filter((a) => a.kind !== 'browser' && a.installed);
  const seenWeb = (state.adapters || []).some((a) => a.kind === 'browser' && a.lastSeen);
  const step2Done = wired.length > 0 || seenWeb;
  const step3Done = Boolean(
    state.config?.onboardingDone
    || (state.stats?.totals?.roasts || 0) > 0
    || state.voiceProfile
    || store.preview
  );
  const doneCount = [step1Done, step2Done, step3Done].filter(Boolean).length;
  return { step1Done, step2Done, step3Done, doneCount, wired };
}

export function renderDesktopOnboarding(ctx) {
  const { store, i18n, api, load, save, navigateTo, desktop, $, isTabVisible } = ctx;
  const { t, esc } = i18n;
  const el = $('#desktop-onboarding');
  if (!el) return;
  const state = store.state;
  const steps = isOnboardingAvailable(ctx) ? onboardingSteps(store) : null;
  // A finished checklist has nothing left to do: fold it away instead of keeping it on screen.
  const available = Boolean(steps && steps.doneCount < 3);
  el.dataset.available = available ? '1' : '0';
  const show = available && isTabVisible('overview');
  el.hidden = !show;
  if (!available) return;

  const { step1Done, step2Done, step3Done, doneCount, wired } = steps;
  const pct = Math.round((doneCount / 3) * 100);
  const wiredText = wired.length ? wired.map((a) => a.name).join(' · ') : t('dtNoAgents');
  const codexWired = (state.adapters || []).some((a) => a.id === 'codex' && a.installed);

  // Once the user has acknowledged setup, a remaining gap stays reachable but folded.
  const open = store.onboardingOpen ?? !state.config?.onboardingDone;
  el.innerHTML = `
    <details class="onboard-details"${open ? ' open' : ''}>
    <summary class="card-head onboard-summary">
      <h2 id="onboarding-title">${esc(t('dtOnboardTitle'))}</h2>
      <span class="pill${doneCount === 3 ? ' on' : ''}">${esc(t('dtOnboardProgress', { done: doneCount }))}</span>
    </summary>
    <p class="sub">${esc(t('dtOnboardSub'))}</p>
    <div class="onboard-progress" role="progressbar" aria-valuenow="${doneCount}" aria-valuemin="0" aria-valuemax="3">
      <i style="width:${pct}%"></i>
    </div>
    <ol class="desktop-steps">
      <li class="${step1Done ? 'is-done' : ''}">
        <div class="desktop-step-head">
          <span>${esc(t('dtStep1Title'))}</span>
          <span class="tag ${step1Done ? 'pass' : 'grey'}">${esc(step1Done ? t('dtKeyReady') : t('dtKeyNeed'))}</span>
        </div>
        ${step1Done ? '' : `<div class="desktop-step-body"><span>${esc(t('providerChoose'))}</span><button id="dt-go-key" class="btn small" type="button">${esc(t('dtGoKey'))}</button></div>`}
      </li>
      <li class="${step2Done ? 'is-done' : ''}">
        <div class="desktop-step-head">
          <span>${esc(t('dtStep2Title'))}</span>
          <span class="tag ${step2Done ? 'pass' : 'grey'}">${esc(step2Done ? t('dtStepDone') : t('dtStepPending'))}</span>
        </div>
        <div class="desktop-step-body">
          <span>${esc(wiredText)}</span>
          <span class="desktop-step-actions">
            <button id="dt-rescan" class="btn small ghost" type="button">${esc(t('dtRescan'))}</button>
            <button id="dt-go-agents" class="btn small ghost" type="button">${esc(t('dtManageAgents'))}</button>
          </span>
        </div>
        ${codexWired ? `<label class="desktop-check-label"><input id="dt-codex-ack" type="checkbox" ${state.config.codexTrustAcknowledged ? 'checked' : ''}><span>${esc(t('dtCodexAck'))}</span></label>` : ''}
      </li>
      <li class="${step3Done ? 'is-done' : ''}">
        <div class="desktop-step-head">
          <span>${esc(t('dtStep3Title'))}</span>
          <span class="tag ${step3Done ? 'pass' : 'grey'}">${esc(step3Done ? t('dtStepDone') : t('dtStepPending'))}</span>
        </div>
        <div class="desktop-step-body">
          <span>${esc(step3Done ? t('dtStep3Ready') : t('dtStep3Hint'))}</span>
          <span class="desktop-step-actions">
            <button id="dt-try-roast" class="btn small ghost" type="button">${esc(t('dtTryRoastBtn'))}</button>
            <button id="dt-go-voice" class="btn small ghost" type="button">${esc(t('dtGoVoiceBtn'))}</button>
            <button id="dt-ext-open" class="btn small ghost" type="button">${esc(t('dtExtBtn'))}</button>
          </span>
        </div>
      </li>
    </ol>
    <button id="dt-start-bg" class="btn" type="button">${esc(t('dtStartBg'))}</button>
    </details>`;
  el.querySelector('.onboard-details').addEventListener('toggle', (e) => { store.onboardingOpen = e.target.open; });

  $('#dt-rescan').onclick = async () => {
    const b = $('#dt-rescan');
    b.disabled = true;
    try { await desktop.rescanAgents(); } finally { await load(); }
  };
  const goKey = $('#dt-go-key');
  if (goKey) goKey.onclick = () => navigateTo('ecosystem', '#provider-id', { focus: true });
  const goAgents = $('#dt-go-agents');
  if (goAgents) goAgents.onclick = () => navigateTo('ecosystem', '#agents-card');
  const tryRoast = $('#dt-try-roast');
  if (tryRoast) tryRoast.onclick = () => {
    navigateTo('overview', '#main-card');
    if (step1Done) tryOne(ctx);
    else navigateTo('ecosystem', '#provider-id', { focus: true });
  };
  const goVoice = $('#dt-go-voice');
  if (goVoice) goVoice.onclick = () => navigateTo('voice', '#voice-card', { focusSelector: '#voice-input' });
  const codexAck = $('#dt-codex-ack');
  if (codexAck) codexAck.onchange = async () => save({ codexTrustAcknowledged: codexAck.checked });
  $('#dt-ext-open').onclick = async () => {
    const b = $('#dt-ext-open');
    b.disabled = true;
    try { const r = await api('/api/extension/open', {}); store.extOpened = !!r.ok; } catch {} finally { b.disabled = false; renderAgents(ctx); }
  };
  $('#dt-start-bg').onclick = async () => {
    await desktop.ackOnboarding();
    await load();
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
  const show = available && isTabVisible('ecosystem');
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
      ${store.updateStatus?.status === 'available' && store.updateStatus.notes ? `<div class="sub" style="margin:0">${esc(String(store.updateStatus.notes).slice(0, 300))}</div>` : ''}
      ${store.updateDownloading ? `<div class="sub" style="margin:0">${esc(t('dtDownloading'))} ${pct ? esc(i18n.formatPercent(pct)) : ''}${speed ? ` · ${esc(speed)}` : ''}</div><div class="gauge"><i style="width:${pct}%"></i></div>` : ''}
      ${store.updateStatus?.status === 'available' ? `<div><button id="dt-download-update" class="btn small" type="button" ${store.updateDownloading ? 'disabled' : ''}>${esc(t('dtDownloadUpdate'))}</button></div>` : ''}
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
    renderDesktopApp(ctx);
    try { store.updateStatus = await desktop.checkUpdate(); } finally { store.updateChecking = false; renderDesktopApp(ctx); }
  };
  const dlBtn = $('#dt-download-update');
  if (dlBtn) dlBtn.onclick = async () => {
    store.updateDownloading = true;
    store.updateProgress = { percent: 0 };
    renderDesktopApp(ctx);
    try {
      const r = await desktop.downloadUpdate();
      if (!r?.ok && r?.error) store.updateStatus = { ...store.updateStatus, status: 'error', error: r.error };
    } catch (err) {
      store.updateStatus = { ...store.updateStatus, status: 'error', error: err.message };
    } finally {
      store.updateDownloading = false;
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
}

export async function tryOne(ctx) {
  const { store, i18n, api, $ } = ctx;
  const b = $('#try');
  if (!b) return;
  b.disabled = true;
  b.textContent = i18n.t('trying');
  try {
    const r = await api('/api/preview', { lang: store.lang });
    store.preview = r.ok ? { text: r.verdict?.roast || r.message || i18n.t('quickRoastNothing') } : { text: i18n.t('deliveryGenerateError') };
  } catch (err) {
    store.preview = { text: i18n.t('deliveryGenerateError') };
  }
  renderMain(ctx, true);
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

function renderDelivery(ctx, r) {
  const el = ctx.$('#delivery-notice');
  const { esc, t, ago } = ctx.i18n;
  const state = ctx.store.state;
  const err = state.counters?.lastError;
  if (err?.at > (state.recent[0]?.deliveryUpdatedAt || state.recent[0]?.ts || 0) && !state.judgeBlocker) {
    const open = el.dataset.record === 'generation' && el.querySelector('details')?.open;
    el.hidden = false;
    el.dataset.record = 'generation';
    el.dataset.state = 'failed';
    el.innerHTML = `<strong>${esc(t('deliveryGenerateError'))}</strong>
      <details class="delivery-detail" ${open ? 'open' : ''}><summary>${esc(t('deliveryLog'))}</summary>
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
  const { store, i18n, api, load, save, toast, navigateTo, LIVE, $ } = ctx;
  const { t, esc, pick, bleep, ago, formatNumber, formatPercent } = i18n;
  const state = store.state;
  const c = state.config;
  const cat = state.catalog;
  const ro = !LIVE;

  const pill = $('#status');
  if (!LIVE) { pill.className = 'pill'; pill.textContent = t('snapshotPill'); }
  else if (!(state.key.configured ?? state.key.present)) { pill.className = 'pill warn'; pill.textContent = t(state.key.required === false ? 'providerModelRequired' : 'noAmmo'); }
  else if (c.enabled) { pill.className = 'pill on'; pill.textContent = t('listening'); }
  else { pill.className = 'pill'; pill.textContent = t('paused'); }

  const today = state.stats.today;
  $('#s-today').textContent = formatNumber(today.delivered);
  $('#s-typed').textContent = formatNumber(today.charsSaved);
  $('#s-anger').textContent = formatPercent(state.anger?.level || 0);

  const m = $('#master');
  m.setAttribute('aria-checked', String(!!c.enabled));
  m.setAttribute('aria-label', t('auto'));
  m.disabled = ro;

  const fire = $('#fire');
  if (document.activeElement !== fire) fire.value = String(c.fireLevel);
  fire.setAttribute('aria-label', t('fire'));
  fire.disabled = ro;
  paintFire(ctx, Number(fire.value));
  $('#fire-min').textContent = pick(cat.fireLevels[1].name);
  $('#fire-max').textContent = pick(cat.fireLevels[5].name);

  $('#personas').innerHTML = Object.entries(cat.personas)
    .map(([id, p]) => `<button type="button" role="radio" aria-checked="${c.persona === id}" data-persona="${id}" title="${esc(pick(p.tagline))}" ${ro ? 'disabled' : ''}>${esc(pick(p.name))}</button>`)
    .join('');
  for (const b of document.querySelectorAll('[data-persona]')) {
    b.onclick = () => {
      if (b.dataset.persona === 'personal' && !state?.voiceProfile) {
        navigateTo('voice', '#voice-card', { focusSelector: '#voice-input' });
        toast(t('voiceNeedTrain'));
        return;
      }
      store.preview = null;
      save({ persona: b.dataset.persona });
    };
  }

  const setup = $('#setup');
  const configured = state.key.configured ?? state.key.present;
  const choose = $('#choose-provider');
  choose.hidden = !LIVE || configured;
  choose.onclick = () => navigateTo('ecosystem', '#provider-id', { focus: true });
  const needKey = LIVE && !configured && (!c.provider || c.provider === 'deepseek') && !state.key.present;
  setup.hidden = !needKey;
  const found = needKey ? state.key.detected || [] : [];
  $('#detected').innerHTML = found
    .map((d) => `<div class="found"><span>${esc(t('foundKey'))} <code>${esc(d.source)} · ${esc(d.masked)}</code></span><button type="button" class="btn small" data-use-key="${esc(d.source)}">${esc(t('useFound'))}</button></div>`)
    .join('');
  for (const b of document.querySelectorAll('[data-use-key]')) {
    b.onclick = async () => {
      b.disabled = true;
      const err = $('#key-err');
      err.textContent = '';
      try {
        const r = await api('/api/key/use-detected', { source: b.dataset.useKey });
        if (r.ok) { toast(t('keyOk'), 'ok'); await load(); }
        else err.textContent = { invalid_key: t('errInvalid'), no_balance: t('errBalance'), rate_limited: t('errRate') }[r.reason] || t('errNetwork');
      } catch { err.textContent = t('errNetwork'); } finally { b.disabled = false; }
    };
  }
  const box = $('#preview');
  box.hidden = needKey;
  const attempts = state.recent.filter(r => r.verdict === 'roast');
  const latest = attempts.filter(r => r.deliveryStatus === 'confirmed')
    .sort((a, b) => (b.deliveredAt || b.ts) - (a.deliveredAt || a.ts))[0];
  const last = attempts.sort((a, b) => (b.deliveryUpdatedAt || b.ts) - (a.deliveryUpdatedAt || a.ts))[0];
  renderDelivery(ctx, last);
  const canTry = LIVE && (state.key.configured ?? state.key.present);
  const tryBtn = `<button id="try" class="link-btn" type="button" ${canTry ? '' : 'disabled'}>${esc(t('tryOne'))}</button>`;
  if (store.preview) {
    box.innerHTML = `<p class="caption"><span>${esc(t('previewCap'))} · ${esc(t('sampleCase'))}</span>${tryBtn}</p>
      <p class="text">${bleep(store.preview.text)}</p><span class="demand">${esc(t('previewNote'))}</span>`;
  } else if (latest) {
    box.innerHTML = `<p class="caption"><span>${esc(t('latestCap'))} · ${esc(latest.agentName || latest.adapter)} · ${esc(ago(latest.deliveredAt || latest.ts))}</span>${tryBtn}</p>
      <p class="text">${bleep(latest.roast)}</p>`;
  } else {
    box.innerHTML = `<p class="caption"><span>${esc(t('previewCap'))}</span>${tryBtn}</p><p class="text" style="color:var(--muted)">${esc(t(attempts.length ? 'deliveryNoConfirmed' : 'emptyPreview'))}</p>`;
  }
  if (flash) { box.classList.remove('flash'); void box.offsetWidth; box.classList.add('flash'); }
  const tb = $('#try');
  if (tb) tb.onclick = () => tryOne(ctx);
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

  $('#anger-pct').textContent = formatPercent(pct);
  $('#anger-bar-fill').style.width = `${pct}%`;
  const sim = $('#anger-sim');
  if (document.activeElement !== sim) sim.value = String(pct);
  sim.setAttribute('aria-label', t('angerSimHint'));
  sim.style.setProperty('--fill', `${pct}%`);
  $('#anger-sim-live').hidden = !isSim;
  $('#anger-sim-status').textContent = isSim ? t('angerSimMode') : (LIVE ? t('angerLiveMode') : '');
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

// ---------- daily report card ----------
export function currentReport(store) {
  const state = store.state;
  const todayStr = state?.dailyReport?.date || localDateStr(state?.now);
  if (store.reportCache && store.reportDate && store.reportDate !== todayStr && store.reportCache.date === store.reportDate) return store.reportCache;
  if (state?.dailyReport) return state.dailyReport;
  return {
    date: todayStr,
    roasts: state?.stats?.today?.roasts || 0,
    delivered: state?.stats?.today?.delivered || 0,
    passes: 0,
    judged: state?.stats?.today?.judged || 0,
    charsSaved: state?.stats?.today?.charsSaved || 0,
    minutesSaved: 0,
    agents: [],
    availableDates: [todayStr],
  };
}

function formatReportDate(i18n, ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  if (!m) return String(ymd || '');
  return i18n.formatDate(new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0), { dateStyle: 'medium' });
}

export function renderReport(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, esc, formatNumber } = i18n;
  const report = currentReport(store);
  const todayStr = store.state?.dailyReport?.date || localDateStr(store.state?.now);
  const dates = store.state?.dailyReport?.availableDates?.length ? store.state.dailyReport.availableDates : [report.date];
  const opts = dates.includes(report.date) ? dates : [report.date, ...dates];

  const sel = $('#report-date');
  sel.setAttribute('aria-label', t('reportTitle'));
  sel.innerHTML = opts
    .map((d) => {
      const label = formatReportDate(i18n, d);
      return `<option value="${esc(d)}" ${d === report.date ? 'selected' : ''}>${esc(d === todayStr ? `${label} · ${t('reportToday')}` : label)}</option>`;
    })
    .join('');
  sel.disabled = !LIVE;

  const isToday = report.date === todayStr;
  const displayDate = formatReportDate(i18n, report.date);
  const heading = isToday ? t('reportHeadingToday') : t('reportHeadingDate', { d: displayDate });
  const sub = report.roasts > 0 ? `${displayDate} · ${t('reportRealStats')}` : `${displayDate} · ${t('reportEmptySub')}`;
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
    : `<p class="report-empty">${esc(t('reportEmptyAgents'))}</p>`;

  $('#report-surface').innerHTML = `
    <div class="report-surface-head">
      <h3 class="report-surface-title">${esc(heading)}</h3>
      <p class="report-surface-sub">${esc(sub)}</p>
    </div>
    <div class="report-hero">
      <div class="report-stat">
        <span class="report-stat-label">${esc(t('reportRoastsLabel'))}</span>
        <b id="report-roasts-val" class="report-stat-value hot">${esc(t('reportRoastsVal', { n: formatNumber(report.roasts) }))}</b>
      </div>
      <div class="report-stat">
        <span class="report-stat-label">${esc(t('reportCharsLabel'))}</span>
        <b id="report-chars-val" class="report-stat-value">${esc(t('reportCharsVal', { c: formatNumber(report.charsSaved) }))}</b>
      </div>
    </div>
    <hr class="report-divider">
    <div class="report-section-title">${esc(isToday ? t('reportBoardToday') : t('reportBoardDate'))}</div>
    <div class="report-bars">${barsHtml}</div>
    <p class="report-footer">${esc(t('reportFooter'))}</p>`;
}

export function saveReportImage(ctx) {
  const { store, i18n } = ctx;
  const report = currentReport(store);
  const canvas = renderDailyReportCanvas(report, {
    state: store.state,
    t: i18n.t,
    num: i18n.num,
    formatDate: i18n.formatDate,
    localDateStr,
  });
  downloadCanvasPng(canvas, `fuckpilot-daily-report-${report.date}.png`);
}

export async function copyReportImage(ctx) {
  const { store, i18n, toast } = ctx;
  const report = currentReport(store);
  const canvas = renderDailyReportCanvas(report, {
    state: store.state,
    t: i18n.t,
    num: i18n.num,
    formatDate: i18n.formatDate,
    localDateStr,
  });
  const ok = await copyCanvasPng(canvas);
  toast(i18n.t(ok ? 'reportCopied' : 'reportCopyFail'), ok ? 'ok' : 'err');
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

// ---------- social share cards ----------
export function activeShareTheme(store) {
  const th = store.shareThemeOverride || store.state?.config?.shareTheme || 'dark';
  return SHARE_CANVAS_THEMES[th] ? th : 'dark';
}

export function shareCardsList(store) {
  if (store.shareFilter !== 'all') {
    if (Array.isArray(store.shareFilteredCache)) return store.shareFilteredCache;
    const base = Array.isArray(store.state?.shareCards) ? store.state.shareCards : [];
    if (store.shareFilter === 'pinned') return base.filter((c) => c.pinned);
    if (store.shareFilter === 'stubborn') return base.filter((c) => c.hasStubborn || (Array.isArray(c.stubbornness) && c.stubbornness.length > 0));
  }
  const list = Array.isArray(store.state?.shareCards) ? [...store.state.shareCards] : [];
  if (store.selectedShareCardCache && !list.some((c) => c.id === store.selectedShareCardCache.id)) {
    list.unshift(store.selectedShareCardCache);
  }
  if (!list.length) return [DEMO_SHARE_CARD];
  return list;
}

export function activeShareCard(store) {
  const list = shareCardsList(store);
  if (!list.length) return { card: null, idx: -1, total: 0 };
  let idx = store.selectedShareCardId ? list.findIndex((c) => c.id === store.selectedShareCardId) : 0;
  if (idx < 0) idx = 0;
  return { card: list[idx], idx, total: list.length };
}

export function renderShare(ctx) {
  const { store, i18n, LIVE, $ } = ctx;
  const { t, esc, pick, bleep, formatNumber } = i18n;
  const theme = activeShareTheme(store);
  for (const btn of document.querySelectorAll('[data-share-filter]')) {
    btn.setAttribute('aria-pressed', String(btn.dataset.shareFilter === store.shareFilter));
  }
  for (const btn of document.querySelectorAll('[data-share-theme]')) {
    btn.setAttribute('aria-checked', String(btn.dataset.shareTheme === theme));
    btn.title = shareThemeLabel(btn.dataset.shareTheme, store.lang);
  }

  const previewEl = $('#share-preview');
  if (previewEl) previewEl.className = `share-surface theme-${theme}`;

  const { card, idx, total } = activeShareCard(store);
  $('#share-index').textContent = total ? `${formatNumber(idx + 1)} / ${formatNumber(total)}` : `${formatNumber(0)} / ${formatNumber(0)}`;
  $('#share-prev').disabled = total <= 1;
  $('#share-next').disabled = total <= 1;

  const pinBtn = $('#share-pin');
  const hasCard = Boolean(card);
  $('#share-save').disabled = !hasCard;
  $('#share-copy-img').disabled = !hasCard;
  $('#share-copy-text').disabled = !hasCard;
  if (pinBtn) {
    const pinned = Boolean(card?.pinned);
    pinBtn.textContent = pinned ? t('sharePinned') : t('sharePin');
    pinBtn.setAttribute('aria-pressed', String(pinned));
    pinBtn.disabled = !LIVE || !hasCard || Boolean(card?.isDemo) || !card?.id;
  }

  if (!card) {
    previewEl.innerHTML = `<p class="sub" style="margin:0;color:var(--muted)">${esc(t('shareNoFiltered'))}</p>`;
    return;
  }

  const wasted = card.wastedLabel ? pick(card.wastedLabel) : t('shareWastedMinutes', { n: formatNumber(card.wastedMinutes || 1) });
  const quoteText = card.agentQuote || t('shareNoQuote');
  const brandPrefix = theme === 'terminal' ? '> FuckPilot' : 'FuckPilot';

  previewEl.innerHTML = `
    <div class="share-top">
      <div class="share-brand">
        <img class="share-flame" src="logo.svg" alt="">
        <div class="share-brand-text">
          <span class="share-brand-name">${esc(brandPrefix)}</span>
          <span class="share-brand-sub">${esc(t('shareMoment', { tag: card.tag || '#0001' }))}</span>
        </div>
      </div>
      <div class="share-pills">
        ${card.pinned ? `<span class="share-pin-pill">★ ${esc(t('sharePinnedPill'))}</span>` : ''}
        ${card.isDemo ? `<span class="share-demo-pill">${esc(t('shareDemoPill'))}</span>` : ''}
        <span class="share-redacted-pill">${esc(t('shareRedactedPill'))}</span>
      </div>
    </div>
    <div class="share-box share-agent-box">
      <span class="share-box-who">${esc(card.agentName || 'AI')}</span>
      <p class="share-box-text">${esc(quoteText)}</p>
    </div>
    <div class="share-box share-roast-box">
      <span class="share-box-who">${esc(theme === 'terminal' ? '$ fuckpilot --roast' : 'FuckPilot')}</span>
      <p class="share-box-text">${bleep(card.roast || '')}</p>
    </div>
    <div class="share-metrics">
      <div class="share-metric">
        <span class="share-metric-label">${esc(t('shareWastedLabel'))}</span>
        <span class="share-metric-val hot">${esc(wasted)}</span>
      </div>
      <div class="share-metric">
        <span class="share-metric-label">${esc(t('shareTypedLabel'))}</span>
        <span class="share-metric-val">${esc(t('shareTypedVal'))}</span>
      </div>
    </div>
    <div class="share-footer">
      <span>${esc(t('shareFooterSlogan'))}</span>
      <span>github.com/DomingoUnizar/FuckPilot</span>
    </div>`;
}

export function saveShareImage(ctx) {
  const { store, i18n } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const canvas = renderShareCardCanvas(card, activeShareTheme(store), {
    censor: store.censor,
    t: i18n.t,
    pick: i18n.pick,
    num: i18n.num,
  });
  downloadCanvasPng(canvas, `fuckpilot-moment-${String(card.serial || 'demo').padStart(4, '0')}.png`);
}

export async function copyShareImage(ctx) {
  const { store, i18n, toast } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const canvas = renderShareCardCanvas(card, activeShareTheme(store), {
    censor: store.censor,
    t: i18n.t,
    pick: i18n.pick,
    num: i18n.num,
  });
  const ok = await copyCanvasPng(canvas);
  toast(i18n.t(ok ? 'shareCopiedImg' : 'shareCopyImgFail'), ok ? 'ok' : 'err');
}

export async function copyShareText(ctx) {
  const { store, i18n, toast } = ctx;
  const { card } = activeShareCard(store);
  if (!card) return;
  const text = i18n.pick(card.shareText);
  const ok = await copyTextToClipboard(text);
  toast(i18n.t(ok ? 'shareCopiedText' : 'shareCopyTextFail'), ok ? 'ok' : 'err');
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
      .map((c) => `## ${c.tag || '#0001'} · ${c.agentName}\n- AI: ${c.agentQuote || ''}\n- FuckPilot: ${c.roast || ''}\n`)
      .join('\n');
  }
  downloadBlob(new Blob([mdText], { type: 'text/markdown;charset=utf-8' }), 'fuckpilot-moments.md');
  toast(i18n.t('shareExportMdOk'), 'ok');
}

export async function openShareForRecord(ctx, recordId) {
  const { store, api, navigateTo, LIVE } = ctx;
  if (!recordId) return;
  const list = store.state?.shareCards || [];
  let found = list.find((c) => c.id === recordId) || null;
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
  renderShare(ctx);
  navigateTo('moments', '#share-card');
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
  const { store, i18n, $ } = ctx;
  const { t, esc, pick, bleep, ago, crimeName, agentLabel, formatNumber, formatUSD } = i18n;
  const state = store.state;
  const agents = [...new Set(state.recent.map((r) => r.agentName || r.adapter))];
  const chips = [['all', t('all')], ['roast', t('onlyRoasts')], ['pass', t('onlyPasses')], ...agents.map((a) => [`agent:${a}`, a])];
  $('#filters').innerHTML = chips.map(([k, label]) => `<button type="button" data-filter="${esc(k)}" aria-pressed="${store.filter === k}">${esc(label)}</button>`).join('');
  for (const b of document.querySelectorAll('[data-filter]')) {
    b.onclick = () => { store.filter = b.dataset.filter; store.shown = 30; renderLog(ctx); };
  }
  const rows = state.recent.filter((r) => store.filter === 'all' || r.verdict === store.filter || (store.filter.startsWith('agent:') && (r.agentName || r.adapter) === store.filter.slice(6)));
  const log = $('#log');
  if (!rows.length) {
    log.innerHTML = `<li class="empty">${esc(t('logEmpty'))}</li>`;
    $('#more').hidden = true;
    return;
  }
  log.innerHTML = rows
    .slice(0, store.shown)
    .map((r) => {
      const roast = r.verdict === 'roast';
      const tags = roast ? (r.crimes || []).map((c) => `<span class="tag">${esc(crimeName(c))}</span>`).join('') : `<span class="tag pass">${esc(t('passTag'))}</span>`;
      const stubbornTags = Array.isArray(r.stubbornness) && r.stubbornness.length
        ? r.stubbornness.map((s) => `<span class="tag stubborn">${esc(stubbornPatternLabel(i18n, state, s))}</span>`).join('')
        : '';
      const shareBtn = r.deliveryStatus === 'confirmed' ? `<button type="button" class="log-share-btn" data-share-record="${esc(r.id)}">${esc(t('logShareBtn'))}</button>` : '';
      const delivery = roast ? deliveryLabel(t, r) : '';
      return `<li class="${roast ? '' : 'pass-row'}"><details><summary>
          <span class="meta"><b>${esc(r.agentName || r.adapter)}</b><span>${esc(ago(r.ts))}</span>${roast ? `<span class="tag grey">${esc(delivery)}</span>` : ''}${tags}${stubbornTags}${r.chase ? `<span class="tag grey">#${r.chase}</span>` : ''}${shareBtn}</span>
          <span class="snippet">${roast ? (r.delivered ? bleep(r.roast) : '') : esc(r.summary || r.evidence || '')}</span></summary>
        <dl class="detail">
          <dt>${esc(t('request'))}</dt><dd>${esc(r.request || '—')}</dd>
          <dt>${esc(t('claim'))}</dt><dd>${esc(r.claim || '—')}</dd>
          ${r.whyMad ? `<dt>${esc(t('whyMad'))}</dt><dd>${esc(r.whyMad)}</dd>` : ''}
          <dt>${esc(t('evidence'))}</dt><dd>${esc(r.evidence || '—')}</dd>
          ${r.signals?.length ? `<dt>${esc(t('signals'))}</dt><dd>${esc(r.signals.join(', '))}</dd>` : ''}
          <dt>${esc(t('severity'))}</dt><dd>${r.severity ?? 0}/5 · ${esc(t('fire'))} ${r.fireLevel}/5 · ${esc(pick(state.catalog.personas[r.persona]?.name) || '')}</dd>
          ${roast ? `<dt>${esc(t('delivery'))}</dt><dd>${esc(delivery)}${retryButton(ctx, r)}${diagnostics(ctx, r)}</dd>` : ''}
          <dt>${esc(t('cost'))}</dt><dd>${esc(formatUSD(r.costUSD || 0))} · ${r.latencyMs ? `${esc(formatNumber(r.latencyMs / 1000, { minimumFractionDigits: 1, maximumFractionDigits: 1 }))}s` : '—'} · ${esc(agentLabel(r))}</dd>
        </dl></details></li>`;
    })
    .join('');
  for (const b of log.querySelectorAll('[data-share-record]')) {
    b.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      openShareForRecord(ctx, b.dataset.shareRecord);
    };
  }
  const more = $('#more');
  more.hidden = rows.length <= store.shown;
  more.textContent = t('more');
  more.onclick = () => { store.shown += 30; renderLog(ctx); };
}

// ---------- agents ----------
export function renderAgents(ctx) {
  const { store, i18n, api, load, LIVE, $ } = ctx;
  const { t, esc, ago } = i18n;
  const state = store.state;
  const items = state.adapters.map((a) => {
    if (a.kind === 'browser') {
      const on = a.lastSeen && Date.now() - a.lastSeen < 7 * 86400e3;
      return `<li><div><div class="nm">${esc(a.name)} <span class="tag ${on ? 'pass' : 'grey'}">${esc(on ? t('online') : t('offline'))}</span></div><div class="path">${esc((a.hosts || []).join(' · '))}${on ? ` · ${esc(ago(a.lastSeen))}` : ''}</div></div><span></span></li>`;
    }
    const tag = a.installed ? `<span class="tag pass">${esc(t('wired'))}</span>` : a.present ? `<span class="tag">${esc(t('notWired'))}</span>` : `<span class="tag grey">${esc(t('notFound'))}</span>`;
    const btn = LIVE && (a.present || a.installed) ? `<button type="button" class="btn small ${a.installed ? 'ghost' : ''}" data-adapter="${a.id}" data-op="${a.installed ? 'uninstall' : 'install'}">${esc(a.installed ? t('unwire') : t('wire'))}</button>` : '<span></span>';
    const note = a.id === 'codex' && a.installed ? `<div class="note">${esc(t('codexTrust'))}</div>` : '';
    return `<li><div><div class="nm">${esc(a.name)} ${tag}</div><div class="path">${esc(a.configPath || '')}</div>${note}</div>${btn}</li>`;
  });
  $('#agents').innerHTML = items.join('');
  for (const b of document.querySelectorAll('[data-adapter]')) {
    b.onclick = async () => {
      b.disabled = true;
      try { await api(`/api/adapters/${b.dataset.adapter}/${b.dataset.op}`, {}); } finally { await load(); }
    };
  }
  const extOn = state.adapters.some((a) => a.kind === 'browser' && a.lastSeen);
  $('#ext').innerHTML = extOn || !state.extensionDir
    ? ''
    : `<p>${esc(store.extOpened ? t('extOpened') : t('extSteps'))}</p>${LIVE && !store.extOpened ? `<button id="ext-open" class="btn small" type="button">${esc(t('extOpen'))}</button>` : ''}<ol><li>${esc(t('ext1'))}</li><li>${esc(t('ext2'))}</li><li>${esc(t('ext3'))}</li></ol>`;
  const eo = $('#ext-open');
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
      ${state.counters?.lastError ? `<span>${esc(t('lastError'))}</span><span>${esc(ago(state.counters.lastError.at))} · ${esc(t('deliveryGenerateError'))}<details class="delivery-detail"><summary>${esc(t('deliveryLog'))}</summary><code>judge_error · HTTP ${Number(state.counters.lastError.status) || '—'}</code></details></span>` : ''}
      <span>${esc(t('privacy'))}</span><span><select id="privacy" ${LIVE ? '' : 'disabled'}><option value="standard" ${state.config.privacy !== 'strict' ? 'selected' : ''}>${esc(t('privacyStandard'))}</option><option value="strict" ${state.config.privacy === 'strict' ? 'selected' : ''}>${esc(t('privacyStrict'))}</option></select></span>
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

  const docBtn = $('#eco-doctor-btn');
  if (docBtn) {
    docBtn.disabled = ro || store.ecoDoctorBusy;
    docBtn.textContent = store.ecoDoctorBusy ? t('ecoDoctorRunning') : t('ecoDoctorBtn');
  }

  const docBox = $('#eco-doctor-result');
  if (docBox) {
    if (!store.ecoDoctorReport) {
      docBox.hidden = true;
      docBox.innerHTML = '';
    } else {
      const r = store.ecoDoctorReport;
      const wiredCount = (r.adapters || []).filter((a) => a.installed).length;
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
}
