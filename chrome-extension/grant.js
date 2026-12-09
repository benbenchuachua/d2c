// One-time microphone grant. Web pages can't show Chrome's prompt for D2C's
// hidden mic frame, so the overlay opens this page once. Asking here, at the
// top level of D2C's own page, makes Chrome's prompt name D2C and store the
// answer for D2C only. Nothing is recorded: the stream is stopped at once.
(() => {
  const status = document.getElementById('status');
  const again = document.getElementById('again');
  const settings = document.getElementById('settings');
  // Set by the service worker when D2C opened this tab: the tab to go back to.
  const returnTab = /^\d{1,10}$/.test(location.hash.slice(1)) ? Number(location.hash.slice(1)) : null;

  function show(text, { ok = false, retry = false, openSettings = false } = {}) {
    status.textContent = text;
    status.classList.toggle('ok', ok);
    again.hidden = !retry;
    settings.hidden = !openSettings;
  }

  async function permission() {
    try { return (await navigator.permissions.query({ name: 'microphone' })).state; } catch { return 'prompt'; }
  }

  async function goBack() {
    if (returnTab == null) return;
    try {
      const tab = await chrome.tabs.get(returnTab);
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      const me = await chrome.tabs.getCurrent();
      if (me?.id != null) await chrome.tabs.remove(me.id);
    } catch {
      // The drawing tab is gone: stay here, the message already says what to do.
    }
  }

  async function ask() {
    show('Chrome will ask if D2C can use your microphone. Choose Allow. D2C only listens while you hold Space or turn the mic on.');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((t) => t.stop());
      show('Microphone allowed for D2C. You can close this tab and hold Space again.', { ok: true });
      setTimeout(goBack, 1200);
    } catch (err) {
      const state = await permission();
      if (err?.name === 'NotFoundError' || err?.name === 'OverconstrainedError') {
        show('No microphone found. Connect one, then press Try again.', { retry: true });
      } else if (state === 'denied') {
        show('Chrome is blocking the microphone for D2C. Open chrome://settings/content/microphone, find D2C under "Not allowed to use your microphone", and set it to Allow. Then press Try again.', { retry: true, openSettings: true });
      } else {
        show('Chrome did not get an answer. Press Try again to see the prompt.', { retry: true });
      }
    }
  }

  again.addEventListener('click', ask);
  settings.addEventListener('click', () => chrome.tabs.create({ url: 'chrome://settings/content/microphone' }));
  ask();
})();
