// Browser acceptance for "Notes for my human" notifications: live new notes, one coalesced alert
// for simultaneous multi-agent asks, click-through to the note, a single-note deep link, and the
// lightweight alert toggle (system notifications off, in-app alert still visible).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate, fakeDeepSeek } from '../unit/helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'docs', 'notes-for-my-human');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 25000 + (process.pid % 1000);

const env = isolate('human-notes-notify');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { updateState } = await import('../../src/store.mjs');
const notes = await import('../../src/notes.mjs');
saveConfig({ baseUrl: ds.baseUrl, port: PORT, sessionCooldownSec: 0, uiLanguage: 'zh' });
saveApiKey('sk-testkeytestkeytestkey');

const { startServer } = await import('../../src/daemon/server.mjs');
const srv = await startServer({ port: PORT, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1360, height: 960 } });
  await context.addInitScript(() => {
    window.__fpNotifications = [];
    class FakeNotification {
      static permission = 'granted';
      static requestPermission = async () => 'granted';
      constructor(title, options = {}) {
        this.title = title;
        this.body = options.body || '';
        this.tag = options.tag || '';
        this.onclick = null;
        window.__fpNotifications.push(this);
      }
      close() {}
    }
    window.Notification = FakeNotification;
  });
  const page = await context.newPage();
  const pageErrors = [];
  const badResponses = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('#workspace-tabs');
  await page.locator('[data-tab-btn="notes"]').click();
  await page.locator('#notes-card .notes-empty').waitFor();

  // ---------- alert preference follows browser permission by default ----------
  const alertBtn = page.locator('#notes-alert-toggle');
  await alertBtn.waitFor({ state: 'visible' });
  assert.equal(await alertBtn.getAttribute('aria-pressed'), 'true');
  assert.match(await page.locator('#notes-alert-label').textContent(), /提醒已开启/);

  // ---------- two agents ask at once -> one coalesced in-app + system notification ----------
  const project = path.join(env.root, 'cloud-deploy');
  fs.mkdirSync(project, { recursive: true });
  const now = Date.now();
  updateState((state) => {
    state.sessions['claude-code:notify-a'] = { adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-sonnet-4', cwd: project, lastSeen: now };
    state.sessions['codex:notify-b'] = { adapter: 'codex', agentName: 'Codex', model: 'gpt-5-codex', cwd: project, lastSeen: now };
    notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'claude-code', sessionKey: 'claude-code:notify-a', title: '请提供 Cloudflare API Key',
      detail: '部署任务等待中，需要你在 Cloudflare 控制台创建 Token 并写入项目 .env。', key: 'notify-a',
    }), now);
    notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'codex', sessionKey: 'codex:notify-b', title: '请确认生产部署窗口',
      detail: '等待你确认维护窗口后再继续发布，代码已经准备完毕。', key: 'notify-b',
    }), now + 1);
    return null;
  });
  const notify = page.locator('#notes-notify:not([hidden])');
  await notify.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#notes-notify')?.classList.contains('show'));
  assert.match(await notify.textContent(), /2 条新待办/);
  assert.match(await notify.textContent(), /Claude Code · Codex/);
  assert.match(await page.locator('#notes-notify-open').textContent(), /查看待办/);
  assert.equal(await page.locator('#notes-badge').textContent(), '2');
  let systemNotes = await page.evaluate(() => window.__fpNotifications.map((n) => ({ title: n.title, body: n.body, tag: n.tag })));
  assert.equal(systemNotes.length, 1, 'simultaneous asks produce one system notification, not one per agent');
  assert.match(systemNotes[0].title, /Notes for my human/);
  assert.match(systemNotes[0].body, /2 条新待办/);
  assert.match(systemNotes[0].body, /Claude Code · Codex/);
  assert.equal(systemNotes[0].tag, 'fuckpilot-human-notes');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(SHOTS, '01-notes-notification.png') });

  // click-through: notification goes away and the notes tab shows both agents
  await page.locator('#notes-notify-open').click();
  await notify.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelector('[data-tab-btn="notes"]')?.getAttribute('aria-selected') === 'true');
  assert.equal(await page.locator('.note-agent').count(), 2);
  assert.equal(await page.locator('#notes-badge').textContent(), '2');

  // ---------- a single new ask deep-links to its expanded detail ----------
  updateState((state) => {
    state.sessions['codex:notify-single'] = { adapter: 'codex', agentName: 'Codex', model: 'gpt-5-codex', cwd: project, lastSeen: Date.now() };
    notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'codex', sessionKey: 'codex:notify-single', title: '请提供生产环境登录 Cookie',
      detail: '登录态已过期，需要你重新登录后把导出的 Cookie 放到项目目录。', key: 'notify-single',
    }), Date.now());
    return null;
  });
  await notify.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#notes-notify')?.classList.contains('show'));
  assert.match(await notify.textContent(), /Codex 在等你：请提供生产环境登录 Cookie/);
  systemNotes = await page.evaluate(() => window.__fpNotifications.map((n) => ({ title: n.title, body: n.body })));
  assert.equal(systemNotes.length, 2);
  assert.match(systemNotes[1].body, /Codex 在等你：请提供生产环境登录 Cookie/);
  await page.locator('#notes-notify-open').click();
  await notify.waitFor({ state: 'hidden' });
  const singleRow = page.locator('.note-row').filter({ hasText: '请提供生产环境登录 Cookie' }).first();
  await singleRow.locator('.note-item[open] .note-detail').waitFor();
  assert.match(await singleRow.locator('.note-item[open] .note-detail').textContent(), /登录态已过期/);
  await page.screenshot({ path: path.join(SHOTS, '02-notification-jump-detail.png') });

  // ---------- mute system alerts: in-app alert still appears, OS/browser notification does not ----------
  await alertBtn.click();
  assert.equal(await alertBtn.getAttribute('aria-pressed'), 'false');
  assert.match(await page.locator('#notes-alert-label').textContent(), /提醒我/);
  assert.equal(await page.evaluate(() => localStorage.getItem('fp-notes-alerts')), '0');
  updateState((state) => {
    state.sessions['claude-code:notify-muted'] = { adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-sonnet-4', cwd: project, lastSeen: Date.now() };
    notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'claude-code', sessionKey: 'claude-code:notify-muted', title: '后台任务需要确认',
      detail: '等待你确认是否继续。', key: 'notify-muted',
    }), Date.now());
    return null;
  });
  await notify.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#notes-notify')?.classList.contains('show'));
  assert.match(await notify.textContent(), /Claude Code 在等你：后台任务需要确认/);
  assert.equal(await page.evaluate(() => window.__fpNotifications.length), 2, 'muted alerts do not spawn system notifications');
  await page.locator('#notes-notify-close').click();
  await notify.waitFor({ state: 'hidden' });
  assert.equal(await page.locator('#notes-badge').textContent(), '4');

  // ---------- turn alerts back on; system notification onclick deep-links to the note ----------
  await alertBtn.click();
  assert.equal(await alertBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => localStorage.getItem('fp-notes-alerts')), '1');
  updateState((state) => {
    state.sessions['codex:notify-on'] = { adapter: 'codex', agentName: 'Codex', model: 'gpt-5-codex', cwd: project, lastSeen: Date.now() };
    notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'codex', sessionKey: 'codex:notify-on', title: '额度恢复后继续验收',
      detail: '等 Codex 额度恢复后补齐真实端到端验收。', key: 'notify-on',
    }), Date.now());
    return null;
  });
  await notify.waitFor({ timeout: 20000 });
  await page.waitForFunction(() => document.querySelector('#notes-notify')?.classList.contains('show'));
  assert.equal(await page.evaluate(() => window.__fpNotifications.length), 3);
  await page.evaluate(() => { window.__fpNotifications.at(-1).onclick?.(); });
  await notify.waitFor({ state: 'hidden' });
  const lastRow = page.locator('.note-row').filter({ hasText: '额度恢复后继续验收' }).first();
  await lastRow.locator('.note-item[open] .note-detail').waitFor();
  assert.match(await lastRow.locator('.note-item[open] .note-detail').textContent(), /额度恢复后补齐真实端到端验收/);

  // ---------- complete one note, then capture the calm final notes page ----------
  const firstCheck = page.locator('.note-row').filter({ hasText: '请确认生产部署窗口' }).first().locator('[data-note-check]');
  await firstCheck.click();
  await page.waitForFunction(() => document.querySelector('#notes-badge')?.textContent === '4');
  await page.locator('#notes-notify').waitFor({ state: 'hidden' });
  await page.screenshot({ path: path.join(SHOTS, '03-notes-page-multi-agent.png'), fullPage: true });

  // ---------- desktop bridge: native notification path is used by default ----------
  const desktopContext = await browser.newContext({ viewport: { width: 1360, height: 960 } });
  await desktopContext.addInitScript(() => {
    window.__desktopNotes = [];
    window.fuckpilotDesktop = {
      platform: 'win32', arch: 'x64', version: '1.2.1', isAppImage: false,
      getInfo: async () => ({ version: '1.2.1', autostart: true, updateState: { supported: true, stage: 'idle' } }),
      setAutostart: async (enabled) => ({ ok: true, enabled: Boolean(enabled) }),
      notifyNote: async (payload) => { window.__desktopNotes.push(payload); return { ok: true }; },
      checkUpdate: async () => ({ supported: true, stage: 'idle' }),
      downloadUpdate: async () => ({ ok: true }),
      onUpdateProgress: () => () => {},
      onUpdateState: () => () => {},
      onAdaptersChanged: () => () => {},
      rescanAgents: async () => ({ ok: true, wired: [] }),
      hideToTray: async () => ({ ok: true }),
      openPath: async () => ({ ok: true }),
      openExternal: async () => ({ ok: true }),
      uninstall: async () => ({ removed: true }),
      ackOnboarding: async () => ({ ok: true }),
      ackCodexTrust: async () => ({ ok: true }),
      setPet: async () => ({ ok: true, pet: null }),
      resetPetPosition: async () => ({ ok: true, pet: null }),
      openPetPreview: async () => ({ ok: true }),
    };
  });
  const desktopPage = await desktopContext.newPage();
  const desktopErrors = [];
  desktopPage.on('pageerror', (e) => desktopErrors.push(e.message));
  await desktopPage.goto(baseUrl, { waitUntil: 'networkidle' });
  await desktopPage.waitForSelector('#workspace-tabs');
  await desktopPage.locator('[data-tab-btn="notes"]').click();
  assert.equal(await desktopPage.locator('#notes-alert-toggle').getAttribute('aria-pressed'), 'true', 'desktop alerts default on');
  updateState((state) => {
    state.sessions['claude-code:notify-desktop'] = { adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-sonnet-4', cwd: project, lastSeen: Date.now() };
    notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'claude-code', sessionKey: 'claude-code:notify-desktop', title: '桌面端需要你确认发布',
      detail: '桌面通知路径验收。', key: 'notify-desktop',
    }), Date.now());
    return null;
  });
  const desktopNotify = desktopPage.locator('#notes-notify:not([hidden])');
  await desktopNotify.waitFor({ timeout: 20000 });
  await desktopPage.waitForFunction(() => document.querySelector('#notes-notify')?.classList.contains('show'));
  const desktopSent = await desktopPage.evaluate(() => window.__desktopNotes);
  assert.equal(desktopSent.length, 1);
  assert.match(desktopSent[0].title, /Notes for my human/);
  assert.match(desktopSent[0].body, /Claude Code 在等你：桌面端需要你确认发布/);
  assert.equal(desktopErrors.length, 0, `desktop page errors: ${desktopErrors.join('; ')}`);
  await desktopContext.close();

  assert.equal(pageErrors.length, 0, `page errors: ${pageErrors.join('; ')}`);
  assert.deepEqual(badResponses, [], `bad responses: ${badResponses.join('; ')}`);
  console.log('  ✔ human notes notifications: coalesced multi-agent alert, deep-link, mute toggle, persistence, desktop bridge passed');
} finally {
  await browser.close();
  await srv.close();
  await ds.close();
  env.cleanup();
}