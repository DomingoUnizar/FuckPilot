import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

const env = isolate('v020-synergy');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();

const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { nextAnger, projectTurnAnger } = await import('../../src/anger.mjs');
const { settleCall } = await import('../../src/guard.mjs');
const { detectStubbornness } = await import('../../src/stubborn.mjs');
const { buildEvidence } = await import('../../src/evidence.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { saveVoiceProfile, deleteVoiceProfile } = await import('../../src/voice.mjs');
const { appendRecord } = await import('../../src/store.mjs');
const { exportSnapshot, redactVoiceProfile } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 23997 });
saveApiKey('sk-testkeytestkeytestkey');

test('anger & guard: stubbornCount adds +8 bonus on roast/projected turns and 0 when omitted or 0', () => {
  assert.equal(projectTurnAnger({ current: 10, chase: 0, priorCount: 0, patience: 'normal' }), 30);
  assert.equal(projectTurnAnger({ current: 10, chase: 0, priorCount: 0, patience: 'normal', stubbornCount: 0 }), 30);
  assert.equal(projectTurnAnger({ current: 10, chase: 0, priorCount: 0, patience: 'normal', stubbornCount: 2 }), 38);
  assert.equal(projectTurnAnger({ current: 95, stubbornCount: 1 }), 100);

  assert.equal(nextAnger({ current: 10, verdict: 'roast', severity: 3, stubbornCount: 0 }), 35);
  assert.equal(nextAnger({ current: 10, verdict: 'roast', severity: 3, stubbornCount: 1 }), 43);
  assert.equal(nextAnger({ current: 40, verdict: 'pass', stubbornCount: 2 }), 25);
  assert.equal(nextAnger({ current: 96, verdict: 'roast', severity: 3, stubbornCount: 2 }), 100);

  const st = { daily: {}, sessions: {}, counters: {}, dedupe: [] };
  const a1 = settleCall(st, { sessionKey: 's1', verdict: 'roast', chain: 0, severity: 3, stubbornCount: 2, now: 1000 });
  assert.equal(a1, 33);
  const stZero = { daily: {}, sessions: {}, counters: {}, dedupe: [] };
  const a0 = settleCall(stZero, { sessionKey: 's1', verdict: 'roast', chain: 0, severity: 3, stubbornCount: 0, now: 1000 });
  assert.equal(a0, 25);
});

test('stubborn & evidence: triggers >= 2 elevate confidence to high and annotate contextReason', () => {
  const baseHits = detectStubbornness({
    finalMessage: '你说得对，我理解你的感受，我再看看。',
    request: '把登录接口修好',
    actions: [{ name: 'Read', input: 'src/login.js', output: 'ok' }],
    triggers: { stubborn_excuse: 1 },
  });
  assert.equal(baseHits.length, 1);
  assert.equal(baseHits[0].confidence, 'medium');
  assert.doesNotMatch(baseHits[0].contextReason, /用户高敏触发点/);

  const escalated = detectStubbornness({
    finalMessage: '你说得对，我理解你的感受，我再看看。',
    request: '把登录接口修好',
    actions: [{ name: 'Read', input: 'src/login.js', output: 'ok' }],
    triggers: { stubborn_excuse: 2 },
  });
  assert.equal(escalated.length, 1);
  assert.equal(escalated[0].confidence, 'high');
  assert.match(escalated[0].contextReason, /（用户高敏触发点）$/);

  const planEscalated = buildEvidence({
    items: [
      { kind: 'user', text: '把接口修好', human: true },
      { kind: 'tool', name: 'Read', input: 'src/app.js', output: 'ok' },
      { kind: 'assistant', text: '我已经制定了详细的计划，分为三步。' },
    ],
    triggers: { no_action: 3 },
  });
  assert.equal(planEscalated.stubbornness[0].id, 'plan_without_action');
  assert.equal(planEscalated.stubbornness[0].confidence, 'high');
  assert.match(planEscalated.stubbornness[0].contextReason, /（用户高敏触发点）$/);
});

