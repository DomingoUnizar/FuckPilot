// Satirical front-page newspaper template: masthead, multi-column typography, halftone photo and stats.
import {
  DISPLAY_FONT, MONO_FONT, BODY_FONT,
  makeCanvas, makeRng, rr, wrapFit, wrapFitBox, fitText,
  drawRobot, drawHalftone, drawBarcode, drawPaperNoise, drawPaperStains, drawStar,
  formatRecordDate, clamp,
} from './moment-kit.js';

const NEWS_BLACK = '"Playfair Display", "Bodoni MT", Didot, Georgia, "Times New Roman", "Songti SC", "SimSun", serif';
const NEWS_SERIF = 'Georgia, "Times New Roman", "Noto Serif", "Songti SC", "SimSun", serif';

const TONES = [
  { paper: '#f3ead7', dark: '#e5d6b8', ink: '#17130f', sub: '#5b5043', red: '#a11c17', tint: '#eee0c5', halftone: 'rgba(40,28,16,0.22)' },
  { paper: '#ecebe2', dark: '#d9d7ca', ink: '#14161a', sub: '#565c64', red: '#a1261d', tint: '#e1dfd4', halftone: 'rgba(24,28,34,0.2)' },
  { paper: '#f1e2cd', dark: '#e1c9a3', ink: '#1c120a', sub: '#6b5238', red: '#b42216', tint: '#ebd5b0', halftone: 'rgba(56,32,12,0.24)' },
];

function paperBackground(ctx, W, H, tone, variant, seed) {
  ctx.fillStyle = tone.paper;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = tone.dark;
  ctx.globalAlpha = 0.45;
  ctx.fillRect(0, 0, W, 28);
  ctx.fillRect(0, H - 28, W, 28);
  ctx.fillRect(0, 0, 28, H);
  ctx.fillRect(W - 28, 0, 28, H);
  ctx.globalAlpha = 1;
  drawPaperNoise(ctx, 0, 0, W, H, tone.ink, { count: 680, seed: seed + variant * 13, alpha: 0.085, fibers: 40 });
  drawPaperStains(ctx, 0, 0, W, H, tone.dark, { seed: seed + 5, count: 11, alpha: 0.16 });
  // outer editorial rules
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, W - 40, H - 40);
  ctx.lineWidth = 0.8;
  ctx.strokeRect(26, 26, W - 52, H - 52);
}

function drawMasthead(ctx, x, y, w, c, tone, t, { px = 56 } = {}) {
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, y, w, 5);
  const folioY = y + 25;
  ctx.font = `700 12.5px ${MONO_FONT}`;
  ctx.fillStyle = tone.sub;
  ctx.textAlign = 'left';
  ctx.fillText(t('shareNewsEdition').toUpperCase(), x, folioY);
  ctx.textAlign = 'center';
  ctx.fillText(`${formatRecordDate(c.ts)} · ${c.realBadge}`, x + w / 2, folioY, w * 0.46);
  ctx.textAlign = 'right';
  ctx.fillStyle = tone.red;
  ctx.fillText(`${c.tag} · ${t('shareNewsDesk').toUpperCase()}`, x + w, folioY, w * 0.3);
  ctx.textAlign = 'left';

  const mastY = y + 25 + px * 0.86 + 8;
  ctx.font = `900 ${px}px ${NEWS_BLACK}`;
  ctx.fillStyle = tone.ink;
  ctx.textAlign = 'center';
  ctx.fillText(t('shareNewsMasthead'), x + w / 2, mastY, w - 8);
  ctx.textAlign = 'left';
  const ruleY = mastY + 15;
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, ruleY, w, 3);
  ctx.fillRect(x, ruleY + 6, w, 1);
  return ruleY + 12 - y;
}

function drawNewsFooter(ctx, x, y, w, c, tone, t) {
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, y, w, 1.5);
  ctx.font = `700 11px ${MONO_FONT}`;
  ctx.fillStyle = tone.sub;
  ctx.textAlign = 'left';
  ctx.fillText(`FuckPilot · github.com/DomingoUnizar/FuckPilot`, x, y + 17, w * 0.52);
  ctx.textAlign = 'right';
  ctx.fillStyle = tone.red;
  ctx.fillText(`${c.redactChip} · ${t('shareCanvasRealBadge')}`, x + w, y + 17, w * 0.42);
  ctx.textAlign = 'left';
}

