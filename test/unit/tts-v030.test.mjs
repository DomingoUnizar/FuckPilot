import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { isolate, fakeDeepSeek } from './helpers.mjs';

const env = isolate('tts-v030');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const ds = await fakeDeepSeek();
const { fpPaths } = await import('../../src/paths.mjs');
const { loadConfig, saveConfig, getTtsApiKey, saveTtsApiKey } = await import('../../src/config.mjs');
const { isInQuietHours, prepareSpeechText, detectSystemTts, listVoices, createTtsController } = await import('../../src/tts.mjs');
const { startServer, exportSnapshot } = await import('../../src/daemon/server.mjs');
const { createTray } = await import('../../desktop/src/tray.mjs');

function makeFakeChild({ autoExitMs = 0, exitCode = 0 } = {}) {
  const child = new EventEmitter();
  child.killed = false;
  child.stdin = { written: '', write(s) { this.written += s; }, end() {} };
  child.kill = () => {
    child.killed = true;
    queueMicrotask(() => child.emit('exit', null));
  };
  if (autoExitMs > 0) {
    setTimeout(() => {
      if (!child.killed) child.emit('exit', exitCode);
    }, autoExitMs).unref();
  }
  return child;
}

test('isInQuietHours handles disabled, same-day, and overnight ranges accurately', () => {
  assert.equal(isInQuietHours(null), false);
  assert.equal(isInQuietHours({ enabled: false, start: '23:00', end: '08:00' }, new Date(2026, 0, 1, 23, 30)), false);

  const overnight = { enabled: true, start: '23:00', end: '08:00' };
  assert.equal(isInQuietHours(overnight, new Date(2026, 0, 1, 23, 0)), true);
  assert.equal(isInQuietHours(overnight, new Date(2026, 0, 2, 2, 15)), true);
  assert.equal(isInQuietHours(overnight, new Date(2026, 0, 2, 7, 59)), true);
  assert.equal(isInQuietHours(overnight, new Date(2026, 0, 2, 8, 0)), false);
  assert.equal(isInQuietHours(overnight, new Date(2026, 0, 2, 14, 0)), false);

  const sameDay = { enabled: true, start: '09:00', end: '17:30' };
  assert.equal(isInQuietHours(sameDay, new Date(2026, 0, 1, 8, 59)), false);
  assert.equal(isInQuietHours(sameDay, new Date(2026, 0, 1, 9, 0)), true);
  assert.equal(isInQuietHours(sameDay, new Date(2026, 0, 1, 17, 29)), true);
  assert.equal(isInQuietHours(sameDay, new Date(2026, 0, 1, 17, 30)), false);
});

test('prepareSpeechText strips FuckPilot tags, markdown, URLs, optionally bleeps, and clips cleanly', () => {
  const raw = '[FuckPilot 代骂] **操**，看看 [这个链接](https://example.com/a/b) 和 `npm test` https://foo.example/bar 傻逼吧你';
  assert.equal(prepareSpeechText(raw, { sfwBleep: false }), '操，看看 这个链接 和 npm test 傻逼吧你');

  const bleeped = prepareSpeechText('[FuckPilot roast] What the fuck is this bullshit? 妈的别操作了', { sfwBleep: true });
  assert.ok(!/fuck|bullshit|妈的/i.test(bleeped));
  assert.match(bleeped, /beep/);
  assert.match(bleeped, /哔/);
  assert.match(bleeped, /操作/);

  const longText = 'word '.repeat(80).trim();
  const clipped = prepareSpeechText(longText, { maxLen: 50 });
  assert.ok(clipped.length <= 50);
  assert.ok(clipped.length >= 40);
});

