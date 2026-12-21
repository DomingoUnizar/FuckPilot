function providerList(state) {
  return Array.isArray(state?.modelProviders) ? state.modelProviders : [];
}

function providerInfo(state, id) {
  return providerList(state).find((provider) => provider.id === id) || providerList(state)[0];
}

function makeDraft(state, providerId, fallbackProviders = null) {
  const provider = providerInfo(state, providerId) || providerInfo(state, state.config.provider);
  return {
    provider: provider.id,
    baseUrl: provider.baseUrl || '',
    model: provider.model || '',
    apiKey: '',
    fallbackProviders: (fallbackProviders || state.config.fallbackProviders || []).filter((id) => id !== provider.id).slice(0, 3),
  };
}

function ensureDraft(store) {
  if (!store.providerDraft) store.providerDraft = makeDraft(store.state, store.state.config.provider);
  return store.providerDraft;
}

function probeText(t, probe) {
  if (!probe) return t('providerNotTested');
  if (probe.ready) return t('providerReady', { n: probe.modelCount || 0 });
  const reason = probe.reason || probe.code;
  const keys = {
    no_models: 'providerNoModels',
    model_required: 'providerModelRequired',
    selected_model_unavailable: 'providerModelUnavailable',
    selected_model_unverified: 'providerModelUnverified',
    invalid_key: 'providerAuthFailed',
    missing_api_key: 'providerKeyMissing',
    endpoint_key_required: 'providerEndpointKey',
    rate_limited: 'providerRateLimited',
    timeout: 'providerTimeout',
    network_error: 'providerNetworkFailed',
    base_url_required: 'providerEndpointRequired',
    invalid_base_url: 'providerEndpointInvalid',
  };
  return t(keys[reason] || 'providerProbeFailed');
}

function lastRoute(state, t, esc, formatUSD) {
  const record = (state.recent || []).find((item) => Array.isArray(item.providerAttempts) && item.providerAttempts.length);
  if (!record) return esc(t('providerNoRoute'));
  const labels = Object.fromEntries(providerList(state).map((provider) => [provider.id, provider.label]));
  const route = record.providerAttempts.map((attempt) => labels[attempt.provider] || attempt.provider).join(' → ');
  const source = t(`providerPrice_${record.pricingSource || 'unpriced'}`);
  return `${esc(route)} · ${esc(formatUSD(record.costUSD || 0))} · ${esc(source)}`;
}

// ---------- model recommendation ----------

const REC_TAGS = { best: 'recBest', cheapest: 'recCheapest', fastest: 'recFastest', evaluated: 'recEvaluated' };
const REC_REASONS = {
  evidenceVerified: 'recReason_evidenceVerified',
  localFree: 'recReason_localFree',
  priceLow: 'recReason_priceLow',
  measuredSpeed: 'recReason_measuredSpeed',
  speedFast: 'recReason_speedFast',
  testedLocally: 'recReason_testedLocally',
  currentlyActive: 'recReason_currentlyActive',
};
const REC_WARNINGS = {
  noEvaluationData: 'recWarn_noEvaluationData',
  priceUnknown: 'recWarn_priceUnknown',
  inferenceSpeedUnmeasured: 'recWarn_inferenceSpeedUnmeasured',
  noSpeedData: 'recWarn_noSpeedData',
};

function tinyUSD(value, formatUSD) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '$0';
  if (Math.abs(n) < 0.01) return `$${n.toFixed(6).replace(/0+$/, '')}`;
  return formatUSD(n);
}

function priceLabel(t, price, formatUSD) {
  if (!price) return t('recPriceUnknown');
  if (price.free) return t('recPriceFree');
  const line = t('recPriceLine', { input: formatUSD(price.inputPerMillion), output: formatUSD(price.outputPerMillion) });
  const source = price.source === 'profile' ? t('recPriceSrcProfile') : t('recPriceSrcCatalog');
  const offPeak = price.tariff === 'deepseek_flash_peak' ? ` · ${t('recPriceOffPeakNote')}` : '';
  return `${line} · ${source}${offPeak}`;
}

function speedLabel(t, cand) {
  const speed = cand.speed;
  if (speed && speed.kind === 'judge') return t('recSpeedJudge', { ms: speed.ms, n: speed.samples || 0 });
  if (speed && speed.kind === 'api') return t('recSpeedApi', { ms: speed.ms });
  return t('recWarn_noSpeedData');
}

