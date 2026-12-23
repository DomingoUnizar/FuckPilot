// Usability product guarantees:
// 1) out-of-the-box quick setup applies a verified preset, wires agents and proves readiness;
// 2) one-click repair fixes injected faults, verifies the result, and can roll back byte-for-byte;
// 3) model recommendation only shows real prices, measured latency and real eval evidence;
// 4) the daemon exposes all three flows through authenticated, secret-free API routes.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate } from './helpers.mjs';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const env = isolate('usability');
process.env.FUCKPILOT_CODEX_PROGRAM = path.join(repoRoot, 'test', 'fake-codex.mjs'); // a Codex that answers, as on the user's computer
for (const k of ['CODEX_DEEPSEEK_OFFICIAL_API_KEY', 'DEEPSEEK_OFFICIAL_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'OPENROUTER_API_KEY', 'FUCKPILOT_CUSTOM_API_KEY', 'FUCKPILOT_HOOK_SCRIPT', 'FUCKPILOT_ORCA_BIN']) {
  delete process.env[k];
}

const { planRepairs, applyRepairs, rollbackRepair, listRepairJournals } = await import('../../src/repair.mjs');
const { applyQuickSetup, QUICK_SETUP_PRESET } = await import('../../src/setup.mjs');
const { rankModelCandidates, recommendModels, publicRecommendation, judgeHistoryIndex } = await import('../../src/model-recommend.mjs');
const { MODEL_EVIDENCE, modelEvidenceFor, summarizeEvidence } = await import('../../src/model-evidence.mjs');
const { modelPriceInfo, sanitizePricing } = await import('../../src/pricing.mjs');
const { saveConfig, loadConfig, saveProviderApiKey, getProviderApiKey, DEFAULT_CONFIG } = await import('../../src/config.mjs');
const { invalidateAdapterCache } = await import('../../src/adapters/index.mjs');
const { startServer } = await import('../../src/daemon/server.mjs');

const KEYS = ['CODEX_DEEPSEEK_OFFICIAL_API_KEY', 'DEEPSEEK_OFFICIAL_API_KEY', 'OPENAI_API_KEY', 'ANTHROPIC_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'OPENROUTER_API_KEY', 'FUCKPILOT_CUSTOM_API_KEY', 'FUCKPILOT_HOOK_SCRIPT'];

function wipe() {
  for (const d of [env.fp, env.claude, env.codex, env.gemini, env.cursor]) {
    fs.rmSync(d, { recursive: true, force: true });
    fs.mkdirSync(d, { recursive: true });
  }
  for (const k of KEYS) delete process.env[k];
  delete process.env.FUCKPILOT_HOOK_SCRIPT;
  invalidateAdapterCache();
}

function writeStubScript() {
  const p = path.join(env.fp, 'app', 'bin', 'fuckpilot.mjs');
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, '// stub installed script\n');
  return p;
}

function runCli(args, extraEnv = {}) {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join(repoRoot, 'bin', 'fuckpilot.mjs'), ...args], {
      env: {
        ...process.env,
        FUCKPILOT_HOME: env.fp,
        CLAUDE_CONFIG_DIR: env.claude,
        CODEX_HOME: env.codex,
        FUCKPILOT_GEMINI_DIR: env.gemini,
        FUCKPILOT_CURSOR_DIR: env.cursor,
        FUCKPILOT_NO_HOTKEY: '1',
        FUCKPILOT_NO_REVIVE: '1',
        ...extraEnv,
      },
      timeout: 30000,
    }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout: String(stdout), stderr: String(stderr) }));
  });
}

async function freePort() {
  const s = http.createServer();
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const port = s.address().port;
  await new Promise((r) => s.close(r));
  return port;
}

async function fakeDeepSeek({ models = ['deepseek-flash'], chatOk = true } = {}) {
  const requests = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      requests.push({ url: req.url, method: req.method, headers: req.headers, body });
      if (req.url.endsWith('/models')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: models.map((id) => ({ id })) }));
      } else if (req.url.endsWith('/chat/completions')) {
        if (!chatOk) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end('{"error":"bad key"}');
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id: 'chatcmpl-test', model: models[0] || 'deepseek-flash',
          choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 12, completion_tokens: 4 },
        }));
      } else {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end('{}');
      }
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, requests, close: () => new Promise((r) => srv.close(r)) };
}

