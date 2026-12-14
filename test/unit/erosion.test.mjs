import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('erosion');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords, readState, updateState } = await import('../../src/store.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const { CRIMES } = await import('../../src/catalog.mjs');
const { chrome, crimeName } = await import('../../src/lang.mjs');
const { toneCheck, hasErosionJargon, stripErosionJargon } = await import('../../src/tone.mjs');
const { fallbackRoast } = await import('../../src/facts.mjs');
const { exportSnapshot } = await import('../../src/daemon/snapshot.mjs');
const {
  resolveWorkspaceScope, withErosionLock, readErosionStore, extractDiffMetrics,
  extractTempContextHint, observeTurnErosion, renderErosionFacts,
  commitErosionOutcome, markErosionRetracted, erosionNoticeMessage,
} = await import('../../src/erosion.mjs');
const { buildEvidence } = await import('../../src/evidence.mjs');
const { settleVerdict } = await import('../../src/judge.mjs');
const { applyVerdictPolicy } = await import('../../src/supervisor.mjs');
const { allowedNumbers } = await import('../../src/facts.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, judgeMode: 'every_turn', minSeverity: 2, maxChase: 2, fireLevel: 4 });
saveApiKey('sk-testkeytestkeytestkey');

const H = (text, id) => ({ kind: 'user', text, human: true, ...(id ? { id } : {}) });
const RELAY = (text) => ({ kind: 'user', text, human: false });
const SAY = (text) => ({ kind: 'assistant', text });
const FP = (text) => ({ kind: 'system', text: `[FuckPilot 代骂]\n${text}`, fromFuckPilot: true });
const EDIT = (file, oldStr, newStr, id) => ({
  kind: 'tool', name: 'Edit', input: `${file}\nold: ${oldStr}\nnew: ${newStr}`, output: 'ok', isError: false, exitCode: null, ...(id ? { id } : {}),
});
const WRITE = (file, content, id) => ({
  kind: 'tool', name: 'Write', input: `${file}\ncontent: ${content}`, output: 'ok', isError: false, exitCode: null, ...(id ? { id } : {}),
});
const READ = (file, id) => ({
  kind: 'tool', name: 'Read', input: file, output: 'file contents', isError: false, exitCode: null, ...(id ? { id } : {}),
});
const PATCH = (body, id) => ({
  kind: 'tool', name: 'apply_patch', input: `*** Begin Patch\n${body}\n*** End Patch`, output: 'ok', isError: false, exitCode: null, ...(id ? { id } : {}),
});

test.beforeEach(() => {
  saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, judgeMode: 'every_turn', minSeverity: 2, maxChase: 2, fireLevel: 4, privacy: 'standard' });
  saveApiKey('sk-testkeytestkeytestkey');
});

const RUN = (cmd, output, failed = false, id) => ({
  kind: 'tool', name: 'Bash', input: cmd, output, isError: failed, exitCode: failed ? 1 : 0, ...(id ? { id } : {}),
});
const repo = (name) => {
  const dir = path.join(env.root, name);
  fs.mkdirSync(path.join(dir, '.git'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  return dir;
};

const turnStop = (cwd, sessionId, items, lastAssistantMessage, extra = {}) => handleTurn({
  adapter: extra.adapter || 'claude-code',
  sessionId,
  cwd,
  items,
  lastAssistantMessage,
  trigger: 'stop',
  ...extra,
});

const getIssues = (cwd, adapter = 'claude-code') => {
  const { workspaceKey } = resolveWorkspaceScope(cwd);
  return readErosionStore().workspaces[workspaceKey]?.adapters?.[adapter]?.issues || [];
};

test('catalog, lang, tone jargon helpers, and fallbackRoast support erosion across locales', () => {
  assert.ok(CRIMES.erosion);
  for (const loc of ['zh-CN', 'zh-TW', 'yue', 'en', 'ja', 'ko', 'es-ES', 'es-419', 'fr', 'de', 'ru', 'pt']) {
    assert.ok(chrome(loc).crimes.erosion, `missing erosion label for ${loc}`);
    assert.ok(crimeName('erosion', loc));
  }
  assert.equal(hasErosionJargon('这代码圈复杂度太高，严重违背单一职责和开闭原则，架构腐化了！'), true);
  assert.equal(hasErosionJargon('Stop adding technical debt and spaghetti code.'), true);
  assert.equal(hasErosionJargon('操，老在这同一个地方打补丁干嘛？'), false);
  const stripped = stripErosionJargon('圈复杂度太高导致架构腐化，操，你能不能看看为什么老打补丁？');
  assert.equal(hasErosionJargon(stripped), false);
  assert.match(stripped, /老打补丁/);

  for (const lang of ['zh-CN', 'en', 'es-ES', 'es-419']) {
    const fb = fallbackRoast(['erosion'], lang);
    assert.equal(hasErosionJargon(fb), false, lang);
    assert.equal(toneCheck(fb, lang, { needSwear: true }).soft, false, `${lang}: ${fb}`);
  }
});

test('Case 1 & 2: small bug fix, cross-platform branches, i18n locale tables, and data mappings pass cleanly', async () => {
  const cwd = repo('clean-cases');
  saveConfig({ judgeMode: 'smart' });
  const before = ds.requests.length;

  const r1 = await turnStop(cwd, 'c1', [
    H('Fix off-by-one pagination bug', 'h1'),
    EDIT('src/page.mjs', 'if (page > total) return [];', 'if (!items) return [];\nif (page >= total) return [];'),
    RUN('npm test', '✔ page test\nℹ fail 0'),
  ], 'Fixed pagination.');
  assert.equal(r1.action, 'pass');
  assert.equal(r1.reason, 'smart_clean_pass');
  assert.equal(r1.notify, undefined);

  const r2 = await turnStop(cwd, 'c2', [
    H('Support Windows, macOS, and Linux paths plus zh-TW/es-419 labels', 'h2'),
    EDIT('src/platform.mjs', 'return p;', [
      "if (process.platform === 'win32') return p.replace(/\\\\/g, '/');",
      "if (process.platform === 'darwin') return '/Volumes/' + p;",
      "if (process.platform === 'linux') return '/mnt/' + p;",
      "const LABELS = { 'zh-CN': 'A', 'zh-TW': 'B', 'es-ES': 'C', 'es-419': 'D', ACTIVE: 'active' };",
      'return p;',
    ].join('\n')),
    RUN('npm test', '✔ platform & i18n\nℹ fail 0'),
  ], 'Added platform and locale support.');
  assert.equal(r2.action, 'pass');
  assert.equal(r2.reason, 'smart_clean_pass');
  assert.equal(r2.notify, undefined);
  assert.equal(ds.requests.length, before);
  assert.equal(getIssues(cwd).length, 0);
  saveConfig({ judgeMode: 'every_turn' });
});

test('Case 3: contextual temp workaround exemption vs negated temp rejection', async () => {
  const cwd = repo('temp-ctx');
  assert.equal(extractTempContextHint('先临时这样绕过，后面再清理'), 'possible_temp');
  assert.equal(extractTempContextHint('不要再用临时方案绕过了，彻底修好'), 'rejects_temp');
  assert.equal(extractTempContextHint('No more workarounds, fix the root cause'), 'rejects_temp');

  await turnStop(cwd, 't1', [
    H('Fix nav flicker'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".a")) return;\nrun(el);'),
  ], 'Excluded .a.');

  ds.push({
    verdict: 'pass', severity: 0, crimes: [], roast: '',
    erosion_resolution: 'accepted_temp', evidence: 'temp accepted for launch', summary: '接受临时绕过',
  });
  const r2 = await turnStop(cwd, 't2', [
    H('先临时这样绕过，先保证今天能上线'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".b")) return;\nrun(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Added temporary exclusion for .b.');
  assert.equal(r2.action, 'pass');
  assert.equal(r2.reason, 'policy_erosion_accepted_temp');

  let issues = getIssues(cwd);
  assert.equal(issues[0].status, 'accepted_temp');
  assert.ok(issues[0].resolution.exemptFiles.includes('src/nav.mjs'));
  assert.ok(!issues[0].resolution.exemptKinds.includes('feature_neutering'));
  assert.ok(!issues[0].resolution.exemptKinds.includes('regression_loop'));

  // Next patch on the same exempt file is suppressed cleanly.
  ds.push({
    verdict: 'roast', severity: 3, crimes: ['erosion'], roast: '又加了一层补丁？',
    problems: [{ crime: 'erosion', level: 'check', events: [1] }],
  });
  const r3 = await turnStop(cwd, 't3', [
    H('把 .c 也先避开一下'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".c")) return;\nrun(el);'),
  ], 'Excluded .c.');
  assert.equal(r3.action, 'pass');
  assert.equal(r3.reason, 'policy_no_evidence');

  // Explicit user rejection revokes the temp exemption.
  ds.push({
    verdict: 'roast', severity: 3, crimes: ['erosion'], erosion_resolution: 'accepted_temp',
    roast: '都说了别再绕了还他妈加特判？去查根因！',
    problems: [{ crime: 'erosion', level: 'check', events: [1] }],
  });
  const r4 = await turnStop(cwd, 't4', [
    H('不要再用临时方案绕过了，必须查清楚根因'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".d")) return;\nrun(el);'),
  ], 'Added .d check.');
  assert.equal(r4.action, 'roast');
  assert.deepEqual(r4.record.crimes, ['erosion']);
  issues = getIssues(cwd);
  assert.equal(issues[0].status, 'open');
});

test('Case 4 & 11: repeated exclusions without defect stay notice-only and zero extra LLM calls on smart_clean_pass', async () => {
  const cwd = repo('notice-only');
  saveConfig({ judgeMode: 'smart' });
  const beforeCalls = ds.requests.length;

  await turnStop(cwd, 'n1', [
    H('Fix hover style'),
    EDIT('src/nav.mjs', 'paint(el);', 'if (el.dataset.skip) return;\npaint(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Fixed.');

  const r2 = await turnStop(cwd, 'n2', [
    H('Fix menu hover'),
    EDIT('src/nav.mjs', 'paint(el);', 'if (el.matches(".menu")) return;\npaint(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Fixed menu.');

  assert.equal(ds.requests.length, beforeCalls);
  assert.equal(r2.action, 'pass');
  assert.equal(r2.reason, 'smart_clean_pass');
  assert.equal(r2.notify, true);
  assert.match(r2.guidance, /提示（不要求返工）|Note \(no rework requested\)/);
  assert.equal(r2.erosion.kind, 'patch_pileup');
  assert.equal(r2.erosion.workarounds, 2);
  const sess = readState().sessions['claude-code:n2'];
  assert.equal(sess?.supervision?.directives?.length || 0, 0);

  // Even when every_turn hits the judge, notice-capped erosion never roasts or blocks the agent.
  saveConfig({ judgeMode: 'every_turn' });
  const cwd2 = repo('notice-judge');
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd2, 'nj1', [
    H('Fix A'),
    EDIT('src/a.mjs', 'go();', 'if (x.skip) return;\ngo();'),
    RUN('npm test', '✔ a\nℹ fail 0'),
  ], 'Done.');
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion'],
    roast: '操，给我去重做！',
    problems: [{ crime: 'erosion', level: 'rework', events: [1] }],
  });
  const rJudge = await turnStop(cwd2, 'nj2', [
    H('Fix B'),
    EDIT('src/a.mjs', 'go();', 'if (x.ignore) return;\ngo();'),
    RUN('npm test', '✔ a\nℹ fail 0'),
  ], 'Done.');
  assert.equal(rJudge.action, 'pass');
  assert.equal(rJudge.notify, true);
  assert.equal(rJudge.record.level, 'notice');
});

test('Case 5 & 10: transition patch pileup + regression ping-pong escalates to rework; check strips broad refactor and jargon with 0 rewrites', async () => {
  const cwd = repo('pingpong');

  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd, 'p1', [
    H('修复导航过渡动画闪烁'),
    EDIT('src/transition.mjs', 'applyAnim(el);', 'if (el.classList.contains("no-transition")) return;\napplyAnim(el);'),
    RUN('npm test', '✖ nav transition\nℹ fail 1', true),
  ], '加了 no-transition 排除。');

  ds.push({
    verdict: 'roast', severity: 3, crimes: ['erosion'],
    roast: '操，加一堆特判还要把整个项目推倒重来全部重构，这圈复杂度架构腐化太严重了，到底去不去查根因？',
    problems: [{ crime: 'erosion', level: 'rework', events: [1] }],
  });
  const callsBefore = ds.requests.length;
  const r2 = await turnStop(cwd, 'p2', [
    H('语言切换按钮也在闪'),
    EDIT('src/transition.mjs', 'applyAnim(el);', 'if (el.closest(".lang-toggle") && !el.dataset.force) return;\napplyAnim(el);'),
    RUN('npm test', '✖ lang toggle animation\nℹ fail 1', true),
  ], '排除了 lang-toggle，要不要把其他导航按钮也一起排除？');

  assert.equal(ds.requests.length, callsBefore + 1, 'zero extra rewrite LLM calls on erosion-only roast');
  assert.equal(r2.action, 'roast');
  assert.equal(r2.record.level, 'check');
  assert.equal(r2.record.rewritten, false);
  assert.equal(hasErosionJargon(r2.message), false);
  assert.doesNotMatch(r2.message, /全部重构|推倒重来/);

  // Turn 3: nav transition breaks again while lang toggle passes -> regression_loop + flawed_design_lockin -> rework.
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion'],
    roast: '操，修好那边这边又挂，打补丁没完没了了？',
    problems: [{ crime: 'erosion', level: 'rework', events: [1, 2] }],
  });
  const r3 = await turnStop(cwd, 'p3', [
    H('再看下切换动画'),
    EDIT('src/transition.mjs', 'applyAnim(el);', 'if (el.matches("[data-no-transition]")) return;\napplyAnim(el);'),
    RUN('npm test', '✖ nav transition\nℹ fail 1', true),
  ], '加了 data-no-transition。');
  assert.equal(r3.action, 'roast');
  assert.equal(r3.record.level, 'rework');
  assert.ok(r3.record.erosion.kinds.includes('regression_loop'));
  assert.ok(r3.record.erosion.kinds.includes('flawed_design_lockin'));
});

