import fs from 'node:fs';
import * as claudeCode from './claude-code.mjs';
import * as codex from './codex.mjs';
import * as cursor from './cursor.mjs';
import * as geminiCli from './gemini-cli.mjs';
import * as antigravity from './antigravity.mjs';
import * as orca from './orca.mjs';
import { claudeDir, codexDir, geminiDir, cursorDir } from '../paths.mjs';
import { assertLastingTarget, defaultScriptPath, isValidNodeCommand } from './common.mjs';
import { loadConfig, saveConfig } from '../config.mjs';

/** Options passed to adapter.install(); shared by dashboard routes, repair and quick setup. */
export function adapterInstallOptions(adapterId, cfg, { preserveCodex = false } = {}) {
  const opts = cfg?.installedScript ? { script: cfg.installedScript } : {};
  if (cfg?.installMode === 'desktop' && cfg.installedRuntime && fs.existsSync(cfg.installedRuntime)) {
    opts.nodeOnPath = null;
    opts.nodePath = cfg.installedRuntime;
    if (preserveCodex && adapterId === 'codex') {
      const script = cfg.installedScript || defaultScriptPath();
      opts.preserveValid = (h) => isValidNodeCommand(h?.command, script);
    }
  }
  return opts;
}

const ADAPTER_CACHE_TTL_MS = 5000;
let statusCache = null;

/** True when the user explicitly disconnected this agent; automatic wiring must leave it off. */
export function isAdapterOptedOut(id, cfg = loadConfig()) {
  if (Array.isArray(cfg?.unwiredAdapters) && cfg.unwiredAdapters.includes(id)) return true;
  if (id === 'orca') {
    try {
      if (orca.discoveryState() === 'off') return true;
    } catch {}
  }
  return false;
}

/** Automatic wiring (startup, background scans, quick setup) respects both the global switch and per-agent choices. */
export function shouldAutoWireAdapter(id, cfg = loadConfig()) {
  if (cfg?.autoWire === false) return false;
  if (cfg?.adapters && cfg.adapters[id] === false) return false;
  return !isAdapterOptedOut(id, cfg);
}

export function recordAdapterUnwired(id) {
  const cfg = loadConfig();
  const list = Array.isArray(cfg.unwiredAdapters) ? [...cfg.unwiredAdapters] : [];
  if (!list.includes(id)) {
    list.push(id);
    saveConfig({ unwiredAdapters: list });
  }
}

export function recordAdapterWired(id) {
  const cfg = loadConfig();
  const list = Array.isArray(cfg.unwiredAdapters) ? cfg.unwiredAdapters : [];
  if (list.includes(id)) saveConfig({ unwiredAdapters: list.filter((x) => x !== id) });
}

export function invalidateAdapterCache() {
  statusCache = null;
}

function wrapHookAdapter(mod) {
  return {
    ...mod,
    // every automatic and manual way to connect an agent goes through here
    install(...args) {
      assertLastingTarget(mod.configPath(), args[0]?.script || defaultScriptPath());
      try {
        return mod.install(...args);
      } finally {
        invalidateAdapterCache();
      }
    },
    uninstall(...args) {
      try {
        return mod.uninstall(...args);
      } finally {
        invalidateAdapterCache();
      }
    },
  };
}

export const HOOK_ADAPTERS = {
  'claude-code': wrapHookAdapter(claudeCode),
  codex: wrapHookAdapter(codex),
  cursor: wrapHookAdapter(cursor),
  'gemini-cli': wrapHookAdapter(geminiCli),
  antigravity: wrapHookAdapter(antigravity),
  orca: wrapHookAdapter(orca),
};

// Browser adapters live in the extension; the daemon only needs their names.
export const WEB_ADAPTERS = {
  'chatgpt-web': { id: 'chatgpt-web', name: 'ChatGPT / ChatGPT Work', kind: 'browser', hosts: ['chatgpt.com', 'chat.openai.com'] },
  'claude-web': { id: 'claude-web', name: 'Claude', kind: 'browser', hosts: ['claude.ai'] },
  'gemini-web': { id: 'gemini-web', name: 'Gemini', kind: 'browser', hosts: ['gemini.google.com'] },
  'deepseek-web': { id: 'deepseek-web', name: 'DeepSeek', kind: 'browser', hosts: ['chat.deepseek.com'] },
};

export function getHookAdapter(id) {
  const a = HOOK_ADAPTERS[id];
  if (!a) throw new Error(`unknown adapter: ${id}`);
  return a;
}

function envCacheKey() {
  return [claudeDir(), codexDir(), geminiDir(), cursorDir()].join('|');
}

export function adapterStatus() {
  const key = envCacheKey();
  const now = Date.now();
  if (statusCache && statusCache.key === key && now < statusCache.expiresAt) {
    return statusCache.value.map((item) => ({ ...item, ...(item.hosts ? { hosts: [...item.hosts] } : {}) }));
  }
  const out = [];
  for (const a of Object.values(HOOK_ADAPTERS)) {
    let det = { present: false };
    let installed = false;
    try { det = a.detect(); } catch {}
    try { installed = a.isInstalled(); } catch {}
    out.push({ id: a.id, name: a.name, kind: a.kind, present: !!det.present, installed, configPath: det.configPath || '' });
  }
  for (const a of Object.values(WEB_ADAPTERS)) out.push({ id: a.id, name: a.name, kind: a.kind, present: true, installed: null, hosts: a.hosts });
  statusCache = { key, expiresAt: now + ADAPTER_CACHE_TTL_MS, value: out };
  return out.map((item) => ({ ...item, ...(item.hosts ? { hosts: [...item.hosts] } : {}) }));
}
