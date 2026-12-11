// Personal voice ("嘴替") profile: opt-in import/scan of past AI rants, local heuristic + optional
// DeepSeek analysis, strict scrubbing before any LLM call or persistence, and prompt formatting.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths, claudeDir, codexDir } from './paths.mjs';
import { loadConfig, getProviderApiKey } from './config.mjs';
import { scrub } from './privacy.mjs';
import { detectLanguage } from './lang.mjs';
import { chatJSON, configuredProviderChain } from './model-client.mjs';
import { providerInfo } from './providers.mjs';
import { modelBudget } from './guard.mjs';
import { PATIENCE_PROFILES } from './anger.mjs';
import { localize, normalizeUiLocale, resolveUiLocale, resolveSpanish } from './i18n/index.mjs';
import { readJSON, writeJSONAtomic, writeFileAtomic } from './util.mjs';
import { FP_MARK, readJSONLTail, parseClaudeCode, parseCodex } from './transcripts.mjs';

const VALID_PATIENCE = new Set(['impatient', 'normal', 'patient']);
const VALID_STYLES = new Set(['short', 'medium', 'long']);
const VALID_SOURCES = new Set(['llm', 'manual', 'heuristic', 'evolved']);

export const TRIGGER_LABELS = {
  skip_tests: { zh: '跳过测试', en: 'Skipped tests', es: 'Saltarse los tests' },
  fake_done: { zh: '虚假完成', en: 'Fake done', es: 'Falso "listo"' },
  stubborn_excuse: { zh: '嘴硬找借口', en: 'Stubborn excuse', es: 'Excusas baratas', 'es-419': 'Se hace el loco' },
  manual_handoff: { zh: '甩手推给用户', en: 'Manual handoff', es: 'Pasar la pelota al usuario' },
  no_action: { zh: '光说不干', en: 'No action taken', es: 'Puro cuento sin acción' },
  repeat_loop: { zh: '原地打转', en: 'Repeat loop', es: 'Dando vueltas en círculo' },
  scope_creep: { zh: '擅改需求', en: 'Scope creep', es: 'Cambió lo pedido' },
  slow_waste: { zh: '磨蹭拖时间', en: 'Slow / wasted time', es: 'Pérdida de tiempo' },
};

const ABANDON_CUE = /算了|不弄了|别管了|我自己(来|改|写|干)|放弃了|不聊了|换个工具|never mind|forget it|i'll do it myself|give up|stop trying|scrap this|d[eé]jalo as[ií]|olv[ií]dalo|lo hago yo|ya fue|me rindo|no sirve/i;

const SWEAR_CUE =
  /操(?![作控心练場场纵縱守劳勞盘盤])|肏|卧槽|臥槽|我靠|他妈|他媽|他娘|妈的|媽的|特么|tmd|尼玛|去你|傻逼|傻[bB比屄]|煞笔|沙比|(?<![a-z])sb(?![a-z])|蠢|废物|廢物|狗东西|狗東西|狗屁|狗日|放屁|滚(?!动)|滾(?!動)|垃圾(?!回收)|屎|智障|扯淡|混蛋|王八|白痴|白癡|饭桶|飯桶|瞎了|瞎眼|扑街|撲街|仆街|屌|撚|閪|戇鳩|收皮|廢柴|靠北|北七|機掰|雞掰|幹(?![嘛活部])|(?<![a-z])on9(?![a-z])|fuck|shit|damn|bullshit|crap|idiot|moron|wtf|stupid|dumbass|asshole|goddamn|bastard|piss|(?<![A-Za-z\u00c0-\u024f])(?:joder|jodas|jodiste|hostias?|coño|me cago|gilipollas|capull[oa]s?|inútil(?:es)?|imbécil(?:es)?|estúpid[oa]s?|mierda|carajo|put[oa]s?|putead[oa]s?|cagad[oa]s?|cagaste|culia[oa]s?|conchetumare|we[oó]n(?:es)?|hue[oó]n(?:es)?|pendej[oa]s?|pinches?|chingaste|no mames|verga|cabr[oó]n(?:es)?|bolud[oa]s?|pelotud[oa]s?|forr[oa]s?|gonorreas?|hijueputas?|malparid[oa]s?)(?![A-Za-z\u00c0-\u024f])/i;

const FRUSTRATION_CUE =
  /到底|怎么还|没跑|又来|搞什么|别废话|快点|干嘛|糊弄|瞎改|傻|蠢|烦死|别动|凭什么|wtf|why didn't|still didn't|stop |don't touch|again\?|(?<![A-Za-z\u00c0-\u024f])(?:qu[eé] mierda|pero qu[eé]|no jodas|no mames|otra vez|de nuevo|corriste los tests|ejecutaste las pruebas|hazlo ya|deja de|no toques)(?![A-Za-z\u00c0-\u024f])/i;

const KNOWN_OPENERS = [
  '到底', '怎么还', '你他妈', '他妈的', '我操', '卧槽', '别废话', '搞什么', '又来',
  '能不能', '快点', '凭什么', '糊弄', '瞎改', '别动', '烦死', '谁让你', '怎么又',
  'wtf', 'why didn\'t', 'still didn\'t', 'come on', 'stop', 'don\'t touch', 'what the fuck',
  '¿qué coño', '¿qué mierda', 'no me jodas', 'no jodas', 'no mames', 'joder', 'hostia',
  'carajo', 'la puta madre', 'qué pedo', 'qué cagada', 'la cagaste', 'otra vez', 'ya basta', 'deja de',
];

function cleanStr(v, maxLen, literals = []) {
  if (typeof v !== 'string') return '';
  return scrub(v, { literals }).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function cleanList(arr, maxItems, maxLen, literals = []) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const s = cleanStr(typeof item === 'string' ? item : String(item ?? ''), maxLen, literals);
    if (!s) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeCountMap(raw, maxKeys = 30, maxKeyLen = 40) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const entries = [];
  for (const [k, v] of Object.entries(raw)) {
    const key = cleanStr(k, maxKeyLen);
    const n = Math.max(0, Math.round(Number(v) || 0));
    if (!key || n <= 0) continue;
    entries.push([key, n]);
  }
  entries.sort((a, b) => b[1] - a[1]);
  return Object.fromEntries(entries.slice(0, maxKeys));
}

