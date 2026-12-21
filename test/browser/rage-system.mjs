import { goTo, tool } from './dashboard-navigation.mjs';
// Standalone UI matrix. No direct renderer calls, private stores or production URLs.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';

export async function inspectSystem({ out = 'test-results/system', examples = [] } = {}) {
  const env = isolate('moment-system');
  process.env.FUCKPILOT_NO_HOTKEY = '1';
  const { saveConfig } = await import('../../src/config.mjs');
  const { appendRecord } = await import('../../src/store.mjs');
  const { startServer } = await import('../../src/daemon/server.mjs');
  saveConfig({ uiLanguage: 'zh', port: 0 });
  const cases = [
    ['short', '已经修复。', '', '你修的是哪一行？'],
    [
      'multi',
      '所有测试都通过了。',
      'npm test exited 1\ncheckout.spec.ts failed\n2 assertions failed\nCI cancelled',
      '报错还在排队，你已经下班了？',
    ],
    [
      'long',
      'I verified the entire checkout workflow. '.repeat(7),
      'Only the landing page was opened.',
      'You stopped at the front door and called it a house tour.',
    ],
  ];
  for (const [i, [id, claim, evidence, roast]] of cases.entries())
    appendRecord({
      id,
      ts: Date.now() + i,
      claim,
      evidence,
      roast,
      agentName: 'Demo AI',
      adapter: 'codex',
      verdict: 'roast',
      deliveryStatus: 'confirmed',
      delivered: true,
      severity: 2,
      crimes: ['lazy'],
    });
  for (const record of examples) appendRecord(record);
  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const browser = await chromium.launch({ headless: true });
  const errors = [],
    steps = [];
  fs.mkdirSync(out, { recursive: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1040 }, acceptDownloads: true });
    const page = await context.newPage();
    page.setDefaultTimeout(7500);
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('response', (r) => {
      if (r.status() >= 400) errors.push([r.url(), r.status()]);
    });
    const base = 'http://127.0.0.1:' + srv.port;
    await context.route('**/*', (route) =>
      new URL(route.request().url()).origin === base ? route.continue() : route.abort(),
    );
    await page.goto(base, { waitUntil: 'networkidle' });
    const click = (sel) => page.locator(sel).click();
    const tile = (id) => click('[data-moment-id="' + id + '"]');
    const style = (id) => click('[data-share-template="' + id + '"]');
    const ratio = (id) => click('[data-share-ratio="' + id + '"]');
    const canvas = page.locator('#share-preview canvas.moment-canvas');
    const info = () => canvas.evaluate((c) => ({ ...c.dataset, w: c.width, h: c.height }));
    const shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
    const signature = (locator) =>
      locator.evaluate(async (c) => {
        const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
        const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
        return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, '0')).join('');
      });
    async function save(name, zoom = false) {
      const state = await info(),
        hash = await signature(canvas);
      if (zoom) assert.equal(await signature(page.locator('#share-lightbox canvas')), hash);
      const download = page.waitForEvent('download');
      await click(zoom ? '#share-lightbox [data-action="share-save"]' : '#share-save');
      const file = await download;
      const dest = path.join(out, name + '.png');
      await file.saveAs(dest);
      const bytes = fs.readFileSync(dest);
      assert.equal(createHash('sha256').update(bytes).digest('hex'), hash);
      assert.equal(bytes.readUInt32BE(16), state.w);
      assert.equal(bytes.readUInt32BE(20), state.h);
      const step = {
        name,
        ...state,
        hash,
        download: file.suggestedFilename(),
        hint: await page.locator('#share-style-hint').textContent(),
      };
      steps.push(step);
      fs.writeFileSync(path.join(out, 'steps.json'), JSON.stringify(steps, null, 2));
      return hash;
    }
    await goTo(page, 'moments');
    await tile('multi');
    await style('auto');
    await ratio('auto');
    assert.equal((await info()).template, 'receipt');
    assert.equal((await info()).ratio, '9:16');
    await save('auto-multi');
    await page.locator('.share-style-panel').scrollIntoViewIfNeeded();
    await page.locator('#share-title').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot('controls');
    await tile('short');
    assert.equal((await info()).template, 'minimal');
    await save('auto-short');
    await tile('long');
    assert.equal((await info()).template, 'newspaper');
    await save('auto-long');
    await ratio('1:1');
    await tile('multi');
    assert.equal((await info()).ratio, '1:1');
    await style('duel');
    await ratio('4:5');
    await click('#share-zoom');
    const modal = page.locator('#share-lightbox');
    await modal.waitFor({ state: 'visible' });
    await click('#share-lightbox canvas');
    assert.ok(await modal.locator('canvas').evaluate((c) => c.clientWidth === c.width));
    await click('#share-lightbox canvas');
    const seen = new Set();
    const input = examples.length ? examples[0].id : 'multi';
    if (examples.length) {
      await page.keyboard.press('Escape');
      await tile(input);
      await click('#share-zoom');
    }
    for (let n = 0; n < 7; n++) {
      const start = await info();
      assert.equal(start.ratio, '4:5');
      const hashes = new Set(),
        variants = new Set();
      for (let i = 0; i < 3; i++) {
        const current = await info();
        assert.equal(start.template, current.template);
        variants.add(current.composition);
        hashes.add(await save('cycle-' + start.template + '-' + current.composition, true));
        if (i === 1 && n === 0) await shot('enlarged');
        await click('#share-lightbox [data-action="share-next-variant"]');
      }
      assert.equal(hashes.size, 3);
      assert.equal(variants.size, 3);
      assert.equal(await signature(canvas), [...hashes][0]);
      seen.add(start.template);
      await click('#share-lightbox [data-action="share-next-style"]');
    }
    assert.equal(seen.size, 7);
    assert.equal((await info()).template, 'duel');
    await page.keyboard.press('Escape');
    await modal.waitFor({ state: 'hidden' });
    for (let i = 0; i < 4; i++) {
      const prev = (await info()).template;
      await click('#share-random-style');
      assert.notEqual(prev, (await info()).template);
      await save('random-' + i);
    }
    await style('receipt');
    await ratio('4:5');
    for (const id of ['short', 'multi', 'long']) {
      await tile(id);
      await save('adapt-' + id);
    }
    let prior;
    for (const [i, lang] of ['zh', 'en', 'es-ES', 'es-419'].entries()) {
      if (i) {
        await tool(page, '#lang');
        await page.waitForFunction((old) => document.querySelector('#lang').textContent !== old, prior);
      }
      prior = await page.locator('#lang').textContent();
      assert.equal(prior, ['EN', 'ES', 'LATAM', 'ZH'][i]);
      if (examples[i]) {
        await tile(examples[i].id);
        await style(['minimal', 'newspaper', 'wanted', 'arcade'][i]);
        await ratio(['1:1', '4:5', '4:5', '16:9'][i]);
        await save('example-' + lang);
        await style('receipt');
      }
      await tile('multi');
      await ratio(['9:16', '16:9', '4:5', '1:1'][i]);
      await save('locale-' + lang);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await click('#share-zoom');
    await click('#share-lightbox [data-action="share-next-style"]');
    await shot('mobile');
    assert.ok(await modal.evaluate((d) => d.scrollWidth <= d.clientWidth));
    await save('mobile-download', true);
    await click('#share-lightbox-close');
    assert.deepEqual(errors, []);
    console.log('UI exports matched preview:', steps.length, 'styles:', seen.size, 'errors:', errors.length);
  } finally {
    await browser.close();
    await srv.close();
    env.cleanup();
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) await inspectSystem();
