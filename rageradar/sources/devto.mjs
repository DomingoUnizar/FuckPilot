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
  const items = new Map();
  let newest = since;
  for (const tag of SOURCES.devto.tags) {
    const data = await ctx.request(`${API}/articles?tag=${encodeURIComponent(tag)}&per_page=30${ctx.backfill ? '&top=365' : ''}`, { gapMs: 1500 });
    for (const article of Array.isArray(data) ? data : []) {
      const posted = article.published_timestamp || article.published_at;
      if (!posted || (!ctx.backfill && posted <= since) || items.has(article.id)) continue;
      if (posted > newest) newest = posted;
      items.set(article.id, {
        source: 'devto',
        sourceId: String(article.id),
        url: article.url,
        title: String(article.title || ''),
        text: String(article.description || ''),
        community: 'dev.to',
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
  return { ...item, text: String(data?.body_markdown || item.text).slice(0, 6000), engagement: data ? engagement(data) : item.engagement, partial: false };
}

export async function check(item, ctx) {
  const data = await ctx.request(`${API}/articles/${item.sourceId}`, { gapMs: 1500, okStatuses: [404, 410] });
  if (!data || data.error) return { alive: false };
  return { alive: true, engagement: engagement(data) };
}
