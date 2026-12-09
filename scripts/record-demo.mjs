// Record the demo pages replaying a REAL run (docs/demo/runs/<name>.json).
// Headless Chromium; files are served straight from disk through request routing, no local server.
//   node scripts/record-demo.mjs hero [runName] [outBase]            -> docs/<outBase>.gif + .png (README top)
//   node scripts/record-demo.mjs replay [runName] [speed] [outBase]  -> docs/<outBase>.mp4 + .gif (full replay)
// outBase defaults to "hero" / "demo". The page language follows the run (the user's own words).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2] === 'replay' ? 'replay' : 'hero';
const run = process.argv[3] || 'claude-code-lazy';
const speed = mode === 'replay' ? process.argv[4] || '1.25' : '1';
const outBase = (mode === 'replay' ? process.argv[5] : process.argv[4]) || (mode === 'replay' ? 'demo' : 'hero');
const size = mode === 'hero' ? { width: 1200, height: 720 } : { width: 1280, height: 720 };
const videoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-demo-'));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const evidence = JSON.parse(fs.readFileSync(path.join(root, 'docs', 'demo', 'runs', `${run}.json`), 'utf8'));
const locale = /[\u4e00-\u9fff]/.test(evidence.prompt || '') ? 'zh-CN' : 'en-US';

const browser = await chromium.launch({ headless: true });
async function context(video) {
  const ctx = await browser.newContext({ viewport: size, deviceScaleFactor: 1, locale, ...(video ? { recordVideo: { dir: videoDir, size } } : {}) });
  await ctx.route('https://demo.fuckpilot.local/**', (route) => {
    const rel = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/+/, '');
    const file = path.join(root, rel);
    if (!file.startsWith(root) || !fs.existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
    return route.fulfill({ path: file, contentType: MIME[path.extname(file)] || 'application/octet-stream' });
  });
  return ctx;
}

const ctx = await context(true);
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('page error:', e.message));
const t0 = Date.now();
if (mode === 'hero') {
  await page.goto(`https://demo.fuckpilot.local/docs/demo/hero.html?run=${encodeURIComponent(run)}`);
  await page.waitForSelector('body[data-done="1"]', { timeout: 120000 });
  await page.waitForTimeout(2200);
} else {
  await page.goto(`https://demo.fuckpilot.local/docs/demo/index.html?run=${encodeURIComponent(run)}&speed=${speed}`);
  await page.waitForSelector('#outro:not([hidden])', { timeout: 240000 });
  await page.waitForTimeout(2500);
}
const video = page.video();
await ctx.close();
const webm = await video.path();

const outputs = [];
if (mode === 'hero') {
  // the still: the first roast, fully shown (for social previews and slow connections)
  const sctx = await context(false);
  const sp = await sctx.newPage();
  await sp.goto(`https://demo.fuckpilot.local/docs/demo/hero.html?run=${encodeURIComponent(run)}&still=1`);
  await sp.waitForSelector('body[data-done="1"]', { timeout: 30000 });
  await sp.waitForTimeout(300);
  const png = path.join(root, 'docs', `${outBase}.png`);
  await sp.screenshot({ path: png });
  await sctx.close();
  outputs.push(png);
}
await browser.close();

const ff = (args) => {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
};
if (mode === 'hero') {
  // trim the blank first frames before the page painted
  const gif = path.join(root, 'docs', `${outBase}.gif`);
  // 880 px is the width the README shows it at; 8 fps keeps a ~25 s GIF of full roasts small enough for GitHub
  ff(['-ss', '0.35', '-i', webm, '-vf', 'fps=8,scale=880:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle', '-loop', '0', gif]);
  outputs.push(gif);
} else {
  const mp4 = path.join(root, 'docs', `${outBase}.mp4`);
  const gif = path.join(root, 'docs', `${outBase}.gif`);
  ff(['-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '26', '-movflags', '+faststart', mp4]);
  ff(['-i', webm, '-vf', 'setpts=0.5*PTS,fps=10,scale=900:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', gif]);
  outputs.push(mp4, gif);
}
for (const f of outputs) console.log(`${path.relative(root, f)}  ${(fs.statSync(f).size / 1e6).toFixed(2)} MB  (${((Date.now() - t0) / 1000).toFixed(0)} s page time)`);
fs.rmSync(videoDir, { recursive: true, force: true });
