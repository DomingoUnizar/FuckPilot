// Meta-Supervision court: manual "AI audits AI auditing AI" panel.
// Pure presentation + API calls; everything visible here comes from scrub-screened history/share cards.
import {
  renderMetaShareCardCanvas,
  downloadCanvasPng,
  copyCanvasPng,
  copyTextToClipboard,
} from './canvas.js';

const VERDICT_LABEL_KEYS = {
  upheld: 'metaVerdictUpheld',
  partial: 'metaVerdictPartial',
  overturned: 'metaVerdictOverturned',
};

const PROBLEM_TYPE_KEYS = {
  misjudgment: 'metaTypeMisjudgment',
  insufficient_evidence: 'metaTypeInsufficientEvidence',
  over_intervention: 'metaTypeOverIntervention',
  wasted_rework: 'metaTypeWastedRework',
  rule_conflict: 'metaTypeRuleConflict',
};

function metaTone(score) {
  const n = Number(score) || 0;
  if (n >= 60) return { key: 'metaBandWild', cls: 'is-wild' };
  if (n >= 35) return { key: 'metaBandBad', cls: 'is-bad' };
  if (n >= 15) return { key: 'metaBandMild', cls: 'is-mild' };
  return { key: 'metaBandClean', cls: 'is-clean' };
}

function stateMeta(store) {
  return store.state?.meta || { auditor: {}, targets: [], history: [] };
}

function historyOf(store) {
  const list = stateMeta(store).history;
  return Array.isArray(list) ? list : [];
}

export function activeMetaReview(store) {
  const list = historyOf(store);
  if (store.metaReviewId) {
    const hit = list.find((r) => r.id === store.metaReviewId);
    if (hit) return hit;
  }
  return list[0] || null;
}

export function activeMetaCard(store) {
  const review = activeMetaReview(store);
  if (!review) return null;
  return review.shareCard || null;
}

export function activeShareTheme(store) {
  return store.shareThemeOverride || store.state?.config?.shareTheme || 'dark';
}

export function selectedTargetId(store) {
  const targets = stateMeta(store).targets || [];
  if (store.metaTargetId && targets.some((x) => x.id === store.metaTargetId)) return store.metaTargetId;
  return targets[0]?.id || '';
}

export function availableAuditors(store) {
  const providers = store.state?.modelProviders || [];
  return providers.filter((p) => p && (p.key?.present || p.keyRequired === false));
}

export function selectedAuditor(store) {
  const auditor = stateMeta(store).auditor || {};
  const providers = availableAuditors(store);
  let provider = store.metaAuditorProvider;
  if (provider === undefined) provider = auditor.provider || '';
  if (provider && !providers.some((p) => p.id === provider)) provider = '';
  if (!provider) return { provider: '', model: '' };
  const info = providers.find((p) => p.id === provider);
  const configured = info?.model || '';
  let model = store.metaAuditorModel;
  if (model === undefined) model = (store.state?.config?.metaAuditor?.provider === provider ? auditor.model : '') || configured;
  return { provider, model: model || configured || '' };
}

function errorTextKey(code, detail) {
  if (['daily_call_limit', 'daily_budget', 'daily_token_limit'].includes(code)) return 'metaErrBudget';
  if (['missing_api_key', 'no_provider', 'model_required', 'meta_need_model'].includes(code)) return 'metaErrNoModel';
  if (['unknown_provider', 'invalid_base_url', 'base_url_required', 'invalid_model', 'invalid_provider', 'invalid_request'].includes(code)) return 'metaErrInvalid';
  if (code === 'record_not_found' || code === 'not_auditable') return 'metaErrInvalid';
  if (code === 'invalid_response' || detail === 'invalid_response') return 'metaErrInvalid';
  return 'metaErrAuditor';
}

