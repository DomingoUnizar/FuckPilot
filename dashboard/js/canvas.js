import { localize } from '../i18n/core.js';
import { SWEAR } from './i18n.js';
import { reportPeriod, reportKicker, reportHeadline, reportTopAgentLabelKey, reportQuip, reportPassRateText, reportRankText, reportSummaryLines, reportRangeLabel } from './report-view.js';
import { renderMomentCanvas } from './moment-styles.js';

export const SHARE_THEMES = {
  dark: { zh: '暗黑', en: 'Dark', es: 'Oscuro', 'es-ES': 'Oscuro', 'es-419': 'Oscuro' },
  terminal: { zh: '终端', en: 'Terminal', es: 'Terminal', 'es-ES': 'Terminal', 'es-419': 'Terminal' },
  poster: { zh: '海报', en: 'Poster', es: 'Póster', 'es-ES': 'Póster', 'es-419': 'Póster' },
};

export function shareThemeLabel(themeName, locale) {
  return localize(SHARE_THEMES[themeName] || SHARE_THEMES.dark, locale);
}

export const SHARE_CANVAS_THEMES = {
  dark: {
    outerBg: '#111113',
    cardBg: '#18181c',
    cardBorder: '#2b2b31',
    cardBorderWidth: 2,
    mono: false,
    brandColor: '#ffffff',
    subColor: '#9e9ea8',
    badgeBg: 'rgba(95, 211, 138, 0.14)',
    badgeBorder: 'rgba(95, 211, 138, 0.35)',
    badgeText: '#5fd38a',
    agentBg: '#222228',
    agentBorder: '#303039',
    agentWho: '#9e9ea8',
    agentText: '#f2f2f3',
    roastBg: '#261619',
    roastBorder: '#e5484d',
    roastWho: '#ff7b7f',
    roastText: '#ffffff',
    metricBg: '#202026',
    metricBorder: '#2c2c34',
    metricLabel: '#8d8d94',
    metricHot: '#e5484d',
    metricVal: '#ffffff',
    divider: '#2a2a32',
    footLeft: '#9e9ea8',
    footRight: '#6c6c73',
  },
  terminal: {
    outerBg: '#070b08',
    cardBg: '#0b120e',
    cardBorder: '#204a2e',
    cardBorderWidth: 2,
    mono: true,
    brandColor: '#3fb950',
    subColor: '#6e9c78',
    badgeBg: 'rgba(63, 185, 80, 0.14)',
    badgeBorder: 'rgba(63, 185, 80, 0.45)',
    badgeText: '#3fb950',
    agentBg: '#0f1812',
    agentBorder: '#1f3c28',
    agentWho: '#6e9c78',
    agentText: '#d7f5dd',
    roastBg: '#111d15',
    roastBorder: '#3fb950',
    roastWho: '#3fb950',
    roastText: '#e6ffed',
    metricBg: '#0f1812',
    metricBorder: '#1f3c28',
    metricLabel: '#6e9c78',
    metricHot: '#3fb950',
    metricVal: '#e6ffed',
    divider: '#1d3624',
    footLeft: '#6e9c78',
    footRight: '#4a7a56',
  },
  poster: {
    outerBg: '#120608',
    cardGradient: ['#350910', '#18080c', '#2c0a11'],
    cardBorder: '#e5484d',
    cardBorderWidth: 3,
    mono: false,
    brandColor: '#ffffff',
    subColor: '#e2a5a9',
    badgeBg: 'rgba(95, 211, 138, 0.16)',
    badgeBorder: 'rgba(95, 211, 138, 0.4)',
    badgeText: '#6de399',
    agentBg: 'rgba(255, 255, 255, 0.06)',
    agentBorder: 'rgba(255, 130, 135, 0.28)',
    agentWho: '#e2a5a9',
    agentText: '#fff2f3',
    roastBg: 'rgba(229, 72, 77, 0.24)',
    roastBorder: '#ff5f65',
    roastWho: '#ff9fa3',
    roastText: '#ffffff',
    metricBg: 'rgba(255, 255, 255, 0.06)',
    metricBorder: 'rgba(255, 120, 125, 0.26)',
    metricLabel: '#dba5a9',
    metricHot: '#ff6b70',
    metricVal: '#ffffff',
    divider: 'rgba(255, 120, 125, 0.24)',
    footLeft: '#dba5a9',
    footRight: '#b07b80',
  },
};

