// Unified provider transport and cost-free connection/model discovery.
import { chatJSON as openAIChatJSON, DeepSeekError, parseJSONLoose, providerErrorCode } from './deepseek.mjs';
import { providerInfo, isProviderId } from './providers.mjs';
import { scrub } from './privacy.mjs';
import { priceUsage } from './pricing.mjs';
import { sha1 } from './util.mjs';

const MAX_MODELS = 2000;

function providerId(value) {
  const id = value || 'deepseek';
  if (!isProviderId(id)) throw new DeepSeekError(`Unknown model provider: ${id}`, { code: 'unknown_provider' });
  return id;
}

export function normalizeProviderBaseUrl(value, provider = 'deepseek') {
  const info = providerInfo(providerId(provider));
  const raw = String(value ?? info.baseUrl).trim();
  if (!raw) throw new DeepSeekError(`${info.label} requires a base URL`, { code: 'base_url_required', provider: info.id });
  let parsed;
  try { parsed = new URL(raw); } catch {
    throw new DeepSeekError(`${info.label} base URL is invalid`, { code: 'invalid_base_url', provider: info.id });
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new DeepSeekError('Provider URLs must be HTTP(S) without credentials, query strings, or fragments', {
      code: 'invalid_base_url', provider: info.id,
    });
  }
  const pathname = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${pathname === '/' ? '' : pathname}`;
}

function selectedOptions(options) {
  const id = providerId(options.provider);
  const info = providerInfo(id);
  const apiKey = String(options.apiKey || '').trim();
  if (!apiKey && info.keyRequired) {
    throw new DeepSeekError(`missing ${info.label} API key`, { code: 'missing_api_key', provider: id });
  }
  const model = String(options.model ?? info.defaultModel).trim();
  if (!model) throw new DeepSeekError(`Select a model for ${info.label}`, { code: 'model_required', provider: id });
  return {
    id,
    info,
    apiKey,
    model,
    baseUrl: normalizeProviderBaseUrl(options.baseUrl, id),
    system: options.system,
    user: options.user,
    temperature: options.temperature ?? 1.1,
    maxTokens: options.maxTokens ?? 900,
    timeoutMs: options.timeoutMs ?? 40000,
    fetchImpl: options.fetchImpl || globalThis.fetch,
    deferRateLimit: Boolean(options.deferRateLimit),
  };
}

function retryAfterMs(headers) {
  const after = headers?.get?.('retry-after');
  const delay = after && (/^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now());
  return Number.isFinite(delay) ? Math.max(0, delay) : 0;
}

async function fetchJSON(url, {
  method = 'GET', headers = {}, body, timeoutMs = 20000, fetchImpl = globalThis.fetch,
  provider, deferRateLimit = false,
}) {
  const res = await fetchImpl(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error',
  });
  const text = await res.text();
  if (!res.ok) {
    const afterMs = retryAfterMs(res.headers);
    const retryable = res.status >= 500 || (res.status === 429 && !deferRateLimit && !afterMs);
    throw new DeepSeekError(`${providerInfo(provider).label} HTTP ${res.status}`, {
      status: res.status, retryable, retryAfterMs: afterMs,
      code: providerErrorCode(res.status), provider,
    });
  }
  try { return JSON.parse(text); } catch {
    // a garbled answer is worth one more try; it is not the provider refusing
    throw new DeepSeekError(`${providerInfo(provider).label} returned invalid JSON`, {
      code: 'invalid_response', provider, retryable: true,
    });
  }
}

// Tokens a garbled answer used are paid for even when the retry succeeds: carry them into what is reported.
function sumUsage(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (typeof v === 'number') out[k] = (Number(out[k]) || 0) + v;
  return out;
}

async function withRetries(operation, { provider, retries = 1, canContinue, budget, onRequest }) {
  let lastErr;
  let httpAttempts = 0;
  let spent = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const reason = canContinue && !canContinue() ? 'turn_changed' : budget?.reserve();
    if (reason) {
      lastErr = new DeepSeekError(reason, { code: reason, provider });
      // an earlier attempt that was answered (garbled) was still paid for
      if (spent) lastErr.usage = spent;
      break;
    }
    onRequest?.();
    httpAttempts++;
    try {
      const result = await operation();
      if (result && typeof result === 'object') {
        result.httpAttempts = httpAttempts;
        if (spent) result.usage = sumUsage(spent, result.usage);
      }
      return result;
    } catch (err) {
      // a timeout is its own failure, not a generic network error: the log and the unreviewed record say which
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      lastErr = err instanceof DeepSeekError
        ? err
        : new DeepSeekError(`${providerInfo(provider).label} ${timedOut ? 'timed out' : 'request failed'}`, { retryable: true, code: timedOut ? 'timeout' : 'network_error', provider });
      if (lastErr.usage) { spent = sumUsage(spent, lastErr.usage); lastErr.usage = spent; }
      if (!lastErr.retryable || attempt >= retries) break;
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    }
  }
  if (lastErr && typeof lastErr === 'object') lastErr.httpAttempts = httpAttempts;
  throw lastErr;
}

const tokenCount = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;

function normalizedUsage(usage) {
  if (!usage) return null;
  const prompt = tokenCount(usage.prompt_tokens);
  const completion = tokenCount(usage.completion_tokens);
  return {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: Math.max(tokenCount(usage.total_tokens), prompt + completion),
    ...(usage.prompt_cache_hit_tokens != null ? { prompt_cache_hit_tokens: tokenCount(usage.prompt_cache_hit_tokens) } : {}),
    ...(usage.prompt_cache_miss_tokens != null ? { prompt_cache_miss_tokens: tokenCount(usage.prompt_cache_miss_tokens) } : {}),
  };
}

function parsedResult({ json, content, model, provider, usage, started }) {
  const data = parseJSONLoose(content);
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    const error = new DeepSeekError(`${providerInfo(provider).label} returned invalid content`, { code: 'invalid_response', provider, retryable: true });
    error.usage = usage;
    throw error;
  }
  return {
    data,
    raw: content,
    usage: normalizedUsage(usage),
    model: json.model || json.modelVersion || model,
    provider,
    latencyMs: Date.now() - started,
    costUSD: 0,
    costEstimated: false,
  };
}

async function anthropicChat(options) {
  const started = Date.now();
  const json = await fetchJSON(`${options.baseUrl}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': options.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: {
      model: options.model,
      system: options.system,
      messages: [{ role: 'user', content: options.user }],
      max_tokens: options.maxTokens,
      stream: false,
    },
    timeoutMs: options.timeoutMs,
    fetchImpl: options.fetchImpl,
    provider: options.id,
    deferRateLimit: options.deferRateLimit,
  });
  const content = (Array.isArray(json?.content) ? json.content : []).filter((part) => part?.type === 'text').map((part) => part.text || '').join('\n');
  return parsedResult({
    json, content, model: options.model, provider: options.id, started,
    usage: {
      prompt_tokens: tokenCount(json?.usage?.input_tokens) + tokenCount(json?.usage?.cache_read_input_tokens) + tokenCount(json?.usage?.cache_creation_input_tokens),
      completion_tokens: json?.usage?.output_tokens,
    },
  });
}