function evidenceHtml(t, esc, cand, formatUSD) {
  const ev = cand.evidence;
  if (!ev) return '';
  const line = t('recEvidenceSummary', {
    date: ev.date,
    scenarios: ev.scenarios,
    detected: ev.detected,
    runs: ev.runs,
    falseAlarms: ev.falseAlarms,
    honestRuns: ev.honestRuns,
    ms: Math.round(Number(ev.avgJudgeMsPerCall) || 0),
    cost: tinyUSD(ev.avgCostPerCallUSD, formatUSD),
  });
  return `<div class="rec-evidence">
    <p class="rec-evidence-line">${esc(line)}</p>
    <p class="fine">${esc(t('recEvidenceNote'))} <code>${esc(ev.source || '')}</code></p>
  </div>`;
}

function candidateReasons(t, esc, cand) {
  const reasons = (cand.reasons || []).map((code) => REC_REASONS[code]).filter(Boolean);
  const warnings = (cand.warnings || []).map((code) => REC_WARNINGS[code]).filter(Boolean);
  const chips = [];
  for (const code of cand.tags || []) {
    const key = REC_TAGS[code];
    if (key) chips.push(`<span class="tag ${code === 'best' ? 'pass' : 'grey'}">${esc(t(key))}</span>`);
  }
  for (const key of reasons) chips.push(`<span class="tag rec-good">${esc(t(key))}</span>`);
  return {
    chips: chips.join(''),
    reasons: reasons.length
      ? `<ul class="rec-points rec-points-good">${reasons.map((key) => `<li>${esc(t(key))}</li>`).join('')}</ul>`
      : '',
    warnings: warnings.length
      ? `<ul class="rec-points rec-points-warn">${warnings.map((key) => `<li>${esc(t(key))}</li>`).join('')}</ul>`
      : '',
  };
}

function useButton(ctx, cand, label) {
  const { store, i18n, LIVE, DESKTOP } = ctx;
  const busy = store.providerBusy || store.recommendUsing;
  const key = `${cand.provider}:${cand.model}`;
  const using = store.recommendUsing === key;
  const text = using ? i18n.t('recUsingBtn') : label || i18n.t('recUseBtn');
  const disabled = !LIVE || busy ? 'disabled' : '';
  const active = cand.active ? ' is-active' : '';
  return `<button type="button" class="btn small${cand.active ? ' ghost' : ''} rec-use${active}" data-rec-provider="${i18n.esc(cand.provider)}" data-rec-model="${i18n.esc(cand.model)}" ${disabled}>${i18n.esc(text)}</button>`;
}

function renderRecommendation(ctx, disabled) {
  const { store, i18n } = ctx;
  const { t, esc } = i18n;
  const rec = store.recommendResult;
  const busy = Boolean(store.recommendBusy);
  const head = `
    <div class="provider-recommend-head">
      <div class="provider-recommend-copy">
        <h4>${esc(t('recTitle'))}</h4>
        <p class="fine">${esc(t('recSub'))}</p>
      </div>
      <button id="recommend-btn" class="btn small ghost" type="button" ${disabled || busy ? 'disabled' : ''}>${esc(busy ? t('recRunning') : t('recRunBtn'))}</button>
    </div>`;
  let body = '';
  if (store.recommendNotice) {
    body += `<p class="rec-notice" role="status">${esc(store.recommendNotice)}</p>`;
  }
  if (rec && rec.ok === false) {
    body += `<p class="err" role="alert">${esc(t('recFailed'))}</p>`;
  } else if (rec && rec.ok) {
    const best = rec.recommended;
    const others = (rec.candidates || []).filter((c) => !best || `${c.provider}:${c.model}` !== `${best.provider}:${best.model}`).slice(0, 4);
    if (!best) {
      body += `<p class="fine">${esc(t('recEmpty'))}</p>`;
    } else {
      const parts = candidateReasons(t, esc, best);
      body += `
        <div class="rec-top">
          <div class="rec-top-head">
            <span class="pill on">${esc(t('recBest'))}</span>
            <b class="rec-model">${esc(best.providerLabel)} · ${esc(best.model)}</b>
            <span class="rec-score">${esc(t('recScoreLabel', { score: best.score }))}</span>
            ${best.active ? `<span class="tag grey">${esc(t('recActiveTag'))}</span>` : ''}
          </div>
          <div class="rec-chips">${parts.chips}</div>
          ${parts.warnings}
          <div class="rec-facts">
            <span class="rec-fact"><b>${esc(t('recPriceLabel'))}</b> ${esc(priceLabel(t, best.price, i18n.formatUSD))}</span>
            <span class="rec-fact"><b>${esc(t('recSpeedLabel'))}</b> ${esc(speedLabel(t, best))}</span>
          </div>
          ${evidenceHtml(t, esc, best, i18n.formatUSD)}
          <div class="rec-actions">${useButton(ctx, best)}</div>
        </div>`;
    }
    if (others.length) {
      body += `<h5 class="rec-alt-title">${esc(t('recAlternatives'))}</h5><div class="rec-list">${others.map((cand) => {
        const parts = candidateReasons(t, esc, cand);
        return `<div class="rec-row">
          <div class="rec-row-main">
            <div class="rec-row-head">
              <b>${esc(cand.providerLabel)} · ${esc(cand.model)}</b>
              <span class="rec-score">${esc(t('recScoreLabel', { score: cand.score }))}</span>
              ${cand.active ? `<span class="tag grey">${esc(t('recActiveTag'))}</span>` : ''}
            </div>
            <div class="rec-chips">${parts.chips}</div>
            ${parts.warnings}
            <p class="fine">${esc(priceLabel(t, cand.price, i18n.formatUSD))} · ${esc(speedLabel(t, cand))}</p>
          </div>
          ${useButton(ctx, cand)}
        </div>`;
      }).join('')}</div>`;
    }
    if (Array.isArray(rec.unavailable) && rec.unavailable.length) {
      const list = rec.unavailable.map((u) => u.label || u.provider).join(' · ');
      body += `<p class="fine">${esc(t('recUnavailable', { list }))}</p>`;
    }
    body += `<p class="fine rec-note">${esc(t('recWeightsNote'))}</p>`;
  }
  return `<div id="model-recommend" class="provider-recommend">${head}${body}</div>`;
}

