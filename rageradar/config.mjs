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
  'qwen-code': { name: 'Qwen Code', match: ['qwen code', 'qwen-code'] },
  other: { name: 'AI agent', match: [] },
};

// Seed search terms. RageRadar adds discovered terms at run time (see discover.mjs).
export const SEED_QUERIES = {
  en: [
    'claude code lied', 'claude code deleted', 'cursor deleted my', 'copilot broke', 'codex deleted',
    'AI agent deleted my', 'said it was fixed', 'faked the tests', 'hardcoded the test', 'mocked the test',
    'you are absolutely right', "you're absolutely right", 'rm -rf agent', 'agent wiped', 'burned through credits',
    'claude code tokens wasted', 'gaslighting me claude', 'overengineered', 'refactored the whole', 'cursor rage',
  ],
  zh: ['删库', '假装完成', '改测试', '烧额度', '烧 token', '嘴硬', '越改越坏', '糊弄', '骗我说', '翻车'],
};

// Words that make a post look like an AI-coding fail. Used by the cheap pre-filter before any model call.
export const RAGE_SIGNALS = [
  'lied', 'lying', 'lies to me', 'pretend', 'pretended', 'fake', 'faked', 'hallucinat', 'deleted', 'wiped', 'rm -rf',
  'destroyed', 'broke', 'broken', 'ruined', 'reverted', 'gaslight', 'absolutely right', 'said it was', 'claimed',
  'hardcod', 'mock', 'skipped the test', 'disabled the test', 'commented out', 'overengineer', 'over-engineer',
  'refactored', 'rewrote', 'loop', 'again and again', 'keeps asking', 'wasted', 'burned', 'credits', 'tokens',
  'quota', 'rate limit', 'bill', 'invoice', '$', 'rage', 'furious', 'angry', 'wtf', 'facepalm', 'nightmare', 'disaster',
  'production', 'database', 'force push', 'git reset', 'ignored my', 'ignores', 'refuses',
  '删', '假', '骗', '糊弄', '偷懒', '改测试', '额度', '烧', '嘴硬', '翻车', '破防', '崩溃', '重构', '越改越', '无语', '离谱',
];

// Posts that look like these are not stories: launches, ads, tutorials, job posts, generic questions.
export const NOISE_SIGNALS = [
  'launches', 'launching', 'product hunt', 'we are hiring', "we're hiring", 'hiring', 'discount', 'coupon', 'promo code',
  'sponsored', 'webinar', 'newsletter', 'subscribe', 'giveaway', 'tutorial:', 'how to install', 'step-by-step guide',
  'free trial', 'affiliate', '招聘', '优惠', '推广', '内推', '教程', '课程',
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
  reddit: { name: 'Reddit', enabled: false, viral: 500, blocked: 'Reddit answers 403 to unauthenticated API clients; it needs a registered OAuth app and account (not connected).' },
  x: { name: 'X', enabled: false, viral: 500, blocked: 'The X API search endpoints are paid; scraping is not allowed (not connected).' },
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
  // Most-watched coding agents first; the rest are still searched, with the core "deleted" failure.
  topAgents: ['claude-code', 'cursor', 'codex', 'copilot', 'gemini-cli', 'windsurf'],
  coreAgents: ['claude-code', 'cursor', 'codex', 'copilot', 'gemini-cli', 'windsurf', 'cline', 'aider', 'devin', 'lovable', 'bolt', 'replit', 'trae', 'kiro', 'roo-code', 'opencode'],
  topFailures: ['deleted', 'lied', 'fake tests', 'burned credits', 'ignored'],
  failures: {
    en: ['deleted my code', 'said it was fixed', 'hardcoded the test', 'gaslighting', 'wiped my repo', 'overengineered', 'force push', 'ignored my instructions', 'rewrote everything'],
    zh: ['删库', '删了我的代码', '假装修好了', '改测试', '烧额度', '嘴硬', '越改越坏', '无视指令', '过度设计', '翻车'],
  },
  forums: {
    'cursor-forum': ['deleted my code', 'said it was fixed', 'fake tests', 'hardcoded the test', 'gaslighting', 'wiped my repo', 'burned credits', 'overengineered', 'force push', 'ignored instructions', 'rewrote everything', 'kept asking', 'hallucinated'],
    'openai-forum': ['codex deleted', 'codex lied', 'codex fake tests', 'codex burned credits', 'codex ignored', 'deleted my code', 'said it was fixed', 'hardcoded the test', 'wiped my repo', 'burned credits'],
  },
  // Quoted phrases searched in GitHub issues, ordered by reactions.
  githubPhrases: ['"deleted my"', '"without asking"', '"claimed it"', '"pretended"', '"ignored my"', '"rm -rf"', '"force push"', '"lied"', '"hardcoded the"', '"disabled the test"', '"mocked the test"', '"wasted"', '"rewrote"', '"overengineered"', '"looping"', '"hallucinated"'],
  devtoTags: ['claude', 'cursor', 'copilot', 'vibecoding', 'ai'],
};

// Workers AI models behind /api/rage/analyze: a cheap default and a stronger one for a small daily quota.
// Chosen by a side-by-side test on real stories (2026-12-14): GLM-4.7-flash screens well and writes good Chinese at
// ~60 neurons per batch; Qwen3.8-27B writes the best trilingual copy at ~500 neurons, so it is kept for finalists.
export const WORKERS_AI = { standard: '@cf/zai-org/glm-4.7-flash', premium: '@cf/qwen/qwen3.8-27b' };
