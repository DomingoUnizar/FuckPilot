import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCatalogComplete, assertNoInlineLangTernaries } from './i18n-helpers.mjs';
import {
  DESKTOP_CATALOG,
  desktopIntlTag,
  desktopT,
  initDesktopI18n,
  resolveDesktopLocale,
} from '../../desktop/src/i18n.mjs';
import { createTray } from '../../desktop/src/tray.mjs';
import { checkForUpdates, downloadAndApplyUpdate } from '../../desktop/src/updater.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..', '..');

test('DESKTOP_CATALOG passes completeness, placeholder parity, and Spanish regional lint', () => {
  assertCatalogComplete(DESKTOP_CATALOG, { name: 'desktop' });
});

test('desktop source files contain no inline language ternaries', () => {
  assertNoInlineLangTernaries([
    path.join(ROOT, 'desktop', 'src', 'i18n.mjs'),
    path.join(ROOT, 'desktop', 'src', 'tray.mjs'),
    path.join(ROOT, 'desktop', 'src', 'main.mjs'),
    path.join(ROOT, 'desktop', 'src', 'updater.mjs'),
    path.join(ROOT, 'desktop', 'src', 'bootstrap.mjs'),
    path.join(ROOT, 'desktop', 'src', 'pet.mjs'),
    path.join(ROOT, 'desktop', 'src', 'uninstall.mjs'),
  ]);
});

test('resolveDesktopLocale resolves explicit uiLanguage and preferredSystemLangs', async () => {
  await initDesktopI18n(ROOT);
  const prevOverride = process.env.FUCKPILOT_UI_LANG;
  delete process.env.FUCKPILOT_UI_LANG;
  try {
    assert.equal(resolveDesktopLocale({ uiLanguage: 'zh' }, ['en-US']), 'zh');
    assert.equal(resolveDesktopLocale({ uiLanguage: 'en' }, ['zh-CN']), 'en');
    assert.equal(resolveDesktopLocale({ uiLanguage: 'es' }, ['en-US']), 'es-ES');
    assert.equal(resolveDesktopLocale({ uiLanguage: 'es-ES' }, ['es-MX']), 'es-ES');
    assert.equal(resolveDesktopLocale({ uiLanguage: 'es-419' }, ['es-ES']), 'es-419');

    assert.equal(resolveDesktopLocale({ uiLanguage: 'auto' }, ['es-MX', 'en-US']), 'es-419');
    assert.equal(resolveDesktopLocale({ uiLanguage: 'auto' }, ['es-ES', 'en-US']), 'es-ES');
    assert.equal(resolveDesktopLocale({ uiLanguage: 'auto' }, ['zh-Hans-CN']), 'zh');
    assert.equal(resolveDesktopLocale({ uiLanguage: 'auto' }, ['fr-FR']), 'en');

    assert.equal(desktopIntlTag('zh'), 'zh-CN');
    assert.equal(desktopIntlTag('en'), 'en-US');
    assert.equal(desktopIntlTag('es-ES'), 'es-ES');
    assert.equal(desktopIntlTag('es-419'), 'es-419');
  } finally {
    if (prevOverride !== undefined) process.env.FUCKPILOT_UI_LANG = prevOverride;
  }
});

test('tray renders localized menu items and tooltips in zh, en, es-ES, and es-419', async () => {
  let template = [];
  let tooltip = '';
  class FakeTray {
    setImage() {}
    setToolTip(t) { tooltip = t; }
    setContextMenu(m) { template = m; }
    on() {}
    destroy() {}
  }
  const FakeMenu = { buildFromTemplate: (t) => t };
  const FakeImage = { createFromPath: () => ({}) };

  let cfg = { enabled: true, fireLevel: 4, uiLanguage: 'auto', desktopPet: true };
  let sysLangs = ['zh-CN'];
  const ctrl = await createTray({
    app: { getPreferredSystemLanguages: () => sysLangs },
    coreDir: ROOT,
    Tray: FakeTray,
    Menu: FakeMenu,
    nativeImage: FakeImage,
    getConfig: () => cfg,
    getState: () => ({ hasKey: true, todayRoasts: 3, anger: { level: 50 } }),
    getUpdateState: () => ({ status: 'available', latestVersion: '1.2.0' }),
  });

  assert.match(tooltip, /监听中 · 今日代骂 3 次/);
  assert.ok(template.some((i) => i.label === '发现新版本 v1.2.0'));

  cfg = { enabled: true, fireLevel: 4, uiLanguage: 'en', desktopPet: false };
  ctrl.refresh();
  assert.match(tooltip, /Listening · 3 roasts today/);
  assert.ok(template.some((i) => i.label === 'Update Ready v1.2.0'));

  cfg = { enabled: true, fireLevel: 4, uiLanguage: 'es-ES', desktopPet: false };
  ctrl.refresh();
  assert.match(tooltip, /Escuchando · 3 broncas hoy/);
  assert.ok(template.some((i) => i.label === 'Actualización lista v1.2.0'));
  assert.ok(template.some((i) => i.label === 'Abrir panel'));

  cfg = { enabled: false, fireLevel: 2, uiLanguage: 'auto', desktopPet: false };
  sysLangs = ['es-MX'];
  ctrl.refresh();
  assert.match(tooltip, /En pausa/);
  assert.ok(template.some((i) => i.label === 'Salir de FuckPilot'));
});

