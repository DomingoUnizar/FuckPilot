import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  UI_LOCALES,
  UI_LOCALE_NAMES,
  SLANGS,
  normalizeUiLocale,
  localeFromList,
  fallbackChain,
  localize,
  createT,
  intlTag,
  formatNumber,
  formatPercent,
  formatUSD,
  formatDate,
  formatTime,
  formatRelative,
  slangFromTags,
  systemLocaleTags,
  resolveUiLocale,
  requestLocale,
  resolveSpanish,
} from '../../src/i18n/index.mjs';
import { CATALOGS } from '../../dashboard/i18n/index.js';
import { STRINGS, createI18n } from '../../dashboard/js/i18n.js';
import { resolveLanguage, systemUiLocale, chrome, LANG_INFO } from '../../src/lang.mjs';
import { DEFAULT_CONFIG, sanitizeConfig } from '../../src/config.mjs';
import { LANGUAGES } from '../../src/catalog.mjs';
import { assertCatalogComplete, assertNoInlineLangTernaries } from './i18n-helpers.mjs';

test('normalizeUiLocale and localeFromList handle POSIX, regional tags, and defaults', () => {
  assert.deepEqual(UI_LOCALES, ['zh', 'en', 'es-ES', 'es-419']);
  assert.equal(UI_LOCALE_NAMES['es-ES'], 'Español (España)');
  assert.equal(UI_LOCALE_NAMES['es-419'], 'Español (Latinoamérica)');
  assert.deepEqual(SLANGS, ['neutral', 'MX', 'AR', 'CO', 'CL']);

  assert.equal(normalizeUiLocale('es-MX'), 'es-419');
  assert.equal(normalizeUiLocale('es_AR.UTF-8'), 'es-419');
  assert.equal(normalizeUiLocale('es-US'), 'es-419');
  assert.equal(normalizeUiLocale('es-CO'), 'es-419');
  assert.equal(normalizeUiLocale('es-CL'), 'es-419');
  assert.equal(normalizeUiLocale('es'), 'es-ES');
  assert.equal(normalizeUiLocale('es-ES'), 'es-ES');
  assert.equal(normalizeUiLocale('ca-ES'), 'es-ES');
  assert.equal(normalizeUiLocale('gl-ES'), 'es-ES');
  assert.equal(normalizeUiLocale('eu-ES'), 'es-ES');
  assert.equal(normalizeUiLocale('zh-TW'), 'zh');
  assert.equal(normalizeUiLocale('zh_CN.UTF-8'), 'zh');
  assert.equal(normalizeUiLocale('en-GB'), 'en');
  assert.equal(normalizeUiLocale('fr-FR'), null);
  assert.equal(normalizeUiLocale('C.UTF-8'), null);
  assert.equal(normalizeUiLocale(''), null);
  assert.equal(normalizeUiLocale(null), null);

  assert.equal(localeFromList(['fr-FR', 'es_MX.UTF-8', 'zh-CN']), 'es-419');
  assert.equal(localeFromList(['fr-FR', 'de-DE']), 'en');
  assert.equal(localeFromList([]), 'en');
});

test('fallbackChain never sends Spanish to zh', () => {
  assert.deepEqual(fallbackChain('es-ES'), ['es-ES', 'es', 'en']);
  assert.deepEqual(fallbackChain('es-419'), ['es-419', 'es', 'en']);
  assert.deepEqual(fallbackChain('es'), ['es', 'es-ES', 'es-419', 'en']);
  assert.deepEqual(fallbackChain('es-MX'), ['es-419', 'es', 'en']);
  assert.deepEqual(fallbackChain('zh'), ['zh', 'en']);
  assert.deepEqual(fallbackChain('zh-CN'), ['zh-CN', 'zh', 'en']);
  assert.deepEqual(fallbackChain('zh-TW'), ['zh-TW', 'zh', 'en']);
  assert.deepEqual(fallbackChain('yue'), ['yue', 'zh', 'en']);
  assert.deepEqual(fallbackChain('en'), ['en']);
  assert.deepEqual(fallbackChain('en-GB'), ['en']);
  assert.deepEqual(fallbackChain('unknown'), ['en']);
  assert.ok(!fallbackChain('es-ES').includes('zh'));
  assert.ok(!fallbackChain('es-419').includes('zh'));
  assert.ok(!fallbackChain('es').includes('zh'));
});

