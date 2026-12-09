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
  assert.equal(out.systemMessage, '🔥 FuckPilot roasted Claude Code for you: Fake "done"');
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
  const payload = (i) => ({ hook_event_name: 'PostToolUse', session_id: 'loop1', transcript_path: transcript, cwd: env.root, tool_name: 'Bash', tool_input: { command: 'pip install missing-pkg' }, tool_response: { stdout: '', stderr: 'ERROR: No matching distribution found\nExit code 1' }, tool_use_id: `t${i}` });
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

test.after(async () => {
  await ds.close();
  env.cleanup();
});
