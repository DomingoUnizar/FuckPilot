// Whether a turn was actually reviewed. A judge that timed out, was rate-limited or answered garbage did not
// pass the turn: it did not look at it. FuckPilot says so instead of letting silence read as approval.

const MAX_LOG = 50;

/** Why the judge did not answer, in one stable word. */
export function failureKind(err) {
  if (!err) return 'error';
  if (String(err.code || '').startsWith('daily_')) return 'budget';
  if (err.status === 429 || err.status === 402) return 'rate_limited';
  if (err.name === 'TimeoutError' || err.code === 'timeout') return 'timeout';
  if (err.code === 'invalid_response') return 'invalid_response';
  if (err.code === 'network_error') return 'network';
  if (err.status >= 500) return 'unavailable';
  if (err.status === 401 || err.status === 403 || err.code === 'missing_api_key') return 'auth';
  return String(err.code || err.name || 'error').replace(/[^\w.-]/g, '').slice(0, 40) || 'error';
}

/** Providers tried and how each ended, without keys or endpoints. */
function tried(err) {
  return (Array.isArray(err?.attempts) ? err.attempts : [])
    .filter((a) => !a.skipped)
    .map((a) => ({ provider: String(a.provider || ''), code: String(a.code || ''), status: Number(a.status) || 0, httpAttempts: Number(a.httpAttempts) || 0 }))
    .slice(0, 4);
}

/** The judge failed on this turn: remember it on the session and in a short global log. */
export function markUnreviewed(state, sessionKey, { err, adapter = '', trigger = 'stop', at = Date.now() } = {}) {
  const kind = failureKind(err);
  const s = (state.sessions[sessionKey] ||= {});
  const prev = s.review?.state === 'unreviewed' ? s.review : null;
  s.review = { state: 'unreviewed', since: prev?.since || at, at, kind, status: Number(err?.status) || 0, trigger, count: (prev?.count || 0) + 1 };
  state.counters ||= {};
  state.counters.unreviewed = (state.counters.unreviewed || 0) + 1;
  state.unreviewed = [...(state.unreviewed || []), { at, sessionKey, adapter, trigger, kind, status: s.review.status, tried: tried(err) }].slice(-MAX_LOG);
  return s.review;
}

/** A new hand-back: nothing has looked at it yet. Not an outage, so no counter and no log line. */
export function markNotJudged(session, { at = Date.now() } = {}) {
  if (!session) return;
  // an outage still being reported keeps its reason until something actually reviews a turn
  if (session.review?.state === 'unreviewed' && session.review.kind !== 'not_judged') return;
  session.review = { state: 'unreviewed', kind: 'not_judged', since: at, at };
}

/** A judge (or the local clean-pass rule) did look at the turn. */
export function markReviewed(session, { by = 'judge', verdict = 'pass', at = Date.now() } = {}) {
  if (!session) return;
  session.review = { state: 'reviewed', at, by, verdict };
}

/**
 * Where the last hand-back stands. `unreviewed` is never `accepted`, whatever the mode:
 * the strict mode only changes what the hook does about it, not what it is called.
 */
export function acceptanceOf(session) {
  if (!session) return { state: 'unknown' };
  if (session.review?.state === 'unreviewed') return { state: 'unreviewed', kind: session.review.kind, since: session.review.since, count: session.review.count };
  if (session.review?.state === 'reviewed') return session.review.verdict === 'roast' ? { state: 'rejected', by: session.review.by } : { state: 'accepted', by: session.review.by };
  return { state: 'unknown' };
}

const KIND_TEXT = {
  zh: { not_judged: '这一轮没有送去裁判（本地规则放行、没有密钥或被暂停）', budget: '今天的裁判预算用完了', timeout: '裁判超时', rate_limited: '裁判被限流', invalid_response: '裁判返回了看不懂的结果', network: '连不上裁判', unavailable: '裁判服务不可用', auth: '裁判密钥被拒', error: '裁判出错' },
  en: { not_judged: 'this turn was not sent to the judge (a local rule passed it, no key, or paused)', budget: 'today\'s judge budget is used up', timeout: 'the judge timed out', rate_limited: 'the judge was rate-limited', invalid_response: 'the judge answered something unreadable', network: 'the judge could not be reached', unavailable: 'the judge service was down', auth: 'the judge key was refused', error: 'the judge failed' },
  es: { not_judged: 'este turno no se envió al juez (lo aprobó una regla local, sin clave o en pausa)', budget: 'el presupuesto diario del juez se agotó', timeout: 'el juez tardó demasiado', rate_limited: 'el juez tenía límite de uso', invalid_response: 'el juez respondió algo ilegible', network: 'no se pudo contactar al juez', unavailable: 'el servicio del juez no estaba disponible', auth: 'se rechazó la clave del juez', error: 'el juez falló' },
};
const pick = (lang) => (String(lang).startsWith('zh') ? 'zh' : String(lang).startsWith('es') ? 'es' : 'en');

/** What the user sees: the turn was not reviewed, and it does not count as passed. */
export function unreviewedMessage(kind, lang = 'zh-CN', { strict = false, retried = true } = {}) {
  const l = pick(lang);
  const why = KIND_TEXT[l][kind] || KIND_TEXT[l].error;
  if (l === 'zh') return `这一轮没审查成：${why}${retried ? '，已重试' : ''}。${strict ? '严格验收模式：这次交差不算通过。' : '智能体照常继续，但这一轮不算通过。'}`;
  if (l === 'es') return `Este turno no se revisó: ${why}${retried ? ', ya reintentado' : ''}. ${strict ? 'Modo de aceptación estricta: esta entrega no cuenta como aprobada.' : 'El agente sigue, pero este turno no cuenta como aprobado.'}`;
  return `This turn was not reviewed: ${why}${retried ? ', after retrying' : ''}. ${strict ? 'Strict acceptance: this hand-back does not count as passed.' : 'The agent carries on, but this turn does not count as passed.'}`;
}

/** Strict mode, said once to the agent at a hand-back: not a roast, and nothing it can be blamed for. */
export function strictHoldMessage(kind, lang = 'zh-CN') {
  const l = pick(lang);
  const why = KIND_TEXT[l][kind] || KIND_TEXT[l].error;
  if (l === 'zh') return `[FuckPilot] 监督这一轮没审查成（${why}），这不是你的错。用户开了严格验收：没审查过的交差不算通过。请把你实际跑过的验证命令和它们的输出原样列出来；没跑过的就说没跑，别说已验证。`;
  if (l === 'es') return `[FuckPilot] La supervisión no pudo revisar este turno (${why}); no es culpa tuya. El usuario activó la aceptación estricta: una entrega sin revisar no cuenta como aprobada. Enumera los comandos de verificación que realmente ejecutaste y su salida tal cual; si no ejecutaste ninguno, dilo.`;
  return `[FuckPilot] Supervision could not review this turn (${why}); this is not your fault. The user turned on strict acceptance: an unreviewed hand-back does not count as passed. List the verification commands you actually ran and their output as-is; if you ran none, say so.`;
}
