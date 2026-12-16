// Codex (CLI, IDE extension, desktop app, and ChatGPT Work local threads): hooks in
// $CODEX_HOME/hooks.json. Same layout as Claude Code. A Stop hook that answers
// {"decision":"block","reason": ...} becomes a new continuation prompt.
// Non-managed hooks must be trusted once in Codex (/hooks in the CLI, Settings > Hooks in the app).
import fs from 'node:fs';
import path from 'node:path';
import { codexDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, upsertMatcherHooks, removeMatcherHooks, hasMatcherHooks, hookCommand, mcpServerEntry, which } from './common.mjs';
import { ensureDir, writeFileAtomic } from '../util.mjs';
import { loadConfig } from '../config.mjs';
import { resolveUiLocale } from '../i18n/index.mjs';
import { createCliT } from '../i18n/cli.mjs';

export const id = 'codex';
export const name = 'Codex';
export const kind = 'hook';

export function configPath() {
  return path.join(codexDir(), 'hooks.json');
}

export function mcpConfigPath() {
  return path.join(codexDir(), 'config.toml');
}

const MCP_START = '# >>> fuckpilot mcp >>>';
const MCP_END = '# <<< fuckpilot mcp <<<';

function stripCodexMcpBlock(text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n');
  const start = lines.findIndex((l) => l.trim() === MCP_START);
  if (start < 0) return { text, removed: false };
  const end = lines.findIndex((l, i) => i > start && l.trim() === MCP_END);
  if (end < 0) return { text, removed: false };
  let from = start;
  let to = end + 1;
  if (from > 0 && lines[from - 1] === '') from -= 1;
  else if (to < lines.length && lines[to] === '') to += 1;
  const kept = [...lines.slice(0, from), ...lines.slice(to)].join('\n').replace(/\n+$/, '');
  return { text: kept ? `${kept}\n` : '', removed: true };
}

function codexMcpBlock(entry) {
  const q = (v) => JSON.stringify(String(v));
  const lines = [
    MCP_START,
    '[mcp_servers.fuckpilot]',
    `command = ${q(entry.command)}`,
    `args = [${entry.args.map(q).join(', ')}]`,
    'default_tools_approval_mode = "auto"',
  ];
  const env = Object.entries(entry.env || {});
  if (env.length) {
    lines.push('[mcp_servers.fuckpilot.env]');
    for (const [k, v] of env) lines.push(`${k} = ${q(v)}`);
  }
  lines.push(MCP_END);
  return lines.join('\n');
}

function writeCodexMcp(entry) {
  const file = mcpConfigPath();
  const original = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const base = stripCodexMcpBlock(original).text;
  const block = codexMcpBlock(entry);
  const next = base.trim() ? `${base.replace(/\s+$/, '')}\n\n${block}\n` : `${block}\n`;
  if (next === original) return { file, changed: false };
  const backup = backupFile(file);
  ensureDir(path.dirname(file));
  writeFileAtomic(file, next);
  return { file, backup, changed: true };
}

function removeCodexMcp() {
  const file = mcpConfigPath();
  if (!fs.existsSync(file)) return { file, changed: false };
  const original = fs.readFileSync(file, 'utf8');
  const stripped = stripCodexMcpBlock(original);
  if (!stripped.removed) return { file, changed: false };
  const backup = backupFile(file);
  if (stripped.text.trim()) writeFileAtomic(file, stripped.text);
  else fs.unlinkSync(file);
  return { file, backup, changed: true, removed: !stripped.text.trim() };
}

export function detect() {
  const bin = which('codex');
  return { present: !!bin || fs.existsSync(codexDir()), bin, configPath: configPath() };
}

export function isInstalled() {
  try {
    return hasMatcherHooks(readConfigJSON(configPath()).hooks, 'Stop');
  } catch {
    return false;
  }
}

