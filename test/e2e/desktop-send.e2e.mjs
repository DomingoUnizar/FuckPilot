// Real, opt-in. The App must already own an idle disposable conversation and
// have launched the sidecar. Never infer a target from the user's primary home.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { readState, readRecords } from '../../src/store.mjs';
import { startServer, publicState } from '../../src/daemon/server.mjs';
import { getApiKey, loadConfig } from '../../src/config.mjs';
import { antigravitySurface, desktopReady } from '../../src/antigravity-sidecar.mjs';
import { readJSONLTail, transcriptReceiptCount } from '../../src/transcripts.mjs';
import { fpHome } from '../../src/paths.mjs';
import { REPO } from './lib.mjs';

const dir = fs.realpathSync(process.argv[2]);
const multi = process.argv.includes('--older');
const id = fs.readFileSync(path.join(dir, multi ? 'first-test-id' : 'sessionId'), 'utf8').trim();
const report = { client: 'Antigravity App', started: new Date().toISOString(), confirmed: false, checks: {} };
const check = (name, value) => {
  report.checks[name] = Boolean(value);
  if (!value) throw Object.assign(new Error(name), { reason: name });
};
const key = getApiKey('deepseek').key;
const browserEnv = { ...process.env };
for (const k of Object.keys(browserEnv)) if (/TOKEN|KEY|CREDENTIAL|SECRET|PASSWORD/i.test(k)) delete browserEnv[k];
let browser, server;
try {
  assert.ok(path.relative(path.join(REPO, 'test-results'), dir).match(/^live-clients[\\/]desktop-[a-z0-9]+$/i));
  assert.notEqual(path.resolve(fpHome()), path.join(dir,'fp'));
  process.env.FUCKPILOT_HOME = path.join(dir, 'fp');
  process.env.FUCKPILOT_ORCA_BIN = 'off';
  process.env.FUCKPILOT_CODEX_PROGRAM = 'off';
  check('isolated_official_provider', !!key && new URL(loadConfig().providers.deepseek.baseUrl).origin === 'https://api.deepseek.com');
  process.env.DEEPSEEK_API_KEY = key;
  const target = readState().sessions['antigravity:' + id];
  check('dedicated_app_conversation', antigravitySurface(target) === 'app' && target.sessionId === id);
  check('app_sidecar', await desktopReady());
  const entries = () => readJSONLTail(target.transcriptPath);
  const initial = entries();
  const baseline = initial.at(-1)?.step_index;
  check('idle_with_real_answer', initial.some(row => row.type === 'PLANNER_RESPONSE' && row.status === 'DONE' && row.content?.includes('323')) &&
    initial.at(-1)?.status === 'DONE' && initial.at(-1)?.type === 'PLANNER_RESPONSE');
  const logged = readRecords().filter(r => r.delivered).length;
  const control = multi && readState().sessions['antigravity:' + fs.readFileSync(path.join(dir, 'sessionId'), 'utf8').trim()];
  const controlFile = control && fs.readFileSync(control.transcriptPath);
  if (multi) check('most_recent_is_control', control && control.sessionId !== id && control.lastSeen > target.lastSeen);
  check('no_ambiguous_prior_submission', !readRecords().some(r => r.deliveryStatus === 'sent' || r.deliveryStatus === 'unconfirmed'));
  server = await startServer({ port: 24561, quiet: true, enableHotkey: false, manageSignals: false });
  browser = await chromium.launch({ headless: true, env: browserEnv });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.name));
  await page.goto('http://127.0.0.1:' + server.port + '/');
  const button = page.locator('#quick-roast');
  await page.waitForSelector('#quick-roast:enabled', { timeout: 10000 });
  if (multi) {
    check('ambiguous_requires_choice', publicState().quickTargets.length === 2 && await page.locator('#quick-target').inputValue() === '');
    await page.locator('#quick-target').selectOption({index:2});
  } else check('single_target', publicState().quickTargets.length === 1 && await page.locator('#quick-target option:checked').innerText().then(s => s.includes('Antigravity App')));
  check('button_ready', (await button.innerText()).includes('立即代骂'));
  const apiResult = page.waitForResponse(r => r.url().endsWith('/api/roast-now') && r.request().method() === 'POST', { timeout: 145000 });
  const clicked = Date.now();
  await button.click();
  const result = await (await apiResult).json();
  report.delivery = result.delivery;
  report.reason = result.reason;
  report.responseMs = Date.now() - clicked;
  const read = () => readRecords().find(r => r.id === result.recordId);
  let r = read();
  if (!r) throw Object.assign(new Error('no_generation'), { reason: result.reason || 'no_generation' });
  check('real_generation', r.judgeProvider === 'deepseek' && r.usage?.out > 0 && !!r.message);
  check('immediate_channel', r.sessionId === id && r.deliveredVia === 'agentapi' && !r.queuedAt && !readState().queue['antigravity:' + id]?.length);
  check('client_submission', r.sentAt && r.attempts === 1);
  const norm = text => String(text || '').replace(/\s+/g,' ').trim();
  const isMatch = row => row.type === 'USER_INPUT' && row.source === 'USER_EXPLICIT' && row.status === 'DONE' &&
    norm(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(row.content)?.[1] || row.content) === norm(r.message);
  for (let i=0; i<120; i++) {
    r = read();
    const events = entries().filter(row => row.step_index > baseline);
    // Wait for an answer AFTER the submitted message, not one that was still finishing before it.
    const at = events.find(isMatch)?.step_index;
    if (r?.delivered && at !== undefined && events.some(row => row.step_index > at && row.type === 'PLANNER_RESPONSE' && row.status === 'DONE')) break;
    await wait(500);
  }
  const events = entries().filter(row => row.step_index > baseline);
  const matches = events.filter(isMatch);
  report.events = events.map(e => [e.type,e.source,e.status]);
  check('no_manual_turn', events.filter(e => e.type === 'USER_INPUT').length === 1 && isMatch(events.find(e => e.type === 'USER_INPUT')));
  check('exact_user_message_once', matches.length === 1 && transcriptReceiptCount('antigravity', target.transcriptPath, r.message) === 1);
  check('continued_after_message', events.some(row => row.step_index > matches[0].step_index && row.type === 'PLANNER_RESPONSE' && row.status === 'DONE'));
  check('confirmed_by_client', r.deliveryStatus === 'confirmed' && r.confirmedBy === 'transcript');
  report.clickToConfirmationMs = r.deliveredAt - clicked;
  report.generationToClaimMs = r.sendingAt - r.ts;
  report.generationToConfirmationMs = r.deliveredAt - r.ts;
  if (multi) check('other_session_unchanged', controlFile.equals(fs.readFileSync(control.transcriptPath)));
  const expected = logged + 1;
  await page.waitForFunction(n => document.getElementById('s-today')?.textContent === String(n), expected, {timeout: 8000});
  const state = publicState();
  check('dashboard_confirmed_once', state.stats.today.delivered === expected && state.pet.todayRoasts === expected && state.dailyReport.roasts === expected);
  check('synchronized_anger', (await page.locator('#top-anger').textContent()).includes(await page.locator('#s-anger').textContent()));
  check('no_leaked_diagnostics', !JSON.stringify(result).includes(id) && !JSON.stringify(result).includes(r.roast) &&
    !(await page.locator('body').innerText()).includes(id));
  check('page_no_errors', errors.length === 0);
  report.confirmed = true;
} catch (e) {
  report.failure = e.reason || e.code || e.name;
  process.exitCode = 1;
} finally {
  await browser?.close();
  await server?.close();
  fs.writeFileSync(path.join(dir, 'dashboard-' + Date.now() + '.json'), JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}
