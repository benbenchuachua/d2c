// D2C (Draw to Claude): service worker.
// Captures the visible tab, injects the drawing overlay, and attaches the
// finished drawing to a claude.ai conversation.

const CLAUDE_ORIGIN = 'https://claude.ai/';
const CLAUDE_NEW_CHAT = 'https://claude.ai/new';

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
    await chrome.tabs.sendMessage(tab.id, { type: 'dtc:open', mode, screenshot });
  } catch (err) {
    // Chrome won't let extensions draw on its own pages (chrome://, the Web
    // Store, the new tab page). Open our own canvas page instead.
    console.info(`[d2c] can't draw on this page, opening the canvas page: ${err?.message || err}`);
    const key = 'open-' + crypto.randomUUID();
    await chrome.storage.session.set({ [key]: { mode, screenshot } });
    await chrome.tabs.create({ url: chrome.runtime.getURL('canvas.html#' + key), index: tab.index + 1 });
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === 'dtc:send') {
    sendToClaude(msg, sender).then(sendResponse, (err) =>
      sendResponse({ ok: false, reason: String(err?.message || err) })
    );
    return true; // async response
  }
  if (msg?.type === 'dtc:take-open-state') {
    chrome.storage.session.get(msg.key).then(async (data) => {
      await chrome.storage.session.remove(msg.key);
      sendResponse(data[msg.key] || null);
    });
    return true;
  }
  return false;
});

async function sendToClaude({ image, text }, sender) {
  const tab = await findOrOpenClaudeTab(sender.tab);
  await chrome.tabs.update(tab.id, { active: true });
  await chrome.windows.update(tab.windowId, { focused: true });
  await waitForTabComplete(tab.id);

  const [injection] = await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    // Run in the page's own world, the same way a real paste or upload would.
    world: 'MAIN',
    func: attachToClaude,
    args: [image, text || '']
  });
  const result = injection?.result ?? { ok: false, reason: 'no-result' };
  console.log('[d2c] send result', result);
  await chrome.storage.session.set({ lastSend: { at: Date.now(), tabUrl: tab.url, ...result } });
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

  let composer = null;
  for (let i = 0; i < 60 && !(composer = findComposer()); i++) await sleep(250);
  if (!composer) {
    toast("Couldn't find Claude's message box. The drawing is on your clipboard: click the box and press ⌘V / Ctrl+V.", true);
    return { ok: false, reason: 'composer-not-found' };
  }

  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const file = new File([bytes], `drawing-${Date.now()}.png`, { type: 'image/png' });

  const makeTransfer = () => {
    const dt = new DataTransfer();
    dt.items.add(file);
    return dt;
  };

  // claude.ai shows a thumbnail with a "Remove <file name>" button for each
  // attachment. Seeing ours appear is the proof that the attach worked.
  const attached = () =>
    [...document.querySelectorAll('button[aria-label], [data-testid="file-thumbnail"]')].some((el) =>
      (el.getAttribute('aria-label') || el.textContent || '').includes(file.name)
    ) || (document.body.innerText || '').includes(file.name);
  const waitForAttach = async (ms) => {
    for (let t = 0; t < ms; t += 200) {
      if (attached()) return true;
      await sleep(200);
    }
    return attached();
  };

  // A tab that just opened may show the box before the page is ready for files.
  for (let i = 0; i < 20 && !document.querySelector('input[type="file"]'); i++) await sleep(250);
  if (performance.now() < 4000) await sleep(800);

  composer.focus();
  let method = null;

  // 1. The hidden file input behind the attach button.
  const inputs = [...document.querySelectorAll('input[type="file"]')];
  const fileInput =
    inputs.find((el) => el.getAttribute('data-testid') === 'file-upload') ||
    inputs.find((el) => /image|\*/.test(el.accept || '*')) ||
    inputs[0];
  if (fileInput) {
    try {
      fileInput.files = makeTransfer().files;
      fileInput.dispatchEvent(new Event('input', { bubbles: true }));
      fileInput.dispatchEvent(new Event('change', { bubbles: true }));
      if (await waitForAttach(3000)) method = 'file-input';
    } catch (err) {
      console.info(`[d2c] file input failed: ${err?.message || err}`);
    }
  }

  // 2. A paste into the message box.
  if (!method) {
    composer.focus();
    composer.dispatchEvent(
      new ClipboardEvent('paste', { clipboardData: makeTransfer(), bubbles: true, cancelable: true })
    );
    if (await waitForAttach(2500)) method = 'paste';
  }

  // 3. A drop onto the message box.
  if (!method) {
    const dt = makeTransfer();
    for (const type of ['dragenter', 'dragover', 'drop']) {
      composer.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
    if (await waitForAttach(2500)) method = 'drop';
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
    const existing = (composer.innerText || '').trim();
    document.execCommand('insertText', false, (existing ? '\n' : '') + text.trim());
  }

  if (method) {
    toast('Drawing attached. Review it and press Enter to send.');
    return { ok: true, method };
  }
  toast("Couldn't attach automatically. The drawing is on your clipboard: press ⌘V / Ctrl+V.", true);
  return { ok: false, reason: 'attach-failed' };
}
