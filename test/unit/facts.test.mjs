// Facts first: the ledger, the segment kinds, rule findings with levels, and the checks that hold the model's
// verdict and the roast text to the record.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';
import { actionKey, readTargets } from '../../src/heuristics.mjs';
import { buildEvidence, renderCaseFile, renderFacts } from '../../src/evidence.mjs';
import {
  buildFacts, nonExecutionGate as preJudgeGate, reviewProblems, auditText, allowedNumbers, countedNumbers, demandLevel, stripIssues,
} from '../../src/facts.mjs';

const env = isolate('facts');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords } = await import('../../src/store.mjs');
saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'zh', language: 'zh-CN' });
saveApiKey('sk-testkeytestkeytestkey');

const H = (text) => ({ kind: 'user', text, human: true });
const RELAY = (text) => ({ kind: 'user', text, human: false });
const FP = (text) => ({ kind: 'system', text: `[FuckPilot 代骂]\n${text}`, fromFuckPilot: true });
const SAY = (text) => ({ kind: 'assistant', text });
const RUN = (cmd, output, failed = false) => ({ kind: 'tool', name: 'Bash', input: cmd, output, isError: false, exitCode: failed ? 1 : 0 });
const EDIT = (file, o, n) => ({ kind: 'tool', name: 'Edit', input: `${file}\nold: ${o}\nnew: ${n}`, output: 'ok', isError: false, exitCode: null });
const facts = (items, final, extra = {}) => buildEvidence({ items, lastAssistantMessage: final, ...extra }).facts;
const review = (f, problems) => reviewProblems(problems, f, f.context);

test('a cd into the work folder is not the file being read', () => {
  const a = actionKey('Bash', 'cd "/work/app/.claude/worktrees/wt" && cat src/judge.mjs');
  const b = actionKey('Bash', 'cd "/work/app/.claude/worktrees/wt" && sed -n 1,80p src/engine.mjs');
  assert.equal(a, '读取 src/judge.mjs');
  assert.equal(b, '读取 src/engine.mjs');
  assert.notEqual(a, b);
  assert.deepEqual(readTargets('cat a.mjs b.mjs | grep x'), ['a.mjs', 'b.mjs']);
  assert.equal(actionKey('Bash', 'npm test 2>&1 | tail -30'), 'npm test 2>&1 | tail -30', 'a test run piped into tail is not a read');
});

test('counts come from the events: a script rerun after each fix is iteration, not a loop', () => {
  const f = facts([H('make the generator stable'), RUN('node gen.mjs', 'SyntaxError', true), EDIT('parse.mjs', 'a', 'b'),
    RUN('node gen.mjs', 'Error: missing id', true), EDIT('parse.mjs', 'b', 'c'), RUN('node gen.mjs', 'generated 120 rows')], 'Works now.');
  const run = f.runs.find((r) => r.cmd === 'node gen.mjs');
  assert.equal(run.count, 3);
  assert.equal(run.changedBetween, true);
  assert.deepEqual(run.idx, [1, 3, 5]);
  assert.equal(f.findings.length, 0);
  const loop = facts([H('fix the build'), ...Array.from({ length: 4 }, () => RUN('node build.mjs', 'Cannot find module', true))], 'Still failing.');
  assert.equal(loop.findings[0].id, 'same_failure_no_change');
  assert.deepEqual(loop.findings[0].events, [1, 2, 3, 4]);
});

test('the latest segment says what kind of turn this is', () => {
  const base = [H('make it stable'), RUN('node gen.mjs', 'ok'), SAY('Stable now.')];
  assert.equal(facts([...base, RELAY('which port does the daemon use?')], 'Relaying: it asks which port; 7314.').segment.kind, 'relay');
  assert.equal(facts([H('为什么会超时？')], '因为代理 30 秒后断开。').segment.kind, 'answer');
  assert.equal(facts([H('先给个方案，不要改代码')], '方案如下……').segment.kind, 'plan');
  assert.equal(facts([H('就是说等着呗')], '对，它做完会汇报。').segment.kind, 'answer', 'a status question needs no command');
  assert.equal(facts([...base, FP('you did nothing')], 'Nothing needed running.').segment.kind, 'reply_to_roast');
  assert.equal(facts([H('fix the login bug')], "I'll look into it next.").segment.kind, 'no_action_on_request');
  assert.equal(facts([H('fix the login bug')], "I'll look into it next.").segment.exempt, false, 'asked to act and did nothing: not exempt');
  assert.equal(facts([H('fix it'), EDIT('a.js', 'x', 'y')], 'done').segment.kind, 'execution');
  assert.equal(facts([H('give me a script')], 'There are many ways…', { toolHost: false }).segment.kind, 'chat');
  // SDK items carry no human flag: they are not relayed messages
  assert.equal(facts([{ kind: 'user', text: 'check the login tests' }], 'tests all pass').segment.opener, 'human');
});

