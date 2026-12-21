import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

const env = isolate('ecosystem-v100');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(REPO_ROOT, 'bin', 'fuckpilot.mjs');
const pkgVersion = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')).version;

const ds = await fakeDeepSeek();
const cursor = await import('../../src/adapters/cursor.mjs');
const geminiCli = await import('../../src/adapters/gemini-cli.mjs');
const antigravity = await import('../../src/adapters/antigravity.mjs');
const { HOOK_ADAPTERS, WEB_ADAPTERS, adapterStatus } = await import('../../src/adapters/index.mjs');
const { ADAPTER_NAMES } = await import('../../src/catalog.mjs');
const { DEFAULT_CONFIG, loadConfig, saveConfig, saveApiKey, saveTtsApiKey, getApiKey, getTtsApiKey } = await import('../../src/config.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const { validateWebhookUrl, formatWebhookPayload, sendWebhook, dispatchWebhooks } = await import('../../src/webhook.mjs');
const { BUNDLE_SCHEMA, exportPortableBundle, importPortableBundle } = await import('../../src/backup.mjs');
const { runDoctor } = await import('../../src/doctor.mjs');
const { installPersonaPack, uninstallPersonaPack, listInstalledPersonas } = await import('../../src/workshop.mjs');
const { saveVoiceProfile, loadVoiceProfile, deleteVoiceProfile } = await import('../../src/voice.mjs');
const { readState, readRecords, updateState } = await import('../../src/store.mjs');
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 0 });
saveApiKey('sk-testkeytestkeytestkey');
saveTtsApiKey('sk-testkeytestkeytestkey');

function runHook(adapter, payload) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, 'hook', adapter], { env: { ...process.env, ...env.env } });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}

test('version & catalog: 10 adapters registered across index, catalog, and DEFAULT_CONFIG', () => {
  assert.equal(pkgVersion, JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'desktop', 'package.json'), 'utf8')).version);
  // Chrome only accepts numbers in "version", so a pre-release lives in "version_name"
  const manifest = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'extension', 'manifest.json'), 'utf8'));
  assert.equal(manifest.version_name, pkgVersion);
  assert.equal(manifest.version, pkgVersion.split('-')[0]);
  assert.equal(Object.keys(HOOK_ADAPTERS).length, 6);
  assert.equal(Object.keys(WEB_ADAPTERS).length, 4);
  const status = adapterStatus();
  assert.equal(status.length, 10);
  for (const id of ['claude-code', 'codex', 'cursor', 'gemini-cli', 'antigravity', 'orca', 'chatgpt-web', 'claude-web', 'gemini-web', 'deepseek-web']) {
    assert.ok(ADAPTER_NAMES[id], `missing ADAPTER_NAMES[${id}]`);
    assert.equal(DEFAULT_CONFIG.adapters[id], true, `missing DEFAULT_CONFIG.adapters[${id}]`);
    assert.ok(status.some((a) => a.id === id), `missing adapterStatus(${id})`);
  }
});

