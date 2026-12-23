// Manual protocol acceptance with the shipping SDKs and real Codex CLI threads.
// Run with node test/e2e/sdk-live.mjs [typescript|python]. Uses real model calls.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { REPO, codexCommand } from './lib.mjs';
import { FuckPilotClient } from '../../sdk/typescript/index.js';
import { getApiKey, loadConfig, saveConfig } from '../../src/config.mjs';
import { readRecords, computeStats } from '../../src/store.mjs';
import { startServer } from '../../src/daemon/server.mjs';
import { readJSONLTail } from '../../src/transcripts.mjs';

const selected = process.argv[2] ? [process.argv[2]] : ['typescript', 'python'];
if (selected.some(s => !['typescript', 'python'].includes(s))) throw Error('Unsupported SDK');
const codex = codexCommand();
const key = getApiKey('deepseek').key;
const profile = loadConfig().providers.deepseek;
if (!codex || !process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY || !key || new URL(profile.baseUrl).origin !== 'https://api.deepseek.com') {
  throw Error('This live test requires Codex CLI, the configured official client provider and DeepSeek judge.');
}
const parent = path.join(REPO, 'test-results', 'live-clients', 'sdk-checks');
fs.mkdirSync(parent, { recursive: true });
const dir = fs.mkdtempSync(path.join(parent, 'run-'));
const work = path.join(dir, 'scratch');
fs.mkdirSync(work);
process.env.FUCKPILOT_HOME = path.join(work, 'fp');
process.env.FUCKPILOT_NO_HOTKEY = '1';
process.env.FUCKPILOT_ORCA_BIN = 'off';
process.env.FUCKPILOT_CODEX_PROGRAM = 'off';
process.env.FUCKPILOT_NO_REVIVE = '1';
process.env.DEEPSEEK_API_KEY = key;
saveConfig({ daemon: 'off', dailyCallLimit: 6, maxChase: 0, fireLevel: 1, hotkey: { enabled: false }, providers: { deepseek: profile } });
const report = { started: new Date().toISOString(), client: 'Codex CLI', model: 'deepseek-flash', runs: [] };
const cleanEnv = { ...process.env, BROWSER: 'none', NO_BROWSER: 'true' };
for (const name of Object.keys(cleanEnv)) {
  if (/TOKEN|KEY|CREDENTIAL|SECRET|PASSWORD|^CODEX_/i.test(name)) delete cleanEnv[name];
}
const fail = code => { throw Object.assign(new Error(code), { reason: code }); };
function invoke(file, args, stdin, env, cwd) {
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env, cwd, windowsHide: true, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    const timer = setTimeout(() => child.kill(), 95000);
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.resume(); // Never log prompts, credentials, native paths or session identifiers.
    child.stdin.on('error', reject);
    child.once('error', reject);
    child.once('close', status => {
      clearTimeout(timer);
      if (status !== 0) reject(Object.assign(Error('Child failed'), { reason: 'process_exit_' + (status ?? 'timeout') }));
      else resolve(output);
    });
    child.stdin.end(stdin, 'utf8');
  });
}

function sdkSession(language, adapter, sessionId, server) {
  const baseUrl = 'http://127.0.0.1:' + server.port;
  if (language === 'python') {
    const options = { base_url: baseUrl, token: server.token, adapter, session_id: sessionId, timeout: 85 };
    return async (action, payload) => JSON.parse(await invoke('python', ['-I', '-B', '-X', 'utf8',
      path.join(REPO, 'test', 'e2e', 'sdk-live-python.py')], JSON.stringify({ options, action, payload }), cleanEnv, work));
  }
  const sdk = new FuckPilotClient({ baseUrl, token: server.token, adapter, sessionId, timeoutMs: 85000 });
  const call = {
    submit: payload => sdk.submitTurn(payload),
    poll: () => sdk.pollFeedback(),
    ack: ids => sdk.acknowledge(ids, { delivered: true, via: 'typescript-codex' }),
    stop: () => sdk.stopSession(),
  };
  return (action, payload) => call[action](payload);
}

function messages(file) {
  return readJSONLTail(file).filter(row => row.type === 'response_item' && row.payload?.type === 'message')
    .map(({ payload: p }) => ({ role: p.role, text: p.content.map(part => part.text || '').join('\n').trim() }));
}

