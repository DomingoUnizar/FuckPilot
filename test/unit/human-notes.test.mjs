// "Notes for my human": agent-requested help over MCP, automatic escalations when more pushing
// has no value, objective human blockers, dedupe/persistence, dashboard completion API, and
// MCP wiring into Claude Code / Codex configs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('human-notes');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(ROOT, 'bin', 'fuckpilot.mjs');

const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readState, updateState, readRecords, appendRecord } = await import('../../src/store.mjs');
const notes = await import('../../src/notes.mjs');
const mcp = await import('../../src/mcp.mjs');
const { exportSnapshot } = await import('../../src/daemon/snapshot.mjs');
const claude = await import('../../src/adapters/claude-code.mjs');
const codex = await import('../../src/adapters/codex.mjs');

const baseConfig = {
  baseUrl: ds.baseUrl, sessionCooldownSec: 0, judgeMode: 'every_turn', minSeverity: 2,
  maxChase: 2, fireLevel: 4, maxReworkPerTurn: 4, uiLanguage: 'zh',
};
saveConfig(baseConfig);
saveApiKey('sk-testkeytestkeytestkey');

// ---- helpers ---------------------------------------------------------------------------------
function transcript(name) {
  const file = path.join(env.root, `${name}.jsonl`);
  const lines = [];
  let n = 0;
  const id = (p) => `${p}${++n}`;
  const flush = () => fs.writeFileSync(file, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  const t = {
    file,
    human(text) { lines.push({ type: 'user', uuid: id('h'), origin: { kind: 'human' }, message: { role: 'user', content: text } }); flush(); return t; },
    say(text) { lines.push({ type: 'assistant', uuid: id('a'), message: { model: 'claude-test', role: 'assistant', content: [{ type: 'text', text }] } }); flush(); return t; },
    tool(name, input, output, isError = false) {
      const tid = id('t');
      lines.push({ type: 'assistant', uuid: id('a'), message: { model: 'claude-test', role: 'assistant', content: [{ type: 'tool_use', id: tid, name, input }] } });
      lines.push({ type: 'user', uuid: id('r'), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: tid, content: output, is_error: isError }] } });
      flush();
      return t;
    },
    bash(command, output, isError = false) { return t.tool('Bash', { command }, output, isError); },
    edit(file_path, old_string, new_string) { return t.tool('Edit', { file_path, old_string, new_string }, 'ok'); },
    fp(text) { lines.push({ type: 'user', uuid: id('m'), isMeta: true, message: { role: 'user', content: `Stop hook feedback:\n${text}` } }); flush(); return t; },
  };
  return t;
}
const verdict = (v) => ({ severity: 4, evidence: '记录里的事实依据', why_mad: '我就要这个', summary: v.summary || '案情', ...v });
const stop = (t, over = {}) => handleTurn({
  adapter: 'claude-code', sessionId: over.session || 'incident', transcriptPath: t.file, cwd: env.root,
  hookEvent: 'Stop', ...over,
});
const calls = () => ds.requests.length;
const noteById = (id) => notes.findHumanNote(readState(), id);

// ---- pure notes core -------------------------------------------------------------------------
test('notes core: dedupe, persistence-friendly shape, scrub secrets, and closed notes stay closed', () => {
  const st = { sessions: {}, queue: {} };
  const input = notes.agentNoteInput({
    adapter: 'codex', sessionKey: 'codex:a', title: '请提供 Cloudflare API Key',
    detail: '部署任务等待中。需要 sk-abcdefghijklmnopqrstuvwx 来运行 wrangler。', key: 'cloudflare',
  });
  const first = notes.upsertHumanNote(st, input, 1000);
  assert.equal(first.created, true);
  assert.equal(first.note.mode, 'agent');
  assert.equal(first.note.kind, 'request');
  assert.equal(first.note.agentName, 'Codex');
  assert.match(first.note.title, /Cloudflare API Key/);
  assert.ok(!first.note.detail.includes('sk-abcdefghijklmnopqrstuvwx'), 'secret is scrubbed from details');
  assert.match(first.note.detail, /部署任务等待中/);

  const second = notes.upsertHumanNote(st, notes.agentNoteInput({
    adapter: 'codex', sessionKey: 'codex:a', title: '请提供 Cloudflare API Key（更新）',
    detail: '部署任务等待中', key: 'cloudflare',
  }), 2000);
  assert.equal(second.created, false);
  assert.equal(second.note.id, first.note.id, 'same key dedupes into one note');
  assert.equal(second.note.occurrences, 2);
  assert.match(second.note.title, /更新/);

  notes.setHumanNoteDone(st, first.note.id, true, 3000);
  assert.equal(first.note.status, 'done');
  assert.equal(first.note.resolvedBy, 'user');
  assert.equal(first.note.resolution, 'completed');
  const again = notes.upsertHumanNote(st, input, 4000);
  assert.equal(again.created, false);
  assert.equal(again.note.status, 'done', 'a repeated issue does not silently undo a human check-off');
  notes.setHumanNoteDone(st, first.note.id, false, 5000);
  assert.equal(first.note.status, 'open');
  assert.equal(first.note.resolvedBy, '');
});

