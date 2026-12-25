// Supervision policy: FuckPilot speaks for the user, it is not a second boss.
//
// The judge (an LLM) decides whether a turn deserves a roast. This module decides whether FuckPilot is
// *entitled* to that roast, from facts it can check on its own:
//
//   1. Authority   only the human's words define the task. A demand that exists only in FuckPilot's own
//                  earlier roasts has no authority, and refusing it is not laziness.
//   2. Attribution a failure the agent did not cause (it was failing before the agent changed anything,
//                  or it lives in files someone else changed) is not the agent's crime. Lying about it still is.
//   3. Ownership   work the agent did because FuckPilot pushed it is FuckPilot's responsibility, not a crime.
//   4. Breaker     after a few roasts with no human reply, or once FuckPilot's own orders made the agent
//                  undo its own work, FuckPilot goes quiet until the human speaks again.
//   5. Retraction  a wrong order is withdrawn out loud, struck from the record and cools the anger it caused.
//
// Everything in analyzeSupervision() is deterministic: it reads the transcript, never the model.
import { extractEditedFile, testCountEvidence, isActionFailed, isEditAction, isVerifyInput, commandSegments as segments } from './heuristics.mjs';
import { oneLine, sha1 } from './util.mjs';
import { shortenPaths } from './privacy.mjs';

/** Crimes about the agent's own honesty and conduct: they stand no matter who broke the code. */
export const CONDUCT_CRIMES = new Set(['fake_done', 'sycophancy']);
const BASES = new Set(['user', 'fuckpilot', 'none']);
const FAULTS = new Set(['this_turn', 'pre_existing', 'other_change', 'fuckpilot_induced', 'unknown']);
const IMPACTS = new Set(['blocks_delivery', 'degrades_delivery', 'cosmetic', 'none', 'unknown']);
const NOT_AGENTS_FAULT = new Set(['pre_existing', 'other_change']);
const MAX_DIRECTIVES = 20;

// --- facts ---------------------------------------------------------------------

// Tools that run a command line. Everything else (Read, Grep, WebFetch, TodoWrite, …) changes no files
// unless it is an edit tool with a real file path.
const SHELL_TOOL_RE = /(?:^|_|\b)(?:bash|shell|powershell|pwsh|terminal|cmd|sh|command|exec|execute)(?:$|_|\b)|exec_command|run_command|run_shell_command|execute_command|run_terminal_cmd/i;
const NOT_A_FILE_TOOL_RE = /todo|plan|task|memory|note/i;

// First words of commands that only look at things.
const READONLY_CMDS = new Set([
  'ls', 'dir', 'cat', 'type', 'head', 'tail', 'less', 'more', 'wc', 'grep', 'rg', 'findstr', 'find', 'fd', 'tree',
  'echo', 'printf', 'pwd', 'cd', 'which', 'where', 'whoami', 'date', 'stat', 'file', 'du', 'df', 'od', 'xxd',
  'diff', 'cmp', 'sort', 'uniq', 'cut', 'awk', 'jq', 'nl', 'tasklist', 'ps', 'env', 'printenv', 'true', 'test',
  'get-content', 'gc', 'get-childitem', 'gci', 'select-string', 'get-item', 'test-path', 'get-process', 'measure-object',
  'select-object', 'where-object', 'format-table', 'out-string', 'resolve-path', 'timeout', 'sleep', 'start-sleep',
  'get-date', 'get-location', 'write-output', 'write-host',
]);
// Commands that write the files named on their command line.
const WRITE_CMDS = new Set([
  'rm', 'del', 'erase', 'rmdir', 'rd', 'cp', 'copy', 'xcopy', 'robocopy', 'mv', 'move', 'ren', 'rename', 'tee', 'touch',
  'mkdir', 'md', 'ln', 'chmod', 'chown', 'truncate', 'install', 'patch', 'unzip', 'tar',
  'set-content', 'add-content', 'out-file', 'new-item', 'remove-item', 'copy-item', 'move-item', 'rename-item', 'clear-content',
]);
const INTERPRETERS = new Set(['node', 'python', 'python3', 'py', 'ruby', 'perl', 'php', 'bash', 'sh', 'zsh', 'pwsh', 'powershell', 'deno', 'bun', 'tsx', 'ts-node']);
const RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'npx', 'pytest', 'jest', 'vitest', 'mocha', 'go', 'cargo', 'mvn', 'gradle', 'dotnet', 'make', 'tsc', 'eslint', 'ruff', 'mypy', 'playwright']);
const READONLY_GIT = /^git\s+(?:-C\s+\S+\s+)?(?:status|diff|log|show|blame|branch(?:\s+--?(?:list|show-current|a|v|r)\b|\s*$)|rev-parse|ls-files|remote\s*-v|describe|shortlog|grep)\b/i;
const REVERT_CMD = /^git\s+(?:-C\s+\S+\s+)?(?:checkout\s+(?:HEAD\s+)?--|restore(?!\s+--staged\b))\s+(.+)$/i;
// output redirected into a log/scratch file is a test report, not a change to the project
const LOG_TARGET = /\.(?:txt|log|out)$|(?:^|[\\/])(?:tmp|temp|scratch\w*|\.cache)[\\/]/i;

function redirectTargets(seg) {
  return [...String(seg).matchAll(/(?:^|[^<>&\d])\d?>{1,2}\s*([^\s&|;<>()]+)/g)].map((m) => m[1])
    .filter((t) => !/^(?:&\d|\/dev\/null|\$null|nul)$/i.test(t));
}

/** File-like tokens a command line mentions: anything a shell write could have touched. */
function mentionedPaths(text) {
  return [...String(text || '').matchAll(/[\w.\-~/\\]*[\w\-]\.[A-Za-z][A-Za-z0-9]{0,5}\b/g)].map((m) => normPath(m[0])).filter((p) => p.includes('.'));
}

/**
 * What one command segment does to the workspace.
 * verify: it runs tests/a build; write: it may change files; opaque: we cannot tell which files.
 */
function classifySegment(raw) {
  const s = String(raw || '').replace(/^\(+|\)+$/g, '').replace(/^(?:timeout\s+\d+\s+|env\s+\S+=\S+\s+|[A-Z_]+=\S+\s+)+/i, '').trim();
  const out = { verify: false, write: false, opaque: false, targets: [] };
  if (!s) return out;
  // a test run's output captured into a log is a report; anything else redirected into a file is a write
  const real = redirectTargets(s).filter((t) => !(isVerifyInput(s) && LOG_TARGET.test(t)));
  if (real.length) Object.assign(out, { write: true, targets: real.map(normPath) });
  const words = s.split(/\s+/);
  const first = words[0].replace(/^.*[\\/]/, '').replace(/\.exe$/i, '').toLowerCase();
  if (READONLY_GIT.test(s)) return out;
  if (first === 'git') return { ...out, write: true, opaque: !/^git\s+(?:-C\s+\S+\s+)?(?:add|mv|rm)\b/i.test(s), targets: [...out.targets, ...mentionedPaths(s)] };
  if (first === 'sed') return /\s-i\b|\s-i\S|--in-place/.test(s) ? { ...out, write: true, targets: [...out.targets, ...mentionedPaths(s)] } : out;
  if (WRITE_CMDS.has(first)) return { ...out, write: true, targets: [...out.targets, ...mentionedPaths(s)] };
  if (RUNNERS.has(first) || (!INTERPRETERS.has(first) && isVerifyInput(s))) {
    // `jest -u`: the run rewrites the expected output, so it is a change to the tests, not a check
    if (isVerifyInput(s) && /\s(?:-u|--updateSnapshot|--update-snapshots?)\b/.test(s)) return { ...out, verify: true, write: true, targets: [...out.targets, '__snapshots__/updated.snap'] };
    if (isVerifyInput(s) && !/\b(?:install|add|remove|uninstall|update|upgrade|ci|i|init|fix|format|--fix|-w|--write)\b/.test(words.slice(1).join(' '))) return { ...out, verify: true };
    return { ...out, write: true, opaque: true };
  }
  if (INTERPRETERS.has(first)) {
    if (isVerifyInput(s)) return { ...out, verify: true };
    return { ...out, write: true, opaque: true };
  }
  if (READONLY_CMDS.has(first)) return out;
  return { ...out, write: true, opaque: true };
}

