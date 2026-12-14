// Polite HTTP for the collector: one request at a time per host with a minimum gap, timeouts,
// retries with backoff on 429/5xx (honouring Retry-After) and a request counter for the run log.
import { BRAND, LIMITS } from './config.mjs';

const lastHit = new Map();
// Tests switch the delays off; production always waits.
export const politeness = { enabled: true };
export const stats = { requests: 0, retries: 0, failures: 0, byHost: {} };

const sleep = (ms) => (politeness.enabled ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve());

async function politeWait(host, gap) {
  if (!politeness.enabled) return;
  const last = lastHit.get(host) || 0;
  const wait = last + gap - Date.now();
  lastHit.set(host, Math.max(Date.now(), last + gap));
  if (wait > 0) await sleep(wait);
}

export class HttpError extends Error {
  constructor(status, url, body = '') {
    super(`HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
    this.body = String(body).slice(0, 300);
  }
}

/**
 * fetch with politeness and retries. Returns parsed JSON (default) or text.
 * `fetchImpl` lets tests inject a fake network.
 */
export async function request(url, {
  method = 'GET', headers = {}, body, as = 'json', retries = 3, timeoutMs = 20000,
  gapMs = LIMITS.hostIntervalMs, fetchImpl = globalThis.fetch, okStatuses = [],
} = {}) {
  const host = new URL(url).host;
  for (let attempt = 0; ; attempt++) {
    await politeWait(host, gapMs);
    stats.requests++;
    stats.byHost[host] = (stats.byHost[host] || 0) + 1;
    let res;
    try {
      res = await fetchImpl(url, {
        method,
        headers: { 'user-agent': BRAND.userAgent, accept: as === 'json' ? 'application/json' : '*/*', ...headers },
        body,
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'follow',
      });
    } catch (error) {
      if (attempt < retries) { stats.retries++; await sleep(800 * 2 ** attempt); continue; }
      stats.failures++;
      throw error;
    }
    if (res.ok || okStatuses.includes(res.status)) {
      if (as === 'response') return res;
      if (!res.ok) return null;
      return as === 'json' ? res.json() : res.text();
    }
    // x-no-retry: the server says waiting will not help (e.g. the AI quota for the day is used up)
    const retryable = (res.status === 429 || res.status >= 500) && !res.headers.get('x-no-retry');
    if (retryable && attempt < retries) {
      stats.retries++;
      const after = Number(res.headers.get('retry-after'));
      await sleep(Number.isFinite(after) && after > 0 ? Math.min(after, 60) * 1000 : 1000 * 2 ** attempt);
      continue;
    }
    stats.failures++;
    throw new HttpError(res.status, url, await res.text().catch(() => ''));
  }
}
