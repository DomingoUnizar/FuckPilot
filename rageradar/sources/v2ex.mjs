// V2EX public API v1: latest topics of relevant nodes plus the hot list (no search endpoint without a token).
import { SOURCES } from '../config.mjs';

const API = 'https://www.v2ex.com/api';

const toItem = (topic) => ({
  source: 'v2ex',
  sourceId: String(topic.id),
  url: `https://www.v2ex.com/t/${topic.id}`,
  title: String(topic.title || ''),
  text: String(topic.content || ''),
  community: `v2ex.com/go/${topic.node?.name || ''}`,
  author: String(topic.member?.username || '').trim(),
  lang: 'zh',
  postedAt: new Date((Number(topic.created) || 0) * 1000).toISOString(),
  engagement: { n: Number(topic.replies) || 0, replies: Number(topic.replies) || 0 },
  links: [],
});

export async function collect(ctx) {
  const items = new Map();
  const seenMax = Number(ctx.cursor?.maxId) || 0;
  let maxId = seenMax;
  const lists = [`${API}/topics/hot.json`, ...SOURCES.v2ex.nodes.map((node) => `${API}/topics/show.json?node_name=${node}`)];
  for (const url of lists) {
    const data = await ctx.request(url, { gapMs: 2000 });
    for (const topic of Array.isArray(data) ? data : []) {
      maxId = Math.max(maxId, Number(topic.id) || 0);
      if (items.has(topic.id)) continue;
      items.set(topic.id, toItem(topic));
    }
  }
  return { items: [...items.values()].slice(0, ctx.perSource * 2), cursor: { maxId } };
}

export async function check(item, ctx) {
  const data = await ctx.request(`${API}/topics/show.json?id=${item.sourceId}`, { gapMs: 2000 });
  const topic = Array.isArray(data) ? data[0] : null;
  if (!topic) return { alive: false };
  return {
    alive: true,
    engagement: { n: Number(topic.replies) || 0 },
    url: `https://www.v2ex.com/t/${topic.id}`,
    author: String(topic.member?.username || ''),
    postedAt: new Date((Number(topic.created) || 0) * 1000).toISOString(),
    title: String(topic.title || ''),
    text: String(topic.content || ''),
  };
}
