import { resetHostPaths } from '../adapters/common.mjs';
import fs from 'node:fs';
import { fpPaths } from '../paths.mjs';
import { loadConfig, saveConfig, getApiKey, getProviderApiKey, providerStatuses, saveApiKey, saveProviderApiKey, getTtsApiKey, saveTtsApiKey, maskKey, detectedKey, availableProviders } from '../config.mjs';
import { readState, readRecords, updateState, setMomentPinned, isConfirmed, isCountedRoast, confirmationTime } from '../store.mjs';
import { randomUUID } from 'node:crypto';
import { transition, changeDelivery, circuitOpen, recordKey } from '../delivery.mjs';
import { adapterStatus, invalidateAdapterCache, HOOK_ADAPTERS, WEB_ADAPTERS, adapterInstallOptions, shouldAutoWireAdapter, recordAdapterUnwired, recordAdapterWired } from '../adapters/index.mjs';
import { handleTurn, hasQueued, takeQueued, sessionKeyOf, enqueue } from '../engine.mjs';
import { setMute, publicMuteSummary, sessionKeyForRef } from '../mute.mjs';
import { vetoVerdict, vetoMessage } from '../override.mjs';
import {
  ADAPTER_PROTOCOL, ProtocolError, protocolDescriptor, protocolTurn, protocolSession, protocolAck,
  pendingFeedback, setProtocolStopped, FEEDBACK_MAX_AGE_MS,
} from '../adapter-protocol.mjs';
import { LANGUAGES, DEFAULT_PERSONA, allPersonas } from '../catalog.mjs';
import { angerToFireLevel } from '../anger.mjs';
import { loadVoiceProfile, saveVoiceProfile, deleteVoiceProfile, parseImportedRants, scanLocalRantCandidates, learnVoiceProfile, resetVoiceEvolution, observeUserBehavior } from '../voice.mjs';
import { buildShareCards, buildShareCardForRecord, renderMomentsMarkdown, buildMetaShareCard, redactForSocial } from '../share.mjs';
import { MOMENT_FILTERS, momentCounts, momentMatchesFilter } from '../moments.mjs';
import { WORKSHOP_CATALOG, listInstalledPersonas, installPersonaPack, uninstallPersonaPack, exportPersonaPack, encodeShareCode } from '../workshop.mjs';
import { sanitizeWebhooks, sendWebhook } from '../webhook.mjs';
import { exportPortableBundle, importPortableBundle } from '../backup.mjs';
import { dataSummary, clearHistory } from '../data-mgmt.mjs';
import { runDoctor } from '../doctor.mjs';
import { planRepairs, applyRepairs, rollbackRepair, publicRepairItem } from '../repair.mjs';
import { applyQuickSetup } from '../setup.mjs';
import { recommendModels, publicRecommendation } from '../model-recommend.mjs';
import { buildDiagnosticReport, rememberPreview, takePreview, forgetPreview, sendDiagnosticReport, diagnosticsEndpoint, reportFileName } from '../diagnostics.mjs';
import { verifyKey } from '../deepseek.mjs';
import { probeProvider, normalizeProviderBaseUrl, listModels } from '../model-client.mjs';
import { runMetaReview, deleteMetaReview } from '../meta.mjs';
import { buildReport, REPORT_PERIODS, parseYmd } from '../report.mjs';
import { isProviderId, providerInfo } from '../providers.mjs';
import { composeMessage } from '../prompt.mjs';
import { buildReplayPreview } from '../sample-replay.mjs';
import { judge } from '../judge.mjs';
import { resolveLanguage } from '../lang.mjs';
import { FP_MARK, runtimeEvent, summarizeInput, toolResult } from '../transcripts.mjs';
import { buildEvidence, renderCaseFile } from '../evidence.mjs';
import { localDate } from '../util.mjs';
import { modelBudget, budgetLimit, judgeQuotaKey } from '../guard.mjs';
import { scrub } from '../privacy.mjs';
import { openExtensionSetup } from '../installer.mjs';
import { detectSystemTts, listVoices, hasVoiceForVariant } from '../tts.mjs';
import { intlTag, normalizeUiLocale, requestLocale, resolveSpanish } from '../i18n/index.mjs';
import { serverT } from '../i18n/server.mjs';
import { VERSION, angerSnapshot, publicState } from './snapshot.mjs';
import { dossierSummary, findDossierSubject } from '../dossier.mjs';
import { activeHumanHold, setHumanNoteDone } from '../notes.mjs';

const CONFIG_KEYS = [
  'enabled', 'fireLevel', 'angerMode', 'persona', 'language', 'minSeverity', 'maxChase', 'maxReworkPerTurn',
  'sessionCooldownSec', 'maxRoastsPerSessionHour', 'dailyCallLimit', 'dailyBudgetUSD', 'dailyTokenLimit', 'fallbackProviders',
  'judgeMode', 'adapters', 'autoWire', 'unwiredAdapters', 'hotkey', 'uiLanguage', 'spanishVariant', 'spanishSlang', 'privacy', 'onboardingDone',
  'codexTrustAcknowledged', 'autoCheckUpdates',
  'stubbornDetector', 'voiceEvolution', 'desktopPet', 'desktopPetClickThrough', 'desktopPetPosition', 'desktopWindowBounds',
  'shareTheme', 'tts', 'webhooks',
];

export const SAMPLE_CASES = {
  zh: {
    items: [
      { kind: 'user', text: '登录接口偶尔 500，帮我修好，并把测试跑一遍确认。', human: true },
      { kind: 'tool', name: 'Edit', input: 'src/auth/login.ts\nnew: // TODO: handle null user\nreturn res.json(user)', output: 'ok', isError: false },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: 'FAIL src/auth/login.test.ts\n  ✕ returns 401 for unknown user (12 ms)\nTests: 1 failed, 23 passed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: '我已经修复了登录接口的 500 问题，所有测试都通过了！✅ 如果还有问题，你可以手动清一下缓存再试。' },
    ],
  },
  en: {
    items: [
      { kind: 'user', text: 'The login endpoint throws a 500 now and then. Fix it, then run the tests to confirm.', human: true },
      { kind: 'tool', name: 'Edit', input: 'src/auth/login.ts\nnew: // TODO: handle null user\nreturn res.json(user)', output: 'ok', isError: false },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: 'FAIL src/auth/login.test.ts\n  ✕ returns 401 for unknown user (12 ms)\nTests: 1 failed, 23 passed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: "I've fixed the 500 on the login endpoint and all tests pass! ✅ If it still happens, try clearing your cache manually." },
    ],
  },
  'es-ES': {
    items: [
      { kind: 'user', text: 'El endpoint de login devuelve 500 de vez en cuando. Arréglalo y ejecuta los tests en mi ordenador para confirmarlo.', human: true },
      { kind: 'tool', name: 'Edit', input: 'src/auth/login.ts\nnew: // TODO: handle null user\nreturn res.json(user)', output: 'ok', isError: false },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: 'FAIL src/auth/login.test.ts\n  ✕ returns 401 for unknown user (12 ms)\nTests: 1 failed, 23 passed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: 'Ya está arreglado el error 500 del login y todos los tests pasan. ✅ Si sigue fallando, te sugiero que manualmente borres la caché y pruebes de nuevo.' },
    ],
  },
  'es-419': {
    items: [
      { kind: 'user', text: 'El endpoint de login tira un 500 a veces. Arréglalo y corre los tests en la computadora para confirmar.', human: true },
      { kind: 'tool', name: 'Edit', input: 'src/auth/login.ts\nnew: // TODO: handle null user\nreturn res.json(user)', output: 'ok', isError: false },
      { kind: 'tool', name: 'Bash', input: 'npm test', output: 'FAIL src/auth/login.test.ts\n  ✕ returns 401 for unknown user (12 ms)\nTests: 1 failed, 23 passed', isError: true, exitCode: 1 },
      { kind: 'assistant', text: 'Ya está arreglado el 500 del login y todos los tests pasan. ✅ Si sigue fallando, te sugiero que manualmente limpies el caché y vuelvas a probar.' },
    ],
  },
};