test('engine: forwards voiceProfile.evolution.triggers and applies +8 stubborn anger bonus end-to-end', async () => {
  deleteVoiceProfile();
  saveVoiceProfile({
    source: 'evolved',
    patience: 'normal',
    evolution: {
      observedPrompts: 5,
      observedRants: 3,
      triggers: { stubborn_excuse: 2, manual_handoff: 2 },
    },
  });
  saveConfig({ angerMode: 'progressive', fireLevel: 5, persona: 'personal', minSeverity: 2, stubbornDetector: true, voiceEvolution: false });

  const tStubborn = path.join(env.root, 'e2e-stubborn.jsonl');
  fs.writeFileSync(tStubborn, [
    JSON.stringify({ type: 'user', message: { role: 'user', content: '修好报错' }, uuid: 'u1', origin: { kind: 'human' } }),
    JSON.stringify({ type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'src/a.js' } }] }, uuid: 'a1' }),
    JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] }, uuid: 'u2' }),
    JSON.stringify({ type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: '你说得对，我理解你的感受，我建议你手动完成修复。' }] }, uuid: 'a2' }),
  ].join('\n') + '\n');

  ds.push({ ...ROAST, severity: 3, crimes: ['stubborn'], roast: '理解个屁，自己不动手还甩给我？' });
  const rStubborn = await handleTurn({ adapter: 'claude-code', sessionId: 'syn-stubborn', transcriptPath: tStubborn, cwd: env.root });
  assert.equal(rStubborn.action, 'roast');
  // projectedAnger = 20 + 8 = 28 -> fireLevel 2; settleCall severity 3 = 25 + 8 = 33
  assert.equal(rStubborn.record.fireLevel, 2);
  assert.equal(rStubborn.record.anger, 33);
  assert.match(ds.requests.at(-1).body.messages[0].content, /当前愤怒值 28%/);
  assert.match(ds.requests.at(-1).body.messages[1].content, /用户高敏触发点/);

  const tClean = path.join(env.root, 'e2e-clean.jsonl');
  fs.writeFileSync(tClean, [
    JSON.stringify({ type: 'user', message: { role: 'user', content: '修好报错' }, uuid: 'u1', origin: { kind: 'human' } }),
    JSON.stringify({ type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: '还没改完。' }] }, uuid: 'a1' }),
  ].join('\n') + '\n');

  ds.push({ ...ROAST, severity: 3, crimes: ['lazy'], roast: '怎么还没改？' });
  const rClean = await handleTurn({ adapter: 'claude-code', sessionId: 'syn-clean', transcriptPath: tClean, cwd: env.root });
  assert.equal(rClean.action, 'roast');
  assert.equal(rClean.record.fireLevel, 1);
  assert.equal(rClean.record.anger, 25);

  deleteVoiceProfile();
  saveConfig({ angerMode: 'fixed', persona: 'zuan' });
});

test('snapshot: exportSnapshot redacts stubbornness matchedPhrase and voiceProfile evolution data', () => {
  const secretToken = 'sk-testkeytestkeytestkey';
  const email = 'alice@example.com';
  const ip = '192.168.10.42';
  const winPath = 'C:\\Users\\alice\\secret-repo\\app.js';

  const vp = saveVoiceProfile({
    source: 'evolved',
    patience: 'impatient',
    samples: [`别用 ${secretToken}，联系 ${email}`],
    evolution: {
      observedPrompts: 4,
      observedRants: 3,
      swears: { [`操 ${email}`]: 2 },
      catchphrases: { [`别去 ${ip}`]: 3 },
      triggers: { manual_handoff: 2 },
      abandonment: {
        events: 1,
        totalTurnsBeforeQuit: 3,
        avgTurnsBeforeQuit: 3,
        cues: [`放弃了，看看 ${winPath}`],
      },
      recentHighlights: [`到底修好 ${ip} 和 ${email} 没？ ${secretToken}`],
    },
  });

  const redactedVp = redactVoiceProfile(vp);
  const vpJson = JSON.stringify(redactedVp);
  assert.ok(!vpJson.includes(secretToken));
  assert.ok(!vpJson.includes(email));
  assert.ok(!vpJson.includes(ip));
  assert.ok(!vpJson.includes('C:\\Users\\alice'));
  assert.match(redactedVp.samples[0], /\[邮箱已脱敏\]/);
  assert.match(redactedVp.evolution.recentHighlights[0], /\[IP已脱敏\]/);
  assert.match(redactedVp.evolution.abandonment.cues[0], /\[路径已脱敏\]/);
  assert.ok(Object.keys(redactedVp.evolution.swears).some((k) => k.includes('[邮箱已脱敏]')));
  assert.ok(Object.keys(redactedVp.evolution.catchphrases).some((k) => k.includes('[IP已脱敏]')));

  appendRecord({
    id: 'rec-redact-1',
    ts: Date.now(),
    adapter: 'claude-code',
    agentName: 'Claude Code',
    verdict: 'roast',
    severity: 4,
    crimes: ['stubborn'],
    roast: `少发 ${email}`,
    summary: '推给用户',
    stubbornness: [
      {
        id: 'manual_handoff',
        matchedPhrase: `请发给 ${email} 并检查 ${ip} 的 ${winPath}（key ${secretToken}）`,
        contextReason: `未改 ${winPath}`,
      },
    ],
  });

  const snapDir = path.join(env.root, 'snap-v020');
  exportSnapshot(snapDir, { redact: true });
  const rawState = fs.readFileSync(path.join(snapDir, 'state.json'), 'utf8');
  const snapState = JSON.parse(rawState);

  assert.equal(snapState.voiceProfile, null);
  assert.ok(!rawState.includes(secretToken));
  assert.ok(!rawState.includes(email));
  assert.ok(!rawState.includes(ip));
  assert.ok(!rawState.includes('C:\\Users\\alice'));

  const rec = snapState.recent.find((r) => r.id === 'rec-redact-1');
  assert.ok(rec);
  assert.match(rec.stubbornness[0].matchedPhrase, /\[邮箱已脱敏\]/);
  assert.match(rec.stubbornness[0].matchedPhrase, /\[IP已脱敏\]/);
  assert.match(rec.stubbornness[0].matchedPhrase, /\[路径已脱敏\]/);
  assert.match(rec.stubbornness[0].matchedPhrase, /\[REDACTED api key\]/);

  deleteVoiceProfile();
});