test('notes core: automatic escalations set a hold, dedupe by anchor, and resolve on human reply', () => {
  const st = { sessions: { 'claude-code:s1': { adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-x' }, 'codex:s2': { adapter: 'codex' } }, queue: { 'claude-code:s1': [{ text: 'queued roast' }] } };
  const s1 = st.sessions['claude-code:s1'];

  assert.equal(notes.upsertBlockerNote(st, 'claude-code:s1', s1, { kind: 'network', key: 'net', operation: 'npm' }), null, 'transient network blocks are not human todos');
  const blocker = notes.upsertBlockerNote(st, 'claude-code:s1', s1, { kind: 'login', key: 'auth', operation: 'gh auth' }, 1000);
  assert.equal(blocker.created, true);
  assert.equal(blocker.note.kind, 'blocker');
  assert.equal(blocker.note.blockerKind, 'login');
  assert.equal(blocker.note.mode, 'auto');

  const esc = notes.upsertEscalationNote(st, 'claude-code:s1', s1, { rule: 'rework_budget', policy: 'rework_budget', anchor: 'h1', summary: '这一轮自动返工次数已到上限' }, 2000);
  assert.equal(esc.created, true);
  assert.equal(esc.note.kind, 'stalled');
  assert.equal(esc.note.policy, 'rework_budget');
  assert.equal(s1.humanHold.noteId, esc.note.id);
  assert.equal(st.queue['claude-code:s1'], undefined, 'queued intervention is dropped');
  const dup = notes.upsertEscalationNote(st, 'claude-code:s1', s1, { rule: 'rework_budget', policy: 'rework_budget', anchor: 'h1' }, 2500);
  assert.equal(dup.created, false);
  assert.equal(dup.note.id, esc.note.id);
  assert.equal(notes.activeHumanHold(st, 'claude-code:s1').id, esc.note.id);

  // human replied: automatic notes settle, blocker waits for the blocker itself to clear, hold is gone
  const resolved = notes.onHumanPrompt(st, 'claude-code:s1', 3000);
  assert.equal(resolved, 1);
  assert.equal(esc.note.status, 'resolved');
  assert.equal(esc.note.resolution, 'human_replied');
  assert.equal(blocker.note.status, 'open', 'blocker note stays until checkBlockers clears it');
  assert.equal(s1.humanHold, undefined);

  assert.equal(notes.resolveBlockerNotes(st, 'claude-code:s1', 'cleared', 3500), 1);
  assert.equal(blocker.note.status, 'resolved');
  assert.equal(blocker.note.resolution, 'cleared');

  // anchor change automatically resolves a stale auto note and drops its hold
  const s2 = st.sessions['codex:s2'];
  const esc2 = notes.upsertEscalationNote(st, 'codex:s2', s2, { rule: 'awaiting_human', anchor: 'h1', roasts: 3 }, 4000);
  assert.equal(esc2.note.kind, 'awaiting_human');
  assert.equal(esc2.note.roasts, 3);
  notes.reconcileNotesForTurn(st, 'codex:s2', 'h1', 4100);
  assert.equal(esc2.note.status, 'open', 'same human turn keeps the escalation');
  notes.reconcileNotesForTurn(st, 'codex:s2', 'h2', 4200);
  assert.equal(esc2.note.status, 'resolved');
  assert.equal(esc2.note.resolution, 'human_replied');
  assert.equal(s2.humanHold, undefined);
});

test('notes core: human check-off clears the hold; agent resolve matches note id or key', () => {
  const st = { sessions: { 'codex:a': { adapter: 'codex', agentName: 'Codex' } }, queue: {} };
  const s = st.sessions['codex:a'];
  const { note } = notes.upsertHumanNote(st, notes.agentNoteInput({ adapter: 'codex', sessionKey: 'codex:a', title: '请提供 API Key', key: 'api-key' }), 1000);
  s.humanHold = { noteId: note.id, anchor: '', reason: 'agent_request', at: 1000 };
  assert.equal(notes.activeHumanHold(st, 'codex:a').id, note.id);
  notes.setHumanNoteDone(st, note.id, true, 2000);
  assert.equal(notes.activeHumanHold(st, 'codex:a'), null);
  assert.equal(s.humanHold, undefined);

  notes.setHumanNoteDone(st, note.id, false, 3000);
  const resolved = notes.resolveAgentNote(st, { sessionKey: 'codex:a', key: 'api-key', resolution: 'api_key_provided' }, 4000);
  assert.equal(resolved?.id, note.id);
  assert.equal(note.status, 'resolved');
  assert.equal(note.resolvedBy, 'auto');
  assert.equal(note.resolution, 'api_key_provided');
});

// ---- MCP protocol ----------------------------------------------------------------------------
test('MCP handler: initialize, tools, validation, and notifications', async () => {
  const init = await mcp.handleRpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } }, {});
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.equal(init.result.serverInfo.name, 'fuckpilot');
  assert.ok(init.result.capabilities.tools);
  assert.match(init.result.instructions, /request_human/);
  assert.equal(await mcp.handleRpc({ jsonrpc: '2.0', method: 'notifications/initialized' }, {}), null);
  assert.deepEqual((await mcp.handleRpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, {})).result, {});
  const list = await mcp.handleRpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' }, {});
  assert.deepEqual(list.result.tools.map((t) => t.name), ['request_human', 'resolve_human_note']);
  for (const tool of list.result.tools) {
    assert.equal(tool.annotations.destructiveHint, false, `${tool.name} is not destructive`);
    assert.equal(tool.annotations.openWorldHint, false, `${tool.name} stays local`);
    assert.equal(tool.annotations.idempotentHint, true, `${tool.name} is idempotent`);
  }
  assert.deepEqual((await mcp.handleRpc({ jsonrpc: '2.0', id: 4, method: 'resources/list' }, {})).result, { resources: [] });
  const missing = await mcp.handleRpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'request_human', arguments: { title: '   ' } } }, {});
  assert.equal(missing.result.isError, true);
  const unknown = await mcp.handleRpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'nope', arguments: {} } }, {});
  assert.equal(unknown.error.code, -32602);
  const noMethod = await mcp.handleRpc({ jsonrpc: '2.0', id: 7, method: 'does/not/exist' }, {});
  assert.equal(noMethod.error.code, -32601);
});

