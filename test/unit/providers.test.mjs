import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';

const env = isolate('provider-config');
process.env.APPDATA = path.join(env.root, 'appdata');
process.env.XDG_CONFIG_HOME = path.join(env.root, 'xdg');
const ENV_NAMES = [
  'DEEPSEEK_API_KEY', 'CODEX_DEEPSEEK_OFFICIAL_API_KEY', 'DEEPSEEK_OFFICIAL_API_KEY',
  'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY',
  'OPENROUTER_API_KEY', 'FUCKPILOT_CUSTOM_API_KEY',
];
const savedEnv = Object.fromEntries(ENV_NAMES.map((name) => [name, process.env[name]]));
for (const name of ENV_NAMES) delete process.env[name];
test.after(() => {
  env.cleanup();
  for (const name of ENV_NAMES) {
    if (savedEnv[name] === undefined) delete process.env[name];
    else process.env[name] = savedEnv[name];
  }
});

const configModule = await import('../../src/config.mjs');
const {
  DEFAULT_CONFIG, migrateConfig, loadConfig, saveConfig,
  saveProviderApiKey, getProviderApiKey, saveApiKey, getApiKey, providerStatuses,
} = configModule;
const { PROVIDER_IDS, PROVIDER_CATALOG } = await import('../../src/providers.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const { publicState } = await import('../../src/daemon/snapshot.mjs');
const { BUNDLE_SCHEMA, exportPortableBundle, importPortableBundle } = await import('../../src/backup.mjs');

const DS_KEY = 'sk-testkeytestkeytestkey';
const OPENAI_KEY = ['sk', 'providerconfigopenaifake'].join('-');
const ANTHROPIC_KEY = ['sk-ant', 'providerconfigfake'].join('-');

test('catalog contains every requested provider and keeps DeepSeek Flash as the recommendation', () => {
  assert.deepEqual(PROVIDER_IDS, [
    'deepseek', 'openai', 'anthropic', 'gemini', 'openrouter', 'ollama', 'lmstudio', 'custom',
  ]);
  assert.equal(DEFAULT_CONFIG.configVersion, 2);
  assert.equal(DEFAULT_CONFIG.provider, 'deepseek');
  assert.equal(DEFAULT_CONFIG.model, 'deepseek-flash');
  assert.equal(PROVIDER_CATALOG.deepseek.recommended, true);
  assert.equal(PROVIDER_IDS.filter((id) => PROVIDER_CATALOG[id].recommended).length, 1);
  assert.equal(PROVIDER_CATALOG.ollama.keyRequired, false);
  assert.equal(PROVIDER_CATALOG.lmstudio.keyRequired, false);
  assert.equal(new Set(Object.values(PROVIDER_CATALOG).map((p) => p.transport)).size >= 3, true);
});

test('legacy DeepSeek-compatible settings migrate losslessly without hostname guessing', () => {
  const legacy = {
    configVersion: 1,
    baseUrl: 'https://proxy.example.test/deepseek/',
    model: 'deepseek-private-deployment',
    customLegacyNote: 'keep-me',
  };
  const migrated = migrateConfig(legacy);
  assert.equal(migrated.configVersion, 2);
  assert.equal(migrated.provider, 'deepseek');
  assert.equal(migrated.baseUrl, 'https://proxy.example.test/deepseek');
  assert.equal(migrated.model, 'deepseek-private-deployment');
  assert.deepEqual(migrated.providers.deepseek, {
    baseUrl: 'https://proxy.example.test/deepseek',
    model: 'deepseek-private-deployment',
    pricing: null,
  });
  assert.equal(migrated.providers.openai.baseUrl, PROVIDER_CATALOG.openai.baseUrl);
  assert.equal(migrated.customLegacyNote, 'keep-me');
});

test('provider switching preserves independent profiles and legacy read/write mirrors', () => {
  const initial = saveConfig({ baseUrl: 'https://deepseek-proxy.example.test/v1', model: 'ds-private' });
  assert.equal(initial.providers.deepseek.model, 'ds-private');

  const configured = saveConfig({
    providers: { openai: { baseUrl: 'https://openai-proxy.example.test/v1', model: 'gpt-test' } },
  });
  assert.equal(configured.provider, 'deepseek');
  assert.equal(configured.model, 'ds-private');
  assert.equal(configured.providers.openai.model, 'gpt-test');

  const openai = saveConfig({ provider: 'openai' });
  assert.equal(openai.baseUrl, 'https://openai-proxy.example.test/v1');
  assert.equal(openai.model, 'gpt-test');
  const renamed = saveConfig({ model: 'gpt-next' });
  assert.equal(renamed.providers.openai.model, 'gpt-next');
  assert.equal(renamed.providers.deepseek.model, 'ds-private');

  const back = saveConfig({ provider: 'deepseek' });
  assert.equal(back.baseUrl, 'https://deepseek-proxy.example.test/v1');
  assert.equal(back.model, 'ds-private');
  assert.equal(loadConfig().providers.openai.model, 'gpt-next');
  assert.equal(Object.keys(back.providers).length, 8);
});

test('provider keys are independent, environment fallback is explicit, and clearing is scoped', () => {
  saveProviderApiKey('deepseek', DS_KEY);
  saveProviderApiKey('openai', OPENAI_KEY);
  saveProviderApiKey('anthropic', ANTHROPIC_KEY);
  assert.equal(getProviderApiKey('deepseek').key, DS_KEY);
  assert.equal(getProviderApiKey('openai').key, OPENAI_KEY);
  assert.equal(getProviderApiKey('anthropic').key, ANTHROPIC_KEY);

  saveConfig({ provider: 'openai' });
  assert.equal(getApiKey().key, OPENAI_KEY);
  saveApiKey('', 'openai');
  assert.equal(getApiKey().key, '');
  process.env.OPENAI_API_KEY = OPENAI_KEY;
  assert.equal(getApiKey().key, OPENAI_KEY);
  assert.equal(getApiKey().source, 'OPENAI_API_KEY');
  delete process.env.OPENAI_API_KEY;

  assert.equal(getProviderApiKey('deepseek').key, DS_KEY);
  assert.equal(getProviderApiKey('anthropic').key, ANTHROPIC_KEY);
  const secrets = JSON.parse(fs.readFileSync(fpPaths().secrets, 'utf8'));
  assert.equal(secrets.deepseekApiKey, DS_KEY);
  assert.equal(secrets.providerApiKeys.deepseek, DS_KEY);
  assert.equal(Object.hasOwn(secrets.providerApiKeys, 'openai'), false);
  assert.equal(secrets.providerApiKeys.anthropic, ANTHROPIC_KEY);
});

test('public state and portable bundles expose configuration but never raw provider secrets', () => {
  saveProviderApiKey('deepseek', DS_KEY);
  saveProviderApiKey('openai', OPENAI_KEY);
  saveProviderApiKey('anthropic', ANTHROPIC_KEY);
  saveConfig({ provider: 'deepseek' });

  const snapshot = publicState();
  const serialized = JSON.stringify(snapshot);
  for (const key of [DS_KEY, OPENAI_KEY, ANTHROPIC_KEY]) assert.equal(serialized.includes(key), false);
  assert.equal(snapshot.provider, undefined);
  assert.equal(snapshot.config.provider, 'deepseek');
  assert.equal(snapshot.modelProviders.length, 8);
  assert.equal(snapshot.modelProviders.find((p) => p.id === 'deepseek').active, true);
  assert.equal(snapshot.modelProviders.find((p) => p.id === 'openai').key.present, true);
  assert.equal(providerStatuses().every((p) => !Object.hasOwn(p, 'apiKey')), true);

  const bundle = exportPortableBundle();
  const exported = JSON.stringify(bundle);
  for (const key of [DS_KEY, OPENAI_KEY, ANTHROPIC_KEY]) assert.equal(exported.includes(key), false);
  assert.equal(bundle.config.provider, 'deepseek');
  assert.equal(bundle.config.providers.openai.model, 'gpt-next');
  assert.equal(Object.hasOwn(bundle.config, 'providerApiKeys'), false);
});

test('non-merged legacy bundles retain their DeepSeek-compatible endpoint and model', () => {
  // A new installation has no credentials to bind to the old endpoint.
  saveProviderApiKey('deepseek', '');
  const restored = importPortableBundle({
    schema: BUNDLE_SCHEMA,
    config: {
      configVersion: 1,
      baseUrl: 'https://legacy-backup.example.test/v1/',
      model: 'deepseek-backup-model',
      fireLevel: 4,
    },
    personas: [],
    pinnedMoments: [],
  }, { merge: false });
  assert.equal(restored.config.configVersion, 2);
  assert.equal(restored.config.provider, 'deepseek');
  assert.equal(restored.config.baseUrl, 'https://legacy-backup.example.test/v1');
  assert.equal(restored.config.model, 'deepseek-backup-model');
  assert.equal(restored.config.fireLevel, 4);
  assert.equal(restored.config.providers.deepseek.model, 'deepseek-backup-model');
});
