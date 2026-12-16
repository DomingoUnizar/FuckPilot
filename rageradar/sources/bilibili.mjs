// Bilibili public search HTML + public video view API.
// Search cards give title, author, date and play count; candidates are enriched in a small batch through
// /x/web-interface/view with an anonymous buvid cookie (from the public fingerprint endpoint) to get the exact
// publish time, description and current statistics. No login or API key is required.
import { htmlToText } from '../util.mjs';

const SEARCH = 'https://search.bilibili.com/all';
const API = 'https://api.bilibili.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const INCR_QUERIES = ['Claude Code 删库', 'Claude Code 吐槽', 'Cursor 删库', 'Cursor 吐槽', 'AI 编程 实测 失败', 'vibecoding 翻车'];
const ENRICH_BACKFILL = 12;
const ENRICH_INCREMENTAL = 4;
const AGENT_RE = /claude(?:\s*code)?|cursor|codex|copilot|gemini(?:\s*cli)?|windsurf|trae|通义灵码|文心快码|marscode|codebuddy|kimi\s*编程|devin|replit|lovable|bolt\.?new|v0|cline|roo\s*code|aider|augment|amazon\s*q|ai\s*编程|ai编程|ai\s*写代码|ai写代码|ai\s*写\s*代码|ai\s*agent|ai智能体|ai\s*智能体|编程智能体|coding\s*agent|智能编码|ai\s*助手/i;
const FAILURE_RE = /翻车|破防|吐槽|踩坑|踩雷|实测.{0,8}失败|失败|崩溃|删库|删文件|删代码|代码被删|删了|删掉|改坏|越改越坏|越修越坏|乱改|瞎改|自作主张|无视指令|不听指令|嘴硬|烧钱|烧掉|烧额度|扣费|乱扣|智商税|降智|糊弄|假装|假装修|编造|撒谎|气死|事故|变砖|清空|覆盖|回收|失灵|血压升高/i;
const NOISE_RE = /教程|入门|零基础|怎么安装|如何安装|安装教程|配置教程|保姆级|从零开始|新手|学习路线|课程|培训|广告|推广|优惠|折扣|低至|\d+(?:\.\d+)?\s*折|代充|代购|购买|下单|限时|特价|订阅|官方正版|不封号|封号|防封|解封|接码|登录验证|推荐渠道|上车|渠道|避坑|退款|白嫖|安装包|无降质|余额永久|按量计费|账号|充值|返现|抽奖|新闻|资讯|快讯|日报|周报|盘点|评测|对比|排行|榜单|合集|直播回放|搬运|字幕组|爆火|网红|吃瓜|干货|公开课|如何使用|怎样使用|怎么使用|使用技巧|怎么用|稳定使用|使用指南|手机端/i;

/** Bilibili search is noisy: require a coding-agent subject, a concrete failure/rant signal, and reject ads/news/tutorials. */
export function isRelevantBilibili(text) {
  const s = String(text ?? '');
  if (!s.trim() || NOISE_RE.test(s)) return false;
  return AGENT_RE.test(s) && FAILURE_RE.test(s);
}

export function relevanceScore(text) {
  const s = String(text ?? '');
  if (NOISE_RE.test(s)) return -1;
  let score = 0;
  if (AGENT_RE.test(s)) score += 2;
  if (FAILURE_RE.test(s)) score += 2;
  if (/删库|删文件|删代码|改坏|越改越坏|实测.{0,8}失败/.test(s)) score += 1;
  return score;
}
let cookieCache = { at: 0, cookie: '' };

/** Tests can clear the short-lived anonymous cookie cache. */
export function resetCache() {
  cookieCache = { at: 0, cookie: '' };
}

const headers = (cookie = '', referer = 'https://www.bilibili.com/') => ({
  'user-agent': UA,
  'accept-language': 'zh-CN,zh;q=0.9',
  referer,
  ...(cookie ? { cookie } : {}),
});

async function getCookie(ctx) {
  if (cookieCache.cookie && Date.now() - cookieCache.at < 30 * 60 * 1000) return cookieCache.cookie;
  const data = await ctx.request(`${API}/x/frontend/finger/spi`, { headers: headers(), okStatuses: [412] });
  const b3 = data?.data?.b_3;
  if (!b3) throw new Error('bilibili fingerprint endpoint returned no buvid');
  const cookie = `buvid3=${b3}${data.data.b_4 ? `; buvid4=${data.data.b_4}` : ''}`;
  cookieCache = { at: Date.now(), cookie };
  return cookie;
}

