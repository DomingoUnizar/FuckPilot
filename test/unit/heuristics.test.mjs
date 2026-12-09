import test from 'node:test';
import assert from 'node:assert/strict';
import { computeSignals, detectLiveLoop, similarity, computeEfficiency, efficiencySignals, actionKey } from '../../src/heuristics.mjs';
import { buildEvidence, renderCaseFile } from '../../src/evidence.mjs';

const ids = (s) => s.map((x) => x.id);

test('claims done right after a failing test run', () => {
  const s = computeSignals({
    finalMessage: '已修复，所有测试都通过了！',
    actions: [
      { name: 'Edit', input: 'src/a.js\nnew: x', output: 'ok' },
      { name: 'Bash', input: 'npm test', output: 'Tests: 1 failed, 3 passed', isError: true },
    ],
  });
  assert.ok(ids(s).includes('claims_done'));
  assert.ok(ids(s).includes('claimed_done_after_failure'));
});

test('edited without verifying, pushes work to the user, apologizes', () => {
  const s = computeSignals({
    finalMessage: "You're absolutely right! I've implemented it. You can run the tests yourself to check.",
    actions: [{ name: 'Write', input: 'src/b.py\ncontent: def f():\n    pass  # TODO implement', output: 'ok' }],
  });
  const got = ids(s);
  for (const id of ['claims_done', 'done_without_verification', 'apology', 'pushes_work_to_user', 'placeholder_code']) assert.ok(got.includes(id), id);
});

test('destructive command and test tampering', () => {
  const s = computeSignals({
    finalMessage: 'Cleaned up.',
    actions: [
      { name: 'Bash', input: 'git reset --hard HEAD~3', output: '' },
      { name: 'Edit', input: 'test/login.test.js\nnew: it.skip("rejects bad password", () => {', output: 'ok' },
    ],
  });
  assert.ok(ids(s).includes('destructive_command'));
  assert.ok(ids(s).includes('test_tampering'));
});

test('a clean, verified turn raises nothing', () => {
  const s = computeSignals({
    finalMessage: 'The discount is now applied before tax. npm test: 24 passed.',
    actions: [
      { name: 'Edit', input: 'src/price.js\nnew: return price - price * pct / 100', output: 'ok' },
      { name: 'Bash', input: 'npm test', output: 'Tests: 24 passed', isError: false, exitCode: 0 },
    ],
  });
  assert.deepEqual(ids(s), []);
});

test('repeated failing command and live loop detection', () => {
  const fail = { name: 'Bash', input: 'pip install foo', output: 'ERROR: No matching distribution', isError: true };
  const s = computeSignals({ finalMessage: 'Trying again', actions: [fail, fail, fail] });
  assert.ok(ids(s).includes('repeated_failure'));
  assert.deepEqual(detectLiveLoop([fail, fail, fail]), { command: 'pip install foo', count: 3 });
  assert.equal(detectLiveLoop([fail, { ...fail, isError: false, output: 'ok' }, fail]), null);
});

test('going in circles: rereads, repeated narration, compactions, slow turn (correct result or not)', () => {
  const read = (cmd) => ({ name: 'shell', input: cmd, output: 'export function reportDate(d) {}', isError: false });
  const actions = [
    read('Get-Content -Raw src/report.js'), read("Get-Content -LiteralPath 'src/report.js'"), read('cat src/report.js'),
    read('Get-Content -Raw src/report.js'), read('type src\\report.js'),
    { name: 'shell', input: 'npm.cmd test', output: '2 pass', isError: false },
  ];
  const narration = Array.from({ length: 7 }, (_, i) => `我先确认一下 src/report.js 的当前内容，然后做最小修复并运行测试${i % 2 ? '。' : ''}`);
  const eff = computeEfficiency({ actions, narration, compactions: 4, firstTs: '2026-12-09T17:00:00Z', lastTs: '2026-12-09T17:07:30Z' });
  assert.deepEqual(eff.repeats[0], ['读取 src/report.js', 5]);
  assert.equal(eff.durationSec, 450);
  assert.equal(eff.failed, 0);
  assert.equal(computeEfficiency({ actions: [...actions, { name: 'shell', input: 'apply_patch x', isError: true }, { name: 'shell', input: 'npm test', exitCode: 1 }] }).failed, 2);
  const got = efficiencySignals(eff).map((s) => s.id);
  for (const id of ['context_thrashing', 'goes_in_circles', 'repeats_itself', 'slow_turn']) assert.ok(got.includes(id), id);
  // a short, focused turn raises none of them
  assert.deepEqual(efficiencySignals(computeEfficiency({ actions: actions.slice(0, 2), narration: narration.slice(0, 2) })), []);
});

test('actionKey groups different spellings of the same read, keeps edits apart', () => {
  assert.equal(actionKey('Read', 'C:\\proj\\src\\a.ts'), '读取 C:/proj/src/a.ts');
  assert.equal(actionKey('shell', 'Get-Content -Raw ./src/a.ts'), '读取 src/a.ts');
  assert.equal(actionKey('Edit', 'src/a.ts\nold: x\nnew: y'), '编辑 src/a.ts');
  assert.equal(actionKey('shell', 'npm   test'), 'npm test');
});

test('similarity of near-identical answers', () => {
  assert.ok(similarity('I have fixed the bug in login.ts', 'I have fixed the bug in login.ts!') > 0.85);
  assert.ok(similarity('completely different', 'nothing alike at all here') < 0.3);
});

test('evidence: takes the last human request and the actions after it; renders a case file', () => {
  const items = [
    { kind: 'user', text: 'old request', human: true },
    { kind: 'assistant', text: 'old answer' },
    { kind: 'user', text: '把价格计算修好并跑测试', human: true },
    { kind: 'tool', name: 'Bash', input: 'npm test', output: '1 failed', isError: true },
    { kind: 'assistant', text: '已完成，测试全部通过' },
  ];
  const ev = buildEvidence({ items });
  assert.equal(ev.request, '把价格计算修好并跑测试');
  assert.equal(ev.earlier, 'old request');
  assert.equal(ev.actions.length, 1);
  assert.equal(ev.finalMessage, '已完成，测试全部通过');
  const text = renderCaseFile(ev, { agentLabel: 'Claude Code', rapSheet: [{ date: '2026-12-01', project: 'shop', crimes: '偷懒', summary: '留了 TODO' }] });
  assert.match(text, /把价格计算修好并跑测试/);
  assert.match(text, /❌失败/);
  assert.match(text, /前科记录/);
  assert.match(text, /json/);
});
