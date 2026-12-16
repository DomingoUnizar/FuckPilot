// Shared drawing kit for Rage Moments templates (pure canvas 2D, system fonts, no network).
import {
  maskText, rr, shadowBox, drawHalftone, drawBurstLines, drawLightningBolt,
  starburstPath, fitText, wrapFit, wrapLines, drawSpeechBubble, drawFlameGlyph,
  drawRobot, drawFlameMascot, drawCheckBadge, drawWarningBadge,
  headlineKeyFor, typeKeyFor,
} from './moment-poster.js';

export const DISPLAY_FONT = '"Arial Black", "Segoe UI Black", "Helvetica Neue", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", "Noto Sans CJK SC", Impact, sans-serif';
export const BODY_FONT = '"Segoe UI", "Helvetica Neue", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", "Noto Sans CJK SC", Arial, sans-serif';
export const MONO_FONT = 'ui-monospace, "Cascadia Mono", Consolas, "Liberation Mono", Menlo, monospace';
export const SERIF_FONT = 'Georgia, "Times New Roman", "Noto Serif", "Songti SC", "SimSun", serif';
export const SLAB_FONT = '"Rockwell Extra Bold", "Roboto Slab", "Bookman Old Style", Georgia, "Times New Roman", "Songti SC", "SimSun", serif';
export const IMPACT_FONT = 'Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Black", "PingFang SC", "Microsoft YaHei UI", sans-serif';

export const RATIO_SPECS = {
  '4:5': { w: 1040, h: 1300 },
  '1:1': { w: 1040, h: 1040 },
  '9:16': { w: 900, h: 1600 },
  '16:9': { w: 1600, h: 900 },
};

export {
  maskText, rr, shadowBox, drawHalftone, drawBurstLines, drawLightningBolt,
  starburstPath, fitText, wrapFit, wrapLines, drawSpeechBubble, drawFlameGlyph,
  drawRobot, drawFlameMascot, drawCheckBadge, drawWarningBadge,
  headlineKeyFor, typeKeyFor,
};

export function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

export function makeCanvas(W, H) {
  const canvas = document.createElement('canvas');
  canvas.width = W * 2;
  canvas.height = H * 2;
  const ctx = canvas.getContext('2d');
  ctx.scale(2, 2);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  return { canvas, ctx };
}

export function hashString(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0);
}

export function cardSeed(card) {
  return hashString(`${card?.id || ''}|${card?.ts || 0}|${card?.tag || ''}`);
}

// Deterministic per-record variant (plus a manual shuffle offset), stable for identical inputs.
export function templateVariant(card, template, variantSeed, count) {
  const n = Math.max(1, count);
  const base = hashString(`${card?.id || ''}|${card?.ts || 0}|${template}`);
  const offset = Number.isFinite(Number(variantSeed)) ? Math.trunc(Number(variantSeed)) : 0;
  return (((base % n) + (offset % n)) % n + n) % n;
}

export function makeRng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a += 0x6D2B79F5;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function locFieldFromCard(card, field, pick, fallback) {
  if (!card.localized || typeof card.localized !== 'object') return fallback;
  const map = {};
  for (const [code, entry] of Object.entries(card.localized)) {
    if (entry && typeof entry === 'object' && typeof entry[field] === 'string') map[code] = entry[field];
  }
  const picked = Object.keys(map).length && typeof pick === 'function' ? pick(map) : '';
  return picked || fallback;
}

