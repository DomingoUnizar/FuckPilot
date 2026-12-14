// Failure injection for a disposable Antigravity CLI session only. Forward the
// client's own stdin to the production hook and close the read end of the pipe.
// The OS must actually reject the write. Never generate a hook response here.
import { spawn } from 'node:child_process';
import { SCRIPT } from './lib.mjs';
if (!process.env.FUCKPILOT_NO_REVIVE || !process.env.FUCKPILOT_HOME?.includes('delivery-antigravity-')) {
  throw new Error('isolated_delivery_run_required');
}
const child = spawn(process.execPath, [SCRIPT, 'hook', 'antigravity'], {
  stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true,
});
child.stdout.destroy();
process.stdin.pipe(child.stdin);
child.once('close', code => { process.exitCode = code ?? 1; });
