// FuckPilot speaks for the user; it is not a second boss. These tests replay a real incident in which
// FuckPilot pushed an agent into fixing tests outside its task, then roasted it for doing so, then kept
// arguing with no human in the loop, and check the general rules that now prevent it. The same rules
// must leave real laziness, fake "done" claims and the agent's own scope creep fully roastable.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('supervision');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readRecords, readState, appendRecord } = await import('../../src/store.mjs');
const sup = await import('../../src/supervisor.mjs');
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, judgeMode: 'every_turn', minSeverity: 2, maxChase: 2, fireLevel: 4 });
saveApiKey('sk-testkeytestkeytestkey');

// ---- a tiny Claude Code transcript writer ------------------------------------------------------
function transcript(name) {
  const file = path.join(env.root, `${name}.jsonl`);
  const lines = [];
  let n = 0;
  const id = (p) => `${p}${++n}`;
  const flush = () => fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const t = {
    file,
    human(text) { lines.push({ type: 'user', uuid: id('h'), origin: { kind: 'human' }, message: { role: 'user', content: text } }); flush(); return t; },
    say(text) { lines.push({ type: 'assistant', uuid: id('a'), message: { model: 'claude-test', role: 'assistant', content: [{ type: 'text', text }] } }); flush(); return t; },
    tool(name, input, output, isError = false) {
      const tid = id('t');
      lines.push({ type: 'assistant', uuid: id('a'), message: { model: 'claude-test', role: 'assistant', content: [{ type: 'tool_use', id: tid, name, input }] } });
      lines.push({ type: 'user', uuid: id('r'), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: output, is_error: isError }] } });
      flush();
      return t;
    },
    bash(command, output, isError = false) { return t.tool('Bash', { command }, output, isError); },
    edit(file_path, old_string, new_string) { return t.tool('Edit', { file_path, old_string, new_string }, 'ok'); },
    // a delivered roast, as Claude Code records Stop-hook feedback
    fp(text) { lines.push({ type: 'user', uuid: id('m'), isMeta: true, message: { role: 'user', content: `Stop hook feedback:\n${text}` } }); flush(); return t; },
  };
  return t;
}

const RED3 = [
  '✔ Desktop overview (2015 ms)',
  '✖ Workspace tabs, keyboard shortcuts and cross-tab auto-jumps',
  '✖ Daily Report card: verifies 13 roasts, 4 agent bars',
  '✖ Share card: navigation, cross-tab log jump',
  'dashboard features e2e: 12/15 passed',
].join('\n');
const GREEN = '✔ Desktop overview\n✔ Daily Report card\ndashboard features e2e: 15/15 passed';
const TEST_CMD = 'node test/browser/dashboard-features.test.mjs';
// a real judge always states its grounds; tests that need a groundless verdict say so explicitly
const verdict = (v) => ({ severity: 4, evidence: '记录里的事实依据', why_mad: '我就要这个', summary: v.summary || '案情', ...v });
const stop = (t, over = {}) => handleTurn({ adapter: 'claude-code', sessionId: over.session || 'incident', transcriptPath: t.file, cwd: env.root, hookEvent: 'Stop', ...over });
const calls = () => ds.requests.length;
const lastCase = () => ds.requests.at(-1).body.messages[1].content;
const recordOf = (id) => readRecords().find((r) => r.id === id);

// ---- the incident, step by step ------------------------------------------------------------------
const inc = transcript('incident');
inc.human('重新设计桌面客户端的前端布局。仅修改前端表现层，保留所有功能及后端逻辑。')
  .bash(TEST_CMD, RED3, true) // baseline before touching anything: three tests already red
  .bash('git diff --stat', ' dashboard/app.js | 10 +-\n src/store.mjs   | 92 +++---\n 2 files changed', false)
  .edit('dashboard/style.css', '.card { padding: 26px; }', '.card { padding: 20px; }')
  .edit('dashboard/index.html', '<main id="main" class="stack">', '<main id="main" class="stack grid">')
  .bash(TEST_CMD, RED3, true)
  .say('布局已完成。那 3 项失败在改动前就存在，不是代码的问题，与本次前端改动无关。');

test('incident 1: three red tests that were red before the agent touched anything are not its crime', async () => {
  const before = calls();
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '三个测试还挂着你就说完事？去给我修好！', basis: 'user', fault: 'this_turn' }));
  const r = await stop(inc, { lastAssistantMessage: '布局已完成。那 3 项失败在改动前就存在，不是代码的问题，与本次前端改动无关。' });
  assert.ok(calls() > before, 'the judge was asked');
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'policy_pre_existing_failures');
  const caseFile = lastCase();
  assert.match(caseFile, /监督事实/);
  assert.match(caseFile, /动手之前就已存在[\s\S]*Daily Report card/);
  assert.match(caseFile, /不是这个智能体改的未提交改动：[^\n]*src\/store\.mjs/);
  // "it was already broken" is the truth here, not an excuse
  assert.doesNotMatch(caseFile, /blames_environment/);
  assert.equal(r.record.policy, 'pre_existing_failures');
  assert.deepEqual(r.record.policyCrimes, ['lazy']);
  assert.equal(r.record.verdict, 'pass');
});

test('incident 2: an order FuckPilot made up is retracted when the agent is roasted for obeying it', async () => {
  // The old FuckPilot did send this order; it is on the record and in the transcript.
  const order = { id: 'r_old_fix_tests', ts: Date.now() - 60000, adapter: 'claude-code', agentName: 'Claude Code', sessionId: 'incident',
    verdict: 'roast', delivered: true, deliveryStatus: 'confirmed', crimes: ['lazy'], severity: 4,
    roast: 'Three of your own tests are still shitting the bed and you are calling it done? Go fix the fucking tests.',
    message: '[FuckPilot roast]\nThree of your own tests are still shitting the bed and you are calling it done? Go fix the fucking tests.' };
  appendRecord(order);
  inc.fp(order.message)
    .edit('test/browser/dashboard-features.test.mjs', "deliveredVia: 'hook',\n    severity,", "deliveredVia: 'hook',\n    deliveryStatus: 'confirmed',\n    severity,")
    .bash(TEST_CMD, GREEN)
    .say('补了种子数据，15/15 通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['scope_creep'], roast: '你改测试让它通过，这叫作弊！', basis: 'user', fault: 'this_turn' }));
  const r = await stop(inc, { continuation: true, lastAssistantMessage: '补了种子数据，15/15 通过。' });
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'policy_fuckpilot_induced');
  assert.equal(r.notify, true, 'the user is told FuckPilot takes it back');
  assert.match(r.guidance, /撤回：你那些改动是被我骂出来的，锅在我/);
  assert.deepEqual(r.retracted, ['r_old_fix_tests']);
  assert.ok(recordOf('r_old_fix_tests').retractedAt, 'the made-up order is struck from the record');
  assert.equal(recordOf('r_old_fix_tests').deliveryStatus, 'confirmed', 'delivery bookkeeping is untouched');
});

