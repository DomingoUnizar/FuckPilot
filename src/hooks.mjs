// Entry point for agent hooks: `fuckpilot hook <adapter>` with the hook payload on stdin.
// Contract with every agent: always exit 0, never print anything but the agent's hook JSON,
// report failures locally without leaking them into the host's JSON stream.
import fs from 'node:fs';
import path from 'node:path';
import { getHookAdapter, HOOK_ADAPTERS } from './adapters/index.mjs';
import { readStdin } from './adapters/common.mjs';
import { randomUUID } from 'node:crypto';
import { changeDelivery, transition, receiptBaseline, reconcileDeliveries, circuitOpen } from './delivery.mjs';
import { readState, updateState } from './store.mjs';
import { fpPaths } from './paths.mjs';
import { appendLog, sha1, sessionKeyOf } from './util.mjs';
import { actionKey } from './heuristics.mjs';
import { chrome, crimeList } from './lang.mjs';
import { normalizeUiLocale, resolveUiLocale } from './i18n/index.mjs';
import { createCliT } from './i18n/cli.mjs';
import { reviveDaemon } from './revive.mjs';
import { loadConfig } from './config.mjs';
import { optedOut } from './privacy.mjs';
import { ADAPTER_NAMES } from './catalog.mjs';
import { observeUserBehavior } from './voice.mjs';
import { FP_MARK, summarizeInput, toolResult } from './transcripts.mjs';
import { rememberCursorEvent } from './cursor-record.mjs';
import { strictHoldMessage } from './review.mjs';

const WATCHDOG_MS = 110000;
const FAILURE_RE = /(\bFAIL(ED)?\b|\d+ failed|Error:|Traceback \(most recent call last\)|SyntaxError|TypeError|ReferenceError|Cannot find module|ModuleNotFoundError|command not found|is not recognized as|[Ee]xit code:? [1-9]|npm ERR!|error TS\d+|panicked at|BUILD FAILED)/;

function neutral(adapterId, hookEvent) {
  if (adapterId === 'codex' && hookEvent === 'Stop') return '{}';
  if (adapterId === 'antigravity' || adapterId === 'cursor' || adapterId === 'gemini-cli' || adapterId === 'orca') return '{}';
  return '';
}

/** The one-line notice the agent app shows the user, in the user's language. */
function statusLine(adapter, record) {
  const lang = record?.lang || resolveUiLocale(loadConfig());
  const crimes = crimeList(record?.crimes || [], lang, 3);
  const ui = normalizeUiLocale(lang);
  return ui ? createCliT(ui)('hookStatusRoasted', { agent: adapter.name, crimes }) : chrome(lang).roasted(adapter.name, crimes);
}

function deliveredLine(lang) {
  const resolved = lang || resolveUiLocale(loadConfig());
  const ui = normalizeUiLocale(resolved);
  return ui ? createCliT(ui)('hookStatusDelivered') : chrome(resolved).delivered;
}

function hotkeyIntroLine(lang) {
  const resolved = lang || resolveUiLocale(loadConfig());
  const ui = normalizeUiLocale(resolved);
  return ui ? createCliT(ui)('hookHotkeyIntro') : chrome(resolved).hotkeyIntro;
}

// Hosts that show a hook's systemMessage to the user (and not to the model).
const STATUS_HOSTS = new Set(['claude-code', 'codex', 'gemini-cli']);

/**
 * The first roast in each agent says what FuckPilot is and how to stop it. Where the host has a
 * user-only status line the notice goes there, so the roasted agent is not handed a recipe for
 * silencing FuckPilot; elsewhere it rides at the end of the roast text.
 */
async function introduce(adapter, lang, text, status) {
  const { claimFirstNotice, firstNoticeLine } = await import('./mute.mjs');
  if (!claimFirstNotice(adapter.id)) return { text, status };
  const line = firstNoticeLine(adapter.id, lang);
  return STATUS_HOSTS.has(adapter.id) ? { text, status: `${status}\n${line}` } : { text: `${text}\n\n${line}`, status };
}

