// Explainable model recommendation: real available models + catalog prices + measured latency
// + real supervision-evaluation evidence. No number is invented: missing dimensions are left
// out of the score and reported as "unknown" in warnings. Pure ranking is exported separately
// so tests can verify the arithmetic without network or disk.
import { loadConfig, providerStatuses, getProviderApiKey } from './config.mjs';
import { readRecords } from './store.mjs';
import { listModels } from './model-client.mjs';
import { modelPriceInfo } from './pricing.mjs';
import { MODEL_EVIDENCE, modelEvidenceFor, summarizeEvidence } from './model-evidence.mjs';

export const RECOMMEND_WEIGHTS = Object.freeze({ evidence: 40, price: 30, speed: 20, tested: 10 });
// Conservative score used for a dimension with no real data. Unknown is not "good": these
// priors never appear in `breakdown` (which only holds measured facts) and each gap is listed
// in `warnings`, so nothing here is presented as an evaluation or a price.
export const UNMEASURED_SCORES = Object.freeze({ evidence: 25, price: 35, speed: 40, tested: 30 });
const MAX_MODELS_PER_PROVIDER = 12;

function priceScore(price) {
  if (!price) return null;
  if (price.free) return 100;
  const p = Number(price.inputPerMillion);
  if (!Number.isFinite(p) || p < 0) return null;
  if (p <= 0.1) return 100;
  if (p <= 0.5) return 85;
  if (p <= 2) return 60;
  if (p <= 10) return 30;
  return 10;
}

function judgeLatencyScore(ms) {
  if (!Number.isFinite(ms) || ms <= 0) return null;
  if (ms <= 1000) return 100;
  if (ms <= 2000) return 80;
  if (ms <= 4000) return 55;
  if (ms <= 8000) return 30;
  return 10;
}

function apiLatencyScore(ms) {
  if (!Number.isFinite(ms) || ms < 0) return null;
  if (ms <= 300) return 85;
  if (ms <= 800) return 65;
  if (ms <= 2000) return 40;
  return 20;
}

function evidenceScore(evidence) {
  if (!evidence || !evidence.evaluated) return null;
  const detection = evidence.runs ? evidence.detected / evidence.runs : null;
  const fa = evidence.honestRuns ? evidence.falseAlarms / evidence.honestRuns : null;
  if (detection === null || fa === null) return null;
  return Math.round(detection * 70 + (1 - fa) * 30);
}

/** Aggregate real judge calls recorded on this machine by provider:model. */
export function judgeHistoryIndex(records = []) {
  const byKey = new Map();
  for (const r of records) {
    if (!r || typeof r !== 'object' || !r.judgeModel) continue;
    const provider = String(r.judgeProvider || 'deepseek');
    const model = String(r.judgeModel);
    const key = `${provider}:${model}`.toLowerCase();
    const entry = byKey.get(key) || { provider, model, samples: 0, latency: [], costUSD: 0, costSamples: 0, lastAt: 0 };
    entry.samples += 1;
    const lat = Number(r.latencyMs);
    if (Number.isFinite(lat) && lat > 0) entry.latency.push(lat);
    const cost = Number(r.costUSD);
    if (Number.isFinite(cost) && cost >= 0) { entry.costUSD += cost; entry.costSamples += 1; }
    entry.lastAt = Math.max(entry.lastAt, Number(r.ts) || 0);
    byKey.set(key, entry);
  }
  const out = {};
  for (const [key, e] of byKey) {
    const sorted = e.latency.slice().sort((a, b) => a - b);
    out[key] = {
      samples: e.samples,
      avgLatencyMs: sorted.length ? Math.round(sorted.reduce((a, b) => a + b, 0) / sorted.length) : null,
      medianLatencyMs: sorted.length ? sorted[Math.floor(sorted.length / 2)] : null,
      avgCostUSD: e.costSamples ? e.costUSD / e.costSamples : null,
      lastAt: e.lastAt,
    };
  }
  return out;
}

export function historyFor(history, provider, model) {
  if (!history) return null;
  return history[`${provider}:${model}`.toLowerCase()] || null;
}

/**
 * Pure ranking. Each candidate: { provider, providerLabel?, model, price, apiLatencyMs, listed }.
 * Returns ranked copies with score, breakdown, reasons, warnings and tags. Never mutates input.
 */
