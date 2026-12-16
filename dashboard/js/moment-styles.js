// Rage Moments visual style system: template catalog, auto recommendation, ratio selection and dispatch.
import { renderRageMomentCanvas } from './moment-poster.js';
import {
  RATIO_SPECS, makeCanvas, templateVariant, extractMomentContent, drawHalftone, drawFlameGlyph, rr, clamp,
  IMPACT_FONT, MONO_FONT, BODY_FONT, wrapFit, formatRecordDate,
} from './moment-kit.js';
import { renderArcadeTemplate } from './moment-tpl-arcade.js';
import { renderNewspaperTemplate } from './moment-tpl-newspaper.js';
import { renderWantedTemplate } from './moment-tpl-wanted.js';
import { renderMangaTemplate } from './moment-tpl-manga.js';
import { renderMinimalTemplate } from './moment-tpl-minimal.js';

export const MOMENT_TEMPLATES = ['auto', 'duel', 'arcade', 'newspaper', 'wanted', 'manga', 'minimal'];
export const MOMENT_CONCRETE_TEMPLATES = ['duel', 'arcade', 'newspaper', 'wanted', 'manga', 'minimal'];
export const MOMENT_RATIOS = ['auto', '4:5', '1:1', '9:16', '16:9'];

export const MOMENT_TEMPLATE_DEFAULT_RATIO = {
  duel: '4:5',
  arcade: '16:9',
  newspaper: '4:5',
  wanted: '4:5',
  manga: '4:5',
  minimal: '9:16',
};

const TEMPLATE_SUFFIX = {
  auto: 'Auto', duel: 'Duel', arcade: 'Arcade', newspaper: 'Newspaper',
  wanted: 'Wanted', manga: 'Manga', minimal: 'Minimal',
};

const RATIO_SUFFIX = {
  auto: 'Auto', '4:5': '45', '1:1': '11', '9:16': '916', '16:9': '169',
};

export function momentTemplateKey(template) {
  return `shareTemplate${TEMPLATE_SUFFIX[template] || 'Duel'}`;
}

export function momentRatioKey(ratio) {
  return `shareRatio${RATIO_SUFFIX[ratio] || 'Auto'}`;
}

function textLen(v) {
  return typeof v === 'string' ? v.trim().length : 0;
}

// Recommendation uses only fields present on the real card (type, severity, dialogue/evidence length, aftermath).
export function recommendMomentStyle(card) {
  const c = card || {};
  const am = c.aftermath || {};
  const hasAftermath = Boolean(am.admitted || am.recovered || am.relapse);
  const type = c.momentType || (Array.isArray(c.types) && c.types[0]) || 'facepalm';
  const severity = clamp(Number(c.severity) || 1, 1, 5);
  const quoteLen = textLen(c.agentQuote);
  const evidenceLen = textLen(c.evidence);
  const roastLen = textLen(c.roast);
  const hasEvidence = evidenceLen > 0;

  if (am.admitted || am.recovered) {
    return { template: 'manga', ratio: '4:5', reasonKey: 'shareRecManga' };
  }
  if (am.relapse) {
    return { template: 'arcade', ratio: '16:9', reasonKey: 'shareRecArcade' };
  }
  if (type === 'stubborn') {
    return { template: 'newspaper', ratio: '4:5', reasonKey: 'shareRecNewspaper' };
  }
  if (severity >= 4 && hasEvidence) {
    return { template: 'wanted', ratio: '4:5', reasonKey: 'shareRecWanted' };
  }
  if (type === 'facepalm' && roastLen > 0 && roastLen <= 48 && severity <= 3) {
    return { template: 'minimal', ratio: '9:16', reasonKey: 'shareRecMinimal' };
  }
  if (type === 'fake_done') {
    return { template: 'arcade', ratio: '16:9', reasonKey: 'shareRecArcade' };
  }
  if (hasEvidence && quoteLen + evidenceLen > 150) {
    return { template: 'newspaper', ratio: '4:5', reasonKey: 'shareRecNewspaper' };
  }
  if (roastLen > 0 && roastLen <= 48) {
    return { template: 'minimal', ratio: '9:16', reasonKey: 'shareRecMinimal' };
  }
  return { template: 'arcade', ratio: '16:9', reasonKey: 'shareRecArcade' };
}

