// DeepSeek Chat (chat.deepseek.com). Selectors have fallbacks because the UI changes often.
window.FuckPilot.register({
  platform: 'deepseek',
  conversationId() {
    const m = location.pathname.match(/\/a\/chat\/s\/([\w-]+)/) || location.pathname.match(/\/chat\/s\/([\w-]+)/) || location.pathname.match(/\/s\/([\w-]+)/);
    return m ? m[1] : '';
  },
  turns() {
    const nodes = [...document.querySelectorAll('[data-message-author-role], [data-testid="user-message"], [data-testid="assistant-message"], .ds-message')];
    const top = nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));
    top.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    return top
      .map((el) => {
        const attrRole = el.getAttribute('data-message-author-role') || el.getAttribute('data-role') || '';
        const isUser = attrRole === 'user' || el.matches('[data-testid="user-message"], .ds-message--user');
        const isAssistant = attrRole === 'assistant' || el.matches('[data-testid="assistant-message"], .ds-message--assistant');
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
    return !!document.querySelector('[data-is-streaming="true"], [data-testid="stop-button"], button[aria-label*="Stop" i], button[aria-label*="停止"], .ds-stop-button');
  },
  composer() {
    return document.querySelector('textarea#chat-input, div.ProseMirror[contenteditable="true"], textarea[placeholder], [contenteditable="true"][role="textbox"]');
  },
  sendButton() {
    return document.querySelector('[data-testid="send-button"], button[aria-label*="Send" i], button[aria-label*="发送"], .ds-send-button, [role="button"][aria-label*="Send" i]');
  },
  model() {
    const b = document.querySelector('[data-testid="model-selector"], .ds-model-tag');
    return b ? (b.innerText || '').trim().slice(0, 40) : '';
  },
});
