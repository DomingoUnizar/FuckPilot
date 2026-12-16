import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('integrated-workflows');
const judge = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { readState, updateState, appendRecord, readRecords } = await import('../../src/store.mjs');
const { requestHuman, resolveHuman } = await import('../../src/mcp.mjs');
const { enqueue, handleTurn } = await import('../../src/engine.mjs');
const { buildShareCards } = await import('../../src/share.mjs');
const { buildReport } = await import('../../src/report.mjs');
const { vetoVerdict } = await import('../../src/override.mjs');
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');
saveConfig({ baseUrl: judge.baseUrl, judgeMode: 'every_turn', sessionCooldownSec: 0, adapters: { orca: false } });
saveApiKey('isolated-local-judge-key');
const server = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
test.after(async () => { await server.close(); await judge.close(); env.cleanup(); });

const record = (id, fields = {}) => ({ id, ts: Date.now(), adapter: 'codex', sessionId: 'common',
  verdict: 'roast', deliveryStatus: 'confirmed', delivered: true, severity: 3, crimes: ['fake_done'],
  roast: 'check the result', message: 'check the result', level: 'rework', ...fields });
const api = async (route, body) => {
  const response = await fetch('http://127.0.0.1:' + server.port + '/api/' + route, {
    method: body ? 'POST' : 'GET', headers: { 'x-fuckpilot-token': server.token, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  assert.equal(response.status, 200, route);
  return response.json();
};

test('a later pass in a different adapter or a vetoed pass cannot validate this session', () => {
  const now = new Date(2026, 11, 16, 12).getTime();
  const pass = { verdict: 'pass', delivered: false, roast: '', claim: 'My mistake.' };
  const rows = [record('first', { ts: now }), record('other', { ...pass, ts: now + 1, adapter: 'cursor' }),
    record('withdrawn', { ...pass, ts: now + 2, vetoedAt: now + 3 })];
  const summary = () => buildReport(rows, { now });
  assert.equal(summary().rework.recovered, 0);
  assert.equal(buildShareCards(rows)[0].aftermath.admitted, false);
  rows.push(record('own', { ...pass, ts: now + 4 }));
  assert.equal(summary().rework.recovered, 1);
  assert.equal(buildShareCards(rows)[0].aftermath.turnsToPass, 1);
});

test('MCP request cancels only unclaimed messages, isolates repeated IDs and still accepts a late ACK', async () => {
  const sessionId = 'common';
  const ctx = { adapter: 'codex', sessionId };
  const key = 'codex:common';
  updateState((state) => {
    for (const adapter of ['cursor', 'codex']) state.sessions[adapter + ':common'] = { adapter, sessionId, lastSeen: Date.now(), cwd: env.root };
  });
  const session = { schema: 'fuckpilot.adapter.v1', ...ctx };
  const queue = (id, requiresAck) => {
    appendRecord(record(id, { delivered: false, deliveryStatus: 'generated' }));
    return enqueue(key, { recordId: id, text: id, requiresAck });
  };
  assert.equal(queue('claimed', true), 1);
  const poll = await api('v1/feedback/poll', session);
  assert.equal(poll.items.length, 1);
  assert.equal(queue('waiting', false), 2);
  assert.equal(requestHuman({ title: 'Unknown', session_id: 'missing' }, { adapter: 'codex' }).ok, false);
  const ask = requestHuman({ title: 'Please choose' }, ctx);
  assert.ok(ask.ok);
  const state = readState();
  assert.equal(state.sessions[key].humanHold.noteId, ask.noteId);
  assert.ok(!state.sessions['cursor:common'].humanHold);
  assert.equal(state.queue[key].length, 1);
  assert.equal(readRecords().find((r) => r.id === 'waiting').diagnostic.code, 'queue_cancelled');
  assert.equal(resolveHuman({ note_id: ask.noteId }, { adapter: 'cursor', sessionId }).ok, false);
  assert.equal(resolveHuman({ key: 'different-request' }, ctx).ok, false);
  assert.equal(vetoVerdict({ recordId: 'claimed', sessionKey: 'cursor:common', source: 'chat' }).ok, false);
  assert.deepEqual((await api('v1/feedback/poll', session)).items, []);
  const feedbackIds = [poll.items[0].id];
  assert.deepEqual((await api('v1/feedback/ack', { ...session, feedbackIds, delivered: true })).acknowledged, feedbackIds);
  assert.equal(readRecords().find((r) => r.id === 'claimed').deliveryStatus, 'confirmed');
  assert.equal(enqueue(key, { text: 'automatic' }), 0);
  assert.equal(enqueue(key, { text: 'manual', manual: true }), 1);
  const response = await handleTurn({ ...ctx, items: [], trigger: 'stop' }, { queueMode: 'prefer' });
  assert.equal(response.message, 'manual');
  assert.equal(readState().sessions[key].humanHold.noteId, ask.noteId);
  assert.equal((await api('notes/complete', { id: ask.noteId, completed: true })).note.status, 'done');
  assert.ok(!readState().sessions[key].humanHold);
});

test('report, gallery, meta request and exported snapshot protect the same private values', async () => {
  const literal = 'opaque-private-fixture-value';
  const email = 'reader@example.com';
  const posixHome = '/tmp/fp-integration-home/fp';
  const raw = 'AssertionError expected = "received-value" ' + literal + ' ' + email + ' @fixture_handle ' + posixHome + '\\project';
  process.env.FUCKPILOT_CUSTOM_API_KEY = literal;
  try {
    appendRecord(record('private-row', { severity: 5, roast: raw, claim: raw, evidence: raw, request: raw,
      findings: [{ crime: 'fake_done', quote: raw, detail: raw }], judgeProvider: 'deepseek', judgeModel: 'deepseek-chat' }));
    judge.push({ verdict: 'upheld', problems: [], score: 0, roast: 'supported', headline: 'supported' });
    const checked = await api('meta/review', { recordId: 'private-row', provider: 'deepseek', model: 'deepseek-chat' });
    assert.ok(checked.ok, checked.code);
    const sent = judge.requests.at(-1).body.messages.at(-1).content;
    assert.ok(sent.includes('received-value'));
    const card = (await api('share-cards?id=private-row')).card;
    const report = await api('report?period=day');
    assert.equal(report.rework.best.id, 'private-row');
    const folder = path.join(env.root, 'snapshot');
    exportSnapshot(folder, { redact: true });
    const snapshot = fs.readFileSync(path.join(folder, 'state.json'), 'utf8');
    for (const [label, text] of Object.entries({ sent, card: JSON.stringify(card), report: JSON.stringify(report), snapshot })) {
      for (const token of [literal, email, '@fixture_handle', posixHome]) assert.ok(!text.includes(token), label);
    }
    await api('override', { recordId: 'private-row', note: 'quality feedback' });
    const state = await api('state');
    assert.equal(state.shareCards.some((c) => c.id === 'private-row'), false);
    assert.equal(state.meta.targets.some((c) => c.id === 'private-row'), false);
    assert.ok(state.recent.find((r) => r.id === 'private-row').vetoedAt);
    assert.equal(state.dailyReport.rework.best?.id === 'private-row', false);
  } finally { delete process.env.FUCKPILOT_CUSTOM_API_KEY; }
});
