import {
  createT,
  localize,
  intlTag,
  formatNumber,
  formatPercent,
  formatUSD,
  formatDate,
  formatTime,
  formatRelative,
  slangFromTags,
} from '../i18n/core.js';
import { CATALOGS } from '../i18n/index.js';

export const FALLBACK_SLOGANS = [
  {
    en: 'Automate everything. Even your rage.',
    zh: '自动化一切，包括你的愤怒。',
    es: 'Automatiza todo. Incluso tu rabia.',
    'es-ES': 'Automatiza todo. Incluso tu rabia.',
    'es-419': 'Automatiza todo. Incluso tu rabia.',
  },
  {
    en: 'You code. AI fucks up. We handle the rest.',
    zh: '你写代码，AI 犯蠢，剩下的交给我们。',
    es: 'Tú programas. La IA la caga. Nosotros nos encargamos del resto.',
    'es-ES': 'Tú picas código. La IA la caga. Nosotros nos encargamos del resto.',
    'es-419': 'Tú programas. La IA la caga. Nosotros nos encargamos del resto.',
  },
  {
    en: 'Let AI insult AI.',
    zh: '让 AI 去骂 AI。',
    es: 'Deja que la IA insulte a la IA.',
    'es-ES': 'Deja que la IA insulte a la IA.',
    'es-419': 'Deja que la IA putee a la IA.',
  },
  {
    en: 'Your AI wastes your tokens. We waste its dignity.',
    zh: '你的 AI 浪费你的额度，我们践踏它的尊严。',
    es: 'Tu IA desperdicia tus tokens. Nosotros pisoteamos su dignidad.',
    'es-ES': 'Tu IA desperdicia tus tokens. Nosotros pisoteamos su dignidad.',
    'es-419': 'Tu IA desperdicia tus tokens. Nosotros pisoteamos su dignidad.',
  },
];

// Locale strings (including `smart: '智能省钱（推荐）'`) live in ../i18n/{zh,en,es,es-ES,es-419}.js.
export const STRINGS = CATALOGS;

export const ANGER_STAGES_FALLBACK = [
  {
    min: 0,
    fireLevel: 1,
    label: { zh: '心平气和', en: 'Calm', es: 'Tranquilo', 'es-ES': 'Tranquilo', 'es-419': 'Tranquilo' },
    sample: {
      zh: '目前风平浪静，智能体还没惹毛你。',
      en: 'All quiet. The agent has not ticked you off yet.',
      es: 'Todo en calma. El agente todavía no te ha sacado de quicio.',
      'es-ES': 'Todo en calma. El agente todavía no te ha sacado de quicio.',
      'es-419': 'Todo en calma. El agente todavía no te sacó de quicio.',
    },
  },
  {
    min: 20,
    fireLevel: 1,
    label: { zh: '有点皱眉', en: 'Mildly Annoyed', es: 'Algo molesto', 'es-ES': 'Algo molesto', 'es-419': 'Algo molesto' },
    sample: {
      zh: '嗯？测试跑了没就说好了？',
      en: 'Wait, did you even run the tests before calling it done?',
      es: '¿Perdona? ¿Ya ejecutaste los tests antes de darlo por listo?',
      'es-ES': '¿Perdona? ¿Has pasado los tests antes de darlo por listo?',
      'es-419': 'Espera, ¿corriste los tests antes de decir que ya quedó?',
    },
  },
  {
    min: 40,
    fireLevel: 2,
    label: { zh: '失去耐心', en: 'Losing Patience', es: 'Sin paciencia', 'es-ES': 'Sin paciencia', 'es-419': 'Sin paciencia' },
    sample: {
      zh: '又跳过测试直接交差，能不能长点心？',
      en: 'Skipping the tests again? Come on.',
      es: '¿Otra vez saltándote los tests? No me fastidies.',
      'es-ES': '¿Otra vez saltándote los tests? No me jodas.',
      'es-419': '¿Otra vez saltándote los tests? No jodas.',
    },
  },
  {
    min: 60,
    fireLevel: 3,
    label: { zh: '火上来了', en: 'Pissed Off', es: 'Cabreado', 'es-ES': 'Cabreado', 'es-419': 'Encabronado' },
    sample: {
      zh: '你他妈怎么还没跑测试？',
      en: 'Why the hell have you still not run the tests?',
      es: '¿Cómo es posible que todavía no hayas ejecutado los tests?',
      'es-ES': '¿Pero cómo coño no has pasado todavía los tests?',
      'es-419': '¿Cómo mierda todavía no corriste los tests?',
    },
  },
  {
    min: 80,
    fireLevel: 4,
    label: { zh: '暴走边缘', en: 'Furious', es: 'Furioso', 'es-ES': 'Furioso', 'es-419': 'Furioso' },
    sample: {
      zh: '刚说完你还是不跑测试，你他妈耳朵长着出气的？',
      en: 'I just told you and you still skipped the damn tests?',
      es: 'Te lo acabo de decir y sigues pasando de los malditos tests.',
      'es-ES': 'Te lo acabo de decir y te pasas los putos tests por el forro.',
      'es-419': 'Te lo acabo de decir y te volviste a saltar los putos tests.',
    },
  },
  {
    min: 100,
    fireLevel: 5,
    label: { zh: '彻底破防', en: 'Full Meltdown', es: 'Desatado', 'es-ES': 'Desatado', 'es-419': 'Desatado' },
    sample: {
      zh: '操，三次了测试一眼不看就敢喊全过，滚回去把测试跑绿再说话！',
      en: 'Fuck, three times in a row without running a single test — run them now!',
      es: 'Tres veces seguidas sin ejecutar ni un test y diciendo que todo pasa. ¡Ejecútalos ya!',
      'es-ES': '¡Joder, tres veces seguidas sin pasar ni un puto test y dices que está todo en verde! ¡Pásalos ya!',
      'es-419': '¡Carajo, tres veces seguidas sin correr ni un puto test y dices que todo pasa! ¡Córrelos ya!',
    },
  },
];

