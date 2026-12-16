import { ink, K, P, R, Head } from './moment-ink.js';

// The megaphone is the pivot. Its shout crosses the split between the two speakers.
export function renderDuelTemplate(_, c, opt) {
  const { W, H, t, variant: v, theme } = opt;
  const {
    canvas,
    rect,
    path,
    line,
    art,
    block,
    tag,
    dots,
    quote,
    roast,
    wide,
    story,
    rays,
    footer,
    proof,
    burst,
  } = ink(c, opt);
  const blue = theme === 'poster' ? '#47799c' : theme === 'terminal' ? '#12585a' : '#224d8c';
  const y = H * ((wide ? 0.37 : story ? 0.35 : 0.32) + opt.balance * 0.095);
  rect(0, 0, W, H, blue);
  dots(0, 0, W, y, K, 20);
  path(`M0 ${y + 48}L${W} ${y - 56}V${H}H0Z`, R, K, 14);
  rays(W * 0.27, H * 0.57, 212, W * 1.6, 49, '#10101077', 0.016);
  const m = wide ? 58 : 36;
  const end = H - 82;
  const stop = end - (proof ? H * Math.min(0.195, opt.proofWeight) : 0);
  if (v === 1) {
    const border = W * (0.46 + opt.balance * 0.085);
    rect(0, 0, border, stop, blue);
    rect(border, 0, W - border, stop, R);
    dots(0, 0, W, stop, K, 18);
    rect(border - 6, 0, 12, stop, K);
    const portrait = stop * 0.4;
    art('crt-agent', border / 2, stop - portrait / 2, border * 0.83, portrait * 0.91, -0.12);
    art('pilot-5', (W + border) / 2, portrait / 2, (W - border) * 0.84, portrait, 0.11);
    rect(22, 48, border - 44, stop - portrait - 56, P, 20, K, 7);
    tag(border * 0.5, 46, border * 0.76, c.speaker);
    block(quote, 43, 78, border - 86, stop - portrait - 103, 60, K, Head);
    rect(border + 20, portrait, W - border - 40, stop - portrait - 20, K, 20);
    block(roast, border + 40, portrait + 15, W - border - 80, stop - portrait - 50, 72, P, Head);
    art('strike-zap', border, stop * 0.5, W * 0.11, stop * 0.22);
  } else if (v === 2) {
    const stage = stop * 0.38;
    const a = (stop - stage) * (0.44 + 0.14 * opt.balance);
    rect(0, 0, W, a, P);
    tag(166, 33, 265, c.speaker);
    block(quote, 35, 62, W - 70, a - 70, 59, K, Head);
    rect(0, a + stage, W, stop - a - stage, K);
    block(roast, 34, a + stage + 8, W - 68, stop - a - stage - 17, 78, P, Head);
    art('crt-agent', W * 0.25, a + stage * 0.51, W * 0.42, stage * 0.91, -0.08);
    art('pilot-3', W * 0.74, a + stage * 0.5, W * 0.47, stage, 0.08);
    art('strike-zap', W * 0.49, a + stage * 0.53, W * 0.2, stage * 0.58);
  } else {
    const edge = wide ? W * 0.36 : W * 0.32;
    const hero = wide ? W * 0.37 : W * 0.488;
    const center = y + (stop - y) * 0.51;
    burst(edge * 0.77, center, hero * 0.59, K, null, 28);
    art('megaphone.webp', edge * 0.77, center, hero, Math.min(stop - y + 122, 790), [-0.09, 0.04, -0.16][v]);
    const x = wide ? W * 0.47 : W * 0.535;
    rect(x - 33, y + 10, W - x + 40, stop - y - 20, K, 32);
    block(roast, x - 8, y + 28, W - x - 18, stop - y - 58, story ? 87 : 78, P, Head, 'left');
    art('crt-agent', W * 0.835, y * 0.45, W * 0.26, y * 0.77, 0.09);
    rect(m, 38, W * 0.66 - m, y - 63, P, 22, K, 8);
    tag(m + 149, 42, 270, c.speaker);
    block(quote, m + 16, 69, W * 0.66 - m - 32, y - 112, 65, K, Head, 'left');
  }
  if (proof) {
    rect(0, stop, W, end - stop, P, 0, K, 8);
    line(t('shareEvidenceLabel'), m, stop + (end - stop) / 2, W * 0.19, 34, R, Head, 'left');
    block(proof, W * 0.24, stop + 10, W * 0.72, end - stop - 20, 32, K, Head, 'left');
  }
  footer();
  return canvas;
}
