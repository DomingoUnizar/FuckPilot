// Wanted poster template: torn parchment, woodcut typography, sepia mugshot and a real-data bounty strip.
import {
  DISPLAY_FONT, MONO_FONT, BODY_FONT, SLAB_FONT, SERIF_FONT,
  makeCanvas, makeRng, rr, wrapFit, fitText,
  drawRobot, drawHalftone, drawPaperNoise, drawPaperStains, drawTornPaper,
  drawStar, drawCheckBadge, drawWarningBadge, clamp,
} from './moment-kit.js';

const WANTED_TONES = [
  { paper: '#e7d2a0', paperDark: '#d3b37a', edge: '#9c6f37', ink: '#2a190c', red: '#8c1d13', tint: '#dcc18b', bgA: '#2c1a10', bgB: '#120904' },
  { paper: '#e2d3aa', paperDark: '#c9b380', edge: '#8a7442', ink: '#24180d', red: '#902418', tint: '#d6c59a', bgA: '#1e2a22', bgB: '#0b110d' },
  { paper: '#ddc08a', paperDark: '#c29f61', edge: '#7c5527', ink: '#24140a', red: '#80170f', tint: '#cfb17a', bgA: '#2f160d', bgB: '#130704' },
];

function clipPoly(ctx, pts) {
  ctx.beginPath();
  pts.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
  ctx.closePath();
  ctx.clip();
}

function woodBackground(ctx, W, H, tone, seed) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, tone.bgA);
  g.addColorStop(1, tone.bgB);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  const rng = makeRng(seed + 77);
  // vertical planks
  const plankW = 86;
  for (let px = 0, i = 0; px < W; px += plankW, i++) {
    ctx.fillStyle = i % 2 ? 'rgba(255,210,150,0.045)' : 'rgba(0,0,0,0.10)';
    ctx.fillRect(px, 0, plankW, H);
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(px, 0, 2.5, H);
    ctx.strokeStyle = 'rgba(255,220,170,0.06)';
    ctx.lineWidth = 1.2;
    for (let k = 0; k < 3; k++) {
      const gx = px + 14 + rng() * (plankW - 24);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.bezierCurveTo(gx + (rng() - 0.5) * 24, H * 0.3, gx + (rng() - 0.5) * 24, H * 0.7, gx + (rng() - 0.5) * 18, H);
      ctx.stroke();
    }
  }
  drawPaperNoise(ctx, 0, 0, W, H, '#000000', { count: 420, seed: seed + 3, alpha: 0.22, fibers: 18 });
}

function parchment(ctx, W, H, tone, seed, variant) {
  // outer dark silhouette then torn sheet with drop shadow
  const outer = drawTornPaper(ctx, 18, 18, W - 36, H - 36, 'rgba(0,0,0,0.55)', seed + 2, 9);
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetY = 10;
  const innerSeed = seed + variant * 11;
  const pts = drawTornPaper(ctx, 30, 30, W - 60, H - 60, tone.paper, innerSeed, 8);
  ctx.restore();
  ctx.save();
  clipPoly(ctx, pts);
  // aged darker rim
  const rg = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.32, W / 2, H / 2, Math.max(W, H) * 0.68);
  rg.addColorStop(0, 'rgba(0,0,0,0)');
  rg.addColorStop(0.72, 'rgba(90,52,16,0.06)');
  rg.addColorStop(1, 'rgba(70,38,10,0.42)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, W, H);
  drawPaperNoise(ctx, 0, 0, W, H, tone.ink, { count: 760, seed: innerSeed + 5, alpha: 0.10, fibers: 40 });
  drawPaperStains(ctx, 0, 0, W, H, tone.edge, { seed: innerSeed + 9, count: 12, alpha: 0.12 });
  // crease lines
  ctx.strokeStyle = 'rgba(70,40,12,0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(W * 0.5, 0);
  ctx.lineTo(W * 0.5 + 6, H);
  ctx.moveTo(0, H * 0.46);
  ctx.lineTo(W, H * 0.47);
  ctx.stroke();
  ctx.restore();
  // inner double ink frame
  const fx = 66, fy = 66, fw = W - 132, fh = H - 132;
  ctx.strokeStyle = tone.ink;
  ctx.globalAlpha = 0.82;
  ctx.lineWidth = 3;
  ctx.strokeRect(fx, fy, fw, fh);
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.5;
  ctx.strokeRect(fx + 7, fy + 7, fw - 14, fh - 14);
  ctx.globalAlpha = 1;
  return { fx, fy, fw, fh, inner: { x: 70, y: 70, w: W - 140, h: H - 140 }, pts, outer };
}

