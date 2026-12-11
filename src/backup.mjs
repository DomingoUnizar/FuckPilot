// Portable cross-OS configuration & persona bundle (fuckpilot.bundle.v1).
// Strictly excludes secrets.json API keys, daemon tokens, and machine-local install paths/webhooks.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths, PACKAGE_ROOT } from './paths.mjs';
import { loadConfig, saveConfig, migrateConfig, getProviderApiKey } from './config.mjs';
import { PROVIDER_IDS } from './providers.mjs';
import { normalizeProviderBaseUrl } from './model-client.mjs';
import { loadVoiceProfile, saveVoiceProfile } from './voice.mjs';
import { readState, updateState } from './store.mjs';
import { listInstalledPersonas, installPersonaPack } from './workshop.mjs';
import { ensureDir, readJSON, writeJSONAtomic } from './util.mjs';

export const BUNDLE_SCHEMA = 'fuckpilot.bundle.v1';

const STRIPPED_CONFIG_KEYS = new Set([
  'installedAt',
  'installedScript',
  'installedRuntime',
  'installMode',
  'desktopExecutable',
  'desktopPetPosition',
  'webhooks',
  'deepseekApiKey',
  'providerApiKeys',
  'ttsApiKey',
  'apiKey',
  'secrets',
  'token',
]);

function packageVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8')).version || '1.0.0';
  } catch {
    return '1.0.0';
  }
}

function sanitizeBundleConfig(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean = {};
  for (const [k, v] of Object.entries(raw)) {
    if (STRIPPED_CONFIG_KEYS.has(k)) continue;
    clean[k] = v;
  }
  return clean;
}

function importConfig(raw, merge) {
  const incoming = sanitizeBundleConfig(raw);
  if (!incoming.providers && (incoming.baseUrl !== undefined || incoming.model !== undefined)) {
    incoming.provider = 'deepseek';
    incoming.providers = { deepseek: {
      ...(incoming.baseUrl !== undefined ? { baseUrl: incoming.baseUrl } : {}),
      ...(incoming.model !== undefined ? { model: incoming.model } : {}),
    } };
  }
  // The v2 profiles are authoritative. Never apply a legacy mirror to a different
  // active provider or let an imported file redirect a key already on this machine.
  delete incoming.baseUrl;
  delete incoming.model;
  const current = loadConfig();
  if (incoming.providers !== undefined && (!incoming.providers || typeof incoming.providers !== 'object' || Array.isArray(incoming.providers))) {
    throw new Error('Invalid provider profiles in backup');
  }
  for (const id of PROVIDER_IDS) {
    const profile = incoming.providers?.[id];
    if (profile !== undefined && (!profile || typeof profile !== 'object' || Array.isArray(profile))) {
      throw new Error(`Invalid ${id} profile in backup`);
    }
    const url = profile?.baseUrl;
    if (url === undefined) continue;
    if (typeof url !== 'string') throw new Error(`Invalid ${id} endpoint in backup`);
    const baseUrl = url === '' ? '' : normalizeProviderBaseUrl(url, id);
    if (baseUrl !== current.providers[id].baseUrl && getProviderApiKey(id).key) {
      throw new Error(`Configure the new ${id} endpoint in Model settings before importing this backup`);
    }
  }
  if (!merge) {
    const normalized = migrateConfig(incoming);
    // Omitted profiles must not move existing credentials back to default hosts.
    for (const id of PROVIDER_IDS) {
      if (incoming.providers?.[id]?.baseUrl === undefined && getProviderApiKey(id).key) {
        normalized.providers[id].baseUrl = current.providers[id].baseUrl;
      }
    }
    incoming.providers = normalized.providers;
  }
  return incoming;
}

export function exportPortableBundle({ version } = {}) {
  const fullConfig = loadConfig();
  const config = sanitizeBundleConfig(fullConfig);
  const voiceProfile = loadVoiceProfile();
  const state = readState();
  const pinnedMoments = Array.isArray(state.pinnedMoments) ? state.pinnedMoments : [];
  const personas = listInstalledPersonas().map(({ installedAt, workshop, ...pack }) => pack);

  return {
    schema: BUNDLE_SCHEMA,
    exportedAt: Date.now(),
    version: version || packageVersion(),
    config,
    voiceProfile,
    pinnedMoments,
    personas,
  };
}

export function importPortableBundle(bundle, { merge = true } = {}) {
  if (!bundle || typeof bundle !== 'object' || Array.isArray(bundle)) {
    throw new Error('Bundle must be a JSON object');
  }
  if (bundle.schema !== BUNDLE_SCHEMA) {
    throw new Error(`Unsupported bundle schema: ${String(bundle.schema || '(missing)')}`);
  }

  const incomingConfig = importConfig(bundle.config, merge);
  const personasInstalled = [];
  const personasSkipped = [];
  if (Array.isArray(bundle.personas)) {
    for (const pack of bundle.personas) {
      try {
        const res = installPersonaPack(pack);
        if (res?.pack?.id) personasInstalled.push(res.pack.id);
      } catch (err) {
        personasSkipped.push({ id: pack?.id || '', error: err.message });
      }
    }
  }

  let voiceRestored = false;
  if (bundle.voiceProfile && typeof bundle.voiceProfile === 'object' && !Array.isArray(bundle.voiceProfile)) {
    const saved = saveVoiceProfile(bundle.voiceProfile);
    voiceRestored = Boolean(saved);
  }

  let pinnedCount = 0;
  if (Array.isArray(bundle.pinnedMoments)) {
    const incoming = bundle.pinnedMoments.map((id) => String(id || '').trim()).filter(Boolean);
    const updatedState = updateState((state) => {
      const base = merge && Array.isArray(state.pinnedMoments) ? state.pinnedMoments : [];
      state.pinnedMoments = [...base, ...incoming];
      return state.pinnedMoments;
    });
    pinnedCount = updatedState.length;
  } else {
    pinnedCount = readState().pinnedMoments.length;
  }

  let config;
  if (merge) {
    config = saveConfig(incomingConfig);
  } else {
    const p = fpPaths();
    ensureDir(p.home);
    const existing = readJSON(p.config, {}) || {};
    const preserved = {};
    for (const k of ['installedAt', 'installedScript', 'installedRuntime', 'installMode', 'desktopExecutable', 'desktopPetPosition', 'webhooks']) {
      if (existing[k] !== undefined) preserved[k] = existing[k];
    }
    const next = migrateConfig({ ...incomingConfig, ...preserved });
    writeJSONAtomic(p.config, { ...incomingConfig, ...preserved, configVersion: next.configVersion });
    config = loadConfig();
  }

  return {
    ok: true,
    personasInstalled,
    personasSkipped,
    voiceRestored,
    pinnedCount,
    config,
  };
}