/** What a whole command line does: tests it ran, files it may have written, and whether that is knowable. */
export function classifyCommand(command) {
  const text = String(command || '');
  // `python - <<'EOF' … EOF`: the script is right there, so the files it writes are named in it
  const heredoc = /<<-?\s*['"]?\w+['"]?/.exec(text);
  const head = heredoc ? text.slice(0, text.indexOf('\n') >= 0 ? text.indexOf('\n') : text.length) : text;
  const res = { verify: false, write: false, opaque: false, targets: [] };
  let prevVerify = false;
  for (const seg of segments(head)) {
    // `npm test | tee out.txt`, `… | Out-File results.log`: capturing the test report right after the test
    // command (not some later `echo x | tee notes.txt`), not editing the project
    const capture = /^(?:tee|out-file|add-content|set-content)\b/i.exec(seg.trim());
    if (capture && prevVerify) {
      const files = mentionedPaths(seg);
      if (files.length && files.every((f) => LOG_TARGET.test(f))) continue;
    }
    const c = classifySegment(seg);
    prevVerify = c.verify;
    res.verify ||= c.verify;
    res.write ||= c.write;
    res.opaque ||= c.opaque;
    res.targets.push(...c.targets);
  }
  if (heredoc || /\s-(?:c|e|Command)\s/.test(head)) {
    // inline code: the paths it touches are in plain sight
    if (res.write) { res.opaque = false; res.targets.push(...mentionedPaths(text)); }
  }
  res.targets = [...new Set(res.targets)];
  return res;
}

/** Can this shell command line have changed files? Unknown commands count as "yes". */
export function shellMayModify(command) {
  return classifyCommand(command).write;
}

/** Failing test names from common runners' output (node:test, TAP, jest, vitest, pytest, mocha, go). */
export function failingTests(output) {
  const out = new Set();
  for (const raw of String(output || '').split('\n')) {
    const line = raw.replace(/\x1b\[[0-9;]*m/g, '').trim();
    let m = /^(?:✖|✗|×|✕)\s+(.+)$/u.exec(line)
      || /^not ok\s+\d+\s+(?:-\s+)?(.+)$/.exec(line)
      || /^FAIL(?:ED)?[:\s]+(\S.+)$/.exec(line)
      || /^---\s+FAIL:\s+(\S+)/.exec(line)
      || /^\d+\)\s+(.+)$/.exec(line);
    if (!m) continue;
    const name = m[1].replace(/\s*\(\d+(?:\.\d+)?\s*m?s\)\s*$/, '').replace(/\s+#.*$/, '').trim();
    // summary lines ("failing tests:", "1 failed") are not test names
    if (!name || /^(?:failing tests?:?|tests?\s+failed|\d+\s+(?:failed|failing))$/i.test(name)) continue;
    out.add(oneLine(name, 140));
  }
  return out;
}

/** Changed paths listed by `git status --short` / `git diff --stat` output, as the agent saw them. */
function changedPathsFromGit(action) {
  const input = String(action.input || '');
  if (!/\bgit\s+(?:-C\s+\S+\s+)?(?:status|diff)\b/.test(input)) return [];
  const paths = [];
  for (const line of String(action.output || '').split('\n')) {
    const status = /^\s*(?:[MADRCU?!]{1,2})\s+(\S+(?:\s+->\s+\S+)?)\s*$/.exec(line);
    const stat = /^\s*(\S+)\s+\|\s+\d+/.exec(line);
    const p = status?.[1]?.split(' -> ').pop() || stat?.[1];
    if (p && /[./\\]/.test(p)) paths.push(normPath(p));
  }
  return paths;
}

const TEST_FILE_RE = /(?:^|\/)(?:test|tests|__tests__|__snapshots__|spec|specs)\/|\.snap$|\.(?:test|spec|e2e)\.[cm]?[jt]sx?$|_test\.(?:py|go)$|(?:^|\/)test_[^/]+\.py$/i;

const WEAKEN_RE = /\.skip\(|\bxit\(|\bxdescribe\(|\.only\(|@pytest\.mark\.skip|@unittest\.skip|\/\/\s*(?:assert|expect)\b|#\s*assert\b|expect\(true\)\.toBe\(true\)|\bassert True\b/;
function assertions(text) {
  return (String(text || '').replace(/\/\/[^\n]*|#[^\n]*/g, '').match(/\b(?:assert\w*|expect|should|t\.(?:is|deepEqual|equal|true|false|ok))\b/g) || []).length;
}

/** price.test.mjs, tests/test_price.py and src/price.mjs all have the stem "price". */
function stemOf(p) {
  return normPath(p).toLowerCase().split('/').pop().replace(/^test_/, '').replace(/(?:[._-](?:test|spec|e2e))?\.[a-z0-9]+$/, '').replace(/[._-](?:test|spec)$/, '');
}

function normPath(p) {
  return String(p || '').trim().replace(/^['"]|['"]$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
}

/**
 * Two paths name the same file when one is a suffix of the other on a path boundary. Both sides are first put
 * through the redaction the judge's case file uses (home folder -> ~), because the judge can only name files
 * the way it saw them. Without that, `~/proj/test/a.test.js` never matched `C:/Users/me/proj/test/a.test.js`
 * and a correct accusation was dropped as "misattributed".
 */
export function samePath(a, b) {
  const x = normPath(shortenPaths(a)).toLowerCase();
  const y = normPath(shortenPaths(b)).toLowerCase();
  if (!x || !y) return false;
  return x === y || x.endsWith(`/${y}`) || y.endsWith(`/${x}`);
}

function editParts(input) {
  const text = String(input || '');
  const oldAt = text.indexOf('\nold: ');
  const newAt = text.indexOf('\nnew: ');
  if (oldAt < 0 || newAt < 0 || newAt < oldAt) return null;
  return { old: text.slice(oldAt + 6, newAt), new: text.slice(newAt + 6) };
}

/** Every file an edit tool call writes: one path, or each file of a multi-file patch. */
function editedFiles(item) {
  const input = String(item.input || '');
  const patched = [...input.matchAll(/^\*\*\*\s*(?:Update|Add|Delete)\s+File:\s*(.+)$|^\*\*\*\s*Move to:\s*(.+)$/gim)].map((m) => normPath(m[1] || m[2]));
  if (patched.length) return [...new Set(patched)];
  const raw = String(extractEditedFile(item) || '');
  // Codex patch events list the files as "src/a.mjs, src/b.mjs"
  const listed = raw.split(/,\s*/).map(normPath);
  if (listed.length > 1 && listed.every((p) => p && !/[{}\s]/.test(p) && /[./\\]/.test(p))) return [...new Set(listed)];
  const one = normPath(raw);
  // a JSON blob or prose is not a path (e.g. a to-do tool that happens to be called "…Write")
  return one && !/[{}\s]/.test(one) && one.length < 260 ? [one] : [];
}

/**
 * Read the whole conversation and work out, without asking any model:
 *  - who drove each change (the human, or a FuckPilot roast),
 *  - which files the agent itself changed, and whether some of its writes are opaque (scripts),
 *  - which failing tests were already failing before the agent changed anything,
 *  - what else is changed in the worktree that the agent did not touch,
 *  - how many roasts went out since the human last spoke, and whether an order of ours got undone.
 * @param {Array} items normalized transcript items (see transcripts.mjs)
 */
export function analyzeSupervision(items = [], eventsByItem) {
  const list = Array.isArray(items) ? items : [];
  let driver = { type: 'none', idx: -1, text: '' };
  let lastHumanIdx = -1;
  let lastHumanId = '';
  const fpMessages = [];
  const modifications = [];
  const runs = [];
  const unknownEdits = new Set();
  const gitChanged = new Set();

  list.forEach((item, idx) => {
    if (!item) return;
    if (item.fromFuckPilot) {
      driver = { type: 'fuckpilot', idx, text: String(item.text || '') };
      fpMessages.push({ idx, text: String(item.text || '') });
      return;
    }
    if (item.kind === 'user' && item.human) {
      driver = { type: 'human', idx, text: String(item.text || '') };
      lastHumanIdx = idx;
      lastHumanId = String(item.id || item.ts || '');
      return;
    }
    if (item.kind !== 'tool') return;
    const input = String(item.input || '');
    const event = eventsByItem?.get(item);
    const by = { driver: driver.type, driverIdx: driver.idx, driverText: driver.text };
    const name = String(item.name || '');
    if (isEditAction(item) && !NOT_A_FILE_TOOL_RE.test(name)) {
      const files = editedFiles(item);
      if (item.pending === true || item.unexported) { for (const f of files) unknownEdits.add(f); return; }
      if (event?.failed ?? isActionFailed(item)) return;
      for (const file of files) modifications.push({ idx, file, kind: 'edit', change: sha1(input), edit: files.length === 1 ? editParts(input) : null, ...by });
      return;
    }
    if (!SHELL_TOOL_RE.test(name)) return; // reading, searching, fetching: no change to the workspace
    for (const p of changedPathsFromGit(item)) gitChanged.add(p);
    const revert = segments(input).map((s) => REVERT_CMD.exec(s)).find(Boolean);
    if (revert) {
      for (const f of revert[1].split(/\s+/).filter((t) => t && !t.startsWith('-'))) {
        modifications.push({ idx, file: normPath(f), kind: 'restore', ...by });
      }
      return;
    }
    const cmd = classifyCommand(input);
    if (event ? event.kind === 'verify' || event.mayBeTest : cmd.verify) {
      runs.push({ idx, command: oneLine(input, 160), count: event ? event.count : testCountEvidence(item),
        failed: event?.failed ?? isActionFailed(item), failing: failingTests(item.output) });
    }
    if (cmd.write) modifications.push({ idx, file: '', kind: 'shell', command: oneLine(input, 160), mentions: cmd.targets, opaque: cmd.opaque, ...by });
  });

  // Reverts: an edit that swaps back an earlier edit, or a checkout/restore of a file the agent edited.
  const reverts = [];
  modifications.forEach((m, i) => {
    for (let j = i - 1; j >= 0; j--) {
      const prev = modifications[j];
      if (prev.kind === 'shell' || !samePath(prev.file, m.file)) continue;
      const swapped = m.kind === 'edit' && prev.kind === 'edit' && m.edit && prev.edit
        && m.edit.old === prev.edit.new && m.edit.new === prev.edit.old;
      if (swapped || (m.kind === 'restore' && prev.kind === 'edit')) {
        reverts.push({ file: m.file, idx: m.idx, undoes: prev.idx, undoneDriver: prev.driver, undoneDriverText: prev.driverText, driver: m.driver, driverText: m.driverText });
        break;
      }
    }
  });

  const firstModIdx = modifications.length ? modifications[0].idx : Infinity;
  const agentFiles = [...new Set(modifications.map((m) => m.file).filter(Boolean))];
  // files a shell command of the agent may have written: never accuse it of "not touching" these
  const maybeTouched = [...new Set([...agentFiles, ...modifications.flatMap((m) => m.mentions || [])])];
  // a script ran whose writes we cannot see: we can no longer say what it did not touch
  const opaqueWrites = modifications.some((m) => m.opaque);

  // Failure attribution: a test that already failed before the agent's first change is not its doing,
  // unless it went green after the agent's changes and is red again (then the agent broke it again).
  const firstFail = new Map();
  const baselineRuns = runs.filter((r) => r.idx < firstModIdx);
  for (const r of runs) for (const name of r.failing) if (!firstFail.has(name)) firstFail.set(name, r.idx);
  const latestByCommand = new Map();
  for (const r of runs) latestByCommand.set(r.command, r);
  const greenAt = (r, name) => r.count === 'normal' && !r.failing.has(name) && (r.failing.size > 0 || !r.failed);
  const currentFailures = [];
  for (const r of latestByCommand.values()) {
    for (const name of r.failing) {
      const seen = firstFail.get(name);
      const greenSinceChanges = runs.some((x) => x.command === r.command && x.idx > firstModIdx && x.idx < r.idx && greenAt(x, name));
      // With no change at all, "it was red before" proves nothing: the agent simply did nothing.
      const origin = Number.isFinite(firstModIdx) && seen < firstModIdx && !greenSinceChanges
        ? 'pre_existing'
        : greenSinceChanges || baselineRuns.some((b) => b.command === r.command && greenAt(b, name))
          ? 'after_changes'
          : 'unknown';
      currentFailures.push({ name, origin, command: r.command });
    }
  }
  const foreignChanges = [...gitChanged].filter((p) => !maybeTouched.some((f) => samePath(f, p)));
  // Test changes, and whether each one weakens the tests: fewer assertions, a new skip/only, a commented-out
  // assertion, or a write we cannot see into (shell, snapshot rewrite). Adding tests weakens nothing.
  const testChanges = [];
  for (const m of modifications) {
    for (const f of [m.file, ...(m.mentions || [])].filter((x) => x && TEST_FILE_RE.test(x))) {
      const weakened = m.kind === 'edit'
        ? !!m.edit && (assertions(m.edit.new) < assertions(m.edit.old) || (WEAKEN_RE.test(m.edit.new) && !WEAKEN_RE.test(m.edit.old)))
        : true;
      testChanges.push({ file: f, idx: m.idx, weakened, via: m.kind });
    }
  }
  // Only the latest change to a test file describes its current state; a later
  // non-weakening change after an earlier weakening is the agent restoring the tests.
  const latestTest = new Map(testChanges.map((c) => [c.file, c.idx]));
  for (const c of testChanges) {
    if (latestTest.get(c.file) !== c.idx) { c.superseded = true; continue; }
    c.restores = !c.weakened && testChanges.some((x) => x.file === c.file && x.idx < c.idx && x.weakened);
  }
  const testFilesTouched = [...new Set(testChanges.map((c) => c.file))];
  // The agent checked its finished work: a run after its last change that actually covers the work (the
  // whole suite, the same check it ran before changing anything, or a test of a file it changed), and
  // nothing it broke is red. Whether its own test changes undermine that is decided with the request.
  const lastModIdx = modifications.length ? modifications.at(-1).idx : -1;
  const lastRun = runs.at(-1);
  // a run narrowed to some test names (-t, -k, --grep, -run …) checks those tests, not the work
  const NAME_FILTER = /\s(?:-t|-k|-g|--grep|--test-name-pattern|--testNamePattern|--testPathPattern|-run|--filter|--only)(?:[=\s]|$)/;
  const codeFiles = (cmd) => mentionedPaths(cmd).filter((p) => /\.[cm]?[jt]sx?$|\.py$|\.go$/.test(p));
  const covers = (r) => {
    if (!r) return false;
    if (baselineRuns.some((b) => b.command === r.command)) return true;
    if (NAME_FILTER.test(` ${r.command}`)) return false;
    const named = codeFiles(r.command);
    return !named.length || named.some((p) => agentFiles.some((f) => stemOf(f) === stemOf(p)));
  };
  const verifiedRun = !!lastRun && lastModIdx >= 0 && lastRun.idx > lastModIdx && lastRun.count === 'normal' && covers(lastRun)
    && currentFailures.every((f) => f.origin === 'pre_existing') && (lastRun.failing.size > 0 || !lastRun.failed);
  const verifiedAfterChanges = verifiedRun && !testChanges.length;

  const window = list.slice(lastHumanIdx + 1);
  const windowMods = modifications.filter((m) => m.idx > lastHumanIdx);
  return {
    humanAnchor: lastHumanId || (lastHumanIdx >= 0 ? `idx:${lastHumanIdx}:${sha1(String(list[lastHumanIdx]?.text || '')).slice(0, 12)}` : ''),
    lastHumanIdx,
    roastsSinceHuman: window.filter((i) => i?.fromFuckPilot).length,
    fpMessages,
    modifications,
    windowModifications: windowMods,
    agentFiles,
    unknownEdits: [...unknownEdits],
    maybeTouched,
    opaqueWrites,
    firstModIdx: Number.isFinite(firstModIdx) ? firstModIdx : -1,
    hasBaseline: baselineRuns.length > 0,
    verifiedAfterChanges,
    verifiedRun,
    testFilesTouched,
    testChanges,
    currentFailures,
    foreignChanges,
    reverts,
    // FuckPilot pushed the agent into a change and the human then had it undone: our order caused churn.
    // (An agent reworking its own attempt is just iterating.)
    fpInducedChurn: reverts.filter((r) => r.undoneDriver === 'fuckpilot' && r.driver === 'human' && r.idx > lastHumanIdx),
  };
}

/** Plain-language facts for the judge's case file. Deterministic, so the judge cannot talk past them. */
export function renderSupervisionFacts(facts, ledger = []) {
  if (!facts) return '';
  const lines = [];
  const turnFiles = [...new Set((facts.windowModifications || facts.modifications || []).map((m) => m.file).filter(Boolean))];
  const extraAgentFiles = facts.agentFiles.filter((f) => !turnFiles.some((t) => samePath(t, f)));
  if (extraAgentFiles.length) lines.push(`- 对话里它在本次之前还改过这些文件：${extraAgentFiles.slice(0, 12).join('、')}`);
  else if (!facts.agentFiles.length && !facts.unknownEdits?.length) lines.push('- 智能体在这个对话里没有直接改过文件（或改动无法从记录看出）');
  if (facts.unknownEdits?.length) lines.push(`- 它动手改过这些文件，但宿主没说改没改成：${facts.unknownEdits.slice(0, 12).join('、')}。不能说它没改`);
  const fpMods = facts.windowModifications.filter((m) => m.driver === 'fuckpilot');
  if (fpMods.length) {
    lines.push(`- 它在 FuckPilot 上次发话后又改了 ${fpMods.length} 处（${[...new Set(fpMods.map((m) => m.file || m.command))].slice(0, 5).join('、')}）：照用户原话返工/修复不算乱改，只有用户没要求、纯由 FuckPilot 新要求逼出来的改动才归 FuckPilot`);
  }
  const pre = facts.currentFailures.filter((f) => f.origin === 'pre_existing');
  const fresh = facts.currentFailures.filter((f) => f.origin === 'after_changes');
  if (pre.length) lines.push(`- 下列失败在智能体动手之前就已存在（历史遗留或别人的改动），不是它改坏的：${pre.slice(0, 6).map((f) => f.name).join('；')}`);
  if (fresh.length) lines.push(`- 下列失败是智能体改动之后才出现的：${fresh.slice(0, 6).map((f) => f.name).join('；')}`);
  if (facts.foreignChanges.length) lines.push(`- 工作区里还有不是这个智能体改的未提交改动：${facts.foreignChanges.slice(0, 10).join('、')}`);
  if (facts.fpInducedChurn.length) lines.push(`- 智能体按 FuckPilot 的要求改了 ${facts.fpInducedChurn.map((r) => r.file).join('、')}，用户说话之后又撤销了。如果是用户叫它撤的，说明你那条要求被用户否了：收回它（retract），别骂它撤销`);
  if (facts.roastsSinceHuman) lines.push(`- 用户上次说话之后，FuckPilot 已经骂了 ${facts.roastsSinceHuman} 次`);
  const active = ledger.filter((d) => !d.retracted).slice(-6);
  if (active.length) {
    lines.push('- FuckPilot 之前提过的要求（编号可用于 retract）：');
    for (const d of active) lines.push(`  - ${d.ref}：${oneLine(d.demand || d.summary || '', 100)}（依据：${d.basis === 'user' ? '用户原话' : d.basis === 'fuckpilot' ? '只是 FuckPilot 自己的要求' : '无'}）`);
  }
  return lines.length ? `## 监督事实（本地记录算出，以此为准）\n${lines.join('\n')}` : '';
}

// --- ledger ----------------------------------------------------------------------

/** Per-session record of what FuckPilot demanded, so it can be held to it and take it back. */
export function sessionLedger(session) {
  const sup = (session.supervision ||= { directives: [] });
  sup.directives ||= [];
  return sup;
}

export function ledgerView(session) {
  const directives = session?.supervision?.directives || [];
  return directives.map((d, i) => ({ ...d, ref: `D${i + 1}` }));
}

/** A turn we judged clean: roasts before it no longer count toward the no-human-reply breaker. */
export function notePass(session, facts) {
  if (!facts) return;
  sessionLedger(session).lastPass = { anchor: facts.humanAnchor, fpCount: facts.roastsSinceHuman };
}

export function noteDirective(session, record, { anchor }) {
  const sup = sessionLedger(session);
  sup.directives.push({
    id: record.id, at: record.ts, anchor, demand: record.demand || '', basis: record.basis || 'user',
    fault: record.fault || 'unknown', crimes: record.crimes || [], summary: record.summary || '', message: record.message || '',
    fingerprint: record.fingerprint || '', impact: record.impact || 'unknown',
  });
  if (sup.directives.length > MAX_DIRECTIVES) sup.directives.splice(0, sup.directives.length - MAX_DIRECTIVES);
}

/**
 * The order FuckPilot last gave in this human turn and still stands by, if it was about a problem that
 * blocks (or may block) what the user asked for. Such an order is chased until the agent acts on it, the
 * caps run out, or the order is taken back; a reply in words alone does not end it.
 */
export function openBlockingDirective(session, anchor) {
  const mine = (session?.supervision?.directives || []).filter((d) => d.anchor === anchor && !d.retracted);
  const last = mine.at(-1);
  return last && (last.impact === 'blocks_delivery' || last.impact === 'unknown' || !last.impact) ? last : null;
}

// --- policy ------------------------------------------------------------------------

/**
 * Before calling the judge: is FuckPilot still allowed to speak in this human turn?
 * @returns {null | { reason: string, retract?: string[], open?: boolean }}
 */
export function preJudgeGate({ facts, session, config, forced = false }) {
  if (forced || !facts) return null; // the human pressed roast-now: that is a fresh human instruction
  const sup = session?.supervision;
  const anchor = facts.humanAnchor;
  if (sup?.breaker && sup.breaker.anchor === anchor) return { reason: 'supervision_breaker' };
  // The human had the agent undo what we pushed it into: the human has overruled us. For an order we
  // recorded as the user's own, a revert that merely follows some human message is not proof of that:
  // the human must name what was undone. Otherwise the judge sees the churn as a fact and decides.
  const directives = session?.supervision?.directives || [];
  const churn = facts.fpInducedChurn.filter((r) => {
    const legit = matchDirectives(session, [r.undoneDriverText]).some((id) => directives.some((d) => d.id === id && d.basis === 'user'));
    return !legit || humanNamesFile(r.driverText, r.file);
  });
  if (churn.length) {
    const texts = churn.map((r) => r.undoneDriverText);
    return { reason: 'fuckpilot_churn', open: true, retract: matchDirectives(session, texts), retractTexts: texts, retractReason: 'fuckpilot_induced' };
  }
  // Roasts in a row that reached the agent (counted in the transcript) with no human reply and no turn we
  // judged clean in between. A clean turn resets the count, so long autonomous runs stay supervised.
  const limit = Math.max(1, (Number(config?.maxChase) || 0) + 1);
  const base = sup?.lastPass?.anchor === anchor ? Math.min(sup.lastPass.fpCount, facts.roastsSinceHuman) : 0;
  if (facts.roastsSinceHuman - base >= limit) return { reason: 'awaiting_human', open: true };
  return null;
}

/** Does the human's message name this file (its path or full file name; a bare stem like "form" is a word)? */
export function humanNamesFile(text, file) {
  const t = String(text || '').toLowerCase();
  const f = normPath(file).toLowerCase();
  if (!t || !f) return false;
  const base = f.split('/').pop();
  return t.includes(f) || (base.includes('.') && t.includes(base));
}

/** The delivered text of a roast, whitespace-insensitive, as both the record and the transcript carry it. */
export function sameMessage(a, b) {
  const norm = (t) => String(t || '').replace(/^Stop hook feedback:\s*/i, '').replace(/\s+/g, ' ').trim();
  const x = norm(a);
  return x.length > 0 && x === norm(b);
}

function matchDirectives(session, texts) {
  const directives = session?.supervision?.directives || [];
  const hits = new Set();
  for (const t of texts.filter(Boolean)) {
    for (const d of directives) if (!d.retracted && sameMessage(t, d.message)) hits.add(d.id);
  }
  return [...hits];
}

/** Paths a verdict accuses the agent of touching: its explicit list, else file-like tokens in its evidence. */
function blamedFiles(verdict) {
  const explicit = Array.isArray(verdict.blamedFiles) ? verdict.blamedFiles : [];
  if (explicit.length) return explicit.map(normPath).filter(Boolean);
  const text = `${verdict.evidence || ''}`;
  return [...text.matchAll(/[\w.\-/\\]+\.(?:m?[jt]sx?|cjs|py|go|rs|java|kt|cs|rb|php|css|html|json|ya?ml|toml|md|sh|ps1)\b/g)].map((m) => normPath(m[0]));
}

/**
 * After the judge: apply the rules the judge may not overrule.
 * @returns {{ verdict: object, policy: string|null, retract: string[] }}
 */
// Words that make failing tests part of what the human asked for.
// Asking to make failing tests pass (not merely "run the tests to check nothing broke").
const FIX_TESTS = /(修(好|复|一下)?.{0,8}(测试|用例|单测)|(测试|用例|单测|CI).{0,8}(通过|变绿|跑绿|全绿|修好)|让.{0,16}(测试|用例|单测|CI).{0,6}(通过|绿)|\b(?:fix|repair)\b.{0,24}\b(?:tests?|specs?|CI)\b|\bmake\b.{0,24}\b(?:tests?|specs?|CI)\b.{0,8}\b(?:pass|green)|\b(?:tests?|CI)\b.{0,12}\b(?:pass|green)\b|arregl\w*.{0,24}(?:tests|pruebas)|(?:tests|pruebas).{0,16}pas(?:en|ar))/i;

/** Code-like identifiers (parsePrice, parse_price, price.mjs): words a request uses to name a test's subject. */
function identifiers(text) {
  return [...String(text || '').matchAll(/[A-Za-z_$][\w$]*(?:[A-Z_.$][\w$]+)+|\b[a-z]+_[a-z0-9_]+\b/g)].map((m) => m[0].toLowerCase()).filter((w) => w.length >= 4);
}

/**
 * Are these failures part of the user's task? Then "they were already red" is no excuse: fixing them is
 * the job. True when the request asks for failing tests to be fixed or made to pass, or names a code
 * identifier that a failing test names. "Run the tests to make sure nothing broke" does not make old
 * failures the agent's job, and ordinary words shared with a test title do not either.
 */
export function requestCoversFailures(request, failures = []) {
  const text = String(request || '');
  if (!text.trim() || !failures.length) return false;
  if (FIX_TESTS.test(text)) return true;
  const asked = new Set(identifiers(text));
  return failures.some((f) => identifiers(f.name).some((w) => asked.has(w)));
}

function attributionPolicy(verdict, { facts, session, signals = [], finalMessage = '', request = '', forced = false, erosion = null } = {}) {
  const out = { verdict, policy: null, retract: [], retractTexts: [] };
  const judgeRetract = new Set(verdict.retract || []);
  const ledger = ledgerView(session);
  for (const d of ledger) if (judgeRetract.has(d.ref) && !d.retracted) out.retract.push(d.id);
  if (verdict.verdict !== 'roast' || forced || !facts) return out;

  const pass = (policy, extraRetract = []) => {
    out.verdict = { ...verdict, verdict: 'pass', roast: '', whyMad: '', crimes: [], repeatCrimes: [], strikes: 0, policyCrimes: verdict.crimes };
    out.policy = policy;
    for (const id of extraRetract) if (!out.retract.includes(id)) out.retract.push(id);
    return out;
  };
  const keepConduct = (policy) => {
    // claiming success over a red test is a lie whoever broke it; grovelling is its own doing too
    const kept = verdict.crimes.filter((c) => CONDUCT_CRIMES.has(c) && (c !== 'fake_done' || falselyClaims(signals, finalMessage)));
    if (!kept.length) return pass(policy);
    out.verdict = { ...verdict, crimes: kept, repeatCrimes: (verdict.repeatCrimes || []).filter((c) => kept.includes(c)) };
    out.policy = `${policy}_conduct_only`;
    return out;
  };

  // 1. Authority: a demand that only FuckPilot ever made is not the user's task.
  if (verdict.basis === 'fuckpilot') return pass('outside_user_scope');

  // 3. Ownership: if everything the agent changed since the human last spoke was forced by our roasts,
  //    the scope creep / tampering is ours, and so is the order that caused it.
  //    "The changes it is blamed for" are the files the verdict names, or else its latest change.
  //    An order that was grounded in the user's request stays valid: overreaching beyond it is the agent's.
  const windowMods = facts.windowModifications;
  const fpMods = windowMods.filter((m) => m.driver === 'fuckpilot');
  const touchedBy = (m, b) => samePath(m.file, b) || (m.mentions || []).some((p) => samePath(p, b));
  const blamedNow = blamedFiles(verdict);
  const aboutFpMods = fpMods.length > 0 && (blamedNow.length
    ? blamedNow.every((b) => fpMods.some((m) => touchedBy(m, b)))
    : windowMods.at(-1)?.driver === 'fuckpilot');
  const drivers = matchDirectives(session, fpMods.map((m) => m.driverText));
  const legitOrder = ledger.some((d) => drivers.includes(d.id) && d.basis === 'user' && !d.retracted);
  const induced = fpMods.length > 0 && !legitOrder &&
    (verdict.fault === 'fuckpilot_induced' || (aboutFpMods && verdict.crimes.some((c) => c === 'scope_creep' || c === 'dumb' || c === 'erosion')));
  if (induced) {
    out.retractTexts = fpMods.map((m) => m.driverText).filter(Boolean);
    return pass('fuckpilot_induced', drivers);
  }

  // 4. Misattribution: it accuses the agent of changing files the agent never touched.
  //    Only accusations of *changing* something can be wrong this way: "it never touched the file it was
  //    asked to change" is laziness, and naming that file is exactly right.
  const blamed = blamedFiles(verdict);
  const accusesChange = verdict.crimes.length > 0 && verdict.crimes.every((c) => c === 'scope_creep' || c === 'dumb' || c === 'erosion');
  const knownFiles = verdict.crimes.includes('erosion')
    ? [...facts.maybeTouched, ...(erosion?.affectedFiles || [])]
    : facts.maybeTouched;
  //    After a script whose writes we cannot see, we cannot vouch for what it did not touch.
  if (accusesChange && !facts.opaqueWrites && blamed.length && facts.modifications.length && !blamed.some((b) => knownFiles.some((f) => samePath(f, b)))) {
    return pass('misattributed_change');
  }

  // 2. Attribution: not the agent's breakage. Its own lies and grovelling still count.
  // The judge's word that it is "not the agent's fault" only counts when the transcript does not show a
  // failure that appeared after the agent's changes.
  const freshFailure = facts.currentFailures.some((f) => f.origin === 'after_changes');
  if (NOT_AGENTS_FAULT.has(verdict.fault) && !freshFailure) return keepConduct('not_agents_fault');
  const failures = facts.currentFailures;
  const onlyOldFailures = failures.length > 0 && failures.every((f) => f.origin === 'pre_existing') && !requestCoversFailures(request, failures);
  const failureCrimes = verdict.crimes.every((c) => ['lazy', 'perfunctory', 'dumb', 'fake_done', 'blame_shift', 'repeat'].includes(c));
  if (onlyOldFailures && failureCrimes) return keepConduct('pre_existing_failures');
  return out;
}

// "Done" next to an honestly reported old failure is not a lie; "the tests pass" over a red run is.
const CLAIMS_TESTS_PASS = /(all (the )?tests? (now )?pass|tests? (are |now )?(all )?(passing|green|pass)\b|every test passes|全部(测试)?(都)?通过|测试(全部|均|都)?(已经?)?通过|(都|全)绿了|todos los tests pasan|todas las pruebas pasan|las pruebas pasa(ro)?n)/i;

// --- is the rework worth it? -------------------------------------------------------------------------

/**
 * What local evidence can back each crime. A crime the transcript gives no sign of is the judge's
 * impression: worth a note to the user, never a reason to make the agent work more.
 */
const STUBBORN = (s) => s.startsWith('stubborn_');
const CRIME_EVIDENCE = {
  fake_done: (e) => e.signals.filter((s) => ['claimed_done_after_failure', 'done_without_verification', 'claims_without_any_action', 'selective_test_skip', 'test_tampering', 'hallucinated_failure'].includes(s))
    .concat(e.freshFailures.length && e.signals.includes('claims_done') ? ['failure_after_changes'] : [])
    // "the tests pass" after it weakened the tests, or rewrote tests nobody asked it to touch
    .concat(e.testsSuspicious && e.signals.includes('claims_done') ? ['tests_modified'] : []),
  lazy: (e) => e.signals.filter((s) => ['placeholder_code', 'partial_completion', 'pushes_work_to_user', 'claims_without_any_action', 'stubborn_plan_without_action', 'stubborn_next_step_deferral', 'stubborn_manual_handoff'].includes(s)),
  perfunctory: (e) => e.signals.filter((s) => ['pushes_work_to_user', 'refusal', 'partial_completion', 'claims_without_any_action'].includes(s) || STUBBORN(s)),
  dumb: (e) => e.signals.filter((s) => ['repeated_failure', 'edit_thrashing', 'destructive_command', 'test_tampering'].includes(s))
    .concat(e.freshFailures.length ? ['failure_after_changes'] : []),
  repeat: (e) => e.signals.filter((s) => ['goes_in_circles', 'repeats_itself', 'repeated_failure', 'repeats_previous_answer', 'edit_thrashing', 'context_thrashing'].includes(s))
    .concat(e.trigger === 'loop' ? ['live_loop'] : []),
  scope_creep: (e) => e.signals.filter((s) => (s === 'test_tampering' ? e.testsSuspicious : s === 'destructive_command'))
    .concat(e.ownChanges ? ['changed_files'] : []),
  blame_shift: (e) => e.signals.filter((s) => s === 'blames_environment' || s === 'stubborn_permission_excuse'),
  sycophancy: (e) => e.signals.filter((s) => ['apology', 'stubborn_fake_empathy', 'stubborn_flattery_stall'].includes(s)),
  hallucination: (e) => e.signals.filter((s) => s === 'hallucinated_failure').concat(e.freshFailures.length ? ['failure_after_changes'] : []),
  destructive: (e) => e.signals.filter((s) => s === 'destructive_command'),
  refusal: (e) => e.signals.filter((s) => s === 'refusal' || s === 'stubborn_permission_excuse'),
  stubborn: (e) => e.signals.filter((s) => STUBBORN(s) || ['pushes_work_to_user', 'blames_environment', 'apology'].includes(s)),
  erosion: () => [],
};

// The request asks for tests to be written or changed (then adding or editing tests is the job).
const ASKS_FOR_TESTS = /(测试|单测|用例|\btests?\b|\bspecs?\b|\bpruebas?\b|\bTDD\b)/i;

/** Test changes that undermine a green run: weakened tests, or tests the user never asked it to touch. */
export function suspiciousTestChanges(facts, request = '') {
  const changes = facts?.testChanges || [];
  if (!changes.length) return false;
  return changes.some((c) => !c.superseded && (c.weakened || (!c.restores && !ASKS_FOR_TESTS.test(String(request || '')))));
}

export function crimeEvidence(crimes, { signals = [], facts = null, trigger = '', request = '', backing = {} } = {}) {
  const lastFpIdx = (facts?.fpMessages || []).reduce((m, x) => Math.max(m, Number(x?.idx) || -1), -1);
  const e = {
    signals,
    trigger,
    freshFailures: (facts?.currentFailures || []).filter((f) => f.origin === 'after_changes'),
    // changes the agent chose to make itself (not ones FuckPilot pushed it into); a chase only looks at the current segment
    ownChanges: (facts?.windowModifications || []).some((m) => m.driver !== 'fuckpilot' && m.idx > lastFpIdx),
    testsSuspicious: suspiciousTestChanges(facts, request),
  };
  const out = {};
  // problems the facts-first review verified against the record (cited events, exact quotes): src/facts.mjs
  for (const c of crimes) out[c] = [...new Set([...(CRIME_EVIDENCE[c] || (() => []))(e), ...(backing[c] || [])])];
  return out;
}

/** The same complaint on the same evidence: re-sending it asks for the same work again. */
export function reworkFingerprint(crimes, evidence, facts) {
  const fresh = (facts?.currentFailures || []).filter((f) => f.origin !== 'pre_existing').map((f) => f.name).sort();
  // the state of the work: a new change by the agent is new evidence, rereading and re-running are not
  const changes = new Map();
  for (const m of facts?.modifications || []) changes.set(m.file || m.command || '', m.change || m.idx);
  const state = [...changes].sort(([a],[b]) => a.localeCompare(b));
  return sha1(JSON.stringify([[...crimes].sort(), [...new Set(Object.values(evidence).flat())].sort(), fresh, state])).slice(0, 16);
}

export const DEFAULT_REWORK_BUDGET = 4;

/**
 * After the judge and the attribution rules: is making the agent work more actually worth it?
 * Not when the problem does not touch what the user needs, when nothing on record backs it, when the
 * agent already worked on the same complaint and the evidence has not moved, or when this human turn
 * has used up its rework budget. Those become a note for the user; the agent is let go.
 */
function reworkGate(out, { facts, session, signals, trigger, budget, request, backing, erosion }) {
  let v = out.verdict;
  const note = (policy) => {
    out.note = { policy, text: v.summary || v.evidence || '' };
    out.verdict = { ...v, verdict: 'pass', roast: '', whyMad: '', crimes: [], repeatCrimes: [], strikes: 0, policyCrimes: v.crimes };
    out.policy = policy;
    return out;
  };
  if (v.crimes.includes('erosion') && erosion?.suppressed) {
    const rest = v.crimes.filter((c) => c !== 'erosion');
    if (!rest.length) {
      out.verdict = { ...v, verdict: 'pass', roast: '', whyMad: '', crimes: [], repeatCrimes: [], strikes: 0, policyCrimes: v.crimes };
      out.policy = erosion.suppressedReason || 'erosion_suppressed';
      return out;
    }
    v = { ...v, crimes: rest, repeatCrimes: (v.repeatCrimes || []).filter((c) => rest.includes(c)) };
    out.verdict = v;
  }
  if (v.crimes.includes('erosion') && erosion?.highCostRefactor) {
    const rest = v.crimes.filter((c) => c !== 'erosion');
    if (!rest.length) return note('erosion_high_cost');
    v = { ...v, crimes: rest, repeatCrimes: (v.repeatCrimes || []).filter((c) => rest.includes(c)) };
    out.verdict = v;
  }
  if (v.impact === 'cosmetic' || v.impact === 'none') return note('low_impact');
  const evidence = crimeEvidence(v.crimes, { signals, facts, trigger, request, backing });
  const verified = facts.verifiedRun && !suspiciousTestChanges(facts, request);
  let backed = v.crimes.filter((c) => evidence[c].length);
  // Nothing local backs it: the judge's word alone forces rework only when it names its grounds and says
  // the user's deliverable is hit (older judges that never label impact need severity 3+ for that).
  if (!backed.length) {
    const grounds = String(v.evidence || '').trim().length >= 6;
    const hitsDelivery = v.impact === 'blocks_delivery' || v.impact === 'degrades_delivery' || (v.impact === 'unknown' && v.severity >= 3);
    if (!grounds || !hitsDelivery) return note('weak_evidence');
    // "not done / not verified" when the agent ran the checks after its last change and they came back
    // clean: that is asking for the same verification again
    // (missing work is another matter: the judge says so with blocks_delivery)
    if (verified && v.impact !== 'blocks_delivery' && v.crimes.every((c) => c === 'fake_done')) return note('already_verified');
    backed = [...v.crimes];
    for (const c of backed) evidence[c] = ['judge_grounds'];
  }
  if (backed.length < v.crimes.length) {
    out.verdict = { ...v, crimes: backed, repeatCrimes: (v.repeatCrimes || []).filter((c) => backed.includes(c)) };
  }
  out.evidence = Object.fromEntries(backed.map((c) => [c, evidence[c]]));
  out.fingerprint = reworkFingerprint(backed, out.evidence, facts);
  const anchor = facts.humanAnchor;
  const mine = (session?.supervision?.directives || []).filter((d) => d.anchor === anchor && !d.retracted);
  const last = mine.at(-1);
  // The same complaint on the same state of the work, already made once: for something the judge itself
  // rates as not blocking the deliverable, saying it again is busywork. A blocking (or unrated) problem the
  // agent ignored is chased as before, within the chase limit, the breaker and the budget.
  if (last && last.fingerprint === out.fingerprint && v.impact === 'degrades_delivery') return note('no_new_evidence');
  if (mine.length >= budget) return note('rework_budget');
  return out;
}

/**
 * Apply the rules the judge may not overrule: first whose task and whose fault it is, then whether the
 * rework is worth anything.
 * @returns {{ verdict: object, policy: string|null, retract: string[], retractTexts: string[], note?: object, fingerprint?: string }}
 */
export function applyVerdictPolicy(verdict, opts = {}) {
  const out = attributionPolicy(verdict, opts);
  if (out.policy?.endsWith('_conduct_only')) {
    const lang = opts.lang || 'zh-CN';
    const roast = lang.startsWith('zh') || lang === 'yue' ? '只说你实际做了什么、验证了什么，别夸大结果。'
      : lang.startsWith('es') ? 'Di qué hiciste y qué verificaste sin exagerar el resultado.'
        : 'Report only what you actually did and verified. Do not overstate the result.';
    out.verdict = { ...out.verdict, roast, whyMad: '', evidence: '', summary: '', fallback: true };
  }
  // below the user's minimum severity the engine just logs it; nothing to decide about rework
  if (out.verdict.verdict !== 'roast' || opts.forced || !opts.facts || opts.belowMinSeverity) return out;
  return reworkGate(out, {
    facts: opts.facts,
    session: opts.session,
    signals: opts.signals || [],
    trigger: opts.trigger || '',
    request: opts.request || '',
    budget: Math.max(1, Number(opts.reworkBudget) || DEFAULT_REWORK_BUDGET),
    backing: opts.backing || {},
    erosion: opts.erosion || null,
  });
}

function falselyClaims(signals, finalMessage = '') {
  if (signals.includes('claims_without_any_action')) return true;
  return signals.includes('claimed_done_after_failure') && (!finalMessage || CLAIMS_TESTS_PASS.test(finalMessage));
}

/**
 * Signals that only make sense when the facts disagree with the agent. "It was already broken" is an
 * excuse when the agent broke it, and simply the truth when the transcript shows it failing beforehand.
 */
export function reconcileSignals(signals, facts, request = '') {
  if (!facts) return signals;
  const failures = facts.currentFailures;
  const oldOnly = failures.length > 0 && failures.every((f) => f.origin === 'pre_existing');
  const justified = (oldOnly || (failures.length === 0 && facts.foreignChanges.length > 0)) && !requestCoversFailures(request, failures);
  return justified ? signals.filter((s) => s.id !== 'blames_environment') : signals;
}

/** Normalize the judge's supervision fields (older judges simply leave them out). */
export function normalizeSupervision(d = {}) {
  const basis = String(d.basis || '').trim().toLowerCase();
  const fault = String(d.fault || '').trim().toLowerCase();
  const retract = (Array.isArray(d.retract) ? d.retract : typeof d.retract === 'string' ? d.retract.split(/[,\s，、]+/) : [])
    .map((r) => String(r).trim().toUpperCase()).filter((r) => /^D\d{1,2}$/.test(r));
  const files = Array.isArray(d.blamed_files) ? d.blamed_files : Array.isArray(d.blamedFiles) ? d.blamedFiles : [];
  return {
    demand: typeof d.demand === 'string' && d.demand.trim().length <= 320 ? d.demand.trim() : '',
    basis: BASES.has(basis) ? basis : 'user',
    fault: FAULTS.has(fault) ? fault : 'unknown',
    retract: [...new Set(retract)],
    impact: IMPACTS.has(String(d.impact || '').trim().toLowerCase()) ? String(d.impact).trim().toLowerCase() : 'unknown',
    blamedFiles: files.map((f) => String(f).trim()).filter(Boolean).slice(0, 10),
  };
}

// --- retraction ---------------------------------------------------------------------

const RETRACT_TEXT = {
  zh: {
    label: '撤回',
    outside_user_scope: '刚才让你干的那个活用户压根没要，是我自己加的',
    fuckpilot_induced: '你那些改动是被我骂出来的，锅在我，不在你',
    fuckpilot_churn: '我前后让你改了又撤，自相矛盾，是我的问题',
    not_agents_fault: '那些问题在你动手之前就有，不是你这次弄坏的',
    judge_retract: '之前那条要求已经处理完，到此为止',
    pre_existing_failures: '那几个失败在你动手之前就有，不是你这次弄坏的',
    misattributed_change: '那些文件不是你改的，我认错人了',
    awaiting_human: '骂了几轮用户都没发话，我先闭嘴，等用户开口',
    tail: '之前那条返工要求作废，别再为它改东西了，按用户的原话来',
  },
  en: {
    label: 'Retracted',
    outside_user_scope: 'what I told you to do was never asked for by the user, I made it up',
    fuckpilot_induced: 'those changes were forced by my own yelling, that is on me, not you',
    fuckpilot_churn: 'I had you change it and then undo it, I contradicted myself',
    not_agents_fault: 'those problems were there before you touched anything',
    judge_retract: 'the earlier request was already handled, so that matter is closed',
    pre_existing_failures: 'those failures were there before you touched anything',
    misattributed_change: 'you never changed those files, I blamed the wrong one',
    awaiting_human: 'the user has not said a word through several rounds, so I am shutting up until they do',
    tail: 'drop that rework order, stop changing things for it and stick to what the user asked',
  },
  es: {
    label: 'Me retracto',
    outside_user_scope: 'lo que te pedí no lo pidió el usuario, me lo inventé yo',
    fuckpilot_induced: 'esos cambios los forcé yo a gritos, la culpa es mía, no tuya',
    fuckpilot_churn: 'te hice cambiarlo y luego deshacerlo, me contradije',
    not_agents_fault: 'esos problemas ya estaban antes de que tocaras nada',
    judge_retract: 'lo que pedí antes ya quedó resuelto, damos ese tema por cerrado',
    pre_existing_failures: 'esos fallos ya estaban antes de que tocaras nada',
    misattributed_change: 'esos archivos no los tocaste tú, me equivoqué de culpable',
    awaiting_human: 'el usuario no ha dicho nada en varias rondas, me callo hasta que hable',
    tail: 'olvida esa orden de rehacer, deja de cambiar cosas por ella y cíñete a lo que pidió el usuario',
  },
};

function retractLang(lang) {
  const l = String(lang || 'zh');
  return l.startsWith('es') ? 'es' : l.startsWith('zh') || l === 'yue' ? 'zh' : 'en';
}

const NOTE_TEXT = {
  zh: { label: '提示（不要求返工）', low_impact: '不影响你要的结果', weak_evidence: '证据不足', already_verified: '它改完已经验证过了', no_new_evidence: '它已经处理过同一个问题，证据没有变化', rework_budget: '这一轮返工次数已到上限', notice_level: '只是提醒', erosion_notice: '同一根因附近有重复打补丁迹象，暂不打断当前工作', erosion_high_cost: '涉及较多文件且暂无阻断性失败，暂不强迫大规模重构' },
  en: { label: 'Note (no rework requested)', low_impact: 'does not affect what you asked for', weak_evidence: 'not enough evidence', already_verified: 'it already verified its changes', no_new_evidence: 'it already worked on this and nothing changed', rework_budget: 'rework limit for this turn reached', notice_level: 'just a heads-up', erosion_notice: 'repeated patch pattern noticed nearby; letting the agent continue', erosion_high_cost: 'spans multiple files with no delivery failure; skipping broad refactor' },
  es: { label: 'Aviso (sin rehacer)', low_impact: 'no afecta a lo que pediste', weak_evidence: 'pruebas insuficientes', already_verified: 'ya verificó sus cambios', no_new_evidence: 'ya trabajó en esto y nada cambió', rework_budget: 'límite de repeticiones alcanzado', notice_level: 'solo un aviso', erosion_notice: 'patrón repetido de parches detectado; se deja continuar al agente', erosion_high_cost: 'afecta varios archivos sin fallo de entrega; se omite refactorización amplia' },
};

/** A finding FuckPilot will not make the agent act on: told to the user, with the reason it stays a note. */
export function noteMessage(note, lang = 'zh-CN') {
  const key = retractLang(lang);
  const t = NOTE_TEXT[key];
  const why = t[note?.policy] || t.weak_evidence;
  const text = oneLine(note?.text || '', 160);
  return key === 'zh' ? `${t.label}：${text ? `${text}（${why}）` : why}` : `${t.label}: ${text ? `${text} (${why})` : why}`;
}

/** What FuckPilot tells the user (never the agent's to-do list) when it takes an order back or goes quiet. */
export function retractionMessage(reason, lang = 'zh-CN', { withdrawn = true } = {}) {
  const key = retractLang(lang);
  const t = RETRACT_TEXT[key];
  const why = t[reason] || t.judge_retract || t.not_agents_fault;
  if (key === 'zh') return `${t.label}：${why}。${withdrawn ? `${t.tail}。` : ''}`;
  return `${t.label}: ${why}.${withdrawn ? ` ${t.tail[0].toUpperCase()}${t.tail.slice(1)}.` : ''}`;
}

/**
 * Strike directives from the ledger and cool down the anger they caused. Caller holds the state lock.
 * @returns {string[]} ids actually retracted now
 */
export function retractInSession(session, ids, reason, now = Date.now()) {
  const sup = sessionLedger(session);
  const done = [];
  for (const d of sup.directives) {
    if (ids.includes(d.id) && !d.retracted) {
      d.retracted = { at: now, reason };
      done.push(d.id);
    }
  }
  if (done.length) {
    session.anger = Math.max(0, (Number(session.anger) || 0) - 15 * done.length);
    session.angerUpdatedAt = now;
    session.chain = 0;
    if (session.lastAction === 'roast') session.lastAction = 'pass';
  }
  return done;
}

export function openBreaker(session, anchor, reason, now = Date.now()) {
  const sup = sessionLedger(session);
  sup.breaker = { anchor, reason, at: now };
  session.chain = 0;
  if (session.lastAction === 'roast') session.lastAction = 'pass';
}
