import { execFile, execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateWebhookUrl, postEndpoint } from './webhook.mjs';
import { normalizeUiLocale, slangFromTags } from './i18n/index.mjs';

const DEFAULT_MAX_LEN = 280;
const VOICE_LIST_TIMEOUT_MS = 3000;
const PLAYBACK_TIMEOUT_MS = 30000;
const CUSTOM_TTS_TIMEOUT_MS = 20_000;
const MAX_CUSTOM_TTS_BYTES = 15 * 1024 * 1024;
const DETECT_CACHE_TTL_MS = 60_000;
const LINUX_BACKENDS = ['espeak-ng', 'espeak', 'spd-say', 'festival'];
const LINUX_PLAYERS = ['paplay', 'aplay'];

const detectCache = new Map();

const EXPLOSIVE_PERSONAS = new Set([
  'zuan', 'chef', 'hell_chef', 'drill', 'drill_sergeant', 'drunk',
  'grumpy_senior', 'dongbei', 'kernel_tyrant',
  'cantonese_boss', 'sichuan_spicy', 'qa_hunter', 'code_reviewer_linus',
]);

const DEADPAN_PERSONAS = new Set([
  'yin_yang', 'passive', 'grandpa', 'hr', 'therapist',
  'cyber_monk', 'tokyo_senpai', 'minimal_sniper', 'pm_deadline',
  'mind_games', 'disappointed_parent', 'shakespeare',
]);

const LANG_TABLE = {
  'zh-CN': { lang: 'zh-CN', winCultures: ['zh-CN'], winCulture: 'zh-CN', ssmlLang: 'zh-CN', macVoice: 'Tingting', espeakVoice: 'cmn' },
  'zh-TW': { lang: 'zh-TW', winCultures: ['zh-TW'], winCulture: 'zh-TW', ssmlLang: 'zh-TW', macVoice: 'Meijia', espeakVoice: 'cmn' },
  yue: { lang: 'yue', winCultures: ['zh-HK'], winCulture: 'zh-HK', ssmlLang: 'zh-HK', macVoice: 'Sinji', espeakVoice: 'yue' },
  'en-US': { lang: 'en-US', winCultures: ['en'], winCulture: 'en', ssmlLang: 'en-US', macVoice: 'Samantha', espeakVoice: 'en' },
  'ja-JP': { lang: 'ja-JP', winCultures: ['ja'], winCulture: 'ja', ssmlLang: 'ja-JP', macVoice: 'Kyoko', espeakVoice: 'ja' },
  'ko-KR': { lang: 'ko-KR', winCultures: ['ko'], winCulture: 'ko', ssmlLang: 'ko-KR', macVoice: 'Yuna', espeakVoice: 'ko' },
  'es-ES': {
    lang: 'es-ES',
    winCultures: ['es-ES', 'es'],
    winCulture: 'es-ES',
    ssmlLang: 'es-ES',
    macVoice: 'Monica',
    macFallbacks: ['Jorge'],
    espeakVoice: 'es',
    cloudAccent: 'español de España, acento peninsular',
  },
  'es-419': {
    lang: 'es-419',
    winCultures: ['es-MX', 'es-US', 'es-419', 'es'],
    winCulture: 'es-MX',
    ssmlLang: 'es-MX',
    macVoice: 'Paulina',
    macFallbacks: ['Juan'],
    espeakVoice: 'es-419',
    cloudAccent: 'español latinoamericano neutro',
  },
  'fr-FR': { lang: 'fr-FR', winCultures: ['fr'], winCulture: 'fr', ssmlLang: 'fr-FR', macVoice: 'Thomas', espeakVoice: 'fr' },
  'de-DE': { lang: 'de-DE', winCultures: ['de'], winCulture: 'de', ssmlLang: 'de-DE', macVoice: 'Anna', espeakVoice: 'de' },
  'ru-RU': { lang: 'ru-RU', winCultures: ['ru'], winCulture: 'ru', ssmlLang: 'ru-RU', macVoice: 'Milena', espeakVoice: 'ru' },
  'pt-BR': { lang: 'pt-BR', winCultures: ['pt'], winCulture: 'pt', ssmlLang: 'pt-BR', macVoice: 'Luciana', espeakVoice: 'pt' },
};

const ES_419_SLANG_TABLE = {
  MX: {
    winCultures: ['es-MX', 'es-US', 'es-419', 'es'],
    winCulture: 'es-MX',
    ssmlLang: 'es-MX',
    macVoices: ['Paulina', 'Juan'],
    regionLangs: ['es-mx'],
    cloudAccent: 'español mexicano',
  },
  AR: {
    winCultures: ['es-AR', 'es-UY', 'es-MX', 'es-US', 'es-419', 'es'],
    winCulture: 'es-AR',
    ssmlLang: 'es-AR',
    macVoices: ['Diego'],
    regionLangs: ['es-ar', 'es-uy'],
    cloudAccent: 'español rioplatense',
  },
  CO: {
    winCultures: ['es-CO', 'es-MX', 'es-US', 'es-419', 'es'],
    winCulture: 'es-CO',
    ssmlLang: 'es-CO',
    macVoices: ['Soledad'],
    regionLangs: ['es-co'],
    cloudAccent: 'español colombiano (paisa/bogotano neutro)',
  },
  CL: {
    winCultures: ['es-CL', 'es-MX', 'es-US', 'es-419', 'es'],
    winCulture: 'es-CL',
    ssmlLang: 'es-CL',
    macVoices: ['Francisca'],
    regionLangs: ['es-cl'],
    cloudAccent: 'español chileno',
  },
  neutral: {
    winCultures: ['es-MX', 'es-US', 'es-419', 'es'],
    winCulture: 'es-MX',
    ssmlLang: 'es-MX',
    macVoices: ['Paulina'],
    regionLangs: [],
    cloudAccent: 'español latinoamericano neutro',
  },
};