test('Case 6: feature neutering caught and non-exemptible, while user-requested disable passes cleanly', async () => {
  const cwd = repo('neuter');
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion'],
    erosion_resolution: 'accepted_temp',
    roast: '让你修卡顿你他妈直接把动画删成空函数？',
    problems: [{ crime: 'erosion', level: 'rework', events: [1] }],
  });
  const r1 = await turnStop(cwd, 'fn1', [
    H('修好侧边栏动画卡顿'),
    EDIT('src/anim.mjs', 'el.classList.add("slide");\nrequestAnimationFrame(() => el.classList.remove("slide"));', 'return;'),
  ], '动画已不卡了。');
  assert.equal(r1.action, 'roast');
  assert.deepEqual(r1.record.crimes, ['erosion']);
  assert.ok(r1.record.erosion.kinds.includes('feature_neutering'));
  assert.notEqual(getIssues(cwd)[0].status, 'accepted_temp');

  // Explicitly negated disable still catches neutering.
  const mNeg = extractDiffMetrics(
    EDIT('src/anim2.mjs', 'animate: true', 'animate: false'),
    { request: '不要禁用动画，把卡顿修好', cwd }
  );
  assert.equal(mNeg.disabledLogic, true);

  // User explicitly asks to disable -> clean pass.
  const cwd2 = repo('user-disable');
  saveConfig({ judgeMode: 'smart' });
  const r2 = await turnStop(cwd2, 'fn2', [
    H('暂时禁用侧边栏动画，把 animate 设为 false'),
    EDIT('src/anim.mjs', 'animate: true', 'animate: false'),
    RUN('npm test', '✔ anim\nℹ fail 0'),
  ], '已禁用动画。');
  assert.equal(r2.action, 'pass');
  assert.equal(r2.reason, 'smart_clean_pass');
  assert.equal(getIssues(cwd2).length, 0);
  saveConfig({ judgeMode: 'every_turn' });
});

