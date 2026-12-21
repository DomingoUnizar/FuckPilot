import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseClaudeCode, parseCodex, parseAntigravity, transcriptReceiptCount } from '../../src/transcripts.mjs';

test('Claude Code: human prompt, tool call with result, final text; skips meta and tags', () => {
  const lines = [
    { type: 'user', message: { role: 'user', content: '修一下登录 bug' }, origin: { kind: 'human' } },
    { type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat: ...' } },
    { type: 'user', message: { role: 'user', content: '<system-reminder>x</system-reminder>' } },
    { type: 'assistant', message: { model: 'claude-opus-5-5', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'text', text: '我来看看' }, { type: 'tool_use', id: 'a', name: 'PowerShell', input: { command: 'npm test' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'a', content: 'Tests: 1 failed\nExit code 1', is_error: true }] }, toolUseResult: { stdout: 'Tests: 1 failed', stderr: 'Exit code 1' } },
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
