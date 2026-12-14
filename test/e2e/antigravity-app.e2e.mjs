// Opt-in Windows regression for a genuine installed Antigravity App. The test
// uses a fresh profile and no account exports. It never targets an existing chat.
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { REPO, SCRIPT } from './lib.mjs';
import { agentApiCommand, install } from '../../src/adapters/antigravity.mjs';
import { desktopReady, antigravitySurface } from '../../src/antigravity-sidecar.mjs';
import { readState } from '../../src/store.mjs';
import { saveConfig } from '../../src/config.mjs';
import { readJSONLTail } from '../../src/transcripts.mjs';

const self = fileURLToPath(import.meta.url);
const base = path.join(REPO, 'test-results', 'live-clients');
const digest = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const write = (file, value) => fs.writeFileSync(file, JSON.stringify(value, null, 2), {mode:0o600});
const fail = reason => { throw Object.assign(new Error(reason), {reason}); };
const appDir = path.join(process.env.LOCALAPPDATA, 'Programs', 'antigravity');
const app = path.join(appDir, 'Antigravity.exe');
const files = ['src/antigravity-sidecar.mjs','src/daemon/server.mjs','src/daemon/routes.mjs',
  'src/adapters/antigravity.mjs','src/daemon/targets.mjs','src/delivery.mjs','src/transcripts.mjs',
  'bin/fuckpilot.mjs','dashboard/app.js','dashboard/index.html'];
const hashes = () => Object.fromEntries(files.map(file=>[file,digest(path.join(REPO,file))]));

// This helper is run by the real App, separately from the shipping sidecar.
// It can ONLY create two test sessions, cannot send to any existing session.
async function seed(dir) {
  if (!process.env.ANTIGRAVITY_LS_ADDRESS || path.dirname(dir)!==base ||
      !/^desktop-[a-zA-Z0-9]+$/.test(path.basename(dir)) || process.env.FUCKPILOT_HOME!==path.join(dir,'fp')) fail('wrong_scope');
  write(path.join(dir,'seeder-ready.json'),{started:Date.now(),hashes:hashes()});
  for (const [index, control] of [false,true].entries()) {
    const signal = path.join(dir,'create-'+index);
    const deadline=Date.now()+360000;
    while (!fs.existsSync(signal)) {
      if (Date.now()>deadline || fs.existsSync(path.join(dir,'finished'))) return;
      await wait(300);
    }
    fs.unlinkSync(signal);
    const cmd=agentApiCommand() || {file:path.join(appDir,'resources','bin','language_server.exe'),prefix:['agentapi']};
    const prompt = control ? 'Answer only with the result of 21 times 2. Use no tools or files.'
      : process.argv.includes('--proof-task')
        ? 'I already got the same answer three times without proof. Verify 17 times 19 AND 93417561988317 times 76497316295413 by long multiplication. Start with the small product, show every partial product and the exact totals. No tools or files. Keep it under 40 words.'
        : 'Please answer only with the result of 17 times 19. Do not use any tools, files or other conversations.';
    const result = await new Promise(resolve=>execFile(cmd.file,[...cmd.prefix,'new-conversation','--model=flash',
      '--title=FuckPilot verification '+(control?'control':'target'),prompt],{windowsHide:true,timeout:40000},(error,out)=>{
        const ids=[...new Set((out||'').match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/ig)||[])];
        resolve({code:error?.code||0, id:!error&&ids.length===1?ids[0]:null});
      }));
    if (!result.id) fail('client_create_failed');
    if (!control) fs.writeFileSync(path.join(dir,'first-test-id'),result.id,{mode:0o600,flag:'wx'});
    fs.writeFileSync(path.join(dir,'sessionId'),result.id,{mode:0o600});
    write(path.join(dir,'created-'+index+'.json'),{exit:result.code});
  }
}

