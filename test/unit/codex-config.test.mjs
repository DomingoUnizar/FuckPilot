// ~/.codex/config.toml and hooks.json are shared with Codex, its user and other tools. Connecting, updating and
// disconnecting FuckPilot must leave everything of theirs as it is, approvals included.
import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isolate } from './helpers.mjs';

const env = isolate('codex-config');
after(() => env.cleanup());
const codex = await import('../../src/adapters/codex.mjs');

const TOML = codex.mcpConfigPath();
const HOOKS = codex.configPath();
const SCRIPT = path.join(env.root, 'app', 'fuckpilot.mjs');
const install = (script = SCRIPT) => codex.install({ script, nodeOnPath: null, nodePath: process.execPath });
const read = () => fs.readFileSync(TOML, 'utf8');
const backups = () => { try { return fs.readdirSync(path.join(env.fp, 'backups')).length; } catch { return 0; } };

beforeEach(() => { for (const f of [TOML, HOOKS]) fs.rmSync(f, { force: true }); });

// What Codex's own editor makes of the file: new settings land between our server and our closing comment.
const codexAdds = (settings) => fs.writeFileSync(TOML, read().replace('# <<< fuckpilot mcp <<<', `${settings}# <<< fuckpilot mcp <<<`));
const THEIRS = `[mcp_servers.my-tool]
command = "node"
args = ["tool.js"]

[projects.'D:\\work']
trust_level = "trusted"

[hooks.state]

[hooks.state.'D:\\elsewhere\\hooks.json:stop:0:0']
trusted_hash = "sha256:abc"
`;

test('settings Codex wrote next to our server survive every later start of FuckPilot', () => {
  fs.writeFileSync(TOML, 'model = "gpt-5"\n');
  install();
  codexAdds(`\n${THEIRS}`);
  const before = read();
  const copies = backups();
  install();
  assert.equal(read(), before, 'nothing to change, nothing written');
  assert.equal(backups(), copies, 'and no backup for a file that did not change');
});

test('an update only corrects how our server is started', () => {
  fs.writeFileSync(TOML, 'model = "gpt-5"\n');
  install();
  codexAdds(`enabled = false\ntool_timeout_sec = 9\n\n[mcp_servers.fuckpilot.tools.request_human]\napproval_mode = "approve"\n\n${THEIRS}`);
  const before = read();
  const moved = path.join(env.root, 'new place', 'fuckpilot.mjs');
  install(moved);
  const portable = (p) => p.replaceAll('\\', '/');
  assert.equal(read(), before.replace(portable(SCRIPT), portable(moved)));
});

test('disconnecting takes our server out and leaves the rest byte for byte', () => {
  const original = 'model = "gpt-5"\n\n[tui]\ntheme = "dark" # mine\n';
  fs.writeFileSync(TOML, original);
  install();
  codexAdds(`\n[mcp_servers.fuckpilot.tools.request_human]\napproval_mode = "approve"\n\n${THEIRS}`);
  codex.uninstall();
  assert.equal(read(), `${original}\n${THEIRS}`);
});

test('Windows line endings stay Windows line endings', () => {
  const original = 'model = "gpt-5"\r\n\r\n[tui]\r\ntheme = "dark"\r\n';
  fs.writeFileSync(TOML, original);
  install();
  assert.doesNotMatch(read(), /[^\r]\n/);
  assert.ok(read().startsWith(original));
  install(path.join(env.root, 'other', 'fuckpilot.mjs'));
  assert.doesNotMatch(read(), /[^\r]\n/);
  codex.uninstall();
  assert.equal(read(), original);
  fs.writeFileSync(TOML, `${original}[mcp_servers.fuckpilot]\r\ncommand = "x"`);
  codex.uninstall();
  assert.equal(read(), original, 'also when the last line has no line ending');
});

