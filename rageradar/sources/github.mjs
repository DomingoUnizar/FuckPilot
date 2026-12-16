// GitHub issues in the coding agents' own repositories, through the REST search API.
// Uses GITHUB_TOKEN when present (GitHub Actions provides one); works unauthenticated at a lower rate.
import { SOURCES } from '../config.mjs';

const API = 'https://api.github.com';
// Phrases about the agent's behaviour, not the tool's bugs.
const TERMS = ['"deleted my"', '"without asking"', '"claimed it"', '"pretended"', '"ignored my"', '"rm -rf"', '"force push"', '"lied"', '"hardcoded the"', '"disabled the test"'];

const headers = () => {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '';
  return {
    accept: 'application/vnd.github+json',
    'x-github-api-version': '2022-11-28',
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
};

const engagement = (issue) => {
  const reactions = Number(issue.reactions?.total_count) || 0;
  const comments = Number(issue.comments) || 0;
  return { n: reactions + comments, reactions, comments };
};

function toItem(issue) {
  const repo = issue.repository_url.split('/repos/')[1];
  return {
    source: 'github',
    sourceId: `${repo}#${issue.number}`,
    url: issue.html_url,
    title: String(issue.title || ''),
    text: String(issue.body || '').slice(0, 6000),
    community: `github.com/${repo}`,
    author: String(issue.user?.login || '').trim(),
    lang: 'en',
    postedAt: issue.created_at,
    engagement: engagement(issue),
    links: [],
  };
}

export async function collect(ctx) {
  const since = (ctx.cursor?.since || new Date(Date.now() - ctx.maxAgeDays * 86400000).toISOString()).slice(0, 19);
  const bf = ctx.backfill && typeof ctx.backfill === 'object' ? ctx.backfill : null;
  const items = new Map();
  let newest = ctx.cursor?.since || '';
  const repoQuery = SOURCES.github.repos.map((repo) => `repo:${repo}`).join(' ');
  // GitHub search allows at most five AND/OR/NOT operators per query: incremental runs split the terms into
  // pairs; a backfill task is a single quoted phrase inside the sweep's date window, ordered by reactions.
  const queries = bf
    ? (ctx.queries.en || []).map((term) => `${repoQuery} is:issue created:${String(bf.since).slice(0, 10)}..${String(bf.until).slice(0, 10)} ${term}`)
    : Array.from({ length: Math.ceil(TERMS.length / 2) }, (_, i) => `${repoQuery} is:issue created:>${since} ${TERMS.slice(i * 2, i * 2 + 2).join(' OR ')}`);
  for (const q of queries) {
    const data = await ctx.request(`${API}/search/issues?q=${encodeURIComponent(q)}&sort=${bf ? 'reactions' : 'created'}&order=desc&per_page=30`, { headers: headers(), gapMs: 2500 });
    for (const issue of data?.items || []) {
      if (items.has(issue.id) || issue.pull_request) continue;
      if (!bf && issue.created_at > newest) newest = issue.created_at;
      items.set(issue.id, toItem(issue));
      if (items.size >= ctx.perSource) break;
    }
    if (items.size >= ctx.perSource) break;
  }
  return { items: [...items.values()].slice(0, ctx.perSource), cursor: { since: newest || ctx.cursor?.since || '' } };
}

export async function check(item, ctx) {
  const [repo, number] = item.sourceId.split('#');
  const data = await ctx.request(`${API}/repos/${repo}/issues/${number}`, { headers: headers(), gapMs: 1000, okStatuses: [404, 410] });
  if (!data || data.state_reason === 'spam') return { alive: false };
  return {
    alive: true,
    engagement: engagement(data),
    url: data.html_url,
    author: String(data.user?.login || ''),
    postedAt: data.created_at || '',
    title: String(data.title || ''),
    text: String(data.body || ''),
  };
}
