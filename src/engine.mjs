// The brain: agent turn in, roast (or silence) out. Used by hooks, the daemon and the CLI.
import path from 'node:path';
import { loadConfig, availableProviders } from './config.mjs';
import { parseTranscript, geminiLastReply } from './transcripts.mjs';
import { cursorEvents } from './cursor-record.mjs';
import { buildEvidence, renderCaseFile } from './evidence.mjs';
import { judge, judgeLocally } from './judge.mjs';
import { composeMessage } from './prompt.mjs';
import { resolveLanguage } from './lang.mjs';
import { resolveSpanish, resolveUiLocale } from './i18n/index.mjs';
import { blockedResult, checkBlockers, githubAuthHint } from './blockers.mjs';
import { optedOut, scrub } from './privacy.mjs';
import { activeJudgeQuota, checkGuards, judgeQuotaKey, pauseJudgeQuota, modelBudget, reserveCall, settleCall } from './guard.mjs';
import { updateState, appendRecord, readRecords, readState, agentKey, isCountedRoast, updateRecord } from './store.mjs';
import { ledgerView, noteDirective, notePass, noteMessage, openBreaker, reconcileSignals, renderSupervisionFacts, retractInSession, retractionMessage, sameMessage } from './supervisor.mjs';
import { circuitOpen, transition, receiptBaseline } from './delivery.mjs';
import { randomUUID } from 'node:crypto';
import { cancelWaitingLocked } from './queue-cancel.mjs';
import { ADAPTER_NAMES, CRIMES, codexAgentName } from './catalog.mjs';
import { sha1, newId, oneLine, appendLog, localDate, sessionKeyOf } from './util.mjs';
import { fpPaths } from './paths.mjs';
import { projectTurnAnger, angerToFireLevel } from './anger.mjs';
import { gateTurn, factsSummary } from './facts.mjs';
import { workedPastBlocker } from './heuristics.mjs';
import {
  observeTurnErosion, renderErosionFacts, commitErosionOutcome, markErosionRetracted, erosionNoticeMessage, compactErosionSummary,
} from './erosion.mjs';
import { FEEDBACK_MAX_AGE_MS } from './adapter-protocol.mjs';
import { markUnreviewed, markReviewed, markNotJudged, failureKind, unreviewedMessage } from './review.mjs';
import { loadVoiceProfile, effectivePatienceForAgent, observeUserBehavior, formatTurnVoiceContext } from './voice.mjs';
import { HUMAN_NOTE_POLICIES, activeHumanHold, reconcileNotesForTurn, resolveBlockerNotes, upsertEscalationNote } from './notes.mjs';

export { sessionKeyOf };

