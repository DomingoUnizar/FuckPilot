// UI acceptance for User Override: one-click veto in the dashboard and extension popup,
// truthful result feedback, and persisted veto state after reload.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { isolate, fakeDeepSeek } from '../unit/helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT = path.join(ROOT, 'extension');
const PORT = 24000 + (process.pid % 1000);

const env = isolate('override-ui');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { appendRecord, readRecords } = await import('../../src/store.mjs');
saveConfig({ baseUrl: ds.baseUrl, port: PORT, sessionCooldownSec: 0, uiLanguage: 'zh' });
saveApiKey('sk-testkeytestkeytestkey');

const now = Date.now();
appendRecord({
  id: 'ui-delivered', adapter: 'claude-code', agentName: 'Claude Code', sessionId: 'ui-demo',
  ts: now - 5000, verdict: 'roast', source: 'auto', severity: 4, crimes: ['fake_done'],
  request: '修好登录并跑测试', evidence: 'npm test exited 1', whyMad: '测试红着说全过',
  roast: '测试报告都能倒着读', message: '[FuckPilot roast]\n测试报告都能倒着读', summary: '测试红着说全过',
  deliveredVia: 'extension', deliveryStatus: 'confirmed', delivered: true, deliveredAt: now - 4000,
  confirmedBy: 'exact_user_turn', lang: 'zh-CN',
});
appendRecord({
  id: 'ui-pass', adapter: 'claude-code', agentName: 'Claude Code', sessionId: 'ui-demo',
  ts: now - 3000, verdict: 'pass', source: 'auto', summary: '挨骂后改好了', evidence: 'tests green', lang: 'zh-CN',
});