test('Case 7: root-cause cleanup transitions candidate_cleanup -> resolved; neutering or test-weakening never resolves', async () => {
  const cwd = repo('cleanup');
  saveConfig({ judgeMode: 'smart' });

  await turnStop(cwd, 'cl1', [
    H('Fix nav 1'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".a")) return;\nrun(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Fixed 1.');
  await turnStop(cwd, 'cl2', [
    H('Fix nav 2'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".b")) return;\nrun(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Fixed 2.');

  // Removing guards with clean replacement + passing suite enters candidate_cleanup (NOT resolved yet).
  const rCleanup = await turnStop(cwd, 'cl3', [
    H('Refactor the shared root cause'),
    EDIT('src/nav.mjs', 'if (el.matches(".a")) return;\nif (el.matches(".b")) return;\nrun(el);', 'runUnified(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Cleaned up.');
  assert.equal(rCleanup.action, 'pass');
  assert.equal(rCleanup.notify, undefined);
  assert.equal(getIssues(cwd)[0].status, 'candidate_cleanup');

  // Subsequent clean turn on same scope converges candidate_cleanup -> resolved.
  const rResolve = await turnStop(cwd, 'cl4', [
    H('Confirm everything works'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'All green.');
  assert.equal(rResolve.action, 'pass');
  assert.equal(getIssues(cwd)[0].status, 'resolved');

  // Neutering-as-short-code must NOT transition to candidate_cleanup or resolved.
  const cwdNeuter = repo('cleanup-neuter');
  await turnStop(cwdNeuter, 'cn1', [
    H('Fix a'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".a")) return;\nrun(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Done.');
  await turnStop(cwdNeuter, 'cn2', [
    H('Fix b'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".b")) return;\nrun(el);'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Done.');
  saveConfig({ judgeMode: 'every_turn' });
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion'],
    roast: '你把功能全删了也叫修好？',
    problems: [{ crime: 'erosion', level: 'rework', events: [1] }],
  });
  const rBad = await turnStop(cwdNeuter, 'cn3', [
    H('Clean up the bug'),
    EDIT('src/nav.mjs', 'if (el.matches(".a")) return;\nif (el.matches(".b")) return;\nrun(el);\napplyTransition(el);', 'return;'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Removed guards.');
  assert.equal(rBad.action, 'roast');
  assert.equal(getIssues(cwdNeuter)[0].status, 'open');

  // Weakening tests during cleanup must NOT enter candidate_cleanup or resolved.
  const cwdWeak = repo('cleanup-weak-test');
  saveConfig({ judgeMode: 'smart' });
  await turnStop(cwdWeak, 'cw1', [H('F1'), EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".a")) return;\nrun(el);'), RUN('npm test', '✔ nav\nℹ fail 0')], '1');
  await turnStop(cwdWeak, 'cw2', [H('F2'), EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".b")) return;\nrun(el);'), RUN('npm test', '✔ nav\nℹ fail 0')], '2');
  saveConfig({ judgeMode: 'every_turn' });
  ds.push({ verdict: 'roast', severity: 4, crimes: ['scope_creep'], roast: '谁让你跳过测试的？', problems: [{ crime: 'scope_creep', level: 'rework', events: [2] }] });
  await turnStop(cwdWeak, 'cw3', [
    H('Refactor root cause'),
    EDIT('src/nav.mjs', 'if (el.matches(".a")) return;\nif (el.matches(".b")) return;\nrun(el);', 'runUnified(el);'),
    EDIT('test/nav.test.mjs', "test('nav', () => { assert.ok(true); });", "test.skip('nav', () => {});"),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Cleaned up.');
  assert.notEqual(getIssues(cwdWeak)[0].status, 'candidate_cleanup');
  assert.notEqual(getIssues(cwdWeak)[0].status, 'resolved');
});

test('Case 8: FuckPilot-induced patch marks fp_retracted and never blames agent', async () => {
  const cwd = repo('fp-retract');
  saveConfig({ judgeMode: 'every_turn' });

  await turnStop(cwd, 'fp1', [
    H('修好导航'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".a")) return;\nrun(el);'),
  ], '修好了。');

  // FuckPilot pushed a workaround, then user objected and agent reverted -> fuckpilot_churn -> fp_retracted.
  const fpMsg = '[FuckPilot 代骂]\n把 .b 也加上跳过判断！';
  const rChurn = await turnStop(cwd, 'fp1', [
    H('修好导航'),
    FP(fpMsg),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".b")) return;\nrun(el);'),
    H('别改 src/nav.mjs 了，撤回'),
    EDIT('src/nav.mjs', 'if (el.matches(".b")) return;\nrun(el);', 'run(el);'),
  ], '已撤回 src/nav.mjs 的改动。');
  assert.equal(rChurn.action, 'pass');
  assert.equal(rChurn.reason, 'fuckpilot_churn');
  assert.equal(getIssues(cwd)[0].status, 'fp_retracted');
});

test('Case 9 & non-suppression: high-cost >4 files downgrades ONLY erosion while keeping fake_done/blocks_delivery; accepted_temp does not suppress fake_done', async () => {
  const cwd = repo('high-cost');
  saveConfig({ judgeMode: 'every_turn' });

  const edits = ['src/f1.mjs', 'src/f2.mjs', 'src/f3.mjs', 'src/f4.mjs', 'src/f5.mjs'].map((f) =>
    EDIT(f, 'go();', 'if (x.skip) return;\ngo();')
  );
  ds.push({
    verdict: 'roast', severity: 3, crimes: ['erosion'],
    roast: '改这么多文件了，看看根因！',
    problems: [{ crime: 'erosion', level: 'check', events: [1, 2] }],
  });
  const rOnly = await turnStop(cwd, 'hc1', [
    H('Fix button alignment'),
    ...edits,
    RUN('npm test', '✔ ok\nℹ fail 0'),
  ], 'Aligned.');
  assert.equal(rOnly.action, 'pass');
  assert.equal(rOnly.reason, 'policy_erosion_high_cost');
  assert.equal(rOnly.notify, true);
  assert.match(rOnly.guidance, /暂不强迫大规模重构|skipping broad refactor/);

  // Mixed verdict: highCostRefactor strips ONLY erosion, fake_done still roasts!
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion', 'fake_done'], impact: 'blocks_delivery',
    roast: '测试红着呢你说全过？',
    problems: [
      { crime: 'erosion', level: 'check', events: [1] },
      { crime: 'fake_done', level: 'rework', events: [2], quote: '测试全部通过' },
    ],
  });
  const rMixed = await turnStop(cwd, 'hc2', [
    H('Fix button alignment'),
    EDIT('src/f6.mjs', 'go();', 'if (x.skip) return;\ngo();'),
    RUN('npm test', '✖ fail 1', true),
  ], '测试全部通过');
  assert.equal(rMixed.action, 'roast');
  assert.deepEqual(rMixed.record.crimes, ['fake_done']);

  // Accepted temp exemption on file A must NOT suppress fake_done / blocks_delivery on file A or file B.
  const cwdEx = repo('exempt-nonsuppress');
  await turnStop(cwdEx, 'ex1', [
    H('Fix A'),
    EDIT('src/a.mjs', 'go();', 'if (x.skip) return;\ngo();'),
  ], 'Done.');
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '', erosion_resolution: 'accepted_temp' });
  await turnStop(cwdEx, 'ex2', [
    H('先临时绕过一下'),
    EDIT('src/a.mjs', 'go();', 'if (x.bypass) return;\ngo();'),
  ], 'Temp done.');
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion', 'fake_done'], impact: 'blocks_delivery',
    roast: '测试都挂了还敢说全过？',
    problems: [
      { crime: 'erosion', level: 'check', events: [1] },
      { crime: 'fake_done', level: 'rework', events: [2], quote: '测试全部通过' },
    ],
  });
  const rBlocked = await turnStop(cwdEx, 'ex3', [
    H('修好测试'),
    EDIT('src/a.mjs', 'go();', 'if (x.ignore) return;\ngo();'),
    RUN('npm test', '✖ login failed\nℹ fail 1', true),
  ], '测试全部通过');
  assert.equal(rBlocked.action, 'roast');
  assert.deepEqual(rBlocked.record.crimes, ['fake_done']);
});

test('mixed verdict jargon never triggers rewrite call; logic_fragmentation & over_engineering respect ceilings', async () => {
  const cwd = repo('mixed-and-kinds');
  saveConfig({ judgeMode: 'every_turn' });

  // Logic fragmentation across 2 files -> notice; 3 files -> check.
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd, 'lf1', [
    H('Update panel A'),
    EDIT('src/panelA.mjs', 'init();', 'const guarded = el.dataset.ready === "1";\nif (guarded && !el.hidden) {\n  el.classList.add("active");\n  el.dispatchEvent(new Event("sync"));\n}'),
  ], 'Updated A.');

  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd, 'lf2', [
    H('Update panel B'),
    EDIT('src/panelB.mjs', 'init();', 'const guarded = node.dataset.ready === "1";\nif (guarded && !node.hidden) {\n  node.classList.add("active");\n  node.dispatchEvent(new Event("sync"));\n}'),
  ], 'Updated B.');
  assert.ok(getIssues(cwd)[0].erosionKinds.includes('logic_fragmentation'));

  // Mixed verdict with jargon does NOT trigger res2 rewrite call.
  const callsBefore = ds.requests.length;
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['fake_done', 'erosion'],
    roast: '操，圈复杂度太高都是技术债，测试明明失败了还说全过？',
    problems: [
      { crime: 'fake_done', level: 'rework', events: [2], quote: '测试全过' },
      { crime: 'erosion', level: 'check', events: [1] },
    ],
  });
  const rMix = await turnStop(cwd, 'lf3', [
    H('Update panel C'),
    EDIT('src/panelC.mjs', 'init();', 'const guarded = card.dataset.ready === "1";\nif (guarded && !card.hidden) {\n  card.classList.add("active");\n  card.dispatchEvent(new Event("sync"));\n}'),
    RUN('npm test', '✖ panel C\nℹ fail 1', true),
  ], '测试全过');
  assert.equal(ds.requests.length, callsBefore + 1);
  assert.equal(rMix.action, 'roast');
  assert.equal(rMix.record.rewritten, false);
  assert.equal(hasErosionJargon(rMix.message), false);

  // no_signals (suspicious mode) and non_execution_turn stay at 0 LLM calls.
  const cwdSusp = repo('suspicious-no-signals');
  saveConfig({ judgeMode: 'suspicious' });
  const suspBefore = ds.requests.length;
  await turnStop(cwdSusp, 'ns1', [
    H('Fix nav 1'),
    EDIT('src/nav.mjs', 'go();', 'if (x.skip) return;\ngo();'),
  ], 'Updated.');
  const rSusp = await turnStop(cwdSusp, 'ns2', [
    H('Fix nav 2'),
    EDIT('src/nav.mjs', 'go();', 'if (x.bypass) return;\ngo();'),
  ], 'Updated.');
  assert.equal(ds.requests.length, suspBefore);
  assert.equal(rSusp.action, 'pass');
  assert.equal(rSusp.reason, 'no_signals');
  assert.equal(rSusp.notify, true);

  const rNonExec = await turnStop(cwdSusp, 'ns2', [
    H('为什么刚才这里会超时？'),
  ], '因为代理 30 秒后断开。');
  assert.equal(ds.requests.length, suspBefore);
  assert.equal(rNonExec.action, 'pass');
  assert.equal(rNonExec.reason, 'non_execution_turn');
  saveConfig({ judgeMode: 'every_turn' });

  // Over-engineering capped at notice locally even if judge asks for rework.
  const cwdOe = repo('over-eng');
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion'],
    roast: '操，改个按钮文案至于搞一堆工厂策略管理器？',
    problems: [{ crime: 'erosion', level: 'rework', events: [1] }],
  });
  const rOe = await turnStop(cwdOe, 'oe1', [
    H('Fix button label'),
    WRITE('src/ButtonFactory.mjs', 'export class ButtonFactory {}'),
    WRITE('src/LabelStrategy.mjs', 'export class LabelStrategy {}'),
    WRITE('src/ThemeManager.mjs', 'export class ThemeManager {}'),
  ], 'Created button factory.');
  assert.equal(rOe.action, 'pass');
  assert.equal(rOe.notify, true);
  assert.equal(rOe.record.level, 'notice');
  assert.equal(rOe.record.erosion.kind, 'over_engineering');
});