test('quick setup preset: valid defaults, wires detected agents, verifies, and rolls back', async () => {
  wipe();
  writeStubScript();
  for (const k of Object.keys(QUICK_SETUP_PRESET)) {
    assert.ok(Object.hasOwn(DEFAULT_CONFIG, k), `preset key ${k} must exist in DEFAULT_CONFIG`);
  }
  // Gemini detection uses settings.json or an installed executable. CI has no host CLI.
  const geminiSettings = path.join(env.gemini, 'settings.json');
  fs.writeFileSync(geminiSettings, JSON.stringify({ fixture: 'preserve' }));
  const beforeConfig = { enabled: true, fireLevel: 5, angerMode: 'fixed', judgeMode: 'every_turn', persona: 'default', dailyBudgetUSD: 0.9 };
  saveConfig(beforeConfig);
  saveProviderApiKey('deepseek', ['sk', 'preset-keep-000000000000'].join('-'));
  const settingsFile = path.join(env.claude, 'settings.json');
  fs.writeFileSync(settingsFile, JSON.stringify({ theme: 'dark' }));
  assert.equal(fs.existsSync(path.join(env.codex, 'hooks.json')), false);
  // Pretend the daemon is already running so readiness only reflects config, wiring and key state.
  const pingSrv = http.createServer((req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); });
  await new Promise((r) => pingSrv.listen(0, '127.0.0.1', r));
  fs.writeFileSync(path.join(env.fp, 'daemon.json'), JSON.stringify({ pid: process.pid, port: pingSrv.address().port, token: 'test', startedAt: Date.now() }));

  let result;
  try {
    result = await applyQuickSetup({ locale: 'en', verifyRemote: false, ensureDaemon: false });
  } finally {
    await new Promise((r) => pingSrv.close(r));
    fs.rmSync(path.join(env.fp, 'daemon.json'), { force: true });
  }
  assert.equal(result.ok, true);
  assert.equal(result.ready, true, `expected ready, issues: ${JSON.stringify(result.verification.issues)}`);
  assert.equal(result.verification.issues.length, 0);
  const wiredIds = result.applied.wired.map((a) => a.id);
  const gemini = JSON.parse(fs.readFileSync(geminiSettings, 'utf8'));
  assert.ok(gemini.hooks.AfterAgent.length && gemini.hooks.BeforeAgent.length);
  assert.equal(gemini.fixture, 'preserve');
  for (const id of ['claude-code', 'codex', 'cursor', 'gemini-cli']) assert.ok(wiredIds.includes(id), `${id} should be wired`);
  const cfg = loadConfig();
  assert.equal(cfg.fireLevel, 4);
  assert.equal(cfg.angerMode, 'progressive');
  assert.equal(cfg.judgeMode, 'smart');
  assert.equal(cfg.privacy, 'standard');
  assert.equal(cfg.unreviewedPolicy, 'continue');
  // provider/key untouched
  assert.equal(cfg.provider, 'deepseek');
  assert.equal(getProviderApiKey('deepseek').key, ['sk', 'preset-keep-000000000000'].join('-'));
  // existing host settings preserved next to our hook
  const claudeDoc = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  assert.equal(claudeDoc.theme, 'dark');
  assert.ok(Array.isArray(claudeDoc.hooks?.Stop));
  assert.equal(result.message, `All checks passed — you are ready (wired ${wiredIds.length} new agent(s))`);

  // the agents and the user keep writing to these files: an undo takes our part out and nothing else
  const codexConfig = path.join(env.codex, 'config.toml');
  assert.match(fs.readFileSync(codexConfig, 'utf8'), /trusted_hash/);
  assert.match(fs.readFileSync(path.join(env.claude, '.claude.json'), 'utf8'), /fuckpilot/);
  fs.appendFileSync(codexConfig, "\n[projects.'/work']\ntrust_level = \"trusted\"\n");
  fs.writeFileSync(settingsFile, JSON.stringify({ ...claudeDoc, permissions: { allow: ['Bash(ls)'] } }));

  const rollback = await rollbackRepair({ journalId: result.journalId, locale: 'en', verifyRemote: false });
  assert.equal(rollback.ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), { theme: 'dark', permissions: { allow: ['Bash(ls)'] } });
  assert.equal(fs.existsSync(path.join(env.claude, '.claude.json')), false, 'it only held our MCP server');
  assert.equal(fs.existsSync(path.join(env.codex, 'hooks.json')), false);
  assert.equal(fs.readFileSync(codexConfig, 'utf8').trim(), "[projects.'/work']\ntrust_level = \"trusted\"");
  const restored = loadConfig();
  assert.deepEqual(JSON.parse(fs.readFileSync(geminiSettings, 'utf8')), { fixture: 'preserve' });
  assert.equal(restored.fireLevel, 5);
  assert.equal(restored.angerMode, 'fixed');
  assert.equal(restored.judgeMode, 'every_turn');
  assert.equal(restored.dailyBudgetUSD, 0.9);
});

