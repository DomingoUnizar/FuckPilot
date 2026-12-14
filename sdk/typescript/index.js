export const ADAPTER_PROTOCOL = 'fuckpilot.adapter.v1';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export class FuckPilotError extends Error {
  constructor(message, { code = 'sdk_error', status = 0, details = null, cause } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'FuckPilotError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

function baseUrlOf(value) {
  let url;
  try { url = new URL(value); } catch { throw new FuckPilotError('baseUrl must be a valid URL', { code: 'invalid_base_url' }); }
  if (url.protocol !== 'http:' || !LOOPBACK_HOSTS.has(url.hostname)) {
    throw new FuckPilotError('The v1 SDK only connects to a loopback FuckPilot daemon over HTTP', { code: 'invalid_base_url' });
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new FuckPilotError('baseUrl must not contain credentials, a query, or a fragment', { code: 'invalid_base_url' });
  }
  return url.origin + url.pathname.replace(/\/+$/, '');
}

function wait(ms, signal) {
  if (signal?.aborted || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    }
    signal?.addEventListener('abort', done, { once: true });
  });
}

export class FuckPilotClient {
  #token;
  #fetch;

  constructor({
    baseUrl = 'http://127.0.0.1:2333',
    token,
    adapter,
    sessionId,
    agentName,
    fetch: fetchImpl = globalThis.fetch,
    timeoutMs = 30000,
  } = {}) {
    if (typeof token !== 'string' || !token.trim()) throw new FuckPilotError('A local daemon token is required', { code: 'token_required' });
    if (typeof fetchImpl !== 'function') throw new FuckPilotError('A Fetch API implementation is required', { code: 'fetch_required' });
    Object.defineProperty(this, 'baseUrl', { value: baseUrlOf(baseUrl), enumerable: true });
    this.#token = token;
    this.adapter = adapter;
    this.sessionId = sessionId;
    this.agentName = agentName;
    this.#fetch = fetchImpl;
    this.timeoutMs = Math.max(1, Number(timeoutMs) || 30000);
  }

