export const UI_LOCALES = ['zh', 'en', 'es-ES', 'es-419'];

export const UI_LOCALE_NAMES = {
  zh: '简体中文',
  en: 'English',
  'es-ES': 'Español (España)',
  'es-419': 'Español (Latinoamérica)',
};

export const SLANGS = ['neutral', 'MX', 'AR', 'CO', 'CL'];

const FALLBACK_CHAINS = {
  'es-ES': ['es-ES', 'es', 'en'],
  'es-419': ['es-419', 'es', 'en'],
  es: ['es', 'es-ES', 'es-419', 'en'],
  zh: ['zh', 'en'],
  'zh-CN': ['zh-CN', 'zh', 'en'],
  'zh-TW': ['zh-TW', 'zh', 'en'],
  yue: ['yue', 'zh', 'en'],
  en: ['en'],
};

const INTL_TAGS = {
  zh: 'zh-CN',
  en: 'en-US',
  'es-ES': 'es-ES',
  'es-419': 'es-419',
};

const SLANG_REGIONS = {
  mx: 'MX',
  ar: 'AR',
  uy: 'AR',
  co: 'CO',
  cl: 'CL',
};

export function normalizeUiLocale(tag) {
  if (!tag || typeof tag !== 'string') return null;
  const cleaned = tag.trim().split(/[.@]/)[0].replace(/_/g, '-').toLowerCase();
  if (!cleaned || cleaned === 'c' || cleaned === 'posix') return null;
  if (cleaned === 'zh' || cleaned.startsWith('zh-')) return 'zh';
  if (cleaned === 'en' || cleaned.startsWith('en-')) return 'en';
  if (
    cleaned === 'es' ||
    cleaned === 'es-es' ||
    cleaned === 'ca' ||
    cleaned.startsWith('ca-') ||
    cleaned === 'gl' ||
    cleaned.startsWith('gl-') ||
    cleaned === 'eu' ||
    cleaned.startsWith('eu-')
  ) {
    return 'es-ES';
  }
  if (cleaned.startsWith('es-')) return 'es-419';
  return null;
}

export function localeFromList(tags = []) {
  for (const tag of tags || []) {
    const norm = normalizeUiLocale(tag);
    if (norm) return norm;
  }
  return 'en';
}

export function fallbackChain(locale) {
  if (locale && Object.prototype.hasOwnProperty.call(FALLBACK_CHAINS, locale)) {
    return [...FALLBACK_CHAINS[locale]];
  }
  const norm = normalizeUiLocale(locale);
  if (norm && Object.prototype.hasOwnProperty.call(FALLBACK_CHAINS, norm)) {
    return [...FALLBACK_CHAINS[norm]];
  }
  if (typeof locale === 'string' && locale.trim().toLowerCase().startsWith('es-')) {
    return ['es-419', 'es', 'en'];
  }
  return ['en'];
}

export function localize(labelObj, locale) {
  if (!labelObj || typeof labelObj !== 'object') return String(labelObj || '');
  const candidates = [];
  for (const code of fallbackChain(locale)) {
    candidates.push(code);
    if (code === 'zh') candidates.push('zh-CN', 'zh-TW');
    if (code === 'en') candidates.push('en-US');
  }
  for (const k of candidates) {
    const v = labelObj[k];
    if (v !== undefined && v !== null && v !== '') return String(v);
  }
  for (const v of Object.values(labelObj)) {
    if (v !== undefined && v !== null && v !== '') return String(v);
  }
  return '';
}

