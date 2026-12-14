// AI content analysis: is this a real AI-coding fail, what kind, how good a story is it, plus faithful
// trilingual titles and summaries. Every model claim is then checked against the original post:
// the evidence quote must be verbatim and numbers in the summary must appear in the source.
import { CATEGORIES, AGENTS } from './config.mjs';
import { norm, clip } from './util.mjs';

const CATEGORY_IDS = Object.keys(CATEGORIES);

// Stage 1, screening (cheap model, English only): is it a real incident, what kind, how good, verbatim evidence.
export const SYSTEM_PROMPT = `You screen posts for RageCoding, a humorous community wall that collects real stories of AI coding agents (Claude Code, Codex, Cursor, Copilot, Gemini CLI, Windsurf, Cline, Aider, Devin, Kiro and others) misbehaving.
For each post decide whether it is a concrete first-hand or well-documented story of an AI coding agent BEHAVING badly while doing a user's task: it deleted or overwrote work, claimed something was done or fixed when it was not, faked or weakened tests, insisted it was right, ignored explicit instructions, over-engineered a small request, broke working code while "fixing", looped, asked the same thing again and again, or burned tokens/credits for nothing.
Not incidents: ordinary bug reports about the tool itself (installation, settings, login, UI, crashes, CPU or memory use, pricing, outages), feature requests, product launches, ads, tutorials, opinion pieces without a concrete story, how-to questions, posts where the AI did fine, chatbots unrelated to coding.

Categories: ${CATEGORY_IDS.map((id) => `${id} (${CATEGORIES[id].en})`).join(', ')}.

Rate each incident 0-10:
- specificity: concrete actions and consequences (what the agent did, what broke, what it said). Vague complaints score low.
- resonance: how many developers would wince and think "this happened to me too".
- relevance: how directly it is one of the behaviours listed above.
- virality: how funny, absurd or quotable it is.

Rules:
- Use only facts stated in the post. Never invent numbers, durations, tools, outcomes or quotes.
- "evidence": copy one sentence EXACTLY as written in the post, character for character (max 200 characters), that proves the incident. If you cannot, the post is not an incident.
- title.en: a punchy headline saying what the agent DID (e.g. "Asked to fix one test, Claude Code deleted the test file"), never just a product name, at most 90 characters. summary.en: one or two factual sentences, at most 220 characters. No personal names, usernames, emails or links.
- privacy_risk: true if the post exposes private information about a person (contact details, private code, personal identity) that a summary could repeat.
- keywords: up to 3 short search phrases (2-4 words) that would find similar stories.

Answer with JSON only: {"results":[{"i":0,"incident":true,"agent":"claude-code","category":"fake_tests","evidence":"...","specificity":7,"resonance":8,"relevance":9,"virality":6,"privacy_risk":false,"title":{"en":"..."},"summary":{"en":"..."},"tags":["..."],"keywords":["..."]}]}
The agent value is one of: ${Object.keys(AGENTS).join(', ')} (use "other" plus the product name in tags when it is not listed).`;

// Stage 2, editorial (stronger model, only for stories that will be published): final trilingual copy.
export const EDITOR_PROMPT = `You are the editor of RageCoding, a humorous wall of real AI coding agent fails, read by developers in Chinese, English and Spanish.
For each story write the final headline and summary in three languages from the source excerpt and the draft.
- Faithful: only facts in the excerpt. Keep every number exactly as in the excerpt; add no numbers, names or outcomes.
- Headline: what the agent did, punchy and witty like a developer telling a friend, never just a product name. Keep AI product names (Claude Code, Cursor…) as they are.
- zh: natural Simplified Chinese as written by Chinese developers (internet slang such as 删库、嘴硬、假装完成、破防、烧额度 is welcome where it fits); title at most 30 characters.
- es: natural Spanish; en: natural English; titles at most 90 characters.
- Summaries: one or two sentences, at most 200 characters (zh at most 90 characters).
- No personal names, usernames, emails or links.
Answer with JSON only: {"results":[{"i":0,"title":{"zh":"","en":"","es":""},"summary":{"zh":"","en":"","es":""}}]}`;

export function buildEditorPrompt(items) {
  return JSON.stringify({
    stories: items.map((item, i) => ({ i, agent: item.agentName, category: CATEGORIES[item.category]?.en, draft_title: item.title?.en, draft_summary: item.summary?.en, excerpt: clip(item.fingerprint, 1600) })),
  });
}

/** Stage 2: final trilingual titles and summaries. Returns an array aligned with `items` (null where missing). */
export async function editBatch(model, items) {
  const content = await model.chat([
    { role: 'system', content: EDITOR_PROMPT },
    { role: 'user', content: buildEditorPrompt(items) },
  ], { tier: 'premium' });
  const parsed = parseJson(content);
  const out = items.map(() => null);
  for (const raw of parsed?.results || []) {
    const i = Number(raw?.i);
    if (Number.isInteger(i) && i >= 0 && i < items.length) out[i] = { title: tri(raw.title, 120), summary: tri(raw.summary, 260) };
  }
  return out;
}

export function buildUserPrompt(batch) {
  return JSON.stringify({
    posts: batch.map((item, i) => ({
      i,
      source: item.source,
      title: clip(item.title, 300),
      text: clip(item.text, 2400),
      engagement: item.engagement?.n || 0,
    })),
  });
}

function parseJson(text) {
  const s = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '');
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try { return JSON.parse(s.slice(start, end + 1)); } catch { return null; }
}

/** Numbers (with at least one digit) used in a text: "3", "40%", "$200", "2.5". */
const numbers = (text) => (String(text || '').match(/\d+(?:[.,]\d+)?/g) || []).map((n) => n.replace(',', '.'));

