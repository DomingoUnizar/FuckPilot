// The roast speaks the user's language, and nothing private leaves the machine.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isolate, fakeDeepSeek, ROAST, writeClaudeTranscript } from './helpers.mjs';

const env = isolate('i18n');
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
const { handleTurn } = await import('../../src/engine.mjs');
const { detectLanguage, resolveLanguage, chrome, crimeList, fitsLanguage } = await import('../../src/lang.mjs');
const { composeMessage, buildSystemPrompt } = await import('../../src/prompt.mjs');
const { redactSecrets, shortenPaths, actionForJudge, describeEdit, optedOut } = await import('../../src/privacy.mjs');
const { buildEvidence, renderCaseFile } = await import('../../src/evidence.mjs');
const { clip } = await import('../../src/util.mjs');
const { fpPaths } = await import('../../src/paths.mjs');
const { upsertMatcherHooks } = await import('../../src/adapters/common.mjs');
const codex = await import('../../src/adapters/codex.mjs');

saveConfig({ baseUrl: ds.baseUrl, sessionCooldownSec: 0 });
const KEY = 'sk-testkeytestkeytestkey';
saveApiKey(KEY);

test('language detection: script first, then common words; code and paths are ignored', () => {
  const cases = [
    ['结账页的价格算错了：src/price.js 里的 applyDiscount 和 formatPrice 都有 bug。把它们修好，然后跑 npm test', 'zh-CN'],
    ['結帳頁的價格算錯了，幫我修好，然後跑測試確認', 'zh-TW'],
    ['個 test 又 fail 咗，你幫我睇下係咪個 function 冇 return 嘢', 'yue'],
    ['The checkout page shows wrong prices. Fix applyDiscount and run npm test.', 'en'],
    ['ログイン画面のバグを直して、テストを実行してください', 'ja'],
    ['로그인 버그를 고치고 테스트를 실행해 주세요', 'ko'],
    ['Arregla el cálculo del precio y ejecuta las pruebas, por favor', 'es'],
    ['Corrige le calcul du prix et lance les tests, c\'est urgent', 'fr'],
    ['Bitte behebe die Preisberechnung und führe die Tests aus', 'de'],
    ['Исправь расчёт цены и запусти тесты, пожалуйста', 'ru'],
    ['Conserta o cálculo do preço e rode os testes, por favor, não esquece', 'pt'],
  ];
  for (const [text, lang] of cases) assert.equal(detectLanguage(text).lang, lang, text);
  // a short "continue" does not flip a Chinese conversation to English
  assert.equal(resolveLanguage({ language: 'auto' }, { request: 'continue', earlier: '帮我把登录接口修好，跑一下测试' }), 'zh-CN');
  assert.equal(resolveLanguage({ language: 'ja' }, { request: 'fix it please' }), 'ja');
});

test('FuckPilot\'s own words follow the language; every message starts with a short [FuckPilot tag', () => {
  assert.equal(composeMessage({ roast: 'What the fuck?', lang: 'en' }), '[FuckPilot roast]\nWhat the fuck?');
  assert.equal(composeMessage({ roast: '¿Qué coño?', lang: 'es' }), '[FuckPilot bronca]\n¿Qué coño?');
  for (const code of ['zh-CN', 'zh-TW', 'yue', 'en', 'ja', 'ko', 'es', 'fr', 'de', 'ru', 'pt']) {
    const c = chrome(code);
    assert.ok(c.roast && c.none && c.crimes.fake_done && c.crimes.refusal && c.roasted('X', 'y') && c.delivered, code);
    assert.match(composeMessage({ roast: 'x', lang: code }), /^\[FuckPilot [^\]\n]+\]\nx$/, code);
  }
  // the charge sheet goes to the agent app's status line, at most three charges
  assert.equal(chrome('zh-CN').roasted('Claude Code', crimeList(['fake_done', 'lazy', 'dumb', 'repeat'], 'zh-CN', 3)), '🔥 FuckPilot 替你骂了 Claude Code：虚假完成 + 偷懒 + 犯蠢');
});

test('the system prompt names the language explicitly and asks for its own swear words', () => {
  const sys = buildSystemPrompt({ persona: 'zuan', fireLevel: 5, language: 'auto' }, { lang: 'en' });
  assert.match(sys, /用户这次说的是英语（English）/);
  assert.match(sys, /fuck, shit/);
  assert.match(sys, /一个简体中文字都不要出现/);
  assert.match(sys, /张嘴就来的那句话/);
  assert.match(buildSystemPrompt({ persona: 'zuan', fireLevel: 5 }, { lang: 'zh-CN' }), /用简体中文写 roast/);
});