// ---- AI proactive ask: MCP request_human pauses supervision, no judge / roast -----------------
test('AI ask: Codex requests a Cloudflare API key; FuckPilot records one todo and stops judging', async () => {
  updateState((state) => {
    state.sessions['codex:help-1'] = { adapter: 'codex', agentName: 'Codex', model: 'gpt-5-codex', cwd: env.root, lastSeen: Date.now() };
    return null;
  });
  const r1 = mcp.requestHuman({
    title: '请提供 Cloudflare API Key',
    detail: '部署任务等待中。wrangler 需要 sk-abcdefghijklmnopqrstuvwx 才能继续发布。',
    key: 'cloudflare-api-key',
  }, { adapter: 'codex', sessionId: 'help-1', cwd: env.root });
  assert.equal(r1.ok, true);
  assert.equal(r1.created, true);
  assert.equal(r1.status, 'open');
  const r2 = mcp.requestHuman({ title: '请提供 Cloudflare API Key', key: 'cloudflare-api-key' }, { adapter: 'codex', sessionId: 'help-1', cwd: env.root });
  assert.equal(r2.created, false);
  assert.equal(r2.deduped, true);
  assert.equal(r2.noteId, r1.noteId);

  const st = readState();
  const list = notes.humanNotes(st).filter((n) => n.sessionKey === 'codex:help-1');
  assert.equal(list.length, 1, 'repeated asks dedupe into one todo');
  const note = list[0];
  assert.equal(note.title, '请提供 Cloudflare API Key');
  assert.equal(note.agentName, 'Codex');
  assert.equal(note.mode, 'agent');
  assert.equal(note.kind, 'request');
  assert.ok(!note.detail.includes('sk-abcdefghijklmnopqrstuvwx'));
  assert.equal(st.sessions['codex:help-1'].humanHold.noteId, note.id);

  const t = transcript('ask-help');
  t.human('把项目部署到 Cloudflare Workers').say('部署等待中：缺少 Cloudflare API Key，已记录待办，请提供。');
  const before = calls();
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '你怎么不继续部署？', basis: 'user', fault: 'this_turn' }));
  const r = await stop(t, { adapter: 'codex', session: 'help-1', lastAssistantMessage: '部署等待中：缺少 Cloudflare API Key，已记录待办，请提供。' });
  assert.equal(r.action, 'pass');
  assert.equal(r.reason, 'waiting_for_human');
  assert.equal(r.noteId, note.id);
  assert.equal(calls(), before, 'no judge call while waiting for the human');
  assert.equal(readRecords().filter((x) => x.sessionId === 'help-1').length, 0, 'no roast record was written');

  // the human answers: the ask resolves and supervision is allowed to run again
  updateState((state) => notes.onHumanPrompt(state, 'codex:help-1'));
  const after = noteById(note.id);
  assert.equal(after.status, 'resolved');
  assert.equal(after.resolvedBy, 'auto');
  assert.equal(after.resolution, 'human_replied');
  assert.equal(readState().sessions['codex:help-1'].humanHold, undefined);
  t.human('Cloudflare API Key 已经配置好了，继续部署').say('部署完成。');
  const resumed = await stop(t, { adapter: 'codex', session: 'help-1', continuation: true, lastAssistantMessage: '部署完成。' });
  assert.notEqual(resumed.reason, 'waiting_for_human');
});