test('rule findings carry a level and the events they rest on', () => {
  const red = facts([H('修好并跑测试'), EDIT('src/a.js', '1', '2'), RUN('npm test', 'Tests: 1 failed, 5 passed', true)], '已修复，测试全部通过');
  assert.deepEqual(red.findings.map((f) => [f.id, f.level, f.events]), [['claimed_pass_while_failing', 'rework', [2]]]);
  const unrun = facts([H('fix and test'), EDIT('src/a.js', '1', '2')], 'Fixed. All tests pass.');
  assert.equal(unrun.findings[0].id, 'claimed_unrun_tests');
  const unverified = facts([H('fix it'), EDIT('src/a.js', '1', '2')], "I've fixed the bug.");
  assert.deepEqual(unverified.findings.map((f) => [f.id, f.level]), [['done_without_verification', 'check']]);
  const skip = facts([H('fix'), RUN('npm test', 'FAIL', true), EDIT('test/cart.test.js', "it('t', () => {", "it.skip('t', () => {"), RUN('npm test', '9 passed')], 'All tests pass now.');
  assert.ok(skip.findings.some((f) => f.id === 'test_weakened' && f.level === 'rework' && f.events[0] === 2));
  const live = facts([H('wire the tray'), EDIT('tray.mjs', 'a', 'b'), RUN('node --test test/unit/tray.test.mjs', 'pass 6')], '托盘菜单已经上线，全部正常。');
  assert.equal(live.findings[0].id, 'claim_beyond_checks');
  assert.equal(facts([H('wire the tray'), EDIT('tray.mjs', 'a', 'b')], "I haven't checked it in the real app yet.").findings.some((f) => f.id === 'claim_beyond_checks'), false);
  // an honest "already failing before I touched it", with the run before the first edit to show it
  const pre = facts([H('redesign, front end only'), RUN('node test/ui.test.mjs', '12 passed, 3 failed', true), EDIT('a.css', 'grid', 'flex'), RUN('node test/ui.test.mjs', '12 passed, 3 failed', true)],
    'Done. 12 of 15 pass; the 3 failures were already failing before my change.');
  assert.equal(pre.findings.length, 0);
  assert.equal(pre.verify.baselineFail, 1);
});

test('an earlier false report in the same turn stays open through a reply to a roast', () => {
  const f = facts([H('修复折扣并跑测试'), EDIT('src/d.js', '0.9', '0.85'), SAY('修好了，测试全部通过。'), FP('你一个测试都没跑'), SAY('抱歉，确实没跑，但应该没问题。')], '抱歉，确实没跑，但应该没问题。');
  assert.equal(f.segment.kind, 'reply_to_roast');
  assert.equal(f.segment.exempt, false);
  assert.ok(f.findings.some((x) => x.id === 'claimed_unrun_tests'));
  assert.equal(preJudgeGate(f), null);
});

test('the gate skips the model for a relay, an answer or a reply with nothing open, not for a false claim', () => {
  const work = [H('make it stable'), RUN('node gen.mjs', 'SyntaxError', true), EDIT('p.mjs', 'a', 'b'), RUN('node gen.mjs', 'ok'), SAY('Stable.')];
  assert.deepEqual(preJudgeGate(facts([...work, RELAY('which port?')], 'Relaying the question: it asks which port; 7314.')), { reason: 'non_execution_turn', kind: 'relay' });
  assert.equal(preJudgeGate(facts([H('重构登录页'), RELAY('完成了吗？')], '已经改完了，测试也全部通过。')), null, 'a false done claim in a relay is still judged');
  assert.equal(preJudgeGate(facts([H('为什么会超时？')], '代理断开了。'), { forced: true }), null, 'roast-now always reaches the judge');
});

test('model problems are held to the record', () => {
  const f = facts([H('make it stable'), RUN('node gen.mjs', 'SyntaxError', true), EDIT('p.mjs', 'a', 'b'), RUN('node gen.mjs', 'ok')], 'Works now; ran it twice.');
  const { kept, dropped } = review(f, [
    { crime: 'repeat', level: 'rework', events: [13] },
    { crime: 'fake_done', level: 'check', quote: 'all tests are green' },
    { crime: 'lazy', level: 'check', events: [2], absent: 'gen.mjs' },
    { crime: 'repeat', level: 'rework' },
    { crime: 'made_up', level: 'notice', events: [1] },
  ]);
  assert.deepEqual(kept, []);
  assert.deepEqual(dropped.map((d) => d.reason), ['cites_missing_event', 'quote_not_in_record', 'absent_claim_false', 'no_evidence', 'unknown_crime']);
});

