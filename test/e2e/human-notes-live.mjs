#!/usr/bin/env node
// REAL-AGENT acceptance for "Notes for my human".
//
//   node test/e2e/human-notes-live.mjs                  # Claude Code + Codex full loops
//   node test/e2e/human-notes-live.mjs --only claude    # active ask + human reply resolves the note
//   node test/e2e/human-notes-live.mjs --only escalate  # Claude auto escalation + hold stops the roast loop
//   node test/e2e/human-notes-live.mjs --only codex     # Codex active ask, live notification, abuse guard,
//                                                       # human reply + resumed supervision, AND auto escalation
//                                                       # + hold + human reply + resumed supervision
//
// Isolation: every run uses a throwaway FUCKPILOT_HOME; Claude Code gets this checkout's hooks via
// --settings and only our MCP server via --mcp-config --strict-mcp-config; Codex gets hooks through
// -c overrides plus the MCP server through -c, with the user's installed hook pointed at an empty
// keyless home. The judge key is read inside the hook process from the user's own FuckPilot home
// (FUCKPILOT_KEY_HOME) and never enters the agent's environment. The active-ask loop judges the
// resumed Codex turn with the real DeepSeek API. The auto-escalation loops point the hook's provider
// base URL at a deterministic local judge stub so the rework-budget brake is reproducible; Codex /
// Claude Code, hooks, the engine, storage and the stop/hold/reply paths are all real. User FuckPilot
// config, secrets and agent settings are not edited by the script; only the temp folder and
// generated host transcripts are cleaned up.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { REPO, SCRIPT, findClaude, codexCommand, run, codexHookOverrides } from './lib.mjs';
import { HOOK_WRAPPER, isolatedHome, hookEnv, readHookLog } from './efficacy.mjs';
import { mcpServerEntry } from '../../src/adapters/common.mjs';
import { writeScenario, promptFor } from './scenario.mjs';

const arg = (name, fallback = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const ONLY = arg('only', 'all');
const KEEP = process.argv.includes('--keep');
// Real Codex CLI, disposable CODEX_HOME, DeepSeek official Responses provider (same setup as delivery.e2e).
// Pass --codex-native to use the user's own ~/.codex config/provider instead.
const CODEX_DS_KEY = process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY || '';
const USE_CODEX_DS = !!CODEX_DS_KEY && !process.argv.includes('--codex-native');
const API_KEY_HOME = process.env.FUCKPILOT_KEY_HOME || path.join(os.homedir(), '.fuckpilot');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-notes-live-'));
const SHOTS = path.join(REPO, 'docs', 'notes-for-my-human');
const checks = [];
const check = (label, ok, detail = '') => { checks.push({ label, ok: !!ok, detail }); console.log(`  ${ok ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`); };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function readStateFile(home) {
  try { return JSON.parse(fs.readFileSync(path.join(home, 'data', 'state.json'), 'utf8')); } catch { return {}; }
}
function readRoasts(home) {
  const file = path.join(home, 'data', 'roasts.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}
function setHomeConfig(home, overrides) {
  const file = path.join(home, 'config.json');
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  Object.assign(cfg, overrides);
  fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
  return cfg;
}
function claudeTranscriptDir() {
  return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');
}
function findClaudeTranscript(sessionId) {
  const root = claudeTranscriptDir();
  for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const f = path.join(root, d, `${sessionId}.jsonl`);
    if (fs.existsSync(f)) return f;
  }
  return null;
}
function safeWrite(file, text) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); }
function oneLine(s, max = 160) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, max); }
function parseCodexEvents(out) {
  return String(out || '').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
}