async function geminiChat(options) {
  const started = Date.now();
  const model = options.model.replace(/^models\//, '');
  const generationConfig = {
    temperature: options.temperature,
    maxOutputTokens: options.maxTokens,
    responseMimeType: 'application/json',
  };
  const json = await fetchJSON(`${options.baseUrl}/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': options.apiKey },
    body: {
      ...(options.system ? { systemInstruction: { parts: [{ text: options.system }] } } : {}),
      contents: [{ role: 'user', parts: [{ text: options.user }] }],
      generationConfig,
    },
    timeoutMs: options.timeoutMs,
    fetchImpl: options.fetchImpl,
    provider: options.id,
    deferRateLimit: options.deferRateLimit,
  });
  const parts = json?.candidates?.[0]?.content?.parts;
  const content = (Array.isArray(parts) ? parts : []).filter((part) => !part?.thought).map((part) => part?.text || '').join('\n');
  return parsedResult({
    json, content, model, provider: options.id, started,
    usage: {
      prompt_tokens: tokenCount(json?.usageMetadata?.promptTokenCount) + tokenCount(json?.usageMetadata?.toolUsePromptTokenCount),
      completion_tokens: tokenCount(json?.usageMetadata?.candidatesTokenCount) + tokenCount(json?.usageMetadata?.thoughtsTokenCount),
      total_tokens: json?.usageMetadata?.totalTokenCount,
    },
  });
}

async function chatSingle(options, selected) {
  const account = (result) => {
    const usage = normalizedUsage(result.usage);
    const pricing = priceUsage({
      provider: selected.id,
      model: result.model || selected.model,
      usage,
      profile: options.profile,
      reportedCostUSD: result.reportedCostUSD,
    });
    options.budget?.charge({ usage, ...pricing });
    return { usage, ...pricing };
  };
  let result;
  try {
    result = await withRetries(() => {
      if (selected.info.transport === 'anthropic') return anthropicChat(selected);
      if (selected.info.transport === 'gemini') return geminiChat(selected);
      return openAIChatJSON({ ...selected, provider: selected.id, retries: 0 });
    }, {
      ...options, provider: selected.id,
      onRequest: () => options.onRequest?.({ provider: selected.id, baseUrl: selected.baseUrl, model: selected.model }),
    });
  } catch (error) {
    if (error.usage || error.reportedCostUSD != null) Object.assign(error, account(error));
    throw error;
  }
  if (typeof result.model !== 'string' || (selected.apiKey && result.model.includes(selected.apiKey))) result.model = selected.model;
  return { ...result, baseUrl: selected.baseUrl, ...account(result) };
}

const providerCooldowns = new Map();
const healthKey = (options) => sha1(JSON.stringify([options.id, options.baseUrl, options.model, options.apiKey]));

function markProviderFailure(options, err) {
  if (!mayFailover(err)) return;
  const delay = err.retryAfterMs || (err.status === 429 ? 60000 : 15000);
  providerCooldowns.set(healthKey(options), Date.now() + delay);
}

function mayFailover(err) {
  // a garbled answer is retried on the same provider but never sent on: the provider is up, and the case file
  // goes to a second vendor only when the first one could not be reached
  return err.code === 'network_error' || err.code === 'timeout'
    || err.status === 408 || err.status === 429 || err.status >= 500;
}

function attemptMetadata(options, started, result) {
  return {
    provider: options.provider || options.id || 'deepseek',
    model: options.model || '',
    ok: Boolean(result?.ok),
    code: result?.code || '',
    status: result?.status || 0,
    latencyMs: Date.now() - started,
    httpAttempts: Math.max(0, Number(result?.httpAttempts) || 0),
    ...(result?.usage ? { usage: result.usage } : {}),
    ...(Number.isFinite(result?.costUSD) ? { costUSD: result.costUSD } : {}),
    ...(result?.pricingSource ? { pricingSource: result.pricingSource, costEstimated: result.costEstimated } : {}),
    ...(result?.skipped ? { skipped: true } : {}),
  };
}

export function configuredProviderChain(config, keyForProvider) {
  const active = config.provider || 'deepseek';
  const ids = [active, ...(Array.isArray(config.fallbackProviders) ? config.fallbackProviders : [])];
  return [...new Set(ids)].map((provider) => {
    const profile = config.providers?.[provider] || (provider === active ? {
      baseUrl: config.baseUrl ?? providerInfo(provider).baseUrl,
      model: config.model ?? providerInfo(provider).defaultModel,
      pricing: config.pricing || null,
    } : null);
    if (!profile) return null;
    return {
      provider,
      apiKey: keyForProvider(provider) || '',
      baseUrl: profile.baseUrl,
      model: profile.model,
      profile,
    };
  }).filter((candidate) => candidate?.model && candidate.baseUrl && (candidate.apiKey || !providerInfo(candidate.provider).keyRequired));
}

export function resetProviderHealth() {
  providerCooldowns.clear();
}

export async function chatJSON(options) {
  // Share the job, never the active provider's credentials, endpoint or tariff.
  const { provider, apiKey, baseUrl, model, profile, fallbackProviders, ...job } = options;
  const candidates = [options, ...(Array.isArray(fallbackProviders) ? fallbackProviders.slice(0, 3).map((route) => ({ ...job, ...route })) : [])];
  const hasFallback = candidates.length > 1;
  const attempts = [];
  let lastErr;
  for (const candidate of candidates) {
    const started = Date.now();
    let key = '';
    let normalizedCandidate = candidate;
    try {
      const selected = selectedOptions(candidate);
      normalizedCandidate = selected;
      key = healthKey(selected);
      if (hasFallback) {
        const until = providerCooldowns.get(key) || 0;
        if (until > Date.now()) {
          attempts.push(attemptMetadata(selected, started, { code: 'provider_cooldown', skipped: true }));
          continue;
        }
      }
    } catch (err) {
      lastErr = err;
      attempts.push(attemptMetadata(candidate, started, { code: err.code, status: err.status, httpAttempts: err.httpAttempts }));
      if (!mayFailover(err)) break;
      continue;
    }
    try {
      const result = await chatSingle(candidate, normalizedCandidate);
      providerCooldowns.delete(key);
      attempts.push(attemptMetadata(candidate, started, {
        ok: true,
        httpAttempts: result.httpAttempts,
        usage: result.usage,
        costUSD: result.costUSD,
        pricingSource: result.pricingSource,
        costEstimated: result.costEstimated,
      }));
      return { ...result, attempts, failoverCount: attempts.filter((attempt) => !attempt.ok && !attempt.skipped).length };
    } catch (err) {
      lastErr = err;
      if (hasFallback) markProviderFailure(normalizedCandidate, err);
      attempts.push(attemptMetadata(candidate, started, err));
      if (!mayFailover(err)) break;
    }
  }
  if (lastErr) {
    lastErr.attempts = attempts;
    throw lastErr;
  }
  const noProvider = new DeepSeekError('No model provider is available', { code: 'no_provider' });
  noProvider.attempts = attempts;
  throw noProvider;
}

function cleanModels(models, truncate = true) {
  const seen = new Set();
  const out = [];
  for (const model of models) {
    const id = String(model.id || '').replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 200);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push({ id, name: String(model.name || id).trim().slice(0, 240) });
    if (truncate && out.length >= MAX_MODELS) break;
  }
  return out;
}

async function modelList(options) {
  const common = {
    timeoutMs: options.timeoutMs,
    fetchImpl: options.fetchImpl,
    provider: options.id,
  };
  if (options.info.transport === 'openai') {
    const headers = {};
    if (options.apiKey) headers.Authorization = `Bearer ${options.apiKey}`;
    const json = await fetchJSON(`${options.baseUrl}/models`, { ...common, headers });
    const rows = Array.isArray(json.data) ? json.data : [];
    return { models: cleanModels(rows.map((row) => ({ id: row.id, name: row.id }))), truncated: rows.length > MAX_MODELS };
  }
  if (options.info.transport === 'anthropic') {
    const json = await fetchJSON(`${options.baseUrl}/v1/models?limit=100`, {
      ...common,
      headers: { 'x-api-key': options.apiKey, 'anthropic-version': '2023-06-01' },
    });
    const rows = Array.isArray(json.data) ? json.data : [];
    return {
      models: cleanModels(rows.map((row) => ({ id: row.id, name: row.display_name || row.id }))),
      truncated: Boolean(json.has_more) || rows.length > MAX_MODELS,
    };
  }
  if (options.info.transport === 'gemini') {
    const json = await fetchJSON(`${options.baseUrl}/v1beta/models`, {
      ...common,
      headers: { 'x-goog-api-key': options.apiKey },
    });
    const rows = (Array.isArray(json.models) ? json.models : []).filter((row) =>
      !Array.isArray(row.supportedGenerationMethods) || row.supportedGenerationMethods.includes('generateContent'));
    return {
      models: cleanModels(rows.map((row) => ({ id: String(row.name || '').replace(/^models\//, ''), name: row.displayName || row.name }))),
      truncated: Boolean(json.nextPageToken) || rows.length > MAX_MODELS,
    };
  }
  throw new DeepSeekError(`Unsupported transport: ${options.info.transport}`, { code: 'unsupported_transport', provider: options.id });
}

export async function listModels(options = {}) {
  const id = providerId(options.provider);
  const info = providerInfo(id);
  const apiKey = String(options.apiKey || '').trim();
  if (!apiKey && info.keyRequired) throw new DeepSeekError(`missing ${info.label} API key`, { code: 'missing_api_key', provider: id });
  const listed = await modelList({
    id, info, apiKey,
    baseUrl: normalizeProviderBaseUrl(options.baseUrl, id),
    timeoutMs: options.timeoutMs || 15000,
    fetchImpl: options.fetchImpl || globalThis.fetch,
  });
  if (apiKey) listed.models = listed.models.filter((model) => !model.id.includes(apiKey) && !model.name.includes(apiKey));
  return listed;
}

export async function probeProvider(options = {}) {
  const id = isProviderId(options.provider || 'deepseek') ? (options.provider || 'deepseek') : 'unknown';
  const started = Date.now();
  try {
    const rawModel = String(options.model ?? providerInfo(id).defaultModel).trim();
    const selectedModel = id === 'gemini' ? rawModel.replace(/^models\//, '') : rawModel;
    const listed = await listModels(options);
    const matched = selectedModel && listed.models.some((model) => model.id === selectedModel);
    const selectedModelAvailable = matched ? true : (listed.truncated && selectedModel ? null : false);
    const reason = !listed.models.length
      ? 'no_models'
      : !selectedModel
        ? 'model_required'
        : selectedModelAvailable === null
          ? 'selected_model_unverified'
          : !selectedModelAvailable
            ? 'selected_model_unavailable'
            : null;
    return {
      ok: true,
      ready: !reason,
      reason,
      provider: id,
      baseUrl: normalizeProviderBaseUrl(options.baseUrl, id),
      models: listed.models,
      modelCount: listed.models.length,
      truncated: listed.truncated,
      selectedModel,
      selectedModelAvailable,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    const code = err.code && err instanceof DeepSeekError ? err.code : err.name === 'TimeoutError' ? 'timeout' : 'network_error';
    const message = err instanceof DeepSeekError ? scrub(err.message) : code;
    return {
      ok: false,
      ready: false,
      provider: id,
      code,
      status: err.status || 0,
      error: message,
      latencyMs: Date.now() - started,
      checkedAt: new Date().toISOString(),
    };
  }
}

export function providerConfig(config, provider = config?.provider) {
  const id = providerId(provider);
  const profile = config?.providers?.[id] || {};
  return {
    provider: id,
    apiKey: undefined,
    baseUrl: profile.baseUrl || providerInfo(id).baseUrl,
    model: profile.model ?? providerInfo(id).defaultModel,
  };
}
