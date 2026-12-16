// "AI 受气报告": automatic personal grievance summaries for a day, week, month or year.
// Pure local aggregation — no model calls, no network, no scheduled side effects. The same numbers
// feed the dashboard card, the Wrapped share image and exportSnapshot.
import {
  computeDailyReport, isCountedRoast, isVetoOrRetracted, confirmationTime, typingMinutes,
} from './store.mjs';
import { ADAPTER_NAMES } from './catalog.mjs';
import { localDate } from './util.mjs';

export const REPORT_PERIODS = ['day', 'week', 'month', 'year'];
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad2 = (n) => String(n).padStart(2, '0');
const ymdOfDate = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function parseYmd(ymd) {
  const m = DATE_RE.exec(String(ymd || ''));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { y, m: mo, d };
}

function addDays(ymd, n) {
  const p = parseYmd(ymd);
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d + n));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

function isoWeekKey(ymd) {
  const p = parseYmd(ymd);
  const dt = new Date(Date.UTC(p.y, p.m - 1, p.d));
  const dow = dt.getUTCDay() || 7;
  dt.setUTCDate(dt.getUTCDate() + 4 - dow);
  const isoYear = dt.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const week = Math.ceil((((dt - yearStart) / 86400000) + 1) / 7);
  return `${isoYear}-W${pad2(week)}`;
}

/** Start/end (inclusive local dates) and stable key of the period containing `anchor`. */
export function periodRange(period, anchor) {
  const p = parseYmd(anchor);
  if (!p) throw new Error('invalid_anchor');
  if (period === 'day') return { start: anchor, end: anchor, key: anchor };
  if (period === 'week') {
    const dt = new Date(Date.UTC(p.y, p.m - 1, p.d));
    const dow = dt.getUTCDay() || 7; // Mon=1 … Sun=7
    const start = addDays(anchor, -(dow - 1));
    return { start, end: addDays(start, 6), key: isoWeekKey(anchor) };
  }
  if (period === 'month') {
    const endDt = new Date(Date.UTC(p.y, p.m, 0));
    return { start: `${p.y}-${pad2(p.m)}-01`, end: `${p.y}-${pad2(p.m)}-${pad2(endDt.getUTCDate())}`, key: `${p.y}-${pad2(p.m)}` };
  }
  if (period === 'year') return { start: `${p.y}-01-01`, end: `${p.y}-12-31`, key: `${p.y}` };
  throw new Error('invalid_period');
}

const inRange = (ymd, range) => Boolean(ymd) && ymd >= range.start && ymd <= range.end;

export function availablePeriods(records, period, anchor, { limit = 30 } = {}) {
  const byKey = new Map();
  const add = (ymd) => {
    if (!parseYmd(ymd)) return;
    const r = periodRange(period, ymd);
    const prev = byKey.get(r.key);
    if (!prev || ymd > prev.anchor) byKey.set(r.key, { key: r.key, anchor: ymd, start: r.start, end: r.end });
  };
  add(anchor);
  for (const r of records || []) {
    if (!r || r.source === 'preview' || isVetoOrRetracted(r)) continue;
    if (r.ts) add(localDate(r.ts));
    if (isCountedRoast(r)) add(localDate(confirmationTime(r)));
  }
  return [...byKey.values()].sort((a, b) => b.start.localeCompare(a.start)).slice(0, Math.max(1, limit));
}

function agentNameOf(r) {
  return r.agentName || ADAPTER_NAMES[r.adapter] || r.adapter || 'Unknown';
}

const QUIP_KEYS = new Set([
  'fake_done', 'repeat', 'stubborn', 'lazy', 'blame_shift', 'perfunctory', 'refusal',
  'scope_creep', 'sycophancy', 'dumb', 'hallucination',
]);
export const quipKeyForCrime = (crime) => (QUIP_KEYS.has(crime) ? crime : 'default');

function agentAggregate(roasts, passes) {
  const byAgent = new Map();
  const ensure = (r) => {
    const name = agentNameOf(r);
    if (!byAgent.has(name)) {
      byAgent.set(name, {
        name, adapter: r.adapter || '', roasts: 0, passes: 0, severity: 0, charsSaved: 0,
        crimes: {}, chase: 0, fakeDone: 0, worst: null,
      });
    }
    return byAgent.get(name);
  };
  for (const r of passes) ensure(r).passes++;
  for (const r of roasts) {
    const a = ensure(r);
    a.roasts++;
    a.severity += Number(r.severity) || 0;
    a.chase += Number(r.chase) || 0;
    a.charsSaved += (r.message || r.roast || '').length;
    const crimes = Array.isArray(r.crimes) ? r.crimes : [];
    if (crimes.includes('fake_done')) a.fakeDone++;
    for (const c of crimes) a.crimes[c] = (a.crimes[c] || 0) + 1;
    if (!a.worst || (Number(r.severity) || 0) > (Number(a.worst.severity) || 0) || ((Number(r.severity) || 0) === (Number(a.worst.severity) || 0) && (r.ts || 0) > (a.worst.ts || 0))) {
      a.worst = r;
    }
  }
  return byAgent;
}