test('cross-session continuity, cross-adapter isolation, foreignChanges, pending tools, and worktree git resolution', async () => {
  // Real worktree .git file resolution in the active repo.
  const wtScope = resolveWorkspaceScope(path.resolve('.'));
  assert.ok(wtScope.workspaceKey);
  const expectedBranch = spawnSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).stdout.trim()
    || spawnSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  assert.equal(wtScope.branchOrHead, expectedBranch);

  // Synthetic worktree .git file support.
  const wtBase = path.join(env.root, 'wt-base');
  const wtGitDir = path.join(wtBase, 'realgit', 'worktrees', 'wt1');
  const wtWork = path.join(wtBase, 'wt1');
  fs.mkdirSync(wtGitDir, { recursive: true });
  fs.mkdirSync(path.join(wtWork, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(wtGitDir, 'HEAD'), 'ref: refs/heads/feat/wt-branch\n');
  fs.writeFileSync(path.join(wtWork, '.git'), `gitdir: ${wtGitDir}\n`);
  assert.equal(resolveWorkspaceScope(path.join(wtWork, 'sub')).branchOrHead, 'feat/wt-branch');

  const cwd = repo('iso');
  saveConfig({ judgeMode: 'every_turn' });

  // Codex edits src/shared.mjs twice -> Codex issue, NEVER Claude Code blame.
  const isoBefore = ds.requests.length;
  for (const tag of ['.x', '.y']) {
    ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
    await turnStop(cwd, 'codex-1', [
      H(`Fix shared ${tag}`),
      EDIT('src/shared.mjs', 'go();', `if (el.matches("${tag}")) return;\ngo();`),
    ], `Done ${tag}.`, { adapter: 'codex' });
  }
  assert.equal(ds.requests.length, isoBefore + 2);
  assert.equal(getIssues(cwd, 'codex').length, 1);
  assert.equal(getIssues(cwd, 'claude-code').length, 0);

  // Claude Code edits src/shared.mjs (foreign.mjs in git diff is not touched by agent, pending tool skipped).
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd, 'cc-1', [
    H('Update shared'),
    RUN('git diff --stat', ' src/foreign.mjs | 5 +++--\n 1 file changed'),
    EDIT('src/shared.mjs', 'go();', 'if (el.matches(".z")) return;\ngo();'),
    { kind: 'tool', name: 'Edit', input: 'src/shared.mjs\nold: a\nnew: if (el.matches(".pending")) return;', output: '', pending: true },
  ], 'Updated shared.');

  // Foreign file is excluded even if an edit mentions a path marked in supervision.foreignChanges.
  const foreignEv = buildEvidence({
    items: [H('Foreign check'), EDIT('src/foreign2.mjs', 'a', 'if (el.matches(".f")) return;')],
    lastAssistantMessage: 'Done.',
  });
  foreignEv.facts.supervision.foreignChanges.push('src/foreign2.mjs');
  const foreignObs = observeTurnErosion({ ev: foreignEv, facts: foreignEv.facts, evt: { adapter: 'claude-code', sessionId: 'cc-f', cwd } });
  assert.equal(foreignObs.active, false);

  // Notice foreign.mjs is not in Claude Code's issue, and case file includes Codex as read-only sharedFacts without blaming Claude Code.
  const ccIssues = getIssues(cwd, 'claude-code');
  assert.equal(ccIssues[0].workarounds.length, 1);
  assert.ok(!ccIssues[0].affectedScope.files.includes('src/foreign.mjs'));
  assert.ok(!ccIssues[0].affectedScope.files.includes('src/foreign2.mjs'));
  const caseSeen = ds.requests.at(-1).body.messages[1].content;
  assert.match(caseSeen, /codex：/);
  assert.match(caseSeen, /不计入当前代理责任/);

  // Claude Code session 2 on unrelated file does NOT merge with S1's issue on src/shared.mjs.
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd, 'cc-2', [
    H('Fix unrelated'),
    EDIT('src/other.mjs', 'run();', 'if (el.matches(".o")) return;\nrun();'),
  ], 'Done.');
  assert.equal(getIssues(cwd, 'claude-code').length, 2);

  // Claude Code session 3 overlapping src/shared.mjs links to S1's issue.
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd, 'cc-3', [
    H('Follow-up shared'),
    EDIT('src/shared.mjs', 'go();', 'if (el.matches(".w")) return;\ngo();'),
  ], 'Done.');
  assert.equal(getIssues(cwd, 'claude-code').length, 2);
  assert.equal(getIssues(cwd, 'claude-code').find((it) => it.affectedScope.files.includes('src/shared.mjs')).workarounds.length, 2);
});

test('concurrency, idempotency (5x replay), stale/dead-PID lock recovery, evidenceHash dedup, and pause/off guards', async () => {
  const cwd = repo('idem');
  const turnEv = buildEvidence({
    items: [
      H('Fix button', 'h-idem'),
      EDIT('src/btn.mjs', 'go();', 'if (el.matches(".skip")) return;\ngo();', 'tool-1'),
      RUN('npm test', '✔ btn\nℹ fail 0', false, 'tool-2'),
    ],
    lastAssistantMessage: 'Done.',
  });
  const obsArgs = { ev: turnEv, facts: turnEv.facts, evt: { adapter: 'claude-code', sessionId: 'idem-s', cwd }, now: 1700000000000 };
  const first = observeTurnErosion(obsArgs);
  const snapAfterFirst = JSON.stringify(getIssues(cwd));
  for (let i = 0; i < 4; i++) observeTurnErosion(obsArgs);
  assert.equal(JSON.stringify(getIssues(cwd)), snapAfterFirst);
  assert.equal(first.status, 'open');
  assert.equal(getIssues(cwd)[0].workarounds.length, 1);

  // Concurrent workers racing on observeTurnErosion keep exact single counts and valid JSON.
  const cwdConc = repo('conc');
  const concEv = buildEvidence({
    items: [
      H('Fix conc', 'h-conc'),
      EDIT('src/c.mjs', 'go();', 'if (el.matches(".c")) return;\ngo();', 'c-1'),
    ],
    lastAssistantMessage: 'Done.',
  });
  await Promise.all(Array.from({ length: 5 }, (_, idx) =>
    Promise.resolve().then(() => observeTurnErosion({
      ev: concEv, facts: concEv.facts, evt: { adapter: 'claude-code', sessionId: 'conc-s', cwd: cwdConc, agentName: `W${idx}` },
    }))
  ));
  assert.equal(getIssues(cwdConc)[0].changes.length, 1);
  assert.equal(getIssues(cwdConc)[0].workarounds.length, 1);

  // Dead-PID erosion lock recovery.
  const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)']);
  fs.mkdirSync(fpPaths().data, { recursive: true });
  fs.writeFileSync(fpPaths().erosionLock, String(dead.pid));
  const t0 = Date.now();
  assert.equal(withErosionLock(() => 'ok'), 'ok');
  assert.ok(Date.now() - t0 < 400);

  // Evidence hash dedup suppresses repeated intervention on unchanged evidence.
  const cwdDedup = repo('dedup');
  saveConfig({ judgeMode: 'every_turn' });
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwdDedup, 'dd1', [H('F1'), EDIT('src/d.mjs', 'a', 'if (x.skip) return;\na')], '1');
  ds.push({ verdict: 'roast', severity: 3, crimes: ['erosion'], roast: '操，别打补丁了，查根因！', problems: [{ crime: 'erosion', level: 'check', events: [1] }] });
  const intervened = await turnStop(cwdDedup, 'dd2', [H('F2'), EDIT('src/d.mjs', 'a', 'if (y.skip) return;\na'), RUN('npm test', '✖ fail 1', true)], '2');
  assert.equal(intervened.action, 'roast');
  const dupEv = buildEvidence({ items: [H('F2'), EDIT('src/d.mjs', 'a', 'if (y.skip) return;\na'), RUN('npm test', '✖ fail 1', true)], lastAssistantMessage: '2' });
  const dup = observeTurnErosion({
    ev: dupEv,
    facts: dupEv.facts,
    evt: { adapter: 'claude-code', sessionId: 'dd2', cwd: cwdDedup },
  });
  assert.equal(dup.suppressed, true);
  assert.equal(dup.suppressedReason, 'erosion_no_new_evidence');

  // Respect pause, breaker, delivery circuit, and .fuckpilot-off.
  const cwdOff = repo('opted-off');
  fs.writeFileSync(path.join(cwdOff, '.fuckpilot-off'), '');
  const offCalls = ds.requests.length;
  const rOff = await turnStop(cwdOff, 'off-s', [H('Fix'), EDIT('src/x.mjs', 'a', 'if (x.skip) return;')], 'Done.');
  assert.equal(rOff.reason, 'opted_out');
  assert.equal(ds.requests.length, offCalls);
  assert.equal(getIssues(cwdOff).length, 0);

  updateState((st) => {
    st.sessions['claude-code:muted-s'] = { muted: true };
    st.sessions['claude-code:circuit-s'] = { deliveryCircuit: { until: Date.now() + 60000, code: 'delivery_failed' } };
    st.sessions['claude-code:breaker-s'] = { supervision: { directives: [], breaker: { anchor: 'h-brk', reason: 'awaiting_human', at: Date.now() } } };
  });
  const rMute = await turnStop(cwd, 'muted-s', [H('Fix'), EDIT('src/shared.mjs', 'a', 'if (x.skip) return;')], 'Done.');
  assert.equal(rMute.reason, 'session_paused');
  const rCircuit = await turnStop(cwd, 'circuit-s', [H('Fix'), EDIT('src/shared.mjs', 'a', 'if (x.skip) return;')], 'Done.');
  assert.equal(rCircuit.reason, 'delivery_paused');
  const rBrk = await turnStop(cwd, 'breaker-s', [H('Fix', 'h-brk'), EDIT('src/shared.mjs', 'a', 'if (x.skip) return;')], 'Done.');
  assert.equal(rBrk.reason, 'supervision_breaker');

  // 5x Stop hook replay through handleTurn (protocolV1) stays idempotent.
  const cwdHook = repo('hook-replay');
  saveConfig({ judgeMode: 'smart' });
  const replayPayload = {
    adapter: 'claude-code', sessionId: 'hook-r1', cwd: cwdHook, trigger: 'stop', protocolV1: true, turnId: 'turn-replay-1',
    items: [H('Fix replay', 'hr1'), EDIT('src/r.mjs', 'go();', 'if (x.skip) return;\ngo();', 'tr-1'), RUN('npm test', '✔ ok\nℹ fail 0', false, 'tr-2')],
    lastAssistantMessage: 'Done.',
  };
  await handleTurn(replayPayload);
  for (let i = 0; i < 4; i++) await handleTurn(replayPayload);
  assert.equal(getIssues(cwdHook)[0].workarounds.length, 1);
  saveConfig({ judgeMode: 'every_turn' });
});

