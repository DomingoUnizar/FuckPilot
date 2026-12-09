// One DeepSeek call that both decides whether the agent screwed up and, if so, writes the roast.
import { chatJSON } from './deepseek.mjs';
import { buildSystemPrompt } from './prompt.mjs';
import { CRIMES } from './catalog.mjs';

const MAX_ROAST_CHARS = { 1: 260, 2: 360, 3: 480, 4: 640, 5: 820 };

export function normalizeVerdict(data, { fireLevel = 3, forced = false } = {}) {
  const d = data && typeof data === 'object' ? data : {};
  let verdict = String(d.verdict || '').toLowerCase().trim();
  if (verdict !== 'roast' && verdict !== 'pass') verdict = d.roast ? 'roast' : 'pass';
  let severity = Math.round(Number(d.severity));
  if (!Number.isFinite(severity)) severity = verdict === 'roast' ? 3 : 0;
  severity = Math.min(5, Math.max(0, severity));
  let crimes = Array.isArray(d.crimes) ? d.crimes : typeof d.crimes === 'string' ? d.crimes.split(/[,\s，、]+/) : [];
  crimes = [...new Set(crimes.map((c) => String(c).trim()).filter((c) => CRIMES[c]))];
  let roast = typeof d.roast === 'string' ? d.roast.trim() : '';
  const limit = MAX_ROAST_CHARS[fireLevel] || 480;
  if (roast.length > limit) roast = roast.slice(0, limit).replace(/[^。！？!?.\n]*$/, '') || roast.slice(0, limit);
  const demand = typeof d.demand === 'string' ? d.demand.trim().slice(0, 300) : '';
  const evidence = typeof d.evidence === 'string' ? d.evidence.trim().slice(0, 400) : '';
  const summary = typeof d.summary === 'string' ? d.summary.trim().slice(0, 160) : '';

  if (verdict === 'roast' && !roast) verdict = 'pass';
  if (forced && verdict === 'pass' && roast) verdict = 'roast';
  if (verdict === 'roast' && severity < 1) severity = 2;
  if (verdict === 'roast' && crimes.length === 0) crimes = ['dumb'];
  return { verdict, severity, crimes, roast: verdict === 'roast' ? roast : '', demand: verdict === 'roast' ? demand : '', evidence, summary };
}

export async function judge({ config, apiKey, caseFile, fireLevel, forced = false, fetchImpl, timeoutMs }) {
  const level = fireLevel || config.fireLevel;
  const system = buildSystemPrompt(config, { fireLevel: level });
  const res = await chatJSON({
    apiKey,
    baseUrl: config.baseUrl,
    model: config.model,
    system,
    user: caseFile,
    // creative but still on-topic
    temperature: 1.15,
    maxTokens: 900,
    timeoutMs: timeoutMs || config.requestTimeoutMs,
    retries: 1,
    fetchImpl,
  });
  const verdict = normalizeVerdict(res.data, { fireLevel: level, forced });
  return { ...verdict, usage: res.usage, costUSD: res.costUSD, latencyMs: res.latencyMs, model: res.model };
}
