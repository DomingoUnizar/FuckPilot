// Local daemon: dashboard, browser-extension bridge, roast-now hotkey. Binds 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fpPaths, DASHBOARD_DIR } from '../paths.mjs';
import { loadConfig, getTtsApiKey } from '../config.mjs';
import { readState, readRecords, updateState, isCountedRoast } from '../store.mjs';
import { changeDelivery, reconcileDeliveries, canRetry, circuitOpen, recordKey } from '../delivery.mjs';
import { optedOut } from '../privacy.mjs';
import { forgetQuietConversations } from '../cursor-record.mjs';
import { HOOK_ADAPTERS, WEB_ADAPTERS, invalidateAdapterCache } from '../adapters/index.mjs';
import { watchCodexApproval } from '../codex-approval.mjs';
import { handleTurn, enqueue, enqueueLocked } from '../engine.mjs';
import { startOrcaWatcher } from '../orca-watch.mjs';
import { antigravitySurface, desktopReady, sendDesktop } from '../antigravity-sidecar.mjs';
import { quickTargets } from './targets.mjs';
import { dispatchWebhooks } from '../webhook.mjs';
import { appendLog, readJSON } from '../util.mjs';
import { writeDaemonInfo } from '../installer.mjs';
import { startHotkey } from './hotkey.mjs';
import { createTtsController } from '../tts.mjs';
import { resolveSpanish, resolveUiLocale } from '../i18n/index.mjs';
import { VERSION, publicState, exportSnapshot, redactVoiceProfile } from './snapshot.mjs';
import { muteSummary } from '../mute.mjs';
import { handleApiRequest } from './routes.mjs';

export { publicState, exportSnapshot, redactVoiceProfile };

const MAX_SSE_CLIENTS = 50;
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
  '.json': 'application/json',
};

function log(m) {
  appendLog(fpPaths().daemonLog, m);
}

function loadToken() {
  const file = path.join(fpPaths().home, 'daemon-token');
  let token = '';
  try { token = fs.readFileSync(file, 'utf8').trim(); } catch {}
  if (!/^[a-f0-9]{48}$/.test(token)) {
    token = crypto.randomBytes(24).toString('hex');
    fs.mkdirSync(fpPaths().home, { recursive: true });
    fs.writeFileSync(file, token, { mode: 0o600 });
  }
  return token;
}

function json(res, status, body, headers = {}) {
  const text = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(text);
}