  async _request(path, { method = 'GET', body, signal, timeoutMs = this.timeoutMs } = {}) {
    const controller = new AbortController();
    const abort = () => controller.abort(signal?.reason);
    if (signal?.aborted) abort();
    else signal?.addEventListener('abort', abort, { once: true });
    const timer = setTimeout(() => controller.abort('timeout'), Math.max(1, Number(timeoutMs) || this.timeoutMs));
    try {
      const response = await this.#fetch(this.baseUrl + path, {
        method,
        redirect: 'error',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          'x-fuckpilot-token': this.#token,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const raw = await response.text();
      let data = {};
      if (raw) {
        try { data = JSON.parse(raw); } catch { throw new FuckPilotError('The daemon returned a non-JSON response', { code: 'invalid_response', status: response.status }); }
      }
      if (!response.ok) {
        throw new FuckPilotError(data?.error || `FuckPilot daemon returned HTTP ${response.status}`, {
          code: data?.code || 'http_error', status: response.status, details: data,
        });
      }
      if (data?.schema !== ADAPTER_PROTOCOL || data.ok !== true) {
        throw new FuckPilotError('Unexpected daemon response', { code: 'invalid_response', status: response.status });
      }
      return data;
    } catch (error) {
      if (error instanceof FuckPilotError) throw error;
      if (controller.signal.aborted) {
        if (signal?.aborted) throw new FuckPilotError('The request was aborted', { code: 'aborted', cause: error });
        throw new FuckPilotError(`The daemon did not respond within ${timeoutMs} ms`, { code: 'timeout', cause: error });
      }
      throw new FuckPilotError(`Cannot reach the FuckPilot daemon: ${error.message}`, { code: 'network_error', cause: error });
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  _session(overrides = {}) {
    const adapter = overrides.adapter ?? this.adapter;
    const sessionId = overrides.sessionId ?? this.sessionId;
    if (typeof adapter !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(adapter)) {
      throw new FuckPilotError('A valid adapter ID is required', { code: 'invalid_adapter' });
    }
    if (typeof sessionId !== 'string' || !sessionId.trim() || sessionId.length > 120) {
      throw new FuckPilotError('A valid sessionId is required', { code: 'invalid_session' });
    }
    return { schema: ADAPTER_PROTOCOL, adapter, sessionId };
  }

  async protocol({ signal } = {}) {
    return this._request('/api/v1/protocol', { signal });
  }

  async submitTurn(envelope = {}, { signal } = {}) {
    if (envelope.schema !== undefined && envelope.schema !== ADAPTER_PROTOCOL) {
      throw new FuckPilotError('Unsupported protocol version', { code: 'unsupported_protocol_version' });
    }
    const session = this._session(envelope);
    const body = {
      ...envelope,
      ...session,
      turnId: envelope.turnId || globalThis.crypto.randomUUID(),
      delivery: envelope.delivery || 'queue',
    };
    if (this.agentName && body.agentName === undefined) body.agentName = this.agentName;
    return this._request('/api/v1/turns', { method: 'POST', body, signal });
  }

  async pollFeedback(session = {}, { signal } = {}) {
    return this._request('/api/v1/feedback/poll', { method: 'POST', body: this._session(session), signal });
  }

  async acknowledge(feedbackIds, options = {}) {
    const { signal, delivered = true, via = 'typescript-sdk', error = '', ...session } = options;
    const body = { ...this._session(session), feedbackIds, delivered, via, error };
    return this._request('/api/v1/feedback/ack', { method: 'POST', body, signal });
  }

  async getSessionStatus(session = {}, { signal } = {}) {
    const query = new URLSearchParams(this._session(session));
    return this._request(`/api/v1/session?${query}`, { signal });
  }

  async stopSession(session = {}, { signal } = {}) {
    return this._request('/api/v1/session/stop', { method: 'POST', body: this._session(session), signal });
  }

  async resumeSession(session = {}, { signal } = {}) {
    return this._request('/api/v1/session/resume', { method: 'POST', body: this._session(session), signal });
  }

  /**
   * Poll and deliver queued feedback. `deliver` must submit the text as a user-role
   * instruction to the host and return true only after host confirmation.
   */
  async startFeedbackLoop({
    deliver,
    signal,
    pollIntervalMs = 1000,
    via = 'typescript-sdk',
    onError,
    ...session
  } = {}) {
    if (typeof deliver !== 'function') throw new FuckPilotError('startFeedbackLoop requires a deliver callback', { code: 'deliver_required' });
    const identity = this._session(session);
    const interval = Math.min(60000, Math.max(50, Number(pollIntervalMs) || 1000));
    let delivered = 0;
    let failures = 0;
    let awaitingAck = null;
    while (!signal?.aborted) {
      let result;
      try {
        result = await this.pollFeedback(identity, { signal });
      } catch (error) {
        if (signal?.aborted) break;
        throw error;
      }
      if (result.stopped) return { reason: 'session_stopped', delivered };
      // Re-poll after delivery. A host callback may have stopped the session,
      // invalidating every other item in the original batch.
      const item = result.items?.[0];
      if (item) {
        if (signal?.aborted) break;
        try {
          if (awaitingAck !== item.id) {
            const receipt = await deliver(item.text, item);
            if (receipt !== true) {
              if ((await this.getSessionStatus(identity)).stopped) return { reason: 'session_stopped', delivered };
              throw new FuckPilotError('Host did not confirm delivery', { code: 'delivery_unconfirmed' });
            }
            awaitingAck = item.id;
          }
          const ack = await this.acknowledge([item.id], { ...identity, delivered: true, via });
          if (!ack.acknowledged?.includes(item.id)) {
            if ((await this.getSessionStatus(identity)).stopped) return { reason: 'session_stopped', delivered };
            throw new FuckPilotError('Feedback acknowledgement missing', { code: 'ack_missing' });
          }
          awaitingAck = null;
          failures = 0;
          delivered += 1;
          if (result.items.length > 1) continue;
        } catch (error) {
          if (signal?.aborted) return { reason: 'aborted', delivered };
          if (typeof onError !== 'function') throw error;
          await onError(error, item);
          // A host may have submitted without a receipt. Do not send it again.
          if (error.code === 'delivery_unconfirmed' || error.code === 'ack_missing' || ++failures >= 3) {
            return { reason: 'delivery_paused', delivered };
          }
        }
      }
      await wait(interval, signal);
    }
    return { reason: 'aborted', delivered };
  }
}

export function createClient(options) {
  return new FuckPilotClient(options);
}
