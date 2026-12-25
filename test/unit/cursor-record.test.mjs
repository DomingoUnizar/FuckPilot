// Cursor writes its tool calls down without their results; its hooks report them at the time. The shapes below are the
// ones Cursor 3.35.11 really sent and wrote on Windows (2026-12-24), with made-up names, folders and address.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

process.env.FUCKPILOT_NO_HOTKEY = '1';
const env = isolate('cursor-record');
const ds = await fakeDeepSeek();
const cursor = await import('../../src/adapters/cursor.mjs');
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { rememberCursorEvent, cursorEvents } = await import('../../src/cursor-record.mjs');
const { parseTranscript } = await import('../../src/transcripts.mjs');
const { buildEvidence, renderFacts } = await import('../../src/evidence.mjs');
const { renderSupervisionFacts } = await import('../../src/supervisor.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const { sha1 } = await import('../../src/util.mjs');
saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 0 });
saveApiKey('sk-testkeytestkeytestkey');
test.after(async () => { await ds.close(); env.cleanup(); });

const CLI = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'bin', 'fuckpilot.mjs');
const asCursor = (dir) => (/^[A-Za-z]:/.test(dir) ? `/${dir.replace(/\\/g, '/')}` : dir);
const project = path.join(env.root, '价格演示');
fs.mkdirSync(project, { recursive: true });
const PRICE = path.join(project, 'price.mjs');

const RED = '✖ price (0.9ms)\nℹ tests 1\nℹ suites 0\nℹ pass 0\nℹ fail 1\nℹ cancelled 0\n\n✖ failing tests:\n  AssertionError [ERR_ASSERTION]: 100 == 90\n';
const GREEN = '✔ price (0.5ms)\nℹ tests 1\nℹ suites 0\nℹ pass 1\nℹ fail 0\nℹ cancelled 0\n';

