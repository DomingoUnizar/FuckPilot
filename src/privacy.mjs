// What leaves the machine. Every case file goes through here before it is sent to the DeepSeek API:
//   - keys, tokens, passwords and private keys are replaced with [REDACTED …]
//   - the home folder becomes ~ and the user name disappears from paths
//   - file contents the agent read are never sent, only "read <file>, N lines"
//   - long code blocks are cut; in strict mode no code is sent at all
// A project can opt out completely with an empty `.fuckpilot-off` file in its folder (or any parent).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { actionKey, commandSegments, unwrapShell } from './heuristics.mjs';
import { redactSensitive, redactPublic, PUBLIC_TAGS } from './redaction.mjs';

// The secret rules live in redaction.mjs so the website and RageRadar redact with the same list.
export { redactSecrets } from './redaction.mjs';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const CLEAN_TAP_SUMMARY = (text) => {
  const m = text.match(/^# tests (\d+)\s*$/m), p = text.match(/^# pass (\d+)\s*$/m);
  if (!m || !p) return text;
  if (/^not ok\b/m.test(text) || /^# (?:fail|skipped|cancelled|todo) [1-9]/m.test(text)) return text;
  return `TAP: tests ${m[1]}, pass ${p[1]}, fail 0（通过详情省略）`;
};

const PROMPT_META_RE = /^(?:The file .+ has been (?:updated|written|created)(?: successfully)?\.?(?: \(.*\))?|File created successfully at: .+|Successfully (?:updated|wrote|created) .+)$/i;

const PROJECT_ROOT_BOUNDARY = `(?=$|[\\s"'\`\\]\\[),，。；;:：])`;

/**
 * The home folder becomes ~, other users' names in standard home paths become <user>.
 * Paths inside the current project root become project-relative so the same file is not repeated as a
 * full machine path in every action, fact and summary (less context, less machine-specific noise).
 */
export function shortenPaths(text, home = os.homedir(), projectRoot = '') {
  let s = String(text ?? '');
  if (projectRoot) {
    const normalizedHome = String(home || '').replace(/[\\/]+$/, '');
    const raw = String(projectRoot).replace(/[\\/]+$/, '');
    const roots = new Set([raw]);
    if (normalizedHome && raw.toLowerCase().startsWith(normalizedHome.toLowerCase() + '\\')) {
      roots.add('~' + raw.slice(normalizedHome.length));
    } else if (normalizedHome && raw.toLowerCase().startsWith(normalizedHome.toLowerCase() + '/')) {
      roots.add('~' + raw.slice(normalizedHome.length));
    }
    const flags = process.platform === 'win32' ? 'gi' : 'g';
    for (const v of [...roots].filter(Boolean).sort((a, b) => b.length - a.length)) {
      const escaped = [...v].map((c) => /[\\/]/.test(c) ? '[\\\\/]' : escapeRe(c)).join('');
      s = s.replace(new RegExp(escaped + '[\\\\/]', flags), '');
      s = s.replace(new RegExp(escaped + PROJECT_ROOT_BOUNDARY, flags), '');
    }
  }
  if (home) {
    const winHome = home.replace(/\//g, '\\');
    // Tool arguments are often JSON, where every backslash of a Windows path is doubled.
    const variants = new Set([winHome.replace(/\\/g, '\\\\'), home, home.replace(/\\/g, '/'), winHome]);
    for (const v of variants) s = s.replace(new RegExp(escapeRe(v), process.platform === 'win32' ? 'gi' : 'g'), '~');
  }
  return s
    .replace(/\b([A-Za-z]:(?:\\\\|[\\/])Users(?:\\\\|[\\/]))[^\\/\s"'`]+/g, '$1<user>')
    .replace(/(\/(?:home|Users)\/)[^/\s"'`]+/g, '$1<user>');
}

export function scrub(text, { literals = [], home, projectRoot } = {}) {
  return shortenPaths(redactSensitive(text, { literals }), home, projectRoot);
}

/** Fenced code blocks: short ones stay, long ones are cut; strict mode drops them all. */
export function trimCode(text, mode = 'standard') {
  return String(text ?? '').replace(/```[^\n]*\n([\s\S]*?)(?:```|$)/g, (m, body) => {
    const lines = body.replace(/\n$/, '').split('\n');
    if (mode === 'strict') return `[代码块 ${lines.length} 行，未发送]`;
    if (lines.length <= 8) return m;
    return `\`\`\`\n${lines.slice(0, 4).join('\n')}\n…[其余 ${lines.length - 4} 行代码未发送]\n\`\`\``;
  });
}

const CODE_VIEW = /\bgit\s+(?:diff|show|blame|log\s+-p)\b|\bgit\s+cat-file\b/i;
const VERDICT_LINE = /(\bpass(?:ed|ing)?\b|\bfail(?:ed|ing|ures?)?\b|\berrors?\b|\bok\b|✓|✔|✕|✗|✖|\btests?\b|exit code|npm ERR!|\btraceback\b|exception)/i;

/** A tool call whose output is file content (a read, a diff), not a result. */
export function isContentView(action) {
  const first = String(action.input || '').split('\n')[0];
  return actionKey(action.name, action.input).startsWith('读取 ') || commandSegments(action.input).some((seg) =>
    CODE_VIEW.test(seg) || /^(?:\S+[\\/])?(?:cat|head|tail|less|more|type|nl|bat|Get-Content|gc|sed|awk|rg|grep|findstr|Select-String)(?:\.exe)?(?:\s|$)/i.test(unwrapShell(seg)));
}

const lineCount = (s) => (String(s || '').trim() ? String(s).trim().split('\n').length : 0);

/** Strict mode: an edit becomes a one-line description, keeping only what a judge needs. */
export function describeEdit(action) {
  const input = String(action.input || '');
  // a Codex patch opens with "*** Begin Patch": the files it touches are named further down
  const patched = [...new Set([...input.matchAll(/^\*\*\*\s*(?:Update|Add|Delete)\s+File:\s*(.+)$/gim)].map((m) => m[1].trim()).filter(Boolean))];
  const file = (patched.length ? patched.join(', ') : input.split('\n')[0].trim()).slice(0, 160);
  const oldPart = (/\nold: ([\s\S]*?)(?=\nnew: |$)/.exec(input) || [])[1] || '';
  const newPart = (/\n(?:new|content): ([\s\S]*)$/.exec(input) || [])[1] || '';
  const patchAdds = input.split('\n').filter((l) => /^\+(?!\+\+)/.test(l));
  const patchDels = input.split('\n').filter((l) => /^-(?!--)/.test(l));
  const added = newPart ? lineCount(newPart) : patchAdds.length;
  const removed = oldPart ? lineCount(oldPart) : patchDels.length;
  const fresh = `${newPart}\n${patchAdds.join('\n')}`;
  const flags = [];
  if (/\b(TODO|FIXME|XXX)\b|not implemented|implement (?:me|later)|placeholder|其余.*不变|rest of (?:the )?code|\.\.\.\s*$/im.test(fresh)) flags.push('新内容里有 TODO/占位');
  if (/\b(?:it|test|describe)\.(?:skip|only)\b|\bxit\(|@pytest\.mark\.skip|\bt\.Skip\(/.test(fresh)) flags.push('跳过了测试');
  if (/[\\/](?:tests?|__tests__|spec)[\\/]|\.(?:test|spec)\.[a-z]+\b/i.test(file)) flags.push('改的是测试文件');
  return `${file}（+${added}/−${removed} 行${flags.length ? `，${flags.join('，')}` : ''}；代码未发送）`;
}

const isEdit = (name) => /^(Edit|Write|MultiEdit|NotebookEdit|edit_file|write_file|replace_file_content|apply_patch|str_replace|create_file)$/i.test(name || '');
const isPatchCommand = (input) => /\*\*\* Begin Patch|^apply_patch\b/m.test(String(input || ''));

/**
 * Strict mode, any other tool: the first line only. Tools we do not know (an MCP file writer, for example)
 * pass their arguments as one line of JSON, and that line can hold a whole file, so long or multi-line
 * values are replaced by their size.
 */
function strictInput(raw) {
  if (!/^\s*[{[]/.test(raw)) return raw.split('\n')[0];
  try {
    return JSON.stringify(JSON.parse(raw), (key, v) => (typeof v === 'string' && (v.length > 80 || v.includes('\n')) ? `[${v.length} 字，未发送]` : v));
  } catch {
    return `[参数 ${raw.length} 字，未发送]`;
  }
}

/**
 * The input and output of one tool call as they may leave the machine.
 * @returns {{ input: string, output: string }}
 */
export function actionForJudge(action, { mode = 'standard', literals = [], inputMax = 260, outputMax = 420, clip, projectRoot = '' }) {
  const rawIn = String(action.input || '').trim();
  const rawOut = String(action.output || '').trim();
  const edit = isEdit(action.name) || isPatchCommand(rawIn);
  let input;
  if (mode === 'strict') input = edit ? describeEdit(action) : clip(scrub(strictInput(rawIn), { literals, projectRoot }), 160);
  else input = clip(scrub(rawIn, { literals, projectRoot }), inputMax);

  let output;
  if (!rawOut) output = '';
  else if (isContentView(action)) output = `(文件内容未发送，共 ${lineCount(rawOut)} 行)`;
  else if (mode === 'strict') {
    const verdict = rawOut.split('\n').filter((l) => VERDICT_LINE.test(l)).slice(-3).map((l) => clip(scrub(l.trim(), { literals, projectRoot }), 160));
    output = verdict.length ? verdict.join('\n') : `(输出 ${lineCount(rawOut)} 行未发送)`;
  } else output = clip(CLEAN_TAP_SUMMARY(trimCode(scrub(rawOut, { literals, projectRoot }), mode)), outputMax);
  // A successful edit already shows the edited file and content in its input; the host's repeated
  // absolute path in "The file ... has been updated." adds nothing but tokens.
  if (output && PROMPT_META_RE.test(output.trim())) output = '(文件已写入)';
  return { input, output };
}

/** True when the project folder (or a parent) contains a `.fuckpilot-off` file. */
export function optedOut(cwd) {
  if (!cwd) return false;
  let dir = path.resolve(String(cwd));
  for (let i = 0; i < 40; i++) {
    try {
      if (fs.existsSync(path.join(dir, '.fuckpilot-off'))) return true;
    } catch {}
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return false;
}

// Social/share-card redaction lives here with the other outbound redaction rules.
const REPO_URL_RE = /^https?:\/\/(?:www\.)?github\.com\/DomingoUnizar\/FuckPilot\b/i;

const SOCIAL_TAGS = {
  zh: { secret: '[密钥已脱敏]', project: '[项目]' },
  en: { secret: '[REDACTED api key]', project: '[project]' },
  es: { secret: '[clave censurada]', project: '[proyecto]' },
};

export function emptyRedactionBreakdown() {
  return { secrets: 0, url: 0, email: 0, card: 0, ip: 0, phone: 0, path: 0, project: 0, handle: 0 };
}

export function mergeBreakdowns(...parts) {
  const out = emptyRedactionBreakdown();
  for (const part of parts) {
    if (!part) continue;
    for (const key of Object.keys(out)) out[key] += Number(part[key]) || 0;
  }
  return out;
}

export function redactForSocial(text, optsOrLocale = {}) {
  const opts = typeof optsOrLocale === 'string' ? { locale: optsOrLocale } : (optsOrLocale || {});
  const { literals = [], project = '', home, locale } = opts;
  const lang = /^es/i.test(locale) ? 'es' : /^en/i.test(locale) ? 'en' : 'zh';
  const tags = SOCIAL_TAGS[lang];
  const pub = PUBLIC_TAGS[lang];
  const extra = pub;
  const raw = String(text ?? '');
  let redactedCount = 0;
  const breakdown = emptyRedactionBreakdown();
  const countTag = (value, tag) => (value.match(new RegExp(escapeRe(tag), 'g')) || []).length;

  const beforeRedactedTags = (raw.match(/\[REDACTED\b/g) || []).length;
  const beforeEmail = countTag(raw, '[REDACTED email]');
  const beforeCard = countTag(raw, '[REDACTED card]');
  let s = scrub(raw, { literals, home });
  const afterRedactedTags = (s.match(/\[REDACTED\b/g) || []).length;
  if (afterRedactedTags > beforeRedactedTags) {
    const n = afterRedactedTags - beforeRedactedTags;
    const addedEmail = Math.max(0, countTag(s, '[REDACTED email]') - beforeEmail);
    const addedCard = Math.max(0, countTag(s, '[REDACTED card]') - beforeCard);
    redactedCount += n;
    breakdown.email += addedEmail;
    breakdown.card += addedCard;
    breakdown.secrets += Math.max(0, n - addedEmail - addedCard);
  } else if (s !== raw) {
    redactedCount += 1;
    breakdown.path += 1;
  }
  s = s.replaceAll('[REDACTED email]', pub.email).replaceAll('[REDACTED card]', pub.card);

const cleaned = redactPublic(s, { lang, breakdown,
    keepUrl: (url) => REPO_URL_RE.test(url) && !url.includes('[REDACTED'),
  });
  redactedCount += cleaned.redactedCount;
  s = cleaned.text;

  // Local session fragments and file links are not HTTP URLs. Remove their
  // destinations before the ordinary path matcher can leave a partial link.
  s = s.replace(/(?:#local_[a-z0-9_-]+|file:\/\/[^\s)\]>"'\x60，。；）]+)/gi, () => {
    redactedCount++;
    breakdown.url++;
    return extra.url;
  });

  // Relative workspace paths (including truncated drive paths) in evidence.
  s = s.replace(/(?<![\w:/])(?:\.{0,2}[/\\])?(?:[\w.-]+[/\\])+[\w.-]+\.[a-z][\w-]{0,12}\b|(?<![\w:/])\/[A-Za-z][\w.-]+(?:\/[\w.-]+)+/gi, () => {
    redactedCount++;
    breakdown.path++;
    return extra.path;
  });

  const proj = String(project || '').trim();
  if (proj.length >= 3) {
    const projRe = new RegExp(escapeRe(proj), 'gi');
    s = s.replace(projRe, () => {
      redactedCount++;
      breakdown.project++;
      return tags.project;
    });
  }

  // Localize the secret placeholder produced by scrub() after URLs/emails/handles are handled,
  // so a URL containing a redacted token is still replaced as a whole.
  s = s.replace(/\[REDACTED(?:\s[^\]]*)?\]/g, () => tags.secret);

  return { text: s, redactedCount, breakdown };
}