function renderProblems(review, i18n) {
  const { t, esc, formatDate } = i18n;
  const problems = Array.isArray(review.problems) ? review.problems : [];
  const head = `<div class="meta-problems-head"><span class="meta-label">${esc(t('metaProblemsTitle'))}</span>${problems.length ? `<span class="meta-count">${esc(String(problems.length))}</span>` : ''}</div>`;
  if (!problems.length) {
    return `<div class="meta-problems">${head}<p class="meta-noproblems">${esc(t('metaNoProblems'))}</p></div>`;
  }
  const items = problems.map((p) => {
    const sev = Math.min(5, Math.max(1, Number(p.severity) || 3));
    const typeKey = PROBLEM_TYPE_KEYS[p.type] || 'metaTypeMisjudgment';
    return `<article class="meta-problem" data-type="${esc(p.type || '')}">
      <div class="meta-problem-top">
        <span class="meta-type-chip">${esc(t(typeKey))}</span>
        <span class="meta-sev" aria-label="${esc(t('metaSeverity', { n: sev }))}">${'▮'.repeat(sev)}${'▯'.repeat(5 - sev)}</span>
      </div>
      <h4 class="meta-problem-title">${esc(p.title || '')}</h4>
      <blockquote class="meta-quote">「${esc(p.quote || '')}」</blockquote>
      <p class="meta-problem-detail">${esc(p.detail || '')}</p>
    </article>`;
  }).join('');
  return `<div class="meta-problems">${head}<div class="meta-problem-list">${items}</div></div>`;
}

function renderResult(review, i18n, LIVE) {
  const { t, esc, formatDate } = i18n;
  if (!review) {
    return `<div class="meta-empty">
      <span class="meta-empty-icon" aria-hidden="true">⚖️</span>
      <h4>${esc(t('metaEmptyTitle'))}</h4>
      <p>${esc(t('metaEmptyBody'))}</p>
    </div>`;
  }
  const verdict = VERDICT_LABEL_KEYS[review.verdict] ? review.verdict : 'upheld';
  const score = Math.min(100, Math.max(0, Math.round(Number(review.score) || 0)));
  const tone = metaTone(score);
  const auditor = review.auditor || {};
  const target = review.target || {};
  const auditorName = auditor.label || auditor.provider || 'AI';
  const independence = auditor.independence || (typeof auditor.independent === 'string' ? auditor.independent : auditor.independent === false ? 'none' : 'provider');
  const independent = independence !== 'none';
  const cost = Number(review.costUSD) || 0;
  const sec = Math.max(0, Math.round((Number(review.latencyMs) || 0) / 100) / 10);
  const when = review.ts ? formatDate(review.ts, { dateStyle: 'medium', timeStyle: 'short' }) : '';
  const shareCard = review.shareCard || null;
  const dropped = Number(review.droppedProblems) || 0;

  return `<article class="meta-result" data-verdict="${verdict}">
    <div class="meta-result-top">
      <span class="meta-stamp ${verdict}">${esc(t('metaVerdictDoc'))}</span>
      <span class="meta-when">${esc(when)}${review.tag ? ` · ${esc(review.tag)}` : ''}</span>
    </div>
    <div class="meta-score-row">
      <div class="meta-score-main ${tone.cls}">
        <b class="meta-score-num">${esc(String(score))}</b>
        <span class="meta-score-unit">/100</span>
      </div>
      <div class="meta-score-side">
        <span class="meta-score-label">${esc(t('metaScoreLabel'))}</span>
        <span class="meta-band ${tone.cls}">${esc(t(tone.key))}</span>
        <span class="meta-score-bar"><i class="${tone.cls}" style="width:${score}%"></i></span>
      </div>
    </div>
    <h4 class="meta-verdict-title">${esc(t(VERDICT_LABEL_KEYS[verdict]))} · ${esc(review.headline || '')}</h4>
    <div class="meta-roast-box">
      <span class="meta-who meta-who-auditor">🤖 ${esc(t('metaRoastWho'))} · ${esc(auditorName)}${auditor.model ? ` · ${esc(auditor.model)}` : ''}</span>
      <p class="meta-roast-text">${esc(review.roast || '')}</p>
    </div>
    <div class="meta-original-box">
      <span class="meta-who">🔥 ${esc(t('metaOriginalWho'))}${[target.tag, target.agentName || 'AI'].filter(Boolean).map((v) => ` · ${esc(v)}`).join('')}</span>
      <p class="meta-original-roast">「${esc(target.roast || '')}」</p>
      ${target.claim ? `<span class="meta-ai-said-label">${esc(t('metaTargetAiSaid'))}</span><p class="meta-ai-said">「${esc(target.claim)}」</p>` : ''}
    </div>
    ${renderProblems(review, i18n)}
    ${verdict !== 'upheld' && review.rewrite ? `<div class="meta-rewrite"><span class="meta-label">${esc(t('metaRewriteLabel'))}</span><p>${esc(review.rewrite)}</p></div>` : ''}
    ${dropped ? `<p class="meta-dropped">🧹 ${esc(t('metaDroppedNote', { n: dropped }))}</p>` : ''}
    <div class="meta-foot">
      <span class="meta-chip ${independent ? 'is-ok' : 'is-warn'}">${esc(independent ? t('metaIndependentYes') : t('metaIndependentNo'))}</span>
      <span class="meta-foot-line">${esc(t('metaAuditorLine', { provider: auditorName, model: auditor.model || '—' }))}</span>
      <span class="meta-foot-line">${esc(t('metaCostLine', { cost: cost.toFixed(cost < 0.01 ? 4 : 3), sec }))}</span>
    </div>
    ${shareCard ? `<div class="meta-share">
      <div class="meta-share-head">
        <span class="meta-label">${esc(t('metaShareTitle'))}</span>
        <span class="meta-share-tag">${esc(shareCard.tag || '')}</span>
      </div>
      <div class="meta-share-preview" data-meta-share-preview></div>
      <div class="meta-share-actions">
        <button class="btn small" id="meta-share-save" ${LIVE ? '' : 'disabled'}>${esc(t('shareSave'))}</button>
        <button class="btn small ghost" id="meta-share-copy-img" ${LIVE ? '' : 'disabled'}>${esc(t('shareCopyImg'))}</button>
        <button class="btn small ghost" id="meta-share-copy-text" ${LIVE ? '' : 'disabled'}>${esc(t('shareCopyText'))}</button>
      </div>
    </div>` : ''}
  </article>`;
}

