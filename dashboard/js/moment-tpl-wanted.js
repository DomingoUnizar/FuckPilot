import { ink, K, P, R, Head, Mono, excerpt } from './moment-ink.js';
import { drawTornPaper, drawPaperNoise, SLAB_FONT } from './moment-kit.js';

// A line-up photo held against an oversize torn warrant.
export function renderWantedTemplate(_, c, opt) {
  const { W, H, variant: v, t } = opt;
  const { canvas, g, rect, block, line, art, at, wide, mark, dots, after, quote, roast } = ink(c, opt);
  const paper = '#f1dba9';
  rect(0, 0, W, H, K);
  dots(0, 0, W, H, R, 18);
  drawTornPaper(g, 30, 30, W - 60, H - 60, paper, 30, 15);
  const m = 62,
    w = W - 124;
  rect(m, 62, w, H - 124, null, 0, K, 6);
  const title = H * 0.16;
  line(t('shareWantedTitle'), W / 2, 78 + title * 0.54, w * 0.94, title * 0.82, K, SLAB_FONT);
  const top = title + 88;
  rect(m, top, w, 8, K);
  const bottom = H - 158;
  if (v === 1) {
    // Handbill with the accusation above a detective's annotation.
    const h = bottom - top,
      band = h * (0.41 - opt.balance * 0.1);
    block(roast, m + 19, top + 15, w - 38, band - 23, 75, '#9b2518', SLAB_FONT);
    rect(m + 15, top + band, w - 30, 5, K);
    const y = top + band + 14,
      below = bottom - y;
    const rw = w * (wide ? 0.36 : 0.46);
    art('inspect', W - m - rw / 2, y + below * 0.46, rw * 0.94, below * 0.83, -0.06);
    line(c.typeLabel, W - m - rw / 2, bottom - 27, rw * 0.92, 34, '#9b2518', Head);
    rect(m + 19, y + 6, w - rw - 38, 54, K);
    line(c.speaker + '  ' + c.tag, m + (w - rw) / 2, y + 34, w - rw - 60, 30, paper, Mono);
    block(quote, m + 23, y + 70, w - rw - 46, below - 82, 48, K, SLAB_FONT);
  } else if (v === 2) {
    // Full-width identification plate in the centre of a vintage broadside.
    const h = bottom - top;
    const picture = h * (wide ? 0.39 : 0.44);
    const claimH = (h - picture) * (0.43 + opt.balance * 0.12);
    const cy = top + picture * 0.53;
    const side = w * 0.3;
    art('crt-agent', W / 2, cy, w * 0.42, picture * 0.875, -0.06);
    line(c.agentName, m + side / 2, cy - 22, side * 0.88, 42, K, Head);
    line(c.tag, m + side / 2, cy + 24, side * 0.86, 31, K, Mono);
    at(W - m - side / 2, cy, 1, -0.12, () => {
      rect(-side * 0.48, -39, side * 0.96, 78, null, 3, '#b52e1b', 7);
      line(c.typeLabel.toUpperCase(), 0, 1, side * 0.85, 44, '#b52e1b', Head);
    });
    rect(m + 15, top + picture, w - 30, 4, K);
    block(quote, m + 20, top + picture + 7, w - 40, claimH - 10, 46, K, SLAB_FONT);
    rect(m + 15, top + picture + claimH, w - 30, 4, K);
    block(roast, m + 19, top + picture + claimH + 6, w - 38, h - picture - claimH - 12, 65, '#9b2518', SLAB_FONT);
  } else {
    const split = wide ? bottom : top + (bottom - top) * (0.6 + 0.07 * opt.balance);
    const h = split - top - 24;
    const photoW = w * (wide ? 0.415 : 0.52);
    const cx = m + photoW / 2 + 18;
    const tx = m + photoW + 43;
    const tw = w - photoW - 64;
    at(cx, top + h / 2 + 16, 1, -0.048, () => {
      const fw = photoW * 0.94,
        fh = h * 0.88;
      rect(-fw / 2 + 10, -fh / 2 + 10, fw, fh, K);
      rect(-fw / 2, -fh / 2, fw, fh, P, 0, K, 6);
      for (let i = 1; i <= 8; i++) rect(-fw / 2 + 10, -fh / 2 + (fh * i) / 9, fw - 20, 3, K);
      art('crt-agent', 0, -fh * 0.032, fw * 0.87, fh * 0.77, 0);
      rect(-fw * 0.44, fh * 0.235, fw * 0.88, fh * 0.21, K);
      line(c.agentName + '  ' + c.tag, 0, fh * 0.34, fw * 0.81, 39, P, Mono);
    });
    const y = top + 24;
    at(tx + tw * 0.5, y + 59, 1, -0.101, () => {
      rect(-tw * 0.47, -39, tw * 0.94, 78, null, 3, '#b52e1b', 7);
      line(c.typeLabel.toUpperCase(), 0, 1, tw * 0.86, 54, '#b52e1b', Head);
    });
    const claimEnd = wide ? top + h * 0.57 : split - 14;
    block(
      c.recordedNote ? quote : '“' + excerpt(quote, 145) + '”',
      tx,
      y + 128,
      tw,
      claimEnd - y - 140,
      54,
      K,
      SLAB_FONT,
    );
    const rx = wide ? tx : m + 24,
      rw = wide ? tw : w - 48;
    rect(rx, claimEnd, rw, 5, K);
    block(roast, rx, claimEnd + 7, rw, bottom - claimEnd - 12, 69, '#9b2518', SLAB_FONT);
  }
  rect(m, bottom, w, 6, K);
  mark(m + 156, bottom + 49, 252);
  line(after || t('shareWantedSub'), W - m - 25, bottom + 50, w * 0.56, 26, K, Head, 'right');
  drawPaperNoise(g, 0, 0, W, H, K, { count: 13000, alpha: 0.18 });
  return canvas;
}
