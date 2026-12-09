// Plumbing check: does Chinese text reach our hook intact through Codex's PowerShell hop (stdin direction)?
// Uses the hooks the installer wrote to ~/.codex/hooks.json, with payload dumping switched on.
import fs from 'node:fs';
import path from 'node:path';
import { findCodex, run, scratchDir } from './lib.mjs';

const codex = findCodex();
if (!codex) { console.log('SKIP'); process.exit(0); }
const work = scratchDir('codex-utf8');
const dump = path.join(work, 'payloads');
fs.rmSync(dump, { recursive: true, force: true });
const r = await run(codex, ['exec', '--dangerously-bypass-hook-trust', '--skip-git-repo-check', '-C', work, '只用中文回复这句话：你好，世界。不要运行任何命令。'], { cwd: work, env: { FUCKPILOT_DEBUG_DIR: dump }, timeoutMs: 300000 });
console.log('codex exit', r.code);
for (const f of fs.existsSync(dump) ? fs.readdirSync(dump) : []) {
  const j = JSON.parse(fs.readFileSync(path.join(dump, f), 'utf8'));
  const t = j.prompt || j.last_assistant_message || '';
  console.log(j.hook_event_name, '| intact:', /你好/.test(t), '| replacement chars:', t.includes('\uFFFD'), '| codepoints:', [...t.slice(0, 8)].map((c) => c.codePointAt(0).toString(16)).join(' '));
}
