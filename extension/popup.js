const FALLBACK_MESSAGES = {
  slogan: 'Let AI insult AI.',
  statBrowserRoasts: 'Browser roasts',
  statDaemon: 'Daemon',
  daemonOffline: 'Not running',
  pillDisconnected: 'Offline',
  pillNoKey: 'No ammo',
  pillListening: 'Listening',
  pillPaused: 'Paused',
  latestRoast: 'Latest roast',
  openDashboard: 'Open FuckPilot',
  joinCommunity: 'Join the community: translate, test, share personas',
  shortcutHint: 'Alt+Shift+F: roast the AI in this tab right now. Roasts AI only, never humans.',
};

function msg(key) {
  try {
    const val = chrome?.i18n?.getMessage?.(key);
    if (val) return val;
  } catch {}
  return FALLBACK_MESSAGES[key] || key;
}

try {
  const uiLang = chrome?.i18n?.getUILanguage?.();
  if (uiLang) document.documentElement.lang = uiLang;
} catch {}

// Community page in the browser's UI language (zh → /zh, es → /es, otherwise English).
try {
  const ui = String(chrome?.i18n?.getUILanguage?.() || '').toLowerCase();
  const prefix = ui.startsWith('zh') ? '/zh' : ui.startsWith('es') ? '/es' : '';
  const link = document.getElementById('community');
  if (link) link.href = `https://fuckpilot.todomingo.company${prefix}/community/`;
} catch {}

for (const el of document.querySelectorAll('[data-i18n]')) {
  const key = el.getAttribute('data-i18n');
  if (key) el.textContent = msg(key);
}

chrome.runtime.sendMessage({ type: 'status' }, (r) => {
  void chrome.runtime.lastError;
  const $ = (id) => document.getElementById(id);
  const ok = r && r.ok;
  const s = (r && r.stats) || {};
  $('daemon').textContent = ok ? r.base.replace('http://', '') : msg('daemonOffline');
  const pill = $('pill');
  if (!ok) {
    pill.textContent = msg('pillDisconnected');
    pill.className = 'pill warn';
  } else if (!s.hasKey) {
    pill.textContent = msg('pillNoKey');
    pill.className = 'pill warn';
  } else if (s.enabled) {
    pill.textContent = msg('pillListening');
    pill.className = 'pill on';
  } else {
    pill.textContent = msg('pillPaused');
    pill.className = 'pill';
  }
  $('count').textContent = ok ? String(s.roasts || 0) : '—';
  if (s.last) {
    const box = $('last');
    box.hidden = false;
    const label = document.createElement('small');
    label.textContent = msg('latestRoast');
    box.replaceChildren(label, document.createTextNode(s.last));
  }
  if (ok) $('open').href = `${r.base}/`;
  else $('open').style.display = 'none';
});
