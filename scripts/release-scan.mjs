// Pre-release scan: secrets, personal data and private-environment traces in the working tree AND the
// whole git history. Exit 1 if anything needs attention.
//   node scripts/release-scan.mjs [--extra "pattern1,pattern2"]
// --extra adds private strings that must never ship (your username, machine names, project names, ...).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...args) => execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd: root, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024 });

// obviously fake keys used by the unit tests
const ALLOWED = new Set(['sk-testkeytestkeytestkey', 'sk-abcdefghijklmnopqrstuvwx', 'sk-detecteddetecteddetected']);

// CI fetches all branches. This immutable pre-integration commit added fake
// provider credentials and an example address in four tests. Scope the exception
// to those exact values, files and commit; even the same value elsewhere must fail.
const fixtureCommit = 'd2c0ec146283df804955caa2a2e33a3fdca5366b';
const historicalFixtures = new Map([
  ['test/browser/dashboard-usability.test.mjs', ['usabilitybrowserkey1234567890', 'envdetectedkey1234567890abcd']],
  ['test/browser/rage-moments.test.mjs', ['test-SECRET-1234567890']],
  ['test/unit/meta-report.test.mjs', ['supersecretkey1234567890', 'openaitestkey1234567890']],
  ['test/unit/usability.test.mjs', ['preset-keep-000000000000', 'detected-key-1234567890abcdef',
    'recommend-test-1234567890', 'quick-setup-test-1234567890', 'cli-quickstart-1234567890']],
]);

function historicalFixture(text, index, rule, hit) {
  const start = text.lastIndexOf('\0COMMIT ', index);
  if (start < 0) return false;
  const header = text.lastIndexOf('\ndiff --git ', index);
  if (header <= start) return false;
  const file = text.slice(header, text.indexOf('\n', header + 1)).split(' b/')[1];
  const known = rule === 'email address'
    ? file === 'test/browser/rage-moments.test.mjs' && hit === ['dev', 'acme-corp.com'].join('@')
    : rule.startsWith('API key') && historicalFixtures.get(file)?.includes(hit.slice(3));
  if (!known) return false;
  if (text.startsWith(fixtureCommit, start + 8)) return true;
  // A later commit that only deletes the fake fixture line does not add a
  // secret; additions of the same values stay limited to the original commit.
  const lineStart = text.lastIndexOf('\n', index) + 1;
  return text[lineStart] === '-';
}

const RULES = [
  ['API key (sk-…)', /\bsk-[A-Za-z0-9_-]{20,}\b/g],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g],
  ['AWS access key', /\bAKIA[0-9A-Z]{16}\b/g],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/g],
  ['Slack token', /\bxox[abprs]-[A-Za-z0-9-]{10,}/g],
  ['private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/g],
  ['JWT', /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g],
  ['bearer token in text', /Bearer\s+(?!\$\{|sk-test|sk-detected)[A-Za-z0-9._-]{24,}/g],
  ['email address', /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g],
  ['home folder path', new RegExp(`(?:[A-Za-z]:[\\\\/]+Users[\\\\/]+|/home/|/Users/|[A-Za-z]--Users-|-Users-|-home-)(?:${escapeRe(os.userInfo().username)})\\b`, 'gi')],
  // a concrete path into someone's agent transcripts or scratch space (generic "~/.claude/projects" docs are fine)
  ['private agent data path', /(?:[A-Za-z]:|\/home|\/Users)[\\/]+[^\\/\s"']+[\\/]+(?:\.kiro[\\/]+crew|\.claude[\\/]+projects|\.codex[\\/]+sessions|\.gemini[\\/]+antigravity[\\/]+brain)/gi],
  ['scratch path', /[.\\/-]kiro[\\/-]+crew[\\/-]+scratch/gi],
];
const extraArg = process.argv.indexOf('--extra');
const EXTRA = extraArg > 0 ? process.argv[extraArg + 1].split(',').map((s) => s.trim()).filter(Boolean) : [];
for (const e of EXTRA) RULES.push([`private string "${e}"`, new RegExp(escapeRe(e), 'gi')]);
// strings that look like emails but are fine to ship
// cursoragent@cursor.com, noreply@anthropic.com (automation trailers) and the public PR #13
// contributor sign-off are public identities, not private addresses.
const OK_EMAIL = /(?:@(?:fuckpilot\.local|example\.(?:com|org)|users\.noreply\.github\.com)$|^i@izs\.me$|^cursoragent@cursor\.com$|^noreply@anthropic\.com$|^flaviomartil5@gmail\.com$|@2x\.png$)/i;

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scan(label, text, findings) {
  for (const [name, re] of RULES) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text))) {
      const hit = m[0];
      if (label === 'history' && historicalFixture(text, m.index, name, hit)) continue;
      if (name.startsWith('API key') && ALLOWED.has(hit)) continue;
      if (name === 'email address' && OK_EMAIL.test(hit)) continue;
      const line = text.slice(text.lastIndexOf('\n', m.index) + 1, text.indexOf('\n', m.index) > -1 ? text.indexOf('\n', m.index) : undefined);
      findings.push({ where: label, rule: name, hit: hit.length > 12 && !name.includes('path') && !name.includes('string') ? `${hit.slice(0, 6)}…(${hit.length} chars)` : hit, line: line.trim().slice(0, 160) });
    }
  }
}

const findings = [];
// 1. every file in the working tree that git would ship (text files only)
for (const f of git('ls-files', '-co', '--exclude-standard').split('\n').filter(Boolean)) {
  if (/\.(png|gif|mp4|webm|jpg|jpeg|ico|woff2?)$/i.test(f)) continue;
  let text;
  try { text = fs.readFileSync(path.join(root, f), 'utf8'); } catch { continue; }
  scan(`tree:${f}`, text, findings);
}
// 2. every patch and commit message in the history
const history = git('log', '--all', '-p', '--no-color', '--format=%x00COMMIT %H %an <%ae>%n%B');
scan('history', history, findings);
// 3. commit identities
for (const id of new Set(git('log', '--all', '--format=%an <%ae>|%cn <%ce>').split('\n').filter(Boolean).flatMap((l) => l.split('|')))) {
  console.log(`identity in history: ${id}`);
}

const binaries = git('ls-files', '-co', '--exclude-standard').split('\n').filter((f) => /\.(png|gif|mp4|webm|jpg|jpeg)$/i.test(f));
console.log(`\nbinary media to review by eye (${binaries.length}): ${binaries.join(', ') || 'none'}`);
const uniq = new Map();
for (const f of findings) uniq.set(`${f.where}|${f.rule}|${f.hit}`, f);
// Set the code and let Node finish by itself: on Linux, process.exit() right after scanning the whole history
// deadlocked with a V8 worker thread (Node 24.22) and the CI step never ended.
if (uniq.size === 0) {
  console.log('\nrelease scan: clean');
} else {
  console.log(`\nrelease scan: ${uniq.size} finding(s)`);
  for (const f of uniq.values()) console.log(`  [${f.rule}] ${f.where}: ${f.hit}\n      ${f.line}`);
  process.exitCode = 1;
}