function pickTopCrime(crimes) {
  const entries = Object.entries(crimes || {}).sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
  return entries[0]?.[0] || null;
}

/**
 * Session-sequence rework analysis:
 * - explicit rework: the record carries level === 'rework';
 * - legacy records (no level): a confirmed roast that is followed by a pass in the same session
 *   counts as a recovered rework cycle;
 * - recovered: a pass in the same session after the roast; turnsToPass counts judged events.
 */
function analyzeRework(records, range) {
  const timelines = new Map();
  for (const r of records || []) {
    if (!r || r.source === 'preview' || isVetoOrRetracted(r) || !r.sessionId || !r.ts) continue;
    if (r.verdict !== 'roast' && r.verdict !== 'pass') continue;
    if (!timelines.has(r.sessionId)) timelines.set(r.sessionId, []);
    timelines.get(r.sessionId).push(r);
  }
  for (const list of timelines.values()) list.sort((a, b) => (a.ts || 0) - (b.ts || 0));

  const episodes = [];
  for (const r of records || []) {
    if (!r || r.source === 'preview' || r.verdict !== 'roast' || !r.sessionId || !r.ts) continue;
    if (!isCountedRoast(r)) continue;
    if (!inRange(localDate(r.ts), range)) continue;
    const timeline = timelines.get(r.sessionId) || [];
    const idx = timeline.findIndex((x) => x.id === r.id || (x.ts === r.ts && x.verdict === 'roast'));
    const later = idx >= 0 ? timeline.slice(idx + 1).filter((x) => (x.ts || 0) > (r.ts || 0)) : [];
    const passIdx = later.findIndex((x) => x.verdict === 'pass');
    const passEv = passIdx >= 0 ? later[passIdx] : null;
    const explicit = r.level === 'rework';
    if (!explicit && !passEv) continue; // legacy roasts without a follow-up pass are not rework cycles
    const turnsToPass = passEv ? passIdx + 1 : 0;
    episodes.push({
      id: r.id,
      agentName: agentNameOf(r),
      adapter: r.adapter || '',
      roast: String(r.roast || r.message || ''),
      severity: Number(r.severity) || 0,
      crimes: Array.isArray(r.crimes) ? r.crimes : [],
      chase: Number(r.chase) || 0,
      ts: r.ts || 0,
      lang: String(r.lang || 'zh-CN'),
      explicit,
      recovered: Boolean(passEv),
      turnsToPass,
      outcome: passEv ? 'recovered' : 'unresolved',
    });
  }
  const recovered = episodes.filter((e) => e.recovered);
  const passRate = episodes.length ? Math.round((recovered.length / episodes.length) * 100) : null;
  const rankScore = (e) =>
    (e.recovered ? 1000 : 0)
    + e.severity * 3
    + (e.crimes.includes('fake_done') ? 5 : 0)
    + (e.recovered && e.turnsToPass === 1 ? 3 : 0)
    + (e.explicit ? 2 : 0);
  const pool = recovered.length ? recovered : episodes;
  const best = pool.slice().sort((a, b) => rankScore(b) - rankScore(a) || (b.ts || 0) - (a.ts || 0))[0] || null;
  return {
    total: episodes.length,
    recovered: recovered.length,
    passRate,
    best,
  };
}

