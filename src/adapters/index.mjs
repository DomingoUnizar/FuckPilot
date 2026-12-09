import * as claudeCode from './claude-code.mjs';
import * as codex from './codex.mjs';
import * as antigravity from './antigravity.mjs';

export const HOOK_ADAPTERS = { 'claude-code': claudeCode, codex, antigravity };

// Browser adapters live in the extension; the daemon only needs their names.
export const WEB_ADAPTERS = {
  'chatgpt-web': { id: 'chatgpt-web', name: 'ChatGPT / ChatGPT Work', kind: 'browser', hosts: ['chatgpt.com', 'chat.openai.com'] },
  'claude-web': { id: 'claude-web', name: 'Claude', kind: 'browser', hosts: ['claude.ai'] },
};

export function getHookAdapter(id) {
  const a = HOOK_ADAPTERS[id];
  if (!a) throw new Error(`unknown adapter: ${id}`);
  return a;
}

export function adapterStatus() {
  const out = [];
  for (const a of Object.values(HOOK_ADAPTERS)) {
    let det = { present: false };
    let installed = false;
    try { det = a.detect(); } catch {}
    try { installed = a.isInstalled(); } catch {}
    out.push({ id: a.id, name: a.name, kind: a.kind, present: !!det.present, installed, configPath: det.configPath || '' });
  }
  for (const a of Object.values(WEB_ADAPTERS)) out.push({ id: a.id, name: a.name, kind: a.kind, present: true, installed: null, hosts: a.hosts });
  return out;
}