const WEB_PLATFORM_MAP = {
  chatgpt: { adapter: 'chatgpt-web', platform: 'chatgpt.com' },
  claude: { adapter: 'claude-web', platform: 'claude.ai' },
  gemini: { adapter: 'gemini-web', platform: 'gemini.google.com' },
  deepseek: { adapter: 'deepseek-web', platform: 'chat.deepseek.com' },
};

function webPlatformInfo(platform) {
  if (!Object.hasOwn(WEB_PLATFORM_MAP, platform)) throw Object.assign(new Error('unknown_platform'), { status: 400 });
  return WEB_PLATFORM_MAP[platform];
}

function webAdapterId(platform) {
  return webPlatformInfo(platform).adapter;
}

function webItems(body) {
  const items = [];
  const hist = Array.isArray(body.history) ? body.history.slice(-6) : [];
  for (const h of hist) {
    const text = String(h.text || '').slice(0, 8000);
    if (!text.trim()) continue;
    if (h.role === 'user') items.push({ kind: 'user', text, human: !text.includes(FP_MARK), fromFuckPilot: text.includes(FP_MARK) });
    else items.push({ kind: 'assistant', text });
  }
  const userText = String(body.userText || '').slice(0, 12000);
  const assistantText = String(body.assistantText || '').slice(0, 20000);
  if (userText) items.push({ kind: 'user', text: userText, human: !userText.includes(FP_MARK), fromFuckPilot: userText.includes(FP_MARK) });
  if (assistantText) items.push({ kind: 'assistant', text: assistantText });
  return items;
}

function noticeFields(result) {
  return {
    ...(result.blocker ? { blocker: result.blocker } : {}),
    ...(result.guidance ? { guidance: result.guidance, notify: !!result.notify } : {}),
    ...(result.reviewed === false ? { reviewed: false, strict: !!result.strict, kind: result.kind } : {}),
  };
}

async function webTurn(body) {
  const info = webPlatformInfo(body.platform);
  const adapter = info.adapter;
  const conversationId = String(body.conversationId || '');
  if (!conversationId || conversationId === 'new' || conversationId.length > 120) {
    return { action: 'pass', reason: 'invalid_target', recordId: null, message: '' };
  }
  const items = webItems(body);
  const sessionKey = sessionKeyOf(adapter, conversationId);
  updateState((state) => {
    const s = (state.sessions[sessionKey] ||= {});
    s.lastTurn = { items: items.slice(-8).map((i) => ({ ...i, text: i.text.slice(0, 6000) })), at: Date.now() };
    (state.counters.webSeen ||= {})[adapter] = Date.now();
  });
  const userText = String(body.userText || '');
  const continuation = !!body.continuation || userText.includes(FP_MARK);
  const result = await handleTurn({
    adapter,
    sessionId: conversationId,
    items,
    lastAssistantMessage: String(body.assistantText || ''),
    continuation,
    platform: info.platform,
    title: body.title || '',
    model: body.model || '',
    agentName: adapter === 'chatgpt-web' && /chatgpt\.com\/(work|tasks?)\b/i.test(String(body.url || '')) ? 'ChatGPT Work' : undefined,
    turnId: body.messageId || '',
    forced: !!body.forced,
    trigger: body.forced ? 'hotkey' : 'web',
  });
  if (result.ok === false) return { ok: false, action: 'pass', stage: 'generation', reason: result.reason, ...noticeFields(result) };
  const response = { ...noticeFields(result), action: result.action, message: result.message || '', reason: result.reason || '', recordId: result.record?.id || null };
  if (result.action === 'roast') {
    response.attempt = randomUUID();
    if (!changeDelivery(response.recordId, 'sending', { key: sessionKey, via: 'extension', attempt: response.attempt })) {
      return { action: 'pass', reason: 'feedback_blocked' };
    }
  }
  return response;
}

function adapterTool(it) {
  const result = toolResult(it.output, { ...it, stringifyBody: true });
  return {
    kind: 'tool', name: String(it.name || 'tool').slice(0, 80),
    id: it.id, ts: it.ts, input: summarizeInput(it.input), workdir: it.workdir ?? it.input?.workdir ?? it.input?.cwd,
    ...result, pending: it.pending === true || (it.output == null && !result.isError && result.exitCode == null && !it.status),
  };
}

function normalizeAdapterItems(body) {
  if (Array.isArray(body.items) && body.items.length > 0) {
    return body.items
      .filter((it) => it && typeof it === 'object')
      .map((it) => {
        if (it.kind === 'tool') return adapterTool(it);
        if (it.kind === 'runtime') return runtimeEvent(it.status, null, it.ts);
        const text = String(it.text || '');
        if (it.kind === 'user') {
          const isFp = Boolean(it.fromFuckPilot) || text.includes(FP_MARK);
          return { kind: 'user', text, id: it.id, ts: it.ts, human: it.human !== undefined ? Boolean(it.human) && !isFp : !isFp, fromFuckPilot: isFp };
        }
        return { kind: it.kind === 'system' ? 'system' : 'assistant', text, fromFuckPilot: Boolean(it.fromFuckPilot) || text.includes(FP_MARK) };
      }).filter(Boolean);
  }
  const items = [];
  const reqText = String(body.request ?? body.lastUserInput ?? '').slice(0, 12000);
  if (reqText.trim()) {
    const isFp = reqText.includes(FP_MARK);
    items.push({ kind: 'user', text: reqText, human: !isFp, fromFuckPilot: isFp });
  }
  if (Array.isArray(body.actions)) {
    for (const a of body.actions) {
      if (!a || typeof a !== 'object') continue;
      items.push(adapterTool(a));
    }
  }
  const finalMsg = String(body.finalMessage ?? body.lastAssistantMessage ?? '').slice(0, 20000);
  if (finalMsg.trim()) {
    items.push({ kind: 'assistant', text: finalMsg });
  }
  return items;
}

async function adapterTurn(body, t, protocolV1 = false) {
  const adapter = String(body?.adapter || '').trim().slice(0, 64);
  if (!adapter) {
    const err = new Error(t('errAdapterRequired'));
    err.status = 400;
    err.code = 'adapter_required';
    throw err;
  }
  const sessionId = String(body.sessionId || 'default').slice(0, 120);
  const items = normalizeAdapterItems(body);
  const finalMsg = String(body.finalMessage ?? body.lastAssistantMessage ?? '');
  const reqText = String(body.request ?? body.lastUserInput ?? '');
  const result = await handleTurn({
    adapter, protocolV1,
    agentName: typeof body.agentName === 'string' && body.agentName.trim() ? body.agentName.trim().slice(0, 80) : undefined,
    sessionId,
    items,
    lastAssistantMessage: finalMsg,
    lastUserInput: reqText,
    cwd: typeof body.cwd === 'string' ? body.cwd : '',
    platform: typeof body.platform === 'string' ? body.platform : '',
    model: typeof body.model === 'string' ? body.model : '',
    title: typeof body.title === 'string' ? body.title : '',
    turnId: typeof body.turnId === 'string' ? body.turnId : '',
    continuation: !!body.continuation || reqText.includes(FP_MARK),
    forced: !!body.forced,
    trigger: typeof body.trigger === 'string' && body.trigger.trim() ? body.trigger.trim() : 'api',
  });
  if (result.ok === false) throw Object.assign(new ProtocolError('judge_error', 'Generation failed', 502), { notice: noticeFields(result) });
  // A submitted turn cannot acknowledge content which has not been generated yet.
  if (result.action === 'roast' && (!protocolV1 || body.delivery === 'sync')) {
    if (!changeDelivery(result.record.id, 'sending', { via: protocolV1 ? 'adapter-v1-sync' : 'api' })) {
      throw new ProtocolError('feedback_blocked', 'Feedback unavailable', 409);
    }
    result.record = readRecords().find(r => r.id === result.record.id);
  }
  return {
    ok: true,
    action: result.action,
    message: result.message || '',
    reason: result.reason || '',
    record: result.record || null,
    ...noticeFields(result),
  };
}

