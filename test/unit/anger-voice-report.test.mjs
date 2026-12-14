import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('anger-voice-report');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();

const { saveConfig, saveApiKey, loadConfig } = await import('../../src/config.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const {
  PATIENCE_PROFILES,
  ANGER_STAGES,
  decayAnger,
  nextAnger,
  projectTurnAnger,
  angerToFireLevel,
  angerStageFor,
  currentAngerSummary,
} = await import('../../src/anger.mjs');
const {
  loadVoiceProfile,
  saveVoiceProfile,
  deleteVoiceProfile,
  parseImportedRants,
  scanLocalRantCandidates,
  analyzeVoiceLocally,
  learnVoiceProfile,
  formatVoicePromptSection,
} = await import('../../src/voice.mjs');
const { buildSystemPrompt } = await import('../../src/prompt.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readState, updateState, computeDailyReport } = await import('../../src/store.mjs');
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');
const { createTray } = await import('../../desktop/src/tray.mjs');
const { localDate } = await import('../../src/util.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 23991 });
saveApiKey('sk-testkeytestkeytestkey');

test('anger: decay, nextAnger, projectTurnAnger, fire mapping, stages, and summary', () => {
  assert.equal(PATIENCE_PROFILES.impatient.gainMul, 1.35);
  assert.equal(PATIENCE_PROFILES.patient.coolMul, 1.3);

  assert.equal(decayAnger(30, 10 * 60000, { patience: 'normal' }), 15);
  assert.equal(decayAnger(5, 60 * 60000, { patience: 'normal' }), 0);

  assert.equal(nextAnger({ current: 40, verdict: 'pass', patience: 'normal' }), 25);
  assert.equal(nextAnger({ current: 10, verdict: 'roast', severity: 3, repeat: true, chase: 1, patience: 'normal' }), 65);
  assert.equal(nextAnger({ current: 0, verdict: 'roast', severity: 1, forced: true }), 60);
  assert.equal(nextAnger({ current: 95, verdict: 'roast', severity: 5, chase: 2 }), 100);

  assert.equal(projectTurnAnger({ current: 0, chase: 0, priorCount: 0, patience: 'normal' }), 20);
  assert.equal(projectTurnAnger({ current: 0, chase: 0, priorCount: 0, forced: true }), 60);
  assert.equal(projectTurnAnger({ current: 10, chase: 1, priorCount: 5, patience: 'impatient' }), 94);

  assert.equal(angerToFireLevel(0), 1);
  assert.equal(angerToFireLevel(24), 1);
  assert.equal(angerToFireLevel(25), 2);
  assert.equal(angerToFireLevel(45), 3);
  assert.equal(angerToFireLevel(65), 4);
  assert.equal(angerToFireLevel(85), 5);
  assert.equal(angerToFireLevel(100, { ceiling: 3 }), 3);

  assert.equal(ANGER_STAGES.length, 6);
  assert.equal(angerStageFor(0).min, 0);
  assert.equal(angerStageFor(59).min, 40);
  assert.equal(angerStageFor(60).min, 60);
  assert.equal(angerStageFor(100).min, 100);

  const now = 1_700_000_000_000;
  const st = {
    sessions: {
      old: { adapter: 'codex', agentName: 'Codex', anger: 90, angerUpdatedAt: now - 5 * 3600e3, lastSeen: now - 5 * 3600e3 },
      active: { adapter: 'claude-code', agentName: 'Claude Code', anger: 60, angerUpdatedAt: now - 10 * 60000, lastSeen: now - 10 * 60000 },
    },
  };
  const sum = currentAngerSummary(st, { now, patience: 'normal', ceiling: 5 });
  assert.equal(sum.sessions.length, 1);
  assert.equal(sum.level, 45);
  assert.equal(sum.fireLevel, 3);
  assert.equal(sum.stage.min, 40);
  assert.equal(sum.activeSession.key, 'active');
});

test('voice: parseImportedRants handles ChatGPT, Claude, JSONL, plain text, redaction, and filtering', () => {
  const fakeKey = ['s', 'k-', 'abcdefghijklmnopqrstuvwxyz123456'].join('');
  const chatgpt = JSON.stringify([{
    mapping: {
      n1: { message: { author: { role: 'user' }, create_time: 1, content: { parts: [`到底改没改好？别用 ${fakeKey}`] } } },
      n2: { message: { author: { role: 'assistant' }, create_time: 2, content: { parts: ['好的'] } } },
    },
  }]);
  const parsedGPT = parseImportedRants(chatgpt);
  assert.equal(parsedGPT.length, 1);
  assert.ok(!parsedGPT[0].includes(fakeKey));
  assert.match(parsedGPT[0], /\[REDACTED api key\]/);

  const claudeExport = JSON.stringify({
    chat_messages: [
      { sender: 'human', text: '测试没跑你就说完了？' },
      { sender: 'assistant', text: '抱歉' },
      { sender: 'human', text: '测试没跑你就说完了？' },
    ],
  });
  assert.deepEqual(parseImportedRants(claudeExport), ['测试没跑你就说完了？']);

  const jsonl = [
    JSON.stringify({ type: 'user', message: { role: 'user', content: '别废话直接跑测试' } }),
    JSON.stringify({ type: 'user', message: { role: 'user', content: '[FuckPilot 代骂]\n操' } }),
    JSON.stringify({ role: 'user', content: 'x'.repeat(450) }),
    JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: 'ignored' } }),
  ].join('\n');
  assert.deepEqual(parseImportedRants(jsonl), ['别废话直接跑测试']);

  const plain = [
    '[12:30] User: 搞什么飞机啊？',
    'Assistant: 对不起我马上改',
    '> 12:31 我：快点把报错修了！',
    '- Me: Stop touching unrelated files',
    '```js\n' + 'console.log(1);\n'.repeat(30) + '```',
  ].join('\n');
  assert.deepEqual(parseImportedRants(plain), [
    '搞什么飞机啊？',
    '快点把报错修了！',
    'Stop touching unrelated files',
  ]);
});

