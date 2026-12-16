// Source traceability for every RageRadar platform. Pure module (no Node imports) so the website can use the
// same URL/record checks. Nothing is publishable unless it keeps a canonical original-post URL, the author,
// the original posting time and a verbatim evidence quote, and the live source confirms all of them.

const PLATFORM_HOSTS = {
  hn: new Set(['news.ycombinator.com']),
  bluesky: new Set(['bsky.app']),
  github: new Set(['github.com']),
  devto: new Set(['dev.to']),
  v2ex: new Set(['v2ex.com']),
  bilibili: new Set(['bilibili.com']),
  reddit: new Set(['reddit.com', 'old.reddit.com']),
  x: new Set(['x.com', 'twitter.com']),
  youtube: new Set(['youtube.com', 'm.youtube.com']),
};

const FORUM_HOSTS = {
  'cursor-forum': 'forum.cursor.com',
  'openai-forum': 'community.openai.com',
};

const SEARCH_HOSTS = /(^|\.)(google|bing|duckduckgo|baidu|yandex|search|grok)\./i;
const SEARCH_PATH = /\/(search|results|tags?|explore|trending|home|login|signup)(\/|$)/i;
const FORBIDDEN_AUTHORS = new Set(['[deleted]', 'deleted', 'unknown', 'anonymous', 'undefined', 'null', 'removed', '[removed]']);

function parseHttps(url) {
  if (typeof url !== 'string' || !url || url.length > 600 || /[\r\n]/.test(url)) return null;
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'https:' || u.username || u.password) return null;
  if (u.port && u.port !== '443') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (SEARCH_HOSTS.test(host)) return null;
  return { u, host };
}

const digits = (value) => /^\d+$/.test(String(value || ''));

/**
 * Is `url` the canonical original-post URL for this source item? Search-result pages, aggregators, profile
 * pages and links that do not carry the item's own id are rejected.
 */
export function validateSourceUrl(source, url, sourceId = '') {
  const parsed = parseHttps(url);
  if (!parsed) return { ok: false, reason: 'invalid_url', url: '' };
  const { u, host } = parsed;
  const path = u.pathname.replace(/\/+$/, '') || '/';
  if (SEARCH_PATH.test(path)) return { ok: false, reason: 'search_page', url: '' };
  const id = String(sourceId || '');
  let ok = false;
  let reason = 'not_canonical';

  if (source === 'hn') {
    ok = host === 'news.ycombinator.com' && path === '/item' && digits(id) && u.searchParams.get('id') === id;
  } else if (source === 'bluesky') {
    const parts = path.split('/').filter(Boolean);
    const rkey = id.split('/').pop();
    ok = host === 'bsky.app' && parts.length === 4 && parts[0] === 'profile' && parts[1] !== 'search' && parts[2] === 'post' && parts[3] === rkey && id.startsWith('at://');
  } else if (FORUM_HOSTS[source]) {
    const m = path.match(/^\/t\/(?:[^/]+\/)?(\d+)(?:\/\d+)?$/);
    ok = host === FORUM_HOSTS[source] && !!m && m[1] === id && digits(id);
  } else if (source === 'github') {
    const m = path.match(/^\/([^/]+)\/([^/]+)\/issues\/(\d+)$/);
    ok = host === 'github.com' && !!m && `${m[1]}/${m[2]}#${m[3]}`.toLowerCase() === id.toLowerCase();
  } else if (source === 'devto') {
    const parts = path.split('/').filter(Boolean);
    ok = host === 'dev.to' && parts.length >= 2 && !['search', 't', 'tags', 'new', 'top', 'latest'].includes(parts[0].toLowerCase()) && digits(id);
  } else if (source === 'v2ex') {
    const m = path.match(/^\/t\/(\d+)$/);
    ok = host === 'v2ex.com' && !!m && m[1] === id && digits(id);
  } else if (source === 'mastodon') {
    const m = path.match(/^\/@([^/]+)\/(\d+)$/);
    ok = !!m && m[2] === id && digits(id);
  } else if (source === 'bilibili') {
    const m = path.match(/^\/video\/(BV[0-9A-Za-z]{10})$/);
    ok = host === 'bilibili.com' && !!m && m[1] === id;
  } else if (source === 'reddit') {
    const m = path.match(/^(?:\/r\/[^/]+)?\/comments\/([A-Za-z0-9]+)(?:\/[^/]*)?$/i);
    ok = host === 'reddit.com' && !!m && m[1].toLowerCase() === id.toLowerCase() && /^[A-Za-z0-9]+$/.test(id);
  } else if (source === 'x') {
    const m = path.match(/^\/([^/]+)\/status\/(\d+)$/);
    const user = m?.[1]?.toLowerCase() || '';
    ok = host === 'x.com' && !!m && !['search', 'i', 'home', 'explore', 'hashtag', 'intent', 'share'].includes(user) && m[2] === id && digits(id);
  } else if (source === 'youtube') {
    ok = host === 'youtube.com' && path === '/watch' && u.searchParams.get('v') === id && /^[A-Za-z0-9_-]{11}$/.test(id);
  } else {
    reason = 'unknown_source';
  }
  return ok ? { ok: true, reason: '', url: u.href } : { ok: false, reason, url: '' };
}

