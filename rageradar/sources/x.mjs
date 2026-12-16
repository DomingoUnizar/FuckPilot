// X (Twitter) API v2. Needs X_BEARER_TOKEN.
// Historical backfill uses full-archive search (/2/tweets/search/all), which requires an Enterprise/Academic token;
// incremental runs use recent search (/2/tweets/search/recent, last 7 days). If a token lacks full-archive access
// the backfill task fails with a clear message and is retried/skipped by the backfill state machine.
const API = 'https://api.x.com/2';
const SYNDICATION = 'https://cdn.syndication.twimg.com/tweet-result';

const token = () => process.env.X_BEARER_TOKEN || '';

// Public embed metadata is an official X endpoint and needs no credential. It cannot search,
// but it can verify a known status URL (author, original text and UTC timestamp) without
// falling back to a Grok summary, a search-result page or an unlicensed mirror.
function syndicationToken(id) {
  return ((Number(id) / 1e15) * Math.PI).toString(36).replace(/(0+|\.)/g, '');
}

function syndicationDate(value) {
  const m = String(value || '').match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})$/);
  if (m) {
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
    return Number.isFinite(d.getTime()) ? d.toISOString() : '';
  }
  const ms = Date.parse(String(value || ''));
  return Number.isFinite(ms) ? new Date(ms).toISOString() : '';
}

async function publicCheck(item, ctx) {
  const id = String(item.sourceId || String(item.url || '').match(/status\/(\d+)/)?.[1] || '').trim();
  if (!/^\d+$/.test(id)) return { alive: false };
  let data;
  try {
    data = await ctx.request(`${SYNDICATION}?id=${encodeURIComponent(id)}&lang=en&token=${encodeURIComponent(syndicationToken(id))}`, { headers: { accept: 'application/json' } });
  } catch (error) {
    if (error.status === 404 || error.status === 410) return { alive: false };
    throw error;
  }
  if (!data || data.__typename === 'TweetTombstone') return { alive: false };
  const username = String(data.user?.screen_name || '').trim();
  const text = String(data.text || '');
  const postedAt = syndicationDate(data.created_at);
  if (String(data.id_str || id) !== id || !username || !text || !postedAt) {
    throw new Error('X public embed returned incomplete data');
  }
  return {
    alive: true,
    url: `https://x.com/${username}/status/${id}`,
    author: username,
    postedAt,
    title: '',
    text,
  };
}

async function xGet(ctx, path) {
  const bearer = token();
  if (!bearer) throw new Error('X_BEARER_TOKEN is not configured (full-archive search needs an Enterprise/Academic token)');
  const data = await ctx.request(`${API}/${path}`, { headers: { authorization: `Bearer ${bearer}` } });
  if (!data) throw new Error('X API returned no data');
  return data;
}

const engagementOf = (m = {}) => {
  const likes = Number(m.like_count) || 0;
  const retweets = Number(m.retweet_count) || 0;
  const replies = Number(m.reply_count) || 0;
  const quotes = Number(m.quote_count) || 0;
  const bookmarks = Number(m.bookmark_count) || 0;
  return {
    n: likes + 2 * retweets + replies + quotes + bookmarks,
    likes, retweets, replies, quotes, bookmarks,
    impressions: Number(m.impression_count) || 0,
  };
};

function toRaw(tweet, users, taskLang) {
  const id = String(tweet?.id || '');
  const text = String(tweet.note_tweet?.text || tweet.text || '');
  const postedMs = Date.parse(tweet.created_at || '');
  if (!id || !text || !Number.isFinite(postedMs)) return null;
  // Only the post's own text is used. Search summaries / Grok summaries are never read or substituted for it.
  const username = String(users.get(tweet.author_id)?.username || '').trim();
  if (!username) return null;
  const url = `https://x.com/${username}/status/${id}`;
  const links = [];
  for (const u of tweet.entities?.urls || []) if (u.expanded_url) links.push(u.expanded_url);
  return {
    source: 'x',
    sourceId: id,
    url,
    title: '',
    text,
    community: 'x.com',
    author: username,
    lang: tweet.lang || taskLang || 'en',
    postedAt: new Date(postedMs).toISOString(),
    engagement: engagementOf(tweet.public_metrics),
    links: links.slice(0, 5),
  };
}

