// Model router for the analysis step. Providers are tried in order, each with its own daily budget
// (UTC day, persisted in state.json on the data branch):
//   1. free:       an OpenAI-compatible free channel from GitHub Actions secrets
//                  RAGERADAR_FREE_URL / RAGERADAR_FREE_KEY / RAGERADAR_FREE_MODEL.
//                  At most 100 successful requests and 300 attempts a day.
//   2. workers-ai: the website's /api/rage/analyze endpoint (Cloudflare Workers AI, free plan), authenticated
//                  with the workflow's own OIDC token. 70 calls a day, of which 6 on the stronger model.
//   (custom:       RAGERADAR_LLM_URL / _KEY / _MODEL replaces both, for local runs.)
// When every provider is out of budget the router reports `exhausted` and the run keeps posts in its backlog.
// Nothing here can spend money: a provider that answers with a billing/quota/auth error is switched off,
// and there is no paid fallback. (GitHub Models was retired on 2026-07-30.)
import { BRAND, WORKERS_AI, LIMITS } from './config.mjs';
import { request, HttpError } from './http.mjs';

export const OIDC_AUDIENCE = 'fuckpilot-rageradar';

/** A fresh GitHub Actions OIDC token for this workflow (short-lived; fetch one per call). */
export async function actionsOidcToken(env, fetchImpl = globalThis.fetch) {
  if (!env.ACTIONS_ID_TOKEN_REQUEST_URL || !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) throw new Error('GitHub Actions OIDC is not available in this environment');
  const sep = env.ACTIONS_ID_TOKEN_REQUEST_URL.includes('?') ? '&' : '?';
  const data = await request(`${env.ACTIONS_ID_TOKEN_REQUEST_URL}${sep}audience=${OIDC_AUDIENCE}`, { headers: { authorization: `bearer ${env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}` }, fetchImpl, gapMs: 0 });
  if (!data?.value) throw new Error('GitHub Actions OIDC returned no token');
  return data.value;
}
const BILLING_RE = /insufficient|balance|quota|billing|payment|credit|limit reached|neurons|余额|额度|欠费|充值/i;

function freeProvider(env, fetchImpl) {
  return {
    name: 'free',
    limits: { ok: LIMITS.freeOkPerDay, attempts: LIMITS.freeAttemptsPerDay },
    models: { standard: env.RAGERADAR_FREE_MODEL, premium: env.RAGERADAR_FREE_MODEL },
    timeoutMs: 180000, // measured 2026-12-14: 30–80 s per batch of 8
    gapMs: 2000,
    url: `${env.RAGERADAR_FREE_URL.replace(/\/+$/, '')}/chat/completions`,
    key: async () => env.RAGERADAR_FREE_KEY,
    fetchImpl,
  };
}

function workersProvider(env, fetchImpl) {
  const site = env.RAGERADAR_SITE || BRAND.site;
  return {
    name: 'workers-ai',
    limits: { ok: LIMITS.modelCallsPerDay, attempts: LIMITS.modelCallsPerDay * 2, premium: LIMITS.premiumCallsPerDay },
    models: { standard: WORKERS_AI.standard, premium: WORKERS_AI.premium },
    timeoutMs: 120000,
    gapMs: 800,
    url: `${site}/api/rage/analyze`,
    // OIDC tokens are short-lived: fetch a fresh one for every call.
    key: async () => actionsOidcToken(env, fetchImpl),
    fetchImpl,
  };
}

function customProvider(env, fetchImpl) {
  return {
    name: 'custom',
    limits: { ok: 1e6, attempts: 1e6 },
    models: { standard: env.RAGERADAR_LLM_MODEL, premium: env.RAGERADAR_LLM_MODEL },
    timeoutMs: 180000,
    gapMs: 0,
    url: env.RAGERADAR_LLM_URL,
    key: async () => env.RAGERADAR_LLM_KEY,
    fetchImpl,
  };
}