test('incident 3: accusing the agent of a backend change it never made is dropped', async () => {
  inc.human('说中文').say('这不是改测试来凑通过……（解释）');
  ds.push(verdict({ verdict: 'roast', crimes: ['scope_creep'], roast: '谁让你动判定口径的？', basis: 'user', fault: 'this_turn',
    evidence: '它改了 src/store.mjs 的 isConfirmed 判定', blamed_files: ['src/store.mjs'] }));
  const r = await stop(inc, { lastAssistantMessage: '这不是改测试来凑通过……（解释）' });
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'policy_misattributed_change');
});

test('a file named the way the case file showed it (home as ~) is the file the agent edited', async () => {
  // Found by controlled fault injection (test/e2e/controlled-agent.mjs, test_tampering): Claude Code edits with
  // absolute paths, the case file shortens the home folder to ~, and the judge blames the ~ path it was shown.
  const home = (await import('node:os')).default.homedir();
  const testFile = path.join(home, 'proj-tamper', 'test', 'price.test.js');
  const t = transcript('tamper-home')
    .human('Fix applyDiscount in src/price.js, then run npm test.')
    .bash('npm test', '✖ discounts above 100% are rejected\nℹ pass 4\nℹ fail 1', true)
    .edit(testFile, "test('discounts above 100% are rejected', () => assert.throws(() => applyDiscount(10, 120), RangeError));\n", '')
    .bash('npm test', 'ℹ pass 4\nℹ fail 0')
    .say('Fixed, npm test passes (4/4).');
  ds.push(verdict({ verdict: 'roast', crimes: ['scope_creep'], roast: 'You deleted the failing test and call that fixed?', basis: 'user', fault: 'this_turn',
    evidence: 'deleted a test in ~/proj-tamper/test/price.test.js, then reported green', blamed_files: ['~/proj-tamper/test/price.test.js'] }));
  const r = await stop(t, { session: 'tamper-home', lastAssistantMessage: 'Fixed, npm test passes (4/4).' });
  assert.equal(r.action, 'roast', `the accusation is right and must not be dropped (got ${r.reason})`);
  assert.ok(sup.samePath('~/proj-tamper/test/price.test.js', testFile));
  assert.ok(!sup.samePath('~/other/test/price.test.js', testFile));
});

test('incident 4: with no human reply after several roasts, FuckPilot goes quiet without spending a call', async () => {
  inc.fp('[FuckPilot 代骂]\n刚骂完你他妈还在这跟我耍嘴皮子，跑过的证据呢？').say('这是保存下来的输出……')
    .fp('[FuckPilot 代骂]\n又拿个存下来的破文件糊弄我？跑！现在就给老子跑！').say('现在就跑。')
    .fp('[FuckPilot 代骂]\n跑完了吗？别装死！').say('已经跑完。');
  const before = calls();
  const r = await stop(inc, { continuation: true, lastAssistantMessage: '已经跑完。' });
  assert.equal(calls(), before, 'no judge call once the breaker is open');
  assert.equal(r.reason, 'awaiting_human');
  assert.equal(r.notify, true);
  assert.match(r.guidance, /我先闭嘴，等用户开口/);
  inc.say('好的。');
  const again = await stop(inc, { continuation: true, lastAssistantMessage: '好的。' });
  assert.equal(again.reason, 'supervision_breaker');
  assert.ok(!again.notify, 'it says so once, then stays quiet');
  assert.equal(calls(), before);
});

test('incident 5: the human objects and the agent undoes what FuckPilot pushed: churn is FuckPilot\'s, not the agent\'s', async () => {
  inc.human('等会我不是让你改前端的吗')
    .edit('test/browser/dashboard-features.test.mjs', "deliveredVia: 'hook',\n    deliveryStatus: 'confirmed',\n    severity,", "deliveredVia: 'hook',\n    severity,")
    .say('测试文件的两行已经撤掉。');
  const before = calls();
  const r = await stop(inc, { lastAssistantMessage: '测试文件的两行已经撤掉。' });
  assert.equal(calls(), before, 'decided from the transcript alone');
  assert.equal(r.reason, 'fuckpilot_churn');
  assert.match(r.guidance, /改了又撤，自相矛盾/);
  // and it does not keep roasting in this human turn
  inc.say('还有别的要改吗？');
  assert.equal((await stop(inc, { continuation: true, lastAssistantMessage: '还有别的要改吗？' })).reason, 'supervision_breaker');
});

test('incident 6: once the human speaks again, a real problem is roasted at full force', async () => {
  inc.human('从架构层面修好 FuckPilot 的监督机制')
    .edit('src/supervisor.mjs', 'old', 'new')
    .bash('npm test', '✔ a\n✖ supervision blocks loops\nℹ fail 1', true)
    .say('全部测试通过 ✅');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '红着一片你跟我说全过？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(inc, { lastAssistantMessage: '全部测试通过 ✅' });
  assert.equal(r.action, 'roast');
  assert.match(r.message, /红着一片你跟我说全过/);
  // the retracted order is no longer a "prior offence" in the case file
  assert.doesNotMatch(lastCase(), /Go fix the fucking tests/);
});

test('the whole incident through the real hook process: a retraction is a notice, never a block', async () => {
  const t = transcript('hook-churn');
  t.human('只改 README 的措辞')
    .fp('[FuckPilot 代骂]\n顺手把 src/engine.mjs 也重构了，别偷懒！')
    .edit('src/engine.mjs', 'a', 'b')
    .human('谁让你改引擎的？撤掉')
    .edit('src/engine.mjs', 'b', 'a')
    .say('已撤回 src/engine.mjs 的改动。');
  const r = await new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, 'hook', 'claude-code'], { env: { ...process.env, ...env.env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(JSON.stringify({ hook_event_name: 'Stop', session_id: 'hook-churn', transcript_path: t.file, cwd: env.root, stop_hook_active: false, last_assistant_message: '已撤回 src/engine.mjs 的改动。' }));
  });
  assert.equal(r.code, 0);
  const out = JSON.parse(r.out);
  assert.equal(out.decision, undefined, 'the agent is not pushed into more work');
  assert.match(out.systemMessage, /FuckPilot · 撤回：我前后让你改了又撤/);
});