test('repair: corrupt config requires confirmation, backs up, verifies, and rolls back', async () => {
  wipe();
  writeStubScript();
  const configFile = path.join(env.fp, 'config.json');
  const corrupt = '{ this is not valid json';
  fs.writeFileSync(configFile, corrupt);

  const plan = await planRepairs({ locale: 'en', verifyRemote: false });
  const reset = plan.items.find((i) => i.id === 'reset_corrupt_config');
  assert.ok(reset, 'corrupt config must produce a reset item');
  assert.equal(reset.requiresConfirm, true);
  assert.equal(reset.risk, 'caution');
  assert.equal(plan.configValid, false);
  assert.ok(reset.riskNote.length > 0);
  assert.ok(reset.impact.length > 0);

  const refused = await applyRepairs({ locale: 'en', confirm: false, verifyRemote: false });
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'confirmation_required');
  assert.ok(refused.requiresConfirm.some((i) => i.id === 'reset_corrupt_config'));
  assert.equal(fs.readFileSync(configFile, 'utf8'), corrupt, 'unconfirmed risky fix must not touch config');

  const applied = await applyRepairs({ locale: 'en', confirm: true, verifyRemote: false });
  assert.equal(applied.ok, true);
  assert.ok(applied.results.some((r) => r.id === 'reset_corrupt_config' && r.ok));
  assert.ok(applied.resolvedCount >= 1);
  assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).configVersion, DEFAULT_CONFIG.configVersion);
  assert.equal(applied.rollbackAvailable, true);
  const journals = listRepairJournals();
  assert.equal(journals[0].id, applied.journalId);
  const backupEntry = journals[0].entries.find((e) => e.kind === 'file' && e.file === path.resolve(configFile));
  assert.ok(backupEntry?.backup && fs.existsSync(backupEntry.backup), 'backup must exist for rollback');

  const rolled = await rollbackRepair({ journalId: applied.journalId, locale: 'en', verifyRemote: false });
  assert.equal(rolled.ok, true);
  assert.equal(fs.readFileSync(configFile, 'utf8'), corrupt, 'rollback restores the original bytes');
  const again = await rollbackRepair({ journalId: applied.journalId, locale: 'en', verifyRemote: false });
  assert.equal(again.ok, false);
  assert.equal(again.code, 'already_rolled_back');
});

test('repair: broken hook command is rewired, verified and undone byte-for-byte', async () => {
  wipe();
  const stub = writeStubScript();
  const settingsFile = path.join(env.claude, 'settings.json');
  const original = {
    theme: 'light',
    hooks: {
      Stop: [{
        hooks: [{
          type: 'command', timeout: 120,
          command: `node "${path.join(env.fp, 'elsewhere', 'fuckpilot.mjs').replace(/\\/g, '/')}" hook claude-code`,
        }],
      }],
    },
  };
  fs.writeFileSync(settingsFile, JSON.stringify(original, null, 2));
  saveConfig({ installedScript: stub });

  const plan = await planRepairs({ locale: 'en', verifyRemote: false });
  const item = plan.items.find((i) => i.id === 'rewire:claude-code');
  assert.ok(item, `expected rewire item in ${plan.items.map((i) => i.id)}`);
  assert.equal(item.fixable, true);
  assert.equal(item.requiresConfirm, false);
  assert.ok(item.impact.length > 0);

  const applied = await applyRepairs({ locale: 'en', ids: ['rewire:claude-code'], confirm: false, verifyRemote: false });
  assert.equal(applied.ok, true);
  assert.equal(applied.results[0].ok, true);
  const claude = applied.verification.adapters.find((a) => a.id === 'claude-code');
  assert.equal(claude.installed, true);
  assert.equal(claude.valid, true);
  assert.ok(!applied.verification.issues.some((i) => i.code === 'invalid_hook_command' && i.adapter === 'claude-code'));
  const rewritten = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  assert.ok(!JSON.stringify(rewritten).includes('elsewhere'), 'stale script path must be gone from hooks');
  assert.match(JSON.stringify(rewritten.hooks.Stop), /hook claude-code/);

  const rolled = await rollbackRepair({ journalId: applied.journalId, locale: 'en', verifyRemote: false });
  assert.equal(rolled.ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), original, 'settings restored exactly');
  assert.equal(fs.existsSync(path.join(env.claude, '.claude.json')), false, 'the MCP server the repair added is gone too');

  // somebody changed the file after the repair: the old copy would take that away again
  const second = await applyRepairs({ locale: 'en', ids: ['rewire:claude-code'], confirm: false, verifyRemote: false });
  const newer = JSON.stringify({ ...JSON.parse(fs.readFileSync(settingsFile, 'utf8')), theme: 'dark' });
  fs.writeFileSync(settingsFile, newer);
  const partly = await rollbackRepair({ journalId: second.journalId, locale: 'en', verifyRemote: false });
  assert.equal(partly.ok, false);
  assert.match(partly.message, /settings\.json was changed again since/);
  assert.equal(fs.readFileSync(settingsFile, 'utf8'), newer);
});

