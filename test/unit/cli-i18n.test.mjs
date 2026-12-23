import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek, writeClaudeTranscript } from './helpers.mjs';
import { assertCatalogComplete, assertNoInlineLangTernaries } from './i18n-helpers.mjs';
import { CLI_CATALOG, createCliT } from '../../src/i18n/cli.mjs';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(REPO_ROOT, 'bin', 'fuckpilot.mjs');
const PS1 = path.join(REPO_ROOT, 'scripts', 'install.ps1');
const SH = path.join(REPO_ROOT, 'scripts', 'install.sh');

const env = isolate('cli-i18n');
const cli = (args, extraEnv = {}) =>
  spawnSync(process.execPath, [CLI, ...args], {
    env: { ...process.env, ...env.env, FUCKPILOT_NO_HOTKEY: '1', ...extraEnv },
    encoding: 'utf8',
  });

function runHook(adapter, payload) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, 'hook', adapter], {
      env: { ...process.env, ...env.env, FUCKPILOT_NO_HOTKEY: '1' },
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('close', (code) => resolve({ code, out, err }));
    child.stdin.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
  });
}

test('CLI_CATALOG passes assertCatalogComplete and has zh/en parity', () => {
  assertCatalogComplete(CLI_CATALOG, { name: 'cli' });
  assert.deepEqual(Object.keys(CLI_CATALOG.zh).sort(), Object.keys(CLI_CATALOG.en).sort());

  const tEs = createCliT('es-ES');
  const t419 = createCliT('es-419');
  assert.match(tEs('installFoundKey', { source: 'ENV', masked: 'sk-1•••9' }), /ordenador.*\[S\/n\]/);
  assert.match(t419('installFoundKey', { source: 'ENV', masked: 'sk-1•••9' }), /computadora.*\[S\/n\]/);
  assert.match(tEs('installBrowserPrompt'), /\[s\/N\]/);
  assert.match(t419('installBrowserPrompt'), /\[s\/N\]/);
  assert.match(tEs('installNeedKey'), /clave de API \(API key\)/);
  assert.match(tEs('hookStatusRoasted', { agent: 'Codex', crimes: 'Falso' }), /envía comentarios a Codex/);
  assert.match(t419('installHeader'), /putee a la IA/);
  assert.equal(t419('labelSwears'), 'Groserías');
  assert.equal(t419('labelAvg'), 'promedio');
  assert.doesNotMatch(t419('helpText'), /\bbronca|palabrotas|añade|regañ/i);
  assert.doesNotMatch(t419('privacyStrict'), /añade/i);
});

test('no inline language ternaries remain in CLI, doctor, installer, or hooks', () => {
  assertNoInlineLangTernaries([
    path.join(REPO_ROOT, 'bin', 'fuckpilot.mjs'),
    path.join(REPO_ROOT, 'src', 'doctor.mjs'),
    path.join(REPO_ROOT, 'src', 'installer.mjs'),
    path.join(REPO_ROOT, 'src', 'hooks.mjs'),
  ]);
});

test('fuckpilot ui, slang, and lang subcommands update config and print localized confirmations', () => {
  const rUi = cli(['ui', 'es-419']);
  assert.equal(rUi.status, 0, rUi.stderr);
  assert.match(rUi.stdout, /es-419/);
  assert.match(rUi.stdout, /Idioma de la interfaz cambiado/);

  let cfg = JSON.parse(fs.readFileSync(path.join(env.fp, 'config.json'), 'utf8'));
  assert.equal(cfg.uiLanguage, 'es-419');

  const rUiShow = cli(['ui']);
  assert.equal(rUiShow.status, 0, rUiShow.stderr);
  assert.match(rUiShow.stdout, /es-419/);
  assert.match(rUiShow.stdout, /es-ES/);

  const rUiAlias = cli(['ui', 'es']);
  assert.equal(rUiAlias.status, 0, rUiAlias.stderr);
  cfg = JSON.parse(fs.readFileSync(path.join(env.fp, 'config.json'), 'utf8'));
  assert.equal(cfg.uiLanguage, 'es-ES');

  const rUiBad = cli(['ui', 'fr']);
  assert.equal(rUiBad.status, 1);

  const rSlang = cli(['slang', 'AR']);
  assert.equal(rSlang.status, 0, rSlang.stderr);
  assert.match(rSlang.stdout, /AR/);
  cfg = JSON.parse(fs.readFileSync(path.join(env.fp, 'config.json'), 'utf8'));
  assert.equal(cfg.spanishSlang, 'AR');

  const rSlangShow = cli(['slang']);
  assert.equal(rSlangShow.status, 0, rSlangShow.stderr);
  assert.match(rSlangShow.stdout, /AR/);

  const rSlangBad = cli(['slang', 'ZZ']);
  assert.equal(rSlangBad.status, 1);

  const rLangList = cli(['lang']);
  assert.equal(rLangList.status, 0, rLangList.stderr);
  assert.match(rLangList.stdout, /\bes-ES\b/);
  assert.match(rLangList.stdout, /\bes-419\b/);
  assert.match(rLangList.stdout, /\bes\b/);
  assert.match(rLangList.stdout, /\bauto\b/);

  const rLangEs = cli(['lang', 'es-ES']);
  assert.equal(rLangEs.status, 0, rLangEs.stderr);
  assert.match(rLangEs.stdout, /Español \(España\)/);
  cfg = JSON.parse(fs.readFileSync(path.join(env.fp, 'config.json'), 'utf8'));
  assert.equal(cfg.language, 'es-ES');

  const rLang419 = cli(['lang', 'es-419']);
  assert.equal(rLang419.status, 0, rLang419.stderr);
  cfg = JSON.parse(fs.readFileSync(path.join(env.fp, 'config.json'), 'utf8'));
  assert.equal(cfg.language, 'es-419');

  const rLangBad = cli(['lang', 'xx-invalid']);
  assert.equal(rLangBad.status, 1);
});