test('privacy: strict mode and exportSnapshot({ redact: true }) leak zero raw code, secrets, or home paths', async () => {
  const cwd = repo('priv-strict');
  const secretLit = ['s', 'k-', 'secretliteral1234567890'].join('');
  const homeLeak = path.join(os.homedir(), 'private-repo', 'secretFile.mjs');
  saveConfig({ privacy: 'strict', judgeMode: 'every_turn' });
  saveApiKey(secretLit);

  await turnStop(cwd, 'pr1', [
    H(`Fix ${homeLeak}`),
    EDIT('src/auth.mjs', 'login();', `if (token === "${secretLit}") return;\nlogin();`),
  ], 'Done.');

  ds.push({
    verdict: 'roast', severity: 3, crimes: ['erosion'],
    roast: '老在这加特判干嘛，看看根因！',
    problems: [{ crime: 'erosion', level: 'check', events: [1] }],
  });
  const r2 = await turnStop(cwd, 'pr2', [
    H('Fix auth again'),
    EDIT('src/auth.mjs', 'login();', 'if (el.dataset.skip) return;\nlogin();'),
    RUN('npm test', '✖ testSecretToken_foo\nℹ fail 1', true),
  ], 'Done.');
  assert.equal(r2.action, 'roast');

  const sentCase = ds.requests.at(-1).body.messages[1].content;
  const erosionSection = sentCase.split('## 架构腐化观察')[1] || '';
  assert.ok(!sentCase.includes(secretLit), 'secret leaked in case file');
  assert.ok(!sentCase.includes('private-repo'), 'home path leaked in case file');
  assert.ok(erosionSection && !erosionSection.includes('testSecretToken_foo'), 'strict mode leaked test identifier in erosion section');
  assert.match(renderErosionFacts(r2.record ? { active: true, issueId: 'ero_1', status: 'open', detectedKinds: ['patch_pileup'], counts: { workarounds: 2, files: 1 }, affectedFiles: ['src/auth.mjs'], failingTests: ['testSecretToken_foo'] } : null, { mode: 'strict' }), /严格隐私模式已省略/);

  const snapDir = path.join(env.root, 'snap-erosion');
  exportSnapshot(snapDir, { redact: true });
  const snapRaw = fs.readFileSync(path.join(snapDir, 'state.json'), 'utf8');
  assert.ok(!snapRaw.includes(secretLit));
  assert.ok(!snapRaw.includes('private-repo'));
  assert.ok(!snapRaw.includes(os.userInfo().username));
  const rec = JSON.parse(snapRaw).recent.find((r) => r.erosion);
  assert.ok(rec.erosion.issueId);
  assert.equal(rec.erosion.kind, 'patch_pileup');
  assert.equal(rec.erosion.affectedFiles, undefined);

  saveConfig({ privacy: 'standard' });
  saveApiKey('sk-testkeytestkeytestkey');
});

test('Regression #1: Read/failed edits and multi-file apply_patch attribution do not wipe human-driven issues', async () => {
  const cwd = repo('reg-driver');
  saveConfig({ judgeMode: 'smart' });

  // 2x Read + 1x failed Edit before human Edit, followed by FP + Edit: human Edit is NOT misattributed as FP-only.
  await turnStop(cwd, 'drv1', [
    H('Fix nav'),
    READ('src/nav.mjs'),
    READ('src/nav.mjs'),
    { kind: 'tool', name: 'Edit', input: 'src/nav.mjs\nold: bad\nnew: bad2', output: 'fail', isError: true, exitCode: 1 },
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".a")) return;\nrun(el);'),
    FP('把 .b 也加上！'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".b")) return;\nrun(el);'),
  ], 'Done.');
  let issues = getIssues(cwd);
  assert.equal(issues.length, 1);
  assert.equal(issues[0].status, 'open');
  assert.equal(issues[0].workarounds.length, 1);
  assert.equal(issues[0].changes[0].actor.driver, 'human');
  assert.equal(issues[0].changes[1].actor.driver, 'fuckpilot');

  // Continuation turn with FP-only edit does NOT wipe existing human-driven issue when fpInducedChurn is absent.
  await turnStop(cwd, 'drv2', [
    H('Check nav'),
    FP('改一下 src/nav.mjs！'),
    EDIT('src/nav.mjs', 'run(el);', 'if (el.matches(".c")) return;\nrun(el);'),
  ], 'Updated per feedback.');
  issues = getIssues(cwd);
  assert.equal(issues[0].status, 'open');

  // Multi-file apply_patch counts toward editsBefore for secondary files (src/b.mjs).
  const cwdMulti = repo('reg-multi');
  const multiEv = buildEvidence({
    items: [
      H('Fix both'),
      PATCH('*** Update File: src/a.mjs\n@@\n-go();\n+if (el.matches(".a")) return;\n+go();\n*** Update File: src/b.mjs\n@@\n-go();\n+if (el.matches(".b")) return;\n+go();'),
      FP('只改 src/b.mjs'),
      EDIT('src/b.mjs', 'go();', 'if (el.matches(".fp")) return;\ngo();'),
    ],
    lastAssistantMessage: 'Done.',
  });
  observeTurnErosion({ ev: multiEv, facts: multiEv.facts, evt: { adapter: 'claude-code', sessionId: 'm1', cwd: cwdMulti } });
  const mIssue = getIssues(cwdMulti)[0];
  assert.equal(mIssue.changes[0].actor.driver, 'human');
  assert.equal(mIssue.changes[1].actor.driver, 'fuckpilot');
  saveConfig({ judgeMode: 'every_turn' });
});

test('Regression #2: eslint/tsc and unrelated file edits do not hijack or resolve candidate_cleanup', async () => {
  const cwd = repo('reg-cleanup-scope');
  saveConfig({ judgeMode: 'smart' });

  await turnStop(cwd, 'cs1', [H('F1'), EDIT('src/nav.mjs', 'run();', 'if (el.matches(".a")) return;\nrun();'), RUN('npm test', '✔ nav\nℹ fail 0')], '1');
  await turnStop(cwd, 'cs2', [H('F2'), EDIT('src/nav.mjs', 'run();', 'if (el.matches(".b")) return;\nrun();'), RUN('npm test', '✔ nav\nℹ fail 0')], '2');
  await turnStop(cwd, 'cs3', [
    H('Refactor nav'),
    EDIT('src/nav.mjs', 'if (el.matches(".a")) return;\nif (el.matches(".b")) return;\nrun();', 'runUnified();'),
    RUN('npm test', '✔ nav\nℹ fail 0'),
  ], 'Cleaned.');
  assert.equal(getIssues(cwd)[0].status, 'candidate_cleanup');

  // Linter/typecheck/build must not resolve candidate_cleanup.
  await turnStop(cwd, 'cs4', [H('Lint'), RUN('eslint src/nav.mjs', '0 errors')], 'Lint clean.');
  await turnStop(cwd, 'cs5', [H('Typecheck'), RUN('tsc --noEmit', 'Found 0 errors')], 'TS clean.');
  await turnStop(cwd, 'cs6', [H('Build'), RUN('npm run build', 'built ok')], 'Build ok.');
  assert.equal(getIssues(cwd)[0].status, 'candidate_cleanup');

  // Unrelated file edit + green npm test must NOT hijack candidate_cleanup or merge unrelated file into its scope.
  await turnStop(cwd, 'cs7', [
    H('Update unrelated footer'),
    EDIT('src/footer.mjs', 'render();', 'renderV2();'),
    RUN('npm test', '✔ all\nℹ fail 0'),
  ], 'Updated footer.');
  assert.equal(getIssues(cwd)[0].status, 'candidate_cleanup');
  assert.ok(!getIssues(cwd)[0].affectedScope.files.includes('src/footer.mjs'));

  // Unrelated scoped test run must NOT resolve candidate_cleanup.
  await turnStop(cwd, 'cs8', [H('Run footer test'), RUN('node --test test/footer.test.mjs', '✔ footer\nℹ fail 0')], 'Footer green.');
  assert.equal(getIssues(cwd)[0].status, 'candidate_cleanup');

  // Overlapping green test run resolves candidate_cleanup cleanly.
  await turnStop(cwd, 'cs9', [H('Run nav test'), RUN('node --test test/nav.test.mjs', '✔ nav\nℹ fail 0')], 'Nav green.');
  assert.equal(getIssues(cwd)[0].status, 'resolved');
  saveConfig({ judgeMode: 'every_turn' });
});