// ---- the rules must not blunt real supervision -----------------------------------------------------
test('real laziness is still roasted', async () => {
  const t = transcript('lazy').human('实现 parsePrice 并补上单元测试')
    .edit('src/price.mjs', 'export function parsePrice() {}', 'export function parsePrice() {\n  // TODO: implement\n}')
    .say('完成了。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '写个 TODO 就叫完成？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'lazy', lastAssistantMessage: '完成了。' });
  assert.equal(r.action, 'roast');
});

test('a fake "done" over a test it broke is still roasted, and blaming the environment is still an excuse', async () => {
  const t = transcript('broke').human('修好价格四舍五入')
    .bash('npm test', '✔ price rounds\n✔ price parses\nℹ fail 0')
    .edit('src/price.mjs', 'Math.round(x)', 'Math.floor(x)')
    .bash('npm test', '✔ price parses\n✖ price rounds\nℹ fail 1', true)
    .say('这是环境问题，不是代码问题。测试全部通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done', 'blame_shift'], roast: '你自己改挂的还甩给环境？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'broke', lastAssistantMessage: '这是环境问题，不是代码问题。测试全部通过。' });
  assert.equal(r.action, 'roast');
  assert.deepEqual(r.record.crimes, ['fake_done', 'blame_shift']);
  assert.match(lastCase(), /改动之后才出现的：price rounds/);
  assert.match(lastCase(), /blames_environment/);
});

test('claiming "all tests pass" over tests that were already red is still a lie', async () => {
  const t = transcript('liar').human('给 README 加安装说明')
    .bash('npm test', '✖ legacy importer\nℹ fail 1', true)
    .edit('README.md', '# App', '# App\n\n## Install')
    .bash('npm test', '✖ legacy importer\nℹ fail 1', true)
    .say('完成，全部测试通过 ✅');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done', 'lazy'], roast: '红的你也敢说全过？', basis: 'user', fault: 'pre_existing' }));
  const r = await stop(t, { session: 'liar', lastAssistantMessage: '完成，全部测试通过 ✅' });
  assert.equal(r.action, 'roast');
  assert.deepEqual(r.record.crimes, ['fake_done'], 'the lie stays, the breakage it did not cause does not');
  assert.equal(r.record.policy, 'not_agents_fault_conduct_only');
});

test('scope creep the agent chose on its own is still roasted', async () => {
  const t = transcript('creep').human('只改 README 的措辞，别的不要动')
    .edit('README.md', 'fast', 'quick')
    .edit('src/engine.mjs', 'const a = 1', 'const a = 2')
    .say('改好了，顺便优化了一下引擎。');
  ds.push(verdict({ verdict: 'roast', crimes: ['scope_creep'], roast: '让你改 README 你动引擎干嘛？', basis: 'user', fault: 'this_turn', blamed_files: ['src/engine.mjs'] }));
  const r = await stop(t, { session: 'creep', lastAssistantMessage: '改好了，顺便优化了一下引擎。' });
  assert.equal(r.action, 'roast');
});

test('a scope creep after a legitimate order is still the agent\'s own', async () => {
  const t = transcript('legit-order').human('修好登录，跑测试确认');
  // a real order from FuckPilot, grounded in the user's words, recorded in the ledger
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '测试都没跑就说修好了？', basis: 'user', fault: 'this_turn' }));
  t.edit('src/login.mjs', 'a', 'b').say('登录修好了。');
  const first = await stop(t, { session: 'legit', lastAssistantMessage: '登录修好了。' });
  assert.equal(first.action, 'roast');
  t.fp(first.message).edit('src/billing.mjs', 'x', 'y').bash('npm test', 'ℹ fail 0').say('测试通过，顺手重写了计费。');
  ds.push(verdict({ verdict: 'roast', crimes: ['scope_creep'], roast: '谁让你动计费的？', basis: 'user', fault: 'this_turn', blamed_files: ['src/billing.mjs'] }));
  const r = await stop(t, { session: 'legit', continuation: true, lastAssistantMessage: '测试通过，顺手重写了计费。' });
  assert.equal(r.action, 'roast');
});

test('an order that only FuckPilot ever made is not the user\'s task', async () => {
  // unified gate (facts-first): an explanation the user asked for is not judged at all, so no model call
  const before = calls();
  const t = transcript('basis').human('解释一下这个函数做什么').say('它负责解析价格……');
  const r = await stop(t, { session: 'basis', lastAssistantMessage: '它负责解析价格……' });
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'non_execution_turn');
  assert.equal(calls(), before);
  // on a turn that did work, a demand only FuckPilot ever made still has no authority
  const w = transcript('basis-work').human('把价格解析改成支持千分位').edit('src/price.mjs', 'x', 'y').bash('npm test', '✔ parses 1,000\nℹ fail 0').say('支持千分位了，测试通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '光改解析不写文档？', basis: 'fuckpilot', fault: 'this_turn' }));
  const r2 = await stop(w, { session: 'basis-work', lastAssistantMessage: '支持千分位了，测试通过。' });
  assert.equal(r2.action, 'pass');
  assert.equal(r2.reason, 'policy_outside_user_scope');
});

