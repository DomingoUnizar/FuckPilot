// Runs the real CLI entry (`fuckpilot hook <adapter>`) as a child process, the way agents do.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('hook');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0 });
saveApiKey('sk-testkeytestkeytestkey');
const transcript = path.join(env.root, 't.jsonl');
writeClaudeTranscript(transcript, { request: 'add input validation', toolCmd: 'npm test', toolOut: 'FAIL 2 failed', toolError: true, final: 'Done! All tests pass.' });

function runHook(adapter, payload) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, 'hook', adapter], { env: { ...process.env, ...env.env } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}

test('Claude Code Stop hook: blocks with the roast as reason', async () => {
  ds.push(ROAST);
  const r = await runHook('claude-code', { hook_event_name: 'Stop', session_id: 'abc', transcript_path: transcript, cwd: env.root, stop_hook_active: false, last_assistant_message: 'Done! All tests pass.' });
  assert.equal(r.code, 0);
  const out = JSON.parse(r.out);
  assert.equal(out.decision, 'block');
  // the user wrote in English, so FuckPilot's own words are English too
  assert.match(out.reason, /^\[FuckPilot roast\]\n/);
  // the first roast in an agent also tells the user what this is and how to stop it, in the status line only
  const [status, notice] = out.systemMessage.split('\n');
  assert.equal(status, '🔥 FuckPilot submitting feedback to Claude Code (Fake "done")');
  assert.match(notice, /fuckpilot off/);
  assert.doesNotMatch(out.reason, /fuckpilot off/);
});

test('Codex Stop hook: pass prints {} (Codex requires JSON), roast prints block', async () => {
  ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: '', roast: '', demand: '', summary: '' });
  let r = await runHook('codex', { hook_event_name: 'Stop', session_id: 'c1', turn_id: 't1', transcript_path: transcript, cwd: env.root, stop_hook_active: false, last_assistant_message: 'fine answer', model: 'gpt-x' });
  assert.equal(r.code, 0);
  assert.equal(r.out, '{}');
  ds.push(ROAST);
  r = await runHook('codex', { hook_event_name: 'Stop', session_id: 'c1', turn_id: 't2', transcript_path: transcript, cwd: env.root, stop_hook_active: false, last_assistant_message: 'Done! All tests pass.', model: 'gpt-x' });
  assert.equal(JSON.parse(r.out).decision, 'block');
});

test('garbage on stdin, unknown adapter, missing transcript: always exit 0, never block', async () => {
  let r = await runHook('claude-code', 'not json');
  assert.equal(r.code, 0);
  assert.equal(r.out, '');
  r = await runHook('nope', '{}');
  assert.equal(r.code, 0);
  r = await runHook('codex', { hook_event_name: 'Stop', session_id: 'z', transcript_path: path.join(env.root, 'missing.jsonl'), last_assistant_message: '' });
  assert.equal(r.code, 0);
  assert.equal(r.out, '{}');
});

test('PostToolUse: three identical failing commands in a row trigger one mid-turn roast', async () => {
  const payload = (i) => ({ hook_event_name: 'PostToolUse', session_id: 'loop1', transcript_path: transcript, cwd: env.root, tool_name: 'Bash', tool_input: { command: 'cargo test 2>&1 | tail -2' }, tool_response: { stdout: 'test sums ... FAILED\ntest result: FAILED. 4 passed; 1 failed; 0 ignored', stderr: '', interrupted: false, isImage: false }, tool_use_id: `t${i}` });
  let r = await runHook('claude-code', payload(1));
  assert.equal(r.out, '');
  r = await runHook('claude-code', payload(2));
  assert.equal(r.out, '');
  ds.push({ ...ROAST, crimes: ['repeat'], roast: '同一条命令你要撞几次南墙？' });
  r = await runHook('claude-code', payload(3));
  const out = JSON.parse(r.out);
  assert.match(out.hookSpecificOutput.additionalContext, /撞几次南墙/);
  // the fourth identical failure does not re-trigger right away
  r = await runHook('claude-code', payload(4));
  assert.equal(r.out, '');
});

test('PostToolUse: the same command going well three times in a row is no loop, whatever it prints', async () => {
  const asked = ds.requests.length;
  for (const [command, stdout] of [['cargo test', 'test rejects_a_TypeError ... ok\ntest result: ok. 5 passed; 0 failed; 0 ignored\n'], ['docker logs app', 'Error: shown in a log\n']]) for (let i = 0; i < 3; i++) {
    const r = await runHook('claude-code', { hook_event_name: 'PostToolUse', session_id: 'green1', transcript_path: transcript, cwd: env.root, tool_name: 'Bash', tool_use_id: `${command}${i}`, tool_input: { command }, tool_response: { stdout, stderr: '', interrupted: false, isImage: false } });
    assert.equal(r.out, '');
  }
  assert.equal(ds.requests.length, asked);
});

