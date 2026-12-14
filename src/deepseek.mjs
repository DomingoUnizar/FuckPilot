import { providerInfo } from './providers.mjs';

// Minimal DeepSeek chat-completions client (OpenAI-compatible API). No SDK, no dependencies.

export class DeepSeekError extends Error {
  constructor(message, { status = 0, body = '', retryable = false, retryAfterMs = 0, code = '', provider = 'deepseek' } = {}) {
    super(message);
    this.name = 'DeepSeekError';
    this.status = status;
    this.body = body;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
    this.code = code;
    this.provider = provider;
  }
}

export function providerErrorCode(status) {
  if (status === 401 || status === 403) return 'invalid_key';
  if (status === 402) return 'no_balance';
  if (status === 429) return 'rate_limited';
  if (status === 400) return 'invalid_request';
  if (status === 404) return 'not_found';
  if (status >= 500) return 'server_unavailable';
  return 'request_failed';
}

// USD per 1M tokens for deepseek-flash (DeepSeek-V4.1-Flash), from api-docs.deepseek.com/quick_start/pricing.
// Peak: 01:00-04:00 and 06:00-10:00 UTC, Monday to Friday. Off-peak is half price.
const FLASH_PEAK = { hit: 0.006, miss: 0.3, out: 1.2 };

export function isPeak(date = new Date()) {
  const day = date.getUTCDay();
  if (day === 0 || day === 6) return false;
  const h = date.getUTCHours();
  return (h >= 1 && h < 4) || (h >= 6 && h < 10);
}

export function estimateCostUSD(usage, date = new Date()) {
  if (!usage) return 0;
  const f = isPeak(date) ? 1 : 0.5;
  const prompt = usage.prompt_tokens || 0;
  const hit = usage.prompt_cache_hit_tokens ?? 0;
  const miss = usage.prompt_cache_miss_tokens ?? Math.max(0, prompt - hit);
  const out = usage.completion_tokens || 0;
  return ((hit * FLASH_PEAK.hit + miss * FLASH_PEAK.miss + out * FLASH_PEAK.out) / 1e6) * f;
}

/** Parse JSON even if the model wrapped it in a code fence or added stray text. */
export function parseJSONLoose(text) {
  const s = String(text || '').trim();
  try {
    return JSON.parse(s);
  } catch {}
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    try { return JSON.parse(fence[1]); } catch {}
  }
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)); } catch {}
  }
  return null;
}

// Tokens a garbled answer used are paid for even when the retry succeeds: carry them into what is reported.
function sumUsage(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) if (typeof v === 'number') out[k] = (Number(out[k]) || 0) + v;
  return out;
}

export async function chatJSON({
  apiKey,
  provider = 'deepseek',
  baseUrl = 'https://api.deepseek.com',
  model = 'deepseek-flash',
  system,
  user,
  temperature = 1.1,
  maxTokens = 900,
  timeoutMs = 40000,
  retries = 1,
  canContinue,
  deferRateLimit = false,
  fetchImpl = globalThis.fetch,
}) {
  const info = providerInfo(provider);
  if (!apiKey && info.keyRequired) throw new DeepSeekError(`missing ${info.label} API key`, { code: 'missing_api_key', provider: info.id });
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const body = {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    response_format: { type: 'json_object' },
    temperature,
    max_tokens: maxTokens,
    stream: false,
  };
  if (info.id === 'deepseek') body.thinking = { type: 'disabled' };
  if (info.id === 'openrouter') body.usage = { include: true };
  let lastErr;
  let httpAttempts = 0;
  let spent = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0 && canContinue && !canContinue()) break;
    const started = Date.now();
    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      httpAttempts++;
      const res = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
      const text = await res.text();
      if (!res.ok) {
        const after = res.headers?.get?.('retry-after');
        const delay = after && (/^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now());
        const retryAfterMs = Number.isFinite(delay) ? Math.max(0, delay) : 0;
        const retryable = res.status >= 500 || (res.status === 429 && !deferRateLimit && !retryAfterMs);
        throw new DeepSeekError(`${info.label} HTTP ${res.status}`, {
          status: res.status, retryable, retryAfterMs,
          code: providerErrorCode(res.status), provider: info.id,
        });
      }
      let json;
      try { json = JSON.parse(text); } catch {
        throw new DeepSeekError(`${info.label} returned invalid JSON`, { code: 'invalid_response', provider: info.id, retryable: true });
      }
      const content = json?.choices?.[0]?.message?.content ?? '';
      const data = parseJSONLoose(content);
      if (!data || typeof data !== 'object' || Array.isArray(data)) {
        const error = new DeepSeekError(`${info.label} returned invalid content`, { code: 'invalid_response', provider: info.id, retryable: true });
        error.usage = json?.usage;
        error.reportedCostUSD = json?.usage?.cost ?? json?.cost;
        throw error;
      }
      return {
        data,
        raw: content,
        usage: sumUsage(spent, json.usage || null),
        model: json.model || model,
        provider: info.id,
        httpAttempts,
        latencyMs: Date.now() - started,
        costUSD: info.id === 'deepseek' ? estimateCostUSD(sumUsage(spent, json.usage || null)) : 0,
        reportedCostUSD: json.usage?.cost ?? json.cost,
      };
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      lastErr = err instanceof DeepSeekError ? err : new DeepSeekError(`${info.label} ${timedOut ? 'timed out' : 'request failed'}`, { retryable: true, code: timedOut ? 'timeout' : 'network_error', provider: info.id });
      if (lastErr.usage) { spent = sumUsage(spent, lastErr.usage); lastErr.usage = spent; }
      if (!lastErr.retryable || attempt >= retries) break;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
  if (lastErr) lastErr.httpAttempts = httpAttempts;
  throw lastErr;
}

/** Cheap call that proves the key works. Returns { ok, error }. */
export async function verifyKey({ apiKey, baseUrl, model, fetchImpl }) {
  try {
    const r = await chatJSON({
      apiKey,
      baseUrl,
      model,
      fetchImpl,
      system: 'Reply with a json object {"ok":true}.',
      user: 'ping (json)',
      temperature: 0,
      maxTokens: 20,
      timeoutMs: 20000,
      retries: 0,
    });
    return { ok: true, model: r.model, costUSD: r.costUSD };
  } catch (err) {
    const status = err.status || 0;
    const reason = status === 401 ? 'invalid_key' : status === 402 ? 'no_balance' : status === 429 ? 'rate_limited' : 'network';
    return { ok: false, status, reason, error: err.message };
  }
}