test('intlTag normalizes canonical and legacy locale tags', () => {
  assert.equal(intlTag('zh'), 'zh-CN');
  assert.equal(intlTag('zh-CN'), 'zh-CN');
  assert.equal(intlTag('zh-TW'), 'zh-CN');
  assert.equal(intlTag('es'), 'es-ES');
  assert.equal(intlTag('es-ES'), 'es-ES');
  assert.equal(intlTag('es-MX'), 'es-419');
  assert.equal(intlTag('es-419'), 'es-419');
  assert.equal(intlTag('en'), 'en-US');
  assert.equal(intlTag('en-GB'), 'en-US');
});

test('createT replaces all placeholders, supports functions, and warns once per missing key', () => {
  let activeLocale = 'es-ES';
  const catalogs = {
    en: {
      repeatVar: '{n} of {n} items',
      plural: ({ count }) => (count === 1 ? '1 file' : `${count} files`),
      onlyEn: 'English fallback',
      arr: ['a', 'b'],
    },
    es: {
      repeatVar: '{n} de {n} elementos',
      plural: ({ count }) => (count === 1 ? '1 archivo' : `${count} archivos`),
    },
    'es-ES': {
      onlyES: 'Solo España',
    },
    'es-419': {},
    zh: {
      repeatVar: '{n} / {n} 项',
    },
  };
  const t = createT(catalogs, () => activeLocale);
  assert.equal(t('repeatVar', { n: 5 }), '5 de 5 elementos');
  assert.equal(t('plural', { count: 1 }), '1 archivo');
  assert.equal(t('plural', { count: 3 }), '3 archivos');
  assert.equal(t('onlyEn'), 'English fallback');
  assert.equal(t('onlyES'), 'Solo España');
  assert.deepEqual(t('arr'), ['a', 'b']);

  activeLocale = 'es-419';
  assert.equal(t('onlyEn'), 'English fallback');

  const warnings = [];
  const origWarn = console.warn;
  console.warn = (msg) => warnings.push(msg);
  try {
    assert.equal(t('missing.key.xyz'), 'missing.key.xyz');
    assert.equal(t('missing.key.xyz'), 'missing.key.xyz');
  } finally {
    console.warn = origWarn;
  }
  assert.equal(warnings.length, 1);
});

test('localize resolves fallback chains and never leaks zh into Spanish when en exists', () => {
  assert.equal(localize({ zh: '中文', en: 'English' }, 'es-419'), 'English');
  assert.equal(localize({ zh: '中文', es: 'Español', en: 'English' }, 'es-ES'), 'Español');
  assert.equal(localize({ 'es-ES': 'Ordenador', es: 'Equipo', en: 'Computer' }, 'es-ES'), 'Ordenador');
  assert.equal(localize({ 'zh-CN': '简体', en: 'English' }, 'zh'), '简体');
  assert.equal(localize({ zh: '中', en: 'EN' }, 'zh-CN'), '中');
  assert.equal(localize({ es: 'ES', en: 'EN' }, 'es'), 'ES');
  assert.equal(localize({ zh: '只有中文' }, 'es-419'), '只有中文');
  assert.equal(localize('literal', 'en'), 'literal');
  assert.equal(localize(null, 'en'), '');
});