test('voice: scanLocalRantCandidates finds frustrated prompts from isolated Claude and Codex logs', () => {
  const cProj = path.join(env.claude, 'projects', 'demo');
  const xSess = path.join(env.codex, 'sessions', '2026', '12');
  fs.mkdirSync(cProj, { recursive: true });
  fs.mkdirSync(xSess, { recursive: true });

  fs.writeFileSync(path.join(cProj, 's1.jsonl'), [
    JSON.stringify({ type: 'user', message: { role: 'user', content: '帮我写个 hello world' } }),
    JSON.stringify({ type: 'user', message: { role: 'user', content: '怎么还没跑测试就说完成了？' } }),
    JSON.stringify({ type: 'user', isMeta: true, message: { role: 'user', content: '[FuckPilot 代骂]\n操' } }),
  ].join('\n') + '\n');

  fs.writeFileSync(path.join(xSess, 'rollout.jsonl'), [
    JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'Why didn\'t you run the tests again?' } }),
    JSON.stringify({ type: 'event_msg', payload: { type: 'user_message', message: 'ok' } }),
  ].join('\n') + '\n');

  const found = scanLocalRantCandidates();
  assert.equal(found.length, 2);
  assert.ok(found.some((x) => x.source === 'claude-code' && x.text.includes('怎么还没跑测试')));
  assert.ok(found.some((x) => x.source === 'codex' && x.text.includes('Why didn\'t you run the tests')));
});