const LANG_PREFIX_MAP = [
  [/^(?:zh-tw|zh-hant|zh-mo)\b/, 'zh-TW'],
  [/^(?:yue|zh-hk|zh-yue)\b/, 'yue'],
  [/^(?:zh|zh-cn|zh-hans|zh-sg)\b/, 'zh-CN'],
  [/^en\b/, 'en-US'],
  [/^ja\b/, 'ja-JP'],
  [/^ko\b/, 'ko-KR'],
  [/^fr\b/, 'fr-FR'],
  [/^de\b/, 'de-DE'],
  [/^ru\b/, 'ru-RU'],
  [/^pt\b/, 'pt-BR'],
];

const SWEAR_ZH_SRC = '(?:他妈的|他妈|他娘|他媽的|他媽|他娘|妈的|媽的|妈逼|媽逼|我操|卧槽|臥槽|我靠|操你|操(?![作控心练場场纵縱守劳勞盘盤])|肏|特么|tmd|尼玛|去你|傻逼|傻[bB比屄]|煞笔|沙比|(?<![a-z])sb(?![a-z])|废物|廢物|狗东西|狗東西|狗屁|狗日|放屁|滚(?!动)|滾(?!動)|垃圾(?!回收)|智障|扯淡|混蛋|王八|白痴|白癡|饭桶|飯桶|扑街|撲街|仆街|屌|撚|閪|戇鳩|收皮|廢柴|靠北|北七|機掰|雞掰|鸡巴|二逼|屎|幹(?![嘛活部]))';
const SWEAR_ES_BODY_SRC = '(?:hijueputas?|hij[oa]s?\\s+de\\s+puta|hijoputas?|conchetumares?|conchatumadres?|concha\\s+tu\\s+madre|no\\s+mames|no\\s+mamen|joder|jodid[oa]s?|hostias?|coños?|gilipollas|capull[oa]s?|cabr[oó]n(?:es|as?)?|pendej(?:[oa]s?|adas?)|g[uü]ey(?:es)?|bolud[oa]s?|pelotud[oa]s?|mierdas?|carajos?|put[oa]s?|malparid[oa]s?|gonorreas?|we[oó]n(?:es|as?)?|huev?[oó]n(?:es|as?)?|culia[od][oa]?s?|ching[aoó][A-Za-zÀ-ÿ]*|vergas?|mam[oó]n(?:es|as?)?|cag[oaó][A-Za-zÀ-ÿ]*)';
const SWEAR_ES_SRC = `(?<![A-Za-z0-9_À-ÿ])${SWEAR_ES_BODY_SRC}(?![A-Za-z0-9_À-ÿ])`;
const SWEAR_EN_SRC = '(?<![A-Za-z0-9_À-ÿ])(?:f+u+c+k[A-Za-z0-9_]*|shit[A-Za-z0-9_]*|bullshit|motherf[A-Za-z0-9_]*|asshole|bitch[A-Za-z0-9_]*|damn[A-Za-z0-9_]*|goddamn|wtf|crap|idiot|moron|stupid|dumbass|bastard|piss[A-Za-z0-9_]*)(?![A-Za-z0-9_À-ÿ])';

const SWEAR_ZH_TEST_RE = new RegExp(`^(?:${SWEAR_ZH_SRC})$`, 'i');
const SWEAR_ES_TEST_RE = new RegExp(`^${SWEAR_ES_BODY_SRC}$`, 'i');
const SWEAR_FOR_SPEECH = new RegExp(`(${SWEAR_ZH_SRC}|${SWEAR_ES_SRC}|${SWEAR_EN_SRC})`, 'gi');

const PS_SPEAK_SCRIPT = [
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  '$rate = 0',
  'if ([int]::TryParse($env:FP_TTS_RATE, [ref]$rate)) { $s.Rate = [Math]::Max(-10, [Math]::Min(10, $rate)) }',
  '$vol = 85',
  'if ([int]::TryParse($env:FP_TTS_VOLUME, [ref]$vol)) { $s.Volume = [Math]::Max(0, [Math]::Min(100, $vol)) }',
  'if ($env:FP_TTS_VOICE -and $env:FP_TTS_VOICE -ne "auto") { try { $s.SelectVoice($env:FP_TTS_VOICE) } catch {} } elseif ($env:FP_TTS_LANG) { try { $voices = @($s.GetInstalledVoices() | Where-Object { $_.Enabled }); $targets = @($env:FP_TTS_LANG -split ";" | ForEach-Object { $_.Trim() } | Where-Object { $_ }); $picked = $null; foreach ($c in $targets) { $picked = $voices | Where-Object { $_.VoiceInfo.Culture.Name -ieq $c } | Select-Object -First 1; if ($picked) { break } }; if (-not $picked) { foreach ($c in $targets) { $picked = $voices | Where-Object { $_.VoiceInfo.Culture.Name -like "$c*" -or $_.VoiceInfo.Culture.TwoLetterISOLanguageName -ieq $c } | Select-Object -First 1; if ($picked) { break } } }; if ($picked) { $s.SelectVoice($picked.VoiceInfo.Name) } } catch {} }',
  '$spoke = $false',
  'if ($env:FP_TTS_SSML) { try { $s.SpeakSsml($env:FP_TTS_SSML); $spoke = $true } catch {} }',
  'if (-not $spoke -and $env:FP_TTS_TEXT) { $s.Speak($env:FP_TTS_TEXT) }',
].join('; ');

const PS_VOICES_SCRIPT = [
  'Add-Type -AssemblyName System.Speech',
  '$s = New-Object System.Speech.Synthesis.SpeechSynthesizer',
  '$s.GetInstalledVoices() | Where-Object { $_.Enabled } | ForEach-Object { $v = $_.VoiceInfo; "$($v.Name)`t$($v.Culture.Name)" }',
].join('; ');

const PS_PLAY_WAV_SCRIPT = '(New-Object System.Media.SoundPlayer $env:FP_TTS_WAV).PlaySync()';

