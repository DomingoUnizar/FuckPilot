import fs from 'node:fs';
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

function seedRoast({ id, ts, adapter, agentName, model, roast, severity = 3, stubbornness = [] }) {
  appendRecord({
    id,
    ts,
    adapter,
    agentName,
    model,
    verdict: 'roast',
    delivered: true,
    deliveredVia: 'hook',
    deliveryStatus: 'confirmed',
    deliveredAt: ts,
    severity,
    crimes: ['fake_done'],
    stubbornness,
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
  stubbornness: ['fake_empathy'],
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

function qaScreenshotPath(filename) {
  const out = process.env.FUCKPILOT_QA_OUT;
  if (!out) return null;
  fs.mkdirSync(out, { recursive: true });
  return path.join(out, filename);
}

async function assertZeroOverflow(page, label) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.equal(overflow, 0, `expected 0px horizontal overflow (${label}), got ${overflow}`);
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

  await step('Desktop (1280x900): default overview tab, theme toggle (dark/light), and 0px overflow', async () => {
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('#topbar');
    await page.waitForSelector('#workspace-tabs');
    assert.equal(await page.locator('[data-tab-btn="overview"]').getAttribute('aria-selected'), 'true');

    for (const sel of ['#main-card', '#anger-card', '#board-card', '#log-card']) {
      assert.equal(await page.locator(sel).isVisible(), true, `expected ${sel} visible on overview tab`);
    }
    for (const sel of ['#voice-card', '#workshop-card', '#stubborn-card', '#report-card', '#share-card', '#pet-card', '#tts-card', '#health-card', '#agents-card', '#ammo-card', '#ecosystem-card']) {
      assert.equal(await page.locator(sel).isVisible(), false, `expected ${sel} hidden on overview tab`);
    }
    assert.equal(await page.locator('#top-anger').textContent(), '愤怒 45%');
    await assertZeroOverflow(page, 'desktop overview system');

    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme ?? null), null);
    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await assertZeroOverflow(page, 'desktop overview dark');
    const darkOverview = qaScreenshotPath('v1-overview-dark.png');
    if (darkOverview) await page.screenshot({ path: darkOverview, fullPage: true });

    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
    await assertZeroOverflow(page, 'desktop overview light');
    const lightOverview = qaScreenshotPath('v1-overview-light.png');
    if (lightOverview) await page.screenshot({ path: lightOverview, fullPage: true });

    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme ?? null), null);
    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
  });

  await step('Workspace tabs, keyboard shortcuts (2 -> voice), and cross-tab auto-jumps', async () => {
    const tabExpectations = [
      ['voice', ['#voice-card', '#workshop-card', '#stubborn-card'], ['#main-card', '#report-card', '#pet-card', '#ecosystem-card']],
      ['moments', ['#report-card', '#share-card'], ['#main-card', '#voice-card', '#pet-card', '#ecosystem-card']],
      ['companion', ['#pet-card', '#tts-card'], ['#main-card', '#voice-card', '#report-card', '#ecosystem-card']],
      ['ecosystem', ['#health-card', '#agents-card', '#ammo-card', '#ecosystem-card'], ['#main-card', '#voice-card', '#report-card', '#pet-card']],
      ['all', ['#main-card', '#anger-card', '#board-card', '#log-card', '#voice-card', '#workshop-card', '#stubborn-card', '#report-card', '#share-card', '#pet-card', '#tts-card', '#health-card', '#agents-card', '#ammo-card', '#ecosystem-card'], []],
    ];
    for (const [tab, visibleList, hiddenList] of tabExpectations) {
      await page.locator(`[data-tab-btn="${tab}"]`).click();
      assert.equal(await page.locator(`[data-tab-btn="${tab}"]`).getAttribute('aria-selected'), 'true');
      for (const sel of visibleList) assert.equal(await page.locator(sel).isVisible(), true, `expected ${sel} visible on ${tab}`);
      for (const sel of hiddenList) assert.equal(await page.locator(sel).isVisible(), false, `expected ${sel} hidden on ${tab}`);
    }
    assert.equal(await page.locator('#agents li').count(), 10, 'expected 10 adapters in #agents');

    await page.locator('[data-tab-btn="overview"]').click();
    await page.keyboard.press('2');
    assert.equal(await page.locator('[data-tab-btn="voice"]').getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#voice-card').isVisible(), true);
    assert.equal(await page.locator('#main-card').isVisible(), false);

    await page.locator('#workshop-search').focus();
    await page.keyboard.press('1');
    assert.equal(await page.locator('[data-tab-btn="voice"]').getAttribute('aria-selected'), 'true', 'typing inside input must not trigger tab shortcut');
    await page.locator('#workshop-search').fill('');
    await page.locator('#workshop-search').blur();

    await page.keyboard.press('1');
    assert.equal(await page.locator('[data-tab-btn="overview"]').getAttribute('aria-selected'), 'true');

    await page.locator('[data-persona="personal"]').click();
    assert.equal(await page.locator('[data-tab-btn="voice"]').getAttribute('aria-selected'), 'true', 'untrained personal persona must jump to voice tab');
    assert.equal(await page.locator('#voice-card').isVisible(), true);

    await page.locator('[data-tab-btn="overview"]').click();
    await page.locator('.log-share-btn[data-share-record="cw_4"]').click();
    assert.equal(await page.locator('[data-tab-btn="moments"]').getAttribute('aria-selected'), 'true', 'log share button must jump to moments tab');
    assert.equal(await page.locator('#share-card').isVisible(), true);
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '5 / 14');

    await page.locator('[data-tab-btn="overview"]').click();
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
    assert.equal(await page.locator('#top-anger').textContent(), '愤怒 0%');

    await page.locator('#anger-sim').evaluate((el) => {
      el.value = '60';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    assert.equal(await page.locator('#anger-pct').textContent(), '60%');
    const quoteText = await page.locator('#anger-quote').textContent();
    assert.match(quoteText || '', /你他妈怎么还没跑测试/);
    assert.equal(await page.locator('#anger-sim-live').isVisible(), true);

    await page.locator('#anger-sim-live').click();
    assert.equal(await page.locator('#anger-pct').textContent(), '0%');
  });

  await step('Voice card: parse 4 rants, train personal voice, verify active persona, and delete', async () => {
    await page.locator('[data-tab-btn="voice"]').click();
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

  await step('Workshop card: browse, search, install cantonese_boss, activate, create/import custom pack, and uninstall', async () => {
    await page.locator('[data-tab-btn="voice"]').click();
    assert.equal(await page.locator('#workshop-grid .workshop-item').count(), 8);

    await page.locator('#workshop-search').fill('cantonese');
    assert.equal(await page.locator('#workshop-grid .workshop-item').count(), 1);
    await page.locator('[data-ws-install="cantonese_boss"]').click();
    await page.waitForSelector('[data-ws-use="cantonese_boss"]');
    await page.waitForSelector('#personas [data-persona="cantonese_boss"]', { state: 'attached' });

    await page.locator('[data-ws-use="cantonese_boss"]').click();
    await page.waitForFunction(() => document.querySelector('#personas [data-persona="cantonese_boss"]')?.getAttribute('aria-checked') === 'true');
    await page.locator('#workshop-search').fill('');

    const voiceWorkshopDark = qaScreenshotPath('v1-voice-workshop-dark.png');
    if (voiceWorkshopDark) {
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        document.querySelector('#toast')?.classList.remove('show');
      });
      await page.waitForTimeout(420);
      await page.screenshot({ path: voiceWorkshopDark, fullPage: true });
    }

    await page.locator('#workshop-tab-create').click();
    await page.waitForSelector('#workshop-create-form');
    await page.locator('#ws-id').fill('browser_custom_sniper');
    await page.locator('#ws-name-zh').fill('浏览器自定义嘴替');
    await page.locator('#ws-name-en').fill('Browser Custom Sniper');
    await page.locator('#ws-tag-zh').fill('测试工坊创作');
    await page.locator('#ws-style').fill('短句开喷，直接打回没跑测试的交付。');
    await page.locator('#ws-catchphrases').fill('测试没跑, 重来');
    await page.locator('#ws-rage').click();
    await page.locator('#ws-create-submit').click();

    await page.waitForSelector('[data-ws-card="browser_custom_sniper"]');
    await page.waitForSelector('#personas [data-persona="browser_custom_sniper"]', { state: 'attached' });

    const exportJson = await (await fetch(`${baseUrl}/api/workshop/export?id=qa_hunter`, { headers: authHeaders })).json();
    assert.equal(exportJson.ok, true);
    await page.locator('#workshop-tab-create').click();
    await page.locator('#workshop-import-input').fill(exportJson.shareCode);
    await page.locator('#workshop-import-btn').click();
    await page.waitForSelector('[data-ws-card="qa_hunter"]');
    await page.waitForSelector('#personas [data-persona="qa_hunter"]', { state: 'attached' });

    await page.locator('[data-ws-uninstall="qa_hunter"]').click();
    await page.waitForFunction(() => !document.querySelector('#personas [data-persona="qa_hunter"]'));
    await page.locator('[data-ws-uninstall="browser_custom_sniper"]').click();
    await page.waitForFunction(() => !document.querySelector('#personas [data-persona="browser_custom_sniper"]'));
    await page.locator('[data-ws-uninstall="cantonese_boss"]').click();
    await page.waitForFunction(() => !document.querySelector('#personas [data-persona="cantonese_boss"]'));
    assert.equal(await page.locator('#personas [data-persona="zuan"]').getAttribute('aria-checked'), 'true');
  });

  await step('Voice evolution: opt-in default off, observe renders stats, and reset clears', async () => {
    await page.locator('[data-tab-btn="voice"]').click();
    const evoBtn = page.locator('#voice-evolve-toggle');
    assert.equal(await evoBtn.getAttribute('aria-checked'), 'false');
    await evoBtn.click();
    await page.waitForFunction(() => document.querySelector('#voice-evolve-toggle')?.getAttribute('aria-checked') === 'true');

    await fetch(`${baseUrl}/api/voice/observe`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt: '操，怎么又不跑测试？！', agentName: 'Claude Code', previousCrimes: ['fake_done'] }),
    });
    await page.reload({ waitUntil: 'networkidle' });
    assert.equal(await page.locator('[data-tab-btn="voice"]').getAttribute('aria-selected'), 'true', 'hash #tab=voice must persist across reload');
    await page.waitForSelector('#voice-evolve-stage');
    assert.match(await page.locator('#voice-evolution').textContent(), /Claude Code/);

    await page.locator('#voice-evolve-reset').click();
    await page.waitForFunction(() => !document.querySelector('#voice-evolve-reset'));
    await page.locator('#voice-evolve-toggle').click();
    await page.waitForFunction(() => document.querySelector('#voice-evolve-toggle')?.getAttribute('aria-checked') === 'false');
  });

  await step('Stubborn detector card: 6 pattern rows, hit count, log tag, and switch persist', async () => {
    await page.locator('[data-tab-btn="voice"]').click();
    const rowCount = await page.locator('#stubborn-table .stubborn-row:not(.is-head)').count();
    assert.equal(rowCount, 6);
    const stBtn = page.locator('#stubborn-enabled');
    assert.equal(await stBtn.getAttribute('aria-checked'), 'true');
    await stBtn.click();
    await page.waitForFunction(() => document.querySelector('#stubborn-enabled')?.getAttribute('aria-checked') === 'false');
    await stBtn.click();
    await page.waitForFunction(() => document.querySelector('#stubborn-enabled')?.getAttribute('aria-checked') === 'true');

    await page.locator('[data-tab-btn="overview"]').click();
    assert.ok((await page.locator('#log .tag.stubborn').count()) >= 1);
  });

  await step('Daily Report card: verifies 13 roasts, 4 agent bars, date switch, and 2x PNG download', async () => {
    await page.locator('[data-tab-btn="moments"]').click();
    assert.match(await page.locator('#report-roasts-val').textContent(), /13\s*次/);
    const barNames = await page.locator('.report-bar-name').allTextContents();
    assert.deepEqual(barNames, ['ChatGPT Work', 'Codex', 'Claude Code', 'Antigravity']);

    await page.locator('#report-date').selectOption('2026-12-08');
    await page.waitForFunction(() => document.querySelector('#report-roasts-val')?.textContent?.includes('1'));
    assert.deepEqual(await page.locator('.report-bar-name').allTextContents(), ['Claude Code']);

    await page.locator('#report-date').selectOption(todayStr);
    await page.waitForFunction(() => document.querySelector('#report-roasts-val')?.textContent?.includes('13'));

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

  await step('Share card: navigation, cross-tab log jump, 3 themes + 2x PNG export, pin/filters, markdown', async () => {
    await page.locator('[data-tab-btn="moments"]').click();
    const firstIndex = await page.locator('#share-index').textContent();
    assert.match(firstIndex || '', /^\d+ \/ \d+/);
    const initialIdx = Number((firstIndex || '1 / 1').split('/')[0].trim());
    await page.locator('#share-next').click();
    const afterNext = Number(((await page.locator('#share-index').textContent()) || '1 / 1').split('/')[0].trim());
    assert.notEqual(afterNext, initialIdx);
    await page.locator('#share-prev').click();
    const afterPrev = Number(((await page.locator('#share-index').textContent()) || '1 / 1').split('/')[0].trim());
    assert.equal(afterPrev, initialIdx);

    await page.locator('[data-tab-btn="overview"]').click();
    await page.locator('.log-share-btn[data-share-record="ag_0"]').click();
    await page.waitForFunction(() => document.querySelector('[data-tab-btn="moments"]')?.getAttribute('aria-selected') === 'true');
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '13 / 14');

    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#share-save').click(),
    ]);
    assert.match(download.suggestedFilename(), /^fuckpilot-moment-\d{4}\.png$/);
    const dlPath = await download.path();
    const pngBuf = fs.readFileSync(dlPath);
    const { width, height } = parsePngDimensions(pngBuf);
    assert.equal(width, 2080, `expected 2x Share PNG width 2080, got ${width}`);
    assert.ok(height >= 900, `expected 2x Share PNG height >= 900, got ${height}`);

    await page.locator('[data-share-theme="terminal"]').click();
    await page.waitForFunction(() => document.querySelector('#share-preview')?.classList.contains('theme-terminal'));
    await page.locator('[data-share-theme="poster"]').click();
    await page.waitForFunction(() => document.querySelector('#share-preview')?.classList.contains('theme-poster'));
    const [posterDl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#share-save').click(),
    ]);
    assert.equal(parsePngDimensions(fs.readFileSync(await posterDl.path())).width, 2080);
    await page.locator('[data-share-theme="dark"]').click();
    await page.waitForFunction(() => document.querySelector('#share-preview')?.classList.contains('theme-dark'));

    const pinBtn = page.locator('#share-pin');
    assert.equal(await pinBtn.getAttribute('aria-pressed'), 'false');
    await pinBtn.click();
    await page.waitForFunction(() => document.querySelector('#share-pin')?.getAttribute('aria-pressed') === 'true');
    assert.equal(await page.locator('#share-preview .share-pin-pill').isVisible(), true);

    await page.locator('[data-share-filter="pinned"]').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '1 / 1');
    await page.locator('[data-share-filter="stubborn"]').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '1 / 1');
    await page.locator('[data-share-filter="all"]').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.includes('/ 14'));

    const [mdDl] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('#share-export-md').click(),
    ]);
    assert.equal(mdDl.suggestedFilename(), 'fuckpilot-moments.md');
    const mdText = fs.readFileSync(await mdDl.path(), 'utf8');
    assert.match(mdText, /# FuckPilot/);
    assert.match(mdText, /已收藏/);

    await pinBtn.click();
    await page.waitForFunction(() => document.querySelector('#share-pin')?.getAttribute('aria-pressed') === 'false');
  });

  await step('Pet card & /pet.html: toggles persist, speaking animation & furious demo render cleanly', async () => {
    await page.locator('[data-tab-btn="companion"]').click();
    const petEn = page.locator('#pet-enabled');
    const petCt = page.locator('#pet-click-through');
    assert.equal(await petEn.getAttribute('aria-checked'), 'false');
    assert.equal(await petCt.getAttribute('aria-checked'), 'true');
    await petEn.click();
    await page.waitForFunction(() => document.querySelector('#pet-enabled')?.getAttribute('aria-checked') === 'true');
    await petCt.click();
    await page.waitForFunction(() => document.querySelector('#pet-click-through')?.getAttribute('aria-checked') === 'false');

    const companionDark = qaScreenshotPath('v1-companion-dark.png');
    if (companionDark) {
      await page.evaluate(() => {
        window.scrollTo(0, 0);
        document.querySelector('#toast')?.classList.remove('show');
      });
      await page.waitForTimeout(420);
      await page.screenshot({ path: companionDark, fullPage: true });
    }

    updateState((s) => {
      s.sessions['claude-code:demo'] = {
        adapter: 'claude-code',
        agentName: 'Claude Code',
        anger: 72,
        angerUpdatedAt: Date.now(),
        lastSeen: Date.now(),
      };
    });

    const petPage = await context.newPage();
    attachWatchers(petPage);
    await petPage.setViewportSize({ width: 430, height: 184 });
    await petPage.goto(`${baseUrl}/pet.html`, { waitUntil: 'networkidle' });
    await petPage.waitForSelector('.pet-card.is-draggable[data-mood="furious"]');
    assert.equal(await petPage.locator('#pet-patience-val').textContent(), '28%');
    assert.equal(await petPage.locator('#pet-speaking').isVisible(), false, '#pet-speaking must stay hidden when not speaking');
    const petFurious = qaScreenshotPath('pet-furious.png');
    if (petFurious) await petPage.screenshot({ path: petFurious });

    await fetch(`${baseUrl}/api/tts/test`, {
      method: 'POST',
      headers: { ...authHeaders, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '喂，测试还没跑就想下班？', tts: { engine: 'browser' } }),
    });
    await petPage.waitForSelector('#pet-card.is-speaking');
    assert.equal(await petPage.locator('#pet-speaking').isVisible(), true);
    const petSpeaking = qaScreenshotPath('pet-speaking.png');
    if (petSpeaking) await petPage.screenshot({ path: petSpeaking });

    await fetch(`${baseUrl}/api/tts/stop`, { method: 'POST', headers: authHeaders, body: '{}' });
    await petPage.waitForFunction(() => !document.querySelector('#pet-card')?.classList.contains('is-speaking'));

    await petPage.goto(`${baseUrl}/pet.html?demo=1`, { waitUntil: 'networkidle' });
    await petPage.waitForSelector('#pet-card');
    await petPage.close();
    await fetch(`${baseUrl}/api/anger/reset`, { method: 'POST', headers: authHeaders, body: '{}' });
  });

  await step('TTS card: toggles, custom engine fields, test & stop controls work cleanly', async () => {
    await page.locator('[data-tab-btn="companion"]').click();
    const ttsEn = page.locator('#tts-enabled');
    const ttsBleep = page.locator('#tts-sfw-bleep');
    const ttsQuiet = page.locator('#tts-quiet-enabled');
    assert.equal(await ttsEn.getAttribute('aria-checked'), 'false');
    assert.equal(await page.locator('#tts-custom-fields').isVisible(), false);

    await ttsEn.click();
    await page.waitForFunction(() => document.querySelector('#tts-enabled')?.getAttribute('aria-checked') === 'true');
    // Advanced voice settings start folded: basic controls are visible, advanced ones need the summary opened.
    assert.equal(await page.locator('#tts-sfw-bleep').isVisible(), false, 'advanced TTS controls start folded');
    await page.locator('.tts-adv summary').click();
    assert.equal(await page.locator('#tts-sfw-bleep').isVisible(), true);
    await ttsBleep.click();
    await page.waitForFunction(() => document.querySelector('#tts-sfw-bleep')?.getAttribute('aria-checked') === 'true');
    await ttsQuiet.click();
    await page.waitForFunction(() => document.querySelector('#tts-quiet-enabled')?.getAttribute('aria-checked') === 'true');

    await page.locator('#tts-engine').selectOption('custom');
    await page.waitForFunction(() => !document.querySelector('#tts-custom-fields')?.hidden);
    assert.equal(await page.locator('#tts-endpoint').isVisible(), true);
    assert.equal(await page.locator('#tts-model').isVisible(), true);
    assert.equal(await page.locator('#tts-api-key').isVisible(), true);

    await page.locator('#tts-engine').selectOption('browser');
    await page.waitForFunction(() => document.querySelector('#tts-custom-fields')?.hidden === true);

    await page.locator('#tts-test').click();
    await page.waitForFunction(() => document.querySelector('#tts-status')?.textContent?.includes('正在朗读'));
    await page.locator('#tts-stop').click();
    await page.waitForFunction(() => document.querySelector('#tts-status')?.textContent?.includes('待命中'));

    await ttsEn.click();
    await page.waitForFunction(() => document.querySelector('#tts-enabled')?.getAttribute('aria-checked') === 'false');
    await ttsBleep.click();
    await ttsQuiet.click();
  });

  await step('Ecosystem card: Doctor check, Backup export (key-free), and Webhook add/test/delete', async () => {
    await page.locator('[data-tab-btn="ecosystem"]').click();
    assert.equal(await page.locator('#agents li').count(), 10, 'expected 10 adapters in #agents');
    // Language, webhook, backup and API sections are folded as advanced settings by default.
    for (const sel of ['#eco-adv-lang', '#eco-adv-webhook', '#eco-adv-backup', '#eco-adv-api']) {
      assert.equal(await page.locator(`${sel} > summary`).isVisible(), true, `expected ${sel} summary visible`);
      assert.equal(await page.locator(sel).evaluate((el) => el.open), false, `expected ${sel} folded by default`);
    }
    assert.equal(await page.locator('#wh-name').isVisible(), false, 'webhook form starts folded');
    await page.locator('#eco-adv-webhook > summary').click();
    await page.waitForFunction(() => document.querySelector('#eco-adv-webhook')?.open === true);

    const whPayloads = [];
    const whSrv = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        whPayloads.push(JSON.parse(body));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('{"ok":true}');
      });
    });
    await new Promise((r) => whSrv.listen(0, '127.0.0.1', r));
    const whUrl = `http://127.0.0.1:${whSrv.address().port}/hook`;

    try {
      await page.locator('#wh-name').fill('QA Discord');
      await page.locator('#wh-format').selectOption('discord');
      await page.locator('#wh-url').fill(whUrl);
      await page.locator('#wh-add').click();
      await page.waitForSelector('.eco-wh-item');

      await page.locator('[data-wh-test]').first().click();
      const deadline = Date.now() + 5000;
      while (whPayloads.length < 1 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 100));
      assert.equal(whPayloads.length, 1);
      assert.match(JSON.stringify(whPayloads[0]), /FuckPilot/);

      await page.locator('#eco-doctor-btn').click();
      await page.waitForSelector('#eco-doctor-result .eco-doctor-head');
      const docText = await page.locator('#eco-doctor-result').textContent();
      assert.match(docText || '', /\/ 10/);
      assert.match(docText || '', /通过|PASS/);
      await page.waitForSelector('#repair-box:not([hidden])');
      assert.match((await page.locator('#repair-box').textContent()) || '', /可自动修复|需手动处理|需确认/, 'repair plan should list issues for the current environment');

      await page.locator('#eco-adv-backup > summary').click();
      await page.waitForFunction(() => document.querySelector('#eco-adv-backup')?.open === true);
      const [bundleDl] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('#backup-export').click(),
      ]);
      assert.equal(bundleDl.suggestedFilename(), 'fuckpilot-bundle.json');
      const bundleRaw = fs.readFileSync(await bundleDl.path(), 'utf8');
      const bundleJson = JSON.parse(bundleRaw);
      assert.equal(bundleJson.schema, 'fuckpilot.bundle.v1');
      assert.equal(bundleRaw.includes('sk-testkeytestkeytestkey'), false);

      await page.locator('[data-wh-del]').first().click();
      await page.waitForFunction(() => document.querySelectorAll('.eco-wh-item').length === 0);
    } finally {
      await new Promise((r) => whSrv.close(r));
    }
  });

  await step('Mobile (390x844): 0px overflow in dark/light themes and bilingual ZH/EN switch', async () => {
    await page.locator('[data-tab-btn="overview"]').click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(150);

    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await page.evaluate(() => {
      window.scrollTo(0, 0);
      document.querySelector('#toast')?.classList.remove('show');
    });
    await page.waitForTimeout(420);
    await assertZeroOverflow(page, 'mobile overview dark zh');
    const mobileDark = qaScreenshotPath('v1-mobile-dark.png');
    if (mobileDark) await page.screenshot({ path: mobileDark, fullPage: true });

    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'light');
    await assertZeroOverflow(page, 'mobile overview light zh');

    await page.locator('[data-tab-btn="all"]').click();
    await page.waitForTimeout(100);
    await assertZeroOverflow(page, 'mobile all light zh');

    await page.locator('#lang').click();
    assert.equal(await page.locator('[data-tab-btn="overview"]').textContent(), 'Overview');
    assert.equal(await page.locator('[data-tab-btn="voice"]').textContent(), 'Voice & Workshop');
    assert.equal(await page.locator('[data-tab-btn="moments"]').textContent(), 'Moments');
    assert.equal(await page.locator('[data-tab-btn="companion"]').textContent(), 'Pet & Voice');
    assert.equal(await page.locator('[data-tab-btn="ecosystem"]').textContent(), 'Ecosystem');
    assert.equal(await page.locator('[data-tab-btn="all"]').textContent(), 'All');
    assert.equal(await page.locator('#anger-title').textContent(), 'Anger Meter');
    assert.equal(await page.locator('#voice-title').textContent(), 'My Personal Voice');
    assert.equal(await page.locator('#workshop-title').textContent(), 'Community Persona Workshop');
    assert.equal(await page.locator('#report-title').textContent(), 'Daily Rage Report');
    assert.equal(await page.locator('#pet-title').textContent(), 'Desktop Floating Pet');
    assert.equal(await page.locator('#tts-title').textContent(), 'Voice Roast (TTS)');
    assert.equal(await page.locator('#tts-test').textContent(), 'Test Voice');
    assert.equal(await page.locator('#tts-stop').textContent(), 'Stop');
    assert.equal(await page.locator('#stubborn-title').textContent(), 'Stubborn Excuse Detector');
    assert.equal(await page.locator('#share-title').textContent(), 'Rage Moments');
    assert.equal(await page.locator('#share-export-md').textContent(), 'Export Bundle (.md)');
    assert.equal(await page.locator('#share-pin').textContent(), 'Pin');
    assert.equal(await page.locator('#ecosystem-title').textContent(), 'Cross-Platform Ecosystem');
    await assertZeroOverflow(page, 'mobile all light en');

    await page.locator('#theme-toggle').click();
    await page.locator('#theme-toggle').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    await assertZeroOverflow(page, 'mobile all dark en');
  });

  await step('Snapshot mode (redacted, missing new fields): renders cleanly with 0 errors', async () => {
    const snapDir = path.join(env.root, 'snap-ro');
    exportSnapshot(snapDir, { redact: true });
    const stateFile = path.join(snapDir, 'state.json');
    const snapJson = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    delete snapJson.anger;
    delete snapJson.dailyReport;
    delete snapJson.tts;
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
      assert.equal(await snapPage.locator('#quick-roast').isDisabled(), true);

      await snapPage.locator('[data-tab-btn="voice"]').click();
      assert.equal(await snapPage.locator('#voice-status').textContent(), '未导入');

      await snapPage.locator('[data-tab-btn="moments"]').click();
      assert.equal(await snapPage.locator('#report-date').isDisabled(), true);

      await snapPage.locator('#lang').click();
      await snapPage.locator('[data-tab-btn="voice"]').click();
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
