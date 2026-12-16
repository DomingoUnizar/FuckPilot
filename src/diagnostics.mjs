// Voluntary diagnostic reports. Nothing in here runs on its own: no timer, no hook, no startup path
// calls it. A report is built only when the user opens the preview, and it leaves the machine only
// through `sendDiagnosticReport`, which the dashboard route and the CLI call after an explicit
// confirmation of the exact bytes the user previewed.
//
// What goes in: version, platform, enum-valued settings, doctor results by code, recent judge
// attempts by provider/status, and log *events* reduced to tokens like `judge_error`. What never
// goes in: log text, prompts, conversation text, code, paths, session IDs, keys, model names.

import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import { fpPaths } from './paths.mjs';
import { PROVIDER_CATALOG } from './providers.mjs';
import { loadConfig, getTtsApiKey } from './config.mjs';
import { readRecords } from './store.mjs';
import { deliveryStatus } from './delivery.mjs';
import { runDoctor } from './doctor.mjs';
import {
  DIAGNOSTIC_SCHEMA, MAX_EVENTS, MAX_ATTEMPTS, MAX_REPORT_BYTES, REPORT_ID_RE, ADAPTER_IDS, PROVIDER_IDS,
  normalizeDiagnosticReport, canonicalJson, cleanNote,
} from './diagnostics-schema.mjs';

// The receiving Worker (diagnostics-worker/). An override exists for tests and self-hosting; it must be
// HTTPS, or plain HTTP to this machine only.
export const DEFAULT_DIAGNOSTICS_ENDPOINT = 'https://fuckpilot.todomingo.company/api/diagnostics/v1/reports';
const SEND_TIMEOUT_MS = 15000;
const LOG_TAIL_BYTES = 256 * 1024;
const RECORD_WINDOW = 80;

export function diagnosticsEndpoint() {
  const raw = process.env.FUCKPILOT_DIAGNOSTICS_URL;
  if (!raw) return DEFAULT_DIAGNOSTICS_ENDPOINT;
  let u;
  try { u = new URL(raw); } catch { return null; }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname);
  if (u.protocol === 'https:' || (u.protocol === 'http:' && loopback)) return u.href;
  return null;
}

const minute = (ts) => {
  const d = new Date(ts);
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 16) + 'Z' : '1970-01-01T00:00Z';
};

function readTail(file, bytes = LOG_TAIL_BYTES) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    const text = buf.toString('utf8');
    // drop a partial first line when we started mid-file
    return start > 0 ? text.slice(text.indexOf('\n') + 1) : text;
  } catch {
    return '';
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}

const LINE_RE = /^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}):\d{2}(?:\.\d+)?Z\] (?:\[([a-z0-9-]{1,30})\] )?(.*)$/;
const TOKEN_RE = /^[a-z][a-z0-9_]{0,47}$/;

/** Words that must never become a token even though they look like one (account and machine names). */
function personalWords() {
  const words = new Set();
  try { words.add(os.userInfo().username.toLowerCase()); } catch {}
  try { words.add(os.hostname().toLowerCase()); } catch {}
  return words;
}

/**
 * Reduce one log line to { t, src, adapter, event, reason, status }, or null when it does not have the
 * shape FuckPilot writes. Only tokens survive: the rest of the line (IDs, paths, URLs, numbers other
 * than an HTTP status) is discarded, not redacted.
 */
export function parseLogLine(line, src, banned = personalWords()) {
  const m = LINE_RE.exec(line);
  if (!m) return null;
  const [, ts, tag, rest] = m;
  const event = rest.split(/\s+/, 1)[0].replace(/^(stop|loop):$/, '$1');
  if (!TOKEN_RE.test(event) || banned.has(event)) return null;
  const okToken = (s) => (s && TOKEN_RE.test(s) && !banned.has(s) ? s : null);
  const paren = /\(([a-z][a-z0-9_]{0,47})\)/.exec(rest);
  const tail = rest.includes(': ') ? rest.slice(rest.lastIndexOf(': ') + 2).trim().split(/\s+/, 1)[0] : null;
  const status = /\bHTTP (\d{3})\b/.exec(rest);
  return {
    t: `${ts}Z`,
    src,
    adapter: ADAPTER_IDS.includes(tag) ? tag : null,
    event,
    reason: okToken(paren?.[1]) || okToken(tail),
    status: status ? Number(status[1]) : null,
  };
}

