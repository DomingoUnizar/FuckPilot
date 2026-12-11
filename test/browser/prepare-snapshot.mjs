// Prepare an isolated, read-only dashboard. The Windows QA runner owns the server and browser.
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from '../unit/helpers.mjs';
import { PROVIDER_CATALOG } from '../../src/providers.mjs';

const env = isolate('dashboard-snapshot');
try {
  for (const { envVars } of Object.values(PROVIDER_CATALOG)) {
    for (const name of envVars) delete process.env[name];
  }
  process.env.APPDATA = path.join(env.root, 'appdata');
  process.env.XDG_CONFIG_HOME = path.join(env.root, 'xdg');
  const { saveConfig } = await import('../../src/config.mjs');
  const { exportSnapshot } = await import('../../src/daemon/snapshot.mjs');
  saveConfig({
    provider: 'lmstudio', uiLanguage: 'zh',
    providers: { lmstudio: { model: 'sample-local' }, ollama: { model: 'sample-backup' } },
    fallbackProviders: ['ollama'],
  });
  const results = path.resolve('test-results');
  fs.mkdirSync(results, { recursive: true });
  const dir = fs.mkdtempSync(path.join(results, 'dashboard-'));
  exportSnapshot(dir, { redact: true });
  console.log(dir);
} finally {
  env.cleanup();
}
