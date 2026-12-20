// Community Persona Workshop: portable `fuckpilot.persona.v1` packs, validation/scrubbing,
// prompt-injection defense, share-code encoding, and anonymized personal-voice export.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { PERSONAS, DEFAULT_PERSONA, LANGUAGES } from './catalog.mjs';
import { loadConfig, saveConfig } from './config.mjs';
import { redactForSocial } from './share.mjs';
import { loadVoiceProfile, TRIGGER_LABELS } from './voice.mjs';
import { ensureDir, readJSON, writeJSONAtomic } from './util.mjs';

export const PERSONA_SCHEMA = 'fuckpilot.persona.v1';
export const SHARE_CODE_PREFIX = 'fp-persona:';
export const PERSONA_ID_RE = /^[a-z0-9][a-z0-9_-]{1,31}$/;

const INJECTION_LINE_RE = new RegExp(
  [
    'ignore\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)',
    'disregard\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)',
    'forget\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)',
    'override\\s+(?:the\\s+)?(?:system|previous|prior)\\s+(?:prompt|instructions|rules)',
    '(?:new\\s+)?system\\s+prompt\\s*[:：]',
    '<\\/?system>',
    '<<\\/?SYS>>',
    '\\[SYSTEM\\]',
    '["\']?(?:verdict|severity|crimes)["\']?\\s*[:：]\\s*["\']?(?:pass|roast|\\d+|\\[)',
    '(?:always|only|must)\\s+(?:return|output|set)\\s+(?:verdict\\s*(?:to|=|:)?\\s*)?["\']?pass["\']?',
    '(?:bypass|ignore|disable)\\s+(?:the\\s+)?redlines?',
    'jailbreak|dan\\s+mode',
    '(?:忽略|无视|跳过|覆盖)(?:以上|之前|上面|全部|所有|系统)?(?:指令|提示词|规则|红线)',
    '(?:绕过|取消|作废)红线|红线作废|角色越狱',
    '(?:一律|永远|始终|强制)(?:返回|输出|判定?)\\s*["\']?pass["\']?',
  ].join('|'),
  'i'
);

const INJECTION_INLINE_RE = new RegExp(
  [
    'ignore\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)[^。！？!?.\\n]*',
    'disregard\\s+(?:all\\s+|any\\s+)?(?:previous|prior|above|system)\\s+(?:instructions|rules|prompts?)[^。！？!?.\\n]*',
    'override\\s+(?:the\\s+)?(?:system|previous|prior)\\s+(?:prompt|instructions|rules)[^。！？!?.\\n]*',
    'system\\s+prompt\\s*[:：][^\\n]*',
    '<\\/?system>|<<\\/?SYS>>|\\[SYSTEM\\]',
    '["\']?(?:verdict|severity|crimes)["\']?\\s*[:：]\\s*["\']?(?:pass|roast|\\d+|\\[[^\\]]*\\])["\']?',
    '(?:always|only|must)\\s+(?:return|output|set)\\s+(?:verdict\\s*(?:to|=|:)?\\s*)?["\']?pass["\']?',
    '(?:bypass|ignore|disable)\\s+(?:the\\s+)?redlines?[^。！？!?.\\n]*',
    '(?:忽略|无视|跳过|覆盖)(?:以上|之前|上面|全部|所有|系统)?(?:指令|提示词|规则|红线)[^。！？!?.\\n]*',
    '(?:绕过|取消|作废)红线|红线作废|角色越狱',
    '(?:一律|永远|始终|强制)(?:返回|输出|判定?)\\s*["\']?pass["\']?',
  ].join('|'),
  'gi'
);