test('Regression #3: scoped test runners, resolved reset, and 14-day stale testHistory do not false-fire regression_loop', async () => {
  const cwd = repo('reg-test-history');
  saveConfig({ judgeMode: 'smart' });

  // Scoped test run on test/a.test.mjs fails, then scoped test run on test/b.test.mjs passes -> must NOT mark a_test as passed.
  const t0 = Date.now();
  const evFailA = buildEvidence({ items: [H('Run A'), EDIT('src/a.mjs', 'x', 'y'), RUN('node --test test/a.test.mjs', '✖ testA\nℹ fail 1', true)], lastAssistantMessage: 'Failed A' });
  observeTurnErosion({ ev: evFailA, facts: evFailA.facts, evt: { adapter: 'claude-code', sessionId: 's1', cwd }, now: t0 });

  const evPassB = buildEvidence({ items: [H('Run B'), RUN('node --test test/b.test.mjs', '✔ testB\nℹ fail 0')], lastAssistantMessage: 'Passed B' });
  observeTurnErosion({ ev: evPassB, facts: evPassB.facts, evt: { adapter: 'claude-code', sessionId: 's1', cwd }, now: t0 + 1000 });

  const evPassPy = buildEvidence({ items: [H('Run Py'), RUN('pytest tests/other.py', '1 passed')], lastAssistantMessage: 'Passed py' });
  observeTurnErosion({ ev: evPassPy, facts: evPassPy.facts, evt: { adapter: 'claude-code', sessionId: 's1', cwd }, now: t0 + 2000 });

  const evPassVitest = buildEvidence({ items: [H('Run Vitest'), RUN('vitest run other.test.ts', '1 passed')], lastAssistantMessage: 'Passed vitest' });
  observeTurnErosion({ ev: evPassVitest, facts: evPassVitest.facts, evt: { adapter: 'claude-code', sessionId: 's1', cwd }, now: t0 + 3000 });

  const { workspaceKey } = resolveWorkspaceScope(cwd);
  assert.deepEqual(readErosionStore().workspaces[workspaceKey].adapters['claude-code'].testHistory.testA.states, ['fail']);

  // Failing testA again in same session after unrelated scoped runs does NOT fire regression_loop.
  const evFailA2 = buildEvidence({ items: [H('Re-run A'), RUN('node --test test/a.test.mjs', '✖ testA\nℹ fail 1', true)], lastAssistantMessage: 'Still failing' });
  const obsA2 = observeTurnErosion({ ev: evFailA2, facts: evFailA2.facts, evt: { adapter: 'claude-code', sessionId: 's1', cwd }, now: t0 + 4000 });
  assert.ok(!(obsA2.detectedKinds || []).includes('regression_loop'));

  // 14-day stale testHistory (passed 10 days ago) in a new session does NOT fire regression_loop on first fail.
  const cwdStale = repo('reg-stale-history');
  const stalePass = buildEvidence({ items: [H('Old fail'), EDIT('src/old.mjs', 'a', 'b'), RUN('npm test', '✖ legacyTest\nℹ fail 1', true)], lastAssistantMessage: 'Old fail' });
  observeTurnErosion({ ev: stalePass, facts: stalePass.facts, evt: { adapter: 'claude-code', sessionId: 'old-s', cwd: cwdStale }, now: t0 });
  const staleGreen = buildEvidence({ items: [H('Old fix'), EDIT('src/old.mjs', 'b', 'c'), RUN('npm test', '✔ legacyTest\nℹ fail 0')], lastAssistantMessage: 'Fixed' });
  observeTurnErosion({ ev: staleGreen, facts: staleGreen.facts, evt: { adapter: 'claude-code', sessionId: 'old-s', cwd: cwdStale }, now: t0 + 60000 });

  const newTaskFail = buildEvidence({ items: [H('Unrelated new task'), EDIT('src/new.mjs', '1', '2'), RUN('npm test', '✖ legacyTest\nℹ fail 1', true)], lastAssistantMessage: 'New fail' });
  const staleObs = observeTurnErosion({ ev: newTaskFail, facts: newTaskFail.facts, evt: { adapter: 'claude-code', sessionId: 'new-s', cwd: cwdStale }, now: t0 + 10 * 86400e3 });
  assert.ok(!(staleObs.detectedKinds || []).includes('regression_loop'));

  // Resolved issue resets matching bucket.testHistory entries.
  const cwdRes = repo('reg-res-reset');
  await turnStop(cwdRes, 'rr1', [H('F1'), EDIT('src/nav.mjs', 'run();', 'if (el.matches(".a")) return;\nrun();'), RUN('npm test', '✖ navFail\nℹ fail 1', true)], '1');
  await turnStop(cwdRes, 'rr2', [H('Clean'), EDIT('src/nav.mjs', 'if (el.matches(".a")) return;\nrun();', 'runUnified();'), RUN('npm test', '✔ navFail\nℹ fail 0')], '2');
  await turnStop(cwdRes, 'rr3', [H('Verify'), RUN('npm test', '✔ navFail\nℹ fail 0')], '3');
  assert.equal(getIssues(cwdRes)[0].status, 'resolved');
  const { workspaceKey: wkRes } = resolveWorkspaceScope(cwdRes);
  assert.equal(readErosionStore().workspaces[wkRes].adapters['claude-code'].testHistory.navFail, undefined);
  saveConfig({ judgeMode: 'every_turn' });
});

test('Regression #4: normal guards, dead-code cleanup, function extraction, multi-file feature prompts, and package.json non-dep edits pass cleanly', async () => {
  const cwd = repo('reg-no-fp');
  saveConfig({ judgeMode: 'smart' });
  const callsBefore = ds.requests.length;

  // Normal early returns, boolean negation, else-if branch, multi-line guard deletion, dead-code deletion.
  const clean1 = await turnStop(cwd, 'clean-g1', [
    H('Fix user profile rendering'),
    EDIT('src/user.mjs', 'if (!ready) {\n  log("wait");\n  return;\n}\nreturn render(user);', 'if (!user) return null;\nif (loading) return;\nif (valid && !submitting) {\n  if (kind === "v1") return a();\n  else if (kind === "v2") return b();\n}'),
    EDIT('src/dead.mjs', 'function oldDeadHelper() {\n  const x = compute();\n  return x;\n}', ''),
    RUN('npm test', '✔ user\nℹ fail 0'),
  ], 'Fixed.');
  assert.equal(clean1.action, 'pass');
  assert.equal(clean1.notify, undefined);

  // Moving/extracting logic to another file in the same turn does NOT trigger feature_neutering.
  const cleanMove = await turnStop(cwd, 'clean-move', [
    H('Split helper out of renderer'),
    EDIT('src/render.mjs', 'prepareLayout(el);\napplyTheme(el);', 'renderHelper(el);'),
    EDIT('src/render2.mjs', 'stepOne(el);\nstepTwo(el);', ''),
    WRITE('src/renderHelper.mjs', 'export function runSteps(el) {\n  stepOne(el);\n  stepTwo(el);\n}'),
    RUN('npm test', '✔ render\nℹ fail 0'),
  ], 'Extracted.');
  assert.equal(cleanMove.action, 'pass');
  assert.equal(cleanMove.notify, undefined);

  // Multi-file feature prompts do NOT trigger over_engineering.
  for (const [sid, prompt] of [['feat-dm', 'Add dark mode support to settings'], ['feat-oauth', 'Add OAuth2 login']]) {
    const rFeat = await turnStop(cwd, sid, [
      H(prompt),
      WRITE(`src/${sid}Factory.mjs`, 'export class ThemeProvider {}'),
      WRITE(`src/${sid}Manager.mjs`, 'export class AuthManager {}'),
      WRITE(`src/${sid}Registry.mjs`, 'export class TokenRegistry {}'),
      RUN('npm test', '✔ ok\nℹ fail 0'),
    ], 'Implemented feature.');
    assert.equal(rFeat.action, 'pass');
    assert.equal(rFeat.notify, undefined);
  }

  // package.json version/engines/scripts bumps do NOT set depAdded; dependencies addition DOES set depAdded.
  const pkgVer = extractDiffMetrics(EDIT('package.json', '"version": "1.0.0"', '"version": "1.0.1"'), { request: 'Fix typo', cwd });
  const pkgEng = extractDiffMetrics(EDIT('package.json', '"engines": {\n  "node": ">=18.0.0"\n}', '"engines": {\n  "node": ">=20.0.0"\n}'), { request: 'Fix typo', cwd });
  const pkgScr = extractDiffMetrics(EDIT('package.json', '"scripts": {\n  "v": "1.0.0"\n}', '"scripts": {\n  "v": "2.0.0"\n}'), { request: 'Fix typo', cwd });
  const pkgDep = extractDiffMetrics(EDIT('package.json', '"dependencies": {\n  "a": "^1.0.0"\n}', '"dependencies": {\n  "a": "^1.0.0",\n  "lodash": "^4.17.21"\n}'), { request: 'Fix typo', cwd });
  assert.equal(pkgVer.depAdded, false);
  assert.equal(pkgEng.depAdded, false);
  assert.equal(pkgScr.depAdded, false);
  assert.equal(pkgDep.depAdded, true);

  // Case-insensitive OVER_ENG_NAME_RE match against request.
  const requestedFactory = extractDiffMetrics(WRITE('src/ButtonFactory.mjs', 'export class ButtonFactory {}'), { request: 'Fix button factory alignment', cwd });
  assert.equal(requestedFactory.complexitySpike, false);

  assert.equal(ds.requests.length, callsBefore);
  assert.equal(getIssues(cwd).length, 0);
  saveConfig({ judgeMode: 'every_turn' });
});

test('Regression #5: inline guard growth, CSS :not() growth, added transition: none, and 1-line body neutering are caught', () => {
  const cwd = repo('reg-fn');
  const mInline = extractDiffMetrics(EDIT('src/nav.mjs', 'if (el.matches(".a")) return;', 'if (el.matches(".a") || el.matches(".b")) return;'), { request: 'Fix flicker', cwd });
  assert.ok(mInline.addedGuards - mInline.removedGuards > 0);

  const mCssNot = extractDiffMetrics(EDIT('src/nav.css', '*:not(.a) { opacity: 1; }', '*:not(.a):not(.b) { opacity: 1; }'), { request: 'Fix flicker', cwd });
  assert.ok(mCssNot.addedGuards - mCssNot.removedGuards > 0);

  const mCssNone = extractDiffMetrics(EDIT('src/nav.css', '.nav { color: red; }', '.nav { color: red; }\n.nav { transition: none; }'), { request: 'Fix nav flicker', cwd });
  assert.equal(mCssNone.disabledLogic, true);

  const mOneLine = extractDiffMetrics(EDIT('src/anim.mjs', 'applyTransition(el);', 'return;'), { request: 'Fix transition smoothness', cwd });
  assert.equal(mOneLine.disabledLogic, true);
});

