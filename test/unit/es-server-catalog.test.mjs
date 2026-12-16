import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { isolate, fakeDeepSeek } from './helpers.mjs';
import { assertCatalogComplete, assertNoInlineLangTernaries } from './i18n-helpers.mjs';

const env = isolate('es-server-catalog');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();

const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0, port: 0 });
saveApiKey('sk-testkeytestkeytestkey');

const { SERVER_CATALOGS } = await import('../../src/i18n/server.mjs');
const { PERSONAS, FIRE_LEVELS, CRIMES } = await import('../../src/catalog.mjs');
const { SLOGANS, ONE_LINER } = await import('../../src/brand.mjs');
const { PATIENCE_PROFILES, ANGER_STAGES } = await import('../../src/anger.mjs');
const { SHARE_THEMES, buildShareCards, renderMomentsMarkdown, redactForSocial } = await import('../../src/share.mjs');
const { WORKSHOP_CATALOG } = await import('../../src/workshop.mjs');
const { TRIGGER_LABELS } = await import('../../src/voice.mjs');
const { formatWebhookPayload } = await import('../../src/webhook.mjs');
const { SAMPLE_CASES } = await import('../../src/daemon/routes.mjs');
const { startServer, petSnapshot } = await import('../../src/daemon/server.mjs').then(async (s) => ({
  ...s,
  petSnapshot: (await import('../../src/daemon/snapshot.mjs')).petSnapshot,
}));

test('SERVER_CATALOGS passes assertCatalogComplete and server files avoid inline lang ternaries', () => {
  assertCatalogComplete(SERVER_CATALOGS, { name: 'SERVER_CATALOGS', allowSame: ['shareWastedMin'] });
  assertNoInlineLangTernaries([
    path.resolve('src/i18n/server.mjs'),
    path.resolve('src/daemon/snapshot.mjs'),
  ]);
});

test('domain catalogs include es/es-ES/es-419 entries without CJK leaks', () => {
  const hasCjk = /[\u4e00-\u9fff]/;
  for (const [id, p] of Object.entries(PERSONAS)) {
    assert.ok(p.name.es, `PERSONAS.${id}.name.es missing`);
    assert.ok(p.tagline.es, `PERSONAS.${id}.tagline.es missing`);
    assert.ok(!hasCjk.test(p.name.es) && !hasCjk.test(p.tagline.es));
  }
  assert.ok(PERSONAS.dongbei.styleByLang['es-ES']);
  assert.ok(PERSONAS.dongbei.styleByLang['es-419']);

  for (const [lvl, f] of Object.entries(FIRE_LEVELS)) {
    assert.ok(f.name.es, `FIRE_LEVELS.${lvl}.name.es missing`);
  }
  for (const [id, c] of Object.entries(CRIMES)) {
    assert.ok(c.es, `CRIMES.${id}.es missing`);
  }
  for (const s of SLOGANS) assert.ok(s.es);
  assert.ok(ONE_LINER.es);
  for (const p of Object.values(PATIENCE_PROFILES)) assert.ok(p.es);
  for (const st of ANGER_STAGES) {
    assert.ok(st.label.es);
    assert.ok(st.sample.es);
  }
  for (const th of Object.values(SHARE_THEMES)) assert.ok(th.name.es);
  for (const w of WORKSHOP_CATALOG) {
    assert.ok(w.name.es);
    assert.ok(w.tagline.es);
  }
  for (const tr of Object.values(TRIGGER_LABELS)) assert.ok(tr.es);

  const cards = buildShareCards([
    { id: 'r1', ts: 1000, verdict: 'roast', source: 'auto', agentName: 'Codex', severity: 4, crimes: ['fake_done'], claim: 'ok https://internal.example.com', roast: '¡Joder!', turnDurationSec: 60 },
  ], { lang: 'es-ES' });
  assert.match(cards[0].shareText['es-ES'], /Registro de broncas/);
  assert.match(cards[0].shareText['es-ES'], /Te ha hecho perder 1 min \| ⌨️ Has escrito 0 caracteres/);
  assert.match(cards[0].shareText['es-ES'], /\[enlace censurado\]/);
  assert.match(cards[0].shareText['es-419'], /Registro de puteadas/);
  assert.match(cards[0].shareText['es-419'], /Te hizo perder 1 min \| ⌨️ Escribiste 0 caracteres/);
  assert.match(renderMomentsMarkdown(cards, { lang: 'es-ES' }), /Recopilación de cagadas de la IA/);
  assert.match(redactForSocial('dev@example.com /etc/hosts', 'es-419').text, /\[correo censurado\] \[ruta censurada\]/);
  assert.match(redactForSocial('dev@example.com', 'en').text, /\[redacted email\]/);

  const whEs = formatWebhookPayload({ format: 'discord' }, { agentName: 'Codex', severity: 4, crimes: ['fake_done'], roast: '¡Joder!' }, { locale: 'es-ES' });
  assert.equal(whEs.embeds[0].fields[0].name, 'Faltas');
  assert.equal(whEs.embeds[0].fields[0].value, 'Falso "listo"');

  const petEs = petSnapshot({ enabled: true }, {}, [], { level: 0, stage: ANGER_STAGES[0] }, null, { locale: 'es-ES' });
  assert.match(petEs.subline, /broncas hoy/);
  const pet419 = petSnapshot({ enabled: true }, {}, [], { level: 0, stage: ANGER_STAGES[0] }, null, { locale: 'es-419' });
  assert.match(pet419.subline, /puteadas hoy/);
});

