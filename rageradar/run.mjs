#!/usr/bin/env node
// RageRadar: one collection run. Designed to run unattended on a schedule (GitHub Actions, see
// .github/workflows/rageradar.yml) against a data directory that holds all state and published output.
//
//   node rageradar/run.mjs --data <dir> [--sources hn,bluesky] [--no-model] [--cards] [--no-site] [--analyze N] [--backfill]
//
// Pipeline: collect (incremental per source, isolated failures; or, while a historical backfill sweep is
// active, the next batch of the backfill plan) -> keyword pre-filter -> dedupe -> enrich -> AI analysis
// (budgeted) -> fact checks (evidence, numbers, privacy, source alive) -> score -> publish / pool / reject ->
// pool promotion -> re-check published -> discovery -> feeds, reports, cards.
import fs from 'node:fs';
import path from 'node:path';
import { BRAND, SOURCES, LIMITS, BACKFILL, AGENTS, CATEGORIES, THRESHOLDS } from './config.mjs';
import { backfillTasks, backfillWindow } from './backfill.mjs';
import { ADAPTERS } from './sources/index.mjs';
import { request, stats as httpStats } from './http.mjs';
import { prefilter } from './prefilter.mjs';
import { fingerprintOf, postKey, simhash, anchors as anchorsOf } from './fingerprint.mjs';
import { openHistory, dayOf, writeAtomic } from './history.mjs';
import { createRouter, providersFor, actionsOidcToken } from './model.mjs';
import { sizeFor, maxTokensFor, learnBatch } from './batching.mjs';
import { analyzeBatch, editBatch, verifyResult } from './analyze.mjs';
import { heat, scoreOf, gates, decide, hotness } from './score.mjs';
import { redactPublic } from '../src/redaction.mjs';
import { learn, queries as discoveryQueries, extraAgents, hotTags, emptyDiscovery } from './discover.mjs';
import { dailyReport, weeklyReport, eventPost, weeklyPosts } from './report.mjs';
import { sha, clip, isoDay, isoWeek, norm } from './util.mjs';
import { rawProvenance, verifySourceConsistency, applyProvenance, isTraceableRecord, provenanceIssueKind } from './provenance.mjs';

const LANGS = ['zh', 'en', 'es'];

export function parseArgs(argv) {
  const args = { data: process.env.RAGERADAR_DATA || '.rageradar-data', sources: null, model: true, cards: false, site: true, analyze: LIMITS.analyzePerRun, backfill: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--data') args.data = argv[++i];
    else if (a === '--sources') args.sources = argv[++i].split(',');
    else if (a === '--no-model') args.model = false;
    else if (a === '--cards') args.cards = true;
    else if (a === '--no-site') args.site = false;
    else if (a === '--analyze') args.analyze = Number(argv[++i]);
    else if (a === '--backfill') args.backfill = true;
  }
  return args;
}

const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; } };
// Atomic: a run that is killed mid-write never leaves a half-written JSON file behind.
function writeJson(file, value) {
  writeAtomic(file, `${JSON.stringify(value, null, 1)}\n`);
}

export function itemId(source, sourceId) {
  return `rr-${sha(`${source}:${sourceId}`, 10)}`;
}

/**
 * Who started this run. Only the real GitHub `schedule` event may be called `schedule`; a workflow_dispatch
 * is `watchdog` only when the watchdog asked for it (`reason=watchdog`) and `manual` otherwise. Local runs are `local`.
 */
export function triggerOf(env = {}) {
  const event = env.GITHUB_EVENT_NAME || '';
  const explicit = String(env.RAGERADAR_TRIGGER || '').trim();
  if (event === 'schedule') return 'schedule';
  if (event === 'workflow_dispatch') return explicit === 'watchdog' ? 'watchdog' : 'manual';
  return explicit || event || 'local';
}

/** Compact form of the maintain result for runs/history.json. */
export function maintainSummary(maintain) {
  if (!maintain) return null;
  if (maintain.error) return 'error';
  if (maintain.skipped) return `skipped:${maintain.skipped}`;
  return { reviewed: Array.isArray(maintain.reviewed) ? maintain.reviewed.length : 0, pending: maintain.pending ?? null };
}

/** Public, redacted record for an analyzed incident. */
export function buildRecord(raw, analysis, { now = new Date().toISOString(), model = null } = {}) {
  // raw.title/raw.text are already redacted (see redactRaw); the quote is redacted again in case the model added anything.
  const quote = redactPublic(analysis.evidence || '', { lang: raw.lang === 'zh' ? 'zh' : 'en' });
  const checks = verifyResult(raw, analysis);
  const prov = rawProvenance(raw);
  const redactHeavy = (raw.redactedCount || 0) > 4;
  return {
    id: itemId(raw.source, raw.sourceId),
    origin: 'external',
    source: raw.source,
    sourceName: SOURCES[raw.source]?.name || raw.source,
    sourceId: raw.sourceId,
    url: raw.url,
    community: raw.community,
    author: String(raw.author || '').trim(),
    lang: raw.lang || '',
    postedAt: raw.postedAt,
    collectedAt: now,
    agent: analysis.agent,
    agentName: AGENTS[analysis.agent]?.name || (analysis.tags[0] || 'AI'),
    category: analysis.category,
    tags: analysis.tags,
    title: analysis.title,
    summary: analysis.summary,
    quote: { text: clip(quote.text, LIMITS.quoteMax), lang: raw.lang || 'en' },
    ratings: analysis.ratings,
    engagement: raw.engagement,
    links: (raw.links || []).slice(0, 5),
    fingerprint: clip(`${raw.title || ''}\n${raw.text || ''}`, LIMITS.excerptMax),
    checks: {
      evidence: checks.evidence,
      numbers: checks.numbers,
      titles: checks.titles,
      privacy: analysis.privacyRisk || redactHeavy ? 'risk' : 'clean',
      link: prov.link.ok,
      author: prov.author,
      postedAt: prov.postedAt.ok,
      content: checks.evidence,
      provenance: false,
      alive: null,
      checkedAt: null,
    },
    analyzedBy: analysis.analyzedBy,
    model,
  };
}

