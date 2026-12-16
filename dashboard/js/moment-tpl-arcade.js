// Arcade Fight template: retro fighting-game HUD, health bars, versus stage and result ticker.
import {
  DISPLAY_FONT, MONO_FONT, BODY_FONT,
  makeCanvas, makeRng, rr, drawHalftone, drawLightningBolt, wrapFit, wrapFitBox, fitText,
  drawRobot, drawFlameMascot, drawCheckBadge, drawWarningBadge, drawLines,
  drawScanlines, drawVignette, clamp,
} from './moment-kit.js';

const NEONS = [
  {
    bgA: '#140a44', bgB: '#04010f', glow: '#2f6dff',
    p1: '#38f3ff', p1Dark: '#08264a', p2: '#ff42b8', p2Dark: '#3d082e',
    accent: '#ffe45c', accentText: '#120d02', ink: '#03030a', text: '#f8fbff', sub: '#a9b9e8',
    grid: '#3f7dff', cardAi: ['rgba(8,42,74,0.92)', 'rgba(5,15,36,0.94)'],
    cardFp: ['rgba(66,8,48,0.92)', 'rgba(26,4,20,0.94)'], win: '#5eff9c',
  },
  {
    bgA: '#052014', bgB: '#010604', glow: '#18a85a',
    p1: '#5cff7e', p1Dark: '#08351b', p2: '#ffb23f', p2Dark: '#3b2306',
    accent: '#f4ff5e', accentText: '#111400', ink: '#020503', text: '#f5fff7', sub: '#9dc9a9',
    grid: '#23c46c', cardAi: ['rgba(6,48,24,0.92)', 'rgba(2,16,8,0.94)'],
    cardFp: ['rgba(54,30,4,0.92)', 'rgba(22,10,2,0.94)'], win: '#7dffb0',
  },
  {
    bgA: '#0b1b3f', bgB: '#03040c', glow: '#ff6a2b',
    p1: '#79c6ff', p1Dark: '#0a2a4a', p2: '#ff6b3d', p2Dark: '#441507',
    accent: '#ffe066', accentText: '#160f00', ink: '#04040a', text: '#fff9f2', sub: '#b7bfd8',
    grid: '#5a9bff', cardAi: ['rgba(8,36,72,0.92)', 'rgba(4,14,32,0.94)'],
    cardFp: ['rgba(64,18,4,0.92)', 'rgba(26,7,2,0.94)'], win: '#8dffb5',
  },
];

function robotPal(n) {
  return {
    robotBody: n.p1Dark, robotLight: n.p1, robotDark: '#071222', robotScreen: '#02050c',
    robotGlow: n.p1, robotLine: '#02040a', accent: n.accent, robotLabel: n.p1,
    bubbleBg: '#081226', bubbleText: '#ffffff', bubbleBorder: n.p1,
    flame: n.p2, flameHot: n.accent, flameLine: '#03030a',
  };
}

