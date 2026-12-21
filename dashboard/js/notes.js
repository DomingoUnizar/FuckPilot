// "Notes for my human": a calm, minimal todo list grouped by agent.
// Each note can be ticked off, expanded for details, and opened at its source conversation.
const CHECK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.2 12.4 3.7 3.7 7.9-8.5"/></svg>';
const CHEV_SVG = '<svg class="note-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const NOTE_ALERT_KEY = 'fp-notes-alerts';

function notificationStore(ctx) {
  if (!ctx.store.noteNotifications) {
    ctx.store.noteNotifications = {
      ready: false, open: new Set(), pending: new Map(), suppress: new Set(), timer: null, hideTimer: null, current: [],
    };
  }
  return ctx.store.noteNotifications;
}

function noteAlertPref() {
  try { return localStorage.getItem(NOTE_ALERT_KEY); } catch { return null; }
}

function writeNoteAlertPref(value) {
  try { localStorage.setItem(NOTE_ALERT_KEY, value); } catch {}
}

function noteAlertsSupported(ctx) {
  return !!((ctx.DESKTOP && ctx.desktop?.notifyNote) || (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function'));
}

function noteAlertsEnabled(ctx) {
  if (!ctx.LIVE || !noteAlertsSupported(ctx)) return false;
  const pref = noteAlertPref();
  if (pref === '1') return true;
  if (pref === '0') return false;
  if (ctx.DESKTOP && ctx.desktop?.notifyNote) return true;
  return typeof Notification !== 'undefined' && Notification.permission === 'granted';
}

function renderNoteAlertToggle(ctx) {
  const btn = ctx.$('#notes-alert-toggle');
  if (!btn) return;
  const show = ctx.LIVE && noteAlertsSupported(ctx);
  btn.hidden = !show;
  if (!show) return;
  const { t } = ctx.i18n;
  const on = noteAlertsEnabled(ctx);
  btn.classList.toggle('is-on', on);
  btn.setAttribute('aria-pressed', String(on));
  const label = on ? t('notesNotifyOn') : t('notesNotifyOff');
  const text = ctx.$('#notes-alert-label');
  if (text) text.textContent = label;
  btn.title = label;
}

function noteNotificationBody(batch, t) {
  if (batch.length === 1) {
    const note = batch[0];
    return t('notesNotifyOne', {
      agent: note.agentName || note.adapter || 'Agent',
      title: noteTitle(note, t),
    });
  }
  const agents = [...new Set(batch.map((note) => note.agentName || note.adapter || 'Agent'))].sort((a, b) => a.localeCompare(b));
  return t('notesNotifyMany', { n: batch.length, agents: agents.join(' · ') });
}

function hideNoteNotification(ctx) {
  const el = ctx.$('#notes-notify');
  if (!el) return;
  el.classList.remove('show');
  el.hidden = true;
  const q = notificationStore(ctx);
  q.current = [];
  clearTimeout(q.hideTimer);
}

function openNotesFromNotification(ctx, ids) {
  hideNoteNotification(ctx);
  ctx.navigateTo('notes', '#notes-card');
  if (ids.length !== 1) return;
  const row = [...document.querySelectorAll('#notes-card .note-row')].find((el) => el.dataset.noteId === ids[0]);
  if (!row) return;
  const details = row.querySelector('details');
  if (details) details.open = true;
  row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  row.querySelector('summary')?.focus?.({ preventScroll: true });
}

// A single item takes the place of the last roast until the user resolves it.
// Reuse the notification target so both routes reveal the exact same note.
export function showHomeNote(ctx, available) {
  const button = ctx.$('#home-attention');
  const lead = available && ctx.store.state?.humanNotes?.find(note => note.status === 'open');
  button.hidden = !lead;
  if (!lead) {
    button.onclick = null;
    return false;
  }
  ctx.$('#attention-from').textContent = [ctx.i18n.t('tabNotes'), lead.agentName || lead.adapter].filter(Boolean).join(' · ');
  ctx.$('#attention-subject').textContent = noteTitle(lead, ctx.i18n.t);
  button.onclick = () => openNotesFromNotification(ctx, [lead.id]);
  return true;
}

function fireSystemNotification(ctx, batch, body) {
  if (!noteAlertsEnabled(ctx)) return;
  const { t } = ctx.i18n;
  const title = t('notesNotifySystemTitle');
  try {
    if (ctx.DESKTOP && ctx.desktop?.notifyNote) {
      Promise.resolve(ctx.desktop.notifyNote({ title, body })).catch(() => {});
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const n = new Notification(title, { body, tag: 'fuckpilot-human-notes' });
      n.onclick = () => {
        try { window.focus(); } catch {}
        openNotesFromNotification(ctx, batch.map((note) => note.id));
        try { n.close?.(); } catch {}
      };
    }
  } catch {}
}

function showNoteNotification(ctx, batch) {
  const el = ctx.$('#notes-notify');
  if (!el || !batch.length) return;
  const { t } = ctx.i18n;
  const q = notificationStore(ctx);
  q.current = batch;
  const body = noteNotificationBody(batch, t);
  const title = ctx.$('#notes-notify-title');
  const bodyEl = ctx.$('#notes-notify-body');
  const open = ctx.$('#notes-notify-open');
  const close = ctx.$('#notes-notify-close');
  if (title) title.textContent = t('notesNotifyTitle');
  if (bodyEl) bodyEl.textContent = body;
  if (open) open.textContent = t('notesNotifyOpen');
  if (close) close.setAttribute('aria-label', t('notesNotifyDismiss'));
  el.hidden = false;
  el.classList.remove('show');
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(q.hideTimer);
  q.hideTimer = setTimeout(() => hideNoteNotification(ctx), 12000);
  fireSystemNotification(ctx, batch, body);
}

function syncNoteNotifications(ctx, openNotes) {
  if (!ctx.LIVE) return;
  const q = notificationStore(ctx);
  const current = new Map(openNotes.map((note) => [note.id, note]));
  if (!q.ready) {
    q.ready = true;
    q.open = new Set(current.keys());
    return;
  }
  for (const [id, note] of current) {
    if (q.open.has(id)) continue;
    if (q.suppress.has(id)) q.suppress.delete(id);
    else q.pending.set(id, note);
  }
  q.open = new Set(current.keys());
  if (!q.pending.size || q.timer) return;
  q.timer = setTimeout(() => {
    q.timer = null;
    const alive = new Set((ctx.store.state?.humanNotes || []).filter((n) => n.status === 'open').map((n) => n.id));
    const batch = [...q.pending.values()].filter((note) => alive.has(note.id));
    q.pending.clear();
    if (batch.length) showNoteNotification(ctx, batch);
  }, 450);
}

async function toggleNoteAlerts(ctx) {
  const { t } = ctx.i18n;
  if (noteAlertsEnabled(ctx)) {
    writeNoteAlertPref('0');
    renderNoteAlertToggle(ctx);
    return;
  }
  if (ctx.DESKTOP && ctx.desktop?.notifyNote) {
    writeNoteAlertPref('1');
    renderNoteAlertToggle(ctx);
    return;
  }
  if (typeof Notification === 'undefined' || typeof Notification.requestPermission !== 'function') {
    ctx.toast(t('notesNotifyUnsupported'), 'err');
    return;
  }
  let permission = Notification.permission;
  if (permission === 'default') {
    try { permission = await Notification.requestPermission(); } catch { permission = 'denied'; }
  }
  if (permission === 'granted') {
    writeNoteAlertPref('1');
    renderNoteAlertToggle(ctx);
  } else {
    writeNoteAlertPref('0');
    ctx.toast(t('notesNotifyDenied'), 'err');
    renderNoteAlertToggle(ctx);
  }
}

function bindNoteNotify(ctx) {
  const alertBtn = ctx.$('#notes-alert-toggle');
  if (alertBtn && alertBtn.dataset.bound !== '1') {
    alertBtn.dataset.bound = '1';
    alertBtn.addEventListener('click', () => { toggleNoteAlerts(ctx); });
  }
  const el = ctx.$('#notes-notify');
  if (!el || el.dataset.bound === '1') return;
  el.dataset.bound = '1';
  ctx.$('#notes-notify-open')?.addEventListener('click', () => {
    openNotesFromNotification(ctx, notificationStore(ctx).current.map((note) => note.id));
  });
  ctx.$('#notes-notify-close')?.addEventListener('click', () => hideNoteNotification(ctx));
}

function sourceLabel(note, t) {
  if (note.mode === 'agent') return t('noteSourceAgent');
  if (note.kind === 'blocker') return t('noteSourceBlocked');
  return t('noteSourceAuto');
}

function noteTitle(note, t) {
  if (note.mode === 'agent' && note.title) return note.title;
  if (note.kind === 'blocker') {
    const kindKey = `noteBlockerKind_${note.blockerKind || 'access'}`;
    const kind = t(kindKey);
    return t('noteTitleBlocker', { kind: kind === kindKey ? (note.blockerKind || '') : kind });
  }
  if (note.kind === 'awaiting_human') return t('noteTitleAwaitingHuman');
  return t('noteTitleStalled');
}

function noteDetail(note, t) {
  if (note.mode === 'agent') return note.detail || '';
  if (note.kind === 'blocker') return t(`blocker_${note.blockerKind || 'access'}`, { operation: note.operation || '…' });
  if (note.kind === 'awaiting_human') return t('noteWhyAwaitingHuman', { n: Math.max(1, Number(note.roasts) || 1) });
  if (note.policy === 'no_new_evidence') return t('noteWhyNoNewEvidence');
  return t('noteWhyBudget');
}

function noteRowHtml(note, ctx) {
  const { t, esc, ago } = ctx.i18n;
  const closed = note.status !== 'open';
  const checkLabel = closed ? t('noteReopen') : t('noteMarkDone');
  const sub = [sourceLabel(note, t)];
  if (note.sessionProject) sub.push(note.sessionProject);
  sub.push(ago(note.updatedAt || note.createdAt));
  const tag = note.status === 'done'
    ? `<span class="tag pass note-state-tag">${esc(t('noteDoneTag'))}</span>`
    : note.status === 'resolved'
      ? `<span class="tag grey note-state-tag">${esc(t('noteResolvedTag'))}</span>`
      : '';
  const quote = note.mode !== 'agent' && note.summary ? `<blockquote class="note-quote">${esc(note.summary)}</blockquote>` : '';
  const openBtn = note.sessionRef
    ? `<button type="button" class="note-session-btn" data-note-session="${esc(note.id)}">${esc(t('noteOpenSession'))} <span aria-hidden="true">→</span></button>`
    : '';
  return `<li class="note-row${closed ? ' is-closed' : ''}" data-note-id="${esc(note.id)}">
    <button type="button" class="note-check${closed ? ' is-checked' : ''}" role="checkbox" aria-checked="${closed}" data-note-check="${esc(note.id)}" aria-label="${esc(checkLabel)}" title="${esc(checkLabel)}">${CHECK_SVG}</button>
    <details class="note-item">
      <summary class="note-summary">
        <span class="note-main">
          <span class="note-title">${esc(noteTitle(note, t))}</span>
          <span class="note-sub">${esc(sub.join(' · '))} ${tag}</span>
        </span>
        ${CHEV_SVG}
      </summary>
      <div class="note-detail">
        <p class="note-desc">${esc(noteDetail(note, t))}</p>
        ${quote}
        <div class="note-foot">
          <span class="note-foot-meta">${esc(note.agentName || note.adapter || '')}${note.model ? ` · ${esc(note.model)}` : ''}</span>
          ${openBtn}
        </div>
      </div>
    </details>
  </li>`;
}

export function renderHumanNotes(ctx) {
  const { store, i18n } = ctx;
  const { t, esc } = i18n;
  const state = store.state;
  const notes = Array.isArray(state?.humanNotes) ? state.humanNotes : [];
  const openNotes = notes.filter((n) => n.status === 'open');
  const badge = ctx.$('#notes-badge');
  if (badge) {
    badge.hidden = openNotes.length === 0;
    badge.textContent = openNotes.length > 99 ? '99+' : String(openNotes.length);
  }
  const summary = ctx.$('#notes-summary');
  if (summary) {
    summary.textContent = openNotes.length ? t('notesOpenCount', { n: openNotes.length }) : (notes.length ? t('notesClear') : '');
    summary.classList.toggle('is-clear', openNotes.length === 0);
  }
  renderNoteAlertToggle(ctx);
  if (ctx.LIVE && state) syncNoteNotifications(ctx, openNotes);
  const body = ctx.$('#notes-body');
  if (!body) return;
  if (!notes.length) {
    body.innerHTML = `<div class="notes-empty">
      <span class="notes-empty-ic" aria-hidden="true">${CHECK_SVG}</span>
      <strong>${esc(t('notesEmptyTitle'))}</strong>
      <p>${esc(t('notesEmptyBody'))}</p>
    </div>`;
    return;
  }
  const groups = new Map();
  for (const note of notes) {
    const name = note.agentName || note.adapter || 'Agent';
    if (!groups.has(name)) groups.set(name, { name, open: [], closed: [] });
    (note.status === 'open' ? groups.get(name).open : groups.get(name).closed).push(note);
  }
  const ordered = [...groups.values()].sort((a, b) => (b.open.length - a.open.length)
    || Math.max(0, ...b.open.map((n) => n.createdAt || 0)) - Math.max(0, ...a.open.map((n) => n.createdAt || 0))
    || Math.max(0, ...b.closed.map((n) => n.resolvedAt || 0)) - Math.max(0, ...a.closed.map((n) => n.resolvedAt || 0))
    || a.name.localeCompare(b.name));
  body.innerHTML = ordered.map((group) => {
    group.open.sort((a, b) => (b.updatedAt || b.createdAt || 0) - (a.updatedAt || a.createdAt || 0));
    group.closed.sort((a, b) => (b.resolvedAt || b.updatedAt || 0) - (a.resolvedAt || a.updatedAt || 0));
    const initial = (group.name.match(/[A-Za-z0-9\u4e00-\u9fff]/)?.[0] || 'A').toUpperCase();
    const openList = group.open.length
      ? `<ul class="notes-list">${group.open.map((n) => noteRowHtml(n, ctx)).join('')}</ul>`
      : '';
    const closedList = group.closed.length
      ? `<details class="notes-closed"><summary>${esc(t('notesDoneCount', { n: group.closed.length }))}${CHEV_SVG}</summary><ul class="notes-list">${group.closed.map((n) => noteRowHtml(n, ctx)).join('')}</ul></details>`
      : '';
    return `<section class="note-agent" data-note-agent="${esc(group.name)}">
      <header class="note-agent-head">
        <span class="note-avatar" aria-hidden="true">${esc(initial)}</span>
        <h3>${esc(group.name)}</h3>
        <span class="note-agent-count">${esc(group.open.length ? t('notesOpenCount', { n: group.open.length }) : t('notesClear'))}</span>
      </header>
      ${openList}
      ${closedList}
    </section>`;
  }).join('');
}

export function bindHumanNotes(ctx) {
  bindNoteNotify(ctx);
  const card = ctx.$('#notes-card');
  if (!card || card.dataset.bound === '1') return;
  card.dataset.bound = '1';
  card.addEventListener('click', async (event) => {
    const check = event.target.closest('[data-note-check]');
    if (check) {
      event.preventDefault();
      event.stopPropagation();
      if (check.disabled || !ctx.LIVE) return;
      const id = check.dataset.noteCheck;
      const note = (ctx.store.state?.humanNotes || []).find((n) => n.id === id);
      if (!note) return;
      const q = notificationStore(ctx);
      if (note.status === 'open') {
        q.pending.delete(id);
        if (q.current.some((n) => n.id === id)) hideNoteNotification(ctx);
      } else {
        q.suppress.add(id);
        setTimeout(() => q.suppress.delete(id), 4000);
      }
      check.disabled = true;
      try {
        await ctx.api('/api/notes/complete', { id, completed: note.status === 'open' });
        await ctx.load();
      } catch {
        ctx.toast(ctx.i18n.t('requestFailed'), 'err');
        check.disabled = false;
      }
      return;
    }
    const openBtn = event.target.closest('[data-note-session]');
    if (openBtn) {
      event.preventDefault();
      event.stopPropagation();
      const id = openBtn.dataset.noteSession;
      const note = (ctx.store.state?.humanNotes || []).find((n) => n.id === id);
      if (!note?.sessionRef) return;
      ctx.store.sessionFocus = {
        ref: note.sessionRef,
        agentName: note.agentName || note.adapter || '',
        project: note.sessionProject || '',
      };
      ctx.store.filter = 'all';
      ctx.store.shown = 30;
      ctx.rerender?.();
      ctx.navigateTo('overview', '#log-card');
    }
  });
}