import { ink, K, P, R, Head, Mono, excerpt } from './moment-ink.js';

// The red verdict can sit on the roll, on a detachable stub or across the top.
// Perforations and printer teeth are decoration. Only source lines get printed.
export function renderReceiptTemplate(_, c, opt) {
  const { W, H, t, variant: v, lines, balance, proofWeight } = opt;
  const { canvas, rect, oval, art, block, line, mark, dots, wide, after, quote, roast } = ink(c, opt);
  rect(0, 0, W, H, v === 2 ? K : R);
  dots(0, 0, W, H, v === 2 ? R : K, 21);
  const margin = wide ? 77 : 58,
    x = margin,
    w = W - 2 * x,
    top = 82,
    end = H - 62;
  rect(x - 24, 29, w + 48, 90, K, 29, P, 5);
  rect(x - 6, 64, w + 12, 27, '#494744', 12);
  rect(x + 15, top + 14, w, end - top, K);
  rect(x, top, w, end - top, P);
  for (let i = 0; i < Math.floor(w / 25); i++) oval(x + 11 + i * 25, end, 8, 7, K);
  function tear(y) {
    for (const side of [x, x + w]) oval(side, y, 17, 17, K);
    for (let dx = 28; dx < w - 38; dx += 24) rect(x + dx, y, 14, 3, K);
  }
  const edge = x + 34,
    inner = w - 68;
  mark(edge + 136, top + 60, 272);
  line(c.tag + '  /  ' + c.agentName, W - edge, top + 59, inner * 0.54, 31, K, Mono, 'right');
  tear(top + 115);
  const y = top + 129,
    bottom = end - (after ? 91 : 28),
    h = bottom - y;
  const cols = (wide && v !== 0) || (v === 1 && H < 1.5 * W);
  const fraction = 0.455 + balance * 0.1 + proofWeight * 0.38;
  const width = cols ? inner * fraction - 15 : inner;
  const split = cols ? bottom : y + h * fraction;
  const first = v === 2;
  const ax = cols && first ? W - edge - width : edge;
  const ay = !cols && first ? bottom - (split - y) : y;
  const rh = cols ? h : h - (split - y) - 15;
  const rw = cols ? inner - width - 30 : inner;
  const rx = cols && !first ? W - edge - rw : edge;
  const ry = cols || first ? y : bottom - rh;
  const claimH = (split - y) * (lines.length ? Math.max(0.35, 0.52 + balance * 0.11 - proofWeight * 0.4) : 1);
  line(c.recordedNote ? c.speaker : c.typeLabel, ax, ay + 21, width, 31, '#b52e1b', Head, 'left');
  block(quote, ax, ay + 44, width, claimH - 50, 47, K, Mono, 'left', 700);
  if (lines.length) {
    const ly = ay + claimH;
    rect(ax, ly, width, 3, K);
    line(t('shareEvidenceLabel'), ax, ly + 25, width, 28, '#b52e1b', Head, 'left');
    const room = split - y - claimH - 54;
    const count = Math.min(lines.length, Math.max(1, Math.floor(room / 58)), 4);
    const row = room / count;
    lines.slice(0, count).forEach((value, i) => {
      const text = excerpt(value, 115) + (i === count - 1 && count < lines.length ? ' …' : '');
      rect(ax, ly + 50 + (i + 0.5) * row - 5, 10, 10, K);
      block(text, ax + 22, ly + 50 + i * row, width - 22, row - 5, 31, K, Mono, 'left', 700);
    });
  }
  rect(rx, ry, rw, rh, K, 5);
  const size = Math.min(rw * 0.85, rh * 0.5);
  if (!cols && (v === 1 || wide)) {
    art('pilot-4', rx + rw * 0.226, ry + rh * 0.5, rw * 0.43, rh * 0.92, -0.095);
    block(roast, rx + rw * 0.45, ry + 16, rw * 0.52, rh - 32, 68, P, Head);
  } else {
    art(['inspect', 'pilot-4', 'pilot-1'][v], rx + rw * 0.5, ry + size * 0.5 + 4, size, size, -0.045);
    block(roast, rx + 20, ry + size + 4, rw - 40, rh - size - 18, 62, P, Head);
  }
  if (after) {
    tear(bottom + 9);
    block(after, edge, bottom + 20, inner, 57, 29, K, Head);
  }
  return canvas;
}
