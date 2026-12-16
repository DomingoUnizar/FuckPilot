// DEV Community public API: recent articles for a few AI-coding tags.
import { SOURCES } from '../config.mjs';

const API = 'https://dev.to/api';

const engagement = (article) => {
  const reactions = Number(article.public_reactions_count ?? article.positive_reactions_count) || 0;
  const comments = Number(article.comments_count) || 0;
  return { n: reactions + 2 * comments, reactions, comments };
};

export async function collect(ctx) {
  const since = ctx.cursor?.since || new Date(Date.now() - ctx.maxAgeDays * 86400000).toISOString();
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const sinceMs = bf ? Date.parse(bf.since) : 0;
  const untilMs = bf ? Date.parse(bf.until) : 0;
  // A backfill task is one tag; DEV's public API has no full-text search. `top` covers the sweep's window
  // (capped at the API's 365 days), and posts outside the window are dropped below.
  const tags = bf ? [...(ctx.queries.en || []), ...(ctx.queries.zh || [])].slice(0, 1) : SOURCES.devto.tags;
  const topDays = bf ? Math.min(365, Math.max(1, Math.ceil(ctx.maxAgeDays || 180))) : 0;
  const items = new Map();
  let newest = since;
  for (const tag of tags) {
    const data = await ctx.request(`${API}/articles?tag=${encodeURIComponent(tag)}&per_page=30${bf ? `&top=${topDays}` : ''}`, { gapMs: 1500 });
    for (const article of Array.isArray(data) ? data : []) {
      const posted = article.published_timestamp || article.published_at;
      if (!posted || items.has(article.id)) continue;
      if (bf) {
        const at = Date.parse(posted);
        if (!Number.isFinite(at) || at < sinceMs || at > untilMs) continue;
      } else {
        if (posted <= since) continue;
        if (posted > newest) newest = posted;
      }
      const author = String(article.user?.username || article.user?.name || '').trim();
      if (!author) continue;
      items.set(article.id, {
        source: 'devto',
        sourceId: String(article.id),
        url: article.url,
        title: String(article.title || ''),
        text: String(article.description || ''),
        community: 'dev.to',
        author,
        lang: 'en',
        postedAt: posted,
        engagement: engagement(article),
        links: [],
        partial: true,
      });
    }
  }
  return { items: [...items.values()].slice(0, ctx.perSource), cursor: { since: newest } };
}

export async function enrich(item, ctx) {
  const data = await ctx.request(`${API}/articles/${item.sourceId}`, { gapMs: 1500 });
  return { ...item, url: data?.url || item.url, author: String(data?.user?.username || data?.user?.name || item.author || '').trim(), postedAt: data?.published_timestamp || data?.published_at || item.postedAt, title: String(data?.title || item.title), text: String(data?.body_markdown || item.text).slice(0, 6000), engagement: data ? engagement(data) : item.engagement, partial: false };
}

export async function check(item, ctx) {
  const data = await ctx.request(`${API}/articles/${item.sourceId}`, { gapMs: 1500, okStatuses: [404, 410] });
  if (!data || data.error) return { alive: false };
  return {
    alive: true,
    engagement: engagement(data),
    url: data.url,
    author: String(data.user?.username || data.user?.name || ''),
    postedAt: data.published_timestamp || data.published_at || '',
    title: String(data.title || ''),
    text: String(data.body_markdown || data.description || ''),
  };
}