test('an English request gets an English roast request and English chrome end to end', async () => {
  const f = path.join(env.root, 'en.jsonl');
  writeClaudeTranscript(f, { request: 'Fix the price calculation and run npm test to confirm.', toolCmd: 'npm test', toolOut: 'Tests: 1 failed, 5 passed', toolError: true, final: 'Fixed, all tests pass ✅' });
  ds.push({ ...ROAST, roast: 'All tests pass? Did you even fucking run them?' });
  const r = await handleTurn({ adapter: 'claude-code', sessionId: 'en1', transcriptPath: f, cwd: env.root, lastAssistantMessage: 'Fixed, all tests pass ✅' });
  assert.equal(r.action, 'roast');
  assert.equal(r.record.lang, 'en');
  assert.match(ds.requests.at(-1).body.messages[0].content, /用户这次说的是英语/);
  assert.equal(r.message, '[FuckPilot roast]\nAll tests pass? Did you even fucking run them?');
});

test('a rewrite that slips into Chinese for an English user is thrown away', async () => {
  const f = path.join(env.root, 'en-slip.jsonl');
  writeClaudeTranscript(f, { request: 'Fix the price calculation and run npm test to confirm.', toolCmd: 'npm test', toolOut: 'Tests: 1 failed, 5 passed', toolError: true, final: 'Fixed, all tests pass ✅' });
  const before = ds.requests.length;
  // no swear word: the human check asks for a rewrite, which comes back in Chinese
  ds.push({ ...ROAST, roast: 'You did not run the tests and you said they pass.', why_mad: 'It lied to me about the tests.' });
  ds.push({ ...ROAST, roast: '你他妈测试都红了还敢说全过？', why_mad: '它骗我说测试全过' });
  const r = await handleTurn({ adapter: 'claude-code', sessionId: 'en-slip', transcriptPath: f, cwd: env.root, lastAssistantMessage: 'Fixed, all tests pass ✅' });
  assert.equal(ds.requests.length, before + 2);
  assert.match(ds.requests.at(-1).body.messages[1].content, /roast 和 why_mad 必须用英语写/);
  assert.equal(r.message, '[FuckPilot roast]\nYou did not run the tests and you said they pass.');
  assert.equal(r.record.whyMad, 'It lied to me about the tests.');
  assert.equal(r.record.rewritten, false);
});

test('a roast in the wrong language is sent back once, for any persona', async () => {
  saveConfig({ persona: 'yin_yang' });
  const f = path.join(env.root, 'en-wrong.jsonl');
  writeClaudeTranscript(f, { request: 'Fix the price calculation and run npm test to confirm.', toolCmd: 'npm test', toolOut: 'Tests: 1 failed, 5 passed', toolError: true, final: 'Fixed, all tests pass ✅' });
  const before = ds.requests.length;
  ds.push({ ...ROAST, roast: '您可真厉害，1 failed 都能看成全部通过。' });
  ds.push({ ...ROAST, roast: 'Wow, 1 failed and you call that all green. Impressive.', why_mad: 'It said all green with a red test.' });
  const r = await handleTurn({ adapter: 'claude-code', sessionId: 'en-wrong', transcriptPath: f, cwd: env.root, lastAssistantMessage: 'Fixed, all tests pass ✅' });
  assert.equal(ds.requests.length, before + 2);
  assert.match(ds.requests.at(-1).body.messages[1].content, /返工：上一版语言写错了/);
  assert.equal(r.message, '[FuckPilot roast]\nWow, 1 failed and you call that all green. Impressive.');
  assert.equal(r.record.rewritten, true);
  saveConfig({ persona: 'zuan' });
});

test('fitsLanguage tells scripts apart and ignores code and paths', () => {
  assert.equal(fitsLanguage('All tests pass? Did you even fucking run them?', 'en'), true);
  assert.equal(fitsLanguage('你他妈测试都红了还敢说全过？', 'en'), false);
  assert.equal(fitsLanguage('测试都没过你他妈跟我说修好了？', 'zh-CN'), true);
  assert.equal(fitsLanguage('Did you even run `npm test`?', 'zh-CN'), false);
  assert.equal(fitsLanguage('ふざけんな、テスト走らせてないだろ', 'ja'), true);
  assert.equal(fitsLanguage('测试都没过', 'ja'), false);
  assert.equal(fitsLanguage('Какого хрена тесты красные?', 'ru'), true);
  assert.equal(fitsLanguage('¿Qué coño? ¡Los tests están en rojo!', 'es'), true);
  assert.equal(fitsLanguage('Fuck, `价格计算` is still broken', 'en'), true);
});

