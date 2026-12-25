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

/** Where Claude Code itself looks for Git Bash on Windows. */
export function hasGitBash(settings = {}, env = process.env, find = which) {
  const fixed = [settings.env?.CLAUDE_CODE_GIT_BASH_PATH, env.CLAUDE_CODE_GIT_BASH_PATH];
  for (const root of [env.ProgramFiles, env['ProgramFiles(x86)']]) if (root) fixed.push(path.join(root, 'Git', 'bin', 'bash.exe'));
  if (fixed.some((p) => p && fs.existsSync(p))) return true;
  const git = find('git'); // <Git>\cmd\git.exe
  return Boolean(git) && fs.existsSync(path.join(path.dirname(git), '..', 'bin', 'bash.exe'));
}

export function install(opts = {}) {
  const file = configPath();
  const settings = readConfigJSON(file);
  const backup = backupFile(file);
  // Claude Code runs hooks in Git Bash on Windows, or in PowerShell when there is no Git Bash. Name the shell in
  // that case, so installing Git later does not break the hooks.
  const gitBash = opts.gitBash ?? (process.platform !== 'win32' || hasGitBash(settings));
  const cmd = opts.command || hookCommand(id, gitBash ? opts : { ...opts, shell: 'powershell' });
  const run = gitBash ? { command: cmd } : { command: cmd, shell: 'powershell' };
  settings.hooks = upsertMatcherHooks(settings.hooks, {
    Stop: { ...run, timeout: 120 },
    StopFailure: { matcher: 'rate_limit|billing_error|authentication_failed|cloud_credential_error', ...run, timeout: 15 },
    PostToolUse: { matcher: '*', ...run, timeout: 60 },
    PostToolUseFailure: { matcher: '*', ...run, timeout: 15 },
    PermissionDenied: { matcher: '*', ...run, timeout: 15 },
    UserPromptSubmit: { ...run, timeout: 15 },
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
    // a call that failed comes as an event of its own, so a plain PostToolUse says that it went well
    tool: j.tool_name ? { name: j.tool_name, input: j.tool_input, response: j.tool_response, isError: { PostToolUse: false, PostToolUseFailure: true }[hookEvent] } : null,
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
