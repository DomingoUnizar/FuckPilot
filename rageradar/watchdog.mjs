#!/usr/bin/env node
// RageRadar watchdog. GitHub's `schedule` trigger is best effort: it can be delayed and, as seen on
// 2026-12-15/16, silently stop firing. This script runs from rageradar-watchdog.yml (independent of
// rageradar.yml's own cron) and dispatches rageradar.yml with reason=watchdog only when the current 3-hour
// slot has no run at all after a grace period. It never dispatches while a run is queued or running, and a
// run that already started in the slot (whatever its outcome) counts, so a failing run is alerted once by
// rageradar.yml instead of being re-dispatched in a loop.
//
//   node rageradar/watchdog.mjs            # check, dispatch if needed, alert
//   WATCHDOG_DRY_RUN=1 node rageradar/watchdog.mjs   # check only
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { alert } from './alert.mjs';

const SLOT_HOURS = 3;
const SLOT_MINUTE = 17;       // rageradar.yml: cron '17 */3 * * *'
export const GRACE_MINUTES = 60; // the only observed scheduled start was 49 minutes late
const ACTIVE = ['queued', 'in_progress', 'waiting', 'requested', 'pending'];

/** Start (ms) of the 3-hour slot that contains `nowMs` (slots start at 00:17, 03:17, … UTC). */
export function latestSlot(nowMs) {
  const d = new Date(nowMs);
  const hour = Math.floor(d.getUTCHours() / SLOT_HOURS) * SLOT_HOURS;
  let slot = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hour, SLOT_MINUTE, 0);
  if (slot > nowMs) slot -= SLOT_HOURS * 3600000;
  return slot;
}

/** Decide from the recent workflow runs (GitHub API shape) whether a fallback dispatch is needed. */
export function decide(runs, { nowMs, graceMinutes = GRACE_MINUTES } = {}) {
  const list = (Array.isArray(runs) ? runs : []).map((r) => ({ status: r.status, created: Date.parse(r.created_at), event: r.event, conclusion: r.conclusion, url: r.html_url || '' })).filter((r) => Number.isFinite(r.created));
  const active = list.find((r) => ACTIVE.includes(r.status));
  const slot = latestSlot(nowMs);
  const slotIso = new Date(slot).toISOString();
  if (active) return { dispatch: false, reason: 'run-active', slot: slotIso, active: active.status };
  if (list.some((r) => r.created >= slot)) return { dispatch: false, reason: 'slot-ran', slot: slotIso };
  const graceUntil = slot + graceMinutes * 60000;
  if (nowMs < graceUntil) return { dispatch: false, reason: 'grace', slot: slotIso, graceUntil: new Date(graceUntil).toISOString() };
  const last = [...list].sort((a, b) => b.created - a.created)[0] || null;
  return { dispatch: true, reason: 'slot-missed', slot: slotIso, last: last ? { at: new Date(last.created).toISOString(), event: last.event, conclusion: last.conclusion, url: last.url } : null };
}

export async function watch({ env = process.env, fetchImpl = globalThis.fetch, now = () => Date.now(), log = console.log } = {}) {
  const repo = env.GITHUB_REPOSITORY;
  const token = env.GH_TOKEN || env.GITHUB_TOKEN;
  if (!repo || !token) throw new Error('watchdog needs GITHUB_REPOSITORY and GH_TOKEN');
  const api = `https://api.github.com/repos/${repo}`;
  const headers = { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'user-agent': 'RageRadar-watchdog' };
  const listRuns = async () => {
    const res = await fetchImpl(`${api}/actions/workflows/rageradar.yml/runs?per_page=20`, { headers });
    if (!res.ok) throw new Error(`list runs: HTTP ${res.status}`);
    return (await res.json()).workflow_runs || [];
  };
  const graceMinutes = Number(env.WATCHDOG_GRACE_MINUTES) > 0 ? Number(env.WATCHDOG_GRACE_MINUTES) : GRACE_MINUTES;
  const out = { checkedAt: new Date(now()).toISOString() };
  try {
    const verdict = decide(await listRuns(), { nowMs: now(), graceMinutes });
    Object.assign(out, verdict);
    if (!verdict.dispatch) { log(JSON.stringify(out)); return out; }
    // A scheduled run may have appeared between the first check and now: lookup again before dispatching.
    const again = decide(await listRuns(), { nowMs: now(), graceMinutes });
    if (!again.dispatch) { Object.assign(out, again, { reason: `recheck-${again.reason}` }); log(JSON.stringify(out)); return out; }
    if (env.WATCHDOG_DRY_RUN === '1') { out.dryRun = true; log(JSON.stringify(out)); return out; }
    const res = await fetchImpl(`${api}/actions/workflows/rageradar.yml/dispatches`, {
      method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify({ ref: env.WATCHDOG_REF || 'main', inputs: { reason: 'watchdog' } }),
    });
    out.dispatched = res.ok || res.status === 204;
    if (!out.dispatched) out.error = `dispatch: HTTP ${res.status}`;
    if (out.dispatched) {
      const actionsUrl = `https://github.com/${repo}/actions/workflows/rageradar.yml`;
      const body = [
        `RageRadar 的 GitHub 定时触发（${verdict.slot} 这一档，cron 17 */3 * * *）在宽限期 ${graceMinutes} 分钟后仍没有任何运行，看门狗已用 \`reason=watchdog\` 触发一次兜底运行。`,
        '',
        `- 检查时间：${out.checkedAt}`,
        `- 上一档运行：${verdict.last ? `${verdict.last.at}（${verdict.last.event}，${verdict.last.conclusion}）` : '无'}`,
        `- 运行列表：${actionsUrl}`,
        '',
        '这次运行在 runs/latest.json 里记为 `trigger: "watchdog"`，不会算作 schedule 定时成功。如果这条告警反复出现，说明 GitHub 的 schedule 触发器仍在丢档。',
      ].join('\n');
      try { out.alert = await alert({ repo, token, title: 'RageRadar 定时调度未触发，已由兜底运行接管', body, fetchImpl }); } catch (error) { out.alertError = error.message; }
    }
    log(JSON.stringify(out));
    return out;
  } catch (error) {
    out.error = error.message;
    try { await alert({ repo, token, title: 'RageRadar 看门狗执行失败', body: `看门狗在 ${out.checkedAt} 执行失败：${error.message}\n\nhttps://github.com/${repo}/actions/workflows/rageradar-watchdog.yml`, fetchImpl }); } catch { /* the failed workflow is still visible on Actions */ }
    log(JSON.stringify(out));
    throw error;
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
  watch().then((r) => { if (r.error && !r.dispatched) process.exitCode = 1; }).catch((error) => { console.error(error.message); process.exitCode = 1; });
}