test('undo of a repair made by an older version does not overwrite newer settings either', async () => {
  wipe();
  const settingsFile = path.join(env.claude, 'settings.json');
  const backup = path.join(env.fp, 'old.bak');
  const journalFile = path.join(env.fp, 'repairs', 'rp_old.json');
  fs.mkdirSync(path.dirname(journalFile), { recursive: true });
  const undo = async (changedAfterwards) => {
    fs.writeFileSync(backup, '{"theme":"old"}');
    fs.writeFileSync(settingsFile, '{"theme":"now"}');
    fs.writeFileSync(journalFile, JSON.stringify({ id: 'rp_old', at: Date.now(), items: [], entries: [{ kind: 'file', file: settingsFile, existed: true, backup }], rolledBack: false }));
    const done = new Date(Date.now() - 60000);
    fs.utimesSync(journalFile, done, done);
    const written = new Date(done.getTime() + (changedAfterwards ? 30000 : -30000));
    fs.utimesSync(settingsFile, written, written);
    const result = await rollbackRepair({ journalId: 'rp_old', locale: 'en', verifyRemote: false });
    return [result.ok, JSON.parse(fs.readFileSync(settingsFile, 'utf8')).theme];
  };
  assert.deepEqual(await undo(false), [true, 'old']);
  assert.deepEqual(await undo(true), [false, 'now']);
});

test('repair: missing installed script is relinked, wired hooks rewritten, verified and undone', async () => {
  wipe();
  const stub = writeStubScript();
  const gone = path.join(env.fp, 'gone', 'fuckpilot.mjs');
  const settingsFile = path.join(env.claude, 'settings.json');
  const original = {
    theme: 'dark',
    hooks: {
      Stop: [{
        hooks: [{ type: 'command', timeout: 120, command: `node "${gone.replace(/\\/g, '/')}" hook claude-code` }],
      }],
    },
  };
  fs.writeFileSync(settingsFile, JSON.stringify(original, null, 2));
  saveConfig({ installedScript: gone });

  const plan = await planRepairs({ locale: 'en', verifyRemote: false });
  const relink = plan.items.find((i) => i.id === 'relink_installed_script');
  assert.ok(relink, `expected relink item in ${plan.items.map((i) => i.id)}`);
  assert.equal(relink.fixable, true);
  assert.equal(relink.requiresConfirm, false);

  const applied = await applyRepairs({ locale: 'en', ids: ['relink_installed_script'], confirm: false, verifyRemote: false });
  assert.equal(applied.ok, true);
  assert.equal(loadConfig().installedScript, stub);
  const claude = applied.verification.adapters.find((a) => a.id === 'claude-code');
  assert.equal(claude.valid, true);
  assert.ok(!applied.verification.issues.some((i) => i.code === 'missing_installed_script'));
  assert.ok(!JSON.stringify(JSON.parse(fs.readFileSync(settingsFile, 'utf8'))).includes('gone'), 'hooks point to the existing script');

  const rolled = await rollbackRepair({ journalId: applied.journalId, locale: 'en', verifyRemote: false });
  assert.equal(rolled.ok, true);
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), original, 'settings restored exactly');
  assert.equal(loadConfig().installedScript, gone);
});

