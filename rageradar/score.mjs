// Scoring and publishing gates. Weights and thresholds come from config.mjs (spec: 30/25/20/15/10, 80/60).
import { WEIGHTS, THRESHOLDS, SOURCES } from './config.mjs';

const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));

/** Community heat 0..1 from the platform's own engagement plus votes on our site. */
export function heat(item, votes = 0) {
  const viral = SOURCES[item.source]?.viral || 100;
  const platform = Math.log10(1 + (item.engagement?.n || 0)) / Math.log10(1 + viral);
  const site = Math.log2(1 + votes) / Math.log2(1 + 50); // 50 "I feel you" votes = max
  return clamp01(Math.max(platform, site) * 0.8 + Math.min(platform, site) * 0.2 + (votes > 0 && platform > 0 ? 0.05 : 0));
}

/** Total score 0..100 from the model's 0..10 ratings and the heat. */
export function scoreOf(ratings, heatValue) {
  const parts = {
    specificity: Math.round(clamp01(ratings.specificity / 10) * WEIGHTS.specificity),
    resonance: Math.round(clamp01(ratings.resonance / 10) * WEIGHTS.resonance),
    relevance: Math.round(clamp01(ratings.relevance / 10) * WEIGHTS.relevance),
    virality: Math.round(clamp01(ratings.virality / 10) * WEIGHTS.virality),
    heat: Math.round(clamp01(heatValue) * WEIGHTS.heat),
  };
  return { ...parts, total: Object.values(parts).reduce((a, b) => a + b, 0) };
}

/**
 * Hard gates: content that fails any of them is never auto-published, whatever its score
 * (dead source, unclear permission, privacy, untraceable facts, missing translations).
 */
export function gates(item) {
  const failed = [];
  if (item.checks?.alive === false) failed.push('source_gone');
  if (item.checks?.provenance !== true && item.origin !== 'user') failed.push('unverified_source');
  if (!SOURCES[item.source]?.enabled && item.origin !== 'user') failed.push('permission_unclear');
  if (item.checks?.privacy === 'risk') failed.push('privacy');
  if (item.checks?.evidence === false) failed.push('untraceable');
  if (item.checks?.numbers === false) failed.push('invented_detail');
  if (!item.title?.zh || !item.title?.en || !item.title?.es) failed.push('untranslated');
  else if (item.checks?.titles === false) failed.push('weak_title');
  return failed;
}

/** published | pool | rejected */
export function decide(total, failedGates) {
  if (total < THRESHOLDS.pool) return 'rejected';
  if (total >= THRESHOLDS.publish && failedGates.length === 0) return 'published';
  return 'pool';
}

/** Ranking for the "hot" list: quality, votes and platform heat, decaying with age (hours). */
export function hotness(item, votes = 0, now = Date.now()) {
  const ageH = Math.max(0, (now - Date.parse(item.postedAt || item.publishedAt)) / 3600000);
  const base = (item.score?.total || 0) / 10 + 3 * Math.log2(1 + votes) + 2 * Math.log10(1 + (item.engagement?.n || 0));
  return base / (ageH / 24 + 2) ** 1.2;
}
