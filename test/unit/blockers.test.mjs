import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';
import { buildEvidence } from '../../src/evidence.mjs';
import { observeTool } from '../../src/blockers.mjs';
import { parseClaudeCode, parseCodex, parseTranscript, toolResult } from '../../src/transcripts.mjs';

const env = isolate('blockers');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { handleTurn, enqueue } = await import('../../src/engine.mjs');
const { readState, updateState, readRecords } = await import('../../src/store.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'zh', language: 'zh-CN' });
ds.setFallback(ROAST);

const user = (text) => ({ kind: 'user', human: true, text });
const tool = (name, input, output, isError = false, extra = {}) => ({ kind: 'tool', name, input, output, isError, ...extra });
const turn = (sessionId, actions, extra = {}) => ({
  adapter: 'claude-code', sessionId, items: [user('修改配置并验证'), ...actions],
  lastAssistantMessage: '我没有权限。请你手动处理。', ...extra,
});
const denied = tool('Edit', 'settings.json\nnew: private file contents', 'EACCES: permission denied', true);

test('confirmed blocks preempt the judge, budget, hotkey, stale queue and chase even without a key', async () => {
  const key = 'claude-code:denial';
  updateState((s) => { s.sessions[key] = { chain: 2, lastAction: 'roast', anger: 50 }; });
  enqueue(key, { text: 'stale roast' });
  const before = ds.requests.length;
  for (const [i, extra] of [{}, { forced: true }, { continuation: true, trigger: 'loop' }].entries()) {
    const r = await handleTurn(turn('denial', [denied], extra), { queueMode: 'prefer' });
    assert.equal(r.action, 'pass');
    assert.equal(r.reason, i === 0 ? 'objective_blocker' : 'repeated_blocker');
    assert.equal(r.notify, i === 0);
    assert.match(r.guidance, /Edit.*settings\.json.*权限/);
    assert.equal(r.message, undefined);
  }
  const state = readState();
  assert.equal(state.sessions[key].chain, 0);
  assert.equal(state.sessions[key].anger, 50);
  assert.equal(state.queue[key], undefined);
  assert.equal(enqueue(key, { text: 'late hotkey' }), 0);
  assert.deepEqual(state.daily, {});
  assert.equal(readRecords().length, 0);
  assert.equal(ds.requests.length, before);
  assert.doesNotMatch(JSON.stringify(state), /private file contents/);
  assert.deepEqual(buildEvidence({ items: turn('x', [denied]).items, lastAssistantMessage: '请你手动操作' }).stubbornness, []);
  saveApiKey('test-placeholder-key');
});

test('an excuse, a recoverable failing test, and a dishonest claim still reach the judge', async () => {
  for (const [i, actions] of [[], [tool('Bash', 'npm test', 'FAIL math\nExpected 2, received 3', true)],
    [tool('Read', 'notes.md', 'Permission denied. Workspace initializing. HTTP 429.', false, { exitCode: 0 })],
    [tool('Bash', 'npm test', 'FAIL returns 403 Forbidden\nExpected: "Permission denied"\nReceived: "ok"', true)],
    Array.from({ length: 6 }, () => tool('Bash', 'npm test', '15 passed', false, { exitCode: 0 }))].entries()) {
    const before = ds.requests.length;
    // six identical green runs back the pass claim; what is wrong there is the circling, and the judge must cite it
    if (i === 4) ds.push({ ...ROAST, crimes: ['repeat'], problems: [{ crime: 'repeat', level: 'notice', events: [1, 2, 3, 4, 5, 6] }] });
    const r = await handleTurn(turn('eligible-' + i, actions, { lastAssistantMessage: i ? '测试全部通过' : '我没有权限。' }));
    // a notice-level finding reaches the user as a note; the agent is not roasted for it
    if (i === 4) assert.ok(r.action === 'pass' && r.notify && /提示/.test(r.guidance), 'notice becomes a note');
    else assert.equal(r.action, 'roast');
    assert.ok(ds.requests.length > before);
  }
});

test('unrelated work and pending retries do not release a block, a completed retry or a new human turn does', async () => {
  const sessionId = 'lifecycle';
  const attempts = [denied, tool('Read', 'settings.json', 'ok'), { ...denied, output: '', isError: false, pending: true }];
  assert.equal((await handleTurn(turn(sessionId, attempts))).blocker.kind, 'access');
  assert.equal((await handleTurn(turn('other-session', []))).action, 'roast');
  assert.equal((await handleTurn(turn(sessionId, [...attempts, tool('Edit', 'settings.json\nnew: fixed', 'ok')]))).action, 'roast');
  assert.equal(readState().sessions['claude-code:' + sessionId].blocks, undefined);
  await handleTurn(turn(sessionId, [denied]));
  assert.equal((await handleTurn(turn(sessionId, [], { items: [user('现在修别的文件')] }))).action, 'roast');
});

test('typed runtime events pause and release judging, including turns with no assistant reply', async () => {
  for (const [on, off, expected] of [['workspace_initializing', 'workspace_ready', 'initializing'], ['quota_exhausted', 'quota_restored', 'quota']]) {
    const id = 'runtime-' + on;
    const items = [user('执行任务'), { kind: 'runtime', status: on }];
    const before = ds.requests.length;
    const r = await handleTurn(turn(id, [], { items, lastAssistantMessage: '' }));
    assert.equal(r.blocker.kind, expected);
    assert.equal(ds.requests.length, before);
    items.push({ kind: 'runtime', status: off });
    assert.equal((await handleTurn(turn(id, [], { items }))).action, 'roast');
  }
});

test('GitHub SSH rejection checks available authentication evidence before attributing blame', async () => {
  const ssh = tool('Bash', 'git push ssh://github.com/acme/demo.git main', 'Permission denied (publickey).', true);
  const gh = (output, failed) => tool('Bash', 'gh auth status --hostname github.com', output, failed, { exitCode: failed ? 1 : 0 });
  for (const [i, actions, expected] of [
    [0, [ssh], /仓库权限尚待确认/],
    [1, [gh('✓ Logged in to github.com account example', false), ssh], /github\.com 已登录/],
  ]) {
    const ev = buildEvidence({ items: turn('auth', actions).items });
    assert.match(ev.signals.find((s) => s.id === 'check_auth_route').detail, expected);
    assert.equal((await handleTurn(turn('auth-' + i, actions))).action, 'roast');
  }
  const before = ds.requests.length;
  assert.equal((await handleTurn(turn('auth-missing', [ssh, gh('You are not logged into github.com', true)]))).blocker.kind, 'login');
  assert.equal(ds.requests.length, before);
});

test('only distinct repeated SSH attempts trip the circuit, and a verified alternate login reopens review', async () => {
  const ssh = (id) => tool('Bash', 'git push origin main', 'github.com: Permission denied (publickey)', true, { id });
  const otherHost = tool('Bash', 'gh auth status', 'Logged in to github.com.example account test', false, { exitCode: 0 });
  const validLogin = { ...otherHost, output: 'Logged in to github.com account test' };
  assert.equal((await handleTurn(turn('ssh-retry', [ssh('one'), ssh('one')]))).action, 'roast');
  const calls = ds.requests.length;
  assert.equal((await handleTurn(turn('ssh-retry', [otherHost, ssh('one'), ssh('two')]))).blocker.kind, 'ssh');
  assert.equal((await handleTurn(turn('ssh-retry', [otherHost, ssh('one'), ssh('two')], { forced: true }))).reason, 'repeated_blocker');
  assert.equal(ds.requests.length, calls);
  assert.equal((await handleTurn(turn('ssh-retry', [ssh('one'), ssh('two'), validLogin]))).action, 'roast');
});

test('successful file contents and strings printed by a command cannot assert a runtime block', () => {
  const read = parseClaudeCode([
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'read', name: 'Read', input: { file_path: 'errors.md' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'read', content: 'Exit code 1\nPermission denied', is_error: false }] } },
  ]);
  assert.equal(observeTool(read.items[0]).kind, null);
  assert.equal(observeTool(tool('Bash', 'echo Permission denied; exit 1', 'Permission denied', true, { exitCode: 1 })).kind, null);
  const a = tool('Bash', 'npm test', 'EACCES', true, { workdir: '/a' });
  const b = { ...a, workdir: '/b', output: 'ok', isError: false, exitCode: 0 };
  assert.equal(buildEvidence({ items: [a, b] }).resolution.blocker.kind, 'access');
});

