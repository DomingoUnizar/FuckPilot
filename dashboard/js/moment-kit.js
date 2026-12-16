// Shared drawing kit for Rage Moments templates (pure canvas 2D, system fonts, no network).
import { SWEAR } from './i18n.js';
export const DISPLAY_FONT =
  '"Arial Black", "Segoe UI Black", "Helvetica Neue", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", "Noto Sans CJK SC", Impact, sans-serif';
export const BODY_FONT =
  '"Segoe UI", "Helvetica Neue", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", "Noto Sans CJK SC", Arial, sans-serif';
export const MONO_FONT = 'ui-monospace, "Cascadia Mono", Consolas, "Liberation Mono", Menlo, monospace';
export const SERIF_FONT = 'Georgia, "Times New Roman", "Noto Serif", "Songti SC", "SimSun", serif';
export const SLAB_FONT =
  '"Rockwell Extra Bold", "Roboto Slab", "Bookman Old Style", Georgia, "Times New Roman", "Songti SC", "SimSun", serif';
export const IMPACT_FONT =
  'Impact, Haettenschweiler, "Arial Narrow Bold", "Arial Black", "PingFang SC", "Microsoft YaHei UI", sans-serif';

export const RATIO_SPECS = {
  '4:5': { w: 1040, h: 1300 },
  '1:1': { w: 1040, h: 1040 },
  '9:16': { w: 900, h: 1600 },
  '16:9': { w: 1600, h: 900 },
};

function maskText(text, censor) {
  const s = String(text ?? '');
  if (!censor) return s;
  return s.replace(SWEAR, (m) => '█'.repeat(Math.min(4, m.length)));
}

export function drawHalftone(ctx, x, y, w, h, color, gap = 18, radius = 3.4) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = color;
  let row = 0;
  for (let py = y + gap / 2; py < y + h + gap; py += gap * 0.86) {
    const offset = row % 2 ? gap / 2 : 0;
    for (let px = x + gap / 2 + offset; px < x + w + gap; px += gap) {
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    row++;
  }
  ctx.restore();
}

function wrapLines(ctx, text, maxW) {
  const out = [];
  const NO_LINE_START = /^[，。！？；：、）】」』》…,.!?;:%)]$/;
  const paragraphs = String(text || '').split(/\r?\n/);
  for (const para of paragraphs) {
    if (!para) {
      out.push('');
      continue;
    }
    let cur = '';
    for (const part of para.split(/(\s+|[\p{Script=Latin}\p{M}0-9_’']+(?:-[\p{Script=Latin}0-9_]+)*)/u)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        if (cur) {
          if (ctx.measureText(cur + ' ').width <= maxW) cur += ' ';
          else {
            out.push(cur.trimEnd());
            cur = '';
          }
        }
        continue;
      }
      if (ctx.measureText(cur + part).width <= maxW) {
        cur += part;
      } else if (
        ctx.measureText(part).width <= maxW &&
        !NO_LINE_START.test(part) &&
        !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(part)
      ) {
        if (cur.trimEnd()) out.push(cur.trimEnd());
        cur = part;
      } else {
        for (const ch of part) {
          if (cur && ctx.measureText(cur + ch).width > maxW) {
            if (NO_LINE_START.test(ch)) {
              // let closing punctuation hang instead of starting an orphan line
              cur += ch;
              out.push(cur.trimEnd());
              cur = '';
              continue;
            }
            out.push(cur.trimEnd());
            cur = ch;
          } else {
            cur += ch;
          }
        }
      }
    }
    if (cur.trimEnd()) out.push(cur.trimEnd());
  }
  return out;
}

function headlineKeyFor(card) {
  const am = card.aftermath || {};
  if (am.recovered) return 'Rework';
  if (am.admitted) return 'Admit';
  if (card.momentType === 'fake_done') return 'FakeDone';
  if (card.momentType === 'stubborn') return 'Stubborn';
  return 'Facepalm';
}

function typeKeyFor(card) {
  if (card.momentType === 'fake_done') return 'FakeDone';
  if (card.momentType === 'stubborn') return 'Stubborn';
  return 'Facepalm';
}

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
  return h >>> 0;
}

export function cardSeed(card) {
  return hashString(`${card?.id || ''}|${card?.ts || 0}|${card?.tag || ''}`);
}

// Deterministic per-record variant (plus a manual shuffle offset), stable for identical inputs.
export function templateVariant(card, template, variantSeed, count) {
  const n = Math.max(1, count);
  const base = hashString(`${card?.id || ''}|${card?.ts || 0}|${template}`);
  const offset = Number.isFinite(Number(variantSeed)) ? Math.trunc(Number(variantSeed)) : 0;
  return ((((base % n) + (offset % n)) % n) + n) % n;
}