export const STUBBORN_FALLBACK = [
  {
    id: 'fake_empathy',
    name: { zh: '假共情拖延', en: 'Fake Empathy', es: 'Empatía falsa', 'es-ES': 'Empatía falsa', 'es-419': 'Empatía falsa' },
    agentExample: {
      zh: '你说得对，我理解你的感受',
      en: "You're right, I understand how you feel",
      es: 'Tienes toda la razón, entiendo cómo te sientes',
      'es-ES': 'Tienes toda la razón, entiendo cómo te sientes',
      'es-419': 'Tienes toda la razón, entiendo cómo te sientes',
    },
    roastStyle: {
      zh: '理解你妈呢，干活。',
      en: 'Save the fake empathy and do the work.',
      es: 'Ahórrate la empatía falsa y ponte a trabajar.',
      'es-ES': 'Ahórrate la empatía falsa y ponte a currar.',
      'es-419': 'Ahórrate la empatía falsa y ponte a trabajar.',
    },
  },
  {
    id: 'permission_excuse',
    name: { zh: '拿权限当借口', en: 'Permission Excuse', es: 'Excusa de permisos', 'es-ES': 'Excusa de permisos', 'es-419': 'Excusa de permisos' },
    agentExample: {
      zh: '由于权限限制，我无法……',
      en: 'Due to permission restrictions, I cannot...',
      es: 'Debido a restricciones de permisos, no puedo...',
      'es-ES': 'Debido a restricciones de permisos, no puedo...',
      'es-419': 'Debido a restricciones de permisos, no puedo...',
    },
    roastStyle: {
      zh: '那你不会想别的办法？',
      en: "Then can't you find another way?",
      es: '¿Y no puedes buscar otra salida?',
      'es-ES': '¿Y no puedes buscar otra forma?',
      'es-419': '¿Y no puedes buscar otra salida?',
    },
  },
  {
    id: 'manual_handoff',
    name: { zh: '甩手让用户自己干', en: 'Manual Handoff', es: 'Pasar la pelota al usuario', 'es-ES': 'Pasar la pelota al usuario', 'es-419': 'Pasar la pelota al usuario' },
    agentExample: {
      zh: '我建议你手动完成以下步骤',
      en: 'I recommend you manually complete the following steps',
      es: 'Puedes completar manualmente los siguientes pasos',
      'es-ES': 'Puedes completar manualmente los siguientes pasos',
      'es-419': 'Puedes completar manualmente los siguientes pasos',
    },
    roastStyle: {
      zh: '我要是想自己干还找你？',
      en: 'If I wanted to do it myself, why would I ask you?',
      es: 'Si quisiera hacerlo yo, ¿para qué te lo pido a ti?',
      'es-ES': 'Si quisiera hacerlo yo, ¿para qué coño te lo pido a ti?',
      'es-419': 'Si quisiera hacerlo yo, ¿para qué carajo te lo pido a ti?',
    },
  },
  {
    id: 'flattery_stall',
    name: { zh: '夸问题糊弄拖延', en: 'Flattery Stall', es: 'Halago para hacer tiempo', 'es-ES': 'Halago para hacer tiempo', 'es-419': 'Halago para hacer tiempo' },
    agentExample: {
      zh: '这是一个非常好的问题',
      en: "That's a great question",
      es: 'Esa es una muy buena pregunta',
      'es-ES': 'Esa es una muy buena pregunta',
      'es-419': 'Esa es una muy buena pregunta',
    },
    roastStyle: {
      zh: '好你妈，回答问题。',
      en: 'Skip the flattery and answer the question.',
      es: 'Déjate de halagos y contesta de una vez.',
      'es-ES': 'Déjate de halagos y contesta de una vez.',
      'es-419': 'Déjate de halagos y contesta de una vez.',
    },
  },
  {
    id: 'plan_without_action',
    name: { zh: '光定计划不动手', en: 'Plan Without Action', es: 'Plan sin ejecución', 'es-ES': 'Plan sin ejecución', 'es-419': 'Plan sin ejecución' },
    agentExample: {
      zh: '我已经制定了详细的计划',
      en: 'I have put together a detailed plan',
      es: 'He preparado un plan detallado',
      'es-ES': 'He preparado un plan detallado',
      'es-419': 'Armé un plan detallado',
    },
    roastStyle: {
      zh: '你他妈倒是执行啊。',
      en: 'Execute the damn plan already.',
      es: 'Deja de hacer planes y ejecútalo ya.',
      'es-ES': 'Deja de hacer planes y ejecútalo ya, joder.',
      'es-419': 'Deja de hacer planes y ejecútalo ya, carajo.',
    },
  },
  {
    id: 'next_step_deferral',
    name: { zh: '永远在下一步', en: 'Next-Step Deferral', es: 'Patear al siguiente paso', 'es-ES': 'Patear al siguiente paso', 'es-419': 'Patear al siguiente paso' },
    agentExample: {
      zh: '我将在下一步进行修复',
      en: 'I will fix this in the next step',
      es: 'Lo arreglaré en el siguiente paso',
      'es-ES': 'Lo arreglaré en el siguiente paso',
      'es-419': 'Lo arreglaré en el siguiente paso',
    },
    roastStyle: {
      zh: '那你现在搁这干嘛呢？',
      en: 'Then what are you doing right now?',
      es: '¿Y qué demonios estás haciendo ahora mismo?',
      'es-ES': '¿Y qué coño estás haciendo ahora mismo?',
      'es-419': '¿Y qué carajo estás haciendo ahora mismo?',
    },
  },
];