export function resolveMomentStyle(card, { template = 'duel', ratio = 'auto' } = {}) {
  const rec = recommendMomentStyle(card);
  const choice = MOMENT_TEMPLATES.includes(template) ? template : 'duel';
  const resolvedTemplate = choice === 'auto' ? rec.template : choice;
  const defaultRatio = choice === 'auto' && resolvedTemplate === rec.template
    ? rec.ratio
    : (MOMENT_TEMPLATE_DEFAULT_RATIO[resolvedTemplate] || '4:5');
  const ratioChoice = MOMENT_RATIOS.includes(ratio) ? ratio : 'auto';
  const resolvedRatio = ratioChoice === 'auto' ? defaultRatio : ratioChoice;
  return {
    template: resolvedTemplate,
    ratio: resolvedRatio,
    templateChoice: choice,
    ratioChoice,
    recommended: rec,
  };
}

const DUEL_FRAME_PALETTES = {
  dark: { leftA: '#12328a', leftB: '#091a4a', rightA: '#8c1218', rightB: '#3a070c', dotL: 'rgba(140,190,255,0.25)', dotR: 'rgba(255,150,140,0.24)', ink: '#0c0c12', accent: '#ffd21f', paper: '#fff8e6' },
  terminal: { leftA: '#04170d', leftB: '#010a05', rightA: '#1a0a10', rightB: '#080407', dotL: 'rgba(80,255,140,0.2)', dotR: 'rgba(255,120,120,0.16)', ink: '#031008', accent: '#b7ff3c', paper: '#b9ffcf' },
  poster: { leftA: '#f6e7cd', leftB: '#e9d3ae', rightA: '#d7261e', rightB: '#8f1215', dotL: 'rgba(140,60,30,0.18)', dotR: 'rgba(255,220,160,0.24)', ink: '#160d0b', accent: '#ffd21f', paper: '#fff7e6' },
};

