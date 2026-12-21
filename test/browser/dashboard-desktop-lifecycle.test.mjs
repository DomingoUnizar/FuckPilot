import { goTo } from './dashboard-navigation.mjs';
// Desktop lifecycle UI acceptance with a mocked preload bridge:
// update availability notice, readable release notes, install hand-off states, auto-wire events and rescan feedback.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';

const env = isolate('dashboard-desktop-lifecycle');
process.env.FUCKPILOT_NO_HOTKEY = '1';
delete process.env.DEEPSEEK_API_KEY;
delete process.env.DEEPSEEK_OFFICIAL_API_KEY;
delete process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY;

const repo = path.resolve(import.meta.dirname, '../..');
const scriptPath = path.join(repo, 'bin', 'fuckpilot.mjs');

const { saveConfig } = await import('../../src/config.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

saveConfig({
  installedScript: scriptPath,
  provider: 'deepseek',
  uiLanguage: 'en',
  sessionCooldownSec: 0,
});

const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;

const UPDATE_122 = {
  status: 'available',
  currentVersion: '1.2.1',
  latestVersion: '1.2.2',
  releaseUrl: 'https://github.com/DomingoUnizar/FuckPilot/releases/tag/v1.2.2',
  notes: '## FuckPilot v1.2.2\n\n- **Fix** the [update flow](https://example.com/notes) bug\n- Add `repair` rollback',
  asset: { name: 'FuckPilot-Setup-1.2.2-x64.exe' },
  sha256: 'a'.repeat(64),
  error: null,
};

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
let context;

try {
  context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await context.addInitScript((initialUpdate) => {
    const mock = {
      update: initialUpdate,
      progressCb: null,
      updateStateCb: null,
      adaptersCb: null,
      downloadResult: { ok: true, applied: 'opened_dmg' },
      rescanResult: { ok: true, wired: ['Cursor'] },
    };
    window.__desktopMock = mock;
    window.fuckpilotDesktop = {
      platform: 'win32',
      arch: 'x64',
      version: '1.2.1',
      isAppImage: false,
      getInfo: async () => ({ version: '1.2.1', autostart: true, updateState: mock.update }),
      setAutostart: async (enabled) => ({ ok: true, enabled: Boolean(enabled) }),
      checkUpdate: async () => mock.update,
      downloadUpdate: async () => {
        mock.progressCb?.({ stage: 'installing', percent: 100, bytesPerSec: 2048 });
        await new Promise((r) => setTimeout(r, 350));
        return mock.downloadResult;
      },
      onUpdateProgress: (cb) => { mock.progressCb = cb; return () => {}; },
      onUpdateState: (cb) => { mock.updateStateCb = cb; return () => {}; },
      onAdaptersChanged: (cb) => { mock.adaptersCb = cb; return () => {}; },
      rescanAgents: async () => mock.rescanResult,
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
  }, UPDATE_122);

  const p = await context.newPage();
  p.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  p.on('pageerror', (err) => pageErrors.push(err.message));
  p.on('response', (res) => { if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`); });

  await step('Update notice is visible on first view; ecosystem card shows cleaned release notes', async () => {
    await p.goto(baseUrl, { waitUntil: 'networkidle' });
    await p.waitForSelector('#update-notice:not([hidden])');
    assert.match(await p.locator('#update-notice').textContent(), /Version v1\.2\.2 is available/);
    assert.match(await p.locator('#update-notice').textContent(), /Updates keep your settings/);
    await p.locator('#dt-update-view').click();
    await p.waitForSelector('#desktop-app:not([hidden])');
    const card = await p.locator('#desktop-app').textContent();
    assert.match(card, /• Fix the update flow bug/);
    assert.match(card, /• Add repair rollback/);
    assert.equal(/##|\*\*|https:\/\/example\.com/.test(card), false, `raw markdown leaked into release notes: ${card}`);
  });

  await step('Download shows the installing hand-off state, then the platform-specific finish hint without a duplicate button', async () => {
    await p.locator('#dt-download-update').click();
    await p.waitForFunction(() => /Installing the update/.test(document.querySelector('#desktop-app')?.textContent || ''));
    await p.waitForFunction(() => /The installer is open\. Drag FuckPilot into Applications/.test(document.querySelector('#desktop-app')?.textContent || ''));
    assert.equal(await p.locator('#dt-download-update').count(), 0, 'download button hides once the installer has been handed off');
  });

  await step('Dismissing the update notice persists, and a newer release re-surfaces it via the update-state event', async () => {
    await p.locator('[data-tab-btn="overview"]').click();
    await p.waitForSelector('#update-notice:not([hidden])');
    await p.locator('#dt-update-later').click();
    assert.equal(await p.locator('#update-notice').isVisible(), false);
    assert.equal(await p.evaluate(() => localStorage.getItem('fp-update-dismissed')), '1.2.2');
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#topbar');
    await p.waitForFunction(() => /^v\d/.test(document.querySelector('#version')?.textContent || ''));
    await p.waitForTimeout(150);
    assert.equal(await p.locator('#update-notice').isVisible(), false, 'dismissed version stays hidden after reload');
    await p.evaluate(() => window.__desktopMock.updateStateCb?.({
      status: 'available', latestVersion: '1.2.3', notes: '- newer', error: null,
    }));
    await p.waitForSelector('#update-notice:not([hidden])');
    assert.match(await p.locator('#update-notice').textContent(), /Version v1\.2\.3 is available/);
  });

  await step('Auto-wired agent events and manual re-scan give clear toasts and refresh the dashboard', async () => {
    await p.evaluate(() => window.__desktopMock.adaptersCb?.({ wired: ['Codex'] }));
    await p.waitForFunction(() => /Connected: Codex/.test(document.querySelector('#toast')?.textContent || ''));
    await goTo(p, 'agents');
    await p.waitForSelector('#dt-rescan');
    await p.evaluate(() => { window.__desktopMock.rescanResult = { ok: true, wired: ['Cursor'] }; });
    const stateWait = p.waitForResponse((r) => r.url().endsWith('/api/state'));
    await p.locator('#dt-rescan').click();
    await stateWait;
    await p.waitForFunction(() => /Connected: Cursor/.test(document.querySelector('#toast')?.textContent || ''));
    await p.evaluate(() => { window.__desktopMock.rescanResult = { ok: true, wired: [] }; });
    await p.locator('#dt-rescan').click();
    await p.waitForFunction(() => /No new agents found/.test(document.querySelector('#toast')?.textContent || ''));
  });

  await step('Manual re-scan reports when auto-connect is switched off', async () => {
    await p.evaluate(() => { window.__desktopMock.rescanResult = { ok: true, wired: [], autoWire: false }; });
    await p.locator('#dt-rescan').click();
    await p.waitForFunction(() => /Auto-connect is off/.test(document.querySelector('#toast')?.textContent || ''));
  });

  await step('Auto-connect toggle persists and a disconnected agent is marked as staying off', async () => {
    await goTo(p, 'agents');
    await p.waitForSelector('#agents-card');
    assert.equal(await p.locator('#auto-wire').getAttribute('aria-checked'), 'true');
    const cfgSaved = p.waitForResponse((r) => r.url().endsWith('/api/config') && r.request().method() === 'POST');
    await p.locator('#auto-wire').click();
    await cfgSaved;
    await p.waitForFunction(() => document.querySelector('#auto-wire')?.getAttribute('aria-checked') === 'false');
    await p.waitForFunction(() => /Auto-connect off/.test(document.querySelector('#toast')?.textContent || ''));
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#topbar');
    await goTo(p, 'agents');
    await p.waitForSelector('#agents-card');
    await p.waitForFunction(() => document.querySelector('#auto-wire')?.getAttribute('aria-checked') === 'false');
    const wireBtn = p.locator('[data-adapter="cursor"][data-op="install"]');
    await wireBtn.click();
    await p.waitForSelector('[data-adapter="cursor"][data-op="uninstall"]');
    await p.locator('[data-adapter="cursor"][data-op="uninstall"]').click();
    await p.waitForFunction(() => /Disconnected · stays off/.test(document.querySelector('#agents')?.textContent || ''));
  });

  await step('Update notice and desktop cards fit a 390px mobile viewport with zero horizontal overflow', async () => {
    await p.setViewportSize({ width: 390, height: 844 });
    await p.waitForTimeout(200);
    const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `expected 0px horizontal overflow, got ${overflow}`);
    await goTo(p, 'desktop');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    await goTo(p, 'overview');
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    const shot = qaScreenshotPath('lifecycle-01-mobile-update-notice.png');
    if (shot) await p.screenshot({ path: shot, fullPage: false });
  });

  await step('Zero console errors, page errors or HTTP >= 400 responses', async () => {
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `failed responses: ${failedResponses.join('; ')}`);
  });
} finally {
  if (context) await context.close().catch(() => {});
  await browser.close();
  try { await srv.close(); } catch {}
  env.cleanup();
}

const failed = results.filter((r) => !r.ok);
console.log(`\ndashboard desktop lifecycle e2e: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);