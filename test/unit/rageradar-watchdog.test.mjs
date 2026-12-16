// RageRadar: trigger provenance, maintain logging order, watchdog decisions and alerting (all offline).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { politeness } from '../../rageradar/http.mjs';
import { run, triggerOf, maintainSummary } from '../../rageradar/run.mjs';
import { decide, latestSlot, watch, GRACE_MINUTES } from '../../rageradar/watchdog.mjs';
import { alert, ALERT_LABEL } from '../../rageradar/alert.mjs';

politeness.enabled = false;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'rageradar-wd-'));
const quiet = () => {};

test('triggerOf: only the real schedule event is called schedule', () => {
  assert.equal(triggerOf({ GITHUB_EVENT_NAME: 'schedule', RAGERADAR_TRIGGER: 'manual' }), 'schedule');
  assert.equal(triggerOf({ GITHUB_EVENT_NAME: 'workflow_dispatch', RAGERADAR_TRIGGER: 'watchdog' }), 'watchdog');
  assert.equal(triggerOf({ GITHUB_EVENT_NAME: 'workflow_dispatch', RAGERADAR_TRIGGER: 'manual' }), 'manual');
  assert.equal(triggerOf({ GITHUB_EVENT_NAME: 'workflow_dispatch' }), 'manual');
  assert.equal(triggerOf({ GITHUB_EVENT_NAME: 'workflow_dispatch', RAGERADAR_TRIGGER: 'schedule' }), 'manual', 'a dispatch can never claim schedule');
  assert.equal(triggerOf({}), 'local');
});

test('maintainSummary: compact result for the run history', () => {
  assert.equal(maintainSummary({ skipped: 'no-oidc' }), 'skipped:no-oidc');
  assert.equal(maintainSummary({ error: 'HTTP 500' }), 'error');
  assert.deepEqual(maintainSummary({ reviewed: [{ id: 'a' }, { id: 'b' }], pending: 3 }), { reviewed: 2, pending: 3 });
  assert.equal(maintainSummary(undefined), null);
});

// Minimal offline run: one non-incident post keeps the model call trivial, no cards.
const post = { source: 'hn', sourceId: '9', url: 'https://news.ycombinator.com/item?id=9', title: '', community: 'news.ycombinator.com', author: 'alice', lang: 'en', postedAt: '2026-12-13T10:00:00Z', engagement: { n: 10 }, links: [], text: 'Codex rewrote my whole auth module and then said the build was green.' };
const adapters = { hn: { collect: async () => ({ items: [post], cursor: {} }), check: async () => ({ alive: true }) } };
const modelFetch = async (url, init) => {
  if (String(url).startsWith('https://oidc.test')) return new Response(JSON.stringify({ value: 'jwt-1' }), { status: 200 });
  if (String(url).includes('/api/rage/votes')) return new Response(JSON.stringify({ votes: {} }), { status: 200 });
  if (String(url).includes('/api/rage/maintain')) return new Response(JSON.stringify({ reviewed: [{ id: 'us-1', status: 'pending' }], pending: 2 }), { status: 200 });
  if (String(url).includes('llm.test')) return new Response(JSON.stringify({ choices: [{ message: { content: '{"results":[{"i":0,"incident":false}]}' } }] }), { status: 200 });
  throw new Error(`unexpected call ${url}`);
};

