// Hacker News via the Algolia search API (stories and comments), liveness via the official Firebase API.
import { htmlToText } from '../util.mjs';

const API = 'https://hn.algolia.com/api/v1/search_by_date';

export async function collect(ctx) {
  const since = Number(ctx.cursor?.since) || Math.floor(Date.now() / 1000) - ctx.maxAgeDays * 86400;
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const items = new Map();
  let newest = since;
  for (const query of ctx.queries.en) {
    // Backfill: the most relevant posts of the query inside the sweep's date window (Algolia `search` ranks by
    // relevance and points), not the newest ones.
    const url = bf
      ? `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(query)}&tags=(story,comment)&numericFilters=created_at_i>=${Math.floor(Date.parse(bf.since) / 1000)},created_at_i<=${Math.floor(Date.parse(bf.until) / 1000)}&hitsPerPage=30`
      : `${API}?query=${encodeURIComponent(query)}&tags=(story,comment)&numericFilters=created_at_i>${since}&hitsPerPage=20`;
    const data = await ctx.request(url);
    for (const hit of data?.hits || []) {
      if (items.has(hit.objectID)) continue;
      const isStory = (hit._tags || []).includes('story');
      const text = htmlToText(isStory ? hit.story_text || '' : hit.comment_text || '');
      const author = String(hit.author || '').trim();
      if (!author) continue;
      newest = Math.max(newest, Number(hit.created_at_i) || 0);
      items.set(hit.objectID, {
        source: 'hn',
        sourceId: String(hit.objectID),
        url: `https://news.ycombinator.com/item?id=${hit.objectID}`,
        title: isStory ? hit.title || '' : hit.story_title ? `Re: ${hit.story_title}` : '',
        text,
        community: 'news.ycombinator.com',
        author,
        lang: 'en',
        postedAt: hit.created_at,
        engagement: { n: (Number(hit.points) || 0) + (Number(hit.num_comments) || 0), points: hit.points ?? null, comments: hit.num_comments ?? null },
        links: [hit.url, hit.story_url].filter(Boolean),
      });
      if (items.size >= ctx.perSource) break;
    }
    if (items.size >= ctx.perSource) break;
  }
  return { items: [...items.values()], cursor: { since: newest } };
}

export async function check(item, ctx) {
  const data = await ctx.request(`https://hacker-news.firebaseio.com/v0/item/${item.sourceId}.json`);
  if (!data || data.deleted || data.dead) return { alive: false };
  const n = (Number(data.score) || 0) + (Number(data.descendants) || 0) + (Array.isArray(data.kids) ? data.kids.length : 0);
  return {
    alive: true,
    engagement: { n: Math.max(n, item.engagement?.n || 0) },
    url: `https://news.ycombinator.com/item?id=${data.id}`,
    author: String(data.by || ''),
    postedAt: data.time ? new Date(Number(data.time) * 1000).toISOString() : '',
    title: String(data.title || ''),
    text: htmlToText(data.text || ''),
  };
}