/** Redact a collected post before it is analyzed or stored anywhere (the data branch is public). */
export function redactRaw(raw) {
  const lang = raw.lang === 'zh' ? 'zh' : 'en';
  const title = redactPublic(raw.title, { lang });
  const text = redactPublic(raw.text, { lang });
  return { ...raw, title: title.text, text: clip(text.text, 6000), redactedCount: title.redactedCount + text.redactedCount };
}

function rescore(record, votes) {
  record.score = scoreOf(record.ratings, heat(record, votes[record.id] || 0));
  record.gates = gates(record);
  return record;
}

/** Feed entry for one language: what the website shows. */
export function feedEntry(item, lang, cards) {
  return {
    id: item.id,
    origin: item.origin,
    source: item.source,
    sourceId: item.sourceId,
    sourceName: item.sourceName,
    community: item.community,
    author: item.author || '',
    url: item.url,
    postedAt: item.postedAt,
    provenance: { verified: item.checks?.provenance === true, checkedAt: item.checks?.provenanceAt || null },
    publishedAt: item.publishedAt,
    agent: item.agent,
    agentName: item.agentName,
    category: item.category,
    tags: item.tags,
    title: item.title[lang],
    summary: item.summary[lang],
    quote: item.quote,
    score: item.score.total,
    engagement: item.engagement?.n || 0,
    card: cards.has(item.id),
    alsoOn: (item.alsoOn || []).map((r) => (typeof r === 'string' ? { url: r } : { url: r.url, source: r.source, kind: r.kind })),
    related: item.related || [],
  };
}

/** One-time import of records made before history.json existed (old seen-set, items, rejected list, backlog). */
export function migrateHistory(history, state, db, todayN) {
  if (state.seen) {
    for (const [k, ms] of Object.entries(state.seen)) { const i = k.indexOf(':'); history.markSeen(postKey(k.slice(0, i), k.slice(i + 1)), dayOf(ms)); }
    delete state.seen;
  }
  for (const item of db.items || []) {
    const key = postKey(item.source, item.sourceId);
    history.markSeen(key, todayN);
    if (history.get(key)) continue;
    const f = fingerprintOf({ source: item.source, sourceId: item.sourceId, url: item.url, links: item.links, title: '', text: item.fingerprint, lang: item.lang });
    const isIncident = !['expired'].includes(item.status);
    history.put(f, { status: isIncident ? 'i' : 'r', day: todayN, agents: [item.agent], id: item.id });
    history.update(f.key, { summarySim: simhash(`${item.title?.en || ''} ${item.summary?.en || ''}`) });
  }
  for (const r of db.rejected || []) {
    const key = postKey(r.source, r.sourceId);
    history.markSeen(key, dayOf(r.at));
    if (!history.get(key)) history.put({ key, sim: '', links: [], self: '', anchors: [], lang: '', words: 0 }, { status: 'r', day: dayOf(r.at) });
  }
}

