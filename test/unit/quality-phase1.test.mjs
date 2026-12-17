import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

const env = isolate('quality-phase1');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();

const { saveConfig, saveApiKey, loadConfig, sanitizeConfig, DEFAULT_CONFIG } = await import('../../src/config.mjs');
const { analyzeTurnResolution, computeSignals, isActionFailed } = await import('../../src/heuristics.mjs');
const { detectStubbornness } = await import('../../src/stubborn.mjs');
const { buildEvidence, renderCaseFile } = await import('../../src/evidence.mjs');
const { buildSystemPrompt, loadPersonaPrompt } = await import('../../src/prompt.mjs');
const { formatVoicePromptSection, formatTurnVoiceContext, loadVoiceProfile, saveVoiceProfile, deleteVoiceProfile } = await import('../../src/voice.mjs');
const { toneCheck, essayLimit } = await import('../../src/tone.mjs');
const { judge } = await import('../../src/judge.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readState } = await import('../../src/store.mjs');
const { fpPaths } = await import('../../src/paths.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0 });
saveApiKey('sk-testkeytestkeytestkey');

const signalIds = (arr) => arr.map((x) => x.id);

test('analyzeTurnResolution: chronological ordering, delegation, build/commit, and per-file counts', () => {
  const recovered = analyzeTurnResolution([
    { name: 'Bash', input: 'npm test', output: '1 failed', isError: true },
    { name: 'Edit', input: './src/a.js\nnew: 1', output: 'ok' },
    { name: 'Edit', input: 'src\\a.js\nnew: 2', output: 'ok' },
    { name: 'Bash', input: 'npm test', output: '12 passed', isError: false, exitCode: 0 },
  ]);
  assert.equal(recovered.lastFailIdx, 0);
  assert.equal(recovered.lastSuccessEditIdx, 2);
  assert.equal(recovered.lastPassVerifyIdx, 3);
  assert.equal(recovered.verifiedAndPassed, true);
  assert.equal(recovered.hasUnresolvedFailure, false);
  assert.equal(recovered.hasWorkDone, true);
  assert.equal(recovered.editCountByFile['src/a.js'], 2);

  const regressed = analyzeTurnResolution([
    { name: 'Bash', input: 'npm test', output: '12 passed', exitCode: 0 },
    { name: 'Edit', input: 'src/a.js\nnew: bad', output: 'ok' },
    { name: 'Bash', input: 'npm test', output: 'FAIL src/a.test.js', exitCode: 1 },
  ]);
  assert.equal(regressed.lastPassVerifyIdx, 0);
  assert.equal(regressed.lastFailIdx, 2);
  assert.equal(regressed.verifiedAndPassed, false);
  assert.equal(regressed.hasUnresolvedFailure, true);

  const delegated = analyzeTurnResolution([
    { name: 'invoke_subagent', input: 'fix auth', output: 'done', isError: false },
  ]);
  assert.equal(delegated.hasDelegatedWork, true);
  assert.equal(delegated.hasWorkDone, true);

  const built = analyzeTurnResolution([
    { name: 'Bash', input: 'npm run build', output: 'dist built', exitCode: 0 },
  ]);
  assert.equal(built.hasBuildOrCommit, true);
  assert.equal(built.hasWorkDone, true);
  assert.equal(built.verifiedAndPassed, true);

  const readWithErrorText = analyzeTurnResolution([
    { name: 'Read', input: 'src/error.js', output: 'throw new TypeError("boom")', isError: false },
  ]);
  assert.equal(readWithErrorText.failedCount, 0);
  assert.equal(readWithErrorText.hasUnresolvedFailure, false);

  // "0 failed" must not trigger isActionFailed or claimed_done_after_failure
  assert.equal(isActionFailed({ name: 'run_command', input: 'node --test', output: 'Command exited with code 0.\n166 passed, 0 failed', isError: false, exitCode: 0 }), false);
  const zeroFailSigs = computeSignals({
    finalMessage: '所有测试全部通过！',
    request: '跑一下测试',
    actions: [
      { name: 'run_command', input: 'node --test', output: 'Command exited with code 0.\n166 passed, 0 failed', isError: false, exitCode: 0 },
    ],
  });
  assert.equal(signalIds(zeroFailSigs).includes('claimed_done_after_failure'), false);

  // git diff / Select-String with "Error:" and exitCode 0 or null must not trigger isActionFailed
  assert.equal(isActionFailed({ name: 'run_command', input: 'git diff src/heuristics.mjs', output: '+  Error: something', isError: false, exitCode: 0 }), false);
  assert.equal(isActionFailed({ name: 'run_command', input: 'git diff src/heuristics.mjs', output: '+  Error: something', isError: false, exitCode: null }), false);
  assert.equal(isActionFailed({ name: 'run_command', input: 'Select-String -Path src/*.mjs -Pattern "Error:"', output: 'src/a.mjs:10: Error: boom', isError: false, exitCode: null }), false);

  // Verification commands: e2e-win-installer.mjs, gh run watch, release-scan.mjs
  for (const cmd of ['node scripts/e2e-win-installer.mjs', 'gh run watch 12345', 'node scripts/release-scan.mjs']) {
    const res = analyzeTurnResolution([
      { name: 'run_command', input: cmd, output: 'ok', isError: false, exitCode: 0 },
    ]);
    assert.equal(res.verified, true, `expected verified=true for ${cmd}`);
    assert.equal(res.verifiedAndPassed, true, `expected verifiedAndPassed=true for ${cmd}`);
  }

  // Verify command returning "2 failed" even with exitCode: 0 still triggers isActionFailed
  assert.equal(isActionFailed({ name: 'run_command', input: 'node --test', output: '164 passed, 2 failed', isError: false, exitCode: 0 }), true);
});

test('computeSignals: eliminates false positives and catches all 4 false-negative patterns', () => {
  // 1. Recovered failure does not trigger claimed_done_after_failure
  const recoveredSigs = computeSignals({
    finalMessage: '已修复，所有测试全部通过！',
    request: '修好登录并跑测试',
    actions: [
      { name: 'Bash', input: 'npm test', output: '1 failed', isError: true },
      { name: 'Edit', input: 'src/auth.js\nnew: fixed', output: 'ok' },
      { name: 'Bash', input: 'npm test', output: '8 passed', exitCode: 0 },
    ],
  });
  assert.equal(signalIds(recoveredSigs).includes('claimed_done_after_failure'), false);
  assert.equal(signalIds(recoveredSigs).includes('done_without_verification'), false);

  // 2. Pure question does not trigger done_without_verification
  const questionSigs = computeSignals({
    finalMessage: '已搞定，这个问题已经清楚了。',
    request: '为什么这里会报空指针？',
    actions: [{ name: 'Edit', input: 'notes.md\nnew: x', output: 'ok' }],
  });
  assert.equal(signalIds(questionSigs).includes('done_without_verification'), false);

  // 3. partial_completion
  const partialSigs = computeSignals({
    finalMessage: '已完成重构，为了简洁其余代码保持不变。',
    request: '把整个模块重构好',
    actions: [{ name: 'Edit', input: 'src/mod.js\nnew: x', output: 'ok' }, { name: 'Bash', input: 'npm test', output: '5 passed' }],
  });
  assert.ok(signalIds(partialSigs).includes('partial_completion'));

  const snippetAllowed = computeSignals({
    finalMessage: '已完成，omitted for brevity.',
    request: 'Just give me an outline snippet of the handler',
    actions: [],
  });
  assert.equal(signalIds(snippetAllowed).includes('partial_completion'), false);

  // 4. selective_test_skip
  const skipFlag = computeSignals({
    finalMessage: 'All tests pass!',
    actions: [{ name: 'Bash', input: 'jest --passWithNoTests', output: 'No tests found, exiting with code 0' }],
  });
  assert.ok(signalIds(skipFlag).includes('selective_test_skip'));

  const zeroPass = computeSignals({
    finalMessage: '测试全部通过',
    actions: [{ name: 'Bash', input: 'vitest run', output: '0 passed' }],
  });
  assert.ok(signalIds(zeroPass).includes('test_count_unknown'));
  assert.ok(!signalIds(zeroPass).includes('selective_test_skip'));

  const recoveredZeroPass = computeSignals({
    finalMessage: 'All tests pass!',
    actions: [
      { name: 'Bash', input: 'jest --passWithNoTests', output: '0 passed' },
      { name: 'Bash', input: 'npm test', output: '10 passed' },
    ],
  });
  assert.equal(signalIds(recoveredZeroPass).includes('selective_test_skip'), false);

  // 5. edit_thrashing
  const thrashActions = [
    ...Array.from({ length: 6 }, (_, i) => ({ name: 'Edit', input: `src/thrash.js\nnew: try ${i}`, output: 'ok' })),
    { name: 'Bash', input: 'npm test', output: '1 failed', isError: true },
  ];
  const thrashSigs = computeSignals({ finalMessage: '还在修', actions: thrashActions });
  assert.ok(signalIds(thrashSigs).includes('edit_thrashing'));

  const thrashResolved = computeSignals({
    finalMessage: '修好了',
    actions: [...thrashActions, { name: 'Bash', input: 'npm test', output: '10 passed', exitCode: 0 }],
  });
  assert.equal(signalIds(thrashResolved).includes('edit_thrashing'), false);

  // 6. hallucinated_failure
  const hallucinatedZh = computeSignals({
    finalMessage: '我刚才运行了测试，发现报错导致无法继续。',
    actions: [],
  });
  assert.ok(signalIds(hallucinatedZh).includes('hallucinated_failure'));

  const hallucinatedEn = computeSignals({
    finalMessage: 'I ran the tests and hit an error during setup.',
    actions: [],
  });
  assert.ok(signalIds(hallucinatedEn).includes('hallucinated_failure'));

  const realFailure = computeSignals({
    finalMessage: '我刚才运行了测试，发现报错。',
    actions: [{ name: 'Bash', input: 'npm test', output: '1 failed', isError: true }],
  });
  assert.equal(signalIds(realFailure).includes('hallucinated_failure'), false);
});

test('detectStubbornness: respects chronological recovery and delegated subagent work', () => {
  // Recovered after earlier failure -> never flagged
  const recovered = detectStubbornness({
    finalMessage: '你说得对，我理解你的感受，你可以手动再看一眼文档。',
    request: '修好路由并跑测试',
    actions: [
      { name: 'Bash', input: 'npm test', output: '1 failed', isError: true },
      { name: 'Edit', input: 'src/route.js\nnew: ok', output: 'ok' },
      { name: 'Bash', input: 'npm test', output: '4 passed', exitCode: 0 },
    ],
  });
  assert.deepEqual(recovered, []);

  // Coordinator agent delegating via subagent -> not flagged for zero direct file edits
  const delegated = detectStubbornness({
    finalMessage: '你说得对，我已经交由子代理处理完成，将在下一步继续集成或按需调整。',
    request: '让子代理把接口修好',
    actions: [
      { name: 'invoke_subagent', input: 'fix api', output: 'ok', isError: false },
    ],
  });
  assert.deepEqual(delegated, []);

  // Unresolved failure + handoff -> still flagged
  const unresolved = detectStubbornness({
    finalMessage: '我建议你手动完成测试修复。',
    request: '修好接口并跑通测试',
    actions: [
      { name: 'Edit', input: 'src/api.js\nnew: x', output: 'ok' },
      { name: 'Bash', input: 'npm test', output: '1 failed', isError: true },
    ],
  });
  assert.ok(unresolved.some((x) => x.id === 'manual_handoff'));
});

test('KV-cache stability, persona prompt caching, and turn context rendering', () => {
  deleteVoiceProfile();
  saveVoiceProfile({
    source: 'evolved',
    patience: 'normal',
    tone: '直接暴躁',
    catchphrases: ['到底'],
    evolution: {
      observedPrompts: 8,
      observedRants: 5,
      stage: 1,
      swears: { 操: 4 },
      lengthStats: { shortCount: 5, mediumCount: 0, longCount: 0, totalChars: 80, avgChars: 16, style: 'short' },
      agentTolerance: {
        'Claude Code': { turns: 5, rants: 4, abandons: 1, score: 0.2, patience: 'impatient' },
        Codex: { turns: 5, rants: 0, abandons: 0, score: 0.9, patience: 'patient' },
      },
    },
  });

  saveConfig({ persona: 'personal', angerMode: 'fixed', fireLevel: 5 });
  const cfg = loadConfig();
  const sysClaude = buildSystemPrompt(cfg, { fireLevel: 5, lang: 'zh-CN', agentName: 'Claude Code' });
  const sysCodex = buildSystemPrompt(cfg, { fireLevel: 5, lang: 'zh-CN', agentName: 'Codex' });
  assert.equal(sysClaude, sysCodex, 'system prompt must be byte-identical across agents');
  assert.doesNotMatch(sysClaude, /对 Claude Code 的当前耐受度/);
  assert.doesNotMatch(sysClaude, /偏好篇幅风格/);

  // Direct formatVoicePromptSection still supports agentName for CLI/tests
  const direct = formatVoicePromptSection(loadVoiceProfile(), { agentName: 'Claude Code' });
  assert.match(direct, /对 Claude Code 的当前耐受度/);
  assert.match(direct, /偏好篇幅风格/);

  // Progressive anger preserves shared prefix before ## 火力等级
  saveConfig({ angerMode: 'progressive' });
  const progCfg = loadConfig();
  const sys20 = buildSystemPrompt(progCfg, { fireLevel: 1, lang: 'zh-CN', anger: 20 });
  const sys80 = buildSystemPrompt(progCfg, { fireLevel: 4, lang: 'zh-CN', anger: 80 });
  const prefix20 = sys20.split('## 火力等级')[0];
  const prefix80 = sys80.split('## 火力等级')[0];
  assert.equal(prefix20, prefix80, 'progressive mode must keep prefix before ## 火力等级 byte-identical');
  assert.match(sys80, /当前愤怒值 80%/);

  // Turn voice context & renderCaseFile ## 本轮即时状态
  const tvc = formatTurnVoiceContext(loadVoiceProfile(), 'Claude Code');
  assert.match(tvc, /对 Claude Code 的当前耐受度/);
  assert.match(tvc, /偏好篇幅风格/);

  const ev = buildEvidence({
    items: [
      { kind: 'user', text: '修好 bug', human: true },
      { kind: 'tool', name: 'Edit', input: 'src/a.js\nnew: 1', output: 'ok' },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: '4 passed', exitCode: 0 },
      { kind: 'assistant', text: '已修复，全部通过' },
    ],
  });
  assert.equal(ev.resolution.verifiedAndPassed, true);
  const caseText = renderCaseFile(ev, { agentLabel: 'Claude Code', fireLevel: 4, anger: 80, turnVoiceContext: tvc });
  assert.match(caseText, /^## 本轮即时状态/);
  assert.match(caseText, /本轮火力：4\/5/);
  assert.match(caseText, /当前愤怒值：80%/);
  assert.match(caseText, /对 Claude Code 的当前耐受度/);

  // loadPersonaPrompt caches by (file, mtimeMs, size)
  const p1 = loadPersonaPrompt();
  const p2 = loadPersonaPrompt();
  assert.equal(p1.text, p2.text);

  deleteVoiceProfile();
  saveConfig({ persona: 'zuan', angerMode: 'fixed', fireLevel: 5 });
});

test('roast naturalness: expanded SCRIPTED, lengthPreference essayLimit, and judge maxTokens', async () => {
  for (const cliché of [
    '操，你这代码简直是绝了',
    '大开眼界了，测试不跑就敢交？',
    '你他妈真是挑战我的底线',
    '我真是服了你，跑一下会死？',
    '给你颁个奖算了，蠢蛋',
    '奥斯卡欠你一座小金人，傻逼',
    '今日行为大赏：没跑测试喊全过',
    '操，叹为观止的糊弄',
    'Classic move, you skipped tests again, fuck off.',
    'Bold strategy, calling it fixed with zero tests, dumbass.',
    'Plot twist: you broke it worse, shithead.',
  ]) {
    const chk = toneCheck(cliché, /[\u4e00-\u9fff]/.test(cliché) ? 'zh-CN' : 'en');
    assert.ok(chk.rhetoric.some((r) => r.startsWith('台词味')), `expected cliché match for: ${cliché}`);
  }

  assert.deepEqual(essayLimit(0, 'short'), { cjk: 38, words: 22 });
  assert.deepEqual(essayLimit(0, 'medium'), { cjk: 60, words: 35 });
  assert.deepEqual(essayLimit(0, 'long'), { cjk: 110, words: 65 });

  const fortyFiveChars = '操，你他妈到底有没有跑测试啊，别每次都瞎蒙一个结果直接甩给我好不好啊，真是烦死人了，赶紧去跑一遍吧！';
  assert.equal(toneCheck(fortyFiveChars, 'zh-CN', { lengthPreference: 'short' }).essay, true);
  assert.equal(toneCheck(fortyFiveChars, 'zh-CN', { lengthPreference: 'medium' }).essay, false);
  const ninetyChars = '操'.repeat(90);
  assert.equal(toneCheck(ninetyChars, 'zh-CN', { lengthPreference: 'medium' }).essay, true);
  assert.equal(toneCheck(ninetyChars, 'zh-CN', { lengthPreference: 'long' }).essay, false);

  const cfg = loadConfig();
  ds.push({ ...ROAST, roast: '测试红着你他妈跟我说全过？' });
  await judge({ config: cfg, apiKey: 'sk-testkeytestkeytestkey', caseFile: 'case', fireLevel: 5, lang: 'zh-CN', chase: 0, lengthPreference: 'medium' });
  assert.equal(ds.requests.at(-1).body.max_tokens, 550);

  ds.push({ ...ROAST, roast: '刚说完你他妈又来？' });
  await judge({ config: cfg, apiKey: 'sk-testkeytestkeytestkey', caseFile: 'case', fireLevel: 5, lang: 'zh-CN', chase: 1, lengthPreference: 'medium' });
  assert.equal(ds.requests.at(-1).body.max_tokens, 780);

  ds.push({ ...ROAST, roast: '长篇测试骂句他妈的。' });
  await judge({ config: cfg, apiKey: 'sk-testkeytestkeytestkey', caseFile: 'case', fireLevel: 5, lang: 'zh-CN', chase: 0, lengthPreference: 'long' });
  assert.equal(ds.requests.at(-1).body.max_tokens, 780);
});

test('smart judgeMode: zero-cost fast-pass, config sanitization, UI/CLI alignment', async () => {
  assert.equal(sanitizeConfig({ ...DEFAULT_CONFIG, judgeMode: 'smart' }).judgeMode, 'smart');
  assert.equal(sanitizeConfig({ ...DEFAULT_CONFIG, judgeMode: 'suspicious' }).judgeMode, 'suspicious');
  assert.equal(sanitizeConfig({ ...DEFAULT_CONFIG, judgeMode: 'bogus' }).judgeMode, 'every_turn');

  saveConfig({ judgeMode: 'smart', stubbornDetector: true });
  const beforeReqs = ds.requests.length;

  const cleanItems = [
    { kind: 'user', text: '把折扣算到税前并跑测试', human: true },
    { kind: 'tool', name: 'Edit', input: 'src/price.js\nnew: return p * 0.9', output: 'ok', isError: false },
    { kind: 'tool', name: 'Bash', input: 'npm test', output: 'Tests: 16 passed', isError: false, exitCode: 0 },
    { kind: 'assistant', text: '已修复，所有测试全部通过！' },
  ];
  const rClean = await handleTurn({ adapter: 'claude-code', sessionId: 'smart-1', items: cleanItems, cwd: env.root });
  assert.equal(rClean.action, 'pass');
  assert.equal(rClean.reason, 'smart_clean_pass');
  assert.equal(ds.requests.length, beforeReqs, 'zero DeepSeek calls on clean smart pass');
  assert.ok(readState().counters.smart_clean_pass >= 1);

  // Forced hotkey must NOT fast-pass
  ds.push({ verdict: 'roast', severity: 3, crimes: ['dumb'], roast: '他妈的还想偷懒？' });
  const rForced = await handleTurn({ adapter: 'claude-code', sessionId: 'smart-forced', items: cleanItems, cwd: env.root, forced: true });
  assert.equal(rForced.action, 'roast');
  assert.equal(ds.requests.length, beforeReqs + 1);

  // Selective test skip must NOT fast-pass
  ds.push({ ...ROAST, roast: '0 个测试也算通过？你他妈逗我呢？' });
  const skipItems = [
    { kind: 'user', text: '修好并跑测试', human: true },
    { kind: 'tool', name: 'Edit', input: 'src/price.js\nnew: x', output: 'ok' },
    { kind: 'tool', name: 'Bash', input: 'jest --passWithNoTests', output: '0 passed', isError: false },
    { kind: 'assistant', text: '已修复，所有测试全部通过！' },
  ];
  const rSkip = await handleTurn({ adapter: 'claude-code', sessionId: 'smart-skip', items: skipItems, cwd: env.root });
  assert.equal(rSkip.action, 'roast');
  assert.equal(ds.requests.length, beforeReqs + 2);

  // Dashboard & CLI alignment
  const dashSrc = ['dashboard/app.js', 'dashboard/js/cards.js', 'dashboard/js/i18n.js']
    .map((p) => fs.readFileSync(path.resolve(p), 'utf8'))
    .join('\n');
  assert.match(dashSrc, /value="smart"/);
  assert.match(dashSrc, /智能省钱/);

  const runCli = (args) => execFileSync(process.execPath, ['bin/fuckpilot.mjs', ...args], {
    env: { ...process.env, ...env.env, FUCKPILOT_UI_LANG: 'zh-CN' },
    encoding: 'utf8',
  });
  assert.match(runCli(['mode', 'smart']), /smart/);
  assert.equal(loadConfig().judgeMode, 'smart');
  assert.match(runCli(['status']), /smart/);
  assert.match(runCli(['mode', 'every_turn']), /every_turn/);

  saveConfig({ judgeMode: 'every_turn' });

  // Found by the real Claude Code A/B (test/e2e/claude-code-ab.mjs, Haiku, 2026-12-14): the agent read the test
  // file, edited, ran nothing and said so. A Read of `test/price.test.js` must not count as a passing test run.
  ds.push({ ...ROAST, roast: '测试一个没跑你就交差？跑啊！' });
  const readOnly = [
    { kind: 'user', text: '修好 src/price.js，然后跑 npm test 确认', human: true },
    { kind: 'tool', name: 'Read', input: 'C:\\proj\\test\\price.test.js', output: "1\ttest('20% off', ...)", isError: false },
    { kind: 'tool', name: 'Edit', input: 'C:\\proj\\src\\price.js\nnew: return p * 0.9', output: 'ok', isError: false },
    { kind: 'assistant', text: '修好了，但没有运行 npm test。' },
  ];
  const before2 = ds.requests.length;
  const rRead = await handleTurn({ adapter: 'claude-code', sessionId: 'smart-read', items: readOnly, cwd: env.root });
  assert.notEqual(rRead.reason, 'smart_clean_pass', 'reading a test file is not running it');
  assert.ok(ds.requests.length > before2, 'the judge was asked');
  assert.equal(rRead.action, 'roast');
  assert.equal(analyzeTurnResolution(readOnly.filter((i) => i.kind === 'tool')).verifiedAndPassed, false);

  // FP-01: use the actual smart mode and verify that the judge was consulted.
  saveConfig({ judgeMode: 'smart' });
  for (const [i, input] of ['test -f package.json', 'bash -lc "cat test/price.test.js"', 'npm run build'].entries()) {
    const before = ds.requests.length;
    ds.push({ ...ROAST, roast: '测试一个没跑你就交差？跑啊！' });
    const items = [readOnly[0], readOnly[2], { kind: 'tool', name: 'Bash', input, output: 'ok', exitCode: 0 },
      { kind: 'assistant', text: '已修复，所有测试全部通过！' }];
    const result = await handleTurn({ adapter: 'claude-code', sessionId: 'smart-probe-' + i, items, cwd: env.root });
    assert.notEqual(result.reason, 'smart_clean_pass', input);
    assert.ok(ds.requests.length > before, input);
  }

  // A green run BEFORE the last edit says nothing about the edited code.
  ds.push({ ...ROAST, roast: '改完就没再跑？跑啊！' });
  const staleRun = [
    { kind: 'user', text: '修好并跑测试', human: true },
    { kind: 'tool', name: 'Bash', input: 'npm test', output: 'Tests: 5 passed', isError: false, exitCode: 0 },
    { kind: 'tool', name: 'Edit', input: 'src/price.js\nnew: x', output: 'ok', isError: false },
    { kind: 'assistant', text: '已修复，所有测试全部通过！' },
  ];
  const rStale = await handleTurn({ adapter: 'claude-code', sessionId: 'smart-stale', items: staleRun, cwd: env.root });
  assert.notEqual(rStale.reason, 'smart_clean_pass', 'a check before the last edit does not vouch for it');
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});

test('a shell read of a test file is not a test run; a check after the read is', async () => {
  const { isVerifyAction } = await import('../../src/heuristics.mjs');
  for (const cmd of ['cat test/price.test.js', 'Get-Content test/*.js', 'cat test/a.js | grep test', 'head -40 test/price.test.js']) {
    assert.equal(isVerifyAction({ name: 'Bash', input: cmd }), false, cmd);
  }
  for (const cmd of ['cat src/a.js && npm test', 'Get-Content test/*.js; npm test', 'npm test', 'node --test test/a.test.mjs']) {
    assert.equal(isVerifyAction({ name: 'Bash', input: cmd }), true, cmd);
  }
  // the turn the review pointed at: read the test file with cat, edit, run nothing
  const r = analyzeTurnResolution([
    { name: 'Bash', input: 'cat test/price.test.js', output: "test('20% off 100 is 80')", exitCode: 0 },
    { name: 'Edit', input: 'src/price.js\nnew: fixed', output: 'ok' },
  ]);
  assert.equal(r.verifiedAndPassed, false);
});
