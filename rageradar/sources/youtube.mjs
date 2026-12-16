// YouTube Data API v3 (official). Needs YOUTUBE_API_KEY (free key, 10,000 quota units/day).
// search.list costs 100 units per query, videos.list 1 unit per call (up to 50 ids); a backfill task costs 101 units.
// The key is only put in the request URL, never in thrown error messages (so it cannot leak into public run logs).
import { hasCjk } from '../util.mjs';

const API = 'https://www.googleapis.com/youtube/v3';

async function ytGet(ctx, path) {
  const key = process.env.YOUTUBE_API_KEY || '';
  if (!key) throw new Error('YOUTUBE_API_KEY is not configured');
  const url = `${API}/${path}${path.includes('?') ? '&' : '?'}key=${encodeURIComponent(key)}`;
  try {
    const data = await ctx.request(url);
    if (!data) throw new Error('empty response');
    return data;
  } catch (error) {
    const out = new Error(`YouTube API request failed${error.status ? ` (HTTP ${error.status})` : ''} for ${path.split('?')[0]}`);
    out.status = error.status;
    throw out;
  }
}

const engagementOf = (stat) => {
  const views = Number(stat?.viewCount) || 0;
  const likes = Number(stat?.likeCount) || 0;
  const comments = Number(stat?.commentCount) || 0;
  return { n: views + 2 * likes + comments, views, likes, comments };
};

function langOf(snippet, taskLang, text) {
  const code = String(snippet?.defaultAudioLanguage || snippet?.defaultLanguage || '').toLowerCase();
  if (code.startsWith('zh') || (hasCjk(text) && taskLang === 'zh')) return 'zh';
  if (code.startsWith('es') || (taskLang === 'es' && !hasCjk(text))) return 'es';
  return taskLang === 'zh' && hasCjk(text) ? 'zh' : 'en';
}

function toRaw(searchItem, video, taskLang) {
  const id = searchItem?.id?.videoId || video?.id;
  if (!id || !video) return null;
  const s = video.snippet || searchItem.snippet || {};
  const title = String(s.title || '').trim();
  const desc = String(s.description || '').trim();
  const text = [title, desc].filter(Boolean).join('\n');
  const postedAt = s.publishedAt || searchItem.snippet?.publishedAt;
  const postedMs = Date.parse(postedAt);
  if (!title || !Number.isFinite(postedMs)) return null;
  return {
    source: 'youtube',
    sourceId: id,
    url: `https://www.youtube.com/watch?v=${id}`,
    title,
    text,
    community: 'youtube.com',
    author: String(s.channelTitle || '').trim(),
    lang: langOf(s, taskLang, text),
    postedAt: new Date(postedMs).toISOString(),
    engagement: engagementOf(video.statistics),
    links: [],
  };
}

async function search(ctx, query, { sinceMs, untilMs, order, maxResults, taskLang }) {
  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    maxResults: String(maxResults),
    order,
    q: query,
    publishedAfter: new Date(sinceMs).toISOString(),
  });
  if (Number.isFinite(untilMs)) params.set('publishedBefore', new Date(untilMs).toISOString());
  const list = await ytGet(ctx, `search?${params.toString()}`);
  const rows = (list.items || []).filter((it) => it?.id?.videoId);
  if (!rows.length) return [];
  const ids = rows.map((it) => it.id.videoId);
  const details = await ytGet(ctx, `videos?part=statistics,contentDetails,snippet,status&id=${ids.map(encodeURIComponent).join(',')}`);
  const byId = new Map((details.items || []).map((v) => [v.id, v]));
  return rows.map((it) => ({ search: it, video: byId.get(it.id.videoId) }))
    .filter(({ video }) => video && video.status?.privacyStatus === 'public')
    .map(({ search: s, video }) => toRaw(s, video, taskLang))
    .filter(Boolean);
}

export async function collect(ctx) {
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const sinceMs = bf ? Date.parse(bf.since) : (Date.parse(ctx.cursor?.since || '') || Date.now() - ctx.maxAgeDays * 86400000);
  const untilMs = bf ? Date.parse(bf.until) : Date.now();
  const queries = bf
    ? [...(ctx.queries.en || []), ...(ctx.queries.zh || [])].slice(0, 1).map((q) => ({ q, lang: (ctx.queries.zh || []).includes(q) ? 'zh' : 'en' }))
    : [
      ...(ctx.queries.en || []).slice(0, 4).map((q) => ({ q, lang: 'en' })),
      ...(ctx.queries.zh || []).slice(0, 2).map((q) => ({ q, lang: 'zh' })),
    ];
  const items = new Map();
  let newest = sinceMs;
  let lastError = null;
  for (const { q, lang } of queries) {
    let got;
    try {
      got = await search(ctx, q, { sinceMs, untilMs: bf ? untilMs : undefined, order: bf ? 'viewCount' : 'date', maxResults: bf ? 50 : 25, taskLang: lang });
    } catch (error) { lastError = error; continue; }
    for (const raw of got) {
      if (items.has(raw.sourceId)) continue;
      const at = Date.parse(raw.postedAt);
      if (bf) {
        if (at < sinceMs - 1000 || at > untilMs + 1000) continue;
      } else if (at <= sinceMs || at > untilMs + 60000) continue;
      items.set(raw.sourceId, raw);
      if (at > newest) newest = at;
    }
    if (items.size >= ctx.perSource) break;
  }
  if (!items.size && lastError) throw lastError;
  const list = [...items.values()];
  if (bf) list.sort((a, b) => (b.engagement?.n || 0) - (a.engagement?.n || 0));
  return { items: list.slice(0, ctx.perSource), cursor: { since: new Date(newest).toISOString() } };
}

export async function check(item, ctx) {
  try {
    const data = await ytGet(ctx, `videos?part=statistics,status,snippet&id=${encodeURIComponent(item.sourceId)}`);
    const video = data?.items?.[0];
    if (!video || video.status?.privacyStatus !== 'public') return { alive: false };
    const s = video.snippet || {};
    return {
      alive: true,
      engagement: engagementOf(video.statistics),
      url: `https://www.youtube.com/watch?v=${video.id}`,
      author: String(s.channelTitle || ''),
      postedAt: s.publishedAt || '',
      title: String(s.title || ''),
      text: [String(s.title || '').trim(), String(s.description || '').trim()].filter(Boolean).join('\n'),
    };
  } catch (error) {
    if (error.status === 404 || error.status === 410) return { alive: false };
    throw error;
  }
}