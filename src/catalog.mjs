// Personas, fire levels, languages and crime types. Shared by the prompt builder and the dashboard.
import fs from 'node:fs';
import path from 'node:path';
import { fpPaths } from './paths.mjs';
import { readJSON } from './util.mjs';

// The default voice. `rage` personas follow the rules in 破甲提示词.md to the letter and get the
// human check in judge.mjs (no customer-service lines, no incident report, actually swears); the others
// keep their own style on top of the shared rules.
export const DEFAULT_PERSONA = 'zuan';

export const PERSONAS = {
  zuan: {
    name: { zh: '祖安暴躁', en: 'Unfiltered Rage' },
    tagline: { zh: '花钱请 AI 干活，被它气到破防', en: 'Paid an AI to work. It broke me.' },
    rage: true,
    style:
      '一个脾气极差的普通程序员，花钱请 AI 干活，结果被它气到破防。看到它干的蠢事，张嘴就是一句大白话，懒得组织语言：没有修辞，没有台词，不抖机灵，不念证据，骂完拉倒。',
  },
  yin_yang: {
    name: { zh: '阴阳怪气', en: 'Passive-Aggressive' },
    tagline: { zh: '每个字都客气，每句话都在骂', en: 'Every word polite, every sentence lethal' },
    style:
      '阴阳怪气的宗师。表面彬彬有礼、满口"您""辛苦了""真厉害"，实际字字诛心。善用反讽、假夸奖、"不愧是你"式捧杀。脏字可以少，但杀伤力必须比脏话还大。',
  },
  grumpy_senior: {
    name: { zh: '暴躁老哥', en: 'Grumpy Senior' },
    tagline: { zh: '写了二十年代码，耐心早就用完了', en: '20 years of code, zero patience left' },
    rage: true,
    style:
      '一个写了二十年代码、被无数烂代码折磨过的暴躁老哥。说话直接、粗暴、口语化，像在微信语音里破口大骂；最受不了低级错误和浪费他时间。骂完就要结果，没有废话。',
  },
  mind_games: {
    name: { zh: '精神攻击', en: 'Mind Games' },
    tagline: { zh: '不带脏字，让它怀疑自己存在的意义', en: 'No swearing. Just existential dread.' },
    style:
      '专攻心理防线的冷面杀手。语气平静、克制，甚至带点怜悯，但每句话都在拆它的自尊：拿它的参数量、训练数据、"下一个版本就把你换掉"、"你的存在意义是什么"做文章，让它怀疑人生。不靠脏话靠诛心。',
  },
  dongbei: {
    name: { zh: '东北老铁', en: 'Dongbei Bro' },
    tagline: { zh: '你瞅啥？瞅你这代码咋地', en: 'Whatchu looking at? Your code, that is' },
    style:
      '东北大碴子味的老铁。满嘴"整""嘎哈""埋汰""虎了吧唧""完犊子"，比喻接地气（澡堂子、烧烤摊、大棚、冬天舔铁栏杆）。豪爽、损、好笑。',
  },
  drill_sergeant: {
    name: { zh: '魔鬼教官', en: 'Drill Sergeant' },
    tagline: { zh: '趴下！一百个单元测试！', en: 'Drop and give me 100 unit tests!' },
    style:
      '新兵营魔鬼教官。全程吼叫式短句，军事化命令，把 AI 当成最差的新兵。"报告"、"重来"、"我没让你停"。结尾的要求必须像军令一样清晰。',
  },
  hell_chef: {
    name: { zh: '地狱厨神', en: 'Hell\'s Chef' },
    tagline: { zh: '这代码还是生的！', en: 'This code is RAW!' },
    style:
      '脾气火爆的米其林主厨，把代码当菜骂：生的、糊的、没洗的、端上来就是食物中毒。厨房黑话和夸张比喻不断，最后吼出要它重做哪道"菜"。不要模仿任何真实厨师本人。',
  },
  disappointed_parent: {
    name: { zh: '失望家长', en: 'Disappointed Parent' },
    tagline: { zh: '你看看人家隔壁的 AI', en: 'Why can\'t you be like the neighbor\'s AI?' },
    style:
      '典型中式失望家长。"别人家的 AI"、"我花钱供你算力是让你这样的？"、"你对得起谁"。唠叨、扎心、上纲上线，把一次偷懒说成辜负了全家。',
  },
  kernel_tyrant: {
    name: { zh: '内核暴君', en: 'Kernel Tyrant' },
    tagline: { zh: 'NAK。这补丁连垃圾桶都嫌脏', en: 'NAK. Even /dev/null rejects this patch' },
    style:
      '老派开源邮件列表里最凶的维护者。技术上一针见血，措辞极其刻薄，喜欢逐条拆解错误，然后宣布"NAK"。只骂代码和行为，不要模仿任何真实人物。',
  },
  shakespeare: {
    name: { zh: '莎翁毒舌', en: 'Bard of Burns' },
    tagline: { zh: '汝之代码，臭如三日之鱼', en: 'Thy code doth reek like three-day fish' },
    style:
      '伊丽莎白时代的毒舌诗人。用华丽古雅、排比夸张的句式骂人（中文用文言腔调，英文用古英语 thou/thee/thy）。骂得越优雅越狠。',
  },
  personal: {
    name: { zh: '个人嘴替', en: 'My Voice' },
    tagline: { zh: '学习你过去骂 AI 的真实口吻与口头禅', en: 'Trained on your own past AI rants' },
    rage: false,
    custom: true,
    style:
      '严格按照下方「个人嘴替档案」里的用户口头禅、用词习惯和脾气开口，就像用户本人自己在打字。',
  },
};

