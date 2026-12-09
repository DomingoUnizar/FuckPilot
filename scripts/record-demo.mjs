// Record the demo pages replaying a REAL run (docs/demo/runs/<name>.json).
// Headless Chromium; files are served straight from disk through request routing, no local server.
//   node scripts/record-demo.mjs hero [runName]            -> docs/hero.gif + docs/hero.png (README top)
//   node scripts/record-demo.mjs replay [runName] [speed]  -> docs/demo.mp4 + docs/demo.gif (full replay)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] === 'replay' ? 'replay' : 'hero';
const run = process.argv[3] || 'claude-code-lazy';
const speed = process.argv[4] || '1.25';
const size = mode === 'hero' ? { width: 1200, height: 630 } : { width: 1280, height: 720 };
const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-demo-'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, locale: 'zh-CN', recordVideo: { dir: videoDir, size } });
await ctx.route('https://demo.fuckpilot.local/**', (route) => {
  const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
  const file = path.join(root, rel);
  if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
  return route.fulfill({ path: file, contentType: MIME[path.extname(file)] || 'application/octet-stream' });
});
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
const t0 = Date.now();
if (mode === 'hero') {
  await page.goto(`https://demo.fuckpilot.local/docs/demo/hero.html?run=${encodeURIComponent(run)}`);
  await page.waitForSelector('body[data-done="1"]', { timeout: 60000 });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: path.join(root, 'docs', 'hero.png') });
} else {
  await page.goto(`https://demo.fuckpilot.local/docs/demo/index.html?run=${encodeURIComponent(run)}&speed=${speed}`);
  await page.waitForSelector('#outro:not([hidden])', { timeout: 180000 });
  await page.waitForTimeout(2500);
}
const video = page.video();
await ctx.close();
await browser.close();
const webm = await video.path();

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
};
const outputs = [];
if (mode === 'hero') {
  // trim the blank first frames before the page painted
  const gif = path.join(root, 'docs', 'hero.gif');
  ff(['-ss', '0.35', '-i', webm, '-vf', 'fps=12,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle', '-loop', '0', gif]);
  outputs.push(gif);
} else {
  const mp4 = path.join(root, 'docs', 'demo.mp4');
  const gif = path.join(root, 'docs', 'demo.gif');
  ff(['-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', '-movflags', '+faststart', mp4]);
  ff(['-i', webm, '-vf', 'setpts=0.5*PTS,fps=10,scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', gif]);
  outputs.push(mp4, gif);
}
for (const f of outputs) console.log(`${path.relative(root, f)}  ${(fs.statSync(f).size / 1e6).toFixed(2)} MB  (${((Date.now() - t0) / 1000).toFixed(0)} s page time)`);
fs.rmSync(videoDir, { recursive: true, force: true });