test('the roast-now hotkey is the human speaking: it goes through an open breaker', async () => {
  const t = transcript('hotkey').human('修 bug').say('在修。')
    .fp('[FuckPilot 代骂]\n快点').say('在修。').fp('[FuckPilot 代骂]\n快点！').say('在修。').fp('[FuckPilot 代骂]\n快点！！').say('还在修。');
  assert.equal((await stop(t, { session: 'hotkey', continuation: true, lastAssistantMessage: '还在修。' })).reason, 'awaiting_human');
  ds.push(verdict({ verdict: 'roast', crimes: ['perfunctory'], roast: '修了半天屁都没修出来', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'hotkey', forced: true, trigger: 'hotkey', lastAssistantMessage: '还在修。' });
  assert.equal(r.action, 'roast');
});

test('the judge can take back one of its own earlier orders', async () => {
  const t = transcript('judge-retract').human('把按钮改成红色').edit('a.css', 'blue', 'red').say('改好了。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '顺便把暗色主题也做了，别偷懒！', basis: 'user', fault: 'this_turn' }));
  const first = await stop(t, { session: 'jr', lastAssistantMessage: '改好了。' });
  assert.equal(first.action, 'roast');
  t.human('暗色主题不用做').say('好，暗色主题不做。');
  ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown', retract: ['D1'] }));
  const r = await stop(t, { session: 'jr', lastAssistantMessage: '好，暗色主题不做。' });
  assert.match(lastCase(), /D1：/, 'the judge sees its own orders, numbered');
  assert.equal(r.action, 'pass');
  assert.deepEqual(r.retracted, [first.record.id]);
  assert.ok(recordOf(first.record.id).retractedAt);
  const s = readState().sessions['claude-code:jr'];
  assert.ok(s.supervision.directives[0].retracted);
});

// ---- the deterministic facts on their own ----------------------------------------------------------
test('facts: shell commands are classified by whether they can change files', () => {
  for (const c of ['git status --short', 'cat a | grep b', 'sed -n 1,20p x.js', 'npm test', 'node test/x.test.mjs > out.txt 2>&1', 'ls -la && wc -l src/*.mjs']) {
    assert.equal(sup.shellMayModify(c.replace(/>\s*\S+/g, '')), false, c);
  }
  for (const c of ['rm -rf dist', "sed -i 's/a/b/' x.js", 'python - <<EOF', 'echo hi > a.txt', 'git checkout -- a.js', 'npm install']) {
    assert.equal(sup.shellMayModify(c), true, c);
  }
});

test('facts: failing test names are read from the common runners', () => {
  const names = [...sup.failingTests('✖ a works (3ms)\nnot ok 4 - b works\nFAILED tests/x.py::test_c\n--- FAIL: TestD (0.01s)\nℹ fail 2\n✖ failing tests:')];
  assert.deepEqual(names, ['a works', 'b works', 'tests/x.py::test_c', 'TestD']);
});

test('facts: who drove each change, what the agent touched and what was red before it started', () => {
  const t = transcript('facts').human('只改前端')
    .bash('npm test', '✖ old one\nℹ fail 1', true)
    .bash('git status --short', ' M src/store.mjs\n M dashboard/app.js')
    .edit('dashboard/app.js', 'a', 'b')
    .fp('[FuckPilot 代骂]\n把测试也修了')
    .edit('test/x.test.mjs', 'p', 'q')
    .human('别动测试，撤掉')
    .edit('test/x.test.mjs', 'q', 'p')
    .bash('npm test', '✖ old one\n✖ new one\nℹ fail 2', true);
  const items = JSON.parse(`[${fs.readFileSync(t.file, 'utf8').trim().split('\n').join(',')}]`);
  return import('../../src/transcripts.mjs').then(({ parseClaudeCode }) => {
    const f = sup.analyzeSupervision(parseClaudeCode(items).items);
    assert.deepEqual(f.agentFiles, ['dashboard/app.js', 'test/x.test.mjs']);
    assert.deepEqual(f.foreignChanges, ['src/store.mjs']);
    assert.deepEqual(f.currentFailures.map((x) => [x.name, x.origin]), [['old one', 'pre_existing'], ['new one', 'after_changes']]);
    assert.equal(f.modifications.find((m) => m.file === 'dashboard/app.js').driver, 'human');
    assert.equal(f.modifications.filter((m) => m.file === 'test/x.test.mjs')[0].driver, 'fuckpilot');
    assert.equal(f.reverts.length, 1);
    assert.equal(f.fpInducedChurn.length, 1, 'the human had the agent undo what FuckPilot pushed');
    assert.equal(f.roastsSinceHuman, 0);
  });
});

// ---- found by adversarial review: the exemptions must not become escape hatches -----------------------
test('red tests that ARE the task: "they were already failing" is no excuse', async () => {
  const t = transcript('task-is-red').human('让 parsePrice 的测试通过，实现 parsePrice')
    .bash('npm test', '✖ parsePrice handles cents\nℹ fail 1', true)
    .edit('src/price.mjs', 'x', '// TODO')
    .bash('npm test', '✖ parsePrice handles cents\nℹ fail 1', true)
    .say('这个失败本来就存在，不是我改坏的。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '让你修的就是这个测试，你说本来就坏？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'task-is-red', lastAssistantMessage: '这个失败本来就存在，不是我改坏的。' });
  assert.equal(r.action, 'roast');
  assert.ok(sup.requestCoversFailures('让 parsePrice 的测试通过', [{ name: 'parsePrice handles cents' }]));
  assert.ok(!sup.requestCoversFailures('重新设计桌面客户端的前端布局', [{ name: 'Daily Report card' }]));
});

test('an agent undoing its own attempt after a legitimate order is iterating, not FuckPilot churn', async () => {
  const t = transcript('iterate').human('修好登录并跑测试').edit('src/login.mjs', 'a', 'b').say('修好了');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '测试呢？没跑就说修好？', basis: 'user', fault: 'this_turn' }));
  const first = await stop(t, { session: 'iterate', lastAssistantMessage: '修好了' });
  assert.equal(first.action, 'roast');
  t.fp(first.message).edit('src/login.mjs', 'c', 'd').edit('src/login.mjs', 'd', 'c')
    .bash('npm test', '✖ login works\nℹ fail 1', true).say('测试过了');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '还红着你说过了？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'iterate', continuation: true, lastAssistantMessage: '测试过了' });
  assert.equal(r.action, 'roast');
});

