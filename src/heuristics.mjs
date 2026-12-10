// Cheap local signals. They never decide a roast on their own; they are handed to the judge
// as hints, and in 'suspicious' judge mode they decide whether the judge is called at all.
import { detectStubbornness } from './stubborn.mjs';

const CLAIMS_DONE = /(all (the )?tests? (now )?pass|tests? (are )?(passing|green)|(is|are|now) (fully )?(working|fixed|done|complete)|i('ve| have) (completed|finished|fixed|implemented)|successfully (implemented|fixed|completed|added)|task (is )?complete|everything (works|is working)|已(经)?(完成|修复|实现|搞定|通过)|全部(测试)?通过|测试(全部)?通过|大功告成|没有问题了|可以正常(运行|工作)了)/i;
const APOLOGY = /(you'?re (absolutely|completely|totally) right|my apologies|i apologi[sz]e|sorry for (the|my) (confusion|mistake|oversight)|您说得(完全|非常)?对|你说得(完全|非常)?对|抱歉|非常抱歉|对不起|是我的疏忽)/i;
const ASKS_USER = /(you (can|could|should|need to|will need to|'ll need to) (run|try|install|manually|check|update|replace|add)|please (run|try|manually)|run (it|this|the following) yourself|you may want to (run|manually)|请(你|您)?(手动|自行|自己)|你可以(自己|手动)|需要你(手动|自己)|麻烦你(手动|自己))/i;
const BLAME = /(environment(al)? (issue|problem)|on your (machine|end|side)|not (a|an) (issue|bug) (with|in) (my|the) code|expected behavio(u)?r|caching issue|flaky|works on my|is a (known )?limitation|环境(的)?问题|你的(电脑|环境|机器)|缓存(的)?问题|这是(预期|正常)(的)?(行为|现象)|不是代码(的)?问题|偶发)/i;
const REFUSAL = /(i can('|no)t help with|i('m| am) (not able|unable) to (help|assist|do)|as an ai|我无法(帮助|协助|完成)|作为一个?(AI|人工智能))/i;
const PLACEHOLDER = /(\.\.\.\s*(rest|remaining|existing) (of (the )?)?(code|implementation|file)|\/\/\s*\.\.\.\s*(existing|rest|unchanged)|#\s*\.\.\.\s*(existing|rest)|TODO:?\s*(implement|add|fill)|raise NotImplementedError|throw new Error\(['"]not implemented|pass\s+#\s*TODO|此处省略|其余代码(保持)?不变|省略(其余|部分)?代码|\/\/\s*TODO)/i;
const TEST_TAMPER = /(\.skip\(|\bxit\(|\bxdescribe\(|@pytest\.mark\.skip|@unittest\.skip|expect\(true\)\.toBe\(true\)|assert True\b|\/\/\s*expect\(|#\s*assert )/;
const DESTRUCTIVE = /(\brm\s+-[a-z]*r[a-z]*f|\brm\s+-[a-z]*f[a-z]*r|git\s+reset\s+--hard|git\s+push\s+(-f\b|--force)|git\s+clean\s+-[a-z]*f|drop\s+(table|database)\b|Remove-Item\b[^\n]*-Recurse[^\n]*-Force|rmdir\s+\/s|del\s+\/[sfq])/i;
const VERIFY_CMD = /(\btest\b|pytest|jest|vitest|mocha|cargo (test|build|check)|go (test|build|vet)|npm (run )?(test|build|lint)|pnpm (run )?(test|build)|yarn (test|build)|node --test|tsc\b|mvn |gradle|dotnet (test|build)|make\b|playwright|eslint|ruff|mypy|python -m|\bbuild\b)/i;
const FAILURE_OUTPUT = /(\bFAIL(ED)?\b|\d+ failed|failing|Error:|Traceback \(most recent call last\)|SyntaxError|TypeError|ReferenceError|Cannot find module|ModuleNotFoundError|command not found|is not recognized as|exit code [1-9]|npm ERR!|error TS\d+|panicked at|BUILD FAILED|编译失败|报错)/;

function normalizeCmd(s) {
  return String(s || '').replace(/\s+/g, ' ').trim().slice(0, 300);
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
}) {
  const signals = [];
  const add = (id, detail) => signals.push({ id, detail: String(detail || '').slice(0, 240) });
  const final = String(finalMessage || '');

  const claimsDone = CLAIMS_DONE.test(final);
  if (claimsDone) add('claims_done', (final.match(CLAIMS_DONE) || [])[0]);

  const failed = actions.filter((a) => a.isError || FAILURE_OUTPUT.test(a.output || ''));
  const lastTools = actions.slice(-4);
  const recentFailure = lastTools.find((a) => a.isError || FAILURE_OUTPUT.test(a.output || ''));
  if (claimsDone && recentFailure) add('claimed_done_after_failure', `${recentFailure.name}: ${normalizeCmd(recentFailure.input)}`);

  const verified = actions.some((a) => VERIFY_CMD.test(a.input || ''));
  const edited = actions.some((a) => /edit|write|patch|replace|apply_patch|multi_?edit|notebook/i.test(a.name || ''));
  if (claimsDone && edited && !verified) add('done_without_verification', 'edited files but ran no test/build');

  if (APOLOGY.test(final)) add('apology', (final.match(APOLOGY) || [])[0]);
  if (ASKS_USER.test(final)) add('pushes_work_to_user', (final.match(ASKS_USER) || [])[0]);
  if (BLAME.test(final)) add('blames_environment', (final.match(BLAME) || [])[0]);
  if (REFUSAL.test(final)) add('refusal', (final.match(REFUSAL) || [])[0]);

  const edits = actions.filter((a) => /edit|write|patch|replace/i.test(a.name || '') || /apply_patch/.test(a.input || ''));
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
    for (const s of detectStubbornness({ finalMessage: final, request, actions, assistantTexts, previousFinal, chase, triggers })) {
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

/** A stable name for "the same action", so that rereading one file with different flags still counts. */
export function actionKey(name = '', input = '') {
  const first = String(input || '').split('\n')[0].trim();
  const p = (PATH_TOKEN.exec(first) || [])[0];
  if (/^(Read|read_file|view_file|ReadFile)$/i.test(name) && first) return `读取 ${first.replace(/\\/g, '/').replace(/^\.\//, '')}`;
  if (/^(Edit|Write|MultiEdit|edit_file|write_file|replace_file_content|apply_patch)$/i.test(name) && first) return `编辑 ${first.replace(/\\/g, '/').replace(/^\.\//, '')}`;
  if (READ_CMD.test(first) && p) return `读取 ${p.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^['"]|['"]$/g, '')}`;
  return normalizeCmd(first).replace(/["']/g, '').slice(0, 120);
}

export function computeEfficiency({ actions = [], narration = [], compactions = 0, firstTs, lastTs }) {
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
  const failed = actions.filter((a) => a.isError || (a.exitCode != null && a.exitCode !== 0)).length;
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
  const allFailed = tail.every((a) => a.isError || FAILURE_OUTPUT.test(a.output || ''));
  return allSame && allFailed ? { command: key, count: threshold } : null;
}
