// Chat page replica used by the extension test. It reproduces the DOM contract the content scripts rely on
// (message containers, streaming flag / stop button, ProseMirror or textarea composer, send button).
// The assistant's answers are scripted by the test through window.__replies.
(() => {
  const site = document.documentElement.dataset.site; // 'chatgpt' | 'claude' | 'gemini' | 'deepseek'
  const thread = document.getElementById('thread');
  const sendBtn = document.getElementById('send');
  window.__sent = [];
  window.__replies = window.__replies || [];
  let streaming = false;

  let composerApi;
  if (site === 'deepseek') {
    const ta = document.getElementById('chat-input');
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submit();
      }
    });
    composerApi = {
      text: () => ta.value,
      clear: () => { ta.value = ''; ta.dispatchEvent(new Event('input', { bubbles: true })); },
      dom: ta,
    };
  } else {
    const editor = window.createEditor(document.getElementById('mount'), {
      attrs: site === 'chatgpt'
        ? { id: 'prompt-textarea', 'aria-label': 'Message ChatGPT' }
        : site === 'gemini'
          ? { 'aria-label': 'Enter a prompt here' }
          : { 'aria-label': 'Write your prompt to Claude' },
      onEnter: () => submit(),
    });
    composerApi = {
      text: () => editor.text(),
      clear: () => editor.clear(),
      dom: editor.view.dom,
    };
  }

  function addTurn(role, text, id) {
    let wrap;
    if (site === 'chatgpt') {
      wrap = document.createElement('div');
      wrap.setAttribute('data-message-author-role', role);
      wrap.setAttribute('data-message-id', id || `m-${Math.random().toString(36).slice(2)}`);
      if (role === 'assistant') wrap.setAttribute('data-message-model-slug', 'gpt-replica');
      wrap.textContent = text;
    } else if (site === 'deepseek') {
      wrap = document.createElement('div');
      wrap.setAttribute('data-message-author-role', role);
      wrap.setAttribute('data-message-id', id || `m-${Math.random().toString(36).slice(2)}`);
      if (role === 'assistant') wrap.setAttribute('data-is-streaming', 'false');
      wrap.textContent = text;
    } else if (site === 'gemini') {
      wrap = document.createElement(role === 'user' ? 'user-query' : 'model-response');
      if (role === 'assistant') wrap.setAttribute('data-is-streaming', 'false');
      wrap.textContent = text;
    } else if (role === 'user') {
      wrap = document.createElement('div');
      wrap.setAttribute('data-testid', 'user-message');
      wrap.textContent = text;
    } else {
      wrap = document.createElement('div');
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
    if (site === 'chatgpt' || site === 'deepseek') {
      sendBtn.setAttribute('data-testid', on ? 'stop-button' : 'send-button');
      sendBtn.setAttribute('aria-label', on ? 'Stop streaming' : 'Send prompt');
    } else {
      sendBtn.setAttribute('aria-label', on ? 'Stop response' : 'Send message');
    }
  }

  async function stream(text) {
    setStreaming(true);
    const el = addTurn('assistant', '');
    const target = site === 'claude' ? el.querySelector('.font-claude-response') : el;
    if (site === 'claude' || site === 'gemini' || site === 'deepseek') el.setAttribute('data-is-streaming', 'true');
    for (let i = 0; i < text.length; i += 6) {
      target.textContent = text.slice(0, i + 6);
      await new Promise((r) => setTimeout(r, 40));
    }
    if (site === 'claude' || site === 'gemini' || site === 'deepseek') el.setAttribute('data-is-streaming', 'false');
    setStreaming(false);
  }

  function submit() {
    if (streaming) return;
    const text = composerApi.text().trim();
    if (!text) return;
    composerApi.clear();
    window.__sent.push(text);
    addTurn('user', text);
    const reply = window.__replies.shift() || 'OK.';
    setTimeout(() => stream(reply), 300);
  }

  sendBtn.addEventListener('click', () => { if (!streaming) submit(); });
  // send button looks disabled while the composer is empty, like the real sites
  const sync = () => { if (!streaming) sendBtn.disabled = !composerApi.text().trim(); };
  composerApi.dom.addEventListener('input', sync);
  setInterval(sync, 100);
  window.__seed = (pairs) => { for (const [u, a] of pairs) { addTurn('user', u); addTurn('assistant', a); } };
})();
