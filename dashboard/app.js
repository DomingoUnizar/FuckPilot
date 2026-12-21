import { configured, nextExample, paintExample, judgeErrorTitle } from './js/home.js';
import { UI_LOCALES, UI_LOCALE_NAMES, normalizeUiLocale, localeFromList } from './i18n/core.js';
import { FALLBACK_SLOGANS, createI18n } from './js/i18n.js';
import { copyTextToClipboard, downloadBlob } from './js/canvas.js';
import {
  localDateStr,
  bindDesktopActions,
  renderDesktopUpdateNotice,
  renderDesktopApp,
  paintFire,
  renderMain,
  updateAngerMeter,
  renderAnger,
  renderVoice,
  buildWorkshopPackPayload,
  renderWorkshop,
  renderReport,
  saveReportImage,
  copyReportImage,
  copyReportText,
  renderPetCard,
  savePetPatch,
  ttsConfig,
  renderTtsStatusPill,
  paintTtsSliders,
  renderTts,
  saveTtsPatch,
  handleTtsEvent,
  renderStubborn,
  shareCardsList,
  activeShareCard,
  ensureMomentsLoaded,
  renderShare,
  toggleMomentPin,
  handleMomentWallClick,
  handleMomentWallKeydown,
  setShareTemplate,
  setShareRatio,
  randomizeShareStyle,
  cycleShareVariant, nextShareStyle,
  saveShareImage,
  copyShareImage,
  copyShareText,
  shareNative,
  shareToRage,
  exportShareMarkdown,
  renderBoard,
  renderDossier,
  shareBoardImage,
  renderLog,
  renderAgents,
  renderAmmo,
  ecoApiSnippet,
  renderEcosystem,
  renderHealth,
  runHealthCheck,
  toggleRepairItem,
  applySelectedRepairs,
  rollbackRepairJournal,
  runQuickSetup,
} from './js/cards.js';
import { renderProviderSetup } from './js/providers.js';
import { renderCommunity, bindCommunity } from './js/community.js';
import { renderMeta, bindMeta, auditShareCard } from './js/meta.js';
import { bindNavigation, destination, paintNavigation } from './js/navigation.js';
import { renderPauses, bindPauses } from './js/pauses.js';
import { renderDiagnostics, bindDiagnostics } from './js/diagnostics.js';
import { renderHumanNotes, bindHumanNotes } from './js/notes.js';

const tokenMeta = document.querySelector('meta[name="fp-token"]');
const TOKEN = tokenMeta && !tokenMeta.content.startsWith('__') ? tokenMeta.content : '';
const LIVE = !!TOKEN;
const DESKTOP = !!window.fuckpilotDesktop;
const desktop = window.fuckpilotDesktop || null;
const $ = (s) => document.querySelector(s);

const THEMES = ['system', 'dark', 'light'];
const THEME_META = {
  system: { icon: '◐', labelKey: 'themeSystem' },
  dark: { icon: '☾', labelKey: 'themeDark' },
  light: { icon: '☀', labelKey: 'themeLight' },
};
const SSE_BACKOFF_MS = [1000, 2000, 5000, 15000];
const POLL_CONNECTED_MS = 30000;
const POLL_DISCONNECTED_MS = 5000;