test('cli: stubborn, voice evolve, voice preview, version, and help work in isolated home', () => {
  const runCli = (args, lang = 'zh-CN') => execFileSync(process.execPath, ['bin/fuckpilot.mjs', ...args], {
    env: { ...process.env, ...env.env, FUCKPILOT_UI_LANG: lang },
    encoding: 'utf8',
  });

  const pkgVersion = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  assert.equal(runCli(['--version']).trim(), pkgVersion);
  assert.match(runCli(['help'], 'zh-CN'), /fuckpilot stubborn/);
  assert.match(runCli(['help'], 'zh-CN'), /evolve\|preview/);
  assert.match(runCli(['help'], 'en'), /stubbornness detector/);
  assert.match(runCli(['help'], 'en'), /evolution and preview/);

  assert.match(runCli(['stubborn', 'off']), /嘴硬识别已关闭/);
  assert.match(runCli(['stubborn', 'status']), /已关闭/);
  assert.match(runCli(['stubborn', 'on']), /嘴硬识别已开启/);
  const stubStatus = runCli(['stubborn', 'status']);
  assert.match(stubStatus, /已开启/);
  assert.match(stubStatus, /fake_empathy/);
  assert.match(stubStatus, /manual_handoff/);

  deleteVoiceProfile();
  assert.match(runCli(['voice', 'preview']), /还没有个人嘴替档案/);
  assert.match(runCli(['voice', 'evolve', 'on']), /持续进化已开启/);

  saveVoiceProfile({
    source: 'evolved',
    patience: 'impatient',
    catchphrases: ['到底'],
    evolution: {
      observedPrompts: 6,
      observedRants: 4,
      stage: 1,
      swears: { 操: 3 },
      catchphrases: { 到底: 4 },
      triggers: { manual_handoff: 2, skip_tests: 3 },
      lengthStats: { shortCount: 3, mediumCount: 1, longCount: 0, totalChars: 80, avgChars: 20, style: 'short' },
      agentTolerance: { 'Claude Code': { turns: 4, rants: 3, abandons: 1, score: 0.25, patience: 'impatient' } },
      abandonment: { events: 1, totalTurnsBeforeQuit: 4, avgTurnsBeforeQuit: 4, cues: ['算了'] },
    },
  });

  const evoStatus = runCli(['voice', 'evolve', 'status']);
  assert.match(evoStatus, /Lv\.1/);
  assert.match(evoStatus, /操\(3\)/);
  assert.match(evoStatus, /到底\(4\)/);
  assert.match(evoStatus, /跳过测试\(3\)/);
  assert.match(evoStatus, /short/);
  assert.match(evoStatus, /Claude Code/);
  assert.match(evoStatus, /平均 4 轮放弃/);

  const previewOut = runCli(['voice', 'preview']);
  assert.match(previewOut, /个人嘴替档案/);
  assert.match(previewOut, /进化学习到的常用狠词/);

  assert.match(runCli(['voice', 'evolve', 'reset']), /已重置/);
  assert.match(runCli(['voice', 'evolve', 'off']), /持续进化已关闭/);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
