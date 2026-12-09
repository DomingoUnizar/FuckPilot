// The brain: agent turn in, roast (or silence) out. Used by hooks, the daemon and the CLI.
import path from 'node:path';
import { loadConfig, getApiKey } from './config.mjs';
import { parseTranscript } from './transcripts.mjs';
import { buildEvidence, renderCaseFile } from './evidence.mjs';
import { judge } from './judge.mjs';
import { composeMessage, chromeLanguage } from './prompt.mjs';
import { checkGuards, reserveCall, settleCall } from './guard.mjs';
import { updateState, appendRecord, readRecords, agentKey } from './store.mjs';
import { ADAPTER_NAMES, CRIMES, codexAgentName } from './catalog.mjs';
import { sha1, newId, oneLine, appendLog, localDate } from './util.mjs';
import { fpPaths } from './paths.mjs';

export function sessionKeyOf(adapter, sessionId) {
  return `${adapter}:${sessionId || 'default'}`;
}

function rapSheetFor(agentName, model, adapter, sessionId) {
  // past crimes only: this conversation's own roasts are already in the chase context
  const records = readRecords({
    filter: (r) => r.verdict === 'roast' && r.source !== 'preview' && (r.adapter === adapter || r.agentName === agentName) && !(sessionId && r.sessionId === sessionId),
  });
  // prefer the same model, then the same agent
  const sameModel = records.filter((r) => model && r.model === model);
  const pool = sameModel.length >= 3 ? sameModel : records;
  return pool.slice(-6).map((r) => ({
    date: localDate(r.ts),
    project: r.cwd ? path.basename(r.cwd) : '',
    crimes: (r.crimes || []).map((c) => CRIMES[c]?.zh || c).join('+'),
    summary: r.summary || r.evidence || oneLine(r.roast, 80),
  }));
}

/**
 * @param {object} evt
 * @param {string} evt.adapter
 * @param {string} evt.sessionId
 * @param {string} [evt.transcriptPath]
 * @param {Array}  [evt.items] already-normalized transcript (web adapters)
 * @param {string} [evt.lastAssistantMessage]
 * @param {string} [evt.lastUserInput]
 * @param {boolean} [evt.continuation] the agent is still going because a Stop hook pushed it
 * @param {boolean} [evt.forced] user pressed the roast-now hotkey
 * @param {string} [evt.trigger] 'stop' | 'loop' | 'hotkey' | 'web'
 */
