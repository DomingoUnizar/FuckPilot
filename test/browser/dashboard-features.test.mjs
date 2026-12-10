import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate, fakeDeepSeek } from '../unit/helpers.mjs';

const env = isolate('dash-features');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { appendRecord, updateState } = await import('../../src/store.mjs');
const { localDate } = await import('../../src/util.mjs');
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'zh', port: 0 });
saveApiKey('sk-testkeytestkeytestkey');

const now = Date.now();
const todayStr = localDate(now);
const pastTs = new Date('2026-12-08T14:30:00').getTime();

function seedRoast({ id, ts, adapter, agentName, model, roast, severity = 3 }) {
  appendRecord({
    id,
    ts,
    adapter,
    agentName,
    model,
    verdict: 'roast',
    delivered: true,
    deliveredVia: 'hook',
    severity,
    crimes: ['fake_done'],
    request: '修好测试并跑绿',
    claim: '所有测试均已通过',
    evidence: 'npm test exited 1',
    whyMad: '没跑测试就敢说过了',
    roast,
    message: `[FuckPilot 代骂]\n${roast}`,
    persona: 'zuan',
    fireLevel: 4,
    costUSD: 0.0002,
    latencyMs: 650,
  });
}

for (let i = 0; i < 6; i++) {
  seedRoast({
    id: `cw_${i}`,
    ts: now - (i + 1) * 60000,
    adapter: 'codex',
    agentName: 'ChatGPT Work',
    model: 'gpt-5',
    roast: '操，让你改完跑一遍测试，你又糊弄？',
  });
}
for (let i = 0; i < 4; i++) {
  seedRoast({
    id: `cx_${i}`,
    ts: now - (i + 10) * 60000,
    adapter: 'codex',
    agentName: 'Codex',
    model: 'codex-1',
    roast: '妈的，TODO 留着过年呢？',
  });
}
for (let i = 0; i < 2; i++) {
  seedRoast({
    id: `cc_${i}`,
    ts: now - (i + 20) * 60000,
    adapter: 'claude-code',
    agentName: 'Claude Code',
    model: 'claude-sonnet',
    roast: '你他妈怎么还没跑测试？',
  });
}
seedRoast({
  id: 'ag_0',
  ts: now - 30 * 60000,
  adapter: 'antigravity',
  agentName: 'Antigravity',
  model: 'gemini-pro',
  roast: '别废话，把报错修绿。',
});
seedRoast({
  id: 'past_0',
  ts: pastTs,
  adapter: 'claude-code',
  agentName: 'Claude Code',
  model: 'claude-sonnet',
  roast: '前天也没跑测试就喊完成，长点记性行不行？',
});

updateState((s) => {
  s.sessions['claude-code:demo'] = {
    adapter: 'claude-code',
    agentName: 'Claude Code',
    anger: 45,
    angerUpdatedAt: now,
    lastSeen: now,
  };
});

const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;
const authHeaders = { 'x-fuckpilot-token': srv.token };

const browser = await chromium.launch({ headless: true });

function parsePngDimensions(buf) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.ok(buf.length >= 24, 'PNG buffer must be at least 24 bytes');
  assert.equal(buf.subarray(0, 8).equals(sig), true, 'Downloaded file must start with PNG signature');
  assert.equal(buf.subarray(12, 16).toString('ascii'), 'IHDR', 'PNG must contain IHDR chunk');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
  };
}

const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.log(`  ✖ ${name}\n    ${err.stack || err.message}`);
  }
};

const consoleErrors = [];
const pageErrors = [];
const failedResponses = [];

