import { press } from './moment-press.js';
import { drawHalftone, drawPaperNoise, formatRecordDate, SERIF_FONT, DISPLAY_FONT } from './moment-kit.js';

const k = '#191918',
  paper = '#f4f0e2',
  red = '#dc311c';
function scene(p, x, y, w, h, v) {
  const { g, crop, at, rect, path, oval, line } = p;
  crop(x, y, w, h, () => {
    rect(x, y, w, h, '#c9c4b5');
    drawHalftone(g, x, y, w, h, k, 8, 2);
    at(x + w / 2, y + h * 0.54, Math.min(w / 505, h / 436), v === 1 ? 0.06 : -0.04, () => {
      for (const d of [-1, 1])
        at(0, 0, 1, 0, () => {
          g.scale(d, 1);
          path(
            'M60 76Q270 74 217 -121Q211 -69 160 -90Q204 -192 113 -240Q143 -111 73 -153Q11 -178 0 -251L0 108Z',
            red,
          );
          path('M87 71Q203 3 184 -53Q163 -22 127 -24Q153 -90 111 -126L36 -33Z', paper);
          path('M-3 -65Q-91 -154 -61 -230Q-37 -186 4 -169Z', red);
          oval(224, -175, 8, 19, red, null, 0, 0.51);
        });
      // A poker-faced machine calmly drinking coffee in a burning dumpster.
      rect(-132, -122, 235, 173, paper, 34, k, 10);
      rect(-107, -97, 187, 94, k, 19);
      oval(-58, -50, 9, 21, paper);
      oval(20, -50, 9, 21, paper);
      path('M-29 -31h21M-17 -126v-31', null, k, 8);
      oval(-17, -161, 13, 13, paper, k, 7);
      oval(150, 0, 25, 26, paper, k, 9);
      rect(62, -30, 82, 71, paper, 8, k, 9);
      path('M90 -47q-17 -15 0 -29t0 -29M115 -47q-17 -15 0 -29', null, k, 6);
      path('M-201 38H204L171 171H-169Z', k, k, 8);
      for (let i = -4; i <= 4; i++) rect(i * 35 - 5, 57, 9, 95, '#56564e');
      rect(-219, 27, 438, 27, paper, 4, k, 9);
      rect(-100, 74, 200, 65, paper);
      line('</>', 0, 108, 170, 59, k);
      for (const d of [-1, 1]) oval(d * 127, 185, 18, 18, k);
    });
  });
  rect(x, y, w, h, null, 0, k, 4);
}

export function renderNewspaperTemplate(_, c, opt) {
  const { W, H, t, variant: v } = opt;
  const p = press(c, opt);
  const { canvas, g, line, rect, block, wide, story, at, receipt, after } = p;
  const m = 40,
    w = W - 2 * m;
  rect(0, 0, W, H, paper);
  const header = H * 0.176;
  line(t('shareNewsMasthead'), W / 2, header * 0.445, w, header * 0.65, k, SERIF_FONT);
  rect(m, header * 0.79, w, 6, k);
  line('FUCKPILOT    ' + c.tag, m, header * 0.91, w * 0.32, 24, k, undefined, 'left');
  line(c.ts ? formatRecordDate(c.ts) : '', W / 2, header * 0.91, w * 0.28, 23, k);
  line(t('shareNewsEdition'), W - m, header * 0.91, w * 0.31, 24, k, undefined, 'right');
  rect(m, header, w, 3, k);
  const start = header + 17,
    end = H - 62;
  const lead = wide ? start + 155 : start + H * (story ? 0.22 : 0.235);
  block(c.roast, m, start, w, lead - start - 12, wide ? 109 : 116, k, SERIF_FONT, 'center', 900, 1.1);
  rect(m, lead, w, 3, k);
  const photoW = w * [0.49, 0.43, 0.54][v],
    flip = v === 1;
  const photoX = flip ? W - m - photoW : m;
  const colX = flip ? m : m + photoW + 31,
    colW = w - photoW - 31;
  const top = lead + 21,
    h = end - top;
  scene(p, photoX, top, photoW, h - 61, v);
  at(photoX + 15, top + 46, 1, -0.078, () => {
    rect(-8, -27, photoW * 0.65, 54, red);
    line(c.typeLabel, photoW * 0.325 - 8, 1, photoW * 0.61, 34, paper, DISPLAY_FONT);
  });
  line(
    c.agentName + '   /   ' + t('shareStatSeverity') + ' ' + c.severity + '/5',
    photoX,
    end - 30,
    photoW,
    24,
    k,
    undefined,
    'left',
  );
  const update = [receipt, after].filter(Boolean).join('   /   ');
  const split = update ? h * 0.51 : h - 15;
  line(t('shareCaseAiSaid').toUpperCase(), colX, top + 20, colW, 30, red, DISPLAY_FONT, 'left');
  block('“' + c.quote + '”', colX, top + 43, colW, split - 56, 60, k, SERIF_FONT, 'left');
  if (update) {
    rect(colX, top + split, colW, 3, k);
    block(update, colX, top + split + 6, colW, h - split - 20, 38, k, SERIF_FONT, 'left', 700);
  }
  rect(m, end, w, 8, k);
  rect(m, end + 13, w, 2, k);
  line(c.redactChip, m, end + 37, w * 0.45, 22, k, undefined, 'left');
  line('FuckPilot   /   ' + t('shareNewsDesk'), W - m, end + 37, w * 0.5, 22, k, undefined, 'right');
  drawPaperNoise(g, 0, 0, W, H, k, { count: 8500, alpha: 0.14 });
  return canvas;
}