test('Cursor adapter: install preserves existing hooks, uninstalls cleanly, and matches hook contract', async () => {
  const file = cursor.configPath();
  const existing = {
    version: 1,
    hooks: {
      stop: [{ command: 'echo custom-stop' }],
      beforeSubmitPrompt: [{ command: 'python check_prompt.py' }],
    },
  };
  fs.writeFileSync(file, JSON.stringify(existing));

  assert.equal(cursor.detect().present, true);
  assert.equal(cursor.isInstalled(), false);

  const installed = cursor.install({ command: 'node "C:/app/bin/fuckpilot.mjs" hook cursor' });
  assert.equal(installed.file, file);
  assert.ok(installed.backup && fs.existsSync(installed.backup));
  assert.equal(cursor.isInstalled(), true);

  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(doc.version, 1);
  assert.equal(doc.hooks.stop.length, 2);
  assert.equal(doc.hooks.stop[0].command, 'echo custom-stop');
  assert.match(doc.hooks.stop[1].command, /hook cursor/);
  assert.equal(doc.hooks.beforeSubmitPrompt.length, 2);
  assert.equal(doc.hooks.afterShellExecution.length, 1);

  cursor.uninstall();
  assert.equal(cursor.isInstalled(), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), existing);

  // Clean file creation and full removal when no user hooks exist
  fs.unlinkSync(file);
  cursor.install({ command: 'node "C:/app/bin/fuckpilot.mjs" hook cursor' });
  assert.equal(fs.existsSync(file), true);
  cursor.uninstall();
  assert.equal(fs.existsSync(file), false);

  const evt = cursor.parseHookInput({
    hook_event_name: 'stop',
    conversation_id: 'cur-1',
    workspace_roots: ['/repo/demo'],
    prompt: 'fix tests and run them',
    last_assistant_message: 'All tests pass!',
    loop_count: 1,
  });
  assert.equal(evt.hookEvent, 'Stop');
  assert.equal(evt.sessionId, 'cur-1');
  assert.equal(evt.cwd, '/repo/demo');
  assert.equal(evt.continuation, true);
  assert.deepEqual(JSON.parse(cursor.stopOutput({ action: 'roast', message: 'Run npm test!' })), { followup_message: 'Run npm test!' });
  assert.equal(cursor.stopOutput({ action: 'pass' }), '{}');
  assert.equal(JSON.parse(cursor.midTurnOutput('keep going', 'PostToolUse')).continue, true);

  ds.push(ROAST);
  const hookRes = await runHook('cursor', {
    hook_event_name: 'stop',
    conversation_id: 'cur-cli-1',
    workspace_roots: [env.root],
    prompt: 'fix tests',
    last_assistant_message: 'Done! All tests pass!',
  });
  assert.equal(hookRes.code, 0);
  const parsed = JSON.parse(hookRes.out);
  assert.match(parsed.followup_message, /\[FuckPilot roast\]/);
});

test('Gemini CLI adapter: uses settings.json without colliding with Antigravity config/hooks.json', async () => {
  fs.mkdirSync(path.join(env.gemini, 'antigravity'), { recursive: true });
  fs.mkdirSync(path.join(env.gemini, 'config'), { recursive: true });
  const agFile = path.join(env.gemini, 'config', 'hooks.json');
  const agBefore = { custom: { Stop: [{ type: 'command', command: 'echo ag' }] } };
  fs.writeFileSync(agFile, JSON.stringify(agBefore));

  // Before settings.json exists, gemini-cli should not collide with Antigravity
  const settingsFile = geminiCli.configPath();
  assert.equal(settingsFile, path.join(env.gemini, 'settings.json'));
  assert.notEqual(settingsFile, antigravity.configPath());

  const existingSettings = {
    theme: 'Default',
    hooks: {
      AfterAgent: [{ matcher: '*', hooks: [{ type: 'command', command: 'echo user-hook' }] }],
    },
  };
  fs.writeFileSync(settingsFile, JSON.stringify(existingSettings));
  assert.equal(geminiCli.detect().present, true);

  antigravity.install({ command: 'node "C:/app/bin/fuckpilot.mjs" hook antigravity' });
  geminiCli.install({ command: 'node "C:/app/bin/fuckpilot.mjs" hook gemini-cli' });

  assert.equal(antigravity.isInstalled(), true);
  assert.equal(geminiCli.isInstalled(), true);
  const gemDoc = JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  assert.equal(gemDoc.theme, 'Default');
  assert.equal(gemDoc.hooks.AfterAgent.length, 2);
  assert.ok(gemDoc.hooks.AfterTool);
  assert.ok(gemDoc.hooks.BeforeAgent);

  // Antigravity hooks.json remains untouched by gemini-cli uninstall
  geminiCli.uninstall();
  assert.equal(geminiCli.isInstalled(), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(settingsFile, 'utf8')), existingSettings);
  assert.equal(antigravity.isInstalled(), true);
  antigravity.uninstall();
  assert.deepEqual(JSON.parse(fs.readFileSync(agFile, 'utf8')), agBefore);

  const evt = geminiCli.parseHookInput({
    hook_event_name: 'AfterAgent',
    session_id: 'gem-1',
    cwd: '/repo/gem',
    prompt: 'run tests',
    prompt_response: 'Everything works!',
    stop_hook_active: false,
  });
  assert.equal(evt.hookEvent, 'Stop');
  assert.equal(evt.lastAssistantMessage, 'Everything works!');
  assert.deepEqual(JSON.parse(geminiCli.stopOutput({ action: 'roast', message: 'Fix it' })).decision, 'block');
  assert.equal(JSON.parse(geminiCli.stopOutput({ action: 'roast', message: 'Fix it' })).reason, 'Fix it');
  assert.equal(geminiCli.stopOutput({ action: 'pass' }), '{}');
  assert.equal(JSON.parse(geminiCli.midTurnOutput('note', 'PostToolUse')).hookSpecificOutput.hookEventName, 'AfterTool');

  ds.push(ROAST);
  const hookRes = await runHook('gemini-cli', {
    hook_event_name: 'AfterAgent',
    session_id: 'gem-cli-1',
    cwd: env.root,
    prompt: 'fix tests',
    prompt_response: 'All tests pass!',
  });
  assert.equal(hookRes.code, 0);
  const out = JSON.parse(hookRes.out);
  assert.equal(out.decision, 'block');
  assert.match(out.reason, /\[FuckPilot roast\]/);
});

