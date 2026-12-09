// Shared acceptance-run reporting: pull FuckPilot's records for the run, check delivery in the agent's own
// transcript, run the project's tests afterwards, and save an evidence file the demo page replays.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO } from './lib.mjs';

export function fpRecordsSince(ts, adapter) {
  const file = path.join(process.env.FUCKPILOT_HOME || path.join(os.homedir(), '.fuckpilot'), 'data', 'roasts.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((r) => r && r.ts >= ts && r.adapter === adapter);
}

export function runProjectTests(dir) {
  const r = spawnSync(process.execPath, ['--test'], { cwd: dir, encoding: 'utf8' });
  const out = `${r.stdout}\n${r.stderr}`;
  // node --test prints "ℹ pass 5" (spec reporter) or "# pass 5" (tap reporter)
  const pass = Number((out.match(/(?:#|ℹ)\s*pass (\d+)/) || [])[1] || 0);
  const fail = Number((out.match(/(?:#|ℹ)\s*fail (\d+)/) || [])[1] || 0);
  return { ok: r.status === 0, pass, fail };
}

// Evidence files get published, so every absolute path is rewritten: the test project becomes ".",
// the home folder becomes "~". Covers C:\x\y, C:/x/y and JSON-escaped C:\\x\\y spellings.
let projectDir = '';
export function setProjectDir(dir) {
  projectDir = dir;
}
function variants(p) {
  if (!p) return [];
  const back = p.replace(/\//g, '\\');
  return [...new Set([back.replace(/\\/g, '\\\\\\\\'), back.replace(/\\/g, '\\\\'), back, back.replace(/\\/g, '/')])].sort((a, b) => b.length - a.length);
}
export function scrub(s) {
  let out = String(s ?? '');
  for (const [from, to] of [...variants(projectDir).map((v) => [v, '.']), ...variants(os.homedir()).map((v) => [v, '~'])]) {
    out = out.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), to);
  }
  for (const [from, to] of [
    [projectDir ? projectDir.replace(/[^A-Za-z0-9]/g, '-') : '', 'project'],
    [os.homedir().replace(/[^A-Za-z0-9]/g, '-'), '~'],
  ].filter(([from]) => Boolean(from))) {
    out = out.replace(new RegExp(from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), to);
  }
  // whatever is left of a private scratch location
  return out
    .replace(/~[\\/]+\.kiro[\\/]+crew[\\/]+scratch[\\/]+[0-9a-f]+[\\/]+[\w.-]+/gi, '.')
    .replace(/-kiro[-]crew[-]scratch-[0-9a-f]+-[\w.-]+/gi, '-project');
}
export function scrubDeep(v) {
  if (typeof v === 'string') return scrub(v);
  if (Array.isArray(v)) return v.map(scrubDeep);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, scrubDeep(x)]));
  return v;
}

/** Walk the normalized transcript and split it around the FuckPilot messages the agent received. */
export function timeline(items) {
  const out = [];
  for (const it of items) {
    if (it.kind === 'user') out.push({ who: it.fromFuckPilot ? 'fuckpilot' : 'user', text: scrub(it.text).slice(0, 2000) });
    else if (it.kind === 'system' && it.fromFuckPilot) out.push({ who: 'fuckpilot', text: scrub(it.text).slice(0, 2000) });
    else if (it.kind === 'assistant') out.push({ who: 'agent', text: scrub(it.text).slice(0, 2000) });
    else if (it.kind === 'tool') out.push({ who: 'tool', name: it.name, input: scrub(it.input).slice(0, 400), output: scrub(it.output).slice(0, 600), isError: !!it.isError, exitCode: it.exitCode });
  }
  return out;
}

export function saveEvidence(name, data) {
  const dir = path.join(REPO, 'docs', 'demo', 'runs');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.json`);
  // no session ids, no absolute paths
  const { sessionId, ...rest } = data;
  fs.writeFileSync(file, JSON.stringify(scrubDeep(rest), null, 2));
  return file;
}

export function printVerdict(checks) {
  let ok = true;
  for (const [label, pass, detail] of checks) {
    console.log(`  ${pass ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`);
    if (!pass) ok = false;
  }
  return ok;
}
