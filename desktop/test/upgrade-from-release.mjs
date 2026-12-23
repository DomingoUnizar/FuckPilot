// What an existing user does: the published stable installer, some use, then this build installed over it.
// Installs for real, so it only runs on a disposable CI machine.
//   node desktop/test/upgrade-from-release.mjs --old <v1.2.0 setup.exe> --new <this build's setup.exe> --expected <version>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : ''; };
const [oldSetup, newSetup, expected] = [arg('old'), arg('new'), arg('expected')];
assert.ok(process.env.CI, 'this test installs FuckPilot on the machine; it only runs in CI');
for (const file of [oldSetup, newSetup]) assert.ok(fs.existsSync(file), `missing installer: ${file}`);

const root = fs.mkdtempSync(path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'fp-upgrade-'));
const dir = (name) => { const p = path.join(root, name); fs.mkdirSync(p, { recursive: true }); return p; };
const app = path.join(root, 'install');
const home = dir('fp');
const claude = dir('claude');
const env = {
  ...process.env, FUCKPILOT_HOME: home, CLAUDE_CONFIG_DIR: claude, CODEX_HOME: dir('codex'), FUCKPILOT_CODEX_PROGRAM: 'off', FUCKPILOT_ORCA_BIN: 'off', FUCKPILOT_GEMINI_DIR: dir('gemini'),
  FUCKPILOT_CURSOR_DIR: dir('cursor'), FUCKPILOT_NO_AUTOSTART: '1', FUCKPILOT_NO_HOTKEY: '1', FUCKPILOT_ALLOW_MULTI_INSTANCE: '1', FUCKPILOT_PORT: '23971',
};
const json = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
function run(file, args) {
  // NSIS reads /D= from the raw command line, unquoted and last
  const r = spawnSync(file, args, { env, encoding: 'utf8', timeout: 240_000, windowsHide: true, windowsVerbatimArguments: true });
  if (r.error) throw r.error;
  assert.equal(r.status, 0, `${path.basename(file)} ${args.join(' ')} exited ${r.status}\n${r.stdout}\n${r.stderr}`);
}
const setup = (file) => run(file, ['/S', `/D=${app}`]);
const launch = () => run(path.join(app, 'FuckPilot.exe'), ['--smoke-test']);
const coreVersion = () => json(path.join(home, 'app', 'package.json')).version;

fs.writeFileSync(path.join(claude, 'settings.json'), JSON.stringify({ theme: 'dark', hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }));
setup(oldSetup);
launch();
const before = coreVersion();
assert.notEqual(before, expected, 'the first installer must be the older release');

// a user with their own settings, history and voice
const config = path.join(home, 'config.json');
fs.writeFileSync(config, JSON.stringify({ ...json(config), fireLevel: 2, persona: 'yin_yang', privacy: 'strict' }, null, 2));
const record = { id: 'kept', ts: Date.now() - 86_400_000, adapter: 'claude-code', agentName: 'Claude Code', model: 'm', verdict: 'roast', delivered: true, deliveryStatus: 'confirmed', severity: 3, crimes: ['fake_done'], roast: 'still here' };
fs.mkdirSync(path.join(home, 'data'), { recursive: true });
fs.appendFileSync(path.join(home, 'data', 'roasts.jsonl'), `${JSON.stringify(record)}\n`);
fs.writeFileSync(path.join(home, 'voice-profile.json'), JSON.stringify({ mine: true }));

setup(newSetup);
launch();
assert.equal(coreVersion(), expected, 'the new build replaced the old core');
const after = json(config);
assert.deepEqual([after.fireLevel, after.persona, after.privacy], [2, 'yin_yang', 'strict'], 'settings survive the upgrade');
assert.match(fs.readFileSync(path.join(home, 'data', 'roasts.jsonl'), 'utf8'), /still here/, 'history survives the upgrade');
assert.deepEqual(json(path.join(home, 'voice-profile.json')), { mine: true }, 'the personal voice survives the upgrade');
const hooks = fs.readFileSync(path.join(claude, 'settings.json'), 'utf8');
assert.match(hooks, /echo mine/, 'the user\'s own hook survives the upgrade');
assert.match(hooks, /fuckpilot\.mjs/, 'Claude Code stays connected');

run(path.join(app, 'Uninstall FuckPilot.exe'), ['/S']);
console.log(`upgrade PASSED: ${before} -> ${expected}, settings, history, voice and hooks kept`);