function renderHistory(store, activeId, i18n) {
  const { t, esc, formatDate } = i18n;
  const list = historyOf(store);
  if (!list.length) return '';
  const items = list.map((r) => {
    const verdict = VERDICT_LABEL_KEYS[r.verdict] ? r.verdict : 'upheld';
    const auditor = r.auditor || {};
    const target = r.target || {};
    return `<li class="meta-history-item${r.id === activeId ? ' is-active' : ''}">
      <button type="button" class="meta-history-open" data-meta-open="${esc(r.id)}">
        <span class="meta-history-verdict ${verdict}">${esc(t(VERDICT_LABEL_KEYS[verdict]))}</span>
        <span class="meta-history-main">
          <span class="meta-history-headline">${esc(r.headline || '')}</span>
          <span class="meta-history-meta">${esc([r.tag, target.tag, target.agentName || 'AI', auditor.label || auditor.provider || 'AI', r.ts ? formatDate(r.ts, { dateStyle: 'medium', timeStyle: 'short' }) : ''].filter(Boolean).join(' · '))}</span>
        </span>
        <span class="meta-history-score">${esc(String(Number(r.score) || 0))}</span>
      </button>
      <button type="button" class="meta-history-del" data-meta-delete="${esc(r.id)}" title="${esc(t('metaHistoryDelete'))}" aria-label="${esc(t('metaHistoryDelete'))}">✕</button>
    </li>`;
  }).join('');
  return `<p class="meta-label">${esc(t('metaHistoryTitle'))}</p>
    ${list.length ? `<ul class="meta-history-list">${items}</ul>` : ''}`;
}

function renderHistoryEmpty(i18n) {
  const { t, esc } = i18n;
  return `<p class="meta-label">${esc(t('metaHistoryTitle'))}</p><p class="meta-history-empty">${esc(t('metaHistoryEmpty'))}</p>`;
}

