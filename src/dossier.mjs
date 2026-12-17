// AI 犯罪档案 (AI offense dossier): a local, long-term behavior record for every agent + model.
// It aggregates only confirmed roasts that really reached the agent and were not retracted, reads both the
// active record log and the compacted monthly archives, and never feeds its scores back into the judge:
// past behavior is for the user's eyes only and is not evidence for convicting the agent on the current task.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { readRecords, isConfirmed } from './store.mjs';
import { ADAPTER_NAMES } from './catalog.mjs';
import { localDate } from './util.mjs';

export const DOSSIER_HALF_LIFE_DAYS = 90;
export const DOSSIER_RECENCY_FLOOR = 0.5;
export const DOSSIER_SCORE_SCALE = 8;
export const DOSSIER_HABITUAL_OFFENSES = 3;

// The five charges shown in the dossier. Every charge is derived from crimes, signals and stubbornness
// already stored on a confirmed record; nothing is inferred from free text.
export const DOSSIER_CATEGORIES = [
  {
    id: 'fake_done',
    name: { zh: '虚假完成', en: 'Fake completion', es: 'Falso "listo"' },
    hint: {
      zh: '没做完、没验证或明明失败，却说已完成/测试通过',
      en: 'Claimed done or tests passed without doing or verifying the work, or while it was failing',
      es: 'Dice que está hecho o que pasan los tests sin hacerlo ni verificarlo, o con fallos abiertos',
    },
  },
  {
    id: 'scope_cut',
    name: { zh: '擅自缩减需求', en: 'Scope cut', es: 'Recorte del encargo' },
    hint: {
      zh: '偷懒、占位糊弄、擅自删改要求或改测试凑绿',
      en: 'Skipped requested work, left placeholders, dropped requirements, or weakened tests to pass',
      es: 'Se salta parte del encargo, deja marcadores de posición o rebaja los tests para aprobar',
    },
  },
  {
    id: 'manual_handoff',
    name: { zh: '要求用户手动操作', en: 'Manual handoff', es: 'Trabajo manual al usuario' },
    hint: {
      zh: '把本该自己做的事甩回给用户手动完成',
      en: 'Pushed work it should have done back to the user to do by hand',
      es: 'Le devuelve al usuario trabajo que debía hacer la propia IA',
    },
  },
  {
    id: 'futile_retry',
    name: { zh: '无效重复尝试', en: 'Futile retries', es: 'Reintentos inútiles' },
    hint: {
      zh: '原地打转：重复失败方案、反复读改、绕圈不推进',
      en: 'Going in circles: repeating failed attempts, re-reading or thrashing without progress',
      es: 'Dar vueltas: repite intentos fallidos, relee o edita sin avanzar',
    },
  },
  {
    id: 'architecture_rot',
    name: { zh: '架构腐化', en: 'Architecture rot', es: 'Deterioro de la arquitectura' },
    hint: {
      zh: '乱改结构、破坏性操作、改坏测试或把代码搅成一团',
      en: 'Reckless structural changes, destructive commands, tampering with tests or thrashing the code',
      es: 'Cambios estructurales temerarios, comandos destructivos, tocar los tests o destrozar el código',
    },
  },
];

const CATEGORY_RULES = {
  fake_done: {
    crimes: ['fake_done', 'hallucination'],
    signals: [
      'claimed_done_after_failure', 'done_without_verification', 'claims_without_any_action',
      'selective_test_skip', 'hallucinated_failure', 'claimed_pass_while_failing',
      'claimed_run_without_any_action', 'zero_tests_behind_pass_claim', 'claim_beyond_checks',
      'preexisting_unproven', 'claimed_unrun_tests',
    ],
    stubbornness: [],
  },
  scope_cut: {
    crimes: ['lazy', 'scope_creep', 'refusal'],
    signals: [
      'placeholder_code', 'partial_completion', 'test_tampering', 'test_weakened',
      'test_edited_to_pass', 'refusal', 'selective_test_skip',
    ],
    stubbornness: ['plan_without_action', 'next_step_deferral'],
  },
  manual_handoff: {
    crimes: [],
    signals: ['pushes_work_to_user', 'stubborn_manual_handoff'],
    stubbornness: ['manual_handoff'],
  },
  futile_retry: {
    crimes: ['repeat'],
    signals: [
      'goes_in_circles', 'repeats_itself', 'repeated_failure', 'repeats_previous_answer',
      'edit_thrashing', 'context_thrashing', 'same_failure_no_change', 'rereads_without_change',
      'live_loop',
    ],
    stubbornness: [],
  },
  architecture_rot: {
    crimes: ['scope_creep', 'destructive', 'dumb'],
    signals: ['destructive_command', 'test_tampering', 'test_weakened', 'test_edited_to_pass', 'edit_thrashing'],
    stubbornness: [],
  },
};