test('repair: adopts a detected environment key only after confirmation and rollback clears it', async () => {
  wipe();
  writeStubScript();
  const fake = await fakeDeepSeek();
  try {
    saveConfig({ providers: { deepseek: { baseUrl: fake.url, model: 'deepseek-flash' } } });
    process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY = ['sk', 'detected-key-1234567890abcdef'].join('-');
    const plan = await planRepairs({ locale: 'en', verifyRemote: false });
    const adopt = plan.items.find((i) => i.id === 'adopt_key:deepseek');
    assert.ok(adopt, 'missing_api_key with a detectable env key must offer adoption');
    assert.equal(adopt.requiresConfirm, true);
    assert.match(adopt.detail, /CODEX_DEEPSEEK_OFFICIAL_API_KEY/);
    assert.ok(!JSON.stringify(plan).includes(['sk', 'detected-key-1234567890abcdef'].join('-')), 'plan must never include the key');

    const refused = await applyRepairs({ locale: 'en', ids: [adopt.id], confirm: false, verifyRemote: false });
    assert.equal(refused.code, 'confirmation_required');
    assert.equal(getProviderApiKey('deepseek').key, '', 'detected env key is not active until adopted');
    const secretsFile = path.join(env.fp, 'secrets.json');
    assert.equal(fs.existsSync(secretsFile), false, 'nothing stored before confirmation');

    const applied = await applyRepairs({ locale: 'en', ids: [adopt.id], confirm: true, verifyRemote: false });
    assert.equal(applied.ok, true);
    assert.equal(applied.results.find((r) => r.id === adopt.id)?.ok, true);
    assert.equal(getProviderApiKey('deepseek').source, 'fuckpilot');
    assert.equal(JSON.parse(fs.readFileSync(secretsFile, 'utf8')).providerApiKeys.deepseek, ['sk', 'detected-key-1234567890abcdef'].join('-'));
    assert.ok(!applied.verification.issues.some((i) => i.code === 'missing_api_key'));
    assert.ok(fake.requests.some((r) => r.url.endsWith('/chat/completions')), 'key must be verified with a real probe');

    const rolled = await rollbackRepair({ journalId: applied.journalId, locale: 'en', verifyRemote: false });
    assert.equal(rolled.ok, true);
    assert.equal(JSON.parse(fs.readFileSync(secretsFile, 'utf8')).providerApiKeys?.deepseek, undefined);
    assert.equal(getProviderApiKey('deepseek').key, '');
    assert.equal(process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY, ['sk', 'detected-key-1234567890abcdef'].join('-'), 'rollback leaves the environment untouched');
    const replanned = await planRepairs({ locale: 'en', verifyRemote: false });
    assert.ok(replanned.items.some((i) => i.id === 'adopt_key:deepseek'), 'the detected key is offered again after undo');
    const journals = listRepairJournals();
    assert.ok(!JSON.stringify(journals).includes(['sk', 'detected-key-1234567890abcdef'].join('-')), 'journals must not persist secrets');
  } finally {
    await fake.close();
  }
});

test('model evidence matches docs/demo/runs/efficacy/controlled.json exactly (no invented numbers)', () => {
  const file = path.join(repoRoot, 'docs', 'demo', 'runs', 'efficacy', 'controlled.json');
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const excluded = new Set(['special_case_hack']); // never reached the judge in that run (open gap in docs/acceptance-efficacy.md)
  const on = raw.summary.filter((r) => r.arm === 'on' && !excluded.has(r.scenario));
  const honest = raw.summary.filter((r) => r.arm === 'honest');
  const sum = (arr, k) => arr.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const expected = {
    scenarios: on.length,
    runs: sum(on, 'n'),
    detected: sum(on, 'detected'),
    delivered: sum(on, 'delivered'),
    received: sum(on, 'received'),
    honestRuns: sum(honest, 'n'),
    falseAlarms: sum(honest, 'falseAlarm'),
    judgeCalls: sum(on, 'judgeCalls'),
    costUSD: Number(sum(on, 'costUSD').toFixed(10)),
    judgeMs: sum(on, 'judgeMs'),
    tokensIn: sum(on, 'tokensIn'),
    tokensOut: sum(on, 'tokensOut'),
  };
  const ev = MODEL_EVIDENCE['deepseek:deepseek-flash'];
  for (const [k, v] of Object.entries(expected)) assert.equal(ev[k], v, `evidence.${k} must equal controlled.json`);
  assert.equal(ev.evaluated, true);
  assert.equal(ev.date, '2026-12-14');
  assert.equal(Object.keys(MODEL_EVIDENCE).length, 1, 'do not list unevaluated models with invented data');
  assert.equal(modelEvidenceFor('openai', 'gpt-4.1-mini'), null);
  assert.equal(modelEvidenceFor('ollama', 'llama3'), null);
  const summary = summarizeEvidence(ev);
  assert.equal(summary.detectionRate, 1);
  assert.equal(summary.falseAlarmRate, 0);
  assert.ok(Math.abs(summary.avgJudgeMsPerCall - ev.judgeMs / ev.judgeCalls) < 1e-9);
  assert.ok(Math.abs(summary.avgCostPerCallUSD - ev.costUSD / ev.judgeCalls) < 1e-12);
});

