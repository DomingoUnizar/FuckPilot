// Local daemon: dashboard, browser-extension bridge, roast-now hotkey. Binds 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fpPaths, DASHBOARD_DIR, EXTENSION_DIR } from '../paths.mjs';
import { loadConfig, saveConfig, getApiKey, saveApiKey, getTtsApiKey, saveTtsApiKey, maskKey, detectKeys, detectedKey } from '../config.mjs';
import { readState, readRecords, computeStats, computeDailyReport, updateState, updateRecord, todayBucket, setMomentPinned } from '../store.mjs';
import { adapterStatus, HOOK_ADAPTERS, WEB_ADAPTERS } from '../adapters/index.mjs';
import { isValidNodeCommand, defaultScriptPath } from '../adapters/common.mjs';
import { handleTurn, enqueue, latestSession, sessionKeyOf } from '../engine.mjs';
import { FIRE_LEVELS, LANGUAGES, CRIMES, DEFAULT_PERSONA, allPersonas } from '../catalog.mjs';
import { ANGER_STAGES, angerToFireLevel, currentAngerSummary } from '../anger.mjs';
import { loadVoiceProfile, saveVoiceProfile, deleteVoiceProfile, parseImportedRants, scanLocalRantCandidates, learnVoiceProfile, TRIGGER_LABELS, resetVoiceEvolution, observeUserBehavior } from '../voice.mjs';
import { STUBBORN_PATTERNS, stubbornStats } from '../stubborn.mjs';
import { SHARE_THEMES, buildShareCards, buildShareCardForRecord, redactForSocial, renderMomentsMarkdown } from '../share.mjs';
import { WORKSHOP_CATALOG, listInstalledPersonas, installPersonaPack, uninstallPersonaPack, exportPersonaPack, encodeShareCode } from '../workshop.mjs';
import { sanitizeWebhooks, sendWebhook, dispatchWebhooks } from '../webhook.mjs';
import { exportPortableBundle, importPortableBundle } from '../backup.mjs';
import { runDoctor } from '../doctor.mjs';
import { scrub } from '../privacy.mjs';
import { verifyKey } from '../deepseek.mjs';
import { composeMessage } from '../prompt.mjs';
import { judge } from '../judge.mjs';
import { resolveLanguage } from '../lang.mjs';
import { FP_MARK } from '../transcripts.mjs';
import { buildEvidence, renderCaseFile } from '../evidence.mjs';
import { appendLog, readJSON, localDate } from '../util.mjs';
import { writeDaemonInfo, openExtensionSetup } from '../installer.mjs';
import { startHotkey } from './hotkey.mjs';
import { SLOGANS } from '../brand.mjs';
import { createTtsController, detectSystemTts, listVoices } from '../tts.mjs';

const VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.json': 'application/json' };
const CONFIG_KEYS = [
  'enabled', 'fireLevel', 'angerMode', 'persona', 'language', 'minSeverity', 'maxChase',
  'sessionCooldownSec', 'maxRoastsPerSessionHour', 'dailyCallLimit', 'dailyBudgetUSD',
  'judgeMode', 'adapters', 'hotkey', 'uiLanguage', 'privacy', 'onboardingDone',
  'codexTrustAcknowledged', 'autoCheckUpdates',
  'stubbornDetector', 'voiceEvolution', 'desktopPet', 'desktopPetClickThrough', 'desktopPetPosition',
  'shareTheme', 'tts', 'webhooks',
];

function log(m) {
  appendLog(fpPaths().daemonLog, m);
}

function loadToken() {
  const file = path.join(fpPaths().home, 'daemon-token');
  let token = '';
  try { token = fs.readFileSync(file, 'utf8').trim(); } catch {}
  if (!/^[a-f0-9]{48}$/.test(token)) {
    token = crypto.randomBytes(24).toString('hex');
    fs.mkdirSync(fpPaths().home, { recursive: true });
    fs.writeFileSync(file, token, { mode: 0o600 });
  }
  return token;
}

