// Only completed tool results and host lifecycle events enter this module.
import { createT } from '../dashboard/i18n/core.js';
import { CATALOGS } from '../dashboard/i18n/index.js';
import { sha1 } from './util.mjs';
import { resolveBlockerNotes, upsertBlockerNote } from './notes.mjs';
import { observeTool, unresolvedBlocks } from './blocker-signals.mjs';

export { observeTool, unresolvedBlocks } from './blocker-signals.mjs';
export function githubAuthHint(observations) {
  const ssh = observations.findLast((o) => o?.kind === 'ssh');
  if (!ssh) return null;
  if (!ssh.host) return { id: 'check_auth_route', detail: '本次 SSH 公钥认证失败。核对该远端主机已有的 SSH 身份或 HTTPS 登录，单次失败不足以确认需要用户授权。' };
  const login = observations.findLast((o) => o?.githubLogin !== undefined)?.githubLogin;
  return { id: 'check_auth_route', detail: login === true
    ? '本轮 gh auth status 确认 github.com 已登录。核对该账号能否完成本次仓库操作。'
    : 'GitHub 只拒绝了这次 SSH 公钥认证。核对已有 SSH 身份、HTTPS 或 gh 登录的执行记录。仓库权限尚待确认。' };
}

export function resetBlockers(session) {
  delete session.blocks;
  delete session.liveBlocks;
  delete session.blockPrompt;
  delete session.blockTurn;
  delete session.blockHuman;
  delete session.pendingPrompt;
  delete session.lastLiveSsh;
  delete session.githubLogin;
  if (session.lastAction === 'blocked') session.lastAction = 'pass';
}

// Called under the same state lock as queue delivery and budget reservation.
// Live hooks may arrive before the transcript is flushed. Retain their sparse
// outcomes until the transcript includes the call or a later result for it.
export function checkBlockers(state, sessionKey, observations, { live = false, prompt, turnId, humanId, continuation } = {}) {
  const s = (state.sessions[sessionKey] ||= {});
  let promptKey = prompt && sha1(prompt);
  if (s.pendingPrompt && promptKey) {
    if (s.pendingPrompt === promptKey) delete s.pendingPrompt;
    else if (s.liveBlocks && (!turnId || !s.blockTurn || s.blockTurn === turnId)) {
      // The submit hook already started a new turn and a live result followed.
      // A stale transcript from the previous prompt cannot undo that result.
      observations = [];
      promptKey = null;
      humanId = null;
    }
  }
  const newTurn = (turnId && s.blockTurn && turnId !== s.blockTurn) ||
    (humanId && s.blockHuman && humanId !== s.blockHuman) || (promptKey && s.blockPrompt && promptKey !== s.blockPrompt);
  if (!continuation && newTurn) resetBlockers(s);
  if (promptKey) s.blockPrompt = promptKey;
  if (turnId) s.blockTurn = turnId;
  if (humanId) s.blockHuman = humanId;
  const previous = s.blocks || [];
  const overlay = s.liveBlocks || {};
  const seen = new Set(observations.map((o) => o.id).filter(Boolean));
  const latest = new Map(observations.map((o) => [o.key, o]));
  if (live) {
    for (const obs of observations) {
      if (obs.kind === 'ssh') {
        const prior = overlay[obs.key];
        obs.repeated = !!(s.lastLiveSsh === obs.key && prior && (prior.repeated || (obs.id && prior.id && obs.id !== prior.id)));
        s.lastLiveSsh = obs.key;
      } else delete s.lastLiveSsh;
      if (obs.kind || obs.githubLogin !== undefined || overlay[obs.key] || previous.some((b) => b.key === obs.key)) {
        overlay[obs.key] = { ...obs, ts: obs.ts || new Date().toISOString() };
      }
    }
  } else {
    for (const [key, obs] of Object.entries(overlay)) {
      const current = latest.get(key);
      if (obs.id && current?.id === obs.id) {
        // A generic transcript error for the same call cannot overrule the
        // host's explicit denial. Only a later attempt can resolve it.
        if (current.kind === obs.kind) delete overlay[key];
      } else if ((current && obs.id && seen.has(obs.id)) || Date.parse(current?.ts) > Date.parse(obs.ts)) {
        delete overlay[key];
      } else if (obs.kind === 'initializing' && latest.get('workspace')?.kind === null &&
        Date.parse(latest.get('workspace').ts) >= Date.parse(obs.ts)) {
        delete overlay[key];
      }
    }
  }
  const liveEvidence = Object.values(overlay);
  const login = [...observations, ...liveEvidence].findLast((o) => o.githubLogin !== undefined);
  if (login) s.githubLogin = login.githubLogin;
  // Count consecutive attempts within one evidence stream. Replaying a hook
  // and its transcript is still just one SSH failure.
  let blocks = unresolvedBlocks(observations, previous, s.githubLogin);
  if (!live) blocks = unresolvedBlocks(liveEvidence, blocks, s.githubLogin);
  if (Object.keys(overlay).length) s.liveBlocks = overlay;
  else delete s.liveBlocks;
  if (!blocks.length) {
    delete s.blocks;
    if (s.lastAction === 'blocked') s.lastAction = 'pass';
    resolveBlockerNotes(state, sessionKey, 'cleared');
    return null;
  }
  s.blocks = blocks;
  const blocker = blocks.at(-1);
  const last = previous.at(-1);
  const repeat = last?.key === blocker.key && last.kind === blocker.kind;
  if (!repeat) s.blockRevision = (s.blockRevision || 0) + 1;
  s.lastAction = 'blocked';
  s.chain = 0;
  s.lastTurnCrimes = [];
  s.lastTurnSignals = [];
  delete state.queue[sessionKey];
  upsertBlockerNote(state, sessionKey, s, blocker);
  return { blocker, repeat };
}

export function blockedResult({ blocker, repeat }, locale) {
  const { kind, operation } = blocker;
  return {
    action: 'pass',
    reason: repeat ? 'repeated_blocker' : 'objective_blocker',
    blocker: { kind, operation },
    guidance: createT(CATALOGS, locale)('blocker_' + kind, { operation }),
    notify: !repeat,
  };
}
