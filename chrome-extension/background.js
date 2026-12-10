// D2C (Draw to Claude): service worker.
// Captures the visible tab, injects the drawing overlay, and attaches the
// finished drawing to a claude.ai conversation.

const CLAUDE_ORIGIN = 'https://claude.ai/';
const CLAUDE_NEW_CHAT = 'https://claude.ai/new';
// Message limits. The overlay caps the image at 1.5 megapixels, so a PNG of it
// stays well under this; anything bigger is not from D2C.
const MAX_IMAGE_CHARS = 16 * 1024 * 1024;
const MAX_TEXT_CHARS = 100_000;
const OPEN_KEY = /^open-[0-9a-f-]{36}$/;
const OPEN_STATE_TTL_MS = 60_000;

chrome.action.onClicked.addListener((tab) => start(tab, 'screen'));

chrome.commands.onCommand.addListener((command, tab) => {
  if (command === 'open-blank-canvas') start(tab, 'blank');
});

async function start(tab, mode) {
  if (!tab || tab.id == null) return;
  let screenshot = null;
  if (mode === 'screen') {
    try {
      // Capture before the overlay exists so it isn't in the picture.
      screenshot = await chrome.tabs.captureVisibleTab(tab.windowId, { format: 'png' });
    } catch (err) {
      console.info(`[d2c] capture failed, using a blank canvas: ${err?.message || err}`);
      mode = 'blank';
    }
  }

  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['overlay.js'] });
    await chrome.tabs.sendMessage(tab.id, { type: 'dtc:open', mode, screenshot }, { frameId: 0 });
  } catch (err) {
    // Chrome won't let extensions draw on its own pages (chrome://, the Web
    // Store, the new tab page). Open our own canvas page instead.
    console.info(`[d2c] can't draw on this page, opening the canvas page: ${err?.message || err}`);
    await openCanvasPage(tab, mode, screenshot);
  }
}

// Hands the screenshot to canvas.html through session storage (10 MB quota).
// If it doesn't fit, the canvas opens blank rather than not at all.
async function openCanvasPage(tab, mode, screenshot) {
  await dropStaleOpenStates();
  const key = 'open-' + crypto.randomUUID();
  let url = chrome.runtime.getURL('canvas.html#' + key);
  try {
    await chrome.storage.session.set({ [key]: { mode, screenshot, at: Date.now() } });
  } catch (err) {
    console.info(`[d2c] screenshot too big to hand over, opening a blank canvas: ${err?.message || err}`);
    try {
      await chrome.storage.session.set({ [key]: { mode: 'blank', screenshot: null, at: Date.now() } });
    } catch {
      url = chrome.runtime.getURL('canvas.html');
    }
  }
  await chrome.tabs.create({ url, index: tab.index + 1 });
}

// Open states that no canvas tab picked up (closed before it loaded).
async function dropStaleOpenStates() {
  try {
    const all = await chrome.storage.session.get(null);
    const now = Date.now();
    const stale = Object.keys(all).filter((k) => OPEN_KEY.test(k) && !(now - (all[k]?.at || 0) < OPEN_STATE_TTL_MS));
    if (stale.length) await chrome.storage.session.remove(stale);
  } catch {}
}

const isCanvasPage = (sender) => typeof sender.url === 'string' && sender.url.startsWith(chrome.runtime.getURL('canvas.html'));
// A D2C content script: runs in a web page's top frame, not in a D2C page.
const isContentScript = (sender) =>
  !!sender.tab && sender.frameId === 0 && typeof sender.url === 'string' && /^(https?|file):/.test(sender.url);

