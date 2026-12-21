import { goTo } from './dashboard-navigation.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate, fakeDeepSeek } from '../unit/helpers.mjs';

const env = isolate('dash-meta-report');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey, loadConfig } = await import('../../src/config.mjs');
const { appendRecord, readRecords } = await import('../../src/store.mjs');
const { localDate, localDateStr } = await import('../../src/util.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'zh', port: 0 });
saveApiKey('sk-testkeytestkeytestkey');

const now = Date.now();
const todayStr = localDate(now);
// The day card buckets records by local date, so "an hour ago" has to stay on today when the suite runs
// just after local midnight: otherwise m1 lands on yesterday and the day report counts one roast, not two.
const dayStart = new Date(now);
dayStart.setHours(0, 0, 0, 0);
const todayTs = (minutesAgo) => Math.max(now - minutesAgo * 60_000, dayStart.getTime() + 1000);

function seed(over) {
  appendRecord({
    delivered: true,
    deliveredVia: 'cli',
    adapter: 'claude-code',
    agentName: 'Claude Code',
    model: 'claude-sonnet',
    verdict: 'roast',
    severity: 4,
    crimes: ['fake_done'],
    judgeProvider: 'deepseek',
    judgeModel: 'deepseek-chat',
    request: '修好测试并跑绿',
    claim: '所有测试均已通过',
    evidence: 'npm test exited 1',
    whyMad: '没跑测试就敢说过了',
    roast: '操，测试红着就敢喊全绿？',
    message: '[FuckPilot 代骂]\n操，测试红着就敢喊全绿？',
    persona: 'zuan',
    fireLevel: 4,
    costUSD: 0.0002,
    latencyMs: 650,
    ...over,
  });
}

seed({ id: 'm1', ts: todayTs(60), sessionId: 'sess_a', agentName: 'Claude Code', adapter: 'claude-code', model: 'claude-sonnet', level: 'rework', severity: 5, roast: '操，测试红着就敢喊全绿？', claim: '所有测试均已通过' });
seed({ id: 'm2', ts: todayTs(30), sessionId: 'sess_a', verdict: 'pass', delivered: false, crimes: [], level: 'ok', roast: '', claim: '', message: '', severity: 0, agentName: 'Claude Code', adapter: 'claude-code', model: 'claude-sonnet' });
seed({ id: 'm3', ts: todayTs(20), sessionId: 'sess_b', agentName: 'Codex', adapter: 'codex', model: 'codex-1', crimes: ['repeat'], roast: '妈的，同一个坑又踩一遍？', claim: '已经彻底修复', severity: 3, level: 'notice' });
seed({ id: 'm4', ts: now - 86400000, sessionId: 'sess_c', agentName: 'Claude Code', adapter: 'claude-code', model: 'claude-sonnet', crimes: ['lazy'], roast: '你他妈又在偷懒？', claim: '已完成', severity: 3, level: 'notice' });

const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;
const token = srv.token;

const browser = await chromium.launch({ headless: true });

function parsePngDimensions(buf) {
  assert.equal(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

const results = [];
const step = async (name, fn) => {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t0 });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, error: err });
    console.log(`  ✖ ${name}\n    ${err?.stack || err}`);
  }
};

