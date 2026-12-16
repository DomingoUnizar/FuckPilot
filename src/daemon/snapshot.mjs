import fs from 'node:fs';
import path from 'node:path';
import { fpPaths, DASHBOARD_DIR, EXTENSION_DIR } from '../paths.mjs';
import { loadConfig, getApiKey, getTtsApiKey, maskKey, detectKeys, providerStatuses, availableProviders } from '../config.mjs';
import { readState, readRecords, getRecordsRevision, computeStats, isConfirmed, isCountedRoast, confirmationTime } from '../store.mjs';
import { deliveryStatus, diagnostic, canRetry, recordKey } from '../delivery.mjs';
import { targetOptions } from './targets.mjs';
import { adapterStatus, isAdapterOptedOut } from '../adapters/index.mjs';
import { FIRE_LEVELS, LANGUAGES, CRIMES, allPersonas } from '../catalog.mjs';
import { ANGER_STAGES, currentAngerSummary } from '../anger.mjs';
import { loadVoiceProfile, TRIGGER_LABELS } from '../voice.mjs';
import { STUBBORN_PATTERNS, stubbornStats } from '../stubborn.mjs';
import { SHARE_THEMES, buildShareCards, redactForSocial, buildMetaShareCard } from '../share.mjs';
import { buildMetaTargets, readMetaHistory, redactMetaReview, META_PUBLIC_HISTORY } from '../meta.mjs';
import { buildReport } from '../report.mjs';
import { WORKSHOP_CATALOG, listInstalledPersonas } from '../workshop.mjs';
import { secretLiterals } from '../private-values.mjs';
import { scrub } from '../privacy.mjs';
import { localDate } from '../util.mjs';
import { SLOGANS } from '../brand.mjs';
import { detectSystemTts } from '../tts.mjs';
import { localize, resolveUiLocale } from '../i18n/index.mjs';
import { serverT } from '../i18n/server.mjs';
import { activeJudgeQuota, judgeQuotaKey } from '../guard.mjs';
import { publicMuteSummary, sessionRef } from '../mute.mjs';
import { dossierSummary, DOSSIER_CATEGORIES } from '../dossier.mjs';
import { overrideSummary } from '../override.mjs';