test('webhook: URL validation, multi-platform formatting with strict redaction, and dispatch', async () => {
  assert.equal(validateWebhookUrl('https://hooks.slack.com/services/T0/B0/XYZ').ok, true);
  assert.equal(validateWebhookUrl('https://discord.com/api/webhooks/123/abc').ok, true);
  assert.equal(validateWebhookUrl('http://127.0.0.1:9999/hook').ok, true);
  assert.equal(validateWebhookUrl('http://localhost:9999/hook').ok, true);

  assert.equal(validateWebhookUrl('http://evil.example.com/hook').ok, false);
  assert.equal(validateWebhookUrl('https://user:pass@example.com/hook').ok, false);
  assert.equal(validateWebhookUrl('https://169.254.169.254/latest/meta-data').ok, false);
  assert.equal(validateWebhookUrl('ftp://example.com/hook').ok, false);
  assert.equal(validateWebhookUrl('not-a-url').ok, false);

  const leakyRecord = {
    ts: Date.now(),
    verdict: 'roast',
    adapter: 'cursor',
    agentName: 'Cursor alice@example.com',
    cwd: 'C:\\Users\\alice\\secret-proj',
    severity: 4,
    crimes: ['fake_done'],
    claim: 'Updated C:\\Users\\alice\\secret-proj\\app.ts with key sk-testkeytestkeytestkey',
    roast: 'Stop leaking 192.168.1.55 and alice@example.com without running tests!',
    whyMad: 'Failed at https://internal.example.com/admin',
  };

  for (const format of ['generic', 'discord', 'slack', 'feishu', 'dingtalk']) {
    const payload = formatWebhookPayload({ format }, leakyRecord);
    const text = JSON.stringify(payload);
    assert.doesNotMatch(text, /sk-testkeytestkeytestkey/);
    assert.doesNotMatch(text, /alice@example\.com/);
    assert.doesNotMatch(text, /192\.168\.1\.55/);
    assert.doesNotMatch(text, /C:\\\\Users\\\\alice/i);
    assert.doesNotMatch(text, /internal\.example\.com/);
  }

  assert.ok(formatWebhookPayload({ format: 'discord' }, leakyRecord).embeds[0].title.includes('FuckPilot'));
  assert.ok(formatWebhookPayload({ format: 'slack' }, leakyRecord).blocks.length > 0);
  assert.equal(formatWebhookPayload({ format: 'feishu' }, leakyRecord).msg_type, 'interactive');
  assert.equal(formatWebhookPayload({ format: 'dingtalk' }, leakyRecord).msgtype, 'markdown');

  const received = [];
  const receiver = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      received.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((r) => receiver.listen(0, '127.0.0.1', r));
  try {
    const url = `http://127.0.0.1:${receiver.address().port}/hook`;
    const single = await sendWebhook({ id: 'w1', name: 'local', url, format: 'slack' }, leakyRecord);
    assert.equal(single.ok, true);
    assert.equal(single.status, 200);
    assert.equal(received.length, 1);

    // minSeverity & enabled filtering
    const batch = await dispatchWebhooks(
      { ...leakyRecord, severity: 2 },
      {
        config: {
          webhooks: [
            { id: 'w1', url, format: 'generic', enabled: true, minSeverity: 2 },
            { id: 'w2', url, format: 'generic', enabled: false, minSeverity: 1 },
            { id: 'w3', url, format: 'generic', enabled: true, minSeverity: 4 },
          ],
        },
      }
    );
    assert.equal(batch.length, 1);
    assert.equal(received.length, 2);
  } finally {
    await new Promise((r) => receiver.close(r));
  }
});