export function maskCanvasText(text, censor) {
  if (!censor) return String(text || '');
  return String(text || '').replace(SWEAR, (m) => '█'.repeat(Math.min(4, m.length)));
}

function makeRoundRect(ctx) {
  return (x, y, w, h, r, fill, stroke, lineWidth = 2) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lineWidth; ctx.stroke(); }
  };
}

function drawFlameMark(ctx, x, y, scale, strokeColor) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = 3.5;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke(new Path2D('M24 4.5c1.6 7.4 10.8 11.6 10.8 23.4 0 8-5.3 14.1-10.8 14.1S13.2 36.6 13.2 29.6c0-5.2 2.4-8.6 5.3-11.1.2 3.6 1.7 6.1 4.4 7.2-1.3-6.5-.5-13.6 1.1-21.2z'));
  ctx.stroke(new Path2D('M24 42c-3.3 0-5.6-2.6-5.6-5.9 0-3.4 2.4-5.4 4.4-7.9 1 2.9 3.8 4.5 5.4 6.9 1.6 2.6.4 6.9-4.2 6.9z'));
  ctx.restore();
}

export function wrapCanvasText(ctx, text, maxW, maxLines = 5) {
  const out = [];
  const paragraphs = String(text || '').split(/\r?\n/);
  for (const para of paragraphs) {
    if (out.length >= maxLines) break;
    if (!para) {
      out.push('');
      continue;
    }
    let cur = '';
    for (const part of para.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        if (cur) {
          if (ctx.measureText(cur + ' ').width <= maxW) cur += ' ';
          else {
            out.push(cur.trimEnd());
            cur = '';
            if (out.length >= maxLines) break;
          }
        }
        continue;
      }
      if (ctx.measureText(cur + part).width <= maxW) {
        cur += part;
      } else if (ctx.measureText(part).width <= maxW) {
        if (cur.trimEnd()) {
          out.push(cur.trimEnd());
          if (out.length >= maxLines) { cur = ''; break; }
        }
        cur = part;
      } else {
        for (const ch of part) {
          if (cur && ctx.measureText(cur + ch).width > maxW) {
            out.push(cur.trimEnd());
            cur = ch;
            if (out.length >= maxLines) { cur = ''; break; }
          } else {
            cur += ch;
          }
        }
        if (out.length >= maxLines) break;
      }
    }
    if (cur.trimEnd() && out.length < maxLines) out.push(cur.trimEnd());
  }
  return out.length ? out.slice(0, maxLines) : ['—'];
}

function parseYmdDate(ymd) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0) : new Date(ymd);
}

