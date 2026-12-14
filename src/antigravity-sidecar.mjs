// An App-managed sidecar is the only process permitted to run agentapi --as-user.
// The dashboard hands it a short-lived, single-use record reference over local
// IPC. No message, conversation ID or language-server credential crosses the pipe.
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadConfig } from './config.mjs';
import { fpPaths, geminiDir } from './paths.mjs';
import { readRecords, readState, updateState } from './store.mjs';
import { optedOut } from './privacy.mjs';
import { appendLog, ensureDir, readJSON, writeJSONAtomic, isPidAlive } from './util.mjs';
import { changeDelivery, circuitOpen, receiptBaseline, transition, recordKey, canRetry, reconcileDeliveries } from './delivery.mjs';
import { sendAsUser } from './adapters/antigravity.mjs';

export function antigravitySurface(s) {
  if (s?.adapter !== 'antigravity' || s.protocolV1 || !s.transcriptPath ||
      !/^[a-z0-9][a-z0-9-]{7,79}$/i.test(s.sessionId || '')) return null;
  for (const [name, dir] of [['app', 'antigravity'], ['cli', 'antigravity-cli'], ['ide', 'antigravity-ide']]) {
    const logs = path.join(geminiDir(), dir, 'brain', s.sessionId, '.system_generated', 'logs');
    if (/^transcript(?:_full)?\.jsonl$/i.test(path.relative(logs, s.transcriptPath))) return name;
  }
  return null;
}

function allowed(s, r) {
  const cfg = loadConfig();
  return cfg.enabled && cfg.adapters.antigravity !== false && antigravitySurface(s) === 'app' &&
    r.adapter === s.adapter && r.sessionId === s.sessionId && !s.protocolStopped && !s.blocks?.length &&
    !circuitOpen(s) && !optedOut(r.cwd) && !optedOut(s.cwd) && !optedOut(s.transcriptPath);
}

const descriptor = () => path.join(fpPaths().data, 'antigravity-sidecar.json');
const endpoint = nonce => process.platform === 'win32' ? '\\\\.\\pipe\\fuckpilot-ag-' + nonce :
  path.join(fpPaths().data, 'ag-' + nonce + '.sock');

function readBridge() {
  const info = readJSON(descriptor(), null);
  return info && /^[a-f0-9-]{36}$/.test(info.nonce) && Number.isInteger(info.pid) &&
    info.pid > 0 && isPidAlive(info.pid) ? info : null;
}

function record(id) { return readRecords().find(r => r.id === id); }

// Both claim and cancellation take the same state lock. A request that failed
// before claim can never be sent later, even after a sidecar restart.
function claim({ id, attempt }) {
  return updateState(state => {
    const r = record(id);
    if (!r || r.deliveryStatus !== 'sending' || r.deliveredVia !== 'agentapi' || r.attempt !== attempt) return null;
    const key = recordKey(r);
    const s = state.sessions[key];
    if (s?.immediate?.attempt !== attempt || s.immediate.id !== id) return null;
    const expires = s.immediate.expires;
    delete s.immediate;
    if (expires < Date.now() || !allowed(s, r) || !fs.existsSync(s.transcriptPath)) {
      transition(state, id, 'failed', { key, attempt, code: 'queue_cancelled' });
      return null;
    }
    return { sessionId: r.sessionId, text: r.message };
  });
}

async function submit(request) {
  const claimed = claim(request);
  if (!claimed) return;
  let outcome;
  try { outcome = await sendAsUser(claimed.sessionId, claimed.text); }
  catch { outcome = { status: 'unconfirmed', code: 'agentapi_spawn' }; }
  if (!changeDelivery(request.id, outcome.status, { ...outcome, attempt: request.attempt })) {
    appendLog(fpPaths().daemonLog, 'antigravity_stale_result');
  }
}

