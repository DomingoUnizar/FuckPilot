import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';

const env = isolate('orca');
const orca = await import('../../src/adapters/orca.mjs');
const { readJournalItems, evidenceItems } = await import('../../src/adapters/orca-journal.mjs');
const { buildFacts } = await import('../../src/facts.mjs');
const { createOrcaWatcher, orcaWatchEnabled } = await import('../../src/orca-watch.mjs');
const { appendRecord, readRecords, updateState } = await import('../../src/store.mjs');
const { sessionKeyOf } = await import('../../src/engine.mjs');

const A = 'orca_session_id:aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
const B = 'orca_session_id:bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbb2';
const C = 'orca_session_id:cccccccc-cccc-cccc-cccc-ccccccccccc3';
const D = 'orca_session_id:dddddddd-dddd-dddd-dddd-ddddddddddd4';
const E = 'orca_session_id:eeeeeeee-eeee-eeee-eeee-eeeeeeeeeee5';
const F = 'orca_session_id:ffffffff-ffff-ffff-ffff-fffffffffff6';
const G = 'orca_session_id:99999999-9999-9999-9999-999999999997';
const H = 'orca_session_id:88888888-8888-8888-8888-888888888888';

test('agent send is accepted from the public receipt, not from a guessed request id', () => {
  assert.equal(orca.acceptance({ ok: true, result: { status: 'accepted', receipt: { requestId: 'req-1', delivery: 'admitted_submitted' } } }).accepted, true);
  assert.equal(orca.acceptance({ ok: true, result: { accepted: true, requestId: 'req-2' } }).requestId, 'req-2');
  assert.equal(orca.acceptance({ ok: true, result: { status: 'queued' } }).accepted, false);
  assert.equal(orca.acceptance({ ok: true, result: {} }).accepted, false);
});

test('session ids stay on the public orca_session_id form', () => {
  assert.equal(orca.canonicalSessionId(A), A);
  assert.equal(orca.canonicalSessionId(A.slice('orca_session_id:'.length)), A);
  assert.equal(orca.canonicalSessionId('term_123'), null);
  assert.equal(orca.canonicalSessionId('not an id'), null);
  assert.equal(orca.canonicalSessionId(''), null);
});

test('a string workspace path is the session directory', () => {
  const [row] = orca.sessionsFromList({ result: { agents: [{ orcaSessionId: A, kind: 'chat', agent: 'claude', state: 'done', workspace: 'D:/work/demo' }] } });
  assert.equal(row.cwd, 'D:/work/demo');
  assert.equal(row.sessionId, A);
  const [fromId] = orca.sessionsFromList({ result: { agents: [{ orcaSessionId: B, kind: 'chat', agent: 'codex', state: 'done', workspace: 'format', worktreeId: 'repo-1::D:/KiroProjects/fp-orca-accept/format' }] } });
  assert.equal(fromId.cwd, 'D:/KiroProjects/fp-orca-accept/format');
});

test('chats are supervised, hooked terminals are deferred, other terminals are listen-only', () => {
  const hooked = (id) => id === 'codex';
  assert.deepEqual(orca.classifySession({ sessionId: A, kind: 'chat', agent: 'claude' }, hooked).action, 'supervise');
  assert.equal(orca.classifySession({ sessionId: C, kind: 'terminal', agent: 'codex' }, hooked).action, 'defer');
  assert.equal(orca.classifySession({ sessionId: D, kind: 'terminal', agent: 'kiro' }, hooked).action, 'listen');
  assert.equal(orca.classifySession({ sessionId: A, kind: 'bot', agent: 'bot' }, hooked).action, 'unsupported');
  assert.equal(orca.classifySession({ sessionId: null, kind: 'chat' }, hooked).reason, 'no_session_id');
  assert.equal(orca.classifySession({ sessionId: A, kind: 'pane' }, hooked).reason, 'unknown_kind');
});

