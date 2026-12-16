// Manga panels template: black-and-white multi-panel page with speed lines, screentone, speech balloons and one red seal.
import {
  DISPLAY_FONT, MONO_FONT, BODY_FONT,
  makeCanvas, makeRng, rr, wrapFit, wrapFitBox, fitText, wrapLines,
  drawRobot, drawFlameMascot, drawHalftone, drawBurstLines, drawCheckBadge, drawWarningBadge,
  drawLines, drawVignette, clamp,
} from './moment-kit.js';

const INK = '#0b0b0c';
const PAPER = '#f8f7f2';
const GREY = '#d7d5ce';
const RED = '#c2181b';

const MONO_PAL = {
  robotBody: '#ffffff', robotLight: '#ffffff', robotDark: '#bdbdbd', robotScreen: '#111111',
  robotGlow: '#ffffff', robotLine: INK, accent: INK, robotLabel: '#ffffff',
  flame: '#ffffff', flameHot: '#cfcfcf', flameLine: INK,
  bubbleBg: '#ffffff', bubbleText: INK, bubbleBorder: INK,
};

function paperBase(ctx, W, H, seed) {
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  const rng = makeRng(seed + 41);
  ctx.fillStyle = 'rgba(11,11,12,0.05)';
  for (let i = 0; i < 420; i++) {
    const s = rng() < 0.8 ? 1 : 2;
    ctx.fillRect(rng() * W, rng() * H, s, s);
  }
}

function panelRects(ratio, n, x, y, w, h, variant, g) {
  const rects = [];
  const out = (rx, ry, rw, rh) => { rects.push({ x: rx, y: ry, w: rw, h: rh }); };
  if (n === 1) { out(x, y, w, h); return rects; }
  if (ratio === '9:16') {
    const ph = (h - g * (n - 1)) / n;
    for (let i = 0; i < n; i++) out(x, y + i * (ph + g), w, ph);
    return rects;
  }
  if (ratio === '16:9') {
    const pw = (w - g * (n - 1)) / n;
    for (let i = 0; i < n; i++) out(x + i * (pw + g), y, pw, h);
    return rects;
  }
  const v = variant % 3;
  if (n === 4) {
    if (v === 1) {
      const avail = h - g * 2;
      const h1 = avail * 0.28, h2 = avail * 0.36, h3 = avail - h1 - h2;
      out(x, y, w, h1);
      const pw = (w - g) / 2;
      out(x, y + h1 + g, pw, h2);
      out(x + pw + g, y + h1 + g, pw, h2);
      out(x, y + h1 + h2 + g * 2, w, h3);
    } else if (v === 2) {
      const ph = (h - g) / 2;
      const w1 = (w - g) * 0.58, w2 = w - g - w1;
      out(x, y, w1, ph);
      out(x + w1 + g, y, w2, ph);
      out(x, y + ph + g, w2, ph);
      out(x + w2 + g, y + ph + g, w1, ph);
    } else {
      const pw = (w - g) / 2, ph = (h - g) / 2;
      out(x, y, pw, ph);
      out(x + pw + g, y, pw, ph);
      out(x, y + ph + g, pw, ph);
      out(x + pw + g, y + ph + g, pw, ph);
    }
  } else if (n === 3) {
    if (v === 1) {
      const lw = (w - g) * 0.46;
      const rw = w - g - lw;
      const rh = (h - g) / 2;
      out(x, y, lw, h);
      out(x + lw + g, y, rw, rh);
      out(x + lw + g, y + rh + g, rw, rh);
    } else {
      const th = (h - g) * 0.44;
      const bh = h - g - th;
      const pw = (w - g) / 2;
      out(x, y, w, th);
      out(x, y + th + g, pw, bh);
      out(x + pw + g, y + th + g, pw, bh);
    }
  } else {
    if (v === 1) {
      const pw = (w - g) / 2;
      out(x, y, pw, h);
      out(x + pw + g, y, pw, h);
    } else {
      const ph = (h - g) / 2;
      out(x, y, w, ph);
      out(x, y + ph + g, w, ph);
    }
  }
  return rects;
}

