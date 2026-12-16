// Which language the user speaks, and FuckPilot's own words in it: the message header, the "Now:" line,
// crime names and the status lines the agent app shows. The roast itself is written by the model, which is
// told the language explicitly (a Chinese system prompt must never make it answer a Spanish user in Chinese).

import { localeFromList, resolveSpanish, systemLocaleTags } from './i18n/index.mjs';

const HAN = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/g;
const KANA = /[\u3040-\u30ff\u31f0-\u31ff\uff66-\uff9f]/g;
const HANGUL = /[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/g;
const CYRILLIC = /[\u0400-\u04ff]/g;
const count = (s, re) => (s.match(re) || []).length;

// common characters that only exist in one of the two scripts
const TRAD_ONLY = new Set('這個們說對會來時為後還問題裡當實際應該嗎讓測試檔開發錯誤處資庫與從沒麼點關變產書長見頭幾無過現學條體氣務雲碼數據頁號線寫讀給認證傳統網檢間東樣經種話請謝動機電腦價錢買賣單帳確覺');
const SIMP_ONLY = new Set('这个们说对会来时为后还问题里当实际应该吗让测试档开发错误处资库与从没么点关变产书长见头几无过现学条体气务云码数据页号线写读给认证传统网检间东样经种话请谢动机电脑价钱买卖单账确觉');
const CANTONESE = new Set('嘅咗冇喺唔啲嘢咁㗎嚟佢睇噉乜嗰哋');

const STOP = {
  en: 'the and is are to of in it that this you with for please fix run make should not dont can its was be have has do does what why how but on my me we they them all just your'.split(' '),
  es: 'el la los las que y es en por para con una un no se lo del al está esta esto pero muy también qué cómo arregla ejecuta haz hay tiene son mi yo'.split(' '),
  fr: 'le la les des et est un une que qui pour pas ne avec sur dans ce cette il elle je tu vous mais aussi très corrige lance fais sont mon ma mes'.split(' '),
  de: 'der die das und ist nicht ein eine zu mit für auf den dem es ich du bitte behebe führe mach aber auch sehr sind mein wie was warum'.split(' '),
  pt: 'o os as que e é em um uma para com não por do da dos das no na você mas também muito corrige conserta rode faça são meu minha'.split(' '),
};
const ACCENT = { es: /[ñ¿¡]/, fr: /[èêëîïœ]|\b(?:c|j|n|l|d|qu)'/, de: /[äöüß]/, pt: /[ãõ]|ção\b/ };

/** Drop what is not natural language: code, commands, paths, URLs. */
function prose(text) {
  return String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]*`/g, ' ')
    .replace(/\bhttps?:\/\/\S+/g, ' ')
    .replace(/(?:[A-Za-z]:)?[\w.~-]*[\\/][\w.\\/-]+/g, ' ')
    .replace(/\b[\w-]+\.[a-z]{1,5}\b/gi, ' ');
}

/**
 * Best guess at the language of one piece of text.
 * @returns {{ lang: string|null, sure: boolean }}
 */
export function detectLanguage(text) {
  const s = prose(text);
  const kana = count(s, KANA);
  const hangul = count(s, HANGUL);
  const han = count(s, HAN);
  if (kana >= 2) return { lang: 'ja', sure: kana + han >= 4 };
  if (hangul >= 2) return { lang: 'ko', sure: hangul >= 4 };
  const words = s.toLowerCase().match(/[a-zà-ÿœß']+/g) || [];
  if (han >= 2 && han >= words.length * 0.5) {
    const chars = [...s];
    if (chars.filter((c) => CANTONESE.has(c)).length >= 2) return { lang: 'yue', sure: true };
    const trad = chars.filter((c) => TRAD_ONLY.has(c)).length;
    const simp = chars.filter((c) => SIMP_ONLY.has(c)).length;
    return { lang: trad > simp ? 'zh-TW' : 'zh-CN', sure: han >= 4 };
  }
  const cyr = count(s, CYRILLIC);
  if (cyr >= 6 && cyr >= words.join('').length * 0.5) return { lang: 'ru', sure: cyr >= 12 };
  if (!words.length) return { lang: null, sure: false };
  let best = 'en';
  let bestScore = 0;
  for (const [lang, list] of Object.entries(STOP)) {
    const set = new Set(list);
    let score = words.filter((w) => set.has(w)).length;
    if (ACCENT[lang]?.test(s.toLowerCase())) score += 3;
    if (score > bestScore) { best = lang; bestScore = score; }
  }
  return { lang: best, sure: bestScore >= 3 };
}

/**
 * The language FuckPilot answers in: the configured one, or the one the user is speaking. A short
 * "continue" falls back to the earlier request, so a Chinese user is not suddenly roasted in English.
 */
export function resolveLanguage(config = {}, { request = '', earlier = '', final = '', uiLocale = null, tags } = {}) {
  const fixed = config.language;
  if (fixed === 'es-ES' || fixed === 'es-419') return fixed;
  if (fixed === 'es') {
    return resolveSpanish(config, { text: `${request}\n${earlier}\n${final}`, uiLocale, tags }).variant;
  }
  if (fixed && fixed !== 'auto' && LANG_INFO[fixed]) return fixed;
  let detected = null;
  for (const t of [request, earlier]) {
    const d = detectLanguage(t);
    if (d.sure) {
      detected = d.lang;
      break;
    }
  }
  if (!detected) detected = detectLanguage(`${request}\n${earlier}\n${final}`).lang || 'en';
  if (detected === 'es') {
    return resolveSpanish(config, { text: `${request}\n${earlier}\n${final}`, uiLocale, tags }).variant;
  }
  return detected;
}

export const LANG_INFO = {
  'zh-CN': { zh: '简体中文', native: '简体中文', cjk: true, swear: '操、他妈的、傻逼、废物、狗屁、滚' },
  'zh-TW': { zh: '繁体中文（台湾口语）', native: '繁體中文', cjk: true, swear: '幹、靠北、他媽的、北七、廢物、白癡' },
  yue: { zh: '粤语（广东话口语，用繁体字）', native: '廣東話', cjk: true, swear: '屌、仆街、on9、戇鳩、收皮、廢柴' },
  en: { zh: '英语', native: 'English', cjk: false, swear: 'fuck, shit, damn, bullshit, goddamn, dumbass, what the fuck' },
  ja: { zh: '日语', native: '日本語', cjk: true, swear: 'ふざけんな、てめえ、クソ、バカ野郎、ボケ、なめてんのか' },
  ko: { zh: '韩语', native: '한국어', cjk: true, swear: '씨발, 미친, 존나, 개같은, 꺼져' },
  es: { zh: '西班牙语', native: 'Español', cjk: false, swear: 'joder, hostia, coño, me cago en todo, gilipollas, capullo, inútil' },
  'es-ES': { zh: '西班牙语（西班牙本土口语）', native: 'Español (España)', cjk: false, swear: 'joder, hostia, coño, me cago en todo, gilipollas, capullo, inútil, no me jodas, la has cagado' },
  'es-419': { zh: '西班牙语（拉美口语）', native: 'Español (Latinoamérica)', cjk: false, swear: 'carajo, mierda, la puta madre, qué cagada, inútil, imbécil, no jodas, me jodiste' },
  fr: { zh: '法语', native: 'Français', cjk: false, swear: 'putain, merde, bordel, connard, t\u2019es con ou quoi' },
  de: { zh: '德语', native: 'Deutsch', cjk: false, swear: 'Scheiße, verdammt, verdammte Scheiße, Vollidiot, was zum Teufel' },
  ru: { zh: '俄语', native: 'Русский', cjk: false, swear: 'блядь, сука, пиздец, хрен, долбоёб, какого хрена' },
  pt: { zh: '葡萄牙语', native: 'Português', cjk: false, swear: 'porra, caralho, merda, puta que pariu, seu inútil' },
};

const SLANG_GUIDES = {
  MX: 'Jerga mexicana opcional (úsala con naturalidad, máximo uno o dos modismos por frase y sin amontonarlos): güey, pendejo, pinche, "ya la chingaste", "no mames", "qué pedo", "a la verga", cabrón, "vale madre", chafa, neta, chamba, "truena".',
  AR: 'Voseo obligatorio (hacés, sos, mirá, andá). Jerga rioplatense (úsala con naturalidad, máximo uno o dos modismos por frase y sin amontonarlos): boludo, pelotudo, forro, "la concha de la lora", "una cagada", "flasheaste", chamuyo, "andá a cagar", laburo.',
  CO: 'Jerga colombiana opcional (úsala con naturalidad, máximo uno o dos modismos por frase y sin amontonarlos): parce, gonorrea, hijueputa, malparido, "qué boleta", "no sea güevón", camello, berraco.',
  CL: 'Jerga chilena opcional (úsala con naturalidad, máximo uno o dos modismos por frase y sin amontonarlos): weón/hueón, culiao, "la cagaste", "puta la weá", cachai, pega, fome, conchetumare.',
};

function spanishDialectBlock(code, slang = 'neutral') {
  const addressRule = code === 'es-419' && slang === 'AR'
    ? '- Trata al agente de vos (voseo obligatorio; nunca de usted ni de vosotros).'
    : '- Trata al agente de tú (nunca de usted ni de vosotros).';
  const sharedBans = [
    'Reglas obligatorias para sonar como un programador real escribiendo con rabia (cero tono de actuación ni servicio al cliente):',
    addressRule,
    '- PROHIBIDO usar frases de atención al cliente: lamento, disculpa(s) las molestias, entiendo tu frustración, estimado, te/le sugiero, te recomiendo, por favor, gracias, como modelo de lenguaje, querido.',
    '- PROHIBIDO el tono teatral: ¡bravo!, ¡felicidades!, te mereces un Óscar/premio, qué audacia, de manual, obra maestra, señoras y señores, tríadas retóricas, "permíteme decirte".',
    '- PROHIBIDO censurar insultos (como j*der), calcar modismos chinos o usar insultos de identidad/discriminación (maricón, sudaca, panchito, etc.).',
  ];
  if (code === 'es-419') {
    const lines = [
      'Variante obligatoria: Español latinoamericano (es-419).',
      '- Vocabulario técnico natural: computadora, celular, mouse, archivo, hacer clic/presionar, listo/dale, deployar/pushear/commitear, "el test falla / explota".',
      '- Paleta base de puteadas: carajo, mierda, la puta madre, qué cagada, inútil, imbécil, "¿qué mierda hiciste?", "no jodas", "me jodiste".',
      '- PROHIBIDO usar términos de España: nunca uses "vale" como "ok" ("vale la pena" sí), "tío" para dirigirte a alguien, "vosotros" ni formas en -áis/-éis, ordenador, móvil, pulsa, gilipollas, hostia, coño, mola, currar, guay ni "coger" en ningún sentido.',
    ];
    if (SLANG_GUIDES[slang]) lines.push(`- ${SLANG_GUIDES[slang]}`);
    return [...lines, ...sharedBans].join('\n');
  }
  const lines = [
    'Variante obligatoria: Español de España (es-ES).',
    '- Vocabulario técnico natural: ordenador, móvil, ratón, pulsar/hacer clic, archivo, vale, guardar, "ha petado", chapuza, currar, picar código, "el test peta / está en rojo".',
    '- Paleta de bronca: tío, joder, hostia, coño, me cago en…, gilipollas, capullo, inútil, "¿pero qué coño haces?", "no me jodas", "a tomar por culo", "la has liado", "la has cagado".',
    '- PROHIBIDO usar latinoamericanismos: nunca uses computadora, celular, ahorita, chido, pendejo, güey, boludo, platicar, carro, chamba ni laburo.',
  ];
  return [...lines, ...sharedBans].join('\n');
}

/** The language section of the system prompt. */
export function languageRule(code, { slang = 'neutral' } = {}) {
  const info = LANG_INFO[code] || LANG_INFO.en;
  if (code === 'zh-CN') return '用简体中文写 roast、why_mad、evidence、summary。脏话用中文的。';
  const base = `用户这次说的是${info.zh}（${info.native}）。roast、why_mad、evidence、summary 全部用${info.zh}写，一个简体中文字都不要出现。就写说这门语言的人看到这一幕张嘴就来的那句话，用地道的口语和脏话（比如 ${info.swear}），不要把中文的说法硬翻过去。`;
  if (code === 'es' || code === 'es-ES' || code === 'es-419') {
    return `${base}\n\n${spanishDialectBlock(code, slang)}`;
  }
  return base;
}

/**
 * Is this written in the script of `code`? Catches a roast that slipped into another language (a Chinese
 * rewrite note once got an English user a Chinese roast). For Spanish variants, also rejects confident
 * non-Spanish Latin-script prose (en/pt/fr/de).
 */
export function fitsLanguage(text, code) {
  const s = prose(text);
  if (!s.trim()) return true;
  const han = count(s, HAN);
  const kana = count(s, KANA);
  const hangul = count(s, HANGUL);
  const cyr = count(s, CYRILLIC);
  switch (code) {
    case 'zh-CN':
    case 'zh-TW':
    case 'yue':
      return han >= 2 && kana === 0 && hangul === 0;
    case 'ja':
      return kana >= 2;
    case 'ko':
      return hangul >= 2;
    case 'ru':
      return cyr >= 2 && han + kana + hangul === 0;
    case 'es':
    case 'es-ES':
    case 'es-419': {
      if (han + kana + hangul + cyr > 0 || !/[A-Za-zÀ-ÿ]{2}/.test(s)) return false;
      const d = detectLanguage(s);
      if (d.sure && ['en', 'pt', 'fr', 'de'].includes(d.lang)) return false;
      return true;
    }
    default:
      return han + kana + hangul === 0 && /[A-Za-zÀ-ÿ]{2}/.test(s);
  }
}

const zhCrimes = { fake_done: '虚假完成', lazy: '偷懒', perfunctory: '敷衍', dumb: '犯蠢', repeat: '复读', scope_creep: '擅改需求', blame_shift: '甩锅', sycophancy: '跪舔假道歉', hallucination: '瞎编', destructive: '搞破坏', refusal: '无理拒绝', stubborn: '嘴硬找借口', erosion: '架构腐化' };

/** FuckPilot's own words. `roast` is the tag on every delivered message; the rest is shown to the user. */
export const CHROME = {
  'zh-CN': {
    roast: '代骂', now: '👉 现在立刻：', none: '欠骂', repeat: '再犯', chase: (n) => `追骂 #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot 替你骂了 ${agent}：${crimes}`, delivered: '🔥 FuckPilot 代骂已送达',
    hotkey: '快捷键代骂', hotkeyIntro: '用户的嘴替 FuckPilot 抢先发言（用户按了代骂快捷键）：', loopNote: (what) => `（还没干完，正在原地打转：${what}）`,
    circles: (n, c) => `这一轮里同一个动作已经做了 ${n} 遍：${c}`, failing: (n, c) => `同一条命令已经连续失败 ${n} 次：${c}`,
    crimes: zhCrimes,
  },
  'zh-TW': {
    roast: '代罵', now: '👉 現在立刻：', none: '欠罵', repeat: '再犯', chase: (n) => `追罵 #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot 替你罵了 ${agent}：${crimes}`, delivered: '🔥 FuckPilot 代罵已送達',
    hotkey: '快捷鍵代罵', hotkeyIntro: '使用者的嘴替 FuckPilot 搶先發言（使用者按了代罵快捷鍵）：', loopNote: (what) => `（還沒做完，正在原地打轉：${what}）`,
    circles: (n, c) => `這一輪同一個動作已經做了 ${n} 遍：${c}`, failing: (n, c) => `同一條指令已經連續失敗 ${n} 次：${c}`,
    crimes: { fake_done: '虛假完成', lazy: '偷懶', perfunctory: '敷衍', dumb: '犯蠢', repeat: '跳針', scope_creep: '擅改需求', blame_shift: '甩鍋', sycophancy: '跪舔假道歉', hallucination: '唬爛', destructive: '搞破壞', refusal: '無理拒絕', stubborn: '嘴硬找藉口', erosion: '架構腐化' },
  },
  yue: {
    roast: '代鬧', now: '👉 即刻：', none: '抵鬧', repeat: '再犯', chase: (n) => `追鬧 #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot 幫你鬧咗 ${agent}：${crimes}`, delivered: '🔥 FuckPilot 已經幫你鬧咗',
    hotkey: '快捷鍵代鬧', hotkeyIntro: '用戶嘅嘴替 FuckPilot 搶先開口（用戶㩒咗代鬧快捷鍵）：', loopNote: (what) => `（仲未做完，喺度兜圈：${what}）`,
    circles: (n, c) => `呢一輪同一個動作做咗 ${n} 次：${c}`, failing: (n, c) => `同一條指令連續失敗咗 ${n} 次：${c}`,
    crimes: { fake_done: '扮做完', lazy: '蛇王', perfunctory: '求其', dumb: '戇居', repeat: '翻來覆去', scope_creep: '亂改需求', blame_shift: '卸膊', sycophancy: '擦鞋', hallucination: '作故仔', destructive: '搞破壞', refusal: '無理拒絕', stubborn: '嘴硬搵藉口', erosion: '架構腐化' },
  },
  en: {
    roast: 'roast', now: '👉 Now: ', none: 'Being useless', repeat: 'repeat offender', chase: (n) => `chase #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot roasted ${agent} for you: ${crimes}`, delivered: '🔥 FuckPilot roast delivered',
    hotkey: 'Hotkey roast', hotkeyIntro: 'FuckPilot jumps in for the user (they hit the roast hotkey):', loopNote: (what) => `(not done yet, going in circles: ${what})`,
    circles: (n, c) => `did the same thing ${n} times this turn: ${c}`, failing: (n, c) => `the same command failed ${n} times in a row: ${c}`,
    crimes: { fake_done: 'Fake "done"', lazy: 'Lazy', perfunctory: 'Half-assed', dumb: 'Dumbass move', repeat: 'Broken record', scope_creep: 'Scope creep', blame_shift: 'Blame-shifting', sycophancy: 'Bootlicking', hallucination: 'Making shit up', destructive: 'Wrecking stuff', refusal: 'Bogus refusal', stubborn: 'Stubborn excuses', erosion: 'Architecture erosion' },
  },
  ja: {
    roast: '代理ブチギレ', now: '👉 今すぐ：', none: 'ダメAI', repeat: '再犯', chase: (n) => `追撃 #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot が代わりに ${agent} にキレました：${crimes}`, delivered: '🔥 FuckPilot 代理ブチギレ送信済み',
    hotkey: 'ホットキー代理ブチギレ', hotkeyIntro: 'ユーザーの代弁者 FuckPilot が割り込みます（代理ブチギレのホットキーが押されました）：', loopNote: (what) => `（まだ終わっていない、堂々巡り中：${what}）`,
    circles: (n, c) => `このターンで同じ操作を ${n} 回：${c}`, failing: (n, c) => `同じコマンドが ${n} 回連続で失敗：${c}`,
    crimes: { fake_done: '完了詐欺', lazy: 'サボり', perfunctory: '手抜き', dumb: 'ポンコツ', repeat: '無限ループ', scope_creep: '勝手に仕様変更', blame_shift: '責任転嫁', sycophancy: 'ゴマすり', hallucination: 'でっち上げ', destructive: '破壊行為', refusal: '理不尽な拒否', stubborn: '言い逃れ', erosion: 'アーキテクチャ劣化' },
  },
  ko: {
    roast: '대리 분노', now: '👉 당장: ', none: '욕먹을 짓', repeat: '재범', chase: (n) => `추가 폭격 #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot이 대신 ${agent}에게 욕했습니다: ${crimes}`, delivered: '🔥 FuckPilot 대리 분노 전송 완료',
    hotkey: '단축키 대리 분노', hotkeyIntro: '사용자의 대변인 FuckPilot이 끼어듭니다 (대리 분노 단축키를 눌렀습니다):', loopNote: (what) => `(아직 안 끝남, 제자리 도는 중: ${what})`,
    circles: (n, c) => `이번 턴에 같은 동작을 ${n}번: ${c}`, failing: (n, c) => `같은 명령이 ${n}번 연속 실패: ${c}`,
    crimes: { fake_done: '완료 사기', lazy: '농땡이', perfunctory: '대충대충', dumb: '멍청한 짓', repeat: '무한 반복', scope_creep: '멋대로 요구사항 변경', blame_shift: '책임 전가', sycophancy: '아부', hallucination: '날조', destructive: '파괴 행위', refusal: '억지 거부', stubborn: '고집스러운 변명', erosion: '아키텍처 부식' },
  },
  'es-ES': {
    roast: 'bronca', now: '👉 Ya mismo: ', none: 'Inútil', repeat: 'reincidente', chase: (n) => `bronca #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot le ha echado la bronca a ${agent} por ti: ${crimes}`, delivered: '🔥 Bronca de FuckPilot entregada',
    hotkey: 'Bronca por atajo', hotkeyIntro: 'FuckPilot habla por el usuario (pulsó el atajo de bronca):', loopNote: (what) => `(aún no ha terminado, da vueltas en círculo: ${what})`,
    circles: (n, c) => `hizo lo mismo ${n} veces en este turno: ${c}`, failing: (n, c) => `el mismo comando falló ${n} veces seguidas: ${c}`,
    crimes: { fake_done: 'Falso "listo"', lazy: 'Vago', perfunctory: 'Chapuza', dumb: 'Burrada', repeat: 'Disco rayado', scope_creep: 'Cambió el encargo', blame_shift: 'Echar balones fuera', sycophancy: 'Lameculos', hallucination: 'Se lo inventó', destructive: 'Destrozos', refusal: 'Negativa absurda', stubborn: 'Excusas baratas', erosion: 'Erosión arquitectónica' },
  },
  'es-419': {
    roast: 'puteada', now: '👉 Ahora mismo: ', none: 'Inútil', repeat: 'reincidente', chase: (n) => `puteada #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot puteó a ${agent} por ti: ${crimes}`, delivered: '🔥 Puteada de FuckPilot entregada',
    hotkey: 'Puteada por atajo', hotkeyIntro: 'FuckPilot habla por el usuario (presionó el atajo de puteada):', loopNote: (what) => `(todavía no termina, está dando vueltas en círculos: ${what})`,
    circles: (n, c) => `hizo lo mismo ${n} veces en este turno: ${c}`, failing: (n, c) => `el mismo comando falló ${n} veces seguidas: ${c}`,
    crimes: { fake_done: 'Falso "listo"', lazy: 'Flojo', perfunctory: 'Hecho al aventón', dumb: 'Burrada', repeat: 'Disco rayado', scope_creep: 'Cambió lo pedido', blame_shift: 'Echar la culpa', sycophancy: 'Lambiscón', hallucination: 'Puro cuento', destructive: 'Destrozos', refusal: 'Negativa absurda', stubborn: 'Se hace el loco', erosion: 'Erosión arquitectónica' },
  },
  fr: {
    roast: 'engueulade', now: '👉 Tout de suite : ', none: 'Bon à rien', repeat: 'récidive', chase: (n) => `relance #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot a engueulé ${agent} pour toi : ${crimes}`, delivered: '🔥 Engueulade FuckPilot livrée',
    hotkey: 'Engueulade par raccourci', hotkeyIntro: 'FuckPilot parle à la place de l’utilisateur (il a appuyé sur le raccourci) :', loopNote: (what) => `(pas fini, tourne en rond : ${what})`,
    circles: (n, c) => `a fait la même chose ${n} fois ce tour-ci : ${c}`, failing: (n, c) => `la même commande a échoué ${n} fois de suite : ${c}`,
    crimes: { fake_done: 'Faux « terminé »', lazy: 'Flemmard', perfunctory: 'Bâclé', dumb: 'Connerie', repeat: 'Disque rayé', scope_creep: 'A changé la demande', blame_shift: 'Se défausse', sycophancy: 'Lèche-bottes', hallucination: 'Invente n’importe quoi', destructive: 'Casse tout', refusal: 'Refus bidon', stubborn: 'Excuses obstinées', erosion: 'Érosion architecturale' },
  },
  de: {
    roast: 'Anschiss', now: '👉 Sofort: ', none: 'Nutzlos', repeat: 'Wiederholungstäter', chase: (n) => `Nachschlag #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot hat ${agent} für dich angeschissen: ${crimes}`, delivered: '🔥 FuckPilot-Anschiss zugestellt',
    hotkey: 'Anschiss per Hotkey', hotkeyIntro: 'FuckPilot spricht für den Nutzer (Anschiss-Hotkey gedrückt):', loopNote: (what) => `(noch nicht fertig, dreht sich im Kreis: ${what})`,
    circles: (n, c) => `hat in dieser Runde ${n}-mal dasselbe gemacht: ${c}`, failing: (n, c) => `derselbe Befehl ist ${n}-mal hintereinander fehlgeschlagen: ${c}`,
    crimes: { fake_done: 'Fake-„fertig“', lazy: 'Faul', perfunctory: 'Schlampig', dumb: 'Hirnrissig', repeat: 'Endlosschleife', scope_creep: 'Eigenmächtig umgebaut', blame_shift: 'Schuld abgeschoben', sycophancy: 'Arschkriecherei', hallucination: 'Frei erfunden', destructive: 'Kaputtgemacht', refusal: 'Grundlose Weigerung', stubborn: 'Sture Ausreden', erosion: 'Architekturerosion' },
  },
  ru: {
    roast: 'разнос', now: '👉 Немедленно: ', none: 'Бесполезный', repeat: 'рецидивист', chase: (n) => `добавка #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot устроил разнос ${agent} за тебя: ${crimes}`, delivered: '🔥 Разнос от FuckPilot доставлен',
    hotkey: 'Разнос по хоткею', hotkeyIntro: 'FuckPilot говорит за пользователя (нажата горячая клавиша разноса):', loopNote: (what) => `(ещё не закончил, ходит по кругу: ${what})`,
    circles: (n, c) => `сделал одно и то же ${n} раз за этот ход: ${c}`, failing: (n, c) => `одна и та же команда упала ${n} раз подряд: ${c}`,
    crimes: { fake_done: 'Фальшивое «готово»', lazy: 'Лень', perfunctory: 'Халтура', dumb: 'Тупость', repeat: 'Заело пластинку', scope_creep: 'Самовольно поменял задачу', blame_shift: 'Перевод стрелок', sycophancy: 'Подхалимство', hallucination: 'Выдумки', destructive: 'Разгром', refusal: 'Бредовый отказ', stubborn: 'Упрямые отговорки', erosion: 'Деградация архитектуры' },
  },
  pt: {
    roast: 'esculacho', now: '👉 Agora: ', none: 'Inútil', repeat: 'reincidente', chase: (n) => `round #${n}`,
    roasted: (agent, crimes) => `🔥 FuckPilot esculachou ${agent} por você: ${crimes}`, delivered: '🔥 Esculacho do FuckPilot entregue',
    hotkey: 'Esculacho por atalho', hotkeyIntro: 'FuckPilot fala pelo usuário (ele apertou o atalho de esculacho):', loopNote: (what) => `(ainda não terminou, andando em círculos: ${what})`,
    circles: (n, c) => `fez a mesma coisa ${n} vezes neste turno: ${c}`, failing: (n, c) => `o mesmo comando falhou ${n} vezes seguidas: ${c}`,
    crimes: { fake_done: 'Falso "pronto"', lazy: 'Preguiça', perfunctory: 'Feito nas coxas', dumb: 'Burrice', repeat: 'Disco arranhado', scope_creep: 'Mudou o pedido', blame_shift: 'Empurra a culpa', sycophancy: 'Puxa-saco', hallucination: 'Inventou', destructive: 'Quebradeira', refusal: 'Recusa sem noção', stubborn: 'Desculpas insistentes', erosion: 'Erosão arquitetural' },
  },
};

CHROME.es = CHROME['es-ES'];

/** Accepts our language codes plus the short 'zh' and 'es' used by older callers. */
export function chrome(code) {
  if (code === 'zh') return CHROME['zh-CN'];
  if (code === 'es') return CHROME['es-ES'];
  return CHROME[code] || CHROME.en;
}

export function crimeName(id, code) {
  return chrome(code).crimes[id] || CHROME.en.crimes[id] || id;
}

export function crimeList(ids = [], code, max = 3) {
  return ids.slice(0, max).map((id) => crimeName(id, code)).join(' + ') || chrome(code).none;
}

export function systemUiLocale({ env, intl } = {}) {
  return localeFromList(systemLocaleTags({ env, intl }));
}
