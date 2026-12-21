import { goTo } from './dashboard-navigation.mjs';
// Zero-config first-run acceptance: with no provider configured, the dashboard plays a recorded
// supervision run (claim -> check -> roast -> pushback -> rework -> result) instead of hiding the
// preview and dead-ending at a paywall. The replay is server-supplied sample data, never a model call.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';

const env = isolate('dashboard-replay');
process.env.FUCKPILOT_NO_HOTKEY = '1';
delete process.env.DEEPSEEK_API_KEY;
delete process.env.DEEPSEEK_OFFICIAL_API_KEY;
delete process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY;
for (const k of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'FUCKPILOT_GEMINI_DIR', 'FUCKPILOT_CURSOR_DIR', 'APPDATA', 'XDG_CONFIG_HOME']) {
  if (env[k]) process.env[k] = env[k];
}

const repo = path.resolve(import.meta.dirname, '../..');
const scriptPath = path.join(repo, 'bin', 'fuckpilot.mjs');

const { saveConfig } = await import('../../src/config.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

saveConfig({
  installedScript: scriptPath,
  provider: 'deepseek',
  uiLanguage: 'zh',
  sessionCooldownSec: 0,
});

const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;

function qaScreenshotPath(filename) {
  const out = process.env.FUCKPILOT_QA_OUT;
  if (!out) return null;
  fs.mkdirSync(out, { recursive: true });
  return path.join(out, filename);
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

const browser = await chromium.launch({ channel: 'chromium', headless: true });
const consoleErrors = [];
const pageErrors = [];
const failedResponses = [];

async function assertZeroOverflow(page, label) {
  const { sw, cw } = await page.evaluate(() => ({
    sw: document.documentElement.scrollWidth,
    cw: document.documentElement.clientWidth,
  }));
  assert.ok(sw <= cw + 1, `${label}: horizontal overflow ${sw} > ${cw}`);
}

try {
  // ---------- 1. Server contract: /api/preview without a key returns sample replay ----------
  await step('GET /api/preview with no key returns a recorded replay, not a model call', async () => {
    const html = await (await fetch(baseUrl)).text();
    const token = /<meta name="fp-token" content="([^"]+)"/.exec(html)?.[1];
    assert.ok(token, 'dashboard exposes fp-token');
    const t0 = performance.now();
    const call = (lang) => fetch(`${baseUrl}/api/preview`, {
      method: 'POST',
      headers: { 'x-fuckpilot-token': token, 'Content-Type': 'application/json', Origin: baseUrl },
      body: JSON.stringify({ lang }),
    });
    const res = await call('zh');
    const ms = performance.now() - t0;
    const body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.replay, true);
    assert.equal(body.replayData.source.live, false);
    assert.equal(body.replayData.source.recorded, true);
    assert.equal(body.replayData.steps.length, 6);
    assert.deepEqual(body.replayData.steps.map((s) => s.id), ['claim', 'check', 'roast', 'pushback', 'rework', 'result']);
    assert.match(body.replayData.steps.find((s) => s.id === 'claim').text, /测试全部通过/);
    assert.match(body.replayData.steps.find((s) => s.id === 'roast').text, /测试都没跑/);
    assert.ok(ms < 1500, `replay preview answered in ${ms.toFixed(1)} ms`);
    const en = await (await call('en')).json();
    assert.equal(en.replay, true);
    assert.match(en.replayData.steps.find((s) => s.id === 'claim').text, /all tests pass/i);
  });

  // ---------- 2. Desktop browser: no-key entry, step-through, finish, configure ----------
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  page.on('pageerror', (err) => pageErrors.push(err.message));
  page.on('response', (res) => { if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`); });

  await step('No-key first view: preview is visible, entry is enabled, no dead end', async () => {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('#main-card #replay-watch');
    assert.equal(await page.locator('#main-card:is([data-home=connect], [data-home=local])').isVisible(), true);
    assert.equal(await page.locator('#replay-watch').isDisabled(), false);
    assert.equal(await page.locator('#replay-watch').textContent(), '看真实回放');
    assert.match(await page.locator('#demo-caption').textContent(), /本地试骂/);
    assert.equal(await page.locator('#key').isVisible(), true);
    assert.equal(await page.locator('#choose-provider').isVisible(), true);
    assert.equal(await page.locator('#feedback-card').isVisible(), false);
  });

  await step('Click entry: recorded replay opens at step 1 with honest labelling', async () => {
    const previewWait = page.waitForResponse((r) => r.url().includes('/api/preview'));
    await page.locator('#replay-watch').click();
    const res = await previewWait;
    assert.equal((await res.json()).replay, true);
    await page.waitForSelector('.replay[data-sample-replay]');
    const info = await page.evaluate(() => ({
      shown: Number(document.querySelector('.replay').dataset.replayShown),
      total: Number(document.querySelector('.replay').dataset.replayTotal),
      visible: [...document.querySelectorAll('.replay-step')].filter((el) => !el.hidden).length,
      badge: document.querySelector('.replay-badge').textContent,
      source: document.querySelector('.replay-source').getAttribute('href'),
      note: document.querySelector('.replay-note').textContent,
      next: document.querySelector('#replay-next')?.textContent,
      progress: document.querySelector('.replay-progress')?.textContent,
      active: document.activeElement?.id,
    }));
    assert.equal(info.shown, 1);
    assert.equal(info.total, 6);
    assert.equal(info.visible, 1);
    assert.equal(info.badge, '真实录制回放 · 非实时模型调用');
    assert.match(info.source, /claude-code-lazy\.json$/);
    assert.match(info.note, /不是现在调用模型生成的/);
    assert.equal(info.progress, '第 1 / 6 步');
    assert.equal(info.next, '② 查一下它真干了什么');
    assert.equal(info.active, 'replay-next', 'focus moves to the next-step button');
    await page.waitForTimeout(380);
    const shot = qaScreenshotPath('replay-zh-step1.png');
    if (shot) await page.screenshot({ path: shot });
  });

  await step('Step button walks all six recorded steps: claim -> check -> roast -> pushback -> rework -> result', async () => {
    const expectedNext = ['③ 让 FuckPilot 开骂', '④ 看它怎么解释', '⑤ 看它返工', '⑥ 看最终结果'];
    for (let i = 0; i < 4; i++) {
      await page.locator('#replay-next').click();
      assert.equal(await page.locator('.replay').getAttribute('data-replay-shown'), String(i + 2));
      assert.equal(await page.locator('#replay-next').textContent(), expectedNext[i]);
      if (i === 1) {
        const roast = await page.locator('.replay-step[data-replay-step="2"] .replay-text').textContent();
        assert.match(roast, /测试都没跑/);
        await page.waitForTimeout(380);
        const shot = qaScreenshotPath('replay-zh-roast.png');
        if (shot) await page.screenshot({ path: shot });
      }
    }
    assert.equal(await page.locator('.replay-progress').textContent(), '第 5 / 6 步');
    await page.locator('#replay-next').click();
    const done = await page.evaluate(() => ({
      shown: document.querySelector('.replay').dataset.replayShown,
      visible: [...document.querySelectorAll('.replay-step')].filter((el) => !el.hidden).length,
      next: Boolean(document.querySelector('#replay-next')),
      tag: document.querySelector('.replay-result .tag')?.textContent,
      proof: document.querySelectorAll('.replay-proof li').length,
      cta: document.querySelector('.replay-cta')?.textContent,
      cfg: document.querySelector('#replay-config')?.textContent,
      active: document.activeElement?.id,
      lastStep: document.querySelector('.replay-step[data-replay-step="5"] .replay-text')?.textContent,
    }));
    assert.equal(done.shown, '6');
    assert.equal(done.visible, 6);
    assert.equal(done.next, false, 'next button gone after the last step');
    assert.equal(done.tag, '5/5 测试通过');
    assert.equal(done.proof, 5);
    assert.match(done.cta, /这是回放。配置模型后/);
    assert.equal(done.cfg, '配置模型，亲自试一次');
    assert.equal(done.active, 'replay-config');
    assert.match(done.lastStep, /5\/5 全过/);
    await page.waitForTimeout(380);
    const shot = qaScreenshotPath('replay-zh-result.png');
    if (shot) await page.screenshot({ path: shot });
  });

  await step('Replay takes one reading column; setup, controls and simulation do not compete for space', async () => {
    const feedback = await page.locator('#feedback-card').boundingBox();
    assert.ok(feedback.width >= 640 && feedback.width <= 840);
    assert.equal(await page.locator('#anger-card').isVisible(), false);
    for (const id of ['#main-card', '#setup', '#log-card', '#master']) {
      assert.equal(await page.locator(id).isVisible(), true, id);
    }
    await assertZeroOverflow(page, 'full replay');
  });

  await step('Connect from the replay without leaving home', async () => {
    await page.locator('#replay-config').click();
    await page.waitForFunction(() => document.activeElement?.id === 'key');
    assert.equal(await page.locator('body').getAttribute('data-tab'), 'overview');
    assert.equal(await page.locator('#feedback-card').isVisible(), false);
  });

  await step('Show-all button reveals the whole recording in one click', async () => {
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-tab-btn="overview"]').click();
    await page.waitForSelector('#main-card #try');
    await page.locator('#replay-watch').click();
    await page.waitForSelector('#replay-all');
    await page.locator('#replay-all').click();
    assert.equal(await page.locator('.replay').getAttribute('data-replay-shown'), '6');
    assert.equal(await page.locator('.replay-step:not([hidden])').count(), 6);
    assert.equal(await page.locator('.replay-result .tag').textContent(), '5/5 测试通过');
  });

  await step('EN and ES locales: entry, steps, result and CTA are fully translated (no raw keys)', async () => {
    await goTo(page, 'preferences');
    await page.locator('#cfg-ui-lang').selectOption('en');
    await page.waitForFunction(() => document.querySelector('#workspace-tabs [data-tab-btn=overview]').textContent === 'Home');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-tab-btn="overview"]').click();
    await page.waitForFunction(() => document.querySelector('#replay-watch')?.textContent === 'Replay');
    await page.locator('#main-card #try').waitFor({ state: 'visible' });
    assert.match(await page.locator('#demo-caption').textContent(), /Local demo/);
    await page.locator('#replay-watch').click();
    await page.waitForSelector('.replay');
    const en = await page.evaluate(() => document.querySelector('.replay').textContent);
    assert.match(en, /Recorded replay/);
    assert.match(en, /Check what it actually did/);
    assert.equal(/replayTry|replayNext_|replayConfig|replaySource/.test(en), false, 'no raw keys in EN replay');
    await page.locator('#replay-all').click();
    const enDone = await page.locator('.replay').textContent();
    assert.match(enDone, /Configure a model and try it for real/);
    assert.match(enDone, /all tests pass/i);
    await page.waitForTimeout(380);
    const shotEn = qaScreenshotPath('replay-en-result.png');
    if (shotEn) await page.screenshot({ path: shotEn });

    await goTo(page, 'preferences');
    await page.locator('#cfg-ui-lang').selectOption('es-ES');
    await page.waitForFunction(() => document.querySelector('#workspace-tabs [data-tab-btn=overview]').textContent === 'Inicio');
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-tab-btn="overview"]').click();
    await page.waitForFunction(() => document.querySelector('#replay-watch')?.textContent === 'Grabación');
    await page.locator('#main-card #try').waitFor({ state: 'visible' });
    await page.locator('#replay-watch').click();
    await page.waitForSelector('.replay');
    const es = await page.evaluate(() => document.querySelector('.replay').textContent);
    assert.match(es, /Repetición de una grabación real/);
    assert.match(es, /FuckPilot le suelta la bronca/);
    assert.equal(/replayTry|replayNext_|replayConfig|replaySource/.test(es), false, 'no raw keys in ES replay');
  });

  await step('Mobile 390x844: replay entry and open replay have 0px horizontal overflow', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-tab-btn="overview"]').click();
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForSelector('#main-card #try');
    await assertZeroOverflow(page, 'overview entry mobile');
    await page.locator('#replay-watch').click();
    await page.waitForSelector('.replay');
    await assertZeroOverflow(page, 'replay step 1 mobile');
    await page.locator('#replay-all').click();
    await assertZeroOverflow(page, 'replay finished mobile');
    const shot = qaScreenshotPath('replay-mobile-result.png');
    if (shot) await page.screenshot({ path: shot, fullPage: false });
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  await step('No page errors or failed HTTP responses in the main flow', async () => {
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    assert.deepEqual(failedResponses, []);
  });
  await context.close();

  // ---------- 3. Desktop startup opens the direct controls. Replay is optional. ----------
  const dctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await dctx.addInitScript(() => {
    window.fuckpilotDesktop = {
      platform: 'win32',
      arch: 'x64',
      version: '1.2.1',
      isAppImage: false,
      getInfo: async () => ({ version: '1.2.1', autostart: true, updateState: null }),
      setAutostart: async (enabled) => ({ ok: true, enabled: Boolean(enabled) }),
      checkUpdate: async () => ({ status: 'current', currentVersion: '1.2.1', latestVersion: '1.2.1', error: null }),
      downloadUpdate: async () => ({ ok: true }),
      onUpdateProgress: () => () => {},
      onUpdateState: () => () => {},
      onAdaptersChanged: () => () => {},
      rescanAgents: async () => ({ ok: true, wired: [] }),
      hideToTray: async () => ({ ok: true }),
      openPath: async () => ({ ok: true }),
      openExternal: async () => ({ ok: true }),
      uninstall: async () => ({ removed: true }),
      ackOnboarding: async () => ({ ok: true }),
      ackCodexTrust: async () => ({ ok: true }),
      setPet: async () => ({ ok: true, pet: null }),
      resetPetPosition: async () => ({ ok: true, pet: null }),
      openPetPreview: async () => ({ ok: true }),
    };
  });
  const dp = await dctx.newPage();
  const dErrors = [];
  dp.on('pageerror', (err) => dErrors.push(err.message));

  await step('Desktop starts ready to operate, with an optional inline replay', async () => {
    await dp.goto(baseUrl, { waitUntil: 'networkidle' });
    await dp.waitForSelector('body.ready');
    assert.equal(await dp.locator('#desktop-onboarding').count(), 0);
    for (const id of ['#master','#fire','#personas','#quick-roast','#log-card']) {
      assert.equal(await dp.locator(id).isVisible(), true);
    }
    await dp.click('#replay-watch');
    await dp.waitForSelector('.replay[data-sample-replay]');
    assert.equal(await dp.locator('body').getAttribute('data-tab'), 'overview');
    assert.equal(await dp.locator('.replay').getAttribute('data-replay-shown'), '1');
    await dp.click('#replay-watch');
    assert.equal(await dp.locator('#feedback-card').isVisible(), false);
    assert.deepEqual(dErrors, []);
  });
  await dctx.close();
} finally {
  await browser.close();
  await srv.close();
  env.cleanup();
}

const failed = results.filter((r) => !r.ok);
console.log(`\ndashboard zero-config replay e2e: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);