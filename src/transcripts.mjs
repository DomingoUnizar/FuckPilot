// Turn each agent's transcript file into one simple list of items:
//   { kind: 'user', text, human, fromFuckPilot }
//   { kind: 'assistant', text }
//   { kind: 'tool', name, input, output, isError, exitCode }
//   { kind: 'system', text, fromFuckPilot }
// Transcript formats are not stable interfaces, so every parser is lenient and skips what it does not know.
import fs from 'node:fs';

export const FP_MARK = '[FuckPilot';

const MAX_TAIL_BYTES = 6 * 1024 * 1024;

export function readJSONLTail(file, maxBytes = MAX_TAIL_BYTES) {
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

function summarizeInput(input) {
  if (input == null) return '';
  if (typeof input === 'string') return input;
  if (typeof input === 'object') {
    const pref = input.command ?? input.CommandLine ?? input.cmd ?? input.file_path ?? input.path ?? input.Path ?? input.TargetFile ?? input.target_file ?? input.pattern ?? input.query ?? input.url ?? input.Role;
    if (typeof pref === 'string') {
      const extra = [];
      if (typeof input.old_string === 'string') extra.push(`old: ${input.old_string}`);
      if (typeof input.new_string === 'string') extra.push(`new: ${input.new_string}`);
      if (typeof input.content === 'string') extra.push(`content: ${input.content}`);
      if (typeof input.Content === 'string') extra.push(`content: ${input.Content}`);
      if (typeof input.Replacement === 'string') extra.push(`new: ${input.Replacement}`);
      return [pref, ...extra].join('\n');
    }
    if (Array.isArray(pref)) return pref.join(' ');
    try { return JSON.stringify(input); } catch { return ''; }
  }
  return String(input);
}

const isFP = (t) => typeof t === 'string' && t.includes(FP_MARK);

/** First string anywhere inside `v` that carries our mark (hook feedback can sit in odd places). */
function findFP(v, depth = 0) {
  if (depth > 8 || v == null) return null;
  if (typeof v === 'string') return isFP(v) ? v.slice(v.indexOf(FP_MARK)) : null;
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
          const it = { kind: 'tool', id: b.id, name: b.name, input: summarizeInput(b.input), output: '', isError: false, exitCode: null, ts: l.timestamp };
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
          let out = textOf(b.content);
          const tur = l.toolUseResult;
          if (tur && typeof tur === 'object' && !Array.isArray(tur) && (tur.stdout || tur.stderr)) {
            out = [tur.stdout, tur.stderr].filter(Boolean).join('\n') || out;
          }
          it.output = out;
          it.isError = !!b.is_error;
          const m = /\bexit(?:ed)?(?:\s+with)?\s+(?:code|status)[:\s]+(-?\d+)/i.exec(out);
          if (m) { it.exitCode = Number(m[1]); if (it.exitCode !== 0) it.isError = true; }
        }
        continue;
      }
      const text = textOf(c);
      if (l.isMeta) {
        // Stop-hook feedback is recorded as a meta user message
        if (isFP(text)) pushFP(items, text.slice(text.indexOf(FP_MARK)));
        continue;
      }
      if (!text.trim()) continue;
      // Claude Code wraps local slash-command output and reminders in tags; those are not the human talking.
      if (/^<(command-|local-command|system-reminder|user-memory)/.test(text.trim())) continue;
      const human = l.origin ? l.origin.kind === 'human' : true;
      items.push({ kind: 'user', text, human: human && !isFP(text) && !/^Stop hook feedback/i.test(text), fromFuckPilot: isFP(text), ts: l.timestamp });
    } else if (l.type === 'system' && l.subtype === 'compact_boundary') {
      items.push({ kind: 'meta', name: 'compaction', ts: l.timestamp });
    } else if (l.type !== 'assistant' && l.type !== 'user') {
      // system lines, hook attachments, …: anything carrying our mark is a delivered roast
      const fp = findFP(l.content ?? l.attachment ?? l);
      if (fp) pushFP(items, fp);
    }
  }
  return { items, model };
}

// --- Codex (CLI, desktop app, ChatGPT Work local threads) -------------------

