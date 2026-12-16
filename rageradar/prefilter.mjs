// Cheap keyword pre-filter. Runs on every collected post before anything costs money.
import { AGENTS, RAGE_SIGNALS, NOISE_SIGNALS, SOURCES } from './config.mjs';
import { norm } from './util.mjs';

// Sources whose posts are about one agent by definition.
const SOURCE_AGENT = { 'cursor-forum': 'cursor' };
const REPO_AGENT = { 'anthropics/claude-code': 'claude-code', 'openai/codex': 'codex', 'google-gemini/gemini-cli': 'gemini-cli', 'cline/cline': 'cline', 'RooCodeInc/Roo-Code': 'roo-code' };
const REDDIT_AGENT = { ClaudeAI: 'claude-code', ClaudeCode: 'claude-code', cursor: 'cursor', codex: 'codex', GithubCopilot: 'copilot', CLine: 'cline', RooCode: 'roo-code', windsurf: 'windsurf', Trae: 'trae' };

/** Agent ids mentioned in a text. `extra` are discovered agent names ({ id, match[] }). */
export function detectAgents(text, extra = []) {
  const s = ` ${norm(text)} `;
  const found = [];
  for (const [id, agent] of Object.entries(AGENTS)) {
    if (agent.match.some((m) => s.includes(m.toLowerCase()))) found.push(id);
  }
  for (const agent of extra) if (agent.match.some((m) => s.includes(m.toLowerCase())) && !found.includes(agent.id)) found.push(agent.id);
  return found;
}

export function impliedAgent(item) {
  if (SOURCE_AGENT[item.source]) return SOURCE_AGENT[item.source];
  if (item.source === 'github') return REPO_AGENT[item.sourceId.split('#')[0]] || null;
  if (item.source === 'reddit') {
    const m = /\/r\/([A-Za-z0-9_]+)/.exec(item.community || '');
    return m ? REDDIT_AGENT[m[1]] || null : null;
  }
  return null;
}

const countHits = (s, list) => list.reduce((n, word) => n + (s.includes(word.toLowerCase()) ? 1 : 0), 0);

/**
 * Decide whether a raw post deserves a model call. Returns { pass, reason, pre, agents }.
 * `pre` is a rough 0..1 priority used to pick which posts get the limited model budget.
 */
export function prefilter(item, { maxAgeDays = 45, extraAgents = [], now = Date.now() } = {}) {
  const body = `${item.title || ''}\n${item.text || ''}`;
  const s = norm(body);
  if (s.length < 40) return { pass: false, reason: 'too_short' };
  const age = (now - Date.parse(item.postedAt)) / 86400000;
  if (!Number.isFinite(age) || age > maxAgeDays) return { pass: false, reason: 'too_old' };
  const implied = impliedAgent(item);
  const agents = detectAgents(body, extraAgents);
  if (implied && !agents.includes(implied)) agents.unshift(implied);
  if (!agents.length) return { pass: false, reason: 'no_agent' };
  const rage = countHits(s, RAGE_SIGNALS);
  const noise = countHits(s, NOISE_SIGNALS);
  if (rage === 0) return { pass: false, reason: 'no_signal' };
  if (noise >= 2 || (noise >= 1 && rage < 2)) return { pass: false, reason: 'noise' };
  const viral = SOURCES[item.source]?.viral || 100;
  const heat = Math.min(1, Math.log10(1 + (item.engagement?.n || 0)) / Math.log10(1 + viral));
  const pre = Math.min(1, rage / 5) * 0.6 + heat * 0.3 + (agents.length ? 0.1 : 0);
  return { pass: true, reason: 'ok', pre, agents };
}