const crimeNames = (r) => (r.crimes || []).map((c) => CRIMES[c]?.zh || c).join('+');
const summaryOf = (r) => r.summary || r.evidence || oneLine(r.roast, 80);
const hhmm = (ts) => {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * The agent's record, in two parts so the judge can never confuse them:
 *  - sessionPrior: roasts already sent in THIS conversation, with clock times: earlier user turns, plus
 *    earlier roasts of this same turn (mid-turn "going in circles" roasts) when this is not a Stop-hook
 *    chase, whose own history is already in the chase context
 *  - rapSheet: roasts from other conversations, with dates
 */
function recordFor({ agentName, model, adapter, sessionId, request, chase = 0 }, now = Date.now()) {
  const records = readRecords({
    // an order FuckPilot took back, or the user vetoed, is not a prior offence
    // only roasts that really reached the agent, and were not taken back, count as prior offences
    filter: (r) => isCountedRoast(r) && (r.adapter === adapter || r.agentName === agentName),
  });
  const mine = (r) => sessionId && r.adapter === adapter && r.sessionId === sessionId;
  const thisTurn = oneLine(request, 300);
  const entry = (where) => (r) => {
    const mins = Math.max(1, Math.round((now - r.ts) / 60000));
    return {
      time: hhmm(r.ts),
      ago: mins < 90 ? `${mins} 分钟前` : `${Math.round(mins / 60)} 小时前`,
      where,
      crimes: crimeNames(r),
      crimeIds: r.crimes || [],
      summary: summaryOf(r),
    };
  };
  const sessionPrior = [
    ...records.filter((r) => mine(r) && r.request !== thisTurn).slice(-4).map(entry('前几轮')),
    ...(chase > 0 ? [] : records.filter((r) => mine(r) && r.request === thisTurn).slice(-3).map(entry('本轮早些时候'))),
  ];
  const others = records.filter((r) => !mine(r));
  // prefer the same model, then the same agent
  const sameModel = others.filter((r) => model && r.model === model);
  const pool = sameModel.length >= 3 ? sameModel : others;
  // "今天 14:02" reads as a callback; a bare date that happens to be today reads like last week
  const when = (ts) => {
    const day = localDate(ts);
    if (day === localDate(now)) return `今天 ${hhmm(ts)}`;
    if (day === localDate(now - 86400e3)) return `昨天 ${hhmm(ts)}`;
    return day;
  };
  const rapSheet = pool.slice(-6).map((r) => ({
    date: when(r.ts),
    project: r.cwd ? path.basename(r.cwd) : '',
    crimes: crimeNames(r),
    crimeIds: r.crimes || [],
    summary: summaryOf(r),
  }));
  // only a repeat inside the same conversation doubles the output; older crimes are callbacks
  const priorCrimes = [...new Set(sessionPrior.flatMap((r) => r.crimeIds))];
  return { sessionPrior, rapSheet, priorCrimes };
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
export async function handleTurn(evt, { fetchImpl, timeoutMs, queueMode = 'ignore' } = {}) {
  const started = Date.now();
  const config = loadConfig();
  const adapter = evt.adapter;
  if (!config.enabled) return { action: 'pass', reason: 'disabled' };
  if (config.adapters[adapter] === false) return { action: 'pass', reason: 'adapter_disabled' };
  // a `.fuckpilot-off` file in the project (or above it): nothing from it is ever read or sent
  if (evt.cwd && optedOut(evt.cwd)) return { action: 'pass', reason: 'opted_out' };

  const parsed = evt.items ? { items: evt.items, model: evt.model || null }
    : parseTranscript(adapter, evt.transcriptPath, adapter === 'cursor' ? { events: cursorEvents(evt.sessionId), turn: evt.turn } : undefined);
  const model = evt.model || parsed.model || '';
  const agentName = evt.agentName || (adapter === 'codex' && parsed.originator ? codexAgentName(parsed.originator) : ADAPTER_NAMES[adapter] || adapter);
  const initialVoiceProfile = loadVoiceProfile();
  const ev = buildEvidence({
    items: evt.runtime && !evt.items ? [...parsed.items, evt.runtime] : parsed.items,
    cwd: evt.cwd,
    lastAssistantMessage: adapter === 'gemini-cli' ? geminiLastReply(parsed.items, evt.lastAssistantMessage) : evt.lastAssistantMessage,
    lastUserInput: evt.lastUserInput,
    stubbornDetector: config.stubbornDetector,
    triggers: initialVoiceProfile?.evolution?.triggers,
    // web chats never run tools; a loop check is judged while the agent is still working
    toolHost: !/-web$/.test(adapter),
    inProgress: evt.trigger === 'loop',
  });
  const sessionKey = sessionKeyOf(adapter, evt.sessionId);
  const protocolId = evt.protocolV1 && evt.turnId ? sha1(JSON.stringify(['adapter-v1', sessionKey, evt.turnId])) : null;
  const locale = resolveUiLocale(config);
  const preflight = updateState((state) => {
    // every hand-back starts unjudged; only a judge verdict or the local clean pass marks it reviewed. Any early
    // exit below (no key, a gate, a blocker, a pause) leaves it unjudged, never the previous hand-back's result.
    if ((evt.trigger || 'stop') === 'stop') markNotJudged(state.sessions[sessionKey] ||= {});
    const existing = state.sessions[sessionKey];
    if (existing?.protocolStopped) return { action: 'pass', reason: 'session_stopped' };
    // a user pause beats everything, the roast-now hotkey included: no judging, nothing queued goes out
    if (existing?.muted) {
      cancelWaitingLocked(state, sessionKey);
      return { action: 'pass', reason: 'session_paused' };
    }
    // A replay of an old turn must not clear a newer execution blocker.
    if (protocolId && state.dedupe.includes(protocolId)) return { action: 'pass', reason: 'duplicate' };
    let decision = checkBlockers(state, sessionKey, ev.observations, {
      prompt: ev.request, turnId: evt.turnId, humanId: ev.humanId, continuation: evt.continuation,
    });
    const session = state.sessions[sessionKey];
    if (!session.adapter || decision || evt.hookEvent === 'Stop') Object.assign(session, sessionMeta(evt, { model, agentName }));
    // it hit the obstacle and kept going (a later edit or passing check): that is not a stop to explain away
    if (decision && workedPastBlocker(decision.blocker, ev.actions)) {
      delete session.blocks;
      if (session.lastAction === 'blocked') session.lastAction = 'pass';
      resolveBlockerNotes(state, sessionKey, 'cleared');
      decision = null;
    }
    if (decision) {
      return blockedResult(decision, locale);
    }
    // "Notes for my human" hold: an agent asked for help, or FuckPilot already gave up pushing on this
    // human turn. Do not judge, nudge or roast; wait for the human (or their checkbox).
    reconcileNotesForTurn(state, sessionKey, ev.facts?.supervision?.humanAnchor);
    const hold = activeHumanHold(state, sessionKey);
    // The retired breaker already answers "supervision_breaker" quietly on later stops; its note is
    // bookkeeping for the human, not a separate short-circuit. Agent asks and rework escalations do hold.
    if (hold && hold.rule !== 'awaiting_human' && !evt.forced) {
      if (queueMode !== 'ignore' && state.queue[sessionKey]?.some((item) => item.manual)) {
        const queued = drainQueue(state, sessionKey, 'hook');
        if (queued) return { action: 'roast', queued, message: queued.map((q) => q.text).join('\n\n') };
      }
      return { action: 'pass', reason: 'waiting_for_human', noteId: hold.id };
    }
    if (circuitOpen(session)) return { action: 'pass', reason: 'delivery_paused' };
    if (queueMode !== 'ignore') {
      if (evt.transcriptPath) session.transcriptPath = evt.transcriptPath;
      const queued = drainQueue(state, sessionKey, 'hook');
      if (queued) return { action: 'roast', queued, message: queued.map((q) => q.text).join('\n\n') };
      if (queueMode === 'only') return { action: 'pass', reason: 'empty_queue' };
    }
    if (session.liveBlocks || session.githubLogin !== undefined) {
      const hint = githubAuthHint([...ev.observations, ...Object.values(session.liveBlocks || {}), { githubLogin: session.githubLogin }]);
      if (hint) ev.signals = [...ev.signals.filter((s) => s.id !== hint.id), hint];
    }
    return null;
  });
  if (preflight) return preflight;

  // Facts first, once. ev.facts is the turn's single facts object: the tool-event ledger and, inside it, the
  // supervisor's transcript analysis (who drove each change, which failures predate the agent, roasts since
  // the human last spoke). One gate decides, before any model call, whether there is anything to judge.
  const facts = ev.facts.supervision;
  ev.signals = reconcileSignals(ev.signals, facts, ev.request);
  const lang0 = () => resolveLanguage(config, { request: ev.request, earlier: ev.earlier, final: ev.finalMessage });
  const gated = updateState((state) => {
    const s = (state.sessions[sessionKey] ||= {});
    const hold = !evt.forced ? activeHumanHold(state, sessionKey) : null;
    if (hold && hold.rule !== 'awaiting_human') {
      Object.assign(s, sessionMeta(evt, { model, agentName }));
      return { action: 'pass', reason: 'waiting_for_human', noteId: hold.id };
    }
    const g = gateTurn({ facts: ev.facts, session: s, config, forced: !!evt.forced, trigger: evt.trigger, signals: ev.signals });
    if (!g) return null;
    if (g.source === 'facts') {
      // a relay, an answer, a plan or a reply to a roast with nothing open: a clean turn, no model call.
      // A stopped or blocked session is answered by the guards below, with their own result.
      if (s.protocolStopped || s.blocks?.length) return null;
      state.counters.non_execution_pass = (state.counters.non_execution_pass || 0) + 1;
      Object.assign(s, sessionMeta(evt, { model, agentName }));
      notePass(s, facts);
      if (s.lastAction === 'roast') { s.lastAction = 'pass'; s.chain = 0; }
      return { action: 'pass', reason: g.reason, segment: g.kind, facts: factsSummary(ev.facts) };
    }
    if (!g.open) return { action: 'pass', reason: g.reason };
    openBreaker(s, facts.humanAnchor, g.reason);
    const retracted = retractOrders(s, evt.sessionId, g.retract || [], g.retractTexts || [], g.retractReason || g.reason);
    state.counters[`supervision_${g.reason}`] = (state.counters[`supervision_${g.reason}`] || 0) + 1;
    const esc = g.reason === 'awaiting_human'
      ? upsertEscalationNote(state, sessionKey, s, {
        rule: 'awaiting_human', anchor: facts.humanAnchor, roasts: facts.roastsSinceHuman,
      }, Date.now())
      : null;
    return { action: 'pass', reason: g.reason, retracted, retractReason: g.retractReason || g.reason, notify: true,
      noteId: esc?.note?.id, noteCreated: !!esc?.created,
      guidance: retractionMessage(g.reason, lang0(), { withdrawn: g.reason !== 'awaiting_human' || retracted.length > 0 }) };
  });
  if (gated) {
    markRetracted(gated.retracted, gated.retractReason);
    if (gated.reason === 'fuckpilot_churn' && (gated.retracted?.length || facts.fpInducedChurn?.length)) {
      markErosionRetracted({ cwd: evt.cwd, adapter, files: facts.fpInducedChurn.map((r) => r.file) });
    }
    delete gated.retractReason;
    return gated;
  }
  const providerCandidates = availableProviders(config);
  // No model connected: the local rules stand in. They speak only when the tool record alone proves the
  // claim wrong, and never reach the network or the daily budget (see local-judge.mjs).
  const local = !providerCandidates.length;
  const apiKey = providerCandidates[0]?.apiKey;
  if (!ev.finalMessage && ev.actions.length === 0) return { action: 'pass', reason: 'empty_turn' };
  const literals = providerCandidates.map((candidate) => candidate.apiKey).filter(Boolean);
  let erosion = null;
  const attachErosion = () => {
    if (erosion || !evt.cwd || /-web$/.test(adapter)) return erosion;
    erosion = observeTurnErosion({ ev, facts: ev.facts, evt, literals });
    if (erosion) {
      Object.defineProperty(ev.facts, 'erosion', { enumerable: false, configurable: true, value: erosion });
      if (erosion.finding) ev.facts.findings.push(erosion.finding);
    }
    return erosion;
  };
  if (config.voiceEvolution === true && ev.request && !evt.continuation) {
    const promptHash = sha1(ev.request.trim());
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
      observeUserBehavior({
        prompt: ev.request,
        adapter,
        agentName,
        previousCrimes: obsCtx.previousCrimes,
        previousSignals: obsCtx.previousSignals,
        turnsInSession: obsCtx.turnsInSession,
        config,
      });
    }
  }
  const forced = !!evt.forced;
  const continuation = !!evt.continuation;
  if (!local && !forced && !continuation && config.judgeMode === 'suspicious' && ev.signals.length === 0 && evt.trigger !== 'loop') {
    touchSession(sessionKey, evt, { model, agentName });
    attachErosion();
    if (erosion?.localNotice) {
      commitErosionOutcome({
        workspaceKey: erosion.workspaceKey, adapter, issueId: erosion.issueId,
        intervenedLevel: 'notice', evidenceHash: erosion.evidenceHash, humanAnchor: facts.humanAnchor,
      });
      return {
        action: 'pass', reason: 'no_signals', notify: true,
        guidance: erosionNoticeMessage(erosion.localNotice, lang0()), erosion: compactErosionSummary(erosion),
      };
    }
    return { action: 'pass', reason: 'no_signals' };
  }
  if (
    !local &&
    !forced &&
    !continuation &&
    evt.trigger !== 'loop' &&
    config.judgeMode === 'smart' &&
    ev.signals.every((s) => s.id === 'claims_done') &&
    ev.stubbornness.length === 0 &&
    ev.actions.length > 0 &&
    ev.resolution?.verifiedAndPassed && !ev.facts.verify.uncertain &&
    !ev.facts.findings.some((f) => f.id === 'claimed_unrun_tests' || f.id === 'zero_tests_behind_pass_claim') &&
    // the passing check must have run after the last edit, or it says nothing about the result
    ev.resolution.lastPassVerifyIdx > ev.resolution.lastSuccessEditIdx &&
    !ev.resolution?.hasUnresolvedFailure &&
    ev.efficiency.actions < 15 &&
    ev.efficiency.failed === 0 &&
    !ev.efficiency.repeats.length
  ) {
    updateState((state) => {
      state.counters.smart_clean_pass = (state.counters.smart_clean_pass || 0) + 1;
      const s = (state.sessions[sessionKey] ||= {});
      Object.assign(s, sessionMeta(evt, { model, agentName }));
      // the local rule looked at the record: a green check after the last edit
      markReviewed(s, { by: 'local_clean_pass', verdict: 'pass' });
    });
    attachErosion();
    if (erosion?.localNotice) {
      commitErosionOutcome({
        workspaceKey: erosion.workspaceKey, adapter, issueId: erosion.issueId,
        intervenedLevel: 'notice', evidenceHash: erosion.evidenceHash, humanAnchor: facts.humanAnchor,
      });
      return {
        action: 'pass', reason: 'smart_clean_pass', notify: true,
        guidance: erosionNoticeMessage(erosion.localNotice, lang0()), erosion: compactErosionSummary(erosion),
      };
    }
    return { action: 'pass', reason: 'smart_clean_pass' };
  }

  const dedupeKey = protocolId || (forced ? null
    : sha1([sessionKey, evt.turnId || '', evt.trigger || 'stop', ev.finalMessage, ev.actions.length, ev.request.slice(0, 200)].join('|')));

  const quotaKey = local ? null : judgeQuotaKey(providerCandidates[0], apiKey);
  function missedReview(state, err, result) {
    markUnreviewed(state, sessionKey, { err, adapter, trigger: evt.trigger || 'stop' });
    const kind = failureKind(err);
    const strict = config.unreviewedPolicy === 'strict';
    const lang = lang0();
    return { action: 'pass', ...result, reviewed: false, kind, strict, lang, notify: strict || result.notify !== false,
      guidance: result.guidance || unreviewedMessage(kind, lang, { strict, retried: false }) };
  }
  const gate = updateState((state) => {
    const s = (state.sessions[sessionKey] ||= {});
    if (s.protocolStopped) return { ok: false, reason: 'session_stopped' };
    if (circuitOpen(s)) return { ok: false, reason: 'delivery_paused' };
    if (s.blocks?.length) return { ok: false, blocked: s.blocks.at(-1) };
    const quota = local ? null : activeJudgeQuota(state, quotaKey);
    if (quota) return missedReview(state, { status: 429 }, blockedResult({ blocker: quota, repeat: true }, locale));
    const prevAnger = Number(s.anger) || 0;
    const prevAt = s.angerUpdatedAt || s.lastSeen || 0;
    const elapsedMs = prevAt ? Math.max(0, Date.now() - prevAt) : 0;
    Object.assign(s, sessionMeta(evt, { model, agentName }));
    const g = checkGuards({ state, sessionKey, dedupeKey, config, continuation, forced, local });
    if (g.ok) {
      reserveCall(state, { sessionKey, dedupeKey, local });
      return { ...g, prevAnger, elapsedMs, blockRevision: s.blockRevision || 0 };
    }
    state.counters[g.reason] = (state.counters[g.reason] || 0) + 1;
    if (g.reason?.startsWith('daily_')) return missedReview(state, { code: g.reason }, { reason: g.reason });
    return g;
  });
  if (gate.reviewed === false) return gate;
  if (gate.blocked) return blockedResult({ blocker: gate.blocked, repeat: true }, locale);
  if (!gate.ok) return { action: 'pass', reason: gate.reason };

  attachErosion();
  const budget = modelBudget(config, { reserved: !local });
  const chain = gate.chain;
  const voiceProfile = loadVoiceProfile();
  const patience = effectivePatienceForAgent(voiceProfile, agentName);
  const stubbornCount = ev.stubbornness?.length || 0;
  const agentLabel = `${agentName}${model ? `（模型 ${model}）` : ''}`;
  const history = recordFor({ agentName, model, adapter, sessionId: evt.sessionId, request: ev.request, chase: chain });
  const projectedAnger = config.angerMode === 'progressive'
    ? projectTurnAnger({
        current: gate.prevAnger,
        elapsedMs: gate.elapsedMs,
        chase: chain,
        priorCount: history.sessionPrior.length,
        forced,
        patience,
        stubbornCount,
      })
    : null;
  const fireLevel = config.angerMode === 'progressive'
    ? angerToFireLevel(projectedAnger, { ceiling: config.fireLevel })
    : Math.min(5, config.fireLevel + (chain > 0 ? chain : 0));
  // the roast speaks the user's language (configured, or detected from what they wrote)
  const lang = resolveLanguage(config, { request: ev.request, earlier: ev.earlier, final: ev.finalMessage });
  const slang = (lang === 'es' || lang === 'es-ES' || lang === 'es-419')
    ? resolveSpanish(config, { text: `${ev.request}\n${ev.earlier}\n${ev.finalMessage}` }).slang
    : 'neutral';
  const turnVoiceContext = formatTurnVoiceContext(voiceProfile, agentName);
  const lengthPreference = config.persona === 'personal' && voiceProfile?.evolution?.observedRants > 0
    ? (voiceProfile.evolution.lengthStats?.style || 'medium')
    : 'medium';
  const demandRoast = forced && !ev.signals.some((s) => ['check_auth_route', 'refusal', 'stubborn_permission_excuse'].includes(s.id));
  const caseFile = local ? '' : renderCaseFile(ev, {
    agentLabel,
    project: evt.cwd ? path.basename(String(evt.cwd).replace(/[\\/]+$/, '')) : '',
    projectRoot: evt.cwd ? String(evt.cwd) : '',
    rapSheet: history.rapSheet,
    sessionPrior: history.sessionPrior,
    fireLevel,
    anger: projectedAnger,
    turnVoiceContext,
    chase: chain,
    forced: demandRoast,
    platform: evt.platform || '',
    privacy: { mode: config.privacy, literals },
    supervisionFacts: renderSupervisionFacts(facts, ledgerView(readState().sessions[sessionKey])),
    erosionFacts: renderErosionFacts(erosion, { mode: config.privacy, findingInFacts: !!erosion?.finding, editedFiles: Object.keys(ev.facts.edits || {}) }),
  });

  let verdict;
  const canContinue = () => {
    const state = readState();
    const s = state.sessions[sessionKey];
    return (forced || !activeHumanHold(state, sessionKey)) && !s?.protocolStopped && !circuitOpen(s) && !s?.blocks?.length && (s?.blockRevision || 0) === gate.blockRevision && !activeJudgeQuota(state, quotaKey);
  };
  try {
    const supervision = {
      session: readState().sessions[sessionKey], signals: ev.signals.map((s) => s.id), finalMessage: ev.finalMessage,
      request: `${ev.earlier}\n${ev.request}`, trigger: evt.trigger || 'stop', reworkBudget: config.maxReworkPerTurn, minSeverity: config.minSeverity,
    };
    verdict = local ? judgeLocally({ config, facts: ev.facts, fireLevel, chase: chain, priorCrimes: history.priorCrimes, lang, supervision })
      : await judge({ config, apiKey, budget, providerCandidates, caseFile, facts: ev.facts, priorCount: history.sessionPrior.length, priorAgo: history.sessionPrior.map((r) => r.ago), fireLevel, effectiveFireLevel: fireLevel, lengthPreference, forced: demandRoast, chase: chain, priorCrimes: history.priorCrimes, lang, slang, anger: projectedAnger, label: agentName, agentName, fetchImpl, timeoutMs, canContinue,
      supervision });
  } catch (err) {
    const stopped = updateState((state) => {
      budget.refundUnused(state);
      if (protocolId) state.dedupe = state.dedupe.filter((id) => id !== protocolId);
      const session = state.sessions[sessionKey];
      if (session?.protocolStopped) return { action: 'pass', reason: 'session_stopped' };
      if (session?.blocks?.length) return blockedResult({ blocker: session.blocks.at(-1), repeat: true }, locale);
      if (err.code === 'turn_changed') return { action: 'pass', reason: err.code };
      if (err.code?.startsWith('daily_')) return missedReview(state, err, { reason: err.code });
      state.counters.judge_error = (state.counters.judge_error || 0) + 1;
      state.counters.lastError = { at: Date.now(), code: 'judge_error', status: Number(err.status) || 0, route: quotaKey };
      // from here on the turn was not reviewed, whatever the reason: say so on the session, never as a pass
      if (err.status === 402 || err.status === 429) {
        const repeat = !!activeJudgeQuota(state, quotaKey);
        pauseJudgeQuota(state, quotaKey, err.retryAfterMs);
        const s = state.sessions[sessionKey];
        if (s) { s.chain = 0; if (s.lastAction === 'roast') s.lastAction = 'pass'; }
        // the pause is also an unreviewed hand-back: strict acceptance must still see it as one
        return missedReview(state, err, blockedResult({ blocker: activeJudgeQuota(state, quotaKey), repeat }, locale));
      }
      markUnreviewed(state, sessionKey, { err, adapter, trigger: evt.trigger || 'stop' });
    });
    if (stopped) return stopped;
    // The turn goes unjudged, so say why: a bare "HTTP 0" hid timeouts, network errors and unreadable answers alike.
    const kind = failureKind(err);
    appendLog(fpPaths().hookLog, `judge_error (${adapter}) HTTP ${Number(err.status) || 0} ${kind}`);
    const strict = config.unreviewedPolicy === 'strict';
    // the agent is not held up by FuckPilot's own outage (unless strict acceptance is on), but the user is told
    // the turn went unreviewed, and nothing records it as a pass
    return {
      action: 'pass', ok: false, reviewed: false, stage: 'generation', reason: 'judge_error', kind, strict, lang: lang0(),
      notify: true, guidance: unreviewedMessage(kind, lang0(), { strict }),
    };
  }

  // judge() already settled the verdict in one pass: evidence, attribution, rework-worthiness, level
  const p = verdict.policy || {};
  const policy = { policy: p.name || null, note: p.note || null, retract: p.retract || [], retractTexts: p.retractTexts || [],
    ...(p.fingerprint ? { fingerprint: p.fingerprint, evidence: p.evidence } : {}) };
  const roastIt = verdict.verdict === 'roast' && (forced || chain > 0 || verdict.severity >= config.minSeverity);
  const message = roastIt ? composeMessage({ roast: verdict.roast, lang }) : '';

  const record = {
    id: newId('r'),
    ts: Date.now(),
    adapter,
    agentName,
    model,
    judgeProvider: verdict.provider || config.provider || 'deepseek',
    judgeModel: verdict.model || config.model,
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
    ...(roastIt && verdict.demand ? { demand: scrub(verdict.demand, { literals }) } : {}),
    // the user's side of the story as the judge understood it; kept for the dashboard, never sent
    whyMad: roastIt ? verdict.whyMad : '',
    message,
    evidence: verdict.evidence,
    summary: verdict.summary,
    // facts first: the intervention level and every problem with the events and words it rests on
    // the single output of the supervision pipeline: none | notice (a note to the user) | check | rework
    level: roastIt ? verdict.level || 'check' : policy.note ? 'notice' : 'none',
    findings: (verdict.findings || []).slice(0, 12).map((f) => ({
      crime: f.crime, level: f.level, source: f.source, events: f.events || [],
      quote: f.quote ? oneLine(scrub(f.quote, { literals }), 160) : '', ...(f.detail ? { detail: oneLine(scrub(f.detail, { literals }), 200) } : {}),
      ...(f.source === 'rule' ? { used: !!f.used } : {}),
    })),
    dropped: (verdict.dropped || []).slice(0, 8).map((d) => ({ crime: d.crime, reason: d.reason })),
    ...(verdict.unsupported ? { unsupported: true } : {}),
    ...(verdict.textCut?.length ? { textCut: verdict.textCut } : {}),
    facts: factsSummary(ev.facts),
    chase: chain,
    // 重复犯蠢加倍输出: strikes = chase count + 1 if a crime is already on the record
    strikes: roastIt ? verdict.strikes : 0,
    repeatCrimes: roastIt ? verdict.repeatCrimes : [],
    rewritten: !!verdict.rewritten,
    basis: verdict.basis || 'user',
    fault: verdict.fault || 'unknown',
    impact: verdict.impact || 'unknown',
    ...(policy.policy ? { policy: policy.policy, policyCrimes: verdict.policyCrimes || [] } : {}),
    ...(policy.fingerprint ? { fingerprint: policy.fingerprint, reworkEvidence: policy.evidence } : {}),
    ...(policy.note ? { note: policy.note.text } : {}),
    ...(erosion?.active ? { erosion: compactErosionSummary(erosion) } : {}),
    judgeCalls: verdict.calls ?? 1,
    pricingSource: verdict.pricingSource || 'unpriced',
    costEstimated: verdict.costEstimated === true,
    providerAttempts: verdict.providerAttempts || [],
    fireLevel,
    persona: config.persona,
    language: config.language,
    lang,
    ...(lang === 'es-ES' || lang === 'es-419' ? { slang } : {}),
    request: oneLine(scrub(ev.request, { literals }), 300),
    claim: oneLine(scrub(ev.finalMessage, { literals }), 300),
    signals: ev.signals.map((s) => s.id),
    stubbornness: (ev.stubbornness || []).map((s) => s.id),
    turnDurationSec: ev.efficiency?.durationSec ?? null,
    actions: ev.actions.length,
    usage: verdict.usage ? { in: verdict.usage.prompt_tokens || 0, out: verdict.usage.completion_tokens || 0 } : null,
    costUSD: verdict.costUSD,
    latencyMs: Date.now() - started,
    delivered: roastIt ? false : null,
    ...(roastIt ? { deliveryStatus: 'generated', deliveryUpdatedAt: Date.now() } : {}),
  };

  const settled = updateState((state) => {
    // The judge answered, so the last failure is no longer the latest news: the dashboard must not keep
    // showing a stale alarm (or a stale "last error" row) after supervision is demonstrably working again.
    if (!local) delete state.counters.lastError;
    if (verdict.quotaPauseMs) pauseJudgeQuota(state, quotaKey, verdict.quotaPauseMs);
    const s = state.sessions[sessionKey] || {};
    const superseded = (!forced && !!activeHumanHold(state, sessionKey)) || gate.blockRevision !== (s.blockRevision || 0) || !!s.blocks?.length || !!s.protocolStopped || circuitOpen(s);
    const anger = settleCall(state, {
      sessionKey,
      verdict: superseded ? 'blocked' : record.verdict,
      chain,
      severity: record.severity,
      repeat: record.repeatCrimes.length > 0,
      forced,
      patience,
      stubbornCount,
    });
    if (superseded) return { superseded, blocker: s.blocks?.at(-1), sessionStopped: !!s.protocolStopped };
    if (!local && s.deliveryCircuit?.code === 'judge_error') delete s.deliveryCircuit;
    if (record.verdict === 'roast') noteDirective(s, record, { anchor: facts.humanAnchor });
    else notePass(s, facts);
    // Local rules that found nothing have not reviewed the turn: it stays "not judged", never a pass.
    if (!local || roastIt) markReviewed(s, { by: local ? 'local_rules' : 'judge', verdict: record.verdict });
    const retracted = retractOrders(s, evt.sessionId, policy.retract, policy.retractTexts, policy.policy || 'judge_retract');
    s.lastTurnCrimes = record.crimes;
    s.lastTurnSignals = record.signals;
    s.turnCount = (s.turnCount || 0) + 1;
    // FuckPilot stopped pushing because more intervention has no value: leave a note for the human
    // and hold the session so the next stop does not start the same futile chase again.
    let escalation = null;
    const notePolicy = policy.note?.policy;
    if (notePolicy && HUMAN_NOTE_POLICIES.has(notePolicy)) {
      escalation = upsertEscalationNote(state, sessionKey, s, {
        rule: notePolicy, policy: notePolicy, anchor: facts.humanAnchor,
        summary: policy.note.text || record.summary || '',
      }, Date.now());
      state.counters.human_note_escalated = (state.counters.human_note_escalated || 0) + 1;
    }
    return { anger: retracted.length ? s.anger : anger, retracted, noteId: escalation?.note?.id, noteCreated: !!escalation?.created };
  });
  if (settled.superseded) {
    if (settled.sessionStopped) return { action: 'pass', reason: 'session_stopped' };
    return settled.blocker
      ? blockedResult({ blocker: settled.blocker, repeat: true }, locale)
      : { action: 'pass', reason: 'turn_changed' };
  }
  record.anger = settled.anger;
  if (!local || roastIt) appendRecord(record);
  markRetracted(settled.retracted, policy.policy || 'judge_retract');
  if (erosion?.issueId) {
    const erosionIntervened = (roastIt && record.crimes.includes('erosion'))
      ? record.level
      : (policy.note && (verdict.policyCrimes?.includes('erosion') || policy.policy === 'erosion_high_cost' || policy.policy === 'notice_level'))
        ? 'notice'
        : 'none';
    const sessionDirectives = settled.retracted.length ? (readState().sessions[sessionKey]?.supervision?.directives || []) : [];
    commitErosionOutcome({
      workspaceKey: erosion.workspaceKey,
      adapter,
      issueId: erosion.issueId,
      intervenedLevel: erosionIntervened,
      evidenceHash: erosion.evidenceHash,
      humanAnchor: facts.humanAnchor,
      judgeResolution: verdict.erosionResolution,
      retracted: settled.retracted.some((id) => sessionDirectives.some((d) => d.id === id && d.crimes?.includes('erosion'))),
      files: erosion.touchedFiles || [],
    });
  }

  if (!roastIt && local && !settled.retracted.length && !policy.note) return { action: 'pass', reason: 'local_pass' };
  if (!roastIt) {
    const reason = policy.policy ? `policy_${policy.policy}` : verdict.verdict === 'roast' ? 'below_min_severity' : 'judge_pass';
    // a withdrawn order is said out loud to the user, never pushed onto the agent as more work
    if (settled.retracted.length) {
      return { action: 'pass', reason, record, retracted: settled.retracted, notify: true, guidance: retractionMessage(policy.policy || 'judge_retract', lang) };
    }
    // a finding not worth rework: the user hears about it, the agent is let go
    if (policy.note) return { action: 'pass', reason, record, notify: true, guidance: noteMessage(policy.note, lang), noteId: settled.noteId };
    return { action: 'pass', reason, record, noteId: settled.noteId };
  }
  return { action: 'roast', message, record };
}

/**
 * Take orders back: strike them from the session ledger and cool the anger they built up. Orders older
 * than the ledger are found by their exact delivered text. Caller holds the state lock; the records are
 * marked afterwards with markRetracted().
 */
function retractOrders(session, sessionId, ids = [], texts = [], reason = 'retracted') {
  const wanted = texts.filter(Boolean);
  // the exact delivered message, not a prefix: a short "跑！" must not match some other order
  const byText = wanted.length && sessionId
    ? readRecords({ filter: (r) => r.adapter === session.adapter && r.sessionId === sessionId && r.verdict === 'roast' && !r.retractedAt && !r.vetoedAt && r.message
        && wanted.some((t) => sameMessage(t, r.message)) }).map((r) => r.id)
    : [];
  const all = [...new Set([...ids, ...byText])];
  if (!all.length) return [];
  const inLedger = retractInSession(session, all, reason);
  const outside = all.filter((id) => !inLedger.includes(id) && !(session.supervision?.directives || []).some((d) => d.id === id));
  if (outside.length) {
    session.anger = Math.max(0, (Number(session.anger) || 0) - 15 * outside.length);
    session.angerUpdatedAt = Date.now();
    session.chain = 0;
  }
  return [...inLedger, ...outside];
}

function markRetracted(ids = [], reason = 'retracted') {
  for (const id of ids) {
    try { updateRecord(id, { retractedAt: Date.now(), retractReason: reason }); }
    catch { appendLog(fpPaths().hookLog, 'retract_record_failed'); }
  }
}

function sessionMeta(evt, { model, agentName }) {
  const meta = { lastSeen: Date.now(), adapter: evt.adapter, agentName };
  if (evt.protocolV1) meta.protocolV1 = true;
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
  } catch { appendLog(fpPaths().hookLog, 'session_update_failed'); }
}