test('resolveSpanish follows all 6 precedence levels and slangFromTags', () => {
  assert.equal(slangFromTags(['es_MX.UTF-8']), 'MX');
  assert.equal(slangFromTags(['es-AR']), 'AR');
  assert.equal(slangFromTags(['es-UY']), 'AR');
  assert.equal(slangFromTags(['es-CO']), 'CO');
  assert.equal(slangFromTags(['es-CL']), 'CL');
  assert.equal(slangFromTags(['es-ES']), 'neutral');
  assert.equal(slangFromTags(['en-US']), 'neutral');

  // 1. explicit config.spanishVariant wins over everything
  assert.deepEqual(
    resolveSpanish(
      { spanishVariant: 'es-ES', language: 'es-419', spanishSlang: 'MX' },
      { uiLocale: 'es-419', text: 'ustedes computadora ahorita', tags: ['es-MX'] },
    ),
    { variant: 'es-ES', slang: 'MX' },
  );

  // 2. config.language fixed to es-ES / es-419
  assert.deepEqual(
    resolveSpanish({ language: 'es-ES' }, { uiLocale: 'es-419', text: 'ustedes ahorita', tags: ['es-MX'] }),
    { variant: 'es-ES', slang: 'neutral' },
  );
  assert.deepEqual(
    resolveSpanish({ language: 'es-419' }, { uiLocale: 'es-ES', text: 'vale tío ordenador', tags: ['es-AR'] }),
    { variant: 'es-419', slang: 'AR' },
  );

  // 3. uiLocale when es-*
  assert.deepEqual(
    resolveSpanish({ spanishVariant: 'auto', language: 'auto' }, { uiLocale: 'es-ES', text: 'ustedes computadora ahorita', tags: ['es-MX'] }),
    { variant: 'es-ES', slang: 'neutral' },
  );

  // 4. strong text cues (score >= 2)
  assert.equal(
    resolveSpanish({}, { uiLocale: 'en', text: 'vale tío, vosotros mirad el ordenador', tags: ['es-MX'] }).variant,
    'es-ES',
  );
  assert.equal(
    resolveSpanish({}, { uiLocale: 'en', text: 'ustedes revisen la computadora ahorita', tags: ['es-ES'] }).variant,
    'es-419',
  );
  // Weak single cue (score = 1) falls through to system tags
  assert.equal(
    resolveSpanish({}, { uiLocale: 'en', text: 'vale, arregla esto', tags: ['es-MX'] }).variant,
    'es-419',
  );

  // 5. system tags es-*
  assert.equal(
    resolveSpanish({}, { uiLocale: 'en', text: 'arregla el error por favor', tags: ['es-ES'] }).variant,
    'es-ES',
  );

  // 6. default 'es-419'
  assert.deepEqual(
    resolveSpanish({}, { uiLocale: 'en', text: 'arregla el error por favor', tags: ['en-US'] }),
    { variant: 'es-419', slang: 'neutral' },
  );
});

test('systemLocaleTags, resolveUiLocale, requestLocale, and resolveLanguage work end to end', () => {
  const tags = systemLocaleTags({
    env: { FUCKPILOT_UI_LANG: 'C.UTF-8', LC_ALL: 'es_MX.UTF-8', LANG: 'en_US.UTF-8' },
    intl: 'zh-CN',
  });
  assert.deepEqual(tags, ['es_MX.UTF-8', 'en_US.UTF-8', 'zh-CN']);

  assert.equal(resolveUiLocale({ uiLanguage: 'auto' }, { tags }), 'es-419');
  assert.equal(resolveUiLocale({ uiLanguage: 'es' }, { tags }), 'es-ES');
  assert.equal(resolveUiLocale({ uiLanguage: 'zh' }, { tags }), 'zh');
  assert.equal(systemUiLocale({ env: { FUCKPILOT_UI_LANG: 'es-ES' }, intl: 'en-US' }), 'es-ES');

  assert.equal(requestLocale({ headers: { 'x-fuckpilot-locale': 'es-419' } }, { uiLanguage: 'zh' }), 'es-419');
  assert.equal(requestLocale({ headers: {} }, { uiLanguage: 'zh' }), 'zh');

  assert.equal(resolveLanguage({ language: 'es' }, { request: 'vale tío, mira el ordenador', uiLocale: 'en' }), 'es-ES');
  assert.equal(resolveLanguage({ language: 'auto' }, { request: 'ustedes revisen la computadora ahorita por favor', uiLocale: 'en' }), 'es-419');
  assert.ok(chrome('es-ES').roast);
  assert.ok(chrome('es-419').crimes.fake_done);
  assert.equal(LANG_INFO['es-ES'].zh, '西班牙语（西班牙本土口语）');
  assert.equal(LANG_INFO['es-419'].zh, '西班牙语（拉美口语）');
  assert.ok(LANG_INFO.es);
});

test('config and catalog support es-ES, es-419, spanishVariant, and spanishSlang', () => {
  assert.equal(DEFAULT_CONFIG.spanishVariant, 'auto');
  assert.equal(DEFAULT_CONFIG.spanishSlang, 'auto');
  assert.ok(LANGUAGES['es-ES']);
  assert.ok(LANGUAGES['es-419']);
  assert.ok(LANGUAGES.es);

  const sanitized = sanitizeConfig({
    ...DEFAULT_CONFIG,
    uiLanguage: 'es',
    spanishVariant: 'es-ES',
    spanishSlang: 'MX',
    language: 'es-419',
  });
  assert.equal(sanitized.uiLanguage, 'es-ES');
  assert.equal(sanitized.spanishVariant, 'es-ES');
  assert.equal(sanitized.spanishSlang, 'MX');
  assert.equal(sanitized.language, 'es-419');

  const invalid = sanitizeConfig({
    ...DEFAULT_CONFIG,
    uiLanguage: 'fr',
    spanishVariant: 'es-ZZ',
    spanishSlang: 'PE',
  });
  assert.equal(invalid.uiLanguage, 'auto');
  assert.equal(invalid.spanishVariant, 'auto');
  assert.equal(invalid.spanishSlang, 'auto');
});

