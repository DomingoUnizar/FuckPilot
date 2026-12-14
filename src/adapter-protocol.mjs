// Versioned adapter contract shared by the HTTP daemon and the TypeScript/Python SDKs.
// Legacy /api/adapter/turn remains available; v1 adds explicit delivery and stop semantics.
import fs from 'node:fs';

export const ADAPTER_PROTOCOL = 'fuckpilot.adapter.v1';
export const ADAPTER_SCHEMA = JSON.parse(fs.readFileSync(new URL('../schema/adapter-v1.schema.json', import.meta.url), 'utf8'));
export const SUPPORT_LEVELS = Object.freeze(['full', 'listen-only', 'experimental']);
export const FULL_SUPPORT_CAPABILITIES = Object.freeze(['listen', 'roast', 'feedback', 'safeStop']);
export const FEEDBACK_MAX_AGE_MS = 6 * 3600e3;

const TURN_KEYS = ['schema', 'adapter', 'sessionId', 'turnId', 'agentName', 'cwd', 'platform', 'model', 'title', 'continuation', 'forced', 'delivery', 'items'];
const SESSION_KEYS = ['schema', 'adapter', 'sessionId'];
const ACK_KEYS = ['schema', 'adapter', 'sessionId', 'feedbackIds', 'delivered', 'via', 'error'];
const USER_TEXT_KEYS = ['kind', 'text', 'id', 'ts', 'human', 'fromFuckPilot'];
const ASSISTANT_TEXT_KEYS = ['kind', 'text', 'id', 'ts', 'fromFuckPilot'];
const TOOL_KEYS = ['kind', 'name', 'id', 'ts', 'input', 'workdir', 'output', 'pending', 'isError', 'exitCode', 'status', 'errorCode', 'httpStatus'];
const RUNTIME_KEYS = ['kind', 'status', 'ts'];
const RUNTIME_STATUSES = ['workspace_initializing', 'workspace_ready', 'quota_exhausted', 'quota_restored'];

export class ProtocolError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'ProtocolError';
    this.code = code;
    this.status = status;
  }
}

function object(value, path = 'body') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ProtocolError('invalid_envelope', `${path} must be an object`);
  return value;
}

function allowed(value, keys, path) {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) throw new ProtocolError('invalid_envelope', `${path}.${key} is not part of ${ADAPTER_PROTOCOL}`);
  }
}

function text(value, path, { max = 120, empty = false } = {}) {
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > max) {
    throw new ProtocolError('invalid_envelope', `${path} must be a ${empty ? '' : 'non-empty '}string of at most ${max} characters`);
  }
  return value;
}

function boolean(value, path) {
  if (value !== undefined && typeof value !== 'boolean') throw new ProtocolError('invalid_envelope', `${path} must be a boolean`);
}

function optionalText(value, path, max) {
  if (value !== undefined) text(value, path, { max, empty: true });
}

function schema(value) {
  object(value);
  if (value.schema !== ADAPTER_PROTOCOL) {
    throw new ProtocolError('unsupported_protocol_version', `schema must be ${ADAPTER_PROTOCOL}`);
  }
}

export function protocolSession(body) {
  schema(body);
  allowed(body, SESSION_KEYS, 'body');
  const adapter = text(body.adapter, 'adapter', { max: 64 });
  if (!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(adapter)) throw new ProtocolError('invalid_adapter', 'adapter contains unsupported characters');
  const sessionId = text(body.sessionId, 'sessionId', { max: 120 });
  return { adapter, sessionId };
}

function validateItem(item, index) {
  object(item, `items[${index}]`);
  const path = `items[${index}]`;
  if (item.kind === 'user' || item.kind === 'assistant' || item.kind === 'system') {
    allowed(item, item.kind === 'user' ? USER_TEXT_KEYS : ASSISTANT_TEXT_KEYS, path);
    text(item.text, `${path}.text`, { max: 20000 });
    optionalText(item.id, `${path}.id`, 160);
    boolean(item.human, `${path}.human`);
    boolean(item.fromFuckPilot, `${path}.fromFuckPilot`);
  } else if (item.kind === 'tool') {
    allowed(item, TOOL_KEYS, path);
    text(item.name, `${path}.name`, { max: 80 });
    optionalText(item.id, `${path}.id`, 160);
    optionalText(item.workdir, `${path}.workdir`, 4096);
    optionalText(item.status, `${path}.status`, 120);
    boolean(item.pending, `${path}.pending`);
    boolean(item.isError, `${path}.isError`);
    if (item.exitCode !== undefined && !Number.isInteger(item.exitCode)) throw new ProtocolError('invalid_envelope', `${path}.exitCode must be an integer`);
    if (item.httpStatus !== undefined && (!Number.isInteger(item.httpStatus) || item.httpStatus < 100 || item.httpStatus > 599)) {
      throw new ProtocolError('invalid_envelope', `${path}.httpStatus must be an HTTP status`);
    }
    if (item.errorCode !== undefined && !['string', 'number'].includes(typeof item.errorCode)) {
      throw new ProtocolError('invalid_envelope', `${path}.errorCode must be a string or integer`);
    }
    if (typeof item.errorCode === 'number' && !Number.isInteger(item.errorCode)) {
      throw new ProtocolError('invalid_envelope', `${path}.errorCode must be a string or integer`);
    }
  } else if (item.kind === 'runtime') {
    allowed(item, RUNTIME_KEYS, path);
    if (!RUNTIME_STATUSES.includes(item.status)) throw new ProtocolError('invalid_runtime_status', `${path}.status is not supported`);
  } else {
    throw new ProtocolError('invalid_item_kind', `${path}.kind must be user, assistant, system, tool, or runtime`);
  }
  if (item.ts !== undefined && (!Number.isInteger(item.ts) || item.ts < 0)) throw new ProtocolError('invalid_envelope', `${path}.ts must be a non-negative integer`);
}

