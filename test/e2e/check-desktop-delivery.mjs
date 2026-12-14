// Read-only cross-check of a disposable desktop run against client-owned logs.
// All console output is aggregate. Caller supplies the dedicated test directory.
import fs from 'node:fs';
import path from 'node:path';
import { readRecords, readState, computeStats } from '../../src/store.mjs';
import { readJSONLTail, transcriptReceiptCount } from '../../src/transcripts.mjs';
import { antigravitySurface } from '../../src/antigravity-sidecar.mjs';
import { REPO } from './lib.mjs';
const dir = fs.realpathSync(process.argv[2]);
const check = (v, code) => { if (!v) throw Error(code); };
check(/^live-clients[\\/]desktop-[a-z0-9]+$/i.test(path.relative(path.join(REPO, 'test-results'), dir)), 'test_scope');
process.env.FUCKPILOT_HOME = path.join(dir,'fp');
const read = f => fs.readFileSync(path.join(dir,f),'utf8').trim();
const target = read('first-test-id'), control = read('sessionId');
const sessions = readState().sessions;
const tests = fs.readdirSync(dir).filter(f => /^dashboard-\d+\.json$/.test(f))
  .map(f => JSON.parse(read(f))).filter(r => r.confirmed);
check(tests.length === 2 && tests.every(t => t.checks.no_manual_turn && t.checks.exact_user_message_once &&
  t.checks.immediate_channel && t.checks.real_generation && t.checks.page_no_errors), 'dashboard_evidence');
check(tests.some(t => t.checks.single_target) && tests.some(t => t.checks.most_recent_is_control &&
  t.checks.ambiguous_requires_choice && t.checks.other_session_unchanged), 'target_evidence');
check(target !== control, 'distinct_targets');
const events = id => {
  const session = sessions['antigravity:' + id];
  check(antigravitySurface(session) === 'app' && session.sessionId === id, 'scope');
  return readJSONLTail(session.transcriptPath);
};
const log=events(target);
const entries=log.filter(e=>e.source==='USER_EXPLICIT' && e.type==='USER_INPUT' && e.status==='DONE');
const normalize=text=>String(text).replace(/\s+/g,' ').trim();
const rows=readRecords().filter(r=>r.sessionId===target && r.verdict==='roast');
check(entries.length===3 && rows.length===2 && computeStats(rows,rows[0].deliveredAt).today.delivered===2,'count_mismatch');
for (const [i,r] of rows.entries()) {
  const input=entries[i+1];
  const msg=/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/.exec(input.content)?.[1] || input.content;
  check(r.deliveredVia==='agentapi' && r.confirmedBy==='transcript' && r.attempts===1 && !r.queuedAt && r.usage?.out>0,'wrong_transport');
  check(normalize(msg)===normalize(r.message) && transcriptReceiptCount('antigravity', sessions['antigravity:'+target].transcriptPath,r.message)===1,'wrong_text');
  check(log.some(e=>e.step_index>input.step_index && e.step_index<(entries[i+2]?.step_index ?? Infinity) &&
    e.type==='PLANNER_RESPONSE' && e.status==='DONE' && e.content?.trim()),'no_reply');
  check(r.sendingAt>=r.ts && r.deliveredAt>=r.sendingAt && r.deliveredAt-r.ts<10000,'timing');
}
check(!events(control).some(e=>e.type==='USER_INPUT' && e.content?.includes('[FuckPilot')), 'control_contaminated');
console.log('Antigravity App: 2 clicks, 2 exact user inputs, 2 replies, 0 intervening prompts, 0 control deliveries');
