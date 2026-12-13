// Pause state at all three levels (global switch, per agent, per session), live, with one-click
// pause/resume. Pausing cancels the roasts still waiting in that scope on the daemon side.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** How many things are paused below the global switch. */
export function partialPauses(state) {
  const p = state?.pauses;
  if (!p) return 0;
  const wired = new Set((state.adapters || []).filter((a) => a.installed).map((a) => a.id));
  return p.pausedAgents.filter((id) => wired.has(id)).length + p.mutedSessions.length;
}

export function renderPauses(ctx) {
  const { store, i18n, $, LIVE } = ctx;
  const el = $('#pause-panel');
  const state = store.state;
  if (!el || !state?.pauses) return;
  const { t } = i18n;
  const p = state.pauses;
  const chip = (on) => `<span class="pill ${on ? 'on' : ''} pause-chip">${esc(on ? t('pauseStateOn') : t('pauseStateOff'))}</span>`;
  const button = (attrs, on) => LIVE
    ? `<button class="btn small ghost pause-btn" type="button" ${attrs}>${esc(on ? t('pauseAction') : t('resumeAction'))}</button>`
    : '';
  const agents = (state.adapters || []).filter((a) => a.installed);
  const agentRows = agents.map((a) => {
    const on = !p.pausedAgents.includes(a.id);
    return `<li class="pause-item"><span class="pause-name">${esc(a.name)}</span>${chip(on && p.enabled)}${button(`data-scope="agent" data-adapter="${esc(a.id)}" data-action="${on ? 'off' : 'on'}"`, on)}</li>`;
  }).join('');
  const sessions = (state.sessions || []).slice(0, 6);
  const sessionRows = sessions.map((s) => {
    const on = !s.muted;
    const agentOn = !p.pausedAgents.includes(s.adapter);
    const label = `${s.agentName || s.adapter}${s.title ? ` · ${s.title}` : s.cwd ? ` · ${s.cwd.split(/[\\/]/).filter(Boolean).pop()}` : ''}`;
    return `<li class="pause-item"><span class="pause-name" title="${esc(s.key)}">${esc(label)}</span>${chip(on && agentOn && p.enabled)}${button(`data-scope="session" data-session="${esc(s.key)}" data-action="${on ? 'off' : 'on'}"`, on)}</li>`;
  }).join('');
  el.innerHTML = `
    <div class="pause-head"><span class="row-title">${esc(t('pauseTitle'))}</span>${p.enabled ? '' : `<span class="pause-note">${esc(t('pauseCoveredByGlobal'))}</span>`}</div>
    <ul class="pause-list">
      <li class="pause-item"><span class="pause-name">${esc(t('pauseGlobal'))}</span>${chip(p.enabled)}${button('data-scope="global" data-action="' + (p.enabled ? 'off' : 'on') + '"', p.enabled)}</li>
    </ul>
    ${agents.length ? `<div class="pause-sub">${esc(t('pauseAgents'))}</div><ul class="pause-list">${agentRows}</ul>` : ''}
    <div class="pause-sub">${esc(t('pauseSessions'))}</div>
    ${sessions.length ? `<ul class="pause-list">${sessionRows}</ul>` : `<p class="pause-note">${esc(t('pauseNoSessions'))}</p>`}`;
}

export function bindPauses(ctx) {
  const { $, api, load, toast } = ctx;
  const el = $('#pause-panel');
  if (!el) return;
  el.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-scope]');
    if (!btn) return;
    btn.disabled = true;
    try {
      await api('/api/pause', { scope: btn.dataset.scope, action: btn.dataset.action, adapter: btn.dataset.adapter, sessionKey: btn.dataset.session });
      await load();
    } catch (err) {
      toast(err.message, 'err');
      btn.disabled = false;
    }
  });
}