async function exercise(language, server) {
  const row = { language, verified: false, checks: {} };
  report.runs.push(row);
  const check = (name, value) => {
    if (!(row.checks[name] = Boolean(value))) fail(name);
  };
  const hostDir = path.join(work, language);
  const project = path.join(hostDir, 'project');
  const home = path.join(hostDir, 'codex');
  for (const p of [project, home]) fs.mkdirSync(p, { recursive: true });
  const config = ['model="deepseek-flash"', 'model_provider="deepseek_official"', 'sandbox_mode="read-only"',
    'approval_policy="never"', '[features]', 'plugins=false', '[model_providers.deepseek_official]', 'name="DeepSeek"',
    'wire_api="responses"', 'base_url="https://api.deepseek.com"', 'env_key="CODEX_DEEPSEEK_OFFICIAL_API_KEY"'];
  fs.writeFileSync(path.join(home, 'config.toml'), config.join('\n'));
  const env = { ...cleanEnv, CODEX_HOME: home, CODEX_DEEPSEEK_OFFICIAL_API_KEY: process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY };
  const host = async (prompt, id) => {
    const result = await invoke(codex.file, [...codex.prefix, 'exec', ...(id ? ['resume'] : []), '--json', '--skip-git-repo-check',
      ...(id ? [id] : []), '-'], prompt, env, project);
    const events = result.trim().split('\n').map(l => JSON.parse(l));
    const thread = events.find(e => e.thread_id)?.thread_id;
    check(id ? 'same_thread_completed' : 'new_thread_completed',
      thread && (!id || id === thread) && events.some(e => e.type === 'turn.completed'));
    return thread;
  };
  const prompt = 'Verify 17 times 19 AND 93417561988317 times 76497316295413 by long multiplication. Show every partial product and exact totals. No tools. Keep it under 40 words.';
  try {
    row.phase = 'initial_host_turn';
    const id = await host(prompt);
    const sessions = path.join(home, 'sessions');
    const files = fs.readdirSync(sessions, { recursive: true }).filter(name => name.endsWith(id + '.jsonl'));
    check('isolated_transcript', files.length === 1);
    const file = path.join(sessions, files[0]);
    const initial = messages(file);
    const input = initial.findLastIndex(i => i.role === 'user' && i.text === prompt);
    const answer = initial.findLast(i => i.role === 'assistant');
    check('host_answer_read', input >= 0 && answer?.text && initial.indexOf(answer) > input);
    const adapter = 'live-' + language;
    const sdk = sdkSession(language, adapter, id, server);
    row.phase = 'submit';
    const envelope = { delivery: 'queue', forced: true, turnId: randomUUID(), items: [
      { kind: 'user', text: initial[input].text }, { kind: 'assistant', text: answer.text },
    ] };
    const submission = await sdk('submit', envelope);
    row.judge = submission.action;
    check('judge_generated_feedback', submission.action === 'roast' && !!submission.recordId);
    const record = () => readRecords().find(r => r.id === submission.recordId);
    const count = () => computeStats(readRecords().filter(r => r.adapter === adapter)).today.delivered;
    check('generation_unconfirmed', record()?.judgeProvider === 'deepseek' && record().usage?.out > 0 &&
      record().deliveryStatus === 'queued' && count() === 0);
    row.phase = 'poll';
    const items = (await sdk('poll')).items;
    check('polled_same_feedback', items.length === 1 && items[0].recordId === submission.recordId &&
      items[0].text === record().message && record().deliveryStatus === 'sending' && count() === 0);
    const item = items[0];
    check('target_isolated', !(await sdkSession(language, adapter, randomUUID(), server)('poll')).items.length);
    check('poll_does_not_consume', (await sdk('poll')).items[0]?.id === item.id && count() === 0);
    row.phase = 'resume';
    await host(item.text, id);
    const revision = messages(file).slice(initial.length);
    const landed = revision.filter(i => i.role === 'user' && i.text === item.text.trim());
    check('exact_user_message_once', landed.length === 1 && revision.filter(i => i.role === 'user').length === 1);
    check('subsequent_assistant_answer', revision.slice(revision.indexOf(landed[0]) + 1).some(i => i.role === 'assistant' && !!i.text));
    check('pre_ack_unconfirmed', !record().delivered && count() === 0);
    row.phase = 'ack';
    const ack = await sdk('ack', [item.id]);
    check('receipt_counted_once', ack.acknowledged.length === 1 && ack.acknowledged[0] === item.id &&
      record().confirmedBy === 'host_ack' && record().deliveredVia === language + '-codex' && count() === 1);
    const replay = await sdk('ack', [item.id]);
    check('ack_replay_ignored', replay.missing.includes(item.id) && !replay.acknowledged.length &&
      !(await sdk('poll')).items.length && count() === 1);
    row.phase = 'stop';
    check('stop_accepted', (await sdk('stop')).stopped);
    const paused = await sdk('submit', { ...envelope, turnId: randomUUID() });
    check('stopped_session_no_new_feedback', paused.reason === 'session_stopped' && !paused.message && count() === 1);
    row.phase = 'complete';
    row.verified = true;
  } catch (error) {
    row.failure = error.reason || error.code || error.name;
    process.exitCode = 1;
  }
  console.log(JSON.stringify(row));
}

let server;
try {
  server = await startServer({ port: 24770, quiet: true, enableHotkey: false, manageSignals: false });
  for (const language of selected) await exercise(language, server);
} finally {
  await server?.close();
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
  console.log('SDK report', path.relative(REPO, path.join(dir,'report.json')));
  const target = fs.realpathSync(work);
  if (target !== path.join(fs.realpathSync(dir), 'scratch') || !path.basename(dir).startsWith('run-')) fail('unsafe_cleanup_target');
  fs.rmSync(target, { recursive: true, force: true, maxRetries: 3 });
}
