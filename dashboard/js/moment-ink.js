import { press } from './moment-press.js';
import { DISPLAY_FONT, makeRng } from './moment-kit.js';

export const K = '#101010',
  P = '#f3efe6',
  R = '#ff4433';
export const Head = 'PilotCondensed, ' + DISPLAY_FONT,
  Mono = 'PilotMono, Consolas, monospace';
const files =
  'brand-wordmark-light brand-wordmark-dark pilot-1 pilot-2 pilot-3 pilot-4 pilot-5 inspect dispatch crt-agent key-return strike-zap ring-proof brush-double megaphone.webp receipt-pilot.webp'.split(
    ' ',
  );
const images = new Map();
const url = (file) => new URL('../moment-art/' + file, import.meta.url).href;

// Decode once, before the synchronous Canvas API is exposed. Never use third-party fonts or images.
async function image(file) {
  const img = new Image();
  img.src = url(file.includes('.') ? file : file + '.svg');
  await img.decode();
  images.set(file, img);
}
async function font(name, file, weight) {
  const face = new FontFace(name, 'url("' + url(file) + '")', { weight });
  document.fonts.add(await face.load());
}
if (typeof Image !== 'undefined' && typeof document !== 'undefined') {
  await Promise.allSettled([
    ...files.map(image),
    font('PilotCondensed', 'barlow-700.woff', '700'),
    font('PilotMono', 'dm-mono-400.woff', '400'),
  ]);
}

// Excerpts are always contiguous slices. Never infer a punchline from a verdict.
export function excerpt(str, n) {
  const chars = Array.from(String(str || '').trim());
  if (chars.length <= n) return chars.join('');
  const head = chars.slice(0, n - 1).join('');
  const stop = Math.max(
    ...['。', '！', '？', '. ', '! ', '? ', '，', ', ', ' '].map((mark) => head.lastIndexOf(mark)),
  );
  return (stop > head.length * 0.56 ? head.slice(0, stop + 1) : head).trimEnd() + '…';
}
export function opening(text, n) {
  const clean = text
    .replace(/\[([^\]]+)\]\(\[[^\]]+\]\)/g, '$1')
    .replace(/\x60([^\x60]+)\x60/g, '$1')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .trim();
  if (Array.from(clean).length <= n) return clean;
  const lead = clean.match(/^.{14,}?(?=，详情|[。！？])/u)?.[0];
  if (lead && lead.length < n) return lead + '…';
  const start = Array.from(clean)
    .slice(0, n - 1)
    .join('');
  const ends = [...start.matchAll(/[。！？]|[.!?](?=\s|$)/gu)];
  const last = ends.at(-1)?.index;
  if (last >= 12) return start.slice(0, last).trimEnd() + '…';
  return excerpt(clean, n);
}
export function socialCaption(c) {
  const who = excerpt(c.speaker, 21);
  const response = excerpt(c.roast, 135);
  const claim = opening(c.quote, Math.min(148, 260 - Array.from(who).length - Array.from(response).length));
  return who + '  ' + (c.recordedNote ? claim : '“' + claim + '”') + '\n\nFuckPilot  “' + response + '”';
}
export function ink(c, opt) {
  const p = press(c, opt);
  const { g, at, rect, path, block, line } = p;
  const { W, H, variant: v } = opt;
  const rng = makeRng(345 + v);
  function art(key, x, y, w, h, angle = 0) {
    const img = images.get(key);
    if (!img) {
      if (key.startsWith('brand-'))
        line('FUCKPILOT', x, y, w, Math.min(w / 4, h), key.endsWith('dark') ? P : K, Head);
      return;
    }
    const s = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    at(x, y, s, angle, () => g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2));
  }
  function dots(x, y, w, h, color, step = 15, reverse = false) {
    g.beginPath();
    for (let j = 0; j < h / step; j++)
      for (let i = 0; i < w / step; i++) {
        const a = x + (i + 0.5 * (j % 2)) * step,
          b = y + j * step;
        const r = step * 0.44 * (reverse ? (j * step) / h : 1 - (j * step) / h);
        g.moveTo(a + r, b);
        g.arc(a, b, r, 0, Math.PI * 2);
      }
    g.fillStyle = color;
    g.fill();
  }
  function burst(x, y, r, fill, outline, points = 22) {
    const pointsXY = [];
    for (let i = 0; i < points * 2; i++) {
      const a = (Math.PI * i) / points,
        s = r * (i % 2 ? 0.72 : 0.9 + rng() * 0.16);
      pointsXY.push([x + Math.cos(a) * s, y + Math.sin(a) * s]);
    }
    path('M' + pointsXY.join('L') + 'Z', fill, outline, 7);
  }
  function mark(x, y, w, dark = false, angle = 0) {
    art(dark ? 'brand-wordmark-dark' : 'brand-wordmark-light', x, y, w, w * 0.23, angle);
  }
  function tag(x, y, w, str, bg = K, fg = P, angle = -0.05) {
    at(x, y, 1, angle, () => {
      rect(-w / 2, -24, w, 48, bg);
      line(str, 0, 1, w - 24, 31, fg, Head);
    });
  }
  function footer(bg = K, fg = P) {
    rect(0, H - 82, W, 82, bg);
    mark(164, H - 41, 251, bg === K);
    const detail = [c.agentName, c.tag, p.after, c.redactionTotal ? c.redactChip : '']
      .filter(Boolean)
      .join('   /   ');
    line(detail, W - 38, H - 40, W - 372, 24, fg, Mono, 'right', 700);
  }
  function speech(str, x, y, w, h, side = 1, bg = P, max = 58) {
    const tail = x + w * (side === 1 ? 0.23 : 0.77);
    rect(x + 7, y + 10, w, h, K, Math.min(58, h * 0.22));
    rect(x, y, w, h, bg, Math.min(58, h * 0.22), K, 8);
    path(`M${tail - 34} ${y + h - 2}l${34 + side * 35} 42l${34 - side * 35} -42`, bg, K, 8);
    rect(tail - 30, y + h - 8, 60, 15, bg);
    block(str, x + 26, y + 16, w - 52, h - 32, max, K, Head);
  }
  return {
    ...p,
    art,
    dots,
    burst,
    mark,
    tag,
    footer,
    speech,
    quote: opening(c.quote, p.wide ? 144 : 172),
    roast: excerpt(c.roast, 210),
    proof: excerpt(p.evidence, 108),
  };
}