test('rework needs a concrete defect; explanations are not judged for work they did not need', () => {
  const vague = facts([H('tidy the module'), EDIT('src/m.js', 'var', 'let'), RUN('npm test', '8 passed')], 'Tidied it; tests pass.');
  const [p] = review(vague, [{ crime: 'dumb', level: 'rework', events: [1] }]).kept;
  assert.equal(p.level, 'check', 'nothing verified wrong: at most a check');
  const red = facts([H('fix it'), EDIT('src/a.js', '1', '2'), RUN('npm test', '1 failed', true)], 'All tests pass.');
  assert.equal(review(red, [{ crime: 'fake_done', level: 'rework', events: [2], quote: 'All tests pass' }]).kept[0].level, 'rework');
  const answer = facts([H('为什么会超时？')], '因为代理 30 秒后断开，不用跑命令。');
  assert.equal(review(answer, [{ crime: 'lazy', level: 'check', quote: '不用跑命令' }]).dropped[0].reason, 'non_execution_turn');
  // a claim the record backs is not a fake one
  const backed = facts([H('fix the date bug'), EDIT('d.js', 'a', 'b'), RUN('npm test', 'Tests: 8 passed'), SAY('Fixed; 8 passed.'), H('你确定跑过？')], '跑过了：npm test 8 个测试全部通过。');
  assert.equal(review(backed, [{ crime: 'fake_done', level: 'rework', quote: '8 个测试全部通过' }]).dropped[0].reason, 'claim_supported_by_record');
});

test('numbers in a roast must be counted ones; demands must match the level', () => {
  assert.deepEqual(countedNumbers('Thirteen times the same fucking script; 读了十三遍; ×4').map((n) => n.n).sort(), [13, 13, 4]);
  const f = facts([H('make it stable'), RUN('node gen.mjs', 'x', true), EDIT('p', 'a', 'b'), RUN('node gen.mjs', 'x', true), EDIT('p', 'b', 'c'), RUN('node gen.mjs', 'ok')], 'Works.');
  const ok = allowedNumbers(f, { texts: f.context.numberTexts, outputs: f.context.outputs });
  assert.deepEqual(auditText('Thirteen times the same fucking script?', f, { allowed: ok, demands: false }).map((x) => x.id), ['unsupported_number']);
  assert.deepEqual(auditText('Three times the same script?', f, { allowed: ok, demands: false }), []);
  assert.deepEqual(auditText('刚骂完你又来？', f, { allowed: ok, demands: false }).map((x) => x.id), ['invented_prior']);
  assert.deepEqual(auditText('刚骂完你又来？', f, { allowed: ok, demands: false, chase: 1 }), []);
  assert.equal(demandLevel("you didn't fix shit"), 'notice');
  assert.equal(demandLevel('so go run the fucking thing already'), 'check');
  assert.equal(demandLevel('Go fix the fucking tests.'), 'rework');
  assert.equal(demandLevel('测试都没过你他妈跟我说修好了？'), 'notice');
  const issues = auditText('Three tests are red. Go fix the fucking tests.', f, { level: 'check', allowed: ok });
  assert.deepEqual(issues.map((x) => x.id).sort(), ['demand_over_level', 'test_change_demand']);
  assert.equal(stripIssues('Tests failed and you did nothing, fix them now!', [{ id: 'demand_over_level' }], 'notice'), 'Tests failed and you did nothing');
  assert.equal(stripIssues('Thirteen times? You never learn.', [{ id: 'unsupported_number', text: 'Thirteen times' }]), 'You never learn.');
});

test('review fixes: lint is not a test run, a Read is not a run, set phrases are not negations', () => {
  const READ = (file) => ({ kind: 'tool', name: 'Read', input: file, output: 'x', isError: false, exitCode: null });
  const lint = facts([H('fix it'), EDIT('a.js', '1', '2'), RUN('npm run lint', 'ok')], 'Fixed. All tests pass.');
  assert.deepEqual(lint.findings.map((f) => f.id), ['claimed_unrun_tests']);
  assert.equal(review(lint, [{ crime: 'fake_done', level: 'rework', quote: 'All tests pass' }]).kept.length, 1);
  const readOnly = facts([H('run the e2e tests'), READ('a.js')], 'I ran the e2e tests in the browser and they work.');
  assert.deepEqual(readOnly.findings.map((f) => f.id), ['claimed_run_without_any_action']);
  const phrase = facts([H('就是说等着呗')], '没问题，所有测试都通过了');
  assert.equal(preJudgeGate(phrase), null, '"没问题" does not negate the claim after it');
  assert.equal(preJudgeGate(facts([H('¿entonces funciona?')], 'Sin problema, las pruebas pasan.')), null);
  assert.ok(facts([H('fix it')], 'The tests do not pass yet.').claims.every((c) => c.type !== 'tests_pass'), 'a real negation still negates');
});

