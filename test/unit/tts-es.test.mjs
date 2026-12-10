import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import {
  normalizeLangTag,
  prepareSpeechText,
  resolveAutoVoice,
  buildWindowsSsml,
  hasVoiceForVariant,
  createTtsController,
} from '../../src/tts.mjs';

function makeFakeChild({ autoExitMs = 10, exitCode = 0 } = {}) {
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

test('normalizeLangTag maps Iberian tags to es-ES and LatAm tags to es-419', () => {
  for (const tag of ['es-ES', 'es_ES', 'es-es', 'es', 'ca', 'ca-ES', 'gl', 'gl-ES', 'eu', 'eu-ES']) {
    assert.equal(normalizeLangTag(tag), 'es-ES', `${tag} -> es-ES`);
  }
  for (const tag of ['es-419', 'es-MX', 'es_MX', 'es-AR', 'es-US', 'es-CO', 'es-CL', 'es-PE', 'es_AR.UTF-8']) {
    assert.equal(normalizeLangTag(tag), 'es-419', `${tag} -> es-419`);
  }
  assert.equal(normalizeLangTag('zh-CN'), 'zh-CN');
  assert.equal(normalizeLangTag('zh-TW'), 'zh-TW');
  assert.equal(normalizeLangTag('yue'), 'yue');
  assert.equal(normalizeLangTag('en-GB'), 'en-US');
  assert.equal(normalizeLangTag('auto'), 'zh-CN');
});

test('resolveAutoVoice selects Spanish voices and cultures per platform and slang', () => {
  // Windows culture priority lists
  const winEs = resolveAutoVoice({ platform: 'win32', lang: 'es-ES' });
  assert.equal(winEs.lang, 'es-ES');
  assert.deepEqual(winEs.cultures, ['es-ES', 'es']);
  assert.equal(winEs.ssmlLang, 'es-ES');

  const winMx = resolveAutoVoice({ platform: 'win32', lang: 'es-419', slang: 'MX' });
  assert.deepEqual(winMx.cultures, ['es-MX', 'es-US', 'es-419', 'es']);
  assert.equal(winMx.ssmlLang, 'es-MX');

  const winAr = resolveAutoVoice({ platform: 'win32', lang: 'es-419', slang: 'AR' });
  assert.deepEqual(winAr.cultures, ['es-AR', 'es-UY', 'es-MX', 'es-US', 'es-419', 'es']);
  assert.equal(winAr.ssmlLang, 'es-AR');

  const winCo = resolveAutoVoice({ platform: 'win32', lang: 'es-419', slang: 'CO' });
  assert.deepEqual(winCo.cultures, ['es-CO', 'es-MX', 'es-US', 'es-419', 'es']);
  assert.equal(winCo.ssmlLang, 'es-CO');

  const winCl = resolveAutoVoice({ platform: 'win32', lang: 'es-419', slang: 'CL' });
  assert.deepEqual(winCl.cultures, ['es-CL', 'es-MX', 'es-US', 'es-419', 'es']);
  assert.equal(winCl.ssmlLang, 'es-CL');

  // macOS slang voices and fallbacks
  const macVoicesAll = [
    { id: 'Monica', lang: 'es-ES' },
    { id: 'Jorge', lang: 'es-ES' },
    { id: 'Paulina', lang: 'es-MX' },
    { id: 'Juan', lang: 'es-MX' },
    { id: 'Diego', lang: 'es-AR' },
    { id: 'Soledad', lang: 'es-CO' },
    { id: 'Francisca', lang: 'es-CL' },
  ];
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-ES', installedVoices: macVoicesAll }).voice, 'Monica');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-ES', installedVoices: [{ id: 'Jorge', lang: 'es-ES' }] }).voice, 'Jorge');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', slang: 'MX', installedVoices: macVoicesAll }).voice, 'Paulina');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', slang: 'MX', installedVoices: [{ id: 'Juan', lang: 'es-MX' }] }).voice, 'Juan');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', slang: 'AR', installedVoices: macVoicesAll }).voice, 'Diego');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', slang: 'CO', installedVoices: macVoicesAll }).voice, 'Soledad');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', slang: 'CL', installedVoices: macVoicesAll }).voice, 'Francisca');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', slang: 'neutral', installedVoices: macVoicesAll }).voice, 'Paulina');

  // macOS prefers non-es-ES voice over es-ES for es-419 when preferred voice is absent
  const onlyMonicaAndSabina = [
    { id: 'Monica', lang: 'es-ES' },
    { id: 'Sabina', lang: 'es-MX' },
  ];
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', slang: 'AR', installedVoices: onlyMonicaAndSabina }).voice, 'Sabina');
  assert.equal(resolveAutoVoice({ platform: 'darwin', lang: 'es-419', installedVoices: [{ id: 'Monica', lang: 'es-ES' }] }).voice, 'Monica');

  // Linux espeak-ng / espeak / spd-say
  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'espeak-ng', lang: 'es-ES' }).voice, 'es');
  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'espeak', lang: 'es-419' }).voice, 'es-419');
  assert.equal(resolveAutoVoice({ platform: 'linux', backend: 'spd-say', lang: 'es-419' }).voice, null);
});

