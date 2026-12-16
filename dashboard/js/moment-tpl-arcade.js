import { press } from './moment-press.js';
import { makeRng, drawScanlines, IMPACT_FONT } from './moment-kit.js';

const k = '#100a28',
  white = '#fff6dd',
  hot = '#ff315d',
  cyan = '#44ffff',
  gold = '#ffe535';
const bot = [
  '      ##       ',
  '     #22#      ',
  '      ##       ',
  '       #       ',
  '  ############ ',
  ' #111111111112#',
  ' #12#########2#',
  '##12#33###33#2#',
  '#212#33###33#2#',
  '#212#########2#',
  ' #222222222222#',
  '  ####2222#### ',
  ' ##22######22# ',
  '#11#222112#11##',
  '#22#222112#112#',
  ' ##2222222#### ',
  '  ##22###22#   ',
  ' #1112##2111#  ',
  ' ############  ',
];
const fire = [
  '         ##    ',
  '    #   #32#   ',
  '   #2###332#   ',
  '   #2333332# # ',
  '  #23311332##2#',
  ' #233111133332#',
  ' #23111111332# ',
  '#231111111132# ',
  '#231#1111#1132#',
  '#2311####11132#',
  ' #23111111132# ',
  ' ###23333322#  ',
  '#11##22222##   ',
  '#111#33333#    ',
  ' #22#33333##   ',
  '  ##22222222#  ',
  '  #22#####22#  ',
  ' #111#   #111# ',
  ' #####   ##### ',
];

export function renderArcadeTemplate(_, c, opt) {
  const { W, H, t, variant: v } = opt;
  const { canvas, g, line, rect, path, at, block, crop, wide, story, after, receipt, credit } = press(c, opt);
  const rng = makeRng(112 + v);
  const floor = H * [0.54, 0.57, 0.51][v],
    hud = H * 0.21;
  const sky = g.createLinearGradient(0, hud, 0, floor);
  sky.addColorStop(0, '#2c156d');
  sky.addColorStop(0.52, '#b52da6');
  sky.addColorStop(1, '#ff8159');
  rect(0, 0, W, H, k);
  crop(0, hud, W, floor - hud, () => {
    rect(0, hud, W, floor - hud, sky);
    for (let i = 0; i < 105; i++) rect(rng() * W, hud + rng() * (floor - hud), 4, 4, white);
    const r = (floor - hud) * 0.51;
    for (let i = -16; i <= 15; i++) {
      const dx = r * Math.sqrt(1 - (i / 16) ** 2);
      rect(W / 2 - dx, floor - r + (i * r) / 16, dx * 2, (r / 16) * (0.78 - i * 0.013), i < 0 ? gold : hot);
    }
    for (let x = 0; x < W; x += 42) {
      const h = 21 + rng() * r * 1.04;
      rect(x, floor - h, 44, h, k);
      rect(x + 11, floor - h - 16, 6, 16, k);
      for (let j = 12; j < h; j += 14)
        for (let u = 6; u < 34; u += 10)
          if (rng() < 0.36) rect(x + u, floor - h + j, 6, 6, rng() < 0.5 ? '#7051cd' : hot);
    }
  });
  const info = [receipt, after].filter(Boolean).join('   /   ');
  const end = H - (info ? H * 0.145 : 59);
  const boxY = floor + H * 0.056;
  crop(0, floor, W, boxY - floor, () => {
    for (let i = -12; i <= 12; i++) path(`M${W / 2 + i * 77} ${floor}l${i * 26} 130`, null, '#9336ff', 3);
    for (const dy of [0, 10, 26, 54, 90]) rect(0, floor + dy, W, 3, cyan);
  });
  const s = Math.floor(Math.min((floor - hud) / 21, W / 56));
  function fighter(sprite, x, colors, angle) {
    at(x, floor, s, angle, () =>
      sprite.forEach((row, i) =>
        [...row].forEach((ch, j) => {
          if (ch !== ' ') rect(j - 7, i - 19, 1.04, 1.04, colors[ch] || k);
        }),
      ),
    );
  }
  fighter(bot, W * [0.22, 0.26, 0.18][v], [k, white, '#339cef', cyan], -0.09);
  fighter(fire, W * [0.78, 0.74, 0.82][v], [k, gold, hot, '#ff7b12'], 0.09);
  at(W / 2, floor - (floor - hud) * 0.45, 1, -0.12, () => {
    const size = Math.min(W * 0.18, (floor - hud) * 0.56);
    line('VS', 7, 8, W * 0.23, size, k, IMPACT_FONT);
    line('VS', 0, 0, W * 0.23, size, white, IMPACT_FONT);
  });
  line(c.agentName, 35, 34, W * 0.38, 34, cyan, undefined, 'left');
  line('FUCKPILOT', W - 35, 34, W * 0.38, 34, hot, undefined, 'right');
  line(c.tag, W / 2, 34, W * 0.2, 27, gold);
  for (let i = 0; i < 20; i++) {
    const unit = (W / 2 - 52) / 20;
    rect(32 + i * unit, 59, unit - 4, 17, cyan);
    rect(W - 32 - (i + 1) * unit, 59, unit - 4, 17, hot);
  }
  block(c.quote, 44, 86, W - 88, hud - 94, story ? 71 : 64, white);
  rect(32, boxY + 8, W - 57, end - boxY - 20, '#6730b1');
  rect(25, boxY, W - 57, end - boxY - 20, k, 0, white, 6);
  rect(51, boxY - 20, W * 0.39, 43, gold);
  line('▶  ' + c.typeLabel, 51 + W * 0.195, boxY + 2, W * 0.36, 30, k);
  block(c.roast, 55, boxY + 37, W - 116, end - boxY - 72, wide ? 77 : 85, gold);
  if (info) block(info, 37, end, W - 74, H - end - 51, 34, cyan);
  line(credit, W / 2, H - 28, W - 60, 23, white);
  drawScanlines(g, 0, 0, W, H, 0.085, 5);
  return canvas;
}
