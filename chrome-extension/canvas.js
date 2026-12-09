// Fallback canvas page: used when the current tab can't take the overlay.
(async () => {
  const again = document.getElementById('again');
  again.addEventListener('click', () => window.__drawToClaude.open({ mode: 'blank' }));

  const key = location.hash.slice(1);
  let opts = { mode: 'blank' };
  if (key) {
    try {
      const saved = await chrome.runtime.sendMessage({ type: 'dtc:take-open-state', key });
      if (saved) opts = saved;
    } catch (err) {
      console.info(`[d2c] no saved state: ${err?.message || err}`);
    }
    history.replaceState(null, '', location.pathname);
  }
  window.__drawToClaude.open(opts);
})();