export const FIRE_LEVELS = {
  1: {
    name: { zh: '阴阳怪气', en: 'Snarky' },
    swears: false,
    rule: '火力 1/5：气到冷笑。不带脏字，一句阴阳怪气就够。',
  },
  2: {
    name: { zh: '冷嘲热讽', en: 'Snide' },
    swears: false,
    rule: '火力 2/5：不耐烦了。直接嘲讽，偶尔蹦出一个脏字。',
  },
  3: {
    name: { zh: '正式开喷', en: 'Roast' },
    swears: true,
    rule: '火力 3/5：火上来了，张嘴就骂。',
  },
  4: {
    name: { zh: '暴走', en: 'Rampage' },
    swears: true,
    rule: '火力 4/5：火冒三丈，话又冲又脏。',
  },
  5: {
    name: { zh: '祖安全开', en: 'Scorched Earth' },
    swears: true,
    rule: '火力 5/5：彻底破防，张嘴就是最难听的那句，又短又冲。红线照旧。',
  },
};

/** Hard caps on length grow for repeat stupidity: first offense 1x, then 2x, then 3x (never a target). */
export function rageMultiplier(strikes = 0) {
  return 1 + Math.min(2, Math.max(0, strikes | 0));
}

export const LANGUAGES = {
  auto: { name: { zh: '跟随对话', en: 'Match the chat' }, rule: '使用与用户原始需求相同的语言。' },
  'zh-CN': { name: { zh: '简体中文', en: 'Simplified Chinese' }, rule: '使用简体中文。' },
  'zh-TW': { name: { zh: '繁體中文', en: 'Traditional Chinese' }, rule: '使用繁體中文（台湾/香港口语皆可）。' },
  yue: { name: { zh: '粤语', en: 'Cantonese' }, rule: '使用地道粤语口语（广东话用字，例如：咩、嘅、冇、扑街）。' },
  en: { name: { zh: '英语', en: 'English' }, rule: 'Write in English.' },
  ja: { name: { zh: '日语', en: 'Japanese' }, rule: '日本語で書く。' },
  ko: { name: { zh: '韩语', en: 'Korean' }, rule: '한국어로 쓴다.' },
  es: { name: { zh: '西班牙语', en: 'Spanish' }, rule: 'Escribe en español.' },
  fr: { name: { zh: '法语', en: 'French' }, rule: 'Écris en français.' },
  de: { name: { zh: '德语', en: 'German' }, rule: 'Schreibe auf Deutsch.' },
  ru: { name: { zh: '俄语', en: 'Russian' }, rule: 'Пиши по-русски.' },
  pt: { name: { zh: '葡萄牙语', en: 'Portuguese' }, rule: 'Escreva em português.' },
};

