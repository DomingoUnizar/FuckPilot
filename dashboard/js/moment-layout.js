import { clamp, templateVariant } from './moment-kit.js';

// A line is an evidence fragment, never a new assertion or a count of tool calls.
export function evidenceLines(value) {
  return [
    ...new Set(
      String(value || '')
        .split(/\r?\n/)
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ];
}

// Approximate line demand before Canvas measures each block in its final typeface.
function demand(value) {
  return Array.from(value || '').reduce((n, ch) => n + (/[\u3000-\u9fff\uac00-\ud7af]/u.test(ch) ? 1 : 0.53), 0);
}
export function planMoment(card, content, template, ratio, seed = 0) {
  const lines = evidenceLines(content.evidence === content.quote ? '' : content.evidence);
  const q = demand(content.quote),
    r = demand(content.roast);
  const balance = clamp((q - r) / (q + r + 20), -0.72, 0.72);
  const hasEnd = content.amAny;
  const proofWeight = lines.length
    ? clamp(0.12 + demand(lines.join('')) / 1200 + (lines.length - 1) * 0.035, 0.13, 0.265)
    : 0;
  let first = templateVariant(card, template, 0, 3);
  // Choose a starting composition, keeping the complete cycle available even when pinned manually.
  if (template === 'receipt') first = lines.length > 1 ? 1 : hasEnd ? 2 : 0;
  else if (template === 'manga' && hasEnd) first = 1;
  else if (template === 'arcade' && content.amRelapse) first = 2;
  else if (template === 'wanted' && content.typeKey === 'FakeDone') first = 2;
  else if (template === 'newspaper' && lines.length > 1) first = 2;
  else if (template === 'minimal' && r > 76) first = 1;
  else if (template === 'duel' && content.typeKey === 'Stubborn') first = 1;
  else if (balance > 0.44) first = 2;
  else if (balance < -0.44) first = 1;
  const variant = (((first + Math.trunc(Number(seed) || 0)) % 3) + 3) % 3;
  return { variant, lines, proofWeight, balance, ratio, template };
}