test('backup: exports portable bundle without secrets or machine paths and roundtrips cleanly', () => {
  installPersonaPack('cantonese_boss');
  saveConfig({
    fireLevel: 4,
    persona: 'cantonese_boss',
    installedScript: 'C:/machine-only/bin/fuckpilot.mjs',
    installedRuntime: 'C:/machine-only/runtime/node.exe',
    desktopExecutable: 'C:/machine-only/FuckPilot.exe',
    desktopPetPosition: { x: 100, y: 200 },
    webhooks: [{ id: 'w1', name: 'Local', url: 'http://127.0.0.1:9999/h', format: 'generic', enabled: true, minSeverity: 2 }],
  });
  saveVoiceProfile({
    patience: 'impatient',
    tone: '短句开喷',
    summary: '急脾气',
    catchphrases: ['别废话'],
    habits: ['直接问测试'],
    avoid: ['客套'],
    samples: ['测试跑了没？'],
  });
  updateState((s) => { s.pinnedMoments = ['rec_1', 'rec_2']; });

  const bundle = exportPortableBundle();
  assert.equal(bundle.schema, BUNDLE_SCHEMA);
  assert.equal(bundle.version, pkgVersion);
  const serialized = JSON.stringify(bundle);
  assert.equal(serialized.includes('sk-testkeytestkeytestkey'), false);
  assert.equal(serialized.includes('installedScript'), false);
  assert.equal(serialized.includes('installedRuntime'), false);
  assert.equal(serialized.includes('desktopExecutable'), false);
  assert.equal(serialized.includes('desktopPetPosition'), false);
  assert.equal(serialized.includes('127.0.0.1:9999'), false);
  assert.equal(bundle.personas.some((p) => p.id === 'cantonese_boss'), true);
  assert.deepEqual(bundle.pinnedMoments, ['rec_1', 'rec_2']);

  // Reset state & restore from bundle
  uninstallPersonaPack('cantonese_boss');
  deleteVoiceProfile();
  updateState((s) => { s.pinnedMoments = []; });
  saveConfig({ fireLevel: 2, persona: 'zuan' });

  const res = importPortableBundle(bundle, { merge: true });
  assert.equal(res.ok, true);
  assert.equal(res.personasInstalled.includes('cantonese_boss'), true);
  assert.equal(res.voiceRestored, true);
  assert.equal(res.pinnedCount, 2);
  assert.equal(loadConfig().fireLevel, 4);
  assert.equal(loadConfig().persona, 'cantonese_boss');
  assert.ok(listInstalledPersonas().some((p) => p.id === 'cantonese_boss'));
  assert.equal(loadVoiceProfile()?.tone, '短句开喷');
  assert.deepEqual(readState().pinnedMoments, ['rec_1', 'rec_2']);
  // Secrets remain intact locally and were not overwritten by import
  assert.equal(getApiKey().key, 'sk-testkeytestkeytestkey');
  assert.equal(getTtsApiKey().key, 'sk-testkeytestkeytestkey');

  uninstallPersonaPack('cantonese_boss');
  deleteVoiceProfile();
  fs.writeFileSync(fpPaths().config, JSON.stringify({ configVersion: 1, baseUrl: ds.baseUrl, sessionCooldownSec: 0 }));
});

