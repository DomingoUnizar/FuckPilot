import {
  normalizeUiLocale,
  localeFromList,
  createT,
  intlTag,
  formatPercent,
} from './i18n/core.js';
import { CATALOGS } from './i18n/index.js';
import { SWEAR, pickBrowserVoice } from './js/i18n.js';
import { MASCOT_MOODS, renderMascotSvg } from './js/mascot.js';

const tokenMeta = document.querySelector('meta[name="fp-token"]');
const TOKEN = tokenMeta && !tokenMeta.content.startsWith('__') ? tokenMeta.content : '';
const params = new URLSearchParams(location.search);
const IS_DEMO = params.get('demo') === '1' || !TOKEN;

const SSE_BACKOFF_MS = [1000, 2000, 5000, 15000];
const POLL_CONNECTED_MS = 30000;
const POLL_DISCONNECTED_MS = 5000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bleep = (text) => esc(text).replace(SWEAR, (m) => `<span class="bleep">${m}</span>`);

let isSpeaking = false;
let speakingTimer = null;
let lastState = null;
let activeLang = resolveUiLang(null);
let activeUtterance = null;
let lastMascotKey = '';
let lastSpokenLine = '';
let lastLineKey = '';
let spokenOverrideText = '';
let burstTimer = null;
let sseConnected = false;
let sseAttempt = 0;
let sseReconnectTimer = null;
let pollTimer = null;
let eventSource = null;

const t = createT(CATALOGS, () => activeLang);

function resolveBrowserLocale() {
  const list = Array.isArray(navigator.languages) && navigator.languages.length
    ? navigator.languages
    : [navigator.language].filter(Boolean);
  return localeFromList(list);
}

function resolveUiLang(state) {
  const q = normalizeUiLocale(params.get('lang'));
  if (q) return q;
  const cfg = state?.config?.uiLanguage;
  if (cfg && cfg !== 'auto') {
    const norm = normalizeUiLocale(cfg);
    if (norm) return norm;
  }
  return resolveBrowserLocale();
}

function demoPet() {
  return {
    enabled: true,
    clickThrough: false,
    watchingAgent: 'Claude Code',
    patience: 28,
    anger: 72,
    mood: 'furious',
    line: t('petDemoLine'),
    subline: t('petDemoSubline'),
  };
}

function render(state) {
  lastState = state;
  activeLang = resolveUiLang(state);
  const censor = localStorage.getItem('fp-censor') === '1';
  document.documentElement.lang = intlTag(activeLang);
  document.body.classList.toggle('censor', censor);

  const pet = state?.pet || demoPet();
  const mood = MASCOT_MOODS[pet.mood] ? pet.mood : 'calm';
  const patience = Math.max(0, Math.min(100, Math.round(Number(pet.patience ?? 100))));
  const clickThrough = pet.clickThrough !== false;

  const card = document.getElementById('pet-card');
  card.dataset.mood = mood;
  card.classList.toggle('is-draggable', !clickThrough);
  card.classList.toggle('is-speaking', isSpeaking);

  const mascotKey = `${mood}|${isSpeaking}`;
  if (mascotKey !== lastMascotKey) {
    lastMascotKey = mascotKey;
    document.getElementById('pet-mascot').innerHTML = renderMascotSvg(mood, { speaking: isSpeaking });
  }

  const speakBar = document.getElementById('pet-speaking');
  const speakText = document.getElementById('pet-speaking-text');
  if (speakBar) speakBar.hidden = !isSpeaking;
  if (speakText) {
    speakText.textContent = t('petSpeakingAloud');
    speakText.title = speakText.textContent;
  }

  const agent = pet.watchingAgent || '';
  const watchingEl = document.getElementById('pet-watching');
  watchingEl.textContent = agent ? t('petWatching', { a: agent }) : t('petStandby');
  watchingEl.title = watchingEl.textContent;

  const dragPill = document.getElementById('pet-drag-pill');
  dragPill.textContent = clickThrough ? t('petClickThroughPill') : t('petDraggablePill');
  dragPill.title = dragPill.textContent;
  dragPill.classList.toggle('is-locked', clickThrough);

  const fallbackLine = IS_DEMO ? t('petDemoLine') : t('petDefaultLine');
  const nextLine = (isSpeaking && spokenOverrideText) ? spokenOverrideText : (pet.line || fallbackLine);
  const nextLineKey = `${censor ? '1' : '0'}|${nextLine}`;
  const lineEl = document.getElementById('pet-line');
  lineEl.title = nextLine;
  if (nextLineKey !== lastLineKey) {
    lastLineKey = nextLineKey;
    lineEl.innerHTML = bleep(nextLine);
    if (lastSpokenLine && nextLine !== lastSpokenLine) {
      clearTimeout(burstTimer);
      lineEl.classList.remove('is-burst');
      void lineEl.offsetWidth;
      lineEl.classList.add('is-burst');
      burstTimer = setTimeout(() => lineEl.classList.remove('is-burst'), 450);
    }
    lastSpokenLine = nextLine;
  }

  const subEl = document.getElementById('pet-subline');
  subEl.textContent = pet.subline || (IS_DEMO ? t('petDemoSubline') : '');
  subEl.title = subEl.textContent;

  const patienceLabelEl = document.getElementById('pet-patience-label');
  patienceLabelEl.textContent = t('petPatience');
  patienceLabelEl.title = patienceLabelEl.textContent;
  const valEl = document.getElementById('pet-patience-val');
  valEl.textContent = formatPercent(patience, activeLang);
  valEl.classList.toggle('is-low', patience <= 40);
  document.getElementById('pet-bar').style.width = `${patience}%`;
  requestAnimationFrame(() => document.body.classList.add('ready'));
}