function json(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(text);
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function catalog() {
  return { personas: allPersonas(), fireLevels: FIRE_LEVELS, languages: LANGUAGES, crimes: CRIMES, shareThemes: SHARE_THEMES };
}

function angerSnapshot(config = loadConfig(), state = readState(), voiceProfile = loadVoiceProfile()) {
  return {
    mode: config.angerMode,
    ...currentAngerSummary(state, { patience: voiceProfile?.patience || 'normal', ceiling: config.fireLevel }),
    stages: ANGER_STAGES,
  };
}

function petSnapshot(config, state, records, anger, latestSession) {
  const angerLevel = Math.max(0, Math.min(100, Number(anger?.level) || 0));
  const patience = Math.max(0, Math.min(100, 100 - angerLevel));
  const watchingAgent = anger?.activeSession?.agentName || latestSession?.agentName || '';
  const watchingAdapter = anger?.activeSession?.adapter || latestSession?.adapter || '';
  const today = localDate();
  const todayRoasts = (records || []).filter((r) => r && r.source !== 'preview' && r.verdict === 'roast' && r.ts && localDate(r.ts) === today).length;

  let mood = 'calm';
  if (!config.enabled) mood = 'paused';
  else if (angerLevel >= 85) mood = 'exploding';
  else if (angerLevel >= 60) mood = 'furious';
  else if (angerLevel >= 25) mood = 'annoyed';

  const latestRoast = (records || []).filter((r) => r && r.source !== 'preview' && r.verdict === 'roast' && r.roast).slice(-1)[0] || null;
  const line = mood === 'paused'
    ? '已暂停监工，暂不出手。'
    : angerLevel >= 25 && latestRoast?.roast
      ? latestRoast.roast
      : (anger?.stage?.sample?.zh || '盯梢中，敢糊弄就开喷。');
  const subline = watchingAgent
    ? `正盯着 ${watchingAgent} · 今日已喷 ${todayRoasts} 次`
    : `等待智能体开工 · 今日已喷 ${todayRoasts} 次`;

  return {
    enabled: config.desktopPet === true,
    clickThrough: config.desktopPetClickThrough !== false,
    position: config.desktopPetPosition || null,
    watchingAgent,
    watchingAdapter,
    patience,
    anger: angerLevel,
    mood,
    line,
    subline,
    todayRoasts,
  };
}

export function publicState({ ttsStatus = null } = {}) {
  const config = loadConfig();
  const state = readState();
  const records = readRecords();
  const voiceProfile = loadVoiceProfile();
  const key = getApiKey();
  const ttsKey = getTtsApiKey();
  const sysTts = detectSystemTts();
  const today = state.daily[localDate()] || { calls: 0, costUSD: 0, roasts: 0, passes: 0, inputTokens: 0, outputTokens: 0 };
  const webSeen = state.counters.webSeen || {};
  const adapters = adapterStatus().map((a) => (a.kind === 'browser' ? { ...a, lastSeen: webSeen[a.id] || 0, installed: !!webSeen[a.id] } : a));
  const sessions = Object.entries(state.sessions)
    .map(([k, s]) => ({ key: k, adapter: s.adapter, agentName: s.agentName, model: s.model || '', cwd: s.cwd || '', title: s.title || '', lastSeen: s.lastSeen || 0, chain: s.chain || 0, lastAction: s.lastAction || null, anger: s.anger || 0 }))
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .slice(0, 12);
  const anger = angerSnapshot(config, state, voiceProfile);
  const recent = records.filter((r) => r.source !== 'preview').slice(-80).reverse();
  return {
    version: VERSION,
    installMode: config.installMode || 'cli',
    now: Date.now(),
    // <app>/bin/fuckpilot.mjs -> <app>/extension
    extensionDir: config.installedScript ? path.join(path.dirname(path.dirname(config.installedScript)), 'extension') : EXTENSION_DIR,
    config: Object.fromEntries(Object.entries(config).filter(([k]) => !['installedScript'].includes(k))),
    key: { present: !!key.key, source: key.source, masked: maskKey(key.key), detected: key.key ? [] : detectKeys() },
    stats: computeStats(records),
    dailyReport: computeDailyReport(records),
    anger,
    pet: petSnapshot(config, state, records, anger, sessions[0]),
    tts: {
      ...config.tts,
      hasApiKey: Boolean(ttsKey.key),
      status: ttsStatus || { speaking: false, available: sysTts.available, backend: sysTts.backend, lastSpokenAt: 0, lastError: '' },
    },
    stubborn: {
      enabled: config.stubbornDetector !== false,
      patterns: STUBBORN_PATTERNS,
      stats: stubbornStats(records),
    },
    shareCards: buildShareCards(records, { limit: 12, pinnedIds: state.pinnedMoments }),
    pinnedMoments: state.pinnedMoments || [],
    workshop: {
      catalog: WORKSHOP_CATALOG,
      installed: listInstalledPersonas(),
    },
    voiceTriggers: TRIGGER_LABELS,
    voiceProfile,
    budget: { today, dailyCallLimit: config.dailyCallLimit, dailyBudgetUSD: config.dailyBudgetUSD },
    adapters,
    sessions,
    recent,
    counters: Object.fromEntries(Object.entries(state.counters).filter(([k]) => k !== 'webSeen')),
    catalog: catalog(),
    brand: { slogans: SLOGANS },
  };
}

// Canned cases used only by the "试骂 / preview" button when there is no real case yet. They are labeled as
// samples in the UI and the result is never written to the stats.
const SAMPLE_CASES = {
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
};

async function preview(body) {
  const config = loadConfig();
  const { key } = getApiKey();
  if (!key) return { ok: false, reason: 'no_key' };
  const cfg = { ...config };
  const personas = allPersonas();
  if (body.persona && personas[body.persona]) cfg.persona = body.persona;
  if (body.fireLevel) cfg.fireLevel = Math.min(5, Math.max(1, Number(body.fireLevel) || cfg.fireLevel));
  if (body.angerMode === 'progressive' || body.angerMode === 'fixed') cfg.angerMode = body.angerMode;
  if (body.language && LANGUAGES[body.language]) cfg.language = body.language;
  const today = readState().daily[localDate()] || { calls: 0, costUSD: 0 };
  if (today.calls >= cfg.dailyCallLimit || today.costUSD >= cfg.dailyBudgetUSD) return { ok: false, reason: 'daily_budget' };

  const simAnger = body.anger != null && Number.isFinite(Number(body.anger))
    ? Math.min(100, Math.max(0, Math.round(Number(body.anger))))
    : null;
  const effectiveFireLevel = simAnger != null
    ? angerToFireLevel(simAnger, { ceiling: cfg.fireLevel })
    : cfg.fireLevel;

  // the sample follows the dashboard's language; the roast follows the configured / detected one
  const sample = SAMPLE_CASES[body.lang === 'en' ? 'en' : 'zh'];
  const ev = buildEvidence({ items: sample.items });
  const lang = resolveLanguage(cfg, { request: ev.request });
  const caseFile = renderCaseFile(ev, { agentLabel: '某 AI 编程智能体（示例案情）', forced: true, fireLevel: effectiveFireLevel, privacy: { mode: cfg.privacy, literals: [key] } });
  // same pipeline as a real roast (including the tone rewrite), so the preview shows what agents will get
  const v = await judge({ config: cfg, apiKey: key, caseFile, fireLevel: effectiveFireLevel, forced: true, lang, anger: cfg.angerMode === 'progressive' ? simAnger : null, label: 'preview' });
  updateState((state) => {
    const b = todayBucket(state);
    b.calls += v.calls || 1;
    b.costUSD = Math.round((b.costUSD + (v.costUSD || 0)) * 1e6) / 1e6;
    b.inputTokens += v.usage?.prompt_tokens || 0;
    b.outputTokens += v.usage?.completion_tokens || 0;
  });
  const verdict = { verdict: v.verdict, severity: v.severity, crimes: v.crimes, roast: v.roast, whyMad: v.whyMad, evidence: v.evidence, summary: v.summary, rewritten: v.rewritten, lang };
  return { ok: true, sample: true, message: composeMessage({ roast: v.roast, lang }), verdict, costUSD: v.costUSD };
}

// --- web (browser extension) -------------------------------------------------------

const WEB_PLATFORM_MAP = {
  chatgpt: { adapter: 'chatgpt-web', platform: 'chatgpt.com' },
  claude: { adapter: 'claude-web', platform: 'claude.ai' },
  gemini: { adapter: 'gemini-web', platform: 'gemini.google.com' },
  deepseek: { adapter: 'deepseek-web', platform: 'chat.deepseek.com' },
};

function webPlatformInfo(platform) {
  return WEB_PLATFORM_MAP[platform] || WEB_PLATFORM_MAP.chatgpt;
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

async function webTurn(body) {
  const info = webPlatformInfo(body.platform);
  const adapter = info.adapter;
  const conversationId = String(body.conversationId || '').slice(0, 120) || 'new';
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
  return { action: result.action, message: result.message || '', reason: result.reason || '', recordId: result.record?.id || null };
}

// --- open adapter turn API ---------------------------------------------------------

function normalizeAdapterItems(body) {
  if (Array.isArray(body.items) && body.items.length > 0) {
    return body.items
      .filter((it) => it && typeof it === 'object')
      .map((it) => {
        if (it.kind === 'tool') {
          return {
            kind: 'tool',
            name: String(it.name || 'tool').slice(0, 80),
            input: typeof it.input === 'string' ? it.input : JSON.stringify(it.input ?? ''),
            output: typeof it.output === 'string' ? it.output : JSON.stringify(it.output ?? ''),
            isError: Boolean(it.isError),
            exitCode: it.exitCode != null ? Number(it.exitCode) : null,
          };
        }
        const text = String(it.text || '');
        if (it.kind === 'user') {
          const isFp = Boolean(it.fromFuckPilot) || text.includes(FP_MARK);
          return { kind: 'user', text, human: it.human !== undefined ? Boolean(it.human) && !isFp : !isFp, fromFuckPilot: isFp };
        }
        return { kind: it.kind === 'system' ? 'system' : 'assistant', text, fromFuckPilot: Boolean(it.fromFuckPilot) || text.includes(FP_MARK) };
      });
  }
  const items = [];
  const reqText = String(body.request ?? body.lastUserInput ?? '').slice(0, 12000);
  if (reqText.trim()) {
    const isFp = reqText.includes(FP_MARK);
    items.push({ kind: 'user', text: reqText, human: !isFp, fromFuckPilot: isFp });
  }
  if (Array.isArray(body.actions)) {
    for (const a of body.actions.slice(-40)) {
      if (!a || typeof a !== 'object') continue;
      items.push({
        kind: 'tool',
        name: String(a.name || 'tool').slice(0, 80),
        input: typeof a.input === 'string' ? a.input : JSON.stringify(a.input ?? ''),
        output: typeof a.output === 'string' ? a.output : JSON.stringify(a.output ?? ''),
        isError: Boolean(a.isError) || (a.exitCode != null && Number(a.exitCode) !== 0),
        exitCode: a.exitCode != null ? Number(a.exitCode) : null,
      });
    }
  }
  const finalMsg = String(body.finalMessage ?? body.lastAssistantMessage ?? '').slice(0, 20000);
  if (finalMsg.trim()) {
    items.push({ kind: 'assistant', text: finalMsg });
  }
  return items;
}

async function adapterTurn(body) {
  const adapter = String(body?.adapter || '').trim().slice(0, 64);
  if (!adapter) {
    const err = new Error('adapter is required');
    err.status = 400;
    throw err;
  }
  const sessionId = String(body.sessionId || 'default').slice(0, 120);
  const items = normalizeAdapterItems(body);
  const finalMsg = String(body.finalMessage ?? body.lastAssistantMessage ?? '');
  const reqText = String(body.request ?? body.lastUserInput ?? '');
  const result = await handleTurn({
    adapter,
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
  if (result.action === 'roast' && result.record?.id && (body.delivered === true || body.markDelivered === true)) {
    const deliveredVia = String(body.deliveredVia || 'api').slice(0, 40);
    const deliveredAt = Date.now();
    updateRecord(result.record.id, { delivered: true, deliveredVia, deliveredAt });
    result.record.delivered = true;
    result.record.deliveredVia = deliveredVia;
    result.record.deliveredAt = deliveredAt;
  }
  return {
    ok: true,
    action: result.action,
    message: result.message || '',
    reason: result.reason || '',
    record: result.record || null,
  };
}

// --- snapshot export -------------------------------------------------------------------

function scrubSnapshotText(text) {
  return redactForSocial(scrub(String(text ?? ''))).text;
}

function scrubStubbornnessList(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => {
    if (typeof item === 'string') return /^[a-z0-9_]+$/i.test(item) ? item : scrubSnapshotText(item);
    if (!item || typeof item !== 'object') return item;
    const next = { ...item };
    if (next.matchedPhrase != null) next.matchedPhrase = scrubSnapshotText(next.matchedPhrase);
    if (next.contextReason != null) next.contextReason = scrubSnapshotText(next.contextReason);
    return next;
  });
}

function scrubCountMapKeys(map) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return {};
  const out = {};
  for (const [k, v] of Object.entries(map)) {
    const key = scrubSnapshotText(k).trim();
    if (!key) continue;
    out[key] = (out[key] || 0) + (Number(v) || 0);
  }
  return out;
}

export function redactVoiceProfile(vp) {
  if (!vp || typeof vp !== 'object') return null;
  const evo = vp.evolution && typeof vp.evolution === 'object' ? vp.evolution : null;
  return {
    ...vp,
    tone: vp.tone ? scrubSnapshotText(vp.tone) : '',
    summary: vp.summary ? scrubSnapshotText(vp.summary) : '',
    catchphrases: Array.isArray(vp.catchphrases) ? vp.catchphrases.map(scrubSnapshotText) : [],
    habits: Array.isArray(vp.habits) ? vp.habits.map(scrubSnapshotText) : [],
    avoid: Array.isArray(vp.avoid) ? vp.avoid.map(scrubSnapshotText) : [],
    samples: Array.isArray(vp.samples) ? vp.samples.map(scrubSnapshotText) : [],
    evolution: evo
      ? {
          ...evo,
          swears: scrubCountMapKeys(evo.swears),
          catchphrases: scrubCountMapKeys(evo.catchphrases),
          abandonment: evo.abandonment
            ? {
                ...evo.abandonment,
                cues: Array.isArray(evo.abandonment.cues) ? evo.abandonment.cues.map(scrubSnapshotText) : [],
              }
            : evo.abandonment,
          recentHighlights: Array.isArray(evo.recentHighlights) ? evo.recentHighlights.map(scrubSnapshotText) : [],
        }
      : undefined,
  };
}

/**
 * Write a read-only copy of the cockpit: the dashboard files plus a state.json of the real
 * records. `redact` drops prompts, claims, evidence and paths so the folder can be shared.
 */
export function exportSnapshot(outDir, { redact = false } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  for (const f of fs.readdirSync(DASHBOARD_DIR)) {
    const src = path.join(DASHBOARD_DIR, f);
    if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(outDir, f));
  }
  const st = publicState();
  st.key = { present: st.key.present, source: st.key.present ? 'set' : 'none', masked: '', detected: [] };
  st.snapshot = { generatedAt: Date.now(), redacted: redact };
  if (redact) {
    st.recent = st.recent.map(({ request, claim, evidence, cwd, sessionId, ...r }) => ({
      ...r,
      request: '',
      claim: '',
      evidence: '',
      cwd: '',
      roast: r.roast ? scrubSnapshotText(r.roast) : r.roast,
      whyMad: r.whyMad ? scrubSnapshotText(r.whyMad) : r.whyMad,
      summary: r.summary ? scrubSnapshotText(r.summary) : r.summary,
      message: r.message ? scrubSnapshotText(r.message) : r.message,
      stubbornness: scrubStubbornnessList(r.stubbornness),
    }));
    if (Array.isArray(st.shareCards)) {
      st.shareCards = st.shareCards.map((c) => ({
        ...c,
        stubbornness: scrubStubbornnessList(c.stubbornness),
      }));
    }
    if (st.stats?.best?.roast) {
      st.stats.best = { ...st.stats.best, roast: scrubSnapshotText(st.stats.best.roast) };
    }
    if (Array.isArray(st.stats?.leaderboard)) {
      st.stats.leaderboard = st.stats.leaderboard.map((b) => (
        b?.worst?.roast ? { ...b, worst: { ...b.worst, roast: scrubSnapshotText(b.worst.roast) } } : b
      ));
    }
    if (st.dailyReport?.bestRoast?.roast) {
      st.dailyReport.bestRoast = { ...st.dailyReport.bestRoast, roast: scrubSnapshotText(st.dailyReport.bestRoast.roast) };
    }
    if (st.pet?.line) {
      st.pet = { ...st.pet, line: scrubSnapshotText(st.pet.line) };
    }
    if (st.tts) {
      st.tts = { ...st.tts, hasApiKey: false, endpoint: st.tts.endpoint ? '[redacted]' : '' };
    }
    if (st.config?.tts) {
      st.config.tts = { ...st.config.tts, endpoint: st.config.tts.endpoint ? '[redacted]' : '' };
    }
    if (Array.isArray(st.config?.webhooks)) {
      st.config.webhooks = st.config.webhooks.map((w) => ({ ...w, url: '[REDACTED webhook]' }));
    }
    st.sessions = [];
    st.extensionDir = '';
    st.voiceProfile = null;
    st.adapters = st.adapters.map(({ configPath, ...a }) => ({ ...a, configPath: '' }));
  }
  fs.writeFileSync(path.join(outDir, 'state.json'), JSON.stringify(st, null, 2));
  return { dir: outDir, records: st.recent.length };
}

// --- roast now (hotkey) -----------------------------------------------------------------

export async function roastNow() {
  const state = readState();
  const target = latestSession(state);
  if (!target) return { ok: false, reason: 'no_active_session' };
  const s = target.s;
  const adapter = s.adapter;
  const evt = {
    adapter,
    sessionId: s.sessionId || target.key.split(':').slice(1).join(':'),
    cwd: s.cwd,
    model: s.model,
    forced: true,
    trigger: 'hotkey',
  };
  if (WEB_ADAPTERS[adapter]) evt.items = s.lastTurn?.items || [];
  else evt.transcriptPath = s.transcriptPath;
  const result = await handleTurn(evt);
  if (result.action !== 'roast') return { ok: false, reason: result.reason || 'nothing_to_roast', target: target.key };
  const message = result.message;
  if (adapter === 'antigravity') {
    const sent = await HOOK_ADAPTERS.antigravity.sendAsUser(evt.sessionId, message);
    updateRecord(result.record.id, { delivered: sent.ok, deliveredVia: 'agentapi', deliveredAt: Date.now(), deliveryError: sent.ok ? undefined : sent.error });
    return { ok: sent.ok, target: target.key, delivery: sent.ok ? 'sent' : 'failed', error: sent.error, message };
  }
  enqueue(target.key, { text: message, recordId: result.record.id, lang: result.record.lang });
  updateRecord(result.record.id, { delivered: false, deliveredVia: 'queued' });
  return { ok: true, target: target.key, delivery: 'queued', message };
}

// --- server -----------------------------------------------------------------------

function adapterInstallOpts(adapterId, cfg, { preserveCodex = false } = {}) {
  const opts = cfg.installedScript ? { script: cfg.installedScript } : {};
  if (cfg.installMode === 'desktop' && cfg.installedRuntime && fs.existsSync(cfg.installedRuntime)) {
    opts.nodeOnPath = null;
    opts.nodePath = cfg.installedRuntime;
    if (preserveCodex && adapterId === 'codex') {
      const script = cfg.installedScript || defaultScriptPath();
      opts.preserveValid = (h) => isValidNodeCommand(h?.command, script);
    }
  }
  return opts;
}

export async function startServer({ port: wantedPort, quiet = false, enableHotkey = true, onShutdown = null, onStateChange = null, manageSignals = true } = {}) {
  const config = loadConfig();
  const token = loadToken();
  const clients = new Set();
  const envPort = Number(process.env.FUCKPILOT_PORT);
  const startPort = wantedPort || (Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535 ? envPort : 0) || config.port;
  let port = startPort;

  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  function authorized(req, url) {
    const origin = req.headers.origin || '';
    if (/^(chrome|moz|ms-browser)-extension:\/\//.test(origin)) return 'extension';
    if (req.headers['x-fuckpilot-token'] === token) return 'token';
    // EventSource cannot send headers; the dashboard passes the token in the query for the event stream only
    if (url.pathname === '/api/events' && url.searchParams.get('token') === token) return 'token';
    return null;
  }

  function broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      try { res.write(payload); } catch {}
    }
  }

  const ttsCtrl = createTtsController({
    onEvent: (ev) => broadcast('tts', ev),
  });

  // watch the verdict log so open dashboards update live
  let lastSize = 0;
  let lastRecordId = readRecords({ limit: 1 })[0]?.id || null;
  try { lastSize = fs.statSync(fpPaths().records).size; } catch {}
  const watcher = setInterval(() => {
    let size = 0;
    try { size = fs.statSync(fpPaths().records).size; } catch {}
    if (size !== lastSize) {
      lastSize = size;
      const tail = readRecords({ limit: 10 });
      const last = tail[tail.length - 1] || null;
      broadcast('record', last);
      onStateChange?.();
      if (last && last.id !== lastRecordId) {
        const prevIdx = lastRecordId ? tail.findIndex((r) => r.id === lastRecordId) : -1;
        const fresh = prevIdx >= 0 ? tail.slice(prevIdx + 1) : [last];
        lastRecordId = last.id;
        const latestRoast = fresh.filter((r) => r && r.source !== 'preview' && r.verdict === 'roast').slice(-1)[0];
        if (latestRoast) {
          const cfg = loadConfig();
          if (Array.isArray(cfg.webhooks) && cfg.webhooks.length) {
            dispatchWebhooks(latestRoast, { config: cfg }).catch(() => {});
          }
          if (cfg.tts?.enabled) {
            ttsCtrl.speak({
              text: latestRoast.roast || latestRoast.message,
              lang: latestRoast.lang || 'zh-CN',
              severity: latestRoast.severity ?? 3,
              fireLevel: latestRoast.fireLevel ?? cfg.fireLevel ?? 3,
              anger: latestRoast.anger ?? 0,
              agentName: latestRoast.agentName || latestRoast.adapter || '',
              config: cfg,
              apiKey: getTtsApiKey().key,
            }).catch(() => {});
          }
        }
      }
    }
  }, 1200);
  watcher.unref();

  const server = http.createServer(async (req, res) => {
    try {
      if (!allowedHosts().has(String(req.headers.host || '').toLowerCase())) {
        res.writeHead(421, { 'Content-Type': 'text/plain' });
        return res.end('misdirected request');
      }
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const origin = req.headers.origin || '';
      const extHeaders = /^(chrome|moz)-extension:\/\//.test(origin)
        ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', Vary: 'Origin' }
        : {};
      if (req.method === 'OPTIONS') {
        res.writeHead(204, extHeaders);
        return res.end();
      }

      if (url.pathname === '/api/ping') return json(res, 200, { ok: true, app: 'fuckpilot', version: VERSION }, extHeaders);

      if (url.pathname.startsWith('/api/')) {
        const who = authorized(req, url);
        if (!who) return json(res, 403, { error: 'forbidden' });
        const body = req.method === 'POST' ? await readBody(req) : {};
        const route = `${req.method} ${url.pathname}`;

        // routes the browser extension may call
        if (route === 'POST /api/web/hello') {
          updateState((state) => { (state.counters.webSeen ||= {})[webAdapterId(body.platform)] = Date.now(); });
          const c = loadConfig();
          return json(res, 200, { ok: true, enabled: c.enabled && c.adapters[webAdapterId(body.platform)] !== false, hasKey: !!getApiKey().key, version: VERSION }, extHeaders);
        }
        if (route === 'POST /api/web/turn') return json(res, 200, await webTurn(body), extHeaders);
        if (route === 'POST /api/web/delivered') {
          if (body.recordId) updateRecord(String(body.recordId), { delivered: !!body.ok, deliveredVia: 'extension', deliveredAt: Date.now(), deliveryError: body.ok ? undefined : String(body.error || '').slice(0, 300) });
          return json(res, 200, { ok: true }, extHeaders);
        }
        if (route === 'GET /api/web/pending') {
          const platform = url.searchParams.get('platform');
          const conv = url.searchParams.get('conversationId') || '';
          const key = sessionKeyOf(webAdapterId(platform), conv);
          const { takeQueued } = await import('../engine.mjs');
          const items = takeQueued(key);
          return json(res, 200, { items: items || [] }, extHeaders);
        }
        if (route === 'POST /api/roast-now') {
          const r = await roastNow();
          log(`roast-now (${who}): ${r.ok ? `${r.delivery} -> ${r.target}` : `skipped: ${r.reason}`}`);
          return json(res, 200, r, extHeaders);
        }
        if (who === 'extension') return json(res, 403, { error: 'dashboard only' }, extHeaders);

        // dashboard-only routes
        if (route === 'GET /api/state') return json(res, 200, publicState({ ttsStatus: ttsCtrl.getStatus() }));
        if (route === 'POST /api/config') {
          const patch = Object.fromEntries(Object.entries(body || {}).filter(([k]) => CONFIG_KEYS.includes(k)));
          if (patch.webhooks !== undefined) {
            try {
              patch.webhooks = sanitizeWebhooks(patch.webhooks, { strict: true });
            } catch (err) {
              return json(res, 400, { ok: false, error: err.message });
            }
          }
          const updated = saveConfig(patch);
          if (patch.tts && updated.tts?.enabled === false) ttsCtrl.stop();
          broadcast('config', {});
          onStateChange?.();
          return json(res, 200, { ok: true, config: updated });
        }
        if (route === 'POST /api/adapter/turn') {
          try {
            return json(res, 200, await adapterTurn(body));
          } catch (err) {
            return json(res, err.status || 400, { ok: false, error: err.message });
          }
        }
        if (route === 'POST /api/webhooks/test') {
          const cfg = loadConfig();
          let target = null;
          if (body?.id) {
            target = (cfg.webhooks || []).find((w) => w.id === String(body.id));
            if (!target) return json(res, 404, { ok: false, error: 'Webhook not found' });
          } else if (body?.webhook && typeof body.webhook === 'object') {
            try {
              target = sanitizeWebhooks([body.webhook], { strict: true })[0];
            } catch (err) {
              return json(res, 400, { ok: false, error: err.message });
            }
          } else {
            return json(res, 400, { ok: false, error: 'webhook or id is required' });
          }
          const uiLang = body?.lang === 'en' ? 'en' : body?.lang === 'zh' ? 'zh' : (cfg.uiLanguage === 'en' ? 'en' : 'zh');
          const sampleRecord = {
            ts: Date.now(),
            adapter: 'cursor',
            agentName: 'Cursor',
            severity: 4,
            crimes: ['fake_done'],
            claim: uiLang === 'en' ? 'All tests pass ✅' : '已修复，所有测试通过 ✅',
            roast: uiLang === 'en'
              ? 'FuckPilot Webhook test: tests did not even run and it claimed done.'
              : 'FuckPilot Webhook 测试：测试一眼没跑就敢喊全过了？',
            whyMad: uiLang === 'en' ? 'Redacted webhook test notification' : '已脱敏的 Webhook 连通性测试通知',
          };
          const result = await sendWebhook(target, sampleRecord);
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
            return json(res, 400, { ok: false, error: err.message });
          }
        }
        if (route === 'GET /api/doctor') {
          const report = await runDoctor({ verifyRemote: url.searchParams.get('remote') === '1' });
          return json(res, 200, report);
        }
        if (route === 'POST /api/tts/test') {
          const cfg = loadConfig();
          const records = readRecords();
          const latestRoast = records.filter((r) => r && r.source !== 'preview' && r.verdict === 'roast' && r.roast).slice(-1)[0];
          const uiLang = body?.lang === 'en' ? 'en' : body?.lang === 'zh' ? 'zh' : (cfg.uiLanguage === 'en' ? 'en' : 'zh');
          const sampleText = uiLang === 'en'
            ? 'Are you kidding me? You skipped the tests again and told me everything passes?'
            : '不是吧，测试都没跑就敢跟我说全过了？长点记性行不行！';
          const text = typeof body?.text === 'string' && body.text.trim()
            ? body.text.trim()
            : (latestRoast?.roast || sampleText);
          const testCfg = body?.tts && typeof body.tts === 'object' ? { ...cfg, tts: { ...cfg.tts, ...body.tts } } : cfg;
          const r = await ttsCtrl.speak({
            text,
            lang: latestRoast?.lang || (uiLang === 'en' ? 'en' : 'zh-CN'),
            severity: latestRoast?.severity ?? 4,
            fireLevel: latestRoast?.fireLevel ?? cfg.fireLevel ?? 4,
            anger: latestRoast?.anger ?? 65,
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
          const voices = await listVoices();
          const { backend } = detectSystemTts();
          return json(res, 200, { ok: true, voices, backend });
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
          const v = await verifyKey({ apiKey, baseUrl: cfg.baseUrl, model: cfg.model });
          if (!v.ok) return json(res, 200, { ok: false, reason: v.reason, status: v.status });
          saveApiKey(apiKey);
          broadcast('config', {});
          onStateChange?.();
          return json(res, 200, { ok: true, masked: maskKey(apiKey) });
        }
        if (route === 'POST /api/key/use-detected') {
          const apiKey = detectedKey(String(body.source || ''));
          if (!apiKey) return json(res, 200, { ok: false, reason: 'format' });
          const cfg = loadConfig();
          const v = await verifyKey({ apiKey, baseUrl: cfg.baseUrl, model: cfg.model });
          if (!v.ok) return json(res, 200, { ok: false, reason: v.reason, status: v.status });
          saveApiKey(apiKey);
          broadcast('config', {});
          onStateChange?.();
          return json(res, 200, { ok: true, masked: maskKey(apiKey) });
        }
        if (route === 'POST /api/key/delete') {
          saveApiKey('');
          onStateChange?.();
          return json(res, 200, { ok: true });
        }
        if (route === 'POST /api/preview') {
          try { return json(res, 200, await preview(body)); } catch (err) { return json(res, 200, { ok: false, reason: 'judge_error', error: err.message }); }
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
            return json(res, 400, { ok: false, error: err.message });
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
          const records = readRecords();
          const pinnedIds = readState().pinnedMoments;
          if (id) {
            const card = buildShareCardForRecord(records, id, { pinnedIds });
            return json(res, card ? 200 : 404, card ? { ok: true, card } : { ok: false, error: 'not found' });
          }
          const rawLimit = Number(url.searchParams.get('limit'));
          const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.round(rawLimit)) : 20;
          const rawFilter = url.searchParams.get('filter') || 'all';
          const filter = ['all', 'pinned', 'stubborn'].includes(rawFilter) ? rawFilter : 'all';
          return json(res, 200, { ok: true, cards: buildShareCards(records, { limit, pinnedIds, filter }) });
        }
        if (route === 'POST /api/share-cards/pin') {
          const recordId = String(body?.recordId || '').trim();
          if (!recordId) return json(res, 400, { ok: false, error: 'recordId is required' });
          const pinned = typeof body?.pinned === 'boolean' ? body.pinned : true;
          const result = setMomentPinned(recordId, pinned);
          broadcast('config', {});
          onStateChange?.();
          return json(res, 200, { ok: true, ...result });
        }
        if (route === 'GET /api/share-cards/export') {
          const format = url.searchParams.get('format') === 'json' ? 'json' : 'md';
          const rawFilter = url.searchParams.get('filter') || 'all';
          const filter = ['all', 'pinned', 'stubborn'].includes(rawFilter) ? rawFilter : 'all';
          const rawLimit = Number(url.searchParams.get('limit'));
          const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(100, Math.round(rawLimit)) : 20;
          const cfg = loadConfig();
          const exportLang = url.searchParams.get('lang') || (cfg.uiLanguage === 'en' ? 'en' : 'zh');
          const cards = buildShareCards(readRecords(), { limit, pinnedIds: readState().pinnedMoments, filter });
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
            return json(res, 400, { ok: false, error: err.message });
          }
        }
        if (route === 'POST /api/workshop/create') {
          try {
            const r = installPersonaPack({ ...(body && typeof body === 'object' ? body : {}), schema: 'fuckpilot.persona.v1' });
            broadcast('config', {});
            onStateChange?.();
            return json(res, 200, { ok: true, pack: r.pack, shareCode: encodeShareCode(r.pack), installed: listInstalledPersonas() });
          } catch (err) {
            return json(res, 400, { ok: false, error: err.message });
          }
        }
        if (route === 'POST /api/workshop/uninstall') {
          try {
            const r = uninstallPersonaPack(body?.id);
            broadcast('config', {});
            onStateChange?.();
            return json(res, 200, { ...r, installed: listInstalledPersonas() });
          } catch (err) {
            return json(res, 400, { ok: false, error: err.message });
          }
        }
        if (route === 'GET /api/workshop/export') {
          try {
            const id = url.searchParams.get('id') || '';
            const r = exportPersonaPack(id);
            return json(res, 200, { ok: true, ...r });
          } catch (err) {
            return json(res, 400, { ok: false, error: err.message });
          }
        }
        if (route === 'GET /api/report') {
          const dateParam = url.searchParams.get('date');
          if (dateParam != null) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) return json(res, 400, { ok: false, error: 'invalid date' });
            const [y, m, d] = dateParam.split('-').map(Number);
            const dt = new Date(Date.UTC(y, m - 1, d));
            if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
              return json(res, 400, { ok: false, error: 'invalid date' });
            }
          }
          return json(res, 200, computeDailyReport(readRecords(), { date: dateParam || localDate() }));
        }
        if (route === 'GET /api/last-sent') {
          // the exact text of the last DeepSeek request (already redacted), so nobody has to take our word for it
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
          const cfg = loadConfig();
          for (const a of Object.values(HOOK_ADAPTERS)) {
            try {
              if (a.detect().present && !a.isInstalled()) {
                a.install(adapterInstallOpts(a.id, cfg, { preserveCodex: true }));
              }
            } catch (err) {
              log(`adapter rescan (${a.id}) failed: ${err.message}`);
            }
          }
          onStateChange?.();
          return json(res, 200, { ok: true, adapters: adapterStatus() });
        }
        const m = /^POST \/api\/adapters\/([a-z-]+)\/(install|uninstall)$/.exec(route);
        if (m) {
          const a = HOOK_ADAPTERS[m[1]];
          if (!a) return json(res, 404, { error: 'unknown adapter' });
          const cfg = loadConfig();
          const r = m[2] === 'install' ? a.install(adapterInstallOpts(a.id, cfg)) : a.uninstall();
          onStateChange?.();
          return json(res, 200, { ok: true, result: r });
        }
        if (route === 'GET /api/events') {
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
          res.write(`event: hello\ndata: {}\n\n`);
          clients.add(res);
          const ka = setInterval(() => { try { res.write(': ka\n\n'); } catch {} }, 20000);
          req.on('close', () => { clearInterval(ka); clients.delete(res); });
          return;
        }
        if (route === 'POST /api/shutdown') {
          json(res, 200, { ok: true });
          if (onShutdown) setTimeout(onShutdown, 100);
          else setTimeout(() => process.exit(0), 100);
          return;
        }
        return json(res, 404, { error: 'not found' });
      }

      // static dashboard
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const file = path.join(DASHBOARD_DIR, path.normalize(rel).replace(/^([/\\])+/, ''));
      if (!file.startsWith(DASHBOARD_DIR)) return json(res, 403, { error: 'forbidden' });
      let content;
      try { content = fs.readFileSync(file); } catch { res.writeHead(404); return res.end('not found'); }
      const ext = path.extname(file).toLowerCase();
      if (ext === '.html') content = Buffer.from(content.toString('utf8').replace('__FP_TOKEN__', token));
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        ...(ext === '.html' ? { 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" } : {}),
      });
      res.end(content);
    } catch (err) {
      log(`request error: ${err.stack || err.message}`);
      try { json(res, err.status || 500, { error: err.message }); } catch {}
    }
  });

  await new Promise((resolve, reject) => {
    const tryListen = () => {
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && port < startPort + 10) {
          port++;
          tryListen();
        } else reject(err);
      });
      server.listen(port, '127.0.0.1', () => resolve());
    };
    tryListen();
  });

  writeDaemonInfo({ pid: process.pid, port, token, startedAt: Date.now(), version: VERSION });
  log(`daemon listening on http://127.0.0.1:${port} (pid ${process.pid})`);
  if (!quiet) console.log(`FuckPilot daemon on http://127.0.0.1:${port}`);

  let hotkey = null;
  if (enableHotkey && config.hotkey?.enabled && process.platform === 'win32' && !process.env.FUCKPILOT_NO_HOTKEY) {
    hotkey = startHotkey({ port, token, combo: config.hotkey.combo, log });
  }

  const cleanup = () => {
    try { ttsCtrl.stop(); } catch {}
    try {
      const info = readJSON(fpPaths().daemonInfo, null);
      if (info && info.pid === process.pid) fs.unlinkSync(fpPaths().daemonInfo);
    } catch {}
    try { hotkey?.stop(); } catch {}
  };
  process.on('exit', cleanup);
  if (manageSignals) {
    process.on('SIGINT', () => process.exit(0));
    process.on('SIGTERM', () => process.exit(0));
  }
  const close = () =>
    new Promise((r) => {
      clearInterval(watcher);
      try { ttsCtrl.stop(); } catch {}
      process.off('exit', cleanup);
      cleanup();
      for (const c of clients) {
        try { c.end(); } catch {}
      }
      clients.clear();
      server.close(() => r());
      server.closeAllConnections?.();
    });
  return { server, port, token, close, tts: ttsCtrl };
}
