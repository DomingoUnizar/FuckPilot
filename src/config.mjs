import fs from 'node:fs';
import { fpPaths } from './paths.mjs';
import { readJSON, readJSONRecoverable, writeJSONAtomic, deepMerge, ensureDir } from './util.mjs';
import { PERSONAS, FIRE_LEVELS, LANGUAGES, DEFAULT_PERSONA, allPersonas } from './catalog.mjs';
import { SHARE_THEMES } from './share.mjs';
import { sanitizeWebhooks } from './webhook.mjs';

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
  // 'every_turn' asks the judge after every finished agent turn; 'smart' skips clean verified turns; 'suspicious' only when local signals fire.
  judgeMode: 'every_turn',
  adapters: {
    'claude-code': true,
    codex: true,
    cursor: true,
    'gemini-cli': true,
    antigravity: true,
    'chatgpt-web': true,
    'claude-web': true,
    'gemini-web': true,
    'deepseek-web': true,
  },
  webhooks: [],
  // global hotkey (Windows) to roast the most recent agent right now; four keys so it never steals an IDE shortcut
  hotkey: { enabled: true, combo: 'Ctrl+Alt+Shift+F' },
  port: 2333,
  uiLanguage: 'auto',
  spanishVariant: 'auto',
  spanishSlang: 'auto',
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
  desktopWindowBounds: null,
  shareTheme: 'dark',
  tts: {
    enabled: false,
    engine: 'system',
    voice: 'auto',
    rate: 1.0,
    volume: 85,
    minSeverity: 2,
    sfwBleep: false,
    quietHours: { enabled: false, start: '23:00', end: '08:00' },
    endpoint: '',
    model: 'tts-1',
  },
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
  const stored = readJSONRecoverable(p.config, {}) || {};
  return migrateConfig(stored);
}

export function saveConfig(patch) {
  const p = fpPaths();
  ensureDir(p.home);
  const raw = readJSONRecoverable(p.config, {});
  const stored = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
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

function sanitizeWindowBounds(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const x = Number(b.x);
  const y = Number(b.y);
  const width = Number(b.width);
  const height = Number(b.height);
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)) return null;
  return {
    x: Math.round(x),
    y: Math.round(y),
    width: clampInt(width, 420, 2400, 780),
    height: clampInt(height, 600, 1800, 880),
  };
}

