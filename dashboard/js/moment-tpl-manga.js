import { press } from './moment-press.js';
import { drawHalftone, DISPLAY_FONT } from './moment-kit.js';

const k = '#100f17',
  white = '#fffef9',
  spot = '#ef233c';

// Two reaction shots of the same cat, before and after the receipts.
function cat(p, shock) {
  const { oval, path, at, rect, g } = p;
  path('M-161 51L-175 -167L-74 -106Q2 -130 69 -107L172 -173L156 31Q177 145 0 145Q-165 143 -161 51Z', white, k, 12);
  for (const d of [-1, 1])
    at(0, 0, 1, 0, () => {
      g.scale(d, 1);
      path('M115 -99L155 -139L148 -57Z', k);
      path('M124 38L194 16M125 54L191 66', null, k, 7);
      if (shock) {
        oval(69, -19, 52, 61, white, k, 7);
        oval(69, -19, 11, 15, k);
        path('M17 -66L105 -104', null, k, 9);
        for (let i = 0; i < 8; i++) path('M' + (12 + i * 14) + ' -89l-4 ' + (65 - i * 5), null, k, 2);
      } else {
        path('M30 7Q56 -52 104 -3Q67 -19 30 7', k, k, 5);
        for (let i = 0; i < 3; i++) path('M' + (64 + i * 12) + ' 16l-8 15', null, k, 4);
      }
      oval(88, 121, 40, 28, white, k, 8);
      path('M78 127v17M94 127v16', null, k, 4);
    });
  if (shock) {
    oval(0, 77, 43, 50, k);
    oval(0, 101, 29, 17, spot);
    path('M-138 -29Q-177 27 -137 28Q-116 26 -138 -29', white, k, 4);
  } else path('M-37 33Q-18 58 0 29Q20 57 37 32', null, k, 8);
  rect(-165, 153, 333, 22, k);
  for (let i = -6; i <= 6; i++) rect(i * 22 - 9, 148, 18, 9, white, 0, k, 3);
}

export function renderMangaTemplate(_, c, opt) {
  const { W, H, t, variant: v } = opt;
  const p = press(c, opt);
  const { canvas, g, line, rect, at, block, crop, rays, wide, evidence, after, credit } = p;
  rect(0, 0, W, H, white);
  const m = 29,
    w = W - 2 * m,
    top = 86;
  line(c.agentName + '   /   ' + c.typeLabel, m, 44, w * 0.68, 38, k, DISPLAY_FONT, 'left');
  line('FUCKPILOT   ' + c.tag, W - m, 44, w * 0.3, 26, spot, undefined, 'right');
  const end = H - 62 - (after ? H * 0.145 : 0);
  const strip = evidence ? (end - top) * 0.22 : 0;
  const first = (end - top - strip) * [0.43, 0.49, 0.39][v];
  function panel(y, h, shock, txt) {
    const flip = shock !== (v === 1);
    const artW = w * (wide ? 0.35 : 0.43),
      cx = flip ? W - m - artW / 2 : m + artW / 2;
    const tx = flip ? m + 21 : m + artW + 7,
      tw = w - artW - 28;
    crop(m, y, w, h, () => {
      rect(m, y, w, h, shock ? k : '#ddd');
      if (!shock) drawHalftone(g, m, y, w, h, '#17131d88', 10, 2.4);
      rays(cx, y + h * 0.54, 134, W * 1.6, shock ? 128 : 36, white, shock ? 0.011 : 0.022);
      at(cx, y + h * 0.55, Math.min(artW / 402, h / 319) * (shock ? 1.19 : 1), flip ? 0.13 : -0.09, () =>
        cat(p, shock),
      );
      rect(tx, y + 21, tw, h - 42, white, shock ? 5 : Math.min(96, h * 0.28), k, 7);
      block(txt, tx + 25, y + 46, tw - 50, h - 92, shock ? 81 : 59, k);
    });
    rect(m, y, w, h, null, 0, k, 9);
  }
  panel(top, first - 15, false, c.quote);
  if (evidence) {
    const y = top + first;
    rect(m, y, w, strip - 15, k);
    at(m + 26, y + strip * 0.43, 1, -0.12, () => {
      line('!?', w * 0.09, 4, w * 0.19, strip * 0.76, spot, DISPLAY_FONT);
    });
    block(
      t('shareEvidenceLabel') + '   /   ' + evidence,
      m + w * 0.24,
      y + 9,
      w * 0.73,
      strip - 33,
      42,
      white,
      undefined,
      'left',
    );
  }
  panel(top + first + strip, end - top - first - strip, true, c.roast);
  if (after) {
    rect(m, end + 16, w, H - end - 78, spot);
    const response = c.amAdmitted && c.admitQuote;
    const captionW = response ? w * 0.48 : w;
    const height = H - end - 92;
    block(after, m + 15, end + 23, captionW - 30, height, 32, white);
    if (response) {
      rect(m + captionW, end + 16, w - captionW, height + 14, white, 0, k, 7);
      block('“' + response + '”', m + captionW + 16, end + 23, w - captionW - 32, height, 44, k);
    }
  }
  line(credit, W / 2, H - 31, w, 24, k);
  return canvas;
}
