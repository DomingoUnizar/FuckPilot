// Community program: one data source (dashboard/js/community-data.js) feeds the dashboard,
// CLI, website, desktop tray, extension and repository docs. These checks keep every entry
// point present, trilingual and in sync.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate } from './helpers.mjs';
import * as data from '../../dashboard/js/community-data.js';
import { outputs } from '../../scripts/community-sync.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
const env = isolate('community');

function walkLocalized(value, where, out) {
  if (Array.isArray(value)) value.forEach((item, i) => walkLocalized(item, `${where}[${i}]`, out));
  else if (value && typeof value === 'object') {
    const keys = Object.keys(value);
    if (keys.includes('zh') && keys.includes('en')) out.push([where, value]);
    else for (const [key, item] of Object.entries(value)) walkLocalized(item, `${where}.${key}`, out);
  }
}

test('every community string exists in zh, en and es with matching shapes', () => {
  const found = [];
  walkLocalized({ WAYS: data.WAYS, ROADMAP: data.ROADMAP, KINDS: data.KINDS, COPY: data.COPY }, '', found);
  assert.ok(found.length > 80, `expected many localized fields, got ${found.length}`);
  for (const [where, value] of found) {
    for (const lang of data.COMMUNITY_LOCALES) {
      const item = value[lang];
      if (Array.isArray(item)) {
        assert.equal(item.length, value.en.length, `${where}.${lang} length`);
        for (const line of item) assert.ok(typeof line === 'string' && line.trim(), `${where}.${lang}`);
      } else {
        assert.ok(typeof item === 'string' && item.trim(), `${where}.${lang} missing`);
      }
    }
  }
});

