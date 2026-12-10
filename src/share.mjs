// Auto-generated Redacted Social Share Cards ("自动生成社交分享内容").
import path from 'node:path';
import { scrub } from './privacy.mjs';
import { ADAPTER_NAMES, CRIMES } from './catalog.mjs';
import { SLOGANS } from './brand.mjs';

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

function buildCard(r, serial) {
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

function chronologicalRoasts(records = []) {
  return (records || [])
    .filter((r) => r && r.verdict === 'roast' && r.source !== 'preview' && r.roast)
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => (a.r.ts || 0) - (b.r.ts || 0) || a.idx - b.idx)
    .map(({ r }, i) => buildCard(r, i + 1));
}

export function buildShareCards(records = [], { limit = 12 } = {}) {
  const cards = chronologicalRoasts(records);
  cards.sort((a, b) => (b.ts || 0) - (a.ts || 0) || (b.severity || 0) - (a.severity || 0));
  return limit > 0 ? cards.slice(0, limit) : cards;
}

export function buildShareCardForRecord(records = [], recordId) {
  if (!recordId) return null;
  return chronologicalRoasts(records).find((c) => c.id === recordId) || null;
}