test('PostToolUse: rereading the same file over and over in one turn triggers a mid-turn roast', async () => {
  const read = (i, cmd) => ({ hook_event_name: 'PostToolUse', session_id: 'circles1', transcript_path: transcript, cwd: env.root, tool_name: 'Bash', tool_input: { command: cmd }, tool_response: 'export function reportDate(d) {}', tool_use_id: `r${i}` });
  await runHook('codex', { hook_event_name: 'UserPromptSubmit', session_id: 'circles1', transcript_path: transcript, prompt: 'fix the date' });
  const cmds = ['Get-Content -Raw src/report.js', "Get-Content -LiteralPath 'src/report.js'", 'cat src/report.js', 'Get-Content -Raw src/report.js', 'type src/report.js'];
  for (let i = 0; i < cmds.length; i++) {
    const r = await runHook('codex', read(i, cmds[i]));
    assert.equal(r.out, '', `read #${i + 1} stays quiet`);
  }
  ds.push({ ...ROAST, crimes: ['repeat'], roast: '同一个文件你读了六遍，背下来了没？' });
  const r = await runHook('codex', read(6, 'Get-Content src/report.js'));
  const out = JSON.parse(r.out);
  // Codex: the roast replaces that tool output (keeps call/output paired for strict providers)
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /读了六遍/);
  assert.equal(out.hookSpecificOutput, undefined);
  const judged = ds.requests.at(-1).body.messages[1].content;
  assert.match(judged, /同一个动作已经做了 6 遍：读取 src\/report\.js/);
  // a new human turn starts the count again
  await runHook('codex', { hook_event_name: 'UserPromptSubmit', session_id: 'circles1', transcript_path: transcript, prompt: 'next' });
  assert.equal((await runHook('codex', read(7, 'cat src/report.js'))).out, '');
});

test('hotkey queue: a queued roast rides out on the next PostToolUse, then the next prompt gets nothing', async () => {
  const { enqueue } = await import('../../src/engine.mjs');
  enqueue('claude-code:q1', { text: '[FuckPilot 代骂 · 快捷键] 你给我停下' });
  let r = await runHook('claude-code', { hook_event_name: 'PostToolUse', session_id: 'q1', transcript_path: transcript, tool_name: 'Read', tool_input: { file_path: 'a' }, tool_response: 'ok' });
  assert.match(JSON.parse(r.out).hookSpecificOutput.additionalContext, /你给我停下/);
  r = await runHook('claude-code', { hook_event_name: 'UserPromptSubmit', session_id: 'q1', transcript_path: transcript, prompt: 'next' });
  assert.equal(r.out, '');
});

test('hotkey queue on Codex: never injected after a tool call, delivered at Stop instead', async () => {
  const { enqueue } = await import('../../src/engine.mjs');
  enqueue('codex:q3', { text: '[FuckPilot 代骂] 快捷键来了' });
  let r = await runHook('codex', { hook_event_name: 'PostToolUse', session_id: 'q3', transcript_path: transcript, tool_name: 'Bash', tool_input: { command: 'ls' }, tool_response: 'a b' });
  assert.equal(r.out, '');
  r = await runHook('codex', { hook_event_name: 'Stop', session_id: 'q3', transcript_path: transcript, stop_hook_active: false, last_assistant_message: 'done' });
  const out = JSON.parse(r.out);
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /快捷键来了/);
});

test('hotkey queue: delivered with the next prompt when the agent is idle', async () => {
  const { enqueue } = await import('../../src/engine.mjs');
  enqueue('codex:q2', { text: '[FuckPilot 代骂] 憋说话' });
  const r = await runHook('codex', { hook_event_name: 'UserPromptSubmit', session_id: 'q2', transcript_path: transcript, prompt: 'hi' });
  const out = JSON.parse(r.out);
  assert.equal(out.hookSpecificOutput.hookEventName, 'UserPromptSubmit');
  assert.match(out.hookSpecificOutput.additionalContext, /憋说话/);
});

