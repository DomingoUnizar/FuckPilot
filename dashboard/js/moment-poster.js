// AI 名场面 (Rage Moments) comic poster renderer.
// Pure canvas 2D drawing with system fonts: no network, no images, deterministic layout.
import { SWEAR } from './i18n.js';

const INK = '#0c0c12';

const DISPLAY_FONT = '"Arial Black", "Segoe UI Black", "Helvetica Neue", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", "Noto Sans CJK SC", Impact, sans-serif';
const BODY_FONT = '"Segoe UI", "Helvetica Neue", "PingFang SC", "Microsoft YaHei UI", "Noto Sans SC", "Noto Sans CJK SC", Arial, sans-serif';
const MONO_FONT = 'ui-monospace, "Cascadia Mono", Consolas, "Liberation Mono", Menlo, monospace';

const PALETTES = {
  dark: {
    mono: false,
    brand: '#ffffff',
    robotLabel: '#cfe3ff',
    bgLeft: ['#12328a', '#091a4a'],
    bgRight: ['#8c1218', '#3a070c'],
    dotsLeft: 'rgba(140, 190, 255, 0.26)',
    dotsRight: 'rgba(255, 150, 140, 0.24)',
    ink: '#0c0c12',
    paper: '#fff8e6',
    paperAlt: '#fff1cf',
    text: '#14141c',
    panelLeft: '#182246',
    panelRight: '#2a1218',
    panelBorder: '#0c0c12',
    panelDots: 'rgba(255, 255, 255, 0.12)',
    tabLeft: '#7fb2ff',
    tabLeftText: '#081228',
    tabRight: '#ff6a4d',
    tabRightText: '#1c0604',
    bubbleBg: '#fff8e6',
    bubbleText: '#12121a',
    bubbleBorder: '#0c0c12',
    accent: '#ffd21f',
    accentText: '#14141c',
    lightning: '#ffd21f',
    robotBody: '#7fb2ff',
    robotLight: '#cfe3ff',
    robotDark: '#3e6ecb',
    robotScreen: '#0d1730',
    robotGlow: '#8ff0ff',
    robotLine: '#0c0c12',
    flame: '#ff5a36',
    flameHot: '#ffd21f',
    flameLine: '#0c0c12',
    headerText: '#fff8e6',
    headerSub: '#b9c6ee',
    topBar: 'rgba(6, 8, 16, 0.72)',
    footerBg: '#08090f',
    footerText: '#fff8e6',
    footerSub: '#9aa3bd',
    evidenceBg: '#fff3cf',
    evidenceText: '#1a1710',
    stamp: '#d92128',
    admitBg: '#ffe7a2',
    admitText: '#3a2600',
    reworkBg: '#9df0c0',
    reworkText: '#062b17',
    relapseBg: '#e6d4ff',
    relapseText: '#2c1250',
    statBg: '#fff8e6',
    statText: '#14141c',
    statSub: '#6c6a72',
  },
  terminal: {
    mono: true,
    brand: '#8dffb0',
    robotLabel: '#7dffab',
    bgLeft: ['#04170d', '#010a05'],
    bgRight: ['#1a0a10', '#080407'],
    dotsLeft: 'rgba(80, 255, 140, 0.2)',
    dotsRight: 'rgba(255, 120, 120, 0.16)',
    ink: '#031008',
    paper: '#03140a',
    paperAlt: '#062012',
    text: '#b9ffcf',
    panelLeft: '#04180c',
    panelRight: '#12100c',
    panelBorder: '#000000',
    panelDots: 'rgba(94, 255, 140, 0.18)',
    tabLeft: '#4dff8a',
    tabLeftText: '#02140a',
    tabRight: '#ffb347',
    tabRightText: '#1a0e00',
    bubbleBg: '#04190d',
    bubbleText: '#b9ffcf',
    bubbleBorder: '#3dff7a',
    accent: '#b7ff3c',
    accentText: '#03120a',
    lightning: '#b7ff3c',
    robotBody: '#0f3a22',
    robotLight: '#1f7045',
    robotDark: '#082516',
    robotScreen: '#03150b',
    robotGlow: '#7dffab',
    robotLine: '#4dff8a',
    flame: '#48ff7e',
    flameHot: '#d6ff6b',
    flameLine: '#03120a',
    headerText: '#8dffb0',
    headerSub: '#3f9c5d',
    topBar: 'rgba(1, 8, 4, 0.8)',
    footerBg: '#010a05',
    footerText: '#8dffb0',
    footerSub: '#3a8c55',
    evidenceBg: '#062012',
    evidenceText: '#b9ffcf',
    stamp: '#48ff7e',
    admitBg: '#0a2c18',
    admitText: '#c9ffd9',
    reworkBg: '#0c361d',
    reworkText: '#c9ffd9',
    relapseBg: '#1a1030',
    relapseText: '#d9c8ff',
    statBg: '#04190d',
    statText: '#b9ffcf',
    statSub: '#4f9c68',
  },
  poster: {
    mono: false,
    brand: '#1b1210',
    robotLabel: '#f4f9ff',
    bgLeft: ['#f6e7cd', '#e9d3ae'],
    bgRight: ['#d7261e', '#8f1215'],
    dotsLeft: 'rgba(140, 60, 30, 0.18)',
    dotsRight: 'rgba(255, 220, 160, 0.24)',
    ink: '#160d0b',
    paper: '#fff7e6',
    paperAlt: '#ffe9c2',
    text: '#1b1210',
    panelLeft: '#f8ecd4',
    panelRight: '#fbe3cf',
    panelBorder: '#160d0b',
    panelDots: 'rgba(120, 50, 20, 0.13)',
    tabLeft: '#e0262d',
    tabLeftText: '#fff7e6',
    tabRight: '#160d0b',
    tabRightText: '#ffd21f',
    bubbleBg: '#fffdf6',
    bubbleText: '#1b1210',
    bubbleBorder: '#160d0b',
    accent: '#ffd21f',
    accentText: '#1b1210',
    lightning: '#ffd21f',
    robotBody: '#d9e6f5',
    robotLight: '#f4f9ff',
    robotDark: '#8a9db3',
    robotScreen: '#1c2430',
    robotGlow: '#ffe066',
    robotLine: '#160d0b',
    flame: '#e0262d',
    flameHot: '#ffb02e',
    flameLine: '#160d0b',
    headerText: '#1b1210',
    headerSub: '#6d4d3d',
    topBar: 'rgba(255, 247, 230, 0.72)',
    footerBg: '#160d0b',
    footerText: '#fff7e6',
    footerSub: '#d6b8a0',
    evidenceBg: '#fffdf2',
    evidenceText: '#1b1210',
    stamp: '#c81d25',
    admitBg: '#ffe08a',
    admitText: '#3a2600',
    reworkBg: '#9be5c0',
    reworkText: '#062b17',
    relapseBg: '#e2cdf7',
    relapseText: '#2c1250',
    statBg: '#fff7e6',
    statText: '#1b1210',
    statSub: '#7a5a48',
  },
};

