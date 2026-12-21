// What a user actually sees on the home page in each situation, on the real daemon and a real browser:
// no model yet, daily use, no agent connected, a rejected key, an empty quota, an outage and a dead network.
// Failures are provoked through the page itself against a local endpoint that answers with that status.
// Every state is checked at three sizes for page errors, sideways overflow, clipped sentences, untranslated
// keys and serious accessibility violations. Screenshots go to FUCKPILOT_QA_OUT when it is set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';

const env = isolate('home-states');
Object.assign(process.env, env.env, { APPDATA: env.root, LOCALAPPDATA: env.root, XDG_CONFIG_HOME: env.root, FUCKPILOT_ORCA_JOURNAL: path.join(env.root, 'none.db') });
const { PROVIDER_CATALOG } = await import('../../src/providers.mjs');
for (const p of Object.values(PROVIDER_CATALOG)) for (const name of p.envVars) delete process.env[name];
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { updateState, readState, appendRecord } = await import('../../src/store.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const { default: zh } = await import('../../dashboard/i18n/zh.js');

// listen(0) can land on a port the host refuses on Windows; ask again instead of failing the run
async function listen(server) {
  for (let i = 0; i < 25; i++) {
    const port = 20_000 + Math.floor(Math.random() * 30_000);
    try {
      await new Promise((ok, no) => { server.once('error', no); server.listen(port, '127.0.0.1', ok); });
      return port;
    } catch (err) { if (!['EACCES', 'EADDRINUSE'].includes(err.code)) throw err; }
  }
  throw new Error('no free port');
}
let judgeStatus = 401;
const judge = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.writeHead(judgeStatus, { 'Content-Type': 'application/json' }); res.end('{"error":{"message":"stub"}}'); }); });
const judgeUrl = `http://127.0.0.1:${await listen(judge)}/v1`;
let daemon;
for (let i = 0; !daemon; i++) {
  try { daemon = await startServer({ port: 20_000 + Math.floor(Math.random() * 30_000), quiet: true, enableHotkey: false, manageSignals: false }); } catch (err) { if (i > 20) throw err; }
}
const base = `http://127.0.0.1:${daemon.port}`;
const out = process.env.FUCKPILOT_QA_OUT;
if (out) fs.mkdirSync(out, { recursive: true });

const SIZES = [['desktop', 960, 812], ['wide', 1440, 900], ['phone', 390, 844]];
const browser = await chromium.launch();
const problems = [];
let checks = 0;
const check = (ok, message) => { checks++; if (!ok) problems.push(message); };

async function open(size) {
  const page = await browser.newPage({ viewport: { width: size[1], height: size[2] }, reducedMotion: 'reduce' });
  page.on('pageerror', (e) => problems.push(`${size[0]}: page error ${e.message}`));
  page.on('console', (m) => { if (m.text().includes('Missing translation')) problems.push(`${size[0]}: ${m.text()}`); });
  await page.goto(base);
  await page.waitForSelector('body.ready #main-card[data-home]');
  return page;
}

async function inspect(page, label) {
  const seen = await page.evaluate((keys) => {
    const text = [...document.querySelectorAll('body *')].filter((el) => !el.children.length && el.checkVisibility?.()).map((el) => el.textContent.trim()).filter(Boolean);
    const clipped = [...document.querySelectorAll('#home-intro, #status, #demo-line, #home-action, .snippet')].filter((el) => el.checkVisibility() && el.scrollWidth - el.clientWidth > 1 && getComputedStyle(el).overflow !== 'visible').map((el) => el.id || el.className);
    // the test browser is English and the chosen language is Chinese: a server line that ignores the choice shows up here
    const foreign = text.filter((x) => /\b(?:roasts today|Watching|Waiting for an agent)\b/.test(x));
    return { raw: text.filter((x) => keys.includes(x)), foreign, clipped, overflow: document.documentElement.scrollWidth - innerWidth };
  }, Object.keys(zh));
  check(!seen.raw.length, `${label}: untranslated key on screen: ${seen.raw}`);
  check(!seen.foreign.length, `${label}: English text in a Chinese page: ${seen.foreign}`);
  check(!seen.clipped.length, `${label}: clipped text in ${seen.clipped}`);
  check(seen.overflow <= 0, `${label}: sideways overflow ${seen.overflow}px`);
  await page.evaluate(axe);
  const axeResult = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
  const serious = axeResult.violations.filter((v) => ['serious', 'critical'].includes(v.impact));
  check(!serious.length, `${label}: ${serious.map((v) => `${v.id} ×${v.nodes.length} (${v.nodes[0].target})`).join('; ')}`);
  if (out) await page.screenshot({ path: path.join(out, `${label.replace(/\W+/g, '-')}.png`) });
}

/** Load the page at every size and make sure it is in the expected state. */
async function state(name, mode, extra) {
  for (const size of SIZES) {
    const page = await open(size);
    const got = await page.getAttribute('#main-card', 'data-home');
    check(got === mode, `${name} ${size[0]}: expected state ${mode}, got ${got}`);
    await inspect(page, `${name} ${size[0]}`);
    if (extra && size[0] === 'desktop') await extra(page);
    await page.close();
  }
}
const text = (page, sel) => page.locator(sel).textContent();