function drawCowboyHat(ctx, rx, ry, s, tone, style = 0) {
  ctx.save();
  ctx.translate(rx, ry);
  ctx.scale(s, s);
  ctx.fillStyle = tone.ink;
  ctx.strokeStyle = tone.ink;
  if (style === 2) {
    // bowler / round cap
    ctx.beginPath();
    ctx.ellipse(100, 38, 76, 13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(58, 38);
    ctx.quadraticCurveTo(56, 2, 100, 0);
    ctx.quadraticCurveTo(144, 2, 142, 38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tone.red;
    ctx.fillRect(62, 27, 76, 8);
  } else if (style === 1) {
    // flat ranger hat with tall crown
    ctx.beginPath();
    ctx.moveTo(40, 36);
    ctx.quadraticCurveTo(100, 54, 160, 36);
    ctx.quadraticCurveTo(148, 26, 138, 26);
    ctx.lineTo(130, -2);
    ctx.quadraticCurveTo(100, -10, 70, -2);
    ctx.lineTo(62, 26);
    ctx.quadraticCurveTo(52, 26, 40, 36);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tone.red;
    ctx.fillRect(68, 18, 64, 7);
  } else {
    // classic curved cowboy hat
    ctx.beginPath();
    ctx.moveTo(12, 38);
    ctx.quadraticCurveTo(48, 32, 62, 34);
    ctx.lineTo(68, 0);
    ctx.quadraticCurveTo(100, -12, 132, 0);
    ctx.lineTo(138, 34);
    ctx.quadraticCurveTo(152, 32, 188, 38);
    ctx.quadraticCurveTo(164, 58, 100, 50);
    ctx.quadraticCurveTo(36, 58, 12, 38);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = tone.red;
    ctx.beginPath();
    ctx.moveTo(65, 27);
    ctx.quadraticCurveTo(100, 34, 135, 27);
    ctx.lineTo(136, 35);
    ctx.quadraticCurveTo(100, 43, 64, 35);
    ctx.closePath();
    ctx.fill();
  }
  // woodcut hatching on hat
  ctx.strokeStyle = tone.paper;
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 6; i++) {
    ctx.beginPath();
    ctx.moveTo(74 + i * 9, 2 + (style === 2 ? 6 : 4));
    ctx.lineTo(70 + i * 9, 24);
    ctx.stroke();
  }
  ctx.restore();
}

function drawTitle(ctx, cx, y, maxW, c, tone, t, { px = 108 } = {}) {
  const raw = t('shareWantedTitle').toUpperCase();
  const size = fitText(ctx, raw, maxW, 900, [px, Math.round(px * 0.88), Math.round(px * 0.76), Math.round(px * 0.64), Math.round(px * 0.52)], SLAB_FONT);
  ctx.font = `900 ${size}px ${SLAB_FONT}`;
  ctx.textAlign = 'center';
  // carved shadow
  ctx.fillStyle = tone.edge;
  ctx.globalAlpha = 0.55;
  ctx.fillText(raw, cx + 4, y + size * 0.82 + 5, maxW);
  ctx.globalAlpha = 1;
  ctx.fillStyle = tone.ink;
  ctx.fillText(raw, cx, y + size * 0.82, maxW);
  ctx.textAlign = 'left';
  return size * 0.9;
}

function drawOrnament(ctx, cx, y, w, tone, t) {
  ctx.strokeStyle = tone.ink;
  ctx.fillStyle = tone.ink;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - w / 2, y);
  ctx.lineTo(cx - 20, y);
  ctx.moveTo(cx + 20, y);
  ctx.lineTo(cx + w / 2, y);
  ctx.stroke();
  drawStar(ctx, cx, y, 8, 3.4, 5, tone.ink);
}