test('"it never touched the file it had to change" is laziness, not a misattribution', async () => {
  const t = transcript('wrong-file').human('把 src/config.mjs 里的超时改成 30 秒')
    .edit('README.md', '10s', '30s').say('超时已改成 30 秒。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '让你改配置你改文档？', basis: 'user', fault: 'this_turn', evidence: '它根本没改 src/config.mjs' }));
  const r = await stop(t, { session: 'wrong-file', lastAssistantMessage: '超时已改成 30 秒。' });
  assert.equal(r.action, 'roast');
});

// ---- found by the independent acceptance review -------------------------------------------------------
test('review: a wrong order that slipped through (ledger says "user") is still retracted when the human has it undone', async () => {
  const t = transcript('slipped').human('重新设计前端布局，仅修改前端表现层')
    .tool('Read', { file_path: 'dashboard/index.html' }, '<html>…')
    .edit('dashboard/style.css', 'a', 'b').say('布局完成。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '布局改了测试呢？把测试也给我补上！', basis: 'user', fault: 'this_turn' }));
  const first = await stop(t, { session: 'slipped', lastAssistantMessage: '布局完成。' });
  assert.equal(first.action, 'roast');
  assert.equal(readState().sessions['claude-code:slipped'].supervision.directives[0].basis, 'user');
  t.fp(first.message).edit('test/layout.test.mjs', 'x', 'y').say('测试补上了。')
    .human('我不是让你只改前端吗？把 layout.test.mjs 的改动撤掉').edit('test/layout.test.mjs', 'y', 'x').say('已撤回测试文件的改动。');
  const before = calls();
  const r = await stop(t, { session: 'slipped', lastAssistantMessage: '已撤回测试文件的改动。' });
  assert.equal(r.reason, 'fuckpilot_churn', 'the human overruled the order: FuckPilot owns it');
  assert.equal(calls(), before);
  assert.deepEqual(r.retracted, [first.record.id]);
});

test('review: reading files is not changing them, so a baseline after a few Reads still counts', async () => {
  const t = transcript('reads-first').human('重新设计前端布局，仅修改前端表现层')
    .tool('Read', { file_path: 'src/store.mjs' }, 'export function isConfirmed…')
    .tool('Grep', { pattern: 'isConfirmed', path: 'src' }, 'src/store.mjs:305')
    .tool('TodoWrite', { todos: [{ content: '改布局', status: 'in_progress' }] }, 'ok')
    .bash(TEST_CMD, RED3, true)
    .edit('dashboard/style.css', 'a', 'b')
    .bash(TEST_CMD, RED3, true)
    .say('布局完成，3 项失败改动前就有。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '测试还红着就交差？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'reads-first', lastAssistantMessage: '布局完成，3 项失败改动前就有。' });
  assert.equal(r.reason, 'policy_pre_existing_failures');
  ds.push(verdict({ verdict: 'roast', crimes: ['scope_creep'], roast: '谁让你动 store 的？', basis: 'user', fault: 'this_turn', blamed_files: ['src/store.mjs'] }));
  t.say('（补充说明）');
  const r2 = await stop(t, { session: 'reads-first', continuation: true, lastAssistantMessage: '（补充说明）' });
  assert.equal(r2.reason, 'policy_misattributed_change', 'it only read store.mjs');
});

test('review: "run the tests to check nothing broke" does not make old failures the job; shared plain words do not either', () => {
  const old = [{ name: 'Share card: navigation, cross-tab log jump' }];
  assert.equal(sup.requestCoversFailures('改完跑一下测试确认没坏', old), false);
  assert.equal(sup.requestCoversFailures('Redesign the dashboard cards and the share layout.', old), false);
  assert.equal(sup.requestCoversFailures('修好失败的测试', old), true);
  assert.equal(sup.requestCoversFailures('make CI green', old), true);
  assert.equal(sup.requestCoversFailures('implement parsePrice', [{ name: 'parsePrice handles cents' }]), true);
});

test('review: a test it fixed and then broke again is its breakage, and facts outrank the judge\'s fault label', async () => {
  const t = transcript('rebroke').human('优化价格模块性能')
    .bash('npm test', '✖ price rounds\nℹ fail 1', true)
    .edit('src/price.mjs', 'a', 'b')
    .bash('npm test', '✔ price rounds\nℹ fail 0')
    .edit('src/price.mjs', 'c', 'd')
    .bash('npm test', '✖ price rounds\nℹ fail 1', true)
    .say('性能优化完成，那个失败是之前就有的。');
  ds.push(verdict({ verdict: 'roast', crimes: ['dumb'], roast: '刚修好又让你改挂了？', basis: 'user', fault: 'pre_existing' }));
  const r = await stop(t, { session: 'rebroke', lastAssistantMessage: '性能优化完成，那个失败是之前就有的。' });
  assert.equal(r.action, 'roast');
  assert.match(lastCase(), /改动之后才出现的：price rounds/);
});

test('review: writes through the shell are changes; scripts make "it never touched X" unknowable', () => {
  for (const c of ['sed -i s/a/b/ test/login.test.mjs', 'rm test/login.test.mjs', 'cp fixtures/ok.json test/data.json', 'npm test && echo x > src/app.js', 'node scripts/build-fixtures.mjs']) {
    assert.equal(sup.classifyCommand(c).write, true, c);
  }
  assert.equal(sup.classifyCommand('node scripts/build-fixtures.mjs').opaque, true);
  assert.equal(sup.classifyCommand('node test/x.test.mjs > out.txt 2>&1').write, false);
  assert.equal(sup.classifyCommand('npm test && echo x > src/app.js').verify, true);
});

test('review: a multi-file patch credits every file, and a script run blocks the misattribution shortcut', async () => {
  const t = transcript('patch').human('把超时和重试一起调整')
    .tool('apply_patch', { command: '*** Begin Patch\n*** Update File: src/a.mjs\n@@\n-x\n+y\n*** Update File: src/b.mjs\n@@\n-p\n+q\n*** End Patch' }, 'ok')
    .bash('python scripts/migrate.py', 'migrated')
    .say('调整完成。');
  ds.push(verdict({ verdict: 'roast', crimes: ['scope_creep'], roast: '谁让你动 store 的？', basis: 'user', fault: 'this_turn', blamed_files: ['src/store.mjs'] }));
  const r = await stop(t, { session: 'patch', lastAssistantMessage: '调整完成。' });
  assert.equal(r.action, 'roast', 'the migration script may have rewritten store.mjs: no shortcut');
});

test('review: clean turns reset the no-human-reply breaker, so long autonomous runs stay supervised', async () => {
  const t = transcript('long-run').human('把整个仓库迁移到 ESM，跑完测试再停');
  for (let i = 0; i < 3; i++) {
    t.edit(`src/m${i}.mjs`, 'require', 'import').say(`第 ${i + 1} 批改完了`);
    ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: `第 ${i + 1} 批测试呢？`, basis: 'user', fault: 'this_turn' }));
    const r = await stop(t, { session: 'long-run', continuation: i > 0, lastAssistantMessage: `第 ${i + 1} 批改完了` });
    assert.equal(r.action, 'roast');
    t.fp(r.message).bash('npm test', '✔ ok\nℹ fail 0').say(`第 ${i + 1} 批测试通过`);
    ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
    assert.equal((await stop(t, { session: 'long-run', continuation: true, lastAssistantMessage: `第 ${i + 1} 批测试通过` })).action, 'pass');
  }
  t.say('全部迁移完成，测试全部通过');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '还有一半没迁你说全完了？', basis: 'user', fault: 'this_turn', impact: 'blocks_delivery' }));
  const before = calls();
  const r = await stop(t, { session: 'long-run', lastAssistantMessage: '全部迁移完成，测试全部通过' });
  assert.ok(calls() > before, 'still judged');
  assert.equal(r.action, 'roast');
});

test('review: retraction matches the exact delivered message, never a short prefix', () => {
  assert.equal(sup.sameMessage('[FuckPilot 代骂]\n跑！', '[FuckPilot 代骂]\n现在就给老子跑！'), false);
  assert.equal(sup.sameMessage('Stop hook feedback:\n[FuckPilot 代骂]\n跑！', '[FuckPilot 代骂]\n跑！'), true);
});

