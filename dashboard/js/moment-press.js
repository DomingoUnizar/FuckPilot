import { makeCanvas, wrapFitBox, DISPLAY_FONT, MONO_FONT, makeRng } from './moment-kit.js';

// Coordinates are logical pixels. Only the backing store is supersampled.
export function press(c, { W, H, variant: v, t }) {
  const { canvas, ctx: g } = makeCanvas(W, H);
  g.lineJoin = g.lineCap = 'round';
  function paint(p, fill, stroke, weight) {
    if (fill) {
      g.fillStyle = fill;
      g.fill(p);
    }
    if (stroke) {
      g.strokeStyle = stroke;
      g.lineWidth = weight;
      g.stroke(p);
    }
  }
  function path(d, fill, stroke, weight = 5) {
    paint(new Path2D(d), fill, stroke, weight);
  }
  function rect(x, y, w, h, fill, r = 0, stroke, weight = 5) {
    const p = new Path2D();
    p.roundRect(x, y, w, h, r);
    paint(p, fill, stroke, weight);
  }
  function oval(x, y, w, h, fill, stroke, weight = 5, angle = 0) {
    const p = new Path2D();
    p.ellipse(x, y, w, h, angle, 0, Math.PI * 2);
    paint(p, fill, stroke, weight);
  }
  function at(x, y, s, a, fn) {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(s, s);
    fn();
    g.restore();
  }
  function crop(x, y, w, h, fn) {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    fn();
    g.restore();
  }
  function line(str, x, y, w, size, color, font = MONO_FONT, align = 'center', weight = 900) {
    g.font = weight + ' ' + size + 'px ' + font;
    g.textBaseline = 'middle';
    g.textAlign = align;
    g.fillStyle = color;
    g.fillText(str, x, y, w);
  }
  function block(str, x, y, w, h, max, color, font = DISPLAY_FONT, align = 'center', weight = 900, leading = 1.2) {
    const sizes = [];
    for (let i = Math.min(Math.floor(h / leading), max); i > 22; i = Math.floor(i * 0.93)) sizes.push(i);
    sizes.push(Math.min(22, Math.floor(h / leading)));
    const { lines, px, lh } = wrapFitBox(g, str, w, weight, sizes, h, font, leading);
    const start = y + (h - lh * (lines.length - 1)) / 2;
    lines.forEach((s, i) =>
      line(s, x + (align === 'left' ? 0 : w / 2), start + i * lh, w, px, color, font, align, weight),
    );
  }
  function rays(x, y, r, len, n, color, thickness = 0.015) {
    const rng = makeRng(121 + v);
    for (let i = 0; i < n; i++)
      at(x, y, 1, (i * 2 * Math.PI) / n, () => {
        const b = len * thickness * (0.25 + rng());
        path('M' + r * (0.7 + rng() * 0.6) + ' 0 L' + len + ' ' + b + ' V' + -b + 'Z', color);
      });
  }
  const after = c.aftermathLines.map((item) => item.text).join(' / ');
  const evidence = c.evidence && c.evidence !== c.quote ? c.evidence : '';
  const receipt = evidence ? t('shareEvidenceLabel') + '  /  ' + evidence : '';
  const credit = 'FuckPilot  ' + c.tag + '   ·   ' + c.agentName + '   /   ' + c.redactChip;
  return {
    canvas,
    g,
    rect,
    oval,
    path,
    line,
    block,
    at,
    crop,
    rays,
    after,
    receipt,
    evidence,
    credit,
    wide: W > H,
    story: H > W * 1.5,
  };
}
