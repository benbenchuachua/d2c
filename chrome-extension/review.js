// D2C review frame. On web pages the overlay's review sheet embeds review.html
// (inside its closed shadow root) for the message box, so the words live in
// D2C's own document: the page's key listeners, window.find() and
// document.execCommand() can't reach them.
//
// It talks only to D2C's own content script, over an extension port to the
// tab's top frame, like mic.html. Window messages are never read.
(() => {
  const nonce = location.hash.slice(1);
  if (!/^[0-9a-f-]{36}$/.test(nonce) || window.top === window) return;

  const box = document.getElementById('msg');
  let port = null;
  let ready = false; // the overlay has handed over the words
  let editTimer = 0;
  const post = (msg) => { try { port?.postMessage(msg); } catch {} };
  const report = () => { clearTimeout(editTimer); post({ type: 'text', text: box.value }); };

  // Edits go back as they happen (lightly debounced); the overlay also asks
  // for the final text when it sends.
  box.addEventListener('input', () => {
    clearTimeout(editTimer);
    editTimer = setTimeout(report, 150);
  });

  // The review sheet's keys, now that typing happens in here.
  document.addEventListener('keydown', (e) => {
    if (!e.isTrusted || !ready) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      post({ type: 'key', key: 'back' });
    } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      report();
      post({ type: 'key', key: 'send' });
    }
  }, true);

  function focusEnd() {
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }

  async function connect() {
    let tab;
    try { tab = await chrome.tabs.getCurrent(); } catch {}
    if (tab?.id == null) return;
    port = chrome.tabs.connect(tab.id, { frameId: 0, name: 'd2c-review' });
    port.onDisconnect.addListener(() => { port = null; ready = false; });
    port.onMessage.addListener((m) => {
      if (m?.type === 'init' && typeof m.text === 'string') {
        box.value = m.text;
        ready = true;
        focusEnd();
      } else if (m?.type === 'get') {
        clearTimeout(editTimer);
        post({ type: 'value', id: m.id, text: box.value });
      } else if (m?.type === 'focus') {
        box.focus();
      }
    });
    // The content script checks this against the nonce it put in our URL.
    post({ type: 'hello', nonce });
  }

  connect();
})();