function sanitizeAgentTolerance(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [agent, v] of Object.entries(raw).slice(0, 20)) {
    const key = cleanStr(agent, 60);
    if (!key || !v || typeof v !== 'object') continue;
    const turns = Math.max(0, Math.round(Number(v.turns) || 0));
    const rants = Math.max(0, Math.round(Number(v.rants) || 0));
    const abandons = Math.max(0, Math.round(Number(v.abandons) || 0));
    const rawScore = Number(v.score);
    const score = Number.isFinite(rawScore) ? Math.max(0, Math.min(1, Math.round(rawScore * 1000) / 1000)) : 0.5;
    const patience = VALID_PATIENCE.has(v.patience)
      ? v.patience
      : score < 0.42
        ? 'impatient'
        : score > 0.72
          ? 'patient'
          : 'normal';
    out[key] = { turns, rants, abandons, score, patience };
  }
  return out;
}

export function defaultEvolution() {
  return {
    observedPrompts: 0,
    observedRants: 0,
    swears: {},
    catchphrases: {},
    triggers: {},
    lengthStats: { shortCount: 0, mediumCount: 0, longCount: 0, totalChars: 0, avgChars: 0, style: 'short' },
    agentTolerance: {},
    abandonment: { events: 0, totalTurnsBeforeQuit: 0, avgTurnsBeforeQuit: 0, cues: [] },
    stage: 0,
    lastObservedAt: 0,
    recentHighlights: [],
  };
}

function sanitizeEvolution(raw) {
  const base = defaultEvolution();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const observedPrompts = Math.max(0, Math.round(Number(raw.observedPrompts) || 0));
  const observedRants = Math.max(0, Math.round(Number(raw.observedRants) || 0));
  const ls = raw.lengthStats && typeof raw.lengthStats === 'object' ? raw.lengthStats : {};
  const shortCount = Math.max(0, Math.round(Number(ls.shortCount) || 0));
  const mediumCount = Math.max(0, Math.round(Number(ls.mediumCount) || 0));
  const longCount = Math.max(0, Math.round(Number(ls.longCount) || 0));
  const totalChars = Math.max(0, Math.round(Number(ls.totalChars) || 0));
  const totalLenCount = shortCount + mediumCount + longCount;
  const avgChars = totalLenCount > 0 ? Math.round(totalChars / totalLenCount) : Math.max(0, Math.round(Number(ls.avgChars) || 0));
  const style = VALID_STYLES.has(ls.style)
    ? ls.style
    : avgChars <= 30
      ? 'short'
      : avgChars <= 85
        ? 'medium'
        : 'long';

  const ab = raw.abandonment && typeof raw.abandonment === 'object' ? raw.abandonment : {};
  const events = Math.max(0, Math.round(Number(ab.events) || 0));
  const totalTurnsBeforeQuit = Math.max(0, Math.round(Number(ab.totalTurnsBeforeQuit) || 0));
  const avgTurnsBeforeQuit = events > 0 ? Math.round((totalTurnsBeforeQuit / events) * 10) / 10 : 0;

  const rawStage = Math.round(Number(raw.stage));
  const stage = Number.isFinite(rawStage) && rawStage >= 0 && rawStage <= 3
    ? rawStage
    : observedRants >= 25
      ? 3
      : observedRants >= 10
        ? 2
        : observedRants >= 3
          ? 1
          : 0;

  return {
    observedPrompts,
    observedRants,
    swears: sanitizeCountMap(raw.swears, 30, 32),
    catchphrases: sanitizeCountMap(raw.catchphrases, 30, 40),
    triggers: sanitizeCountMap(raw.triggers, 20, 40),
    lengthStats: { shortCount, mediumCount, longCount, totalChars, avgChars, style },
    agentTolerance: sanitizeAgentTolerance(raw.agentTolerance),
    abandonment: {
      events,
      totalTurnsBeforeQuit,
      avgTurnsBeforeQuit,
      cues: cleanList(ab.cues, 10, 80),
    },
    stage,
    lastObservedAt: Math.max(0, Number(raw.lastObservedAt) || 0),
    recentHighlights: cleanList(raw.recentHighlights, 10, 200),
  };
}

