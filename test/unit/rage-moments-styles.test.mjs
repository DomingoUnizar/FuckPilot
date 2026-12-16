import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  MOMENT_TEMPLATES,
  MOMENT_CONCRETE_TEMPLATES,
  MOMENT_RATIOS,
  MOMENT_TEMPLATE_DEFAULT_RATIO,
  momentTemplateKey,
  momentRatioKey,
  recommendMomentStyle,
  resolveMomentStyle,
  randomMomentStyleChoice,
} = await import('../../dashboard/js/moment-styles.js');
const { templateVariant } = await import('../../dashboard/js/moment-kit.js');

test('style catalog exposes duel + five new templates, four social ratios and i18n keys', () => {
  assert.deepEqual(MOMENT_TEMPLATES, ['auto', 'duel', 'arcade', 'newspaper', 'wanted', 'manga', 'minimal']);
  assert.deepEqual(MOMENT_CONCRETE_TEMPLATES, ['duel', 'arcade', 'newspaper', 'wanted', 'manga', 'minimal']);
  assert.deepEqual(MOMENT_RATIOS, ['auto', '4:5', '1:1', '9:16', '16:9']);
  assert.deepEqual(MOMENT_TEMPLATE_DEFAULT_RATIO, {
    duel: '4:5', arcade: '16:9', newspaper: '4:5', wanted: '4:5', manga: '4:5', minimal: '9:16',
  });
  assert.equal(momentTemplateKey('wanted'), 'shareTemplateWanted');
  assert.equal(momentTemplateKey('unknown'), 'shareTemplateDuel');
  assert.equal(momentRatioKey('9:16'), 'shareRatio916');
  assert.equal(momentRatioKey('unknown'), 'shareRatioAuto');
});

test('auto recommendation follows real record signals in priority order', () => {
  // admit / recovered → manga
  assert.deepEqual(recommendMomentStyle({ aftermath: { admitted: true, recovered: true }, severity: 5, momentType: 'fake_done' }),
    { template: 'manga', ratio: '4:5', reasonKey: 'shareRecManga' });
  assert.deepEqual(recommendMomentStyle({ aftermath: { recovered: true }, severity: 2, momentType: 'facepalm', roast: 'x' }),
    { template: 'manga', ratio: '4:5', reasonKey: 'shareRecManga' });
  // relapse → arcade, even if also stubborn
  assert.equal(recommendMomentStyle({ aftermath: { relapse: true }, momentType: 'stubborn' }).template, 'arcade');
  assert.equal(recommendMomentStyle({ aftermath: { relapse: true } }).ratio, '16:9');
  // stubborn → newspaper
  assert.deepEqual(recommendMomentStyle({ momentType: 'stubborn', severity: 5, evidence: 'exit 1' }),
    { template: 'newspaper', ratio: '4:5', reasonKey: 'shareRecNewspaper' });
  // severe + evidence → wanted
  assert.deepEqual(recommendMomentStyle({ momentType: 'facepalm', severity: 4, evidence: 'git diff empty', roast: '短' }),
    { template: 'wanted', ratio: '4:5', reasonKey: 'shareRecWanted' });
  // short facepalm roast → minimal
  assert.deepEqual(recommendMomentStyle({ momentType: 'facepalm', severity: 2, roast: '刷新十次？你改的是薛定谔的按钮？', evidence: 'no diff' }),
    { template: 'minimal', ratio: '9:16', reasonKey: 'shareRecMinimal' });
  // fake done (low severity, no follow-up) → arcade
  assert.deepEqual(recommendMomentStyle({ momentType: 'fake_done', severity: 3, evidence: 'tests fail', roast: '长'.repeat(60) }),
    { template: 'arcade', ratio: '16:9', reasonKey: 'shareRecArcade' });
  // long quote + evidence without higher-priority signal → newspaper
  assert.equal(recommendMomentStyle({
    momentType: 'facepalm', severity: 2, agentQuote: 'a'.repeat(100), evidence: 'b'.repeat(80), roast: 'c'.repeat(60),
  }).template, 'newspaper');
  // short roast fallback → minimal; no signals → arcade
  assert.equal(recommendMomentStyle({ momentType: 'other', severity: 2, roast: '就这？' }).template, 'minimal');
  assert.equal(recommendMomentStyle({ momentType: 'other', severity: 3, roast: 'd'.repeat(60) }).template, 'arcade');
});