export const VERSION = JSON.parse(fs.readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version;

let statsMemo = null;
let shareCardsMemo = null;

function catalog() {
  return { personas: allPersonas(), fireLevels: FIRE_LEVELS, languages: LANGUAGES, crimes: CRIMES, shareThemes: SHARE_THEMES, dossierCategories: DOSSIER_CATEGORIES };
}

export function angerSnapshot(config = loadConfig(), state = readState(), voiceProfile = loadVoiceProfile()) {
  return {
    mode: config.angerMode,
    ...currentAngerSummary(state, { patience: voiceProfile?.patience || 'normal', ceiling: config.fireLevel }),
    stages: ANGER_STAGES,
  };
}

export function petSnapshot(config, state, records, anger, latestSession, { locale = null } = {}) {
  const loc = locale || resolveUiLocale(config);
  const t = serverT(loc);
  const angerLevel = Math.max(0, Math.min(100, Number(anger?.level) || 0));
  const patience = Math.max(0, Math.min(100, 100 - angerLevel));
  const watchingAgent = anger?.activeSession?.agentName || latestSession?.agentName || '';
  const watchingAdapter = anger?.activeSession?.adapter || latestSession?.adapter || '';
  const today = localDate();
  const confirmed = (records || []).filter(isCountedRoast);
  const todayRoasts = confirmed.filter(r => localDate(confirmationTime(r)) === today).length;

  const activeLastSeen = Number(anger?.activeSession?.lastSeen || latestSession?.lastSeen || 0);
  const hasRecentSession = activeLastSeen > 0 && (Date.now() - activeLastSeen) < 5 * 60 * 1000;

  let mood = 'calm';
  if (!config.enabled) mood = 'paused';
  else if (angerLevel >= 85) mood = 'exploding';
  else if (angerLevel >= 60) mood = 'furious';
  else if (angerLevel >= 25) mood = 'annoyed';
  else if (angerLevel === 0 && hasRecentSession) mood = 'watching';

  const latestRoast = confirmed.sort((a, b) => confirmationTime(b) - confirmationTime(a))[0];
  const line = mood === 'paused'
    ? t('petPausedLine')
    : angerLevel >= 25 && latestRoast?.roast
      ? latestRoast.roast
      : (localize(anger?.stage?.sample, loc) || t('petWatchingDefaultLine'));
  const subline = watchingAgent
    ? t('petSublineWatching', { agent: watchingAgent, count: todayRoasts })
    : t('petSublineIdle', { count: todayRoasts });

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

export function publicState({ ttsStatus = null, locale = null } = {}) {
  const config = loadConfig();
  const loc = locale || resolveUiLocale(config);
  const state = readState();
  const records = readRecords();
  const rev = getRecordsRevision();
  const todayDate = localDate();
  const statsKey = `${fpPaths().records}|${rev}|${todayDate}`;
  if (!statsMemo || statsMemo.key !== statsKey) {
    statsMemo = {
      key: statsKey,
      stats: computeStats(records),
      dailyReport: buildReport(records, { period: 'day', now: Date.now() }),
      stubbornStats: stubbornStats(records),
    };
  }
  const pinnedMoments = state.pinnedMoments || [];
  const shareKey = `${statsKey}|${pinnedMoments.join(',')}`;
  if (!shareCardsMemo || shareCardsMemo.key !== shareKey) {
    shareCardsMemo = {
      key: shareKey,
      cards: buildShareCards(records.filter(isCountedRoast), { limit: 12, pinnedIds: pinnedMoments, contextRecords: records }),
    };
  }

  const voiceProfile = loadVoiceProfile();
  const key = getApiKey();
  const modelProviders = providerStatuses(config);
  const activeProvider = modelProviders.find((provider) => provider.id === config.provider);
  const [route] = availableProviders(config);
  const configured = Boolean(route);
  const ttsKey = getTtsApiKey();
  const sysTts = detectSystemTts();
  const today = state.daily[todayDate] || { calls: 0, costUSD: 0, roasts: 0, passes: 0, inputTokens: 0, outputTokens: 0 };
  const webSeen = state.counters.webSeen || {};
  const adapters = adapterStatus().map((a) => (a.kind === 'browser'
    ? { ...a, lastSeen: webSeen[a.id] || 0, installed: !!webSeen[a.id] }
    : { ...a, optedOut: isAdapterOptedOut(a.id, config) }));
  const anger = angerSnapshot(config, state, voiceProfile);
  const sessions = Object.entries(state.sessions)
    .map(([k, s]) => ({ key: sessionRef(k), adapter: s.adapter, agentName: s.agentName, model: s.model || '', lastSeen: s.lastSeen || 0, chain: s.chain || 0, lastAction: s.lastAction === 'roast' ? (s.lastDelivery?.status || 'unconfirmed') : s.lastAction || null,
      anger: anger.sessions.find(a => a.key === k)?.level || 0, pausedUntil: s.deliveryCircuit?.until || 0, muted: !!s.muted,
      blockers: (s.blocks || []).map(({ kind, operation }) => ({ kind, operation })) }))
    .sort((a, b) => b.lastSeen - a.lastSeen)
    .slice(0, 12);
  if (anger.activeSession) delete anger.activeSession.key;
  for (const summary of anger.sessions) delete summary.key;
  const recordsByActivity = records.filter(r => r.source !== 'preview').sort((a, b) =>
    (b.deliveryUpdatedAt || b.deliveredAt || b.ts) - (a.deliveryUpdatedAt || a.deliveredAt || a.ts));
  const recentRecords = recordsByActivity.slice(0, 80);
  const latestConfirmed = recordsByActivity.find(isConfirmed);
  if (latestConfirmed && !recentRecords.includes(latestConfirmed)) recentRecords.push(latestConfirmed);
  const recent = recentRecords.map(r => {
    const { sessionId, cwd, receipt, attempt, deliveryError, diagnostic: detail, providerAttempts, ...row } = r;
    row.sessionRef = sessionRef(recordKey(r));
    if (r.verdict !== 'roast') return row;
    row.deliveryStatus = deliveryStatus(r);
    row.delivered = isConfirmed(r);
    if (!row.delivered) {
      // Neither failed command output nor the unsent text belongs in public state.
      delete row.deliveredAt;
      delete row.message;
      delete row.roast;
      delete row.whyMad;
      delete row.evidence;
      delete row.summary;
    }
    if (detail || deliveryError) row.diagnostic = diagnostic(detail?.code, detail?.exitCode);
    row.deliveredVia = ['hook', 'agentapi', 'queued', 'extension', 'api', 'adapter-v1-sync', 'adapter-v1-queue'].includes(r.deliveredVia)
      ? r.deliveredVia : (r.deliveredVia ? 'adapter' : undefined);
    row.retryable = Boolean(canRetry(r));
    row.pausedUntil = state.sessions[recordKey(r)]?.deliveryCircuit?.until || 0;
    return row;
  });
  const { webSeen: ignored, lastError, ...counters } = state.counters;
  if (lastError) counters.lastError = { at: Number(lastError.at), code: 'judge_error', status: Number(lastError.status) || 0 };
  const humanNotes = (Array.isArray(state.humanNotes) ? state.humanNotes : []).map((n) => ({
    id: n.id,
    status: n.status,
    mode: n.mode,
    kind: n.kind,
    rule: n.rule || '',
    policy: n.policy || '',
    agentName: n.agentName || '',
    adapter: n.adapter || '',
    model: n.model || '',
    title: n.title || '',
    detail: n.detail || '',
    summary: n.summary || '',
    operation: n.operation || '',
    blockerKind: n.blockerKind || '',
    roasts: Number.isFinite(Number(n.roasts)) ? Number(n.roasts) : null,
    occurrences: n.occurrences || 1,
    createdAt: n.createdAt || 0,
    updatedAt: n.updatedAt || n.createdAt || 0,
    resolvedAt: n.resolvedAt || null,
    resolvedBy: n.resolvedBy || '',
    resolution: n.resolution || '',
    sessionRef: n.sessionKey ? sessionRef(n.sessionKey) : '',
    sessionProject: n.sessionKey && state.sessions?.[n.sessionKey]?.cwd ? path.basename(state.sessions[n.sessionKey].cwd) : '',
  })).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  return {
    version: VERSION,
    installMode: config.installMode || 'cli',
    now: Date.now(),
    // <app>/bin/fuckpilot.mjs -> <app>/extension
    extensionDir: config.installedScript ? path.join(path.dirname(path.dirname(config.installedScript)), 'extension') : EXTENSION_DIR,
    config: Object.fromEntries(Object.entries(config).filter(([k]) => ![
      'installedScript', 'deepseekApiKey', 'ttsApiKey', 'apiKey', 'providerApiKeys', 'secrets', 'token',
    ].includes(k))),
    key: { present: !!key.key, source: key.source, masked: maskKey(key.key), detected: key.key ? [] : detectKeys(config.provider), required: !!activeProvider?.keyRequired, configured },
    modelProviders,
    stats: statsMemo.stats,
    dailyReport: statsMemo.dailyReport,
    // AI 监督 AI 监督 AI: manual meta-supervision targets + saved verdict history
    meta: {
      auditor: config.metaAuditor,
      targets: buildMetaTargets(records, { limit: 30, confirmed: (r) => isConfirmed(r) }),
      history: readMetaHistory().slice(0, META_PUBLIC_HISTORY).map((review) => ({ ...review, shareCard: buildMetaShareCard(review) })),
    },
    // local long-term behavior record per agent + model: read-only, never sent to the judge
    dossier: dossierSummary(),
    anger,
    pet: petSnapshot(config, state, records, anger, sessions[0], { locale: loc }),
    tts: {
      ...config.tts,
      hasApiKey: Boolean(ttsKey.key),
      status: ttsStatus ? { ...ttsStatus, lastError: ttsStatus.lastError ? 'tts_failed' : '' } : { speaking: false, available: sysTts.available, backend: sysTts.backend, lastSpokenAt: 0, lastError: '' },
    },
    stubborn: {
      enabled: config.stubbornDetector !== false,
      patterns: STUBBORN_PATTERNS,
      stats: statsMemo.stubbornStats,
    },
    recordsRevision: rev,
    shareCards: shareCardsMemo.cards,
    pinnedMoments,
    workshop: {
      catalog: WORKSHOP_CATALOG,
      installed: listInstalledPersonas(),
    },
    voiceTriggers: TRIGGER_LABELS,
    voiceProfile,
    budget: { today: { ...today, roasts: statsMemo.stats.today.delivered, generated: statsMemo.stats.today.generated }, dailyCallLimit: config.dailyCallLimit, dailyBudgetUSD: config.dailyBudgetUSD, dailyTokenLimit: config.dailyTokenLimit },
    adapters,
    sessions,
    // who is paused, at all three levels: global switch, per agent, per session
    pauses: publicMuteSummary(config, state),
    judgeBlocker: route ? activeJudgeQuota(state, judgeQuotaKey(route, route.apiKey)) : null,
    recent,
    humanNotes,
    overrides: overrideSummary(),
    quickTargets: targetOptions(state),
    counters,
    catalog: catalog(),
    brand: { slogans: SLOGANS },
  };
}

/**
 * Write a read-only copy of the cockpit: the dashboard files plus a state.json of the real
 * records. `redact` drops prompts, claims, evidence and paths so the folder can be shared.
 */
export function exportSnapshot(outDir, { redact = false, dashboardDir = DASHBOARD_DIR } = {}) {
  fs.mkdirSync(outDir, { recursive: true });
  fs.cpSync(dashboardDir, outDir, { recursive: true });
  const st = publicState();
  const publicKey = ({ present, required, configured }) => ({ present, required, configured, source: present ? 'set' : 'none', masked: '', detected: [] });
  st.key = publicKey(st.key);
  for (const provider of st.modelProviders) provider.key = publicKey(provider.key);
  st.snapshot = { generatedAt: Date.now(), redacted: redact };
  delete st.quickTargets;
  if (redact) {
    for (const provider of st.modelProviders) provider.baseUrl = '';
    for (const profile of Object.values(st.config.providers)) profile.baseUrl = '';
    st.config.baseUrl = '';
    delete st.config.installedRuntime;
    delete st.config.desktopExecutable;
    delete st.counters.lastError;
    st.recent = st.recent.map(({ request, claim, evidence, cwd, sessionId, sessionRef: ignoredRef, ...r }) => ({
      ...r,
      request: '',
      claim: '',
      evidence: '',
      cwd: '',
      roast: r.roast ? scrubSnapshotText(r.roast) : r.roast,
      whyMad: r.whyMad ? scrubSnapshotText(r.whyMad) : r.whyMad,
      summary: r.summary ? scrubSnapshotText(r.summary) : r.summary,
      message: r.message ? scrubSnapshotText(r.message) : r.message,
      vetoNote: undefined,
      findings: Array.isArray(r.findings) ? r.findings.map(({ quote, detail, ...finding }) => finding) : undefined,
      stubbornness: scrubStubbornnessList(r.stubbornness),
    }));
    if (Array.isArray(st.humanNotes)) {
      st.humanNotes = st.humanNotes.map(({ sessionRef: ignoredRef, sessionProject: ignoredProject, ...n }) => ({
        ...n,
        resolution: n.resolution ? scrubSnapshotText(n.resolution) : '',
        title: n.title ? scrubSnapshotText(n.title) : n.title,
        detail: n.detail ? scrubSnapshotText(n.detail) : n.detail,
        summary: n.summary ? scrubSnapshotText(n.summary) : n.summary,
        operation: n.operation ? scrubSnapshotText(n.operation) : n.operation,
      }));
    }
    if (Array.isArray(st.shareCards)) {
      st.shareCards = st.shareCards.map((c) => {
        const next = { ...c, stubbornness: scrubStubbornnessList(c.stubbornness) };
        if (typeof next.agentQuote === 'string' && next.agentQuote) next.agentQuote = scrubSnapshotText(next.agentQuote);
        if (typeof next.roast === 'string' && next.roast) next.roast = scrubSnapshotText(next.roast);
        if (typeof next.evidence === 'string' && next.evidence) next.evidence = scrubSnapshotText(next.evidence);
        if (next.localized && typeof next.localized === 'object') {
          next.localized = Object.fromEntries(Object.entries(next.localized).map(([loc, fields]) => [
            loc,
            fields && typeof fields === 'object'
              ? Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'string' ? scrubSnapshotText(v) : v]))
              : fields,
          ]));
        }
        if (next.aftermath && typeof next.aftermath.quote === 'string' && next.aftermath.quote) {
          next.aftermath = { ...next.aftermath, quote: scrubSnapshotText(next.aftermath.quote) };
        }
        if (next.headline && typeof next.headline === 'object') {
          next.headline = Object.fromEntries(Object.entries(next.headline).map(([k, v]) => [k, typeof v === 'string' ? scrubSnapshotText(v) : v]));
        }
        if (next.shareText && typeof next.shareText === 'object') {
          next.shareText = Object.fromEntries(Object.entries(next.shareText).map(([k, v]) => [k, typeof v === 'string' ? scrubSnapshotText(v) : v]));
        }
        if (next.ragePost && typeof next.ragePost === 'object') {
          next.ragePost = Object.fromEntries(Object.entries(next.ragePost).map(([k, v]) => [k, typeof v === 'string' ? scrubSnapshotText(v) : v]));
        }
        return next;
      });
    }
    if (st.stats) {
      st.stats = {
        ...st.stats,
        best: st.stats.best?.roast ? { ...st.stats.best, roast: scrubSnapshotText(st.stats.best.roast) } : st.stats.best,
        leaderboard: Array.isArray(st.stats.leaderboard)
          ? st.stats.leaderboard.map((b) => (b?.worst?.roast ? { ...b, worst: { ...b.worst, roast: scrubSnapshotText(b.worst.roast) } } : b))
          : st.stats.leaderboard,
      };
    }
    if (st.dailyReport?.bestRoast?.roast) {
      st.dailyReport = {
        ...st.dailyReport,
        bestRoast: { ...st.dailyReport.bestRoast, roast: scrubSnapshotText(st.dailyReport.bestRoast.roast) },
      };
    }
    if (st.dailyReport) {
      st.dailyReport = {
        ...st.dailyReport,
        ...(st.dailyReport.topAgent ? { topAgent: { ...st.dailyReport.topAgent, quote: st.dailyReport.topAgent.quote ? scrubSnapshotText(st.dailyReport.topAgent.quote) : '' } } : {}),
        ...(st.dailyReport.bestRework ? { bestRework: { ...st.dailyReport.bestRework, roast: st.dailyReport.bestRework.roast ? scrubSnapshotText(st.dailyReport.bestRework.roast) : '' } } : {}),
      };
    }
    if (st.dailyReport?.rework?.best) st.dailyReport.rework = { ...st.dailyReport.rework, best: st.dailyReport.bestRework };
    if (st.meta) {
      st.meta = {
        ...st.meta,
        targets: (st.meta.targets || []).map((t) => ({
          ...t,
          request: '', claim: '', evidence: '', project: '',
          roast: t.roast ? scrubSnapshotText(t.roast) : '',
          whyMad: t.whyMad ? scrubSnapshotText(t.whyMad) : '',
          summary: t.summary ? scrubSnapshotText(t.summary) : '',
        })),
        history: (st.meta.history || []).map((r) => {
          const scrubbed = redactMetaReview(r, scrubSnapshotText);
          if (!r.shareCard) return scrubbed;
          const s = scrubSnapshotText;
          const c = r.shareCard;
          return {
            ...scrubbed,
            shareCard: {
              ...c,
              headline: s(c.headline),
              roast: s(c.roast),
              rewrite: s(c.rewrite),
              shareLine: s(c.shareLine),
              problems: (c.problems || []).map((p) => ({ ...p, title: s(p.title), quote: s(p.quote), detail: s(p.detail) })),
              shareText: Object.fromEntries(Object.entries(c.shareText || {}).map(([k, v]) => [k, s(v)])),
              target: c.target ? {
                ...c.target,
                roast: s(c.target.roast),
                claim: s(c.target.claim),
                model: s(c.target.model),
                judgeModelLabel: s(c.target.judgeModelLabel),
              } : c.target,
            },
          };
        }),
      };
    }
    if (st.pet?.line) {
      st.pet = { ...st.pet, line: scrubSnapshotText(st.pet.line) };
    }
    if (st.tts) {
      st.tts = { ...st.tts, hasApiKey: false, endpoint: st.tts.endpoint ? '[redacted]' : '' };
    }
    if (st.config) {
      st.config = {
        ...st.config,
        ...(st.config.tts ? { tts: { ...st.config.tts, endpoint: st.config.tts.endpoint ? '[redacted]' : '' } } : {}),
        ...(Array.isArray(st.config.webhooks) ? { webhooks: st.config.webhooks.map((w) => ({ ...w, url: '[REDACTED webhook]' })) } : {}),
      };
    }
    st.sessions = [];
    if (st.pauses) st.pauses = { ...st.pauses, mutedSessions: [] };
    st.extensionDir = '';
    st.voiceProfile = null;
    st.adapters = st.adapters.map(({ configPath, ...a }) => ({ ...a, configPath: '' }));
  }
  const literals = redact ? secretLiterals() : [];
  const mask = (_, value) => {
    if (typeof value !== 'string') return value;
    for (const literal of literals) value = value.replaceAll(literal, '[REDACTED]');
    return value;
  };
  fs.writeFileSync(path.join(outDir, 'state.json'), JSON.stringify(st, redact ? mask : null, 2));
  return { dir: outDir, records: st.recent.length };
}