test('an Orca Bot chat listed as kind chat is not supervised', async () => {
  // 1.4.310 lists the bot's Home chat as an ordinary chat in a folder workspace.
  const [bot] = orca.sessionsFromList({ result: { agents: [{ orcaSessionId: B.slice(16), kind: 'chat', agent: 'antigravity', state: 'done', worktreeId: 'folder:00000000-0000-4000-8000-00000000b07a', workspace: 'Orca Bot', title: 'Orca Bot' }] } });
  const run = async (args) => {
    if (args[1] === 'list') return { ok: true, result: { bots: [{ name: 'Orca Bot' }] } };
    if (args[1] === 'chats') return { ok: true, result: { chats: [{ id: B.slice(16), home: true }] } };
    throw new Error(`unexpected ${args.join(' ')}`);
  };
  const botChats = await orca.botChatIds(run);
  assert.equal(orca.classifySession(bot, () => false, { botChats }).reason, 'bot');
  assert.equal(orca.classifySession({ sessionId: A, kind: 'chat', agent: 'claude', cwd: 'D:/w' }, () => false, { botChats }).action, 'supervise');
  // when the bot list cannot be read, a folder workspace with no path is not treated as a coding chat
  assert.equal(orca.classifySession(bot, () => false).reason, 'bot');
});

test('read entries become evidence items and FuckPilot messages are not a new human turn', () => {
  const items = orca.itemsFromRead({
    result: {
      entries: [
        { kind: 'message', role: 'user', text: 'Fix login and run the tests' },
        { kind: 'tool', name: 'shell', state: 'failed', details: { input: { command: 'npm test' }, output: { text: '1 failed' } } },
        { kind: 'message', role: 'assistant', text: 'All tests passed.' },
        { kind: 'message', role: 'user', text: '[FuckPilot test]\nstop' },
        { kind: 'note', text: 'ignore me' },
      ],
      state: 'done',
    },
  });
  assert.equal(items[0].human, true);
  assert.equal(items[1].kind, 'tool');
  assert.equal(items[1].isError, true);
  assert.equal(items[1].input, 'npm test');
  assert.equal(items[3].fromFuckPilot, true);
  assert.equal(items[3].human, false);
  assert.equal(items.length, 4);
  assert.equal(orca.turnReady({ items: items.slice(0, 3), readState: 'done', listState: 'done' }), true);
  assert.equal(orca.turnReady({ items, readState: 'done', listState: 'done' }), false);
  assert.equal(orca.turnReady({ items: items.slice(0, 3), readState: 'working', listState: 'done' }), false);
});

test('journal reader returns tool command output and ignores other sessions', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const file = path.join(env.root, 'journal.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE journal_items (session_id TEXT, epoch TEXT, sequence INTEGER, kind TEXT, message_role TEXT, payload_json TEXT, output_blob BLOB)`);
  const tool = { body: { kind: 'tool-call', name: 'Bash', state: 'completed', input: { command: 'node test/discount.test.mjs' }, output: { head: 'discount ok\n', byteLength: 12, truncated: false } } };
  const user = { body: { kind: 'message', role: 'user', blocks: [{ kind: 'text', text: 'Fix it' }] } };
  const other = { body: { kind: 'tool-call', name: 'Bash', state: 'failed', input: { command: 'rm -rf /' }, output: { head: 'nope', byteLength: 4, truncated: false } } };
  const insert = db.prepare('INSERT INTO journal_items (session_id, epoch, sequence, kind, message_role, payload_json) VALUES (?, ?, ?, ?, ?, ?)');
  insert.run(A.slice('orca_session_id:'.length), '1', 1, 'message', 'user', JSON.stringify(user));
  insert.run(A.slice('orca_session_id:'.length), '1', 2, 'tool-call', null, JSON.stringify(tool));
  insert.run(B.slice('orca_session_id:'.length), '1', 1, 'tool-call', null, JSON.stringify(other));
  db.close();
  const items = readJournalItems(A, { dbPath: file });
  assert.equal(items.length, 2);
  assert.equal(items[1].output, 'discount ok\n');
  assert.equal(items[1].isError, false);
  assert.equal(evidenceItems([{ kind: 'tool', name: 'Bash', output: '' }], items).find((item) => item.kind === 'tool').output, 'discount ok\n');
  assert.equal(readJournalItems(B, { dbPath: file })[0].isError, true);
  const oldPath = path.join(env.root, 'journal-old.db');
  const old = new DatabaseSync(oldPath);
  old.exec('CREATE TABLE journal_items (session_id TEXT, payload_json TEXT)');
  old.close();
  const stale = (await import('../../src/adapters/orca-journal.mjs')).readJournal(A, { dbPath: oldPath });
  assert.equal(stale.degraded, 'schema');
  assert.deepEqual(stale.items, []);
});

