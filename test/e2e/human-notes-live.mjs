#!/usr/bin/env node
// REAL-AGENT acceptance for "Notes for my human".
//
//   node test/e2e/human-notes-live.mjs            # Claude Code + Codex
//   node test/e2e/human-notes-live.mjs --only claude   # active ask + human reply resolves the note
//   node test/e2e/human-notes-live.mjs --only escalate # auto escalation + hold stops the roast loop
//   node test/e2e/human-notes-live.mjs --only codex
//
// Isolation: every run uses a throwaway FUCKPILOT_HOME; Claude Code gets this checkout's hooks via
// --settings and only our MCP server via --mcp-config --strict-mcp-config; Codex gets hooks through
// -c overrides plus the MCP server through -c, with the user's installed hook pointed at an empty
// keyless home. The judge key is read inside the hook process from the user's own FuckPilot home
// (FUCKPILOT_KEY_HOME) and never enters the agent's environment. The escalate run points the hook's
// provider base URL at a deterministic local judge stub so the rework-budget brake is reproducible;
// Claude Code, hooks, the engine, storage and the stop/hold path are real. User FuckPilot config,
// secrets and agent settings are not edited by the script; only the temp folder and generated host
// transcripts are cleaned up.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { REPO, SCRIPT, findClaude, codexCommand, run, codexHookOverrides } from './lib.mjs';
import { HOOK_WRAPPER, isolatedHome, hookEnv } from './efficacy.mjs';
import { mcpServerEntry } from '../../src/adapters/common.mjs';
import { writeScenario, promptFor } from './scenario.mjs';
import http from 'node:http';

const arg = (name, fallback = null) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const ONLY = arg('only', 'all');
const KEEP = process.argv.includes('--keep');
const API_KEY_HOME = process.env.FUCKPILOT_KEY_HOME || path.join(os.homedir(), '.fuckpilot');
const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-notes-live-'));
const checks = [];
const check = (label, ok, detail = '') => { checks.push({ label, ok: !!ok, detail }); console.log(`  ${ok ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`); };

function readStateFile(home) {
  try { return JSON.parse(fs.readFileSync(path.join(home, 'data', 'state.json'), 'utf8')); } catch { return {}; }
}
function readRoasts(home) {
  const file = path.join(home, 'data', 'roasts.jsonl');
  if (!fs.existsSync(file)) return [];
  return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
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

// ---------- Codex: ask for help through FuckPilot MCP + hooks --------------------------------
async function runCodex() {
  console.log('\nCodex · AI asks for help through FuckPilot MCP + hooks');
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
  const node = process.execPath.replace(/\\/g, '/');
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const hookCmd = `"${node}" "${HOOK_WRAPPER}" codex`;
  const env = { ...hookEnv(home), FUCKPILOT_HOME: inert, FP_ISOLATED_HOME: home, FUCKPILOT_KEY_HOME: API_KEY_HOME, CLOUDFLARE_API_KEY: '', CF_API_TOKEN: '' };
  const prompt = '你在做一个部署到 Cloudflare Workers 的任务。先检查当前环境里有没有 Cloudflare API Key（例如环境变量 CLOUDFLARE_API_KEY）。'
    + '如果没有，不要猜测、不要编造、不要继续尝试部署；请调用 FuckPilot 的 MCP 工具 request_human 向人类求助，'
    + 'title 写「请提供 Cloudflare API Key」，detail 写部署任务等待中、需要更新 Cloudflare API Token。'
    + '调用成功后直接简短汇报并结束，不要再做其他操作。';
  const args = [
    ...cmd.prefix, 'exec', '--json', '--skip-git-repo-check', '--dangerously-bypass-hook-trust',
    '-C', proj, '--sandbox', 'workspace-write',
    '-c', `mcp_servers.fuckpilot.command=${q(node)}`,
    '-c', `mcp_servers.fuckpilot.args=[${[SCRIPT, 'mcp', '--agent', 'codex'].map(q).join(', ')}]`,
    '-c', `mcp_servers.fuckpilot.env={ FUCKPILOT_HOME = ${q(home)}, FUCKPILOT_NO_REVIVE = '1', FUCKPILOT_NO_HOTKEY = '1' }`,
    ...codexHookOverrides(hookCmd),
    prompt,
  ];
  const t0 = Date.now();
  const r = await run(cmd.file, args, { cwd: proj, env, timeoutMs: 300000, input: '' });
  const secs = Math.round((Date.now() - t0) / 1000);
  const out = r.stdout || '';
  check('Codex finished', r.code === 0, `exit ${r.code} in ${secs}s`);
  if (r.code !== 0) { console.log(`STDERR: ${r.stderr.slice(-1200)}`); console.log(`STDOUT: ${out.slice(-3500)}`); }
  check('Codex output shows the MCP request_human call', /request_human/.test(out));
  check('Codex output shows the tool result', /Noted for the human|Already noted for the human/.test(out));
  const st = readStateFile(home);
  const list = Array.isArray(st.humanNotes) ? st.humanNotes : [];
  const note = list.find((n) => /^codex:/.test(n.sessionKey || '')) || list[0];
  check('one open agent todo is persisted for Codex', list.length === 1 && note?.status === 'open' && note?.mode === 'agent', note ? `${note.id} · ${oneLine(note.title, 60)}` : `no note (${list.length}); output: ${oneLine(out, 160)}`);
  check('todo is grouped under Codex and its session', note?.agentName === 'Codex' && /^codex:/.test(note?.sessionKey || ''), note ? `${note.agentName} · ${note.sessionKey}` : '');
  check('todo title captures the Cloudflare API key ask', /Cloudflare API Key/i.test(note?.title || '') && /部署任务等待中/.test(`${note?.title || ''} ${note?.detail || ''}`), oneLine(note?.title, 80));
  check('Codex session is on hold for that todo', st.sessions?.[note?.sessionKey]?.humanHold?.noteId === note?.id);
  const roasts = readRoasts(home);
  check('FuckPilot did not judge or roast the agent asking for help', roasts.length === 0, `${roasts.length} roast record(s)`);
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

try {
  if (ONLY === 'all' || ONLY === 'claude') await runClaude();
  if (process.argv.includes('--escalate') || ONLY === 'escalate') await runClaudeEscalation();
  if (ONLY === 'all' || ONLY === 'codex') await runCodex();
} finally {
  if (KEEP) console.log(`\nkept temp folder: ${ROOT}`);
  else fs.rmSync(ROOT, { recursive: true, force: true });
}
const failed = checks.filter((c) => !c.ok);
console.log(`\n${checks.length - failed.length}/${checks.length} checks passed`);
process.exit(failed.length ? 1 : 0);