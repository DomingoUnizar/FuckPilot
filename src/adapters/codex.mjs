// Codex (CLI, IDE extension, desktop app, and ChatGPT Work local threads): hooks in
// $CODEX_HOME/hooks.json. Same layout as Claude Code. A Stop hook that answers
// {"decision":"block","reason": ...} becomes a new continuation prompt.
// Codex only runs hooks its user has allowed: src/codex-approval.mjs takes care of that for ours.
import fs from 'node:fs';
import path from 'node:path';
import { codexDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, upsertMatcherHooks, removeMatcherHooks, hasMatcherHooks, hookCommand, mcpServerEntry, which } from './common.mjs';
import { withServer, withoutServer, hookSpots, moveApprovals } from './codex-config.mjs';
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

function editConfig(change) {
  const file = mcpConfigPath();
  const original = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const next = change(original);
  if (next === original) return { file, changed: false };
  const backup = backupFile(file);
  if (next) {
    ensureDir(path.dirname(file));
    writeFileAtomic(file, next);
  } else fs.unlinkSync(file);
  return { file, backup, changed: true, removed: !next };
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
  // Codex runs hook commands through PowerShell on Windows and sh elsewhere.
  const cmd = opts.command || hookCommand(id, { ...opts, shell: process.platform === 'win32' ? 'powershell' : 'posix' });
  const base = { command: cmd };
  if (process.platform === 'win32') base.commandWindows = cmd;
  if (!doc.description) doc.description = 'Lifecycle hooks';
  const ui = resolveUiLocale(loadConfig());
  const t = createCliT(ui);
  const statusMessage = t('codexWatchingStatus');
  const before = hookSpots(doc.hooks);
  const old = JSON.stringify(doc.hooks || {});
  // preserve: an update must not change an approved hook, or Codex wants it approved again
  doc.hooks = upsertMatcherHooks(
    doc.hooks,
    {
      Stop: { ...base, timeout: 120, statusMessage },
      PostToolUse: { matcher: '*', ...base, timeout: 60 },
      UserPromptSubmit: { ...base, timeout: 15 },
    },
    { preserve: true, preserveValid: opts.preserveValid }
  );
  const changed = JSON.stringify(doc.hooks) !== old;
  const backup = changed ? backupFile(file) : null;
  if (changed) writeConfigJSON(file, doc);
  // A hook of ours under a new command is still the same hook: when its user switched it off in Codex, it stays off.
  const after = hookSpots(doc.hooks);
  const event = (spot) => spot.split(':')[0];
  for (const spot of [...after].filter(([hook]) => !before.has(hook)).map(([, s]) => s)) {
    const old = [...before].find(([hook, was]) => !after.has(hook) && event(was) === event(spot));
    if (old) after.set(old[0], spot);
  }
  // Register the MCP server in config.toml so Codex can ask its human for help.
  const entry = mcpServerEntry(id, opts);
  const mcp = editConfig((text) => withServer(moveApprovals(text, file, before, after), entry));
  return { file, backup, command: cmd, changed, mcp };
}

export function uninstall() {
  const file = configPath();
  let backup = null;
  let changed = false;
  let removed = false;
  let before = new Map();
  let after = new Map();
  if (fs.existsSync(file)) {
    const doc = readConfigJSON(file);
    if (doc.hooks) {
      backup = backupFile(file);
      before = hookSpots(doc.hooks);
      doc.hooks = removeMatcherHooks(doc.hooks);
      after = hookSpots(doc.hooks);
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
  // our approval in Codex goes with the hooks; the approvals of other tools move up with theirs
  const mcp = editConfig((text) => withoutServer(moveApprovals(text, file, before, after)));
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
