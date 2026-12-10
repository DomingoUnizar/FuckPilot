// Personal voice ("嘴替") profile: opt-in import/scan of past AI rants, local heuristic + optional
// DeepSeek analysis, strict scrubbing before any LLM call or persistence, and prompt formatting.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths, claudeDir, codexDir } from './paths.mjs';
import { scrub } from './privacy.mjs';
import { detectLanguage } from './lang.mjs';
import { chatJSON } from './deepseek.mjs';
import { PATIENCE_PROFILES } from './anger.mjs';
import { readJSON, writeJSONAtomic, writeFileAtomic } from './util.mjs';
import { FP_MARK, readJSONLTail, parseClaudeCode, parseCodex } from './transcripts.mjs';

const VALID_PATIENCE = new Set(['impatient', 'normal', 'patient']);

const SWEAR_CUE =
  /操(?![作控心练場场纵縱守劳勞盘盤])|肏|卧槽|臥槽|我靠|他妈|他媽|他娘|妈的|媽的|特么|tmd|尼玛|去你|傻逼|傻[bB比屄]|煞笔|沙比|(?<![a-z])sb(?![a-z])|蠢|废物|廢物|狗东西|狗東西|狗屁|狗日|放屁|滚(?!动)|滾(?!動)|垃圾(?!回收)|屎|智障|扯淡|混蛋|王八|白痴|白癡|饭桶|飯桶|瞎了|瞎眼|扑街|撲街|仆街|屌|撚|閪|戇鳩|收皮|廢柴|靠北|北七|機掰|雞掰|幹(?![嘛活部])|(?<![a-z])on9(?![a-z])|fuck|shit|damn|bullshit|crap|idiot|moron|wtf|stupid|dumbass|asshole|goddamn|bastard|piss/i;

const FRUSTRATION_CUE =
  /到底|怎么还|没跑|又来|搞什么|别废话|快点|干嘛|糊弄|瞎改|傻|蠢|烦死|别动|凭什么|wtf|why didn't|still didn't|stop |don't touch|again\?/i;

