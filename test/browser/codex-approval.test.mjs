// Codex on the dashboard: "connected" only when Codex says so, one clear step when it does not, and no buttons that lie.
// Real daemon and real browser; Codex is the offline stand-in test/fake-codex.mjs (the real one: test/e2e/codex-live.mjs).
// Every state is checked for sideways overflow and serious accessibility violations at three sizes in both themes.
// Screenshots go to FUCKPILOT_QA_OUT when it is set.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { isolate } from '../unit/helpers.mjs';
import { goTo } from './dashboard-navigation.mjs';

const env = isolate('codex-ui');
Object.assign(process.env, env.env, { APPDATA: env.root, LOCALAPPDATA: env.root, XDG_CONFIG_HOME: env.root, FUCKPILOT_ORCA_JOURNAL: path.join(env.root, 'none.db') });
process.env.PATH = [path.dirname(process.execPath), path.join(process.env.SystemRoot || '/', 'System32'), '/usr/bin', '/bin'].join(path.delimiter);
process.env.FUCKPILOT_CODEX_PROGRAM = fileURLToPath(new URL('../fake-codex.mjs', import.meta.url));
const codexSays = (mood) => { process.env.FAKE_CODEX = mood; };

const { PROVIDER_CATALOG } = await import('../../src/providers.mjs');
for (const p of Object.values(PROVIDER_CATALOG)) for (const name of p.envVars) delete process.env[name];
const { saveConfig } = await import('../../src/config.mjs');
const { HOOK_ADAPTERS, adapterInstallOptions } = await import('../../src/adapters/index.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');
const { default: zh } = await import('../../dashboard/i18n/zh.js');
const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const TOML = HOOK_ADAPTERS.codex.mcpConfigPath();
const approvals = () => (fs.existsSync(TOML) ? fs.readFileSync(TOML, 'utf8').match(/^trusted_hash/gm) || [] : []).length;
const out = process.env.FUCKPILOT_QA_OUT;
if (out) fs.mkdirSync(out, { recursive: true });

// the installer has put our hooks in place, and Codex refuses to allow them
saveConfig({ uiLanguage: 'zh', installedScript: path.resolve(import.meta.dirname, '../../bin/fuckpilot.mjs') });
codexSays('refuse');
HOOK_ADAPTERS.codex.install(adapterInstallOptions('codex', {}));
const daemon = await startServer({ port: 20_000 + Math.floor(Math.random() * 30_000), quiet: true, enableHotkey: false, manageSignals: false });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 960, height: 812 }, reducedMotion: 'reduce' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.text().includes('Missing translation')) errors.push(m.text()); });

const row = page.locator('#agents li').filter({ hasText: 'hooks.json' }).filter({ has: page.locator('.nm', { hasText: /^Codex/ }) });
const buttons = () => row.locator('button').allTextContents();
async function shows(tag, note) {
  await row.locator('.tag', { hasText: tag }).waitFor({ timeout: 20_000 });
  assert.equal((await row.locator('.note').allTextContents()).join(), note);
}
async function look(name) {
  for (const colorScheme of ['light', 'dark']) for (const [size, width, height] of [['desktop', 960, 812], ['wide', 1440, 900], ['phone', 390, 844]]) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(100);
    const at = `${name} ${size} ${colorScheme}`;
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, `${at}: sideways overflow`);
    await page.evaluate(axe);
    const { violations } = await page.evaluate(() => window.axe.run(document, { resultTypes: ['violations'] }));
    assert.deepEqual(violations.filter((v) => ['serious', 'critical'].includes(v.impact)).map((v) => `${v.id} ${v.nodes[0].target}`), [], at);
    if (out) await page.screenshot({ path: path.join(out, `${at.replaceAll(' ', '-')}.png`) });
  }
  await page.setViewportSize({ width: 960, height: 812 });
}