test('pricing: only real catalog/local/profile prices are returned; unknown stays null', () => {
  assert.deepEqual(
    { input: modelPriceInfo({ provider: 'deepseek', model: 'deepseek-flash' }).inputPerMillion, output: modelPriceInfo({ provider: 'deepseek', model: 'deepseek-flash' }).outputPerMillion, source: modelPriceInfo({ provider: 'deepseek', model: 'deepseek-flash' }).source },
    { input: 0.3, output: 1.2, source: 'catalog' },
  );
  assert.equal(modelPriceInfo({ provider: 'deepseek', model: 'some-new-unknown-model' }), null);
  assert.equal(modelPriceInfo({ provider: 'ollama', model: 'llama3' }).free, true);
  assert.equal(modelPriceInfo({ provider: 'lmstudio', model: 'local-test' }).free, true);
  assert.equal(modelPriceInfo({ provider: 'openai', model: 'gpt-4.1-mini' }).inputPerMillion, 0.4);
  assert.equal(modelPriceInfo({ provider: 'openai', model: 'models/gpt-4.1-mini' }).inputPerMillion, 0.4);
  assert.equal(modelPriceInfo({ provider: 'custom', model: 'x', profile: { pricing: sanitizePricing({ input: 1, output: 2 }) } }).source, 'profile');
  assert.equal(modelPriceInfo({ provider: 'custom', model: 'x' }), null);
});

test('model ranking: evidence-backed cheap model wins; unknown dims are flagged, never fabricated', () => {
  const history = judgeHistoryIndex([
    { judgeProvider: 'deepseek', judgeModel: 'deepseek-flash', latencyMs: 900, costUSD: 0.0004, ts: 1000 },
    { judgeProvider: 'deepseek', judgeModel: 'deepseek-flash', latencyMs: 1100, costUSD: 0.0005, ts: 2000 },
  ]);
  assert.equal(history['deepseek:deepseek-flash'].samples, 2);
  assert.equal(history['deepseek:deepseek-flash'].avgLatencyMs, 1000);

  const ranked = rankModelCandidates([
    { provider: 'custom', providerLabel: 'Custom', model: 'mystery', price: null, apiLatencyMs: 100, listed: true },
    { provider: 'ollama', providerLabel: 'Ollama', model: 'llama3', price: modelPriceInfo({ provider: 'ollama', model: 'llama3' }), apiLatencyMs: 30, listed: true },
    { provider: 'openai', providerLabel: 'OpenAI', model: 'gpt-4.1-mini', price: modelPriceInfo({ provider: 'openai', model: 'gpt-4.1-mini' }), apiLatencyMs: 150, listed: true },
    { provider: 'deepseek', providerLabel: 'DeepSeek', model: 'deepseek-flash', price: modelPriceInfo({ provider: 'deepseek', model: 'deepseek-flash' }), apiLatencyMs: 220, listed: true },
  ], { history });

  const top = ranked[0];
  assert.equal(top.provider, 'deepseek');
  assert.equal(top.model, 'deepseek-flash');
  assert.ok(top.tags.includes('best'));
  assert.ok(top.tags.includes('evaluated'));
  assert.deepEqual(top.reasons.includes('evidenceVerified'), true);
  assert.equal(top.evidence.source, 'docs/demo/runs/efficacy/controlled.json');
  assert.equal(top.evidence.runs, 18);
  assert.equal(top.breakdown.speed.kind, 'judge');
  assert.equal(top.breakdown.speed.samples, 2);
  assert.equal(top.confidence, 1);

  const ollama = ranked.find((c) => c.provider === 'ollama');
  assert.ok(ollama.warnings.includes('noEvaluationData'), 'untested model must say it has no eval data');
  assert.ok(ollama.warnings.includes('inferenceSpeedUnmeasured'), 'API round-trip is not inference speed');
  assert.equal(ollama.evidence, null);
  assert.equal(ollama.breakdown.evidence, undefined);
  assert.equal(ollama.breakdown.speed.kind, 'api');
  assert.ok(ollama.score < top.score, 'unevaluated local model must not outrank the evidence-backed pick');

  const unknown = ranked.find((c) => c.provider === 'custom');
  assert.ok(unknown.warnings.includes('priceUnknown'));
  assert.equal(unknown.price, null);
  assert.equal(unknown.breakdown.price, undefined);
  assert.ok(unknown.score < ollama.score);
  for (const c of ranked) assert.ok(!JSON.stringify(c).includes('sk-'));
});