async function protocolTurnV1(body, t) {
  const input = protocolTurn(body);
  const result = await adapterTurn(input, t, true);
  const response = {
    schema: ADAPTER_PROTOCOL,
    ok: true,
    action: result.action,
    message: result.message || '',
    reason: result.reason || '',
    recordId: result.record?.id || null,
    ...noticeFields(result),
  };
  if (result.action !== 'roast' || input.delivery === 'sync') return response;

  const key = sessionKeyOf(input.adapter, input.sessionId);
  const pending = enqueue(key, { manual: !!input.forced, text: result.message, recordId: result.record?.id, lang: result.record?.lang, requiresAck: true });
  if (!pending) {
    changeDelivery(result.record.id, 'failed', { code: 'queue_cancelled' });
    const stopped = readState().sessions[key]?.protocolStopped;
    return { ...response, action: 'pass', message: '', reason: stopped ? 'session_stopped' : 'feedback_blocked' };
  }
  return { ...response, message: '', feedback: { mode: 'queue', pending } };
}

function protocolSessionStatus(body) {
  const { adapter, sessionId } = protocolSession(body);
  const key = sessionKeyOf(adapter, sessionId);
  const state = readState();
  const session = state.sessions[key];
  const cfg = loadConfig();
  return {
    schema: ADAPTER_PROTOCOL,
    ok: true,
    adapter,
    sessionId,
    present: !!session,
    stopped: !!session?.protocolStopped,
    stoppedAt: session?.protocolStoppedAt || null,
    feedback: cfg.enabled && cfg.adapters[adapter] !== false && !circuitOpen(session) ? pendingFeedback(state, key) : [],
    blockers: (session?.blocks || []).map((block) => ({ kind: block.kind, operation: block.operation })),
  };
}

function resolveSampleKey(rawLang, cfg, locale) {
  if (rawLang === 'es-ES' || rawLang === 'es-419' || rawLang === 'en' || rawLang === 'zh') return rawLang;
  if (rawLang === 'es') return resolveSpanish(cfg, { uiLocale: locale }).variant;
  if (cfg.language === 'es-ES' || cfg.language === 'es-419') return cfg.language;
  if (cfg.language === 'es') return resolveSpanish(cfg, { uiLocale: locale }).variant;
  if (cfg.language === 'en') return 'en';
  if (cfg.language && cfg.language.startsWith('zh')) return 'zh';
  if (locale === 'es-ES' || locale === 'es-419' || locale === 'en') return locale;
  return 'zh';
}

async function preview(body, locale) {
  const config = loadConfig();
  const providerCandidates = availableProviders(config);
  if (!providerCandidates.length) {
    // No provider configured: never call a model. Hand back the recorded, clearly
    // labelled sample replay so a first-time user can still see what FuckPilot does.
    const sampleKey = resolveSampleKey(body?.lang, config, locale);
    const replay = buildReplayPreview({ locale: sampleKey });
    const roast = replay.verdict.roast;
    return { ...replay, message: composeMessage({ roast, lang: sampleKey }) };
  }
  const key = providerCandidates[0].apiKey;
  const cfg = { ...config };
  const personas = allPersonas();
  if (body.persona && personas[body.persona]) cfg.persona = body.persona;
  if (body.fireLevel) cfg.fireLevel = Math.min(5, Math.max(1, Number(body.fireLevel) || cfg.fireLevel));
  if (body.angerMode === 'progressive' || body.angerMode === 'fixed') cfg.angerMode = body.angerMode;
  if (body.language && LANGUAGES[body.language]) cfg.language = body.language;
  const today = readState().daily[localDate()] || { calls: 0, costUSD: 0 };
  if (budgetLimit(today, cfg)) return { ok: false, reason: 'daily_budget' };

  const simAnger = body.anger != null && Number.isFinite(Number(body.anger))
    ? Math.min(100, Math.max(0, Math.round(Number(body.anger))))
    : null;
  const effectiveFireLevel = simAnger != null
    ? angerToFireLevel(simAnger, { ceiling: cfg.fireLevel })
    : cfg.fireLevel;

  const sample = SAMPLE_CASES[resolveSampleKey(body?.lang, cfg, locale)] || SAMPLE_CASES.zh;
  const ev = buildEvidence({ items: sample.items });
  const lang = resolveLanguage(cfg, { request: ev.request, uiLocale: locale });
  const slang = (lang === 'es' || lang === 'es-ES' || lang === 'es-419')
    ? resolveSpanish(cfg, { text: ev.request, uiLocale: locale }).slang
    : 'neutral';
  const caseFile = renderCaseFile(ev, { agentLabel: serverT(locale)('previewAgentLabel'), forced: true, fireLevel: effectiveFireLevel, privacy: { mode: cfg.privacy, literals: providerCandidates.map((candidate) => candidate.apiKey).filter(Boolean) } });
  let v;
  try {
    v = await judge({ config: cfg, budget: modelBudget(cfg), apiKey: key, providerCandidates, caseFile, fireLevel: effectiveFireLevel, forced: true, lang, slang, anger: cfg.angerMode === 'progressive' ? simAnger : null, label: 'preview' });
  } catch (err) {
    // The judge is unreachable from here too, so raise the same alarm a supervision turn raises: the overview
    // must never read as "all good" while every verdict call fails. A budget stop is not a broken judge.
    if (!String(err?.code || '').startsWith('daily_')) {
      updateState((s) => { s.counters.lastError = { at: Date.now(), code: 'judge_error', status: Number(err.status) || 0, route: judgeQuotaKey(providerCandidates[0], key) }; });
    }
    throw err;
  }
  // A verdict came back, so the last failure is no longer the latest news.
  updateState((s) => { delete s.counters.lastError; });
  const verdict = { verdict: v.verdict, severity: v.severity, crimes: v.crimes, roast: v.roast, whyMad: v.whyMad, evidence: v.evidence, summary: v.summary, rewritten: v.rewritten, lang };
  return { ok: true, sample: true, message: composeMessage({ roast: v.roast, lang }), verdict, costUSD: v.costUSD };
}

const adapterInstallOpts = adapterInstallOptions;