test('a server entry without our comments, or with a list over several lines, is corrected in place and never doubled', () => {
  fs.writeFileSync(TOML, `[mcp_servers."fuckpilot"] # by hand
args = [
  "old.mjs", # ] not the end
  "mcp",
]
command = "old-node"
startup_timeout_sec = 5

[tui]
theme = "dark"
`);
  install();
  const text = read();
  assert.equal(text.match(/^\[mcp_servers/gm).length, 1);
  assert.match(text, /^\[mcp_servers\."fuckpilot"\] # by hand\nargs = \["[^"]+fuckpilot\.mjs", "mcp", "--agent", "codex"\]\ncommand = "[^"]+"\nstartup_timeout_sec = 5\n\n\[tui\]\ntheme = "dark"\n$/);
  assert.doesNotMatch(text, /old/);
});

test('our server written in another TOML form is left alone: a second one would break the file', () => {
  for (const text of ['mcp_servers.fuckpilot = { command = "x" }\n', 'mcp_servers.fuckpilot.command = "x"\n', '[mcp_servers]\nother = { command = "y" }\nfuckpilot = { command = "x" }\n']) {
    fs.writeFileSync(TOML, text);
    install();
    assert.equal(read(), text);
  }
  fs.writeFileSync(TOML, '[projects]\nfuckpilot = { trust_level = "trusted" }\n');
  install();
  assert.match(read(), /^\[mcp_servers\.fuckpilot\]$/m, 'the same word elsewhere is not our server');
});

test('text that only looks like our entry is not touched', () => {
  const original = 'notes = """\n[mcp_servers.fuckpilot]\ncommand = "a note, \\""" not the end"\n"""\nmore = \'\'\'\n[mcp_servers.fuckpilot]\n\'\'\'\n\n[mcp_servers.fuckpilot-friend]\ncommand = "theirs"\n';
  fs.writeFileSync(TOML, original);
  install();
  assert.ok(read().startsWith(original));
  codex.uninstall();
  assert.equal(read(), original);
});

test('a line of a list that looks like a heading does not end our server', () => {
  const rest = 'mine = [\n  ["a"],\n  [1.5],\n  ["b"]\n]\nenabled = false\n';
  fs.writeFileSync(TOML, `[mcp_servers.fuckpilot]\n${rest}command = "old"\n\n[tui]\ntheme = "dark"\n`);
  install();
  assert.ok(read().includes(rest));
  assert.doesNotMatch(read(), /"old"/);
  codex.uninstall();
  assert.equal(read().trim(), '[tui]\ntheme = "dark"');
});

test('behind a list that somebody forgot to close, our server is still found', () => {
  fs.writeFileSync(TOML, 'notify = [\n  "a"\n\n[mcp_servers.fuckpilot]\ncommand = "old"\n');
  install();
  assert.equal(read().match(/^\[mcp_servers\.fuckpilot\]$/gm).length, 1, 'twice would keep Codex from starting after the list is closed');
});

// ---- approvals -------------------------------------------------------------------------------
const approval = (event, spot, hash, file = HOOKS, quote = "'") => `[hooks.state.${quote}${quote === '"' ? JSON.stringify(file).slice(1, -1) : file}:${event}:${spot}${quote}]\ntrusted_hash = "sha256:${hash}"\n`;
const theirHook = (command) => ({ hooks: [{ type: 'command', command }] });
const ourSpot = (event) => JSON.parse(fs.readFileSync(HOOKS, 'utf8')).hooks[event].findIndex((g) => /fuckpilot\.mjs/.test(g.hooks[0].command));

test('disconnecting takes our approval back, and the hooks of other tools keep theirs although they move up', () => {
  install();
  const doc = JSON.parse(fs.readFileSync(HOOKS, 'utf8'));
  doc.hooks.Stop.push(theirHook('orca stop'), theirHook('third stop'));
  doc.hooks.PostToolUse.unshift(theirHook('orca tool'));
  doc.hooks.SessionStart = [theirHook('orca start')];
  fs.writeFileSync(HOOKS, JSON.stringify(doc));
  const elsewhere = approval('stop', '0:0', 'elsewhere', path.join(env.root, 'project', 'hooks.json'));
  fs.writeFileSync(TOML, ['[hooks.state]\n', approval('stop', '0:0', 'ours'), approval('stop', '1:0', 'orca-stop', HOOKS, '"') + 'enabled = false\n', approval('stop', '2:0', 'third-stop'),
    approval('post_tool_use', '0:0', 'orca-tool'), approval('post_tool_use', '1:0', 'ours'), approval('user_prompt_submit', '0:0', 'ours'), approval('session_start', '0:0', 'orca-start'), elsewhere].join('\n'));
  codex.uninstall();
  assert.equal(read(), ['[hooks.state]\n', approval('stop', '0:0', 'orca-stop', HOOKS, '"') + 'enabled = false\n', approval('stop', '1:0', 'third-stop'),
    approval('post_tool_use', '0:0', 'orca-tool'), approval('session_start', '0:0', 'orca-start'), elsewhere].join('\n'));
});

test('when ours were the only approvals, disconnecting leaves nothing behind', () => {
  const original = 'model = "gpt-5"\n\n[tui]\ntheme = "dark"\n';
  fs.writeFileSync(TOML, original);
  install();
  const connected = `${read()}\n[hooks.state]\n\n${approval('stop', '0:0', 'ours')}\n${approval('user_prompt_submit', '0:0', 'ours')}`;
  fs.writeFileSync(TOML, connected);
  codex.uninstall();
  assert.equal(read(), original);
  install();
  fs.writeFileSync(TOML, connected.replace('[hooks.state]\n', '[hooks.state]\nmine = 1\n'));
  codex.uninstall();
  assert.equal(read(), `${original}\n[hooks.state]\nmine = 1\n`, 'a heading with something under it stays');
});

test('an update that has to rewrite our hooks keeps the approvals of the others too', () => {
  install();
  const doc = JSON.parse(fs.readFileSync(HOOKS, 'utf8'));
  doc.hooks.Stop.push(theirHook('orca stop'));
  fs.writeFileSync(HOOKS, JSON.stringify(doc));
  const ours = `${approval('stop', '0:0', 'ours')}enabled = false\n`;
  fs.writeFileSync(TOML, [ours, approval('stop', '1:0', 'orca-stop')].join('\n'));
  install();
  assert.ok(read().includes(ours), 'the same hook keeps its approval');
  install(path.join(env.root, 'new place', 'fuckpilot.mjs'));
  assert.equal(ourSpot('Stop'), 1);
  assert.ok(read().includes(approval('stop', '0:0', 'orca-stop')));
  assert.ok(read().includes(`${approval('stop', '1:0', 'ours')}enabled = false\n`), 'switched off stays switched off; Codex sees that the old hash does not fit the new command');
});

test('two old hooks of ours become one with one approval: the same name twice would break the file', () => {
  install(path.join(env.root, 'old place', 'fuckpilot.mjs'));
  const doc = JSON.parse(fs.readFileSync(HOOKS, 'utf8'));
  doc.hooks.Stop.push(theirHook('orca stop'), structuredClone(doc.hooks.Stop[0]));
  fs.writeFileSync(HOOKS, JSON.stringify(doc));
  fs.writeFileSync(TOML, ['0:0', '1:0', '2:0'].map((spot, i) => approval('stop', spot, ['ours', 'orca-stop', 'ours-again'][i])).join('\n'));
  install();
  assert.deepEqual(read().match(/:stop:\d:0|sha256:.*(?=")/g), [':stop:1:0', 'sha256:ours', ':stop:0:0', 'sha256:orca-stop']);
});
