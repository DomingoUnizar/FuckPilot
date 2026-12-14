// Chat-completion client for the analysis step. Providers, in order of preference:
//   1. custom: any OpenAI-compatible endpoint via RAGERADAR_LLM_URL / RAGERADAR_LLM_KEY / RAGERADAR_LLM_MODEL
//   2. workers-ai: in GitHub Actions, the website's /api/rage/analyze endpoint (Cloudflare Workers AI, free tier),
//      authenticated with the workflow's own OIDC token (needs `permissions: id-token: write`, no stored secret)
//   3. github-models: GitHub Models with GITHUB_TOKEN, used only if its catalog answers properly
import { BRAND, MODELS, WORKERS_AI } from './config.mjs';
import { request, HttpError } from './http.mjs';

const GH_BASE = 'https://models.github.ai';
export const OIDC_AUDIENCE = 'fuckpilot-rageradar';
export const WORKERS_AI_MODEL = WORKERS_AI.standard;

export async function createModel({ env = process.env, fetchImpl = globalThis.fetch, log = () => {} } = {}) {
  if (env.RAGERADAR_LLM_URL && env.RAGERADAR_LLM_KEY && env.RAGERADAR_LLM_MODEL) {
    return client({ url: env.RAGERADAR_LLM_URL, key: env.RAGERADAR_LLM_KEY, model: env.RAGERADAR_LLM_MODEL, provider: 'custom', fetchImpl, gapMs: 1000 });
  }
  if (env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
    const site = env.RAGERADAR_SITE || BRAND.site;
    // OIDC tokens are short-lived: fetch a fresh one for every call.
    const key = async () => {
      const sep = env.ACTIONS_ID_TOKEN_REQUEST_URL.includes('?') ? '&' : '?';
      const data = await request(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}${sep}audience=${OIDC_AUDIENCE}`, { headers: { authorization: `bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` }, fetchImpl, gapMs: 0 });
      return data.value;
    };
    return client({ url: `${site}/api/rage/analyze`, key, model: WORKERS_AI_MODEL, premium: WORKERS_AI.premium, provider: 'workers-ai', fetchImpl, gapMs: 800 });
  }
  const token = env.RAGERADAR_MODELS_TOKEN || env.GITHUB_TOKEN || '';
  if (!token) { log('model: no provider configured, running without a model'); return null; }
  try {
    const catalog = await request(`${GH_BASE}/catalog/models`, { headers: { authorization: `Bearer ${token}` }, fetchImpl, retries: 1, gapMs: 0 });
    const available = new Set((Array.isArray(catalog) ? catalog : []).map((m) => m.id));
    const model = MODELS.find((id) => available.has(id));
    if (!model) { log('model: GitHub Models has none of the preferred models'); return null; }
    return client({ url: `${GH_BASE}/inference/chat/completions`, key: token, model, provider: 'github-models', fetchImpl, gapMs: 4500 });
  } catch (error) {
    log(`model: GitHub Models unavailable (${error.message.slice(0, 80)})`);
    return null;
  }
}

function client({ url, key, model, premium = null, provider, fetchImpl, gapMs }) {
  let calls = 0;
  let exhausted = false;
  const used = new Set();
  return {
    model,
    premium,
    provider,
    get calls() { return calls; },
    get exhausted() { return exhausted; },
    get used() { return [...used]; },
    async chat(messages, { maxTokens = 3500, tier = 'standard' } = {}) {
      if (exhausted) throw new Error('model budget exhausted for this run');
      calls++;
      try {
        const auth = typeof key === 'function' ? await key() : key;
        const data = await request(url, {
          method: 'POST',
          headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
          body: JSON.stringify({ model: tier === 'premium' && premium ? premium : model, messages, temperature: 0.2, max_tokens: maxTokens, response_format: { type: 'json_object' } }),
          fetchImpl,
          retries: 2,
          gapMs,
          timeoutMs: 120000,
        });
        if (data?.model) used.add(data.model);
        return data?.choices?.[0]?.message?.content || '';
      } catch (error) {
        // Quota gone (429) or not allowed (401/403): stop calling, keep the rest of the run going.
        if (error instanceof HttpError && [401, 403, 429].includes(error.status)) exhausted = true;
        throw error;
      }
    },
  };
}
