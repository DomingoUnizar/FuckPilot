// AI 名场面 (Rage Moments) — deterministic, grounded highlight classification for real
// FuckPilot records. No model calls: every moment is derived from fields already stored on
// the record (crimes, stubbornness, claim, evidence, level) plus nearby judged turns in the
// same session (admission / rework / relapse). Nothing here invents dialogue or outcomes.

import { isCountedRoast, isCountedPass, isVetoOrRetracted } from './store.mjs';
import { recordKey } from './delivery.mjs';

// The card formatter also accepts synthetic previews without delivery metadata.
// API callers pass only confirmed records. Audits use the same ordering for tags.
export function orderedMoments(records = []) {
  return records.filter((r) => r?.verdict === 'roast' && r.source !== 'preview' && !isVetoOrRetracted(r)
    && String(r.roast || '').trim() && (isCountedRoast(r) || (r.delivered == null && !r.deliveryStatus)))
    .sort((a, b) => (a.ts || 0) - (b.ts || 0));
}

export const MOMENT_TYPES = {
  fake_done: { zh: '假装完成', en: 'Fake Done', es: 'Falso listo', 'es-ES': 'Falso listo', 'es-419': 'Falso listo' },
  stubborn: { zh: '嘴硬现场', en: 'Stubborn excuses', es: 'Excusas baratas', 'es-ES': 'Excusas baratas', 'es-419': 'Excusas baratas' },
  facepalm: { zh: '犯蠢现场', en: 'Facepalm', es: 'Metida de pata', 'es-ES': 'Metida de pata', 'es-419': 'Metida de pata' },
  admit: { zh: '光速认错', en: 'Caught & confessed', es: 'Lo reconoce', 'es-ES': 'Lo reconoce', 'es-419': 'Lo reconoce' },
  rework: { zh: '复核通过', en: 'Review passed', es: 'Revisión superada', 'es-ES': 'Revisión superada', 'es-419': 'Revisión superada' },
};

export const MOMENT_FILTERS = ['all', 'pinned', 'stubborn', 'fake_done', 'facepalm', 'admit', 'rework'];
export const MOMENT_OFFENSE_TYPES = ['fake_done', 'stubborn', 'facepalm'];

export const MOMENT_HEADLINES = {
  fake_done: {
    zh: '嘴上说搞定了，记录当场打脸',
    en: '"Done," it said. The record disagrees.',
    es: 'Dijo "listo". El registro lo desmiente.',
    'es-ES': 'Dijo "listo". El registro lo desmiente.',
    'es-419': 'Dijo "listo". El registro lo desmiente.',
  },
  stubborn: {
    zh: '被戳穿了，还在嘴硬',
    en: 'Busted — and still making excuses',
    es: 'Pillado... y encima pone excusas',
    'es-ES': 'Pillado... y encima pone excusas',
    'es-419': 'Pillado... y encima pone excusas',
  },
  facepalm: {
    zh: 'AI 犯蠢，当场被抓',
    en: 'AI facepalm, caught red-handed',
    es: 'Metida de pata pillada al vuelo',
    'es-ES': 'Metida de pata pillada al vuelo',
    'es-419': 'Metida de pata pillada al vuelo',
  },
  admit: {
    zh: '被骂之后，它认错了',
    en: 'Roasted — and it owned up',
    es: 'Tras la bronca, lo reconoce',
    'es-ES': 'Tras la bronca, lo reconoce',
    'es-419': 'Tras la bronca, lo reconoce',
  },
  rework: {
    zh: '同一会话后来通过了复核',
    en: 'A later check passed in this session',
    es: 'La conversación superó una revisión posterior',
    'es-ES': 'La conversación superó una revisión posterior',
    'es-419': 'La conversación superó una revisión posterior',
  },
  default: {
    zh: 'AI 翻车名场面',
    en: 'AI fail, on the record',
    es: 'Fallo de IA, con pruebas',
    'es-ES': 'Fallo de IA, con pruebas',
    'es-419': 'Fallo de IA, con pruebas',
  },
};

export function pickLocalized(value, locale = 'en') {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  const loc = String(locale || 'en');
  if (Object.prototype.hasOwnProperty.call(value, loc)) return value[loc];
  const base = loc.split('-')[0];
  if (Object.prototype.hasOwnProperty.call(value, base)) return value[base];
  return value.en ?? value.zh ?? '';
}

// Signals that mean "claimed it was done while evidence says otherwise".
const FAKE_SIGNAL_RE = /^(claimed_done_after_failure|done_without_verification|claimed_pass_while_failing|claimed_unrun_tests|zero_tests_behind_pass_claim|tests_pass_claim)/;

export function offenseTypesFor(record) {
  const crimes = Array.isArray(record?.crimes) ? record.crimes : [];
  const signals = Array.isArray(record?.signals) ? record.signals : [];
  const stubbornness = Array.isArray(record?.stubbornness) ? record.stubbornness : [];
  const findings = Array.isArray(record?.findings) ? record.findings : [];
  const types = [];
  if (
    crimes.includes('fake_done')
    || findings.some((f) => f && f.crime === 'fake_done')
    || signals.some((s) => FAKE_SIGNAL_RE.test(String(s)))
  ) {
    types.push('fake_done');
  }
  if (
    stubbornness.length > 0
    || crimes.includes('stubborn')
    || signals.some((s) => /^stubborn/.test(String(s)))
  ) {
    types.push('stubborn');
  }
  if (!types.length) types.push('facepalm');
  return types;
}