function maskText(text, censor) {
  const s = String(text ?? '');
  if (!censor) return s;
  return s.replace(SWEAR, (m) => '█'.repeat(Math.min(4, m.length)));
}

function rr(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
}

function shadowBox(ctx, x, y, w, h, r, { fill, stroke = INK, lw = 5, shadow = 8, shadowColor = INK }) {
  if (shadow > 0) {
    rr(ctx, x + shadow, y + shadow, w, h, r);
    ctx.fillStyle = shadowColor;
    ctx.fill();
  }
  rr(ctx, x, y, w, h, r);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
}

function drawHalftone(ctx, x, y, w, h, color, gap = 18, radius = 3.4) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = color;
  let row = 0;
  for (let py = y + gap / 2; py < y + h + gap; py += gap * 0.86) {
    const offset = row % 2 ? gap / 2 : 0;
    for (let px = x + gap / 2 + offset; px < x + w + gap; px += gap) {
      ctx.beginPath();
      ctx.arc(px, py, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    row++;
  }
  ctx.restore();
}

function drawBurstLines(ctx, cx, cy, r0, r1, count, color, lw = 5) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = lw;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.12;
    const rr0 = r0 + (i % 3) * 8;
    const rr1 = r1 + (i % 4) * 10;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * rr0, cy + Math.sin(a) * rr0);
    ctx.lineTo(cx + Math.cos(a) * rr1, cy + Math.sin(a) * rr1);
    ctx.stroke();
  }
  ctx.restore();
}

function drawLightningBolt(ctx, cx, top, bottom, width, fill, stroke, lw = 5) {
  const mid = (top + bottom) / 2;
  const pts = [
    [cx + width * 0.15, top],
    [cx - width * 0.55, mid - (bottom - top) * 0.08],
    [cx - width * 0.02, mid - (bottom - top) * 0.04],
    [cx - width * 0.35, bottom],
    [cx + width * 0.6, mid + (bottom - top) * 0.08],
    [cx + width * 0.06, mid + (bottom - top) * 0.02],
    [cx + width * 0.45, top],
  ];
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'miter';
  ctx.stroke();
  ctx.restore();
}

function starburstPath(ctx, cx, cy, outerR, innerR, spikes, rotation = 0) {
  ctx.beginPath();
  const step = Math.PI / spikes;
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const a = rotation + i * step - Math.PI / 2;
    const px = cx + Math.cos(a) * r;
    const py = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function fitText(ctx, text, maxW, weight, sizes, family) {
  for (const px of sizes) {
    ctx.font = `${weight} ${px}px ${family}`;
    if (ctx.measureText(text).width <= maxW) return px;
  }
  return sizes[sizes.length - 1];
}

// Wrap text into at most maxLines, shrinking the font until it fits; otherwise ellipsize.
function wrapFit(ctx, text, maxW, weight, sizes, maxLines, family, lineFactor = 1.34) {
  let px = sizes[sizes.length - 1];
  let lines = [];
  for (const size of sizes) {
    px = size;
    ctx.font = `${weight} ${size}px ${family}`;
    const wrapped = wrapLines(ctx, text, maxW);
    lines = wrapped;
    if (wrapped.length <= maxLines) break;
  }
  ctx.font = `${weight} ${px}px ${family}`;
  if (lines.length > maxLines) {
    const clipped = lines.slice(0, maxLines);
    let last = clipped[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxW) last = last.slice(0, -1);
    clipped[maxLines - 1] = `${last.trimEnd()}…`;
    lines = clipped;
  }
  return { lines: lines.length ? lines : ['—'], px, lh: Math.round(px * lineFactor) };
}

function wrapLines(ctx, text, maxW) {
  const out = [];
  const NO_LINE_START = /^[，。！？；：、）】」』》…,.!?;:%)]$/;
  const paragraphs = String(text || '').split(/\r?\n/);
  for (const para of paragraphs) {
    if (!para) { out.push(''); continue; }
    let cur = '';
    for (const part of para.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        if (cur) {
          if (ctx.measureText(cur + ' ').width <= maxW) cur += ' ';
          else { out.push(cur.trimEnd()); cur = ''; }
        }
        continue;
      }
      if (ctx.measureText(cur + part).width <= maxW) {
        cur += part;
      } else if (ctx.measureText(part).width <= maxW && !/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(part)) {
        if (cur.trimEnd()) out.push(cur.trimEnd());
        cur = part;
      } else {
        for (const ch of part) {
          if (cur && ctx.measureText(cur + ch).width > maxW) {
            if (NO_LINE_START.test(ch)) {
              // let closing punctuation hang instead of starting an orphan line
              cur += ch;
              out.push(cur.trimEnd());
              cur = '';
              continue;
            }
            out.push(cur.trimEnd());
            cur = ch;
          } else {
            cur += ch;
          }
        }
      }
    }
    if (cur.trimEnd()) out.push(cur.trimEnd());
  }
  return out;
}