function sanitizeTimeHHMM(val, fallback) {
  if (typeof val !== 'string') return fallback;
  const m = /^(\d{1,2}):(\d{2})$/.exec(val.trim());
  if (!m) return fallback;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return fallback;
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

function sanitizeTts(raw, dflt) {
  const t = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const qh = t.quietHours && typeof t.quietHours === 'object' && !Array.isArray(t.quietHours) ? t.quietHours : {};
  const endpoint = typeof t.endpoint === 'string' && /^https?:\/\/.+/.test(t.endpoint.trim())
    ? t.endpoint.trim().replace(/\/+$/, '')
    : '';
  return {
    enabled: t.enabled === true,
    engine: ['system', 'browser', 'custom'].includes(t.engine) ? t.engine : dflt.engine,
    voice: typeof t.voice === 'string' && t.voice.trim() ? t.voice.trim().slice(0, 120) : dflt.voice,
    rate: Math.round(clampNum(t.rate, 0.5, 2.0, dflt.rate) * 100) / 100,
    volume: clampInt(t.volume, 0, 100, dflt.volume),
    minSeverity: clampInt(t.minSeverity, 1, 5, dflt.minSeverity),
    sfwBleep: t.sfwBleep === true,
    quietHours: {
      enabled: qh.enabled === true,
      start: sanitizeTimeHHMM(qh.start, dflt.quietHours.start),
      end: sanitizeTimeHHMM(qh.end, dflt.quietHours.end),
    },
    endpoint,
    model: typeof t.model === 'string' && t.model.trim() ? t.model.trim().slice(0, 120) : dflt.model,
  };
}

export function sanitizeConfig(c) {
  const d = DEFAULT_CONFIG;
  const out = { ...c };
  out.configVersion = clampInt(c.configVersion, 1, 999, d.configVersion);
  out.enabled = c.enabled !== false;
  out.fireLevel = clampInt(c.fireLevel, 1, 5, d.fireLevel);
  out.angerMode = c.angerMode === 'progressive' ? 'progressive' : 'fixed';
  out.persona = allPersonas()[c.persona] ? c.persona : d.persona;
  out.language = LANGUAGES[c.language] ? c.language : d.language;
  out.minSeverity = clampInt(c.minSeverity, 1, 5, d.minSeverity);
  out.maxChase = clampInt(c.maxChase, 0, 5, d.maxChase);
  out.sessionCooldownSec = clampInt(c.sessionCooldownSec, 0, 3600, d.sessionCooldownSec);
  out.maxRoastsPerSessionHour = clampInt(c.maxRoastsPerSessionHour, 1, 200, d.maxRoastsPerSessionHour);
  out.dailyCallLimit = clampInt(c.dailyCallLimit, 1, 10000, d.dailyCallLimit);
  out.dailyBudgetUSD = clampNum(c.dailyBudgetUSD, 0.01, 100, d.dailyBudgetUSD);
  out.requestTimeoutMs = clampInt(c.requestTimeoutMs, 5000, 120000, d.requestTimeoutMs);
  out.judgeMode = ['every_turn', 'smart', 'suspicious'].includes(c.judgeMode) ? c.judgeMode : 'every_turn';
  out.port = clampInt(c.port, 1024, 65535, d.port);
  out.model = typeof c.model === 'string' && c.model.trim() ? c.model.trim() : d.model;
  out.baseUrl = typeof c.baseUrl === 'string' && /^https?:\/\//.test(c.baseUrl) ? c.baseUrl.replace(/\/+$/, '') : d.baseUrl;
  out.adapters = { ...d.adapters, ...(c.adapters || {}) };
  for (const k of Object.keys(out.adapters)) out.adapters[k] = out.adapters[k] !== false;
  out.hotkey = { ...d.hotkey, ...(c.hotkey || {}) };
  const rawUi = c.uiLanguage === 'es' ? 'es-ES' : c.uiLanguage;
  out.uiLanguage = ['auto', 'zh', 'en', 'es-ES', 'es-419'].includes(rawUi) ? rawUi : 'auto';
  out.spanishVariant = ['auto', 'es-ES', 'es-419'].includes(c.spanishVariant) ? c.spanishVariant : 'auto';
  out.spanishSlang = ['auto', 'neutral', 'MX', 'AR', 'CO', 'CL'].includes(c.spanishSlang) ? c.spanishSlang : 'auto';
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
  out.desktopWindowBounds = sanitizeWindowBounds(c.desktopWindowBounds);
  out.shareTheme = SHARE_THEMES[c.shareTheme] ? c.shareTheme : d.shareTheme;
  out.webhooks = sanitizeWebhooks(c.webhooks);
  out.tts = sanitizeTts(c.tts, d.tts);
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

export function getTtsApiKey() {
  const p = fpPaths();
  const secrets = readJSON(p.secrets, {}) || {};
  if (secrets.ttsApiKey) return { key: String(secrets.ttsApiKey), source: 'fuckpilot' };
  return { key: '', source: 'none' };
}

export function saveTtsApiKey(key) {
  const p = fpPaths();
  ensureDir(p.home);
  const secrets = readJSON(p.secrets, {}) || {};
  const trimmed = key ? String(key).trim() : '';
  if (trimmed) secrets.ttsApiKey = trimmed;
  else delete secrets.ttsApiKey;
  writeJSONAtomic(p.secrets, secrets, 0o600);
  try { fs.chmodSync(p.secrets, 0o600); } catch {}
}

export function maskKey(key) {
  if (!key) return '';
  return key.length <= 10 ? '••••' : `${key.slice(0, 5)}••••${key.slice(-4)}`;
}
