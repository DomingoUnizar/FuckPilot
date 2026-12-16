import { press } from './moment-press.js';
import { DISPLAY_FONT } from './moment-kit.js';

export function renderMinimalTemplate(_, c, opt) {
  const { W, H, variant: v } = opt;
  const { canvas, g, rect, oval, path, line, at, block, wide, after, receipt, credit } = press(c, opt);
  const bg = ['#ff79bb', '#d4ff26', '#ff602c'][v],
    k = '#101013';
  rect(0, 0, W, H, bg);
  const x = 48,
    left = wide ? W * 0.59 : W - x * 2;
  line('FuckPilot', x, 59, W * 0.44, 49, k, DISPLAY_FONT, 'left');
  line(c.tag + '  /  ' + c.typeLabel, W - x, 60, W * 0.46, 30, k, undefined, 'right');
  rect(x, 100, W - 2 * x, 6, k);
  const note = [receipt, after].filter(Boolean).join('   /   ');
  const base = H - (note ? 144 : 70);
  const by = wide ? base : base - H * 0.31;
  const textStart = 126 + (by - 126) * 0.25;
  block(c.agentName + '   /   ' + c.quote, x, 122, left, textStart - 126, 48, k, undefined, 'left', 700);
  block(c.roast, x, textStart, left, by - textStart, wide ? 176 : 214, k, DISPLAY_FONT, 'left', 900, 1.08);
  const r = wide ? W * 0.157 : Math.min(W * 0.245, H * 0.154);
  at(
    wide ? W * 0.8 : [0.68, 0.3, 0.5][v] * W,
    wide ? H * 0.48 : base - H * 0.16,
    r / 160,
    [0.23, -0.24, 0.08][v],
    () => {
      oval(0, 0, 152, 152, k);
      for (const d of [-1, 1]) {
        const xx = d * 55;
        path('M' + (xx - 24) + ' -74l48 61m0 -61l-48 61', null, bg, 19);
      }
      path('M-97 19Q0 156 97 19', null, bg, 17);
      path('M91 24Q118 63 110 79Q91 109 72 79Q64 63 91 24', bg);
      if (!wide && v === 1) g.scale(-1, 1);
      if (!wide) for (let i = 0; i < 3; i++) rect(-212 - i * 38, -72 + i * 56, 44 + i * 21, 13, k);
    },
  );
  rect(x, base, W - 2 * x, 5, k);
  if (note) block(note, x, base + 8, W - 2 * x, H - base - 60, 29, k, undefined, 'left');
  line(credit, x, H - 32, W - 2 * x, 24, k, undefined, 'left');
  return canvas;
}
