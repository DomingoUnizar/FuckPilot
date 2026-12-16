// Historical backfill plan: the last six months, searched in batches by platform, coding agent and typical
// failure. A task is one source query. The plan is deterministic; finished task ids are recorded in
// state.json on the data branch, so an interrupted sweep or a day with no model budget left resumes where it
// stopped without repeating work. Everything found here goes through the same prefilter, history dedupe,
// model budget, fact checks, scoring, publishing and maintenance as incremental collection.
import { AGENTS, BACKFILL } from './config.mjs';

const clean = (s) => String(s).replace(/\s+/g, ' ').trim();
const agentName = (id) => AGENTS[id]?.name || id;

/** Ordered backfill tasks: one query per source. Top agent × failure combinations come first. */
export function backfillTasks() {
  const tasks = [];
  const seen = new Set();
  const add = (source, query, lang = 'en') => {
    const q = clean(query);
    const id = `${source}|${lang}|${q}`;
    if (!q || seen.has(id)) return;
    seen.add(id);
    tasks.push({ id, source, query: q, lang });
  };
  // 1. Broad text-search platforms: top agents × typical failures, then the remaining agents, then the
  //    failures on their own, then broader scenario queries and the Chinese/Spanish sweeps on Bluesky.
  for (const source of BACKFILL.textSources) {
    for (const agent of BACKFILL.topAgents) for (const failure of BACKFILL.topFailures) add(source, `${agentName(agent)} ${failure}`);
    for (const agent of BACKFILL.coreAgents.filter((id) => !BACKFILL.topAgents.includes(id))) add(source, `${agentName(agent)} deleted`);
    for (const failure of BACKFILL.failures.en) add(source, failure);
    for (const scenario of BACKFILL.scenarios.en) add(source, scenario);
  }
  for (const source of BACKFILL.zhSources) {
    for (const failure of BACKFILL.failures.zh) add(source, failure, 'zh');
    for (const agent of BACKFILL.zhAgents) for (const failure of BACKFILL.zhTopFailures) add(source, `${agentName(agent)} ${failure}`, 'zh');
    for (const scenario of BACKFILL.scenarios.zh) add(source, scenario, 'zh');
  }
  for (const source of BACKFILL.esSources) {
    for (const failure of BACKFILL.failures.es) add(source, failure, 'es');
    for (const scenario of BACKFILL.scenarios.es) add(source, scenario, 'es');
  }
  // 2. Forums: Discourse search ordered by likes within the window.
  for (const [source, queries] of Object.entries(BACKFILL.forums)) for (const query of queries) add(source, query);
  // 3. GitHub issues in the agents' own repositories, ordered by reactions within the window.
  for (const phrase of BACKFILL.githubPhrases) add('github', phrase);
  // 4. DEV Community's public API has no full-text search: the top articles of its AI-coding tags cover the window.
  for (const tag of BACKFILL.devtoTags) add('devto', tag);
  // 5. Bilibili has a public HTML search page (30–40 cards per query); the adapter enriches candidates through
  //    the public video view API to get the original publish date, description and stats.
  for (const query of BACKFILL.bilibiliQueries) add('bilibili', query, 'zh');
  // 6. Reddit: agent × failure queries plus subreddit-scoped sweeps (OAuth app credentials required).
  for (const agent of BACKFILL.reddit.agents) for (const failure of BACKFILL.reddit.failures) add('reddit', `${agentName(agent)} ${failure}`, 'en');
  for (const sub of BACKFILL.reddit.subs) for (const failure of BACKFILL.reddit.subFailures) add('reddit', `subreddit:${sub} ${failure}`, 'en');
  // 7. X: full-archive search (Enterprise/Academic bearer token required for six-month history).
  for (const agent of BACKFILL.x.agents) for (const failure of BACKFILL.x.failures) add('x', `${agentName(agent)} ${failure}`, 'en');
  for (const agent of BACKFILL.x.zhAgents) for (const failure of BACKFILL.x.zhAgentFailures) add('x', `${agentName(agent)} ${failure}`, 'zh');
  for (const failure of BACKFILL.x.zhFailures) add('x', failure, 'zh');
  // 8. YouTube Data API v3 (free API key, 10,000 quota units/day): search ordered by view count inside the window.
  for (const query of BACKFILL.youtube.queries) add('youtube', query, 'en');
  for (const query of BACKFILL.youtube.zhQueries) add('youtube', query, 'zh');
  // Mastodon has no unauthenticated search (v2/search returns empty) and V2EX has no history API: both stay
  // incremental-only and are left out of the plan. Zhihu and Xiaohongshu need authenticated sessions and request
  // signatures, so they are documented as blocked rather than queried without a reliable public path.
  return tasks;
}

/** The fixed time window of a sweep: the last six months, ending when the sweep starts. */
export function backfillWindow(nowMs) {
  const day = 86400000;
  return { since: new Date(nowMs - BACKFILL.maxAgeDays * day).toISOString(), until: new Date(nowMs).toISOString() };
}

/** Progress of a sweep over a plan (default: the current plan). */
export function backfillProgress(state, plan = backfillTasks()) {
  const done = state.backfill?.done || {};
  const remaining = plan.filter((t) => !done[t.id]).length;
  return { total: plan.length, done: plan.length - remaining, remaining };
}