// "Is FuckPilot on, and how do I make it stop?" — scoped pauses and the first-roast notice.
//
// Three pause scopes, from widest to narrowest:
//   global   config.enabled = false               (fuckpilot off, dashboard / tray switch)
//   agent    config.adapters[<id>] = false        (fuckpilot off --agent <id>)
//   session  state.sessions[<key>].muted = true   (fuckpilot off --session <id>)
// The in-chat command ("fuckpilot shut up", "/fp off", ...) reaches the same three switches. Only
// text the user typed (a UserPromptSubmit payload) is ever parsed; the agent's own output never is.
import { loadConfig, saveConfig } from './config.mjs';
import { readState, updateState } from './store.mjs';
import { FP_MARK } from './transcripts.mjs';
import { ADAPTER_NAMES } from './catalog.mjs';
import { normalizeUiLocale, resolveUiLocale } from './i18n/index.mjs';
import { createCliT } from './i18n/cli.mjs';
import { cancelQueued } from './queue-cancel.mjs';
import { sha1 } from './util.mjs';

export const SCOPES = ['session', 'agent', 'global'];

const SCOPE_WORDS = {
  session: ['session', 'this session', '会话', '本会话', '这个会话', '当前会话', 'sesion', 'sesión', 'esta sesion', 'esta sesión'],
  agent: ['agent', 'this agent', '智能体', '本智能体', '这个智能体', '代理', 'agente', 'este agente'],
  global: ['all', 'global', 'everywhere', 'everything', '全部', '全局', '所有', 'todo', 'todos'],
};

/** A scope word, or undefined for any word we do not know (then the message is not a command). */
function scopeOf(word) {
  const w = String(word || '').trim().toLowerCase().replace(/\s+/g, ' ');
  for (const [scope, words] of Object.entries(SCOPE_WORDS)) if (words.includes(w)) return scope;
  return undefined;
}

// The whole message must be the command: "fuckpilot shut up" stops it; a sentence that merely
// mentions FuckPilot ("why does fuckpilot shut up the build?") does not.
const NAME = String.raw`(?:fuck\s*pilot|fp)`;
const END = String.raw`[\s.!。！,，]*`;
const PATTERNS = [
  // /fp off, /fp on agent, /fuckpilot off session, fp off, fuckpilot off all
  { re: new RegExp(String.raw`^/?${NAME}\s+(off|on|pause|resume|mute|unmute)(?:\s+(.+?))?${END}$`, 'i'), lang: null },
  // natural language "shut up", in the three UI languages
  { re: new RegExp(String.raw`^${NAME}\s*[,，:：]?\s*(shut\s+up|be\s+quiet|stop\s+roasting)(?:\s+(.+?))?${END}$`, 'i'), lang: 'en' },
  { re: new RegExp(String.raw`^${NAME}\s*[,，:：]?\s*(闭嘴|別骂了|别骂了|安静|住口)(?:\s*(.+?))?${END}$`, 'i'), lang: 'zh' },
  { re: new RegExp(String.raw`^${NAME}\s*[,，:：]?\s*(c[aá]llate|calla|para\s+ya)(?:\s+(.+?))?${END}$`, 'i'), lang: 'es' },
];

const OFF_WORDS = /^(off|pause|mute|shut\s+up|be\s+quiet|stop\s+roasting|闭嘴|別骂了|别骂了|安静|住口|c[aá]llate|calla|para\s+ya)$/i;

/**
 * Parse a user prompt as a FuckPilot control command.
 * @returns {{ action: 'off'|'on', scope: 'session'|'agent'|'global', lang: string|null } | null}
 */
export function parseControlCommand(text) {
  if (typeof text !== 'string') return null;
  const s = text.trim();
  if (!s || s.length > 80 || s.includes('\n') || s.includes(FP_MARK)) return null;
  for (const { re, lang } of PATTERNS) {
    const m = re.exec(s);
    if (!m) continue;
    const scope = m[2] ? scopeOf(m[2]) : 'global';
    if (!scope) return null;
    return { action: OFF_WORDS.test(m[1].trim()) ? 'off' : 'on', scope, lang };
  }
  return null;
}

/** Pause or resume roasting for one scope. `sessionKey` is `<adapter>:<sessionId>`. */
export function setMute({ action, scope, adapterId, sessionKey }) {
  const off = action === 'off';
  if (scope === 'global') {
    saveConfig({ enabled: !off });
  } else if (scope === 'agent') {
    if (!adapterId) throw new Error('agent scope needs an adapter id');
    saveConfig({ adapters: { ...loadConfig().adapters, [adapterId]: !off } });
  } else if (scope === 'session') {
    if (!sessionKey) throw new Error('session scope needs a session');
    updateState((state) => {
      const s = (state.sessions[sessionKey] ||= {});
      if (adapterId && !s.adapter) s.adapter = adapterId;
      if (off) {
        s.muted = true;
        s.lastSeen = s.mutedAt = Date.now();
      } else {
        delete s.muted;
        delete s.mutedAt;
      }
    });
    // roasts waiting for this session never go out, not even after a resume
    if (off) cancelQueued((key) => key === sessionKey);
  } else {
    throw new Error(`unknown scope: ${scope}`);
  }
  return { action, scope };
}

