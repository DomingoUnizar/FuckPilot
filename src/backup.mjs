// Portable cross-OS configuration & persona bundle (fuckpilot.bundle.v1).
// Strictly excludes secrets.json API keys, daemon tokens, and machine-local install paths/webhooks.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths, PACKAGE_ROOT } from './paths.mjs';
import { DEFAULT_CONFIG, loadConfig, saveConfig, migrateConfig } from './config.mjs';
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

  const incomingConfig = sanitizeBundleConfig(bundle.config);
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
    const next = migrateConfig({ ...DEFAULT_CONFIG, ...incomingConfig, ...preserved });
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
