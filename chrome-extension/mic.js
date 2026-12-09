// D2C microphone frame. The overlay embeds mic.html (hidden, inside its closed
// shadow root) on web pages. Speech recognition runs here, at D2C's own
// origin, so Chrome asks for and stores the microphone permission for D2C,
// never for the site being drawn on.
//
// It talks only to D2C's own content script, over an extension port to the
// tab's top frame. Window messages are never read: the page can't drive it.
(() => {
  const nonce = location.hash.slice(1);
  if (!/^[0-9a-f-]{36}$/.test(nonce) || window.top === window) return;

  let port = null;
  let rec = null;
  let gen = 0; // bumps on every command, so a stop that lands mid-start wins
  const post = (msg) => { try { port?.postMessage(msg); } catch {} };

  function stopRec(how = 'stop') {
    gen++;
    const r = rec;
    rec = null;
    if (!r) return;
    try { r[how](); } catch {}
  }

  async function micPermission() {
    try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch { return 'prompt'; }
  }

  async function start(lang) {
    stopRec('abort');
    const my = gen;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { post({ type: 'error', error: 'unsupported' }); post({ type: 'end' }); return; }
    // The site can switch the microphone off for every frame in it.
    const policy = document.permissionsPolicy || document.featurePolicy;
    if (policy && !policy.allowsFeature('microphone')) { post({ type: 'error', error: 'policy' }); post({ type: 'end' }); return; }
    // A frame inside a page can't show Chrome's prompt. Until D2C has the
    // microphone, say so and let the overlay open the one-time grant page.
    const perm = await micPermission();
    if (my !== gen || !port) return;
    if (perm !== 'granted') { post({ type: 'error', error: 'not-allowed', perm }); post({ type: 'end' }); return; }

    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = typeof lang === 'string' && lang ? lang : navigator.language || 'en-US';
    r.onresult = (e) => {
      if (rec !== r) return;
      // Only what changed: from resultIndex on.
      const items = [];
      for (let i = e.resultIndex; i < e.results.length; i++) items.push([e.results[i][0].transcript, e.results[i].isFinal]);
      post({ type: 'result', resultIndex: e.resultIndex, length: e.results.length, items });
    };
    r.onsoundstart = () => { if (rec === r) post({ type: 'sound', on: true }); };
    r.onsoundend = () => { if (rec === r) post({ type: 'sound', on: false }); };
    r.onerror = (e) => { if (rec === r) post({ type: 'error', error: e.error, perm: e.error === 'not-allowed' ? 'granted' : undefined }); };
    r.onend = () => { if (rec === r) { rec = null; post({ type: 'end' }); } };
    rec = r;
    try { r.start(); } catch { rec = null; post({ type: 'error', error: 'start-failed' }); post({ type: 'end' }); }
  }

  async function connect() {
    let tab;
    try { tab = await chrome.tabs.getCurrent(); } catch {}
    if (tab?.id == null) return;
    port = chrome.tabs.connect(tab.id, { frameId: 0, name: 'd2c-mic' });
    port.onDisconnect.addListener(() => { port = null; stopRec('abort'); });
    port.onMessage.addListener((m) => {
      if (m?.type === 'start') start(m.lang);
      else if (m?.type === 'stop') stopRec('stop');
      else if (m?.type === 'abort') stopRec('abort');
    });
    // The content script checks this against the nonce it put in our URL.
    post({ type: 'hello', nonce });
  }

  connect();
})();