// Legacy duel poster has a content-driven ~4:5 height; place it intact on a matching split-comic backdrop for other ratios.
function frameDuelForRatio(legacy, themeName, ratio, t, c) {
  const spec = RATIO_SPECS[ratio];
  const W = spec.w, H = spec.h;
  const pal = DUEL_FRAME_PALETTES[themeName] || DUEL_FRAME_PALETTES.dark;
  const lightLeft = themeName === 'poster';
  const { canvas, ctx } = makeCanvas(W, H);
  const gL = ctx.createLinearGradient(0, 0, W * 0.5, H);
  gL.addColorStop(0, pal.leftA); gL.addColorStop(1, pal.leftB);
  ctx.fillStyle = gL; ctx.fillRect(0, 0, W * 0.5, H);
  const gR = ctx.createLinearGradient(W * 0.5, 0, W, H);
  gR.addColorStop(0, pal.rightA); gR.addColorStop(1, pal.rightB);
  ctx.fillStyle = gR; ctx.fillRect(W * 0.5, 0, W * 0.5, H);
  drawHalftone(ctx, 0, 0, W / 2, H, pal.dotL, 20, 3.6);
  drawHalftone(ctx, W / 2, 0, W / 2, H, pal.dotR, 20, 3.6);

  // big backdrop brand marks
  ctx.save();
  ctx.fillStyle = lightLeft ? pal.ink : pal.paper;
  ctx.font = `900 ${Math.min(38, W * 0.032)}px ${IMPACT_FONT}`;
  ctx.textAlign = 'left';
  ctx.fillText('FuckPilot', 28, 46);
  ctx.textAlign = 'right';
  ctx.fillStyle = lightLeft ? '#a91c18' : pal.accent;
  ctx.fillText(t('shareMastheadKicker'), W - 28, 46);
  ctx.restore();

  const nw = legacy.width / 2;
  const nh = legacy.height / 2;

  if (ratio === '16:9') {
    const pad = 28, topPad = 58;
    const s = Math.min((W - 700) / nw, (H - topPad - pad) / nh);
    const dw = nw * s, dh = nh * s;
    const dx = (W - dw) / 2;
    const dy = topPad + (H - topPad - pad - dh) / 2;

    // Left typographic flank
    const leftFg = lightLeft ? pal.ink : pal.paper;
    const leftAccent = lightLeft ? '#a91c18' : pal.accent;
    const lx = 54;
    const lw = dx - lx - 34;
    ctx.textAlign = 'left';
    ctx.font = `900 18px ${MONO_FONT}`;
    ctx.fillStyle = leftAccent;
    ctx.fillText(`● ${t('shareMastheadKicker').toUpperCase()}`, lx, 132, lw);
    const titleSrc = t('shareTitle');
    const titleWords = titleSrc.split(/\s+/).filter(Boolean);
    let titleFit = null;
    for (const size of [116, 102, 88, 76, 64, 54, 46, 40, 34]) {
      ctx.font = `900 ${size}px ${IMPACT_FONT}`;
      if (titleWords.some((w) => ctx.measureText(w).width > lw)) continue;
      // Break localized titles on word boundaries so CJK/ES words never leave a one-character orphan.
      const lines = [];
      let cur = '';
      for (const word of titleWords) {
        const cand = cur ? `${cur} ${word}` : word;
        if (!cur || ctx.measureText(cand).width <= lw) cur = cand;
        else { lines.push(cur); cur = word; }
      }
      if (cur) lines.push(cur);
      if (lines.length <= 4) {
        titleFit = { lines, px: size, lh: Math.round(size * 1.02) };
        break;
      }
    }
    if (!titleFit) titleFit = wrapFit(ctx, titleSrc, lw, 900, [34, 30, 26], 4, IMPACT_FONT, 1.02);
    ctx.font = `900 ${titleFit.px}px ${IMPACT_FONT}`;
    ctx.fillStyle = leftFg;
    let ty = 146 + titleFit.px * 0.9;
    titleFit.lines.forEach((line, i) => ctx.fillText(line, lx, ty + i * titleFit.lh, lw));
    ty += (titleFit.lines.length - 1) * titleFit.lh;
    ctx.fillStyle = leftAccent;
    ctx.fillRect(lx, ty + 26, 110, 9);
    ctx.font = `900 26px ${MONO_FONT}`;
    ctx.fillStyle = leftFg;
    ctx.fillText(c.tag, lx, ty + 82, lw);
    ctx.font = `800 20px ${BODY_FONT}`;
    ctx.fillStyle = lightLeft ? 'rgba(12,12,18,0.8)' : 'rgba(255,248,230,0.86)';
    const subFit = wrapFit(ctx, `${c.typeLabel} · ${c.headline}`, lw, 800, [20, 18, 16, 14], 3, BODY_FONT, 1.3);
    ctx.font = `800 ${subFit.px}px ${BODY_FONT}`;
    subFit.lines.forEach((line, i) => ctx.fillText(line, lx, ty + 118 + i * subFit.lh, lw));
    ctx.font = `800 16px ${MONO_FONT}`;
    ctx.fillStyle = lightLeft ? 'rgba(12,12,18,0.62)' : 'rgba(255,248,230,0.66)';
    ctx.fillText(`${formatRecordDate(c.ts)} · FuckPilot`, lx, H - 46, lw);

    // Right stats flank
    const rx = dx + dw + 34;
    const rw = W - 54 - rx;
    ctx.textAlign = 'right';
    ctx.font = `900 16px ${BODY_FONT}`;
    ctx.fillStyle = 'rgba(255,248,230,0.78)';
    ctx.fillText(t('shareStatDrama').toUpperCase(), rx + rw, 150, rw);
    const dPx = Math.min(180, rw * 0.62);
    ctx.font = `900 ${dPx}px ${IMPACT_FONT}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText(`${c.drama}`, rx + rw, 150 + dPx * 0.86, rw);
    ctx.font = `900 24px ${MONO_FONT}`;
    ctx.fillStyle = 'rgba(255,248,230,0.9)';
    ctx.fillText(`/ 100`, rx + rw, 150 + dPx * 0.86 + 34, rw);
    const rows = [
      [t('shareStatSeverity'), `${c.severity}/5`],
      [t('shareStatWasted'), c.wasted],
    ];
    let ry = H - 162;
    rows.forEach(([k, v]) => {
      ctx.font = `800 15px ${BODY_FONT}`;
      ctx.fillStyle = 'rgba(255,248,230,0.72)';
      ctx.fillText(k.toUpperCase(), rx + rw, ry, rw);
      ctx.font = `900 34px ${IMPACT_FONT}`;
      ctx.fillStyle = pal.paper;
      ctx.fillText(v, rx + rw, ry + 40, rw);
      ry += 66;
    });
    ctx.textAlign = 'left';

    // centered legacy poster with shadow/frame
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = pal.ink;
    rr(ctx, dx - 8, dy - 8, dw + 16, dh + 16, 10);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(legacy, dx, dy, dw, dh);
    ctx.strokeStyle = pal.paper;
    ctx.lineWidth = 2.5;
    rr(ctx, dx - 8, dy - 8, dw + 16, dh + 16, 10);
    ctx.stroke();
  } else if (ratio === '9:16') {
    const pad = 30, topPad = 66;
    const s = Math.min((W - pad * 2) / nw, (H - topPad - pad) / nh);
    const dw = nw * s, dh = nh * s;
    const dx = (W - dw) / 2;
    const dy = topPad + (H - topPad - pad - dh) / 2;

    // top ink banner across the split
    const bx = 42, bw = W - 84, by = 84, bh = 132;
    ctx.fillStyle = pal.ink;
    rr(ctx, bx, by, bw, bh, 14);
    ctx.fill();
    ctx.strokeStyle = pal.paper;
    ctx.lineWidth = 2.5;
    rr(ctx, bx, by, bw, bh, 14);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.font = `900 18px ${MONO_FONT}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText(`● ${t('shareMastheadKicker').toUpperCase()}`, bx + 26, by + 34, bw - 52);
    ctx.font = `900 62px ${IMPACT_FONT}`;
    ctx.fillStyle = pal.paper;
    ctx.fillText(t('shareTitle'), bx + 26, by + 104, bw - 210);
    ctx.textAlign = 'right';
    ctx.font = `900 24px ${MONO_FONT}`;
    ctx.fillStyle = pal.accent;
    ctx.fillText(c.tag, bx + bw - 26, by + 60, 190);
    ctx.font = `800 17px ${BODY_FONT}`;
    ctx.fillStyle = 'rgba(255,248,230,0.82)';
    ctx.fillText(`${c.typeLabel} · ${formatRecordDate(c.ts)}`, bx + bw - 26, by + 94, 190);
    ctx.textAlign = 'left';

    // poster frame
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = pal.ink;
    rr(ctx, dx - 8, dy - 8, dw + 16, dh + 16, 10);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(legacy, dx, dy, dw, dh);
    ctx.strokeStyle = pal.paper;
    ctx.lineWidth = 2.5;
    rr(ctx, dx - 8, dy - 8, dw + 16, dh + 16, 10);
    ctx.stroke();

    // bottom stats strip
    const sy = H - 194, sh = 112, gap = 12;
    const cw = (W - 84 - gap * 2) / 3;
    const cells = [
      [t('shareStatWasted'), c.wasted],
      [t('shareStatSeverity'), `${c.severity}/5`],
      [t('shareStatDrama'), `${c.drama}/100`],
    ];
    cells.forEach(([k, v], i) => {
      const cx = 42 + i * (cw + gap);
      ctx.fillStyle = pal.ink;
      rr(ctx, cx, sy, cw, sh, 12);
      ctx.fill();
      ctx.strokeStyle = i === 2 ? pal.accent : 'rgba(255,248,230,0.35)';
      ctx.lineWidth = 2;
      rr(ctx, cx, sy, cw, sh, 12);
      ctx.stroke();
      ctx.font = `800 14px ${BODY_FONT}`;
      ctx.fillStyle = 'rgba(255,248,230,0.72)';
      ctx.textAlign = 'center';
      ctx.fillText(k.toUpperCase(), cx + cw / 2, sy + 34, cw - 16);
      ctx.font = `900 42px ${IMPACT_FONT}`;
      ctx.fillStyle = i === 2 ? pal.accent : pal.paper;
      ctx.fillText(v, cx + cw / 2, sy + 86, cw - 16);
    });
    ctx.textAlign = 'left';
  } else {
    const pad = 30;
    const topPad = 68;
    const s = Math.min((W - pad * 2) / nw, (H - topPad - pad) / nh);
    const dw = nw * s, dh = nh * s;
    const dx = (W - dw) / 2;
    const dy = topPad + (H - topPad - pad - dh) / 2;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 10;
    ctx.fillStyle = pal.ink;
    rr(ctx, dx - 8, dy - 8, dw + 16, dh + 16, 10);
    ctx.fill();
    ctx.restore();
    ctx.drawImage(legacy, dx, dy, dw, dh);
    ctx.strokeStyle = pal.paper;
    ctx.lineWidth = 2.5;
    rr(ctx, dx - 8, dy - 8, dw + 16, dh + 16, 10);
    ctx.stroke();
  }

  // outer frame
  ctx.strokeStyle = pal.ink;
  ctx.lineWidth = 12;
  ctx.strokeRect(6, 6, W - 12, H - 12);
  ctx.strokeStyle = pal.paper;
  ctx.lineWidth = 2;
  ctx.strokeRect(15, 15, W - 30, H - 30);
  return canvas;
}

