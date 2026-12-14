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

export async function collect(ctx) {
  const since = (ctx.cursor?.since || new Date(Date.now() - ctx.maxAgeDays * 86400000).toISOString()).slice(0, 19);
  const items = new Map();
  let newest = ctx.cursor?.since || '';
  const repoQuery = SOURCES.github.repos.map((repo) => `repo:${repo}`).join(' ');
  // GitHub search allows at most five AND/OR/NOT operators per query: split the terms into pairs.
  for (let i = 0; i < TERMS.length; i += 2) {
    const terms = TERMS.slice(i, i + 2).join(' OR ');
    const q = ctx.backfill ? `${repoQuery} is:issue ${terms}` : `${repoQuery} is:issue created:>${since} ${terms}`;
    const sort = ctx.backfill ? 'reactions' : 'created';
    const data = await ctx.request(`${API}/search/issues?q=${encodeURIComponent(q)}&sort=${sort}&order=desc&per_page=30`, { headers: headers(), gapMs: 2500 });
    for (const issue of data?.items || []) {
      if (items.has(issue.id) || issue.pull_request) continue;
      if (issue.created_at > newest) newest = issue.created_at;
      const repo = issue.repository_url.split('/repos/')[1];
      items.set(issue.id, {
        source: 'github',
        sourceId: `${repo}#${issue.number}`,
        url: issue.html_url,
        title: String(issue.title || ''),
        text: String(issue.body || '').slice(0, 6000),
        community: `github.com/${repo}`,
        lang: 'en',
        postedAt: issue.created_at,
        engagement: engagement(issue),
        links: [],
      });
    }
  }
  return { items: [...items.values()].slice(0, ctx.perSource), cursor: { since: newest || ctx.cursor?.since || '' } };
}

export async function check(item, ctx) {
  const [repo, number] = item.sourceId.split('#');
  const data = await ctx.request(`${API}/repos/${repo}/issues/${number}`, { headers: headers(), gapMs: 1000, okStatuses: [404, 410] });
  if (!data || data.state_reason === 'spam') return { alive: false };
  return { alive: true, engagement: engagement(data) };
}
