// Focused navigation acceptance. Exercise the real loopback app with no model or
// desktop hooks. Seed only the isolated state required to trigger each condition.
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';
import { goTo, tool } from './dashboard-navigation.mjs';

const env = isolate('home');
Object.assign(process.env, env.env, {
  APPDATA: env.root, LOCALAPPDATA: env.root, XDG_CONFIG_HOME: env.root,
  FUCKPILOT_ORCA_JOURNAL: path.join(env.root, 'no-journal.db'),
});
const { PROVIDER_CATALOG } = await import('../../src/providers.mjs');
for (const provider of Object.values(PROVIDER_CATALOG)) {
  for (const name of provider.envVars) delete process.env[name];
}
const { loadConfig, saveConfig } = await import('../../src/config.mjs');
const { localDate } = await import('../../src/util.mjs');
const { upsertHumanNote } = await import('../../src/notes.mjs');
const { updateState, readState, appendRecord } = await import('../../src/store.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');
saveConfig({ uiLanguage: 'zh', fireLevel: 3, adapters: { orca: false } });

const server = await startServer({ port: 18620, quiet: true, enableHotkey: false, manageSignals: false });
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 776 }, reducedMotion: 'reduce' });
  const errors = [];
  let interruptRead = false;
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (!r.ok()) errors.push(new URL(r.url()).pathname); });
  page.on('console', m => { if (m.text().includes('Missing translation')) errors.push(m.text()); });
  page.setDefaultTimeout(10000);
  const home = async mode => {
    await page.waitForSelector('body.ready #main-card[data-home="' + mode + '"]');
    assert.equal(await page.locator('#main-card img:visible').count(), 1);
    assert.equal(await page.locator('#workspace-tabs button:visible').count(), 4);
    assert.equal(await page.locator('#pause-panel:visible, #anger-sim:visible, #desktop-onboarding:visible').count(), 0);
    assert.equal(await page.locator('#main-card .action.primary:visible').count(), 1);
    for (const id of ['#master', '#fire', '#personas', '#quick-roast', '#log-card']) {
      assert.equal(await page.locator(id).isVisible(), true, mode + ' ' + id);
    }
  };
  const reload = async mode => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await home(mode);
  };
  await page.goto('http://127.0.0.1:' + server.port);
  await home('connect');
  assert.equal(await page.locator('#workspace-tabs [aria-current=page]').getAttribute('data-tab-btn'), 'overview');
  assert.equal(await page.locator('#personas [data-persona]:visible').count(), 11);
  const localRequests = [];
  page.on('request', r => { if (/\/api\/(preview|roast-now|key|quick-setup)$/.test(r.url())) localRequests.push(r.url()); });
  const first = await page.textContent('#demo-line');
  await page.click('#quick-roast');
  assert.notEqual(await page.textContent('#demo-line'), first);
  assert.equal(await page.evaluate(() => document.activeElement?.id), 'key');
  assert.equal(await page.locator('#log li:not(.empty)').count(), 0);
  assert.equal(await page.textContent('#s-today'), '0');
  await page.click('#try');
  await page.click('#personas [data-persona=yin_yang]');
  await page.waitForFunction(() => document.querySelector('#demo-line').textContent.includes('心里'));
  await page.locator('#fire').press('End');
  await page.waitForFunction(() => document.querySelector('#fire-value').textContent.includes('5/5'));
  await page.waitForLoadState('networkidle');
  assert.equal(loadConfig().fireLevel, 5);
  assert.equal(loadConfig().persona, 'yin_yang');
  await page.click('#master');
  await home('paused');
  await page.click('#quick-roast');
  assert.ok(await page.locator('#toast').isVisible());
  await page.click('#master');
  await home('connect');
  assert.deepEqual(localRequests, [], 'changing controls and trying locally never calls the judge or a send/key endpoint');
  await reload('connect');
  assert.equal(await page.locator('#fire').inputValue(), '5');
  assert.equal(await page.locator('#personas [aria-checked=true]').getAttribute('data-persona'), 'yin_yang');
  await page.click('#choose-provider');
  await page.waitForSelector('#provider-id');
  await page.click('#return-to');
  await home('connect');

  saveConfig({ provider: 'lmstudio', providers: { lmstudio: { model: 'offline', baseUrl: 'http://127.0.0.1:9/v1' } } });
  const now = Date.now();
  updateState(state => { state.counters.webSeen = { 'chatgpt-web': now }; });
  await reload('ready');
  assert.equal(await page.locator('#stats-card').isVisible(), true);
  await page.click('#quick-roast');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('暂无活跃'));
  assert.equal(await page.locator('body').getAttribute('data-tab'), 'overview');
  appendRecord({
    id: 'preserved', ts: now - 20_000, adapter: 'codex', agentName: 'Codex', sessionId: 'old',
    model: 'offline', verdict: 'roast', deliveryStatus: 'confirmed', delivered: true, deliveredAt: now - 19_000,
    fireLevel: 3, severity: 3, persona: 'zuan', crimes: ['fake_done'], roast: '这条本地记录应该仍然可见。',
  });
  saveConfig({ provider: 'deepseek' });
  await reload('local');
  assert.equal(await page.locator('#try').isVisible(), true);
  assert.match(await page.textContent('#log'), /本地记录应该仍然可见/);
  await page.click('#home-history');
  await page.waitForSelector('#log-card');
  assert.match(await page.textContent('#log'), /本地记录应该仍然可见/);
  await goTo(page, 'overview');
  saveConfig({ provider: 'lmstudio' });
  updateState(state => {
    upsertHumanNote(state, { mode: 'agent', agentName: 'Codex', adapter: 'codex', title: '请确认部署位置', detail: '只需选择本地目录' });
  });
  await reload('watch');
  assert.equal(await page.locator('#log-card').isVisible(), true, 'a pending note never hides history');
  await page.click('#home-attention');
  await page.waitForSelector('#notes-body details[open] .note-desc');
  assert.match(await page.textContent('#notes-body'), /只需选择本地目录/);
  await page.locator('#notes-body [data-note-check]').first().click();
  await page.waitForSelector('#notes-badge', { state: 'hidden' });
  await goTo(page, 'overview');
  assert.equal(await page.locator('#home-attention').isVisible(), false);
  assert.equal(await page.locator('#log-card').isVisible(), true);
  updateState(state => { state.counters.lastError = { at: Date.now(), status: 429 }; });
  await reload('rate');
  await page.click('#home-action');
  await page.waitForSelector('#provider-id');
  await goTo(page, 'overview');
  updateState(state => { delete state.counters.lastError; });
  updateState(state => {
    for (let i = 0; i < 15; i++) {
      state.sessions['codex:example-' + i] = {
        agentName: 'Codex', adapter: 'codex', sessionId: 'example-' + i,
        lastSeen: now - 60000 * i, anger: 43, angerUpdatedAt: now,
        ...(i === 14 ? { muted: true, mutedAt: now } : {}),
      };
    }
  });
  await reload('watch');
  await page.click('#home-pauses');
  const muted = page.locator('#pause-panel [data-scope=session][data-action=on]');
  await muted.waitFor();
  assert.equal(await muted.count(), 1, 'an older paused conversation must remain reachable');
  assert.equal(await page.locator('#pause-panel').evaluate(el => el.scrollHeight > el.clientHeight + 1), false);
  await muted.click();
  await muted.waitFor({ state: 'detached' });
  assert.equal(!!readState().sessions['codex:example-14'].muted, false);
  await page.click('#return-to');
  await home('watch');
  assert.equal(await page.locator('#home-pauses').isVisible(), false);
  const real = await page.textContent('#s-anger');
  await page.click('#home-anger');
  await page.locator('#anger-sim').press('End');
  assert.equal(await page.textContent('#anger-pct'), '100%');
  assert.equal(await page.textContent('#anger-panel-label'), '模拟中');
  await page.keyboard.press('Tab');
  await page.click('#return-to');
  await home('watch');
  assert.equal(await page.textContent('#s-anger'), real);
  await page.click('#home-anger');
  assert.equal(await page.textContent('#anger-pct'), real);
  await page.click('#return-to');
  await page.click('#master');
  await home('paused');
  await reload('paused');
  assert.equal(loadConfig().enabled, false);
  assert.equal(await page.locator('#quick-roast').isVisible(), true);
  await page.click('#master');
  await home('watch');
  assert.equal(loadConfig().enabled, true);
  updateState(state => { state.counters.lastError = { at: Date.now(), status: 401 }; });
  await reload('credentials');
  await page.click('#home-action');
  assert.equal(await page.evaluate(() => document.activeElement.id), 'provider-api-key');
  await goTo(page, 'overview');
  updateState(state => { state.daily[localDate()] = { calls: 99999, costUSD: 0 }; });
  await reload('limit');
  await page.click('#home-action');
  await page.waitForSelector('#limits-card');
  await page.keyboard.press('Control+k');
  await page.locator('#find-feature').fill('火力');
  await page.keyboard.press('Enter');
  await page.waitForSelector('#persona-card #fire');
  const saved = page.waitForResponse(r => r.url().endsWith('/api/config') && r.request().postDataJSON().fireLevel === 1);
  await page.locator('#fire').press('Home');
  await page.waitForFunction(() => document.querySelector('#fire-value').textContent.includes('1/5'));
  assert.equal((await saved).status(), 200);
  assert.equal(loadConfig().fireLevel, 1);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const lang of ['en', 'es-ES', 'es-419', 'zh']) {
    await tool(page, '#ui-lang-select', lang);
    await page.waitForFunction(l => document.documentElement.lang.startsWith(l), lang.slice(0, 2));
    await goTo(page, 'overview');
    await home('limit');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
  }
  // Stop only this page's state reads. The toggle still reaches the local server.
  // Recovery must pick up the saved change, never reuse the stale status.
  updateState(state => { delete state.counters.lastError; delete state.daily[localDate()]; });
  await reload('watch');
  interruptRead = true;
  await page.route('**/api/state', route => route.abort('internetdisconnected'));
  await page.click('#master');
  await page.waitForSelector('body.disconnected #banner button');
  assert.equal(await page.locator('#main-card').isVisible(), false);
  assert.equal(loadConfig().enabled, false);
  const askedAgain = page.waitForRequest('**/api/state');
  await page.click('#banner button');
  await askedAgain;
  await page.unroute('**/api/state');
  // The page also asks by itself. If it was quicker than this click, the button is gone, and that is just as good.
  await page.locator('#banner button').click({ timeout: 1000 }).catch(() => {});
  await home('paused');
  interruptRead = false;
  assert.deepEqual(errors, []);
  console.log('PASS direct home: immediate controls, local demo, persistence, history, notes, errors, pause, simulator, search, locales and reconnect');
} finally {
  await browser.close();
  await server.close();
  env.cleanup();
}