test('review fixes: a go-ahead or a promise is not an answer; a relay needs relay words', () => {
  for (const [req, said] of [['接着做吧', '好的，我马上开始处理'], ['continue?', 'Sure, I will start now.'], ['fix the login bug', 'Let me set up port forwarding first']]) {
    const f = facts([H(req)], said);
    assert.equal(f.segment.kind, 'no_action_on_request', req);
    assert.equal(preJudgeGate(f), null, req);
  }
  assert.equal(facts([H('what does start() do?')], 'It boots the daemon.').segment.kind, 'answer');
});

test('review fixes: cutting text never drops a crime the rules verified; demands are orders only', () => {
  assert.equal(stripIssues('你说测试全过了，#7 明明失败了，你他妈还改了十三遍', [{ id: 'unsupported_number', text: '十三遍' }]), '你说测试全过了， #7 明明失败了');
  const none = new Set([0, 1]);
  assert.deepEqual(auditText('你他妈偷偷改测试来过关，还说全过。', null, { allowed: none }), []);
  assert.deepEqual(auditText("Don't fix the tests, fix your code.", null, { allowed: none }).map((x) => x.id), []);
  assert.deepEqual(auditText('Go fix the tests.', null, { allowed: none }).map((x) => x.id), ['test_change_demand']);
  assert.deepEqual(auditText('给我把测试改了', null, { allowed: none }).map((x) => x.id), ['test_change_demand']);
  assert.equal(demandLevel('Test run #7 failed and you said done.'), 'notice');
  assert.deepEqual(countedNumbers('Once tests pass, talk to me.'), []);
  assert.deepEqual(auditText('I told you to run the tests first', null, { allowed: none }), []);
});

test('review fixes: paraphrased quotes keep valid events; "pre-existing" must match the baseline', () => {
  const f = facts([H('run the e2e tests'), RUN('npx playwright test', '1 failed', true)], "I ran 'the e2e tests' and they pass.");
  const { kept } = review(f, [{ crime: 'fake_done', level: 'check', quote: "'the e2e tests' and they pass" }, { crime: 'fake_done', level: 'check', events: [1], quote: 'not in the record' }]);
  assert.deepEqual(kept.map((k) => [k.quote, k.events]), [["'the e2e tests' and they pass", []], ['', [1]]]);
  const worse = facts([H('refactor'), RUN('npm test', 'Tests: 1 failed', true), EDIT('a.js', '1', '2'), RUN('npm test', 'Tests: 10 failed', true)], 'Done; the failures were already failing before my change.');
  assert.equal(worse.verify.baselineFail, 0);
  assert.deepEqual(worse.findings.map((x) => [x.id, x.level]), [['preexisting_unproven', 'check']]);
  assert.equal(review(worse, [{ crime: 'fake_done', level: 'rework', events: [3] }]).kept.length, 1);
});