export function renderMeta(ctx) {
  const { store, i18n, LIVE, $, toast } = ctx;
  const el = $('#meta-card');
  if (!el) return;
  const { t, esc, formatDate } = i18n;
  const meta = stateMeta(store);
  const targets = Array.isArray(meta.targets) ? meta.targets : [];
  const selectedId = selectedTargetId(store);
  const auditors = availableAuditors(store);
  const chosen = selectedAuditor(store);
  const history = historyOf(store);
  const active = activeMetaReview(store);
  const activeId = active?.id || '';
  const busy = Boolean(store.metaBusy);

  const targetOptions = targets.length
    ? targets.map((x) => {
        const label = [x.tag, `${x.agentName}${x.agentModel ? ` (${x.agentModel})` : ''}`, x.delivered ? '' : t('metaTargetUnsent'), x.ts ? formatDate(x.ts, { dateStyle: 'medium', timeStyle: 'short' }) : ''].filter(Boolean).join(' · ');
        return `<option value="${esc(x.id)}" ${x.id === selectedId ? 'selected' : ''}>${esc(label)}</option>`;
      }).join('')
    : `<option value="">${esc(t('metaTargetEmpty'))}</option>`;

  const providerOptions = `<option value="">${esc(t('metaAuditorAuto'))}</option>` + auditors
    .map((p) => `<option value="${esc(p.id)}" ${p.id === chosen.provider ? 'selected' : ''}>${esc(p.label || p.id)}</option>`)
    .join('');

  let modelOptions = '';
  if (chosen.provider) {
    const info = auditors.find((p) => p.id === chosen.provider);
    const configured = info?.model || '';
    if (store.metaModelsLoading && store.metaModelsFor === chosen.provider) {
      modelOptions = `<option value="">${esc(t('metaModelLoading'))}</option>`;
    } else {
      const listed = store.metaModelsFor === chosen.provider && Array.isArray(store.metaModels) ? store.metaModels : [];
      const models = [...new Set([configured, chosen.model, ...listed].filter(Boolean))];
      modelOptions = models.length
        ? models.map((m) => `<option value="${esc(m)}" ${m === (chosen.model || configured) ? 'selected' : ''}>${esc(m)}${m === configured ? ` · ${esc(t('metaModelDefault', { model: configured }))}` : ''}</option>`).join('')
        : `<option value="">${esc(configured || '—')}</option>`;
    }
  } else {
    modelOptions = `<option value="">${esc(t('metaAuditorAuto'))}</option>`;
  }

  const noModel = LIVE && auditors.length === 0;
  const errorBox = store.metaError
    ? `<div id="meta-error" class="meta-error" role="alert">${esc(t(store.metaError.key))}${store.metaError.detail ? ` <span class="meta-error-detail">· ${esc(store.metaError.detail)}</span>` : ''}</div>`
    : `<div id="meta-error" class="meta-error" role="alert" hidden></div>`;

  const busyText = store.metaBusyStep ? t(`metaBusy${store.metaBusyStep}`) : '';

  el.innerHTML = `<div class="meta-shell">
    <div class="meta-hero">
      <span class="wrapped-kicker">META-SUPERVISION</span>
      <h3 class="meta-title">${esc(t('metaTitle'))} <span class="meta-title-badge">AI³</span></h3>
      <p class="meta-sub">${esc(t('metaSub'))}</p>
      <p class="meta-privacy">🕵️ ${esc(t('metaPrivacyNote'))}</p>
    </div>
    <div class="meta-controls">
      <label class="meta-field meta-field-target">
        <span class="meta-field-label">${esc(t('metaTargetLabel'))}</span>
        <select id="meta-target" ${!LIVE || busy || !targets.length ? 'disabled' : ''}>${targetOptions}</select>
      </label>
      <div class="meta-field-row">
        <label class="meta-field">
          <span class="meta-field-label">${esc(t('metaAuditorLabel'))}</span>
          <select id="meta-provider" ${!LIVE || busy || !auditors.length ? 'disabled' : ''}>${providerOptions}</select>
        </label>
        <label class="meta-field">
          <span class="meta-field-label">${esc(t('metaModelLabel'))}</span>
          <select id="meta-model" ${!LIVE || busy || !chosen.provider ? 'disabled' : ''}>${modelOptions}</select>
        </label>
      </div>
      <button type="button" id="meta-run" class="btn btn-primary meta-run" ${!LIVE || busy || !selectedId || noModel ? 'disabled' : ''}>
        ${busy ? `<span class="meta-spinner" aria-hidden="true"></span>${esc(t('metaBusyBtn'))}` : esc(t('metaRunBtn'))}
      </button>
      ${busy ? `<p class="meta-busy-line">${esc(busyText)}</p>` : ''}
      ${noModel ? `<p class="meta-hint">${esc(t('metaNeedModel'))}</p>` : ''}
    </div>
    ${errorBox}
    <div id="meta-result">${renderResult(active, i18n, LIVE)}</div>
    <div id="meta-history" class="meta-history">${history.length ? renderHistory(store, activeId, i18n) : renderHistoryEmpty(i18n)}</div>
  </div>`;

  // Paint the share card canvas (theme-aware) after the DOM is in place.
  const preview = el.querySelector('[data-meta-share-preview]');
  const card = active?.shareCard || null;
  if (preview && card) {
    try {
      const canvas = renderMetaShareCardCanvas(card, activeShareTheme(store), {
        censor: store.censor,
        t: i18n.t,
        pick: i18n.pick,
        num: i18n.num,
        formatDate: i18n.formatDate,
      });
      preview.replaceChildren(canvas);
    } catch {
      preview.textContent = '';
    }
  }
}

