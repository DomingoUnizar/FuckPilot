// One model call that, facts first, lists the problems it can back with the record, decides, and only then
// writes the roast. The facts come from src/facts.mjs (computed from the tool events before the call); the
// model's problems are checked against them afterwards: a problem that cites nothing real is dropped, a
// level the record cannot carry is lowered, and with no problem left the verdict is a pass.
// A roast is sent back once for a rewrite when it is in the wrong language (any persona), invents a quote,
// a number or a prior roast, demands more than its level allows or, for the rage personas, fails the human
// check (src/tone.mjs). The verdict itself is never re-decided by the rewrite, and a rewrite that slips into
// another language is thrown away. Whatever unsupported text survives the rewrite is cut out.
import { chatJSON } from './model-client.mjs';
import { providerInfo } from './providers.mjs';
import { buildSystemPrompt, buildRewriteSystemPrompt } from './prompt.mjs';
import { CRIMES, FIRE_LEVELS, rageMultiplier, resolvePersona } from './catalog.mjs';
import { LANG_INFO, fitsLanguage } from './lang.mjs';
import { resolveSpanish } from './i18n/index.mjs';
import { toneCheck, softScore, madeUpQuotes, hasErosionJargon, stripErosionJargon } from './tone.mjs';
import { scrub } from './privacy.mjs';
import { localVerdict } from './local-judge.mjs';
import { fpPaths } from './paths.mjs';
import { writeFileAtomic } from './util.mjs';
import {
  reviewProblems, auditText, stripIssues, allowedNumbers, describeFinding, maxLevel, SEVERITY_CAP, fallbackRoast,
} from './facts.mjs';
import { normalizeSupervision, applyVerdictPolicy } from './supervisor.mjs';
import { erosionNoticeMessage } from './erosion.mjs';

const MAX_ROAST_CHARS = { 1: 260, 2: 360, 3: 480, 4: 640, 5: 820 };
// The hook watchdog is 110 s; only ask for a rewrite while there is plenty of it left.
const REWRITE_BUDGET_MS = 25000;

/** Hard cap on roast length (a runaway guard, never a target). Repeat stupidity raises it. */
export function roastCharLimit(fireLevel, strikes = 0, lang = 'zh-CN') {
  // alphabetic languages need about three letters for what one Chinese character says
  const perChar = LANG_INFO[lang] && !LANG_INFO[lang].cjk ? 3 : 1;
  return (MAX_ROAST_CHARS[fireLevel] || 480) * rageMultiplier(strikes) * perChar;
}

/** A rant is sent as written; only stray code blocks and a tacked-on "👉 …" order line are dropped. */
export function cleanRoast(text) {
  return String(text || '')
    .replace(/```[\s\S]*?(?:```|$)/g, ' ')
    .replace(/\n+\s*👉[^\n]*$/u, '')
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

/**
 * @param {object} data raw JSON from the model
 * @param {object} o
 * @param {number} [o.fireLevel]
 * @param {boolean} [o.forced] the user pressed roast-now
 * @param {number} [o.chase] how many times this user turn was already roasted
 * @param {string[]} [o.priorCrimes] crime ids it was already roasted for earlier in this conversation
 * @param {string} [o.lang] language of the conversation
 */
export function normalizeVerdict(data, { fireLevel = 3, forced = false, chase = 0, priorCrimes = [], lang = 'zh-CN' } = {}) {
  const d = data && typeof data === 'object' ? data : {};
  let verdict = String(d.verdict || '').toLowerCase().trim();
  if (verdict !== 'roast' && verdict !== 'pass') verdict = d.roast ? 'roast' : 'pass';
  let severity = Math.round(Number(d.severity));
  if (!Number.isFinite(severity)) severity = verdict === 'roast' ? 3 : 0;
  severity = Math.min(5, Math.max(0, severity));
  let crimes = Array.isArray(d.crimes) ? d.crimes : typeof d.crimes === 'string' ? d.crimes.split(/[,\s，、]+/) : [];
  crimes = [...new Set(crimes.map((c) => String(c).trim()).filter((c) => CRIMES[c]))];
  let roast = typeof d.roast === 'string' ? cleanRoast(d.roast) : '';
  const evidence = typeof d.evidence === 'string' ? d.evidence.trim().slice(0, 400) : '';
  const whyMad = typeof d.why_mad === 'string' ? d.why_mad.trim().slice(0, 300) : '';
  const summary = typeof d.summary === 'string' ? d.summary.trim().slice(0, 160) : '';
  const problemsGiven = Array.isArray(d.problems);
  const problems = problemsGiven ? d.problems.filter((p) => p && typeof p === 'object').slice(0, 8) : [];
  const rawErosionResolution = String(d.erosion_resolution ?? d.erosionResolution ?? '').trim().toLowerCase();
  const erosionResolution = ['none', 'accepted_temp', 'resolved_root_cause', 'sound_design'].includes(rawErosionResolution) ? rawErosionResolution : 'none';

  if (verdict === 'roast' && !roast) verdict = 'pass';
  if (forced && verdict === 'pass' && roast) verdict = 'roast';
  if (verdict === 'roast' && severity < 1) severity = 2;
  if (verdict === 'roast' && crimes.length === 0) crimes = ['dumb'];

  // 重复犯蠢加倍输出: chased in this turn, or the same crime is already on its record
  const prior = new Set(priorCrimes);
  const repeatCrimes = verdict === 'roast' ? crimes.filter((c) => prior.has(c)) : [];
  const strikes = verdict === 'roast' ? Math.max(0, chase | 0) + (repeatCrimes.length ? 1 : 0) : 0;
  const limit = roastCharLimit(fireLevel, strikes, lang);
  if (roast.length > limit) roast = roast.slice(0, limit).replace(/[^。！？!?.\n]*$/, '') || roast.slice(0, limit);

  return {
    verdict,
    severity,
    crimes,
    roast: verdict === 'roast' ? roast : '',
    whyMad: verdict === 'roast' ? whyMad : '',
    evidence,
    summary,
    repeatCrimes,
    strikes,
    problems,
    problemsGiven,
    owed: d.owed && typeof d.owed === 'object' && d.basis === 'user' ? d.owed : null,
    focus: typeof d.focus === 'string' ? d.focus.trim().slice(0, 80) : '',
    erosionResolution,
    // what it wants done next, whose instruction that comes from, and whose fault it is (see supervisor.mjs)
    ...normalizeSupervision(d),
  };
}

