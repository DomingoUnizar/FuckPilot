// Single source of truth for FuckPilot's community program.
// Consumed by the dashboard (Community tab), the CLI (`fuckpilot community`), the website
// (/community/ in en, zh and es) and scripts/community-sync.mjs, which regenerates
// CONTRIBUTORS.md, docs/ROADMAP*.md and .github/labels.yml. Edit here, then run
// `node scripts/community-sync.mjs`. Plain data only: no imports, no DOM, no Node APIs.

export const COMMUNITY_LOCALES = ['zh', 'en', 'es'];

export const REPO = 'https://github.com/DomingoUnizar/FuckPilot';
export const SITE = 'https://fuckpilot.todomingo.company';

const q = (label) => `${REPO}/issues?q=${encodeURIComponent(`is:issue is:open label:"${label}"`)}`;
const form = (template) => `${REPO}/issues/new?template=${template}`;

export const LINKS = {
  repo: REPO,
  discussions: `${REPO}/discussions`,
  showAndTell: `${REPO}/discussions/categories/show-and-tell`,
  ideas: `${REPO}/discussions/categories/ideas`,
  qa: `${REPO}/discussions/categories/q-a`,
  goodFirstIssues: q('good first issue'),
  noCodeIssues: q('no-code'),
  helpWanted: q('help wanted'),
  roadmapIssues: q('roadmap'),
  contributorsGraph: `${REPO}/graphs/contributors`,
  pulls: `${REPO}/pulls`,
  forms: {
    bug: form('bug_report.yml'),
    translation: form('translation.yml'),
    persona: form('persona_pack.yml'),
    compatibility: form('adapter_evidence.yml'),
    design: form('design_feedback.yml'),
    feature: form('feature_request.yml'),
  },
};

// Per-language documents in the repository.
export const DOCS = {
  contributing: { en: 'CONTRIBUTING.md', zh: 'CONTRIBUTING.zh-CN.md', es: 'CONTRIBUTING.es.md' },
  roadmap: { en: 'docs/ROADMAP.md', zh: 'docs/ROADMAP.zh-CN.md', es: 'docs/ROADMAP.es.md' },
  openSource: { en: 'docs/community/open-source-and-commercial.md', zh: 'docs/community/open-source-and-commercial.zh-CN.md', es: 'docs/community/open-source-and-commercial.es.md' },
  conduct: { en: 'CODE_OF_CONDUCT.md', zh: 'CODE_OF_CONDUCT.md', es: 'CODE_OF_CONDUCT.md' },
};

export function docUrl(doc, lang) {
  const file = DOCS[doc]?.[pickLang(lang)] || DOCS[doc]?.en;
  return `${REPO}/blob/main/${file}`;
}

/** The RageCoding wall (破防墙) on the website, in the visitor's language. */
export function siteRageUrl(lang, hash = '') {
  const prefix = { en: '', zh: '/zh', es: '/es' }[pickLang(lang)];
  return `${SITE}${prefix}/rage/${hash ? `#${hash}` : ''}`;
}

/** Where a way-to-help links: a localized website page when it has one, otherwise its GitHub link. */
export function wayHref(way, lang) {
  if (way.site === 'rage') return siteRageUrl(lang, 'submit');
  return way.href;
}

export function siteCommunityUrl(lang, hash = '') {
  const prefix = { en: '', zh: '/zh', es: '/es' }[pickLang(lang)];
  return `${SITE}${prefix}/community/${hash ? `#${hash}` : ''}`;
}

// zh-CN, zh-Hans → zh; es-ES, es-419 → es; anything else → en.
export function pickLang(lang) {
  const raw = String(lang || '').toLowerCase();
  if (raw.startsWith('zh')) return 'zh';
  if (raw.startsWith('es')) return 'es';
  return 'en';
}

export function text(value, lang) {
  if (value == null || typeof value === 'string') return value ?? '';
  return value[pickLang(lang)] ?? value.en ?? '';
}