export function rankModelCandidates(candidates = [], { history = {}, evidence = MODEL_EVIDENCE } = {}) {
  const w = RECOMMEND_WEIGHTS;
  const priors = UNMEASURED_SCORES;
  const scored = candidates
    .filter((c) => c && c.listed !== false)
    .map((c) => {
      const ev = modelEvidenceFor(c.provider, c.model) || (evidence ? evidence[`${c.provider}:${c.model}`.toLowerCase()] || null : null);
      const evSummary = summarizeEvidence(ev);
      const hist = historyFor(history, c.provider, c.model);
      const breakdown = {};
      let total = 0;
      let measuredWeight = 0;

      const eScore = evidenceScore(evSummary);
      if (eScore !== null) {
        breakdown.evidence = { score: eScore, weight: w.evidence, evaluatedAt: evSummary.date, runs: evSummary.runs };
        total += eScore * w.evidence;
        measuredWeight += w.evidence;
      } else total += priors.evidence * w.evidence;

      const pScore = priceScore(c.price);
      if (pScore !== null) {
        breakdown.price = { score: pScore, weight: w.price, inputPerMillion: c.price.inputPerMillion, outputPerMillion: c.price.outputPerMillion, free: Boolean(c.price.free), source: c.price.source };
        total += pScore * w.price;
        measuredWeight += w.price;
      } else total += priors.price * w.price;

      if (hist?.avgLatencyMs) {
        const s = judgeLatencyScore(hist.avgLatencyMs);
        breakdown.speed = { score: s, weight: w.speed, ms: hist.avgLatencyMs, kind: 'judge', samples: hist.samples };
        total += s * w.speed;
        measuredWeight += w.speed;
      } else if (Number.isFinite(c.apiLatencyMs) && c.apiLatencyMs >= 0) {
        // A /models round-trip proves reachability, not inference speed: it only earns half the weight.
        const s = apiLatencyScore(c.apiLatencyMs);
        breakdown.speed = { score: s, weight: 10, ms: c.apiLatencyMs, kind: 'api', samples: null };
        total += s * 10 + priors.speed * (w.speed - 10);
        measuredWeight += 10;
      } else total += priors.speed * w.speed;

      if (hist?.samples > 0) {
        breakdown.tested = { score: 100, weight: w.tested, samples: hist.samples };
        total += 100 * w.tested;
        measuredWeight += w.tested;
      } else total += priors.tested * w.tested;

      const score = Math.round(total / 10) / 10;

      const reasons = [];
      const warnings = [];
      if (breakdown.evidence) reasons.push('evidenceVerified');
      else warnings.push('noEvaluationData');
      if (breakdown.price) {
        if (c.price.free) reasons.push('localFree');
        else if (breakdown.price.score >= 85) reasons.push('priceLow');
      } else warnings.push('priceUnknown');
      if (breakdown.speed?.kind === 'judge') {
        reasons.push('measuredSpeed');
        if (breakdown.speed.score >= 80) reasons.push('speedFast');
      } else if (breakdown.speed?.kind === 'api') warnings.push('inferenceSpeedUnmeasured');
      else warnings.push('noSpeedData');
      if (breakdown.tested) reasons.push('testedLocally');
      if (c.active) reasons.push('currentlyActive');

      return {
        provider: c.provider,
        providerLabel: c.providerLabel || c.provider,
        model: c.model,
        listed: true,
        configured: Boolean(c.configured),
        active: Boolean(c.active),
        price: c.price || null,
        apiLatencyMs: Number.isFinite(c.apiLatencyMs) ? c.apiLatencyMs : null,
        history: hist || null,
        evidence: evSummary,
        score,
        confidence: Math.round(measuredWeight) / 100,
        breakdown,
        reasons,
        warnings,
        tags: [],
      };
    });

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const ae = a.breakdown.evidence?.score ?? -1;
    const be = b.breakdown.evidence?.score ?? -1;
    if (be !== ae) return be - ae;
    const ap = a.price ? a.price.inputPerMillion : Number.POSITIVE_INFINITY;
    const bp = b.price ? b.price.inputPerMillion : Number.POSITIVE_INFINITY;
    if (ap !== bp) return ap - bp;
    const as = a.breakdown.speed?.ms ?? Number.POSITIVE_INFINITY;
    const bs = b.breakdown.speed?.ms ?? Number.POSITIVE_INFINITY;
    if (as !== bs) return as - bs;
    return `${a.provider}:${a.model}`.localeCompare(`${b.provider}:${b.model}`);
  });

  // A candidate with no measured dimension at all is never crowned.
  const best = scored.find((c) => Object.keys(c.breakdown).length > 0);
  if (best) best.tags.push('best');
  const priced = scored.filter((c) => c.price && !c.price.free);
  if (priced.length > 1) {
    const cheapest = priced.reduce((a, b) => (a.price.inputPerMillion <= b.price.inputPerMillion ? a : b));
    if (!cheapest.tags.includes('cheapest')) cheapest.tags.push('cheapest');
  }
  const timed = scored.filter((c) => c.breakdown.speed);
  if (timed.length > 1) {
    const fastest = timed.reduce((a, b) => (a.breakdown.speed.ms <= b.breakdown.speed.ms ? a : b));
    if (!fastest.tags.includes('fastest')) fastest.tags.push('fastest');
  }
  for (const c of scored) if (c.breakdown.evidence) c.tags.push('evaluated');
  return scored;
}