function readStorage(key, fallback = '') {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function parseHashTab() {
  const raw = String(location.hash || '').replace(/^#/, '');
  const m = raw.match(/(?:^|&)tab=([a-z]+)/i);
  const candidate = (m ? m[1] : raw).toLowerCase();
  return destination(candidate, DESKTOP);
}

function resolveBrowserLocale() {
  const list = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language].filter(Boolean);
  return localeFromList(list);
}

const storedTheme = readStorage('fp-theme', 'system');
const store = {
  state: null,
  lang: resolveBrowserLocale(),
  langPinned: false,
  censor: readStorage('fp-censor', '0') === '1',
  theme: THEMES.includes(storedTheme) ? storedTheme : 'system',
  activeTab: parseHashTab(),
  quickRoastBusy: false,
  tryBusy: false,
  selectedTarget: '',
  filter: 'all',
  shown: 30,
  sessionFocus: null,
  preview: null,
  sentText: null,
  extOpened: false,
  desktopInfo: null,
  updateStatus: null,
  updateChecking: false,
  updateDownloading: false,
  updateProgress: null,
  updateNotice: '',
  updateDismissedVersion: (() => { try { return localStorage.getItem('fp-update-dismissed') || ''; } catch { return ''; } })(),
  uninstallConfirm: null,
  uninstalling: false,
  uninstallResult: null,
  angerSim: null,
  voiceEditing: false,
  voiceDraft: '',
  voiceCandidates: [],
  voiceHint: '',
  voiceBusy: false,
  reportDate: null,
  reportCache: null,
  reportPeriod: 'day',
  metaTargetId: '',
  metaReviewId: null,
  metaAuditorProvider: undefined,
  metaAuditorModel: undefined,
  metaModels: [],
  metaModelsFor: '',
  metaModelsLoading: false,
  metaBusy: false,
  metaBusyStep: 0,
  metaError: null,
  metaLastShareCard: null,
  selectedShareCardId: null,
  selectedShareCardCache: null,
  shareFilter: 'all',
  shareFilteredCache: null,
  shareThemeOverride: null,
  shareTemplate: 'duel',
  shareRatio: 'auto',
  shareVariant: 0,
  shareStyleNotice: null,
  momentsAll: null,
  momentCounts: null,
  momentsLoadRetryAt: 0,
  momentPinBusy: false,
  shareWallSig: '',
  sharePreviewSig: '',
  sharePreviewCanvas: null,
  workshopTab: 'curated',
  workshopSearch: '',
  workshopTag: 'all',
  workshopExportCode: '',
  ttsVoices: [{ id: 'auto', name: 'Auto', lang: '' }],
  ttsVoicesLoaded: false,
  ttsVoiceForVariant: true,
  ttsSpeaking: false,
  ttsSpeakingTimer: null,
  ttsActiveUtterance: null,
  ecoDoctorReport: null,
  ecoDoctorBusy: false,
  ecoBackupStatus: '',
  repairPlan: null,
  repairResult: null,
  repairBusy: false,
  repairRollbackBusy: false,
  repairUnchecked: [],
  repairCheckedRisky: [],
  providerDraft: null,
  providerProbe: null,
  providerModels: [],
  providerBusy: null,
  providerError: '',
  providerAdvancedOpen: false,
  quickSetupBusy: false,
  quickResult: null,
  recommendResult: null,
  recommendBusy: false,
  recommendUsing: '',
  recommendNotice: '',
};

const i18n = createI18n(() => store.lang, () => store.state);
const slogans = () => (store.state?.brand?.slogans?.length ? store.state.brand.slogans : FALLBACK_SLOGANS);

let toastTimer = null;
function toast(msg, kind = 'info', retryId = '') {
  const el = $('#toast');
  if (!el) return;
  const raw = String(msg || '');
  const sensitive = /command failed|--as-user|agentapi|language_server\.exe|[a-z]:[\\/]|\/(?:home|Users|var|tmp)\/|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}|\[FuckPilot\b|\b(?:sk-|Bearer\s+)\S+/i;
  el.textContent = kind === 'err' && sensitive.test(raw) ? i18n.t('deliveryUnknown') : raw;
  if (retryId && LIVE) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'link-btn';
    button.dataset.retryDelivery = retryId;
    button.textContent = i18n.t('deliveryRetry');
    el.append(button);
  }
  const variant = kind === 'ok' ? ' toast--ok' : kind === 'err' ? ' toast--err' : '';
  el.className = `toast show${variant}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 4000);
}

function renderThemeButton() {
  $('#theme-select').value = store.theme;
  const meta = THEME_META[store.theme] || THEME_META.system;
  const label = i18n.t(meta.labelKey);
  const iconEl = $('#theme-icon');
  const labelEl = $('#theme-label');
  const btn = $('#theme-toggle');
  if (iconEl) iconEl.textContent = meta.icon;
  if (labelEl) labelEl.textContent = label;
  if (btn) {
    const aria = i18n.t('themeAria', { mode: label });
    btn.setAttribute('aria-label', aria);
    btn.title = aria;
  }
}

function applyTheme(mode, { persist = true } = {}) {
  const next = THEMES.includes(mode) ? mode : 'system';
  store.theme = next;
  if (next === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = next;
  if (persist) writeStorage('fp-theme', next);
  renderThemeButton();
}

function cycleTheme() {
  const next = THEMES[(THEMES.indexOf(store.theme) + 1) % THEMES.length];
  applyTheme(next);
}

function isTabVisible(tab) {
  return store.activeTab === tab;
}

function applyTabVisibility() {
  paintNavigation(ctx);
}

function setActiveTab(tab, { syncHash = true, scrollTop = true } = {}) {
  let next = destination(tab, DESKTOP);
  const from = store.activeTab;
  if (syncHash && from !== next) {
    const hash = '#tab=' + next;
    try { history.pushState({ from }, '', hash); } catch { location.hash = hash; }
  }
  store.activeTab = next;
  if (from === 'anger' && next !== 'anger' && store.angerSim !== null) {
    store.angerSim = null;
    updateAngerMeter(ctx);
  }
  if (store.state && next === 'overview') renderMain(ctx);
  if (store.state && (next === 'overview' || next === 'activity')) renderLog(ctx);
  if (from !== next) {
    $('#more-tools').open = false;
    if (!document.activeElement?.closest('#workspace-tabs, #section-tabs, #section-picker')) $('#main').focus({ preventScroll: true });
  }
  applyTabVisibility();
  if (scrollTop) window.scrollTo({ top: 0 });
  if (next === 'desktop' && store.state) void refreshDesktopInfo();
  if (next === 'meta' && store.state) renderMeta(ctx);
  if (next === 'moments' && store.state) {
    ensureMomentsLoaded(ctx);
    renderShare(ctx);
  }
}

function navigateTo(tab, selector, { focus = false, focusSelector = null } = {}) {
  const target = selector ? $(selector) : null;
  // Old integrations still address sections by ID. Route to their current owner.
  setActiveTab(target?.closest('section[data-tab]')?.dataset.tab || tab);
  const el = focusSelector ? $(focusSelector) : target;
  for (let node = el; node; node = node.parentElement) {
    if (node.tagName !== 'DETAILS') continue;
    node.open = true;
    if (node.classList.contains('provider-advanced')) store.providerAdvancedOpen = true;
  }
  if (el && !el.matches('section[data-tab]')) el.scrollIntoView({ block: 'nearest' });
  if (el && (focusSelector || focus)) {
    // A card is not focusable by default: focus() would silently do nothing and leave a keyboard user,
    // whose button has just left the screen, on nothing at all.
    if (!el.matches('a[href], button, input, select, textarea, summary, [tabindex]')) el.setAttribute('tabindex', '-1');
    el.focus({ preventScroll: true });
  }
}

async function api(path, body) {
  const res = await fetch(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      'x-fuckpilot-token': TOKEN,
      'x-fuckpilot-locale': i18n.intlTag(),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = i18n.t('requestFailed');
    let code;
    try {
      const errJson = await res.json();
      code = errJson?.code;
    } catch {}
    throw Object.assign(new Error(msg), { code });
  }
  return res.json();
}

const ctx = {
  store,
  i18n,
  api,
  load,
  save,
  toast,
  navigateTo,
  isTabVisible,
  LIVE,
  TOKEN,
  DESKTOP,
  desktop,
  $,
  slogans,
  activeShareCard: () => activeShareCard(store),
  rerender: () => render(),
};

function renderTopbar() {
  const { t } = i18n;
  const state = store.state;
  const statusEl = $('#top-status');
  statusEl.hidden = !LIVE || !state;
  if (state) {
    statusEl.textContent = t(state.config?.enabled ? 'homePauseAll' : 'homeResume');
    statusEl.title = t(state.config?.enabled ? 'topToggleOff' : 'topToggleOn');
  }

  const targets = state?.quickTargets || [];
  const target = $('#quick-target');
  const choose = targets.length > 1 && targets.some(t => t.surface === 'app');
  target.hidden = !LIVE || (!choose && targets[0]?.surface !== 'app' && !store.selectedTarget);
  target.setAttribute('aria-label', t('quickTarget'));
  if (!target.hidden && document.activeElement !== target) {
    const list = targets.map((item, index) => {
      const surface = item.surface === 'app' ? ' App' : item.surface ? ' ' + item.surface.toUpperCase() : '';
      const time = i18n.formatDate(item.lastSeen, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return new Option(item.name + surface + ' · ' + time + ' (#' + (index + 1) + ')', item.ref);
    });
    target.replaceChildren(new Option(t('quickTarget'), ''), ...list);
    target.value = store.selectedTarget || (choose ? '' : targets[0]?.ref || '');
    if (target.selectedIndex < 0) target.value = '';
  }
  target.disabled = store.quickRoastBusy;
  const roastBtn = $('#quick-roast');
  if (roastBtn) {
    roastBtn.querySelector('span').textContent = store.quickRoastBusy ? t('quickRoastBusy') : t('quickRoast');
    roastBtn.disabled = !LIVE || !state || store.quickRoastBusy;
  }

  const uiSel = $('#ui-lang-select');
  if (uiSel) {
    uiSel.setAttribute('aria-label', t('uiLangLabel'));
    const activeVal = store.langPinned
      ? store.lang
      : (normalizeUiLocale(state?.config?.uiLanguage) || 'auto');
    if (document.activeElement !== uiSel) uiSel.value = activeVal;
  }

  renderThemeButton();
}

function render(opts = {}) {
  const { t } = i18n;
  document.documentElement.lang = i18n.intlTag();
  document.body.classList.toggle('censor', store.censor);
  for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = t(el.dataset.i18n);
  for (const el of document.querySelectorAll('[data-i18n-aria-label]')) el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel));
  $('#language-code').textContent = ({ zh: '中文', en: 'EN', 'es-ES': 'ES', 'es-419': 'LAT' })[store.lang] || 'EN';
  const langBtn = $('#lang');
  if (langBtn) {
    langBtn.textContent = t('lang');
    langBtn.setAttribute('aria-label', t('uiLangLabel'));
  }
  $('#sfw').textContent = store.censor ? t('censorOn') : t('censorOff');
  $('#sfw').setAttribute('aria-pressed', String(store.censor));
  renderTopbar();
  renderHumanNotes(ctx);

  const banner = $('#banner');
  document.body.classList.toggle('disconnected', !store.state);
  const notices = $('#blocker-notices');
  const messages = (store.state?.sessions || []).flatMap((s) => (s.blockers || []).map((b) =>
    (s.agentName || s.adapter) + ' · ' + t('blocker_' + b.kind, { operation: b.operation })));
  for (const s of store.state?.sessions || []) {
    if (s.pausedUntil > store.state.now) messages.push((s.agentName || s.adapter) + ' · ' + t('delivery_paused'));
  }
  // Model quota is global and takes the primary action on Home.
  const unique = [...new Set(messages)];
  const noticeText = unique.join('\n');
  if (notices.dataset.message !== noticeText || notices.lang !== store.lang) {
    notices.dataset.message = noticeText;
    notices.lang = store.lang;
    const wasOpen = notices.querySelector('details')?.open;
    notices.replaceChildren();
    if (unique.length > 1) {
      const details = document.createElement('details');
      const summary = document.createElement('summary');
      summary.textContent = t('homeBlockers', { n: unique.length });
      details.open = !!wasOpen;
      details.append(summary, noticeText);
      notices.append(details);
    } else notices.textContent = noticeText;
  }
  notices.hidden = !unique.length;
  if (!store.state) {
    banner.hidden = false;
    const retry = document.createElement('button');
    retry.className = 'btn small';
    retry.type = 'button';
    retry.textContent = t('homeRetry');
    retry.onclick = () => load();
    const heading = document.createElement('h1');
    heading.textContent = t('homeOffline');
    banner.replaceChildren(heading, t('offlineBanner'), retry);
    renderCommunity(ctx);
    applyTabVisibility();
    document.body.classList.add('ready');
    return;
  }
  banner.hidden = LIVE;
  if (!LIVE) {
    const ts = store.state.snapshot?.generatedAt || store.state.now;
    banner.textContent = t('snapshot', { t: i18n.formatDate(ts, { dateStyle: 'medium', timeStyle: 'short' }) });
  }

  renderDesktopUpdateNotice(ctx);
  renderMain(ctx, opts.flash);
  renderAnger(ctx);
  renderVoice(ctx);
  renderWorkshop(ctx);
  renderReport(ctx);
  renderPetCard(ctx);
  renderTts(ctx);
  renderStubborn(ctx);
  if (isTabVisible('moments')) renderShare(ctx);
  if (isTabVisible('meta')) renderMeta(ctx);
  renderBoard(ctx);
  renderDossier(ctx);
  renderLog(ctx);
  renderAgents(ctx);
  if (!$('#provider-setup')?.contains(document.activeElement)) renderProviderSetup(ctx);
  if (!$('#adv')?.contains(document.activeElement)) renderAmmo(ctx);
  renderEcosystem(ctx);
  renderHealth(ctx);
  renderDesktopApp(ctx);
  renderCommunity(ctx);
  renderPauses(ctx);
  renderDiagnostics(ctx);
  applyTabVisibility();
  $('#version').textContent = `v${store.state.version || ''}`;
  document.body.classList.add('ready');
}

function refreshTtsVoices() {
  if (!LIVE) return;
  store.ttsVoicesLoaded = true;
  return api('/api/tts/voices').then((r) => {
    if (Array.isArray(r?.voices) && r.voices.length) store.ttsVoices = r.voices;
    if (r && Object.prototype.hasOwnProperty.call(r, 'voiceForVariant')) {
      store.ttsVoiceForVariant = r.voiceForVariant !== false;
    }
    if (store.state) renderTts(ctx);
  }).catch(() => {});
}

let stateRequest = 0;
let reportRequest = 0;
function applyDashboardState(state) {
  const changed = store.state && store.state.recordsRevision !== state.recordsRevision;
  store.state = state;
  if (!changed) return;
  // A later pass or an external veto changes the derived views even if the
  // newest roast and the first twelve gallery IDs have not changed.
  store.momentsAll = null;
  store.momentCounts = null;
  store.selectedShareCardCache = null;
  store.sharePreviewSig = '';
  store.reportCache = null;
  if (store.reportPeriod !== 'day' || (store.reportDate && store.reportDate !== state.dailyReport?.date)) {
    void fetchReport(store.reportPeriod, store.reportDate);
  }
}
async function refreshDesktopInfo() {
  if (!DESKTOP) return;
  try {
    store.desktopInfo = await desktop.getInfo();
    if (!store.updateStatus && store.desktopInfo?.updateState) store.updateStatus = store.desktopInfo.updateState;
    if (store.state) {
      renderDesktopApp(ctx);
      renderDesktopUpdateNotice(ctx);
    }
  } catch {}
}

async function load() {
  const seq = ++stateRequest;
  const asked = i18n.intlTag();
  try {
    const state = LIVE
      ? await api('/api/state')
      : await (await fetch('state.json', { cache: 'no-store' })).json();
    if (seq !== stateRequest) return;
    applyDashboardState(state);
  } catch {
    if (seq !== stateRequest) return;
    store.state = null;
  }

  const ui = store.state?.config?.uiLanguage;
  if (!store.langPinned && store.state) {
    const norm = ui && ui !== 'auto' ? normalizeUiLocale(ui) : null;
    store.lang = norm || resolveBrowserLocale();
  }
  // The first request leaves before the chosen language is known. Ask once more, so the lines the server
  // writes are not left in the system language inside a page in the user's language.
  if (LIVE && store.state && i18n.intlTag() !== asked) return load();
  render();
  if (DESKTOP && (!store.desktopInfo || store.activeTab === 'desktop')) void refreshDesktopInfo();
  if (LIVE && !store.ttsVoicesLoaded) refreshTtsVoices();
}

async function save(patch) {
  if (!LIVE) return;
  await api('/api/config', patch);
  await load();
  if (patch && ('uiLanguage' in patch || 'language' in patch || 'spanishVariant' in patch || 'spanishSlang' in patch)) {
    refreshTtsVoices();
  }
}

async function refresh(flash) {
  const seq = ++stateRequest;
  try {
    const state = await api('/api/state');
    if (seq !== stateRequest) return;
    applyDashboardState(state);
  } catch {
    if (seq !== stateRequest) return;
    // Do not continue advertising active supervision after the state endpoint fails.
    store.state = null;
  }
  render({ flash });
}

async function triggerQuickRoast(retryId = '') {
  if (!LIVE || !store.state || store.quickRoastBusy) return;
  const { t } = i18n;
  if (!retryId && !store.state.config.enabled) {
    toast(t('quickRoastPaused'));
    return;
  }
  if (!retryId && !configured(store.state) && !store.state.quickTargets?.length && !store.state.sessions?.[0]?.blockers?.length) {
    // No conversation to answer yet and no model: show an example and leave the real action to a later,
    // deliberate click. With a live conversation the local rules check it like any other roast.
    nextExample(ctx);
    const setup = $('#setup');
    if (!setup.hidden) {
      setup.classList.add('requested');
      $('#key').focus({ preventScroll: true });
      setup.scrollIntoView({ block: 'nearest' });
    }
    toast(t('directNeedsModel'));
    return;
  }
  const picker = $('#quick-target');
  const targetRef = picker.hidden ? store.state.quickTargets?.[0]?.ref : picker.value;
  if (!retryId && !picker.hidden && !targetRef) {
    toast(t('quickTarget'));
    picker.focus();
    return;
  }
  store.quickRoastBusy = true;
  renderTopbar();
  try {
    const r = retryId ? await api('/api/delivery/retry', { recordId: retryId }) : await api('/api/roast-now', { targetRef });
    if (r.delivery === 'confirmed') {
      store.preview = null;
      toast(t('delivery_confirmed'), 'ok');
    } else if (['sent', 'unconfirmed'].includes(r.delivery)) {
      toast(t('delivery_' + r.delivery));
    } else if (r.reason === 'sidecar_required' && !r.recordId) {
      toast(t('sidecarOffline'), 'err');
    } else if (r.reason === 'select_session' || r.reason === 'session_changed') {
      toast(t('quickTarget'));
    } else if (r.delivery === 'queued') {
      store.preview = null;
      toast(t(r.target === 'antigravity' ? 'delivery_hook_wait' : 'delivery_queued'));
    } else if (r?.blocker) {
      toast(t('blocker_' + r.blocker.kind, { operation: r.blocker.operation }), 'info');
    } else if (r?.reason === 'paused') {
      toast(t('quickRoastPaused'), 'info');
    } else if (r?.reason === 'no_active_session') {
      toast(t('quickRoastNoSession'), 'info');
    } else if (r?.reason === 'no_key') {
      toast(t('quickRoastNeedKey'), 'err');
    } else if (['nothing_to_roast', 'judge_pass', 'pass', 'no_signals', 'empty_turn'].includes(r?.reason)) {
      toast(t('quickRoastNothing'));
    } else if (r?.reason === 'local_pass') {
      toast(t('quickRoastLocalNothing'));
    } else if (r?.reason === 'judge_error') {
      // Nothing was generated, so nothing was sent: name what broke instead of "try again later".
      toast(judgeErrorTitle(t, Number(r.judgeStatus) || 0), 'err');
    } else if (r.delivery === 'failed') {
      toast(t('delivery_failed'), 'err', r.retryable ? r.recordId : '');
    } else {
      toast(t(r.reason === 'delivery_paused' ? 'delivery_paused' : 'deliveryBlocked'), 'err');
    }
  } catch {
    toast(t('deliveryUnknown'), 'err');
  } finally {
    store.quickRoastBusy = false;
    renderTopbar();
    await refresh(false);
  }
}

async function submitKey(e) {
  e.preventDefault();
  const { t } = i18n;
  const key = $('#key').value.trim();
  const preset = store.activeTab === 'model';
  const err = $('#key-err');
  err.textContent = '';
  const btn = $('#key-save');
  btn.disabled = true;
  try {
    const r = await api('/api/key', { apiKey: key });
    if (r.ok) {
      $('#key').value = '';
      toast(t('keyOk'), 'ok');
      await load();
      // A direct connection must not overwrite previously chosen controls or budgets.
      if (preset) await runQuickSetup(ctx);
    } else {
      err.textContent = { format: t('errFormat'), invalid_key: t('errInvalid'), no_balance: t('errBalance'), rate_limited: t('errRate') }[r.reason] || t('errNetwork');
    }
  } catch {
    err.textContent = t('errNetwork');
  } finally {
    btn.disabled = false;
  }
}

let sseConnected = false;
let sseAttempt = 0;
let sseReconnectTimer = null;
let pollTimer = null;
let eventSource = null;

function schedulePoll() {
  clearTimeout(pollTimer);
  if (!LIVE) return;
  const delay = sseConnected ? POLL_CONNECTED_MS : POLL_DISCONNECTED_MS;
  pollTimer = setTimeout(async () => {
    if (document.visibilityState === 'visible') await (store.state ? refresh(false) : load());
    schedulePoll();
  }, delay);
}

function scheduleReconnect() {
  if (!LIVE || !window.EventSource) return;
  clearTimeout(sseReconnectTimer);
  const delay = SSE_BACKOFF_MS[Math.min(sseAttempt, SSE_BACKOFF_MS.length - 1)];
  sseAttempt += 1;
  sseReconnectTimer = setTimeout(connectEvents, delay);
}

function connectEvents() {
  if (!LIVE || !window.EventSource) return;
  clearTimeout(sseReconnectTimer);
  if (eventSource) {
    try { eventSource.close(); } catch {}
    eventSource = null;
  }
  try {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(TOKEN)}`);
    eventSource = es;
    const markConnected = () => {
      if (eventSource !== es) return;
      if (!sseConnected && !store.state) void load();
      sseConnected = true;
      sseAttempt = 0;
      schedulePoll();
    };
    es.addEventListener('open', markConnected);
    es.addEventListener('hello', markConnected);
    es.addEventListener('record', async (e) => {
      let rec = null;
      try { rec = JSON.parse(e.data); } catch {}
      const before = new Map((store.state?.recent || []).map(r => [r.id, r.deliveryStatus]));
      const confirmedId = rec?.confirmed?.at(-1);
      if (confirmedId) store.preview = null;
      await refresh(Boolean(confirmedId));
      const rows = store.state?.recent || [];
      const failed = rows.find(r => r.deliveryStatus === 'failed' && before.get(r.id) !== 'failed');
      if (failed) {
        toast(i18n.t('delivery_failed'), 'err', failed.retryable && failed.pausedUntil <= store.state.now ? failed.id : '');
      } else if (confirmedId && rows.some(r => r.id === confirmedId && r.deliveryStatus === 'confirmed')) {
        toast(i18n.t('delivery_confirmed'), 'ok');
      }
    });
    es.addEventListener('config', () => refresh(false));
    es.addEventListener('tts', (e) => {
      let ev = null;
      try { ev = JSON.parse(e.data); } catch {}
      handleTtsEvent(ctx, ev);
    });
    es.addEventListener('error', () => {
      if (eventSource !== es) return;
      try { es.close(); } catch {}
      eventSource = null;
      sseConnected = false;
      schedulePoll();
      scheduleReconnect();
    });
  } catch {
    sseConnected = false;
    schedulePoll();
    scheduleReconnect();
  }
}