export function createT(catalogs, getLocaleOrLocale) {
  const getLocale = typeof getLocaleOrLocale === 'function' ? getLocaleOrLocale : () => getLocaleOrLocale;
  const warned = new Set();

  return (key, vars) => {
    const locale = getLocale() || 'en';
    let val;
    let found = false;
    for (const code of fallbackChain(locale)) {
      const cat = catalogs?.[code];
      if (cat && Object.prototype.hasOwnProperty.call(cat, key) && cat[key] !== undefined) {
        val = cat[key];
        found = true;
        break;
      }
    }
    if (!found) {
      const warnKey = `${locale}:${key}`;
      if (!warned.has(warnKey)) {
        warned.add(warnKey);
        console.warn(`[i18n] Missing translation key "${key}" for locale "${locale}"`);
      }
      return key;
    }
    if (typeof val === 'function') return val(vars || {});
    if (typeof val === 'string') {
      if (!vars) return val;
      let out = val;
      for (const [k, v] of Object.entries(vars)) {
        out = out.replaceAll(`{${k}}`, String(v));
      }
      return out;
    }
    return val;
  };
}

export function intlTag(locale) {
  if (locale && Object.prototype.hasOwnProperty.call(INTL_TAGS, locale)) {
    return INTL_TAGS[locale];
  }
  const norm = normalizeUiLocale(locale);
  if (norm && Object.prototype.hasOwnProperty.call(INTL_TAGS, norm)) {
    return INTL_TAGS[norm];
  }
  return 'en-US';
}

export function formatNumber(n, locale, opts) {
  return new Intl.NumberFormat(intlTag(locale), opts).format(Number(n || 0));
}

/** `n` is a 0..100 percentage value (for example, 50 formats as 50%). */
export function formatPercent(n, locale, opts) {
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'percent',
    maximumFractionDigits: 0,
    ...opts,
  }).format(Number(n || 0) / 100);
}

export function formatUSD(amount, locale) {
  const n = Number(amount || 0);
  const tiny = n !== 0 && Math.abs(n) < 0.01;
  return new Intl.NumberFormat(intlTag(locale), {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: tiny ? 4 : 2,
    maximumFractionDigits: 4,
  }).format(n);
}

export function formatDate(tsOrDate, locale, opts) {
  return new Intl.DateTimeFormat(intlTag(locale), opts).format(new Date(tsOrDate));
}

export function formatTime(tsOrDate, locale, opts) {
  return new Intl.DateTimeFormat(intlTag(locale), {
    hour: '2-digit',
    minute: '2-digit',
    ...opts,
  }).format(new Date(tsOrDate));
}

export function formatRelative(ts, locale, now = Date.now(), catalogs = null) {
  const diffSec = Math.max(0, (Number(now) - Number(ts || 0)) / 1000);
  if (catalogs) {
    const ago = catalogs[locale]?.ago || (locale?.startsWith?.('es-') ? catalogs.es?.ago : null);
    if (ago) {
      if (diffSec < 60) return ago.s;
      if (diffSec < 3600) return ago.m.replaceAll('{n}', String(Math.floor(diffSec / 60)));
      if (diffSec < 86400) return ago.h.replaceAll('{n}', String(Math.floor(diffSec / 3600)));
      return ago.d.replaceAll('{n}', String(Math.floor(diffSec / 86400)));
    }
  }
  const rtf = new Intl.RelativeTimeFormat(intlTag(locale), { numeric: 'auto' });
  if (diffSec < 60) return rtf.format(-Math.round(diffSec), 'second');
  if (diffSec < 3600) return rtf.format(-Math.floor(diffSec / 60), 'minute');
  if (diffSec < 86400) return rtf.format(-Math.floor(diffSec / 3600), 'hour');
  return rtf.format(-Math.floor(diffSec / 86400), 'day');
}

export function slangFromTags(tags = []) {
  for (const raw of tags || []) {
    if (!raw || typeof raw !== 'string') continue;
    const cleaned = raw.trim().split(/[.@]/)[0].replace(/_/g, '-').toLowerCase();
    const m = /^es-([a-z]{2})\b/.exec(cleaned);
    if (m && SLANG_REGIONS[m[1]]) return SLANG_REGIONS[m[1]];
  }
  return 'neutral';
}