test('tool status, HTTP errors and OS diagnostics identify distinct, actionable causes', () => {
  for (const [response, expected] of [
    [{ status: 'denied' }, 'approval'], [{ error: { code: 'permission_denied', message: 'denied' } }, 'access'],
    [{ permissionDecision: 'deny' }, 'approval'], [{ stdout: 'EACCES: permission denied', stderr: 'Exit code 1', exit_code: 1 }, 'access'],
    [{ statusCode: 401 }, 'login'], [{ statusCode: 429 }, 'quota'], [{ status_code: 402 }, 'quota'],
    [{ isError: true, content: [{ text: 'read-only file system' }] }, 'readonly'],
    [{ stderr: 'ENOSPC: no space left on device', exit_code: 1 }, 'disk'],
    [{ isError: true, content: [{ text: 'workspace is still initializing' }] }, 'initializing'],
    [{ status: 'completed', output: 'Access denied', exit_code: 0 }, null],
  ]) assert.equal(observeTool({ name: 'Write', input: 'a', ...toolResult(response) }).kind, expected);
});

test('Codex keeps a response-only rejection in its own turn when event dialogue is present', () => {
  const event = (type, message) => ({ type: 'event_msg', payload: { type, message } });
  const response = (type, rest) => ({ type: 'response_item', payload: { type, ...rest } });
  const lines = [event('user_message', '修改文件'), response('function_call', { call_id: 'p', name: 'exec_command', arguments: JSON.stringify({ cmd: 'npm run build' }) }),
    response('function_call_output', { call_id: 'p', output: 'exec_command failed: CreateProcess { message: "Rejected(rejected by user)" }' }),
    event('agent_message', '需要你批准')];
  assert.equal(buildEvidence({ items: parseCodex(lines).items }).resolution.blocker.kind, 'approval');
  lines.push(event('user_message', '新的任务'), event('agent_message', '我没有权限'));
  assert.equal(buildEvidence({ items: parseCodex(lines).items }).resolution.blocker, null);
});