test('prepareSpeechText bleeps Spanish swears with piii while preserving safe words and zh/en bleeps', () => {
  const esText = '¡Joder, qué mierda! Hostia, coño, gilipollas, capullo, cabrón, pendejo, güey, boludo, pelotudo, carajo, puta, hijueputa, malparido, gonorrea, conchetumare, weón, hueón, culiao, chingada, verga, no mames, cagarla.';
  const bleepedEs = prepareSpeechText(esText, { sfwBleep: true, lang: 'es-419' });
  assert.ok(!/joder|mierda|hostia|coño|gilipollas|capullo|cabr[oó]n|pendejo|güey|boludo|pelotudo|carajo|puta|hijueputa|malparido|gonorrea|conchetumare|we[oó]n|hue[oó]n|culiao|chingada|verga|no mames|cagarla/i.test(bleepedEs));
  assert.match(bleepedEs, /\bpiii\b/);
  assert.ok(!/\bbeep\b/.test(bleepedEs));

  // Works even when lang is omitted
  const autoDetectedEs = prepareSpeechText('No mames güey, deja de hacer esta mierda', { sfwBleep: true });
  assert.equal(autoDetectedEs, 'piii piii, deja de hacer esta piii');

  // Does not false-positive on safe Spanish/English words
  const safe = 'La computadora tiene input, output, put, diputado, Chicago y cargador.';
  assert.equal(prepareSpeechText(safe, { sfwBleep: true, lang: 'es-ES' }), safe);

  // Mixed zh + en + es keeps language-appropriate bleep tokens
  const mixed = prepareSpeechText('What the fuck 妈的 joder', { sfwBleep: true });
  assert.equal(mixed, 'What the beep 哔 piii');
});