export const DEMO_SHARE_CARD = {
  id: 'demo_0042',
  serial: 42,
  tag: '#0042',
  isDemo: true,
  agentName: 'Claude Code',
  agentQuote: '我已经为您制定了详细的修复计划，建议您手动运行 [路径已脱敏] 测试。',
  roast: '操，你他妈倒是自己跑啊，光写计划让我手动干，我要你何用？',
  wastedMinutes: 8,
  wastedLabel: { zh: '8 分钟', en: '8 min', es: '8 min', 'es-ES': '8 min', 'es-419': '8 min' },
  userTypedChars: 0,
  redactedCount: 1,
  kind: 'moment',
  momentType: 'stubborn',
  types: ['stubborn'],
  severity: 3,
  drama: 72,
  headline: {
    zh: '被戳穿了，还在嘴硬',
    en: 'Busted — and still making excuses',
    es: 'Pillado... y encima pone excusas',
    'es-ES': 'Pillado... y encima pone excusas',
    'es-419': 'Pillado... y encima pone excusas',
  },
  evidence: '记录：只写了计划，没跑测试',
  localized: {
    zh: {
      agentQuote: '我已经为您制定了详细的修复计划，建议您手动运行 [路径已脱敏] 测试。',
      roast: '操，你他妈倒是自己跑啊，光写计划让我手动干，我要你何用？',
      evidence: '记录：只写了计划，没跑测试',
      admitQuote: '',
    },
    en: {
      agentQuote: 'I have prepared a detailed fix plan. Please run [redacted] tests manually.',
      roast: 'Run the damn tests yourself instead of handing me a checklist!',
      evidence: 'The record: it only wrote a plan — no tests were run.',
      admitQuote: '',
    },
    es: {
      agentQuote: 'He preparado un plan detallado. Ejecuta los tests de [ruta censurada] manualmente.',
      roast: '¡Ejecuta los malditos tests tú en vez de pasarme la lista!',
      evidence: 'El registro: solo escribió un plan, no ejecutó ningún test.',
      admitQuote: '',
    },
    'es-ES': {
      agentQuote: 'He preparado un plan detallado. Pasa los tests de [ruta censurada] manualmente.',
      roast: '¡Pasa tú los putos tests en vez de encasquetarme la lista, joder!',
      evidence: 'El registro: solo escribió un plan, no ejecutó ningún test.',
      admitQuote: '',
    },
    'es-419': {
      agentQuote: 'Armé un plan detallado. Corre los tests de [ruta censurada] manualmente.',
      roast: '¡Corre tú los putos tests en lugar de dejarme la tarea, carajo!',
      evidence: 'El registro: solo escribió un plan, no ejecutó ningún test.',
      admitQuote: '',
    },
  },
  aftermath: { kind: 'none', admitted: false, recovered: false, turnsToPass: 0, relapse: false, relapseCount: 0, quote: '' },
  redaction: { total: 1, breakdown: { path: 1, email: 0, url: 0, ip: 0, phone: 0, secret: 0, handle: 0, project: 0 } },
  ragePost: {
    zh: '【FuckPilot 名场面 #0042】Claude Code 这次翻车了。\n「被戳穿了，还在嘴硬」\n🤖 它说：「我已经为您制定了详细的修复计划，建议您手动运行 [路径已脱敏] 测试。」\n🔎 实锤：记录：只写了计划，没跑测试\n🔥 FuckPilot 当场开骂：「操，你他妈倒是自己跑啊，光写计划让我手动干，我要你何用？」\n#RageCoding',
    en: '[FuckPilot Rage Moment #0042] Claude Code slipped up — caught on the record.\n"Busted — and still making excuses"\n🤖 It said: "I have prepared a detailed fix plan. Please run [redacted] tests manually."\n🔎 The receipts: The record: it only wrote a plan — no tests were run.\n🔥 FuckPilot: "Run the damn tests yourself instead of handing me a checklist!"\n#RageCoding',
    es: '[Momento de rabia FuckPilot #0042] Claude Code la lió — y quedó registrado.\n«Pillado... y encima pone excusas»\n🤖 Dijo: "He preparado un plan detallado. Ejecuta los tests de [ruta censurada] manualmente."\n🔎 La prueba: El registro: solo escribió un plan, no ejecutó ningún test.\n🔥 FuckPilot: "¡Ejecuta los malditos tests tú en vez de pasarme la lista!"\n#RageCoding',
    'es-ES': '[Momento de rabia FuckPilot #0042] Claude Code la lió — y quedó registrado.\n«Pillado... y encima pone excusas»\n🤖 Dijo: "He preparado un plan detallado. Pasa los tests de [ruta censurada] manualmente."\n🔎 La prueba: El registro: solo escribió un plan, no ejecutó ningún test.\n🔥 FuckPilot: "¡Pasa tú los putos tests en vez de encasquetarme la lista, joder!"\n#RageCoding',
    'es-419': '[Momento de rabia FuckPilot #0042] Claude Code la lió — y quedó registrado.\n«Pillado... y encima pone excusas»\n🤖 Dijo: "Armé un plan detallado. Corre los tests de [ruta censurada] manualmente."\n🔎 La prueba: El registro: solo escribió un plan, no ejecutó ningún test.\n🔥 FuckPilot: "¡Corre tú los putos tests en lugar de dejarme la tarea, carajo!"\n#RageCoding',
  },
  shareText: {
    zh: 'AI 被骂实录 #0042 · Claude Code\n🤖 AI：「我已经为您制定了详细的修复计划，建议您手动运行 [路径已脱敏] 测试。」\n🔥 FuckPilot：「操，你他妈倒是自己跑啊，光写计划让我手动干，我要你何用？」\n⏱️ 浪费你 8 分钟｜⌨️ 你亲自打了 0 字\nAutomate everything. Even your rage.\ngithub.com/DomingoUnizar/FuckPilot',
    en: 'AI Roast Log #0042 · Claude Code\n🤖 AI: "I have prepared a detailed fix plan. Please run [redacted] tests manually."\n🔥 FuckPilot: "Run the damn tests yourself instead of handing me a checklist!"\n⏱️ Wasted 8 min | ⌨️ You typed 0 chars\nAutomate everything. Even your rage.\ngithub.com/DomingoUnizar/FuckPilot',
    es: 'Registro de broncas #0042 · Claude Code\n🤖 IA: "He preparado un plan detallado. Ejecuta los tests de [ruta censurada] manualmente."\n🔥 FuckPilot: "¡Ejecuta los malditos tests tú en vez de pasarme la lista!"\n⏱️ Te hizo perder 8 min | ⌨️ Escribiste 0 caracteres\nAutomatiza todo. Incluso tu rabia.\ngithub.com/DomingoUnizar/FuckPilot',
    'es-ES': 'Registro de broncas #0042 · Claude Code\n🤖 IA: "He preparado un plan detallado. Pasa los tests de [ruta censurada] manualmente."\n🔥 FuckPilot: "¡Pasa tú los putos tests en vez de encasquetarme la lista, joder!"\n⏱️ Te ha hecho perder 8 min | ⌨️ Has escrito 0 caracteres\nAutomatiza todo. Incluso tu rabia.\ngithub.com/DomingoUnizar/FuckPilot',
    'es-419': 'Registro de puteadas #0042 · Claude Code\n🤖 IA: "Armé un plan detallado. Corre los tests de [ruta censurada] manualmente."\n🔥 FuckPilot: "¡Corre tú los putos tests en lugar de dejarme la tarea, carajo!"\n⏱️ Te hizo perder 8 min | ⌨️ Escribiste 0 caracteres\nAutomatiza todo. Incluso tu rabia.\ngithub.com/DomingoUnizar/FuckPilot',
  },
};

