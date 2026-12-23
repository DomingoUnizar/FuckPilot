// "Is FuckPilot on, and how do I make it stop?": first-roast notice, in-chat stop, scoped pauses,
// status output and install-time consent. Hooks and CLI run as real child processes in a fake home.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('control');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey, loadConfig } = await import('../../src/config.mjs');
const { readState } = await import('../../src/store.mjs');
const { parseControlCommand, setMute, muteSummary, findSessionKey, muteMessage, firstNoticeLine } = await import('../../src/mute.mjs');
const { parseAdapterChoice } = await import('../../src/consent.mjs');
const SCRIPT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'en' });
saveApiKey('sk-testkeytestkeytestkey');
const transcript = path.join(env.root, 't.jsonl');
writeClaudeTranscript(transcript, { request: 'add input validation', toolCmd: 'npm test', toolOut: 'FAIL 2 failed', toolError: true, final: 'Done! All tests pass.' });

function run(args, payload, extraEnv = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env, ...env.env, ...extraEnv } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(payload === undefined ? '' : typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}
const hook = (adapter, payload) => run(['hook', adapter], payload);
const stop = (session, extra = {}) => ({ hook_event_name: 'Stop', session_id: session, transcript_path: transcript, cwd: env.root, stop_hook_active: false, last_assistant_message: 'Done! All tests pass.', ...extra });
const prompt = (session, text) => ({ hook_event_name: 'UserPromptSubmit', session_id: session, transcript_path: transcript, cwd: env.root, prompt: text });

test('parseControlCommand: explicit zh/en/es commands, whole message only', () => {
  const off = (scope, lang = null) => ({ action: 'off', scope, lang });
  assert.deepEqual(parseControlCommand('/fp off'), off('global'));
  assert.deepEqual(parseControlCommand('  /fp off session '), off('session'));
  assert.deepEqual(parseControlCommand('fuckpilot off agent'), off('agent'));
  assert.deepEqual(parseControlCommand('/fp on all'), { action: 'on', scope: 'global', lang: null });
  assert.deepEqual(parseControlCommand('FuckPilot, shut up!'), off('global', 'en'));
  assert.deepEqual(parseControlCommand('fuckpilot 闭嘴'), off('global', 'zh'));
  assert.deepEqual(parseControlCommand('fuckpilot闭嘴 本会话'), off('session', 'zh'));
  assert.deepEqual(parseControlCommand('fuckpilot cállate'), off('global', 'es'));
  assert.deepEqual(parseControlCommand('Fuckpilot callate esta sesión'), off('session', 'es'));
  for (const s of [
    'shut up', 'please fuckpilot shut up', 'why does fuckpilot shut up the build?', 'fp off the build', '/fp offx',
    'fuckpilot off\nand fix the tests', '[FuckPilot roast]\nfuckpilot off', '', null, 'x'.repeat(200),
  ]) assert.equal(parseControlCommand(s), null, String(s));
});

test('setMute: global, agent and session scopes, and the status summary', () => {
  setMute({ action: 'off', scope: 'agent', adapterId: 'codex' });
  setMute({ action: 'off', scope: 'session', adapterId: 'claude-code', sessionKey: 'claude-code:s-9' });
  let m = muteSummary(loadConfig(), readState());
  assert.equal(m.enabled, true);
  assert.deepEqual(m.pausedAgents, ['codex']);
  assert.deepEqual(m.mutedSessions.map((s) => s.key), ['claude-code:s-9']);
  assert.equal(findSessionKey('s-9'), 'claude-code:s-9');
  assert.equal(findSessionKey('nope'), null);
  setMute({ action: 'on', scope: 'agent', adapterId: 'codex' });
  setMute({ action: 'on', scope: 'session', sessionKey: 'claude-code:s-9' });
  setMute({ action: 'off', scope: 'global' });
  m = muteSummary(loadConfig(), readState());
  assert.equal(m.enabled, false);
  assert.deepEqual(m.pausedAgents, []);
  assert.deepEqual(m.mutedSessions, []);
  // resuming one session while the global switch is off says so
  assert.match(muteMessage({ action: 'on', scope: 'session', adapterId: 'claude-code', lang: 'en' }), /global switch is still paused/);
  setMute({ action: 'on', scope: 'global' });
});

