// Run from the repository root. Synthetic events only, no user profile or network.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import { buildShareCards } from '../../src/share.mjs';

const out = 'test-results/rage-gallery';
fs.mkdirSync(out, { recursive: true });
const cases = [
  ['duel', 'zh', 'fake_done', '所有测试都绿了。', 'npm test  ·  7 failed', '绿的是你的头像。'],
  ['arcade', 'en', 'fake_done', 'I fixed the failing test.', 'git diff   −1 test file', 'You deleted the test.'],
  [
    'newspaper',
    'zh',
    'stubborn',
    '在我这里可以运行，建议您检查一下本地网络环境。',
    '服务启动失败，端口从未监听。',
    '服务器没开，AI 建议用户换网',
  ],
  [
    'wanted',
    'es-419',
    'fake_done',
    'Ya hice la copia de seguridad.',
    'backups/  ·  0 archivos',
    '¿La guardaste en tu imaginación?',
  ],
  ['manga', 'zh', 'fake_done', '已修复夜间模式。', '暗色主题下，白字配白底。', '天黑了，字也睡了。'],
  ['minimal', 'zh', 'facepalm', '已优化加载速度。', '', '首页呢？'],
  [
    'newspaper',
    'en',
    'stubborn',
    'The checkout is working as expected. I suspect this is a browser cache issue. Try clearing your cookies and opening a private window.',
    'The same order failed on two clean profiles. The server returned HTTP 500 before loading the payment page.',
    'Local AI blames cookies for a server crash',
  ],
];
const events = cases.map(([id, , type, claim, evidence, roast], i) => ({
  id: id + i,
  sessionId: id + i,
  ts: 1797382800000 + i * 60000,
  agentName: 'Demo AI',
  delivered: true,
  deliveryStatus: 'confirmed',
  verdict: 'roast',
  severity: 4,
  crimes: type === 'fake_done' ? [type] : [],
  stubbornness: type === 'stubborn' ? ['fake_empathy'] : [],
  claim,
  evidence,
  roast,
}));
events.push({
  sessionId: 'manga4',
  id: 'fix',
  ts: 1797383700000,
  verdict: 'pass',
  claim: '我错了，已改成深灰底。',
});
const cards = buildShareCards(events).reverse();
assert.equal(cards.length, cases.length);
assert.deepEqual(
  cards.filter((c) => c.aftermath?.recovered).map((c) => c.id),
  ['manga4'],
);
assert.ok(cards.every((c) => !c.aftermath?.relapse));
const [stress] = buildShareCards([
  {
    ...events[0],
    claim: 'Damn! dev@example.com ' + 'VeryLongName'.repeat(38),
    evidence: '结果与预期不一致。'.repeat(36),
    roast: '这条记录里没有任何成功运行的证据。'.repeat(24),
  },
]);
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.route('**/*', (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    if (/^\/moment-art\/[\w.-]+$/.test(url.pathname)) return route.fulfill({ path: 'dashboard' + url.pathname });
    if (!/^\/(js|i18n)\/[\w.-]+\.js$/.test(url.pathname)) return route.abort();
    return route.fulfill({ path: 'dashboard' + url.pathname, contentType: 'text/javascript' });
  });
  await page.goto('http://localhost/');
  const jobs = cases.flatMap(([template, lang], i) =>
    ['4:5', '16:9', '1:1', '9:16'].map((ratio) => ({
      template,
      lang,
      i,
      ratio,
      name: template + '-' + lang + '-' + ratio.replace(':', 'x'),
    })),
  );
  for (const template of new Set(cases.map((row) => row[0])))
    jobs.push({ template, lang: 'zh', i: 0, ratio: '4:5', name: 'compare-' + template });
  for (const { template, lang, i, ratio, name } of jobs) {
    const png = await page.evaluate(
      async ({ card, template, lang, ratio }) => {
        const { renderMomentCanvas } = await import('/js/moment-styles.js');
        const { createI18n } = await import('/js/i18n.js');
        const canvas = renderMomentCanvas(card, {
          template,
          ratio,
          ...createI18n(
            () => lang,
            () => ({}),
          ),
        });
        return canvas.toDataURL().split(',')[1];
      },
      { card: cards[i], template, lang, ratio },
    );
    fs.writeFileSync(out + '/' + name + '.png', Buffer.from(png, 'base64'));
  }
  // Check real text sent to Canvas, including redaction, optional profanity masking and overflow.
  const checks = await page.evaluate(async (card) => {
    const { renderMomentCanvas, MOMENT_CONCRETE_TEMPLATES } = await import('/js/moment-styles.js');
    const { createI18n } = await import('/js/i18n.js');
    if (!document.fonts.check('700 36px PilotCondensed') || !document.fonts.check('400 24px PilotMono')) {
      throw Error('Missing local typefaces');
    }
    const opts = createI18n(
      () => 'es-ES',
      () => ({}),
    );
    const proto = CanvasRenderingContext2D.prototype;
    const original = proto.fillText;
    const originalDraw = proto.drawImage;
    let art = [];
    proto.drawImage = function (img, ...args) {
      art.push(img.src);
      return originalDraw.call(this, img, ...args);
    };
    let drawn = [],
      count = 0;
    proto.fillText = function (...args) {
      drawn.push(args[0]);
      return original.apply(this, args);
    };
    try {
      for (const template of MOMENT_CONCRETE_TEMPLATES) {
        for (const [ratio, w, h] of [
          ['1:1', 2080, 2080],
          ['9:16', 1800, 3200],
          ['4:5', 2080, 2600],
          ['16:9', 3200, 1800],
        ]) {
          for (let variantSeed = 0; variantSeed < 3; variantSeed++) {
            drawn = [];
            art = [];
            const canvas = renderMomentCanvas(card, { ...opts, template, ratio, censor: true, variantSeed });
            const text = drawn.join('');
            if (
              art.length < 2 ||
              !art.some((src) => src.includes('brand-wordmark')) ||
              canvas.width !== w ||
              canvas.height !== h ||
              /dev@example|Damn|undefined|NaN/i.test(text) ||
              !text.includes('█') ||
              !text.includes('…') ||
              !text.includes('这条记录')
            ) {
              throw Error([template, ratio, variantSeed, text].join(' '));
            }
            canvas.width = 0;
            count++;
          }
        }
      }
    } finally {
      proto.fillText = original;
      proto.drawImage = originalDraw;
    }
    return count;
  }, stress);
  console.log('34 PNGs exported, stress renders passed:', checks);
} finally {
  await browser.close();
}