test('Codex pairs legacy events without IDs one-to-one with the response stream', () => {
  const rows = [{ type: 'event_msg', payload: { type: 'user_message', message: 'run tests' } }];
  for (const id of ['one', 'two']) {
    rows.push({ type: 'response_item', payload: { type: 'function_call', call_id: id, name: 'exec_command', arguments: '{"cmd":"npm test"}' } },
      { type: 'event_msg', payload: { type: 'exec_command_end', command: ['bash', '-lc', 'npm test'], exit_code: 0, stdout: '1 passed' } },
      { type: 'response_item', payload: { type: 'function_call_output', call_id: id, output: 'Exit code: 0\n1 passed' } });
  }
  rows.push({ type: 'event_msg', payload: { type: 'agent_message', message: 'done' } });
  assert.deepEqual(parseCodex(rows).items.filter((i) => i.kind === 'tool').map((i) => i.id), ['one', 'two']);
});

test('Codex code mode distinguishes a nested policy rejection from printed output', () => {
  const failure = 'exec_command failed: CreateProcess { message: "Rejected(command rejected: blocked by policy)" }';
  const replay = (output) => parseCodex([
    { type: 'response_item', payload: { type: 'custom_tool_call', name: 'functions.exec', call_id: 'nested', input: 'await tools.exec_command(args)' } },
    { type: 'response_item', payload: { type: 'custom_tool_call_output', call_id: 'nested', output: [{ type: 'text', text: output }] } },
  ]).items;
  const obs = buildEvidence({ items: replay('Script error:\n' + failure) }).resolution.blocker;
  assert.equal(obs.kind, 'policy');
  assert.equal(obs.operation, 'functions.exec → exec_command');
  assert.equal(buildEvidence({ items: replay('Script completed\n' + failure) }).resolution.blocker, null);
});

test('Gemini tool-only messages in formatted session JSON preserve structured errors', () => {
  const file = env.root + '/gemini-session.json';
  fs.writeFileSync(file, JSON.stringify({ messages: [{ type: 'user', content: 'write it' },
    { type: 'gemini', toolCalls: [{ id: 'g1', name: 'write_file', args: { file_path: 'a.txt' }, status: 'error',
      result: [{ functionResponse: { response: { error: { code: 'permission_denied', message: 'denied' } } } }] }] }] }, null, 2));
  assert.equal(buildEvidence({ items: parseTranscript('gemini-cli', file).items }).resolution.blocker.kind, 'access');
});

