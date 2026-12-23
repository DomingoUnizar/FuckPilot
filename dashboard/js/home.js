import { localLine } from './local-demo.js';
import { MASCOT_MOODS } from './mascot.js';
import { partialPauses } from './pauses.js';
import { isConnected, isStuck } from './agents.js';
import { showHomeNote } from './notes.js';

// Presentation only. The daemon owns routing, delivery and the decision to run a judge.
export function configured(state) {
  return !!(state?.key?.configured ?? state?.key?.present);
}

export function homeState(state, { live = true } = {}) {
  if (!state) return 'offline';
  if (!live) return 'snapshot';
  if (!state.config.enabled) return 'paused';
  const history = !!state.recent?.length;
  // Without a model the local rules are on duty, so provider trouble cannot apply.
  const usesJudge = configured(state);
  if (!usesJudge && state.key?.required === false) return 'model';
  if (usesJudge && state.judgeBlocker) return state.counters?.lastError?.status === 402 ? 'balance' : 'quota';
  const budget = state.budget;
  const usage = budget?.today;
  if (usesJudge && usage && (usage.calls >= budget.dailyCallLimit || usage.costUSD >= budget.dailyBudgetUSD ||
      (budget.dailyTokenLimit > 0 && (usage.inputTokens || 0) + (usage.outputTokens || 0) >= budget.dailyTokenLimit))) return 'limit';

  const last = state.recent?.[0];
  const error = state.counters?.lastError;
  if (usesJudge && error?.at > (last?.ts || 0)) {
    if (error.status === 402) return 'balance';
    if (error.status === 429) return 'rate';
    return [401, 403].includes(error.status) ? 'credentials' : 'error';
  }
  const sources = state.adapters?.filter(a => isConnected(a) || a.approval?.state === 'checking' || (a.kind === 'browser' && a.lastSeen)) || [];
  const recent = state.sessions?.filter(s => s.lastSeen > state.now - 3 * 3600000) || [];
  const active = state.quickTargets?.length || recent.length;
  if (!sources.length && !active) return 'connect';
  const paused = new Set(state.pauses?.pausedAgents || []);
  const otherActive = recent.some(s => !s.muted && !paused.has(s.adapter));
  if (sources.length && sources.every(a => paused.has(a.id)) && !otherActive) return 'muted';
  if (!usesJudge) return 'local';
  if (!history && !active) return 'ready';
  return 'watch';
}

// A failed judge call has very different fixes, and "try again later" is right for only one of them.
// Every place that names the failure uses this one wording.
export function judgeErrorTitle(t, status) {
  if (status === 401 || status === 403) return t('deliveryGenerateErrorKey');
  if (status === 402) return t('deliveryGenerateErrorQuota');
  if (status === 429) return t('deliveryGenerateErrorRate');
  if (!status) return t('deliveryGenerateErrorOffline');
  return t('deliveryGenerateErrorOther', { status });
}

const stuck = (state) => state.adapters?.find(isStuck);

// [status pill, pose, explanation, action label, action target]. He is on the user's side: smug by
// default, and the angry poses only show up while a roast has just gone out (see petSnapshot).
function sceneCopy(mode, ctx) {
  const { t, ago } = ctx.i18n;
  const { state } = ctx.store;
  const failure = () => `${ago(state.counters.lastError.at)} · ${judgeErrorTitle(t, Number(state.counters.lastError.status) || 0)}`;
  const duty = MASCOT_MOODS[state.pet?.mood] || MASCOT_MOODS.calm;
  switch (mode) {
    case 'local': return state.config.provider && state.config.provider !== 'deepseek'
      ? ['homeLocal', duty, t('homeLocalInfo'), 'homeChoose', 'model']
      : ['homeLocal', duty, t('homeLocalInfo')];
    case 'model': return ['directOffline', 'pilot-0', t('homeModel'), 'homeChoose', 'model'];
    case 'connect': if (stuck(state)) return ['directWaiting', 'inspect', t('homeCodexInfo'), 'homeCodex', 'agents'];
      return configured(state)
      ? ['directWaiting', 'inspect', t('homeConnectInfo'), 'homeSelectAgent', 'agents']
      : ['directWaiting', 'pilot-0', t('homeConnectAny'), 'homeSelectAgent', 'agents'];
    case 'muted': return ['homeMuted', 'hold', '', 'navPauses', 'pauses'];
    case 'paused': return ['paused', 'hold'];
    case 'limit': return ['homeLimit', 'hold', '', 'homeBudget', 'limits'];
    case 'quota': return ['homeQuota', 'hold', '', 'homeReviewModel', 'model'];
    case 'balance': return ['homeBalance', 'hold', failure(), 'homeReviewModel', 'model'];
    case 'rate': return ['homeQuota', 'hold', failure(), 'homeReviewModel', 'model'];
    case 'credentials': return ['homeAuth', 'pilot-2', failure(), 'homeReviewModel', 'model'];
    case 'error': return ['homeError', 'pilot-2', failure(), 'navHealth', 'health'];
    case 'snapshot': return ['snapshotPill', 'inspect'];
    case 'ready': return ['directWaiting', 'inspect'];
    default: return ['listening', duty];
  }
}

