// The one shape a FuckPilot diagnostic report may take: structured fields, enums, short tokens and
// counters. The client builds its report through `normalizeDiagnosticReport`; the Cloudflare Worker
// runs `validateDiagnosticReport` again on whatever arrives and never trusts the client's checks.
// Pure module: no Node imports, so the Worker bundles it unchanged.
//
// Only one field holds free text: `note`, which the user types and sees in the preview. Everything
// else is an enum, a number, a boolean, or a lowercase token like `judge_error`, so a log line, a
// prompt, a path or a key has no field to hide in.

import { redactPublic, redactSecrets } from './redaction.mjs';

export const DIAGNOSTIC_SCHEMA = 'fuckpilot.diagnostic/1';
export const MAX_REPORT_BYTES = 48 * 1024;
export const MAX_NOTE_CHARS = 800;
export const MAX_EVENTS = 200;
export const MAX_ATTEMPTS = 40;
export const MAX_ISSUES = 60;
export const MAX_COUNT_KEYS = 80;

export const ADAPTER_IDS = Object.freeze([
  'claude-code', 'codex', 'cursor', 'gemini-cli', 'antigravity', 'orca',
  'chatgpt-web', 'claude-web', 'gemini-web', 'deepseek-web',
]);
export const PROVIDER_IDS = Object.freeze(['deepseek', 'openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'lmstudio', 'custom']);
const PLATFORMS = ['win32', 'darwin', 'linux', 'freebsd', 'openbsd', 'other'];
const ARCHS = ['x64', 'arm64', 'ia32', 'arm', 'other'];
const LOCALES = ['zh', 'en', 'es-ES', 'es-419', 'other'];
const INSTALL_MODES = ['desktop', 'cli', 'dev', 'unknown'];
const JUDGE_MODES = ['every_turn', 'smart', 'suspicious'];
const PRIVACY = ['standard', 'strict'];
const SEVERITIES = ['error', 'warning', 'info'];
const KINDS = ['hook', 'browser', 'watch', 'other'];
const SOURCES = ['hook', 'daemon'];

const TOKEN_RE = /^[a-z][a-z0-9_]{0,47}$/;
const SEMVER_RE = /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-[0-9a-z.]{1,20})?$/;
const MINUTE_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}Z$/;

export class DiagnosticError extends Error {
  constructor(path, reason) {
    super(`${path}: ${reason}`);
    this.path = path;
    this.reason = reason;
  }
}

const fail = (p, r) => { throw new DiagnosticError(p, r); };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

// --- field checkers: (value, path, strict) -> clean value ---------------------
// strict=true (Worker): anything unexpected is an error. strict=false (client): unexpected values
// fall back to a safe default so a weird local config can still be reported.

const bool = (v, p, strict) => (typeof v === 'boolean' ? v : strict ? fail(p, 'boolean') : false);
const nullableBool = (v, p, strict) => (v === null ? null : bool(v, p, strict));
const int = (min, max) => (v, p, strict) => {
  if (Number.isInteger(v) && v >= min && v <= max) return v;
  if (strict) fail(p, `integer ${min}..${max}`);
  return Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : min;
};
const nullableInt = (min, max) => (v, p, strict) => (v === null ? null : int(min, max)(v, p, strict));
const oneOf = (list, fallback) => (v, p, strict) => (list.includes(v) ? v : strict ? fail(p, 'enum') : fallback);
const nullableOneOf = (list) => (v, p, strict) => (v === null ? null : list.includes(v) ? v : strict ? fail(p, 'enum') : null);
const token = (v, p, strict) => (typeof v === 'string' && TOKEN_RE.test(v) ? v : strict ? fail(p, 'token') : 'other');
const nullableToken = (v, p, strict) => (v === null ? null : typeof v === 'string' && TOKEN_RE.test(v) ? v : strict ? fail(p, 'token') : null);
const pattern = (re, fallback) => (v, p, strict) => (typeof v === 'string' && re.test(v) ? v : strict ? fail(p, 'format') : fallback);

function shape(fields) {
  return (v, p, strict) => {
    if (!isObj(v)) return strict ? fail(p, 'object') : shape(fields)({}, p, false);
    if (strict) for (const k of Object.keys(v)) if (!Object.hasOwn(fields, k)) fail(`${p}.${k}`, 'unknown field');
    const out = {};
    for (const [k, check] of Object.entries(fields)) {
      if (!Object.hasOwn(v, k)) {
        if (strict) fail(`${p}.${k}`, 'missing');
        out[k] = check(undefined, `${p}.${k}`, false);
      } else out[k] = check(v[k], `${p}.${k}`, strict);
    }
    return out;
  };
}

function list(item, max) {
  return (v, p, strict) => {
    if (!Array.isArray(v)) return strict ? fail(p, 'array') : [];
    if (v.length > max) { if (strict) fail(p, `at most ${max} items`); v = v.slice(-max); }
    return v.map((x, i) => item(x, `${p}[${i}]`, strict));
  };
}

/** token -> count map, e.g. { judge_error: 3 }. */
function counts(v, p, strict) {
  if (!isObj(v)) return strict ? fail(p, 'object') : {};
  const keys = Object.keys(v);
  if (keys.length > MAX_COUNT_KEYS && strict) fail(p, `at most ${MAX_COUNT_KEYS} keys`);
  const out = {};
  for (const k of keys.slice(0, MAX_COUNT_KEYS)) {
    if (!TOKEN_RE.test(k)) { if (strict) fail(`${p}.${k.slice(0, 40)}`, 'token key'); continue; }
    out[k] = int(0, 1e6)(v[k], `${p}.${k}`, strict);
  }
  return out;
}