test('dashboard/js/i18n.js keeps zh/en parity and exposes Intl helpers', () => {
  assert.deepEqual(Object.keys(STRINGS.zh).sort(), Object.keys(STRINGS.en).sort());
  assert.equal(STRINGS, CATALOGS);

  let lang = 'zh';
  const i18nZh = createI18n(() => lang, () => ({ catalog: { crimes: { fake_done: { zh: '虚假完成', en: 'Fake "done"' } } } }));
  assert.equal(i18nZh.t('quickRoastOk', { target: 'Codex' }), '🔥 已替你向 Codex 开喷');
  assert.equal(i18nZh.num(12345), '12,345');
  assert.equal(i18nZh.crimeName('fake_done'), '虚假完成');
  assert.equal(i18nZh.intlTag(), 'zh-CN');
  assert.equal(i18nZh.ago(Date.now() - 10_000), '刚刚');

  lang = 'en';
  assert.equal(i18nZh.t('quickRoastOk', { target: 'Codex' }), '🔥 Roasted Codex');
  assert.equal(i18nZh.crimeName('fake_done'), 'Fake "done"');
  assert.equal(i18nZh.intlTag(), 'en-US');
  assert.equal(i18nZh.ago(Date.now() - 10_000), 'just now');
});

test('Intl formatters produce valid localized output across zh, en, es-ES, es-419', () => {
  const sampleTs = Date.UTC(2026, 3, 15, 14, 30, 0);
  const now = sampleTs + 5 * 60 * 1000;
  const observed = {};
  for (const loc of UI_LOCALES) {
    observed[loc] = {
      intlTag: intlTag(loc),
      number: formatNumber(12345.67, loc),
      percent: formatPercent(75, loc),
      usdTiny: formatUSD(0.0002, loc),
      usdNormal: formatUSD(1.5, loc),
      date: formatDate(sampleTs, loc, { timeZone: 'UTC', dateStyle: 'medium' }),
      time: formatTime(sampleTs, loc, { timeZone: 'UTC' }),
      relative: formatRelative(sampleTs, loc, now),
    };
    assert.ok(observed[loc].number.length > 0);
    assert.ok(observed[loc].percent.includes('75'));
    assert.ok(observed[loc].usdTiny.includes('0') && observed[loc].usdTiny.includes('2'));
    assert.ok(observed[loc].date.length > 0);
    assert.ok(observed[loc].time.length > 0);
    assert.ok(observed[loc].relative.length > 0);
  }
  console.log('Observed Node ICU Intl output:', JSON.stringify(observed));
});

test('i18n-helpers enforce catalog completeness, regional lint, and inline ternary ban', () => {
  const validCatalogs = {
    zh: { greeting: '你好 {name}', noun: '电脑' },
    en: { greeting: 'Hello {name}', noun: 'Computer' },
    es: { greeting: 'Hola {name}', noun: 'Equipo' },
    'es-ES': { noun: 'Ordenador' },
    'es-419': { noun: 'Computadora' },
  };
  assertCatalogComplete(validCatalogs, { name: 'valid' });

  // Regional lint should reject Spain term in es-419
  assert.throws(() => {
    assertCatalogComplete({
      ...validCatalogs,
      'es-419': { noun: 'Ordenador' },
    }, { name: 'bad-regional' });
  }, /ES-only term/);

  // Waiver allows exempted regional term
  assertCatalogComplete({
    ...validCatalogs,
    'es-419': { noun: 'Ordenador' },
  }, { name: 'waived', allowRegionalWaivers: ['noun'] });

  // Inline ternary scanner detects bad pattern and passes clean file
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-i18n-helper-'));
  try {
    const cleanFile = path.join(tmpDir, 'clean.mjs');
    const dirtyFile = path.join(tmpDir, 'dirty.mjs');
    fs.writeFileSync(cleanFile, 'export const label = localize(item, locale);\n');
    fs.writeFileSync(dirtyFile, "export const label = lang === 'en' ? 'A' : 'B';\n");
    assertNoInlineLangTernaries([cleanFile]);
    assert.throws(() => assertNoInlineLangTernaries([dirtyFile]), /Inline language ternaries/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
