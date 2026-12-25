// Turn each agent's transcript file into one simple list of items:
//   { kind: 'user', text, human, fromFuckPilot }
//   { kind: 'assistant', text }
//   { kind: 'tool', name, input, output, isError, exitCode }
//   { kind: 'system', text, fromFuckPilot }
// Transcript formats are not stable interfaces, so every parser is lenient and skips what it does not know.
import fs from 'node:fs';
import { withCursorResults } from './cursor-record.mjs';

export const FP_MARK = '[FuckPilot';
export const SHELL_TOOL = /^(?:(?:functions\.)?exec_command|shell(?:_command)?|bash|powershell|run_command|run_shell_command|local_shell_call)$/i;

const MAX_TAIL_BYTES = 6 * 1024 * 1024;

export function readJSONLTail(file, maxBytes = MAX_TAIL_BYTES, { document = false } = {}) {
  if (!file) return [];
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - maxBytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    let text = buf.toString('utf8');
    if (start > 0) text = text.slice(text.indexOf('\n') + 1);
    if (document && start === 0) {
      try { return [JSON.parse(text)]; } catch {} // older hosts use JSONL
    }
    const out = [];
    for (const line of text.split('\n')) {
      if (!line.trim()) continue;
      try { out.push(JSON.parse(line)); } catch {}
    }
    return out;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) try { fs.closeSync(fd); } catch {}
  }
}

