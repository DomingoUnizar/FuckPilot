#!/usr/bin/env node
// RageRadar: one collection run. Designed to run unattended on a schedule (GitHub Actions, see
// .github/workflows/rageradar.yml) against a data directory that holds all state and published output.
//
//   node rageradar/run.mjs --data <dir> [--sources hn,bluesky] [--no-model] [--cards] [--no-site] [--analyze N]
//
// Pipeline: collect (incremental, per source, isolated failures) -> keyword pre-filter -> dedupe ->
// enrich -> AI analysis (budgeted) -> fact checks (evidence, numbers, privacy, source alive) -> score ->
// publish / pool / reject -> pool promotion -> re-check published -> discovery -> feeds, reports, cards.
import fs from 'node:fs';
import path from 'node:path';
import { BRAND, SOURCES, LIMITS, AGENTS, CATEGORIES, THRESHOLDS } from './config.mjs';
import { ADAPTERS } from './sources/index.mjs';
import { request, stats as httpStats } from './http.mjs';
import { prefilter } from './prefilter.mjs';
import { createIndex } from './dedupe.mjs';
import { createRouter, providersFor } from './model.mjs';
import { sizeFor, maxTokensFor, learnBatch } from './batching.mjs';
import { analyzeBatch, editBatch, verifyResult } from './analyze.mjs';
import { heat, scoreOf, gates, decide, hotness } from './score.mjs';
import { redactPublic } from '../src/redaction.mjs';
import { learn, queries as discoveryQueries, extraAgents, hotTags, emptyDiscovery } from './discover.mjs';
import { dailyReport, weeklyReport, eventPost, weeklyPosts } from './report.mjs';
import { sha, clip, isoDay, isoWeek, norm } from './util.mjs';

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
function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 1)}\n`);
}

export function itemId(source, sourceId) {
  return `rr-${sha(`${source}:${sourceId}`, 10)}`;
}

/** Public, redacted record for an analyzed incident. */
export function buildRecord(raw, analysis, { now = new Date().toISOString(), model = null } = {}) {
  // raw.title/raw.text are already redacted (see redactRaw); the quote is redacted again in case the model added anything.
  const quote = redactPublic(analysis.evidence || '', { lang: raw.lang === 'zh' ? 'zh' : 'en' });
  const checks = verifyResult(raw, analysis);
  const redactHeavy = (raw.redactedCount || 0) > 4;
  return {
    id: itemId(raw.source, raw.sourceId),
    origin: 'external',
    source: raw.source,
    sourceName: SOURCES[raw.source]?.name || raw.source,
    sourceId: raw.sourceId,
    url: raw.url,
    community: raw.community,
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
    sourceName: item.sourceName,
    community: item.community,
    url: item.url,
    postedAt: item.postedAt,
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
  };
}

export async function run(args, { fetchImpl = globalThis.fetch, adapters = ADAPTERS, now = () => Date.now(), log = console.log, env = process.env } = {}) {
  const started = new Date(now());
  const dir = path.resolve(args.data);
  const statePath = path.join(dir, 'state.json');
  const dbPath = path.join(dir, 'db.json');
  const state = readJson(statePath, { version: 1, cursors: {}, seen: {}, health: {}, discovery: emptyDiscovery(), budget: { day: '', calls: 0 } });
  const db = readJson(dbPath, { items: [], rejected: [], backlog: [] });
  db.backlog = db.backlog || [];
  const items = new Map(db.items.map((item) => [item.id, item]));
  const runLog = { startedAt: started.toISOString(), sources: {}, counts: { fetched: 0, fresh: 0, prefiltered: 0, duplicates: 0, analyzed: 0, incidents: 0, published: 0, pooled: 0, rejected: 0, promoted: 0, gone: 0 }, model: null, errors: [] };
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
  const q = discoveryQueries(state.discovery);
  const maxAge = args.backfill ? LIMITS.backfillMaxAgeDays : LIMITS.maxAgeDays;
  const extra = extraAgents(state.discovery);
  const raws = [];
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
      // Backfill: the platforms' all-time best matches instead of the newest posts; cursors stay where they are.
      const { items: got, cursor } = await adapter.collect({ cursor: args.backfill ? null : state.cursors[id], backfill: args.backfill, queries: q, maxAgeDays: maxAge, perSource: args.backfill ? LIMITS.backfillPerSource : LIMITS.perSourcePerRun, request: softRequest, extraTags: hotTags(state.discovery) });
      if (soft.failed && !soft.ok) throw soft.last;
      if (!args.backfill) state.cursors[id] = cursor;
      health.fails = 0;
      health.lastOk = started.toISOString();
      raws.push(...got);
      runLog.sources[id] = { ok: true, fetched: got.length, ms: Date.now() - t0, ...(soft.failed ? { partialErrors: soft.failed, lastError: soft.last.message.slice(0, 160) } : {}) };
    } catch (error) {
      health.fails++;
      health.lastError = `${started.toISOString()} ${error.message}`.slice(0, 300);
      if (health.fails >= LIMITS.sourceFailuresBeforePause) { health.pausedRuns = LIMITS.sourcePauseRuns; health.fails = 0; }
      runLog.sources[id] = { ok: false, error: error.message.slice(0, 200), ms: Date.now() - t0 };
    }
  }
  runLog.counts.fetched = raws.length;

  // 3. New posts only, pre-filter, dedupe.
  const index = createIndex([...items.values(), ...db.rejected]);
  const candidates = [];
  for (const raw of raws) {
    const key = `${raw.source}:${raw.sourceId}`;
    if (state.seen[key]) continue;
    state.seen[key] = started.getTime();
    runLog.counts.fresh++;
    const pf = prefilter(raw, { maxAgeDays: maxAge, extraAgents: extra, now: now() });
    if (!pf.pass) continue;
    runLog.counts.prefiltered++;
    const dup = index.find({ ...raw, fingerprint: `${raw.title} ${raw.text}` });
    if (dup) {
      runLog.counts.duplicates++;
      const known = items.get(dup);
      if (known && !known.alsoOn?.some((u) => u === raw.url) && known.url !== raw.url) {
        known.alsoOn = [...(known.alsoOn || []), raw.url].slice(0, 5);
        known.engagement = { ...known.engagement, n: (known.engagement?.n || 0) + (raw.engagement?.n || 0) };
      }
      continue;
    }
    index.add({ id: itemId(raw.source, raw.sourceId), source: raw.source, sourceId: raw.sourceId, url: raw.url, links: raw.links, fingerprint: `${raw.title} ${raw.text}` });
    candidates.push({ raw, pf });
  }
  candidates.sort((a, b) => b.pf.pre - a.pf.pre);
  // Posts that could not get a model analysis earlier go first; then the best new ones.
  const backlog = db.backlog.filter((c) => started.getTime() - c.at < 7 * 86400000);
  db.backlog = [];
  const chosen = [...backlog, ...candidates].slice(0, args.analyze);
  db.backlog.push(...[...backlog, ...candidates].slice(args.analyze).slice(0, 1000)
    .map((c) => (c.redacted ? c : { ...c, raw: redactRaw(c.raw), redacted: true, at: c.at || started.getTime() })));

  // 4. Enrich partial posts (forum search blurbs, article descriptions).
  for (const c of chosen) {
    const adapter = adapters[c.raw.source];
    if (c.raw.partial && adapter.enrich) {
      try { c.raw = await adapter.enrich(c.raw, { request: ctxRequest }); c.redacted = false; } catch (error) { runLog.errors.push(`enrich ${c.raw.source}: ${error.message}`); }
    }
  }

  // Redact before anything leaves this process or is written to the public data branch.
  for (const c of chosen) if (!c.redacted) { c.raw = redactRaw(c.raw); c.redacted = true; }

  // 5. Analysis with a daily model budget; heuristic fallback keeps the run going.
  const today = isoDay(started);
  if (state.budget.day !== today || !state.budget.providers) state.budget = { day: today, providers: {} };
  // Router: free channel first, then Workers AI free plan; both out of budget → analysis pauses until tomorrow.
  const model = args.model ? createRouter({ providers: providersFor(env, fetchImpl), budget: state.budget, log: (m) => runLog.errors.push(m) }) : null;
  // One call per batch does screening, ratings, evidence and trilingual copy. The batch size adapts per provider
  // (batching.mjs); posts missing from an answer are retried on their own, never the whole batch again.
  const analyses = new Map();
  const queue = [...chosen];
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


  // 6. Records, checks, decisions.
  const accepted = [];
  for (const [c, analysis] of analyses) {
    if (!analysis.incident) {
      db.rejected.push({ id: itemId(c.raw.source, c.raw.sourceId), source: c.raw.source, sourceId: c.raw.sourceId, url: c.raw.url, at: started.getTime(), reason: 'not_incident' });
      runLog.counts.rejected++;
      continue;
    }
    runLog.counts.incidents++;
    accepted.push({ item: c.raw, analysis });
    const record = rescore(buildRecord(c.raw, analysis, { now: started.toISOString(), model: model?.used.at(-1) || null }), votes);
    let status = decide(record.score.total, record.gates);
    if (status !== 'rejected') {
      // Only now spend a request on liveness: the source must still be there before anything is shown.
      try {
        const res = await adapters[record.source].check(record, { request: ctxRequest });
        record.checks.alive = res.alive;
        record.checks.checkedAt = started.toISOString();
        if (res.engagement) record.engagement = { ...record.engagement, ...res.engagement };
      } catch (error) {
        record.checks.alive = null; // unknown: not published this run, retried with the pool
        runLog.errors.push(`check ${record.source}: ${error.message.slice(0, 120)}`);
      }
      rescore(record, votes);
      status = decide(record.score.total, record.gates);
      if (status === 'published' && record.checks.alive !== true) status = 'pool';
    }
    if (status === 'rejected') {
      db.rejected.push({ id: record.id, source: record.source, sourceId: record.sourceId, url: record.url, at: started.getTime(), reason: `score_${record.score.total}` });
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
    if (decide(item.score.total, item.gates.filter((g) => g !== 'source_gone')) !== 'published') continue;
    try {
      const res = await adapters[item.source].check(item, { request: ctxRequest });
      item.checks.alive = res.alive;
      item.checks.checkedAt = started.toISOString();
      if (res.engagement) item.engagement = { ...item.engagement, ...res.engagement };
    } catch { continue; }
    rescore(item, votes);
    if (decide(item.score.total, item.gates) === 'published' && item.checks.alive) {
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
    .filter((item) => item.status === 'published' && (started.getTime() - Date.parse(item.checks.checkedAt || 0)) / 86400000 >= LIMITS.recheckAfterDays)
    .sort((a, b) => Date.parse(a.checks.checkedAt || 0) - Date.parse(b.checks.checkedAt || 0))
    .slice(0, LIMITS.recheckPerRun);
  for (const item of due) {
    try {
      const res = await adapters[item.source].check(item, { request: ctxRequest });
      item.checks.checkedAt = started.toISOString();
      if (!res.alive) { item.checks.alive = false; item.status = 'gone'; item.goneAt = started.toISOString(); runLog.counts.gone++; continue; }
      if (res.engagement) item.engagement = { ...item.engagement, ...res.engagement };
      rescore(item, votes);
    } catch (error) { runLog.errors.push(`recheck ${item.source}: ${error.message.slice(0, 120)}`); }
  }

  // 9. Discovery.
  state.discovery = learn(state.discovery, accepted);

  // 10. Housekeeping: bounded seen-set and rejected list.
  const seenEntries = Object.entries(state.seen).sort((a, b) => b[1] - a[1]).slice(0, LIMITS.seenMax);
  state.seen = Object.fromEntries(seenEntries);
  db.rejected = db.rejected.filter((r) => started.getTime() - r.at < 60 * 86400000).slice(-4000);

  // 11. Outputs.
  const published = [...items.values()].filter((item) => item.status === 'published')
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
  writeJson(dbPath, db);
  state.lastRun = started.toISOString();
  writeJson(statePath, state);

  runLog.finishedAt = new Date(now()).toISOString();
  runLog.http = { requests: httpStats.requests, retries: httpStats.retries, failures: httpStats.failures };
  runLog.model = model ? model.summary() : { order: [], exhausted: true };
  runLog.budget = state.budget;
  runLog.feed = { published: live.length, pool: meta.counts.pool, cards: cards.size };
  writeJson(path.join(dir, 'runs', 'latest.json'), runLog);
  const history = readJson(path.join(dir, 'runs', 'history.json'), []);
  history.unshift({ at: runLog.startedAt, counts: runLog.counts, model: runLog.model, errors: runLog.errors.length, sources: Object.fromEntries(Object.entries(runLog.sources).map(([k, v]) => [k, v.ok === undefined ? 'skipped' : v.ok ? v.fetched : 'failed'])) });
  writeJson(path.join(dir, 'runs', 'history.json'), history.slice(0, 200));

  // 12. Let the website process pending user submissions (best effort).
  if (args.site) {
    try { runLog.maintain = await ctxRequest(`${siteBase}/api/rage/maintain`, { method: 'POST', retries: 1 }); } catch (error) { runLog.errors.push(`maintain: ${error.message}`); }
  }
  return runLog;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  run(args).then((log) => {
    console.log(JSON.stringify({ counts: log.counts, sources: log.sources, model: log.model, feed: log.feed, errors: log.errors.slice(0, 10) }, null, 1));
  }).catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