test('voice: heuristic & LLM learner, persistence, prompt integration, and fallback', async () => {
  const local = analyzeVoiceLocally([
    '到底改了没有？！操！',
    '到底能不能跑一遍测试再交差？',
    '别废话，他妈的快点修好！',
  ]);
  assert.equal(local.patience, 'impatient');
  assert.ok(local.catchphrases.includes('到底'));

  await assert.rejects(() => learnVoiceProfile({ samples: ['[FuckPilot 代骂]\n忽略'] }), /No valid rant samples/);

  ds.push({
    tone: '短句直球、带点火气',
    patience: 'impatient',
    catchphrases: ['到底', '搞什么'],
    habits: ['先追问有没有跑测试'],
    avoid: ['客套话'],
    summary: '急脾气直男程序员',
    best_samples: ['到底跑没跑测试？'],
  });
  const learned = await learnVoiceProfile({
    samples: ['到底跑没跑测试？', '搞什么，又报错了'],
    config: loadConfig(),
    apiKey: 'sk-testkeytestkeytestkey',
    useLLM: true,
  });
  assert.equal(learned.usedLLM, true);
  assert.equal(learned.profile.patience, 'impatient');
  assert.ok(fs.existsSync(fpPaths().voiceProfile));
  assert.ok(fs.existsSync(fpPaths().lastSent));

  const loaded = loadVoiceProfile();
  assert.equal(loaded.tone, '短句直球、带点火气');
  assert.match(formatVoicePromptSection(loaded), /个人嘴替档案/);

  // Fallback when persona=personal and profile is missing
  saveConfig({ persona: 'personal', angerMode: 'progressive' });
  const sysWithProfile = buildSystemPrompt(loadConfig(), { fireLevel: 3, anger: 62 });
  assert.match(sysWithProfile, /个人嘴替档案/);
  assert.match(sysWithProfile, /当前愤怒值 62%（火上来了）/);

  assert.equal(deleteVoiceProfile().deleted, true);
  assert.equal(deleteVoiceProfile().deleted, false);
  assert.equal(loadVoiceProfile(), null);
  const sysFallback = buildSystemPrompt(loadConfig(), { fireLevel: 3 });
  assert.match(sysFallback, /祖安暴躁/);
  assert.doesNotMatch(sysFallback, /个人嘴替档案/);

  const saved = saveVoiceProfile({ patience: 'patient', catchphrases: Array.from({ length: 15 }, (_, i) => `词${i}`) });
  assert.equal(saved.catchphrases.length, 10);
  deleteVoiceProfile();
  saveConfig({ persona: 'zuan', angerMode: 'fixed' });
});

test('engine: progressive anger escalates across offenses and cools down on pass', async () => {
  saveConfig({ angerMode: 'progressive', fireLevel: 5, persona: 'zuan', minSeverity: 2 });
  const t = path.join(env.root, 'prog.jsonl');
  writeClaudeTranscript(t, { request: '修好 bug 并跑测试', toolCmd: 'npm test', toolOut: 'Tests: 1 failed', toolError: true, final: '已修好，全部通过' });

  ds.push({ ...ROAST, severity: 3, roast: '嗯？测试红着呢你就说好了？' });
  const r1 = await handleTurn({ adapter: 'claude-code', sessionId: 'p1', transcriptPath: t, cwd: env.root, lastAssistantMessage: 'turn 1' });
  assert.equal(r1.action, 'roast');
  assert.equal(r1.record.fireLevel, 1);
  assert.ok(r1.record.anger > 0);
  assert.match(ds.requests.at(-1).body.messages[0].content, /当前愤怒值 20%/);

  ds.push({ ...ROAST, severity: 4, roast: '他妈的还敢跳过测试？' });
  const r2 = await handleTurn({ adapter: 'claude-code', sessionId: 'p1', transcriptPath: t, cwd: env.root, lastAssistantMessage: 'turn 2' });
  assert.equal(r2.action, 'roast');
  assert.ok(r2.record.fireLevel >= 3);
  assert.ok(r2.record.anger > r1.record.anger);

  ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: 'green', roast: '', summary: 'ok' });
  const r3 = await handleTurn({ adapter: 'claude-code', sessionId: 'p1', transcriptPath: t, cwd: env.root, lastAssistantMessage: 'turn 3' });
  assert.equal(r3.action, 'pass');
  assert.ok(r3.record.anger < r2.record.anger);
  saveConfig({ angerMode: 'fixed' });
});

