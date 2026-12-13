// Local daemon: dashboard, browser-extension bridge, roast-now hotkey. Binds 127.0.0.1 only.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fpPaths, DASHBOARD_DIR } from '../paths.mjs';
import { loadConfig, getTtsApiKey } from '../config.mjs';
import { readState, readRecords, updateRecord } from '../store.mjs';
import { HOOK_ADAPTERS, WEB_ADAPTERS } from '../adapters/index.mjs';
import { handleTurn, enqueue, latestSession } from '../engine.mjs';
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

export async function roastNow() {
  const state = readState();
  const target = latestSession(state);
  if (!target) return { ok: false, reason: 'no_active_session' };
  const s = target.s;
  const adapter = s.adapter;
  const evt = {
    adapter,
    sessionId: s.sessionId || target.key.split(':').slice(1).join(':'),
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
  if (pausedBy) return { ok: false, reason: 'paused', scope: pausedBy, target: target.key };
  if (result.action !== 'roast') return { ok: false, reason: result.reason || 'nothing_to_roast', target: target.key,
    ...(result.blocker ? { blocker: result.blocker, guidance: result.guidance } : {}) };
  const message = result.message;
  if (adapter === 'antigravity') {
    const sent = await HOOK_ADAPTERS.antigravity.sendAsUser(evt.sessionId, message);
    updateRecord(result.record.id, { delivered: sent.ok, deliveredVia: 'agentapi', deliveredAt: Date.now(), deliveryError: sent.ok ? undefined : sent.error });
    return { ok: sent.ok, target: target.key, delivery: sent.ok ? 'sent' : 'failed', error: sent.error, message };
  }
  if (!enqueue(target.key, { text: message, recordId: result.record.id, lang: result.record.lang })) {
    updateRecord(result.record.id, { delivered: false });
    return { ok: false, reason: 'objective_blocker', target: target.key };
  }
  updateRecord(result.record.id, { delivered: false, deliveredVia: 'queued' });
  return { ok: true, target: target.key, delivery: 'queued', message };
}

export async function startServer({ port: wantedPort, quiet = false, enableHotkey = true, onShutdown = null, onStateChange = null, manageSignals = true } = {}) {
  const config = loadConfig();
  const token = loadToken();
  const clients = new Set();
  const envPort = Number(process.env.FUCKPILOT_PORT);
  const startPort = wantedPort || (Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535 ? envPort : 0) || config.port;
  let port = startPort;

  const allowedHosts = () => new Set([`127.0.0.1:${port}`, `localhost:${port}`]);

  function authorized(req, url) {
    const origin = req.headers.origin || '';
    if (/^(chrome|moz|ms-browser)-extension:\/\//.test(origin)) return 'extension';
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
  let lastRecordId = readRecords({ limit: 1 })[0]?.id || null;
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
  const watcher = setInterval(() => {
    let size = 0;
    let mtimeMs = 0;
    try {
      const st = fs.statSync(fpPaths().records);
      size = st.size;
      mtimeMs = st.mtimeMs;
    } catch {}
    if (size !== lastSize || mtimeMs !== lastMtimeMs) {
      lastSize = size;
      lastMtimeMs = mtimeMs;
      const tail = readRecords({ limit: 10 });
      const last = tail[tail.length - 1] || null;
      broadcast('record', last);
      onStateChange?.();
      if (last && last.id !== lastRecordId) {
        const prevIdx = lastRecordId ? tail.findIndex((r) => r.id === lastRecordId) : -1;
        const fresh = prevIdx >= 0 ? tail.slice(prevIdx + 1) : [last];
        lastRecordId = last.id;
        const latestRoast = fresh.filter((r) => r && r.source !== 'preview' && r.verdict === 'roast').slice(-1)[0];
        if (latestRoast) {
          const cfg = loadConfig();
          const uiLocale = resolveUiLocale(cfg);
          if (Array.isArray(cfg.webhooks) && cfg.webhooks.length) {
            dispatchWebhooks(latestRoast, { config: cfg, locale: uiLocale }).catch(() => {});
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
            }).catch(() => {});
          }
        }
      }
    }
  }, 1200);
  watcher.unref();

  const resolvedRoot = path.resolve(DASHBOARD_DIR);

  const server = http.createServer(async (req, res) => {
    try {
      if (!allowedHosts().has(String(req.headers.host || '').toLowerCase())) {
        res.writeHead(421, { 'Content-Type': 'text/plain' });
        return res.end('misdirected request');
      }
      const url = new URL(req.url, `http://127.0.0.1:${port}`);
      const origin = req.headers.origin || '';
      const extHeaders = /^(chrome|moz)-extension:\/\//.test(origin)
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
          roastNow,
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
      log(`request error: ${err.stack || err.message}`);
      try { json(res, err.status || 500, { error: err.message }); } catch {}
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
  const close = () =>
    new Promise((r) => {
      clearInterval(watcher);
      clearInterval(pauseWatcher);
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