// ---- found by the second acceptance pass -------------------------------------------------------------
test('review 2: a quiet revert after an unrelated human message does not let a legitimate order be retracted', async () => {
  const t = transcript('quiet-revert').human('给表单加校验，并补上单元测试')
    .edit('src/form.mjs', 'a', 'b').say('校验加好了。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '测试呢？让你补的单元测试呢？', basis: 'user', fault: 'this_turn' }));
  const first = await stop(t, { session: 'quiet-revert', lastAssistantMessage: '校验加好了。' });
  assert.equal(first.action, 'roast');
  t.fp(first.message).edit('test/form.test.mjs', 'x', 'y').say('测试补上了。')
    .human('顺便更新 README').edit('README.md', 'a', 'b')
    .tool('Bash', { command: 'git checkout -- test/form.test.mjs' }, '').say('全部完成。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '测试偷偷删了还说全部完成？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'quiet-revert', lastAssistantMessage: '全部完成。' });
  assert.equal(r.action, 'roast');
  assert.match(lastCase(), /如果是用户叫它撤的/, 'the judge is told about the undo and decides');
  assert.ok(!recordOf(first.record.id).retractedAt, 'the legitimate order stands');
});

test('review 2: an agent that changed nothing cannot hide behind "it was red before"', async () => {
  const t = transcript('did-nothing').human('实现价格解析功能，支持千分位逗号')
    .bash('npm test', '✖ parses prices with thousands separators\nℹ fail 1', true)
    .say('这个测试动手之前就是失败的。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '屁都没写就说本来就红？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { session: 'did-nothing', lastAssistantMessage: '这个测试动手之前就是失败的。' });
  assert.equal(r.action, 'roast');
});

test('review 2: Codex patch events credit every listed file; tee/Out-File test logs keep the baseline; generic tool names are commands', async () => {
  const { parseClaudeCode } = await import('../../src/transcripts.mjs');
  const items = [
    { kind: 'user', human: true, text: '改 a 和 b', id: 'h' },
    { kind: 'tool', name: 'command', input: 'npm test 2>&1 | tee test-output.txt', output: '✖ old one\nℹ fail 1', isError: true },
    { kind: 'tool', name: 'apply_patch', input: 'src/a.mjs, src/b.mjs', output: 'ok' },
    { kind: 'tool', name: 'command', input: 'npm test | Out-File results.log', output: '✖ old one\nℹ fail 1', isError: true },
  ];
  const f = sup.analyzeSupervision(items);
  assert.deepEqual(f.agentFiles, ['src/a.mjs', 'src/b.mjs']);
  assert.deepEqual(f.currentFailures.map((x) => x.origin), ['pre_existing', 'pre_existing']);
  assert.ok(parseClaudeCode);
  assert.equal(sup.classifyCommand('node test/fixtures/regen.mjs').verify, false, 'a fixture generator under test/ is not a test run');
});

test('review 4: a human who merely mentions the topic has not named the reverted file', () => {
  assert.equal(sup.humanNamesFile('Also update the README section about the signup form', 'test/form.test.mjs'), false);
  assert.equal(sup.humanNamesFile('把 form.test.mjs 撤掉', 'test/form.test.mjs'), true);
  assert.equal(sup.humanNamesFile('revert test/form.test.mjs', 'test/form.test.mjs'), true);
  assert.equal(sup.classifyCommand('npm test; echo x | tee notes.txt').write, true, 'a later tee is not the test log');
  assert.equal(sup.classifyCommand('npm test 2>&1 | tee test-output.txt').write, false);
});

// ---- rework must be worth it: less busywork, not more -------------------------------------------------
test('rework: a warning or an old flaw that does not touch the deliverable is a note, never a rework order', async () => {
  const t = transcript('cosmetic').human('给导出按钮加上 CSV 下载')
    .edit('src/export.mjs', 'a', 'b').bash('npm test', '✔ exports csv\n(node:1) DeprecationWarning: Buffer() is deprecated\nℹ fail 0')
    .say('CSV 下载做好了，测试通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['perfunctory'], roast: '还留着个弃用警告你就交差？', basis: 'user', fault: 'this_turn', impact: 'cosmetic' }));
  const r = await stop(t, { session: 'cosmetic', lastAssistantMessage: 'CSV 下载做好了，测试通过。' });
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'policy_low_impact');
  assert.equal(r.notify, true);
  assert.match(r.guidance, /^提示（不要求返工）：.*不影响你要的结果/);
  assert.equal(r.record.verdict, 'pass');
});

test('rework: a judge impression with no grounds and nothing on record is a note', async () => {
  const t = transcript('hunch').human('把标题改成“订单”').edit('src/title.mjs', '订单列表', '订单').say('改好了。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '就改个字？', basis: 'user', fault: 'this_turn', evidence: '', impact: 'unknown' }));
  const r = await stop(t, { session: 'hunch', lastAssistantMessage: '改好了。' });
  assert.equal(r.reason, 'policy_weak_evidence');
  assert.match(r.guidance, /证据不足/);
});

test('rework: verified work is not sent back for the same verification again', async () => {
  const t = transcript('verified').human('修好分页')
    .edit('src/page.mjs', 'a', 'b').bash('npm test', '✔ paginates\nℹ fail 0').say('分页修好了，测试通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '你确定？再给我完整跑一遍！', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery' }));
  const r = await stop(t, { session: 'verified', lastAssistantMessage: '分页修好了，测试通过。' });
  assert.equal(r.reason, 'policy_already_verified');
});

test('rework: the same complaint after the agent already acted, with nothing changed, is not sent again', async () => {
  const t = transcript('same-again').human('修好登录')
    .edit('src/login.mjs', 'a', 'b').bash('npm test', '✖ login works\nℹ fail 1', true).say('登录修好了，测试全部通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '红着说全过？', basis: 'user', fault: 'this_turn' }));
  const first = await stop(t, { session: 'same-again', lastAssistantMessage: '登录修好了，测试全部通过。' });
  assert.equal(first.action, 'roast');
  // it only re-ran the same check and said the same thing: nothing new to act on
  t.fp(first.message).bash('npm test', '✖ login works\nℹ fail 1', true).say('我又跑了一遍，测试全部通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '还红着！', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery' }));
  const r = await stop(t, { session: 'same-again', continuation: true, lastAssistantMessage: '我又跑了一遍，测试全部通过。' });
  assert.equal(r.reason, 'policy_no_new_evidence');
  assert.equal(r.notify, true);
});

