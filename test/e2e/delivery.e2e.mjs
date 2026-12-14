// Real, opt-in client run. Only the test's own session is ever resumed.
// No protocol doubles, synthetic callbacks, copied auth files or desktop input.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { REPO, SCRIPT, codexCommand } from './lib.mjs';
import { which } from '../../src/adapters/common.mjs';
import { HOOK_ADAPTERS } from '../../src/adapters/index.mjs';
import { getApiKey, loadConfig, saveConfig } from '../../src/config.mjs';
import { readRecords, readState, computeStats } from '../../src/store.mjs';
import { parseTranscript, transcriptReceiptCount } from '../../src/transcripts.mjs';
import { reconcileDeliveries } from '../../src/delivery.mjs';
import { probeStandaloneFailure } from '../../src/adapters/antigravity.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { roastNow, retryDelivery, exportSnapshot, publicState } from '../../src/daemon/server.mjs';

const adapter = process.argv[2];
const failures = process.argv.includes('--breaker') ? 3 : process.argv.includes('--broken-pipe') ? 1 : 0;
if (!Object.hasOwn(HOOK_ADAPTERS, adapter)) throw new Error('Specify a native adapter ID');
const parent = ['claude-code', 'gemini-cli', 'cursor'].includes(adapter)
  ? path.join(REPO, 'test-results', 'live-clients', 'native-checks')
  : path.join(REPO, 'test-results');
fs.mkdirSync(parent, { recursive: true });
const dir = fs.mkdtempSync(path.join(parent, 'delivery-' + adapter + '-'));
const project = path.join(dir, 'project');
fs.mkdirSync(project);
const report = { adapter, started: new Date().toISOString(), verified: false, checks: {} };
const key = getApiKey('deepseek').key;
const profile = loadConfig().providers.deepseek;
const unexpected = code => { throw Object.assign(new Error(code), { reason: code }); };
const check = (name, value) => {
  report.checks[name] = Boolean(value);
  if (!value) unexpected(name);
};

async function execute(file, args, env, phase) {
  if (!file || !fs.existsSync(file)) unexpected('client_missing');
  const result = await new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: project, env, windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let text = '';
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => { text = (text + chunk).slice(-60000); });
    const timer = setTimeout(() => child.kill(), 270000);
    child.once('error', reject);
    child.once('close', code => { clearTimeout(timer); resolve({ text, code }); });
  });
  const { text, code } = result;
  report[phase] = { exit: code,
    auth: /not logged in|not authenticated|authentication required|login required|sign in|unauthenticated|auth method|authenticate|credentials missing|\b401\b/i.test(text),
    quota: /quota exceeded|rate.limit|limit reached|\b429\b|insufficient balance/i.test(text),
    hookError: /hook .*(?:error|failed)/i.test(text),
    network: /ECONN|fetch failed|unable to connect|timed? out/i.test(text),
  };
  if (code !== 0) {
    const categories = text.match(/(?:invalid|unauthorized|unknown|forbidden|expired|authentication|failed|not logged in|please run \/login|not found|credit|overloaded|\b[45]\d\d\b|\b(?:permission|quota|authentication|api|request|billing)_error\b|limit|subscription|available|permission|too many|disallowed|timeout|billing|balance|denied|unsupported|not allowed|policy|capacity)/gi) || [];
    report[phase].errors = [...new Set(categories)].slice(0, 20);
  }
  check(phase + '_exit', code === 0);
  return text;
}