test('Spanish --help, status, and doctor render localized output and Intl-formatted values', async () => {
  cli(['ui', 'es-419']);
  const help419 = cli(['--help']);
  assert.equal(help419.status, 0, help419.stderr);
  assert.match(help419.stdout, /Automatiza todo/);
  assert.match(help419.stdout, /fuckpilot ui <locale>/);
  assert.match(help419.stdout, /fuckpilot slang <region>/);

  const status419 = cli(['status']);
  assert.equal(status419.status, 0, status419.stderr);
  assert.match(status419.stdout, /Clave de API/);
  assert.match(status419.stdout, /presupuesto/);
  assert.match(status419.stdout, /USD|\$/);

  const docCli = cli(['doctor']);
  assert.equal(docCli.status, 0, docCli.stderr);
  assert.match(docCli.stdout, /Configuración/);
  assert.match(docCli.stdout, /Entorno/);
  assert.match(docCli.stdout, /Taller/);

  const { runDoctor } = await import('../../src/doctor.mjs');
  const repEs = await runDoctor({ locale: 'es-ES' });
  const keyIssue = repEs.issues.find((i) => i.code === 'missing_api_key');
  assert.ok(keyIssue);
  assert.match(keyIssue.message, /clave de API \(API key\)/);

  const repZh = await runDoctor({ locale: 'zh' });
  const keyIssueZh = repZh.issues.find((i) => i.code === 'missing_api_key');
  assert.ok(keyIssueZh);
  assert.match(keyIssueZh.message, /DeepSeek API Key/);
});

test('hooks.mjs outputs localized Spanish statusMessage when roasting Spanish session', async () => {
  const ds = await fakeDeepSeek();
  try {
    const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
    saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, uiLanguage: 'es-ES', language: 'es-ES' });
    saveApiKey('sk-testkeytestkeytestkey');
    const transcript = path.join(env.root, 'es-transcript.jsonl');
    writeClaudeTranscript(transcript, {
      request: 'arregla el error por favor',
      toolCmd: 'npm test',
      toolOut: 'FAIL 1 failed',
      toolError: true,
      final: 'Listo, todo funciona.',
    });
    ds.push({
      verdict: 'roast',
      severity: 4,
      crimes: ['fake_done'],
      evidence: 'npm test falló',
      roast: 'Ni pasaste los tests y ya dices que está listo.',
      demand: 'Ejecuta npm test ahora.',
      summary: 'Falso listo',
    });

    const hookRes = await runHook('claude-code', {
      hook_event_name: 'Stop',
      session_id: 'es-sess-1',
      transcript_path: transcript,
      cwd: env.root,
      stop_hook_active: false,
      last_assistant_message: 'Listo, todo funciona.',
    });
    assert.equal(hookRes.code, 0, hookRes.err);
    const out = JSON.parse(hookRes.out);
    assert.equal(out.decision, 'block');
    assert.match(out.systemMessage, /FuckPilot envía comentarios a Claude Code/);
  } finally {
    await ds.close();
  }
});

test('installer.mjs emits localized logs in Spanish', async () => {
  const { saveConfig } = await import('../../src/config.mjs');
  const { install } = await import('../../src/installer.mjs');
  saveConfig({ uiLanguage: 'es-419' });
  const logs = [];
  await install({
    dev: true,
    autostart: false,
    start: false,
    adapters: [],
    log: (m) => logs.push(m),
  });
  assert.ok(logs.some((l) => l.includes('aplicación:')));
  assert.ok(logs.some((l) => l.includes('prompt de personalidad:')));
});

