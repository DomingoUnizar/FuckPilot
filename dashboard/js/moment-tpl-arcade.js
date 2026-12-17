import { ink, K, P, R, Head, excerpt } from './moment-ink.js';
import { drawScanlines } from './moment-kit.js';

export function renderArcadeTemplate(_, c, opt) {
  const { W, H, variant: v } = opt;
  const { canvas, g, line, rect, art, rays, at, burst, block, wide, story, quote, roast, tag, mark } = ink(c, opt);
  rect(0, 0, W, H, K);
  const bottom = H - 105;
  const ring = H * ((story ? 0.56 : wide ? 0.61 : 0.59) + opt.balance * 0.06);
  const top = H * (0.22 + opt.balance * 0.075);
  if (v === 1) {
    const left = W * (wide ? 0.34 : 0.39);
    const split = bottom * (0.46 + opt.balance * 0.12);
    rect(0, 56, left, bottom - 56, R);
    rect(0, split, W, 9, P);
    for (const [a, b, key, who, text, color] of [
      [56, split, 'crt-agent', c.speaker, quote, P],
      [split + 10, bottom, 'pilot-4', 'FuckPilot', roast, R],
    ]) {
      const size = Math.min(b - a - 24, left - 20);
      art(key, left / 2, (a + b) / 2, size, size, -0.08);
      line(who, left + 32, a + 41, W - left - 69, 34, color, Head, 'left');
      block(text, left + 32, a + 75, W - left - 69, b - a - 92, 72, P, Head, 'left');
    }
    burst(left, split, 80, P, K, 13);
    line('VS', left, split, 84, 65, K, Head);
  } else {
    const height = v === 2 ? H * 0.34 : ring - top;
    const stage = v === 2 ? 52 : top;
    const stageEnd = stage + height;
    const cx = W * [0.5, 0.46, 0.54][v];
    rect(0, stage, W, height, R);
    rays(cx, stage + height / 2, 125, W * 1.6, 61, K, 0.014);
    for (let i = 0; i < 18; i++) {
      const size = (W * 0.39) / 18;
      rect(22 + i * size, 21, size - 4, 17, P);
      rect(W - 22 - (i + 1) * size, 21, size - 4, 17, R);
    }
    line(c.tag, W / 2, 30, W * 0.16, 27, P);
    if (v === 0) block(excerpt(quote, 145), 37, 46, W - 74, top - 52, 65, P, Head);
    const y = stage + height * 0.52;
    const size = Math.min(height * 0.94, W * 0.394);
    art('key-return', cx * 0.48, y, size, size, -0.19);
    art(['pilot-5', 'pilot-4', 'pilot-3'][v], (W + cx) * 0.5, y, size * 1.13, size * 1.13, 0.13);
    for (const d of [-1, 1]) {
      const ax = cx + d * W * 0.152;
      art('strike-zap', ax, y + height * 0.28, W * 0.126, height * 0.34, d * 0.23);
    }
    const radius = Math.min(W * 0.118, height * 0.39);
    at(cx, y, 1, -0.135, () => {
      burst(0, 0, radius, P, K, 13);
      line('VS', 3, 6, radius * 1.4, radius * 1.14, R, Head);
      line('VS', 0, 0, radius * 1.4, radius * 1.14, K, Head);
    });
    if (v === 2) {
      const edge = W * (0.45 + opt.balance * 0.1);
      rect(0, stageEnd, W, bottom - stageEnd, K);
      rect(edge, stageEnd, 6, bottom - stageEnd, R);
      tag(edge / 2, stageEnd + 16, edge * 0.74, c.speaker, P, K);
      tag((W + edge) / 2, stageEnd + 16, (W - edge) * 0.74, 'FuckPilot', R, K);
      block(quote, 23, stageEnd + 56, edge - 46, bottom - stageEnd - 72, 55, P, Head);
      block(roast, edge + 27, stageEnd + 56, W - edge - 51, bottom - stageEnd - 72, 71, P, Head);
    } else {
      rect(0, ring, W, bottom - ring, K);
      tag(W * 0.18, ring + 8, W * 0.31, c.speaker, P, K);
      tag(W * 0.82, ring + 8, W * 0.31, 'FuckPilot', R, K, 0.05);
      block(roast, 41, ring + 48, W - 82, bottom - ring - 53, 86, P, Head);
    }
  }
  drawScanlines(g, 0, 0, W, bottom, 0.08, 5);
  rect(24, bottom, W - 48, 5, R);
  mark(169, H - 50, 272, true);
  line(
    '▶  ' + (c.amRelapse ? opt.t('shareAftermathRelapse') : c.typeLabel),
    W - 38,
    H - 50,
    W * 0.48,
    37,
    R,
    Head,
    'right',
  );
  return canvas;
}