function readBody(req, limit = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(Object.assign(new Error('body too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try { resolve(JSON.parse(text)); } catch { reject(Object.assign(new Error('bad json'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

const quickBusy = new Set();

export async function roastNow(ref) {
  const targets = quickTargets(readState());
  if (!ref && targets.length > 1 && targets.some(t => t.surface === 'app')) {
    return { ok: false, reason: 'select_session' };
  }
  const target = ref ? targets.find(t => t.ref === ref) : targets[0];
  if (!target) return { ok: false, reason: ref ? 'session_changed' : 'no_active_session' };
  if (quickBusy.has(target.key)) return { ok: false, reason: 'delivery_in_progress' };
  quickBusy.add(target.key);
  try { return await roastTarget(target); }
  finally { quickBusy.delete(target.key); }
}

async function roastTarget(target) {
  const { s, surface } = target;
  const adapter = s.adapter;
  reconcileDeliveries({ key: target.key });
  if (adapter === 'antigravity' && surface !== 'cli') {
    if (surface !== 'app' || !fs.existsSync(s.transcriptPath)) return { ok: false, reason: 'invalid_target' };
    if (circuitOpen(s)) return { ok: false, reason: 'delivery_paused' };
    if (!await desktopReady()) return { ok: false, reason: 'sidecar_required', target: adapter };
  }
  const evt = {
    adapter,
    sessionId: s.sessionId,
    cwd: s.cwd,
    model: s.model,
    forced: true,
    trigger: 'hotkey',
  };
  if (WEB_ADAPTERS[adapter]) evt.items = s.lastTurn?.items || [];
  else evt.transcriptPath = s.transcriptPath;
  const result = await handleTurn(evt);
  // the hotkey may skip the auto-chase limits, never a pause the user set
  const pausedBy = { disabled: 'global', adapter_disabled: 'agent', session_paused: 'session' }[result.reason];
  if (pausedBy) return { ok: false, reason: 'paused', scope: pausedBy, target: adapter };
  if (result.action !== 'roast') return { ok: false, reason: result.reason || 'nothing_to_roast', target: adapter,
    // The verdict call failed: hand the caller the status behind it, so the dashboard can name the cause
    // instead of telling the user to try again later.
    ...(result.reason === 'judge_error' ? { judgeStatus: Number(readState().counters?.lastError?.status) || 0 } : {}),
    ...(result.blocker ? { blocker: result.blocker, guidance: result.guidance } : {}) };
  const { record } = result;
  if (surface === 'app') return sendDesktop(record.id);
  if (!enqueue(target.key, { manual: true, text: result.message, recordId: record.id, lang: record.lang })) {
    changeDelivery(record.id, 'failed', { code: 'queue_cancelled' });
    return { ok: false, reason: 'feedback_blocked', delivery: 'failed' };
  }
  return { ok: true, target: adapter, recordId: record.id, delivery: 'queued' };
}

// Reuse the original message and conversation, even if a different client has
// become active. Recheck all gates and claim the failed record exactly once.
export function retryDelivery(id) {
  const original = readRecords().find(r => r.id === id);
  if (original?.adapter === 'antigravity') {
    const s = readState().sessions[recordKey(original)];
    if (antigravitySurface(s) === 'app' || original.deliveredVia === 'agentapi') return sendDesktop(id, { retry: true });
  }
  return updateState(state => {
    const record = readRecords().find(r => r.id === id);
    if (!record || !canRetry(record)) return { ok: false, reason: 'not_retryable' };
    const key = recordKey(record);
    const s = state.sessions[key];
    const cfg = loadConfig();
    if (circuitOpen(s)) return { ok: false, reason: 'delivery_paused' };
    if (!cfg.enabled || cfg.adapters[record.adapter] === false || !s || s.sessionId !== record.sessionId ||
        s.adapter !== record.adapter || s.protocolStopped || s.blocks?.length || optedOut(record.cwd) || optedOut(s.cwd) ||
        !enqueueLocked(state, key, { text: record.message, recordId: id, lang: record.lang })) {
      return { ok: false, reason: 'feedback_blocked' };
    }
    return { ok: true, target: record.adapter, recordId: id, delivery: 'queued' };
  });
}

export async function startServer({ port: wantedPort, quiet = false, enableHotkey = true, onShutdown = null, onStateChange = null, manageSignals = true } = {}) {
  const config = loadConfig();
  const token = loadToken();
  const clients = new Set();
  const envPort = Number(process.env.FUCKPILOT_PORT);
  const startPort = wantedPort || (Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535 ? envPort : 0) || config.port;
  let port = startPort;

  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  // Chrome derives this ID from the public key in extension/manifest.json.
  const extensionOrigin = 'chrome-extension://cnmmcbncmaamapplnkedpldmdjjkhomf';
  function authorized(req, url) {
    const origin = req.headers.origin || '';
    if (origin === extensionOrigin) return 'extension';
    if (/^[\w-]+-extension:/i.test(origin)) return null;
    if (req.headers['x-fuckpilot-token'] === token) return 'token';
    // EventSource cannot send headers; the dashboard passes the token in the query for the event stream only
    if (url.pathname === '/api/events' && url.searchParams.get('token') === token) return 'token';
    return null;
  }

  function broadcast(event, data) {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      try {
        if (res.destroyed || res.writableEnded) {
          clients.delete(res);
          continue;
        }
        res.write(payload);
      } catch {
        clients.delete(res);
        try { res.destroy(); } catch {}
      }
    }
  }

  function openEventStream(req, res) {
    for (const c of clients) {
      if (c.destroyed || c.writableEnded) clients.delete(c);
    }
    if (clients.size >= MAX_SSE_CLIENTS) {
      return json(res, 429, { error: 'too many event stream clients' });
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('event: hello\ndata: {}\n\n');
    clients.add(res);
    const ka = setInterval(() => {
      try {
        if (res.destroyed || res.writableEnded) throw new Error('closed');
        res.write(': ka\n\n');
      } catch {
        clearInterval(ka);
        clients.delete(res);
        try { res.destroy(); } catch {}
      }
    }, 20000);
    ka.unref?.();
    const drop = () => {
      clearInterval(ka);
      clients.delete(res);
    };
    req.on('close', drop);
    res.on('error', drop);
  }

  const ttsCtrl = createTtsController({
    onEvent: (ev) => broadcast('tts', ev),
  });

  // watch the verdict log so open dashboards update live
  let lastSize = 0;
  let lastMtimeMs = 0;
  let lastStateChange = 0;
  let confirmed = new Set(readRecords().filter(isCountedRoast).map(r => r.id));
  try {
    const st = fs.statSync(fpPaths().records);
    lastSize = st.size;
    lastMtimeMs = st.mtimeMs;
  } catch {}
  // pauses change from other processes too (CLI, in-chat "fuckpilot shut up"): keep dashboards in step
  let lastPauses = JSON.stringify(muteSummary());
  const pauseWatcher = setInterval(() => {
    try {
      const now = JSON.stringify(muteSummary());
      if (now === lastPauses) return;
      lastPauses = now;
      broadcast('config', {});
      onStateChange?.();
    } catch {}
  }, 1500);
  pauseWatcher.unref();
  function observeChanges() {
    try { reconcileDeliveries(); } catch { log('receipt_check_failed'); }
    let size = 0;
    let mtimeMs = 0;
    try {
      const st = fs.statSync(fpPaths().records);
      size = st.size;
      mtimeMs = st.mtimeMs;
    } catch {}
    const stateChange = fs.statSync(fpPaths().state, { throwIfNoEntry: false })?.mtimeMs || 0;
    const changed = stateChange !== lastStateChange;
    lastStateChange = stateChange;
    if (size !== lastSize || mtimeMs !== lastMtimeMs) {
      lastSize = size;
      lastMtimeMs = mtimeMs;
      const records = readRecords();
      const delivered = records.filter(isCountedRoast);
      const fresh = delivered.filter(r => !confirmed.has(r.id));
      confirmed = new Set(delivered.map(r => r.id));
      // SSE is an invalidation, never a private record or a replay of the last toast.
      broadcast('record', { confirmed: fresh.map(r => r.id) });
      onStateChange?.();
      for (const latestRoast of fresh) {
        const cfg = loadConfig();
        const uiLocale = resolveUiLocale(cfg);
        if (Array.isArray(cfg.webhooks) && cfg.webhooks.length) {
          dispatchWebhooks(latestRoast, { config: cfg, locale: uiLocale }).catch(() => log('webhook_dispatch_failed'));
        }
        if (cfg.tts?.enabled) {
          ttsCtrl.speak({
            text: latestRoast.roast || latestRoast.message,
            lang: latestRoast.lang || 'zh-CN',
            slang: latestRoast.slang || resolveSpanish(cfg, { uiLocale }).slang,
            severity: latestRoast.severity ?? 3,
            fireLevel: latestRoast.fireLevel ?? cfg.fireLevel ?? 3,
            anger: latestRoast.anger ?? 0,
            persona: latestRoast.persona || cfg.persona || 'zuan',
            agentName: latestRoast.agentName || latestRoast.adapter || '',
            config: cfg,
            apiKey: getTtsApiKey().key,
          }).catch(() => log('tts_dispatch_failed'));
        }
      }
    } else if (changed) {
      // A generation failure or breaker can change state without a verdict.
      broadcast('config', {});
      onStateChange?.();
    }
  }
  const watcher = setInterval(() => {
    try { observeChanges(); } catch { log('state_observer_failed'); }
  }, 1200);
  watcher.unref();
  forgetQuietConversations();
  const forgetter = setInterval(forgetQuietConversations, 3600e3);
  forgetter.unref();

  const resolvedRoot = path.resolve(DASHBOARD_DIR);

  const server = http.createServer(async (req, res) => {
    try {
      if (!allowedHosts().has(String(req.headers.host || '').toLowerCase())) {
        res.writeHead(421, { 'Content-Type': 'text/plain' });
        return res.end('misdirected request');
      }
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const origin = req.headers.origin || '';
      const extHeaders = origin === extensionOrigin
        ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', Vary: 'Origin' }
        : {};
      if (req.method === 'OPTIONS') {
        res.writeHead(204, extHeaders);
        return res.end();
      }

      if (url.pathname === '/api/ping') return json(res, 200, { ok: true, app: 'fuckpilot', version: VERSION }, extHeaders);

      if (url.pathname.startsWith('/api/')) {
        const who = authorized(req, url);
        if (!who) return json(res, 403, { error: 'forbidden' });
        const body = req.method === 'POST' ? await readBody(req) : {};
        const route = `${req.method} ${url.pathname}`;
        return await handleApiRequest({
          req,
          res,
          url,
          who,
          route,
          body,
          extHeaders,
          json,
          log,
          broadcast,
          onStateChange,
          ttsCtrl,
          roastNow, retryDelivery,
          openEventStream,
          onShutdown,
        });
      }

      // static dashboard
      let rel;
      try {
        rel = decodeURIComponent(url.pathname);
      } catch {
        return json(res, 400, { error: 'bad path' });
      }
      if (rel === '/' || rel === '') rel = '/index.html';
      const safeRel = rel.replace(/^[/\\]+/, '');
      const resolvedFile = path.resolve(resolvedRoot, safeRel);
      if (resolvedFile !== resolvedRoot && !resolvedFile.startsWith(resolvedRoot + path.sep)) {
        return json(res, 403, { error: 'forbidden' });
      }
      let content;
      try { content = fs.readFileSync(resolvedFile); } catch { res.writeHead(404); return res.end('not found'); }
      const ext = path.extname(resolvedFile).toLowerCase();
      if (ext === '.html') content = Buffer.from(content.toString('utf8').replace('__FP_TOKEN__', token));
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        ...(ext === '.html' ? { 'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'" } : {}),
      });
      res.end(content);
    } catch (err) {
      log('request_failed ' + (Number(err.status) || 500));
      try { json(res, err.status || 500, { ok: false, code: 'request_failed', error: 'request_failed' }); } catch { res.destroy(); }
    }
  });

  await new Promise((resolve, reject) => {
    const tryListen = () => {
      server.once('error', (err) => {
        if (err.code === 'EADDRINUSE' && port < startPort + 10) {
          port++;
          tryListen();
        } else reject(err);
      });
      server.listen(port, '127.0.0.1', () => resolve());
    };
    tryListen();
  });

  writeDaemonInfo({ pid: process.pid, port, token, startedAt: Date.now(), version: VERSION });
  log(`daemon listening on http://127.0.0.1:${port} (pid ${process.pid})`);
  if (!quiet) console.log(`FuckPilot daemon on http://127.0.0.1:${port}`);

  let hotkey = null;
  if (enableHotkey && config.hotkey?.enabled && process.platform === 'win32' && !process.env.FUCKPILOT_NO_HOTKEY) {
    hotkey = startHotkey({ port, token, combo: config.hotkey.combo, log });
  }

  const cleanup = () => {
    try { ttsCtrl.stop(); } catch {}
    try {
      const info = readJSON(fpPaths().daemonInfo, null);
      if (info && info.pid === process.pid) fs.unlinkSync(fpPaths().daemonInfo);
    } catch {}
    try { hotkey?.stop(); } catch {}
  };
  process.on('exit', cleanup);
  if (manageSignals) {
    process.on('SIGINT', () => process.exit(0));
    process.on('SIGTERM', () => process.exit(0));
  }
  const orcaWatcher = startOrcaWatcher({ log });
  const codexWatcher = watchCodexApproval({
    onAnswer: () => {
      invalidateAdapterCache();
      broadcast('config', {});
      onStateChange?.();
    },
  });
  const close = () =>
    new Promise((r) => {
      clearInterval(watcher);
      clearInterval(pauseWatcher);
      clearInterval(forgetter);
      try { orcaWatcher.stop(); } catch {}
      codexWatcher.stop();
      try { ttsCtrl.stop(); } catch {}
      process.off('exit', cleanup);
      cleanup();
      for (const c of clients) {
        try { c.end(); } catch {}
      }
      clients.clear();
      server.close(() => r());
      server.closeAllConnections?.();
    });
  return { server, port, token, close, tts: ttsCtrl };
}