function drawLabelPill(ctx, x, y, text, maxW, { inverted = false, px = 13 } = {}) {
  ctx.font = `900 ${px}px ${DISPLAY_FONT}`;
  const label = text.toUpperCase();
  const tw = Math.min(maxW - 22, ctx.measureText(label).width);
  const w = Math.min(maxW, tw + 24);
  rr(ctx, x, y, w, 28, 3);
  ctx.fillStyle = inverted ? PAPER : INK;
  ctx.fill();
  if (inverted) { ctx.strokeStyle = INK; ctx.lineWidth = 2; ctx.stroke(); }
  ctx.fillStyle = inverted ? INK : PAPER;
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 12, y + 15, maxW - 24);
  ctx.textBaseline = 'alphabetic';
  return w;
}

function drawSpeechBox(ctx, { x, y, w, lines, px, lh, kind = 'speech', tail = 'right', inverted = false }) {
  const padX = 20, padY = 18;
  const h = padY * 2 + lines.length * lh;
  const fill = PAPER;
  ctx.save();
  if (kind === 'narration') {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + 5, y + 5, w, h);
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.strokeRect(x, y, w, h);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(x + 6, y + 6, w - 12, h - 12);
  } else if (kind === 'aftermath') {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + 5, y + 5, w, h);
    ctx.fillStyle = fill;
    rr(ctx, x, y, w, h, 10);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();
  } else {
    rr(ctx, x + 5, y + 5, w, h, 26);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fill();
    rr(ctx, x, y, w, h, 26);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    // tail
    const tx = tail === 'right' ? x + w - 58 : x + 54;
    ctx.beginPath();
    if (tail === 'right') {
      ctx.moveTo(tx - 18, y + h - 4);
      ctx.lineTo(tx + 16, y + h - 4);
      ctx.lineTo(tx + 44, y + h + 30);
    } else {
      ctx.moveTo(tx - 16, y + h - 4);
      ctx.lineTo(tx + 18, y + h - 4);
      ctx.lineTo(tx - 42, y + h + 30);
    }
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.stroke();
    // hide seam
    ctx.beginPath();
    ctx.moveTo(tx - 14, y + h - 3);
    ctx.lineTo(tx + 16, y + h - 3);
    ctx.strokeStyle = fill;
    ctx.lineWidth = 7;
    ctx.stroke();
  }
  ctx.fillStyle = INK;
  ctx.font = `800 ${px}px ${kind === 'narration' ? MONO_FONT : BODY_FONT}`;
  lines.forEach((line, i) => ctx.fillText(line, x + padX, y + padY + px * 0.9 + i * lh, w - padX * 2));
  ctx.restore();
  return h;
}