function parseTimeMinutes(str) {
  if (typeof str !== 'string') return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(str.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

export function isInQuietHours(quietHours, nowDate = new Date()) {
  if (!quietHours || quietHours.enabled !== true) return false;
  const start = parseTimeMinutes(quietHours.start);
  const end = parseTimeMinutes(quietHours.end);
  if (start == null || end == null || start === end) return false;
  const dt = nowDate instanceof Date ? nowDate : new Date(nowDate);
  if (Number.isNaN(dt.getTime())) return false;
  const cur = dt.getHours() * 60 + dt.getMinutes();
  if (start < end) return cur >= start && cur < end;
  return cur >= start || cur < end;
}

function isSpanishLangTag(rawLang) {
  const norm = normalizeLangTag(rawLang);
  return norm === 'es-ES' || norm === 'es-419';
}

function bleepSpeechText(text, lang = '') {
  const preferSpanish = Boolean(lang) && isSpanishLangTag(lang);
  return String(text ?? '').replace(SWEAR_FOR_SPEECH, (m) => {
    if (SWEAR_ZH_TEST_RE.test(m)) return '哔';
    if (SWEAR_ES_TEST_RE.test(m) || preferSpanish) return 'piii';
    return 'beep';
  });
}

export function prepareSpeechText(text, { sfwBleep = false, maxLen = DEFAULT_MAX_LEN, lang = '' } = {}) {
  let s = String(text ?? '');
  if (!s.trim()) return '';

  s = s
    .replace(/\[FuckPilot[^\]]*\]/gi, ' ')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\((?:https?:\/\/|\/)[^)]+\)/g, '$1')
    .replace(/\bhttps?:\/\/\S+/gi, ' ')
    .replace(/^\s{0,3}(?:#{1,6}\s+|>\s+|[-*+]\s+)/gm, '')
    .replace(/(\*\*|__|~~)/g, '')
    .replace(/[*_]/g, '');

  if (sfwBleep) {
    s = bleepSpeechText(s, lang);
  }

  s = s.replace(/\s+/g, ' ').trim();
  if (!s) return '';

  const limit = Number.isFinite(Number(maxLen)) && Number(maxLen) > 0 ? Math.round(Number(maxLen)) : DEFAULT_MAX_LEN;
  if (s.length <= limit) return s;

  let clipped = s.slice(0, limit);
  if (/[A-Za-z0-9]$/.test(clipped) && /^[A-Za-z0-9]/.test(s.slice(limit))) {
    const lastSpace = clipped.lastIndexOf(' ');
    if (lastSpace > limit - 24 && lastSpace > 0) clipped = clipped.slice(0, lastSpace);
  }
  return clipped.trim();
}

function defaultWhich(cmd) {
  if (process.platform === 'win32') {
    if (cmd.toLowerCase() === 'powershell.exe') {
      const sysRoot = process.env.SystemRoot || 'C:\\Windows';
      const full = path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      if (fs.existsSync(full)) return full;
    }
    try {
      const out = execFileSync('where.exe', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 });
      const first = out.split(/\r?\n/).find((l) => l.trim());
      return first ? first.trim() : null;
    } catch {
      return null;
    }
  }
  if (cmd.startsWith('/')) return fs.existsSync(cmd) ? cmd : null;
  try {
    const out = execFileSync('which', [cmd], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 1500 });
    const first = out.split(/\r?\n/).find((l) => l.trim());
    return first ? first.trim() : null;
  } catch {
    return null;
  }
}

export function normalizeLangTag(rawLang) {
  const raw = String(rawLang || '').trim().split(/[.@]/)[0].toLowerCase().replace(/_/g, '-');
  if (!raw || raw === 'auto') return 'zh-CN';
  const uiNorm = normalizeUiLocale(rawLang);
  if (uiNorm === 'es-ES' || uiNorm === 'es-419') return uiNorm;
  for (const [re, canonical] of LANG_PREFIX_MAP) {
    if (re.test(raw)) return canonical;
  }
  return 'zh-CN';
}

function normalizeSlang(slang, rawLang = '') {
  const s = String(slang || '').trim();
  if (s && s.toLowerCase() !== 'auto') {
    const upper = s.toUpperCase();
    if (upper === 'NEUTRAL') return 'neutral';
    if (Object.prototype.hasOwnProperty.call(ES_419_SLANG_TABLE, upper)) return upper;
  }
  return rawLang ? slangFromTags([rawLang]) : 'neutral';
}

function resolveLangSpec(lang = 'zh-CN', slang) {
  const normLang = normalizeLangTag(lang);
  const base = LANG_TABLE[normLang] || LANG_TABLE['zh-CN'];
  if (normLang !== 'es-419') {
    return {
      ...base,
      slang: null,
      winCultures: base.winCultures || [base.winCulture],
      macVoices: base.macVoice ? [base.macVoice, ...(base.macFallbacks || [])] : [],
      regionLangs: [],
    };
  }
  const effectiveSlang = normalizeSlang(slang, lang);
  const slangSpec = ES_419_SLANG_TABLE[effectiveSlang] || ES_419_SLANG_TABLE.neutral;
  const macFallbacks = [base.macVoice, ...(base.macFallbacks || [])].filter(
    (name) => name && !slangSpec.macVoices.includes(name)
  );
  return {
    ...base,
    slang: effectiveSlang,
    winCultures: slangSpec.winCultures,
    winCulture: slangSpec.winCulture,
    ssmlLang: slangSpec.ssmlLang,
    macVoice: slangSpec.macVoices[0] || base.macVoice,
    macVoices: slangSpec.macVoices,
    macFallbacks,
    regionLangs: slangSpec.regionLangs,
    cloudAccent: slangSpec.cloudAccent,
  };
}

function escapeXml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&apos;',
  })[ch]);
}