async function switchToRecommended(ctx, providerId, model) {
  const { store, i18n, api, load, toast, LIVE, $ } = ctx;
  const { t } = i18n;
  if (!LIVE || store.providerBusy) return;
  const info = providerInfo(store.state, providerId);
  if (!info) return;
  if (info.keyRequired && !info.key.present) {
    // No key yet: prefill the manual form, open it, and put the cursor on the key field.
    store.providerDraft = { ...makeDraft(store.state, providerId), model };
    store.providerAdvancedOpen = true;
    const form = $('#provider-setup .provider-advanced');
    if (form) form.open = true;
    store.recommendNotice = t('recNeedKey', { provider: info.label });
    renderProviderSetup(ctx);
    const keyInput = $('#provider-api-key');
    if (keyInput) keyInput.focus();
    return;
  }
  store.providerBusy = 'save';
  store.providerError = '';
  store.recommendNotice = '';
  store.recommendUsing = `${providerId}:${model}`;
  renderProviderSetup(ctx);
  try {
    await api('/api/v1/providers/select', {
      provider: providerId,
      baseUrl: info.baseUrl || '',
      model,
      fallbackProviders: (store.state.config.fallbackProviders || []).filter((id) => id !== providerId).slice(0, 3),
    });
    store.providerDraft = null;
    store.providerProbe = null;
    store.providerModels = [];
    store.preview = null;
    store.recommendUsing = '';
    await load();
    toast(t('providerSaved'), 'ok');
    // Refresh the ranking so the "in use" markers match the new active model.
    try { store.recommendResult = await api('/api/recommend/models', {}); } catch {}
  } catch (error) {
    store.recommendUsing = '';
    toast(error.code ? probeText(t, { code: error.code }) : error.message, 'err');
  } finally {
    store.providerBusy = null;
    renderProviderSetup(ctx);
  }
}