/** The user typed "fuckpilot shut up" / "/fp off" (or "/fp on"): flip the switch, tell them, keep the agent out of it. */
async function controlReply(adapter, evt, sessionKey, control, log) {
  const { setMute, muteMessage } = await import('./mute.mjs');
  setMute({ ...control, adapterId: adapter.id, sessionKey });
  log(`user ${control.action} (${control.scope}) from chat`);
  const message = muteMessage({ ...control, adapterId: adapter.id, sessionKey, lang: control.lang });
  return commandReply(adapter, evt, message);
}

function commandReply(adapter, evt, message) {
  // Claude Code and Codex drop a blocked prompt before the model sees it and show the reason to the user
  if (adapter.id === 'claude-code' || adapter.id === 'codex') return JSON.stringify({ decision: 'block', reason: message });
  if (adapter.id === 'cursor') return JSON.stringify({ continue: false, user_message: message });
  if (adapter.id === 'gemini-cli') return JSON.stringify({ decision: 'block', reason: message, systemMessage: message });
  if (adapter.id === 'antigravity') {
    if (evt.hookEvent === 'Stop') return neutral(adapter.id, evt.hookEvent);
    return JSON.stringify({ decision: 'deny', reason: message, systemMessage: message });
  }
  return neutral(adapter.id, evt.hookEvent);
}

/** The user typed "fuckpilot veto" / "/fp 否决": veto the latest (or named) verdict in this session. */
async function vetoReply(adapter, evt, sessionKey, cmd, log) {
  const { vetoVerdict, findLatestRecord, vetoMessage } = await import('./override.mjs');
  const target = cmd.recordId ? { id: cmd.recordId } : findLatestRecord({ sessionKey });
  const result = target ? vetoVerdict({ recordId: target.id, source: 'chat', sessionKey }) : { ok: false, code: 'record_not_found' };
  log(`user veto from chat: ${result.ok ? result.outcome : result.code}`);
  return commandReply(adapter, evt, vetoMessage(result));
}

function keepDaemonAlive(log) {
  try {
    const r = reviveDaemon();
    if (r.started) log(`daemon was down; restarted it (pid ${r.pid})`);
  } catch (err) {
    log('daemon_revive_failed');
  }
}

export async function runHook(adapterId) {
  const log = (m) => appendLog(fpPaths().hookLog, `[${adapterId}] ${m}`);
  let adapter;
  try {
    adapter = getHookAdapter(adapterId);
  } catch (err) {
    log(err.message);
    return finish('');
  }
  let evt;
  let outgoing = [];
  let hookEvent = 'Stop';
  const fail = code => {
    log(code);
    if (!evt?.sessionId) return;
    // Fail this hook's outgoing records (claimed ones under their attempt guard, unclaimed ones as never sent).
    // Judge or hook trouble with nothing outgoing is not a delivery failure and never charges the breaker.
    if (outgoing.length) updateState(state => {
      for (const q of outgoing) if (q.recordId) transition(state, q.recordId, 'failed', { attempt: q.attempt, code });
    });
  };
  const watchdog = setTimeout(() => {
    fail('hook_timeout');
    finish(neutral(adapterId, hookEvent));
  }, WATCHDOG_MS);
  watchdog.unref();

  try {
    const raw = await readStdin();
    if (process.env.FUCKPILOT_DEBUG_DIR) dumpPayload(adapterId, raw);
    if (!raw.trim()) return finish(neutral(adapterId, hookEvent));
    const input = JSON.parse(raw);
    evt = adapter.parseHookInput(input);
    hookEvent = evt.hookEvent;
    const response = await dispatch(adapter, evt, log);
    clearTimeout(watchdog);
    if (!response?.entries) return finish(response ?? neutral(adapterId, hookEvent));
    outgoing = response.entries;
    const cfg = loadConfig();
    if (!cfg.enabled || cfg.adapters[adapterId] === false || optedOut(evt.cwd)) {
      fail('queue_cancelled');
      return finish(neutral(adapterId, hookEvent));
    }
    const key = adapterId + ':' + (evt.sessionId || 'default');
    const allowed = updateState(state => {
      const s = state.sessions[key];
      if (!s || s.protocolStopped || s.blocks?.length || circuitOpen(s)) return false;
      for (const q of outgoing) {
        if (q.attempt) continue; // already claimed by drainQueue
        const attempt = randomUUID();
        if (!transition(state, q.recordId, 'sending', { key, via: 'hook', attempt,
          receipt: receiptBaseline(adapterId, evt.transcriptPath, q.text) })) return false;
        q.attempt = attempt;
      }
      return true;
    });
    if (!allowed) {
      fail('queue_cancelled');
      return finish(neutral(adapterId, hookEvent));
    }
    return finish(response.text, err => {
      if (err) return fail('hook_output');
      for (const q of outgoing) changeDelivery(q.recordId, 'sent', { attempt: q.attempt });
    });
  } catch (err) {
    clearTimeout(watchdog);
    fail('hook_error');
    return finish(neutral(adapterId, hookEvent));
  }
}

