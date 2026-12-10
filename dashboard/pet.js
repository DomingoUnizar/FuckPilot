import { MASCOT_MOODS, renderMascotSvg } from './js/mascot.js';

const tokenMeta = document.querySelector('meta[name="fp-token"]');
const TOKEN = tokenMeta && !tokenMeta.content.startsWith('__') ? tokenMeta.content : '';
const params = new URLSearchParams(location.search);
const IS_DEMO = params.get('demo') === '1' || !TOKEN;

const SWEAR = /(他妈的|他妈|妈的|我操|卧槽|操你|操(?![作控心练场纵守劳盘])|傻逼|傻[Bb]|煞笔|狗屁|狗日的|鸡巴|尼玛|特么|妈逼|二逼|屌|\bf+u+c+k\w*|\bshit\w*|bullshit|motherf\w*|asshole|\bbitch\w*|\bdamn\w*|\bwtf\b|\bcrap\b)/gi;

const SSE_BACKOFF_MS = [1000, 2000, 5000, 15000];
const POLL_CONNECTED_MS = 30000;
const POLL_DISCONNECTED_MS = 5000;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bleep = (text) => esc(text).replace(SWEAR, (m) => `<span class="bleep">${m}</span>`);

let isSpeaking = false;
let speakingTimer = null;
let lastState = null;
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

function demoPet(lang) {
  if (lang === 'en') {
    return {
      enabled: true,
      clickThrough: false,
      watchingAgent: 'Claude Code',
      patience: 28,
      anger: 72,
      mood: 'furious',
      line: 'Wait, why the hell is this idiot still reading files?',
      subline: 'Auto-roasting in progress...',
    };
  }
  return {
    enabled: true,
    clickThrough: false,
    watchingAgent: 'Claude Code',
    patience: 28,
    anger: 72,
    mood: 'furious',
    line: '不是，这傻逼怎么还在读文件？',
    subline: '正在自动发送代骂......',
  };
}

function resolveUiLang(state) {
  const q = params.get('lang');
  if (q === 'en' || q === 'zh') return q;
  const cfg = state?.config?.uiLanguage;
  if (cfg === 'en' || cfg === 'zh') return cfg;
  return (navigator.language || 'zh').toLowerCase().startsWith('zh') ? 'zh' : 'en';
}

function render(state) {
  lastState = state;
  const lang = resolveUiLang(state);
  const censor = localStorage.getItem('fp-censor') === '1';
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  document.body.classList.toggle('censor', censor);

  const pet = state?.pet || demoPet(lang);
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
  if (speakText) speakText.textContent = lang === 'en' ? '🔊 Roasting aloud...' : '🔊 正在语音开喷...';

  const agent = pet.watchingAgent || '';
  const watchingEl = document.getElementById('pet-watching');
  if (lang === 'en') {
    watchingEl.textContent = agent ? `FuckPilot · Watching ${agent}` : 'FuckPilot · Standby';
  } else {
    watchingEl.textContent = agent ? `FuckPilot · 正在围观 ${agent}` : 'FuckPilot · 盯梢待命中';
  }

  const dragPill = document.getElementById('pet-drag-pill');
  dragPill.textContent = clickThrough ? (lang === 'en' ? 'Click-through' : '穿透中') : (lang === 'en' ? 'Draggable' : '可拖动');
  dragPill.classList.toggle('is-locked', clickThrough);

  const fallbackLine = IS_DEMO
    ? demoPet(lang).line
    : (lang === 'en' ? 'Watching closely. Do not slack off.' : '盯梢中，敢糊弄就开喷。');
  const nextLine = (isSpeaking && spokenOverrideText) ? spokenOverrideText : (pet.line || fallbackLine);
  const nextLineKey = `${censor ? '1' : '0'}|${nextLine}`;
  const lineEl = document.getElementById('pet-line');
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
  subEl.textContent = pet.subline || (IS_DEMO ? demoPet(lang).subline : '');

  document.getElementById('pet-patience-label').textContent = lang === 'en' ? 'Patience left' : '耐心剩余';
  const valEl = document.getElementById('pet-patience-val');
  valEl.textContent = `${patience}%`;
  valEl.classList.toggle('is-low', patience <= 40);
  document.getElementById('pet-bar').style.width = `${patience}%`;
}

async function fetchState() {
  if (!TOKEN) {
    render(null);
    return;
  }
  try {
    const res = await fetch('/api/state', { headers: { 'X-FuckPilot-Token': TOKEN }, cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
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
    } else if (ev.lang && voices.length) {
      const target = String(ev.lang).toLowerCase().replace('_', '-');
      const prefix = target.split('-')[0];
      const match = voices.find((v) => String(v.lang || '').toLowerCase().replace('_', '-') === target)
        || voices.find((v) => {
          const vl = String(v.lang || '').toLowerCase().replace('_', '-');
          return vl === prefix || vl.startsWith(`${prefix}-`);
        });
      if (match) u.voice = match;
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