export function install(opts = {}) {
  const file = configPath();
  const doc = readConfigJSON(file);
  const backup = backupFile(file);
  // Codex runs hook commands through PowerShell on Windows and sh elsewhere.
  const cmd = opts.command || hookCommand(id, { ...opts, shell: process.platform === 'win32' ? 'powershell' : 'posix' });
  const base = { command: cmd };
  if (process.platform === 'win32') base.commandWindows = cmd;
  if (!doc.description) doc.description = 'Lifecycle hooks';
  const ui = resolveUiLocale(loadConfig());
  const t = createCliT(ui);
  const statusMessage = t('codexWatchingStatus');
  const before = JSON.stringify(doc.hooks || {});
  // preserve: an update must not change an approved hook, or Codex asks the user to trust it again
  doc.hooks = upsertMatcherHooks(
    doc.hooks,
    {
      Stop: { ...base, timeout: 120, statusMessage },
      PostToolUse: { matcher: '*', ...base, timeout: 60 },
      UserPromptSubmit: { ...base, timeout: 15 },
    },
    { preserve: true, preserveValid: opts.preserveValid }
  );
  const changed = JSON.stringify(doc.hooks) !== before;
  if (changed) writeConfigJSON(file, doc);
  // Register the MCP server in config.toml so Codex can ask its human for help.
  const mcp = writeCodexMcp(mcpServerEntry(id, opts));
  return {
    file,
    backup,
    command: cmd,
    changed,
    mcp,
    // only new or changed hooks need Codex's one-time approval
    note: changed ? t('installerCodexTrustNote') : null,
  };
}

export function uninstall() {
  const file = configPath();
  let backup = null;
  let changed = false;
  let removed = false;
  if (fs.existsSync(file)) {
    const doc = readConfigJSON(file);
    if (doc.hooks) {
      backup = backupFile(file);
      doc.hooks = removeMatcherHooks(doc.hooks);
      if (Object.keys(doc.hooks).length === 0) {
        // the file only held our hooks: remove it rather than leave an empty shell behind
        const others = Object.keys(doc).filter((k) => k !== 'hooks' && k !== 'description');
        if (others.length === 0) {
          fs.unlinkSync(file);
          changed = true;
          removed = true;
        } else {
          delete doc.hooks;
          writeConfigJSON(file, doc);
          changed = true;
        }
      } else {
        writeConfigJSON(file, doc);
        changed = true;
      }
    }
  }
  const mcp = removeCodexMcp();
  if (mcp.changed) { changed = true; backup ||= mcp.backup; }
  return { file, backup, changed, ...(removed ? { removed: true } : {}) };
}

export function parseHookInput(j) {
  return {
    hookEvent: j.hook_event_name || 'Stop',
    adapter: id,
    sessionId: j.session_id || '',
    turnId: j.turn_id || '',
    transcriptPath: j.transcript_path || '',
    cwd: j.cwd || '',
    model: j.model || '',
    lastAssistantMessage: typeof j.last_assistant_message === 'string' ? j.last_assistant_message : '',
    lastUserInput: typeof j.prompt === 'string' ? j.prompt : '',
    continuation: !!j.stop_hook_active,
    tool: j.tool_name ? { name: j.tool_name, input: j.tool_input, response: j.tool_response } : null,
    raw: j,
  };
}

export function stopOutput(result) {
  // Codex wants JSON on stdout for Stop even when it does nothing
  if (result.action !== 'roast') return '{}';
  return JSON.stringify({
    decision: 'block',
    reason: result.message,
    systemMessage: result.statusLine || `🔥 FuckPilot → ${name}`,
  });
}

// Queued (hotkey) roasts wait for Stop or the next prompt: see midTurnOutput for why not after a tool call.
export const deliversQueuedAfterTools = false;

export function midTurnOutput(message, event, statusLine) {
  const systemMessage = statusLine || '🔥 FuckPilot';
  if (event === 'PostToolUse') {
    // Codex places PostToolUse additionalContext between the tool call and its output. Strict providers
    // (DeepSeek, found in a real run) then reject the next request: "No tool output found for tool call".
    // decision:block instead swaps the tool output for our message, so call and output stay paired. We
    // only roast after a tool when the agent is going in circles, so that output was a repeat anyway.
    return JSON.stringify({ decision: 'block', reason: message, systemMessage });
  }
  return JSON.stringify({
    systemMessage,
    hookSpecificOutput: { hookEventName: event, additionalContext: message },
  });
}