function drawSpeechBubble(ctx, { x, y, w, lines, px, lh, side, pal, family, tailH = 26 }) {
  const padX = 24;
  const padY = 22;
  const h = padY * 2 + lines.length * lh;
  shadowBox(ctx, x, y, w, h, 22, { fill: pal.bubbleBg, stroke: pal.bubbleBorder, lw: 5, shadow: 7 });
  // tail pointing toward the character at the bottom
  const tailX = side === 'left' ? x + 62 : x + w - 62;
  ctx.beginPath();
  ctx.moveTo(tailX - 20, y + h - 4);
  ctx.lineTo(tailX + 16, y + h - 4);
  ctx.lineTo(tailX + (side === 'left' ? -8 : 8), y + h + tailH);
  ctx.closePath();
  ctx.fillStyle = pal.bubbleBg;
  ctx.fill();
  ctx.strokeStyle = pal.bubbleBorder;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(tailX - 20, y + h - 3);
  ctx.lineTo(tailX + (side === 'left' ? -8 : 8), y + h + tailH);
  ctx.lineTo(tailX + 16, y + h - 3);
  ctx.stroke();
  // cover the seam on the bubble border
  ctx.beginPath();
  ctx.moveTo(tailX - 15, y + h - 4);
  ctx.lineTo(tailX + 11, y + h - 4);
  ctx.strokeStyle = pal.bubbleBg;
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.fillStyle = pal.bubbleText;
  ctx.font = `700 ${px}px ${family}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  lines.forEach((line, i) => ctx.fillText(line, x + padX, y + padY + px * 0.92 + i * lh));
  return h;
}

function drawFlameGlyph(ctx, x, y, scale, fill, stroke, lw = 4) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  const outer = new Path2D('M24 4.5c1.6 7.4 10.8 11.6 10.8 23.4 0 8-5.3 14.1-10.8 14.1S13.2 36.6 13.2 29.6c0-5.2 2.4-8.6 5.3-11.1.2 3.6 1.7 6.1 4.4 7.2-1.3-6.5-.5-13.6 1.1-21.2z');
  const inner = new Path2D('M24 42c-3.3 0-5.6-2.6-5.6-5.9 0-3.4 2.4-5.4 4.4-7.9 1 2.9 3.8 4.5 5.4 6.9 1.6 2.6.4 6.9-4.2 6.9z');
  ctx.fillStyle = fill;
  ctx.fill(outer);
  ctx.fillStyle = stroke === INK ? '#ffd21f' : stroke;
  ctx.fill(inner);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lw;
  ctx.lineJoin = 'round';
  ctx.stroke(outer);
  ctx.restore();
}

function drawRobot(ctx, x, y, scale, mode, pal) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const line = pal.robotLine;
  const lw = 6;

  // antenna
  ctx.strokeStyle = line;
  ctx.lineWidth = lw;
  ctx.beginPath();
  ctx.moveTo(92, 34);
  ctx.lineTo(92, 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(92, 10, 10, 0, Math.PI * 2);
  ctx.fillStyle = pal.accent;
  ctx.fill();
  ctx.stroke();

  // ears
  for (const ex of [0, 164]) {
    rr(ctx, ex, 74, 20, 42, 8);
    ctx.fillStyle = pal.robotDark;
    ctx.fill();
    ctx.strokeStyle = line;
    ctx.lineWidth = lw;
    ctx.stroke();
  }

  // head
  rr(ctx, 18, 34, 164, 122, 30);
  ctx.fillStyle = pal.robotBody;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = lw;
  ctx.stroke();
  // top highlight
  rr(ctx, 34, 44, 132, 18, 9);
  ctx.fillStyle = pal.robotLight;
  ctx.fill();

  // face screen
  rr(ctx, 38, 64, 124, 68, 20);
  ctx.fillStyle = pal.robotScreen;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 5;
  ctx.stroke();

  const glow = pal.robotGlow;
  const cxL = 76, cxR = 134, eyeY = 98;
  if (mode === 'dizzy') {
    // spiral eyes
    ctx.strokeStyle = glow;
    ctx.lineWidth = 5;
    for (const cx of [cxL, cxR]) {
      ctx.beginPath();
      for (let t = 0; t <= Math.PI * 4.2; t += 0.2) {
        const r = 2 + t * 2.05;
        const px = cx + Math.cos(t) * r;
        const py = eyeY + Math.sin(t) * r;
        if (t === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }
    // wavy mouth
    ctx.beginPath();
    ctx.moveTo(70, 120);
    ctx.bezierCurveTo(84, 110, 96, 130, 110, 119);
    ctx.bezierCurveTo(122, 110, 134, 126, 148, 116);
    ctx.stroke();
    // little stars
    ctx.fillStyle = pal.accent;
    for (const [sx, sy, sr] of [[44, 58, 9], [156, 60, 8]]) {
      starburstPath(ctx, sx, sy, sr, sr * 0.42, 5);
      ctx.fill();
      ctx.strokeStyle = line;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  } else if (mode === 'stubborn') {
    // slanted angry brows + half-lidded eyes + flat mouth
    ctx.strokeStyle = glow;
    ctx.lineWidth = 6;
    for (const [cx, dir] of [[cxL, 1], [cxR, -1]]) {
      ctx.beginPath();
      ctx.moveTo(cx - 18 * dir, eyeY + 6);
      ctx.lineTo(cx + 14 * dir, eyeY - 10);
      ctx.stroke();
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(cx, eyeY + 6, 8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.beginPath();
    ctx.moveTo(90, 124);
    ctx.lineTo(122, 124);
    ctx.stroke();
    // steam puffs
    ctx.fillStyle = pal.bubbleBg;
    ctx.strokeStyle = line;
    ctx.lineWidth = 4;
    for (const [sx, sy, sr] of [[186, 44, 10], [200, 62, 7]]) {
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  } else {
    // smug: half-circle happy eyes, smirk and sweat drops
    ctx.strokeStyle = glow;
    ctx.lineWidth = 6;
    for (const cx of [cxL, cxR]) {
      ctx.beginPath();
      ctx.arc(cx, eyeY + 4, 15, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(86, 118);
    ctx.quadraticCurveTo(104, 130, 126, 114);
    ctx.stroke();
    // sweat drop
    ctx.fillStyle = pal.robotGlow;
    ctx.strokeStyle = line;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(170, 50);
    ctx.quadraticCurveTo(182, 68, 170, 74);
    ctx.quadraticCurveTo(158, 68, 170, 50);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // chest plate
  rr(ctx, 44, 158, 112, 36, 12);
  ctx.fillStyle = pal.robotDark;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = lw;
  ctx.stroke();
  ctx.fillStyle = pal.robotLabel || pal.robotLight;
  ctx.font = `900 22px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AI', 100, 177);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

function drawFlameMascot(ctx, x, y, scale, pal) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const line = pal.flameLine;

  // outer flame body
  ctx.beginPath();
  ctx.moveTo(96, 10);
  ctx.bezierCurveTo(112, 44, 150, 58, 148, 104);
  ctx.bezierCurveTo(160, 96, 168, 84, 168, 74);
  ctx.bezierCurveTo(186, 104, 182, 152, 152, 178);
  ctx.bezierCurveTo(132, 196, 62, 196, 40, 174);
  ctx.bezierCurveTo(14, 148, 18, 104, 44, 76);
  ctx.bezierCurveTo(44, 96, 56, 108, 70, 112);
  ctx.bezierCurveTo(60, 76, 76, 40, 96, 10);
  ctx.closePath();
  ctx.fillStyle = pal.flame;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 6;
  ctx.stroke();

  // inner flame
  ctx.beginPath();
  ctx.moveTo(98, 74);
  ctx.bezierCurveTo(112, 96, 136, 108, 130, 140);
  ctx.bezierCurveTo(124, 162, 78, 164, 66, 140);
  ctx.bezierCurveTo(58, 122, 78, 110, 84, 96);
  ctx.bezierCurveTo(90, 108, 96, 110, 102, 104);
  ctx.bezierCurveTo(94, 94, 94, 84, 98, 74);
  ctx.closePath();
  ctx.fillStyle = pal.flameHot;
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 4;
  ctx.stroke();

  // angry brows
  ctx.strokeStyle = line;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(62, 108);
  ctx.lineTo(94, 122);
  ctx.moveTo(134, 108);
  ctx.lineTo(102, 122);
  ctx.stroke();

  // eyes
  ctx.fillStyle = '#ffffff';
  ctx.strokeStyle = line;
  ctx.lineWidth = 4;
  for (const [cx, cy] of [[80, 132], [116, 132]]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, 13, 11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  ctx.fillStyle = '#101018';
  ctx.beginPath();
  ctx.arc(82, 134, 5.5, 0, Math.PI * 2);
  ctx.arc(114, 134, 5.5, 0, Math.PI * 2);
  ctx.fill();

  // shouting mouth
  ctx.beginPath();
  ctx.moveTo(74, 152);
  ctx.quadraticCurveTo(98, 168, 122, 152);
  ctx.quadraticCurveTo(118, 180, 98, 180);
  ctx.quadraticCurveTo(78, 180, 74, 152);
  ctx.closePath();
  ctx.fillStyle = '#2a0808';
  ctx.fill();
  ctx.strokeStyle = line;
  ctx.lineWidth = 4;
  ctx.stroke();
  // teeth
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.moveTo(82, 156);
  ctx.lineTo(114, 156);
  ctx.lineTo(108, 164);
  ctx.lineTo(88, 164);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function drawCheckBadge(ctx, cx, cy, r, fill, ink) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = Math.max(5, r * 0.22);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.42, cy + r * 0.02);
  ctx.lineTo(cx - r * 0.1, cy + r * 0.34);
  ctx.lineTo(cx + r * 0.46, cy - r * 0.32);
  ctx.stroke();
}