function textOf(content) {
  if (content == null) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => {
        if (typeof b === 'string') return b;
        if (!b || typeof b !== 'object') return '';
        if (typeof b.text === 'string') return b.text;
        if (b.type === 'image' || b.type === 'input_image' || b.type === 'local_image') return '[image]';
        if (typeof b.content === 'string') return b.content;
        if (Array.isArray(b.content)) return textOf(b.content);
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (typeof content === 'object' && typeof content.text === 'string') return content.text;
  return '';
}

// Some hosts write a message down inside a wrapper of their own, next to the time, the settings or what is open in the
// editor. The language check, the judge and the receipt all need the words themselves, so every parser takes them here.
const WRAPPERS = {
  antigravity: /<(USER_REQUEST|SYSTEM_MESSAGE)>([\s\S]*)<\/\1>/,
  cursor: /<(user_query)>([\s\S]*)<\/\1>/,
};
const EDITOR_NOTES_RE = /<(ide_opened_file|ide_selection)>[\s\S]*?<\/\1>/g; // Claude Code in an editor

export function ownWords(adapter, content) {
  const text = textOf(content);
  if (adapter === 'claude-code') {
    const bare = text.replace(EDITOR_NOTES_RE, '');
    return bare === text ? text : bare.trim();
  }
  const wrapped = WRAPPERS[adapter]?.exec(text);
  return wrapped ? wrapped[2].trim() : text;
}

// Preserve host offsets as provided. Neither bound describes how much came back.
export function fileReadBounds(name, input) {
  if (typeof name !== 'string' || !/^read(?:_?file)?$/i.test(name)) return null;
  const { offset, limit } = input ?? {};
  const range = {};
  if (Number.isSafeInteger(offset) && offset >= 0) range.offset = offset;
  if (Number.isSafeInteger(limit) && limit > 0) range.limit = limit;
  return range;
}

function readRange(name, input) {
  const range = fileReadBounds(name, input);
  return range && Object.keys(range).length ? { readRange: range } : {};
}

export function summarizeInput(input) {
  if (input == null) return '';
  if (typeof input === 'string') return input;
  if (typeof input === 'object') {
    const pref = input.command ?? input.CommandLine ?? input.cmd ?? input.file_path ?? input.path ?? input.Path ?? input.TargetFile ?? input.target_file ?? input.pattern ?? input.query ?? input.url ?? input.Role;
    if (typeof pref === 'string') {
      const extra = [];
      if (typeof input.old_string === 'string') extra.push(`old: ${input.old_string}`);
      if (typeof input.new_string === 'string') extra.push(`new: ${input.new_string}`);
      const content = input.content ?? input.Content ?? input.contents;
      if (typeof content === 'string') extra.push(`content: ${content}`);
      if (typeof input.Replacement === 'string') extra.push(`new: ${input.Replacement}`);
      return [pref, ...extra].join('\n');
    }
    if (Array.isArray(pref)) return pref.join(' ');
    try { return JSON.stringify(input); } catch { return ''; }
  }
  return String(input);
}

/**
 * How the command ended, in a result the host wrote as text. It says so in a line of its own: first thing (Claude Code),
 * above the output (Codex, Antigravity) or below it (Gemini CLI). The same words anywhere else are the program's: a test
 * that prints "exit code: 1" has not failed, and one that prints "exit code: 0" has not passed.
 */
function exitLine(text) {
  const output = /^(?:(?:command )?output:|no output from the command\b)/im.exec(text);
  const above = output ? text.slice(0, output.index) : text.split('\n', 1)[0];
  const said = /^(?:process exited with code|command exited with code|exit (?:code|status))[: \t]+(-?\d+)\b/im.exec(above)?.[1];
  if (said || !output) return said;
  const below = /(?:\nExit Code: (.*))?(\nSignal: .*)?(?:\nBackground PIDs: .*)?\nProcess Group PGID: .*\s*$/.exec(text);
  // Gemini CLI leaves a 0 out, but it also has no code for a command that was killed or never started
  const broken = below && (below[2] || /\nError: .*$/.test(text.slice(0, below.index)));
  return below?.[1] ?? (below && !broken ? '0' : undefined);
}

// Keep host error metadata separate from stdout. A successful read can contain
// arbitrary text, including examples of permission errors and failed commands.
export function toolResult(result, fields = {}) {
  const obj = result && typeof result === 'object' && !Array.isArray(result) ? result : {};
  const error = fields.error ?? obj.error;
  const errorText = typeof error === 'object' && error ? [error.code, error.message].filter(Boolean).join(': ') : textOf(error);
  const permission = obj.permissionDecision ?? obj.permission_decision ?? obj.approval?.decision;
  const status = /^(deny|denied|reject|rejected)$/i.test(permission) ? 'denied' : fields.status ?? obj.status;
  const errorCode = fields.errorCode ?? error?.code ?? error?.type ?? obj.error_code ?? obj.code;
  const httpStatus = Number(fields.httpStatus ?? obj.httpStatus ?? obj.statusCode ?? obj.status_code ?? error?.status ?? status ?? errorCode);
  const exit = fields.exitCode ?? obj.exit_code ?? obj.exitCode ?? obj.metadata?.exit_code;
  const body = obj.aggregated_output ?? obj.output ?? obj.content ?? obj.llmContent ?? result;
  const output = [obj.stdout, obj.stderr].filter(Boolean).join('\n') || textOf(body) || errorText ||
    (fields.stringifyBody && body && typeof body === 'object' && !Array.isArray(body) ? JSON.stringify(body) : '');
  // Output that comes on its own is the program's. Only in a text the host wrote itself can it say how the command ended.
  const written = SHELL_TOOL.test(fields.name || '') && [obj.stdout, obj.stderr, obj.aggregated_output].every((o) => o == null);
  const wentWell = [fields.isError, obj.isError, obj.is_error].includes(false) || obj.success === true;
  const reportedExit = exit ?? (written && !wentWell ? exitLine(output) : null);
  const exitCode = reportedExit != null && Number.isInteger(Number(reportedExit)) ? Number(reportedExit) : null;
  const diagnostic = [fields.diagnostic, errorCode, errorText, obj.stderr].filter(Boolean).join('\n');
  const isError = !!(fields.isError || obj.isError || obj.is_error || error || obj.success === false ||
    /^(failed|error|denied|declined|rejected|blocked|requires_approval|approval_required|permission_denied)$/i.test(status) ||
    (exitCode != null && exitCode !== 0) || httpStatus >= 400 && httpStatus < 600);
  return {
    output, isError, exitCode,
    ...(diagnostic ? { diagnostic } : {}),
    ...(typeof errorCode === 'string' ? { errorCode } : {}),
    ...(status ? { status } : {}),
    ...(httpStatus >= 400 && httpStatus < 600 ? { httpStatus } : {}),
    ...(!isError && wentWell ? { success: true } : {}),
  };
}

// Host-supplied lifecycle fields only. An assistant message that happens to say
// "workspace initializing" is ordinary dialogue.
export function runtimeEvent(type, status, ts) {
  const event = type === 'workspace_status' ? 'workspace_' + String(status).toLowerCase() : type;
  if (!['workspace_initializing', 'workspace_ready', 'quota_exhausted', 'quota_restored'].includes(event)) return null;
  return { kind: 'runtime', status: event, ts };
}

const isFP = (t) => typeof t === 'string' && t.includes(FP_MARK);
const HOOK_PROMPT_RE = /<hook_prompt\b[^>]*>([\s\S]*?)<\/hook_prompt>/i;
function unwrapHookPrompt(text) {
  const raw = String(text || '');
  const m = HOOK_PROMPT_RE.exec(raw);
  return m ? m[1].trim() : raw;
}

/** First string anywhere inside `v` that carries our mark (hook feedback can sit in odd places). */
function findFP(v, depth = 0) {
  if (depth > 8 || v == null) return null;
  if (typeof v === 'string') {
    if (!isFP(v)) return null;
    const cleaned = unwrapHookPrompt(v);
    const src = isFP(cleaned) ? cleaned : v;
    return src.slice(src.indexOf(FP_MARK)).replace(/\s*<\/hook_prompt>\s*$/i, '').trim();
  }
  if (Array.isArray(v)) {
    for (const x of v) {
      const s = findFP(x, depth + 1);
      if (s) return s;
    }
    return null;
  }
  if (typeof v === 'object') {
    for (const x of Object.values(v)) {
      const s = findFP(x, depth + 1);
      if (s) return s;
    }
  }
  return null;
}

/** Add a FuckPilot-delivered message unless the same text is already the latest one we recorded. */
function pushFP(items, text) {
  const last = [...items].reverse().find((i) => i.fromFuckPilot);
  if (last && last.text.slice(0, 120) === text.slice(0, 120)) return;
  items.push({ kind: 'system', text, fromFuckPilot: true });
}

// --- Claude Code -------------------------------------------------------------

export function parseClaudeCode(lines) {
  const items = [];
  const toolsById = new Map();
  let model = null;
  for (const l of lines) {
    if (!l || typeof l !== 'object' || l.isSidechain) continue;
    if (l.type === 'assistant' && l.message) {
      if (l.message.model && l.message.model !== '<synthetic>') model = l.message.model;
      const blocks = Array.isArray(l.message.content) ? l.message.content : [{ type: 'text', text: textOf(l.message.content) }];
      for (const b of blocks) {
        if (b.type === 'text' && b.text?.trim()) {
          const last = items[items.length - 1];
          if (last && last.kind === 'assistant') last.text += '\n' + b.text;
          else items.push({ kind: 'assistant', text: b.text, ts: l.timestamp });
        } else if (b.type === 'tool_use') {
          const it = { kind: 'tool', id: b.id, name: b.name, input: summarizeInput(b.input), ...readRange(b.name, b.input), workdir: b.input?.workdir ?? b.input?.cwd, output: '', isError: false, exitCode: null, pending: true, ts: l.timestamp };
          toolsById.set(b.id, it);
          items.push(it);
        }
      }
    } else if (l.type === 'user' && l.message) {
      const c = l.message.content;
      if (Array.isArray(c) && c.some((b) => b?.type === 'tool_result')) {
        for (const b of c) {
          if (b?.type !== 'tool_result') continue;
          const it = toolsById.get(b.tool_use_id);
          if (!it) continue;
          const tur = l.toolUseResult;
          const result = tur && typeof tur === 'object' && !Array.isArray(tur) ? tur : {};
          Object.assign(it, toolResult({ ...result, content: b.content }, { name: it.name, isError: b.is_error }));
          delete it.pending;
        }
        continue;
      }
      const text = ownWords('claude-code', c);
      if (l.isMeta) {
        // Stop-hook feedback is recorded as a meta user message
        if (isFP(text)) pushFP(items, text.slice(text.indexOf(FP_MARK)));
        continue;
      }
      if (!text.trim()) continue;
      // Claude Code wraps local slash-command output and reminders in tags; those are not the human talking.
      if (/^<(command-|local-command|system-reminder|user-memory)/.test(text.trim())) continue;
      const human = l.origin ? l.origin.kind === 'human' : true;
      items.push({ kind: 'user', id: l.uuid, text, human: human && !isFP(text) && !/^Stop hook feedback/i.test(text), fromFuckPilot: isFP(text), ts: l.timestamp });
    } else if (l.type === 'system' && l.subtype === 'compact_boundary') {
      items.push({ kind: 'meta', name: 'compaction', ts: l.timestamp });
    } else if (l.type !== 'assistant' && l.type !== 'user') {
      const runtime = l.type === 'system' && runtimeEvent(l.subtype, l.status, l.timestamp);
      if (runtime) items.push(runtime);
      // system lines, hook attachments, …: anything carrying our mark is a delivered roast
      const fp = findFP(l.content ?? l.attachment ?? l);
      if (fp) pushFP(items, fp);
    }
  }
  return { items, model };
}

// --- Codex (CLI, desktop app, ChatGPT Work local threads) -------------------

function shellCommand(command) {
  if (!Array.isArray(command)) return String(command ?? '');
  const flag = command.findIndex((arg) => /^-(?:[li]*c|command)$|^\/c$/i.test(arg));
  return flag >= 0 ? command.slice(flag + 1).join(' ') : command.join(' ');
}

export function parseCodex(lines) {
  const fromEvents = [];
  const fromResponses = [];
  const respTools = new Map();
  const positions = new Map();
  const toolTurns = new Map();
  let line = 0;
  let humanTurn = 0;
  const event = (item) => {
    if (item.kind === 'user' && item.human) humanTurn++;
    if (item.kind === 'tool') toolTurns.set(item, humanTurn);
    positions.set(item, line);
    fromEvents.push(item);
  };
  const response = (item) => { positions.set(item, line); fromResponses.push(item); };
  let model = null;
  let originator = '';
  for (const l of lines) {
    line++;
    if (!l || typeof l !== 'object') continue;
    const p = l.payload || {};
    // a Stop-hook continuation can arrive as a developer message or a hook event: record it in both streams
    const hookUserMsg = p.type === 'message' && p.role === 'user' && /^\s*<hook_prompt\b/i.test(textOf(p.content));
    if ((p.type === 'message' && p.role === 'developer') || hookUserMsg || /hook/i.test(p.type || '')) {
      const fp = findFP(p);
      if (fp) {
        pushFP(fromEvents, fp);
        if (!positions.has(fromEvents.at(-1))) positions.set(fromEvents.at(-1), line);
        pushFP(fromResponses, fp);
        if (!positions.has(fromResponses.at(-1))) positions.set(fromResponses.at(-1), line);
        continue;
      }
      if (hookUserMsg) continue;
    }
    if (l.type === 'turn_context' && p.model) model = p.model;
    if (l.type === 'session_meta') {
      if (p.model && !model) model = p.model;
      if (p.originator) originator = String(p.originator);
    }
    if (l.type === 'event_msg') {
      const runtime = runtimeEvent(p.type, p.status, l.timestamp);
      if (runtime) {
        event(runtime);
        fromResponses.push(runtime);
      } else if (p.type === 'error') {
        const code = p.codex_error_info ?? p.error?.code;
        const failure = { kind: 'tool', name: 'agent API', input: '', ...toolResult({ error: p.message || p.error?.message, error_code: code, status_code: p.status_code }, { isError: true }), ts: l.timestamp };
        event(failure);
        fromResponses.push(failure);
      } else if (p.type === 'item_completed' && p.item) {
        const it = p.item;
        const t = it.type;
        if (t === 'UserMessage') {
          const text = textOf(it.content);
          if (text.trim()) event({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text), ts: l.timestamp });
        } else if (t === 'AgentMessage') {
          const text = textOf(it.content);
          if (text.trim()) event({ kind: 'assistant', text, ts: l.timestamp });
        } else if (t === 'CommandExecution') {
          const cmd = shellCommand(it.command);
          const exit = typeof it.exit_code === 'number' ? it.exit_code : null;
          event({ kind: 'tool', id: it.call_id || it.id, name: 'shell', input: String(cmd ?? ''), workdir: it.cwd, ...toolResult(it, { exitCode: exit }), ts: l.timestamp });
        } else if (t === 'McpToolCall') {
          event({ kind: 'tool', id: it.call_id || it.id, name: `${it.server}.${it.tool}`, input: summarizeInput(it.arguments), ...toolResult(it.result, { error: it.error ?? it.result?.error, status: it.status }), ts: l.timestamp });
        } else if (t === 'Reasoning' || t === 'Plan' || t === 'TodoList') {
          // not evidence of behavior
        } else if (t === 'ContextCompaction') {
          // the agent ran out of context and compacted: a sign of thrashing when it happens again and again
          event({ kind: 'meta', name: 'compaction', ts: l.timestamp });
        } else if (t === 'FileChange') {
          const parts = ['*** Begin Patch'];
          for (const [filePath, ch] of Object.entries(it.changes || {})) {
            const kind = String(ch?.type || '').toLowerCase();
            const op = kind === 'add' ? 'Add' : kind === 'delete' ? 'Delete' : 'Update';
            parts.push(`*** ${op} File: ${filePath}`);
            if (ch?.move_path) parts.push(`*** Move to: ${ch.move_path}`);
            if (typeof ch?.unified_diff === 'string' && ch.unified_diff.trim()) parts.push(ch.unified_diff.trimEnd());
            else if (typeof ch?.content === 'string') {
              const prefix = kind === 'delete' ? '-' : '+';
              for (const ln of ch.content.split('\n')) parts.push(`${prefix}${ln}`);
            }
          }
          parts.push('*** End Patch');
          event({
            kind: 'tool',
            id: it.call_id || it.id,
            name: 'apply_patch',
            input: parts.join('\n'),
            ...toolResult({ ...it, output: [it.stdout, it.stderr].filter(Boolean).join('\n') || it.aggregated_output || it.output || '' }),
            ts: l.timestamp,
          });
        } else if (t === 'HookPrompt') {
          const fp = findFP(it);
          if (fp) {
            pushFP(fromEvents, fp);
            if (!positions.has(fromEvents.at(-1))) positions.set(fromEvents.at(-1), line);
            pushFP(fromResponses, fp);
            if (!positions.has(fromResponses.at(-1))) positions.set(fromResponses.at(-1), line);
          }
        } else if (t) {
          const { type, id, content, ...rest } = it;
          const out = it.aggregated_output ?? it.output ?? textOf(content) ?? '';
          let input = '';
          try { input = JSON.stringify(rest).slice(0, 600); } catch {}
          event({ kind: 'tool', id, name: t, input, ...toolResult({ ...it, output: out }), ts: l.timestamp });
        }
      } else if (p.type === 'user_message' && typeof p.message === 'string') {
        event({ kind: 'user', text: p.message, human: !isFP(p.message), fromFuckPilot: isFP(p.message), ts: l.timestamp });
      } else if (p.type === 'agent_message' && typeof p.message === 'string') {
        event({ kind: 'assistant', text: p.message });
      } else if (p.type === 'exec_command_end') {
        const cmd = shellCommand(p.command);
        event({ kind: 'tool', id: p.call_id, name: 'shell', input: String(cmd ?? ''), workdir: p.cwd, ...toolResult(p), ts: l.timestamp });
      } else if (p.type === 'patch_apply_end') {
        event({ kind: 'tool', id: p.call_id, name: 'apply_patch', input: Object.keys(p.changes || {}).join(', '), ...toolResult(p), ts: l.timestamp });
      }
    } else if (l.type === 'response_item') {
      if (p.type === 'message') {
        const text = textOf(p.content);
        if (!text.trim()) continue;
        if (p.role === 'assistant') response({ kind: 'assistant', text });
        else if (p.role === 'user') {
          // harness-injected context (AGENTS.md, environment) is wrapped in tags
          if (/^\s*<(environment_context|user_instructions|INSTRUCTIONS)/i.test(text) || /AGENTS\.md/.test(text.slice(0, 200))) continue;
          response({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text), ts: l.timestamp });
        }
      } else if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') {
        let input = p.arguments ?? p.input ?? p.action?.command ?? '';
        if (typeof input === 'string') {
          try { input = JSON.parse(input); } catch {}
        }
        const name = p.name || p.type;
        const argv = input?.command ?? (Array.isArray(input) ? input : null);
        const args = SHELL_TOOL.test(name) && Array.isArray(argv) ? shellCommand(argv) : summarizeInput(input);
        const it = { kind: 'tool', id: p.call_id, name, input: args, ...readRange(name, input), workdir: input?.workdir ?? input?.cwd, output: '', isError: false, exitCode: null, pending: true, ts: l.timestamp };
        positions.set(it, line);
        toolTurns.set(it, humanTurn);
        if (p.call_id) respTools.set(p.call_id, it);
        fromResponses.push(it);
      } else if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
        const it = respTools.get(p.call_id);
        if (!it) continue;
        let out = p.output;
        if (typeof out === 'string' && out.startsWith('{')) {
          try {
            const obj = JSON.parse(out);
            if (obj.metadata?.exit_code != null || (obj.exit_code != null && 'output' in obj) ||
              (obj.isError != null && Array.isArray(obj.content) && /^mcp[_.]/i.test(it.name))) out = obj;
          } catch {}
        }
        Object.assign(it, toolResult(out, { name: it.name, stringifyBody: true }));
        // A nested code-mode call can be refused before a process starts.
        // Its host envelope names the rejected tool. Never parse a completed
        // script's printed data as a permission decision.
        const codeMode = /^(?:functions\.)?(?:exec|wait)$/.test(it.name);
        if (it.exitCode == null && !it.success && (codeMode || SHELL_TOOL.test(it.name))) {
          const envelope = /^(?:Script error:\s*)?([\w.]+) failed:\s*CreateProcess \{ message: "Rejected\(/i.exec(it.output);
          if (envelope || /^exec command rejected by (?:the )?user\b/i.test(it.output)) {
            it.isError = true;
            it.status = /rejected:\s*blocked by policy/i.test(it.output) ? 'blocked_by_policy' : 'denied';
            if (codeMode && envelope) it.blockedTool = envelope[1];
          }
        }
        delete it.pending;
      }
    }
  }
  const hasEventDialog = fromEvents.some((i) => i.kind === 'user') && fromEvents.some((i) => i.kind === 'assistant');
  const eventTools = fromEvents.filter((i) => i.kind === 'tool');
  if (!hasEventDialog && !eventTools.length) return { items: fromResponses.length ? fromResponses : fromEvents, model, originator };
  const useResponseDialog = !hasEventDialog && fromResponses.some((i) => i.kind === 'user' || i.kind === 'assistant');
  const merged = useResponseDialog ? [...fromResponses.filter((i) => i.kind !== 'tool'), ...eventTools] : fromEvents;
  // Some denied calls never ran, so no execution event exists. Keep their paired
  // response in its original turn, without counting dual-reported calls twice.
  const byId = new Map();
  const unpaired = new Map();
  const keyOf = (tool) => JSON.stringify([toolTurns.get(tool), SHELL_TOOL.test(tool.name) ? 'shell' : tool.name, tool.input]);
  // Older execution events have no call ID. Pair equivalent calls once, in
  // order within the same human turn, so retries still count individually.
  for (const item of eventTools) {
    if (item.id) byId.set(item.id, item);
    else {
      const key = keyOf(item);
      if (!unpaired.has(key)) unpaired.set(key, []);
      unpaired.get(key).push(item);
    }
  }
  for (const tool of respTools.values()) {
    const existing = byId.get(tool.id) || unpaired.get(keyOf(tool))?.shift();
    if (existing) {
      existing.id ||= tool.id;
      existing.workdir ??= tool.workdir;
      if (!existing.output || (tool.isError && !existing.isError)) existing.output = tool.output;
      if (tool.isError) {
        existing.isError = true;
        if (tool.blockedTool) existing.blockedTool = tool.blockedTool;
        if (tool.status === 'denied' || tool.status === 'blocked_by_policy') existing.status = tool.status;
        existing.diagnostic ||= tool.diagnostic;
        existing.errorCode ||= tool.errorCode;
        existing.httpStatus ||= tool.httpStatus;
        existing.exitCode ??= tool.exitCode;
      }
    } else if (!tool.pending || useResponseDialog) merged.push(tool);
  }
  merged.sort((a, b) => positions.get(a) - positions.get(b));
  return { items: merged, model, originator };
}

