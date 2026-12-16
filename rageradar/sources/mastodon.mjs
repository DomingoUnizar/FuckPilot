// Mastodon public hashtag timelines (mastodon.social, which federates most of the fediverse's tagged posts).
import { SOURCES } from '../config.mjs';
import { htmlToText } from '../util.mjs';

const { base, tags } = SOURCES.mastodon;

const engagement = (status) => {
  const favs = Number(status.favourites_count) || 0;
  const boosts = Number(status.reblogs_count) || 0;
  const replies = Number(status.replies_count) || 0;
  return { n: favs + 2 * boosts + replies, favs, boosts, replies };
};

export async function collect(ctx) {
  const sinceIds = { ...(ctx.cursor?.sinceIds || {}) };
  const items = new Map();
  for (const tag of tags) {
    const since = sinceIds[tag] ? `&since_id=${sinceIds[tag]}` : '';
    const data = await ctx.request(`${base}/api/v1/timelines/tag/${encodeURIComponent(tag)}?limit=40${since}`, { gapMs: 1500 });
    for (const status of Array.isArray(data) ? data : []) {
      if (!sinceIds[tag] || BigInt(status.id) > BigInt(sinceIds[tag])) sinceIds[tag] = status.id;
      if (status.reblog || status.sensitive || status.visibility !== 'public' || items.has(status.uri)) continue;
      const author = String(status.account?.acct || status.account?.username || '').trim();
      if (!author || !status.url) continue;
      items.set(status.uri, {
        source: 'mastodon',
        sourceId: status.id,
        url: status.url,
        title: '',
        text: htmlToText(status.content),
        community: (status.account?.acct || '').split('@')[1] || new URL(base).host,
        author,
        lang: status.language || '',
        postedAt: status.created_at,
        engagement: engagement(status),
        links: status.card?.url ? [status.card.url] : [],
      });
    }
  }
  return { items: [...items.values()].slice(0, ctx.perSource * 2), cursor: { sinceIds } };
}

export async function check(item, ctx) {
  const data = await ctx.request(`${base}/api/v1/statuses/${item.sourceId}`, { gapMs: 1500, okStatuses: [404, 410] });
  if (!data || data.error) return { alive: false };
  return {
    alive: true,
    engagement: engagement(data),
    url: data.url || data.uri || '',
    author: String(data.account?.acct || data.account?.username || ''),
    postedAt: data.created_at || '',
    title: '',
    text: htmlToText(data.content || ''),
  };
}
