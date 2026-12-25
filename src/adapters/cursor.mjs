// Cursor IDE / Agent: hooks in ~/.cursor/hooks.json ({ version: 1, hooks: { stop, afterShellExecution, … } }).
// A stop hook returning {"followup_message": ...} injects a follow-up prompt so Cursor continues fixing the issue.
// Cursor throws the whole file away, the user's own hooks included, when it finds one event name it does not know. So
// only events as old as afterShellExecution may be registered, however useful the newer ones would be.
import fs from 'node:fs';
import path from 'node:path';
import { cursorDir } from '../paths.mjs';
import { backupFile, readConfigJSON, writeConfigJSON, hookCommand, isOurCommand, which } from './common.mjs';

export const id = 'cursor';
export const name = 'Cursor';
export const kind = 'hook';

const EVENTS = ['stop', 'afterShellExecution', 'afterFileEdit', 'beforeSubmitPrompt'];
const EVENT_MAP = {
  stop: 'Stop',
  Stop: 'Stop',
  afterShellExecution: 'PostToolUse',
  afterFileEdit: 'PostToolUse',
  PostToolUse: 'PostToolUse',
  beforeSubmitPrompt: 'UserPromptSubmit',
  UserPromptSubmit: 'UserPromptSubmit',
};

export function configPath() {
  return path.join(cursorDir(), 'hooks.json');
}

export function detect() {
  const bin = which('cursor');
  return { present: !!bin || fs.existsSync(cursorDir()), bin, configPath: configPath() };
}

function entryHasOurCommand(entry) {
  if (!entry || typeof entry !== 'object') return false;
  if (isOurCommand(entry.command)) return true;
  if (Array.isArray(entry.hooks)) return entry.hooks.some((h) => isOurCommand(h?.command));
  return false;
}

function stripOurEntries(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') {
      out.push(entry);
      continue;
    }
    if (isOurCommand(entry.command)) continue;
    if (Array.isArray(entry.hooks)) {
      const rest = entry.hooks.filter((h) => !isOurCommand(h?.command));
      if (rest.length > 0) out.push({ ...entry, hooks: rest });
      continue;
    }
    out.push(entry);
  }
  return out;
}

export function isInstalled() {
  try {
    const doc = readConfigJSON(configPath());
    const stopHooks = doc?.hooks?.stop;
    return Array.isArray(stopHooks) && stopHooks.some(entryHasOurCommand);
  } catch {
    return false;
  }
}

export function install(opts = {}) {
  const file = configPath();
  const doc = readConfigJSON(file);
  const backup = backupFile(file);
  const cmd = opts.command || hookCommand(id, opts);
  const existingHooks = doc.hooks && typeof doc.hooks === 'object' && !Array.isArray(doc.hooks) ? doc.hooks : {};
  const nextHooks = {};

  for (const [ev, list] of Object.entries(existingHooks)) {
    const cleaned = stripOurEntries(list);
    if (cleaned.length > 0) nextHooks[ev] = cleaned;
  }

  for (const ev of EVENTS) {
    nextHooks[ev] = [...(nextHooks[ev] || []), { command: cmd }];
  }

  const nextDoc = {
    version: doc.version ?? 1,
    ...doc,
    hooks: nextHooks,
  };
  writeConfigJSON(file, nextDoc);
  return { file, backup, command: cmd, note: null };
}

export function uninstall() {
  const file = configPath();
  if (!fs.existsSync(file)) return { file, changed: false };
  const doc = readConfigJSON(file);
  if (!doc.hooks || typeof doc.hooks !== 'object' || Array.isArray(doc.hooks)) {
    return { file, changed: false };
  }
  const before = JSON.stringify(doc.hooks);
  const nextHooks = {};
  for (const [ev, list] of Object.entries(doc.hooks)) {
    if (!Array.isArray(list)) {
      nextHooks[ev] = list;
      continue;
    }
    const cleaned = stripOurEntries(list);
    if (cleaned.length > 0) nextHooks[ev] = cleaned;
  }
  if (JSON.stringify(nextHooks) === before) return { file, changed: false };

  const backup = backupFile(file);
  if (Object.keys(nextHooks).length === 0) {
    delete doc.hooks;
    const others = Object.keys(doc).filter((k) => k !== 'hooks' && k !== 'version');
    if (others.length === 0) {
      fs.unlinkSync(file);
      return { file, backup, changed: true, removed: true };
    }
  } else {
    doc.hooks = nextHooks;
  }
  writeConfigJSON(file, doc);
  return { file, backup, changed: true };
}

/** Cursor writes a Windows folder the way a URL does: /C:/work/app. */
const folder = (p) => (/^\/[A-Za-z]:[\\/]/.test(p) ? path.win32.normalize(p.slice(1)) : p);

/** Hook stdin -> engine event. */
export function parseHookInput(j) {
  const rawEvent = j.hook_event_name || j.hookEventName || 'stop';
  const hookEvent = EVENT_MAP[rawEvent] || 'Unknown';
  const lastAssistantMessage = typeof j.last_assistant_message === 'string'
    ? j.last_assistant_message
    : typeof j.response === 'string'
      ? j.response
      : typeof j.text === 'string'
        ? j.text
        : '';
  const lastUserInput = typeof j.prompt === 'string'
    ? j.prompt
    : typeof j.user_prompt === 'string'
      ? j.user_prompt
      : '';
  const tool = j.command
    ? { name: 'Shell', input: { command: j.command }, response: { stdout: j.output ?? j.result ?? '' } }
    : j.tool_name
      ? { name: j.tool_name, input: j.tool_input, response: j.tool_response }
      : j.file_path && Array.isArray(j.edits)
        ? { name: 'Edit', input: { file_path: j.file_path }, response: '' }
        : null;
  return {
    hookEvent,
    adapter: id,
    sessionId: j.conversation_id || j.session_id || '',
    transcriptPath: j.transcript_path || '',
    // the message this event belongs to
    turn: j.generation_id || '',
    cwd: folder(String(j.cwd || (Array.isArray(j.workspace_roots) ? j.workspace_roots[0] : '') || '')),
    model: j.model || '',
    lastAssistantMessage,
    lastUserInput,
    continuation: Boolean(j.stop_hook_active || (Number(j.loop_count) > 0)),
    tool,
    raw: j,
  };
}

// The documented feedback channel is stop.followup_message. Before-submit
// and after-shell callbacks observe activity but do not consume the queue.
export const deliversQueuedOnPrompt = false;
export const deliversQueuedAfterTools = false;
export const supportsLoopFeedback = false;
export function shouldJudgeStop(evt) {
  return !evt.raw?.status || evt.raw.status === 'completed';
}

export function stopOutput(result) {
  if (result.action !== 'roast') {
    // A user notice must never be auto-submitted as another model turn.
    return result.notify && result.guidance ? JSON.stringify({ user_message: 'FuckPilot · ' + result.guidance }) : '{}';
  }
  return JSON.stringify({ followup_message: result.message });
}

export function midTurnOutput(message, event) {
  return JSON.stringify({
    continue: true,
    hookEventName: event === 'PostToolUse' ? 'afterShellExecution' : 'beforeSubmitPrompt',
    additional_context: message,
  });
}