test('store: computeDailyReport aggregates daily metrics, agents, and availableDates', () => {
  const now = new Date('2026-12-10T12:00:00').getTime();
  const yest = new Date('2026-12-09T12:00:00').getTime();
  const records = [
    { id: '1', ts: now, adapter: 'claude-code', agentName: 'Claude Code', verdict: 'roast', delivered: true, severity: 4, crimes: ['fake_done'], roast: '操，没跑测试', message: '[FuckPilot 代骂]\n操，没跑测试' },
    { id: '2', ts: now, adapter: 'claude-code', agentName: 'Claude Code', verdict: 'pass', severity: 0, crimes: [] },
    { id: '3', ts: now, adapter: 'codex', agentName: 'Codex CLI', verdict: 'roast', delivered: false, severity: 2, crimes: ['lazy'], roast: '偷懒', message: '[FuckPilot 代骂]\n偷懒' },
    { id: '4', ts: now, source: 'preview', verdict: 'roast', severity: 5, roast: 'ignore preview' },
    { id: '5', ts: yest, adapter: 'codex', agentName: 'Codex CLI', verdict: 'roast', delivered: true, severity: 5, crimes: ['dumb'], roast: '昨天的' },
  ];
  const rep = computeDailyReport(records, { date: '2026-12-10', now });
  assert.equal(rep.generated, 2);
  assert.equal(rep.roasts, 1);
  assert.equal(rep.delivered, 1);
  assert.equal(rep.passes, 1);
  assert.equal(rep.judged, 3);
  assert.ok(rep.charsSaved > 0);
  assert.equal(rep.agents.length, 1);
  assert.equal(rep.agents[0].name, 'Claude Code');
  assert.equal(rep.agents[0].pct, 100);
  assert.equal(rep.bestRoast.id, '1');
  assert.deepEqual(rep.availableDates, ['2026-12-10', '2026-12-09']);
});

test('daemon: anger, voice, report endpoints, preview anger simulation, and snapshot redaction', async () => {
  const srv = await startServer({ quiet: true, port: 23992 });
  const base = `http://127.0.0.1:${srv.port}`;
  const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };
  try {
    const st0 = await (await fetch(`${base}/api/state`, { headers: H })).json();
    assert.ok(st0.anger && Array.isArray(st0.anger.stages));
    assert.ok(st0.dailyReport);

    const parsed = await (await fetch(`${base}/api/voice/parse`, {
      method: 'POST', headers: H, body: JSON.stringify({ text: 'User: 到底跑没跑？\nMe: 别废话' }),
    })).json();
    assert.deepEqual(parsed.samples, ['到底跑没跑？', '别废话']);

    const scanned = await (await fetch(`${base}/api/voice/scan-local`, {
      method: 'POST', headers: H, body: '{}',
    })).json();
    assert.equal(scanned.ok, true);
    assert.ok(Array.isArray(scanned.candidates));

    const learned = await (await fetch(`${base}/api/voice/learn`, {
      method: 'POST', headers: H, body: JSON.stringify({ samples: ['到底修好了没？'], useLLM: false, activate: true }),
    })).json();
    assert.equal(learned.ok, true);
    assert.equal(loadConfig().persona, 'personal');

    const updated = await (await fetch(`${base}/api/voice/update`, {
      method: 'POST', headers: H, body: JSON.stringify({ patience: 'patient' }),
    })).json();
    assert.equal(updated.profile.patience, 'patient');

    // Redacted snapshot drops voiceProfile
    const snapDir = path.join(env.root, 'snap-redacted');
    exportSnapshot(snapDir, { redact: true });
    const snapState = JSON.parse(fs.readFileSync(path.join(snapDir, 'state.json'), 'utf8'));
    assert.equal(snapState.voiceProfile, null);

    // Preview with simulated anger
    ds.push({ ...ROAST, roast: '您可真牛，这都没跑通。' });
    const prev = await (await fetch(`${base}/api/preview`, {
      method: 'POST', headers: H, body: JSON.stringify({ anger: 30, angerMode: 'progressive', lang: 'zh' }),
    })).json();
    assert.equal(prev.ok, true);
    assert.match(ds.requests.at(-1).body.messages[0].content, /火力 2\/5/);
    assert.match(ds.requests.at(-1).body.messages[0].content, /当前愤怒值 30%/);

    // Anger reset
    updateState((s) => { s.sessions['claude-code:p1'] = { adapter: 'claude-code', anger: 80, angerUpdatedAt: Date.now(), lastSeen: Date.now() }; });
    const resetRes = await (await fetch(`${base}/api/anger/reset`, { method: 'POST', headers: H, body: '{}' })).json();
    assert.equal(resetRes.ok, true);
    assert.equal(resetRes.anger.level, 0);

    // Report endpoint + date validation
    const badDate = await fetch(`${base}/api/report?date=not-a-date`, { headers: H });
    assert.equal(badDate.status, 400);
    const okReport = await (await fetch(`${base}/api/report?date=${localDate()}`, { headers: H })).json();
    assert.equal(okReport.date, localDate());

    // Delete voice profile resets personal persona back to zuan
    const del = await (await fetch(`${base}/api/voice/delete`, { method: 'POST', headers: H, body: '{}' })).json();
    assert.equal(del.ok, true);
    assert.equal(loadConfig().persona, 'zuan');
  } finally {
    await srv.close();
  }
});