export async function run(args, { fetchImpl = globalThis.fetch, adapters = ADAPTERS, now = () => Date.now(), log = console.log, env = process.env, hooks = {} } = {}) {
  const started = new Date(now());
  const dir = path.resolve(args.data);
  const statePath = path.join(dir, 'state.json');
  const dbPath = path.join(dir, 'db.json');
  const state = readJson(statePath, { version: 1, cursors: {}, seen: {}, health: {}, discovery: emptyDiscovery(), budget: { day: '', calls: 0 } });
  const db = readJson(dbPath, { items: [], rejected: [], backlog: [] });
  db.backlog = db.backlog || [];
  const items = new Map(db.items.map((item) => [item.id, item]));
  // Long-term dedupe memory (history.json) and the analysis cache (cache/analyses.json, written after every model
  // call, so an interrupted run never pays for the same analysis twice).
  const historyPath = path.join(dir, 'history.json');
  const history = openHistory(historyPath);
  const todayN = dayOf(started.getTime());
  const cachePath = path.join(dir, 'cache', 'analyses.json');
  const cache = readJson(cachePath, {});
  migrateHistory(history, state, db, todayN);
  const runLog = { startedAt: started.toISOString(), trigger: triggerOf(env), sources: {}, counts: { fetched: 0, fresh: 0, prefiltered: 0, duplicates: 0, analyzed: 0, incidents: 0, published: 0, pooled: 0, rejected: 0, promoted: 0, gone: 0, untraceable: 0 }, model: null, errors: [] };
  const ctxRequest = (url, opts = {}) => request(url, { fetchImpl, ...opts });
  const siteBase = env.RAGERADAR_SITE || BRAND.site;

  // 1. Votes from the website (community heat). Best effort.
  let votes = {};
  if (args.site) {
    try {
      const data = await ctxRequest(`${siteBase}/api/rage/votes`, { retries: 1 });
      votes = data?.votes || {};
    } catch (error) { runLog.errors.push(`votes: ${error.message}`); }
  }

  // 2. Collect.
  //    Incremental: each source once since its cursor. Historical backfill: while a sweep is active (started
  //    with --backfill, resumed automatically on later runs from state.backfill), the next tasks of the
  //    backfill plan, one source query per task. Backfill never touches the incremental cursors, so daily
  //    collection resumes where it left off as soon as the plan is complete. Everything downstream (prefilter,
  //    history dedupe, model budget, checks, scoring, publishing, maintenance) is shared by both modes.
  const q = discoveryQueries(state.discovery);
  const extra = extraAgents(state.discovery);
  const raws = [];
  let maxAge = LIMITS.maxAgeDays;
  // The day's budget is set up before collection: a backfill stops asking for new source tasks as soon as the
  // model budget is used up, so nothing is fetched that today cannot be analyzed.
  const today = isoDay(started);
  if (state.budget.day !== today || !state.budget.providers) state.budget = { day: today, providers: {} };
  // Router: free channel first, then Workers AI free plan; both out of budget → analysis pauses until tomorrow.
  const model = args.model ? createRouter({ providers: providersFor(env, fetchImpl), budget: state.budget, log: (m) => runLog.errors.push(m) }) : null;
  const resumeBackfill = Boolean(state.backfill?.active) && !args.sources;
  if (args.backfill || resumeBackfill) {
    const enabledPlan = backfillTasks().filter((t) => adapters[t.source] && SOURCES[t.source]?.enabled);
    if (!state.backfill?.active) {
      const win = backfillWindow(started.getTime());
      // When the plan grows (new platforms, agents or scenarios), keep the finished task ids that are still in the
      // plan so an expanded sweep starts with what is actually new instead of re-fetching months already covered.
      const current = new Set(enabledPlan.map((t) => t.id));
      const carried = Object.fromEntries(Object.entries(state.backfill?.done || {}).filter(([id]) => current.has(id)));
      state.backfill = { active: true, startedAt: started.toISOString(), since: win.since, until: win.until, done: carried, failed: {} };
    }
    const bf = state.backfill;
    bf.done = bf.done || {};
    bf.failed = bf.failed || {};
    const plan = enabledPlan;
    const scope = args.sources ? plan.filter((t) => args.sources.includes(t.source)) : plan;
    const todo = scope.filter((t) => !bf.done[t.id]);
    const sinceMs = Date.parse(bf.since);
    const untilMs = Date.parse(bf.until);
    maxAge = Math.ceil((now() - sinceMs) / 86400000) + 1; // posts at the window's edge stay valid while the sweep runs
    const bfLog = { since: bf.since, until: bf.until, total: plan.length, done: plan.filter((t) => bf.done[t.id]).length, doneThisRun: 0, fetched: 0, attempted: 0, stopReason: null };
    for (const task of todo) {
      if (bfLog.attempted >= BACKFILL.tasksPerRun) { bfLog.stopReason = 'tasks-per-run'; break; }
      if (!model) { bfLog.stopReason = 'no-model'; break; }
      if (model.exhausted) { bfLog.stopReason = 'budget'; break; } // paused; continues when the daily budget resets
      bfLog.attempted++;
      const adapter = adapters[task.source];
      const t0 = Date.now();
      // One failing query must not sink the sweep: failures are counted on the task.
      const soft = { ok: 0, failed: 0, last: null };
      const softRequest = (url, opts) => ctxRequest(url, opts).then((data) => { soft.ok++; return data; }, (error) => { soft.failed++; soft.last = error; return null; });
      const stats = runLog.sources[task.source] || (runLog.sources[task.source] = { ok: false, fetched: 0, ms: 0, tasks: 0, failedTasks: 0 });
      stats.tasks++;
      try {
        const { items: got, stats: collectStats } = await adapter.collect({
          cursor: null,
          backfill: { since: bf.since, until: bf.until },
          queries: task.lang === 'zh' ? { en: [], zh: [task.query] } : { en: [task.query], zh: [] },
          maxAgeDays: maxAge,
          perSource: BACKFILL.perTask,
          request: softRequest,
          extraTags: hotTags(state.discovery),
        });
        if (soft.failed && !soft.ok) throw soft.last;
        if (soft.failed) stats.partialErrors = (stats.partialErrors || 0) + soft.failed;
        const inWindow = got.filter((raw) => { const t = Date.parse(raw.postedAt); return Number.isFinite(t) && t >= sinceMs - 1000 && t <= untilMs + 1000; });
        raws.push(...inWindow);
        bf.done[task.id] = new Date(now()).toISOString();
        bfLog.doneThisRun++;
        bfLog.fetched += inWindow.length;
        stats.fetched += inWindow.length;
        if (collectStats) {
          stats.scanned = (stats.scanned || 0) + (collectStats.scanned || 0);
          stats.filtered = (stats.filtered || 0) + (collectStats.filtered || 0);
        }
      } catch (error) {
        bf.failed[task.id] = (bf.failed[task.id] || 0) + 1;
        stats.failedTasks++;
        // A query that keeps failing is given up on after a couple of attempts so it cannot block the sweep.
        if (bf.failed[task.id] >= BACKFILL.taskAttempts) bf.done[task.id] = new Date(now()).toISOString();
        runLog.errors.push(`backfill ${task.source} "${task.query}": ${error.message.slice(0, 160)}`);
      }
      stats.ms += Date.now() - t0;
    }
    for (const stats of Object.values(runLog.sources)) if (stats.tasks !== undefined) stats.ok = stats.tasks > stats.failedTasks;
    const left = plan.filter((t) => !bf.done[t.id]);
    bfLog.done = plan.length - left.length;
    bfLog.remaining = left.length;
    if (!left.length) {
      bf.active = false;
      bf.completedAt = new Date(now()).toISOString();
      bfLog.stopReason = 'completed';
    }
    runLog.mode = 'backfill';
    runLog.backfill = bfLog;
  } else {
    runLog.mode = 'incremental';
    for (const [id, adapter] of Object.entries(adapters)) {
      if (args.sources && !args.sources.includes(id)) continue;
      if (!SOURCES[id]?.enabled) continue;
      const health = state.health[id] || (state.health[id] = { fails: 0, pausedRuns: 0 });
      if (health.pausedRuns > 0) { health.pausedRuns--; runLog.sources[id] = { skipped: 'paused after repeated failures' }; continue; }
      const t0 = Date.now();
      // One failing query or list must not sink the whole source: soft requests return null and are counted.
      const soft = { ok: 0, failed: 0, last: null };
      const softRequest = (url, opts) => ctxRequest(url, opts).then((data) => { soft.ok++; return data; }, (error) => { soft.failed++; soft.last = error; return null; });
      try {
        const { items: got, cursor, stats: collectStats } = await adapter.collect({ cursor: state.cursors[id], backfill: null, queries: q, maxAgeDays: maxAge, perSource: LIMITS.perSourcePerRun, request: softRequest, extraTags: hotTags(state.discovery) });
        if (soft.failed && !soft.ok) throw soft.last;
        state.cursors[id] = cursor;
        health.fails = 0;
        health.lastOk = started.toISOString();
        raws.push(...got);
        runLog.sources[id] = { ok: true, fetched: got.length, ms: Date.now() - t0, ...(collectStats ? { scanned: collectStats.scanned || 0, filtered: collectStats.filtered || 0 } : {}), ...(soft.failed ? { partialErrors: soft.failed, lastError: soft.last.message.slice(0, 160) } : {}) };
      } catch (error) {
        health.fails++;
        health.lastError = `${started.toISOString()} ${error.message}`.slice(0, 300);
        if (health.fails >= LIMITS.sourceFailuresBeforePause) { health.pausedRuns = LIMITS.sourcePauseRuns; health.fails = 0; }
        runLog.sources[id] = { ok: false, error: error.message.slice(0, 200), ms: Date.now() - t0 };
      }
    }
  }
  runLog.counts.fetched = raws.length;

  // 3. New posts only, pre-filter, dedupe against everything ever seen: published, pool, rejected, backlog
  //    and posts that were merged as reposts. The history outlives the pruned working records.
  const pending = new Map(); // fingerprint key → candidate not yet analyzed (backlog + this run)
  const backlog = db.backlog.filter((c) => started.getTime() - c.at < LIMITS.backlogDays * 86400000);
  for (const c of db.backlog) if (!backlog.includes(c) && c.fpKey) history.update(c.fpKey, { status: 'x' }); // gave up waiting
  for (const c of backlog) {
    if (!c.fpKey) { const f = fingerprintOf(c.raw); c.fpKey = f.key; if (!history.get(f.key)) history.put(f, { status: 'c', day: todayN, agents: c.pf?.agents || [] }); }
    pending.set(c.fpKey, c);
  }
  runLog.counts.dupKinds = {};
  const candidates = [];
  for (const raw of raws) {
    if (!raw.partial) {
      const prov = rawProvenance(raw, now());
      if (!prov.ok) { runLog.counts.untraceable++; continue; }
    }
    const key = postKey(raw.source, raw.sourceId);
    if (history.hasSeen(key)) continue;
    history.markSeen(key, todayN);
    runLog.counts.fresh++;
    const pf = prefilter(raw, { maxAgeDays: maxAge, extraAgents: extra, now: now() });
    if (!pf.pass) continue;
    runLog.counts.prefiltered++;
    const f = fingerprintOf(raw);
    const m = history.match(f, pf.agents);
    if (m) {
      runLog.counts.duplicates++;
      runLog.counts.dupKinds[m.kind] = (runLog.counts.dupKinds[m.kind] || 0) + 1;
      history.put(f, { status: 'd', day: todayN, agents: pf.agents, event: m.entry.key });
      attachRepost(m.entry, raw, m.kind);
      continue;
    }
    history.put(f, { status: 'c', day: todayN, agents: pf.agents });
    const c = { raw, pf, fpKey: f.key, at: started.getTime() };
    pending.set(f.key, c);
    candidates.push(c);
  }

  /** A repost joins its event: on the published/pooled item, or on the candidate still waiting for analysis. */
  function attachRepost(entry, raw, kind) {
    const repost = { url: raw.url, source: raw.source, lang: raw.lang || '', kind };
    const item = entry.id && items.get(entry.id);
    const target = item || pending.get(entry.key);
    if (!target) return;
    const list = (target.alsoOn = target.alsoOn || []);
    if (target.url !== raw.url && (target.raw?.url !== raw.url) && !list.some((r) => (r.url || r) === raw.url) && list.length < 10) list.push(repost);
    if (item) item.engagement = { ...item.engagement, n: (item.engagement?.n || 0) + (raw.engagement?.n || 0) };
  }
  candidates.sort((a, b) => b.pf.pre - a.pf.pre);
  // Posts that could not get a model analysis earlier go first; then the best new ones.
  db.backlog = [];
  let chosen = [...backlog, ...candidates].slice(0, args.analyze);
  db.backlog.push(...[...backlog, ...candidates].slice(args.analyze).slice(0, LIMITS.backlogMax)
    .map((c) => (c.redacted ? c : { ...c, raw: redactRaw(c.raw), redacted: true })));

  // 4. Enrich partial posts (forum search blurbs, article descriptions).
  for (const c of chosen) {
    const adapter = adapters[c.raw.source];
    if (c.raw.partial && adapter.enrich) {
      try { c.raw = await adapter.enrich(c.raw, { request: ctxRequest }); c.redacted = false; } catch (error) { runLog.errors.push(`enrich ${c.raw.source}: ${error.message}`); }
    }
  }

  // Drop anything whose original link, author, posting time or text could not be established after enrichment.
  chosen = chosen.filter((c) => {
    const prov = rawProvenance(c.raw, now());
    if (prov.ok) return true;
    if (c.fpKey) history.update(c.fpKey, { status: 'r' });
    runLog.counts.untraceable++;
    runLog.errors.push(`untraceable ${c.raw.source} ${c.raw.sourceId}: ${prov.issues.join(',')}`);
    return false;
  });

  // Redact before anything leaves this process or is written to the public data branch.
  for (const c of chosen) if (!c.redacted) { c.raw = redactRaw(c.raw); c.redacted = true; }

  // 5. Analysis with the daily model budget set up above; heuristic fallback keeps the run going.
  // One call per batch does screening, ratings, evidence and trilingual copy. The batch size adapts per provider
  // (batching.mjs); posts missing from an answer are retried on their own, never the whole batch again.
  const analyses = new Map();
  for (const c of chosen) if (cache[c.fpKey]?.a) analyses.set(c, cache[c.fpKey].a);
  runLog.counts.fromCache = analyses.size;
  const queue = chosen.filter((c) => !analyses.has(c));
  const tries = new Map();
  runLog.batches = [];
  while (queue.length && model && !model.exhausted) {
    const provider = model.provider;
    const size = sizeFor(state, provider);
    const batch = queue.splice(0, size);
    let results = batch.map(() => null);
    let failed = false;
    try {
      results = await analyzeBatch(model, batch.map((c) => c.raw), { only: provider, maxTokens: maxTokensFor(provider) });
    } catch (error) { failed = true; runLog.errors.push(`model: ${error.message.slice(0, 200)}`); }
    const complete = results.filter(Boolean).length;
    const info = failed ? {} : model.last || {};
    learnBatch(state, provider, { size: batch.length, complete, finish: info.finish, outTokens: info.usage?.completion_tokens, failed });
    runLog.batches.push({ provider, size: batch.length, complete, finish: info.finish || null, outTokens: info.usage?.completion_tokens || null, failed });
    const retry = [];
    for (const [j, c] of batch.entries()) if (results[j] && c.fpKey) cache[c.fpKey] = { a: results[j], at: started.getTime() };
    if (results.some(Boolean)) writeJson(cachePath, cache); // checkpoint: paid answers survive a crash
    batch.forEach((c, j) => {
      if (results[j]) { analyses.set(c, results[j]); return; }
      const n = (tries.get(c) || 0) + 1;
      tries.set(c, n);
      if (n < 2) retry.push(c); // one more chance this run, in a smaller batch
      else db.backlog.push({ ...c, at: c.at || started.getTime() }); // keep for a later run
    });
    queue.unshift(...retry);
  }
  // Budget gone or no provider: what is left waits for the next run.
  for (const c of queue) db.backlog.push({ ...c, at: c.at || started.getTime() });
  runLog.counts.analyzed = analyses.size;
  runLog.counts.requests = runLog.batches.length;
  runLog.counts.postsPerRequest = runLog.batches.length ? +(analyses.size / runLog.batches.length).toFixed(1) : 0;
  runLog.counts.backlog = db.backlog.length;
  await hooks.afterAnalysis?.();


  // 6. Records, checks, decisions.
  const accepted = [];
  for (const [c, analysis] of analyses) {
    if (!analysis.incident) {
      history.update(c.fpKey, { status: 'r' });
      runLog.counts.rejected++;
      continue;
    }
    runLog.counts.incidents++;
    accepted.push({ item: c.raw, analysis });
    const record = rescore(buildRecord(c.raw, analysis, { now: started.toISOString(), model: model?.used.at(-1) || null }), votes);
    if (items.has(record.id)) { history.update(c.fpKey, { status: 'i', id: record.id }); continue; } // already known: never twice
    if (c.alsoOn?.length) record.alsoOn = c.alsoOn;
    // Same event already on the wall or in the pool (e.g. a retelling the pre-analysis checks could not tie to it)?
    const fp = history.get(c.fpKey);
    const summarySim = simhash(`${analysis.title.en} ${analysis.summary.en}`);
    const evt = fp && history.matchEvent({ ...fp, agents: [analysis.agent], summarySim, anchors: [...new Set([...fp.anchors, ...anchorsOf(analysis.evidence)])] });
    const master = evt?.kind === 'same-event' && evt.entry.id && items.get(evt.entry.id);
    if (master && ['published', 'pool', 'archived'].includes(master.status)) {
      history.update(c.fpKey, { status: 'd', event: evt.entry.key, summarySim, agents: [analysis.agent] });
      attachRepost(evt.entry, c.raw, 'same-event');
      runLog.counts.duplicates++;
      runLog.counts.dupKinds['same-event'] = (runLog.counts.dupKinds['same-event'] || 0) + 1;
      continue;
    }
    if (evt?.kind === 'related' && evt.entry.id) record.related = [evt.entry.id];
    history.update(c.fpKey, { status: 'i', id: record.id, summarySim, agents: [analysis.agent] });
    let status = decide(record.score.total, record.gates);
    let hardProvenanceFail = false;
    if (status !== 'rejected') {
      // Only now spend a request on liveness: the source must still be there and confirm the same canonical
      // URL, author, original posting date and evidence text before anything is shown.
      try {
        const res = await adapters[record.source].check(record, { request: ctxRequest });
        record.checks.checkedAt = started.toISOString();
        if (res.alive === true) {
          record.checks.alive = true;
          const verified = verifySourceConsistency(record, res, { nowMs: now() });
          if (verified.ok) applyProvenance(record, verified, started.toISOString());
          else {
            record.checks.provenance = false;
            record.checks.provenanceIssues = verified.issues;
            hardProvenanceFail = ['conflict', 'record'].includes(provenanceIssueKind(verified.issues)) || verified.issues.some((issue) => String(issue).startsWith('live_url:'));
          }
          if (res.engagement) record.engagement = { ...record.engagement, ...res.engagement };
        } else {
          record.checks.alive = false;
          record.checks.provenance = false;
        }
      } catch (error) {
        record.checks.alive = null; // unknown: not published this run, retried with the pool
        record.checks.provenance = false;
        runLog.errors.push(`check ${record.source}: ${error.message.slice(0, 120)}`);
      }
      rescore(record, votes);
      status = hardProvenanceFail ? 'rejected' : decide(record.score.total, record.gates);
      if (status === 'published' && (record.checks.alive !== true || record.checks.provenance !== true)) status = 'pool';
    }
    if (status === 'rejected') {
      history.update(c.fpKey, { status: 'r' });
      runLog.counts.rejected++;
      continue;
    }
    record.status = status;
    if (status === 'published') { record.publishedAt = started.toISOString(); runLog.counts.published++; } else runLog.counts.pooled++;
    items.set(record.id, record);
  }

  // 7. Pool: re-score with fresh votes, promote what now qualifies, expire the rest.
  for (const item of items.values()) {
    if (item.status !== 'pool') continue;
    if ((started.getTime() - Date.parse(item.collectedAt)) / 86400000 > LIMITS.poolDays) { item.status = 'expired'; continue; }
    rescore(item, votes);
    const blockers = item.gates.filter((g) => g !== 'source_gone' && g !== 'unverified_source');
    if (decide(item.score.total, blockers) !== 'published') continue;
    try {
      item.checks = item.checks || { link: false, author: false, postedAt: false, content: false, provenance: false };
      const res = await adapters[item.source].check(item, { request: ctxRequest });
      item.checks.checkedAt = started.toISOString();
      if (res.alive === true) {
        item.checks.alive = true;
        const verified = verifySourceConsistency(item, res, { nowMs: now(), allowMissingAuthor: true });
        if (verified.ok) applyProvenance(item, verified, started.toISOString());
        else { item.checks.provenance = false; item.checks.provenanceIssues = verified.issues; }
        if (res.engagement) item.engagement = { ...item.engagement, ...res.engagement };
      } else {
        item.checks.alive = false;
        item.checks.provenance = false;
      }
    } catch { continue; }
    rescore(item, votes);
    if (decide(item.score.total, item.gates) === 'published' && item.checks.alive === true && item.checks.provenance === true) {
      item.status = 'published';
      item.publishedAt = started.toISOString();
      runLog.counts.promoted++;
    }
  }

  // 7b. Editorial: stories that clear the bar and are held back only by missing or weak titles get their final
  //     trilingual headline and summary from the stronger model. Only these few cost premium calls.
  const editable = [...items.values()].filter((item) => item.status === 'pool' && item.checks.alive === true && (item.edits || 0) < 2
    && item.score.total >= THRESHOLDS.publish && item.gates.length > 0 && item.gates.every((g) => g === 'untranslated' || g === 'weak_title'))
    .sort((a, b) => b.score.total - a.score.total);
  for (let i = 0; i < editable.length && model && !model.exhausted; i += LIMITS.batchSize) {
    const batch = editable.slice(i, i + LIMITS.batchSize);
    const tier = 'premium'; // the router falls back to the standard model when the premium quota is used
    let results = [];
    try { results = await editBatch(model, batch, { tier }); } catch (error) { runLog.errors.push(`editorial: ${error.message.slice(0, 160)}`); }
    batch.forEach((item, j) => {
      item.edits = (item.edits || 0) + 1;
      const res = results[j];
      if (!res) return;
      const checks = verifyResult({ title: '', text: item.fingerprint }, { ...res, evidence: '' });
      item.title = res.title;
      item.summary = res.summary;
      item.checks = { ...item.checks, numbers: item.checks.numbers && checks.numbers, titles: checks.titles };
      item.editedBy = model.used.at(-1) || null;
      rescore(item, votes);
      if (decide(item.score.total, item.gates) === 'published') {
        item.status = 'published';
        item.publishedAt = started.toISOString();
        runLog.counts.published++;
      }
    });
    runLog.counts.edited = (runLog.counts.edited || 0) + batch.length;
  }

  // 8. Re-check published items whose source was not checked recently; withdraw dead ones.
  const due = [...items.values()]
    .filter((item) => item.status === 'published' && (item.checks?.provenance !== true || (started.getTime() - Date.parse(item.checks.checkedAt || 0)) / 86400000 >= LIMITS.recheckAfterDays))
    .sort((a, b) => Number(a.checks?.provenance === true) - Number(b.checks?.provenance === true) || Date.parse(a.checks.checkedAt || 0) - Date.parse(b.checks.checkedAt || 0))
    .slice(0, LIMITS.recheckPerRun);
  for (const item of due) {
    try {
      item.checks = item.checks || { link: false, author: false, postedAt: false, content: false, provenance: false };
      const res = await adapters[item.source].check(item, { request: ctxRequest });
      item.checks.checkedAt = started.toISOString();
      if (res && res.alive === false) {
        item.checks.alive = false;
        item.checks.provenance = false;
        item.status = 'gone';
        item.goneAt = started.toISOString();
        runLog.counts.gone++;
        continue;
      }
      if (!res || res.alive !== true) {
        runLog.errors.push(`recheck incomplete ${item.source} ${item.id}: live check returned no liveness`);
        continue;
      }
      item.checks.alive = true;
      const verified = verifySourceConsistency(item, res, { nowMs: now(), allowMissingAuthor: true });
      if (!verified.ok) {
        const kind = provenanceIssueKind(verified.issues);
        item.checks.provenanceIssues = verified.issues;
        if (kind === 'incomplete' || kind === 'record') {
          // Missing/partial API metadata is not proof the post changed; keep an already-verified record intact
          // and retry next run. A record with invalid stored metadata simply stays hidden until repaired.
          if (kind === 'record') item.checks.provenance = false;
          runLog.errors.push(`recheck ${kind} ${item.source} ${item.id}: ${verified.issues.join(',')}`);
          continue;
        }
        // Confirmed live conflict: hide immediately, but only withdraw after it repeats on the next run so a
        // transient platform/CDN anomaly cannot remove a normal post.
        const failures = (Number(item.checks.provenanceFailures) || 0) + 1;
        item.checks.provenanceFailures = failures;
        item.checks.provenance = false;
        if (failures >= 2) {
          item.status = 'gone';
          item.goneAt = started.toISOString();
          runLog.counts.gone++;
        } else {
          runLog.errors.push(`recheck conflict ${item.source} ${item.id}: ${verified.issues.join(',')}`);
        }
        continue;
      }
      applyProvenance(item, verified, started.toISOString());
      if (res.engagement) item.engagement = { ...item.engagement, ...res.engagement };
      rescore(item, votes);
    } catch (error) { runLog.errors.push(`recheck ${item.source}: ${error.message.slice(0, 120)}`); }
  }

  // 9. Discovery.
  state.discovery = learn(state.discovery, accepted);

  // 10. Housekeeping: the cache only needs to bridge a few runs; history.json is the long-term memory.
  for (const [k, v] of Object.entries(cache)) if (started.getTime() - v.at > 14 * 86400000 || history.get(k)?.status !== 'c') delete cache[k];
  delete db.rejected;

  // 11. Outputs.
  const published = [...items.values()].filter((item) => item.status === 'published' && isTraceableRecord(item, now()) && gates(item).length === 0)
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt) || b.score.total - a.score.total);
  const keep = new Set(published.slice(0, LIMITS.feedMax).map((item) => item.id));
  for (const item of published) if (!keep.has(item.id)) item.status = 'archived';
  const live = published.filter((item) => keep.has(item.id));

  const cardsDir = path.join(dir, 'cards');
  let cards = new Set(fs.existsSync(cardsDir) ? fs.readdirSync(cardsDir).filter((f) => f.endsWith('.en.png')).map((f) => f.slice(0, -7)) : []);
  if (args.cards) {
    const { renderCards } = await import('./cards.mjs');
    const top = [...live].sort((a, b) => hotness(b, votes[b.id], now()) - hotness(a, votes[a.id], now())).slice(0, LIMITS.cardsMax);
    cards = new Set(await renderCards(top, cardsDir, { log }));
    const wanted = new Set(top.map((item) => item.id));
    for (const file of fs.readdirSync(cardsDir)) if (!wanted.has(file.split('.')[0])) fs.rmSync(path.join(cardsDir, file));
    cards = new Set([...cards].filter((id) => wanted.has(id)));
  }

  const reportsDir = path.join(dir, 'reports');
  const daily = dailyReport(live, votes, today);
  const weekly = weeklyReport(live, votes, isoWeek(started));
  writeJson(path.join(reportsDir, 'daily', `${daily.id}.json`), daily);
  writeJson(path.join(reportsDir, 'weekly', `${weekly.id}.json`), weekly);
  const listReports = (kind, n) => (fs.existsSync(path.join(reportsDir, kind)) ? fs.readdirSync(path.join(reportsDir, kind)).filter((f) => f.endsWith('.json')).sort().reverse().slice(0, n).map((f) => readJson(path.join(reportsDir, kind, f), null)).filter(Boolean) : []);

  const byId = new Map(live.map((item) => [item.id, item]));
  const fresh = live.filter((item) => item.publishedAt === started.toISOString() && item.score.total >= 85);
  const social = { day: today, generatedAt: started.toISOString(), events: fresh.map((item) => ({ id: item.id, posts: Object.fromEntries(LANGS.map((l) => [l, eventPost(item, l)])) })), weekly: weeklyPosts(weekly, byId) };
  const socialPath = path.join(dir, 'social', `${today}.json`);
  const prevSocial = readJson(socialPath, { events: [] });
  social.events = [...prevSocial.events.filter((e) => !social.events.some((n) => n.id === e.id)), ...social.events];
  writeJson(socialPath, social);

  const count = (key) => live.reduce((acc, item) => { acc[item[key]] = (acc[item[key]] || 0) + 1; return acc; }, {});
  const hall = [...live].sort((a, b) => (votes[b.id] || 0) - (votes[a.id] || 0) || b.score.total - a.score.total).slice(0, 10).map((item) => item.id);
  const sourcesMeta = Object.fromEntries(Object.entries(SOURCES).map(([id, s]) => [id, { name: s.name, enabled: s.enabled, blocked: s.blocked || null, ok: runLog.sources[id]?.ok ?? null, lastOk: state.health[id]?.lastOk || null }]));
  const meta = {
    generatedAt: started.toISOString(),
    counts: { published: live.length, pool: [...items.values()].filter((i) => i.status === 'pool').length },
    agents: count('agent'),
    categories: count('category'),
    hall,
    reports: { daily: listReports('daily', 7), weekly: listReports('weekly', 8) },
    trending: { keywords: discoveryQueries(state.discovery).learned.slice(0, 8), tags: hotTags(state.discovery) },
    sources: sourcesMeta,
    thresholds: THRESHOLDS,
  };
  for (const lang of LANGS) {
    writeJson(path.join(dir, `feed.${lang}.json`), { meta: { ...meta, lang, categoryNames: Object.fromEntries(Object.entries(CATEGORIES).map(([id, c]) => [id, { name: c[lang], emoji: c.emoji }])) }, items: live.map((item) => feedEntry(item, lang, cards)) });
  }
  const itemsDir = path.join(dir, 'items');
  fs.rmSync(itemsDir, { recursive: true, force: true });
  for (const item of live) {
    const { fingerprint, ...pub } = item;
    writeJson(path.join(itemsDir, `${item.id}.json`), { ...pub, card: cards.has(item.id) });
  }

  db.items = [...items.values()].filter((item) => item.status !== 'expired' || started.getTime() - Date.parse(item.collectedAt) < 60 * 86400000);
  // history first: if the run dies between these writes, the next run still knows everything it has seen
  history.save(historyPath, todayN);
  writeJson(cachePath, cache);
  writeJson(dbPath, db);
  state.lastRun = started.toISOString();
  writeJson(statePath, state);

  // 12. Let the website process pending user submissions (best effort). The endpoint is OIDC-only; local runs
  // without GitHub Actions credentials skip it. This runs before the run log is written so latest.json and
  // history.json record what maintain actually returned (or why it was skipped).
  if (args.site && env.ACTIONS_ID_TOKEN_REQUEST_URL && env.ACTIONS_ID_TOKEN_REQUEST_TOKEN) {
    try {
      const token = await actionsOidcToken(env, fetchImpl);
      runLog.maintain = await ctxRequest(`${siteBase}/api/rage/maintain`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, retries: 1 });
    } catch (error) {
      runLog.maintain = { error: error.message.slice(0, 200) };
      runLog.errors.push(`maintain: ${error.message}`);
    }
  } else {
    runLog.maintain = { skipped: args.site ? 'no-oidc' : 'site-disabled' };
  }

  runLog.finishedAt = new Date(now()).toISOString();
  runLog.http = { requests: httpStats.requests, retries: httpStats.retries, failures: httpStats.failures };
  runLog.model = model ? model.summary() : { order: [], exhausted: true };
  runLog.budget = state.budget;
  runLog.feed = { published: live.length, pool: meta.counts.pool, cards: cards.size };
  writeJson(path.join(dir, 'runs', 'latest.json'), runLog);
  const runHistory = readJson(path.join(dir, 'runs', 'history.json'), []);
  runHistory.unshift({ at: runLog.startedAt, trigger: runLog.trigger, mode: runLog.mode, counts: runLog.counts, model: runLog.model, errors: runLog.errors.length, sources: Object.fromEntries(Object.entries(runLog.sources).map(([k, v]) => [k, v.ok === undefined ? 'skipped' : v.ok ? v.fetched : 'failed'])), ...(runLog.backfill ? { backfill: { done: runLog.backfill.done, total: runLog.backfill.total, remaining: runLog.backfill.remaining, doneThisRun: runLog.backfill.doneThisRun, stopReason: runLog.backfill.stopReason } } : {}), maintain: maintainSummary(runLog.maintain) });
  writeJson(path.join(dir, 'runs', 'history.json'), runHistory.slice(0, 200));
  return runLog;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  run(args).then((log) => {
    console.log(JSON.stringify({ trigger: log.trigger, mode: log.mode, backfill: log.backfill || null, counts: log.counts, sources: log.sources, model: log.model, feed: log.feed, maintain: log.maintain, errors: log.errors.slice(0, 10) }, null, 1));
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