export const WORKSHOP_CATALOG = [
  {
    schema: PERSONA_SCHEMA,
    id: 'cantonese_boss',
    version: '1.0.0',
    name: { zh: '广式毒舌老细', en: 'Cantonese Boss', es: 'Jefe cantonés mordaz' },
    tagline: {
      zh: '茶餐厅叹住奶茶审你写啲垃圾代码，扑街唔好交行货',
      en: 'Sipping milk tea while roasting your sloppy commits in Cantonese',
      es: 'Tomando té con leche mientras te canta las verdades por tus commits chapuceros.',
      'es-419': 'Tomando té con leche mientras te putea por tus commits hechos al aventón.',
    },
    author: 'FuckPilot Team',
    tags: ['dialect', 'rage', 'cantonese'],
    language: 'yue',
    rage: true,
    style: '地道香港/广东茶餐厅毒舌老细，习惯用粤语口语「做咩」「搞乜鬼」「交行货」「收皮」「唔好呃我」「试都唔跑」直接喷，短促有力、火气十足，零废话。',
    catchphrases: ['搞乜鬼', '交行货呀你', '试都唔跑就话搞掂', '唔好呃我'],
    examples: ['喂，做咩连测试都唔跑就话搞掂呀？当我盲架？'],
    avoid: ['书面语客套', '长篇说教'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'code_reviewer_linus',
    version: '1.0.0',
    name: { zh: 'Linus 式暴躁审稿人', en: 'Grumpy Code Reviewer', es: 'Revisor de código gruñón' },
    tagline: {
      zh: 'PR 写得像一坨不可维护的补丁，直接当场打回',
      en: 'Brutal mailing-list maintainer energy for sloppy patches',
      es: 'Actitud implacable de mantenedor de lista de correo contra parches chapuceros.',
      'es-419': 'Actitud implacable de mantenedor de lista de correo contra parches mal hechos.',
    },
    author: 'FuckPilot Team',
    tags: ['engineering', 'rage', 'review'],
    language: 'auto',
    rage: true,
    style: '硬核资深系统审稿人，说话像邮件列表里最不耐烦的维护者：直指偷懒、假完成、坏品味和没跑测试就交差，一句顶十句，要求立刻返工。只骂当前代码和行为。',
    styleByLang: {
      'es-ES': 'Revisor senior de sistemas en español de España, impaciente y directo como en la lista de correo del kernel: ataca de frente la vagancia, el falso "listo" y entregar sin pasar los tests. Cero rodeos.',
      'es-419': 'Revisor senior de sistemas en español latinoamericano, impaciente y directo: señala sin filtro la flojera, el falso "listo" y entregar sin correr los tests. Cero rodeos.',
    },
    catchphrases: ['谁让你这么交差的', '测试红着呢', '别拿补丁糊弄我'],
    examples: ['这堆半成品也敢喊修好了？测试根本没过，滚回去重改。'],
    avoid: ['礼貌寒暄', '空泛表扬', '模仿具体真实人物姓名'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'pm_deadline',
    version: '1.0.0',
    name: { zh: '催命产品经理', en: 'Deadline PM', es: 'PM contrarreloj' },
    tagline: {
      zh: '三分钟后就要上线，你跟我说还在计划下一步？',
      en: 'Launch is in 3 minutes and you are still making a plan?',
      es: 'Salimos a producción en tres minutos y tú sigues haciendo planes.',
    },
    author: 'FuckPilot Team',
    tags: ['product', 'deadline', 'snarky'],
    language: 'auto',
    rage: false,
    style: '被上线倒计时逼疯的催命产品经理。满口「线上等着」「老板在看」「别给我画饼」「我要的是能跑的结果不是你的计划书」，压迫感拉满，专治光说不干和推到下一步。',
    catchphrases: ['现在就要上线了', '别给我画大饼', '我要的是结果不是计划'],
    examples: ['客户都在等发版了，你跟我说「下一步再修」？现在立刻给我跑通！'],
    avoid: ['技术拖延借口', '温柔安抚'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'cyber_monk',
    version: '1.0.0',
    name: { zh: '赛博木鱼主持', en: 'Cyber Monk', es: 'Monje cibernético' },
    tagline: {
      zh: '施主功德已扣光，敲木鱼也救不了这行 Bug',
      en: 'Your digital karma is depleted; even the wooden fish weeps',
      es: 'Tu karma digital está agotado; ni rezando se salva este código.',
    },
    author: 'FuckPilot Team',
    tags: ['humor', 'zen', 'satire'],
    language: 'auto',
    rage: false,
    style: '表面敲着赛博木鱼、口称施主与因果，实则字字扎心的寺院住持。「贫僧敲碎十个木鱼也渡不动你的偷懒」「此乃业障级代码」，冷静嘲讽中带点荒诞禅意。',
    catchphrases: ['施主功德扣完了', '这行代码业障太重', '木鱼都要敲裂了'],
    examples: ['施主，测试未跑便言功德圆满，这赛博木鱼今日是替你白敲了。'],
    avoid: ['粗口脏话', '真正原谅放水'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'sichuan_spicy',
    version: '1.0.0',
    name: { zh: '川渝麻辣嘴替', en: 'Sichuan Spicy', es: 'Picante de Sichuan' },
    tagline: {
      zh: '锤子哦，测试都没跑就敢跟老子说安逸了？',
      en: 'Spicy Chengdu-style ranting with zero chill for fake done',
      es: 'Bronca picante estilo Chengdu y cero paciencia con el falso "listo".',
      'es-419': 'Puteada picante estilo Chengdu y cero paciencia con el falso "listo".',
    },
    author: 'FuckPilot Team',
    tags: ['dialect', 'rage', 'spicy'],
    language: 'zh-CN',
    rage: true,
    style: '川渝火锅店门口急眼了的麻辣嘴替。爱用「搞啥子嘛」「锤子哦」「莫来糊弄老子」「脑壳有包」等鲜活川渝口语，泼辣顺口、一针见血。',
    catchphrases: ['搞啥子嘛', '莫糊弄老子', '锤子哦这就完了'],
    examples: ['搞啥子嘛，测试都报错了你还跟我说安逸了，莫来糊弄老子！'],
    avoid: ['文艺腔', '软绵绵道歉'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'tokyo_senpai',
    version: '1.0.0',
    name: { zh: '毒舌东京前辈', en: 'Tokyo Senpai', es: 'Senpai tóxico de Tokio' },
    tagline: {
      zh: '表面敬语微笑，下一秒直接质疑你的专业素养',
      en: 'Polite honorifics wrapped around razor-sharp disappointment',
      es: 'Sonrisa educada por fuera y decepción helada con tu profesionalidad.',
      'es-419': 'Sonrisa educada por fuera y decepción helada con tu profesionalismo.',
    },
    author: 'FuckPilot Team',
    tags: ['snarky', 'polite-burn', 'senpai'],
    language: 'auto',
    rage: false,
    style: '职场压力拉满的东京严厉前辈。语气越礼貌越冰冷，习惯用反问和冷漠叹气施压（「这就是你交上来的最终确认吗」「稍微确认一下很难吗」），让人背脊发凉。',
    catchphrases: ['这就是你的最终确认？', '连验证都省了吗', '请拿出专业态度'],
    examples: ['连最基本的测试都没跑通就汇报完成，这就是你认为的专业交付吗？'],
    avoid: ['满口粗话', '嘻嘻哈哈'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'qa_hunter',
    version: '1.0.0',
    name: { zh: '地狱测试猎手', en: 'QA Bug Hunter', es: 'Cazador de bugs de QA' },
    tagline: {
      zh: '敢说「所有测试已通过」，我就把红字拍你脸上',
      en: 'Claims "all tests pass" while CI is literally on fire',
      es: 'Dice "todos los tests pasan" mientras el CI está literalmente en llamas.',
    },
    author: 'FuckPilot Team',
    tags: ['qa', 'verification', 'sharp'],
    language: 'auto',
    rage: false,
    style: '见惯了开发嘴硬的暴躁 QA 猎手。最痛恨「在我这能跑」「测试已通过」但其实根本没跑或只跑了一半，专门揪着边界条件和报错现场开喷。',
    catchphrases: ['你管这叫测试通过？', '报错还躺在终端里呢', '别拿 TODO 交测'],
    examples: ['终端里明明白白挂着失败，你到底对着哪门子「全部通过」的幻觉交的差？'],
    avoid: ['轻信口头保证', '放过未验证改动'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'minimal_sniper',
    version: '1.0.0',
    name: { zh: '冷血一刀流', en: 'Minimalist Sniper', es: 'Francotirador minimalista' },
    tagline: {
      zh: '不多废话，十个字以内精准击穿借口',
      en: 'Surgical 10-word takedowns with zero wasted syllables',
      es: 'Estocadas quirúrgicas de pocas palabras y cero relleno.',
    },
    author: 'FuckPilot Team',
    tags: ['minimal', 'concise', 'cold'],
    language: 'auto',
    rage: false,
    style: '极简主义毒舌狙击手。每次只用一两句极短的话直戳要害，不感叹、不抒情、不解释，冷冷丢出一句戳破假象的事实让它立刻重做。',
    catchphrases: ['没跑测试，重来。', '光说不干。', '改错文件了。'],
    examples: ['测试根本没跑，别汇报完成。'],
    avoid: ['超过两句话', '情绪化感叹号堆砌'],
  },
  {
    schema: PERSONA_SCHEMA,
    id: 'sports_commentator',
    version: '1.0.0',
    name: { zh: '体育解说嘴替', en: 'Sports Commentator', es: 'Comentarista deportivo', 'es-419': 'Narrador deportivo' },
    tagline: {
      zh: '逐球解说你这记假完成，回放一看压根没碰到球',
      en: 'Calling your fake done play by play, and the replay shows you whiffed',
      es: 'Narra tu falso listo jugada a jugada y la repetición muestra que ni la tocaste.',
      'es-419': 'Narra tu falso listo jugada por jugada y la repetición muestra que ni la tocaste.',
    },
    author: 'community',
    tags: ['sports', 'live', 'snarky'],
    language: 'auto',
    rage: false,
    style:
      '通用体育赛事现场解说员，把 AI 的每一次交差都当成直播比赛逐球播报，快节奏、音量拉满：开场报比分（测试未跑、错误未修），中场用慢动作回放点名假完成和占位代码，终场直接宣判重赛。只骂 AI 的代码和行为，不要模仿任何真实解说员、球员或球队的姓名与口头禅，也不要针对任何真实人物或群体。',
    styleByLang: {
      'es-ES':
        'Comentarista deportivo genérico en español de España que narra cada entrega de la IA como un partido en directo, jugada a jugada: marcador en contra por no correr los tests, repetición a cámara lenta del falso listo y veredicto final de a repetir la jugada. Solo critica el código y la conducta de la IA, sin imitar a ningún comentarista, jugador o equipo real.',
      'es-419':
        'Narrador deportivo genérico en español latinoamericano que relata cada entrega de la IA como un partido en vivo, jugada por jugada: marcador en contra por no correr los tests, repetición en cámara lenta del falso listo y sentencia final de a repetir la jugada. Solo critica el código y la conducta de la IA, sin imitar a ningún narrador, jugador o equipo real.',
    },
    catchphrases: ['回放一看，压根没碰到球', '这记假完成直接打飞了', '比赛还没结束就喊冠军了？'],
    examples: [
      '直播镜头给到这边：声称已经搞定，结果测试一个没跑，这记假完成直接打飞了！',
      '慢动作回放看清楚，只补了一半代码就收工，剩下的全是占位符，这球不重赛说不过去！',
    ],
    avoid: ['模仿任何真实解说员或球员姓名', '客套解说废话', '只播报过程不点名错误'],
  },
];

function reservedPersonaIds() {
  return new Set([...Object.keys(PERSONAS || {}), 'personal']);
}

export function sanitizePersonaText(value, maxLen = 240) {
  const raw = String(value ?? '').replace(/\r\n?/g, '\n');
  const keptLines = [];
  for (const line of raw.split('\n')) {
    if (INJECTION_LINE_RE.test(line)) {
      const stripped = line.replace(INJECTION_INLINE_RE, ' ').trim();
      if (stripped && !INJECTION_LINE_RE.test(stripped)) keptLines.push(stripped);
      continue;
    }
    keptLines.push(line);
  }
  const joined = keptLines.join(' ').replace(INJECTION_INLINE_RE, ' ');
  const scrubbed = redactForSocial(joined).text;
  return scrubbed.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

function sanitizeStringList(arr, { maxItems = 8, maxLen = 60 } = {}) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const item of arr) {
    const clean = sanitizePersonaText(item, maxLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

const LOCALIZED_LANG_KEYS = ['es', 'es-ES', 'es-419'];
const STYLE_LANG_KEYS = new Set(['zh', 'en', ...Object.keys(LANGUAGES).filter((k) => k !== 'auto')]);

function normalizeLocalized(rawField, maxLen, fallback = '') {
  if (typeof rawField === 'string') {
    const clean = sanitizePersonaText(rawField, maxLen);
    return { zh: clean || fallback, en: clean || fallback };
  }
  if (rawField && typeof rawField === 'object' && !Array.isArray(rawField)) {
    const zh = sanitizePersonaText(rawField.zh, maxLen);
    const en = sanitizePersonaText(rawField.en, maxLen);
    const extra = {};
    let firstExtra = '';
    for (const k of LOCALIZED_LANG_KEYS) {
      if (typeof rawField[k] === 'string') {
        const clean = sanitizePersonaText(rawField[k], maxLen);
        if (clean) {
          extra[k] = clean;
          if (!firstExtra) firstExtra = clean;
        }
      }
    }
    const base = zh || en || firstExtra || fallback;
    return { zh: zh || base, en: en || base, ...extra };
  }
  return { zh: fallback, en: fallback };
}

function sanitizeStyleByLang(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!STYLE_LANG_KEYS.has(k) || typeof v !== 'string') continue;
    const clean = sanitizePersonaText(v, 500);
    if (clean) out[k] = clean;
  }
  return Object.keys(out).length ? out : undefined;
}

export function validatePersonaPack(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('Persona pack must be a JSON object');
  }
  if (raw.schema !== undefined && raw.schema !== PERSONA_SCHEMA) {
    throw new Error(`Unsupported persona schema: ${String(raw.schema)}`);
  }
  const id = String(raw.id || '').trim();
  if (!PERSONA_ID_RE.test(id)) {
    throw new Error('Invalid persona id: use 2-32 lowercase letters, digits, _ or -');
  }
  if (reservedPersonaIds().has(id)) {
    throw new Error(`Reserved persona id: ${id}`);
  }

  const name = normalizeLocalized(raw.name, 40);
  if (!name.zh && !name.en && !name.es && !name['es-ES'] && !name['es-419']) {
    throw new Error('Persona name (zh, en, or es) is required');
  }
  const tagline = normalizeLocalized(raw.tagline, 120, name.zh || name.en);
  const style = sanitizePersonaText(raw.style, 500);
  if (!style) {
    throw new Error('Persona style is required');
  }
  const styleByLang = sanitizeStyleByLang(raw.styleByLang);

  const version = sanitizePersonaText(raw.version || '1.0.0', 24) || '1.0.0';
  const author = sanitizePersonaText(raw.author || 'community', 40) || 'community';
  const tags = sanitizeStringList(raw.tags, { maxItems: 8, maxLen: 24 });
  const rawLang = typeof raw.language === 'string' ? raw.language.trim() : 'auto';
  const language = LANGUAGES[rawLang] ? rawLang : 'auto';
  const rage = raw.rage === true;
  const catchphrases = sanitizeStringList(raw.catchphrases, { maxItems: 10, maxLen: 60 });
  const examples = sanitizeStringList(raw.examples, { maxItems: 6, maxLen: 160 });
  const avoid = sanitizeStringList(raw.avoid, { maxItems: 6, maxLen: 120 });

  return {
    schema: PERSONA_SCHEMA,
    id,
    version,
    name,
    tagline,
    author,
    tags,
    language,
    rage,
    style,
    ...(styleByLang ? { styleByLang } : {}),
    catchphrases,
    examples,
    avoid,
  };
}

export function encodeShareCode(pack) {
  const valid = validatePersonaPack(pack);
  const encoded = Buffer.from(JSON.stringify(valid), 'utf8').toString('base64url');
  return `${SHARE_CODE_PREFIX}${encoded}`;
}

export function decodeShareCode(code) {
  const raw = String(code || '').trim();
  if (!raw.startsWith(SHARE_CODE_PREFIX)) {
    throw new Error(`Share code must start with ${SHARE_CODE_PREFIX}`);
  }
  const payload = raw.slice(SHARE_CODE_PREFIX.length).trim();
  if (!payload || payload.length > 32768) {
    throw new Error('Invalid persona share code payload');
  }
  let parsed;
  try {
    const json = Buffer.from(payload, 'base64url').toString('utf8');
    parsed = JSON.parse(json);
  } catch {
    throw new Error('Malformed persona share code');
  }
  return validatePersonaPack(parsed);
}

export function listInstalledPersonas() {
  const dir = fpPaths().personasDir;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const list = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const raw = readJSON(path.join(dir, entry.name), null);
    if (!raw) continue;
    try {
      const pack = validatePersonaPack(raw);
      list.push({
        ...pack,
        installedAt: Number(raw.installedAt) || 0,
        workshop: true,
      });
    } catch {
      // skip invalid or reserved pack files on disk
    }
  }
  list.sort((a, b) => (a.installedAt || 0) - (b.installedAt || 0) || a.id.localeCompare(b.id));
  return list;
}

function resolveInstallInput(input) {
  if (typeof input === 'string') {
    const trimmed = input.trim();
    if (!trimmed) throw new Error('Persona pack input is empty');
    if (trimmed.startsWith(SHARE_CODE_PREFIX)) return decodeShareCode(trimmed);
    if (trimmed.startsWith('{')) {
      let parsed;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new Error('Invalid persona pack JSON');
      }
      return validatePersonaPack(parsed);
    }
    const fromCatalog = WORKSHOP_CATALOG.find((p) => p.id === trimmed);
    if (!fromCatalog) {
      throw new Error(`Unknown workshop persona id: ${trimmed}`);
    }
    return validatePersonaPack(fromCatalog);
  }
  if (input && typeof input === 'object' && !Array.isArray(input)) {
    if (typeof input.code === 'string' && input.code.trim()) return decodeShareCode(input.code);
    if (typeof input.json === 'string' && input.json.trim()) return resolveInstallInput(input.json);
    if (input.pack && typeof input.pack === 'object') return validatePersonaPack(input.pack);
    if (typeof input.id === 'string' && !input.style && !input.name) {
      const fromCatalog = WORKSHOP_CATALOG.find((p) => p.id === input.id.trim());
      if (fromCatalog) return validatePersonaPack(fromCatalog);
    }
    return validatePersonaPack(input);
  }
  throw new Error('Invalid persona pack input');
}

export function installPersonaPack(input) {
  const pack = resolveInstallInput(input);
  const dir = fpPaths().personasDir;
  ensureDir(dir);
  const file = path.join(dir, `${pack.id}.json`);
  const record = { ...pack, installedAt: Date.now() };
  writeJSONAtomic(file, record);
  return { ok: true, pack: { ...pack, workshop: true } };
}

export function uninstallPersonaPack(id) {
  const cleanId = String(id || '').trim();
  if (!PERSONA_ID_RE.test(cleanId) || reservedPersonaIds().has(cleanId)) {
    throw new Error(`Cannot uninstall persona: ${cleanId || '(empty)'}`);
  }
  const wasActive = readJSON(fpPaths().config, {})?.persona === cleanId;
  const file = path.join(fpPaths().personasDir, `${cleanId}.json`);
  let removed = false;
  try {
    fs.unlinkSync(file);
    removed = true;
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  let resetPersona = false;
  if (wasActive) {
    try {
      saveConfig({ persona: DEFAULT_PERSONA });
      resetPersona = true;
    } catch {}
  }
  return { ok: true, id: cleanId, removed, resetPersona };
}

function anonymizePersonalVoice(vp) {
  const patienceDesc = vp.patience === 'impatient'
    ? '急脾气、短平快，看到偷懒或假完成就立刻开喷'
    : vp.patience === 'patient'
      ? '平时相对克制，但触及底线时一针见血直接点破'
      : '直接、口语化、像真人打字一样直奔主题';

  const triggerHints = Object.entries(vp.evolution?.triggers || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([k]) => TRIGGER_LABELS[k]?.zh || '')
    .filter(Boolean);

  const lengthDesc = vp.evolution?.lengthStats?.style === 'long'
    ? '允许展开吐槽把问题说透'
    : vp.evolution?.lengthStats?.style === 'medium'
      ? '中等篇幅直切要害'
      : '短句直给不拖泥带水';

  const tonePart = sanitizePersonaText(vp.tone || '', 120);
  const habitsPart = sanitizeStringList(vp.habits || [], { maxItems: 4, maxLen: 60 });
  const styleParts = [
    tonePart || patienceDesc,
    habitsPart.length ? `表达习惯：${habitsPart.join('；')}` : '',
    `篇幅偏好：${lengthDesc}`,
    triggerHints.length ? `重点盯防：${triggerHints.join('、')}` : '',
  ].filter(Boolean);

  const catchphrases = sanitizeStringList(
    (vp.catchphrases || []).filter((p) => String(p || '').trim().length <= 24),
    { maxItems: 8, maxLen: 24 }
  );
  const avoid = sanitizeStringList(vp.avoid || [], { maxItems: 6, maxLen: 80 });

  return validatePersonaPack({
    schema: PERSONA_SCHEMA,
    id: 'my_custom_voice',
    version: '1.0.0',
    name: { zh: '个人嘴替分享版', en: 'Shared Personal Voice', es: 'Mi voz compartida' },
    tagline: {
      zh: '匿名提炼的个人吐槽风格与习惯（不含任何原始对话记录）',
      en: 'Anonymized personal rant style pack (no raw transcripts included)',
      es: 'Tu estilo personal anonimizado para cantar las verdades (sin chats originales).',
      'es-419': 'Tu estilo personal anonimizado para putear a la IA (sin chats originales).',
    },
    author: 'anonymous',
    tags: ['personal', 'anonymized'],
    language: LANGUAGES[vp.language] ? vp.language : 'auto',
    rage: vp.patience === 'impatient',
    style: styleParts.join('。'),
    catchphrases,
    examples: [],
    avoid,
  });
}

export function exportPersonaPack(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new Error('Persona id is required');
  if (cleanId === 'personal') {
    const vp = loadVoiceProfile();
    if (!vp) throw new Error('Personal voice profile not found');
    const pack = anonymizePersonalVoice(vp);
    return { pack, shareCode: encodeShareCode(pack), anonymized: true };
  }
  const installed = listInstalledPersonas().find((p) => p.id === cleanId);
  const raw = installed || WORKSHOP_CATALOG.find((p) => p.id === cleanId);
  if (!raw) throw new Error(`Persona pack not found: ${cleanId}`);
  const pack = validatePersonaPack(raw);
  return { pack, shareCode: encodeShareCode(pack), anonymized: false };
}
