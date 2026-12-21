import { goTo, tool } from './dashboard-navigation.mjs';
import http from 'node:http';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';

const env = isolate('dashboard-providers');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const requests = [];
const provider = http.createServer((req, res) => {
  let body = '';
  req.on('data', (chunk) => { body += chunk; });
  req.on('end', () => {
    let parsed = null;
    try { parsed = JSON.parse(body); } catch {}
    requests.push({ url: req.url, headers: req.headers, body: parsed });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/v1/report') return res.end(JSON.stringify({ ok: true, id: 'FP-20261215-ABCDEFGH' }));
    if (req.url === '/v1/models') {
      return res.end(JSON.stringify({ data: [{ id: 'gpt-test', object: 'model' }, { id: 'local-test', object: 'model' }] }));
    }
    return res.end(JSON.stringify({
      id: 'dashboard-test', model: parsed?.model || 'local-test',
      choices: [{ message: { role: 'assistant', content: JSON.stringify({
        verdict: 'roast', severity: 4, crimes: ['fake_done'], evidence: 'The test failed.',
        roast: 'You said the tests passed while one failed. Run them again and fix it.',
        demand: 'Run the tests and show the real output.', summary: 'False test claim',
      }) } }],
      usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
    }));
  });
});
await new Promise((resolve) => provider.listen(0, '127.0.0.1', resolve));
const baseUrl = `http://127.0.0.1:${provider.address().port}/v1`;
process.env.FUCKPILOT_DIAGNOSTICS_URL = baseUrl + '/report';
process.env.FUCKPILOT_DIAGNOSTICS_TOKEN = 'local-test-only-'.repeat(3);
const apiKey = ['sk', 'dashboardbrowserfakekey'].join('-');
const { saveConfig, saveProviderApiKey, loadConfig, getProviderApiKey } = await import('../../src/config.mjs');
saveConfig({ provider: 'deepseek', uiLanguage: 'en', port: 23978, providers: { deepseek: { baseUrl, model: 'deepseek-flash' }, lmstudio: { baseUrl, model: 'local-test' } } });
saveProviderApiKey('deepseek', ['sk', 'initialdashboardfakekey'].join('-'));
const { startServer } = await import('../../src/daemon/server.mjs');
const daemon = await startServer({ quiet: true });
const browser = await chromium.launch({ channel: 'chromium', headless: true });
const page = await browser.newPage();
const pageErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));

