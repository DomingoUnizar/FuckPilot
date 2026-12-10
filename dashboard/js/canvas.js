import { localize } from '../i18n/core.js';
import { SWEAR } from './i18n.js';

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

export function renderDailyReportCanvas(report, { state, t, num, formatDate, localDateStr }) {
  const W = 1040;
  const agents = (Array.isArray(report.agents) ? report.agents : []).slice(0, 10);
  const rowH = 54;
  const barsTop = 426;
  const barsBottom = agents.length ? barsTop + agents.length * rowH : barsTop + 64;
  const H = Math.max(620, barsBottom + 176);

  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);

  const font = (w, px) => `${w} ${px}px -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif`;
  const roundRect = makeRoundRect(ctx);
  const fitText = (text, maxW) => {
    const s = String(text || '');
    if (ctx.measureText(s).width <= maxW) return s;
    let out = s;
    while (out.length > 1 && ctx.measureText(out + '…').width > maxW) out = out.slice(0, -1);
    return out + '…';
  };

  ctx.fillStyle = '#111113';
  ctx.fillRect(0, 0, W, H);
  roundRect(40, 40, W - 80, H - 80, 32, '#18181c', '#2b2b31');

  const todayStr = state?.dailyReport?.date || localDateStr(state?.now);
  const isToday = report.date === todayStr;
  const displayDate = formatDate ? formatDate(parseYmdDate(report.date), { dateStyle: 'medium' }) : report.date;
  const heading = isToday ? t('reportHeadingToday') : t('reportHeadingDate', { d: displayDate });
  const sub = report.roasts > 0 ? `${displayDate} · ${t('reportRealStats')}` : `${displayDate} · ${t('reportEmptySub')}`;

  ctx.fillStyle = '#f2f2f3';
  ctx.font = font(800, 38);
  ctx.fillText(heading, 96, 118);

  ctx.fillStyle = '#8d8d94';
  ctx.font = font(500, 22);
  ctx.fillText(sub, 96, 156);

  ctx.fillStyle = '#8d8d94';
  ctx.font = font(500, 22);
  ctx.fillText(t('reportRoastsLabel'), 96, 226);
  ctx.fillText(t('reportCharsLabel'), 520, 226);

  ctx.fillStyle = '#e5484d';
  ctx.font = font(800, 58);
  ctx.fillText(t('reportRoastsVal', { n: num(report.roasts) }), 96, 294);

  ctx.fillStyle = '#f2f2f3';
  ctx.fillText(t('reportCharsVal', { c: num(report.charsSaved) }), 520, 294);

  ctx.strokeStyle = '#26262c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, 336);
  ctx.lineTo(W - 96, 336);
  ctx.stroke();

  ctx.fillStyle = '#f2f2f3';
  ctx.font = font(700, 26);
  ctx.fillText(isToday ? t('reportBoardToday') : t('reportBoardDate'), 96, 388);

  if (agents.length) {
    const maxRoasts = Math.max(1, ...agents.map((a) => Number(a.roasts) || 0));
    const trackX = 356;
    const trackW = 492;
    const trackH = 22;
    agents.forEach((a, i) => {
      const ry = barsTop + i * rowH;
      const count = Number(a.roasts) || 0;
      ctx.fillStyle = '#f2f2f3';
      ctx.font = font(600, 22);
      ctx.textAlign = 'left';
      ctx.fillText(fitText(a.name, 240), 96, ry + 24);

      roundRect(trackX, ry + 6, trackW, trackH, 11, '#24242a');
      if (count > 0) {
        const fillW = Math.max(22, Math.round((count / maxRoasts) * trackW));
        roundRect(trackX, ry + 6, fillW, trackH, 11, '#e5484d');
      }

      ctx.fillStyle = '#f2f2f3';
      ctx.font = font(700, 24);
      ctx.textAlign = 'right';
      ctx.fillText(num(count), W - 96, ry + 24);
    });
    ctx.textAlign = 'left';
  } else {
    ctx.fillStyle = '#8d8d94';
    ctx.font = font(500, 22);
    ctx.fillText(t('reportEmptyAgents'), 96, barsTop + 34);
  }

  ctx.strokeStyle = '#26262c';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(96, barsBottom + 24);
  ctx.lineTo(W - 96, barsBottom + 24);
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#c4c4cc';
  ctx.font = font(600, 24);
  ctx.fillText(t('reportFooter'), W / 2, barsBottom + 76);

  ctx.fillStyle = '#6c6c73';
  ctx.font = font(500, 18);
  ctx.fillText('github.com/DomingoUnizar/FuckPilot', W / 2, barsBottom + 114);
  ctx.textAlign = 'left';
  return c;
}