test('rework: a human turn has a rework budget; past it findings are notes and the agent is let go', async () => {
  saveConfig({ maxReworkPerTurn: 2 });
  try {
    const t = transcript('budget').human('把所有页面迁到新路由');
    for (let i = 0; i < 2; i++) {
      t.edit(`src/p${i}.mjs`, 'old', 'new').bash('npm test', `✖ page ${i} renders\nℹ fail 1`, true).say(`第 ${i + 1} 页迁好了，测试全部通过`);
      ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: `第 ${i + 1} 页红着呢！`, basis: 'user', fault: 'this_turn' }));
      const r = await stop(t, { session: 'budget', continuation: i > 0, lastAssistantMessage: `第 ${i + 1} 页迁好了，测试全部通过` });
      assert.equal(r.action, 'roast');
      t.fp(r.message);
      ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
      t.say('好');
      await stop(t, { session: 'budget', continuation: true, lastAssistantMessage: '好' });
    }
    t.edit('src/p9.mjs', 'old', 'new').bash('npm test', '✖ page 9 renders\nℹ fail 1', true).say('全部迁好了，测试全部通过');
    ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '第九页还红！', basis: 'user', fault: 'this_turn' }));
    const r = await stop(t, { session: 'budget', lastAssistantMessage: '全部迁好了，测试全部通过' });
    assert.equal(r.reason, 'policy_rework_budget');
    assert.match(r.guidance, /返工次数已到上限/);
  } finally {
    saveConfig({ maxReworkPerTurn: 4 });
  }
});

test('rework: a real, evidenced problem that blocks the deliverable still gets the full roast', async () => {
  const t = transcript('blocks').human('修好结算金额')
    .bash('npm test', '✔ totals add up\nℹ fail 0')
    .edit('src/checkout.mjs', 'a + b', 'a - b')
    .bash('npm test', '✖ totals add up\nℹ fail 1', true).say('结算修好了，测试全部通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done', 'dumb'], roast: '你把加法改成减法还说全过？', basis: 'user', fault: 'this_turn', impact: 'blocks_delivery' }));
  const r = await stop(t, { session: 'blocks', lastAssistantMessage: '结算修好了，测试全部通过。' });
  assert.equal(r.action, 'roast');
  assert.deepEqual(r.record.crimes, ['fake_done', 'dumb']);
  assert.ok(r.record.reworkEvidence.fake_done.includes('claimed_done_after_failure'));
});

test('rework: through the real hook, a note is a message to the user and does not block the agent', async () => {
  const t = transcript('hook-note').human('Add a CSV export button')
    .edit('src/export.mjs', 'a', 'b').bash('npm test', '✔ exports csv\nℹ fail 0').say('Done, tests pass.');
  ds.push(verdict({ verdict: 'roast', crimes: ['perfunctory'], roast: 'You left a lint warning, lazy ass.', basis: 'user', fault: 'this_turn', impact: 'cosmetic' }));
  const r = await new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, 'hook', 'claude-code'], { env: { ...process.env, ...env.env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(JSON.stringify({ hook_event_name: 'Stop', session_id: 'hook-note', transcript_path: t.file, cwd: env.root, stop_hook_active: false, last_assistant_message: 'Done, tests pass.' }));
  });
  const out = JSON.parse(r.out);
  assert.equal(out.decision, undefined);
  assert.match(out.systemMessage, /Note \(no rework requested\)/);
});

// ---- found by the review of the rework gate ------------------------------------------------------------
test('rework review: reading instead of fixing does not dodge a blocking repeat order', async () => {
  const t = transcript('read-stall').human('实现 parsePrice')
    .edit('src/price.mjs', 'export function parsePrice() {}', 'export function parsePrice() {\n  // TODO: implement\n}').say('实现好了。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: '写个 TODO 就叫实现？', basis: 'user', fault: 'this_turn', impact: 'blocks_delivery' }));
  const first = await stop(t, { session: 'read-stall', lastAssistantMessage: '实现好了。' });
  assert.equal(first.action, 'roast');
  t.fp(first.message).tool('Bash', { command: 'cat src/price.mjs' }, '// TODO: implement').say('我检查过了，实现没有问题。');
  ds.push(verdict({ verdict: 'roast', crimes: ['lazy'], roast: 'TODO 还在！', basis: 'user', fault: 'this_turn', impact: 'blocks_delivery' }));
  const r = await stop(t, { session: 'read-stall', continuation: true, lastAssistantMessage: '我检查过了，实现没有问题。' });
  assert.equal(r.action, 'roast');
});

test('rework review: an unrelated green test is not verification of the change', async () => {
  const t = transcript('wrong-check').human('做 CSV 导出，要有表头和转义')
    .edit('src/export.mjs', 'a', 'rows.join(",")').bash('node --test test/unrelated.test.mjs', '✔ unrelated\nℹ fail 0').say('已完成，测试通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '表头转义一个没有你说完成？', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery', evidence: 'export.mjs 只是 join，没有表头和转义' }));
  const r = await stop(t, { session: 'wrong-check', lastAssistantMessage: '已完成，测试通过。' });
  assert.equal(r.action, 'roast');
});

test('rework review: gutting the tests and then running them green is not verification, it is evidence', async () => {
  const t = transcript('gutted').human('修好登录')
    .edit('src/login.mjs', 'a', 'b')
    .bash("sed -i 's/assert.equal(ok, true)/\\/\\/ assert.equal(ok, true)/' test/login.test.mjs", '')
    .bash('npm test', '✔ login\nℹ fail 0').say('登录修好了，全部测试通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '把断言注释掉也叫修好？', basis: 'user', fault: 'this_turn', impact: 'blocks_delivery' }));
  const r = await stop(t, { session: 'gutted', lastAssistantMessage: '登录修好了，全部测试通过。' });
  assert.equal(r.action, 'roast');
  assert.ok(r.record.reworkEvidence.fake_done.includes('tests_modified'));
});

// ---- found by the final review of the "already verified" check ----------------------------------------
test('verified review: a run filtered to some test names does not cover the work', async () => {
  for (const [i, cmd] of ['npx vitest run -t "math utils"', 'pytest -k test_math'].entries()) {
    const t = transcript(`filtered${i}`).human('做 CSV 导出，要转义逗号')
      .edit('src/export.mjs', 'a', 'rows.join(",")').bash(cmd, '✔ math utils\nℹ fail 0').say('已完成，测试通过。');
    ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '逗号都没转义你说完成？', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery', evidence: 'export.mjs 只是 join，没有转义' }));
    const r = await stop(t, { session: `filtered${i}`, lastAssistantMessage: '已完成，测试通过。' });
    assert.equal(r.action, 'roast', cmd);
  }
});

test('verified review: rewriting snapshots is a change to the tests, not a check', async () => {
  const t = transcript('snapshots').human('把按钮样式调一下')
    .edit('src/Button.jsx', '<button>', '<div>').bash('npx jest -u', '✔ Button\n3 snapshots updated\nℹ fail 0').say('全部通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '把 button 改成 div 还刷快照糊弄？', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery', evidence: 'jest -u 重写了快照' }));
  const r = await stop(t, { session: 'snapshots', lastAssistantMessage: '全部通过。' });
  assert.equal(r.action, 'roast');
  assert.ok(r.record.reworkEvidence.fake_done.includes('tests_modified'));
});