function layoutHeadline(ctx, text, w, { sizes, maxLines, preferSingle = false }) {
  const src = String(text || '').toUpperCase();
  if (preferSingle) {
    for (const size of sizes) {
      const single = wrapFit(ctx, src, w, 900, [size], maxLines, NEWS_BLACK, 1.04);
      if (single.px === size && !single.lines.some((l) => l.includes('…')) && single.lines.length === 1) return single;
    }
  }
  let fallback = null;
  for (const size of sizes) {
    const fit = wrapFit(ctx, src, w, 900, [size], maxLines, NEWS_BLACK, 1.04);
    if (fit.px !== size || fit.lines.some((l) => l.includes('…'))) continue;
    if (!fallback) fallback = fit;
    const last = String(fit.lines[fit.lines.length - 1] || '').trim();
    if (fit.lines.length === 1 || last.length > 2) return fit;
  }
  return fallback || wrapFit(ctx, src, w, 900, sizes, maxLines, NEWS_BLACK, 1.04);
}

function drawHeadline(ctx, x, y, w, c, tone, fit, { banner = false, align = 'center' } = {}) {
  if (banner) {
    const padY = 14;
    const h = fit.lines.length * fit.lh + padY * 2;
    ctx.fillStyle = tone.ink;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = tone.paper;
    ctx.font = `900 ${fit.px}px ${NEWS_BLACK}`;
    ctx.textAlign = align;
    const tx = align === 'center' ? x + w / 2 : x + 18;
    fit.lines.forEach((line, i) => ctx.fillText(line, tx, y + padY + fit.px * 0.86 + i * fit.lh, w - (align === 'center' ? 20 : 36)));
    ctx.textAlign = 'left';
    return h;
  }
  ctx.fillStyle = tone.ink;
  ctx.font = `900 ${fit.px}px ${NEWS_BLACK}`;
  ctx.textAlign = align;
  const tx = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x;
  fit.lines.forEach((line, i) => ctx.fillText(line, tx, y + fit.px * 0.88 + i * fit.lh, w));
  ctx.textAlign = 'left';
  return fit.lines.length * fit.lh;
}

function drawKicker(ctx, x, y, w, c, tone, t, { align = 'left', px = 15 } = {}) {
  ctx.font = `900 ${px}px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.textAlign = align;
  const tx = align === 'center' ? x + w / 2 : x;
  ctx.fillText(`● ${t('shareNewsLead').toUpperCase()}  ·  ${c.typeLabel.toUpperCase()}`, tx, y + px, w);
  ctx.textAlign = 'left';
  return px + 10;
}

function drawQuoteBlock(ctx, x, y, w, c, tone, t, { sizes, maxLines, label = '' } = {}) {
  const fit = wrapFit(ctx, `“${c.quote}”`, w - 6, 600, sizes, maxLines, NEWS_SERIF, 1.28);
  const labelH = 26;
  ctx.font = `900 14px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.fillText(`◆ ${(label || t('shareCaseAiSaid')).toUpperCase()} · ${c.agentName.toUpperCase()}`, x, y + 14, w);
  let ty = y + labelH + fit.px * 0.88;
  ctx.font = `italic 600 ${fit.px}px ${NEWS_SERIF}`;
  ctx.fillStyle = tone.ink;
  fit.lines.forEach((line, i) => ctx.fillText(line, x, ty + i * fit.lh, w));
  const h = labelH + fit.lines.length * fit.lh + 12;
  return { h, fit };
}