export function renderShareCardCanvas(card, themeName, { censor, t, pick, num }) {
  const th = SHARE_CANVAS_THEMES[themeName] || SHARE_CANVAS_THEMES.dark;
  const W = 1040;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const family = th.mono
    ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace'
    : '-apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", sans-serif';
  const font = (w, px) => `${w} ${px}px ${family}`;
  const wrap = (text, maxW, px, weight = 500, maxLines = 5) => {
    ctx.font = font(weight, px);
    return wrapCanvasText(ctx, text, maxW, maxLines);
  };

  const agentLines = wrap(maskCanvasText(card.agentQuote || t('shareNoQuote'), censor), W - 240, 26, 500, 4);
  const roastLines = wrap(maskCanvasText(card.roast || '', censor), W - 240, 28, 700, 5);
  const agentBoxH = 68 + agentLines.length * 38;
  const roastBoxH = 68 + roastLines.length * 40;
  const metricsY = 200 + agentBoxH + 20 + roastBoxH + 24;
  const H = metricsY + 118 + 112;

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
  roundRect(40, 40, W - 80, H - 80, 32, cardFill, th.cardBorder, th.cardBorderWidth);

  drawFlameMark(ctx, 92, 84, 1.15, th.mono ? '#3fb950' : '#e5484d');

  ctx.fillStyle = th.brandColor;
  ctx.font = font(800, 34);
  ctx.fillText(th.mono ? '> FuckPilot' : 'FuckPilot', 162, 118);

  ctx.fillStyle = th.subColor;
  ctx.font = font(500, 20);
  ctx.fillText(t('shareMoment', { tag: card.tag || '#0001' }), 162, 148);

  const badgeText = t('shareRedactedPill');
  ctx.font = font(700, 18);
  const badgeW = ctx.measureText(badgeText).width + 32;
  roundRect(W - 92 - badgeW, 92, badgeW, 38, 19, th.badgeBg, th.badgeBorder, 1.5);
  ctx.fillStyle = th.badgeText;
  ctx.fillText(badgeText, W - 92 - badgeW + 16, 117);

  const agentY = 196;
  roundRect(92, agentY, W - 184, agentBoxH, 20, th.agentBg, th.agentBorder, 1.5);
  ctx.fillStyle = th.agentWho;
  ctx.font = font(700, 19);
  ctx.fillText(card.agentName || 'AI', 120, agentY + 34);
  ctx.fillStyle = th.agentText;
  ctx.font = font(500, 26);
  agentLines.forEach((line, i) => ctx.fillText(line, 120, agentY + 72 + i * 38));

  const roastY = agentY + agentBoxH + 20;
  roundRect(92, roastY, W - 184, roastBoxH, 20, th.roastBg, th.roastBorder, 2.5);
  ctx.fillStyle = th.roastWho;
  ctx.font = font(700, 19);
  ctx.fillText(th.mono ? '$ fuckpilot --roast' : 'FuckPilot', 120, roastY + 34);
  ctx.fillStyle = th.roastText;
  ctx.font = font(700, 28);
  roastLines.forEach((line, i) => ctx.fillText(line, 120, roastY + 74 + i * 40));

  const boxW = (W - 204) / 2;
  const wasted = card.wastedLabel ? pick(card.wastedLabel) : t('shareWastedMinutes', { n: num(card.wastedMinutes || 1) });
  roundRect(92, metricsY, boxW, 102, 18, th.metricBg, th.metricBorder, 1.5);
  ctx.fillStyle = th.metricLabel;
  ctx.font = font(500, 18);
  ctx.fillText(t('shareWastedLabel'), 118, metricsY + 36);
  ctx.fillStyle = th.metricHot;
  ctx.font = font(800, 34);
  ctx.fillText(wasted, 118, metricsY + 80);

  roundRect(92 + boxW + 20, metricsY, boxW, 102, 18, th.metricBg, th.metricBorder, 1.5);
  ctx.fillStyle = th.metricLabel;
  ctx.font = font(500, 18);
  ctx.fillText(t('shareTypedLabel'), 118 + boxW + 20, metricsY + 36);
  ctx.fillStyle = th.metricVal;
  ctx.font = font(800, 34);
  ctx.fillText(t('shareTypedVal'), 118 + boxW + 20, metricsY + 80);

  ctx.strokeStyle = th.divider;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(92, H - 108);
  ctx.lineTo(W - 92, H - 108);
  ctx.stroke();

  ctx.fillStyle = th.footLeft;
  ctx.font = font(600, 19);
  ctx.fillText(t('shareFooterSlogan'), 92, H - 68);
  ctx.textAlign = 'right';
  ctx.fillStyle = th.footRight;
  ctx.font = font(500, 18);
  ctx.fillText('github.com/DomingoUnizar/FuckPilot', W - 92, H - 68);
  ctx.textAlign = 'left';

  return c;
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
