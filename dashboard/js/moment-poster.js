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
  const y = wide ? H * 0.37 : H * (story ? 0.35 : 0.32);
  rect(0, 0, W, H, blue);
  dots(0, 0, W, y, K, 20);
  path(`M0 ${y + 48}L${W} ${y - 56}V${H}H0Z`, R, K, 14);
  rays(W * 0.27, H * 0.57, 212, W * 1.6, 49, '#10101077', 0.016);
  const m = wide ? 58 : 36;
  const end = H - 82;
  const stop = end - (proof ? H * 0.13 : 0);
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
  if (proof) {
    rect(0, stop, W, end - stop, P, 0, K, 8);
    line(t('shareEvidenceLabel'), m, stop + (end - stop) / 2, W * 0.19, 34, R, Head, 'left');
    block(proof, W * 0.24, stop + 10, W * 0.72, end - stop - 20, 32, K, Head, 'left');
  }
  footer();
  return canvas;
}