export function renderMomentCanvas(card, opts = {}) {
  const {
    theme = 'dark', template = 'duel', ratio = 'auto', variantSeed = 0,
    censor = false, t, pick, num,
  } = opts;
  const safeT = typeof t === 'function' ? t : (k) => k;
  const safePick = typeof pick === 'function' ? pick : (v) => (typeof v === 'string' ? v : (v && (v.zh || v.en)) || '');
  const safeNum = typeof num === 'function' ? num : (n) => String(n);
  const resolved = resolveMomentStyle(card, { template, ratio });
  const tpl = resolved.template;
  const resolvedRatio = resolved.ratio;
  const content = extractMomentContent(card, { censor, t: safeT, pick: safePick, num: safeNum });

  if (tpl === 'duel') {
    const legacy = renderRageMomentCanvas(card, theme, { censor, t: safeT, pick: safePick, num: safeNum });
    if (resolvedRatio === '4:5') return legacy;
    return frameDuelForRatio(legacy, theme, resolvedRatio, safeT, content);
  }

  const variant = templateVariant(card, tpl, variantSeed, 3);
  const spec = RATIO_SPECS[resolvedRatio] || RATIO_SPECS['4:5'];
  const args = { W: spec.w, H: spec.h, ratio: resolvedRatio, variant, t: safeT, num: safeNum };
  switch (tpl) {
    case 'arcade': return renderArcadeTemplate(card, content, args);
    case 'newspaper': return renderNewspaperTemplate(card, content, args);
    case 'wanted': return renderWantedTemplate(card, content, args);
    case 'manga': return renderMangaTemplate(card, content, args);
    case 'minimal': return renderMinimalTemplate(card, content, args);
    default: return renderRageMomentCanvas(card, theme, { censor, t: safeT, pick: safePick, num: safeNum });
  }
}

export function randomMomentStyleChoice(currentTemplate, rng = Math.random) {
  const pool = MOMENT_CONCRETE_TEMPLATES.filter((x) => x !== currentTemplate);
  const template = pool[Math.floor(rng() * pool.length) % pool.length] || 'arcade';
  const ratios = ['4:5', '1:1', '9:16', '16:9'];
  const ratio = ratios[Math.floor(rng() * ratios.length) % ratios.length];
  const variantSeed = Math.floor(rng() * 3);
  return { template, ratio, variantSeed };
}