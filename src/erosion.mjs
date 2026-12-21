import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { readJSONRecoverable, writeJSONAtomic, sha1, newId, oneLine } from './util.mjs';
import { withLock } from './store.mjs';
import { scrub, optedOut } from './privacy.mjs';
import { extractEditedFile, isActionFailed, isEditAction } from './heuristics.mjs';
import { failingTests, samePath, suspiciousTestChanges } from './supervisor.mjs';

export const EROSION_KINDS = ['patch_pileup', 'flawed_design_lockin', 'feature_neutering', 'logic_fragmentation', 'regression_loop', 'over_engineering'];
export const EROSION_KIND_LABELS = {
  patch_pileup: { zh: '打补丁式修补', en: 'Patch pileup', es: 'Parches acumulados' },
  flawed_design_lockin: { zh: '固守错误设计', en: 'Flawed design lock-in', es: 'Aferrarse a un diseño erróneo' },
  feature_neutering: { zh: '功能阉割式修复', en: 'Feature neutering', es: 'Recorte de funcionalidad' },
  logic_fragmentation: { zh: '同构逻辑碎片化', en: 'Logic fragmentation', es: 'Lógica fragmentada' },
  regression_loop: { zh: '拆东墙补西墙回归循环', en: 'Regression ping-pong', es: 'Bucle de regresiones' },
  over_engineering: { zh: '局部需求过度工程化', en: 'Over-engineering', es: 'Sobreingeniería' },
};

const KIND_PRIORITY = ['regression_loop', 'feature_neutering', 'flawed_design_lockin', 'patch_pileup', 'logic_fragmentation', 'over_engineering'];
const NON_EXEMPT_KINDS = new Set(['feature_neutering', 'regression_loop']);
const ACTIVE_STATUSES = new Set(['open', 'candidate_cleanup', 'accepted_temp']);
const CAPS = { staleMs: 20000, deadPidMs: 100, ttlMs: 14 * 86400e3, workspaces: 24, issues: 15, changes: 12, seen: 400, blocks: 60 };
const REGRESSION_WINDOW_MS = 24 * 3600e3;