export function paintExample(ctx, fire, persona) {
  const { $, store, i18n: { t, bleep } } = ctx;
  const cfg = store.state.config;
  const result = store.preview?.kind === 'live' && !fire && !persona ? store.preview : null;
  const sample = localLine(store.lang, persona || cfg.persona, fire || cfg.fireLevel, store.example);
  const label = result ? (result.failed ? 'directFailed' : 'directTested') : (sample.known ? 'directLocal' : 'directGeneric');
  $('#demo-caption').textContent = result || !sample.known ? t(label)
    : t(store.example ? 'directBug' : 'directTest');
  const line = $('#demo-line');
  const text = result?.text || sample.text;
  if (line.textContent !== text) line.innerHTML = bleep(text);
  $('#instant-preview').classList.toggle('has-error', !!result?.failed);
}

export function nextExample(ctx) {
  ctx.store.example = ((ctx.store.example || 0) + 1) % 2;
  if (ctx.store.preview?.kind === 'live') ctx.store.preview = null;
  paintExample(ctx);
}

export function paintHome(ctx, mode) {
  const { $, store, i18n, LIVE, navigateTo } = ctx;
  const { t, formatNumber, formatPercent } = i18n;
  const { state } = store;
  const [status, pose, info, label, page] = sceneCopy(mode, ctx);
  const card = $('#main-card');
  card.dataset.home = mode;
  const ready = configured(state);
  const partial = partialPauses(state);
  const portrait = $('#watch-pilot');
  if (portrait.dataset.pose !== pose) {
    portrait.dataset.pose = pose;
    portrait.src = 'art/' + pose + '.svg';
  }
  const master = $('#master');
  master.setAttribute('aria-checked', String(!!state.config.enabled));
  master.title = t(state.config.enabled ? 'topToggleOff' : 'topToggleOn');
  master.disabled = !LIVE || !!store.toggleBusy;
  $('#status').textContent = t(status);
  $('#quick-roast').title = !state.config.enabled ? t('quickRoastPaused') : t('quickRoast');
  $('#s-today').textContent = formatNumber(state.stats.today.delivered);
  $('#s-typed').textContent = formatNumber(state.stats.today.charsSaved);
  $('#s-anger').textContent = formatPercent(state.anger?.level || 0);
  $('#home-anger').title = t('navAnger');

  const pauses = $('#home-pauses');
  pauses.hidden = !partial || mode === 'muted';
  pauses.textContent = t('homePartial', { n: partial });
  const codex = $('#home-codex');
  codex.hidden = !stuck(state) || ['connect', 'paused', 'snapshot'].includes(mode);
  const action = $('#home-action');
  action.hidden = !label;
  action.textContent = label ? t(label) : '';
  action.onclick = () => {
    if (page !== 'model') navigateTo(page);
    else navigateTo('model', mode === 'credentials' ? '#provider-api-key' : '#provider-id', { focus: true });
  };
  $('#home-intro').textContent = info || '';
  $('#service-note').hidden = !info && action.hidden && pauses.hidden && codex.hidden;
  $('#choose-provider').onclick = () => navigateTo('model', '#provider-id', { focus: true });
  const demo = $('#try');
  demo.textContent = t(store.tryBusy ? 'trying' : ready ? 'directLiveTry' : 'directMore');
  demo.title = t(ready ? 'previewNote' : 'directLocal');
  demo.disabled = store.tryBusy;
  demo.hidden = !LIVE;
  $('#replay-watch').hidden = !LIVE || ready;
  $('#replay-watch').textContent = t(store.preview?.kind === 'replay' ? 'directFoldReplay' : 'directReplay');
  $('#replay-watch').disabled = store.tryBusy;
  paintExample(ctx);
  showHomeNote(ctx, $('#blocker-notices').hidden);
}

// Reuse the same buttons on Home and Voice. No intermediate picker to open.
export function paintPersonas(ctx) {
  const { $, store, LIVE, navigateTo, toast, save, i18n: { pick, t, esc } } = ctx;
  const { catalog, config } = store.state;
  const list = $('#personas');
  const styles = Object.entries(catalog.personas).map(([id, p]) => [id, pick(p.name), pick(p.tagline)]);
  const key = JSON.stringify(styles);
  function paintChoice(id) {
    for (const b of list.querySelectorAll('button')) {
      const checked = b.dataset.persona === id;
      b.setAttribute('aria-checked', String(checked));
      b.tabIndex = checked ? 0 : -1;
    }
  }
  if (key !== store.personaOptions) {
    store.personaOptions = key;
    list.innerHTML = styles.map(([id, name, subtitle]) =>
      `<button type="button" role="radio" data-persona="${esc(id)}" title="${esc(subtitle)}" ${LIVE ? '' : 'disabled'}>
        <span><strong>${esc(name)}</strong><small>${esc(subtitle)}</small></span><i></i>
      </button>`).join('');
    list.onclick = async event => {
      const id = event.target.closest('button[data-persona]')?.dataset.persona;
      if (!id || !LIVE || !store.state) return;
      if (id === 'personal' && !store.state.voiceProfile) {
        navigateTo('personal', '#voice-card', { focusSelector: '#voice-input' });
        toast(t('voiceNeedTrain'));
        return;
      }
      paintChoice(id);
      if (store.preview?.kind === 'live') store.preview = null;
      paintExample(ctx, null, id);
      try { await save({ persona: id }); }
      catch {
        if (store.state) { paintChoice(store.state.config.persona); paintExample(ctx); }
        toast(t('requestFailed'), 'err');
      }
    };
    list.onkeydown = e => {
      if (!['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      e.preventDefault();
      const items = [...list.querySelectorAll('button')];
      const step = ['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1;
      const item = items[(items.indexOf(e.target) + step + items.length) % items.length];
      item.focus();
      item.click();
    };
  }
  paintChoice(config.persona);
}