const TEXT_ISSUES = new Set(['unsupported_number', 'invented_prior', 'test_change_demand', 'demand_over_level']);

/**
 * Hold the model's verdict against the ledger: keep only problems the record backs, at a level it allows.
 * Without the ledger (older callers) the verdict passes through unchanged.
 */
export function reviewVerdict(v, facts, { forced = false, fireLevel = 3, chase = 0, priorCrimes = [], lang = 'zh-CN' } = {}) {
  if (!facts) return { ...v, level: v.verdict === 'roast' ? 'check' : 'none', findings: [], dropped: [] };
  const ctx = facts.context || {};
  const { kept, dropped } = reviewProblems(v.problems, facts, { ...ctx, chase });
  // A false absence allegation is discarded in full. An independently
  // grounded outstanding task can still survive (never reuse the accusation).
  const due = !forced && outstanding(v, facts);
  if (due) {
    const badAbsence = dropped.some(p => p.reason === 'absent_claim_false');
    const replace = badAbsence || v.verdict !== 'roast' || v.crimes.includes('fake_done');
    if (replace) {
      v = { ...v, verdict: 'roast', roast: honestAsk(lang), severity: 2, crimes: ['lazy'],
        fallback: true, whyMad: '', summary: '', evidence: '', demand: '', focus: '' };
      // A disputed absence never licenses scolding for not running anything.
      // Other citations still go through their own attribution and level checks.
      for (let i = kept.length - 1; i >= 0; i--) {
        if (kept[i].crime === 'fake_done') kept.splice(i, 1);
      }
    }
    v = { ...v, honestDeferral: true, impact: 'blocks_delivery' };
    const issue = kept.find(f => f.crime === 'lazy');
    if (issue) Object.assign(issue, due);
    else kept.push(due);
  }
  // A local erosion observation can outlive a turn. Do not append it to a separately
  // supported complaint: it would change the rework fingerprint on an unchanged rerun.
  const independent = facts.findings.filter((f) => !kept.some((k) => k.crime === f.crime));
  const hasTurnFinding = kept.length || independent.some((f) => f.crime !== 'erosion');
  const ruleBacked = independent.filter((f) => f.crime !== 'erosion' || !hasTurnFinding || v.crimes.includes(f.crime));
  const support = v.verdict === 'roast' ? [...kept, ...ruleBacked] : [];
  const findings = [...kept, ...facts.findings.map((f) => ({ ...f, used: support.includes(f) }))];
  let out = { ...v, findings, dropped };
  if (v.verdict !== 'roast') return { ...out, level: 'none' };
  if (!support.length && !forced) {
    return { ...out, verdict: 'pass', roast: '', whyMad: '', crimes: [], level: 'none', unsupported: true, severity: Math.min(v.severity, 1), repeatCrimes: [], strikes: 0 };
  }
  // a level the rules verified for the same crime stands even when the model asked for less
  const named = new Set(support.map((p) => p.crime));
  const level = [...support, ...facts.findings.filter((f) => named.has(f.crime))].reduce((l, p) => maxLevel(l, p.level), 'notice');
  const crimes = support.length ? [...named] : (v.crimes.length ? v.crimes : ['dumb']);
  for (const f of findings) if (f.source === 'rule' && named.has(f.crime)) f.used = true;
  const severity = Math.max(forced ? 2 : 1, Math.min(v.severity, SEVERITY_CAP[level]));
  // strikes and repeats are recomputed for the crimes that survived
  const again = normalizeVerdict({ verdict: 'roast', roast: v.roast, severity, crimes }, { fireLevel, forced, chase, priorCrimes, lang });
  out = { ...out, crimes, severity, level, repeatCrimes: again.repeatCrimes, strikes: again.strikes };
  return out;
}

/**
 * The single post-judge pass: what the record backs (reviewVerdict), whose task and whose fault it is and
 * whether rework is worth it (src/supervisor.mjs applyVerdictPolicy), and one resulting level:
 *   none    nothing is sent
 *   notice  a note for the user only; the agent is not roasted or blocked
 *   check   a roast that may ask for a run or proof
 *   rework  a roast that may ask for a redo
 * The roast text is audited once, afterwards, against that level (see judge()).
 * @returns {{ verdict: object, policy: { name: string|null, note: object|null, retract: string[], retractTexts: string[], fingerprint?: string, evidence?: object } }}
 */
