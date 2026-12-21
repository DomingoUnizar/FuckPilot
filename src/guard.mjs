// Safety valves: no duplicate sends, no endless shouting matches, no runaway API bills.
import { todayBucket, updateState } from './store.mjs';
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
export function checkGuards({ state, sessionKey, dedupeKey, config, continuation, forced = false, local = false, now = Date.now() }) {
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

  // the daily cap is about paid calls; the local rules make none
  const reason = local ? null : budgetLimit(state.daily[localDate(now)], config);
  return reason ? { ok: false, reason } : { ok: true, chain };
}

export function budgetLimit(bucket, config) {
  if (!bucket) return null;
  if (bucket.calls >= config.dailyCallLimit) return 'daily_call_limit';
  if (bucket.costUSD >= config.dailyBudgetUSD) return 'daily_budget';
  const usedTokens = (bucket.inputTokens || 0) + (bucket.outputTokens || 0);
  return config.dailyTokenLimit > 0 && usedTokens >= config.dailyTokenLimit ? 'daily_token_limit' : null;
}

// The engine already reserved the first request with its dedupe lock. Every other
// HTTP attempt (including previews, retries and rewrites) competes for the same cap.
export function modelBudget(config, { reserved = false } = {}) {
  let started = Date.now();
  return {
    reserve() {
      if (reserved) {
        reserved = false;
        return null;
      }
      started = Date.now();
      return updateState((state) => {
        const bucket = todayBucket(state, started);
        const limit = budgetLimit(bucket, config);
        if (!limit) bucket.calls++;
        return limit;
      });
    },
    charge({ usage, costUSD }) {
      updateState((state) => {
        const bucket = todayBucket(state, started);
        bucket.inputTokens = (bucket.inputTokens || 0) + (usage?.prompt_tokens || 0);
        bucket.outputTokens = (bucket.outputTokens || 0) + (usage?.completion_tokens || 0);
        bucket.costUSD = Math.round(((bucket.costUSD || 0) + (costUSD || 0)) * 1e9) / 1e9;
      });
    },
    refundUnused(state) {
      if (reserved) {
        const bucket = todayBucket(state, started);
        bucket.calls = Math.max(0, bucket.calls - 1);
        reserved = false;
      }
    },
  };
}

/** Reserve one API call before the request so parallel hooks cannot overshoot the daily cap. */
export function reserveCall(state, { sessionKey, dedupeKey, local = false, now = Date.now() }) {
  const bucket = todayBucket(state, now);
  if (!local) bucket.calls++;
  if (dedupeKey) state.dedupe.push(dedupeKey);
  const s = (state.sessions[sessionKey] ||= {});
  s.lastJudgedAt = now;
}

export function settleCall(state, { sessionKey, verdict, chain, severity = 3, repeat = false, forced = false, patience = 'normal', stubbornCount = 0, now = Date.now() }) {
  const bucket = todayBucket(state, now);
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
    bucket.generated = (bucket.generated || 0) + 1;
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