test('run: maintain runs before the run log is written and its result is recorded with the trigger', async () => {
  for (const [eventName, reason, expected] of [['schedule', '', 'schedule'], ['workflow_dispatch', 'watchdog', 'watchdog']]) {
    const data = tmp();
    const seen = [];
    const fetchImpl = async (url, init) => {
      const res = await modelFetch(url, init);
      if (String(url).includes('/api/rage/maintain')) seen.push({ auth: new Headers(init.headers).get('authorization'), logExistsYet: fs.existsSync(path.join(data, 'runs', 'latest.json')) });
      return res;
    };
    const env = { GITHUB_EVENT_NAME: eventName, RAGERADAR_TRIGGER: eventName === 'schedule' ? '' : reason, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.test/token', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 't', RAGERADAR_SITE: 'https://site.test', RAGERADAR_LLM_URL: 'https://llm.test/v1', RAGERADAR_LLM_KEY: 'k', RAGERADAR_LLM_MODEL: 'm' };
    const log = await run({ data, model: true, cards: false, site: true, analyze: 5 }, { fetchImpl, adapters, now: () => Date.parse('2026-12-16T04:30:00Z'), log: quiet, env });
    assert.equal(log.trigger, expected);
    assert.deepEqual(seen, [{ auth: 'Bearer jwt-1', logExistsYet: false }], 'maintain is called before latest.json exists');
    const latest = JSON.parse(fs.readFileSync(path.join(data, 'runs', 'latest.json'), 'utf8'));
    assert.equal(latest.trigger, expected);
    assert.deepEqual(latest.maintain, { reviewed: [{ id: 'us-1', status: 'pending' }], pending: 2 });
    const history = JSON.parse(fs.readFileSync(path.join(data, 'runs', 'history.json'), 'utf8'));
    assert.equal(history[0].trigger, expected);
    assert.deepEqual(history[0].maintain, { reviewed: 1, pending: 2 });
  }
});

test('run: a skipped or failed maintain is visible in latest.json instead of being lost', async () => {
  const env = { GITHUB_EVENT_NAME: 'workflow_dispatch', RAGERADAR_LLM_URL: 'https://llm.test/v1', RAGERADAR_LLM_KEY: 'k', RAGERADAR_LLM_MODEL: 'm' };
  const local = await run({ data: tmp(), model: true, cards: false, site: true, analyze: 5 }, { fetchImpl: modelFetch, adapters, now: () => Date.parse('2026-12-16T04:30:00Z'), log: quiet, env });
  assert.deepEqual(local.maintain, { skipped: 'no-oidc' });

  const data = tmp();
  const failing = async (url, init) => {
    if (String(url).includes('/api/rage/maintain')) return new Response('server error', { status: 500 });
    return modelFetch(url, init);
  };
  const brokenEnv = { ...env, ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.test/token', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 't', RAGERADAR_SITE: 'https://site.test' };
  const failed = await run({ data, model: true, cards: false, site: true, analyze: 5 }, { fetchImpl: failing, adapters, now: () => Date.parse('2026-12-16T04:30:00Z'), log: quiet, env: brokenEnv });
  assert.match(failed.maintain.error, /HTTP 500/);
  assert.ok(failed.errors.some((e) => e.startsWith('maintain:')));
  const latest = JSON.parse(fs.readFileSync(path.join(data, 'runs', 'latest.json'), 'utf8'));
  assert.match(latest.maintain.error, /HTTP 500/);
});

// ---- watchdog ----

const runAt = (iso, over = {}) => ({ status: 'completed', conclusion: 'success', event: 'schedule', created_at: iso, html_url: `https://github.com/o/r/actions/runs/${iso}`, ...over });

test('watchdog: slots start at 00:17, 03:17, … UTC', () => {
  assert.equal(new Date(latestSlot(Date.parse('2026-12-16T03:10:00Z'))).toISOString(), '2026-12-16T00:17:00.000Z');
  assert.equal(new Date(latestSlot(Date.parse('2026-12-16T03:17:00Z'))).toISOString(), '2026-12-16T03:17:00.000Z');
  assert.equal(new Date(latestSlot(Date.parse('2026-12-16T04:40:00Z'))).toISOString(), '2026-12-16T03:17:00.000Z');
  assert.equal(new Date(latestSlot(Date.parse('2026-12-16T00:05:00Z'))).toISOString(), '2026-12-15T21:17:00.000Z');
});

test('watchdog: dispatches only when the slot is empty after the grace period', () => {
  // 03:17 slot, a run started in it (even a delayed or failed one) → nothing to do
  assert.equal(decide([runAt('2026-12-15T21:19:00Z'), runAt('2026-12-16T04:05:00Z', { conclusion: 'failure', event: 'schedule' })], { nowMs: Date.parse('2026-12-16T04:47:00Z') }).dispatch, false);
  assert.equal(decide([runAt('2026-12-16T04:05:00Z')], { nowMs: Date.parse('2026-12-16T04:47:00Z') }).reason, 'slot-ran');
  // a run from the previous slot does not cover the current one
  const missed = decide([runAt('2026-12-16T00:18:00Z')], { nowMs: Date.parse('2026-12-16T04:47:00Z') });
  assert.deepEqual([missed.dispatch, missed.reason, missed.slot], [true, 'slot-missed', '2026-12-16T03:17:00.000Z']);
  // still inside the grace window (slot + 60 min) → wait
  const grace = decide([runAt('2026-12-16T00:18:00Z')], { nowMs: Date.parse('2026-12-16T04:10:00Z') });
  assert.deepEqual([grace.dispatch, grace.reason], [false, 'grace']);
  // a queued/running run blocks any dispatch
  assert.equal(decide([runAt('2026-12-16T04:40:00Z', { status: 'in_progress' })], { nowMs: Date.parse('2026-12-16T04:47:00Z') }).reason, 'run-active');
  assert.equal(GRACE_MINUTES, 60);
});

function fakeGitHub({ stale = true, recheckFresh = false } = {}) {
  const calls = [];
  const runs = stale ? [runAt('2026-12-15T10:06:00Z')] : [runAt('2026-12-16T04:30:00Z')];
  let listCount = 0;
  const fetchImpl = async (url, init = {}) => {
    const u = String(url); const method = init.method || 'GET';
    calls.push(`${method} ${u}`);
    if (u.includes('/actions/workflows/rageradar.yml/runs')) {
      listCount++;
      const body = recheckFresh && listCount > 1 ? { workflow_runs: [runAt('2026-12-16T04:46:00Z', { event: 'workflow_dispatch', status: 'queued' })] } : { workflow_runs: runs };
      return new Response(JSON.stringify(body), { status: 200 });
    }
    if (u.endsWith('/dispatches')) return new Response(null, { status: 204 });
    if (u.endsWith('/labels')) return new Response('{"message":"already exists"}', { status: 422 });
    if (u.includes('/issues?state=open')) return new Response(JSON.stringify([]), { status: 200 });
    if (u.endsWith('/issues')) return new Response(JSON.stringify({ number: 12 }), { status: 201 });
    throw new Error(`unexpected ${method} ${u}`);
  };
  fetchImpl.calls = calls;
  return fetchImpl;
}

test('watchdog: dispatches once with reason=watchdog and raises the alert issue', async () => {
  const fetchImpl = fakeGitHub({ stale: true });
  const out = await watch({ env: { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' }, fetchImpl, now: () => Date.parse('2026-12-16T04:47:00Z'), log: quiet });
  assert.equal(out.dispatched, true);
  const dispatch = fetchImpl.calls.find((c) => c.endsWith('/dispatches'));
  assert.ok(dispatch, 'dispatch called');
  assert.deepEqual(out.alert, { issue: 12, commented: false });
  const issueCall = fetchImpl.calls.indexOf('POST https://api.github.com/repos/o/r/issues');
  assert.equal(issueCall, fetchImpl.calls.length - 1, 'issue opened after dispatch');
});

test('watchdog: no dispatch when a run appeared on re-check or the slot already has one', async () => {
  const late = fakeGitHub({ stale: true, recheckFresh: true });
  const out = await watch({ env: { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' }, fetchImpl: late, now: () => Date.parse('2026-12-16T04:47:00Z'), log: quiet });
  assert.equal(out.dispatch, false);
  assert.ok(!late.calls.some((c) => c.endsWith('/dispatches')));
  assert.ok(!late.calls.some((c) => c.includes('/issues')));

  const fresh = fakeGitHub({ stale: false });
  const ok = await watch({ env: { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't' }, fetchImpl: fresh, now: () => Date.parse('2026-12-16T04:47:00Z'), log: quiet });
  assert.equal(ok.reason, 'slot-ran');
  assert.equal(fresh.calls.length, 1, 'one listing call, nothing else');
});

test('alert: comments on the existing open issue instead of opening another', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const u = String(url); calls.push(`${init.method || 'GET'} ${u.replace('https://api.github.com/repos/o/r', '')}`);
    if (u.endsWith('/labels')) return new Response('{}', { status: 422 });
    if (u.includes('/issues?state=open')) return new Response(JSON.stringify([{ number: 7 }]), { status: 200 });
    if (u.endsWith('/issues/7/comments')) return new Response(JSON.stringify({ id: 1 }), { status: 201 });
    throw new Error(`unexpected ${u}`);
  };
  const res = await alert({ repo: 'o/r', token: 't', title: 'x', body: 'y', fetchImpl });
  assert.deepEqual(res, { issue: 7, commented: true });
  assert.deepEqual(calls, [
    'POST /labels',
    'GET /issues?state=open&labels=rageradar-alert&per_page=5',
    'POST /issues/7/comments',
  ]);
  assert.equal(ALERT_LABEL, 'rageradar-alert');
});