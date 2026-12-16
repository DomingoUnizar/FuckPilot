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
  vetoBtn: 'Veto latest verdict',
  vetoTag: 'Vetoed',
  vetoOutcomeCancelled: 'Vetoed and cancelled from the queue: this roast never reached the agent and will not be sent.',
  vetoOutcomeDelivered: 'Veto recorded. The roast was already delivered and cannot be recalled; FuckPilot will not revert or touch your code or files.',
  vetoOutcomeUnknown: 'Veto recorded. The roast was submitted or may have been delivered; it cannot be recalled. FuckPilot will not revert or touch your code or files.',
  vetoOutcomeNotDelivered: 'Veto recorded. The roast had not been delivered; there is nothing to recall.',
  vetoOutcomeNoDelivery: 'Veto recorded. This verdict did not send any message.',
  vetoAlready: 'This verdict was already vetoed; the record is kept.',
  vetoFailed: 'Could not record the veto. Try again from the dashboard.',
};

function vetoOutcomeKey(outcome) {
  if (outcome === 'cancelled_before_delivery') return 'vetoOutcomeCancelled';
  if (outcome === 'already_delivered') return 'vetoOutcomeDelivered';
  if (outcome === 'delivery_unknown') return 'vetoOutcomeUnknown';
  if (outcome === 'not_delivered') return 'vetoOutcomeNotDelivered';
  return 'vetoOutcomeNoDelivery';
}

function vetoOutcomeText(res) {
  const outcomeText = msg(vetoOutcomeKey(res.outcome));
  return res.alreadyVetoed ? `${msg('vetoAlready')} ${outcomeText}` : outcomeText;
}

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
  const box = $('last');
  const vetoBtn = $('veto');
  const vetoNote = $('veto-note');
  vetoBtn.textContent = msg('vetoBtn');
  vetoBtn.hidden = true;
  vetoNote.hidden = true;
  const latest = ok ? s.lastRecord : null;
  if (latest) {
    box.hidden = false;
    const label = document.createElement('small');
    label.textContent = msg('latestRoast');
    const tag = latest.vetoed ? document.createElement('span') : null;
    if (tag) {
      tag.className = 'vetoed';
      tag.textContent = msg('vetoTag');
    }
    box.replaceChildren(label, document.createTextNode(latest.text || ''), ...(tag ? [tag] : []));
    if (latest.vetoed) {
      if (latest.outcome) {
        vetoNote.hidden = false;
        vetoNote.textContent = msg(vetoOutcomeKey(latest.outcome));
      }
    } else {
      vetoBtn.hidden = false;
      vetoBtn.dataset.recordId = latest.id;
      vetoBtn.onclick = () => {
        vetoBtn.disabled = true;
        chrome.runtime.sendMessage({ type: 'veto', recordId: latest.id }, (res) => {
          void chrome.runtime.lastError;
          vetoBtn.disabled = false;
          if (!res || !res.ok) {
            vetoNote.hidden = false;
            vetoNote.textContent = msg('vetoFailed');
            return;
          }
          vetoNote.hidden = false;
          vetoNote.textContent = vetoOutcomeText(res);
          vetoBtn.hidden = true;
          if (!box.querySelector('.vetoed')) {
            const tag = document.createElement('span');
            tag.className = 'vetoed';
            tag.textContent = msg('vetoTag');
            box.appendChild(tag);
          }
        });
      };
    }
  }
  if (ok) $('open').href = `${r.base}/`;
  else $('open').style.display = 'none';
});