// Localized + redacted content extracted from one real share card. No field is ever invented.
export function extractMomentContent(card, { censor, t, pick, num }) {
  const cardObj = card || {};
  const quoteRaw = locFieldFromCard(cardObj, 'agentQuote', pick, cardObj.agentQuote ?? t('shareNoQuote'));
  const roastRaw = locFieldFromCard(cardObj, 'roast', pick, cardObj.roast ?? '');
  const evidenceRaw = locFieldFromCard(cardObj, 'evidence', pick, typeof cardObj.evidence === 'string' ? cardObj.evidence : '');
  const admitRaw = locFieldFromCard(cardObj, 'admitQuote', pick, cardObj.aftermath?.quote ?? '');
  const quote = maskText(quoteRaw || t('shareNoQuote'), censor);
  const roast = maskText(roastRaw || '', censor);
  const evidence = maskText(evidenceRaw || '', censor);
  const admitQuote = maskText(admitRaw || '', censor);
  const am = cardObj.aftermath || {};
  const amAny = Boolean(am.admitted || am.recovered || am.relapse);
  const turns = Math.max(1, Number(am.turnsToPass) || 1);
  const aftermathLines = [];
  if (am.admitted) aftermathLines.push({ kind: 'admit', text: t('shareAftermathAdmit') });
  if (am.recovered) aftermathLines.push({ kind: 'recovered', text: t(turns === 1 ? 'shareAftermathReworkOne' : 'shareAftermathRework', { n: num(turns) }) });
  else if (am.relapse) {
    const count = Number(am.relapseCount) > 1 ? ` ×${num(am.relapseCount)}` : '';
    aftermathLines.push({ kind: 'relapse', text: `${t('shareAftermathRelapse')}${count}` });
  }
  const typeKey = typeKeyFor(cardObj);
  const headline = (cardObj.headline ? pick(cardObj.headline) : '') || t(`shareHeadline${headlineKeyFor(cardObj)}`) || t('shareHeadlineDefault');
  const drama = Number.isFinite(Number(cardObj.drama)) ? Number(cardObj.drama) : Math.min(100, (Number(cardObj.severity) || 1) * 18 + 25);
  const severity = clamp(Number(cardObj.severity) || 1, 1, 5);
  const wasted = cardObj.wastedLabel ? pick(cardObj.wastedLabel) : t('shareWastedMinutes', { n: num(cardObj.wastedMinutes || 1) });
  const redactionTotal = cardObj.redaction?.total ?? cardObj.redactedCount ?? 0;
  const typeLabels = [];
  const seen = new Set();
  for (const key of Array.isArray(cardObj.types) ? cardObj.types : []) {
    if (!['fake_done', 'stubborn', 'facepalm'].includes(key) || seen.has(key) || key === typeKey || key === cardObj.momentType) continue;
    seen.add(key);
    typeLabels.push(t(`shareType${key === 'fake_done' ? 'FakeDone' : key === 'stubborn' ? 'Stubborn' : 'Facepalm'}`));
  }
  return {
    quote, roast, evidence, admitQuote,
    am, amAny, amAdmitted: Boolean(am.admitted), amRecovered: Boolean(am.recovered), amRelapse: Boolean(am.relapse),
    aftermathLines,
    headline,
    typeKey, typeLabel: t(`shareType${typeKey}`), extraTypeLabels: typeLabels,
    burstText: t(`shareBurst${typeKey}`),
    agentName: cardObj.agentName || 'AI',
    model: cardObj.model || '',
    tag: cardObj.tag || '#0001',
    serial: cardObj.serial || 0,
    drama: clamp(Math.round(drama), 0, 100),
    severity,
    wasted,
    redactionTotal: Number(redactionTotal) || 0,
    redactChip: Number(redactionTotal) > 0 ? `${t('shareCanvasRedacted')} ×${num(redactionTotal)}` : t('shareCanvasNoFabrication'),
    realBadge: t('shareCanvasRealBadge'),
    noFollowUp: t('shareNoFollowUp'),
    ts: Number(cardObj.ts) || 0,
  };
}

export function formatRecordDate(ts) {
  const d = new Date(Number(ts) || Date.now());
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

// Avoid a dangling line containing only closing punctuation (common with CJK + curly quotes).
function hangTrailingPunct(lines) {
  if (!Array.isArray(lines) || lines.length < 2) return lines;
  const last = String(lines[lines.length - 1] || '').trim();
  if (/^[”’」』》】）)\]}!?！？。，、.,;:]+$/.test(last) && last.length <= 3) {
    const out = lines.slice(0, -1);
    out[out.length - 1] = `${out[out.length - 1]}${last}`;
    return out;
  }
  return lines;
}

