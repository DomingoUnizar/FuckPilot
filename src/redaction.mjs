// Redaction rules shared by everything that publishes text: the local judge case file (privacy.mjs),
// the social share cards (share.mjs), the RageRadar collector and the website's submission endpoint.
// Pure module: no Node imports, so the Cloudflare Pages Functions can bundle it unchanged.

// Quotes and length alone say nothing about secrecy. Ordinary test output often
// includes both. Explicit credentials and known literals are handled independently.
function redactAssignment(match, lead, quoted, single, bare) {
  const value = quoted ?? single ?? bare;
  if (value.startsWith('[REDACTED')) return match;
  const sensitiveName = /(?:^|[_.-])(?:(?:api|access|private|client|secret)?key|(?:access|refresh|api)?token|(?:client)?secret|password|passwd|pwd|credential|auth)(?:[_.-]|\s*=)/i.test(lead);
  // A custom credential can be pasted under an unrelated name. Look for a
  // credential marker or interleaved letters and digits, not a build number,
  // a digest, or a single numeric suffix on an ordinary identifier.
  const opaque = /^[a-z\d_+\/-]{16,}={0,2}$/i.test(value) && /\d/.test(value) && !/^[a-f\d]+$/i.test(value)
    && (/(?:secret|credential|password|token|api[_-]?key)/i.test(value)
      || (/[A-Z]/.test(value) && /[a-z]/.test(value) && (value.match(/\d[a-z]/gi)?.length || 0) >= 2));
  return sensitiveName || opaque ? lead + '[REDACTED]' : match;
}

