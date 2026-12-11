// Service worker: the only part of the extension that talks to the FuckPilot daemon.
// Content scripts cannot reach 127.0.0.1 from chatgpt.com / claude.ai pages, so they relay here.
const PORTS = [2333, 2334, 2335, 2336, 2337, 2338, 2339, 2340, 2341, 2342, 2343];
let cachedBase = null;

async function findDaemon() {
  if (cachedBase) {
    try {
      const r = await fetch(`${cachedBase}/api/ping`, { signal: AbortSignal.timeout(1500) });
      if (r.ok && (await r.json()).app === 'fuckpilot') return cachedBase;
    } catch {}
    cachedBase = null;
  }
  const stored = (await chrome.storage.local.get('port')).port;
  const order = stored ? [stored, ...PORTS.filter((p) => p !== stored)] : PORTS;
  for (const port of order) {
    const base = `http://127.0.0.1:${port}`;
    try {
      const r = await fetch(`${base}/api/ping`, { signal: AbortSignal.timeout(800) });
      if (r.ok && (await r.json()).app === 'fuckpilot') {
        cachedBase = base;
        await chrome.storage.local.set({ port });
        return base;
      }
    } catch {}
  }
  return null;
}

async function call(path, { method = 'GET', body, timeoutMs = 95000 } = {}) {
  const base = await findDaemon();
  if (!base) return { ok: false, offline: true };
  try {
    const r = await fetch(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, data: await r.json() };
  } catch (err) {
    cachedBase = null;
    return { ok: false, error: String(err && err.message) };
  }
}

async function remember(update) {
  const { stats = {} } = await chrome.storage.local.get('stats');
  await chrome.storage.local.set({ stats: { ...stats, ...update, at: Date.now() } });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === 'hello') {
      const r = await call('/api/web/hello', { method: 'POST', body: { platform: msg.platform, version: chrome.runtime.getManifest().version } });
      await remember({ online: r.ok, enabled: r.ok && r.data.enabled, hasKey: r.ok && (r.data.configured ?? r.data.hasKey), configured: r.ok && (r.data.configured ?? r.data.hasKey) });
      return r.ok ? { ok: true, ...r.data } : { ok: false, offline: !!r.offline };
    }
    if (msg.type === 'turn') {
      const r = await call('/api/web/turn', { method: 'POST', body: msg.turn });
      if (r.ok && r.data.action === 'roast') {
        const { stats = {} } = await chrome.storage.local.get('stats');
        await remember({ roasts: (stats.roasts || 0) + 1, last: r.data.message.slice(0, 280) });
      }
      return r.ok ? { ok: true, ...r.data } : { ok: false, offline: !!r.offline, error: r.error };
    }
    if (msg.type === 'delivered') {
      await call('/api/web/delivered', { method: 'POST', body: msg.report });
      return { ok: true };
    }
    if (msg.type === 'pending') {
      const q = new URLSearchParams({ platform: msg.platform, conversationId: msg.conversationId || '' });
      const r = await call(`/api/web/pending?${q}`, { timeoutMs: 5000 });
      return r.ok ? { ok: true, items: r.data.items || [] } : { ok: false, items: [] };
    }
    if (msg.type === 'status') {
      const base = await findDaemon();
      const { stats = {} } = await chrome.storage.local.get('stats');
      return { ok: !!base, base, stats };
    }
    return { ok: false, error: 'unknown message' };
  })().then(sendResponse, (err) => sendResponse({ ok: false, error: String(err) }));
  return true;
});

// Alt+Shift+F: roast the AI in the active tab right now
chrome.commands.onCommand.addListener(async (command) => {
  if (command !== 'roast-now') return;
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (tab?.id) chrome.tabs.sendMessage(tab.id, { type: 'roast-now' }).catch(() => {});
});