// Height-bounded fit: pick the largest font size whose wrapped lines fit maxH; ellipsize at the smallest size.
export function wrapFitBox(ctx, text, maxW, weight, sizes, maxH, family, lineFactor = 1.3) {
  const src = String(text || '');
  let last = null;
  for (const size of sizes) {
    ctx.font = `${weight} ${size}px ${family}`;
    const lh = Math.round(size * lineFactor);
    const lines = hangTrailingPunct(wrapLines(ctx, src, maxW));
    if (lines.length * lh <= maxH) return { lines: lines.length ? lines : ['—'], px: size, lh };
    last = { lines, px: size, lh };
  }
  const px = last ? last.px : sizes[sizes.length - 1];
  const lh = last ? last.lh : Math.round(px * lineFactor);
  const maxLines = Math.max(1, Math.floor(maxH / lh));
  ctx.font = `${weight} ${px}px ${family}`;
  const all = hangTrailingPunct(last ? last.lines : wrapLines(ctx, src, maxW));
  if (all.length <= maxLines) {
    return { lines: all.length ? all : ['—'], px, lh };
  }
  const clipped = all.slice(0, maxLines);
  let finalLine = clipped[clipped.length - 1] || '';
  while (finalLine.length > 1 && ctx.measureText(`${finalLine}…`).width > maxW) finalLine = finalLine.slice(0, -1);
  clipped[clipped.length - 1] = `${finalLine.trimEnd()}…`;
  return { lines: clipped.length ? clipped : ['—'], px, lh };
}

export function drawLines(ctx, lines, x, y, { font, lh, color, align = 'left', maxW } = {}) {
  if (font) ctx.font = font;
  if (color) ctx.fillStyle = color;
  ctx.textAlign = align;
  const width = maxW || 0;
  const px = x + (align === 'center' ? width / 2 : align === 'right' ? width : 0);
  lines.forEach((line, i) => ctx.fillText(line, px, y + i * lh));
  ctx.textAlign = 'left';
  return lines.length * lh;
}

export function drawPaperNoise(ctx, x, y, w, h, color, { count = 520, seed = 7, alpha = 0.16, fibers = 26 } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const rng = makeRng(seed);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const px = x + rng() * w;
    const py = y + rng() * h;
    const s = rng() < 0.82 ? 1 + rng() * 1.4 : 2 + rng() * 2.6;
    ctx.fillRect(px, py, s, s * (0.5 + rng()));
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = 0.8;
  ctx.globalAlpha = alpha * 0.65;
  for (let i = 0; i < fibers; i++) {
    const px = x + rng() * w;
    const py = y + rng() * h;
    const len = 8 + rng() * 34;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + len, py + (rng() - 0.5) * 3);
    ctx.stroke();
  }
  ctx.restore();
}

