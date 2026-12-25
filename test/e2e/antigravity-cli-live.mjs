// The real Antigravity command line with FuckPilot's hook, everything else throwaway: own user folder, own FUCKPILOT_HOME,
// and a local stand-in for the model (gemini-standin.mjs). No account and no quota used, ~/.gemini not touched.
// Proves connection, evidence and delivery into the agent's next request. It cannot prove that a real model changes its
// behaviour, and it does not cover the window of the Antigravity App, which wants a Google sign-in in a fresh folder.
//   node test/e2e/antigravity-cli-live.mjs [--app <source tree to install the hook from>] [--judge]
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
const [exe, params] = process.platform === 'win32' ? ['where.exe', ['agy']] : ['sh', ['-c', 'command -v agy']];
const agy = execFileSync(exe, params, { encoding: 'utf8' }).split(/\r?\n/)[0].trim();

async function runCase(test) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fp-antigravity-live-'));
  const [user, cwd, fp] = ['user', 'work', 'fp'].map((d) => path.join(root, d));
  const gemini = path.join(user, '.gemini');
  const windows = { USERPROFILE: user, APPDATA: path.join(user, 'AppData/Roaming'), LOCALAPPDATA: path.join(user, 'AppData/Local'), TEMP: path.join(user, 'AppData/Local/Temp'), TMP: path.join(user, 'AppData/Local/Temp') };
  for (const d of [path.join(gemini, 'config'), cwd, fp, ...(process.platform === 'win32' ? Object.values(windows) : [])]) fs.mkdirSync(d, { recursive: true });
  prepare(test, { cwd, fp });

  const model = await geminiStandIn(test.says, cwd);
  const fpEnv = { FUCKPILOT_HOME: fp, FUCKPILOT_GEMINI_DIR: gemini, FUCKPILOT_NO_REVIVE: '1', ...key };
  // the adapter writes the hook exactly as the desktop app does: full path of the runtime, not `node`
  const wire = `import(${JSON.stringify(pathToFileURL(path.join(app, 'src/adapters/antigravity.mjs')).href)}).then((a) => a.install({ script: ${JSON.stringify(path.join(app, 'bin/fuckpilot.mjs'))}, nodeOnPath: null, nodePath: process.execPath }))`;
  execFileSync(process.execPath, ['-e', wire], { env: { ...process.env, ...fpEnv } });

  const settings = { modelProvider: 'gemini', permissions: { allow: ['command(node --test)'] } };
  const { code: exit, stderr: err } = await run(agy, ['--no-server', '--settings', JSON.stringify(settings), '--print-timeout', '60s', '-p', ASK], {
    cwd, timeoutMs: 75_000,
    env: { ...(process.platform === 'win32' ? windows : {}), ...fpEnv, HOME: user, GEMINI_API_KEY: 'stand-in', GOOGLE_GEMINI_BASE_URL: model.url },
  });
  model.close();
  const result = outcome(test, { requests: model.requests, fp, exit, err });
  if (process.env.FP_KEEP) result.root = root;
  else fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return result;
}

const antigravity = execFileSync(agy, ['--version'], { encoding: 'utf8' }).trim();
const results = await Promise.all(CASES.map(runCase));
console.log(JSON.stringify({ antigravity, judge: key.DEEPSEEK_API_KEY ? 'model' : 'local rules', results }, null, 2));
process.exitCode = results.every((r) => r.ok) ? 0 : 1;