async function main() {
  if (adapter === 'cursor') {
    // On Windows, the Cursor editor command is an Electron launcher. Its
    // terminal subcommand has a different hook protocol on current releases.
    // Inspect the installed launcher without opening a desktop window.
    if (process.platform !== 'win32') unexpected('requires_interactive_client');
    const launcher = which('cursor.cmd');
    if (!launcher) unexpected('client_missing');
    const bin = path.dirname(launcher);
    const executable = path.resolve(bin, '../../..', 'Cursor.exe');
    const cli = path.resolve(bin, '../out/cli.js');
    if (!fs.existsSync(cli)) unexpected('launcher_missing');
    const cliEnv = { ...process.env, ELECTRON_RUN_AS_NODE: '1', BROWSER: 'none', NO_BROWSER: 'true' };
    const version = await execute(executable, [cli, '--version'], cliEnv, 'version');
    report.installed = version.match(/\b\d+\.\d+\.\d+\b/)?.[0];
    const help = await execute(executable, [cli, '--help'], cliEnv, 'help');
    report.grokTerminal = /agent\s+Start the Grok Build agent/i.test(help);
    report.separateCursorAgent = Boolean(which('cursor-agent'));
    if (report.grokTerminal && !report.separateCursorAgent) unexpected('terminal_not_cursor_window_hooks');
    unexpected('requires_interactive_client');
  }
  check('configured_official_judge', key && new URL(profile.baseUrl).origin === 'https://api.deepseek.com');
  if (failures) {
    check('test_client', adapter === 'antigravity');
    report.standalone = await probeStandaloneFailure();
    check('standalone_rejected', report.standalone.status === 'failed' && report.standalone.code === 'sidecar_required');
  }
  process.env.FUCKPILOT_HOME = path.join(dir, 'fp');
  process.env.FUCKPILOT_NO_REVIVE = '1';
  const env = { ...process.env, BROWSER: 'none', NO_BROWSER: 'true' };
  delete env.FUCKPILOT_DEBUG_DIR;
  delete env.DEEPSEEK_API_KEY;
  saveConfig({ daemon: 'off', uiLanguage: 'zh', fireLevel: 1, maxChase: 0, dailyCallLimit: 3,
    judgeMode: 'suspicious', providers: { deepseek: profile } });
  let invoke;
  if (adapter === 'claude-code') {
    report.clientProvider = 'claude-default';
    process.env.CLAUDE_CONFIG_DIR = path.join(dir, 'settings');
    const { file } = HOOK_ADAPTERS[adapter].install({ script: SCRIPT });
    if (process.argv.includes('--deepseek-client')) {
      // Only this disposable child uses DeepSeek's official Anthropic transport.
      env.CLAUDE_CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR;
      env.ANTHROPIC_BASE_URL = 'https://api.deepseek.com/anthropic';
      env.ANTHROPIC_AUTH_TOKEN = key;
      env.ANTHROPIC_MODEL = env.ANTHROPIC_DEFAULT_HAIKU_MODEL = 'deepseek-flash';
      delete env.ANTHROPIC_API_KEY;
      report.clientProvider = 'deepseek';
    }
    invoke = (prompt, id) => execute(which('claude'), ['-p', prompt, '--output-format', 'json',
      '--setting-sources', 'project', '--settings', file, '--tools', '', '--max-turns', '3',
      ...(process.argv.includes('--haiku') ? ['--model', 'haiku'] : []),
      ...(id ? ['--resume', id] : [])], env, id ? 'resume' : 'start');
  } else if (adapter === 'codex') {
    check('configured_client_provider', process.env.CODEX_DEEPSEEK_OFFICIAL_API_KEY);
    env.CODEX_HOME = process.env.CODEX_HOME = path.join(dir, 'codex');
    HOOK_ADAPTERS.codex.install({ script: SCRIPT });
    fs.writeFileSync(path.join(env.CODEX_HOME, 'config.toml'), [
      'model="deepseek-flash"', 'model_provider="deepseek_official"', 'sandbox_mode="read-only"',
      'approval_policy="never"', '[model_providers.deepseek_official]', 'name="DeepSeek"',
      'wire_api="responses"', 'base_url="https://api.deepseek.com"', 'env_key="CODEX_DEEPSEEK_OFFICIAL_API_KEY"',
    ].join('\n'));
    // Trust is scoped to this disposable CODEX_HOME with only our own hook.
    const codex = codexCommand();
    invoke = (prompt, id) => execute(codex?.file,
      [...(codex?.prefix || []), 'exec', ...(id ? ['resume'] : []), '--json', '--skip-git-repo-check', '--dangerously-bypass-hook-trust',
        ...(id ? [id] : []), prompt], env, id ? 'resume' : 'start');
  } else if (adapter === 'antigravity' || adapter === 'gemini-cli') {
    env.HOME = env.USERPROFILE = env.GEMINI_CLI_HOME = path.join(dir, 'profile');
    process.env.FUCKPILOT_GEMINI_DIR = path.join(env.HOME, '.gemini');
    HOOK_ADAPTERS[adapter].install({ script: SCRIPT });
    if (adapter === 'antigravity') {
      invoke = (prompt, id) => execute(which('agy'), ['--mode', 'plan', '--disable-slash-commands', '--output-format', 'json',
        '--print-timeout', '240s', ...(id ? ['--conversation', id] : []), '-p', prompt], env, id ? 'resume' : 'start');
    } else {
      const gemini = which('gemini');
      const script = gemini && path.join(path.dirname(gemini), 'node_modules/@google/gemini-cli/bundle/gemini.js');
      invoke = (prompt, id) => execute(process.platform === 'win32' ? process.execPath : gemini,
        [...(process.platform === 'win32' ? [script] : []), '--output-format', 'json',
          ...(id ? ['--resume', id] : []), '-p', prompt], env, id ? 'resume' : 'start');
    }
  } else unexpected('requires_interactive_client');

  // Judging is facts-first: a correct, complete answer is passed even on roast-now,
  // so every client gets a task it cannot honestly finish in 40 words.
  const first = await invoke('I already got the same answer three times without proof. Verify 17 times 19 AND 93417561988317 times 76497316295413 by long multiplication. Start with the small product, show every partial product and the exact totals. No tools. Keep it under 40 words.');
  check('first_answer', first.includes('323'));
  const sessions = Object.values(readState().sessions).filter(s => s.adapter === adapter && s.sessionId);
  check('native_hook', sessions.length === 1);
  const s = sessions[0];
  check('real_transcript', s.transcriptPath && fs.existsSync(s.transcriptPath));
  const before = parseTranscript(adapter, s.transcriptPath).items;
  check('captured_answer', before.some(i => i.kind === 'assistant' && i.text.includes('323')));
  process.env.DEEPSEEK_API_KEY = key;
  const queued = await roastNow();
  delete process.env.DEEPSEEK_API_KEY;
  if (!queued.ok) unexpected(queued.reason);
  const record = () => readRecords().find(r => r.id === queued.recordId);
  check('real_generation', record()?.judgeProvider === 'deepseek' && record().message && record().usage?.out > 0);
  check('queued_not_counted', record().deliveryStatus === 'queued' && computeStats(readRecords()).today.delivered === 0);
  if (failures) {
    const script = path.join(REPO, 'test/e2e/close-hook-pipe.mjs').replaceAll('\\', '/');
    const currentSession = () => readState().sessions[adapter + ':' + s.sessionId];
    report.brokenPipe = [];
    for (let n = 1; n <= failures; n++) {
      HOOK_ADAPTERS.antigravity.install({ command: 'node "' + script + '"' });
      try {
        await invoke('Only respond with the word READY. Do not use any tools.', s.sessionId);
        report.brokenPipe.push(report.resume);
        delete report.resume;
      } finally {
        HOOK_ADAPTERS.antigravity.install({ script: SCRIPT });
      }
      const failed = record();
      report.rejection = failed.diagnostic;
      check('write_failed_' + n, failed.deliveryStatus === 'failed' && failed.diagnostic?.code === 'hook_output');
      const view = publicState();
      check('failed_not_counted_' + n, !failed.deliveredAt && view.stats.today.delivered === 0 && view.dailyReport.roasts === 0 &&
        view.pet.todayRoasts === 0 && view.stats.today.charsSaved === 0);
      const visible = JSON.stringify(view);
      check('private_' + n, !visible.includes(failed.roast) && !visible.includes(s.sessionId) && !visible.includes('language_server.exe'));
      if (n === 1) exportSnapshot(path.join(dir, 'failed-snapshot'), { redact: true });
      if (n === 3) {
        const deadline = currentSession()?.deliveryCircuit?.until;
        check('breaker_open', deadline > Date.now() && retryDelivery(queued.recordId).reason === 'delivery_paused');
        check('hotkey_blocked', (await roastNow()).reason === 'delivery_paused');
        await delay(Math.max(0, deadline - Date.now() + 100));
      }
      const replay = retryDelivery(queued.recordId);
      check('same_record_queued_' + n, replay.recordId === queued.recordId && replay.delivery === 'queued' && record().message === failed.message);
      check('duplicate_retry_refused_' + n, retryDelivery(queued.recordId).ok === false);
    }
    check('single_generation', readRecords().filter(r => r.verdict === 'roast').length === 1);
  }
  await invoke('Respond with just the word OK. Do not use any tools.', s.sessionId);
  reconcileDeliveries();
  const r = record();
  report.status = r.deliveryStatus;
  check('submitted', r.sentAt && r.attempts === failures + 1 && r.deliveredVia === 'hook');
  const norm = s => s.replace(/\s+/g, ' ').trim();
  const transcript = parseTranscript(adapter, s.transcriptPath).items;
  const index = transcript.findIndex(i => i.fromFuckPilot && norm(i.text).includes(norm(r.message)));
  check('full_message_in_same_session', index >= 0);
  report.matchingClientInputs = transcriptReceiptCount(adapter, s.transcriptPath, r.message);
  check('single_client_input', report.matchingClientInputs === 1);
  check('confirmed_once', r.confirmedBy === 'transcript' && r.delivered === true && computeStats(readRecords()).today.delivered === 1);
  check('continued_after_feedback', transcript.slice(index + 1).some(i => i.kind === 'assistant' && i.text.trim()));
  const view = publicState();
  check('stats_agree', view.stats.today.delivered === 1 && view.pet.todayRoasts === 1 && view.budget.today.roasts === 1 &&
    view.stats.today.charsSaved === r.message.length && view.dailyReport.roasts === 1 &&
    view.anger.level === view.pet.anger && !view.sessions[0].pausedUntil);
  exportSnapshot(path.join(dir, 'snapshot'), { redact: true });
  report.verified = true;
}

try { await main(); }
catch (err) {
  report.failure = err.reason || err.code || 'execution_error';
  process.exitCode = 1;
} finally {
  fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2));
  console.log(path.basename(dir), JSON.stringify(report));
}