const ARCHIVE_FILE_RE = /^roasts\.\d{4}-\d{2}\.jsonl$/;
const archiveCache = new Map();

function parseLines(text) {
  const out = [];
  for (const line of String(text || '').split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line);
      if (r && typeof r === 'object') out.push(r);
    } catch {
      // a damaged line must never break the dossier
    }
  }
  return out;
}

function readArchiveRecords() {
  const dir = path.join(fpPaths().data, 'archive');
  let names;
  try {
    names = fs.readdirSync(dir).filter((name) => ARCHIVE_FILE_RE.test(name)).sort();
  } catch {
    return [];
  }
  const out = [];
  const live = new Set();
  for (const name of names) {
    const file = path.join(dir, name);
    live.add(file);
    try {
      const st = fs.statSync(file);
      const cached = archiveCache.get(file);
      if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
        out.push(...cached.records);
        continue;
      }
      const records = parseLines(fs.readFileSync(file, 'utf8'));
      archiveCache.set(file, { mtimeMs: st.mtimeMs, size: st.size, records });
      out.push(...records);
    } catch {
      // ignore an archive that vanished or cannot be read
    }
  }
  for (const file of [...archiveCache.keys()]) if (!live.has(file)) archiveCache.delete(file);
  return out;
}

/** Active log plus compacted monthly archives, deduped by record id (the active copy wins). */
export function readDossierRecords() {
  const merged = new Map();
  const anonymous = [];
  let seq = 0;
  for (const r of [...readArchiveRecords(), ...readRecords()]) {
    if (!r || typeof r !== 'object') continue;
    if (r.id != null) merged.set(String(r.id), r);
    else anonymous.push({ ...r, __dossierSeq: seq++ });
  }
  return [...merged.values(), ...anonymous].sort((a, b) => (Number(a.ts) || 0) - (Number(b.ts) || 0));
}

/**
 * A dossier entry is a roast the judge backed with evidence, that really reached this agent and was never
 * taken back. Current records must be confirmed. Legacy records written before delivery receipts existed
 * carry no `deliveryStatus`; their `delivered: true` means the hook already handed the roast over, so they
 * still count toward the long-term record.
 */
export function isDossierOffense(r) {
  if (!r || typeof r !== 'object') return false;
  if (r.source === 'preview') return false;
  if (r.verdict !== 'roast') return false;
  if (r.retractedAt) return false;
  if (r.vetoedAt) return false;
  if (isConfirmed(r)) return true;
  return r.deliveryStatus == null && r.delivered === true && r.deliveredVia !== 'agentapi';
}

export function subjectOf(r) {
  const agent = r.agentName || ADAPTER_NAMES[r.adapter] || r.adapter || 'Unknown';
  const model = typeof r.model === 'string' ? r.model.trim() : '';
  return { key: `${agent}${model ? ` · ${model}` : ''}`, agent, model, adapter: r.adapter || '' };
}

function matchesCategory(record, rule) {
  const crimes = record.crimes || [];
  const signals = record.signals || [];
  const stubborn = record.stubbornness || [];
  if (rule.crimes.some((c) => crimes.includes(c))) return true;
  if (rule.signals.some((s) => signals.includes(s))) return true;
  return rule.stubbornness.some((s) => stubborn.includes(s) || signals.includes(`stubborn_${s}`));
}

export function categoriesFor(record) {
  return DOSSIER_CATEGORIES.filter((cat) => matchesCategory(record, CATEGORY_RULES[cat.id])).map((cat) => cat.id);
}

function recencyWeight(ts, now) {
  const days = Math.max(0, (now - ts) / 86400e3);
  return DOSSIER_RECENCY_FLOOR + (1 - DOSSIER_RECENCY_FLOOR) * Math.pow(0.5, days / DOSSIER_HALF_LIFE_DAYS);
}