test('detectSystemTts and listVoices handle platforms and failures safely', async () => {
  assert.deepEqual(
    detectSystemTts({ platform: 'win32', whichImpl: (b) => (b === 'powershell.exe' ? 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' : null) }),
    { available: true, backend: 'powershell', bin: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe' }
  );
  assert.deepEqual(
    detectSystemTts({ platform: 'darwin', whichImpl: (b) => (b === '/usr/bin/say' ? '/usr/bin/say' : null) }),
    { available: true, backend: 'say', bin: '/usr/bin/say' }
  );
  assert.deepEqual(
    detectSystemTts({ platform: 'linux', whichImpl: (b) => (b === 'espeak' ? '/usr/bin/espeak' : null) }),
    { available: true, backend: 'espeak', bin: '/usr/bin/espeak' }
  );
  assert.deepEqual(
    detectSystemTts({ platform: 'linux', whichImpl: () => null }),
    { available: false, backend: null, bin: null }
  );

  const winVoices = await listVoices({
    platform: 'win32',
    whichImpl: () => 'powershell.exe',
    execFileImpl: (_bin, _args, _opts, cb) => cb(null, 'Microsoft Huihui Desktop\tzh-CN\r\nMicrosoft Zira Desktop\ten-US\r\n'),
  });
  assert.deepEqual(winVoices, [
    { id: 'auto', name: 'Auto', lang: '' },
    { id: 'Microsoft Huihui Desktop', name: 'Microsoft Huihui Desktop', lang: 'zh-CN' },
    { id: 'Microsoft Zira Desktop', name: 'Microsoft Zira Desktop', lang: 'en-US' },
  ]);

  const macVoices = await listVoices({
    platform: 'darwin',
    whichImpl: () => '/usr/bin/say',
    execFileImpl: (_bin, _args, _opts, cb) => cb(null, 'Tingting            zh_CN    # 您好\nSamantha            en_US    # Hello\n'),
  });
  assert.equal(macVoices[1].id, 'Tingting');
  assert.equal(macVoices[1].lang, 'zh-CN');

  const failingVoices = await listVoices({
    platform: 'darwin',
    whichImpl: () => '/usr/bin/say',
    execFileImpl: (_bin, _args, _opts, cb) => cb(new Error('timeout')),
  });
  assert.deepEqual(failingVoices, [{ id: 'auto', name: 'Auto', lang: '' }]);
});

test('system TTS passes dangerous text safely via env/positional args with shell:false', async () => {
  const nasty = '$(calc) `whoami "quoted" ; rm -rf /';

  // win32: text goes only into env.FP_TTS_TEXT, never in args
  const winCalls = [];
  const winCtrl = createTtsController({
    platform: 'win32',
    whichImpl: () => 'powershell.exe',
    spawnImpl: (bin, args, opts) => {
      winCalls.push({ bin, args, opts });
      return makeFakeChild({ autoExitMs: 20 });
    },
  });
  await winCtrl.speak({
    text: nasty,
    anger: 70,
    config: { tts: { enabled: true, engine: 'system', rate: 1.0, volume: 90, voice: 'auto' } },
  });
  assert.equal(winCalls.length, 1);
  assert.equal(winCalls[0].opts.shell, false);
  assert.equal(winCalls[0].opts.env.FP_TTS_TEXT, nasty);
  assert.ok(!winCalls[0].args.join(' ').includes('$(calc)'));
  assert.ok(!winCalls[0].args.join(' ').includes('whoami'));
  winCtrl.stop();

  // darwin: positional args to /usr/bin/say, shell:false
  const macCalls = [];
  const macCtrl = createTtsController({
    platform: 'darwin',
    whichImpl: () => '/usr/bin/say',
    spawnImpl: (bin, args, opts) => {
      macCalls.push({ bin, args, opts });
      return makeFakeChild({ autoExitMs: 20 });
    },
  });
  await macCtrl.speak({
    text: nasty,
    config: { tts: { enabled: true, engine: 'system', rate: 1.2, voice: 'Tingting' } },
  });
  assert.equal(macCalls[0].bin, '/usr/bin/say');
  assert.equal(macCalls[0].opts.shell, false);
  assert.deepEqual(macCalls[0].args, ['-r', '210', '-v', 'Tingting', nasty]);
  macCtrl.stop();

  // linux: positional args with -- separator, shell:false
  const linCalls = [];
  const linCtrl = createTtsController({
    platform: 'linux',
    whichImpl: (b) => (b === 'espeak-ng' ? '/usr/bin/espeak-ng' : null),
    spawnImpl: (bin, args, opts) => {
      linCalls.push({ bin, args, opts });
      return makeFakeChild({ autoExitMs: 20 });
    },
  });
  await linCtrl.speak({
    text: nasty,
    config: { tts: { enabled: true, engine: 'system', rate: 1.0, volume: 80, voice: 'zh' } },
  });
  assert.equal(linCalls[0].bin, '/usr/bin/espeak-ng');
  assert.equal(linCalls[0].opts.shell, false);
  assert.deepEqual(linCalls[0].args, ['-s', '160', '-a', '160', '-v', 'zh', '--', nasty]);
  linCtrl.stop();
});

test('custom OpenAI-compatible HTTP TTS streams wav, plays it, and cleans temp file in finally', async () => {
  const requests = [];
  let failHttp = false;
  const ttsSrv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push({ headers: req.headers, body: JSON.parse(body || '{}') });
      if (failHttp) {
        res.writeHead(500);
        return res.end('boom');
      }
      res.writeHead(200, { 'Content-Type': 'audio/wav' });
      res.end(Buffer.from('RIFF....WAVEfmt '));
    });
  });
  await new Promise((r) => ttsSrv.listen(0, '127.0.0.1', r));
  const endpoint = `http://127.0.0.1:${ttsSrv.address().port}/v1/audio/speech`;

  const observedTempFiles = [];
  const ctrl = createTtsController({
    platform: 'darwin',
    spawnImpl: (_bin, args) => {
      observedTempFiles.push({ path: args[0], existsDuringPlay: fs.existsSync(args[0]) });
      return makeFakeChild({ autoExitMs: 10 });
    },
  });

  try {
    const okRes = await ctrl.speak({
      text: '怎么又没跑测试？',
      config: { tts: { enabled: true, engine: 'custom', endpoint, model: 'kokoro-1', voice: 'af_bella', rate: 1.1 } },
      apiKey: 'sk-testkeytestkeytestkey',
    });
    assert.equal(okRes.ok, true);
    assert.equal(requests.length, 1);
    assert.equal(requests[0].headers.authorization, 'Bearer sk-testkeytestkeytestkey');
    assert.equal(requests[0].body.model, 'kokoro-1');
    assert.equal(requests[0].body.response_format, 'wav');
    assert.equal(observedTempFiles.length, 1);
    assert.equal(observedTempFiles[0].existsDuringPlay, true);
    assert.equal(fs.existsSync(observedTempFiles[0].path), false, 'temp wav must be removed in finally');

    failHttp = true;
    const errRes = await ctrl.speak({
      text: '测试失败也要清理',
      config: { tts: { enabled: true, engine: 'custom', endpoint } },
    });
    assert.equal(errRes.ok, false);
    assert.equal(errRes.reason, 'http_error');
    const leftover = fs.readdirSync(os.tmpdir()).filter((f) => f.startsWith(`fuckpilot-tts-${process.pid}-`));
    assert.equal(leftover.length, 0);
  } finally {
    await new Promise((r) => ttsSrv.close(r));
  }
});

