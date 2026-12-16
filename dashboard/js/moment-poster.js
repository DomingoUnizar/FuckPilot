import { press } from './moment-press.js';
import { monitor, inferno } from './moment-ink.js';
import { drawHalftone, drawStar, IMPACT_FONT, DISPLAY_FONT } from './moment-kit.js';

const inks = {
  dark: ['#1646ec', '#f33225', '#ffdc25', '#fff8e6', '#100e1a', '#84d7ff'],
  terminal: ['#006051', '#781154', '#beff19', '#defff5', '#070c19', '#1eefa5'],
  poster: ['#1283b7', '#d83719', '#ffb914', '#ffedc8', '#221b1d', '#a0e0e0'],
};

export function renderDuelTemplate(_, c, opt) {
  const { W, H, t, variant: v, theme } = opt;
  const p = press(c, opt);
  const { canvas, g, rect, path, at, block, rays, line, receipt, after, credit, wide, story } = p;
  const [blue, red, gold, paper, k, ice] = inks[theme] || inks.dark;
  const mid = H * 0.49,
    s = Math.min(W / 1080, H / 1240);
  const axis = [0.5, 0.55, 0.45][v] * W;
  rect(0, 0, W, H, blue);
  path(`M${axis + 100} 0H${W}V${H}H${axis - 110}L${axis + 38} ${mid + 24}h-106Z`, red, k, 15);
  drawHalftone(g, 0, 0, W, H, '#100d2738', 15, 3.8);
  rays(axis, mid, 230, W * 1.9, 49, '#ffffff50', 0.012);
  path(`M${axis + 100} 0L${axis - 68} ${mid + 24}h106L${axis - 110} ${H}`, null, gold, 9);
  at(axis * 0.5, mid + 16, s * (v === 1 ? 1.04 : 1), -0.17, () => monitor(p, k, paper, ice, gold));
  at((axis + W) * 0.5, mid + 25, s * (v === 2 ? 1.02 : 0.96), 0.18, () => inferno(p, k, paper, red, gold));
  at(axis, mid, s, -0.15, () => {
    drawStar(g, 0, 0, 143, 93, 13, k);
    drawStar(g, 0, 0, 127, 81, 13, gold);
    line('VS', 2, 5, 131, 102, k, IMPACT_FONT);
  });
  const footer = [receipt, after].filter(Boolean).join('     /     ');
  const end = H - (footer ? H * 0.117 : 58);
  const top = mid - 227 * s,
    bottom = mid + 220 * s;
  function balloon(y, h, txt, label, bg, tail, sign) {
    const x = wide ? W * 0.085 : 44,
      w = W - 2 * x;
    rect(x + 10, y + 12, w, h, k, 36);
    rect(x, y, w, h, bg, 36, k, 9);
    const anchor = sign > 0 ? y + h : y;
    path(`M${tail - 51} ${anchor - sign * 4}l60 ${sign * 43}l5 ${-sign * 43}`, bg, k, 9);
    rect(tail - 54, anchor - 6, 70, 12, bg);
    const lx = sign > 0 ? x + 38 : x + w - 342;
    at(lx, y - 6, 1, -0.045, () => {
      rect(0, -23, 304, 51, k);
      line(label, 152, 5, 277, 28, paper, DISPLAY_FONT);
    });
    block(txt, x + 30, y + 26, w - 60, h - 45, sign > 0 ? 78 : 94, k);
  }
  balloon(89, top - 89, c.quote, c.agentName, paper, W * 0.3, 1);
  balloon(bottom, end - bottom - 17, c.roast, 'FuckPilot', gold, W * 0.57, -1);
  rect(0, 0, W, 48, k);
  line(c.typeLabel + '   //   ' + c.tag, 32, 25, W * 0.54, 26, gold, DISPLAY_FONT, 'left');
  line('FUCKPILOT    /    RAGE MOMENTS', W - 32, 25, W * 0.4, 23, paper, undefined, 'right');
  rect(0, end, W, H - end, k);
  if (footer) block(footer, 34, end + 6, W - 68, H - end - 51, story ? 34 : 29, paper);
  line(credit + '   /   ' + t('shareStatDrama') + ' ' + c.drama + '/100', W / 2, H - 25, W - 60, 22, ice);
  return canvas;
}