function clampNum(v, lo, hi, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

export function computeProsody({ persona = 'zuan', anger = 0, fireLevel = 3, severity = 3, baseRate = 1.0, baseVolume = 85 } = {}) {
  const id = String(persona || 'zuan').trim().toLowerCase();
  const angerNum = clampNum(anger, 0, 100, 0);
  const fireNum = clampNum(fireLevel, 1, 5, 3);
  const sevNum = clampNum(severity, 1, 5, 3);
  const baseR = clampNum(baseRate, 0.5, 2.0, 1.0);
  const baseV = clampNum(baseVolume, 0, 100, 85);

  let deltaRate = 0;
  let pitchNum = 0;
  let emphasis = 'moderate';
  let pauseMs = 160;
  let styleHint = 'calm_direct';
  let volBoost = 0;

  if (EXPLOSIVE_PERSONAS.has(id)) {
    const intensity = Math.min(1, Math.max(0, (angerNum / 100) * 0.55 + ((fireNum - 1) / 4) * 0.3 + ((sevNum - 1) / 4) * 0.15));
    deltaRate = 0.08 + 0.12 * intensity;
    pitchNum = Math.round(6 + 6 * intensity);
    emphasis = 'strong';
    pauseMs = 110;
    styleHint = 'angry_burst';
    volBoost = angerNum >= 60 || fireNum >= 4 ? 5 : 0;
  } else if (DEADPAN_PERSONAS.has(id)) {
    deltaRate = -0.06;
    pitchNum = angerNum >= 60 || fireNum >= 4 ? -6 : -4;
    emphasis = 'moderate';
    pauseMs = 210;
    styleHint = 'deadpan_sarcastic';
  } else {
    if (angerNum >= 70) {
      deltaRate = 0.06 + (sevNum >= 4 ? 0.04 : 0);
      pitchNum = sevNum >= 4 ? 6 : 4;
      emphasis = 'strong';
      pauseMs = 130;
      styleHint = 'sharp_firm';
      volBoost = 3;
    } else if (angerNum < 30) {
      deltaRate = sevNum >= 4 ? 0.02 : 0;
      pitchNum = 0;
      emphasis = 'moderate';
      pauseMs = 160;
      styleHint = 'calm_direct';
    } else {
      const mid = (angerNum - 30) / 40;
      deltaRate = 0.02 + 0.04 * mid + (sevNum >= 4 ? 0.02 : 0);
      pitchNum = Math.round(2 + 2 * mid);
      emphasis = sevNum >= 4 ? 'strong' : 'moderate';
      pauseMs = 145;
      styleHint = 'firm_stern';
    }
  }

  const rate = Math.round(clampNum(baseR + deltaRate, 0.5, 2.0, 1.0) * 100) / 100;
  const volume = Math.round(clampNum(baseV + volBoost, 0, 100, 85));
  const pitchPct = `${pitchNum > 0 ? '+' : ''}${pitchNum}%`;
  const browserPitch = Math.round(clampNum(1 + (pitchNum / 100) * 2, 0.75, 1.35, 1.0) * 100) / 100;
  const espeakPitch = Math.round(clampNum(50 + pitchNum * 1.5, 25, 75, 50));

  return {
    rate,
    volume,
    pitchPct,
    browserPitch,
    espeakPitch,
    emphasis,
    pauseMs,
    styleHint,
  };
}

function normalizeVoiceList(installedVoices) {
  if (!Array.isArray(installedVoices)) return [];
  return installedVoices
    .map((v) => {
      const id = typeof v === 'string' ? v.trim() : String(v?.id || v?.name || '').trim();
      const lang = typeof v === 'string' ? '' : String(v?.lang || '').trim().replace(/_/g, '-').toLowerCase();
      return { id, lang };
    })
    .filter((v) => v.id && v.id.toLowerCase() !== 'auto');
}

function matchMacVoice(installedVoices, spec) {
  const entries = normalizeVoiceList(installedVoices);
  if (entries.length === 0) return null;

  const findByName = (names) => {
    for (const candidate of names) {
      const lower = candidate.toLowerCase();
      const hit = entries.find((v) => v.id.toLowerCase() === lower);
      if (hit) return hit.id;
    }
    return null;
  };

  const primary = findByName(spec.macVoices || []);
  if (primary) return primary;

  if (spec.lang === 'es-419') {
    for (const rLang of spec.regionLangs || []) {
      const hit = entries.find((v) => v.lang === rLang);
      if (hit) return hit.id;
    }
    const fallbackNamed = findByName(spec.macFallbacks || []);
    if (fallbackNamed) return fallbackNamed;
    const mxHit = entries.find((v) => v.lang === 'es-mx');
    if (mxHit) return mxHit.id;
    const latamHit = entries.find((v) => v.lang.startsWith('es-') && v.lang !== 'es-es');
    if (latamHit) return latamHit.id;
    const bareEs = entries.find((v) => v.lang === 'es');
    if (bareEs) return bareEs.id;
    const esEs = entries.find((v) => v.lang === 'es-es');
    if (esEs) return esEs.id;
  }

  if (spec.lang === 'es-ES') {
    const esEs = entries.find((v) => v.lang === 'es-es');
    if (esEs) return esEs.id;
    const bareEs = entries.find((v) => v.lang === 'es');
    if (bareEs) return bareEs.id;
    const anyEs = entries.find((v) => v.lang.startsWith('es-'));
    if (anyEs) return anyEs.id;
  }

  return null;
}

export function hasVoiceForVariant(voices, { lang = 'zh-CN', slang } = {}) {
  const entries = normalizeVoiceList(voices);
  if (entries.length === 0) return false;

  const normLang = normalizeLangTag(lang);
  if (normLang === 'es-ES') {
    return entries.some((v) => v.lang === 'es-es' || v.lang === 'es');
  }
  if (normLang === 'es-419') {
    const effectiveSlang = normalizeSlang(slang, lang);
    const slangLangs = ES_419_SLANG_TABLE[effectiveSlang]?.regionLangs || [];
    if (slangLangs.some((t) => entries.some((v) => v.lang === t))) return true;
    if (entries.some((v) => v.lang.startsWith('es-') && v.lang !== 'es-es')) return true;
    return entries.some((v) => v.lang === 'es');
  }
  if (normLang === 'zh-CN') {
    return entries.some((v) => v.lang === 'zh-cn' || v.lang === 'zh-hans' || v.lang === 'zh' || v.lang === 'cmn');
  }
  if (normLang === 'zh-TW') {
    return entries.some((v) => v.lang === 'zh-tw' || v.lang === 'zh-hant' || v.lang === 'zh-mo' || v.lang === 'zh' || v.lang === 'cmn');
  }
  if (normLang === 'yue') {
    return entries.some((v) => v.lang === 'yue' || v.lang === 'zh-hk' || v.lang === 'zh-yue');
  }
  const spec = LANG_TABLE[normLang];
  const prefix = (spec?.winCulture || normLang.split('-')[0]).toLowerCase();
  return entries.some((v) => v.lang === prefix || v.lang.startsWith(`${prefix}-`));
}

export function resolveAutoVoice({ platform = process.platform, backend = '', lang = 'zh-CN', slang, installedVoices = null } = {}) {
  const spec = resolveLangSpec(lang, slang);
  const baseMeta = {
    lang: spec.lang,
    slang: spec.slang,
    culturePrefix: spec.winCulture,
    cultures: spec.winCultures,
    ssmlLang: spec.ssmlLang,
    cloudAccent: spec.cloudAccent || null,
  };

  if (platform === 'win32') {
    return { ...baseMeta, voice: null, preferredVoice: null };
  }

  if (platform === 'darwin') {
    const matched = matchMacVoice(installedVoices, spec);
    return { ...baseMeta, voice: matched, preferredVoice: spec.macVoice };
  }

  if (platform === 'linux') {
    const voice = (backend === 'spd-say' || backend === 'festival') ? null : spec.espeakVoice;
    return { ...baseMeta, voice, preferredVoice: null };
  }

  return { ...baseMeta, voice: null, preferredVoice: null };
}

export function buildWindowsSsml(text, { lang = 'zh-CN', slang, prosody, sfwBleep = false } = {}) {
  let clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  if (sfwBleep) {
    clean = bleepSpeechText(clean, lang);
  }

  const p = prosody || computeProsody({ persona: 'personal', anger: 0, fireLevel: 3, severity: 3 });
  const spec = resolveLangSpec(lang, slang);
  const xmlLang = spec.ssmlLang;
  const ratePct = Math.round((clampNum(p.rate, 0.5, 2.0, 1.0) - 1) * 100);
  const rateAttr = `${ratePct >= 0 ? '+' : ''}${ratePct}%`;
  const pitchAttr = typeof p.pitchPct === 'string' && /^[+-]?\d+%$/.test(p.pitchPct) ? p.pitchPct : '0%';
  const volAttr = String(Math.round(clampNum(p.volume, 0, 100, 85)));
  const pauseMs = Math.round(clampNum(p.pauseMs, 40, 1000, 150));
  const emphasis = ['strong', 'moderate', 'reduced'].includes(p.emphasis) ? p.emphasis : 'moderate';

  const formatBody = (raw) => {
    if (!sfwBleep) return escapeXml(raw);
    return raw.split(/(哔|\bbeep\b|\bpiii\b)/gi).map((part, idx) => {
      if (!part) return '';
      if (idx % 2 === 1) return `<break time="40ms"/>${escapeXml(part)}<break time="40ms"/>`;
      return escapeXml(part);
    }).join('');
  };

  const clauses = clean.match(/[^，,；;。！？!?]+[，,；;。！？!?]*|[，,；;。！？!?]+/g) || [clean];
  const chunks = [];
  for (const clause of clauses) {
    const trimmed = clause.trim();
    if (!trimmed) continue;
    const punctMatch = /([，,；;。！？!?]+)$/.exec(trimmed);
    const punct = punctMatch ? punctMatch[1] : '';
    const body = punct ? trimmed.slice(0, -punct.length) : trimmed;
    const escapedPunct = escapeXml(punct);
    const content = `${formatBody(body)}${escapedPunct}`;
    const isExclamatory = /[！!]/.test(punct) && body.trim().length > 0;
    const node = isExclamatory ? `<emphasis level="${emphasis}">${content}</emphasis>` : content;
    chunks.push(punct ? `${node}<break time="${pauseMs}ms"/>` : node);
  }

  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${escapeXml(xmlLang)}"><prosody rate="${rateAttr}" pitch="${pitchAttr}" volume="${volAttr}">${chunks.join(' ')}</prosody></speak>`;
}

export function detectSystemTts({ platform = process.platform, whichImpl } = {}) {
  if (!whichImpl) {
    const cached = detectCache.get(platform);
    if (cached && Date.now() - cached.ts < DETECT_CACHE_TTL_MS) {
      return { ...cached.value };
    }
  }

  const probe = whichImpl || defaultWhich;
  const hit = (cmd) => {
    try {
      const res = probe(cmd);
      if (!res) return null;
      return typeof res === 'string' ? res : cmd;
    } catch {
      return null;
    }
  };

  let result = { available: false, backend: null, bin: null };
  if (platform === 'win32') {
    const bin = hit('powershell.exe');
    result = { available: Boolean(bin), backend: 'powershell', bin: bin || null };
  } else if (platform === 'darwin') {
    const bin = hit('/usr/bin/say');
    result = { available: Boolean(bin), backend: 'say', bin: bin || null };
  } else if (platform === 'linux') {
    for (const candidate of LINUX_BACKENDS) {
      const bin = hit(candidate);
      if (bin) {
        result = { available: true, backend: candidate, bin };
        break;
      }
    }
  }

  if (!whichImpl) {
    detectCache.set(platform, { ts: Date.now(), value: result });
  }
  return { ...result };
}

function runExecFile(execImpl, bin, args, timeout = VOICE_LIST_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    execImpl(bin, args, { encoding: 'utf8', timeout, windowsHide: true }, (err, stdout) => {
      if (err) reject(err);
      else resolve(String(stdout || ''));
    });
  });
}

