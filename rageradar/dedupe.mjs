// Text helpers for fingerprinting (fingerprint.mjs): canonical links and shingles.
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
