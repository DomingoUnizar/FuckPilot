import { ink, K, P, R, Head, excerpt } from './moment-ink.js';
import { drawScanlines } from './moment-kit.js';

export function renderArcadeTemplate(_, c, opt) {
  const { W, H, variant: v } = opt;
  const { canvas, g, line, rect, art, rays, at, burst, block, wide, story, quote, roast, tag, mark } = ink(c, opt);
  rect(0, 0, W, H, K);
  const bottom = H - 105;
  const ring = H * (story ? 0.56 : wide ? 0.61 : 0.59);
  const top = H * 0.21;
  const height = ring - top;
  const cx = W * [0.5, 0.46, 0.54][v];
  rect(0, top, W, height, R);
  rays(cx, top + height / 2, 125, W * 1.6, 61, K, 0.014);
  for (let i = 0; i < 18; i++) {
    const size = (W * 0.39) / 18;
    rect(22 + i * size, 21, size - 4, 17, P);
    rect(W - 22 - (i + 1) * size, 21, size - 4, 17, R);
  }
  line(c.tag, W / 2, 30, W * 0.16, 27, P);
  block(excerpt(quote, 145), 37, 46, W - 74, top - 52, 65, P, Head);
  const y = top + height * 0.52;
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
  rect(0, ring, W, bottom - ring, K);
  tag(W * 0.18, ring + 8, W * 0.31, c.speaker, P, K);
  tag(W * 0.82, ring + 8, W * 0.31, 'FuckPilot', R, K, 0.05);
  block(roast, 41, ring + 48, W - 82, bottom - ring - 53, 86, P, Head);
  drawScanlines(g, 0, 0, W, ring, 0.08, 5);
  rect(24, bottom, W - 48, 5, R);
  mark(169, H - 50, 272, true);
  line('▶  ' + c.typeLabel, W - 38, H - 50, W * 0.48, 37, R, Head, 'right');
  return canvas;
}