test('anti-overlap: starting a new utterance stops the active child first', async () => {
  const children = [];
  const events = [];
  const ctrl = createTtsController({
    platform: 'win32',
    whichImpl: () => 'powershell.exe',
    onEvent: (ev) => events.push(ev),
    spawnImpl: () => {
      const ch = makeFakeChild();
      children.push(ch);
      return ch;
    },
  });

  await ctrl.speak({
    text: '第一句还没骂完',
    config: { tts: { enabled: true, engine: 'system' } },
  });
  assert.equal(children.length, 1);
  assert.equal(children[0].killed, false);

  await ctrl.speak({
    text: '第二句直接顶掉',
    config: { tts: { enabled: true, engine: 'system' } },
  });
  assert.equal(children.length, 2);
  assert.equal(children[0].killed, true);
  assert.equal(children[1].killed, false);
  assert.ok(events.some((e) => e.speaking === false));

  ctrl.stop();
  assert.equal(children[1].killed, true);
  assert.equal(ctrl.getStatus().speaking, false);
});

test('config & daemon: ttsApiKey stays in secrets.json only and TTS routes work', async () => {
  saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 0, tts: { enabled: false, engine: 'browser', rate: 1.5, apiKey: 'sk-testkeytestkeytestkey' } });
  const rawCfg = JSON.parse(fs.readFileSync(fpPaths().config, 'utf8'));
  assert.equal(rawCfg.tts.apiKey, undefined, 'ttsApiKey must never be stored in config.json');
  assert.equal(loadConfig().tts.rate, 1.5);

  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  const H = { 'x-fuckpilot-token': srv.token, 'Content-Type': 'application/json' };

  try {
    const keyRes = await (await fetch(`${base}/api/tts/key`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ apiKey: 'sk-testkeytestkeytestkey' }),
    })).json();
    assert.equal(keyRes.ok, true);
    assert.equal(keyRes.hasApiKey, true);
    assert.equal(getTtsApiKey().key, 'sk-testkeytestkeytestkey');

    const stateRes = await (await fetch(`${base}/api/state`, { headers: H })).json();
    assert.equal(stateRes.tts.hasApiKey, true);
    assert.ok(!JSON.stringify(stateRes).includes('sk-testkeytestkeytestkey'), 'raw ttsApiKey must never appear in publicState');

    const voicesRes = await (await fetch(`${base}/api/tts/voices`, { headers: H })).json();
    assert.equal(voicesRes.ok, true);
    assert.ok(Array.isArray(voicesRes.voices));
    assert.equal(voicesRes.voices[0].id, 'auto');

    const testRes = await (await fetch(`${base}/api/tts/test`, {
      method: 'POST',
      headers: H,
      body: JSON.stringify({ text: '试听一句吐槽', tts: { engine: 'browser' } }),
    })).json();
    assert.equal(testRes.ok, true);
    assert.equal(testRes.browserSpeak, true);

    const stopRes = await (await fetch(`${base}/api/tts/stop`, {
      method: 'POST',
      headers: H,
      body: '{}',
    })).json();
    assert.equal(stopRes.ok, true);
    assert.equal(stopRes.status.speaking, false);

    const snapDir = path.join(env.root, 'snap-tts');
    exportSnapshot(snapDir, { redact: true });
    const snapRaw = fs.readFileSync(path.join(snapDir, 'state.json'), 'utf8');
    assert.ok(!snapRaw.includes('sk-testkeytestkeytestkey'));
    saveTtsApiKey('');
  } finally {
    await srv.close();
  }
});