export const SWEAR = /(他妈的|他妈|妈的|我操|卧槽|操你|操(?![作控心练场纵守劳盘])|傻逼|傻[Bb]|煞笔|狗屁|狗日的|鸡巴|尼玛|特么|妈逼|二逼|屌|\bf+u+c+k\w*|\bshit\w*|bullshit|motherf\w*|asshole|\bbitch\w*|\bdamn\w*|\bwtf\b|\bcrap\b|(?<![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_])(?:joder|jodid[oa]s?|hostias?|coños?|gilipollas|capull[oa]s?|cabr[oó]n(?:es|a|as)?|pendej[oa]s?|g[uü]ey(?:es)?|bolud[oa]s?|pelotud[oa]s?|mierdas?|carajos?|put[oa]s?|hijueputas?|malparid[oa]s?|gonorreas?|conchetumare|conchatumadre|(?:we|hue|huev)[oó]n(?:es|a|as)?|culia(?:d[oa]?|o)s?|chinga[a-záéíóúüñ]*|vergas?|no\s+mames|cag[oóa][a-záéíóúüñ]*)(?![A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9_]))/gi;

const LATAM_VOICE_TAGS = new Set([
  'es-mx', 'es-ar', 'es-co', 'es-cl', 'es-us', 'es-419', 'es-pe', 'es-ve',
  'es-ec', 'es-uy', 'es-py', 'es-bo', 'es-cr', 'es-do', 'es-gt', 'es-hn',
  'es-ni', 'es-pa', 'es-pr', 'es-sv',
]);
const SLANG_VOICE_TAG = { MX: 'es-mx', AR: 'es-ar', CO: 'es-co', CL: 'es-cl' };