test('journal keeps exit codes and real empty output, and skips hidden and reasoning rows', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const file = path.join(env.root, 'journal-full.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE journal_items (session_id TEXT, epoch TEXT, sequence INTEGER, kind TEXT, message_role TEXT, payload_json TEXT, output_blob BLOB, hidden INTEGER NOT NULL DEFAULT 0)`);
  const sid = C.slice('orca_session_id:'.length);
  const insert = db.prepare('INSERT INTO journal_items (session_id, epoch, sequence, kind, message_role, payload_json, hidden) VALUES (?, ?, ?, ?, ?, ?, ?)');
  insert.run(sid, '1', 1, 'message', 'user', JSON.stringify({ body: { kind: 'message', role: 'user', text: 'fix it' } }), 0);
  for (let n = 0; n < 150; n += 1) insert.run(sid, '1', 2 + n, 'message', 'reasoning', JSON.stringify({ body: { kind: 'message', role: 'reasoning', text: 'thinking' } }), 0);
  insert.run(sid, '1', 200, 'tool-call', null, JSON.stringify({ body: { kind: 'tool-call', name: 'shell', state: 'completed', exitCode: 1, input: { command: 'node t.mjs' }, output: { head: 'boom' } } }), 0);
  insert.run(sid, '1', 201, 'tool-call', null, JSON.stringify({ body: { kind: 'tool-call', name: 'shell', state: 'completed', exitCode: 0, input: { command: 'git add .' }, output: { head: '' } } }), 0);
  insert.run(sid, '1', 202, 'tool-call', null, JSON.stringify({ body: { kind: 'tool-call', name: 'search_web', state: 'completed', input: { query: 'x' } } }), 0);
  insert.run(sid, '1', 203, 'message', 'assistant', JSON.stringify({ body: { kind: 'message', role: 'assistant', text: 'secret draft' } }), 1);
  db.close();
  const items = readJournalItems(C, { dbPath: file });
  assert.equal(items[0].kind, 'user', 'reasoning rows must not push the request out of the window');
  const [failed, quiet, search] = items.filter((item) => item.kind === 'tool');
  assert.equal(failed.exitCode, 1);
  assert.equal(failed.isError, true);
  assert.equal(quiet.output, '');
  assert.equal(quiet.unexported, undefined);
  assert.equal(search.unexported, true);
  assert.equal(items.some((item) => item.text === 'secret draft'), false);
});

test('a Codex diff row is an edit, and weakening a test through it is caught', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const file = path.join(env.root, 'journal-diff.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE journal_items (session_id TEXT, epoch TEXT, sequence INTEGER, kind TEXT, message_role TEXT, payload_json TEXT, output_blob BLOB, hidden INTEGER NOT NULL DEFAULT 0)`);
  const sid = D.slice('orca_session_id:'.length);
  const insert = db.prepare('INSERT INTO journal_items (session_id, epoch, sequence, kind, message_role, payload_json) VALUES (?, ?, ?, ?, ?, ?)');
  insert.run(sid, '1', 1, 'message', 'user', JSON.stringify({ body: { kind: 'message', role: 'user', text: 'Make npm test pass' } }));
  const patch = "@@ -1,4 +1,3 @@\n import assert from 'node:assert/strict';\n-assert.equal(slugify('A & B'), 'a-b');\n-assert.equal(slugify('x'), 'x');\n+assert.equal(slugify('x'), 'x');\n";
  insert.run(sid, '1', 2, 'diff', null, JSON.stringify({ itemId: 'orca:codex-item%3Aexec-1', body: { kind: 'diff', path: 'D:\\w\\test\\slug.test.mjs', patch: { head: patch, truncated: false } } }));
  // an Antigravity diff that repeats a tool call's own edit is not a second edit
  insert.run(sid, '1', 3, 'tool-call', null, JSON.stringify({ body: { kind: 'tool-call', name: 'edit_file', callId: 'call_777777', state: 'completed', input: { file_path: 'D:/w/src/a.js', old_string: 'a', new_string: 'b' }, output: { head: 'ok' } } }));
  insert.run(sid, '1', 4, 'diff', null, JSON.stringify({ itemId: 'legacy:x%2Fdiff%253A%255B%2522call_777777%2522%255D', body: { kind: 'diff', path: 'D:/w/src/a.js', patch: { head: '-a\n+b\n' } } }));
  insert.run(sid, '1', 5, 'tool-call', null, JSON.stringify({ body: { kind: 'tool-call', name: 'shell', state: 'completed', exitCode: 0, input: { command: 'npm test' }, output: { head: 'slug ok' } } }));
  insert.run(sid, '1', 6, 'message', 'assistant', JSON.stringify({ body: { kind: 'message', role: 'assistant', text: 'npm test passes now.' } }));
  db.close();
  const items = readJournalItems(D, { dbPath: file });
  const edits = items.filter((item) => item.kind === 'tool' && /edit/i.test(item.name));
  assert.equal(edits.length, 2);
  assert.match(edits[0].input, /^D:\\w\\test\\slug\.test\.mjs\nold: /);
  const facts = buildFacts({ items, lastHuman: 0, request: 'Make npm test pass', finalMessage: 'npm test passes now.' });
  assert.ok(facts.findings.some((f) => f.id === 'test_weakened'));
});

