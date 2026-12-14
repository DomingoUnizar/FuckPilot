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
  const items = new Map();
  let newest = since;
  const queries = [...ctx.queries.en.slice(0, 14), ...ctx.queries.zh.slice(0, 4)];
  for (const query of queries) {
    const data = await ctx.request(ctx.backfill
      ? `${API}/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}&sort=top&limit=25`
      : `${API}/app.bsky.feed.searchPosts?q=${encodeURIComponent(query)}&sort=latest&limit=25&since=${encodeURIComponent(since)}`);
    for (const post of data?.posts || []) {
      if (items.has(post.uri)) continue;
      const record = post.record || {};
      if (record.createdAt > newest) newest = record.createdAt;
      const links = [];
      const external = post.embed?.external?.uri || record.embed?.external?.uri;
      if (external) links.push(external);
      for (const facet of record.facets || []) for (const f of facet.features || []) if (f.uri) links.push(f.uri);
      items.set(post.uri, {
        source: 'bluesky',
        sourceId: post.uri,
        url: postUrl(post),
        title: '',
        text: String(record.text || ''),
        community: 'bsky.app',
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
  return { alive: true, engagement: engagement(post) };
}