try {
  await page.goto(`http://127.0.0.1:${daemon.port}`);
  await page.waitForSelector('body.ready #main-card[data-home="connect"]');
  await page.locator('#home-action', { hasText: zh.homeCodex }).waitFor({ timeout: 20_000 });
  assert.equal(await page.textContent('#home-intro'), zh.homeCodexInfo, 'the home page says what is missing');
  assert.equal(await page.locator('#home-codex').isVisible(), false, 'and says it once');
  await look('home one step left');

  await page.click('#home-action');
  await page.waitForSelector('body[data-tab="agents"]');
  await shows(zh.almostWired, zh.codexPending);
  assert.deepEqual(await buttons(), [zh.codexRetry, zh.unwire]);
  await look('one step left');

  await row.getByRole('button', { name: zh.codexRetry }).click();
  await page.locator('.toast', { hasText: zh.codexPending }).first().waitFor();
  await shows(zh.almostWired, zh.codexPending);
  codexSays('slow');
  await row.getByRole('button', { name: zh.codexRetry }).click();
  await page.evaluate(() => { location.reload(); });
  await shows(zh.codexChecking, '');
  assert.deepEqual(await buttons(), [zh.unwire], 'nothing to click while Codex is asked');
  await shows(zh.wired, zh.codexAllowed.replace('{n}', '3'));
  assert.equal(approvals(), 3);
  await look('connected');

  // switched off in Codex: the open page notices by itself, FuckPilot does not switch it on by itself
  codexSays('');
  fs.writeFileSync(TOML, fs.readFileSync(TOML, 'utf8').replace(/(:stop:0:0'\]\ntrusted_hash = .*\n)/, '$1enabled = false\n'));
  await shows(zh.almostWired, zh.codexDisabled);
  assert.deepEqual(await buttons(), [zh.codexEnable, zh.unwire]);
  await look('switched off in Codex');

  // another agent is connected: the home page stays calm and only mentions the open step
  HOOK_ADAPTERS['claude-code'].install(adapterInstallOptions('claude-code', {}));
  await page.click('#auto-wire');
  await page.click('#auto-wire');
  await goTo(page, 'overview');
  await page.waitForFunction(() => document.querySelector('#main-card').dataset.home !== 'connect');
  await page.locator('#home-codex', { hasText: zh.homeCodex }).waitFor();
  await look('home with another agent');

  // the health check may switch it on, but not along with everything else: the box is empty, and undo switches it off again
  await goTo(page, 'health');
  await page.click('#eco-doctor-btn');
  const box = page.locator('[data-repair-id="rewire:codex"]');
  await box.waitFor();
  assert.equal(await box.isChecked(), false);
  assert.match(await page.locator('.repair-item', { has: box }).textContent(), /是你在 Codex 里把它们关掉的，这会重新打开/);
  await look('health check');
  if (out) await page.locator('.repair-item', { has: box }).screenshot({ path: path.join(out, 'health-check-codex.png') });
  const others = page.locator('#repair-box input[data-repair-id]:checked');
  while (await others.count()) await others.first().click();
  await box.check();
  await page.click('#repair-apply');
  await page.locator('#repair-rollback').waitFor();
  assert.doesNotMatch(fs.readFileSync(TOML, 'utf8'), /enabled = false/);
  await page.click('#repair-rollback');
  await box.waitFor();
  assert.match(fs.readFileSync(TOML, 'utf8'), /enabled = false/);

  await goTo(page, 'overview');
  await page.click('#home-codex');
  await row.getByRole('button', { name: zh.codexEnable }).click();
  await shows(zh.wired, zh.codexAllowed.replace('{n}', '3'));
  assert.doesNotMatch(fs.readFileSync(TOML, 'utf8'), /enabled = false/);

  await row.getByRole('button', { name: zh.unwire }).click();
  await row.getByRole('button', { name: zh.wire }).waitFor();
  assert.equal(approvals(), 0, 'disconnecting takes the approval back');
  await row.getByRole('button', { name: zh.wire }).click();
  await shows(zh.wired, zh.codexAllowed.replace('{n}', '3'));
  await goTo(page, 'overview');
  assert.equal(await page.locator('#home-codex').isVisible(), false);
  assert.deepEqual(errors, []);
  console.log('Codex on the dashboard: passed');
} catch (err) {
  if (out) await page.screenshot({ path: path.join(out, 'failed.png') }).catch(() => {});
  console.error(err);
  process.exitCode = 1;
} finally {
  await browser.close();
  await daemon.close();
  env.cleanup();
}
process.exit(process.exitCode || 0);
