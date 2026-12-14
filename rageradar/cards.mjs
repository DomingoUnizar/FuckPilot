// Branded 1200x630 share cards (PNG), one per language, rendered with Playwright's Chromium.
// Optional: when Playwright is missing the run continues and share pages fall back to the site's default image.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTS, CATEGORIES, SOURCES } from './config.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const FONT = path.join(here, 'assets', 'archivo-black-latin.woff2');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LABEL = {
  zh: { wall: '破防墙', ext: '外部收录 · 真实原帖', user: '用户投稿', votes: '人也破防过' },
  en: { wall: 'RAGE WALL', ext: 'Collected · real post', user: 'User story', votes: 'felt this' },
  es: { wall: 'MURO DE RABIA', ext: 'Recopilado · post real', user: 'Historia de usuario', votes: 'lo sintieron' },
};

const FLAME = '<svg width="56" height="56" viewBox="0 0 48 48"><g fill="none" stroke="#ff414c" stroke-width="3.8" stroke-linecap="round" stroke-linejoin="round"><path d="M24 4.5c1.6 7.4 10.8 11.6 10.8 23.4 0 8-5.3 14.1-10.8 14.1S13.2 36.6 13.2 29.6c0-5.2 2.4-8.6 5.3-11.1.2 3.6 1.7 6.1 4.4 7.2-1.3-6.5-.5-13.6 1.1-21.2z"/><path d="M24 42c-3.3 0-5.6-2.6-5.6-5.9 0-3.4 2.4-5.4 4.4-7.9 1 2.9 3.8 4.5 5.4 6.9 1.6 2.6.4 6.9-4.2 6.9z"/></g></svg>';

export function cardHtml(item, lang) {
  const l = LABEL[lang];
  const cat = CATEGORIES[item.category] || CATEGORIES.other;
  const agent = AGENTS[item.agent]?.name || item.agentName || 'AI';
  const source = item.origin === 'user' ? l.user : `${l.ext} · ${SOURCES[item.source]?.name || item.source}`;
  const font = fs.existsSync(FONT) ? `@font-face{font-family:"Archivo Black";src:url(data:font/woff2;base64,${fs.readFileSync(FONT).toString('base64')}) format("woff2")}` : '';
  const title = item.title[lang] || item.title.en;
  const size = title.length > 60 ? 50 : title.length > 34 ? 60 : 72;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${font}
*{box-sizing:border-box;margin:0}
body{width:1200px;height:630px;background:#09090b;color:#f6f3ec;font-family:"Segoe UI","Noto Sans SC","Noto Sans CJK SC","Microsoft YaHei",sans-serif;box-shadow:inset 10px 0 #ff414c;position:relative;overflow:hidden}
.glow{position:absolute;right:-180px;top:-220px;width:640px;height:640px;border-radius:50%;background:radial-gradient(circle,#c72c3955,transparent 65%)}
.top{display:flex;align-items:center;gap:16px;padding:48px 64px 0}
.brand{font:32px "Archivo Black",Impact,sans-serif;letter-spacing:-.02em}
.wall{margin-left:auto;font:22px "Archivo Black",Impact,sans-serif;color:#ff414c;letter-spacing:.06em}
.chips{display:flex;gap:12px;padding:40px 64px 0}
.chip{font-size:24px;padding:8px 18px;border-radius:999px;background:#1c1c20;border:1px solid #303034;color:#c8c2b8}
.chip.cat{background:#c72c39;border-color:#c72c39;color:#fff;font-weight:700}
h1{padding:26px 64px 0;font-size:${size}px;line-height:1.14;font-weight:800;letter-spacing:-.03em;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
p{padding:22px 64px 0;font-size:27px;line-height:1.45;color:#c8c2b8;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.foot{position:absolute;left:64px;right:64px;bottom:40px;display:flex;justify-content:space-between;font-size:22px;color:#aaa6a0;border-top:1px solid #303034;padding-top:18px}
.foot b{color:#f6f3ec}
</style></head><body><div class="glow"></div>
<div class="top">${FLAME}<span class="brand">FuckPilot</span><span class="wall">${esc(l.wall)}</span></div>
<div class="chips"><span class="chip cat">${cat.emoji} ${esc(cat[lang])}</span><span class="chip">${esc(agent)}</span></div>
<h1>${esc(title)}</h1><p>${esc(item.summary[lang] || '')}</p>
<div class="foot"><span>${esc(source)}</span><b>fuckpilot.todomingo.company/rage</b></div></body></html>`;
}

/** Render cards for `items` into `dir` (files <id>.<lang>.png). Returns ids that have all three cards. */
export async function renderCards(items, dir, { log = () => {} } = {}) {
  let chromium;
  try { ({ chromium } = await import('playwright')); } catch { log('cards: playwright not installed, skipping'); return []; }
  fs.mkdirSync(dir, { recursive: true });
  const todo = items.filter((item) => ['zh', 'en', 'es'].some((lang) => !fs.existsSync(path.join(dir, `${item.id}.${lang}.png`))));
  if (!todo.length) return items.map((item) => item.id);
  let browser;
  try {
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
    for (const item of todo) {
      for (const lang of ['zh', 'en', 'es']) {
        const file = path.join(dir, `${item.id}.${lang}.png`);
        if (fs.existsSync(file)) continue;
        await page.setContent(cardHtml(item, lang), { waitUntil: 'load' });
        await page.screenshot({ path: file, type: 'png' });
      }
    }
  } catch (error) {
    log(`cards: ${error.message}`);
  } finally {
    await browser?.close();
  }
  return items.filter((item) => ['zh', 'en', 'es'].every((lang) => fs.existsSync(path.join(dir, `${item.id}.${lang}.png`)))).map((item) => item.id);
}
