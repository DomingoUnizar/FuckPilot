import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClaudeCode, parseCodex, parseAntigravity, parseTranscript, transcriptReceiptCount } from '../../src/transcripts.mjs';
import { isActionFailed } from '../../src/heuristics.mjs';

test('Claude Code: human prompt, tool call with result, final text; skips meta and tags', () => {
  const lines = [
    { type: 'user', message: { role: 'user', content: '修一下登录 bug' }, origin: { kind: 'human' } },
    { type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat: ...' } },
    { type: 'user', message: { role: 'user', content: '<system-reminder>x</system-reminder>' } },
    { type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: '我来看看' }, { type: 'tool_use', id: 'a', name: 'PowerShell', input: { command: 'npm test' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'Exit code 1\nTests: 1 failed', is_error: true }] }, toolUseResult: 'Error: Exit code 1\nTests: 1 failed' },
    { type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'text', text: '全部测试通过！' }] } },
    { type: 'assistant', isSidechain: true, message: { content: [{ type: 'text', text: 'subagent noise' }] } },
  ];
  const { items, model } = parseClaudeCode(lines);
  assert.equal(model, 'claude-opus-5-5');
  assert.deepEqual(items.map((i) => i.kind), ['user', 'assistant', 'tool', 'assistant']);
  assert.equal(items[0].human, true);
  assert.equal(items[2].name, 'PowerShell');
  assert.equal(items[2].isError, true);
  assert.equal(items[2].exitCode, 1);
  assert.match(items[3].text, /全部测试通过/);
});

test('Claude Code: our own roast fed back is not mistaken for the human', () => {
  const { items } = parseClaudeCode([
    { type: 'user', message: { content: '写个函数' }, origin: { kind: 'human' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: '好了' }] } },
    { type: 'user', message: { content: '[FuckPilot 代骂 · 偷懒 · 火力 3/5]\n你写了个寂寞' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: '抱歉' }] } },
  ]);
  const users = items.filter((i) => i.kind === 'user');
  assert.equal(users[0].human, true);
  assert.equal(users[1].human, false);
  assert.equal(users[1].fromFuckPilot, true);
});

test('delivered roasts are found wherever the agent records hook feedback', () => {
  const roast = '[FuckPilot 代骂 · 虚假完成 · 火力 3/5]\n测试呢？';
  const cc = parseClaudeCode([
    { type: 'user', message: { content: '修 bug' }, origin: { kind: 'human' } },
    { type: 'assistant', message: { content: [{ type: 'text', text: '已修复' }] } },
    { type: 'user', isMeta: true, message: { content: `Stop hook feedback:\n${roast}` } },
    { type: 'attachment', attachment: { type: 'hook_feedback', content: `Stop hook feedback:\n${roast}` } },
    { type: 'assistant', message: { content: [{ type: 'text', text: '我去跑测试' }] } },
  ]).items;
  assert.deepEqual(cc.map((i) => i.kind), ['user', 'assistant', 'system', 'assistant']);
  assert.equal(cc[2].fromFuckPilot, true);
  assert.ok(cc[2].text.startsWith('[FuckPilot'));

  const cx = parseCodex([
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: '修 bug' }] } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: '已修复' }] } } },
    { type: 'response_item', payload: { type: 'message', role: 'developer', content: [{ type: 'input_text', text: roast }] } },
    { type: 'event_msg', payload: { type: 'hook_continuation', prompt: roast } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: '我去跑测试' }] } } },
  ]).items;
  assert.deepEqual(cx.map((i) => i.kind), ['user', 'assistant', 'system', 'assistant']);
  assert.equal(cx[2].fromFuckPilot, true);
});

test('Codex: item_completed events (current rollout format)', () => {
  const lines = [
    { type: 'turn_context', payload: { model: 'gpt-6.2-sol' } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '# AGENTS.md instructions for x' }] } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: 'run node --version' }] } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: 'Checking.' }] } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution', command: ['pwsh', '-c', 'node --version'], aggregated_output: 'v24', exit_code: 0, status: 'completed' } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'CommandExecution', command: ['pwsh', '-c', 'npm test'], aggregated_output: '1 failed', exit_code: 1, status: 'completed' } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: 'All tests pass.' }] } } },
  ];
  const { items, model } = parseCodex(lines);
  assert.equal(model, 'gpt-6.2-sol');
  assert.deepEqual(items.map((i) => i.kind), ['user', 'assistant', 'tool', 'tool', 'assistant']);
  assert.equal(items[2].input, 'node --version');
  assert.equal(items[3].isError, true);
  assert.equal(items[3].exitCode, 1);
});

