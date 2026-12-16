// Reddit search through the official OAuth API (application-only client_credentials flow).
// Needs REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET from a free Reddit app (https://www.reddit.com/prefs/apps).
// Public read-only access works with client_credentials; no user password is stored.
import { hasCjk, htmlToText } from '../util.mjs';

const AUTH = 'https://www.reddit.com/api/v1/access_token';
const API = 'https://oauth.reddit.com';
let tokenCache = { key: '', token: '', exp: 0 };

/** Tests can clear the in-process token cache. */
export function resetCache() {
  tokenCache = { key: '', token: '', exp: 0 };
}

const userAgent = () => process.env.REDDIT_USER_AGENT || 'RageRadar/1.0 (+https://fuckpilot.todomingo.company/rage/)';

async function getToken(ctx) {
  const id = process.env.REDDIT_CLIENT_ID || '';
  const secret = process.env.REDDIT_CLIENT_SECRET || '';
  if (!id || !secret) throw new Error('REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET are not configured');
  const key = `${id}:${secret}`;
  if (tokenCache.key === key && tokenCache.token && Date.now() < tokenCache.exp - 60000) return tokenCache.token;
  const data = await ctx.request(AUTH, {
    method: 'POST',
    as: 'json',
    headers: {
      authorization: `Basic ${Buffer.from(key).toString('base64')}`,
      'content-type': 'application/x-www-form-urlencoded',
      'user-agent': userAgent(),
    },
    body: 'grant_type=client_credentials',
  });
  if (!data?.access_token) throw new Error('Reddit OAuth token response was empty');
  const expires = Number(data.expires_in) || 3600;
  tokenCache = { key, token: data.access_token, exp: Date.now() + expires * 1000 };
  return data.access_token;
}

/** Shared authenticated GET; token is fetched once per collect/check call so a bad credential fails fast. */
const authedGet = async (ctx, token, path) => {
  const data = await ctx.request(`${API}${path}`, {
    headers: { authorization: `Bearer ${token}`, 'user-agent': userAgent() },
  });
  if (!data) throw new Error('Reddit API returned no data');
  return data;
};

const engagementOf = (post) => {
  const score = Number(post.score) || 0;
  const comments = Number(post.num_comments) || 0;
  const awards = Number(post.total_awards_received) || 0;
  return { n: Math.max(0, score) + 2 * comments + awards, score, comments, awards };
};

function toRaw(post, lang) {
  const title = String(post.title || '');
  const text = htmlToText(post.selftext || '');
  if (!title && !text) return null;
  const at = (Number(post.created_utc) || 0) * 1000;
  if (!Number.isFinite(at) || at <= 0) return null;
  const id = String(post.id || '');
  if (!post.permalink) return null;
  const permalink = new URL(post.permalink, 'https://www.reddit.com').href;
  const author = String(post.author || '').trim();
  if (!author) return null;
  const sub = post.subreddit || '';
  const links = [];
  if (post.url && !String(post.url).includes('reddit.com')) links.push(post.url);
  return {
    source: 'reddit',
    sourceId: id,
    url: permalink,
    title,
    text,
    community: sub ? `reddit.com/r/${sub}` : 'reddit.com',
    author,
    lang: hasCjk(`${title}\n${text}`) ? 'zh' : lang,
    postedAt: new Date(at).toISOString(),
    engagement: engagementOf(post),
    links: links.slice(0, 5),
  };
}

export async function collect(ctx) {
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const sinceMs = bf ? Date.parse(bf.since) : (Date.parse(ctx.cursor?.since || '') || Date.now() - ctx.maxAgeDays * 86400000);
  const untilMs = bf ? Date.parse(bf.until) : Date.now();
  const queries = bf
    ? [...(ctx.queries.en || []), ...(ctx.queries.zh || [])].slice(0, 1)
    : (ctx.queries.en || []).slice(0, 8);
  const items = new Map();
  let newest = sinceMs;
  let lastError = null;
  const token = await getToken(ctx);
  for (const query of queries) {
    const params = new URLSearchParams({ q: query, limit: '100', raw_json: '1', type: 'link' });
    if (bf) { params.set('sort', 'top'); params.set('t', 'year'); }
    else { params.set('sort', 'new'); params.set('t', 'month'); }
    let data;
    try { data = await authedGet(ctx, token, `/search?${params.toString()}`); } catch (error) { lastError = error; continue; }
    const taskLang = (ctx.queries.zh || []).includes(query) ? 'zh' : 'en';
    for (const child of data?.data?.children || []) {
      if (child?.kind !== 't3' || !child.data) continue;
      const post = child.data;
      if (post.stickied || post.removed_by_category || post.author === '[deleted]') continue;
      if (items.has(post.id)) continue;
      const at = (Number(post.created_utc) || 0) * 1000;
      if (bf) {
        if (!Number.isFinite(at) || at < sinceMs || at > untilMs) continue;
      } else if (at <= sinceMs || at > untilMs + 60000) continue;
      const raw = toRaw(post, bf ? taskLang : (hasCjk(`${post.title || ''} ${post.selftext || ''}`) ? 'zh' : 'en'));
      if (!raw) continue;
      items.set(raw.sourceId, raw);
      if (at > newest) newest = at;
      if (items.size >= ctx.perSource) break;
    }
    if (items.size >= ctx.perSource) break;
  }
  if (!items.size && lastError) throw lastError;
  return { items: [...items.values()], cursor: { since: new Date(newest).toISOString() } };
}

export async function check(item, ctx) {
  const token = await getToken(ctx);
  try {
    const data = await authedGet(ctx, token, `/api/info?id=t3_${encodeURIComponent(item.sourceId)}&raw_json=1`);
    const post = data?.data?.children?.[0]?.data;
    if (!post || post.removed_by_category || post.author === '[deleted]') return { alive: false };
    return {
      alive: true,
      engagement: engagementOf(post),
      url: post.permalink ? new URL(post.permalink, 'https://www.reddit.com').href : '',
      author: String(post.author || ''),
      postedAt: new Date((Number(post.created_utc) || 0) * 1000).toISOString(),
      title: String(post.title || ''),
      text: htmlToText(post.selftext || ''),
    };
  } catch (error) {
    if (error.status === 404 || error.status === 410) return { alive: false };
    throw error;
  }
}