function arcadeBackdrop(ctx, W, H, n, variant) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, n.bgA);
  g.addColorStop(0.62, n.bgB);
  g.addColorStop(1, '#010104');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const rg = ctx.createRadialGradient(W / 2, H * 0.5, 20, W / 2, H * 0.5, Math.max(W, H) * 0.72);
  rg.addColorStop(0, 'rgba(120,170,255,0.16)');
  rg.addColorStop(0.48, 'rgba(60,40,150,0.10)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);

  // pixel stars / particles
  const rng = makeRng(913 + variant * 37);
  ctx.save();
  for (let i = 0; i < 110; i++) {
    const sx = Math.floor(rng() * W);
    const sy = Math.floor(rng() * H * 0.78);
    const s = rng() < 0.84 ? 2 : 4;
    ctx.globalAlpha = 0.2 + rng() * 0.55;
    ctx.fillStyle = i % 3 === 0 ? n.p2 : n.p1;
    ctx.fillRect(sx, sy, s, s);
  }
  ctx.restore();

  // retro horizon floor grid
  const horizon = H * (variant === 1 ? 0.56 : 0.64);
  ctx.save();
  ctx.strokeStyle = n.grid;
  ctx.globalAlpha = 0.34;
  ctx.lineWidth = 1.6;
  for (let i = 0; i <= 14; i++) {
    const x = (i / 14) * W * 1.7 - W * 0.35;
    ctx.beginPath();
    ctx.moveTo(W / 2 + (x - W / 2) * 0.12, horizon);
    ctx.lineTo(x, H);
    ctx.stroke();
  }
  for (let j = 1; j <= 10; j++) {
    const p = Math.pow(j / 10, 2.1);
    const y = horizon + (H - horizon) * p;
    ctx.globalAlpha = 0.12 + p * 0.32;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }
  ctx.restore();

  if (variant === 2) {
    // rising sun bands behind the arena
    ctx.save();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = n.p2;
    const cy = H * 0.48;
    const rr0 = Math.max(W, H) * 0.34;
    ctx.beginPath();
    ctx.arc(W / 2, cy, rr0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'destination-out';
    ctx.fillStyle = '#000';
    for (let k = 0; k < 6; k++) ctx.fillRect(W / 2 - rr0, cy - rr0 * 0.2 + k * 24, rr0 * 2, 8 + k * 1.2);
    ctx.restore();
  }
}

function arcadeFrame(ctx, W, H, n) {
  drawScanlines(ctx, 0, 0, W, H, 0.13, 5);
  drawVignette(ctx, W, H, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.5)');
  ctx.fillStyle = '#030307';
  ctx.fillRect(0, 0, W, 16);
  ctx.fillRect(0, H - 16, W, 16);
  ctx.fillRect(0, 0, 16, H);
  ctx.fillRect(W - 16, 0, 16, H);
  ctx.strokeStyle = n.p1;
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 3;
  rr(ctx, 16, 16, W - 32, H - 32, 18);
  ctx.stroke();
  ctx.globalAlpha = 0.38;
  ctx.strokeStyle = n.p2;
  ctx.lineWidth = 1.5;
  rr(ctx, 22, 22, W - 44, H - 44, 14);
  ctx.stroke();
  ctx.globalAlpha = 1;
}

function drawTopBar(ctx, M, W, c, n, y, t) {
  ctx.font = `900 19px ${DISPLAY_FONT}`;
  ctx.fillStyle = n.p1;
  ctx.textAlign = 'left';
  ctx.fillText('▶ FUCKPILOT ARCADE', M, y + 20);
  const brandW = ctx.measureText('▶ FUCKPILOT ARCADE').width;
  ctx.fillStyle = n.p2;
  ctx.font = `800 15px ${MONO_FONT}`;
  ctx.fillText(`// ${t('shareArcadeRound')}`, M + brandW + 14, y + 19);

  ctx.textAlign = 'right';
  ctx.font = `900 16px ${DISPLAY_FONT}`;
  const rightText = `${c.tag} · ${c.typeLabel}`;
  const rw = ctx.measureText(rightText).width;
  ctx.fillStyle = n.accent;
  ctx.fillText(rightText, W - M, y + 20);
  ctx.textAlign = 'left';
  // underline
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  ctx.fillRect(M, y + 30, W - M * 2, 1.5);
  ctx.fillStyle = n.p1;
  ctx.fillRect(M, y + 30, Math.min(180, W - M * 2), 3);
  return 38;
}

function drawHud(ctx, M, y, W, c, n, { centerR = 32, namePx = 26, barH = 24, compact = false, t }) {
  const innerW = W - M * 2;
  const panelH = compact ? 94 : 112;
  rr(ctx, M, y, innerW, panelH, 14);
  ctx.fillStyle = 'rgba(3,5,12,0.78)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const cx = W / 2;
  const leftX = M + 16;
  const rightX = W - M - 16;
  const topY = y + (compact ? 16 : 18);

  ctx.font = `800 13px ${MONO_FONT}`;
  ctx.fillStyle = n.p1;
  ctx.textAlign = 'left';
  ctx.fillText(t('shareArcadePlayer1'), leftX, topY + 9);
  ctx.textAlign = 'right';
  ctx.fillStyle = n.p2;
  ctx.fillText('PLAYER 2 // FUCKPILOT', rightX, topY + 9);

  const nameY = topY + (compact ? 30 : 34);
  ctx.font = `900 ${namePx}px ${DISPLAY_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = n.text;
  ctx.fillText(c.agentName, leftX, nameY, innerW / 2 - centerR - 44);
  ctx.textAlign = 'right';
  ctx.fillStyle = n.text;
  ctx.fillText('FuckPilot', rightX, nameY);

  const barY = nameY + (compact ? 10 : 12);
  const halfW = innerW / 2 - centerR - 26;
  const lx = leftX;
  const rx = rightX - halfW;
  // AI bar: real severity knocks health down (decorative HUD, no invented numbers)
  const aiFrac = clamp(0.9 - (c.severity - 1) * 0.17, 0.16, 0.9);
  const fpFrac = c.amRelapse ? 0.62 : 1;
  const drawBar = (bx, frac, color, dark, dir) => {
    rr(ctx, bx, barY, halfW, barH, 6);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fill();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    const fillW = Math.max(0, (halfW - 8) * frac);
    const fx = dir === 'left' ? bx + 4 : bx + halfW - 4 - fillW;
    rr(ctx, fx, barY + 4, fillW, barH - 8, 3);
    const bg = ctx.createLinearGradient(bx, 0, bx + halfW, 0);
    if (dir === 'left') { bg.addColorStop(0, color); bg.addColorStop(1, dark); }
    else { bg.addColorStop(0, dark); bg.addColorStop(1, color); }
    ctx.fillStyle = bg;
    ctx.fill();
    // segment ticks
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = '#000';
    for (let sx = bx + 4 + 34; sx < bx + halfW - 4; sx += 34) ctx.fillRect(sx, barY + 4, 2, barH - 8);
    ctx.restore();
  };
  drawBar(lx, aiFrac, n.p1, n.p1Dark, 'left');
  drawBar(rx, fpFrac, n.p2, n.p2Dark, 'right');

  // VS medallion
  const vsY = barY + barH / 2;
  ctx.save();
  ctx.translate(cx, vsY);
  ctx.beginPath();
  ctx.arc(0, 0, centerR, 0, Math.PI * 2);
  ctx.fillStyle = n.ink;
  ctx.fill();
  ctx.strokeStyle = n.accent;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, centerR - 6, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = n.accent;
  ctx.font = `900 ${Math.round(centerR * 0.92)}px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VS', 0, 2);
  ctx.textBaseline = 'alphabetic';
  ctx.restore();

  const subY = barY + barH + (compact ? 15 : 18);
  ctx.font = `700 13px ${MONO_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = n.sub;
  const leftSub = c.model ? `${c.agentName} · ${c.model}` : c.agentName;
  ctx.fillText(leftSub, lx, subY, halfW - 6);
  ctx.textAlign = 'right';
  ctx.fillStyle = n.win;
  ctx.fillText(`${t('shareStatDrama')} ${c.drama}/100`, rightX, subY, halfW - 6);
  ctx.textAlign = 'left';
  return panelH;
}

function layoutEvidence(ctx, text, w, { compact = false, maxLines = 3, sizes } = {}) {
  if (!text) return null;
  const fSizes = sizes || (compact ? [18, 16, 15, 14] : [22, 20, 18, 16, 15]);
  const fit = wrapFit(ctx, text, w - 128, 700, fSizes, maxLines, MONO_FONT, 1.3);
  const h = compact
    ? 12 + 22 + 6 + fit.lines.length * fit.lh + 11
    : 16 + 26 + 8 + fit.lines.length * fit.lh + 16;
  return { fit, h };
}

function drawEvidencePanel(ctx, x, y, w, c, n, lay, { compact = false, maxH = 0, t } = {}) {
  if (!lay) return;
  const h = maxH || lay.h;
  rr(ctx, x, y, w, h, 10);
  ctx.fillStyle = 'rgba(3,5,12,0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = n.p1;
  ctx.fillRect(x, y + 10, 5, h - 20);
  const label = t('shareEvidenceLabel');
  const lf = compact ? `800 12px ${MONO_FONT}` : `900 14px ${DISPLAY_FONT}`;
  ctx.font = lf;
  const lw = ctx.measureText(label).width + 20;
  const lh = compact ? 20 : 24;
  rr(ctx, x + 16, y + (compact ? 10 : 14), lw, lh, 5);
  ctx.fillStyle = n.p1;
  ctx.fill();
  ctx.fillStyle = n.ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 26, y + (compact ? 10 : 14) + lh / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  const textX = x + 16;
  const textTop = y + (compact ? 10 + lh + 9 : 14 + lh + 12);
  ctx.fillStyle = n.text;
  ctx.font = `700 ${lay.fit.px}px ${MONO_FONT}`;
  lay.fit.lines.forEach((line, i) => ctx.fillText(line, textX, textTop + lay.fit.px * 0.88 + i * lay.fit.lh, w - 30));
}

function layoutAftermath(ctx, c, w, { compact = false, maxQuoteLines = 2 } = {}) {
  if (!c.amAny) return null;
  const lineH = compact ? 22 : 28;
  let h = compact ? 10 : 14;
  h += c.aftermathLines.length * lineH;
  let qfit = null;
  if (c.amAdmitted && c.admitQuote) {
    qfit = wrapFit(ctx, `“${c.admitQuote}”`, w - 104, 600, compact ? [16, 15, 14] : [18, 17, 16], maxQuoteLines, BODY_FONT, 1.28);
    h += qfit.lines.length * qfit.lh + (compact ? 2 : 4);
  }
  h += compact ? 9 : 12;
  return { h, qfit, lineH };
}

function drawAftermathPanel(ctx, x, y, w, c, n, lay, { maxH = 0, compact = false } = {}) {
  if (!lay) return;
  const h = maxH || lay.h;
  const tone = c.amRecovered ? { bg: 'rgba(6,38,22,0.94)', stroke: n.win, fg: '#c6ffd9' } : c.amAdmitted ? { bg: 'rgba(42,30,4,0.94)', stroke: n.accent, fg: '#fff3c4' } : { bg: 'rgba(44,7,28,0.94)', stroke: n.p2, fg: '#ffd2ee' };
  rr(ctx, x, y, w, h, 10);
  ctx.fillStyle = tone.bg;
  ctx.fill();
  ctx.strokeStyle = tone.stroke;
  ctx.lineWidth = 2.5;
  ctx.stroke();
  const badgeX = x + (compact ? 24 : 34);
  const badgeY = y + h / 2;
  if (c.amRecovered) drawCheckBadge(ctx, badgeX, badgeY, compact ? 12 : 18, tone.fg, n.ink);
  else drawWarningBadge(ctx, badgeX, badgeY, compact ? 12 : 18, tone.fg, n.ink);
  let ty = y + (compact ? 10 + 15 : 14 + 20);
  const tx = x + (compact ? 48 : 70);
  ctx.fillStyle = tone.fg;
  ctx.font = `900 ${compact ? 17 : 21}px ${DISPLAY_FONT}`;
  for (const line of c.aftermathLines) {
    ctx.fillText(line.text, tx, ty, w - (tx - x) - 16);
    ty += lay.lineH;
  }
  if (lay.qfit) {
    ctx.font = `600 ${lay.qfit.px}px ${BODY_FONT}`;
    ctx.fillStyle = 'rgba(255,255,255,0.86)';
    lay.qfit.lines.forEach((line, i) => ctx.fillText(line, tx, ty + lay.qfit.px * 0.35 + i * lay.qfit.lh, w - (tx - x) - 16));
  }
}

function drawStatsRow(ctx, x, y, w, h, c, n, { compact = false, t, num }) {
  const gap = compact ? 10 : 12;
  const cw = (w - gap * 2) / 3;
  const cells = [
    [t('shareStatWasted'), c.wasted, n.text],
    [t('shareStatSeverity'), `${c.severity}/5`, n.p1],
    [t('shareStatDrama'), `${c.drama}/100`, n.accent],
  ];
  cells.forEach(([label, value, color], i) => {
    const cx = x + i * (cw + gap);
    rr(ctx, cx, y, cw, h, 8);
    ctx.fillStyle = 'rgba(3,5,12,0.82)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = n.sub;
    ctx.font = `700 ${compact ? 11 : 12}px ${MONO_FONT}`;
    ctx.fillText(label, cx + 12, y + (compact ? 16 : 20), cw - 24);
    const vpx = fitText(ctx, value, cw - 24, 900, compact ? [20, 18, 16, 14] : [25, 22, 19, 16], DISPLAY_FONT);
    ctx.fillStyle = color;
    ctx.font = `900 ${vpx}px ${DISPLAY_FONT}`;
    ctx.fillText(value, cx + 12, y + h - (compact ? 9 : 12), cw - 24);
  });
}

function drawFightCard(ctx, x, y, w, h, {
  side, label, text, n, c, variant, layoutMode, charMode, taunt,
}) {
  const isAi = side === 'ai';
  const border = isAi ? n.p1 : n.p2;
  const grad = ctx.createLinearGradient(x, y, x + w, y + h);
  const colors = isAi ? n.cardAi : n.cardFp;
  grad.addColorStop(0, colors[0]);
  grad.addColorStop(1, colors[1]);
  ctx.save();
  // shadow
  rr(ctx, x + 6, y + 7, w, h, 16);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fill();
  rr(ctx, x, y, w, h, 16);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.save();
  rr(ctx, x, y, w, h, 16);
  ctx.clip();
  drawHalftone(ctx, x, y, w, h, isAi ? 'rgba(120,230,255,0.11)' : 'rgba(255,130,210,0.11)', 16, 2.3);
  // corner speed stripes
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = border;
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    if (isAi) {
      ctx.moveTo(x + w - 150 + i * 24, y);
      ctx.lineTo(x + w - 122 + i * 24, y);
      ctx.lineTo(x + w - 40 + i * 24, y + 70);
      ctx.lineTo(x + w - 68 + i * 24, y + 70);
    } else {
      ctx.moveTo(x + 150 - i * 24, y + h);
      ctx.lineTo(x + 122 - i * 24, y + h);
      ctx.lineTo(x + 40 - i * 24, y + h - 70);
      ctx.lineTo(x + 68 - i * 24, y + h - 70);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // label pill
  ctx.font = `900 15px ${DISPLAY_FONT}`;
  const lw = Math.min(w - 32, Math.ceil(ctx.measureText(label).width) + 26);
  rr(ctx, x + 16, y + 14, lw, 28, 6);
  ctx.fillStyle = border;
  ctx.fill();
  ctx.fillStyle = n.ink;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 29, y + 29, w - 48);
  ctx.textBaseline = 'alphabetic';

  const pal = robotPal(n);
  const robotMode = c.typeKey === 'Stubborn' ? 'stubborn' : c.typeKey === 'Facepalm' ? 'dizzy' : 'smug';
  const wrapped = `“${text}”`;
  let textX, textW, textTopY, avail;
  if (charMode === 'side') {
    const charW = Math.min(220, Math.max(150, Math.floor(w * 0.22)));
    const charScale = charW / 208;
    if (isAi) {
      textX = x + 24;
      textW = w - charW - 46;
      drawRobot(ctx, x + w - charW - 4, y + h - 198 * charScale - 6, charScale, robotMode, pal);
    } else {
      textX = x + charW + 22;
      textW = w - charW - 46;
      drawFlameMascot(ctx, x + 10, y + h - 200 * charScale - 4, charScale, pal);
    }
    textTopY = y + 56;
    avail = h - 56 - 18;
    const fit = wrapFitBox(ctx, wrapped, textW, 800, [34, 30, 27, 24, 21, 19], avail, BODY_FONT, 1.28);
    const blockH = fit.lines.length * fit.lh;
    const startY = textTopY + Math.max(0, (avail - blockH) / 2);
    ctx.fillStyle = n.text;
    ctx.font = `800 ${fit.px}px ${BODY_FONT}`;
    fit.lines.forEach((line, i) => ctx.fillText(line, textX, startY + fit.px * 0.9 + i * fit.lh, textW));
  } else {
    // bottom character, text confined above it
    const charScale = Math.max(0.62, Math.min(0.96, h / 560 * 0.82));
    const charH = 196 * charScale;
    if (isAi) drawRobot(ctx, x + w - 208 * charScale + 16, y + h - charH - 4, charScale, robotMode, pal);
    else drawFlameMascot(ctx, x + 8, y + h - 200 * charScale, charScale, pal);
    textX = x + 22;
    textW = w - 44;
    textTopY = y + 54;
    avail = Math.max(70, h - 54 - charH + 12);
    const fit = wrapFitBox(ctx, wrapped, textW, 800, [31, 28, 25, 22, 20, 18, 16], avail, BODY_FONT, 1.26);
    ctx.fillStyle = n.text;
    ctx.font = `800 ${fit.px}px ${BODY_FONT}`;
    fit.lines.forEach((line, i) => ctx.fillText(line, textX, textTopY + fit.px * 0.92 + i * fit.lh, textW));
  }
  // corner bracket
  ctx.strokeStyle = n.accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  if (taunt) {
    ctx.moveTo(x + w - 30, y + 18);
    ctx.lineTo(x + w - 18, y + 18);
    ctx.lineTo(x + w - 18, y + 30);
  } else {
    ctx.moveTo(x + 18, y + 18);
    ctx.lineTo(x + 30, y + 18);
    ctx.lineTo(x + 18, y + 30);
  }
  ctx.stroke();
  ctx.restore();
}

function drawVsDivider(ctx, cx, cy, n, { horizontal = true, span = 60, radius = 30 } = {}) {
  ctx.save();
  if (horizontal) {
    ctx.strokeStyle = n.accent;
    ctx.globalAlpha = 0.65;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 190, cy);
    ctx.lineTo(cx - 36, cy);
    ctx.moveTo(cx + 36, cy);
    ctx.lineTo(cx + 190, cy);
    ctx.stroke();
    ctx.globalAlpha = 0.35;
    for (let i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.moveTo(cx - 150 + i * 14, cy - 8 - i * 5);
      ctx.lineTo(cx - 80 + i * 14, cy - 8 - i * 5);
      ctx.moveTo(cx + 150 - i * 14, cy + 8 + i * 5);
      ctx.lineTo(cx + 80 - i * 14, cy + 8 + i * 5);
      ctx.stroke();
    }
  } else {
    drawLightningBolt(ctx, cx, cy - span, cy + span, 26, n.accent, n.ink, 3);
  }
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(cx + 4, cy + 5, radius, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.65)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = n.ink;
  ctx.fill();
  ctx.strokeStyle = n.accent;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = n.accent;
  ctx.font = `900 ${Math.round(radius * 0.9)}px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VS', cx, cy + 2);
  ctx.restore();
}

function drawFooter(ctx, M, y, W, c, n, t, compact = false) {
  const innerW = W - M * 2;
  ctx.font = `${compact ? '800 11px' : '800 13px'} ${MONO_FONT}`;
  ctx.fillStyle = n.p1;
  ctx.textAlign = 'left';
  ctx.fillText(t('shareArcadeInsertCoin'), M, y + 13, innerW * 0.62);
  ctx.textAlign = 'right';
  ctx.fillStyle = n.sub;
  ctx.fillText(`${c.tag} · ${c.redactChip}`, W - M, y + 13, innerW * 0.4);
  ctx.textAlign = 'left';
}

export function renderArcadeTemplate(card, c, opts) {
  const { W, H, ratio, variant, t, num } = opts;
  const n = NEONS[variant % NEONS.length];
  const { canvas, ctx } = makeCanvas(W, H);
  const v = variant % 3;
  arcadeBackdrop(ctx, W, H, n, v);

  if (ratio === '16:9') {
    const M = 40;
    const innerW = W - M * 2;
    drawTopBar(ctx, M, W, c, n, 28, t);
    const hudH = drawHud(ctx, M, 62, W, c, n, { centerR: 30, namePx: 22, barH: 22, compact: true, t });
    const statsY = 62 + hudH + 8;
    drawStatsRow(ctx, M, statsY, innerW, 44, c, n, { compact: true, t, num });
    const footerY = H - 46;
    const evLay = layoutEvidence(ctx, c.evidence, innerW * (c.amAny ? 0.57 : 1), { compact: true, maxLines: 2 });
    const amW = (innerW - 14) * 0.43;
    const amLay = layoutAftermath(ctx, c, amW, { compact: true, maxQuoteLines: 2 });
    const hasBottom = Boolean(evLay || amLay);
    const bottomH = hasBottom ? Math.max(94, Math.min(160, Math.ceil(Math.max(evLay?.h || 0, amLay?.h || 0)))) : 0;
    const bottomY = footerY - 10 - bottomH;
    if (evLay) {
      const ew = c.amAny ? innerW * 0.57 : innerW;
      drawEvidencePanel(ctx, M, bottomY, ew, c, n, evLay, { compact: true, maxH: bottomH, t });
      if (amLay) drawAftermathPanel(ctx, M + ew + 14, bottomY, amW, c, n, amLay, { compact: true, maxH: bottomH });
    } else if (amLay) {
      drawAftermathPanel(ctx, M, bottomY, innerW, c, n, amLay, { compact: true, maxH: bottomH });
    }
    const cardsTop = statsY + 44 + 12;
    const cardsBottom = hasBottom ? bottomY - 14 : footerY - 14;
    const cardsH = cardsBottom - cardsTop;
    const gap = 86;
    const cardW = (innerW - gap) / 2;
    drawFightCard(ctx, M, cardsTop, cardW, cardsH, { side: 'ai', label: t('shareArcadePlayer1'), text: c.quote, n, c, variant: v, charMode: 'bottom', taunt: false });
    drawFightCard(ctx, M + cardW + gap, cardsTop, cardW, cardsH, { side: 'fp', label: t('shareArcadePlayer2'), text: c.roast || c.headline, n, c, variant: v, charMode: 'bottom', taunt: true });
    drawVsDivider(ctx, W / 2, cardsTop + cardsH * 0.42, n, { horizontal: false, span: Math.min(120, cardsH * 0.3), radius: 34 });
    drawFooter(ctx, M, footerY, W, c, n, t, true);
  } else if (ratio === '1:1') {
    const M = 34;
    const innerW = W - M * 2;
    drawTopBar(ctx, M, W, c, n, 22, t);
    const hudH = drawHud(ctx, M, 62, W, c, n, { centerR: 27, namePx: 21, barH: 20, compact: true, t });
    const statsY = 62 + hudH + 8;
    drawStatsRow(ctx, M, statsY, innerW, 44, c, n, { compact: true, t, num });
    const footerY = H - 42;
    const evLay = layoutEvidence(ctx, c.evidence, innerW * (c.amAny ? 0.56 : 1), { compact: true, maxLines: 2 });
    const amW = (innerW - 10) * 0.44;
    const amLay = layoutAftermath(ctx, c, amW, { compact: true, maxQuoteLines: 2 });
    const hasBottom = Boolean(evLay || amLay);
    const bottomH = hasBottom ? Math.max(96, Math.min(160, Math.ceil(Math.max(evLay?.h || 0, amLay?.h || 0)))) : 0;
    const bottomY = footerY - 8 - bottomH;
    if (evLay) {
      const ew = c.amAny ? innerW * 0.56 : innerW;
      drawEvidencePanel(ctx, M, bottomY, ew, c, n, evLay, { compact: true, maxH: bottomH, t });
      if (amLay) drawAftermathPanel(ctx, M + ew + 10, bottomY, amW, c, n, amLay, { compact: true, maxH: bottomH });
    } else if (amLay) {
      drawAftermathPanel(ctx, M, bottomY, innerW, c, n, amLay, { compact: true, maxH: bottomH });
    }
    const cardsTop = statsY + 44 + 10;
    const cardsBottom = hasBottom ? bottomY - 12 : footerY - 12;
    const cardsH = cardsBottom - cardsTop;
    const gap = 54;
    const cardW = (innerW - gap) / 2;
    drawFightCard(ctx, M, cardsTop, cardW, cardsH, { side: 'ai', label: t('shareArcadePlayer1'), text: c.quote, n, c, variant: v, charMode: 'bottom', taunt: false });
    drawFightCard(ctx, M + cardW + gap, cardsTop, cardW, cardsH, { side: 'fp', label: t('shareArcadePlayer2'), text: c.roast || c.headline, n, c, variant: v, charMode: 'bottom', taunt: true });
    drawVsDivider(ctx, W / 2, cardsTop + cardsH * 0.42, n, { horizontal: false, span: Math.min(100, cardsH * 0.28), radius: 28 });
    drawFooter(ctx, M, footerY, W, c, n, t, true);
  } else {
    // Portrait: 4:5 and 9:16
    const tall = ratio === '9:16';
    const M = tall ? 38 : 40;
    const innerW = W - M * 2;
    drawTopBar(ctx, M, W, c, n, M - 10, t);
    const hudH = drawHud(ctx, M, M + 36, W, c, n, { centerR: tall ? 34 : 31, namePx: tall ? 27 : 25, barH: tall ? 26 : 23, compact: false, t });
    const contentTop = M + 36 + hudH + 14;
    const footerY = H - M - 22;
    const statsH = tall ? 84 : 76;
    const statsY = footerY - 14 - statsH;

    const evLay = layoutEvidence(ctx, c.evidence, innerW, { compact: false, maxLines: tall ? 3 : 2 });
    const amLay = layoutAftermath(ctx, c, innerW, { compact: false, maxQuoteLines: tall ? 3 : 2 });
    let cursor = statsY - 14;
    let amY = 0;
    let evY = 0;
    if (amLay) { cursor -= amLay.h; amY = cursor; cursor -= 12; }
    if (evLay) { cursor -= evLay.h; evY = cursor; cursor -= 12; }
    const fightTop = contentTop;
    const fightBottom = cursor - 2;
    const gap = tall ? 68 : 58;
    const eachH = Math.max(210, Math.floor((fightBottom - fightTop - gap) / 2));
    drawFightCard(ctx, M, fightTop, innerW, eachH, { side: 'ai', label: t('shareArcadePlayer1'), text: c.quote, n, c, variant: v, charMode: 'side', taunt: false });
    drawVsDivider(ctx, W / 2, fightTop + eachH + gap / 2, n, { horizontal: true, radius: tall ? 32 : 28 });
    drawFightCard(ctx, M, fightTop + eachH + gap, innerW, eachH, { side: 'fp', label: t('shareArcadePlayer2'), text: c.roast || c.headline, n, c, variant: v, charMode: 'side', taunt: true });
    if (evLay) drawEvidencePanel(ctx, M, evY, innerW, c, n, evLay, { compact: false, maxH: evLay.h, t });
    if (amLay) drawAftermathPanel(ctx, M, amY, innerW, c, n, amLay, { compact: false, maxH: amLay.h });
    drawStatsRow(ctx, M, statsY, innerW, statsH, c, n, { compact: false, t, num });
    drawFooter(ctx, M, footerY, W, c, n, t, false);
  }

  arcadeFrame(ctx, W, H, n);
  return canvas;
}