const { startServer } = await import('../../src/daemon/server.mjs');
const srv = await startServer({ port: PORT, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;
const auth = { 'x-fuckpilot-token': srv.token };
const browser = await chromium.launch({ headless: true });
const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-override-chrome-'));
let extContext;

try {
  // ---------- dashboard: one click on a roast, then one click on a pass ----------
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.click('#workspace-tabs [data-tab-btn=activity]');
  await page.waitForSelector('#log li');

  const roastBtn = page.locator('[data-veto-record="ui-delivered"]');
  assert.equal(await roastBtn.isVisible(), true, 'roast verdict exposes a visible veto button');
  assert.equal((await roastBtn.textContent()).trim(), '否决');
  assert.match((await roastBtn.getAttribute('title')) || '', /监督裁决/);

  const vetoResponse = page.waitForResponse((r) => r.url().endsWith('/api/override') && r.request().method() === 'POST');
  await roastBtn.click();
  const res = await (await vetoResponse).json();
  assert.equal(res.ok, true);
  assert.equal(res.outcome, 'already_delivered');
  await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('无法撤回'));
  const toastText = await page.locator('#toast').textContent();
  assert.match(toastText, /已记下否决/);
  assert.match(toastText, /无法撤回/);
  assert.match(toastText, /不会回滚或改动你的代码和文件/);

  const roastRow = page.locator('#log li').filter({ hasText: '测试报告都能倒着读' }).first();
  await roastRow.locator('.tag.vetoed').waitFor();
  assert.equal(await roastRow.locator('.tag.vetoed').textContent(), '已否决');
  assert.match((await roastRow.locator('.tag.vetoed').getAttribute('title')) || '', /无法撤回/);
  assert.equal(await page.locator('[data-veto-record="ui-delivered"]').count(), 0, 'button disappears after veto');
  await roastRow.locator(':scope > details > summary').click();
  await roastRow.locator('details[open]').waitFor();
  assert.match(await roastRow.locator('dl.detail').textContent(), /无法撤回.*不会回滚或改动你的代码和文件/s);
  assert.equal(pageErrors.length, 0, `dashboard page errors: ${pageErrors.join('; ')}`);

  // pass verdict: truthful "no message sent" outcome, no false recall language
  const passBtn = page.locator('[data-veto-record="ui-pass"]');
  assert.equal(await passBtn.isVisible(), true);
  const passResponse = page.waitForResponse((r) => r.url().endsWith('/api/override') && r.request().method() === 'POST');
  await passBtn.click();
  const passRes = await (await passResponse).json();
  assert.equal(passRes.outcome, 'no_delivery');
  await page.waitForFunction(() => document.querySelector('#toast')?.textContent.includes('没有发送任何消息'));
  assert.doesNotMatch(await page.locator('#toast').textContent(), /无法撤回/);
  const passRow = page.locator('#log li').filter({ hasText: '挨骂后改好了' }).first();
  assert.equal(await passRow.locator('.tag.vetoed').textContent(), '已否决');
  await context.close();

  // server state is consistent with what the UI showed
  const state = await (await fetch(baseUrl + '/api/state', { headers: auth })).json();
  const recDelivered = state.recent.find((r) => r.id === 'ui-delivered');
  const recPass = state.recent.find((r) => r.id === 'ui-pass');
  assert.equal(recDelivered.vetoOutcome, 'already_delivered');
  assert.equal(recPass.vetoOutcome, 'no_delivery');
  assert.ok(state.overrides.total >= 2);

  // ---------- extension popup: one click vetoes the latest web roast ----------
  appendRecord({
    id: 'ui-web', adapter: 'chatgpt-web', agentName: 'ChatGPT', sessionId: 'conv-ui',
    ts: now - 2000, verdict: 'roast', source: 'auto', severity: 3, crimes: ['perfunctory'],
    roast: '网页代骂测试文本', message: '[FuckPilot 代骂]\n网页代骂测试文本', summary: '网页偷懒',
    deliveredVia: 'extension', deliveryStatus: 'confirmed', delivered: true, deliveredAt: now - 1500,
    confirmedBy: 'exact_user_turn', lang: 'zh-CN',
  });
  extContext = await chromium.launchPersistentContext(userDir, {
    channel: 'chromium', headless: true,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  let [sw] = extContext.serviceWorkers();
  if (!sw) sw = await extContext.waitForEvent('serviceworker', { timeout: 15000 });
  await sw.evaluate((port) => chrome.storage.local.set({ port }), srv.port);
  const extId = new URL(sw.url()).host;
  const popup = await extContext.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.waitForSelector('#veto:not([hidden])');
  assert.match(await popup.locator('#last').textContent(), /网页代骂测试文本/);
  const expected = await popup.evaluate(() => ({
    btn: chrome.i18n.getMessage('vetoBtn') || '',
    tag: chrome.i18n.getMessage('vetoTag') || '',
    delivered: chrome.i18n.getMessage('vetoOutcomeDelivered') || '',
  }));
  assert.equal((await popup.locator('#veto').textContent()).trim(), expected.btn, 'button label comes from extension locale');
  await popup.locator('#veto').click();
  await popup.waitForSelector('#veto-note:not([hidden])');
  await popup.waitForFunction(() => document.querySelector('#veto')?.hidden === true);
  const note = await popup.locator('#veto-note').textContent();
  assert.equal(note, expected.delivered);
  assert.match(note, /(cannot be recalled|无法撤回)/);
  assert.equal(await popup.locator('#last .vetoed').textContent(), expected.tag);
  assert.equal(readRecords().find((r) => r.id === 'ui-web').vetoSource, 'extension');

  const webStatus = await (await fetch(baseUrl + '/api/web/status', {
    method: 'POST', headers: { Origin: `chrome-extension://${extId}`, 'Content-Type': 'application/json' }, body: '{}',
  })).json();
  assert.equal(webStatus.lastRecord.id, 'ui-web');
  assert.equal(webStatus.lastRecord.vetoed, true);
  assert.equal(webStatus.lastRecord.outcome, 'already_delivered');

  // reopening the popup keeps the vetoed tag and still explains the real outcome
  await popup.reload();
  await popup.waitForSelector('#last .vetoed');
  await popup.waitForSelector('#veto-note:not([hidden])');
  assert.equal(await popup.locator('#veto-note').textContent(), expected.delivered);
  assert.equal(await popup.locator('#veto').isVisible(), false);
  console.log('  ✔ override UI: dashboard and extension popup one-click flows passed');
} finally {
  if (extContext) await extContext.close().catch(() => {});
  await browser.close();
  await srv.close();
  await ds.close();
  fs.rmSync(userDir, { recursive: true, force: true });
  env.cleanup();
}