// --- hotkey queue -------------------------------------------------------------

export function enqueue(sessionKey, item) {
  return updateState((state) => enqueueLocked(state, sessionKey, item));
}

export function enqueueLocked(state, sessionKey, item) {
  const session = state.sessions[sessionKey];
  if (session?.protocolStopped || session?.blocks?.length || circuitOpen(session) || isPaused(sessionKey, session)) return 0;
  if (!item.manual && activeHumanHold(state, sessionKey)) return 0;
  const now = Date.now();
  const q = (state.queue[sessionKey] || []).filter((entry) => now - entry.createdAt < FEEDBACK_MAX_AGE_MS);
  if (item.recordId && !transition(state, item.recordId, 'queued', { key: sessionKey, via: item.requiresAck ? 'adapter-v1-queue' : 'queued' })) return 0;
  q.push({ id: item.id || newId('q'), text: item.text, recordId: item.recordId || null, lang: item.lang || 'zh-CN', createdAt: now,
    ...(item.manual ? { manual: true } : {}), ...(item.requiresAck ? { requiresAck: true } : {}) });
  // Hotkey bursts keep their old three-item cap. Protocol feedback must survive
  // both a fourth message and an unrelated hook draining hotkey messages.
  if (!item.requiresAck && q.filter((entry) => !entry.requiresAck).length > 3) {
    const [old] = q.splice(q.findIndex((entry) => !entry.requiresAck), 1);
    if (old.recordId) transition(state, old.recordId, 'failed', { key: sessionKey, code: 'queue_full' });
  }
  state.queue[sessionKey] = q;
  return q.length;
}