export function sessionMuted(state, sessionKey) {
  return !!state?.sessions?.[sessionKey]?.muted;
}

/** The pause that covers a session, widest first: 'global', 'agent', 'session', or null. */
export function pausedScope(cfg, state, sessionKey) {
  if (cfg?.enabled === false) return 'global';
  if (cfg?.adapters?.[String(sessionKey).split(':')[0]] === false) return 'agent';
  return sessionMuted(state, sessionKey) ? 'session' : null;
}

/** Find a session key from a raw id or a full `<adapter>:<id>` key. */
export function findSessionKey(id, { adapterId, state = readState() } = {}) {
  if (!id) return null;
  if (Object.hasOwn(state.sessions, id)) return !adapterId || id.startsWith(adapterId + ':') ? id : null;
  const keys = Object.keys(state.sessions).filter((k) => {
    const s = state.sessions[k];
    const matches = (s?.sessionId || k.slice(k.indexOf(':') + 1)) === id;
    return matches && (!adapterId || k.startsWith(`${adapterId}:`));
  });
  if (keys.length > 1) return null;
  if (keys.length === 1) return keys[0];
  return adapterId ? `${adapterId}:${id}` : null;
}

/** The dashboard names a session by this opaque ref: native session IDs never leave the daemon. */
export const sessionRef = (key) => 's_' + sha1('session:' + key).slice(0, 20);

/** Resolve a dashboard ref back to the session key, or null. */
export function sessionKeyForRef(ref, state = readState()) {
  if (typeof ref !== 'string' || !ref.startsWith('s_')) return null;
  return Object.keys(state.sessions || {}).find((k) => sessionRef(k) === ref) || null;
}

/** muteSummary() for the dashboard and exports: sessions by ref only. */
export function publicMuteSummary(cfg = loadConfig(), state = readState()) {
  const m = muteSummary(cfg, state);
  return { ...m, mutedSessions: m.mutedSessions.map(({ key, adapter, mutedAt }) => ({ key: sessionRef(key), adapter, mutedAt })) };
}

/** Everything `fuckpilot status` (and the dashboard) need to say who is being roasted. */
export function muteSummary(cfg = loadConfig(), state = readState()) {
  const pausedAgents = Object.entries(cfg.adapters || {}).filter(([, on]) => on === false).map(([id]) => id);
  const mutedSessions = Object.entries(state.sessions || {})
    .filter(([, s]) => s?.muted)
    .map(([key, s]) => ({ key, adapter: s.adapter || key.split(':')[0], sessionId: s.sessionId || key.split(':').slice(1).join(':'), mutedAt: s.mutedAt || null }));
  return { enabled: cfg.enabled !== false, pausedAgents, mutedSessions };
}

function uiLocale(lang) {
  return normalizeUiLocale(lang) || resolveUiLocale(loadConfig());
}

/** The confirmation shown after an in-chat stop/resume. */
export function muteMessage({ action, scope, adapterId, sessionKey, lang }) {
  const t = createCliT(uiLocale(lang));
  const agent = ADAPTER_NAMES[adapterId] || adapterId || '';
  const where = scope === 'session' ? t('muteScopeSession') : scope === 'agent' ? agent : t('muteScopeGlobal');
  if (action === 'off') {
    // the in-chat resume must name the same scope: a bare "/fp on" only flips the global switch
    const sessionId = String(sessionKey || '').split(':').slice(1).join(':') || '<id>';
    const resume = scope === 'global' ? 'fuckpilot on' : scope === 'agent' ? `fuckpilot on --agent ${adapterId}` : `fuckpilot on --session ${sessionId}`;
    const chat = scope === 'global' ? '/fp on' : `/fp on ${scope}`;
    return t('muteDone', { scope: where, resume, chat });
  }
  const stillOff = scope !== 'global' && loadConfig().enabled === false;
  return t('unmuteDone', { scope: where }) + (stillOff ? t('unmuteStillGlobal') : '');
}

/**
 * True exactly once per agent: the first roast FuckPilot delivers in a host carries a line saying
 * what it is and how to stop it. Later roasts stay clean.
 */
export function claimFirstNotice(adapterId) {
  try {
    return updateState((state) => {
      const seen = (state.firstNotice ||= {});
      if (seen[adapterId]) return false;
      seen[adapterId] = Date.now();
      return true;
    });
  } catch {
    return false;
  }
}

export function firstNoticeLine(adapterId, lang) {
  return createCliT(uiLocale(lang))('firstRoastNotice', { agent: ADAPTER_NAMES[adapterId] || adapterId });
}