test('daemon routes localize error payloads with { error, code } via requestLocale and support Spanish SAMPLE_CASES', async () => {
  assert.ok(SAMPLE_CASES['es-ES'].items.length >= 4);
  assert.ok(SAMPLE_CASES['es-419'].items.length >= 4);
  assert.match(SAMPLE_CASES['es-ES'].items[0].text, /ordenador/);
  assert.match(SAMPLE_CASES['es-419'].items[0].text, /computadora/);

  const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
  const base = `http://127.0.0.1:${srv.port}`;
  try {
    const req = (pathUrl, { method = 'GET', body, locale = 'es-ES', ext = false } = {}) =>
      fetch(`${base}${pathUrl}`, {
        method,
        headers: {
          ...(ext ? { Origin: 'chrome-extension://cnmmcbncmaamapplnkedpldmdjjkhomf' } : { 'x-fuckpilot-token': srv.token }),
          'Content-Type': 'application/json',
          'x-fuckpilot-locale': locale,
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });

    const errCases = [
      ['/api/state', { ext: true }, 403, 'dashboard_only'],
      ['/api/adapter/turn', { method: 'POST', body: {} }, 400, 'adapter_required'],
      ['/api/webhooks/test', { method: 'POST', body: { id: 'missing' } }, 404, 'webhook_not_found'],
      ['/api/webhooks/test', { method: 'POST', body: {} }, 400, 'webhook_or_id_required'],
      ['/api/share-cards?id=missing', {}, 404, 'not_found'],
      ['/api/share-cards/pin', { method: 'POST', body: {} }, 400, 'record_id_required'],
      ['/api/report?date=not-a-date', {}, 400, 'invalid_date'],
      ['/api/adapters/nonexistent/install', { method: 'POST', body: {} }, 404, 'unknown_adapter'],
      ['/api/unknown-route', {}, 404, 'not_found'],
    ];

    for (const [urlPath, opts, status, code] of errCases) {
      const rEs = await req(urlPath, { ...opts, locale: 'es-ES' });
      assert.equal(rEs.status, status, `${urlPath} status`);
      const jEs = await rEs.json();
      assert.equal(jEs.code, code, `${urlPath} code`);
      assert.ok(jEs.error && !/[\u4e00-\u9fff]/.test(jEs.error), `${urlPath} es error: ${jEs.error}`);

      const rZh = await req(urlPath, { ...opts, locale: 'zh' });
      const jZh = await rZh.json();
      assert.equal(jZh.code, code);
      assert.notEqual(jZh.error, jEs.error, `${urlPath} should localize differently in zh vs es-ES`);
    }

    // Preview with es-419 sample case
    ds.push({ verdict: 'roast', severity: 4, crimes: ['fake_done'], roast: '¡Carajo, ni corriste los tests!', why_mad: 'Mintió sobre los tests.' });
    const prev = await req('/api/preview', { method: 'POST', locale: 'es-419', body: { lang: 'es-419', language: 'es-419' } });
    const prevJson = await prev.json();
    assert.equal(prevJson.ok, true);
    assert.equal(prevJson.verdict.lang, 'es-419');
    assert.match(prevJson.message, /^\[FuckPilot puteada\]/);
  } finally {
    await srv.close();
  }
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