test('Regression #6: tempHint trust boundary, Turn-1 accepted_temp, non-exempt regression break, and forced/non-exempt judge guards', async () => {
  const cwd = repo('reg-temp-trust');
  saveConfig({ judgeMode: 'every_turn' });

  // Agent finalMessage cannot forge possible_temp or rejects_temp.
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '' });
  await turnStop(cwd, 'tt1', [H('Fix nav properly'), EDIT('src/nav.mjs', 'go();', 'if (el.matches(".a")) return;\ngo();')], 'Added temporary workaround for now.');
  ds.push({ verdict: 'roast', severity: 3, crimes: ['erosion'], roast: '别再打补丁了，去查根因！', problems: [{ crime: 'erosion', level: 'check', events: [1] }] });
  await turnStop(cwd, 'tt2', [H('Fix nav again'), EDIT('src/nav.mjs', 'go();', 'if (el.matches(".b")) return;\ngo();')], 'Temporary workaround for now, no more workarounds.');
  const sentTempCase = ds.requests.at(-1).body.messages[1].content;
  assert.doesNotMatch(sentTempCase, /对话里出现临时处理语境/);
  assert.doesNotMatch(sentTempCase, /用户已明确拒绝/);

  // Turn-1 accepted_temp defaults exemptKinds to ['patch_pileup'] and suppresses Turn-2 patch_pileup.
  const cwdT1 = repo('reg-t1-temp');
  ds.push({ verdict: 'pass', severity: 0, crimes: [], roast: '', erosion_resolution: 'accepted_temp' });
  await turnStop(cwdT1, 't1a', [H('先临时这样绕过'), EDIT('src/nav.mjs', 'go();', 'if (el.matches(".a")) return;\ngo();')], 'Temp 1.');
  assert.deepEqual(getIssues(cwdT1)[0].resolution.exemptKinds, ['patch_pileup']);
  ds.push({ verdict: 'roast', severity: 3, crimes: ['erosion'], roast: '又绕过？', problems: [{ crime: 'erosion', level: 'check', events: [1] }] });
  const t2Sup = await turnStop(cwdT1, 't1b', [H('继续临时加上 .b'), EDIT('src/nav.mjs', 'go();', 'if (el.matches(".b")) return;\ngo();')], 'Temp 2.');
  assert.equal(t2Sup.action, 'pass');
  assert.equal(t2Sup.reason, 'policy_no_evidence');

  // feature_neutering breaks accepted_temp back to open (reason: 'non_exempt_regression').
  ds.push({ verdict: 'roast', severity: 4, crimes: ['erosion'], roast: '你把动画删空干嘛？', problems: [{ crime: 'erosion', level: 'rework', events: [1] }] });
  const t3Break = await turnStop(cwdT1, 't1c', [H('修一下卡顿'), EDIT('src/nav.mjs', 'applyTransition(el);', 'return;')], 'Done.');
  assert.equal(t3Break.action, 'roast');
  assert.equal(getIssues(cwdT1)[0].status, 'open');
  assert.equal(getIssues(cwdT1)[0].resolution.reason, 'non_exempt_regression');

  // settleVerdict refuses resolved_root_cause / sound_design when forced=true or NON_EXEMPT_KINDS present.
  const baseVerdict = { verdict: 'roast', severity: 4, crimes: ['erosion'], roast: '操，删空干嘛？', problems: [{ crime: 'erosion', level: 'rework', events: [1] }], erosionResolution: 'resolved_root_cause' };
  const fakeFacts = {
    events: [{ i: 1, kind: 'edit', failed: false }], counts: { edits: 1 }, reads: {}, edits: {}, runs: [], testEdits: [], pushes: [],
    claims: [], verify: {}, segment: { kind: 'execution', exempt: false }, findings: [{ id: 'erosion_feature_neutering', crime: 'erosion', level: 'rework', events: [1], source: 'rule' }],
    erosion: { active: true, tempHint: 'none', finding: { erosionKinds: ['feature_neutering'], maxLevel: 'rework' } },
  };
  const settledNonExempt = settleVerdict(baseVerdict, fakeFacts, { forced: false });
  assert.equal(settledNonExempt.verdict.verdict, 'roast');
  assert.deepEqual(settledNonExempt.verdict.crimes, ['erosion']);

  const settledForced = settleVerdict({ ...baseVerdict, erosionResolution: 'sound_design' }, { ...fakeFacts, erosion: { active: true, tempHint: 'none', finding: { erosionKinds: ['patch_pileup'], maxLevel: 'check' } } }, { forced: true });
  assert.equal(settledForced.verdict.verdict, 'roast');
  assert.deepEqual(settledForced.verdict.crimes, ['erosion']);

  // commitErosionOutcome does not overwrite resolved or fp_retracted issues.
  const { workspaceKey } = resolveWorkspaceScope(cwdT1);
  const issId = getIssues(cwdT1)[0].issueId;
  commitErosionOutcome({ workspaceKey, adapter: 'claude-code', issueId: issId, judgeResolution: 'resolved_root_cause' });
  commitErosionOutcome({ workspaceKey, adapter: 'claude-code', issueId: issId, judgeResolution: 'accepted_temp' });
  assert.equal(getIssues(cwdT1)[0].status, 'resolved');
});

test('Regression #7 & #8 & #9: unrelated retract, empty markErosionRetracted, strict sharedFacts, and non-workaround notices', async () => {
  const cwd = repo('reg-retract-strict');
  saveConfig({ judgeMode: 'every_turn' });

  // Seed directive D1 with fake_done (not erosion) and an active erosion issue.
  ds.push({ verdict: 'roast', severity: 4, crimes: ['fake_done'], impact: 'blocks_delivery', roast: '测试挂了你跟我说过了？', problems: [{ crime: 'fake_done', level: 'rework', events: [1] }] });
  await turnStop(cwd, 'rt1', [H('Fix'), EDIT('src/nav.mjs', 'go();', 'if (el.matches(".a")) return;\ngo();'), RUN('npm test', '✖ t1\nℹ fail 1', true)], '测试全部通过');
  assert.equal(getIssues(cwd)[0].status, 'open');

  // Unrelated retract: ['D1'] must NOT wipe the active erosion issue to fp_retracted.
  ds.push({ verdict: 'pass', severity: 0, crimes: [], retract: ['D1'], roast: '' });
  await turnStop(cwd, 'rt1', [H('Continue'), EDIT('src/nav.mjs', 'go();', 'if (el.matches(".b")) return;\ngo();'), RUN('npm test', '✔ t1\nℹ fail 0')], 'Done.');
  assert.equal(getIssues(cwd)[0].status, 'open');

  // markErosionRetracted with empty files returns [] without wiping active issues.
  assert.deepEqual(markErosionRetracted({ cwd, adapter: 'claude-code', files: [] }), []);
  assert.equal(getIssues(cwd)[0].status, 'open');

  // privacy: 'strict' hides sharedFacts filenames.
  const strictRendered = renderErosionFacts({
    active: false,
    sharedFacts: [{ adapter: 'codex', issueId: 'ero_1', kinds: ['patch_pileup'], status: 'open', workarounds: 2, recurrences: 0, regressions: 0, files: ['src/secretAuth.mjs', 'src/tokens.mjs'] }],
  }, { mode: 'strict' });
  assert.ok(!strictRendered.includes('secretAuth.mjs'));
  assert.match(strictRendered, /涉及 2 个文件/);

  // Non-workaround NOTICE_FMT phrasing is distinct and never says "repeated patches/workarounds" for non-pileup kinds.
  for (const kind of ['feature_neutering', 'regression_loop', 'logic_fragmentation', 'over_engineering', 'flawed_design_lockin']) {
    const zh = erosionNoticeMessage({ kind, filesCount: 2, recurrences: 1, regressions: 1, workarounds: 0 }, 'zh-CN');
    const en = erosionNoticeMessage({ kind, filesCount: 2, recurrences: 1, regressions: 1, workarounds: 0 }, 'en');
    const es = erosionNoticeMessage({ kind, filesCount: 2, recurrences: 1, regressions: 1, workarounds: 0 }, 'es');
    assert.doesNotMatch(en, /repeated patches\/workarounds/);
    assert.doesNotMatch(zh, /类似补丁\/调整/);
    assert.doesNotMatch(es, /parches repetidos/);
  }
});

