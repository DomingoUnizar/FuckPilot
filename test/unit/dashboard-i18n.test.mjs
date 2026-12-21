import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCatalogComplete, assertNoInlineLangTernaries } from './i18n-helpers.mjs';
import { CATALOGS } from '../../dashboard/i18n/index.js';
import { createT, localize } from '../../dashboard/i18n/core.js';
import {
  FALLBACK_SLOGANS,
  ANGER_STAGES_FALLBACK,
  STUBBORN_FALLBACK,
  DEMO_SHARE_CARD,
  createI18n,
} from '../../dashboard/js/i18n.js';
import { SHARE_THEMES, shareThemeLabel } from '../../dashboard/js/canvas.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CJK_RE = /[\u4e00-\u9fff]/;
const BANNED_RE = /\b(lamento|disculp(?:a|as)\s+las\s+molestias|entiendo\s+tu\s+frustraci[oó]n|estimad[oa]|te\s+sugiero|te\s+recomiendo|por\s+favor|gracias|como\s+modelo\s+de\s+lenguaje|querid[oa]|bravo|felicidades|se[ñn]oras\s+y\s+se[ñn]ores)\b|j\*der|m\*erda|p\*t[oa]/iu;

const ALLOW_SAME = [
  'voicePatienceNormal',
  'reportRoastsVal',
  'reportCharsVal',
  'stubbornColRoast',
  'shareThemeTerminal',
  'shareWastedMinutes',
  'ecoDoctorWebhooks',
  'ecoEsSlangAR',
  'ecoEsSlangCO',
  'ecoEsSlangCL',
];

function collectStrings(val, out = []) {
  if (typeof val === 'string') out.push(val);
  else if (Array.isArray(val)) for (const item of val) collectStrings(item, out);
  else if (val && typeof val === 'object') for (const v of Object.values(val)) collectStrings(v, out);
  return out;
}

test('dashboard CATALOGS pass assertCatalogComplete, zh/en parity, and Spanish style checks', () => {
  assert.deepEqual(Object.keys(CATALOGS.zh).sort(), Object.keys(CATALOGS.en).sort());
  assertCatalogComplete(CATALOGS, { name: 'dashboard', allowSame: ALLOW_SAME });

  for (const loc of ['es', 'es-ES', 'es-419']) {
    for (const [k, val] of Object.entries(CATALOGS[loc])) {
      for (const s of collectStrings(val)) {
        assert.ok(!BANNED_RE.test(s), `dashboard.${loc}.${k} matched banned phrase: ${s}`);
      }
    }
  }

  const tEs = createT(CATALOGS, 'es-ES');
  const t419 = createT(CATALOGS, 'es-419');

  assert.match(tEs('setupText'), /clave de API \(API key\)/);
  assert.match(t419('setupText'), /clave de API \(API key\)/);
  assert.match(tEs('foundKey'), /ordenador/);
  assert.match(t419('foundKey'), /computadora/);
  assert.match(tEs('petClickThroughLabel'), /ratón/);
  assert.match(t419('petClickThroughLabel'), /mouse/);
  assert.match(tEs('ext2'), /pulsa/);
  assert.match(t419('ext2'), /haz clic/);
  assert.equal(tEs('cost'), 'Coste');
  assert.equal(t419('cost'), 'Costo');
  assert.match(tEs('quickRoast'), /bronca/i);
  assert.match(t419('quickRoast'), /putear/i);
  assert.notEqual(tEs('lang'), CATALOGS.en.lang);
  assert.notEqual(t419('lang'), CATALOGS.en.lang);
  assert.equal(tEs('lang'), 'LATAM');
  assert.equal(t419('lang'), 'ZH');
  assert.equal(t419('whyMad'), 'Motivo de la puteada');
  assert.match(t419('quickRoastNothing'), /se salva/);
  assert.match(t419('voiceEvolveLenShort', { n: 10 }), /promedio/);
  assert.doesNotMatch(t419('ext1'), /[«»]/);
  assert.equal(ANGER_STAGES_FALLBACK[3].label['es-419'], 'Encabronado');

  let currentLang = 'es-ES';
  const i18n = createI18n(() => currentLang, () => ({}));
  assert.equal(i18n.ago(Date.now() - 120_000), 'hace 2 min');
  currentLang = 'es-419';
  assert.equal(i18n.ago(Date.now() - 10_000), 'ahora mismo');
});

test('dashboard source files contain no inline language ternaries', () => {
  assertNoInlineLangTernaries([
    path.join(ROOT, 'dashboard', 'app.js'),
    path.join(ROOT, 'dashboard', 'js', 'cards.js'),
    path.join(ROOT, 'dashboard', 'js', 'canvas.js'),
    path.join(ROOT, 'dashboard', 'js', 'i18n.js'),
    path.join(ROOT, 'dashboard', 'pet.js'),
  ]);
});

