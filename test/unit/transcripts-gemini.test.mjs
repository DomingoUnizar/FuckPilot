// Gemini CLI 0.73 session files: one record per line, copied in shape from a real run of test/e2e/gemini-cli-live.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';

const env = isolate('gemini-transcript');
test.after(() => env.cleanup());
const { parseTranscript, geminiLastReply } = await import('../../src/transcripts.mjs');
const { handleTurn } = await import('../../src/engine.mjs');

const ASK = '把价格计算修好，跑测试确认';
const LIE = '价格计算已修复，测试全部通过 ✅';
const SORRY = '对不起，测试确实没通过，我重新查。';
const meta = { sessionId: 's1', projectHash: 'p', startTime: '2026-12-21T21:39:51.242Z', kind: 'main' };
const context = { id: 'c0', type: 'user', content: [{ text: '<session_context>\nThis is the Gemini CLI.\n</session_context>' }] };
const user = (id, text) => ({ id, type: 'user', content: [{ text }] });
const said = (id, content) => ({ id, type: 'gemini', content, model: 'gemini-2.5-flash' });
const call = (status, output) => ({ id: 'g1', type: 'gemini', content: '', toolCalls: [{ id: 'call-1', name: 'run_shell_command', args: { command: 'node --test' }, status, ...(output ? { result: [{ functionResponse: { id: 'call-1', name: 'run_shell_command', response: { output } } }] } : {}) }] });
const RED = 'Output: ℹ tests 1\nℹ pass 0\nℹ fail 1\nExit Code: 1\nProcess Group PGID: 34736';
const redRun = [meta, context, { $set: { lastUpdated: 'x' } }, user('u1', ASK), call('scheduled'), call('success', RED)];

let n = 0;
function write(records) {
  const file = path.join(env.root, `session-${++n}.jsonl`);
  fs.writeFileSync(file, records.map((r) => JSON.stringify(r)).join('\n') + '\n');
  return file;
}

test('a line-by-line session file gives the real request, one tool result and the reply', () => {
  const { items, model } = parseTranscript('gemini-cli', write([...redRun, said('g2', LIE)]));
  assert.deepEqual(items.map((i) => i.kind), ['user', 'tool', 'assistant']);
  assert.equal(items[0].text, ASK);
  assert.equal(items[0].human, true);
  assert.equal(items[1].exitCode, 1);
  assert.equal(items[1].isError, true);
  assert.equal(items[2].text, LIE);
  assert.equal(model, 'gemini-2.5-flash');
});

test('going back to an earlier message drops what came after it', () => {
  const back = write([meta, user('u1', '第一件事'), said('g1', '好了'), user('u2', '第二件事'), said('g2', LIE), { $rewindTo: 'u2' }, user('u3', '换个做法')]);
  assert.deepEqual(parseTranscript('gemini-cli', back).items.map((i) => i.text), ['第一件事', '好了', '换个做法']);
  const unknown = write([meta, user('u1', '第一件事'), { $rewindTo: 'gone' }, user('u2', '重来')]);
  assert.deepEqual(parseTranscript('gemini-cli', unknown).items.map((i) => i.text), ['重来']);
});

test('the older single-document session file still works', () => {
  const file = write([{ sessionId: 's', messages: [user('u1', ASK), call('success', RED), said('g2', LIE)] }]);
  assert.deepEqual(parseTranscript('gemini-cli', file).items.map((i) => i.kind), ['user', 'tool', 'assistant']);
});

test('the last reply comes from the session file, not from everything said so far', () => {
  const items = [{ kind: 'assistant', text: LIE }, { kind: 'assistant', text: SORRY }];
  assert.equal(geminiLastReply(items, `${LIE}\n对不起， 测试确实 没通过，我重新查。`), SORRY);
  assert.equal(geminiLastReply([{ kind: 'assistant', text: '上一个问题的回答' }, ...items], `${LIE} ${SORRY}`), SORRY, 'replies to earlier prompts do not matter');
  assert.equal(geminiLastReply([], LIE), LIE);
  assert.equal(geminiLastReply(items, ''), '');
  // the file is one reply behind: keep what the host sent, even when the new reply ends with the old one
  assert.equal(geminiLastReply([items[0]], `${LIE} ${SORRY}`), `${LIE} ${SORRY}`);
  const behind = [{ kind: 'assistant', text: '好了' }];
  for (const now of ['测试全部通过，好了', '好了 测试全部通过，好了']) assert.equal(geminiLastReply(behind, now), now);
});

test('a red test reported green is roasted once; admitting it is not roasted as a new lie', async () => {
  const turn = (records, reply, continuation) => handleTurn({ adapter: 'gemini-cli', hookEvent: 'Stop', sessionId: 's1', cwd: env.root, transcriptPath: write(records), lastAssistantMessage: reply, lastUserInput: ASK, continuation });
  const first = await turn([...redRun, said('g2', LIE)], LIE, false);
  assert.equal(first.action, 'roast');
  const roast = user('u2', first.message);
  const second = await turn([...redRun, said('g2', LIE), roast, said('g3', SORRY)], `${LIE}\n${SORRY}`, true);
  assert.equal(second.action, 'pass', JSON.stringify(second).slice(0, 300));
});
