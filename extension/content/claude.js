// Claude (claude.ai). Selectors have fallbacks because the UI changes often.
window.FuckPilot.register({
  platform: 'claude',
  conversationId() {
    const m = location.pathname.match(/\/chat\/([\w-]+)/);
    return m ? m[1] : '';
  },
  turns() {
    const nodes = [...document.querySelectorAll('[data-testid="user-message"], .font-claude-response, [data-testid="assistant-message"]')];
    // keep the outermost match when selectors nest
    const top = nodes.filter((n) => !nodes.some((o) => o !== n && o.contains(n)));
    top.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    return top.map((el) => ({
      el,
      role: el.matches('[data-testid="user-message"]') ? 'user' : 'assistant',
      id: '',
      text: (el.innerText || '').trim(),
    }));
  },
  isGenerating() {
    return !!document.querySelector('[data-is-streaming="true"], button[aria-label="Stop response"], button[aria-label*="Stop"]');
  },
  composer() {
    return document.querySelector('div.ProseMirror[contenteditable="true"], [contenteditable="true"][aria-label*="prompt" i], fieldset [contenteditable="true"]');
  },
  sendButton() {
    return document.querySelector('button[aria-label="Send message"], button[aria-label="Send Message"], button[aria-label*="Send"], button[aria-label*="发送"]');
  },
  model() {
    const b = document.querySelector('[data-testid="model-selector-dropdown"]');
    return b ? (b.innerText || '').trim().slice(0, 40) : '';
  },
});
