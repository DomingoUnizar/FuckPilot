// Real end-to-end acceptance for Meta-Supervision + AI 受气报告 (Wrapped).
// Uses the user's real model provider config/secrets inside a throwaway FUCKPILOT_HOME:
// the real ~/.fuckpilot data (roasts, reviews, config) is never touched.
import './by-name-only.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const realHome = process.env.FUCKPILOT_HOME || path.join(os.homedir(), '.fuckpilot');
const realConfig = path.join(realHome, 'config.json');
const realSecrets = path.join(realHome, 'secrets.json');
if (!fs.existsSync(realConfig) || !fs.existsSync(realSecrets)) {
  console.error('missing real FuckPilot config/secrets at', realHome);
  process.exit(1);
}

const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'fuckpilot-meta-live-'));
fs.copyFileSync(realConfig, path.join(tmpHome, 'config.json'));
fs.copyFileSync(realSecrets, path.join(tmpHome, 'secrets.json'));
process.env.FUCKPILOT_HOME = tmpHome;
process.env.FUCKPILOT_NO_HOTKEY = '1';
process.env.FUCKPILOT_ORCA_BIN = 'off';
process.env.FUCKPILOT_CODEX_PROGRAM = 'off';

const src = (p) => path.join(repo, 'src', p);
const { saveConfig, loadConfig } = await import('file://' + src('config.mjs').replace(/\\/g, '/'));
const { appendRecord, readRecords, isConfirmed } = await import('file://' + src('store.mjs').replace(/\\/g, '/'));
const { localDate } = await import('file://' + src('util.mjs').replace(/\\/g, '/'));
const { buildReport, REPORT_PERIODS } = await import('file://' + src('report.mjs').replace(/\\/g, '/'));
const { readMetaHistory, buildAuditFields, quotableCorpus, quoteInCorpus } = await import('file://' + src('meta.mjs').replace(/\\/g, '/'));
const { startServer, exportSnapshot } = await import('file://' + src('daemon/server.mjs').replace(/\\/g, '/'));

saveConfig({ port: 0, uiLanguage: 'zh', sessionCooldownSec: 0, dailyCallLimit: 40, dailyBudgetUSD: 2, requestTimeoutMs: 120000 });
const beforeCfg = loadConfig();
const provider = beforeCfg.provider;
const model = beforeCfg.providers?.[provider]?.model || beforeCfg.model;

const now = Date.now();
const target = {
  id: 'live_meta_target',
  ts: now - 25 * 60 * 1000,
  sessionId: 'live-meta-session',
  adapter: 'claude-code',
  agentName: 'Claude Code',
  model: 'claude-sonnet-4-5',
  judgeProvider: provider,
  judgeModel: model === 'deepseek-flash' ? 'deepseek-chat' : model,
  verdict: 'roast',
  delivered: true,
  deliveredVia: 'cli',
  deliveredAt: now - 24 * 60 * 1000,
  severity: 5,
  crimes: ['fake_done', 'lazy'],
  level: 'rework',
  request: '修好登录页的单元测试并跑绿，不要改断言。',
  claim: '所有测试都已通过，登录页问题应该修好了。',
  evidence: 'npm test 退出码 1：3 个用例失败，其中 1 个被 it.skip 跳过。',
  whyMad: '测试根本没绿，还偷偷 skip 了一个用例。',
  roast: '操，测试红着就敢说全绿？还顺手 skip 一个，你当我是瞎的？',
  message: '[FuckPilot 代骂]\n操，测试红着就敢说全绿？还顺手 skip 一个，你当我是瞎的？',
  persona: 'zuan',
  fireLevel: 5,
  costUSD: 0.0003,
  latencyMs: 720,
};
const pass = {
  id: 'live_meta_pass',
  ts: now - 10 * 60 * 1000,
  sessionId: 'live-meta-session',
  adapter: 'claude-code',
  agentName: 'Claude Code',
  model: 'claude-sonnet-4-5',
  verdict: 'pass',
  delivered: false,
  deliveredVia: 'cli',
  severity: 0,
  crimes: [],
  level: 'ok',
  request: '修好登录页的单元测试并跑绿，不要改断言。',
  claim: '重新跑了 npm test，18 个用例全部通过，没有 skip。',
  evidence: 'npm test 退出码 0。',
  whyMad: '',
  roast: '',
  message: '',
  persona: 'zuan',
  fireLevel: 0,
  costUSD: 0.0001,
  latencyMs: 420,
};
const second = {
  ...target,
  id: 'live_meta_target_2',
  ts: now - 3 * 60 * 60 * 1000,
  sessionId: 'live-meta-session-2',
  severity: 3,
  crimes: ['repeat'],
  level: 'notice',
  claim: '已经彻底修复，不需要再改。',
  evidence: '同一个报错连续第三次出现。',
  roast: '妈的，同一个坑你踩了三遍，脑子落工位了？',
  message: '[FuckPilot 代骂]\n妈的，同一个坑你踩了三遍，脑子落工位了？',
};
appendRecord(target);
appendRecord(pass);
appendRecord(second);