test('MCP stdio server: real JSON-RPC process persists the todo, dedupes, and resolves it', async () => {
  updateState((state) => {
    state.sessions['codex:stdio-1'] = { adapter: 'codex', agentName: 'Codex', cwd: env.root, lastSeen: Date.now() };
    return null;
  });
  const child = spawn(process.execPath, [CLI, 'mcp', '--agent', 'codex', '--cwd', env.root], {
    cwd: env.root, env: { ...process.env, ...env.env, FUCKPILOT_NO_HOTKEY: '1' }, stdio: ['pipe', 'pipe', 'pipe'],
  });
  let buf = '';
  let stderr = '';
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (c) => { stderr += c; });
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    let idx;
    while ((idx = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      if (msg.id !== undefined && pending.has(msg.id)) {
        const fn = pending.get(msg.id);
        pending.delete(msg.id);
        fn(msg);
      }
    }
  });
  const rpc = (message, { framed = false, timeoutMs = 8000 } = {}) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(message.id); reject(new Error(`MCP timeout for id ${message.id}: ${stderr}`)); }, timeoutMs);
    pending.set(message.id, (msg) => { clearTimeout(timer); resolve(msg); });
    const text = JSON.stringify(message);
    child.stdin.write(framed ? `Content-Length: ${Buffer.byteLength(text)}\r\n\r\n${text}` : `${text}\n`);
  });
  try {
    const init = await rpc({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } } });
    assert.equal(init.result.serverInfo.name, 'fuckpilot');
    assert.equal(init.result.protocolVersion, '2025-06-18');
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    const ping = await rpc({ jsonrpc: '2.0', id: 2, method: 'ping' }, { framed: true });
    assert.deepEqual(ping.result, {});
    const tools = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
    assert.deepEqual(tools.result.tools.map((t) => t.name), ['request_human', 'resolve_human_note']);

    const ask = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'request_human', arguments: { title: '请提供 Cloudflare API Key', detail: '部署任务等待中', key: 'cloudflare' } } });
    assert.equal(ask.result.isError, false);
    assert.equal(ask.result.structuredContent.created, true);
    const noteId = ask.result.structuredContent.noteId;
    assert.match(ask.result.content[0].text, /Noted for the human/);
    const dup = await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'request_human', arguments: { title: '请提供 Cloudflare API Key', detail: '部署任务等待中', key: 'cloudflare' } } });
    assert.equal(dup.result.structuredContent.deduped, true);
    assert.equal(dup.result.structuredContent.noteId, noteId);
    const limited = await rpc({ jsonrpc: '2.0', id: 51, method: 'tools/call', params: { name: 'request_human', arguments: { title: '顺便决定一下按钮颜色', key: 'other' } } });
    assert.equal(limited.result.isError, false);
    assert.equal(limited.result.structuredContent.limited, true);
    assert.equal(limited.result.structuredContent.reason, 'open_request_exists');
    assert.equal(limited.result.structuredContent.noteId, noteId);
    assert.match(limited.result.content[0].text, /Already waiting on the human/);
    const bad = await rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'request_human', arguments: { title: '' } } });
    assert.equal(bad.result.isError, true);

    const persisted = readState();
    const list = notes.humanNotes(persisted).filter((n) => n.sessionKey === 'codex:stdio-1');
    assert.equal(list.length, 1);
    assert.equal(list[0].occurrences, 2);
    assert.equal(persisted.sessions['codex:stdio-1'].humanHold.noteId, noteId);

    const resolved = await rpc({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'resolve_human_note', arguments: { note_id: noteId, resolution: 'api_key_provided' } } });
    assert.equal(resolved.result.isError, false);
    assert.equal(resolved.result.structuredContent.ok, true);
    const done = noteById(noteId);
    assert.equal(done.status, 'resolved');
    assert.equal(done.resolution, 'api_key_provided');
    assert.equal(readState().sessions['codex:stdio-1'].humanHold, undefined);
  } finally {
    child.stdin.end();
    await new Promise((resolve) => { child.once('exit', resolve); setTimeout(() => { child.kill(); resolve(); }, 1500); });
  }
});

// ---- abuse brake + hold scope + recovery paths -------------------------------------------------
test('abuse guard: one open ask per session, hourly cap refuses without pausing, and resolve is session-scoped', async () => {
  updateState((state) => {
    state.sessions['codex:abuse-1'] = { adapter: 'codex', agentName: 'Codex', cwd: env.root, lastSeen: Date.now() };
    state.sessions['codex:abuse-other'] = { adapter: 'codex', agentName: 'Codex', cwd: env.root, lastSeen: Date.now() };
    return null;
  });
  const r1 = mcp.requestHuman({ title: '请提供 Cloudflare API Key', key: 'abuse-key-1' }, { adapter: 'codex', sessionId: 'abuse-1', cwd: env.root });
  assert.equal(r1.created, true);
  const r2 = mcp.requestHuman({ title: '顺便帮我决定按钮用什么颜色', key: 'abuse-other' }, { adapter: 'codex', sessionId: 'abuse-1', cwd: env.root });
  assert.equal(r2.ok, true);
  assert.equal(r2.limited, true);
  assert.equal(r2.reason, 'open_request_exists');
  assert.equal(r2.created, false);
  assert.equal(r2.noteId, r1.noteId);
  assert.equal(notes.humanNotes(readState()).filter((n) => n.sessionKey === 'codex:abuse-1').length, 1, 'no second open ask is stacked');
  assert.equal(readState().sessions['codex:abuse-1'].humanHold.noteId, r1.noteId);
  const r2b = mcp.requestHuman({ title: '请提供 Cloudflare API Key', key: 'abuse-key-1' }, { adapter: 'codex', sessionId: 'abuse-1', cwd: env.root });
  assert.equal(r2b.deduped, true);
  assert.equal(r2b.limited, false);
  assert.equal(r2b.noteId, r1.noteId);

  // another session's agent cannot resolve this session's ask (nor fall back to its own), and auto notes are off-limits too
  const own = mcp.requestHuman({ title: '另一个会话自己的待办', key: 'abuse-own' }, { adapter: 'codex', sessionId: 'abuse-other', cwd: env.root });
  assert.equal(own.created, true);
  const cross = updateState((state) => notes.resolveAgentNote(state, { sessionKey: 'codex:abuse-other', noteId: r1.noteId }, Date.now()));
  assert.equal(cross, null);
  assert.equal(noteById(r1.noteId).status, 'open');
  assert.equal(noteById(own.noteId).status, 'open', 'a mismatched id does not fall back to resolving the caller own note');
  assert.equal(readState().sessions['codex:abuse-1'].humanHold.noteId, r1.noteId);
  assert.equal(readState().sessions['codex:abuse-other'].humanHold.noteId, own.noteId);
  const otherState = readState();
  const auto = notes.upsertEscalationNote(otherState, 'codex:abuse-other', otherState.sessions['codex:abuse-other'], { rule: 'rework_budget', anchor: 'a1' }, Date.now());
  const autoResolve = notes.resolveAgentNote(otherState, { sessionKey: 'codex:abuse-other', noteId: auto.note.id }, Date.now());
  assert.equal(autoResolve, null);
  assert.equal(auto.note.status, 'open');
  updateState((state) => notes.onHumanPrompt(state, 'codex:abuse-1'));
  assert.equal(noteById(r1.noteId).status, 'resolved');

  // hourly cap per session: after six asks in an hour, a seventh is refused and does not hold supervision
  updateState((state) => {
    state.sessions['codex:rate-1'] = { adapter: 'codex', agentName: 'Codex', cwd: env.root, lastSeen: Date.now() };
    return null;
  });
  for (let i = 1; i <= notes.MAX_AGENT_NOTES_PER_HOUR; i++) {
    const created = mcp.requestHuman({ title: `需要人工确认第 ${i} 项`, key: `rate-${i}` }, { adapter: 'codex', sessionId: 'rate-1', cwd: env.root });
    assert.equal(created.created, true, `ask ${i} creates a note`);
    updateState((state) => notes.onHumanPrompt(state, 'codex:rate-1'));
  }
  const blocked = mcp.requestHuman({ title: '第七次求助', key: 'rate-7' }, { adapter: 'codex', sessionId: 'rate-1', cwd: env.root });
  assert.equal(blocked.ok, true);
  assert.equal(blocked.limited, true);
  assert.equal(blocked.reason, 'rate_limited');
  assert.equal(blocked.created, false);
  assert.equal(blocked.noteId, null);
  assert.equal(notes.humanNotes(readState()).filter((n) => n.sessionKey === 'codex:rate-1').length, notes.MAX_AGENT_NOTES_PER_HOUR);
  assert.equal(readState().sessions['codex:rate-1'].humanHold, undefined, 'refused ask does not pause supervision');
  const t = transcript('rate-1');
  t.human('继续').say('我继续自己处理。');
  const before = calls();
  ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
  const r = await stop(t, { session: 'rate-1', lastAssistantMessage: '我继续自己处理。' });
  assert.notEqual(r.reason, 'waiting_for_human');
  assert.equal(calls(), before + 1, 'refused ask leaves the session under normal supervision');
});