// 24×24 stroke icons, currentColor. Shared by the dashboard and the website.
export const ICONS = {
  translate: '<path d="M4 5h8M8 3v2M10.5 5c-.6 3.6-3 6.4-6.5 8"/><path d="M6 8.5c1.1 2 2.8 3.5 4.8 4.4"/><path d="M13 21l4-10 4 10M14.4 17.5h5.2"/>',
  persona: '<path d="M12 2.5c1 4.5 6 7 6 12.3A6 6 0 0 1 12 21a6 6 0 0 1-6-6.1c0-2.8 1.3-4.7 3-6 .1 1.9 1 3.3 2.4 3.9C10.7 9.3 11 5.9 12 2.5z"/>',
  moments: '<path d="M20 12a8 8 0 0 1-11.6 7.1L4 20l1-4.2A8 8 0 1 1 20 12z"/>',
  develop: '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 6l-3 12"/>',
  report: '<circle cx="12" cy="14" r="6"/><path d="M12 8V4.5M8.5 9.5 6 7M15.5 9.5 18 7M9.5 14h.01M14.5 14h.01M10.5 17h3"/>',
  contributors: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.6 2.7-6 6-6s6 2.4 6 6"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14c2.6.2 4.5 2.3 4.5 5.5"/>',
  test: '<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>',
  design: '<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 2-2 0-1.4-1-1.6-1-3 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4C21 6.4 17 3 12 3z"/><circle cx="7.5" cy="11" r="1"/><circle cx="10" cy="7" r="1"/><circle cx="15" cy="7" r="1"/>',
  adapter: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0V8zM12 17v4"/>',
  roadmap: '<path d="M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2z"/><path d="M9 4v14M15 6v14"/>',
  github: '<path d="M9 19c-4.3 1.4-4.3-2.5-6-3m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1.1-.3-3.5 1.3a12.3 12.3 0 0 0-6.2 0C6.5 2.8 5.4 3.1 5.4 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/>',
  heart: '<path d="M12 20s-7.5-4.4-7.5-10A4.3 4.3 0 0 1 12 7.3 4.3 4.3 0 0 1 19.5 10c0 5.6-7.5 10-7.5 10z"/>',
  discuss: '<path d="M4 5h11v8H8l-4 3z"/><path d="M15 9h5v8l-3-2h-6v-2"/>',
};