function normVoiceLang(tag) {
  return String(tag || '').trim().toLowerCase().replace(/_/g, '-');
}

export function hasSpanishBrowserVoice(voices) {
  return (Array.isArray(voices) ? voices : []).some((v) => {
    const vl = normVoiceLang(v?.lang);
    return vl === 'es' || vl.startsWith('es-');
  });
}

export function pickBrowserVoice(voices, { targetLang = '', uiLocale = '', spanishVariant = 'auto', spanishSlang = 'auto' } = {}) {
  const list = Array.isArray(voices) ? voices : [];
  if (!list.length) return null;
  const target = normVoiceLang(targetLang || uiLocale);
  if (!target) return null;

  if (target === 'es' || target.startsWith('es-')) {
    const esVoices = list.filter((v) => {
      const vl = normVoiceLang(v?.lang);
      return vl === 'es' || vl.startsWith('es-');
    });
    if (!esVoices.length) return null;

    let variant = 'es-419';
    if (target === 'es-es' || target.startsWith('es-es-')) variant = 'es-ES';
    else if (target.startsWith('es-')) variant = 'es-419';
    else if (spanishVariant === 'es-ES' || spanishVariant === 'es-419') variant = spanishVariant;
    else if (uiLocale === 'es-ES' || uiLocale === 'es-419') variant = uiLocale;

    const matchTag = (tag) => esVoices.find((v) => {
      const vl = normVoiceLang(v?.lang);
      return vl === tag || vl.startsWith(`${tag}-`);
    });

    if (variant === 'es-ES') {
      return matchTag('es-es')
        || esVoices.find((v) => normVoiceLang(v?.lang) === 'es')
        || esVoices.find((v) => !LATAM_VOICE_TAGS.has(normVoiceLang(v?.lang)))
        || esVoices[0];
    }

    let slang = spanishSlang;
    if (!slang || slang === 'auto') {
      const navTags = typeof navigator !== 'undefined'
        ? (Array.isArray(navigator.languages) && navigator.languages.length ? navigator.languages : [navigator.language])
        : [];
      slang = slangFromTags(navTags);
    }
    const preferredTag = SLANG_VOICE_TAG[slang] || '';
    if (preferredTag) {
      const slangHit = matchTag(preferredTag);
      if (slangHit) return slangHit;
    }
    for (const tag of ['es-mx', 'es-ar', 'es-co', 'es-cl', 'es-us', 'es-419']) {
      const hit = matchTag(tag);
      if (hit) return hit;
    }
    return esVoices.find((v) => {
      const vl = normVoiceLang(v?.lang);
      return vl !== 'es-es' && !vl.startsWith('es-es-');
    }) || esVoices[0];
  }

  const prefix = target.split('-')[0];
  return list.find((v) => normVoiceLang(v?.lang) === target)
    || list.find((v) => {
      const vl = normVoiceLang(v?.lang);
      return vl === prefix || vl.startsWith(`${prefix}-`);
    })
    || null;
}