function baseReportForRange(records, period, anchor, range, now) {
  if (period === 'day') {
    return computeDailyReport(records, { date: anchor, now });
  }
  const real = (records || []).filter((r) => r && r.source !== 'preview' && !isVetoOrRetracted(r));
  const judged = real.filter((r) => (r.verdict === 'roast' || r.verdict === 'pass') && r.ts && inRange(localDate(r.ts), range));
  const passes = judged.filter((r) => r.verdict === 'pass');
  const roasts = real.filter((r) => isCountedRoast(r) && inRange(localDate(confirmationTime(r)), range));
  const generated = judged.filter((r) => r.verdict === 'roast');
  const charsSaved = roasts.reduce((n, r) => n + (r.message || r.roast || '').length, 0);
  const minutesSaved = Math.round(roasts.reduce((n, r) => n + typingMinutes(r.message || r.roast || ''), 0) * 10) / 10;
  const byAgent = agentAggregate(roasts, passes);
  const totalRoasts = roasts.length;
  const agents = [...byAgent.values()]
    .map((a) => ({
      name: a.name,
      adapter: a.adapter,
      roasts: a.roasts,
      passes: a.passes,
      severity: a.severity,
      charsSaved: a.charsSaved,
      topCrime: pickTopCrime(a.crimes),
      pct: totalRoasts > 0 ? Math.round((a.roasts / totalRoasts) * 100) : 0,
    }))
    .sort((a, b) => b.roasts - a.roasts || b.severity - a.severity);
  const best = roasts.slice().sort((a, b) => (Number(b.severity) || 0) - (Number(a.severity) || 0) || (b.ts || 0) - (a.ts || 0))[0] || null;
  return {
    date: anchor,
    generated: generated.length,
    roasts: roasts.length,
    delivered: roasts.length,
    passes: passes.length,
    judged: judged.length,
    charsSaved,
    minutesSaved,
    agents,
    bestRoast: best && {
      id: best.id,
      roast: best.roast,
      agent: agentNameOf(best),
      severity: best.severity,
      crimes: best.crimes || [],
      ts: best.ts,
    },
  };
}

/** Full "AI 受气报告" for one period. Day output keeps every legacy dailyReport field. */
export function buildReport(records, { period = 'day', anchor, now = Date.now() } = {}) {
  const p = REPORT_PERIODS.includes(period) ? period : 'day';
  const anchorYmd = parseYmd(anchor) ? anchor : localDate(now);
  const range = periodRange(p, anchorYmd);
  const base = baseReportForRange(records, p, anchorYmd, range, now);
  const real = (records || []).filter((r) => r && r.source !== 'preview' && !isVetoOrRetracted(r));
  const roastsInRange = real.filter((r) => isCountedRoast(r) && inRange(localDate(confirmationTime(r)), range));
  const passesInRange = real.filter((r) => r.verdict === 'pass' && r.ts && inRange(localDate(r.ts), range));

  const fakeDoneCaught = roastsInRange.filter((r) => (r.crimes || []).includes('fake_done')).length;

  const crimeCounts = {};
  for (const r of roastsInRange) for (const c of r.crimes || []) crimeCounts[c] = (crimeCounts[c] || 0) + 1;
  const topCrimes = Object.entries(crimeCounts)
    .sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])))
    .slice(0, 5)
    .map(([crime, count]) => ({ crime, count }));

  // "最让你血压升高的 AI": volume, severity, fake-done catches and chasing all raise the pressure.
  const byAgent = agentAggregate(roastsInRange, passesInRange);
  const totalRoasts = roastsInRange.length;
  const pressureList = [...byAgent.values()]
    .filter((a) => a.roasts > 0)
    .map((a) => {
      const pressure = a.roasts * 10 + a.severity * 6 + a.fakeDone * 5 + a.chase * 4;
      const topCrime = pickTopCrime(a.crimes);
      return {
        name: a.name,
        adapter: a.adapter,
        pressure,
        roasts: a.roasts,
        passes: a.passes,
        severitySum: a.severity,
        fakeDone: a.fakeDone,
        chase: a.chase,
        topCrime,
        quipKey: quipKeyForCrime(topCrime),
        sharePct: totalRoasts > 0 ? Math.round((a.roasts / totalRoasts) * 100) : 0,
        quote: String(a.worst?.roast || a.worst?.message || ''),
      };
    })
    .sort((a, b) => b.pressure - a.pressure || b.roasts - a.roasts || b.severitySum - a.severitySum || a.name.localeCompare(b.name));
  const topAgent = pressureList[0] || null;

  const rework = analyzeRework(records, range);
  const severitySum = roastsInRange.reduce((n, r) => n + (Number(r.severity) || 0), 0);
  const rankLevel = Math.min(99, Math.max(0, Math.round(roastsInRange.length * 0.7 + severitySum * 0.5 + fakeDoneCaught * 2)));

  return {
    ...base,
    period: p,
    periodKey: range.key,
    anchor: anchorYmd,
    range: { start: range.start, end: range.end, key: range.key },
    available: availablePeriods(records, p, anchorYmd),
    fakeDoneCaught,
    topAgent,
    topCrimes,
    rework,
    bestRework: rework.best,
    rank: { level: rankLevel },
    totals: {
      roasts: base.roasts,
      delivered: base.delivered,
      generated: base.generated,
      passes: base.passes,
      judged: base.judged,
      fakeDoneCaught,
      severitySum,
      charsSaved: base.charsSaved,
      minutesSaved: base.minutesSaved,
      reworkTotal: rework.total,
      reworkRecovered: rework.recovered,
      reworkPassRate: rework.passRate,
    },
  };
}