test('notice and confirmations exist in zh, en and es', () => {
  assert.match(firstNoticeLine('claude-code', 'zh-CN'), /FuckPilot.*Claude Code.*fuckpilot 闭嘴.*fuckpilot off/);
  assert.match(firstNoticeLine('claude-code', 'en'), /fuckpilot shut up.*fuckpilot off/);
  assert.match(firstNoticeLine('cursor', 'es-AR'), /fuckpilot cállate.*fuckpilot off/);
  assert.match(muteMessage({ action: 'off', scope: 'global', lang: 'zh' }), /暂停.*fuckpilot on/);
  assert.match(muteMessage({ action: 'off', scope: 'agent', adapterId: 'codex', lang: 'es' }), /pausa.*fuckpilot on --agent codex/);
});

test('first roast in each agent carries the notice once; later roasts are clean', async () => {
  ds.push(ROAST);
  let out = JSON.parse((await hook('claude-code', stop('first-1'))).out);
  assert.equal(out.decision, 'block');
  assert.match(out.systemMessage, /\nℹ️ This is FuckPilot auto-roasting Claude Code\. To stop it: type "fuckpilot shut up"/);
  // the roasted agent never gets the recipe for silencing FuckPilot
  assert.doesNotMatch(out.reason, /fuckpilot (off|shut up)/);

  ds.push(ROAST);
  out = JSON.parse((await hook('claude-code', stop('first-2'))).out);
  assert.equal(out.decision, 'block');
  assert.doesNotMatch(out.systemMessage, /ℹ️/);

  // Cursor has no user-only status line: the notice rides at the end of its first roast
  ds.push(ROAST);
  out = JSON.parse((await hook('cursor', { hook_event_name: 'stop', conversation_id: 'cur-first', workspace_roots: [env.root], last_assistant_message: 'Done! All tests pass!' })).out);
  assert.match(out.followup_message, /\[FuckPilot roast\][\s\S]*\n\nℹ️ .*fuckpilot off/);
  assert.ok(readState().firstNotice['claude-code'] && readState().firstNotice.cursor);
});

test('in-chat "fuckpilot shut up" pauses everything; the prompt never reaches the agent', async () => {
  const before = ds.requests.length;
  const r = await hook('claude-code', prompt('chat-1', 'fuckpilot shut up'));
  const out = JSON.parse(r.out);
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /FuckPilot paused for all agents\. Resume: type "\/fp on" or run fuckpilot on/);
  assert.equal(loadConfig().enabled, false);
  // a finished turn is not even judged while paused
  assert.equal((await hook('claude-code', stop('chat-1'))).out, '');
  assert.equal(ds.requests.length, before);

  const back = JSON.parse((await hook('claude-code', prompt('chat-1', '/fp on'))).out);
  assert.match(back.reason, /resumed for all agents/);
  assert.equal(loadConfig().enabled, true);
});

test('in-chat session and agent scopes only silence what they name', async () => {
  let out = JSON.parse((await hook('claude-code', prompt('scoped-a', 'fuckpilot 闭嘴 本会话'))).out);
  assert.match(out.reason, /已对本会话暂停.*「\/fp on session」.*fuckpilot on --session scoped-a/);
  assert.equal(readState().sessions['claude-code:scoped-a'].muted, true);
  assert.equal((await hook('claude-code', stop('scoped-a'))).out, '');
  ds.push(ROAST);
  assert.equal(JSON.parse((await hook('claude-code', stop('scoped-b'))).out).decision, 'block');

  out = JSON.parse((await hook('codex', { ...prompt('cx-1', 'fuckpilot cállate agente'), turn_id: 't1' })).out);
  assert.match(out.reason, /Codex.*"\/fp on agent".*fuckpilot on --agent codex/);
  assert.equal(loadConfig().adapters.codex, false);
  assert.equal((await hook('codex', { ...stop('cx-1'), turn_id: 't2' })).out, '{}');
  await hook('codex', { ...prompt('cx-1', '/fp on agent'), turn_id: 't3' });
  assert.equal(loadConfig().adapters.codex, true);
  await hook('claude-code', prompt('scoped-a', '/fp on session'));
  assert.equal(readState().sessions['claude-code:scoped-a'].muted, undefined);
});

test('the roasted agent cannot pause FuckPilot from its own output', async () => {
  ds.push(ROAST);
  // a Stop payload carries the agent's words, never the user's: "/fp off" there means nothing
  const out = JSON.parse((await hook('claude-code', stop('agent-says', { last_assistant_message: '/fp off' }))).out);
  assert.equal(out.decision, 'block');
  // a FuckPilot roast fed back as a prompt (Cursor follow-ups) is not a command either
  await hook('claude-code', prompt('agent-says', '[FuckPilot roast]\nfuckpilot off'));
  // nor is a continuation turn the hook itself started
  await hook('claude-code', { ...prompt('agent-says', '/fp off'), stop_hook_active: true });
  assert.equal(loadConfig().enabled, true);
  assert.equal(readState().sessions['claude-code:agent-says']?.muted, undefined);
});