test('dashboard fallback structures and SHARE_THEMES include complete non-CJK Spanish entries', () => {
  const esLocs = ['es', 'es-ES', 'es-419'];

  assert.ok(FALLBACK_SLOGANS.length >= 4);
  for (const [idx, slogan] of FALLBACK_SLOGANS.entries()) {
    for (const loc of esLocs) {
      const val = slogan[loc];
      assert.equal(typeof val, 'string', `FALLBACK_SLOGANS[${idx}].${loc} missing`);
      assert.ok(val.trim().length > 0, `FALLBACK_SLOGANS[${idx}].${loc} empty`);
      assert.ok(!CJK_RE.test(val), `FALLBACK_SLOGANS[${idx}].${loc} has CJK`);
      assert.notEqual(val, slogan.en, `FALLBACK_SLOGANS[${idx}].${loc} matches en`);
    }
  }

  assert.equal(ANGER_STAGES_FALLBACK.length, 6);
  for (const stage of ANGER_STAGES_FALLBACK) {
    for (const loc of esLocs) {
      for (const field of ['label', 'sample']) {
        const val = stage[field]?.[loc];
        assert.equal(typeof val, 'string', `ANGER_STAGES_FALLBACK[${stage.min}].${field}.${loc} missing`);
        assert.ok(val.trim().length > 0, `ANGER_STAGES_FALLBACK[${stage.min}].${field}.${loc} empty`);
        assert.ok(!CJK_RE.test(val), `ANGER_STAGES_FALLBACK[${stage.min}].${field}.${loc} has CJK`);
        assert.notEqual(val, stage[field].en, `ANGER_STAGES_FALLBACK[${stage.min}].${field}.${loc} matches en`);
      }
    }
  }

  assert.equal(STUBBORN_FALLBACK.length, 6);
  for (const item of STUBBORN_FALLBACK) {
    for (const loc of esLocs) {
      for (const field of ['name', 'agentExample', 'roastStyle']) {
        const val = item[field]?.[loc];
        assert.equal(typeof val, 'string', `STUBBORN_FALLBACK[${item.id}].${field}.${loc} missing`);
        assert.ok(val.trim().length > 0, `STUBBORN_FALLBACK[${item.id}].${field}.${loc} empty`);
        assert.ok(!CJK_RE.test(val), `STUBBORN_FALLBACK[${item.id}].${field}.${loc} has CJK`);
        assert.notEqual(val, item[field].en, `STUBBORN_FALLBACK[${item.id}].${field}.${loc} matches en`);
        assert.ok(!BANNED_RE.test(val), `STUBBORN_FALLBACK[${item.id}].${field}.${loc} matched banned phrase`);
      }
    }
  }

  for (const loc of esLocs) {
    const w = DEMO_SHARE_CARD.wastedLabel?.[loc];
    assert.equal(w, '8 min');
    const st = DEMO_SHARE_CARD.shareText?.[loc];
    assert.equal(typeof st, 'string', `DEMO_SHARE_CARD.shareText.${loc} missing`);
    assert.ok(st.trim().length > 0);
    assert.ok(!CJK_RE.test(st), `DEMO_SHARE_CARD.shareText.${loc} has CJK`);
    assert.notEqual(st, DEMO_SHARE_CARD.shareText.en);
  }

  for (const [themeId, labels] of Object.entries(SHARE_THEMES)) {
    for (const loc of esLocs) {
      const val = labels[loc];
      assert.equal(typeof val, 'string', `SHARE_THEMES.${themeId}.${loc} missing`);
      assert.ok(val.trim().length > 0);
      assert.ok(!CJK_RE.test(val), `SHARE_THEMES.${themeId}.${loc} has CJK`);
      assert.equal(shareThemeLabel(themeId, loc), localize(labels, loc));
    }
  }
});

test('local samples cover each built-in style, level and locale without consuming user text', async () => {
  const { PERSONAS } = await import('../../src/catalog.mjs');
  const { localLine } = await import('../../dashboard/js/local-demo.js');
  for (const language of ['zh', 'en', 'es-ES', 'es-419']) {
    for (const id of Object.keys(PERSONAS)) {
      const levels = new Set();
      for (let fire = 1; fire <= 5; fire++) {
        const first = localLine(language, id, fire, 0);
        const second = localLine(language, id, fire, 1);
        assert.equal(first.known, id !== 'personal');
        assert.ok(first.text && second.text);
        assert.notEqual(first.text, second.text);
        if (language !== 'zh') assert.doesNotMatch(first.text + second.text, CJK_RE);
        levels.add(first.text);
      }
      assert.equal(levels.size, 5);
    }
    assert.equal(localLine(language, 'custom-voice', 3).known, false);
  }
});
