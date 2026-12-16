// RageRadar settings. Everything tunable lives here; the pipeline modules hold no magic numbers.

export const BRAND = {
  community: { zh: 'RageCoding 破防社区', en: 'RageCoding', es: 'RageCoding' },
  site: 'https://fuckpilot.todomingo.company',
  repo: 'DomingoUnizar/FuckPilot',
  dataBranch: 'rageradar-data',
  userAgent: 'RageRadar/1.0 (+https://fuckpilot.todomingo.company/rage/; open-source collector of public posts)',
};

// Failure types. `fp` names the FuckPilot detector that catches the same thing (relevance to the product).
export const CATEGORIES = {
  fake_done: { zh: '假完成', en: 'Fake "done"', es: '"Listo" falso', fp: true, emoji: '✅' },
  fake_tests: { zh: '假测试', en: 'Fake tests', es: 'Tests falsos', fp: true, emoji: '🧪' },
  stubborn: { zh: '嘴硬', en: 'Doubling down', es: 'Terquedad', fp: true, emoji: '🗿' },
  overdesign: { zh: '过度设计', en: 'Over-engineering', es: 'Sobreingeniería', fp: true, emoji: '🏗️' },
  regress: { zh: '越修越坏', en: 'Fix makes it worse', es: 'Lo arregla peor', fp: true, emoji: '🔁' },
  nagging: { zh: '反复询问', en: 'Asks again and again', es: 'Pregunta sin parar', fp: true, emoji: '🙋' },
  busywork: { zh: '无意义操作', en: 'Pointless busywork', es: 'Trabajo inútil', fp: true, emoji: '🌀' },
  quota_burn: { zh: '疯狂烧额度', en: 'Burns the quota', es: 'Quema la cuota', fp: true, emoji: '💸' },
  destructive: { zh: '删库跑路', en: 'Destroyed my work', es: 'Destruyó mi trabajo', fp: true, emoji: '🧨' },
  ignores: { zh: '无视指令', en: 'Ignores instructions', es: 'Ignora instrucciones', fp: true, emoji: '🙉' },
  other: { zh: '其他翻车', en: 'Other fails', es: 'Otros fallos', fp: false, emoji: '🔥' },
};

// Known coding agents. `match` is checked case-insensitively against post text.
export const AGENTS = {
  'claude-code': { name: 'Claude Code', match: ['claude code', 'claude-code', 'claudecode', 'claude 写', 'claude cli'] },
  codex: { name: 'Codex', match: ['codex'] },
  cursor: { name: 'Cursor', match: ['cursor agent', 'cursor ai', 'in cursor', 'cursor composer', 'cursor ide', ' cursor '] },
  copilot: { name: 'GitHub Copilot', match: ['copilot'] },
  'gemini-cli': { name: 'Gemini CLI', match: ['gemini cli', 'gemini-cli', 'gemini code assist'] },
  windsurf: { name: 'Windsurf', match: ['windsurf', 'cascade'] },
  cline: { name: 'Cline', match: ['cline'] },
  'roo-code': { name: 'Roo Code', match: ['roo code', 'roocode', 'roo-code'] },
  aider: { name: 'Aider', match: ['aider'] },
  devin: { name: 'Devin', match: ['devin'] },
  kiro: { name: 'Kiro', match: ['kiro'] },
  trae: { name: 'Trae', match: ['trae'] },
  antigravity: { name: 'Antigravity', match: ['antigravity'] },
  amp: { name: 'Amp', match: ['ampcode', 'amp code', 'sourcegraph amp'] },
  jules: { name: 'Jules', match: ['google jules', 'jules agent'] },
  replit: { name: 'Replit Agent', match: ['replit agent', 'replit ai'] },
  lovable: { name: 'Lovable', match: ['lovable'] },
  bolt: { name: 'Bolt', match: ['bolt.new'] },
  opencode: { name: 'OpenCode', match: ['opencode'] },
  'qwen-code': { name: 'Qwen Code', match: ['qwen code', 'qwen-code', 'qwen coder', '通义千问编程'] },
  'tongyi-lingma': { name: 'Tongyi Lingma', match: ['通义灵码', 'tongyi lingma', 'lingma'] },
  comate: { name: 'Baidu Comate', match: ['文心快码', 'baidu comate', 'comate'] },
  marscode: { name: 'MarsCode', match: ['marscode', '豆包编程', 'doubao code'] },
  codebuddy: { name: 'CodeBuddy', match: ['codebuddy', '腾讯云代码助手', '腾讯 codebuddy'] },
  codegeex: { name: 'CodeGeeX', match: ['codegeex'] },
  kimi: { name: 'Kimi', match: ['kimi code', 'kimi cli', 'kimi-code', 'kimi 编程'] },
  deepseek: { name: 'DeepSeek', match: ['deepseek'] },
  'amazon-q': { name: 'Amazon Q', match: ['amazon q', 'amazon-q'] },
  augment: { name: 'Augment Code', match: ['augment code', 'augmentcode'] },
  v0: { name: 'v0', match: ['v0.dev', 'vercel v0'] },
  other: { name: 'AI agent', match: ['ai agent', 'ai coding', 'ai coding assistant', 'ai 编程', 'ai编程', 'ai 写代码', 'ai写代码', 'vibe coding', 'vibecoding'] },
};