export function iconSvg(id, size = 22) {
  const body = ICONS[id] || ICONS.heart;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

// Ways to contribute. `primary` ways form the six-card hub shown in every client.
// `inApp` names the dashboard tab that already hosts the feature, if any.
export const WAYS = [
  {
    id: 'translate', primary: true, noCode: true, href: LINKS.forms.translation, label: 'translation',
    title: { zh: '参与翻译', en: 'Translate', es: 'Traduce' },
    tagline: { zh: '帮忙改改那些别扭的翻译', en: 'Fix the translations that sound off', es: 'Arregla las traducciones que suenan raras' },
    body: {
      zh: '看到生硬、误导或不够地道的文字，直接在表单里贴出原文和你的改法即可，无需会编程。也欢迎提议新语言或地区俚语。',
      en: 'Spot something stiff, misleading or unnatural? Paste the original and your wording into the form. No coding needed. New languages and regional slang are welcome too.',
      es: '¿Ves un texto forzado, confuso o poco natural? Pega el original y tu propuesta en el formulario. No hace falta programar. También se aceptan idiomas nuevos y jerga regional.',
    },
    steps: {
      zh: ['在软件里截图或复制那句文字', '打开翻译表单，写明位置、原文和建议', '维护者合并后，你会出现在贡献者名单里'],
      en: ['Screenshot or copy the text in the app', 'Open the translation form with location, original and suggestion', 'Once merged, you are listed as a contributor'],
      es: ['Haz captura o copia el texto en la app', 'Abre el formulario de traducción con ubicación, original y propuesta', 'Al integrarse, apareces en la lista de colaboradores'],
    },
  },
  {
    id: 'persona', primary: true, noCode: true, href: LINKS.forms.persona, inApp: 'voice', label: 'persona-pack',
    title: { zh: '人格工坊', en: 'Persona workshop', es: 'Taller de personajes' },
    tagline: { zh: '创造你的专属嘴替', en: 'Create your own roaster', es: 'Crea tu propio despotricador' },
    body: {
      zh: '在驾驶舱的「嘴替与工坊」里调好口吻，导出分享码，再用人格包表单投稿。精选人格会进入官方工坊。',
      en: 'Tune a voice in the dashboard’s Voice & Workshop tab, export its share code and submit it through the persona form. Picks ship in the official workshop.',
      es: 'Ajusta un tono en la pestaña Voz y taller del panel, exporta su código y envíalo con el formulario de personajes. Los elegidos entran en el taller oficial.',
    },
    steps: {
      zh: ['在「嘴替与工坊」新建人格', '导出分享码', '粘贴到人格包表单并附两条示例'],
      en: ['Create a persona in Voice & Workshop', 'Export the share code', 'Paste it into the persona form with two sample roasts'],
      es: ['Crea un personaje en Voz y taller', 'Exporta el código', 'Pégalo en el formulario con dos ejemplos'],
    },
  },
  {
    id: 'moments', primary: true, noCode: true, href: `${SITE}/rage/#submit`, site: 'rage', inApp: 'moments',
    title: { zh: '名场面', en: 'Hall of Shame', es: 'Momentazos' },
    tagline: { zh: '看看其他人的 AI 又干了什么', en: 'See what other people’s AI did this time', es: 'Mira lo que hizo la IA de los demás esta vez' },
    body: {
      zh: '官网的 RageCoding 破防墙自动收录全网真实的 AI 编程翻车现场。把你的脱敏名场面投上墙，和全世界的开发者一起围观。只骂 AI，不骂人。',
      en: 'The RageCoding wall on the website collects real AI coding fails from across the internet. Put your redacted moment on the wall and watch agents faceplant with developers worldwide. Roast the AI, never people.',
      es: 'El muro RageCoding de la web recopila fallos reales de la IA programando en todo internet. Sube tu momento anonimizado y mira con desarrolladores de todo el mundo cómo meten la pata los agentes. Se critica a la IA, nunca a personas.',
    },
    steps: {
      zh: ['在「名场面与战绩」复制脱敏名场面', '在破防墙的投稿表单里贴上它', '给别人的翻车现场点「我也破防过」'],
      en: ['Copy a redacted moment from Moments & Stats', 'Paste it into the wall’s submission form', 'Hit “I felt this” on other people’s fails'],
      es: ['Copia un momento anonimizado desde Momentos', 'Pégalo en el formulario del muro', 'Pulsa «Me pasó también» en los fallos de los demás'],
    },
  },
  {
    id: 'develop', primary: true, noCode: false, href: LINKS.goodFirstIssues, label: 'good first issue',
    title: { zh: '参与开发', en: 'Develop', es: 'Programa' },
    tagline: { zh: '一起开发新功能', en: 'Build new features with us', es: 'Crea funciones nuevas con nosotros' },
    body: {
      zh: '从标注 good first issue 的任务开始。仓库零付费依赖即可跑通测试，PR 模板会告诉你需要附哪些证据。',
      en: 'Start with issues labeled good first issue. The test suite runs without paid credentials, and the PR template lists the evidence we need.',
      es: 'Empieza por las tareas con la etiqueta good first issue. Las pruebas funcionan sin credenciales de pago y la plantilla de PR indica qué pruebas aportar.',
    },
    steps: {
      zh: ['挑一个 good first issue 并留言认领', 'npm ci && npm test', '按 PR 模板提交并附验证结果'],
      en: ['Pick a good first issue and comment to claim it', 'npm ci && npm test', 'Open a PR with the template and your verification'],
      es: ['Elige una good first issue y coméntala para reservarla', 'npm ci && npm test', 'Abre un PR con la plantilla y tus comprobaciones'],
    },
  },
  {
    id: 'report', primary: true, noCode: true, href: LINKS.forms.bug, label: 'bug',
    title: { zh: '反馈问题', en: 'Report a bug', es: 'Reporta un fallo' },
    tagline: { zh: '发现 Bug？告诉我们', en: 'Found a bug? Tell us', es: '¿Encontraste un fallo? Cuéntanoslo' },
    body: {
      zh: '写下版本、操作步骤、预期和实际结果就够了。不要粘贴 API Key、私人对话或未脱敏日志。',
      en: 'Version, steps, expected and actual results are enough. Never paste API keys, private conversations or unredacted logs.',
      es: 'Basta con la versión, los pasos, lo esperado y lo ocurrido. No pegues claves de API, conversaciones privadas ni registros sin anonimizar.',
    },
    steps: {
      zh: ['在「生态与设置」运行系统体检', '打开问题表单', '填写复现步骤并附脱敏截图'],
      en: ['Run Doctor in Ecosystem & Settings', 'Open the bug form', 'Add steps and a redacted screenshot'],
      es: ['Ejecuta el diagnóstico en Ecosistema', 'Abre el formulario de fallos', 'Añade los pasos y una captura anonimizada'],
    },
  },
  {
    id: 'contributors', primary: true, noCode: true, href: null,
    title: { zh: '贡献者', en: 'Contributors', es: 'Colaboradores' },
    tagline: { zh: '参与建设 FuckPilot 的人', en: 'The people building FuckPilot', es: 'Las personas que construyen FuckPilot' },
    body: {
      zh: '翻译、人格、测试、设计和代码贡献都会被记录。被采纳的非代码贡献同样进入名单。',
      en: 'Translations, personas, testing, design and code all count. Accepted non-code work is credited too.',
      es: 'Cuentan las traducciones, los personajes, las pruebas, el diseño y el código. El trabajo sin código aceptado también se reconoce.',
    },
  },
  {
    id: 'test', primary: false, noCode: true, href: LINKS.forms.compatibility, label: 'compatibility',
    title: { zh: '兼容性测试', en: 'Compatibility testing', es: 'Pruebas de compatibilidad' },
    tagline: { zh: '在你的系统和智能体上跑一遍', en: 'Try it on your OS and agents', es: 'Pruébalo en tu sistema y tus agentes' },
    body: {
      zh: '用一次性项目试用你常用的智能体，只验证到某一步也很有价值。表单会引导你记录版本和结果。',
      en: 'Try your usual agent on a throwaway project. Even a partial result helps; the form walks you through versions and outcomes.',
      es: 'Prueba tu agente habitual en un proyecto desechable. Hasta un resultado parcial ayuda; el formulario te guía con versiones y resultados.',
    },
    steps: {
      zh: ['用一次性项目和虚构任务', '记录系统、宿主和模型版本', '提交适配验证表单'],
      en: ['Use a throwaway project and a fictional task', 'Note OS, host and model versions', 'Submit the compatibility form'],
      es: ['Usa un proyecto desechable y una tarea ficticia', 'Anota versiones de sistema, host y modelo', 'Envía el formulario de compatibilidad'],
    },
  },
  {
    id: 'design', primary: false, noCode: true, href: LINKS.forms.design, label: 'design',
    title: { zh: 'UI 设计', en: 'UI design', es: 'Diseño de interfaz' },
    tagline: { zh: '截图、草图、配色建议都欢迎', en: 'Screenshots, sketches and palettes welcome', es: 'Capturas, bocetos y paletas bienvenidos' },
    body: {
      zh: '指出难用、拥挤或看不懂的界面，附截图或草图即可。请保持现有的黑白红火焰风格。',
      en: 'Point out screens that are confusing, crowded or hard to use, with a screenshot or sketch. Keep the black, white and red flame style.',
      es: 'Señala pantallas confusas, saturadas o difíciles, con una captura o boceto. Mantén el estilo negro, blanco y rojo de la llama.',
    },
  },
  {
    id: 'adapter', primary: false, noCode: false, href: LINKS.forms.compatibility, label: 'adapter',
    title: { zh: '智能体适配', en: 'Agent adapters', es: 'Adaptadores de agentes' },
    tagline: { zh: '把 FuckPilot 接到更多智能体', en: 'Connect FuckPilot to more agents', es: 'Conecta FuckPilot a más agentes' },
    body: {
      zh: '基于开放 Adapter 协议和 TypeScript / Python SDK 接入新宿主。正式支持需要真实宿主的监听、判定、投递与安全停止证据。',
      en: 'Use the open adapter protocol and the TypeScript / Python SDKs. Full support needs real-host evidence of listening, judging, delivery and safe stop.',
      es: 'Usa el protocolo abierto de adaptadores y los SDK de TypeScript / Python. El soporte completo exige pruebas reales de escucha, evaluación, envío y parada segura.',
    },
  },
];

export const PRIMARY_WAYS = WAYS.filter((way) => way.primary);

// Public roadmap. Status reflects docs/ROADMAP history; items move only with real evidence.
export const ROADMAP = [
  {
    id: 'now',
    title: { zh: '进行中', en: 'Now', es: 'Ahora' },
    items: [
      { title: { zh: '开源社区与贡献者体系', en: 'Community and contributor program', es: 'Programa de comunidad y colaboradores' }, body: { zh: '三语贡献指南、表单、讨论区、新手任务和贡献者名单。', en: 'Trilingual guides, forms, discussions, starter tasks and a contributor list.', es: 'Guías, formularios, foros, tareas iniciales y lista de colaboradores en tres idiomas.' } },
      { title: { zh: '桌面宿主可靠投递', en: 'Reliable desktop delivery', es: 'Entrega fiable en escritorio' }, body: { zh: '在桌面应用类智能体中稳定地以用户身份投递反馈。', en: 'Deliver feedback as the user in desktop agent apps, reliably.', es: 'Entregar la crítica como mensaje del usuario en apps de escritorio, de forma fiable.' } },
      { title: { zh: '补齐 v1.2.1 验收缺口', en: 'Close v1.2.1 verification gaps', es: 'Cerrar huecos de verificación de v1.2.1' }, body: { zh: '欢迎在 macOS、Linux 与更多宿主版本上帮忙复测。', en: 'Help re-test on macOS, Linux and more host versions.', es: 'Ayuda a repetir pruebas en macOS, Linux y más versiones de hosts.' } },
    ],
  },
  {
    id: 'next',
    title: { zh: '下一步', en: 'Next', es: 'Después' },
    items: [
      { title: { zh: 'OpenCode、Kiro、Aider 适配', en: 'OpenCode, Kiro and Aider adapters', es: 'Adaptadores para OpenCode, Kiro y Aider' }, body: { zh: '需要真实宿主证据，欢迎提交兼容性测试。', en: 'Needs real-host evidence; compatibility reports welcome.', es: 'Requiere pruebas reales; se agradecen informes de compatibilidad.' } },
      { title: { zh: 'Cline、Roo Code、Kilo Code', en: 'Cline, Roo Code, Kilo Code', es: 'Cline, Roo Code, Kilo Code' }, body: { zh: '先验证监听与用户角色投递，再定支持级别。', en: 'Verify listening and user-role delivery before assigning a support level.', es: 'Verificar la escucha y el envío como usuario antes de fijar el nivel de soporte.' } },
      { title: { zh: '更多语言与支持矩阵', en: 'More languages and a support matrix', es: 'Más idiomas y matriz de soporte' }, body: { zh: '由社区翻译推动新语言；按实测区分 full、listen-only、experimental。', en: 'Community-driven languages; full, listen-only and experimental graded by real tests.', es: 'Idiomas impulsados por la comunidad; full, listen-only y experimental según pruebas reales.' } },
    ],
  },
  {
    id: 'later',
    title: { zh: '以后', en: 'Later', es: 'Más adelante' },
    items: [
      { title: { zh: '智能体框架桥接', en: 'Agent framework bridges', es: 'Puentes para frameworks de agentes' }, body: { zh: 'OpenAI Agents SDK、Claude Agent SDK、Google ADK。', en: 'OpenAI Agents SDK, Claude Agent SDK, Google ADK.', es: 'OpenAI Agents SDK, Claude Agent SDK, Google ADK.' } },
      { title: { zh: '桌面安装自动化', en: 'Desktop setup automation', es: 'Automatización de la instalación' }, body: { zh: '自动发现、诊断、修复与更新改进。', en: 'Discovery, diagnostics, repair and updater improvements.', es: 'Detección, diagnóstico, reparación y mejoras del actualizador.' } },
      { title: { zh: '可选商业增值服务', en: 'Optional commercial services', es: 'Servicios comerciales opcionales' }, body: { zh: '如托管模型、同步与团队功能。MIT 核心和现有免费功能保持免费。', en: 'Such as hosted models, sync and team features. The MIT core and today’s free features stay free.', es: 'Como modelos alojados, sincronización y funciones de equipo. El núcleo MIT y las funciones gratuitas actuales siguen gratis.' } },
    ],
  },
];

// Contribution kinds, for crediting. Matches the emoji used in CONTRIBUTORS.md.
export const KINDS = {
  code: { emoji: '💻', title: { zh: '代码', en: 'Code', es: 'Código' } },
  translation: { emoji: '🌍', title: { zh: '翻译', en: 'Translation', es: 'Traducción' } },
  persona: { emoji: '🔥', title: { zh: '人格', en: 'Personas', es: 'Personajes' } },
  testing: { emoji: '🧪', title: { zh: '测试', en: 'Testing', es: 'Pruebas' } },
  design: { emoji: '🎨', title: { zh: '设计', en: 'Design', es: 'Diseño' } },
  bug: { emoji: '🐛', title: { zh: '问题反馈', en: 'Bug reports', es: 'Reportes' } },
  docs: { emoji: '📖', title: { zh: '文档', en: 'Docs', es: 'Documentación' } },
  maintenance: { emoji: '🚧', title: { zh: '维护', en: 'Maintenance', es: 'Mantenimiento' } },
};

// Credited contributors, code and non-code alike. Maintainers add people when their
// contribution is merged or accepted; GitHub's contributor graph covers commits only.
export const CONTRIBUTORS = [
  { login: 'DomingoUnizar', kinds: ['maintenance', 'code', 'design', 'translation', 'docs'] },
];

// Issue labels. scripts/community-sync.mjs writes .github/labels.yml and, with
// --apply-labels, creates or updates them on GitHub through the gh CLI.
export const LABELS = [
  { name: 'good first issue', color: '7057ff', description: 'Good for newcomers · 新手友好 · Ideal para empezar' },
  { name: 'help wanted', color: '008672', description: 'Extra attention is needed · 欢迎认领 · Se busca ayuda' },
  { name: 'no-code', color: 'fbca04', description: 'No programming needed · 无需编程 · Sin programar' },
  { name: 'translation', color: '1d76db', description: 'Translation and localization · 翻译与本土化 · Traducción y localización' },
  { name: 'persona-pack', color: 'e5484d', description: 'Persona pack submission · 人格包投稿 · Envío de personaje' },
  { name: 'compatibility', color: '0e8a16', description: 'OS, host or model compatibility report · 兼容性测试 · Compatibilidad' },
  { name: 'adapter', color: '5319e7', description: 'Agent adapter or SDK bridge · 智能体适配 · Adaptador de agente' },
  { name: 'design', color: 'f9a8d4', description: 'UI and visual design · UI 设计 · Diseño de interfaz' },
  { name: 'enhancement', color: 'a2eeef', description: 'Feature idea · 功能建议 · Propuesta de función' },
  { name: 'bug', color: 'd73a4a', description: "Something isn't working · 问题 · Algo no funciona" },
  { name: 'roadmap', color: '0b0b0e', description: 'Tracked on the public roadmap · 公开路线图 · Hoja de ruta' },
  { name: 'needs-triage', color: 'ededed', description: 'Waiting for a maintainer · 待分拣 · Pendiente de revisar' },
];

// Shared UI copy for every client.
export const COPY = {
  heading: { zh: '社区', en: 'Community', es: 'Comunidad' },
  kicker: { zh: 'COMMUNITY', en: 'COMMUNITY', es: 'COMUNIDAD' },
  lede: {
    zh: 'FuckPilot 由全球用户一起打磨。不会写代码也能参与：改翻译、造人格、晒名场面、报 Bug、做测试。',
    en: 'FuckPilot is shaped by users worldwide. You can help without writing code: fix translations, craft personas, share moments, report bugs and test.',
    es: 'FuckPilot lo pulen usuarios de todo el mundo. Puedes ayudar sin programar: corrige traducciones, crea personajes, comparte momentos, reporta fallos y prueba.',
  },
  noCode: { zh: '无需编程', en: 'No code', es: 'Sin código' },
  code: { zh: '需要编程', en: 'Code', es: 'Con código' },
  github: { zh: 'GitHub', en: 'GitHub', es: 'GitHub' },
  discussions: { zh: '社区讨论区', en: 'Discussions', es: 'Foro de la comunidad' },
  discussionsBody: { zh: '提问、晒名场面、聊新点子', en: 'Ask, share moments, pitch ideas', es: 'Pregunta, comparte momentos, propone ideas' },
  guide: { zh: '贡献指南', en: 'Contributing guide', es: 'Guía para colaborar' },
  conduct: { zh: '行为准则', en: 'Code of conduct', es: 'Código de conducta' },
  waysTitle: { zh: '参与方式', en: 'Ways to contribute', es: 'Formas de colaborar' },
  moreWays: { zh: '更多参与方式', en: 'More ways to help', es: 'Más formas de ayudar' },
  starterTitle: { zh: '新手友好任务', en: 'Starter tasks', es: 'Tareas para empezar' },
  starterBody: {
    zh: '维护者会给适合新人的任务打上标签。无需编程的任务同样有专门标签。',
    en: 'Maintainers label tasks that suit newcomers. Tasks that need no code have their own label.',
    es: 'Los mantenedores etiquetan las tareas aptas para quien empieza. Las que no requieren código tienen su propia etiqueta.',
  },
  starterGood: { zh: '新手友好', en: 'Good first issues', es: 'Para empezar' },
  starterNoCode: { zh: '无需编程', en: 'No-code tasks', es: 'Tareas sin código' },
  starterHelp: { zh: '欢迎认领', en: 'Help wanted', es: 'Se busca ayuda' },
  starterLoading: { zh: '正在读取 GitHub 上的任务…', en: 'Loading tasks from GitHub…', es: 'Cargando tareas de GitHub…' },
  starterEmpty: { zh: '暂时没有开放任务，去讨论区提个点子吧。', en: 'No open tasks right now. Pitch an idea in Discussions.', es: 'Ahora no hay tareas abiertas. Propón una idea en el foro.' },
  starterOffline: { zh: '无法连接 GitHub，请直接打开任务列表。', en: 'Could not reach GitHub. Open the task list directly.', es: 'No se pudo conectar con GitHub. Abre la lista directamente.' },
  roadmapTitle: { zh: '公开路线图', en: 'Public roadmap', es: 'Hoja de ruta pública' },
  roadmapBody: {
    zh: '优先级按真实用户反馈而非功能数量排列。给讨论区的点子投票，就能影响下一步做什么。',
    en: 'Priorities follow real user feedback, not feature counts. Vote on ideas in Discussions to shape what comes next.',
    es: 'Las prioridades siguen las opiniones reales, no el número de funciones. Vota ideas en el foro para decidir lo siguiente.',
  },
  roadmapFull: { zh: '查看完整路线图', en: 'Full roadmap', es: 'Hoja de ruta completa' },
  contributorsTitle: { zh: '贡献者名单', en: 'Contributors', es: 'Colaboradores' },
  contributorsBody: {
    zh: '每一种被采纳的贡献都会署名，包括翻译、人格、测试和设计。',
    en: 'Every accepted contribution is credited, including translations, personas, testing and design.',
    es: 'Toda contribución aceptada se reconoce, incluidas traducciones, personajes, pruebas y diseño.',
  },
  contributorsAll: { zh: '查看全部贡献者', en: 'All contributors', es: 'Todos los colaboradores' },
  contributorsJoin: { zh: '下一个就是你', en: 'You could be next', es: 'Tú puedes ser el siguiente' },
  openTitle: { zh: '开源与商业化', en: 'Open source and commercial', es: 'Código abierto y comercial' },
  openPoints: {
    zh: [
      'FuckPilot 核心保持 MIT 许可，现有免费功能不会被收回或加付费墙。',
      '未来可能推出可选的商业增值服务，例如托管模型、同步或团队功能，它们与开源核心并行而非替代。',
      '社区贡献按 MIT 许可接收，署名永久保留；不要求签署额外的版权转让协议。',
      '任何商业计划都会先在路线图和讨论区公开征求意见。',
    ],
    en: [
      'The FuckPilot core stays MIT-licensed. Today’s free features will not be withdrawn or put behind a paywall.',
      'Optional commercial services may come later, such as hosted models, sync or team features. They run alongside the open core, not instead of it.',
      'Contributions are accepted under the MIT License and credit is kept permanently. No copyright assignment is required.',
      'Any commercial plan is announced on the roadmap and in Discussions for feedback first.',
    ],
    es: [
      'El núcleo de FuckPilot sigue bajo licencia MIT. Las funciones gratuitas actuales no se retirarán ni quedarán tras un muro de pago.',
      'Más adelante podrían ofrecerse servicios comerciales opcionales, como modelos alojados, sincronización o funciones de equipo. Conviven con el núcleo abierto, no lo sustituyen.',
      'Las contribuciones se aceptan bajo la licencia MIT y el reconocimiento es permanente. No se exige ceder derechos de autor.',
      'Cualquier plan comercial se anuncia antes en la hoja de ruta y en el foro para recibir opiniones.',
    ],
  },
  openMore: { zh: '阅读完整说明', en: 'Read the full statement', es: 'Leer la declaración completa' },
  website: { zh: '社区主页', en: 'Community page', es: 'Página de la comunidad' },
  openInApp: { zh: '在软件中打开', en: 'Open in app', es: 'Abrir en la app' },
  safety: {
    zh: '分享前请删除 API Key、令牌、私人对话和个人路径。FuckPilot 只骂 AI，不骂人。',
    en: 'Remove API keys, tokens, private conversations and personal paths before sharing. FuckPilot roasts AI, never people.',
    es: 'Antes de compartir, elimina claves de API, tokens, conversaciones privadas y rutas personales. FuckPilot critica a la IA, nunca a personas.',
  },
};