function drawWarningBadge(ctx, cx, cy, r, fill, ink) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = ink;
  ctx.font = `900 ${Math.round(r * 1.2)}px ${DISPLAY_FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('!', cx, cy + 2);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function headlineKeyFor(card) {
  const am = card.aftermath || {};
  if (am.recovered) return 'Rework';
  if (am.admitted) return 'Admit';
  if (card.momentType === 'fake_done') return 'FakeDone';
  if (card.momentType === 'stubborn') return 'Stubborn';
  return 'Facepalm';
}

function typeKeyFor(card) {
  if (card.momentType === 'fake_done') return 'FakeDone';
  if (card.momentType === 'stubborn') return 'Stubborn';
  return 'Facepalm';
}

export function renderRageMomentCanvas(card, themeName, { censor, t, pick, num }) {
  const pal = PALETTES[themeName] || PALETTES.dark;
  const W = 1040;
  const M = 54;
  const CW = W - M * 2;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const bodyFamily = pal.mono ? MONO_FONT : BODY_FONT;
  const displayFamily = pal.mono ? MONO_FONT : DISPLAY_FONT;

  // ---- localized, redacted content (all from real records) ----
  const locField = (field, fallback) => {
    if (!card.localized || typeof card.localized !== 'object') return fallback;
    const map = {};
    for (const [code, entry] of Object.entries(card.localized)) {
      if (entry && typeof entry === 'object' && typeof entry[field] === 'string') map[code] = entry[field];
    }
    const picked = Object.keys(map).length ? pick(map) : '';
    return picked || fallback;
  };
  const quote = maskText(locField('agentQuote', card.agentQuote ?? t('shareNoQuote')), censor);
  const roast = maskText(locField('roast', card.roast ?? ''), censor);
  const evidence = maskText(locField('evidence', card.evidence ?? ''), censor);
  const admitQuote = maskText(locField('admitQuote', card.aftermath?.quote ?? ''), censor);
  const am = card.aftermath || {};
  const afterHead = card.headline ? pick(card.headline) : t(`shareHeadline${headlineKeyFor(card)}`);
  const headline = afterHead || t('shareHeadlineDefault');
  const typeLabel = t(`shareType${typeKeyFor(card)}`);
  const burstText = t(`shareBurst${typeKeyFor(card)}`);
  const agentName = card.agentName || 'AI';
  const tag = card.tag || '#0001';
  const drama = Number.isFinite(Number(card.drama)) ? Number(card.drama) : Math.min(100, (Number(card.severity) || 1) * 18 + 25);
  const severity = Math.max(1, Math.min(5, Number(card.severity) || 1));
  const wasted = card.wastedLabel ? pick(card.wastedLabel) : t('shareWastedMinutes', { n: num(card.wastedMinutes || 1) });
  const redactionTotal = card.redaction?.total ?? card.redactedCount ?? 0;

  // ---- measure sections ----
  // Masthead
  const mastY = M;
  const mastH = 76;

  // Headline row: starburst + caption
  const titleY = mastY + mastH + 26;
  const headlineFit = wrapFit(ctx, headline, CW - 232 - 56, 900, [42, 38, 34, 30], 2, displayFamily, 1.28);
  const captionH = Math.max(132, headlineFit.lines.length * headlineFit.lh + 58);
  const titleRowH = Math.max(captionH, 178);

  // Battle panels
  const battleY = titleY + titleRowH + 40;
  const gap = 76;
  const panelW = Math.floor((CW - gap) / 2);
  const leftX = M;
  const rightX = M + panelW + gap;
  const bubblePad = 22;
  const bubbleW = panelW - 36;
  const quoteFit = wrapFit(ctx, quote, bubbleW - 48, 700, [26, 24, 22, 20], 5, bodyFamily, 1.34);
  const roastFit = wrapFit(ctx, roast, bubbleW - 48, 800, [29, 27, 25, 23, 21, 19], 6, bodyFamily, 1.3);
  const quoteBubbleH = bubblePad * 2 + quoteFit.lines.length * quoteFit.lh;
  const roastBubbleH = bubblePad * 2 + roastFit.lines.length * roastFit.lh;
  const panelTopPad = 64;
  const charZoneH = 174;
  const panelH = Math.max(panelTopPad + quoteBubbleH + 28 + charZoneH, panelTopPad + roastBubbleH + 28 + charZoneH, 360);
  const battleH = panelH;

  // Evidence strip
  let evFit = null;
  let evH = 0;
  if (evidence) {
    evFit = wrapFit(ctx, evidence, CW - 48 - 190, 700, [22, 20, 18], 2, pal.mono ? MONO_FONT : BODY_FONT, 1.36);
    evH = 24 + 30 + evFit.lines.length * evFit.lh + 18;
  }

  // Aftermath strip
  const hasAm = Boolean(am.admitted || am.recovered || am.relapse);
  let amQuoteFit = null;
  let amLines = [];
  let amH = 0;
  if (hasAm) {
    if (am.admitted) {
      amLines.push(t('shareAftermathAdmit'));
      if (admitQuote) amQuoteFit = wrapFit(ctx, `“${admitQuote}”`, CW - 48 - 108, 600, [21, 19, 17], 2, bodyFamily, 1.34);
    }
    if (am.recovered) {
    const turns = Math.max(1, Number(am.turnsToPass) || 1);
    amLines.push(t(turns === 1 ? 'shareAftermathReworkOne' : 'shareAftermathRework', { n: num(turns) }));
  }
    else if (am.relapse) amLines.push(t('shareAftermathRelapse'));
    amH = 22 + amLines.length * 32 + (amQuoteFit ? amQuoteFit.lines.length * amQuoteFit.lh + 6 : 0) + 20;
  }

  // Stats bar
  const statH = 92;
  const afterBattleGap = 22;

  // Footer
  const footerH = 92;

  // ---- total height ----
  let y = battleY + battleH;
  const evidenceY = evH ? y + afterBattleGap : 0;
  if (evH) y = evidenceY + evH;
  const aftermathY = amH ? y + afterBattleGap : 0;
  if (amH) y = aftermathY + amH;
  const statsY = y + afterBattleGap;
  y = statsY + statH;
  const footerY = y + 26;
  const H = footerY + footerH + M;

  c.width = W * 2;
  c.height = H * 2;
  ctx.scale(2, 2);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';

  // ---- background: split blue/red with halftone + speed lines ----
  const bgL = ctx.createLinearGradient(0, 0, W * 0.5, H);
  bgL.addColorStop(0, pal.bgLeft[0]);
  bgL.addColorStop(1, pal.bgLeft[1]);
  ctx.fillStyle = bgL;
  ctx.fillRect(0, 0, W, H);
  const bgR = ctx.createLinearGradient(W * 0.5, 0, W, H);
  bgR.addColorStop(0, pal.bgRight[0]);
  bgR.addColorStop(1, pal.bgRight[1]);
  ctx.fillStyle = bgR;
  ctx.fillRect(W * 0.5, 0, W * 0.5, H);
  // jagged diagonal seam between halves
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(W * 0.5 - 26, 0);
  ctx.lineTo(W * 0.5 + 90, 0);
  ctx.lineTo(W * 0.5 - 40, H);
  ctx.lineTo(W * 0.5 - 120, H);
  ctx.closePath();
  ctx.fillStyle = pal.lightning;
  ctx.globalAlpha = 0.16;
  ctx.fill();
  ctx.restore();
  drawHalftone(ctx, 0, 0, W / 2, H, pal.dotsLeft, 20, 3.6);
  drawHalftone(ctx, W / 2, 0, W / 2, H, pal.dotsRight, 20, 3.6);
  // subtle speed lines from center
  drawBurstLines(ctx, W / 2, battleY + battleH / 2, 420, 760, 34, 'rgba(255,255,255,0.10)', 7);
  if (pal.mono) {
    // CRT scanlines for the terminal theme
    ctx.save();
    ctx.globalAlpha = 0.16;
    ctx.fillStyle = '#000000';
    for (let sy = 0; sy < H; sy += 6) ctx.fillRect(0, sy, W, 2);
    ctx.restore();
  }

  // outer comic frame
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 14;
  ctx.strokeRect(7, 7, W - 14, H - 14);
  ctx.strokeStyle = pal.paper;
  ctx.lineWidth = 2.5;
  ctx.strokeRect(17, 17, W - 34, H - 34);

  // ---- masthead ----
  ctx.fillStyle = pal.topBar;
  rr(ctx, M - 6, mastY - 12, CW + 12, mastH, 16);
  ctx.fill();
  const brandColor = pal.brand || '#ffffff';
  ctx.fillStyle = brandColor;
  if (!pal.mono) {
    drawFlameGlyph(ctx, M + 4, mastY - 4, 1.02, pal.flame, pal.ink, 3.5);
  } else {
    ctx.fillStyle = pal.accent;
    ctx.font = `900 30px ${MONO_FONT}`;
    ctx.fillText('>_', M + 4, mastY + 40);
    ctx.fillStyle = brandColor;
  }
  ctx.fillStyle = brandColor;
  ctx.font = `900 36px ${displayFamily}`;
  ctx.fillText('FuckPilot', M + 66, mastY + 42);
  const brandW = ctx.measureText('FuckPilot').width;
  ctx.fillStyle = pal.accent;
  ctx.fillRect(M + 66 + brandW + 16, mastY + 12, 4, 36);
  ctx.fillStyle = pal.headerText;
  ctx.font = `800 18px ${displayFamily}`;
  ctx.fillText(t('shareMastheadKicker'), M + 66 + brandW + 32, mastY + 28);
  ctx.fillStyle = pal.headerSub;
  ctx.font = `600 13px ${bodyFamily}`;
  ctx.fillText(t('shareMastheadSub'), M + 66 + brandW + 32, mastY + 48);

  // tag pill (right)
  ctx.save();
  const tagText = tag;
  ctx.font = `900 26px ${displayFamily}`;
  const tagW = Math.max(108, ctx.measureText(tagText).width + 36);
  ctx.translate(W - M - tagW, mastY - 4);
  ctx.rotate(-0.05);
  shadowBox(ctx, 0, 0, tagW, 50, 10, { fill: pal.accent, stroke: pal.ink, lw: 4, shadow: 5 });
  ctx.fillStyle = pal.accentText;
  ctx.font = `900 26px ${displayFamily}`;
  ctx.textAlign = 'center';
  ctx.fillText(tagText, tagW / 2, 34);
  ctx.textAlign = 'left';
  ctx.restore();
  // real-record mini stamp (ink pill, readable on every theme)
  ctx.font = `800 14px ${displayFamily}`;
  const realBadge = t('shareCanvasRealBadge');
  const realW = ctx.measureText(realBadge).width + 22;
  rr(ctx, W - M - realW, mastY + 50, realW, 24, 12);
  ctx.fillStyle = pal.ink;
  ctx.fill();
  ctx.fillStyle = pal.accent;
  ctx.textAlign = 'center';
  ctx.fillText(realBadge, W - M - realW / 2, mastY + 67);
  ctx.textAlign = 'left';

  // ---- headline row ----
  // starburst impact badge
  const burstCx = M + 92;
  const burstCy = titleY + titleRowH / 2;
  ctx.save();
  ctx.translate(burstCx, burstCy);
  ctx.rotate(-0.12);
  starburstPath(ctx, 6, 6, 84, 60, 14, 0.2);
  ctx.fillStyle = pal.ink;
  ctx.fill();
  starburstPath(ctx, 0, 0, 84, 60, 14, 0.2);
  ctx.fillStyle = pal.accent;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 5;
  ctx.stroke();
  ctx.fillStyle = pal.accentText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const rawBurst = String(burstText || '');
  let burstRows = rawBurst.split('\n').map((s) => s.trim()).filter(Boolean);
  if (burstRows.length === 1) {
    const words = burstRows[0].split(/\s+/).filter(Boolean);
    ctx.font = `900 26px ${displayFamily}`;
    if (words.length > 1 && ctx.measureText(burstRows[0]).width > 108) {
      const mid = Math.ceil(words.length / 2);
      burstRows = [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
    }
  }
  const burstMaxW = 106;
  let burstFont = 26;
  for (const size of [27, 24, 22, 20, 18, 16]) {
    burstFont = size;
    ctx.font = `900 ${size}px ${displayFamily}`;
    if (burstRows.every((row) => ctx.measureText(row).width <= burstMaxW)) break;
  }
  ctx.font = `900 ${burstFont}px ${displayFamily}`;
  const burstLh = Math.round(burstFont * 1.02);
  const burstStart = -((burstRows.length - 1) * burstLh) / 2;
  burstRows.forEach((row, i) => ctx.fillText(row, 0, burstStart + i * burstLh + 2, burstMaxW + 6));
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.restore();

  // headline caption box
  const capX = M + 200;
  const capW = W - M - capX;
  const capY = titleY + (titleRowH - captionH) / 2;
  ctx.save();
  ctx.translate(capX + capW / 2, capY + captionH / 2);
  ctx.rotate(-0.008);
  ctx.translate(-(capX + capW / 2), -(capY + captionH / 2));
  shadowBox(ctx, capX, capY, capW, captionH, 16, { fill: pal.paper, stroke: pal.ink, lw: 5, shadow: 9 });
  // accent strip on left of caption
  ctx.fillStyle = pal.accent;
  rr(ctx, capX, capY, 14, captionH, 6);
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 5;
  rr(ctx, capX, capY, 14, captionH, 6);
  ctx.stroke();
  ctx.fillStyle = pal.text;
  ctx.font = `900 ${headlineFit.px}px ${displayFamily}`;
  const headStartY = capY + (captionH - headlineFit.lines.length * headlineFit.lh) / 2 + headlineFit.px * 0.95;
  headlineFit.lines.forEach((line, i) => ctx.fillText(line, capX + 34, headStartY + i * headlineFit.lh));
  ctx.restore();

  // ---- battle zone ----
  // lightning between panels
  drawLightningBolt(ctx, W / 2, battleY + 4, battleY + battleH - 4, 38, pal.lightning, pal.ink, 5);

  // left (AI) panel
  ctx.save();
  shadowBox(ctx, leftX, battleY, panelW, panelH, 20, { fill: pal.panelLeft, stroke: pal.panelBorder, lw: 6, shadow: 9 });
  rr(ctx, leftX, battleY, panelW, panelH, 20);
  ctx.save();
  ctx.clip();
  drawHalftone(ctx, leftX, battleY, panelW, panelH, pal.panelDots, 16, 3);
  // diagonal corner wedge
  ctx.beginPath();
  ctx.moveTo(leftX + panelW - 150, battleY);
  ctx.lineTo(leftX + panelW, battleY);
  ctx.lineTo(leftX + panelW, battleY + 150);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fill();
  ctx.restore();

  // AI tab
  const tabText = `AI · ${agentName}`;
  ctx.font = `900 20px ${displayFamily}`;
  const tabW = Math.min(panelW - 44, ctx.measureText(tabText).width + 34);
  ctx.save();
  ctx.translate(leftX + 18, battleY + 16);
  ctx.rotate(-0.015);
  shadowBox(ctx, 0, 0, tabW, 38, 9, { fill: pal.tabLeft, stroke: pal.ink, lw: 4, shadow: 4 });
  ctx.fillStyle = pal.tabLeftText;
  ctx.font = `900 20px ${displayFamily}`;
  ctx.fillText(tabText, 17, 27, panelW - 70);
  ctx.restore();

  // AI speech bubble
  const lbx = leftX + 18;
  const lby = battleY + panelTopPad;
  drawSpeechBubble(ctx, { x: lbx, y: lby, w: bubbleW, lines: quoteFit.lines, px: quoteFit.px, lh: quoteFit.lh, side: 'left', pal, family: bodyFamily });

  // robot character at bottom-left of the left panel
  const robotMode = card.momentType === 'stubborn' ? 'stubborn' : card.momentType === 'facepalm' ? 'dizzy' : 'smug';
  const freeLeft = panelH - (panelTopPad + quoteBubbleH + 34);
  const robotScale = Math.max(0.76, Math.min(1.16, freeLeft / 196));
  const robotY = battleY + panelH - 194 * robotScale - 10;
  drawRobot(ctx, leftX + 22, robotY, robotScale, robotMode, pal);
  ctx.restore();

  // right (FuckPilot) panel
  ctx.save();
  shadowBox(ctx, rightX, battleY, panelW, panelH, 20, { fill: pal.panelRight, stroke: pal.panelBorder, lw: 6, shadow: 9 });
  rr(ctx, rightX, battleY, panelW, panelH, 20);
  ctx.save();
  ctx.clip();
  drawHalftone(ctx, rightX, battleY, panelW, panelH, pal.panelDots, 16, 3);
  ctx.beginPath();
  ctx.moveTo(rightX, battleY + panelH - 150);
  ctx.lineTo(rightX, battleY + panelH);
  ctx.lineTo(rightX + 150, battleY + panelH);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fill();
  ctx.restore();

  const fpTabW = 168;
  ctx.save();
  ctx.translate(rightX + panelW - fpTabW - 18, battleY + 16);
  ctx.rotate(0.015);
  shadowBox(ctx, 0, 0, fpTabW, 38, 9, { fill: pal.tabRight, stroke: pal.ink, lw: 4, shadow: 4 });
  ctx.fillStyle = pal.tabRightText;
  ctx.font = `900 20px ${displayFamily}`;
  ctx.fillText('FuckPilot', 18, 27);
  ctx.restore();

  // roast bubble
  const rbx = rightX + 18;
  const rby = battleY + panelTopPad;
  drawSpeechBubble(ctx, { x: rbx, y: rby, w: bubbleW, lines: roastFit.lines, px: roastFit.px, lh: roastFit.lh, side: 'right', pal, family: bodyFamily });

  // flame mascot bottom-right
  const freeRight = panelH - (panelTopPad + roastBubbleH + 34);
  const mascotScale = Math.max(0.78, Math.min(1.2, freeRight / 200));
  const mascotW = 200 * mascotScale;
  const mascotX = rightX + panelW - mascotW - 10;
  const mascotY = battleY + panelH - 198 * mascotScale - 8;
  drawFlameMascot(ctx, mascotX, mascotY, mascotScale, pal);
  ctx.restore();

  // VS sticker
  const vsX = W / 2;
  const vsY = battleY + Math.round(battleH * 0.42);
  ctx.save();
  ctx.translate(vsX, vsY);
  ctx.rotate(-0.12);
  ctx.beginPath();
  ctx.arc(6, 6, 46, 0, Math.PI * 2);
  ctx.fillStyle = pal.ink;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(0, 0, 46, 0, Math.PI * 2);
  ctx.fillStyle = pal.accent;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.font = `900 44px ${displayFamily}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 7;
  ctx.strokeStyle = pal.ink;
  ctx.strokeText('VS', 0, 3);
  ctx.fillStyle = pal.paper;
  ctx.fillText('VS', 0, 3);
  ctx.restore();

  // small type label ribbon under battle
  ctx.fillStyle = 'rgba(0,0,0,0.001)';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';

  // ---- evidence strip ----
  if (evFit) {
    const stampW = 132;
    shadowBox(ctx, M, evidenceY, CW, evH, 14, { fill: pal.evidenceBg, stroke: pal.ink, lw: 5, shadow: 7 });
    // label pill
    ctx.font = `900 17px ${displayFamily}`;
    const evLabel = t('shareEvidenceLabel');
    const evLabelW = Math.min(CW - 60, ctx.measureText(evLabel).width + 30);
    rr(ctx, M + 20, evidenceY + 18, evLabelW, 30, 7);
    ctx.fillStyle = pal.ink;
    ctx.fill();
    ctx.fillStyle = pal.accent;
    ctx.fillText(evLabel, M + 35, evidenceY + 39);

    // stamp
    ctx.save();
    ctx.translate(M + CW - stampW / 2 - 26, evidenceY + 44);
    ctx.rotate(-0.1);
    ctx.strokeStyle = pal.stamp;
    ctx.lineWidth = 4;
    rr(ctx, -stampW / 2, -24, stampW, 48, 8);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    rr(ctx, -stampW / 2 + 5, -19, stampW - 10, 38, 5);
    ctx.stroke();
    ctx.fillStyle = pal.stamp;
    ctx.font = `900 22px ${displayFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t('shareStampCaught'), 0, 1);
    ctx.restore();
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = pal.evidenceText;
    ctx.font = `700 ${evFit.px}px ${pal.mono ? MONO_FONT : BODY_FONT}`;
    evFit.lines.forEach((line, i) => ctx.fillText(line, M + 24, evidenceY + 74 + evFit.px * 0.9 + i * evFit.lh));
  }

  // ---- aftermath strip ----
  if (amH) {
    const bg = am.recovered ? pal.reworkBg : am.admitted ? pal.admitBg : pal.relapseBg;
    const fg = am.recovered ? pal.reworkText : am.admitted ? pal.admitText : pal.relapseText;
    shadowBox(ctx, M, aftermathY, CW, amH, 14, { fill: bg, stroke: pal.ink, lw: 5, shadow: 7 });
    if (am.recovered) drawCheckBadge(ctx, M + 48, aftermathY + amH / 2, 26, pal.paper, pal.ink);
    else drawWarningBadge(ctx, M + 48, aftermathY + amH / 2, 26, pal.paper, pal.ink);
    let ty = aftermathY + 44;
    ctx.fillStyle = fg;
    ctx.font = `900 23px ${displayFamily}`;
    for (const line of amLines) {
      ctx.fillText(line, M + 92, ty, CW - 118);
      ty += 32;
    }
    if (amQuoteFit) {
      ctx.font = `600 ${amQuoteFit.px}px ${bodyFamily}`;
      amQuoteFit.lines.forEach((line, i) => ctx.fillText(line, M + 92, ty + amQuoteFit.px * 0.55 + i * amQuoteFit.lh));
    }
  }

  // ---- stats bar ----
  const statGap = 18;
  const statW = (CW - statGap * 2) / 3;
  const stats = [
    [t('shareStatWasted'), wasted, null],
    [t('shareStatSeverity'), `${severity}/5`, null],
    [t('shareStatDrama'), `${num(drama)}/100`, pal.stamp],
  ];
  stats.forEach(([label, value, valueColor], i) => {
    const sx = M + i * (statW + statGap);
    shadowBox(ctx, sx, statsY, statW, statH, 12, { fill: pal.statBg, stroke: pal.ink, lw: 4, shadow: 5 });
    ctx.fillStyle = pal.statSub;
    ctx.font = `700 15px ${bodyFamily}`;
    ctx.fillText(label, sx + 18, statsY + 28);
    const vpx = fitText(ctx, value, statW - 36, 900, [30, 26, 22, 19], displayFamily);
    ctx.fillStyle = valueColor || pal.statText;
    ctx.font = `900 ${vpx}px ${displayFamily}`;
    ctx.fillText(value, sx + 18, statsY + 70);
  });

  // ---- footer ----
  shadowBox(ctx, M, footerY, CW, footerH, 14, { fill: pal.footerBg, stroke: pal.ink, lw: 5, shadow: 0 });
  ctx.fillStyle = pal.footerText;
  ctx.font = `800 19px ${displayFamily}`;
  ctx.fillText(t('shareFooterSlogan'), M + 22, footerY + 34, CW - 200);
  ctx.fillStyle = pal.footerSub;
  ctx.font = `600 14px ${bodyFamily}`;
  ctx.fillText('github.com/DomingoUnizar/FuckPilot · fuckpilot.todomingo.company/rage', M + 22, footerY + 60, CW - 190);
  // privacy chip right
  const chipText = redactionTotal > 0 ? `${t('shareCanvasRedacted')} ×${redactionTotal}` : t('shareCanvasNoFabrication');
  ctx.font = `800 13px ${displayFamily}`;
  const chipW = Math.min(CW / 2 - 20, ctx.measureText(chipText).width + 26);
  rr(ctx, M + CW - chipW - 18, footerY + 26, chipW, 34, 17);
  ctx.fillStyle = redactionTotal > 0 ? pal.accent : pal.flame;
  ctx.fill();
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = redactionTotal > 0 ? pal.accentText : '#ffffff';
  ctx.textAlign = 'center';
  ctx.fillText(chipText, M + CW - chipW / 2 - 18, footerY + 48, chipW - 14);
  ctx.textAlign = 'left';

  return c;
}

// Shared drawing primitives reused by the additional Rage Moments templates.
export {
  maskText, rr, shadowBox, drawHalftone, drawBurstLines, drawLightningBolt,
  starburstPath, fitText, wrapFit, wrapLines, drawSpeechBubble, drawFlameGlyph,
  drawRobot, drawFlameMascot, drawCheckBadge, drawWarningBadge,
  headlineKeyFor, typeKeyFor,
};