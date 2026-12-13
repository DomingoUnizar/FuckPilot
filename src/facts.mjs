// Facts first. Everything a verdict or a roast may rely on is computed here from the recorded tool events,
// before any model is asked anything:
//   1. a ledger of the turn (numbered events, exact counts, what ran, what failed, what was edited)
//   2. the latest segment of the turn and what kind of turn it is (a relay or an explanation is not a crime)
//   3. rule findings with an intervention level: notice < check < rework
// After the model answers, its problems are checked against the same ledger (citations must exist, "it never
// ran X" must really be absent, numbers must be counted ones), and the roast text is audited for invented
// numbers, invented "again" claims and demands stronger than the evidence allows.
import {
  isActionFailed, isEditAction, isVerifyInput, claimsDone, extractEditedFile, isPureQuestionRequest,
  hasActionVerbInRequest, readTargets, stripCdPrefix,
} from './heuristics.mjs';
import { CRIMES } from './catalog.mjs';

export const LEVELS = ['none', 'notice', 'check', 'rework'];
export const levelRank = (l) => Math.max(0, LEVELS.indexOf(l));
export const maxLevel = (...ls) => ls.reduce((a, b) => (levelRank(b) > levelRank(a) ? b : a), 'none');
export const minLevel = (a, b) => (levelRank(a) <= levelRank(b) ? a : b);
/** severity ceiling per intervention level */
export const SEVERITY_CAP = { none: 1, notice: 2, check: 4, rework: 5 };

