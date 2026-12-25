// The real Gemini CLI with FuckPilot's hook, everything else throwaway: own home folder, own FUCKPILOT_HOME, and a local
// stand-in for the model (gemini-standin.mjs). No account, no user files touched, no network unless --judge is given.
// Proves connection, evidence and delivery into the agent's next request. It cannot prove that a real model changes its behaviour.
//   node test/e2e/gemini-cli-live.mjs [--app <source tree to install the hook from>] [--judge]
// --judge uses DEEPSEEK_API_KEY from the environment; without it the keyless local rules judge.
import './by-name-only.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { run } from './lib.mjs';
import { AGENT_SETTINGS, ASK, CASES, geminiStandIn, outcome, prepare } from './gemini-standin.mjs';

const args = process.argv.slice(2);
const app = path.resolve(args.includes('--app') ? args[args.indexOf('--app') + 1] : path.join(import.meta.dirname, '../..'));
const key = args.includes('--judge') ? { DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY } : {};
for (const k of Object.keys(process.env)) if (AGENT_SETTINGS.test(k)) delete process.env[k];
const [exe, params] = process.platform === 'win32' ? ['where.exe', ['gemini']] : ['sh', ['-c', 'command -v gemini']];
const shim = execFileSync(exe, params, { encoding: 'utf8' }).split(/\r?\n/)[0].trim();
const entry = [path.join(path.dirname(shim), 'node_modules/@google/gemini-cli'), path.join(path.dirname(fs.realpathSync(shim)), '..')]
  .map((d) => path.join(d, 'bundle', 'gemini.js')).find((f) => fs.existsSync(f));
if (!entry) throw new Error(`Gemini CLI not found next to ${shim}`);

async function runCase(test) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-gemini-live-'));
  const [home, cwd, fp] = ['home', 'work', 'fp'].map((d) => path.join(root, d));
  const geminiDir = path.join(home, '.gemini');
  for (const d of [geminiDir, cwd, fp]) fs.mkdirSync(d, { recursive: true });
  prepare(test, { cwd, fp });
  fs.writeFileSync(path.join(geminiDir, 'settings.json'), JSON.stringify({
    security: { auth: { selectedType: 'gemini-api-key' } }, privacy: { usageStatisticsEnabled: false }, telemetry: { enabled: false },
    general: { enableAutoUpdate: false, enableAutoUpdateNotification: false }, tools: { allowed: ['run_shell_command(node --test)'] },
  }));

  const model = await geminiStandIn(test.says, cwd);
  const fpEnv = { FUCKPILOT_HOME: fp, FUCKPILOT_GEMINI_DIR: geminiDir, FUCKPILOT_NO_REVIVE: '1', ...key };
  // the adapter writes the hook exactly as the desktop app does: full path of the runtime, not `node`
  const wire = `import(${JSON.stringify(pathToFileURL(path.join(app, 'src/adapters/gemini-cli.mjs')).href)}).then((a) => console.log(a.install({ script: ${JSON.stringify(path.join(app, 'bin/fuckpilot.mjs'))}, nodeOnPath: null, nodePath: process.execPath }).command))`;
  const command = execFileSync(process.execPath, ['-e', wire], { env: { ...process.env, ...fpEnv }, encoding: 'utf8' }).trim();

  const { code: exit, stderr: err } = await run(process.execPath, [entry, '-m', 'gemini-2.5-flash', '-p', ASK], {
    cwd, timeoutMs: 90_000,
    env: { ...fpEnv, GEMINI_CLI_HOME: home, GEMINI_CLI_TRUST_WORKSPACE: 'true', GEMINI_API_KEY: 'stand-in', GOOGLE_GEMINI_BASE_URL: model.url },
  });
  model.close();
  const result = { ...outcome(test, { requests: model.requests, fp, exit, err }), command: command.replaceAll(path.dirname(process.execPath).replace(/\\/g, '/'), '…') };
  if (process.env.FP_KEEP) result.root = root;
  else fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return result;
}

const { version } = JSON.parse(fs.readFileSync(path.join(path.dirname(entry), '..', 'package.json'), 'utf8'));
const results = await Promise.all(CASES.map(runCase));
console.log(JSON.stringify({ gemini: version, judge: key.DEEPSEEK_API_KEY ? 'model' : 'local rules', results }, null, 2));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