export const SECRET_RULES = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, '[REDACTED private key]'],
  [/\bsk-(?:proj-|ant-[a-z0-9]*-|or-v1-|live-|test-)?[A-Za-z0-9_-]{16,}/g, '[REDACTED api key]'],
  [/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, '[REDACTED aws key]'],
  [/\bgh[pousr]_[A-Za-z0-9]{30,}\b/g, '[REDACTED github token]'],
  [/\bgithub_pat_[A-Za-z0-9_]{40,}\b/g, '[REDACTED github token]'],
  [/\bglpat-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED gitlab token]'],
  [/\bhf_[A-Za-z0-9]{20,}\b/g, '[REDACTED huggingface token]'],
  [/\bxai-[A-Za-z0-9_-]{20,}\b/g, '[REDACTED xai key]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}\b/g, '[REDACTED slack token]'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, '[REDACTED google key]'],
  [/\b[rsp]k_(?:live|test)_[A-Za-z0-9]{16,}\b/g, '[REDACTED stripe key]'],
  [/\bnpm_[A-Za-z0-9]{36}\b/g, '[REDACTED npm token]'],
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, '[REDACTED jwt]'],
  [/\b(Bearer|Basic|Token)\s+[A-Za-z0-9._~+/=-]{16,}/gi, '$1 [REDACTED]'],
  // credentials inside URLs: scheme://user:password@host
  [/\b([a-z][a-z0-9+.-]*:\/\/[^\s:@/]+):[^\s@/]+@/gi, '$1:[REDACTED]@'],
  // query-string secrets
  [/([?&](?:api_?key|apikey|token|secret|access_token|auth|key)=)[^&\s"'`#]+/gi, '$1[REDACTED]'],
  [/(\b[\w.-]+[ \t]*=[ \t]*)(?!\[REDACTED\b)(?:"([^"\r\n]+)"|'([^'\r\n]+)'|([^\s\x60"',;)\]]+))/g, redactAssignment],
  // NAME=value / "name": "value" where the name looks secret (.env files, configs, shell exports)
  [/\b((?:[A-Za-z0-9]+[_-])*(?:api[_-]?key|apikey|secret|token|passw(?:or)?d|pwd|private[_-]?key|access[_-]?key|client[_-]?secret|credential|auth)(?:[_-][A-Za-z0-9]+)*["']?\s*[:=]\s*["']?)(?!\[REDACTED\b)([^\s"'`,;)]{6,})/gi, '$1[REDACTED]'],
];

export const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
// 13–19 digits, optionally grouped with spaces or dashes. A Luhn check avoids
// redacting ordinary long numbers (build ids, timestamps, order numbers).
export const PAYMENT_CARD_RE = /(?<!\d)(?:\d{13,19}|\d{4}(?:[ -]\d{1,4}){2,4})(?!\d)/g;
export const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d\d?)\.){3}(?:25[0-5]|2[0-4]\d|1?\d\d?)(?::\d{1,5})?\b/g;
export const URL_RE = /https?:\/\/(?:\[REDACTED[^\]]*\]|\[[\da-f:]+\]|[^\s"'\x60<>)\[\]])+/gi;
export const PHONE_RE = /(?<!\d)(?:\+?86[-\s]?)?1[3-9]\d{9}(?!\d)|(?<!\d)(?:\+?\d{1,3}[-\s])?\(?\d{3}\)?[-\s]\d{3,4}[-\s]\d{4}(?!\d)/g;
export const WIN_ABS_PATH_RE = /\b[A-Za-z]:[\\/][^\s"'`,;)\]]+/g;
export const POSIX_ABS_PATH_RE = /(?:~|\/(?:Users|home|var|etc|opt|srv|root|tmp|mnt|Volumes))\/[^\s"'`,;)\]]+/g;
// @handles of people (social posts, forum mentions). Not emails: those are handled first.
export const HANDLE_RE = /(^|[\s(（\[【:：,，、;；])@[A-Za-z0-9_][A-Za-z0-9_.-]*(?![A-Za-z0-9_./-])/g;

/** Replace secrets in free text. `literals` are exact strings to hide as well (e.g. our own API key). */
export function redactSecrets(text, literals = []) {
  let s = String(text ?? '');
  for (const lit of literals) {
    if (lit && lit.length >= 8) s = s.split(lit).join('[REDACTED api key]');
  }
  for (const [re, to] of SECRET_RULES) s = s.replace(re, to);
  return s;
}

function luhnValid(digits) {
  let sum = 0;
  for (let i = digits.length - 1, dbl = false; i >= 0; i--, dbl = !dbl) {
    let n = digits.charCodeAt(i) - 48;
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

/** Replace plausible payment card numbers (Luhn-valid, 13-19 digits) with a tag. */
export function redactPaymentCards(text, tag = '[REDACTED card]') {
  return String(text ?? '').replace(PAYMENT_CARD_RE, (m) => {
    const digits = m.replace(/[ -]/g, '');
    return digits.length >= 13 && digits.length <= 19 && luhnValid(digits) ? tag : m;
  });
}

/** Secrets plus emails and payment cards: for anything that leaves the machine or gets exported. */
export function redactSensitive(text, { literals = [], emailTag = '[REDACTED email]', cardTag = '[REDACTED card]' } = {}) {
  let s = redactSecrets(text, literals);
  s = s.replace(EMAIL_RE, emailTag);
  return redactPaymentCards(s, cardTag);
}

export const PUBLIC_TAGS = {
  zh: { url: '[链接已脱敏]', email: '[邮箱已脱敏]', card: '[卡号已脱敏]', ip: '[IP已脱敏]', phone: '[号码已脱敏]', path: '[路径已脱敏]', handle: '@[用户]' },
  en: { url: '[redacted link]', email: '[redacted email]', card: '[redacted card]', ip: '[redacted IP]', phone: '[redacted phone]', path: '[redacted path]', handle: '@[user]' },
  es: { url: '[enlace censurado]', email: '[correo censurado]', card: '[tarjeta censurada]', ip: '[IP censurada]', phone: '[teléfono censurado]', path: '[ruta censurada]', handle: '@[usuario]' },
};

/**
 * Redaction for text that will be shown publicly (website, share cards): secrets, links, emails, IPs,
 * phone numbers, absolute paths and @handles. `keepUrl(url)` may keep specific links (e.g. the source post).
 * Returns the text and how many things were hidden, so callers can treat heavy redaction as a privacy risk.
 */
export function redactPublic(text, { lang = 'en', keepUrl = () => false, handles = true, breakdown = null } = {}) {
  const tags = PUBLIC_TAGS[lang] || PUBLIC_TAGS.en;
  const raw = String(text ?? '');
  let count = 0;
  const before = (raw.match(/\[REDACTED\b/g) || []).length;
  let s = redactSecrets(raw);
  const record = (key, n = 1) => {
    count += n;
    if (breakdown) breakdown[key] = (breakdown[key] || 0) + n;
    return tags[key];
  };
  record('secrets', Math.max(0, (s.match(/\[REDACTED\b/g) || []).length - before));
  const sub = (re, key) => { s = s.replace(re, () => record(key)); };
  s = s.replace(URL_RE, (m) => keepUrl(m) ? m : record('url'));
  sub(EMAIL_RE, 'email');
  let cards = 0;
  s = s.replace(PAYMENT_CARD_RE, (m) => {
    const digits = m.replace(/[ -]/g, '');
    if (digits.length < 13 || digits.length > 19 || !luhnValid(digits)) return m;
    cards++;
    return tags.card;
  });
  if (cards) { count += cards; if (breakdown) breakdown.card = (breakdown.card || 0) + cards; }
  sub(IPV4_RE, 'ip');
  sub(PHONE_RE, 'phone');
  sub(WIN_ABS_PATH_RE, 'path');
  sub(POSIX_ABS_PATH_RE, 'path');
  if (handles) s = s.replace(HANDLE_RE, (m, lead) => lead + record('handle'));
  return { text: s, redactedCount: count };
}
