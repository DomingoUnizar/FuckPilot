import fs from 'node:fs';
import { fpPaths } from './paths.mjs';
import { readJSON, readJSONRecoverable, writeJSONAtomic, deepMerge, ensureDir } from './util.mjs';
import { PERSONAS, FIRE_LEVELS, LANGUAGES, DEFAULT_PERSONA, allPersonas } from './catalog.mjs';
import { SHARE_THEMES } from './share.mjs';
import { sanitizeWebhooks } from './webhook.mjs';
import { DEFAULT_PROVIDER, PROVIDER_CATALOG, PROVIDER_IDS, defaultProviderProfiles, isProviderId } from './providers.mjs';
import { sanitizePricing } from './pricing.mjs';
import { configuredProviderChain, normalizeProviderBaseUrl } from './model-client.mjs';
import { pausesBetween, cancelForPauses } from './queue-cancel.mjs';

export const DEFAULT_CONFIG = {
  configVersion: 2,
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
  // forced rework demands per human turn; past it, findings only reach the user as notes
  maxReworkPerTurn: 4,
  // Minimum seconds between two fresh (non-chase) roasts in one session.
  sessionCooldownSec: 8,
  maxRoastsPerSessionHour: 12,
  // Spend guards for the DeepSeek API.
  dailyCallLimit: 300,
  dailyBudgetUSD: 0.5,
  dailyTokenLimit: 2000000,
  model: 'deepseek-flash',
  baseUrl: 'https://api.deepseek.com',
  provider: DEFAULT_PROVIDER,
  providers: defaultProviderProfiles(),
  fallbackProviders: [],
  requestTimeoutMs: 40000,
  // judge failed on a turn: 'continue' lets the agent go on (the turn is marked unreviewed, never passed);
  // 'strict' also holds the hand-back once and fails `fuckpilot acceptance`
  unreviewedPolicy: 'continue',
  // 'every_turn' asks the judge after every finished agent turn; 'smart' skips clean verified turns; 'suspicious' only when local signals fire.
  judgeMode: 'every_turn',
  adapters: {
    'claude-code': true,
    codex: true,
    cursor: true,
    'gemini-cli': true,
    antigravity: true,
    orca: true,
    'chatgpt-web': true,
    'claude-web': true,
    'gemini-web': true,
    'deepseek-web': true,
  },
  // Background/startup wiring of detected agents. false keeps existing wires but never adds new ones.
  autoWire: true,
  // Agents the user explicitly disconnected; automatic wiring must never reconnect them.
  unwiredAdapters: [],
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
  metaAuditor: { provider: '', model: '' },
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
  const hasProfiles = raw.providers && typeof raw.providers === 'object' && !Array.isArray(raw.providers);
  const next = {
    ...raw,
    configVersion: Number.isFinite(ver) && ver >= 1
      ? Math.max(DEFAULT_CONFIG.configVersion, Math.round(ver))
      : DEFAULT_CONFIG.configVersion,
  };
  // v0/v1 had one DeepSeek-compatible baseUrl/model pair. Preserve even custom proxy URLs
  // under DeepSeek instead of guessing a different provider from a hostname.
  if (!hasProfiles) {
    next.provider = DEFAULT_PROVIDER;
    next.providers = defaultProviderProfiles();
    next.providers.deepseek = {
      baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : DEFAULT_CONFIG.baseUrl,
      model: typeof raw.model === 'string' ? raw.model : DEFAULT_CONFIG.model,
    };
  }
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
  // Migrate before merging a partial v2 patch. The first provider switch on
  // an old installation must not replace its custom DeepSeek profile.
  const previous = migrateConfig(stored);
  const nextStored = deepMerge({ ...stored, provider: previous.provider, providers: previous.providers }, patch || {});
  const profiles = nextStored.providers;
  if (profiles && typeof profiles === 'object' && !Array.isArray(profiles)) {
    const provider = isProviderId(patch?.provider) ? patch.provider : (isProviderId(nextStored.provider) ? nextStored.provider : DEFAULT_PROVIDER);
    const legacyMirror = {};
    if (Object.hasOwn(patch || {}, 'baseUrl')) legacyMirror.baseUrl = patch.baseUrl;
    if (Object.hasOwn(patch || {}, 'model')) legacyMirror.model = patch.model;
    if (Object.keys(legacyMirror).length) {
      nextStored.providers = {
        ...profiles,
        [provider]: { ...(profiles[provider] || {}), ...legacyMirror },
      };
    }
  }
  const full = migrateConfig(nextStored);
  // persist only what the user actually set, so improved defaults reach existing installs
  const persisted = { configVersion: full.configVersion };
  // v2 persists the complete profiles so later patches never mistake a partial
  // providers object for a legacy single-provider configuration.
  persisted.provider = full.provider;
  persisted.providers = full.providers;
  for (const k of Object.keys(nextStored)) if (k in full) persisted[k] = full[k];
  for (const k of ['installedAt', 'installedScript', 'installedRuntime', 'installMode', 'desktopExecutable']) {
    if (nextStored[k] !== undefined) persisted[k] = nextStored[k];
  }
  writeJSONAtomic(p.config, persisted);
  // every pause (CLI, dashboard, tray, in-chat) passes here: drop roasts still waiting in its scope
  cancelForPauses(pausesBetween(previous, full));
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

function sanitizeProviderProfiles(raw) {
  const input = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const out = {};
  for (const id of PROVIDER_IDS) {
    const profile = input[id] && typeof input[id] === 'object' && !Array.isArray(input[id]) ? input[id] : {};
    const dflt = PROVIDER_CATALOG[id];
    let baseUrl = '';
    try { baseUrl = normalizeProviderBaseUrl(profile.baseUrl ?? dflt.baseUrl, id); } catch {
      // Do not expose malformed URLs or switch a broken private proxy to a public service.
    }
    out[id] = {
      baseUrl,
      model: typeof profile.model === 'string' ? profile.model.trim().slice(0, 200) : dflt.defaultModel,
      pricing: sanitizePricing(profile.pricing),
    };
  }
  return out;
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
  out.maxReworkPerTurn = clampInt(c.maxReworkPerTurn, 1, 20, d.maxReworkPerTurn);
  out.sessionCooldownSec = clampInt(c.sessionCooldownSec, 0, 3600, d.sessionCooldownSec);
  out.maxRoastsPerSessionHour = clampInt(c.maxRoastsPerSessionHour, 1, 200, d.maxRoastsPerSessionHour);
  out.dailyCallLimit = clampInt(c.dailyCallLimit, 1, 10000, d.dailyCallLimit);
  out.dailyBudgetUSD = clampNum(c.dailyBudgetUSD, 0.01, 100, d.dailyBudgetUSD);
  out.dailyTokenLimit = Math.round(clampNum(c.dailyTokenLimit, 0, 1000000000, d.dailyTokenLimit));
  out.requestTimeoutMs = clampInt(c.requestTimeoutMs, 5000, 120000, d.requestTimeoutMs);
  out.unreviewedPolicy = c.unreviewedPolicy === 'strict' ? 'strict' : 'continue';
  out.judgeMode = ['every_turn', 'smart', 'suspicious'].includes(c.judgeMode) ? c.judgeMode : 'every_turn';
  out.port = clampInt(c.port, 1024, 65535, d.port);
  out.provider = isProviderId(c.provider) ? c.provider : DEFAULT_PROVIDER;
  out.fallbackProviders = Array.isArray(c.fallbackProviders)
    ? [...new Set(c.fallbackProviders.filter((id) => isProviderId(id) && id !== out.provider))].slice(0, 3)
    : [];
  out.providers = sanitizeProviderProfiles(c.providers);
  // Keep the legacy fields as a read/write mirror of the active provider for existing hooks.
  out.model = out.providers[out.provider].model;
  out.baseUrl = out.providers[out.provider].baseUrl;
  out.adapters = { ...d.adapters, ...(c.adapters || {}) };
  for (const k of Object.keys(out.adapters)) out.adapters[k] = out.adapters[k] !== false;
  out.autoWire = c.autoWire !== false;
  out.unwiredAdapters = Array.isArray(c.unwiredAdapters)
    ? [...new Set(c.unwiredAdapters.filter((id) => typeof id === 'string').map((id) => id.trim()).filter(Boolean))].slice(0, 64)
    : [];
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
  out.metaAuditor = {
    provider: isProviderId(c.metaAuditor?.provider) ? c.metaAuditor.provider : '',
    model: typeof c.metaAuditor?.model === 'string' ? c.metaAuditor.model.trim().slice(0, 200) : '',
  };
  out.webhooks = sanitizeWebhooks(c.webhooks);
  out.tts = sanitizeTts(c.tts, d.tts);
  if (!FIRE_LEVELS[out.fireLevel]) out.fireLevel = d.fireLevel;
  return out;
}

// --- API key -------------------------------------------------------------

export function getProviderApiKey(provider = DEFAULT_PROVIDER) {
  const id = isProviderId(provider) ? provider : DEFAULT_PROVIDER;
  const p = fpPaths();
  const secrets = readJSON(p.secrets, {}) || {};
  const stored = secrets.providerApiKeys?.[id] || (id === 'deepseek' ? secrets.deepseekApiKey : '');
  if (stored) return { key: String(stored), source: 'fuckpilot', provider: id };
  for (const name of (PROVIDER_CATALOG[id].runtimeEnvVars || PROVIDER_CATALOG[id].envVars)) {
    const value = String(process.env[name] || '').trim();
    if (value) return { key: value, source: name, provider: id };
  }
  return { key: '', source: 'none', provider: id };
}

// Existing engine/hook callers follow the selected provider; legacy installs select DeepSeek.
export function getApiKey(provider = loadConfig().provider) {
  return getProviderApiKey(provider);
}

export function availableProviders(config = loadConfig()) {
  return configuredProviderChain(config, (id) => getProviderApiKey(id).key);
}

// Environment keys are discoverable only as masked hints and are never copied silently.
export function detectKeys(provider = DEFAULT_PROVIDER) {
  const id = isProviderId(provider) ? provider : DEFAULT_PROVIDER;
  const out = [];
  for (const name of PROVIDER_CATALOG[id].envVars) {
    const value = String(process.env[name] || '').trim();
    if (value) out.push({ source: name, masked: maskKey(value) });
  }
  return out;
}

export function detectedKey(source, provider = DEFAULT_PROVIDER) {
  const name = String(source || '');
  if (!isProviderId(provider) || !PROVIDER_CATALOG[provider].envVars.includes(name)) return '';
  return String(process.env[name] || '').trim();
}

export function saveProviderApiKey(provider, key) {
  const id = isProviderId(provider) ? provider : DEFAULT_PROVIDER;
  const p = fpPaths();
  ensureDir(p.home);
  const secrets = readJSON(p.secrets, {}) || {};
  const providerApiKeys = secrets.providerApiKeys && typeof secrets.providerApiKeys === 'object' && !Array.isArray(secrets.providerApiKeys)
    ? { ...secrets.providerApiKeys }
    : {};
  const trimmed = key ? String(key).trim() : '';
  if (trimmed) providerApiKeys[id] = trimmed;
  else delete providerApiKeys[id];
  if (Object.keys(providerApiKeys).length) secrets.providerApiKeys = providerApiKeys;
  else delete secrets.providerApiKeys;
  // Preserve the original secret field for old installed hooks and lossless rollback.
  if (id === 'deepseek') {
    if (trimmed) secrets.deepseekApiKey = trimmed;
    else delete secrets.deepseekApiKey;
  }
  writeJSONAtomic(p.secrets, secrets, 0o600);
  try { fs.chmodSync(p.secrets, 0o600); } catch {}
}

export function saveApiKey(key, provider = loadConfig().provider) {
  saveProviderApiKey(provider, key);
}

export function providerStatuses(config = loadConfig()) {
  return PROVIDER_IDS.map((id) => {
    const key = getProviderApiKey(id);
    return {
      ...PROVIDER_CATALOG[id],
      ...config.providers[id],
      active: config.provider === id,
      key: {
        present: Boolean(key.key),
        source: key.source,
        masked: maskKey(key.key),
        detected: key.key ? [] : detectKeys(id),
      },
    };
  });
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
