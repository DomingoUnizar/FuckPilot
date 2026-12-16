// Rage Moments visual style system: template catalog, auto recommendation, ratio selection and dispatch.
import { RATIO_SPECS, extractMomentContent, clamp } from './moment-kit.js';
import { evidenceLines, planMoment } from './moment-layout.js';
import { renderReceiptTemplate } from './moment-tpl-receipt.js';
import { renderDuelTemplate } from './moment-poster.js';
import { renderArcadeTemplate } from './moment-tpl-arcade.js';
import { renderNewspaperTemplate } from './moment-tpl-newspaper.js';
import { renderWantedTemplate } from './moment-tpl-wanted.js';
import { renderMangaTemplate } from './moment-tpl-manga.js';
import { renderMinimalTemplate } from './moment-tpl-minimal.js';

export const MOMENT_TEMPLATES = ['auto', 'duel', 'arcade', 'newspaper', 'wanted', 'manga', 'receipt', 'minimal'];
export const MOMENT_CONCRETE_TEMPLATES = ['duel', 'arcade', 'newspaper', 'wanted', 'manga', 'receipt', 'minimal'];
export const MOMENT_RATIOS = ['auto', '4:5', '1:1', '9:16', '16:9'];

export const MOMENT_TEMPLATE_DEFAULT_RATIO = {
  duel: '4:5',
  arcade: '16:9',
  newspaper: '4:5',
  wanted: '4:5',
  manga: '4:5',
  receipt: '4:5',
  minimal: '9:16',
};

const TEMPLATE_SUFFIX = {
  auto: 'Auto',
  duel: 'Duel',
  arcade: 'Arcade',
  newspaper: 'Newspaper',
  wanted: 'Wanted',
  manga: 'Manga',
  receipt: 'Receipt',
  minimal: 'Minimal',
};

const RATIO_SUFFIX = {
  auto: 'Auto',
  '4:5': '45',
  '1:1': '11',
  '9:16': '916',
  '16:9': '169',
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
  const fragments = evidenceLines(c.evidence === c.agentQuote ? '' : c.evidence);
  const type = c.momentType || (Array.isArray(c.types) && c.types[0]) || 'facepalm';
  const severity = clamp(Number(c.severity) || 1, 1, 5);
  const quoteLen = textLen(c.agentQuote);
  const evidenceLen = textLen(c.evidence);
  const roastLen = textLen(c.roast);
  const hasEvidence = fragments.length > 0;

  if (am.relapse && !am.admitted) {
    return { template: 'arcade', ratio: '16:9', reasonKey: 'shareRecArcade' };
  }
  if (am.admitted || am.recovered) {
    return { template: 'manga', ratio: '4:5', reasonKey: 'shareRecManga' };
  }
  if (type === 'stubborn') {
    return { template: 'newspaper', ratio: '4:5', reasonKey: 'shareRecNewspaper' };
  }
  if (fragments.length >= 2 || (c.recordedNote && fragments.length)) {
    return { template: 'receipt', ratio: fragments.length >= 4 ? '9:16' : '4:5', reasonKey: 'shareRecReceipt' };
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
  const defaultRatio =
    choice === 'auto' && resolvedTemplate === rec.template
      ? rec.ratio
      : MOMENT_TEMPLATE_DEFAULT_RATIO[resolvedTemplate] || '4:5';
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

export function renderMomentCanvas(card, opts = {}) {
  const {
    theme = 'dark',
    template = 'duel',
    ratio = 'auto',
    variantSeed = 0,
    censor = false,
    t,
    pick,
    num,
  } = opts;
  const safeT = typeof t === 'function' ? t : (k) => k;
  const safePick =
    typeof pick === 'function' ? pick : (v) => (typeof v === 'string' ? v : (v && (v.zh || v.en)) || '');
  const safeNum = typeof num === 'function' ? num : (n) => String(n);
  const resolved = resolveMomentStyle(card, { template, ratio });
  const tpl = resolved.template;
  const resolvedRatio = resolved.ratio;
  const content = extractMomentContent(card, { censor, t: safeT, pick: safePick, num: safeNum });

  const plan = planMoment(card, content, tpl, resolvedRatio, variantSeed);
  const spec = RATIO_SPECS[resolvedRatio] || RATIO_SPECS['4:5'];
  const args = { W: spec.w, H: spec.h, ...plan, theme, t: safeT, num: safeNum };
  const canvas = drawTemplate(tpl, card, content, args);
  canvas.dataset.template = tpl;
  canvas.dataset.ratio = resolvedRatio;
  canvas.dataset.composition = String(plan.variant + 1);
  return canvas;
}

function drawTemplate(tpl, card, content, args) {
  switch (tpl) {
    case 'receipt':
      return renderReceiptTemplate(card, content, args);
    case 'arcade':
      return renderArcadeTemplate(card, content, args);
    case 'newspaper':
      return renderNewspaperTemplate(card, content, args);
    case 'wanted':
      return renderWantedTemplate(card, content, args);
    case 'manga':
      return renderMangaTemplate(card, content, args);
    case 'minimal':
      return renderMinimalTemplate(card, content, args);
    default:
      return renderDuelTemplate(card, content, args);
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