async function loadMetaModels(ctx, provider) {
  const { store, api, i18n, toast } = ctx;
  if (!provider) {
    store.metaModels = [];
    store.metaModelsFor = '';
    return;
  }
  if (store.metaModelsFor === provider && Array.isArray(store.metaModels)) return;
  store.metaModelsLoading = true;
  store.metaModelsFor = provider;
  store.metaModels = [];
  renderMeta(ctx);
  try {
    const r = await api(`/api/meta/models?provider=${encodeURIComponent(provider)}`);
    if (store.metaModelsFor !== provider) return;
    if (r?.ok && Array.isArray(r.models)) {
      store.metaModels = r.models;
      if (!store.metaAuditorModel && r.configuredModel) store.metaAuditorModel = r.configuredModel;
    } else if (r?.code === 'missing_api_key') {
      toast(i18n.t('metaErrNoModel'), 'err');
    }
  } catch {
    // keep the configured model option; failure to list models never blocks auditing
  } finally {
    if (store.metaModelsFor === provider) store.metaModelsLoading = false;
    renderMeta(ctx);
  }
}

export async function runMetaAudit(ctx) {
  const { store, i18n, api, toast, LIVE } = ctx;
  if (!LIVE || !store.state || store.metaBusy) return;
  const targetId = selectedTargetId(store);
  if (!targetId) {
    toast(i18n.t('metaTargetEmpty'), 'err');
    return;
  }
  if (!availableAuditors(store).length) {
    toast(i18n.t('metaNeedModel'), 'err');
    return;
  }
  const chosen = selectedAuditor(store);
  store.metaBusy = true;
  store.metaBusyStep = 1;
  store.metaError = null;
  store.metaTargetId = targetId;
  renderMeta(ctx);
  const stepTimers = [];
  const bump = (n) => stepTimers.push(setTimeout(() => {
    if (!store.metaBusy) return;
    store.metaBusyStep = n;
    const line = document.querySelector('.meta-busy-line');
    if (line) line.textContent = i18n.t(`metaBusy${n}`);
  }, n === 2 ? 3500 : 9000));
  bump(2);
  bump(3);
  try {
    const body = { recordId: targetId };
    if (chosen.provider) {
      body.provider = chosen.provider;
      if (chosen.model) body.model = chosen.model;
    }
    const res = await api('/api/meta/review', body);
    if (res?.ok && res.review) {
      store.metaReviewId = res.review.id;
      store.metaLastShareCard = res.shareCard || null;
      toast(i18n.t('metaDone'), 'ok');
      await ctx.load?.();
    } else {
      const code = res?.code || 'auditor_error';
      store.metaError = { key: errorTextKey(code, res?.detail), detail: res?.detail || '' };
    }
  } catch (err) {
    const code = err?.code || 'auditor_error';
    store.metaError = { key: errorTextKey(code, ''), detail: code };
  } finally {
    for (const tm of stepTimers) clearTimeout(tm);
    store.metaBusy = false;
    store.metaBusyStep = 0;
    renderMeta(ctx);
  }
}

export async function deleteMetaHistoryItem(ctx, id) {
  const { store, i18n, api, toast, LIVE } = ctx;
  if (!LIVE || !id) return;
  try {
    await api('/api/meta/delete', { id });
    if (store.metaReviewId === id) store.metaReviewId = null;
    toast(i18n.t('metaHistoryDeleted'), 'ok');
    await ctx.load?.();
  } catch {}
}

