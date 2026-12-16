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
import { redactSecrets } from './redaction.mjs';

// The secret rules live in redaction.mjs so the website and RageRadar redact with the same list.
export { redactSecrets };

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The home folder becomes ~, other users' names in standard home paths become <user>. */
export function shortenPaths(text, home = os.homedir()) {
  let s = String(text ?? '');
  if (home) {
    const variants = new Set([home, home.replace(/\\/g, '/'), home.replace(/\//g, '\\')]);
    for (const v of variants) s = s.replace(new RegExp(escapeRe(v), process.platform === 'win32' ? 'gi' : 'g'), '~');
  }
  return s
    .replace(/\b([A-Za-z]:[\\/]Users[\\/])[^\\/\s"'`]+/g, '$1<user>')
    .replace(/(\/(?:home|Users)\/)[^/\s"'`]+/g, '$1<user>');
}

export function scrub(text, { literals = [], home } = {}) {
  return shortenPaths(redactSecrets(text, literals), home);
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
  const file = input.split('\n')[0].trim().slice(0, 160);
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
 * The input and output of one tool call as they may leave the machine.
 * @returns {{ input: string, output: string }}
 */
export function actionForJudge(action, { mode = 'standard', literals = [], inputMax = 260, outputMax = 420, clip }) {
  const rawIn = String(action.input || '').trim();
  const rawOut = String(action.output || '').trim();
  const edit = isEdit(action.name) || isPatchCommand(rawIn);
  let input;
  if (mode === 'strict') input = edit ? describeEdit(action) : clip(scrub(rawIn.split('\n')[0], { literals }), 160);
  else input = clip(scrub(rawIn, { literals }), inputMax);

  let output;
  if (!rawOut) output = '';
  else if (isContentView(action)) output = `(文件内容未发送，共 ${lineCount(rawOut)} 行)`;
  else if (mode === 'strict') {
    const verdict = rawOut.split('\n').filter((l) => VERDICT_LINE.test(l)).slice(-3).map((l) => clip(scrub(l.trim(), { literals }), 160));
    output = verdict.length ? verdict.join('\n') : `(输出 ${lineCount(rawOut)} 行未发送)`;
  } else output = clip(trimCode(scrub(rawOut, { literals }), mode), outputMax);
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
