import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import { isolate } from './helpers.mjs';

const env = isolate('quality-phase3');
process.env.FUCKPILOT_NO_HOTKEY = '1';

const {
  computeProsody,
  resolveAutoVoice,
  buildWindowsSsml,
  detectSystemTts,
  createTtsController,
} = await import('../../src/tts.mjs');
const { petSnapshot } = await import('../../src/daemon/snapshot.mjs');
const { MASCOT_MOODS, renderMascotSvg } = await import('../../dashboard/js/mascot.js');
const { createPetController } = await import('../../desktop/src/pet.mjs');

test('computeProsody differentiates explosive, deadpan, and balanced persona archetypes across anger levels', () => {
  const rageCalm = computeProsody({ persona: 'zuan', anger: 0, fireLevel: 3, severity: 3, baseRate: 1.0 });
  const rageFury = computeProsody({ persona: 'cantonese_boss', anger: 95, fireLevel: 5, severity: 5, baseRate: 1.0 });
  assert.equal(rageCalm.styleHint, 'angry_burst');
  assert.equal(rageCalm.emphasis, 'strong');
  assert.equal(rageCalm.pauseMs, 110);
  assert.ok(rageCalm.rate >= 1.08 && rageCalm.rate <= 1.20);
  assert.ok(rageFury.rate > rageCalm.rate && rageFury.rate <= 1.20);
  assert.match(rageFury.pitchPct, /^\+(?:[6-9]|1[0-2])%$/);
  assert.ok(rageFury.browserPitch > 1.0 && rageFury.browserPitch <= 1.35);
  assert.ok(rageFury.espeakPitch > 50 && rageFury.espeakPitch <= 75);

  const deadpan = computeProsody({ persona: 'yin_yang', anger: 80, fireLevel: 4, baseRate: 1.0 });
  assert.equal(deadpan.styleHint, 'deadpan_sarcastic');
  assert.equal(deadpan.emphasis, 'moderate');
  assert.equal(deadpan.pauseMs, 210);
  assert.equal(deadpan.rate, 0.94);
  assert.equal(deadpan.pitchPct, '-6%');
  assert.ok(deadpan.browserPitch >= 0.75 && deadpan.browserPitch < 1.0);
  assert.ok(deadpan.espeakPitch >= 25 && deadpan.espeakPitch < 50);

  const tokyo = computeProsody({ persona: 'tokyo_senpai', anger: 10, fireLevel: 2, baseRate: 1.0 });
  assert.equal(tokyo.styleHint, 'deadpan_sarcastic');
  assert.equal(tokyo.pitchPct, '-4%');

  const balLow = computeProsody({ persona: 'personal', anger: 10, fireLevel: 3, severity: 3, baseRate: 1.0, baseVolume: 85 });
  const balHigh = computeProsody({ persona: 'personal', anger: 85, fireLevel: 5, severity: 5, baseRate: 1.0, baseVolume: 85 });
  assert.equal(balLow.rate, 1.0);
  assert.equal(balLow.pitchPct, '0%');
  assert.equal(balLow.browserPitch, 1.0);
  assert.equal(balLow.espeakPitch, 50);
  assert.ok(balHigh.rate > balLow.rate);
  assert.equal(balHigh.emphasis, 'strong');
  assert.ok(balHigh.browserPitch > 1.0);
});

test('buildWindowsSsml XML-escapes special chars, inserts punctuation breaks, emphasis, and sfwBleep cadence', () => {
  const prosody = computeProsody({ persona: 'zuan', anger: 80, fireLevel: 4 });
  const injected = 'Fix <script> & "attrs" \'single\'! Still broken?';
  const ssml = buildWindowsSsml(injected, { lang: 'en', prosody, sfwBleep: false });

  assert.match(ssml, /^<speak version="1\.0" xmlns="http:\/\/www\.w3\.org\/2001\/10\/synthesis" xml:lang="en-US">/);
  assert.ok(ssml.includes('&lt;script&gt;'));
  assert.ok(ssml.includes('&amp;'));
  assert.ok(ssml.includes('&quot;attrs&quot;'));
  assert.ok(ssml.includes('&apos;single&apos;'));
  assert.ok(!ssml.includes('<script>'));
  assert.ok(ssml.includes(`<emphasis level="${prosody.emphasis}">`));
  assert.ok(ssml.includes(`<break time="${prosody.pauseMs}ms"/>`));

  const bleepSsml = buildWindowsSsml('What the fuck! 妈的别改了，快跑测试。', { lang: 'zh-CN', prosody, sfwBleep: true });
  assert.ok(!/fuck|妈的/i.test(bleepSsml));
  assert.ok(bleepSsml.includes('<break time="40ms"/>beep<break time="40ms"/>'));
  assert.ok(bleepSsml.includes('<break time="40ms"/>哔<break time="40ms"/>'));
});

