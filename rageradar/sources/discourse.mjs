// Discourse forums (Cursor, OpenAI community) through their public JSON search and topic endpoints.
import { SOURCES } from '../config.mjs';
import { htmlToText } from '../util.mjs';

const FORUM_QUERIES = ['deleted my', 'lied', 'fake', 'faked tests', 'wasted', 'reverted my', 'destroyed', 'ignores instructions', 'keeps asking', 'burned tokens', 'overwrote', 'said it was fixed'];
const GAP = 2500; // forums are run by small teams: go slower than the default

export function forSite(id) {
  const { base } = SOURCES[id];
  const host = new URL(base).host;

  async function collect(ctx) {
    const after = (ctx.cursor?.since || new Date(Date.now() - ctx.maxAgeDays * 86400000).toISOString()).slice(0, 10);
    const items = new Map();
    let newest = ctx.cursor?.since || '';
    for (const query of FORUM_QUERIES) {
      const q = ctx.backfill ? `${query} order:likes` : `${query} after:${after} order:latest`;
      const data = await ctx.request(`${base}/search.json?q=${encodeURIComponent(q)}`, { gapMs: GAP });
      const topics = new Map((data?.topics || []).map((topic) => [topic.id, topic]));
      for (const post of data?.posts || []) {
        const topic = topics.get(post.topic_id);
        if (!topic || items.has(topic.id) || topic.archetype !== 'regular') continue;
        if (topic.created_at > newest) newest = topic.created_at;
        items.set(topic.id, {
          source: id,
          sourceId: String(topic.id),
          url: `${base}/t/${topic.slug}/${topic.id}`,
          title: htmlToText(topic.title || topic.fancy_title || ''),
          text: htmlToText(post.blurb || ''),
          community: host,
          lang: 'en',
          postedAt: topic.created_at,
          engagement: { n: (Number(topic.like_count) || 0) + (Number(topic.posts_count) || 0), posts: topic.posts_count, likes: topic.like_count ?? null },
          links: [],
          partial: true,
        });
        if (items.size >= ctx.perSource) break;
      }
      if (items.size >= ctx.perSource) break;
    }
    return { items: [...items.values()], cursor: { since: newest || ctx.cursor?.since || '' } };
  }

  // The search blurb is a fragment around the match; the first post of the topic is the actual story.
  async function enrich(item, ctx) {
    const data = await ctx.request(`${base}/t/${item.sourceId}.json`, { gapMs: GAP });
    const first = data?.post_stream?.posts?.[0];
    const likes = (data?.post_stream?.posts || []).reduce((sum, post) => sum + (Number(post.like_count) || 0), 0);
    return {
      ...item,
      text: first ? htmlToText(first.cooked) : item.text,
      engagement: { ...item.engagement, n: Math.max(item.engagement.n, (Number(data?.posts_count) || 0) + likes + Math.round((Number(data?.views) || 0) / 100)) },
      partial: false,
    };
  }

  async function check(item, ctx) {
    const data = await ctx.request(`${base}/t/${item.sourceId}.json`, { gapMs: GAP, okStatuses: [403, 404, 410] });
    if (!data || data.deleted_at || data.archetype === 'banner') return { alive: false };
    return { alive: true, engagement: { n: Math.max(item.engagement?.n || 0, (Number(data.posts_count) || 0) + (Number(data.like_count) || 0)) } };
  }

  return { collect, enrich, check };
}
