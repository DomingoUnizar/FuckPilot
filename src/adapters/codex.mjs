// Codex (CLI, IDE extension, desktop app, and ChatGPT Work local threads): hooks in
// $CODEX_HOME/hooks.json. Same layout as Claude Code. A Stop hook that answers
// {"decision":"block","reason": ...} becomes a new continuation prompt.
// Non-managed hooks must be trusted once in Codex (/hooks in the CLI, Settings > Hooks in the app).
import fs from 'node:fs';
import path from 'node:path';
import { codexDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, upsertMatcherHooks, removeMatcherHooks, hasMatcherHooks, hookCommand, which } from './common.mjs';
import { systemLanguage } from '../lang.mjs';

export const id = 'codex';
export const name = 'Codex';
export const kind = 'hook';

export function configPath() {
  return path.join(codexDir(), 'hooks.json');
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
  const zh = systemLanguage() === 'zh';
  const before = JSON.stringify(doc.hooks || {});
  // preserve: an update must not change an approved hook, or Codex asks the user to trust it again
  doc.hooks = upsertMatcherHooks(
    doc.hooks,
    {
      Stop: { ...base, timeout: 120, statusMessage: zh ? 'FuckPilot 正在盯着这一轮' : 'FuckPilot is watching this turn' },
      PostToolUse: { matcher: '*', ...base, timeout: 60 },
      UserPromptSubmit: { ...base, timeout: 15 },
    },
    { preserve: true, preserveValid: opts.preserveValid }
  );
  const changed = JSON.stringify(doc.hooks) !== before;
  if (changed) writeConfigJSON(file, doc);
  return {
    file,
    backup,
    command: cmd,
    changed,
    // only new or changed hooks need Codex's one-time approval
    note: changed
      ? zh
        ? 'Codex 要你点一次信任：CLI 里输入 /hooks，桌面版在 设置 › Hooks 里点信任。以后更新不用再点。'
        : 'Codex asks you to approve the hooks once: /hooks in the CLI, or Settings › Hooks in the app. Updates keep them approved.'
      : null,
  };
}

export function uninstall() {
  const file = configPath();
  if (!fs.existsSync(file)) return { file, changed: false };
  const doc = readConfigJSON(file);
  if (!doc.hooks) return { file, changed: false };
  const backup = backupFile(file);
  doc.hooks = removeMatcherHooks(doc.hooks);
  if (Object.keys(doc.hooks).length === 0) {
    // the file only held our hooks: remove it rather than leave an empty shell behind
    const others = Object.keys(doc).filter((k) => k !== 'hooks' && k !== 'description');
    if (others.length === 0) {
      fs.unlinkSync(file);
      return { file, backup, changed: true, removed: true };
    }
    delete doc.hooks;
  }
  writeConfigJSON(file, doc);
  return { file, backup, changed: true };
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
