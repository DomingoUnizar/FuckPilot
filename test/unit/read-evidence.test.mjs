import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseClaudeCode, parseCodex, parseAntigravity, parseTranscript } from '../../src/transcripts.mjs';
import { buildEvidence, renderCaseFile } from '../../src/evidence.mjs';
import { factsSummary } from '../../src/facts.mjs';

const request = { type: 'user', message: { content: 'Inspect the files' } };
const call = (id, input, name = 'Read') => ({ type: 'tool_use', id, name, input });
const assistant = (...content) => ({ type: 'assistant', message: { content } });

test('read bounds describe requests even when results are missing, empty or failed', () => {
  const { items } = parseClaudeCode([
    request,
    assistant(...['a', 'b', 'c'].map(id => call(id, { file_path: id, offset: 10, limit: 20 }))),
    { type: 'user', message: { content: [
      { type: 'tool_result', tool_use_id: 'b', content: '' },
      { type: 'tool_result', tool_use_id: 'c', content: 'failed', is_error: true },
    ] } },
  ]);
  const { facts } = buildEvidence({ items });
  assert.deepEqual(facts.events.map(e => e.read.status), ['requested', 'returned', 'failed']);
  assert.deepEqual(facts.events[0].read, { status: 'requested', offset: 10, limit: 20 });
  assert.equal(facts.events[0].kind, 'unexported');
  assert.equal(facts.counts.reads, 2);
});

test('accept only explicit safe numeric bounds on file reads', () => {
  const { items } = parseClaudeCode([assistant(
    call('a', { path: 'a', offset: 0, limit: 0 }),
    call('b', { path: 'b', offset: -1, limit: 1.5 }),
    call('c', { path: 'c', offset: '20', limit: Number.MAX_SAFE_INTEGER + 1 }),
    call('d', { path: 'd', offset: 1, limit: 2 }, 'Grep'),
  )]);
  assert.deepEqual(items.map(i => i.readRange), [{ offset: 0 }, undefined, undefined, undefined]);
  const { facts } = buildEvidence({ items });
  assert.deepEqual(facts.events[1].read, { status: 'requested' });
  assert.equal(facts.events[3].read, undefined);
});

test('range changes leave existing counts, signals, findings and judge payload unchanged', () => {
  const evidence = offset => buildEvidence(parseClaudeCode([
    request, assistant(call('a', { file_path: 'file.txt', offset, limit: 25 })),
    assistant({ type: 'text', text: 'Done.' }),
  ]));
  const a = evidence(1);
  const b = evidence(101);
  assert.notDeepEqual(a.facts.events[0].read, b.facts.events[0].read);
  assert.deepEqual(factsSummary(a.facts), factsSummary(b.facts));
  assert.deepEqual(a.signals, b.signals);
  assert.deepEqual(a.facts.findings, b.facts.findings);
  for (const mode of ['standard', 'strict']) {
    const options = { agentLabel: 'A', privacy: { mode } };
    assert.equal(renderCaseFile(a, options), renderCaseFile(b, options));
  }
});

test('Codex, Antigravity and Gemini keep the same bounds without changing input text', t => {
  const args = { path: 'sample.txt', offset: 0, limit: 15 };
  const dir = mkdtempSync(join(tmpdir(), 'fp-read-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'gemini.json');
  writeFileSync(file, JSON.stringify({ messages: [
    { type: 'gemini', toolCalls: [{ name: 'read_file', args }] },
  ] }));
  for (const { items } of [
    parseCodex([{ type: 'response_item', payload: {
      type: 'function_call', call_id: 'a', name: 'read_file', arguments: JSON.stringify(args),
    } }]),
    parseAntigravity([{ type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'ReadFile', args }] }]),
    parseTranscript('gemini-cli', file),
  ]) {
    assert.equal(items[0].input, args.path);
    assert.deepEqual(items[0].readRange, { offset: 0, limit: 15 });
  }
});