const now = Date.now();
const agentSeen = () => updateState((s) => {
  s.sessions['claude-code:a'] = { adapter: 'claude-code', agentName: 'Claude Code', sessionId: 'a', anger: 78, angerUpdatedAt: Date.now(), lastSeen: Date.now() };
});
const roast = (minutesAgo, id) => appendRecord({
  id, ts: now - minutesAgo * 60_000, adapter: 'claude-code', agentName: 'Claude Code', model: 'm', sessionId: 'a', verdict: 'roast',
  deliveryStatus: 'confirmed', delivered: true, deliveredAt: now - minutesAgo * 60_000, deliveryUpdatedAt: now - minutesAgo * 60_000,
  severity: 4, fireLevel: 5, persona: 'zuan', crimes: ['fake_done'], request: '修好登录页并跑测试', claim: '全部通过', evidence: 'npm test -> 3 failed', roast: '三条红的还在这儿，你敲锣打鼓说全绿？',
});

try {
  saveConfig({ uiLanguage: 'zh', adapters: { orca: false }, sessionCooldownSec: 0 });
  await state('nothing connected', 'connect', async (page) => {
    assert.match(await text(page, '#home-action'), /接入智能体/);
  });

  agentSeen();
  await state('no model', 'local', async (page) => {
    assert.match(await text(page, '#status'), /本地代骂中/);
    assert.match(await text(page, '#home-intro'), /没连模型也在值班/);
    assert.equal(await page.locator('#setup').isVisible(), true, 'connecting a model stays one field away');
    assert.doesNotMatch(await page.getAttribute('#watch-pilot', 'src'), /pilot-[345]/, 'he is not angry at someone who just arrived');
  });

  // connected and quiet: 78% annoyed from an old roast, but the face is back to normal
  saveConfig({ baseUrl: judgeUrl });
  saveApiKey('home-states-placeholder');
  for (let i = 0; i < 6; i++) roast(40 + i * 30, `old_${i}`);
  await state('daily', 'watch', async (page) => {
    assert.doesNotMatch(await page.getAttribute('#watch-pilot', 'src'), /pilot-[345]/, 'an old roast does not keep him angry');
    assert.equal(await page.locator('#log summary button').count(), 0, 'no button inside a button');
    assert.equal(await page.locator('#log .log-actions').count(), 3);
    const overlap = await page.evaluate(() => [...document.querySelectorAll('#log > li')].some((li) => {
      const a = li.querySelector('summary').getBoundingClientRect(); const b = li.querySelector('.log-actions').getBoundingClientRect();
      return a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1;
    }));
    assert.equal(overlap, false, 'row text and row actions do not overlap');
  });
  roast(0, 'fresh');
  await state('just roasted', 'watch', async (page) => {
    assert.match(await page.getAttribute('#watch-pilot', 'src'), /pilot-4/, 'the angry face shows up while roasting');
  });

  // one failure per cause: provoked by the page's own button, explained in words that fit that cause
  const failures = [
    ['rejected key', 401, 'credentials', /Key 被模型服务拒绝/, 'provider-api-key'],
    ['empty quota', 402, 'balance', /额度用完/, 'provider-id'],
    ['rate limit', 429, 'rate', /限流/, 'provider-id'],
    ['provider outage', 500, 'error', /HTTP 500/, null],
    ['dead network', 0, 'error', /连不上模型服务/, null],
  ];
  for (const [name, status, mode, words, focus] of failures) {
    judgeStatus = status || 500;
    saveConfig({ baseUrl: status ? judgeUrl : 'http://127.0.0.1:9/v1', requestTimeoutMs: 5000 });
    updateState((s) => { delete s.counters.lastError; s.quota = undefined; });
    const page = await open(SIZES[0]);
    await page.click('#try');
    await page.waitForSelector(`#main-card[data-home="${mode}"]`, { timeout: 30_000 });
    assert.equal(readState().counters.lastError?.status, status, name);
    assert.match(await text(page, '#home-intro'), words, name);
    assert.match(await text(page, '#demo-line'), words, `${name}: the line beside the button names the same cause`);
    await inspect(page, `${name} after click`);
    await page.click('#home-action');
    if (focus) assert.equal(await page.evaluate(() => document.activeElement?.id), focus, `${name}: the one action lands where it is fixed`);
    else assert.equal(await page.locator('#health-card').isVisible(), true, `${name}: the one action opens the check-up`);
    await page.close();
  }
  await state('failing judge', 'error');
  // the user fixes it: a new key must silence the old alarm at once, not after the next verdict
  saveApiKey('home-states-replacement');
  await state('after a new key', 'watch');

  // the rest of the app: every page, both themes
  updateState((s) => { delete s.counters.lastError; });
  saveConfig({ baseUrl: judgeUrl });
  for (const [size, theme] of [[SIZES[0], 'light'], [SIZES[0], 'dark'], [SIZES[2], 'light'], [SIZES[2], 'dark']]) {
    const page = await open(size);
    await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
    // the desktop page exists only inside the desktop app; a browser is sent to Preferences instead
    const tabs = await page.evaluate(() => [...new Set([...document.querySelectorAll('section[data-tab]')].map((el) => el.dataset.tab))].filter((x) => x !== 'desktop'));
    assert.ok(tabs.length >= 9, `expected every page, got ${tabs}`);
    for (const tab of tabs) {
      await page.evaluate((x) => { location.hash = `tab=${x}`; }, tab);
      await page.waitForFunction((x) => document.body.dataset.tab === x, tab);
      await page.waitForTimeout(120);
      await inspect(page, `page ${tab} ${theme} ${size[0]}`);
    }
    await page.close();
  }
} finally {
  await browser.close();
  daemon.close?.();
  judge.close();
  env.cleanup();
}
if (problems.length) {
  console.error(`home states: ${problems.length} problem(s) in ${checks} checks\n - ${[...new Set(problems)].join('\n - ')}`);
  process.exit(1);
}
console.log(`home states passed (${checks} checks)`);
process.exit(0);
