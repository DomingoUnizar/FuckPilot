import assert from 'node:assert/strict';
import fs from 'node:fs';

const CJK_RE = /[\u4e00-\u9fff]/;
const PLACEHOLDER_RE = /\{([a-zA-Z0-9_]+)\}/g;
const ES_ONLY_RE = /\b(ordenador|móvil|móviles|pulsa|pulsad|pulsar|ratón|vosotros|vosotras|gilipollas|hostia|hostias|coño|mola|molan|currar|curro|guay|coger)\b|\b(?<!\w)tío\b|\bvale\b(?!\s+la\s+pena)/iu;
const LATAM_ONLY_RE = /\b(computadora|computadoras|celular|celulares|ahorita|chido|chida|pendejo|pendeja|güey|wey|boludo|boluda|platicar|carro|carros|chamba|laburo)\b/iu;
const INLINE_LANG_RE = /===\s*'en'\s*\?|===\s*'zh'\s*\?|lang\s*===\s*'zh'|\bsay\s*\(|\.zh\s*\|\|/g;

function extractPlaceholders(str) {
  const out = new Set();
  for (const m of String(str).matchAll(PLACEHOLDER_RE)) out.add(m[1]);
  return out;
}

function collectStrings(val, out = []) {
  if (typeof val === 'string') {
    out.push(val);
  } else if (Array.isArray(val)) {
    for (const item of val) collectStrings(item, out);
  } else if (val && typeof val === 'object') {
    for (const item of Object.values(val)) collectStrings(item, out);
  }
  return out;
}

function assertShapeMatch(enVal, esVal, label) {
  if (typeof enVal === 'string') {
    assert.equal(typeof esVal, 'string', `${label}: expected string`);
    const enPh = [...extractPlaceholders(enVal)].sort();
    const esPh = [...extractPlaceholders(esVal)].sort();
    assert.deepEqual(esPh, enPh, `${label}: placeholder mismatch`);
    return;
  }
  if (typeof enVal === 'function') {
    assert.equal(typeof esVal, 'function', `${label}: expected function`);
    assert.equal(esVal.length, enVal.length, `${label}: function arity mismatch`);
    return;
  }
  if (Array.isArray(enVal)) {
    assert.ok(Array.isArray(esVal), `${label}: expected array`);
    assert.equal(esVal.length, enVal.length, `${label}: array length mismatch`);
    for (let i = 0; i < enVal.length; i++) {
      assertShapeMatch(enVal[i], esVal[i], `${label}[${i}]`);
    }
    return;
  }
  if (enVal && typeof enVal === 'object') {
    assert.ok(esVal && typeof esVal === 'object' && !Array.isArray(esVal), `${label}: expected object`);
    const enKeys = Object.keys(enVal).sort();
    const esKeys = Object.keys(esVal).sort();
    assert.deepEqual(esKeys, enKeys, `${label}: nested object keys mismatch`);
    for (const k of enKeys) {
      assertShapeMatch(enVal[k], esVal[k], `${label}.${k}`);
    }
  }
}

export function assertCatalogComplete(catalogs, { name = 'catalog', allowSame = [], allowRegionalWaivers = [] } = {}) {
  const zh = catalogs?.zh || {};
  const en = catalogs?.en || {};
  const es = catalogs?.es || {};
  const esES = catalogs?.['es-ES'] || {};
  const es419 = catalogs?.['es-419'] || {};
  const sameSet = new Set(allowSame);
  const waiverSet = new Set(allowRegionalWaivers);

  const unionZhEn = new Set([...Object.keys(zh), ...Object.keys(en)]);
  const missingEs = [...unionZhEn].filter((k) => !Object.prototype.hasOwnProperty.call(es, k));
  assert.deepEqual(missingEs, [], `${name}: keys from (zh ∪ en) missing in es`);

  const enSet = new Set(Object.keys(en));
  for (const [variant, overrides] of [['es-ES', esES], ['es-419', es419]]) {
    const extra = Object.keys(overrides).filter((k) => !enSet.has(k));
    assert.deepEqual(extra, [], `${name}: ${variant} has keys not in en`);
  }

  for (const [label, cat] of [['es', es], ['es-ES', esES], ['es-419', es419]]) {
    for (const [k, val] of Object.entries(cat)) {
      for (const s of collectStrings(val)) {
        assert.ok(!CJK_RE.test(s), `${name}: CJK characters found in ${label}.${k}: ${s}`);
      }
    }
  }

  const effectiveES = { ...es, ...esES };
  const effective419 = { ...es, ...es419 };

  for (const k of Object.keys(en)) {
    const enVal = en[k];
    for (const [variant, eff] of [['es-ES', effectiveES], ['es-419', effective419]]) {
      const esVal = eff[k];
      assertShapeMatch(enVal, esVal, `${name}.${variant}.${k}`);

      if (typeof enVal === 'string' && typeof esVal === 'string' && !sameSet.has(k)) {
        assert.notEqual(esVal, enVal, `${name}.${variant}.${k}: untranslated (matches en)`);
      }

      if (!waiverSet.has(k)) {
        const strings = collectStrings(esVal);
        if (variant === 'es-419') {
          for (const s of strings) {
            assert.ok(!ES_ONLY_RE.test(s), `${name}.es-419.${k}: ES-only term found in "${s}"`);
          }
        } else {
          for (const s of strings) {
            assert.ok(!LATAM_ONLY_RE.test(s), `${name}.es-ES.${k}: LatAm-only term found in "${s}"`);
          }
        }
      }
    }
  }
}

export function assertNoInlineLangTernaries(files) {
  const hits = [];
  for (const file of files) {
    const src = fs.readFileSync(file, 'utf8');
    const lines = src.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      INLINE_LANG_RE.lastIndex = 0;
      const m = INLINE_LANG_RE.exec(lines[i]);
      if (m) hits.push(`${file}:${i + 1}: matched "${m[0]}"`);
    }
  }
  assert.equal(hits.length, 0, `Inline language ternaries found:\n${hits.join('\n')}`);
}