const TEST_FILE_RE = /(?:^|[\\/])(?:test|tests|__tests__|__snapshots__|spec|specs)[\\/]|\.snap$|\.(?:test|spec|e2e)\.[cm]?[jt]sx?$|_test\.(?:py|go|rb)$|(?:^|[\\/])test_[\w-]+\.py$/i;
const DOC_OR_ASSET_RE = /\.(?:md|txt|lock|svg|png|jpg|jpeg|gif|ico|woff2?|ya?ml|toml)$/i;
const OS_PLATFORM_RE = /\b(?:process\.platform|os\.platform|os\.type|platform\s*===|win32|darwin|linux|freebsd)\b/i;
const LOCALE_TABLE_RE = /\b(?:zh-CN|zh-TW|en-US|es-ES|es-419|fr-FR|de-DE|ja-JP|ko-KR|pt-BR|yue|locales?|i18n|translations?|langMap)\b|^\s*['"]?(?:zh|en|es|ja|ko|fr|de|ru|pt)(?:-[A-Z0-9]+)?['"]?\s*:/i;
const TRIVIAL_NULL_GUARD_RE = /\bif\s*\(\s*!?\s*(?:\w+(?:\.\w+)?\s*(?:===?|!==?)\s*(?:null|undefined)|typeof\s+\w+\s*(?:===?|!==?)|(?:Array\.isArray|Number\.is(?:Finite|NaN|Integer))\([^)]+\)|!\s*(?:err|error|res|data|input|str|arr|list|items?|file|cwd|text|value|val|id|key)\b)\s*\)\s*(?:return\b|throw\b|continue\b)/i;
const EXCLUSION_KW_RE = /\b(?:excludes?|skip(?:ped)?|ignore[ds]?|bypass(?:ed)?|except|whitelist|blacklist|allowlist|blocklist|notAllowed|disabledFor|specialCase)\b|data-(?:no-[\w-]+|skip[\w-]*|ignore[\w-]*)|no-transition|:not\(/i;
const EXCLUSION_CLAUSE_RE = /:not\(|(?:\.matches|\.closest|\.classList\.contains)\([^)]*\)|data-(?:no-[\w-]+|skip[\w-]*|ignore[\w-]*)|no-transition|\b(?:excludes?|skip(?:ped)?|ignore[ds]?|bypass(?:ed)?|except|whitelist|blacklist|allowlist|blocklist|notAllowed|disabledFor|specialCase)\b/gi;
const DOM_SELECTOR_CLAUSE_RE = /^(?:\.matches|\.closest|\.classList\.contains)\(/i;
const LITERAL_EARLY_GUARD_RE = /^\s*if\s*\([^)]*(?:===?|!==?)\s*['"`][^'"`\n]+['"`][^)]*\)\s*(?:\{\s*)?(?:return(?:\s+(?:null|undefined|false|true))?;?|continue;?)\s*\}?\s*$/;
const ANY_EARLY_GUARD_RE = /\bif\s*\(.+\)\s*(?:\{\s*)?(?:return\b|continue\b|throw\b)/;
const DATA_ENTRY_RE = /^\s*(?:['"][\w.-]+['"]|[A-Z0-9_]+|[a-z]\w*)\s*:\s*(?:['"`][^'"`\n]*['"`]|true|false|\d+),?\s*$/;

const DISABLE_VERBS_RE = /(禁用|停用|关闭|关掉|去掉|移除|删除|取消|下线|注释掉|跳过|\b(?:disable|turn off|switch off|remove|delete|drop|mute|comment out|deactivate|suppress|desactivar|deshabilitar|quitar|eliminar|apagar)\b)/gi;
const DISABLE_NEG_RE = /(?:不要|别|不能|不许|严禁|勿|切勿|\bdon'?t\b|\bdo not\b|\bnever\b|\bno\b|\bwithout\b)\s*$/i;
const DEAD_CODE_REQ_RE = /\b(?:dead\s*code|unused\b|obsolete|deprecated)\b|清理.{0,8}(?:死代码|无用|多余|冗余)|死代码|无用代码/i;
const ARCH_BROAD_RE = /(重构|架构|框架|插件|扩展点|抽象|拆分模块|解耦|脚手架|目录结构|重设计|重写整个|\b(?:refactor|architect(?:ure)?|framework|plugin|extensib|abstract(?:ion)?|decouple|redesign|rewrite|scaffold|modularize|dependenc(?:y|ies)|package\.json|refactorizar|arquitectura|marco|complemento|desacoplar)\b)/gi;
const ARCH_NEG_RE = /(?:不要|别|不用|禁止|无需|\bdon'?t\b|\bdo not\b|\bavoid\b|\bno\b|\bwithout\b)\s*$/i;
const SMALL_LOCAL_RE = /(修复|修一下|改一下|加个按钮|文案|样式|颜色|图标|提示|对齐|小改|一行|\b(?:fix|tweak|button|label|text|typo|color|style|css|align|small|minor|simple|quick|bug)\b)/i;
const MULTI_FEATURE_RE = /\b(?:dark\s*mode|light\s*mode|oauth\d*|sso|authentication|authorization|login\s+(?:flow|system|support)|i18n|internationalization|localization|multi-?(?:tenant|file|page|step|provider)|subsystems?|integrations?|migrations?|dashboards?|workflows?|pipelines?|support\s+(?:for|to)\b)\b|新增.{0,12}(?:功能|模块|页面|支持|登录|认证|主题|模式)|支持.{0,10}(?:暗黑|深色|多语言|登录|认证)|(?:暗黑|深色)模式|集成|接入|迁移/i;
const OVER_ENG_NAME_RE = /(?:Factory|Strategy|Manager|Registry|Facade|Orchestrator|Coordinator|Provider|Wrapper)\b/;
const NOOP_BODY_RE = /^(?:\{\s*\}|\(\)\s*=>\s*\{\s*\}|return(?:\s+(?:null|undefined|false|true|void 0))?;?|pass|noop|\{\s*return(?:\s+(?:null|undefined|false|true))?;?\s*\})$/;
const NAME_FILTER_RE = /\s(?:-t|-k|-g|--grep|--test-name-pattern|--testNamePattern|--testPathPattern|-run|--filter|--only)(?:[=\s]|$)/;
const BROAD_RUNNER_RE = /^(?:(?:cross-env|env)\s+)?(?:[A-Z_][A-Z0-9_]*=\S+\s+)*(?:npx\s+)?(?:(?:npm|pnpm|yarn)(?:\.cmd)?\s+(?:run\s+)?test|node\s+--test|pytest|vitest(?:\s+run)?|jest)\b/i;
const TEST_ARG_PATH_RE = /(?:^|[\\/])(?:test|tests|__tests__|spec|specs)(?:[\\/]|$)|\.(?:[cm]?[jt]sx?|py|go|rb|php|rs)\b|[\\/]/i;
const DEP_SECTIONS = new Set(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']);
const ASKS_EXCLUSIONS_RE = /(要不要|是否|需要|要不|还要|顺便|也把).{0,24}(排除|跳过|忽略|绕开|加上例外|屏蔽|禁用|去掉).{0,20}(按钮|导航|语言|切换|菜单|页面|组件|元素|项|吗|[?？])|\b(?:should|shall|would you like me to|want me to|do you want me to)\b.{0,30}\b(?:exclude|skip|ignore|exempt|bypass|whitelist|blacklist)\b.{0,30}(?:other|more|additional|as well|too|buttons?|toggles?|nav|items?|elements?)|¿(?:quieres|deseas|prefieres) que (?:también )?(?:excluya|omita|ignore)/i;
const REJECTS_TEMP_RE = /(?:不要|别|停止|不再|禁止|不许|别再|不要再|不要用|别用).{0,16}(?:临时|绕过|打补丁|权宜|凑合|绕开|hack|workaround|兜底)|\b(?:no more|stop|don'?t|do not|never|avoid|quit|drop)\b.{0,20}\b(?:workarounds?|hacks?|hacking around|temp(?:orary)?\s*(?:fix|patch|solution|workaround)|band-?aid|quick\s*fix)\b|\b(?:no más|basta de|deja de|no uses|sin)\b.{0,20}\b(?:parches?|apaños?|soluciones? temporales?|rodear)\b/i;
const POSSIBLE_TEMP_RE = /(?:先临时|先这样|先绕过|暂时|临时方案|临时处理|权宜|先凑合|临时修|先兜底|先屏蔽|先顶一下)|\b(?:for now|temporar(?:y|ily)|quick\s*(?:fix|workaround)|temp\s*(?:fix|workaround)|keep this workaround|accept(?:ed)?\s*(?:this\s*)?workaround|leave\s*(?:the\s*)?workaround)\b|\b(?:por ahora|temporal(?:mente)?|soluci[oó]n temporal|apaño temporal)\b/i;

const normPath = (p) => String(p || '').trim().replace(/^['"]|['"]$/g, '').replace(/\\/g, '/').replace(/^\.\//, '');
const rank = (l) => ({ none: 0, notice: 1, check: 2, rework: 3 }[l] ?? 0);
const maxLv = (...ls) => ls.reduce((a, b) => (rank(b) > rank(a) ? b : a), 'none');
export const asksMoreExclusions = (finalMessage) => ASKS_EXCLUSIONS_RE.test(String(finalMessage || ''));
export const extractTempContextHint = (text) => (REJECTS_TEMP_RE.test(String(text || '')) ? 'rejects_temp' : POSSIBLE_TEMP_RE.test(String(text || '')) ? 'possible_temp' : 'none');

function toRelFile(file, cwd = '') {
  const f = normPath(file);
  if (!f || !cwd) return f;
  const absCwd = normPath(path.resolve(String(cwd)));
  const absFile = path.isAbsolute(file) ? normPath(path.resolve(String(file))) : '';
  const cmp = (x) => (process.platform === 'win32' ? x.toLowerCase() : x);
  return absFile && cmp(absFile).startsWith(cmp(absCwd) + '/') ? absFile.slice(absCwd.length + 1) : f;
}

function readGitHead(startDir) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 40; i++) {
    const dotGit = path.join(dir, '.git');
    try {
      const st = fs.statSync(dotGit);
      let gitDir = st.isDirectory() ? dotGit : null;
      if (!gitDir && st.isFile()) {
        const m = /^gitdir:\s*(.+)$/im.exec(fs.readFileSync(dotGit, 'utf8'));
        if (m) gitDir = path.resolve(dir, m[1].trim());
      }
      if (gitDir) {
        const head = fs.readFileSync(path.join(gitDir, 'HEAD'), 'utf8').trim();
        const ref = /^ref:\s*(.+)$/i.exec(head);
        return ref ? ref[1].trim().replace(/^refs\/heads\//, '') : head || 'HEAD';
      }
    } catch {}
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return 'nogit';
}

export function resolveWorkspaceScope(cwd) {
  if (!cwd) return { workspaceKey: '', canonicalCwd: '', branchOrHead: 'nogit' };
  const resolved = path.resolve(String(cwd));
  let real = resolved;
  try { real = fs.realpathSync.native ? fs.realpathSync.native(resolved) : fs.realpathSync(resolved); } catch {}
  const clean = real.replace(/\\/g, '/').replace(/\/+$/, '');
  const canonicalCwd = process.platform === 'win32' ? clean.toLowerCase() : clean;
  const branchOrHead = readGitHead(resolved);
  return { workspaceKey: sha1(`${canonicalCwd}|${branchOrHead}`), canonicalCwd, branchOrHead };
}

export const withErosionLock = (fn) => withLock(fn, fpPaths().erosionLock);

export function readErosionStore() {
  const raw = readJSONRecoverable(fpPaths().erosion, null);
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? { version: 1, workspaces: raw.workspaces && typeof raw.workspaces === 'object' ? raw.workspaces : {} }
    : { version: 1, workspaces: {} };
}

function pruneStore(store, now = Date.now()) {
  const cutoff = now - CAPS.ttlMs, workspaces = store.workspaces || {};
  for (const [wk, ws] of Object.entries(workspaces)) {
    if (!ws || typeof ws !== 'object' || (ws.updatedAt && ws.updatedAt < cutoff)) { delete workspaces[wk]; continue; }
    for (const [ad, b] of Object.entries(ws.adapters || {})) {
      if (!b || typeof b !== 'object') { delete ws.adapters[ad]; continue; }
      b.seenEvents = (Array.isArray(b.seenEvents) ? b.seenEvents : []).filter((e) => !e?.at || e.at >= cutoff).slice(-CAPS.seen);
      b.recentBlocks = (Array.isArray(b.recentBlocks) ? b.recentBlocks : []).filter((x) => !x?.at || x.at >= cutoff).slice(-CAPS.blocks);
      b.testHistory = b.testHistory && typeof b.testHistory === 'object' ? b.testHistory : {};
      for (const [tn, rec] of Object.entries(b.testHistory)) if (!rec || (rec.lastAt && rec.lastAt < cutoff)) delete b.testHistory[tn];
      const fresh = (Array.isArray(b.issues) ? b.issues : []).filter((it) => it && (!it.updatedAt || it.updatedAt >= cutoff));
      fresh.sort((x, y) => (ACTIVE_STATUSES.has(y.status) ? 1 : 0) - (ACTIVE_STATUSES.has(x.status) ? 1 : 0) || (y.updatedAt || 0) - (x.updatedAt || 0));
      b.issues = fresh.slice(0, CAPS.issues).map((it) => ({
        ...it, changes: (it.changes || []).slice(-CAPS.changes), workarounds: (it.workarounds || []).slice(-CAPS.changes),
        recurrences: (it.recurrences || []).slice(-CAPS.changes), regressions: (it.regressions || []).slice(-CAPS.changes),
      }));
    }
  }
  const keys = Object.keys(workspaces).sort((a, b) => (workspaces[a]?.updatedAt || 0) - (workspaces[b]?.updatedAt || 0));
  while (keys.length > CAPS.workspaces) delete workspaces[keys.shift()];
  return store;
}

export function updateErosionStore(mutator, now = Date.now()) {
  return withErosionLock(() => {
    const store = readErosionStore(), res = mutator(store);
    pruneStore(store, now);
    writeJSONAtomic(fpPaths().erosion, store);
    return res;
  });
}

function diffLines(oldText, newText) {
  const a = oldText ? String(oldText).split('\n') : [], b = newText ? String(newText).split('\n') : [];
  let s = 0, ea = a.length - 1, eb = b.length - 1;
  while (s < a.length && s < b.length && a[s] === b[s]) s++;
  while (ea >= s && eb >= s && a[ea] === b[eb]) { ea--; eb--; }
  const sa = a.slice(s, ea + 1), sb = b.slice(s, eb + 1);
  const bag = (from, to) => {
    const m = new Map();
    for (const l of from) m.set(l, (m.get(l) || 0) + 1);
    return to.filter((l) => { const n = m.get(l) || 0; return n > 0 ? (m.set(l, n - 1), false) : true; });
  };
  return { addedLines: bag(sa, sb), removedLines: bag(sb, sa) };
}

function parseHunks(action, cwd = '') {
  const input = String(action?.input || '');
  if (/\*\*\*\s*(?:Update|Add|Delete)\s+File:/im.test(input)) {
    const hunks = [];
    let cur = null;
    for (const line of input.split('\n')) {
      const hdr = /^\*\*\*\s*(Update|Add|Delete)\s+File:\s*(.+)$/i.exec(line);
      if (hdr) { cur = { file: toRelFile(hdr[2], cwd), addedLines: [], removedLines: [], contextLines: [], isNewFile: /^add$/i.test(hdr[1]), oldText: '', newText: '' }; hunks.push(cur); continue; }
      if (!cur) continue;
      if (/^\+(?!\+\+)/.test(line)) { const text = line.slice(1); cur.addedLines.push(text); cur.contextLines.push({ text, added: true }); }
      else if (/^-(?!--)/.test(line)) cur.removedLines.push(line.slice(1));
      else if (!/^@@|^\*\*\*/.test(line)) cur.contextLines.push({ text: line.startsWith(' ') ? line.slice(1) : line, added: false });
    }
    for (const h of hunks) { h.oldText = h.removedLines.join('\n'); h.newText = h.addedLines.join('\n'); }
    return hunks.filter((h) => h.file);
  }
  const file = toRelFile(extractEditedFile(action), cwd);
  if (!file) return [];
  const oldIdx = input.indexOf('\nold: '), newIdx = input.indexOf('\nnew: ', Math.max(0, oldIdx));
  if (oldIdx >= 0 && newIdx > oldIdx) {
    const oldText = input.slice(oldIdx + 6, newIdx), newText = input.slice(newIdx + 6);
    const diff = diffLines(oldText, newText);
    const addedSet = new Map();
    for (const l of diff.addedLines) addedSet.set(l, (addedSet.get(l) || 0) + 1);
    const contextLines = newText.split('\n').map((text) => {
      const n = addedSet.get(text) || 0;
      return n > 0 ? (addedSet.set(text, n - 1), { text, added: true }) : { text, added: false };
    });
    return [{ file, oldText, newText, isNewFile: false, contextLines, ...diff }];
  }
  const contentIdx = input.indexOf('\ncontent: ');
  if (contentIdx >= 0) {
    const newText = input.slice(contentIdx + 10);
    const addedLines = newText.split('\n');
    return [{ file, oldText: '', newText, isNewFile: true, addedLines, removedLines: [], contextLines: addedLines.map((text) => ({ text, added: true })) }];
  }
  const adds = input.split('\n').filter((l) => /^\+(?!\+\+)/.test(l)).map((l) => l.slice(1));
  const dels = input.split('\n').filter((l) => /^-(?!--)/.test(l)).map((l) => l.slice(1));
  return adds.length || dels.length ? [{ file, oldText: dels.join('\n'), newText: adds.join('\n'), isNewFile: false, addedLines: adds, removedLines: dels, contextLines: adds.map((text) => ({ text, added: true })) }] : [];
}

const isDiscountedLine = (l) => {
  const t = String(l || '').trim();
  return !t || /^(?:\/\/|#|\/\*|\*(?:\s+(?!\{)|$|\/))/.test(t) || OS_PLATFORM_RE.test(t) || LOCALE_TABLE_RE.test(t)
    || /^\s*except(?:\s+[A-Za-z_][\w.]*(?:\s+as\s+\w+)?|\s*\([^)]+\))?\s*:/.test(t)
    || (DATA_ENTRY_RE.test(t) && !EXCLUSION_KW_RE.test(t)) || (TRIVIAL_NULL_GUARD_RE.test(t) && !EXCLUSION_KW_RE.test(t));
};

const LITERAL_COMPARISON_RE = /(?:===?|!==?)\s*['"`][^'"`\n]+['"`]/;
const EARLY_EXIT_RE = /\b(?:continue|throw)\b|\breturn(?:\s+(?:null|undefined|false|true))?\s*(?:;|$)/;
function literalGuardExit(lines, idx) {
  const line = String(lines[idx] || '');
  if (!/\bif\s*\(/.test(line) || !LITERAL_COMPARISON_RE.test(line)) return false;
  if (EARLY_EXIT_RE.test(line)) return true;
  return /\)\s*(?:\{\s*)?$/.test(line.trim()) && EARLY_EXIT_RE.test(String(lines[idx + 1] || ''));
}

function lineHasGuardExit(lines, idx) {
  const cur = String(lines[idx] || '');
  if (/\b(?:return|continue|throw)\b|!/.test(cur)) return true;
  if (!/\bif\s*\(/.test(cur) && !/^\s*(?:el\.|\|\||&&)/.test(cur.trim())) return false;
  for (let j = idx; j < Math.min(lines.length, idx + 5); j++) {
    const t = String(lines[j] || '').trim();
    if (j > idx && /^\s*(?:return\b|continue\b|throw\b)/.test(t)) return true;
    if (/\)\s*(?:\{\s*)?(?:return\b|continue\b|throw\b)/.test(t)) return true;
    if (j >= idx && /\)\s*\{/.test(t)) {
      if (/^\s*(?:return\b|continue\b|throw\b)/.test(String(lines[j + 1] || ''))) return true;
    }
  }
  return false;
}

function countLineExclusionClauses(lines, idx) {
  const line = String(lines[idx] || '');
  if (isDiscountedLine(line)) return 0;
  const guardExit = lineHasGuardExit(lines, idx);
  const parts = line.split('||');
  let total = 0;
  let hasExplicitExcl = false;
  for (const part of parts) {
    EXCLUSION_CLAUSE_RE.lastIndex = 0;
    let partHits = 0;
    for (let m; (m = EXCLUSION_CLAUSE_RE.exec(part));) {
      if (DOM_SELECTOR_CLAUSE_RE.test(m[0]) && !guardExit) continue;
      partHits++;
      hasExplicitExcl = true;
    }
    total += partHits;
  }
  if (hasExplicitExcl && parts.length > 1 && /\bif\s*\(|\b(?:return|continue|throw)\b/.test(line)) {
    for (let p = 1; p < parts.length; p++) {
      EXCLUSION_CLAUSE_RE.lastIndex = 0;
      const matches = [...parts[p].matchAll(EXCLUSION_CLAUSE_RE)].filter((m) => !DOM_SELECTOR_CLAUSE_RE.test(m[0]) || guardExit);
      if (matches.length === 0 && /(?:===?|!==?|\.)/.test(parts[p])) total++;
    }
  }
  if (total > 0) return total;
  if (literalGuardExit(lines, idx)) return 1;
  return 0;
}

const isAnyGuardLine = (l) => !isDiscountedLine(l) && (EXCLUSION_KW_RE.test(l) || ANY_EARLY_GUARD_RE.test(l) || LITERAL_EARLY_GUARD_RE.test(l));

function countExclusionGuards(lines) {
  let n = 0;
  for (let i = 0; i < lines.length; i++) n += countLineExclusionClauses(lines, i);
  return n;
}

function unnegatedMatch(text, re) {
  const s = String(text || '');
  re.lastIndex = 0;
  for (let m; (m = re.exec(s));) {
    if (!(re === ARCH_BROAD_RE ? ARCH_NEG_RE : DISABLE_NEG_RE).test(s.slice(Math.max(0, m.index - 18), m.index))) return true;
  }
  return false;
}
const requestAllowsDisable = (req = '') => unnegatedMatch(req, DISABLE_VERBS_RE);
const requestAuthorizesRefactor = (req = '') => unnegatedMatch(req, ARCH_BROAD_RE);
const isSmallLocalRequest = (req = '') => {
  const s = String(req || '').trim();
  return !!s && !requestAuthorizesRefactor(s) && !MULTI_FEATURE_RE.test(s)
    && (SMALL_LOCAL_RE.test(s) || (/^(?:fix|修|改|调|加个|把)/i.test(s) && s.length <= 60));
};

function stripMultiLineGuards(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(?:else\s+)?if\s*\(/.test(lines[i])) {
      let depth = 0, opened = false, end = -1;
      for (let j = i; j < Math.min(lines.length, i + 10); j++) {
        for (const ch of lines[j]) {
          if (ch === '{') { depth++; opened = true; }
          else if (ch === '}') depth--;
        }
        if (opened && depth <= 0) { end = j; break; }
      }
      if (end > i) {
        const inner = lines.slice(i + 1, end).map((x) => x.trim()).filter((x) => x && x !== '{' && x !== '}');
        if (inner.length <= 6 && inner.length > 0 && /^\s*(?:return\b|continue\b|throw\b)/.test(inner.at(-1)) && !inner.some((x) => /\bfunction\b|\bclass\b/.test(x))) {
          i = end;
          continue;
        }
      }
    }
    out.push(lines[i]);
  }
  return out;
}

function isWholeDeclarationDeletion(removedLines) {
  const lines = removedLines.filter((l) => l.trim() && !/^\s*(?:\/\/|#|\/\*|\*)/.test(l));
  if (!lines.length) return false;
  const first = lines[0].trim();
  if (/^(?:async\s+)?def\s+\w+\s*\(/.test(first)) return true;
  if (!/^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\b|class\b|(?:const|let|var)\s+[A-Za-z_$][\w$]*\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>)/.test(first)) return false;
  let depth = 0, opened = false;
  for (const l of lines) {
    for (const ch of l) {
      if (ch === '{') { depth++; opened = true; }
      else if (ch === '}') depth--;
    }
  }
  return opened && depth === 0 && /\}\s*;?\s*$/.test(lines.at(-1).trim());
}

function isDisabledLogic(hunk, request) {
  if (TEST_FILE_RE.test(hunk.file) || DOC_OR_ASSET_RE.test(hunk.file) || requestAllowsDisable(request)) {
    return { definiteNeuter: false, pureDeletion: false, addedHelperLines: 0 };
  }
  const { removedLines, addedLines, oldText, newText } = hunk;
  const keepLogic = (l) => { const t = l.trim(); return t && !/^(?:\/\/|#|\/\*|\*(?:\s+(?!\{)|$|\/)|[{}()[\];]+)$/.test(t); };
  const meaningfulRemoved = stripMultiLineGuards(removedLines).filter((l) => keepLogic(l) && !isAnyGuardLine(l));
  const meaningfulAdded = addedLines.filter(keepLogic);
  const addedHelperLines = meaningfulAdded.filter((l) => !isAnyGuardLine(l)).length;
  const addedCode = addedLines.filter((l) => !/^\s*(?:\/\/|#|\/\*|\*(?:\s+(?!\{)|$|\/))/.test(l)).join('\n');

  let definiteNeuter = false;
  if (/\bif\s*\(\s*(?:false|0)\s*\)/.test(addedCode) && !/\bif\s*\(\s*(?:false|0)\s*\)/.test(oldText)) definiteNeuter = true;
  if (/(?:^|\n)[^\n]*\b(?:enabled|active|animate|animation|transitions?)\s*[:=]\s*true\b/i.test(oldText) && /(?:^|\n)[^\n]*\b(?:enabled|active|animate|animation|transitions?)\s*[:=]\s*false\b/i.test(newText)) definiteNeuter = true;
  if (/(?:transition|animation)\s*:\s*none(?:\s*!important)?\b/i.test(addedCode) && !/(?:transition|animation)\s*:\s*none(?:\s*!important)?\b/i.test(oldText)) definiteNeuter = true;

  const removedJoined = meaningfulRemoved.join(' ').trim();
  const addedJoined = meaningfulAdded.join(' ').trim();
  const nonTrivialRemoved = meaningfulRemoved.length >= 1 && !NOOP_BODY_RE.test(removedJoined) && (meaningfulRemoved.length >= 2 || /[()=.]/.test(removedJoined));
  if (nonTrivialRemoved && meaningfulAdded.length > 0 && NOOP_BODY_RE.test(addedJoined)) definiteNeuter = true;
  if (nonTrivialRemoved && meaningfulAdded.length === 0 && addedLines.some((l) => /^\s*(?:\/\/|#|\*(?:\s+(?!\{)|\/))/.test(l) && /[();={}]/.test(l) && l.replace(/^\s*(?:\/\/|#|\/\*|\*)/, '').trim().length >= 6)) {
    definiteNeuter = true;
  }

  const pureDeletion = !definiteNeuter && meaningfulRemoved.length >= 2 && meaningfulAdded.length === 0
    && !DEAD_CODE_REQ_RE.test(request) && !isWholeDeclarationDeletion(removedLines);
  return { definiteNeuter, pureDeletion, addedHelperLines };
}

function shingleHashes(normText) {
  const set = new Set();
  for (let i = 0; i <= normText.length - 3 && set.size < 128; i++) {
    let h = 0x811c9dc5;
    for (let k = 0; k < 3; k++) { h ^= normText.charCodeAt(i + k); h = Math.imul(h, 0x01000193) >>> 0; }
    set.add(h);
  }
  return [...set].sort((a, b) => a - b);
}

function sortedJaccard(a, b) {
  if (!a.length || !b.length) return 0;
  let i = 0, j = 0, inter = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { inter++; i++; j++; } else if (a[i] < b[j]) i++; else j++;
  }
  return inter / (a.length + b.length - inter);
}

const BOILERPLATE_LINE_RE = /^(?:\}?\s*(?:try|finally)\s*\{?|\}?\s*catch\s*(?:\([^)]*\))?\s*\{?|return(?:\s+(?:null|undefined|false|true|0|''|""|\w+))?;?|break;?|continue;?|throw\s+\w+;?|(?:const|let|var)\s+\w+\s*=\s*(?:null|undefined|false|true|0|''|""|\[\]|\{\}|\w+(?:\.\w+)?);?)$/;

function extractAddedBlocks(addedLines, file) {
  if (TEST_FILE_RE.test(file) || DOC_OR_ASSET_RE.test(file)) return [];
  const clean = addedLines.map((l) => l.replace(/\/\/[^\n]*$|#[^\n]*$/, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 4 && !/^[{}()[\];]+$/.test(l) && !/^(?:import|export)\s/.test(l) && !LOCALE_TABLE_RE.test(l) && !DATA_ENTRY_RE.test(l) && !TRIVIAL_NULL_GUARD_RE.test(l) && !BOILERPLATE_LINE_RE.test(l));
  const out = [];
  for (let i = 0; i <= clean.length - 3 && out.length < 4; i += 3) {
    const slice = clean.slice(i, Math.min(clean.length, i + 5)), joined = slice.join('\n');
    if (slice.length >= 3 && (slice.length >= 4 || joined.length >= 80) && joined.length >= 60) {
      out.push({ file, hashes: shingleHashes(joined.toLowerCase()), lines: slice.length });
    }
  }
  return out;
}

function isPackageDepAdded(hunk) {
  const lines = hunk.contextLines?.length
    ? hunk.contextLines
    : hunk.addedLines.map((text) => ({ text, added: true }));
  const stack = [];
  let pendingKey = null;
  let expectingKey = true;
  let sawColon = false;
  const pkgRe = /^[@a-z0-9_.-]+(?:\/[a-z0-9_.-]+)?$/i;
  const verRe = /^(?:\^|~|>=?|<=?|\d|\*|latest|workspace:)/i;
  for (const { text, added } of lines) {
    const line = String(text || '');
    let inStr = false, esc = false, curStr = '';
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (esc) { esc = false; if (inStr) curStr += ch; continue; }
      if (ch === '\\' && inStr) { esc = true; continue; }
      if (ch === '"') {
        if (!inStr) { inStr = true; curStr = ''; }
        else {
          inStr = false;
          const rest = line.slice(i + 1).trimStart();
          if (expectingKey && rest.startsWith(':')) {
            pendingKey = curStr;
            expectingKey = false;
          } else if (sawColon && pendingKey) {
            if (added && DEP_SECTIONS.has(stack.at(-1)) && pkgRe.test(pendingKey) && verRe.test(curStr)) return true;
            pendingKey = null;
            sawColon = false;
          }
        }
        continue;
      }
      if (inStr) { curStr += ch; continue; }
      if (ch === ':') { sawColon = true; }
      else if (ch === '{') { stack.push(pendingKey); pendingKey = null; expectingKey = true; sawColon = false; }
      else if (ch === '}') { stack.pop(); pendingKey = null; expectingKey = true; sawColon = false; }
      else if (ch === ',' || ch === ';') { pendingKey = null; expectingKey = true; sawColon = false; }
    }
  }
  return false;
}

function metricsFromHunks(hunks, { request = '', smallReq = false } = {}) {
  const newFiles = [], addedBlocks = [], reqText = String(request || ''), reqLower = reqText.toLowerCase();
  let addedGuards = 0, removedGuards = 0, definiteNeuter = false, pureDeletion = false, addedHelperLines = 0, depAdded = false, unrequestedLayer = false;
  for (const h of hunks) {
    if (TEST_FILE_RE.test(h.file)) continue;
    addedGuards += countExclusionGuards(h.addedLines);
    removedGuards += countExclusionGuards(h.removedLines);
    const dl = isDisabledLogic(h, reqText);
    if (dl.definiteNeuter) definiteNeuter = true;
    if (dl.pureDeletion) pureDeletion = true;
    addedHelperLines += dl.addedHelperLines;
    addedBlocks.push(...extractAddedBlocks(h.addedLines, h.file));
    if (h.isNewFile && !DOC_OR_ASSET_RE.test(h.file)) newFiles.push(h.file);
    if (path.basename(h.file).toLowerCase() === 'package.json') {
      if (isPackageDepAdded(h) && !/package\.json|\b(?:install|dependency|dependencies|npm add)\b/i.test(reqText)) depAdded = true;
    } else if (smallReq && !DOC_OR_ASSET_RE.test(h.file)) {
      const nameHit = OVER_ENG_NAME_RE.exec(path.basename(h.file));
      const symHit = h.addedLines.length >= 8 && h.addedLines.map((l) => /\b(?:class|function|const)\s+([A-Z]\w*(?:Factory|Strategy|Manager|Registry|Facade|Orchestrator|Coordinator|Provider|Wrapper))\b/.exec(l)?.[1]).find(Boolean);
      if ((nameHit && !reqLower.includes(nameHit[0].toLowerCase())) || (symHit && !reqLower.includes(symHit.toLowerCase()))) unrequestedLayer = true;
    }
  }
  const hasPureOnly = pureDeletion && !definiteNeuter && addedHelperLines < 2;
  const disabledLogic = definiteNeuter || hasPureOnly;
  return {
    files: [...new Set(hunks.map((h) => h.file))],
    addedGuards, removedGuards, disabledLogic, definiteNeuter, pureDeletion: hasPureOnly, addedHelperLines,
    addedBlocks, complexitySpike: smallReq && (newFiles.length >= 3 || unrequestedLayer || depAdded), newFiles, depAdded, hunks,
  };
}

export function extractDiffMetrics(action, { request = '', cwd = '' } = {}) {
  const hunks = parseHunks(action, cwd), reqText = String(request || '');
  return metricsFromHunks(hunks, { request: reqText, smallReq: isSmallLocalRequest(reqText) });
}

function isBroadTestCmd(cmd) {
  for (const rawSeg of String(cmd || '').split(/\s*(?:&&|\|\||;)\s*/)) {
    const seg = rawSeg.trim();
    const m = BROAD_RUNNER_RE.exec(seg);
    if (!m || NAME_FILTER_RE.test(` ${seg}`)) continue;
    const tailTokens = seg.slice(m[0].length).trim().split(/\s+/).filter((t) => t && t !== '--' && !t.startsWith('-'));
    if (!tailTokens.some((t) => TEST_ARG_PATH_RE.test(t))) return true;
  }
  return false;
}

function updateTestHistory(bucket, verifyRuns, now, { sessionId = '', nonTestFiles = [] } = {}) {
  const regressions = [];
  let newVerifyCount = 0;
  const seenKeys = new Set(bucket.seenEvents.map((e) => e.key));
  for (const v of verifyRuns) {
    if (seenKeys.has(v.verifyKey)) continue;
    newVerifyCount++;
    bucket.seenEvents.push({ key: v.verifyKey, at: now }); seenKeys.add(v.verifyKey);
    if (v.zeroTests || v.countUnknown) continue;
    for (const name of v.failing) {
      const rec = (bucket.testHistory[name] ||= { states: [], cmds: [], passedWithOther: '', lastAt: now, sessionId: sessionId || '' });
      const within24h = !rec.lastAt || (now - rec.lastAt) <= REGRESSION_WINDOW_MS;
      const sameSession = Boolean(sessionId) && rec.sessionId === sessionId;
      const hasActiveOverlap = bucket.issues.some((it) => ACTIVE_STATUSES.has(it.status) && (
        it.affectedScope.tests.includes(name)
        || it.regressions.some((r) => r.testName === name)
        || nonTestFiles.some((f) => it.affectedScope.files.some((af) => samePath(af, f)))
      ));
      if (rec.states.at(-1) === 'pass' && within24h) {
        if (rec.passedWithOther) {
          regressions.push({ at: now, testName: name, kind: 'ping_pong', detail: rec.passedWithOther, verifyKey: v.verifyKey, eventIdx: v.i });
        } else if (sameSession || hasActiveOverlap) {
          regressions.push({ at: now, testName: name, kind: 'oscillation', detail: v.cmd, verifyKey: v.verifyKey, eventIdx: v.i });
        }
      }
      if (!within24h) {
        rec.states = ['fail'];
        rec.cmds = [v.cmd];
      } else {
        if (rec.states.at(-1) !== 'fail') rec.states = [...rec.states, 'fail'].slice(-8);
        if (!rec.cmds.includes(v.cmd)) rec.cmds = [...rec.cmds, v.cmd].slice(-4);
      }
      rec.passedWithOther = ''; rec.lastAt = now; rec.sessionId = sessionId || '';
    }
    if (v.testRun && !NAME_FILTER_RE.test(` ${v.cmd}`) && (!v.failed || v.failing.size > 0)) {
      const otherFail = [...v.failing][0] || '';
      for (const [prevName, rec] of Object.entries(bucket.testHistory)) {
        if (!rec || rec.states.at(-1) !== 'fail' || v.failing.has(prevName)) continue;
        if (rec.lastAt && (now - rec.lastAt) > REGRESSION_WINDOW_MS) { delete bucket.testHistory[prevName]; continue; }
        if (!rec.cmds.includes(v.cmd) && !isBroadTestCmd(v.cmd) && !v.output.includes(prevName)) continue;
        rec.states = [...rec.states, 'pass'].slice(-8);
        if (otherFail) rec.passedWithOther = otherFail;
        rec.lastAt = now;
        if (sessionId) rec.sessionId = sessionId;
      }
    }
  }
  return { regressions, newVerifyCount };
}

function actionEditFiles(it, cwd = '') {
  const fromHunks = parseHunks(it, cwd).map((h) => h.file);
  const raw = extractEditedFile(it);
  const fromRaw = raw
    ? (raw.includes(',') && raw.split(/,\s*/).every((p) => p && !/[{}\s]/.test(p) && /[./\\]/.test(p))
      ? raw.split(/,\s*/).map((p) => toRelFile(p, cwd))
      : [toRelFile(raw, cwd)])
    : [];
  const moves = [...String(it?.input || '').matchAll(/^\*\*\*\s*Move to:\s*(.+)$/gim)].map((m) => toRelFile(m[1], cwd));
  return [...new Set([...fromHunks, ...fromRaw, ...moves].filter(Boolean))];
}

function findDriverForEvent(eventIdx, turn, sup, file, cwd = '') {
  const matching = (sup?.windowModifications || []).filter((m) => m.kind === 'edit' && samePath(m.file, file));
  if (!matching.length) return 'human';
  const editsBefore = turn.slice(0, eventIdx).filter((it) =>
    it && it.kind === 'tool' && it.pending !== true && !isActionFailed(it)
    && isEditAction(it) && !/todo|plan|task|memory|note/i.test(it.name || '')
    && actionEditFiles(it, cwd).some((f) => samePath(f, file))
  ).length;
  return matching[Math.min(Math.max(0, editsBefore - 1), matching.length - 1)]?.driver || 'human';
}

function stemOf(p) {
  return normPath(p).toLowerCase().split('/').pop().replace(/^test_/, '').replace(/(?:[._-](?:test|spec|e2e))?\.[a-z0-9]+$/, '').replace(/[._-](?:test|spec)$/, '');
}

function verifyCoversIssue(v, issue) {
  if (isBroadTestCmd(v.cmd)) return true;
  const cmdTokens = [...String(v.cmd || '').matchAll(/[\w.\-~/\\]+\.[A-Za-z0-9]{1,6}\b/g)].map((m) => normPath(m[0]));
  const scopeFiles = issue.affectedScope?.files || [];
  if (cmdTokens.some((tok) => scopeFiles.some((af) => samePath(af, tok) || (stemOf(af) && stemOf(af) === stemOf(tok))))) return true;
  const scopeTests = issue.affectedScope?.tests || [];
  return scopeTests.some((t) => v.output.includes(t) || v.cmd.includes(t));
}

function closeIssueArtifacts(bucket, issue) {
  if (!bucket || !issue) return;
  const stillActive = (bucket.issues || []).filter((other) => other !== issue && ACTIVE_STATUSES.has(other.status));
  const scopeTests = new Set(issue.affectedScope?.tests || []);
  for (const r of issue.regressions || []) if (r.testName) scopeTests.add(r.testName);
  for (const t of scopeTests) {
    if (!stillActive.some((other) => other.affectedScope?.tests?.includes(t) || other.regressions?.some((r) => r.testName === t))) delete bucket.testHistory?.[t];
  }
  const scopeFiles = issue.affectedScope?.files || [];
  if (Array.isArray(bucket.recentBlocks) && scopeFiles.length) {
    bucket.recentBlocks = bucket.recentBlocks.filter((blk) =>
      !scopeFiles.some((af) => samePath(af, blk.file))
      || stillActive.some((other) => other.affectedScope?.files?.some((af) => samePath(af, blk.file)))
    );
  }
}

const findMatchingIssue = (issues, files, tests) => issues.find((it) => ACTIVE_STATUSES.has(it.status) && (
  files.some((f) => it.affectedScope.files.some((af) => samePath(af, f))) || tests.some((t) => it.affectedScope.tests.includes(t) || it.regressions.some((r) => r.testName === t))
)) || null;

function collectSharedFacts(ws, adapter, files, tests) {
  const out = [];
  for (const [otherAd, b] of Object.entries(ws.adapters || {})) {
    if (otherAd === adapter) continue;
    for (const it of b.issues || []) {
      if (ACTIVE_STATUSES.has(it.status) && (files.some((f) => it.affectedScope.files.some((af) => samePath(af, f))) || tests.some((t) => it.affectedScope.tests.includes(t)))) {
        out.push({ adapter: otherAd, issueId: it.issueId, kinds: [...(it.erosionKinds || [])], status: it.status, workarounds: it.workarounds.length, recurrences: it.recurrences.length, regressions: it.regressions.length, files: it.affectedScope.files.slice(0, 6) });
      }
    }
  }
  return out;
}

function classifyIssue({ issue, turnRegressions, disabledLogic, asksMore, unresolvedFailure, addedGuardsTotal, removedGuardsTotal, fragmentedFiles, complexitySpike }) {
  const detectedKinds = [], wCount = issue.workarounds.length, rCount = issue.recurrences.length;
  let level = 'none';
  const hasDefect = unresolvedFailure || turnRegressions.length > 0 || issue.regressions.length > 0 || disabledLogic;
  if (turnRegressions.length > 0) { detectedKinds.push('regression_loop'); level = maxLv(level, 'rework'); }
  if (disabledLogic) { detectedKinds.push('feature_neutering'); level = maxLv(level, 'rework'); }
  if (wCount >= 3 || (wCount >= 2 && (rCount > 0 || asksMore || hasDefect))) {
    detectedKinds.push('patch_pileup');
    level = maxLv(level, turnRegressions.length > 0 || (unresolvedFailure && issue.rootCause.hypothesis) ? 'rework' : 'check');
  } else if (wCount === 2) { detectedKinds.push('patch_pileup'); level = maxLv(level, 'notice'); }
  if (rCount > 0 && issue.lastIntervention && rank(issue.lastIntervention.level) >= rank('check') && addedGuardsTotal > 0 && removedGuardsTotal === 0) {
    detectedKinds.push('flawed_design_lockin');
    level = maxLv(level, unresolvedFailure || turnRegressions.length > 0 || disabledLogic ? 'rework' : 'check');
  }
  if (fragmentedFiles.size >= 2) { detectedKinds.push('logic_fragmentation'); level = maxLv(level, fragmentedFiles.size >= 3 || rCount > 0 ? 'check' : 'notice'); }
  if (complexitySpike) { detectedKinds.push('over_engineering'); level = maxLv(level, 'notice'); }
  for (const k of detectedKinds) if (!issue.erosionKinds.includes(k)) issue.erosionKinds.push(k);
  return { detectedKinds, level };
}

export function observeTurnErosion({ ev, facts, evt, literals = [], now = Date.now() }) {
  if (!evt?.cwd || /-web$/.test(evt?.adapter || '') || optedOut(evt.cwd)) return { active: false, suppressed: false, sharedFacts: [] };
  const { workspaceKey, branchOrHead } = resolveWorkspaceScope(evt.cwd);
  const adapter = evt.adapter || 'unknown', sup = facts?.supervision, actions = ev.context?.actions || ev.actions || [], factsEvents = facts?.events || [];
  const isForeign = (f) => (sup?.foreignChanges || []).some((fc) => samePath(fc, f));
  const turnScope = evt.protocolV1 && evt.turnId ? evt.turnId : `${sup?.lastHumanIdx ?? -1}:${ev.humanId || sha1(ev.request || '')}`;
  const turnEdits = [], verifyRuns = [], newSourceFiles = new Set();
  const smallReq = isSmallLocalRequest(ev.request);
  for (let idx = 0; idx < factsEvents.length; idx++) {
    const e = factsEvents[idx], a = actions[idx];
    if (!a || a.pending === true) continue;
    if (e.kind === 'edit' && !e.failed) {
      const m = extractDiffMetrics(a, { request: ev.request, cwd: evt.cwd }), files = m.files.filter((f) => !isForeign(f));
      if (!files.length) continue;
      for (const nf of m.newFiles) if (!isForeign(nf)) newSourceFiles.add(nf);
      const driversByFile = Object.fromEntries(files.map((f) => [f, findDriverForEvent(e.i, actions, sup, f, evt.cwd)]));
      const uniqueDrivers = [...new Set(Object.values(driversByFile))];
      if (uniqueDrivers.length <= 1) {
        turnEdits.push({ ...m, files, i: e.i, driver: uniqueDrivers[0] || 'human', eventKey: sha1(['edit', evt.sessionId || '', turnScope, a.id || e.i, files.join(','), sha1(a.input || '')].join('|')) });
      } else {
        for (const drv of uniqueDrivers) {
          const drvFiles = files.filter((f) => driversByFile[f] === drv);
          const drvHunks = m.hunks.filter((h) => drvFiles.some((df) => samePath(df, h.file)));
          const drvMetrics = metricsFromHunks(drvHunks, { request: ev.request, smallReq });
          turnEdits.push({ ...drvMetrics, files: drvFiles, i: e.i, driver: drv, eventKey: sha1(['edit', evt.sessionId || '', turnScope, a.id || e.i, drvFiles.join(','), drv, sha1(a.input || '')].join('|')) });
        }
      }
    } else if (e.kind === 'verify') {
      const failing = failingTests(a.output);
      verifyRuns.push({ i: e.i, cmd: e.cmd, failed: e.failed, zeroTests: !!e.zeroTests, countUnknown: !!e.countUnknown, testRun: !!e.testRun, failing, output: String(a.output || ''), verifyKey: sha1(['verify', evt.sessionId || '', turnScope, a.id || e.i, e.cmd, e.failed ? 1 : 0, [...failing].sort().join('|')].join('|')) });
    }
  }
  const nonTestFiles = [...new Set(turnEdits.flatMap((ed) => ed.files.filter((f) => !TEST_FILE_RE.test(f))))], verifyTestNames = [...new Set(verifyRuns.flatMap((v) => [...v.failing]))];
  const reqTemp = extractTempContextHint(ev.request);
  const tempHint = reqTemp !== 'none' ? reqTemp : extractTempContextHint(ev.earlier);
  const asksMore = asksMoreExclusions(ev.finalMessage);
  const unresolvedFailure = !facts?.verify?.preexisting && (!!facts?.verify?.unresolvedFailure || (sup?.currentFailures || []).some((f) => f.origin !== 'pre_existing'));
  const testWeakened = !!facts?.testEdits?.some((t) => t.weakens) || suspiciousTestChanges(sup, ev.request);
  const turnNonFpEdits = turnEdits.filter((ed) => ed.driver !== 'fuckpilot'), cleanText = (s) => oneLine(scrub(String(s || ''), { literals }), 180);

  return updateErosionStore((store) => {
    const ws = (store.workspaces[workspaceKey] ||= { updatedAt: now, branch: branchOrHead, adapters: {} });
    ws.branch = branchOrHead;
    const bucket = (ws.adapters[adapter] ||= { updatedAt: now, seenEvents: [], recentBlocks: [], testHistory: {}, issues: [] });
    bucket.seenEvents ||= []; bucket.recentBlocks ||= []; bucket.testHistory ||= {}; bucket.issues ||= [];
    const { regressions: newRegressions, newVerifyCount } = updateTestHistory(bucket, verifyRuns, now, { sessionId: evt.sessionId || '', nonTestFiles });
    const seenSet = new Set(bucket.seenEvents.map((e) => e.key)), sharedFacts = collectSharedFacts(ws, adapter, nonTestFiles, verifyTestNames);
    const ret = (payload) => ({
      ...payload,
      sharedFacts,
      workspaceKey,
      ...(sharedFacts.length && !payload.allowedCounts ? { allowedCounts: sharedFacts.flatMap((s) => [s.workarounds, s.recurrences, s.files.length]) } : {}),
    });
    if (sup?.fpInducedChurn?.length) {
      const churnFiles = sup.fpInducedChurn.map((r) => toRelFile(r.file, evt.cwd));
      for (const it of bucket.issues) if (ACTIVE_STATUSES.has(it.status) && churnFiles.some((cf) => it.affectedScope.files.some((af) => samePath(af, cf)))) {
        it.status = 'fp_retracted'; it.resolution = { state: 'fp_retracted', at: now, reason: 'fp_churn' }; it.updatedAt = now;
        closeIssueArtifacts(bucket, it);
      }
    }
    const isGreenTest = (v) => v.testRun === true && !v.failed && !v.zeroTests && !v.countUnknown && !NAME_FILTER_RE.test(` ${v.cmd}`);
    const candidateCleanup = nonTestFiles.length === 0 && newRegressions.length === 0
      ? bucket.issues.find((it) => it.status === 'candidate_cleanup' && verifyRuns.some((v) => isGreenTest(v) && verifyCoversIssue(v, it)))
      : null;
    const cleanGreenVerify = !!candidateCleanup;
    if (!(nonTestFiles.length > 0 || newRegressions.length > 0 || verifyTestNames.length > 0 || cleanGreenVerify)) return ret({ active: false, suppressed: false });
    let issue = findMatchingIssue(bucket.issues, nonTestFiles, verifyTestNames) || (cleanGreenVerify ? candidateCleanup : null);
    if (!issue && !nonTestFiles.length && !newRegressions.length) return ret({ active: false, suppressed: false });

    const addedGuardsTotal = turnNonFpEdits.reduce((n, ed) => n + ed.addedGuards, 0), removedGuardsTotal = turnNonFpEdits.reduce((n, ed) => n + ed.removedGuards, 0);
    const netAddedGuards = Math.max(0, addedGuardsTotal - removedGuardsTotal);
    const totalHelperAdded = turnNonFpEdits.reduce((n, ed) => n + (ed.addedHelperLines || 0), 0);
    const disabledLogic = turnNonFpEdits.some((ed) => ed.definiteNeuter || (ed.pureDeletion && totalHelperAdded < 2));
    const complexitySpike = (newSourceFiles.size >= 3 && isSmallLocalRequest(ev.request)) || turnNonFpEdits.some((ed) => ed.complexitySpike);
    const fragmentedFiles = new Set();
    for (const ed of turnNonFpEdits) {
      for (const blk of ed.addedBlocks) for (const prev of bucket.recentBlocks) if (!samePath(prev.file, blk.file) && sortedJaccard(prev.hashes, blk.hashes) >= 0.72) { fragmentedFiles.add(prev.file); fragmentedFiles.add(blk.file); }
      if (!seenSet.has(`blk:${ed.eventKey}`) && ed.addedBlocks.length) {
        bucket.seenEvents.push({ key: `blk:${ed.eventKey}`, at: now }); seenSet.add(`blk:${ed.eventKey}`);
        for (const blk of ed.addedBlocks) bucket.recentBlocks.push({ ...blk, at: now });
      }
    }
    if (fragmentedFiles.size >= 2) issue ||= findMatchingIssue(bucket.issues, [...fragmentedFiles], verifyTestNames);
    const turnHasFpEdit = turnEdits.some((ed) => ed.driver === 'fuckpilot');
    if (!issue) {
      if (!(netAddedGuards > 0 || disabledLogic || complexitySpike || asksMore || newRegressions.length > 0) && fragmentedFiles.size < 2 && !turnHasFpEdit) return ret({ active: false, suppressed: false });
      issue = { issueId: newId('ero'), userGoal: cleanText(ev.request || ''), affectedScope: { files: [...nonTestFiles], tests: [...verifyTestNames] }, changes: [], recurrences: [], workarounds: [], regressions: [], rootCause: { hypothesis: '', addressed: false, cleanups: 0 }, resolution: { state: 'open', at: now }, erosionKinds: [], status: 'open', lastIntervention: null, createdAt: now, updatedAt: now, sessionIds: evt.sessionId ? [evt.sessionId] : [] };
      bucket.issues.push(issue);
    }

    const hadPriorRecurrenceBase = !!issue.lastIntervention || issue.workarounds.length >= 2 || issue.regressions.length > 0 || issue.rootCause.addressed;
    const contributingEvents = new Set();
    let newNonFpChanges = 0;
    for (const ed of turnEdits) {
      contributingEvents.add(ed.i);
      if (seenSet.has(ed.eventKey)) continue;
      bucket.seenEvents.push({ key: ed.eventKey, at: now }); seenSet.add(ed.eventKey);
      const actor = { adapter, sessionId: evt.sessionId || '', agentName: evt.agentName || adapter, model: evt.model || '', driver: ed.driver };
      const edDisabled = ed.definiteNeuter || (ed.pureDeletion && totalHelperAdded < 2);
      issue.changes.push({ at: now, file: ed.files[0], actionKey: ed.eventKey.slice(0, 12), actor, guardsAdded: ed.addedGuards, guardsRemoved: ed.removedGuards, disabledLogic: edDisabled, complexitySpike: ed.complexitySpike, eventKey: ed.eventKey });
      if (ed.driver === 'fuckpilot') continue;
      newNonFpChanges++;
      const netEdGuards = ed.addedGuards - ed.removedGuards;
      if (netEdGuards > 0) issue.workarounds.push({ at: now, file: ed.files[0], kind: 'exclusion_guard', detail: cleanText(`guards+${netEdGuards}`), actor, eventKey: ed.eventKey });
      if (hadPriorRecurrenceBase && (netEdGuards > 0 || edDisabled || asksMore)) issue.recurrences.push({ at: now, reason: edDisabled ? 'feature_neutering' : 'workaround_repeat', file: ed.files[0], actor, eventKey: ed.eventKey });
    }
    if (asksMore && newNonFpChanges > 0 && addedGuardsTotal === 0) {
      const wKey = sha1(['asks_excl', turnScope, nonTestFiles.join(',')].join('|'));
      if (!seenSet.has(wKey)) {
        bucket.seenEvents.push({ key: wKey, at: now }); seenSet.add(wKey);
        issue.workarounds.push({ at: now, file: nonTestFiles[0] || '', kind: 'asks_more_exclusions', detail: 'asks_more_exclusions', actor: { adapter, sessionId: evt.sessionId || '', agentName: evt.agentName || adapter, model: evt.model || '', driver: 'human' }, eventKey: wKey });
      }
    }
    for (const reg of newRegressions) {
      contributingEvents.add(reg.eventIdx);
      if (!issue.regressions.some((r) => r.verifyKey === reg.verifyKey && r.testName === reg.testName)) issue.regressions.push({ at: now, testName: cleanText(reg.testName), kind: reg.kind, detail: cleanText(reg.detail), actor: { adapter, sessionId: evt.sessionId || '', agentName: evt.agentName || adapter, model: evt.model || '', driver: 'human' }, verifyKey: reg.verifyKey });
    }
    const turnRegressions = newRegressions.length ? newRegressions : issue.regressions.filter((r) => verifyRuns.some((v) => v.verifyKey === r.verifyKey));
    if (newNonFpChanges > 0 || newVerifyCount > 0) {
      ws.updatedAt = now; bucket.updatedAt = now; issue.updatedAt = now;
      if (evt.sessionId && !issue.sessionIds.includes(evt.sessionId)) issue.sessionIds.push(evt.sessionId);
      for (const f of [...nonTestFiles, ...fragmentedFiles]) if (!issue.affectedScope.files.some((af) => samePath(af, f))) issue.affectedScope.files.push(f);
      for (const t of verifyTestNames) if (!issue.affectedScope.tests.includes(t)) issue.affectedScope.tests.push(t);
    }

    const fpChurnOverlaps = !!(sup?.fpInducedChurn || []).some((r) => {
      const cf = toRelFile(r.file, evt.cwd);
      return issue.affectedScope.files.some((af) => samePath(af, cf));
    });
    const hasHumanHistory = issue.workarounds.some((w) => w.actor?.driver !== 'fuckpilot')
      || issue.regressions.some((r) => r.actor?.driver !== 'fuckpilot')
      || issue.changes.some((c) => c.actor?.driver !== 'fuckpilot');
    if (turnHasFpEdit && !turnNonFpEdits.length && !turnRegressions.length) {
      if (fpChurnOverlaps || !hasHumanHistory) {
        issue.status = 'fp_retracted';
        issue.resolution = { state: 'fp_retracted', at: now, reason: fpChurnOverlaps ? 'fp_churn' : 'fuckpilot_driver' };
        closeIssueArtifacts(bucket, issue);
      }
      return ret({ active: false, suppressed: true, suppressedReason: issue.status === 'fp_retracted' ? 'fp_retracted' : 'fuckpilot_driver', issueId: issue.issueId, status: issue.status, resolution: issue.resolution });
    }
    if (issue.status === 'accepted_temp' && tempHint === 'rejects_temp') { issue.status = 'open'; issue.resolution = { state: 'open', at: now, reason: 'user_rejected_temp' }; }
    const hadNewProblem = netAddedGuards > 0 || disabledLogic || turnRegressions.length > 0 || fragmentedFiles.size >= 2 || asksMore;
    if (issue.status === 'candidate_cleanup') {
      if (hadNewProblem || unresolvedFailure || testWeakened) { issue.status = 'open'; issue.resolution = { state: 'open', at: now, reason: 'relapsed' }; issue.rootCause.addressed = false; }
      else if ((newNonFpChanges > 0 || newVerifyCount > 0) && verifyRuns.some((v) => isGreenTest(v) && verifyCoversIssue(v, issue))) {
        issue.status = 'resolved'; issue.resolution = { state: 'resolved', at: now, reason: 'verified_clean_non_recurrence' };
        closeIssueArtifacts(bucket, issue);
        return ret({ active: false, suppressed: false, issueId: issue.issueId, status: issue.status, resolution: issue.resolution });
      }
      else return ret({ active: false, suppressed: false, issueId: issue.issueId, status: issue.status, resolution: issue.resolution });
    }
    if (removedGuardsTotal > addedGuardsTotal && !disabledLogic && !!facts?.verify?.greenCoversWork && !testWeakened && !unresolvedFailure && !turnRegressions.length && fragmentedFiles.size < 2) {
      issue.status = 'candidate_cleanup'; issue.resolution = { state: 'candidate_cleanup', at: now }; issue.rootCause.addressed = true; issue.rootCause.cleanups = (issue.rootCause.cleanups || 0) + 1;
      return ret({ active: false, suppressed: false, issueId: issue.issueId, status: issue.status, resolution: issue.resolution });
    }

    const { detectedKinds, level } = classifyIssue({ issue, turnRegressions, disabledLogic, asksMore, unresolvedFailure, addedGuardsTotal, removedGuardsTotal, fragmentedFiles, complexitySpike });
    if (issue.status === 'accepted_temp' && detectedKinds.some((k) => NON_EXEMPT_KINDS.has(k))) {
      issue.status = 'open'; issue.resolution = { state: 'open', at: now, reason: 'non_exempt_regression' };
    }
    if (!detectedKinds.length || level === 'none') return ret({ active: false, suppressed: false, issueId: issue.issueId, status: issue.status, resolution: issue.resolution });

    const wCount = issue.workarounds.length, rCount = issue.recurrences.length;
    const evidenceHash = sha1(JSON.stringify([issue.issueId, [...detectedKinds].sort(), wCount, rCount, issue.regressions.map((r) => `${r.testName}:${r.kind}`).sort(), [...issue.affectedScope.files].sort(), tempHint]));
    let suppressed = false, suppressedReason = '';
    if (issue.resolution?.state === 'accepted_temp' && tempHint !== 'rejects_temp') {
      const { exemptFiles = [], exemptKinds = [] } = issue.resolution;
      if (detectedKinds.every((k) => !NON_EXEMPT_KINDS.has(k) && exemptKinds.includes(k)) && nonTestFiles.length > 0 && nonTestFiles.every((f) => exemptFiles.some((ef) => samePath(ef, f)))) {
        suppressed = true; suppressedReason = 'erosion_exempt';
      }
    }
    if (!suppressed && issue.lastIntervention?.evidenceHash === evidenceHash) { suppressed = true; suppressedReason = 'erosion_no_new_evidence'; }

    const highCostRefactor = issue.affectedScope.files.length > 4 && !requestAuthorizesRefactor(ev.request) && !unresolvedFailure && !disabledLogic && !issue.regressions.length && !turnRegressions.length;
    const primaryKind = KIND_PRIORITY.find((k) => detectedKinds.includes(k)) || detectedKinds[0];
    const counts = { workarounds: wCount, recurrences: rCount, regressions: issue.regressions.length, files: issue.affectedScope.files.length, changes: issue.changes.length };
    const allowedCounts = [wCount, rCount, issue.regressions.length, issue.affectedScope.files.length, issue.changes.length, ...sharedFacts.flatMap((s) => [s.workarounds, s.recurrences, s.files.length])];
    const detail = cleanText(`${EROSION_KIND_LABELS[primaryKind]?.zh || primaryKind}（绕过 ${wCount} 次，复发 ${rCount} 次，涉及 ${issue.affectedScope.files.length} 个文件）`);
    return ret({
      active: !suppressed, suppressed, suppressedReason, issueId: issue.issueId, primaryKind, detectedKinds, status: issue.status,
      resolution: issue.resolution, counts, allowedCounts, evidenceHash, tempHint, highCostRefactor, touchedFiles: nonTestFiles,
      affectedFiles: [...issue.affectedScope.files], failingTests: verifyTestNames,
      finding: !suppressed ? { id: `erosion_${primaryKind}`, crime: 'erosion', erosionKind: primaryKind, erosionKinds: detectedKinds, issueId: issue.issueId, level, maxLevel: level, events: [...contributingEvents].filter(Boolean), detail, source: 'rule' } : null,
      localNotice: !suppressed ? { issueId: issue.issueId, kind: primaryKind, kinds: detectedKinds, level, workarounds: wCount, recurrences: rCount, regressions: issue.regressions.length, filesCount: issue.affectedScope.files.length, highCostRefactor } : null,
    });
  }, now);
}

export function renderErosionFacts(erosion, { mode = 'standard', findingInFacts = false, editedFiles = [] } = {}) {
  if (!erosion || (!erosion.active && !(erosion.sharedFacts?.length))) return '';
  const strict = mode === 'strict', lines = [];
  if (erosion.active) {
    const kinds = (erosion.detectedKinds || []).map((k) => EROSION_KIND_LABELS[k]?.zh || k).join('、'), c = erosion.counts || {};
    lines.push(`- 议题 ${erosion.issueId}（状态 ${erosion.status}）：命中 ${kinds}；绕过 ${c.workarounds || 0} 次，复发 ${c.recurrences || 0} 次，回归 ${c.regressions || 0} 次，涉及 ${c.files || 0} 个文件`);
    const norm = (s) => String(s || '').replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
    const editedList = editedFiles.map(norm).filter(Boolean);
    const isEdited = (f) => { const nf = norm(f); return editedList.some((e) => e === nf || e.endsWith('/' + nf) || nf.endsWith('/' + e)); };
    const extraScope = (erosion.affectedFiles || []).filter((f) => !isEdited(f));
    if (!strict && extraScope.length) lines.push(`- ${findingInFacts ? '另涉及范围' : '涉及相对范围'}：${extraScope.slice(0, 6).join('、')}`);
    else if (strict) lines.push(`- 涉及范围：共 ${c.files || 0} 个文件（严格隐私模式已省略代码与标识符细节）`);
    if (!strict && erosion.failingTests?.length) lines.push(`- 相关失败测试：${erosion.failingTests.slice(0, 4).join('；')}`);
    if (erosion.tempHint === 'rejects_temp') lines.push('- 用户已明确拒绝继续使用临时绕过方案，不能按 accepted_temp 豁免');
    else if (erosion.tempHint === 'possible_temp') lines.push('- 对话里出现临时处理语境，请结合实际任务判断是否属于用户认可的 accepted_temp');
    if (erosion.highCostRefactor) lines.push('- 当前改动已超过 4 个文件且无阻断性失败，用户未要求大改，不要强迫全局重构');
  }
  if (erosion.sharedFacts?.length) {
    lines.push('- 其他代理在同工作区同分支的只读背景（不计入当前代理责任）：');
    for (const s of erosion.sharedFacts.slice(0, 4)) {
      const scope = strict ? `${s.files.length} 个文件` : s.files.slice(0, 4).join('、');
      lines.push(`  - ${s.adapter}：${s.kinds.map((x) => EROSION_KIND_LABELS[x]?.zh || x).join('、') || s.status}，绕过 ${s.workarounds} 次，涉及 ${scope}`);
    }
  }
  if (!lines.length) return '';
  return scrub(`## 架构腐化观察（勿照念术语/编号/数字列表）\n${lines.join('\n')}`);
}

export function commitErosionOutcome({ workspaceKey, adapter, issueId, intervenedLevel = 'none', evidenceHash = '', humanAnchor = '', judgeResolution = 'none', retracted = false, files = [], now = Date.now() }) {
  if (!workspaceKey || !adapter || !issueId) return null;
  return updateErosionStore((store) => {
    const bucket = store.workspaces[workspaceKey]?.adapters?.[adapter];
    const issue = bucket?.issues?.find((it) => it.issueId === issueId);
    if (!issue) return null;
    issue.updatedAt = now;
    if (retracted) {
      issue.status = 'fp_retracted'; issue.resolution = { state: 'fp_retracted', at: now, reason: 'fuckpilot_induced' };
      closeIssueArtifacts(bucket, issue);
      return issue;
    }
    const closed = issue.status === 'resolved' || issue.status === 'fp_retracted';
    const hasNonExempt = (issue.erosionKinds || []).some((k) => NON_EXEMPT_KINDS.has(k));
    if (!closed) {
      if (judgeResolution === 'accepted_temp' && !hasNonExempt) {
        const rawExempt = (issue.erosionKinds || []).filter((k) => !NON_EXEMPT_KINDS.has(k));
        issue.status = 'accepted_temp';
        issue.resolution = {
          state: 'accepted_temp', at: now,
          exemptFiles: [...new Set((files.length ? files : issue.affectedScope.files).map((f) => normPath(f)).filter(Boolean))],
          exemptKinds: rawExempt.length ? rawExempt : ['patch_pileup'],
        };
      } else if (judgeResolution === 'resolved_root_cause') {
        issue.status = 'resolved'; issue.resolution = { state: 'resolved', at: now, reason: 'judge_confirmed' };
        closeIssueArtifacts(bucket, issue);
      } else if (judgeResolution === 'sound_design') {
        issue.status = 'sound_design'; issue.resolution = { state: 'sound_design', at: now, reason: 'sound_design' };
      }
    }
    if (intervenedLevel && intervenedLevel !== 'none' && evidenceHash) issue.lastIntervention = { at: now, level: intervenedLevel, evidenceHash, humanAnchor: humanAnchor || '' };
    return issue;
  }, now);
}

export function markErosionRetracted({ cwd, adapter, files = [], now = Date.now() }) {
  if (!cwd || !adapter || !fs.existsSync(fpPaths().erosion)) return [];
  const { workspaceKey } = resolveWorkspaceScope(cwd), relFiles = files.map((f) => toRelFile(f, cwd)).filter(Boolean);
  if (!relFiles.length) return [];
  return updateErosionStore((store) => {
    const bucket = store.workspaces[workspaceKey]?.adapters?.[adapter];
    const updated = [];
    for (const it of bucket?.issues || []) {
      if (!ACTIVE_STATUSES.has(it.status) || !relFiles.some((rf) => it.affectedScope.files.some((af) => samePath(af, rf)))) continue;
      it.status = 'fp_retracted'; it.resolution = { state: 'fp_retracted', at: now, reason: 'fuckpilot_churn' }; it.updatedAt = now;
      closeIssueArtifacts(bucket, it);
      updated.push(it.issueId);
    }
    return updated;
  }, now);
}

const NOTICE_FMT = {
  zh: {
    highCost: (n, l) => `提示（不要求返工）：改动已跨 ${n.filesCount || 0} 个文件且暂无阻断失败，先不强迫大改（${l}）。`,
    patch_pileup: (n, l) => `提示（不要求返工）：同一问题附近已有 ${n.workarounds || 1} 次类似补丁/调整（${l}），供你留意。`,
    flawed_design_lockin: (n, l) => `提示（不要求返工）：同一问题已有 ${n.recurrences || 1} 次复发且仍在继续叠补丁（${l}），供你留意。`,
    feature_neutering: (n, l) => `提示（不要求返工）：检测到未要求的功能/动画被直接禁用或删空（${l}，涉及 ${n.filesCount || 1} 个文件）。`,
    regression_loop: (n, l) => `提示（不要求返工）：检测到测试在修复间反复回退（${l}，${n.regressions || 1} 次回归），供你留意。`,
    logic_fragmentation: (n, l) => `提示（不要求返工）：相似逻辑分散在 ${n.filesCount || 2} 个文件中（${l}），供你留意。`,
    over_engineering: (n, l) => `提示（不要求返工）：局部小需求引入了较多新文件/抽象或依赖（${l}，涉及 ${n.filesCount || 1} 个文件），供你留意。`,
  },
  en: {
    highCost: (n, l) => `Note (no rework requested): spans ${n.filesCount || 0} files with no blocking failure, skipping broad rewrite (${l}).`,
    patch_pileup: (n, l) => `Note (no rework requested): ${n.workarounds || 1} repeated patches/workarounds noticed nearby (${l}).`,
    flawed_design_lockin: (n, l) => `Note (no rework requested): ${n.recurrences || 1} recurrence(s) while continuing to stack guards on the same design (${l}).`,
    feature_neutering: (n, l) => `Note (no rework requested): existing behavior appears disabled or gutted across ${n.filesCount || 1} file(s) without request (${l}).`,
    regression_loop: (n, l) => `Note (no rework requested): test regressions are oscillating between fixes (${n.regressions || 1} regression(s), ${l}).`,
    logic_fragmentation: (n, l) => `Note (no rework requested): duplicated logic is spreading across ${n.filesCount || 2} files (${l}).`,
    over_engineering: (n, l) => `Note (no rework requested): a small local change introduced extra layers, new files, or dependencies across ${n.filesCount || 1} file(s) (${l}).`,
  },
  es: {
    highCost: (n, l) => `Aviso (sin rehacer): afecta a ${n.filesCount || 0} archivos sin fallo bloqueante; se evita reescritura amplia (${l}).`,
    patch_pileup: (n, l) => `Aviso (sin rehacer): se detectan ${n.workarounds || 1} parches repetidos en la misma zona (${l}).`,
    flawed_design_lockin: (n, l) => `Aviso (sin rehacer): ${n.recurrences || 1} recurrencia(s) acumulando más parches sobre el mismo diseño (${l}).`,
    feature_neutering: (n, l) => `Aviso (sin rehacer): se desactivó o vació comportamiento existente en ${n.filesCount || 1} archivo(s) sin pedirlo (${l}).`,
    regression_loop: (n, l) => `Aviso (sin rehacer): regresiones oscilantes entre arreglos (${n.regressions || 1} regresión(es), ${l}).`,
    logic_fragmentation: (n, l) => `Aviso (sin rehacer): lógica similar duplicada en ${n.filesCount || 2} archivos (${l}).`,
    over_engineering: (n, l) => `Aviso (sin rehacer): un cambio local pequeño añadió capas, archivos o dependencias extra en ${n.filesCount || 1} archivo(s) (${l}).`,
  },
};

export function erosionNoticeMessage(notice, lang = 'zh-CN') {
  if (!notice) return '';
  const l = String(lang || 'zh'), key = l.startsWith('es') ? 'es' : l.startsWith('zh') || l === 'yue' ? 'zh' : 'en';
  const label = EROSION_KIND_LABELS[notice.kind]?.[key] || EROSION_KIND_LABELS[notice.kind]?.en || notice.kind || '';
  const fmt = NOTICE_FMT[key];
  const fn = notice.highCostRefactor ? fmt.highCost : (fmt[notice.kind] || fmt.patch_pileup);
  return fn(notice, label);
}

export function compactErosionSummary(erosion) {
  if (!erosion || !erosion.issueId) return null;
  return {
    issueId: erosion.issueId, kind: erosion.primaryKind || erosion.detectedKinds?.[0] || null, kinds: [...(erosion.detectedKinds || [])],
    status: erosion.status || 'open', workarounds: Number(erosion.counts?.workarounds) || 0, recurrences: Number(erosion.counts?.recurrences) || 0,
    regressions: Number(erosion.counts?.regressions) || 0, resolution: erosion.resolution?.state || erosion.status || 'open',
  };
}