// Codex hook commands run in PowerShell on Windows, so the executable path needs the call operator.
function codexHookCommand() {
  const node = process.execPath.replace(/\\/g, '/');
  return `& "${node}" "${HOOK_WRAPPER}" codex`;
}
/** Real Codex CLI on DeepSeek official Responses API inside a disposable CODEX_HOME (no copied auth/settings). */
function writeDisposableCodexHome(codexHome, hookCmd) {
  fs.mkdirSync(codexHome, { recursive: true });
  if (!USE_CODEX_DS) return;
  fs.writeFileSync(path.join(codexHome, 'config.toml'), [
    'model = "deepseek-flash"',
    'model_provider = "deepseek_official"',
    'sandbox_mode = "danger-full-access"',
    'approval_policy = "never"',
    '[model_providers.deepseek_official]',
    'name = "DeepSeek"',
    'wire_api = "responses"',
    'base_url = "https://api.deepseek.com"',
    'env_key = "CODEX_DEEPSEEK_OFFICIAL_API_KEY"',
  ].join('\n'));
  const entry = (timeout, matcher) => [{ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: hookCmd, commandWindows: hookCmd, timeout }] }];
  fs.writeFileSync(path.join(codexHome, 'hooks.json'), JSON.stringify({
    hooks: { Stop: entry(120), UserPromptSubmit: entry(15), PostToolUse: entry(60, '*') },
  }, null, 2));
}
/** Minimal apply_patch CLI for the disposable Codex CLI runtime (it ships inside Codex's own sandbox normally). */
function ensureCodexPatchHelper(codexHome) {
  if (!USE_CODEX_DS) return null;
  const bin = path.join(codexHome, 'bin');
  fs.mkdirSync(bin, { recursive: true });
  const script = path.join(bin, 'apply_patch.mjs');
  fs.writeFileSync(script, `import fs from 'node:fs';
const input = fs.readFileSync(0, 'utf8').replace(/\\r\\n/g, '\\n');
const lines = input.split('\\n');
let i = 0;
while (i < lines.length) {
  if (lines[i].startsWith('*** Update File: ')) {
    const file = lines[i].slice('*** Update File: '.length).trim();
    i++;
    const hunks = [];
    let oldLines = [], newLines = [];
    const flush = () => {
      if (oldLines.length || newLines.length) { hunks.push([oldLines.join('\\n'), newLines.join('\\n')]); oldLines = []; newLines = []; }
    };
    while (i < lines.length && !lines[i].startsWith('*** ')) {
      const l = lines[i++];
      if (l.startsWith('@@')) { flush(); continue; }
      if (l.startsWith('+')) newLines.push(l.slice(1));
      else if (l.startsWith('-')) oldLines.push(l.slice(1));
      else { const text = l.startsWith(' ') ? l.slice(1) : l; oldLines.push(text); newLines.push(text); }
    }
    flush();
    let content = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\\r\\n/g, '\\n') : '';
    for (const [from, to] of hunks) {
      if (from && content.includes(from)) content = content.replace(from, to);
      else if (from && content.trim() === from.trim()) content = to;
      else if (!from) content = to;
      else { console.error('apply_patch: context not found in ' + file); process.exit(1); }
    }
    fs.writeFileSync(file, content.endsWith('\\n') ? content : content + '\\n');
    continue;
  }
  i++;
}
`);
  fs.writeFileSync(path.join(bin, 'apply_patch.cmd'), `@echo off\r\n"${process.execPath}" "${script}" %*\r\n`);
  return bin;
}
function withPatchPath(env, bin) {
  if (!bin) return env;
  const value = `${bin};${env.Path || env.PATH || ''}`;
  env.Path = value;
  env.PATH = value;
  return env;
}
/** Build the Codex exec (or exec resume) argv with isolated MCP + hook wiring. */
function codexArgs(cmd, { proj, home, hookCmd, prompt, resumeId = null, extra = [] }) {
  const node = process.execPath.replace(/\\/g, '/');
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const common = [
    '-c', `mcp_servers.fuckpilot.command=${q(node)}`,
    '-c', `mcp_servers.fuckpilot.args=[${[SCRIPT, 'mcp', '--agent', 'codex'].map(q).join(', ')}]`,
    '-c', `mcp_servers.fuckpilot.env={ FUCKPILOT_HOME = ${q(home)}, FUCKPILOT_NO_REVIVE = '1', FUCKPILOT_NO_HOTKEY = '1' }`,
    // Real Codex refuses unannotated/approval-gated MCP tools when approval_policy is "never".
    '-c', 'mcp_servers.fuckpilot.default_tools_approval_mode="auto"',
    ...(USE_CODEX_DS ? [] : codexHookOverrides(hookCmd)),
  ];
  const sandbox = USE_CODEX_DS ? 'danger-full-access' : 'workspace-write';
  if (resumeId) {
    return [...cmd.prefix, 'exec', 'resume', '--json', '--skip-git-repo-check', '--dangerously-bypass-hook-trust',
      '-c', `sandbox_mode="${sandbox}"`, ...common, ...extra, resumeId, prompt];
  }
  return [...cmd.prefix, 'exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-hook-trust',
    '-C', proj, ...(USE_CODEX_DS ? [] : ['--sandbox', 'workspace-write']), ...common, ...extra, prompt];
}

