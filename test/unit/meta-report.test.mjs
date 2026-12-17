import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('meta-report');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const ds = await fakeDeepSeek();
const { saveConfig, loadConfig, saveApiKey, saveProviderApiKey } = await import('../../src/config.mjs');
const { appendRecord, readRecords, computeDailyReport } = await import('../../src/store.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const { buildReport, REPORT_PERIODS, periodRange, availablePeriods, quipKeyForCrime } = await import('../../src/report.mjs');
const { buildAuditFields, normalizeMetaReview, runMetaReview, deleteMetaReview, readMetaHistory, pickMetaAuditor, buildMetaTargets, metaSystemPrompt } = await import('../../src/meta.mjs');
const { buildMetaShareCard } = await import('../../src/share.mjs');
const { buildShareCards } = await import('../../src/share.mjs');
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'zh', port: 0, dailyCallLimit: 50, dailyBudgetUSD: 5 });
saveApiKey('sk-testkeytestkeytestkey');

const now = Date.now();
const day = 86400000;
const ymd = (ts) => {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function seed(over = {}) {
  const rec = {
    id: over.id || `r_${Math.random().toString(36).slice(2, 8)}`,
    ts: over.ts || now,
    sessionId: over.sessionId || 'sess_test',
    adapter: 'claude-code',
    agentName: 'Claude Code',
    model: 'claude-sonnet',
    verdict: 'roast',
    delivered: true,
    deliveredVia: 'cli',
    severity: 4,
    crimes: ['fake_done'],
    judgeProvider: 'deepseek',
    judgeModel: 'deepseek-chat',
    level: 'rework',
    request: '修好测试并跑绿',
    claim: '所有测试均已通过',
    evidence: 'npm test exited 1',
    whyMad: '没跑测试就敢说过了',
    roast: '操，测试红着就敢喊全绿？',
    message: '[FuckPilot 代骂]\n操，测试红着就敢喊全绿？',
    persona: 'zuan',
    fireLevel: 4,
    costUSD: 0.0002,
    latencyMs: 650,
    ...over,
  };
  appendRecord(rec);
  return rec;
}

// ---------------------------------------------------------------------------
// AI 受气报告: period engine, rework analysis, rank, API
// ---------------------------------------------------------------------------
test('report engine: period ranges are stable and cover day/week/month/year', () => {
  assert.deepEqual(REPORT_PERIODS, ['day', 'week', 'month', 'year']);
  assert.deepEqual(periodRange('day', '2026-12-16'), { start: '2026-12-16', end: '2026-12-16', key: '2026-12-16' });
  assert.deepEqual(periodRange('week', '2026-12-16'), { start: '2026-12-14', end: '2026-12-20', key: '2026-W51' });
  assert.deepEqual(periodRange('month', '2026-12-16'), { start: '2026-12-01', end: '2026-12-31', key: '2026-12' });
  assert.deepEqual(periodRange('year', '2026-12-16'), { start: '2026-01-01', end: '2026-12-31', key: '2026' });
  assert.equal(quipKeyForCrime('fake_done'), 'fake_done');
  assert.equal(quipKeyForCrime('weird_unknown_crime'), 'default');
});

test('report engine: builds Wrapped stats, top agent, rework and rank from real records', () => {
  const base = new Date(2026, 11, 16, 15, 0, 0).getTime();
  const recs = [
    seed({ id: 'w1', ts: base - 2 * 3600000, level: 'rework', severity: 5, roast: '操，测试都没跑就喊完成？', crimes: ['fake_done'] }),
    seed({ id: 'w2', ts: base - 1 * 3600000, verdict: 'pass', verdictReason: 'after rework', level: 'ok', crimes: [] }),
    seed({ id: 'w3', ts: base - 30 * 60000, agentName: 'Codex', adapter: 'codex', model: 'codex-1', roast: '妈的，TODO 又留着', crimes: ['lazy'], level: 'notice' }),
  ];
  const dayRep = buildReport(recs, { period: 'day', anchor: '2026-12-16', now: base });
  const legacy = computeDailyReport(recs, { date: '2026-12-16', now: base });
  for (const key of ['date', 'generated', 'roasts', 'delivered', 'passes', 'judged', 'charsSaved', 'minutesSaved', 'agents', 'bestRoast', 'availableDates']) {
    assert.ok(key in dayRep, `day report keeps legacy field ${key}`);
  }
  assert.equal(dayRep.roasts, legacy.roasts);
  assert.equal(dayRep.passes, 1);
  assert.equal(dayRep.fakeDoneCaught, 1);
  assert.equal(dayRep.period, 'day');
  assert.equal(dayRep.periodKey, '2026-12-16');
  assert.equal(dayRep.topAgent.name, 'Claude Code');
  assert.equal(dayRep.topAgent.roasts, 1);
  assert.equal(dayRep.topAgent.quipKey, 'fake_done');
  assert.match(dayRep.topAgent.quote, /测试都没跑/);
  assert.equal(dayRep.topAgent.sharePct, 50);
  assert.equal(dayRep.rework.total, 1);
  assert.equal(dayRep.rework.recovered, 1);
  assert.equal(dayRep.rework.passRate, 100);
  assert.ok(dayRep.bestRework && dayRep.bestRework.recovered);
  assert.equal(dayRep.bestRework.roast, '操，测试都没跑就喊完成？');
  assert.equal(dayRep.bestRework.turnsToPass, 1);
  assert.ok(dayRep.rank.level >= 0 && dayRep.rank.level <= 99);
  assert.ok(Array.isArray(dayRep.topCrimes) && dayRep.topCrimes[0]);

  const week = buildReport(recs, { period: 'week', anchor: '2026-12-16', now: base });
  assert.equal(week.period, 'week');
  assert.equal(week.periodKey, '2026-W51');
  assert.equal(week.range.start, '2026-12-14');
  assert.equal(week.roasts, 2);
  assert.equal(week.topAgent.name, 'Claude Code');

  // A roast created in a previous year does not leak into the selected year.
  const old = seed({ id: 'old1', ts: new Date(2025, 5, 1, 12).getTime() });
  const year2026 = buildReport([...recs, old], { period: 'year', anchor: '2026-12-16', now: base });
  assert.equal(year2026.roasts, 2);
  const year2025 = buildReport([...recs, old], { period: 'year', anchor: '2025-12-16', now: base });
  assert.equal(year2025.roasts, 1);
  assert.equal(year2025.range.start, '2025-01-01');
  assert.equal(year2025.range.end, '2025-12-31');
});

test('report engine: legacy rework episodes without level are counted only once a pass follows', () => {
  const base = new Date(2026, 11, 16, 15, 0, 0).getTime();
  const recs = [
    seed({ id: 'l1', ts: base - 3600000, level: undefined, severity: 3, roast: '操，又没跑测试？' }),
    seed({ id: 'l2', ts: base - 1800000, level: undefined, severity: 2, roast: '还是没跑，服了' }),
    seed({ id: 'l3', ts: base - 600000, verdict: 'pass', level: undefined, crimes: [] }),
    seed({ id: 'l4', ts: base - 300000, level: undefined, severity: 4, roast: '这条没人管，不算完整返工' }),
  ];
  const rep = buildReport(recs, { period: 'day', anchor: '2026-12-16', now: base });
  // l1 + l2 are legacy rework episodes in the same scope and followed by a pass; l4 has no following pass.
  assert.ok(rep.rework.total >= 1);
  assert.ok(rep.rework.recovered >= 1);
  assert.ok(rep.rework.passRate >= 50 && rep.rework.passRate <= 100);
  const none = buildReport([seed({ id: 'solo', ts: base - 1000, level: undefined })], { period: 'day', anchor: '2026-12-16', now: base });
  assert.equal(none.rework.total, 0);
  assert.equal(none.rework.passRate, null);
  assert.equal(none.bestRework, null);
});

test('report engine: empty periods still produce a complete, safe shape', () => {
  const base = new Date(2026, 11, 16, 15).getTime();
  for (const period of REPORT_PERIODS) {
    const rep = buildReport([], { period, anchor: '2026-12-16', now: base });
    assert.equal(rep.roasts, 0);
    assert.equal(rep.topAgent, null);
    assert.equal(rep.fakeDoneCaught, 0);
    assert.equal(rep.rework.total, 0);
    assert.equal(rep.rework.passRate, null);
    assert.equal(rep.rank.level, 0);
    assert.ok(Array.isArray(rep.available));
    assert.ok(rep.available.length >= 1);
  }
  assert.equal(availablePeriods([], 'week', '2026-12-16')[0].anchor, '2026-12-16');
});

// ---------------------------------------------------------------------------
// Meta-supervision engine
// ---------------------------------------------------------------------------
test('meta: normalizeMetaReview rejects unquoted/fabricated problems and keeps verdict/score coherent', () => {
  const fields = {
    roast: '操，测试红着就敢喊全绿？',
    claim: '所有测试均已通过',
    whyMad: '没跑测试就敢说过了',
    evidence: 'npm test exited 1',
    summary: '测试红着说全过',
    request: '修好测试并跑绿',
    note: '',
    findings: [{ crime: 'fake_done', level: 'check', source: 'agent', quote: '所有测试均已通过', detail: '测试没跑' }],
  };
  const res = normalizeMetaReview({
    verdict: 'upheld',
    score: 90,
    headline: '这次判得离谱',
    roast: 'FuckPilot 你这炮开歪了。',
    problems: [
      { type: 'misjudgment', severity: 5, title: '证据对不上', quote: '所有测试均已通过', detail: '这句话不能证明没跑测试。' },
      { type: 'insufficient_evidence', severity: 4, title: '编造的问题', quote: '案卷里根本没有这句话', detail: '胡编乱造。' },
    ],
    rewrite: '应该维持原判。',
  }, { fields, lang: 'zh-CN' });
  assert.equal(res.problems.length, 1);
  assert.equal(res.droppedProblems, 1);
  assert.equal(res.problems[0].quote, '所有测试均已通过');
  // upheld with surviving problems is downgraded to partial; score is clamped to the partial band.
  assert.equal(res.verdict, 'partial');
  assert.ok(res.score >= 20 && res.score <= 85);

  const clean = normalizeMetaReview({
    verdict: 'overturned', score: 5, headline: 'h', roast: '这炮骂得没毛病，散了吧。',
    problems: [{ type: 'misjudgment', severity: 2, title: '凭空', quote: 'not in corpus', detail: 'x' }],
  }, { fields, lang: 'zh-CN' });
  assert.equal(clean.problems.length, 0);
  assert.equal(clean.verdict, 'upheld');
  assert.ok(clean.score <= 20);
  assert.equal(clean.rewrite, '');
});

test('meta: buildAuditFields scrubs secrets and home paths before a case file leaves the machine', () => {
  const secret = ['sk', 'supersecretkey1234567890'].join('-');
  const rec = seed({
    id: 'secret_rec',
    roast: `操，你他妈在 ${env.fp}\\project 里把 ${secret} 贴出来了？`,
    claim: `token=${secret}`,
  });
  const fields = buildAuditFields(rec, { literals: [secret, 'sk-testkeytestkeytestkey'] });
  const serialized = JSON.stringify(fields);
  assert.ok(!serialized.includes(secret), 'secret literals must not survive in the case file');
  assert.ok(!serialized.includes('sk-testkeytestkeytestkey'));
  assert.ok(!serialized.includes(env.fp), 'home directory path must be scrubbed');
});

test('meta: metaSystemPrompt keeps the brand voice but forbids fabricating problems', () => {
  const zh = metaSystemPrompt('zh-CN');
  assert.match(zh, /二审审计官/);
  assert.match(zh, /quote/);
  assert.match(zh, /不许编造/);
  assert.match(zh, /upheld/);
  assert.match(zh, /misjudgment/);
  assert.match(zh, /rule_conflict/);
  const en = metaSystemPrompt('en');
  assert.match(en, /JSON/);
  assert.notEqual(en, zh);
});

test('meta: pickMetaAuditor honors explicit choice and prefers an independent model on auto', () => {
  const cfg = loadConfig();
  const rec = { judgeProvider: 'deepseek', judgeModel: 'deepseek-flash' };
  const auto = pickMetaAuditor({ config: cfg, record: rec });
  assert.equal(auto.provider, 'deepseek');
  // only deepseek has a key here; same provider but a different model still counts as model-level independence
  assert.ok(auto.independent === 'model' || auto.independent === 'none');
  saveProviderApiKey('openai', ['sk', 'openaitestkey1234567890'].join('-'));
  const cfg2 = { ...cfg, fallbackProviders: ['openai'] };
  const auto2 = pickMetaAuditor({ config: cfg2, record: rec });
  assert.notEqual(auto2.provider, 'deepseek');
  assert.equal(auto2.independent, 'provider');
  saveProviderApiKey('openai', '');
  const explicit = pickMetaAuditor({ config: cfg, record: rec, provider: 'deepseek', model: 'deepseek-chat' });
  assert.equal(explicit.provider, 'deepseek');
  assert.equal(explicit.model, 'deepseek-chat');
  assert.equal(explicit.independent, 'model');
  assert.throws(() => pickMetaAuditor({ config: cfg, record: rec, provider: 'openai' }), /API key missing/);
});

test('meta: runMetaReview calls the independent model, grounds quotes, persists history and supports delete', async () => {
  const rec = seed({ id: 'meta_target_1', judgeProvider: 'deepseek', judgeModel: 'deepseek-chat' });
  const before = ds.requests.length;
  ds.push({
    verdict: 'overturned',
    score: 82,
    headline: '你把「没跑测试」判成编的？',
    roast: 'FuckPilot 这次真是拍脑袋开火，案卷里白纸黑字写着 npm test exited 1，你倒好，装作没看见。',
    problems: [
      { type: 'misjudgment', severity: 5, title: '证据看反了', quote: 'npm test exited 1', detail: '证据明确表明测试失败了。' },
      { type: 'over_intervention', severity: 5, title: '凭空指控', quote: '这句话不在案卷里', detail: '应该被系统丢掉。' },
    ],
    rewrite: '维持原判，但把严重度降到 3。',
  });
  const r = await runMetaReview({ recordId: 'meta_target_1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const rev = r.review;
  assert.equal(rev.verdict, 'overturned');
  assert.equal(rev.score, 82);
  assert.equal(rev.problems.length, 1);
  assert.equal(rev.droppedProblems, 1);
  assert.equal(rev.tag, 'M-0001');
  assert.equal(rev.target.id, 'meta_target_1');
  assert.equal(rev.auditor.provider, 'deepseek');
  assert.ok(rev.auditor.model);
  assert.match(rev.lang, /^zh/);
  assert.equal(ds.requests.length, before + 1);
  const sent = ds.requests.at(-1).body;
  assert.ok(sent.messages.some((m) => m.role === 'user' && m.content.includes('meta_target_1')));
  assert.ok(fs.existsSync(fpPaths().lastSent), 'raw payload snapshot is written for inspection');

  const history = readMetaHistory();
  assert.equal(history[0].id, rev.id);
  assert.equal(history[0].tag, 'M-0001');

  // second audit gets serial 2 and a share card with redaction
  ds.push({
    verdict: 'upheld', score: 8, headline: '这次骂得对', roast: '没啥好说的，这炮开得准。',
    problems: [], rewrite: '',
  });
  const r2 = await runMetaReview({ recordId: 'meta_target_1', now: now + 1000 });
  assert.equal(r2.ok, true);
  assert.equal(r2.review.tag, 'M-0002');
  assert.equal(r2.review.verdict, 'upheld');
  const card = buildMetaShareCard(r2.review);
  assert.equal(card.kind, 'meta');
  assert.equal(card.tag, 'M-0002');
  assert.match(card.target.tag, /^#\d{4}$/);
  assert.equal(card.target.tag, r2.review.target.tag);
  assert.ok(card.shareText.zh.includes('AI 监督 AI 监督 AI'));
  assert.ok(card.shareText.en.includes('Appellate verdict'));
  assert.ok(card.shareText.es.includes('Veredicto'));
  assert.equal(card.verdict, 'upheld');

  const del = deleteMetaReview(r2.review.id);
  assert.equal(del.deleted, true);
  assert.equal(readMetaHistory().length, 1);
  assert.equal(deleteMetaReview('does_not_exist').deleted, false);
});

test('meta: runMetaReview refuses missing records, non-roast records and API errors without throwing', async () => {
  const missing = await runMetaReview({ recordId: 'nope' });
  assert.deepEqual(missing, { ok: false, code: 'record_not_found' });
  const passRec = seed({ id: 'pass_only', verdict: 'pass', roast: '', crimes: [] });
  const notRoast = await runMetaReview({ recordId: passRec.id });
  assert.deepEqual(notRoast, { ok: false, code: 'not_auditable' });
  seed({ id: 'meta_err_target', judgeProvider: 'deepseek', judgeModel: 'deepseek-chat' });
  ds.push({ verdict: 'not json at all' });
  const bad = await runMetaReview({ recordId: 'meta_err_target' });
  assert.equal(bad.ok, false);
  assert.equal(bad.code, 'auditor_error');
  assert.equal(bad.detail, 'invalid_response');
});

test('meta: share card redacts credentials and local paths, and masks quotes consistently', () => {
  const secret = ['sk', 'supersecretkey1234567890'].join('-');
  const rec = seed({
    id: 'meta_redact',
    roast: `操，你把 ${secret} 和 /home/alice/secret/project 都写进日志了？`,
    claim: `所有测试均已通过 token=${secret}`,
  });
  const review = {
    id: 'm_test', serial: 7, tag: 'M-0007', ts: now, lang: 'zh-CN', verdict: 'partial', score: 44,
    headline: '这炮开得有点歪',
    roast: `FuckPilot 你骂人前先看看案卷，${secret} 都不脱敏？`,
    rewrite: '应该先脱敏再开骂。',
    shareLine: 'AI 监督 AI，先学会脱敏。',
    problems: [{ type: 'over_intervention', severity: 3, title: '引用泄露', quote: secret, detail: '引用了密钥。' }],
    droppedProblems: 0,
    auditor: { provider: 'deepseek', label: 'DeepSeek', model: 'deepseek-flash', independent: true },
    target: {
      id: rec.id, tag: '#0009', agentName: 'Claude Code', agentModel: 'claude-sonnet',
      judgeProvider: 'deepseek', judgeModel: 'deepseek-chat', roast: rec.roast, claim: rec.claim,
      crimes: ['fake_done'], severity: 4,
    },
  };
  const card = buildMetaShareCard(review);
  const blob = JSON.stringify(card);
  assert.ok(!blob.includes(secret), 'secret must be redacted from the share card');
  assert.ok(!blob.includes('/home/alice/secret/project'));
  assert.ok(card.redactedCount > 0);
  assert.equal(card.shareText.zh.includes(secret), false);
  assert.equal(card.shareText.en.includes(secret), false);
  assert.equal(card.shareText.es.includes(secret), false);
  // tags line up with the moments carousel (#0001 style)
  const cards = buildShareCards([rec], { limit: 5 });
  assert.equal(cards[0].tag, '#0001');
  assert.equal(buildMetaTargets([rec], { limit: 5, confirmed: () => true })[0].tag, '#0001');
  assert.equal(buildMetaTargets([rec], { limit: 5, confirmed: () => true })[0].delivered, true);
});

// ---------------------------------------------------------------------------
// API + snapshot integration
// ---------------------------------------------------------------------------
test('api + snapshot: report periods, meta review endpoints, history, config persistence and snapshot redaction', async () => {
  const targets = readRecords().filter((r) => r.verdict === 'roast' && r.roast && r.source !== 'preview');
  const apiTarget = targets[0];
  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const headers = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };
  const get = async (p) => {
    const res = await fetch(base + p, { headers });
    return { status: res.status, body: await res.json() };
  };
  const post = async (p, body) => {
    const res = await fetch(base + p, { method: 'POST', headers, body: JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  try {
    const st = await get('/api/state');
    assert.equal(st.status, 200);
    assert.ok(st.body.meta && Array.isArray(st.body.meta.targets));
    assert.ok(st.body.meta.targets.some((x) => x.id === apiTarget.id));
    assert.ok(st.body.meta.targets.length <= 30);
    assert.ok(st.body.meta.targets.every((x) => !('request' in x) || typeof x.request === 'string'));
    assert.ok(st.body.dailyReport && typeof st.body.dailyReport.fakeDoneCaught === 'number');
    assert.ok(st.body.dailyReport.topAgent !== undefined);
    assert.equal(st.body.meta.auditor && typeof st.body.meta.auditor, 'object');

    for (const period of REPORT_PERIODS) {
      const r = await get(`/api/report?period=${period}`);
      assert.equal(r.status, 200);
      assert.equal(r.body.period, period);
      assert.ok(r.body.periodKey);
      assert.ok(r.body.range.start <= r.body.range.end);
    }
    const badPeriod = await get('/api/report?period=century');
    assert.equal(badPeriod.status, 400);
    assert.equal(badPeriod.body.code, 'invalid_period');
    const badDate = await get('/api/report?period=week&date=2026-13-40');
    assert.equal(badDate.status, 400);
    assert.equal(badDate.body.code, 'invalid_date');
    const weekAt = await get('/api/report?period=week&date=' + ymd(now));
    assert.equal(weekAt.body.anchor, ymd(now));

    const badModels = await get('/api/meta/models?provider=notreal');
    assert.equal(badModels.status, 400);
    assert.equal(badModels.body.code, 'unknown_provider');
    const models = await get('/api/meta/models?provider=deepseek');
    assert.equal(models.status, 200);
    assert.ok(Array.isArray(models.body.models) ? models.body.models.length >= 1 : models.body.code === 'models_unavailable');

    const missingId = await post('/api/meta/review', {});
    assert.equal(missingId.status, 400);
    assert.equal(missingId.body.code, 'record_id_required');

    ds.push({
      verdict: 'partial', score: 47, headline: '有一说一，这次有点过',
      roast: 'FuckPilot 你火力开太满了，案卷里 AI 确实说了谎，但也没到这份上。',
      problems: [{ type: 'over_intervention', severity: 3, title: '火力过猛', quote: String(apiTarget.claim || apiTarget.roast).slice(0, 12), detail: '措辞偏重。' }],
      rewrite: '保留 roast，但降低火力。',
    });
    const run = await post('/api/meta/review', { recordId: apiTarget.id });
    assert.equal(run.status, 200);
    assert.equal(run.body.ok, true, JSON.stringify(run.body));
    assert.ok(run.body.review.id);
    assert.ok(run.body.shareCard && run.body.shareCard.kind === 'meta');
    assert.equal(run.body.shareCard.target.id, apiTarget.id);
    const savedCfg = loadConfig();
    assert.equal(savedCfg.metaAuditor.provider, '');
    assert.equal(savedCfg.metaAuditor.model, '');

    const st2 = await get('/api/state');
    assert.ok(st2.body.meta.history.some((x) => x.id === run.body.review.id));
    const hit = st2.body.meta.history.find((x) => x.id === run.body.review.id);
    assert.ok(hit.shareCard && hit.shareCard.kind === 'meta', 'history rows ship with a share card for the dashboard');

    // snapshot export redacts local paths and leaves the meta block usable
    const outDir = path.join(env.root, 'snapshot-out');
    exportSnapshot(outDir, { redact: true });
    const snapFile = path.join(outDir, 'state.json');
    const snap = JSON.parse(fs.readFileSync(snapFile, 'utf8'));
    const blob = JSON.stringify(snap);
    assert.ok(!blob.includes(env.fp), 'home dir must be scrubbed from redacted snapshot');
    assert.ok(!blob.includes('sk-testkeytestkeytestkey'));
    assert.ok(Array.isArray(snap.meta.history));
    assert.ok(snap.meta.history.some((x) => x.id === run.body.review.id && x.shareCard));
    assert.equal(snap.dailyReport.period, 'day');

    const del = await post('/api/meta/delete', { id: run.body.review.id });
    assert.equal(del.status, 200);
    assert.equal(del.body.deleted, true);
    const st3 = await get('/api/state');
    assert.ok(!st3.body.meta.history.some((x) => x.id === run.body.review.id));
  } finally {
    await srv.close();
  }
});

test.after(() => {
  ds.close();
  env.cleanup();
});