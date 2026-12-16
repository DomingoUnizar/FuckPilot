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
  const split = wide ? bottom : top + (bottom - top) * 0.6;
  const h = split - top - 24;
  const photoW = w * (wide ? 0.415 : 0.52),
    flip = v === 1;
  const cx = flip ? W - m - photoW / 2 - 18 : m + photoW / 2 + 18;
  const tx = flip ? m + 21 : m + photoW + 43;
  const tw = w - photoW - 64;
  at(cx, top + h / 2 + 16, 1, flip ? 0.045 : -0.048, () => {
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
  rect(m, bottom, w, 6, K);
  mark(m + 156, bottom + 49, 252);
  line(after || t('shareWantedSub'), W - m - 25, bottom + 50, w * 0.56, 26, K, Head, 'right');
  drawPaperNoise(g, 0, 0, W, H, K, { count: 13000, alpha: 0.18 });
  return canvas;
}
