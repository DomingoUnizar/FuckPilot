// FuckPilot content script engine, shared by the ChatGPT and Claude adapters.
// Watches the conversation, sends each freshly finished AI answer to the daemon for judging,
// and if the verdict is "roast", types the roast into the composer and presses send.
// It never touches the system clipboard and never overwrites a draft the user is typing.
(() => {
  if (window.__fuckpilotLoaded) return;
  window.__fuckpilotLoaded = true;

  const FP_MARK = '[FuckPilot';
  const STABLE_MS = 1500;

  const send = (msg) =>
    new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (r) => {
          void chrome.runtime.lastError;
          resolve(r || { ok: false });
        });
      } catch {
        resolve({ ok: false });
      }
    });

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitFor(fn, timeoutMs, everyMs = 100) {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      try {
        const v = fn();
        if (v) return v;
      } catch {}
      await sleep(everyMs);
    }
    return null;
  }

  function hash(s) {
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return (h >>> 0).toString(36);
  }

  function textOf(el) {
    return (el.innerText || el.textContent || '').replace(/\u00a0/g, ' ').trim();
  }

  /** Several DOM blocks can belong to one turn; merge neighbours with the same role. */
  function mergeTurns(list) {
    const out = [];
    for (const t of list) {
      const prev = out[out.length - 1];
      if (prev && prev.role === t.role) {
        prev.text = `${prev.text}\n${t.text}`.trim();
        prev.id = t.id || prev.id;
        prev.el = t.el;
      } else out.push({ ...t });
    }
    return out;
  }

  function composerText(el) {
    if (!el) return '';
    return 'value' in el && (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') ? el.value : textOf(el);
  }

  const normalize = value => String(value || '').replace(/\s+/g, ' ').trim();

  async function insertText(el, text, valid) {
    if (!valid() || composerText(el).trim()) return false;
    el.focus();
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT') {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return normalize(composerText(el)) === normalize(text);
    }
    const landed = () => normalize(composerText(el)) === normalize(text);
    const selectAll = () => {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(el);
      sel.removeAllRanges();
      sel.addRange(range);
    };
    // 1. a synthetic paste event: editors such as ProseMirror turn the lines into paragraphs.
    //    The DataTransfer lives only in this event; the system clipboard is never read or written.
    selectAll();
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
    await sleep(60);
    if (landed()) return true;
    if (!valid() || composerText(el).trim()) return false;
    // 2. the editing command path
    selectAll();
    document.execCommand('insertText', false, text);
    await sleep(60);
    if (landed()) return true;
    if (!valid() || composerText(el).trim()) return false;
    // 3. write paragraphs and let the editor's DOM observer pick them up
    el.innerHTML = text
      .split('\n')
      .map((l) => `<p>${l.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]) || '<br>'}</p>`)
      .join('');
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    await sleep(60);
    return landed();
  }

  function pressEnter(el) {
    const opts = { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true, cancelable: true };
    el.dispatchEvent(new KeyboardEvent('keydown', opts));
    el.dispatchEvent(new KeyboardEvent('keyup', opts));
  }

  window.FuckPilot = {
    register(site) {
      const S = {
        enabled: true,
        busy: false,
        conv: null,
        baselineCount: 0,
        sawGenerating: false,
        processed: new Set(),
        stableSig: '',
        stableSince: 0,
      };

      const turns = () => mergeTurns(site.turns().filter((t) => t.text));
      const keyOf = (t, i) => `${S.conv}|${t.id || `${i}:${hash(t.text.slice(0, 600))}`}`;

      async function hello() {
        const r = await send({ type: 'hello', platform: site.platform });
        S.enabled = !!(r.ok && r.enabled && (r.configured ?? r.hasKey));
      }

      function onConversation(conv) {
        const fromNewChat = S.conv === '';
        S.conv = conv;
        if (fromNewChat && conv) return; // a brand new chat just got its id: keep watching the same answer
        S.processed = new Set();
        S.baselineCount = turns().filter((t) => t.role === 'assistant').length;
        S.sawGenerating = site.isGenerating();
        S.stableSig = '';
      }

      async function check() {
        if (S.busy) return;
        const conv = site.conversationId();
        if (conv !== S.conv) onConversation(conv);
        if (site.isGenerating()) {
          S.sawGenerating = true;
          S.stableSig = '';
          return;
        }
        if (!S.enabled || !conv) return;
        const list = turns();
        const idx = list.length - 1;
        const last = list[idx];
        if (!last || last.role !== 'assistant') return;
        const assistants = list.filter((t) => t.role === 'assistant').length;
        // only judge answers we watched being written, never old ones already on the page
        if (!S.sawGenerating && assistants <= S.baselineCount) return;
        const key = keyOf(last, idx);
        if (S.processed.has(key)) return;
        const sig = `${key}|${last.text.length}`;
        if (S.stableSig !== sig) {
          S.stableSig = sig;
          S.stableSince = Date.now();
          return;
        }
        if (Date.now() - S.stableSince < STABLE_MS) return;
        S.processed.add(key);
        S.sawGenerating = false;
        S.baselineCount = assistants;
        await judge(list, idx, false);
      }

      function turnPayload(list, idx, forced) {
        const last = list[idx];
        let u = idx - 1;
        while (u >= 0 && list[u].role !== 'user') u--;
        const prevUser = u >= 0 ? list[u] : null;
        const history = list.slice(Math.max(0, u - 4), Math.max(0, u)).map((t) => ({ role: t.role, text: t.text.slice(0, 4000) }));
        return {
          platform: site.platform,
          conversationId: S.conv || 'new',
          url: location.href,
          title: document.title,
          userText: prevUser ? prevUser.text.slice(0, 12000) : '',
          assistantText: last.text.slice(0, 20000),
          messageId: last.id || '',
          continuation: !!(prevUser && prevUser.text.includes(FP_MARK)),
          model: (site.model && site.model()) || '',
          history,
          forced: !!forced,
        };
      }

      async function judge(list, idx, forced) {
        S.busy = true;
        try {
          const turn = turnPayload(list, idx, forced);
          const r = await send({ type: 'turn', turn });
          if (r.notify && r.guidance && (site.conversationId() || 'new') === turn.conversationId) {
            const notice = document.createElement('div');
            notice.setAttribute('role', 'status');
            notice.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;max-width:30em;padding:12px;background:#202124;color:white;border-radius:8px';
            notice.textContent = 'FuckPilot · ' + r.guidance;
            document.body.append(notice);
            setTimeout(() => notice.remove(), 15000);
          }
          if (r.ok && r.action === 'roast' && r.message) await deliver(r.message, r, turn.conversationId);
        } finally {
          S.busy = false;
        }
      }

      async function deliver(message, { recordId, attempt }, conversationId) {
        const same = () => (site.conversationId() || 'new') === conversationId;
        const report = async (status, code) => {
          const receipt = { recordId, attempt, conversationId, platform: site.platform, status, code,
            ...(status === 'confirmed' ? { proof: 'exact_user_turn' } : {}) };
          for (let i = 0; i < 3; i++) {
            const response = await send({ type: 'delivered', report: receipt });
            if (response.ok) return true;
            if (response.status === 409) break;
            await sleep(350 * (i + 1));
          }
          console.warn('FuckPilot: receipt not acknowledged');
          return false;
        };
        let submitted = false;
        try {
          if (!same()) return report('failed', 'session_changed');
          if (site.loginRequired?.()) return report('failed', 'host_rejected');
          if (!(await waitFor(() => !site.isGenerating(), 45000, 250))) return report('failed', 'page_busy');
          const el = await waitFor(() => site.composer(), 8000);
          if (!el) return report('failed', 'composer_missing');
          const valid = () => same() && site.composer() === el && !site.isGenerating();
          if (!valid()) return report('failed', 'session_changed');
          if (composerText(el).trim()) return report('failed', 'draft_present');
          if (site.loginRequired?.()) return report('failed', 'host_rejected');
          const matches = () => site.turns().filter(t => t.role === 'user' && normalize(t.text) === normalize(message));
          const before = matches().length;
          if (!(await insertText(el, message, valid))) return report('failed', 'insert_failed');
          // If the host gates the next turn on login, undo our own insertion
          // only while this is still the exact draft we put into the empty editor.
          const loginGate = () => {
            if (!same() || !site.loginRequired?.()) return false;
            if (site.composer() === el && normalize(composerText(el)) === normalize(message) && matches().length === before) {
              el.replaceChildren(document.createElement('p'));
              el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContentBackward' }));
            }
            return true;
          };
          if (loginGate()) return report('failed', 'host_rejected');
          const btn = await waitFor(() => {
            const b = site.sendButton();
            return b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' ? b : null;
          }, 5000);
          if (!valid()) return report('failed', 'session_changed');
          if (normalize(composerText(el)) !== normalize(message)) return report('failed', 'draft_present');
          if (loginGate()) return report('failed', 'host_rejected');
          submitted = true;
          if (btn) btn.click();
          else pressEnter(el);
          if (!(await report('sent'))) return;
          // Require the exact new user turn plus evidence the conversation advanced.
          // An optimistic composer echo can remain visible after a network error.
          const accepted = await waitFor(() => {
            if (loginGate()) return 'login';
            if (!same() || matches().length <= before) return false;
            const list = site.turns();
            const ix = list.findLastIndex(t => t.role === 'user' && normalize(t.text) === normalize(message));
            if (ix < 0 || list[ix].el?.closest('[data-status="failed"], [data-error="true"]')) return false;
            const next = list.slice(ix + 1).find(t => t.role === 'assistant' || t.role === 'user');
            return next?.role === 'assistant' && !!normalize(next.text) &&
              !next.el?.closest('[data-status="failed"], [data-error="true"]');
          }, 30000, 250);
          if (accepted === 'login') return report('unconfirmed', 'host_rejected');
          if (!accepted) return report('unconfirmed', 'receipt_timeout');
          return report('confirmed');
        } catch {
          return report(submitted ? 'unconfirmed' : 'failed', 'extension_error');
        }
      }

      async function pollPending() {
        const conv = site.conversationId();
        if (S.busy || !S.enabled || !conv || S.conv !== conv) return;
        S.busy = true;
        try {
          const r = await send({ type: 'pending', platform: site.platform, conversationId: conv });
          for (const item of r.items || []) await deliver(item.text, item, conv);
        } finally { S.busy = false; }
      }

      chrome.runtime.onMessage.addListener((msg) => {
        if (msg?.type !== 'roast-now') return;
        if (site.conversationId() !== S.conv) onConversation(site.conversationId());
        const list = turns();
        let idx = list.length - 1;
        while (idx >= 0 && list[idx].role !== 'assistant') idx--;
        if (idx >= 0 && !S.busy && S.conv) judge(list, idx, true);
      });

      let timer = null;
      const schedule = () => {
        clearTimeout(timer);
        timer = setTimeout(() => check().catch(() => console.warn('FuckPilot: turn check failed')), 400);
      };
      new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['data-is-streaming', 'data-testid', 'aria-label'] });
      setInterval(() => check().catch(() => console.warn('FuckPilot: turn check failed')), 1000);
      setInterval(() => pollPending().catch(() => console.warn('FuckPilot: feedback poll failed')), 5000);
      setInterval(() => hello().catch(() => {}), 60000);
      hello().then(() => check());
      window.__fuckpilotState = S;
    },
  };
})();