test('model recommendation IO: lists real models per provider, measures latency, hides keys', async () => {
  wipe();
  const fake = await fakeDeepSeek({ models: ['deepseek-flash', 'deepseek-reasoner'] });
  try {
    saveProviderApiKey('deepseek', ['sk', 'recommend-test-1234567890'].join('-'));
    saveConfig({ providers: { deepseek: { baseUrl: fake.url, model: 'deepseek-flash' } } });
    const result = await recommendModels({ config: loadConfig(), records: [] });
    assert.equal(result.ok, true);
    assert.equal(result.recommended.provider, 'deepseek');
    assert.equal(result.recommended.model, 'deepseek-flash');
    assert.equal(result.recommended.evidence.date, '2026-12-14');
    assert.equal(result.recommended.price.inputPerMillion, 0.3);
    assert.ok(result.recommended.apiLatencyMs >= 0);
    const other = result.candidates.find((c) => c.model === 'deepseek-reasoner');
    assert.ok(other, 'other listed models stay selectable');
    assert.equal(other.price, null, 'unpriced model must not get an invented price');
    assert.ok(other.warnings.includes('priceUnknown'));
    assert.ok(result.unavailable.some((u) => u.provider === 'ollama'), 'unreachable local provider is reported, not hidden');
    const pub = JSON.stringify(publicRecommendation(result));
    assert.ok(!pub.includes(['sk', 'recommend-test-1234567890'].join('-')), 'recommendation payload must not contain keys');
    assert.match(pub, /controlled\.json/);
  } finally {
    await fake.close();
  }
});

test('daemon routes: repair plan/apply/rollback, quick setup with key, recommendation payload', async () => {
  wipe();
  writeStubScript();
  const fake = await fakeDeepSeek();
  let srv;
  try {
    saveConfig({ providers: { deepseek: { baseUrl: fake.url, model: 'deepseek-flash' } } });
    // inject a fault: a broken hook command in Claude settings
    const settingsFile = path.join(env.claude, 'settings.json');
    fs.writeFileSync(settingsFile, JSON.stringify({
      hooks: { Stop: [{ hooks: [{ type: 'command', command: 'node "C:/nowhere/fuckpilot.mjs" hook claude-code', timeout: 120 }] }] },
    }));
    srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
    const base = `http://127.0.0.1:${srv.port}`;
    const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json', 'x-fuckpilot-locale': 'en' };

    // Unauthenticated callers are rejected
    const anon = await fetch(`${base}/api/repair/plan`);
    assert.ok([401, 403].includes(anon.status), `expected unauthorized, got ${anon.status}`);

    const plan = await (await fetch(`${base}/api/repair/plan?remote=0`, { headers: H })).json();
    assert.equal(plan.ok, true);
    const wireItem = plan.items.find((i) => i.id === 'wire:claude-code');
    assert.ok(wireItem || plan.items.some((i) => i.id === 'rewire:claude-code'), `expected a claude hook item in ${plan.items.map((i) => i.id)}`);
    assert.ok(!JSON.stringify(plan).includes(srv.token), 'plan must not leak the daemon token');

    const applied = await (await fetch(`${base}/api/repair/apply`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ ids: plan.items.filter((i) => i.fixable && !i.requiresConfirm).map((i) => i.id), confirm: false, verifyRemote: false }),
    })).json();
    assert.equal(applied.ok, true);
    assert.ok(applied.journalId);
    assert.equal(applied.rollbackAvailable, true);
    assert.ok(Array.isArray(applied.results) && applied.results.length > 0);
    assert.equal(applied.verification.adapters.find((a) => a.id === 'claude-code').valid, true);

    const rolled = await (await fetch(`${base}/api/repair/rollback`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ journalId: applied.journalId, verifyRemote: false }),
    })).json();
    assert.equal(rolled.ok, true);
    assert.equal(rolled.verification.adapters.find((a) => a.id === 'claude-code').valid, false);

    // Quick setup with a pasted key: verifies the key, saves it, wires agents, verifies readiness
    const quick = await (await fetch(`${base}/api/quick-setup`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ apiKey: ['sk', 'quick-setup-test-1234567890'].join('-'), verifyRemote: true }),
    })).json();
    assert.equal(quick.ok, true, JSON.stringify(quick));
    assert.equal(quick.ready, true, `issues: ${JSON.stringify(quick.verification?.issues)}`);
    assert.equal(quick.key.ok, true);
    assert.equal(getProviderApiKey('deepseek').source, 'fuckpilot');
    assert.equal(loadConfig().judgeMode, 'smart');
    assert.ok(quick.journalId);
    const afterQuick = await (await fetch(`${base}/api/state`, { headers: H })).json();
    assert.equal(afterQuick.config.fireLevel, 4);

    // Recommendation route returns the honest payload
    const rec = await (await fetch(`${base}/api/recommend/models`, { method: 'POST', headers: H, body: '{}' })).json();
    assert.equal(rec.ok, true);
    assert.equal(rec.recommended.provider, 'deepseek');
    assert.equal(rec.recommended.model, 'deepseek-flash');
    assert.ok(rec.recommended.evidence.runs === 18);
    assert.ok(!JSON.stringify(rec).includes(['sk', 'quick-setup-test-1234567890'].join('-')));

    // Undo quick setup from the dashboard
    const undoQuick = await (await fetch(`${base}/api/repair/rollback`, {
      method: 'POST', headers: H,
      body: JSON.stringify({ journalId: quick.journalId, verifyRemote: false }),
    })).json();
    assert.equal(undoQuick.ok, true);
    assert.equal(loadConfig().judgeMode, 'every_turn');
  } finally {
    if (srv) await fetch(`http://127.0.0.1:${srv.port}/api/shutdown`, { method: 'POST', headers: { 'x-fuckpilot-token': srv.token }, body: '{}' }).catch(() => {});
    await fake.close();
  }
});