function drawRoastBlock(ctx, x, y, w, c, tone, t, { sizes, maxLines } = {}) {
  const fit = wrapFit(ctx, c.roast || c.headline, w, 700, sizes, maxLines, NEWS_SERIF, 1.3);
  ctx.font = `900 14px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.fillText(`◆ ${t('shareCaseRoast').toUpperCase()}`, x, y + 14, w);
  const ty = y + 26 + fit.px * 0.88;
  ctx.font = `700 ${fit.px}px ${NEWS_SERIF}`;
  ctx.fillStyle = tone.ink;
  fit.lines.forEach((line, i) => ctx.fillText(line, x, ty + i * fit.lh, w));
  return { h: 26 + fit.lines.length * fit.lh + 10, fit };
}

function drawEvidenceBox(ctx, x, y, w, c, tone, t, { sizes, maxLines, maxH = 0 } = {}) {
  const stampW = 98;
  const fit = maxH > 0
    ? wrapFitBox(ctx, c.evidence || '—', w - 32, 600, sizes, Math.max(30, maxH - 64), MONO_FONT, 1.32)
    : wrapFit(ctx, c.evidence || '—', w - 34 - (c.evidence ? 0 : 0), 600, sizes, maxLines, MONO_FONT, 1.32);
  const h = 16 + 24 + 8 + fit.lines.length * fit.lh + 16;
  ctx.fillStyle = tone.tint;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(x, y, w, h);
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = 0.7;
  ctx.strokeRect(x + 4, y + 4, w - 8, h - 8);
  ctx.font = `900 12.5px ${BODY_FONT}`;
  ctx.fillStyle = tone.ink;
  ctx.fillText(`■ ${t('shareEvidenceLabel').toUpperCase()}`, x + 16, y + 26, w - 130);
  // red stamp
  ctx.save();
  ctx.translate(x + w - stampW / 2 - 18, y + 24);
  ctx.rotate(-0.1);
  ctx.strokeStyle = tone.red;
  ctx.lineWidth = 2.4;
  rr(ctx, -stampW / 2, -14, stampW, 28, 4);
  ctx.stroke();
  ctx.fillStyle = tone.red;
  ctx.font = `900 12px ${BODY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(t('shareStampCaught').toUpperCase(), 0, 1, stampW - 8);
  ctx.restore();
  ctx.fillStyle = tone.ink;
  ctx.font = `600 ${fit.px}px ${MONO_FONT}`;
  fit.lines.forEach((line, i) => ctx.fillText(line, x + 16, y + 16 + 24 + 20 + fit.px * 0.7 + i * fit.lh, w - 32));
  return h;
}

function drawUpdateBox(ctx, x, y, w, c, tone, t, { quoteSizes = [18, 16, 15], maxQuoteLines = 2, compact = false, maxH = 0 } = {}) {
  const lines = c.aftermathLines;
  const label = t('shareNewsUpdate').toUpperCase();
  if (!c.amAny) {
    const h = compact ? 48 : 60;
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = tone.sub;
    ctx.lineWidth = 1.4;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
    ctx.font = `900 12px ${BODY_FONT}`;
    ctx.fillStyle = tone.sub;
    ctx.fillText(`▸ ${label}`, x + 12, y + 21);
    ctx.font = `700 13px ${BODY_FONT}`;
    ctx.fillStyle = tone.sub;
    ctx.fillText(c.noFollowUp, x + 12, y + 42, w - 24);
    return h;
  }
  const lineH = compact ? 21 : 24;
  const baseH = 12 + 20 + lines.length * lineH + 12;
  let qfit = null;
  if (c.amAdmitted && c.admitQuote) {
    if (maxH > 0) {
      const qBudget = maxH - baseH - 4;
      if (qBudget >= 16) {
        const qTry = wrapFitBox(ctx, `“${c.admitQuote}”`, w - 28, 600, quoteSizes, qBudget, NEWS_SERIF, 1.26);
        if (baseH + 4 + qTry.lines.length * qTry.lh <= maxH) qfit = qTry;
      }
    } else {
      qfit = wrapFit(ctx, `“${c.admitQuote}”`, w - 28, 600, quoteSizes, maxQuoteLines, NEWS_SERIF, 1.26);
    }
  }
  const h = baseH + (qfit ? 4 + qfit.lines.length * qfit.lh : 0);
  ctx.fillStyle = c.amRecovered ? 'rgba(40,110,62,0.13)' : c.amAdmitted ? 'rgba(176,130,20,0.14)' : 'rgba(160,38,30,0.12)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = 1.6;
  ctx.strokeRect(x, y, w, h);
  ctx.fillStyle = tone.red;
  ctx.fillRect(x, y, 5, h);
  ctx.font = `900 12.5px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.fillText(`▸ ${label}`, x + 14, y + 24);
  let ty = y + 12 + 20 + 8 + lineH;
  ctx.fillStyle = tone.ink;
  ctx.font = `800 ${compact ? 15 : 17}px ${BODY_FONT}`;
  for (const line of lines) {
    ctx.fillText(`${line.kind === 'recovered' ? '✓' : line.kind === 'admit' ? '✓' : '!'} ${line.text}`, x + 14, ty - lineH + 12, w - 26);
    ty += lineH;
  }
  if (qfit) {
    ctx.font = `italic 600 ${qfit.px}px ${NEWS_SERIF}`;
    ctx.fillStyle = tone.sub;
    qfit.lines.forEach((line, i) => ctx.fillText(line, x + 14, ty - lineH + 8 + qfit.px * 0.6 + i * qfit.lh, w - 28));
  }
  return h;
}

function drawNumbersBox(ctx, x, y, w, c, tone, t, { compact = false } = {}) {
  const rowH = compact ? 42 : 46;
  const h = 12 + 26 + rowH * 3 + 8;
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, y, w, 3);
  ctx.fillRect(x, y + h - 3, w, 3);
  ctx.fillStyle = tone.ink;
  ctx.font = `900 ${compact ? 12 : 13}px ${BODY_FONT}`;
  ctx.fillText(t('shareNewsNumbers').toUpperCase(), x, y + 24);
  const rows = [
    [t('shareStatSeverity'), `${c.severity}/5`, c.severity / 5],
    [t('shareStatDrama'), `${c.drama}/100`, c.drama / 100],
  ];
  let ry = y + 26 + (compact ? 6 : 8);
  for (const [label, val, frac] of rows) {
    ctx.font = `700 ${compact ? 12 : 13}px ${BODY_FONT}`;
    ctx.fillStyle = tone.sub;
    ctx.fillText(label, x, ry + 13, w - 90);
    ctx.font = `900 ${compact ? 16 : 18}px ${NEWS_BLACK}`;
    ctx.fillStyle = tone.ink;
    ctx.textAlign = 'right';
    ctx.fillText(val, x + w, ry + 14);
    ctx.textAlign = 'left';
    ctx.fillStyle = tone.dark;
    ctx.fillRect(x, ry + 22, w, compact ? 5 : 6);
    ctx.fillStyle = tone.red;
    ctx.fillRect(x, ry + 22, Math.max(4, w * clamp(frac, 0, 1)), compact ? 5 : 6);
    ry += rowH;
  }
  ctx.font = `700 ${compact ? 12 : 13}px ${BODY_FONT}`;
  ctx.fillStyle = tone.sub;
  ctx.fillText(t('shareStatWasted'), x, ry + 13, w - 90);
  ctx.font = `900 ${compact ? 16 : 18}px ${NEWS_BLACK}`;
  ctx.fillStyle = tone.ink;
  ctx.textAlign = 'right';
  ctx.fillText(c.wasted, x + w, ry + 14, w - 100);
  ctx.textAlign = 'left';
  return h;
}

function drawPhotoBox(ctx, x, y, w, h, c, tone, t, seed) {
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = tone.dark;
  ctx.fillRect(x + 4, y + 4, w - 8, h - 4 - 28);
  // halftone backdrop
  drawHalftone(ctx, x + 4, y + 4, w - 8, h - 32, tone.halftone, 11, 2.3);
  // diagonal sunburst lines
  ctx.save();
  ctx.beginPath();
  ctx.rect(x + 4, y + 4, w - 8, h - 32);
  ctx.clip();
  ctx.strokeStyle = tone.halftone;
  ctx.lineWidth = 2;
  for (let i = 0; i < 10; i++) {
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y + (h - 28) / 2);
    ctx.lineTo(x - 20 + i * (w / 9) * 1.3, y + h);
    ctx.stroke();
  }
  ctx.restore();
  // robot portrait
  const boxH = h - 32;
  const scale = Math.min((w - 46) / 208, (boxH - 22) / 196);
  const rw = 208 * scale;
  const rh = 196 * scale;
  const snapKey = c.typeKey === 'Stubborn' ? 'stubborn' : c.typeKey === 'Facepalm' ? 'dizzy' : 'smug';
  const pal = {
    robotBody: '#d9cbb0', robotLight: '#f1e7d2', robotDark: '#9a8a6e', robotScreen: '#1b1711',
    robotGlow: '#f3ead7', robotLine: '#17130f', accent: '#a11c17', robotLabel: '#17130f',
  };
  drawRobot(ctx, x + (w - rw) / 2, y + 8 + Math.max(0, (boxH - 10 - rh) / 2), scale, snapKey, pal);
  // caption strip
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, y + h - 28, w, 28);
  ctx.fillStyle = tone.paper;
  ctx.font = `700 11.5px ${MONO_FONT}`;
  ctx.fillText(`${t('shareNewsPhotoCaption').toUpperCase()} · ${c.agentName}${c.model ? ` · ${c.model}` : ''}`, x + 10, y + h - 10, w - 20);
}

function drawSidebar(ctx, x, y, w, h, c, tone, t, { photoH, compact = false, seed = 4, showBarcode = true, showNumbers = true, showUpdate = true } = {}) {
  let cy = y;
  drawPhotoBox(ctx, x, cy, w, photoH, c, tone, t, seed);
  cy += photoH + 14;
  if (showNumbers) cy += drawNumbersBox(ctx, x, cy, w, c, tone, t, { compact }) + 14;
  if (showUpdate) {
    const updateH = drawUpdateBox(ctx, x, cy, w, c, tone, t, { compact, quoteSizes: compact ? [16, 15, 14] : [18, 16, 15], maxQuoteLines: compact ? 2 : 3 });
    cy += updateH + 12;
  }
  if (!showBarcode) return;
  // barcode pinned to bottom of column
  const barY = Math.max(cy, y + h - 44);
  const barW = Math.min(w * 0.55, 170);
  drawBarcode(ctx, x, barY, barW, 30, tone.ink, seed + 9);
  ctx.font = `700 10px ${MONO_FONT}`;
  ctx.fillStyle = tone.sub;
  ctx.textAlign = 'right';
  ctx.fillText('fuckpilot.todomingo.company', x + w, barY + 20, w * 0.42);
  ctx.textAlign = 'left';
}

function drawBigNumbersBand(ctx, x, y, w, h, c, tone, t) {
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, y, w, 4);
  ctx.fillRect(x, y + h - 2, w, 2);
  ctx.font = `900 14px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.fillText(`■ ${t('shareNewsNumbers').toUpperCase()}`, x, y + 28, w);
  const cells = [
    [t('shareStatSeverity'), `${c.severity}/5`, tone.ink],
    [t('shareStatDrama'), `${c.drama}/100`, tone.red],
    [t('shareStatWasted'), c.wasted, tone.ink],
  ];
  const gap = 22;
  const cw = (w - gap * 2) / 3;
  const valuePx = Math.min(86, Math.max(40, h - 66));
  cells.forEach(([label, value, color], i) => {
    const cx = x + i * (cw + gap);
    if (i > 0) {
      ctx.fillStyle = tone.ink;
      ctx.globalAlpha = 0.28;
      ctx.fillRect(cx - gap / 2, y + 14, 1, h - 26);
      ctx.globalAlpha = 1;
    }
    ctx.font = `700 14px ${BODY_FONT}`;
    ctx.fillStyle = tone.sub;
    ctx.fillText(label.toUpperCase(), cx, y + 58, cw);
    const px = fitText(ctx, value, cw, 900, [valuePx, Math.round(valuePx * 0.82), Math.round(valuePx * 0.66), Math.round(valuePx * 0.52), 28], NEWS_BLACK);
    ctx.font = `900 ${px}px ${NEWS_BLACK}`;
    ctx.fillStyle = color;
    ctx.fillText(value, cx, y + 66 + px * 0.86, cw);
  });
}

function tierHeight(ctx, w, c, tier, includeEvidence) {
  const q = wrapFit(ctx, `“${c.quote}”`, w - 6, 600, tier.quoteSizes, tier.quoteLines, NEWS_SERIF, 1.28);
  const qh = 26 + q.lines.length * q.lh + 12;
  const r = wrapFit(ctx, c.roast || c.headline, w, 700, tier.roastSizes, tier.roastLines, NEWS_SERIF, 1.3);
  const rh = 26 + r.lines.length * r.lh + 10;
  let total = qh + 20 + rh;
  if (includeEvidence) {
    const ev = wrapFit(ctx, c.evidence || '—', w - 34, 600, tier.evSizes, tier.evLines, MONO_FONT, 1.32);
    const eh = 16 + 24 + 8 + ev.lines.length * ev.lh + 16;
    total += 22 + eh;
  }
  return total;
}

function drawAdaptiveMain(ctx, x, y, w, h, c, tone, t, tiers, { includeEvidence = true } = {}) {
  let chosen = tiers[tiers.length - 1];
  let used = 0;
  for (const tier of tiers) {
    const th = tierHeight(ctx, w, c, tier, includeEvidence);
    chosen = tier;
    used = th;
    if (th <= h) break;
  }
  const gapCount = includeEvidence ? 4 : 2;
  const spread = clamp((h - used) / (gapCount + 1), 0, 34);
  let cy = y;
  const q = drawQuoteBlock(ctx, x, cy, w, c, tone, t, { sizes: chosen.quoteSizes, maxLines: chosen.quoteLines });
  cy += q.h + 8 + spread;
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, cy, w, 1);
  cy += 12 + spread;
  const r = drawRoastBlock(ctx, x, cy, w, c, tone, t, { sizes: chosen.roastSizes, maxLines: chosen.roastLines });
  cy += r.h + 8 + spread;
  if (!includeEvidence) return;
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, cy, w, 1);
  cy += 14 + spread;
  drawEvidenceBox(ctx, x, cy, w, c, tone, t, { sizes: chosen.evSizes, maxLines: chosen.evLines });
}

