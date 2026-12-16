// Bluesky via the public AppView (no account needed for search and post lookups).
const API = 'https://api.bsky.app/xrpc';

const engagement = (post) => {
  const likes = Number(post.likeCount) || 0;
  const reposts = Number(post.repostCount) || 0;
  const replies = Number(post.replyCount) || 0;
  const quotes = Number(post.quoteCount) || 0;
  return { n: likes + 2 * reposts + replies + quotes, likes, reposts, replies };
};

const postUrl = (post) => `https://bsky.app/profile/${post.author.handle}/post/${post.uri.split('/').pop()}`;

export async function collect(ctx) {
  const since = ctx.cursor?.since || new Date(Date.now() - ctx.maxAgeDays * 86400000).toISOString();
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const sinceMs = bf ? Date.parse(bf.since) : 0;
  const untilMs = bf ? Date.parse(bf.until) : 0;
  const items = new Map();
  let newest = since;
  // Backfill tasks carry a single query in en or zh; incremental runs use the discovery queries.
  const queries = bf ? [...ctx.queries.en, ...ctx.queries.zh].slice(0, 1) : [...ctx.queries.en.slice(0, 14), ...ctx.queries.zh.slice(0, 4)];
  for (const query of queries) {
    const data = await ctx.request(bf
      ? `${API}/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}&sort=top&limit=25&since=${encodeURIComponent(bf.since)}&until=${encodeURIComponent(bf.until)}`
      : `${API}/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}&sort=latest&limit=25&since=${encodeURIComponent(since)}`);
    for (const post of data?.posts || []) {
      if (items.has(post.uri)) continue;
      const record = post.record || {};
      if (bf) {
        const at = Date.parse(record.createdAt || post.indexedAt);
        if (!Number.isFinite(at) || at < sinceMs || at > untilMs) continue;
      } else if (record.createdAt > newest) newest = record.createdAt;
      const links = [];
      const external = post.embed?.external?.uri || record.embed?.external?.uri;
      if (external) links.push(external);
      for (const facet of record.facets || []) for (const f of facet.features || []) if (f.uri) links.push(f.uri);
      const author = String(post.author?.handle || '').trim();
      if (!author) continue;
      items.set(post.uri, {
        source: 'bluesky',
        sourceId: post.uri,
        url: postUrl(post),
        title: '',
        text: String(record.text || ''),
        community: 'bsky.app',
        author,
        lang: (record.langs || [])[0] || '',
        postedAt: record.createdAt || post.indexedAt,
        engagement: engagement(post),
        links,
      });
      if (items.size >= ctx.perSource) break;
    }
    if (items.size >= ctx.perSource) break;
  }
  return { items: [...items.values()], cursor: { since: newest } };
}

export async function check(item, ctx) {
  const data = await ctx.request(`${API}/app.bsky.feed.getPosts?uris=${encodeURIComponent(item.sourceId)}`);
  const post = data?.posts?.[0];
  if (!post) return { alive: false };
  return {
    alive: true,
    engagement: engagement(post),
    url: postUrl(post),
    author: String(post.author?.handle || ''),
    postedAt: post.record?.createdAt || post.indexedAt || '',
    title: '',
    text: String(post.record?.text || ''),
  };
}
