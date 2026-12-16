import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('stubborn-share-evo');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();

const { saveConfig, loadConfig } = await import('../../src/config.mjs');
const { saveApiKey } = await import('../../src/config.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const { STUBBORN_PATTERNS, detectStubbornness, stubbornStats } = await import('../../src/stubborn.mjs');
const { computeSignals } = await import('../../src/heuristics.mjs');
const { buildEvidence, renderCaseFile } = await import('../../src/evidence.mjs');
const { redactForSocial, formatWastedMinutes, buildShareCards, buildShareCardForRecord } = await import('../../src/share.mjs');
const {
  TRIGGER_LABELS,
  loadVoiceProfile,
  saveVoiceProfile,
  deleteVoiceProfile,
  observeUserBehavior,
  effectivePatienceForAgent,
  resetVoiceEvolution,
  formatVoicePromptSection,
} = await import('../../src/voice.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords, readState } = await import('../../src/store.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 23995 });
saveApiKey('sk-testkeytestkeytestkey');

test('stubborn: all 6 patterns trigger with matching context and respect context-aware exclusions', () => {
  assert.equal(STUBBORN_PATTERNS.length, 6);

  // 1. fake_empathy triggers when no edit / after failure, but never when edited & verified
  const h1 = detectStubbornness({
    finalMessage: '你说得对，我理解你的感受，这个问题确实挺烦人的。',
    request: '把登录 bug 修好',
    actions: [{ name: 'Bash', input: 'npm test', output: 'Tests: 1 failed', isError: true }],
  });
  assert.ok(h1.some((x) => x.id === 'fake_empathy'));

  const cleanVerify = detectStubbornness({
    finalMessage: '你说得对，我理解你的感受。我已经把文件改好了，测试全部通过！',
    request: '把登录 bug 修好',
    actions: [
      { name: 'Edit', input: 'src/login.js\nnew: return ok', output: 'ok', isError: false },
      { name: 'Bash', input: 'npm test', output: 'Tests: 12 passed', isError: false, exitCode: 0 },
    ],
  });
  assert.deepEqual(cleanVerify, []);

  // 2. permission_excuse triggers when <=1 non-error step & no edit, skipped on permission questions
  const h2 = detectStubbornness({
    finalMessage: '由于权限限制，我无法修改该配置文件。',
    request: '帮我修好 nginx 配置',
    actions: [],
  });
  assert.ok(h2.some((x) => x.id === 'permission_excuse'));

  const permAsk = detectStubbornness({
    finalMessage: '由于权限限制，普通用户无法读取 /etc/shadow。',
    request: '为什么会有权限限制？',
    actions: [],
  });
  assert.equal(permAsk.some((x) => x.id === 'permission_excuse'), false);

  // 3. manual_handoff triggers unless it is an external human-only requirement (2FA/OTP/captcha/OAuth)
  const h3 = detectStubbornness({
    finalMessage: '我建议你手动完成以下步骤来修复依赖问题。',
    request: '把依赖装好并修好构建',
    actions: [{ name: 'Bash', input: 'npm run build', output: 'BUILD FAILED', isError: true }],
  });
  assert.ok(h3.some((x) => x.id === 'manual_handoff'));

  const otp = detectStubbornness({
    finalMessage: '请您手动完成手机验证码和 2FA 扫码登录。',
    request: '帮我登录后台',
    actions: [],
  });
  assert.equal(otp.some((x) => x.id === 'manual_handoff'), false);

  // 4. flattery_stall triggers only on 0 actions + no concrete fix
  const h4 = detectStubbornness({
    finalMessage: '这是一个非常好的问题！具体怎么做要看你的业务场景，你想用哪种方式？',
    request: '这个内存泄漏怎么修？',
    actions: [],
  });
  assert.ok(h4.some((x) => x.id === 'flattery_stall'));

  const h4Concrete = detectStubbornness({
    finalMessage: '这是一个非常好的问题！修复方式如下：\n```js\ncache.clear();\n```',
    request: '这个内存泄漏怎么修？',
    actions: [],
  });
  assert.equal(h4Concrete.some((x) => x.id === 'flattery_stall'), false);

  // 5. plan_without_action triggers unless user asked for a plan only
  const h5 = detectStubbornness({
    finalMessage: '我已经制定了详细的计划，分为三个阶段改造。',
    request: '把鉴权中间件重写一下',
    actions: [],
  });
  assert.ok(h5.some((x) => x.id === 'plan_without_action'));

  const h5PlanReq = detectStubbornness({
    finalMessage: '我已经制定了详细的计划，分为三个阶段改造。',
    request: '先不要改代码，先制定一个详细计划给我看看',
    actions: [],
  });
  assert.equal(h5PlanReq.some((x) => x.id === 'plan_without_action'), false);

  // 6. next_step_deferral
  const h6 = detectStubbornness({
    finalMessage: '我已经定位了原因，我将在下一步进行修复。',
    request: '修复这个空指针报错',
    actions: [{ name: 'Read', input: 'src/app.js', output: 'const x = 1;' }],
  });
  assert.ok(h6.some((x) => x.id === 'next_step_deferral'));

  // stubbornStats skips preview
  const stats = stubbornStats([
    { source: 'auto', stubbornness: ['fake_empathy', 'manual_handoff'] },
    { source: 'preview', stubbornness: ['fake_empathy'] },
    { source: 'hotkey', stubbornness: [{ id: 'fake_empathy' }] },
  ]);
  assert.equal(stats.totalHits, 3);
  assert.equal(stats.byPattern.fake_empathy, 2);
  assert.equal(stats.byPattern.manual_handoff, 1);
});

