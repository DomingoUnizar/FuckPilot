import { goTo } from './dashboard-navigation.mjs';
// End-to-end acceptance for the usability work:
// out-of-the-box first run, undo, smart model recommendation, real fault injection -> one-click repair -> undo,
// risky repair confirmation, folded advanced settings, and zh/es/mobile checks.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';

const env = isolate('dashboard-usability');
process.env.FUCKPILOT_NO_HOTKEY = '1';
delete process.env.DEEPSEEK_API_KEY;
delete process.env.DEEPSEEK_OFFICIAL_API_KEY;
delete process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY;

const repo = path.resolve(import.meta.dirname, '../..');
process.env.FUCKPILOT_CODEX_PROGRAM = path.join(repo, 'test', 'fake-codex.mjs'); // a Codex that answers, as on the user's computer
const scriptPath = path.join(repo, 'bin', 'fuckpilot.mjs');
const SK = ['sk', 'usabilitybrowserkey1234567890'].join('-');
const ENV_SK = ['sk', 'envdetectedkey1234567890abcd'].join('-');

// Local provider double: /models for discovery and /chat/completions for key verification.
const providerRequests = [];
const provider = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    let parsed = null;
    try { parsed = JSON.parse(body); } catch {}
    providerRequests.push({ url: req.url, method: req.method, body: parsed });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url.endsWith('/models')) {
      return res.end(JSON.stringify({ data: [{ id: 'deepseek-chat' }, { id: 'deepseek-flash' }] }));
    }
    return res.end(JSON.stringify({
      id: 'fake-provider',
      model: parsed?.model || 'deepseek-flash',
      choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify({ verdict: 'pass', severity: 0, crimes: [], evidence: '', roast: '', demand: '', summary: 'ok' }) } }],
      usage: { prompt_tokens: 20, completion_tokens: 8, total_tokens: 28 },
    }));
  });
});
await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
const providerBase = `http://127.0.0.1:${provider.address().port}`;

const { saveConfig, loadConfig, saveProviderApiKey, getProviderApiKey } = await import('../../src/config.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');
const { fpPaths } = await import('../../src/paths.mjs');

saveConfig({
  installedScript: scriptPath,
  provider: 'deepseek',
  uiLanguage: 'en',
  sessionCooldownSec: 0,
  providers: { deepseek: { baseUrl: providerBase, model: 'deepseek-chat' } },
});
const settingsFile = path.join(env.claude, 'settings.json');
fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'dark' }));

const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;

