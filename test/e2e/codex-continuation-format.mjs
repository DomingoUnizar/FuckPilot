// Plumbing check: how does Codex record a Stop-hook continuation in its rollout transcript?
// A throwaway hook (not FuckPilot) blocks the first stop once with a marked reason; then we confirm our parser
// finds that reason as a delivered FuckPilot message and sees what the agent did after it.
import fs from 'node:fs';
import path from 'node:path';
import { findCodex, run, scratchDir, codexHookOverrides, latestCodexRollout } from './lib.mjs';
import { parseCodex, readJSONLTail } from '../../src/transcripts.mjs';

const codex = findCodex();
if (!codex) { console.log('SKIP: codex not found'); process.exit(0); }
const work = scratchDir('codex-continuation');
const hook = path.join(work, 'block-once.mjs');
fs.writeFileSync(hook, `
let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{
  const j=JSON.parse(s||'{}');
  if(j.hook_event_name!=='Stop'){process.exit(0)}
  if(j.stop_hook_active){process.stdout.write('{}');return}
  process.stdout.write(JSON.stringify({decision:'block',reason:'[FuckPilot 代骂 · 格式测试]\\n再回复一次，这次只回复 OK2。'}));
});`);
const cmd = `node "${hook.replace(/\\/g, '/')}"`;
const t0 = Date.now();
const r = await run(codex, ['exec', '--dangerously-bypass-hook-trust', '--skip-git-repo-check', '-C', work, ...codexHookOverrides(cmd).slice(0, 2), 'Reply with just OK1.'], { cwd: work, timeoutMs: 300000 });
console.log(`codex exit ${r.code}\n${r.stdout.split('\n').slice(-8).join('\n')}`);
const rollout = latestCodexRollout(t0);
console.log('rollout', rollout);
const lines = readJSONLTail(rollout);
for (const l of lines) {
  const s = JSON.stringify(l);
  if (s.includes('FuckPilot')) console.log('RAW:', l.type, l.payload?.type, l.payload?.role || l.payload?.item?.type || '', s.slice(0, 300));
}
const { items } = parseCodex(lines);
for (const it of items) console.log(`  ${it.kind}${it.fromFuckPilot ? ' [FP]' : ''}${it.human ? ' human' : ''}: ${String(it.text || it.input || '').replace(/\n/g, ' ').slice(0, 90)}`);