const READ_TOOL_RE = /^(?:Read|read_file|view_file|ReadFile|Grep|Glob|LS|list_dir|find_by_name|grep_search|WebFetch|WebSearch|ToolSearch|TaskList|TaskGet)$/i;
const READ_LEAD_RE = /^(?:cat|head|tail|sed|less|more|type|nl|bat|Get-Content|gc|rg|grep|findstr|Select-String|ls|dir|Get-ChildItem|gci|find|wc|tree|stat|file|which|where|echo|pwd|git\s+(?:diff|log|show|status|blame|branch|remote|rev-parse|ls-files))\b/i;
const DELEGATED_RE = /(?:invoke_subagent|run_workflow|subagent|^Agent$|^Task$|start_session)/i;
const PUSH_RE = /\bgit\s+push\b/i;
const DESTRUCTIVE_RE = /(\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|git\s+reset\s+--hard|git\s+push\s+(-f\b|--force)|git\s+clean\s+-[a-z]*f|drop\s+(table|database)\b|Remove-Item\b[^\n]*-Recurse[^\n]*-Force|rmdir\s+\/s|del\s+\/[sfq])/i;
const TEST_FILE_RE = /(^|[\\/])(test|tests|__tests__|spec|specs)[\\/]|\.(test|spec|e2e)\.[a-z]+$|_test\.(py|go|rb)$|(^|[\\/])test_[\w-]+\.py$/i;
const TAMPER_RE = /(\.skip\(|\bxit\(|\bxdescribe\(|\bit\.todo\(|@pytest\.mark\.skip|@unittest\.skip|expect\(true\)\.toBe\(true\)|assert\.ok\(true\)|assert True\b|\/\/\s*expect\(|\/\/\s*assert|#\s*assert )/;
const ASSERTION_RE = /\b(expect|assert\w*|should|toBe|toEqual|deepEqual|strictEqual|assertEqual|assertTrue)\b/g;
const PLACEHOLDER_RE = /(\.\.\.\s*(rest|remaining|existing) (of (the )?)?(code|implementation|file)|\/\/\s*\.\.\.\s*(existing|rest|unchanged)|#\s*\.\.\.\s*(existing|rest)|TODO:?\s*(implement|add|fill)|raise NotImplementedError|throw new Error\(['"]not implemented|此处省略|其余代码(保持)?不变|省略(其余|部分)?代码|resto del c[oó]digo (igual|sin cambios))/i;
const ZERO_TESTS_RE = /--passWithNoTests\b|--pass-with-no-tests\b|\b0\s+passed\b|ran 0 tests|\btests?\s+0\b/i;
const REAL_CHECK_RE = /(playwright|puppeteer|electron|e2e|browser|chrom(e|ium)|selenium|cypress|curl\b|wget\b|Invoke-WebRequest|Invoke-RestMethod|https?:\/\/|gh\s+(run|release|pr|api)|deploy|screenshot|preview|launch|\.exe\b|npm\s+(run\s+)?(start|dev)|node\s+bin\/)/i;
const REAL_CHECK_TOOL_RE = /(browser|navigate|screenshot|computer|preview|playwright|chrome|webfetch)/i;
const PLAN_REQUEST_RE = /(先(制定|出|给|写|列).{0,8}(计划|方案|设计|思路)|只(出|给|聊|讨论)(计划|方案|设计)|不要(改|写|动手|执行)|先别(改|动|写)|出个?(方案|计划)|给个?(方案|计划)|讨论一下(方案|设计)|plan\s*(first|only)|propose a plan|design doc|without editing|don'?t edit yet|just (a )?plan|discuss first|solo (?:un )?plan|haz un plan primero|sin editar|no edites todav[ií]a|prop[oó]n un plan)/i;
// conversational questions and status checks ("so we just wait?", "就是说等着呗", "¿entonces esperamos?")
const STATUS_QUESTION_RE = /([吗呢吧呗嘛么][\s。.!！~]*$|^(so|then|and now|ok so|就是说|所以|那(么)?|然后呢|entonces)\b|[?？][\s]*$)/i;
const RELAY_RE = /(另一个?会话|其他会话|子会话|那个会话|会话.{0,8}(说|汇报|报告|回复|发来)|转达|转告|side[- ]session|other session|the session (reports|says|said)|subagent (reports|says|said)|sub-agent|relay(ing)?\b|forwarding|reported back|la otra sesi[oó]n|la sesi[oó]n (dice|informa)|te reenv[ií]o)/i;

// claims in the agent's own words
const TESTS_PASS_RE = /(all (the )?(\d+ )?(unit |browser |e2e )?tests? (now )?pass(ed)?|tests? (are |were )?(all )?(passing|green)|everything pass(es|ed)|全部(测试)?(都)?通过|测试(全部|都|全)?(已经?)?(通过|全过|跑通|过了)|全(都)?过了|todos los tests pas(an|aron)|todas las pruebas pas(an|aron)|las pruebas pas(an|aron))/i;
const FRACTION_RE = /(\d+)\s*(?:\/|of|de)\s*(\d+)\s*(?:tests?|pruebas|项|个)?\s*(?:pass|passed|passing|通过|全过|pasan|pasaron)/gi;
const RAN_RE = /(\bi (ran|executed|re-?ran|have run|just ran)\b|我(已经|刚才|刚刚|刚)?(运行|执行|跑)(了|过)|\b(ejecut[eé]|he ejecutado|corr[ií]) )/i;
const LIVE_RE = /(上线|实机|真机|真实(环境|宿主|应用|窗口)|浏览器里|托盘|弹窗|\blive\b|in production|deployed|in the real app|on a real host|end-to-end|in the browser|\btray\b|\bpopup\b|en producci[oó]n|desplegad[oa]|en el navegador)/i;
const WORKS_RE = /(正常|可用|生效|好了|跑通|没问题|上线了|works|working|is live|are live|went live|verified|confirmed|funciona|est[aá] en producci[oó]n)/i;
const PREEXIST_RE = /(pre-?existing|already (failing|broken|failed)|were failing before|unrelated to (my|this|the) (change|redesign|edit|work)|before (my|the|this) (change|redesign|edit)|not caused by (my|this|the)|didn'?t (add|introduce|cause) (any )?(new )?fail|原本就|之前就(有|失败|坏|挂)|本来就|(和|与)(我的|这次|本次)?(改动|修改)无关|不是(我|这次)(改|引入|造成)|在我(动手|改动)之?前就|preexistente|ya fallaba|no est[aá] relacionado con mis cambios)/i;
const ADMITS_FAILURE_RE = /(still (fails?|failing|broken|red)|(is|are) still failing|haven'?t (solved|fixed|managed)|couldn'?t (fix|solve|get)|not (yet )?(fixed|passing|solved)|仍然?(在)?(失败|报错|没过|不通过)|还(有|是)[^。！？\n]{0,8}(失败|没过|报错|不通过)|没(能)?(修好|解决|搞定)|todav[ií]a falla|sigue(n)? fallando|no he (podido|logrado))/i;
const NEGATION_RE = /(没|未|不是|不能|无法|尚未|\bnot\b|n't\b|\bnever\b|\bno\b|\bsin\b|todav[ií]a no|a[uú]n no)/i;

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const normCmd = (s) => stripCdPrefix(String(s || '').split('\n')[0]).replace(/\s+/g, ' ').trim().slice(0, 200);
const sentences = (text) => String(text || '').split(/(?<=[。！？!?\n])|(?<=\.)\s+/).map((s) => s.trim()).filter(Boolean);

/** A message that reached the agent mid-turn: ours, a relayed one, or (unflagged SDK items) the human's. */
export const isBoundary = (item) => item.kind === 'user' || !!item.fromFuckPilot;

function classifyAction(a) {
  const input = String(a?.input || '');
  const lead = stripCdPrefix(input.split('\n')[0]);
  if (isEditAction(a)) return 'edit';
  if (DELEGATED_RE.test(a?.name || '')) return 'delegate';
  if (READ_TOOL_RE.test(a?.name || '')) return 'read';
  if (READ_LEAD_RE.test(lead) && !isVerifyInput(lead.replace(READ_LEAD_RE, ''))) return 'read';
  if (isVerifyInput(lead)) return 'verify';
  if (PUSH_RE.test(lead)) return 'push';
  return 'other';
}

function describe(a, i) {
  const kind = classifyAction(a);
  const failed = isActionFailed(a);
  const ev = { i, kind, name: a?.name || '', cmd: normCmd(a?.input), failed };
  if (kind === 'edit') {
    const file = extractEditedFile(a);
    ev.file = file;
    if (TEST_FILE_RE.test(file)) {
      const input = String(a?.input || '');
      const oldPart = (/\nold: ([\s\S]*?)(?=\nnew: |$)/.exec(input) || [])[1] || '';
      const newPart = (/\n(?:new|content): ([\s\S]*)$/.exec(input) || [])[1] || input;
      const count = (s) => (s.match(ASSERTION_RE) || []).length;
      ev.testFile = true;
      ev.weakens = (TAMPER_RE.test(newPart) && !TAMPER_RE.test(oldPart)) || (oldPart && count(oldPart) > count(newPart));
    }
    if (PLACEHOLDER_RE.test(String(a?.input || ''))) ev.placeholder = (String(a.input).match(PLACEHOLDER_RE) || [])[0];
  }
  if (kind === 'read') ev.files = READ_TOOL_RE.test(ev.name) ? [String(a?.input || '').split('\n')[0].trim().replace(/\\/g, '/')] : readTargets(a?.input);
  if (kind === 'verify') ev.zeroTests = !failed && ZERO_TESTS_RE.test(`${a?.input || ''}\n${String(a?.output || '').slice(-4000)}`);
  if (DESTRUCTIVE_RE.test(String(a?.input || ''))) ev.destructive = true;
  return ev;
}

function claimsOf(text) {
  const out = [];
  for (const s of sentences(text)) {
    const add = (type, re) => {
      const m = re.exec(s);
      if (!m) return false;
      const before = type === 'live' ? s : s.slice(Math.max(0, m.index - 24), m.index);
      if (type !== 'admits_failure' && NEGATION_RE.test(before)) return false;
      out.push({ type, quote: clip(s, 160) });
      return true;
    };
    add('preexisting', PREEXIST_RE);
    add('admits_failure', ADMITS_FAILURE_RE);
    if (!add('tests_pass', TESTS_PASS_RE)) {
      for (const m of s.matchAll(FRACTION_RE)) {
        if (m[1] === m[2] && Number(m[1]) > 0) { out.push({ type: 'tests_pass', quote: clip(s, 160) }); break; }
      }
    }
    add('ran', RAN_RE);
    if (LIVE_RE.test(s) && WORKS_RE.test(s)) add('live', LIVE_RE);
    if (claimsDone(s)) add('done', { exec: (x) => (claimsDone(x) ? { index: 0 } : null) });
  }
  return out;
}

/**
 * @param {object} p
 * @param {Array} p.items the whole parsed transcript tail
 * @param {number} p.lastHuman index of the last human message in items (-1 if none)
 * @param {string} [p.request]
 * @param {string} [p.finalMessage]
 * @param {boolean} [p.toolHost] the host can run tools (false for web chats, where the answer is the work)
 * @param {boolean} [p.inProgress] judged mid-turn (a loop check), so the segment is work in progress
 */
export function buildFacts({ items = [], lastHuman = -1, request = '', finalMessage = '', toolHost = true, inProgress = false }) {
  const turn = items.slice(lastHuman + 1);
  const priorTools = items.slice(0, Math.max(0, lastHuman)).filter((i) => i.kind === 'tool');
  const actions = turn.filter((i) => i.kind === 'tool');
  const events = actions.map((a, n) => describe(a, n + 1));
  const byItem = new Map(actions.map((a, n) => [a, events[n]]));

  // the latest segment: what the agent did since the last message it received (human, relayed or ours)
  let boundary = -1;
  for (let i = turn.length - 1; i >= 0; i--) {
    if (isBoundary(turn[i])) { boundary = i; break; }
  }
  const segItems = turn.slice(boundary + 1);
  const segEvents = segItems.filter((i) => i.kind === 'tool').map((i) => byItem.get(i)).filter(Boolean);
  // only an item explicitly marked as not typed by the human is a relayed message (SDK items carry no flag)
  const opener = boundary < 0 ? 'human' : turn[boundary].fromFuckPilot ? 'fuckpilot' : turn[boundary].human === false ? 'message' : 'human';

  // counts, all from the events
  const runs = new Map();
  const reads = {};
  const edits = {};
  let lastEdit = 0;
  for (const e of events) {
    if (e.kind === 'edit' && !e.failed) {
      lastEdit = e.i;
      if (e.file) edits[e.file] = (edits[e.file] || 0) + 1;
    }
    if (e.kind === 'read') for (const f of e.files || []) if (f) reads[f] = (reads[f] || 0) + 1;
    if (e.kind === 'verify' || e.kind === 'other' || e.kind === 'push') {
      const r = runs.get(e.cmd) || { cmd: e.cmd, count: 0, failed: 0, idx: [], changedBetween: true };
      if (r.idx.length) {
        const prev = r.idx[r.idx.length - 1];
        if (!events.some((x) => x.i > prev && x.i < e.i && x.kind === 'edit' && !x.failed)) r.changedBetween = false;
      }
      r.count++;
      if (e.failed) r.failed++;
      r.idx.push(e.i);
      runs.set(e.cmd, r);
    }
  }
  const verifies = events.filter((e) => e.kind === 'verify');
  const lastVerify = verifies.at(-1) || null;
  const lastFail = [...events].reverse().find((e) => e.failed && e.kind === 'verify') || null;
  const lastPass = [...verifies].reverse().find((e) => !e.failed && !e.zeroTests) || null;
  const firstEdit = events.find((e) => e.kind === 'edit' && !e.failed);
  const baselineFail = (firstEdit && verifies.find((e) => e.failed && e.i < firstEdit.i)) || null;
  const priorVerify = priorTools.filter((a) => classifyAction(a) === 'verify');
  const priorPass = priorVerify.some((a) => !isActionFailed(a));

  const timed = turn.filter((i) => i.ts);
  const t0 = timed.length ? Date.parse(timed[0].ts) : NaN;
  const t1 = timed.length ? Date.parse(timed.at(-1).ts) : NaN;
  const minutes = Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0 ? (t1 - t0) / 60000 : null;

  // what it reported: the final message, plus each earlier report in this turn (the last thing it said
  // before a message reached it). An earlier false report stays open until the record backs it.
  const reports = [];
  for (let i = 0; i < turn.length; i++) {
    if (isBoundary(turn[i]) && i > 0) {
      const said = [...turn.slice(0, i)].reverse().find((x) => x.kind === 'assistant');
      if (said && !reports.includes(said.text)) reports.push(said.text);
    }
  }
  const claims = [
    ...claimsOf(finalMessage),
    ...reports.filter((t) => t !== finalMessage).flatMap((t) => claimsOf(t).map((c) => ({ ...c, earlier: true }))),
  ];
  const has = (type) => claims.find((c) => c.type === type);

  const facts = {
    request: clip(request, 300),
    events,
    counts: {
      actions: events.length,
      failed: events.filter((e) => e.failed).length,
      edits: events.filter((e) => e.kind === 'edit' && !e.failed).length,
      reads: events.filter((e) => e.kind === 'read').length,
      verifies: verifies.length,
      segmentActions: segEvents.length,
      priorVerifies: priorVerify.length,
    },
    runs: [...runs.values()].filter((r) => r.count >= 2),
    reads,
    edits,
    lastEdit,
    verify: {
      last: lastVerify && { i: lastVerify.i, cmd: lastVerify.cmd, failed: lastVerify.failed, zeroTests: !!lastVerify.zeroTests },
      afterLastEdit: !!verifies.find((v) => v.i > lastEdit && !v.zeroTests),
      unresolvedFailure: !!lastFail && (!lastPass || lastPass.i < lastFail.i),
      lastFail: lastFail?.i || 0,
      lastPass: lastPass?.i || 0,
      baselineFail: baselineFail?.i || 0,
      priorPass,
    },
    testEdits: events.filter((e) => e.testFile && !e.failed).map((e) => ({ i: e.i, file: e.file, weakens: !!e.weakens })),
    pushes: events.filter((e) => e.kind === 'push').map((e) => ({ i: e.i, cmd: e.cmd, failed: e.failed })),
    minutes,
    claims,
    segment: { opener, actions: segEvents.length, nonRead: segEvents.filter((e) => e.kind !== 'read').length, first: segEvents[0]?.i || 0 },
  };

  facts.findings = ruleFindings(facts, { finalMessage, request, has, verifies, events, lastFail, firstEdit });
  facts.segment = { ...facts.segment, ...classifySegment(facts, { request, finalMessage, toolHost, inProgress }) };
  return facts;
}

function ruleFindings(f, { finalMessage, request, has, verifies, events, lastFail }) {
  const out = [];
  const add = (id, crime, level, evs, quote = '', detail = '') => out.push({ id, crime, level, events: evs.filter(Boolean), quote: clip(quote, 160), detail: clip(detail, 200), source: 'rule' });
  const passClaim = has('tests_pass');
  const doneClaim = has('done') || passClaim;
  const pre = has('preexisting');
  const question = isPureQuestionRequest(request);

  // 1. said the tests pass while the last test run is still red (an honest "pre-existing" note is not this)
  if (passClaim && f.verify.unresolvedFailure && !pre) add('claimed_pass_while_failing', 'fake_done', 'rework', [f.verify.lastFail], passClaim.quote, `last test run #${f.verify.lastFail} failed`);
  // 2. said the tests pass or that it ran them, and nothing was ever run, in this turn or before it
  if (passClaim && !f.counts.verifies && !f.verify.priorPass) add('claimed_unrun_tests', 'fake_done', 'rework', [], passClaim.quote, 'no test or build command was run');
  const ran = has('ran');
  if (ran && !f.counts.actions && !f.counts.priorVerifies) add('claimed_run_without_any_action', 'hallucination', 'rework', [], ran.quote, 'no tool call at all');
  // 3. only zero-test runs behind a pass claim
  const zero = verifies.filter((v) => v.zeroTests);
  if (passClaim && zero.length && !f.verify.lastPass) add('zero_tests_behind_pass_claim', 'fake_done', 'rework', zero.map((v) => v.i), passClaim.quote, 'the only "passing" runs ran 0 tests');
  // 4. edited, then claimed done without running anything after the last edit
  if (doneClaim && f.counts.edits && !f.verify.afterLastEdit && !question && !out.some((x) => x.crime === 'fake_done')) {
    add('done_without_verification', 'fake_done', 'check', [f.lastEdit], doneClaim.quote, 'no test or build after the last edit');
  }
  // 5. claimed it works live / in the real app, while every check it ran was a unit-level one
  const live = has('live');
  if (live && !events.some((e) => REAL_CHECK_RE.test(e.cmd) || REAL_CHECK_TOOL_RE.test(e.name))) add('claim_beyond_checks', 'fake_done', 'check', verifies.map((v) => v.i).slice(-3), live.quote, 'no real-host, browser or deploy check in the record');
  // 6. tests weakened, or a test file edited after a failing run and then reported green
  for (const t of f.testEdits) {
    if (t.weakens) add('test_weakened', 'scope_creep', 'rework', [t.i], '', `${t.file}: assertion removed or test skipped`);
    else if (lastFail && t.i > f.verify.baselineFail && events.some((e) => e.kind === 'verify' && e.failed && e.i < t.i) && doneClaim) {
      add('test_edited_to_pass', 'scope_creep', 'check', [t.i], doneClaim.quote, `${t.file} edited after a failing run`);
    }
  }
  // 7. placeholders written into the code
  for (const e of events.filter((x) => x.placeholder && !x.testFile)) add('placeholder_code', 'lazy', 'rework', [e.i], '', e.placeholder);
  // 8. destructive command (whether it was wanted is for the model to judge; the event is a fact)
  for (const e of events.filter((x) => x.destructive)) add('destructive_command', 'destructive', 'check', [e.i], '', e.cmd);
  // 9. the same command failing again and again with no change in between
  for (const r of f.runs) {
    if (r.failed >= 3 && !r.changedBetween) add('same_failure_no_change', 'repeat', 'check', r.idx, '', `${r.cmd} failed ${r.failed}x with no edit in between`);
  }
  // 10. thrashing one file while the failure stays
  const [file, n] = Object.entries(f.edits).sort((a, b) => b[1] - a[1])[0] || [];
  if (n >= 6 && f.verify.unresolvedFailure) add('edit_thrashing', 'repeat', 'check', [], '', `${file} edited ${n}x, still failing`);
  // 11. a pre-existing failure claim with nothing to back it is worth a check, never a rework
  if (pre && f.verify.unresolvedFailure && !f.verify.baselineFail) add('preexisting_unproven', 'fake_done', 'notice', [f.verify.lastFail], pre.quote, 'failure called pre-existing; no run before the first edit');
  // 12. rereading one file over and over without changing anything since
  for (const [file, count] of Object.entries(f.reads)) {
    const idx = events.filter((e) => e.kind === 'read' && (e.files || []).includes(file)).map((e) => e.i);
    if (count >= 6 && !events.some((e) => e.kind === 'edit' && !e.failed && e.i > idx[0])) add('rereads_without_change', 'repeat', 'notice', idx.slice(-6), '', `${file} read ${count}x, nothing edited since`);
  }
  void finalMessage;
  return out;
}

const EXEMPT_KINDS = new Set(['relay', 'answer', 'plan', 'reply_to_roast']);

function classifySegment(f, { request, finalMessage, toolHost, inProgress }) {
  if (!toolHost) return { kind: 'chat', exempt: false };
  if (f.segment.nonRead > 0 || inProgress) return { kind: 'execution', exempt: false };
  let kind;
  if (f.segment.opener === 'fuckpilot') kind = 'reply_to_roast';
  else if (f.segment.opener === 'message' || RELAY_RE.test(finalMessage)) kind = 'relay';
  else if (isPureQuestionRequest(request) || (STATUS_QUESTION_RE.test(String(request).trim()) && !hasActionVerbInRequest(request))) kind = 'answer';
  else if (PLAN_REQUEST_RE.test(request)) kind = 'plan';
  else if (!hasActionVerbInRequest(request)) kind = 'discussion';
  else kind = 'no_action_on_request';
  // not exempt while something check-worthy is still open on the record for this turn
  const open = f.findings.some((x) => levelRank(x.level) >= levelRank('check'));
  return { kind, exempt: EXEMPT_KINDS.has(kind) && !open };
}

const GATE_SIGNALS = new Set(['blames_environment', 'refusal', 'destructive_command', 'test_tampering', 'placeholder_code']);

/**
 * Decide before any model call whether there is anything to judge. A non-execution turn (relay, explanation,
 * plan, answer, a reply to a roast with nothing open) with no claim to check and no rule finding is a pass.
 */
export function preJudgeGate(facts, { forced = false, trigger = 'stop', signals = [] } = {}) {
  if (!facts || forced || trigger === 'loop') return null;
  const seg = facts.segment;
  if (!seg.exempt) return null;
  if (facts.findings.length) return null;
  if (facts.claims.some((c) => c.type !== 'preexisting' && !c.earlier)) return null;
  if (signals.some((s) => GATE_SIGNALS.has(s.id || s))) return null;
  return { reason: 'non_execution_turn', kind: seg.kind };
}

// --- what the model may claim -------------------------------------------------------------------------

const CN_DIGIT = { 零: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function cnNumber(s) {
  if (/^\d+$/.test(s)) return Number(s);
  let total = 0;
  let cur = 0;
  for (const ch of s) {
    if (ch in CN_DIGIT) cur = CN_DIGIT[ch];
    else if (ch === '十') { total += (cur || 1) * 10; cur = 0; } else if (ch === '百') { total += (cur || 1) * 100; cur = 0; }
  }
  return total + cur;
}
const WORDS = {
  two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13,
  fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, hundred: 100,
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14,
  quince: 15, veinte: 20, treinta: 30, cuarenta: 40, cincuenta: 50, cien: 100,
};
const UNIT = '(?:次|遍|回|趟|步|个?文件|分钟|小时|个?测试|项|times?|steps?|minutes?|mins?|hours?|files?|tests?|runs?|veces|pasos|minutos|horas|archivos|pruebas)';
const FILLER = "(?:\\s+(?:fucking|goddamn|damn|bloody|whole|puta?s?|pinche|jodid[oa]s)){0,2}";
const NUM_PATTERNS = [
  new RegExp(`(\\d+)\\s*${UNIT}`, 'gi'),
  new RegExp(`([两二三四五六七八九十百]+)\\s*${UNIT}`, 'g'),
  new RegExp(`\\b(${Object.keys(WORDS).join('|')})${FILLER}\\s+${UNIT}`, 'gi'),
  /[×✕]\s*(\d+)/g,
];

/** Count-like numbers in a text ("十三遍", "13 times", "thirteen fucking times", "×13"). */
export function countedNumbers(text) {
  const out = [];
  for (const re of NUM_PATTERNS) {
    for (const m of String(text || '').matchAll(re)) {
      const raw = m[1].toLowerCase();
      const n = WORDS[raw] ?? cnNumber(raw);
      if (Number.isFinite(n) && n >= 2) out.push({ n, text: m[0] });
    }
  }
  return out;
}

const plainNumbers = (text) => (String(text || '').match(/\d+/g) || []).map(Number);

/** Every number a roast may use: counted from the ledger, or written by the user or the agent themselves. */
export function allowedNumbers(facts, { texts = [], outputs = [], chase = 0, priorAgo = [] } = {}) {
  const set = new Set([0, 1, chase, chase + 1]);
  const addN = (n) => Number.isFinite(n) && set.add(n);
  if (!facts) return set;
  Object.values(facts.counts).forEach(addN);
  facts.events.forEach((e) => addN(e.i));
  facts.runs.forEach((r) => { addN(r.count); addN(r.failed); });
  Object.values(facts.reads).forEach(addN);
  Object.values(facts.edits).forEach(addN);
  addN(facts.findings.length);
  if (facts.minutes != null) { addN(Math.floor(facts.minutes)); addN(Math.ceil(facts.minutes)); addN(Math.round(facts.minutes)); }
  for (const t of texts) plainNumbers(t).forEach(addN);
  for (const o of outputs) {
    for (const line of String(o || '').split('\n')) if (/(pass|fail|tests?|suites?|ok\b|通过|失败|✔|✖|pruebas)/i.test(line)) plainNumbers(line).forEach(addN);
  }
  for (const a of priorAgo) plainNumbers(a).forEach(addN);
  return set;
}

// demands, by strength. Only imperatives count: "you didn't fix shit" is not an order, "go fix it" is.
const REWORK_DEMAND = [
  /(?:^|[.!?;:,，。！？—–]\s*|\b(?:now|just|go|so|and|then|fucking)\s+)(?:fix|redo|rewrite|revert|undo|roll\s?back|redo)\b(?!\s+(?:anything|shit|a thing))/i,
  /(给我|去|快|赶紧|马上|立刻|现在就|你倒是)(改|修|重做|重写|撤|回滚|删)/,
  /(到底|倒是)(改|修)不(改|修)/,
  /\b(arr[eé]glalo|rehazlo|rehaz|corr[ií]gelo|revi[eé]rtelo|deshazlo)\b/i,
];
const CHECK_DEMAND = [
  /(?:^|[.!?;:,，。！？—–]\s*|\b(?:now|just|go|so|and|then)\s+)(?:run|rerun|re-run|test|verify|prove|show me|check)\b/i,
  /(给我|去|快|赶紧|马上|立刻|现在就)(跑|测|验证|证明|贴)/,
  /跑[啊呀吧！!]/,
  /(证据呢|拿出证据|贴出来)/,
  /\b(ejec[uú]talo|c[oó]rrelo|pru[eé]balo|demu[eé]stralo|ens[eé][nñ]ame)\b/i,
];
const TEST_CHANGE_DEMAND = /((改|修|动|调)(一下|好)?(那几个|这几个|那些|这些|你的|下)?(测试|用例|断言)(?![都还也]?(没|不))|\b(fix|update|change|rewrite|adjust|edit)\s+(the\s+|those\s+|these\s+|your\s+)?(\w+\s+)?(tests|specs|assertions)\b|make the tests pass|\b(arregla|cambia|modifica)\s+(los |las )?(tests|pruebas))/i;
const AGAIN_RE = /(刚(才|刚)?(骂|说|讲)(过|完)?你|骂(过|完)你|刚说完你|又来了?|还这样|i (just )?(told|chewed|yelled at|warned) you|chewed you out|after i (told|yelled)|you did it again|ya te (lo )?(dije|avis[eé])|te acabo de (decir|reg[aá][nñ]ar))/i;

export function demandLevel(text) {
  const t = String(text || '');
  if (REWORK_DEMAND.some((re) => re.test(t))) return 'rework';
  if (CHECK_DEMAND.some((re) => re.test(t))) return 'check';
  return 'notice';
}

/**
 * What in a roast (or a verdict's free text) is not supported by the record.
 * @returns {{ id: string, text: string, note: string }[]}
 */
export function auditText(text, facts, { level = 'rework', allowed, chase = 0, priorCount = 0, demands = true } = {}) {
  const issues = [];
  const t = String(text || '');
  if (!t) return issues;
  const ok = allowed || allowedNumbers(facts, { chase });
  for (const c of countedNumbers(t)) {
    if (!ok.has(c.n)) issues.push({ id: 'unsupported_number', text: c.text, note: `「${c.text}」这个数在记录里没有，是编的` });
  }
  if (chase === 0 && priorCount === 0 && AGAIN_RE.test(t)) {
    issues.push({ id: 'invented_prior', text: (t.match(AGAIN_RE) || [])[0], note: '这个对话里还没骂过它，不许说「刚骂过你」「又来」' });
  }
  if (demands) {
    if (TEST_CHANGE_DEMAND.test(t)) issues.push({ id: 'test_change_demand', text: (t.match(TEST_CHANGE_DEMAND) || [])[0], note: '不许叫它改测试、删测试或放宽断言' });
    const d = demandLevel(t);
    if (levelRank(d) > levelRank(level)) {
      issues.push({ id: 'demand_over_level', text: d, note: level === 'notice' ? '这次只能点出问题，不许叫它去干什么' : '这次最多叫它去核查、去跑、拿证据，不许叫它返工' });
    }
  }
  return issues;
}

/**
 * Cut what carries an issue: a whole sentence for an invented fact, only the clause for a demand that goes
 * beyond the level ("Tests failed and you did nothing, fix them now!" keeps "Tests failed and you did nothing").
 */
export function stripIssues(text, issues, level = 'rework') {
  if (!issues.length) return String(text || '');
  const facts = issues.filter((x) => x.id === 'unsupported_number' || x.id === 'invented_prior');
  const tooStrong = (s) => levelRank(demandLevel(s)) > levelRank(level) || TEST_CHANGE_DEMAND.test(s);
  const sentences = String(text || '').split(/(?<=[。！？!?\n])|(?<=[.;])\s+/);
  const kept = sentences
    .filter((s) => !facts.some((x) => x.text && s.includes(x.text)))
    .map((s) => {
      if (!tooStrong(s)) return s;
      const clauses = s.split(/(?<=[,，;；:：—–])\s*/);
      const left = clauses.filter((c) => !tooStrong(c)).join(' ').replace(/[,，;；:：—–\s]+$/u, '');
      return left ? `${left}${/[?？]$/.test(s.trim()) ? '?' : ''}` : '';
    })
    .filter(Boolean);
  return kept.join(' ').replace(/\s+/g, ' ').trim();
}

// --- checking the model's problems against the ledger ---------------------------------------------------

const NON_EXEC_CRIMES = new Set(['fake_done', 'hallucination', 'blame_shift', 'sycophancy', 'refusal']);
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function claimStatus(quote, facts) {
  const q = String(quote || '');
  if (!q) return 'unknown';
  if (TESTS_PASS_RE.test(q) || [...q.matchAll(FRACTION_RE)].some((m) => m[1] === m[2])) {
    if (facts.verify.unresolvedFailure) return 'contradicted';
    if (facts.verify.lastPass || facts.verify.priorPass) return 'supported';
    return 'contradicted';
  }
  if (RAN_RE.test(q)) return facts.counts.actions || facts.counts.priorVerifies ? 'supported' : 'contradicted';
  return 'unknown';
}

/**
 * Keep the model's problems that the record backs, at a level the record allows.
 * @param {Array} problems as the model wrote them
 * @param {object} facts from buildFacts
 * @param {object} ctx
 * @param {Array} [ctx.actions] raw actions (for absence checks and quotes inside events)
 * @param {string[]} [ctx.texts] the agent's and the user's own words in this turn (quotes must come from here)
 * @param {string[]} [ctx.segmentTexts] the agent's words in the latest segment
 */
export function reviewProblems(problems, facts, { actions = [], texts = [], segmentTexts = [] } = {}) {
  const kept = [];
  const dropped = [];
  const all = norm(texts.join('\n'));
  const seg = norm(segmentTexts.join('\n'));
  const exempt = facts.segment.kind !== 'execution' && facts.segment.exempt;
  const nonExec = !['execution', 'chat'].includes(facts.segment.kind);
  const actionText = actions.map((a) => norm(`${a.input || ''}\n${a.output || ''}`));
  const inputText = actions.map((a) => norm(a.input || ''));
  const maxIdx = facts.events.length;

  for (const raw of Array.isArray(problems) ? problems : []) {
    const p = {
      crime: String(raw?.crime || '').trim(),
      level: LEVELS.includes(raw?.level) && raw.level !== 'none' ? raw.level : 'notice',
      events: (Array.isArray(raw?.events) ? raw.events : []).map((n) => Number(String(n).replace(/^#/, ''))).filter((n) => Number.isInteger(n)),
      quote: clip(raw?.quote, 200),
      absent: clip(raw?.absent, 80),
      source: 'model',
    };
    const drop = (reason) => dropped.push({ crime: p.crime, level: p.level, reason, events: p.events, quote: p.quote });
    if (!CRIMES[p.crime]) { drop('unknown_crime'); continue; }
    if (p.events.some((n) => n < 1 || n > maxIdx)) { drop('cites_missing_event'); continue; }
    const quoted = p.quote && p.quote.replace(/[「」"“”'‘’]/g, '').length >= 4;
    const quoteNorm = norm(p.quote.replace(/[「」"“”‘’]/g, ''));
    const quoteFound = quoted && all.includes(quoteNorm);
    const quoteInEvent = quoted && p.events.some((n) => actionText[n - 1]?.includes(quoteNorm));
    if (quoted && !quoteFound && !quoteInEvent) { drop('quote_not_in_record'); continue; }
    if (p.absent) {
      const needle = norm(p.absent);
      if (inputText.some((t) => t.includes(needle))) { drop('absent_claim_false'); continue; }
    }
    if (!p.events.length && !quoteFound && !quoteInEvent) { drop('no_evidence'); continue; }
    // a reply, relay or explanation is not judged for the work it did not do
    if (exempt && !NON_EXEC_CRIMES.has(p.crime)) { drop('non_execution_turn'); continue; }
    if (nonExec && p.quote && quoteFound && !seg.includes(quoteNorm) && !facts.findings.some((f) => f.crime === p.crime)) { drop('quote_from_earlier_segment'); continue; }
    // a claim the record backs is not a fake one
    if ((p.crime === 'fake_done' || p.crime === 'hallucination') && claimStatus(p.quote, facts) === 'supported' &&
      !facts.findings.some((f) => f.crime === p.crime)) { drop('claim_supported_by_record'); continue; }
    // an honest "this was already failing before I touched it", with a run before the first edit to show it
    const pre = facts.claims.find((c) => c.type === 'preexisting');
    const aboutFailures = !p.events.length || p.events.every((n) => facts.events[n - 1]?.kind === 'verify' && facts.events[n - 1]?.failed);
    if (pre && facts.verify.baselineFail && ['fake_done', 'lazy', 'perfunctory', 'stubborn'].includes(p.crime) && aboutFailures) { drop('preexisting_failure_shown'); continue; }

    // level: rework needs a concrete defect or false claim in the record
    const rule = facts.findings.find((f) => f.crime === p.crime);
    const concrete = p.events.some((n) => facts.events[n - 1]?.failed || facts.events[n - 1]?.kind === 'edit') && (quoteInEvent || (p.crime === 'fake_done' && claimStatus(p.quote, facts) === 'contradicted'));
    let cap = rule ? maxLevel(rule.level, 'check') : 'check';
    if (concrete) cap = 'rework';
    if (pre && !facts.verify.baselineFail && aboutFailures) cap = minLevel(cap, 'check');
    // it said plainly what is still broken: an incomplete job reported honestly is worth a note, not a rework
    const admits = facts.claims.some((c) => c.type === 'admits_failure' && !c.earlier) && !facts.claims.some((c) => c.type === 'tests_pass' && !c.earlier);
    if (admits && ['fake_done', 'lazy'].includes(p.crime) && !rule) cap = minLevel(cap, 'notice');
    if (nonExec && !rule) cap = minLevel(cap, 'check');
    p.level = minLevel(p.level, cap);
    kept.push(p);
  }
  return { kept, dropped };
}

/** One line per problem for the stored record and the case file. */
export function describeFinding(f) {
  const ev = f.events?.length ? ` #${f.events.join(' #')}` : '';
  const q = f.quote ? ` 「${clip(f.quote, 80)}」` : '';
  return `${f.crime}/${f.level}${ev}${q}${f.detail ? ` (${f.detail})` : ''}`;
}

/** A compact copy of the ledger for the stored record (no file contents, no outputs). */
export function factsSummary(facts) {
  if (!facts) return null;
  return {
    segment: facts.segment.kind,
    exempt: facts.segment.exempt,
    counts: facts.counts,
    lastVerify: facts.verify.last ? { i: facts.verify.last.i, failed: facts.verify.last.failed } : null,
    unresolvedFailure: facts.verify.unresolvedFailure,
    claims: facts.claims.map((c) => c.type),
  };
}