test('resolveAutoVoice maps cultures across Windows, macOS installed-list guard, and Linux espeak', () => {
  assert.equal(resolveAutoVoice({ platform: 'win32', lang: 'zh-CN' }).culturePrefix, 'zh-CN');
  assert.equal(resolveAutoVoice({ platform: 'win32', lang: 'zh-TW' }).culturePrefix, 'zh-TW');
  assert.equal(resolveAutoVoice({ platform: 'win32', lang: 'yue' }).culturePrefix, 'zh-HK');
  assert.equal(resolveAutoVoice({ platform: 'win32', lang: 'en' }).culturePrefix, 'en');
  assert.equal(resolveAutoVoice({ platform: 'win32', lang: 'ja' }).culturePrefix, 'ja');
  assert.equal(resolveAutoVoice({ platform: 'win32', lang: 'ko' }).culturePrefix, 'ko');

  assert.equal(
    resolveAutoVoice({ platform: 'darwin', lang: 'zh-CN', installedVoices: [{ id: 'Tingting' }, { id: 'Samantha' }] }).voice,
    'Tingting'
  );
  assert.equal(
    resolveAutoVoice({ platform: 'darwin', lang: 'ja', installedVoices: [{ id: 'Samantha' }] }).voice,
    null
  );
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'ko' }).preferredVoice, 'Yuna');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'ko' }).voice, null);

  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'espeak-ng', lang: 'zh-CN' }).voice, 'cmn');
  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'espeak-ng', lang: 'yue' }).voice, 'yue');
  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'espeak', lang: 'en' }).voice, 'en');
  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'espeak-ng', lang: 'ja' }).voice, 'ja');
  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'espeak-ng', lang: 'ko' }).voice, 'ko');
});

test('detectSystemTts caches default probes by platform and custom whichImpl bypasses cache', () => {
  const first = detectSystemTts({ platform: 'win32' });
  const bypassed = detectSystemTts({ platform: 'win32', whichImpl: () => null });
  assert.deepEqual(bypassed, { available: false, backend: 'powershell', bin: null });
  const second = detectSystemTts({ platform: 'win32' });
  assert.deepEqual(second, first);

  const linuxFirst = detectSystemTts({ platform: 'linux' });
  const linuxCustom = detectSystemTts({ platform: 'linux', whichImpl: (c) => (c === 'espeak-ng' ? '/usr/bin/espeak-ng' : null) });
  assert.deepEqual(linuxCustom, { available: true, backend: 'espeak-ng', bin: '/usr/bin/espeak-ng' });
  assert.deepEqual(detectSystemTts({ platform: 'linux' }), linuxFirst);
});

test('custom TTS rejects SSRF endpoints, enforces 15MB response cap, and forwards styleHint & browser pitch', async () => {
  let fetchCalled = false;
  const ctrl = createTtsController({
    platform: 'win32',
    whichImpl: () => 'powershell.exe',
    fetchImpl: async () => {
      fetchCalled = true;
      return { ok: true, arrayBuffer: async () => new Uint8Array(8).buffer };
    },
  });

  for (const badUrl of [
    'http://169.254.169.254/latest/meta-data',
    'https://10.0.0.1/v1/audio/speech',
    'http://evil.example.com/v1/audio/speech',
    'https://user:pass@example.com/tts',
  ]) {
    const res = await ctrl.speak({
      text: '测试拦截',
      config: { tts: { enabled: true, engine: 'custom', endpoint: badUrl } },
    });
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'invalid_endpoint');
  }
  assert.equal(fetchCalled, false);

  const oversizedCtrl = createTtsController({
    platform: 'darwin',
    fetchImpl: async () => ({
      ok: true,
      headers: new Headers({ 'content-length': String(15 * 1024 * 1024 + 1) }),
      arrayBuffer: async () => new Uint8Array(16).buffer,
    }),
  });
  const bigRes = await oversizedCtrl.speak({
    text: '超大音频测试',
    config: { tts: { enabled: true, engine: 'custom', endpoint: 'https://tts.example.com/v1/audio/speech' } },
  });
  assert.equal(bigRes.ok, false);
  assert.equal(bigRes.reason, 'response_too_large');

  const reqBodies = [];
  const events = [];
  const okCtrl = createTtsController({
    platform: 'darwin',
    onEvent: (ev) => events.push(ev),
    spawnImpl: () => {
      const ch = new EventEmitter();
      ch.kill = () => {};
      queueMicrotask(() => ch.emit('exit', 0));
      return ch;
    },
    fetchImpl: async (_url, opts) => {
      reqBodies.push(JSON.parse(opts.body));
      return {
        ok: true,
        headers: new Headers({ 'content-length': '16' }),
        arrayBuffer: async () => Buffer.from('RIFF....WAVEfmt '),
      };
    },
  });
  const okRes = await okCtrl.speak({
    text: '阴阳怪气来一句。',
    persona: 'yin_yang',
    anger: 70,
    config: { tts: { enabled: true, engine: 'custom', endpoint: 'https://tts.example.com/v1/audio/speech' } },
  });
  assert.equal(okRes.ok, true);
  assert.equal(reqBodies[0].instructions, 'deadpan_sarcastic');
  assert.equal(events[0].styleHint, 'deadpan_sarcastic');
  assert.ok(events[0].pitch >= 0.75 && events[0].pitch < 1.0);
});