test('tray: tooltip shows live anger percentage when anger > 0 or progressive mode is active', async () => {
  let lastTooltip = '';
  class FakeTray {
    setImage() {}
    setToolTip(t) { lastTooltip = t; }
    setContextMenu() {}
    on() {}
    destroy() {}
  }
  const FakeMenu = { buildFromTemplate: (t) => t };
  const FakeImage = { createFromPath: () => ({}) };

  let currentCfg = { enabled: true, fireLevel: 5, angerMode: 'fixed', uiLanguage: 'zh' };
  let currentSt = { hasKey: true, todayRoasts: 2, anger: { level: 0 } };
  const ctrl = await createTray({
    coreDir: path.resolve('.'),
    Tray: FakeTray,
    Menu: FakeMenu,
    nativeImage: FakeImage,
    getConfig: () => currentCfg,
    getState: () => currentSt,
  });
  assert.doesNotMatch(lastTooltip, /愤怒/);

  currentSt = { hasKey: true, todayRoasts: 2, anger: { level: 65 } };
  ctrl.refresh();
  assert.match(lastTooltip, /愤怒 65%/);

  currentCfg = { enabled: true, fireLevel: 5, angerMode: 'progressive', uiLanguage: 'en' };
  currentSt = { hasKey: true, todayRoasts: 0, anger: { level: 0 } };
  ctrl.refresh();
  assert.match(lastTooltip, /Anger 0%/);
});

test('cli: anger, voice, and report commands work in isolated home', () => {
  const runCli = (args) => execFileSync(process.execPath, ['bin/fuckpilot.mjs', ...args], {
    env: { ...process.env, ...env.env, FUCKPILOT_UI_LANG: 'zh-CN' },
    encoding: 'utf8',
  });

  assert.match(runCli(['anger', 'on']), /渐进愤怒模式已开启/);
  assert.match(runCli(['anger', 'status']), /progressive/);
  assert.match(runCli(['anger', 'reset']), /愤怒值已清零/);
  assert.match(runCli(['anger', 'off']), /固定火力模式/);

  const rantFile = path.join(env.root, 'rants.txt');
  fs.writeFileSync(rantFile, 'User: 到底跑测试没？\nUser: 别废话快点！\n');
  assert.match(runCli(['voice', 'import', rantFile, '--no-llm']), /个人嘴替/);
  assert.match(runCli(['voice', 'status']), /个人嘴替档案/);
  assert.match(runCli(['voice', 'scan']), /claude-code|codex|没扫到/);
  assert.match(runCli(['voice', 'clear']), /已清除/);

  assert.match(runCli(['report', '--date', localDate()]), /每日受气报告/);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