function validSend(msg) {
  return typeof msg.image === 'string' && msg.image.startsWith('data:image/png;base64,') && msg.image.length <= MAX_IMAGE_CHARS
    && (msg.text == null || (typeof msg.text === 'string' && msg.text.length <= MAX_TEXT_CHARS));
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only D2C's own scripts and pages. (Other extensions and web pages can't
  // reach onMessage without externally_connectable; this is belt and braces.)
  if (sender.id !== chrome.runtime.id || !msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'dtc:send') {
    if (!(isContentScript(sender) || isCanvasPage(sender)) || !validSend(msg)) {
      sendResponse({ ok: false, reason: 'bad-request' });
      return false;
    }
    sendToClaude({ image: msg.image, text: msg.text || '' }, sender).then(sendResponse, (err) =>
      sendResponse({ ok: false, reason: String(err?.message || err) })
    );
    return true; // async response
  }

  if (msg.type === 'dtc:take-open-state') {
    if (!isCanvasPage(sender) || typeof msg.key !== 'string' || !OPEN_KEY.test(msg.key)) {
      sendResponse(null);
      return false;
    }
    chrome.storage.session.get(msg.key)
      .then(async (data) => {
        await chrome.storage.session.remove(msg.key);
        const v = data[msg.key];
        sendResponse(v ? { mode: v.mode, screenshot: v.screenshot } : null);
      })
      .catch(() => sendResponse(null));
    return true;
  }

  if (msg.type === 'dtc:mic-setup') {
    if (!isContentScript(sender)) return false;
    openMicSetup(sender.tab).catch((err) => console.info(`[d2c] mic setup: ${err?.message || err}`));
    return false;
  }
  return false;
});

// D2C's hidden mic frame can't show Chrome's prompt, so the one-time grant
// happens on a D2C page in its own tab. One such tab at a time: requests that
// arrive while one is being opened share it (single flight), and a tab that
// was just created counts even before its page has loaded.
let micSetupInFlight = null;
let micSetupTabId = null;

function openMicSetup(fromTab) {
  if (!micSetupInFlight) {
    micSetupInFlight = openMicSetupOnce(fromTab).finally(() => { micSetupInFlight = null; });
  }
  return micSetupInFlight;
}

async function openMicSetupOnce(fromTab) {
  const url = chrome.runtime.getURL('grant.html');
  let existing = null;
  if (micSetupTabId != null) {
    const t = await chrome.tabs.get(micSetupTabId).catch(() => null);
    if (t && (t.url || t.pendingUrl || '').startsWith(url)) existing = { tabId: t.id, windowId: t.windowId };
    else micSetupTabId = null;
  }
  if (!existing && chrome.runtime.getContexts) {
    const open = await chrome.runtime.getContexts({ contextTypes: ['TAB'] }).catch(() => []);
    existing = open.find((c) => c.documentUrl?.startsWith(url) && c.tabId >= 0) || null;
  }
  if (existing) {
    await chrome.tabs.update(existing.tabId, { active: true });
    if (existing.windowId >= 0) await chrome.windows.update(existing.windowId, { focused: true });
    return;
  }
  const tab = await chrome.tabs.create({ url: `${url}#${fromTab.id}`, index: fromTab.index + 1, openerTabId: fromTab.id, windowId: fromTab.windowId });
  micSetupTabId = tab.id;
}

async function sendToClaude({ image, text }, sender) {
  const tab = await findOrOpenClaudeTab(sender.tab);
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  await waitForTabComplete(tab.id);

  // The tab may have navigated away while we waited: only ever inject into claude.ai.
  const fresh = await chrome.tabs.get(tab.id).catch(() => null);
  if (!fresh?.url?.startsWith(CLAUDE_ORIGIN)) return { ok: false, reason: 'wrong-origin' };

  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    // Run in the page's own world, the same way a real paste or upload would.
    world: 'MAIN',
    func: attachToClaude,
    args: [image, text || '']
  });
  const result = injection?.result ?? { ok: false, reason: 'no-result' };
  console.log('[d2c] send result', result);
  return result;
}

async function findOrOpenClaudeTab(senderTab) {
  if (senderTab?.url?.startsWith(CLAUDE_ORIGIN)) return senderTab;

  const tabs = await chrome.tabs.query({ url: CLAUDE_ORIGIN + '*' });
  if (tabs.length) {
    // Prefer a Claude tab in the same window, then the most recently used one.
    tabs.sort((a, b) => {
      const sameA = a.windowId === senderTab?.windowId ? 1 : 0;
      const sameB = b.windowId === senderTab?.windowId ? 1 : 0;
      if (sameA !== sameB) return sameB - sameA;
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    });
    return tabs[0];
  }
  return chrome.tabs.create({
    url: CLAUDE_NEW_CHAT,
    windowId: senderTab?.windowId,
    index: senderTab ? senderTab.index + 1 : undefined
  });
}