test('install.ps1 runs from the web and from a file, and detects zh, en, es-ES, es-419 locales', (t) => {
  const strange = fs.readFileSync(PS1, 'utf8').split('\n').findIndex((line) => /[^\x00-\x7f]/.test(line));
  assert.equal(strange, -1, `install.ps1 line ${strange + 1} is not plain ASCII, the top of the file says why`);

  if (process.platform !== 'win32') {
    t.skip('PowerShell 5.1 integration test runs on Windows');
    return;
  }

  const stubSrc = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-ps1-stub-'));
  try {
    fs.mkdirSync(path.join(stubSrc, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(stubSrc, 'bin', 'fuckpilot.mjs'), 'process.exit(0);\n');

    // Piped output is encoded with the console code page (936 on Chinese Windows,
    // 437 on CI). Ask for UTF-8 so the assertion checks the script, not the machine.
    const file = `'${PS1.replace(/'/g, "''")}'`;
    const fromFile = `& ${file}`;
    // What `irm` hands on: every byte of the file, a byte order mark included.
    const fromWeb = `[Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes(${file})) | Invoke-Expression`;
    const greets = (run, uiLang, text) => {
      const out = spawnSync(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
          `[Console]::OutputEncoding = [Text.Encoding]::UTF8; ${run}; exit $LASTEXITCODE`],
        {
          env: {
            ...process.env,
            FUCKPILOT_SOURCE: stubSrc,
            FUCKPILOT_NO_PATH: '1',
            FUCKPILOT_UI_LANG: uiLang,
          },
          encoding: 'utf8',
        }
      );
      assert.equal(out.stderr, '');
      assert.equal(out.status, 0);
      assert.match(out.stdout, text);
    };

    greets(fromWeb, 'zh-CN', /自动化一切，包括你的愤怒/);
    greets(fromFile, 'zh-CN', /自动化一切，包括你的愤怒/);
    greets(fromWeb, 'es-ES', /Automatiza todo\. Incluso tu rabia[^]*Tú programas/);
    greets(fromFile, 'ca-ES', /Automatiza todo\. Incluso tu rabia[^]*Tú programas/);
    greets(fromFile, 'es-MX', /Automatiza todo\. Incluso tu rabia[^]*Tú programas/);
    greets(fromWeb, 'en-US', /Automate everything\. Even your rage/);

    // Verify exact locale normalization table via Resolve-FuckPilotUiLocale
    const psRaw = fs.readFileSync(PS1, 'utf8');
    const fnEnd = psRaw.indexOf('$UiLocale = Resolve-FuckPilotUiLocale');
    const fnOnly = psRaw.slice(0, fnEnd);
    const probePs = spawnSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `${fnOnly}\n@((Resolve-FuckPilotUiLocale @('zh-TW')),(Resolve-FuckPilotUiLocale @('es-ES')),(Resolve-FuckPilotUiLocale @('ca-ES')),(Resolve-FuckPilotUiLocale @('gl-ES')),(Resolve-FuckPilotUiLocale @('eu-ES')),(Resolve-FuckPilotUiLocale @('es-MX')),(Resolve-FuckPilotUiLocale @('es-AR')),(Resolve-FuckPilotUiLocale @('C.UTF-8','en-GB'))) -join ','`,
      ],
      { encoding: 'utf8' }
    );
    assert.equal(probePs.status, 0, probePs.stderr);
    assert.equal(probePs.stdout.trim(), 'zh,es-ES,es-ES,es-ES,es-ES,es-419,es-419,en');
  } finally {
    fs.rmSync(stubSrc, { recursive: true, force: true });
  }
});

function findWorkingBash() {
  const candidates = process.platform === 'win32'
    ? ['C:\\Program Files\\Git\\bin\\bash.exe', 'C:\\Program Files\\Git\\usr\\bin\\bash.exe', 'bash']
    : ['bash'];
  for (const bin of candidates) {
    if (bin !== 'bash' && !fs.existsSync(bin)) continue;
    const probe = spawnSync(bin, ['--version'], { encoding: 'utf8' });
    if (probe.status === 0) return bin;
  }
  return null;
}

test('install.sh has LF endings and detects zh, en, es-ES, es-419 locales', (t) => {
  const shSrc = fs.readFileSync(SH, 'utf8');
  assert.equal(shSrc.includes('\r'), false, 'install.sh must use LF line endings');
  assert.match(shSrc, /FUCKPILOT_UI_LANG/);
  assert.match(shSrc, /LC_ALL/);
  assert.match(shSrc, /LC_MESSAGES/);
  assert.match(shSrc, /es-ES/);
  assert.match(shSrc, /es-419/);

  const bashBin = findWorkingBash();
  if (!bashBin) {
    t.skip('bash is not available in this environment');
    return;
  }

  // Test fp_detect_locale directly in bash across env combinations
  const fnScript = shSrc.split('UI_LOCALE=')[0];
  const checkLocale = (extraEnv) => {
    const r = spawnSync(bashBin, ['-c', `${fnScript}\nfp_detect_locale`], {
      env: { PATH: process.env.PATH, ...extraEnv },
      encoding: 'utf8',
    });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };

  assert.equal(checkLocale({ FUCKPILOT_UI_LANG: 'zh-TW' }), 'zh');
  assert.equal(checkLocale({ LC_ALL: 'es_ES.UTF-8' }), 'es-ES');
  assert.equal(checkLocale({ LC_MESSAGES: 'ca_ES.UTF-8' }), 'es-ES');
  assert.equal(checkLocale({ LANG: 'es_MX.UTF-8' }), 'es-419');
  assert.equal(checkLocale({ LANG: 'C.UTF-8', LC_ALL: 'POSIX' }), 'en');
});

test.after(() => env.cleanup());