async function fetchReport(period, date) {
  const request = ++reportRequest;
  if (!LIVE || !store.state) {
    store.reportCache = null;
    renderReport(ctx);
    return;
  }
  const params = new URLSearchParams();
  params.set('period', period);
  if (date) params.set('date', date);
  try {
    const r = await api(`/api/report?${params.toString()}`);
    if (request !== reportRequest) return;
    store.reportCache = r;
    if (r?.date) store.reportDate = r.date;
  } catch {
    if (request !== reportRequest) return;
    store.reportCache = null;
  }
  renderReport(ctx);
}

function bindControls() {
  bindDesktopActions(ctx);
  bindCommunity(ctx);
  bindMeta(ctx);
  bindHumanNotes(ctx);
  bindNavigation(ctx, go => setActiveTab(go));
  for (const sel of [$('#ui-lang-select'), $('#cfg-ui-lang')]) {
    if (!sel) continue;
    sel.innerHTML = [
      `<option value="auto" data-i18n="uiLangAuto">Auto / 自动 / Automático</option>`,
      ...UI_LOCALES.map((loc) => `<option value="${loc}">${i18n.esc(UI_LOCALE_NAMES[loc] || loc)}</option>`),
    ].join('');
  }

  const applyUiLanguageChange = async (val) => {
    if (val === 'auto') {
      store.langPinned = false;
      store.lang = resolveBrowserLocale();
    } else {
      store.langPinned = true;
      store.lang = normalizeUiLocale(val) || 'en';
    }
    if (LIVE && store.state) {
      await save({ uiLanguage: val === 'auto' ? 'auto' : store.lang });
    } else {
      render();
    }
  };

  $('#ui-lang-select')?.addEventListener('change', (e) => applyUiLanguageChange(e.target.value));
  $('#cfg-ui-lang')?.addEventListener('change', (e) => applyUiLanguageChange(e.target.value));
  $('#cfg-es-variant')?.addEventListener('change', (e) => store.state && save({ spanishVariant: e.target.value }));
  $('#cfg-es-slang')?.addEventListener('change', (e) => store.state && save({ spanishSlang: e.target.value }));

  window.speechSynthesis?.addEventListener?.('voiceschanged', () => {
    if (store.state) renderTts(ctx);
  });

  $('#theme-toggle').addEventListener('click', cycleTheme);
  $('#theme-select').addEventListener('change', e => applyTheme(e.target.value));
  $('#quick-target').addEventListener('change', event => { store.selectedTarget = event.target.value; });
  $('#quick-roast').addEventListener('click', () => triggerQuickRoast());
  document.addEventListener('click', event => {
    const retry = event.target.closest('[data-retry-delivery]');
    if (retry && LIVE && !store.quickRoastBusy) {
      retry.disabled = true;
      triggerQuickRoast(retry.dataset.retryDelivery);
    }
  });

  window.addEventListener('hashchange', () => setActiveTab(parseHashTab(), { syncHash: false }));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && LIVE) {
      if (!sseConnected) connectEvents();
      if (store.state) refresh(false);
      else void load();
    }
  });

  async function toggleSupervision() {
    if (!LIVE || !store.state || $('#master').disabled) return;
    $('#more-tools').open = false;
    const master = $('#master');
    const enabled = !store.state.config.enabled;
    store.toggleBusy = true;
    master.setAttribute('aria-checked', String(enabled));
    master.setAttribute('aria-busy', 'true');
    master.disabled = $('#top-status').disabled = true;
    try { await save({ enabled }); }
    catch {
      master.setAttribute('aria-checked', String(!enabled));
      toast(i18n.t('requestFailed'), 'err');
    } finally {
      store.toggleBusy = false;
      master.removeAttribute('aria-busy');
      master.disabled = $('#top-status').disabled = false;
    }
  }
  $('#master').addEventListener('click', toggleSupervision);
  $('#top-status').addEventListener('click', toggleSupervision);
  bindPauses(ctx);
  bindDiagnostics(ctx);
  $('#fire').addEventListener('input', e => {
    const level = Number(e.target.value);
    paintFire(ctx, level);
    paintExample(ctx, level);
  });
  $('#fire').addEventListener('change', async e => {
    if (store.preview?.kind === 'live') store.preview = null;
    try { await save({ fireLevel: Number(e.target.value) }); }
    catch {
      if (store.state) {
        $('#fire').value = store.state.config.fireLevel;
        renderMain(ctx);
      }
      toast(i18n.t('requestFailed'), 'err');
    }
  });
  $('#setup').addEventListener('submit', submitKey);
  $('#key').addEventListener('input', () => { $('#key-err').textContent = ''; });

  $('#anger-mode').addEventListener('click', () => store.state && save({ angerMode: store.state.config.angerMode === 'progressive' ? 'fixed' : 'progressive' }));
  $('#anger-reset').addEventListener('click', async () => {
    if (!LIVE || !store.state) return;
    const btn = $('#anger-reset');
    btn.disabled = true;
    try {
      await api('/api/anger/reset', {});
      store.angerSim = null;
      toast(i18n.t('angerResetOk'), 'ok');
      await load();
    } finally {
      btn.disabled = false;
    }
  });
  $('#anger-sim').addEventListener('input', (e) => {
    store.angerSim = Number(e.target.value);
    updateAngerMeter(ctx);
  });
  $('#anger-sim-live').addEventListener('click', () => {
    store.angerSim = null;
    updateAngerMeter(ctx);
  });

  $('#report-date').addEventListener('change', async (e) => {
    const date = e.target.value;
    reportRequest++;
    store.reportDate = date;
    const todayStr = store.state?.dailyReport?.date || localDateStr(store.state?.now);
    if (!LIVE || (store.reportPeriod === 'day' && date === todayStr)) {
      store.reportCache = null;
      renderReport(ctx);
      return;
    }
    await fetchReport(store.reportPeriod, date);
  });
  for (const btn of document.querySelectorAll('[data-report-period]')) {
    btn.addEventListener('click', async () => {
      const period = btn.dataset.reportPeriod;
      if (!['day', 'week', 'month', 'year'].includes(period) || store.reportPeriod === period) return;
      reportRequest++;
      store.reportPeriod = period;
      store.reportDate = null;
      store.reportCache = null;
      if (period === 'day' || !LIVE) {
        renderReport(ctx);
        return;
      }
      renderReport(ctx);
      await fetchReport(period, null);
    });
  }
  $('#report-save').addEventListener('click', () => store.state && saveReportImage(ctx));
  $('#report-copy').addEventListener('click', () => store.state && copyReportImage(ctx));
  $('#report-copy-text').addEventListener('click', () => store.state && copyReportText(ctx));

  $('#pet-enabled').addEventListener('click', () => store.state && savePetPatch(ctx, { desktopPet: !(store.state.config?.desktopPet === true) }));
  $('#pet-click-through').addEventListener('click', () => store.state && savePetPatch(ctx, { desktopPetClickThrough: !(store.state.config?.desktopPetClickThrough !== false) }));
  $('#pet-reset-pos').addEventListener('click', async () => {
    if (!DESKTOP || !desktop?.resetPetPosition) return;
    await desktop.resetPetPosition();
    toast(i18n.t('petResetPosOk'), 'ok');
    await load();
  });
  $('#pet-open-preview').addEventListener('click', (e) => {
    if (DESKTOP && desktop?.openPetPreview) {
      e.preventDefault();
      desktop.openPetPreview();
    }
  });

  $('#tts-enabled').addEventListener('click', () => store.state && saveTtsPatch(ctx, { enabled: !ttsConfig(store).enabled }));
  $('#tts-engine').addEventListener('change', (e) => {
    if (!store.state) return;
    const eng = e.target.value;
    $('#tts-custom-fields').hidden = eng !== 'custom';
    saveTtsPatch(ctx, { engine: eng });
  });
  $('#tts-voice').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { voice: e.target.value }));
  $('#tts-rate').addEventListener('input', (e) => paintTtsSliders(ctx, Number(e.target.value), Number($('#tts-volume').value)));
  $('#tts-rate').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { rate: Number(e.target.value) }));
  $('#tts-volume').addEventListener('input', (e) => paintTtsSliders(ctx, Number($('#tts-rate').value), Number(e.target.value)));
  $('#tts-volume').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { volume: Number(e.target.value) }));
  $('#tts-min-severity').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { minSeverity: Number(e.target.value) }));
  $('#tts-sfw-bleep').addEventListener('click', () => store.state && saveTtsPatch(ctx, { sfwBleep: !ttsConfig(store).sfwBleep }));
  $('#tts-quiet-enabled').addEventListener('click', () => store.state && saveTtsPatch(ctx, { quietHours: { enabled: !ttsConfig(store).quietHours?.enabled } }));
  $('#tts-quiet-start').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { quietHours: { start: e.target.value } }));
  $('#tts-quiet-end').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { quietHours: { end: e.target.value } }));
  $('#tts-endpoint').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { endpoint: e.target.value.trim() }));
  $('#tts-model').addEventListener('change', (e) => store.state && saveTtsPatch(ctx, { model: e.target.value.trim() || 'tts-1' }));
  $('#tts-key-save').addEventListener('click', async () => {
    if (!LIVE || !store.state) return;
    const btn = $('#tts-key-save');
    btn.disabled = true;
    try {
      await api('/api/tts/key', { apiKey: $('#tts-api-key').value.trim() });
      $('#tts-api-key').value = '';
      toast(i18n.t('ttsKeySavedOk'), 'ok');
      await load();
    } finally {
      btn.disabled = false;
    }
  });
  $('#tts-test').addEventListener('click', async () => {
    if (!LIVE || !store.state) return;
    const btn = $('#tts-test');
    btn.disabled = true;
    try {
      const cur = ttsConfig(store);
      const draft = {
        ...cur,
        engine: $('#tts-engine').value,
        voice: $('#tts-voice').value,
        rate: Number($('#tts-rate').value),
        volume: Number($('#tts-volume').value),
        sfwBleep: $('#tts-sfw-bleep').getAttribute('aria-checked') === 'true',
        endpoint: $('#tts-endpoint').value.trim(),
        model: $('#tts-model').value.trim() || 'tts-1',
      };
      const r = await api('/api/tts/test', { lang: store.lang, tts: draft });
      if (!r?.ok) toast(i18n.t('ttsTestFailed', { e: r?.reason || 'error' }), 'err');
    } catch (err) {
      toast(i18n.t('ttsTestFailed', { e: err.message }), 'err');
    } finally {
      btn.disabled = false;
    }
  });
  $('#tts-stop').addEventListener('click', async () => {
    if (!LIVE || !store.state) return;
    try { window.speechSynthesis?.cancel?.(); } catch {}
    await api('/api/tts/stop', {});
    store.ttsSpeaking = false;
    renderTtsStatusPill(ctx);
    renderPetCard(ctx);
    toast(i18n.t('ttsStoppedOk'));
  });

  $('#stubborn-enabled').addEventListener('click', () => store.state && save({ stubbornDetector: !(store.state.config?.stubbornDetector !== false) }));

  $('#share-prev').addEventListener('click', () => {
    const list = shareCardsList(store);
    if (list.length <= 1) return;
    const { idx } = activeShareCard(store);
    store.selectedShareCardId = list[(idx - 1 + list.length) % list.length].id;
    store.shareStyleNotice = null;
    renderShare(ctx);
  });
  $('#share-next').addEventListener('click', () => {
    const list = shareCardsList(store);
    if (list.length <= 1) return;
    const { idx } = activeShareCard(store);
    store.selectedShareCardId = list[(idx + 1) % list.length].id;
    store.shareStyleNotice = null;
    renderShare(ctx);
  });
  $('#share-save').addEventListener('click', () => store.state && saveShareImage(ctx));
  $('#share-copy-img').addEventListener('click', () => store.state && copyShareImage(ctx));
  $('#share-copy-short').addEventListener('click', () => store.state && copyShareText(ctx, true));
  $('#share-copy-text').addEventListener('click', () => store.state && copyShareText(ctx));
  $('#share-native').addEventListener('click', () => store.state && shareNative(ctx));
  $('#share-to-rage').addEventListener('click', () => store.state && shareToRage(ctx));
  $('#share-pin').addEventListener('click', () => {
    if (!LIVE || !store.state) return;
    const { card } = activeShareCard(store);
    if (!card || card.isDemo || !card.id) return;
    toggleMomentPin(ctx, card.id);
  });
  $('#moment-wall').addEventListener('click', (e) => {
    if (store.state) handleMomentWallClick(ctx, e);
  });
  $('#moment-wall').addEventListener('keydown', (e) => {
    if (store.state) handleMomentWallKeydown(ctx, e);
  });
  $('#share-export-md').addEventListener('click', () => store.state && exportShareMarkdown(ctx));
  $('#share-audit').addEventListener('click', () => store.state && auditShareCard(ctx));
  for (const btn of document.querySelectorAll('[data-share-filter]')) {
    btn.addEventListener('click', () => {
      store.shareFilter = btn.dataset.shareFilter;
      store.shareStyleNotice = null;
      store.shareFilteredCache = null;
      renderShare(ctx);
    });
  }
  for (const btn of document.querySelectorAll('[data-share-theme]')) {
    btn.addEventListener('click', () => {
      const theme = btn.dataset.shareTheme;
      store.shareThemeOverride = theme;
      renderShare(ctx);
      renderMeta(ctx);
      renderReport(ctx);
      if (LIVE && store.state) save({ shareTheme: theme });
    });
  }
  for (const btn of document.querySelectorAll('[data-share-template]')) {
    btn.addEventListener('click', () => setShareTemplate(ctx, btn.dataset.shareTemplate));
  }
  for (const btn of document.querySelectorAll('[data-share-ratio]')) {
    btn.addEventListener('click', () => setShareRatio(ctx, btn.dataset.shareRatio));
  }
  $('#share-random-style').addEventListener('click', () => randomizeShareStyle(ctx));
  const view = $('#share-lightbox');
  $('#share-zoom').addEventListener('click', () => {
    view.showModal();
    renderShare(ctx);
  });
  $('#share-preview').addEventListener('click', event => {
    if (event.target.matches('canvas')) $('#share-zoom').click();
  });
  $('#share-lightbox-close').addEventListener('click', () => view.close());
  view.addEventListener('close', () => {
    const canvas = view.querySelector('canvas');
    canvas.classList.remove('full-size');
    canvas.width = 0;
  });
  view.addEventListener('click', event => {
    const action = event.target.closest('[data-action]')?.dataset.action;
    if (action) document.getElementById(action).click();
    if (event.target.matches('canvas')) event.target.classList.toggle('full-size');
  });
  $('#share-next-style').addEventListener('click', () => nextShareStyle(ctx));
  $('#share-next-variant').addEventListener('click', () => cycleShareVariant(ctx));

  $('#workshop-tab-curated').addEventListener('click', () => { store.workshopTab = 'curated'; renderWorkshop(ctx); });
  $('#workshop-tab-create').addEventListener('click', () => { store.workshopTab = 'create'; renderWorkshop(ctx); });
  $('#workshop-search').addEventListener('input', (e) => { store.workshopSearch = e.target.value; renderWorkshop(ctx); });
  $('#ws-rage').addEventListener('click', () => {
    const btn = $('#ws-rage');
    btn.setAttribute('aria-checked', String(btn.getAttribute('aria-checked') !== 'true'));
  });
  $('#workshop-import-btn').addEventListener('click', async () => {
    if (!LIVE) { toast(i18n.t('workshopReadOnly'), 'err'); return; }
    const val = $('#workshop-import-input').value.trim();
    if (!val) { toast(i18n.t('workshopImportEmpty'), 'err'); return; }
    const btn = $('#workshop-import-btn');
    btn.disabled = true;
    try {
      const payload = val.startsWith('fp-persona:') ? { code: val } : val.startsWith('{') ? { json: val } : { id: val };
      const r = await api('/api/workshop/install', payload);
      $('#workshop-import-input').value = '';
      store.workshopTab = 'curated';
      toast(i18n.t('workshopInstallOk', { name: i18n.pick(r.pack?.name) || r.pack?.id || '' }), 'ok');
      await load();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
  $('#workshop-export-personal').addEventListener('click', async () => {
    if (!LIVE) { toast(i18n.t('workshopReadOnly'), 'err'); return; }
    if (!store.state?.voiceProfile) { toast(i18n.t('workshopNoVoice'), 'err'); return; }
    const btn = $('#workshop-export-personal');
    btn.disabled = true;
    try {
      const r = await api('/api/workshop/export?id=personal');
      store.workshopExportCode = r.shareCode || '';
      renderWorkshop(ctx);
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });
  $('#workshop-export-copy').addEventListener('click', async () => {
    if (!store.workshopExportCode) return;
    const ok = await copyTextToClipboard(store.workshopExportCode);
    toast(i18n.t(ok ? 'workshopCodeCopied' : 'workshopCodeFail'), ok ? 'ok' : 'err');
  });
  $('#workshop-create-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!LIVE) { toast(i18n.t('workshopReadOnly'), 'err'); return; }
    const btn = $('#ws-create-submit');
    btn.disabled = true;
    try {
      const payload = buildWorkshopPackPayload(ctx);
      const r = await api('/api/workshop/create', payload);
      store.workshopExportCode = r.shareCode || '';
      e.target.reset();
      $('#ws-rage').setAttribute('aria-checked', 'false');
      store.workshopTab = 'curated';
      toast(i18n.t('workshopCreateOk', { name: i18n.pick(r.pack?.name) || r.pack?.id || '' }), 'ok');
      await load();
    } catch (err) {
      toast(err.message, 'err');
    } finally {
      btn.disabled = false;
    }
  });

  $('#webhook-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!LIVE || !store.state) { toast(i18n.t('ecoWhReadOnly'), 'err'); return; }
    const errEl = $('#wh-err');
    errEl.textContent = '';
    const url = $('#wh-url').value.trim();
    const name = $('#wh-name').value.trim();
    const format = $('#wh-format').value;
    const minSeverity = Number($('#wh-severity').value) || 2;
    const btn = $('#wh-add');
    btn.disabled = true;
    try {
      const existing = Array.isArray(store.state.config?.webhooks) ? store.state.config.webhooks : [];
      const next = [...existing, { id: `wh_${Date.now().toString(36)}`, name, url, format, enabled: true, minSeverity }];
      await save({ webhooks: next });
      e.target.reset();
      toast(i18n.t('ecoWhAddedOk'), 'ok');
    } catch (err) {
      errEl.textContent = err.message;
    } finally {
      btn.disabled = false;
    }
  });
  $('#backup-export').addEventListener('click', async () => {
    if (!LIVE) return;
    const btn = $('#backup-export');
    btn.disabled = true;
    try {
      const res = await fetch('/api/backup/export', { headers: { 'x-fuckpilot-token': TOKEN, 'x-fuckpilot-locale': i18n.intlTag() } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      downloadBlob(new Blob([text], { type: 'application/json;charset=utf-8' }), 'fuckpilot-bundle.json');
      store.ecoBackupStatus = i18n.t('ecoBackupExportOk');
      toast(store.ecoBackupStatus, 'ok');
      renderEcosystem(ctx);
    } catch (err) {
      store.ecoBackupStatus = i18n.t('ecoBackupFail', { e: err.message });
      toast(store.ecoBackupStatus, 'err');
      renderEcosystem(ctx);
    } finally {
      btn.disabled = false;
    }
  });
  $('#backup-import-file').addEventListener('change', (e) => {
    if (!LIVE) return;
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const r = await api('/api/backup/import', { bundle: parsed, merge: true });
        Object.assign(store, { providerDraft: null, providerModels: [], providerProbe: null, providerError: '', preview: null });
        store.ecoBackupStatus = i18n.t('ecoBackupImportOk', { p: r.personasInstalled?.length || 0, m: r.pinnedCount || 0 });
        toast(store.ecoBackupStatus, 'ok');
        await load();
      } catch (err) {
        store.ecoBackupStatus = i18n.t('ecoBackupFail', { e: err.message });
        toast(store.ecoBackupStatus, 'err');
        renderEcosystem(ctx);
      } finally {
        e.target.value = '';
      }
    };
    reader.readAsText(file);
  });
  $('#eco-copy-api').addEventListener('click', async () => {
    const ok = await copyTextToClipboard(ecoApiSnippet(LIVE));
    toast(i18n.t(ok ? 'ecoApiCopied' : 'ecoApiCopyFail'), ok ? 'ok' : 'err');
  });
  $('#eco-doctor-btn').addEventListener('click', () => runHealthCheck(ctx));
  $('#quick-setup-btn').addEventListener('click', () => runQuickSetup(ctx));
  $('#repair-box').addEventListener('change', (event) => {
    const cb = event.target.closest('input[data-repair-id]');
    if (!cb) return;
    toggleRepairItem(ctx, cb.dataset.repairId, cb.checked, cb.dataset.repairRisky === '1');
  });
  $('#repair-box').addEventListener('click', (event) => {
    const btn = event.target.closest('button');
    if (!btn) return;
    if (btn.id === 'repair-apply') applySelectedRepairs(ctx);
    else if (btn.id === 'repair-recheck') runHealthCheck(ctx);
    else if (btn.id === 'repair-rollback') rollbackRepairJournal(ctx, btn.dataset.journalId || '');
  });

  $('#share').addEventListener('click', () => store.state && shareBoardImage(ctx));
  $('#sfw').addEventListener('click', () => {
    store.censor = !store.censor;
    writeStorage('fp-censor', store.censor ? '1' : '0');
    render();
  });
  $('#lang').addEventListener('click', () => {
    const idx = UI_LOCALES.indexOf(store.lang);
    store.lang = UI_LOCALES[(idx + 1) % UI_LOCALES.length];
    store.langPinned = true;
    render();
    refreshTtsVoices();
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.bleep');
    if (b && store.censor) {
      b.classList.toggle('shown');
      e.preventDefault();
    }
  });

  if (DESKTOP && desktop.onUpdateProgress) {
    desktop.onUpdateProgress((p) => {
      store.updateProgress = p;
      if (store.updateDownloading) renderDesktopApp(ctx);
    });
  }
  if (DESKTOP && desktop.onUpdateState) {
    desktop.onUpdateState((state) => {
      if (!state) return;
      store.updateStatus = state;
      if (state.status !== 'available') store.updateNotice = '';
      if (store.state) render();
    });
  }
  if (DESKTOP && desktop.onAdaptersChanged) {
    desktop.onAdaptersChanged((payload) => {
      const names = Array.isArray(payload?.wired) ? payload.wired : [];
      if (names.length) toast(i18n.t('dtRescanWired', { names: names.join(' · ') }), 'ok');
      load();
    });
  }
}

applyTheme(store.theme, { persist: false });
setActiveTab(store.activeTab, { syncHash: false });
bindControls();

load().then(() => {
  if (LIVE) {
    connectEvents();
    schedulePoll();
  }
});