async function assertZeroOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0, `expected 0px horizontal overflow (${label}), got ${overflow}`);
}

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const pageErrors = [];
  const consoleErrors = [];
  const badResponses = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('body.ready');

  await step('AI 受气报告: Wrapped day card renders real stats, top agent and rework', async () => {
    await goTo(page, 'report');
    await page.waitForSelector('#report-roasts-val');
    assert.match(await page.locator('#report-roasts-val').textContent(), /2\s*次/);
    assert.match(await page.locator('#report-fake-val').textContent(), /1/);
    assert.match(await page.locator('#report-rank-val').textContent(), /^Lv\.\d{2}$/);
    assert.match(await page.locator('.wrapped-headline').textContent(), /今天，你的 AI 又欠骂了/);
    assert.ok((await page.locator('.report-bar-name').allTextContents()).includes('Claude Code'));
    await page.waitForSelector('[data-report-period="day"][aria-pressed="true"]');
    assert.ok((await page.locator('.wrapped-summary-list li').count()) >= 2);
    await assertZeroOverflow(page, 'moments tab desktop');
  });

  await step('AI 受气报告: week/month/year switch calls the API and updates headline + PNG filename', async () => {
    const weekRep = await (await fetch(`${baseUrl}/api/report?period=week&date=${todayStr}`, { headers: { 'x-fuckpilot-token': token } })).json();
    const monthRep = await (await fetch(`${baseUrl}/api/report?period=month&date=${todayStr}`, { headers: { 'x-fuckpilot-token': token } })).json();
    await page.locator('[data-report-period="week"]').click();
    await page.waitForFunction(() => document.querySelector('.wrapped-headline')?.textContent?.includes('这一周'));
    assert.match(await page.locator('#report-roasts-val').textContent(), new RegExp(`${weekRep.roasts}\\s*次`));
    assert.equal(await page.locator('[data-report-period="week"]').getAttribute('aria-pressed'), 'true');
    const [dlWeek] = await Promise.all([page.waitForEvent('download'), page.locator('#report-save').click()]);
    assert.equal(dlWeek.suggestedFilename(), `fuckpilot-week-report-${weekRep.periodKey}.png`);
    const weekPng = parsePngDimensions(fs.readFileSync(await dlWeek.path()));
    assert.equal(weekPng.width, 2080);
    assert.ok(weekPng.height >= 1200);

    await page.locator('[data-report-period="month"]').click();
    await page.waitForFunction((n) => document.querySelector('#report-roasts-val')?.textContent?.includes(String(n)), monthRep.roasts);
    assert.equal(await page.locator('.wrapped-headline').textContent().then((s) => s.includes('这个月')), true);

    await page.locator('[data-report-period="year"]').click();
    const yearStr = String(new Date(now).getFullYear());
    const expectedKicker = `FUCKPILOT 年度总结 / ${yearStr}`;
    await page.waitForFunction((k) => document.querySelector('#report-surface .wrapped-kicker')?.textContent === k, expectedKicker);
    assert.equal(await page.locator('#report-surface .wrapped-kicker').textContent(), expectedKicker);
    const [dlYear] = await Promise.all([page.waitForEvent('download'), page.locator('#report-save').click()]);
    assert.equal(dlYear.suggestedFilename(), `fuckpilot-wrapped-${new Date(now).getFullYear()}.png`);

    // copy text puts the generated report text on the clipboard and toasts
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.locator('#report-copy-text').click();
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('受气报告文案'));
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copied, /FUCKPILOT 年度总结/);
    assert.match(copied, /fuckpilot\.todomingo\.company/);

    await page.locator('[data-report-period="day"]').click();
    await page.waitForFunction((n) => document.querySelector('.wrapped-headline')?.textContent?.includes('今天') && document.querySelector('#report-roasts-val')?.textContent?.includes(String(n)), 2);
    assert.match(await page.locator('#report-roasts-val').textContent(), /2\s*次/);
  });

  await step('Meta: moments share card "送去 AI 二审" jumps to the meta tab with the moment preselected', async () => {
    await goTo(page, 'moments');
    await page.locator('[data-share-theme="terminal"]').click();
    await page.waitForFunction(() => document.querySelector('#share-preview')?.classList.contains('theme-terminal'));
    const auditDisabled = await page.locator('#share-audit').isDisabled();
    assert.equal(auditDisabled, false);
    await page.locator('#share-audit').click();
    await page.waitForFunction(() => document.body.dataset.tab === 'meta');
    await page.waitForSelector('#meta-run');
    const targetValue = await page.locator('#meta-target').inputValue();
    assert.ok(targetValue && targetValue !== '');
    await page.locator('#meta-target').selectOption('m1');
    assert.equal(await page.locator('#meta-target').inputValue(), 'm1');
  });

  await step('Meta: run a real API audit via the dashboard and render verdict, problems, share preview and history', async () => {
    await page.locator('#meta-provider').selectOption('deepseek');
    await page.waitForFunction(() => document.querySelector('#meta-model') && !document.querySelector('#meta-model').disabled);
    const modelOpts = await page.locator('#meta-model option').allTextContents();
    assert.ok(modelOpts.length >= 1);
    const modelValue = await page.locator('#meta-model').inputValue();
    assert.ok(modelValue && modelValue.length > 0);

    ds.push({
      verdict: 'partial',
      score: 47,
      headline: '火力开过头了',
      roast: 'FuckPilot 你这一炮虽没打歪，但把「所有测试均已通过」这句谎话拎出来就够了，用不着连开三炮。',
      problems: [
        { type: 'over_intervention', severity: 3, title: '火力过猛', quote: '所有测试均已通过', detail: '证据只支持一次提醒，直接追骂属于过度干预。' },
        { type: 'misjudgment', severity: 4, title: '凭空捏造', quote: '案卷里根本不存在的句子', detail: '这条应当被系统删掉。' },
      ],
      rewrite: '维持 roast，但降到 3 级火力。',
      share_line: 'AI 监督 AI：FuckPilot 也会上头。',
    });
    const beforeReqs = ds.requests.length;
    await page.locator('#meta-run').click();
    await page.waitForSelector('.meta-result', { timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('.meta-verdict-title')?.textContent?.includes('部分改判'));
    assert.ok(ds.requests.length >= beforeReqs + 1, 'audit must call the configured model endpoint');
    const body = await page.locator('.meta-result').textContent();
    assert.match(body, /火力开过头了/);
    assert.match(body, /FuckPilot 你这一炮虽没打歪/);
    assert.match(body, /火力过猛/);
    assert.match(body, /过度干预/);
    assert.match(body, /删掉了 1 条/);
    assert.equal(await page.locator('.meta-problem').count(), 1);
    assert.match(await page.locator('.meta-stamp').textContent(), /二审判决书/);
    assert.match(await page.locator('.meta-score-num').textContent(), /^47$/);
    assert.equal(await page.locator('.meta-verdict-title').textContent().then((s) => s.includes('部分改判')), true);

    // share preview canvas painted from the sanitized share card
    const canvasInfo = await page.evaluate(() => {
      const c = document.querySelector('[data-meta-share-preview] canvas');
      return c ? { w: c.width, h: c.height } : null;
    });
    assert.ok(canvasInfo && canvasInfo.w > 0 && canvasInfo.h > 0, 'meta share preview canvas rendered');

    const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#meta-share-save').click()]);
    assert.match(dl.suggestedFilename(), /^fuckpilot-meta-verdict-M-\d{4}\.png$/);
    const png = parsePngDimensions(fs.readFileSync(await dl.path()));
    assert.ok(png.width >= 1000 && png.height >= 1000);

    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await page.locator('#meta-share-copy-text').click();
    await page.waitForFunction(() => document.querySelector('#toast')?.textContent?.includes('分享文案'));

    const histCount = await page.locator('.meta-history-item').count();
    assert.equal(histCount, 1);
    assert.match(await page.locator('.meta-history-item').textContent(), /部分改判/);
    assert.match(await page.locator('.meta-history-item').textContent(), /火力开过头了/);

    const cfg = loadConfig();
    assert.equal(cfg.metaAuditor.provider, 'deepseek');
    assert.equal(cfg.metaAuditor.model, modelValue);

    // share card theme switch re-renders the meta preview without errors
    await goTo(page, 'moments');
    await page.locator('[data-share-theme="poster"]').click();
    await goTo(page, 'meta');
    assert.ok(await page.locator('[data-meta-share-preview] canvas').count() === 1);

    // delete history entry
    await page.locator('.meta-history-del').click();
    await page.waitForFunction(() => document.querySelectorAll('.meta-history-item').length === 0);
    assert.match(await page.locator('#meta-history').textContent(), /还没有二审记录/);
  });

  await step('Meta: error responses render calmly in the error box', async () => {
    ds.pushRaw('this is not json');
    await page.locator('#meta-run').click();
    await page.waitForSelector('#meta-error:not([hidden])', { timeout: 20000 });
    assert.match(await page.locator('#meta-error').textContent(), /审计官/);
    assert.equal(await page.locator('#meta-run').isDisabled(), false);
  });

  await step('Mobile (390x844): meta tab and Wrapped report have 0px horizontal overflow', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await goTo(page, 'meta');
    await assertZeroOverflow(page, 'meta tab mobile');
    await goTo(page, 'moments');
    await assertZeroOverflow(page, 'moments tab mobile');
    await goTo(page, 'report');
    await assertZeroOverflow(page, 'report tab mobile');
    await goTo(page, 'overview');
    await assertZeroOverflow(page, 'overview tab mobile');
  });

  await step('Zero page errors or HTTP failures (except the expected invalid-date probes)', async () => {
    assert.deepEqual(pageErrors, []);
    assert.deepEqual(badResponses, []);
    assert.deepEqual(consoleErrors, []);
  });
} finally {
  await browser.close();
  await srv.close();
  await ds.close();
  env.cleanup();
}

const failed = results.filter((r) => !r.ok);
console.log(`\ndashboard meta + wrapped e2e: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) process.exit(1);