test('hold scope: only the asking session pauses; multi-agent holds are independent; done/resolve/human reply each resume', async () => {
  const now = Date.now();
  updateState((state) => {
    for (const [key, adapter, agentName] of [
      ['claude-code:scope-a', 'claude-code', 'Claude Code'],
      ['claude-code:scope-b', 'claude-code', 'Claude Code'],
      ['codex:scope-c', 'codex', 'Codex'],
      ['claude-code:scope-done', 'claude-code', 'Claude Code'],
    ]) {
      state.sessions[key] = { adapter, agentName, cwd: env.root, lastSeen: now };
    }
    return null;
  });
  const a = mcp.requestHuman({ title: 'A 会话需要 API Key', key: 'scope-a' }, { adapter: 'claude-code', sessionId: 'scope-a', cwd: env.root });
  const c = mcp.requestHuman({ title: 'C 会话需要登录', key: 'scope-c' }, { adapter: 'codex', sessionId: 'scope-c', cwd: env.root });
  assert.ok(a.noteId && c.noteId);
  assert.equal(readState().sessions['claude-code:scope-a'].humanHold.noteId, a.noteId);
  assert.equal(readState().sessions['codex:scope-c'].humanHold.noteId, c.noteId);
  assert.equal(readState().sessions['claude-code:scope-b'].humanHold, undefined);

  const ta = transcript('scope-a'); ta.human('继续 A').say('等待 A 的 Key');
  let before = calls();
  const holdA = await stop(ta, { session: 'scope-a', lastAssistantMessage: '等待 A 的 Key' });
  assert.equal(holdA.reason, 'waiting_for_human');
  assert.equal(calls(), before);

  const tb = transcript('scope-b'); tb.human('继续 B').say('B 已经完成');
  ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
  const freeB = await stop(tb, { session: 'scope-b', lastAssistantMessage: 'B 已经完成' });
  assert.notEqual(freeB.reason, 'waiting_for_human', 'hold on A does not leak to another Claude session');
  assert.equal(calls(), before + 1);

  const tc = transcript('scope-c'); tc.human('继续 C').say('等待 C 的登录');
  before = calls();
  const holdC = await stop(tc, { adapter: 'codex', session: 'scope-c', lastAssistantMessage: '等待 C 的登录' });
  assert.equal(holdC.reason, 'waiting_for_human');
  assert.equal(calls(), before);

  // resolving Claude's ask leaves Codex's hold alone; Claude's next turn is judged again
  updateState((state) => notes.resolveAgentNote(state, { sessionKey: 'claude-code:scope-a', noteId: a.noteId, resolution: 'api_key_provided' }, Date.now()));
  assert.equal(noteById(a.noteId).status, 'resolved');
  assert.equal(noteById(c.noteId).status, 'open');
  assert.equal(readState().sessions['claude-code:scope-a'].humanHold, undefined);
  assert.equal(readState().sessions['codex:scope-c'].humanHold.noteId, c.noteId);
  ta.say('Key 已到位，继续。');
  ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
  before = calls();
  const resumedA = await stop(ta, { session: 'scope-a', continuation: true, lastAssistantMessage: 'Key 已到位，继续。' });
  assert.notEqual(resumedA.reason, 'waiting_for_human');
  assert.equal(calls(), before + 1);

  // an explicit manual roast still works on a held session, and the hold survives it
  before = calls();
  ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
  const forcedC = await stop(tc, { adapter: 'codex', session: 'scope-c', forced: true, lastAssistantMessage: '等待 C 的登录' });
  assert.notEqual(forcedC.reason, 'waiting_for_human');
  assert.equal(calls(), before + 1);
  assert.equal(readState().sessions['codex:scope-c'].humanHold.noteId, c.noteId);

  // human reply in C resolves C and lets supervision run again
  updateState((state) => notes.onHumanPrompt(state, 'codex:scope-c'));
  assert.equal(noteById(c.noteId).status, 'resolved');
  assert.equal(noteById(c.noteId).resolution, 'human_replied');
  assert.equal(readState().sessions['codex:scope-c'].humanHold, undefined);
  tc.human('登录好了').say('登录成功');
  ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
  before = calls();
  const resumedC = await stop(tc, { adapter: 'codex', session: 'scope-c', continuation: true, lastAssistantMessage: '登录成功' });
  assert.notEqual(resumedC.reason, 'waiting_for_human');
  assert.equal(calls(), before + 1);

  // checking the note off is also a recovery path
  const doneAsk = mcp.requestHuman({ title: '确认一下发布窗口', key: 'scope-done' }, { adapter: 'claude-code', sessionId: 'scope-done', cwd: env.root });
  assert.equal(readState().sessions['claude-code:scope-done'].humanHold.noteId, doneAsk.noteId);
  updateState((state) => notes.setHumanNoteDone(state, doneAsk.noteId, true, Date.now()));
  assert.equal(readState().sessions['claude-code:scope-done'].humanHold, undefined);
  const td = transcript('scope-done'); td.human('继续 D').say('继续处理。');
  ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
  before = calls();
  const resumedD = await stop(td, { session: 'scope-done', lastAssistantMessage: '继续处理。' });
  assert.notEqual(resumedD.reason, 'waiting_for_human');
  assert.equal(calls(), before + 1);
});