test('petSnapshot emits watching mood when active session is recent and anger is zero', () => {
  const now = Date.now();
  const watchingSnap = petSnapshot(
    { enabled: true, desktopPet: true, desktopPetClickThrough: true },
    {},
    [],
    { level: 0, activeSession: { agentName: 'Codex', adapter: 'codex', lastSeen: now - 60_000 } },
    null
  );
  assert.equal(watchingSnap.mood, 'watching');

  const staleSnap = petSnapshot(
    { enabled: true, desktopPet: true, desktopPetClickThrough: true },
    {},
    [],
    { level: 0, activeSession: { agentName: 'Codex', adapter: 'codex', lastSeen: now - 6 * 60_000 } },
    null
  );
  assert.equal(staleSnap.mood, 'calm');
});

test('mascot.js renders all 6 moods and speaking state with unique SVG gradient IDs and zero inline scripts', () => {
  const expectedMoods = ['paused', 'calm', 'watching', 'annoyed', 'furious', 'exploding'];
  assert.deepEqual(Object.keys(MASCOT_MOODS), expectedMoods);

  const allIds = new Set();
  for (const mood of expectedMoods) {
    const idleSvg = renderMascotSvg(mood, { speaking: false });
    const speakSvg = renderMascotSvg(mood, { speaking: true });
    assert.match(idleSvg, new RegExp(`data-mascot-mood="${mood}"`));
    assert.match(speakSvg, /class="pet-mouth-speaking"/);
    assert.ok(!/<script/i.test(idleSvg) && !/\bon\w+=/i.test(idleSvg));

    for (const svg of [idleSvg, speakSvg]) {
      for (const m of svg.matchAll(/\bid="([^"]+)"/g)) {
        assert.equal(allIds.has(m[1]), false, `duplicate SVG id detected: ${m[1]}`);
        allIds.add(m[1]);
      }
    }
  }

  const petHtml = fs.readFileSync('dashboard/pet.html', 'utf8');
  const scriptTags = [...petHtml.matchAll(/<script\b([^>]*)>/gi)];
  assert.equal(scriptTags.length, 1);
  assert.match(scriptTags[0][1], /\bsrc="pet\.js"/i);
});

test('desktop/src/pet.mjs clamps on display changes, fades in safely, and removes listeners on destroy', async () => {
  const screenEmitter = new EventEmitter();
  let workArea = { x: 0, y: 0, width: 1920, height: 1040 };
  const fakeScreen = {
    on: (ev, fn) => screenEmitter.on(ev, fn),
    off: (ev, fn) => screenEmitter.off(ev, fn),
    removeListener: (ev, fn) => screenEmitter.removeListener(ev, fn),
    getPrimaryDisplay: () => ({ workArea }),
    getDisplayMatching: () => ({ workArea }),
  };

  let winPos = [0, 0];
  let visible = false;
  const opacities = [];
  class FakeWin {
    constructor(opts) {
      winPos = [opts.x, opts.y];
      this.webContents = { on: () => {}, setWindowOpenHandler: () => {} };
    }
    setAlwaysOnTop() {}
    setIgnoreMouseEvents() {}
    setOpacity(v) { opacities.push(v); }
    setPosition(x, y) { winPos = [x, y]; }
    getPosition() { return winPos; }
    showInactive() { visible = true; }
    hide() { visible = false; }
    isVisible() { return visible; }
    isDestroyed() { return false; }
    loadURL() { return Promise.resolve(); }
    on() {}
    destroy() { visible = false; }
  }

  let cfg = { desktopPet: true, desktopPetClickThrough: true, desktopPetPosition: { x: 1450, y: 800 } };
  const ctrl = createPetController({
    BrowserWindow: FakeWin,
    screen: fakeScreen,
    dashboardOrigin: 'http://127.0.0.1:2333',
    getConfig: () => cfg,
    saveConfig: (patch) => { cfg = { ...cfg, ...patch }; },
    smokeTest: false,
  });

  ctrl.sync();
  assert.equal(screenEmitter.listenerCount('display-metrics-changed'), 1);
  assert.equal(screenEmitter.listenerCount('display-removed'), 1);
  assert.equal(opacities[0], 0);
  await new Promise((r) => setTimeout(r, 180));
  assert.equal(opacities.at(-1), 1);

  workArea = { x: 0, y: 0, width: 1280, height: 720 };
  screenEmitter.emit('display-removed');
  assert.deepEqual(winPos, [1280 - 430, 720 - 184]);
  assert.deepEqual(cfg.desktopPetPosition, { x: 1280 - 430, y: 720 - 184 });

  ctrl.destroy();
  assert.equal(screenEmitter.listenerCount('display-metrics-changed'), 0);
  assert.equal(screenEmitter.listenerCount('display-removed'), 0);
});

test.after(() => {
  env.cleanup();
});
