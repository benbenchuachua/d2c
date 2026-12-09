// D2C (Draw to Claude): drawing overlay.
// Injected into the page on demand (and loaded by canvas.html). Everything
// lives in a closed shadow root so the page's CSS and scripts can't reach it.
(() => {
  if (window.__drawToClaude) return;

  const hasChrome = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
  const isMac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const MOD = isMac ? '⌘' : 'Ctrl';

  // ---------- constants ----------
  // Marker inks. Keys 1-4 pick them in this order.
  const COLORS = [
    { id: 'red', name: 'Red', value: '#D93A3A' },
    { id: 'blue', name: 'Blue', value: '#2F5BD3' },
    { id: 'green', name: 'Green', value: '#23845A' },
    { id: 'black', name: 'Black', value: '#1C2024' }
  ];
  const TOOLS = {
    pen: { width: 4, alpha: 1 },
    highlighter: { width: 20, alpha: 0.3 },
    arrow: { width: 4, alpha: 1 },
    rect: { width: 3.5, alpha: 1 },
    eraser: { width: 0, alpha: 1 }
  };
  const TOOL_LIST = [
    ['pen', 'Pen', 'P'],
    ['highlighter', 'Highlighter', 'H'],
    ['arrow', 'Arrow', 'A'],
    ['rect', 'Box', 'B'],
    ['eraser', 'Eraser', 'E']
  ];
  const BACKGROUNDS = ['screen', 'white', 'grid', 'dots'];
  const BG_LABEL = { screen: 'Page', white: 'Blank', grid: 'Grid', dots: 'Dots' };
  const MAX_PIXELS = 1_500_000;
  const MAX_SIDE = 2000;
  const CROP_PAD = 48;
  const GRAPHITE = '#2B2D31';

  const ICON = {
    pen: '<path d="M4 20l4-1 11-11-3-3L5 16l-1 4z"/><path d="M14 6l3 3"/>',
    highlighter: '<path d="M9 15l-4 4h6l1-1"/><path d="M8 13l6-9 6 4-6 9z"/>',
    arrow: '<path d="M5 19L19 5"/><path d="M10 5h9v9"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="2"/>',
    eraser: '<path d="M7 20h11"/><path d="M4.5 13.5l8-8 6 6-8 8H8z"/><path d="M9 9l6 6"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0"/><path d="M12 18v3"/>',
    close: '<path d="M7 7l10 10M17 7L7 17"/>',
    keys: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>',
    screen: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M9 21h6M12 17v4"/>',
    white: '<rect x="4" y="4" width="16" height="16" rx="2"/>',
    grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 12h16M12 4v16"/>',
    dots: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h.01M15 9h.01M9 15h.01M15 15h.01"/>'
  };

  // One text size (13px) everywhere; rank comes from weight.
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .root { position: fixed; inset: 0; font: 400 13px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #1C2024; cursor: crosshair; user-select: none; -webkit-user-select: none; -webkit-font-smoothing: antialiased; }
    canvas.layer { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
    .frame { position: absolute; inset: 0; pointer-events: none; box-shadow: inset 0 0 0 1px rgba(255,255,255,.55), inset 0 0 0 3px rgba(43,45,49,.42); }

    /* The tray: every control lives on the bottom edge. */
    .tray { position: absolute; left: 50%; bottom: 18px; transform: translate(-50%, 0); display: flex; align-items: center; gap: 2px; height: 50px; padding: 0 7px 0 10px; background: ${GRAPHITE}; color: #C9CCD1; border-radius: 13px; box-shadow: 0 10px 28px rgba(16,17,19,.22), 0 2px 6px rgba(16,17,19,.18), inset 0 1px 0 rgba(255,255,255,.07); cursor: default; white-space: nowrap; transition: opacity .22s cubic-bezier(.16,1,.3,1), transform .26s cubic-bezier(.16,1,.3,1); }
    .inking .tray { opacity: .16; transform: translate(-50%, 12px); pointer-events: none; }
    .sep { width: 1px; height: 24px; background: rgba(255,255,255,.13); margin: 0 7px; flex: none; }
    button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 34px; min-width: 34px; padding: 0 8px; border-radius: 8px; color: inherit; cursor: pointer; font-weight: 500; transition: background-color .12s ease, color .12s ease; }
    .tray button:hover { background: rgba(255,255,255,.08); color: #FBFBF9; }
    .tray button:focus-visible { outline: 2px solid #FBFBF9; outline-offset: -2px; }
    .tray button[aria-pressed="true"] { background: rgba(255,255,255,.14); color: #FBFBF9; }
    .tray button:disabled { opacity: .35; cursor: default; }
    svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; flex: none; }

    /* Marker swatches: the chosen marker lifts out of its slot. */
    .markers { display: flex; align-items: flex-end; height: 100%; padding-bottom: 7px; gap: 4px; }
    button.marker { height: 36px; min-width: 22px; width: 22px; padding: 0; align-items: flex-end; border-radius: 6px; }
    button.marker span { display: block; width: 12px; height: 26px; border-radius: 4px 4px 3px 3px; box-shadow: inset 0 -5px 0 rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,.18); transition: transform .2s cubic-bezier(.16,1,.3,1), box-shadow .2s ease; }
    .tray button.marker:hover { background: transparent; }
    button.marker:hover span { transform: translateY(-2px); }
    .tray button.marker[aria-pressed="true"] { background: transparent; }
    button.marker[aria-pressed="true"] span { transform: translateY(-8px); box-shadow: inset 0 -5px 0 rgba(0,0,0,.18), inset 0 1px 0 rgba(255,255,255,.18), 0 0 0 2px ${GRAPHITE}, 0 0 0 3.5px #FBFBF9; }

    .tray button.mic.live { background: #B0502C; color: #fff; }
    .tray button.mic.live svg { animation: breathe 1.4s ease-in-out infinite; }
    @keyframes breathe { 50% { opacity: .55; } }
    .tray button.review { margin-left: 6px; padding: 0 12px; background: #B0502C; color: #fff; font-weight: 600; }
    .tray button.review:hover { background: #9A4524; color: #fff; }
    .review kbd { font: inherit; font-weight: 400; opacity: .75; }
    .tray button.cancel { padding: 0 9px 0 7px; }
    .tray button.cancel kbd { font: inherit; font-weight: 500; font-size: 12px; line-height: 18px; padding: 0 5px; border-radius: 5px; background: rgba(255,255,255,.1); color: #FBFBF9; }

    /* Status: one line, only the next step. */
    .status { position: absolute; left: 50%; bottom: 80px; transform: translate(-50%, 0); max-width: min(720px, calc(100vw - 32px)); padding: 7px 12px; background: rgba(251,251,249,.96); color: #1C2024; border-radius: 9px; box-shadow: 0 0 0 1px rgba(43,45,49,.12), 0 4px 14px rgba(16,17,19,.1); pointer-events: none; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; transition: opacity .22s cubic-bezier(.16,1,.3,1), transform .26s cubic-bezier(.16,1,.3,1); }
    .status > span { direction: ltr; unicode-bidi: isolate; }
    .inking .status { opacity: .55; transform: translate(-50%, 6px); }
    .status .next { color: #6B6E75; }
    .status .next b { color: #1C2024; font-weight: 600; }
    .status .interim { color: #6B6E75; }
    .status .dot { display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: #B0502C; margin-right: 7px; vertical-align: 1px; animation: breathe 1.4s ease-in-out infinite; }
    .ref { display: inline-block; width: 20px; height: 20px; margin: 0 2px; border-radius: 50%; color: #fff; font-weight: 600; font-size: 11px; line-height: 20px; text-align: center; vertical-align: 0; font-variant-numeric: tabular-nums; box-shadow: inset 0 -2px 0 rgba(0,0,0,.18); }

    /* Shortcut cheatsheet, docked above the tray. */
    .keys { position: absolute; left: 50%; bottom: 80px; transform: translate(-50%, 0); width: min(560px, calc(100vw - 32px)); padding: 14px 16px 12px; background: ${GRAPHITE}; color: #C9CCD1; border-radius: 13px; box-shadow: 0 16px 40px rgba(16,17,19,.28), 0 2px 6px rgba(16,17,19,.18); cursor: default; display: grid; grid-template-columns: 1fr 1fr; column-gap: 28px; animation: rise .22s cubic-bezier(.16,1,.3,1); }
    .keys .head { grid-column: 1 / -1; display: flex; justify-content: space-between; margin-bottom: 8px; color: #FBFBF9; font-weight: 600; }
    .keys .head span { color: #8F939A; font-weight: 400; }
    .keys .k { display: flex; justify-content: space-between; align-items: center; padding: 4px 0; border-top: 1px solid rgba(255,255,255,.07); }
    .keys kbd { font: inherit; font-weight: 600; color: #FBFBF9; display: inline-flex; gap: 3px; }
    .keys kbd i { font-style: normal; min-width: 20px; height: 20px; padding: 0 5px; border-radius: 5px; background: rgba(255,255,255,.1); box-shadow: inset 0 -1px 0 rgba(0,0,0,.35); text-align: center; line-height: 20px; }
    @keyframes rise { from { opacity: 0; transform: translate(-50%, 8px); } }

    .toast { position: absolute; left: 50%; bottom: 128px; transform: translate(-50%, 0); padding: 8px 13px; border-radius: 9px; background: ${GRAPHITE}; color: #FBFBF9; font-weight: 500; box-shadow: 0 8px 24px rgba(16,17,19,.25); pointer-events: none; animation: rise .22s cubic-bezier(.16,1,.3,1); }
    .toast.error { background: #B42318; }

    /* Review sheet. */
    .scrim { position: absolute; inset: 0; background: rgba(22,23,25,.46); display: flex; align-items: center; justify-content: center; padding: 24px; cursor: default; animation: fade .18s ease-out; }
    @keyframes fade { from { opacity: 0; } }
    .sheet { background: #FBFBF9; border-radius: 14px; box-shadow: 0 24px 64px rgba(16,17,19,.35), 0 2px 8px rgba(16,17,19,.15); width: min(1040px, 100%); max-height: 100%; display: grid; grid-template-columns: minmax(0, 1.55fr) minmax(280px, 1fr); overflow: hidden; animation: sheetIn .28s cubic-bezier(.16,1,.3,1); }
    @keyframes sheetIn { from { opacity: 0; transform: translateY(10px) scale(.985); } }
    .sheet .imgwrap { background: #EEEEEA; display: flex; align-items: center; justify-content: center; padding: 20px; min-height: 260px; }
    .sheet .imgwrap canvas { max-width: 100%; max-height: 68vh; border-radius: 6px; box-shadow: 0 1px 3px rgba(16,17,19,.16), 0 6px 18px rgba(16,17,19,.08); background: #fff; }
    .sheet .side { display: flex; flex-direction: column; gap: 12px; padding: 18px; min-height: 0; }
    .sheet .title { font-weight: 600; }
    .sheet .hint { color: #5F626A; }
    .sheet textarea { all: unset; box-sizing: border-box; flex: 1; min-height: 150px; padding: 10px 12px; background: #fff; border: 1px solid #D8D9D6; border-radius: 9px; font: inherit; line-height: 1.55; color: #1C2024; white-space: pre-wrap; overflow: auto; cursor: text; user-select: text; -webkit-user-select: text; caret-color: #B0502C; transition: border-color .12s ease, box-shadow .12s ease; }
    .sheet textarea::placeholder { color: #85888E; }
    .sheet textarea::selection { background: rgba(176,80,44,.2); }
    .sheet textarea:focus { border-color: ${GRAPHITE}; box-shadow: 0 0 0 3px rgba(43,45,49,.12); }
    .sheet label { display: flex; align-items: center; gap: 8px; color: #3A3D42; cursor: pointer; }
    .sheet input[type="checkbox"] { accent-color: #B0502C; width: 15px; height: 15px; margin: 0; }
    .sheet .row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
    .sheet button { height: 34px; padding: 0 12px; border: 1px solid #D8D9D6; background: #fff; color: #1C2024; }
    .sheet button:hover { background: #F1F1EE; }
    .sheet button:focus-visible { outline: 2px solid ${GRAPHITE}; outline-offset: 2px; }
    .sheet button.primary { border-color: transparent; background: #B0502C; color: #fff; font-weight: 600; }
    .sheet button.primary:hover { background: #9A4524; }
    .sheet button.primary kbd { font: inherit; font-weight: 400; opacity: .75; }
    .sheet button.copied { border-color: transparent; background: #23845A; color: #fff; }
    .sheet button.failed { border-color: transparent; background: #B42318; color: #fff; }
    @media (max-width: 760px) {
      .sheet { grid-template-columns: 1fr; overflow: auto; }
      .sheet .imgwrap { min-height: 180px; }
      .tray .opt { display: none; }
    }
    @media (max-width: 560px) {
      .tray { padding: 0 5px 0 7px; }
      .tray .sep { margin: 0 3px; }
      .tray button { min-width: 30px; padding: 0 6px; }
      .tray button.marker { min-width: 18px; width: 18px; }
      .tray button.cancel kbd { display: none; }
      .tray button.review kbd { display: none; }
    }
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after { animation: none !important; transition: none !important; }
    }
    .hidden { display: none !important; }
  `;

  // ---------- state ----------
  const state = {
    open: false,
    mode: 'screen',
    bg: 'screen',
    screenshot: null, // ImageBitmap
    tool: 'pen',
    color: COLORS[0].value,
    numbers: true,
    history: [[]],
    hi: 0,
    live: null, // stroke being drawn
    predicted: [], // predicted points ahead of the pointer, drawn but not kept
    erasing: null, // working copy while erasing
    nextId: 1,
    // speech
    listening: false,
    pushToTalk: false,
    parts: [], // {kind:'text', text} | {kind:'mark', id}
    pendingMarks: [], // {id, offset} waiting for the next final result
    interim: '',
    finalizedUpTo: 0,
    recognition: null,
    previewOpen: false,
    keysOpen: false
  };
  const strokes = () => state.history[state.hi];

  // ---------- DOM ----------
  let host, shadow, rootEl, bgCanvas, inkCanvas, liveCanvas, tray, status, keysEl, toastEl, scrim;
  let bgCtx, inkCtx, liveCtx;
  let dpr = 1, W = 0, H = 0;
  let placedBadges = []; // badge spots for the committed strokes, reused while drawing
  const btn = {};

  function svgIcon(name) {
    return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
  }

  function build() {
    host = document.createElement('div');
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
    shadow = host.attachShadow({ mode: 'closed' });
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch {
      const style = document.createElement('style');
      style.textContent = CSS;
      shadow.appendChild(style);
    }

    rootEl = el('div', 'root');
    bgCanvas = el('canvas', 'layer');
    inkCanvas = el('canvas', 'layer');
    liveCanvas = el('canvas', 'layer');
    bgCtx = bgCanvas.getContext('2d', { alpha: false });
    inkCtx = inkCanvas.getContext('2d');
    // Low-latency layer for the stroke under the pointer.
    liveCtx = liveCanvas.getContext('2d', { desynchronized: true }) || liveCanvas.getContext('2d');
    rootEl.append(bgCanvas, inkCanvas, liveCanvas, el('div', 'frame'));

    tray = el('div', 'tray');
    tray.setAttribute('role', 'toolbar');
    tray.setAttribute('aria-label', 'D2C drawing tools');

    const markers = el('div', 'markers');
    COLORS.forEach((c, i) => {
      const b = el('button', 'marker');
      b.title = `${c.name} marker (${i + 1})`;
      b.setAttribute('aria-label', `${c.name} marker`);
      const body = el('span');
      body.style.background = c.value;
      b.append(body);
      b.addEventListener('click', () => setColor(c.value));
      btn['color-' + c.id] = b;
      markers.append(b);
    });
    tray.append(markers, el('div', 'sep'));

    for (const [tool, label, key] of TOOL_LIST) {
      btn[tool] = iconButton(tool, `${label} (${key})`, () => setTool(tool));
      tray.append(btn[tool]);
    }
    tray.append(el('div', 'sep'));

    btn.mic = iconButton('mic', 'Talk while you draw (hold Space, or M)', () => toggleMic());
    btn.mic.classList.add('mic');
    if (!speechSupported()) btn.mic.classList.add('hidden');
    btn.bg = iconButton('screen', 'Background (G)', cycleBackground);
    btn.bg.classList.add('opt');
    btn.keys = iconButton('keys', 'Shortcuts (?)', () => toggleKeys());
    btn.keys.classList.add('opt');
    // Leaving should never be a guess: the close button says its key.
    btn.cancel = iconButton('close', 'Close D2C (Esc)', close);
    btn.cancel.classList.add('cancel');
    btn.cancel.insertAdjacentHTML('beforeend', '<kbd>Esc</kbd>');
    btn.review = el('button', 'review');
    btn.review.innerHTML = 'Review <kbd>↵</kbd>';
    btn.review.title = 'Review and send (Return)';
    btn.review.addEventListener('click', openPreview);
    tray.append(btn.mic, btn.bg, btn.keys, btn.cancel, btn.review);

    status = el('div', 'status');
    status.setAttribute('aria-live', 'polite');
    toastEl = el('div', 'toast hidden');
    rootEl.append(status, tray, toastEl);
    shadow.append(rootEl);

    // Keep the page from seeing keys typed into our UI (e.g. the review box).
    for (const type of ['keydown', 'keyup', 'keypress', 'input', 'paste', 'copy', 'cut']) {
      host.addEventListener(type, (e) => e.stopPropagation());
    }

    liveCanvas.addEventListener('pointerdown', onPointerDown);
    liveCanvas.addEventListener('pointermove', onPointerMove);
    liveCanvas.addEventListener('pointerup', onPointerUp);
    liveCanvas.addEventListener('pointercancel', onPointerUp);
    rootEl.addEventListener('wheel', (e) => e.preventDefault(), { passive: false });
    rootEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  function iconButton(icon, title, onClick) {
    const b = el('button');
    b.innerHTML = svgIcon(icon);
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick);
    return b;
  }

  // ---------- open / close ----------
  async function open({ mode = 'screen', screenshot = null } = {}) {
    if (state.open) return;
    if (!host) build();
    state.mode = mode;
    state.screenshot = screenshot ? await bitmapFromDataUrl(screenshot) : null;
    state.bg = state.screenshot ? 'screen' : 'white';
    state.history = [[]];
    state.hi = 0;
    state.live = null;
    state.parts = [];
    state.pendingMarks = [];
    state.interim = '';
    state.previewOpen = false;
    state.open = true;
    document.documentElement.appendChild(host);
    if (document.activeElement && document.activeElement !== document.body) {
      try { document.activeElement.blur(); } catch {}
    }
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    for (const type of SHIELDED) window.addEventListener(type, shield, true);
    window.addEventListener('resize', onResize);
    onResize();
    syncTray();
    renderStatus();
    maybeShowKeysFirstTime();
  }

  function close() {
    if (!state.open) return;
    stopMic();
    state.open = false;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    for (const type of SHIELDED) window.removeEventListener(type, shield, true);
    window.removeEventListener('resize', onResize);
    closePreview();
    closeKeys();
    host.remove();
    state.screenshot?.close?.();
    state.screenshot = null;
  }

  async function bitmapFromDataUrl(dataUrl) {
    // Decode by hand: a data: URL in an <img> can be blocked by the page's CSP.
    const comma = dataUrl.indexOf(',');
    const mime = dataUrl.slice(5, dataUrl.indexOf(';'));
    const bin = atob(dataUrl.slice(comma + 1));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return createImageBitmap(new Blob([bytes], { type: mime || 'image/png' }));
  }

  function onResize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    for (const c of [bgCanvas, inkCanvas, liveCanvas]) {
      c.width = Math.round(W * dpr);
      c.height = Math.round(H * dpr);
    }
    renderBackground();
    renderCommitted();
    drawLive();
  }

  // ---------- tray ----------
  function setTool(tool) {
    state.tool = tool;
    syncTray();
  }
  function setColor(color) {
    state.color = color;
    if (state.tool === 'eraser') state.tool = 'pen';
    syncTray();
  }
  function cycleBackground() {
    const options = state.screenshot ? BACKGROUNDS : BACKGROUNDS.filter((b) => b !== 'screen');
    state.bg = options[(options.indexOf(state.bg) + 1) % options.length];
    renderBackground();
    syncTray();
    toast(`Background: ${BG_LABEL[state.bg]}`);
  }
  function syncTray() {
    for (const [t] of TOOL_LIST) btn[t].setAttribute('aria-pressed', String(state.tool === t));
    for (const c of COLORS) btn['color-' + c.id].setAttribute('aria-pressed', String(state.color === c.value && state.tool !== 'eraser'));
    btn.bg.innerHTML = svgIcon(state.bg);
    btn.bg.title = `Background: ${BG_LABEL[state.bg]} (G)`;
    btn.bg.setAttribute('aria-label', btn.bg.title);
    btn.keys.setAttribute('aria-pressed', String(state.keysOpen));
    btn.mic.classList.toggle('live', state.listening);
    btn.mic.setAttribute('aria-pressed', String(state.listening));
    liveCanvas.style.cursor = state.tool === 'eraser' ? 'cell' : 'crosshair';
  }

  // ---------- shortcut cheatsheet ----------
  const KEY_ROWS = [
    ['Pen', ['P']], ['Highlighter', ['H']], ['Arrow', ['A']], ['Box', ['B']], ['Eraser', ['E']],
    ['Marker colours', ['1', '–', '4']],
    ['Talk while drawing', ['Space']], ['Mic on / off', ['M']],
    ['Background', ['G']], ['Numbers on / off', ['N']],
    ['Undo', [MOD, 'Z']], ['Redo', ['⇧', MOD, 'Z']],
    ['Review', ['↵']], ['Send to Claude', [MOD, '↵']],
    ['Close', ['Esc']], ['This sheet', ['?']]
  ];

  function toggleKeys(force) {
    const want = force ?? !state.keysOpen;
    if (want === state.keysOpen) return;
    state.keysOpen = want;
    if (want) {
      keysEl = el('div', 'keys');
      keysEl.setAttribute('role', 'dialog');
      keysEl.setAttribute('aria-label', 'Keyboard shortcuts');
      const head = el('div', 'head');
      head.innerHTML = 'Shortcuts <span>? to close</span>';
      keysEl.append(head);
      for (const [label, keys] of KEY_ROWS) {
        const row = el('div', 'k');
        const name = el('span');
        name.textContent = label;
        const kbd = el('kbd');
        for (const k of keys) {
          const cap = el('i');
          cap.textContent = k;
          kbd.append(cap);
        }
        row.append(name, kbd);
        keysEl.append(row);
      }
      keysEl.addEventListener('pointerdown', (e) => e.stopPropagation());
      rootEl.append(keysEl);
      status.classList.add('hidden');
    } else {
      keysEl?.remove();
      keysEl = null;
      status.classList.remove('hidden');
    }
    syncTray();
  }
  function closeKeys() { toggleKeys(false); }

  function maybeShowKeysFirstTime() {
    if (!hasChrome || !chrome.storage?.local) return;
    chrome.storage.local.get('seenKeys').then((v) => {
      if (v?.seenKeys || !state.open) return;
      toggleKeys(true);
      chrome.storage.local.set({ seenKeys: true });
    }).catch(() => {});
  }

  // ---------- history ----------
  function commit(list) {
    state.history = state.history.slice(0, state.hi + 1);
    state.history.push(list);
    state.hi++;
    renderCommitted();
    renderStatus();
  }
  function undo() {
    if (state.hi > 0) {
      state.hi--;
      renderCommitted();
      renderStatus();
    }
  }
  function redo() {
    if (state.hi < state.history.length - 1) {
      state.hi++;
      renderCommitted();
      renderStatus();
    }
  }

  // ---------- pointer input ----------
  function pointFrom(e) {
    const p = e.pointerType === 'pen' ? e.pressure || 0.5 : 0.5;
    return { x: e.clientX, y: e.clientY, p };
  }

  function setInking(on) {
    rootEl.classList.toggle('inking', on);
  }

  function onPointerDown(e) {
    if (e.button !== 0 || state.previewOpen) return;
    if (state.keysOpen) closeKeys();
    liveCanvas.setPointerCapture(e.pointerId);
    setInking(true);
    if (state.tool === 'eraser') {
      state.erasing = strokes().slice();
      eraseAt(pointFrom(e));
      return;
    }
    const spec = TOOLS[state.tool];
    state.live = {
      id: state.nextId++,
      tool: state.tool,
      color: state.color,
      width: spec.width,
      alpha: spec.alpha,
      pen: e.pointerType === 'pen',
      points: [pointFrom(e)]
    };
    state.predicted = [];
    markSpeech(state.live.id);
    scheduleLive();
  }

  function onPointerMove(e) {
    if (state.erasing) {
      const events = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of events) eraseAt(pointFrom(ev));
      return;
    }
    if (!state.live) return;
    const s = state.live;
    if (s.tool === 'arrow' || s.tool === 'rect') {
      s.points[1] = pointFrom(e);
    } else {
      // Every sample the browser saw since the last event, not just the last one.
      const events = e.getCoalescedEvents?.() || [];
      for (const ev of events.length ? events : [e]) {
        const p = pointFrom(ev);
        const last = s.points[s.points.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) >= 1) s.points.push(p);
      }
      // Draw a little ahead of the pointer so the line doesn't trail it.
      state.predicted = s.alpha === 1 && !s.pen ? (e.getPredictedEvents?.() || []).slice(0, 2).map(pointFrom) : [];
    }
    scheduleLive();
  }

  function onPointerUp() {
    setInking(false);
    state.predicted = [];
    if (state.erasing) {
      const before = strokes();
      const after = state.erasing;
      state.erasing = null;
      if (after.length !== before.length) commit(after);
      else renderCommitted();
      return;
    }
    const s = state.live;
    if (!s) return;
    state.live = null;
    const shape = s.tool === 'arrow' || s.tool === 'rect';
    if (shape && (s.points.length < 2 || Math.hypot(s.points[1].x - s.points[0].x, s.points[1].y - s.points[0].y) < 6)) {
      unmarkSpeech(s.id);
      drawLive();
      return;
    }
    commit([...strokes(), s]);
    drawLive();
  }

  let eraseRaf = 0;
  function eraseAt(p) {
    const keep = state.erasing.filter((s) => !hitStroke(s, p));
    if (keep.length !== state.erasing.length) {
      state.erasing = keep;
      if (!eraseRaf) eraseRaf = requestAnimationFrame(() => {
        eraseRaf = 0;
        if (state.erasing) renderCommitted(state.erasing);
      });
    }
  }

  function hitStroke(s, p) {
    const tol = Math.max(10, s.width / 2 + 6);
    const pts = s.points;
    if (s.tool === 'rect') {
      const [a, b] = pts;
      const x0 = Math.min(a.x, b.x), x1 = Math.max(a.x, b.x);
      const y0 = Math.min(a.y, b.y), y1 = Math.max(a.y, b.y);
      const edges = [
        [{ x: x0, y: y0 }, { x: x1, y: y0 }],
        [{ x: x1, y: y0 }, { x: x1, y: y1 }],
        [{ x: x1, y: y1 }, { x: x0, y: y1 }],
        [{ x: x0, y: y1 }, { x: x0, y: y0 }]
      ];
      return edges.some(([u, v]) => distToSegment(p, u, v) <= tol);
    }
    if (pts.length === 1) return Math.hypot(p.x - pts[0].x, p.y - pts[0].y) <= tol;
    for (let i = 1; i < pts.length; i++) if (distToSegment(p, pts[i - 1], pts[i]) <= tol) return true;
    return false;
  }

  function distToSegment(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    let t = len2 ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
  }

  // ---------- rendering ----------
  // Three layers: background (changes on G), committed ink (changes on
  // commit/undo/erase), and the live stroke (redrawn once per frame at most).
  function renderBackground() {
    bgCtx.setTransform(1, 0, 0, 1, 0, 0);
    paintBackground(bgCtx, bgCanvas.width, bgCanvas.height, dpr, 0, 0);
  }

  // Paints the background into ctx. (ox, oy) is the CSS-pixel origin of the
  // area being painted, so the same code works for the crop on export.
  function paintBackground(ctx, pw, ph, scale, ox, oy) {
    if (state.bg === 'screen' && state.screenshot) {
      const sx = state.screenshot.width / W;
      const sy = state.screenshot.height / H;
      ctx.drawImage(state.screenshot, ox * sx, oy * sy, (pw / scale) * sx, (ph / scale) * sy, 0, 0, pw, ph);
      return;
    }
    ctx.fillStyle = '#FBFBF9';
    ctx.fillRect(0, 0, pw, ph);
    if (state.bg === 'grid' || state.bg === 'dots') {
      const step = 24;
      ctx.save();
      ctx.scale(scale, scale);
      ctx.translate(-ox, -oy);
      const x0 = Math.floor(ox / step) * step, y0 = Math.floor(oy / step) * step;
      const x1 = ox + pw / scale, y1 = oy + ph / scale;
      if (state.bg === 'grid') {
        ctx.strokeStyle = '#E4E5E1';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = x0; x <= x1; x += step) { ctx.moveTo(x + 0.5, y0); ctx.lineTo(x + 0.5, y1); }
        for (let y = y0; y <= y1; y += step) { ctx.moveTo(x0, y + 0.5); ctx.lineTo(x1, y + 0.5); }
        ctx.stroke();
      } else {
        ctx.fillStyle = '#C4C6C2';
        ctx.beginPath();
        for (let x = x0; x <= x1; x += step)
          for (let y = y0; y <= y1; y += step) { ctx.moveTo(x + 1.2, y); ctx.arc(x, y, 1.2, 0, Math.PI * 2); }
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function renderCommitted(list = strokes()) {
    inkCtx.setTransform(1, 0, 0, 1, 0, 0);
    inkCtx.clearRect(0, 0, inkCanvas.width, inkCanvas.height);
    inkCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    placedBadges = paintInk(inkCtx, list, W, H);
  }

  // Draws strokes and their badges; returns where the badges went.
  function paintInk(ctx, list, viewW, viewH) {
    for (const s of list) drawStroke(ctx, s);
    const placed = [];
    for (const s of list) placed.push(placeBadge(placed, s, viewW, viewH));
    if (state.numbers) list.forEach((s, i) => drawBadge(ctx, s, i + 1, placed[i]));
    return placed;
  }

  let liveRaf = 0;
  function scheduleLive() {
    if (!liveRaf) liveRaf = requestAnimationFrame(() => { liveRaf = 0; drawLive(); });
  }

  function drawLive() {
    liveCtx.setTransform(1, 0, 0, 1, 0, 0);
    liveCtx.clearRect(0, 0, liveCanvas.width, liveCanvas.height);
    const s = state.live;
    if (!s) return;
    liveCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (state.predicted.length) drawStroke(liveCtx, { ...s, points: s.points.concat(state.predicted) });
    else drawStroke(liveCtx, s);
    if (state.numbers) {
      const spot = placeBadge(placedBadges, s, W, H);
      drawBadge(liveCtx, s, strokes().length + 1, spot);
    }
  }

  function drawStroke(ctx, s) {
    const pts = s.points;
    ctx.save();
    ctx.globalAlpha = s.alpha;
    ctx.strokeStyle = s.color;
    ctx.fillStyle = s.color;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = s.width;

    if (s.tool === 'rect') {
      const [a, b] = pts;
      if (b) {
        ctx.beginPath();
        const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
        roundRect(ctx, x, y, Math.abs(b.x - a.x), Math.abs(b.y - a.y), 6);
        ctx.stroke();
      }
    } else if (s.tool === 'arrow') {
      const [a, b] = pts;
      if (b) {
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const head = Math.max(14, s.width * 4);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x - Math.cos(ang) * head * 0.6, b.y - Math.sin(ang) * head * 0.6);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(ang - 0.45), b.y - head * Math.sin(ang - 0.45));
        ctx.lineTo(b.x - head * Math.cos(ang + 0.45), b.y - head * Math.sin(ang + 0.45));
        ctx.closePath();
        ctx.fill();
      }
    } else if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, s.width / 2, 0, Math.PI * 2);
      ctx.fill();
    } else if (s.pen && s.tool === 'pen') {
      // Stylus: width follows pressure. Segments of similar width share one
      // path, so a long stroke costs a handful of draw calls, not hundreds.
      let w = -1;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        const nw = Math.round(s.width * (0.35 + pts[i].p * 1.3) * 2) / 2;
        if (nw !== w && w !== -1) {
          ctx.lineWidth = w;
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
        }
        w = nw;
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.lineWidth = w;
      ctx.stroke();
    } else {
      // One smoothed path, so highlighter overlaps don't darken.
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) / 2;
        const my = (pts[i].y + pts[i + 1].y) / 2;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
      ctx.stroke();
    }
    ctx.restore();
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function badgeAnchor(s) {
    const [a, b] = s.points;
    if (s.tool === 'rect' && b) return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
    return a;
  }

  // Places a badge near the start of its stroke. When two strokes start in
  // the same spot (a box redrawn from its corner), later badges step outward
  // so no number hides another.
  const BADGE_R = 11;
  function placeBadge(placed, s, viewW, viewH) {
    const gap = BADGE_R * 2 + 3;
    const cx = (x) => Math.max(BADGE_R + 2, Math.min(viewW - BADGE_R - 2, x));
    const cy = (y) => Math.max(BADGE_R + 2, Math.min(viewH - BADGE_R - 2, y));
    const a = badgeAnchor(s);
    const bx = a.x - 14, by = a.y - 14;
    for (let ring = 0; ring <= 5; ring++) {
      const steps = ring === 0 ? 1 : 8;
      for (let k = 0; k < steps; k++) {
        const ang = Math.PI + (k / steps) * Math.PI * 2;
        const x = cx(bx + Math.cos(ang) * ring * gap);
        const y = cy(by + Math.sin(ang) * ring * gap);
        if (placed.every((p) => Math.hypot(p.x - x, p.y - y) >= gap)) return { x, y };
      }
    }
    return { x: cx(bx), y: cy(by) };
  }
  function badgePositions(list, viewW, viewH) {
    const placed = [];
    for (const s of list) placed.push(placeBadge(placed, s, viewW, viewH));
    return placed;
  }

  // A round magnet: ink-coloured face, white number, soft shadow underneath.
  function drawBadge(ctx, s, n, pos) {
    const r = BADGE_R;
    const { x, y } = pos;
    const face = s.tool === 'highlighter' ? GRAPHITE : s.color;
    ctx.save();
    ctx.globalAlpha = 1;
    ctx.shadowColor = 'rgba(16,17,19,.32)';
    ctx.shadowBlur = 4;
    ctx.shadowOffsetY = 1.5;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = face;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    // Darker rim at the bottom, like the edge of a magnet.
    ctx.beginPath();
    ctx.arc(x, y, r - 0.75, 0.15 * Math.PI, 0.85 * Math.PI);
    ctx.strokeStyle = 'rgba(0,0,0,.2)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(n), x, y + 0.5);
    ctx.restore();
  }

  // ---------- speech ----------
  function speechSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function toggleMic() {
    if (state.listening) stopMic();
    else startMic();
  }

  function startMic() {
    if (state.listening || !speechSupported()) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = navigator.language || 'en-US';
    state.finalizedUpTo = 0;
    state.interim = '';
    rec.onresult = (e) => {
      if (state.recognition !== rec) return; // mic already stopped and flushed
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal && i >= state.finalizedUpTo) {
          addFinalText(r[0].transcript);
          state.finalizedUpTo = i + 1;
        } else if (!r.isFinal) {
          interim += r[0].transcript;
        }
      }
      state.interim = interim;
      renderStatus();
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
        toast('Microphone is blocked for this site. Allow it in the address bar, or type in the review step.', true);
        state.listening = false;
        syncTray();
        renderStatus();
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        toast('Speech error: ' + e.error, true);
      }
    };
    rec.onend = () => {
      if (state.listening && state.recognition === rec) {
        // Chrome ends sessions after a pause. Keep going while the user wants it.
        try { flushInterim(); state.finalizedUpTo = 0; rec.start(); } catch { state.listening = false; syncTray(); }
      }
    };
    state.recognition = rec;
    state.listening = true;
    try { rec.start(); } catch { state.listening = false; }
    syncTray();
    renderStatus();
  }

  function stopMic() {
    if (!state.recognition) return;
    const rec = state.recognition;
    state.listening = false;
    state.recognition = null;
    try { rec.stop(); } catch {}
    flushInterim();
    syncTray();
    renderStatus();
  }

  // Treat whatever is still interim as final (used when the mic stops).
  function flushInterim() {
    if (state.interim.trim()) addFinalText(state.interim);
    else if (state.pendingMarks.length) {
      for (const m of state.pendingMarks) state.parts.push({ kind: 'mark', id: m.id });
      state.pendingMarks = [];
    }
    state.interim = '';
  }

  // A stroke started: tie it to the words being spoken right now.
  function markSpeech(id) {
    if (!state.listening) return;
    if (state.interim.trim()) state.pendingMarks.push({ id, offset: state.interim.length });
    else state.parts.push({ kind: 'mark', id });
    renderStatus();
  }

  function unmarkSpeech(id) {
    state.parts = state.parts.filter((p) => !(p.kind === 'mark' && p.id === id));
    state.pendingMarks = state.pendingMarks.filter((m) => m.id !== id);
    renderStatus();
  }

  function addFinalText(text) {
    text = text.trim();
    if (!text) return;
    const marks = state.pendingMarks.slice().sort((a, b) => a.offset - b.offset);
    state.pendingMarks = [];
    let cursor = 0;
    for (const m of marks) {
      // Snap the mark to the end of the word being said, before any
      // punctuation, so it reads "the price [3]." not "the price. [3]".
      let at = Math.min(m.offset, text.length);
      while (at < text.length && /[\p{L}\p{N}'’-]/u.test(text[at])) at++;
      if (at > cursor) state.parts.push({ kind: 'text', text: text.slice(cursor, at) });
      state.parts.push({ kind: 'mark', id: m.id });
      cursor = at;
    }
    if (cursor < text.length) state.parts.push({ kind: 'text', text: text.slice(cursor) });
  }

  function strokeIndex() {
    const map = new Map();
    strokes().forEach((s, i) => map.set(s.id, { n: i + 1, s }));
    return map;
  }

  // Builds the transcript text, with [n] references to the numbered marks.
  function transcriptText() {
    const nums = strokeIndex();
    let out = '';
    for (const p of state.parts) {
      if (p.kind === 'text') {
        out += (out && !/\s$/.test(out) ? ' ' : '') + p.text.trim();
      } else if (nums.has(p.id) && state.numbers) {
        out += (out && !/\s$/.test(out) ? ' ' : '') + `[${nums.get(p.id).n}]`;
      }
    }
    return out.replace(/\s+([,.!?])/g, '$1').trim();
  }

  // The status line shows your words as they come in, and otherwise only
  // the next thing to do.
  function renderStatus() {
    if (!status) return;
    const nums = strokeIndex();
    const line = el('span');
    const hasWords = state.parts.some((p) => p.kind === 'text') || state.interim;
    if (state.listening) {
      line.append(el('span', 'dot'));
    }
    if (hasWords) {
      for (const p of state.parts) {
        if (p.kind === 'text') { const t = p.text.trim(); line.append(document.createTextNode((/^[,.!?;:]/.test(t) ? '' : ' ') + t)); }
        else if (nums.has(p.id) && state.numbers) {
          const { n, s } = nums.get(p.id);
          const ref = el('span', 'ref');
          ref.textContent = String(n);
          ref.style.background = s.tool === 'highlighter' ? GRAPHITE : s.color;
          line.append(document.createTextNode(' '), ref);
        }
      }
      if (state.interim) {
        const i = el('span', 'interim');
        i.textContent = ' ' + state.interim;
        line.append(i);
      }
    } else {
      const next = el('span', 'next');
      if (state.listening) next.innerHTML = 'Listening. Talk while you draw.';
      else if (!strokes().length) next.innerHTML = speechSupported()
        ? 'Hold <b>Space</b> to talk while you draw'
        : 'Draw, then press <b>↵</b> to review';
      else next.innerHTML = 'Press <b>↵</b> to review';
      line.append(next);
    }
    status.replaceChildren(line);
  }

  // ---------- keyboard ----------
  // Some pages listen for keys and focus on the whole document: keyboard
  // shortcuts that swallow letters, or focus traps that pull focus back into
  // their own dialog. Inside our shadow root every event looks like it came
  // from a plain <div> (the host), so those pages treat typing in the review
  // box as page shortcuts. Stop our events at the window, before the page
  // sees them. stopImmediatePropagation doesn't cancel the default action,
  // so the text still goes into the box.
  const SHIELDED = ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'focusin', 'focusout',
    'compositionstart', 'compositionupdate', 'compositionend'];
  function shield(e) {
    if (!state.open) return;
    const ours = e.composedPath().includes(host)
      || ((e.type === 'focusin' || e.type === 'focusout') && e.relatedTarget === host);
    if (ours) e.stopImmediatePropagation();
  }

  function onKeyDown(e) {
    if (!state.open) return;
    const mod = e.metaKey || e.ctrlKey;

    if (state.previewOpen) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); closePreview(); }
      else if (e.key === 'Enter' && mod) { e.preventDefault(); e.stopImmediatePropagation(); send(); }
      return; // let typing reach the transcript box
    }

    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat && e.code === 'Space') return;
    const k = e.key.toLowerCase();
    if (e.key === 'Escape') { if (state.keysOpen) closeKeys(); else close(); }
    else if (e.key === '?' || (e.key === '/' && e.shiftKey)) toggleKeys();
    else if (e.key === 'Enter') { closeKeys(); openPreview(); }
    else if (mod && k === 'z' && e.shiftKey) redo();
    else if (mod && k === 'z') undo();
    else if (mod && k === 'y') redo();
    else if (e.code === 'Space') { if (!state.listening) { state.pushToTalk = true; startMic(); } }
    else if (mod) return;
    else if (k === 'p') setTool('pen');
    else if (k === 'h') setTool('highlighter');
    else if (k === 'a') setTool('arrow');
    else if (k === 'b' || k === 'r') setTool('rect');
    else if (k === 'e') setTool('eraser');
    else if (k === 'g') cycleBackground();
    else if (k === 'm') toggleMic();
    else if (k === 'n') {
      state.numbers = !state.numbers;
      renderCommitted();
      renderStatus();
      toast(state.numbers ? 'Numbers on' : 'Numbers off');
    }
    else if (/^[1-4]$/.test(k)) setColor(COLORS[Number(k) - 1].value);
  }

  function onKeyUp(e) {
    if (!state.open || state.previewOpen) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Space' && state.pushToTalk) {
      state.pushToTalk = false;
      // Give the recognizer a moment to deliver the last words.
      setTimeout(stopMic, 350);
    }
  }

  // ---------- export ----------
  function drawingBounds() {
    const list = strokes();
    if (!list.length) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of list) {
      for (const p of s.points) {
        x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
      }
    }
    if (state.numbers) {
      for (const p of badgePositions(list, W, H)) {
        x0 = Math.min(x0, p.x - BADGE_R - 4); y0 = Math.min(y0, p.y - BADGE_R - 4);
        x1 = Math.max(x1, p.x + BADGE_R + 4); y1 = Math.max(y1, p.y + BADGE_R + 4);
      }
    }
    return { x0, y0, x1, y1 };
  }

  function exportCanvas(crop) {
    let ox = 0, oy = 0, cw = W, ch = H;
    const b = crop ? drawingBounds() : null;
    if (b) {
      ox = Math.max(0, b.x0 - CROP_PAD);
      oy = Math.max(0, b.y0 - CROP_PAD);
      let x1 = Math.min(W, b.x1 + CROP_PAD), y1 = Math.min(H, b.y1 + CROP_PAD);
      // Keep enough context around small marks.
      if (x1 - ox < 360) { const grow = (360 - (x1 - ox)) / 2; ox = Math.max(0, ox - grow); x1 = Math.min(W, x1 + grow); }
      if (y1 - oy < 240) { const grow = (240 - (y1 - oy)) / 2; oy = Math.max(0, oy - grow); y1 = Math.min(H, y1 + grow); }
      cw = x1 - ox; ch = y1 - oy;
    }
    let scale = dpr;
    if (cw * ch * scale * scale > MAX_PIXELS) scale = Math.sqrt(MAX_PIXELS / (cw * ch));
    if (Math.max(cw, ch) * scale > MAX_SIDE) scale = MAX_SIDE / Math.max(cw, ch);
    const out = document.createElement('canvas');
    out.width = Math.max(1, Math.round(cw * scale));
    out.height = Math.max(1, Math.round(ch * scale));
    const ctx = out.getContext('2d');
    paintBackground(ctx, out.width, out.height, scale, ox, oy);
    ctx.setTransform(scale, 0, 0, scale, -ox * scale, -oy * scale);
    paintInk(ctx, strokes(), W, H);
    return out;
  }

  // ---------- review sheet ----------
  let previewCanvasWrap, previewText, previewCrop, sendBtn;

  function openPreview() {
    if (state.previewOpen) return;
    stopMic();
    closeKeys();
    state.previewOpen = true;
    scrim = el('div', 'scrim');
    const sheet = el('div', 'sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'Review drawing');
    previewCanvasWrap = el('div', 'imgwrap');
    const side = el('div', 'side');
    const title = el('div', 'title');
    title.textContent = 'Review';
    const hint = el('div', 'hint');
    hint.textContent = state.numbers && strokes().length
      ? 'Each [n] points at the matching number in the drawing.'
      : 'This text goes in the message with the drawing.';
    previewText = document.createElement('textarea');
    previewText.placeholder = 'What should Claude do with this?';
    previewText.value = transcriptText();
    previewText.setAttribute('aria-label', 'Message to Claude');
    const cropLabel = el('label');
    previewCrop = document.createElement('input');
    previewCrop.type = 'checkbox';
    previewCrop.checked = strokes().length > 0;
    previewCrop.disabled = strokes().length === 0;
    previewCrop.addEventListener('change', refreshPreviewImage);
    cropLabel.append(previewCrop, document.createTextNode('Crop to the drawing'));
    const row = el('div', 'row');
    const back = el('button');
    back.textContent = 'Back';
    back.title = 'Keep drawing (Esc)';
    back.addEventListener('click', closePreview);
    const copy = el('button');
    copy.textContent = 'Copy image';
    copy.addEventListener('click', async () => {
      const ok = await copyImage(exportCanvas(previewCrop.checked));
      // Confirm on the button itself, where the eye already is.
      copy.textContent = ok ? 'Copied' : 'Copy failed';
      copy.classList.toggle('copied', ok);
      copy.classList.toggle('failed', !ok);
      toast(ok ? `Image copied. Paste it anywhere with ${MOD}V.` : "Couldn't copy the image. Try again, or use Send to Claude.", !ok);
      clearTimeout(copy._reset);
      copy._reset = setTimeout(() => {
        copy.textContent = 'Copy image';
        copy.classList.remove('copied', 'failed');
      }, 1800);
    });
    sendBtn = el('button', 'primary');
    sendBtn.innerHTML = `Send to Claude <kbd>${MOD}↵</kbd>`;
    sendBtn.addEventListener('click', send);
    if (!hasChrome) sendBtn.title = 'Extension APIs unavailable in this page';
    row.append(back, copy, sendBtn);
    side.append(title, hint, previewText, cropLabel, row);
    sheet.append(previewCanvasWrap, side);
    scrim.append(sheet);
    scrim.addEventListener('pointerdown', (e) => { if (e.target === scrim) closePreview(); });
    rootEl.append(scrim);
    tray.classList.add('hidden');
    status.classList.add('hidden');
    refreshPreviewImage();
    setTimeout(() => {
      previewText.focus();
      previewText.setSelectionRange(previewText.value.length, previewText.value.length);
    }, 0);
  }

  function refreshPreviewImage() {
    previewCanvasWrap.replaceChildren(exportCanvas(previewCrop.checked));
  }

  function closePreview() {
    if (!state.previewOpen) return;
    state.previewOpen = false;
    scrim?.remove();
    scrim = null;
    tray.classList.remove('hidden');
    status.classList.remove('hidden');
  }

  // Ask for the clipboard right away, inside the click, and hand it a promise
  // of the PNG. Waiting for the PNG first can outlast the click, or the tab
  // can lose focus meanwhile, and Chrome then refuses the write.
  async function copyImage(canvas) {
    const png = new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not make the PNG'))), 'image/png'));
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
      return true;
    } catch (err) {
      // Expected now and then (tab not focused, permission denied); the UI
      // already says so, so keep it out of the extension's error list.
      console.info(`[d2c] clipboard write failed: ${err?.name || 'Error'}: ${err?.message || err}`);
      return false;
    }
  }

  async function send() {
    const canvas = exportCanvas(previewCrop.checked);
    const text = previewText.value;
    sendBtn.textContent = 'Sending…';
    sendBtn.disabled = true;
    // Clipboard first, while we still have the click: the fallback if attach fails.
    await copyImage(canvas);
    const image = canvas.toDataURL('image/png');
    if (!hasChrome) {
      window.dispatchEvent(new CustomEvent('dtc:send', { detail: { image, text } }));
      close();
      return;
    }
    close();
    try {
      const res = await chrome.runtime.sendMessage({ type: 'dtc:send', image, text });
      if (!res?.ok) console.info('[d2c] attach result', JSON.stringify(res));
    } catch (err) {
      console.warn(`[d2c] send failed: ${err?.message || err}`);
      pageToast(`Couldn't reach Claude. The drawing is on your clipboard: press ${MOD}V in the message box.`);
    }
  }

  // ---------- toasts ----------
  let toastTimer = 0;
  function toast(message, isError) {
    toastEl.textContent = message;
    toastEl.classList.toggle('error', !!isError);
    toastEl.classList.remove('hidden');
    // Restart the entrance, and sit above the review sheet.
    toastEl.style.animation = 'none';
    void toastEl.offsetWidth;
    toastEl.style.animation = '';
    rootEl.append(toastEl);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), isError ? 5000 : 1800);
  }

  function pageToast(message) {
    const h = document.createElement('div');
    h.style.cssText = 'position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:2147483647;';
    const r = h.attachShadow({ mode: 'closed' });
    const b = document.createElement('div');
    b.textContent = message;
    b.style.cssText = 'font:500 13px/1.45 -apple-system,BlinkMacSystemFont,sans-serif;padding:9px 14px;border-radius:9px;background:#B42318;color:#fff;box-shadow:0 8px 24px rgba(16,17,19,.25);';
    r.append(b);
    document.documentElement.append(h);
    setTimeout(() => h.remove(), 6000);
  }

  // ---------- wiring ----------
  window.__drawToClaude = { open, close, _state: state, _transcript: transcriptText };

  if (hasChrome && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'dtc:open') open({ mode: msg.mode, screenshot: msg.screenshot });
    });
  }
})();