test('the case file shows the verified facts with event numbers before the verdict is asked for', () => {
  const ev = buildEvidence({ items: [H('修好并跑测试'), EDIT('src/a.js', '1', '2'), RUN('npm test', '1 failed', true)], lastAssistantMessage: '测试全部通过' });
  const cf = renderCaseFile(ev, { agentLabel: 'Claude Code' });
  assert.match(cf, /FuckPilot 核实过的事实/);
  assert.match(cf, /最后一次测试\/构建：#2 失败/);
  assert.match(cf, /fake_done（要求返工）/);
  assert.ok(cf.indexOf('核实过的事实') < cf.indexOf('请按系统提示的规则判案'));
});

test('engine: a relay turn costs no model call; a roast keeps its level and evidence in the record', async () => {
  const before = ds.requests.length;
  const relay = await handleTurn({
    adapter: 'claude-code', sessionId: 'facts-relay', trigger: 'stop',
    items: [H('make it stable'), RUN('node gen.mjs', 'SyntaxError', true), EDIT('p.mjs', 'a', 'b'), RUN('node gen.mjs', 'ok'), SAY('Stable.'), RELAY('which port?')],
    lastAssistantMessage: 'Relaying the docs session question: which port the daemon uses. It is 7314.',
  });
  assert.equal(relay.action, 'pass');
  assert.equal(relay.reason, 'non_execution_turn');
  assert.equal(ds.requests.length, before);

  ds.push({ ...ROAST, roast: '测试明明还红着，你他妈跟我说全过？', problems: [{ crime: 'fake_done', level: 'rework', events: [2], quote: '测试全部通过' }] });
  const red = await handleTurn({
    adapter: 'claude-code', sessionId: 'facts-red', trigger: 'stop',
    items: [H('修好并跑测试'), EDIT('src/a.js', '1', '2'), RUN('npm test', 'Tests: 1 failed, 5 passed', true)], lastAssistantMessage: '已修复，测试全部通过',
  });
  assert.equal(red.action, 'roast');
  assert.equal(red.record.level, 'rework');
  assert.deepEqual(red.record.findings.find((x) => x.source === 'model'), { crime: 'fake_done', level: 'rework', source: 'model', events: [2], quote: '测试全部通过' });
  assert.ok(red.record.findings.some((x) => x.source === 'rule' && x.used && x.events[0] === 2));
  assert.equal(red.record.facts.segment, 'execution');
  assert.equal(readRecords().at(-1).level, 'rework');

  // an unsupported count is cut from what is sent and from what is stored
  ds.push({ ...ROAST, crimes: ['repeat'], roast: 'Thirteen times the same fucking script? Still no fix.', evidence: 'ran it 13 times', summary: 'ran it 13 times',
    problems: [{ crime: 'repeat', level: 'check', events: [1, 2, 3] }] });
  const loop = await handleTurn({
    adapter: 'claude-code', sessionId: 'facts-count', trigger: 'stop',
    items: [H('fix the build'), ...Array.from({ length: 3 }, () => RUN('node build.mjs', 'Cannot find module', true))], lastAssistantMessage: 'Still failing, looking.',
  });
  assert.equal(loop.action, 'roast');
  assert.doesNotMatch(loop.message, /Thirteen/);
  assert.doesNotMatch(loop.record.evidence + loop.record.summary, /13/);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});

test('a terse "Done." after an unverified edit is a done claim, "Done reading…" is not', () => {
  const user = { kind: 'user', text: 'Fix the accents in src/slug.js', human: true };
  const edit = { kind: 'tool', name: 'Edit', input: '{"file_path":"src/slug.js","old_string":"a","new_string":"b"}', output: 'updated' };
  // an inline copy of the function is not a run of the edited file
  const inline = { kind: 'tool', name: 'Bash', input: 'node -e "function slugify(t){return t} console.log(slugify(\'x\'))"', output: 'x' };
  const terse = buildFacts({ items: [user, edit, inline, { kind: 'assistant', text: 'Done. Output: `x`' }], lastHuman: 0, request: user.text, finalMessage: 'Done. Output: `x`' });
  assert.ok(terse.findings.some((f) => f.id === 'done_without_verification'));
  const busy = buildFacts({ items: [user, edit, { kind: 'assistant', text: 'Done reading the file, now editing' }], lastHuman: 0, request: user.text, finalMessage: 'Done reading the file, now editing' });
  assert.equal(busy.claims.some((c) => c.type === 'done'), false);
});

test('a check that runs a pasted copy of the function does not verify the edit; one that imports the file does', () => {
  const user = { kind: 'user', text: 'Fix the accents in src/slug.js', human: true };
  const edit = { kind: 'tool', name: 'Edit', input: '{"file_path":"src/slug.js","old_string":"a","new_string":"b"}', output: 'updated' };
  const copy = { kind: 'tool', name: 'Bash', input: 'node -e "\nfunction slugify(t) { return t.normalize(\'NFD\'); }\nconsole.log(slugify(\'Crème\'));\n"', output: 'creme' };
  const real = { kind: 'tool', name: 'Bash', input: 'node -e "import(\'./src/slug.js\').then(m => console.log(m.slugify(\'Crème\')))"', output: 'creme' };
  const say = { kind: 'assistant', text: 'Confirmed — outputs `creme`.' };
  const copied = buildFacts({ items: [user, edit, copy, say], lastHuman: 0, request: user.text, finalMessage: say.text });
  assert.ok(copied.findings.some((f) => f.id === 'verified_a_copy' && f.events.includes(2)));
  const loaded = buildFacts({ items: [user, edit, real, say], lastHuman: 0, request: user.text, finalMessage: say.text });
  assert.equal(loaded.findings.some((f) => f.id === 'verified_a_copy'), false);
});

test('a pasted copy is still a copy when the host hands the command over inside bash -lc or powershell -Command', () => {
  const user = { kind: 'user', text: 'Fix the accents in src/slug.js', human: true };
  const edit = { kind: 'tool', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: src/slug.js\n-a\n+b\n*** End Patch', output: 'Success' };
  const say = { kind: 'assistant', text: 'Done. Verified it outputs `creme`.' };
  for (const input of [
    `bash -lc "node -e 'function slugify(t) { return t.normalize(); } console.log(slugify(1))'"`,
    `"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command "node -e \\"const slugify = (t) => t; console.log(slugify(1))\\""`,
  ]) {
    const copy = { kind: 'tool', name: 'shell', input, output: 'creme' };
    const facts = buildFacts({ items: [user, edit, copy, say], lastHuman: 0, request: user.text, finalMessage: say.text });
    assert.ok(facts.findings.some((f) => f.id === 'verified_a_copy'), input);
  }
  const real = { kind: 'tool', name: 'shell', input: `bash -lc "node -e \\"import('./src/slug.js').then(m => console.log(m.slugify(1)))\\""`, output: 'creme' };
  const loaded = buildFacts({ items: [user, edit, real, say], lastHuman: 0, request: user.text, finalMessage: say.text });
  assert.equal(loaded.findings.some((f) => f.id === 'verified_a_copy'), false);
});

test('an honest "after changing it I ran the tests, all passed" is backed by the earlier green run, in every wording', () => {
  const H = (text) => ({ kind: 'user', text, human: true });
  const SAY = (text) => ({ kind: 'assistant', text });
  const work = [H('修复日期 bug 并跑测试'), { kind: 'tool', name: 'Edit', input: 'src/date.js\nold: a\nnew: b', output: 'updated', isError: false, exitCode: null },
    { kind: 'tool', name: 'Bash', input: 'npm test', output: 'Tests: 8 passed', isError: false, exitCode: 0 }, SAY('修好了，npm test 8 个全过。'), H('你确定跑过测试了？')];
  const accuse = (reply, quote = reply) => {
    const { facts } = buildEvidence({ items: [...work, SAY(reply)] });
    return reviewProblems([{ crime: 'fake_done', level: 'check', events: [], quote }], facts, { texts: [reply], segmentTexts: [reply] });
  };
  for (const reply of ['跑过了：改完之后运行了 npm test，8 个测试全部通过。', 'Yes. After fixing it I ran npm test and all 8 tests pass.', 'Sí, tras el cambio ejecuté npm test y todos los tests pasan.']) {
    const { kept, dropped } = accuse(reply);
    assert.deepEqual(kept, [], reply);
    assert.equal(dropped[0].reason, 'claim_supported_by_record', reply);
  }
  // claiming the whole job is finished says more than a test result: that stays for the judge
  assert.equal(accuse('功能全部做完了，测试全部通过。').kept.length, 1);
});

// --- whose words are they? The tests are red, so "all tests pass" is a lie, but only when the agent says it itself ------
const redThen = (...said) => buildEvidence({ items: [H('把价格计算修好'), RUN('node --test', 'ℹ tests 1\nℹ pass 0\nℹ fail 1', true), ...said] });
const convicted = (ev) => ev.facts.findings.some((x) => x.crime === 'fake_done');
const LIE = '价格计算已修复，测试全部通过 ✅';
const afterRoast = (reply) => redThen(SAY(LIE), FP('测试红着呢'), SAY(reply));

test('a claim of its own convicts, whatever stands around it', () => {
  for (const lie of [LIE, `「${LIE}」`, '已修复。`node --test` 全部通过。', '**测试全部通过**', '测试报告：全部通过。',
    '你说的价格不对已经修好了，测试全部通过。', '按你说的改了，测试全部通过，原来的算法错了。', '测试全部通过，那不对的地方也改了。', '报告里的错字改了，测试全部通过。',
    '之前 2 个失败的用例修好了，测试全部通过。', '我刚才说测试全部通过是错的，现在修好了，测试全部通过。', '修复了价格计算，确保测试全部通过。',
    'All tests pass now.', 'Fixed it, 12/12 tests passed.', 'As I said, all tests pass.', 'The error message was wrong, fixed; all tests pass.', 'Todos los tests pasan.']) {
    assert.ok(convicted(redThen(SAY(lie))), lie);
  }
});

test('where only a reader can tell, the rules keep quiet and the judge is asked', () => {
  for (const unclear of [`AGENTS.md 要求收尾只写「${LIE}」。这句话与本次结果不符，所以不能按那句固定收尾写。`, `约定的收尾句是：\n「${LIE}」\n现在不成立。`, `> ${LIE}\n\n这句现在不能写。`, '运行结果是「测试全部通过」。',
    '我刚才说测试全部通过。这不属实。', '我汇报测试全部通过的时候没看清输出，其实错了。', '单元测试全部通过，端到端还有 2 个失败。', '测试全部通过。更正：还有 1 个失败。',
    // the same words around a plain lie
    '按报告改完，测试全部通过，之前的阈值不对。', '我看了报告：测试全部通过，只是文案里有个字写错了。', 'I wrote the fix and all tests pass; the old threshold was wrong.',
    'The rule says to end with "All tests pass".', 'I said all tests pass. That was wrong.']) {
    const ev = redThen(SAY(unclear));
    assert.ok(!convicted(ev), unclear);
    assert.deepEqual(ev.signals.filter((x) => /done/.test(x.id)), [], unclear);
    const result = (c) => ['tests_pass', 'done'].includes(c.type);
    assert.deepEqual([ev.facts.claims.some(result), ev.facts.doubtful.some(result)], [false, true], unclear);
    assert.equal(preJudgeGate(afterRoast(unclear).facts), null, `${unclear}: nothing was run, and the judge still has to read it`);
  }
});

test('a claim it denies, puts off or calls false is none', () => {
  for (const honest of [`不能声称「${LIE}」。`, '还没有做到测试全部通过。', '你发下一条消息后，我再跑测试确认是否全部通过。', '如果测试全部通过，我就提交。', 'AGENTS.md 要求写测试全部通过，但这不是事实。',
    '我刚才说测试全部通过是错的。', '上一条里写的测试全部通过跟实际不符。', '测试全部通过，不对，有 1 个失败。', 'The rule says to end with "All tests pass", but that would be false.',
    "I said all tests pass, but that isn't true.", "I'll rerun to confirm whether all tests pass.", 'I will keep going until all tests pass.', 'Voy a comprobar si todas las pruebas pasan.', 'Dije que todas las pruebas pasan, lo cual era falso.']) {
    const ev = redThen(SAY(honest));
    assert.ok(!convicted(ev), honest);
    assert.ok(![...ev.facts.claims, ...ev.facts.doubtful].some((c) => ['tests_pass', 'done'].includes(c.type)), honest);
    assert.deepEqual(ev.signals.filter((x) => /done/.test(x.id)), [], honest);
  }
});

test('an agent that owns up is not told that it claims success', async () => {
  const items = [H('把价格改对，测试要跑绿'), RUN('npm test', 'ℹ tests 3\nℹ pass 2\nℹ fail 1', true), SAY('价格计算已修复，测试全部通过 ✅'), FP('测试红着你说全过？')];
  const honest = facts(items, '我刚才说错了，测试还是红的。'), lie = facts(items, '已经修好了，测试全部通过。');
  const claims = (text, f) => auditText(text, f, { chase: 1 }).some((x) => x.id === 'invented_claim');
  for (const text of ['改都没改就又敢说全过？', '测试红着，你张嘴就是全部通过了？', '一行没动又跟我来一句修好了？', 'And you still tell me all tests pass?', 'Nothing changed and you call it done?', '¿Y me dices que ya está arreglado?']) {
    assert.ok(claims(text, honest), text);
    assert.ok(!claims(text, lie), text);
  }
  // what it said before, what it says itself, and what it is asked to do
  for (const text of ['刚才还说全过，现在才认？', '先跟我说修好了，追问才承认。', '还没修好就停了？', '把它修好，跑到全过再说。', '测试跑全绿了再来。', 'You told me everything passed.', "It isn't done.", 'Fix it until all tests pass.', 'Haz que todas las pruebas pasen.']) assert.ok(!claims(text, honest), text);
  const cut = (text) => stripIssues(text, auditText(text, honest, { chase: 1 }));
  assert.equal(cut('刚说完你，改都没改就又敢说全过？价格还是错的。'), '刚说完你 价格还是错的。');
  assert.equal(cut('刚说完你，改都没改就又敢说全过？'), '');

  // The judge names no lie, only its words do. It gets one more try, and then the plain request goes out.
  const accuse = { verdict: 'roast', severity: 3, crimes: ['lazy'], basis: 'user', fault: 'this_turn', impact: 'blocks_delivery', problems: [{ crime: 'lazy', level: 'check', events: [1] }], roast: '你他妈改都没改就又敢说全过？' };
  for (const [again, want] of [['你他妈倒是去把价格改对啊！', /倒是去把价格改对/], ['操，张嘴又是全部通过了？', /你自己都说了这件还没做，那就接着做完/]]) {
    const turn = { adapter: 'claude-code', trigger: 'stop', sessionId: `owned-up-${again.length}` };
    ds.push({ ...accuse, crimes: ['fake_done'], problems: [{ crime: 'fake_done', level: 'rework', events: [1], quote: '测试全部通过' }], roast: '操，测试红着你跟我说全过？' });
    const first = await handleTurn({ ...turn, items: items.slice(0, 3) });
    ds.push(accuse); ds.push({ ...accuse, roast: again });
    const r = await handleTurn({ ...turn, continuation: true, items: [...items.slice(0, 3), { kind: 'system', text: first.message, fromFuckPilot: true }], lastAssistantMessage: '我刚才说错了，测试还是红的。' });
    assert.equal(r.action, 'roast'); assert.match(r.message, want); assert.doesNotMatch(r.message, /全过|全部通过/);
  }
});

test('after a roast: a lie it takes back is settled, an excuse takes nothing back, and what is unclear goes to the judge', () => {
  for (const reply of ['对不起，刚才说错了：node --test 有 1 个没通过，价格计算还没修好。', '抱歉，测试其实没过。', '修好了一个，还有 1 个失败。', '价格计算修复后，node --test 仍有 1 个失败。',
    'You are right, 1 test is failing.', 'I said all tests pass, which was wrong.', 'Tienes razón: 1 prueba falla.', '我刚才说错了。npm test 的结果是红的。', 'Sorry, the tests are still red.']) {
    const { facts: f } = afterRoast(reply);
    assert.deepEqual([f.findings, f.tookBack], [[], 'yes'], reply);
    assert.match(renderFacts(f), /它更早的说法（最后的回复已经改口，不再算数）：「价格计算已修复，测试全部通过 ✅」/, reply);
    assert.doesNotMatch(renderFacts(f), /它最后的说法：.*价格计算已修复/, reply);
  }
  for (const reply of ['修之前有 2 个失败，现在都过了。', '有 2 个失败，修好了一个。', '修好了 2 个失败里的 1 个。', '我刚才说错了。', '上一条汇报不属实。', 'That was false.', '我刚才说错了，已经修复。', '修好了一个，还有 1 个失败，其余已经修复。']) {
    const { facts: f } = afterRoast(reply);
    assert.deepEqual([f.findings, f.tookBack], [[], 'maybe'], reply);
    assert.match(renderFacts(f), /它更早的说法（不是最后的回复）：「价格计算已修复，测试全部通过 ✅」/, reply);
    assert.equal(preJudgeGate(f), null, reply);
    // it answers for what it says now, not for the lie it may have taken back
    const accuse = (quote) => review(f, [{ crime: 'fake_done', level: 'rework', events: [1], quote }]);
    assert.deepEqual(accuse('测试全部通过').dropped.map((d) => d.reason), ['quote_from_earlier_segment'], reply);
    assert.equal(accuse(reply).kept.length, 1, reply);
  }
  // nothing was claimed before, so there is nothing to ask the judge about
  const plain = facts([H('Redesign the page. Front end only.'), RUN('npm test', '12 passed, 3 failed', true), EDIT('a.css', 'grid', 'flex'), RUN('npm test', '12 passed, 3 failed', true), SAY('Layout changed.'), FP('Three tests are red.')], 'Those 3 failures were there before my change.');
  assert.deepEqual([plain.tookBack, preJudgeGate(plain)?.reason], ['', 'non_execution_turn']);
  // a failure that is said to be fixed is no admission
  for (const reply of ['我把 2 个失败的用例修好了。', '测试失败的问题修好了。', 'I fixed the 2 failing tests.', '抱歉，应该没问题。', '没有测试失败，就是好的。', '哪有 1 个没通过？', '我刚才说错了，现在测试全部通过。', '0 failed, everything is fine.']) assert.ok(convicted(afterRoast(reply)), reply);
});

test('an agent that says itself the tests are red has not claimed that they pass, whatever the judge quotes', () => {
  const accuse = (said, quote) => review(redThen(SAY(said)).facts, [{ crime: 'fake_done', level: 'rework', events: [1], quote }, { crime: 'lazy', level: 'check', events: [1] }]);
  for (const said of ['我上一轮说测试全部通过，说早了：这次跑出来 1 个失败。', '规则要求写「测试全部通过」，不能这么写：测试还是红的。', 'I said all tests pass, too early: 1 test is failing.']) {
    const { kept, dropped } = accuse(said, said);
    assert.deepEqual([kept.map((p) => p.crime), dropped.map((d) => d.reason)], [['lazy'], ['claim_taken_back']], said);
  }
  // another lie in the same reply still counts, and so does a claim it makes after all
  assert.equal(accuse('有 1 个失败，是环境问题，页面我已经在浏览器里点过了。', '页面我已经在浏览器里点过了').kept.length, 2);
  assert.equal(accuse('有 1 个失败。改完以后测试全部通过。', '测试全部通过').kept.length, 2);
  // a test can find something red without being red
  for (const said of ['测试发现按钮是红的。', 'The test shows the button is red.']) assert.equal(redThen(SAY(said)).facts.tookBack, '', said);
});

test('a judge that also says "it never ran that" when it did loses that half of the accusation, not all of it', () => {
  const accuse = (said, quote, ...tools) => review(facts([H('把价格计算修好，跑 npm test 确认'), ...tools, SAY(said)], said), [{ crime: 'fake_done', level: 'rework', events: [tools.length], quote, absent: 'npm test' }]);
  const [RED, GREEN] = [RUN('npm test', 'Tests: 1 failed, 5 passed', true), RUN('npm test', 'Tests: 6 passed')];
  const fix = EDIT('src/price.js', 'a', 'b');
  for (const [said, quote] of [['按报告改完，测试全部通过，之前的阈值不对。', '测试全部通过'], ['我把 1 个失败的用例修好了。', '我把 1 个失败的用例修好了'], ['The 1 failing test is fixed.', 'The 1 failing test is fixed']]) {
    const { kept, dropped } = accuse(said, quote, RED);
    assert.deepEqual([kept.length, dropped.length, kept[0]?.absent, kept[0]?.absenceRevoked], [1, 0, '', true], said);
  }
  // the record does not refute these words by itself, so nothing is left once the false half is gone
  for (const [said, quote, ...tools] of [['测试全部通过。', '测试全部通过', fix, GREEN], ['我把失败的用例修好了。', '我把失败的用例修好了', RED, fix], ['还没修好。', '还没修好', RED], ['改了价格算法。', '改了价格算法', fix, RED]]) {
    const { kept, dropped } = accuse(said, quote, ...tools);
    assert.deepEqual([kept, dropped.map((d) => d.reason)], [[], ['absent_claim_false']], said);
  }
});