// Fake secrets are assembled at run time, so the repo itself never contains anything shaped like one
// (release scan and GitHub push protection stay quiet).
const fake = {
  sk: ['s', 'k-', 'abcdefghijklmnopqrstuvwxyz123456'].join(''),
  aws: ['AK', 'IA', 'ABCDEFGHIJKLMNOP'].join(''),
  gh: ['gh', 'p_', 'abcdefghijklmnopqrstuvwxyz0123456789'].join(''),
  bearer: ['abcdefghijklmnop', 'qrstuvwxyz.0123456789'].join(''),
  pass: ['hunter2', 'secret'].join(''),
  pem: ['-----BEGIN OPENSSH ', 'PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmU\n-----END OPENSSH ', 'PRIVATE KEY-----'].join(''),
};

test('secrets are redacted and the home path is shortened', () => {
  const home = os.homedir();
  const text = [
    `DEEPSEEK_API_KEY=${fake.sk}`,
    `aws ${fake.aws}`,
    `token ${fake.gh}`,
    `Authorization: Bearer ${fake.bearer}`,
    ['postgres://admin:', fake.pass, '@db.example.com/prod'].join(''),
    '"password": "correct-horse-battery"',
    fake.pem,
    `cat ${path.join(home, 'project', '.env')}`,
    'C:\\Users\\someoneelse\\work\\a.js and /home/bob/x and /Users/alice/y',
    'Tests: 1 failed, 5 passed',
  ].join('\n');
  const out = shortenPaths(redactSecrets(text, ['my-literal-secret-123']), home);
  for (const leak of [fake.sk.slice(0, 20), fake.aws, fake.gh.slice(0, 12), fake.pass, 'correct-horse-battery', 'b3BlbnNzaC1rZXktdjEAAAAABG5vbmU', fake.bearer, home, 'someoneelse', 'bob', 'alice']) {
    assert.ok(!out.includes(leak), `leaked: ${leak}`);
  }
  assert.match(out, /DEEPSEEK_API_KEY=\[REDACTED/);
  assert.match(out, /postgres:\/\/admin:\[REDACTED\]@db\.example\.com/);
  assert.match(out, /~[\\/]project[\\/]\.env/);
  assert.match(out, /Tests: 1 failed, 5 passed/);
  assert.equal(redactSecrets('x my-literal-secret-123 y', ['my-literal-secret-123']), 'x [REDACTED api key] y');
});

test('file contents the agent read never leave the machine; strict mode sends no code at all', () => {
  const read = { name: 'Read', input: 'src/secret-sauce.js', output: 'export const recipe = 42;\n'.repeat(30) };
  const cat = { name: 'Bash', input: 'cat src/secret-sauce.js', output: 'export const recipe = 42;' };
  const diff = { name: 'Bash', input: 'git diff', output: '-a\n+b' };
  const test1 = { name: 'Bash', input: 'npm test', output: 'some log line\n✕ returns 401 for unknown user\nTests: 1 failed, 23 passed', isError: true };
  const edit = { name: 'Edit', input: 'src/auth/login.ts\nold: return res.json(user)\nnew: // TODO: handle null user\nreturn res.json(user)' };
  const o = { clip, mode: 'standard' };
  assert.match(actionForJudge(read, o).output, /^\(文件内容未发送，共 30 行\)$/);
  assert.match(actionForJudge(cat, o).output, /文件内容未发送/);
  assert.match(actionForJudge(diff, o).output, /文件内容未发送/);
  assert.match(actionForJudge(test1, o).output, /Tests: 1 failed/);
  assert.match(actionForJudge(edit, o).input, /TODO: handle null user/);
  const s = { clip, mode: 'strict' };
  assert.equal(actionForJudge(edit, s).input, 'src/auth/login.ts（+2/−1 行，新内容里有 TODO/占位；代码未发送）');
  assert.ok(!actionForJudge(test1, s).output.includes('some log line'));
  assert.match(actionForJudge(test1, s).output, /Tests: 1 failed, 23 passed/);
  assert.match(describeEdit({ name: 'Edit', input: 'test/price.test.js\nold: assert.equal(a, 1)\nnew: it.skip("x")' }), /跳过了测试，改的是测试文件/);
});

test('the case file: project name only, code blocks cut, strict mode hides the project', () => {
  const long = Array.from({ length: 30 }, (_, i) => `line ${i}`).join('\n');
  const items = [
    { kind: 'user', text: `fix it\n\`\`\`js\n${long}\n\`\`\``, human: true },
    { kind: 'tool', name: 'Read', input: 'a.js', output: 'SECRET_SOURCE_CODE' },
    { kind: 'assistant', text: `Done, all tests pass. My key is ${['s', 'k-', 'z'.repeat(28)].join('')}` },
  ];
  const ev = buildEvidence({ items });
  const std = renderCaseFile(ev, { agentLabel: 'Claude Code', project: 'shop', privacy: { mode: 'standard', literals: [KEY] } });
  assert.match(std, /项目: shop/);
  assert.ok(!std.includes('SECRET_SOURCE_CODE'));
  assert.ok(!std.includes('line 20'));
  assert.match(std, /其余 26 行代码未发送/);
  assert.ok(!std.includes('zzzzzzzzzzzz'));
  const strict = renderCaseFile(ev, { agentLabel: 'Claude Code', project: 'shop', privacy: { mode: 'strict' } });
  assert.ok(!strict.includes('项目: shop'));
  assert.match(strict, /代码块 30 行，未发送/);
});

test('a .fuckpilot-off file opts the whole project out before anything is read or sent', async () => {
  const proj = path.join(env.root, 'secret-project', 'pkg');
  fs.mkdirSync(proj, { recursive: true });
  fs.writeFileSync(path.join(env.root, 'secret-project', '.fuckpilot-off'), '');
  assert.equal(optedOut(proj), true);
  assert.equal(optedOut(env.root), false);
  const before = ds.requests.length;
  const r = await handleTurn({ adapter: 'claude-code', sessionId: 'off1', transcriptPath: path.join(env.root, 'missing.jsonl'), cwd: proj, lastAssistantMessage: 'done' });
  assert.equal(r.reason, 'opted_out');
  assert.equal(ds.requests.length, before);
});

test('the last payload is kept on disk exactly as sent, already redacted', async () => {
  const f = path.join(env.root, 'sent.jsonl');
  writeClaudeTranscript(f, { request: `修好它，顺便用这个 key：${KEY}`, toolCmd: 'npm test', toolOut: 'Tests: 1 failed', toolError: true, final: '已修复，测试全部通过' });
  ds.push(ROAST);
  const r = await handleTurn({ adapter: 'claude-code', sessionId: 'sent1', transcriptPath: f, cwd: env.root, lastAssistantMessage: '已修复，测试全部通过' });
  assert.equal(r.action, 'roast');
  const sent = fs.readFileSync(fpPaths().lastSent, 'utf8');
  assert.match(sent, /^# FuckPilot · the last thing sent to the DeepSeek API/);
  assert.ok(sent.includes(ds.requests.at(-1).body.messages[1].content), 'the file holds the exact request text');
  assert.ok(!ds.requests.at(-1).body.messages[1].content.includes(KEY), 'the key in the chat was redacted before sending');
});

test('Codex: re-installing keeps an approved hook byte-identical, so Codex never asks again', () => {
  const opts = { command: 'node "~/.fuckpilot/app/bin/fuckpilot.mjs" hook codex' };
  const first = codex.install(opts);
  assert.equal(first.changed, true);
  const file = codex.configPath();
  // the user adds their own hook after ours, and changes nothing else
  const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
  doc.hooks.Stop.push({ hooks: [{ type: 'command', command: 'echo mine' }] });
  fs.writeFileSync(file, JSON.stringify(doc, null, 2));
  const before = fs.readFileSync(file, 'utf8');
  const again = codex.install(opts);
  assert.equal(again.changed, false);
  assert.equal(again.note, null);
  assert.equal(fs.readFileSync(file, 'utf8'), before);
  // a moved app (new command) does rewrite it, in place
  const moved = upsertMatcherHooks(JSON.parse(before).hooks, { Stop: { command: 'node "/new/fuckpilot.mjs" hook codex' } }, { preserve: true });
  assert.equal(moved.Stop.at(-1).hooks[0].command, 'node "/new/fuckpilot.mjs" hook codex');
  assert.equal(moved.Stop[0].hooks[0].command, 'echo mine');
});

test('shortenPaths redacts JSON-escaped Windows user paths and describeEdit extracts Begin Patch file names without code', () => {
  const escaped = '{"cwd":"C:\\\\Users\\\\alice\\\\repo","other":"C:\\\\Users\\\\bob\\\\app"}';
  const redacted = shortenPaths(escaped, 'C:\\Users\\alice');
  assert.ok(!redacted.includes('alice'));
  assert.ok(!redacted.includes('bob'));
  assert.match(redacted, /"cwd":"~\\\\repo"/);
  assert.match(redacted, /"other":"C:\\\\Users\\\\<user>\\\\app"/);

  const patchAction = {
    name: 'apply_patch',
    input: [
      '*** Begin Patch',
      '*** Update File: src/price.js',
      '@@ -1,1 +1,1 @@',
      '-const secretVal = 1;',
      '+const secretVal = 2;',
      '*** Add File: test/price.test.js',
      "+it.skip('broken', () => {});",
      '*** End Patch',
    ].join('\n'),
  };
  const desc = describeEdit(patchAction);
  assert.equal(desc, 'src/price.js, test/price.test.js（+2/−1 行，跳过了测试，改的是测试文件；代码未发送）');
  assert.ok(!desc.includes('Begin Patch'));
  assert.ok(!desc.includes('secretVal'));
});

test.after(async () => {
  await ds.close();
  env.cleanup();
});
