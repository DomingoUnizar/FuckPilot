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
  const base = H - 105;
  if (v === 1) {
    // A black front-page column holds the headline alongside a separate interview.
    const lead = w * (wide ? 0.44 : 0.48);
    const available = base - top;
    const imageH = available * (wide ? 0.53 : 0.42);
    rect(m, top, lead, available, K);
    block(
      excerpt(c.roast, 148),
      m + 17,
      top + 14,
      lead - 34,
      available - imageH - 22,
      82,
      P,
      Head,
      'left',
      900,
      1.1,
    );
    art('receipt-pilot.webp', m + lead / 2, base - imageH * 0.5, lead * 0.96, imageH * 0.95);
    const tx = m + lead + 25,
      tw = w - lead - 25;
    rect(tx, top, tw, 57, R);
    line(c.speaker, tx + 14, top + 30, tw - 28, 34, K, Head, 'left');
    const row = proof ? available * (0.52 + 0.08 * opt.balance) : available;
    block(quote, tx, top + 67, tw, row - 80, 55, K, SERIF_FONT, 'left');
    if (proof) {
      rect(tx, top + row, tw, 5, K);
      line(t('shareEvidenceLabel'), tx, top + row + 34, tw, 34, R, Head, 'left');
      block(proof, tx, top + row + 65, tw, available - row - 72, 39, K, SERIF_FONT, 'left', 700);
    }
  } else {
    const split = H * ((wide ? 0.488 : story ? 0.435 : 0.475) - 0.06 * opt.balance);
    block(excerpt(c.roast, wide ? 122 : 142), m, top, w, split - top - 9, 109, K, SERIF_FONT, 'center', 900, 1.08);
    rect(m, split, w, 7, K);
    const y = split + 22,
      h = base - y;
    if (v === 2) {
      // Full-width lead photograph and the two accounts printed below.
      const pic = h * (proof ? 0.43 : 0.56);
      rect(m, y, w, pic, K);
      dots(m + 6, y + 5, w - 18, pic * 0.9, R, 14);
      art('receipt-pilot.webp', W / 2, y + pic * 0.5, w * 0.66, pic * 0.98);
      tag(m + w * 0.18, y + pic * 0.45, w * 0.31, c.typeLabel, R, K);
      const col = proof ? w * 0.47 : w;
      const bar = y + pic + 12;
      line(c.speaker, m, bar + 18, col, 30, R, Head, 'left');
      block(quote, m, bar + 39, col, h - pic - 54, 43, K, SERIF_FONT, 'left');
      if (proof) {
        rect(m + col + 14, bar, 3, h - pic - 15, K);
        line(t('shareEvidenceLabel'), m + col + 32, bar + 18, w - col - 32, 29, R, Head, 'left');
        block(proof, m + col + 32, bar + 39, w - col - 32, h - pic - 54, 38, K, SERIF_FONT, 'left');
      }
    } else {
      const artW = w * 0.52,
        x = m;
      const tx = m + artW + 28,
        tw = w - artW - 28;
      rect(x, y, artW, h, R, 0, K, 5);
      dots(x + 5, y + 5, artW - 17, h * 0.7, K, 13);
      art('receipt-pilot.webp', x + artW / 2, y + h * 0.54, artW * 0.98, h * 0.86, -0.05);
      tag(x + artW * 0.36, y + 42, artW * 0.68, c.typeLabel, K, P, -0.045);
      line(c.speaker, tx, y + 20, tw, 34, R, Head, 'left');
      const claim = proof ? h * (0.56 + opt.balance * 0.06 - opt.proofWeight * 0.28) : h;
      block(c.recordedNote ? quote : '“' + quote + '”', tx, y + 44, tw, claim - 55, 48, K, SERIF_FONT, 'left');
      if (proof) {
        rect(tx, y + claim, tw, 3, K);
        line(t('shareEvidenceLabel'), tx, y + claim + 27, tw, 29, R, Head, 'left');
        block(proof, tx, y + claim + 51, tw, h - claim - 53, 34, K, SERIF_FONT, 'left', 700);
      }
    }
  }
  rect(m, base + 16, w, 4, K);
  mark(m + 125, H - 43, 250);
  line(after || t('shareNewsDesk'), W - m, H - 40, w * 0.63, 26, K, Head, 'right');
  drawPaperNoise(g, 0, 0, W, H, K, { count: 5300, alpha: 0.15 });
  return canvas;
}