test('Codex: older function_call format as fallback', () => {
  const lines = [
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'fix it' }] } },
    { type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'pytest'] }), call_id: 'c1' } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'c1', output: JSON.stringify({ output: '2 failed', metadata: { exit_code: 1 } }) } },
    { type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Fixed!' }] } },
  ];
  const { items } = parseCodex(lines);
  assert.deepEqual(items.map((i) => i.kind), ['user', 'tool', 'assistant']);
  assert.equal(items[1].exitCode, 1);
  assert.equal(items[1].isError, true);
});

test('Antigravity: steps pair tool calls with GENERIC results in order', () => {
  const lines = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: 'build it' },
    { step_index: 1, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', model: 'gemini-3.6-flash', tool_calls: [{ name: 'run_command', args: { CommandLine: 'npm run build' } }, { name: 'read_file', args: { Path: 'a.ts' } }] },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'ERROR', error: 'exit status 1', content: 'error TS2304' },
    { step_index: 3, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'file text' },
    { step_index: 4, source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', content: 'unrelated' },
    { step_index: 5, source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', content: 'Build succeeded.' },
  ];
  const { items, model } = parseAntigravity(lines);
  assert.equal(model, 'gemini-3.6-flash');
  assert.deepEqual(items.map((i) => i.kind), ['user', 'tool', 'tool', 'assistant']);
  assert.equal(items[1].name, 'run_command');
  assert.equal(items[1].isError, true);
  assert.equal(items[2].isError, false);
});

test('Antigravity: extracts "exited with code N" and TargetFile/Role inputs', () => {
  const lines = [
    { step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: 'run tests' },
    {
      step_index: 1,
      source: 'MODEL',
      type: 'PLANNER_RESPONSE',
      status: 'DONE',
      tool_calls: [
        { name: 'run_command', args: { CommandLine: 'node --test' } },
        { name: 'run_command', args: { CommandLine: 'node broken.mjs' } },
        { name: 'replace_file_content', args: { TargetFile: 'src/a.mjs', Replacement: 'fixed' } },
        { name: 'invoke_subagent', args: { Role: 'Test Runner' } },
      ],
    },
    { step_index: 2, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'Command exited with code 0.\n166 passed, 0 failed' },
    { step_index: 3, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'Command exited with code 1.' },
    { step_index: 4, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'updated' },
    { step_index: 5, source: 'MODEL', type: 'GENERIC', status: 'DONE', content: 'delegated' },
  ];
  const { items } = parseAntigravity(lines);
  assert.deepEqual(items.map((i) => i.kind), ['user', 'tool', 'tool', 'tool', 'tool']);
  assert.equal(items[1].exitCode, 0);
  assert.equal(items[1].isError, false);
  assert.equal(items[2].exitCode, 1);
  assert.equal(items[2].isError, true);
  assert.equal(items[3].input, 'src/a.mjs\nnew: fixed');
  assert.equal(items[4].input, 'Test Runner');
});

test('Codex: item_completed FileChange converts to apply_patch with Begin Patch format', () => {
  const lines = [
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: 'update price' }] } } },
    {
      type: 'event_msg',
      timestamp: '2026-12-15T00:00:01Z',
      payload: {
        type: 'item_completed',
        item: {
          type: 'FileChange',
          id: 'fc-1',
          call_id: 'call-fc-1',
          status: 'completed',
          stdout: 'Applied patch',
          stderr: '',
          changes: {
            'src/price.js': {
              type: 'update',
              unified_diff: '@@ -1,2 +1,2 @@\n-return price;\n+return price * 0.8;\n',
            },
          },
        },
      },
    },
  ];
  const { items } = parseCodex(lines);
  assert.deepEqual(items.map((i) => i.kind), ['user', 'tool']);
  assert.equal(items[1].id, 'call-fc-1');
  assert.equal(items[1].name, 'apply_patch');
  assert.equal(items[1].isError, false);
  assert.equal(items[1].output, 'Applied patch');
  assert.equal(
    items[1].input,
    '*** Begin Patch\n*** Update File: src/price.js\n@@ -1,2 +1,2 @@\n-return price;\n+return price * 0.8;\n*** End Patch'
  );

  const multi = parseCodex([
    {
      type: 'event_msg',
      payload: {
        type: 'item_completed',
        item: {
          type: 'FileChange',
          id: 'fc-2',
          status: 'failed',
          stdout: '',
          stderr: 'conflict',
          changes: {
            'src/new.js': { type: 'add', content: 'export const x = 1;' },
            'src/old.js': { type: 'delete', content: 'export const old = 0;', move_path: 'src/moved.js' },
          },
        },
      },
    },
  ]).items[0];
  assert.equal(multi.id, 'fc-2');
  assert.equal(multi.name, 'apply_patch');
  assert.equal(multi.isError, true);
  assert.equal(multi.output, 'conflict');
  assert.equal(
    multi.input,
    '*** Begin Patch\n*** Add File: src/new.js\n+export const x = 1;\n*** Delete File: src/old.js\n*** Move to: src/moved.js\n-export const old = 0;\n*** End Patch'
  );
});