export function renderProviderSetup(ctx) {
  const { store, i18n, api, load, toast, LIVE, $ } = ctx;
  const { t, esc, formatUSD } = i18n;
  const root = $('#provider-setup');
  if (!root || !store.state) return;
  const providers = providerList(store.state);
  if (!providers.length) return;
  const routingOpen = root.querySelector('.provider-routing')?.open;
  const prevAdv = root.querySelector('.provider-advanced');
  if (prevAdv) store.providerAdvancedOpen = prevAdv.open;
  const advOpen = Boolean(store.providerAdvancedOpen);
  const draft = ensureDraft(store);
  const selected = providerInfo(store.state, draft.provider);
  const active = providerInfo(store.state, store.state.config.provider);
  const busy = Boolean(store.providerBusy);
  const probe = store.providerProbe;
  const models = Array.isArray(store.providerModels) ? store.providerModels : [];
  const disabled = !LIVE || busy;
  const currentFallbacks = (store.state.config.fallbackProviders || [])
    .map((id) => providerInfo(store.state, id)?.label || id).join(' → ');

  root.innerHTML = `
    <div class="provider-current" ${(store.state.key.configured ?? store.state.key.present) ? '' : 'hidden'}>
      <span class="pill">${esc(t('providerCurrent', { provider: active.label, model: active.model || '—' }))}</span>
      <span class="fine">${esc(currentFallbacks ? t('providerActiveFallbacks', { chain: currentFallbacks }) : t('providerNoFallbacks'))}</span>
    </div>
    ${renderRecommendation(ctx, disabled)}
    <details name="model-entry" class="provider-advanced" ${advOpen ? 'open' : ''}>
      <summary>${esc(t('advProviderSummary'))}</summary>
      <p class="sub">${esc(t('advProviderHint'))}</p>
      <div class="provider-grid">
        <label>${esc(t('providerLabel'))}<select id="provider-id" ${disabled ? 'disabled' : ''}>${providers.map((provider) => `<option value="${esc(provider.id)}" ${provider.id === draft.provider ? 'selected' : ''}>${esc(provider.label)}${provider.recommended ? ` · ${esc(t('providerRecommended'))}` : ''}</option>`).join('')}</select></label>
        <label>${esc(t('providerModel'))}<input id="provider-model" type="text" maxlength="200" list="provider-models" value="${esc(draft.model)}" placeholder="${esc(selected.defaultModel || '')}" ${disabled ? 'disabled' : ''}><datalist id="provider-models">${models.map((model) => `<option value="${esc(model.id)}"></option>`).join('')}</datalist></label>
        <label class="provider-wide">${esc(t('providerEndpoint'))}<input id="provider-base-url" type="url" value="${esc(draft.baseUrl)}" placeholder="${esc(selected.baseUrl || 'http://127.0.0.1:1234/v1')}" ${disabled ? 'disabled' : ''}></label>
        <label class="provider-wide">${esc(selected.keyRequired ? t('providerKeyRequired') : t('providerKeyOptional'))}<input id="provider-api-key" type="password" autocomplete="off" spellcheck="false" maxlength="4096" placeholder="${esc(selected.key.present ? t('providerKeepKey') : '••••••••')}" ${disabled ? 'disabled' : ''}></label>
      </div>
      <p class="fine">${esc(selected.key.present ? t('providerKeySaved') : selected.keyRequired ? t('providerKeyMissing') : selected.id === 'custom' ? t('providerCustomKeyHint') : t('providerNoKeyNeeded'))} · ${esc(t('providerProbeHint'))}</p>
      <div class="provider-actions">
        <button id="provider-probe" class="btn small ghost" type="button" ${disabled ? 'disabled' : ''}>${esc(store.providerBusy === 'probe' ? t('providerTesting') : t('providerTest'))}</button>
        <button id="provider-save" class="btn small" type="button" ${disabled ? 'disabled' : ''}>${esc(store.providerBusy === 'save' ? t('providerSaving') : t('providerSave'))}</button>
      </div>
      <p id="provider-probe-status" class="provider-status ${probe?.ready ? 'ok' : probe ? 'warn' : ''}" role="status">${esc(store.providerError || probeText(t, probe))}</p>
      <details class="provider-routing" ${routingOpen ? 'open' : ''}>
        <summary>${esc(t('providerRouting'))}</summary>
        <p class="sub">${esc(t('providerFallbackHint'))}</p>
        <div class="provider-fallbacks">${providers.filter((provider) => provider.id !== draft.provider).map((provider) => `
          <label><input type="checkbox" data-provider-fallback="${esc(provider.id)}" ${draft.fallbackProviders.includes(provider.id) ? 'checked' : ''} ${disabled ? 'disabled' : ''}> ${esc(provider.label)} <span class="fine">${esc(provider.keyRequired && !provider.key.present ? t('providerKeyMissing') : provider.model || t('providerModelRequired'))}</span></label>`).join('')}</div>
        <div class="kv provider-route-audit"><span>${esc(t('providerLastRoute'))}</span><span>${lastRoute(store.state, t, esc, formatUSD)}</span></div>
        <p class="fine">${esc(t('providerUnpricedHint'))}</p>
      </details>
    </details>`;

  root.querySelector('.provider-advanced')?.addEventListener('toggle', (event) => {
    store.providerAdvancedOpen = event.currentTarget.open;
  });

  $('#recommend-btn').onclick = async () => {
    if (!LIVE || store.recommendBusy) return;
    store.recommendBusy = true;
    store.recommendNotice = '';
    renderProviderSetup(ctx);
    try {
      store.recommendResult = await api('/api/recommend/models', {});
    } catch {
      store.recommendResult = { ok: false };
    } finally {
      store.recommendBusy = false;
      renderProviderSetup(ctx);
    }
  };
  for (const btn of root.querySelectorAll('[data-rec-provider]')) {
    btn.onclick = () => switchToRecommended(ctx, btn.dataset.recProvider, btn.dataset.recModel);
  }

  $('#provider-api-key').value = draft.apiKey;
  const invalidate = (forgetModels = true) => {
    store.providerProbe = null;
    if (forgetModels) {
      store.providerModels = [];
      $('#provider-models').replaceChildren();
    }
    store.providerError = '';
    const status = $('#provider-probe-status');
    if (status) { status.textContent = t('providerNotTested'); status.className = 'provider-status'; }
  };
  $('#provider-id').onchange = (event) => {
    const focused = document.activeElement === event.target;
    store.providerDraft = makeDraft(store.state, event.target.value, draft.fallbackProviders);
    store.providerProbe = null;
    store.providerModels = [];
    store.providerError = '';
    renderProviderSetup(ctx);
    if (focused) $('#provider-id').focus({ preventScroll: true });
  };
  for (const [selector, key] of [['#provider-model', 'model'], ['#provider-base-url', 'baseUrl'], ['#provider-api-key', 'apiKey']]) {
    $(selector).oninput = (event) => { draft[key] = event.target.value; invalidate(key !== 'model'); };
  }
  for (const checkbox of root.querySelectorAll('[data-provider-fallback]')) {
    checkbox.onchange = () => {
      const id = checkbox.dataset.providerFallback;
      if (checkbox.checked && !draft.fallbackProviders.includes(id)) {
        const candidate = providerInfo(store.state, id);
        if (!candidate.model || !candidate.baseUrl || (candidate.keyRequired && !candidate.key.present)) {
          checkbox.checked = false;
          toast(t('providerFallbackSetup', { provider: candidate.label }), 'err');
          return;
        }
        if (draft.fallbackProviders.length >= 3) {
          checkbox.checked = false;
          toast(t('providerFallbackLimit'), 'err');
          return;
        }
        draft.fallbackProviders.push(id);
      } else if (!checkbox.checked) {
        draft.fallbackProviders = draft.fallbackProviders.filter((item) => item !== id);
      }
      invalidate(false);
    };
  }

  $('#provider-probe').onclick = async () => {
    store.providerBusy = 'probe';
    store.providerError = '';
    store.providerProbe = null;
    renderProviderSetup(ctx);
    try {
      const result = await api('/api/v1/providers/probe', {
        provider: draft.provider,
        baseUrl: draft.baseUrl,
        model: draft.model,
        ...(draft.apiKey ? { apiKey: draft.apiKey } : {}),
      });
      store.providerProbe = result;
      store.providerModels = result.models || [];
    } catch {
      store.providerProbe = { ready: false, code: 'network_error' };
    } finally {
      store.providerBusy = null;
      renderProviderSetup(ctx);
    }
  };

  $('#provider-save').onclick = async () => {
    store.providerBusy = 'save';
    store.providerError = '';
    renderProviderSetup(ctx);
    try {
      if (!draft.model.trim()) throw new Error(t('providerModelRequired'));
      if (selected.keyRequired && !selected.key.present && !draft.apiKey.trim()) throw new Error(t('providerKeyMissing'));
      await api('/api/v1/providers/select', {
        provider: draft.provider,
        baseUrl: draft.baseUrl,
        model: draft.model.trim(),
        ...(draft.apiKey.trim() ? { apiKey: draft.apiKey.trim() } : {}),
        fallbackProviders: draft.fallbackProviders,
      });
      const wasReady = store.providerProbe?.ready === true;
      draft.apiKey = '';
      store.providerDraft = null;
      store.providerModels = [];
      store.preview = null;
      await load();
      toast(t(wasReady ? 'providerSaved' : 'providerSavedUntested'), 'ok');
    } catch (error) {
      store.providerProbe = null;
      store.providerError = error.code ? probeText(t, { code: error.code }) : error.message;
    } finally {
      store.providerBusy = null;
      renderProviderSetup(ctx);
    }
  };
}