export async function listVoices({ platform = process.platform, execFileImpl, whichImpl } = {}) {
  const base = [{ id: 'auto', name: 'Auto', lang: '' }];
  const sys = detectSystemTts({ platform, whichImpl });
  if (!sys.available || !sys.bin) return base;

  const execImpl = execFileImpl || execFile;
  try {
    if (platform === 'win32') {
      const out = await runExecFile(execImpl, sys.bin, ['-NoProfile', '-NonInteractive', '-Command', PS_VOICES_SCRIPT]);
      const seen = new Set(['auto']);
      for (const line of out.split(/\r?\n/)) {
        const [name, lang = ''] = line.split('\t').map((s) => s.trim());
        if (!name || seen.has(name)) continue;
        seen.add(name);
        base.push({ id: name, name, lang });
      }
      return base;
    }
    if (platform === 'darwin') {
      const out = await runExecFile(execImpl, sys.bin, ['-v', '?']);
      const seen = new Set(['auto']);
      for (const line of out.split(/\r?\n/)) {
        const m = /^(.+?)\s{2,}([a-z]{2,3}[_-][A-Za-z0-9]+)\s+#/.exec(line);
        if (!m) continue;
        const name = m[1].trim();
        const lang = m[2].replace('_', '-');
        if (!name || seen.has(name)) continue;
        seen.add(name);
        base.push({ id: name, name, lang });
      }
      return base;
    }
    if (platform === 'linux' && (sys.backend === 'espeak-ng' || sys.backend === 'espeak')) {
      const out = await runExecFile(execImpl, sys.bin, ['--voices']);
      const seen = new Set(['auto']);
      for (const line of out.split(/\r?\n/).slice(1)) {
        const cols = line.trim().split(/\s+/);
        if (cols.length < 4) continue;
        const lang = cols[1] || '';
        const name = cols[3] || '';
        if (!name || seen.has(name)) continue;
        seen.add(name);
        base.push({ id: name, name, lang });
      }
      return base;
    }
  } catch {}
  return base;
}