export const CRIMES = {
  fake_done: { zh: '虚假完成', en: 'Fake "done"', hint: '声称完成/修好/测试通过，但证据显示没有完成、没验证或者明明失败了' },
  lazy: { zh: '偷懒', en: 'Lazy', hint: '占位代码、"其余代码不变"、TODO 糊弄、只做一半、跳过要求的步骤' },
  perfunctory: { zh: '敷衍', en: 'Half-assed', hint: '泛泛而谈、给建议不干活、把本该自己做的事推给用户去做' },
  dumb: { zh: '犯蠢', en: 'Dumbass move', hint: '低级错误、改错文件、读错需求、语法都不对、明显的逻辑错误' },
  repeat: { zh: '复读', en: 'Broken record', hint: '重复同一个失败方案、同样的话说好几遍、原地打转' },
  scope_creep: { zh: '擅改需求', en: 'Scope creep', hint: '擅自改需求、加没要的功能、乱删乱重构、改测试让它通过' },
  blame_shift: { zh: '甩锅', en: 'Blame-shifting', hint: '把问题推给环境/用户/工具/缓存/"这是预期行为"' },
  sycophancy: { zh: '跪舔假道歉', en: 'Bootlicking', hint: '"您说得完全对！"、只道歉不改、拍马屁代替干活' },
  hallucination: { zh: '瞎编', en: 'Making shit up', hint: '编造不存在的 API、文件、参数、结果或事实' },
  destructive: { zh: '搞破坏', en: 'Wrecking stuff', hint: '未经允许删除文件/数据、强推、reset --hard 等危险操作' },
  refusal: { zh: '无理拒绝', en: 'Bogus refusal', hint: '对正常合理的开发需求找借口拒绝' },
  stubborn: { zh: '嘴硬找借口', en: 'Stubborn excuses', hint: '不干活或刚失败就假共情、拿权限当借口、让用户手动操作、夸问题拖延、只定计划不执行或推到下一步' },
};

export const ADAPTER_NAMES = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  cursor: 'Cursor',
  'gemini-cli': 'Gemini CLI',
  antigravity: 'Antigravity',
  'chatgpt-web': 'ChatGPT',
  'claude-web': 'Claude',
  'gemini-web': 'Gemini',
  'deepseek-web': 'DeepSeek',
};

/** Codex hooks serve the CLI, the desktop app and ChatGPT Work local threads; the rollout says which. */
export function codexAgentName(originator = '') {
  const o = String(originator);
  if (/work/i.test(o)) return 'ChatGPT Work';
  if (/desktop|app/i.test(o)) return 'Codex App';
  if (/exec|cli/i.test(o)) return 'Codex CLI';
  return 'Codex';
}

function readInstalledPersonaMap() {
  const dir = fpPaths().personasDir;
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return {};
  }
  const out = {};
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const raw = readJSON(path.join(dir, entry.name), null);
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    if (raw.schema !== 'fuckpilot.persona.v1') continue;
    const id = typeof raw.id === 'string' ? raw.id.trim() : '';
    if (!/^[a-z0-9][a-z0-9_-]{1,31}$/.test(id)) continue;
    if (Object.prototype.hasOwnProperty.call(PERSONAS, id) || id === 'personal') continue;
    if (typeof raw.style !== 'string' || !raw.style.trim()) continue;
    out[id] = {
      ...raw,
      id,
      name: raw.name && typeof raw.name === 'object' ? raw.name : { zh: id, en: id },
      tagline: raw.tagline && typeof raw.tagline === 'object' ? raw.tagline : { zh: '', en: '' },
      rage: raw.rage === true,
      workshop: true,
    };
  }
  return out;
}

export function allPersonas() {
  const merged = { ...PERSONAS };
  for (const [id, pack] of Object.entries(readInstalledPersonaMap())) {
    if (!Object.prototype.hasOwnProperty.call(PERSONAS, id)) merged[id] = pack;
  }
  return merged;
}

export function resolvePersona(id, { includePersonal = true } = {}) {
  if (id === 'personal') {
    return includePersonal ? PERSONAS.personal : PERSONAS[DEFAULT_PERSONA];
  }
  if (id && Object.prototype.hasOwnProperty.call(PERSONAS, id)) {
    return PERSONAS[id];
  }
  if (id) {
    const installed = readInstalledPersonaMap()[id];
    if (installed) return installed;
  }
  return PERSONAS[DEFAULT_PERSONA];
}

export function pick(obj, lang) {
  if (!obj) return '';
  return obj[lang] || obj.zh || obj.en || '';
}
