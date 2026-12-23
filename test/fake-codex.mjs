// Stands in for `codex app-server` in offline tests: lists the hooks of $CODEX_HOME/hooks.json, keeps approvals in
// config.toml under the place of the hook, and compares hashes, as measured with Codex 0.167 to 0.180.
// The real Codex is used by test/e2e/codex-live.mjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const home = process.env.CODEX_HOME;
const hooksFile = path.join(home, 'hooks.json');
const toml = path.join(home, 'config.toml');
const mood = process.env.FAKE_CODEX || '';
if (process.env.FAKE_CODEX_LOG) fs.appendFileSync(process.env.FAKE_CODEX_LOG, 'started\n');
if (mood === 'crash') process.exit(3);

const read = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return ''; } };
const header = (key) => `[hooks.state.'${key}']`;
function approvals() {
  const out = {};
  for (const part of read(toml).split(/\r?\n(?=\[)/)) {
    const key = /^\[hooks\.state\.'(.*)'\]/.exec(part.trim())?.[1];
    if (key) out[key] = { hash: /trusted_hash = "(.*)"/.exec(part)?.[1], enabled: !/enabled = false/.test(part) };
  }
  return out;
}
function hooks() {
  if (mood === 'off') return [];
  const known = approvals();
  return Object.entries(JSON.parse(read(hooksFile) || '{}').hooks || {}).flatMap(([event, groups]) => groups.flatMap((group, i) => group.hooks.map((hook, j) => {
    const key = `${hooksFile}:${event.replace(/(?!^)[A-Z]/g, (c) => `_${c}`).toLowerCase()}:${i}:${j}`;
    const currentHash = `sha256:${crypto.createHash('sha256').update(JSON.stringify([event, group.matcher, hook])).digest('hex')}`;
    const said = known[key];
    return { key, eventName: event[0].toLowerCase() + event.slice(1), handlerType: 'command', command: hook.command, sourcePath: hooksFile, isManaged: false, currentHash,
      enabled: said?.enabled ?? true, trustStatus: !said?.hash ? 'untrusted' : said.hash === currentHash ? 'trusted' : 'modified' };
  })));
}
function write(edits) {
  for (const { keyPath, value } of edits) {
    if (keyPath !== 'hooks.state') throw new Error(`unexpected ${keyPath}`);
    for (const [key, said] of Object.entries(value)) {
      const parts = read(toml).split(/\n(?=\[)/).filter((p) => p.trim() && !p.trim().startsWith(header(key)));
      const old = approvals()[key];
      const enabled = said.enabled ?? old?.enabled ?? true;
      parts.push(`${header(key)}\ntrusted_hash = "${said.trusted_hash ?? old?.hash}"\n${enabled ? '' : 'enabled = false\n'}`);
      fs.writeFileSync(toml, parts.map((p) => p.trimEnd()).join('\n\n') + '\n');
    }
  }
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (id === undefined || mood === 'hang') return;
  const answer = (body) => setTimeout(() => process.stdout.write(`${JSON.stringify({ id, ...body })}\n`), mood === 'slow' ? 1000 : 0);
  if (method === 'initialize') answer({ result: { userAgent: 'fake' } });
  else if (method === 'hooks/list') answer({ result: { data: params.cwds.map((cwd) => ({ cwd, hooks: hooks(), warnings: [], errors: [] })) } });
  else if (method === 'config/batchWrite') {
    if (mood === 'refuse') return answer({ error: { code: -32600, message: 'config is managed' } });
    write(params.edits);
    answer({ result: { status: 'ok' } });
  } else answer({ error: { code: -32601, message: 'unknown method' } });
}).on('close', () => { if (mood !== 'hang') process.exit(0); });
if (mood === 'hang') setInterval(() => {}, 1000);