try {
  await page.goto(`http://127.0.0.1:${daemon.port}`, { waitUntil: 'networkidle' });
  await goTo(page, 'model');
  // Manual provider fields are folded under advanced settings, and the recommendation panel is visible without unfolding.
  assert.equal(await page.locator('#model-recommend').isVisible(), true);
  assert.equal(await page.locator('#provider-id').isVisible(), false, 'manual provider fields start folded');
  await page.locator('.provider-advanced > summary').click();
  await page.locator('#provider-id').waitFor();
  await page.locator('#provider-id').selectOption('openai');
  await page.locator('#provider-base-url').fill(baseUrl);
  await page.locator('#provider-model').fill('gpt-test');
  await page.locator('#provider-api-key').fill(apiKey);
  await page.locator('#provider-probe').click();
  await page.locator('#provider-probe-status.ok').waitFor();
  assert.match(await page.locator('#provider-probe-status').textContent(), /Connected/);
  assert.equal(requests.filter((request) => request.url === '/v1/models').length, 1);
  assert.equal(requests.filter((request) => request.url === '/v1/chat/completions').length, 0, 'probe must not send paid chat');

  await page.locator('.provider-routing summary').click();
  await page.locator('[data-provider-fallback="lmstudio"]').check();
  const selectedResponse = page.waitForResponse((response) => response.url().endsWith('/api/v1/providers/select'));
  await page.locator('#provider-save').click();
  assert.equal((await selectedResponse).status(), 200);
  await page.waitForFunction(() => document.querySelector('.provider-current')?.textContent.includes('gpt-test'));
  assert.equal(loadConfig().provider, 'openai');
  assert.deepEqual(loadConfig().fallbackProviders, ['lmstudio']);
  assert.equal(getProviderApiKey('openai').key, apiKey);
  assert.equal(await page.locator('#provider-api-key').inputValue(), '');
  assert.equal((await page.content()).includes(apiKey), false);

  await goTo(page, 'limits');
  await page.locator('#adv-details > summary').click();
  await page.locator('#adv input[name="dailyTokenLimit"]').fill('3456789');
  const budgetSaved = page.waitForResponse(r => r.url().endsWith('/api/config') && r.request().postData()?.includes('3456789'));
  await page.locator('#adv-save').click();
  assert.equal((await budgetSaved).status(), 200);
  await page.waitForFunction(() => document.querySelector('#adv input[name="dailyTokenLimit"]')?.value === '3456789');
  assert.equal(loadConfig().dailyTokenLimit, 3456789);

  await goTo(page, 'model');
  await tool(page, '#ui-lang-select', 'zh');
  await page.waitForFunction(() => document.querySelector('#ammo-title')?.textContent === '模型设置');
  await tool(page, '#ui-lang-select', 'es-ES');
  await page.waitForFunction(() => document.querySelector('#ammo-title')?.textContent === 'Ajustes del modelo');
  await tool(page, '#ui-lang-select', 'en');

  await page.locator('#provider-id').selectOption('lmstudio');
  await page.locator('#provider-base-url').fill(baseUrl);
  await page.locator('#provider-model').fill('local-test');
  await page.locator('#provider-probe').click();
  await page.locator('#provider-probe-status.ok').waitFor();
  const localSelected = page.waitForResponse((response) => response.url().endsWith('/api/v1/providers/select'));
  await page.locator('#provider-save').click();
  assert.equal((await localSelected).status(), 200);
  await page.waitForFunction(() => document.querySelector('.provider-current')?.textContent.includes('local-test'));
  assert.equal(loadConfig().provider, 'lmstudio');
  assert.equal(loadConfig().providers.lmstudio.model, 'local-test');

  await page.reload({ waitUntil: 'networkidle' });
  await goTo(page, 'model');
  assert.equal(await page.locator('#provider-id').isVisible(), false, 'advanced block folds again after reload');
  await page.locator('.provider-advanced > summary').click();
  assert.equal(await page.locator('#provider-id').inputValue(), 'lmstudio');
  assert.equal(await page.locator('#provider-api-key').inputValue(), '');
  assert.equal((await page.content()).includes(apiKey), false);

  await goTo(page, 'voice');
  const previewResponse = page.waitForResponse((response) => response.url().endsWith('/api/preview'));
  await page.locator('#try').click();
  const preview = await previewResponse;
  const previewBody = await preview.json();
  assert.equal(preview.status(), 200);
  assert.equal(previewBody.ok, true, JSON.stringify(previewBody));
  await page.waitForFunction(() => document.querySelector('#demo-line')?.textContent.includes('You said the tests passed'));
  assert.equal(requests.some((request) => request.url === '/v1/chat/completions' && request.body?.model === 'local-test'), true);
  // FP-06: keep the old response in flight past the input debounce. Send through the
  // real digest cache to the loopback receiver and inspect the actual uploaded bytes.
  await goTo(page, 'feedback');
  await page.click('#diag-preview');
  await page.waitForFunction(() => document.querySelector('#diag-json').textContent.includes('createdAt'));
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/diagnostics/preview', async (route) => {
    const response = await route.fetch();
    if (route.request().postDataJSON().note === 'old note') await gate;
    await route.fulfill({ response });
  });
  const old = page.waitForRequest((req) => req.url().endsWith('/diagnostics/preview') && req.postDataJSON().note === 'old note');
  await page.fill('#diag-note', 'old note');
  await old;
  await page.fill('#diag-note', 'corrected note');
  await page.waitForTimeout(700);
  release();
  await page.waitForFunction(() => document.querySelector('#diag-json').textContent.includes('corrected note'));
  await page.click('#diag-send');
  const sent = page.waitForResponse((response) => response.url().endsWith('/diagnostics/send'));
  await page.click('#diag-confirm-send');
  assert.equal((await (await sent).json()).ok, true);
  const uploads = requests.filter((r) => r.url === '/v1/report');
  assert.deepEqual(uploads.map((r) => r.body.note), ['corrected note']);
  assert.equal(uploads[0].headers.authorization, 'Bearer ' + process.env.FUCKPILOT_DIAGNOSTICS_TOKEN);
  console.log('FP-06 corrected preview uploaded once');
  assert.deepEqual(pageErrors, []);
  console.log('dashboard provider setup e2e: discovery, credentials, failover, budgets, i18n, keyless local preview passed');
} finally {
  await browser.close();
  await daemon.close();
  await new Promise((resolve) => provider.close(resolve));
  env.cleanup();
}