function drawMugshot(ctx, x, y, w, h, c, tone, t, { variant = 0, seed = 3 } = {}) {
  // frame
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x - 5, y - 5, w + 10, h + 10);
  ctx.fillStyle = tone.paperDark;
  ctx.fillRect(x, y, w, h);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  drawHalftone(ctx, x, y, w, h, 'rgba(42,25,12,0.25)', 12, 2.6);
  const rg = ctx.createRadialGradient(x + w / 2, y + h * 0.42, 10, x + w / 2, y + h * 0.42, Math.max(w, h) * 0.62);
  rg.addColorStop(0, 'rgba(255,244,214,0.45)');
  rg.addColorStop(1, 'rgba(70,40,12,0.35)');
  ctx.fillStyle = rg;
  ctx.fillRect(x, y, w, h);
  // vertical height chart ticks
  ctx.strokeStyle = 'rgba(42,25,12,0.28)';
  ctx.lineWidth = 2;
  for (let i = 1; i <= 7; i++) {
    const ly = y + (h - 46) * (i / 8);
    ctx.beginPath();
    ctx.moveTo(x, ly);
    ctx.lineTo(x + (i % 2 ? 18 : 28), ly);
    ctx.stroke();
  }
  ctx.restore();

  const placardH = Math.min(56, Math.max(44, Math.round(h * 0.16)));
  const robotAreaH = h - placardH - 8;
  const scale = Math.min((w - 60) / 208, (robotAreaH - 40) / 218);
  const rw = 208 * scale;
  const rx = x + (w - rw) / 2;
  const ry = y + 34 + Math.max(0, (robotAreaH - 60 - 196 * scale) / 2);
  const pal = {
    robotBody: tone.paperDark, robotLight: tone.paper, robotDark: tone.edge,
    robotScreen: '#1b1008', robotGlow: tone.paper, robotLine: tone.ink, accent: tone.red,
    robotLabel: tone.ink,
  };
  const mode = c.typeKey === 'Stubborn' ? 'stubborn' : c.typeKey === 'Facepalm' ? 'dizzy' : 'smug';
  drawRobot(ctx, rx, ry, scale, mode, pal);
  drawCowboyHat(ctx, rx, ry, scale, tone, variant % 3);
  // placard
  ctx.fillStyle = tone.ink;
  ctx.fillRect(x + 8, y + h - placardH, w - 16, placardH - 4);
  ctx.strokeStyle = tone.paper;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 13, y + h - placardH + 5, w - 26, placardH - 14);
  const placardText = `${c.tag} · ${c.typeLabel.toUpperCase()}`;
  const pSize = fitText(ctx, placardText, w - 56, 900, [22, 20, 18, 16, 14], MONO_FONT);
  ctx.fillStyle = tone.paper;
  ctx.font = `900 ${pSize}px ${MONO_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(placardText, x + w / 2, y + h - placardH + (placardH - 4) / 2 + 1, w - 40);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  // stamp corner seal
  ctx.save();
  ctx.translate(x + w - 46, y + 44);
  ctx.rotate(0.14);
  ctx.strokeStyle = tone.red;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 30, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(0, 0, 24, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = tone.red;
  ctx.font = `900 16px ${SLAB_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AI', 0, -2);
  ctx.font = `800 8px ${MONO_FONT}`;
  ctx.fillText(t('shareWantedStamp'), 0, 12, 40);
  ctx.restore();
}

function drawCrime(ctx, cx, y, w, c, tone, t, { center = true, px = 40 } = {}) {
  ctx.textAlign = center ? 'center' : 'left';
  const tx = center ? cx : cx - w / 2;
  ctx.font = `900 13px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.fillText(`◆ ${t('shareWantedFor').toUpperCase()} ◆`, tx, y + 14, w);
  const crimeText = [c.typeLabel, ...c.extraTypeLabels].join(' · ').toUpperCase();
  const size = fitText(ctx, crimeText, w, 900, [px, Math.round(px * 0.86), Math.round(px * 0.74), Math.round(px * 0.62), 24], SLAB_FONT);
  ctx.font = `900 ${size}px ${SLAB_FONT}`;
  ctx.fillStyle = tone.ink;
  ctx.fillText(crimeText, tx, y + 22 + size * 0.84, w);
  ctx.textAlign = 'left';
  return 30 + size * 0.9 + 8;
}

function drawTextBlock(ctx, x, y, w, label, text, tone, {
  sizes = [26, 23, 21, 19, 17], maxLines = 4, weight = 600, family = SERIF_FONT, quote = false, mono = false, color = null,
} = {}) {
  if (!text) return 0;
  const body = quote ? `“${text}”` : text;
  const fam = mono ? MONO_FONT : family;
  const fit = wrapFit(ctx, body, w, weight, sizes, maxLines, fam, 1.28);
  ctx.font = `900 13px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.fillText(`▸ ${label.toUpperCase()}`, x, y + 13, w);
  ctx.font = `${weight} ${fit.px}px ${fam}`;
  ctx.fillStyle = color || tone.ink;
  fit.lines.forEach((line, i) => ctx.fillText(line, x, y + 24 + fit.px * 0.86 + i * fit.lh, w));
  return 24 + fit.lines.length * fit.lh + 8;
}

