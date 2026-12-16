// Claude Code: hooks in ~/.claude/settings.json. A Stop hook that answers
// {"decision":"block","reason": ...} makes Claude read the reason and keep working.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { claudeDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, upsertMatcherHooks, removeMatcherHooks, hasMatcherHooks, hookCommand, mcpServerEntry, upsertJsonMcpServer, removeJsonMcpServer, which } from './common.mjs';

export const id = 'claude-code';
export const name = 'Claude Code';
export const kind = 'hook';

export function configPath() {
  return path.join(claudeDir(), 'settings.json');
}

/** Claude Code keeps user-scope MCP servers in ~/.claude.json (or the config dir when overridden). */
export function mcpConfigPath() {
  return process.env.CLAUDE_CONFIG_DIR
    ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
    : path.join(os.homedir(), '.claude.json');
}

export function detect() {
  const bin = which('claude');
  return { present: !!bin || fs.existsSync(claudeDir()), bin, configPath: configPath() };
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
  const settings = readConfigJSON(file);
  const backup = backupFile(file);
  const cmd = opts.command || hookCommand(id, opts);
  settings.hooks = upsertMatcherHooks(settings.hooks, {
    Stop: { command: cmd, timeout: 120 },
    StopFailure: { matcher: 'rate_limit|billing_error|authentication_failed|cloud_credential_error', command: cmd, timeout: 15 },
    PostToolUse: { matcher: '*', command: cmd, timeout: 60 },
    PostToolUseFailure: { matcher: '*', command: cmd, timeout: 15 },
    PermissionDenied: { matcher: '*', command: cmd, timeout: 15 },
    UserPromptSubmit: { command: cmd, timeout: 15 },
  });
  writeConfigJSON(file, settings);
  // Wire the "request_human" MCP tool too, so Claude can ask its human for help instead of guessing.
  const mcp = upsertJsonMcpServer(mcpConfigPath(), 'fuckpilot', mcpServerEntry(id, opts));
  return { file, backup, command: cmd, note: null, mcp };
}

export function uninstall() {
  const file = configPath();
  let backup = null;
  let changed = false;
  if (fs.existsSync(file)) {
    const settings = readConfigJSON(file);
    if (settings.hooks) {
      backup = backupFile(file);
      settings.hooks = removeMatcherHooks(settings.hooks);
      if (Object.keys(settings.hooks).length === 0) delete settings.hooks;
      writeConfigJSON(file, settings);
      changed = true;
    }
  }
  const mcp = removeJsonMcpServer(mcpConfigPath(), 'fuckpilot');
  if (mcp.changed) { changed = true; backup ||= mcp.backup; }
  return { file, backup, changed };
}

/** Hook stdin -> engine event. */
export function parseHookInput(j) {
  const hookEvent = j.hook_event_name || 'Stop';
  const failureStatus = { rate_limit: 'agent_api_quota', billing_error: 'agent_api_quota',
    authentication_failed: 'agent_api_login', cloud_credential_error: 'agent_api_login' };
  const apiStatus = hookEvent === 'Stop' ? 'agent_api_ready' : hookEvent === 'StopFailure' ? failureStatus[j.error] : null;
  return {
    hookEvent,
    runtime: apiStatus ? { kind: 'runtime', status: apiStatus } : null,
    adapter: id,
    sessionId: j.session_id || '',
    transcriptPath: j.transcript_path || '',
    cwd: j.cwd || '',
    lastAssistantMessage: typeof j.last_assistant_message === 'string' ? j.last_assistant_message : '',
    lastUserInput: typeof j.prompt === 'string' ? j.prompt : '',
    continuation: !!j.stop_hook_active,
    tool: j.tool_name ? { name: j.tool_name, input: j.tool_input, response: j.tool_response } : null,
    raw: j,
  };
}

export function stopOutput(result) {
  if (result.action !== 'roast') return '';
  return JSON.stringify({
    decision: 'block',
    reason: result.message,
    systemMessage: result.statusLine || `🔥 FuckPilot → ${name}`,
  });
}

export function midTurnOutput(message, event, statusLine) {
  return JSON.stringify({
    systemMessage: statusLine || '🔥 FuckPilot',
    hookSpecificOutput: { hookEventName: event, additionalContext: message },
  });
}
