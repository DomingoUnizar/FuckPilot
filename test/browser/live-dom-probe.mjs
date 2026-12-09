// Probe the LIVE chatgpt.com page (signed out) in headless Chromium and check that the extension's ChatGPT
// adapter still finds the composer, the send button, the streaming state and the message turns.
// It runs the adapter file itself (extension/content/chatgpt.js) in the page and sends one harmless prompt.
// Claude.ai needs a signed-in account, so it cannot be probed this way.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const adapter = fs.readFileSync(path.join(ROOT, 'extension', 'content', 'chatgpt.js'), 'utf8');
const out = path.join(process.env.KIROCREW_SCRATCH || os.tmpdir(), 'live-dom-probe');
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 860 } });
const page = await ctx.newPage();
const report = { url: 'https://chatgpt.com/', steps: [] };
const note = (k, v) => { report.steps.push({ [k]: v }); console.log(`  ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`); };

const probe = () => page.evaluate((src) => {
  if (!window.__site) {
    window.FuckPilot = { register(site) { window.__site = site; } };
    // eslint-disable-next-line no-eval
    (0, eval)(src);
  }
  const s = window.__site;
  const composer = s.composer();
  const send = s.sendButton();
  return {
    composer: composer ? `${composer.tagName.toLowerCase()}#${composer.id || ''}.${String(composer.className).split(' ')[0]}` : null,
    sendButton: send ? `${send.getAttribute('data-testid') || ''} ${send.getAttribute('aria-label') || ''}`.trim() : null,
    generating: s.isGenerating(),
    turns: s.turns().map((t) => ({ role: t.role, id: t.id ? 'yes' : '', len: t.text.length })),
    conversationId: s.conversationId(),
    model: s.model(),
  };
}, adapter);

try {
  await page.goto('https://chatgpt.com/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForTimeout(6000);
  note('title', await page.title());
  let p = await probe();
  note('before', p);
  await page.screenshot({ path: path.join(out, '1-loaded.png') });
  if (!p.composer) throw new Error('composer not found (challenge page or sign-in wall?)');
  await page.locator('#prompt-textarea, div.ProseMirror[contenteditable="true"], textarea').first().click();
  await page.keyboard.type('Reply with exactly three words: hello from FuckPilot');
  await page.waitForTimeout(500);
  p = await probe();
  note('typed', { sendButton: p.sendButton });
  await page.keyboard.press('Enter');
  let sawGenerating = false;
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    await page.waitForTimeout(400);
    p = await probe();
    if (p.generating) sawGenerating = true;
    if (sawGenerating && !p.generating && p.turns.some((t) => t.role === 'assistant' && t.len > 0)) break;
  }
  note('sawGenerating', sawGenerating);
  note('after', p);
  await page.screenshot({ path: path.join(out, '2-answered.png') });
  report.ok = !!(p.composer && sawGenerating && p.turns.some((t) => t.role === 'user') && p.turns.some((t) => t.role === 'assistant'));
} catch (err) {
  report.ok = false;
  report.error = err.message;
  console.log('  error:', err.message);
  await page.screenshot({ path: path.join(out, 'error.png') }).catch(() => {});
} finally {
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(`live ChatGPT DOM probe: ${report.ok ? 'OK' : 'FAILED'} (screenshots in ${out})`);
process.exit(report.ok ? 0 : 1);