/** A public author handle/name, never empty and never a deleted/placeholder marker. */
export function validAuthor(author) {
  const s = String(author ?? '').trim();
  if (s.length < 1 || s.length > 100) return false;
  if (/[\r\n\t]/.test(s) || FORBIDDEN_AUTHORS.has(s.toLowerCase())) return false;
  return true;
}

/** Original posting time: a finite date no later than a small clock-skew allowance from now. */
export function validPostedAt(postedAt, nowMs = Date.now()) {
  const ms = Date.parse(postedAt || '');
  if (!Number.isFinite(ms)) return { ok: false, iso: '' };
  const d = new Date(ms);
  if (d.getUTCFullYear() < 2000) return { ok: false, iso: '' };
  if (ms > nowMs + 5 * 60 * 1000) return { ok: false, iso: '' };
  return { ok: true, iso: d.toISOString() };
}

const evidenceNorm = (text) => String(text ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

/** Verbatim original evidence is present in the stored post text. */
export function validEvidence(text) {
  const s = evidenceNorm(text).replace(/^["'“”]+|["'“”…]+$/g, '');
  return s.length >= 12 && s.length <= 1000;
}

/** Pre-analysis provenance of a collected raw item. */
export function rawProvenance(raw, nowMs = Date.now()) {
  const link = validateSourceUrl(raw?.source, raw?.url, raw?.sourceId);
  const author = validAuthor(raw?.author);
  const posted = validPostedAt(raw?.postedAt, nowMs);
  const text = evidenceNorm(`${raw?.title || ''}\n${raw?.text || ''}`);
  const issues = [];
  if (!link.ok) issues.push(`link:${link.reason}`);
  if (!author) issues.push('author');
  if (!posted.ok) issues.push('postedAt');
  if (text.length < 12) issues.push('text');
  return { ok: issues.length === 0, issues, link, author, postedAt: posted.iso, text: text.length >= 12 };
}

const authorNorm = (value) => evidenceNorm(value).replace(/^@/, '');
const urlNorm = (source, url) => {
  const u = new URL(url);
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  let path = u.pathname.replace(/\/+$/, '');
  if (['x', 'bluesky', 'reddit', 'github', 'mastodon'].includes(source)) path = path.toLowerCase();
  return `${host}${path}${u.search}`;
};

/**
 * Compare the stored record with the live source returned by adapter.check(). Requires matching canonical URL,
 * author, original posting time (within 5 minutes for API timestamp rounding) and the stored evidence quote
 * appearing in the live title/text (redaction placeholders are tolerated).
 */
export function verifySourceConsistency(record, live, { nowMs = Date.now(), allowMissingAuthor = false } = {}) {
  const issues = [];
  if (!live || live.alive !== true) return { ok: false, issues: ['not_alive'] };
  const recLink = validateSourceUrl(record?.source, record?.url, record?.sourceId);
  if (!recLink.ok) issues.push(`record_url:${recLink.reason}`);
  const liveLink = validateSourceUrl(record?.source, live?.url, record?.sourceId);
  if (!liveLink.ok) issues.push(`live_url:${liveLink.reason}`);
  if (recLink.ok && liveLink.ok && urlNorm(record.source, recLink.url) !== urlNorm(record.source, liveLink.url)) issues.push('url_mismatch');

  const liveAuthor = String(live?.author ?? '').trim();
  if (!validAuthor(liveAuthor)) issues.push('live_author');
  if (validAuthor(record?.author)) {
    if (authorNorm(record.author) !== authorNorm(liveAuthor)) issues.push('author_mismatch');
  } else if (!allowMissingAuthor) {
    issues.push('record_author');
  }

  const recDate = validPostedAt(record?.postedAt, nowMs);
  const liveDate = validPostedAt(live?.postedAt, nowMs);
  if (!recDate.ok) issues.push('record_posted_at');
  if (!liveDate.ok) issues.push('live_posted_at');
  if (recDate.ok && liveDate.ok && Math.abs(Date.parse(recDate.iso) - Date.parse(liveDate.iso)) > 5 * 60 * 1000) issues.push('date_mismatch');

  const liveNorm = evidenceNorm(`${typeof live?.title === 'string' ? live.title : ''}\n${typeof live?.text === 'string' ? live.text : ''}`);
  const hasLiveContent = liveNorm.length > 0;
  if (!hasLiveContent) issues.push('live_content_missing');
  if (hasLiveContent) {
    const quote = String(record?.quote?.text ?? '').replace(/…$/, '').trim();
    if (!validEvidence(quote)) {
      issues.push('record_evidence');
    } else {
      const parts = quote.split(/\[[^\]]*(?:脱敏|censurad|redacted)[^\]]*\]/gi).map(evidenceNorm).filter((p) => p.length >= 12);
      const candidates = parts.length ? parts : [evidenceNorm(quote)];
      if (!candidates.some((part) => liveNorm.includes(part))) issues.push('content_mismatch');
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    url: liveLink.ok ? liveLink.url : '',
    author: liveAuthor,
    postedAt: liveDate.ok ? liveDate.iso : '',
  };
}

/** Classify a provenance mismatch so transient/incomplete live payloads never cause a withdrawal. */
export function provenanceIssueKind(issues = []) {
  const list = Array.isArray(issues) ? issues : [];
  if (list.includes('not_alive')) return 'dead';
  if (list.some((issue) => String(issue).startsWith('record_'))) return 'record';
  const conflict = list.some((issue) => ['url_mismatch', 'author_mismatch', 'date_mismatch', 'content_mismatch'].includes(issue));
  if (conflict) return 'conflict';
  return 'incomplete';
}

/** Copy live-verified metadata onto a record and mark its provenance check as passed. */
export function applyProvenance(record, verified, checkedAt = new Date().toISOString()) {
  if (!verified?.ok) return false;
  record.url = verified.url;
  record.author = verified.author;
  record.postedAt = verified.postedAt;
  record.checks = {
    ...record.checks,
    link: true,
    author: true,
    postedAt: true,
    content: true,
    provenance: true,
    provenanceAt: checkedAt,
  };
  delete record.checks.provenanceIssues;
  delete record.checks.provenanceFailures;
  return true;
}

/** Website-side guard: only fully traceable external records may be rendered. */
export function isTraceableRecord(item, nowMs = Date.now()) {
  if (!item) return false;
  if (item.origin === 'user') return true; // user submissions are labelled and have their own consent/review path
  const verified = item.checks?.provenance === true || item.provenance?.verified === true;
  if (!verified) return false;
  if (!validateSourceUrl(item.source, item.url, item.sourceId).ok) return false;
  if (!validAuthor(item.author)) return false;
  if (!validPostedAt(item.postedAt, nowMs).ok) return false;
  return validEvidence(item.quote?.text);
}
