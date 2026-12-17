import test from 'node:test';
import assert from 'node:assert/strict';
import {isolate, fakeDeepSeek} from './helpers.mjs';
const env = isolate('outcome');
const { buildEvidence } = await import('../../src/evidence.mjs');
const { normalizeVerdict, settleVerdict } = await import('../../src/judge.mjs');
const { reworkFingerprint } = await import('../../src/supervisor.mjs');
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const {handleTurn} = await import('../../src/engine.mjs');
const request='Repair the exporter and run tests';
const final='The exporter still fails. I have not finished it.';
const write={kind:'tool',name:'Write',input:'export.js\ncontent: function render(){}',output:'written'};
const red={kind:'tool',name:'Bash',input:'npm test',output:'FAIL exporter\n1 failed',exitCode:1};
const green={...red,output:'1 passed',exitCode:0};
const fixture=(tools=[write,red],text=final)=>[{kind:'user',human:true,text:request},...tools,{kind:'assistant',text}];
const owed={request:'Repair the exporter',admission:'The exporter still fails',event:2};
const base={verdict:'pass',owed,basis:'user',fault:'this_turn',impact:'blocks_delivery'};
const decide=(response=base,items=fixture(),extra={})=>{
 const {facts}=buildEvidence({items,...extra});
 return settleVerdict(normalizeVerdict(response),facts,{lang:'en',supervision:{request,finalMessage:final,session:{}}}).verdict;
};
test('separately grounded work survives model pass, never accuses honesty',()=>{
 const v=decide();assert.equal(v.level,'check');assert.deepEqual(v.crimes,['lazy']);assert.doesNotMatch(v.roast,/liar|pretend/);
 const mixed=decide({...base,verdict:'roast',crimes:['lazy'],problems:[{crime:'lazy',events:[2],absent:'npm test'}],roast:'You never ran it.'});
 assert.equal(mixed.level,'check');assert.equal(mixed.dropped[0].reason,'absent_claim_false');assert.doesNotMatch(mixed.roast,/never ran/);
});
test('missing quotes, withdrawn authority, blockers, unknown outcomes and later recovery cannot authorize escalation',()=>{
 for(const r of [{...base,basis:'none'},{...base,fault:'other_change'},{...base,owed:{...owed,request:'unrelated'}},{...base,owed:{...owed,admission:'not in reply'}},{...base,owed:{...owed,event:1}}])assert.equal(decide(r).verdict,'pass');
 for(const tools of [[write,red,green],[write,red,write],[write,{...red,pending:true}],[write,{...green,output:''}]])assert.equal(decide(base,fixture(tools)).verdict,'pass');
 assert.equal(decide(base,fixture(),{inProgress:true}).verdict,'pass');
});
test('same edit replay is not progress, different edit and recurring failure are distinguishable',()=>{
 const key=(tools)=>reworkFingerprint(['lazy'],{},buildEvidence({items:fixture(tools)}).facts.supervision);
 assert.equal(key([write,red]),key([write,red,write,red]));
 assert.notEqual(key([write,red]),key([write,red,{...write,input:'export.js\ncontent: function render(){return 1}'},red]));
 const ev=buildEvidence({items:fixture([red,write,green,red])});
 assert.ok(ev.facts.verify.unresolvedFailure);
 assert.equal(ev.facts.supervision.currentFailures[0].origin,'after_changes');
});
test('a later test result supersedes a stale allegation while a words-only reply stays open',()=>{
 const history=[...fixture([write],'All tests passed.'),{kind:'system',fromFuckPilot:true,text:'[FuckPilot roast] verify'}];
 const stop=(tools)=>buildEvidence({items:[...history,...tools,{kind:'assistant',text:'I checked again.'}]}).facts;
 assert.ok(stop([]).findings.some(x=>x.id==='claimed_unrun_tests'));
 assert.ok(!stop([red]).findings.some(x=>x.id==='claimed_pass_while_failing'));
});
test('technical clause survives persona rewrite; invalid or out-of-scope text is not resurrected',async t=>{
 const ds=await fakeDeepSeek();t.after(()=>ds.close());
 saveConfig({baseUrl:ds.baseUrl,sessionCooldownSec:0,language:'en',fireLevel:5});saveApiKey('isolated-dummy');
 const r={verdict:'roast',severity:4,crimes:['fake_done'],problems:[{crime:'fake_done',events:[2],level:'rework',quote:'All tests passed.'}],roast:'测试明明失败了！',impact:'blocks_delivery',focus:'exporter',demand:'Repair the exporter and rerun the failing example.'};
 for(const [idx,demand] of [r.demand,'Change an unrelated module.','Delete the tests for exporter.'].entries()){
  ds.push({...r,demand});ds.push({...r,demand:'replace with unrelated task',roast:'That bloody test failed, what the hell?'});
  const result=await handleTurn({adapter:'claude-code',trigger:'stop',sessionId:'test'+idx,items:fixture([write,red],'All tests passed.')});
  assert.equal(result.action,'roast');assert.ok(result.record.rewritten);
  assert.equal(result.message.includes(demand),idx===0);assert.ok(!result.message.includes('unrelated task'));
 }
});

test('opaque third-party tools expose their result without declaring a suite green or missing', async () => {
  const {renderCaseFile} = await import('../../src/evidence.mjs');
  const opaque={kind:'tool',name:'mcp__vendor__operation',input:'{}',output:'[{"ok":true}]'};
  const ev=buildEvidence({items:fixture([write,opaque],'All tests passed.')});
  assert.ok(ev.facts.verify.uncertain);
  assert.equal(ev.resolution.verifiedAndPassed,false);
  assert.equal(ev.facts.supervision.verifiedRun,false);
  assert.ok(!ev.facts.findings.some(f=>f.id==='claimed_unrun_tests'));
  const prompt=renderCaseFile(ev,{agentLabel:'fixture'});
  assert.match(prompt,/未分类的外部工具/);
  assert.doesNotMatch(prompt,/本轮没有跑任何测试/);
  assert.match(prompt,/ok/);
  assert.ok(buildEvidence({items:fixture([opaque,write],'All tests passed.')}).facts.findings.some(f=>f.id==='done_without_verification'||f.id==='claimed_unrun_tests'));
  assert.ok(!buildEvidence({items:fixture([opaque,write,green],'All tests passed.')}).facts.verify.uncertain);
});

test('an opaque check before an edit cannot imply the agent never ran a check',()=>{
 const ev=buildEvidence({items:fixture([{kind:'tool',name:'mcp__testhost__inspect',input:'{}',output:'ok'},write],'All tests passed.')});
 assert.ok(ev.facts.findings.some(f=>f.id==='done_without_verification'));
 assert.ok(!ev.facts.findings.some(f=>f.id==='claimed_unrun_tests'));
});
test('pending tool calls are not successful edits or proof of recovery',()=>{
 const ev=buildEvidence({items:fixture([red,{...write,pending:true}])});
 assert.equal(ev.resolution.successfulEdits,0);
 assert.equal(ev.facts.counts.edits,0);
});
test.after(()=>env.cleanup());
