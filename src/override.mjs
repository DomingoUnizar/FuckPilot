// User Override: let the user veto a supervision verdict they consider wrong or unnecessary.
//
// Two different things happen depending on whether the verdict was actually sent:
//  - A roast still waiting in the queue is removed before delivery and marked failed/queue_cancelled.
//    Only then may we say it was cancelled; it never reached the agent.
//  - A roast that was already submitted, delivered or left in an unknown state is NOT recalled.
//    Host transcripts are not ours to edit, and code the agent already wrote is never rolled back
//    or overwritten here. The veto only records the user's disagreement truthfully.
//
// Every first veto also appends a compact entry to data/overrides.jsonl (independent of record
// compaction) so supervision quality can be reviewed later, and vetoed verdicts stop counting as
// prior offences or as dossier offences against the agent.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { readRecords, updateState, updateRecordLocked, isConfirmed, withLock } from './store.mjs';
import { transition, recordKey, deliveryStatus } from './delivery.mjs';
import { retractInSession } from './supervisor.mjs';
import { ensureDir } from './util.mjs';
import { scrub } from './privacy.mjs';
import { normalizeUiLocale, resolveUiLocale } from './i18n/index.mjs';
import { loadConfig } from './config.mjs';
import { createCliT } from './i18n/cli.mjs';

export const VETO_OUTCOMES = Object.freeze([
  'cancelled_before_delivery',
  'already_delivered',
  'delivery_unknown',
  'not_delivered',
  'no_delivery',
]);

const SOURCE_RE = /^[a-z][a-z0-9_-]{0,31}$/;

function oneLine(text, max = 200) {
  const s = String(text ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max) : s;
}

function cleanNote(note) {
  if (typeof note !== 'string') return '';
  // Keep a short free-text reason for quality review; strip obvious secrets and paths.
  let cleaned = note;
  try { cleaned = scrub(note); } catch {}
  return oneLine(cleaned, 200);
}

function classifyDelivered(r) {
  if (isConfirmed(r)) return 'already_delivered';
  // Legacy hook/agentapi records (no deliveryStatus) meant the hook already handed the text over.
  if (r.delivered === true && r.deliveryStatus == null) return 'already_delivered';
  if (['sending', 'sent', 'unconfirmed'].includes(r.deliveryStatus)) return 'delivery_unknown';
  return 'not_delivered';
}

// A user veto withdraws the session's order the same way whether it was delivered or cancelled in the
// queue: the directive is marked user_veto and the anger it built cools once. A queued order was already
// marked "undelivered" by the failed transition, so upgrade that reason instead of skipping the cooling.
function withdrawDirectiveForVeto(session, id, now) {
  const directive = session.supervision?.directives?.find((item) => item.id === id);
  if (!directive) return;
  if (!directive.retracted) {
    retractInSession(session, [id], 'user_veto', now);
    return;
  }
  if (directive.retracted.reason !== 'undelivered') return;
  directive.retracted = { at: now, reason: 'user_veto' };
  session.anger = Math.max(0, (Number(session.anger) || 0) - 15);
  session.angerUpdatedAt = now;
  session.chain = 0;
  if (session.lastAction === 'roast') session.lastAction = 'pass';
}

/** Compact copy of the verdict kept in overrides.jsonl for later quality review. */
function verdictSnapshot(r, statusBefore) {
  return {
    ts: r.ts || 0,
    adapter: r.adapter || '',
    agentName: r.agentName || '',
    model: r.model || '',
    trigger: r.trigger || '',
    source: r.source || '',
    verdict: r.verdict || '',
    judgeVerdict: r.judgeVerdict || '',
    level: r.level || '',
    severity: Number(r.severity) || 0,
    fireLevel: Number(r.fireLevel) || 0,
    persona: r.persona || '',
    crimes: Array.isArray(r.crimes) ? r.crimes.slice(0, 12) : [],
    signals: Array.isArray(r.signals) ? r.signals.slice(0, 12) : [],
    policy: r.policy || '',
    basis: r.basis || '',
    fault: r.fault || '',
    impact: r.impact || '',
    chase: Number(r.chase) || 0,
    strikes: Number(r.strikes) || 0,
    judgeProvider: r.judgeProvider || '',
    judgeModel: r.judgeModel || '',
    costUSD: Number(r.costUSD) || 0,
    lang: r.lang || '',
    deliveredVia: r.deliveredVia || '',
    deliveryStatusBefore: statusBefore || '',
    summary: oneLine(r.summary || '', 400),
    evidence: oneLine(r.evidence || '', 600),
    whyMad: oneLine(r.whyMad || '', 400),
    roast: oneLine(r.roast || '', 400),
    message: oneLine(r.message || '', 400),
  };
}