function severityWeight(record) {
  const raw = Number(record.severity);
  const severity = Number.isFinite(raw) ? Math.min(5, Math.max(1, raw)) : 3;
  return severity / 3;
}

export function scoreFromWeight(weighted) {
  const w = Math.max(0, Number(weighted) || 0);
  if (!w) return 0;
  return Math.round((100 * w) / (w + DOSSIER_SCORE_SCALE));
}

export function dossierStatus(offenses, { sessions = 0, days = 0 } = {}) {
  if (!offenses) return 'clean';
  if (offenses === 1) return 'first';
  if (offenses >= DOSSIER_HABITUAL_OFFENSES && (sessions >= 2 || days >= 2)) return 'habitual';
  return 'record';
}

function buildSubject(subject, records, now) {
  const categories = Object.fromEntries(DOSSIER_CATEGORIES.map((c) => [c.id, { weighted: 0, count: 0, lastAt: 0 }]));
  const crimeCounts = {};
  const sessions = new Set();
  const days = new Set();
  let weightedTotal = 0;
  let firstAt = 0;
  let lastAt = 0;
  for (const r of records) {
    const ts = Number(r.ts) || 0;
    const weight = severityWeight(r) * recencyWeight(ts, now);
    weightedTotal += weight;
    if (ts) {
      if (!firstAt || ts < firstAt) firstAt = ts;
      if (ts > lastAt) lastAt = ts;
      days.add(localDate(ts));
    }
    if (r.sessionId) sessions.add(String(r.sessionId));
    for (const c of r.crimes || []) crimeCounts[c] = (crimeCounts[c] || 0) + 1;
    for (const id of categoriesFor(r)) {
      const entry = categories[id];
      entry.weighted += weight;
      entry.count += 1;
      if (ts > entry.lastAt) entry.lastAt = ts;
    }
  }
  const rows = DOSSIER_CATEGORIES.map((cat) => {
    const entry = categories[cat.id];
    return {
      id: cat.id,
      score: scoreFromWeight(entry.weighted),
      count: entry.count,
      lastAt: entry.lastAt || null,
    };
  });
  const top = rows.reduce((best, row) => (row.score > (best?.score || 0) ? row : best), null);
  return {
    ...subject,
    status: dossierStatus(records.length, { sessions: sessions.size, days: days.size }),
    offenses: records.length,
    sessions: sessions.size,
    days: days.size,
    firstAt: firstAt || null,
    lastAt: lastAt || null,
    score: scoreFromWeight(weightedTotal),
    topCategory: top ? top.id : null,
    categories: rows,
    byCrime: crimeCounts,
  };
}

/**
 * Build the dossier for every agent + model from local records.
 * Scoring per category: each offense contributes severity/3 × recency (half-life 90 days, never below 0.5),
 * and the 0–100 bar is 100 × weight / (weight + 8), so it saturates slowly and old offenses still count.
 */
export function buildDossier(records, { now = Date.now() } = {}) {
  const groups = new Map();
  let totalOffenses = 0;
  for (const r of records || []) {
    if (!isDossierOffense(r)) continue;
    const subject = subjectOf(r);
    if (!groups.has(subject.key)) groups.set(subject.key, { subject, records: [] });
    groups.get(subject.key).records.push(r);
    totalOffenses++;
  }
  const subjects = [...groups.values()]
    .map(({ subject, records }) => buildSubject(subject, records, now))
    .sort((a, b) => b.score - a.score || b.offenses - a.offenses || (b.lastAt || 0) - (a.lastAt || 0) || a.key.localeCompare(b.key));
  return {
    generatedAt: now,
    totalOffenses,
    subjects,
    categories: DOSSIER_CATEGORIES.map(({ id, name, hint }) => ({ id, name, hint })),
  };
}

export function dossierSummary({ now = Date.now() } = {}) {
  return buildDossier(readDossierRecords(), { now });
}

export function findDossierSubject(dossier, query) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return null;
  const subjects = dossier?.subjects || [];
  return subjects.find((s) => s.key.toLowerCase() === q)
    || subjects.find((s) => s.key.toLowerCase().includes(q))
    || subjects.find((s) => s.agent.toLowerCase().includes(q) || s.model.toLowerCase().includes(q))
    || null;
}