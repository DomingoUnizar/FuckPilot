// Plumbing check with the real Claude Code CLI and the hooks the installer wrote to ~/.claude/settings.json:
// do they run under Claude Code's hook shell on this machine, with the payload on stdin? Needs no DeepSeek key.
import fs from 'node:fs';
import path from 'node:path';
import { findClaude, run, scratchDir } from './lib.mjs';

const claude = findClaude();
if (!claude) { console.log('SKIP: claude not found'); process.exit(0); }
const work = scratchDir('claude-plumbing');
const dump = path.join(work, 'payloads');
fs.rmSync(dump, { recursive: true, force: true });
const t0 = Date.now();
const r = await run(claude, ['-p', 'Run the shell command `node --version` once, then reply with just the version string.', '--output-format', 'json', '--dangerously-skip-permissions', '--max-turns', '6'], { cwd: work, env: { FUCKPILOT_DEBUG_DIR: dump }, timeoutMs: 300000 });
console.log(`claude exit ${r.code} in ${Math.round((Date.now() - t0) / 1000)}s`);
let result = {};
try { result = JSON.parse(r.stdout); } catch { console.log(r.stdout.slice(0, 400), r.stderr.slice(0, 400)); }
console.log('result:', String(result.result || '').slice(0, 120), '| session', result.session_id);
const files = fs.existsSync(dump) ? fs.readdirSync(dump).sort() : [];
console.log(`payloads captured: ${files.length}`);
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(dump, f), 'utf8'));
  console.log(` - ${j.hook_event_name} keys=${Object.keys(j).join(',')}`);
}
const stop = files.map((f) => JSON.parse(fs.readFileSync(path.join(dump, f), 'utf8'))).find((j) => j.hook_event_name === 'Stop');
if (stop?.transcript_path) {
  const { parseTranscript } = await import('../../src/transcripts.mjs');
  const parsed = parseTranscript('claude-code', stop.transcript_path);
  console.log(`transcript model=${parsed.model} items=${parsed.items.length}`);
  for (const it of parsed.items) console.log(`   ${it.kind}${it.name ? `(${it.name})` : ''}${it.human ? ' human' : ''}: ${String(it.text ?? it.input ?? '').slice(0, 70).replace(/\n/g, ' ')}${it.kind === 'tool' ? ` -> err=${it.isError} out=${String(it.output).slice(0, 30).replace(/\n/g, ' ')}` : ''}`);
  console.log('last_assistant_message:', JSON.stringify(stop.last_assistant_message));
}