function drawPanel(ctx, rect, panel, idx, total, c, t, variant, seed) {
  const { x, y, w, h } = rect;
  const inverted = panel.kind === 'evidence';
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  // panel background
  ctx.fillStyle = inverted ? '#101011' : PAPER;
  ctx.fillRect(x, y, w, h);
  const rng = makeRng(seed + idx * 29);
  if (!inverted) {
    // screentone corner
    const corner = idx % 2 === 0 ? { cx: x + w, cy: y } : { cx: x, cy: y + h };
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(corner.cx, corner.cy);
    ctx.lineTo(corner.cx + (idx % 2 === 0 ? -w * 0.55 : w * 0.55), corner.cy);
    ctx.lineTo(corner.cx, corner.cy + (idx % 2 === 0 ? h * 0.62 : -h * 0.62));
    ctx.closePath();
    ctx.clip();
    drawHalftone(ctx, x, y, w, h, 'rgba(11,11,12,0.22)', 11, 2.6);
    ctx.restore();
  } else {
    // dramatic speed lines on black
    drawBurstLines(ctx, x + w * 0.82, y + h * 0.2, 26, Math.max(w, h) * 0.9, 46, 'rgba(255,255,255,0.22)', 2.4);
  }

  // panel label
  const labelText = `${idx + 1}/${total} · ${panel.label}`;
  drawLabelPill(ctx, x + 14, y + 12, labelText, w - 28, { inverted, px: 12.5 });

  if (panel.kind === 'evidence') {
    // narration box with evidence text, big !! SFX
    const innerX = x + 20;
    const innerW = w - 40;
    const topY = y + 52;
    const sfxH = Math.min(96, h * 0.22);
    const availH = h - 52 - sfxH - 18;
    const fit = wrapFitBox(ctx, `“${c.evidence}”`, innerW - 44, 700, [25, 22, 20, 18, 16, 15], Math.max(48, availH - 38), MONO_FONT, 1.3);
    const boxH = fit.lines.length * fit.lh + 38;
    const boxY = topY + Math.max(0, (availH - boxH) / 2);
    drawSpeechBox(ctx, { x: innerX, y: boxY, w: innerW, lines: fit.lines, px: fit.px, lh: fit.lh, kind: 'narration' });
    // SFX !!
    ctx.save();
    ctx.translate(x + w - 62, y + h - sfxH * 0.62);
    ctx.rotate(-0.12);
    const sfxPx = Math.min(112, sfxH * 1.14);
    ctx.font = `900 ${sfxPx}px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 9;
    ctx.strokeStyle = PAPER;
    ctx.strokeText('!!', 0, 0);
    ctx.fillStyle = RED;
    ctx.fillText('!!', 0, 0);
    ctx.restore();
    // shocked mini robot bottom-left
    const sc = clamp(Math.min(w * 0.26, h * 0.2) / 208, 0.42, 0.8);
    const rp = { ...MONO_PAL, robotBody: '#f1f1ee', robotLight: '#ffffff', robotDark: '#9a9a9a', robotScreen: '#111111', robotGlow: '#ffffff', robotLine: '#0b0b0c', accent: '#c2181b' };
    drawRobot(ctx, x + 10, y + h - 196 * sc - 8, sc, 'dizzy', rp);
  } else if (panel.kind === 'claim') {
    const innerX = x + 22;
    const innerW = w - 44;
    const topY = y + 52;
    const charZone = Math.min(188, Math.max(104, h * 0.36));
    const availH = Math.max(80, h - 52 - charZone - 20);
    const fit = wrapFitBox(ctx, `“${c.quote}”`, innerW - 44, 800, [32, 28, 25, 22, 20, 18, 16], Math.max(52, availH - 38), BODY_FONT, 1.28);
    drawSpeechBox(ctx, { x: innerX, y: topY, w: innerW, lines: fit.lines, px: fit.px, lh: fit.lh, kind: 'speech', tail: 'right' });
    // robot bottom right
    const sc = clamp(Math.min((w * 0.42) / 208, charZone / 210), 0.5, 1.25);
    const rw = 208 * sc, rh = 196 * sc;
    const mode = c.typeKey === 'Stubborn' ? 'stubborn' : c.typeKey === 'Facepalm' ? 'dizzy' : 'smug';
    drawRobot(ctx, x + w - rw - 14, y + h - rh - 8, sc, mode, MONO_PAL);
    // small text label near speech
    ctx.font = `700 12px ${MONO_FONT}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.fillText(`— ${c.agentName}`, x + 26, y + h - 14, w * 0.45);
  } else if (panel.kind === 'roast') {
    const innerX = x + 22;
    const innerW = w - 44;
    const topY = y + 52;
    const charZone = Math.min(188, Math.max(104, h * 0.36));
    const availH = Math.max(80, h - 52 - charZone - 20);
    const fit = wrapFitBox(ctx, c.roast || c.headline, innerW - 44, 800, [33, 29, 26, 23, 21, 19, 17], Math.max(52, availH - 38), BODY_FONT, 1.26);
    drawSpeechBox(ctx, { x: innerX, y: topY, w: innerW, lines: fit.lines, px: fit.px, lh: fit.lh, kind: 'speech', tail: 'left' });
    // action speed lines behind mascot
    drawBurstLines(ctx, x + 30, y + h - 20, 60, Math.max(w, h) * 0.7, 24, 'rgba(11,11,12,0.18)', 2.2);
    const sc = clamp(Math.min((w * 0.4) / 200, charZone / 205), 0.5, 1.15);
    const fw = 200 * sc, fh = 200 * sc;
    drawFlameMascot(ctx, x + 16, y + h - fh - 6, sc, MONO_PAL);
    // SFX VS / ROAR
    ctx.save();
    ctx.translate(x + w - 62, y + h - 58);
    ctx.rotate(-0.1);
    ctx.font = `900 ${Math.min(40, Math.max(22, h * 0.075))}px ${DISPLAY_FONT}`;
    ctx.textAlign = 'right';
    ctx.lineWidth = 6;
    ctx.strokeStyle = PAPER;
    ctx.strokeText('!!', 0, 0);
    ctx.fillStyle = INK;
    ctx.fillText('!!', 0, 0);
    ctx.restore();
    ctx.font = `700 12px ${MONO_FONT}`;
    ctx.fillStyle = INK;
    ctx.textAlign = 'right';
    ctx.fillText('— FuckPilot', x + w - 18, y + h - 14, w * 0.5);
    ctx.textAlign = 'left';
  } else if (panel.kind === 'aftermath') {
    const innerX = x + 22;
    const innerW = w - 44;
    const topY = y + 52;
    const iconZone = Math.min(78, Math.max(48, h * 0.16));
    const availH = h - 52 - iconZone - 18;
    const lineText = panel.lines.map((l) => `${l.kind === 'recovered' || l.kind === 'admit' ? '✓' : '!'} ${l.text}`);
    const quoteText = panel.quote ? `\n“${panel.quote}”` : '';
    const fullText = `${lineText.join('\n')}${quoteText}`;
    const fit = wrapFitBox(ctx, fullText, innerW - 44, 800, [25, 22, 20, 18, 16, 15], Math.max(46, availH - 36), BODY_FONT, 1.25);
    const boxH = fit.lines.length * fit.lh + 36;
    const boxY = topY + Math.max(0, (availH - boxH) / 2);
    drawSpeechBox(ctx, { x: innerX, y: boxY, w: innerW, lines: fit.lines, px: fit.px, lh: fit.lh, kind: 'aftermath' });
    // status badge bottom left + red seal
    const bx = x + 40, by = y + h - iconZone * 0.56;
    if (panel.recovered) drawCheckBadge(ctx, bx, by, iconZone * 0.36, PAPER, INK);
    else drawWarningBadge(ctx, bx, by, iconZone * 0.36, PAPER, INK);
    ctx.save();
    ctx.translate(x + w - 64, by);
    ctx.rotate(-0.12);
    ctx.strokeStyle = RED;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(0, 0, iconZone * 0.34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = RED;
    ctx.font = `900 ${Math.max(10, Math.round(iconZone * 0.16))}px ${DISPLAY_FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t('shareStampCaught').toUpperCase(), 0, 1, iconZone * 0.62);
    ctx.restore();
  }

  // panel border
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.5;
  ctx.strokeRect(x + 2, y + 2, w - 4, h - 4);
  ctx.restore();
}

function drawHeader(ctx, M, y, W, c, t, compact) {
  const innerW = W - M * 2;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.font = `900 ${compact ? 24 : 28}px ${DISPLAY_FONT}`;
  ctx.fillText('FuckPilot', M, y + 28);
  const bw = ctx.measureText('FuckPilot').width;
  ctx.font = `800 ${compact ? 11 : 12}px ${MONO_FONT}`;
  ctx.fillStyle = '#4c4c4e';
  ctx.fillText(`// ${t('shareMastheadKicker').toUpperCase()}`, M + bw + 12, y + 27);
  ctx.textAlign = 'right';
  ctx.font = `900 ${compact ? 12 : 13}px ${DISPLAY_FONT}`;
  ctx.fillStyle = INK;
  ctx.fillText(`${c.tag} · ${c.typeLabel.toUpperCase()}`, W - M, y + 27);
  ctx.textAlign = 'left';
  const ruleY = y + 36;
  ctx.fillStyle = INK;
  ctx.fillRect(M, ruleY, innerW, compact ? 2.5 : 3);
  // real-record ticker
  ctx.font = `800 ${compact ? 10 : 11}px ${MONO_FONT}`;
  ctx.fillStyle = '#55555a';
  ctx.fillText(t('shareCanvasRealBadge'), M, ruleY + 15);
  ctx.textAlign = 'right';
  ctx.fillText(c.redactChip, W - M, ruleY + 15);
  ctx.textAlign = 'left';
  return ruleY + 22 - y;
}

function drawFooter(ctx, M, y, W, c, t, compact) {
  const innerW = W - M * 2;
  ctx.fillStyle = INK;
  ctx.fillRect(M, y, innerW, 2);
  const parts = [
    `${t('shareStatWasted')} ${c.wasted}`,
    `${t('shareStatSeverity')} ${c.severity}/5`,
    `${t('shareStatDrama')} ${c.drama}/100`,
  ];
  ctx.font = `800 ${compact ? 11 : 12}px ${MONO_FONT}`;
  ctx.fillStyle = INK;
  ctx.fillText(parts.join('  ·  '), M, y + 18, innerW * 0.66);
  ctx.textAlign = 'right';
  ctx.fillStyle = RED;
  ctx.font = `900 ${compact ? 11 : 12}px ${DISPLAY_FONT}`;
  ctx.fillText(t('shareCanvasRealBadge'), W - M, y + 18, innerW * 0.32);
  ctx.textAlign = 'left';
}

export function renderMangaTemplate(card, c, opts) {
  const { W, H, ratio, variant, t, num } = opts;
  const { canvas, ctx } = makeCanvas(W, H);
  const v = variant % 3;
  const seed = 300 + v * 23;
  paperBase(ctx, W, H, seed);

  const panels = [];
  panels.push({ kind: 'claim', label: t('shareMangaClaim'), text: c.quote });
  if (c.evidence) panels.push({ kind: 'evidence', label: t('shareMangaEvidence'), text: c.evidence });
  panels.push({ kind: 'roast', label: t('shareMangaRoast'), text: c.roast || c.headline });
  if (c.amAny) {
    panels.push({
      kind: 'aftermath', label: t('shareMangaAftermath'),
      lines: c.aftermathLines, quote: c.amAdmitted ? c.admitQuote : '',
      recovered: c.amRecovered,
    });
  }

  let M, headerY, headerH, footerH, gutter;
  if (ratio === '9:16') {
    M = 36; headerY = 26; gutter = 12;
    headerH = drawHeader(ctx, M, headerY, W, c, t, true);
    const footerY = H - 38;
    drawFooter(ctx, M, footerY, W, c, t, true);
    const areaY = headerY + headerH + 8;
    const areaH = footerY - 10 - areaY;
    const rects = panelRects(ratio, panels.length, M, areaY, W - M * 2, areaH, v, gutter);
    panels.forEach((p, i) => drawPanel(ctx, rects[i], p, i, panels.length, c, t, v, seed));
  } else if (ratio === '16:9') {
    M = 38; headerY = 22; gutter = 12;
    headerH = drawHeader(ctx, M, headerY, W, c, t, true);
    const footerY = H - 30;
    drawFooter(ctx, M, footerY, W, c, t, true);
    const areaY = headerY + headerH + 8;
    const areaH = footerY - 8 - areaY;
    const rects = panelRects(ratio, panels.length, M, areaY, W - M * 2, areaH, v, gutter);
    panels.forEach((p, i) => drawPanel(ctx, rects[i], p, i, panels.length, c, t, v, seed));
  } else {
    const square = ratio === '1:1';
    M = square ? 32 : 38;
    headerY = square ? 20 : 26;
    gutter = square ? 10 : 12;
    headerH = drawHeader(ctx, M, headerY, W, c, t, square);
    const footerY = H - (square ? 32 : 38);
    drawFooter(ctx, M, footerY, W, c, t, square);
    const areaY = headerY + headerH + 8;
    const areaH = footerY - 10 - areaY;
    const rects = panelRects(ratio, panels.length, M, areaY, W - M * 2, areaH, v, gutter);
    panels.forEach((p, i) => drawPanel(ctx, rects[i], p, i, panels.length, c, t, v, seed));
  }
  return canvas;
}