function sanitizeVoiceProfile(raw, { touchUpdated = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const hasKnownField = ['patience', 'tone', 'summary', 'catchphrases', 'habits', 'avoid', 'samples', 'updatedAt', 'evolution']
    .some((k) => raw[k] !== undefined);
  if (!hasKnownField) return null;

  const patience = VALID_PATIENCE.has(raw.patience) ? raw.patience : 'normal';
  const tone = cleanStr(raw.tone, 200);
  const summary = cleanStr(raw.summary, 300);
  const catchphrases = cleanList(raw.catchphrases, 10, 80);
  const habits = cleanList(raw.habits, 6, 120);
  const avoid = cleanList(raw.avoid, 6, 120);
  const samples = cleanList(raw.samples, 12, 240);
  const language = typeof raw.language === 'string' && raw.language.trim() ? raw.language.trim().slice(0, 16) : 'zh-CN';
  const sampleCount = Math.max(0, Math.round(Number(raw.sampleCount) || samples.length));
  const updatedAt = touchUpdated ? Date.now() : (Number(raw.updatedAt) || Date.now());
  const source = VALID_SOURCES.has(raw.source) ? raw.source : 'heuristic';
  const evolution = sanitizeEvolution(raw.evolution);

  return {
    patience,
    tone,
    summary,
    catchphrases,
    habits,
    avoid,
    samples,
    language,
    sampleCount,
    source,
    updatedAt,
    evolution,
  };
}

export function loadVoiceProfile() {
  try {
    const raw = readJSON(fpPaths().voiceProfile, null);
    return sanitizeVoiceProfile(raw, { touchUpdated: false });
  } catch {
    return null;
  }
}

export function saveVoiceProfile(profile) {
  const sanitized = sanitizeVoiceProfile(profile || {}, { touchUpdated: true }) || sanitizeVoiceProfile({ patience: 'normal' }, { touchUpdated: true });
  const file = fpPaths().voiceProfile;
  writeJSONAtomic(file, sanitized, 0o600);
  try { fs.chmodSync(file, 0o600); } catch {}
  return sanitized;
}

export function deleteVoiceProfile() {
  try {
    fs.unlinkSync(fpPaths().voiceProfile);
    return { deleted: true };
  } catch (err) {
    if (err.code === 'ENOENT') return { deleted: false };
    throw err;
  }
}

// --- rant extraction & parsing -----------------------------------------------

function extractText(val) {
  if (val == null) return '';
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return val
      .map((item) => {
        if (typeof item === 'string') return item;
        if (!item || typeof item !== 'object') return '';
        if (typeof item.text === 'string') return item.text;
        if (typeof item.content === 'string') return item.content;
        if (Array.isArray(item.content)) return extractText(item.content);
        if (Array.isArray(item.parts)) return extractText(item.parts);
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (typeof val === 'object') {
    if (Array.isArray(val.parts)) return extractText(val.parts);
    if (typeof val.text === 'string') return val.text;
    if (typeof val.content === 'string') return val.content;
    if (Array.isArray(val.content)) return extractText(val.content);
  }
  return '';
}

function isGiantCodeDump(text) {
  if (text.length > 400) return true;
  if (text.includes('```') && text.length > 240) return true;
  const fence = /```[\s\S]*?(?:```|$)/.exec(text);
  if (fence && fence[0].length > 240) return true;
  return false;
}

function isMetaBlock(text) {
  return /^\s*<(?:command-|local-command|system-reminder|user-memory|environment_context|user_instructions|INSTRUCTIONS)/i.test(text);
}

function extractFromChatGPTMapping(mapping) {
  if (!mapping || typeof mapping !== 'object') return [];
  const nodes = Object.values(mapping)
    .filter((n) => n && typeof n === 'object' && n.message?.author?.role === 'user')
    .sort((a, b) => (a.message?.create_time || 0) - (b.message?.create_time || 0));
  return nodes.map((n) => extractText(n.message?.content)).filter(Boolean);
}

function extractFromClaudeMessages(messages) {
  if (!Array.isArray(messages)) return [];
  const out = [];
  for (const m of messages) {
    if (!m || typeof m !== 'object') continue;
    if (m.sender === 'human' || m.role === 'user') {
      const t = extractText(m.text ?? m.content);
      if (t) out.push(t);
    }
  }
  return out;
}

function extractFromParsedJSON(data) {
  const out = [];
  if (typeof data === 'string') {
    out.push(data);
    return out;
  }
  if (Array.isArray(data)) {
    for (const item of data) {
      if (typeof item === 'string') {
        out.push(item);
      } else if (item && typeof item === 'object') {
        if (item.mapping) out.push(...extractFromChatGPTMapping(item.mapping));
        else if (Array.isArray(item.chat_messages)) out.push(...extractFromClaudeMessages(item.chat_messages));
        else if (Array.isArray(item.messages)) out.push(...extractFromParsedJSON(item.messages));
        else if (item.role === 'user' || item.sender === 'human' || item.author?.role === 'user' || item.type === 'user') {
          const t = extractText(item.content ?? item.text ?? item.message?.content ?? item.message);
          if (t) out.push(t);
        }
      }
    }
    return out;
  }
  if (data && typeof data === 'object') {
    if (data.mapping) out.push(...extractFromChatGPTMapping(data.mapping));
    if (Array.isArray(data.chat_messages)) out.push(...extractFromClaudeMessages(data.chat_messages));
    if (Array.isArray(data.messages)) out.push(...extractFromParsedJSON(data.messages));
    if (Array.isArray(data.conversations)) out.push(...extractFromParsedJSON(data.conversations));
    if (!data.mapping && !data.chat_messages && !data.messages && !data.conversations) {
      if (data.role === 'user' || data.sender === 'human' || data.author?.role === 'user' || data.type === 'user') {
        const t = extractText(data.content ?? data.text ?? data.message?.content ?? data.message);
        if (t) out.push(t);
      }
    }
  }
  return out;
}

function extractFromJSONLLine(obj) {
  if (!obj || typeof obj !== 'object') return [];
  if (obj.isMeta) return [];
  if (obj.type === 'user' || obj.role === 'user' || obj.message?.role === 'user' || obj.sender === 'human') {
    const c = obj.message?.content ?? obj.content ?? obj.text ?? obj.message;
    if (Array.isArray(c) && c.some((b) => b?.type === 'tool_result')) return [];
    const t = extractText(c);
    return t ? [t] : [];
  }
  // Codex rollout format
  if (obj.type === 'event_msg' && obj.payload) {
    const p = obj.payload;
    if (p.type === 'item_completed' && p.item?.type === 'UserMessage') {
      const t = extractText(p.item.content);
      return t ? [t] : [];
    }
    if (p.type === 'user_message' && typeof p.message === 'string') return [p.message];
  }
  if (obj.type === 'response_item' && obj.payload?.type === 'message' && obj.payload?.role === 'user') {
    const t = extractText(obj.payload.content);
    if (t && !/AGENTS\.md/.test(t.slice(0, 200))) return [t];
  }
  return [];
}

function stripPlainLinePrefixes(line) {
  let s = line.trim();
  // Strip optional markdown quote/bullet, timestamp, and speaker label in common combinations
  for (let i = 0; i < 3; i++) {
    s = s
      .replace(/^(?:>\s*|-\s+)/, '')
      .replace(/^\[[^\]]{2,32}\]\s*/, '')
      .replace(/^(?:\d{4}[-/]\d{1,2}[-/]\d{1,2}[T\s]+)?\d{1,2}:\d{2}(?::\d{2})?\s*/, '')
      .replace(/^(?:User|Me|Human|我)\s*(?:\[[^\]]{2,32}\]\s*)?[:：]\s*/i, '')
      .trim();
  }
  return s;
}

function normalizeCandidate(text) {
  const raw = String(text ?? '').trim();
  if (!raw) return '';
  if (raw.includes(FP_MARK)) return '';
  if (isMetaBlock(raw)) return '';
  if (isGiantCodeDump(raw)) return '';
  const cleaned = scrub(raw).replace(/\s+/g, ' ').trim();
  if (!cleaned) return '';
  if (cleaned.includes(FP_MARK)) return '';
  if (cleaned.length > 400) return '';
  return cleaned;
}

