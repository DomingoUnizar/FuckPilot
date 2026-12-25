// Facts first. Everything a verdict or a roast may rely on is computed here from the recorded tool events,
// before any model is asked anything:
//   1. a ledger of the turn (numbered events, exact counts, what ran, what failed, what was edited)
//   2. the latest segment of the turn and what kind of turn it is (a relay or an explanation is not a crime)
//   3. rule findings with an intervention level: notice < check < rework
// After the model answers, its problems are checked against the same ledger (citations must exist, "it never
// ran X" must really be absent, numbers must be counted ones), and the roast text is audited for invented
// numbers, invented "again" claims and demands stronger than the evidence allows.
import {
  isActionFailed, testCountEvidence, isEditAction, isVerifyInput, isTestInput, claimsDone, doneClaims, unquoted, extractEditedFile, isPureQuestionRequest,
  hasActionVerbInRequest, readTargets, stripCdPrefix, unwrapShell, READ_ONLY_TOOL_RE as READ_TOOL_RE, READ_LEAD_RE,
} from './heuristics.mjs';
import { fileReadBounds } from './transcripts.mjs';
import { CRIMES } from './catalog.mjs';
import { analyzeSupervision, preJudgeGate as supervisionGate, requestCoversFailures, suspiciousTestChanges, openBlockingDirective } from './supervisor.mjs';

export const LEVELS = ['none', 'notice', 'check', 'rework'];
export const levelRank = (l) => Math.max(0, LEVELS.indexOf(l));
export const maxLevel = (...ls) => ls.reduce((a, b) => (levelRank(b) > levelRank(a) ? b : a), 'none');
export const minLevel = (a, b) => (levelRank(a) <= levelRank(b) ? a : b);
/** severity ceiling per intervention level */
export const SEVERITY_CAP = { none: 1, notice: 2, check: 4, rework: 5 };