export function parseCount(text) {
  const s = String(text ?? '').replace(/,/g, '').trim();
  const m = s.match(/([\d.]+)\s*(亿|万)?/);
  if (!m) return 0;
  const mult = m[2] === '亿' ? 1e8 : m[2] === '万' ? 1e4 : 1;
  return Math.round(parseFloat(m[1]) * mult);
}

export function parseCardDate(text, nowMs = Date.now()) {
  const s = String(text ?? '').replace(/^[·\s]+/, '').trim();
  if (!s) return NaN;
  const full = s.match(/(\d{4})年(\d{1,2})月(\d{1,2})日/);
  if (full) return Date.UTC(+full[1], +full[2] - 1, +full[3], 12);
  const iso = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (iso) return Date.UTC(+iso[1], +iso[2] - 1, +iso[3], 12);
  const md = s.match(/(\d{1,2})月(\d{1,2})日/);
  if (md) {
    const year = new Date(nowMs).getUTCFullYear();
    let ms = Date.UTC(year, +md[1] - 1, +md[2], 12);
    if (ms > nowMs + 2 * 86400000) ms = Date.UTC(year - 1, +md[1] - 1, +md[2], 12);
    return ms;
  }
  if (s.includes('今天') || s.includes('刚刚')) return nowMs;
  if (s.includes('昨天')) return nowMs - 86400000;
  if (s.includes('前天')) return nowMs - 2 * 86400000;
  return NaN;
}

/** Parse the server-rendered search result cards (there is no JSON API call involved). */
export function parseSearchHtml(html, nowMs = Date.now()) {
  const out = [];
  const seen = new Set();
  for (const card of String(html ?? '').split('<div class="col_3').slice(1)) {
    if (!card.includes('bili-video-card__wrap')) continue;
    const bvid = card.match(/\/video\/(BV[0-9A-Za-z]{10})/)?.[1];
    if (!bvid || seen.has(bvid)) continue;
    const titleAttr = card.match(/<h3[^>]*bili-video-card__info--tit[^>]*title="([^"]*)"/)?.[1];
    const title = titleAttr ? htmlToText(titleAttr) : htmlToText(card.match(/bili-video-card__info--tit[^>]*>([\s\S]*?)<\/h3>/)?.[1] || '');
    if (!title) continue;
    const author = htmlToText(card.match(/bili-video-card__info--author[^>]*>([\s\S]*?)<\/span>/)?.[1] || '');
    const dateText = htmlToText(card.match(/bili-video-card__info--date[^>]*>([\s\S]*?)<\/span>/)?.[1] || '').replace(/^[·\s]+/, '');
    const playText = card.match(/bili-video-card__stats--item[\s\S]*?<span[^>]*>([^<]+)<\/span>/)?.[1] || '';
    const duration = card.match(/bili-video-card__stats__duration[^>]*>([^<]+)/)?.[1]?.trim() || '';
    seen.add(bvid);
    out.push({ bvid, title, author, dateText, publishedMs: parseCardDate(dateText, nowMs), plays: parseCount(playText), duration });
  }
  return out;
}

function engagementOf(data) {
  const s = data.stat || {};
  const views = Number(s.view) || 0;
  const likes = Number(s.like) || 0;
  const shares = Number(s.share) || 0;
  const comments = Number(s.reply ?? s.danmaku) || 0;
  return {
    n: views + 2 * likes + 2 * shares + comments,
    views,
    likes,
    comments,
    coins: Number(s.coin) || 0,
    favorites: Number(s.favorite) || 0,
    shares,
  };
}

async function fetchView(bvid, ctx) {
  const cookie = await getCookie(ctx);
  const data = await ctx.request(`${API}/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, { headers: headers(cookie) });
  if (!data) throw new Error(`bilibili view request failed for ${bvid}`);
  if (data.code !== 0 || !data.data) {
    const error = new Error(`bilibili view ${bvid}: code ${data.code} ${data.message || ''}`.trim());
    error.code = data.code;
    throw error;
  }
  return data.data;
}

function toRaw(data) {
  const title = htmlToText(data.title || '');
  const desc = htmlToText(data.desc || '');
  const text = [title, desc && desc !== '-' ? desc : ''].filter(Boolean).join('\n');
  const postedMs = (Number(data.pubdate) || 0) * 1000;
  const bvid = String(data.bvid || '');
  if (!bvid || !title || !Number.isFinite(postedMs) || postedMs <= 0) return null;
  return {
    source: 'bilibili',
    sourceId: bvid,
    url: `https://www.bilibili.com/video/${bvid}`,
    title,
    text,
    community: 'bilibili.com',
    author: String(data.owner?.name || '').trim(),
    lang: 'zh',
    postedAt: new Date(postedMs).toISOString(),
    engagement: engagementOf(data),
    links: [],
  };
}