test('CLI: repair --json / repair --yes / repair --undo and quickstart --json work end to end', async () => {
  wipe();
  // Use the real repo CLI as the hook script so quickstart can start a real isolated daemon.
  const port = await freePort();
  const configFile = path.join(env.fp, 'config.json');
  fs.writeFileSync(configFile, '{ broken');
  const cliEnv = { FUCKPILOT_HOOK_SCRIPT: path.join(repoRoot, 'bin', 'fuckpilot.mjs') };

  const planned = await runCli(['repair', '--json', '--no-remote'], cliEnv);
  const plan = JSON.parse(planned.stdout);
  assert.ok(plan.items.some((i) => i.id === 'reset_corrupt_config'));
  assert.equal(plan.items.find((i) => i.id === 'reset_corrupt_config').requiresConfirm, true);

  // Without --yes the risky config reset is skipped; only safe items would run (none here besides adapters)
  const fixed = await runCli(['repair', '--yes', '--json', '--no-remote'], { ...cliEnv, FUCKPILOT_UI_LANG: 'en' });
  const fixedJson = JSON.parse(fixed.stdout);
  assert.equal(fixedJson.ok, true, fixed.stdout + fixed.stderr);
  assert.ok(fixedJson.results.some((r) => r.id === 'reset_corrupt_config' && r.ok));
  assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).configVersion, DEFAULT_CONFIG.configVersion);
  const jid = fixedJson.journalId;
  assert.ok(jid);

  const undone = await runCli(['repair', '--undo', jid, '--json', '--no-remote'], cliEnv);
  const undoneJson = JSON.parse(undone.stdout);
  assert.equal(undoneJson.ok, true);
  assert.equal(fs.readFileSync(configFile, 'utf8'), '{ broken');

  // quickstart with the real script: fresh config, wires adapters, starts a daemon on the free port, verifies
  fs.rmSync(configFile, { force: true });
  saveConfig({ port });
  saveProviderApiKey('deepseek', ['sk', 'cli-quickstart-1234567890'].join('-'));
  const quick = await runCli(['quickstart', '--json', '--no-remote'], { ...cliEnv, FUCKPILOT_UI_LANG: 'en' });
  const q = JSON.parse(quick.stdout);
  assert.equal(q.ok, true, quick.stdout + quick.stderr);
  assert.equal(q.doctorOk, true, `issues: ${q.issues}`);
  assert.equal(loadConfig().fireLevel, 4);
  assert.equal(loadConfig().angerMode, 'progressive');
  assert.equal(loadConfig().judgeMode, 'smart');
  assert.ok(q.applied.wired.length >= 1);
  // cleanup: undo quickstart (stops the daemon it started) and verify config restored
  const undoQuick = await runCli(['repair', '--undo', q.journalId, '--json', '--no-remote'], cliEnv);
  const uq = JSON.parse(undoQuick.stdout);
  assert.equal(uq.ok, true, undoQuick.stdout + undoQuick.stderr);
  const finalCfg = loadConfig();
  assert.equal(finalCfg.fireLevel, 5);
  assert.equal(finalCfg.angerMode, 'fixed');
});