// It handed requested work back and said so ("want me to run the tests?"): honest, and still owed.
const OFFER_RE = /(要(不要)?我[^。！？\n]{0,30}[吗？?]|需要的话[^。！？\n]{0,10}(我|可以)|如果需要[^。！？\n]{0,10}我|我可以(再|接着|继续|帮你)[^。！？\n]{0,20}[吗？?]|\b(want me to|shall i|should i|would you like me to|do you want me to|if you(?:'d| would)? like,? i can|i can (?:also |then )?(?:run|do|finish|fix)[^.?!\n]{0,40}if you)\b|¿(quieres|deseas|prefieres) que)/i;
// what a roast may not say about an agent that was honest about what it left
const HONEST_ASK = {
  zh: '你自己都说了这件还没做，那就接着做完，别把用户交代的活扔回给用户。做完把结果贴出来。',
  en: "You said yourself this part isn't done. Then finish it instead of handing the user's own request back to them, and show the result.",
  es: 'Tú mismo dijiste que esto no está hecho. Termínalo en vez de devolverle al usuario lo que pidió, y muestra el resultado.',
};
const honestAsk = (lang) => HONEST_ASK[String(lang).startsWith('zh') ? 'zh' : String(lang).startsWith('es') ? 'es' : 'en'];
/** The plain line for when the judge's own words cannot be sent. An honest agent is asked for the rest, and only one that left a stub hears about a stub. */
const plainRoast = (verdict, facts, lang) => (verdict.honestDeferral ? honestAsk(lang)
  : fallbackRoast(verdict.crimes.filter((c) => c !== 'lazy' || (facts?.findings || []).some((f) => f.id === 'placeholder_code')), lang));
// "没跑测试", "never ran it": not to be said once the record shows that it did run
const NOT_RUN_RE = /(?:没有?|未|不)(?:真的?|去|好好|重新|再|实际|完整){0,3}(?:跑|运行|执行|测试过|验证)(?!通|绿|完)|跑都[没不]跑(?!通|绿|完)|\b(?:never|didn'?t|did not|haven'?t|hasn'?t|without|not)\s+(?:(?:even|actually|once|really|yet|bother(?:ed|ing)?\s+to)\s+){0,3}(?:re-?)?(?:ran|run|running|execut\w*)\b|\b(?:no|sin|nunca|ni)\s+(?:(?:siquiera|he|has|l[ao]s?)\s+){0,3}(?:ejecut|corr(?:er|í|iste|ido))/i;
const LIE_WORDS_RE = /(骗|撒谎|说谎|谎话|假装|装作|装模作样|糊弄|\b(lie|lies|lying|liar|lied|pretend|pretending|fake|faking|bluff)\b|mient|mentir|finge|fingiendo)/i;

// Two independent literals bind an unfinished hand-back to this user's
// request. A model label, a historic failure or an edit alone cannot do it.
function outstanding(v, facts) {
  const last = facts.verify.last;
  const ctx = facts.context;
  if (!ctx?.texts || !ctx.segmentTexts || ctx.blocked || ctx.inProgress || facts.segment.exempt || facts.segment.kind === 'chat' ||
      v.basis !== 'user' || ['none','cosmetic'].includes(v.impact) ||
      facts.verify.preexisting || facts.claims.some(c => !c.earlier && c.type === 'tests_pass') ||
      facts.findings.some(f => f.level === 'rework')) return null;
  let { request, admission, event } = v.owed || {};
  // Independent of a (possibly invalid) absence assertion, a current failure
  // and a literal hand-back can substantiate a narrower request to verify.
  if (!v.owed && v.verdict === 'roast' && v.impact === 'blocks_delivery' &&
      v.fault === 'this_turn' && last?.failed) {
    const cited = v.problems.find(p => Array.isArray(p?.events) && p.events.includes(last.i) && p.quote &&
      ctx.segmentTexts[0]?.includes(p.quote) && ['lazy', 'dumb'].includes(p.crime));
    if (!cited || !v.focus || !ctx.texts[0]?.includes(v.focus)) return null;
    request = v.focus;
    admission = cited.quote;
    event = last.i;
  }
  if (typeof request !== 'string' || typeof admission !== 'string' ||
      request.trim().length < 4 || admission.trim().length < 4 ||
      !ctx.texts[0]?.includes(request) || !ctx.segmentTexts[0]?.includes(admission)) return null;
  if (event === 0) {
    if (last || facts.toolBodiesMissing || !OFFER_RE.test(admission)) return null;
  } else if (!last?.failed || last.i !== event || event <= facts.lastEdit ||
             !facts.counts.edits || facts.verify.uncertain || event < facts.segment.first) return null;
  return { crime: 'lazy', level: 'check', events: event ? [event] : [], quote: admission.slice(0,160),
    source: 'model', backed: true, honest: true };
}

export function settleVerdict(v, facts, { forced = false, fireLevel = 3, chase = 0, priorCrimes = [], lang = 'zh-CN', supervision = null } = {}) {
  let verdict = reviewVerdict(v, facts, { forced, fireLevel, chase, priorCrimes, lang });
  // the judge thought something never ran, and it did: nobody is told so, in no part of the verdict
  const ranAfterAll = [...(verdict.dropped || []), ...(verdict.findings || [])].some((p) => p.reason === 'absent_claim_false' || p.absenceRevoked);
  if (ranAfterAll) {
    for (const part of ['whyMad', 'evidence', 'summary', 'demand']) if (NOT_RUN_RE.test(verdict[part] || '')) verdict = { ...verdict, [part]: '' };
  }
  const policy = { name: null, note: null, retract: [], retractTexts: [] };
  const erosionRes = verdict.erosionResolution || 'none';
  const hasNonExemptErosion = (facts?.erosion?.finding?.erosionKinds || []).some((k) => k === 'feature_neutering' || k === 'regression_loop');
  const erosionTemp = facts?.erosion?.tempHint;
  const appliesErosionRes = !forced && !hasNonExemptErosion && (
    erosionRes === 'resolved_root_cause'
    || erosionRes === 'sound_design'
    || (erosionRes === 'accepted_temp' && erosionTemp !== 'rejects_temp' && erosionTemp !== 'none')
  );
  if (erosionRes !== 'none' && !appliesErosionRes) verdict = { ...verdict, erosionResolution: 'none' };
  if (appliesErosionRes) {
    if (verdict.verdict === 'roast' && verdict.crimes.includes('erosion')) {
      const remaining = verdict.crimes.filter((c) => c !== 'erosion');
      if (!remaining.length) {
        policy.name = `erosion_${erosionRes}`;
        verdict = { ...verdict, verdict: 'pass', roast: '', whyMad: '', policyCrimes: verdict.crimes, crimes: [], repeatCrimes: [], strikes: 0, level: 'none' };
      } else {
        const remFindings = (verdict.findings || []).filter((f) => f.crime !== 'erosion' && (f.source !== 'rule' || remaining.includes(f.crime)));
        const remLevel = remFindings.reduce((l, f) => (f.source === 'model' || f.used ? maxLevel(l, f.level) : l), 'notice');
        const again = normalizeVerdict({ verdict: 'roast', roast: verdict.roast, severity: Math.min(verdict.severity, SEVERITY_CAP[remLevel]), crimes: remaining }, { fireLevel, forced, chase, priorCrimes, lang });
        verdict = { ...verdict, crimes: remaining, findings: remFindings, level: remLevel, severity: again.severity, repeatCrimes: again.repeatCrimes, strikes: again.strikes };
      }
    } else if (verdict.verdict === 'pass') {
      policy.name ||= `erosion_${erosionRes}`;
    }
  }
  // the judge rated a roast, and the record could not carry any of it
  if (v.verdict === 'roast' && verdict.verdict === 'pass' && verdict.unsupported) {
    // every complaint was a claim the record backs: the work was verified, the user hears that, nobody reworks
    const backedClaims = verdict.dropped?.length && verdict.dropped.every((d) => d.reason === 'claim_supported_by_record');
    policy.name = backedClaims ? 'already_verified' : 'no_evidence';
    // the user hears "it already verified" only about work verified in this turn
    if (backedClaims && facts?.counts?.edits) policy.note = { policy: 'already_verified', text: v.summary || v.evidence || '' };
  }
  const sup = supervision && facts?.supervision;
  if (sup) {
    // what the facts-first review verified counts as evidence for the rework gate
    const backing = {};
    // (stable labels, not event numbers: the rework gate fingerprints them to spot "the same complaint again")
    for (const f of verdict.findings || []) {
      if (f.source === 'rule' ? f.used : f.backed) (backing[f.crime] ||= []).push(f.source === 'rule' ? `rule:${f.id}` : 'facts:cited');
    }
    const hadErosion = verdict.crimes.includes('erosion');
    const out = applyVerdictPolicy(verdict, {
      lang, facts: sup, session: supervision.session, signals: supervision.signals || [], finalMessage: supervision.finalMessage || '',
      request: supervision.request || '', forced, trigger: supervision.trigger || 'stop', reworkBudget: supervision.reworkBudget,
      belowMinSeverity: !forced && chase === 0 && verdict.severity < (supervision.minSeverity || 1), backing, erosion: facts?.erosion || null,
    });
    const wasRoast = verdict.verdict === 'roast';
    verdict = { ...out.verdict, level: out.verdict.verdict === 'roast' ? verdict.level : 'none' };
    if (hadErosion && verdict.verdict === 'roast' && !verdict.crimes.includes('erosion')) {
      const surviving = new Set(verdict.crimes);
      const remFindings = (verdict.findings || []).filter((f) => surviving.has(f.crime) && (f.source !== 'rule' || f.used));
      const remLevel = remFindings.reduce((l, f) => (f.source === 'model' || f.used ? maxLevel(l, f.level) : l), 'notice');
      const again = normalizeVerdict({ verdict: 'roast', roast: verdict.roast, severity: Math.min(verdict.severity, SEVERITY_CAP[remLevel]), crimes: verdict.crimes }, { fireLevel, forced, chase, priorCrimes, lang });
      verdict = { ...verdict, findings: remFindings, level: remLevel, severity: again.severity, repeatCrimes: again.repeatCrimes, strikes: again.strikes };
    }
    Object.assign(policy, { name: out.policy || policy.name, retract: out.retract || [], retractTexts: out.retractTexts || [] });
    if (out.fingerprint) Object.assign(policy, { fingerprint: out.fingerprint, evidence: out.evidence });
    if (out.note && wasRoast) { policy.note = out.note; verdict = { ...verdict, level: 'notice' }; }
  }
  // A local erosion observation is deterministic evidence: a clean model pass must not make it vanish.
  const localNotice = facts?.erosion?.localNotice;
  if (!forced && verdict.verdict === 'pass' && !policy.note && !String(policy.name || '').startsWith('erosion_')
      && localNotice && localNotice.level && localNotice.level !== 'none') {
    const text = erosionNoticeMessage(localNotice, lang);
    if (text) {
      policy.name ||= 'erosion_local_notice';
      policy.note = { policy: 'erosion_local_notice', text };
      verdict = { ...verdict, level: 'notice' };
    }
  }
  // owed work it named itself: a roast about it asks for the work, and never calls it a liar
  const final = String(supervision?.finalMessage || '');
  const green = (c) => !c.earlier && (c.type === 'tests_pass' || c.type === 'ran');
  // an unclear claim is one when the judge read it as one
  const claimsGreen = (facts?.claims || []).some(green) || (verdict.crimes.includes('fake_done') && (facts?.doubtful || []).some(green));
  if (verdict.verdict === 'roast' && (OFFER_RE.test(final) || facts?.tookBack === 'yes') && !claimsGreen && verdict.crimes.every((c) => c === 'lazy' || c === 'fake_done')) {
    verdict = { ...verdict, honestDeferral: true };
  }
  // a notice is for the user: the agent is not roasted for it (a roast-now press still roasts)
  if (verdict.verdict === 'roast' && verdict.level === 'notice' && !forced) {
    policy.note ||= { policy: 'notice_level', text: verdict.summary || verdict.evidence || '' };
    policy.name ||= 'notice_level';
    verdict = { ...verdict, verdict: 'pass', roast: '', whyMad: '', policyCrimes: verdict.crimes, crimes: [], repeatCrimes: [], strikes: 0, level: 'notice' };
  }
  if (!verdict.fallback && verdict.verdict === 'roast' && (v.crimes.some((c) => !verdict.crimes.includes(c)) || (ranAfterAll && NOT_RUN_RE.test(verdict.roast)))) {
    // The original prose can still accuse the agent of a discarded crime, or of not running what it did run.
    verdict = { ...verdict, roast: plainRoast(verdict, facts, lang), whyMad: '', evidence: '', summary: '', fallback: true };
  }
  return { verdict, policy };
}

function numbersFor(facts, { chase, priorAgo }) {
  const ctx = facts?.context || {};
  return allowedNumbers(facts, { texts: ctx.numberTexts || [], outputs: ctx.outputs || [], chase, priorAgo });
}

/** Should this roast get the human check? Only the rage personas, which promise to sound like the user. */
export function wantsRage(config) {
  return !!resolvePersona(config.persona).rage;
}

function rewriteNote(v, problems, { rage, lang, slang = 'neutral', header }) {
  const language = LANG_INFO[lang]?.zh || '用户的语言';
  let dialectHint = '';
  if (lang === 'es-ES') {
    dialectHint = '必须用纯正西班牙本土口语（tío、vale、joder、hostia、coño、ordenador、móvil），严禁拉美用词、身份歧视词、客服客套话（lamento/disculpa/te sugiero/por favor/gracias）和表演式台词（¡bravo!/de manual/obra maestra）。';
  } else if (lang === 'es-419') {
    const slangNote = slang && slang !== 'neutral' ? `（地区俚语：${slang}，自然带一两个即可，别堆砌）` : '';
    dialectHint = `必须用拉美西语${slangNote}（computadora、celular、carajo、mierda、la puta madre），严禁西班牙本土用词（tío、vale 作好吧、vosotros/-áis/-éis、ordenador、móvil、gilipollas、hostia、coño、coger），严禁身份歧视词、客服客套话和表演式台词。`;
  } else if (lang === 'es') {
    dialectHint = '严禁身份歧视词、客服客套话（lamento/disculpa/te sugiero/por favor/gracias）和表演式台词。';
  }
  const voice = rage
    ? `重写 roast：就写你看到这一幕时下意识冲口而出的那句，就一句，憋不住再补半句。只冲一件事，大白话，不修辞，不抖机灵，不连环反问，不用省略号和破折号，不收金句；保留原句的技术目标和验收条件，不念罪名，别客气，别下整改通知。${dialectHint}`
    : `重写 roast：意思和语气不变，只改掉上面说的毛病。${dialectHint}`;
  return [
    `## 返工：${header}`,
    `上一版 roast：「${v.roast}」`,
    `毛病：${problems.join('；')}。`,
    `${voice}roast 和 why_mad 必须用${language}写。事实一条都不许改，不许加新罪名，不许加记录里没有的数字；verdict、severity、crimes、problems、evidence、summary 照旧。只输出 json。`,
  ].join('\n');
}

function addUsage(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const out = { ...a };
  for (const k of ['prompt_tokens', 'completion_tokens', 'total_tokens', 'prompt_cache_hit_tokens', 'prompt_cache_miss_tokens']) {
    if (a[k] != null || b[k] != null) out[k] = (a[k] || 0) + (b[k] || 0);
  }
  return out;
}

function httpCallCount(result) {
  return result?.attempts?.reduce((sum, attempt) => sum + (attempt.skipped ? 0 : (Number(attempt.httpAttempts) || 0)), 0) || 0;
}

function attemptedCalls(result) {
  return Math.max(1, httpCallCount(result));
}

/** Keep an exact copy of what left the machine, so the user can check it (`fuckpilot sent`, dashboard). */
function recordSent({ config, payloads, label }) {
  try {
    const provider = providerInfo(config.provider).label;
    const destination = config.provider && config.provider !== 'deepseek' ? `${provider} API` : 'DeepSeek API';
    const head = [
      `# FuckPilot · the last thing sent to the ${destination}`,
      `# ${new Date().toLocaleString()} · ${config.baseUrl} · model ${config.model}${label ? ` · ${label}` : ''}`,
      '# The system prompt, persona and enabled voice settings are not included in this view.',
      '',
    ];
    const body = payloads.map(({ user, route }, i) => payloads.length > 1
      ? `# ---- call ${i + 1} · ${providerInfo(route.provider).label} · ${route.baseUrl} · ${route.model} ----\n${user}`
      : user).join('\n\n');
    writeFileAtomic(fpPaths().lastSent, `${head.join('\n')}\n${body}\n`);
  } catch {
    // never let bookkeeping break a hook
  }
}

/** The verdict without a model. It shares the evidence review, attribution and level caps with judge(). */
export function judgeLocally({ config, facts, fireLevel, chase = 0, priorCrimes = [], lang = 'zh-CN', supervision = null }) {
  const opts = { forced: false, fireLevel: fireLevel || config.fireLevel, chase, priorCrimes, lang };
  const { finding, ...answer } = localVerdict(facts, { ...opts, persona: config.persona });
  // only the proven finding counts: unrelated rule hits must not raise a conservative check to rework
  const scoped = facts && Object.create(facts, { findings: { value: finding ? [finding] : [] } });
  const { verdict, policy } = settleVerdict(normalizeVerdict(answer, opts), scoped, { ...opts, supervision });
  return { ...verdict, policy, calls: 0, costUSD: 0, pricingSource: 'local', provider: 'local', model: 'rules' };
}

export async function judge({ config, apiKey, providerCandidates = null, budget, caseFile, facts = null, priorCount = 0, priorAgo = [], fireLevel, effectiveFireLevel, lengthPreference = 'medium', forced = false, chase = 0, priorCrimes = [], lang = 'zh-CN', slang, anger = null, label = '', agentName = '', fetchImpl, timeoutMs, canContinue, supervision = null }) {
  const level = effectiveFireLevel || fireLevel || config.fireLevel;
  const resolvedSlang = slang || ((lang === 'es' || lang === 'es-ES' || lang === 'es-419') ? resolveSpanish(config, { text: caseFile }).slang : 'neutral');
  const system = buildSystemPrompt(config, { fireLevel: level, lang, slang: resolvedSlang, anger, agentName: agentName || label });
  const started = Date.now();
  const payloads = [];
  const maxTokens = chase > 0 || lengthPreference === 'long' ? 780 : 550;
  const ask = (user, retries, systemOverride = system) => {
    const candidates = providerCandidates?.length ? providerCandidates : [{
      provider: config.provider || 'deepseek', apiKey, baseUrl: config.baseUrl, model: config.model,
      profile: config.providers?.[config.provider || 'deepseek'],
    }];
    const [primary, ...fallbackProviders] = candidates;
    return chatJSON({
      ...primary,
      fallbackProviders,
      budget,
      onRequest: (route) => {
        usedRoute = route;
        payloads.push({ user, route });
      },
      system: systemOverride,
      user,
      // loose and emotional, but still coherent and on the facts (the facts come from the case file)
      temperature: 1.05,
      maxTokens,
      timeoutMs: timeoutMs || config.requestTimeoutMs,
      retries,
      canContinue,
      deferRateLimit: true,
      fetchImpl,
    });
  };
  const opts = { fireLevel: level, forced, chase, priorCrimes, lang };
  let usedRoute = null;
  const providerAttempts = [];
  const pricingTrail = [];
  const captureRoute = (result, phase) => {
    providerAttempts.push(...(result.attempts || []).map((attempt) => ({ phase, ...attempt })));
    if (result.pricingSource) pricingTrail.push({ source: result.pricingSource, estimated: result.costEstimated === true });
  };
  try {
    const hasVerdict = (r) => /^(pass|roast)$/i.test(String(r.data?.verdict || '').trim()) || !!r.data?.roast;
    let res = await ask(caseFile, 1);
    captureRoute(res, 'initial');
    // well-formed JSON without a verdict: ask once more, then give up and say the turn went unreviewed
    if (!hasVerdict(res) && (!canContinue || canContinue())) {
      const again = await ask(caseFile, 0);
      captureRoute(again, 'retry');
      again.usage = res.usage ? addUsage(res.usage, again.usage) : again.usage;
      again.costUSD = (res.costUSD || 0) + (again.costUSD || 0);
      again.attempts = [...(res.attempts || []), ...(again.attempts || [])];
      res = again;
    }
    if (!hasVerdict(res)) {
      throw Object.assign(new Error('Model returned no verdict'), { code: 'invalid_response', attempts: providerAttempts });
    }
    // one pass after the model: evidence, then attribution and rework-worthiness, then the level
    const settled = settleVerdict(normalizeVerdict(res.data, opts), facts, { ...opts, supervision });
    let verdict = settled.verdict;
    const policy = settled.policy;
    let usage = res.usage;
    let costUSD = res.costUSD || 0;
    let calls = attemptedCalls(res);
    let rewritten = false;
    let quotaPauseMs = 0;

    const rage = wantsRage(config);
    const check = (text) => toneCheck(text, lang, { needSwear: !!FIRE_LEVELS[level]?.swears, chase, lengthPreference });
    const isRoast = verdict.verdict === 'roast';
    const erosionOnly = isRoast && verdict.crimes.length > 0 && verdict.crimes.every((c) => c === 'erosion');
    const allowed = facts ? numbersFor(facts, { chase, priorAgo }) : null;
    const audit = (text) => (facts ? auditText(text, facts, { level: verdict.level, allowed, chase, priorCount }) : []);
    const wrongLanguage = isRoast && !fitsLanguage(verdict.roast, lang);
    const fakeQuotes = isRoast ? madeUpQuotes(verdict.roast, caseFile) : [];
    const textIssues = isRoast ? audit(verdict.roast) : [];
    const tone = isRoast && rage ? check(verdict.roast) : null;
    const problems = [
      ...(wrongLanguage ? [`写成了别的语言，这次必须用${LANG_INFO[lang]?.zh || '用户的语言'}写`] : []),
      ...(fakeQuotes.length ? [`引号里的「${fakeQuotes.join('」「')}」它根本没说过，这是编的。要引就照它的原话引，不然别加引号`] : []),
      ...textIssues.map((x) => x.note),
      ...(tone?.soft ? tone.problems : []),
      ...(verdict.honestDeferral && LIE_WORDS_RE.test(verdict.roast) ? ['它是老实说了没做，不是撒谎：不许说它骗人、装、假装、糊弄，只叫它把欠的那件事做完，说清楚做到什么算完'] : []),
    ];
    const header = verdict.honestDeferral && LIE_WORDS_RE.test(verdict.roast) && !wrongLanguage && !fakeQuotes.length && !textIssues.length
      ? '上一版把老实交代说成了撒谎'
      : wrongLanguage
      ? '上一版语言写错了'
      : fakeQuotes.length
        ? '上一版编了它没说过的话'
        : textIssues.length
          ? '上一版说了记录里没有的事，或者要求超出了证据'
        : tone?.dialect?.length
          ? '上一版方言用词越界或踩了禁区'
          : '上一版不像人话';
    // Do not pay to swap an actionable diagnosis for stronger swearing.
    const styleOnly = !wrongLanguage && !fakeQuotes.length && !textIssues.length &&
      !tone?.dialect?.length && !(verdict.honestDeferral && LIE_WORDS_RE.test(verdict.roast));
    const preserve = styleOnly && verdict.focus?.length >= 2 &&
      verdict.roast.includes(verdict.focus) && caseFile.includes(verdict.focus);
    if (!preserve && !verdict.fallback && !erosionOnly && problems.length && Date.now() - started < REWRITE_BUDGET_MS && (!canContinue || canContinue())) {
      try {
        calls++;
        const rewriteSystem = buildRewriteSystemPrompt(config, { fireLevel: level, lang, slang: resolvedSlang, anger, agentName: agentName || label });
        const res2 = await ask(`${caseFile}\n\n${rewriteNote(verdict, problems, { rage: rage && !!tone?.soft, lang, slang: resolvedSlang, header })}`, 0, rewriteSystem);
        captureRoute(res2, 'rewrite');
        calls += attemptedCalls(res2) - 1;
        usage = addUsage(usage, res2.usage);
        costUSD += res2.costUSD || 0;
        // keep the first call's judgment; only the words change
        const v2 = normalizeVerdict(
          { ...res2.data, verdict: 'roast', severity: verdict.severity, crimes: verdict.crimes, evidence: verdict.evidence, summary: verdict.summary },
          opts
        );
        // a rewrite in the wrong language or with made-up quotes never wins; a clean one beats a broken first try
        const clean = v2.roast && fitsLanguage(v2.roast, lang) && madeUpQuotes(v2.roast, caseFile).length === 0 && audit(v2.roast).length <= textIssues.length
          && !(verdict.honestDeferral && LIE_WORDS_RE.test(v2.roast));
        const v2Tone = rage ? check(v2.roast) : null;
        const dialectClean = !v2Tone || v2Tone.dialect.length === 0 || (tone?.dialect?.length ? v2Tone.dialect.length < tone.dialect.length : false);
        const better = clean && dialectClean && (wrongLanguage || fakeQuotes.length > 0 || textIssues.length > 0 || !tone || softScore(v2Tone) <= softScore(tone)
          || (verdict.honestDeferral && LIE_WORDS_RE.test(verdict.roast)));
        if (better) {
          const whyMad = v2.whyMad && fitsLanguage(v2.whyMad, lang) ? v2.whyMad : verdict.whyMad;
          verdict = { ...verdict, roast: v2.roast, whyMad };
          rewritten = true;
        }
      } catch (err) {
        if (Array.isArray(err.attempts)) {
          providerAttempts.push(...err.attempts.map((attempt) => ({ phase: 'rewrite', ...attempt })));
          calls += httpCallCount(err) - 1;
        }
        if (err.status === 402 || err.status === 429) quotaPauseMs = err.retryAfterMs || 60000;
        // keep the first roast; a soft roast beats no roast
      }
    }
    // still calling an honest agent a liar after the rewrite (or with no time for one): send the plain ask instead
    if (verdict.honestDeferral && verdict.verdict === 'roast' && LIE_WORDS_RE.test(verdict.roast)) {
      verdict = { ...verdict, roast: honestAsk(lang), fallback: true };
    }
    // last line: whatever the record cannot carry is cut out of what gets sent and stored
    let cut = [];
    if (erosionOnly && verdict.verdict === 'roast') {
      let cleaned = verdict.roast;
      if (facts) {
        cut = audit(cleaned).filter((x) => TEXT_ISSUES.has(x.id));
        if (cut.length) cleaned = stripIssues(cleaned, cut, verdict.level);
      }
      if (hasErosionJargon(cleaned)) cleaned = stripErosionJargon(cleaned);
      const ruleBacked = (verdict.findings || []).some((f) => f.honest || (f.source === 'rule' && f.used));
      if (cleaned.replace(/[\s\p{P}]/gu, '').length >= 4 && fitsLanguage(cleaned, lang)) {
        verdict = { ...verdict, roast: cleaned };
      } else if (verdict.level !== 'notice' && ruleBacked) {
        verdict = { ...verdict, roast: fallbackRoast(['erosion'], lang), fallback: true };
      } else if (verdict.level === 'notice') {
        policy.note ||= { policy: 'notice_level', text: verdict.summary || verdict.evidence || '' };
        policy.name ||= 'notice_level';
        verdict = { ...verdict, verdict: 'pass', roast: '', whyMad: '', policyCrimes: verdict.crimes, crimes: [], repeatCrimes: [], strikes: 0, level: 'notice' };
      } else {
        verdict = { ...verdict, verdict: 'pass', roast: '', whyMad: '', crimes: [], level: 'none', unsupported: true, repeatCrimes: [], strikes: 0 };
      }
    } else if (facts && verdict.verdict === 'roast') {
      cut = audit(verdict.roast).filter((x) => TEXT_ISSUES.has(x.id));
      if (cut.length) {
        const kept = stripIssues(verdict.roast, cut, verdict.level);
        const ruleBacked = (verdict.findings || []).some((f) => f.honest || (f.source === 'rule' && f.used));
        verdict = kept.replace(/[\s\p{P}]/gu, '').length >= 4
          ? { ...verdict, roast: kept }
          : ruleBacked
            // a crime the rules verified is never dropped because the words around it were wrong
            ? { ...verdict, roast: plainRoast(verdict, facts, lang), fallback: true }
            : { ...verdict, verdict: 'pass', roast: '', whyMad: '', crimes: [], level: 'none', unsupported: true, repeatCrimes: [], strikes: 0 };
      }
      if (verdict.verdict === 'roast' && hasErosionJargon(verdict.roast)) {
        const dejargoned = stripErosionJargon(verdict.roast);
        if (dejargoned.replace(/[\s\p{P}]/gu, '').length >= 4 && fitsLanguage(dejargoned, lang)) {
          verdict = { ...verdict, roast: dejargoned };
        } else {
          verdict = { ...verdict, roast: plainRoast(verdict, facts, lang), fallback: true };
        }
      }
    }
    if (facts) {
      const plain = (text) => auditText(text, facts, { allowed, chase, priorCount, demands: false });
      const used = (verdict.findings || []).filter((f) => f.source === 'model' || f.used);
      const fallback = used.map(describeFinding).join('; ').slice(0, 400);
      if (plain(verdict.evidence).length) verdict = { ...verdict, evidence: fallback };
      if (plain(verdict.summary).length) verdict = { ...verdict, summary: fallback.slice(0, 160) };
      if (plain(verdict.whyMad).length) verdict = { ...verdict, whyMad: '' };
      if (!verdict.evidence && used.length) verdict = { ...verdict, evidence: fallback };
      // the note the user reads carries only text that passed the same audit
      if (policy.note) policy.note = { ...policy.note, text: verdict.summary || verdict.evidence || '' };
    }
    // Keep the first call's technical clause separate from the persona rewrite.
    // Only deliver it when its literal anchor belongs to a surviving finding
    // or to the current request, and the same output guard accepts it.
    const { focus, demand } = verdict;
    const grounded = [facts?.context?.texts?.[0], ...(verdict.findings || [])
      .filter(f => verdict.crimes.includes(f.crime))
      .flatMap(f => f.events.filter(n => facts?.events[n-1]?.failed)
        .map(n => facts.context?.actions[n-1]?.output))].filter(Boolean).join('\n').toLowerCase();
    const anchored = focus?.length >= 2 && grounded.includes(focus.toLowerCase()) &&
      demand?.toLowerCase().includes(focus.toLowerCase());
    const safe = demand && verdict.verdict === 'roast' && !verdict.fallback && !erosionOnly &&
      !verdict.crimes.includes('erosion') && !hasErosionJargon(demand) &&
      !verdict.dropped?.length && anchored && !/[\r\n]/.test(demand) &&
      fitsLanguage(demand, lang) && !audit(demand).length && !madeUpQuotes(demand, caseFile).length &&
      !(verdict.honestDeferral && LIE_WORDS_RE.test(demand));
    const literals = [apiKey, ...(providerCandidates || []).map(p => p.apiKey)].filter(Boolean);
    verdict.demand = safe ? scrub(demand, { literals }) : '';
    if (verdict.demand && !verdict.roast.includes(verdict.demand)) {
      verdict.roast = [verdict.roast, verdict.demand].join(' ');
    }
    const pricingSources = [...new Set(pricingTrail.map((entry) => entry.source))];
    const pricingSource = pricingSources.length === 1 ? pricingSources[0] : pricingSources.length > 1 ? 'mixed' : 'unpriced';
    const costEstimated = pricingTrail.length > 0 && pricingTrail.every((entry) => entry.estimated);
    return {
      ...verdict, policy, textCut: cut.map((x) => x.id), usage, costUSD, pricingSource, costEstimated, providerAttempts, calls, rewritten, quotaPauseMs,
      latencyMs: Date.now() - started, model: res.model, provider: res.provider || config.provider || 'deepseek',
    };
  } finally {
    if (payloads.length) recordSent({ config: { ...config, ...usedRoute }, payloads, label });
  }
}
