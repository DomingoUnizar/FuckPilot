// Cancel undelivered roasts when the user pauses FuckPilot. A pause is often the user saying
// "you got that wrong", so roasts already waiting must not reach the agent once they resume.
import { readRecords, updateState, updateRecord } from './store.mjs';
import { transition } from './delivery.mjs';

// Caller holds the state lock. A reliable delivery already claimed by its
// host must remain available for the eventual ACK instead of being called cancelled.
export function cancelWaitingLocked(state, key, ids = []) {
  const queue = state.queue?.[key];
  if (!queue) return 0;
  const claimed = [];
  for (const item of queue) {
    if (!item.recordId) continue;
    if (item.requiresAck) {
      const row = readRecords().find((r) => r.id === item.recordId);
      if (['sending', 'sent', 'unconfirmed'].includes(row?.deliveryStatus)) {
        claimed.push(item);
        continue;
      }
    }
    if (transition(state, item.recordId, 'failed', { key, via: 'cancelled', code: 'queue_cancelled' })) ids.push(item.recordId);
  }
  if (claimed.length) state.queue[key] = claimed;
  else delete state.queue[key];
  return queue.length - claimed.length;
}

/**
 * Drop every queued roast whose session key matches, and mark its record as cancelled.
 * @param {(sessionKey: string) => boolean} match
 * @returns {number} how many queued roasts were cancelled
 */
export function cancelQueued(match, reason = 'paused') {
  const ids = [];
  let count = 0;
  try {
    updateState((state) => {
      for (const key of Object.keys(state.queue || {})) {
        if (!match(key)) continue;
        count += cancelWaitingLocked(state, key, ids);
      }
    });
  } catch {
    return 0;
  }
  const at = Date.now();
  for (const id of ids) {
    try { updateRecord(id, { cancelledReason: reason, cancelledAt: at }); } catch {}
  }
  return count;
}

/** Which switches just went from on to off between two loaded configs. */
export function pausesBetween(before, after) {
  const out = [];
  if (before?.enabled !== false && after?.enabled === false) out.push({ scope: 'global' });
  for (const [id, on] of Object.entries(after?.adapters || {})) {
    if (on === false && before?.adapters?.[id] !== false) out.push({ scope: 'agent', adapterId: id });
  }
  return out;
}

/** Cancel the queued roasts a set of new pauses covers. */
export function cancelForPauses(pauses, reason = 'paused') {
  if (!pauses.length) return 0;
  if (pauses.some((p) => p.scope === 'global')) return cancelQueued(() => true, reason);
  const agents = new Set(pauses.map((p) => p.adapterId));
  return cancelQueued((key) => agents.has(key.split(':')[0]), reason);
}
