import { ink, K, P, R, Head, Mono, excerpt } from './moment-ink.js';

export function renderMangaTemplate(_, c, opt) {
  const { W, H, variant: v, t } = opt;
  const {
    canvas,
    rect,
    path,
    art,
    tag,
    mark,
    at,
    crop,
    dots,
    rays,
    block,
    line,
    speech,
    quote,
    roast,
    after,
    proof,
    wide,
  } = ink(c, opt);
  rect(0, 0, W, H, P);
  const m = 24,
    w = W - 2 * m;
  mark(175, 53, 270);
  line(c.speaker + '   /   ' + c.tag, W - m, 55, W * 0.54, 34, K, Head, 'right');
  const start = 105,
    end = H - (after ? H * 0.127 : 26);
  const strip = proof ? (end - start) * Math.max(0.19, opt.proofWeight) : 0;
  const split = start + (end - start - strip) * ([0.43, 0.47, 0.39][v] + opt.balance * 0.1);
  function frame(y, h, fn) {
    crop(m, y, w, h, fn);
    rect(m, y, w, h, null, 0, K, 9);
  }
  if (v === 2) {
    // Two vertical panels with a final strip of evidence.
    const edge = W * (0.46 + 0.085 * opt.balance),
      bottom = end - strip;
    const h = bottom - start - 12;
    const left = edge - m - 8,
      right = W - m - edge - 8;
    rect(m, start, left, h, K);
    rect(edge + 8, start, right, h, R, 0, K, 8);
    crop(edge + 8, start, right, h, () => rays(edge + 8 + right / 2, start + h * 0.27, 80, W * 1.6, 74, K, 0.012));
    speech(quote, m + 11, start + 15, left - 22, h * 0.51, 1, P, 48);
    art(c.recordedNote ? 'inspect' : 'crt-agent', m + left / 2, start + h * 0.78, left * 0.95, h * 0.4, -0.08);
    art('pilot-5', edge + 8 + right / 2, start + h * 0.2, right * 0.98, h * 0.39);
    speech(roast, edge + 21, start + h * 0.4, right - 26, h * 0.51, -1, P, 58);
    if (proof) {
      rect(m, bottom, w, strip, K);
      line(t('shareEvidenceLabel'), W * 0.15, bottom + strip / 2, W * 0.19, 36, R, Head);
      block(proof, W * 0.27, bottom + 8, W * 0.68, strip - 16, 38, P, Mono, 'left');
    }
  } else {
    frame(start, split - start - 15, () => {
      const h = split - start - 15;
      rect(m, start, w, h, v === 1 ? P : R);
      dots(m, start, w, h, K, 15);
      art(
        c.recordedNote ? 'inspect' : 'crt-agent',
        W * (v === 1 ? 0.815 : 0.185),
        start + h * 0.56,
        W * 0.31,
        h * 0.91,
        -0.085,
      );
      speech(excerpt(quote, 110), W * (v === 1 ? 0.057 : 0.335), start + 17, W * 0.605, h - 74, 1, P, 57);
    });
    if (proof) {
      frame(split, strip - 15, () => {
        rect(m, split, w, strip, K);
        const cy = split + (strip - 15) * 0.5;
        at(W / 2, cy, 1, -0.023, () => {
          rect(-W * 0.56, -strip * 0.38, W * 1.12, strip * 0.76, P);
          for (let i = -16; i <= 16; i++)
            for (const d of [-1, 1]) rect((i * W) / 32, d * strip * 0.328 - 4, 12, 8, K);
          line(t('shareEvidenceLabel'), -W * 0.335, 0, W * 0.212, 36, K, Head);
          art('ring-proof', -W * 0.335, 0, W * 0.29, strip * 0.91);
          block(
            excerpt(proof, 88),
            -W * 0.186,
            -strip * 0.283,
            W * 0.602,
            strip * 0.566,
            34,
            K,
            Mono,
            'left',
            700,
          );
        });
      });
    }
    const y = split + strip,
      h = end - y;
    frame(y, h, () => {
      rect(m, y, w, h, v === 1 ? P : R);
      rays(W * 0.8, y + h * 0.61, 100, W * 2, 76, K, 0.014);
      art(['pilot-4', 'pilot-3', 'pilot-5'][v], W * 0.788, y + h * 0.544, W * 0.407, h * 1.02, 0.025);
      speech(roast, m + 19, y + 20, W * 0.543, h - 81, -1, P, 66);
    });
  }
  if (after) {
    const reply = c.amAdmitted && c.admitQuote;
    rect(m, end + 12, w, H - end - 31, K);
    if (reply) {
      block(t('shareCaseAftermath') + '   /   ' + after, m + 14, end + 16, w * 0.36, H - end - 40, 28, P, Head);
      rect(m + w * 0.398, end + 17, w * 0.596, H - end - 42, P);
      block('“' + excerpt(reply, 72) + '”', m + w * 0.41, end + 22, w * 0.57, H - end - 54, 31, K, Head);
    } else block(after, m + 17, end + 16, w - 34, H - end - 40, 34, P, Head);
  }
  return canvas;
}
