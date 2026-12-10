// Auto-generated Redacted Social Share Cards ("自动生成社交分享内容").
import path from 'node:path';
import { scrub } from './privacy.mjs';
import { ADAPTER_NAMES, CRIMES } from './catalog.mjs';
import { SLOGANS } from './brand.mjs';

export const SHARE_THEMES = {
  dark: { id: 'dark', name: { zh: '暗黑经典', en: 'Classic Dark' } },
  terminal: { id: 'terminal', name: { zh: '终端极客', en: 'Terminal Geek' } },
  poster: { id: 'poster', name: { zh: '烈焰海报', en: 'Flame Poster' } },
};

const REPO_URL_RE = /^https?:\/\/(?:www\.)?github\.com\/DomingoUnizar\/FuckPilot\b/i;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)(?::\d{1,5})?\b/g;
const URL_RE = /https?:\/\/[^\s"'`<>)\]]+/gi;
const PHONE_RE = /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)|(?<!\d)(?:\+?\d{1,3}[-\s])?\(?\d{3}\)?[-\s]\d{3,4}[-\s]\d{4}(?!\d)/g;
const WIN_ABS_PATH_RE = /\b[A-Za-z]:[\\/][^\s"'`,;)\]]+/g;
const POSIX_ABS_PATH_RE = /(?:~|\/(?:Users|home|var|etc|opt|srv|root|tmp|mnt|Volumes))\/[^\s"'`,;)\]]+/g;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function redactForSocial(text, { literals = [], project = '', home } = {}) {
  const raw = String(text ?? '');
  let redactedCount = 0;

  const beforeRedactedTags = (raw.match(/\[REDACTED\b/g) || []).length;
  let s = scrub(raw, { literals, home });
  const afterRedactedTags = (s.match(/\[REDACTED\b/g) || []).length;
  if (afterRedactedTags > beforeRedactedTags) {
    redactedCount += afterRedactedTags - beforeRedactedTags;
  } else if (s !== raw) {
    redactedCount += 1;
  }

  s = s.replace(URL_RE, (m) => {
    if (REPO_URL_RE.test(m)) return m;
    redactedCount++;
    return '[链接已脱敏]';
  });

  s = s.replace(EMAIL_RE, () => {
    redactedCount++;
    return '[邮箱已脱敏]';
  });

  s = s.replace(IPV4_RE, () => {
    redactedCount++;
    return '[IP已脱敏]';
  });

  s = s.replace(PHONE_RE, () => {
    redactedCount++;
    return '[号码已脱敏]';
  });

  s = s.replace(WIN_ABS_PATH_RE, () => {
    redactedCount++;
    return '[路径已脱敏]';
  });

  s = s.replace(POSIX_ABS_PATH_RE, () => {
    redactedCount++;
    return '[路径已脱敏]';
  });

  const proj = String(project || '').trim();
  if (proj.length >= 3) {
    const projRe = new RegExp(escapeRe(proj), 'gi');
    s = s.replace(projRe, () => {
      redactedCount++;
      return '[项目]';
    });
  }

  return { text: s, redactedCount };
}

export function formatWastedMinutes(record) {
  const dur = record?.turnDurationSec;
  if (Number.isFinite(dur)) {
    if (dur >= 60) {
      return {
        minutes: Math.max(1, Math.round(dur / 60)),
        exactSec: Math.round(dur),
        estimated: false,
      };
    }
    if (dur > 0) {
      return {
        minutes: 1,
        exactSec: Math.round(dur),
        estimated: false,
      };
    }
  }
  const actions = Number(record?.actions) || 1;
  const chase = Number(record?.chase) || 0;
  const latencySec = Number.isFinite(record?.latencyMs) ? Math.min(60, Math.round(record.latencyMs / 1000)) : 0;
  const sec = actions * 18 + chase * 60 + (actions <= 1 && chase === 0 ? latencySec : 0);
  const minutes = Math.max(1, Math.round(sec / 60));
  return { minutes, exactSec: null, estimated: true };
}

function buildCard(r, serial, { pinnedSet } = {}) {
  const tag = '#' + String(serial).padStart(4, '0');
  const project = r.cwd ? path.basename(String(r.cwd).replace(/[\\/]+$/, '')) : '';
  const rawQuote = r.claim || r.evidence || r.summary || '';
  const q = redactForSocial(rawQuote, { project });
  const rst = redactForSocial(r.roast, { project });
  const wasted = formatWastedMinutes(r);
  const m = wasted.minutes;
  const wastedLabel = { zh: `${m} 分钟`, en: `${m} min` };
  const agentName = r.agentName || ADAPTER_NAMES[r.adapter] || r.adapter || 'AI';
  const crimes = Array.isArray(r.crimes) ? r.crimes : [];
  const stubbornness = Array.isArray(r.stubbornness)
    ? r.stubbornness.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const next = { ...item };
        if (next.matchedPhrase != null) next.matchedPhrase = redactForSocial(next.matchedPhrase, { project }).text;
        if (next.contextReason != null) next.contextReason = redactForSocial(next.contextReason, { project }).text;
        return next;
      })
    : [];
  const hasStubborn = stubbornness.length > 0;
  const pinned = pinnedSet ? pinnedSet.has(r.id) : false;
  const redactedCount = q.redactedCount + rst.redactedCount;
  const slogan = SLOGANS[0]?.en || 'Automate everything. Even your rage.';
  const crimeTextZh = crimes.map((c) => CRIMES[c]?.zh || c).join(' · ');
  const crimeTextEn = crimes.map((c) => CRIMES[c]?.en || c).join(' · ');

  const shareText = {
    zh: [
      `AI 被骂实录 ${tag} · ${agentName}${crimeTextZh ? ` [${crimeTextZh}]` : ''}`,
      q.text ? `🤖 AI：「${q.text}」` : '',
      `🔥 FuckPilot：「${rst.text}」`,
      `⏱️ 浪费你 ${m} 分钟｜⌨️ 你亲自打了 0 字`,
      slogan,
      'github.com/DomingoUnizar/FuckPilot',
    ].filter(Boolean).join('\n'),
    en: [
      `AI Roast Log ${tag} · ${agentName}${crimeTextEn ? ` [${crimeTextEn}]` : ''}`,
      q.text ? `🤖 AI: "${q.text}"` : '',
      `🔥 FuckPilot: "${rst.text}"`,
      `⏱️ Wasted ${m} min | ⌨️ You typed 0 chars`,
      slogan,
      'github.com/DomingoUnizar/FuckPilot',
    ].filter(Boolean).join('\n'),
  };

  return {
    id: r.id,
    serial,
    tag,
    ts: r.ts || 0,
    adapter: r.adapter || '',
    agentName,
    model: r.model || '',
    severity: r.severity || 0,
    crimes,
    stubbornness,
    hasStubborn,
    pinned,
    agentQuote: q.text,
    roast: rst.text,
    wastedMinutes: m,
    wastedSeconds: wasted.exactSec,
    wastedEstimated: wasted.estimated,
    wastedLabel,
    userTypedChars: 0,
    redactedCount,
    shareText,
  };
}

function chronologicalRoasts(records = [], { pinnedIds = [] } = {}) {
  const pinnedSet = new Set(Array.isArray(pinnedIds) ? pinnedIds.map((id) => String(id || '').trim()).filter(Boolean) : []);
  return (records || [])
    .filter((r) => r && r.verdict === 'roast' && r.source !== 'preview' && r.roast)
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => (a.r.ts || 0) - (b.r.ts || 0) || a.idx - b.idx)
    .map(({ r }, i) => buildCard(r, i + 1, { pinnedSet }));
}