function attachWatchers(page) {
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
  });
}

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await context.newPage();
  attachWatchers(page);

  await step('Desktop (1280x900): loads cleanly with 0 overflow', async () => {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('#anger-card');
    await page.waitForSelector('#voice-card');
    await page.waitForSelector('#report-card');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `expected 0px horizontal overflow on desktop, got ${overflow}`);
  });

  await step('Anger card: toggle progressive mode, cool down reset, and simulate slider to 60%', async () => {
    const modeBtn = page.locator('#anger-mode');
    assert.equal(await modeBtn.getAttribute('aria-checked'), 'false');
    await modeBtn.click();
    await page.waitForFunction(() => document.querySelector('#anger-mode')?.getAttribute('aria-checked') === 'true');

    const stRes = await fetch(`${baseUrl}/api/state`, { headers: authHeaders });
    const stJson = await stRes.json();
    assert.equal(stJson.config.angerMode, 'progressive');

    const resetBtn = page.locator('#anger-reset');
    assert.equal(await resetBtn.isVisible(), true);
    await resetBtn.click();
    await page.waitForFunction(() => document.querySelector('#anger-pct')?.textContent?.trim() === '0%');

    await page.locator('#anger-sim').evaluate((el) => {
      el.value = '60';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await page.locator('#anger-pct').textContent(), '60%');
    const quoteText = await page.locator('#anger-quote').textContent();
    assert.match(quoteText || '', /你他妈怎么还没跑测试/);
    assert.equal(await page.locator('#anger-sim-live').isVisible(), true);

    if (process.env.FUCKPILOT_QA_OUT) {
      fs.mkdirSync(process.env.FUCKPILOT_QA_OUT, { recursive: true });
      await page.screenshot({ path: path.join(process.env.FUCKPILOT_QA_OUT, 'dashboard-desktop.png'), fullPage: true });
    }

    await page.locator('#anger-sim-live').click();
    assert.equal(await page.locator('#anger-pct').textContent(), '0%');
  });

  await step('Voice card: parse 4 rants, train personal voice, verify active persona, and delete', async () => {
    const rants = [
      'User: 到底跑测试没？每次都糊弄我',
      'User: 别废话，直接把报错修好！',
      'User: 到底能不能长点心，又改错文件',
      'User: 操，别废话快点跑 npm test',
    ].join('\n');

    await page.locator('#voice-input').fill(rants);
    await page.locator('#voice-parse').click();
    await page.waitForSelector('#voice-candidates input[type="checkbox"]');
    const boxCount = await page.locator('#voice-candidates input[type="checkbox"]').count();
    assert.equal(boxCount, 4);

    ds.push({
      tone: '短句暴躁、直击要害',
      patience: 'impatient',
      catchphrases: ['到底', '别废话'],
      habits: ['上来先追问有没有跑测试'],
      avoid: ['客套话'],
      summary: '急脾气直接开喷，不讲客套',
      best_samples: ['到底跑测试没？每次都糊弄我', '别废话，直接把报错修好！'],
    });

    await page.locator('#voice-learn').click();
    await page.waitForSelector('.voice-profile');
    assert.match(await page.locator('.voice-profile').textContent(), /急脾气直接开喷/);
    assert.match(await page.locator('.voice-chips').textContent(), /到底/);
    assert.equal(await page.locator('[data-persona="personal"]').getAttribute('aria-checked'), 'true');

    await page.locator('#voice-delete').click();
    await page.waitForSelector('#voice-input');
    assert.equal(await page.locator('[data-persona="personal"]').getAttribute('aria-checked'), 'false');
  });

  await step('Daily Report card: verifies 13 roasts, 4 agent bars, date switch, and 2x PNG download', async () => {
    assert.match(await page.locator('#report-roasts-val').textContent(), /13\s*次/);
    const barNames = await page.locator('.report-bar-name').allTextContents();
    assert.deepEqual(barNames, ['ChatGPT Work', 'Codex', 'Claude Code', 'Antigravity']);

    await page.locator('#report-date').selectOption('2026-12-08');
    await page.waitForFunction(() => document.querySelector('#report-roasts-val')?.textContent?.includes('1'));
    assert.deepEqual(await page.locator('.report-bar-name').allTextContents(), ['Claude Code']);

    await page.locator('#report-date').selectOption(todayStr);
    await page.waitForFunction(() => document.querySelector('#report-roasts-val')?.textContent?.includes('13'));

    if (process.env.FUCKPILOT_QA_OUT) {
      await page.locator('#report-card').screenshot({ path: path.join(process.env.FUCKPILOT_QA_OUT, 'daily-report-card.png') });
    }

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#report-save').click(),
    ]);
    assert.equal(download.suggestedFilename(), `fuckpilot-daily-report-${todayStr}.png`);
    const dlPath = await download.path();
    const pngBuf = fs.readFileSync(dlPath);
    const { width, height } = parsePngDimensions(pngBuf);
    assert.equal(width, 2080, `expected 2x PNG width 2080, got ${width}`);
    assert.ok(height >= 1200, `expected 2x PNG height >= 1200, got ${height}`);
  });

  await step('Mobile (390x844): responsive layout with 0px horizontal overflow and bilingual switch', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `expected 0px horizontal overflow on mobile, got ${overflow}`);

    if (process.env.FUCKPILOT_QA_OUT) {
      await page.screenshot({ path: path.join(process.env.FUCKPILOT_QA_OUT, 'dashboard-mobile.png'), fullPage: true });
    }

    await page.locator('#lang').click();
    assert.equal(await page.locator('#anger-title').textContent(), 'Anger Meter');
    assert.equal(await page.locator('#voice-title').textContent(), 'My Personal Voice');
    assert.equal(await page.locator('#report-title').textContent(), 'Daily Rage Report');
    const enOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(enOverflow, 0, `expected 0px horizontal overflow in English mobile, got ${enOverflow}`);
  });

  await step('Snapshot mode (redacted, missing new fields): renders cleanly with 0 errors', async () => {
    const snapDir = path.join(env.root, 'snap-ro');
    exportSnapshot(snapDir, { redact: true });
    const stateFile = path.join(snapDir, 'state.json');
    const snapJson = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    delete snapJson.anger;
    delete snapJson.dailyReport;
    fs.writeFileSync(stateFile, JSON.stringify(snapJson, null, 2));

    const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
    const snapSrv = http.createServer((req, res) => {
      const rel = req.url === '/' ? '/index.html' : req.url.split('?')[0];
      const file = path.join(snapDir, rel.replace(/^\/+/, ''));
      if (!fs.existsSync(file)) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': mime[path.extname(file)] || 'application/octet-stream' });
      res.end(fs.readFileSync(file));
    });
    await new Promise((r) => snapSrv.listen(0, '127.0.0.1', r));
    try {
      const snapPage = await context.newPage();
      attachWatchers(snapPage);
      await snapPage.goto(`http://127.0.0.1:${snapSrv.address().port}/`, { waitUntil: 'networkidle' });
      assert.equal(await snapPage.locator('#anger-pct').textContent(), '0%');
      assert.equal(await snapPage.locator('#voice-status').textContent(), '未导入');
      assert.equal(await snapPage.locator('#report-date').isDisabled(), true);
      await snapPage.locator('#lang').click();
      assert.equal(await snapPage.locator('#voice-status').textContent(), 'Not trained');
      await snapPage.close();
    } finally {
      await new Promise((r) => snapSrv.close(r));
    }
  });

  await step('Zero console errors, pageerrors, or HTTP >= 400 responses', async () => {
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `failed HTTP responses: ${failedResponses.join('; ')}`);
  });

  await context.close();
} finally {
  await browser.close();
  await srv.close();
  await ds.close();
  env.cleanup();
}

const failed = results.filter((r) => !r.ok);
console.log(`\ndashboard features e2e: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