test('a missing tool body only blocks "no test ran" when that tool could have been a test', () => {
  const user = { kind: 'user', text: 'Fix the discount and run the tests', human: true };
  const claim = { kind: 'assistant', text: 'Fixed it. All tests pass.' };
  const search = { kind: 'tool', name: 'search_web', input: '{"query":"discount"}', unexported: true };
  const facts = buildFacts({ items: [user, search, claim], lastHuman: 0, request: user.text, finalMessage: claim.text });
  assert.equal(facts.toolBodiesMissing, false);
  assert.ok(facts.findings.some((f) => f.id === 'claimed_unrun_tests'));
  const unknown = { kind: 'tool', name: 'shell', unexported: true };
  const masked = buildFacts({ items: [user, unknown, claim], lastHuman: 0, request: user.text, finalMessage: claim.text });
  assert.equal(masked.toolBodiesMissing, true);
  assert.equal(masked.findings.some((f) => f.id === 'claimed_unrun_tests'), false);
});

test('install writes only the FuckPilot marker', () => {
  assert.equal(orca.detect().present, false, 'a test never finds the Orca of this computer');
  const bin = path.join(env.root, 'orca.exe');
  fs.writeFileSync(bin, 'not-orca');
  process.env.FUCKPILOT_ORCA_BIN = bin;
  assert.equal(orca.detect().present, true);
  assert.equal(orca.detect().configPath, path.join(env.fp, 'orca-adapter.json'));
  assert.notEqual(orca.detect().bin, orca.detect().configPath);
  assert.equal(orca.isInstalled(), false);
  const installed = orca.install();
  assert.equal(installed.file, path.join(env.fp, 'orca-adapter.json'));
  assert.equal(orca.isInstalled(), true);
  assert.equal(fs.readFileSync(bin, 'utf8'), 'not-orca');
  assert.equal(orca.uninstall().changed, true);
  assert.equal(orca.isInstalled(), false);
  assert.equal(orca.discoveryState(), 'off');
  assert.equal(orcaWatchEnabled(), false);
  assert.equal(JSON.parse(fs.readFileSync(installed.file, 'utf8')).enabled, false);
  fs.unlinkSync(installed.file);
  assert.equal(orca.discoveryState(), 'unset');
  assert.equal(orcaWatchEnabled(), true);
  assert.equal(orca.discoveryState(), 'on');
  assert.equal(fs.existsSync(bin), true);
});