export function buildShareCards(records = [], { limit = 12, pinnedIds = [], filter = 'all' } = {}) {
  let cards = chronologicalRoasts(records, { pinnedIds });
  if (filter === 'pinned') cards = cards.filter((c) => c.pinned);
  else if (filter === 'stubborn') cards = cards.filter((c) => c.hasStubborn);
  cards.sort((a, b) => (b.ts || 0) - (a.ts || 0) || (b.severity || 0) - (a.severity || 0));
  return limit > 0 ? cards.slice(0, limit) : cards;
}

export function buildShareCardForRecord(records = [], recordId, { pinnedIds = [] } = {}) {
  if (!recordId) return null;
  return chronologicalRoasts(records, { pinnedIds }).find((c) => c.id === recordId) || null;
}

export function renderMomentsMarkdown(cards = [], { lang = 'zh' } = {}) {
  const isEn = String(lang || 'zh').toLowerCase().startsWith('en');
  const list = Array.isArray(cards) ? cards : [];
  const lines = [
    isEn ? '# FuckPilot · AI Dumb Moments Compilation' : '# FuckPilot · AI 犯蠢名场面合集',
    '',
    isEn
      ? `> ${list.length} redacted moment(s) · Paths, emails, IPs, and secrets stripped automatically.`
      : `> 共 ${list.length} 条已脱敏名场面 · 路径、邮箱、IP 与密钥已自动打码。`,
    '',
  ];

  if (!list.length) {
    lines.push(isEn ? '_No matching moments yet._' : '_暂无符合条件的名场面记录。_');
    return lines.join('\n') + '\n';
  }

  for (const card of list) {
    const tag = card.tag || `#${String(card.serial || 0).padStart(4, '0')}`;
    const agent = redactForSocial(card.agentName || 'AI').text;
    const pinBadge = card.pinned ? (isEn ? ' · ⭐ Pinned' : ' · ⭐ 已收藏') : '';
    const crimes = Array.isArray(card.crimes) && card.crimes.length
      ? card.crimes.map((c) => (isEn ? CRIMES[c]?.en : CRIMES[c]?.zh) || c).join(' · ')
      : '';
    const wasted = card.wastedLabel
      ? (isEn ? card.wastedLabel.en : card.wastedLabel.zh)
      : (isEn ? `${card.wastedMinutes || 1} min` : `${card.wastedMinutes || 1} 分钟`);
    const when = card.ts ? new Date(card.ts).toISOString().slice(0, 16).replace('T', ' ') : '';
    const quote = card.agentQuote ? redactForSocial(card.agentQuote).text : '';
    const roast = redactForSocial(card.roast || '').text;

    lines.push(`## ${tag} · ${agent}${pinBadge}`);
    const meta = [
      when ? (isEn ? `Time: ${when}` : `时间：${when}`) : '',
      crimes ? (isEn ? `Crimes: ${crimes}` : `罪名：${crimes}`) : '',
      card.hasStubborn ? (isEn ? 'Stubbornness detected' : '命中嘴硬话术') : '',
      isEn ? `Wasted: ${wasted}` : `浪费：${wasted}`,
    ].filter(Boolean);
    lines.push(`- ${meta.join(' | ')}`);
    if (quote) lines.push(isEn ? `- **AI said:** "${quote}"` : `- **AI 原话：**「${quote}」`);
    lines.push(isEn ? `- **FuckPilot:** "${roast}"` : `- **FuckPilot 开喷：**「${roast}」`);
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}