test('ways match the six-card hub and point at real forms and labels', () => {
  assert.deepEqual(data.PRIMARY_WAYS.map((w) => w.id), ['translate', 'persona', 'moments', 'develop', 'report', 'contributors']);
  const labelNames = new Set(data.LABELS.map((l) => l.name));
  for (const way of data.WAYS) {
    assert.ok(data.ICONS[way.id], `${way.id} icon`);
    if (way.label) assert.ok(labelNames.has(way.label), `${way.id} label ${way.label}`);
    // the moments way leads to the website's Rage Wall in the visitor's language; the rest to GitHub
    if (way.site) assert.equal(data.wayHref(way, 'zh-CN'), `${data.SITE}/zh/rage/#submit`);
    else if (way.id !== 'contributors') assert.match(way.href, /^https:\/\/github\.com\/DomingoUnizar\/FuckPilot\//);
  }
  for (const href of Object.values(data.LINKS.forms)) {
    const template = new URL(href).searchParams.get('template');
    assert.ok(fs.existsSync(path.join(ROOT, '.github', 'ISSUE_TEMPLATE', template)), template);
  }
  for (const doc of Object.values(data.DOCS)) {
    for (const file of Object.values(doc)) assert.ok(fs.existsSync(path.join(ROOT, file)), file);
  }
  assert.equal(data.pickLang('es-419'), 'es');
  assert.equal(data.pickLang('zh-CN'), 'zh');
  assert.equal(data.pickLang('fr'), 'en');
  assert.equal(data.siteCommunityUrl('es-ES', 'roadmap'), 'https://fuckpilot.todomingo.company/es/community/#roadmap');
});

test('issue templates only use labels declared in the community data', () => {
  const labelNames = new Set(data.LABELS.map((l) => l.name));
  const dir = path.join(ROOT, '.github', 'ISSUE_TEMPLATE');
  const templates = fs.readdirSync(dir).filter((f) => f.endsWith('.yml') && f !== 'config.yml');
  assert.ok(templates.length >= 6);
  for (const file of templates) {
    const text = read(`.github/ISSUE_TEMPLATE/${file}`);
    const line = text.match(/^labels: \[(.*)\]$/m);
    assert.ok(line, `${file} labels`);
    for (const label of JSON.parse(`[${line[1]}]`)) assert.ok(labelNames.has(label), `${file}: ${label}`);
    assert.ok(text.includes('needs-triage'), `${file} triage`);
  }
  assert.match(read('.github/ISSUE_TEMPLATE/config.yml'), /blank_issues_enabled: false/);
});

test('generated docs, labels and the website copy are in sync with the data', () => {
  for (const [rel, contents] of Object.entries(outputs())) {
    assert.equal(read(rel), contents, `${rel} is stale: run node scripts/community-sync.mjs`);
  }
});

test('contributing guides, roadmap and READMEs exist in all three languages and cross-link', () => {
  for (const lang of data.COMMUNITY_LOCALES) {
    const guide = read(data.DOCS.contributing[lang]);
    for (const other of data.COMMUNITY_LOCALES) {
      if (other !== lang) assert.ok(guide.includes(path.basename(data.DOCS.contributing[other])), `${lang} guide links ${other}`);
    }
    assert.ok(guide.includes('translation.yml') && guide.includes('persona_pack.yml'), `${lang} no-code forms`);
    assert.ok(read(data.DOCS.openSource[lang]).includes('MIT'), `${lang} statement`);
  }
  for (const [file, lang] of [['README.md', 'en'], ['README.zh-CN.md', 'zh'], ['README.es.md', 'es']]) {
    const readme = read(file);
    assert.ok(readme.includes(data.siteCommunityUrl(lang)), `${file} community page`);
    assert.ok(readme.includes(data.DOCS.contributing[lang]), `${file} guide`);
    assert.ok(readme.includes('fuckpilot community'), `${file} CLI entry`);
  }
});

test('dashboard exposes a Community tab with its three cards in every UI language', async () => {
  const html = read('dashboard/index.html');
  for (const id of ['community-card', 'community-guides-card', 'community-project-card']) {
    assert.match(html, new RegExp(`id="${id}"[^>]*data-tab="community"`));
  }
  // reachable from Settings and from "All features", with its old hash and number shortcut
  const { destination, SHORTCUTS } = await import('../../dashboard/js/navigation.js');
  assert.equal(destination('community', false), 'community');
  assert.ok(SHORTCUTS.includes('community'));
  assert.match(read('dashboard/js/navigation.js'), /navSupport', \[[^\]]*'community'/);
  const { CATALOGS } = await import('../../dashboard/i18n/index.js');
  for (const [locale, catalog] of Object.entries(CATALOGS)) {
    const label = catalog.tabCommunity ?? CATALOGS[locale.startsWith('es') ? 'es' : 'en'].tabCommunity;
    assert.ok(label, `${locale} tabCommunity`);
  }
});

test('fuckpilot community prints localized ways and links', () => {
  const run = (ui) => {
    fs.writeFileSync(path.join(env.fp, 'config.json'), JSON.stringify({ uiLanguage: ui }));
    return spawnSync(process.execPath, [path.join(ROOT, 'bin', 'fuckpilot.mjs'), 'community', '--json'], {
      env: { ...process.env, ...env.env }, encoding: 'utf8',
    });
  };
  const zh = run('zh');
  assert.equal(zh.status, 0, zh.stderr);
  const parsed = JSON.parse(zh.stdout);
  assert.equal(parsed.lang, 'zh');
  assert.equal(parsed.page, 'https://fuckpilot.todomingo.company/zh/community/');
  assert.ok(parsed.ways.some((w) => w.id === 'translate' && w.title === '参与翻译' && w.noCode));
  const es = run('es-419');
  assert.equal(JSON.parse(es.stdout).ways[0].title, 'Traduce');
  const text = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'fuckpilot.mjs'), 'community'], { env: { ...process.env, ...env.env }, encoding: 'utf8' });
  assert.equal(text.status, 0, text.stderr);
  assert.match(text.stdout, /Comunidad/);
  assert.match(text.stdout, /good%20first%20issue/);
});

test('desktop tray and browser extension link to the community', async () => {
  const { desktopT } = await import('../../desktop/src/i18n.mjs');
  for (const locale of ['zh', 'en', 'es']) {
    const label = desktopT(locale)('tray.community');
    assert.ok(label && label !== 'tray.community', `${locale} tray label`);
  }
  assert.match(read('desktop/src/tray.mjs'), /t\('tray\.community'\), click: \(\) => onOpenCommunity/);
  assert.match(read('desktop/src/main.mjs'), /onOpenCommunity: showCommunity/);
  for (const dir of fs.readdirSync(path.join(ROOT, 'extension', '_locales'))) {
    const messages = JSON.parse(read(`extension/_locales/${dir}/messages.json`));
    assert.ok(messages.joinCommunity?.message, `${dir} joinCommunity`);
  }
  assert.match(read('extension/popup.html'), /id="community"[^>]*data-i18n="joinCommunity"/);
});

test.after(() => env.cleanup());