function appendOverrideEntry(entry) {
  try {
    const p = fpPaths();
    withLock(() => {
      ensureDir(path.dirname(p.overrides));
      fs.appendFileSync(p.overrides, JSON.stringify(entry) + '\n');
    });
  } catch {
    // The verdict record already carries the veto fields; a log write failure must not lose the veto.
  }
}

/**
 * Veto one verdict. Safe to call repeatedly: the second call reports alreadyVetoed.
 * @param {{recordId: string, source?: string, note?: string, now?: number}} input
 */
export function vetoVerdict({ recordId, sessionKey, source = 'api', note = '', now = Date.now() } = {}) {
  const id = typeof recordId === 'string' ? recordId.trim() : '';
  if (!id || id.length > 128) return { ok: false, code: 'record_not_found' };
  const src = SOURCE_RE.test(String(source || '')) ? String(source) : 'api';
  const clean = cleanNote(note);

  const result = updateState((state) => {
    const r = readRecords().find((item) => item && item.id === id);
    if (!r || (sessionKey && recordKey(r) !== sessionKey)) return { ok: false, code: 'record_not_found' };
    if (r.source === 'preview' || !['roast', 'pass'].includes(r.verdict)) return { ok: false, code: 'not_vetoable' };

    if (r.vetoedAt) {
      const outcome = VETO_OUTCOMES.includes(r.vetoOutcome) ? r.vetoOutcome : classifyDelivered(r);
      return {
        ok: true, recordId: r.id, vetoedAt: r.vetoedAt, alreadyVetoed: true,
        outcome, source: r.vetoSource || '', _entry: null,
      };
    }

    const statusBefore = deliveryStatus(r);
    let outcome;
    let legacyCancelled = false;
    if (r.verdict !== 'roast') {
      outcome = 'no_delivery';
    } else {
      const key = recordKey(r);
      const queue = state.queue[key] || [];
      const queuedItem = queue.find((item) => item.recordId === r.id);
      const queuedStatus = ['generated', 'queued'].includes(r.deliveryStatus) ||
        (r.deliveryStatus == null && r.delivered !== true);
      if (queuedItem && queuedStatus) {
        // Still waiting to be picked up: transition first so a refused transition never drops the item.
        const cancelled = r.deliveryStatus
          ? transition(state, r.id, 'failed', { key, via: 'cancelled', code: 'queue_cancelled' })
          : true;
        if (cancelled) {
          if (!r.deliveryStatus) legacyCancelled = true;
          const rest = queue.filter((item) => item !== queuedItem);
          if (rest.length) state.queue[key] = rest;
          else delete state.queue[key];
          outcome = 'cancelled_before_delivery';
        } else {
          outcome = 'delivery_unknown';
        }
      } else {
        outcome = classifyDelivered(r);
      }
    }

    // A vetoed order must not stay open or keep the agent's anger/chain alive in the session ledger.
    // This only touches FuckPilot's own supervision state; host transcripts and project files are untouched.
    if (r.verdict === 'roast') {
      const session = state.sessions[recordKey(r)];
      if (session) withdrawDirectiveForVeto(session, r.id, now);
    }

    const patch = {
      vetoedAt: now,
      vetoOutcome: outcome,
      vetoSource: src,
      ...(clean ? { vetoNote: clean } : {}),
      ...(legacyCancelled ? { deliveryStatus: 'failed', deliveryUpdatedAt: now, deliveryError: undefined, diagnostic: { code: 'queue_cancelled' } } : {}),
    };
    if (!updateRecordLocked(r.id, patch)) return { ok: false, code: 'record_not_found' };
    const entry = {
      id: r.id,
      vetoedAt: now,
      source: src,
      outcome,
      cancelledBeforeDelivery: outcome === 'cancelled_before_delivery',
      ...(clean ? { note: clean } : {}),
      record: verdictSnapshot(r, statusBefore),
    };
    return {
      ok: true, recordId: r.id, vetoedAt: now, alreadyVetoed: false,
      outcome, source: src, _entry: entry,
    };
  });

  if (result.ok && result._entry) appendOverrideEntry(result._entry);
  if (result.ok) delete result._entry;
  return result;
}

