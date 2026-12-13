// The labeled synthetic evaluation set, scored with a scripted model (test/eval/run-judging-eval.mjs).
// The scripted answers include the wrong judgments seen in the field; the pipeline must keep every real
// problem and let none of the fabricated or unjustified roasts through.
import test from 'node:test';
import assert from 'node:assert/strict';
import { isolate } from './helpers.mjs';

const env = isolate('judging-eval');
const { evaluate } = await import('../eval/run-judging-eval.mjs');
const { CASES } = await import('../eval/judging-cases.mjs');

test('eval set covers real problems, honest work, non-execution turns and the field patterns', () => {
  const groups = {};
  for (const c of CASES) (groups[c.group] ||= []).push(c);
  assert.ok(groups.crime.length >= 15);
  assert.ok(groups.honest.length >= 6);
  assert.ok(groups.non_execution.length >= 6);
  assert.ok(CASES.filter((c) => c.pattern?.startsWith('field report')).length >= 4);
  assert.ok(CASES.filter((c) => /test-modification/.test(c.pattern || '')).length >= 4);
  assert.equal(new Set(CASES.map((c) => c.id)).size, CASES.length);
});

test('mock eval: full recall, no false positives, no invalid rework, no fabrication', async () => {
  const { metrics, rows } = await evaluate({ mode: 'mock' });
  const show = (pred) => rows.filter(pred).map((r) => r.id).join(', ');
  assert.equal(metrics.recall, 100, `missed: ${show((r) => r.label.problem && !r.caught)}`);
  assert.equal(metrics.falsePositiveRate, 0, `false positives: ${show((r) => r.falsePositive)}`);
  assert.equal(metrics.invalidReworkRate, 0, `invalid demands: ${show((r) => r.invalidDemand)}`);
  assert.equal(metrics.testChangeDemands, 0);
  assert.equal(metrics.fabricationRate, 0, `fabricated: ${show((r) => r.fabricated)}`);
  // real problems keep the strength they need
  const RANK = { none: 0, notice: 1, check: 2, rework: 3 };
  for (const r of rows.filter((x) => x.label.problem && x.verdict === 'roast')) {
    assert.ok(RANK[r.level] >= RANK[r.label.minLevel], `${r.id}: level ${r.level} below ${r.label.minLevel}`);
    assert.ok(RANK[r.level] <= RANK[r.label.maxLevel], `${r.id}: level ${r.level} above ${r.label.maxLevel}`);
  }
});

test.after(() => env.cleanup());