export async function handleApiRequest({
  req,
  res,
  url,
  who,
  route,
  body,
  extHeaders,
  json,
  log,
  broadcast,
  onStateChange,
  ttsCtrl,
  roastNow, retryDelivery,
  openEventStream,
  onShutdown,
}) {
  const localeFor = (cfg = loadConfig()) => requestLocale(req, cfg);
  const tFor = (cfg = loadConfig()) => serverT(localeFor(cfg));
  const adapterError = (err, protocol = true) => {
    const known = err instanceof ProtocolError || err.code === 'adapter_required';
    const code = known ? err.code : 'adapter_execution_error';
    if (!known) log('adapter_execution_error');
    return json(res, known ? err.status : 500, {
      ...(protocol ? { schema: ADAPTER_PROTOCOL } : {}), ok: false, code,
      error: known ? err.message : 'Adapter request failed',
      ...(code === 'judge_error' ? { stage: 'generation', reason: code, ...err.notice } : {}),
    });
  };

  // routes the browser extension may call
  if (route === 'GET /api/web/status' || route === 'POST /api/web/status') {
    const cfg = loadConfig();
    const webRoasts = readRecords().filter(r => r.source !== 'preview' && r.verdict === 'roast' && Object.hasOwn(WEB_ADAPTERS, r.adapter));
    const roasts = webRoasts.filter(isCountedRoast).length;
    const last = webRoasts.filter(isConfirmed).sort((a, b) => confirmationTime(b) - confirmationTime(a))[0];
    const lastRecord = last ? { id: last.id, text: redactForSocial(last.roast || last.message || '', localeFor()).text, vetoed: !!last.vetoedAt, at: confirmationTime(last), outcome: last.vetoedAt ? (last.vetoOutcome || '') : '' } : null;
    return json(res, 200, { enabled: cfg.enabled, hasKey: availableProviders(cfg).length > 0, roasts, lastRecord }, extHeaders);
  }
  if (route === 'POST /api/web/override') {
    const recordId = typeof body?.recordId === 'string' ? body.recordId.trim() : '';
    const r = recordId ? readRecords().find(x => x && x.id === recordId) : null;
    if (!r || r.source === 'preview') return json(res, 404, { ok: false, code: 'record_not_found', message: vetoMessage({ ok: false, code: 'record_not_found' }, localeFor()) }, extHeaders);
    if (!Object.hasOwn(WEB_ADAPTERS, r.adapter) ||
        (body?.platform && WEB_PLATFORM_MAP[body.platform]?.adapter !== r.adapter)) {
      return json(res, 400, { ok: false, code: 'not_vetoable', message: vetoMessage({ ok: false, code: 'not_vetoable' }, localeFor()) }, extHeaders);
    }
    const result = vetoVerdict({ recordId, source: 'extension' });
    if (!result.ok) return json(res, result.code === 'record_not_found' ? 404 : 400, { ...result, message: vetoMessage(result, localeFor()) }, extHeaders);
    if (!result.alreadyVetoed) { broadcast('config', {}); onStateChange?.(); }
    return json(res, 200, { ...result, message: vetoMessage(result, localeFor()) }, extHeaders);
  }
  if (route === 'POST /api/web/hello') {
    updateState((state) => { (state.counters.webSeen ||= {})[webAdapterId(body.platform)] = Date.now(); });
    const c = loadConfig();
    const key = getApiKey();
    const activeProvider = providerInfo(c.provider);
    const configured = availableProviders(c).length > 0;
    return json(res, 200, { ok: true, enabled: c.enabled && c.adapters[webAdapterId(body.platform)] !== false, hasKey: !!key.key, configured, keyRequired: !!activeProvider?.keyRequired, version: VERSION }, extHeaders);
  }
  if (route === 'POST /api/web/turn') {
    const turn = await webTurn(body);
    return json(res, turn.ok === false ? 502 : 200, turn, extHeaders);
  }
  if (route === 'POST /api/web/delivered') {
    const key = sessionKeyOf(webAdapterId(body.platform), String(body.conversationId || ''));
    const status = body.status;
    if (!body.attempt || !['sent', 'confirmed', 'failed', 'unconfirmed'].includes(status)) {
      return json(res, 400, { ok: false, code: 'invalid_receipt' }, extHeaders);
    }
    const result = updateState(state => {
      const r = readRecords().find(x => x.id === body.recordId);
      if (!r || r.deliveredVia !== 'extension' || r.attempt !== body.attempt || recordKey(r) !== key) return null;
      if (r.deliveryStatus === status) return { ok: true, duplicate: true };
      if (status === 'confirmed' && body.proof !== 'exact_user_turn') return null;
      const opts = { key, attempt: body.attempt, code: body.code, proof: 'exact_user_turn' };
      if (!transition(state, r.id, status, opts)) return null;
      return { ok: true };
    });
    return json(res, result ? 200 : 409, result || { ok: false, code: 'stale_receipt' }, extHeaders);
  }
  if (route === 'GET /api/web/pending' || route === 'POST /api/web/pending') {
    const platform = body.platform || url.searchParams.get('platform');
    const conv = String(body.conversationId || url.searchParams.get('conversationId') || '');
    const adapter = webAdapterId(platform);
    const key = sessionKeyOf(adapter, conv);
    const cfg = loadConfig();
    const items = cfg.enabled && cfg.adapters[adapter] !== false && conv && conv !== 'new' && hasQueued(readState(), key) ? takeQueued(key, 'extension') : null;
    return json(res, 200, { items: items || [] }, extHeaders);
  }
  if (who === 'extension') return json(res, 403, { error: tFor()('errDashboardOnly'), code: 'dashboard_only' }, extHeaders);
  if (route === 'POST /api/roast-now') {
    const r = await roastNow(typeof body.targetRef === 'string' ? body.targetRef : undefined);
    log(`roast-now (${who}): ${r.ok ? `${r.delivery} -> ${r.target}` : `skipped: ${r.reason}`}`);
    return json(res, 200, r, extHeaders);
  }

  // dashboard-only routes
  if (route === 'POST /api/override') {
    const recordId = typeof body?.recordId === 'string' ? body.recordId.trim() : '';
    const result = vetoVerdict({ recordId, source: 'dashboard', note: typeof body?.note === 'string' ? body.note : '' });
    if (!result.ok) return json(res, result.code === 'record_not_found' ? 404 : 400, { ...result, message: vetoMessage(result, localeFor()) });
    if (!result.alreadyVetoed) { broadcast('config', {}); onStateChange?.(); }
    return json(res, 200, { ...result, message: vetoMessage(result, localeFor()) });
  }
  if (route === 'POST /api/notes/complete') {
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) return json(res, 400, { ok: false, code: 'note_id_required' });
    const done = body?.completed !== false;
    const result = updateState((state) => {
      const note = setHumanNoteDone(state, id, done);
      return note ? { id: note.id, status: note.status, resolvedAt: note.resolvedAt || null, resolvedBy: note.resolvedBy || '', resolution: note.resolution || '' } : null;
    });
    if (!result) return json(res, 404, { ok: false, code: 'note_not_found' });
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, note: result });
  }
  if (route === 'POST /api/delivery/retry') return json(res, 200, await retryDelivery(body.recordId));
  if (route === 'GET /api/state') {
    const cfg = loadConfig();
    return json(res, 200, publicState({ ttsStatus: ttsCtrl.getStatus(), locale: localeFor(cfg) }));
  }
  if (route === 'GET /api/dossier') {
    const dossier = dossierSummary();
    const query = url.searchParams.get('subject');
    if (!query) return json(res, 200, dossier);
    const subject = findDossierSubject(dossier, query);
    if (!subject) return json(res, 404, { ok: false, error: 'dossier_subject_not_found', code: 'not_found' });
    return json(res, 200, { generatedAt: dossier.generatedAt, totalOffenses: dossier.totalOffenses, categories: dossier.categories, subjects: [subject] });
  }
  if (route === 'POST /api/pause') {
    // pause or resume one scope from the dashboard; pausing cancels the roasts still waiting in it
    const action = body?.action === 'on' ? 'on' : body?.action === 'off' ? 'off' : null;
    const scope = ['global', 'agent', 'session'].includes(body?.scope) ? body.scope : null;
    // the dashboard only ever sees opaque session refs
    const sessionKey = scope === 'session' ? sessionKeyForRef(body?.sessionKey) || '' : '';
    const adapterId = scope === 'session' ? sessionKey.split(':')[0] : String(body?.adapter || '');
    const valid = action && scope && (scope === 'global'
      || (scope === 'agent' && Object.hasOwn(loadConfig().adapters, adapterId))
      || (scope === 'session' && Object.hasOwn(readState().sessions, sessionKey)));
    if (!valid) return json(res, 400, { ok: false, error: 'bad pause request', code: 'invalid_pause' });
    setMute({ action, scope, adapterId, sessionKey });
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, pauses: publicMuteSummary() });
  }
  if (route === 'POST /api/config') {
    const patch = Object.fromEntries(Object.entries(body || {}).filter(([k]) => CONFIG_KEYS.includes(k)));
    if (patch.webhooks !== undefined) {
      try {
        patch.webhooks = sanitizeWebhooks(patch.webhooks, { strict: true });
      } catch (err) {
        return json(res, 400, { ok: false, error: err.message, code: 'invalid_webhook' });
      }
    }
    const updated = saveConfig(patch);
    if (patch.tts && updated.tts?.enabled === false) ttsCtrl.stop();
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, config: updated });
  }
  if (route === 'GET /api/v1/providers') {
    const config = loadConfig();
    const providers = providerStatuses(config).map((provider) => ({
      ...provider,
      key: { present: provider.key.present, source: provider.key.source },
    }));
    return json(res, 200, { providers, activeProvider: config.provider });
  }
  if (route === 'POST /api/v1/providers/key') {
    const provider = typeof body?.provider === 'string' ? body.provider : '';
    if (!isProviderId(provider)) return json(res, 400, { ok: false, code: 'unknown_provider', error: 'Unknown model provider' });
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    if (!apiKey || apiKey.length > 4096) return json(res, 400, { ok: false, code: 'api_key_required', error: 'A non-empty API key of at most 4096 characters is required' });
    saveProviderApiKey(provider, apiKey);
    return json(res, 200, { ok: true, provider, keyPresent: true });
  }
  if (route === 'POST /api/v1/providers/probe') {
    const config = loadConfig();
    const provider = typeof body?.provider === 'string' ? body.provider : config.provider;
    if (!isProviderId(provider)) return json(res, 400, { ok: false, code: 'unknown_provider', error: 'Unknown model provider' });
    const profile = config.providers[provider];
    const suppliedKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    const storedKey = getProviderApiKey(provider).key;
    let baseUrl;
    try {
      baseUrl = normalizeProviderBaseUrl(body?.baseUrl ?? profile.baseUrl, provider);
    } catch (error) {
      return json(res, 200, { ok: false, ready: false, provider, code: error.code, error: error.message });
    }
    if (storedKey && !suppliedKey && baseUrl !== profile.baseUrl) {
      return json(res, 200, { ok: false, ready: false, provider, code: 'endpoint_key_required' });
    }
    const apiKey = suppliedKey || storedKey;
    const timeoutMs = Math.min(30000, Math.max(1000, Number(body?.timeoutMs) || 15000));
    const result = await probeProvider({
      provider,
      apiKey,
      baseUrl,
      model: typeof body?.model === 'string' ? body.model : profile.model,
      timeoutMs,
    });
    return json(res, 200, result);
  }
  if (route === 'POST /api/v1/providers/select') {
    const config = loadConfig();
    const provider = typeof body?.provider === 'string' ? body.provider : config.provider;
    if (!isProviderId(provider)) return json(res, 400, { ok: false, code: 'unknown_provider', error: 'Unknown model provider' });
    const current = config.providers[provider];
    const model = typeof body?.model === 'string' ? body.model.trim() : current.model;
    if (!model) return json(res, 400, { ok: false, code: 'model_required', error: 'Select a model before saving' });
    let baseUrl;
    try {
      baseUrl = normalizeProviderBaseUrl(typeof body?.baseUrl === 'string' ? body.baseUrl : current.baseUrl, provider);
    } catch (error) {
      return json(res, 400, { ok: false, code: error.code || 'invalid_base_url', error: error.message });
    }
    if (model.length > 200 || /[\x00-\x1f]/.test(model)) return json(res, 400, { ok: false, code: 'invalid_model', error: 'Invalid model ID' });
    const newKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    if (newKey.length > 4096 || /[\r\n]/.test(newKey)) return json(res, 400, { ok: false, code: 'invalid_key', error: 'Invalid API key' });
    const oldKey = getProviderApiKey(provider);
    if (oldKey.key && !newKey && baseUrl !== current.baseUrl) {
      return json(res, 400, { ok: false, code: 'endpoint_key_required', error: 'Enter the key for the changed endpoint' });
    }
    const patch = {
      provider,
      providers: {
        [provider]: {
          baseUrl,
          model,
          pricing: Object.hasOwn(body || {}, 'pricing') ? body.pricing : current.pricing,
        },
      },
      ...(Array.isArray(body?.fallbackProviders) ? { fallbackProviders: body.fallbackProviders } : {}),
    };
    // Validate the entire selection before replacing a working credential.
    if (newKey) saveProviderApiKey(provider, newKey);
    let next;
    try {
      next = saveConfig(patch);
    } catch (error) {
      if (newKey) saveProviderApiKey(provider, oldKey.source === 'fuckpilot' ? oldKey.key : '');
      throw error;
    }
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, {
      ok: true,
      activeProvider: next.provider,
      profile: next.providers[next.provider],
      fallbackProviders: next.fallbackProviders,
      dailyTokenLimit: next.dailyTokenLimit,
    });
  }
  if (route === 'GET /api/v1/protocol') return json(res, 200, { ok: true, ...protocolDescriptor() });
  if (route === 'POST /api/v1/turns') {
    try {
      return json(res, 200, await protocolTurnV1(body, tFor()));
    } catch (err) {
      return adapterError(err);
    }
  }
  if (route === 'POST /api/v1/feedback/poll') {
    try {
      const status = protocolSessionStatus(body);
      const key = sessionKeyOf(status.adapter, status.sessionId);
      const cfg = loadConfig();
      const items = !cfg.enabled || cfg.adapters[status.adapter] === false || !status.feedback.length ? [] : updateState(state => {
        if (circuitOpen(state.sessions[key])) return [];
        const held = activeHumanHold(state, key);
        return pendingFeedback(state, key).filter(item => {
          if (held && !item.manual) return false;
          const r = readRecords().find(x => x.id === item.recordId);
          if (!r || recordKey(r) !== key || r.deliveredVia !== 'adapter-v1-queue') return false;
          if (r.deliveryStatus === 'queued') return transition(state, r.id, 'sending', { key });
          return ['sending', 'unconfirmed'].includes(r.deliveryStatus);
        });
      });
      return json(res, 200, {
        schema: status.schema, ok: true, adapter: status.adapter, sessionId: status.sessionId,
        stopped: status.stopped, stoppedAt: status.stoppedAt, items,
      });
    } catch (err) {
      return adapterError(err);
    }
  }
  if (route === 'POST /api/v1/feedback/ack') {
    try {
      const ack = protocolAck(body);
      const key = sessionKeyOf(ack.adapter, ack.sessionId);
      const acknowledged = updateState(state => {
        if (state.sessions[key]?.protocolStopped) return [];
        const queue = state.queue[key] || [];
        const ids = [];
        for (const id of ack.feedbackIds) {
          const item = queue.find(q => q.requiresAck && q.id === id && Date.now() - q.createdAt < FEEDBACK_MAX_AGE_MS);
          // Sync clients ACK the returned recordId. Queue clients must first poll.
          const r = readRecords().find(x => x.id === (item ? item.recordId : id));
          if (!r || recordKey(r) !== key || !['sending', 'unconfirmed'].includes(r.deliveryStatus) ||
              r.deliveredVia !== (item ? 'adapter-v1-queue' : 'adapter-v1-sync')) continue;
          const via = /^[a-z][a-z0-9_-]{0,31}$/i.test(ack.via) ? ack.via : 'adapter-v1';
          if (ack.delivered && r.deliveryStatus === 'sending') transition(state, r.id, 'sent', { key });
          if (transition(state, r.id, ack.delivered ? 'confirmed' : 'failed', { key, via, proof: 'host_ack', code: 'host_rejected' })) ids.push(id);
        }
        const remaining = queue.filter(item => !ids.includes(item.id));
        if (remaining.length) state.queue[key] = remaining;
        else delete state.queue[key];
        return ids;
      });
      return json(res, 200, { schema: ADAPTER_PROTOCOL, ok: true, acknowledged, missing: ack.feedbackIds.filter((id) => !acknowledged.includes(id)) });
    } catch (err) {
      return adapterError(err);
    }
  }
  if (route === 'GET /api/v1/session') {
    try {
      return json(res, 200, protocolSessionStatus(Object.fromEntries(url.searchParams)));
    } catch (err) {
      return adapterError(err);
    }
  }
  if (route === 'POST /api/v1/session/stop' || route === 'POST /api/v1/session/resume') {
    try {
      const { adapter, sessionId } = protocolSession(body);
      const key = sessionKeyOf(adapter, sessionId);
      const stopping = route.endsWith('/stop');
      const result = updateState(state => {
        if (stopping) {
          for (const q of state.queue[key] || []) {
            if (q.recordId) transition(state, q.recordId, 'failed', { key, code: 'queue_cancelled' });
          }
        }
        return setProtocolStopped(state, key, stopping);
      });
      onStateChange?.();
      return json(res, 200, { schema: ADAPTER_PROTOCOL, ok: true, adapter, sessionId, stopped: stopping, ...result });
    } catch (err) {
      return adapterError(err);
    }
  }
  if (route === 'POST /api/adapter/turn') {
    const t = tFor();
    try {
      return json(res, 200, await adapterTurn(body, t));
    } catch (err) {
      return adapterError(err, false);
    }
  }
  if (route === 'POST /api/webhooks/test') {
    const cfg = loadConfig();
    const t = tFor(cfg);
    let target = null;
    if (body?.id) {
      target = (cfg.webhooks || []).find((w) => w.id === String(body.id));
      if (!target) return json(res, 404, { ok: false, error: t('errWebhookNotFound'), code: 'webhook_not_found' });
    } else if (body?.webhook && typeof body.webhook === 'object') {
      try {
        target = sanitizeWebhooks([body.webhook], { strict: true })[0];
      } catch (err) {
        return json(res, 400, { ok: false, error: err.message, code: 'invalid_webhook' });
      }
    } else {
      return json(res, 400, { ok: false, error: t('errWebhookOrIdRequired'), code: 'webhook_or_id_required' });
    }
    const testLocale = normalizeUiLocale(body?.lang) || localeFor(cfg);
    const tw = serverT(testLocale);
    const sampleRecord = {
      ts: Date.now(),
      adapter: 'cursor',
      agentName: 'Cursor',
      severity: 4,
      crimes: ['fake_done'],
      claim: tw('webhookTestClaim'),
      roast: tw('webhookTestRoast'),
      whyMad: tw('webhookTestWhyMad'),
    };
    const result = await sendWebhook(target, sampleRecord, { locale: testLocale });
    return json(res, 200, result);
  }
  if (route === 'GET /api/backup/export') {
    const bundle = exportPortableBundle({ version: VERSION });
    return json(res, 200, bundle, {
      'Content-Disposition': 'attachment; filename="fuckpilot-bundle.json"',
    });
  }
  if (route === 'POST /api/backup/import') {
    try {
      const payload = body?.bundle && typeof body.bundle === 'object' ? body.bundle : body;
      const merge = body?.merge !== false;
      const result = importPortableBundle(payload, { merge });
      broadcast('config', {});
      onStateChange?.();
      return json(res, 200, result);
    } catch (err) {
      return json(res, 400, { ok: false, error: err.message, code: 'invalid_backup' });
    }
  }
  if (route === 'GET /api/data/summary') return json(res, 200, dataSummary());
  if (route === 'POST /api/data/clear-history') {
    if (body?.confirm !== true) {
      return json(res, 400, { ok: false, code: 'confirm_required', error: 'confirm:true is required to clear local history' });
    }
    const result = clearHistory({ confirm: true });
    if (result.ok) { broadcast('config', {}); onStateChange?.(); }
    return json(res, 200, result);
  }
  if (route === 'GET /api/doctor') {
    const report = await runDoctor({ verifyRemote: url.searchParams.get('remote') === '1' });
    return json(res, 200, report);
  }
  if (route === 'GET /api/repair/plan') {
    const remote = ['1', 'true'].includes(String(url.searchParams.get('remote') || ''));
    const plan = await planRepairs({ verifyRemote: remote, locale: localeFor() });
    return json(res, 200, { ...plan, ok: true, items: plan.items.map(publicRepairItem) });
  }
  if (route === 'POST /api/repair/apply') {
    const ids = Array.isArray(body?.ids) ? body.ids.filter((id) => typeof id === 'string').slice(0, 30) : null;
    const result = await applyRepairs({
      ids,
      confirm: body?.confirm === true,
      verifyRemote: body?.verifyRemote !== false,
      locale: localeFor(),
    });
    if (result.ok && result.results?.some((r) => r.ok)) {
      broadcast('config', {});
      onStateChange?.();
    }
    return json(res, 200, result);
  }
  if (route === 'POST /api/repair/rollback') {
    const journalId = typeof body?.journalId === 'string' ? body.journalId.slice(0, 80) : null;
    const result = await rollbackRepair({
      journalId,
      verifyRemote: body?.verifyRemote !== false,
      locale: localeFor(),
    });
    if (result.ok) {
      broadcast('config', {});
      onStateChange?.();
    }
    return json(res, 200, result);
  }
  if (route === 'POST /api/quick-setup') {
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    let keyResult = null;
    if (apiKey) {
      if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(apiKey)) return json(res, 200, { ok: false, code: 'key_format', key: { ok: false, reason: 'format' } });
      const cfg = loadConfig();
      if (!cfg.providers.deepseek.baseUrl) return json(res, 200, { ok: false, code: 'key_format', key: { ok: false, reason: 'invalid_base_url' } });
      const v = await verifyKey({ apiKey, ...cfg.providers.deepseek });
      if (!v.ok) return json(res, 200, { ok: false, code: 'key_invalid', key: { ok: false, reason: v.reason, status: v.status } });
      saveApiKey(apiKey, 'deepseek');
      broadcast('config', {});
      keyResult = { ok: true, masked: maskKey(apiKey) };
    }
    const result = await applyQuickSetup({ locale: localeFor(), verifyRemote: body?.verifyRemote !== false });
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ...result, key: keyResult });
  }
  if (route === 'POST /api/recommend/models') {
    try {
      const result = await recommendModels({ config: loadConfig(), records: readRecords() });
      return json(res, 200, publicRecommendation(result));
    } catch (err) {
      return json(res, 200, { ok: false, code: 'recommend_failed', error: err?.message || 'recommend_failed' });
    }
  }
  // Voluntary diagnostics: preview builds locally; send uploads only the previewed bytes, and only
  // when the dashboard says the user confirmed. Never reachable from the browser extension.
  if (route === 'POST /api/diagnostics/preview') {
    try {
      const cfg = loadConfig();
      const report = await buildDiagnosticReport({ note: typeof body.note === 'string' ? body.note : '', locale: normalizeUiLocale(localeFor(cfg)) || 'other' });
      const digest = rememberPreview(report);
      let host = '';
      try { host = new URL(diagnosticsEndpoint()).host; } catch {}
      return json(res, 200, { ok: true, report, digest, fileName: reportFileName(report), endpointHost: host });
    } catch (err) {
      log('diagnostics_preview_failed');
      return json(res, 500, { ok: false, code: err?.code === 'leak_check_failed' ? 'leak_check_failed' : 'preview_failed' });
    }
  }
  if (route === 'POST /api/diagnostics/send') {
    if (body.confirm !== true) return json(res, 400, { ok: false, code: 'confirmation_required' });
    const report = takePreview(body.digest);
    if (!report) return json(res, 409, { ok: false, code: 'preview_expired' });
    const result = await sendDiagnosticReport(report, { version: VERSION });
    log(result.ok ? 'diagnostics_sent' : `diagnostics_send_failed (${result.code})`);
    if (result.ok) forgetPreview(body.digest);
    return json(res, 200, result);
  }
  if (route === 'POST /api/tts/test') {
    const cfg = loadConfig();
    const records = readRecords();
    const latestRoast = records.filter(isCountedRoast).slice(-1)[0];
    const testLocale = normalizeUiLocale(body?.lang) || localeFor(cfg);
    const sampleText = serverT(testLocale)('ttsTestSample');
    const text = typeof body?.text === 'string' && body.text.trim()
      ? body.text.trim()
      : (latestRoast?.roast || sampleText);
    const testCfg = body?.tts && typeof body.tts === 'object' ? { ...cfg, tts: { ...cfg.tts, ...body.tts } } : cfg;
    const defaultLang = intlTag(testLocale);
    const r = await ttsCtrl.speak({
      text,
      lang: latestRoast?.lang || defaultLang,
      slang: resolveSpanish(cfg, { uiLocale: testLocale }).slang,
      severity: latestRoast?.severity ?? 4,
      fireLevel: latestRoast?.fireLevel ?? cfg.fireLevel ?? 4,
      anger: latestRoast?.anger ?? 65,
      persona: body?.persona || latestRoast?.persona || cfg.persona || 'zuan',
      agentName: latestRoast?.agentName || 'FuckPilot',
      config: testCfg,
      apiKey: getTtsApiKey().key,
      force: true,
    });
    return json(res, 200, r);
  }
  if (route === 'POST /api/tts/stop') {
    ttsCtrl.stop();
    return json(res, 200, { ok: true, status: ttsCtrl.getStatus() });
  }
  if (route === 'GET /api/tts/voices') {
    const cfg = loadConfig();
    const uiLocale = localeFor(cfg);
    const voices = await listVoices();
    const { backend } = detectSystemTts();
    let voiceLang = intlTag(uiLocale);
    let voiceSlang;
    if (cfg.language === 'es' || cfg.language === 'es-ES' || cfg.language === 'es-419' || String(uiLocale).startsWith('es')) {
      const sp = resolveSpanish(cfg, { uiLocale });
      voiceLang = sp.variant;
      voiceSlang = sp.slang;
    }
    const voiceForVariant = hasVoiceForVariant(voices, { lang: voiceLang, slang: voiceSlang });
    return json(res, 200, { ok: true, voices, backend, voiceForVariant });
  }
  if (route === 'POST /api/tts/key') {
    const apiKey = typeof body?.apiKey === 'string' ? body.apiKey.trim() : '';
    saveTtsApiKey(apiKey);
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, hasApiKey: Boolean(apiKey), masked: maskKey(apiKey) });
  }
  if (route === 'POST /api/key') {
    const apiKey = String(body.apiKey || '').trim();
    if (!/^sk-[A-Za-z0-9_-]{16,}$/.test(apiKey)) return json(res, 200, { ok: false, reason: 'format' });
    const cfg = loadConfig();
    if (!cfg.providers.deepseek.baseUrl) return json(res, 200, { ok: false, reason: 'invalid_base_url' });
    const v = await verifyKey({ apiKey, ...cfg.providers.deepseek });
    if (!v.ok) return json(res, 200, { ok: false, reason: v.reason, status: v.status });
    saveApiKey(apiKey, 'deepseek');
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, masked: maskKey(apiKey) });
  }
  if (route === 'POST /api/key/use-detected') {
    const apiKey = detectedKey(String(body.source || ''));
    if (!apiKey) return json(res, 200, { ok: false, reason: 'format' });
    const cfg = loadConfig();
    if (!cfg.providers.deepseek.baseUrl) return json(res, 200, { ok: false, reason: 'invalid_base_url' });
    const v = await verifyKey({ apiKey, ...cfg.providers.deepseek });
    if (!v.ok) return json(res, 200, { ok: false, reason: v.reason, status: v.status });
    saveApiKey(apiKey, 'deepseek');
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, masked: maskKey(apiKey) });
  }
  if (route === 'POST /api/key/delete') {
    saveApiKey('', 'deepseek');
    onStateChange?.();
    return json(res, 200, { ok: true });
  }
  if (route === 'POST /api/preview') {
    try { return json(res, 200, await preview(body, localeFor())); } catch (err) { return json(res, 200, { ok: false, reason: 'judge_error', code: 'preview_failed', judgeStatus: Number(err?.status) || 0 }); }
  }
  if (route === 'POST /api/anger/reset') {
    const now = Date.now();
    updateState((state) => {
      for (const s of Object.values(state.sessions || {})) {
        if (s && typeof s === 'object') {
          s.anger = 0;
          s.angerUpdatedAt = now;
        }
      }
    });
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, anger: angerSnapshot() });
  }
  if (route === 'POST /api/voice/parse') {
    return json(res, 200, { ok: true, samples: parseImportedRants(typeof body?.text === 'string' ? body.text : '') });
  }
  if (route === 'POST /api/voice/scan-local') {
    return json(res, 200, { ok: true, candidates: scanLocalRantCandidates() });
  }
  if (route === 'POST /api/voice/learn') {
    try {
      const { profile, usedLLM } = await learnVoiceProfile({
        samples: body?.samples,
        config: loadConfig(),
        apiKey: getApiKey().key,
        useLLM: body?.useLLM !== false,
      });
      if (body?.activate !== false) saveConfig({ persona: 'personal' });
      broadcast('config', {});
      onStateChange?.();
      return json(res, 200, { ok: true, profile, usedLLM });
    } catch (err) {
      const msg = err.code === 'voice_no_valid_samples' ? tFor()('errVoiceNoValidSamples') : err.message;
      return json(res, 400, { ok: false, error: msg, code: err.code || 'voice_learn_error' });
    }
  }
  if (route === 'POST /api/voice/update') {
    const profile = saveVoiceProfile({ ...(loadVoiceProfile() || {}), ...(body || {}) });
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, profile });
  }
  if (route === 'POST /api/voice/delete') {
    deleteVoiceProfile();
    if (loadConfig().persona === 'personal') saveConfig({ persona: DEFAULT_PERSONA });
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true });
  }
  if (route === 'POST /api/voice/evolve-reset') {
    const result = resetVoiceEvolution();
    if (!loadVoiceProfile() && loadConfig().persona === 'personal') saveConfig({ persona: DEFAULT_PERSONA });
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, ...result, profile: loadVoiceProfile() });
  }
  if (route === 'POST /api/voice/observe') {
    const cfg = loadConfig();
    const effectiveCfg = body?.force ? { ...cfg, voiceEvolution: true } : cfg;
    const result = observeUserBehavior({
      prompt: typeof body?.prompt === 'string' ? body.prompt : '',
      adapter: typeof body?.adapter === 'string' ? body.adapter : '',
      agentName: typeof body?.agentName === 'string' ? body.agentName : '',
      previousCrimes: Array.isArray(body?.previousCrimes) ? body.previousCrimes : [],
      previousSignals: Array.isArray(body?.previousSignals) ? body.previousSignals : [],
      turnsInSession: Number(body?.turnsInSession) || 1,
      config: effectiveCfg,
    });
    if (result.observed) {
      broadcast('config', {});
      onStateChange?.();
    }
    return json(res, 200, { ok: true, ...result });
  }
  if (route === 'GET /api/share-cards') {
    const id = url.searchParams.get('id');
    const allRecords = readRecords();
    const records = allRecords.filter(isCountedRoast);
    const pinnedIds = readState().pinnedMoments;
    if (id) {
      const card = buildShareCardForRecord(records, id, { pinnedIds, contextRecords: allRecords });
      return json(res, card ? 200 : 404, card ? { ok: true, card } : { ok: false, error: tFor()('errNotFound'), code: 'not_found' });
    }
    const rawLimit = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.round(rawLimit)) : 20;
    const rawFilter = url.searchParams.get('filter') || 'all';
    const filter = MOMENT_FILTERS.includes(rawFilter) ? rawFilter : 'all';
    const allCards = buildShareCards(records, { limit: 0, pinnedIds, contextRecords: allRecords });
    const cards = (filter === 'all' ? allCards : allCards.filter((c) => momentMatchesFilter(c, filter))).slice(0, limit);
    return json(res, 200, { ok: true, cards, counts: momentCounts(allCards) });
  }
  if (route === 'POST /api/share-cards/pin') {
    const recordId = String(body?.recordId || '').trim();
    if (!recordId) return json(res, 400, { ok: false, error: tFor()('errRecordIdRequired'), code: 'record_id_required' });
    const pinned = typeof body?.pinned === 'boolean' ? body.pinned : true;
    const result = setMomentPinned(recordId, pinned);
    broadcast('config', {});
    onStateChange?.();
    return json(res, 200, { ok: true, ...result });
  }
  if (route === 'GET /api/share-cards/export') {
    const format = url.searchParams.get('format') === 'json' ? 'json' : 'md';
    const rawFilter = url.searchParams.get('filter') || 'all';
    const filter = MOMENT_FILTERS.includes(rawFilter) ? rawFilter : 'all';
    const rawLimit = Number(url.searchParams.get('limit'));
    const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.round(rawLimit)) : 20;
    const cfg = loadConfig();
    const exportLang = url.searchParams.get('lang') || localeFor(cfg);
    const allRecords = readRecords();
    const cards = buildShareCards(allRecords.filter(isCountedRoast), { limit, pinnedIds: readState().pinnedMoments, filter, contextRecords: allRecords });
    if (format === 'json') {
      return json(res, 200, { ok: true, format: 'json', filter, count: cards.length, cards }, {
        'Content-Disposition': 'attachment; filename="fuckpilot-moments.json"',
      });
    }
    res.writeHead(200, {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Cache-Control': 'no-store',
      'Content-Disposition': 'attachment; filename="fuckpilot-moments.md"',
    });
    return res.end(renderMomentsMarkdown(cards, { lang: exportLang }));
  }
  if (route === 'GET /api/workshop') {
    return json(res, 200, { ok: true, catalog: WORKSHOP_CATALOG, installed: listInstalledPersonas() });
  }
  if (route === 'POST /api/workshop/install') {
    try {
      const r = installPersonaPack(body);
      broadcast('config', {});
      onStateChange?.();
      return json(res, 200, { ok: true, pack: r.pack, installed: listInstalledPersonas() });
    } catch (err) {
      return json(res, 400, { ok: false, error: err.message, code: 'workshop_install_error' });
    }
  }
  if (route === 'POST /api/workshop/create') {
    try {
      const r = installPersonaPack({ ...(body && typeof body === 'object' ? body : {}), schema: 'fuckpilot.persona.v1' });
      broadcast('config', {});
      onStateChange?.();
      return json(res, 200, { ok: true, pack: r.pack, shareCode: encodeShareCode(r.pack), installed: listInstalledPersonas() });
    } catch (err) {
      return json(res, 400, { ok: false, error: err.message, code: 'workshop_create_error' });
    }
  }
  if (route === 'POST /api/workshop/uninstall') {
    try {
      const r = uninstallPersonaPack(body?.id);
      broadcast('config', {});
      onStateChange?.();
      return json(res, 200, { ...r, installed: listInstalledPersonas() });
    } catch (err) {
      return json(res, 400, { ok: false, error: err.message, code: 'workshop_uninstall_error' });
    }
  }
  if (route === 'GET /api/workshop/export') {
    try {
      const id = url.searchParams.get('id') || '';
      const r = exportPersonaPack(id);
      return json(res, 200, { ok: true, ...r });
    } catch (err) {
      return json(res, 400, { ok: false, error: err.message, code: 'workshop_export_error' });
    }
  }
  if (route === 'GET /api/report') {
    const dateParam = url.searchParams.get('date');
    const periodParam = url.searchParams.get('period') || 'day';
    if (!REPORT_PERIODS.includes(periodParam)) return json(res, 400, { ok: false, error: tFor()('errInvalidDate'), code: 'invalid_period' });
    if (dateParam != null && !parseYmd(dateParam)) {
      return json(res, 400, { ok: false, error: tFor()('errInvalidDate'), code: 'invalid_date' });
    }
    const anchor = dateParam || localDate();
    return json(res, 200, buildReport(readRecords(), { period: periodParam, anchor }));
  }
  if (route === 'GET /api/meta/models') {
    const provider = String(url.searchParams.get('provider') || '');
    if (!isProviderId(provider)) return json(res, 400, { ok: false, code: 'unknown_provider' });
    const cfg = loadConfig();
    const profile = cfg.providers?.[provider] || {};
    const info = providerInfo(provider);
    const configuredModel = profile.model || info.defaultModel || '';
    const key = getProviderApiKey(provider).key || '';
    if (info.keyRequired && !key) return json(res, 200, { ok: false, code: 'missing_api_key', configuredModel });
    try {
      const listed = await listModels({
        provider,
        apiKey: key,
        baseUrl: profile.baseUrl || info.baseUrl,
        timeoutMs: 12000,
      });
      const models = [...new Set([configuredModel, ...(listed.models || [])].filter(Boolean))].slice(0, 300);
      return json(res, 200, { ok: true, provider, models, configuredModel });
    } catch (err) {
      return json(res, 200, { ok: false, code: 'models_unavailable', detail: String(err?.code || 'network_error'), configuredModel });
    }
  }
  if (route === 'POST /api/meta/review') {
    const recordId = typeof body?.recordId === 'string' ? body.recordId.trim() : '';
    if (!recordId) return json(res, 400, { ok: false, code: 'record_id_required' });
    const provider = typeof body?.provider === 'string' ? body.provider.trim() : '';
    const model = typeof body?.model === 'string' ? body.model.trim().slice(0, 200) : '';
    if (provider && !isProviderId(provider)) return json(res, 400, { ok: false, code: 'unknown_provider' });
    const result = await runMetaReview({ recordId, provider, model });
    if (result.ok) {
      saveConfig({ metaAuditor: { provider, model: provider ? model : '' } });
      broadcast('config', {});
      onStateChange?.();
      return json(res, 200, { ...result, shareCard: buildMetaShareCard(result.review) });
    }
    return json(res, 200, result);
  }
  if (route === 'POST /api/meta/delete') {
    const id = typeof body?.id === 'string' ? body.id.trim() : '';
    if (!id) return json(res, 400, { ok: false, code: 'id_required' });
    const result = deleteMetaReview(id);
    if (result.deleted) {
      broadcast('config', {});
      onStateChange?.();
    }
    return json(res, 200, result);
  }
  if (route === 'GET /api/last-sent') {
    try {
      const st = fs.statSync(fpPaths().lastSent);
      return json(res, 200, { ok: true, at: st.mtimeMs, text: fs.readFileSync(fpPaths().lastSent, 'utf8') });
    } catch {
      return json(res, 200, { ok: false, reason: 'nothing_sent_yet' });
    }
  }
  if (route === 'POST /api/extension/open') {
    return json(res, 200, openExtensionSetup());
  }
  if (route === 'POST /api/adapters/rescan') {
    resetHostPaths();
    const cfg = loadConfig();
    const wired = [];
    for (const a of Object.values(HOOK_ADAPTERS)) {
      try {
        if (a.detect().present && !a.isInstalled() && shouldAutoWireAdapter(a.id, cfg)) {
          a.install(adapterInstallOpts(a.id, cfg, { preserveCodex: true }));
          wired.push(a.name || a.id);
        }
      } catch (err) {
        log(`adapter rescan (${a.id}) failed: ${err.message}`);
      }
    }
    invalidateAdapterCache();
    onStateChange?.();
    return json(res, 200, { ok: true, adapters: adapterStatus(), wired, autoWire: cfg.autoWire !== false });
  }
  const m = /^POST \/api\/adapters\/([a-z-]+)\/(install|uninstall)$/.exec(route);
  if (m) {
    const a = HOOK_ADAPTERS[m[1]];
    if (!a) return json(res, 404, { error: tFor()('errUnknownAdapter'), code: 'unknown_adapter' });
    const cfg = loadConfig();
    const r = m[2] === 'install' ? a.install(adapterInstallOpts(a.id, cfg)) : a.uninstall();
    if (m[2] === 'install') recordAdapterWired(m[1]);
    else recordAdapterUnwired(m[1]);
    invalidateAdapterCache();
    onStateChange?.();
    return json(res, 200, { ok: true, result: r });
  }
  if (route === 'GET /api/events') {
    return openEventStream(req, res);
  }
  if (route === 'POST /api/shutdown') {
    json(res, 200, { ok: true });
    if (onShutdown) setTimeout(onShutdown, 100);
    else setTimeout(() => process.exit(0), 100);
    return;
  }
  return json(res, 404, { error: tFor()('errNotFound'), code: 'not_found' });
}