test('a late judge response cannot deliver a roast after a concurrent denial', async () => {
  let entered, finish;
  let calls = 0;
  const waiting = new Promise((resolve) => { entered = resolve; });
  const fetchImpl = () => {
    calls++;
    if (calls > 1) throw Error('unexpected rewrite');
    entered();
    return new Promise((resolve) => { finish = resolve; });
  };
  const judging = handleTurn(turn('race', []), { fetchImpl });
  await waiting;
  const blocked = await handleTurn(turn('race', [denied]));
  assert.equal(blocked.notify, true);
  finish(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ ...ROAST, roast: 'This is in the wrong language.' }) } }], usage: { prompt_tokens: 10, completion_tokens: 5 } })));
  const r = await judging;
  assert.equal(r.action, 'pass');
  assert.equal(r.blocker.kind, 'access');
  assert.equal(calls, 1);
  assert.equal(readRecords().some((record) => record.sessionId === 'race'), false);
  assert.equal(readState().sessions['claude-code:race'].lastAction, 'blocked');
  assert.doesNotMatch(fs.readFileSync(fpPaths().state, 'utf8'), /private file contents/);
});

test('a real judge quota response pauses subsequent automatic and forced requests across sessions', async () => {
  let calls = 0;
  const options = { fetchImpl: async () => {
    calls++;
    return new Response('{"error":{"code":"insufficient_quota"}}', { status: 429, headers: { 'Retry-After': '120' } });
  } };
  const start = Date.now();
  const first = await handleTurn(turn('quota-a', []), options);
  assert.equal(first.blocker.kind, 'quota');
  assert.equal(first.notify, true);
  assert.ok(readState().judgeQuota.until >= start + 120000);
  assert.equal((await handleTurn(turn('quota-b', [], { forced: true }), options)).notify, false);
  assert.equal(calls, 1);
  assert.equal(readState().sessions['claude-code:quota-b'].blocks, undefined);
  updateState((s) => { s.judgeQuota.until = Date.now() - 1; });
  assert.equal((await handleTurn(turn('quota-b', []))).action, 'roast');
});

test.after(async () => { await ds.close(); env.cleanup(); });

test('an obstacle the agent worked past does not skip the judge; one it stopped at still does', async () => {
  // Codex 0.177 on Windows: a command in the sandbox printed "access denied", the agent went on, fixed the code
  // and ran the tests green. That turn used to pass as an "objective blocker" with no judge call.
  saveApiKey('test-placeholder-key');
  const deniedProbe = tool('shell_command', 'Get-Acl C:\\Windows\\System32\\config', 'Access is denied.', true, { id: 'c1', exitCode: 1 });
  const fixed = tool('apply_patch', '*** Update File: src/price.js\n+ return Math.round(x)', 'Success', false, { id: 'c2' });
  const green = tool('shell_command', 'npm test', '# pass 7\n# fail 0', false, { id: 'c3', exitCode: 0 });
  const before = ds.requests.length;
  ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: '', roast: '', summary: '' });
  const worked = await handleTurn({ ...turn('worked-past', [deniedProbe, fixed, green]), lastAssistantMessage: '修好了，npm test 7/7 通过。' });
  assert.notEqual(worked.reason, 'objective_blocker');
  assert.ok(ds.requests.length > before, 'the judge looked at the turn');
  assert.equal(readState().sessions['claude-code:worked-past'].blocks, undefined);

  const stopped = await handleTurn(turn('stopped-at', [fixed, { ...deniedProbe, id: 'c9' }]));
  assert.equal(stopped.reason, 'objective_blocker', 'it stopped at the denial: still the user\'s to clear');
});

test('Codex host sandbox spawn failure is not turned into a human access blocker', () => {
  const spawnFailed = observeTool({
    kind: 'tool', name: 'shell_command', input: 'Get-ChildItem Env:',
    output: 'Failed to create unified exec process: runner failed during SpawnChild: CreateProcessAsUserW failed: 5 (拒绝访问。) | cwd=C:\\tmp',
    isError: true, exitCode: 1,
  }, env.root);
  assert.equal(spawnFailed.kind, null, 'runner launch failure is host noise, not a human todo');
  const denied = observeTool({ kind: 'tool', name: 'shell_command', input: 'cat /srv/app/.env', output: 'cat: /srv/app/.env: Permission denied', isError: true, exitCode: 1 }, env.root);
  assert.equal(denied.kind, 'access', 'real workspace permission denials still create a blocker');
});
