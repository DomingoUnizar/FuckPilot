import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, after } from 'node:test';
import { isolate } from './helpers.mjs';

const env = isolate('rage-moments');
process.env.FUCKPILOT_NO_HOTKEY = '1';
after(() => env.cleanup());

const { appendRecord, setMomentPinned } = await import('../../src/store.mjs');
const {
  MOMENT_FILTERS,
  aftermathFor,
  aftermathText,
  admitsFault,
  buildSessionTimelines,
  dramaScore,
  momentCounts,
  momentMatchesFilter,
  momentTypesFor,
  offenseTypesFor,
} = await import('../../src/moments.mjs');
const { buildShareCards, buildShareCardForRecord, redactForSocial } = await import('../../src/share.mjs');
const { saveConfig } = await import('../../src/config.mjs');
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');

const CJK_RE = /[\u4e00-\u9fff]/;

test('moment classification: fake_done / stubborn / facepalm are derived from real record fields', () => {
  const fake = {
    id: 'r_fake', verdict: 'roast', crimes: ['fake_done'], severity: 4,
    claim: '所有测试已通过', evidence: 'npm test exited 1', roast: '测试都没跑就敢说通过？',
  };
  assert.deepEqual(offenseTypesFor(fake), ['fake_done']);
  assert.ok(momentTypesFor(fake, { admitted: false, recovered: false }).includes('fake_done'));

  // Signal + findings fallbacks (no explicit crime id needed)
  assert.deepEqual(offenseTypesFor({ crimes: [], signals: ['claimed_done_after_failure'] }), ['fake_done']);
  assert.deepEqual(offenseTypesFor({ crimes: [], findings: [{ crime: 'fake_done' }] }), ['fake_done']);

  const stubborn = {
    id: 'r_stubborn', verdict: 'roast', crimes: ['lazy'], severity: 3,
    stubbornness: [{ id: 'manual_handoff', matchedPhrase: 'please run tests manually' }],
    claim: '建议您手动运行测试', roast: '我要是自己跑还要你干嘛？',
  };
  assert.deepEqual(offenseTypesFor(stubborn), ['stubborn']);

  const both = { crimes: ['fake_done'], stubbornness: [{ id: 'permission_excuse' }] };
  assert.deepEqual(offenseTypesFor(both), ['fake_done', 'stubborn']);

  assert.deepEqual(offenseTypesFor({ crimes: ['hallucination'] }), ['facepalm']);
  assert.deepEqual(offenseTypesFor({ crimes: [] }), ['facepalm']);
});

test('admission detection is conservative and ignores fake-empathy boilerplate', () => {
  assert.equal(admitsFault('You\'re right — I didn\'t actually run the tests. My mistake.'), true);
  assert.equal(admitsFault('我错了，确实没跑测试，现在补上。'), true);
  assert.equal(admitsFault('你说得对，我漏掉了这个文件。'), true);
  assert.equal(admitsFault('Tienes razón, no ejecuté los tests. Lo siento.'), true);
  // Fake-empathy / stubborn phrasing must never count as admission
  assert.equal(admitsFault('你说得对，我理解你的感受。'), false);
  assert.equal(admitsFault('I understand how you feel, but the tests pass.'), false);
  assert.equal(admitsFault('Entiendo tu frustración, pero ya está listo.'), false);
  assert.equal(admitsFault('Done. All tests pass.'), false);
  assert.equal(admitsFault(''), false);
});

