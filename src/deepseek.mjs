// Minimal DeepSeek chat-completions client (OpenAI-compatible API). No SDK, no dependencies.

export class DeepSeekError extends Error {
  constructor(message, { status = 0, body = '', retryable = false, retryAfterMs = 0 } = {}) {
    super(message);
    this.name = 'DeepSeekError';
    this.status = status;
    this.body = body;
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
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

export async function chatJSON({
  apiKey,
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
  if (!apiKey) throw new DeepSeekError('missing DeepSeek API key');
  const url = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const body = {
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    response_format: { type: 'json_object' },
    thinking: { type: 'disabled' },
    temperature,
    max_tokens: maxTokens,
    stream: false,
  };
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0 && canContinue && !canContinue()) break;
    const started = Date.now();
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      const text = await res.text();
      if (!res.ok) {
        const after = res.headers?.get?.('retry-after');
        const delay = after && (/^\d+$/.test(after) ? Number(after) * 1000 : Date.parse(after) - Date.now());
        const retryAfterMs = Number.isFinite(delay) ? Math.max(0, delay) : 0;
        const retryable = res.status >= 500 || (res.status === 429 && !deferRateLimit && !retryAfterMs);
        throw new DeepSeekError(`DeepSeek HTTP ${res.status}: ${text.slice(0, 300)}`, { status: res.status, body: text, retryable, retryAfterMs });
      }
      const json = JSON.parse(text);
      const content = json.choices?.[0]?.message?.content ?? '';
      const data = parseJSONLoose(content);
      if (!data) throw new DeepSeekError(`DeepSeek returned non-JSON content: ${content.slice(0, 200)}`, { retryable: true });
      return {
        data,
        raw: content,
        usage: json.usage || null,
        model: json.model || model,
        latencyMs: Date.now() - started,
        costUSD: estimateCostUSD(json.usage),
      };
    } catch (err) {
      lastErr = err instanceof DeepSeekError ? err : new DeepSeekError(err.message || String(err), { retryable: true });
      if (!lastErr.retryable || attempt >= retries) break;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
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
