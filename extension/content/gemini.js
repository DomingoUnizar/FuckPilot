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
        return {
          el,
          role: isUser ? 'user' : isAssistant ? 'assistant' : 'other',
          id: el.getAttribute('data-message-id') || '',
          text: (el.innerText || '').trim(),
        };
      })
      .filter((t) => t.role !== 'other');
  },
  isGenerating() {
    return !!document.querySelector('[data-is-streaming="true"], button[aria-label*="Stop" i], button[aria-label*="停止"], .stop-icon');
  },
  composer() {
    return document.querySelector('rich-textarea div.ProseMirror[contenteditable="true"], div.ProseMirror[contenteditable="true"], rich-textarea [contenteditable="true"], [contenteditable="true"][aria-label*="prompt" i], [contenteditable="true"][role="textbox"], textarea');
  },
  sendButton() {
    return document.querySelector('button[aria-label*="Send" i], button[aria-label*="发送"], button.send-button, [data-testid="send-button"]');
  },
  model() {
    const b = document.querySelector('[data-test-id="model-name"], [data-testid="model-selector"], .model-selector-text');
    return b ? (b.innerText || '').trim().slice(0, 40) : '';
  },
});