export function takeQueued(sessionKey, via = 'hook') {
  return updateState((state) => drainQueue(state, sessionKey, via));
}

/** The user paused this session, its agent or everything: nothing may be queued or delivered. */
function isPaused(sessionKey, session) {
  if (session?.muted) return true;
  const config = loadConfig();
  return !config.enabled || config.adapters[sessionKey.split(':')[0]] === false;
}

function drainQueue(state, sessionKey, via) {
  const s = state.sessions[sessionKey];
  if (circuitOpen(s)) return null;
  if (isPaused(sessionKey, s)) {
    cancelWaitingLocked(state, sessionKey);
    return null;
  }
  if (state.sessions[sessionKey]?.protocolStopped) {
    delete state.queue[sessionKey];
    return null;
  }
  const q = state.queue[sessionKey];
  if (!q?.length) return null;
  delete state.queue[sessionKey];
  if (state.sessions[sessionKey]?.blocks?.length) return null;
  const pending = q.filter((x) => Date.now() - x.createdAt < FEEDBACK_MAX_AGE_MS);
  const reliable = pending.filter((x) => x.requiresAck);
  if (reliable.length) state.queue[sessionKey] = reliable;
  const fresh = pending.filter((x) => !x.requiresAck).filter(item => {
    if (!item.recordId) return true;
    item.attempt = randomUUID();
    return transition(state, item.recordId, 'sending', { key: sessionKey, via, attempt: item.attempt,
      receipt: via !== 'extension' ? receiptBaseline(s?.adapter, s?.transcriptPath, item.text) : undefined });
  });
  return fresh.length ? fresh : null;
}

export function hasQueued(state, sessionKey) {
  return !!state.queue[sessionKey]?.some((entry) => !entry.requiresAck);
}

/** Most recently active session, for the roast-now hotkey. */
export function latestSession(state, { maxAgeMs = 3 * 3600e3 } = {}) {
  const now = Date.now();
  let best = null;
  for (const [key, s] of Object.entries(state.sessions)) {
    if (s.protocolStopped) continue;
    if (!s.lastSeen || now - s.lastSeen > maxAgeMs) continue;
    if (!best || s.lastSeen > best.s.lastSeen) best = { key, s };
  }
  return best;
}

export { agentKey };