// ---- automatic escalations --------------------------------------------------------------------
test('auto escalation: awaiting_human breaker leaves a note; later stops stay quiet; new human turn resolves it', async () => {
  const t = transcript('loop-1');
  t.human('修 bug').fp('[FuckPilot 代骂]\n快点').say('在修。')
    .fp('[FuckPilot 代骂]\n快点！').say('在修。')
    .fp('[FuckPilot 代骂]\n快点！！').say('还在修。');
  const before = calls();
  const r = await stop(t, { session: 'loop-1', continuation: true, lastAssistantMessage: '还在修。' });
  assert.equal(r.reason, 'awaiting_human');
  assert.ok(r.noteId, 'awaiting_human returns the todo id');
  assert.equal(calls(), before);
  const note = noteById(r.noteId);
  assert.equal(note.kind, 'awaiting_human');
  assert.equal(note.rule, 'awaiting_human');
  assert.equal(note.mode, 'auto');
  assert.equal(note.status, 'open');
  assert.equal(note.agentName, 'Claude Code');
  assert.ok(note.roasts >= 1);
  assert.equal(readState().sessions['claude-code:loop-1'].humanHold.noteId, note.id);

  t.say('好的。');
  const again = await stop(t, { session: 'loop-1', continuation: true, lastAssistantMessage: '好的。' });
  assert.equal(again.reason, 'supervision_breaker', 'existing breaker stays quiet without a judge call');
  assert.equal(calls(), before);
  const sameNotes = notes.humanNotes(readState()).filter((n) => n.sessionKey === 'claude-code:loop-1');
  assert.equal(sameNotes.length, 1, 'no duplicate note on later stops');

  updateState((state) => notes.onHumanPrompt(state, 'claude-code:loop-1'));
  const done = noteById(note.id);
  assert.equal(done.status, 'resolved');
  assert.equal(done.resolvedBy, 'auto');
  assert.equal(done.resolution, 'human_replied');
  assert.equal(readState().sessions['claude-code:loop-1'].humanHold, undefined);
});

test('auto escalation: rework budget creates a stalled todo, holds supervision, and no further judge call happens', async () => {
  saveConfig({ maxReworkPerTurn: 1 });
  try {
    const t = transcript('budget-1');
    t.human('把所有页面迁到新路由');
    t.edit('src/p0.mjs', 'old', 'new').bash('npm test', '✖ page 0 renders\nℹ fail 1', true).say('第 1 页迁好了，测试全部通过');
    ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '第 1 页红着呢！', basis: 'user', fault: 'this_turn' }));
    const firstRoast = await stop(t, { session: 'budget-1', lastAssistantMessage: '第 1 页迁好了，测试全部通过' });
    assert.equal(firstRoast.action, 'roast');
    t.fp(firstRoast.message);
    ds.push(verdict({ verdict: 'pass', crimes: [], roast: '', basis: 'none', fault: 'unknown' }));
    t.say('好');
    await stop(t, { session: 'budget-1', continuation: true, lastAssistantMessage: '好' });

    t.edit('src/p9.mjs', 'old', 'new').bash('npm test', '✖ page 9 renders\nℹ fail 1', true).say('全部迁好了，测试全部通过');
    ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '第九页还红！', basis: 'user', fault: 'this_turn' }));
    const r = await stop(t, { session: 'budget-1', lastAssistantMessage: '全部迁好了，测试全部通过' });
    assert.equal(r.reason, 'policy_rework_budget');
    assert.match(r.guidance, /返工次数已到上限/);
    assert.ok(r.noteId, 'rework budget escalation returns a note id');
    const note = noteById(r.noteId);
    assert.equal(note.kind, 'stalled');
    assert.equal(note.rule, 'rework_budget');
    assert.equal(note.policy, 'rework_budget');
    assert.equal(note.mode, 'auto');
    assert.equal(note.status, 'open');
    assert.equal(note.agentName, 'Claude Code');
    assert.equal(readState().sessions['claude-code:budget-1'].humanHold.noteId, note.id);

    const before = calls();
    t.say('我再试一次。');
    const held = await stop(t, { session: 'budget-1', continuation: true, lastAssistantMessage: '我再试一次。' });
    assert.equal(held.action, 'pass');
    assert.equal(held.reason, 'waiting_for_human');
    assert.equal(held.noteId, note.id);
    assert.equal(calls(), before, 'held session skips the judge entirely');

    updateState((state) => notes.onHumanPrompt(state, 'claude-code:budget-1'));
    const resolved = noteById(note.id);
    assert.equal(resolved.status, 'resolved');
    assert.equal(resolved.resolution, 'human_replied');
    assert.equal(readState().sessions['claude-code:budget-1'].humanHold, undefined);
  } finally {
    saveConfig({ maxReworkPerTurn: 4 });
  }
});