// Seed search terms. RageRadar adds discovered terms at run time (see discover.mjs).
export const SEED_QUERIES = {
  en: [
    'claude code lied', 'claude code deleted', 'cursor deleted my', 'copilot broke', 'codex deleted',
    'AI agent deleted my', 'said it was fixed', 'faked the tests', 'hardcoded the test', 'mocked the test',
    'you are absolutely right', "you're absolutely right", 'rm -rf agent', 'agent wiped', 'burned through credits',
    'claude code tokens wasted', 'gaslighting me claude', 'overengineered', 'refactored the whole', 'cursor rage',
    'vibe coding disaster', 'AI coding fail', 'AI agent deleted my database', 'AI coding assistant broke production',
  ],
  zh: ['删库', '假装完成', '改测试', '烧额度', '烧 token', '嘴硬', '越改越坏', '糊弄', '骗我说', '翻车',
    'AI 编程 翻车', 'AI 写代码 删库', 'vibecoding 翻车', 'Cursor 翻车', 'Trae 翻车', '通义灵码 翻车'],
};

// Words that make a post look like an AI-coding fail. Used by the cheap pre-filter before any model call.
export const RAGE_SIGNALS = [
  'lied', 'lying', 'lies to me', 'pretend', 'pretended', 'fake', 'faked', 'hallucinat', 'deleted', 'wiped', 'rm -rf',
  'destroyed', 'broke', 'broken', 'ruined', 'reverted', 'gaslight', 'absolutely right', 'said it was', 'claimed',
  'hardcod', 'mock', 'skipped the test', 'disabled the test', 'commented out', 'overengineer', 'over-engineer',
  'refactored', 'rewrote', 'loop', 'again and again', 'keeps asking', 'wasted', 'burned', 'credits', 'tokens',
  'quota', 'rate limit', 'bill', 'invoice', '$', 'rage', 'furious', 'angry', 'wtf', 'facepalm', 'nightmare', 'disaster',
  'production', 'database', 'force push', 'git reset', 'ignored my', 'ignores', 'refuses',
  'overwrote', 'nuked', 'corrupted', 'lost my', 'broke everything', 'kept ignoring', 'regressed', 'unusable', 'charged me', 'refund',
  '删', '假', '骗', '糊弄', '偷懒', '改测试', '额度', '烧', '嘴硬', '翻车', '破防', '崩溃', '重构', '越改越', '无语', '离谱',
  '删库', '删了', '删掉', '清空', '覆盖', '跑路', '瞎改', '乱改', '编造', '撒谎', '敷衍', '不干活', '不听', '自作主张', '改坏', '越修越坏', '扣费', '账单', '气死',
  'borró', 'eliminó', 'destruyó', 'mintió', 'se inventó', 'fingió', 'arruinó', 'ignoró', 'se negó', 'bucle', 'gastó', 'créditos', 'cuota', 'factura', 'quemó', 'sobrescribió', 'revertió', 'perdió mi',
];