function drawEvidencePlate(ctx, x, y, w, c, tone, t, { sizes = [20, 18, 16, 15], maxLines = 3 } = {}) {
  const fit = wrapFit(ctx, c.evidence || '—', w - 34, 700, sizes, maxLines, MONO_FONT, 1.3);
  const h = 14 + 22 + 8 + fit.lines.length * fit.lh + 14;
  ctx.fillStyle = tone.tint;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(x, y, w, h);
  ctx.save();
  ctx.setLineDash([4, 3]);
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 5, y + 5, w - 10, h - 10);
  ctx.restore();
  ctx.font = `900 12.5px ${BODY_FONT}`;
  ctx.fillStyle = tone.ink;
  ctx.fillText(`⌖ ${t('shareEvidenceLabel').toUpperCase()}`, x + 16, y + 24, w - 120);
  // stamp
  ctx.save();
  ctx.translate(x + w - 62, y + 22);
  ctx.rotate(-0.1);
  ctx.strokeStyle = tone.red;
  ctx.lineWidth = 2.4;
  rr(ctx, -46, -12, 92, 24, 3);
  ctx.stroke();
  ctx.fillStyle = tone.red;
  ctx.font = `900 11px ${BODY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(t('shareStampCaught').toUpperCase(), 0, 1, 84);
  ctx.restore();
  ctx.font = `700 ${fit.px}px ${MONO_FONT}`;
  ctx.fillStyle = tone.ink;
  fit.lines.forEach((line, i) => ctx.fillText(line, x + 16, y + 14 + 22 + 18 + fit.px * 0.7 + i * fit.lh, w - 32));
  return h;
}

function drawStatusBlock(ctx, x, y, w, c, tone, t, { quoteSizes = [18, 16, 15], maxQuoteLines = 2, compact = false } = {}) {
  const label = t('shareWantedStatus').toUpperCase();
  if (!c.amAny) {
    const h = compact ? 38 : 46;
    ctx.strokeStyle = tone.ink;
    ctx.globalAlpha = 0.55;
    ctx.lineWidth = 1.4;
    ctx.setLineDash([5, 4]);
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
    ctx.font = `900 12px ${BODY_FONT}`;
    ctx.fillStyle = tone.ink;
    ctx.fillText(`◆ ${label}`, x + 12, y + 18);
    ctx.font = `700 ${compact ? 13 : 14}px ${BODY_FONT}`;
    ctx.fillStyle = tone.red;
    ctx.fillText(c.noFollowUp, x + 12, y + (compact ? 33 : 38), w - 24);
    return h;
  }
  const qfit = c.amAdmitted && c.admitQuote ? wrapFit(ctx, `“${c.admitQuote}”`, w - 28, 600, quoteSizes, maxQuoteLines, SERIF_FONT, 1.24) : null;
  const lineH = compact ? 20 : 24;
  let h = 12 + 20 + c.aftermathLines.length * lineH + (qfit ? 4 + qfit.lines.length * qfit.lh : 0) + 10;
  ctx.fillStyle = c.amRecovered ? 'rgba(38,92,54,0.17)' : c.amAdmitted ? 'rgba(160,112,14,0.18)' : 'rgba(140,29,19,0.15)';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = tone.ink;
  ctx.lineWidth = 1.8;
  ctx.strokeRect(x, y, w, h);
  ctx.font = `900 12px ${BODY_FONT}`;
  ctx.fillStyle = tone.red;
  ctx.fillText(`◆ ${label}`, x + 12, y + 20);
  let ty = y + 12 + 20 + lineH;
  ctx.font = `900 ${compact ? 15 : 17}px ${BODY_FONT}`;
  ctx.fillStyle = tone.ink;
  for (const line of c.aftermathLines) {
    ctx.fillText(`${line.kind === 'recovered' || line.kind === 'admit' ? '✓' : '!'} ${line.text}`, x + 12, ty - lineH + 10, w - 24);
    ty += lineH;
  }
  if (qfit) {
    ctx.font = `italic 600 ${qfit.px}px ${SERIF_FONT}`;
    ctx.fillStyle = 'rgba(42,25,12,0.82)';
    qfit.lines.forEach((line, i) => ctx.fillText(line, x + 12, ty - lineH + 6 + qfit.px * 0.56 + i * qfit.lh, w - 24));
  }
  return h;
}

function drawStatsStrip(ctx, x, y, w, h, c, tone, t) {
  const gap = 12;
  const cw = (w - gap * 2) / 3;
  const cells = [
    { label: t('shareStatSeverity'), value: `${c.severity}/5`, fill: tone.tint, color: tone.ink, sub: tone.ink },
    { label: t('shareStatDrama'), value: `${c.drama}/100`, fill: tone.ink, color: tone.paper, sub: tone.paperDark },
    { label: t('shareStatWasted'), value: c.wasted, fill: tone.tint, color: tone.ink, sub: tone.ink },
  ];
  cells.forEach((cell, i) => {
    const cx = x + i * (cw + gap);
    ctx.fillStyle = cell.fill;
    ctx.fillRect(cx, y, cw, h);
    ctx.strokeStyle = tone.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(cx, y, cw, h);
    ctx.font = `900 12px ${BODY_FONT}`;
    ctx.fillStyle = cell.fill === tone.ink ? tone.red : tone.red;
    ctx.fillText(cell.label.toUpperCase(), cx + 14, y + 21, cw - 28);
    const vpx = fitText(ctx, cell.value, cw - 28, 900, [30, 26, 22, 19, 16], SLAB_FONT);
    ctx.fillStyle = cell.color;
    ctx.font = `900 ${vpx}px ${SLAB_FONT}`;
    ctx.fillText(cell.value, cx + 14, y + h - 14, cw - 28);
  });
}

function drawFooter(ctx, x, y, w, c, tone, t, { compact = false } = {}) {
  ctx.strokeStyle = tone.ink;
  ctx.globalAlpha = 0.6;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + w, y);
  ctx.stroke();
  ctx.globalAlpha = 1;
  ctx.font = `${compact ? '700 11px' : '800 13px'} ${MONO_FONT}`;
  ctx.fillStyle = tone.ink;
  ctx.fillText(`FuckPilot · ${t('shareFooterSlogan')}`, x, y + (compact ? 17 : 21), w * 0.6);
  ctx.textAlign = 'right';
  ctx.fillStyle = tone.red;
  ctx.fillText(`${c.tag} · ${c.redactChip} · ${c.realBadge}`, x + w, y + (compact ? 17 : 21), w * 0.46);
  ctx.textAlign = 'left';
}

export function renderWantedTemplate(card, c, opts) {
  const { W, H, ratio, variant, t, num } = opts;
  const tone = WANTED_TONES[variant % WANTED_TONES.length];
  const { canvas, ctx } = makeCanvas(W, H);
  const v = variant % 3;
  const seed = 200 + v * 19;
  woodBackground(ctx, W, H, tone, seed);
  const pg = parchment(ctx, W, H, tone, seed, v);

  if (ratio === '16:9') {
    const leftX = 70;
    const leftW = 392;
    drawStarsRow(ctx, leftX + leftW / 2, 76, tone, 5);
    const titleSize = fitText(ctx, t('shareWantedTitle').toUpperCase(), leftW, 900, [82, 70, 58, 48], SLAB_FONT);
    ctx.font = `900 ${titleSize}px ${SLAB_FONT}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = tone.edge; ctx.globalAlpha = 0.5;
    ctx.fillText(t('shareWantedTitle').toUpperCase(), leftX + leftW / 2 + 3, 96 + titleSize * 0.82 + 4, leftW);
    ctx.globalAlpha = 1; ctx.fillStyle = tone.ink;
    ctx.fillText(t('shareWantedTitle').toUpperCase(), leftX + leftW / 2, 96 + titleSize * 0.82, leftW);
    ctx.textAlign = 'left';
    ctx.font = `900 13px ${BODY_FONT}`;
    ctx.fillStyle = tone.ink;
    ctx.textAlign = 'center';
    ctx.fillText(t('shareWantedSub').toUpperCase(), leftX + leftW / 2, 96 + titleSize * 0.82 + 24, leftW);
    ctx.textAlign = 'left';
    drawMugshot(ctx, leftX, 206, leftW, 430, c, tone, t, { variant: v, seed });
    // right area
    const rx = 512;
    const rw = 1510 - rx;
    let cy = 70;
    const crimeH = drawCrime(ctx, rx + rw / 2, cy, rw, c, tone, t, { center: true, px: 44 });
    cy += crimeH + 8;
    drawOrnament(ctx, rx + rw / 2, cy, rw, tone, t);
    cy += 16;
    const colGap = 28;
    const colW = (rw - colGap) / 2;
    // col 1 quote + roast
    let y1 = cy;
    y1 += drawTextBlock(ctx, rx, y1, colW, t('shareWantedAlias'), c.quote, tone, { quote: true, sizes: [27, 24, 21, 19, 17], maxLines: 4, family: SERIF_FONT });
    y1 += 4;
    y1 += drawTextBlock(ctx, rx, y1, colW, t('shareCaseRoast'), c.roast || c.headline, tone, { sizes: [25, 22, 20, 18, 16], maxLines: 4, weight: 700, family: SERIF_FONT });
    // col 2 evidence + status (bounded)
    let y2 = cy;
    y2 += drawEvidencePlate(ctx, rx + colW + colGap, y2, colW, c, tone, t, { sizes: [19, 17, 15, 14], maxLines: 3 });
    y2 += 12;
    drawStatusBlock(ctx, rx + colW + colGap, y2, colW, c, tone, t, { quoteSizes: [17, 15, 14], maxQuoteLines: 2, compact: true });
    // stats full right width
    const statsY = 662;
    drawStatsStrip(ctx, rx, statsY, rw, 92, c, tone, t);
    drawFooter(ctx, rx, 790, rw, c, tone, t, { compact: true });
    // left footer small
    ctx.font = `700 10px ${MONO_FONT}`;
    ctx.fillStyle = tone.ink;
    ctx.textAlign = 'center';
    ctx.fillText(`${c.tag} · fuckpilot.todomingo.company`, leftX + leftW / 2, 792, leftW);
    ctx.textAlign = 'left';
    return canvas;
  }

  if (ratio === '1:1') {
    const cx = W / 2;
    drawStarsRow(ctx, cx, 64, tone, v === 1 ? 3 : 5);
    const titleH = drawTitle(ctx, cx, 76, 860, c, tone, t, { px: 82 });
    ctx.font = `900 12.5px ${BODY_FONT}`;
    ctx.fillStyle = tone.ink;
    ctx.textAlign = 'center';
    ctx.fillText(t('shareWantedSub').toUpperCase(), cx, 76 + titleH * 0.82 + 22, 820);
    ctx.textAlign = 'left';
    // main row: mugshot left, details right
    const mainTop = 184;
    const photoW = 378;
    const photoH = 456;
    const photoX = 68;
    drawMugshot(ctx, photoX, mainTop, photoW, photoH, c, tone, t, { variant: v, seed });
    const rx = photoX + photoW + 34;
    const rw = W - 68 - rx;
    let ry = mainTop - 2;
    ry += drawCrime(ctx, rx + rw / 2, ry, rw, c, tone, t, { center: true, px: 36 });
    ry += 4;
    ry += drawTextBlock(ctx, rx, ry, rw, t('shareWantedAlias'), c.quote, tone, { quote: true, sizes: [25, 22, 20, 18, 16], maxLines: 3 });
    ry += drawTextBlock(ctx, rx, ry, rw, t('shareCaseRoast'), c.roast || c.headline, tone, { sizes: [23, 21, 19, 17, 15], maxLines: 3, weight: 700 });
    ry += drawEvidencePlate(ctx, rx, ry, rw, c, tone, t, { sizes: [17, 15, 14], maxLines: 2 });
    // status + stats full width below
    const statusY = 652;
    const statusH = drawStatusBlock(ctx, 68, statusY, W - 136, c, tone, t, { quoteSizes: [16, 15, 14], maxQuoteLines: 1, compact: true });
    const statsY = 786;
    drawStatsStrip(ctx, 68, statsY, W - 136, 92, c, tone, t);
    drawFooter(ctx, 68, 926, W - 136, c, tone, t, { compact: true });
    return canvas;
  }

  if (ratio === '9:16') {
    const cx = W / 2;
    const innerX = 84;
    const innerW = W - innerX * 2;
    drawStarsRow(ctx, cx, 78, tone, v === 1 ? 3 : 5);
    const titleH = drawTitle(ctx, cx, 92, 720, c, tone, t, { px: 106 });
    ctx.font = `900 14px ${BODY_FONT}`;
    ctx.fillStyle = tone.ink;
    ctx.textAlign = 'center';
    ctx.fillText(t('shareWantedSub').toUpperCase(), cx, 92 + titleH * 0.82 + 26, 700);
    ctx.textAlign = 'left';
    const photoW = 438;
    const photoH = 386;
    drawMugshot(ctx, cx - photoW / 2, 236, photoW, photoH, c, tone, t, { variant: v, seed });
    let y = 236 + photoH + 18;
    const crimeH = drawCrime(ctx, cx, y, innerW, c, tone, t, { center: true, px: 40 });
    y += crimeH + 4;
    y += drawTextBlock(ctx, innerX, y, innerW, t('shareWantedAlias'), c.quote, tone, { quote: true, sizes: [29, 26, 24, 22, 20], maxLines: 3 });
    y += drawTextBlock(ctx, innerX, y, innerW, t('shareCaseRoast'), c.roast || c.headline, tone, { sizes: [28, 25, 23, 21, 19], maxLines: 3, weight: 700 });
    y += drawEvidencePlate(ctx, innerX, y, innerW, c, tone, t, { sizes: [20, 18, 16, 15], maxLines: 3 });
    y += 10;
    y += drawStatusBlock(ctx, innerX, y, innerW, c, tone, t, { quoteSizes: [18, 16, 15], maxQuoteLines: 2, compact: true });
    y += 14;
    drawStatsStrip(ctx, innerX, Math.min(y, 1312), innerW, 94, c, tone, t);
    drawFooter(ctx, innerX, 1412, innerW, c, tone, t, { compact: false });
    return canvas;
  }

  // 4:5
  const cx = W / 2;
  const innerX = 84;
  const innerW = W - innerX * 2;
  drawStarsRow(ctx, cx, 86, tone, v === 1 ? 3 : 5);
  const titleH = drawTitle(ctx, cx, 102, 760, c, tone, t, { px: 110 });
  ctx.font = `900 15px ${BODY_FONT}`;
  ctx.fillStyle = tone.ink;
  ctx.textAlign = 'center';
  ctx.fillText(t('shareWantedSub').toUpperCase(), cx, 102 + titleH * 0.82 + 26, 700);
  ctx.textAlign = 'left';
  const photoW = 438;
  const photoH = 318;
  drawMugshot(ctx, cx - photoW / 2, 268, photoW, photoH, c, tone, t, { variant: v, seed });
  let y = 268 + photoH + 14;
  const crimeH = drawCrime(ctx, cx, y, innerW, c, tone, t, { center: true, px: 42 });
  y += crimeH + 2;
  const gap = 30;
  const colW = (innerW - gap) / 2;
  let yl = y;
  yl += drawTextBlock(ctx, innerX, yl, colW, t('shareWantedAlias'), c.quote, tone, { quote: true, sizes: [24, 22, 20, 18, 16], maxLines: 4 });
  yl += drawTextBlock(ctx, innerX, yl, colW, t('shareCaseRoast'), c.roast || c.headline, tone, { sizes: [23, 21, 19, 17, 15], maxLines: 4, weight: 700 });
  let yr = y;
  yr += drawEvidencePlate(ctx, innerX + colW + gap, yr, colW, c, tone, t, { sizes: [18, 16, 15, 14], maxLines: 3 });
  yr += 10;
  drawStatusBlock(ctx, innerX + colW + gap, yr, colW, c, tone, t, { quoteSizes: [16, 15, 14], maxQuoteLines: 2, compact: true });
  drawStatsStrip(ctx, innerX, 1076, innerW, 86, c, tone, t);
  drawFooter(ctx, innerX, 1186, innerW, c, tone, t, { compact: true });
  return canvas;
}

function drawStarsRow(ctx, cx, y, tone, count) {
  const n = count || 5;
  const gap = 36;
  const start = cx - ((n - 1) * gap) / 2;
  for (let i = 0; i < n; i++) drawStar(ctx, start + i * gap, y, 12, 5, 5, tone.ink);
}