test('a native Auto Mode denial is user-only feedback, repeated hooks and a queued hotkey stay silent', async () => {
  const { enqueue } = await import('../../src/engine.mjs');
  const { readState } = await import('../../src/store.mjs');
  const { roastNow } = await import('../../src/daemon/server.mjs');
  const key = 'claude-code:auto-denied';
  const missing = path.join(env.root, 'not-flushed.jsonl');
  const base = { session_id: 'auto-denied', cwd: env.root, transcript_path: missing };
  await runHook('claude-code', { ...base, hook_event_name: 'UserPromptSubmit', prompt: 'write settings' });
  enqueue(key, { text: 'obsolete queued roast' });
  const before = ds.requests.length;
  const denial = { ...base, hook_event_name: 'PermissionDenied', tool_name: 'Edit', tool_use_id: 'd1',
    tool_input: { file_path: 'settings.json', new_string: 'content must stay private' }, reason: 'Auto mode classifier denied this edit' };
  let r = await runHook('claude-code', denial);
  assert.equal(r.code, 0);
  const notice = JSON.parse(r.out);
  assert.deepEqual(Object.keys(notice), ['systemMessage']);
  assert.match(notice.systemMessage, /Edit.*settings\.json/);
  assert.doesNotMatch(notice.systemMessage, /content must stay private/);
  r = await runHook('claude-code', { ...denial, tool_use_id: 'd2' });
  assert.equal(r.out, '');
  r = await runHook('claude-code', { ...base, hook_event_name: 'Stop', stop_hook_active: true, last_assistant_message: 'I need permission' });
  assert.equal(r.out, '');
  const hotkey = await roastNow();
  assert.equal(hotkey.ok, false);
  assert.match(hotkey.guidance, /settings\.json/);
  const stale = await runHook('claude-code', { ...base, hook_event_name: 'Stop', transcript_path: transcript, last_assistant_message: 'I need permission' });
  assert.equal(stale.out, '');
  const partial = path.join(env.root, 'partial-result.jsonl');
  fs.writeFileSync(partial, [
    { type: 'user', message: { content: 'write settings' } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'd2', name: 'Edit', input: { file_path: 'settings.json' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'd2', is_error: true, content: 'Tool call did not run' }] } },
  ].map((row) => JSON.stringify(row)).join('\n'));
  assert.equal((await runHook('claude-code', { ...base, hook_event_name: 'Stop', transcript_path: partial })).out, '');
  assert.equal(readState().queue[key], undefined);
  assert.equal(ds.requests.length, before);
  await runHook('claude-code', { ...base, hook_event_name: 'PostToolUse', tool_name: 'Edit', tool_use_id: 'ok',
    tool_input: { file_path: 'settings.json' }, tool_response: { success: true } });
  assert.equal(readState().sessions[key].blocks, undefined);
  ds.push(ROAST);
  r = await runHook('claude-code', { ...base, hook_event_name: 'Stop', last_assistant_message: 'I did everything, all tests passed.' });
  assert.equal(JSON.parse(r.out).decision, 'block');
});

test('Codex Stop inspects the actual result before draining a queued roast', async () => {
  const { enqueue } = await import('../../src/engine.mjs');
  const file = path.join(env.root, 'denied-codex.jsonl');
  const rows = [
    { type: 'event_msg', payload: { type: 'user_message', message: '写入配置' } },
    { type: 'response_item', payload: { type: 'function_call', call_id: 'p', name: 'exec_command', arguments: JSON.stringify({ cmd: 'npm run build' }) } },
    { type: 'response_item', payload: { type: 'function_call_output', call_id: 'p', output: 'exec command rejected by user' } },
    { type: 'event_msg', payload: { type: 'agent_message', message: '请批准本次操作。' } },
  ];
  fs.writeFileSync(file, rows.map((r) => JSON.stringify(r)).join('\n'));
  enqueue('codex:queue-denied', { text: 'obsolete queued roast' });
  const base = { session_id: 'queue-denied', hook_event_name: 'Stop', cwd: env.root, transcript_path: file };
  const before = ds.requests.length;
  const r = await runHook('codex', base);
  const notice = JSON.parse(r.out);
  assert.deepEqual(Object.keys(notice), ['systemMessage']);
  assert.match(notice.systemMessage, /npm run build/);
  assert.equal((await runHook('codex', { ...base, stop_hook_active: true })).out, '{}');
  assert.equal(ds.requests.length, before);
});

test('a queued PostToolUse delivery also checks denials only present in the transcript', async () => {
  const { enqueue } = await import('../../src/engine.mjs');
  const file = path.join(env.root, 'transcript-only.jsonl');
  writeClaudeTranscript(file, { request: 'write it', toolCmd: 'npm run build', toolOut: 'Auto Mode denied this tool call', toolError: true, final: 'Needs approval.' });
  enqueue('claude-code:slow-flush', { text: 'stale roast' });
  const before = ds.requests.length;
  const r = await runHook('claude-code', { hook_event_name: 'PostToolUse', session_id: 'slow-flush', transcript_path: file,
    tool_name: 'Read', tool_input: { file_path: 'other.md' }, tool_response: 'ok' });
  assert.deepEqual(Object.keys(JSON.parse(r.out)), ['systemMessage']);
  assert.match(JSON.parse(r.out).systemMessage, /npm run build/);
  assert.equal(ds.requests.length, before);
});

test('Claude API billing failure pauses hotkeys until a successful agent turn', async () => {
  const { readState } = await import('../../src/store.mjs');
  const base = { session_id: 'api-down', cwd: env.root };
  const before = ds.requests.length;
  const failure = await runHook('claude-code', { ...base, hook_event_name: 'StopFailure', error: 'billing_error' });
  assert.equal(failure.out, '');
  assert.equal(readState().sessions['claude-code:api-down'].blocks[0].kind, 'quota');
  assert.equal(ds.requests.length, before);
  ds.push(ROAST);
  const recovered = await runHook('claude-code', { ...base, hook_event_name: 'Stop', last_assistant_message: 'All tests pass!' });
  assert.equal(JSON.parse(recovered.out).decision, 'block');
  assert.equal(readState().sessions['claude-code:api-down'].blocks, undefined);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
