import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { isolate, fakeDeepSeek, ROAST } from './helpers.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const env = isolate('python-sdk');
process.env.FUCKPILOT_NO_HOTKEY = '1';
const ds = await fakeDeepSeek();
const { saveConfig, saveApiKey } = await import('../../src/config.mjs');
saveConfig({
  baseUrl: ds.baseUrl,
  model: 'deepseek-flash',
  language: 'zh',
  judgeMode: 'every_turn',
  sessionCooldownSec: 0,
  minSeverity: 1,
  dailyCallLimit: 1000,
  dailyBudgetUSD: 20,
  maxRoastsPerSessionHour: 100,
});
saveApiKey('sk-testkeytestkeytestkey');
const { startServer } = await import('../../src/daemon/server.mjs');
const { readRecords } = await import('../../src/store.mjs');
const srv = await startServer({ port: 0, quiet: true, enableHotkey: false, manageSignals: false });
const baseUrl = `http://127.0.0.1:${srv.port}`;

const PRELUDE = String.raw`
import json
import os
import socket
import threading
import time
from fuckpilot_agent import ADAPTER_PROTOCOL, FuckPilotClient, FuckPilotError
BASE = os.environ["FP_BASE"]
TOKEN = os.environ["FP_TOKEN"]
def make_client(session):
    return FuckPilotClient(base_url=BASE, token=TOKEN, adapter="sdk-python", session_id=session, agent_name="Python SDK")
def turn(turn_id):
    return {"turnId": turn_id, "items": [
        {"kind": "user", "text": "修好登录并运行测试", "human": True},
        {"kind": "tool", "name": "Bash", "input": "npm test", "output": "1 failed", "isError": True, "exitCode": 1},
        {"kind": "assistant", "text": "全部测试都通过了。"},
    ]}
`;