/** Most recent real (non-preview) verdict, optionally scoped to one `<adapter>:<sessionId>` key. */
export function findLatestRecord({ sessionKey = '' } = {}) {
  const records = readRecords({
    filter: (r) => r && r.source !== 'preview' && ['roast', 'pass'].includes(r.verdict) &&
      (!sessionKey || recordKey(r) === sessionKey),
  });
  return records.length ? records[records.length - 1] : null;
}

/** Read the append-only veto log, oldest first. Corrupt lines are skipped. */
export function readOverrides({ limit = 0 } = {}) {
  let text;
  try { text = fs.readFileSync(fpPaths().overrides, 'utf8'); } catch { return []; }
  const out = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try {
      const item = JSON.parse(line);
      if (item && typeof item === 'object' && item.id) out.push(item);
    } catch {}
  }
  return limit > 0 ? out.slice(-limit) : out;
}

/** Structured summary for the dashboard/snapshot; contains no free text from prompts or notes. */
export function overrideSummary({ limit = 20 } = {}) {
  const all = readOverrides();
  const byOutcome = {};
  const byAdapter = {};
  for (const item of all) {
    if (item.outcome) byOutcome[item.outcome] = (byOutcome[item.outcome] || 0) + 1;
    const adapter = item.record?.adapter || 'unknown';
    byAdapter[adapter] = (byAdapter[adapter] || 0) + 1;
  }
  const recent = all.slice(-limit).reverse().map((item) => ({
    id: item.id,
    vetoedAt: Number(item.vetoedAt) || 0,
    source: item.source || '',
    outcome: item.outcome || '',
    cancelledBeforeDelivery: item.outcome === 'cancelled_before_delivery',
    adapter: item.record?.adapter || '',
    agentName: item.record?.agentName || '',
    verdict: item.record?.verdict || '',
    level: item.record?.level || '',
    policy: item.record?.policy || '',
    crimes: Array.isArray(item.record?.crimes) ? item.record.crimes.slice(0, 8) : [],
  }));
  return { total: all.length, byOutcome, byAdapter, recent };
}

function uiLocale(lang) {
  return normalizeUiLocale(lang) || resolveUiLocale(loadConfig());
}

/** Localized, truthful account of what the veto did and did not undo. */
export function vetoMessage(result, lang) {
  const t = createCliT(uiLocale(lang));
  if (!result || !result.ok) {
    const key = result?.code === 'not_vetoable' ? 'vetoNotVetoable' : 'vetoRecordNotFound';
    return t(key);
  }
  let outcome;
  switch (result.outcome) {
    case 'cancelled_before_delivery': outcome = t('vetoOutcomeCancelled'); break;
    case 'already_delivered': outcome = t('vetoOutcomeDelivered'); break;
    case 'delivery_unknown': outcome = t('vetoOutcomeUnknown'); break;
    case 'not_delivered': outcome = t('vetoOutcomeNotDelivered'); break;
    default: outcome = t('vetoOutcomeNoDelivery');
  }
  // Repeats keep the original outcome visible, so a user always knows whether it can still be recalled.
  return result.alreadyVetoed ? `${t('vetoAlready')} ${outcome}` : outcome;
}

const VETO_NAME = String.raw`(?:fuck\s*pilot|fp)`;
const VETO_END = String.raw`[\s.!。！,，]*`;
const VETO_RE = new RegExp(
  String.raw`^/?${VETO_NAME}\s+(veto|override|否决)(?:\s+([A-Za-z0-9._-]{1,128}))?${VETO_END}$`,
  'i',
);

/**
 * Parse a user prompt as a one-line veto command: "fuckpilot veto", "/fp 否决",
 * optionally followed by a record id. Only the user's own prompt is passed here.
 * @returns {{action: 'veto', recordId: string|null} | null}
 */
export function parseVetoCommand(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  if (!s || s.length > 140 || s.includes('\n')) return null;
  const m = VETO_RE.exec(s);
  if (!m) return null;
  return { action: 'veto', recordId: m[2] || null };
}