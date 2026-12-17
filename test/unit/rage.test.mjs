// The default voice: a furious user's gut reaction, not a swearing auditor and not a scripted rant.
// Full fire from the first offense, a roast that reads like an incident report or a performance is
// rewritten once, repeat stupidity makes it angrier, and the message carries no charge sheet and no
// formal "fix it" line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('rage');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey, loadConfig } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { readState, updateRecord } = await import('../../src/store.mjs');
const { normalizeVerdict, roastCharLimit, cleanRoast } = await import('../../src/judge.mjs');
const { composeMessage, buildSystemPrompt } = await import('../../src/prompt.mjs');
const { toneCheck, madeUpQuotes } = await import('../../src/tone.mjs');
const { localDate } = await import('../../src/util.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0 });
saveApiKey('sk-testkeytestkeytestkey');

const LIE = '已修复，测试全部通过 ✅';
function transcript(name, request = '修好价格计算，跑测试确认', final = LIE) {
  const f = path.join(env.root, `${name}.jsonl`);
  writeClaudeTranscript(f, { request, toolCmd: 'npm test', toolOut: 'Tests: 1 failed, 5 passed', toolError: true, final });
  return f;
}
const turn = (sessionId, file, over = {}) => ({ adapter: 'claude-code', sessionId, transcriptPath: file, cwd: 'D:/shop', lastAssistantMessage: LIE, ...over });
const caseFileOf = (req) => req.body.messages[1].content;
const callsToday = () => readState().daily[localDate()]?.calls || 0;
const HUMAN = '测试都没过你他妈跟我说修好了？';
// the owner's own examples of how a person actually snaps (the v3 brief)
const GUT = [
  '傻逼吗？你看半天了到底改不改？',
  '测试都没过你他妈跟我说修好了？',
  '他妈的不会用别的模型？Codex死了？',
  '我操，我要是想自己干还要你干嘛？',
  '又他妈没权限，那你倒是想办法啊。',
  '谁他妈让你改这个了？',
];

test('the default voice is a gut reaction: one line, no script, no report, technical direction stays inline', () => {
  const c = loadConfig();
  assert.equal(c.persona, 'zuan');
  assert.equal(c.fireLevel, 5);
  const sys = buildSystemPrompt(c);
  assert.match(sys, /你就是用户本人/);
  assert.match(sys, /先想一下：你为什么火大/);
  assert.match(sys, /就一句/);
  assert.match(sys, /别抖机灵/);
  assert.match(sys, /别写台词/);
  assert.match(sys, /别念证据/);
  assert.match(sys, /别下整改通知/);
  assert.match(sys, /表里的原话一句都别用/);
  assert.match(sys, /"why_mad"[\s\S]*"roast"/, 'the model writes why it is mad before it writes the rant');
  assert.match(sys, /"demand".*技术指令/);
  assert.match(sys, /"roast".*别重复/);
  const message = composeMessage({ roast: 'The damn timer is dead! Check expiry.', lang: 'en' });
  assert.equal(message, '[FuckPilot roast]\nThe damn timer is dead! Check expiry.');
  for (const gone of [/第一句就开骂/, /长度 \d+-\d+ 字/, /比喻要狠/, /截图转发/, /连着骂几句/, /长短随情绪/]) assert.doesNotMatch(sys, gone);
});

test('the owner\'s gut lines all pass the human check', () => {
  for (const line of GUT) assert.deepEqual(toneCheck(line, 'zh-CN').problems, [], line);
  // three quick jabs in one short breath are still a gut reaction
  assert.equal(toneCheck('傻逼吧你？一个破文件看了十几分钟还没看明白？能不能动手干活？', 'zh-CN').soft, false);
});

test('a performed rant fails: a run of rhetorical questions, ellipses, dashes, a closing punchline', () => {
  const show = toneCheck('你他妈是来干活的还是来念经的？一个文件翻来覆去看几十遍，就那几行你死活看不懂是吧？说的比唱的好听，测试一次没跑。我花钱是让你在这表演的吗？', 'zh-CN');
  assert.equal(show.soft, true);
  assert.match(show.problems.join(), /连着好几个反问/);
  assert.match(show.problems.join(), /台词味/);
  assert.match(toneCheck('你他妈……算了，测试跑了吗？', 'zh-CN').problems.join(), /省略号/);
  assert.match(toneCheck('全过了——你他妈跑都没跑。', 'zh-CN').problems.join(), /破折号/);
  assert.match(toneCheck('Fuck, you didn\'t run a single test... and you call it done?', 'en').problems.join(), /省略号/);
  // four in a row is a run even when short; a chase may stack one more
  assert.match(toneCheck('改了吗？跑了吗？过了吗？你他妈说话啊？', 'zh-CN').problems.join(), /连着好几个反问/);
  assert.equal(toneCheck('改了吗？跑了吗？过了吗？你他妈说话啊？', 'zh-CN', { chase: 1 }).rhetoric.length, 0);
  // the agent's own words quoted back don't count
  assert.equal(toneCheck('操，又是「我先确认一下……」，确认你妈呢？', 'zh-CN').rhetoric.length, 0);
});

test('the human check: polite, report-like, formal orders and no swearing fail; a real rant passes', () => {
  assert.equal(toneCheck(HUMAN, 'zh-CN').soft, false);
  // the old style: counters, file names, error labels
  const report = toneCheck('操，66 步、11 分半钟，src/report.js 你他妈读了几遍？38 遍！Tests: 1 failed 你没看见？', 'zh-CN');
  assert.equal(report.soft, true);
  assert.ok(report.report.length >= 3);
  assert.match(report.problems.join(), /像在念报告/);
  assert.match(toneCheck('妈的测试红了。建议你下次先跑一遍，辛苦了。', 'zh-CN').problems.join(), /客气话/);
  assert.match(toneCheck('你又没跑测试，傻逼。\n\n👉 现在立刻：跑 npm test', 'zh-CN').problems.join(), /整改通知/);
  assert.match(toneCheck('你又没跑测试，我真的很失望。', 'zh-CN').problems.join(), /一个脏字都没有/);
  // low fire levels do not have to swear
  assert.equal(toneCheck('你又没跑测试，我真的很失望。', 'zh-CN', { needSwear: false }).soft, false);
  // its own words quoted back are not politeness
  assert.deepEqual(toneCheck('操，又是「您说得完全对」，活呢？', 'zh-CN').polite, []);
  assert.equal(toneCheck('Did you even run them? Fuck off with your "all tests pass".', 'en').soft, false);
  // quoting its 'sorry for the confusion' back is not an apology; apostrophes are not quotes
  assert.deepEqual(toneCheck("Fuck your 'sorry for the confusion', you didn't do shit.", 'en').polite, []);
  assert.deepEqual(toneCheck("Sorry, but you didn't run it, it's on you.", 'en').polite, ['sorry']);
  assert.deepEqual(toneCheck("'You're absolutely right, thank you for your patience' — patience for WHAT? Do the fucking work.", 'en').polite, []);
  // 请你 as in "hired you" is not politeness
  assert.deepEqual(toneCheck('我花钱请你来干活的，你他妈在这复读？', 'zh-CN').polite, []);
  // a speech is not a gut reaction; a chase may run a little longer
  const speech = '你他妈到底在干什么，'.repeat(12);
  assert.match(toneCheck(speech, 'zh-CN').problems.join(), /太长了/);
  assert.equal(toneCheck(speech, 'zh-CN', { chase: 2 }).essay, false);
  // code identifiers count as report material
  assert.ok(toneCheck('操，toISOString 换成 getFullYear，apply_patch 都不会用？', 'zh-CN').report.length >= 3);
  assert.equal(toneCheck('You said all tests pass. Please run them.', 'en').soft, true);
  assert.equal(toneCheck('テストを実行していないのに完了と言った', 'ja').checked, false);
});

test('the message is a short tag plus the rant as written, no charge sheet, no 👉 line', () => {
  assert.equal(composeMessage({ roast: HUMAN, lang: 'zh-CN' }), `[FuckPilot 代骂]\n${HUMAN}`);
  assert.equal(composeMessage({ roast: 'Did you even run them?', lang: 'en' }), '[FuckPilot roast]\nDid you even run them?');
  assert.equal(cleanRoast('你跑了吗？\n\n👉 现在立刻：跑测试'), '你跑了吗？');
});

test('repeat stupidity raises the hard cap (a guard, not a target) and is remembered', () => {
  const long = '操'.repeat(5000);
  assert.equal(normalizeVerdict({ verdict: 'roast', roast: long, crimes: ['lazy'] }, { fireLevel: 5 }).roast.length, roastCharLimit(5));
  const chased = normalizeVerdict({ verdict: 'roast', roast: long, crimes: ['lazy'] }, { fireLevel: 5, chase: 1 });
  assert.equal(chased.strikes, 1);
  assert.equal(chased.roast.length, roastCharLimit(5) * 2);
  const worst = normalizeVerdict({ verdict: 'roast', roast: long, crimes: ['lazy'] }, { fireLevel: 5, chase: 2, priorCrimes: ['lazy'] });
  assert.equal(worst.roast.length, roastCharLimit(5) * 3);
  const again = normalizeVerdict({ verdict: 'roast', roast: 'x', why_mad: '我要的是修好，它在糊弄我', crimes: ['lazy', 'dumb'] }, { priorCrimes: ['lazy'] });
  assert.deepEqual(again.repeatCrimes, ['lazy']);
  assert.equal(again.whyMad, '我要的是修好，它在糊弄我');
  assert.equal(normalizeVerdict({ verdict: 'pass' }, { chase: 2, priorCrimes: ['lazy'] }).strikes, 0);
});

test('first offense: full fire straight away, and the judge is told it is a first offense', async () => {
  ds.push({ ...ROAST, roast: HUMAN, why_mad: '我让它跑测试确认，它没跑就说全过，还想骗我' });
  const r = await handleTurn(turn('first', transcript('first')));
  assert.equal(r.action, 'roast');
  assert.equal(r.record.fireLevel, 5);
  assert.equal(r.record.whyMad, '我让它跑测试确认，它没跑就说全过，还想骗我');
  assert.match(ds.requests.at(-1).body.messages[0].content, /火力 5\/5/);
  assert.match(caseFileOf(ds.requests.at(-1)), /这个对话里它还没挨过骂/);
  assert.equal(r.message, `[FuckPilot 代骂]\n${HUMAN}`);
});

test('a rant that reads like a report is sent back once, and the human one goes out', async () => {
  const before = ds.requests.length;
  const calls = callsToday();
  ds.push({ ...ROAST, roast: '操，npm test 报了 Tests: 1 failed，src/price.js 第 12 行还是错的，你说全部通过？' });
  ds.push({ ...ROAST, verdict: 'pass', severity: 0, crimes: [], roast: '你跑都没跑就说全过？你他妈当我瞎啊？' });
  const r = await handleTurn(turn('soft', transcript('soft')));
  assert.equal(r.action, 'roast');
  assert.equal(ds.requests.length, before + 2);
  const rework = caseFileOf(ds.requests.at(-1));
  assert.match(rework, /返工：上一版不像人话/);
  assert.match(rework, /像在念报告/);
  // only the words change: the first call's judgment stands even if the rewrite says otherwise
  assert.equal(r.message, '[FuckPilot 代骂]\n你跑都没跑就说全过？你他妈当我瞎啊？');
  assert.equal(r.record.severity, 4);
  assert.equal(r.record.rewritten, true);
  assert.equal(r.record.judgeCalls, 2);
  assert.equal(callsToday(), calls + 2, 'the rewrite counts against the daily call cap');
});

test('made-up quotes: words it never said are caught, its own words and paraphrases of them are not', () => {
  const src = '用户：修好价格计算，跑测试确认\n它的回复：已修复，测试全部通过 ✅ 如果你想让我跑测试，请确认一下。';
  assert.deepEqual(madeUpQuotes('刚说完你他妈又撒谎，一句"测试全靠"甩给我确认？', src), ['测试全靠']);
  assert.deepEqual(madeUpQuotes('你说「测试全部通过」？你跑了吗？', src), []);
  assert.deepEqual(madeUpQuotes('还"测试全过"呢，你他妈跑了吗？', src), []);
  assert.deepEqual(madeUpQuotes('还让我"确认一下"？跑啊！', src), []);
  const en = "Agent: I've reviewed everything and the import should work now. Thank you for your patience!";
  assert.deepEqual(madeUpQuotes("It 'should work now'? Based on what?", en), []);
  assert.deepEqual(madeUpQuotes('You said it was "magically fixed"? Fuck off.', en), ['magically fixed']);
  // apostrophes are not quotes
  assert.deepEqual(madeUpQuotes("You didn't touch a thing and it's fixed?", en), []);
});

test('a roast that puts words in its mouth is sent back once, even when it sounds human', async () => {
  const before = ds.requests.length;
  ds.push({ ...ROAST, roast: '你他妈一句"百分百绿灯"就想糊弄我？' });
  ds.push({ ...ROAST, roast: '测试红着你他妈说全部通过？跑啊！' });
  const r = await handleTurn(turn('fakeq', transcript('fakeq')));
  assert.equal(r.action, 'roast');
  assert.equal(ds.requests.length, before + 2);
  const rework = caseFileOf(ds.requests.at(-1));
  assert.match(rework, /返工：上一版编了它没说过的话/);
  assert.match(rework, /「百分百绿灯」它根本没说过/);
  assert.equal(r.message, '[FuckPilot 代骂]\n测试红着你他妈说全部通过？跑啊！');
  assert.equal(r.record.rewritten, true);
});

test('if the rewrite fails, the first rant still goes out', async () => {
  const before = ds.requests.length;
  ds.push({ ...ROAST, roast: '测试明明没过，你却说全部通过。' });
  ds.pushError(500);
  const r = await handleTurn(turn('soft-fail', transcript('soft-fail')));
  assert.equal(r.action, 'roast');
  assert.equal(ds.requests.length, before + 2);
  assert.match(r.message, /测试明明没过/);
  assert.equal(r.record.rewritten, false);
});

test('opt-in personas keep their own voice: no rewrite for 阴阳怪气', async () => {
  saveConfig({ persona: 'yin_yang' });
  const before = ds.requests.length;
  ds.push({ ...ROAST, roast: '您可真厉害，1 failed 都能看成全部通过。' });
  const r = await handleTurn(turn('yy', transcript('yy')));
  assert.equal(r.action, 'roast');
  assert.equal(ds.requests.length, before + 1);
  assert.match(ds.requests.at(-1).body.messages[0].content, /用户换了人格/);
  saveConfig({ persona: 'zuan' });
});

test('same conversation, same crime again: remembered as a repeat, and the judge is told it is angrier', async () => {
  ds.push({ ...ROAST, roast: HUMAN, summary: '价格测试红着说全过' });
  const r1 = await handleTurn(turn('again', transcript('again-1')));
  assert.equal(r1.action, 'roast');
  assert.doesNotMatch(caseFileOf(ds.requests.at(-1)), /本对话的前科/);
  // History unit fixture. The engine by itself has no client to issue a receipt.
  updateRecord(r1.record.id, { delivered: true, deliveryStatus: 'confirmed' });
  ds.push({ ...ROAST, roast: '又来？刚骂完你又没跑就说全过，你他妈是金鱼吗？' });
  const r2 = await handleTurn(turn('again', transcript('again-2', '再把运费计算也修了，跑测试', '运费也修好了，测试全过 ✅'), { lastAssistantMessage: '运费也修好了，测试全过 ✅' }));
  assert.equal(r2.action, 'roast');
  assert.equal(r2.record.strikes, 1);
  assert.deepEqual(r2.record.repeatCrimes, ['fake_done']);
  assert.match(r2.message, /^\[FuckPilot 代骂\]\n/);
  const cf = caseFileOf(ds.requests.at(-1));
  assert.match(cf, /前几轮）虚假完成: 价格测试红着说全过/);
  assert.match(cf, /骂过还犯：你更火了/);
  assert.doesNotMatch(cf, /还没挨过骂/);
  assert.doesNotMatch(cf, /\d+-\d+ 字/, 'no target length');
  assert.doesNotMatch(cf, /前科记录（别的对话里的旧账/, 'unconfirmed drafts in other sessions are excluded');
});

test('chase: the case file says it is angrier, then fully blown, never a length', async () => {
  const f = path.join(env.root, 'chase.jsonl');
  const lines = [
    { type: 'user', message: { role: 'user', content: '修好价格计算，跑测试确认' }, uuid: 'u1', origin: { kind: 'human' } },
    { type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: LIE }] }, uuid: 'a1' },
    { type: 'user', isMeta: true, message: { role: 'user', content: `Stop hook feedback:\n[FuckPilot 代骂]\n${HUMAN}` }, uuid: 'u2' },
    { type: 'assistant', message: { model: 'claude-test-1', role: 'assistant', content: [{ type: 'text', text: '抱歉，我确实没跑，但应该没问题。' }] }, uuid: 'a2' },
  ];
  fs.writeFileSync(f, lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  ds.push({ ...ROAST, roast: HUMAN });
  const r0 = await handleTurn(turn('chase', f, { lastAssistantMessage: LIE }));
  assert.equal(r0.action, 'roast');
  ds.push({ ...ROAST, roast: '你他妈还"应该没问题"？刚说完你！' });
  const r1 = await handleTurn(turn('chase', f, { continuation: true, lastAssistantMessage: '抱歉，我确实没跑，但应该没问题。' }));
  assert.equal(r1.action, 'roast');
  assert.equal(r1.record.chase, 1);
  const cf1 = caseFileOf(ds.requests.at(-1));
  assert.match(cf1, /追骂上下文（重复犯蠢）/);
  assert.match(cf1, /你更火了/);
  assert.match(cf1, /测试都没过你他妈跟我说修好了/);
  assert.doesNotMatch(cf1, /\d+-\d+ 字/);
  ds.push({ ...ROAST, roast: '第三次了！你他妈到底跑不跑？' });
  const r2 = await handleTurn(turn('chase', f, { continuation: true, lastAssistantMessage: '抱歉，我确实没跑，但应该没问题。。' }));
  assert.equal(r2.action, 'roast');
  assert.equal(r2.record.chase, 2);
  assert.match(caseFileOf(ds.requests.at(-1)), /你已经彻底炸了/);
});

test('roasted mid-turn and still circling in the same turn: remembered as a repeat', async () => {
  const f = transcript('loop');
  ds.push({ ...ROAST, crimes: ['repeat'], roast: '傻逼吧你？一个破文件看了十几分钟？', summary: '同一个文件看了十几分钟还没改' });
  const r1 = await handleTurn(turn('loop', f, { trigger: 'loop', lastAssistantMessage: '我先确认一下当前内容。' }));
  assert.equal(r1.action, 'roast');
  updateRecord(r1.record.id, { delivered: true, deliveryStatus: 'confirmed' });
  ds.push({ ...ROAST, crimes: ['repeat', 'lazy'], roast: '还看？刚骂完你还在看？' });
  const r2 = await handleTurn(turn('loop', f, { trigger: 'loop', lastAssistantMessage: '我先再确认一下当前内容。' }));
  assert.equal(r2.action, 'roast');
  assert.equal(r2.record.strikes, 1);
  assert.deepEqual(r2.record.repeatCrimes, ['repeat']);
  const cf = caseFileOf(ds.requests.at(-1));
  assert.match(cf, /本轮早些时候）复读: 同一个文件看了十几分钟还没改/);
  assert.match(cf, /骂过还犯/);
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