async function fetchState(retried = false) {
  if (!TOKEN) {
    render(null);
    return;
  }
  try {
    const res = await fetch('/api/state', {
      headers: {
        'X-FuckPilot-Token': TOKEN,
        'x-fuckpilot-locale': intlTag(activeLang),
      },
      cache: 'no-store',
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    // the first request leaves before the chosen language is known; ask once more in that language
    const chosen = resolveUiLang(data);
    if (!retried && chosen !== activeLang) {
      activeLang = chosen;
      return fetchState(true);
    }
    render(data);
  } catch {
    if (IS_DEMO) render(null);
  }
}

function schedulePoll() {
  clearTimeout(pollTimer);
  if (!TOKEN) return;
  const delay = sseConnected ? POLL_CONNECTED_MS : POLL_DISCONNECTED_MS;
  pollTimer = setTimeout(async () => {
    await fetchState();
    schedulePoll();
  }, delay);
}

function acquireBrowserSpeakLock(text) {
  try {
    const key = 'fp-tts-speak-lock';
    const sig = String(text || '').slice(0, 60);
    const prev = localStorage.getItem(key);
    const now = Date.now();
    if (prev) {
      const idx = prev.indexOf('|');
      const ts = idx > 0 ? Number(prev.slice(0, idx)) : 0;
      const prevSig = idx > 0 ? prev.slice(idx + 1) : '';
      if (now - ts < 3000 && prevSig === sig) return false;
    }
    localStorage.setItem(key, `${now}|${sig}`);
    return true;
  } catch {
    return true;
  }
}

function speakBrowser(ev) {
  if (!window.speechSynthesis || typeof SpeechSynthesisUtterance !== 'function' || !ev?.text) return;
  if (!acquireBrowserSpeakLock(ev.text)) return;
  try {
    activeUtterance = null;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(ev.text);
    activeUtterance = u;
    if (ev.lang) u.lang = ev.lang;
    u.rate = Math.min(2, Math.max(0.5, Number(ev.rate) || 1));
    if (ev.pitch != null && Number.isFinite(Number(ev.pitch))) {
      u.pitch = Math.min(2, Math.max(0.5, Number(ev.pitch)));
    }
    u.volume = Math.min(1, Math.max(0, Number(ev.volume ?? 85) / 100));
    const voices = window.speechSynthesis.getVoices?.() || [];
    if (ev.voice && ev.voice !== 'auto') {
      const match = voices.find((v) => v.name === ev.voice || v.voiceURI === ev.voice);
      if (match) u.voice = match;
    } else if (voices.length) {
      const match = pickBrowserVoice(voices, {
        targetLang: ev.lang,
        uiLocale: activeLang,
        spanishVariant: lastState?.config?.spanishVariant,
        spanishSlang: lastState?.config?.spanishSlang,
      });
      if (match) {
        u.voice = match;
        if (!u.lang && match.lang) u.lang = match.lang;
      }
    }
    u.onend = () => {
      if (activeUtterance !== u) return;
      activeUtterance = null;
      setSpeaking(false);
    };
    window.speechSynthesis.speak(u);
  } catch {}
}

function setSpeaking(active, ev = null) {
  clearTimeout(speakingTimer);
  isSpeaking = Boolean(active);
  if (isSpeaking) {
    speakingTimer = setTimeout(() => setSpeaking(false), 16000);
    spokenOverrideText = ev?.text ? String(ev.text) : '';
    if (ev?.browserSpeak) speakBrowser(ev);
  } else {
    spokenOverrideText = '';
    activeUtterance = null;
    if (ev?.browserSpeak && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }
  render(lastState);
}

function scheduleReconnect() {
  if (!TOKEN || !window.EventSource) return;
  clearTimeout(sseReconnectTimer);
  const delay = SSE_BACKOFF_MS[Math.min(sseAttempt, SSE_BACKOFF_MS.length - 1)];
  sseAttempt++;
  sseReconnectTimer = setTimeout(connectEvents, delay);
}

function connectEvents() {
  if (!TOKEN || !window.EventSource) return;
  clearTimeout(sseReconnectTimer);
  if (eventSource) {
    try { eventSource.close(); } catch {}
    eventSource = null;
  }
  try {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(TOKEN)}`);
    eventSource = es;
    const markConnected = () => {
      const changed = !sseConnected;
      sseConnected = true;
      sseAttempt = 0;
      if (changed) schedulePoll();
    };
    es.addEventListener('open', markConnected);
    es.addEventListener('hello', () => {
      markConnected();
      fetchState();
    });
    es.addEventListener('record', () => fetchState());
    es.addEventListener('config', () => fetchState());
    es.addEventListener('tts', (e) => {
      let ev = null;
      try { ev = JSON.parse(e.data); } catch {}
      if (!ev) return;
      if (ev.speaking) setSpeaking(true, ev);
      else setSpeaking(false, ev);
    });
    es.addEventListener('error', () => {
      sseConnected = false;
      try { es.close(); } catch {}
      if (eventSource === es) eventSource = null;
      schedulePoll();
      scheduleReconnect();
    });
  } catch {
    sseConnected = false;
    scheduleReconnect();
  }
}

window.addEventListener('storage', (e) => {
  if (e.key === 'fp-censor') fetchState();
});

fetchState().then(schedulePoll);
connectEvents();
