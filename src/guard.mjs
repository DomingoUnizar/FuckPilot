// Safety valves: no duplicate sends, no endless shouting matches, no runaway API bills.
import { todayBucket } from './store.mjs';
import { localDate, sha1 } from './util.mjs';
import { nextAnger } from './anger.mjs';

export function judgeQuotaKey(config, apiKey) {
  return sha1(JSON.stringify([config.baseUrl, config.model, apiKey]));
}

export function activeJudgeQuota(state, quotaKey, now = Date.now()) {
  const pause = state.judgeQuota;
  return pause?.key === quotaKey && pause.until > now ? { kind: 'quota', operation: 'FuckPilot · model judge' } : null;
}

export function pauseJudgeQuota(state, key, delayMs) {
  const until = Date.now() + (delayMs || 60000);
  state.judgeQuota = { key, until: state.judgeQuota?.key === key ? Math.max(until, state.judgeQuota.until) : until };
}

/**
 * Decide whether we may call the judge for this turn. Pure function over state; mutates nothing.
 * @returns {{ ok: true, chain: number } | { ok: false, reason: string }}
 */
export function checkGuards({ state, sessionKey, dedupeKey, config, continuation, forced = false, now = Date.now() }) {
  const session = state.sessions[sessionKey] || {};
  if (dedupeKey && state.dedupe.includes(dedupeKey)) return { ok: false, reason: 'duplicate' };

  // How many roasts this user turn has already received. A continuation only counts as part of our
  // chase if our own last action in this session was a roast; other tools' Stop hooks do not count.
  const chain = continuation && session.lastAction === 'roast' ? session.chain || 0 : 0;
  if (!forced && chain > config.maxChase) return { ok: false, reason: 'chase_limit' };

  if (!forced && !continuation && session.lastRoastAt && now - session.lastRoastAt < config.sessionCooldownSec * 1000) {
    return { ok: false, reason: 'cooldown' };
  }

  const hourAgo = now - 3600e3;
  const recent = (session.roastTimes || []).filter((t) => t > hourAgo);
  if (recent.length >= config.maxRoastsPerSessionHour) return { ok: false, reason: 'session_hour_limit' };

  const bucket = state.daily[localDate(now)] || { calls: 0, costUSD: 0, inputTokens: 0, outputTokens: 0 };
  if (bucket.calls >= config.dailyCallLimit) return { ok: false, reason: 'daily_call_limit' };
  if (bucket.costUSD >= config.dailyBudgetUSD) return { ok: false, reason: 'daily_budget' };
  const usedTokens = (bucket.inputTokens || 0) + (bucket.outputTokens || 0);
  if (config.dailyTokenLimit > 0 && usedTokens >= config.dailyTokenLimit) return { ok: false, reason: 'daily_token_limit' };

  return { ok: true, chain };
}

/** Reserve one API call before the request so parallel hooks cannot overshoot the daily cap. */
export function reserveCall(state, { sessionKey, dedupeKey, now = Date.now() }) {
  const bucket = todayBucket(state, now);
  bucket.calls++;
  if (dedupeKey) state.dedupe.push(dedupeKey);
  const s = (state.sessions[sessionKey] ||= {});
  s.lastJudgedAt = now;
}

export function reconcileFailedCall(state, { httpAttempts, now = Date.now() }) {
  if (!Number.isFinite(httpAttempts)) return;
  const bucket = todayBucket(state, now);
  bucket.calls = Math.max(0, bucket.calls + Math.max(0, Math.floor(httpAttempts)) - 1);
}

export function settleCall(state, { sessionKey, verdict, chain, severity = 3, repeat = false, forced = false, patience = 'normal', stubbornCount = 0, usage, costUSD, extraCalls = 0, now = Date.now() }) {
  const bucket = todayBucket(state, now);
  // a tone rewrite is a second API call and counts against the daily call cap
  bucket.calls += Math.max(0, extraCalls | 0);
  bucket.inputTokens += usage?.prompt_tokens || 0;
  bucket.outputTokens += usage?.completion_tokens || 0;
  bucket.costUSD = Math.round((bucket.costUSD + (costUSD || 0)) * 1e6) / 1e6;
  const s = (state.sessions[sessionKey] ||= {});
  const elapsedMs = s.angerUpdatedAt ? Math.max(0, now - s.angerUpdatedAt) : 0;
  if (verdict === 'blocked') return s.anger || 0; // the in-flight call was billed, its verdict was discarded
  s.anger = nextAnger({
    current: s.anger || 0,
    elapsedMs,
    verdict,
    severity,
    chase: chain,
    repeat,
    forced,
    patience,
    stubbornCount,
  });
  s.angerUpdatedAt = now;
  if (verdict === 'roast') {
    bucket.roasts++;
    s.lastAction = 'roast';
    s.chain = chain + 1;
    s.lastRoastAt = now;
    s.roastTimes = [...(s.roastTimes || []).filter((t) => t > now - 3600e3), now];
  } else {
    bucket.passes++;
    s.lastAction = 'pass';
    s.chain = 0;
  }
  return s.anger;
}