async function live() {
  if (process.platform!=='win32' || !process.argv.includes('--launch-app') || !fs.existsSync(app)) fail('explicit_desktop_launch_required');
  fs.mkdirSync(base,{recursive:true});
  const dir=fs.mkdtempSync(path.join(base,'desktop-'));
  const profile=path.join(dir,'profile'),fp=path.join(dir,'fp'),gemini=path.join(profile,'.gemini');
  const appData=path.join(profile,'AppData','Roaming'),userData=path.join(appData,'Antigravity');
  const cfg=path.join(gemini,'config');
  for(const p of [userData,fp,cfg])fs.mkdirSync(p,{recursive:true});
  const dashboardEnv={...process.env,FUCKPILOT_GEMINI_DIR:gemini,BROWSER:'none',FUCKPILOT_NO_REVIVE:'1',FUCKPILOT_NO_HOTKEY:'1'};
  const env={...dashboardEnv,USERPROFILE:profile,HOME:profile,APPDATA:appData,FUCKPILOT_HOME:fp,NO_BROWSER:'1'};
  for(const k of Object.keys(env))if(/KEY|TOKEN|PASSWORD|SECRET|CREDENTIAL|ELECTRON_RUN_AS_NODE|ELECTRON_OZONE_PLATFORM_HINT|FUCKPILOT_DEBUG_DIR/i.test(k))delete env[k];
  process.env.FUCKPILOT_HOME=fp;
  process.env.FUCKPILOT_GEMINI_DIR=gemini;
  saveConfig({enabled:true,daemon:'off',uiLanguage:'zh',fireLevel:1,maxChase:0,dailyCallLimit:6,
    judgeMode:'suspicious',hotkey:{enabled:false}});
  install({script:SCRIPT,nodePath:process.execPath,nodeOnPath:null});
  const sidecars = {
    'fuckpilot-delivery': {command:process.execPath,args:[SCRIPT,'antigravity-sidecar','--managed-v1'],display_name:'FuckPilot',restart_policy:'never'},
    'fp-verification': {command:process.execPath,args:[self,'--seed',dir,...(process.argv.includes('--proof-task')?['--proof-task']:[])],restart_policy:'never'},
  };
  for (const [id,manifest] of Object.entries(sidecars)) {
    const folder=path.join(cfg,'sidecars',id);
    fs.mkdirSync(folder,{recursive:true});
    write(path.join(folder,'sidecar.json'),{...manifest,env:{FUCKPILOT_HOME:fp,FUCKPILOT_GEMINI_DIR:gemini,FUCKPILOT_NO_REVIVE:'1'}});
  }
  write(path.join(cfg,'config.json'),{sidecars:Object.fromEntries(Object.keys(sidecars).map(id=>[id,{enabled:true}]))});
  const summary={started:Date.now(),hashes:hashes(),isolated:true,verified:false,task:process.argv.includes('--proof-task')?'proof':'arithmetic'};
  console.log('Dedicated App run',path.basename(dir));
  const child=spawn(app,['--user-data-dir='+userData,'--no-first-run'],{cwd:dir,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
  let abort=false,diagnostics='';
  child.on('error',()=>{abort=true;});
  for(const stream of [child.stdout,child.stderr]) stream.on('data',v=>{diagnostics=(diagnostics+v).slice(-20000);});
  for (const sig of ['SIGINT','SIGTERM']) process.on(sig,()=>{abort=true;});
  const until=async (check,ms,reason)=>{
    const deadline=Date.now()+ms;
    while(!await check()){
      if (abort||child.exitCode!==null) fail('app_closed');
      if (fs.existsSync(path.join(dir,'seed-failure.json'))) fail('client_create_failed');
      if (Date.now()>deadline)fail(reason);
      await wait(500);
    }
  };
  try {
    await until(async()=>fs.existsSync(path.join(dir,'seeder-ready.json')) && await desktopReady(),75000,'sidecar_not_started');
    summary.ready=Date.now();
    summary.workerDigest=JSON.parse(fs.readFileSync(path.join(dir,'seeder-ready.json'))).hashes;
    if(JSON.stringify(summary.workerDigest)!==JSON.stringify(summary.hashes))fail('build_changed');
    console.log('App started both isolated workers');
    for (const index of [0,1]) {
      fs.writeFileSync(path.join(dir,'create-'+index),'',{flag:'wx'});
      await until(()=>{
        if(!fs.existsSync(path.join(dir,'created-'+index+'.json')))return false;
        const id=fs.readFileSync(path.join(dir,'sessionId'),'utf8').trim();
        const s=readState().sessions['antigravity:'+id];
        return s && antigravitySurface(s)==='app' && readJSONLTail(s.transcriptPath).at(-1)?.type==='PLANNER_RESPONSE';
      },150000,'client_answer_or_hook_missing');
      console.log('Disposable conversation ready',index+1);
      const code=await new Promise(resolve=>{
        const click=spawn(process.execPath,[path.join(REPO,'test/e2e/desktop-send.e2e.mjs'),dir,...(index?['--older']:[])],
          {cwd:REPO,env:dashboardEnv,windowsHide:true,stdio:['ignore','inherit','inherit']});
        click.on('error',()=>resolve(1));
        click.on('close',resolve);
      });
      if (code!==0) fail('click_not_confirmed');
    }
    if(JSON.stringify(hashes())!==JSON.stringify(summary.hashes))fail('source_modified_while_running');
    summary.verified=true;
  } catch(e) {
    summary.failure=e.reason||e.code||e.name;
    summary.loginRequired=/please sign in|login required|no valid credentials|starting login|authentication required/i.test(diagnostics);
    process.exitCode=1;
  } finally {
    fs.writeFileSync(path.join(dir,'finished'),'');
    write(path.join(cfg,'config.json'),{sidecars:{}});
    // Only the child of this test in its unique profile is owned by us.
    if (child.exitCode === null && child.pid && !child.killed) {
      // The language server can leave its managed Node child behind when only
      // the Electron parent exits. Limit cleanup to this fresh-profile tree.
      const result = await new Promise(resolve => execFile(
        path.join(process.env.SystemRoot, 'System32', 'taskkill.exe'),
        ['/PID', String(child.pid), '/T', '/F'], {windowsHide:true,timeout:12000},
        error => resolve(!error || child.exitCode !== null)));
      if (!result) {
        summary.cleanupFailure = 'isolated_process_tree';
        summary.verified = false;
        process.exitCode = 1;
      }
    }
    summary.finished=Date.now();
    write(path.join(dir,'app-run.json'),summary);
    console.log('App result',summary.verified?'confirmed':summary.failure||'unverified');
  }
}

if(process.argv[2]==='--seed'){
  try { await seed(process.argv[3]); } catch(e) {
    if(path.dirname(process.argv[3])===base)write(path.join(process.argv[3],'seed-failure.json'),{failure:e.reason||e.name});
    process.exitCode=1;
  }
} else await live();
