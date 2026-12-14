// Polls the local Orca CLI and feeds each native chat through the existing judge,
// evidence, and delivery pipeline. One session id never receives another session's roast.
import { randomUUID } from 'node:crypto';
import { HOOK_ADAPTERS } from './adapters/index.mjs';
import {
  ORCA_VIA, botChatIds, canonicalSessionId, classifySession, deliveryTokenLanded, detect, discoveryState,
  install, itemsFromRead, messageWithDeliveryToken, orcaAgentName, readStateOf, runOrca,
  sendChat, sessionsFromList, turnFingerprint, turnReady, FINGERPRINT_VERSION,
} from './adapters/orca.mjs';
import { evidenceItems, readJournal as readOrcaJournal } from './adapters/orca-journal.mjs';
import { loadConfig } from './config.mjs';
import { changeDelivery } from './delivery.mjs';
import { sessionKeyOf, takeQueued } from './engine.mjs';
import { readRecords, readState, updateState } from './store.mjs';
import { appendLog } from './util.mjs';
import { fpPaths } from './paths.mjs';

const DEFAULT_INTERVAL_MS = 5000;

function defaultHookInstalled(adapterId) {
  try { return HOOK_ADAPTERS[adapterId]?.isInstalled() === true; } catch { return false; }
}

export function orcaWatchEnabled() {
  const config = loadConfig();
  if (!config.enabled || config.adapters.orca === false) return false;
  if (discoveryState() === 'off') return false;
  if (discoveryState() === 'on') return true;
  if (!detect().present) return false;
  try { install(); } catch { return false; }
  return discoveryState() === 'on';
}

function logLine(log, message) {
  const line = `orca ${message}`;
  if (log) log(line);
  else appendLog(fpPaths().hookLog, line);
}

function remember(row, extra = {}) {
  const sessionId = row.sessionId;
  const key = sessionKeyOf('orca', sessionId);
  updateState((state) => {
    const session = (state.sessions[key] ||= {});
    session.lastSeen = Date.now();
    session.adapter = 'orca';
    session.sessionId = sessionId;
    session.agentName = orcaAgentName(row.agent);
    session.platform = 'orca';
    session.orcaKind = row.kind || session.orcaKind || '';
    if (row.cwd) session.cwd = row.cwd;
    if (row.title) session.title = row.title;
    if (row.model) session.model = row.model;
    Object.assign(session, extra);
  });
  return key;
}

function confirmPending(key, items) {
  const pending = readState().sessions[key]?.orcaPending || [];
  if (!pending.length) return;
  const records = readRecords();
  const remain = [];
  for (const item of pending) {
    const record = records.find((entry) => entry.id === item.recordId);
    if (!record || record.deliveryStatus === 'confirmed') continue;
    if (deliveryTokenLanded(items, item.recordId)) {
      changeDelivery(item.recordId, 'confirmed', { via: ORCA_VIA, attempt: item.attempt, proof: 'host_ack', key });
    } else remain.push(item);
  }
  updateState((state) => {
    const session = state.sessions[key];
    if (!session) return;
    if (remain.length) session.orcaPending = remain;
    else delete session.orcaPending;
  });
}

function holdPending(key, entry) {
  updateState((state) => {
    const session = (state.sessions[key] ||= {});
    const pending = (session.orcaPending || []).filter((item) => item.recordId !== entry.recordId);
    pending.push(entry);
    session.orcaPending = pending.slice(-5);
  });
}

