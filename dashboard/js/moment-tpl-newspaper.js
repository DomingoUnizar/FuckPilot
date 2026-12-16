import { ink, K, P, R, Head, Mono, excerpt } from './moment-ink.js';
import { SERIF_FONT, drawPaperNoise, formatRecordDate } from './moment-kit.js';

export function renderNewspaperTemplate(_, c, opt) {
  const { W, H, t, variant: v } = opt;
  const { canvas, g, line, rect, block, wide, story, art, dots, mark, quote, proof, after, tag } = ink(c, opt);
  rect(0, 0, W, H, P);
  const m = 40,
    w = W - 80,
    cap = H * 0.14;
  const mast = t('shareNewsMasthead');
  line(mast, W * 0.5, cap * 0.52, w * 0.72, cap * 0.75, K, SERIF_FONT);
  for (const d of [-1, 1]) {
    const x = W / 2 + w * 0.434 * d;
    line('✦', x, cap * 0.52, w * 0.08, 54, R, SERIF_FONT);
  }
  rect(m, cap, w, 8, K);
  line(t('shareNewsEdition') + '    ' + c.tag, m, cap + 33, w * 0.4, 26, K, Mono, 'left');
  line(c.ts ? formatRecordDate(c.ts) : '', W - m, cap + 33, w * 0.42, 26, K, Mono, 'right');
  rect(m, cap + 55, w, 3, K);
  const top = cap + 73;
  const split = H * (wide ? 0.488 : story ? 0.435 : 0.475);
  block(excerpt(c.roast, wide ? 122 : 142), m, top, w, split - top - 9, 109, K, SERIF_FONT, 'center', 900, 1.08);
  rect(m, split, w, 7, K);
  const y = split + 22,
    base = H - 105,
    h = base - y;
  const flip = v === 1;
  const artW = w * [0.52, 0.47, 0.54][v],
    x = flip ? W - m - artW : m;
  const tx = flip ? m : m + artW + 28,
    tw = w - artW - 28;
  rect(x, y, artW, h, R, 0, K, 5);
  dots(x + 5, y + 5, artW - 17, h * 0.7, K, 13);
  art('receipt-pilot.webp', x + artW / 2, y + h * 0.54, artW * 0.98, h * 0.86, flip ? 0.04 : -0.05);
  tag(x + artW * 0.36, y + 42, artW * 0.68, c.typeLabel, K, P, -0.045);
  line(c.speaker, tx, y + 20, tw, 34, R, Head, 'left');
  const claim = proof ? h * 0.51 : h;
  block(c.recordedNote ? quote : '“' + quote + '”', tx, y + 44, tw, claim - 55, 48, K, SERIF_FONT, 'left');
  if (proof) {
    rect(tx, y + claim, tw, 3, K);
    line(t('shareEvidenceLabel'), tx, y + claim + 27, tw, 29, R, Head, 'left');
    block(proof, tx, y + claim + 51, tw, h - claim - 53, 34, K, SERIF_FONT, 'left', 700);
  }
  rect(m, base + 16, w, 4, K);
  mark(m + 125, H - 43, 250);
  line(after || t('shareNewsDesk'), W - m, H - 40, w * 0.63, 26, K, Head, 'right');
  drawPaperNoise(g, 0, 0, W, H, K, { count: 5300, alpha: 0.15 });
  return canvas;
}
