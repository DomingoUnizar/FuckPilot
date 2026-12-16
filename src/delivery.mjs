// Delivery receipts are independent of judge verdicts. All transitions, including
// retries and queue claims, share the cross-process store lock.
import fs from 'node:fs';
import { readRecords, readState, updateRecordLocked, updateState, isConfirmed, todayBucket } from './store.mjs';
import { transcriptReceiptCount } from './transcripts.mjs';
import { FEEDBACK_MAX_AGE_MS } from './adapter-protocol.mjs';
import { optedOut } from './privacy.mjs';
import { sha1 } from './util.mjs';

export const RECEIPT_TIMEOUT_MS = 120000;
const FAILURE_WINDOW_MS = 10 * 60000;
const COOLDOWN_MS = 60000;
const transitions = {
  generated: ['queued', 'sending', 'failed'],
  queued: ['sending', 'failed'],
  sending: ['sent', 'failed', 'unconfirmed'],
  sent: ['confirmed', 'failed', 'unconfirmed'],
  unconfirmed: ['confirmed'],
  failed: ['queued', 'sending'],
};

export const recordKey = r => r.adapter + ':' + (r.sessionId || 'default');
export const circuitOpen = (s, now = Date.now()) => (s?.deliveryCircuit?.until || 0) > now;

// Only failures the host or channel reported count toward the breaker. An outcome
// that is merely unknown (no receipt yet) is not a failure, and chase accounting
// belongs to the supervisor: a failed delivery never resets it.
const NOT_FAILURES = new Set(['queue_cancelled', 'queue_full']);
export function noteFailure(session, code, now = Date.now()) {
  if (NOT_FAILURES.has(code)) return;
  const prev = session.deliveryCircuit;
  const count = prev && now - prev.at < FAILURE_WINDOW_MS ? prev.count + 1 : 1;
  session.deliveryCircuit = { count, at: now, code, until: count >= 3 ? now + COOLDOWN_MS : 0 };
}

// An order the agent never received does not stand; a retry puts it back.
function standDirective(session, id, stands, now) {
  const d = session.supervision?.directives?.find(item => item.id === id);
  if (!d) return;
  if (!stands && !d.retracted) d.retracted = { at: now, reason: 'undelivered' };
  if (stands && d.retracted?.reason === 'undelivered') delete d.retracted;
}

export function deliveryStatus(r) {
  if (isConfirmed(r)) return 'confirmed';
  if (r.deliveryStatus && Object.hasOwn(transitions, r.deliveryStatus)) return r.deliveryStatus;
  if (r.deliveryError) return 'failed';
  return 'unconfirmed';
}

// Diagnostic fields are generated here. Command output, paths, prompts, arbitrary
// host error strings and session IDs are never accepted as diagnostics.
const codes = new Set([
  'host_rejected', 'queue_expired', 'queue_cancelled', 'queue_full', 'session_changed',
  'draft_present', 'composer_missing', 'insert_failed', 'page_busy', 'extension_error',
  'hook_output', 'hook_timeout', 'receipt_timeout', 'delivery_interrupted', 'invalid_target',
  'agentapi_missing', 'sidecar_required', 'agentapi_rejected', 'agentapi_timeout',
  'agentapi_exit', 'agentapi_invalid_response', 'agentapi_spawn', 'judge_error', 'hook_error',
]);
export function diagnostic(code, exitCode) {
  return { code: codes.has(code) ? code : 'host_rejected',
    ...(Number.isInteger(exitCode) ? { exitCode } : {}) };
}

export function transition(state, id, status, opts = {}) {
  const r = readRecords().find(item => item.id === id);
  if (!r || r.verdict !== 'roast' || r.source === 'preview' || !transitions[r.deliveryStatus]?.includes(status)) return false;
  const key = recordKey(r);
  if (opts.key && opts.key !== key) return false;
  if ((r.vetoedAt || r.retractedAt) && ['queued', 'sending'].includes(status)) return false;
  if (status !== 'sending' && opts.attempt && opts.attempt !== r.attempt) return false;
  const session = state.sessions[key] ||= {};
  const now = Date.now();
  const patch = {
    deliveryStatus: status, deliveryUpdatedAt: now, delivered: status === 'confirmed',
    deliveredVia: opts.via || r.deliveredVia, deliveredAt: status === 'confirmed' ? now : undefined,
    deliveryError: undefined, diagnostic: undefined,
  };
  if (status === 'queued') {
    patch.attempt = undefined;
    patch.receipt = undefined;
    patch.sentAt = undefined;
    patch.queuedAt = now;
  }
  if (status === 'sending') {
    if (r.deliveryStatus === 'failed' && (!opts.retry || !canRetry(r))) return false;
    patch.sentAt = undefined;
    patch.attempt = opts.attempt;
    patch.receipt = opts.receipt;
    if (patch.receipt) {
      // Two identical pending messages cannot both claim one new transcript entry.
      for (const other of readRecords()) {
        if (other.id !== id && other.receipt?.pathHash === patch.receipt.pathHash && other.message === r.message &&
            ['sending', 'sent', 'unconfirmed'].includes(other.deliveryStatus) && recordKey(other) === key) {
          patch.receipt.count = Math.max(patch.receipt.count, other.receipt.count + 1);
        }
      }
    }
    patch.sendingAt = now;
    patch.attempts = (r.attempts || 0) + 1;
  }
  if (r.deliveryStatus === 'failed' && ['queued', 'sending'].includes(status)) standDirective(session, id, true, now);
  if (status === 'sent') patch.sentAt = now;
  if (status === 'confirmed') {
    const required = { hook: 'transcript', agentapi: 'transcript', extension: 'exact_user_turn',
      'adapter-v1-sync': 'host_ack', 'adapter-v1-queue': 'host_ack', 'orca-agent-send': 'host_ack' }[r.deliveredVia];
    if (!required || opts.proof !== required) return false;
    patch.receipt = undefined;
    patch.confirmedBy = opts.proof;
    const bucket = todayBucket(state, now);
    bucket.roasts = (bucket.roasts || 0) + 1;
    delete session.deliveryCircuit;
  }
  if (status === 'failed' || status === 'unconfirmed') patch.diagnostic = diagnostic(opts.code, opts.exitCode);
  if (status === 'failed') {
    noteFailure(session, patch.diagnostic.code, now);
    standDirective(session, id, false, now);
  }
  if (!session.lastDelivery || session.lastDelivery.ts <= r.ts) session.lastDelivery = { status, ts: r.ts, at: now };
  if (!updateRecordLocked(id, patch)) throw new Error('delivery_record_missing');
  return true;
}