export function drawPaperStains(ctx, x, y, w, h, color, { seed = 3, count = 10, alpha = 0.07 } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const rng = makeRng(seed);
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    const px = x + rng() * w;
    const py = y + rng() * h;
    const r = 24 + rng() * 90;
    ctx.beginPath();
    ctx.ellipse(px, py, r, r * (0.45 + rng() * 0.5), rng() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawVignette(ctx, W, H, inner = 'rgba(0,0,0,0)', outer = 'rgba(0,0,0,0.45)') {
  const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.28, W / 2, H / 2, Math.max(W, H) * 0.72);
  g.addColorStop(0, inner);
  g.addColorStop(1, outer);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

export function drawScanlines(ctx, x, y, w, h, alpha = 0.12, gap = 5) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = '#000000';
  for (let sy = 0; sy < h; sy += gap) ctx.fillRect(x, y + sy, w, Math.max(1, gap * 0.38));
  ctx.restore();
}

export function drawCrossPattern(ctx, x, y, w, h, color, { seed = 5, spacing = 44, size = 7, alpha = 0.85, skip = 0.24 } = {}) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  const rng = makeRng(seed);
  ctx.strokeStyle = color;
  ctx.globalAlpha = alpha;
  ctx.lineWidth = 1.5;
  ctx.lineCap = 'butt';
  for (let gy = y + spacing * 0.6; gy < y + h + spacing; gy += spacing) {
    for (let gx = x + spacing * 0.5; gx < x + w + spacing; gx += spacing) {
      const r = rng();
      if (r < skip) continue;
      const ox = gx + (rng() - 0.5) * 8;
      const oy = gy + (rng() - 0.5) * 8;
      const kind = rng();
      const s = size * (0.65 + rng() * 0.7);
      ctx.beginPath();
      if (kind < 0.48) {
        ctx.moveTo(ox - s, oy); ctx.lineTo(ox + s, oy);
        ctx.moveTo(ox, oy - s); ctx.lineTo(ox, oy + s);
      } else if (kind < 0.86) {
        ctx.moveTo(ox - s, oy - s); ctx.lineTo(ox + s, oy + s);
        ctx.moveTo(ox + s, oy - s); ctx.lineTo(ox - s, oy + s);
      } else {
        ctx.arc(ox, oy, s * 0.55, 0, Math.PI * 2);
      }
      ctx.stroke();
    }
  }
  ctx.restore();
}

export function drawBarcode(ctx, x, y, w, h, color = '#17130d', seed = 11) {
  const rng = makeRng(seed);
  ctx.save();
  ctx.fillStyle = color;
  let cx = x;
  while (cx < x + w - 2) {
    const bw = 1 + Math.floor(rng() * 4);
    const gap = 1 + Math.floor(rng() * 3);
    if (rng() > 0.28) ctx.fillRect(cx, y, Math.min(bw, x + w - cx), h);
    cx += bw + gap;
  }
  ctx.restore();
}

export function drawTornPaper(ctx, x, y, w, h, fill, seed = 9, jitter = 7) {
  const rng = makeRng(seed);
  const step = 18;
  const pts = [];
  const j = () => (rng() - 0.5) * 2 * jitter;
  for (let px = x; px <= x + w; px += step) pts.push([px, y + j()]);
  for (let py = y; py <= y + h; py += step) pts.push([x + w + j(), py]);
  for (let px = x + w; px >= x; px -= step) pts.push([px, y + h + j()]);
  for (let py = y + h; py >= y; py -= step) pts.push([x + j(), py]);
  ctx.beginPath();
  pts.forEach(([px, py], i) => { if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py); });
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  return pts;
}

export function drawStar(ctx, cx, cy, outer, inner, points, color, rotation = -Math.PI / 2) {
  ctx.save();
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = rotation + (i * Math.PI) / points;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

export function drawPill(ctx, text, x, y, {
  font, fg = '#ffffff', bg = '#000000', stroke = null, lw = 2, padX = 14, padY = 9, radius = 999,
} = {}) {
  if (font) ctx.font = font;
  const tw = ctx.measureText(text).width;
  const w = tw + padX * 2;
  const h = padY * 2 + parseFloat(String(font || '16px').replace(/^[^\d]*/, '')) * 0.96;
  rr(ctx, x, y, w, h, Math.min(radius, h / 2));
  if (bg) { ctx.fillStyle = bg; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
  ctx.fillStyle = fg;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  return { w, h };
}

export function drawKeyValue(ctx, label, value, x, y, w, {
  labelFont = `700 13px ${BODY_FONT}`, valueFont = `900 26px ${DISPLAY_FONT}`,
  labelColor = '#888888', valueColor = '#ffffff', align = 'left', lineHeight = 30,
} = {}) {
  ctx.textAlign = align;
  const px = align === 'center' ? x + w / 2 : align === 'right' ? x + w : x;
  ctx.font = labelFont;
  ctx.fillStyle = labelColor;
  ctx.fillText(label, px, y);
  ctx.font = valueFont;
  ctx.fillStyle = valueColor;
  ctx.fillText(value, px, y + lineHeight, w);
  ctx.textAlign = 'left';
  return lineHeight + 12;
}