test('tray: renders bilingual TTS toggle and stop speaking callbacks', async () => {
  let template = [];
  class FakeTray {
    setImage() {}
    setToolTip() {}
    setContextMenu(m) { template = m; }
    on() {}
    destroy() {}
  }
  const FakeMenu = { buildFromTemplate: (t) => t };
  const FakeImage = { createFromPath: () => ({}) };

  let cfg = { enabled: true, fireLevel: 5, uiLanguage: 'zh', tts: { enabled: true } };
  const calls = [];
  const ctrl = await createTray({
    coreDir: path.resolve('.'),
    Tray: FakeTray,
    Menu: FakeMenu,
    nativeImage: FakeImage,
    getConfig: () => cfg,
    getState: () => ({ hasKey: true, todayRoasts: 0, anger: { level: 0 } }),
    onToggleTts: (v) => calls.push(['tts', v]),
    onStopTts: () => calls.push(['stop']),
  });

  const zhTts = template.find((i) => i.label === '语音代骂');
  const zhStop = template.find((i) => i.label === '停止朗读');
  assert.ok(zhTts && zhTts.type === 'checkbox' && zhTts.checked === true);
  assert.ok(zhStop);
  zhTts.click();
  zhStop.click();
  assert.deepEqual(calls, [['tts', false], ['stop']]);

  cfg = { enabled: true, fireLevel: 5, uiLanguage: 'en', tts: { enabled: false } };
  ctrl.refresh();
  const enTts = template.find((i) => i.label === 'Voice Roast (TTS)');
  const enStop = template.find((i) => i.label === 'Stop Speaking');
  assert.ok(enTts && enTts.checked === false);
  assert.ok(enStop);
});

test('cli: fuckpilot tts on|off|status and --version match package.json in isolated home', () => {
  const pkgVersion = JSON.parse(fs.readFileSync('package.json', 'utf8')).version;
  const runCli = (args, lang = 'zh-CN') => execFileSync(process.execPath, ['bin/fuckpilot.mjs', ...args], {
    env: { ...process.env, ...env.env, FUCKPILOT_UI_LANG: lang },
    encoding: 'utf8',
  });

  assert.equal(runCli(['--version']).trim(), pkgVersion);
  assert.match(runCli(['help'], 'zh-CN'), /fuckpilot tts/);
  assert.match(runCli(['help'], 'en'), /fuckpilot tts/);

  assert.match(runCli(['tts', 'on']), /语音代骂已开启/);
  assert.equal(loadConfig().tts.enabled, true);
  assert.match(runCli(['tts', 'status']), /已开启/);
  assert.match(runCli(['tts', 'off']), /语音代骂已关闭/);
  assert.equal(loadConfig().tts.enabled, false);
  assert.match(runCli(['tts', 'status'], 'en'), /Voice Roast \(TTS\)/);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
