import {
  SLANGS,
  normalizeUiLocale,
  localeFromList,
  slangFromTags,
} from '../../dashboard/i18n/core.js';

export * from '../../dashboard/i18n/core.js';

const POSIX_LOCALE_RE = /^(C|POSIX)(\.|$)/i;

const ES_ES_WORDS_RE = /\b(vale|tío|tía|vosotros|vosotras|ordenador|móvil|fichero|gilipollas|hostia|mola|currar)\b/gi;
const ES_ES_OS_RE = /\bos\s+[a-záéíóúüñ]+/gi;
const ES_ES_VERB_RE = /\b[a-záéíóúüñ]+(?:áis|éis|asteis|isteis)\b/gi;

const ES_419_WORDS_RE = /\b(ustedes|computadora|celular|ahorita|güey|wey|pendejo|boludo|che|chamba|laburo|weón|hueón|parce|sos|hacés|mirá|andá)\b/gi;
const ES_419_VOS_RE = /\bvos\b/gi;

function countMatches(text, regex) {
  const m = text.match(regex);
  return m ? m.length : 0;
}

export function systemLocaleTags({ env = process.env, intl } = {}) {
  const tags = [];
  for (const key of ['FUCKPILOT_UI_LANG', 'LC_ALL', 'LC_MESSAGES', 'LANG']) {
    const val = typeof env?.[key] === 'string' ? env[key].trim() : '';
    if (val && !POSIX_LOCALE_RE.test(val)) tags.push(val);
  }
  let intlTag = '';
  if (typeof intl === 'string') {
    intlTag = intl.trim();
  } else if (intl && typeof intl.resolvedOptions === 'function') {
    try { intlTag = String(intl.resolvedOptions().locale || '').trim(); } catch {}
  } else if (intl === undefined) {
    try { intlTag = String(Intl.DateTimeFormat().resolvedOptions().locale || '').trim(); } catch {}
  }
  if (intlTag && !POSIX_LOCALE_RE.test(intlTag)) tags.push(intlTag);
  return tags;
}

export function resolveUiLocale(config = {}, { tags } = {}) {
  if (config?.uiLanguage && config.uiLanguage !== 'auto') {
    return normalizeUiLocale(config.uiLanguage) || 'en';
  }
  return localeFromList(tags || systemLocaleTags());
}

export function requestLocale(req, config = {}) {
  const raw = req?.headers?.['x-fuckpilot-locale'];
  const tag = Array.isArray(raw) ? raw[0] : raw;
  const fromHeader = normalizeUiLocale(tag);
  if (fromHeader) return fromHeader;
  return resolveUiLocale(config);
}

function detectSpanishVariantFromText(text) {
  if (!text || typeof text !== 'string') return null;
  const esScore =
    countMatches(text, ES_ES_WORDS_RE) +
    countMatches(text, ES_ES_OS_RE) +
    countMatches(text, ES_ES_VERB_RE);
  const latamScore =
    countMatches(text, ES_419_WORDS_RE) +
    countMatches(text, ES_419_VOS_RE);
  if (esScore >= 2 && esScore > latamScore) return 'es-ES';
  if (latamScore >= 2 && latamScore > esScore) return 'es-419';
  return null;
}

export function resolveSpanish(config = {}, { text = '', uiLocale = null, tags } = {}) {
  let variant = null;

  if (config?.spanishVariant === 'es-ES' || config?.spanishVariant === 'es-419') {
    variant = config.spanishVariant;
  } else if (config?.language === 'es-ES' || config?.language === 'es-419') {
    variant = config.language;
  } else {
    const uiNorm = uiLocale
      ? normalizeUiLocale(uiLocale)
      : (config?.uiLanguage && config.uiLanguage !== 'auto' ? normalizeUiLocale(config.uiLanguage) : null);
    if (uiNorm === 'es-ES' || uiNorm === 'es-419') {
      variant = uiNorm;
    } else {
      const fromText = detectSpanishVariantFromText(text);
      if (fromText) {
        variant = fromText;
      } else {
        const sysTags = tags || systemLocaleTags();
        for (const t of sysTags) {
          const norm = normalizeUiLocale(t);
          if (norm === 'es-ES' || norm === 'es-419') {
            variant = norm;
            break;
          }
        }
      }
    }
  }

  if (!variant) variant = 'es-419';

  const explicitSlang =
    config?.spanishSlang && config.spanishSlang !== 'auto' && SLANGS.includes(config.spanishSlang)
      ? config.spanishSlang
      : null;
  const slang = explicitSlang || (variant === 'es-419' ? slangFromTags(tags || systemLocaleTags()) : 'neutral');

  return { variant, slang };
}
