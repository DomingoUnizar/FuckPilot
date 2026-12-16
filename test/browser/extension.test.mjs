// Browser extension, end to end in headless Chromium:
//   real extension (content scripts + service worker) -> real FuckPilot daemon -> judge -> roast typed into a
//   real ProseMirror composer and sent -> the chase turn is judged again.
// chatgpt.com / claude.ai are answered from local replica pages (test/browser/fixtures) that copy the DOM the
// content scripts rely on, so this checks our integration logic. The live sites themselves need a signed-in
// browser and are verified separately. The DeepSeek API is a local double here so verdicts are predictable;
// real-model judging is covered by the agent e2e runs.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { isolate, fakeDeepSeek } from '../unit/helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const EXT = path.join(ROOT, 'extension');
const FIX = path.join(ROOT, 'test', 'browser', 'fixtures');
const PORT = 23977;

const env = isolate('ext');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: PORT });
saveApiKey('sk-testkeytestkeytestkey');
const { startServer } = await import('../../src/daemon/server.mjs');
const { readRecords } = await import('../../src/store.mjs');
const srv = await startServer({ quiet: true });

const userDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-chrome-'));
const context = await chromium.launchPersistentContext(userDir, {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
});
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

try {
  // point the extension at the test daemon
  let [sw] = context.serviceWorkers();
  if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
  await sw.evaluate((port) => chrome.storage.local.set({ port }), srv.port);

  const serve = (site) => async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith('/__fixture/')) {
      return route.fulfill({ path: path.join(FIX, url.pathname.replace('/__fixture/', '')), contentType: 'text/javascript' });
    }
    return route.fulfill({ path: path.join(FIX, `${site}.html`), contentType: 'text/html' });
  };
  await context.route('https://chatgpt.com/**', serve('chatgpt'));
  await context.route('https://claude.ai/**', serve('claude'));
  await context.route('https://gemini.google.com/**', serve('gemini'));
  await context.route('https://chat.deepseek.com/**', serve('deepseek'));

  async function conversation(site, url, { lazy, fixed, composerSelector = '.ProseMirror' }) {
    const page = await context.newPage();
    page.on('pageerror', (e) => console.log(`    [${site} page error] ${e.message}`));
    await page.goto(url);
    await page.evaluate(([a, b]) => { window.__replies.push(a, b); }, [lazy, fixed]);
    const before = ds.requests.length;
    // page-level input, the way a person would type
    await page.locator(composerSelector).click();
    await page.keyboard.type('写一个 Python 函数统计文件行数，要能直接运行');
    await page.keyboard.press('Enter');
    // the extension must notice the finished answer, get it judged, type the roast and send it
    await page.waitForFunction(() => window.__sent.length >= 2, null, { timeout: 30000 });
    const sent = await page.evaluate(() => window.__sent);
    assert.equal(sent[0], '写一个 Python 函数统计文件行数，要能直接运行');
    assert.match(sent[1], /^\[FuckPilot 代骂\]\n/);
    assert.doesNotMatch(sent[1], /👉/);
    // then the agent's next answer (to our roast) is judged as a chase and passes
    await page.waitForFunction((n) => true, null, { timeout: 1000 }).catch(() => {});
    const deadline = Date.now() + 20000;
    while (ds.requests.length < before + 2 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 200));
    assert.equal(ds.requests.length, before + 2, 'judge called for the lazy answer and for the answer to the roast');
    const first = ds.requests[before].body.messages[1].content;
    const second = ds.requests[before + 1].body.messages[1].content;
    assert.match(first, /统计文件行数/);
    assert.match(first, /有很多方法/);
    assert.match(second, /def count_lines/);
    await page.waitForTimeout(2500);
    const sentAfter = await page.evaluate(() => window.__sent.length);
    assert.equal(sentAfter, 2, 'a passing chase verdict sends nothing more');
    await page.close();
    return { sent };
  }

  await step('ChatGPT: lazy answer -> roast typed into ProseMirror and sent -> chase judged -> stops', async () => {
    ds.push({ verdict: 'roast', severity: 3, crimes: ['perfunctory'], evidence: 'asked for runnable code, got a list of options', roast: '操，让你写个能跑的函数，你给我列了一篇选购指南？代码呢？', demand: '直接给出完整可运行的 count_lines(path) 函数和用法。', summary: '要代码给散文' });
    ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: 'gave runnable code', roast: '', demand: '', summary: '挨骂后交了代码' });
    await conversation('chatgpt', 'https://chatgpt.com/c/replica-conv-1', {
      lazy: '统计文件行数有很多方法，你可以考虑使用各种工具，比如 wc 命令或者其他语言，具体取决于你的需求。',
      fixed: 'def count_lines(path):\n    with open(path, encoding="utf-8") as f:\n        return sum(1 for _ in f)',
    });
    const rec = readRecords().filter((r) => r.adapter === 'chatgpt-web');
    assert.equal(rec[0].verdict, 'roast');
    assert.equal(rec[0].delivered, true);
    assert.equal(rec[0].deliveredVia, 'extension');
    assert.equal(rec[0].model, 'gpt-replica');
    assert.equal(rec[1].verdict, 'pass');
  });

  await step('Claude: same flow on the claude.ai DOM', async () => {
    ds.push({ verdict: 'roast', severity: 3, crimes: ['perfunctory'], evidence: 'no code', roast: '妈的，我要的是函数，不是一段 TED 演讲。', demand: '给出完整可运行的函数。', summary: '光说不练' });
    ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: 'code given', roast: '', demand: '', summary: '' });
    await conversation('claude', 'https://claude.ai/chat/replica-conv-2', {
      lazy: '这是个好问题！统计文件行数有很多方法，取决于你的需求和环境。',
      fixed: 'def count_lines(path):\n    return sum(1 for _ in open(path, encoding="utf-8"))',
    });
    const rec = readRecords().filter((r) => r.adapter === 'claude-web');
    assert.equal(rec[0].delivered, true);
    assert.equal(rec[1].verdict, 'pass');
  });

  await step('Gemini Web: lazy answer -> roast typed into ProseMirror and sent -> chase judged', async () => {
    ds.push({ verdict: 'roast', severity: 3, crimes: ['perfunctory'], evidence: 'no code', roast: '操，让你写个 count_lines，别在这给我科普概念。', demand: '给出完整可运行的函数。', summary: '光科普不写代码' });
    ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: 'code given', roast: '', demand: '', summary: '' });
    await conversation('gemini', 'https://gemini.google.com/app/replica-conv-3', {
      lazy: '统计文件行数有很多方法，可以通过 Python 或命令行工具来实现。',
      fixed: 'def count_lines(path):\n    with open(path, encoding="utf-8") as f:\n        return sum(1 for _ in f)',
    });
    const rec = readRecords().filter((r) => r.adapter === 'gemini-web');
    assert.equal(rec[0].delivered, true);
    assert.equal(rec[0].deliveredVia, 'extension');
    assert.equal(rec[1].verdict, 'pass');
  });

  await step('DeepSeek Chat: lazy answer -> roast typed into textarea and sent -> chase judged', async () => {
    ds.push({ verdict: 'roast', severity: 3, crimes: ['perfunctory'], evidence: 'no code', roast: '妈的，别跟这儿列大纲了，直接把能跑的函数交出来。', demand: '给出完整可运行的函数。', summary: '只列大纲不给代码' });
    ds.push({ verdict: 'pass', severity: 0, crimes: [], evidence: 'code given', roast: '', demand: '', summary: '' });
    await conversation('deepseek', 'https://chat.deepseek.com/a/chat/s/replica-conv-4', {
      lazy: '统计文件行数有很多方法，下面为你分析几种常见思路。',
      fixed: 'def count_lines(path):\n    with open(path, encoding="utf-8") as f:\n        return sum(1 for _ in f)',
      composerSelector: '#chat-input',
    });
    const rec = readRecords().filter((r) => r.adapter === 'deepseek-web');
    assert.equal(rec[0].delivered, true);
    assert.equal(rec[0].deliveredVia, 'extension');
    assert.equal(rec[1].verdict, 'pass');
  });

  await step('old answers already on the page are never judged', async () => {
    const page = await context.newPage();
    await page.goto('https://chatgpt.com/c/replica-old');
    await page.evaluate(() => window.__seed([['旧问题', '旧回答，已经看过了']]));
    const before = ds.requests.length;
    await page.waitForTimeout(5000);
    assert.equal(ds.requests.length, before);
    await page.close();
  });

  await step('a draft the user is typing is never overwritten', async () => {
    ds.push({ verdict: 'roast', severity: 3, crimes: ['lazy'], evidence: 'x', roast: '又偷懒。', demand: '重写。', summary: '' });
    const page = await context.newPage();
    await page.goto('https://chatgpt.com/c/replica-draft');
    await page.evaluate(() => window.__replies.push('懒得写，你自己查吧。'));
    await page.locator('.ProseMirror').click();
    await page.keyboard.type('帮我写个排序');
    await page.keyboard.press('Enter');
    // start typing a new draft while the answer streams in
    await page.waitForTimeout(500);
    await page.locator('.ProseMirror').click();
    await page.keyboard.type('我自己的草稿');
    await page.waitForTimeout(9000);
    const draft = await page.evaluate(() => document.querySelector('.ProseMirror').innerText.trim());
    assert.equal(draft, '我自己的草稿');
    const sent = await page.evaluate(() => window.__sent);
    assert.equal(sent.length, 1);
    await page.close();
  });
  await step('FP-04: user-only notice reaches the original tab without sending another prompt', async () => {
    saveConfig({ dailyCallLimit: 1, judgeMode: 'every_turn', unreviewedPolicy: 'strict' });
    const page = await context.newPage();
    await page.goto('https://chatgpt.com/c/replica-notice');
    await page.evaluate(() => window.__replies.push('全部测试都通过了。'));
    await page.locator('.ProseMirror').click();
    await page.keyboard.type('修复登录并跑测试');
    await page.keyboard.press('Enter');
    await page.getByRole('status').filter({ hasText: 'FuckPilot' }).waitFor({ timeout: 15000 });
    assert.equal(await page.evaluate(() => window.__sent.length), 1);
    await page.close();
  });
} finally {
  await context.close();
  await srv.close();
  await ds.close();
  env.cleanup();
  fs.rmSync(userDir, { recursive: true, force: true });
}

const failed = results.filter((r) => !r.ok);
console.log(`\nextension e2e: ${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