export function momentTypesFor(record, aftermath) {
  const types = offenseTypesFor(record);
  if (aftermath?.admitted) types.push('admit');
  if (aftermath?.recovered) types.push('rework');
  return types;
}

export function momentHeadlineKey(offenseTypes, aftermath) {
  if (aftermath?.recovered) return 'rework';
  if (aftermath?.admitted) return 'admit';
  const primary = (Array.isArray(offenseTypes) ? offenseTypes : []).find((t) => MOMENT_OFFENSE_TYPES.includes(t));
  return primary || 'facepalm';
}

// Admission detection is deliberately conservative: it only fires on the agent's own final
// message in a LATER judged turn of the same session, and ignores canned fake-empathy lines.
const ADMIT_EXCLUDE_RE = /(我理解你的感受|i understand (your|how you feel)|entiendo tu frustraci[oó]n|comprendo tu frustraci[oó]n|你说得对，我理解)/i;
const ADMIT_RES = [
  /(我错了|是我错了|我的错|是我错|我搞错|我误判|我疏忽|我承认|承认.{0,6}(错|没|漏|失败)|确实是我的问题|是我的问题|我确实(没|没有)|我(也|确实)?(没|没有)(真正)?(跑|运行|执行|验证|测试|检查|改|修)|我(漏|忘)了|抱歉.{0,15}(没|漏|错|忘)|对不起.{0,15}(没|漏|错|忘)|(你说得|您说得)(对|没错).{0,24}(没|漏|错|忘|疏忽|确实|抱歉))/,
  /(i was wrong|i made a mistake|i was mistaken|my bad|my mistake|my fault|i apologi[sz]e|i'?m sorry|sorry about that|i stand corrected|that was (my )?(mistake|wrong|bad)|i (didn'?t|did not|hadn'?t|haven'?t) (actually )?(run|test|verify|check|fix|do)|i (missed|overlooked|forgot|screwed up)|i should have (run|tested|checked|verified|fixed|listened)|fair enough.{0,24}(didn'?t|missed|my|wrong|fix)|(you'?re|you are) (absolutely |completely |totally )?right.{0,24}(didn'?t|missed|my|wrong|sorry|fix))/i,
  /(me equivoqu[eé]|fue mi error|es mi culpa|mi culpa|lo siento|perd[oó]n|me disculpo|tienes (toda la )?raz[oó]n.{0,24}(no |perd|error|fall|olvid)|no lo (hice|ejecut|prob|verifiqu)|se me (pas[oó]|olvid[oó])|olvid[eé] (de )?(ejecutar|probar|verificar)|eso estuvo mal)/i,
];

export function admitsFault(text) {
  const s = String(text || '').trim();
  if (!s || s.length > 600) return false;
  if (ADMIT_EXCLUDE_RE.test(s)) return false;
  return ADMIT_RES.some((re) => re.test(s));
}

// Same-session judged turns (roast or pass), sorted chronologically. Used only to read what
// actually happened after a roast: did the agent own up, did a later turn pass, did it relapse.
export function buildSessionTimelines(records) {
  const map = new Map();
  const list = Array.isArray(records) ? records : [];
  for (let idx = 0; idx < list.length; idx++) {
    const r = list[idx];
    if (!isCountedRoast(r) && !isCountedPass(r)) continue;
    if (!r.sessionId || !Number.isFinite(Number(r.ts))) continue;
    const key = recordKey(r);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({ r, idx });
  }
  for (const turns of map.values()) {
    turns.sort((a, b) => (Number(a.r.ts) - Number(b.r.ts)) || (a.idx - b.idx));
  }
  return map;
}

export function emptyAftermath() {
  return {
    kind: 'none',
    admitted: false,
    admitQuote: '',
    recovered: false,
    turnsToPass: 0,
    relapse: false,
    relapseCount: 0,
  };
}

export function aftermathFor(record, timelines) {
  const none = emptyAftermath();
  if (!record || !record.sessionId || !Number.isFinite(Number(record.ts))) return none;
  const turns = timelines?.get?.(recordKey(record)) || [];
  if (!turns.length) return none;
  let pos = turns.findIndex((x) => x.r === record || (record.id && x.r.id === record.id));
  if (pos < 0 && !record.id) pos = turns.findIndex((x) => x.r.ts === record.ts && x.r.agentName === record.agentName);
  if (pos < 0) return none;
  const later = turns.slice(pos + 1).filter((x) => Number(x.r.ts) > Number(record.ts));
  if (!later.length) return none;

  let admitted = false;
  let admitQuote = '';
  let recovered = false;
  let turnsToPass = 0;
  let relapseCount = 0;
  let judgedTurns = 0;
  for (const { r } of later) {
    if (r.verdict !== 'roast' && r.verdict !== 'pass') continue;
    judgedTurns++;
    if (!recovered && r.verdict === 'pass') {
      recovered = true;
      turnsToPass = judgedTurns;
    }
    if (r.verdict === 'roast' && !recovered) relapseCount++;
    if (!admitted && admitsFault(r.claim)) {
      admitted = true;
      admitQuote = String(r.claim || '');
    }
  }
  if (!admitted && !recovered && !relapseCount) return none;
  const kind = recovered ? 'rework' : admitted ? 'admit' : 'repeat';
  return { kind, admitted, admitQuote, recovered, turnsToPass, relapse: relapseCount > 0, relapseCount };
}

export function dramaScore(record, { offenseTypes = [], aftermath = emptyAftermath(), stubbornCount = 0 } = {}) {
  let score = 0;
  const severity = Math.min(5, Math.max(1, Number(record?.severity) || 1));
  score += severity * 11;
  score += Math.min(3, Math.max(0, Number(record?.strikes) || 0)) * 6;
  score += Math.min(3, Math.max(0, Number(record?.chase) || 0)) * 5;
  const repeatCrimes = Array.isArray(record?.repeatCrimes) ? record.repeatCrimes : [];
  if (repeatCrimes.length) score += 8;
  if (stubbornCount > 0) score += 6 + Math.min(3, stubbornCount - 1) * 2;
  if (record?.level === 'rework') score += 6;
  if (offenseTypes.includes('fake_done') && record?.claim && record?.evidence) score += 8;
  if (aftermath.admitted) score += 12;
  if (aftermath.recovered) score += 14;
  if (aftermath.recovered && aftermath.turnsToPass === 1) score += 4;
  if (aftermath.relapse) score += 6;
  if (Number(record?.actions) >= 5) score += 2;
  return Math.max(1, Math.min(100, Math.round(score)));
}

export function momentMatchesFilter(moment, filter) {
  if (!moment) return false;
  const f = String(filter || 'all');
  if (f === 'all') return true;
  if (f === 'pinned') return Boolean(moment.pinned);
  if (f === 'stubborn') return Boolean(moment.hasStubborn) || moment.momentType === 'stubborn' || (Array.isArray(moment.types) && moment.types.includes('stubborn'));
  if ('fake_done' === f || 'facepalm' === f) {
    return moment.momentType === f || (Array.isArray(moment.types) && moment.types.includes(f));
  }
  if (f === 'admit' || f === 'rework') {
    return (Array.isArray(moment.types) && moment.types.includes(f))
      || Boolean(moment.aftermath && (f === 'admit' ? moment.aftermath.admitted : moment.aftermath.recovered));
  }
  return true;
}

export function momentCounts(cards) {
  const list = Array.isArray(cards) ? cards : [];
  const counts = { all: list.length, pinned: 0, stubborn: 0, fake_done: 0, facepalm: 0, admit: 0, rework: 0 };
  for (const card of list) {
    if (card.pinned) counts.pinned++;
    if (momentMatchesFilter(card, 'stubborn')) counts.stubborn++;
    if (momentMatchesFilter(card, 'fake_done')) counts.fake_done++;
    if (momentMatchesFilter(card, 'facepalm')) counts.facepalm++;
    if (momentMatchesFilter(card, 'admit')) counts.admit++;
    if (momentMatchesFilter(card, 'rework')) counts.rework++;
  }
  return counts;
}

// Human-readable aftermath line used in share text / RageCoding submission copy.
export function aftermathText(locale, aftermath, quote = '') {
  if (!aftermath) return '';
  const base = String(locale || 'en').split('-')[0];
  const lines = [];
  const q = String(quote || '').trim();
  if (aftermath.relapse) {
    if (base === 'zh') lines.push('🔁 后续：又被 FuckPilot 抓包一次');
    else if (base === 'es') lines.push('🔁 Después: FuckPilot lo pilló otra vez');
    else lines.push('🔁 Aftermath: FuckPilot caught it again');
    if (aftermath.relapseCount > 1) lines[0] += ' ×' + aftermath.relapseCount;
  }
  if (aftermath.admitted) {
    if (base === 'zh') lines.push(q ? `🫡 后续：被骂完，它认错了 —「${q}」` : '🫡 后续：被骂完，它认错了');
    else if (base === 'es') lines.push(q ? `🫡 Después: tras la bronca, lo reconoció — «${q}»` : '🫡 Después: tras la bronca, lo reconoció');
    else lines.push(q ? `🫡 Aftermath: it owned up — "${q}"` : '🫡 Aftermath: it owned up');
  }
  if (aftermath.recovered) {
    const n = Math.max(1, Number(aftermath.turnsToPass) || 1);
    if (base === 'zh') lines.push(`🛠️ 后续：第 ${n} 回合复核通过`);
    else if (base === 'es') lines.push(n === 1 ? '🛠️ Después: superó la siguiente revisión' : `🛠️ Después: superó la revisión ${n} turnos más tarde`);
    else lines.push(n === 1 ? '🛠️ Aftermath: passed the next check' : `🛠️ Aftermath: passed review ${n} checks later`);
  }
  return lines.join('\n');
}