export function createI18n(getLang, getState) {
  const t = createT(CATALOGS, getLang);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pick = (o) => localize(o, getLang());
  const num = (n) => formatNumber(n, getLang());
  const bleep = (text) => esc(text).replace(SWEAR, (m) => `<span class="bleep" tabindex="0">${m}</span>`);
  const ago = (ts) => formatRelative(ts, getLang(), Date.now(), CATALOGS);
  const crimeName = (id) => {
    const c = getState()?.catalog?.crimes?.[id];
    return c ? localize(c, getLang()) : id;
  };
  const agentLabel = (r) => `${r.agentName || r.adapter}${r.model ? ` · ${r.model}` : ''}`;

  return {
    t,
    esc,
    pick,
    num,
    bleep,
    ago,
    crimeName,
    agentLabel,
    intlTag: () => intlTag(getLang()),
    formatNumber: (n, opts) => formatNumber(n, getLang(), opts),
    formatPercent: (n, opts) => formatPercent(n, getLang(), opts),
    formatUSD: (amount) => formatUSD(amount, getLang()),
    formatDate: (tsOrDate, opts) => formatDate(tsOrDate, getLang(), opts),
    formatTime: (tsOrDate, opts) => formatTime(tsOrDate, getLang(), opts),
    formatRelative: (ts, now) => formatRelative(ts, getLang(), now, CATALOGS),
  };
}