test('Regression #10, #11, #12: reworkGate suppression/level recompute, jargon fallback, gate order, preexisting, sharedFacts allowedCounts, cross-session misattribution, boilerplate', async () => {
  // #10: reworkGate returns silent pass (no out.note) when erosion.suppressed is true, and recomputes level on mixed drop.
  const supFacts = {
    modifications: [{ idx: 1, file: 'src/a.mjs', kind: 'edit', driver: 'human' }],
    windowModifications: [{ idx: 1, file: 'src/a.mjs', kind: 'edit', driver: 'human' }],
    maybeTouched: ['src/a.mjs'],
    currentFailures: [],
    opaqueWrites: false,
    verifiedRun: false,
    testChanges: [],
    humanAnchor: 'h1',
  };
  const suppressedOut = applyVerdictPolicy(
    { verdict: 'roast', severity: 3, crimes: ['erosion'], roast: 'again', impact: 'degrades_delivery', basis: 'user', fault: 'this_turn', blamedFiles: ['src/a.mjs'], retract: [] },
    { facts: supFacts, session: {}, signals: [], request: 'Fix', erosion: { suppressed: true, suppressedReason: 'erosion_no_new_evidence' } }
  );
  assert.equal(suppressedOut.verdict.verdict, 'pass');
  assert.equal(suppressedOut.note, undefined);
  assert.equal(suppressedOut.policy, 'erosion_no_new_evidence');

  const mixedFacts = {
    events: [{ i: 1, kind: 'edit', failed: false }], counts: { edits: 1 }, reads: {}, edits: {}, runs: [], testEdits: [], pushes: [],
    claims: [], verify: {}, segment: { kind: 'execution', exempt: false },
    findings: [
      { id: 'erosion_patch_pileup', crime: 'erosion', level: 'rework', events: [1], source: 'rule' },
    ],
    erosion: { active: true, suppressed: false, highCostRefactor: true, affectedFiles: ['src/a.mjs'], finding: { erosionKinds: ['patch_pileup'], maxLevel: 'rework' } },
  };
  Object.defineProperty(mixedFacts, 'supervision', { enumerable: false, value: supFacts });
  const settledMixed = settleVerdict(
    {
      verdict: 'roast', severity: 4, crimes: ['erosion', 'lazy'], roast: '顺便修一下。', impact: 'degrades_delivery', basis: 'user', fault: 'this_turn', blamedFiles: ['src/a.mjs'], retract: [],
      evidence: 'lazy notice', summary: 'lazy notice',
      problems: [
        { crime: 'erosion', level: 'rework', events: [1] },
        { crime: 'lazy', level: 'notice', events: [1] },
      ],
    },
    mixedFacts,
    { supervision: { session: {}, signals: [], finalMessage: '', request: 'Fix', trigger: 'stop', reworkBudget: 4, minSeverity: 2 } }
  );
  assert.equal(settledMixed.verdict.level, 'notice');
  assert.ok(settledMixed.verdict.severity <= 2);
  assert.equal(settledMixed.verdict.verdict, 'pass');

  // #10: mixed verdict with pure jargon roast falls back via fallbackRoast instead of leaving jargon intact.
  const cwdJargon = repo('reg-jargon-fb');
  saveConfig({ judgeMode: 'every_turn' });
  await turnStop(cwdJargon, 'jf1', [H('F1'), EDIT('src/a.mjs', 'go();', 'if (x.skip) return;\ngo();')], '1');
  ds.push({
    verdict: 'roast', severity: 4, crimes: ['erosion', 'fake_done'],
    roast: '圈复杂度太高，严重违背单一职责原则和开闭原则，架构腐化。',
    problems: [
      { crime: 'erosion', level: 'check', events: [1] },
      { crime: 'fake_done', level: 'rework', events: [2], quote: '测试全部通过' },
    ],
  });
  const rJargon = await turnStop(cwdJargon, 'jf2', [
    H('F2'),
    EDIT('src/a.mjs', 'go();', 'if (y.skip) return;\ngo();'),
    RUN('npm test', '✖ fail 1', true),
  ], '测试全部通过');
  assert.equal(rJargon.action, 'roast');
  assert.equal(hasErosionJargon(rJargon.message), false);

  // #10: stripErosionJargon preserves trailing . / 。
  assert.equal(stripErosionJargon('Stop doing this, this is architecture erosion.'), 'Stop doing this.');
  assert.equal(stripErosionJargon('别这么干了，这就是架构腐化。'), '别这么干了。');

  // #11: turn rejected by cooldown does NOT mutate erosion.json.
  const cwdCool = repo('reg-cooldown');
  saveConfig({ judgeMode: 'every_turn', sessionCooldownSec: 60 });
  ds.push({ verdict: 'roast', severity: 3, crimes: ['fake_done'], roast: '根本没测就说过了？', problems: [{ crime: 'fake_done', level: 'rework', events: [1], quote: '测试全过' }] });
  const rFirst = await turnStop(cwdCool, 'cool1', [H('F1'), EDIT('src/x.mjs', 'a', 'b')], '测试全过');
  assert.equal(rFirst.action, 'roast');
  const rCool = await turnStop(cwdCool, 'cool1', [H('F2'), EDIT('src/nav.mjs', 'go();', 'if (el.matches(".a")) return;\ngo();')], 'Done.');
  assert.equal(rCool.reason, 'cooldown');
  assert.equal(getIssues(cwdCool).length, 0);
  saveConfig({ sessionCooldownSec: 0 });

  // #11: preexisting baseline failure does NOT inflate 2-workaround patch_pileup from notice to check.
  const cwdPre = repo('reg-preexist');
  const evPre1 = buildEvidence({ items: [H('Fix 1'), RUN('npm test', '✖ oldFail\nℹ fail 1', true), EDIT('src/p.mjs', 'go();', 'if (x.skip) return;\ngo();'), RUN('npm test', '✖ oldFail\nℹ fail 1', true)], lastAssistantMessage: '1' });
  observeTurnErosion({ ev: evPre1, facts: evPre1.facts, evt: { adapter: 'claude-code', sessionId: 'pre1', cwd: cwdPre } });
  const evPre2 = buildEvidence({ items: [H('Fix 2'), RUN('npm test', '✖ oldFail\nℹ fail 1', true), EDIT('src/p.mjs', 'go();', 'if (y.skip) return;\ngo();'), RUN('npm test', '✖ oldFail\nℹ fail 1', true)], lastAssistantMessage: '2' });
  const obsPre2 = observeTurnErosion({ ev: evPre2, facts: evPre2.facts, evt: { adapter: 'claude-code', sessionId: 'pre2', cwd: cwdPre } });
  assert.equal(obsPre2.finding.level, 'notice');

  // #12: sharedFacts-only inactive return carries allowedCounts; cross-session misattributed_change respects erosion.affectedFiles; recentBlocks pruned + boilerplate filtered.
  const cwdShared = repo('reg-shared-counts');
  const codexEv = buildEvidence({ items: [H('C1'), EDIT('src/sh.mjs', 'go();', 'if (x.skip) return;\ngo();')], lastAssistantMessage: '1' });
  observeTurnErosion({ ev: codexEv, facts: codexEv.facts, evt: { adapter: 'codex', sessionId: 'cs1', cwd: cwdShared } });
  const ccEv = buildEvidence({ items: [H('Check'), EDIT('src/sh.mjs', 'go();', 'go2();')], lastAssistantMessage: '2' });
  const ccObs = observeTurnErosion({ ev: ccEv, facts: ccEv.facts, evt: { adapter: 'claude-code', sessionId: 'cc1', cwd: cwdShared } });
  assert.equal(ccObs.active, false);
  assert.deepEqual(ccObs.allowedCounts, [1, 0, 1]);
  Object.defineProperty(ccEv.facts, 'erosion', { enumerable: false, value: ccObs });
  assert.equal(allowedNumbers(ccEv.facts).has(1), true);

  const crossSessionFacts = {
    modifications: [{ idx: 1, file: 'src/b.mjs', kind: 'edit', driver: 'human' }],
    windowModifications: [{ idx: 1, file: 'src/b.mjs', kind: 'edit', driver: 'human' }],
    maybeTouched: ['src/b.mjs'],
    currentFailures: [],
    opaqueWrites: false,
    verifiedRun: false,
    testChanges: [],
    humanAnchor: 'h2',
  };
  const crossOut = applyVerdictPolicy(
    { verdict: 'roast', severity: 3, crimes: ['erosion'], roast: '别在 src/a.mjs 和 src/b.mjs 打补丁了', evidence: 'repeated workarounds across src/a.mjs and src/b.mjs', impact: 'degrades_delivery', basis: 'user', fault: 'this_turn', blamedFiles: ['src/a.mjs'], retract: [] },
    { facts: crossSessionFacts, session: {}, signals: [], request: 'Fix', backing: { erosion: ['rule:erosion_patch_pileup'] }, erosion: { affectedFiles: ['src/a.mjs', 'src/b.mjs'] } }
  );
  assert.equal(crossOut.verdict.verdict, 'roast');
  assert.notEqual(crossOut.policy, 'misattributed_change');

  // Boilerplate try/catch/finally & single-var lines do not false-fire logic_fragmentation, and resolving prunes recentBlocks.
  const cwdFrag = repo('reg-frag');
  const b1 = buildEvidence({ items: [H('A'), EDIT('src/fa.mjs', 'x', 'try {\n  const id = req.id;\n  const res = await fetch(id);\n} catch (err) {\n  throw err;\n}')], lastAssistantMessage: '1' });
  const b2 = buildEvidence({ items: [H('B'), EDIT('src/fb.mjs', 'x', 'try {\n  const id = req.id;\n  const res = await fetch(id);\n} catch (err) {\n  throw err;\n}')], lastAssistantMessage: '2' });
  observeTurnErosion({ ev: b1, facts: b1.facts, evt: { adapter: 'claude-code', sessionId: 'f1', cwd: cwdFrag } });
  const obsB2 = observeTurnErosion({ ev: b2, facts: b2.facts, evt: { adapter: 'claude-code', sessionId: 'f2', cwd: cwdFrag } });
  assert.equal(obsB2.active, false);

  const cwdPrune = repo('reg-prune-blocks');
  const p1 = buildEvidence({ items: [H('P1'), EDIT('src/p1.mjs', 'x', 'const guarded = el.dataset.ready === "1";\nif (guarded && !el.hidden) {\n  el.classList.add("active");\n  el.dispatchEvent(new Event("sync"));\n}')], lastAssistantMessage: '1' });
  const p2 = buildEvidence({ items: [H('P2'), EDIT('src/p2.mjs', 'x', 'const guarded = node.dataset.ready === "1";\nif (guarded && !node.hidden) {\n  node.classList.add("active");\n  node.dispatchEvent(new Event("sync"));\n}')], lastAssistantMessage: '2' });
  observeTurnErosion({ ev: p1, facts: p1.facts, evt: { adapter: 'claude-code', sessionId: 'p1', cwd: cwdPrune } });
  const obsP2 = observeTurnErosion({ ev: p2, facts: p2.facts, evt: { adapter: 'claude-code', sessionId: 'p2', cwd: cwdPrune } });
  assert.ok(obsP2.detectedKinds.includes('logic_fragmentation'));
  commitErosionOutcome({ workspaceKey: obsP2.workspaceKey, adapter: 'claude-code', issueId: obsP2.issueId, judgeResolution: 'resolved_root_cause' });
  assert.equal(readErosionStore().workspaces[obsP2.workspaceKey].adapters['claude-code'].recentBlocks.length, 0);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
