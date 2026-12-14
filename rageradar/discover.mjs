// Self-improving discovery: search phrases, agents and hashtags learned from accepted incidents.
// Learned terms are capped and retire when they stop finding anything, so the query list cannot grow without bound.
import { AGENTS, SEED_QUERIES } from './config.mjs';
import { norm, hasCjk } from './util.mjs';

const MAX_KEYWORDS = 12;
const MAX_TAGS = 6;
const MIN_SUPPORT = 2;
const RETIRE_AFTER_RUNS = 12;

export function emptyDiscovery() {
  return { keywords: {}, agents: {}, tags: {}, runs: 0 };
}

/** Learn from this run's accepted incidents (model results plus their source texts). */
export function learn(discovery, incidents) {
  const d = discovery || emptyDiscovery();
  d.runs = (d.runs || 0) + 1;
  const seeds = new Set([...SEED_QUERIES.en, ...SEED_QUERIES.zh].map(norm));
  for (const { item, analysis } of incidents) {
    for (const k of analysis.keywords || []) {
      const key = norm(k);
      if (!key || seeds.has(key) || key.length < 5) continue;
      const entry = d.keywords[key] || (d.keywords[key] = { support: 0, hits: 0, firstSeen: d.runs, lastHit: d.runs });
      entry.support++;
    }
    if (analysis.agent === 'other') {
      for (const tag of analysis.tags || []) {
        const name = tag.trim();
        if (name.length < 3 || name.length > 24 || Object.values(AGENTS).some((a) => a.name.toLowerCase() === name)) continue;
        d.agents[name] = (d.agents[name] || 0) + 1;
      }
    }
    for (const tag of String(item.text || '').match(/#[A-Za-z][A-Za-z0-9_]{2,30}/g) || []) {
      const key = tag.slice(1).toLowerCase();
      d.tags[key] = (d.tags[key] || 0) + 1;
    }
    const text = norm(`${item.title} ${item.text}`);
    for (const [key, entry] of Object.entries(d.keywords)) if (text.includes(key)) { entry.hits++; entry.lastHit = d.runs; }
  }
  // retire stale learned keywords
  for (const [key, entry] of Object.entries(d.keywords)) {
    if (d.runs - (entry.lastHit || entry.firstSeen) > RETIRE_AFTER_RUNS) delete d.keywords[key];
  }
  return d;
}

/** Queries for this run: seeds plus the best learned phrases. */
export function queries(discovery) {
  const learned = Object.entries(discovery?.keywords || {})
    .filter(([, e]) => e.support >= MIN_SUPPORT)
    .sort((a, b) => (b[1].hits + b[1].support) - (a[1].hits + a[1].support))
    .slice(0, MAX_KEYWORDS)
    .map(([k]) => k);
  return {
    en: [...SEED_QUERIES.en, ...learned.filter((k) => !hasCjk(k))],
    zh: [...SEED_QUERIES.zh, ...learned.filter((k) => hasCjk(k))],
    learned,
  };
}

/** Extra agents (not in config) seen often enough to be matched from now on. */
export function extraAgents(discovery) {
  return Object.entries(discovery?.agents || {})
    .filter(([, n]) => n >= 3)
    .map(([name]) => ({ id: `x-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, name, match: [name.toLowerCase()] }));
}

/** Hashtags that keep appearing in incidents (followed on Mastodon, shown as trending on the site). */
export function hotTags(discovery) {
  return Object.entries(discovery?.tags || {}).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, MAX_TAGS).map(([t]) => t);
}
