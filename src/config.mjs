import fs from 'node:fs';
import { fpPaths } from './paths.mjs';
import { readJSON, writeJSONAtomic, deepMerge, ensureDir } from './util.mjs';
import { PERSONAS, FIRE_LEVELS, LANGUAGES, DEFAULT_PERSONA } from './catalog.mjs';

export const DEFAULT_CONFIG = {
  configVersion: 1,
  enabled: true,
  // full fire from the first offense; repeat offenses get longer and dirtier on top (see rageMultiplier)
  fireLevel: 5,
  angerMode: 'fixed',
  persona: DEFAULT_PERSONA,
  language: 'auto',
  // Only roast when the judge rates the screw-up at least this bad (1-5).
  minSeverity: 2,
  // After a roast the agent keeps working; if it is still dumb we chase it this many more times per user turn.
  maxChase: 2,
  // Minimum seconds between two fresh (non-chase) roasts in one session.
  sessionCooldownSec: 8,
  maxRoastsPerSessionHour: 12,
  // Spend guards for the DeepSeek API.
  dailyCallLimit: 300,
  dailyBudgetUSD: 0.5,
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  requestTimeoutMs: 40000,
  // 'every_turn' asks the judge after every finished agent turn; 'suspicious' only when local signals fire.
  judgeMode: 'every_turn',
  adapters: {
    'claude-code': true,
    codex: true,
    antigravity: true,
    'chatgpt-web': true,
    'claude-web': true,
  },
  // global hotkey (Windows) to roast the most recent agent right now; four keys so it never steals an IDE shortcut
  hotkey: { enabled: true, combo: 'Ctrl+Alt+Shift+F' },
  port: 2333,
  uiLanguage: 'auto',
  // what may leave the machine: 'standard' sends short, redacted snippets; 'strict' sends no code at all
  privacy: 'standard',
  // 'off' after `fuckpilot stop`: hooks then stop bringing the daemon back
  daemon: 'on',
  onboardingDone: false,
  codexTrustAcknowledged: false,
  autoCheckUpdates: true,
  stubbornDetector: true,
  voiceEvolution: false,
  desktopPet: false,
  desktopPetClickThrough: true,
  desktopPetPosition: null,
};

/** Migrate stored config (including v0.1.0-alpha without configVersion) without dropping user keys. */
export function migrateConfig(stored) {
  const raw = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  const ver = Number(raw.configVersion);
  const next = {
    ...raw,
    configVersion: Number.isFinite(ver) && ver >= 1 ? Math.round(ver) : DEFAULT_CONFIG.configVersion,
  };
  return sanitizeConfig(deepMerge(DEFAULT_CONFIG, next));
}

export function loadConfig() {
  const p = fpPaths();
  const stored = readJSON(p.config, {}) || {};
  return migrateConfig(stored);
}

export function saveConfig(patch) {
  const p = fpPaths();
  ensureDir(p.home);
  const stored = readJSON(p.config, {}) || {};
  const nextStored = deepMerge(stored, patch || {});
  const full = migrateConfig(nextStored);
  // persist only what the user actually set, so improved defaults reach existing installs
  const persisted = { configVersion: full.configVersion };
  for (const k of Object.keys(nextStored)) if (k in full) persisted[k] = full[k];
  for (const k of ['installedAt', 'installedScript', 'installedRuntime', 'installMode', 'desktopExecutable']) {
    if (nextStored[k] !== undefined) persisted[k] = nextStored[k];
  }
  writeJSONAtomic(p.config, persisted);
  return full;
}

function clampInt(v, lo, hi, dflt) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

function clampNum(v, lo, hi, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(hi, Math.max(lo, n));
}

function sanitizePosition(pos) {
  if (!pos || typeof pos !== 'object' || Array.isArray(pos)) return null;
  const x = Number(pos.x);
  const y = Number(pos.y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: Math.round(x), y: Math.round(y) };
}