function collectEvents() {
  const p = fpPaths();
  const banned = personalWords();
  const events = [];
  let unparsed = 0;
  for (const [file, src] of [[p.hookLog, 'hook'], [p.daemonLog, 'daemon']]) {
    for (const line of readTail(file).split('\n')) {
      if (!line.trim()) continue;
      const ev = parseLogLine(line, src, banned);
      if (ev) events.push(ev); else unparsed++;
    }
  }
  events.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
  const eventCounts = {};
  for (const e of events) {
    const k = e.reason ? `${e.event}_${e.reason}`.slice(0, 48) : e.event;
    if (TOKEN_RE.test(k)) eventCounts[k] = (eventCounts[k] || 0) + 1;
  }
  return { events: events.slice(-MAX_EVENTS), eventCounts, unparsed };
}

function collectActivity(now = Date.now()) {
  let records = [];
  try { records = readRecords({ limit: RECORD_WINDOW }); } catch {}
  const verdicts = {};
  const delivery = {};
  const attempts = [];
  for (const r of records) {
    if (TOKEN_RE.test(String(r.verdict))) verdicts[r.verdict] = (verdicts[r.verdict] || 0) + 1;
    if (r.verdict === 'roast') {
      const st = deliveryStatus(r);
      if (TOKEN_RE.test(st)) delivery[st] = (delivery[st] || 0) + 1;
      const code = r.diagnostic?.code || r.deliveryError?.code;
      if (code && TOKEN_RE.test(code)) delivery[`error_${code}`.slice(0, 48)] = (delivery[`error_${code}`.slice(0, 48)] || 0) + 1;
    }
    for (const a of Array.isArray(r.providerAttempts) ? r.providerAttempts : []) {
      attempts.push({
        ageMin: Math.max(0, Math.round((now - (Number(r.ts) || now)) / 60000)),
        provider: PROVIDER_IDS.includes(a?.provider) ? a.provider : 'custom',
        ok: a?.ok === true,
        code: TOKEN_RE.test(String(a?.code || '')) ? a.code : null,
        status: Number.isInteger(a?.status) ? a.status : 0,
        latencyMs: Number.isFinite(a?.latencyMs) ? Math.round(a.latencyMs) : 0,
      });
    }
  }
  return { records: records.length, verdicts, delivery, attempts: attempts.slice(-MAX_ATTEMPTS) };
}

/**
 * Everything that must never appear in a bundle, as exact strings: every string stored anywhere in
 * secrets.json (whatever its layout or age), keys that come from environment variables, webhook URLs
 * (they embed tokens) and the daemon token. Pattern-based redaction cannot know a custom key's shape;
 * this list can.
 */
function secretLiterals() {
  const out = new Set();
  const add = (v) => { const s = String(v ?? '').trim(); if (s.length >= 8) out.add(s); };
  const walk = (v, depth = 0) => {
    if (depth > 6 || v === null || v === undefined) return;
    if (typeof v === 'string') add(v);
    else if (Array.isArray(v)) v.forEach((x) => walk(x, depth + 1));
    else if (typeof v === 'object') Object.values(v).forEach((x) => walk(x, depth + 1));
  };
  try { walk(JSON.parse(fs.readFileSync(fpPaths().secrets, 'utf8'))); } catch {}
  // Inspect every recognized source, even those shadowed by a saved or higher-priority key.
  for (const provider of Object.values(PROVIDER_CATALOG)) {
    for (const name of [...provider.envVars, ...(provider.runtimeEnvVars || [])]) add(process.env[name]);
  }
  add(process.env.FUCKPILOT_DIAGNOSTICS_TOKEN);
  try { add(getTtsApiKey()?.key); } catch {}
  try { for (const w of loadConfig().webhooks || []) add(w?.url); } catch {}
  try { add(fs.readFileSync(`${fpPaths().home}/daemon-token`, 'utf8')); } catch {}
  return [...out].sort((a, b) => b.length - a.length);
}

