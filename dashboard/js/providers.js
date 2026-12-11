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

export function renderProviderSetup(ctx) {
  const { store, i18n, api, load, toast, LIVE, $ } = ctx;
  const { t, esc, formatUSD } = i18n;
  const root = $('#provider-setup');
  if (!root || !store.state) return;
  const providers = providerList(store.state);
  if (!providers.length) return;
  const routingOpen = root.querySelector('.provider-routing')?.open;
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
    <div class="provider-current">
      <span class="pill">${esc(t('providerCurrent', { provider: active.label, model: active.model || '—' }))}</span>
      <span class="fine">${esc(currentFallbacks ? t('providerActiveFallbacks', { chain: currentFallbacks }) : t('providerNoFallbacks'))}</span>
    </div>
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
    </details>`;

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
