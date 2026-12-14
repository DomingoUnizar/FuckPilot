// Duplicate detection: same post, same canonical link, or the same story cross-posted (near-identical text).
import { norm } from './util.mjs';

export function canonicalUrl(url) {
  try {
    const u = new URL(url);
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) if (/^(utm_|ref|source|s$|t$)/i.test(key)) u.searchParams.delete(key);
    return `${u.host.replace(/^www\./, '')}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
  } catch {
    return String(url || '').toLowerCase();
  }
}

/** Shingles: word 3-grams for Latin text, character 3-grams for CJK. */
export function shingles(text) {
  const s = norm(text).replace(/https?:\/\/\S+/g, ' ');
  const set = new Set();
  const cjk = s.replace(/[^㐀-鿿]/g, '');
  for (let i = 0; i + 3 <= cjk.length; i++) set.add(cjk.slice(i, i + 3));
  const words = s.replace(/[㐀-鿿]/g, ' ').split(/[^a-z0-9']+/).filter((w) => w.length > 1);
  for (let i = 0; i + 3 <= words.length; i++) set.add(words.slice(i, i + 3).join(' '));
  return set;
}

export function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  const [small, big] = a.size < b.size ? [a, b] : [b, a];
  for (const x of small) if (big.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * Index over already-known items. `find(item)` returns the id of a known duplicate or null.
 * Known items need { id, source, sourceId, url, links, fingerprint } (fingerprint = text used for shingles).
 */
export function createIndex(known = [], { threshold = 0.5 } = {}) {
  const byKey = new Map();
  const byUrl = new Map();
  const texts = [];
  const add = (item) => {
    byKey.set(`${item.source}:${item.sourceId}`, item.id);
    for (const link of [item.url, ...(item.links || [])].filter(Boolean)) {
      const key = canonicalUrl(link);
      // a shared outbound link only identifies a story when it is not a generic site root
      if (key.split('/').length > 2 && !byUrl.has(key)) byUrl.set(key, item.id);
    }
    const fp = shingles(item.fingerprint || '');
    if (fp.size >= 6) texts.push([item.id, fp]);
  };
  known.forEach(add);
  return {
    add,
    find(item) {
      const key = byKey.get(`${item.source}:${item.sourceId}`);
      if (key) return key;
      for (const link of [item.url, ...(item.links || [])].filter(Boolean)) {
        const hit = byUrl.get(canonicalUrl(link));
        if (hit) return hit;
      }
      const fp = shingles(item.fingerprint || `${item.title || ''} ${item.text || ''}`);
      if (fp.size < 6) return null;
      for (const [id, other] of texts) if (jaccard(fp, other) >= threshold) return id;
      return null;
    },
  };
}