test('buildWindowsSsml uses variant/slang xml:lang and wraps piii bleeps with breaks', () => {
  const ssmlEs = buildWindowsSsml('¡Joder, qué desastre!', { lang: 'es-ES', sfwBleep: true });
  assert.match(ssmlEs, /xml:lang="es-ES"/);
  assert.match(ssmlEs, /<break time="40ms"\/>piii<break time="40ms"\/>/);
  assert.match(ssmlEs, /<emphasis level="/);

  const ssmlAr = buildWindowsSsml('¡Boludo, mirá esto!', { lang: 'es-419', slang: 'AR', sfwBleep: true });
  assert.match(ssmlAr, /xml:lang="es-AR"/);
  assert.match(ssmlAr, /<break time="40ms"\/>piii<break time="40ms"\/>/);

  const ssmlCo = buildWindowsSsml('Parce, qué pasa', { lang: 'es-419', slang: 'CO' });
  assert.match(ssmlCo, /xml:lang="es-CO"/);

  const ssmlCl = buildWindowsSsml('Weón, arregla esto', { lang: 'es-419', slang: 'CL', sfwBleep: true });
  assert.match(ssmlCl, /xml:lang="es-CL"/);
  assert.match(ssmlCl, /<break time="40ms"\/>piii<break time="40ms"\/>/);
});

test('system TTS passes ordered FP_TTS_LANG culture list and browser TTS emits Spanish hint metadata', async () => {
  const winCalls = [];
  const winCtrl = createTtsController({
    platform: 'win32',
    whichImpl: () => 'powershell.exe',
    slang: 'AR',
    spawnImpl: (bin, args, opts) => {
      winCalls.push({ bin, args, opts });
      return makeFakeChild();
    },
  });

  await winCtrl.speak({
    text: 'Che boludo, otra vez lo mismo!',
    lang: 'es-419',
    config: { tts: { enabled: true, engine: 'system', sfwBleep: true, voice: 'auto' } },
  });
  assert.equal(winCalls.length, 1);
  assert.equal(winCalls[0].opts.env.FP_TTS_LANG, 'es-AR;es-UY;es-MX;es-US;es-419;es');
  assert.equal(winCalls[0].opts.env.FP_TTS_VOICE, 'auto');
  assert.match(winCalls[0].opts.env.FP_TTS_SSML, /xml:lang="es-AR"/);
  assert.match(winCalls[0].opts.env.FP_TTS_SSML, /<break time="40ms"\/>piii<break time="40ms"\/>/);
  winCtrl.stop();

  // PowerShell script syntax and culture-matching loop execute cleanly on Windows
  if (process.platform === 'win32') {
    execFileSync(winCalls[0].bin, winCalls[0].args, {
      env: {
        ...process.env,
        FP_TTS_LANG: 'es-AR;es-UY;es-MX;es-US;es-419;es',
        FP_TTS_VOICE: 'auto',
        FP_TTS_RATE: '0',
        FP_TTS_VOLUME: '85',
        FP_TTS_SSML: '',
        FP_TTS_TEXT: '',
      },
      stdio: 'ignore',
      windowsHide: true,
    });
  }

  // Browser speech hint metadata
  const events = [];
  const browserCtrl = createTtsController({
    onEvent: (ev) => events.push(ev),
  });
  const res = await browserCtrl.speak({
    text: '¡Qué chapuza, tío!',
    lang: 'es-419',
    slang: 'CO',
    config: { tts: { enabled: true, engine: 'browser' } },
  });
  assert.equal(res.ok, true);
  assert.equal(res.browserSpeak, true);
  assert.equal(res.lang, 'es-CO');
  assert.equal(res.langVariant, 'es-419');
  assert.equal(res.slang, 'CO');
  assert.deepEqual(res.langHints, ['es-CO', 'es-MX', 'es-US', 'es-419', 'es']);
  assert.equal(events[0].lang, 'es-CO');
  assert.equal(events[0].langVariant, 'es-419');
  assert.equal(events[0].slang, 'CO');
  browserCtrl.stop();
});

test('custom cloud TTS appends regional Spanish accent instructions on top of styleHint', async () => {
  const requests = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      requests.push(JSON.parse(body || '{}'));
      res.writeHead(200, { 'Content-Type': 'audio/wav' });
      res.end(Buffer.from('RIFF....WAVEfmt '));
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const endpoint = `http://127.0.0.1:${srv.address().port}/v1/audio/speech`;

  const ctrl = createTtsController({
    platform: 'darwin',
    spawnImpl: () => makeFakeChild({ autoExitMs: 5 }),
  });

  try {
    const cases = [
      { lang: 'es-ES', slang: undefined, expected: 'español de España, acento peninsular' },
      { lang: 'es-419', slang: 'MX', expected: 'español mexicano' },
      { lang: 'es-419', slang: 'AR', expected: 'español rioplatense' },
      { lang: 'es-419', slang: 'CO', expected: 'español colombiano (paisa/bogotano neutro)' },
      { lang: 'es-419', slang: 'CL', expected: 'español chileno' },
      { lang: 'es-419', slang: 'neutral', expected: 'español latinoamericano neutro' },
    ];
    for (const c of cases) {
      const r = await ctrl.speak({
        text: 'Prueba de voz',
        lang: c.lang,
        slang: c.slang,
        persona: 'zuan',
        anger: 80,
        config: { tts: { enabled: true, engine: 'custom', endpoint } },
      });
      assert.equal(r.ok, true);
      const last = requests.at(-1);
      assert.match(last.instructions, /^angry_burst/);
      assert.ok(last.instructions.includes(c.expected), `${c.lang}/${c.slang}: ${last.instructions}`);
    }

    // Non-Spanish keeps plain styleHint
    await ctrl.speak({
      text: 'Test message',
      lang: 'en-US',
      persona: 'zuan',
      anger: 80,
      config: { tts: { enabled: true, engine: 'custom', endpoint } },
    });
    assert.equal(requests.at(-1).instructions, 'angry_burst');
  } finally {
    await new Promise((r) => srv.close(r));
  }
});

test('hasVoiceForVariant distinguishes es-ES vs LatAm es-* and ignores auto', () => {
  const autoOnly = [{ id: 'auto', name: 'Auto', lang: '' }];
  assert.equal(hasVoiceForVariant(autoOnly, { lang: 'es-ES' }), false);
  assert.equal(hasVoiceForVariant(autoOnly, { lang: 'es-419' }), false);

  const onlyEsEs = [
    { id: 'auto', name: 'Auto', lang: '' },
    { id: 'Microsoft Helena Desktop', name: 'Microsoft Helena Desktop', lang: 'es-ES' },
  ];
  assert.equal(hasVoiceForVariant(onlyEsEs, { lang: 'es-ES' }), true);
  assert.equal(hasVoiceForVariant(onlyEsEs, { lang: 'es-419' }), false);
  assert.equal(hasVoiceForVariant(onlyEsEs, { lang: 'es-419', slang: 'MX' }), false);

  const onlyLatam = [
    { id: 'auto', name: 'Auto', lang: '' },
    { id: 'Microsoft Sabina Desktop', name: 'Microsoft Sabina Desktop', lang: 'es-MX' },
  ];
  assert.equal(hasVoiceForVariant(onlyLatam, { lang: 'es-ES' }), false);
  assert.equal(hasVoiceForVariant(onlyLatam, { lang: 'es-419' }), true);
  assert.equal(hasVoiceForVariant(onlyLatam, { lang: 'es-419', slang: 'AR' }), true);

  const bareEs = [
    { id: 'auto', name: 'Auto', lang: '' },
    { id: 'es', name: 'spanish', lang: 'es' },
  ];
  assert.equal(hasVoiceForVariant(bareEs, { lang: 'es-ES' }), true);
  assert.equal(hasVoiceForVariant(bareEs, { lang: 'es-419' }), true);

  const onlyEn = [
    { id: 'auto', name: 'Auto', lang: '' },
    { id: 'Microsoft Zira Desktop', name: 'Microsoft Zira Desktop', lang: 'en-US' },
  ];
  assert.equal(hasVoiceForVariant(onlyEn, { lang: 'es-ES' }), false);
  assert.equal(hasVoiceForVariant(onlyEn, { lang: 'es-419' }), false);
  assert.equal(hasVoiceForVariant(onlyEn, { lang: 'en-US' }), true);
});