test('notification, bootstrap, dialog, and updater strings localize across all 4 locales', async () => {
  const cases = {
    zh: {
      roastTitle: 'FuckPilot 代骂',
      updateTitle: 'FuckPilot 发现新版本',
      daemonErr: /本地服务启动或运行失败：boom/,
      bootstrapErr: /桌面初始化失败：missing/,
      okBtn: '确定',
      mainWin: 'FuckPilot 驾驶舱',
    },
    en: {
      roastTitle: 'FuckPilot Roast',
      updateTitle: 'FuckPilot Update Ready',
      daemonErr: /Local daemon failed: boom/,
      bootstrapErr: /Desktop bootstrap failed: missing/,
      okBtn: 'OK',
      mainWin: 'FuckPilot Dashboard',
    },
    'es-ES': {
      roastTitle: 'Bronca de FuckPilot',
      updateTitle: 'Actualización de FuckPilot lista',
      daemonErr: /ha petado: boom/,
      bootstrapErr: /ordenador ha petado: missing/,
      okBtn: 'Aceptar',
      mainWin: 'Panel de FuckPilot',
    },
    'es-419': {
      roastTitle: 'Puteada de FuckPilot',
      updateTitle: 'Actualización de FuckPilot lista',
      daemonErr: /servicio local falló: boom/,
      bootstrapErr: /computadora: missing/,
      okBtn: 'Aceptar',
      mainWin: 'Panel de FuckPilot',
    },
  };

  for (const [loc, exp] of Object.entries(cases)) {
    const t = desktopT(loc);
    assert.equal(t('notify.roastTitle'), exp.roastTitle);
    assert.equal(t('notify.updateAvailableTitle'), exp.updateTitle);
    assert.match(t('notify.daemonErrorBody', { error: 'boom' }), exp.daemonErr);
    assert.match(t('bootstrap.setupFailedBody', { error: 'missing' }), exp.bootstrapErr);
    assert.equal(t('dialog.ok'), exp.okBtn);
    assert.equal(t('window.mainTitle'), exp.mainWin);

    await assert.rejects(
      downloadAndApplyUpdate({ updateInfo: {}, locale: loc }),
      (err) => err.message === t('updater.noAsset')
    );
  }

  const badCheck = await checkForUpdates({
    currentVersion: '1.0.0',
    feedUrl: 'https://invalid.example.test/not-trusted',
    locale: 'es-419',
  });
  assert.equal(badCheck.status, 'error');
});

test('NSIS installer and electron-builder.yml configure zh, en, and es languages and preserve Sleep 300', () => {
  const yml = fs.readFileSync(path.join(ROOT, 'desktop', 'electron-builder.yml'), 'utf8');
  assert.match(yml, /- zh_CN/);
  assert.match(yml, /- en_US/);
  assert.match(yml, /- es_ES/);
  assert.match(yml, /language:\s*"2052"/);

  const nsh = fs.readFileSync(path.join(ROOT, 'desktop', 'build', 'installer.nsh'), 'utf8');
  assert.match(nsh, /Sleep 300/);
  assert.match(nsh, /\$LANGUAGE == 2052/);
  assert.match(nsh, /\$LANGUAGE == 1034/);
  assert.match(nsh, /\$LANGUAGE == 3082/);
  assert.match(nsh, /\$LANGUAGE == 2058/);
  assert.match(nsh, /Haz clic en «Sí»/);
  assert.match(nsh, /Delete user config, all provider API keys, and history/);
  assert.match(nsh, /所有服务的 API 密钥/);
  assert.match(nsh, /las claves de API de todos los proveedores/);
});

test('extension manifest and _locales/{en,zh_CN,es,es_419}/messages.json are valid and complete', () => {
  const extDir = path.join(ROOT, 'extension');
  const manifest = JSON.parse(fs.readFileSync(path.join(extDir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.default_locale, 'en');

  const msgRefs = new Set();
  for (const m of JSON.stringify(manifest).matchAll(/__MSG_([A-Za-z0-9_]+)__/g)) {
    msgRefs.add(m[1]);
  }
  assert.ok(msgRefs.has('appName'));
  assert.ok(msgRefs.has('appDesc'));
  assert.ok(msgRefs.has('cmdRoastNow'));

  const locales = ['en', 'zh_CN', 'es', 'es_419'];
  const parsed = {};
  for (const loc of locales) {
    const file = path.join(extDir, '_locales', loc, 'messages.json');
    assert.ok(fs.existsSync(file), `missing ${file}`);
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const [k, entry] of Object.entries(data)) {
      assert.equal(typeof entry?.message, 'string', `${loc}.${k} missing message string`);
      assert.ok(entry.message.trim().length > 0, `${loc}.${k} empty message`);
    }
    for (const ref of msgRefs) {
      assert.ok(Object.prototype.hasOwnProperty.call(data, ref), `${loc} missing manifest key ${ref}`);
    }
    parsed[loc] = data;
  }

  const enKeys = Object.keys(parsed.en).sort();
  for (const loc of locales) {
    assert.deepEqual(Object.keys(parsed[loc]).sort(), enKeys, `${loc} keys mismatch en`);
  }

  const esStrings = Object.fromEntries(Object.entries(parsed.es).map(([k, v]) => [k, v.message]));
  const es419Strings = Object.fromEntries(Object.entries(parsed.es_419).map(([k, v]) => [k, v.message]));
  const enStrings = Object.fromEntries(Object.entries(parsed.en).map(([k, v]) => [k, v.message]));
  const zhStrings = Object.fromEntries(Object.entries(parsed.zh_CN).map(([k, v]) => [k, v.message]));

  assertCatalogComplete(
    {
      zh: zhStrings,
      en: enStrings,
      es: esStrings,
      'es-ES': {},
      'es-419': es419Strings,
    },
    { name: 'extension', allowSame: ['appName', 'openDashboard'] }
  );
});
