#!/usr/bin/env node
// One alert channel for RageRadar: a single open GitHub issue labelled `rageradar-alert`. The first alert
// opens it, later alerts comment on it. No extra service or secret: a workflow's own GITHUB_TOKEN with
// `issues: write` is enough. Closing the issue resets it (the next alert opens a fresh one).
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ALERT_LABEL = 'rageradar-alert';

export async function alert({ repo, token, title, body, fetchImpl = globalThis.fetch }) {
  if (!repo || !token) throw new Error('alert needs GITHUB_REPOSITORY and GH_TOKEN');
  const api = `https://api.github.com/repos/${repo}`;
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'RageRadar', 'content-type': 'application/json' };
  const call = async (url, init = {}) => {
    const res = await fetchImpl(url, { headers, ...init });
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${url.replace(api, '')}: HTTP ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  };
  try { await call(`${api}/labels`, { method: 'POST', body: JSON.stringify({ name: ALERT_LABEL, color: 'b60205', description: 'RageRadar unattended run alert' }) }); } catch { /* label already exists */ }
  const open = await call(`${api}/issues?state=open&labels=${ALERT_LABEL}&per_page=5`);
  const issue = Array.isArray(open) ? open[0] : null;
  if (issue) {
    await call(`${api}/issues/${issue.number}/comments`, { method: 'POST', body: JSON.stringify({ body }) });
    return { issue: issue.number, commented: true };
  }
  const created = await call(`${api}/issues`, { method: 'POST', body: JSON.stringify({ title, body, labels: [ALERT_LABEL] }) });
  return { issue: created?.number ?? null, commented: false };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  alert({
    repo: process.env.GITHUB_REPOSITORY,
    token: process.env.GH_TOKEN || process.env.GITHUB_TOKEN,
    title: process.env.ALERT_TITLE || 'RageRadar alert',
    body: process.env.ALERT_BODY || '',
  }).then((r) => console.log(JSON.stringify(r))).catch((error) => { console.error(error.message); process.exitCode = 1; });
}