function drawMainColumn(ctx, x, y, w, h, c, tone, t, {
  quoteSizes, quoteLines, roastSizes, roastLines, evSizes, evLines, includeEvidence = true,
}) {
  let cy = y;
  const q = drawQuoteBlock(ctx, x, cy, w, c, tone, t, { sizes: quoteSizes, maxLines: quoteLines });
  cy += q.h + 8;
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, cy, w, 1);
  cy += 12;
  const r = drawRoastBlock(ctx, x, cy, w, c, tone, t, { sizes: roastSizes, maxLines: roastLines });
  cy += r.h + 8;
  if (!includeEvidence) return cy - y;
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x, cy, w, 1);
  cy += 14;
  const eh = drawEvidenceBox(ctx, x, cy, w, c, tone, t, { sizes: evSizes, maxLines: evLines });
  cy += eh;
  return cy - y;
}

const TIERS_169 = [
  { quoteSizes: [40, 35, 31, 27, 24, 21], quoteLines: 6, roastSizes: [37, 33, 29, 25, 22, 20, 18], roastLines: 8, evSizes: [21, 19, 17, 15], evLines: 5 },
  { quoteSizes: [36, 32, 28, 25, 22, 20], quoteLines: 5, roastSizes: [34, 30, 27, 24, 21, 19, 17], roastLines: 7, evSizes: [20, 18, 16, 15], evLines: 4 },
  { quoteSizes: [32, 29, 26, 23, 20, 18], quoteLines: 5, roastSizes: [30, 27, 24, 22, 20, 18, 16], roastLines: 6, evSizes: [19, 17, 15, 14], evLines: 4 },
  { quoteSizes: [28, 25, 23, 21, 19, 17], quoteLines: 4, roastSizes: [27, 24, 22, 20, 18, 16, 15], roastLines: 5, evSizes: [18, 16, 15, 14], evLines: 3 },
  { quoteSizes: [24, 22, 20, 18, 17, 15], quoteLines: 4, roastSizes: [23, 21, 19, 18, 16, 15, 14], roastLines: 5, evSizes: [16, 15, 14, 13], evLines: 3 },
];