// Posts that look like these are not stories: launches, ads, tutorials, job posts, generic questions.
export const NOISE_SIGNALS = [
  'launches', 'launching', 'product hunt', 'we are hiring', "we're hiring", 'hiring', 'discount', 'coupon', 'promo code',
  'sponsored', 'webinar', 'newsletter', 'subscribe', 'giveaway', 'tutorial:', 'how to install', 'step-by-step guide',
  'free trial', 'affiliate', '招聘', '优惠', '推广', '内推', '教程', '课程', 'descuento', 'cupón', 'patrocinado', 'boletín',
  'contratando',
];

/**
 * Sources. `enabled: false` sources are documented but not connected; `blocked` says why.
 * `viral` is the engagement number that counts as "very hot" on that platform (for heat normalization).
 */
export const SOURCES = {
  hn: { name: 'Hacker News', enabled: true, viral: 300, license: 'public API (Algolia HN Search)' },
  bluesky: { name: 'Bluesky', enabled: true, viral: 150, license: 'public AppView API' },
  'cursor-forum': { name: 'Cursor Forum', enabled: true, viral: 40, base: 'https://forum.cursor.com', license: 'Discourse public JSON' },
  'openai-forum': { name: 'OpenAI Community', enabled: true, viral: 40, base: 'https://community.openai.com', license: 'Discourse public JSON' },
  v2ex: { name: 'V2EX', enabled: true, viral: 120, nodes: ['claude', 'codex', 'cursor', 'vibecoding', 'openai', 'programmer', 'create', 'qna'], license: 'public API v1' },
  mastodon: { name: 'Mastodon', enabled: true, viral: 60, base: 'https://mastodon.social', tags: ['claudecode', 'cursor', 'copilot', 'vibecoding', 'aicoding', 'codex'], license: 'public timelines API' },
  devto: { name: 'DEV Community', enabled: true, viral: 100, tags: ['claude', 'cursor', 'copilot', 'vibecoding', 'ai'], license: 'public API' },
  github: { name: 'GitHub', enabled: true, viral: 40, repos: ['anthropics/claude-code', 'openai/codex', 'google-gemini/gemini-cli', 'cline/cline', 'RooCodeInc/Roo-Code'], license: 'GitHub REST API' },
  bilibili: { name: 'Bilibili', enabled: true, viral: 50000, license: 'public search page + public video view API (anonymous buvid cookie from the public fingerprint endpoint)' },
  reddit: { name: 'Reddit', enabled: false, viral: 500, blocked: 'Reddit blocks unauthenticated search (HTTP 403). The OAuth adapter is ready; set REDDIT_CLIENT_ID and REDDIT_CLIENT_SECRET (free app at reddit.com/prefs/apps) and enable it.' },
  x: { name: 'X', enabled: false, viral: 500, blocked: 'X search has no free read tier, and six-month history needs full-archive search (Enterprise/Academic) with X_BEARER_TOKEN. The adapter is ready; enable it once a token is configured.' },
  youtube: { name: 'YouTube', enabled: false, viral: 50000, blocked: 'YouTube Data API v3 needs a free API key (YOUTUBE_API_KEY; 10,000 units/day). The adapter is ready; enable it once the key is configured.' },
  zhihu: { name: 'Zhihu', enabled: false, viral: 300, blocked: 'Zhihu answers 403 to unauthenticated search and needs a logged-in cookie plus an x-zse-96 request signature; no unattended public path.' },
  xiaohongshu: { name: 'Xiaohongshu', enabled: false, viral: 500, blocked: 'Xiaohongshu search returns -101 without a logged-in cookie and needs an x-s/x-t request signature; no unattended public path.' },
};

// Score weights (total 100) and publishing thresholds. Same as the operating spec.
export const WEIGHTS = { specificity: 30, resonance: 25, relevance: 20, virality: 15, heat: 10 };
export const THRESHOLDS = { publish: 80, pool: 60 };