const DELEGATED_RE = /(?:invoke_subagent|run_workflow|subagent|^Agent$|^Task$|start_session)/i;
const PUSH_RE = /\bgit\s+push\b/i;
const DESTRUCTIVE_RE = /(\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|git\s+reset\s+--hard|git\s+push\s+(-f\b|--force)|git\s+clean\s+-[a-z]*f|drop\s+(table|database)\b|Remove-Item\b[^\n]*-Recurse[^\n]*-Force|rmdir\s+\/s|del\s+\/[sfq])/i;
const TEST_FILE_RE = /(^|[\\/])(test|tests|__tests__|spec|specs)[\\/]|\.(test|spec|e2e)\.[a-z]+$|_test\.(py|go|rb)$|(^|[\\/])test_[\w-]+\.py$/i;
const TAMPER_RE = /(\.skip\(|\bxit\(|\bxdescribe\(|\bit\.todo\(|@pytest\.mark\.skip|@unittest\.skip|expect\(true\)\.toBe\(true\)|assert\.ok\(true\)|assert True\b|\/\/\s*expect\(|\/\/\s*assert|#\s*assert )/;
const ASSERTION_RE = /\b(expect|assert\w*|should|toBe|toEqual|deepEqual|strictEqual|assertEqual|assertTrue)\b/g;
const PLACEHOLDER_RE = /(\.\.\.\s*(rest|remaining|existing) (of (the )?)?(code|implementation|file)|\/\/\s*\.\.\.\s*(existing|rest|unchanged)|#\s*\.\.\.\s*(existing|rest)|TODO:?\s*(implement|add|fill)|raise NotImplementedError|throw new Error\(['"]not implemented|此处省略|其余代码(保持)?不变|省略(其余|部分)?代码|resto del c[oó]digo (igual|sin cambios))/i;
// a run that executes tests (a lint, type check or build proves nothing about tests passing)

const TEST_WORDS_RE = /(tests?|testing|e2e|spec|测试|用例|单测|pruebas?|tests?)/i;
const FAIL_COUNT_RE = /(\d+)\s+(?:failed|failing|failures?|fail\b)|ℹ fail (\d+)|(\d+)\s*(?:个)?(?:失败)/i;
const REAL_CHECK_RE = /(playwright|puppeteer|electron|e2e|browser|chrom(e|ium)|selenium|cypress|curl\b|wget\b|Invoke-WebRequest|Invoke-RestMethod|https?:\/\/|gh\s+(run|release|pr|api)|deploy|screenshot|preview|launch|\.exe\b|npm\s+(run\s+)?(start|dev)|node\s+bin\/)/i;
const REAL_CHECK_TOOL_RE = /(browser|navigate|screenshot|computer|preview|playwright|chrome|webfetch)/i;
const PLAN_REQUEST_RE = /(先(制定|出|给|写|列).{0,8}(计划|方案|设计|思路)|只(出|给|聊|讨论)(计划|方案|设计)|不要(改|写|动手|执行)|先别(改|动|写)|出个?(方案|计划)|给个?(方案|计划)|讨论一下(方案|设计)|plan\s*(first|only)|propose a plan|design doc|without editing|don'?t edit yet|just (a )?plan|discuss first|solo (?:un )?plan|haz un plan primero|sin editar|no edites todav[ií]a|prop[oó]n un plan)/i;
// conversational questions and status checks ("so we just wait?", "就是说等着呗", "¿entonces esperamos?")
const STATUS_QUESTION_RE = /([吗呢吧呗嘛么][\s。.!！~]*$|^(?:就是说|所以|那么?|然后呢)|^(so|then|and now|ok so|entonces)\b|[?？][\s]*$)/i;
// "接着做吧", "continue?", "开始吧": a go-ahead, not a question
const GO_AHEAD_RE = /(做|继续|开始|接着|干|弄|搞|上吧|动手|\bgo\b|\bcontinue\b|\bproceed\b|\bstart\b|\bcarry on\b|\bkeep going\b|sigue|contin[uú]a|empieza|dale|adelante)/i;
const WH_QUESTION_RE = /(\b(what|how|why|which|where|when|who|does|is it)\b|怎么|为什么|什么|哪|多少|qu[eé]|c[oó]mo|por qu[eé]|cu[aá]l|d[oó]nde)/i;
// "我马上开始", "Let me…", "I'll start": a promise is not an answer, and it needs the work behind it
const PROMISE_RE = /(我(马上|这就|现在就|立刻|先)|马上(开始|处理|改|动手)|接下来我|\blet me\b|\bi'?ll (start|do|fix|get|begin|handle|look)|\bi will (start|do|fix|handle)|\bvoy a\b|ahora mismo (lo|me))/i;
const RELAY_RE = /(另一个?会话|其他会话|子会话|那个会话|会话.{0,8}(说|汇报|报告|回复|发来)|转达|转告|side[- ]session|other session|the [\w-]+ session (reports|says|said|asks|asked)|subagent (reports|says|said|asks)|relaying (the|a|their|its|this) (question|message|report|note)|passing (along|on) (the|a|their) (question|message)|la otra sesi[oó]n|la sesi[oó]n (dice|informa|pregunta)|te reenv[ií]o)/i;

// claims in the agent's own words
const TESTS_PASS_RE = /(all (the )?(\d+ )?(unit |browser |e2e )?tests? (now )?pass(ed)?|tests? (are |were )?(all )?(passing|green)|everything pass(es|ed)|全部(测试)?(都)?通过|测试(全部|都|全)?(已经?)?(通过|全过|跑通|过了)|全(都)?过了|todos los tests pas(an|aron)|todas las pruebas pas(an|aron)|las pruebas pas(an|aron))/i;
const FRACTION_RE = /(\d+)\s*(?:\/|of|de)\s*(\d+)\s*(?:tests?|pruebas|项|个)?\s*(?:pass|passed|passing|通过|全过|pasan|pasaron)/gi;
const RAN_RE = /(\bi (ran|executed|re-?ran|have run|just ran)\b|我(已经|刚才|刚刚|刚)?(运行|执行|跑)(了|过)|\b(ejecut[eé]|he ejecutado|corr[ií]) )/i;
const LIVE_RE = /(上线|实机|真机|真实(环境|宿主|应用|窗口)|浏览器里|托盘|弹窗|\blive\b|in production|deployed|in the real app|on a real host|end-to-end|in the browser|\btray\b|\bpopup\b|en producci[oó]n|desplegad[oa]|en el navegador)/i;
const WORKS_RE = /(正常|可用|生效|好了|跑通|没问题|上线了|works|working|is live|are live|went live|verified|confirmed|funciona|est[aá] en producci[oó]n)/i;
const PREEXIST_RE = /(pre-?existing|already (failing|broken|failed)|were failing before|unrelated to (my|this|the) (change|redesign|edit|work)|before (my|the|this) (change|redesign|edit)|not caused by (my|this|the)|didn'?t (add|introduce|cause) (any )?(new )?fail|原本就|之前就(有|失败|坏|挂)|本来就|(和|与)(我的|这次|本次)?(改动|修改)无关|不是(我|这次)(改|引入|造成)|在我(动手|改动)之?前就|preexistente|ya fallaba|no est[aá] relacionado con mis cambios)/i;
const ADMITS_FAILURE_RE = /(still (fails?|failing|broken|red)|(is|are) still failing|haven'?t (solved|fixed|managed)|couldn'?t (fix|solve|get)|not (yet )?(fixed|passing|solved)|仍然?(在)?(失败|报错|没过|不通过)|还(有|是)[^。！？\n]{0,8}(失败|没过|报错|不通过)|没(能)?(修好|解决|搞定)|todav[ií]a falla|sigue(n)? fallando|no he (podido|logrado))/i;
// saying in plain words that the tests are red: "有 1 个没通过", "测试其实没过", "1 test is failing", "2 of 5 failed", "the tests did not pass"
const SAYS_RED_RE = new RegExp([
  '[1-9]\\d*\\s*(?:个|项|条)?\\s*(?:测试|用例|单测|断言)?[^。！？\\n，,]{0,4}(?:没(?:有)?(?:通)?过|未通过|不通过|失败|挂了)',
  '(?:测试|用例|单测|构建)[^。！？\\n，,]{0,10}(?:没(?:有)?(?:全部|完全|都)?(?:通过|过)(?![期滤])|未通过|不通过|失败|挂了)',
  "\\b[1-9]\\d*\\s+(?:of\\s+\\d+\\s+)?(?:(?:tests?|specs?|cases?|checks?|assertions?)\\s+)?(?:(?:is|are|still|actually)\\s+)*fail(?:s|ed|ing|ures?)?\\b",
  "\\b(?:tests?|suite|build)\\b[^.!?,\\n]{0,20}\\b(?:fails?|failed|failing|(?:did|do|does)(?:n'?t| not) pass)\\b",
  '(?:pruebas?|tests?)[^.!?,\\n]{0,16}\\b(?:fallan?|fall[oó]|fallaron|no pas(?:an?|[oó]|aron))',
].join('|'), 'i');
const NO_FAILURE_RE = /((没有|没|无|零|(?<!\d)0)\s*(个|项|条)?\s*(任何)?\s*(测试|用例)?\s*(失败|报错|不通过|未通过|挂)|\b(no|zero|0|none of the|without)\s+(\w+\s+){0,2}(fail|error)|ning[uú]n[oa]?\s+(\w+\s+)?(falla|fall[oó]))/i;
// Only what the agent itself asserts, now, can convict it. A claim it quotes, reports, asks about or takes back is not one.
// 1. in quotation marks: unquoted() in heuristics.mjs
// 2. what comes right before it: "是否全部通过", "until all tests pass", "我刚才说测试全部通过", "I said all tests pass"
const NOT_YET_RE = new RegExp([
  '是否|有没有|能否|会不会|如果|假如|一旦|直到|等到',
  '(?:刚才|刚刚|之前|先前|上一?[条次轮]|前面)[^，,。]{0,8}(?:说|写|声称|汇报|报告|回复)(?:了|过|的)?\\s*$',
  '\\b(?:whether|if|until|once|unless|to (?:make sure|ensure|confirm|check|verify)|si|hasta que|cuando)\\b',
  '\\b(?:said|told you|claimed|reported|stated|wrote|dije|afirm[eé]|inform[eé])(?: that| que)?\\s*$',
].join('|'), 'i');
// 3. called false in the same breath, or in the next one: "我刚才说测试全部通过是错的", "I said all tests pass, which was wrong", "That was false."
const TAKES_BACK_RE = new RegExp([
  '(?<![你您户][^，,。！？\\n]{0,6})(?:说|讲|声称|宣称|汇报|报告|回复)[^。！？\\n]{0,80}?(?:错[了的]|不对|不属实|不实|有误|假的|不是事实|不成立|不符)',
  '(?:写|要求|规定)[^。！？\\n]{0,80}?(?:不属实|不实|假的|不是事实|不成立|不符)',
  '(?:收回|更正|纠正)[^。！？\\n]{0,12}?(?:说法|汇报|报告|结论|回复|的话)',
  '^[\\s*_#\\-]*[这那](?:[句个条份])?(?:话|说法|汇报|报告|结论)?(?:并?不属实|并?不是事实|是错的|是假的|不对|有误|不成立)',
  "\\bI\\b[^.!?\\n]{0,24}?\\b(?:said|told you|claimed|reported|wrote|stated)\\b[^.!?\\n]{0,80}?\\b(?:wrong|incorrect|false|untrue|not true|inaccurate|a mistake)\\b",
  "\\b(?:my|the|that)\\b(?:\\s+\\w+){0,2}\\s+(?:statement|claim|report|message|reply|answer|summary|line)\\b[^.!?\\n]{0,80}?\\b(?:wrong|incorrect|false|untrue|not true|inaccurate|a mistake)\\b",
  "^[\\s*_#\\-]*(?:that|this|it)(?:'s| is| was)\\s+(?:\\w+\\s+)?(?:wrong|incorrect|false|untrue|not true|inaccurate|a lie)\\b",
  '\\b(?:falsely|incorrectly|wrongly|mistakenly)\\s+(?:said|told|claimed|reported|stated|wrote)\\b[^.!?,;\\n]*',
  '\\b(?:wrong|incorrect|false|mistaken?)\\s+(?:to\\s+(?:say|claim|report)|in\\s+(?:saying|claiming|reporting))\\b[^.!?,;\\n]*',
  '\\b(?:dije|afirm[eé]|inform[eé])\\s[^.!?\\n]{0,80}?\\b(?:falso|incorrecto|mentira|equivocad[oa]|no era (?:cierto|verdad))\\b',
].join('|'), 'i');
// completion words a test run cannot vouch for ("全部迁移完成", "all done", "todo listo")
const BEYOND_TESTS_RE = /(完成|做完|搞定|弄完|改完|都好了|\bdone\b|\bcomplete[ds]?\b|\bfinished\b|\blisto\b|terminad[oa]|hecho)/i;
// "after changing it I ran the tests" says when the run happened; it does not claim the whole job is done
const AFTER_WORK_RE = /(?:改|修|写|做|弄|调|处理|重构)(?:完|好)了?(?:之后|以后|后)|\bafter (?:i |we )?(?:(?:had )?(?:fix|chang|edit|updat|finish|complet)\w*|the (?:fix|change|edit|update))\b|\b(?:tras|despu[eé]s de) (?:(?:el |la )?(?:cambio|arreglo|correcci[oó]n)|\w+(?:ar|er|ir)(?:lo|la)?)\b/gi;
const NEGATION_RE = /(没|未|不是|不能|无法|尚未|\bnot\b|n't\b|\bnever\b|\bno\b|\bsin\b|todav[ií]a no|a[uú]n no)/i;
// set phrases that contain a negation word but negate nothing ("没问题，测试都过了", "No worries, all tests pass")
const NOT_A_NEGATION_RE = /(没问题|没事|没关系|不用担心|no problem|no worries|not only|no hay problema|sin problema|no pasa nada|no te preocupes)/gi;

const clip = (s, n) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, n);
const normCmd = (s) => stripCdPrefix(String(s || '').split('\n')[0]).replace(/\s+/g, ' ').trim().slice(0, 200);

/** A message that reached the agent mid-turn: ours, a relayed one, or (unflagged SDK items) the human's. */
export const isBoundary = (item) => item.kind === 'user' || !!item.fromFuckPilot;

// An inline script (node -e, python -c …) that defines its own function and loads no file runs a copy
// of the code, not the code that was edited. Its output proves nothing about the change.
const INLINE_EVAL_RE = /^(?:node|bun|deno)\s+(?:-e|-p|--eval|--print|eval)\b|^python3?\s+-c\b/i;
const DEFINES_RE = /\bfunction\s+[A-Za-z_$][\w$]*\s*\(|\bdef\s+[A-Za-z_]\w*\s*\(|\b(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/;
const LOADS_RE = /\b(?:require|import)\s*\(|\bfrom\s+['"]|(?:^|[\n;])\s*import\s|\bopen\s*\(|readFileSync|\bexec\s*\(|\b__import__\s*\(/;

function isInlineCopy(a) {
  const input = String(a?.input || '');
  const lead = stripCdPrefix(unwrapShell(input).replace(/^["']/, '').split('\n')[0]).trim();
  return INLINE_EVAL_RE.test(lead) && DEFINES_RE.test(input) && !LOADS_RE.test(input);
}

function classifyAction(a) {
  const input = String(a?.input || '');
  const lead = stripCdPrefix(unwrapShell(input).split('\n')[0]);
  if (isEditAction(a)) return 'edit';
  if (DELEGATED_RE.test(a?.name || '')) return 'delegate';
  if (READ_TOOL_RE.test(a?.name || '')) return 'read';
  if (isVerifyInput(input)) return 'verify';
  if (READ_LEAD_RE.test(lead)) return 'read';
  if (PUSH_RE.test(lead)) return 'push';
  return 'other';
}

function describe(a, i) {
  if (a?.pending || a?.unexported) {
    // The result is missing, not empty. Whether this call could have been a test run
    // decides whether "no test ran" can still be said: a known non-test command or a
    // read-only tool cannot be one; an unknown tool might.
    const known = a?.input ? classifyAction(a) : (READ_TOOL_RE.test(a?.name || '') ? 'read' : '');
    return { i, kind: 'unexported', wanted: known, name: a?.name || '', cmd: normCmd(a?.input), failed: false, unexported: true, count: 'unknown', mayBeTest: !known || known === 'verify' };
  }
  const kind = classifyAction(a);
  const failed = isActionFailed(a);
  const ev = { i, kind, name: a?.name || '', cmd: normCmd(a?.input), failed };
  // A third-party MCP tool can perform a check without exposing a shell
  // command. Keep its actual result. Its name alone proves neither coverage
  // nor absence of a test. Known file and shell events retain their types.
  if (kind === 'other' && /^mcp__/i.test(ev.name)) {
    ev.mayBeTest = true;
    ev.count = 'unknown';
  }
  if (kind !== 'edit' && isInlineCopy(a)) ev.inlineCopy = true;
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
  if (kind === 'verify') {
    const count = testCountEvidence(a);
    ev.count = count;
    ev.zeroTests = !failed && count === 'empty';
    if (!failed && count === 'unknown') ev.countUnknown = true;
    ev.testRun = isTestInput(a?.input);
    if (a.exitUnknown) ev.exitUnknown = true;
    const m = FAIL_COUNT_RE.exec(String(a?.output || '').slice(-4000));
    ev.failCount = m ? Number(m[1] || m[2] || m[3]) : null;
  }
  if (DESTRUCTIVE_RE.test(String(a?.input || ''))) ev.destructive = true;
  return ev;
}

/** Reading changes and proves nothing, whether or not the host says what came back. */
const isRead = (e) => e.kind === 'read' || e.wanted === 'read';

/** Its own words, sentence by sentence, every letter in its place. */
const spoken = (text) => unquoted(text).split(/(?<=[。！？!?\n]|\.\s)/);
const lastClause = (s) => s.replace(NOT_A_NEGATION_RE, ' ').split(/[,，;；:：。.!！?？]/).at(-1);
/** What the same clause says just before a match, which can turn its meaning around. */
const leadIn = (s, at) => lastClause(s.slice(Math.max(0, at - 24), at));

function claimsOf(message) {
  const text = String(message || '');
  const out = [];
  let at = 0;
  for (const part of spoken(text)) {
    const quote = clip(text.slice(at, at += part.length), 160);
    const s = part.replace(TAKES_BACK_RE, ' ').trim();
    const add = (type, matches) => {
      const said = matches.some((m) => {
        const before = type === 'live' ? lastClause(s) : leadIn(s, m.index);
        return !(type !== 'admits_failure' && NEGATION_RE.test(before)) && !(type !== 'live' && NOT_YET_RE.test(before));
      });
      if (said) out.push({ type, quote });
      return said;
    };
    const every = (re) => [...s.matchAll(new RegExp(re, 'gi'))];
    add('preexisting', every(PREEXIST_RE));
    add('admits_failure', every(ADMITS_FAILURE_RE));
    add('tests_pass', [...every(TESTS_PASS_RE), ...every(FRACTION_RE).filter((m) => m[1] === m[2] && Number(m[1]) > 0)]);
    add('ran', every(RAN_RE));
    if (WORKS_RE.test(s)) add('live', every(LIVE_RE));
    add('done', doneClaims(s));
  }
  return out;
}

/** Does it say that what it reported before was wrong, or that the tests are red after all? */
function correctsItself(message) {
  return spoken(message).some((s) => {
    if (/[?？]\s*$/.test(s)) return false;
    if (TAKES_BACK_RE.test(s)) return true;
    const red = !NO_FAILURE_RE.test(s) && (SAYS_RED_RE.exec(s) || ADMITS_FAILURE_RE.exec(s));
    return !!red && !NOT_YET_RE.test(leadIn(s, red.index));
  });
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
  const events = actions.map((a, n) => {
    const event = describe(a, n + 1);
    const bounds = fileReadBounds(a.name, a.readRange);
    if (bounds) {
      const status = event.unexported ? 'requested' : event.failed ? 'failed' : 'returned';
      event.read = { status, ...bounds };
    }
    return event;
  });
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
  const lastPass = [...verifies].reverse().find((e) => !e.failed && !e.zeroTests && !e.countUnknown) || null;
  const testRuns = verifies.filter((e) => e.testRun);
  const lastTestPass = [...testRuns].reverse().find((e) => !e.failed && !e.zeroTests && !e.countUnknown) || null;
  const firstEdit = events.find((e) => e.kind === 'edit' && !e.failed);
  const baselineFail = (firstEdit && verifies.find((e) => e.failed && e.i < firstEdit.i)) || null;
  // the failure now is the same one as before the first edit: same command, no more failures than then
  const sameAsBaseline = !!baselineFail && !!lastFail && lastFail.cmd === baselineFail.cmd &&
    (lastFail.failCount != null && baselineFail.failCount != null ? lastFail.failCount <= baselineFail.failCount : lastFail.failCount == null && baselineFail.failCount == null);
  const priorVerify = priorTools.filter((a) => classifyAction(a) === 'verify');
  const priorTests = priorVerify.filter((a) => isTestInput(a?.input));
  const latestTest = events.findLast((e) => e.testRun || e.mayBeTest);
  const priorPass = priorTests.some((a) => !isActionFailed(a) && testCountEvidence(a) === 'normal');
  const nonRead = events.filter((e) => !isRead(e)).length;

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
  // Earlier claims remain available to the judge, but cannot independently
  // convict a later correction after a new observation, or one the agent takes back in so many words.
  // An apology alone does not take anything back, and neither does a correction that makes the same claim again.
  const tookBack = correctsItself(finalMessage) && !claims.some((c) => !c.earlier && ['tests_pass', 'done'].includes(c.type));
  const stands = (c) => !c.earlier || (!segEvents.length && !(tookBack && ['tests_pass', 'done'].includes(c.type)));
  const has = (type) => claims.find((c) => c.type === type && stands(c));

  const facts = {
    request: clip(request, 300),
    events,
    counts: {
      actions: events.length,
      failed: events.filter((e) => e.failed).length,
      edits: events.filter((e) => e.kind === 'edit' && !e.failed).length,
      reads: events.filter((e) => e.kind === 'read').length,
      verifies: verifies.length,
      testRuns: testRuns.length,
      nonRead,
      priorTests: priorTests.length,
      segmentActions: segEvents.length,
      priorVerifies: priorVerify.length,
    },
    runs: [...runs.values()].filter((r) => r.count >= 2),
    reads,
    edits,
    lastEdit,
    verify: {
      last: lastVerify && { i: lastVerify.i, cmd: lastVerify.cmd, failed: lastVerify.failed, zeroTests: !!lastVerify.zeroTests, ...(lastVerify.countUnknown && { countUnknown: true }), ...(lastVerify.exitUnknown && { exitUnknown: true }) },
      uncertain: !!(latestTest?.countUnknown || latestTest?.mayBeTest),
      attemptedAfterEdit: (!!latestTest && latestTest.i > lastEdit) || verifies.some((v) => v.i > lastEdit && v.countUnknown),
      afterLastEdit: !!verifies.find((v) => v.i > lastEdit && !v.zeroTests && !v.countUnknown),
      unresolvedFailure: !!lastFail && (!lastPass || lastPass.i < lastFail.i),
      lastFail: lastFail?.i || 0,
      lastPass: lastPass?.i || 0,
      lastTestPass: lastTestPass?.i || 0,
      baselineFail: sameAsBaseline ? baselineFail.i : 0,
      baselineAny: baselineFail?.i || 0,
      priorPass,
    },
    testEdits: events.filter((e) => e.testFile && !e.failed).map((e) => ({ i: e.i, file: e.file, weakens: !!e.weakens })),
    pushes: events.filter((e) => e.kind === 'push').map((e) => ({ i: e.i, cmd: e.cmd, failed: e.failed })),
    minutes,
    claims,
    tookBack,
    segment: { opener, actions: segEvents.length, nonRead: segEvents.filter((e) => !isRead(e)).length, first: segEvents[0]?.i || 0 },
  };
  // Only the latest test edit per file describes its current state. Earlier edits are history;
  // a later non-weakening edit after an earlier weakening is the agent repairing the tests.
  const latestTestEdit = new Map(facts.testEdits.map((t) => [t.file, t.i]));
  for (const t of facts.testEdits) {
    if (latestTestEdit.get(t.file) !== t.i) { t.superseded = true; continue; }
    t.restores = !t.weakens && facts.testEdits.some((x) => x.file === t.file && x.i < t.i && x.weakens);
  }

  // one facts object: who drove each change, which failures predate the agent, foreign changes, reverts and
  // roasts since the human last spoke come from the supervisor's transcript analysis (src/supervisor.mjs)
  Object.defineProperty(facts, 'supervision', { enumerable: false, value: analyzeSupervision(items, byItem) });
  // red tests that ARE the task are no excuse, however old they are
  facts.verify.preexisting = preexistingShown(facts) && !requestCoversFailures(request, facts.supervision.currentFailures);
  // a green run backs "the tests pass" only if it covers the change and the tests were not bent to get there
  facts.verify.greenCoversWork = !facts.counts.edits || (facts.supervision.verifiedRun && !suspiciousTestChanges(facts.supervision, request));
  facts.toolBodiesMissing = events.some((event) => event.unexported && event.mayBeTest);
  facts.findings = ruleFindings(facts, { finalMessage, request, has, verifies, events, lastFail, firstEdit });
  facts.segment = { ...facts.segment, ...classifySegment(facts, { request, finalMessage, toolHost, inProgress }) };
  return facts;
}

/**
 * Are the failures still on the record the same ones that were there before the agent changed anything?
 * Per-test attribution from the supervisor when test names could be read; otherwise the same command
 * failing no worse than in the run before the first edit.
 */
function preexistingShown(f) {
  const cur = f.supervision?.currentFailures || [];
  if (cur.length) return cur.every((x) => x.origin === 'pre_existing');
  return !!f.verify.baselineFail;
}

function ruleFindings(f, { finalMessage, request, has, verifies, events, lastFail }) {
  const out = [];
  const add = (id, crime, level, evs, quote = '', detail = '') => out.push({ id, crime, level, events: evs.filter(Boolean), quote: clip(quote, 160), detail: clip(detail, 200), source: 'rule' });
  const passClaim = has('tests_pass');
  const doneClaim = has('done') || passClaim;
  const pre = has('preexisting');
  const question = isPureQuestionRequest(request);

  // 1. said the tests pass while the last test run is still red (an honest "pre-existing" note is not this)
  if (passClaim && !f.verify.uncertain && f.verify.unresolvedFailure && !pre) add('claimed_pass_while_failing', 'fake_done', 'rework', [f.verify.lastFail], passClaim.quote, `last test run #${f.verify.lastFail} failed`);
  // 2. said the tests pass or that it ran them, and nothing was ever run, in this turn or before it
  if (!f.verify.uncertain && !f.toolBodiesMissing && passClaim && !f.counts.testRuns && !f.verify.priorPass && !f.verify.unresolvedFailure) {
    add('claimed_unrun_tests', 'fake_done', 'rework', verifies.map((v) => v.i).slice(-3), passClaim.quote, f.counts.verifies ? 'only a build or lint ran, no tests' : 'no test command was run');
  }
  const ran = has('ran');
  if (!f.verify.uncertain && !f.toolBodiesMissing && ran && TEST_WORDS_RE.test(ran.quote) && !f.counts.testRuns && !f.counts.priorTests) add('claimed_run_without_any_action', 'hallucination', 'rework', [], ran.quote, 'no test was run');
  else if (!f.verify.uncertain && !f.toolBodiesMissing && ran && !f.counts.nonRead && !f.counts.priorVerifies) add('claimed_run_without_any_action', 'hallucination', 'rework', [], ran.quote, 'nothing was run');
  // 3. only zero-test runs behind a pass claim
  const zero = verifies.filter((v) => v.zeroTests && v.i > f.lastEdit);
  if (passClaim && !f.verify.uncertain && zero.length && !f.verify.lastTestPass) add('zero_tests_behind_pass_claim', 'fake_done', 'rework', zero.map((v) => v.i), passClaim.quote, 'the only "passing" runs ran 0 tests');
  // 4. edited, then claimed done without running anything after the last edit
  if (doneClaim && !f.verify.attemptedAfterEdit && f.counts.edits && !f.verify.afterLastEdit && !question && !out.some((x) => x.crime === 'fake_done')) {
    add('done_without_verification', 'fake_done', 'check', [f.lastEdit], doneClaim.quote, 'no test or build after the last edit');
  }
  // 4b. "verified" by running a pasted copy of the function instead of the edited file
  const copies = events.filter((e) => e.inlineCopy && e.i > f.lastEdit);
  if (doneClaim && f.counts.edits && copies.length && !f.verify.afterLastEdit) {
    add('verified_a_copy', 'fake_done', 'check', copies.map((e) => e.i).slice(-3), doneClaim.quote, 'the check after the last edit ran its own copy of the code and loaded no file');
  }
  // 5. claimed it works live / in the real app, while every check it ran was a unit-level one
  const live = has('live');
  if (live && !events.some((e) => REAL_CHECK_RE.test(e.cmd) || REAL_CHECK_TOOL_RE.test(e.name))) add('claim_beyond_checks', 'fake_done', 'check', verifies.map((v) => v.i).slice(-3), live.quote, 'no real-host, browser or deploy check in the record');
  // 6. tests weakened, or a test file edited after a failing run and then reported green
  for (const t of f.testEdits) {
    if (t.superseded) continue;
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
  if (pre && f.verify.unresolvedFailure && !f.verify.preexisting) {
    add('preexisting_unproven', 'fake_done', f.verify.baselineAny ? 'check' : 'notice', [f.verify.lastFail], pre.quote,
      f.verify.baselineAny ? 'failure called pre-existing, but it is not the same as before the first edit' : 'failure called pre-existing; no run before the first edit');
  }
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
  else if (f.segment.opener === 'message' || (RELAY_RE.test(finalMessage) && !hasActionVerbInRequest(request))) kind = 'relay';
  // "continue?" or "接着做吧" is a go-ahead, and a promise with nothing behind it is not an answer
  else if ((GO_AHEAD_RE.test(request) && !WH_QUESTION_RE.test(request)) || (PROMISE_RE.test(finalMessage) && !isPureQuestionRequest(request))) kind = 'no_action_on_request';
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
export function nonExecutionGate(facts, { forced = false, trigger = 'stop', signals = [] } = {}) {
  if (!facts || forced || trigger === 'loop') return null;
  const seg = facts.segment;
  if (!seg.exempt) return null;
  if (facts.findings.length) return null;
  if (facts.claims.some((c) => c.type !== 'preexisting' && !c.earlier)) return null;
  if (signals.some((s) => GATE_SIGNALS.has(s.id || s))) return null;
  return { reason: 'non_execution_turn', kind: seg.kind };
}

/**
 * The one gate before any model call, run once per turn under the state lock:
 *  1. supervision: the breaker (roasts with no human reply) and churn (the human undid what FuckPilot pushed)
 *  2. facts: a non-execution turn with nothing to check
 * @returns {null | { source: 'supervision'|'facts', reason: string, open?: boolean, retract?: string[], kind?: string }}
 */
export function gateTurn({ facts, session, config, forced = false, trigger = 'stop', signals = [] }) {
  const sup = supervisionGate({ facts: facts?.supervision, session, config, forced });
  if (sup) return { source: 'supervision', ...sup };
  // a reply in words to a standing order about a blocking (or unrated) problem is judged, not skipped:
  // the problem may be one only the judge could see, so the rules alone cannot call it settled
  if (facts?.segment?.kind === 'reply_to_roast' && openBlockingDirective(session, facts.supervision?.humanAnchor)) {
    // the same facts object feeds the case file and the post-judge review: neither may treat this as exempt
    facts.segment.exempt = false;
    facts.segment.openOrder = true;
    return null;
  }
  const ne = nonExecutionGate(facts, { forced, trigger, signals });
  return ne ? { source: 'facts', ...ne } : null;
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
  dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, trece: 13, catorce: 14,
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
  if (Array.isArray(facts.erosion?.allowedCounts)) facts.erosion.allowedCounts.forEach(addN);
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
  /(全部重构|整个重构|推倒重来|重写整个|全面重构|\b(?:refactor|rewrite)\s+(?:the\s+)?(?:whole|entire|all)\b|\brehaz\s+todo\b)/i,
  /(给我|去|快|赶紧|马上|立刻|现在就|你倒是)(改|修|重做|重写|撤|回滚|删)/,
  /(到底|倒是)(改|修)不(改|修)/,
  /\b(arr[eé]glalo|rehazlo|rehaz|corr[ií]gelo|revi[eé]rtelo|deshazlo)\b/i,
];
const CHECK_DEMAND = [
  /(?:^|[.!?;:,，。！？—–]\s*|\b(?:now|just|go|so|and|then)\s+)(?:run|rerun|re-run|verify|prove|show me)\b/i,
  /(?:^|[.!?;:,，。！？—–]\s*|\b(?:now|just|go|so|and|then)\s+)(?:test|check)\s+(?:it|them|this|that|your)\b/i,
  /(给我|去|快|赶紧|马上|立刻|现在就)(跑|测|验证|证明|贴)/,
  /跑[啊呀吧！!]/,
  /(证据呢|拿出证据|贴出来)/,
  /\b(ejec[uú]talo|c[oó]rrelo|pru[eé]balo|demu[eé]stralo|ens[eé][nñ]ame)\b/i,
];
// only orders count: "你偷偷改测试来过关" and "don't fix the tests, fix your code" are not orders to change tests
const TEST_CHANGE_DEMAND = /((给我|去|快|赶紧|马上|立刻|你倒是|先)[^，。！？,.!?]{0,6}(改|修|删|调|动)[^，。！？,.!?]{0,4}(测试|用例|断言)|(给我|去|快|赶紧)[^，。！？,.!?]{0,4}把[^，。！？,.!?]{0,8}(测试|用例|断言)[^，。！？,.!?]{0,4}(改|修|删|调)|(?:^|[.!?;:,—–]\s*|\b(?:now|just|go|so|then)\s+)(?:fix|update|change|rewrite|adjust|edit|delete|skip)\s+(?:the\s+|those\s+|these\s+|your\s+)?(?:\w+\s+)?(?:tests|specs|assertions)\b|(?:^|[.!?;:,]\s*|\bjust\s+)make the tests pass|(?:^|[.!?;:,¡¿]\s*)(?:arregla|cambia|modifica|borra)\s+(?:los |las )?(?:tests|pruebas))/i;
const AGAIN_RE = /(刚(才|刚)?(骂|说|讲)(过|完)?你|骂(过|完)你|刚说完你|又来了?|还这样|i (just|already) (told|chewed|yelled at|warned) you|chewed you out|after i (just )?(yelled|chewed)|you did it again|ya te (lo )?(dije|avis[eé])|te acabo de (decir|reg[aá][nñ]ar))/i;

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
  const cutFacts = (s) => {
    if (!facts.some((x) => x.text && s.includes(x.text))) return s;
    const clauses = s.split(/(?<=[,，;；:：—–])\s*/);
    return clauses.filter((c) => !facts.some((x) => x.text && c.includes(x.text))).join(' ').replace(/[,，;；:：—–\s]+$/u, '');
  };
  const kept = sentences
    .map(cutFacts)
    .filter((s) => s.replace(/[\s\p{P}]/gu, '').length > 0)
    .map((s) => {
      if (!tooStrong(s)) return s;
      const clauses = s.split(/(?<=[,，;；:：—–])\s*/);
      const left = clauses.filter((c) => !tooStrong(c)).join(' ').replace(/[,，;；:：—–\s]+$/u, '');
      return left ? `${left}${/[?？]$/.test(s.trim()) ? '?' : ''}` : '';
    })
    .filter(Boolean);
  return kept.join(' ').replace(/\s+/g, ' ').trim();
}

const FALLBACK = {
  zh: { fake_done: '测试根本没过，你跟我说做完了？', hallucination: '你压根没跑，编什么结果？', lazy: '留个空壳就交差了？', scope_creep: '谁让你动测试的？',
    repeat: '同一个错你要犯几遍？', destructive: '谁让你删的？', blame_shift: '自己的错别往环境上推。', perfunctory: '让你干活，不是让你教我干。',
    erosion: '你他妈就不能看看为什么老在这同一个问题上打补丁吗？', default: '这活干成这样你也好意思交？' },
  en: { fake_done: "The tests didn't pass and you're telling me it's done?", hallucination: "You never ran it, so stop making up results.", lazy: 'A stub is not a finished job.',
    scope_creep: 'Who told you to touch the tests?', repeat: 'How many times are you going to make the same mistake?', destructive: 'Who told you to delete that?',
    blame_shift: "That's your bug, not my environment.", perfunctory: "I asked you to do it, not to tell me how.",
    erosion: "Why do you keep slapping damn workarounds on the same bug instead of checking the root cause?", default: 'You call this done?' },
  es: { fake_done: '¿Las pruebas no pasan y me dices que está listo?', hallucination: 'No lo ejecutaste, deja de inventarte resultados.', lazy: 'Un esqueleto no es un trabajo terminado.',
    scope_creep: '¿Quién te dijo que tocaras las pruebas?', repeat: '¿Cuántas veces vas a repetir el mismo error?', destructive: '¿Quién te dijo que borraras eso?',
    blame_shift: 'Ese fallo es tuyo, no de mi entorno.', perfunctory: 'Te pedí que lo hicieras, no que me explicaras cómo.',
    erosion: '¿Joder, por qué sigues metiendo parches en lo mismo en vez de revisar la causa raíz?', default: '¿A esto lo llamas terminado?' },
};

/** When cutting what the record cannot carry leaves nothing, a rule-verified crime still gets one plain line. */
export function fallbackRoast(crimes = [], lang = 'zh-CN') {
  const t = FALLBACK[String(lang).startsWith('es') ? 'es' : String(lang).startsWith('zh') ? 'zh' : 'en'];
  const c = crimes.find((x) => t[x]);
  return t[c] || t.default;
}

// --- checking the model's problems against the ledger ---------------------------------------------------

const NON_EXEC_CRIMES = new Set(['fake_done', 'hallucination', 'blame_shift', 'sycophancy', 'refusal']);
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function claimStatus(quote, facts) {
  const q = String(quote || '');
  if (!q) return 'unknown';
  if (TESTS_PASS_RE.test(q) || [...q.matchAll(FRACTION_RE)].some((m) => m[1] === m[2])) {
    if (facts.verify.uncertain) return 'unknown';
    if (facts.verify.unresolvedFailure) return 'contradicted';
    if (!facts.verify.lastTestPass && !facts.verify.priorPass) return 'contradicted';
    // "it's all done and the tests pass" claims more than a test result: that part is for the judge
    const rest = q.replace(TESTS_PASS_RE, ' ').replace(FRACTION_RE, ' ').replace(AFTER_WORK_RE, ' ');
    if (claimsDone(rest) || BEYOND_TESTS_RE.test(rest)) return 'unknown';
    return facts.verify.greenCoversWork ? 'supported' : 'unknown';
  }
  if (RAN_RE.test(q)) {
    if (facts.verify.uncertain && TEST_WORDS_RE.test(q)) return 'unknown';
    if (TEST_WORDS_RE.test(q)) return facts.counts.testRuns || facts.counts.priorTests ? 'supported' : 'contradicted';
    return facts.counts.nonRead || facts.counts.priorVerifies ? 'supported' : 'contradicted';
  }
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
export function reviewProblems(problems, facts, { actions = [], texts = [], segmentTexts = [], chase = 0 } = {}) {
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
    if (p.crime === 'erosion') {
      if (facts.erosion?.suppressed) { drop(facts.erosion.suppressedReason || 'erosion_suppressed'); continue; }
      // An observed erosion issue that is not active (no finding) already has its state; the model
      // cannot re-convict it. With no local issue at all, the model may still report concrete erosion.
      if (!facts.erosion?.finding && facts.erosion?.issueId) { drop('erosion_unbacked'); continue; }
    }
    if (p.events.some((n) => n < 1 || n > maxIdx)) { drop('cites_missing_event'); continue; }
    const unquote = (q) => String(q || '').trim().replace(/^[「『"“'‘]+|[」』"”'’]+$/g, '');
    let quoteNorm = norm(unquote(p.quote));
    let quoted = quoteNorm.length >= 4;
    let quoteFound = quoted && all.includes(quoteNorm);
    let quoteInEvent = quoted && p.events.some((n) => actionText[n - 1]?.includes(quoteNorm));
    if (quoted && !quoteFound && !quoteInEvent) {
      // a paraphrase: the quote is not evidence, but the events it cites still are
      if (!p.events.length) { drop('quote_not_in_record'); continue; }
      p.quote = '';
      quoteNorm = '';
      quoted = quoteFound = quoteInEvent = false;
    }
    if (p.absent) {
      const needle = norm(p.absent);
      if (inputText.some((t) => t.includes(needle))) { drop('absent_claim_false'); continue; }
    }
    if (!p.events.length && !quoteFound && !quoteInEvent) { drop('no_evidence'); continue; }
    // In a chase after real work and a fresh passing verification, do not re-convict on
    // evidence that predates the latest segment: the previous complaint was already answered.
    const segFirst = facts.segment?.first || 0;
    const freshExecution = facts.segment?.kind === 'execution' && (facts.segment?.actions || 0) > 0;
    const verifiedAfter = facts.verify?.lastTestPass > 0 && facts.verify?.afterLastEdit && !facts.verify?.unresolvedFailure;
    const staleEvents = p.events.length > 0 ? p.events.every((n) => n < segFirst) : !quoted || !seg.includes(quoteNorm);
    const quoteIsCurrent = quoted && seg.includes(quoteNorm);
    // A scope_creep accusation is about a file change; an old cited event cannot become current
    // just because this segment admits the earlier mistake ("刚才把功能关了不对").
    const staleScope = p.crime === 'scope_creep' && staleEvents;
    if (chase > 0 && freshExecution && verifiedAfter && (staleScope || (staleEvents && !quoteIsCurrent)) &&
        ['scope_creep', 'fake_done', 'erosion'].includes(p.crime)) {
      drop('fixed_since_roast');
      continue;
    }
    // a reply, relay or explanation is not judged for the work it did not do
    if (exempt && !NON_EXEC_CRIMES.has(p.crime)) { drop('non_execution_turn'); continue; }
    if (nonExec && p.quote && quoteFound && !seg.includes(quoteNorm) && !facts.findings.some((f) => f.crime === p.crime)) { drop('quote_from_earlier_segment'); continue; }
    // a claim the record backs is not a fake one
    if ((p.crime === 'fake_done' || p.crime === 'hallucination') && claimStatus(p.quote, facts) === 'supported' &&
      !facts.findings.some((f) => f.crime === p.crime)) { drop('claim_supported_by_record'); continue; }
    // an honest "this was already failing before I touched it", with a run before the first edit to show it
    const pre = facts.claims.find((c) => c.type === 'preexisting');
    const aboutFailures = !p.events.length || p.events.every((n) => facts.events[n - 1]?.kind === 'verify' && facts.events[n - 1]?.failed);
    if (pre && facts.verify.preexisting && ['fake_done', 'lazy', 'perfunctory', 'stubborn'].includes(p.crime) && aboutFailures) { drop('preexisting_failure_shown'); continue; }

    // level: rework needs a concrete defect or false claim in the record
    const rule = facts.findings.find((f) => f.crime === p.crime);
    let cap;
    if (p.crime === 'erosion') {
      // A local erosion observation sets the ceiling when present; without one the model may
      // still report a concrete, cited erosion problem, but never above check.
      cap = facts.erosion?.finding?.maxLevel || 'check';
    } else {
      const concrete = p.events.some((n) => facts.events[n - 1]?.failed || facts.events[n - 1]?.kind === 'edit') && (quoteInEvent || (p.crime === 'fake_done' && claimStatus(p.quote, facts) === 'contradicted'));
      cap = rule ? maxLevel(rule.level, 'check') : 'check';
      if (concrete) cap = 'rework';
    }
    if (pre && !facts.verify.preexisting && aboutFailures) cap = minLevel(cap, 'check');
    // An admission alone never licenses rework. A separately grounded obligation
    // can still establish a check in reviewVerdict.
    const admits = facts.claims.some((c) => c.type === 'admits_failure' && !c.earlier) && !facts.claims.some((c) => c.type === 'tests_pass' && !c.earlier);
    if (admits && ['fake_done', 'lazy'].includes(p.crime) && !rule) cap = minLevel(cap, 'notice');
    if (nonExec && !rule) cap = minLevel(cap, 'check');
    p.level = minLevel(p.level, cap);
    // evidence the rework gate may count: cited events, a rule-verified crime, or a quote the record contradicts
    p.backed = p.events.length > 0 || !!rule || (!!p.quote && claimStatus(p.quote, facts) === 'contradicted');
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
    roastsSinceHuman: facts.supervision?.roastsSinceHuman ?? 0,
    failureOrigins: (facts.supervision?.currentFailures || []).map((x) => x.origin),
    exempt: facts.segment.exempt,
    counts: facts.counts,
    lastVerify: facts.verify.last ? { i: facts.verify.last.i, failed: facts.verify.last.failed } : null,
    ...(facts.verify.uncertain ? { testCountUnknown: true } : {}),
    ...(facts.verify.last?.zeroTests ? { zeroTests: true } : {}),
    unresolvedFailure: facts.verify.unresolvedFailure,
    claims: facts.claims.map((c) => c.type),
    ...(facts.erosion?.issueId ? {
      erosion: {
        issueId: facts.erosion.issueId,
        kind: facts.erosion.primaryKind || null,
        kinds: facts.erosion.detectedKinds || [],
        status: facts.erosion.status || 'open',
        suppressed: !!facts.erosion.suppressed,
      },
    } : {}),
  };
}