const installModeOf = (cfg) => (cfg.installMode === 'desktop' ? 'desktop' : cfg.installedScript ? 'cli' : cfg.installMode === 'cli' ? 'cli' : 'dev');

/**
 * Build the report shown in the preview. Local only: reads FuckPilot's own files and runs the local
 * doctor (no remote key probe). `note` is the user's optional description.
 */
export async function buildDiagnosticReport({ note = '', locale = 'en', now = Date.now() } = {}) {
  const cfg = loadConfig();
  let doctor = null;
  try { doctor = await runDoctor({ verifyRemote: false, locale: 'en' }); } catch {}
  const literals = secretLiterals();
  const raw = {
    schema: DIAGNOSTIC_SCHEMA,
    createdAt: minute(now),
    app: { version: doctor?.version, installMode: installModeOf(cfg), uiLocale: locale },
    system: {
      platform: process.platform,
      arch: process.arch,
      osRelease: String(os.release()).split('-')[0].split('.').slice(0, 3).join('.'),
      node: process.versions.node,
    },
    config: {
      enabled: Boolean(cfg.enabled),
      provider: cfg.provider,
      judgeMode: cfg.judgeMode,
      privacy: cfg.privacy,
      fireLevel: Number(cfg.fireLevel),
      angerMode: String(cfg.angerMode || 'fixed'),
      daemon: cfg.daemon,
      ttsEnabled: Boolean(cfg.tts?.enabled),
      ttsEngine: String(cfg.tts?.engine || 'system').toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      webhooks: Array.isArray(cfg.webhooks) ? cfg.webhooks.length : 0,
      adapters: Object.fromEntries(ADAPTER_IDS.filter((id) => typeof cfg.adapters?.[id] === 'boolean').map((id) => [id, cfg.adapters[id]])),
    },
    health: {
      ok: Boolean(doctor?.ok),
      daemonRunning: Boolean(doctor?.daemon?.running),
      keyPresent: Boolean(doctor?.keyPresent),
      configured: Boolean(doctor?.configured),
      redactionSelfTest: Boolean(doctor?.redactionSelfTest?.ok),
      // code, severity and adapter only: doctor messages carry paths and command lines
      issues: (doctor?.issues || []).map((i) => ({ severity: i.severity, code: i.code, adapter: i.adapter ?? null })),
      adapters: (doctor?.adapters || []).filter((a) => ADAPTER_IDS.includes(a.id)).map((a) => ({
        id: a.id, kind: a.kind, present: Boolean(a.present), installed: a.installed ?? null, valid: a.valid ?? null,
      })),
    },
    activity: collectActivity(now),
    ...(() => { const e = collectEvents(); return { events: e.events, eventCounts: e.eventCounts, unparsedLines: e.unparsed }; })(),
    note: cleanNote(note, literals),
  };
  let report = normalizeDiagnosticReport(raw);
  // keep the newest events if the bundle would exceed what the receiver accepts
  while (Buffer.byteLength(JSON.stringify(report)) > MAX_REPORT_BYTES && report.events.length) {
    report = { ...report, events: report.events.slice(Math.ceil(report.events.length / 2)) };
  }
  report = assertNoLeak(report, literals);
  return report;
}

/**
 * Last line of defence: the serialized report must not contain any saved secret, the home folder or
 * the account name inside a path. The note is the only free-text field, so it is dropped first;
 * if a leak is still there the report is refused rather than sent.
 */