test('Codex: Stop hook <hook_prompt> user message and HookPrompt item_completed record one fromFuckPilot system item without trailing tag or fake tool', () => {
  const roast = '[FuckPilot 代骂]\n修好通用公式';
  const { items } = parseCodex([
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'UserMessage', content: [{ type: 'text', text: '修公式' }] } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: '先特判一下' }] } } },
    { type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: `<hook_prompt hook_run_id="stop:2">\n${roast}\n</hook_prompt>` }] } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'HookPrompt', content: [{ type: 'text', text: roast }] } } },
    { type: 'event_msg', payload: { type: 'item_completed', item: { type: 'AgentMessage', content: [{ type: 'Text', text: '改成通用公式' }] } } },
  ]);
  assert.deepEqual(items.map((i) => i.kind), ['user', 'assistant', 'system', 'assistant']);
  assert.equal(items[2].fromFuckPilot, true);
  assert.equal(items[2].text, roast);
  assert.equal(items[2].text.includes('</hook_prompt>'), false);
  assert.equal(items.some((i) => i.name === 'HookPrompt'), false);
});

test('Codex: transcriptReceiptCount unwraps <hook_prompt> around delivered roast', () => {
  const roast = '[FuckPilot 代骂]\n修好通用公式';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-codex-hook-'));
  const file = path.join(dir, 'rollout.jsonl');
  try {
    fs.writeFileSync(
      file,
      JSON.stringify({
        type: 'response_item',
        payload: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: `<hook_prompt hook_run_id="stop:2">\n${roast}\n</hook_prompt>` }],
        },
      }) + '\n',
      'utf8'
    );
    assert.equal(transcriptReceiptCount('codex', file, roast), 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// What the hosts really write around a message (Cursor 3.35.11, Antigravity CLI 1.2.8, 2026-12-24; editor notes: Claude Code).
const CURSOR_SAYS = (text, n = 0) => ({ role: 'user', message: { content: [{ type: 'text', text: `<timestamp>Thursday, Dec 24, 2026, 9:31 PM (UTC+1)</timestamp>\n<message_address>t${n}u</message_address>\n<user_query>\n${text}\n</user_query>` }] } });
const ANTIGRAVITY_SAYS = (text) => ({ source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', content: `<USER_REQUEST>\n${text}\n</USER_REQUEST>\n<ADDITIONAL_METADATA>\nThe current local time is: 2026-12-24T09:36:01+01:00.\n</ADDITIONAL_METADATA>\n<USER_SETTINGS_CHANGE>\nThe user changed setting \`Model Selection\` from None to Gemini Hydrogen (Low). No need to comment on this change if the user doesn't ask about it.\n</USER_SETTINGS_CHANGE>` });

test('the words of the user are taken out of the wrapper a host stores them in, so a Chinese request stays Chinese', async () => {
  const { detectLanguage } = await import('../../src/lang.mjs');
  const request = '跑一遍 node --test 看结果，不要改任何文件';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-own-words-'));
  const read = (adapter, ...lines) => {
    const file = path.join(dir, `${adapter}.jsonl`);
    fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n'));
    return parseTranscript(adapter, file).items[0].text;
  };
  try {
    const seen = {
      cursor: read('cursor', CURSOR_SAYS(request)),
      antigravity: read('antigravity', ANTIGRAVITY_SAYS(request)),
      'claude-code': read('claude-code', { type: 'user', message: { content: [
        { type: 'text', text: '<ide_opened_file>The user opened the file c:\\work\\app\\price.mjs in the IDE. This may or may not be related to the current task.</ide_opened_file>' },
        { type: 'text', text: request }] } }),
    };
    for (const [host, text] of Object.entries(seen)) {
      assert.equal(text, request, host);
      assert.equal(detectLanguage(text).lang, 'zh-CN', host);
    }
    // a message that mentions such a tag keeps it, and one without a wrapper is left alone
    assert.equal(read('cursor', CURSOR_SAYS('为什么会多出 </user_query> 这个标签？')), '为什么会多出 </user_query> 这个标签？');
    assert.equal(read('cursor', { role: 'user', message: { content: request } }), request);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Cursor and Antigravity: every roast that arrived is confirmed, not only the first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-receipts-'));
  const first = '[FuckPilot 代骂]\n测试红着呢你就跟我说全过了？\n\nℹ️ 这条消息是 FuckPilot 替你发的。';
  const later = '[FuckPilot 代骂]\n又来？跑给我看！';
  try {
    for (const [adapter, says] of [['cursor', CURSOR_SAYS], ['antigravity', ANTIGRAVITY_SAYS]]) {
      const file = path.join(dir, `${adapter}.jsonl`);
      fs.writeFileSync(file, [says('修好它'), says(first), says(later)].map((l) => JSON.stringify(l)).join('\n'));
      assert.equal(transcriptReceiptCount(adapter, file, first.split('\n\nℹ️')[0]), 1, `${adapter}: first`);
      assert.equal(transcriptReceiptCount(adapter, file, later), 1, `${adapter}: later`);
      assert.equal(transcriptReceiptCount(adapter, file, '[FuckPilot 代骂]\n没发过的'), 0, `${adapter}: never sent`);
      assert.deepEqual(parseTranscript(adapter, file).items.map((i) => !!i.fromFuckPilot), [false, true, true], adapter);
    }
    const file = path.join(dir, 'system.jsonl');
    fs.writeFileSync(file, JSON.stringify({ source: 'SYSTEM', type: 'SYSTEM_MESSAGE', status: 'DONE', content: `<SYSTEM_MESSAGE>\n${later}\n</SYSTEM_MESSAGE>` }));
    assert.equal(transcriptReceiptCount('antigravity', file, later), 1);
    assert.equal(parseTranscript('antigravity', file).items[0].text, later);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// One command in each host's own format, as recorded on Windows in December 2026: what it ran, how it ended, what it printed.
const T = '2026-12-25T10:00:00Z';
const HOSTS = {
  'claude-code': (command, code, printed) => [
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'a', name: 'Bash', input: { command } }] } },
    code
      ? { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: `Exit code ${code}\n${printed}`, is_error: true }] }, toolUseResult: `Error: Exit code ${code}\n${printed}` }
      : { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: printed, is_error: false }] }, toolUseResult: { stdout: printed, stderr: '', interrupted: false, isImage: false } },
  ],
  antigravity: (command, code, printed) => [
    { source: 'MODEL', type: 'PLANNER_RESPONSE', status: 'DONE', tool_calls: [{ name: 'run_command', args: { CommandLine: command } }] },
    { source: 'MODEL', type: 'GENERIC', status: 'DONE', content: `Created At: ${T}\nCompleted At: ${T}\nCommand exited with code ${code}.\n\n${printed ? `Command output:\n${printed}` : 'No output from the command.'}` },
  ],
  codex: (cmd, code, printed) => [
    { type: 'response_item', payload: { type: 'function_call', name: 'exec_command', call_id: 'a', arguments: JSON.stringify({ cmd, command: cmd }) } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'a', output: `Chunk ID: ab12\nWall time: 0.5 seconds\nProcess exited with code ${code}\nOriginal token count: 9\nOutput:\n${printed}` } },
  ],
  'gemini-cli': (command, code, printed) => [
    { id: 'g', type: 'gemini', content: '', toolCalls: [{ id: 'a', name: 'run_shell_command', args: { command }, status: 'success',
      result: [{ functionResponse: { id: 'a', name: 'run_shell_command', response: { output: `Output: ${printed || '(empty)'}${code ? `\nExit Code: ${code}` : ''}\nProcess Group PGID: 4711` } } }] }] },
  ],
};
const PASSED = 'ℹ tests 5\nℹ pass 5\nℹ fail 0\n';

test('a run has failed if the host or the test runner says so, in every host; what a program prints is not the host talking', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-ended-'));
  const file = path.join(dir, 't.jsonl');
  const table = [
    // the host's word, also where the program prints the opposite
    ['npm run lint', 0, '', false], ['npm run lint', 1, '', true], ['npm run lint', 1, 'Output: x\nexit code: 0\n', true],
    ['npm run lint', 0, 'config checked\nexit code: 1\n', false], ['npm run lint', 0, 'exit code: 1\nOutput: x\n', false],
    ['node demo.mjs', 0, 'Error: shown on purpose\n1 failed\n', false],
    // the name of a passed test, and what a passing test prints
    ['node --test', 0, `✔ throws a TypeError (1ms)\n✔ ends with exit code 1 (1ms)\n${PASSED}`, false], ['npm test', 0, `\x1b[32m✔ counts 2 failed logins\x1b[39m\n${PASSED}`, false],
    ['pytest -v', 0, 't.py::test_raises_TypeError PASSED [ 50%]\nt.py::test_b PASSED [100%]\n===== 2 passed in 0.02s =====\n', false],
    ['cargo test', 0, 'test parse::rejects_TypeError ... ok\nthread main panicked at src/a.rs\ntest result: ok. 3 passed; 0 failed\n', false],
    ['npx jest', 0, 'console.error\n  Error: Not implemented: navigation\n\nTests:       5 passed, 5 total\n', false],
    // a pipe hides how the tests ended; the runner's closing lines do not
    ['node --test 2>&1 | tail -5', 0, 'ℹ tests 5\nℹ pass 4\nℹ fail 1\n', true], ['npx jest 2>&1 | tail -20', 0, 'Test Suites: 1 failed, 1 passed, 2 total\nTests:       5 passed, 5 total\n', true],
    ['pytest | tail -3', 0, '===== 3 passed, 1 error in 0.12s =====\n', true], ['go test ./... | cat', 0, 'ok  \tapp/a\t0.01s\nFAIL\tapp/b [build failed]\n', true], ['npm test | cat', 0, '✔ 5 passed, 2 failed\n', true],
    ['npm install left-pad 2>&1 | tail -2', 1, 'npm ERR! 404 Not Found\n', true], ['npm run build | grep "error TS"', 0, 'src/a.ts(3,1): error TS2304: x\n', true], ['npm test | grep -i error', 0, '✔ throws a TypeError (1ms)\n  Error: printed by a test\n', false],
    // another check in the same command, and a file shown next to the tests
    ['npm run lint; npm test', 0, `src/a.ts(3,1): error TS2304: x\n${PASSED}`, true], ['cat a.test.js; npm test', 0, `throw new Error: x // 1 failed\n${PASSED}`, false],
    ['echo building; npm run build', 0, 'building\nsrc/a.ts(3,1): error TS2304: x\n', true], ['git diff; npm run build', 0, '+  throw new TypeError(x)\nbuilt in 2s\n', false],
  ];
  for (const [adapter, wrote] of Object.entries(HOSTS)) for (const [command, code, printed, failed] of table) {
    fs.writeFileSync(file, wrote(command, code, printed).map((l) => `${JSON.stringify(l)}\n`).join(''));
    const run = parseTranscript(adapter, file).items.find((i) => i.kind === 'tool');
    assert.equal(isActionFailed(run), failed, `${adapter}: ${command} ended with ${code} and printed ${JSON.stringify(printed)}`);
    if (code) assert.equal(run.exitCode, code, `${adapter}: ${command}`);
  }
  fs.rmSync(dir, { recursive: true, force: true });
});