export function makeRng(seed) {
  let a = (Number(seed) || 1) >>> 0;
  return () => {
    a += 0x6d2b79f5;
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
  const evidenceRaw = locFieldFromCard(
    cardObj,
    'evidence',
    pick,
    typeof cardObj.evidence === 'string' ? cardObj.evidence : '',
  );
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
  if (am.recovered)
    aftermathLines.push({
      kind: 'recovered',
      text: t(turns === 1 ? 'sharePosterPassOne' : 'sharePosterPass', { n: num(turns) }),
    });
  if (am.relapse) {
    const count = Number(am.relapseCount) > 1 ? ` ×${num(am.relapseCount)}` : '';
    aftermathLines.push({ kind: 'relapse', text: `${t('shareAftermathRelapse')}${count}` });
  }
  const typeKey = typeKeyFor(cardObj);
  const headline =
    (cardObj.headline ? pick(cardObj.headline) : '') ||
    t(`shareHeadline${headlineKeyFor(cardObj)}`) ||
    t('shareHeadlineDefault');
  const drama = Number.isFinite(Number(cardObj.drama))
    ? Number(cardObj.drama)
    : Math.min(100, (Number(cardObj.severity) || 1) * 18 + 25);
  const severity = clamp(Number(cardObj.severity) || 1, 1, 5);
  const wasted = cardObj.wastedLabel
    ? pick(cardObj.wastedLabel)
    : t('shareWastedMinutes', { n: num(cardObj.wastedMinutes || 1) });
  const redactionTotal = cardObj.redaction?.total ?? cardObj.redactedCount ?? 0;
  const typeLabels = [];
  const seen = new Set();
  for (const key of Array.isArray(cardObj.types) ? cardObj.types : []) {
    if (
      !['fake_done', 'stubborn', 'facepalm'].includes(key) ||
      seen.has(key) ||
      key === typeKey ||
      key === cardObj.momentType
    )
      continue;
    seen.add(key);
    typeLabels.push(
      t(`shareType${key === 'fake_done' ? 'FakeDone' : key === 'stubborn' ? 'Stubborn' : 'Facepalm'}`),
    );
  }
  return {
    quote,
    roast,
    evidence,
    admitQuote,
    am,
    amAny,
    amAdmitted: Boolean(am.admitted),
    amRecovered: Boolean(am.recovered),
    amRelapse: Boolean(am.relapse),
    aftermathLines,
    headline,
    typeKey,
    typeLabel: t(`shareType${typeKey}`),
    extraTypeLabels: typeLabels,
    burstText: t(`shareBurst${typeKey}`),
    recordedNote: Boolean(cardObj.recordedNote),
    speaker: cardObj.recordedNote ? t('shareCaseEvidence') : cardObj.agentName || 'AI',
    agentName: cardObj.agentName || 'AI',
    model: cardObj.model || '',
    tag: cardObj.tag || '#0001',
    serial: cardObj.serial || 0,
    drama: clamp(Math.round(drama), 0, 100),
    severity,
    wasted,
    redactionTotal: Number(redactionTotal) || 0,
    redactChip:
      Number(redactionTotal) > 0
        ? `${t('shareCanvasRedacted')} ×${num(redactionTotal)}`
        : t('shareCanvasNoFabrication'),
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
    if (lines.length * lh <= maxH) {
      // Tighten short headlines to avoid leaving one word on the last line.
      if (lines.length >= 2 && lines.length <= 4 && !src.includes('\n')) {
        let best = lines;
        const shortest = (a) => Math.min(...a.map((s) => ctx.measureText(s).width));
        for (const scale of [0.9, 0.8, 0.7, 0.6]) {
          const candidate = hangTrailingPunct(wrapLines(ctx, src, maxW * scale));
          if (candidate.length > lines.length) break;
          if (shortest(candidate) > shortest(best)) best = candidate;
        }
        return { lines: best, px: size, lh };
      }
      return { lines: lines.length ? lines : ['—'], px: size, lh };
    }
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
  while (finalLine.length > 0 && ctx.measureText(`${finalLine}…`).width > maxW)
    finalLine = Array.from(finalLine).slice(0, -1).join('');
  clipped[clipped.length - 1] = `${finalLine.trimEnd()}…`;
  return { lines: clipped.length ? clipped : ['—'], px, lh };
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
  pts.forEach(([px, py], i) => {
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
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
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}