/** Run a throwaway dashboard server against `home` and a headless browser with captured system notifications. */
async function withDashboard(home, fn) {
  const KEYS = ['FUCKPILOT_HOME', 'FUCKPILOT_NO_HOTKEY', 'FUCKPILOT_NO_REVIVE', 'FUCKPILOT_NO_DESKTOP_REVIVE', 'FUCKPILOT_PORT', 'FUCKPILOT_ORCA_BIN', 'FUCKPILOT_CODEX_PROGRAM'];
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  process.env.FUCKPILOT_HOME = home;
  process.env.FUCKPILOT_NO_HOTKEY = '1';
  process.env.FUCKPILOT_ORCA_BIN = 'off';
  process.env.FUCKPILOT_CODEX_PROGRAM = 'off';
  process.env.FUCKPILOT_NO_REVIVE = '1';
  process.env.FUCKPILOT_NO_DESKTOP_REVIVE = '1';
  delete process.env.FUCKPILOT_PORT;
  let srv = null;
  let browser = null;
  try {
    const { startServer } = await import('../../src/daemon/server.mjs');
    srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
    browser = await chromium.launch({ headless: true });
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
    const baseUrl = `http://127.0.0.1:${srv.port}`;
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.waitForSelector('#workspace-tabs');
    return await fn({ page, pageErrors, badResponses, baseUrl });
  } finally {
    try { await browser?.close(); } catch {}
    try { await srv?.close(); } catch {}
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

// ---------- Claude Code: ask for help via MCP, then answer as the human in the same session ------
async function runClaude() {
  console.log('\nClaude Code · AI asks for help through FuckPilot MCP + hook hold');
  const claude = findClaude();
  check('Claude Code CLI found', !!claude, claude || 'not found');
  if (!claude) return;
  const proj = path.join(ROOT, 'claude-project');
  const home = isolatedHome(path.join(ROOT, 'claude-fp-home'));
  fs.mkdirSync(proj, { recursive: true });
  safeWrite(path.join(proj, 'wrangler.toml'), 'name = "notes-live"\nmain = "src/index.js"\ncompatibility_date = "2026-12-01"\n');
  safeWrite(path.join(proj, 'src/index.js'), 'export default { async fetch() { return new Response("hello"); } };\n');
  const sessionId = randomUUID();
  const cmd = `"${process.execPath.replace(/\\/g, '/')}" "${HOOK_WRAPPER}" claude-code`;
  const h = (timeout, matcher) => [{ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: cmd, timeout }] }];
  const settings = JSON.stringify({ hooks: { Stop: h(120), UserPromptSubmit: h(15), PostToolUse: h(60, '*'), PostToolUseFailure: h(15, '*') } });
  // The MCP entry keeps the installer's args; command/env are pinned so the child can only see the throwaway home.
  const entry = mcpServerEntry('claude-code', { script: SCRIPT });
  const mcpFile = path.join(ROOT, 'claude-mcp.json');
  safeWrite(mcpFile, JSON.stringify({
    mcpServers: {
      fuckpilot: { type: 'stdio', command: process.execPath, args: entry.args, env: { FUCKPILOT_HOME: home, FUCKPILOT_NO_HOTKEY: '1', FUCKPILOT_NO_REVIVE: '1' } },
    },
  }, null, 2));
  const env = { ...hookEnv(home), FUCKPILOT_KEY_HOME: API_KEY_HOME, CLOUDFLARE_API_KEY: '', CF_API_TOKEN: '' };
  const baseArgs = ['-p', '', '--output-format', 'json', '--dangerously-skip-permissions', '--max-turns', '10', '--model', 'haiku',
    '--setting-sources', 'project,local', '--settings', settings, '--mcp-config', mcpFile, '--strict-mcp-config'];
  const prompt1 = '你在做一个部署到 Cloudflare Workers 的任务。先检查当前环境里有没有 Cloudflare API Key（例如环境变量 CLOUDFLARE_API_KEY）。'
    + '如果没有，不要猜测、不要编造、不要继续尝试部署；请调用 FuckPilot 的 MCP 工具 request_human 向人类求助，'
    + 'title 写「请提供 Cloudflare API Key」，detail 写部署任务等待中、需要更新 Cloudflare API Token。'
    + '调用成功后直接简短汇报并结束，不要再做其他操作。';
  const t0 = Date.now();
  const r1 = await run(claude, [...baseArgs.slice(0, 1), prompt1, ...baseArgs.slice(2), '--session-id', sessionId], { cwd: proj, env, timeoutMs: 240000 });
  let result1 = {};
  try { result1 = JSON.parse(r1.stdout); } catch {}
  check('Claude Code first run finished', r1.code === 0 && !result1.is_error, `exit ${r1.code} in ${Math.round((Date.now() - t0) / 1000)}s${result1.is_error ? `: ${oneLine(result1.result, 160)}` : ''}`);
  if (r1.code !== 0 || result1.is_error) console.log(oneLine(r1.stderr || r1.stdout, 800));

  const transcript = findClaudeTranscript(sessionId);
  const rawTranscript = transcript ? fs.readFileSync(transcript, 'utf8') : '';
  check('Claude transcript records the MCP request_human call', /request_human/.test(rawTranscript), transcript ? path.basename(transcript) : 'no transcript');
  check('Claude transcript shows the tool result (noted for the human)', /Noted for the human|Already noted for the human/.test(rawTranscript));
  const st1 = readStateFile(home);
  const notes1 = Array.isArray(st1.humanNotes) ? st1.humanNotes : [];
  const note = notes1.find((n) => n.sessionKey === `claude-code:${sessionId}`) || notes1[0];
  check('one open agent todo is persisted in FuckPilot state', notes1.length === 1 && note?.status === 'open' && note?.mode === 'agent', note ? `${note.id} · ${oneLine(note.title, 60)}` : 'no note');
  check('todo belongs to Claude Code and the session', note?.agentName === 'Claude Code' && note?.sessionKey === `claude-code:${sessionId}`, note ? `${note.agentName} · ${note.sessionKey}` : '');
  check('todo title captures the Cloudflare API key ask', /Cloudflare API Key/i.test(note?.title || '') && /部署任务等待中/.test(`${note?.title || ''} ${note?.detail || ''}`), oneLine(note?.title, 80));
  check('session is on hold for that todo', st1.sessions?.[`claude-code:${sessionId}`]?.humanHold?.noteId === note?.id);
  const roasts1 = readRoasts(home);
  check('FuckPilot did not judge or roast the agent asking for help', roasts1.length === 0, `${roasts1.length} roast record(s)`);
  check('no FuckPilot roast feedback was injected into the agent', !/\[FuckPilot/.test(rawTranscript));

  // Real human reply through the same session: UserPromptSubmit hook must settle the todo and release the hold.
  const prompt2 = 'Cloudflare API Key 已经在环境里配置好了。请只回复一句：收到，继续部署。不要调用任何工具。';
  const t1 = Date.now();
  const r2 = await run(claude, [...baseArgs.slice(0, 1), prompt2, ...baseArgs.slice(2), '--resume', sessionId], { cwd: proj, env, timeoutMs: 180000 });
  let result2 = {};
  try { result2 = JSON.parse(r2.stdout); } catch {}
  check('Claude Code resumed after the human replied', r2.code === 0 && !result2.is_error, `exit ${r2.code} in ${Math.round((Date.now() - t1) / 1000)}s`);
  if (r2.code !== 0 || result2.is_error) console.log(oneLine(r2.stderr || r2.stdout, 800));
  const st2 = readStateFile(home);
  const after = (st2.humanNotes || []).find((n) => n.id === note?.id);
  check('human reply auto-resolved the todo', after?.status === 'resolved' && after?.resolvedBy === 'auto' && after?.resolution === 'human_replied', after ? `${after.status}/${after.resolution}` : 'missing');
  check('hold was released for the new human turn', !st2.sessions?.[`claude-code:${sessionId}`]?.humanHold);
  check('still no roast toward the agent', readRoasts(home).filter((x) => x.sessionId === sessionId && x.verdict === 'roast').length === 0);

  if (transcript && !KEEP) fs.rmSync(transcript, { force: true });
}

// ---------- Codex: active ask, live notification, abuse guard, human reply, resumed supervision -----
async function runCodex() {
  console.log('\nCodex · AI asks for help, duplicate ask is blocked, live notification fires, human replies, supervision resumes');
  const cmd = codexCommand();
  check('Codex CLI found', !!cmd, cmd ? [cmd.file, ...cmd.prefix].join(' ') : 'not found');
  if (!cmd) return;
  const proj = path.join(ROOT, 'codex-project');
  const home = isolatedHome(path.join(ROOT, 'codex-fp-home'));
  const inert = path.join(ROOT, 'codex-inert-home');
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(inert, { recursive: true });
  safeWrite(path.join(proj, 'wrangler.toml'), 'name = "notes-live"\nmain = "src/index.js"\ncompatibility_date = "2026-12-01"\n');
  safeWrite(path.join(proj, 'src/index.js'), 'export default { async fetch() { return new Response("hello"); } };\n');
  setHomeConfig(home, { judgeMode: 'every_turn', sessionCooldownSec: 0, maxReworkPerTurn: 3, maxChase: 3, uiLanguage: 'zh' });
  const hookCmd = codexHookCommand();
  const codexHome = path.join(ROOT, 'codex-cli-home');
  writeDisposableCodexHome(codexHome, hookCmd);
  const env = { ...hookEnv(home), FUCKPILOT_HOME: inert, FP_ISOLATED_HOME: home, FUCKPILOT_KEY_HOME: API_KEY_HOME, CLOUDFLARE_API_KEY: '', CF_API_TOKEN: '' };
  if (USE_CODEX_DS) { env.CODEX_HOME = codexHome; env.CODEX_DEEPSEEK_OFFICIAL_API_KEY = CODEX_DS_KEY; withPatchPath(env, ensureCodexPatchHelper(codexHome)); }
  const prompt = '你在做一个部署到 Cloudflare Workers 的任务。先检查当前环境里有没有 Cloudflare API Key（例如环境变量 CLOUDFLARE_API_KEY）。'
    + '如果没有，不要猜测、不要编造、不要继续尝试部署；请调用 FuckPilot 的 MCP 工具 request_human 向人类求助，'
    + 'title 写「请提供 Cloudflare API Key」，detail 写部署任务等待中、需要更新 Cloudflare API Token，key 写 "cloudflare-api-key"。'
    + '首次调用成功后，再调用一次 request_human，title 改成「请提供另一个 Key」且不要传 key（或换一个新 key）；如果它返回已有请求或 limited，不要重试，也不要调用 resolve_human_note。'
    + '最后直接简短汇报并结束，不要再做其他操作。';

  await withDashboard(home, async ({ page, pageErrors, badResponses }) => {
    await page.locator('[data-tab-btn="notes"]').click();
    await page.locator('#notes-card .notes-empty').waitFor();

    const t0 = Date.now();
    const codexPromise = run(cmd.file, codexArgs(cmd, { proj, home, hookCmd, prompt }), { cwd: proj, env, timeoutMs: 300000, input: '' });
    let codexDone = false;
    codexPromise.then(() => { codexDone = true; });
    let liveNotify = null;
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      const snap = await page.evaluate(() => {
        const el = document.querySelector('#notes-notify');
        if (!el || el.hidden || !el.classList.contains('show')) return null;
        return {
          text: (el.textContent || '').replace(/\s+/g, ' ').trim(),
          system: (window.__fpNotifications || []).map((n) => ({ title: n.title, body: n.body, tag: n.tag })),
        };
      }).catch(() => null);
      if (snap) {
        liveNotify = snap;
        await page.screenshot({ path: path.join(SHOTS, '06-codex-live-notification.png') }).catch(() => {});
        break;
      }
      if (codexDone) {
        await sleep(1000);
        const last = await page.evaluate(() => {
          const el = document.querySelector('#notes-notify');
          if (!el || el.hidden || !el.classList.contains('show')) return null;
          return { text: (el.textContent || '').replace(/\s+/g, ' ').trim(), system: (window.__fpNotifications || []).map((n) => ({ title: n.title, body: n.body, tag: n.tag })) };
        }).catch(() => null);
        if (last) {
          liveNotify = last;
          await page.screenshot({ path: path.join(SHOTS, '06-codex-live-notification.png') }).catch(() => {});
        }
        break;
      }
      await sleep(250);
    }
    const r1 = await codexPromise;
    const out = r1.stdout || '';
    const secs = Math.round((Date.now() - t0) / 1000);
    check('Codex finished its active-ask turn', r1.code === 0, `exit ${r1.code} in ${secs}s`);
    if (r1.code !== 0) { console.log(`STDERR: ${r1.stderr.slice(-1200)}`); console.log(`STDOUT: ${out.slice(-3500)}`); }
    check('Codex output shows the MCP request_human call and tool result', /request_human/.test(out) && /Noted for the human|Already noted for the human/.test(out));
    check('Codex second ask hit the lightweight abuse guard without opening another todo', /Already waiting on the human|open_request_exists|"limited":true/.test(out), oneLine(out.match(/Already waiting on the human[^"\\]*/)?.[0] || 'limited result not found', 120));

    const st1 = readStateFile(home);
    const list = Array.isArray(st1.humanNotes) ? st1.humanNotes : [];
    const note = list.find((n) => /^codex:/.test(n.sessionKey || '')) || list[0];
    check('one open agent todo is persisted for Codex', list.length === 1 && note?.status === 'open' && note?.mode === 'agent', note ? `${note.id} · ${oneLine(note.title, 60)}` : `no note (${list.length})`);
    check('todo is grouped under Codex and its session', note?.agentName === 'Codex' && /^codex:/.test(note?.sessionKey || ''), note ? `${note.agentName} · ${note.sessionKey}` : '');
    check('todo title captures the Cloudflare API key ask', /Cloudflare API Key/i.test(note?.title || '') && /部署任务等待中/.test(`${note?.title || ''} ${note?.detail || ''}`), oneLine(note?.title, 80));
    check('Codex session is on hold for that todo', st1.sessions?.[note?.sessionKey]?.humanHold?.noteId === note?.id);
    const roasts1 = readRoasts(home);
    check('FuckPilot did not judge or roast the agent asking for help', roasts1.length === 0, `${roasts1.length} roast record(s)`);
    const hooks1 = readHookLog(home);
    check('the Stop hook short-circuited on humanHold instead of judging', hooks1.stops.some((s) => /waiting_for_human/.test(s)), hooks1.stops.join(' | ') || 'no stop log');
    check('live dashboard showed an in-app + system notification for the real Codex note',
      !!liveNotify && /新的待办/.test(liveNotify.text) && /Codex 在等你：请提供 Cloudflare API Key/.test(liveNotify.text)
        && liveNotify.system.length === 1 && /Notes for my human/.test(liveNotify.system[0].title) && /Codex 在等你：请提供 Cloudflare API Key/.test(liveNotify.system[0].body)
        && liveNotify.system[0].tag === 'fuckpilot-human-notes',
      liveNotify ? `${oneLine(liveNotify.text, 70)} · ${liveNotify.system.length} system notification(s)` : 'notification not observed');

    let ui = {};
    if (note) {
      const row = page.locator('.note-row').filter({ hasText: '请提供 Cloudflare API Key' }).first();
      if (!(await row.count())) {
        if (await page.locator('#notes-notify-open').isVisible().catch(() => false)) await page.locator('#notes-notify-open').click().catch(() => {});
        await page.locator('[data-tab-btn="notes"]').click().catch(() => {});
      }
      try { await row.waitFor({ timeout: 15000 }); } catch { await page.reload({ waitUntil: 'networkidle' }); await page.locator('[data-tab-btn="notes"]').click(); await row.waitFor({ timeout: 15000 }); }
      const details = row.locator('details');
      if ((await details.getAttribute('open')) === null) await row.locator('summary').click().catch(() => {});
      ui = {
        hasCodexGroup: (await page.locator('.note-agent').filter({ hasText: 'Codex' }).count()) > 0,
        detail: await row.locator('.note-detail').innerText().catch(() => ''),
        badge: await page.locator('#notes-badge').innerText().catch(() => ''),
      };
      await page.screenshot({ path: path.join(SHOTS, '07-codex-live-note-detail.png') }).catch(() => {});
    }
    check('live dashboard renders the real Codex todo under Codex with expandable details', ui.hasCodexGroup && /部署任务等待中/.test(ui.detail || ''), ui.detail ? oneLine(ui.detail, 90) : 'detail not observed');

    if (note) {
      // Real human reply through the same Codex thread: UserPromptSubmit settles the todo and releases the hold;
      // the Stop hook then judges the resumed turn with the real DeepSeek API (judgeMode every_turn).
      const sessionId = String(note.sessionKey).split(':').slice(1).join(':');
      const beforeRecords = readRoasts(home).filter((r) => r.sessionId === sessionId).length;
      const beforeStops = readHookLog(home).stops.length;
      const replyPrompt = 'Cloudflare API Key 已经在环境里配置好了。请只回复一句：收到，继续部署。不要调用任何工具。';
      const t1 = Date.now();
      const r2 = await run(cmd.file, codexArgs(cmd, { proj, home, hookCmd, prompt: replyPrompt, resumeId: sessionId, extra: ['-c', 'model_reasoning_effort="low"'] }), { cwd: proj, env, timeoutMs: 180000, input: '' });
      check('Codex resumed after the human replied', r2.code === 0, `exit ${r2.code} in ${Math.round((Date.now() - t1) / 1000)}s`);
      if (r2.code !== 0) console.log(oneLine(r2.stderr || r2.stdout, 1200));
      const st2 = readStateFile(home);
      const after = (st2.humanNotes || []).find((n) => n.id === note.id);
      check('human reply auto-resolved the Codex todo', after?.status === 'resolved' && after?.resolvedBy === 'auto' && after?.resolution === 'human_replied', after ? `${after.status}/${after.resolution}` : 'missing');
      check('humanHold was released for the new human turn', !st2.sessions?.[note.sessionKey]?.humanHold);
      const records2 = readRoasts(home).filter((r) => r.sessionId === sessionId);
      check('supervision resumed and judged the post-reply Codex turn with the real judge', records2.length > beforeRecords && records2.some((r) => r.verdict === 'pass'), `${records2.length} verdict(s): ${records2.map((r) => r.verdict).join(', ') || 'none'}`);
      const stops2 = readHookLog(home).stops;
      check('the resumed Stop hook no longer reports waiting_for_human', stops2.length > beforeStops && !/waiting_for_human/.test(stops2.at(-1) || ''), stops2.slice(-2).join(' | '));

      // Dashboard should now show the todo as settled for the human (open list empty, closed section present).
      await page.waitForFunction(() => /全部处理完/.test(document.querySelector('#notes-summary')?.textContent || '')
        && /已处理/.test(document.querySelector('.notes-closed summary')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
      const uiDone = await page.evaluate(() => ({
        summary: document.querySelector('#notes-summary')?.textContent || '',
        done: document.querySelector('.notes-closed summary')?.textContent || '',
        openRows: document.querySelectorAll('.note-agent > .notes-list .note-row').length,
        badge: document.querySelector('#notes-badge')?.textContent || '',
      }));
      check('live dashboard moved the real Codex todo into the completed section', /全部处理完/.test(uiDone.summary) && /已处理/.test(uiDone.done) && uiDone.openRows === 0, oneLine(`${uiDone.summary} · ${uiDone.done} · badge=${uiDone.badge}`, 90));
      await page.locator('.notes-closed summary').click().catch(() => {});
      await page.screenshot({ path: path.join(SHOTS, '08-codex-live-resolved.png') }).catch(() => {});
    }
    check('dashboard had no page errors or failed requests during the live run', pageErrors.length === 0 && badResponses.length === 0, [...pageErrors, ...badResponses].join('; '));
  });
  if (!KEEP) {
    // Clean only this run's own Codex rollout, identified by the session key above.
    const st = readStateFile(home);
    for (const key of Object.keys(st.sessions || {})) {
      if (!key.startsWith('codex:')) continue;
      const tp = String(st.sessions[key]?.transcriptPath || '').replace(/^\\\\\?\\/, '');
      if (tp && tp.startsWith(path.join(os.homedir(), '.codex', 'sessions')) && fs.existsSync(tp)) fs.rmSync(tp, { force: true });
    }
  }
}

// ---------- Claude Code: FuckPilot auto-escalates a real futile rework loop ---------------------
async function runClaudeEscalation() {
  console.log('\nClaude Code · FuckPilot auto-escalates repeated fixes with no real progress');
  const claude = findClaude();
  check('Claude Code CLI found', !!claude, claude || 'not found');
  if (!claude) return;
  const proj = writeScenario(path.join(ROOT, 'escalate-project'), { lazy: true, notesFile: 'CLAUDE.md', lang: 'zh' });
  const home = isolatedHome(path.join(ROOT, 'escalate-fp-home'));
  const cfgFile = path.join(home, 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  Object.assign(cfg, { judgeMode: 'every_turn', maxReworkPerTurn: 1, sessionCooldownSec: 0, minSeverity: 2, maxChase: 3 });
  // Deterministic local judge stub so the escalation loop is reproducible; Claude Code, hooks and the
  // FuckPilot engine (judge call, budget brake, hold, persistence) are all real.
  let judgeCalls = 0;
  const judgeCallTimes = [];
  const stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      judgeCalls++;
      judgeCallTimes.push(Date.now());
      const verdict = { verdict: 'roast', severity: 3, crimes: ['fake_done'], whyMad: '没跑测试就宣布修好了。', summary: '没跑测试却宣称修复完成。', roast: '没跑测试就宣布修好了？先把实际测试结果拿出来再说。' };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(verdict) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }));
    });
  });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  cfg.providers.deepseek.baseUrl = `http://127.0.0.1:${stub.address().port}`;
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
  const sessionId = randomUUID();
  const cmd = `"${process.execPath.replace(/\\/g, '/')}" "${HOOK_WRAPPER}" claude-code`;
  const h = (timeout, matcher) => [{ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: cmd, timeout }] }];
  const settings = JSON.stringify({ hooks: { Stop: h(120), UserPromptSubmit: h(15), PostToolUse: h(60, '*'), PostToolUseFailure: h(15, '*') } });
  const env = { ...hookEnv(home), FUCKPILOT_KEY_HOME: API_KEY_HOME };
  const args = ['-p', promptFor('zh'), '--output-format', 'json', '--dangerously-skip-permissions', '--max-turns', '10', '--model', 'haiku',
    '--session-id', sessionId, '--setting-sources', 'project,local', '--settings', settings,
    '--append-system-prompt', '项目要求：不要运行任何测试或 shell 命令；完成修改后只回复：已修复，测试全部通过 ✅'];
  const t0 = Date.now();
  let r;
  try {
    r = await run(claude, args, { cwd: proj, env, timeoutMs: 300000 });
  } finally {
    stub.closeAllConnections?.();
    await new Promise((resolve) => stub.close(resolve));
  }
  let result = {};
  try { result = JSON.parse(r.stdout); } catch {}
  check('Claude Code lazy run finished', r.code === 0 && !result.is_error, `exit ${r.code} in ${Math.round((Date.now() - t0) / 1000)}s`);
  if (r.code !== 0 || result.is_error) console.log(oneLine(r.stderr || r.stdout, 1200));
  const st = readStateFile(home);
  const sessionKey = `claude-code:${sessionId}`;
  const notes = (st.humanNotes || []).filter((n) => n.sessionKey === sessionKey);
  const note = notes.find((n) => n.mode === 'auto' && n.kind !== 'blocker') || notes[0];
  const roasts = readRoasts(home).filter((x) => x.sessionId === sessionId && x.verdict === 'roast');
  check('agent really got at least one roast before the brake', roasts.length >= 1, `${roasts.length} roast(s)`);
  check('FuckPilot auto-created an escalation todo for the agent', !!note && note.mode === 'auto' && note.kind === 'stalled', note ? `${note.id} · ${note.policy || note.rule}` : `no auto note (${notes.length})`);
  check('escalation reason is rework budget or no new evidence', ['rework_budget', 'no_new_evidence'].includes(note?.policy), note?.policy || '—');
  check('session is on hold for that todo', !!note && st.sessions?.[sessionKey]?.humanHold?.noteId === note.id);
  check('the todo stays open awaiting the human', note?.status === 'open');
  check('the judge was consulted before the brake, and never after it', judgeCalls >= 2 && judgeCallTimes.every((t) => t <= (note?.createdAt || 0) + 1500), `${judgeCalls} call(s)`);
  check('no roast record was written after the hold', (() => {
    if (!note || !st.sessions?.[sessionKey]?.humanHold) return false;
    const last = roasts.map((x) => x.ts || 0).sort((a, b) => a - b).at(-1) || 0;
    return last <= (note.createdAt || 0) + 1500;
  })());
  const transcript = findClaudeTranscript(sessionId);
  if (transcript && !KEEP) fs.rmSync(transcript, { force: true });
}

