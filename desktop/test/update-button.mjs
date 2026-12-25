// What a user does to update: open the installed app, press "check for updates", press "update", wait for it to come back.
// Uses two published releases as they are: real installer, real GitHub download, real signature, real restart. Nothing is
// passed to the app that a user's own start would not pass, except the port this test watches the window through.
// Installs for real, so it only runs on a disposable CI machine.
//   node desktop/test/update-button.mjs --old <published setup.exe> --from <its version> --to <version it must end up on> [--shots <dir>]
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';

const arg = (name) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : ''; };
const [setup, from, to, shots] = [arg('old'), arg('from'), arg('to'), arg('shots')];
assert.ok(process.env.CI && process.platform === 'win32', 'this test installs FuckPilot on the machine; it only runs in Windows CI');
assert.ok(fs.existsSync(setup) && from && to && from !== to, 'need --old, --from and --to');
if (shots) fs.mkdirSync(shots, { recursive: true });

const started = Date.now();
const say = (text) => console.log(`[${((Date.now() - started) / 1000).toFixed(1)}s] ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(what, seconds, probe) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(500)) {
    const value = await Promise.resolve().then(probe).catch(() => null);
    if (value) return value;
  }
  throw new Error(`waited ${seconds}s for: ${what}`);
}
const powershell = (script) => spawnSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', timeout: 60_000 }).stdout.trim();
const screen = (name) => shots && powershell(`Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${path.join(path.resolve(shots), name)}.png')`);

const app = path.join(process.env.RUNNER_TEMP || os.tmpdir(), 'fp-installed');
const exe = path.join(app, 'FuckPilot.exe');
const home = path.join(os.homedir(), '.fuckpilot');
const version = () => JSON.parse(fs.readFileSync(path.join(app, 'resources', 'core', 'package.json'), 'utf8')).version;
const config = () => JSON.parse(fs.readFileSync(path.join(home, 'config.json'), 'utf8'));
/** Every running process of the installed app, with the window it shows. Windows gives a number out again at once, so a process is its number and its start. */
const running = () => JSON.parse(powershell(`$w = @{}; Get-Process FuckPilot -ErrorAction SilentlyContinue | ForEach-Object { $w[$_.Id] = $_.MainWindowTitle }; ConvertTo-Json -Compress @(Get-CimInstance Win32_Process -Filter "Name='FuckPilot.exe'" | ForEach-Object { @{ id = "$($_.ProcessId)@$($_.CreationDate.Ticks)"; cmd = $_.CommandLine; title = $w[[int]$_.ProcessId] } })`) || '[]');

/** The dashboard page of the running app. */
async function page(port) {
  const target = await until('the app window', 60, async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
    .find((t) => t.type === 'page' && /^http:\/\/(127\.0\.0\.1|localhost):\d+\/(\?|#|$)/.test(t.url)));
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
  let id = 0;
  const waiting = new Map();
  socket.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id); };
  const send = (method, params = {}) => new Promise((resolve) => { waiting.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
  const read = async (js) => (await send('Runtime.evaluate', { expression: js, returnByValue: true, awaitPromise: true })).result?.result?.value;
  return {
    read,
    /** Press where a mouse would, so a covered or disabled button fails the test. */
    async press(selector) {
      const at = await until(`${selector} to be pressable`, 30, () => read(`(() => { const e = document.querySelector('${selector}'); if (!e || e.disabled) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const x = r.x + r.width / 2, y = r.y + r.height / 2; return r.width && e.contains(document.elementFromPoint(x, y)) ? { x, y, text: e.innerText } : null; })()`));
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, x: at.x, y: at.y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
      return at.text;
    },
  };
}

say(`installing the published ${from}`);
const installed = spawnSync(setup, ['/S', `/D=${app}`], { timeout: 240_000, windowsVerbatimArguments: true });
assert.equal(installed.status, 0, 'the older release installs');
await until(`version ${from}`, 60, () => version() === from);

// someone who already uses it: own settings, and the main switch off
fs.mkdirSync(home, { recursive: true });
fs.writeFileSync(path.join(home, 'config.json'), JSON.stringify({ enabled: false, fireLevel: 2, persona: 'yin_yang', onboardingDone: true, uiLanguage: 'zh' }, null, 2));

const port = 9333;
spawn(exe, [`--remote-debugging-port=${port}`], { detached: true, stdio: 'ignore' }).unref();
const ui = await page(port);
await until('the update card', 60, () => ui.read("(() => { if (location.hash !== '#tab=desktop') location.hash = '#tab=desktop'; return !!document.querySelector('#dt-check-update')?.getClientRects().length; })()")).catch(async (err) => {
  screen('0-no-card');
  say(`${await ui.read('location.href')} | ${String(await ui.read('document.body.innerText')).replace(/\s+/g, ' ').slice(0, 800)}`);
  throw err;
});
const old = new Set(running().map((p) => p.id));
say(`${from} is open (${old.size} processes)`);

let offer = '';
for (let attempt = 1; attempt <= 5 && !offer; attempt++) {
  say(`pressed "${await ui.press('#dt-check-update')}"`);
  offer = await until('an answer about updates', 60, () => ui.read("(() => { const b = document.querySelector('#dt-check-update'); return b && !b.disabled && document.querySelector('.desktop-update-box').innerText; })()"));
  say(offer.replace(/\s+/g, ' ').slice(0, 160));
  // GitHub limits anonymous requests per address, and CI machines share theirs
  if (!offer.includes(to)) { offer = ''; await sleep(20_000); }
}
assert.ok(offer, `${from} never offered ${to}`);
screen('1-offered');

const pressedAt = Date.now();
say(`pressed "${await ui.press('#dt-download-update')}"`);
let last = '';
await until('the old app to close', 300, async () => {
  const line = await Promise.race([ui.read("document.querySelector('.desktop-update-box')?.innerText"), sleep(1500)]);
  const progress = String(line || '').split('\n').slice(-2).join(' ').trim().slice(0, 100);
  if (progress && progress !== last) say(last = progress);
  return !running().some((p) => old.has(p.id));
});
say('the old app closed itself');

const back = await until('the app to come back with a window, by itself', 180, () => { const all = running(); return all.some((p) => p.title) && all; });
const seconds = Math.round((Date.now() - pressedAt) / 1000);
const main = back.find((p) => p.title);
say(`back after ${seconds}s: "${main.title}", started as: ${main.cmd}`);
assert.equal(version(), to, 'the new version is the one on disk');
assert.match(main.cmd, /--updated\b/, 'the installer started it, nobody else did');
assert.deepEqual(back.filter((p) => old.has(p.id)), [], 'none of the old processes is left');

const ping = await until('the new app to answer', 60, async () => (await fetch('http://127.0.0.1:2333/api/ping')).json());
say(`it answers: ${JSON.stringify(ping).slice(0, 160)}`);
await sleep(4000);
screen('2-back');
const kept = config();
assert.deepEqual([kept.enabled, kept.fireLevel, kept.persona], [false, 2, 'yin_yang'], 'settings survive, and a switch that was off stays off');
await until('the core of the new version in the data folder', 60, () => JSON.parse(fs.readFileSync(path.join(home, 'app', 'package.json'), 'utf8')).version === to);
say(`update button: ${from} -> ${to}, the app came back by itself after ${seconds}s, settings kept`);
spawnSync('taskkill.exe', ['/F', '/IM', 'FuckPilot.exe'], { stdio: 'ignore' });
process.exit(0);
