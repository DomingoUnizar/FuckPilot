#!/usr/bin/env node
// Test aid: run THIS checkout's real `fuckpilot hook <adapter>` against an isolated FUCKPILOT_HOME.
//
//   FUCKPILOT_HOME=<throwaway> FUCKPILOT_KEY_HOME=~/.fuckpilot node fp-hook-isolated.mjs claude-code
//
// The judge's API key is read from the user's own FuckPilot home (or an existing DEEPSEEK_API_KEY) and kept in
// this process's environment only. Nothing is copied to disk and the agent under test never sees it, because the
// agent's own environment does not carry it.
import fs from 'node:fs';
import path from 'node:path';

const adapter = process.argv[2] || 'claude-code';
// hosts that also run the user's own hook (Codex loads ~/.codex/hooks.json too): that one gets an empty, keyless
// FUCKPILOT_HOME and stays silent; this checkout's hook takes its own home from FP_ISOLATED_HOME
if (process.env.FP_ISOLATED_HOME) process.env.FUCKPILOT_HOME = process.env.FP_ISOLATED_HOME;
if (!process.env.DEEPSEEK_API_KEY && process.env.FUCKPILOT_KEY_HOME) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(process.env.FUCKPILOT_KEY_HOME, 'secrets.json'), 'utf8'));
    const key = s.providerApiKeys?.deepseek || s.deepseekApiKey;
    if (key) process.env.DEEPSEEK_API_KEY = String(key);
  } catch {}
}
process.argv = [process.argv[0], path.resolve(import.meta.dirname, '..', '..', 'bin', 'fuckpilot.mjs'), 'hook', adapter];
await import('../../bin/fuckpilot.mjs');