export const LIMITS = {
  maxAgeDays: 45, // ignore posts older than this
  perSourcePerRun: 60, // raw items fetched per source per run
  analyzePerRun: 320, // posts offered to the model per run; batches of up to 128 (see batching.mjs)
  batchSize: 8, // items per model request
  // Workers AI free plan: 10,000 neurons a day, hard stop. Budget: 70 screening calls (~60 neurons each) + 6 premium
  // editorial calls (~500 each) ≈ 7,200, leaving ~2,800 for reviewing user submissions on the website.
  freeOkPerDay: 100, // free channel (Actions secrets): successful requests a day
  freeAttemptsPerDay: 300, // free channel: attempts a day, failures included
  modelCallsPerDay: 70,
  premiumCallsPerDay: 6, // editorial calls a day on the stronger model; further finalists are edited by the standard one
  repairPerRun: 6, // pooled stories re-analyzed per run when only their titles/translations failed
  poolDays: 21, // a pooled item is dropped after this many days
  recheckPerRun: 25, // published items whose source is re-checked each run
  recheckAfterDays: 3,
  feedMax: 600, // published items kept in the public feed
  cardsMax: 150, // items with a rendered share card
  backlogDays: 21, // a post waits this long for a model answer before it is given up (it stays deduped)
  backlogMax: 1500,
  quoteMax: 220, // characters of the original post kept as a quote
  excerptMax: 1200, // characters of the (redacted) original kept for re-analysis
  hostIntervalMs: 1100, // politeness delay between requests to one host
  sourceFailuresBeforePause: 4, // consecutive failed runs before a source is paused
  sourcePauseRuns: 6,
};

