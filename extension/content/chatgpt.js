// ChatGPT (chatgpt.com, including ChatGPT Work on the web). Selectors have fallbacks because the UI changes often.
window.FuckPilot.register({
  platform: 'chatgpt',
  conversationId() {
    const m = location.pathname.match(/\/c\/([\w-]+)/) || location.pathname.match(/\/(?:work|tasks?)\/([\w-]+)/);
    return m ? m[1] : '';
  },
  turns() {
    return [...document.querySelectorAll('[data-message-author-role]')]
      .map((el) => {
        const role = el.getAttribute('data-message-author-role');
        return {
          el,
          role: role === 'user' ? 'user' : role === 'assistant' ? 'assistant' : 'other',
          id: el.getAttribute('data-message-id') || '',
          text: (el.innerText || '').trim(),
        };
      })
      .filter((t) => t.role !== 'other');
  },
  isGenerating() {
    return !!document.querySelector('[data-testid="stop-button"], button[aria-label*="Stop streaming"], button[aria-label*="Stop generating"], button[aria-label*="停止"]');
  },
  composer() {
    return document.querySelector('#prompt-textarea[contenteditable="true"], div[contenteditable="true"]#prompt-textarea, div.ProseMirror[contenteditable="true"], textarea#prompt-textarea, form textarea');
  },
  sendButton() {
    return document.querySelector('[data-testid="send-button"], #composer-submit-button, button[aria-label="Send prompt"], button[aria-label*="Send"], button[aria-label*="发送"]');
  },
  model() {
    const els = document.querySelectorAll('[data-message-author-role="assistant"][data-message-model-slug]');
    const last = els[els.length - 1];
    return last ? last.getAttribute('data-message-model-slug') : '';
  },
});
