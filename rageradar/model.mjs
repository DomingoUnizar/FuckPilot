// Chat-completion client for the analysis step.
// Default: GitHub Models (free tier, authenticated by the GITHUB_TOKEN that GitHub Actions already has,
// needs `permissions: models: read`). Alternative: any OpenAI-compatible endpoint through
// RAGERADAR_LLM_URL / RAGERADAR_LLM_KEY / RAGERADAR_LLM_MODEL (for example DeepSeek, which FuckPilot already uses).
import { MODELS } from './config.mjs';
import { request, HttpError } from './http.mjs';

const GH_BASE = 'https://models.github.ai';

export async function createModel({ env = process.env, fetchImpl = globalThis.fetch, log = () => {} } = {}) {
  if (env.RAGERADAR_LLM_URL && env.RAGERADAR_LLM_KEY && env.RAGERADAR_LLM_MODEL) {
    return client({ url: env.RAGERADAR_LLM_URL, key: env.RAGERADAR_LLM_KEY, model: env.RAGERADAR_LLM_MODEL, provider: 'custom', fetchImpl });
  }
  const token = env.RAGERADAR_MODELS_TOKEN || env.GITHUB_TOKEN || '';
  if (!token) { log('model: no token, running without a model'); return null; }
  let available = null;
  try {
    const catalog = await request(`${GH_BASE}/catalog/models`, { headers: { authorization: `Bearer ${token}` }, fetchImpl, retries: 1, gapMs: 0 });
    if (Array.isArray(catalog)) available = new Set(catalog.map((m) => m.id));
  } catch (error) {
    log(`model: catalog unavailable (${error.message}); trying the preferred model directly`);
  }
  const model = available ? MODELS.find((id) => available.has(id)) : MODELS[0];
  if (!model) { log('model: none of the preferred models is in the catalog'); return null; }
  return client({ url: `${GH_BASE}/inference/chat/completions`, key: token, model, provider: 'github-models', fetchImpl });
}

function client({ url, key, model, provider, fetchImpl }) {
  let calls = 0;
  let exhausted = false;
  return {
    model,
    provider,
    get calls() { return calls; },
    get exhausted() { return exhausted; },
    async chat(messages, { maxTokens = 3500 } = {}) {
      if (exhausted) throw new Error('model budget exhausted for this run');
      calls++;
      try {
        const data = await request(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: maxTokens, response_format: { type: 'json_object' } }),
          fetchImpl,
          retries: 2,
          gapMs: 4500, // GitHub Models low tier: 15 requests per minute
          timeoutMs: 90000,
        });
        return data?.choices?.[0]?.message?.content || '';
      } catch (error) {
        // 429 after retries means the daily quota is gone: stop calling, keep the rest of the run going.
        if (error instanceof HttpError && (error.status === 429 || error.status === 403)) exhausted = true;
        throw error;
      }
    },
  };
}