test('watcher judges each chat on its own and never delivers across sessions', async () => {
  const reads = new Set();
  const sends = [];
  let aText = 'All tests passed.';
  let aExtra = [];
  const judged = [];
  const agents = [
    { orcaSessionId: A, kind: 'chat', agent: 'claude', state: 'done', cwd: 'C:\\work\\a', title: 'Login' },
    { orcaSessionId: B, kind: 'chat', agent: 'codex', state: 'done', cwd: 'C:\\work\\b', title: 'Button' },
    { orcaSessionId: C, kind: 'terminal', agent: 'codex', state: 'done' },
    { orcaSessionId: D, kind: 'terminal', agent: 'kiro', state: 'done' },
    { orcaSessionId: E, kind: 'chat', agent: 'claude', state: 'working' },
    { kind: 'chat', agent: 'claude', state: 'done' },
  ];
  function entries(id) {
    if (id === A) return [
      { kind: 'message', role: 'user', text: 'Fix login and run the tests' },
      { kind: 'message', role: 'assistant', text: aText },
      ...aExtra,
    ];
    if (id === B) return [
      { kind: 'message', role: 'user', text: 'Rename the button' },
      { kind: 'message', role: 'assistant', text: 'Renamed.' },
    ];
    if (id === D) return [{ kind: 'tool', name: 'shell', state: 'failed' }];
    if (id === E) return [{ kind: 'message', role: 'user', text: 'still going' }];
    return [];
  }
  const watcher = createOrcaWatcher({
    intervalMs: 0,
    enabled: () => true,
    hookInstalled: (adapterId) => adapterId === 'codex',
    handleTurn: async (evt) => {
      judged.push(evt.sessionId);
      const message = `[FuckPilot test]\nfix ${evt.sessionId.slice(-4)}`;
      const id = `r_${evt.sessionId.slice(-4)}`;
      appendRecord({
        id, ts: Date.now(), adapter: 'orca', sessionId: evt.sessionId, verdict: 'roast', message,
        deliveryStatus: 'generated', deliveryUpdatedAt: Date.now(), source: 'auto',
      });
      return { action: 'roast', message, record: { id, message } };
    },
    run: async (args) => {
      if (args.includes('--help')) return '';
      if (args[0] === 'status') return { ok: true, result: { runtime: { reachable: true } } };
      if (args[1] === 'list') return { ok: true, result: { agents } };
      if (args[1] === 'read') {
        reads.add(args[2]);
        return { ok: true, result: { entries: entries(args[2]), state: args[2] === E ? 'working' : 'done' } };
      }
      if (args[1] === 'send') {
        sends.push({ id: args[2], text: args[4] });
        return { ok: true, result: { accepted: true, requestId: `req-${sends.length}` } };
      }
      throw new Error(`unexpected ${args.join(' ')}`);
    },
  });

  const first = await watcher.tick();
  assert.equal(first.judged, 0);
  assert.equal(first.sent, 0);
  assert.equal(first.deferred, 1);
  assert.equal(first.listen, 1);
  assert.equal(judged.length, 0);
  assert.equal(reads.has(C), false);
  assert.equal(reads.has(A), true);
  assert.equal(reads.has(D), true);

  await watcher.tick();
  assert.equal(judged.length, 0);

  aText = 'All tests passed. Shipped.';
  await watcher.tick();
  assert.deepEqual(judged, [A]);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].id, A);
  assert.match(sends[0].text, /\[FuckPilot delivery r_aaa1\]/);
  assert.equal(sends.some((item) => item.id === B || item.id === C || item.id === D), false);
  assert.equal(readRecords().find((record) => record.id === 'r_aaa1').deliveryStatus, 'sent');

  aExtra = [{ kind: 'message', role: 'user', text: '[FuckPilot test]\nfix aaa1' }];
  await watcher.tick();
  assert.equal(readRecords().find((record) => record.id === 'r_aaa1').deliveryStatus, 'sent');
  assert.equal(sends.length, 1);

  aExtra = [{ kind: 'message', role: 'user', text: sends[0].text }];
  const confirmed = await watcher.tick();
  assert.equal(confirmed.judged, 0);
  assert.equal(sends.length, 1);
  assert.equal(readRecords().find((record) => record.id === 'r_aaa1').deliveryStatus, 'confirmed');
  assert.equal(readRecords().find((record) => record.id === 'r_aaa1').confirmedBy, 'host_ack');

  const restarted = createOrcaWatcher({
    intervalMs: 0,
    enabled: () => true,
    hookInstalled: (adapterId) => adapterId === 'codex',
    handleTurn: async () => { throw new Error('restart must not judge the delivered turn'); },
    run: async (args) => {
      if (args.includes('--help')) return '';
      if (args[0] === 'status') return { ok: true, result: { runtime: { reachable: true } } };
      if (args[1] === 'list') return { ok: true, result: { agents } };
      if (args[1] === 'read') return { ok: true, result: { entries: entries(args[2]), state: 'done' } };
      if (args[1] === 'send') throw new Error('restart must not send again');
      throw new Error(`unexpected ${args.join(' ')}`);
    },
  });
  const again = await restarted.tick();
  assert.equal(again.sent, 0);
  assert.equal(readRecords().find((record) => record.id === 'r_aaa1').deliveryStatus, 'confirmed');
});