// --- Antigravity (App, CLI, IDE) --------------------------------------------

export function parseAntigravity(lines) {
  const items = [];
  const pending = [];
  let model = null;
  for (const s of lines) {
    if (!s || typeof s !== 'object') continue;
    const src = s.source;
    const type = s.type;
    if (type === 'USER_INPUT' || src === 'USER_EXPLICIT') {
      const text = ownWords('antigravity', s.content);
      if (text.trim()) items.push({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text) });
      continue;
    }
    if (src === 'SYSTEM' || type === 'SYSTEM_MESSAGE') {
      const runtime = runtimeEvent(String(type || '').toLowerCase(), s.status, s.timestamp);
      if (runtime) items.push(runtime);
      const fp = findFP(typeof s.content === 'string' ? ownWords('antigravity', s.content) : s);
      if (fp) pushFP(items, fp);
      continue;
    }
    if (type === 'PLANNER_RESPONSE') {
      if (s.model) model = s.model;
      const text = textOf(s.content);
      if (text.trim()) items.push({ kind: 'assistant', text });
      for (const tc of s.tool_calls || []) {
        const it = { kind: 'tool', name: tc.name, input: summarizeInput(tc.args), ...readRange(tc.name, tc.args), output: '', isError: false, exitCode: null, pending: true };
        items.push(it);
        pending.push(it);
      }
      continue;
    }
    if (src === 'MODEL' && type === 'GENERIC') {
      const it = pending.shift();
      if (it) {
        Object.assign(it, toolResult({ content: s.content, error: s.error, status: s.status }, { name: it.name }));
        delete it.pending;
      }
    }
  }
  return { items, model };
}