export async function startSidecar() {
  if (!process.env.ANTIGRAVITY_LS_ADDRESS) throw new Error('sidecar_required');
  ensureDir(fpPaths().data);
  const nonce = randomUUID();
  const server = net.createServer({ allowHalfOpen: true }, socket => {
    socket.setEncoding('utf8');
    socket.setTimeout(35000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    let line = '';
    socket.on('data', chunk => {
      line += chunk;
      if (line.length > 512) socket.destroy();
    });
    socket.once('end', async () => {
      try {
        const request = JSON.parse(line);
        if (request.nonce !== nonce) return;
        if (request.op === 'ping') socket.write('ready');
        else if (request.op === 'send' && typeof request.id === 'string' && typeof request.attempt === 'string') {
          await submit(request);
          socket.write('processed');
        }
      } catch {
        appendLog(fpPaths().daemonLog, 'antigravity_sidecar_request_failed');
      } finally { socket.end(); }
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(endpoint(nonce), resolve);
  });
  server.on('error', () => appendLog(fpPaths().daemonLog, 'antigravity_sidecar_ipc_error'));
  writeJSONAtomic(descriptor(), { nonce, pid: process.pid }, 0o600);
  server.once('close', () => {
    if (readJSON(descriptor(), null)?.nonce === nonce) fs.unlinkSync(descriptor());
  });
  return server;
}

// Windows pipes may close both directions on EOF. This pipe is a wakeup only.
// The authoritative claim and result are under the cross-process store lock.
function notify(bridge, body) {
  if (!bridge) return Promise.resolve(false);
  return new Promise(resolve => {
    const client = net.createConnection(endpoint(bridge.nonce));
    client.setTimeout(1500, () => { resolve(false); client.destroy(); });
    client.once('error', () => resolve(false));
    client.once('close', () => resolve(false));
    client.once('connect', () => {
      client.end(JSON.stringify({ nonce: bridge.nonce, ...body }), err => resolve(!err));
    });
  });
}

export function desktopReady() {
  return notify(readBridge(), { op: 'ping' });
}

export async function sendDesktop(id, { retry = false } = {}) {
  const attempt = randomUUID();
  const slot = updateState(state => {
    const r = record(id);
    if (!r || (retry ? !canRetry(r) : r.deliveryStatus !== 'generated')) return { reason: 'not_retryable' };
    const key = recordKey(r);
    const s = state.sessions[key];
    if (circuitOpen(s)) return { reason: 'delivery_paused' };
    if (!allowed(s, r) || s.immediate?.expires > Date.now()) {
      if (!retry) transition(state, id, 'failed', { code: 'queue_cancelled', key });
      return { reason: 'feedback_blocked' };
    }
    const receipt = receiptBaseline(s.adapter, s.transcriptPath, r.message);
    if (!receipt) {
      if (!retry) transition(state, id, 'failed', { code: 'invalid_target', key });
      return { reason: 'invalid_target' };
    }
    if (!transition(state, id, 'sending', { key, via: 'agentapi', attempt, receipt, retry })) return { reason: 'not_retryable' };
    s.immediate = { id, attempt, expires: Date.now() + 5000 };
    return { key };
  });
  if (slot.reason) return { ok: false, reason: slot.reason };
  const key = slot.key;
  const notified = await notify(readBridge(), { op: 'send', id, attempt });
  const until = Date.now() + 35000;
  while (notified && record(id)?.deliveryStatus === 'sending' && Date.now() < until) {
    const lease = readState().sessions[key]?.immediate;
    if (lease?.attempt === attempt && Date.now() > lease.expires) break;
    await sleep(100);
  }
  if (record(id)?.deliveryStatus === 'sending') {
    updateState(state => {
      const s = state.sessions[key];
      if (s?.immediate?.attempt === attempt) {
        delete s.immediate;
        transition(state, id, 'failed', { key, attempt, code: 'sidecar_required' });
      } else if (record(id)?.deliveryStatus === 'sending') {
        transition(state, id, 'unconfirmed', { key, attempt, code: 'agentapi_timeout' });
      }
    });
  }
  const deadline = Date.now() + 8000;
  while (record(id)?.deliveryStatus === 'sent' && Date.now() < deadline) {
    reconcileDeliveries({ key });
    if (record(id)?.deliveryStatus !== 'sent') break;
    await sleep(200);
  }
  const r = record(id);
  const delivery = r?.deliveryStatus || 'unconfirmed';
  return { ok: delivery === 'confirmed', delivery, recordId: id, target: 'antigravity',
    retryable: !!(r && canRetry(r)), ...(r?.diagnostic ? { reason: r.diagnostic.code } : {}) };
}