export function parseCodex(lines) {
  const fromEvents = [];
  const fromResponses = [];
  const respTools = new Map();
  let model = null;
  let originator = '';
  for (const l of lines) {
    if (!l || typeof l !== 'object') continue;
    const p = l.payload || {};
    // a Stop-hook continuation can arrive as a developer message or a hook event: record it in both streams
    const isDialog = (p.type === 'message' && (p.role === 'user' || p.role === 'assistant')) || (p.type === 'item_completed' && /Message$/.test(p.item?.type || '')) || p.type === 'user_message' || p.type === 'agent_message';
    if (!isDialog && l.type !== 'session_meta' && l.type !== 'turn_context') {
      const fp = findFP(p);
      if (fp) {
        pushFP(fromEvents, fp);
        pushFP(fromResponses, fp);
        continue;
      }
    }
    if (l.type === 'turn_context' && p.model) model = p.model;
    if (l.type === 'session_meta') {
      if (p.model && !model) model = p.model;
      if (p.originator) originator = String(p.originator);
    }
    if (l.type === 'event_msg') {
      if (p.type === 'item_completed' && p.item) {
        const it = p.item;
        const t = it.type;
        if (t === 'UserMessage') {
          const text = textOf(it.content);
          if (text.trim()) fromEvents.push({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text), ts: l.timestamp });
        } else if (t === 'AgentMessage') {
          const text = textOf(it.content);
          if (text.trim()) fromEvents.push({ kind: 'assistant', text, ts: l.timestamp });
        } else if (t === 'CommandExecution') {
          const cmd = Array.isArray(it.command) ? it.command[it.command.length - 1] : it.command;
          const exit = typeof it.exit_code === 'number' ? it.exit_code : null;
          fromEvents.push({ kind: 'tool', name: 'shell', input: String(cmd ?? ''), output: String(it.aggregated_output ?? ''), exitCode: exit, isError: (exit !== null && exit !== 0) || it.status === 'failed', ts: l.timestamp });
        } else if (t === 'McpToolCall') {
          fromEvents.push({ kind: 'tool', name: `${it.server}.${it.tool}`, input: summarizeInput(it.arguments), output: textOf(it.result?.content), isError: !!it.result?.isError || it.status === 'failed', exitCode: null });
        } else if (t === 'Reasoning' || t === 'Plan' || t === 'TodoList') {
          // not evidence of behavior
        } else if (t === 'ContextCompaction') {
          // the agent ran out of context and compacted: a sign of thrashing when it happens again and again
          fromEvents.push({ kind: 'meta', name: 'compaction', ts: l.timestamp });
        } else if (t) {
          const { type, id, content, ...rest } = it;
          const out = it.aggregated_output ?? it.output ?? textOf(content) ?? '';
          let input = '';
          try { input = JSON.stringify(rest).slice(0, 600); } catch {}
          fromEvents.push({ kind: 'tool', name: t, input, output: String(out || ''), isError: it.status === 'failed', exitCode: null });
        }
      } else if (p.type === 'user_message' && typeof p.message === 'string') {
        fromEvents.push({ kind: 'user', text: p.message, human: !isFP(p.message), fromFuckPilot: isFP(p.message) });
      } else if (p.type === 'agent_message' && typeof p.message === 'string') {
        fromEvents.push({ kind: 'assistant', text: p.message });
      } else if (p.type === 'exec_command_end') {
        const cmd = Array.isArray(p.command) ? p.command.join(' ') : p.command;
        const out = p.aggregated_output ?? [p.stdout, p.stderr].filter(Boolean).join('\n');
        fromEvents.push({ kind: 'tool', name: 'shell', input: String(cmd ?? ''), output: String(out ?? ''), exitCode: p.exit_code ?? null, isError: (p.exit_code ?? 0) !== 0 });
      } else if (p.type === 'patch_apply_end') {
        fromEvents.push({ kind: 'tool', name: 'apply_patch', input: Object.keys(p.changes || {}).join(', '), output: [p.stdout, p.stderr].filter(Boolean).join('\n'), isError: p.success === false, exitCode: null });
      }
    } else if (l.type === 'response_item') {
      if (p.type === 'message') {
        const text = textOf(p.content);
        if (!text.trim()) continue;
        if (p.role === 'assistant') fromResponses.push({ kind: 'assistant', text });
        else if (p.role === 'user') {
          // harness-injected context (AGENTS.md, environment) is wrapped in tags
          if (/^\s*<(environment_context|user_instructions|INSTRUCTIONS)/i.test(text) || /AGENTS\.md/.test(text.slice(0, 200))) continue;
          fromResponses.push({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text) });
        }
      } else if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') {
        let input = p.arguments ?? p.input ?? p.action?.command ?? '';
        if (typeof input === 'string') {
          try { input = summarizeInput(JSON.parse(input)); } catch {}
        } else input = summarizeInput(input);
        const it = { kind: 'tool', name: p.name || p.type, input: String(input), output: '', isError: false, exitCode: null };
        if (p.call_id) respTools.set(p.call_id, it);
        fromResponses.push(it);
      } else if (p.type === 'function_call_output' || p.type === 'custom_tool_call_output') {
        const it = respTools.get(p.call_id);
        if (!it) continue;
        let out = p.output;
        if (out && typeof out === 'object' && !Array.isArray(out)) out = out.content ?? JSON.stringify(out);
        out = typeof out === 'string' ? out : textOf(out);
        it.output = out;
        const m = /exit(?:\s|_)?code[:\s"]+(-?\d+)/i.exec(out);
        if (m) { it.exitCode = Number(m[1]); it.isError = it.exitCode !== 0; }
      }
    }
  }
  const hasEventDialog = fromEvents.some((i) => i.kind === 'user') && fromEvents.some((i) => i.kind === 'assistant');
  return { items: hasEventDialog ? fromEvents : fromResponses.length ? fromResponses : fromEvents, model, originator };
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
      const text = textOf(s.content);
      if (text.trim()) items.push({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text) });
      continue;
    }
    if (src === 'SYSTEM' || type === 'SYSTEM_MESSAGE') {
      const fp = findFP(s);
      if (fp) pushFP(items, fp);
      continue;
    }
    if (type === 'PLANNER_RESPONSE') {
      if (s.model) model = s.model;
      const text = textOf(s.content);
      if (text.trim()) items.push({ kind: 'assistant', text });
      for (const tc of s.tool_calls || []) {
        const it = { kind: 'tool', name: tc.name, input: summarizeInput(tc.args), output: '', isError: false, exitCode: null };
        items.push(it);
        pending.push(it);
      }
      continue;
    }
    if (src === 'MODEL' && type === 'GENERIC') {
      const it = pending.shift();
      const out = textOf(s.content) + (s.error ? `\nERROR: ${s.error}` : '');
      if (it) {
        it.output = out;
        it.isError = s.status === 'ERROR' || !!s.error;
        const m = /\bexit(?:ed)?(?:\s+with)?\s+(?:code|status)[:\s]+(-?\d+)/i.exec(out);
        if (m) { it.exitCode = Number(m[1]); if (it.exitCode !== 0) it.isError = true; }
      }
    }
  }
  return { items, model };
}

export function parseTranscript(adapter, file) {
  const lines = readJSONLTail(file);
  if (adapter === 'claude-code' || adapter === 'cursor') return parseClaudeCode(lines);
  if (adapter === 'codex') return parseCodex(lines);
  if (adapter === 'antigravity') return parseAntigravity(lines);
  if (adapter === 'gemini-cli') {
    const cc = parseClaudeCode(lines);
    if (cc.items.length > 0) return cc;
    if (lines.length === 1 && Array.isArray(lines[0]?.messages)) {
      const items = [];
      let model = null;
      for (const m of lines[0].messages) {
        if (!m || typeof m !== 'object') continue;
        if (m.model) model = m.model;
        const text = textOf(m.content ?? m.text);
        if (!text.trim()) continue;
        if (m.type === 'user' || m.role === 'user') items.push({ kind: 'user', text, human: !isFP(text), fromFuckPilot: isFP(text) });
        else if (m.type === 'gemini' || m.type === 'model' || m.role === 'model' || m.role === 'assistant') items.push({ kind: 'assistant', text });
      }
      return { items, model };
    }
    return { items: [], model: null };
  }
  return { items: [], model: null };
}
