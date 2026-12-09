// Chat page replica used by the extension test. It reproduces the DOM contract the content scripts rely on
// (message containers, streaming flag / stop button, ProseMirror composer, send button) for two sites.
// The assistant's answers are scripted by the test through window.__replies.
(() => {
  const site = document.documentElement.dataset.site; // 'chatgpt' | 'claude'
  const thread = document.getElementById('thread');
  const sendBtn = document.getElementById('send');
  window.__sent = [];
  window.__replies = window.__replies || [];
  let streaming = false;

  const editor = window.createEditor(document.getElementById('mount'), {
    attrs: site === 'chatgpt' ? { id: 'prompt-textarea', 'aria-label': 'Message ChatGPT' } : { 'aria-label': 'Write your prompt to Claude' },
    onEnter: () => submit(),
  });

  function addTurn(role, text, id) {
    const wrap = document.createElement('div');
    if (site === 'chatgpt') {
      wrap.setAttribute('data-message-author-role', role);
      wrap.setAttribute('data-message-id', id || `m-${Math.random().toString(36).slice(2)}`);
      if (role === 'assistant') wrap.setAttribute('data-message-model-slug', 'gpt-replica');
      wrap.textContent = text;
    } else if (role === 'user') {
      wrap.setAttribute('data-testid', 'user-message');
      wrap.textContent = text;
    } else {
      wrap.setAttribute('data-is-streaming', 'false');
      const inner = document.createElement('div');
      inner.className = 'font-claude-response';
      inner.textContent = text;
      wrap.appendChild(inner);
    }
    thread.appendChild(wrap);
    return wrap;
  }

  function setStreaming(on) {
    streaming = on;
    if (site === 'chatgpt') {
      sendBtn.setAttribute('data-testid', on ? 'stop-button' : 'send-button');
      sendBtn.setAttribute('aria-label', on ? 'Stop streaming' : 'Send prompt');
    } else {
      sendBtn.setAttribute('aria-label', on ? 'Stop response' : 'Send message');
    }
  }

  async function stream(text) {
    setStreaming(true);
    const el = addTurn('assistant', '');
    const target = site === 'chatgpt' ? el : el.querySelector('.font-claude-response');
    if (site === 'claude') el.setAttribute('data-is-streaming', 'true');
    for (let i = 0; i < text.length; i += 6) {
      target.textContent = text.slice(0, i + 6);
      await new Promise((r) => setTimeout(r, 40));
    }
    if (site === 'claude') el.setAttribute('data-is-streaming', 'false');
    setStreaming(false);
  }

  function submit() {
    if (streaming) return;
    const text = editor.text().trim();
    if (!text) return;
    editor.clear();
    window.__sent.push(text);
    addTurn('user', text);
    const reply = window.__replies.shift() || 'OK.';
    setTimeout(() => stream(reply), 300);
  }

  sendBtn.addEventListener('click', () => { if (!streaming) submit(); });
  // send button looks disabled while the composer is empty, like the real sites
  const sync = () => { if (!streaming) sendBtn.disabled = !editor.text().trim(); };
  editor.view.dom.addEventListener('input', sync);
  setInterval(sync, 100);
  window.__seed = (pairs) => { for (const [u, a] of pairs) { addTurn('user', u); addTurn('assistant', a); } };
})();