function drawCrownShape(ctx, x, y, s, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x, y + s);
  ctx.lineTo(x, y + s * 0.35);
  ctx.lineTo(x + s * 0.3, y + s * 0.62);
  ctx.lineTo(x + s * 0.5, y);
  ctx.lineTo(x + s * 0.7, y + s * 0.62);
  ctx.lineTo(x + s, y + s * 0.35);
  ctx.lineTo(x + s, y + s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function renderDailyReportCanvas(report, { state, t, num, formatDate, localDateStr, censor }) {
  const W = 1040;
  const M = 96;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const family = '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif';
  const font = (w, px, italic = false) => `${italic ? 'italic ' : ''}${w} ${px}px ${family}`;
  const wrap = (text, maxW, px, weight = 500, maxLines = 3, italic = false) => {
    ctx.font = font(weight, px, italic);
    return wrapCanvasText(ctx, text, maxW, maxLines);
  };
  const mask = (s) => maskCanvasText(String(s || ''), censor);
  const fit = (text, maxW) => {
    let s = String(text || '');
    if (ctx.measureText(s).width <= maxW) return s;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
    return `${s}…`;
  };

  const period = reportPeriod(report);
  const kicker = reportKicker(t, report);
  const headline = reportHeadline(t, report);
  const sub = `${reportRangeLabel(report, { formatDate })} · ${t('reportAutoStats')}`;
  const headlineLines = wrap(headline, W - M * 2, 58, 900, 2);
  const topAgent = report.topAgent || null;
  const topName = topAgent ? mask(topAgent.name) : '';
  const quip = topAgent ? reportQuip(t, report) : '';
  const quipLines = topAgent ? wrap(quip, W - M * 2, 36, 600, 2) : wrap(t('reportTopAgentEmpty'), W - M * 2, 28, 500, 2);
  const topSub = topAgent ? t('reportTopAgentSub', { r: num(topAgent.roasts), p: num(topAgent.pressure) }) : '';
  const best = report.bestRework || null;
  const bestQuoteLines = best ? wrap(mask(`${best.agentName}：「${best.roast}」`), W - M * 2, 24, 500, 2) : wrap(t('reportBestReworkEmpty'), W - M * 2, 24, 500, 2);
  const bestOutcome = best
    ? (best.recovered ? t('reportBestReworkRecovered', { n: num(Math.max(1, best.turnsToPass || 1)) }) : t('reportBestReworkUnresolved'))
    : '';
  const summaryLines = reportSummaryLines(t, report, { num, formatDate }).map((line) => wrap(mask(line), W - M * 2 - 28, 21, 500, 2));
  const summaryCount = summaryLines.reduce((n, lines) => n + lines.length, 0);

  const headStart = 178;
  let y = headStart;
  y += headlineLines.length * 70 + 22;
  const statsY = y;
  y += 300;
  const topY = y;
  y += 74 + 66 + quipLines.length * 46 + 46;
  const reworkY = y;
  y += 74 + bestQuoteLines.length * 34 + (best ? 48 : 0);
  const summaryY = y + 8;
  y = summaryY + 50 + summaryCount * 32;
  const footerY = y + 40;
  const H = footerY + 96;

  c.width = W * 2;
  c.height = H * 2;
  ctx.scale(2, 2);
  const roundRect = makeRoundRect(ctx);

  ctx.fillStyle = '#0d0d10';
  ctx.fillRect(0, 0, W, H);
  const grad = ctx.createLinearGradient(40, 40, W - 40, H - 40);
  grad.addColorStop(0, '#17171b');
  grad.addColorStop(1, '#101013');
  roundRect(36, 36, W - 72, H - 72, 36, grad, '#2b2b33', 2);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ff4d57';
  ctx.font = font(800, 23);
  ctx.fillText(mask(kicker), M, 108);

  ctx.fillStyle = '#ffffff';
  ctx.font = font(900, 58);
  headlineLines.forEach((line, i) => ctx.fillText(line, M, headStart + 42 + i * 70));

  ctx.fillStyle = '#9a9aa3';
  ctx.font = font(500, 23);
  ctx.fillText(mask(sub), M, headStart + headlineLines.length * 70 + 2);

  // 2 x 2 big stat grid, matching the Wrapped look
  const statCells = [
    [t('reportStatRoasts'), num(Number(report.roasts) || 0), '#ff5a60'],
    [t('reportStatFakeDone'), num(Number(report.fakeDoneCaught) || 0), '#f5b942'],
    [t('reportStatPassRate'), reportPassRateText(t, report), '#f5f5f7'],
    [t('reportStatRank'), reportRankText(report), '#ff5a60'],
  ];
  const colX = [M, 590];
  statCells.forEach(([label, value, color], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const sx = colX[col];
    const sy = statsY + row * 150;
    ctx.fillStyle = color;
    ctx.font = font(900, 68);
    ctx.fillText(fit(mask(value), 380), sx, sy + 66);
    ctx.fillStyle = '#a5a5ad';
    ctx.font = font(500, 25);
    ctx.fillText(fit(mask(label), 380), sx, sy + 108);
  });

  ctx.strokeStyle = '#2a2a32';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(M, topY - 26);
  ctx.lineTo(W - M, topY - 26);
  ctx.stroke();

  // Most blood-pressure-raising AI
  ctx.fillStyle = '#9a9aa3';
  ctx.font = font(600, 21);
  ctx.fillText(t(reportTopAgentLabelKey(report)), M, topY + 22);
  if (topAgent) {
    ctx.fillStyle = '#f5b942';
    ctx.font = font(900, 52);
    ctx.fillText(fit(topName, W - M * 2 - 74), M, topY + 86);
    ctx.font = font(900, 52);
    const nameW = Math.min(ctx.measureText(topName).width, W - M * 2 - 74);
    drawCrownShape(ctx, M + nameW + 16, topY + 44, 34, '#f5b942');
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = font(600, 36, true);
  quipLines.forEach((line, i) => ctx.fillText(line, M, topY + 74 + 56 + i * 46));
  if (topAgent) {
    ctx.fillStyle = '#8d8d95';
    ctx.font = font(500, 21);
    ctx.fillText(mask(topSub), M, topY + 74 + 66 + quipLines.length * 46 - 10);
  }

  ctx.beginPath();
  ctx.moveTo(M, reworkY - 24);
  ctx.lineTo(W - M, reworkY - 24);
  ctx.stroke();

  // Best rework
  ctx.fillStyle = '#9a9aa3';
  ctx.font = font(600, 21);
  ctx.fillText(t('reportBestReworkLabel'), M, reworkY + 22);
  ctx.fillStyle = '#f2f2f4';
  ctx.font = font(500, 24);
  bestQuoteLines.forEach((line, i) => ctx.fillText(line, M, reworkY + 66 + i * 34));
  if (best) {
    const ok = Boolean(best.recovered);
    ctx.fillStyle = ok ? '#5fd38a' : '#f5b942';
    ctx.font = font(700, 21);
    ctx.fillText(`● ${bestOutcome}`, M, reworkY + 66 + bestQuoteLines.length * 34 + 12);
  }

  // Auto-generated summary
  ctx.fillStyle = '#9a9aa3';
  ctx.font = font(600, 21);
  ctx.fillText(t('reportSummaryTitle'), M, summaryY + 22);
  let sy = summaryY + 58;
  ctx.font = font(500, 21);
  ctx.fillStyle = '#c9c9d1';
  for (const lines of summaryLines) {
    for (const line of lines) {
      ctx.fillStyle = '#ff5a60';
      ctx.fillText('·', M, sy);
      ctx.fillStyle = '#c9c9d1';
      ctx.fillText(line, M + 24, sy);
      sy += 32;
    }
  }

  ctx.strokeStyle = '#2a2a32';
  ctx.beginPath();
  ctx.moveTo(M, footerY);
  ctx.lineTo(W - M, footerY);
  ctx.stroke();
  ctx.fillStyle = '#9a9aa3';
  ctx.font = font(600, 23);
  ctx.fillText(t(reportPeriod(report) === 'day' ? 'reportFooter' : 'reportFooterLong'), M, footerY + 46);
  ctx.fillStyle = '#6d6d75';
  ctx.font = font(500, 19);
  ctx.textAlign = 'right';
  ctx.fillText('fuckpilot.todomingo.company', W - M, footerY + 46);
  ctx.textAlign = 'left';
  return c;
}

export function renderShareCardCanvas(card, themeName, opts) {
  return renderMomentCanvas(card, { ...opts, theme: themeName });
}

export function renderBoardShareCanvas(state, { t, num, crimeName, slogan }) {
  const s = state.stats;
  const best = s.best;
  const W = 900;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = (w, px) => `${w} ${px}px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", sans-serif`;
  const wrap = (text, max, px) => {
    ctx.font = font(500, px);
    return wrapCanvasText(ctx, text, max, 7);
  };
  const quote = best?.roast ? wrap(best.roast, W - 200, 32) : [];
  const H = 640 + quote.length * 48;
  c.width = W * 2;
  c.height = H * 2;
  ctx.scale(2, 2);
  ctx.fillStyle = '#f2f2f4';
  ctx.fillRect(0, 0, W, H);
  const roundRect = makeRoundRect(ctx);
  roundRect(40, 40, W - 80, H - 80, 40, '#ffffff');
  drawFlameMark(ctx, 88, 84, 1.25, '#e5484d');
  ctx.fillStyle = '#111113';
  ctx.font = font(800, 52);
  ctx.fillText('FuckPilot', 170, 140);
  ctx.fillStyle = '#8a8a90';
  ctx.font = font(500, 24);
  ctx.fillText(slogan || t('shareFooterSlogan'), 172, 180);
  const stats = [
    [t('statToday'), num(s.today.delivered), '#e5484d'],
    [t('boardTotalRoasts'), num(s.totals.delivered), '#111113'],
    [t('statTyped'), num(s.totals.charsSaved), '#111113'],
  ];
  stats.forEach(([label, value, color], i) => {
    const x = 100 + i * 250;
    ctx.fillStyle = '#8a8a90';
    ctx.font = font(500, 24);
    ctx.fillText(label, x, 270, 235);
    ctx.fillStyle = color;
    ctx.font = font(800, 64);
    ctx.fillText(value, x, 345);
  });
  if (best) {
    roundRect(90, 390, W - 180, 90 + quote.length * 48, 28, '#f3f3f5');
    ctx.fillStyle = '#8a8a90';
    ctx.font = font(500, 22);
    ctx.fillText(`${best.agent} · ${(best.crimes || []).map(crimeName).join(' + ')}`, 120, 432);
    ctx.fillStyle = '#111113';
    ctx.font = font(500, 32);
    quote.forEach((l, i) => ctx.fillText(l, 120, 482 + i * 48));
  }
  ctx.fillStyle = '#8a8a90';
  ctx.font = font(500, 22);
  ctx.fillText(`${t('footer')} · github.com/DomingoUnizar/FuckPilot`, 100, H - 80);
  return c;
}

export function renderMetaShareCardCanvas(card, themeName, { censor, t, pick, num }) {
  const th = SHARE_CANVAS_THEMES[themeName] || SHARE_CANVAS_THEMES.dark;
  const W = 1040;
  const M = 92;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const family = th.mono
    ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'
    : '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif';
  const font = (w, px, italic = false) => `${italic ? 'italic ' : ''}${w} ${px}px ${family}`;
  const wrap = (text, maxW, px, weight = 500, maxLines = 5, italic = false) => {
    ctx.font = font(weight, px, italic);
    return wrapCanvasText(ctx, text, maxW, maxLines);
  };
  const mask = (s) => maskCanvasText(String(s || ''), censor);
  const fit = (text, maxW) => {
    let s = String(text || '');
    if (ctx.measureText(s).width <= maxW) return s;
    while (s.length > 1 && ctx.measureText(`${s}…`).width > maxW) s = s.slice(0, -1);
    return `${s}…`;
  };

  const VERDICT_KEYS = { upheld: 'metaVerdictUpheld', partial: 'metaVerdictPartial', overturned: 'metaVerdictOverturned' };
  const VERDICT_COLORS = { upheld: '#5fd38a', partial: '#f5b942', overturned: '#ff6b70' };
  const TYPE_KEYS = {
    misjudgment: 'metaTypeMisjudgment',
    insufficient_evidence: 'metaTypeInsufficientEvidence',
    over_intervention: 'metaTypeOverIntervention',
    wasted_rework: 'metaTypeWastedRework',
    rule_conflict: 'metaTypeRuleConflict',
  };
  const verdict = VERDICT_KEYS[card.verdict] ? card.verdict : 'upheld';
  const vColor = VERDICT_COLORS[verdict];
  const score = Math.max(0, Math.min(100, Math.round(Number(card.score) || 0)));
  const bandKey = score <= 20 ? 'metaBandClean' : score <= 45 ? 'metaBandMild' : score <= 70 ? 'metaBandBad' : 'metaBandWild';
  const metaAccent = th.mono ? th.badgeText : '#f5b942';
  const metaBg = th.mono ? '#0f1812' : 'rgba(245, 185, 66, 0.10)';

  const headlineLines = wrap(mask(card.headline || t(VERDICT_KEYS[verdict])), W - M * 2, 40, 900, 2);
  const origWho = `${t('metaOriginalWho')}${card.target?.tag ? ` · ${card.target.tag}` : ''}${card.target?.agentName ? ` · ${card.target.agentName}` : ''}`;
  const targetRoastLines = card.target?.roast ? wrap(mask(card.target.roast), W - M * 2 - 56, 24, 500, 4) : [];
  const targetClaimLines = card.target?.claim ? wrap(mask(card.target.claim), W - M * 2 - 56, 19, 400, 2) : [];
  const auditorLine = t('metaAuditorLine', { provider: card.auditorName || '—', model: card.auditorModel || '—' });
  const roastLines = wrap(mask(card.roast || ''), W - M * 2 - 56, 30, 700, 6);
  const problems = Array.isArray(card.problems) ? card.problems.slice(0, 3) : [];
  ctx.font = font(700, 22);
  const problemLines = problems.map((p) => fit(`[${t(TYPE_KEYS[p.type] || 'metaTypeMisjudgment')}] ${mask(p.title || '')}`, W - M * 2 - 74));
  const noProblemLines = problems.length ? [] : wrap(t('metaNoProblems'), W - M * 2 - 56, 22, 500, 2);
  const rewriteLines = card.rewrite ? wrap(mask(`${t('metaRewriteLabel')}: ${card.rewrite}`), W - M * 2 - 56, 21, 500, 3) : [];

  const headStart = 182;
  const stampY = headStart + headlineLines.length * 52 + 16;
  const origH = 60 + targetRoastLines.length * 34 + (targetClaimLines.length ? 12 + targetClaimLines.length * 26 : 0) + 14;
  const targetY = stampY + 116 + 18;
  const metaY = targetY + origH + 16;
  const metaH = 64 + roastLines.length * 42 + 22;
  const probY = metaY + metaH + 16;
  const probContentH = problems.length ? problems.length * 34 : noProblemLines.length * 30;
  const probH = 56 + probContentH + 14 + (rewriteLines.length ? rewriteLines.length * 30 + 10 : 0);
  const footerY = probY + probH + 26;
  const H = footerY + 98;

  c.width = W * 2;
  c.height = H * 2;
  ctx.scale(2, 2);
  const roundRect = makeRoundRect(ctx);

  ctx.fillStyle = th.outerBg;
  ctx.fillRect(0, 0, W, H);
  let cardFill = th.cardBg;
  if (th.cardGradient) {
    const grad = ctx.createLinearGradient(40, 40, W - 40, H - 40);
    grad.addColorStop(0, th.cardGradient[0]);
    grad.addColorStop(0.54, th.cardGradient[1]);
    grad.addColorStop(1, th.cardGradient[2]);
    cardFill = grad;
  }
  roundRect(36, 36, W - 72, H - 72, 32, cardFill, th.cardBorder, th.cardBorderWidth);

  drawFlameMark(ctx, 86, 78, 1.05, th.mono ? '#3fb950' : '#e5484d');
  ctx.textAlign = 'left';
  ctx.fillStyle = th.brandColor;
  ctx.font = font(800, 32);
  ctx.fillText(th.mono ? '> FuckPilot' : 'FuckPilot', 152, 110);
  ctx.fillStyle = th.subColor;
  ctx.font = font(500, 19);
  ctx.fillText(fit(mask(t('metaShareBrandSub', { tag: card.tag || 'M-0001' })), 560), 152, 139);

  const badgeText = t('shareRedactedPill');
  ctx.font = font(700, 17);
  const badgeW = ctx.measureText(badgeText).width + 30;
  roundRect(W - M - badgeW, 82, badgeW, 36, 18, th.badgeBg, th.badgeBorder, 1.5);
  ctx.fillStyle = th.badgeText;
  ctx.fillText(badgeText, W - M - badgeW + 15, 106);

  ctx.fillStyle = th.brandColor === '#3fb950' ? '#e6ffed' : '#ffffff';
  ctx.font = font(900, 40);
  headlineLines.forEach((line, i) => ctx.fillText(line, M, headStart + 36 + i * 52));

  // Verdict stamp + absurdity score
  const stampW = 360;
  roundRect(M, stampY, stampW, 100, 20, 'rgba(255,255,255,0.04)', vColor, 2.5);
  ctx.fillStyle = vColor;
  ctx.font = font(900, 42);
  ctx.fillText(fit(t(VERDICT_KEYS[verdict]), stampW - 44), M + 24, stampY + 62);
  ctx.fillStyle = th.subColor;
  ctx.font = font(500, 18);
  ctx.fillText(fit(mask(t(bandKey)), stampW - 44), M + 24, stampY + 88);

  const scoreX = M + stampW + 18;
  const scoreW = W - M - scoreX;
  roundRect(scoreX, stampY, scoreW, 100, 20, th.metricBg, th.metricBorder, 1.5);
  ctx.fillStyle = th.metricLabel;
  ctx.font = font(500, 18);
  ctx.fillText(t('metaScoreLabel'), scoreX + 24, stampY + 32);
  ctx.fillStyle = vColor;
  ctx.font = font(900, 40);
  ctx.fillText(`${score}/100`, scoreX + 24, stampY + 82);
  // meter
  const meterX = scoreX + 204;
  const meterW = Math.max(60, scoreW - 228);
  roundRect(meterX, stampY + 58, meterW, 16, 8, 'rgba(255,255,255,0.10)');
  roundRect(meterX, stampY + 58, Math.max(14, Math.round((score / 100) * meterW)), 16, 8, vColor);

  // Original FuckPilot roast (what is on trial)
  roundRect(M, targetY, W - M * 2, origH, 20, th.agentBg, th.agentBorder, 1.5);
  ctx.fillStyle = th.agentWho;
  ctx.font = font(600, 18);
  ctx.fillText(fit(mask(origWho), W - M * 2 - 56), M + 28, targetY + 36);
  ctx.fillStyle = th.agentText;
  ctx.font = font(500, 24);
  targetRoastLines.forEach((line, i) => ctx.fillText(line, M + 28, targetY + 72 + i * 34));
  if (targetClaimLines.length) {
    const cy0 = targetY + 60 + targetRoastLines.length * 34;
    ctx.fillStyle = th.subColor;
    ctx.font = font(400, 19);
    ctx.fillText(`${t('metaTargetAiSaid')}: ${targetClaimLines[0]}`, M + 28, cy0 + 28);
    targetClaimLines.slice(1).forEach((line, i) => ctx.fillText(line, M + 28, cy0 + 56 + i * 26));
  }

  // Auditor's roast
  roundRect(M, metaY, W - M * 2, metaH, 20, metaBg, metaAccent, 2.5);
  ctx.fillStyle = metaAccent;
  ctx.font = font(700, 19);
  ctx.fillText(t('metaRoastWho'), M + 28, metaY + 36);
  ctx.fillStyle = th.subColor;
  ctx.font = font(500, 17);
  ctx.textAlign = 'right';
  ctx.fillText(fit(mask(auditorLine), 460), W - M - 28, metaY + 36);
  ctx.textAlign = 'left';
  ctx.fillStyle = th.roastText;
  ctx.font = font(700, 30);
  roastLines.forEach((line, i) => ctx.fillText(line, M + 28, metaY + 78 + i * 42));

  // Problems with receipts
  roundRect(M, probY, W - M * 2, probH, 20, th.metricBg, th.metricBorder, 1.5);
  ctx.fillStyle = th.metricLabel;
  ctx.font = font(600, 18);
  ctx.fillText(t('metaProblemsTitle'), M + 28, probY + 34);
  if (problems.length) {
    let py = probY + 66;
    for (const line of problemLines) {
      ctx.fillStyle = '#ff6b70';
      ctx.beginPath();
      ctx.arc(M + 36, py - 7, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = th.metricVal;
      ctx.font = font(700, 22);
      ctx.fillText(line, M + 52, py);
      py += 34;
    }
    if (rewriteLines.length) {
      ctx.fillStyle = metaAccent;
      ctx.font = font(500, 21);
      rewriteLines.forEach((line, i) => ctx.fillText(line, M + 28, py + 22 + i * 30));
    }
  } else {
    ctx.fillStyle = th.metricVal;
    ctx.font = font(500, 22);
    noProblemLines.forEach((line, i) => ctx.fillText(line, M + 28, probY + 66 + i * 30));
  }

  ctx.strokeStyle = th.divider;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(M, footerY);
  ctx.lineTo(W - M, footerY);
  ctx.stroke();
  ctx.fillStyle = th.footLeft;
  ctx.font = font(600, 19);
  ctx.fillText(t('shareFooterSlogan'), M, footerY + 42);
  ctx.textAlign = 'right';
  ctx.fillStyle = th.footRight;
  ctx.font = font(500, 18);
  ctx.fillText('github.com/DomingoUnizar/FuckPilot', W - M, footerY + 42);
  ctx.textAlign = 'left';
  return c;
}

export function downloadBlob(blob, filename) {
  if (!blob) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function downloadCanvasPng(canvas, filename) {
  canvas.toBlob((blob) => downloadBlob(blob, filename), 'image/png');
}

export async function copyCanvasPng(canvas) {
  try {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    if (!blob || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') {
      return false;
    }
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    return true;
  } catch {
    return false;
  }
}

export async function copyTextToClipboard(text) {
  try {
    if (!navigator.clipboard?.writeText) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