export async function handleTurn(evt, { fetchImpl, timeoutMs } = {}) {
  const started = Date.now();
  const config = loadConfig();
  const adapter = evt.adapter;
  if (!config.enabled) return { action: 'pass', reason: 'disabled' };
  if (config.adapters[adapter] === false) return { action: 'pass', reason: 'adapter_disabled' };
  const { key: apiKey } = getApiKey();
  if (!apiKey) return { action: 'pass', reason: 'no_key' };

  const parsed = evt.items ? { items: evt.items, model: evt.model || null } : parseTranscript(adapter, evt.transcriptPath);
  const model = evt.model || parsed.model || '';
  const agentName = evt.agentName || (adapter === 'codex' && parsed.originator ? codexAgentName(parsed.originator) : ADAPTER_NAMES[adapter] || adapter);
  const ev = buildEvidence({ items: parsed.items, lastAssistantMessage: evt.lastAssistantMessage, lastUserInput: evt.lastUserInput });
  if (!ev.finalMessage && ev.actions.length === 0) return { action: 'pass', reason: 'empty_turn' };

  const sessionKey = sessionKeyOf(adapter, evt.sessionId);
  const forced = !!evt.forced;
  const continuation = !!evt.continuation;
  if (!forced && !continuation && config.judgeMode === 'suspicious' && ev.signals.length === 0 && evt.trigger !== 'loop') {
    touchSession(sessionKey, evt, { model, agentName });
    return { action: 'pass', reason: 'no_signals' };
  }

  const dedupeKey = forced
    ? null
    : sha1([sessionKey, evt.turnId || '', evt.trigger || 'stop', ev.finalMessage, ev.actions.length, ev.request.slice(0, 200)].join('|'));

  const gate = updateState((state) => {
    const s = (state.sessions[sessionKey] ||= {});
    Object.assign(s, sessionMeta(evt, { model, agentName }));
    const g = checkGuards({ state, sessionKey, dedupeKey, config, continuation, forced });
    if (g.ok) reserveCall(state, { sessionKey, dedupeKey });
    else state.counters[g.reason] = (state.counters[g.reason] || 0) + 1;
    return g;
  });
  if (!gate.ok) return { action: 'pass', reason: gate.reason };

  const chain = gate.chain;
  const fireLevel = Math.min(5, config.fireLevel + (chain > 0 ? chain : 0));
  const agentLabel = `${agentName}${model ? `（模型 ${model}）` : ''}`;
  const caseFile = renderCaseFile(ev, {
    agentLabel,
    cwd: evt.cwd,
    rapSheet: rapSheetFor(agentName, model, adapter, evt.sessionId),
    chase: chain,
    forced,
    platform: evt.platform || '',
  });

  let verdict;
  try {
    verdict = await judge({ config, apiKey, caseFile, fireLevel, forced, fetchImpl, timeoutMs });
  } catch (err) {
    appendLog(fpPaths().hookLog, `judge failed for ${sessionKey}: ${err.message}`);
    updateState((state) => {
      state.counters.judge_error = (state.counters.judge_error || 0) + 1;
      state.counters.lastError = { at: Date.now(), message: String(err.message).slice(0, 300), status: err.status || 0 };
    });
    return { action: 'pass', reason: 'judge_error', error: err.message };
  }

  const roastIt = verdict.verdict === 'roast' && (forced || chain > 0 || verdict.severity >= config.minSeverity);
  const lang = chromeLanguage(config, ev.request || ev.finalMessage);
  const message = roastIt
    ? composeMessage({ roast: verdict.roast, demand: verdict.demand, crimes: verdict.crimes, fireLevel, chase: chain, lang })
    : '';

  const record = {
    id: newId('r'),
    ts: Date.now(),
    adapter,
    agentName,
    model,
    sessionId: evt.sessionId || '',
    cwd: evt.cwd || '',
    platform: evt.platform || '',
    trigger: evt.trigger || 'stop',
    source: forced ? 'hotkey' : 'auto',
    verdict: roastIt ? 'roast' : 'pass',
    judgeVerdict: verdict.verdict,
    severity: verdict.severity,
    crimes: roastIt ? verdict.crimes : [],
    roast: roastIt ? verdict.roast : '',
    demand: roastIt ? verdict.demand : '',
    message,
    evidence: verdict.evidence,
    summary: verdict.summary,
    chase: chain,
    fireLevel,
    persona: config.persona,
    language: config.language,
    request: oneLine(ev.request, 300),
    claim: oneLine(ev.finalMessage, 300),
    signals: ev.signals.map((s) => s.id),
    actions: ev.actions.length,
    usage: verdict.usage ? { in: verdict.usage.prompt_tokens || 0, out: verdict.usage.completion_tokens || 0 } : null,
    costUSD: verdict.costUSD,
    latencyMs: Date.now() - started,
    delivered: null,
  };

  updateState((state) => {
    settleCall(state, { sessionKey, verdict: record.verdict, chain, usage: verdict.usage, costUSD: verdict.costUSD });
  });
  appendRecord(record);

  if (!roastIt) return { action: 'pass', reason: verdict.verdict === 'roast' ? 'below_min_severity' : 'judge_pass', record };
  return { action: 'roast', message, record };
}

function sessionMeta(evt, { model, agentName }) {
  const meta = { lastSeen: Date.now(), adapter: evt.adapter, agentName };
  if (model) meta.model = model;
  if (evt.cwd) meta.cwd = evt.cwd;
  if (evt.transcriptPath) meta.transcriptPath = evt.transcriptPath;
  if (evt.sessionId) meta.sessionId = evt.sessionId;
  if (evt.platform) meta.platform = evt.platform;
  if (evt.title) meta.title = String(evt.title).slice(0, 120);
  return meta;
}

export function touchSession(sessionKey, evt, extra = {}) {
  try {
    updateState((state) => {
      const s = (state.sessions[sessionKey] ||= {});
      Object.assign(s, sessionMeta(evt, extra));
    });
  } catch {}
}

// --- hotkey queue -------------------------------------------------------------

export function enqueue(sessionKey, item) {
  return updateState((state) => {
    const q = (state.queue[sessionKey] ||= []);
    q.push({ id: item.id || newId('q'), text: item.text, recordId: item.recordId || null, createdAt: Date.now() });
    if (q.length > 3) q.splice(0, q.length - 3);
    return q.length;
  });
}

export function takeQueued(sessionKey) {
  return updateState((state) => {
    const q = state.queue[sessionKey];
    if (!q || q.length === 0) return null;
    const fresh = q.filter((x) => Date.now() - x.createdAt < 6 * 3600e3);
    delete state.queue[sessionKey];
    if (!fresh.length) return null;
    return fresh;
  });
}

export function hasQueued(state, sessionKey) {
  return !!(state.queue[sessionKey] && state.queue[sessionKey].length);
}

/** Most recently active session, for the roast-now hotkey. */
export function latestSession(state, { maxAgeMs = 3 * 3600e3 } = {}) {
  const now = Date.now();
  let best = null;
  for (const [key, s] of Object.entries(state.sessions)) {
    if (!s.lastSeen || now - s.lastSeen > maxAgeMs) continue;
    if (!best || s.lastSeen > best.s.lastSeen) best = { key, s };
  }
  return best;
}

export { agentKey };
