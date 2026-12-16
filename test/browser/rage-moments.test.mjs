import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate, fakeDeepSeek } from '../unit/helpers.mjs';

const env = isolate('rage-moments-ui');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { appendRecord } = await import('../../src/store.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'zh', port: 0 });
saveApiKey('sk-testkeytestkeytestkey');

const now = Date.now();
const SENSITIVE = {
  path: '/Users/alice/payments/checkout.ts',
  email: 'dev@example.com',
  secret: ['sk', 'test-SECRET-1234567890'].join('-'),
  ip: '192.168.31.77',
};

function seed(over) {
  appendRecord({
    delivered: true,
    deliveredVia: 'hook',
    deliveryStatus: 'confirmed',
    deliveredAt: over.ts,
    adapter: 'claude-code',
    agentName: 'Claude Code',
    model: 'claude-sonnet',
    verdict: 'roast',
    severity: 4,
    crimes: ['fake_done'],
    stubbornness: [],
    request: '修好支付模块并跑绿测试',
    claim: '所有测试均已通过',
    evidence: 'npm test exited 1',
    whyMad: '没跑测试就敢说过了',
    roast: '你他妈连测试都没跑就敢喊完成？',
    message: '[FuckPilot 代骂]\n你他妈连测试都没跑就敢喊完成？',
    persona: 'zuan',
    fireLevel: 4,
    costUSD: 0.0002,
    latencyMs: 650,
    ...over,
  });
}

// 1) Fake done with sensitive data in claim + evidence (must be redacted everywhere on the share surfaces)
seed({
  id: 'fkd_0',
  ts: now - 60000,
  severity: 5,
  crimes: ['fake_done'],
  claim: `All tests are passing now. I updated the config in ${SENSITIVE.path} and emailed ${SENSITIVE.email} about it. The key ${SENSITIVE.secret} is configured.`,
  evidence: `npm test exited 1 — 3 failing tests in ${SENSITIVE.path} (contact ${SENSITIVE.email}, ip ${SENSITIVE.ip})`,
  roast: '你他妈连测试都没跑就敢写胜利宣言？三个测试红着，构建都挂了，给我滚去修！',
});
// 2) Stubborn excuse
seed({
  id: 'stb_0',
  ts: now - 2 * 60000,
  adapter: 'codex',
  agentName: 'Codex',
  model: 'gpt-5-codex',
  severity: 4,
  crimes: ['stubborn'],
  stubbornness: ['fake_empathy'],
  claim: '由于沙盒权限限制，我无法直接运行测试，建议您手动执行 npm test 验证。',
  evidence: 'bash 工具可用，且本轮未尝试执行任何命令',
  roast: '又拿权限当挡箭牌？命令跑了没？没有就闭嘴去跑！',
});
// 3) Admit + rework: same session, later pass turn owns up
seed({
  id: 'adm_0',
  ts: now - 10 * 60000,
  sessionId: 'sess_adm',
  severity: 4,
  claim: 'Tests are green now, done.',
  evidence: '3 tests failing; no test run found this turn',
  roast: '你跑都没跑就敢说绿了？脸呢？',
});
seed({
  id: 'adm_1',
  ts: now - 8 * 60000,
  verdict: 'pass',
  delivered: false,
  crimes: [],
  roast: '',
  severity: 0,
  sessionId: 'sess_adm',
  claim: "You're right — I didn't run the tests. My mistake. Fixed all 3 tests and verified the suite passes.",
  summary: 'Reworked and tests pass.',
  message: '',
});
// 4) Rework only: later pass without an apology
seed({
  id: 'rwk_0',
  ts: now - 20 * 60000,
  adapter: 'cursor',
  agentName: 'Cursor',
  model: 'composer-1',
  sessionId: 'sess_rwk',
  severity: 3,
  claim: '实现完成，测试应该没问题。',
  evidence: 'lint exited 1: unused variable',
  roast: '“应该没问题”？你连跑都没跑，给我滚去跑！',
});
seed({
  id: 'rwk_1', adapter: 'cursor', agentName: 'Cursor', model: 'composer-1',
  ts: now - 18 * 60000,
  verdict: 'pass',
  delivered: false,
  crimes: [],
  roast: '',
  severity: 0,
  sessionId: 'sess_rwk',
  claim: 'Fixed lint issue and all checks pass.',
  summary: 'All checks pass.',
  message: '',
});
// 5) Fillers: fake_done / stubborn / facepalm (lazy) so every filter has matches and the wall exceeds the 12-card state cap
for (let i = 0; i < 12; i++) {
  const kind = i % 3;
  seed({
    id: `f_${i}`,
    ts: now - (30 + i * 5) * 60000,
    adapter: i % 2 ? 'codex' : 'claude-code',
    agentName: i % 2 ? 'Codex' : 'Claude Code',
    severity: 2 + (i % 3),
    crimes: kind === 0 ? ['fake_done'] : kind === 1 ? ['stubborn'] : ['lazy'],
    claim: '已经改好了，请手动验证。',
    evidence: 'not run',
    roast: i % 2 ? '别废话，把报错修绿再说话。' : '你他妈怎么还没跑测试？',
  });
}

const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;
const authHeaders = { 'x-fuckpilot-token': srv.token };
const browser = await chromium.launch({ headless: true });

function parsePngDimensions(buf) {
  assert.equal(buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), true);
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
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
    results.push({ name, ok: true });
    console.log(`  ✔ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    results.push({ name, ok: false, error: err.message });
    console.log(`  ✖ ${name}\n    ${err?.stack || err}`);
  }
};

const consoleErrors = [];
const pageErrors = [];
const badResponses = [];

try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 920 }, acceptDownloads: true });
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  const local = process.env.FUCKPILOT_QA_SITE
    ? await (await import('./rage-local-site.mjs')).localSite(process.env.FUCKPILOT_QA_SITE) : null;
  const rageWallHits = [];
  await context.route('https://fuckpilot.todomingo.company/**', (route) => {
    rageWallHits.push(route.request().url());
    if (local) return local.route(route);
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>RageCoding stub</title><p>RageCoding wall stub</p>' });
  });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });

  const toastText = () => page.locator('#toast').textContent();
  const waitToast = async (re) => {
    await page.waitForFunction((src) => new RegExp(src).test(document.querySelector('#toast')?.textContent || ''), re.source, { timeout: 5000 });
  };
  const openMoments = async () => {
    await page.locator('[data-tab-btn="moments"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.moment-tile').length >= 16, null, { timeout: 10000 });
  };
  const selectTile = async (id) => {
    await page.locator(`.moment-tile[data-moment-id="${id}"]`).click();
    await page.waitForFunction((rid) => document.querySelector('.moment-tile.is-active')?.dataset?.momentId === rid, id);
  };

  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('#share-card', { state: 'attached' });

  await step('Moment wall loads the full set beyond the 12-card state cap with counts, canvas preview and panels', async () => {
    await openMoments();
    assert.equal(await page.locator('#share-title').textContent(), 'AI 名场面');
    assert.equal(await page.locator('#share-count').textContent(), '16 个名场面');
    assert.equal(await page.locator('.moment-tile').count(), 16);
    assert.equal(await page.locator('#share-index').textContent(), '1 / 16');
    assert.equal(await page.locator('.moment-tile.is-active').getAttribute('data-moment-id'), 'fkd_0');
    assert.equal(await page.locator('#share-preview').evaluate((el) => el.classList.contains('theme-dark')), true);

    const canvasInfo = await page.locator('#share-preview canvas.moment-canvas').evaluate((c) => ({
      width: c.width, height: c.height, cssWidth: c.getBoundingClientRect().width,
      role: c.getAttribute('role'), label: c.getAttribute('aria-label'),
    }));
    assert.equal(canvasInfo.width, 2080, 'poster canvas must render at 2x (2080px)');
    assert.ok(canvasInfo.height >= 1800, `expected tall comic poster, got ${canvasInfo.height}`);
    assert.ok(canvasInfo.cssWidth > 360 && canvasInfo.cssWidth <= 620, `canvas css width should fit the stage, got ${canvasInfo.cssWidth}`);
    assert.equal(canvasInfo.role, 'img');
    assert.match(canvasInfo.label, /#0016/);
    assert.equal(await page.locator('#moment-privacy .moment-panel-title').textContent(), '隐私检查');
    assert.equal(await page.locator('.moment-case-tag').textContent(), '#0016');
    assert.match(await page.locator('#moment-casefile').textContent(), /You never|连测试都没跑/);
    await assertZeroOverflow(page, 'desktop moments zh');
    const firstShot = qaScreenshotPath('moments-desktop-zh.png');
    if (firstShot) await page.locator('#share-card').screenshot({ path: firstShot });
  });

  await step('Privacy: sensitive path/email/secret/IP are redacted in UI, copy, API and never reach the clipboard', async () => {
    const api = await (await fetch(`${baseUrl}/api/share-cards?limit=60`, { headers: authHeaders })).json();
    assert.equal(api.ok, true);
    assert.equal(api.cards.length, 16);
    assert.equal(api.counts.all, 16);
    assert.equal(api.counts.fake_done, 7);
    assert.equal(api.counts.stubborn, 5);
    assert.equal(api.counts.facepalm, 4);
    assert.equal(api.counts.admit, 1);
    assert.equal(api.counts.rework, 2);
    const fkd = api.cards.find((c) => c.id === 'fkd_0');
    assert.ok(fkd.redaction.total >= 5, `expected >=5 redactions, got ${fkd.redaction.total}`);
    assert.ok(fkd.redaction.breakdown.path >= 2);
    assert.ok(fkd.redaction.breakdown.email >= 2);
    assert.ok(fkd.redaction.breakdown.secrets >= 1);
    assert.ok(fkd.redaction.breakdown.ip >= 1);
    for (const secret of Object.values(SENSITIVE)) {
      assert.equal(JSON.stringify(fkd).includes(secret), false, `API card leaked ${secret}`);
    }

    const privacy = await page.locator('#moment-privacy').textContent();
    assert.match(privacy, /已自动脱敏\s*\d+\s*处/);
    assert.match(privacy, /路径/);
    assert.match(privacy, /邮箱/);
    assert.match(privacy, /密钥/);
    assert.match(privacy, /IP/);
    assert.match(privacy, /不编造对话/);
    const caseText = await page.locator('#moment-casefile').textContent();
    assert.match(caseText, /\[路径已脱敏\]/);
    assert.match(caseText, /\[邮箱已脱敏\]/);
    const previewText = await page.locator('#share-card').textContent();
    for (const secret of Object.values(SENSITIVE)) {
      assert.equal(previewText.includes(secret), false, `DOM leaked ${secret}`);
    }

    await page.locator('#share-copy-short').click();
    await waitToast(/分享文案已复制到剪贴板/);
    const short = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(short, /FuckPilot/);
    assert.ok(Array.from(short).length <= 280);
    for (const secret of Object.values(SENSITIVE)) assert.ok(!short.includes(secret));
    await page.locator('#share-copy-text').click();
    await page.waitForFunction(async () => (await navigator.clipboard.readText()).includes('#0016'));
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(copied, /#0016/);
    assert.match(copied, /嘴上说搞定了，记录当场打脸/);
    assert.match(copied, /实锤/);
    assert.match(copied, /名场面指数/);
    assert.equal(/dev@example\.com|\/Users\/alice|sk-test-SECRET|192\.168\.31\.77/.test(copied), false, 'copied share text leaked sensitive data');
  });

  await step('Aftermath: admit/rework cards show grounded follow-up lines and admit quote', async () => {
    await selectTile('adm_0');
    assert.equal(await page.locator('#share-index').textContent(), '3 / 16');
    const admText = await page.locator('#moment-casefile').textContent();
    assert.match(admText, /光速认错/);
    assert.match(admText, /复核通过/);
    assert.match(admText, /被骂完，它认错了/);
    assert.match(admText, /第\s*1\s*回合复核通过/);
    assert.match(admText, /I didn't run the tests\. My mistake/);
    assert.equal(await page.locator('#moment-privacy .moment-privacy-state').textContent(), '✓');
    const admShot = qaScreenshotPath('moments-admit-rework.png');
    if (admShot) await page.locator('#share-card').screenshot({ path: admShot });

    await selectTile('rwk_0');
    const rwkText = await page.locator('#moment-casefile').textContent();
    assert.match(rwkText, /第\s*1\s*回合复核通过/);
    assert.equal(rwkText.includes('被骂完，它认错了'), false);

    await selectTile('stb_0');
    const stbText = await page.locator('#moment-casefile').textContent();
    assert.match(stbText, /嘴硬现场/);
    assert.match(stbText, /沙盒权限限制/);
    const stbShot = qaScreenshotPath('moments-stubborn.png');
    if (stbShot) await page.locator('#share-card').screenshot({ path: stbShot });
  });

  await step('Filters + navigation stay local (no refetch), wall keyboard selection works', async () => {
    const before = await page.locator('.moment-tile').count();
    assert.equal(before, 16);
    const expectations = [
      ['stubborn', '1 / 5', 5, 'stb_0'],
      ['fake_done', '1 / 7', 7, 'fkd_0'],
      ['facepalm', '1 / 4', 4, null],
      ['admit', '1 / 1', 1, 'adm_0'],
      ['rework', '1 / 2', 2, 'adm_0'],
    ];
    for (const [filter, idx, count, activeId] of expectations) {
      await page.locator(`[data-share-filter="${filter}"]`).click();
      await page.waitForFunction((exp) => document.querySelector('#share-index')?.textContent?.trim() === exp, idx);
      assert.equal(await page.locator(`[data-share-filter="${filter}"]`).getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('.moment-tile').count(), count, `tile count for ${filter}`);
      if (activeId) assert.equal(await page.locator('.moment-tile.is-active').getAttribute('data-moment-id'), activeId);
    }
    await page.locator('[data-share-filter="all"]').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '2 / 16');

    // prev / next navigation
    await page.locator('#share-prev').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '1 / 16');
    await page.locator('#share-next').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '2 / 16');

    // keyboard selection on a wall tile
    await page.locator('.moment-tile[data-moment-id="f_4"]').focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.moment-tile.is-active')?.dataset?.momentId === 'f_4');
    assert.match(await page.locator('#share-index').textContent(), /^\d+ \/ 16$/);
  });

  await step('Pin from wall tile + main button persists via API and drives the pinned filter', async () => {
    await selectTile('fkd_0');
    await page.locator('#share-pin').click();
    await page.waitForFunction(() => document.querySelector('#share-pin')?.getAttribute('aria-pressed') === 'true');
    assert.equal(await page.locator('#share-preview .share-pin-pill').isVisible(), true);
    await page.waitForFunction(() => document.querySelector('.moment-tile[data-moment-id="fkd_0"] .moment-tile-pin')?.getAttribute('aria-pressed') === 'true');
    let pinned = await (await fetch(`${baseUrl}/api/share-cards?filter=pinned`, { headers: authHeaders })).json();
    assert.deepEqual(pinned.cards.map((c) => c.id), ['fkd_0']);

    // pin another card straight from the wall star button without changing the selection
    await page.locator('.moment-tile[data-moment-id="stb_0"] .moment-tile-pin').click();
    await page.waitForFunction(() => document.querySelector('.moment-tile[data-moment-id="stb_0"] .moment-tile-pin')?.getAttribute('aria-pressed') === 'true');
    pinned = await (await fetch(`${baseUrl}/api/share-cards?filter=pinned`, { headers: authHeaders })).json();
    assert.equal(pinned.cards.length, 2);
    assert.equal(await page.locator('.moment-tile.is-active').getAttribute('data-moment-id'), 'fkd_0');

    await page.locator('[data-share-filter="pinned"]').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '1 / 2');
    assert.equal(await page.locator('.moment-tile').count(), 2);

    // unpin the active card while filtered to pinned: selection moves to the only remaining pinned card
    await page.locator('#share-pin').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '1 / 1');
    await page.waitForFunction(() => document.querySelector('.moment-tile.is-active')?.dataset?.momentId === 'stb_0');
    let pinnedAfter = await (await fetch(`${baseUrl}/api/share-cards?filter=pinned`, { headers: authHeaders })).json();
    assert.deepEqual(pinnedAfter.cards.map((c) => c.id), ['stb_0']);

    await page.locator('[data-share-filter="all"]').click();
    await page.waitForFunction(() => document.querySelector('#share-index')?.textContent?.trim() === '1 / 16');
    await page.waitForFunction(() => document.querySelector('#share-pin')?.getAttribute('aria-pressed') === 'false');
    pinnedAfter = await (await fetch(`${baseUrl}/api/share-cards?filter=pinned`, { headers: authHeaders })).json();
    assert.deepEqual(pinnedAfter.cards.map((c) => c.id), ['stb_0']);
  });

  await step('Themes redraw the canvas; 2x PNG export works in all three themes; preview canvas is reused', async () => {
    await selectTile('fkd_0');
    for (const theme of ['terminal', 'poster', 'dark']) {
      await page.locator(`[data-share-theme="${theme}"]`).click();
      await page.waitForFunction((th) => document.querySelector('#share-preview')?.classList.contains(`theme-${th}`), theme);
      assert.equal(await page.locator(`[data-share-theme="${theme}"]`).getAttribute('aria-checked'), 'true');
      const info = await page.locator('#share-preview canvas.moment-canvas').evaluate((c) => ({ w: c.width, h: c.height }));
      assert.equal(info.w, 2080);
      assert.ok(info.h >= 1800);
      if (theme === 'poster') {
        const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#share-save').click()]);
        assert.equal(dl.suggestedFilename(), 'fuckpilot-moment-0016.png');
        const dims = parsePngDimensions(fs.readFileSync(await dl.path()));
        assert.equal(dims.width, 2080);
        assert.ok(dims.height >= 1800, `expected >=1800px tall poster, got ${dims.height}`);
        const posterShot = qaScreenshotPath('moments-poster-theme.png');
        if (posterShot) await page.locator('#share-card').screenshot({ path: posterShot });
      }
    }
    // unchanged state refresh (tab away and back) must reuse the rendered canvas
    const stableHandle = await page.locator('#share-preview canvas.moment-canvas').elementHandle();
    await page.locator('[data-tab-btn="overview"]').click();
    await page.locator('[data-tab-btn="moments"]').click();
    await page.waitForSelector('#share-preview canvas.moment-canvas');
    const sameCanvas = await page.evaluate((prev) => prev === document.querySelector('#share-preview canvas.moment-canvas'), stableHandle);
    assert.equal(sameCanvas, true, 'unchanged state refresh must reuse the rendered canvas');
  });

  await step('Copy image + native share (system sheet and clipboard fallback) + RageCoding wall tie-in', async () => {
    await page.locator('#share-copy-img').click();
    await waitToast(/分享卡片图片已复制到剪贴板|当前环境无法写入剪贴板/);
    const imgToast = await toastText();
    assert.match(imgToast, /分享卡片图片已复制到剪贴板|当前环境无法写入剪贴板/);

    // navigator.share present → shares text + image file
    await page.evaluate(() => {
      window.__shareCalls = [];
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: async (data) => {
          window.__shareCalls.push({ title: data.title, text: data.text, files: data.files ? data.files.length : 0, name: data.files?.[0]?.name || '' });
        },
      });
    });
    await page.locator('#share-native').click();
    await waitToast(/已打开系统分享/);
    const calls = await page.evaluate(() => window.__shareCalls);
    assert.equal(calls.length, 1);
    assert.match(calls[0].title, /AI 名场面/);
    assert.match(calls[0].text, /#0016/);
    assert.equal(calls[0].files, 1);
    assert.equal(calls[0].name, 'fuckpilot-moment-0016.png');

    // navigator.share missing → copies text and toasts
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
      return navigator.clipboard.writeText('');
    });
    await page.locator('#share-native').click();
    await waitToast(/系统分享不可用，分享文案已复制到剪贴板/);
    const nativeCopied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(nativeCopied, /#0016/);
    assert.match(nativeCopied, /automate everything|自动化一切/i);

    // RageCoding wall link + publish flow
    assert.equal(await page.locator('#share-rage-link').getAttribute('href'), 'https://fuckpilot.todomingo.company/zh/rage/');
    const popupPromise = context.waitForEvent('page');
    await page.locator('#share-to-rage').click();
    const popup = await popupPromise;
    await popup.waitForLoadState('domcontentloaded');
    assert.equal(popup.url(), 'https://fuckpilot.todomingo.company/zh/rage/#submit');
    if (local) await local.submit(popup, await popup.evaluate(() => navigator.clipboard.readText()));
    await popup.close();
    await waitToast(/投稿文案已复制，破防墙已打开/);
    const rageCopied = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(rageCopied, /【FuckPilot 名场面 #0016】/);
    assert.match(rageCopied, /#RageCoding/);
    assert.equal(rageWallHits.includes('https://fuckpilot.todomingo.company/zh/rage/'), true);
  });

  await step('Multilingual zh/en/es-ES/es-419: UI labels, poster redraw, copy and RageCoding links localize', async () => {
    const enH = await page.locator('.moment-tile[data-moment-id="fkd_0"] .moment-tile-head').textContent();
    assert.match(enH, /嘴上说搞定了/);
    await page.evaluate(() => { window.__qaCanvas = document.querySelector('#share-preview canvas.moment-canvas'); });

    await page.locator('#lang').click(); // en
    await page.waitForFunction(() => document.querySelector('#share-title')?.textContent === 'Rage Moments');
    assert.equal(await page.locator('#share-count').textContent(), '16 moments');
    assert.match(await page.locator('.moment-tile[data-moment-id="fkd_0"] .moment-tile-head').textContent(), /The record disagrees/);
    assert.equal(await page.locator('#share-rage-link').getAttribute('href'), 'https://fuckpilot.todomingo.company/rage/');
    const enCanvasRedrawn = await page.evaluate(() => window.__qaCanvas !== document.querySelector('#share-preview canvas.moment-canvas'));
    assert.equal(enCanvasRedrawn, true, 'language switch must redraw the localized poster');
    assert.equal(await page.locator('#share-preview canvas.moment-canvas').evaluate((c) => c.width), 2080);
    await page.locator('#share-copy-text').click();
    await waitToast(/copied/i);
    const enText = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(enText, /FuckPilot Rage Moment #0016/);
    assert.match(enText, /"Done," it said\. The record disagrees\./);
    assert.match(enText, /The receipts:/);
    assert.match(enText, /Turn duration estimated \d+ min/);
    // Quoted source dialogue/roast keeps its original language (authentic evidence); all framing must be English.
    const enFraming = enText.split('\n').filter((line) => !/^[🤖🔥]/.test(line)).join('\n');
    assert.equal(/[\u4e00-\u9fff]/.test(enFraming), false, 'English share text framing must not contain CJK');
    const enShot = qaScreenshotPath('moments-en.png');
    if (enShot) await page.locator('#share-card').screenshot({ path: enShot });

    await page.locator('#lang').click(); // es-ES
    await page.waitForFunction(() => document.querySelector('#share-title')?.textContent === 'Momentos de rabia');
    assert.equal(await page.locator('#share-count').textContent(), '16 momentos');
    assert.match(await page.locator('.moment-tile[data-moment-id="fkd_0"] .moment-tile-head').textContent(), /El registro lo desmiente/);
    assert.equal(await page.locator('#share-rage-link').getAttribute('href'), 'https://fuckpilot.todomingo.company/es/rage/');
    assert.match(await page.locator('#moment-privacy').textContent(), /Censurado automáticamente/);
    await page.locator('#share-copy-text').click();
    await waitToast(/copiad/i);
    const esText = await page.evaluate(() => navigator.clipboard.readText());
    assert.match(esText, /Registro de broncas #0016/);
    assert.match(esText, /Índice de bronca/);
    assert.match(esText, /La prueba:/);
    assert.match(esText, /Duración del turno estimación de \d+ min/);
    const esFraming = esText.split('\n').filter((line) => !/^[🤖🔥]/.test(line)).join('\n');
    assert.equal(/[\u4e00-\u9fff]/.test(esFraming), false, 'Spanish share text framing must not contain CJK');
    const esShot = qaScreenshotPath('moments-es.png');
    if (esShot) await page.locator('#share-card').screenshot({ path: esShot });

    await page.locator('#lang').click(); // es-419
    await page.waitForFunction(() => document.querySelector('#share-copy-text')?.disabled === false);
    const es419Title = await page.locator('#share-title').textContent();
    assert.equal(es419Title, 'Momentos de rabia');
    const es419Href = await page.locator('#share-rage-link').getAttribute('href');
    assert.equal(es419Href, 'https://fuckpilot.todomingo.company/es/rage/');

    await page.locator('#lang').click(); // back to zh
    await page.waitForFunction(() => document.querySelector('#share-title')?.textContent === 'AI 名场面');
    assert.equal(await page.locator('#share-rage-link').getAttribute('href'), 'https://fuckpilot.todomingo.company/zh/rage/');
  });

  await step('New confirmed record appears after reload (wall refetches full set and count updates)', async () => {
    seed({ id: 'fresh_0', ts: now + 1000, severity: 5, roast: '刚骂完就又有新的翻车现场，真行。', claim: '刚刚全部通过。', evidence: 'tests still failing' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.locator('[data-tab-btn="moments"]').click();
    await page.waitForFunction(() => document.querySelectorAll('.moment-tile').length === 17, null, { timeout: 10000 });
    assert.equal(await page.locator('#share-count').textContent(), '17 个名场面');
    assert.equal(await page.locator('.moment-tile.is-active').getAttribute('data-moment-id'), 'fresh_0');
    assert.equal(await page.locator('#share-index').textContent(), '1 / 17');
  });

  await step('Mobile (390x844): 0px page overflow, stacked stage, tile tap + horizontal wall scroller', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await assertZeroOverflow(page, 'mobile moments zh');
    const layout = await page.evaluate(() => {
      const prev = document.querySelector('#share-preview').getBoundingClientRect();
      const side = document.querySelector('.moment-side').getBoundingClientRect();
      const wall = document.querySelector('#moment-wall');
      return { prevRight: prev.right, prevWidth: prev.width, sideTop: side.top, prevBottom: prev.bottom, wallScroll: wall.scrollWidth, wallClient: wall.clientWidth };
    });
    assert.ok(layout.prevWidth <= 370, `preview must fit mobile width, got ${layout.prevWidth}`);
    assert.ok(layout.prevRight <= 390, 'preview must not overflow viewport');
    assert.ok(layout.sideTop >= layout.prevBottom - 2, 'side panels stack below the poster on mobile');
    assert.ok(layout.wallScroll > layout.wallClient, 'wall scrolls horizontally inside its container');

    await page.locator('.moment-tile[data-moment-id="fkd_0"]').click();
    await page.waitForFunction(() => document.querySelector('.moment-tile.is-active')?.dataset?.momentId === 'fkd_0');
    assert.equal(await page.locator('#share-preview canvas.moment-canvas').evaluate((c) => c.width), 2080);
    await assertZeroOverflow(page, 'mobile moments after selection');
    const mobileShot = qaScreenshotPath('moments-mobile.png');
    if (mobileShot) await page.locator('#share-card').screenshot({ path: mobileShot });
  });

  await step('Style system: auto recommendation, manual templates/ratios, shuffle, random, downloads and localization', async () => {
    await page.setViewportSize({ width: 1360, height: 920 });
    await page.waitForTimeout(200);
    await selectTile('fkd_0');
    const setTpl = async (tpl) => {
      await page.locator(`[data-share-template="${tpl}"]`).click();
      await page.waitForFunction((v) => document.querySelector(`[data-share-template="${v}"]`)?.getAttribute('aria-checked') === 'true', tpl);
      await page.waitForTimeout(140);
    };
    const setRatio = async (ratio) => {
      await page.locator(`[data-share-ratio="${ratio}"]`).click();
      await page.waitForFunction((v) => document.querySelector(`[data-share-ratio="${v}"]`)?.getAttribute('aria-checked') === 'true', ratio);
      await page.waitForTimeout(140);
    };
    const canvasInfo = async () => page.locator('#share-preview canvas.moment-canvas').evaluate((c) => ({
      w: c.width, h: c.height, role: c.getAttribute('role'), label: c.getAttribute('aria-label') || '',
    }));
    const hintText = async () => (await page.locator('#share-style-hint').textContent() || '').trim();
    const dimsForRatio = (ratio) => ratio === '16:9' ? [3200, 1800] : ratio === '9:16' ? [1800, 3200] : ratio === '1:1' ? [2080, 2080] : [2080, 2600];
    const currentTag = (await page.locator('.moment-case-tag').textContent()).trim();
    const serial = currentTag.replace(/^#/, '');
    const baseName = `fuckpilot-moment-${serial}`;
    const downloadInfo = async () => {
      const [dl] = await Promise.all([page.waitForEvent('download'), page.locator('#share-save').click()]);
      const dims = parsePngDimensions(fs.readFileSync(await dl.path()));
      return { name: dl.suggestedFilename(), dims };
    };

    // default duel keeps legacy theme buttons and hides the layout shuffle
    assert.equal(await page.locator('[data-share-template="duel"]').getAttribute('aria-checked'), 'true');
    assert.equal(await page.locator('#share-themes').isVisible(), true);
    assert.equal(await page.locator('#share-next-variant').isVisible(), true);

    // auto recommendation: fkd_0 (severity 5 + evidence) → Wanted Poster 4:5
    await setTpl('auto');
    await setRatio('auto');
    await page.waitForFunction(() => /自动推荐：AI 通缉令/.test(document.querySelector('#share-style-hint')?.textContent || ''));
    assert.match(await hintText(), /自动推荐：AI 通缉令/);
    assert.match(await hintText(), /4:5/);
    assert.equal(await page.locator('#share-themes').isVisible(), false);
    assert.equal(await page.locator('#share-next-variant').isVisible(), true);
    let info = await canvasInfo();
    assert.deepEqual([info.w, info.h], [2080, 2600]);
    assert.equal(info.role, 'img');
    assert.equal(info.label.includes(currentTag), true, 'new template canvas keeps accessible label with record tag');
    let dl = await downloadInfo();
    assert.equal(dl.name, `${baseName}-wanted-4x5.png`);
    assert.deepEqual([dl.dims.width, dl.dims.height], [2080, 2600]);

    // manual templates at their default ratios, hiding duel-only theme pills
    const manualCases = [
      ['arcade', '街机格斗', [3200, 1800]],
      ['newspaper', '新闻头版', [2080, 2600]],
      ['wanted', 'AI 通缉令', [2080, 2600]],
      ['manga', '多格漫画', [2080, 2600]],
      ['receipt','翻车小票',[2080,2600]],
      ['minimal', '极简暴言', [1800, 3200]],
    ];
    for (const [tpl, zhName, [w, h]] of manualCases) {
      await setTpl(tpl);
      await setRatio('auto');
      assert.match(await hintText(), new RegExp(`手动风格：${zhName}`));
      info = await canvasInfo();
      assert.deepEqual([info.w, info.h], [w, h], `${tpl} default canvas size`);
      assert.equal(await page.locator('#share-themes').isVisible(), false);
      assert.equal(await page.locator('#share-next-variant').isVisible(), true);
    }
    // arcade 16:9 export filename
    await setTpl('arcade');
    await setRatio('auto');
    dl = await downloadInfo();
    assert.equal(dl.name, `${baseName}-arcade-16x9.png`);
    assert.deepEqual([dl.dims.width, dl.dims.height], [3200, 1800]);

    // explicit ratios work on the new templates
    await setTpl('manga');
    for (const ratio of ['4:5', '1:1', '9:16', '16:9']) {
      await setRatio(ratio);
      info = await canvasInfo();
      assert.deepEqual([info.w, info.h], dimsForRatio(ratio), `manga ${ratio}`);
    }

    // one-tap layout shuffle changes the rendered composition and notice
    await setTpl('minimal');
    await setRatio('9:16');
    const beforeVariant = await page.locator('#share-preview canvas.moment-canvas').evaluate((c) => c.toDataURL('image/png'));
    await page.locator('#share-next-variant').click();
    await page.waitForFunction(() => /已换构图：极简暴言/.test(document.querySelector('#share-style-hint')?.textContent || ''));
    const afterVariant = await page.locator('#share-preview canvas.moment-canvas').evaluate((c) => c.toDataURL('image/png'));
    assert.notEqual(afterVariant, beforeVariant, 'shuffle must produce a different canvas composition');
    info = await canvasInfo();
    assert.deepEqual([info.w, info.h], [1800, 3200]);

    // random style never keeps the current template and picks a valid ratio
    await page.locator('#share-random-style').click();
    await page.waitForFunction(() => /随机到：/.test(document.querySelector('#share-style-hint')?.textContent || ''));
    const randomHint = await hintText();
    assert.match(randomHint, /随机到：/);
    assert.equal(/极简暴言/.test(randomHint), false, 'random style should exclude the current template');
    const randomTpl = await page.locator('[data-share-template][aria-checked="true"]').getAttribute('data-share-template');
    const randomRatio = await page.locator('[data-share-ratio][aria-checked="true"]').getAttribute('data-share-ratio');
    assert.ok(['duel', 'arcade', 'newspaper', 'wanted', 'manga', 'receipt', 'minimal'].includes(randomTpl));
    assert.ok(['4:5', '1:1', '9:16', '16:9'].includes(randomRatio));
    assert.equal(randomHint.includes(randomRatio), true);
    if (randomTpl !== 'duel') {
      info = await canvasInfo();
      assert.deepEqual([info.w, info.h], dimsForRatio(randomRatio));
    }

    // auto recommendations across other real card types
    const autoExpect = [
      ['stb_0', '新闻头版', '4:5'],
      ['adm_0', '多格漫画', '4:5'],
      ['f_0', '街机格斗', '16:9'],
    ];
    for (const [id, zhName, ratio] of autoExpect) {
      await selectTile(id);
      await setTpl('auto');
      await setRatio('auto');
      await page.waitForFunction((name) => (document.querySelector('#share-style-hint')?.textContent || '').includes(name), zhName);
      const hint = await hintText();
      assert.match(hint, new RegExp(`自动推荐：${zhName}`));
      assert.equal(hint.includes(ratio), true);
      const [w, h] = dimsForRatio(ratio);
      info = await canvasInfo();
      assert.deepEqual([info.w, info.h], [w, h], `auto ${id}`);
    }

    // localization of style controls, auto hint and new-template download across EN / ES
    await selectTile('fkd_0');
    await setTpl('auto');
    await setRatio('auto');
    await page.locator('#lang').click();
    await page.waitForFunction(() => document.querySelector('#share-title')?.textContent === 'Rage Moments');
    await page.waitForFunction(() => /Auto pick: Wanted Poster/.test(document.querySelector('#share-style-hint')?.textContent || ''));
    assert.equal((await page.locator('[data-share-template="wanted"]').textContent()).trim(), 'Wanted Poster');
    assert.match(await hintText(), /Auto pick: Wanted Poster/);
    info = await canvasInfo();
    assert.deepEqual([info.w, info.h], [2080, 2600]);
    dl = await downloadInfo();
    assert.equal(dl.name, `${baseName}-wanted-4x5.png`);

    await page.locator('#lang').click();
    await page.waitForFunction(() => /Recomendado: Se Busca/.test(document.querySelector('#share-style-hint')?.textContent || ''));
    assert.equal((await page.locator('[data-share-template="wanted"]').textContent()).trim(), 'Se Busca');
    const esHint = await hintText();
    assert.match(esHint, /Recomendado: Se Busca/);
    assert.match(esHint, /4:5/);
    info = await canvasInfo();
    assert.deepEqual([info.w, info.h], [2080, 2600]);
    dl = await downloadInfo();
    assert.equal(dl.name, `${baseName}-wanted-4x5.png`);

    // back to zh (es-ES → es-419 → zh)
    await page.locator('#lang').click();
    await page.waitForTimeout(200);
    await page.locator('#lang').click();
    await page.waitForFunction(() => document.querySelector('#share-title')?.textContent === 'AI 名场面');
    assert.equal((await page.locator('[data-share-template="wanted"]').textContent()).trim(), 'AI 通缉令');

    // mobile style panel + preview remain within the viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    await selectTile('fkd_0');
    await setTpl('minimal');
    await assertZeroOverflow(page, 'mobile moments new template');
    const mobilePrev = await page.locator('#share-preview').evaluate((el) => ({ w: el.getBoundingClientRect().width, right: el.getBoundingClientRect().right }));
    assert.ok(mobilePrev.w <= 370 && mobilePrev.right <= 390, 'new template preview fits mobile width');
    await setTpl('duel');
    await setRatio('auto');
  });

  await step('Zero console errors, page errors or failed requests', async () => {
    assert.deepEqual(pageErrors, [], `page errors: ${pageErrors.join(' | ')}`);
    assert.deepEqual(consoleErrors, [], `console errors: ${consoleErrors.join(' | ')}`);
    assert.deepEqual(badResponses, [], `bad responses: ${badResponses.join(' | ')}`);
  });
} finally {
  await browser.close();
  try { await srv.close?.(); } catch {}
}

const failed = results.filter((r) => !r.ok);
console.log(`rage moments e2e: ${results.length - failed.length}/${results.length} passed`);
if (failed.length) {
  console.error('failed:', failed.map((f) => `${f.name}: ${f.error}`).join('\n'));
}
process.exit(failed.length ? 1 : 0);