export function changeDelivery(id, status, opts) {
  return updateState(state => transition(state, id, status, opts));
}

export function canRetry(r, now = Date.now()) {
  // A user-vetoed verdict is never sent again behind the user's back.
  if (r.vetoedAt) return false;
  // A timeout after submission has unknown outcome. Never replay it.
  return r.deliveryStatus === 'failed' && r.message && r.sessionId &&
    now - r.ts < FEEDBACK_MAX_AGE_MS && ['hook', 'agentapi', 'extension', 'queued', 'orca-agent-send'].includes(r.deliveredVia) &&
    !['queue_cancelled', 'invalid_target', 'session_changed'].includes(r.diagnostic?.code);
}

const receiptCache = new Map();
function receiptCount(adapter, file, message, stat) {
  const key = sha1([adapter, file, stat.mtimeMs, stat.size, message].join('\0'));
  if (!receiptCache.has(key)) {
    if (receiptCache.size >= 128) receiptCache.delete(receiptCache.keys().next().value);
    receiptCache.set(key, transcriptReceiptCount(adapter, file, message));
  }
  return receiptCache.get(key);
}

export function receiptBaseline(adapter, file, message) {
  if (!file || optedOut(file)) return null;
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) return null;
  return { pathHash: sha1(file), count: receiptCount(adapter, file, message, stat), size: stat.size, mtime: stat.mtimeMs };
}

function hasReceipt(r, s) {
  const file = s?.transcriptPath;
  const ref = r.receipt;
  if (!file || !ref || ref.pathHash !== sha1(file) || optedOut(s.cwd) || optedOut(file)) return false;
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat || (stat.size === ref.size && stat.mtimeMs === ref.mtime)) return false;
  return receiptCount(r.adapter, file, r.message, stat) > ref.count;
}

// Called from later native callbacks and the existing daemon watcher. An old
// transcript, a continuation flag or a successful write alone is never an ACK.
export function reconcileDeliveries({ key, now = Date.now() } = {}) {
  let state;
  for (const r of readRecords()) {
    if (!['generated', 'queued', 'sending', 'sent', 'unconfirmed'].includes(r.deliveryStatus)) continue;
    const k = recordKey(r);
    if (key && k !== key) continue;
    const age = now - (r.deliveryUpdatedAt || r.ts);
    if (r.deliveryStatus === 'generated' && age < RECEIPT_TIMEOUT_MS) continue;
    if (r.deliveryStatus === 'unconfirmed' && (!r.receipt || age > FEEDBACK_MAX_AGE_MS)) continue;
    state ||= readState();
    const session = state.sessions[k];
    if (r.deliveryStatus === 'queued') {
      if (age >= FEEDBACK_MAX_AGE_MS || !state.queue[k]?.some(item => item.recordId === r.id)) {
        updateState(latest => {
          if (latest.queue[k]?.some(item => item.recordId === r.id && now - item.createdAt < FEEDBACK_MAX_AGE_MS)) return;
          const current = readRecords().find(x => x.id === r.id);
          if (current?.deliveryStatus === 'queued') transition(latest, r.id, 'failed', { code: age >= FEEDBACK_MAX_AGE_MS ? 'queue_expired' : 'queue_cancelled' });
        });
      }
      continue;
    }
    if (['sent', 'unconfirmed'].includes(r.deliveryStatus) && r.receipt && hasReceipt(r, session)) {
      changeDelivery(r.id, 'confirmed', { proof: 'transcript', attempt: r.attempt });
    } else if (age >= RECEIPT_TIMEOUT_MS && r.deliveryStatus !== 'unconfirmed') {
      const generated = r.deliveryStatus === 'generated';
      changeDelivery(r.id, generated ? 'failed' : 'unconfirmed', {
        code: generated ? 'delivery_interrupted' : 'receipt_timeout', attempt: r.attempt,
      });
    }
  }
}