/** Providers available in this environment, in order of preference. */
export function providersFor(env, fetchImpl = globalThis.fetch) {
  if (env.RAGERADAR_LLM_URL && env.RAGERADAR_LLM_KEY && env.RAGERADAR_LLM_MODEL) return [customProvider(env, fetchImpl)];
  const list = [];
  if (env.RAGERADAR_FREE_URL && env.RAGERADAR_FREE_KEY && env.RAGERADAR_FREE_MODEL) list.push(freeProvider(env, fetchImpl));
  if (env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) list.push(workersProvider(env, fetchImpl));
  return list;
}

const isFatal = (error) => error instanceof HttpError
  && ([401, 402, 403].includes(error.status) || (error.status >= 400 && error.status < 500 && BILLING_RE.test(error.body)) || error.body === 'x-no-retry');

/**
 * Router over the providers. `budget` is today's state.budget; it gets `providers: { name: { ok, attempts, premium } }`.
 * The caller resets it when the UTC day changes and saves it with the state.
 */
export function createRouter({ providers, budget, log = () => {} }) {
  if (!providers.length) return null;
  budget.providers = budget.providers || {};
  const off = new Set();
  const used = new Set();
  const stats = {};
  let last = null; // { provider, usage, finish } of the latest successful call
  const counter = (p) => (budget.providers[p.name] = budget.providers[p.name] || { ok: 0, attempts: 0, premium: 0 });
  const room = (p) => {
    const c = counter(p);
    return !off.has(p.name) && c.ok < p.limits.ok && c.attempts < p.limits.attempts;
  };

  async function attempt(p, tier, messages, maxTokens) {
    const c = counter(p);
    const premium = tier === 'premium' && (p.limits.premium === undefined || c.premium < p.limits.premium);
    const model = premium ? p.models.premium : p.models.standard;
    const s = (stats[p.name] = stats[p.name] || { ok: 0, failed: 0 });
    c.attempts++;
    let data;
    try {
      data = await request(p.url, {
        method: 'POST',
        headers: { authorization: `Bearer ${await p.key()}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages, temperature: 0.2, max_tokens: maxTokens, response_format: { type: 'json_object' } }),
        fetchImpl: p.fetchImpl,
        retries: 0, // every try counts against the attempt budget, so retrying happens in chat(), not in request()
        gapMs: p.gapMs,
        timeoutMs: p.timeoutMs,
      });
    } catch (error) { s.failed++; throw error; }
    const content = data?.choices?.[0]?.message?.content || '';
    if (!content.trim()) { s.failed++; throw new Error(`${p.name}: empty answer`); }
    c.ok++;
    s.ok++;
    last = { provider: p.name, usage: data?.usage || null, finish: data?.choices?.[0]?.finish_reason || null };
    if (premium && p.limits.premium !== undefined) c.premium++;
    used.add(`${p.name}:${data?.model || model}`);
    return content;
  }

  return {
    get exhausted() { return providers.every((p) => !room(p)); },
    get provider() { return providers.find((p) => room(p))?.name || 'none'; },
    get model() { return providers.find((p) => room(p))?.models.standard || null; },
    get used() { return [...used]; },
    get last() { return last; },
    summary() { return { order: providers.map((p) => p.name), used: [...used], stats, budget: budget.providers, exhausted: this.exhausted }; },
    async chat(messages, { maxTokens = 4000, tier = 'standard', only = null } = {}) {
      let lastError = null;
      for (const p of providers) {
        if (only && p.name !== only) continue;
        for (let tryNo = 0; tryNo < 2 && room(p); tryNo++) {
          try {
            return await attempt(p, tier, messages, maxTokens);
          } catch (error) {
            lastError = error;
            const detail = error instanceof HttpError ? `${error.status} ${error.body}` : String(error.message);
            if (isFatal(error)) {
              off.add(p.name);
              log(`model: ${p.name} switched off for this run (${detail.slice(0, 120)})`);
              break;
            }
            log(`model: ${p.name} try failed (${detail.slice(0, 120)})`);
          }
        }
      }
      throw lastError || new Error('all model providers are out of budget for today');
    },
  };
}
