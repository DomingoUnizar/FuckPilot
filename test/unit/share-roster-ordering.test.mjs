import test from 'node:test';
import assert from 'node:assert/strict';
import { isolate } from './helpers.mjs';

const env = isolate('share-roster-ordering');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const { saveConfig } = await import('../../src/config.mjs');
const { appendRecord, readRecords, isCountedRoast } = await import('../../src/store.mjs');
const { buildMetaTargets } = await import('../../src/meta.mjs');
const { buildShareCards } = await import('../../src/share.mjs');

saveConfig({ uiLanguage: 'zh', port: 0, dailyCallLimit: 50, dailyBudgetUSD: 5 });

const base = Date.now();
const rec = (over) => ({
  ts: base,
  sessionId: 's1',
  adapter: 'claude-code',
  agentName: 'Claude Code',
  model: 'claude-sonnet',
  verdict: 'roast',
  source: 'auto',
  delivered: true,
  deliveredVia: 'cli',
  deliveryStatus: 'confirmed',
  severity: 4,
  crimes: ['lazy'],
  roast: '又在摸鱼。',
  ...over,
});

const shareOf = (records) => buildShareCards(records.filter(isCountedRoast), { limit: 0 });
const metaOf = (records) => buildMetaTargets(records, { limit: 30, confirmed: () => true });

test('equal timestamps and severity sort deterministically; repeated/concurrent calls keep share and meta tags in sync', async () => {
  // Same ts and same severity on purpose; d is chronologically first and gets #0001.
  const records = [
    rec({ id: 'b', ts: base + 1000 }),
    rec({ id: 'a', ts: base + 1000 }),
    rec({ id: 'd', ts: base }),
    rec({ id: 'c', ts: base + 1000 }),
  ];
  const frozen = structuredClone(records);
  const expectedOrder = ['b', 'a', 'c', 'd'];
  const expectedTags = { b: '#0002', a: '#0003', c: '#0004', d: '#0001' };

  const firstCards = shareOf(records);
  assert.deepEqual(firstCards.map((c) => c.id), expectedOrder, 'newest first, serial breaks exact timestamp ties');
  assert.deepEqual(firstCards.map((c) => [c.id, c.tag]), expectedOrder.map((id) => [id, expectedTags[id]]));

  const firstTargets = metaOf(records);
  const targetTags = Object.fromEntries(firstTargets.map((t) => [t.id, t.tag]));
  assert.deepEqual(targetTags, expectedTags, 'meta targets use the same roster numbers');
  assert.deepEqual(firstTargets.map((t) => t.id), expectedOrder, 'meta target tie-breaking matches share cards');

  const baseline = JSON.stringify({
    cards: firstCards.map((c) => [c.id, c.tag, c.ts, c.serial]),
    targets: firstTargets.map((t) => [t.id, t.tag, t.ts, t.serial]),
  });
  for (let i = 0; i < 300; i += 1) {
    const cards = shareOf(records);
    const targets = metaOf(records);
    assert.equal(JSON.stringify({
      cards: cards.map((c) => [c.id, c.tag, c.ts, c.serial]),
      targets: targets.map((t) => [t.id, t.tag, t.ts, t.serial]),
    }), baseline);
  }

  const concurrent = await Promise.all(Array.from({ length: 50 }, async () => {
    await Promise.resolve();
    return [shareOf(records).map((c) => [c.id, c.tag]), metaOf(records).map((t) => [t.id, t.tag])];
  }));
  for (const [cards, targets] of concurrent) {
    assert.equal(JSON.stringify([cards, targets]), JSON.stringify([
      firstCards.map((c) => [c.id, c.tag]),
      firstTargets.map((t) => [t.id, t.tag]),
    ]));
  }
  assert.deepEqual(records, frozen, 'building cards/targets must not mutate shared record objects');
});

test('whitespace-only roasts are excluded from both rosters and never shift share/meta tags', () => {
  const records = [
    rec({ id: 'b', ts: base + 1000, roast: '妈的，又在摸鱼。' }),
    rec({ id: 'blank', ts: base + 2000, roast: '   \t\n' }),
    rec({ id: 'a', ts: base + 3000, roast: '测试红着就喊全绿？' }),
    rec({ id: 'failed', ts: base + 4000, delivered: true, deliveryStatus: 'failed', deliveryError: 'boom' }),
    rec({ id: 'legacy', ts: base + 5000, deliveredVia: 'hook', deliveryStatus: undefined }),
  ];

  const cards = shareOf(records);
  assert.deepEqual(cards.map((c) => [c.id, c.tag]), [['a', '#0002'], ['b', '#0001']]);
  const targets = metaOf(records);
  const targetTags = Object.fromEntries(targets.map((t) => [t.id, t.tag]));
  assert.equal(targetTags.a, '#0002');
  assert.equal(targetTags.b, '#0001');
  assert.equal(targetTags.blank, undefined, 'blank roast is not an auditable target');
  assert.equal(cards.some((c) => c.id === 'blank'), false, 'blank roast does not produce a share card');
  assert.equal(targets.some((t) => t.id === 'failed'), false);
  assert.equal(targetTags.legacy, '');
});

test('cache invalidation after same-millisecond appends keeps both rosters aligned', () => {
  assert.deepEqual(readRecords(), []);
  const ts = base + 10000;
  for (const id of ['r1', 'r2', 'r3']) {
    appendRecord(rec({ id, ts, sessionId: 'same-ms', roast: `炮 ${id}` }));
  }

  const records = readRecords();
  assert.equal(records.length, 3);
  const cards = shareOf(records);
  const targets = metaOf(records);
  assert.deepEqual(cards.map((c) => [c.id, c.tag]), [['r1', '#0001'], ['r2', '#0002'], ['r3', '#0003']]);
  assert.deepEqual(targets.map((t) => [t.id, t.tag]), [['r1', '#0001'], ['r2', '#0002'], ['r3', '#0003']]);

  appendRecord(rec({ id: 'r4', ts, sessionId: 'same-ms', roast: '炮 r4' }));
  const after = readRecords();
  assert.equal(after.length, 4, 'append must invalidate the cached records snapshot');
  const cardsAfter = shareOf(after);
  const targetsAfter = metaOf(after);
  assert.deepEqual(cardsAfter.map((c) => [c.id, c.tag]), [['r1', '#0001'], ['r2', '#0002'], ['r3', '#0003'], ['r4', '#0004']]);
  assert.deepEqual(targetsAfter.map((t) => [t.id, t.tag]), [['r1', '#0001'], ['r2', '#0002'], ['r3', '#0003'], ['r4', '#0004']]);
});

test.after(() => {
  env.cleanup();
});