export function sanitizeConfig(c) {
  const d = DEFAULT_CONFIG;
  const out = { ...c };
  out.configVersion = clampInt(c.configVersion, 1, 999, d.configVersion);
  out.enabled = c.enabled !== false;
  out.fireLevel = clampInt(c.fireLevel, 1, 5, d.fireLevel);
  out.angerMode = c.angerMode === 'progressive' ? 'progressive' : 'fixed';
  out.persona = PERSONAS[c.persona] ? c.persona : d.persona;
  out.language = LANGUAGES[c.language] ? c.language : d.language;
  out.minSeverity = clampInt(c.minSeverity, 1, 5, d.minSeverity);
  out.maxChase = clampInt(c.maxChase, 0, 5, d.maxChase);
  out.sessionCooldownSec = clampInt(c.sessionCooldownSec, 0, 3600, d.sessionCooldownSec);
  out.maxRoastsPerSessionHour = clampInt(c.maxRoastsPerSessionHour, 1, 200, d.maxRoastsPerSessionHour);
  out.dailyCallLimit = clampInt(c.dailyCallLimit, 1, 10000, d.dailyCallLimit);
  out.dailyBudgetUSD = clampNum(c.dailyBudgetUSD, 0.01, 100, d.dailyBudgetUSD);
  out.requestTimeoutMs = clampInt(c.requestTimeoutMs, 5000, 120000, d.requestTimeoutMs);
  out.judgeMode = c.judgeMode === 'suspicious' ? 'suspicious' : 'every_turn';
  out.port = clampInt(c.port, 1024, 65535, d.port);
  out.model = typeof c.model === 'string' && c.model.trim() ? c.model.trim() : d.model;
  out.baseUrl = typeof c.baseUrl === 'string' && /^https?:\/\//.test(c.baseUrl) ? c.baseUrl.replace(/\/+$/, '') : d.baseUrl;
  out.adapters = { ...d.adapters, ...(c.adapters || {}) };
  for (const k of Object.keys(out.adapters)) out.adapters[k] = out.adapters[k] !== false;
  out.hotkey = { ...d.hotkey, ...(c.hotkey || {}) };
  out.uiLanguage = ['auto', 'zh', 'en'].includes(c.uiLanguage) ? c.uiLanguage : 'auto';
  out.privacy = c.privacy === 'strict' ? 'strict' : 'standard';
  out.daemon = c.daemon === 'off' ? 'off' : 'on';
  out.onboardingDone = !!c.onboardingDone;
  out.codexTrustAcknowledged = !!c.codexTrustAcknowledged;
  out.autoCheckUpdates = c.autoCheckUpdates !== false;
  out.stubbornDetector = c.stubbornDetector !== false;
  out.voiceEvolution = c.voiceEvolution === true;
  out.desktopPet = c.desktopPet === true;
  out.desktopPetClickThrough = c.desktopPetClickThrough !== false;
  out.desktopPetPosition = sanitizePosition(c.desktopPetPosition);
  if (!FIRE_LEVELS[out.fireLevel]) out.fireLevel = d.fireLevel;
  return out;
}

// --- API key -------------------------------------------------------------

export function getApiKey() {
  const p = fpPaths();
  const secrets = readJSON(p.secrets, {}) || {};
  if (secrets.deepseekApiKey) return { key: secrets.deepseekApiKey, source: 'fuckpilot' };
  if (process.env.DEEPSEEK_API_KEY) return { key: process.env.DEEPSEEK_API_KEY, source: 'env' };
  return { key: '', source: 'none' };
}

// DeepSeek keys already on this machine that the user can adopt with one click (never used silently,
// except the standard DEEPSEEK_API_KEY which getApiKey() honours as a fallback).
const KEY_ENV_VARS = ['DEEPSEEK_API_KEY', 'CODEX_DEEPSEEK_OFFICIAL_API_KEY', 'DEEPSEEK_OFFICIAL_API_KEY'];

export function detectKeys() {
  const out = [];
  for (const name of KEY_ENV_VARS) {
    const v = process.env[name];
    if (v && /^sk-[A-Za-z0-9_-]{16,}$/.test(v.trim())) out.push({ source: name, masked: maskKey(v.trim()) });
  }
  return out;
}

export function detectedKey(source) {
  if (!KEY_ENV_VARS.includes(source)) return '';
  const v = (process.env[source] || '').trim();
  return /^sk-[A-Za-z0-9_-]{16,}$/.test(v) ? v : '';
}

export function saveApiKey(key) {
  const p = fpPaths();
  ensureDir(p.home);
  const secrets = readJSON(p.secrets, {}) || {};
  if (key) secrets.deepseekApiKey = String(key).trim();
  else delete secrets.deepseekApiKey;
  writeJSONAtomic(p.secrets, secrets, 0o600);
  try { fs.chmodSync(p.secrets, 0o600); } catch {}
}

export function maskKey(key) {
  if (!key) return '';
  return key.length <= 10 ? '••••' : `${key.slice(0, 5)}••••${key.slice(-4)}`;
}