export function assertNoLeak(report, literals = secretLiterals()) {
  const leaks = (json) => {
    const lower = json.toLowerCase();
    if (literals.some((l) => {
      const contains = (part) => json.includes(JSON.stringify(part).slice(1, -1));
      return contains(l) || (l.length > 10 && (contains(l.slice(0, 10)) || contains(l.slice(-10))));
    })) return true;
    const home = os.homedir();
    if (home && home.length > 3 && (json.includes(home) || json.includes(JSON.stringify(home).slice(1, -1)))) return true;
    let user = '';
    try { user = os.userInfo().username.toLowerCase(); } catch {}
    if (user.length >= 3 && (lower.includes(`/${user}/`) || lower.includes(`\\\\${user}\\\\`) || lower.includes(`\\${user}\\`))) return true;
    return false;
  };
  if (!leaks(JSON.stringify(report))) return report;
  const withoutNote = { ...report, note: '' };
  if (!leaks(JSON.stringify(withoutNote))) return withoutNote;
  throw Object.assign(new Error('diagnostic report failed the leak check'), { code: 'leak_check_failed' });
}

export function reportDigest(report) {
  return crypto.createHash('sha256').update(canonicalJson(report)).digest('hex');
}

export function reportFileName(report) {
  return `fuckpilot-diagnostic-${report.createdAt.replace(/[:]/g, '').replace('T', '-').replace('Z', '')}.json`;
}

/**
 * The only network call in this module. Sends exactly `report` (already previewed and confirmed by
 * the user) once; no retries, no background queue. Returns { ok, id, duplicate } or { ok:false, code }.
 */
export async function sendDiagnosticReport(report, { endpoint = diagnosticsEndpoint(), version = '0.0.0', fetchImpl = globalThis.fetch } = {}) {
  if (!endpoint) return { ok: false, code: 'endpoint_invalid' };
  const token = endpoint === diagnosticsEndpoint() ? process.env.FUCKPILOT_DIAGNOSTICS_TOKEN : '';
  if (token && !/^[!-~]{32,512}$/.test(token)) return { ok: false, code: 'unauthorized' };
  const body = JSON.stringify(report);
  if (Buffer.byteLength(body) > MAX_REPORT_BYTES) return { ok: false, code: 'too_large' };
  let res;
  try {
    res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), 'Content-Type': 'application/json', 'User-Agent': `FuckPilot/${version} diagnostics` },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
    });
  } catch (err) {
    return { ok: false, code: err?.name === 'TimeoutError' ? 'timeout' : 'unreachable' };
  }
  let data = null;
  try {
    const text = await res.text();
    if (text.length <= 4096) data = JSON.parse(text);
  } catch {}
  if (res.ok && data?.ok === true && typeof data.id === 'string' && REPORT_ID_RE.test(data.id)) {
    return { ok: true, id: data.id, duplicate: data.duplicate === true };
  }
  if (res.status === 401) return { ok: false, code: 'unauthorized' };
  if (res.status === 429) return { ok: false, code: 'rate_limited' };
  if (res.status === 413) return { ok: false, code: 'too_large' };
  if (res.status === 400) return { ok: false, code: 'rejected' };
  return { ok: false, code: res.ok ? 'bad_response' : 'server_error', status: res.status };
}

/**
 * Previews waiting for a decision, keyed by digest. Sending requires the digest of a preview the user
 * saw, so a route call cannot make the daemon assemble and upload a report on its own.
 */
const PENDING_TTL_MS = 30 * 60 * 1000;
const pending = new Map();

export function rememberPreview(report, now = Date.now()) {
  for (const [k, v] of pending) if (now - v.at > PENDING_TTL_MS) pending.delete(k);
  while (pending.size >= 8) pending.delete(pending.keys().next().value);
  const digest = reportDigest(report);
  pending.set(digest, { report, at: now });
  return digest;
}

export function takePreview(digest, now = Date.now()) {
  const hit = typeof digest === 'string' ? pending.get(digest) : null;
  if (!hit || now - hit.at > PENDING_TTL_MS) return null;
  return hit.report;
}

export function forgetPreview(digest) {
  pending.delete(digest);
}