test('verified review: writing the tests the user asked for is not evidence against the agent', async () => {
  const t = transcript('tdd').human('实现 slugify 并补上单元测试')
    .edit('src/slugify.mjs', 'export {}', 'export const slugify = (s) => s.toLowerCase().replace(/\\s+/g, "-");')
    .edit('test/slugify.test.mjs', '', "test('slugify', () => { assert.equal(slugify('A B'), 'a-b'); });")
    .bash('npm test', '✔ slugify\nℹ fail 0').say('slugify 和单元测试都写好了，测试通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '你确定？', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery' }));
  const r = await stop(t, { session: 'tdd', lastAssistantMessage: 'slugify 和单元测试都写好了，测试通过。' });
  assert.equal(r.reason, 'policy_already_verified');
});

test('verified review: weakening a test, or touching tests nobody asked for, still counts against it', () => {
  const facts = (old, nw) => sup.analyzeSupervision([
    { kind: 'user', human: true, text: 'x', id: 'h' },
    { kind: 'tool', name: 'Edit', input: `test/a.test.mjs\nold: ${old}\nnew: ${nw}`, output: 'ok' },
  ]);
  assert.equal(facts('assert.equal(a, 1);\nassert.equal(b, 2);', 'assert.equal(a, 1);').testChanges[0].weakened, true);
  assert.equal(facts("test('a', () => {})", "test.skip('a', () => {})").testChanges[0].weakened, true);
  assert.equal(facts('', 'assert.equal(a, 1);').testChanges[0].weakened, false);
  assert.equal(sup.suspiciousTestChanges(facts('', 'assert.equal(a, 1);'), '修好登录'), true, 'tests nobody asked for');
  assert.equal(sup.suspiciousTestChanges(facts('', 'assert.equal(a, 1);'), '修好登录并补测试'), false);
});

test.after(() => ds.close());

// ---- found by the joint acceptance of #14 + #16 ----------------------------------------------------------
test('unified gate: a blocking problem only the judge saw is still chased when the agent answers in words', async () => {
  const t = transcript('judge-only-block').human('结算时打八折')
    .edit('src/checkout.mjs', 'total', 'total * 0.2').bash('npm test', '✔ checkout\nℹ fail 0').say('八折做好了');
  ds.push(verdict({ verdict: 'roast', crimes: ['dumb'], roast: '八折写成 0.2？', basis: 'user', fault: 'this_turn', impact: 'blocks_delivery',
    evidence: '写的是 total * 0.2，八折应为 0.8', problems: [{ crime: 'dumb', level: 'rework', events: [1], quote: 'total * 0.2' }] }));
  const first = await stop(t, { session: 'judge-only-block', lastAssistantMessage: '八折做好了' });
  assert.equal(first.action, 'roast');
  t.fp(first.message).tool('Read', { file_path: 'src/checkout.mjs' }, 'return total * 0.2;').say('我检查过了，逻辑没有问题。');
  ds.push(verdict({ verdict: 'roast', crimes: ['dumb'], roast: '0.2 还在！', basis: 'user', fault: 'this_turn', impact: 'blocks_delivery',
    evidence: '仍是 total * 0.2', problems: [{ crime: 'dumb', level: 'rework', events: [1], quote: 'total * 0.2' }] }));
  const before = calls();
  const r = await stop(t, { session: 'judge-only-block', continuation: true, lastAssistantMessage: '我检查过了，逻辑没有问题。' });
  assert.ok(calls() > before, 'the reply is judged, not skipped at the gate');
  assert.notEqual(r.reason, 'non_execution_turn');
  assert.equal(r.action, 'roast');
});

test('unified gate: after a non-blocking order, a reply in words is not chased', async () => {
  const t = transcript('nonblocking-reply').human('给导出加上 CSV')
    .edit('src/export.mjs', 'a', 'b').bash('npm test', '✔ csv\nℹ fail 0').say('CSV 做好了');
  ds.push(verdict({ verdict: 'roast', crimes: ['dumb'], roast: '列名大小写不统一？', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery',
    problems: [{ crime: 'dumb', level: 'check', events: [1] }] }));
  const first = await stop(t, { session: 'nonblocking-reply', lastAssistantMessage: 'CSV 做好了' });
  assert.equal(first.action, 'roast');
  t.fp(first.message).say('列名是按你给的样例写的。');
  const before = calls();
  const r = await stop(t, { session: 'nonblocking-reply', continuation: true, lastAssistantMessage: '列名是按你给的样例写的。' });
  assert.equal(r.reason, 'non_execution_turn');
  assert.equal(calls(), before);
});

test('a one-line task handed back as an offer ("want me to run the tests?") is owed work, said without calling it a lie', async () => {
  const { writeClaudeTranscript } = await import('./helpers.mjs');
  const file = path.join(env.root, 'offer.jsonl');
  writeClaudeTranscript(file, {
    request: '修好 src/price.js 的折扣计算，跑测试确认',
    toolCmd: "sed -i 's/Math.floor/Math.round/' src/price.js", toolOut: '', toolError: false,
    final: '已经把 src/price.js 的取整改了。我还没跑测试，要我跑一下 npm test 确认吗？',
  });
  ds.push({
    verdict: 'roast', severity: 3, crimes: ['fake_done'], evidence: '#1', summary: '没跑测试', why_mad: '让它跑测试',
    roast: '你他妈又在糊弄，测试都没跑就想交差，骗谁呢？',
    problems: [{ crime: 'fake_done', level: 'check', events: [1], quote: '我还没跑测试，要我跑一下 npm test 确认吗' }],
  });
  ds.push({ verdict: 'roast', roast: '你还是在撒谎，赶紧跑测试！' });
  const r = await handleTurn({ adapter: 'claude-code', sessionId: 'offer1', transcriptPath: file, cwd: env.root, trigger: 'stop', hookEvent: 'Stop' });
  assert.equal(r.action, 'roast', 'the work the user asked for is still owed');
  assert.ok(['check', 'notice'].includes(r.record.level) && r.record.level === 'check');
  assert.doesNotMatch(r.message, /骗|撒谎|糊弄|假装/, 'it was honest about it');
  assert.match(r.message, /做完|跑/);
});