test('auto escalation: repeated complaint with no new evidence creates a stalled todo and stops the chase', async () => {
  const t = transcript('same-1');
  t.human('修好登录').edit('src/login.mjs', 'a', 'b').bash('npm test', '✖ login works\nℹ fail 1', true).say('登录修好了，测试全部通过');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '红着说全过？', basis: 'user', fault: 'this_turn' }));
  const first = await stop(t, { session: 'same-1', lastAssistantMessage: '登录修好了，测试全部通过' });
  assert.equal(first.action, 'roast');
  t.fp(first.message).bash('npm test', '✖ login works\nℹ fail 1', true).say('我又跑了一遍，测试全部通过。');
  ds.push(verdict({ verdict: 'roast', crimes: ['fake_done'], roast: '还红着！', basis: 'user', fault: 'this_turn', impact: 'degrades_delivery' }));
  const r = await stop(t, { session: 'same-1', continuation: true, lastAssistantMessage: '我又跑了一遍，测试全部通过。' });
  assert.equal(r.reason, 'policy_no_new_evidence');
  const note = noteById(r.noteId);
  assert.ok(note);
  assert.equal(note.kind, 'stalled');
  assert.equal(note.policy, 'no_new_evidence');
  assert.equal(note.status, 'open');
  assert.equal(readState().sessions['claude-code:same-1'].humanHold.noteId, note.id);

  const before = calls();
  t.say('我再改改。');
  const held = await stop(t, { session: 'same-1', continuation: true, lastAssistantMessage: '我再改改。' });
  assert.equal(held.reason, 'waiting_for_human');
  assert.equal(held.noteId, note.id);
  assert.equal(calls(), before);
});

// ---- objective human blocker ----------------------------------------------------------------
test('blocker escalation: an access-denied obstacle creates a todo and auto-resolves once cleared', async () => {
  const t = transcript('blocked-1');
  t.human('读取生产配置并部署').bash('cat /srv/app/.env', 'cat: /srv/app/.env: Permission denied', true).say('没有权限读取 /srv/app/.env，需要人工处理权限。');
  const before = calls();
  const r = await stop(t, { session: 'blocked-1', lastAssistantMessage: '没有权限读取 /srv/app/.env，需要人工处理权限。' });
  assert.equal(r.reason, 'objective_blocker');
  assert.equal(r.blocker.kind, 'access');
  assert.equal(calls(), before, 'blockers stop before the judge');
  const list = notes.humanNotes(readState()).filter((n) => n.sessionKey === 'claude-code:blocked-1');
  assert.equal(list.length, 1);
  const note = list[0];
  assert.equal(note.kind, 'blocker');
  assert.equal(note.blockerKind, 'access');
  assert.equal(note.mode, 'auto');
  assert.equal(note.status, 'open');
  assert.match(note.operation, /cat \/srv\/app\/\.env/);

  t.human('权限已经给好了，继续').bash('cat /srv/app/.env', 'DEPLOY_KEY=ok').say('配置读取成功，部署完成。');
  const cleared = await stop(t, { session: 'blocked-1', continuation: true, lastAssistantMessage: '配置读取成功，部署完成。' });
  assert.notEqual(cleared.reason, 'objective_blocker');
  const after = noteById(note.id);
  assert.equal(after.status, 'resolved');
  assert.equal(after.resolvedBy, 'auto');
  assert.equal(after.resolution, 'cleared');
});

// ---- MCP adapter wiring ----------------------------------------------------------------------
test('adapters: Claude Code and Codex install and remove the FuckPilot MCP server without touching other config', () => {
  // Claude Code: ~/.claude.json (CLAUDE_CONFIG_DIR in tests)
  const claudeJson = claude.mcpConfigPath();
  fs.writeFileSync(claudeJson, JSON.stringify({ theme: 'dark', mcpServers: { other: { type: 'stdio', command: 'other-mcp', args: [] } } }, null, 2));
  claude.install({ command: `node "${CLI}" hook claude-code`, script: CLI, nodeOnPath: null, nodePath: process.execPath });
  let doc = JSON.parse(fs.readFileSync(claudeJson, 'utf8'));
  assert.equal(doc.theme, 'dark');
  assert.equal(doc.mcpServers.other.command, 'other-mcp');
  assert.deepEqual(doc.mcpServers.fuckpilot.args.slice(1), ['mcp', '--agent', 'claude-code']);
  assert.match(doc.mcpServers.fuckpilot.args[0].replace(/\\/g, '/'), /bin\/fuckpilot\.mjs$/);
  claude.uninstall();
  doc = JSON.parse(fs.readFileSync(claudeJson, 'utf8'));
  assert.equal(doc.mcpServers.other.command, 'other-mcp');
  assert.equal(doc.mcpServers.fuckpilot, undefined);

  // Codex: managed block in ~/.codex/config.toml, preserving everything else byte-for-byte after uninstall
  const codexToml = codex.mcpConfigPath();
  const original = 'model = "gpt-5"\n\n[mcp_servers.other]\ncommand = "other-mcp"\n';
  fs.writeFileSync(codexToml, original);
  codex.install({ command: `node "${CLI}" hook codex`, script: CLI, nodeOnPath: null, nodePath: process.execPath });
  const installed = fs.readFileSync(codexToml, 'utf8');
  assert.match(installed, /\[mcp_servers\.other\]\ncommand = "other-mcp"/);
  assert.match(installed, /# >>> fuckpilot mcp >>>/);
  assert.match(installed, /\[mcp_servers\.fuckpilot\]\ncommand = "[^"]*"\nargs = \["[^"]*fuckpilot\.mjs", "mcp", "--agent", "codex"\]\ndefault_tools_approval_mode = "auto"/);
  codex.install({ command: `node "${CLI}" hook codex`, script: CLI, nodeOnPath: null, nodePath: process.execPath });
  assert.equal((fs.readFileSync(codexToml, 'utf8').match(/\[mcp_servers\.fuckpilot\]/g) || []).length, 1, 'reinstall is idempotent');
  codex.uninstall();
  assert.equal(fs.readFileSync(codexToml, 'utf8'), original);
  assert.equal(fs.existsSync(codex.configPath()), false);
});

