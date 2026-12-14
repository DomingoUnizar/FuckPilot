// Deterministic, language-aware fingerprints for long-term dedupe. No model calls, no external services:
//   simhash  64-bit SimHash of word/CJK 3-gram shingles: near-identical text (copies, cross-posts, edits)
//   links    hashes of identity links: the specific issue/post/article a story is about (not docs or homepages)
//   anchors  hashes of language-independent specifics: amounts, versions, file names, commands, error codes,
//            code spans. A Chinese repost of an English story keeps these; two different users' similar fails
//            rarely share several of them.
// Only hashes are stored, never text.
import crypto from 'node:crypto';
import { canonicalUrl, shingles } from './dedupe.mjs';
import { norm, hasCjk } from './util.mjs';

const h = (value, len) => crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, len);

// ---- SimHash ----
const MASK = (1n << 64n) - 1n;
function fnv64(s) {
  let x = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) { x ^= BigInt(s.charCodeAt(i)); x = (x * 0x100000001b3n) & MASK; }
  return x;
}

/** Word-level features (and CJK character pairs): robust to small edits, used together with the 3-gram hash. */
function words(text) {
  const s = norm(text).replace(/https?:\/\/\S+/g, ' ');
  const out = new Set(s.replace(/[\u3400-\u9fff]/g, ' ').split(/[^a-z0-9']+/).filter((w) => w.length > 2));
  const cjk = s.replace(/[^\u3400-\u9fff]/g, '');
  for (let i = 0; i + 2 <= cjk.length; i++) out.add(cjk.slice(i, i + 2));
  return [...out];
}

/** 64-bit SimHash as 16 hex chars, or '' when the text is too short to say anything. `unit: 'word'` hashes words. */
export function simhash(text, { unit = 'gram' } = {}) {
  const grams = unit === 'word' ? words(text) : [...shingles(text)];
  if (grams.length < 8) return '';
  const v = new Array(64).fill(0);
  for (const g of grams) {
    const x = fnv64(g);
    for (let b = 0; b < 64; b++) v[b] += (x >> BigInt(b)) & 1n ? 1 : -1;
  }
  let out = 0n;
  for (let b = 0; b < 64; b++) if (v[b] > 0) out |= 1n << BigInt(b);
  return out.toString(16).padStart(16, '0');
}

export function hamming(a, b) {
  if (!a || !b) return 64;
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let n = 0;
  while (x) { n += Number(x & 1n); x >>= 1n; }
  return n;
}

// ---- identity links ----
// A link identifies an event when it points at one specific discussion or article. Documentation, pricing,
// homepages, repository roots and search pages are shared by unrelated stories, so they do not count.
const GENERIC = /(^|\.)(docs|help|support|status|developer|developers)\.|\/(docs?|documentation|help|pricing|blog\/?$|changelog|releases\/?$|search|login|signup|settings|features?)(\/|$)|\/(tags?|categories|c|u|users?)\//i;
const DISCUSSION = /news\.ycombinator\.com\/item|github\.com\/[^/]+\/[^/]+\/(issues|pull|discussions)\/\d+|bsky\.app\/profile\/[^/]+\/post\/|\/t\/[^/]+\/\d+|v2ex\.com\/t\/\d+|reddit\.com\/r\/[^/]+\/comments\/|(x|twitter)\.com\/[^/]+\/status\/\d+|\/@[^/]+\/\d+/i;

export function identityLinks(urls) {
  const out = new Set();
  for (const url of urls || []) {
    if (!url) continue;
    let u;
    try { u = new URL(url); } catch { continue; }
    const c = canonicalUrl(url);
    const depth = u.pathname.split('/').filter(Boolean).length;
    if (DISCUSSION.test(c)) { out.add(c); continue; }
    if (GENERIC.test(`${u.host}${u.pathname}`) || depth < 2) continue;
    if (/^(www\.)?github\.com$/i.test(u.host) && depth < 3) continue; // a repository root is not an event
    out.add(c);
  }
  return [...out];
}

// ---- anchors ----
const ANCHOR_RES = [
  // money and big numbers: $78,000 / 78k USD / 2,146 / 826 agents (≥ 3 significant digits, or any currency amount)
  [/(?:[$€£¥]\s?\d[\d,.]*\s?[kmb]?|\d[\d,.]*\s?(?:usd|dollars|美元|美金|刀|欧元|eur)\b)/gi, 'money'],
  [/\b\d{3,}(?:[.,]\d{3})*\b/g, 'num'],
  [/\bv?\d+\.\d+(?:\.\d+)+\b/gi, 'ver'], // versions: 2.1.111
  [/\b[\w-]+\.(?:js|ts|tsx|jsx|py|rb|go|rs|java|kt|swift|cs|php|json|ya?ml|toml|md|env|lock|sql|sh|ps1|css|html)\b/gi, 'file'],
  [/\b(?:rm\s+-rf?|git\s+(?:reset\s+--hard|push\s+(?:-f|--force)|clean\s+-fd|checkout\s+\.)|drop\s+(?:table|database)|truncate\s+table|chmod\s+-r|del\s+\/s)\b/gi, 'cmd'],
  [/(?:^|\s)--[a-z][a-z-]{2,}/gi, 'flag'],
  [/\b(?:e\d{3,}|err_[a-z_]+|http\s?[45]\d\d|exit code \d+)\b/gi, 'err'],
  [/`([^`\n]{4,60})`/g, 'code'],
];

function normalizeAnchor(kind, raw) {
  let s = raw.toLowerCase().replace(/\s+/g, ' ').trim();
  if (kind === 'money' || kind === 'num') {
    const m = s.match(/\d[\d,.]*/);
    if (!m) return null;
    let v = Number(/^\d{1,3}([.,]\d{3})+$/.test(m[0]) ? m[0].replace(/[.,]/g, '') : m[0].replace(',', '.'));
    if (/k\b/.test(s)) v *= 1e3; else if (/m\b/.test(s)) v *= 1e6; else if (/b\b/.test(s)) v *= 1e9;
    if (!Number.isFinite(v) || v < 100) return kind === 'money' && v >= 5 ? `n:${v}` : null; // small counts are not distinctive
    if (v >= 1900 && v <= 2100 && kind === 'num') return null; // years
    return `n:${v}`;
  }
  if (kind === 'code') s = s.replace(/^`|`$/g, '');
  return `${kind}:${s}`;
}

/** Language-independent anchors of a text, as a sorted list of short hashes. Also handles 7.8万 / 2.1万亿. */
export function anchors(text) {
  const s = String(text || '');
  const out = new Set();
  for (const [re, kind] of ANCHOR_RES) {
    for (const m of s.matchAll(re)) {
      const a = normalizeAnchor(kind, m[1] || m[0]);
      if (a) out.add(a);
    }
  }
  for (const m of s.matchAll(/(\d+(?:\.\d+)?)\s*(万亿|亿|万)/g)) {
    const v = Number(m[1]) * { 万亿: 1e12, 亿: 1e8, 万: 1e4 }[m[2]];
    if (v >= 100) out.add(`n:${v}`);
  }
  return [...out].map((a) => h(a, 8)).sort();
}

const inter = (a, b) => { const B = new Set(b); return a.filter((x) => B.has(x)).length; };

// Bug-report templates repeat the same environment block in every post (Cursor's About box, GitHub issue forms):
// it says nothing about the event, so it is removed before hashing and anchoring.
const ENV_LINE = /^\s*(?:[-*]\s*)?(?:version|vscode version|commit|date|electron|chromium|node(?:\.js)?|v8|os(?: version)?|platform|browser|electron build|cli version|app version|build|claude code version|codex version|model|operating system|terminal|shell)\s*[:：].*$/gim;
const ENV_SECTION = /^#{1,4}\s*(?:environment|system info|versions?|about|debug info|logs?)\b[\s\S]*?(?=^#{1,4}\s|$(?![\s\S]))/gim;
export const stripBoilerplate = (text) => String(text || '').replace(ENV_SECTION, ' ').replace(ENV_LINE, ' ');

/** Short stable key of a post (also the seen-set key). */
export const postKey = (source, sourceId) => h(`${source}:${sourceId}`, 12);

/** Fingerprint of a collected post (computed before redaction; only hashes are kept). */
export function fingerprintOf(raw) {
  const text = stripBoilerplate(`${raw.title || ''}\n${raw.text || ''}`);
  return {
    key: postKey(raw.source, raw.sourceId),
    sim: simhash(text),
    sim1: simhash(text, { unit: 'word' }),
    links: identityLinks([raw.url, ...(raw.links || [])]).filter((c) => c !== canonicalUrl(raw.url)).map((c) => h(c, 10)),
    self: h(canonicalUrl(raw.url), 10),
    anchors: anchors(text),
    lang: hasCjk(text) ? 'zh' : (raw.lang || 'en').slice(0, 2),
    words: norm(text).split(/\s+/).length,
  };
}

/**
 * How two fingerprints relate:
 *   'same-post'      the same source item
 *   'cross-post'     same event on another platform: one links to the other or both to the same discussion,
 *                    or near-identical text
 *   'cross-language' same event retold in another language: same agent and several shared specific anchors
 *   null             different (similar stories from different users stay separate)
 */
export function relation(a, b, { agentsA = [], agentsB = [] } = {}) {
  if (a.key === b.key) return 'same-post';
  if (a.links.includes(b.self) || b.links.includes(a.self) || inter(a.links, b.links) > 0) return 'cross-post';
  // near-identical text in the same language; short posts must be closer, their hashes are noisier
  if (a.sim && b.sim && a.lang === b.lang) {
    const n = Math.min(a.words, b.words);
    const d3 = hamming(a.sim, b.sim);
    const d1 = hamming(a.sim1, b.sim1);
    if ((n >= 25 && (d3 <= 4 || (d3 <= 8 && d1 <= 2))) || (n >= 12 && d3 <= 8 && d1 <= 3)) return 'cross-post';
  }
  const sameAgent = !agentsA.length || !agentsB.length || agentsA.some((x) => agentsB.includes(x));
  if (a.lang !== b.lang && sameAgent) {
    const shared = inter(a.anchors, b.anchors);
    const smaller = Math.min(a.anchors.length, b.anchors.length);
    if (shared >= 3 && shared >= 0.6 * smaller) return 'cross-language';
  }
  return null;
}

/**
 * After analysis: are two incidents the same event? Compares the English summaries the model wrote (so it
 * works across languages) and requires their specifics to agree. Same wording with different specifics is
 * a similar fail from another user: related, not merged.
 */
export function sameEvent(a, b) {
  if (a.agent !== b.agent) return 'different';
  const close = a.summarySim && b.summarySim && hamming(a.summarySim, b.summarySim) <= 10;
  if (!close) return 'different';
  const shared = inter(a.anchors || [], b.anchors || []);
  const both = Math.min((a.anchors || []).length, (b.anchors || []).length);
  if (both === 0) return 'related'; // nothing specific to compare: never merge on wording alone
  if (shared >= 2 && shared >= 0.5 * both) return 'same';
  return 'related';
}