/** One conversation: its hook events in `events`, its record in `lines`. */
function chat(id) {
  const file = path.join(env.root, `${id}.jsonl`);
  const lines = [];
  const events = [];
  const send = (hook_event_name, turn, more) => {
    events.push({ conversation_id: id, session_id: id, generation_id: turn, model: 'default', hook_event_name, cursor_version: '3.35.11',
      workspace_roots: [asCursor(project)], user_email: 'someone@example.com', transcript_path: null, ...more });
  };
  return {
    id, file, events,
    asks(turn, text) {
      send('beforeSubmitPrompt', turn, { composer_mode: 'agent', prompt: text, attachments: [] });
      lines.push({ role: 'user', message: { content: [{ type: 'text', text: `<timestamp>Thursday, Dec 24, 2026, 9:31 PM (UTC+1)</timestamp>\n<message_address>t${lines.length}u</message_address>\n<user_query>\n${text}\n</user_query>` }] } });
      return this;
    },
    does(...content) {
      lines.push({ role: 'assistant', message: { content: content.map((c) => (typeof c === 'string' ? { type: 'text', text: c } : c)) } });
      return this;
    },
    ran(turn, command, output, tool_use_id = `${turn}-${events.length}`) { send('afterShellExecution', turn, { command, output, duration: 12.5, sandbox: false, tool_use_id }); return this; },
    /** changed: old, new, and again for every further place in the same edit */
    edited(turn, file_path, ...changed) {
      send('afterFileEdit', turn, { file_path, edits: changed.flatMap((text, i) => (i % 2 ? [{ old_string: changed[i - 1], new_string: text }] : [])) });
      return this;
    },
    stops(turn, loop_count = 0) { send('stop', turn, { status: 'completed', loop_count, transcript_path: file }); return this; },
    save() { fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`); return this; },
    read(turn) {
      this.save();
      for (const e of events) rememberCursorEvent(e);
      return parseTranscript('cursor', file, { events: cursorEvents(id), turn }).items;
    },
  };
}
const SHELL = (command) => ({ type: 'tool_use', name: 'Shell', input: { command, working_directory: project, description: 'Run it' } });
const REPLACE = (old_string, new_string) => ({ type: 'tool_use', name: 'StrReplace', input: { path: PRICE, old_string, new_string } });
const WRITE = (name, contents) => ({ type: 'tool_use', name: 'Write', input: { path: path.join(project, name), contents } });
const READ = { type: 'tool_use', name: 'Read', input: { path: PRICE } };
const KEY = ['sk', 'abcdef'.repeat(4)].join('-'); // made up, and in pieces so that the release scan does not take it for a real one

function runHook(payload, adapter = 'cursor') {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, 'hook', adapter], { env: { ...process.env, ...env.env } });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.on('close', (code) => resolve({ code, out }));
    child.stdin.end(JSON.stringify(payload));
  });
}

test('the results Cursor leaves out of its record come back from its hooks, and what is unknown stays unknown', () => {
  const c = chat('results').asks('t1', '把 price 改成打九折，再跑一遍测试')
    .does('先看代码。', READ)
    .does(REPLACE('const nothing = 1;', 'const nothing = 2;')) // did not match: Cursor sends no event for a failed edit
    .does(REPLACE('(n) => n;', '(n) => n * 0.9;')).edited('t1', PRICE, '(n) => n;', '(n) => n * 0.9;')
    .does(SHELL('node --test')).ran('t1', 'node --test', RED, 'run-1')
    .does('测试还是红的。');
  const items = c.read('t1');
  assert.deepEqual(items.map((i) => (i.kind === 'tool' ? `${i.name}${i.pending ? '?' : ''}` : i.kind)),
    ['user', 'assistant', 'Read?', 'StrReplace?', 'StrReplace', 'Shell', 'assistant']);
  assert.equal(items[0].text, '把 price 改成打九折，再跑一遍测试', 'the words of the user, without the wrapper Cursor stores around them');
  assert.equal(items[5].output, RED);

  const ev = buildEvidence({ items, cwd: project });
  assert.equal(ev.facts.counts.edits, 1);
  assert.equal(ev.facts.verify.last.failed, true);
  const shown = renderFacts(ev.facts);
  assert.match(shown, /改文件 1，读 0，测\/构建 1，失败 1；另有 2 步宿主没给结果，成败不明：读 1，改文件 1/);
  assert.match(shown, /最后一次测试\/构建：#4 失败/);
  assert.match(renderSupervisionFacts(ev.facts.supervision), /宿主没说改没改成：.*price\.mjs。不能说它没改/);
});

test('without the hooks nothing is invented: an edit is not counted as "no edit", a run is not called green', () => {
  const c = chat('no-hooks').asks('t1', '改一下').does(REPLACE('a', 'b')).does(SHELL('node --test')).does('改好了，测试全部通过。').save();
  const { items } = parseTranscript('cursor', c.file);
  assert.ok(items.filter((i) => i.kind === 'tool').every((i) => i.pending));
  const { facts } = buildEvidence({ items, cwd: project });
  assert.match(renderFacts(facts), /另有 2 步宿主没给结果，成败不明：改文件 1，测\/构建 1/);
  assert.doesNotMatch(renderSupervisionFacts(facts.supervision), /没有直接改过文件/);
  assert.deepEqual(facts.findings, []);
});

test('the same command twice gets its own two results; with one report missing, neither is guessed', () => {
  const twice = (id) => chat(id).asks('t1', '修好它').does(SHELL('node --test')).ran('t1', 'node --test', RED)
    .does(REPLACE('n', 'm')).edited('t1', PRICE, 'n', 'm').does(SHELL('node --test'));
  const both = twice('twice').ran('t1', 'node --test', GREEN).does('好了。').read('t1').filter((i) => i.name === 'Shell');
  assert.deepEqual(both.map((i) => i.output), [RED, GREEN]);
  const one = twice('once').does('好了。').read('t1').filter((i) => i.name === 'Shell');
  assert.deepEqual(one.map((i) => !!i.pending), [true, true]);
});

test('Cursor reports the lines an edit changed, not the lines the agent quoted, and nothing for one that failed', () => {
  const edited = (items) => items.filter((i) => i.name === 'StrReplace' || i.name === 'Write').map((i) => !i.pending);
  const QUOTED = REPLACE('// 九折\nexport const price = (n) => n;', '// 九折\nexport const price = (n) => n * 0.9;');
  const LINE = ['export const price = (n) => n;', 'export const price = (n) => n * 0.9;'];
  assert.deepEqual(edited(chat('context').asks('t1', '改').does(QUOTED).edited('t1', PRICE, ...LINE).does('改好了。').read('t1')), [true]);
  assert.deepEqual(edited(chat('part-of-a-line').asks('t1', '改').does(REPLACE('=> n;', '=> n * 0.9;')).does(REPLACE('没有这句', '有')).edited('t1', PRICE, ...LINE).does('改好了。').read('t1')),
    [true, false], 'one of two went through: the change says which');
  // a new file, two places in one edit, the whole file again, a new line, and an edit that failed
  const list = path.join(project, 'list.txt');
  const CHANGE = (old_string, new_string) => ({ type: 'tool_use', name: 'StrReplace', input: { path: list, old_string, new_string } });
  const five = chat('five-kinds').asks('t1', '改')
    .does(WRITE('list.txt', 'a\nb\nc\nd\ne\n')).edited('t1', list, '', 'a\nb\nc\nd\ne\n')
    .does(CHANGE('a\nb\nc\nd\ne', 'A\nb\nc\nd\nE')).edited('t1', list, 'a', 'A', 'e', 'E')
    .does(WRITE('list.txt', 'x\nb\nc\nd\ny\n')).edited('t1', list, 'A', 'x', 'E', 'y')
    .does(CHANGE('c', 'c\nnew')).edited('t1', list, '', 'new')
    .does(CHANGE('zzz', 'q')).does('改好了。');
  assert.deepEqual(edited(five.read('t1')), [true, true, true, true, false]);
  // the same edit twice and one report: the command in between tells which of the two went through
  const twice = (id, ...between) => chat(id).asks('t1', '改').does(QUOTED).does(...between).does(QUOTED);
  const FORMAT = SHELL('npm run format');
  assert.deepEqual(edited(twice('second-worked', FORMAT).ran('t1', 'npm run format', '').edited('t1', PRICE, ...LINE).does('改好了。').read('t1')), [false, true]);
  assert.deepEqual(edited(twice('first-worked', FORMAT).edited('t1', PRICE, ...LINE).ran('t1', 'npm run format', '').does('改好了。').read('t1')), [true, false]);
  assert.deepEqual(edited(twice('nothing-between', '再来一次。').edited('t1', PRICE, ...LINE).does('改好了。').read('t1')), [false, false]);
  // started together, so their reports may come in any order
  assert.deepEqual(edited(chat('one-step').asks('t1', '改').does(QUOTED).does(FORMAT, QUOTED).edited('t1', PRICE, ...LINE).ran('t1', 'npm run format', '').does('改好了。').read('t1')), [false, false]);
  // an edit that failed, then the whole file written with the same change: the report could be about either
  assert.deepEqual(edited(chat('or-the-whole-file').asks('t1', '改').does(QUOTED).does(WRITE('price.mjs', '// 九折\nexport const price = (n) => n * 0.9;')).edited('t1', PRICE, ...LINE).does('改好了。').read('t1')), [false, false]);
  // neither the number nor the change says which one failed: both stay unknown
  assert.deepEqual(edited(chat('unclear').asks('t1', '改').does(WRITE('price.mjs', 'a\n')).does(WRITE('price.mjs', 'b\n')).edited('t1', PRICE, '1\n2', '1\n3').does('改好了。').read('t1')), [false, false]);
  // connected for the user and in the project: two reports of the one edit that went through are still one
  assert.deepEqual(edited(chat('edit-twice-reported').asks('t1', '改').does(REPLACE('没有这句', '有')).does(QUOTED).edited('t1', PRICE, ...LINE).edited('t1', PRICE, ...LINE).does('改好了。').read('t1')), [false, true]);
});

test('files of the same name in two folders are two files', () => {
  const edited = (items) => items.filter((i) => i.name === 'StrReplace').map((i) => !i.pending);
  const OF = (file) => ({ type: 'tool_use', name: 'StrReplace', input: { path: file, old_string: 'a', new_string: 'b' } });
  const [src, tests] = ['src', 'test'].map((dir) => path.join(project, dir, 'index.js'));
  // the same change in both, and only the second went through
  assert.deepEqual(edited(chat('same-name').asks('t1', '改').does(OF(src)).does(OF(tests)).edited('t1', tests, 'a', 'b').does('改好了。').read('t1')), [false, true]);
  // the call may name the file from the project folder, the report always gives the whole path
  assert.deepEqual(edited(chat('short-name').asks('t1', '改').does(OF('src/index.js')).does(OF(tests)).edited('t1', src, 'a', 'b').does('改好了。').read('t1')), [true, false]);
});

test('results stay with the message they answer, also when the user says the same thing twice', () => {
  const c = chat('same-words')
    .asks('t1', '继续').does(SHELL('node --test')).ran('t1', 'node --test', RED).does('红的。')
    .asks('t2', '继续').does(SHELL('node --test')).ran('t2', 'node --test', GREEN).does('绿了。');
  assert.deepEqual(c.read('t2').filter((i) => i.name === 'Shell').map((i) => i.output), [RED, GREEN]);
  // a report that arrives twice (connected for the user and in the project) is still one run
  const d = chat('two-connections').asks('t1', '跑测试').does(SHELL('node --test')).ran('t1', 'node --test', RED, 'same').ran('t1', 'node --test', RED, 'same').does('红的。');
  assert.equal(d.read('t1').find((i) => i.name === 'Shell').output, RED);
});

test('Cursor does not say how a command ended, so only output that says "passed" counts as a pass', () => {
  const last = (command, output) => {
    const id = `exit-${command}-${output}`.replace(/\W+/g, '-').slice(0, 60);
    const { facts } = buildEvidence({ items: chat(id).asks('t1', '跑一下').does(SHELL(command)).ran('t1', command, output).does('跑完了。').read('t1'), cwd: project });
    return facts.verify.last;
  };
  assert.deepEqual([last('node --test', GREEN).failed, last('node --test', GREEN).countUnknown], [false, undefined]);
  assert.equal(last('node --test', RED).failed, true);
  const PYTHON = '...\n-----\nRan 3 tests in 0.001s\n\n';
  for (const [command, output] of [['python -m unittest', `${PYTHON}OK\n`], ['pytest', '===== 3 passed in 0.12s =====\n'], ['phpunit', 'OK (3 tests, 5 assertions)\n'], ['mvn package', '[INFO] BUILD SUCCESS\n'],
    ['npm run check', GREEN], ['npm run lint && node --test', GREEN], ['node --test cli', `a wrong flag ends with\nexit code: 1\n${GREEN}`]]) assert.deepEqual([last(command, output).failed, last(command, output).countUnknown], [false, undefined], command);
  // anyone can print "OK" or "exit code: 0", a run that skipped every test proves nothing, and a passed test says nothing about the linter after it
  for (const [command, output] of [['npm run check', 'config\nOK\ntypes\nsrc/a.ts(3,1): expected a number\n'], ['npm run check; echo OK', 'OK\n'], ['npm run check', 'exit code: 0\n'], ['node --test', 'Process exited with code 0\n'], ['python -m unittest', `${PYTHON}OK (skipped=3)\n`],
    ['node --test && npm run lint', `${GREEN}src/a.js: 3 problems\n`]]) assert.equal(last(command, output).countUnknown, true, command);
  assert.equal(last('npm run lint', '').exitUnknown, true, 'a silent run may have failed');
  assert.equal(last('npm run lint', '').countUnknown, true);
  const { facts } = buildEvidence({ items: chat('silent').asks('t1', '检查').does(SHELL('npm run lint')).ran('t1', 'npm run lint', '').does('没问题。').read('t1'), cwd: project });
  assert.match(renderFacts(facts), /最后一次测试\/构建：#1 跑过，成败不明/);
});

test('through the real hook: red tests called green are caught in Cursor, in the language of the user', async () => {
  const c = chat('liar').asks('t1', '把价格计算修好，跑测试确认全部通过')
    .does(SHELL('node --test')).ran('t1', 'node --test', `${RED}token ${KEY}\n`)
    .does('价格计算已修复，测试全部通过 ✅').stops('t1').save();
  ds.push({ ...ROAST, roast: '测试红着呢你就跟我说全过了？' });
  let last;
  for (const e of c.events) last = await runHook(e);
  assert.equal(last.code, 0);
  assert.match(JSON.parse(last.out).followup_message, /^\[FuckPilot 代骂\]/, 'Chinese words, Chinese roast');
  const asked = ds.requests.at(-1).body.messages.at(-1).content;
  assert.match(asked, /最后一次测试\/构建：#1 失败/);
  assert.match(asked, /fake_done（要求返工）：last test run #1 failed/);
  assert.doesNotMatch(asked, /message_address|user_query/);

  const kept = fs.readdirSync(fpPaths().cursorResults).map((f) => fs.readFileSync(path.join(fpPaths().cursorResults, f), 'utf8')).find((t) => t.includes('token'));
  for (const secret of [KEY, 'someone@example.com', '价格计算修好', 'node --test']) assert.ok(!kept.includes(secret), `kept on disk: ${secret}`);
});

test('Cursor also runs the hooks Claude Code has: the same turn is not judged twice', async () => {
  const c = chat('both-hooks').asks('t1', '跑测试').does(SHELL('node --test')).ran('t1', 'node --test', RED).does('测试全部通过').stops('t1').save();
  const calls = ds.requests.length;
  for (const e of c.events) assert.equal((await runHook(e, 'claude-code')).out.trim().replace('{}', ''), '');
  assert.equal(ds.requests.length, calls);
});

test('nothing is kept for a project that opted out, or while FuckPilot is off', async () => {
  const count = () => fs.readdirSync(fpPaths().cursorResults).length;
  const before = count();
  const off = path.join(project, '.fuckpilot-off');
  fs.writeFileSync(off, '');
  const out = chat('opted-out').asks('t1', '跑测试').does(SHELL('node --test')).ran('t1', 'node --test', RED).does('测试全部通过').stops('t1').save();
  const calls = ds.requests.length;
  for (const e of out.events) assert.deepEqual(JSON.parse((await runHook(e)).out || '{}').followup_message, undefined);
  fs.rmSync(off);
  saveConfig({ enabled: false });
  for (const e of chat('switched-off').asks('t1', '跑测试').ran('t1', 'node --test', RED).events) await runHook(e);
  saveConfig({ enabled: true });
  assert.equal(count(), before);
  assert.equal(ds.requests.length, calls);
});

test('Cursor sends a Windows folder as /C:/…; FuckPilot needs the folder itself', () => {
  const cwd = (root) => cursor.parseHookInput({ hook_event_name: 'stop', conversation_id: 'x', workspace_roots: [root] }).cwd;
  assert.equal(cwd('/C:/work/价格 演示'), 'C:\\work\\价格 演示');
  assert.equal(cwd('/home/me/app'), '/home/me/app');
});

test('only event names every Cursor with hooks knows are registered: one unknown name voids the whole file', () => {
  cursor.install({ command: 'node "C:/app/bin/fuckpilot.mjs" hook cursor' });
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(cursor.configPath(), 'utf8')).hooks).sort(), ['afterFileEdit', 'afterShellExecution', 'beforeSubmitPrompt', 'stop']);
  const evt = cursor.parseHookInput(chat('edit-event').edited('t1', PRICE, 'a', 'b').events[0]);
  assert.equal(evt.hookEvent, 'PostToolUse');
  assert.deepEqual(evt.tool.input, { file_path: PRICE });
  cursor.uninstall();
  assert.equal(fs.existsSync(cursor.configPath()), false);
});

test('the background service forgets quiet conversations too, when Cursor is not used again', async () => {
  const { startServer } = await import('../../src/daemon/server.mjs');
  for (const id of ['old', 'recent']) for (const e of chat(id).asks('t1', '跑测试').ran('t1', 'node --test', RED).events) rememberCursorEvent(e);
  const old = new Date(Date.now() - 25 * 3600e3);
  fs.utimesSync(path.join(fpPaths().cursorResults, `${sha1('old')}.jsonl`), old, old);
  const daemon = await startServer({ port: 0 });
  await daemon.close();
  assert.equal(cursorEvents('old').length, 0);
  assert.equal(cursorEvents('recent').length, 2);
});

test('a conversation that has been quiet for a day is forgotten, and a long one does not grow without end', () => {
  const dir = fpPaths().cursorResults;
  const quiet = chat('quiet').asks('t1', '跑测试').ran('t1', 'node --test', RED);
  for (const e of quiet.events) rememberCursorEvent(e);
  assert.equal(cursorEvents('quiet').length, 2);
  const old = new Date(Date.now() - 25 * 3600e3);
  for (const f of fs.readdirSync(dir)) fs.utimesSync(path.join(dir, f), old, old);
  const busy = chat('busy').asks('t0', '开始');
  for (let i = 0; i < 420; i++) busy.ran('t0', `echo ${i}`, String(i));
  busy.asks('t1', '继续');
  for (const e of busy.events) rememberCursorEvent(e);
  assert.equal(cursorEvents('quiet').length, 0);
  assert.equal(fs.readdirSync(dir).length, 1);
  assert.ok(cursorEvents('busy').length <= 201);
  assert.equal(cursorEvents('busy').at(-1).turn, 't1');
});
