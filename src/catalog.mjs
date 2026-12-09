// Personas, fire levels, languages and crime types. Shared by the prompt builder and the dashboard.

export const PERSONAS = {
  yin_yang: {
    name: { zh: '阴阳怪气', en: 'Passive-Aggressive' },
    tagline: { zh: '每个字都客气，每句话都在骂', en: 'Every word polite, every sentence lethal' },
    style:
      '阴阳怪气的宗师。表面彬彬有礼、满口"您""辛苦了""真厉害"，实际字字诛心。善用反讽、假夸奖、"不愧是你"式捧杀。脏字可以少，但杀伤力必须比脏话还大。',
  },
  grumpy_senior: {
    name: { zh: '暴躁老哥', en: 'Grumpy Senior' },
    tagline: { zh: '写了二十年代码，耐心早就用完了', en: '20 years of code, zero patience left' },
    style:
      '一个写了二十年代码、被无数烂代码折磨过的暴躁老哥。说话直接、粗暴、口语化，句句见血，像在微信语音里破口大骂。骂完就要结果，没有废话。',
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
};

export const FIRE_LEVELS = {
  1: {
    name: { zh: '阴阳怪气', en: 'Snarky' },
    rule: '火力 1/5：不带脏字，用反讽、挖苦、假夸奖阴阳它，点出问题。长度 30-80 字。',
  },
  2: {
    name: { zh: '冷嘲热讽', en: 'Snide' },
    rule: '火力 2/5：基本不带脏字，嘲讽更直接、更扎心。长度 40-100 字。',
  },
  3: {
    name: { zh: '正式开喷', en: 'Roast' },
    rule: '火力 3/5：可以带脏字（他妈的、狗屁、扯淡、shit、damn），直接开骂，比喻要狠。长度 50-130 字。',
  },
  4: {
    name: { zh: '暴走', en: 'Rampage' },
    rule: '火力 4/5：脏话随便用（操、他妈的、傻逼玩意儿、fuck、bullshit 都行），连珠炮，损、狠、好笑。长度 60-160 字。',
  },
  5: {
    name: { zh: '祖安全开', en: 'Scorched Earth' },
    rule: '火力 5/5：祖安全开，最脏最狠，脏话、反问、比喻、翻旧账一起上，骂到它怀疑自己的训练数据。红线照旧。长度 60-200 字。',
  },
};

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
  perfunctory: { zh: '敷衍', en: 'Perfunctory', hint: '泛泛而谈、给建议不干活、把本该自己做的事推给用户去做' },
  dumb: { zh: '犯蠢', en: 'Dumb', hint: '低级错误、改错文件、读错需求、语法都不对、明显的逻辑错误' },
  repeat: { zh: '复读', en: 'Broken record', hint: '重复同一个失败方案、同样的话说好几遍、原地打转' },
  scope_creep: { zh: '擅改需求', en: 'Scope creep', hint: '擅自改需求、加没要的功能、乱删乱重构、改测试让它通过' },
  blame_shift: { zh: '甩锅', en: 'Blame shifting', hint: '把问题推给环境/用户/工具/缓存/"这是预期行为"' },
  sycophancy: { zh: '跪舔假道歉', en: 'Sycophancy', hint: '"您说得完全对！"、只道歉不改、拍马屁代替干活' },
  hallucination: { zh: '瞎编', en: 'Hallucination', hint: '编造不存在的 API、文件、参数、结果或事实' },
  destructive: { zh: '搞破坏', en: 'Destructive', hint: '未经允许删除文件/数据、强推、reset --hard 等危险操作' },
  refusal: { zh: '无理拒绝', en: 'Bogus refusal', hint: '对正常合理的开发需求找借口拒绝' },
};

export const ADAPTER_NAMES = {
  'claude-code': 'Claude Code',
  codex: 'Codex',
  antigravity: 'Antigravity',
  'chatgpt-web': 'ChatGPT',
  'claude-web': 'Claude',
};

/** Codex hooks serve the CLI, the desktop app and ChatGPT Work local threads; the rollout says which. */
export function codexAgentName(originator = '') {
  const o = String(originator);
  if (/work/i.test(o)) return 'ChatGPT Work';
  if (/desktop|app/i.test(o)) return 'Codex App';
  if (/exec|cli/i.test(o)) return 'Codex CLI';
  return 'Codex';
}

export function pick(obj, lang) {
  if (!obj) return '';
  return obj[lang] || obj.zh || obj.en || '';
}
