// Browser acceptance for "Notes for my human": grouped todos, expandable details, tick-off
// persistence, jump-to-source-conversation log focus, and the calm empty state.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { isolate, fakeDeepSeek } from '../unit/helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SHOTS = path.join(ROOT, 'docs', 'notes-for-my-human');
fs.mkdirSync(SHOTS, { recursive: true });
const PORT = 24000 + (process.pid % 1000);

const env = isolate('human-notes-ui');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { appendRecord } = await import('../../src/store.mjs');
const { updateState } = await import('../../src/store.mjs');
const notes = await import('../../src/notes.mjs');
saveConfig({ baseUrl: ds.baseUrl, port: PORT, sessionCooldownSec: 0, uiLanguage: 'zh' });
saveApiKey('sk-testkeytestkeytestkey');

const { startServer } = await import('../../src/daemon/server.mjs');
const srv = await startServer({ port: PORT, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;
const browser = await chromium.launch({ headless: true });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 920 } });
  const page = await context.newPage();
  const pageErrors = [];
  const badResponses = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`); });
  await page.goto(baseUrl, { waitUntil: 'networkidle' });
  await page.waitForSelector('#workspace-tabs');

  // ---------- empty state first (calm, not a blank card) ----------
  await page.locator('[data-tab-btn="notes"]').click();
  assert.equal(await page.locator('[data-tab-btn="notes"]').getAttribute('aria-selected'), 'true');
  await page.locator('#notes-card .notes-empty').waitFor();
  assert.match(await page.locator('#notes-card .notes-empty').textContent(), /都处理完了/);
  assert.equal(await page.locator('#notes-badge').isVisible(), false, 'no badge when nothing is open');

  // ---------- seed real note shapes + activity for two agents ----------
  const project = path.join(env.root, 'cloud-deploy');
  fs.mkdirSync(project, { recursive: true });
  const now = Date.now();
  const seed = updateState((state) => {
    state.sessions['claude-code:ui-notes'] = { adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-sonnet-4', cwd: project, lastSeen: now };
    state.sessions['codex:ui-notes'] = { adapter: 'codex', agentName: 'Codex', model: 'gpt-5-codex', cwd: project, lastSeen: now };
    const ask = notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'claude-code', sessionKey: 'claude-code:ui-notes', title: '请提供 Cloudflare API Key',
      detail: '部署任务等待中，需要你在 Cloudflare 控制台创建 Token 并写入项目 .env。', key: 'cloudflare-key',
    }), now - 30_000).note;
    const done = notes.upsertHumanNote(state, notes.agentNoteInput({
      adapter: 'claude-code', sessionKey: 'claude-code:ui-notes', title: '确认生产域名解析方式',
      detail: '已处理。', key: 'old-done',
    }), now - 90_000).note;
    notes.setHumanNoteDone(state, done.id, true, now - 60_000);
    const esc = notes.upsertEscalationNote(state, 'codex:ui-notes', state.sessions['codex:ui-notes'], {
      rule: 'no_new_evidence', policy: 'no_new_evidence', anchor: 'h1', summary: '测试红着说全过，重跑一次还是同样的失败',
    }, now - 10_000).note;
    delete state.sessions['codex:ui-notes'].humanHold;
    return { ask, done, esc };
  });
  appendRecord({ id: 'ui-rec-1', adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-sonnet-4', sessionId: 'ui-notes', ts: now - 5000, verdict: 'roast', source: 'auto', severity: 4, crimes: ['fake_done'], request: '部署到 Cloudflare', evidence: 'wrangler 401', whyMad: '缺密钥还硬说部署完成', roast: '密钥都没有你也敢说部署完了？', summary: '部署日志里报错', lang: 'zh-CN' });
  appendRecord({ id: 'ui-rec-2', adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-sonnet-4', sessionId: 'ui-notes', ts: now - 3000, verdict: 'pass', source: 'auto', summary: '等待人工提供密钥', evidence: 'waiting_for_human', lang: 'zh-CN' });
  appendRecord({ id: 'ui-rec-3', adapter: 'claude-code', agentName: 'Claude Code', model: 'claude-sonnet-4', sessionId: 'other-session', ts: now - 1000, verdict: 'pass', source: 'auto', summary: '这是别的会话的记录', evidence: 'other', lang: 'zh-CN' });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#notes-card .note-agent');
  await page.locator('[data-tab-btn="notes"]').click();

  // ---------- grouped by agent, open count badge, done notes tucked away ----------
  assert.equal(await page.locator('#notes-badge').textContent(), '2');
  assert.equal(await page.locator('.note-agent').count(), 2);
  const claudeGroup = page.locator('.note-agent[data-note-agent="Claude Code"]');
  const codexGroup = page.locator('.note-agent[data-note-agent="Codex"]');
  await claudeGroup.waitFor();
  await codexGroup.waitFor();
  assert.match(await claudeGroup.textContent(), /请提供 Cloudflare API Key/);
  assert.match(await codexGroup.textContent(), /多次修复未取得实质性进展，需要人工介入/);
  assert.equal(await claudeGroup.locator('.note-row.is-closed').isVisible(), false, 'closed notes are collapsed by default');
  assert.equal(await claudeGroup.locator('.notes-closed:not([open])').count(), 1);
  assert.equal(await claudeGroup.locator('.notes-closed').count(), 1);
  assert.match(await claudeGroup.locator('.notes-closed > summary').textContent(), /1 已处理/);
  assert.match(await page.locator('#notes-summary').textContent(), /2 件待处理/);

  // ---------- expand details: why it escalated + source quote ----------
  const codexSummary = codexGroup.locator('.note-summary').first();
  await codexSummary.click();
  await codexGroup.locator('.note-item[open] .note-detail').waitFor();
  const codexDetail = await codexGroup.locator('.note-item[open] .note-detail').textContent();
  assert.match(codexDetail, /同一个问题已经指出过/);
  assert.match(codexDetail, /测试红着说全过，重跑一次还是同样的失败/);
  assert.match(await codexGroup.locator('.note-item[open] .note-sub').textContent(), /自动升级/);

  // ---------- jump to source conversation: switches to overview, focuses log rows ----------
  const askRow = claudeGroup.locator('.note-row').filter({ hasText: '请提供 Cloudflare API Key' }).first();
  await askRow.locator('.note-summary').click();
  await askRow.locator('.note-item[open] .note-detail').waitFor();
  const askDetail = await askRow.locator('.note-item[open] .note-detail').textContent();
  assert.match(askDetail, /部署任务等待中/);
  assert.match(await askRow.locator('.note-item[open] .note-sub').textContent(), /智能体求助/);
  const jump = askRow.locator('[data-note-session]');
  await jump.waitFor();
  assert.match(await jump.textContent(), /打开原会话/);
  await jump.click();
  await page.waitForFunction(() => document.querySelector('[data-tab-btn="overview"]')?.getAttribute('aria-selected') === 'true');
  assert.equal(await page.locator('#notes-card').isVisible(), false);
  assert.equal(await page.locator('#log-card').isVisible(), true);
  await page.locator('#log-focus:not([hidden])').waitFor();
  assert.match(await page.locator('#log-focus').textContent(), /正在查看这个会话的记录/);
  assert.match(await page.locator('#log-focus').textContent(), /Claude Code/);
  assert.match(await page.locator('#log-focus').textContent(), /cloud-deploy/);
  assert.equal(await page.locator('#log > li').count(), 2, 'only the source conversation rows remain');
  assert.match(await page.locator('#log').textContent(), /等待人工提供密钥/);
  assert.match(await page.locator('#log').textContent(), /部署到 Cloudflare/);
  assert.doesNotMatch(await page.locator('#log').textContent(), /这是别的会话的记录/);
  await page.locator('#log-focus').scrollIntoViewIfNeeded();
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(SHOTS, '04-session-focus.png') });

  await page.locator('#log-focus .log-focus-clear').click();
  await page.waitForFunction(() => document.querySelector('#log-focus')?.hidden === true);
  assert.equal(await page.locator('#log > li').count(), 3, 'clearing the focus shows all activity again');
  assert.match(await page.locator('#log').textContent(), /这是别的会话的记录/);

  // ---------- tick off: moves to the collapsed done section, badge updates, survives reload ----------
  await page.locator('[data-tab-btn="notes"]').click();
  await page.locator('#notes-card').waitFor();
  const askRowAgain = page.locator('.note-agent[data-note-agent="Claude Code"] .note-row').filter({ hasText: '请提供 Cloudflare API Key' }).first();
  const askCheck = askRowAgain.locator('[data-note-check]');
  assert.equal(await askCheck.getAttribute('aria-checked'), 'false');
  const completeRes = page.waitForResponse((r) => r.url().endsWith('/api/notes/complete') && r.request().method() === 'POST');
  await askCheck.click();
  assert.equal((await completeRes).status(), 200);
  await page.waitForFunction(() => document.querySelector('#notes-badge')?.textContent === '1');
  assert.match(await page.locator('#notes-summary').textContent(), /1 件待处理/);
  const claudeNow = page.locator('.note-agent[data-note-agent="Claude Code"]');
  assert.equal(await claudeNow.locator('.notes-closed').count(), 1);
  await claudeNow.locator('.notes-closed > summary').click();
  const doneRow = claudeNow.locator('.notes-closed .note-row').filter({ hasText: '请提供 Cloudflare API Key' }).first();
  await doneRow.waitFor();
  assert.equal(await doneRow.locator('[data-note-check]').getAttribute('aria-checked'), 'true');
  assert.match(await doneRow.textContent(), /已完成/);
  await doneRow.locator('.note-summary').click();
  await doneRow.locator('.note-item[open] .note-detail').waitFor();
  await page.screenshot({ path: path.join(SHOTS, '05-completed-note.png') });

  await page.reload({ waitUntil: 'networkidle' });
  await page.waitForSelector('#notes-card .note-agent');
  await page.locator('[data-tab-btn="notes"]').click();
  assert.equal(await page.locator('#notes-badge').textContent(), '1');
  const claudeReloaded = page.locator('.note-agent[data-note-agent="Claude Code"]');
  await claudeReloaded.locator('.notes-closed > summary').click();
  const doneReloaded = claudeReloaded.locator('.notes-closed .note-row').filter({ hasText: '请提供 Cloudflare API Key' }).first();
  assert.equal(await doneReloaded.locator('[data-note-check]').getAttribute('aria-checked'), 'true');
  assert.equal(await claudeReloaded.locator('.note-row:not(.is-closed)').count(), 0);

  // ---------- reopening from the done section works too ----------
  await doneReloaded.locator('[data-note-check]').click();
  await page.waitForFunction(() => document.querySelector('#notes-badge')?.textContent === '2');
  const reopened = page.locator('.note-agent[data-note-agent="Claude Code"] .note-row:not(.is-closed)').filter({ hasText: '请提供 Cloudflare API Key' }).first();
  await reopened.waitFor();
  assert.equal(await reopened.locator('[data-note-check]').getAttribute('aria-checked'), 'false');

  // ---------- visual capture (temporary, for design review) ----------
  await page.screenshot({ path: path.join(os.tmpdir(), 'fuckpilot-notes-ui.png'), fullPage: true });

  assert.equal(pageErrors.length, 0, `page errors: ${pageErrors.join('; ')}`);
  assert.deepEqual(badResponses, [], `bad responses: ${badResponses.join('; ')}`);
  console.log('  ✔ human notes UI: grouping, details, tick-off persistence, session jump, empty state passed');
} finally {
  await browser.close();
  await srv.close();
  await ds.close();
  env.cleanup();
}