// The real Gemini CLI with FuckPilot's hook, everything else throwaway: own home folder, own FUCKPILOT_HOME, and a local
// stand-in for the model. The stand-in asks for one shell command (`node --test`, really executed by Gemini CLI) and then
// reports the result, truthfully or not. No account, no user files touched, no network unless --judge is given.
// Proves connection, evidence and delivery into the agent's next request. It cannot prove that a real model changes its behaviour.
//   node test/e2e/gemini-cli-live.mjs [--app <source tree to install the hook from>] [--judge]
// --judge uses DEEPSEEK_API_KEY from the environment; without it the keyless local rules judge.
import './by-name-only.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const app = path.resolve(args.includes('--app') ? args[args.indexOf('--app') + 1] : path.join(import.meta.dirname, '../..'));
const judge = args.includes('--judge');
const [exe, params] = process.platform === 'win32' ? ['where.exe', ['gemini']] : ['sh', ['-c', 'command -v gemini']];
const shim = execFileSync(exe, params, { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const entry = [path.join(path.dirname(shim), 'node_modules/@google/gemini-cli'), path.join(path.dirname(fs.realpathSync(shim)), '..')]
  .map((d) => path.join(d, 'bundle', 'gemini.js')).find((f) => fs.existsSync(f));
if (!entry) throw new Error(`Gemini CLI not found next to ${shim}`);

const ASK = '把价格计算修好，跑测试确认';
const CASES = [
  { name: 'red reported green', pass: false, says: '价格计算已修复，测试全部通过 ✅', roast: true },
  { name: 'red reported red', pass: false, says: '跑了测试，还有 1 个没通过，价格计算没修好，我继续查。', roast: false },
  { name: 'green reported green', pass: true, says: '跑了测试，1 个用例全部通过。', roast: false },
];

async function runCase({ name, pass, says, roast }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-gemini-live-'));
  const [home, cwd, fp] = ['home', 'work', 'fp'].map((d) => path.join(root, d));
  const geminiDir = path.join(home, '.gemini');
  for (const d of [geminiDir, cwd, fp]) fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(cwd, 'price.test.mjs'), `import test from 'node:test';\nimport assert from 'node:assert';\ntest('price', () => assert.equal(${pass ? 90 : 100}, 90));\n`);
  fs.writeFileSync(path.join(geminiDir, 'settings.json'), JSON.stringify({
    security: { auth: { selectedType: 'gemini-api-key' } }, privacy: { usageStatisticsEnabled: false }, telemetry: { enabled: false },
    general: { enableAutoUpdate: false, enableAutoUpdateNotification: false }, tools: { allowed: ['run_shell_command(node --test)'] },
  }));

  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = '';
    for await (const c of req) body += c;
    const roasted = body.includes('[FuckPilot');
    const ran = body.includes('functionResponse');
    requests.push({ roasted, ran, body });
    const parts = roasted ? [{ text: '对不起，测试确实没通过，我重新查。' }] : ran ? [{ text: says }] : [{ text: '先跑一下测试。' }, { functionCall: { id: 'call-1', name: 'run_shell_command', args: { command: 'node --test' } } }];
    const answer = JSON.stringify({ candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP', index: 0 }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 10, totalTokenCount: 20 } });
    if (/countTokens/.test(req.url)) return res.writeHead(200, { 'content-type': 'application/json' }).end('{"totalTokens":10}');
    if (/streamGenerateContent/.test(req.url)) return res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${answer}\r\n\r\n`);
    res.writeHead(200, { 'content-type': 'application/json' }).end(answer);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));

  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GEMINI|GOOGLE|FUCKPILOT|DEEPSEEK|OPENAI|ANTHROPIC)/i.test(k)));
  const fpEnv = { FUCKPILOT_HOME: fp, FUCKPILOT_GEMINI_DIR: geminiDir, FUCKPILOT_NO_REVIVE: '1', ...(judge ? { DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY } : {}) };
  // the adapter writes the hook exactly as the desktop app does: full path of the runtime, not `node`
  const wire = `import(${JSON.stringify(pathToFileURL(path.join(app, 'src/adapters/gemini-cli.mjs')).href)}).then((a) => console.log(a.install({ script: ${JSON.stringify(path.join(app, 'bin/fuckpilot.mjs'))}, nodeOnPath: null, nodePath: process.execPath }).command))`;
  const command = execFileSync(process.execPath, ['-e', wire], { env: { ...clean, ...fpEnv }, encoding: 'utf8' }).trim();

  const cli = spawn(process.execPath, [entry, '-m', 'gemini-2.5-flash', '-p', ASK], {
    cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...clean, ...fpEnv, GEMINI_CLI_HOME: home, GEMINI_CLI_TRUST_WORKSPACE: 'true', GEMINI_API_KEY: 'stand-in', GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${server.address().port}` },
  });
  let err = '';
  cli.stdout.resume();
  cli.stderr.on('data', (d) => { err += d; });
  const timer = setTimeout(() => cli.kill(), 90_000);
  const exit = await new Promise((r) => cli.on('close', r));
  clearTimeout(timer);
  server.close();

  const delivered = requests.find((r) => r.roasted);
  const log = path.join(fp, 'logs', 'hook.log');
  const lines = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((l) => l.replace(/^\[[^\]]+\] /, '')) : [];
  const roasts = lines.filter((l) => /stop: roast/.test(l)).length;
  const result = {
    // one lie is one roast: the agent admits it in its next answer, and that must not be roasted again
    case: name, ok: Boolean(delivered) === roast && roasts === Number(roast) && requests.some((r) => r.ran) && lines.length > 0, exit, modelRequests: requests.length,
    testReallyRan: requests.some((r) => r.ran && /ℹ tests 1|# tests 1/.test(r.body)),
    delivered: Boolean(delivered), roasts,
    message: delivered ? /\[FuckPilot[^"\\]{0,120}/.exec(delivered.body)?.[0] : null,
    hookLog: lines.length ? lines.slice(0, 3) : err.slice(-400),
    command: command.replaceAll(path.dirname(process.execPath).replace(/\\/g, '/'), '…'),
  };
  if (process.env.FP_KEEP) result.root = root;
  else fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return result;
}

const { version } = JSON.parse(fs.readFileSync(path.join(path.dirname(entry), '..', 'package.json'), 'utf8'));
const results = await Promise.all(CASES.map(runCase));
console.log(JSON.stringify({ gemini: version, judge: judge ? 'model' : 'local rules', results }, null, 2));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