const KNOWN_OPENERS = [
  '到底', '怎么还', '你他妈', '他妈的', '我操', '卧槽', '别废话', '搞什么', '又来',
  '能不能', '快点', '凭什么', '糊弄', '瞎改', '别动', '烦死', '谁让你', '怎么又',
  'wtf', 'why didn\'t', 'still didn\'t', 'come on', 'stop', 'don\'t touch', 'what the fuck',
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

function sanitizeVoiceProfile(raw, { touchUpdated = false } = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const hasKnownField = ['patience', 'tone', 'summary', 'catchphrases', 'habits', 'avoid', 'samples', 'updatedAt']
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
  const source = raw.source === 'llm' ? 'llm' : raw.source === 'manual' ? 'manual' : 'heuristic';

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

function extractCatchphrases(samples) {
  const counts = new Map();
  const addPhrase = (p) => {
    const s = p.trim();
    if (s.length < 2 || s.length > 24) return;
    const key = s.toLowerCase();
    counts.set(key, { text: s, count: (counts.get(key)?.count || 0) + 1 });
  };

  for (const sample of samples) {
    const lower = sample.toLowerCase();
    for (const op of KNOWN_OPENERS) {
      if (lower.includes(op)) addPhrase(op);
    }
    const lead = sample.split(/[，,。！？?!\n]/)[0]?.trim() || '';
    if (lead.length >= 2 && lead.length <= 16) addPhrase(lead);
  }

  return [...counts.values()]
    .filter((x) => x.count >= 2 || KNOWN_OPENERS.includes(x.text.toLowerCase()))
    .sort((a, b) => b.count - a.count || a.text.length - b.text.length)
    .map((x) => x.text)
    .slice(0, 10);
}

export function analyzeVoiceLocally(samples) {
  const cleaned = cleanList(Array.isArray(samples) ? samples : [], 60, 240);
  const joined = cleaned.join('\n');
  const detected = detectLanguage(joined);
  const language = detected.lang || 'zh-CN';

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
  if (avgLen <= 35) habits.push('短句直给，一针见血不啰嗦');
  if (cleaned.some((s) => /[？?]/.test(s))) habits.push('喜欢直接反问逼着给交代');
  if (swearRate > 0.2) habits.push('急了直接带脏字，不绕弯子');
  if (cleaned.some((s) => /^(?:别|快|给|stop|just|don't)/i.test(s))) habits.push('直接下命令，不讲客套');
  if (!habits.length) habits.push('有啥说啥，直奔问题核心');

  const avoid = ['客套话、道歉和客服腔', '长篇大论和排比句式'];
  if (swearRate === 0) avoid.push('过度粗俗的脏话（本人平时不太爆粗）');
  else avoid.push('文绉绉的修辞和书面语');

  const tone =
    patience === 'impatient'
      ? '短促、暴躁、不耐烦，看到糊弄就立刻开喷'
      : patience === 'patient'
        ? '克制但直白，忍无可忍时才点破要害'
        : '直接、口语化、像真人打字吐槽';

  const summary = `共分析 ${cleaned.length} 条真实发言：脾气偏向「${PATIENCE_PROFILES[patience].zh}」，${tone}。`;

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
    const head = [
      '# FuckPilot · the last thing sent to the DeepSeek API',
      `# ${new Date().toLocaleString()} · ${config?.baseUrl || 'https://api.deepseek.com'} · model ${config?.model || 'deepseek-flash'} · voice-learn`,
      '# Only scrubbed user rant samples were sent.',
      '',
    ];
    writeFileAtomic(fpPaths().lastSent, `${head.join('\n')}\n${userPayload}\n`);
  } catch {}
}

export async function learnVoiceProfile({ samples, config = {}, apiKey = '', useLLM = true, fetchImpl } = {}) {
  const rawList = Array.isArray(samples)
    ? samples.map((s) => (typeof s === 'string' ? s : s?.text ?? ''))
    : [];
  const seen = new Set();
  const cleaned = [];
  for (const raw of rawList) {
    const s = cleanStr(raw, 240);
    if (!s || s.includes(FP_MARK) || isMetaBlock(s)) continue;
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(s);
  }
  if (!cleaned.length) {
    throw new Error('No valid rant samples provided');
  }

  const local = analyzeVoiceLocally(cleaned);
  let merged = local;
  let usedLLM = false;

  if (useLLM && apiKey) {
    const forLLM = cleaned.slice(0, 40).map((s) => scrub(s));
    const system = [
      '你是语言风格分析师。用户给你一些他过去骂 AI 编程助手的真实原话（已脱敏）。',
      '总结他的说话方式，严格输出一个 JSON 对象，字段如下：',
      '{',
      '  "tone": "一句话概括他的整体语气和脾气",',
      '  "patience": "impatient" 或 "normal" 或 "patient",',
      '  "catchphrases": ["最多10个高频口头禅或起手词"],',
      '  "habits": ["最多6条说话习惯"],',
      '  "avoid": ["最多6条他绝对不会用的说法或禁区"],',
      '  "summary": "一句话画像总结",',
      '  "best_samples": ["挑出最有代表性的最多10条原话"]',
      '}',
      '只输出 JSON，不要编造原话里没有的口头禅。',
    ].join('\n');
    const userPayload = forLLM.map((s, i) => `${i + 1}. ${s}`).join('\n');
    recordVoiceSent({ config, userPayload });
    try {
      const res = await chatJSON({
        apiKey,
        baseUrl: config.baseUrl || 'https://api.deepseek.com',
        model: config.model || 'deepseek-flash',
        system,
        user: userPayload,
        temperature: 0.4,
        maxTokens: 900,
        timeoutMs: config.requestTimeoutMs || 40000,
        retries: 0,
        fetchImpl,
      });
      const d = res.data || {};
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

export function formatVoicePromptSection(profile) {
  if (!profile) return '';
  const patienceLabel = PATIENCE_PROFILES[profile.patience]?.zh || '普通';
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
  return lines.join('\n');
}