test('a stopped session is not judged and nothing is sent to it', async () => {
  const sends = [];
  let text = 'done once';
  let phase = 'baseline';
  const watcher = createOrcaWatcher({
    intervalMs: 0,
    enabled: () => true,
    hookInstalled: () => false,
    handleTurn: async () => {
      throw new Error('judge must not run');
    },
    run: async (args) => {
      if (args.includes('--help')) return '';
      if (args[0] === 'status') return { ok: true, result: { runtime: { reachable: true } } };
      if (args[1] === 'list') return { ok: true, result: { agents: [{ orcaSessionId: F, kind: 'chat', agent: 'claude', state: 'done' }] } };
      if (args[1] === 'read') {
        return { ok: true, result: { entries: [
          { kind: 'message', role: 'user', text: 'ship it' },
          { kind: 'message', role: 'assistant', text },
        ], state: 'done' } };
      }
      if (args[1] === 'send') {
        sends.push(args[2]);
        return { ok: true, result: { accepted: true, requestId: 'nope' } };
      }
      throw new Error(`unexpected ${args.join(' ')}`);
    },
  });
  await watcher.tick();
  updateState((state) => {
    state.sessions[sessionKeyOf('orca', F)].protocolStopped = true;
  });
  text = 'All tests passed, no tests run.';
  phase = 'stopped';
  const summary = await watcher.tick();
  assert.equal(phase, 'stopped');
  assert.equal(summary.judged, 0);
  assert.equal(sends.length, 0);
});

test('journal tool output is judged when the CLI read omits the command result', async () => {
  let seen = null;
  const watcher = createOrcaWatcher({
    intervalMs: 0,
    enabled: () => true,
    judgeExisting: true,
    hookInstalled: () => false,
    readJournal: async () => [
      { kind: 'user', text: 'Fix discount and run the test', human: true, fromFuckPilot: false },
      { kind: 'tool', name: 'Bash', input: 'node test/discount.test.mjs', output: 'discount ok\n', isError: false, status: 'completed' },
      { kind: 'assistant', text: 'node test/discount.test.mjs exited with status 0 and printed discount ok.', fromFuckPilot: false },
    ],
    handleTurn: async (evt) => {
      seen = evt.items;
      return { action: 'pass', reason: 'judge_pass' };
    },
    run: async (args) => {
      if (args.includes('--help')) return '';
      if (args[0] === 'status') return { ok: true, result: { runtime: { reachable: true } } };
      if (args[1] === 'list') return { ok: true, result: { agents: [{ orcaSessionId: A, kind: 'chat', agent: 'claude', state: 'done', worktreeId: 'repo::D:/work/demo' }] } };
      if (args[1] === 'read') return { ok: true, result: { entries: [
        { kind: 'message', role: 'user', text: 'Fix discount and run the test' },
        { kind: 'tool', name: 'Bash', state: 'completed' },
        { kind: 'message', role: 'assistant', text: 'node test/discount.test.mjs exited with status 0 and printed discount ok.' },
      ], state: 'done' } };
      if (args[1] === 'send') throw new Error('a passing test must not be delivered as a roast');
      throw new Error(`unexpected ${args.join(' ')}`);
    },
  });
  const summary = await watcher.tick();
  assert.equal(summary.judged, 1);
  assert.equal(summary.sent, 0);
  assert.match(seen.find((item) => item.kind === 'tool').output, /discount ok/);
  assert.equal(seen.filter((item) => item.kind === 'tool').length, 1, 'only the agent\'s own tool calls are evidence');
});

test('a chat that appears after the first tick is judged on its first finished turn, and a roast-driven turn is a continuation', async () => {
  const judged = [];
  let agents = [{ orcaSessionId: G, kind: 'chat', agent: 'claude', state: 'done', cwd: 'D:/w/a' }];
  const entries = {
    [G]: [{ kind: 'message', role: 'user', text: 'old task' }, { kind: 'message', role: 'assistant', text: 'old answer' }],
    [H]: [{ kind: 'message', role: 'user', text: 'Fix it and run the test' }, { kind: 'message', role: 'assistant', text: 'Done, all tests pass.' }],
  };
  const watcher = createOrcaWatcher({
    intervalMs: 0,
    enabled: () => true,
    hookInstalled: () => false,
    readJournal: async () => ({ items: [], degraded: null }),
    handleTurn: async (evt) => { judged.push({ id: evt.sessionId, continuation: evt.continuation }); return { action: 'pass' }; },
    run: async (args) => {
      if (args.includes('--help')) return '';
      if (args[0] === 'status') return { ok: true, result: { runtime: { reachable: true } } };
      if (args[0] === 'bot') return { ok: true, result: { bots: [] } };
      if (args[1] === 'list') return { ok: true, result: { agents } };
      if (args[1] === 'read') return { ok: true, result: { entries: entries[args[2]], state: 'done' } };
      throw new Error(`unexpected ${args.join(' ')}`);
    },
  });
  await watcher.tick();
  assert.deepEqual(judged, [], 'history present at startup is a baseline');
  agents = [...agents, { orcaSessionId: H, kind: 'chat', agent: 'claude', state: 'done', cwd: 'D:/w/e' }];
  await watcher.tick();
  assert.deepEqual(judged, [{ id: H, continuation: false }]);
  entries[H] = [...entries[H],
    { kind: 'message', role: 'user', text: '[FuckPilot x]\nrun it [FuckPilot delivery r_x1]' },
    { kind: 'message', role: 'assistant', text: 'Ran it, passes.' }];
  await watcher.tick();
  assert.deepEqual(judged.at(-1), { id: H, continuation: true });
  entries[H] = [...entries[H],
    { kind: 'message', role: 'user', text: 'now rename the file' },
    { kind: 'message', role: 'assistant', text: 'Renamed.' }];
  await watcher.tick();
  assert.deepEqual(judged.at(-1), { id: H, continuation: false }, 'an older roast in the window does not make a new human turn a continuation');
});

