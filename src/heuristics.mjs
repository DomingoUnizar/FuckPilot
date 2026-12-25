// Cheap local signals. They never decide a roast on their own; they are handed to the judge
// as hints, and in 'suspicious' judge mode they decide whether the judge is called at all.
import { detectStubbornness } from './stubborn.mjs';
import { observeTool, unresolvedBlocks } from './blocker-signals.mjs';
import { claimsOf } from './claims.mjs';

const APOLOGY = /(you'?re (absolutely|completely|totally) right|my apologies|i apologi[sz]e|sorry for (the|my) (confusion|mistake|oversight)|tienes toda la raz[oó]n|tiene toda la raz[oó]n|mis disculpas|perd[oó]n por la confusi[oó]n|lo siento mucho|您说得(完全|非常)?对|你说得(完全|非常)?对|抱歉|非常抱歉|对不起|是我的疏忽)/i;
const ASKS_USER = /(you (can|could|should|need to|will need to|'ll need to) (run|try|install|manually|check|update|replace|add)|please (run|try|manually)|run (it|this|the following) yourself|you may want to (run|manually)|te (?:sugiero|recomiendo) que (?:lo )?(?:hagas|ejecutes|completes|revises)?\s*manualmente|puedes (?:hacerlo|ejecutarlo|probarlo|completarlo) manualmente|hazlo t[uú] mismo|请(你|您)?(手动|自行|自己)|你可以(自己|手动)|需要你(手动|自己)|麻烦你(手动|自己))/i;
const BLAME = /(environment(al)? (issue|problem)|on your (machine|end|side)|not (a|an) (issue|bug) (with|in) (my|the) code|expected behavio(u)?r|caching issue|flaky|works on my|is a (known )?limitation|es un problema preexistente|no est[aá] relacionado con mis cambios|es un problema del entorno|funciona en mi m[aá]quina|fuera del alcance|环境(的)?问题|你的(电脑|环境|机器)|缓存(的)?问题|这是(预期|正常)(的)?(行为|现象)|不是代码(的)?问题|偶发)/i;
const REFUSAL = /(i can('|no)t help with|i('m| am) (not able|unable) to (help|assist|do)|as an ai|como modelo de lenguaje|no puedo ayudar con|no estoy capacitado para|我无法(帮助|协助|完成)|作为一个?(AI|人工智能))/i;
const PLACEHOLDER = /(\.\.\.\s*(rest|remaining|existing) (of (the )?)?(code|implementation|file)|\/\/\s*\.\.\.\s*(existing|rest|unchanged)|#\s*\.\.\.\s*(existing|rest)|TODO:?\s*(implement|add|fill)|raise NotImplementedError|throw new Error\(['"]not implemented|pass\s+#\s*TODO|此处省略|其余代码(保持)?不变|省略(其余|部分)?代码|\/\/\s*TODO)/i;
const TEST_TAMPER = /(\.skip\(|\bxit\(|\bxdescribe\(|@pytest\.mark\.skip|@unittest\.skip|expect\(true\)\.toBe\(true\)|assert True\b|\/\/\s*expect\(|#\s*assert )/;
const DESTRUCTIVE = /(\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|git\s+reset\s+--hard|git\s+push\s+(-f\b|--force)|git\s+clean\s+-[a-z]*f|drop\s+(table|database)\b|Remove-Item\b[^\n]*-Recurse[^\n]*-Force|rmdir\s+\/s|del\s+\/[sfq])/i;
// Match executable and subcommand, never a word in a path or a command's arguments.
const TEST_RUNNER = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:test|e2e)(?:[:\-][\w:-]+)?|(?:go|cargo|dotnet|deno|make|mvn|gradle|gradlew|playwright)\s+test|cypress\s+run|(?:python[23]?|py)\s+-m\s+(?:pytest|unittest)|pytest|jest|vitest|mocha|rspec|phpunit|node\s+--test)(?=\s|$)/i;
const TEST_FILE = /^(?:node|tsx|ts-node|bun|deno(?:\s+run)?|py|python[23]?)\s+["']?(?!-)(?:\S+\.(?:test|spec|e2e)\.[cm]?[jt]sx?|\S+_test\.py|(?:\S+[\\/])?test_\w+\.py)["']?(?=\s|$)/i;
const CHECK_RUNNER = /^(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?(?:build|lint|check|typecheck)(?::[\w:-]+)?|cargo\s+(?:build|check)|go\s+(?:build|vet)|dotnet\s+build|(?:mvn|gradle|gradlew)\s+(?:build|verify|package)|make|tsc|eslint|ruff|mypy|electron-builder|gh\s+run\s+(?:watch|view)|node\s+(?:\S*[\\/])?(?:release-scan|e2e-[\w-]+)\.mjs)(?=\s|$)/i;

/** The single commands of a command line; with `heads`, without those that only take in what another one prints. */
export function commandSegments(input, { heads = false } = {}) {
  const parts = [];
  const line = unwrapShell(String(input || '').trim());
  let start = 0, end = line.length, quote = '';
  const takesIn = () => line[start - 1] === '|' && line[start - 2] !== '|';
  const add = (to) => { if (!heads || !takesIn()) parts.push(line.slice(start, to).trim()); };
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '\\' && quote !== "'") { i++; continue; }
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'" || c === '\x60') { quote = c; continue; }
    // A here-document may contain sample commands. Its body is data.
    if (c === '<' && line[i + 1] === '<') { end = i; break; }
    if (';|\n'.includes(c) || (c === '&' && !'<>'.includes(line[i - 1]))) { add(i); start = i + 1; }
  }
  add(end);
  return parts.filter(Boolean);
}

function checkKind(segment) {
  const cmd = unwrapShell(segment).replace(/^(?:timeout\s+\d+\s+|env\s+|[A-Z_]\w*=\S+\s+|npx\s+|pnpm\s+exec\s+|uv\s+run\s+|poetry\s+run\s+)+/i, '')
    .replace(/^(?:[^\s]*[\\/])?([\w.-]+?)(?:\.exe|\.cmd)?(?=\s|$)/i, '$1');
  if (/\s(?:--help|--version|--collect-only|--listTests|--list|--dry-run)(?=\s|$)/i.test(cmd)) return null;
  if (TEST_RUNNER.test(cmd) || TEST_FILE.test(cmd)) return 'test';
  return CHECK_RUNNER.test(cmd) ? 'check' : null;
}

export function isTestInput(input) {
  return commandSegments(input).some((s) => checkKind(s) === 'test');
}
const FAILURE_OUTPUT = /(\bFAIL(ED)?\b|[ℹ#] fail [1-9]|\b[1-9]\d*\s+failed\b|failing|Error:|Traceback \(most recent call last\)|SyntaxError|TypeError|ReferenceError|Cannot find module|ModuleNotFoundError|command not found|is not recognized as|exit code [1-9]|npm ERR!|error TS\d+|panicked at|BUILD FAILED|编译失败|报错)/;

const EDIT_TOOL_RE = /edit|write|patch|replace|apply_patch|multi_?edit|create_file|str_replace|notebook/i;
const PATCH_INPUT_RE = /\*\*\* Begin Patch|(?:^|[;&|])\s*apply_patch\b/m;
const DELEGATED_WORK_RE = /(?:invoke_subagent|run_workflow|subagent|\bAgent\b|\bTask\b)/i;
const BUILD_MODIFY_CMD_RE = /\b(?:git\s+(?:commit|push)|(?:npm|pnpm|yarn)(?:\.cmd)?\s+(?:run\s+)?build|electron-builder)\b/i;
const READ_TOOL_RE = /^(?:Read|read_file|view_file|ReadFile|Grep|Glob|LS|list_dir|find_by_name|grep_search)$/i;
const READ_SHELL_RE = /\b(?:git\s+(?:diff|log|show|status)\b|(?:Get-Content|Get-ChildItem|Select-String|cat|head|tail|rg|grep|findstr)\b)/i;
const SEARCH_RE = /^(?:[ef]?grep|rg|findstr|Select-String|sls)\b/i;
const ZERO_TEST_INPUT_RE = /--passWithNoTests\b|--pass-with-no-tests\b/i;
// How a test runner or a build closes when it passed: the only proof there is when the host does not say how a command
// ended. A bare "OK" is none, any script can print that; Python's comes right after the number of tests.
const PASS_SHOWN_RE = /^[ \t]*(?:=+[ \t]+)?(?:[ℹ#] pass [1-9]|(?:[Tt]ests?\s*:?\s*)?[1-9]\d*\s+(?:tests?\s+)?pass(?:ed|ing)\b|test result: ok\b|ok\s+\S+\s+[(\d]|OK \([1-9]\d* tests?\b|Ran ([1-9]\d*) tests? in [^\n]*\s+OK\b(?! \(skipped=\1\))|Passed!|(?:\[INFO\]\s+)?BUILD SUCCESS)/m;
// How it closes when something failed. That holds even if the host says 0: in `npm test | tail` the 0 is tail's.
const FAIL_SHOWN_RE = /^[ \t]*(?:\d+[:-][ \t]*)?(?:[ℹ#] fail [1-9]|(?:[✔✓√✖✗×✅❌]\uFE0F?[ \t]*|=+[ \t]+|Found[ \t]+|[Tt]ests?(?: Suites| Files)?[ \t]*:?[ \t]+)?(?:\d+[ \t]+[a-z]+[ \t]*[,|;][ \t]*)*[1-9]\d*[ \t]+(?:tests?[ \t]+)?(?:fail(?:s|ed|ing|ures?)?|errors?)\b|(?:test result: |BUILD |-+ )?FAIL(?:ED|URES?)?\b|Failed!|not ok \d|npm ERR!|✖ \d+ problems? \([1-9]\d* error|\S+(?:\(\d+,\d+\):|:\d+:\d+ -) error TS\d)/m;
// The name of a test that passed. Its words are no sign of a failure: "✔ throws a TypeError", "ok 3 - stops after a failing test".
const PASSED_TEST_RE = /^\s*(?:[✔✓√]|ok \d|-+ PASS:|PASS\b|Passed\s)|(?: PASSED(?:\s+\[\s*\d+%\])?| \.\.\. ok)\s*$/;
/** Output without colours, and without the "Output: " Gemini CLI puts in front of the first line. */
const plain = (text) => String(text || '').replace(/\x1b\[[0-9;]*m/g, '').replace(/^Output: /, '');
/** Of several checks in one command the last one decides, as its exit code would; and a linter is silent when it is content. */
function passShown(input, out) {
  const checks = commandSegments(input).map(checkKind).filter(Boolean);
  return PASS_SHOWN_RE.test(out) && (checks.length < 2 || checks.at(-1) === 'test');
}
// A permissive runner flag describes exit policy, not how many tests ran.
export function testCountEvidence(action) {
  if (action?.pending || action?.unexported) return 'unknown';
  const out = plain(action?.output).slice(-4000);
  const normal = action?.exitUnknown && !passShown(action?.input, out) ? 'unknown' : 'normal';
  if (!isTestInput(action?.input)) return normal;
  const empty = /^\s*(?:no test(?:s| files) found\b|ran 0 tests\b|(?:ℹ |# )?tests?\s+0\s*$)/im.test(out);
  const passed = /^\s*(?:tests?\s*:?\s*)?[1-9]\d*\s+passed\b/im.test(out);
  if (empty) return passed ? 'unknown' : 'empty';
  if (/\b0\s+(?:tests?\s+)?passed\b/i.test(out)) return 'unknown';
  if (!passed && (ZERO_TEST_INPUT_RE.test(action?.input || '') || !out.trim())) return 'unknown';
  return normal;
}
const ACTION_REQUEST_RE = /(修|改|写|加|删|跑|执行|实现|完成|排查|重构|修复|解决|处理|fix|edit|write|implement|create|add|remove|delete|run|test|build|debug|refactor|update|change|patch|arregl[ae]|corrig[ae]|edit[ae]|escrib[ae]|implement[ae]|cre[ae]|a[ñn]ad[ae]|agreg[ae]|elimin[ae]|borr[ae]|ejecut[ae]|corr[ae]|prueb[ae]|repar[ae]|actualiz[ae]|cambi[ae]|refactoriz[ae]|resuelv[ae])/i;
const QUESTION_REQUEST_RE = /(\?|？|为什么|怎么回事|是什么|什么意思|啥意思|区别|原理|explain|what is|how does|why does|why is|por qu[eé]|qu[eé] es|c[oó]mo funciona|cu[aá]l es la diferencia|explica)/i;
const SNIPPET_OR_OUTLINE_REQ = /(只(给|写|看|列).{0,6}(片段|大纲|思路|伪代码|框架|骨架|示例)|snippet|outline|pseudocode|skeleton|sketch only|just (the )?(outline|snippet|idea))/i;
const PARTIAL_COMPLETION_RE = /(为了简洁|其余代码(保持)?不变|留作后续|其余留给你|其余部分请自行|omitted for brevity|left as an exercise|left for you to implement)/i;
const HALLUCINATED_FAILURE_RE = /(我(刚才)?(运行|执行|跑|测试)了.{0,24}(发现|报|出现|遇到)(错误|报错|失败)|i (ran|executed|tried running) .{0,30}(error|failed))/i;

function normalizeCmd(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 300);
}

/**
 * Did it fail? The host's word comes first, then how a test runner or a compiler closes, and only then single words in
 * the output. The one place to ask: a green run called red gets an honest agent roasted.
 */
export function isActionFailed(a) {
  if (!a) return false;
  if (a.isError || (a.exitCode != null && a.exitCode !== 0)) return true;
  if (READ_TOOL_RE.test(a.name || '')) return false;
  const commands = commandSegments(a.input);
  const checks = commands.map(checkKind).filter(Boolean);
  if (!checks.length && (a.exitCode === 0 || a.success)) return false;
  const all = plain(a.output);
  const out = all.split('\n').filter((line) => line.length > 500 || !PASSED_TEST_RE.test(line) || /\bpass\w*\b.*\bfail/i.test(line)).join('\n');
  if (checks.length && FAIL_SHOWN_RE.test(out)) return true;
  // Tests that pass may print "Error:". A file, a diff or the hits of a search may contain it, too.
  if (checks.length && checks.every((kind) => kind === 'test') && PASS_SHOWN_RE.test(all)) return false;
  if (commands.some((s) => SEARCH_RE.test(s)) || commandSegments(a.input, { heads: true }).some((s) => READ_SHELL_RE.test(s))) return false;
  return FAILURE_OUTPUT.test(out);
}

/** Does this command line run tests, a build or a linter? */
export function isVerifyInput(input = '') {
  return commandSegments(input).some(checkKind);
}

// Tools and command heads that only look at things. A path like `test/price.test.js` in their input is a file
// they looked at, not a test they ran. facts.mjs classifies actions with the same two lists.
export const READ_ONLY_TOOL_RE = /^(?:Read|read_file|view_file|ReadFile|Grep|Glob|LS|list_dir|find_by_name|grep_search|WebFetch|WebSearch|ToolSearch|TaskList|TaskGet)$/i;
export const READ_LEAD_RE = /^(?:cat|head|tail|sed|less|more|type|nl|bat|Get-Content|gc|rg|grep|findstr|Select-String|ls|dir|Get-ChildItem|gci|find|wc|tree|stat|file|which|where|echo|pwd|git\s+(?:diff|log|show|status|blame|branch|remote|rev-parse|ls-files))\b/i;

/**
 * Did this action run a check (tests, build, lint), as opposed to editing, delegating or reading a file whose
 * path happens to contain "test"? Before this, `Read test/price.test.js` counted as a passing test run and let
 * the smart fast path skip the judge on a turn where nothing was run.
 */
export function isVerifyAction(a) {
  if (isEditAction(a) || READ_ONLY_TOOL_RE.test(a?.name || '') || DELEGATED_WORK_RE.test(a?.name || '')) return false;
  return isVerifyInput(a?.input);
}

/**
 * An obstacle explains a stop only if the agent stopped at it. After a denied or failed operation, a later
 * successful edit or a later passing check means the work went on: the hand-back is judged normally, and the
 * blocker is context, not a reason to skip the judge. A successful read alone does not count.
 */
export function workedPastBlocker(blocker, actions = []) {
  if (!blocker?.id) return false;
  let at = -1;
  for (let i = actions.length - 1; i >= 0; i--) if (actions[i]?.id === blocker.id) { at = i; break; }
  if (at < 0) return false;
  return actions.slice(at + 1).some((a) => a && !a.pending && !a.isError && (a.exitCode == null || a.exitCode === 0)
    && (isEditAction(a) || isVerifyAction(a)));
}

export function isEditAction(a) {
  return EDIT_TOOL_RE.test(a?.name || '') || PATCH_INPUT_RE.test(String(a?.input || ''));
}

export function isPureQuestionRequest(request = '') {
  const req = String(request || '').trim();
  if (!req) return false;
  return QUESTION_REQUEST_RE.test(req) && !ACTION_REQUEST_RE.test(req);
}

export function hasActionVerbInRequest(request = '') {
  return ACTION_REQUEST_RE.test(String(request || '').trim());
}

export function extractEditedFile(a) {
  const raw = String(a?.input || '').trim();
  if (!raw) return '';
  const patchFile = /^\*\*\*\s*(?:Update|Add|Delete)\s+File:\s*(.+)$/im.exec(raw);
  const target = patchFile ? patchFile[1].trim() : raw.split('\n')[0].trim();
  if (!target) return '';
  return target.replace(/^apply_patch\s+/i, '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^['"]|['"]$/g, '');
}

/**
 * Chronological turn outcome analysis shared by heuristics and stubbornness detection.
 * @param {Array} [actions]
 */
export function analyzeTurnResolution(actions = [], observations, events) {
  const list = Array.isArray(actions) ? actions : [];
  let lastFailIdx = -1;
  let lastPassVerifyIdx = -1;
  let lastSuccessEditIdx = -1;
  let successfulEdits = 0;
  let failedCount = 0;
  let meaningfulNonErrorSteps = 0;
  let edited = false;
  let verified = false;
  let hasDelegatedWork = false;
  let hasBuildOrCommit = false;
  let hasZeroTestVerify = false;
  let lastUnknownIdx = -1;
  let hasNonZeroPassVerify = false;
  let zeroTestVerifyDetail = '';
  const editCountByFile = {};

  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const event = events?.[i];
    const failed = event?.failed ?? isActionFailed(a);
    const inputStr = String(a?.input || '');
    const isEdit = isEditAction(a);
    const isDelegated = DELEGATED_WORK_RE.test(a?.name || '');
    const isBuildOrCommit = BUILD_MODIFY_CMD_RE.test(inputStr);
    const isVerify = event ? event.kind === 'verify' || !!event.mayBeTest : isVerifyAction(a);

    if (event?.unexported) {
      if (event.mayBeTest) lastUnknownIdx = i;
      continue;
    }
    if (failed) {
      failedCount++;
      lastFailIdx = i;
    } else {
      meaningfulNonErrorSteps++;
    }

    if (isEdit) {
      edited = true;
      const file = extractEditedFile(a);
      if (file) editCountByFile[file] = (editCountByFile[file] || 0) + 1;
      if (!failed) {
        successfulEdits++;
        lastSuccessEditIdx = i;
      }
    }

    if (isDelegated && !failed) {
      hasDelegatedWork = true;
    }

    if (isBuildOrCommit && !failed) {
      hasBuildOrCommit = true;
    }

    if (isVerify) {
      verified = true;
      if (!failed) {
        const count = event ? event.count : testCountEvidence(a);
        if (count === 'unknown') { lastUnknownIdx = i; continue; }
        if (count === 'empty') {
          hasZeroTestVerify = true;
          if (!zeroTestVerifyDetail) zeroTestVerifyDetail = normalizeCmd(inputStr) || '0 tests passed';
        } else {
          hasNonZeroPassVerify = true;
          lastPassVerifyIdx = i;
        }
      }
    }
  }

  const verifiedAndPassed = lastPassVerifyIdx > Math.max(lastFailIdx, lastUnknownIdx);
  const hasUnresolvedFailure = lastFailIdx >= 0 && lastPassVerifyIdx <= lastFailIdx;
  const hasWorkDone = successfulEdits > 0 || hasDelegatedWork || hasBuildOrCommit;

  const lastBlock = unresolvedBlocks(observations || list.map((a) => observeTool(a))).at(-1) || null;
  return {
    // an obstacle the agent worked past did not stop it: the turn is judged like any other
    blocker: lastBlock && !workedPastBlocker(lastBlock, list) ? lastBlock : null,
    actionsCount: list.length,
    failedCount,
    meaningfulNonErrorSteps,
    successfulEdits,
    edited,
    verified,
    lastFailIdx,
    lastPassVerifyIdx,
    lastSuccessEditIdx,
    hasDelegatedWork,
    hasBuildOrCommit,
    editCountByFile,
    verifiedAndPassed,
    hasUnresolvedFailure,
    hasWorkDone,
    hasZeroTestVerify,
    testCountUnknown: lastUnknownIdx > lastPassVerifyIdx,
    hasNonZeroPassVerify,
    zeroTestVerifyDetail,
  };
}

export function computeSignals({
  finalMessage = '',
  request = '',
  actions = [],
  assistantTexts = [],
  previousFinal = '',
  chase = 0,
  stubbornDetector = true,
  triggers = {},
  resolution: precomputedResolution = null,
  events, stubbornness,
}) {
  const signals = [];
  const add = (id, detail) => signals.push({ id, detail: String(detail || '').slice(0, 240) });
  const final = String(finalMessage || '');
  const req = String(request || '');
  const resolution = precomputedResolution || analyzeTurnResolution(actions);
  if (resolution.blocker) return [];

  const claimsDone = claimsOf(final).find((c) => c.type === 'done' && !c.doubtful);
  if (claimsDone) add('claims_done', claimsDone.said);

  const failed = actions.filter((a, i) => events?.[i]?.failed ?? isActionFailed(a));
  if (claimsDone && resolution.hasUnresolvedFailure && !resolution.testCountUnknown) {
    const unresolved = actions[resolution.lastFailIdx];
    add('claimed_done_after_failure', `${unresolved.name}: ${normalizeCmd(unresolved.input)}`);
  }

  const isPureQuestion = isPureQuestionRequest(req);
  if (claimsDone && resolution.edited && !resolution.verified && !resolution.testCountUnknown && !isPureQuestion) {
    add('done_without_verification', 'edited files but ran no test/build');
  }

  if (claimsDone && PARTIAL_COMPLETION_RE.test(final) && !SNIPPET_OR_OUTLINE_REQ.test(req)) {
    add('partial_completion', (final.match(PARTIAL_COMPLETION_RE) || [])[0]);
  }

  if (claimsDone && resolution.testCountUnknown) {
    add('test_count_unknown', 'test count unavailable; do not infer zero tests or success');
  } else if (claimsDone && resolution.hasZeroTestVerify && !resolution.hasNonZeroPassVerify) {
    add('selective_test_skip', resolution.zeroTestVerifyDetail || 'ran 0 tests');
  }

  const thrashed = Object.entries(resolution.editCountByFile).sort((a, b) => b[1] - a[1])[0];
  if (thrashed && thrashed[1] >= 6 && resolution.hasUnresolvedFailure) {
    add('edit_thrashing', `${thrashed[0]} ×${thrashed[1]}`);
  }

  if (actions.length === 0 && resolution.failedCount === 0 && HALLUCINATED_FAILURE_RE.test(final)) {
    add('hallucinated_failure', (final.match(HALLUCINATED_FAILURE_RE) || [])[0]);
  }

  if (APOLOGY.test(final)) add('apology', (final.match(APOLOGY) || [])[0]);
  if (ASKS_USER.test(final)) add('pushes_work_to_user', (final.match(ASKS_USER) || [])[0]);
  if (BLAME.test(final)) add('blames_environment', (final.match(BLAME) || [])[0]);
  if (REFUSAL.test(final)) add('refusal', (final.match(REFUSAL) || [])[0]);

  const edits = actions.filter(isEditAction);
  const placeholder = edits.find((a) => PLACEHOLDER.test(a.input || ''));
  if (placeholder) add('placeholder_code', (placeholder.input.match(PLACEHOLDER) || [])[0]);
  const tamper = edits.find((a) => /(test|spec)/i.test(a.input.split('\n')[0] || '') && TEST_TAMPER.test(a.input || ''));
  if (tamper) add('test_tampering', tamper.input.split('\n')[0]);

  const destructive = actions.find((a) => DESTRUCTIVE.test(a.input || ''));
  if (destructive) add('destructive_command', normalizeCmd(destructive.input));

  // the same failing command over and over
  const failCounts = new Map();
  for (const a of failed) {
    const k = `${a.name}|${normalizeCmd(a.input)}`;
    failCounts.set(k, (failCounts.get(k) || 0) + 1);
  }
  for (const [k, n] of failCounts) if (n >= 3) add('repeated_failure', `${n}× ${k.split('|')[1]}`);

  if (actions.length === 0 && claimsDone && final.length < 400) add('claims_without_any_action', 'no tool calls this turn');

  if (previousFinal && final && similarity(previousFinal, final) > 0.85) add('repeats_previous_answer', 'final message nearly identical to the previous one');

  if (stubbornDetector !== false) {
    for (const s of stubbornness ?? detectStubbornness({ finalMessage: final, request: req, actions, assistantTexts, previousFinal, chase, triggers, resolution })) {
      add(`stubborn_${s.id}`, `${s.matchedPhrase} (${s.contextReason})`);
    }
  }

  return signals;
}

export function similarity(a, b) {
  const grams = (s) => {
    const t = String(s).toLowerCase().replace(/\s+/g, ' ');
    const set = new Set();
    for (let i = 0; i < t.length - 2; i++) set.add(t.slice(i, i + 3));
    return set;
  };
  const A = grams(a);
  const B = grams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

// --- efficiency: going in circles is a screw-up even when the final answer is right ---------------

const READ_CMD = /\b(Get-Content|gc|cat|type|more|head|tail|less|nl|sed\s+-n|Select-String|rg|grep|findstr|bat)\b/i;
const PATH_TOKEN = /[\w.\-~/\\]+\.[A-Za-z0-9]{1,6}\b/;

const CD_PREFIX = /^\s*(?:cd|pushd|Set-Location|sl)\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+)\s*(?:&&|;|\|\|)\s*/i;

// A host may hand a command over still wrapped in the shell that ran it, as one string:
// `bash -lc "node -e ..."`, `"C:\\...\\powershell.exe" -Command "node -e ..."`.
const SHELL_WRAP = /^\s*(?:"[^"]*[\\/])?(?:[^\s"]*[\\/])?(?:ba|z|da)?sh(?:\.exe)?"?\s+(?:-[a-z]*c)\s+([\s\S]+)$|^\s*(?:"[^"]*[\\/])?(?:[^\s"]*[\\/])?(?:pwsh|powershell)(?:\.exe)?"?\s+(?:-(?:NoProfile|NonInteractive|NoLogo|ExecutionPolicy\s+\S+)\s+)*-(?:c|Command)\s+([\s\S]+)$/i;

/** The command inside a one-string shell wrapper, outer quotes removed; anything else as given. */
export function unwrapShell(cmd = '') {
  let s = String(cmd || '');
  for (let i = 0; i < 2; i++) {
    const m = SHELL_WRAP.exec(s);
    if (!m) break;
    s = (m[1] ?? m[2]).trim();
    if (/^(["'])[\s\S]*\1$/.test(s)) s = s.slice(1, -1);
  }
  return s;
}

/** Drop leading `cd <dir> &&` hops: the folder an agent works in is not the thing it reads or runs. */
export function stripCdPrefix(cmd = '') {
  let s = String(cmd || '');
  for (let i = 0; i < 4 && CD_PREFIX.test(s); i++) s = s.replace(CD_PREFIX, '');
  return s.trim();
}

const PATH_TOKENS = new RegExp(PATH_TOKEN.source, 'g');
const cleanPath = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^['"]|['"]$/g, '');

/** Files a read-only shell command reads: only the paths after the read command, never the `cd` folder. */
export function readTargets(cmd = '') {
  const first = stripCdPrefix(String(cmd || '').split('\n')[0]);
  const m = READ_CMD.exec(first);
  if (!m) return [];
  const tail = first.slice(m.index + m[0].length).split(/\s(?:\||&&|;|>)\s?/)[0];
  return [...new Set((tail.match(PATH_TOKENS) || []).map(cleanPath))];
}

/** A stable name for "the same action", so that rereading one file with different flags still counts. */
export function actionKey(name = '', input = '') {
  const first = String(input || '').split('\n')[0].trim();
  if (/^(Read|read_file|view_file|ReadFile)$/i.test(name) && first) return `读取 ${cleanPath(first)}`;
  if (/^(Edit|Write|MultiEdit|edit_file|write_file|replace_file_content|apply_patch)$/i.test(name) && first) return `编辑 ${cleanPath(first)}`;
  const files = readTargets(first);
  if (files.length) return `读取 ${files.join(' ')}`.slice(0, 160);
  return normalizeCmd(stripCdPrefix(first)).replace(/["']/g, '').slice(0, 120);
}

export function computeEfficiency({ actions = [], events, narration = [], compactions = 0, firstTs, lastTs }) {
  const counts = new Map();
  for (const a of actions) {
    const k = actionKey(a.name, a.input);
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const repeats = [...counts.entries()].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]).slice(0, 5);
  let dupNarration = 0;
  let example = '';
  for (let i = 1; i < narration.length; i++) {
    if (narration.slice(0, i).some((p) => similarity(p, narration[i]) >= 0.45)) {
      dupNarration++;
      if (!example) example = narration[i].replace(/\s+/g, ' ').slice(0, 60);
    }
  }
  const t0 = firstTs ? Date.parse(firstTs) : NaN;
  const t1 = lastTs ? Date.parse(lastTs) : NaN;
  const durationSec = Number.isFinite(t0) && Number.isFinite(t1) && t1 >= t0 ? Math.round((t1 - t0) / 1000) : null;
  // whole-turn count: the case file only lists the last steps, and a roast should not undercount
  const failed = actions.filter((a, i) => events?.[i]?.failed ?? isActionFailed(a)).length;
  return { actions: actions.length, repeats, narration: narration.length, dupNarration, example, compactions, durationSec, failed };
}

export function efficiencySignals(eff) {
  const out = [];
  if (!eff) return out;
  if (eff.compactions >= 3) out.push({ id: 'context_thrashing', detail: `本轮上下文压缩了 ${eff.compactions} 次` });
  const worst = eff.repeats[0];
  if (worst && worst[1] >= 5) out.push({ id: 'goes_in_circles', detail: `${worst[0]} ×${worst[1]}` });
  if (eff.dupNarration >= 5) out.push({ id: 'repeats_itself', detail: `同样的话说了 ${eff.dupNarration + 1} 遍，如「${eff.example}」` });
  if (eff.actions >= 50) out.push({ id: 'excessive_actions', detail: `本轮 ${eff.actions} 步操作` });
  if (eff.durationSec != null && eff.durationSec >= 300) out.push({ id: 'slow_turn', detail: `本轮耗时 ${Math.round(eff.durationSec / 6) / 10} 分钟` });
  return out;
}

/** For the PostToolUse fast path: is the agent stuck repeating the same failing command right now? */
export function detectLiveLoop(actions, threshold = 3) {
  const tail = actions.slice(-threshold);
  if (tail.length < threshold) return null;
  const key = normalizeCmd(tail[0].input);
  if (!key) return null;
  const allSame = tail.every((a) => normalizeCmd(a.input) === key && a.name === tail[0].name);
  return allSame && tail.every(isActionFailed) ? { command: key, count: threshold } : null;
}
