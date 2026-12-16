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
    const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
    const sinceMs = bf ? Date.parse(bf.since) : 0;
    const untilMs = bf ? Date.parse(bf.until) : 0;
    const queries = bf ? [...(ctx.queries.en || []), ...(ctx.queries.zh || [])].slice(0, 1) : FORUM_QUERIES;
    const items = new Map();
    let newest = ctx.cursor?.since || '';
    for (const query of queries) {
      // Backfill: one task query inside the sweep's date window, ordered by likes so the most-discussed topics
      // come first.
      const q = bf
        ? `${query} after:${String(bf.since).slice(0, 10)} before:${String(bf.until).slice(0, 10)} order:likes`
        : `${query} after:${after} order:latest`;
      const data = await ctx.request(`${base}/search.json?q=${encodeURIComponent(q)}`, { gapMs: GAP });
      const topics = new Map((data?.topics || []).map((topic) => [topic.id, topic]));
      for (const post of data?.posts || []) {
        const topic = topics.get(post.topic_id);
        if (!topic || items.has(topic.id) || topic.archetype !== 'regular') continue;
        const author = String(post.username || post.display_username || topic.posters?.find((p) => p.user)?.user?.username || '').trim();
        if (bf) {
          const at = Date.parse(topic.created_at);
          if (!Number.isFinite(at) || at < sinceMs || at > untilMs) continue;
        } else if (topic.created_at > newest) newest = topic.created_at;
        items.set(topic.id, {
          source: id,
          sourceId: String(topic.id),
          url: `${base}/t/${topic.slug}/${topic.id}`,
          title: htmlToText(topic.title || topic.fancy_title || ''),
          text: htmlToText(post.blurb || ''),
          community: host,
          author,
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
      url: data?.slug && data?.id ? `${base}/t/${data.slug}/${data.id}` : item.url,
      author: String(first?.username || first?.display_username || item.author || '').trim(),
      postedAt: first?.created_at || item.postedAt,
      text: first ? htmlToText(first.cooked) : item.text,
      engagement: { ...item.engagement, n: Math.max(item.engagement.n, (Number(data?.posts_count) || 0) + likes + Math.round((Number(data?.views) || 0) / 100)) },
      partial: false,
    };
  }

  async function check(item, ctx) {
    // Only 404/410 are definitive removal. 403 is commonly a temporary WAF/rate-limit response and must throw,
    // never look like a deleted topic during provenance re-checks.
    const data = await ctx.request(`${base}/t/${item.sourceId}.json`, { gapMs: GAP, okStatuses: [404, 410] });
    if (!data || data.deleted_at || data.archetype === 'banner') return { alive: false };
    const first = data?.post_stream?.posts?.[0];
    return {
      alive: true,
      engagement: { n: Math.max(item.engagement?.n || 0, (Number(data.posts_count) || 0) + (Number(data.like_count) || 0)) },
      url: data?.slug && data?.id ? `${base}/t/${data.slug}/${data.id}` : item.url,
      author: String(first?.username || first?.display_username || data?.posters?.[0]?.user?.username || ''),
      postedAt: first?.created_at || data.created_at || '',
      title: htmlToText(data.title || ''),
      text: htmlToText(first?.cooked || ''),
    };
  }

  return { collect, enrich, check };
}
