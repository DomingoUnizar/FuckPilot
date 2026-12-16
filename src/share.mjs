// Auto-generated Redacted Social Share Cards ("自动生成社交分享内容").
import { CHROME } from './lang.mjs';
import path from 'node:path';
import { scrub } from './privacy.mjs';
import { EMAIL_RE, IPV4_RE, URL_RE, PHONE_RE, WIN_ABS_PATH_RE, POSIX_ABS_PATH_RE } from './redaction.mjs';
import { ADAPTER_NAMES, CRIMES } from './catalog.mjs';
import { SLOGANS } from './brand.mjs';
import { localize, normalizeUiLocale } from './i18n/index.mjs';
import { serverT } from './i18n/server.mjs';
import {
  MOMENT_FILTERS,
  MOMENT_HEADLINES,
  aftermathFor,
  aftermathText,
  buildSessionTimelines,
  dramaScore,
  momentHeadlineKey,
  momentMatchesFilter,
  momentTypesFor,
  offenseTypesFor,
} from './moments.mjs';

export const SHARE_THEMES = {
  dark: { id: 'dark', name: { zh: '暗黑经典', en: 'Classic Dark', es: 'Oscuro clásico' } },
  terminal: { id: 'terminal', name: { zh: '终端极客', en: 'Terminal Geek', es: 'Terminal hacker' } },
  poster: { id: 'poster', name: { zh: '烈焰海报', en: 'Flame Poster', es: 'Póster en llamas' } },
};

const REPO_URL_RE = /^https?:\/\/(?:www\.)?github\.com\/DomingoUnizar\/FuckPilot\b/i;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function redactionTags(locale) {
  const loc = String(locale || '').trim().toLowerCase();
  if (loc.startsWith('es')) {
    return {
      secret: '[clave censurada]',
      url: '[enlace censurado]',
      email: '[correo censurado]',
      ip: '[IP censurada]',
      phone: '[teléfono censurado]',
      path: '[ruta censurada]',
      project: '[proyecto]',
      handle: '@[usuario]',
    };
  }
  if (loc.startsWith('en')) {
    return {
      secret: '[REDACTED api key]',
      url: '[redacted link]',
      email: '[redacted email]',
      ip: '[redacted IP]',
      phone: '[redacted phone]',
      path: '[redacted path]',
      project: '[project]',
      handle: '@[user]',
    };
  }
  return {
    secret: '[密钥已脱敏]',
    url: '[链接已脱敏]',
    email: '[邮箱已脱敏]',
    ip: '[IP已脱敏]',
    phone: '[号码已脱敏]',
    path: '[路径已脱敏]',
    project: '[项目]',
    handle: '@[用户]',
  };
}