function waitForTabComplete(tabId, timeoutMs = 20000) {
  return new Promise((resolve) => {
    const done = () => {
      chrome.tabs.onUpdated.removeListener(listener);
      clearTimeout(timer);
      resolve();
    };
    const listener = (id, info) => {
      if (id === tabId && info.status === 'complete') done();
    };
    const timer = setTimeout(done, timeoutMs);
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.get(tabId).then((t) => {
      if (t.status === 'complete') done();
    });
  });
}

// Runs inside the claude.ai page (main world). Must be self-contained.
async function attachToClaude(dataUrl, text) {
  // Never act anywhere but claude.ai, even if the tab navigated at the last moment.
  if (location.origin !== 'https://claude.ai') return { ok: false, reason: 'wrong-origin' };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const toast = (message, isError) => {
    const host = document.createElement('div');
    host.style.cssText =
      'position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    const box = document.createElement('div');
    box.textContent = message;
    box.style.cssText =
      'font:500 14px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;' +
      'padding:10px 16px;border-radius:10px;color:#fff;max-width:460px;text-align:center;' +
      'box-shadow:0 6px 24px rgba(0,0,0,.25);background:' + (isError ? '#B42318' : '#1F1E1D') + ';';
    root.appendChild(box);
    document.documentElement.appendChild(host);
    setTimeout(() => host.remove(), isError ? 7000 : 3500);
  };

  const findComposer = () =>
    document.querySelector('div.ProseMirror[contenteditable="true"]') ||
    document.querySelector('[contenteditable="true"][role="textbox"]') ||
    document.querySelector('fieldset [contenteditable="true"]') ||
    document.querySelector('[contenteditable="true"]');

  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  let bytes;
  if (Uint8Array.fromBase64) bytes = Uint8Array.fromBase64(b64);
  else {
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  }

  // Only when attaching fails or can't be confirmed: put the drawing on the
  // clipboard so it can be pasted by hand. A confirmed attach leaves the
  // user's clipboard alone.
  const copyDrawing = async () => {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([bytes], { type: 'image/png' }) })]);
      return true;
    } catch (err) {
      console.info(`[d2c] clipboard write failed: ${err?.name || 'Error'}: ${err?.message || err}`);
      return false;
    }
  };
  const REDRAW = 'Draw it again and use Copy image.';

  let composer = null;
  for (let i = 0; i < 60 && !(composer = findComposer()); i++) await sleep(250);
  if (!composer) {
    const copied = await copyDrawing();
    toast(copied
      ? "Couldn't find Claude's message box. The drawing is on your clipboard: click the box and press ⌘V / Ctrl+V."
      : `Couldn't find Claude's message box or copy the drawing. ${REDRAW}`, true);
    return { ok: false, reason: 'composer-not-found', copied };
  }

  const file = new File([bytes], `drawing-${Date.now()}.png`, { type: 'image/png' });

  const makeTransfer = () => {
    const dt = new DataTransfer();
    dt.items.add(file);
    return dt;
  };

  // A tab that just opened may show the box before the page is ready for files.
  for (let i = 0; i < 20 && !document.querySelector('input[type="file"]'); i++) await sleep(250);
  if (performance.now() < 4000) await sleep(800);

  const inputs = [...document.querySelectorAll('input[type="file"]')];
  const fileInput =
    inputs.find((el) => el.getAttribute('data-testid') === 'file-upload') ||
    inputs.find((el) => /image|\*/.test(el.accept || '*')) ||
    inputs[0];

  // Proof that an attach worked, without reading the conversation: claude.ai
  // adds a thumbnail (an image preview, a "Remove" button, file test ids) to
  // the message box area for each attachment. Only that area is looked at:
  // the box's form or fieldset (grown to include the file input), never the
  // conversation, and only element kinds and attributes, never text.
  const region = (() => {
    let r = composer.closest('form, fieldset');
    if (!r) {
      r = composer;
      for (let i = 0; i < 4 && r.parentElement && r.parentElement !== document.body; i++) r = r.parentElement;
    }
    while (fileInput && !r.contains(fileInput) && r.parentElement && r.parentElement !== document.body) r = r.parentElement;
    return r;
  })();
  const THUMB = 'img[src^="blob:"], img[src^="data:"], :not(input)[data-testid*="file" i], [data-testid*="attachment" i], [data-testid*="thumbnail" i], button[aria-label*="remove" i]';
  const thumbs = () => {
    let n = region.querySelectorAll(THUMB).length;
    // claude.ai labels the thumbnail with the file name: a match anywhere is ours.
    for (const el of document.querySelectorAll('[aria-label*="drawing-"], [title*="drawing-"], img[alt*="drawing-"]')) {
      const label = el.getAttribute('aria-label') || el.getAttribute('title') || el.getAttribute('alt') || '';
      if (label.includes(file.name)) n += 1000;
    }
    return n;
  };

  // After one try: 'yes' when a thumbnail appeared, 'changed' when the
  // message box area grew new elements (an upload in progress, say) without
  // one, false when nothing happened. Only false allows another try.
  const tryOnce = (act, ms) => new Promise((resolve) => {
    const before = thumbs();
    let changed = false, timer = 0, check = 0;
    const done = (v) => { mo.disconnect(); clearTimeout(timer); clearTimeout(check); resolve(v); };
    // Re-check when the page changes (at most every 100ms), not on a fixed poll.
    const mo = new MutationObserver((records) => {
      if (!changed) {
        changed = records.some((rec) => region.contains(rec.target)
          && [...rec.addedNodes].some((n) => n.nodeType === 1 && n.tagName !== 'BR'));
      }
      if (!check) check = setTimeout(() => { check = 0; if (thumbs() > before) done('yes'); }, 100);
    });
    mo.observe(document.body || document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'data-testid', 'aria-label', 'title', 'alt'] });
    timer = setTimeout(() => done(thumbs() > before ? 'yes' : changed ? 'changed' : false), ms);
    try { act(); } catch (err) { console.info(`[d2c] attach try failed: ${err?.message || err}`); }
    if (thumbs() > before) done('yes');
  });

  // Each way of attaching, best first. One fallback at most, so a thumbnail
  // the check misses can never turn into three copies of the drawing.
  const ways = [];
  if (fileInput) {
    // 1. The hidden file input behind the attach button.
    ways.push(['file-input', 3000, () => {
      fileInput.files = makeTransfer().files;
      fileInput.dispatchEvent(new Event('input', { bubbles: true }));
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
    }]);
  }
  // 2. A paste into the message box.
  ways.push(['paste', 2500, () => {
    composer.focus();
    composer.dispatchEvent(new ClipboardEvent('paste', { clipboardData: makeTransfer(), bubbles: true, cancelable: true }));
  }]);
  // 3. A drop onto the message box (only when there is no file input).
  if (!fileInput) {
    ways.push(['drop', 2500, () => {
      const dt = makeTransfer();
      for (const type of ['dragenter', 'dragover', 'drop']) {
        composer.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
      }
    }]);
  }

  composer.focus();
  let method = null, confirmed = false;
  for (const [name, ms, act] of ways) {
    const got = await tryOnce(act, ms);
    if (got) { method = name; confirmed = got === 'yes'; break; }
  }

  // Add the transcript at the end of whatever is already typed.
  if (text && text.trim()) {
    await sleep(150);
    composer.focus();
    const sel = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(composer);
    range.collapse(false);
    sel.removeAllRanges();
    sel.addRange(range);
    // Only whether a draft is already there (to start a new line), not what it says.
    const hasDraft = /\S/.test(composer.textContent || '');
    document.execCommand('insertText', false, (hasDraft ? '\n' : '') + text.trim());
  }

  if (method && confirmed) {
    toast('Drawing attached. Review it and press Enter to send.');
    return { ok: true, method, confirmed };
  }
  const copied = await copyDrawing();
  if (method) {
    toast(copied
      ? "Drawing added. If it isn't in the message box, press ⌘V / Ctrl+V."
      : `Drawing added. If it isn't in the message box: ${REDRAW}`);
    return { ok: true, method, confirmed, copied };
  }
  toast(copied
    ? "Couldn't attach automatically. The drawing is on your clipboard: press ⌘V / Ctrl+V."
    : `Couldn't attach or copy the drawing. ${REDRAW}`, true);
  return { ok: false, reason: 'attach-failed', copied };
}
