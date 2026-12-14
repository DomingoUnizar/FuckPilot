import crypto from 'node:crypto';

export const sha = (value, len = 12) => crypto.createHash('sha256').update(String(value)).digest('hex').slice(0, len);

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", nbsp: ' ', '#x27': "'", '#x2F': '/', hellip: '…', mdash: '—', ndash: '–' };

/** HTML (forum posts, toots, HN comments) to plain text. */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<(br|\/p|\/div|\/li|\/h\d)\s*\/?>/gi, '\n')
    .replace(/<pre[\s\S]*?<\/pre>/gi, (m) => `\n${m.replace(/<[^>]+>/g, '')}\n`)
    .replace(/<[^>]+>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, name) => {
      if (ENTITIES[name] !== undefined) return ENTITIES[name];
      if (name[0] === '#') {
        const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return m;
    })
    .replace(/[ \t\f\v]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

export const clip = (text, max) => {
  const s = String(text ?? '').trim();
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
};

/** Whitespace/case-insensitive normal form used for evidence checks and fingerprints. */
export const norm = (text) => String(text ?? '').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();

export const isoDay = (date = new Date()) => new Date(date).toISOString().slice(0, 10);

/** ISO week id such as 2026-W50 (UTC). */
export function isoWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export const hasCjk = (text) => /[㐀-鿿]/.test(String(text ?? ''));