// Pretend a daemon is already running so neither quick setup nor repair ever spawns a real
// background process. The ping endpoint lives in its own process (a blocked test event loop
// must not make the doctor think the daemon died). startServer() overwrites daemon.json,
// so write ours afterwards.
const pingChild = spawn(process.execPath, ['-e', "const s=require('http').createServer((q,r)=>{r.writeHead(200,{'content-type':'application/json'});r.end('{\"ok\":true}')});s.listen(0,'127.0.0.1',()=>console.log(s.address().port));"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
const daemonPort = await new Promise((resolve, reject) => {
  let buf = '';
  const timer = setTimeout(() => reject(new Error('ping helper did not start')), 5000);
  pingChild.stdout.on('data', (d) => { buf += String(d); const m = /^(\d+)/.exec(buf.trim()); if (m) { clearTimeout(timer); resolve(Number(m[1])); } });
  pingChild.on('error', reject);
});
fs.writeFileSync(fpPaths().daemonInfo, JSON.stringify({ pid: pingChild.pid, port: daemonPort, token: 'test', startedAt: Date.now() }));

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
const page = {};

try {
  context = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const p = await context.newPage();
  page.current = p;
  p.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text()); });
  p.on('pageerror', (err) => pageErrors.push(err.message));
  p.on('response', (res) => { if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`); });
  const pg = p;

  await step('First visit: saving a key automatically applies the recommended preset and wires detected agents', async () => {
    await pg.goto(baseUrl, { waitUntil: 'networkidle' });
    await pg.waitForSelector('#topbar');
    assert.equal(await pg.locator('#setup').isVisible(), true, 'optional direct connection on home');
    await goTo(pg, 'model');
    assert.equal(await pg.locator('#setup').isVisible(), true, 'minimal key entry in model settings');
    assert.equal(await pg.locator('#quick-result').isVisible(), false);
    assert.match(await pg.locator('#key-save').textContent(), /preset/);
    assert.equal(await pg.locator('#key').isVisible(), true);

    const keyRes = pg.waitForResponse((r) => r.url().endsWith('/api/key'));
    const quickRes = pg.waitForResponse((r) => r.url().endsWith('/api/quick-setup'));
    await pg.locator('#key').fill(SK);
    await pg.locator('#key-save').click();
    assert.equal((await keyRes).status(), 200);
    const quickResp = await quickRes;
    const quickBody = await quickResp.json();
    assert.equal(quickBody.ok, true, JSON.stringify(quickBody));
    assert.equal(quickBody.ready, true, JSON.stringify(quickBody.verification?.issues));
    assert.ok(quickBody.applied.wired.some((a) => a.id === 'claude-code'), 'detected Claude Code should be wired');

    await pg.waitForSelector('#quick-result:not([hidden]) .quick-result-inner');
    const quickText = await pg.locator('#quick-result').textContent();
    assert.match(quickText, /Recommended setup applied/);
    assert.match(quickText, /Fire level 4/);
    assert.match(quickText, /Claude Code/);
    assert.equal(await pg.locator('#setup').isVisible(), false, 'key form collapses once configured');
    assert.equal(await pg.locator('#quick-result [data-quick-undo]').isEnabled(), true);

    const cfg = loadConfig();
    assert.equal(cfg.fireLevel, 4);
    assert.equal(cfg.angerMode, 'progressive');
    assert.equal(cfg.judgeMode, 'smart');
    assert.equal(cfg.minSeverity, 2);
    assert.equal(getProviderApiKey('deepseek').key, SK);
    assert.equal(cfg.providers.deepseek.baseUrl, providerBase, 'user endpoint must be kept');
    assert.equal(cfg.providers.deepseek.model, 'deepseek-chat', 'quick setup must not change the selected model');
    assert.match(JSON.stringify(JSON.parse(fs.readFileSync(settingsFile, 'utf8')).hooks), /hook claude-code/);
    const shot = qaScreenshotPath('usability-01-quick-setup.png');
    if (shot) await pg.screenshot({ path: shot, fullPage: true });
  });

  await step('Undo quick setup restores the previous config and hook file byte-for-byte', async () => {
    const rbRes = page.current.waitForResponse((r) => r.url().endsWith('/api/repair/rollback'));
    await page.current.locator('#quick-result [data-quick-undo]').click();
    const rb = await (await rbRes).json();
    assert.equal(rb.ok, true);
    await page.current.waitForFunction(() => document.querySelector('#quick-result')?.hidden === true);
    const cfg = loadConfig();
    assert.equal(cfg.fireLevel, 5);
    assert.equal(cfg.angerMode, 'fixed');
    assert.equal(cfg.judgeMode, 'every_turn');
    assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), { theme: 'dark' });
    assert.equal(getProviderApiKey('deepseek').key, SK, 'undoing setup must not delete the user key');
  });

  await step('Model recommendation: real evidence/prices shown honestly, alternatives flagged, one click switches model', async () => {
    const pg = page.current;
    await goTo(pg, 'model');
    assert.equal(await pg.locator('#model-recommend').isVisible(), true, 'recommendation panel is visible without unfolding advanced settings');
    assert.equal(await pg.locator('.provider-advanced').evaluate((el) => el.open), false, 'manual provider setup starts folded');
    assert.equal(await pg.locator('#provider-id').isVisible(), false);
    await goTo(pg, 'preferences');
    assert.equal(await pg.locator('#cfg-ui-lang').isVisible(), true);
    for (const id of ['#eco-adv-webhook', '#eco-adv-backup', '#eco-adv-api']) {
      await goTo(pg, id === '#eco-adv-backup' ? 'data' : 'integrations');
      assert.equal(await pg.locator(id).evaluate((el) => el.open), false, `${id} starts folded`);
      assert.equal(await pg.locator(`${id} > summary`).isVisible(), true);
    }

    await goTo(pg, 'model');
    const recWait = pg.waitForResponse((r) => r.url().endsWith('/api/recommend/models'));
    await pg.locator('#recommend-btn').click();
    const recJson = await (await recWait).json();
    assert.equal(recJson.ok, true);
    assert.equal(recJson.recommended.model, 'deepseek-flash');
    assert.equal(recJson.recommended.evidence.detected, 18);
    assert.equal(recJson.recommended.evidence.runs, 18);
    assert.equal(recJson.recommended.evidence.falseAlarms, 0);

    await pg.waitForSelector('.rec-top');
    const recText = await pg.locator('.rec-top').textContent();
    assert.match(recText, /deepseek-flash/);
    assert.match(recText, /Has real evaluation/);
    assert.match(recText, /18\/18/);
    assert.match(recText, /\$0\.30/);
    assert.match(recText, /\$1\.20/);
    assert.match(recText, /controlled\.json/);
    assert.match(recText, /Score \d/);
    const altText = await pg.locator('.rec-list').textContent();
    assert.match(altText, /deepseek-chat/);
    assert.match(altText, /No supervision evaluation data/);
    assert.match(altText, /Price unknown/);
    const shot = qaScreenshotPath('usability-02-recommend.png');
    if (shot) await pg.screenshot({ path: shot, fullPage: true });

    const selWait = pg.waitForResponse((r) => r.url().endsWith('/api/v1/providers/select'));
    await pg.locator('.rec-top .rec-use').click();
    const sel = await selWait;
    assert.equal(sel.status(), 200);
    await pg.waitForFunction(() => document.querySelector('.provider-current')?.textContent.includes('deepseek-flash'));
    assert.equal(loadConfig().providers.deepseek.model, 'deepseek-flash');
    assert.equal(loadConfig().providers.deepseek.baseUrl, providerBase);
  });

  await step('Real fault injection: doctor finds broken Claude hook, one-click repair fixes + verifies, undo restores exactly', async () => {
    const pg = page.current;
    await goTo(pg, 'health');
    const broken = {
      theme: 'dark',
      hooks: { Stop: [{ hooks: [{ type: 'command', timeout: 120, command: 'node "C:/nowhere/fuckpilot.mjs" hook claude-code' }] }] },
    };
    fs.writeFileSync(settingsFile, JSON.stringify(broken, null, 2));

    const planWait = pg.waitForResponse((r) => r.url().includes('/api/repair/plan'));
    await pg.locator('#eco-doctor-btn').click();
    const plan = await (await planWait).json();
    assert.equal(plan.ok, true);
    const rewire = plan.items.find((i) => i.id === 'rewire:claude-code');
    assert.ok(rewire && rewire.fixable && !rewire.requiresConfirm, JSON.stringify(plan.items.map((i) => i.id)));
    await pg.waitForSelector('#eco-doctor-result .eco-doctor-head');
    await pg.waitForSelector('#repair-box:not([hidden])');
    assert.equal(await pg.locator('#health-pill').evaluate((el) => el.classList.contains('warn')), true);
    const boxText = await pg.locator('#repair-box').textContent();
    assert.match(boxText, /Claude Code/);
    assert.match(boxText, /Auto-fixable/);
    assert.match(boxText, /What happens:/);
    const chk = pg.locator('[data-repair-id="rewire:claude-code"]');
    assert.equal(await chk.isChecked(), true, 'safe fixes are pre-selected');
    assert.equal(await pg.locator('#repair-apply').isEnabled(), true);

    const applyWait = pg.waitForResponse((r) => r.url().endsWith('/api/repair/apply'));
    await pg.locator('#repair-apply').click();
    const applied = await (await applyWait).json();
    assert.equal(applied.ok, true, JSON.stringify(applied));
    assert.ok(applied.resolvedCount >= 1);
    assert.equal(applied.verification.ok, true);
    await pg.waitForSelector('.repair-result');
    assert.match(await pg.locator('.repair-result').textContent(), /Check passed after repair/);
    await pg.locator('#repair-box').getByText(/Everything looks good/).first().waitFor();
    // the box re-plans after an apply, so wait for the plan instead of reading whatever it holds right now
    await pg.waitForFunction(() => /Everything looks good/.test(document.querySelector('#repair-box')?.textContent || ''), null, { timeout: 60_000 });
    const fixed = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
    assert.equal(JSON.stringify(fixed).includes('nowhere'), false);
    assert.match(JSON.stringify(fixed.hooks), /hook claude-code/);
    assert.equal(await pg.locator('#repair-rollback').isVisible(), true);
    const shot = qaScreenshotPath('usability-03-repair-done.png');
    if (shot) await pg.screenshot({ path: shot, fullPage: true });

    const rbWait = pg.waitForResponse((r) => r.url().endsWith('/api/repair/rollback'));
    await pg.locator('#repair-rollback').click();
    const rb = await (await rbWait).json();
    assert.equal(rb.ok, true);
    await pg.waitForSelector('[data-repair-id="rewire:claude-code"]');
    assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), broken, 'undo restores the broken hook file exactly');
    assert.equal(await pg.locator('#health-pill').evaluate((el) => el.classList.contains('warn')), true);
  });

  await step('Risky fix (adopting a detected env key) needs explicit confirmation, is verified, and can be undone', async () => {
    const pg = page.current;
    saveProviderApiKey('deepseek', '');
    process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY = ENV_SK;
    try {

    const planWait = pg.waitForResponse((r) => r.url().includes('/api/repair/plan'));
    await pg.locator('#eco-doctor-btn').click();
    const plan = await (await planWait).json();
    const adopt = plan.items.find((i) => i.id === 'adopt_key:deepseek');
    assert.ok(adopt && adopt.fixable && adopt.requiresConfirm, JSON.stringify(plan.items.map((i) => i.id)));
    assert.ok(plan.items.some((i) => i.id === 'rewire:claude-code'));
    await pg.waitForSelector('[data-repair-id="adopt_key:deepseek"]');
    const adoptChk = pg.locator('[data-repair-id="adopt_key:deepseek"]');
    assert.equal(await adoptChk.isChecked(), false, 'risky item is never pre-selected');
    const text = await pg.locator('#repair-box').textContent();
    assert.match(text, /Needs confirmation/);
    assert.match(text, /This copies the credential into FuckPilot local secrets/);
    const prechecked = await pg.locator('#repair-box input[data-repair-id]:checked').count();
    assert.ok(prechecked >= 1);
    assert.equal(await pg.locator('#repair-apply').textContent(), `Fix selected (${prechecked})`);

    await adoptChk.check();
    await pg.waitForFunction((n) => document.querySelector('#repair-apply')?.textContent === `Fix selected (${n})`, prechecked + 1);
    const applyWait = pg.waitForResponse((r) => r.url().endsWith('/api/repair/apply'));
    await pg.locator('#repair-apply').click();
    const applied = await (await applyWait).json();
    assert.equal(applied.ok, true, JSON.stringify(applied));
    assert.equal(applied.verification?.ok, true, JSON.stringify(applied.verification?.issues));
    assert.deepEqual((applied.remaining || []).map((i) => i.id || i.code), [], 'every issue should be resolved after the repair');
    assert.equal(getProviderApiKey('deepseek').key, ENV_SK);
    assert.equal(getProviderApiKey('deepseek').source, 'fuckpilot');
    await pg.waitForSelector('.repair-result');
    await pg.waitForFunction(() => /Everything looks good/.test(document.querySelector('#repair-box')?.textContent || ''), null, { timeout: 60_000 });
    assert.equal(await pg.locator('#repair-rollback').isVisible(), true);

    const rbWait = pg.waitForResponse((r) => r.url().endsWith('/api/repair/rollback'));
    await pg.locator('#repair-rollback').click();
    const rb = await (await rbWait).json();
    assert.equal(rb.ok, true);
    assert.equal(getProviderApiKey('deepseek').key, '', 'undo removes the adopted key');
    await pg.waitForSelector('[data-repair-id="adopt_key:deepseek"]');
    assert.equal(await pg.locator('[data-repair-id="adopt_key:deepseek"]').isChecked(), false);

    } finally {
      delete process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY;
      saveProviderApiKey('deepseek', SK);
    }
  });

  await step('Chinese and Spanish locales: new UI is fully translated with no raw keys; mobile 390x844 has 0px overflow', async () => {
    const pg = page.current;
    await goTo(pg, 'preferences');
    await pg.locator('#cfg-ui-lang').selectOption('zh');
    await pg.waitForFunction(() => document.querySelector('#health-title')?.textContent === '健康体检与一键修复');
    assert.equal(await pg.locator('#quick-setup-btn').textContent(), '一键应用推荐设置');
    assert.equal(await pg.locator('#eco-doctor-btn').textContent(), '系统体检 (Doctor)');
    assert.match(await pg.locator('#model-recommend').textContent(), /智能模型推荐/);
    assert.match(await pg.locator('.rec-top').textContent(), /综合推荐/);
    await goTo(pg, 'health');
    const zhWait = pg.waitForResponse((r) => r.url().includes('/api/repair/plan'));
    await pg.locator('#eco-doctor-btn').click();
    await zhWait;
    await pg.waitForFunction(() => /可自动修复|需手动处理|需确认/.test(document.querySelector('#repair-box')?.textContent || ''));
    assert.equal(await pg.locator('.provider-advanced > summary').textContent(), '手动配置模型供应商');
    assert.equal(await pg.locator('#eco-adv-webhook > summary').textContent().then((s) => s.includes('脱敏 Webhook 推送')), true);
    const zhHealth = await pg.locator('#health-card').textContent();
    assert.equal(/healthTitle|repairBadge|repairApplyBtn|quickSetupRunBtn|ecoDoctorBtn/.test(zhHealth), false, 'no raw i18n keys in zh');

    await goTo(pg, 'preferences');
    await pg.locator('#cfg-ui-lang').selectOption('es-ES');
    await pg.waitForFunction(() => document.querySelector('#health-title')?.textContent === 'Comprobación de salud y reparación en un clic');
    await goTo(pg, 'health');
    const esPlanWait = pg.waitForResponse((r) => r.url().includes('/api/repair/plan'));
    await pg.locator('#eco-doctor-btn').click();
    await esPlanWait;
    await pg.waitForFunction(() => /Reparación automática|Requiere acción manual|Requiere confirmación/.test(document.querySelector('#repair-box')?.textContent || ''));
    await goTo(pg, 'model');
    const recEsWait = pg.waitForResponse((r) => r.url().endsWith('/api/recommend/models'));
    await pg.locator('#recommend-btn').click();
    await recEsWait;
    await pg.waitForSelector('.rec-top');
    const recEs = await pg.locator('.rec-top').textContent();
    assert.match(recEs, /Con evaluación real/);
    assert.match(recEs, /18\/18/);
    assert.match(recEs, /Controlada|controlada/);
    const esHealth = await pg.locator('#ammo-card').textContent();
    assert.equal(/recTitle|recBest|recSub|advProviderSummary/.test(esHealth), false, 'no raw i18n keys in es');

    // The recommendation and the repair plan now have separate pages.
    await pg.setViewportSize({ width: 390, height: 844 });
    await pg.waitForTimeout(200);
    const overflow = await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0, `expected 0px horizontal overflow on mobile ecosystem, got ${overflow}`);
    await goTo(pg, 'health');
    assert.equal(await pg.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 0);
    const shot = qaScreenshotPath('usability-04-mobile-es.png');
    if (shot) await pg.screenshot({ path: shot, fullPage: true });
  });

  await step('Zero console errors, page errors or HTTP >= 400 responses', async () => {
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join('; ')}`);
    assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join('; ')}`);
    assert.deepEqual(failedResponses, [], `failed responses: ${failedResponses.join('; ')}`);
  });
} finally {
  if (context) await context.close().catch(() => {});
  await browser.close();
  await srv.close().catch?.(() => {});
  await new Promise((resolve) => provider.close(resolve));
  try { pingChild.kill(); } catch {}
  env.cleanup();
}

const failed = results.filter((r) => !r.ok);
console.log(`\ndashboard usability e2e: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);