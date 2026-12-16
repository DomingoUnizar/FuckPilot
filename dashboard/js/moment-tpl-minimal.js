import { ink, K, P, R, Head, opening } from './moment-ink.js';

// A torn-off gig poster: the roast gets the whole stage.
export function renderMinimalTemplate(_, c, opt) {
  const { W, H, variant: v } = opt;
  const { canvas, rect, path, art, block, dots, mark, wide, at, line, roast, after } = ink(c, opt);
  const bg = [P, K, R][v],
    fg = v === 1 ? P : K,
    accent = v === 2 ? P : R;
  rect(0, 0, W, H, bg);
  const x = 52,
    w = wide ? W * 0.61 : W - 104;
  mark(196, 67, 290, v === 1);
  line(c.speaker + '   /   ' + c.tag, W - x, 68, W * 0.5, 33, fg, Head, 'right');
  const split = wide ? H * 0.84 : H * 0.588;
  const claimH = wide ? H * 0.165 : H * 0.155;
  block(
    c.recordedNote ? opening(c.quote, 135) : '“' + opening(c.quote, 135) + '”',
    x,
    125,
    w,
    claimH,
    46,
    fg,
    Head,
    'left',
  );
  const top = 130 + claimH;
  block(roast, x, top, w, split - top, wide ? 147 : 155, fg, Head, 'left', 900, 1.1);
  const anchor = wide ? W * 0.818 : W * [0.7, 0.32, 0.664][v];
  const cy = wide ? H * 0.53 : H * 0.807;
  const side = wide ? W * 0.37 : Math.min(H * 0.389, W * 0.614);
  dots(0, split + 6, W, H - split, fg, 16, true);
  path(`M0 ${H * 0.91}L${W} ${H * 0.83}V${H}H0Z`, accent);
  if (v === 2 && !wide) {
    at(anchor, cy, side / 500, 0, () => {
      path('M-150 18 C-459 -171 -478 120 -327 88 C-206 63 -433 -130 -658 36', null, K, 7);
      art('dispatch', 0, 0, 524, 524, -0.12);
    });
  } else art(['pilot-2', 'pilot-5', 'pilot-3'][v], anchor, cy, side, side, [-0.09, 0.1, -0.14][v]);
  const left = !wide && v === 1 ? W * 0.63 : x;
  const note = after || c.typeLabel;
  at(left, H * 0.934, 1, -0.06, () => {
    rect(-12, -27, W * 0.34, 55, K);
    line(note, W * 0.17 - 12, 0, W * 0.31, 33, P, Head);
  });
  art('brush-double', wide ? W * 0.25 : W * 0.39, split + 6, wide ? W * 0.39 : W * 0.65, 65, -0.035);
  return canvas;
}
