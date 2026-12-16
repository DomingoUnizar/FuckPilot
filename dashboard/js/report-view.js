// Shared presentation helpers for the "AI 受气报告" (day / week / month / year Wrapped).
// Used by the dashboard card, the share canvas and the copy-text action so all three agree.
export const REPORT_PERIODS = ['day', 'week', 'month', 'year'];

export function reportPeriod(report) {
  const p = report?.period;
  return REPORT_PERIODS.includes(p) ? p : 'day';
}

const KICKER_KEYS = {
  day: 'reportKickerDaily',
  week: 'reportKickerWeekly',
  month: 'reportKickerMonthly',
  year: 'reportKickerWrapped',
};

export function reportKicker(t, report) {
  const period = reportPeriod(report);
  const key = report?.periodKey || (report?.range?.key || '') || (period === 'day' ? report?.date || '' : '');
  const text = t(KICKER_KEYS[period], { key });
  return key ? text : text.replace(/\s*\/\s*$/, '');
}

const HEADLINE_SUFFIX = { day: 'Day', week: 'Week', month: 'Month', year: 'Year' };

export function reportHeadline(t, report) {
  const period = reportPeriod(report);
  const suffix = HEADLINE_SUFFIX[period];
  const empty = !(Number(report?.roasts) > 0);
  return t((empty ? 'reportHeadlineEmpty' : 'reportHeadline') + suffix);
}

export function reportTopAgentLabelKey(report) {
  return reportPeriod(report) === 'day' ? 'reportTopAgentLabelDay' : 'reportTopAgentLabel';
}

const QUIP_KEYS = {
  fake_done: 'reportQuipFakeDone',
  repeat: 'reportQuipRepeat',
  stubborn: 'reportQuipStubborn',
  lazy: 'reportQuipLazy',
  blame_shift: 'reportQuipBlameShift',
  perfunctory: 'reportQuipPerfunctory',
  refusal: 'reportQuipRefusal',
  scope_creep: 'reportQuipScopeCreep',
  sycophancy: 'reportQuipSycophancy',
  dumb: 'reportQuipDumb',
  hallucination: 'reportQuipHallucination',
};

export function reportQuip(t, report) {
  const top = report?.topAgent;
  if (!top) return '';
  const key = QUIP_KEYS[top.quipKey] || (QUIP_KEYS[top.topCrime] || 'reportQuipDefault');
  return t(key);
}

export function reportPassRateText(t, report) {
  const rate = report?.rework?.passRate;
  if (rate === null || rate === undefined || !Number.isFinite(Number(rate))) return t('reportNoRate');
  return `${Math.round(Number(rate))}%`;
}

export function reportRankText(report) {
  const level = Math.min(99, Math.max(0, Math.round(Number(report?.rank?.level) || 0)));
  return `Lv.${String(level).padStart(2, '0')}`;
}

export function shortRoast(text, max = 90) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

export function reportSummaryLines(t, report, { num, formatDate } = {}) {
  const n = (v) => (typeof num === 'function' ? num(Number(v) || 0) : String(Number(v) || 0));
  const total = Number(report?.roasts) || 0;
  const judged = Number(report?.judged) || 0;
  if (total <= 0 && judged <= 0) return [t('reportSummaryNoActivity')];
  const lines = [];
  lines.push(t('reportSummaryRoasts', { n: n(total), f: n(report?.fakeDoneCaught) }));
  const top = report?.topAgent;
  if (top) lines.push(t('reportSummaryTopAgent', { agent: top.name, pct: Math.round(Number(top.sharePct) || 0) }));
  const rework = report?.rework;
  const rate = rework?.passRate;
  if (rework && Number(rework.total) > 0 && rate !== null && rate !== undefined) {
    lines.push(t('reportSummaryReworkRate', { rate: Math.round(Number(rate)) }));
    const best = report?.bestRework;
    if (best && best.recovered) {
      lines.push(t('reportSummaryBestRework', {
        agent: best.agentName,
        roast: shortRoast(best.roast, 48),
        n: Math.max(1, Math.round(Number(best.turnsToPass) || 1)),
      }));
    }
  } else {
    lines.push(t('reportSummaryReworkNone'));
  }
  return lines;
}

export function reportShareText(t, report, { num, formatDate } = {}) {
  const n = (v) => (typeof num === 'function' ? num(Number(v) || 0) : String(Number(v) || 0));
  const lines = [
    reportKicker(t, report),
    reportHeadline(t, report),
    `🔥 ${t('reportStatRoasts')}: ${n(report?.roasts)} · ${t('reportStatFakeDone')}: ${n(report?.fakeDoneCaught)} · ${t('reportStatPassRate')}: ${reportPassRateText(t, report)} · ${reportRankText(report)}`,
  ];
  if (report?.topAgent) {
    lines.push(`👑 ${t(reportTopAgentLabelKey(report))}: ${report.topAgent.name} ${reportQuip(t, report)}`);
  }
  const best = report?.bestRework;
  if (best?.roast) {
    lines.push(`🛠️ ${t('reportBestReworkLabel')}: ${best.agentName}「${shortRoast(best.roast, 60)}」${best.recovered ? ` · ${t('reportBestReworkRecovered', { n: Math.max(1, Math.round(Number(best.turnsToPass) || 1)) })}` : ` · ${t('reportBestReworkUnresolved')}`}`);
  }
  for (const line of reportSummaryLines(t, report, { num, formatDate })) lines.push(`· ${line}`);
  lines.push('fuckpilot.todomingo.company');
  return lines.join('\n');
}

export function reportRangeLabel(report, { formatDate } = {}) {
  const start = report?.range?.start || report?.date || '';
  const end = report?.range?.end || start;
  const parse = (ymd) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : new Date(ymd);
  };
  const fmt = (ymd, opt) => (typeof formatDate === 'function' ? formatDate(parse(ymd), opt) : String(ymd || ''));
  const period = reportPeriod(report);
  if (period === 'day') return fmt(start, { dateStyle: 'medium' });
  if (period === 'week') return `${fmt(start, { month: 'short', day: 'numeric' })} – ${fmt(end, { month: 'short', day: 'numeric' })}`;
  if (period === 'month') return fmt(start, { year: 'numeric', month: 'long' });
  return String(start).slice(0, 4);
}