const TIERS_916 = [
  { quoteSizes: [48, 42, 37, 33, 29, 25, 22], quoteLines: 9, roastSizes: [45, 39, 34, 30, 26, 23, 20, 18], roastLines: 11, evSizes: [22, 19, 17, 15], evLines: 6 },
  { quoteSizes: [43, 38, 33, 29, 26, 23, 20], quoteLines: 8, roastSizes: [40, 35, 31, 27, 24, 21, 19, 17], roastLines: 10, evSizes: [21, 19, 17, 15], evLines: 6 },
  { quoteSizes: [38, 33, 29, 26, 23, 21, 19], quoteLines: 7, roastSizes: [35, 31, 27, 24, 22, 20, 18, 16], roastLines: 9, evSizes: [20, 18, 16, 15], evLines: 5 },
  { quoteSizes: [33, 29, 26, 23, 21, 19, 17], quoteLines: 6, roastSizes: [31, 27, 24, 22, 20, 18, 16, 15], roastLines: 8, evSizes: [18, 16, 15, 14], evLines: 5 },
];

const TIERS_45 = [
  { quoteSizes: [52, 45, 39, 34, 29, 25, 22], quoteLines: 8, roastSizes: [48, 42, 36, 31, 27, 23, 20, 18], roastLines: 10, evSizes: [24, 21, 19, 17, 15], evLines: 5 },
  { quoteSizes: [46, 40, 35, 31, 27, 24, 21], quoteLines: 7, roastSizes: [43, 38, 33, 29, 25, 22, 20, 18], roastLines: 9, evSizes: [22, 20, 18, 16, 15], evLines: 5 },
  { quoteSizes: [40, 35, 31, 27, 24, 21, 19], quoteLines: 6, roastSizes: [37, 33, 29, 25, 22, 20, 18, 16], roastLines: 8, evSizes: [20, 18, 16, 15, 14], evLines: 4 },
  { quoteSizes: [34, 30, 27, 24, 21, 19, 17], quoteLines: 5, roastSizes: [32, 28, 25, 22, 20, 18, 16, 15], roastLines: 7, evSizes: [18, 16, 15, 14], evLines: 4 },
  { quoteSizes: [28, 25, 23, 21, 19, 17], quoteLines: 4, roastSizes: [27, 24, 22, 20, 18, 16, 15], roastLines: 6, evSizes: [16, 15, 14, 13], evLines: 3 },
];

