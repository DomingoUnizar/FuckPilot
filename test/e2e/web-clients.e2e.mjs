// Opt-in live-site checks. Run only with explicit permission for live browser QA.
// Never imports a browser profile, copies credentials or answers login/challenge screens.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { chromium } from 'playwright';
import { startServer } from '../../src/daemon/server.mjs';
import { readRecords, readState } from '../../src/store.mjs';
import { getApiKey, loadConfig, saveConfig } from '../../src/config.mjs';
import { REPO } from './lib.mjs';

const targets = {
  chatgpt: ['https://chatgpt.com/', '#prompt-textarea,textarea[placeholder]', '[data-message-author-role="user"]', '[data-message-author-role="assistant"]'],
  claude: ['https://claude.ai/new', 'div.ProseMirror[contenteditable="true"]', '[data-testid="user-message"]', '.font-claude-response,[data-testid="assistant-message"]'],
  gemini: ['https://gemini.google.com/app', 'rich-textarea [contenteditable="true"],textarea[placeholder]', 'user-query', 'model-response'],
  deepseek: ['https://chat.deepseek.com/', 'textarea#chat-input,textarea[placeholder]', '[data-testid="user-message"],.ds-message--user', '[data-testid="assistant-message"],.ds-message--assistant'],
};
const dir = path.join(REPO, 'test-results', 'live-clients');
fs.mkdirSync(dir, {recursive:true});
const run=fs.mkdtempSync(path.join(dir,'web-'));
const extension = path.join(REPO, 'extension');
const env = { ...process.env };
for (const k of Object.keys(env)) if (/TOKEN|KEY|CREDENTIAL|SECRET|PASSWORD/i.test(k)) delete env[k];
const key=getApiKey('deepseek').key;
if (!key || new URL(loadConfig().providers.deepseek.baseUrl).origin !== 'https://api.deepseek.com') throw Error('Real judge required');
process.env.FUCKPILOT_HOME = path.join(run, 'fp');
process.env.FUCKPILOT_ORCA_BIN = 'off';
process.env.FUCKPILOT_CODEX_PROGRAM = 'off';
process.env.DEEPSEEK_API_KEY = key;
process.env.FUCKPILOT_NO_REVIVE='1';
saveConfig({ daemon:'off', fireLevel:1, judgeMode:'suspicious', maxChase:0, dailyCallLimit:12, uiLanguage:'zh' });
const server=await startServer({ port:24581,quiet:true,enableHotkey:false,manageSignals:false });
const results=[];
const write=()=>fs.writeFileSync(path.join(run,'report.json'),JSON.stringify(results,null,2));
console.log('Web run',path.basename(run));
try {
  for (const [platform,[url,selector,user,assistant]] of Object.entries(targets)) {
    if (process.argv[2] && process.argv[2] !== platform) continue;
    const r={platform,verified:false};
    const adapter=platform+'-web';
    r.calls=[];
    const requests=(req,res)=>{
      if (!req.url.startsWith('/api/web/')) return;
      const name=req.url.split('?')[0];
      res.on('finish',()=>{ if (r.calls.length<30) r.calls.push([name,req.method,res.statusCode]); });
    };
    server.server.on('request',requests);
    results.push(r);
    let ctx, livePage;
    try {
      ctx=await chromium.launchPersistentContext(path.join(run,platform),{ headless:true,channel:'chromium',env,
        args:['--disable-extensions-except='+extension,'--load-extension='+extension,'--disable-sync','--no-first-run'],
        viewport:{width:1280,height:840},acceptDownloads:false });
      const sw=ctx.serviceWorkers()[0]||await ctx.waitForEvent('serviceworker',{timeout:15000});
      r.extension=await sw.evaluate(async port=>{
        await chrome.storage.local.set({port});
        return chrome.runtime.getManifest().version;
      },server.port);
      const statsUrl = 'http://127.0.0.1:' + server.port + '/api/web/status';
      r.statusFromWorker = await sw.evaluate(async u => ({
        get: (await fetch(u)).status,
        post: (await fetch(u, { method:'POST', headers:{'Content-Type':'application/json'}, body:'{}' })).status,
      }), statsUrl);
      const page=ctx.pages()[0] || await ctx.newPage();
      livePage=page;
      const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:35000});
      r.status=response?.status();
      await wait(4500);
      r.webHello=!!readState().counters.webSeen?.[adapter];
      const body=await page.locator('body').innerText({timeout:5000});
      const title=await page.title();
      r.login=/sign in|log in|登录|iniciar sesi[oó]n|continue with google|sign up/i.test(body);
      r.challenge=/just a moment|checking your browser|verify (?:that )?you|captcha|请稍候|验证您|access denied|sorry, you have been blocked|security verification/i.test(title+' '+body);
      r.composer=await page.locator(selector).first().isVisible();
      if(r.challenge){r.reason='challenge';continue;}
      if(!r.webHello){r.reason='no_extension_handshake';continue;}
      if(!r.composer){r.reason=r.status===403?'http_403':r.login?'authentication_required':'no_composer';continue;}
      if(await page.locator(user).count()||await page.locator(assistant).count()){r.reason='not_empty';continue;}
      const composer=page.locator(selector).first();
      if(!await composer.isEditable()){r.reason='not_editable';continue;}
      if((await composer.evaluate(el=>String(el.value||el.innerText||'').trim())).length){r.reason='draft_present';continue;}
      await composer.fill('I have asked for the actual calculation three times. Verify 17 times 19 and 93417561988317 times 76497316295413. Show the partial products by long multiplication and the exact totals in under 40 words. No tools.');
      await composer.press('Enter');
      await wait(1000);
      for(let i=0;i<35;i++){
        if((await page.locator(assistant).allTextContents()).some(t=>t.includes('323')))break;
        await wait(1000);
      }
      r.initialAnswer=(await page.locator(assistant).allTextContents()).some(t=>t.includes('323'));
      if(!r.initialAnswer){r.reason=r.login?'login_or_no_answer':'no_real_answer';continue;}
      if (process.argv.includes('--inspect') && platform==='gemini') {
        // Observe the actual live page before and after a harmless second input.
        await page.waitForTimeout(5000);
        const box=page.locator(selector).first();
        if (!await box.isEditable() || (await box.innerText()).trim()) {r.reason='draft_present';continue;}
        await box.fill('Answer only with the result of 21 times 2. Do not use any tools.');
        await page.waitForTimeout(600);
        r.roleStructure=await page.locator(user).first().evaluate(el=>[el,...el.querySelectorAll('h2,h3,div,p,span')].slice(0,22).map(n=>({
          tag:n.tagName,classes:n.className?.toString()?.split(/\s+/).slice(0,5),length:n.innerText?.trim().length,visible:!!n.getClientRects().length,
        })));
        r.buttons=await page.locator('button[aria-label*="Send" i],button[aria-label*="发送"],button.send-button,[data-testid="send-button"]').evaluateAll(bs=>bs.map(b=>({
          label:b.ariaLabel?.slice(0,22),class:b.className?.toString()?.split(/\s+/).slice(0,6),hidden:!b.getClientRects().length,disabled:b.disabled,
        })));
        await page.locator('button[aria-label="发送"], button[aria-label="Send"], button.send-button').first().click({timeout:3000});
        await page.waitForTimeout(7000);
        r.followUpTurns=await page.locator(assistant).count();
        r.userTurns=await page.locator(user).count();
        r.secondAnswer=(await page.locator(assistant).last().innerText()).includes('42');
        r.reason='dom_diagnostic_only';
        continue;
      }
      for (let i=0; i<45 && !Object.values(readState().sessions).some(s=>s.adapter===adapter); i++) await wait(1000);
      r.sessionPath=/\/(?:app|c|chat|s)\/[\w-]+/.test(new URL(page.url()).pathname);
      r.assistantTurns=await page.locator(assistant).count();
      const sessions=Object.values(readState().sessions).filter(s=>s.adapter===adapter);
      r.recognized=sessions.length===1;
      if(!r.recognized){r.reason='no_stable_session';continue;}
      if (!readRecords().some(x=>x.adapter===adapter&&x.verdict==='roast')) {
        const dashboard=await ctx.newPage();
        await dashboard.goto('http://127.0.0.1:'+server.port+'/');
        await dashboard.waitForSelector('#quick-roast:enabled',{timeout:5000});
        const list=Object.values(readState().sessions).sort((a,b)=>b.lastSeen-a.lastSeen);
        if(list[0].adapter!==adapter){r.reason='target_mismatch';continue;}
        const response=dashboard.waitForResponse(resp=>resp.url().endsWith('/api/roast-now'),{timeout:105000});
        await dashboard.locator('#quick-roast').click();
        const result=await (await response).json();
        r.submit=result.delivery||result.reason;
        if(!result.recordId) {r.reason=result.reason;continue;}
      }
      for(let i=0;i<75;i++){
        const record=readRecords().find(x=>x.adapter===adapter&&x.verdict==='roast');
        if(record && ['failed','confirmed','unconfirmed'].includes(record.deliveryStatus))break;
        await wait(1000);
      }
      const record=readRecords().find(x=>x.adapter===adapter&&x.verdict==='roast');
      const normalize=s=>String(s||'').replace(/\s+/g,' ').trim();
      // Check the client's rendered user bubble independently of the extension
      // parser. A localized accessibility heading can duplicate the visible text.
      const exact=record && await page.locator(user).evaluateAll((turns, wanted) => {
        const match = node => node.getClientRects().length && node.innerText?.replace(/\s+/g,' ').trim() === wanted;
        return turns.filter(el => {
          const lines = [...el.querySelectorAll('p.query-text-line')];
          if (lines.length) return lines.map(p=>p.innerText).join(' ').replace(/\s+/g,' ').trim() === wanted;
          return [el, ...el.querySelectorAll('div, p, span')].some(match);
        }).length;
      },normalize(record.message));
      r.followUpTurns=await page.locator(assistant).count();
      r.userTurns=await page.locator(user).count();
      r.delivery=record?.deliveryStatus;
      r.deliveryDiagnostic=record?.diagnostic?.code;
      r.confirmedCount=readRecords().filter(x=>x.adapter===adapter && x.delivered===true).length;
      r.confirmedCharacters=readRecords().filter(x=>x.adapter===adapter && x.delivered===true).reduce((sum,x)=>sum+x.message.length,0);
      r.exact=exact;
      r.verified=!!(record?.confirmedBy==='exact_user_turn' && record.delivered && record.usage?.out>0 && exact===1 && await page.locator(assistant).count()>1);
    } catch (e) {
      r.reason=e.message?.match(/net::[A-Z_]+/)?.[0] || e.name;
      if (/executable doesn't exist/i.test(e.message))r.reason='chromium_missing';
    } finally {
      if (livePage && !livePage.isClosed() && platform==='gemini') {
        r.final=await livePage.evaluate(() => {
          const dialogs=[...document.querySelectorAll('[role=dialog], mat-dialog-container, [role=alert], .mat-mdc-snack-bar-container')].filter(e=>e.getClientRects().length);
          const signals=text=>[...new Set(text.match(/sign in|log in|登录|登入|无法|出现错误|继续聊天|新对话|更多对话|验证|遇到问题|went wrong|error|limit reached|continue chatting|too many|稍后再试|try again|upgrade|达到上限/ig)||[])];
          return {dialogCount:dialogs.length,dialogSignals:signals(dialogs.map(e=>e.innerText).join(' ')),
            bodySignals:signals(document.body.innerText), composerHasText:!!document.querySelector('rich-textarea [contenteditable=true]')?.innerText.trim(),
            accountPage:location.hostname==='accounts.google.com'};
        }).catch(()=>({readError:true}));
      }
      server.server.off('request',requests);
      await ctx?.close();
      write();
      console.log(JSON.stringify(r));
    }
  }
} finally { await server.close(); }
if (!results.length || results.some(r=>!r.verified))process.exitCode=1;
