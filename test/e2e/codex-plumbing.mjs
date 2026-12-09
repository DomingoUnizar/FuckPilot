// Plumbing check with the real Codex CLI: do our hooks fire under Codex's shell, get the payload
// on stdin, and parse the real transcript? Needs no DeepSeek key (the engine stops at no_key).
import fs from 'node:fs';
import path from 'node:path';
import { findCodex, hookCmd, run, scratchDir, codexHookOverrides } from './lib.mjs';

const codex = findCodex();
if (!codex) {
  console.log('SKIP: codex not found');
  process.exit(0);
}
const work = scratchDir('codex-plumbing');
const dump = path.join(work, 'payloads');
fs.rmSync(dump, { recursive: true, force: true });
const fphome = path.join(work, 'fphome');

const args = [
  'exec',
  '--dangerously-bypass-hook-trust',
  '--skip-git-repo-check',
  ...codexHookOverrides(hookCmd('codex')),
  'Run the shell command `node --version` once, then reply with just the version string.',
];
const t0 = Date.now();
const r = await run(codex, args, { cwd: work, env: { FUCKPILOT_HOME: fphome, FUCKPILOT_DEBUG_DIR: dump }, timeoutMs: 300000 });
console.log(`codex exit ${r.code} in ${Math.round((Date.now() - t0) / 1000)}s`);
console.log(r.stdout.split('\n').slice(-12).join('\n'));
if (r.code !== 0) console.log(r.stderr.slice(-2000));

const files = fs.existsSync(dump) ? fs.readdirSync(dump).sort() : [];
console.log(`payloads captured: ${files.length}`);
for (const f of files) {
  const j = JSON.parse(fs.readFileSync(path.join(dump, f), 'utf8'));
  console.log(` - ${j.hook_event_name} keys=${Object.keys(j).join(',')}`);
}
const stop = files.map((f) => JSON.parse(fs.readFileSync(path.join(dump, f), 'utf8'))).find((j) => j.hook_event_name === 'Stop');
if (stop?.transcript_path) {
  const { parseTranscript } = await import('../../src/transcripts.mjs');
  const parsed = parseTranscript('codex', stop.transcript_path);
  console.log(`transcript ${stop.transcript_path}\n model=${parsed.model} items=${parsed.items.length}`);
  for (const it of parsed.items) console.log(`   ${it.kind}${it.name ? `(${it.name})` : ''}${it.human ? ' human' : ''}: ${String(it.text ?? it.input ?? '').slice(0, 80).replace(/\n/g, ' ')}${it.kind === 'tool' ? ` -> exit=${it.exitCode} err=${it.isError} out=${String(it.output).slice(0, 40).replace(/\n/g, ' ')}` : ''}`);
}
const hookLog = path.join(fphome, 'logs', 'hook.log');
if (fs.existsSync(hookLog)) console.log('hook.log:\n' + fs.readFileSync(hookLog, 'utf8').slice(-1500));