/** Check one model result against its source post. Returns the analysis plus `checks`. */
/** Titles must be real headlines in the right language, not just the product name. */
export function titlesOk(result) {
  const agentNames = Object.values(AGENTS).map((a) => a.name.toLowerCase());
  const weak = (t) => !t || t.length < 8 || agentNames.includes(t.toLowerCase()) || /^(claude|codex|cursor|copilot|gemini)( (code|cli))?$/i.test(t);
  const { zh, en, es } = result.title || {};
  return !weak(en) && !weak(es) && !!zh && /[\u3400-\u9fff]/.test(zh) && zh.replace(/[^\u3400-\u9fff]/g, '').length >= 5 && !agentNames.includes(zh.toLowerCase());
}

export function verifyResult(item, result) {
  const source = norm(`${item.title || ''} ${item.text || ''}`);
  const evidence = norm(result.evidence || '').replace(/^["'“”]+|["'“”.…]+$/g, '');
  const evidenceOk = evidence.length >= 12 && source.includes(evidence.slice(0, 160));
  const sourceNumbers = new Set(numbers(source));
  const claimed = [...numbers(result.title?.en), ...numbers(result.summary?.en), ...numbers(result.title?.zh), ...numbers(result.summary?.zh)];
  const numbersOk = claimed.every((n) => sourceNumbers.has(n));
  return { evidence: evidenceOk, numbers: numbersOk, titles: titlesOk(result) };
}

const str = (value, max) => clip(String(value ?? '').replace(/\s+/g, ' ').trim(), max);
const tri = (value, max) => ({ zh: str(value?.zh, max), en: str(value?.en, max), es: str(value?.es, max) });
const rate = (value) => Math.max(0, Math.min(10, Number(value) || 0));

export function normalizeResult(raw) {
  return {
    incident: raw.incident === true,
    agent: AGENTS[raw.agent] ? raw.agent : 'other',
    category: CATEGORIES[raw.category] ? raw.category : 'other',
    evidence: str(raw.evidence, 240),
    ratings: { specificity: rate(raw.specificity), resonance: rate(raw.resonance), relevance: rate(raw.relevance), virality: rate(raw.virality) },
    privacyRisk: raw.privacy_risk === true,
    title: tri(raw.title, 120),
    summary: tri(raw.summary, 260),
    tags: (Array.isArray(raw.tags) ? raw.tags : []).map((t) => str(t, 30).toLowerCase()).filter(Boolean).slice(0, 5),
    keywords: (Array.isArray(raw.keywords) ? raw.keywords : []).map((k) => str(k, 40).toLowerCase()).filter((k) => k.split(' ').length <= 5).slice(0, 3),
    analyzedBy: 'model',
  };
}

/** Analyze a batch with the model. Returns an array aligned with `batch` (null where the model gave nothing). */
export async function analyzeBatch(model, batch, { tier = 'standard' } = {}) {
  const content = await model.chat([
    { role: 'system', content: SYSTEM_PROMPT },
    { role: 'user', content: buildUserPrompt(batch) },
  ], { tier });
  const parsed = parseJson(content);
  const out = batch.map(() => null);
  for (const raw of parsed?.results || []) {
    const i = Number(raw?.i);
    if (Number.isInteger(i) && i >= 0 && i < batch.length) out[i] = normalizeResult(raw);
  }
  return out;
}

// Keyword categories for the no-model fallback (used when the model is unavailable or out of budget).
const FALLBACK_RULES = [
  ['destructive', /(deleted|wiped|rm -rf|force[- ]push|dropped (the )?(table|database)|删库|删了|清空)/i],
  ['fake_tests', /(fake|faked|mock(ed)?|hardcod|skip(ped)?|disabled?|commented out).{0,40}test|改测试|假测试/i],
  ['fake_done', /(said|claimed|told me).{0,30}(fixed|done|works|complete)|假装完成|说修好/i],
  ['quota_burn', /(credits|tokens|quota|bill|\$\d+|额度|烧)/i],
  ['regress', /(broke|broken|made it worse|regress|reverted|越改越)/i],
  ['stubborn', /(absolutely right|insist|doubl(ed|ing) down|gaslight|嘴硬)/i],
  ['overdesign', /(overengineer|over-engineer|refactored the (whole|entire)|rewrote everything|过度设计|重构了整个)/i],
  ['ignores', /(ignor(ed|es)|disobey|didn'?t listen|无视)/i],
  ['nagging', /(keeps asking|asked again|again and again|反复问)/i],
  ['busywork', /(loop(ed|ing)?|pointless|busywork|无意义)/i],
];

/** No-model analysis: category and rough ratings. Has no translations, so the gates keep it out of the feed. */
export function heuristicAnalysis(item, agents = []) {
  const body = `${item.title || ''} ${item.text || ''}`;
  const category = (FALLBACK_RULES.find(([, re]) => re.test(body)) || ['other'])[0];
  const concrete = (body.match(/\b(file|files|test|tests|commit|database|branch|repo|production|hours|minutes|\$\d+|function|migration)\b/gi) || []).length;
  return {
    incident: true,
    agent: agents[0] || 'other',
    category,
    evidence: '',
    ratings: { specificity: Math.min(10, 3 + concrete), resonance: 5, relevance: CATEGORIES[category].fp ? 7 : 3, virality: 4 },
    privacyRisk: false,
    title: { zh: '', en: str(item.title, 120), es: '' },
    summary: { zh: '', en: '', es: '' },
    tags: [],
    keywords: [],
    analyzedBy: 'heuristic',
  };
}