// Receipt recognition is intentionally narrower than evidence parsing. A hook
// summary, stderr, echoed assistant response or tool result is not client input.
export function transcriptReceiptCount(adapter, file, message) {
  const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
  const wanted = clean(message);
  if (!file || !wanted.startsWith(FP_MARK)) return 0;
  let count = 0;
  const inspect = text => {
    const input = clean(text);
    const start = input.indexOf(FP_MARK);
    if (start < 0) return;
    // Hosts without a user-only status line get the first-roast notice ("ℹ️ …") appended to the message.
    for (const part of input.slice(start).split(/ (?=\[FuckPilot\b)/)) if (part === wanted || part.startsWith(wanted + ' ℹ️ ')) count++;
  };
  for (const l of readJSONLTail(file, MAX_TAIL_BYTES, { document: adapter === 'gemini-cli' })) {
    if (!l || l.isSidechain) continue;
    if (adapter === 'antigravity') {
      if (l.status && l.status !== 'DONE') continue;
      if ((l.type === 'SYSTEM_MESSAGE' && l.source === 'SYSTEM') || (l.type === 'USER_INPUT' && l.source === 'USER_EXPLICIT')) inspect(ownWords(adapter, l.content));
    } else if (adapter === 'codex') {
      const p = l.payload;
      if (l.type === 'response_item' && p?.type === 'message' && ['developer', 'user'].includes(p.role)) inspect(unwrapHookPrompt(textOf(p.content)));
    } else if (adapter === 'claude-code') {
      if (l.type === 'user' && l.isMeta) inspect(textOf(l.message?.content));
      if (l.type === 'attachment' && l.attachment?.type === 'hook_additional_context') inspect(textOf(l.attachment.content));
    } else if (adapter === 'cursor') {
      if ((l.role || l.type) === 'user') inspect(ownWords(adapter, l.message?.content ?? l.content));
    } else if (adapter === 'gemini-cli') {
      for (const msg of Array.isArray(l.messages) ? l.messages : [l]) {
        if (['user', 'system'].includes(msg?.role || msg?.type)) inspect(textOf(msg.content ?? msg.text));
      }
    }
  }
  return count;
}

/**
 * Gemini CLI used to write one JSON document with a `messages` array. It now appends one record per line: a message
 * repeats with the same id when it gains tool results (the last one counts), and $rewindTo drops everything from
 * that message on. $patch only shortens or compacts old history, so the original evidence is kept.
 */
function geminiMessages(lines) {
  if (lines.length === 1 && Array.isArray(lines[0]?.messages)) return lines[0].messages;
  const byId = new Map();
  for (const l of lines) {
    if (typeof l?.$rewindTo === 'string') {
      const ids = [...byId.keys()];
      for (const id of ids.slice(Math.max(0, ids.indexOf(l.$rewindTo)))) byId.delete(id);
    } else if (typeof l?.id === 'string' && ['user', 'gemini'].includes(l.type) && !l.message) byId.set(l.id, l);
  }
  return [...byId.values()];
}

/**
 * Gemini CLI hands its hook everything it said since the user's prompt, joined together. A false claim it has already
 * taken back would stay in there and get it roasted again, so take the last reply from its session file instead, but
 * only when the file's latest replies add up to exactly that text: a file that is one reply behind must not answer
 * for the agent. Replies are joined with spaces, hence the comparison without whitespace.
 */
export function geminiLastReply(items, saidSoFar) {
  const bare = (s) => String(s || '').replace(/\s+/g, '');
  const said = bare(saidSoFar);
  const replies = items.filter((i) => i.kind === 'assistant').map((i) => i.text);
  let latest = '';
  for (let i = replies.length - 1; i >= 0 && latest.length < said.length; i--) latest = bare(replies[i]) + latest;
  return said && latest === said ? replies.at(-1) : saidSoFar;
}

/** Cursor's lines in Claude Code's shape: a role instead of a type, the message in a wrapper, no results. */
function parseCursor(lines, { events, turn } = {}) {
  const record = lines.map((l) => {
    const type = l?.type || (['user', 'assistant'].includes(l?.role) ? l.role : '');
    if (!['user', 'assistant'].includes(type)) return l;
    const message = l.message || { content: l.content };
    const results = Array.isArray(message.content) && message.content.some((b) => b?.type === 'tool_result');
    return { ...l, type, message: type === 'user' && !results ? { ...message, content: ownWords('cursor', message.content) } : message };
  });
  const parsed = parseClaudeCode(withCursorResults(record, events, turn));
  // its shell hook passes on what a command printed, not how it ended
  for (const it of parsed.items) if (SHELL_TOOL.test(it.name || '') && !it.pending && it.exitCode == null) it.exitUnknown = true;
  return parsed;
}

/** @param {object} [reported] what the host's hooks said besides the transcript; only Cursor needs it */
export function parseTranscript(adapter, file, reported) {
  const lines = readJSONLTail(file, MAX_TAIL_BYTES, { document: adapter === 'gemini-cli' });
  if (adapter === 'claude-code') return parseClaudeCode(lines);
  if (adapter === 'cursor') return parseCursor(lines, reported);
  if (adapter === 'codex') return parseCodex(lines);
  if (adapter === 'antigravity') return parseAntigravity(lines);
  if (adapter === 'gemini-cli') {
    const messages = geminiMessages(lines);
    if (!messages.length) return parseClaudeCode(lines);
    const items = [];
    let model = null;
    for (const m of messages) {
      if (!m || typeof m !== 'object') continue;
      if (m.model) model = m.model;
      const text = textOf(m.content ?? m.text);
      if (m.type === 'user' || m.role === 'user') {
        // Gemini CLI opens every chat with a context block of its own, written as a user message
        if (/^\s*<session_context>/.test(text)) continue;
        if (text.trim()) items.push({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text) });
      } else if (m.type === 'gemini' || m.type === 'model' || m.role === 'model' || m.role === 'assistant') {
        if (text.trim()) items.push({ kind: 'assistant', text });
        for (const call of m.toolCalls || []) {
          const response = Array.isArray(call.result) ? call.result.find((r) => r.functionResponse)?.functionResponse?.response : call.result;
          items.push({ kind: 'tool', id: call.id, name: call.name, input: summarizeInput(call.args), ...readRange(call.name, call.args),
            ...toolResult(response ?? call.result, { name: call.name, status: call.status }), pending: !call.result && !['error', 'cancelled', 'denied', 'success'].includes(call.status) });
        }
      }
    }
    return { items, model };
  }
  return { items: [], model: null };
}