export async function collect(ctx) {
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const nowMs = Date.now();
  const sinceMs = bf ? Date.parse(bf.since) : (Date.parse(ctx.cursor?.since || '') || nowMs - ctx.maxAgeDays * 86400000);
  const untilMs = bf ? Date.parse(bf.until) : nowMs;
  const queries = bf
    ? [...(ctx.queries.en || []), ...(ctx.queries.zh || [])].slice(0, 1)
    : [...(ctx.queries.en || []).slice(0, 4), ...(ctx.queries.zh || []).slice(0, 2)];
  const items = new Map();
  let newest = sinceMs;
  let lastError = null;
  for (const query of queries) {
    const taskLang = (ctx.queries.zh || []).includes(query) ? 'zh' : 'en';
    const q = `(${query}) -is:retweet`;
    const params = new URLSearchParams({
      query: q,
      max_results: bf ? '100' : '25',
      'tweet.fields': 'created_at,public_metrics,lang,entities,author_id,note_tweet',
      expansions: 'author_id',
      'user.fields': 'username,name',
    });
    if (bf) {
      params.set('start_time', new Date(sinceMs).toISOString());
      // X requires end_time to be in the past; leave a small safety margin from the sweep start.
      params.set('end_time', new Date(Math.max(sinceMs + 1000, untilMs - 11000)).toISOString());
    } else {
      // Recent search only covers the last 7 days.
      const start = Math.max(sinceMs, nowMs - 7 * 86400000);
      params.set('start_time', new Date(start).toISOString());
    }
    let nextToken = null;
    const maxPages = bf ? 2 : 1;
    for (let page = 0; page < maxPages; page++) {
      const pageParams = new URLSearchParams(params);
      if (nextToken) pageParams.set('next_token', nextToken);
      let data;
      try { data = await xGet(ctx, `tweets/search/${bf ? 'all' : 'recent'}?${pageParams.toString()}`); }
      catch (error) {
        // 403 with no data usually means the token lacks full-archive access; keep the message actionable.
        if (error.status === 403 && bf && page === 0) {
          const e = new Error('X full-archive search was rejected (HTTP 403): the bearer token needs Enterprise/Academic access for six-month history');
          e.status = 403;
          lastError = e;
          break;
        }
        lastError = error;
        break;
      }
      const users = new Map((data.includes?.users || []).map((u) => [u.id, u]));
      for (const tweet of data.data || []) {
        if (items.has(tweet.id)) continue;
        const at = Date.parse(tweet.created_at || '');
        if (bf) {
          if (!Number.isFinite(at) || at < sinceMs - 1000 || at > untilMs + 1000) continue;
        } else if (!Number.isFinite(at) || at <= sinceMs || at > untilMs + 60000) continue;
        const raw = toRaw(tweet, users, taskLang);
        if (!raw) continue;
        items.set(raw.sourceId, raw);
        if (at > newest) newest = at;
      }
      nextToken = data.meta?.next_token || null;
      if (!nextToken || items.size >= ctx.perSource) break;
    }
    if (items.size >= ctx.perSource) break;
  }
  if (!items.size && lastError) throw lastError;
  const list = [...items.values()];
  if (bf) list.sort((a, b) => (b.engagement?.n || 0) - (a.engagement?.n || 0));
  return { items: list.slice(0, ctx.perSource), cursor: { since: new Date(newest).toISOString() } };
}

export async function check(item, ctx) {
  if (!token()) return publicCheck(item, ctx);
  try {
    const params = new URLSearchParams({
      'tweet.fields': 'public_metrics,created_at,author_id,note_tweet',
      expansions: 'author_id',
      'user.fields': 'username,name',
    });
    const data = await xGet(ctx, `tweets/${encodeURIComponent(item.sourceId)}?${params.toString()}`);
    if (!data?.data) return { alive: false };
    const tweet = data.data;
    const user = (data.includes?.users || []).find((u) => u.id === tweet.author_id);
    const username = String(user?.username || '');
    return {
      alive: true,
      engagement: engagementOf(tweet.public_metrics),
      url: username ? `https://x.com/${username}/status/${tweet.id}` : '',
      author: username,
      postedAt: tweet.created_at || '',
      title: '',
      text: String(tweet.note_tweet?.text || tweet.text || ''),
    };
  } catch (error) {
    if (error.status === 404 || error.status === 410) return { alive: false };
    throw error;
  }
}