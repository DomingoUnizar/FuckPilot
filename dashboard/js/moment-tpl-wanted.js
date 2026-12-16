import { press } from './moment-press.js';
import { monitor } from './moment-ink.js';
import { SLAB_FONT, drawPaperNoise, drawStar, drawTornPaper, drawPaperStains } from './moment-kit.js';

const k = '#321d15',
  paper = '#f6d79d',
  red = '#a32914',
  ochre = '#ce8844';
function mugshot(p, x, y, w, h, v) {
  const { g, at, oval, path, rect } = p;
  at(x + w / 2, y + h * 0.54, Math.min(w / 505, h / 575), 0, () => {
    oval(0, -16, 220, 244, ochre, k, 8);
    oval(0, -16, 206, 230, paper, k, 4);
    g.save();
    g.beginPath();
    g.ellipse(0, -16, 203, 227, 0, 0, 7);
    g.clip();
    for (let i = -50; i <= 50; i++) path('M-260 ' + i * 9 + 'l530 -138', null, k, 3);
    path('M-224 214Q0 -61 224 214V261H-224Z', k);
    g.restore();
    at(0, 0, 1, [0.08, -0.09, 0.025][v], () => {
      monitor(p, k, paper, ochre, ochre, 'outlaw');
      path('M-167 52Q-19 92 166 32L128 141L18 235L-139 148Z', red, k, 10);
      path('M-136 79Q-47 113 91 80Q-63 153 -136 79M-80 136L55 162L15 187Z', k);
      for (let i = 0; i < 6; i++) oval(-99 + i * 41, 106 - (i - 2) ** 2 * 3, 5, 5, paper);
      path('M-153 -102L-111 -258Q-103 -289 -43 -260Q-16 -238 27 -263Q103 -296 110 -249L154 -95Z', k, k, 9);
      path('M-115 -175L-94 -252L-64 -247L-80 -190ZM-39 -240Q20 -211 82 -258Q52 -192 -39 -240', ochre);
      path('M-133 -154Q-4 -113 133 -155L148 -98H-147Z', red);
      path('M-232 -145Q0 -58 234 -156Q177 -31 0 -81Q-201 -28 -232 -145Z', k, k, 9);
      path('M-204 -120Q-147 -90 -38 -98Q-160 -68 -204 -120M197 -125L95 -95Q172 -99 197 -125', paper);
      drawStar(g, 0, -122, 37, 18, 6, paper);
    });
  });
}

export function renderWantedTemplate(_, c, opt) {
  const { W, H, t, variant: v } = opt;
  const p = press(c, opt);
  const { canvas, g, line, rect, block, wide, story, at, receipt, after } = p;
  rect(0, 0, W, H, k);
  drawTornPaper(g, 18, 18, W - 36, H - 36, paper, 83, 10);
  drawPaperStains(g, 0, 0, W, H, k);
  rect(44, 43, W - 88, H - 86, null, 1, k, 7);
  rect(54, 53, W - 108, H - 106, null, 1, k, 2);
  const m = 79,
    w = W - 2 * m,
    title = H * 0.176;
  const mast = t('shareWantedTitle');
  line(mast, W / 2, 64 + title * 0.51, w, title * 0.87, k, SLAB_FONT);
  const bar = title + 60;
  rect(m, bar, w, 5, k);
  line('✦    ' + t('shareWantedSub') + '    ✦', W / 2, bar + 28, w, 31, k, SLAB_FONT);
  rect(m, bar + 50, w, 3, k);
  const top = bar + 66,
    base = H - 118,
    h = base - top;
  if (story) {
    mugshot(p, m, top, w, h * 0.46, v);
    at(W / 2, top + h * 0.46, 1, -0.05, () => {
      rect(-w * 0.39, -37, w * 0.78, 74, paper, 4, red, 6);
      line(c.typeLabel.toUpperCase(), 0, 1, w * 0.73, 51, red, SLAB_FONT);
    });
    line(c.agentName, W / 2, top + h * 0.46 + 90, w, 38, k, SLAB_FONT);
    block('“' + c.quote + '”', m, top + h * 0.46 + 122, w, h * 0.22 - 120, 51, k, SLAB_FONT);
  }
  const picW = wide ? w * 0.39 : w * [0.49, 0.44, 0.53][v],
    flip = v === 1;
  const picX = flip ? W - m - picW : m;
  const colX = flip ? m : m + picW + 27,
    colW = w - picW - 27;
  const split = wide ? base : top + h * (story ? 0.69 : 0.62);
  const claimH = (split - top) * (wide ? 0.48 : 0.73);
  if (!story) {
    mugshot(p, picX, top, picW, split - top - 17, v);
    at(colX + colW / 2, top + 54, 1, -0.078, () => {
      rect(-colW * 0.47, -42, colW * 0.94, 84, null, 4, red, 7);
      line(c.typeLabel.toUpperCase(), 0, 1, colW * 0.88, 56, red, SLAB_FONT);
    });
    line(c.agentName, colX + colW / 2, top + 142, colW, 39, k, SLAB_FONT);
    block('“' + c.quote + '”', colX, top + 162, colW, claimH - 92, 43, k, SLAB_FONT);
  }
  const y = wide ? top + claimH + 82 : split,
    x = wide ? colX : m,
    width = wide ? colW : w;
  const details = [receipt, after].filter(Boolean).join('   /   ');
  const infoH = details ? Math.min(95, (base - y) * 0.34) : 0;
  rect(x, y, width, 5, k);
  block(c.roast, x, y + 9, width, base - y - 14 - infoH, 74, red, SLAB_FONT);
  if (details) block(details, x, base - infoH, width, infoH - 6, 29, k, SLAB_FONT);
  rect(m, base, w, 4, k);
  line('FUCKPILOT   ✦   ' + c.tag + '   ✦   ' + c.redactChip, W / 2, base + 29, w, 25, k, SLAB_FONT);
  drawPaperNoise(g, 0, 0, W, H, k, { count: 16000, alpha: 0.22, fibers: 175 });
  return canvas;
}
