// "Help FuckPilot get better": voluntary diagnostic reports from the cockpit.
// Preview and save stay on this machine. Send uploads only after the user confirms, and only the exact
// report the preview showed (the daemon matches it by digest). No timer or event sends anything.

import { downloadBlob } from './canvas.js';

const SEND_ERRORS = { unauthorized: 'diagErrUnauthorized', rate_limited: 'diagErrRateLimited', unreachable: 'diagErrUnreachable', timeout: 'diagErrUnreachable', too_large: 'diagErrRejected', rejected: 'diagErrRejected' };

const diag = {
  report: null,
  digest: '',
  fileName: 'fuckpilot-diagnostic.json',
  endpointHost: '',
  busy: false,
  dirty: false,
  timer: 0,
};

function kb(n) {
  return (n / 1024).toFixed(1);
}

function setStatus(ctx, key, vars, kind = '') {
  const el = ctx.$('#diag-status');
  if (!el) return;
  el.className = `diag-status${kind ? ` ${kind}` : ''}`;
  el.textContent = key ? ctx.i18n.t(key, vars) : '';
}

function paintPreview(ctx) {
  const { $, i18n } = ctx;
  const text = diag.report ? JSON.stringify(diag.report, null, 2) : '';
  $('#diag-json').textContent = text;
  $('#diag-size').textContent = diag.report
    ? i18n.t('diagSize', { kb: kb(new TextEncoder().encode(JSON.stringify(diag.report)).length), events: diag.report.events.length })
    : '';
}

async function loadPreview(ctx) {
  clearTimeout(diag.timer);
  const note = ctx.$('#diag-note').value;
  diag.busy = true;
  try {
    const r = await ctx.api('/api/diagnostics/preview', { note });
    if (ctx.$('#diag-note').value !== note) {
      diag.dirty = true;
      return false;
    }
    diag.report = r.report;
    diag.digest = r.digest;
    diag.fileName = r.fileName || diag.fileName;
    diag.endpointHost = r.endpointHost || '';
    diag.dirty = false;
    paintPreview(ctx);
    return true;
  } catch (err) {
    diag.report = null;
    diag.digest = '';
    paintPreview(ctx);
    setStatus(ctx, err.code === 'leak_check_failed' ? 'diagLeakBlocked' : 'diagPreviewFailed', {}, 'err');
    return false;
  } finally {
    diag.busy = false;
  }
}

function openPanel(ctx) {
  const panel = ctx.$('#diag-panel');
  if (panel.hidden) panel.hidden = false;
}

function hideConfirm(ctx) {
  ctx.$('#diag-confirm').hidden = true;
}

function paintConfirm(ctx) {
  const { $, i18n } = ctx;
  if (!diag.report) return;
  $('#diag-confirm-text').textContent = i18n.t('diagConfirmText', {
    kb: kb(new TextEncoder().encode(JSON.stringify(diag.report)).length),
    host: diag.endpointHost || '—',
  });
}

/** Rebuild the preview when the note was edited, so what is shown is always what would be sent. */
async function ensureFresh(ctx) {
  clearTimeout(diag.timer);
  if (diag.report && !diag.dirty) return true;
  return loadPreview(ctx);
}

export function renderDiagnostics(ctx) {
  const note = ctx.$('#diag-note');
  if (note) note.placeholder = ctx.i18n.t('diagNotePlaceholder');
  if (!ctx.$('#diag-confirm')?.hidden) paintConfirm(ctx);
  if (diag.report) paintPreview(ctx);
}

export function bindDiagnostics(ctx) {
  const { $, LIVE, i18n, toast } = ctx;
  if (!$('#diag-card')) return;
  const offline = () => { if (!LIVE) { toast(i18n.t('diagNeedsDaemon'), 'err'); return true; } return false; };

  $('#diag-preview').addEventListener('click', async () => {
    if (offline() || diag.busy) return;
    setStatus(ctx, '');
    openPanel(ctx);
    hideConfirm(ctx);
    await loadPreview(ctx);
    $('#diag-json').focus({ preventScroll: true });
  });

  $('#diag-save').addEventListener('click', async () => {
    if (offline() || diag.busy) return;
    setStatus(ctx, '');
    openPanel(ctx);
    if (!(await ensureFresh(ctx))) return;
    const text = JSON.stringify(diag.report, null, 2) + '\n';
    downloadBlob(new Blob([text], { type: 'application/json;charset=utf-8' }), diag.fileName);
    setStatus(ctx, 'diagSaved', { file: diag.fileName }, 'ok');
  });

  $('#diag-send').addEventListener('click', async () => {
    if (offline() || diag.busy) return;
    setStatus(ctx, '');
    openPanel(ctx);
    if (!(await ensureFresh(ctx))) return;
    paintConfirm(ctx);
    $('#diag-confirm').hidden = false;
    $('#diag-confirm-send').focus({ preventScroll: true });
  });

  $('#diag-cancel').addEventListener('click', () => {
    hideConfirm(ctx);
    setStatus(ctx, 'diagCancelled');
  });

  $('#diag-confirm-send').addEventListener('click', async () => {
    if (diag.busy || !diag.digest) return;
    if (diag.dirty) { hideConfirm(ctx); setStatus(ctx, 'diagStale', {}, 'err'); return; }
    diag.busy = true;
    const btn = $('#diag-confirm-send');
    btn.disabled = true;
    setStatus(ctx, 'diagSending');
    try {
      const r = await ctx.api('/api/diagnostics/send', { digest: diag.digest, confirm: true });
      hideConfirm(ctx);
      if (r.ok) {
        setStatus(ctx, r.duplicate ? 'diagSentDuplicate' : 'diagSent', { id: r.id }, 'ok');
        diag.digest = '';
        diag.dirty = true;
      } else {
        setStatus(ctx, SEND_ERRORS[r.code] || 'diagSendFailed', {}, 'err');
      }
    } catch (err) {
      hideConfirm(ctx);
      setStatus(ctx, err.code === 'preview_expired' ? 'diagStale' : 'diagSendFailed', {}, 'err');
      if (err.code === 'preview_expired') diag.dirty = true;
    } finally {
      diag.busy = false;
      btn.disabled = false;
    }
  });

  // Editing the note invalidates the preview; rebuild it shortly after typing stops.
  $('#diag-note').addEventListener('input', () => {
    diag.dirty = true;
    hideConfirm(ctx);
    clearTimeout(diag.timer);
    const refresh = () => {
      if (!diag.dirty) return;
      if (diag.busy) diag.timer = setTimeout(refresh, 200);
      else loadPreview(ctx);
    };
    diag.timer = setTimeout(refresh, 600);
  });
}