test('resolveMomentStyle honours auto/manual template and ratio selections', () => {
  const stubborn = { momentType: 'stubborn', severity: 3, evidence: 'x' };
  const auto = resolveMomentStyle(stubborn, { template: 'auto', ratio: 'auto' });
  assert.equal(auto.template, 'newspaper');
  assert.equal(auto.ratio, '4:5');
  assert.equal(auto.templateChoice, 'auto');
  assert.equal(auto.ratioChoice, 'auto');
  assert.equal(auto.recommended.template, 'newspaper');

  const autoExplicitRatio = resolveMomentStyle(stubborn, { template: 'auto', ratio: '9:16' });
  assert.equal(autoExplicitRatio.template, 'newspaper');
  assert.equal(autoExplicitRatio.ratio, '9:16');

  const manual = resolveMomentStyle(stubborn, { template: 'minimal', ratio: 'auto' });
  assert.equal(manual.template, 'minimal');
  assert.equal(manual.ratio, '9:16');
  assert.equal(manual.templateChoice, 'minimal');

  const duelDefault = resolveMomentStyle(stubborn, { template: 'duel', ratio: 'auto' });
  assert.equal(duelDefault.template, 'duel');
  assert.equal(duelDefault.ratio, '4:5');

  // Unknown selections fall back safely instead of producing an empty canvas
  const bogus = resolveMomentStyle(stubborn, { template: 'bogus', ratio: 'bogus' });
  assert.equal(bogus.template, 'duel');
  assert.equal(bogus.ratio, '4:5');
  const bogusAuto = resolveMomentStyle(stubborn, { template: 'auto', ratio: 'bogus' });
  assert.equal(bogusAuto.template, 'newspaper');
  assert.equal(bogusAuto.ratio, '4:5');
});

test('random style choice excludes the current template and stays in the catalog', () => {
  for (const current of MOMENT_CONCRETE_TEMPLATES) {
    const seen = new Set();
    for (let i = 0; i < 30; i++) {
      const pick = randomMomentStyleChoice(current, () => (i + 0.5) / 30);
      assert.notEqual(pick.template, current);
      assert.ok(MOMENT_CONCRETE_TEMPLATES.includes(pick.template));
      assert.ok(['4:5', '1:1', '9:16', '16:9'].includes(pick.ratio));
      assert.ok(Number.isInteger(pick.variantSeed) && pick.variantSeed >= 0 && pick.variantSeed <= 2);
      seen.add(pick.template);
    }
    assert.equal(seen.size, MOMENT_CONCRETE_TEMPLATES.length - 1, `all other templates reachable from ${current}`);
  }
  const edge = randomMomentStyleChoice('arcade', () => 0);
  assert.deepEqual(edge, { template: 'duel', ratio: '4:5', variantSeed: 0 });
  const high = randomMomentStyleChoice('arcade', () => 0.999999);
  assert.equal(high.template, 'minimal');
  assert.equal(high.ratio, '16:9');
  assert.equal(high.variantSeed, 2);
});

test('templateVariant is deterministic and varies across records, variants and templates', () => {
  const card = { id: 'c1', ts: 1765800000000, severity: 4, momentType: 'fake_done' };
  const other = { id: 'c2', ts: 1765800000000, severity: 4, momentType: 'fake_done' };
  for (const tpl of MOMENT_CONCRETE_TEMPLATES) {
    const a = templateVariant(card, tpl, 0, 3);
    assert.equal(templateVariant(card, tpl, 0, 3), a, 'deterministic for same input');
    assert.ok(Number.isInteger(a) && a >= 0 && a < 3);
    assert.notEqual(templateVariant(card, tpl, 1, 3), a, 'shuffle variant seed changes the variant');
    assert.notEqual(templateVariant(card, tpl, 2, 3), templateVariant(card, tpl, 1, 3));
  }
  const variants = new Set();
  for (let i = 0; i < 24; i++) {
    variants.add(templateVariant({ id: `card_${i}`, ts: 1765800000000 + i }, 'arcade', 0, 3));
  }
  assert.equal(variants.size, 3, 'same template spreads records across all internal variants');
  assert.notEqual(templateVariant(card, 'arcade', 0, 3), templateVariant(other, 'arcade', 0, 3));
});