// Test aid only: FUCKPILOT_DEBUG_DIR=<dir> keeps a copy of every hook payload.
function dumpPayload(adapterId, raw) {
  try {
    const dir = process.env.FUCKPILOT_DEBUG_DIR;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${Date.now()}-${process.pid}-${adapterId}.json`), raw);
  } catch {}
}

/** JSON with every non-ASCII character escaped, so no shell code page on the way back can garble it. */
export function asciiJSON(text) {
  return String(text).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

let finished = false;
function finish(text, onFlush) {
  if (finished) return;
  finished = true;
  let done = false;
  const flush = err => {
    if (done) return;
    done = true;
    try { onFlush?.(err); }
    catch { appendLog(fpPaths().hookLog, 'hook_delivery_persistence_failed'); }
    process.exit(0);
  };
  process.stdout.once('error', flush);
  process.stdout.write(asciiJSON(text), flush);
}

function output(text, result) {
  const entries = result.queued || [{ recordId: result.record.id, text: result.message }];
  return { text, entries: entries.filter(q => q.recordId) };
}

async function dispatch(adapter, evt, log) {
  const sessionKey = sessionKeyOf(adapter.id, evt.sessionId);
  if (evt.hookEvent === 'Stop' || evt.hookEvent === 'UserPromptSubmit') keepDaemonAlive(log);
  // only the user's own prompt is read as a command, never the agent's output
  const legacyStop = adapter.id === 'antigravity' && evt.hookEvent === 'Stop';
  if ((evt.hookEvent === 'UserPromptSubmit' || legacyStop) && !evt.continuation) {
    const text = evt.lastUserInput;
    const commandLike = typeof text === 'string' && !text.includes('\n') && text.length <= 140 && /^\s*\/?(?:fuck\s*pilot|fp)\b/i.test(text);
    if (!legacyStop && commandLike) {
      const veto = (await import('./override.mjs')).parseVetoCommand(text);
      if (veto) return vetoReply(adapter, evt, sessionKey, veto, log);
    }
    if (commandLike) {
      const control = (await import('./mute.mjs')).parseControlCommand(text);
      if (control) return await controlReply(adapter, evt, sessionKey, control, log);
    }
  }
  const cfg = loadConfig();
  if (!cfg.enabled || cfg.adapters[adapter.id] === false || optedOut(evt.cwd)) return neutral(adapter.id, evt.hookEvent);
  reconcileDeliveries({ key: sessionKey });
  if (readState()?.sessions?.[sessionKey]?.muted) return neutral(adapter.id, evt.hookEvent);
  if (adapter.id === 'cursor') {
    try { rememberCursorEvent(evt.raw); } catch { log('cursor_result_not_kept'); }
  }
  const notice = (result) => {
    if (adapter.id === 'cursor' && evt.hookEvent === 'Stop') return adapter.stopOutput(result);
    if (result.notify && ['claude-code', 'codex', 'gemini-cli'].includes(adapter.id)) {
      return JSON.stringify({ systemMessage: 'FuckPilot · ' + result.guidance });
    }
    return neutral(adapter.id, evt.hookEvent);
  };

  if (evt.hookEvent === 'StopFailure') {
    if (evt.runtime) {
      const { handleTurn } = await import('./engine.mjs');
      await handleTurn({ ...evt, items: [evt.runtime], lastAssistantMessage: '', trigger: 'stop_failure' });
    }
    return neutral(adapter.id, evt.hookEvent);
  }

  if (evt.hookEvent === 'Stop') {
    if (adapter.shouldJudgeStop && !adapter.shouldJudgeStop(evt)) return adapter.stopOutput({ action: 'pass' });
    const { handleTurn } = await import('./engine.mjs');
    const result = await handleTurn({ ...evt, trigger: 'stop' }, { queueMode: 'prefer' });
    log(`stop: ${result.action}${result.reason ? ` (${result.reason})` : ''}`);
    // strict acceptance and the judge could not look (an outage, or a rate-limit pause): hold the hand-back once,
    // never on the agent's continuation so an outage cannot loop it, and ask for what it actually ran. Not a
    // roast: nothing here is its fault. This comes before the blocker notice, which a rate limit also carries.
    if (result.reviewed === false && result.strict && !evt.continuation) {
      const held = adapter.stopOutput({ action: 'roast', message: strictHoldMessage(result.kind, result.lang), statusLine: 'FuckPilot · ' + result.guidance });
      if (held) return held;
    }
    if (result.blocker) return notice(result);
    // a retraction, a note or "going quiet" is for the user; it must not push the agent into more work
    if (result.notify && result.action !== 'roast') return notice(result);
    if (result.queued) {
      const lang = result.queued.at(-1).lang;
      const shown = await introduce(adapter, lang, result.message, deliveredLine(lang));
      return output(adapter.stopOutput({ ...result, message: shown.text, statusLine: shown.status }), result);
    }
    if (result.action === 'roast') {
      const shown = await introduce(adapter, result.record.lang, result.message, statusLine(adapter, result.record));
      return output(adapter.stopOutput({ ...result, message: shown.text, statusLine: shown.status }), result);
    }
    return adapter.stopOutput(result);
  }

  if (evt.hookEvent === 'UserPromptSubmit') {
    const queued = adapter.midTurnOutput && adapter.deliversQueuedOnPrompt !== false ? await takeQueuedFor(sessionKey, evt) : null;
    // a new human turn: start counting repeated actions from zero
    if (!evt.continuation && !evt.lastUserInput?.includes(FP_MARK)) {
      await touch(sessionKey, evt, { lastPromptAt: Date.now(), turnActions: {}, recentTools: [] }, true);
    }
    if (cfg.voiceEvolution === true && evt.lastUserInput) {
      const promptHash = sha1(String(evt.lastUserInput).trim());
      const obsCtx = updateState((state) => {
        const s = (state.sessions[sessionKey] ||= {});
        if (s.lastObservedPromptHash === promptHash) return null;
        s.lastObservedPromptHash = promptHash;
        return {
          previousCrimes: s.lastTurnCrimes || [],
          previousSignals: s.lastTurnSignals || [],
          turnsInSession: (s.turnCount || 0) + 1,
        };
      });
      if (obsCtx) {
        const agentName = evt.agentName || ADAPTER_NAMES[adapter.id] || adapter.name || adapter.id;
        observeUserBehavior({
          prompt: evt.lastUserInput,
          adapter: adapter.id,
          agentName,
          previousCrimes: obsCtx.previousCrimes,
          previousSignals: obsCtx.previousSignals,
          turnsInSession: obsCtx.turnsInSession,
          config: cfg,
        });
      }
    }
    if (queued?.blocker) return notice(queued);
    if (queued && adapter.midTurnOutput) {
      log(`deliver queued roast with the next prompt`);
      const shown = await introduce(adapter, queued.lang, `${hotkeyIntroLine(queued.lang)}\n${queued.text}`, deliveredLine(queued.lang));
      return output(adapter.midTurnOutput(shown.text, 'UserPromptSubmit', shown.status), queued);
    }
    return neutral(adapter.id, 'UserPromptSubmit');
  }

  if (['PostToolUse', 'PostToolUseFailure', 'PermissionDenied'].includes(evt.hookEvent)) {
    const loop = await trackTool(sessionKey, evt);
    if (loop?.blocker) return notice((await import('./blockers.mjs')).blockedResult(loop, resolveUiLocale(cfg)));
    if (evt.hookEvent !== 'PostToolUse') return neutral(adapter.id, evt.hookEvent);
    const queued = !adapter.midTurnOutput || adapter.deliversQueuedAfterTools === false ? null : await takeQueuedFor(sessionKey, evt);
    if (queued?.blocker) return notice(queued);
    if (queued && adapter.midTurnOutput) {
      log(`deliver queued roast after a tool call`);
      await touch(sessionKey, evt);
      const shown = await introduce(adapter, queued.lang, queued.text, deliveredLine(queued.lang));
      return output(adapter.midTurnOutput(shown.text, 'PostToolUse', shown.status), queued);
    }
    if (loop && adapter.midTurnOutput && adapter.supportsLoopFeedback !== false) {
      const { handleTurn } = await import('./engine.mjs');
      // the judge reads Chinese case files; the roast itself comes back in the user's language
      const c = chrome('zh-CN');
      const what = loop.kind === 'circles' ? c.circles(loop.count, loop.command) : c.failing(loop.count, loop.command);
      const result = await handleTurn({ ...evt, trigger: 'loop', lastAssistantMessage: c.loopNote(what) });
      log(`loop: ${result.action}${result.reason ? ` (${result.reason})` : ''}`);
      if (result.blocker) return notice(result);
      if (result.action === 'roast') {
        const shown = await introduce(adapter, result.record.lang, result.message, deliveredLine(result.record.lang));
        return output(adapter.midTurnOutput(shown.text, 'PostToolUse', shown.status), result);
      }
    }
    return neutral(adapter.id, 'PostToolUse');
  }

  return neutral(adapter.id, evt.hookEvent);
}

async function touch(sessionKey, evt, extra = {}, newPrompt = false) {
  try {
    updateState((state) => {
      const s = (state.sessions[sessionKey] ||= {});
      if (newPrompt) {
        resetBlockers(s);
        if (evt.turnId) s.blockTurn = evt.turnId;
        if (evt.lastUserInput) {
          s.blockPrompt = sha1(evt.lastUserInput);
          s.pendingPrompt = s.blockPrompt;
        }
        const notes = (state.humanNotes ||= []);
        for (const n of notes) {
          if (n.status !== 'open' || n.sessionKey !== sessionKey || n.kind === 'blocker') continue;
          Object.assign(n, { status: 'resolved', resolvedBy: 'auto', resolution: 'human_replied', resolvedAt: Date.now() });
        }
        if (s.humanHold) delete s.humanHold;
      }
      s.lastSeen = Date.now();
      s.adapter = evt.adapter;
      if (evt.transcriptPath) s.transcriptPath = evt.transcriptPath;
      if (evt.cwd) s.cwd = evt.cwd;
      if (evt.sessionId) s.sessionId = evt.sessionId;
      if (evt.model) s.model = evt.model;
      Object.assign(s, extra);
    });
  } catch { appendLog(fpPaths().hookLog, 'session_update_failed'); }
}

/** Forget live blocker state when a human sends a new turn. */
function resetBlockers(session) {
  delete session.blocks;
  delete session.liveBlocks;
  delete session.blockPrompt;
  delete session.blockTurn;
  delete session.blockHuman;
  delete session.pendingPrompt;
  delete session.lastLiveSsh;
  delete session.githubLogin;
  if (session.lastAction === 'blocked') session.lastAction = 'pass';
}

async function takeQueuedFor(sessionKey, evt) {
  const pending = readState()?.queue?.[sessionKey];
  if (!Array.isArray(pending) || !pending.some((q) => !q.requiresAck)) return null;
  const { handleTurn, hasQueued } = await import('./engine.mjs');
  if (!hasQueued(readState(), sessionKey)) return null;
  const result = await handleTurn({ ...evt, trigger: 'queue' }, { queueMode: 'only' });
  if (result.blocker) return result;
  if (!result.queued) return null;
  return { text: result.message, lang: result.queued.at(-1).lang, queued: result.queued };
}

/** Remember the last few tool results of a session and spot a "same failing command 3x" loop. */
async function trackTool(sessionKey, evt) {
  if (!evt.tool) return null;
  const { checkBlockers, observeTool } = await import('./blockers.mjs');
  const input = evt.tool.input;
  const cmd = typeof input === 'string' ? input : input?.command ?? input?.CommandLine ?? JSON.stringify(input ?? '');
  const action = {
    name: evt.tool.name, input: summarizeInput(input), workdir: input?.workdir ?? input?.cwd, id: evt.raw.tool_use_id,
    ...toolResult(evt.tool.response, {
      name: evt.tool.name, isError: evt.hookEvent === 'PostToolUseFailure', error: evt.raw.error,
      exitCode: evt.raw.exit_code, status: evt.hookEvent === 'PermissionDenied' ? 'denied' : evt.raw.status,
    }),
  };
  const failed = action.isError || FAILURE_RE.test(action.output.slice(0, 20000));
  const key = sha1(`${evt.tool.name}|${String(cmd).replace(/\s+/g, ' ').trim()}`).slice(0, 16);
  const filePath = typeof input === 'object' ? input?.file_path ?? input?.path ?? input?.Path : null;
  const circleKey = actionKey(evt.tool.name, filePath || String(cmd));
  return updateState((state) => {
    const s = (state.sessions[sessionKey] ||= {});
    s.lastSeen = Date.now();
    s.adapter = evt.adapter;
    if (evt.transcriptPath) s.transcriptPath = evt.transcriptPath;
    if (evt.cwd) s.cwd = evt.cwd;
    if (evt.sessionId) s.sessionId = evt.sessionId;
    const observed = evt.tool.response != null || action.isError ? [observeTool(action, evt.cwd)] : [];
    const decision = checkBlockers(state, sessionKey, observed, { live: true, turnId: evt.turnId });
    if (decision) {
      s.recentTools = [];
      return decision;
    }
    if (evt.hookEvent !== 'PostToolUse') return null;
    s.loopRoasted ||= {};
    const fresh = (k) => Date.now() - (s.loopRoasted[k] || 0) >= 15 * 60e3;

    // 1. the same command failing three times in a row
    const recent = [...(s.recentTools || []), { k: key, f: failed }].slice(-5);
    s.recentTools = recent;
    const tail = recent.slice(-3);
    if (tail.length === 3 && tail.every((t) => t.k === key && t.f) && fresh(key)) {
      s.loopRoasted[key] = Date.now();
      s.recentTools = [];
      return { kind: 'failing', command: String(cmd).replace(/\s+/g, ' ').trim().slice(0, 160), count: 3 };
    }

    // 2. going in circles: the same action (e.g. rereading one file) again and again within one human turn
    const turn = (s.turnActions ||= {});
    turn[circleKey] = (turn[circleKey] || 0) + 1;
    const keys = Object.keys(turn);
    if (keys.length > 200) delete turn[keys[0]];
    const ck = `c:${circleKey}`;
    // only rereads count: editing one file many times or rerunning tests while fixing is normal work
    if (circleKey.startsWith('读取 ') && turn[circleKey] >= CIRCLE_LIMIT && fresh(ck)) {
      s.loopRoasted[ck] = Date.now();
      return { kind: 'circles', command: circleKey.slice(0, 160), count: turn[circleKey] };
    }
    return null;
  });
}

const CIRCLE_LIMIT = 6;

export { HOOK_ADAPTERS };