export function createOrcaWatcher({
  intervalMs = DEFAULT_INTERVAL_MS,
  run = runOrca,
  handleTurn = null,
  hookInstalled = defaultHookInstalled,
  allowSession = null,
  judgeExisting = false,
  enabled = null,
  log = null,
  deliverTerminal = null,
  readJournal = readOrcaJournal,
} = {}) {
  let timer = null;
  let running = false;
  let toolDetails = null;
  // Session ids present on this watcher's first successful list. Only those can be old
  // history; a chat that appears later started while FuckPilot was watching.
  let initial = null;
  const judge = handleTurn || (async (evt) => {
    const { handleTurn: turn } = await import('./engine.mjs');
    return turn(evt);
  });

  async function detailFlag() {
    if (toolDetails !== null) return toolDetails;
    try {
      const help = await run(['agent', 'read', '--help'], { json: false });
      toolDetails = String(help || '').includes('--include-tool-details');
    } catch {
      toolDetails = false;
    }
    return toolDetails;
  }

  async function readSession(sessionId) {
    const args = ['agent', 'read', sessionId, '--limit', '40', '--json'];
    if (await detailFlag()) {
      try {
        return await run([...args, '--include-tool-details']);
      } catch (err) {
        if (err.code === 'incompatible_runtime' || err.code === 'orca_cli_refused') toolDetails = false;
        else throw err;
      }
    }
    return run(args);
  }

  async function ship(sessionId, text, recordId, attempt, claimed) {
    const key = sessionKeyOf('orca', sessionId);
    const session = readState().sessions[key];
    const config = loadConfig();
    if (!config.enabled || config.adapters.orca === false || session?.protocolStopped || session?.muted) {
      if (claimed || readRecords().find((entry) => entry.id === recordId)?.deliveryStatus === 'sending') {
        changeDelivery(recordId, 'failed', { via: ORCA_VIA, attempt, code: 'queue_cancelled', key });
      }
      return { accepted: false, reason: 'stopped' };
    }
    const existing = readRecords().find((entry) => entry.id === recordId);
    if (!claimed && ['sending', 'sent', 'confirmed', 'unconfirmed'].includes(existing?.deliveryStatus)) {
      return { accepted: false, reason: 'already_claimed' };
    }
    if (!claimed && !changeDelivery(recordId, 'sending', { via: ORCA_VIA, attempt, key })) {
      return { accepted: false, reason: 'not_claimed' };
    }
    const outbound = messageWithDeliveryToken(text, recordId);
    const target = canonicalSessionId(sessionId);
    if (!target || target !== sessionId) {
      changeDelivery(recordId, 'failed', { via: ORCA_VIA, attempt, code: 'invalid_target', key });
      return { accepted: false, reason: 'invalid_target' };
    }
    const sent = await sendChat(target, outbound, run);
    if (!sent.accepted) {
      changeDelivery(recordId, 'failed', { via: ORCA_VIA, attempt, code: 'host_rejected', key });
      return { accepted: false, reason: sent.code || 'rejected' };
    }
    changeDelivery(recordId, 'sent', { via: ORCA_VIA, attempt, key });
    holdPending(key, { recordId, attempt });
    return { accepted: true, requestId: sent.requestId || '' };
  }

  async function drain(sessionId) {
    const key = sessionKeyOf('orca', sessionId);
    const queued = takeQueued(key, ORCA_VIA);
    if (!queued?.length) return 0;
    let sent = 0;
    for (const item of queued) {
      const result = await ship(sessionId, item.text, item.recordId, item.attempt, true);
      if (result.accepted) sent += 1;
    }
    return sent;
  }

  async function observe(row, plan, summary) {
    const page = await readSession(row.sessionId);
    const cliItems = itemsFromRead(page);
    let journal = { items: [], degraded: null };
    try {
      const loaded = await readJournal(row.sessionId);
      journal = Array.isArray(loaded) ? { items: loaded, degraded: null }
        : (loaded && Array.isArray(loaded.items) ? loaded : { items: [], degraded: 'unreadable' });
    } catch {
      journal = { items: [], degraded: 'unreadable' };
    }
    if (journal.degraded) logLine(log, `journal ${journal.degraded}`);
    const base = evidenceItems(cliItems, journal.items);
    const key = remember(row);
    confirmPending(key, cliItems.length ? cliItems : base);
    if (plan.action === 'listen') {
      remember(row, { orcaMode: 'listen', orcaFingerprint: turnFingerprint(base) });
      return;
    }
    const live = readState().sessions[key];
    const fingerprint = turnFingerprint(base);
    const ready = turnReady({ items: base, readState: readStateOf(page), listState: row.state });
    if (live?.protocolStopped || live?.muted) {
      takeQueued(key, ORCA_VIA);
      if (!live.orcaFingerprint) remember(row, { orcaFingerprint: fingerprint, orcaBaselined: true });
      return;
    }
    summary.sent += await drain(row.sessionId);
    if (!ready) {
      remember(row, { orcaWatching: true });
      return;
    }
    const seen = readState().sessions[key];
    const history = initial?.has(row.sessionId) !== false;
    if (!judgeExisting && history && !seen?.orcaWatching && !seen?.orcaFingerprint) {
      remember(row, { orcaFingerprint: fingerprint, orcaBaselined: true });
      return;
    }
    if (seen?.orcaFingerprint === fingerprint) return;
    // A fingerprint from an older build hashed parsed tool rows. It cannot be compared, and
    // treating the mismatch as a new turn would judge (and maybe roast) a finished turn again.
    if (seen?.orcaFingerprint && !seen.orcaFingerprint.startsWith(FINGERPRINT_VERSION)) {
      remember(row, { orcaFingerprint: fingerprint });
      return;
    }
    // Only what the agent's own session recorded is evidence. Commands FuckPilot ran
    // itself would be counted as the agent's test runs and change the verdict.
    const items = base;
    // The turn was driven by a roast only when the latest message into it is ours.
    const lastIn = items.findLast((item) => item.kind === 'user');
    const result = await judge({
      adapter: 'orca',
      sessionId: row.sessionId,
      cwd: row.cwd,
      model: row.model,
      agentName: orcaAgentName(row.agent),
      platform: 'orca',
      title: row.title,
      items,
      trigger: 'stop',
      turnId: fingerprint,
      continuation: !!lastIn?.fromFuckPilot,
    });
    remember(row, { orcaFingerprint: fingerprint, orcaBaselined: false });
    summary.judged += 1;
    if (result?.action !== 'roast' || !result.record?.id || !result.message) return;
    if (plan.delivery === 'terminal' && deliverTerminal) {
      await deliverTerminal(row.sessionId, result.message);
      return;
    }
    const shipped = await ship(row.sessionId, result.message, result.record.id, randomUUID(), false);
    if (shipped.accepted) summary.sent += 1;
  }

  async function tick() {
    if (running) return { skipped: 'busy' };
    running = true;
    try {
      const active = enabled ? enabled() : orcaWatchEnabled();
      if (!active) return { skipped: 'disabled' };
      const status = await run(['status', '--json']);
      if (status?.result?.runtime?.reachable !== true) return { skipped: 'runtime_down' };
      const rows = sessionsFromList(await run(['agent', 'list', '--json']));
      let botChats = null;
      try { botChats = await botChatIds(run); } catch { botChats = null; }
      if (!initial) initial = new Set(rows.map((row) => row.sessionId).filter(Boolean));
      const summary = { seen: rows.length, supervised: 0, deferred: 0, listen: 0, skipped: 0, unsupported: 0, judged: 0, sent: 0 };
      for (const row of rows) {
        if (allowSession && !allowSession(row)) {
          summary.skipped += 1;
          continue;
        }
        let plan = classifySession(row, hookInstalled, { botChats });
        if (plan.action === 'listen' && deliverTerminal) plan = { ...plan, action: 'supervise', delivery: 'terminal' };
        if (plan.action === 'supervise') summary.supervised += 1;
        else if (plan.action === 'defer') summary.deferred += 1;
        else if (plan.action === 'listen') summary.listen += 1;
        else if (plan.action === 'unsupported') summary.unsupported += 1;
        else summary.skipped += 1;
        if (plan.action !== 'supervise' && plan.action !== 'listen') continue;
        try {
          await observe(row, plan, summary);
        } catch (err) {
          logLine(log, `session failed ${err.code || 'error'}`);
        }
      }
      return summary;
    } catch (err) {
      logLine(log, `tick failed ${err.code || 'error'}`);
      return { skipped: 'error' };
    } finally {
      running = false;
    }
  }

  function start() {
    if (timer || !intervalMs) return;
    timer = setInterval(() => { tick().catch(() => {}); }, intervalMs);
    timer.unref?.();
  }

  function stop() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  return { start, stop, tick };
}

export function startOrcaWatcher(options = {}) {
  const watcher = createOrcaWatcher(options);
  watcher.start();
  return watcher;
}