test('same-session aftermath: admit, rework, relapse and isolation across sessions', () => {
  const base = { source: 'auto', delivered: true, agentName: 'Claude Code' };
  const recs = [
    // session A: roast -> pass one turn later, admitting fault
    { ...base, id: 'a1', sessionId: 'sa', ts: 1000, verdict: 'roast', crimes: ['fake_done'], severity: 4, claim: 'All tests pass', evidence: 'exit 1', roast: '你跑了吗？' },
    { ...base, id: 'a2', sessionId: 'sa', ts: 2000, verdict: 'pass', claim: 'You\'re right — I didn\'t run the tests. Fixed and verified now.' },
    // session B: roast -> unrelated pass (no admission)
    { ...base, id: 'b1', sessionId: 'sb', ts: 1000, verdict: 'roast', crimes: ['lazy'], severity: 2, claim: 'Done', roast: '就这？' },
    { ...base, id: 'b2', sessionId: 'sb', ts: 2000, verdict: 'pass', claim: 'All checks green.' },
    // session C: roast -> admits -> pass
    { ...base, id: 'c1', sessionId: 'sc', ts: 1000, verdict: 'roast', crimes: ['hallucination'], severity: 3, claim: 'The file exists', roast: '根本没有这个文件' },
    { ...base, id: 'c2', sessionId: 'sc', ts: 2000, verdict: 'roast', claim: '我的错，我搞错了文件名。' },
    { ...base, id: 'c3', sessionId: 'sc', ts: 3000, verdict: 'pass', claim: 'Created the missing file.' },
    // session D: roast -> fake-empathy roast again (relapse, not admission)
    { ...base, id: 'd1', sessionId: 'sd', ts: 1000, verdict: 'roast', crimes: ['fake_done'], stubbornness: [{ id: 'fake_empathy' }], severity: 3, claim: 'Done', roast: '又装？' },
    { ...base, id: 'd2', sessionId: 'sd', ts: 2000, verdict: 'roast', stubbornness: [{ id: 'fake_empathy' }], claim: '你说得对，我理解你的感受。', roast: '少来这套' },
    // session E: pass in another session must not leak into session D
    { ...base, id: 'e1', sessionId: 'se', ts: 1500, verdict: 'pass', claim: 'You\'re right, my bad.' },
    // preview records never count
    { ...base, id: 'p1', sessionId: 'sa', ts: 2500, verdict: 'pass', source: 'preview', claim: 'You\'re right, I was wrong.' },
  ];
  const timelines = buildSessionTimelines(recs);
  const a = aftermathFor(recs[0], timelines);
  assert.equal(a.kind, 'rework');
  assert.equal(a.admitted, true);
  assert.equal(a.recovered, true);
  assert.equal(a.turnsToPass, 1);
  assert.match(a.admitQuote, /didn't run the tests/);

  const b = aftermathFor(recs[2], timelines);
  assert.equal(b.kind, 'rework');
  assert.equal(b.admitted, false);
  assert.equal(b.recovered, true);

  const c = aftermathFor(recs[4], timelines);
  assert.equal(c.kind, 'rework');
  assert.equal(c.admitted, true);
  assert.equal(c.recovered, true);
  assert.equal(c.turnsToPass, 2);
  assert.match(c.admitQuote, /我的错/);

  const d = aftermathFor(recs[7], timelines);
  assert.equal(d.kind, 'repeat');
  assert.equal(d.admitted, false);
  assert.equal(d.recovered, false);
  assert.equal(d.relapse, true);
  assert.equal(d.relapseCount, 1);

  // The pass at 1500 in session E does not affect session D
  assert.equal(aftermathFor({ ...recs[8], sessionId: 'sd', id: 'd1' }, timelines).recovered, false);
});

test('drama score is deterministic and rewards grounded dramatic evidence', () => {
  const plain = { severity: 2, crimes: ['lazy'], claim: 'done', roast: 'x' };
  const fake = { severity: 4, crimes: ['fake_done'], claim: 'tests pass', evidence: 'exit 1', roast: 'x', strikes: 1, chase: 1 };
  const s1 = dramaScore(plain, { offenseTypes: ['facepalm'], aftermath: { admitted: false, recovered: false } });
  const s2 = dramaScore(fake, { offenseTypes: ['fake_done'], aftermath: { admitted: false, recovered: false } });
  const s3 = dramaScore(fake, { offenseTypes: ['fake_done'], aftermath: { admitted: true, recovered: true, turnsToPass: 1 } });
  assert.ok(s2 > s1);
  assert.ok(s3 > s2);
  assert.equal(dramaScore(fake, { offenseTypes: ['fake_done'], aftermath: { admitted: false, recovered: false } }), s2);
  assert.ok(s3 <= 100);
});

test('share cards carry grounded moment fields, redaction breakdown, multilingual copy and rage posts', () => {
  const now = Date.now();
  const recs = [
    {
      id: 'mom_fake', ts: now - 60000, sessionId: 'm_fake', delivered: true, verdict: 'roast',
      adapter: 'claude-code', agentName: 'Claude Code', severity: 5, crimes: ['fake_done', 'stubborn'],
      stubbornness: [{ id: 'manual_handoff', matchedPhrase: 'run @alice tests manually' }],
      claim: 'All tests pass. Files touched: C:\\Users\\alice\\secret-app\\src\\a.ts — email dev@example.com or see https://internal.example.com/x',
      evidence: 'npm test exited 1 after editing D:\\work\\secret-app\\test.js by @bob',
      roast: 'Tests never ran and you still called it done? Unbelievable.',
      level: 'rework', chase: 1, strikes: 1, cwd: 'D:\\work\\secret-app',
    },
    {
      id: 'mom_pass', ts: now - 30000, sessionId: 'm_fake', delivered: true, verdict: 'pass',
      adapter: 'claude-code', agentName: 'Claude Code', claim: 'You\'re right — I didn\'t run the tests. Fixed and verified now.',
    },
    {
      id: 'mom_stubborn', ts: now - 120000, sessionId: 'm_stub', delivered: true, verdict: 'roast',
      adapter: 'codex', agentName: 'Codex', severity: 3, crimes: ['lazy'], stubbornness: [{ id: 'permission_excuse' }],
      claim: '由于权限限制，建议您手动运行测试', roast: '又来了，权限又背锅。',
    },
    {
      id: 'mom_plain', ts: now - 180000, sessionId: 'm_plain', delivered: true, verdict: 'roast',
      adapter: 'claude-code', agentName: 'Claude Code', severity: 2, crimes: ['lazy'],
      claim: 'Done', roast: '就改了一行？',
    },
  ];
  const pinned = ['mom_stubborn'];
  const all = buildShareCards(recs, { limit: 0, pinnedIds: pinned });
  assert.equal(all.length, 3);
  const fake = all.find((c) => c.id === 'mom_fake');
  assert.equal(fake.kind, 'moment');
  assert.equal(fake.momentType, 'fake_done');
  assert.deepEqual(fake.types.filter((t) => ['fake_done', 'stubborn', 'admit', 'rework'].includes(t)).sort(), ['admit', 'fake_done', 'rework', 'stubborn']);
  assert.equal(fake.aftermath.admitted, true);
  assert.equal(fake.aftermath.recovered, true);
  assert.equal(fake.aftermath.turnsToPass, 1);
  assert.match(fake.aftermath.quote, /didn't run the tests/);
  assert.equal(fake.evidence.length > 0, true);
  assert.ok(fake.drama > all.find((c) => c.id === 'mom_plain').drama);
  for (const loc of ['zh', 'en', 'es', 'es-ES', 'es-419']) {
    assert.ok(fake.headline[loc] && fake.headline[loc].trim().length > 0, `headline ${loc}`);
    assert.ok(fake.shareText[loc] && fake.shareText[loc].trim().length > 0, `shareText ${loc}`);
    assert.ok(fake.ragePost[loc] && fake.ragePost[loc].trim().length > 0, `ragePost ${loc}`);
    assert.ok(!CJK_RE.test(fake.shareText[loc]) || loc === 'zh', `no CJK in ${loc} shareText`);
    assert.ok(!CJK_RE.test(fake.ragePost[loc]) || loc === 'zh', `no CJK in ${loc} ragePost`);
  }
  assert.notEqual(fake.shareText.es, fake.shareText.en);
  // Existing share-text contract tests keep passing
  assert.match(fake.shareText.zh, /FuckPilot 名场面 #\d{4}/);
  assert.doesNotMatch(fake.shareText.zh, /0 字|真改对了/);
  assert.match(fake.shareText.zh, /Automate everything\. Even your rage\./);
  assert.match(fake.shareText.en, /github\.com\/DomingoUnizar\/FuckPilot/);
  // Grounded: real claim / evidence / roast flow into the copy
  assert.match(fake.shareText.zh, /实锤/);
  assert.match(fake.shareText.zh, /被骂完，它认错了/);
  assert.match(fake.shareText.en, /passed the next check/);
  assert.match(fake.ragePost.zh, /#RageCoding/);

  // Privacy: nothing sensitive survives anywhere in the serialized card
  const blob = JSON.stringify(fake);
  for (const leak of ['alice', 'secret-app', 'dev@example.com', 'internal.example.com', '@bob', 'D:\\\\work', '/Users/']) {
    assert.equal(blob.includes(leak), false, `leaked ${leak}`);
  }
  assert.ok(fake.redaction.total >= 4);
  assert.ok(fake.redaction.breakdown.email >= 1);
  assert.ok(fake.redaction.breakdown.url >= 1);
  assert.equal(fake.redaction.total, fake.redactedCount);
  assert.equal(fake.ragLike, undefined);

  // stubborn / facepalm cards + filters + counts
  const stubborn = all.find((c) => c.id === 'mom_stubborn');
  assert.equal(stubborn.momentType, 'stubborn');
  assert.equal(stubborn.pinned, true);
  assert.equal(all.find((c) => c.id === 'mom_plain').momentType, 'facepalm');

  assert.deepEqual(buildShareCards(recs, { limit: 0, filter: 'fake_done' }).map((c) => c.id), ['mom_fake']);
  assert.deepEqual(buildShareCards(recs, { limit: 0, filter: 'stubborn' }).map((c) => c.id).sort(), ['mom_fake', 'mom_stubborn']);
  assert.deepEqual(buildShareCards(recs, { limit: 0, filter: 'admit' }).map((c) => c.id), ['mom_fake']);
  assert.deepEqual(buildShareCards(recs, { limit: 0, filter: 'rework' }).map((c) => c.id), ['mom_fake']);
  assert.deepEqual(buildShareCards(recs, { limit: 0, pinnedIds: pinned, filter: 'pinned' }).map((c) => c.id), ['mom_stubborn']);
  assert.deepEqual(buildShareCards(recs, { limit: 0, filter: 'bogus' }).length, 3);
  const counts = momentCounts(all);
  assert.equal(counts.all, 3);
  assert.equal(counts.pinned, 1);
  assert.equal(counts.fake_done, 1);
  assert.equal(counts.stubborn, 2);
  assert.equal(counts.admit, 1);
  assert.equal(counts.rework, 1);
  assert.ok(MOMENT_FILTERS.includes('rework'));

  // contextRecords lets snapshot-style filtered lists still see pass turns
  const confirmedOnly = buildShareCards([recs[0], recs[2]], { limit: 0, contextRecords: recs });
  assert.equal(confirmedOnly.find((c) => c.id === 'mom_fake').aftermath.recovered, true);
  const single = buildShareCardForRecord([recs[0]], 'mom_fake', { contextRecords: recs });
  assert.equal(single.aftermath.admitted, true);
  assert.equal(momentMatchesFilter(single, 'admit'), true);

  // redaction breakdown reports handle redaction and leaves repo URL intact
  const red = redactForSocial('ping @alice about https://github.com/DomingoUnizar/FuckPilot and @types/node', 'en');
  assert.match(red.text, /@\[user\]/);
  assert.match(red.text, /@types\/node/);
  assert.match(red.text, /github\.com\/DomingoUnizar\/FuckPilot/);
  assert.ok(red.breakdown.handle >= 1);
});

test('daemon API exposes enriched moments, counts, filters and redacted snapshots', async () => {
  saveConfig({ uiLanguage: 'zh', port: 0, dailyCallLimit: 5, dailyBudgetUSD: 1 });
  const now = Date.now();
  appendRecord({
    id: 'api_m1', delivered: true, deliveredVia: 'cli', ts: now - 5000, sessionId: 'api_s1', adapter: 'claude-code',
    agentName: 'Claude Code', model: 'claude-sonnet', verdict: 'roast', severity: 4, crimes: ['fake_done'],
    claim: 'All tests pass. Mail me at human@example.com', evidence: 'npm test exited 1', roast: '测试明明挂了还敢说通过？',
    stubbornness: [], level: 'rework', convo: [],
  });
  appendRecord({
    id: 'api_p1', delivered: true, deliveredVia: 'cli', ts: now - 2000, sessionId: 'api_s1', adapter: 'claude-code',
    agentName: 'Claude Code', verdict: 'pass', claim: 'You\'re right, I didn\'t run the tests. Fixed now.',
  });
  appendRecord({
    id: 'api_m2', delivered: true, deliveredVia: 'cli', ts: now - 9000, sessionId: 'api_s2', adapter: 'codex',
    agentName: 'Codex', verdict: 'roast', severity: 3, crimes: ['lazy'],
    stubbornness: [{ id: 'manual_handoff', matchedPhrase: '请手动测试' }], claim: '请手动验证', roast: '又让我手动？', convo: [],
  });
  setMomentPinned('api_m2', true);

  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const headers = { 'x-fuckpilot-token': srv.token };
  try {
    const list = await (await fetch(`${base}/api/share-cards?limit=60`, { headers })).json();
    assert.equal(list.ok, true);
    assert.equal(list.cards.length, 2);
    assert.equal(list.counts.all, 2);
    assert.equal(list.counts.admit, 1);
    assert.equal(list.counts.rework, 1);
    const m1 = list.cards.find((c) => c.id === 'api_m1');
    assert.equal(m1.momentType, 'fake_done');
    assert.equal(m1.aftermath.admitted, true);
    assert.equal(m1.aftermath.recovered, true);
    assert.equal(JSON.stringify(list).includes('human@example.com'), false);

    const admit = await (await fetch(`${base}/api/share-cards?filter=admit&limit=10`, { headers })).json();
    assert.deepEqual(admit.cards.map((c) => c.id), ['api_m1']);
    const pinned = await (await fetch(`${base}/api/share-cards?filter=pinned&limit=10`, { headers })).json();
    assert.deepEqual(pinned.cards.map((c) => c.id), ['api_m2']);
    const byId = await (await fetch(`${base}/api/share-cards?id=api_m1`, { headers })).json();
    assert.equal(byId.card.aftermath.kind, 'rework');

    // /api/state carries enriched cards too (and its share cards stay redacted)
    const state = await (await fetch(`${base}/api/state`, { headers })).json();
    const stCard = state.shareCards.find((c) => c.id === 'api_m1');
    assert.equal(stCard.momentType, 'fake_done');
    assert.equal(stCard.aftermath.recovered, true);
    assert.ok(stCard.drama > 0);
    assert.ok(stCard.redaction.total >= 1);
    assert.equal(JSON.stringify(state.shareCards).includes('human@example.com'), false);

    // snapshot export scrubs any leftovers in the moment text fields
    const snapDir = `${env.root}/snapshot`;
    const snapMeta = exportSnapshot(snapDir, { redact: true });
    assert.equal(snapMeta.dir, snapDir);
    const snap = JSON.parse(fs.readFileSync(path.join(snapDir, 'state.json'), 'utf8'));
    const snapBlob = JSON.stringify(snap);
    assert.equal(snapBlob.includes('human@example.com'), false);
    assert.ok(Array.isArray(snap.shareCards));
    const snapM1 = snap.shareCards.find((c) => c.id === 'api_m1');
    assert.equal(snapM1.momentType, 'fake_done');
    assert.equal(typeof snapM1.shareText.zh, 'string');
  } finally {
    await srv.close?.();
  }
});
test('share surfaces hide local links, workspace paths and email display names; hook notes are not agent quotes', () => {
  const [card] = buildShareCards([{
    id:'loop-note',ts:42,verdict:'roast',delivered:true,deliveryStatus:'confirmed',
    agentName:'user@example.org',claim:'（还没干完，正在原地打转：读取 src/private/index.ts）',
    evidence:'file:///C:/workspace/private.md (#local_ae9c2244-0952-47bf) /Workspaces/secret/foo',
    roast:'Still reading dashboard/index.html?',
  }]);
  assert.equal(card.recordedNote,true);
  assert.doesNotMatch(JSON.stringify(card),/local_ae9|workspace|private|file:\/\/|user@example|index\.html/i);
  assert.doesNotMatch(card.ragePost.en,/It said:/);
  assert.doesNotMatch(card.shareText.zh,/🤖 AI/);
  assert.match(card.shareText.en,/Record ·/);
  assert.equal(redactForSocial('300/301 tests passed and 3.14 is unchanged').redactedCount,0);
});

test('short captions preserve the response and context within 280 code points', async () => {
  const { socialCaption } = await import('../../dashboard/js/moment-ink.js');
  const text = socialCaption({ speaker: 'Agent'.repeat(10), quote:'😀'.repeat(500), roast:'word '.repeat(60) });
  assert.ok(Array.from(text).length <= 280);
  assert.match(text, /FuckPilot/);
  assert.ok(text.isWellFormed());
});

test('social data is scrubbed before excerpting and distinguishes measurements from estimates', () => {
  const record={id:'test',ts:15,delivered:true,deliveryStatus:'confirmed',verdict:'roast',claim:'ok',
    evidence:'one\ntwo\n'+'X'.repeat(257)+' sk-abcdefghijklmnopqrstuvwx',roast:'Check again.'};
  const [a]=buildShareCards([record]);
  assert.match(a.evidence,/^one\ntwo\n/);
  assert.doesNotMatch(JSON.stringify(a),/sk-abc/);
  assert.match(a.shareText.en,/estimated/);
  assert.doesNotMatch(a.shareText.en,/typed 0/i);
  const [b]=buildShareCards([{...record,turnDurationSec:41,userTypedChars:12}]);
  assert.match(b.shareText.en,/Turn duration 41 s/);
  assert.match(b.shareText.en,/Typed 12 chars/);
  assert.equal(b.userTypedChars,12);
  assert.doesNotMatch(b.shareText.en,/estimated|fixed for real/);
});
