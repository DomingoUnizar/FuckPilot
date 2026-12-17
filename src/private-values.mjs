import fs from 'node:fs';
import { fpPaths } from './paths.mjs';
import { PROVIDER_CATALOG } from './providers.mjs';
import { loadConfig } from './config.mjs';

/**
 * Everything that must never appear in a bundle, as exact strings: every string stored anywhere in
 * secrets.json (whatever its layout or age), keys that come from environment variables, webhook URLs
 * (they embed tokens) and the daemon token. Pattern-based redaction cannot know a custom key's shape;
 * this list can.
 */
export function secretLiterals() {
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
  try { for (const w of loadConfig().webhooks || []) add(w?.url); } catch {}
  try { add(fs.readFileSync(`${fpPaths().home}/daemon-token`, 'utf8')); } catch {}
  return [...out].sort((a, b) => b.length - a.length);
}