test('CLI: off/on --agent/--session and status show who is paused', async () => {
  let r = await run(['off', '--agent', 'cursor'], undefined, { FUCKPILOT_UI_LANG: 'en' });
  assert.match(r.out, /Paused Cursor .*fuckpilot on --agent cursor/);
  r = await run(['off', '--session', 'scoped-b'], undefined, { FUCKPILOT_UI_LANG: 'en' });
  assert.match(r.out, /Paused session scoped-b/);
  r = await run(['off', '--agent', 'nope'], undefined, { FUCKPILOT_UI_LANG: 'en' });
  assert.equal(r.code, 1);
  r = await run(['status'], undefined, { FUCKPILOT_UI_LANG: 'en' });
  assert.match(r.out, /roasting/);
  assert.match(r.out, /Paused sessions:\n\s+⏸️\s+claude-code · scoped-b/);
  assert.match(r.out, /Pause: fuckpilot off/);
  assert.equal(loadConfig().adapters.cursor, false);
  await run(['on', '--agent', 'cursor']);
  await run(['on', '--session', 'scoped-b']);
  await run(['off']);
  r = await run(['status'], undefined, { FUCKPILOT_UI_LANG: 'en' });
  assert.match(r.out, /paused/);
  assert.match(r.out, /Resume: fuckpilot on/);
  await run(['on']);
  assert.deepEqual(muteSummary(), { enabled: true, pausedAgents: [], mutedSessions: [] });
});

test('install consent: Enter wires all, n none, numbers or names pick', () => {
  const found = [{ id: 'claude-code', name: 'Claude Code' }, { id: 'codex', name: 'Codex' }, { id: 'cursor', name: 'Cursor' }];
  assert.deepEqual(parseAdapterChoice('', found), ['claude-code', 'codex', 'cursor']);
  assert.deepEqual(parseAdapterChoice('Y', found), ['claude-code', 'codex', 'cursor']);
  assert.deepEqual(parseAdapterChoice('n', found), []);
  assert.deepEqual(parseAdapterChoice('1,3', found), ['claude-code', 'cursor']);
  assert.deepEqual(parseAdapterChoice('codex claudecode', found), ['codex', 'claude-code']);
  assert.equal(parseAdapterChoice('7', found), null);
  assert.equal(parseAdapterChoice('vim', found), null);
});

test('install asks which agents to wire, wires only those, and says how to undo', async () => {
  // a real install run as from a terminal: stdin flagged as a TTY, the answer typed on it
  const wrap = path.join(env.root, 'tty-wrap.mjs');
  fs.writeFileSync(wrap, "process.stdin.isTTY = true; process.argv.splice(1, 1); await import(new URL('file:///' + process.argv[1].replace(/\\\\/g, '/')).href);\n");
  fs.writeFileSync(path.join(env.claude, 'settings.json'), '{}');
  fs.writeFileSync(path.join(env.codex, 'config.toml'), '');
  const install = (codexProgram) => new Promise((resolve) => {
    const child = spawn(process.execPath, [wrap, SCRIPT, 'install', '--dev', '--no-autostart', '--no-start', '--no-key-prompt', '--no-extension-prompt', '--no-open'],
      { env: { ...process.env, ...env.env, FUCKPILOT_UI_LANG: 'en', FUCKPILOT_CODEX_PROGRAM: codexProgram } });
    let text = '';
    child.stdout.on('data', (d) => (text += d));
    child.on('close', () => resolve(text));
    child.stdin.end('codex\n');
  });
  // hooks that Codex does not run are not a connection, and the screen says what is left to do
  const alone = await install('off');
  assert.match(alone, /Codex\s+one step left/);
  assert.match(alone, /Settings › Hooks/);
  const out = await install(fileURLToPath(new URL('../fake-codex.mjs', import.meta.url)));
  assert.match(out, /Wire FuckPilot into these agents\?/);
  assert.match(out, /1\. Claude Code/);
  assert.match(out, /Claude Code\s+skipped by your choice/);
  assert.match(out, /✅ Codex\s+wired/);
  assert.match(out, /Allowed the 3 FuckPilot hooks in Codex/);
  assert.match(out, /fuckpilot uninstall/);
  assert.equal(fs.existsSync(path.join(env.claude, 'settings.json')) && JSON.parse(fs.readFileSync(path.join(env.claude, 'settings.json'), 'utf8')).hooks, undefined);
  assert.ok(fs.existsSync(path.join(env.codex, 'hooks.json')));
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
