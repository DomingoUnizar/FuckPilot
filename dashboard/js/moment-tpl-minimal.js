// Minimal typography poster template: huge stacked roast lines, sparse cross/plus pattern and a tiny evidence footer.
import {
  DISPLAY_FONT, MONO_FONT, BODY_FONT, IMPACT_FONT,
  makeCanvas, makeRng, wrapFit, wrapFitBox, fitText, wrapLines, drawCrossPattern, drawLines, clamp,
} from './moment-kit.js';

const TONES = [
  { bg: '#0a0a0b', fg: '#f4f2ea', accent: '#e6332a', pattern: '#26262a', align: 'center', redMode: 'middle', dim: 'rgba(244,242,234,0.62)', rule: 'rgba(244,242,234,0.22)' },
  { bg: '#f2f0ea', fg: '#0d0d0e', accent: '#d3271f', pattern: '#d3cfc5', align: 'left', redMode: 'last', dim: 'rgba(13,13,14,0.62)', rule: 'rgba(13,13,14,0.24)' },
  { bg: '#090909', fg: '#f7f5ef', accent: '#ef3b2e', pattern: '#242424', align: 'left', redMode: 'first', dim: 'rgba(247,245,239,0.6)', rule: 'rgba(247,245,239,0.22)' },
];

function drawBackdrop(ctx, W, H, tone, seed, variant) {
  ctx.fillStyle = tone.bg;
  ctx.fillRect(0, 0, W, H);
  drawCrossPattern(ctx, 0, 0, W, H, tone.pattern, { seed: seed + variant * 7, spacing: 52, size: 7.5, alpha: 0.95, skip: 0.3 });
  // subtle vignette / gradient
  if (variant !== 1) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.2, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(255,255,255,0.025)');
    g.addColorStop(1, 'rgba(0,0,0,0.42)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  } else {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(120,110,90,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
}

function drawTopRow(ctx, M, y, W, c, tone, t, compact = false) {
  const innerW = W - M * 2;
  ctx.textAlign = 'left';
  ctx.font = `900 ${compact ? 20 : 24}px ${IMPACT_FONT}`;
  ctx.fillStyle = tone.fg;
  ctx.fillText('FUCKPILOT', M, y + 20);
  const bw = ctx.measureText('FUCKPILOT').width;
  ctx.fillStyle = tone.accent;
  ctx.fillRect(M + bw + 12, y + 6, 6, 16);
  ctx.font = `800 ${compact ? 11 : 12.5}px ${MONO_FONT}`;
  ctx.fillStyle = tone.dim;
  ctx.fillText(`${t('shareMastheadKicker').toUpperCase()} · ${c.typeLabel.toUpperCase()}`, M + bw + 28, y + 19, innerW - bw - 180);
  ctx.textAlign = 'right';
  ctx.font = `900 ${compact ? 12 : 14}px ${MONO_FONT}`;
  ctx.fillStyle = tone.fg;
  ctx.fillText(`${c.tag} · ${t('shareStatDrama')} ${c.drama}/100`, W - M, y + 19, 240);
  ctx.textAlign = 'left';
  ctx.fillStyle = tone.rule;
  ctx.fillRect(M, y + 30, innerW, 1.5);
  return 38;
}

function drawFooter(ctx, M, y, W, c, tone, t, compact = false) {
  const innerW = W - M * 2;
  ctx.fillStyle = tone.rule;
  ctx.fillRect(M, y, innerW, 1.2);
  ctx.font = `${compact ? '700 10px' : '700 11.5px'} ${MONO_FONT}`;
  ctx.fillStyle = tone.dim;
  ctx.textAlign = 'left';
  ctx.fillText('github.com/DomingoUnizar/FuckPilot · fuckpilot.todomingo.company', M, y + 17, innerW * 0.6);
  ctx.textAlign = 'right';
  ctx.fillStyle = tone.accent;
  ctx.fillText(`${c.redactChip} · ${t('shareCanvasRealBadge')}`, W - M, y + 17, innerW * 0.38);
  ctx.textAlign = 'left';
}

function drawHero(ctx, x, y, w, maxH, c, tone, t, { sizes, labelPx = 13, labelGap = 14, alignOverride = null, weight = 900 } = {}) {
  const align = alignOverride || tone.align;
  ctx.font = `900 ${labelPx}px ${BODY_FONT}`;
  ctx.fillStyle = tone.accent;
  ctx.textAlign = align === 'center' ? 'center' : 'left';
  ctx.fillText(`▸ ${t('shareCaseRoast').toUpperCase()}`, align === 'center' ? x + w / 2 : x, y + labelPx, w);
  ctx.textAlign = 'left';
  const topY = y + labelPx + labelGap;
  const text = c.roast || c.headline;
  const fit = wrapFitBox(ctx, text, w, weight, sizes, Math.max(60, maxH - labelPx - labelGap), IMPACT_FONT, 1.02);
  const n = fit.lines.length;
  let redIdx;
  if (tone.redMode === 'middle') redIdx = n >= 3 ? 1 : n - 1;
  else if (tone.redMode === 'last') redIdx = n - 1;
  else redIdx = 0;
  const blockH = n * fit.lh;
  const startY = topY;
  ctx.font = `${weight} ${fit.px}px ${IMPACT_FONT}`;
  ctx.textAlign = align === 'center' ? 'center' : 'left';
  const tx = align === 'center' ? x + w / 2 : x;
  ctx.fillStyle = tone.fg;
  ctx.textBaseline = 'alphabetic';
  fit.lines.forEach((line, i) => {
    ctx.fillStyle = i === redIdx ? tone.accent : tone.fg;
    ctx.fillText(line, tx, startY + fit.px * 0.86 + i * fit.lh, w);
  });
  ctx.textAlign = 'left';
  return { bottom: topY + blockH, px: fit.px, lines: fit.lines, lh: fit.lh };
}

function drawTextBlock(ctx, x, y, w, label, text, tone, {
  sizes = [25, 23, 21, 19, 17], maxLines = 3, family = BODY_FONT, weight = 600,
  mono = false, quote = false, maxH = 0, color = null, labelPx = 12.5,
} = {}) {
  if (!text) return 0;
  const fam = mono ? MONO_FONT : family;
  const body = quote ? `“${text}”` : text;
  const fit = maxH
    ? wrapFitBox(ctx, body, w, weight, sizes, maxH, fam, 1.26)
    : wrapFit(ctx, body, w, weight, sizes, maxLines, fam, 1.26);
  ctx.font = `900 ${labelPx}px ${BODY_FONT}`;
  ctx.fillStyle = tone.accent;
  ctx.fillText(`▸ ${label.toUpperCase()}`, x, y + labelPx, w);
  const ty = y + labelPx + 9;
  ctx.font = `${weight} ${fit.px}px ${fam}`;
  ctx.fillStyle = color || tone.fg;
  fit.lines.forEach((line, i) => ctx.fillText(line, x, ty + fit.px * 0.85 + i * fit.lh, w));
  return labelPx + 9 + fit.lines.length * fit.lh + 8;
}

function drawStatsRow(ctx, x, y, w, c, tone, t, { px = 44, labelPx = 11.5, dramaFirst = false } = {}) {
  const gap = 18;
  const cells = [
    [t('shareStatWasted'), c.wasted, tone.fg],
    [t('shareStatSeverity'), `${c.severity}/5`, tone.fg],
    [t('shareStatDrama'), `${c.drama}/100`, tone.accent],
  ];
  const order = dramaFirst ? [2, 0, 1] : [0, 1, 2];
  const cw = (w - gap * 2) / 3;
  order.forEach((cellIdx, pos) => {
    const [label, value, color] = cells[cellIdx];
    const cx = x + pos * (cw + gap);
    ctx.font = `900 ${labelPx}px ${BODY_FONT}`;
    ctx.fillStyle = tone.dim;
    ctx.fillText(label.toUpperCase(), cx, y + labelPx, cw);
    const vpx = fitText(ctx, value, cw, 900, [px, Math.round(px * 0.82), Math.round(px * 0.66), Math.round(px * 0.52), 22], IMPACT_FONT);
    ctx.font = `900 ${vpx}px ${IMPACT_FONT}`;
    ctx.fillStyle = color;
    ctx.fillText(value, cx, y + labelPx + 12 + vpx * 0.84, cw);
  });
  return labelPx + 12 + px;
}

function drawAftermathLine(ctx, x, y, w, c, tone, t, { px = 16, maxH = 0, align = 'left' } = {}) {
  if (!c.amAny) return 0;
  const texts = c.aftermathLines.map((l) => `${l.kind === 'recovered' || l.kind === 'admit' ? '✓' : '!'} ${l.text}`);
  const fit = wrapFitBox(ctx, texts.join('   '), w, 800, [px, px - 1, px - 2, px - 3], Math.max(px * 2.5, maxH || px * 4), BODY_FONT, 1.26);
  ctx.font = `800 ${fit.px}px ${BODY_FONT}`;
  ctx.fillStyle = tone.fg;
  const tx = align === 'center' ? x + w / 2 : x;
  ctx.textAlign = align === 'center' ? 'center' : 'left';
  fit.lines.forEach((line, i) => ctx.fillText(line, tx, y + fit.px * 0.9 + i * fit.lh, w));
  ctx.textAlign = 'left';
  return fit.lines.length * fit.lh + 4;
}

export function renderMinimalTemplate(card, c, opts) {
  const { W, H, ratio, variant, t, num } = opts;
  const tone = TONES[variant % TONES.length];
  const { canvas, ctx } = makeCanvas(W, H);
  const v = variant % 3;
  const seed = 400 + v * 31;
  drawBackdrop(ctx, W, H, tone, seed, v);

  if (ratio === '16:9') {
    const M = 54;
    const innerW = W - M * 2;
    drawTopRow(ctx, M, 34, W, c, tone, t, true);
    const heroW = 976;
    const hero = drawHero(ctx, M, 112, heroW, H - 112 - 106, c, tone, t, {
      sizes: [148, 130, 114, 100, 88, 76, 66, 58, 50, 44, 38, 32, 28],
    });
    const sx = 1070;
    const sw = W - M - sx;
    // vertical divider
    ctx.fillStyle = tone.rule;
    ctx.fillRect(sx - 36, 116, 1.5, H - 116 - 96);
    let cy = 118;
    cy += drawTextBlock(ctx, sx, cy, sw, `${t('shareCaseAiSaid')} · ${c.agentName}`, c.quote, tone, { sizes: [26, 23, 21, 19, 17], maxH: 186, weight: 500, quote: true });
    cy += 4;
    if (c.evidence) {
      cy += drawTextBlock(ctx, sx, cy, sw, t('shareEvidenceLabel'), c.evidence, tone, { sizes: [18, 16, 15, 14], maxH: 120, mono: true, weight: 600, color: tone.fg });
      cy += 4;
    }
    if (c.amAny) {
      cy += drawAftermathLine(ctx, sx, cy, sw, c, tone, t, { px: 16, maxH: 90 });
      cy += 4;
    }
    // stats bottom right
    drawStatsRow(ctx, sx, H - 196, sw, c, tone, t, { px: 42, labelPx: 11, dramaFirst: true });
    drawFooter(ctx, M, H - 42, W, c, tone, t, true);
    return canvas;
  }

  if (ratio === '1:1') {
    const M = 40;
    const innerW = W - M * 2;
    drawTopRow(ctx, M, 30, W, c, tone, t, true);
    const hero = drawHero(ctx, M, 88, innerW, 458, c, tone, t, {
      sizes: [150, 132, 116, 102, 90, 78, 68, 58, 50, 44, 38, 32, 28],
      labelPx: 12.5,
    });
    const ruleY = Math.max(hero.bottom + 16, 556);
    ctx.fillStyle = tone.rule;
    ctx.fillRect(M, 552, innerW, 1.5);
    const bottomY = 574;
    const leftW = 606;
    let cy = bottomY;
    cy += drawTextBlock(ctx, M, cy, leftW, `${t('shareCaseAiSaid')} · ${c.agentName}`, c.quote, tone, { sizes: [25, 23, 21, 19, 17], maxH: 120, weight: 500, quote: true });
    cy += 2;
    if (c.evidence) {
      cy += drawTextBlock(ctx, M, cy, leftW, t('shareEvidenceLabel'), c.evidence, tone, { sizes: [17, 16, 15, 14], maxH: 84, mono: true, weight: 600 });
      cy += 2;
    }
    if (c.amAny) cy += drawAftermathLine(ctx, M, cy, leftW, c, tone, t, { px: 16, maxH: 76 });
    // right column: giant drama number + secondary stats
    const rx = M + leftW + 44;
    const rw = W - M - rx;
    ctx.fillStyle = tone.rule;
    ctx.fillRect(rx - 22, bottomY - 8, 1.5, 330);
    ctx.font = `900 12px ${BODY_FONT}`;
    ctx.fillStyle = tone.dim;
    ctx.fillText(t('shareStatDrama').toUpperCase(), rx, bottomY + 2, rw);
    const dVal = `${c.drama}`;
    ctx.font = `900 ${fitText(ctx, dVal, rw, 900, [112, 96, 82, 68, 54], IMPACT_FONT)}px ${IMPACT_FONT}`;
    ctx.fillStyle = tone.accent;
    ctx.fillText(dVal, rx, bottomY + 110, rw);
    ctx.font = `900 14px ${MONO_FONT}`;
    ctx.fillStyle = tone.fg;
    ctx.fillText('/100', rx, bottomY + 138, rw);
    ctx.font = `800 15px ${BODY_FONT}`;
    ctx.fillStyle = tone.fg;
    ctx.fillText(`${t('shareStatSeverity')} ${c.severity}/5`, rx, bottomY + 188, rw);
    ctx.fillStyle = tone.dim;
    ctx.fillText(`${t('shareStatWasted')} ${c.wasted}`, rx, bottomY + 216, rw);
    drawFooter(ctx, M, H - 48, W, c, tone, t, true);
    return canvas;
  }

  if (ratio === '4:5') {
    const M = 48;
    const innerW = W - M * 2;
    drawTopRow(ctx, M, 38, W, c, tone, t, false);
    const hero = drawHero(ctx, M, 128, innerW, 618, c, tone, t, {
      sizes: [164, 146, 130, 114, 100, 88, 76, 66, 58, 50, 44, 38, 32, 28],
      labelPx: 13,
    });
    ctx.fillStyle = tone.rule;
    ctx.fillRect(M, 778, innerW, 1.5);
    let cy = 802;
    cy += drawTextBlock(ctx, M, cy, innerW, `${t('shareCaseAiSaid')} · ${c.agentName}`, c.quote, tone, { sizes: [27, 25, 23, 21, 19, 17], maxH: 126, weight: 500, quote: true });
    cy += 2;
    if (c.evidence) {
      cy += drawTextBlock(ctx, M, cy, innerW, t('shareEvidenceLabel'), c.evidence, tone, { sizes: [18, 17, 16, 15, 14], maxH: 88, mono: true, weight: 600 });
      cy += 2;
    }
    if (c.amAny) drawAftermathLine(ctx, M, cy, innerW, c, tone, t, { px: 16, maxH: 66 });
    // stats pinned bottom above footer
    const statsLineY = H - 172;
    ctx.fillStyle = tone.rule;
    ctx.fillRect(M, statsLineY, innerW, 1.5);
    drawStatsRow(ctx, M, statsLineY + 14, innerW, c, tone, t, { px: 46, labelPx: 12 });
    drawFooter(ctx, M, H - 48, W, c, tone, t, false);
    return canvas;
  }

  // 9:16
  const M = 56;
  const innerW = W - M * 2;
  drawTopRow(ctx, M, 44, W, c, tone, t, false);
  const hero = drawHero(ctx, M, 146, innerW, 760, c, tone, t, {
    sizes: [178, 160, 142, 126, 112, 98, 86, 74, 64, 56, 48, 42, 36, 32],
    labelPx: 13,
  });
  ctx.fillStyle = tone.rule;
  ctx.fillRect(M, 946, innerW, 1.5);
  let cy = 974;
  cy += drawTextBlock(ctx, M, cy, innerW, `${t('shareCaseAiSaid')} · ${c.agentName}`, c.quote, tone, { sizes: [28, 26, 24, 22, 20, 18], maxH: 132, weight: 500, quote: true });
  cy += 6;
  if (c.evidence) {
    cy += drawTextBlock(ctx, M, cy, innerW, t('shareEvidenceLabel'), c.evidence, tone, { sizes: [19, 17, 16, 15, 14], maxH: 90, mono: true, weight: 600 });
    cy += 6;
  }
  if (c.amAny) {
    cy += drawAftermathLine(ctx, M, cy, innerW, c, tone, t, { px: 17, maxH: 74 });
  }
  const statsLineY = H - 196;
  ctx.fillStyle = tone.rule;
  ctx.fillRect(M, statsLineY, innerW, 1.5);
  drawStatsRow(ctx, M, statsLineY + 16, innerW, c, tone, t, { px: 54, labelPx: 12.5 });
  drawFooter(ctx, M, H - 50, W, c, tone, t, false);
  return canvas;
}