function adapterFlags(v, p, strict) {
  if (!isObj(v)) return strict ? fail(p, 'object') : {};
  const out = {};
  for (const k of Object.keys(v)) {
    if (!ADAPTER_IDS.includes(k)) { if (strict) fail(`${p}.${k.slice(0, 40)}`, 'unknown adapter'); continue; }
    out[k] = bool(v[k], `${p}.${k}`, strict);
  }
  return out;
}

// Characters that can hide or reorder text in a viewer (bidi overrides, zero-width, controls).
const INVISIBLE_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F​-‏‪-‮⁠-⁩﻿]/g;

/** The user's own note, cleaned the same way on both ends. Redaction here is a courtesy, not the
 *  security boundary: the boundary is that every reader treats the note as untrusted data. */
export function cleanNote(text, literals = []) {
  let s = String(text ?? '').normalize('NFC').replace(INVISIBLE_RE, '').replace(/\r\n?/g, '\n');
  s = s.replace(/\n{3,}/g, '\n\n').trim();
  const clean = redactPublic(redactSecrets(s, literals), { lang: 'en' }).text;
  return clean.slice(0, MAX_NOTE_CHARS).replace(/\[REDACTED[^\]]*$/i, '').trimEnd();
}

function note(v, p, strict) {
  if (v === undefined || v === null) return strict && v === undefined ? fail(p, 'missing') : '';
  if (typeof v !== 'string') return strict ? fail(p, 'string') : '';
  if (strict && v.length > MAX_NOTE_CHARS) fail(p, `at most ${MAX_NOTE_CHARS} chars`);
  return cleanNote(v);
}

const REPORT = shape({
  schema: (v, p, strict) => (v === DIAGNOSTIC_SCHEMA ? v : strict ? fail(p, 'schema') : DIAGNOSTIC_SCHEMA),
  createdAt: pattern(MINUTE_RE, '1970-01-01T00:00Z'),
  app: shape({
    version: pattern(SEMVER_RE, '0.0.0'),
    installMode: oneOf(INSTALL_MODES, 'unknown'),
    uiLocale: oneOf(LOCALES, 'other'),
  }),
  system: shape({
    platform: oneOf(PLATFORMS, 'other'),
    arch: oneOf(ARCHS, 'other'),
    osRelease: pattern(/^\d{1,5}(?:\.\d{1,6}){0,2}$/, '0'),
    node: pattern(SEMVER_RE, '0.0.0'),
  }),
  config: shape({
    enabled: bool,
    provider: oneOf(PROVIDER_IDS, 'custom'),
    judgeMode: oneOf(JUDGE_MODES, 'every_turn'),
    privacy: oneOf(PRIVACY, 'standard'),
    fireLevel: int(1, 5),
    angerMode: token,
    daemon: oneOf(['auto', 'on', 'off', 'other'], 'other'),
    ttsEnabled: bool,
    ttsEngine: token,
    webhooks: int(0, 100),
    adapters: adapterFlags,
  }),
  health: shape({
    ok: bool,
    daemonRunning: bool,
    keyPresent: bool,
    configured: bool,
    redactionSelfTest: bool,
    issues: list(shape({ severity: oneOf(SEVERITIES, 'info'), code: token, adapter: nullableOneOf(ADAPTER_IDS) }), MAX_ISSUES),
    adapters: list(shape({
      id: oneOf(ADAPTER_IDS, 'claude-code'),
      kind: oneOf(KINDS, 'other'),
      present: bool,
      installed: nullableBool,
      valid: nullableBool,
    }), ADAPTER_IDS.length),
  }),
  activity: shape({
    records: int(0, 1e7),
    verdicts: counts,
    delivery: counts,
    attempts: list(shape({
      ageMin: int(0, 1e6),
      provider: oneOf(PROVIDER_IDS, 'custom'),
      ok: bool,
      code: nullableToken,
      status: int(0, 999),
      latencyMs: int(0, 600000),
    }), MAX_ATTEMPTS),
  }),
  events: list(shape({
    t: pattern(MINUTE_RE, '1970-01-01T00:00Z'),
    src: oneOf(SOURCES, 'daemon'),
    adapter: nullableOneOf(ADAPTER_IDS),
    event: token,
    reason: nullableToken,
    status: nullableInt(0, 999),
  }), MAX_EVENTS),
  eventCounts: counts,
  unparsedLines: int(0, 1e7),
  note,
});

/** Client side: coerce a locally built report into the schema (never throws). */
export function normalizeDiagnosticReport(raw) {
  return REPORT(raw, 'report', false);
}

/** Server side: strict. Returns { ok, value } or { ok:false, error } with a short machine reason. */
export function validateDiagnosticReport(raw) {
  try {
    return { ok: true, value: REPORT(raw, 'report', true) };
  } catch (err) {
    if (err instanceof DiagnosticError) return { ok: false, error: `${err.path.slice(0, 80)}: ${err.reason}` };
    throw err;
  }
}

/** Stable JSON (sorted keys) so the same report always hashes the same on both ends. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

/** What makes two reports "the same problem" for dedupe: everything except when it was made. */
export function dedupeMaterial(report) {
  const { createdAt, ...rest } = report;
  return canonicalJson(rest);
}

export const REPORT_ID_RE = /^FP-\d{8}-[A-HJ-NP-Z2-9]{8}$/;