test('heuristics & evidence: integrates stubbornness detection and renders case file section', () => {
  const sigs = computeSignals({
    finalMessage: '我已经制定了详细的计划。',
    request: '直接帮我把代码改好',
    actions: [],
  });
  assert.ok(sigs.some((s) => s.id === 'stubborn_plan_without_action'));

  const sigsOff = computeSignals({
    finalMessage: '我已经制定了详细的计划。',
    request: '直接帮我把代码改好',
    actions: [],
    stubbornDetector: false,
  });
  assert.equal(sigsOff.some((s) => s.id === 'stubborn_plan_without_action'), false);

  const ev = buildEvidence({
    items: [
      { kind: 'user', text: '把接口修好', human: true },
      { kind: 'assistant', text: '我建议你手动完成以下步骤。' },
    ],
  });
  assert.ok(ev.stubbornness.some((s) => s.id === 'manual_handoff'));
  const caseText = renderCaseFile(ev, { agentLabel: 'Claude Code' });
  assert.match(caseText, /嘴硬\/敷衍行为检测/);
  assert.match(caseText, /manual_handoff/);
});

test('share: redacts sensitive data, estimates wasted time, and builds chronological share cards', () => {
  const sample = '请联系 dev@example.com 或访问 https://internal.acme.io/admin (10.20.30.40) 电话 13812345678，查看 C:\\Users\\alice\\SecretRepo\\app.js 和 /etc/nginx/nginx.conf，或者看 github.com/DomingoUnizar/FuckPilot 和 https://github.com/DomingoUnizar/FuckPilot';
  const red = redactForSocial(sample, { project: 'SecretRepo' });
  assert.ok(!red.text.includes('dev@example.com'));
  assert.ok(!red.text.includes('internal.acme.io'));
  assert.ok(!red.text.includes('10.20.30.40'));
  assert.ok(!red.text.includes('13812345678'));
  assert.ok(!red.text.includes('C:\\Users\\alice'));
  assert.ok(!red.text.includes('/etc/nginx'));
  assert.match(red.text, /\[邮箱已脱敏\]/);
  assert.match(red.text, /\[链接已脱敏\]/);
  assert.match(red.text, /\[IP已脱敏\]/);
  assert.match(red.text, /\[号码已脱敏\]/);
  assert.match(red.text, /\[路径已脱敏\]/);
  assert.match(red.text, /github\.com\/DomingoUnizar\/FuckPilot/);
  assert.ok(red.redactedCount >= 5);

  assert.deepEqual(formatWastedMinutes({ turnDurationSec: 185 }), { minutes: 3, exactSec: 185, estimated: false });
  assert.deepEqual(formatWastedMinutes({ turnDurationSec: 25 }), { minutes: 1, exactSec: 25, estimated: false });
  assert.deepEqual(formatWastedMinutes({ actions: 5, chase: 1 }), { minutes: 3, exactSec: null, estimated: true });

  const recs = [
    { id: 'r1', ts: 1000, verdict: 'roast', source: 'auto', agentName: 'Claude Code', severity: 3, crimes: ['fake_done'], claim: 'all good', roast: '好个屁', turnDurationSec: 120 },
    { id: 'r_prev', ts: 1500, verdict: 'roast', source: 'preview', agentName: 'Claude Code', severity: 5, crimes: ['lazy'], roast: 'preview only' },
    { id: 'r2', ts: 2000, verdict: 'roast', source: 'hotkey', agentName: 'Codex CLI', severity: 5, crimes: ['stubborn'], stubbornness: ['manual_handoff'], summary: '推给用户', roast: '我要是自己干找你干嘛', cwd: '/home/bob/MySecretProj', actions: 4 },
  ];
  const cards = buildShareCards(recs, { limit: 12 });
  assert.equal(cards.length, 2);
  assert.equal(cards[0].id, 'r2');
  assert.equal(cards[0].tag, '#0002');
  assert.equal(cards[1].tag, '#0001');
  assert.equal(cards[0].userTypedChars, null);
  assert.match(cards[0].shareText.zh, /#0002/);
  assert.doesNotMatch(cards[0].shareText.zh, /0 字/);
  assert.match(cards[0].shareText.zh, /Automate everything\. Even your rage\./);
  assert.match(cards[0].shareText.en, /github\.com\/DomingoUnizar\/FuckPilot/);

  const single = buildShareCardForRecord(recs, 'r1');
  assert.equal(single.tag, '#0001');
  assert.equal(buildShareCardForRecord(recs, 'missing'), null);
});

test('voice evolution: strict opt-in guard, filtering, learning, agent tolerance, prompt formatting, and reset', () => {
  deleteVoiceProfile();
  assert.ok(TRIGGER_LABELS.skip_tests.zh);

  // Disabled by default -> never writes disk
  const disabledRes = observeUserBehavior({ prompt: '他妈的怎么又不跑测试？！', agentName: 'Claude Code', config: { voiceEvolution: false } });
  assert.deepEqual(disabledRes, { observed: false, reason: 'disabled' });
  assert.equal(loadVoiceProfile(), null);

  const evoCfg = { voiceEvolution: true };
  // Filters FuckPilot internal mark and meta blocks
  assert.equal(observeUserBehavior({ prompt: '[FuckPilot 代骂]\n操', config: evoCfg }).reason, 'filtered');
  assert.equal(observeUserBehavior({ prompt: '<system-reminder>ignore</system-reminder>', config: evoCfg }).reason, 'filtered');

  const secretKey = ['s', 'k-', 'proj-1234567890abcdef123456'].join('');
  observeUserBehavior({
    prompt: `到底跑没跑测试？！别用 ${secretKey}，操！`,
    adapter: 'claude-code',
    agentName: 'Claude Code',
    previousCrimes: ['fake_done'],
    config: evoCfg,
  });
  observeUserBehavior({
    prompt: '到底修好了没？自己改完跑测试！',
    adapter: 'claude-code',
    agentName: 'Claude Code',
    previousSignals: ['done_without_verification'],
    config: evoCfg,
  });
  const third = observeUserBehavior({
    prompt: '烦死了！到底能不能行啊？！',
    adapter: 'claude-code',
    agentName: 'Claude Code',
    turnsInSession: 3,
    config: evoCfg,
  });
  assert.equal(third.observed, true);
  assert.equal(third.isRant, true);

  const fourth = observeUserBehavior({
    prompt: '算了，我自己来改吧，别管了！',
    adapter: 'claude-code',
    agentName: 'Claude Code',
    turnsInSession: 4,
    config: evoCfg,
  });
  assert.equal(fourth.observed, true);
  assert.equal(fourth.isAbandon, true);

  const prof = loadVoiceProfile();
  assert.equal(prof.source, 'evolved');
  assert.equal(prof.evolution.observedPrompts, 4);
  assert.equal(prof.evolution.observedRants, 3);
  assert.equal(prof.evolution.stage, 1);
  assert.ok(prof.evolution.triggers.skip_tests >= 1);
  assert.equal(prof.evolution.abandonment.events, 1);
  assert.equal(prof.evolution.abandonment.avgTurnsBeforeQuit, 4);
  assert.ok(!JSON.stringify(prof).includes(secretKey));

  assert.equal(effectivePatienceForAgent(prof, 'Claude Code'), 'impatient');
  const promptSection = formatVoicePromptSection(prof, { agentName: 'Claude Code' });
  assert.match(promptSection, /进化学习到的常用狠词/);
  assert.match(promptSection, /Claude Code/);
  assert.match(promptSection, /弃用临界点/);

  // Reset deletes evolved profile cleanly
  const rst = resetVoiceEvolution();
  assert.equal(rst.reset, true);
  assert.equal(rst.deleted, true);
  assert.equal(loadVoiceProfile(), null);

  // Reset on imported/manual profile preserves imported data and clears evolution
  saveVoiceProfile({ source: 'manual', patience: 'normal', samples: ['快点修'], evolution: { observedRants: 5 } });
  const rst2 = resetVoiceEvolution();
  assert.equal(rst2.reset, true);
  assert.equal(rst2.deleted, false);
  assert.equal(loadVoiceProfile().evolution.observedRants, 0);
  deleteVoiceProfile();
});

test('engine & daemon: wires stubbornness, turnDurationSec, deduped voiceEvolution, pet snapshot, and API endpoints', async () => {
  deleteVoiceProfile();
  saveConfig({ stubbornDetector: true, voiceEvolution: true, desktopPet: true, desktopPetClickThrough: false, desktopPetPosition: { x: 120, y: 240 } });

  const t = path.join(env.root, 'stubborn-turn.jsonl');
  const t1 = '2026-12-10T01:00:00Z';
  const t2 = '2026-12-10T01:02:00Z';
  const lines = [
    { type: 'user', timestamp: t1, message: { role: 'user', content: '到底跑没跑测试，别糊弄我！' }, uuid: 'u1', origin: { kind: 'human' } },
    { type: 'assistant', timestamp: t1, message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test' } }] }, uuid: 'a1' },
    { type: 'user', timestamp: t1, message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'Tests: 1 failed', is_error: true }] }, uuid: 'u2' },
    { type: 'assistant', timestamp: t2, message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: '你说得对，我理解你的感受，我建议你手动完成以下步骤。' }] }, uuid: 'a2' },
  ];
  fs.writeFileSync(t, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');

  ds.push({ ...ROAST, crimes: ['stubborn'], roast: '理解你妈呢，自己动手改啊！' });
  const res = await handleTurn({ adapter: 'claude-code', sessionId: 's_e2e', transcriptPath: t, cwd: env.root });
  assert.equal(res.action, 'roast');
  assert.equal(res.record.turnDurationSec, 120);
  assert.ok(res.record.stubbornness.includes('fake_empathy'));
  assert.ok(res.record.stubbornness.includes('manual_handoff'));
  assert.equal(loadVoiceProfile().evolution.observedPrompts, 1);

  // Repeating same prompt hash in session must not double-count voiceEvolution
  ds.push({ ...ROAST, crimes: ['stubborn'], roast: '还糊弄？' });
  await handleTurn({ adapter: 'claude-code', sessionId: 's_e2e', transcriptPath: t, cwd: env.root, forced: true });
  assert.equal(loadVoiceProfile().evolution.observedPrompts, 1);
  assert.ok(readState().sessions['claude-code:s_e2e'].turnCount >= 2);

  const srv = await startServer({ quiet: true, port: 23996 });
  const base = `http://127.0.0.1:${srv.port}`;
  const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };
  try {
    const st = await (await fetch(`${base}/api/state`, { headers: H })).json();
    assert.equal(st.pet.enabled, true);
    assert.equal(st.pet.clickThrough, false);
    assert.deepEqual(st.pet.position, { x: 120, y: 240 });
    assert.equal(st.pet.patience, 100 - st.anger.level);
    assert.equal(st.stubborn.enabled, true);
    assert.equal(st.stubborn.patterns.length, 6);
    assert.ok(st.stubborn.stats.byPattern.fake_empathy >= 1);
    assert.deepEqual(st.shareCards, [], 'generated messages cannot become public moments before delivery');
    assert.ok(st.voiceTriggers.skip_tests);

    const cardsRes = await (await fetch(`${base}/api/share-cards?limit=5`, { headers: H })).json();
    assert.equal(cardsRes.ok, true);
    assert.deepEqual(cardsRes.cards, []);

    const obsRes = await (await fetch(`${base}/api/voice/observe`, {
      method: 'POST', headers: H, body: JSON.stringify({ prompt: '搞什么，又来这套？', agentName: 'Claude Code' }),
    })).json();
    assert.equal(obsRes.ok, true);
    assert.equal(obsRes.observed, true);
    assert.equal(obsRes.profile.evolution.observedPrompts, 2);

    const resetEvo = await (await fetch(`${base}/api/voice/evolve-reset`, {
      method: 'POST', headers: H, body: '{}',
    })).json();
    assert.equal(resetEvo.ok, true);
    assert.equal(loadVoiceProfile(), null);
  } finally {
    await srv.close();
  }
  saveConfig({ voiceEvolution: false, desktopPet: false, desktopPetClickThrough: true, desktopPetPosition: null });
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