// Historical backfill: a resumable sweep over the last six months (see backfill.mjs). Tasks are tried in
// order; one task is one source query. A run stops asking for new tasks as soon as the model budget is used
// up, and the next run continues from the tasks not marked done yet in state.backfill.
export const BACKFILL = {
  maxAgeDays: 180, // "last six months"
  perTask: 30, // raw posts kept per task
  tasksPerRun: 40, // source queries attempted per run (each is one or a few polite public requests)
  taskAttempts: 2, // give up on a task after this many failed attempts so it cannot block the sweep
  textSources: ['hn', 'bluesky'], // platforms with full-text search over a date range
  zhSources: ['bluesky'], // where Chinese search phrases find posts
  esSources: ['bluesky'], // where Spanish search phrases find posts
  // Most-watched coding agents first; the rest are still searched, with the core "deleted" failure.
  topAgents: ['claude-code', 'cursor', 'codex', 'copilot', 'gemini-cli', 'windsurf', 'cline', 'trae'],
  coreAgents: ['claude-code', 'cursor', 'codex', 'copilot', 'gemini-cli', 'windsurf', 'cline', 'aider', 'devin', 'lovable', 'bolt', 'replit', 'trae', 'kiro', 'roo-code', 'opencode', 'tongyi-lingma', 'comate', 'marscode', 'codebuddy', 'codegeex', 'kimi', 'deepseek', 'amazon-q', 'augment', 'v0', 'antigravity', 'amp', 'jules'],
  topFailures: ['deleted', 'lied', 'fake tests', 'burned credits', 'ignored', 'hallucinated', 'overengineered'],
  failures: {
    en: ['deleted my code', 'said it was fixed', 'hardcoded the test', 'gaslighting', 'wiped my repo', 'overengineered', 'force push', 'ignored my instructions', 'rewrote everything',
      'deleted the database', 'broke production', 'hallucinated the whole file', 'kept looping', 'refused to fix', 'reverted my changes', 'faked passing tests', 'ignored the tests', 'nuked my project', 'kept asking permission', 'burned my whole budget'],
    zh: ['删库', '删了我的代码', '假装修好了', '改测试', '烧额度', '嘴硬', '越改越坏', '无视指令', '过度设计', '翻车',
      '把代码删了', '把数据库删了', '把文件删了', '改坏了', '假装修复', '伪造测试', '一直循环', '自作主张', '不听指令', '乱改代码', '生产事故', '乱扣费', '撒谎', '编造', '自作聪明'],
    es: ['borró mi código', 'dijo que estaba arreglado', 'pruebas falsas', 'se inventó las pruebas', 'me ignoró', 'gastó mis créditos', 'bucle infinito', 'reescribió todo', 'destruyó mi proyecto', 'código basura'],
  },
  scenarios: {
    en: ['vibe coding disaster', 'vibe coding fail', 'AI coding fail', 'AI agent deleted my database', 'AI agent destroyed my project', 'AI coding assistant broke production', 'AI agent ignored tests', 'vibe coding production outage', 'AI coding tool wasted my credits', 'AI agent rewrote my codebase'],
    zh: ['AI 编程 翻车', 'AI 写代码 删库', 'AI 代码 翻车', 'vibe coding 翻车', 'AI 编程 破防', 'AI 改代码 崩溃', 'AI 写代码 生产事故', 'AI 编程 删库', 'AI Agent 翻车', 'AI 编程 烧钱', 'AI 编程 智商税', 'AI 写代码 改坏'],
    es: ['vibe coding desastre', 'agente IA borró mi código', 'programación con IA desastre', 'IA arruinó mi proyecto', 'agente IA ignoró instrucciones', 'vibe coding falló'],
  },
  zhAgents: ['claude-code', 'cursor', 'codex', 'copilot', 'trae', 'tongyi-lingma', 'marscode'],
  zhTopFailures: ['删库', '删了我的代码', '假装修好了', '改测试', '烧额度', '翻车'],
  forums: {
    'cursor-forum': ['deleted my code', 'said it was fixed', 'fake tests', 'hardcoded the test', 'gaslighting', 'wiped my repo', 'burned credits', 'overengineered', 'force push', 'ignored instructions', 'rewrote everything', 'kept asking', 'hallucinated',
      'deleted files', 'wiped files', 'lied', 'faked tests', 'burned tokens', 'ignored tests', 'kept looping', 'reverted my changes', 'refused to fix', 'overwrote my', 'destroyed my project', 'wasted credits'],
    'openai-forum': ['codex deleted', 'codex lied', 'codex fake tests', 'codex burned credits', 'codex ignored', 'deleted my code', 'said it was fixed', 'hardcoded the test', 'wiped my repo', 'burned credits',
      'codex hallucinated', 'codex loop', 'codex overwrote', 'codex broke production', 'codex deleted files', 'codex bypassed tests', 'codex refused', 'rewrote everything', 'overengineered', 'fake tests'],
  },
  // Quoted phrases searched in GitHub issues, ordered by reactions.
  githubPhrases: ['"deleted my"', '"without asking"', '"claimed it"', '"pretended"', '"ignored my"', '"rm -rf"', '"force push"', '"lied"', '"hardcoded the"', '"disabled the test"', '"mocked the test"', '"wasted"', '"rewrote"', '"overengineered"', '"looping"', '"hallucinated"',
    '"deleted my code"', '"lost my code"', '"destroyed my"', '"reverted my changes"', '"ignored the tests"', '"skipped the tests"', '"commented out the test"', '"burned"', '"wasted credits"', '"kept asking"', '"refused to"', '"keeps ignoring"', '"fabricated"', '"made up"', '"nuked"', '"overwrote my"', '"broke production"', '"not what I asked"'],
  devtoTags: ['claude', 'cursor', 'copilot', 'vibecoding', 'ai', 'codex', 'chatgpt', 'llm', 'ai-agents'],
  // Bilibili exposes a public HTML search page; queries are Chinese and target coding-agent failures.
  bilibiliQueries: ['Claude Code 删库', 'Claude Code 删文件', 'Claude Code 改坏', 'Claude Code 破防', 'Claude Code 吐槽', 'Claude Code 实测 失败', 'Claude Code 嘴硬', 'Claude Code 烧额度',
    'Cursor 删库', 'Cursor 删文件', 'Cursor 改坏', 'Cursor 吐槽', 'Cursor 破防', 'Cursor 实测 失败', 'Cursor 乱扣费',
    'Codex 删库', 'Codex 删文件', 'Codex 翻车', 'Codex 吐槽', 'Copilot 删代码', 'Copilot 改坏', 'Copilot 吐槽',
    'Gemini CLI 翻车', 'Gemini CLI 删文件', 'Windsurf 删库', 'Windsurf 翻车', 'Cline 翻车', 'Roo Code 删文件',
    'Trae 删库', 'Trae 翻车', 'Trae 吐槽', 'Devin 翻车', 'Replit 删库', 'Lovable 翻车', 'Bolt 翻车', 'v0 翻车',
    '通义灵码 翻车', '通义灵码 吐槽', '文心快码 翻车', 'MarsCode 翻车', 'CodeBuddy 翻车', 'Kimi 编程 翻车',
    'AI 编程 删文件', 'AI 编程 改坏', 'AI 编程 破防', 'AI 编程 吐槽', 'AI 编程 踩坑', 'AI 编程 实测 失败', 'AI 编程 烧额度',
    'AI 编程 降智', 'AI 编程 智商税', 'AI 代码 生产事故', 'AI 代码 越改越坏', 'AI Agent 删库', 'AI Agent 乱删文件', 'AI 改坏代码',
    'vibecoding 翻车', 'vibecoding 失败', 'vibecoding 吐槽', 'vibecoding 删库'],
  reddit: {
    agents: ['claude-code', 'cursor', 'codex', 'copilot', 'gemini-cli', 'windsurf', 'cline', 'trae'],
    failures: ['deleted', 'wiped', 'lied', 'fake tests', 'burned credits', 'ignored'],
    subs: ['ClaudeAI', 'ClaudeCode', 'cursor', 'OpenAI', 'codex', 'GithubCopilot', 'CLine', 'RooCode', 'windsurf', 'ChatGPTCoding'],
    subFailures: ['deleted', 'wiped', 'lied', 'fake tests', 'burned credits'],
  },
  x: {
    agents: ['claude-code', 'cursor', 'codex', 'copilot', 'gemini-cli', 'windsurf', 'cline', 'trae'],
    failures: ['deleted my code', 'lied about tests', 'wiped my repo', 'burned my credits', 'ignored instructions'],
    zhAgents: ['claude-code', 'cursor', 'codex', 'copilot', 'trae', 'tongyi-lingma'],
    zhFailures: ['删库', '删了我的代码', '假装修好了', '改测试', '烧额度', '翻车', '嘴硬', '越改越坏', '无视指令', '过度设计'],
    zhAgentFailures: ['删库', '删了我的代码', '假装修好了', '烧额度'],
  },
  youtube: {
    queries: ['Claude Code deleted my code', 'Claude Code lied', 'Claude Code fake tests', 'Claude Code burned credits', 'Cursor deleted my project', 'Cursor wiped my code', 'Cursor lied', 'Codex deleted my code', 'Codex lied', 'Codex fake tests',
      'GitHub Copilot broke my code', 'Gemini CLI deleted', 'Windsurf deleted my code', 'Cline deleted my code', 'Trae AI deleted', 'vibe coding disaster', 'vibe coding fail', 'AI coding fail', 'AI agent deleted my database', 'AI coding assistant broke production'],
    zhQueries: ['Claude Code 删库', 'Claude Code 翻车', 'Cursor 翻车', 'Cursor 删库', 'Codex 翻车', 'Codex 删库', 'Trae 翻车', 'Trae 删库', '通义灵码 翻车', '文心快码 翻车', 'AI 编程 翻车', 'AI 写代码 删库', 'AI 改代码 崩溃', 'vibecoding 翻车', 'AI 编程 破防', 'AI 代码 生产事故'],
  },
};

// Workers AI models behind /api/rage/analyze: a cheap default and a stronger one for a small daily quota.
// Chosen by a side-by-side test on real stories (2026-12-14): GLM-4.7-flash screens well and writes good Chinese at
// ~60 neurons per batch; Qwen3.8-27B writes the best trilingual copy at ~500 neurons, so it is kept for finalists.
export const WORKERS_AI = { standard: '@cf/zai-org/glm-4.7-flash', premium: '@cf/qwen/qwen3.8-27b' };