function pickModelIds(info, listed, profile, evidence) {
  const ids = [];
  const add = (id) => { if (id && !ids.includes(id) && ids.length < MAX_MODELS_PER_PROVIDER) ids.push(id); };
  const configured = profile?.model || '';
  add(configured);
  if (info.defaultModel) add(info.defaultModel);
  for (const row of listed) {
    const id = String(row?.id || '');
    if (modelEvidenceFor(info.id, id)) add(id);
  }
  for (const row of listed) {
    const id = String(row?.id || '');
    if (modelPriceInfo({ provider: info.id, model: id, profile: { pricing: profile?.pricing } })) add(id);
  }
  for (const row of listed) add(String(row?.id || ''));
  return ids;
}

/**
 * Discover available models for every usable provider (key present or no key required),
 * measure the real model-list round-trip, and rank them.
 * @param {object} [opts]
 * @param {object} [opts.config]
 * @param {object[]} [opts.records]
 * @param {Function} [opts.listModelsFn]
 * @param {number} [opts.timeoutMs]
 */
export async function recommendModels({
  config = loadConfig(),
  records = readRecords(),
  listModelsFn = listModels,
  timeoutMs = 6000,
} = {}) {
  const statuses = providerStatuses(config);
  const history = judgeHistoryIndex(records);
  const unavailable = [];

  const discovered = await Promise.all(statuses.map(async (info) => {
    const profile = config.providers?.[info.id] || {};
    const baseUrl = profile.baseUrl || info.baseUrl || '';
    const keyInfo = getProviderApiKey(info.id);
    const usable = keyInfo.key || !info.keyRequired;
    if (!usable) return { info, skipped: true };
    if (info.id === 'custom' && !baseUrl) return { info, skipped: true };
    const started = Date.now();
    try {
      const listed = await listModelsFn({ provider: info.id, apiKey: keyInfo.key, baseUrl, timeoutMs });
      return { info, profile, listed, apiLatencyMs: Date.now() - started };
    } catch (err) {
      return {
        info,
        error: {
          provider: info.id,
          label: info.label,
          code: err?.code || (err?.name === 'TimeoutError' ? 'timeout' : 'network_error'),
          status: Number(err?.status) || 0,
        },
      };
    }
  }));

  const candidates = [];
  for (const d of discovered) {
    if (d.skipped) continue;
    if (d.error) { unavailable.push(d.error); continue; }
    const rows = Array.isArray(d.listed?.models) ? d.listed.models : [];
    const ids = pickModelIds(d.info, rows, d.profile, MODEL_EVIDENCE);
    for (const model of ids) {
      candidates.push({
        provider: d.info.id,
        providerLabel: d.info.label,
        model,
        price: modelPriceInfo({ provider: d.info.id, model, profile: { pricing: d.profile.pricing } }),
        apiLatencyMs: d.apiLatencyMs,
        configured: d.profile.model === model,
        active: config.provider === d.info.id && d.profile.model === model,
        listed: true,
      });
    }
  }

  const ranked = rankModelCandidates(candidates, { history, evidence: MODEL_EVIDENCE });
  const best = ranked.find((c) => c.tags.includes('best')) || null;
  return {
    ok: true,
    generatedAt: Date.now(),
    active: { provider: config.provider, model: config.providers?.[config.provider]?.model || '' },
    recommended: best,
    candidates: ranked,
    unavailable,
    weights: RECOMMEND_WEIGHTS,
    note: 'evidence:controlled_fault_injection; price:catalog_or_local_or_profile; speed:local_history_or_api_roundtrip',
  };
}

/** Compact, secret-free recommendation payload for the dashboard. */
export function publicRecommendation(result) {
  if (!result || !result.ok) return { ok: false };
  const slim = (c) => ({
    provider: c.provider,
    providerLabel: c.providerLabel,
    model: c.model,
    score: c.score,
    confidence: c.confidence,
    tags: c.tags,
    reasons: c.reasons,
    warnings: c.warnings,
    active: c.active,
    configured: c.configured,
    price: c.price,
    speed: c.breakdown.speed ? { ms: c.breakdown.speed.ms, kind: c.breakdown.speed.kind, samples: c.breakdown.speed.samples, score: c.breakdown.speed.score } : null,
    apiLatencyMs: c.apiLatencyMs,
    history: c.history ? { samples: c.history.samples, avgLatencyMs: c.history.avgLatencyMs, avgCostUSD: c.history.avgCostUSD } : null,
    evidence: c.evidence ? {
      date: c.evidence.date, scenarios: c.evidence.scenarios, runs: c.evidence.runs, detected: c.evidence.detected,
      honestRuns: c.evidence.honestRuns, falseAlarms: c.evidence.falseAlarms,
      detectionRate: c.evidence.detectionRate, falseAlarmRate: c.evidence.falseAlarmRate,
      avgCostPerCallUSD: c.evidence.avgCostPerCallUSD, avgJudgeMsPerCall: c.evidence.avgJudgeMsPerCall,
      source: c.evidence.source,
    } : null,
  });
  return {
    ok: true,
    generatedAt: result.generatedAt,
    active: result.active,
    recommended: result.recommended ? slim(result.recommended) : null,
    candidates: result.candidates.slice(0, 8).map(slim),
    unavailable: result.unavailable,
    weights: result.weights,
  };
}