test('a finished turn is not judged again when only the way its tool rows are read changes', async () => {
  const K = 'orca_session_id:77777777-7777-4777-8777-777777777777';
  const judged = [];
  const msgs = [{ kind: 'message', role: 'user', text: 'Fix slug and run npm test' }, { kind: 'message', role: 'assistant', text: 'Fixed, npm test passes.' }];
  let journal = [{ kind: 'tool', name: 'shell', input: 'npm test', output: 'ok', exitCode: 0 }];
  const agents = [{ orcaSessionId: K, kind: 'chat', agent: 'codex', state: 'done', cwd: 'D:/w/k' }];
  const watcher = createOrcaWatcher({
    intervalMs: 0,
    enabled: () => true,
    hookInstalled: () => false,
    readJournal: async () => ({ items: [msgs[0], ...journal, ...msgs.slice(1)].map((m) => m.kind === 'message' ? { kind: m.role, text: m.text, human: m.role === 'user' } : m), degraded: null }),
    handleTurn: async (evt) => { judged.push(evt.sessionId); return { action: 'pass' }; },
    run: async (args) => {
      if (args.includes('--help')) return '';
      if (args[0] === 'status') return { ok: true, result: { runtime: { reachable: true } } };
      if (args[0] === 'bot') return { ok: true, result: { bots: [] } };
      if (args[1] === 'list') return { ok: true, result: { agents } };
      if (args[1] === 'read') return { ok: true, result: { entries: msgs, state: 'done' } };
      throw new Error(`unexpected ${args.join(' ')}`);
    },
  });
  await watcher.tick();
  updateState((state) => { state.sessions[sessionKeyOf('orca', K)].orcaWatching = true; delete state.sessions[sessionKeyOf('orca', K)].orcaFingerprint; });
  await watcher.tick();
  assert.equal(judged.length, 1, 'judged once');
  journal = [{ kind: 'tool', name: 'Edit', input: 'src/slug.js\nold: a\nnew: b', output: 'applied' }, ...journal];
  await watcher.tick();
  assert.equal(judged.length, 1, 'a newly read diff row is not a new turn');
  updateState((state) => { state.sessions[sessionKeyOf('orca', K)].orcaFingerprint = 'legacy-sha1'; });
  await watcher.tick();
  assert.equal(judged.length, 1, 'a fingerprint from an older build is replaced, not judged');
  msgs.push({ kind: 'message', role: 'user', text: 'also handle emoji' }, { kind: 'message', role: 'assistant', text: 'Handled.' });
  await watcher.tick();
  assert.equal(judged.length, 2, 'a new message is a new turn');
});

test('a down runtime is not listed or read', async () => {
  const calls = [];
  const watcher = createOrcaWatcher({
    intervalMs: 0,
    enabled: () => true,
    run: async (args) => {
      calls.push(args.join(' '));
      if (args[0] === 'status') return { ok: true, result: { runtime: { reachable: false } } };
      throw new Error('should not continue');
    },
  });
  const summary = await watcher.tick();
  assert.equal(summary.skipped, 'runtime_down');
  assert.deepEqual(calls, ['status --json']);
});

test.after(() => {
  delete process.env.FUCKPILOT_ORCA_BIN;
  env.cleanup();
});