const TIERS_11 = [
  { quoteSizes: [44, 38, 33, 29, 25, 22, 20], quoteLines: 6, roastSizes: [41, 36, 31, 27, 24, 21, 18, 16], roastLines: 8, evSizes: [21, 19, 17, 15, 14], evLines: 4 },
  { quoteSizes: [39, 34, 30, 26, 23, 21, 19], quoteLines: 5, roastSizes: [36, 32, 28, 25, 22, 20, 18, 16], roastLines: 7, evSizes: [20, 18, 16, 15, 14], evLines: 4 },
  { quoteSizes: [34, 30, 27, 24, 21, 19, 17], quoteLines: 5, roastSizes: [32, 28, 25, 22, 20, 18, 16, 15], roastLines: 6, evSizes: [18, 16, 15, 14], evLines: 3 },
  { quoteSizes: [29, 26, 23, 21, 19, 17], quoteLines: 4, roastSizes: [27, 24, 22, 20, 18, 16, 15], roastLines: 5, evSizes: [16, 15, 14, 13], evLines: 3 },
];

export function renderNewspaperTemplate(card, c, opts) {
  const { W, H, ratio, variant, t, num } = opts;
  const tone = TONES[variant % TONES.length];
  const { canvas, ctx } = makeCanvas(W, H);
  const seed = 100 + (variant + 1) * 17;
  paperBackground(ctx, W, H, tone, variant, seed);
  const v = variant % 3;
  const banner = v === 2;
  const flip = v === 1;
  const align = v === 0 ? 'center' : 'left';

  if (ratio === '16:9') {
    const M = 44;
    const innerW = W - M * 2;
    let y = 32;
    y += drawMasthead(ctx, M, y, innerW, c, tone, t, { px: 56 }) + 14;
    const kick = drawKicker(ctx, M, y, innerW, c, tone, t, { align, px: 15 });
    y += kick;
    const hFit = layoutHeadline(ctx, c.headline, innerW, { sizes: [88, 76, 64, 54, 45, 37], maxLines: 2, preferSingle: true });
    const hh = drawHeadline(ctx, M, y, innerW, c, tone, hFit, { banner, align });
    y += hh + 14;
    const footerY = H - 64;
    const bandH = 136;
    const bandY = footerY - 22 - bandH;
    const colH = bandY - 20 - y;
    const gutter = 24;
    const widths = { main: Math.round((innerW - gutter * 2) * 0.4), ev: Math.round((innerW - gutter * 2) * 0.27), side: 0 };
    widths.side = innerW - gutter * 2 - widths.main - widths.ev;
    const order = flip ? ['side', 'main', 'ev'] : ['main', 'ev', 'side'];
    let x = M;
    for (const role of order) {
      const cw = widths[role];
      if (role === 'main') {
        drawAdaptiveMain(ctx, x, y, cw, colH, c, tone, t, TIERS_169, { includeEvidence: false });
      } else if (role === 'ev') {
        // middle column: receipts + follow-up + barcode, height-budgeted so nothing overlaps
        const barZone = 46;
        const budget = Math.max(150, colH - barZone);
        const maxUpdateH = Math.max(92, Math.min(160, Math.round(budget * 0.45)));
        const evMaxH = Math.max(84, budget - maxUpdateH - 14);
        let cy = y;
        const evBoxH = drawEvidenceBox(ctx, x, cy, cw, c, tone, t, { sizes: [21, 19, 17, 15], maxLines: 5, maxH: evMaxH });
        cy += evBoxH + 14;
        const upH = drawUpdateBox(ctx, x, cy, cw, c, tone, t, {
          compact: true, quoteSizes: [17, 15, 14], maxQuoteLines: 2, maxH: maxUpdateH,
        });
        cy += upH + 12;
        const barY = Math.min(cy, y + colH - 34);
        drawBarcode(ctx, x, barY, 150, 28, tone.ink, seed + 31);
        ctx.font = `700 10px ${MONO_FONT}`;
        ctx.fillStyle = tone.sub;
        ctx.fillText('fuckpilot.todomingo.company', x + 160, barY + 20, cw - 164);
      } else {
        drawSidebar(ctx, x, y, cw, colH, c, tone, t, {
          photoH: Math.min(colH, 336), compact: true, seed, showBarcode: false, showNumbers: false, showUpdate: false,
        });
      }
      x += cw + gutter;
    }
    drawBigNumbersBand(ctx, M, bandY, innerW, bandH, c, tone, t);
    drawNewsFooter(ctx, M, footerY, innerW, c, tone, t);
    return canvas;
  }

  if (ratio === '9:16') {
    const M = 40;
    const innerW = W - M * 2;
    let y = 34;
    y += drawMasthead(ctx, M, y, innerW, c, tone, t, { px: 52 }) + 14;
    const kick = drawKicker(ctx, M, y, innerW, c, tone, t, { align, px: 15 });
    y += kick;
    const hFit = layoutHeadline(ctx, c.headline, innerW, { sizes: [64, 56, 48, 41, 35, 30], maxLines: 4 });
    const hh = drawHeadline(ctx, M, y, innerW, c, tone, hFit, { banner, align });
    y += hh + 16;
    const footerY = H - 64;
    const heroH = 340;
    const photoW = 360;
    drawPhotoBox(ctx, M, y, photoW, heroH, c, tone, t, seed);
    const sideX = M + photoW + 26;
    const sideW = innerW - photoW - 26;
    let sy = y;
    sy += drawNumbersBox(ctx, sideX, sy, sideW, c, tone, t, { compact: false }) + 14;
    drawUpdateBox(ctx, sideX, sy, sideW, c, tone, t, { quoteSizes: [18, 16, 15], maxQuoteLines: 4 });
    y += heroH + 18;
    ctx.fillStyle = tone.ink;
    ctx.fillRect(M, y, innerW, 1.5);
    y += 14;
    const colH = footerY - 10 - y;
    const mainW = 500;
    const gutter = 28;
    const rightW = innerW - mainW - gutter;
    // main column without evidence box duplication: quote + roast
    drawAdaptiveMain(ctx, M, y, mainW, colH, c, tone, t, TIERS_916, { includeEvidence: false });
    // right column: evidence + barcode
    const rx = M + mainW + gutter;
    const evH = drawEvidenceBox(ctx, rx, y, rightW, c, tone, t, { sizes: [22, 19, 17, 15], maxLines: 6 });
    const barY = Math.min(y + evH + 18, y + colH - 44);
    drawBarcode(ctx, rx, barY, Math.min(rightW * 0.6, 160), 28, tone.ink, seed + 5);
    ctx.font = `700 10px ${MONO_FONT}`;
    ctx.fillStyle = tone.sub;
    ctx.fillText('fuckpilot.todomingo.company', rx + 172, barY + 19, rightW - 172);
    // a large decorative drop-cap style colophon fills the lower right honestly
    ctx.fillStyle = tone.ink;
    ctx.font = `900 92px ${NEWS_BLACK}`;
    ctx.globalAlpha = 0.13;
    ctx.fillText(`${c.drama}`, rx, y + colH - 8, rightW);
    ctx.globalAlpha = 1;
    drawNewsFooter(ctx, M, footerY, innerW, c, tone, t);
    return canvas;
  }

  // 4:5 and 1:1 share a two-column front page with tuned adaptive sizes
  const square = ratio === '1:1';
  const M = square ? 38 : 44;
  const innerW = W - M * 2;
  let y = square ? 30 : 38;
  y += drawMasthead(ctx, M, y, innerW, c, tone, t, { px: square ? 48 : 58 }) + (square ? 10 : 14);
  const kick = drawKicker(ctx, M, y, innerW, c, tone, t, { align, px: square ? 13 : 15 });
  y += kick;
  const hFit = square
    ? layoutHeadline(ctx, c.headline, innerW, { sizes: [54, 47, 41, 35, 30, 26], maxLines: 2 })
    : layoutHeadline(ctx, c.headline, innerW, { sizes: [68, 60, 52, 45, 38, 32], maxLines: 3 });
  const hh = drawHeadline(ctx, M, y, innerW, c, tone, hFit, { banner, align });
  y += hh + (square ? 12 : 16);
  const footerY = H - 64;
  const colH = footerY - 12 - y;
  const gutter = square ? 24 : 28;
  const sideW = Math.max(250, Math.round(innerW * (square ? 0.33 : 0.31)));
  const mainW = innerW - gutter - sideW;
  const sideX = flip ? M : M + mainW + gutter;
  const mainX = flip ? M + sideW + gutter : M;
  drawSidebar(ctx, sideX, y, sideW, colH, c, tone, t, { photoH: square ? 300 : 380, compact: square, seed });
  drawAdaptiveMain(ctx, mainX, y, mainW, colH, c, tone, t, square ? TIERS_11 : TIERS_45, { includeEvidence: true });
  drawNewsFooter(ctx, M, footerY, innerW, c, tone, t);
  return canvas;
}