export function protocolTurn(body) {
  schema(body);
  allowed(body, TURN_KEYS, 'body');
  const { adapter, sessionId } = protocolSession(Object.fromEntries(Object.entries(body).filter(([key]) => SESSION_KEYS.includes(key))));
  if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 200) {
    throw new ProtocolError('invalid_items', 'items must contain between 1 and 200 events');
  }
  body.items.forEach(validateItem);
  optionalText(body.turnId, 'turnId', 160);
  optionalText(body.agentName, 'agentName', 80);
  optionalText(body.cwd, 'cwd', 4096);
  optionalText(body.platform, 'platform', 120);
  optionalText(body.model, 'model', 160);
  optionalText(body.title, 'title', 120);
  boolean(body.continuation, 'continuation');
  boolean(body.forced, 'forced');
  if (body.delivery !== undefined && !['sync', 'queue'].includes(body.delivery)) throw new ProtocolError('invalid_delivery', 'delivery must be sync or queue');
  return { ...body, adapter, sessionId, delivery: body.delivery || 'sync' };
}

export function protocolAck(body) {
  const session = protocolSession(Object.fromEntries(Object.entries(body || {}).filter(([key]) => SESSION_KEYS.includes(key))));
  allowed(body, ACK_KEYS, 'body');
  if (!Array.isArray(body.feedbackIds) || body.feedbackIds.length < 1 || body.feedbackIds.length > 20) {
    throw new ProtocolError('invalid_feedback_ids', 'feedbackIds must contain between 1 and 20 IDs');
  }
  const feedbackIds = [...new Set(body.feedbackIds.map((id, i) => text(id, `feedbackIds[${i}]`, { max: 120 })))];
  if (feedbackIds.length !== body.feedbackIds.length) throw new ProtocolError('invalid_feedback_ids', 'feedbackIds must be unique');
  if (typeof body.delivered !== 'boolean') throw new ProtocolError('invalid_delivery', 'delivered must be a boolean');
  optionalText(body.via, 'via', 40);
  optionalText(body.error, 'error', 300);
  return { ...session, feedbackIds, delivered: body.delivered, via: body.via || 'adapter-v1', error: body.error || '' };
}

/** A support declaration is data, not a marketing label. Full support needs host-level evidence. */
export function validateSupportDeclaration(declaration) {
  object(declaration, 'declaration');
  if (!SUPPORT_LEVELS.includes(declaration.level)) throw new ProtocolError('invalid_support_level', 'level must be full, listen-only, or experimental');
  const evidence = declaration.evidence || {};
  const required = declaration.level === 'full' ? FULL_SUPPORT_CAPABILITIES : declaration.level === 'listen-only' ? ['listen'] : [];
  for (const capability of required) {
    const item = evidence[capability];
    if (!item || item.status !== 'verified' || item.kind !== 'host-e2e' || typeof item.reference !== 'string' || !item.reference.trim() ||
      typeof item.verifiedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/i.test(item.verifiedAt) ||
      !Number.isFinite(Date.parse(item.verifiedAt))) {
      throw new ProtocolError('missing_support_evidence', `${declaration.level} requires host-e2e evidence for ${capability}`);
    }
  }
  return { ...declaration, evidence };
}

export function protocolDescriptor() {
  return {
    schema: ADAPTER_PROTOCOL,
    schemaDocument: ADAPTER_SCHEMA,
    supportLevels: SUPPORT_LEVELS,
    fullSupportCapabilities: FULL_SUPPORT_CAPABILITIES,
    features: {
      turnSubmission: true,
      automaticJudgement: true,
      synchronousFeedback: true,
      queuedFeedback: true,
      explicitAcknowledgement: true,
      sessionStatus: true,
      safeStop: true,
      explicitResume: true,
    },
    endpoints: [
      'GET /api/v1/protocol',
      'POST /api/v1/turns',
      'POST /api/v1/feedback/poll',
      'POST /api/v1/feedback/ack',
      'GET /api/v1/session?schema=...&adapter=...&sessionId=...',
      'POST /api/v1/session/stop',
      'POST /api/v1/session/resume',
    ],
  };
}

export function pendingFeedback(state, sessionKey, now = Date.now()) {
  const session = state.sessions?.[sessionKey];
  if (session?.protocolStopped || session?.blocks?.length) return [];
  return (state.queue?.[sessionKey] || [])
    .filter((item) => item.requiresAck && now - item.createdAt < FEEDBACK_MAX_AGE_MS)
    .slice(0, 20).map(({ requiresAck, ...item }) => item);
}

export function setProtocolStopped(state, sessionKey, stopped, now = Date.now()) {
  const session = (state.sessions[sessionKey] ||= {});
  if (stopped) {
    const discarded = state.queue[sessionKey]?.length || 0;
    session.protocolStopped = true;
    session.protocolStoppedAt = now;
    session.blockRevision = (session.blockRevision || 0) + 1;
    session.chain = 0;
    delete state.queue[sessionKey];
    return { discarded, stoppedAt: now };
  }
  delete session.protocolStopped;
  delete session.protocolStoppedAt;
  return { discarded: 0, stoppedAt: null };
}