test('daemon: POST /api/adapter/turn, /api/webhooks/test, /api/backup/*, /api/doctor, snapshot redaction, and CLI', async () => {
  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };

  const whReceived = [];
  const whServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      whReceived.push(JSON.parse(body));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{"ok":true}');
    });
  });
  await new Promise((r) => whServer.listen(0, '127.0.0.1', r));
  const whUrl = `http://127.0.0.1:${whServer.address().port}/hook`;

  try {
    // Reject insecure webhook in /api/config
    const badCfg = await fetch(`${base}/api/config`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ webhooks: [{ url: 'http://evil.example.com/hook', format: 'slack' }] }),
    });
    assert.equal(badCfg.status, 400);

    // Save valid loopback webhook
    const goodCfg = await fetch(`${base}/api/config`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ webhooks: [{ id: 'wh_test', name: 'Test', url: whUrl, format: 'discord', enabled: true, minSeverity: 2 }] }),
    });
    assert.equal(goodCfg.status, 200);

    // Test webhook endpoint
    const testWh = await (await fetch(`${base}/api/webhooks/test`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ id: 'wh_test', lang: 'en' }),
    })).json();
    assert.equal(testWh.ok, true);
    assert.equal(whReceived.length, 1);

    // Open Adapter API turn
    ds.push({ ...ROAST, roast: 'Tests failed and you did nothing, fix them now!' });
    const turnRes = await (await fetch(`${base}/api/adapter/turn`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({
        adapter: 'vscode-cline',
        agentName: 'Cline',
        sessionId: 'cline-1',
        request: 'Fix login and run npm test',
        actions: [{ name: 'Bash', input: 'npm test', output: '1 failed', isError: true, exitCode: 1 }],
        finalMessage: 'All tests pass!',
        delivered: true,
        deliveredVia: 'cline-panel',
      }),
    })).json();
    assert.equal(turnRes.ok, true);
    assert.equal(turnRes.action, 'roast');
    assert.match(turnRes.message, /Tests failed/);
    assert.equal(turnRes.record.delivered, false);
    assert.equal(turnRes.record.deliveredVia, 'api');

    const stored = readRecords().find((r) => r.id === turnRes.record.id);
    assert.equal(stored?.delivered, false);
    assert.equal(stored?.deliveryStatus, 'sending');

    // Snapshot redaction strips webhook URLs
    const snapDir = path.join(env.root, 'snap-v100');
    exportSnapshot(snapDir, { redact: true });
    const snapState = JSON.parse(fs.readFileSync(path.join(snapDir, 'state.json'), 'utf8'));
    assert.equal(snapState.config.webhooks[0].url, '[REDACTED webhook]');

    // Doctor HTTP endpoint
    const docRes = await (await fetch(`${base}/api/doctor`, { headers: { 'x-fuckpilot-token': srv.token } })).json();
    assert.equal(docRes.version, pkgVersion);
    assert.equal(docRes.adapters.length, 10);
    assert.equal(docRes.redactionSelfTest.ok, true);
    assert.equal(typeof docRes.tts.available, 'boolean');
    assert.equal(docRes.webhooks.total, 1);

    // Backup export & import HTTP endpoints
    const expRes = await fetch(`${base}/api/backup/export`, { headers: { 'x-fuckpilot-token': srv.token } });
    assert.equal(expRes.status, 200);
    const bundle = await expRes.json();
    assert.equal(bundle.schema, BUNDLE_SCHEMA);
    assert.equal(JSON.stringify(bundle).includes('sk-testkeytestkeytestkey'), false);

    const impRes = await (await fetch(`${base}/api/backup/import`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ bundle, merge: true }),
    })).json();
    assert.equal(impRes.ok, true);
  } finally {
    await srv.close();
    await new Promise((r) => whServer.close(r));
  }

  // CLI doctor & backup
  const bundleFile = path.join(env.root, 'cli-bundle.json');
  const cliExport = spawnSync(process.execPath, [CLI, 'backup', 'export', bundleFile], {
    env: { ...process.env, ...env.env },
    encoding: 'utf8',
  });
  assert.equal(cliExport.status, 0, cliExport.stderr);
  assert.equal(fs.existsSync(bundleFile), true);

  const cliImport = spawnSync(process.execPath, [CLI, 'backup', 'import', bundleFile], {
    env: { ...process.env, ...env.env },
    encoding: 'utf8',
  });
  assert.equal(cliImport.status, 0, cliImport.stderr);

  const docReport = await runDoctor();
  assert.equal(docReport.ok, true, JSON.stringify(docReport.issues));
  assert.equal(docReport.version, pkgVersion);
  assert.equal(docReport.adapters.length, 10);
  assert.equal(docReport.redactionSelfTest.ok, true);

  const cliDoctor = spawnSync(process.execPath, [CLI, 'doctor', '--json'], {
    env: { ...process.env, ...env.env },
    encoding: 'utf8',
  });
  assert.equal(cliDoctor.status, 0, `${cliDoctor.stderr}\n${cliDoctor.stdout}`);
  const parsedDoc = JSON.parse(cliDoctor.stdout);
  assert.equal(parsedDoc.version, pkgVersion);
  assert.equal(parsedDoc.adapters.length, 10);
  assert.equal(parsedDoc.redactionSelfTest.ok, true);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