export function parseImportedRants(rawText, { maxSamples = 60 } = {}) {
  const input = String(rawText ?? '').replace(/^\uFEFF/, '').trim();
  if (!input) return [];

  let candidates = [];
  let parsedAsStructured = false;

  if (input.startsWith('{') || input.startsWith('[')) {
    try {
      const json = JSON.parse(input);
      candidates = extractFromParsedJSON(json);
      parsedAsStructured = true;
    } catch {}
  }

  if (!parsedAsStructured) {
    const lines = input.split(/\r?\n/);
    const jsonObjs = [];
    let jsonLineCount = 0;
    for (const line of lines) {
      const t = line.trim();
      if (!t || (!t.startsWith('{') && !t.startsWith('['))) continue;
      try {
        const obj = JSON.parse(t);
        if (obj && typeof obj === 'object') {
          jsonLineCount++;
          jsonObjs.push(obj);
        }
      } catch {}
    }
    if (jsonLineCount > 0 && jsonLineCount >= Math.min(2, lines.filter((l) => l.trim()).length)) {
      for (const obj of jsonObjs) candidates.push(...extractFromJSONLLine(obj));
      parsedAsStructured = true;
    }
  }

  if (!parsedAsStructured) {
    // Plain text / Markdown: drop giant fenced blocks first, then split lines
    const withoutBigFences = input.replace(/```[\s\S]*?(?:```|$)/g, (m) => (m.length > 240 ? '\n' : m));
    for (const rawLine of withoutBigFences.split(/\r?\n/)) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;
      if (/^(?:Assistant|AI|Claude|ChatGPT|Codex|Bot|Model|System|助手|系统)\s*[:：]/i.test(trimmed)) continue;
      const stripped = stripPlainLinePrefixes(trimmed);
      if (stripped) candidates.push(stripped);
    }
  }

  const seen = new Set();
  const out = [];
  for (const c of candidates) {
    const cleaned = normalizeCandidate(c);
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
    if (out.length >= maxSamples) break;
  }
  return out;
}

// --- local transcript scan ---------------------------------------------------

function collectJsonlFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collectJsonlFiles(full, out);
    else if (e.isFile() && e.name.endsWith('.jsonl')) {
      try {
        const st = fs.statSync(full);
        out.push({ file: full, mtimeMs: st.mtimeMs });
      } catch {}
    }
  }
  return out;
}