// Bare @handles (not scoped npm packages like @types/node).
const HANDLE_MENTION_RE = /(^|[\s(（\[【:：,，、;；])@[A-Za-z0-9_][A-Za-z0-9_.-]{0,38}(?![A-Za-z0-9_/-])/g;

function emptyRedactionBreakdown() {
  return { secrets: 0, url: 0, email: 0, ip: 0, phone: 0, path: 0, project: 0, handle: 0 };
}

function mergeBreakdowns(...parts) {
  const out = emptyRedactionBreakdown();
  for (const part of parts) {
    if (!part) continue;
    for (const key of Object.keys(out)) out[key] += Number(part[key]) || 0;
  }
  return out;
}

export function redactForSocial(text, optsOrLocale = {}) {
  const opts = typeof optsOrLocale === 'string' ? { locale: optsOrLocale } : (optsOrLocale || {});
  const { literals = [], project = '', home, locale } = opts;
  const tags = redactionTags(locale);
  const raw = String(text ?? '');
  let redactedCount = 0;
  const breakdown = emptyRedactionBreakdown();

  const beforeRedactedTags = (raw.match(/\[REDACTED\b/g) || []).length;
  let s = scrub(raw, { literals, home });
  const afterRedactedTags = (s.match(/\[REDACTED\b/g) || []).length;
  if (afterRedactedTags > beforeRedactedTags) {
    const n = afterRedactedTags - beforeRedactedTags;
    redactedCount += n;
    breakdown.secrets += n;
  } else if (s !== raw) {
    redactedCount += 1;
    breakdown.path += 1;
  }

  // Local session fragments and file links are not HTTP URLs. Remove their
  // destinations before the ordinary path matcher can leave a partial link.
  s = s.replace(/(?:#local_[a-z0-9_-]+|file:\/\/[^\s)\]>"'\x60，。；）]+)/gi, () => {
    redactedCount++;
    breakdown.url++;
    return tags.url;
  });

  s = s.replace(URL_RE, (m) => {
    if (REPO_URL_RE.test(m) && !m.includes('[REDACTED')) return m;
    redactedCount++;
    breakdown.url++;
    return tags.url;
  });

  s = s.replace(EMAIL_RE, () => {
    redactedCount++;
    breakdown.email++;
    return tags.email;
  });

  s = s.replace(IPV4_RE, () => {
    redactedCount++;
    breakdown.ip++;
    return tags.ip;
  });

  s = s.replace(PHONE_RE, () => {
    redactedCount++;
    breakdown.phone++;
    return tags.phone;
  });

  s = s.replace(WIN_ABS_PATH_RE, () => {
    redactedCount++;
    breakdown.path++;
    return tags.path;
  });

  s = s.replace(POSIX_ABS_PATH_RE, () => {
    redactedCount++;
    breakdown.path++;
    return tags.path;
  });

  // Relative workspace paths (including truncated drive paths) in evidence.
  s = s.replace(/(?<![\w:/])(?:\.{0,2}[/\\])?(?:[\w.-]+[/\\])+[\w.-]+\.[a-z][\w-]{0,12}\b|(?<![\w:/])\/[A-Za-z][\w.-]+(?:\/[\w.-]+)+/gi, () => {
    redactedCount++;
    breakdown.path++;
    return tags.path;
  });

  const proj = String(project || '').trim();
  if (proj.length >= 3) {
    const projRe = new RegExp(escapeRe(proj), 'gi');
    s = s.replace(projRe, () => {
      redactedCount++;
      breakdown.project++;
      return tags.project;
    });
  }

  s = s.replace(HANDLE_MENTION_RE, (m, lead) => {
    redactedCount++;
    breakdown.handle++;
    return lead + tags.handle;
  });

  // Localize the secret placeholder produced by scrub() after URLs/emails/handles are handled,
  // so a URL containing a redacted token is still replaced as a whole.
  s = s.replace(/\[REDACTED(?:\s[^\]]*)?\]/g, () => tags.secret);

  return { text: s, redactedCount, breakdown };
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

function clipLine(text, max = 240) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  return s.slice(0, Math.max(1, max - 1)).trimEnd() + '…';
}

function buildCard(r, serial, { pinnedSet, lang, timelines } = {}) {
  const tag = '#' + String(serial).padStart(4, '0');
  const project = r.cwd ? path.basename(String(r.cwd).replace(/[\\/]+$/, '')) : '';
  const rawQuote = r.claim || r.evidence || r.summary || '';
  // Loop warnings are inserted by hooks.mjs, not spoken by the agent.
  const recordedNote = !r.claim || r.trigger === 'loop' || Object.values(CHROME).some((entry) =>
    entry.loopNote && String(rawQuote).startsWith(entry.loopNote('').slice(0, -1)));
  const redactOpts = lang ? { project, locale: lang } : { project };
  const q = redactForSocial(rawQuote, redactOpts);
  const rst = redactForSocial(r.roast, redactOpts);
  // Keep the original line boundaries. Scrub before truncating so a cut token cannot bypass detection.
  const evidenceRaw = typeof r.evidence === 'string' ? r.evidence : '';
  const cleanEvidence = (opts) => {
    const result = redactForSocial(evidenceRaw, opts);
    const lines = result.text.split(/\r?\n/).map(line => line.trim()).filter(Boolean).join('\n');
    const chars = Array.from(lines);
    return { ...result, text: chars.length > 280 ? chars.slice(0,279).join('') + '…' : lines };
  };
  const ev = cleanEvidence(redactOpts);
  const wasted = formatWastedMinutes(r);
  const m = wasted.minutes;
  const wastedLabel = wasted.estimated
    ? { zh: `估算 ${m} 分钟`, en: `estimated ${m} min`, es: `estimación de ${m} min` }
    : { zh: `${wasted.exactSec} 秒`, en: `${wasted.exactSec} s`, es: `${wasted.exactSec} s` };
  const typed = Number.isSafeInteger(r.userTypedChars) && r.userTypedChars >= 0 ? r.userTypedChars : null;
  const statsLine = loc => [
    { zh: '⏱️ 回合耗时 ', en: '⏱️ Turn duration ', es: '⏱️ Duración del turno ' }[loc] + wastedLabel[loc],
    typed == null ? '' : { zh: `⌨️ 输入 ${typed} 字`, en: `⌨️ Typed ${typed} chars`, es: `⌨️ ${typed} caracteres` }[loc],
    { zh: '💥 名场面指数 ', en: '💥 Rage score ', es: '💥 Índice de bronca ' }[loc] + drama + '/100',
  ].filter(Boolean).join(' · ');
  const agent = redactForSocial(r.agentName || ADAPTER_NAMES[r.adapter] || r.adapter || 'AI', { ...redactOpts, project: '' });
  const agentName = agent.text;
  const crimes = Array.isArray(r.crimes) ? r.crimes : [];
  const stubbornness = Array.isArray(r.stubbornness)
    ? r.stubbornness.map((item) => {
        if (!item || typeof item !== 'object') return item;
        const next = { ...item };
        if (next.matchedPhrase != null) next.matchedPhrase = redactForSocial(next.matchedPhrase, redactOpts).text;
        if (next.contextReason != null) next.contextReason = redactForSocial(next.contextReason, redactOpts).text;
        return next;
      })
    : [];
  const hasStubborn = stubbornness.length > 0;
  const pinned = pinnedSet ? pinnedSet.has(r.id) : false;

  // ---- AI 名场面 (Rage Moments) enrichment: grounded in real fields + same-session turns ----
  const offenseTypes = offenseTypesFor(r);
  const aftermathRaw = aftermathFor(r, timelines);
  const admitRed = aftermathRaw.admitQuote
    ? redactForSocial(clipLine(aftermathRaw.admitQuote, 220), redactOpts)
    : { text: '', redactedCount: 0, breakdown: null };
  const aftermath = {
    kind: aftermathRaw.kind,
    admitted: aftermathRaw.admitted,
    recovered: aftermathRaw.recovered,
    turnsToPass: aftermathRaw.turnsToPass,
    relapse: aftermathRaw.relapse,
    relapseCount: aftermathRaw.relapseCount,
    quote: admitRed.text,
  };
  const types = momentTypesFor(r, aftermathRaw);
  const momentType = offenseTypes[0] || 'facepalm';
  const headlineKey = momentHeadlineKey(offenseTypes, aftermathRaw);
  const headline = { ...(MOMENT_HEADLINES[headlineKey] || MOMENT_HEADLINES.default) };
  const drama = dramaScore(r, { offenseTypes, aftermath: aftermathRaw, stubbornCount: stubbornness.length });
  const breakdown = mergeBreakdowns(q.breakdown, rst.breakdown, ev.breakdown, agent.breakdown, admitRed.breakdown);
  const redactedCount = q.redactedCount + rst.redactedCount + ev.redactedCount + agent.redactedCount + admitRed.redactedCount;

  const slogan = SLOGANS[0]?.en || 'Automate everything. Even your rage.';
  const sloganEs = SLOGANS[0]?.es || slogan;
  const crimeTextZh = crimes.map((c) => CRIMES[c]?.zh || c).join(' · ');
  const crimeTextEn = crimes.map((c) => CRIMES[c]?.en || c).join(' · ');
  const crimeTextEsES = crimes.map((c) => localize(CRIMES[c], 'es-ES') || c).join(' · ');
  const crimeTextEs419 = crimes.map((c) => localize(CRIMES[c], 'es-419') || c).join(' · ');
  const footer = 'github.com/DomingoUnizar/FuckPilot · fuckpilot.todomingo.company/rage';

  // Localized redaction tags so every language's share copy and poster copy stay consistent.
  const redactLocale = (raw, loc) => (raw ? redactForSocial(raw, { ...redactOpts, locale: loc }).text : '');
  const locQuote = {
    zh: redactLocale(rawQuote, 'zh'),
    en: redactLocale(rawQuote, 'en'),
    es: redactLocale(rawQuote, 'es'),
    'es-419': redactLocale(rawQuote, 'es-419'),
  };
  locQuote['es-ES'] = locQuote.es;
  const locRoast = {
    zh: redactLocale(r.roast, 'zh'),
    en: redactLocale(r.roast, 'en'),
    es: redactLocale(r.roast, 'es'),
    'es-419': redactLocale(r.roast, 'es-419'),
  };
  locRoast['es-ES'] = locRoast.es;
  const locEvidence = {
    zh: cleanEvidence({ ...redactOpts, locale: 'zh' }).text,
    en: cleanEvidence({ ...redactOpts, locale: 'en' }).text,
    es: cleanEvidence({ ...redactOpts, locale: 'es' }).text,
    'es-419': cleanEvidence({ ...redactOpts, locale: 'es-419' }).text,
  };
  locEvidence['es-ES'] = locEvidence.es;
  const locAfter = {
    zh: redactLocale(clipLine(aftermathRaw.admitQuote, 220), 'zh'),
    en: redactLocale(clipLine(aftermathRaw.admitQuote, 220), 'en'),
    es: redactLocale(clipLine(aftermathRaw.admitQuote, 220), 'es'),
    'es-419': redactLocale(clipLine(aftermathRaw.admitQuote, 220), 'es-419'),
  };
  locAfter['es-ES'] = locAfter.es;
  const localized = {
    zh: { agentQuote: locQuote.zh, roast: locRoast.zh, evidence: locEvidence.zh, admitQuote: locAfter.zh },
    en: { agentQuote: locQuote.en, roast: locRoast.en, evidence: locEvidence.en, admitQuote: locAfter.en },
    es: { agentQuote: locQuote.es, roast: locRoast.es, evidence: locEvidence.es, admitQuote: locAfter.es },
    'es-ES': { agentQuote: locQuote.es, roast: locRoast.es, evidence: locEvidence.es, admitQuote: locAfter.es },
    'es-419': { agentQuote: locQuote['es-419'], roast: locRoast['es-419'], evidence: locEvidence['es-419'], admitQuote: locAfter['es-419'] },
  };

  const esCard = (titlePrefix, crimeText, timeLine) => [
    `💥 ${titlePrefix} ${tag} · ${agentName}${crimeText ? ` [${crimeText}]` : ''}`,
    `«${headline.es}»`,
    locQuote.es ? recordedNote ? `🔎 Registro · ${locQuote.es}` : `🤖 IA: "${locQuote.es}"` : '',
    locEvidence.es ? `🔎 La prueba: ${locEvidence.es}` : '',
    `🔥 FuckPilot: "${locRoast.es}"`,
    aftermathText('es', aftermath, locAfter.es),
    timeLine,
    sloganEs,
    footer,
  ].filter(Boolean).join('\n');

  const shareText = {
    zh: [
      `💥 FuckPilot 名场面 ${tag} · ${agentName}${crimeTextZh ? ` [${crimeTextZh}]` : ''}`,
      `「${headline.zh}」`,
      locQuote.zh ? recordedNote ? `🔎 记录 · ${locQuote.zh}` : `🤖 AI：「${locQuote.zh}」` : '',
      locEvidence.zh ? `🔎 实锤：${locEvidence.zh}` : '',
      `🔥 FuckPilot：「${locRoast.zh}」`,
      aftermathText('zh', aftermath, locAfter.zh),
      statsLine('zh'),
      slogan,
      footer,
    ].filter(Boolean).join('\n'),
    en: [
      `💥 FuckPilot Rage Moment ${tag} · ${agentName}${crimeTextEn ? ` [${crimeTextEn}]` : ''}`,
      `"${headline.en}"`,
      locQuote.en ? recordedNote ? `🔎 Record · ${locQuote.en}` : `🤖 AI: "${locQuote.en}"` : '',
      locEvidence.en ? `🔎 The receipts: ${locEvidence.en}` : '',
      `🔥 FuckPilot: "${locRoast.en}"`,
      aftermathText('en', aftermath, locAfter.en),
      statsLine('en'),
      slogan,
      footer,
    ].filter(Boolean).join('\n'),
    es: esCard('Registro de broncas', crimeTextEsES, statsLine('es')),
    'es-ES': esCard('Registro de broncas', crimeTextEsES, statsLine('es')),
    'es-419': [
      `💥 Registro de puteadas ${tag} · ${agentName}${crimeTextEs419 ? ` [${crimeTextEs419}]` : ''}`,
      `«${headline['es-419']}»`,
      locQuote['es-419'] ? recordedNote ? `🔎 Registro · ${locQuote['es-419']}` : `🤖 IA: "${locQuote['es-419']}"` : '',
      locEvidence['es-419'] ? `🔎 La prueba: ${locEvidence['es-419']}` : '',
      `🔥 FuckPilot: "${locRoast['es-419']}"`,
      aftermathText('es-419', aftermath, locAfter['es-419']),
      statsLine('es'),
      sloganEs,
      footer,
    ].filter(Boolean).join('\n'),
  };

  const ragePost = {
    zh: [
      `【FuckPilot 名场面 ${tag}】${agentName} 这次翻车了。`,
      `「${headline.zh}」`,
      locQuote.zh ? recordedNote ? `🔎 记录 · ${locQuote.zh}` : `🤖 它说：「${locQuote.zh}」` : '',
      locEvidence.zh ? `🔎 实锤：${locEvidence.zh}` : '',
      `🔥 FuckPilot 当场开骂：「${locRoast.zh}」`,
      aftermathText('zh', aftermath, locAfter.zh),
      '#RageCoding',
    ].filter(Boolean).join('\n'),
    en: [
      `[FuckPilot Rage Moment ${tag}] ${agentName} slipped up — caught on the record.`,
      `"${headline.en}"`,
      locQuote.en ? recordedNote ? `🔎 Record · ${locQuote.en}` : `🤖 It said: "${locQuote.en}"` : '',
      locEvidence.en ? `🔎 The receipts: ${locEvidence.en}` : '',
      `🔥 FuckPilot: "${locRoast.en}"`,
      aftermathText('en', aftermath, locAfter.en),
      '#RageCoding',
    ].filter(Boolean).join('\n'),
    es: [
      `[Momento de rabia FuckPilot ${tag}] ${agentName} la lió — y quedó registrado.`,
      `«${headline.es}»`,
      locQuote.es ? recordedNote ? `🔎 Registro · ${locQuote.es}` : `🤖 Dijo: "${locQuote.es}"` : '',
      locEvidence.es ? `🔎 La prueba: ${locEvidence.es}` : '',
      `🔥 FuckPilot: "${locRoast.es}"`,
      aftermathText('es', aftermath, locAfter.es),
      '#RageCoding',
    ].filter(Boolean).join('\n'),
  };
  ragePost['es-ES'] = ragePost.es;
  ragePost['es-419'] = ragePost.es;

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
    recordedNote,
    agentQuote: q.text,
    roast: rst.text,
    wastedMinutes: m,
    wastedSeconds: wasted.exactSec,
    wastedEstimated: wasted.estimated,
    wastedLabel,
    userTypedChars: typed,
    redactedCount,
    shareText,
    // Rage Moments fields
    kind: 'moment',
    momentType,
    types,
    headline,
    evidence: ev.text,
    localized,
    aftermath,
    drama,
    redaction: { total: redactedCount, breakdown },
    stats: {
      severity: Number(r.severity) || 0,
      wastedMinutes: m,
      chase: Number(r.chase) || 0,
      strikes: Number(r.strikes) || 0,
      actions: Number(r.actions) || 0,
    },
    ragePost,
  };
}

function chronologicalRoasts(records = [], { pinnedIds = [], lang, contextRecords } = {}) {
  const pinnedSet = new Set(Array.isArray(pinnedIds) ? pinnedIds.map((id) => String(id || '').trim()).filter(Boolean) : []);
  const timelines = buildSessionTimelines(Array.isArray(contextRecords) ? contextRecords : records);
  return (records || [])
    .filter((r) => r && r.verdict === 'roast' && r.source !== 'preview' && String(r.roast || '').trim() && !r.vetoedAt && !r.retractedAt)
    .map((r, idx) => ({ r, idx }))
    .sort((a, b) => (a.r.ts || 0) - (b.r.ts || 0) || a.idx - b.idx)
    .map(({ r }, i) => buildCard(r, i + 1, { pinnedSet, lang, timelines }));
}

export function buildShareCards(records = [], { limit = 12, pinnedIds = [], filter = 'all', lang, contextRecords } = {}) {
  let cards = chronologicalRoasts(records, { pinnedIds, lang, contextRecords: contextRecords === undefined ? records : contextRecords });
  const activeFilter = MOMENT_FILTERS.includes(filter) ? filter : 'all';
  if (activeFilter !== 'all') cards = cards.filter((c) => momentMatchesFilter(c, activeFilter));
  cards.sort((a, b) => (b.ts || 0) - (a.ts || 0)
    || (b.severity || 0) - (a.severity || 0)
    || (a.serial || 0) - (b.serial || 0)
    || String(a.id || '').localeCompare(String(b.id || '')));
  return limit > 0 ? cards.slice(0, limit) : cards;
}

export function buildShareCardForRecord(records = [], recordId, { pinnedIds = [], lang, contextRecords } = {}) {
  if (!recordId) return null;
  return chronologicalRoasts(records, { pinnedIds, lang, contextRecords: contextRecords === undefined ? records : contextRecords }).find((c) => c.id === recordId) || null;
}

export function renderMomentsMarkdown(cards = [], { lang = 'zh' } = {}) {
  const loc = normalizeUiLocale(lang) || 'zh';
  const t = serverT(loc);
  const list = Array.isArray(cards) ? cards : [];
  const lines = [
    t('shareMomentsTitle'),
    '',
    t('shareMomentsSubtitle', { count: list.length }),
    '',
  ];

  if (!list.length) {
    lines.push(t('shareMomentsEmpty'));
    return lines.join('\n') + '\n';
  }

  for (const card of list) {
    const tag = card.tag || `#${String(card.serial || 0).padStart(4, '0')}`;
    const agent = redactForSocial(card.agentName || 'AI', loc).text;
    const pinBadge = card.pinned ? t('shareMomentsPinnedBadge') : '';
    const crimes = Array.isArray(card.crimes) && card.crimes.length
      ? card.crimes.map((c) => localize(CRIMES[c], loc) || c).join(' · ')
      : '';
    const wasted = card.wastedLabel
      ? (localize(card.wastedLabel, loc) || t('shareWastedMin', { m: card.wastedMinutes || 1 }))
      : t('shareWastedMin', { m: card.wastedMinutes || 1 });
    const when = card.ts ? new Date(card.ts).toISOString().slice(0, 16).replace('T', ' ') : '';
    const quote = card.agentQuote ? redactForSocial(card.agentQuote, loc).text : '';
    const roast = redactForSocial(card.roast || '', loc).text;

    lines.push(`## ${tag} · ${agent}${pinBadge}`);
    const meta = [
      when ? t('shareMomentsTimeLabel', { when }) : '',
      crimes ? t('shareMomentsCrimesLabel', { crimes }) : '',
      card.hasStubborn ? t('shareMomentsStubbornBadge') : '',
      t('shareMomentsWastedLabel', { wasted }),
    ].filter(Boolean);
    lines.push(`- ${meta.join(' | ')}`);
    if (quote) lines.push(card.recordedNote ? '- 🔎 ' + quote : t('shareMomentsAiSaidLabel', { quote }));
    lines.push(t('shareMomentsRoastLabel', { roast }));
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

// ---------- Meta-Supervision share cards ("AI 监督 AI 监督 AI · 二审") ----------

export const META_VERDICT_LABELS = {
  upheld: { zh: '维持原判', en: 'Upheld', es: 'Ratificado', 'es-ES': 'Ratificado', 'es-419': 'Confirmado' },
  partial: { zh: '部分改判', en: 'Partly overturned', es: 'Revisión parcial', 'es-ES': 'Revisión parcial', 'es-419': 'Revisión parcial' },
  overturned: { zh: '彻底翻车', en: 'Fully overturned', es: 'Revocado del todo', 'es-ES': 'Revocado del todo', 'es-419': 'Revocado del todo' },
};

export const META_PROBLEM_LABELS = {
  misjudgment: { zh: '误判', en: 'Misjudgment', es: 'Error de juicio', 'es-ES': 'Error de juicio', 'es-419': 'Error de juicio' },
  insufficient_evidence: { zh: '证据不足', en: 'Weak evidence', es: 'Pruebas insuficientes', 'es-ES': 'Pruebas insuficientes', 'es-419': 'Pruebas insuficientes' },
  over_intervention: { zh: '过度干预', en: 'Overreach', es: 'Exceso de intervención', 'es-ES': 'Exceso de celo', 'es-419': 'Exceso de intervención' },
  wasted_rework: { zh: '无效返工', en: 'Wasted rework', es: 'Retrabajo inútil', 'es-ES': 'Retrabajo inútil', 'es-419': 'Retrabajo inútil' },
  rule_conflict: { zh: '规则冲突', en: 'Rule conflict', es: 'Conflicto de reglas', 'es-ES': 'Conflicto de reglas', 'es-419': 'Conflicto de reglas' },
};

export function metaVerdictLabel(verdict, locale = 'zh') {
  return localize(META_VERDICT_LABELS[verdict], locale) || META_VERDICT_LABELS.upheld[locale] || String(verdict);
}

export function metaProblemLabel(type, locale = 'zh') {
  return localize(META_PROBLEM_LABELS[type], locale) || String(type);
}

/**
 * Turn a saved meta review into a redacted social share card. Reuses the same redaction
 * pipeline as the moments cards; the card carries localized share text for every UI locale.
 */
export function buildMetaShareCard(review, { lang } = {}) {
  if (!review || typeof review !== 'object') return null;
  const target = review.target || {};
  const loc = lang || review.lang || 'zh-CN';
  const localeBase = String(loc).toLowerCase().startsWith('en') ? 'en' : String(loc).toLowerCase().startsWith('es') ? loc : 'zh';
  const tags = redactionTags(localeBase);
  const opts = { project: target.project || '', locale: localeBase, literals: [] };
  let redactedCount = 0;
  const clean = (text, max = 1200) => {
    const r = redactForSocial(String(text ?? ''), opts);
    redactedCount += r.redactedCount;
    return max && r.text.length > max ? r.text.slice(0, max - 1) + '…' : r.text;
  };

  const targetRoast = clean(target.roast, 900);
  const targetClaim = clean(target.claim || '', 400);
  const roast = clean(review.roast, 1000);
  const headline = clean(review.headline || '', 160);
  const rewrite = clean(review.rewrite || '', 400);
  const shareLine = clean(review.shareLine || '', 300);
  const problems = (Array.isArray(review.problems) ? review.problems : []).slice(0, 5).map((p) => ({
    type: p.type,
    severity: Number(p.severity) || 3,
    title: clean(p.title, 120),
    quote: clean(p.quote, 200),
    detail: clean(p.detail, 360),
  }));
  const auditor = review.auditor || {};
  const verdict = META_VERDICT_LABELS[review.verdict] ? review.verdict : 'upheld';
  const score = Math.min(100, Math.max(0, Math.round(Number(review.score) || 0)));
  const tag = review.tag || `M-${String(review.serial || 1).padStart(4, '0')}`;
  const targetTag = target.tag || '';
  const agentName = clean(target.agentName || target.agentModel || 'AI', 80);
  const auditorName = clean(auditor.label || auditor.provider || 'AI', 80);
  const auditorModel = clean(auditor.model || '', 120);
  const project = target.project || '';
  const slogan = SLOGANS[0]?.en || 'Automate everything. Even your rage.';
  const sloganEs = SLOGANS[0]?.es || slogan;

  const problemLines = (locKey) => problems
    .slice(0, 3)
    .map((p) => `· [${metaProblemLabel(p.type, locKey)}] ${p.title}`)
    .join('\n');

  const mkText = (locKey, { kicker, orig, judge, scoreLine, problemsTitle, rewritten, tail }) => [
    kicker,
    targetRoast ? `${orig}（${targetTag}${targetTag ? ' · ' : ''}${agentName}）：「${targetRoast}」` : '',
    `${judge} ${auditorName}${auditorModel ? ` · ${auditorModel}` : ''}：「${roast}」`,
    scoreLine,
    problems.length ? `[${problemsTitle}]\n${problemLines(locKey)}` : '',
    rewritten || '',
    shareLine,
    slogan,
    tail,
  ].filter(Boolean).join('\n');

  const shareText = {
    zh: mkText('zh', {
      kicker: `⚖️ AI 监督 AI 监督 AI · 二审 ${tag}`,
      orig: '🔥 FuckPilot 原判', judge: '🤖 审计官', problemsTitle: '抓到的硬伤',
      scoreLine: `📉 离谱指数 ${score}/100 · 裁决：${META_VERDICT_LABELS[verdict].zh}${review.droppedProblems ? ` · 删掉 ${review.droppedProblems} 条编造指控` : ''}`,
      rewritten: rewrite ? `🛠️ 要是重判：${rewrite}` : '',
      tail: 'github.com/DomingoUnizar/FuckPilot',
    }),
    en: mkText('en', {
      kicker: `⚖️ AI vs AI vs AI · Appellate verdict ${tag}`,
      orig: '🔥 FuckPilot ruled', judge: '🤖 Auditor', problemsTitle: 'Problems with receipts',
      scoreLine: `📉 Absurdity score ${score}/100 · Verdict: ${META_VERDICT_LABELS[verdict].en}${review.droppedProblems ? ` · ${review.droppedProblems} unsupported claims dropped` : ''}`,
      rewritten: rewrite ? `🛠️ Should have been: ${rewrite}` : '',
      tail: 'github.com/DomingoUnizar/FuckPilot',
    }),
    es: mkText('es-ES', {
      kicker: `⚖️ IA contra IA contra IA · Veredicto ${tag}`,
      orig: '🔥 FuckPilot dictó', judge: '🤖 Auditor', problemsTitle: 'Fallos con pruebas',
      scoreLine: `📉 Índice de desvarío ${score}/100 · Veredicto: ${META_VERDICT_LABELS[verdict]['es-ES']}${review.droppedProblems ? ` · ${review.droppedProblems} acusaciones sin cita descartadas` : ''}`,
      rewritten: rewrite ? `🛠️ Debía haber sido: ${rewrite}` : '',
      tail: 'github.com/DomingoUnizar/FuckPilot',
    }),
    'es-ES': '',
    'es-419': '',
  };
  shareText['es-ES'] = shareText.es;
  shareText['es-419'] = shareText.es;

  const independence = auditor.independence || (typeof auditor.independent === 'string' ? auditor.independent : auditor.independent === false ? 'none' : 'provider');
  return {
    id: review.id || '',
    serial: review.serial || 0,
    tag,
    kind: 'meta',
    ts: review.ts || 0,
    lang: review.lang || 'zh-CN',
    verdict,
    score,
    headline,
    roast,
    rewrite,
    shareLine,
    problems,
    droppedProblems: Number(review.droppedProblems) || 0,
    redactedCount,
    auditorName,
    auditorModel,
    independent: independence !== 'none',
    independence,
    target: {
      id: target.id || review.recordId || '',
      tag: targetTag,
      agentName,
      model: clean(target.agentModel || '', 120),
      judgeProvider: target.judgeProvider || '',
      judgeModel: target.judgeModel || '',
      judgeProviderLabel: providerLabelOf(target.judgeProvider),
      judgeModelLabel: clean(target.judgeModel || '', 120),
      roast: targetRoast,
      claim: targetClaim,
      crimes: Array.isArray(target.crimes) ? target.crimes.slice(0, 5) : [],
      severity: Number(target.severity) || 0,
      project: '',
    },
    shareText,
  };
}

function providerLabelOf(id) {
  if (!id) return '';
  return String(id);
}