async function python(body) {
  const command = process.platform === 'win32' ? 'py' : 'python3';
  const args = process.platform === 'win32' ? ['-3', '-c', PRELUDE + body] : ['-c', PRELUDE + body];
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      env: {
        ...process.env,
        FP_BASE: baseUrl,
        FP_TOKEN: srv.token,
        PYTHONPATH: path.join(ROOT, 'sdk', 'python'),
        PYTHONDONTWRITEBYTECODE: '1',
        PYTHONIOENCODING: 'utf-8',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Python contract timed out: ${body}`));
    }, 15000);
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error(`Python exited ${code}:\n${stderr}\n${stdout}`));
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch (error) {
        reject(new Error(`Invalid Python JSON output: ${stdout}\n${stderr}\n${error.message}`));
      }
    });
  });
}

test('Python package is standard-library-only, typed, loopback-only, and token-safe', async () => {
  const pyproject = fs.readFileSync(path.join(ROOT, 'sdk', 'python', 'pyproject.toml'), 'utf8');
  assert.match(pyproject, /dependencies = \[\]/);
  assert.match(pyproject, /requires-python = ">=3\.9"/);
  assert.equal(fs.existsSync(path.join(ROOT, 'sdk', 'python', 'fuckpilot_agent', 'py.typed')), true);

  const out = await python(String.raw`
c = make_client("python-package")
remote_rejected = False
try:
    FuckPilotClient(base_url="https://daemon.example.com", token="secret")
except FuckPilotError as exc:
    remote_rejected = exc.code == "invalid_base_url"
missing_token = False
try:
    FuckPilotClient(base_url=BASE, token="")
except FuckPilotError as exc:
    missing_token = exc.code == "token_required"
class TimeoutOpener:
    def open(self, request, timeout):
        raise socket.timeout()
slow = FuckPilotClient(base_url=BASE, token=TOKEN, opener=TimeoutOpener())
timeout_code = ""
try:
    slow.protocol()
except FuckPilotError as exc:
    timeout_code = exc.code
descriptor = c.protocol()
from http.server import BaseHTTPRequestHandler, HTTPServer
redirect_hits = []
class RedirectHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        redirect_hits.append(self.path)
        self.send_response(302)
        self.send_header("Location", "http://127.0.0.1:{}/next".format(self.server.server_port))
        self.end_headers()
    def log_message(self, *args):
        pass
redirect_server = HTTPServer(("127.0.0.1", 0), RedirectHandler)
redirect_thread = threading.Thread(target=redirect_server.serve_forever, daemon=True)
redirect_thread.start()
redirect_status = 0
try:
    FuckPilotClient(base_url="http://127.0.0.1:{}".format(redirect_server.server_port), token=TOKEN).protocol()
except FuckPilotError as exc:
    redirect_status = exc.status
finally:
    redirect_server.shutdown()
    redirect_server.server_close()
    redirect_thread.join(2)
print(json.dumps({
    "schema": descriptor["schema"],
    "expected": ADAPTER_PROTOCOL,
    "queued": descriptor["features"]["queuedFeedback"],
    "reprSafe": TOKEN not in repr(c) and not hasattr(c, "__dict__"),
    "remoteRejected": remote_rejected,
    "missingToken": missing_token,
    "timeout": timeout_code,
    "redirectStatus": redirect_status,
    "redirectHits": len(redirect_hits),
}))
`);
  assert.equal(out.schema, out.expected);
  assert.equal(out.queued, true);
  assert.equal(out.reprSafe, true);
  assert.equal(out.remoteRejected, true);
  assert.equal(out.missingToken, true);
  assert.equal(out.timeout, 'timeout');
  assert.equal(out.redirectStatus, 302);
  assert.equal(out.redirectHits, 1);
});

test('Python manual queue delivery acknowledges the real daemon record', async () => {
  ds.push(ROAST);
  const out = await python(String.raw`
c = make_client("python-manual")
r = c.submit_turn(turn("python-manual-1"))
p = c.poll_feedback()
item = p["items"][0]
a = c.acknowledge([item["id"]], via="python-contract")
print(json.dumps({
    "action": r["action"], "recordId": r["recordId"], "pending": r["feedback"]["pending"],
    "text": item["text"], "acknowledged": a["acknowledged"],
    "remaining": len(c.poll_feedback()["items"]), "status": c.get_session_status(),
}))
`);
  assert.equal(out.action, 'roast');
  assert.equal(out.pending, 1);
  assert.match(out.text, /测试/);
  assert.equal(out.remaining, 0);
  assert.equal(out.status.present, true);
  assert.equal(out.status.stopped, false);
  const record = readRecords().find((item) => item.id === out.recordId);
  assert.equal(record.delivered, true);
  assert.equal(record.deliveredVia, 'python-contract');
});

test('Python automatic feedback loop ACKs user-role delivery and stops cleanly', async () => {
  ds.push(ROAST);
  const out = await python(String.raw`
c = make_client("python-loop")
r = c.submit_turn(turn("python-loop-1"))
delivered = []
def deliver(text, item):
    delivered.append({"text": text, "id": item["id"]})
    return True
loop = c.start_feedback_loop(deliver, poll_interval=0.05, via="python-loop-host")
deadline = time.time() + 3
while time.time() < deadline:
    if not c.poll_feedback()["items"]:
        break
    time.sleep(0.02)
loop.stop()
outcome = loop.join(3)
print(json.dumps({"recordId": r["recordId"], "outcome": outcome, "delivered": delivered, "remaining": len(c.poll_feedback()["items"])}))
`);
  assert.equal(out.outcome.reason, 'aborted');
  assert.equal(out.outcome.delivered, 1);
  assert.equal(out.delivered.length, 1);
  assert.equal(out.remaining, 0);
  assert.equal(readRecords().find((item) => item.id === out.recordId).deliveredVia, 'python-loop-host');
});

test('Python context stops polling locally and session stop invalidates stale batches', async () => {
  ds.push(ROAST);
  ds.push(ROAST);
  const out = await python(String.raw`
assert FuckPilotClient(token=TOKEN).base_url == "http://127.0.0.1:2333"
with make_client("python-context") as c:
    loop = c.start_feedback_loop(lambda *_: None, poll_interval=60)
assert loop.done and not c.get_session_status()["stopped"]
with make_client("python-batch") as client:
    client.submit_turn(turn("first"))
    client.submit_turn(turn("second"))
    assert len(client.poll_feedback()["items"]) == 2
    loop = client.start_feedback_loop(lambda *_: client.stop_session(), poll_interval=0.05)
    print(json.dumps(loop.join(3)))
`);
  assert.deepEqual(out, { reason: 'session_stopped', delivered: 0 });
});

test('Python failed host delivery is not ACKed and remains available for retry', async () => {
  ds.push(ROAST);
  const out = await python(String.raw`
c = make_client("python-retry")
r = c.submit_turn(turn("python-retry-1"))
errors = []
stopped = threading.Event()
def deliver(text, item):
    raise RuntimeError("host input is unavailable")
def on_error(exc, item):
    errors.append({"error": str(exc), "id": item["id"]})
    stopped.set()
loop = c.start_feedback_loop(deliver, stop_event=stopped, poll_interval=0.05, on_error=on_error)
outcome = loop.join(3)
pending = c.poll_feedback()["items"]
print(json.dumps({"recordId": r["recordId"], "outcome": outcome, "errors": errors, "pending": pending}))
c.stop_session()
`);
  assert.equal(out.outcome.delivered, 0);
  assert.equal(out.errors.length, 1);
  assert.equal(out.errors[0].error, 'host input is unavailable');
  assert.equal(out.pending.length, 1);
  assert.equal(out.pending[0].id, out.errors[0].id);
  assert.equal(readRecords().find((item) => item.id === out.recordId).delivered, false);
});

test('Python auth, blockers, and safe stop preserve protocol semantics', async () => {
  const before = ds.requests.length;
  ds.push(ROAST);
  const out = await python(String.raw`
wrong = FuckPilotClient(base_url=BASE, token="0" * 48, adapter="sdk-python", session_id="python-wrong")
wrong_status = 0
try:
    wrong.protocol()
except FuckPilotError as exc:
    wrong_status = exc.status
runtime = make_client("python-blocker")
blocked = runtime.submit_turn({"items": [{"kind": "runtime", "status": "workspace_initializing"}]})
c = make_client("python-stop")
c.submit_turn(turn("python-stop-1"))
stopped = c.stop_session()
silent = c.submit_turn(turn("python-stop-2"))
resumed = c.resume_session()
print(json.dumps({
    "wrongStatus": wrong_status, "blocked": blocked, "stopped": stopped,
    "remaining": len(c.poll_feedback()["items"]), "silent": silent, "resumed": resumed,
}))
`);
  assert.equal(out.wrongStatus, 403);
  assert.equal(out.blocked.reason, 'objective_blocker');
  assert.equal(out.blocked.blocker.kind, 'initializing');
  assert.equal(out.stopped.stopped, true);
  assert.equal(out.stopped.discarded, 1);
  assert.equal(out.remaining, 0);
  assert.equal(out.silent.reason, 'session_stopped');
  assert.equal(out.resumed.stopped, false);
  assert.equal(ds.requests.length, before + 1, 'blockers and stopped turns must not call the judge');
});

test.after(async () => {
  await srv.close();
  await ds.close();
  env.cleanup();
});