/** Jump from a moments share card to the meta tab with that record preselected. */
export async function auditShareCard(ctx) {
  const { store, i18n, toast, navigateTo } = ctx;
  const targets = stateMeta(store).targets || [];
  // active share card is resolved by cards.js; app passes it via ctx.activeShareCard or store lookup
  const active = ctx.activeShareCard ? ctx.activeShareCard() : null;
  const card = active?.card || active || null;
  const recordId = card?.id || '';
  const target = targets.find((x) => x.id === recordId);
  if (!target) {
    toast(i18n.t('metaNeedMoment'), 'err');
    return;
  }
  store.metaTargetId = target.id;
  store.metaError = null;
  navigateTo('meta', '#meta-card');
  renderMeta(ctx);
}

export function metaCanvas(ctx) {
  const { store, i18n } = ctx;
  const card = activeMetaCard(store) || store.metaLastShareCard;
  if (!card) return null;
  return renderMetaShareCardCanvas(card, activeShareTheme(store), {
    censor: store.censor,
    t: i18n.t,
    pick: i18n.pick,
    num: i18n.num,
    formatDate: i18n.formatDate,
  });
}

export function saveMetaShareImage(ctx) {
  const canvas = metaCanvas(ctx);
  if (!canvas) return;
  const card = activeMetaCard(ctx.store) || ctx.store.metaLastShareCard;
  downloadCanvasPng(canvas, `fuckpilot-meta-verdict-${card?.tag || 'card'}.png`);
}

export async function copyMetaShareImage(ctx) {
  const { i18n, toast } = ctx;
  const canvas = metaCanvas(ctx);
  if (!canvas) return;
  const ok = await copyCanvasPng(canvas);
  toast(i18n.t(ok ? 'shareCopiedImg' : 'shareCopyImgFail'), ok ? 'ok' : 'err');
}

export async function copyMetaShareText(ctx) {
  const { store, i18n, toast } = ctx;
  const card = activeMetaCard(store) || store.metaLastShareCard;
  if (!card) return;
  const text = i18n.pick(card.shareText || {});
  const ok = await copyTextToClipboard(text);
  toast(i18n.t(ok ? 'shareCopiedText' : 'shareCopyTextFail'), ok ? 'ok' : 'err');
}

export function bindMeta(ctx) {
  const { store, LIVE, $, api, i18n } = ctx;
  const card = $('#meta-card');
  if (!card) return;

  card.addEventListener('change', (e) => {
    const tgt = e.target;
    if (!tgt) return;
    if (tgt.id === 'meta-target') {
      store.metaTargetId = tgt.value;
      store.metaError = null;
      renderMeta(ctx);
      return;
    }
    if (tgt.id === 'meta-provider') {
      const provider = tgt.value;
      store.metaAuditorProvider = provider;
      store.metaAuditorModel = '';
      store.metaModels = [];
      store.metaModelsFor = '';
      store.metaError = null;
      renderMeta(ctx);
      if (provider) loadMetaModels(ctx, provider);
      return;
    }
    if (tgt.id === 'meta-model') {
      store.metaAuditorModel = tgt.value;
      return;
    }
  });

  card.addEventListener('click', async (e) => {
    const t2 = e.target;
    if (!t2 || !(t2 instanceof Element)) return;
    const open = t2.closest('[data-meta-open]');
    if (open) {
      store.metaReviewId = open.dataset.metaOpen;
      renderMeta(ctx);
      return;
    }
    const del = t2.closest('[data-meta-delete]');
    if (del) {
      e.stopPropagation();
      del.disabled = true;
      await deleteMetaHistoryItem(ctx, del.dataset.metaDelete);
      return;
    }
    if (t2.closest('#meta-run')) {
      await runMetaAudit(ctx);
      return;
    }
    if (t2.closest('#meta-share-save')) {
      saveMetaShareImage(ctx);
      return;
    }
    if (t2.closest('#meta-share-copy-img')) {
      await copyMetaShareImage(ctx);
      return;
    }
    if (t2.closest('#meta-share-copy-text')) {
      await copyMetaShareText(ctx);
    }
  });

  // Preload models for the saved auditor choice once state arrives.
  const chosen = selectedAuditor(store);
  if (LIVE && chosen.provider && store.metaModelsFor !== chosen.provider && !store.metaModelsLoading) {
    loadMetaModels(ctx, chosen.provider);
  }
}