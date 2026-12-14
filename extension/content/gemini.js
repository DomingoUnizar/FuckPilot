// Gemini (gemini.google.com). Selectors have fallbacks because the UI changes often.
window.FuckPilot.register({
  platform: 'gemini',
  conversationId() {
    const m = location.pathname.match(/\/app\/([\w-]+)/) || location.pathname.match(/\/gem\/[^/]+\/([\w-]+)/);
    return m ? m[1] : '';
  },
  turns() {
    const nodes = [...document.querySelectorAll('user-query, model-response, [data-test-id="user-query"], [data-test-id="model-response"], [data-message-author-role]')];
    const top = nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));
    top.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    return top
      .map((el) => {
        const attrRole = el.getAttribute('data-message-author-role');
        const isUser = attrRole === 'user' || el.matches('user-query, [data-test-id="user-query"]');
        const isAssistant = attrRole === 'assistant' || attrRole === 'model' || el.matches('model-response, [data-test-id="model-response"]');
        // Gemini includes a localized, sometimes truncated "You said …"
        // heading in user-query.innerText. It is not part of the submitted text.
        const body = isUser ? el.querySelector('.query-text, [data-test-id="query-text"], [data-testid="query-text"]') : null;
        const lines = body?.querySelectorAll('.query-text-line');
        let text = lines?.length ? Array.from(lines, line => line.innerText || '').join('\n').trim()
          : (body?.innerText || el.innerText || '').trim();
        if (isUser && !lines?.length) {
          const parts = /^(?:你说|你說|You said|Has dicho|Dijiste|Tú dijiste)\s+([^\n]+)\n\s*\n([\s\S]+)$/i.exec(text);
          if (parts && parts[2].startsWith(parts[1].replace(/(?:…|\.\.\.)$/, ''))) text = parts[2].trim();
        }
        return {
          el,
          role: isUser ? 'user' : isAssistant ? 'assistant' : 'other',
          id: el.getAttribute('data-message-id') || '',
          text,
        };
      })
      .filter((t) => t.role !== 'other');
  },
  loginRequired() {
    return [...document.querySelectorAll('[role="dialog"], mat-dialog-container')].some(el =>
      el.getClientRects().length && /sign in|log in|登录|登入|iniciar sesión/i.test(el.innerText || ''));
  },
  isGenerating() {
    return !!document.querySelector('[data-is-streaming="true"], button[aria-label*="Stop" i], button[aria-label*="停止"], .stop-icon');
  },
  composer() {
    return document.querySelector('rich-textarea div.ProseMirror[contenteditable="true"], div.ProseMirror[contenteditable="true"], rich-textarea [contenteditable="true"], [contenteditable="true"][aria-label*="prompt" i], [contenteditable="true"][role="textbox"], textarea');
  },
  sendButton() {
    const options = document.querySelectorAll('button.send-button, [data-testid="send-button"], button[aria-label="Send"], button[aria-label="Send message" i], button[aria-label="发送"], button[aria-label="发送消息"]');
    return Array.from(options).find(b => b.getClientRects().length && !b.disabled && b.getAttribute('aria-disabled') !== 'true');
  },
  model() {
    const b = document.querySelector('[data-test-id="model-name"], [data-testid="model-selector"], .model-selector-text');
    return b ? (b.innerText || '').trim().slice(0, 40) : '';
  },
});