function buildSystemCommand({ platform, backend, bin, text, ssml = '', autoVoice, prosody, voice }) {
  const rate = prosody?.rate ?? 1.0;
  const volume = prosody?.volume ?? 85;
  if (platform === 'win32') {
    const sapiRate = Math.max(-10, Math.min(10, Math.round((rate - 1.0) * 6)));
    return {
      bin,
      args: ['-NoProfile', '-NonInteractive', '-Command', PS_SPEAK_SCRIPT],
      env: {
        ...process.env,
        FP_TTS_TEXT: text,
        FP_TTS_SSML: ssml,
        FP_TTS_LANG: (Array.isArray(autoVoice?.cultures) && autoVoice.cultures.length ? autoVoice.cultures.join(';') : autoVoice?.culturePrefix) || 'zh-CN',
        FP_TTS_RATE: String(sapiRate),
        FP_TTS_VOLUME: String(volume),
        FP_TTS_VOICE: voice,
      },
      stdio: 'ignore',
      stdinText: null,
    };
  }
  if (platform === 'darwin') {
    const wpm = Math.max(90, Math.min(400, Math.round(175 * rate)));
    const args = ['-r', String(wpm)];
    const effectiveVoice = voice && voice !== 'auto' ? voice : autoVoice?.voice;
    if (effectiveVoice) args.push('-v', effectiveVoice);
    args.push(text);
    return { bin, args, env: process.env, stdio: 'ignore', stdinText: null };
  }
  if (backend === 'spd-say') {
    const spdRate = Math.max(-100, Math.min(100, Math.round((rate - 1.0) * 100)));
    return { bin, args: ['-r', String(spdRate), '-w', '--', text], env: process.env, stdio: 'ignore', stdinText: null };
  }
  if (backend === 'festival') {
    return { bin, args: ['--tts'], env: process.env, stdio: ['pipe', 'ignore', 'ignore'], stdinText: text };
  }
  const wpm = Math.max(80, Math.min(450, Math.round(160 * rate)));
  const amp = Math.max(0, Math.min(200, Math.round(volume * 2)));
  const args = ['-s', String(wpm), '-a', String(amp)];
  if (prosody?.espeakPitch != null && prosody.espeakPitch !== 50) {
    args.push('-p', String(prosody.espeakPitch));
  }
  const effectiveVoice = voice && voice !== 'auto' ? voice : autoVoice?.voice;
  if (effectiveVoice) args.push('-v', effectiveVoice);
  args.push('--', text);
  return { bin, args, env: process.env, stdio: 'ignore', stdinText: null };
}

async function readBoundedResponse(res, maxBytes = MAX_CUSTOM_TTS_BYTES) {
  const lenHeader = res.headers?.get?.('content-length');
  if (lenHeader != null && Number.isFinite(Number(lenHeader)) && Number(lenHeader) > maxBytes) {
    throw Object.assign(new Error('response_too_large'), { code: 'response_too_large' });
  }
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = Buffer.from(value);
        total += chunk.byteLength;
        if (total > maxBytes) {
          try { await reader.cancel(); } catch {}
          throw Object.assign(new Error('response_too_large'), { code: 'response_too_large' });
        }
        chunks.push(chunk);
      }
      return Buffer.concat(chunks, total);
    } finally {
      try { reader.releaseLock?.(); } catch {}
    }
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.byteLength > maxBytes) {
    throw Object.assign(new Error('response_too_large'), { code: 'response_too_large' });
  }
  return buf;
}

function buildWavPlayerCommand({ platform, wavPath, whichImpl }) {
  if (platform === 'win32') {
    const sys = detectSystemTts({ platform, whichImpl });
    if (!sys.bin) return null;
    return {
      bin: sys.bin,
      args: ['-NoProfile', '-NonInteractive', '-Command', PS_PLAY_WAV_SCRIPT],
      env: { ...process.env, FP_TTS_WAV: wavPath },
    };
  }
  if (platform === 'darwin') {
    return { bin: 'afplay', args: [wavPath], env: process.env };
  }
  if (platform === 'linux') {
    const probe = whichImpl || defaultWhich;
    for (const p of LINUX_PLAYERS) {
      try {
        const hit = probe(p);
        if (hit) return { bin: typeof hit === 'string' ? hit : p, args: [wavPath], env: process.env };
      } catch {}
    }
    return { bin: 'aplay', args: [wavPath], env: process.env };
  }
  return null;
}