export function scanLocalRantCandidates({ limit = 30 } = {}) {
  const files = [];
  for (const { dir, source } of [
    { dir: path.join(claudeDir(), 'projects'), source: 'claude-code' },
    { dir: path.join(codexDir(), 'sessions'), source: 'codex' },
  ]) {
    for (const f of collectJsonlFiles(dir)) {
      files.push({ ...f, source });
    }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const recentFiles = files.slice(0, 25);

  const seen = new Set();
  const out = [];
  for (const { file, source } of recentFiles) {
    const lines = readJSONLTail(file, 2 * 1024 * 1024);
    const parsed = source === 'claude-code' ? parseClaudeCode(lines) : parseCodex(lines);
    for (const item of parsed.items) {
      if (item.kind !== 'user' || !item.human || item.fromFuckPilot) continue;
      const raw = String(item.text || '').replace(/\s+/g, ' ').trim();
      if (raw.length < 6 || raw.length > 200) continue;
      if (raw.includes(FP_MARK) || isMetaBlock(raw)) continue;
      if (!SWEAR_CUE.test(raw) && !FRUSTRATION_CUE.test(raw)) continue;
      const cleaned = scrub(raw).replace(/\s+/g, ' ').trim();
      if (cleaned.length < 6 || cleaned.length > 200) continue;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ text: cleaned, source });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

// --- heuristic + LLM learning ------------------------------------------------

const LATIN_TOKEN_RE = /[A-Za-zÀ-ÿñÑüÜ¡¿][A-Za-zÀ-ÿñÑüÜ'¡¿-]*/g;

function extractCatchphrases(samples) {
  const counts = new Map();
  const addPhrase = (p, weight = 1) => {
    const s = p.replace(/^["'\s]+|["'\s]+$/g, '').trim();
    if (s.length < 2 || s.length > 36) return;
    const key = s.toLowerCase();
    counts.set(key, { text: counts.get(key)?.text || s, count: (counts.get(key)?.count || 0) + weight });
  };

  for (const sample of samples) {
    const lower = sample.toLowerCase();
    for (const op of KNOWN_OPENERS) {
      if (lower.includes(op)) addPhrase(op);
    }
    const lead = sample.split(/[，,。！？?!\n]/)[0]?.trim() || '';
    if (lead.length >= 2 && lead.length <= 32) addPhrase(lead);

    const tokens = sample.match(LATIN_TOKEN_RE) || [];
    for (const size of [2, 3]) {
      const seenInSample = new Set();
      for (let i = 0; i <= tokens.length - size; i++) {
        const gram = tokens.slice(i, i + size).join(' ');
        const key = gram.toLowerCase();
        if (gram.length < 4 || gram.length > 36 || seenInSample.has(key)) continue;
        seenInSample.add(key);
        addPhrase(gram);
      }
    }
  }

  return [...counts.values()]
    .filter((x) => x.count >= 2 || KNOWN_OPENERS.includes(x.text.toLowerCase()))
    .sort((a, b) => b.count - a.count || a.text.length - b.text.length)
    .map((x) => x.text)
    .slice(0, 10);
}

const VOICE_TEXT = {
  habitShort: { zh: '短句直给，一针见血不啰嗦', en: 'Short, direct sentences that cut straight to the point', es: 'Frases cortas y directas al grano, sin rodeos' },
  habitQuestion: { zh: '喜欢直接反问逼着给交代', en: 'Uses blunt questions to demand accountability', es: 'Suelta preguntas directas para exigir respuestas' },
  habitSwear: { zh: '急了直接带脏字，不绕弯子', en: 'Drops blunt profanity when ticked off', es: 'Suelta tacos sin filtro cuando se cabrea', 'es-419': 'Suelta groserías sin filtro cuando se enoja' },
  habitImperative: { zh: '直接下命令，不讲客套', en: 'Gives direct imperatives with zero pleasantries', es: 'Da órdenes directas sin rodeos ni cortesías' },
  habitDefault: { zh: '有啥说啥，直奔问题核心', en: 'Says it like it is and hits the core issue', es: 'Dice las cosas claras y va directo al problema' },
  avoidPolite: { zh: '客套话、道歉和客服腔', en: 'Pleasantries, apologies, and customer-service tone', es: 'Cortesías, disculpas y tono de atención al cliente' },
  avoidEssay: { zh: '长篇大论和排比句式', en: 'Long speeches and rhetorical triplets', es: 'Discursos largos y frases teatrales' },
  avoidSwear: { zh: '过度粗俗的脏话（本人平时不太爆粗）', en: 'Heavy profanity (rarely swears)', es: 'Insultos pesados (no suele soltar palabrotas)' },
  avoidFormal: { zh: '文绉绉的修辞和书面语', en: 'Stiff literary prose and formal phrasing', es: 'Lenguaje acartonado o demasiado formal' },
  toneImpatient: { zh: '短促、暴躁、不耐烦，看到糊弄就立刻开喷', en: 'Short, snappy, zero patience for excuses', es: 'Cortante, impaciente y directo al cuello ante cualquier excusa' },
  tonePatient: { zh: '克制但直白，忍无可忍时才点破要害', en: 'Restrained but blunt once patience runs out', es: 'Contenido pero directo cuando se agota la paciencia' },
  toneNormal: { zh: '直接、口语化、像真人打字吐槽', en: 'Direct, colloquial, sounds like a real dev typing', es: 'Directo, coloquial y natural, como un dev escribiendo' },
};

function resolveVoiceUiLocale(detectedLang, explicitLocale, config) {
  if (explicitLocale) return normalizeUiLocale(explicitLocale) || 'en';
  if (detectedLang === 'es') return resolveSpanish(config || {}, {}).variant;
  if (detectedLang === 'es-ES' || detectedLang === 'es-419') return detectedLang;
  if (detectedLang === 'en') return 'en';
  if (detectedLang && detectedLang.startsWith('zh')) return 'zh';
  return resolveUiLocale(config || {});
}

export function analyzeVoiceLocally(samples, { locale = null, config = {} } = {}) {
  const cleaned = cleanList(Array.isArray(samples) ? samples : [], 60, 240);
  const joined = cleaned.join('\n');
  const detected = detectLanguage(joined);
  const language = detected.lang === 'es'
    ? resolveSpanish(config, { text: joined }).variant
    : (detected.lang || 'zh-CN');
  const uiLoc = resolveVoiceUiLocale(detected.lang, locale, config);

  const count = cleaned.length || 1;
  const swearCount = cleaned.filter((s) => SWEAR_CUE.test(s)).length;
  const punctCount = cleaned.filter((s) => /[！!]{2,}|[？?][！!]|[！!][？?]/.test(s) || (s.match(/[！!？?]/g) || []).length >= 2).length;
  const shortCount = cleaned.filter((s) => s.length <= 24).length;
  const avgLen = cleaned.reduce((n, s) => n + s.length, 0) / count;

  const swearRate = swearCount / count;
  const punctRate = punctCount / count;
  const shortRate = shortCount / count;

  let patience = 'normal';
  if (swearRate >= 0.35 || (swearRate >= 0.2 && (avgLen <= 30 || punctRate >= 0.3)) || (shortRate >= 0.6 && punctRate >= 0.4)) {
    patience = 'impatient';
  } else if (swearRate === 0 && punctRate <= 0.15 && avgLen >= 32) {
    patience = 'patient';
  }

  const catchphrases = extractCatchphrases(cleaned);
  const habits = [];
  if (avgLen <= 35) habits.push(localize(VOICE_TEXT.habitShort, uiLoc));
  if (cleaned.some((s) => /[？?]/.test(s))) habits.push(localize(VOICE_TEXT.habitQuestion, uiLoc));
  if (swearRate > 0.2) habits.push(localize(VOICE_TEXT.habitSwear, uiLoc));
  if (cleaned.some((s) => /^(?:别|快|给|stop|just|don't|para|deja|corre|ejecuta|arregla)/i.test(s))) habits.push(localize(VOICE_TEXT.habitImperative, uiLoc));
  if (!habits.length) habits.push(localize(VOICE_TEXT.habitDefault, uiLoc));

  const avoid = [localize(VOICE_TEXT.avoidPolite, uiLoc), localize(VOICE_TEXT.avoidEssay, uiLoc)];
  if (swearRate === 0) avoid.push(localize(VOICE_TEXT.avoidSwear, uiLoc));
  else avoid.push(localize(VOICE_TEXT.avoidFormal, uiLoc));

  const tone =
    patience === 'impatient'
      ? localize(VOICE_TEXT.toneImpatient, uiLoc)
      : patience === 'patient'
        ? localize(VOICE_TEXT.tonePatient, uiLoc)
        : localize(VOICE_TEXT.toneNormal, uiLoc);

  const patienceLabel = localize(PATIENCE_PROFILES[patience], uiLoc);
  const summary = localize({
    zh: `共分析 ${cleaned.length} 条真实发言：脾气偏向「${patienceLabel}」，${tone}。`,
    en: `Analyzed ${cleaned.length} real rant(s): ${patienceLabel} — ${tone}.`,
    es: `Se analizaron ${cleaned.length} muestras reales: perfil "${patienceLabel}", ${tone}.`,
  }, uiLoc);

  return sanitizeVoiceProfile({
    patience,
    tone,
    summary,
    catchphrases,
    habits,
    avoid,
    samples: cleaned.slice(0, 10),
    language,
    sampleCount: cleaned.length,
    source: 'heuristic',
  });
}

function recordVoiceSent({ config, userPayload }) {
  try {
    const provider = providerInfo(config?.provider).label;
    const destination = config?.provider && config.provider !== 'deepseek' ? `${provider} API` : 'DeepSeek API';
    const head = [
      `# FuckPilot · the last thing sent to the ${destination}`,
      `# ${new Date().toLocaleString()} · ${config?.baseUrl || 'https://api.deepseek.com'} · model ${config?.model || 'deepseek-flash'} · voice-learn`,
      '# Only scrubbed user rant samples were sent.',
      '',
    ];
    writeFileAtomic(fpPaths().lastSent, `${head.join('\n')}\n${userPayload}\n`);
  } catch {}
}

export async function learnVoiceProfile({ samples, config = {}, apiKey = '', useLLM = true, fetchImpl } = {}) {
  const activeProvider = config.provider || 'deepseek';
  const providerCandidates = useLLM ? configuredProviderChain(
    { ...config, provider: activeProvider },
    (provider) => provider === activeProvider && apiKey ? apiKey : getProviderApiKey(provider).key,
  ) : [];
  const literals = providerCandidates.map((candidate) => candidate.apiKey).filter(Boolean);
  const rawList = Array.isArray(samples)
    ? samples.map((s) => (typeof s === 'string' ? s : s?.text ?? ''))
    : [];
  const seen = new Set();
  const cleaned = [];
  for (const raw of rawList) {
    const s = cleanStr(raw, 240, literals);
    if (!s || s.includes(FP_MARK) || isMetaBlock(s)) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(s);
  }
  if (!cleaned.length) {
    const err = new Error('No valid rant samples provided');
    err.code = 'voice_no_valid_samples';
    throw err;
  }

  const local = analyzeVoiceLocally(cleaned, { config });
  let merged = local;
  let usedLLM = false;

  if (providerCandidates.length) {
    const [primaryProvider, ...fallbackProviders] = providerCandidates;
    const forLLM = cleaned.slice(0, 40).map((s) => scrub(s));
    const system = [
      '你是语言风格分析师。用户给你一些他过去骂 AI 编程助手的真实原话（已脱敏）。',
      '总结他的说话方式，严格输出一个 JSON 对象，字段如下：',
      '{',
      '  "tone": "一句话概括他的整体语气和脾气（用用户样本相同的语言写）",',
      '  "patience": "impatient" 或 "normal" 或 "patient",',
      '  "catchphrases": ["最多10个高频口头禅或起手词，必须严格保留用户原话语言与方言用词"],',
      '  "habits": ["最多6条说话习惯"],',
      '  "avoid": ["最多6条他绝对不会用的说法或禁区"],',
      '  "summary": "一句话画像总结",',
      '  "best_samples": ["挑出最有代表性的最多10条原话，保持原语言原文"]',
      '}',
      '只输出 JSON，不要编造原话里没有的口头禅；提取的 catchphrases 和 best_samples 必须保留用户原话的语言（如西班牙语原词不要翻译成中文或英文）。',
    ].join('\n');
    const userPayload = forLLM.map((s, i) => `${i + 1}. ${s}`).join('\n');
    try {
      const res = await chatJSON({
        ...primaryProvider,
        fallbackProviders,
        budget: modelBudget(config),
        onRequest: (route) => recordVoiceSent({ config: route, userPayload }),
        system,
        user: userPayload,
        temperature: 0.4,
        maxTokens: 900,
        timeoutMs: config.requestTimeoutMs || 40000,
        retries: 0,
        fetchImpl,
      });
      const d = res.data || {};
      if (!d.tone && !VALID_PATIENCE.has(d.patience) && ![d.catchphrases, d.best_samples, d.habits].some(Array.isArray)) {
        throw new Error('Model returned no voice profile');
      }
      const llmCatch = cleanList(d.catchphrases, 10, 80);
      const llmHabits = cleanList(d.habits, 6, 120);
      const llmAvoid = cleanList(d.avoid, 6, 120);
      const llmSamples = cleanList(d.best_samples, 10, 240);
      merged = sanitizeVoiceProfile({
        patience: VALID_PATIENCE.has(d.patience) ? d.patience : local.patience,
        tone: cleanStr(d.tone, 200) || local.tone,
        summary: cleanStr(d.summary, 300) || local.summary,
        catchphrases: llmCatch.length ? llmCatch : local.catchphrases,
        habits: llmHabits.length ? llmHabits : local.habits,
        avoid: llmAvoid.length ? llmAvoid : local.avoid,
        samples: llmSamples.length ? llmSamples : local.samples,
        language: local.language,
        sampleCount: cleaned.length,
        source: 'llm',
      });
      usedLLM = true;
    } catch {
      merged = local;
      usedLLM = false;
    }
  }

  const profile = saveVoiceProfile(merged);
  return { profile, usedLLM };
}

function lengthStyleDescription(style) {
  if (style === 'long') return '不介意展开吐槽，允许长篇输出把问题骂透';
  if (style === 'medium') return '中等篇幅直切要害，一两句讲清火点';
  return '偏好短平快，一句话直接开骂，别拖泥带水';
}

export function formatTurnVoiceContext(profile, agentName = '') {
  if (!profile) return '';
  const evo = profile.evolution;
  if (!evo || evo.observedRants <= 0) return '';
  const lines = [];
  if (evo.lengthStats?.style) {
    lines.push(`- 偏好篇幅风格：${lengthStyleDescription(evo.lengthStats.style)}`);
  }
  const tol = agentName ? evo.agentTolerance?.[agentName] : null;
  if (tol && tol.turns >= 3) {
    lines.push(`- 对 ${agentName} 的当前耐受度：${PATIENCE_PROFILES[tol.patience]?.zh || tol.patience}（已观察 ${tol.turns} 轮，吐槽 ${tol.rants} 次${tol.abandons ? `，弃用 ${tol.abandons} 次` : ''}）`);
  }
  return lines.join('\n');
}

export function formatVoicePromptSection(profile, { agentName = '', includeTurnVolatile = true } = {}) {
  if (!profile) return '';
  const patience = includeTurnVolatile
    ? effectivePatienceForAgent(profile, agentName)
    : (VALID_PATIENCE.has(profile.patience) ? profile.patience : 'normal');
  const patienceLabel = PATIENCE_PROFILES[patience]?.zh || '普通';
  const lines = ['## 个人嘴替档案（优先于默认嘴法，模仿用户真实说话方式）'];
  if (profile.tone) lines.push(`- 整体口吻：${profile.tone}`);
  lines.push(`- 耐心度：${patienceLabel}`);
  if (profile.catchphrases?.length) lines.push(`- 常用起手/口头禅：${profile.catchphrases.join('、')}`);
  if (profile.habits?.length) lines.push(`- 说话习惯：${profile.habits.join('；')}`);
  if (profile.avoid?.length) lines.push(`- 绝对避免：${profile.avoid.join('；')}`);
  if (profile.samples?.length) {
    lines.push('- 真实原话参考（学语气与用词，不要生搬硬套原句）：');
    for (const s of profile.samples.slice(0, 8)) lines.push(`  - 「${s}」`);
  }

  const evo = profile.evolution;
  if (evo && evo.observedRants > 0) {
    const topSwears = Object.entries(evo.swears || {}).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([w]) => w);
    if (topSwears.length) lines.push(`- 进化学习到的常用狠词：${topSwears.join('、')}`);

    const topTriggers = Object.entries(evo.triggers || {})
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([k]) => TRIGGER_LABELS[k]?.zh || k);
    if (topTriggers.length) lines.push(`- 最容易踩雷破防的点：${topTriggers.join('、')}`);

    if (includeTurnVolatile) {
      lines.push(`- 偏好篇幅风格：${lengthStyleDescription(evo.lengthStats?.style)}`);

      const tol = agentName ? evo.agentTolerance?.[agentName] : null;
      if (tol && tol.turns >= 3) {
        lines.push(`- 对 ${agentName} 的当前耐受度：${PATIENCE_PROFILES[tol.patience]?.zh || tol.patience}（已观察 ${tol.turns} 轮，吐槽 ${tol.rants} 次${tol.abandons ? `，弃用 ${tol.abandons} 次` : ''}）`);
      }
    }

    if (evo.abandonment?.events > 0) {
      lines.push(`- 弃用临界点：平均忍耐 ${evo.abandonment.avgTurnsBeforeQuit} 轮就会彻底失去耐心直接放弃`);
    }

    if (!profile.samples?.length && evo.recentHighlights?.length) {
      lines.push('- 近期真实吐槽（学语气与脾气，不要照抄）：');
      for (const h of evo.recentHighlights.slice(0, 5)) lines.push(`  - 「${h}」`);
    }
  }

  return lines.join('\n');
}

// --- opt-in continuous personal voice evolution -------------------------------

const SWEAR_GLOBAL_RE = new RegExp(SWEAR_CUE.source, 'gi');

function clamp01(n) {
  return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0.5));
}

function bumpMap(map, key, delta = 1, maxKeys = 30) {
  if (!key) return map;
  const next = { ...map, [key]: (map[key] || 0) + delta };
  const entries = Object.entries(next).sort((a, b) => b[1] - a[1]).slice(0, maxKeys);
  return Object.fromEntries(entries);
}

function inferTriggers({ cleaned, isRant, isAbandon, previousCrimes = [], previousSignals = [] }) {
  const hits = new Set();
  if (isRant || isAbandon) {
    if (/测试|没跑|跳过|test|pruebas?/i.test(cleaned)) hits.add('skip_tests');
    if (/自己|手动|manual|t[uú] mismo/i.test(cleaned)) hits.add('manual_handoff');
    if (/骗|糊弄|假装|fake|falso|listo|mentira/i.test(cleaned)) hits.add('fake_done');
    if (/又来|几遍|repeat|again|otra vez|de nuevo/i.test(cleaned)) hits.add('repeat_loop');
    if (/借口|嘴硬|excuse|excusa|preexistente|alcance/i.test(cleaned)) hits.add('stubborn_excuse');
    if (/不动|光说|没改|no action|sin cambios|no hiciste/i.test(cleaned)) hits.add('no_action');
    if (/擅自|乱改|谁让你|sin permiso/i.test(cleaned)) hits.add('scope_creep');
    if (/磨蹭|好慢|半天|slow|lento|tardaste/i.test(cleaned)) hits.add('slow_waste');
  }
  for (const c of previousCrimes || []) {
    if (c === 'fake_done') hits.add('fake_done');
    else if (c === 'lazy' || c === 'perfunctory') hits.add('manual_handoff');
    else if (c === 'repeat') hits.add('repeat_loop');
    else if (c === 'scope_creep') hits.add('scope_creep');
    else if (c === 'stubborn' || c === 'refusal' || c === 'blame_shift' || c === 'sycophancy') hits.add('stubborn_excuse');
  }
  for (const s of previousSignals || []) {
    if (s === 'done_without_verification' || s === 'claimed_done_after_failure') hits.add('skip_tests');
    else if (s === 'pushes_work_to_user' || s === 'stubborn_manual_handoff') hits.add('manual_handoff');
    else if (s === 'claims_without_any_action' || s === 'stubborn_plan_without_action' || s === 'stubborn_flattery_stall') hits.add('no_action');
    else if (s === 'repeated_failure' || s === 'repeats_itself' || s === 'goes_in_circles' || s === 'repeats_previous_answer') hits.add('repeat_loop');
    else if (s === 'slow_turn' || s === 'excessive_actions') hits.add('slow_waste');
    else if (String(s).startsWith('stubborn_')) hits.add('stubborn_excuse');
  }
  return [...hits];
}

export function effectivePatienceForAgent(profile, agentName = '') {
  const tol = agentName ? profile?.evolution?.agentTolerance?.[agentName] : null;
  if (tol && tol.turns >= 3 && VALID_PATIENCE.has(tol.patience)) return tol.patience;
  return VALID_PATIENCE.has(profile?.patience) ? profile.patience : 'normal';
}

export function observeUserBehavior({
  prompt = '',
  adapter = '',
  agentName = '',
  previousCrimes = [],
  previousSignals = [],
  turnsInSession = 1,
  config = loadConfig(),
} = {}) {
  if (!config || config.voiceEvolution !== true) {
    return { observed: false, reason: 'disabled' };
  }
  const raw = String(prompt ?? '').trim();
  if (!raw || raw.includes(FP_MARK) || isMetaBlock(raw) || isGiantCodeDump(raw)) {
    return { observed: false, reason: 'filtered' };
  }
  const cleaned = scrub(raw).replace(/\s+/g, ' ').trim().slice(0, 400);
  if (!cleaned || cleaned.includes(FP_MARK)) {
    return { observed: false, reason: 'filtered' };
  }

  const isSwear = SWEAR_CUE.test(cleaned);
  const isFrustrated = FRUSTRATION_CUE.test(cleaned);
  const multiPunct = /[！!]{2,}|[？?][！!]|[！!][？?]/.test(cleaned) || (cleaned.match(/[！!？?]/g) || []).length >= 2;
  const isRant = isSwear || isFrustrated || multiPunct;
  const isAbandon = ABANDON_CUE.test(cleaned);

  const existing = loadVoiceProfile();
  const detectedLang = detectLanguage(cleaned).lang;
  const resolvedLang = detectedLang === 'es' ? resolveSpanish(config, { text: cleaned }).variant : (detectedLang || 'zh-CN');
  const base = existing || {
    patience: 'normal',
    tone: localize(VOICE_TEXT.toneNormal, resolveVoiceUiLocale(resolvedLang, null, config)),
    summary: '',
    catchphrases: [],
    habits: [],
    avoid: [
      localize(VOICE_TEXT.avoidPolite, resolveVoiceUiLocale(resolvedLang, null, config)),
      localize(VOICE_TEXT.avoidEssay, resolveVoiceUiLocale(resolvedLang, null, config)),
    ],
    samples: [],
    language: resolvedLang,
    sampleCount: 0,
    source: 'evolved',
    evolution: defaultEvolution(),
  };

  const evo = sanitizeEvolution(base.evolution);
  evo.observedPrompts += 1;
  if (isRant) evo.observedRants += 1;
  evo.lastObservedAt = Date.now();

  const swearMatches = cleaned.match(SWEAR_GLOBAL_RE) || [];
  for (const m of swearMatches) {
    const key = /^[A-Za-z\u00c0-\u024f]+$/.test(m) ? m.toLowerCase() : m;
    evo.swears = bumpMap(evo.swears, key, 1, 30);
  }

  const lower = cleaned.toLowerCase();
  for (const op of KNOWN_OPENERS) {
    if (lower.includes(op)) evo.catchphrases = bumpMap(evo.catchphrases, op, 1, 30);
  }
  if (isRant) {
    const lead = cleaned.split(/[，,。！？?!\n]/)[0]?.trim() || '';
    if (lead.length >= 2 && lead.length <= 32) {
      evo.catchphrases = bumpMap(evo.catchphrases, lead, 1, 30);
    }
  }

  const triggers = inferTriggers({ cleaned, isRant, isAbandon, previousCrimes, previousSignals });
  for (const t of triggers) {
    evo.triggers = bumpMap(evo.triggers, t, 1, 20);
  }

  if (isRant) {
    const len = cleaned.length;
    if (len <= 30) evo.lengthStats.shortCount += 1;
    else if (len <= 85) evo.lengthStats.mediumCount += 1;
    else evo.lengthStats.longCount += 1;
    evo.lengthStats.totalChars += len;
    const totalRantLenCount = evo.lengthStats.shortCount + evo.lengthStats.mediumCount + evo.lengthStats.longCount;
    evo.lengthStats.avgChars = totalRantLenCount > 0 ? Math.round(evo.lengthStats.totalChars / totalRantLenCount) : 0;
    evo.lengthStats.style = evo.lengthStats.avgChars <= 30 ? 'short' : evo.lengthStats.avgChars <= 85 ? 'medium' : 'long';
    evo.recentHighlights = cleanList([cleaned, ...evo.recentHighlights], 10, 200);
  }

  const agentKey = String(agentName || adapter || '').trim();
  if (agentKey) {
    const prev = evo.agentTolerance[agentKey] || { turns: 0, rants: 0, abandons: 0, score: 0.5, patience: 'normal' };
    const turns = prev.turns + 1;
    const rants = prev.rants + (isRant ? 1 : 0);
    const abandons = prev.abandons + (isAbandon ? 1 : 0);
    const score = Math.round(clamp01((turns - rants - 1.5 * abandons + 2) / (turns + 4)) * 1000) / 1000;
    const patience = score < 0.42 ? 'impatient' : score > 0.72 ? 'patient' : 'normal';
    evo.agentTolerance[agentKey] = { turns, rants, abandons, score, patience };
  }

  if (isAbandon) {
    evo.abandonment.events += 1;
    evo.abandonment.totalTurnsBeforeQuit += Math.max(1, Math.round(Number(turnsInSession) || 1));
    evo.abandonment.avgTurnsBeforeQuit = Math.round((evo.abandonment.totalTurnsBeforeQuit / evo.abandonment.events) * 10) / 10;
    evo.abandonment.cues = cleanList([...evo.abandonment.cues, cleaned.slice(0, 80)], 10, 80);
  }

  evo.stage = evo.observedRants >= 25 ? 3 : evo.observedRants >= 10 ? 2 : evo.observedRants >= 3 ? 1 : 0;

  const promoted = Object.entries(evo.catchphrases)
    .filter(([p, c]) => c >= 2 || KNOWN_OPENERS.includes(p.toLowerCase()))
    .sort((a, b) => b[1] - a[1])
    .map(([p]) => p);
  const catchphrases = cleanList([...promoted, ...(base.catchphrases || [])], 10, 80);

  let patience = base.patience;
  let tone = base.tone;
  let summary = base.summary;
  if (base.source === 'evolved') {
    const uiLoc = resolveVoiceUiLocale(base.language || detectLanguage(cleaned).lang, null, config);
    const overallScore = clamp01((evo.observedPrompts - evo.observedRants - 1.5 * evo.abandonment.events + 2) / (evo.observedPrompts + 4));
    patience = overallScore < 0.42 ? 'impatient' : overallScore > 0.72 ? 'patient' : 'normal';
    tone = patience === 'impatient'
      ? localize(VOICE_TEXT.toneImpatient, uiLoc)
      : patience === 'patient'
        ? localize(VOICE_TEXT.tonePatient, uiLoc)
        : localize(VOICE_TEXT.toneNormal, uiLoc);
    const pLabel = localize(PATIENCE_PROFILES[patience], uiLoc);
    summary = localize({
      zh: `已持续观察 ${evo.observedPrompts} 条发言（吐槽 ${evo.observedRants} 次，进化阶段 Lv.${evo.stage}）：整体偏向「${pLabel}」。`,
      en: `Observed ${evo.observedPrompts} prompt(s) (${evo.observedRants} rant(s), Lv.${evo.stage}): overall "${pLabel}".`,
      es: `Observados ${evo.observedPrompts} mensajes (${evo.observedRants} quejas, nivel ${evo.stage}): perfil "${pLabel}".`,
    }, uiLoc);
  }

  const saved = saveVoiceProfile({
    ...base,
    patience,
    tone,
    summary,
    catchphrases,
    evolution: evo,
  });

  return { observed: true, isRant, isAbandon, profile: saved };
}

export function resetVoiceEvolution() {
  const existing = loadVoiceProfile();
  if (!existing) return { reset: false, deleted: false };
  if (existing.source === 'evolved' && (!existing.samples || existing.samples.length === 0)) {
    const { deleted } = deleteVoiceProfile();
    return { reset: true, deleted };
  }
  const saved = saveVoiceProfile({
    ...existing,
    evolution: defaultEvolution(),
  });
  return { reset: true, deleted: false, profile: saved };
}