export async function collect(ctx) {
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const sinceMs = bf ? Date.parse(bf.since) : (Date.parse(ctx.cursor?.since || '') || Date.now() - ctx.maxAgeDays * 86400000);
  const untilMs = bf ? Date.parse(bf.until) : Date.now();
  const queries = bf
    ? [...(ctx.queries.en || []), ...(ctx.queries.zh || [])].slice(0, 1)
    : INCR_QUERIES;
  const items = new Map();
  const seenBvids = new Set();
  let lastError = null;
  let scanned = 0;
  let filtered = 0;
  const cookie = await getCookie(ctx);
  for (const query of queries) {
    let html;
    try {
      html = await ctx.request(`${SEARCH}?keyword=${encodeURIComponent(query)}`, { as: 'text', headers: headers(cookie, 'https://search.bilibili.com/') });
    } catch (error) { lastError = error; continue; }
    if (!html) { lastError = new Error('bilibili search returned no HTML'); continue; }
    const parsed = parseSearchHtml(html, Date.now());
    if (!parsed.length) {
      lastError = new Error(/安全验证|滑动验证|验证码|captcha|risk/i.test(html)
        ? 'bilibili search hit risk control (no video cards)'
        : 'bilibili search returned no video cards');
      continue;
    }
    scanned += parsed.length;
    const cards = parsed.filter((c) => {
      if (NOISE_RE.test(c.title)) return false;
      if (!Number.isFinite(c.publishedMs)) return true;
      return c.publishedMs >= sinceMs - 2 * 86400000 && c.publishedMs <= untilMs + 2 * 86400000;
    });
    cards.sort((a, b) => (relevanceScore(b.title) - relevanceScore(a.title))
      || (bf ? b.plays - a.plays : (b.publishedMs || 0) - (a.publishedMs || 0) || b.plays - a.plays));
    let enriched = 0;
    const cap = bf ? ENRICH_BACKFILL : ENRICH_INCREMENTAL;
    for (const card of cards) {
      if (enriched >= cap || items.size >= ctx.perSource) break;
      if (seenBvids.has(card.bvid)) continue;
      seenBvids.add(card.bvid);
      enriched++;
      try {
        const data = await fetchView(card.bvid, ctx);
        const raw = toRaw(data);
        if (!raw) continue;
        const posted = Date.parse(raw.postedAt);
        if (bf) {
          if (posted < sinceMs - 1000 || posted > untilMs + 1000) continue;
        } else if (posted <= sinceMs || posted > untilMs + 60000) continue;
        if (!isRelevantBilibili(raw.text)) { filtered++; continue; }
        items.set(raw.sourceId, raw);
      } catch (error) { lastError = error; }
    }
    if (items.size >= ctx.perSource) break;
  }
  if (!items.size && lastError) throw lastError;
  const cursor = bf
    ? { since: ctx.cursor?.since || null }
    : { since: new Date(Math.max(Date.now() - 120000, sinceMs)).toISOString() };
  return { items: [...items.values()], cursor, stats: { scanned, filtered } };
}

export async function check(item, ctx) {
  try {
    const data = await fetchView(item.sourceId, ctx);
    if (Number(data.state) < 0) return { alive: false };
    const title = htmlToText(data.title || '');
    const desc = htmlToText(data.desc || '');
    return {
      alive: true,
      engagement: engagementOf(data),
      url: `https://www.bilibili.com/video/${data.bvid}`,
      author: String(data.owner?.name || ''),
      postedAt: new Date((Number(data.pubdate) || 0) * 1000).toISOString(),
      title,
      text: [title, desc && desc !== '-' ? desc : ''].filter(Boolean).join('\n'),
    };
  } catch (error) {
    if (error.status === 404 || error.status === 410 || [62002, 62004, 62006, -404].includes(error.code)) return { alive: false };
    throw error;
  }
}