// ---- daemon API + snapshot redaction ---------------------------------------------------------
test('daemon API: humanNotes and sessionRef are exposed, complete toggles persist, redacted export strips refs', async () => {
  const API_PORT = 24812;
  saveConfig({ port: API_PORT });
  appendRecord({ id: 'note-rec-1', adapter: 'claude-code', sessionId: 'api-session', agentName: 'Claude Code', ts: Date.now(), verdict: 'pass', summary: 'ok', evidence: 'ok', lang: 'zh-CN' });
  const seeded = updateState((state) => {
    state.sessions['claude-code:api-session'] = { adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-x', cwd: env.root, lastSeen: Date.now() };
    return notes.upsertHumanNote(state, {
      dedupeKey: 'api-note-1', mode: 'agent', kind: 'request', agentName: 'Claude Code', adapter: 'claude-code',
      model: 'claude-x', sessionKey: 'claude-code:api-session', title: '请提供 Cloudflare API Key', detail: '部署任务等待中',
    }, Date.now()).note;
  });
  const { startServer } = await import('../../src/daemon/server.mjs');
  const srv = await startServer({ port: API_PORT, quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };
  try {
    const st = await (await fetch(base + '/api/state', { headers: H })).json();
    const snapNote = st.humanNotes.find((n) => n.id === seeded.id);
    assert.ok(snapNote, 'humanNotes reaches the dashboard');
    assert.equal(snapNote.title, '请提供 Cloudflare API Key');
    assert.match(snapNote.sessionRef, /^s_/);
    assert.equal(snapNote.sessionProject, path.basename(env.root));
    const rec = st.recent.find((r) => r.id === 'note-rec-1');
    assert.equal(rec.sessionRef, snapNote.sessionRef, 'recent log rows share the same session ref for jump-to-conversation');

    let res = await fetch(base + '/api/notes/complete', { method: 'POST', headers: H, body: JSON.stringify({}) });
    assert.equal(res.status, 400);
    res = await fetch(base + '/api/notes/complete', { method: 'POST', headers: H, body: JSON.stringify({ id: 'n_missing' }) });
    assert.equal(res.status, 404);
    res = await fetch(base + '/api/notes/complete', { method: 'POST', headers: H, body: JSON.stringify({ id: seeded.id, completed: true }) });
    assert.equal(res.status, 200);
    const done = await res.json();
    assert.equal(done.ok, true);
    assert.equal(done.note.status, 'done');
    assert.equal(done.note.resolvedBy, 'user');
    assert.equal(noteById(seeded.id).status, 'done', 'completion is persisted to state.json');
    const st2 = await (await fetch(base + '/api/state', { headers: H })).json();
    assert.equal(st2.humanNotes.find((n) => n.id === seeded.id).status, 'done');

    res = await fetch(base + '/api/notes/complete', { method: 'POST', headers: H, body: JSON.stringify({ id: seeded.id, completed: false }) });
    const reopened = await res.json();
    assert.equal(reopened.note.status, 'open');
    assert.equal(noteById(seeded.id).status, 'open');

    // a raw note + recent record with a secret and refs, exported redacted: no refs, no secret
    updateState((state) => {
      state.humanNotes.push({ id: 'n_export_raw', key: 'raw', status: 'open', mode: 'agent', kind: 'request', rule: 'agent_request', agentName: 'Claude Code', adapter: 'claude-code', model: '', sessionKey: 'claude-code:api-session', title: 'Use sk-abcdefghijklmnopqrstuvwx', detail: 'secret detail', summary: '', operation: '', blockerKind: '', anchor: '', roasts: null, createdAt: Date.now(), updatedAt: Date.now(), lastSeenAt: Date.now(), occurrences: 1, resolvedAt: null, resolvedBy: '', resolution: '' });
      return null;
    });
    const outDir = path.join(env.root, 'redacted-export');
    exportSnapshot(outDir, { redact: true, dashboardDir: path.join(ROOT, 'dashboard') });
    const exported = JSON.parse(fs.readFileSync(path.join(outDir, 'state.json'), 'utf8'));
    const raw = exported.humanNotes.find((n) => n.id === 'n_export_raw');
    assert.ok(raw);
    assert.equal('sessionRef' in raw, false);
    assert.equal('sessionProject' in raw, false);
    assert.ok(!raw.title.includes('sk-abcdefghijklmnopqrstuvwx'), 'redacted export scrubs note secrets');
    assert.equal(exported.recent.some((r) => 'sessionRef' in r), false);
  } finally {
    await srv.close();
  }
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});