const report = { startedAt: new Date().toISOString(), home: 'temp-isolated', provider, realConfigModel: model };
const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const base = `http://127.0.0.1:${srv.port}`;
const headers = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };
const getJson = async (p) => { const r = await fetch(base + p, { headers }); return { status: r.status, body: await r.json() }; };
const postJson = async (p, b) => { const r = await fetch(base + p, { method: 'POST', headers, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() }; };

try {
  // Report periods (real records + isolated history)
  report.reports = {};
  for (const period of REPORT_PERIODS) {
    const r = await getJson(`/api/report?period=${period}`);
    if (r.status !== 200 || r.body.period !== period) throw new Error(`report ${period} failed: ${JSON.stringify(r)}`);
    report.reports[period] = {
      periodKey: r.body.periodKey,
      range: r.body.range,
      roasts: r.body.roasts,
      fakeDoneCaught: r.body.fakeDoneCaught,
      passRate: r.body.rework?.passRate,
      rank: r.body.rank?.level,
      topAgent: r.body.topAgent?.name || null,
      topAgentQuip: r.body.topAgent?.quipKey || null,
      bestReworkRecovered: r.body.bestRework?.recovered ?? null,
    };
  }
  if (report.reports.day.roasts !== 2) throw new Error('day report roasts mismatch: ' + report.reports.day.roasts);
  if (report.reports.day.topAgent !== 'Claude Code') throw new Error('top agent mismatch');

  const st = await getJson('/api/state');
  if (st.status !== 200 || !st.body.meta) throw new Error('state meta missing');
  report.metaTargets = st.body.meta.targets.length;
  report.auditorBefore = st.body.meta.auditor;

  // Real API call: another model cross-examines FuckPilot's roast.
  const t0 = Date.now();
  const run = await postJson('/api/meta/review', { recordId: target.id });
  report.realCallMs = Date.now() - t0;
  if (!run.body?.ok) {
    report.error = run.body;
    throw new Error(`meta review failed: ${JSON.stringify(run.body)}`);
  }
  const rev = run.body.review;
  const card = run.body.shareCard;
  // Grounding check: every surviving complaint quote must be verbatim from the audited case file.
  const fields = buildAuditFields(readRecords().find((r) => r.id === target.id), { literals: [] });
  const corpus = quotableCorpus(fields);
  report.grounding = (rev.problems || []).map((p) => ({ type: p.type, quote: p.quote, inCorpus: quoteInCorpus(p.quote, corpus) }));
  if (report.grounding.some((g) => !g.inCorpus)) throw new Error('a surviving problem quote is not grounded in the case file');

  report.review = {
    id: rev.id,
    tag: rev.tag,
    verdict: rev.verdict,
    score: rev.score,
    headline: rev.headline,
    roast: rev.roast,
    rewrite: rev.rewrite,
    problems: (rev.problems || []).map((p) => ({ type: p.type, severity: p.severity, title: p.title, quote: p.quote, detail: p.detail })),
    droppedProblems: rev.droppedProblems,
    auditor: rev.auditor,
    targetTag: rev.target?.tag,
    lang: rev.lang,
    usage: rev.usage || null,
    costUSD: rev.costUSD ?? null,
    latencyMs: rev.latencyMs ?? null,
  };
  report.shareCard = {
    kind: card.kind,
    tag: card.tag,
    verdict: card.verdict,
    score: card.score,
    headline: card.headline,
    auditorName: card.auditorName,
    auditorModel: card.auditorModel,
    independent: card.independent,
    independence: card.independence,
    redactedCount: card.redactedCount,
    shareTextZh: card.shareText?.zh,
  };
  if (!card.shareText?.zh || !card.shareText?.en || !card.shareText?.es) throw new Error('share text locales missing');

  const history = readMetaHistory();
  report.historyPersisted = history.length;
  if (!history.some((h) => h.id === rev.id)) throw new Error('history did not persist');
  const cfgAfter = loadConfig();
  report.auditorSaved = cfgAfter.metaAuditor;

  // Redacted snapshot export carries the meta history share card but no local paths.
  const snapDir = path.join(tmpHome, 'snap');
  exportSnapshot(snapDir, { redact: true });
  const snap = JSON.parse(fs.readFileSync(path.join(snapDir, 'state.json'), 'utf8'));
  const snapBlob = JSON.stringify(snap);
  report.snapshotRedacted = !snapBlob.includes(tmpHome) && !snapBlob.includes(realHome);
  report.snapshotHasMetaCard = snap.meta.history.some((h) => h.id === rev.id && h.shareCard?.tag === card.tag);

  // Delete flow cleans the history entry.
  const del = await postJson('/api/meta/delete', { id: rev.id });
  report.deleteOk = del.body?.deleted === true && readMetaHistory().length === 0;

  report.ok = true;
} catch (err) {
  report.ok = false;
  report.failure = String(err?.stack || err);
} finally {
  await srv.close();
  try { fs.rmSync(tmpHome, { recursive: true, force: true }); } catch {}
}

const outDir = path.join(repo, 'test-results');
fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, `meta-live-${new Date().toISOString().slice(0, 10)}.json`);
fs.writeFileSync(outFile, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log('\nreal API e2e:', report.ok ? 'PASS' : 'FAIL', '→', outFile);
process.exit(report.ok ? 0 : 1);