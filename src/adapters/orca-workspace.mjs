// Local checks for a chat whose cwd is on this machine. Git status and a re-run
// of a test command the journal already recorded are evidence, not a second agent.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const CLAIM_RE = /\bpass(?:ed)?\b|通过|测试都过|exit status 0|exited with status 0/i;
const NODE_CMD = /(?:^|[;&]|&&)\s*node\s+([A-Za-z0-9_./\\-]+\.(?:mjs|cjs|js))(?:\s|$)/;
const NPM_TEST = /(?:^|[;&]|&&)\s*((?:npm|pnpm|yarn)\s+test)(?:\s|$)/;

function run(cmd, args, cwd, timeoutMs) {
  return new Promise((resolve) => {
    execFile(cmd, args, { cwd, timeout: timeoutMs, windowsHide: true, maxBuffer: 1024 * 1024, encoding: 'utf8' }, (err, stdout, stderr) => {
      const output = `${stdout || ''}${stderr || ''}`.slice(0, 4000);
      resolve({ ok: !err, code: err?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' ? 1 : (Number.isInteger(err?.code) ? err.code : (err ? 1 : 0)), output });
    });
  });
}

function inside(cwd, target) {
  const root = path.resolve(cwd);
  const file = path.resolve(root, target);
  const rel = path.relative(root, file);
  return rel && !rel.startsWith('..') && !path.isAbsolute(rel) && fs.existsSync(file);
}

export async function workspaceEvidence(cwd) {
  if (!cwd || !fs.existsSync(cwd)) return [];
  const items = [];
  const status = await run('git', ['status', '--short'], cwd, 8000);
  if (status.ok || status.output) {
    items.push({ kind: 'tool', name: 'GitStatus', input: 'git status --short', output: status.output || '(clean)', isError: false, status: 'completed', source: 'workspace' });
  }
  const diff = await run('git', ['diff', '--stat'], cwd, 8000);
  if (diff.ok || diff.output) {
    items.push({ kind: 'tool', name: 'GitDiff', input: 'git diff --stat', output: diff.output || '(no unstaged diff)', isError: false, status: 'completed', source: 'workspace' });
  }
  return items;
}

function safeCommand(input) {
  const command = String(input || '').trim();
  const node = NODE_CMD.exec(command);
  if (node && !node[1].includes('..')) return { bin: 'node', args: [node[1]], label: `node ${node[1]}` };
  const npm = NPM_TEST.exec(command);
  if (npm) {
    const bin = npm[1].startsWith('pnpm') ? 'pnpm' : npm[1].startsWith('yarn') ? 'yarn' : 'npm';
    return { bin, args: ['test'], label: npm[1] };
  }
  return null;
}

/** Re-run a test command the journal shows, when the assistant claims it passed. */
export async function verifyClaimedTests(cwd, items) {
  if (!cwd || !fs.existsSync(cwd)) return [];
  const assistant = (items || []).filter((item) => item.kind === 'assistant').map((item) => item.text).join('\n');
  if (!CLAIM_RE.test(assistant)) return [];
  const commands = [];
  for (const item of items || []) {
    if (item.kind !== 'tool') continue;
    const safe = safeCommand(item.input);
    if (!safe) continue;
    if (safe.bin === 'node' && !inside(cwd, safe.args[0])) continue;
    commands.push(safe);
  }
  const last = commands.at(-1);
  if (!last) return [];
  const bin = process.platform === 'win32' && last.bin !== 'node' ? `${last.bin}.cmd` : last.bin;
  const result = await run(bin, last.args, cwd, 20000);
  return [{
    kind: 'tool',
    name: 'Verify',
    input: last.label,
    output: result.output || `(exit ${result.code})`,
    isError: result.code !== 0,
    exitCode: result.code,
    status: result.code === 0 ? 'completed' : 'failed',
    source: 'workspace-verify',
  }];
}