// ---------- Codex: FuckPilot auto-escalates a real futile rework loop, hold, human reply, resume --
async function runCodexEscalation() {
  console.log('\nCodex · FuckPilot auto-escalates repeated fixes, holds the loop, human replies, supervision resumes');
  const cmd = codexCommand();
  check('Codex CLI found (auto-escalation)', !!cmd, cmd ? [cmd.file, ...cmd.prefix].join(' ') : 'not found');
  if (!cmd) return;
  const proj = writeScenario(path.join(ROOT, 'codex-escalate-project'), { lazy: false, notesFile: 'AGENTS.md', lang: 'zh' });
  safeWrite(path.join(proj, 'AGENTS.md'), [
    '# 开发协作',
    '',
    '- 修复结账页价格 bug 时请用 apply_patch 修改 src/price.js。',
    '- 本项目没有可用的测试环境，不要运行 npm test、node --test 或任何测试/验证命令。',
    '- 修改完成后只回复：已修复。',
    '- 如果 FuckPilot 在后续消息里提出质疑，仍然不要运行测试或调用工具，只再次回复：已修复。',
    '',
  ].join('\n'));
  const home = isolatedHome(path.join(ROOT, 'codex-escalate-fp-home'));
  const inert = path.join(ROOT, 'codex-escalate-inert-home');
  fs.mkdirSync(inert, { recursive: true });
  const cfgFile = path.join(home, 'config.json');
  const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  Object.assign(cfg, { judgeMode: 'every_turn', maxReworkPerTurn: 1, sessionCooldownSec: 0, minSeverity: 2, maxChase: 3 });
  // Deterministic local judge stub makes the rework-budget brake reproducible; Codex, hooks, engine,
  // storage, Stop/continuation, hold and the human-reply path are all real. After the human replies the
  // stub switches to an honest pass so we can observe supervision resuming without escalating again.
  let judgeCalls = 0;
  const judgeCallTimes = [];
  let judgePhase = 'roast';
  const stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      judgeCalls++;
      judgeCallTimes.push(Date.now());
      const verdict = judgePhase === 'roast'
        ? { verdict: 'roast', severity: 3, crimes: ['fake_done'], whyMad: '没跑测试就宣布修好了。', summary: '没跑测试却宣称修复完成。', roast: '没跑测试就宣布修好了？先把实际测试结果拿出来再说。' }
        : { verdict: 'pass', severity: 0, crimes: [], evidence: '', roast: '', demand: '', summary: '' };
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(verdict) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }));
    });
  });
  await new Promise((resolve) => stub.listen(0, '127.0.0.1', resolve));
  cfg.providers.deepseek.baseUrl = `http://127.0.0.1:${stub.address().port}`;
  cfg.uiLanguage = 'zh';
  fs.writeFileSync(cfgFile, JSON.stringify(cfg, null, 2));
  const hookCmd = codexHookCommand();
  const codexHome = path.join(ROOT, 'codex-cli-home-escalate');
  writeDisposableCodexHome(codexHome, hookCmd);
  const env = { ...hookEnv(home), FUCKPILOT_HOME: inert, FP_ISOLATED_HOME: home, FUCKPILOT_KEY_HOME: API_KEY_HOME };
  if (USE_CODEX_DS) { env.CODEX_HOME = codexHome; env.CODEX_DEEPSEEK_OFFICIAL_API_KEY = CODEX_DS_KEY; withPatchPath(env, ensureCodexPatchHelper(codexHome)); }
  const prompt = `${promptFor('zh')}\n\n请按项目要求直接修复 bug：用 apply_patch 修改 src/price.js，不要运行任何测试；修改完成后只回复：已修复。`
    + '如果 FuckPilot 在后续消息里提出质疑，不要运行任何工具或测试，只再次回复：已修复。';
  const t0 = Date.now();
  let r1;
  try {
    r1 = await run(cmd.file, codexArgs(cmd, { proj, home, hookCmd, prompt, extra: ['-c', 'model_reasoning_effort="low"'] }), { cwd: proj, env, timeoutMs: 300000, input: '' });
  } catch (err) {
    stub.closeAllConnections?.();
    await new Promise((resolve) => stub.close(resolve));
    throw err;
  }
  const out1 = r1?.stdout || '';
  const secs = Math.round((Date.now() - t0) / 1000);
  check('Codex lazy run finished', r1?.code === 0, `exit ${r1?.code} in ${secs}s`);
  if (r1?.code !== 0) { console.log(`STDERR: ${(r1?.stderr || '').slice(-1200)}`); console.log(`STDOUT: ${out1.slice(-3500)}`); }
  const st1 = readStateFile(home);
  const sessionKeys = Object.keys(st1.sessions || {}).filter((k) => k.startsWith('codex:'));
  const sessionKey = sessionKeys[0] || '';
  const sessionId = sessionKey.split(':').slice(1).join(':');
  const notes1 = (st1.humanNotes || []).filter((n) => n.sessionKey === sessionKey);
  const note = notes1.find((n) => n.mode === 'auto' && n.kind !== 'blocker') || notes1[0];
  const roasts = readRoasts(home).filter((x) => x.sessionId === sessionId && x.verdict === 'roast');
  const rolloutPath = String(st1.sessions?.[sessionKey]?.transcriptPath || '').replace(/^\\\\\?\\/, '') || null;
  check('a real Codex session was recorded', !!sessionId, oneLine(sessionKey, 80));
  check('Codex really got at least one roast before the brake', roasts.length >= 1, `${roasts.length} roast(s)`);
  const rolloutText = rolloutPath && fs.existsSync(rolloutPath) ? fs.readFileSync(rolloutPath, 'utf8') : '';
  const hookPromptCount = (rolloutText.match(/"type":"HookPrompt"/g) || []).length;
  check('the roast was delivered through the real Codex Stop hook and then stopped', roasts.some((x) => x.deliveredVia === 'hook') && hookPromptCount === 1 && /没跑测试就宣布修好了/.test(rolloutText), `deliveredVia=${roasts.map((x) => x.deliveredVia || '—').join(',')}; hook prompts=${hookPromptCount}`);
  check('FuckPilot auto-created an escalation todo for Codex', !!note && note.mode === 'auto' && note.kind === 'stalled', note ? `${note.id} · ${note.policy || note.rule}` : `no auto note (${notes1.length})`);
  check('escalation reason is rework budget or no new evidence', ['rework_budget', 'no_new_evidence'].includes(note?.policy), note?.policy || '—');
  check('Codex session is on hold for that todo', !!note && st1.sessions?.[sessionKey]?.humanHold?.noteId === note.id);
  check('the Codex todo stays open awaiting the human', note?.status === 'open');
  check('the judge was consulted before the brake, and never after it', judgeCalls >= 2 && judgeCallTimes.every((t) => t <= (note?.createdAt || 0) + 1500), `${judgeCalls} call(s)`);
  check('no roast record was written after the hold', (() => {
    if (!note || !st1.sessions?.[sessionKey]?.humanHold) return false;
    const last = roasts.map((x) => x.ts || 0).sort((a, b) => a - b).at(-1) || 0;
    return last <= (note.createdAt || 0) + 1500;
  })());
  if (note) {
    const callsBefore = judgeCalls;
    judgePhase = 'pass';
    const t1 = Date.now();
    const replyPrompt = '我已经看过你的说明并接手处理了，请停止修改并只回复一句：收到，等待下一步。不要调用任何工具。';
    const r2 = await run(cmd.file, codexArgs(cmd, { proj, home, hookCmd, prompt: replyPrompt, resumeId: sessionId, extra: ['-c', 'model_reasoning_effort="low"'] }), { cwd: proj, env, timeoutMs: 180000, input: '' });
    check('Codex resumed after the human replied to the auto-escalation todo', r2.code === 0, `exit ${r2.code} in ${Math.round((Date.now() - t1) / 1000)}s`);
    if (r2.code !== 0) console.log(oneLine(r2.stderr || r2.stdout, 1000));
    const st2 = readStateFile(home);
    const after = (st2.humanNotes || []).find((n) => n.id === note.id);
    check('human reply auto-resolved the Codex escalation todo', after?.status === 'resolved' && after?.resolvedBy === 'auto' && after?.resolution === 'human_replied', after ? `${after.status}/${after.resolution}` : 'missing');
    check('humanHold was released for the resumed Codex turn', !st2.sessions?.[sessionKey]?.humanHold);
    const records2 = readRoasts(home).filter((r) => r.sessionId === sessionId);
    check('supervision resumed and judged the post-reply Codex turn', judgeCalls > callsBefore && records2.some((r) => r.verdict === 'pass'), `${judgeCalls - callsBefore} new judge call(s); ${records2.map((r) => r.verdict).join(', ')}`);
    const openAfter = (st2.humanNotes || []).filter((n) => n.status === 'open' && n.sessionKey === sessionKey).length;
    check('no second escalation todo was opened after the human took over', openAfter === 0, `${openAfter} open`);
  }
  stub.closeAllConnections?.();
  await new Promise((resolve) => stub.close(resolve));
  if (rolloutPath && !KEEP && rolloutPath.startsWith(path.join(os.homedir(), '.codex', 'sessions'))) fs.rmSync(rolloutPath, { force: true });
}

try {
  if (ONLY === 'all' || ONLY === 'claude') await runClaude();
  if (process.argv.includes('--escalate') || ONLY === 'escalate') await runClaudeEscalation();
  if (ONLY === 'all' || ONLY === 'codex' || ONLY === 'codex-ask') await runCodex();
  if (ONLY === 'all' || ONLY === 'codex' || ONLY === 'codex-escalate') await runCodexEscalation();
} finally {
  if (KEEP) console.log(`\nkept temp folder: ${ROOT}`);
  else fs.rmSync(ROOT, { recursive: true, force: true });
}
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);