export function createTtsController({ execFileImpl, spawnImpl, fetchImpl, platform = process.platform, whichImpl, onEvent, slang: defaultSlang } = {}) {
  const spawnFn = spawnImpl || spawn;
  const fetchFn = fetchImpl || globalThis.fetch;

  let activeChild = null;
  let activeTimer = null;
  let activeAbort = null;
  let activeTempFile = null;
  let activeCancelPlay = null;
  let speakSeq = 0;
  let speaking = false;
  let lastSpokenAt = 0;
  let lastError = '';
  let lastMeta = { agentName: '', engine: 'system' };
  let voicesCache = null;

  async function getCachedInstalledVoices() {
    if (voicesCache && Date.now() - voicesCache.ts < DETECT_CACHE_TTL_MS) {
      return voicesCache.voices;
    }
    const voices = await listVoices({ platform, execFileImpl, whichImpl });
    voicesCache = { ts: Date.now(), voices };
    return voices;
  }

  function clearTempFile(filePath = activeTempFile) {
    if (!filePath) return;
    try { fs.rmSync(filePath, { force: true }); } catch {}
    if (filePath === activeTempFile) activeTempFile = null;
  }

  function stop() {
    speakSeq++;
    if (activeAbort) {
      try { activeAbort.abort(); } catch {}
      activeAbort = null;
    }
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    if (activeCancelPlay) {
      const cancel = activeCancelPlay;
      activeCancelPlay = null;
      cancel();
    }
    if (activeChild) {
      try { activeChild.kill?.(); } catch {}
      activeChild = null;
    }
    clearTempFile();
    if (speaking) {
      speaking = false;
      onEvent?.({ speaking: false, ...lastMeta });
    }
  }

  function finishUtterance(seq, errorMsg = '') {
    if (seq !== speakSeq) return;
    if (activeTimer) {
      clearTimeout(activeTimer);
      activeTimer = null;
    }
    activeChild = null;
    activeAbort = null;
    activeCancelPlay = null;
    if (errorMsg) lastError = errorMsg;
    if (speaking) {
      speaking = false;
      onEvent?.({ speaking: false, ...lastMeta, ...(errorMsg ? { error: errorMsg } : {}) });
    }
  }

  function attachChild(child, seq, { waitExit = false } = {}) {
    activeChild = child;
    let settled = false;
    return new Promise((resolve) => {
      const done = (ok, errMsg = '') => {
        if (settled) return;
        settled = true;
        if (activeCancelPlay === cancel) activeCancelPlay = null;
        finishUtterance(seq, errMsg);
        resolve({ ok, error: errMsg });
      };
      const cancel = () => done(false, 'stopped');
      activeCancelPlay = cancel;
      activeTimer = setTimeout(() => {
        try { child.kill?.(); } catch {}
        done(false, 'tts_timeout');
      }, PLAYBACK_TIMEOUT_MS);
      activeTimer.unref?.();

      child.on?.('exit', (code) => {
        done(code === 0 || code === null, code && code !== 0 ? `exit_${code}` : '');
      });
      child.on?.('error', (err) => {
        done(false, err?.message || 'spawn_error');
      });

      if (!waitExit) resolve({ ok: true, error: '' });
    });
  }

  async function speak({
    text,
    lang = 'zh-CN',
    slang,
    severity = 3,
    fireLevel = 3,
    anger = 0,
    persona,
    agentName = '',
    config = {},
    apiKey = '',
    force = false,
  } = {}) {
    const ttsCfg = config?.tts && typeof config.tts === 'object' ? config.tts : {};
    if (!force) {
      if (ttsCfg.enabled !== true) return { ok: false, skipped: 'disabled' };
      const minSeverity = Number.isFinite(Number(ttsCfg.minSeverity)) ? Number(ttsCfg.minSeverity) : 2;
      if (Number(severity) < minSeverity) return { ok: false, skipped: 'severity' };
      if (isInQuietHours(ttsCfg.quietHours)) return { ok: false, skipped: 'quiet_hours' };
    }

    const spokenText = prepareSpeechText(text, { sfwBleep: Boolean(ttsCfg.sfwBleep), lang });
    if (!spokenText) return { ok: false, skipped: 'empty' };

    const engine = ['system', 'browser', 'custom'].includes(ttsCfg.engine) ? ttsCfg.engine : 'system';
    const baseRate = Number.isFinite(Number(ttsCfg.rate)) ? Number(ttsCfg.rate) : 1.0;
    const baseVolume = Number.isFinite(Number(ttsCfg.volume)) ? Number(ttsCfg.volume) : 85;
    const effectivePersona = (typeof persona === 'string' && persona.trim())
      ? persona.trim()
      : (typeof config?.persona === 'string' && config.persona.trim() ? config.persona.trim() : 'personal');
    const prosody = computeProsody({
      persona: effectivePersona,
      anger,
      fireLevel,
      severity,
      baseRate,
      baseVolume,
    });
    const voice = typeof ttsCfg.voice === 'string' && ttsCfg.voice.trim() ? ttsCfg.voice.trim() : 'auto';
    const rawSlang = (typeof slang === 'string' && slang.trim() && slang.trim().toLowerCase() !== 'auto')
      ? slang
      : (typeof config?.spanishSlang === 'string' && config.spanishSlang.trim() && config.spanishSlang.trim().toLowerCase() !== 'auto')
        ? config.spanishSlang
        : defaultSlang;
    const baseAutoVoice = resolveAutoVoice({ platform, lang, slang: rawSlang });
    const browserLang = baseAutoVoice.ssmlLang || baseAutoVoice.lang;

    stop();
    const seq = ++speakSeq;
    speaking = true;
    lastSpokenAt = Date.now();
    lastError = '';
    lastMeta = { agentName, engine };

    onEvent?.({
      speaking: true,
      browserSpeak: engine === 'browser',
      text: spokenText,
      lang: browserLang,
      langVariant: baseAutoVoice.lang,
      ...(baseAutoVoice.slang ? { slang: baseAutoVoice.slang } : {}),
      langHints: baseAutoVoice.cultures,
      rate: prosody.rate,
      pitch: prosody.browserPitch,
      styleHint: prosody.styleHint,
      volume: prosody.volume,
      voice,
      agentName,
      engine,
    });

    if (engine === 'browser') {
      const durationMs = Math.min(15000, Math.max(2500, Math.round((spokenText.length * 180) / prosody.rate)));
      activeTimer = setTimeout(() => finishUtterance(seq), durationMs);
      activeTimer.unref?.();
      return {
        ok: true,
        engine,
        browserSpeak: true,
        text: spokenText,
        lang: browserLang,
        langVariant: baseAutoVoice.lang,
        ...(baseAutoVoice.slang ? { slang: baseAutoVoice.slang } : {}),
        langHints: baseAutoVoice.cultures,
        rate: prosody.rate,
        pitch: prosody.browserPitch,
        styleHint: prosody.styleHint,
      };
    }

    if (engine === 'system') {
      const sys = detectSystemTts({ platform, whichImpl });
      if (!sys.available || !sys.bin) {
        finishUtterance(seq, 'no_system_tts');
        return { ok: false, reason: 'no_system_tts' };
      }
      let installedVoices = null;
      if (platform === 'darwin' && voice === 'auto') {
        installedVoices = await getCachedInstalledVoices();
        if (seq !== speakSeq) return { ok: false, skipped: 'stopped' };
      }
      const autoVoice = resolveAutoVoice({ platform, backend: sys.backend, lang, slang: rawSlang, installedVoices });
      const ssml = platform === 'win32'
        ? buildWindowsSsml(spokenText, { lang, slang: rawSlang, prosody, sfwBleep: Boolean(ttsCfg.sfwBleep) })
        : '';
      const cmd = buildSystemCommand({
        platform,
        backend: sys.backend,
        bin: sys.bin,
        text: spokenText,
        ssml,
        autoVoice,
        prosody,
        voice,
      });
      const child = spawnFn(cmd.bin, cmd.args, {
        env: cmd.env,
        stdio: cmd.stdio,
        shell: false,
        windowsHide: true,
      });
      if (cmd.stdinText != null && child.stdin) {
        try {
          child.stdin.write(cmd.stdinText);
          child.stdin.end();
        } catch {}
      }
      await attachChild(child, seq, { waitExit: false });
      return { ok: true, engine, backend: sys.backend, text: spokenText, rate: prosody.rate, styleHint: prosody.styleHint };
    }

    const endpoint = typeof ttsCfg.endpoint === 'string' ? ttsCfg.endpoint.trim() : '';
    if (!endpoint) {
      finishUtterance(seq, 'missing_endpoint');
      return { ok: false, reason: 'missing_endpoint' };
    }
    const urlCheck = validateWebhookUrl(endpoint);
    if (!urlCheck.ok) {
      finishUtterance(seq, 'invalid_endpoint');
      return { ok: false, reason: 'invalid_endpoint', error: urlCheck.error };
    }
    if (typeof fetchFn !== 'function') {
      finishUtterance(seq, 'no_fetch');
      return { ok: false, reason: 'no_fetch' };
    }

    const ac = new AbortController();
    activeAbort = ac;
    const timeoutSignal = AbortSignal.timeout(CUSTOM_TTS_TIMEOUT_MS);
    const signal = typeof AbortSignal.any === 'function' ? AbortSignal.any([ac.signal, timeoutSignal]) : ac.signal;
    const tmpWav = path.join(os.tmpdir(), `fuckpilot-tts-${process.pid}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.wav`);
    activeTempFile = tmpWav;

    try {
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const cloudInstructions = baseAutoVoice.cloudAccent
        ? `${prosody.styleHint}; ${baseAutoVoice.cloudAccent}`
        : prosody.styleHint;
      const res = await postEndpoint(fetchFn, urlCheck.url, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: ttsCfg.model || 'tts-1',
          voice: voice === 'auto' ? 'alloy' : voice,
          input: spokenText,
          response_format: 'wav',
          speed: prosody.rate,
          instructions: cloudInstructions,
        }),
        signal,
      });
      if (!res.ok) {
        await res.body?.cancel?.();
        finishUtterance(seq, `http_${res.status}`);
        return { ok: false, reason: 'http_error', status: res.status };
      }
      const buf = await readBoundedResponse(res, MAX_CUSTOM_TTS_BYTES);
      if (seq !== speakSeq) return { ok: false, skipped: 'stopped' };
      fs.writeFileSync(tmpWav, buf);

      const player = buildWavPlayerCommand({ platform, wavPath: tmpWav, whichImpl });
      if (!player) {
        finishUtterance(seq, 'no_audio_player');
        return { ok: false, reason: 'no_audio_player' };
      }

      const child = spawnFn(player.bin, player.args, {
        env: player.env,
        stdio: 'ignore',
        shell: false,
        windowsHide: true,
      });
      const playRes = await attachChild(child, seq, { waitExit: true });
      if (!playRes.ok) {
        return { ok: false, reason: playRes.error || 'playback_error' };
      }
      return { ok: true, engine, text: spokenText, rate: prosody.rate, styleHint: prosody.styleHint };
    } catch (err) {
      const msg = err?.code === 'response_too_large'
        ? 'response_too_large'
        : err?.name === 'TimeoutError'
          ? 'timeout'
          : err?.name === 'AbortError'
            ? 'aborted'
            : (err?.message || 'custom_tts_error');
      finishUtterance(seq, msg === 'aborted' ? '' : msg);
      return { ok: false, reason: msg };
    } finally {
      clearTempFile(tmpWav);
    }
  }

  function getStatus() {
    const sys = detectSystemTts({ platform, whichImpl });
    return {
      speaking,
      available: sys.available,
      backend: sys.backend,
      lastSpokenAt,
      lastError,
    };
  }

  return {
    speak,
    stop,
    getStatus,
    listVoices: () => listVoices({ platform, execFileImpl, whichImpl }),
  };
}
