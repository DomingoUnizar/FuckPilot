// Gemini CLI: hooks in ~/.gemini/settings.json under { hooks: { AfterAgent, AfterTool, BeforeAgent } }.
// Distinct from Antigravity's ~/.gemini/config/hooks.json so the two adapters never collide.
import fs from 'node:fs';
import path from 'node:path';
import { geminiDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, upsertMatcherHooks, removeMatcherHooks, hasMatcherHooks, hookCommand, which } from './common.mjs';

export const id = 'gemini-cli';
export const name = 'Gemini CLI';
export const kind = 'hook';

const EVENT_MAP = {
  AfterAgent: 'Stop',
  Stop: 'Stop',
  AfterTool: 'PostToolUse',
  PostToolUse: 'PostToolUse',
  BeforeAgent: 'UserPromptSubmit',
  UserPromptSubmit: 'UserPromptSubmit',
};

export function configPath() {
  return path.join(geminiDir(), 'settings.json');
}

export function detect() {
  const bin = which('gemini');
  const file = configPath();
  return { present: !!bin || fs.existsSync(file), bin, configPath: file };
}

export function isInstalled() {
  try {
    return hasMatcherHooks(readConfigJSON(configPath()).hooks, 'AfterAgent');
  } catch {
    return false;
  }
}

export function install(opts = {}) {
  const file = configPath();
  const settings = readConfigJSON(file);
  const backup = backupFile(file);
  // Gemini CLI runs hook commands through PowerShell on Windows and bash elsewhere.
  const cmd = opts.command || hookCommand(id, { ...opts, shell: process.platform === 'win32' ? 'powershell' : 'posix' });
  settings.hooks = upsertMatcherHooks(settings.hooks, {
    AfterAgent: { matcher: '*', name: 'fuckpilot', command: cmd, timeout: 120000 },
    AfterTool: { matcher: '*', name: 'fuckpilot', command: cmd, timeout: 60000 },
    BeforeAgent: { matcher: '*', name: 'fuckpilot', command: cmd, timeout: 15000 },
  });
  writeConfigJSON(file, settings);
  return { file, backup, command: cmd, note: null };
}

export function uninstall() {
  const file = configPath();
  if (!fs.existsSync(file)) return { file, changed: false };
  const settings = readConfigJSON(file);
  if (!settings.hooks) return { file, changed: false };
  const before = JSON.stringify(settings.hooks);
  const nextHooks = removeMatcherHooks(settings.hooks);
  if (JSON.stringify(nextHooks) === before) return { file, changed: false };
  const backup = backupFile(file);
  settings.hooks = nextHooks;
  if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
  writeConfigJSON(file, settings);
  return { file, backup, changed: true };
}

/** Hook stdin -> engine event. */
export function parseHookInput(j) {
  const rawEvent = j.hook_event_name || 'AfterAgent';
  const hookEvent = EVENT_MAP[rawEvent] || 'Unknown';
  const lastAssistantMessage = typeof j.prompt_response === 'string'
    ? j.prompt_response
    : typeof j.last_assistant_message === 'string'
      ? j.last_assistant_message
      : '';
  return {
    hookEvent,
    adapter: id,
    sessionId: j.session_id || '',
    transcriptPath: j.transcript_path || '',
    cwd: j.cwd || '',
    model: j.model || '',
    lastAssistantMessage,
    lastUserInput: typeof j.prompt === 'string' ? j.prompt : '',
    continuation: !!j.stop_hook_active,
    tool: j.tool_name ? { name: j.tool_name, input: j.tool_input, response: j.tool_response } : null,
    raw: j,
  };
}

export function stopOutput(result) {
  if (result.action !== 'roast') return '{}';
  return JSON.stringify({
    decision: 'block',
    reason: result.message,
    systemMessage: result.statusLine || `🔥 FuckPilot → ${name}`,
  });
}

export function midTurnOutput(message, event, statusLine) {
  const hookEventName = event === 'PostToolUse' ? 'AfterTool' : event === 'UserPromptSubmit' ? 'BeforeAgent' : event;
  return JSON.stringify({
    systemMessage: statusLine || '🔥 FuckPilot',
    hookSpecificOutput: { hookEventName, additionalContext: message },
  });
}
