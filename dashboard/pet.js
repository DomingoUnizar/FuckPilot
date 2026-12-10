const tokenMeta = document.querySelector('meta[name="fp-token"]');
const TOKEN = tokenMeta && !tokenMeta.content.startsWith('__') ? tokenMeta.content : '';
const params = new URLSearchParams(location.search);
const IS_DEMO = params.get('demo') === '1' || !TOKEN;

const SWEAR = /(他妈的|他妈|妈的|我操|卧槽|操你|操(?![作控心练场纵守劳盘])|傻逼|傻[Bb]|煞笔|狗屁|狗日的|鸡巴|尼玛|特么|妈逼|二逼|屌|\bf+u+c+k\w*|\bshit\w*|bullshit|motherf\w*|asshole|\bbitch\w*|\bdamn\w*|\bwtf\b|\bcrap\b)/gi;

const MOOD_PRESETS = {
  calm: { leftBrow: 'M18 25 L27 25', rightBrow: 'M37 25 L46 25', sparks: false, mouth: 'M26 42 Q32 45 38 42', pupilDy: 0 },
  annoyed: { leftBrow: 'M18 24 L27 27', rightBrow: 'M37 27 L46 24', sparks: true, mouth: 'M26 44 Q32 41 38 44', pupilDy: -0.5 },
  furious: { leftBrow: 'M17 22 L28 28', rightBrow: 'M36 28 L47 22', sparks: true, mouth: 'M25 45 Q32 40 39 45', pupilDy: -1 },
  exploding: { leftBrow: 'M16 21 L28 28', rightBrow: 'M36 28 L48 21', sparks: true, mouth: 'M24 44 Q32 38 40 44', pupilDy: -1 },
  paused: { leftBrow: 'M18 26 L27 26', rightBrow: 'M37 26 L46 26', sparks: false, mouth: 'M27 43 L37 43', pupilDy: 1 },
};

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const bleep = (text) => esc(text).replace(SWEAR, (m) => `<span class="bleep">${m}</span>`);

let isSpeaking = false;
let speakingTimer = null;
let lastState = null;
let activeUtterance = null;

function devilSvg(mood, speaking = false) {
  const m = MOOD_PRESETS[mood] || MOOD_PRESETS.calm;
  const sparks = m.sparks
    ? '<path d="M51 11 L57 6 M54 16 L61 14" stroke="#ff8f3f" stroke-width="2.6" stroke-linecap="round"/>'
    : '';
  const mouthMarkup = speaking
    ? '<ellipse class="pet-mouth-speaking" cx="32" cy="43" rx="5.2" ry="3.8" fill="#4a1115"/>'
    : `<path d="${m.mouth}" stroke="#4a1115" stroke-width="2.4" stroke-linecap="round" fill="none"/>`;
  return `<svg viewBox="0 0 64 64" role="img" aria-hidden="true">
    ${sparks}
    <path d="M19 20 C14 13 13 8 17 6 C21 10 24 14 26 17 Z" fill="#c9353b"/>
    <path d="M45 20 C50 13 51 8 47 6 C43 10 40 14 38 17 Z" fill="#c9353b"/>
    <rect x="13" y="16" width="38" height="36" rx="16" fill="#e5484d"/>
    <ellipse cx="24" cy="33" rx="5.2" ry="5.5" fill="#ffffff"/>
    <ellipse cx="40" cy="33" rx="5.2" ry="5.5" fill="#ffffff"/>
    <circle cx="24.8" cy="${33.2 + m.pupilDy}" r="2.4" fill="#17171a"/>
    <circle cx="40.8" cy="${33.2 + m.pupilDy}" r="2.4" fill="#17171a"/>
    <path d="${m.leftBrow}" stroke="#3a0f12" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    <path d="${m.rightBrow}" stroke="#3a0f12" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    ${mouthMarkup}
  </svg>`;
}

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
  const mood = MOOD_PRESETS[pet.mood] ? pet.mood : 'calm';
  const patience = Math.max(0, Math.min(100, Math.round(Number(pet.patience ?? 100))));
  const clickThrough = pet.clickThrough !== false;

  const card = document.getElementById('pet-card');
  card.dataset.mood = mood;
  card.classList.toggle('is-draggable', !clickThrough);
  card.classList.toggle('is-speaking', isSpeaking);

  document.getElementById('pet-mascot').innerHTML = devilSvg(mood, isSpeaking);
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
  const lineEl = document.getElementById('pet-line');
  lineEl.innerHTML = bleep(pet.line || fallbackLine);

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
    u.volume = Math.min(1, Math.max(0, Number(ev.volume ?? 85) / 100));
    if (ev.voice && ev.voice !== 'auto') {
      const voices = window.speechSynthesis.getVoices?.() || [];
      const match = voices.find((v) => v.name === ev.voice || v.voiceURI === ev.voice);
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
    if (ev?.text) {
      const lineEl = document.getElementById('pet-line');
      if (lineEl) lineEl.innerHTML = bleep(ev.text);
    }
    if (ev?.browserSpeak) speakBrowser(ev);
  } else {
    activeUtterance = null;
    if (ev?.browserSpeak && window.speechSynthesis) {
      try { window.speechSynthesis.cancel(); } catch {}
    }
  }
  render(lastState);
}

function connectEvents() {
  if (!TOKEN || !window.EventSource) return;
  try {
    const es = new EventSource(`/api/events?token=${encodeURIComponent(TOKEN)}`);
    es.addEventListener('hello', () => fetchState());
    es.addEventListener('record', () => fetchState());
    es.addEventListener('config', () => fetchState());
    es.addEventListener('tts', (e) => {
      let ev = null;
      try { ev = JSON.parse(e.data); } catch {}
      if (!ev) return;
      if (ev.speaking) setSpeaking(true, ev);
      else setSpeaking(false, ev);
    });
  } catch {}
}

window.addEventListener('storage', (e) => {
  if (e.key === 'fp-censor') fetchState();
});

fetchState();
connectEvents();
setInterval(() => {
  if (TOKEN) fetchState();
}, 5000);
