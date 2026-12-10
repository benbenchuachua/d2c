// D2C (Draw to Claude): drawing overlay.
// Injected into the page on demand (and loaded by canvas.html). Everything
// lives in a closed shadow root so the page's CSS and scripts can't reach it.
(() => {
  // A page element with id="__drawToClaude" also shows up as a window
  // property (named access), so look for our own open() rather than any value.
  if (typeof window.__drawToClaude?.open === 'function') return;

  const hasChrome = typeof chrome !== 'undefined' && !!chrome.runtime?.id;
  // Speech on web pages runs in D2C's own hidden frame (mic.html), never in
  // this content script: SpeechRecognition here would make Chrome ask for, and
  // keep, the microphone permission for the site. D2C's own pages
  // (canvas.html) and the no-extension dev harness use it directly.
  const inExtensionPage = location.protocol === 'chrome-extension:';
  const useMicFrame = hasChrome && !inExtensionPage;
  // Same for the review sheet's message box (review.html): typed there, the
  // words stay out of reach of page scripts (R3-EXT-1/2, SEC-EXT-3).
  const useReviewFrame = useMicFrame;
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
  // The G button: the page itself, or a whiteboard (blank, grid or dots).
  const BG_LABEL = { screen: 'off', white: 'blank', grid: 'grid', dots: 'dots' };
  const MAX_PIXELS = 1_500_000;
  const MAX_SIDE = 2000;
  const CROP_PAD = 48;
  // Badge face for highlighter marks (part of the image Claude receives; unchanged).
  const BADGE_INK = '#2B2D31';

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

  // "Ledge": one graphite bar on the bottom edge, a quiet status pill above
  // it, and board-coloured sheets. Tokens are shared with the Mac app
  // (same numbers, px here, pt there). One spring, one ease, one exit.
  const SPRING = 'linear(0, 0.049, 0.161, 0.3, 0.441, 0.572, 0.684, 0.776, 0.849, 0.904, 0.943, 0.971, 0.989, 1.001, 1.007, 1.01, 1.011, 1.011, 1.009, 1.008, 1.006, 1.005, 1.004, 1.002, 1)';
  const EXIT_MS = 160;
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; }
    .root {
      --graphite: rgba(30, 31, 34, .96);
      --graphite-solid: #1E1F22;
      --tip: #111214;
      --on: #F4F4F2;
      --on-2: #A9ADB4;
      --icon: #C9CCD1;
      --edge: inset 0 0 0 1px rgba(255, 255, 255, .07), inset 0 1px 0 rgba(255, 255, 255, .06);
      --float: 0 0 0 1px rgba(16, 17, 19, .10), 0 2px 4px rgba(16, 17, 19, .10), 0 12px 32px rgba(16, 17, 19, .22);
      --lift: 0 0 0 1px rgba(16, 17, 19, .08), 0 24px 64px rgba(16, 17, 19, .32);
      --board: #FBFBF9;
      --paper: #FFFFFF;
      --pane: #EEEEEA;
      --ink: #1C2024;
      --muted: #6B6E75;
      --hair: #E2E2DE;
      --accent: #C2531F;
      --accent-hover: #AD4818;
      --accent-press: #9C4115;
      --brand: #D9622B;
      --ok: #23845A;
      --err: #B42318;
      --spring: ${SPRING};
      --ease: cubic-bezier(.16, 1, .3, 1);
      --tray-bottom: 20px;
      --tray-h: 52px;
      --above-tray: calc(var(--tray-bottom) + var(--tray-h) + 10px);
      position: fixed; inset: 0;
      font: 400 13px/1.4 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      color: var(--ink); cursor: crosshair;
      user-select: none; -webkit-user-select: none; -webkit-font-smoothing: antialiased;
      transition: opacity ${EXIT_MS}ms ease-in;
    }
    .root.leaving { opacity: 0; pointer-events: none; }
    canvas.layer { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; }
    .frame { position: absolute; inset: 0; pointer-events: none; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .55), inset 0 0 0 3px rgba(30, 31, 34, .4); }

    /* Graphite surfaces: near-opaque, so they hold over any page. */
    .tray, .keys, .toast, .tip { background: var(--graphite); -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4); }
    .tip { background: var(--tip); }

    @keyframes fadeIn { from { opacity: 0; } }
    @keyframes fadeOut { to { opacity: 0; } }
    @keyframes rise16 { from { transform: translateY(16px); } }
    @keyframes rise8 { from { transform: translateY(8px); } }
    @keyframes sheetIn { from { transform: translateY(8px) scale(.98); } }
    @keyframes sheetOut { to { opacity: 0; transform: translateY(4px) scale(.99); } }

    /* The tray: every control lives on one bar at the bottom. */
    .tray {
      position: absolute; left: 0; right: 0; bottom: var(--tray-bottom); margin: 0 auto;
      width: max-content; max-width: calc(100vw - 16px); height: var(--tray-h); padding: 8px;
      display: flex; align-items: center; gap: 2px;
      border-radius: 18px; box-shadow: var(--edge), var(--float);
      color: var(--icon); cursor: default; white-space: nowrap;
      transition: opacity 200ms var(--ease), transform 550ms var(--spring);
      animation: rise16 550ms var(--spring) backwards, fadeIn 200ms var(--ease) backwards;
    }
    .inking .tray { opacity: .16; transform: translateY(12px); pointer-events: none; transition: opacity 160ms ease-out, transform 160ms ease-out; }
    /* No backdrop blur while ink is going down: it is recomputed every frame
       under the stroke. Solid fills look the same at these opacities. */
    .inking .tray, .inking .toast { background: var(--graphite-solid); -webkit-backdrop-filter: none; backdrop-filter: none; }
    .inking .toast.error { background: var(--err); }
    .inking .status { background: var(--board); -webkit-backdrop-filter: none; backdrop-filter: none; }
    .inking .tip { -webkit-backdrop-filter: none; backdrop-filter: none; }
    .sep { width: 1px; height: 20px; background: rgba(255, 255, 255, .10); margin: 0 6px; flex: none; }

    button { all: unset; box-sizing: border-box; display: inline-flex; align-items: center; justify-content: center; gap: 6px; height: 36px; min-width: 36px; padding: 0 10px; border-radius: 10px; font: inherit; font-weight: 500; color: inherit; cursor: pointer; transition: background-color 200ms var(--ease), color 200ms var(--ease), box-shadow 200ms var(--ease), opacity 200ms var(--ease); }
    .tray button.icon { width: 36px; padding: 0; }
    .tray button:hover { background: rgba(255, 255, 255, .08); color: var(--on); }
    .tray button:active { background: rgba(255, 255, 255, .18); }
    .tray button[aria-pressed="true"] { background: rgba(255, 255, 255, .13); color: var(--on); }
    .tray button:focus-visible { outline: 2px solid var(--on); outline-offset: -2px; }
    svg.i { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none; }

    /* Markers keep the pen shape so they never read as number badges.
       The chosen one lifts out of its slot and gets a dot under it. */
    .markers { display: flex; align-items: stretch; gap: 2px; height: 36px; padding: 0 2px; }
    .tray button.marker { display: block; position: relative; width: 24px; min-width: 24px; padding: 0; border-radius: 8px; }
    .tray button.marker:hover, .tray button.marker:active, .tray button.marker[aria-pressed="true"] { background: transparent; }
    .marker .body { position: absolute; left: 5px; bottom: 4px; width: 14px; height: 28px; border-radius: 4px 4px 3px 3px; box-shadow: inset 0 -6px 0 rgba(0, 0, 0, .2), inset 0 1px 0 rgba(255, 255, 255, .2); transform: translateY(3px); filter: brightness(.9); transition: transform 550ms var(--spring), filter 200ms var(--ease); }
    .marker.black .body { box-shadow: inset 0 -6px 0 rgba(0, 0, 0, .2), inset 0 1px 0 rgba(255, 255, 255, .2), 0 0 0 1px rgba(255, 255, 255, .18); }
    .marker:hover .body { transform: translateY(0); filter: brightness(1); }
    .marker[aria-pressed="true"] .body { transform: translateY(-6px); filter: none; }
    .marker::after { content: ""; position: absolute; left: 10px; bottom: -3px; width: 4px; height: 4px; border-radius: 50%; background: var(--on); opacity: 0; transform: scale(.4); transition: opacity 200ms var(--ease), transform 550ms var(--spring); }
    .marker[aria-pressed="true"]::after { opacity: 1; transform: none; }

    .tray button.mic.live { background: var(--accent); color: #fff; }
    .tray button.mic.live:hover { background: var(--accent-hover); }
    .tray button.mic.live:active { background: var(--accent-press); }
    .tray button.cancel { padding: 0 7px 0 9px; gap: 5px; }
    .tray button.review { margin-left: 6px; padding: 0 14px; background: var(--accent); color: #fff; font-weight: 600; }
    .tray button.review:hover { background: var(--accent-hover); color: #fff; }
    .tray button.review:active { background: var(--accent-press); }
    .review kbd { font: inherit; opacity: .75; }

    /* Keycaps: the same chip in the tray, the sheet and tooltips. */
    .cap { display: inline-flex; align-items: center; justify-content: center; min-width: 22px; height: 22px; padding: 0 6px; border-radius: 5px; background: rgba(255, 255, 255, .10); box-shadow: inset 0 -1px 0 rgba(0, 0, 0, .4); font: 600 11.5px/1 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: var(--on); font-style: normal; }

    /* Tooltips: custom, so they carry the key and never cover the ink. */
    .tip { position: absolute; left: 0; bottom: var(--above-tray); z-index: 3; display: flex; align-items: center; gap: 8px; padding: 5px 8px; border-radius: 7px; color: var(--on); font-size: 12px; font-weight: 500; line-height: 1.4; white-space: nowrap; pointer-events: none; box-shadow: 0 0 0 1px rgba(16, 17, 19, .10), 0 4px 12px rgba(16, 17, 19, .22); opacity: 0; transform: translateY(2px); transition: opacity 140ms var(--ease), transform 140ms var(--ease); }
    .tip.show { opacity: 1; transform: none; }
    .tip kbd { display: inline-flex; gap: 3px; font: inherit; }
    .tip .cap { min-width: 18px; height: 18px; padding: 0 5px; border-radius: 4px; background: rgba(255, 255, 255, .08); box-shadow: none; color: var(--on-2); }

    /* Status pill: one line, only the next step, or your words as they come. */
    .status {
      position: absolute; left: 0; right: 0; bottom: var(--above-tray); margin: 0 auto;
      width: max-content; max-width: min(720px, calc(100vw - 32px)); height: 32px; padding: 0 14px 0 12px;
      display: flex; align-items: center; gap: 8px;
      border-radius: 999px; background: rgba(251, 251, 249, .96); -webkit-backdrop-filter: blur(16px) saturate(1.4); backdrop-filter: blur(16px) saturate(1.4);
      box-shadow: var(--float); color: var(--ink); pointer-events: none;
      transition: opacity 200ms var(--ease);
      animation: rise8 550ms var(--spring) 40ms backwards, fadeIn 200ms var(--ease) 40ms backwards;
    }
    .inking .status { opacity: .55; transition: opacity 160ms ease-out; }
    .status.covered { opacity: 0; }
    .status .lead { display: flex; align-items: center; gap: 6px; flex: none; }
    .status .dot { width: 6px; height: 6px; border-radius: 50%; background: #B8BAB5; transition: background-color 200ms var(--ease); }
    .status.live .dot { background: var(--brand); }
    .status .bars { display: none; align-items: center; gap: 2px; height: 14px; }
    .status.live .bars { display: flex; }
    .status .bars i { width: 3px; height: 4px; border-radius: 1.5px; background: var(--accent); transition: height 200ms var(--ease); }
    .status.sound .bars i { animation: level 720ms ease-in-out infinite alternate; }
    .status.sound .bars i:nth-child(2) { animation-duration: 540ms; animation-delay: -260ms; }
    .status.sound .bars i:nth-child(3) { animation-duration: 860ms; animation-delay: -120ms; }
    .status.sound .bars i:nth-child(4) { animation-duration: 620ms; animation-delay: -400ms; }
    @keyframes level { 0% { height: 4px; } 35% { height: 14px; } 60% { height: 7px; } 100% { height: 11px; } }
    .status .line { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; direction: rtl; }
    .status .line > span { direction: ltr; unicode-bidi: isolate; }
    .status .next, .status .interim { color: var(--muted); }
    .status .next b { color: var(--ink); font-weight: 600; }
    /* Spoken words are drawn as generated content, not text nodes, so a page
       script's window.find() can't match them (it skips generated content). */
    .status [data-t]::before { content: attr(data-t); }
    .ref { display: inline-block; width: 20px; height: 20px; margin: 0 2px; border-radius: 50%; color: #fff; font-weight: 600; font-size: 11px; line-height: 20px; text-align: center; vertical-align: -1px; font-variant-numeric: tabular-nums; box-shadow: inset 0 -2px 0 rgba(0, 0, 0, .18); }

    /* Shortcut sheet, docked above the tray. */
    .keys {
      position: absolute; left: 0; right: 0; bottom: var(--above-tray); margin: 0 auto; z-index: 2;
      width: min(560px, calc(100vw - 32px)); padding: 18px 20px 16px;
      display: grid; grid-template-columns: 1fr 1fr; column-gap: 28px;
      border-radius: 18px; box-shadow: var(--edge), var(--lift); color: var(--on); cursor: default;
      transform-origin: 50% 100%;
      animation: sheetIn 550ms var(--spring) backwards, fadeIn 200ms var(--ease) backwards;
    }
    .keys.out { animation: sheetOut ${EXIT_MS}ms ease-in forwards; }
    .keys .head { grid-column: 1 / -1; display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 6px; font-weight: 600; }
    .keys .head span { color: var(--on-2); font-weight: 400; }
    .keys .k { display: flex; justify-content: space-between; align-items: center; gap: 12px; height: 30px; border-top: 1px solid rgba(255, 255, 255, .06); }
    .keys kbd { display: inline-flex; gap: 3px; font: inherit; }

    /* Toasts sit above the status pill. */
    .toast {
      position: absolute; left: 0; right: 0; bottom: calc(var(--above-tray) + 42px); margin: 0 auto; z-index: 4;
      width: max-content; max-width: min(560px, calc(100vw - 32px)); min-height: 32px; padding: 6px 14px;
      display: flex; align-items: center; gap: 8px;
      border-radius: 16px; box-shadow: var(--edge), var(--float); color: var(--on); font-weight: 500; line-height: 20px; white-space: normal; pointer-events: none;
      animation: rise8 550ms var(--spring) backwards, fadeIn 200ms var(--ease) backwards;
    }
    .toast.success::before { content: ""; width: 6px; height: 6px; border-radius: 50%; background: var(--ok); box-shadow: 0 0 0 1px rgba(255, 255, 255, .12); flex: none; }
    .toast.error { background: var(--err); -webkit-backdrop-filter: none; backdrop-filter: none; color: #fff; box-shadow: var(--float); }
    .toast.out { animation: fadeOut ${EXIT_MS}ms ease-in forwards; }

    /* Review sheet. */
    .scrim { position: absolute; inset: 0; z-index: 3; display: flex; align-items: center; justify-content: center; padding: 24px; background: rgba(22, 23, 25, .42); cursor: default; animation: fadeIn 200ms var(--ease) backwards; }
    .scrim.out { animation: fadeOut ${EXIT_MS}ms ease-in forwards; }
    .scrim.out .sheet { animation: sheetOut ${EXIT_MS}ms ease-in forwards; }
    .sheet { width: min(1040px, 100%); max-height: 100%; display: grid; grid-template-columns: minmax(0, 1fr) 380px; overflow: hidden; background: var(--board); border-radius: 18px; box-shadow: var(--lift); animation: sheetIn 550ms var(--spring) backwards, fadeIn 200ms var(--ease) backwards; }
    .sheet .imgwrap { display: flex; align-items: center; justify-content: center; min-height: 260px; padding: 28px; background: var(--pane); }
    .sheet .imgwrap canvas { display: block; max-width: 100%; max-height: 66vh; border-radius: 8px; background: #fff; box-shadow: 0 0 0 1px var(--hair), 0 2px 8px rgba(16, 17, 19, .08); }
    .sheet .side { display: flex; flex-direction: column; gap: 14px; min-height: 0; padding: 22px 22px 20px; }
    .sheet .intro { display: flex; flex-direction: column; gap: 4px; }
    .sheet .title { font-size: 15px; font-weight: 600; line-height: 1.3; }
    .sheet .hint { color: var(--muted); }
    .sheet textarea { all: unset; box-sizing: border-box; flex: 1; min-height: 160px; padding: 12px 14px; background: var(--paper); border: 1px solid var(--hair); border-radius: 12px; font: inherit; line-height: 1.55; color: var(--ink); white-space: pre-wrap; overflow: auto; overscroll-behavior: contain; cursor: text; user-select: text; -webkit-user-select: text; caret-color: var(--accent); transition: border-color 200ms var(--ease), box-shadow 200ms var(--ease); }
    .sheet textarea::placeholder { color: var(--muted); }
    .sheet textarea::selection { background: rgba(194, 83, 31, .18); }
    .sheet textarea:focus { border-color: var(--accent); box-shadow: 0 0 0 3px rgba(194, 83, 31, .22); }
    .sheet textarea::-webkit-scrollbar { width: 10px; }
    .sheet textarea::-webkit-scrollbar-thumb { background: #D3D4D0; border: 3px solid var(--paper); border-radius: 6px; }
    /* On web pages the message box is D2C's own frame (review.html), drawn to
       match the textarea above. This box shows until the frame is in; the
       frame reaches 3px past it so its focus ring fits. */
    .sheet .msg { position: relative; flex: 1; min-height: 160px; background: var(--paper); border: 1px solid var(--hair); border-radius: 12px; }
    /* Read-only words (a page that kept D2C's frame out): generated content,
       so page scripts can't search, select or edit them. */
    .sheet .msg.ro { padding: 12px 14px; line-height: 1.55; color: var(--ink); white-space: pre-wrap; overflow-wrap: break-word; overflow: auto; overscroll-behavior: contain; cursor: default; }
    .sheet .msg.ro [data-t]::before { content: attr(data-t); }
    .sheet:focus { outline: none; }
    .sheet .msg iframe { position: absolute; left: -4px; top: -4px; width: calc(100% + 8px); height: calc(100% + 8px); border: 0; background: transparent; color-scheme: light; }
    .sheet label { display: flex; align-items: center; gap: 8px; width: max-content; color: var(--ink); cursor: pointer; }
    .sheet label:has(input:disabled) { color: var(--muted); cursor: default; }
    .sheet input[type="checkbox"] { -webkit-appearance: none; appearance: none; display: grid; place-content: center; width: 16px; height: 16px; margin: 0; border: 1px solid #B9BBB6; border-radius: 4px; background: var(--paper); cursor: inherit; transition: background-color 200ms var(--ease), border-color 200ms var(--ease); }
    .sheet input[type="checkbox"]::after { content: ""; width: 8px; height: 4px; border-left: 2px solid #fff; border-bottom: 2px solid #fff; transform: translateY(-1px) rotate(-45deg); opacity: 0; }
    .sheet input[type="checkbox"]:checked { background: var(--ink); border-color: var(--ink); }
    .sheet input[type="checkbox"]:checked::after { opacity: 1; }
    .sheet input[type="checkbox"]:disabled { opacity: .5; }
    .sheet input[type="checkbox"]:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .sheet .row { display: flex; gap: 8px; justify-content: flex-end; flex-wrap: wrap; }
    .sheet button { padding: 0 14px; background: var(--paper); border: 1px solid var(--hair); color: var(--ink); }
    .sheet button:hover { background: #F4F4F1; }
    .sheet button:active { background: #ECECE8; }
    .sheet button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
    .sheet button.primary { border-color: transparent; background: var(--accent); color: #fff; font-weight: 600; }
    .sheet button.primary:hover { background: var(--accent-hover); }
    .sheet button.primary:active { background: var(--accent-press); }
    .sheet button.primary:disabled { opacity: .7; cursor: default; }
    .sheet button.primary kbd { font: inherit; opacity: .75; }
    .sheet button.copied { border-color: transparent; background: var(--ok); color: #fff; }
    .sheet button.failed { border-color: transparent; background: var(--err); color: #fff; }

    @media (max-width: 760px) {
      .sheet { grid-template-columns: 1fr; overflow: auto; }
      .sheet .imgwrap { min-height: 180px; padding: 20px; }
      .tray .opt { display: none; }
    }
    @media (max-width: 560px) {
      .tray { padding: 8px 6px; }
      .tray .sep { margin: 0 3px; }
      .tray button { min-width: 32px; padding: 0 8px; }
      .tray button.icon { width: 32px; }
      .tray button.marker { width: 20px; min-width: 20px; }
      .marker .body { left: 3px; }
      .marker::after { left: 8px; }
      .tray button.cancel { width: 32px; padding: 0; }
      .tray button.cancel kbd, .tray button.review kbd { display: none; }
      .keys { grid-template-columns: 1fr; }
    }
    @media (prefers-reduced-transparency: reduce) {
      .tray, .keys, .toast { background: var(--graphite-solid); -webkit-backdrop-filter: none; backdrop-filter: none; }
      .status { background: var(--board); -webkit-backdrop-filter: none; backdrop-filter: none; }
    }
    /* Reduced motion: no movement, fades only, 120ms at most. */
    @media (prefers-reduced-motion: reduce) {
      .root, .root * { transition-duration: 120ms !important; transition-property: opacity, background-color, color, border-color, box-shadow, filter !important; }
      .tray, .status, .keys, .toast, .sheet, .scrim { animation: fadeIn 120ms ease-out backwards !important; }
      .keys.out, .toast.out, .scrim.out, .scrim.out .sheet { animation: fadeOut 120ms ease-in forwards !important; }
      .inking .tray, .tip { transform: none; }
      .status.live .bars i { height: 8px; animation: none !important; }
    }
    .hidden { display: none !important; }
    .micframe { position: absolute; left: 0; top: 0; width: 0; height: 0; border: 0; opacity: 0; pointer-events: none; }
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
    keysOpen: false,
    sound: false // the recognizer hears sound (drives the level bars)
  };
  const strokes = () => state.history[state.hi];

  // ---------- DOM ----------
  let host, shadow, rootEl, bgCanvas, inkCanvas, liveCanvas, tray, status, statusLine, keysEl, toastEl, scrim, tipEl;
  let bgCtx, inkCtx, liveCtx;
  let dpr = 1, W = 0, H = 0;
  let placedBadges = []; // badge spots for the committed strokes, reused while drawing
  let removeTimer = 0;
  let hostWatch = null; // MutationObserver that keeps the host visible and notices removal
  let hostCss = ''; // the host's inline style as we last set it
  const btn = {};
  // Only real input from the person drives the overlay. Events a page script
  // makes (dispatchEvent, el.click()) have isTrusted false.
  const trusted = (fn) => (e) => { if (e.isTrusted) fn(e); };
  const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const exitMs = () => (reducedMotion() ? 120 : EXIT_MS);

  function svgIcon(name) {
    return `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
  }

  function capsHTML(keys) {
    return keys.map((k) => `<i class="cap">${k}</i>`).join('');
  }

  // The page's CSS can't beat inline !important, so it can't hide the overlay
  // or make it click-through. The top layer (popover) also puts it above the
  // page's own fixed, fullscreen and popover content.
  const HOST_CSS = 'all:initial;position:fixed;inset:0;z-index:2147483647;display:block;width:auto;height:auto;'
    + 'max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;overflow:visible;'
    + 'opacity:1;visibility:visible;transform:none;filter:none;clip-path:none;mask:none;';
  function applyHostStyle() {
    const css = HOST_CSS + `pointer-events:${state.open ? 'auto' : 'none'};`;
    host.style.cssText = css.split(';').filter(Boolean).map((d) => d + ' !important').join(';') + ';';
    host.removeAttribute('inert');
    host.removeAttribute('hidden');
    hostCss = host.style.cssText;
  }
  function showOnTop() {
    if (!host.showPopover || !host.isConnected) return;
    if (host.getAttribute('popover') !== 'manual') host.setAttribute('popover', 'manual');
    try { if (!host.matches(':popover-open')) host.showPopover(); } catch {}
  }
  // Watches for the page tampering with the host while the overlay is open.
  function onHostMutation(records) {
    if (!state.open) return;
    if (!host.isConnected) { close(); return; }
    // Moving the host reloads our frames. Once is a page re-ordering its
    // DOM; again during one review is tampering (R4-EXT-1): stop loading
    // the review frame and show the words read-only.
    if (state.previewOpen && records?.some((r) => [...r.removedNodes].includes(host)) && ++reviewMoves >= 2) reviewTampered();
    if (host.style.cssText !== hostCss || host.hasAttribute('inert') || host.hasAttribute('hidden')) applyHostStyle();
    showOnTop();
  }
  function watchHost(on) {
    if (!on) { hostWatch?.disconnect(); return; }
    hostWatch ||= new MutationObserver(onHostMutation);
    hostWatch.observe(host, { attributes: true });
    hostWatch.observe(document, { childList: true });
    if (document.documentElement) hostWatch.observe(document.documentElement, { childList: true });
  }

  function build() {
    host = document.createElement('div');
    applyHostStyle();
    host.addEventListener('toggle', (e) => { if (state.open && e.newState === 'closed') queueMicrotask(showOnTop); });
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
      const b = el('button', 'marker ' + c.id);
      setTip(b, `${c.name} marker`, [String(i + 1)]);
      const body = el('span', 'body');
      body.style.background = c.value;
      b.append(body);
      b.addEventListener('click', trusted(() => setColor(c.value)));
      btn['color-' + c.id] = b;
      markers.append(b);
    });
    tray.append(markers, el('div', 'sep'));

    for (const [tool, label, key] of TOOL_LIST) {
      btn[tool] = iconButton(tool, label, [key], () => setTool(tool));
      tray.append(btn[tool]);
    }
    tray.append(el('div', 'sep'));

    btn.mic = iconButton('mic', 'Talk', ['Space'], () => toggleMic());
    btn.mic.classList.add('mic');
    btn.mic.setAttribute('aria-label', 'Talk while you draw (hold Space, or M)');
    if (!speechSupported()) btn.mic.classList.add('hidden');
    btn.bg = iconButton('screen', 'Whiteboard', ['G'], cycleBackground);
    btn.bg.classList.add('opt');
    btn.keys = iconButton('keys', 'Shortcuts', ['?'], () => toggleKeys());
    btn.keys.classList.add('opt');
    // Leaving should never be a guess: the close button says its key.
    btn.cancel = iconButton('close', 'Close D2C', ['Esc'], close);
    btn.cancel.classList.remove('icon');
    btn.cancel.classList.add('cancel');
    btn.cancel.insertAdjacentHTML('beforeend', '<kbd class="cap">Esc</kbd>');
    btn.review = el('button', 'review');
    btn.review.innerHTML = 'Review <kbd>↵</kbd>';
    setTip(btn.review, 'Review and send', ['↵']);
    btn.review.addEventListener('click', trusted(openPreview));
    tray.append(btn.mic, btn.bg, btn.keys, btn.cancel, btn.review);

    // Status pill: a leading dot (and level bars while listening), then one line.
    status = el('div', 'status');
    status.setAttribute('aria-live', 'polite');
    const lead = el('span', 'lead');
    lead.setAttribute('aria-hidden', 'true');
    const bars = el('span', 'bars');
    for (let i = 0; i < 4; i++) bars.append(el('i'));
    lead.append(el('span', 'dot'), bars);
    statusLine = el('span', 'line');
    status.append(lead, statusLine);

    toastEl = el('div', 'toast hidden');
    toastEl.setAttribute('role', 'status');
    tipEl = el('div', 'tip');
    tipEl.setAttribute('aria-hidden', 'true');
    rootEl.append(status, tray, tipEl, toastEl);
    shadow.append(rootEl);

    // Tooltips: first one after a short hover, then instant while moving along the tray.
    tray.addEventListener('pointerover', (e) => {
      const b = e.target.closest?.('button[data-tip]');
      if (b) tipWant(b);
    });
    tray.addEventListener('pointerout', (e) => {
      const b = e.target.closest?.('button[data-tip]');
      if (b && !b.contains(e.relatedTarget)) tipHide();
    });
    tray.addEventListener('pointerdown', trusted(() => tipHide(true)));
    tray.addEventListener('focusin', (e) => {
      const b = e.target.closest?.('button[data-tip]');
      if (b && b.matches(':focus-visible')) tipShow(b);
    });
    tray.addEventListener('focusout', () => tipHide());

    // Keep the page from seeing keys typed into our UI (e.g. the review box).
    for (const type of ['keydown', 'keyup', 'keypress', 'input', 'paste', 'copy', 'cut']) {
      host.addEventListener(type, (e) => e.stopPropagation());
    }

    liveCanvas.addEventListener('pointerdown', trusted(onPointerDown));
    liveCanvas.addEventListener('pointermove', trusted(onPointerMove));
    liveCanvas.addEventListener('pointerup', trusted(onPointerUp));
    liveCanvas.addEventListener('pointercancel', trusted(onPointerUp));
    rootEl.addEventListener('wheel', (e) => { if (!msgBox || !e.composedPath().includes(msgBox)) e.preventDefault(); }, { passive: false });
    rootEl.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  function el(tag, cls) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    return e;
  }

  // Label and keys for the custom tooltip; the accessible name says both.
  function setTip(b, label, keys) {
    b.dataset.tip = label;
    b.dataset.keys = keys.join(' ');
    b.setAttribute('aria-label', `${label} (${keys.join(' ')})`);
  }

  function iconButton(icon, label, keys, onClick) {
    const b = el('button', 'icon');
    b.innerHTML = svgIcon(icon);
    setTip(b, label, keys);
    b.addEventListener('click', trusted(onClick));
    return b;
  }

  // ---------- tooltips ----------
  const TIP_DELAY = 600, TIP_WARM = 300;
  let tipTimer = 0, tipClosedAt = 0, tipFor = null;
  function tipWant(b) {
    if (rootEl.classList.contains('inking')) return;
    clearTimeout(tipTimer);
    if (tipFor && tipEl.classList.contains('show')) return tipShow(b);
    const warm = performance.now() - tipClosedAt < TIP_WARM;
    if (warm) tipShow(b);
    else tipTimer = setTimeout(() => tipShow(b), TIP_DELAY);
  }
  function tipShow(b) {
    clearTimeout(tipTimer);
    if (!state.open || rootEl.classList.contains('inking') || tray.classList.contains('hidden')) return;
    tipFor = b;
    const keys = (b.dataset.keys || '').split(' ').filter(Boolean);
    tipEl.innerHTML = '';
    tipEl.append(document.createTextNode(b.dataset.tip));
    if (keys.length) {
      const kbd = el('kbd');
      kbd.innerHTML = capsHTML(keys);
      tipEl.append(kbd);
    }
    // Centre on the button, kept inside the window.
    const r = b.getBoundingClientRect();
    const w = tipEl.offsetWidth;
    const x = Math.max(8, Math.min(W - w - 8, r.left + r.width / 2 - w / 2));
    tipEl.style.left = `${Math.round(x)}px`;
    tipEl.classList.add('show');
    // The pill sits at the same height: step it aside while a tooltip covers it.
    const s = status.getBoundingClientRect();
    status.classList.toggle('covered', x < s.right && x + w > s.left);
  }
  function tipHide(now) {
    clearTimeout(tipTimer);
    if (tipFor && tipEl.classList.contains('show')) tipClosedAt = now ? 0 : performance.now();
    tipFor = null;
    tipEl?.classList.remove('show');
    status?.classList.remove('covered');
  }

  // ---------- open / close ----------
  async function open({ mode = 'screen', screenshot = null } = {}) {
    if (state.open) return;
    if (!host) build();
    clearTimeout(removeTimer);
    rootEl.classList.remove('leaving');
    state.mode = mode;
    state.screenshot = screenshot ? await bitmapFromDataUrl(screenshot) : null;
    state.bg = state.screenshot ? 'screen' : 'white';
    state.history = [[]];
    state.hi = 0;
    state.live = null;
    state.parts = [];
    state.pendingMarks = [];
    state.interim = '';
    state.sound = false;
    state.previewOpen = false;
    state.open = true;
    micGrantAsked = false;
    applyHostStyle();
    if (host.parentNode !== document.documentElement) document.documentElement.appendChild(host);
    showOnTop();
    watchHost(true);
    // Remember where the user was typing, so closing puts the cursor back.
    prevFocus = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    if (prevFocus) {
      try { prevFocus.blur(); } catch {}
    }
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    for (const type of SHIELDED) window.addEventListener(type, shield, true);
    window.addEventListener('resize', onResize);
    onResize();
    syncTray();
    renderStatus();
    maybeShowKeysFirstTime();
    // Load the mic frame once the overlay has painted, so holding Space can
    // start listening at once.
    if (useMicFrame && speechSupported()) setTimeout(() => { if (state.open) ensureMicFrame(); }, 120);
  }

  let prevFocus = null;
  function restoreFocus() {
    const el = prevFocus;
    prevFocus = null;
    if (!el || !el.isConnected) return;
    const now = document.activeElement;
    if (now && now !== document.body && now !== host) return; // the page moved focus itself
    try { el.focus({ preventScroll: true }); } catch {}
  }

  function close() {
    if (!state.open) return;
    stopMic();
    removeMicFrame();
    watchHost(false);
    state.open = false;
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    for (const type of SHIELDED) window.removeEventListener(type, shield, true);
    window.removeEventListener('resize', onResize);
    restoreFocus();
    tipHide(true);
    closePreview();
    closeKeys();
    // Fade out, then leave the page. The page gets its clicks back at once.
    applyHostStyle();
    rootEl.classList.add('leaving');
    clearTimeout(removeTimer);
    removeTimer = setTimeout(() => {
      host.remove();
      rootEl.classList.remove('leaving');
      release();
    }, exitMs());
    state.screenshot?.close?.();
    state.screenshot = null;
  }

  // After the exit fade: give back the canvas memory (three full-screen
  // backing stores) and drop the drawing, words and review image.
  function release() {
    for (const c of [bgCanvas, inkCanvas, liveCanvas]) { c.width = 0; c.height = 0; }
    state.history = [[]];
    state.hi = 0;
    state.live = null;
    state.erasing = null;
    state.predicted = [];
    state.parts = [];
    state.pendingMarks = [];
    state.interim = '';
    placedBadges = [];
    previewCanvasWrap = previewText = previewCrop = sendBtn = msgBox = sheetEl = null;
  }

  function base64Bytes(b64) {
    if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  async function bitmapFromDataUrl(dataUrl) {
    // Decode by hand: a data: URL in an <img> can be blocked by the page's CSP.
    const comma = dataUrl.indexOf(',');
    const mime = dataUrl.slice(5, dataUrl.indexOf(';'));
    return createImageBitmap(new Blob([base64Bytes(dataUrl.slice(comma + 1))], { type: mime || 'image/png' }));
  }

  function onResize() {
    dpr = window.devicePixelRatio || 1;
    W = window.innerWidth;
    H = window.innerHeight;
    // Resizing a canvas reallocates (and clears) it: only when the size changed.
    const cw = Math.round(W * dpr), ch = Math.round(H * dpr);
    for (const c of [bgCanvas, inkCanvas, liveCanvas]) {
      if (c.width !== cw) c.width = cw;
      if (c.height !== ch) c.height = ch;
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
    toast(`Whiteboard: ${BG_LABEL[state.bg]}`);
  }
  function syncTray() {
    for (const [t] of TOOL_LIST) btn[t].setAttribute('aria-pressed', String(state.tool === t));
    for (const c of COLORS) btn['color-' + c.id].setAttribute('aria-pressed', String(state.color === c.value && state.tool !== 'eraser'));
    btn.bg.innerHTML = svgIcon(state.bg);
    setTip(btn.bg, `Whiteboard: ${BG_LABEL[state.bg]}`, ['G']);
    if (tipFor === btn.bg) tipShow(btn.bg);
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
    ['Whiteboard', ['G']], ['Numbers on / off', ['N']],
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
          const cap = el('i', 'cap');
          cap.textContent = k;
          kbd.append(cap);
        }
        row.append(name, kbd);
        keysEl.append(row);
      }
      keysEl.addEventListener('pointerdown', (e) => e.stopPropagation());
      tipHide(true);
      rootEl.append(keysEl);
      status.classList.add('hidden');
    } else {
      leave(keysEl);
      keysEl = null;
      status.classList.remove('hidden');
    }
    syncTray();
  }
  function closeKeys() { toggleKeys(false); }

  // Plays the exit on a sheet, then removes it.
  function leave(node) {
    if (!node) return;
    node.classList.add('out');
    node.style.pointerEvents = 'none';
    setTimeout(() => node.remove(), exitMs());
  }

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
    if (on) tipHide(true);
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
        ctx.fillStyle = '#D6D7D3';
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
    const face = s.tool === 'highlighter' ? BADGE_INK : s.color;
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

  // ---- mic frame (web pages) ----
  // mic.html is web-accessible only through a per-session random URL
  // (use_dynamic_url), lives in our closed shadow root, and reports back over
  // an extension port that only D2C's own frame can open. Page scripts can't
  // see the frame, read it, or talk to this script through it.
  let micFrame = null, micPort = null, micNonce = '', micRec = null, micQueue = [], micWait = 0, micGrantAsked = false;
  // Frame load checks: a frame Chrome refuses (the page's COEP, say) still
  // fires load, as an error page, but never says hello.
  let micLoadTimer = 0, micFrameTries = 0, micFrameDead = false;
  const MIC_HELLO_MS = 800;

  function ensureMicFrame() {
    if (micFrame || micFrameDead || !shadow) return;
    try {
      micNonce = crypto.randomUUID();
      const f = el('iframe', 'micframe');
      // Second try only: a credentialless frame also loads on pages that
      // require CORP/COEP of everything they embed. Same D2C origin, same
      // permission; it just gets no cookies or storage, which mic.js never uses.
      if (micFrameTries++ > 0) f.credentialless = true;
      // The frame's URL uses a per-session id, but it runs at D2C's real
      // origin, so name that origin: the default ('src') would not match.
      f.allow = `microphone chrome-extension://${chrome.runtime.id}`;
      f.tabIndex = -1;
      f.setAttribute('aria-hidden', 'true');
      f.addEventListener('load', () => {
        if (micFrame !== f) return;
        clearTimeout(micLoadTimer);
        micLoadTimer = setTimeout(() => { if (micFrame === f && !micPort) micFrameFailed(); }, MIC_HELLO_MS);
      });
      micFrame = f;
      f.src = chrome.runtime.getURL('mic.html') + '#' + micNonce;
      shadow.append(f);
    } catch {
      // Extension reloaded under us: chrome.runtime is gone.
      micFrame = null;
      micFrameDead = true;
      micFail();
    }
  }

  // The frame loaded but never said hello: try once more (credentialless),
  // then give up for this session so a waiting start fails at once.
  function micFrameFailed() {
    micFrame?.remove();
    micFrame = null;
    micNonce = '';
    if (micFrameTries < 2) { ensureMicFrame(); return; }
    micFrameDead = true;
    if (micWait) micFail();
  }

  function micFail() {
    clearTimeout(micWait);
    micWait = 0;
    micQueue = [];
    micEmit({ type: 'error', error: 'frame' });
    micEmit({ type: 'end' });
  }

  function removeMicFrame() {
    clearTimeout(micWait);
    clearTimeout(micLoadTimer);
    micWait = 0;
    const port = micPort;
    micPort = null;
    try { port?.disconnect(); } catch {}
    micFrame?.remove();
    micFrame = null;
    micNonce = '';
    micQueue = [];
    micRec = null;
    micFrameTries = 0;
    micFrameDead = false;
  }

  function micSend(msg) {
    if (micPort) {
      try { micPort.postMessage(msg); return; } catch { micPort = null; }
    }
    if (micFrameDead) {
      if (msg.type === 'start') setTimeout(() => { if (micFrameDead) micFail(); }, 0);
      return;
    }
    micQueue.push(msg);
    ensureMicFrame();
    if (msg.type === 'start' && !micWait) {
      // Last resort if the frame never even loads.
      micWait = setTimeout(() => { micWait = 0; if (!micPort) micFail(); }, 5000);
    }
  }

  // Hands a frame message to the current recognizer, shaped like the
  // SpeechRecognition events startMic() already handles.
  function micEmit(m) {
    const r = micRec;
    if (!r || !m) return;
    if (m.type === 'result') {
      const { resultIndex, length, items } = m;
      if (!Number.isInteger(resultIndex) || !Number.isInteger(length) || !Array.isArray(items) || resultIndex < 0 || length > 10000 || resultIndex + items.length !== length) return;
      const results = new Array(length);
      items.forEach(([t, fin], k) => { results[resultIndex + k] = Object.assign([{ transcript: String(t) }], { isFinal: !!fin }); });
      r.onresult?.({ resultIndex, results });
    } else if (m.type === 'sound') {
      (m.on ? r.onsoundstart : r.onsoundend)?.();
    } else if (m.type === 'error') {
      r.onerror?.({ error: String(m.error), perm: m.perm });
    } else if (m.type === 'end') {
      r.onend?.();
    }
  }

  // Stands in for SpeechRecognition on web pages; the real one runs in the frame.
  class FrameRecognizer {
    constructor() { this.continuous = true; this.interimResults = true; this.lang = ''; }
    start() { micRec = this; micSend({ type: 'start', lang: this.lang }); }
    stop() { if (micRec === this) micSend({ type: 'stop' }); }
    abort() { if (micRec === this) micSend({ type: 'abort' }); }
  }

  // A port from one of D2C's own frames: D2C's real origin, the page we
  // loaded, and the one-off nonce we put in its URL (the page never sees it).
  function isOurFrame(sender, path, nonce) {
    if (!nonce || sender?.id !== chrome.runtime.id) return false;
    try {
      const u = new URL(sender.url);
      return u.origin === `chrome-extension://${chrome.runtime.id}` && u.pathname === path && u.hash === '#' + nonce;
    } catch { return false; }
  }

  function onMicConnect(port) {
    if (!micFrame || !micNonce || !isOurFrame(port.sender, '/mic.html', micNonce)) { port.disconnect(); return; }
    const hello = (m) => {
      port.onMessage.removeListener(hello);
      if (m?.type !== 'hello' || m.nonce !== micNonce || !micFrame) { port.disconnect(); return; }
      // A reloaded frame (the page moved our host) replaces the old port.
      if (micPort && micPort !== port) { try { micPort.disconnect(); } catch {} }
      micPort = port;
      clearTimeout(micWait);
      micWait = 0;
      port.onMessage.addListener((msg) => { if (micPort === port) micEmit(msg); });
      const queued = micQueue;
      micQueue = [];
      for (const msg of queued) port.postMessage(msg);
    };
    port.onMessage.addListener(hello);
    port.onDisconnect.addListener(() => {
      if (micPort !== port) return;
      micPort = null;
      // The frame went away mid-session (reloaded): end this run; startMic's
      // onend starts again if the person still wants to talk.
      micEmit({ type: 'end' });
    });
  }

  function createRecognizer() {
    if (useMicFrame) return new FrameRecognizer();
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    return new SR();
  }

  // Why listening couldn't start, and what to do about it.
  function micBlocked(e) {
    if (e.error === 'policy' || (useMicFrame && e.error === 'not-allowed' && e.perm === 'granted')) {
      toast('This page blocks the microphone. Type in the review step instead.', 'error');
    } else if (e.error === 'frame') {
      toast("Couldn't start the microphone on this page.", 'error');
    } else if (e.error === 'unsupported') {
      toast("Speech isn't available in this browser. Type in the review step instead.", 'error');
    } else if (useMicFrame && e.error === 'not-allowed') {
      // D2C has no microphone permission yet (or it was turned off): a
      // D2C page in its own tab asks once, with a prompt that names D2C.
      toast(e.perm === 'denied'
        ? 'Microphone is blocked for D2C. The tab that opens shows how to turn it on.'
        : 'D2C needs the microphone. Allow it in the tab that opens.', e.perm === 'denied' ? 'error' : undefined);
      if (!micGrantAsked) {
        micGrantAsked = true;
        chrome.runtime.sendMessage({ type: 'dtc:mic-setup' }).catch(() => {});
      }
    } else if (inExtensionPage) {
      toast('Microphone is blocked for D2C. Allow it in the address bar, or type in the review step.', 'error');
    } else {
      toast('Microphone is blocked for this site. Allow it in the address bar, or type in the review step.', 'error');
    }
  }

  function startMic() {
    if (state.listening || !speechSupported()) return;
    const rec = createRecognizer();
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
    // Level bars move only while the recognizer hears sound. These events come
    // with speech recognition itself: no extra permission, no audio stream.
    rec.onsoundstart = () => { if (state.recognition === rec) setSound(true); };
    rec.onsoundend = () => { if (state.recognition === rec) setSound(false); };
    rec.onerror = (e) => {
      if (state.recognition !== rec) return;
      if (['not-allowed', 'service-not-allowed', 'policy', 'frame', 'unsupported'].includes(e.error)) {
        micBlocked(e);
        state.listening = false;
        state.sound = false;
        syncTray();
        renderStatus();
      } else if (e.error !== 'no-speech' && e.error !== 'aborted') {
        toast('Speech error: ' + e.error, 'error');
      }
    };
    rec.onend = () => {
      if (state.listening && state.recognition === rec) {
        // Chrome ends sessions after a pause. Keep going while the user wants it.
        setSound(false);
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
    state.sound = false;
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

  function setSound(on) {
    state.sound = on;
    status?.classList.toggle('sound', state.listening && on);
  }

  // The status line shows your words as they come in, and otherwise only
  // the next thing to do.
  function renderStatus() {
    if (!status) return;
    status.classList.toggle('live', state.listening);
    status.classList.toggle('sound', state.listening && state.sound);
    const nums = strokeIndex();
    const line = el('span');
    const hasWords = state.parts.some((p) => p.kind === 'text') || state.interim;
    // Words go in data-t and show through ::before (R3-EXT-1): no text nodes.
    const words = (cls, text) => { const w = el('span', cls); w.dataset.t = text; return w; };
    if (hasWords) {
      for (const p of state.parts) {
        if (p.kind === 'text') { const t = p.text.trim(); line.append(words('', (/^[,.!?;:]/.test(t) ? '' : ' ') + t)); }
        else if (nums.has(p.id) && state.numbers) {
          const { n, s } = nums.get(p.id);
          const ref = words('ref', String(n));
          ref.style.background = s.tool === 'highlighter' ? BADGE_INK : s.color;
          line.append(document.createTextNode(' '), ref);
        }
      }
      if (state.interim) line.append(words('interim', ' ' + state.interim));
    } else {
      const next = el('span', 'next');
      if (state.listening) next.innerHTML = 'Listening. Talk while you draw.';
      else if (!strokes().length) next.innerHTML = speechSupported()
        ? 'Hold <b>Space</b> to talk while you draw'
        : 'Draw, then press <b>↵</b> to review';
      else next.innerHTML = 'Press <b>↵</b> to review';
      line.append(next);
    }
    statusLine.replaceChildren(line);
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
    // Keys a page script synthesizes can't start the mic, send, undo or close.
    if (!state.open || !e.isTrusted) return;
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
    if (!state.open || state.previewOpen || !e.isTrusted) return;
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
  // previewText: the in-overlay textarea (D2C's own pages and the dev
  // harness only). msgBox: what sits in the sheet (textarea, frame box, or
  // read-only words).
  let previewCanvasWrap, previewText, previewCrop, sendBtn, msgBox, sheetEl;

  // ---- review frame (web pages) ----
  // The message box is review.html in our closed shadow root, loaded and
  // checked like the mic frame. The words go in over the port, edits come
  // back over it, and send() asks the frame for the final text. Nothing the
  // page can post or type ever becomes that text.
  let reviewFrame = null, reviewPort = null, reviewNonce = '', reviewTimer = 0, reviewTries = 0;
  let reviewMoves = 0; // host moves during this review (see onHostMutation)
  let reviewLast = ''; // the words as the frame last reported them
  const reviewAsks = new Map();
  let reviewAskId = 0;
  const REVIEW_LOAD_MS = 3000; // the frame never even loads
  const REVIEW_ASK_MS = 400;

  function mountReviewFrame() {
    if (!state.previewOpen || !msgBox || previewText || reviewFrame) return;
    try {
      reviewNonce = crypto.randomUUID();
      const f = el('iframe');
      // Second try only: credentialless loads on COEP require-corp pages too.
      if (reviewTries++ > 0) f.credentialless = true;
      f.title = 'Message to Claude';
      f.addEventListener('load', () => {
        if (reviewFrame !== f || reviewPort) return;
        clearTimeout(reviewTimer);
        reviewTimer = setTimeout(() => { if (reviewFrame === f && !reviewPort) reviewFrameFailed(); }, MIC_HELLO_MS);
      });
      reviewFrame = f;
      f.src = chrome.runtime.getURL('review.html') + '#' + reviewNonce;
      msgBox.append(f);
      clearTimeout(reviewTimer);
      reviewTimer = setTimeout(() => { if (reviewFrame === f && !reviewPort) reviewFrameFailed(); }, REVIEW_LOAD_MS);
    } catch {
      // Extension reloaded under us: chrome.runtime is gone.
      dropReviewFrame();
      useReadOnlyBox();
    }
  }

  // Not sticky: the next review tries the frame again.
  function reviewFrameFailed() {
    dropReviewFrame();
    if (reviewTries < 2) { mountReviewFrame(); return; }
    useReadOnlyBox();
  }

  function reviewTampered() {
    if (!state.previewOpen || !msgBox || previewText || msgBox.classList.contains('ro')) return;
    dropReviewFrame();
    useReadOnlyBox();
  }

  // Fallback when D2C's frame can't load (or the page keeps knocking it out):
  // the words read-only, as generated content, never an editable box the page
  // could search or change. Send and Copy image still work; send() uses the
  // words as they are.
  function useReadOnlyBox() {
    if (!state.previewOpen || !msgBox || previewText || msgBox.classList.contains('ro')) return;
    const box = el('div', 'msg ro');
    box.setAttribute('role', 'textbox');
    box.setAttribute('aria-readonly', 'true');
    box.setAttribute('aria-label', 'Message to Claude');
    const words = el('span');
    words.dataset.t = reviewLast;
    box.append(words);
    const note = el('div', 'hint');
    note.textContent = "Editing isn't available on this page. Edit the text in Claude after sending.";
    msgBox.replaceWith(box, note);
    msgBox = box;
    // Keep keys on the sheet (shielded from the page), not on the page.
    try { sheetEl?.focus({ preventScroll: true }); } catch {}
  }

  // While the review frame is in, focus belongs in it: a page calling
  // window.focus() (R4-EXT-2), or a click on the sheet's background, sends it
  // back. Our own controls (Back, Copy image, crop, Send) keep theirs.
  // Only the window's own focus event: it means focus just left the frame
  // for this document. (Element focus events, ours included, are ignored, so
  // the refocus below can't loop.)
  function onReviewWindowFocus(e) {
    if (e.target !== window) return;
    setTimeout(() => {
      if (!state.previewOpen || !reviewFrame || !reviewPort) return;
      const a = shadow.activeElement;
      if (a && a !== reviewFrame && sheetEl?.contains(a) && a.matches('button, input')) return;
      try { sheetEl?.focus({ preventScroll: true }); reviewFrame.focus(); } catch {}
      try { reviewPort.postMessage({ type: 'focus' }); } catch {}
    }, 0);
  }

  // keep: leave the element in the sheet while it fades out (it is inert and
  // cut off from us already).
  function dropReviewFrame(keep) {
    clearTimeout(reviewTimer);
    const port = reviewPort;
    reviewPort = null;
    try { port?.disconnect(); } catch {}
    if (keep && reviewFrame) reviewFrame.inert = true;
    else reviewFrame?.remove();
    reviewFrame = null;
    reviewNonce = '';
    for (const done of [...reviewAsks.values()]) done();
  }

  function onReviewConnect(port) {
    if (!reviewFrame || !isOurFrame(port.sender, '/review.html', reviewNonce)) { port.disconnect(); return; }
    const hello = (m) => {
      port.onMessage.removeListener(hello);
      if (m?.type !== 'hello' || m.nonce !== reviewNonce || !reviewFrame || !state.previewOpen) { port.disconnect(); return; }
      // A reloaded frame (the page moved our host) replaces the old port.
      if (reviewPort && reviewPort !== port) { try { reviewPort.disconnect(); } catch {} }
      reviewPort = port;
      clearTimeout(reviewTimer);
      port.onMessage.addListener((msg) => { if (reviewPort === port) onReviewMessage(msg); });
      port.postMessage({ type: 'init', text: reviewLast });
      try { reviewFrame.focus(); } catch {}
    };
    port.onMessage.addListener(hello);
    port.onDisconnect.addListener(() => {
      if (reviewPort !== port) return;
      reviewPort = null;
      for (const done of [...reviewAsks.values()]) done();
    });
  }

  function onReviewMessage(m) {
    if (!state.previewOpen || !m) return;
    if ((m.type === 'text' || m.type === 'value') && typeof m.text === 'string') {
      reviewLast = m.text;
      if (m.type === 'value') reviewAsks.get(m.id)?.();
    } else if (m.type === 'key') {
      // Keys typed in the frame never reach this page: it passes these on.
      if (m.key === 'send') send();
      else if (m.key === 'back') closePreview();
    }
  }

  // The words to send: from the textarea, or asked of the frame (falling back
  // to what it last reported if it doesn't answer in time).
  function reviewText() {
    if (previewText) return Promise.resolve(previewText.value);
    if (!reviewPort) return Promise.resolve(reviewLast);
    return new Promise((resolve) => {
      const id = ++reviewAskId;
      const done = () => { clearTimeout(timer); reviewAsks.delete(id); resolve(reviewLast); };
      const timer = setTimeout(done, REVIEW_ASK_MS);
      reviewAsks.set(id, done);
      try { reviewPort.postMessage({ type: 'get', id }); } catch { done(); }
    });
  }

  function reviewTextarea(text) {
    const t = document.createElement('textarea');
    t.placeholder = 'What should Claude do with this?';
    t.value = text;
    t.setAttribute('aria-label', 'Message to Claude');
    return t;
  }

  function focusEnd(t) {
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  }

  function openPreview() {
    if (state.previewOpen) return;
    stopMic();
    closeKeys();
    tipHide(true);
    state.previewOpen = true;
    scrim = el('div', 'scrim');
    const sheet = el('div', 'sheet');
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-label', 'Review drawing');
    previewCanvasWrap = el('div', 'imgwrap');
    const side = el('div', 'side');
    const intro = el('div', 'intro');
    const title = el('div', 'title');
    title.textContent = 'Review';
    const hint = el('div', 'hint');
    hint.textContent = state.numbers && strokes().length
      ? 'Each [n] points at the matching number in the drawing.'
      : 'This text goes in the message with the drawing.';
    reviewLast = transcriptText();
    reviewTries = 0;
    reviewMoves = 0;
    sheetEl = sheet;
    sheet.tabIndex = -1;
    if (useReviewFrame) {
      msgBox = el('div', 'msg');
      previewText = null;
    } else {
      msgBox = previewText = reviewTextarea(reviewLast);
    }
    intro.append(title, hint);
    const cropLabel = el('label', 'crop');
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
    back.addEventListener('click', trusted(closePreview));
    const copy = el('button');
    copy.textContent = 'Copy image';
    copy.addEventListener('click', trusted(async () => {
      const ok = await copyImage(pngOf(reviewCanvas()));
      // Confirm on the button itself, where the eye already is.
      copy.textContent = ok ? 'Copied' : 'Copy failed';
      copy.classList.toggle('copied', ok);
      copy.classList.toggle('failed', !ok);
      toast(ok ? `Image copied. Paste it anywhere with ${MOD}V.` : "Couldn't copy the image. Try again, or use Send to Claude.", ok ? 'success' : 'error');
      clearTimeout(copy._reset);
      copy._reset = setTimeout(() => {
        copy.textContent = 'Copy image';
        copy.classList.remove('copied', 'failed');
      }, 1800);
    }));
    sendBtn = el('button', 'primary');
    sendBtn.innerHTML = `Send to Claude <kbd>${isMac ? '⌘↵' : 'Ctrl+↵'}</kbd>`;
    sendBtn.addEventListener('click', trusted(send));
    if (!hasChrome) sendBtn.title = 'Extension APIs unavailable in this page';
    row.append(back, copy, sendBtn);
    side.append(intro, msgBox, cropLabel, row);
    sheet.append(previewCanvasWrap, side);
    scrim.append(sheet);
    scrim.addEventListener('pointerdown', trusted((e) => { if (e.target === scrim) closePreview(); }));
    rootEl.append(scrim);
    tray.classList.add('hidden');
    status.classList.add('hidden');
    refreshPreviewImage();
    if (previewText) {
      const box = previewText;
      setTimeout(() => { if (previewText === box) focusEnd(box); }, 0);
    } else {
      window.addEventListener('focus', onReviewWindowFocus, true);
      mountReviewFrame(); // focuses itself once it is in
    }
  }

  function refreshPreviewImage() {
    previewCanvasWrap.replaceChildren(exportCanvas(previewCrop.checked));
  }

  function closePreview() {
    if (!state.previewOpen) return;
    state.previewOpen = false;
    const frameHadFocus = !!reviewFrame && shadow.activeElement === reviewFrame;
    window.removeEventListener('focus', onReviewWindowFocus, true);
    dropReviewFrame(true);
    msgBox = previewText = sheetEl = null;
    reviewLast = '';
    // Keys typed in the frame went to its document: bring them back here.
    if (frameHadFocus) try { window.focus(); } catch {}
    leave(scrim);
    scrim = null;
    tray.classList.remove('hidden');
    status.classList.remove('hidden');
  }

  // The image as shown in the review sheet (already rendered for the current
  // crop setting); rendered fresh only if it isn't there.
  function reviewCanvas() {
    const c = previewCanvasWrap?.firstElementChild;
    return c?.tagName === 'CANVAS' ? c : exportCanvas(previewCrop.checked);
  }

  // One PNG encode, off the main thread.
  function pngOf(canvas) {
    return new Promise((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('could not make the PNG'))), 'image/png'));
  }

  function dataUrlOf(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error('could not read the PNG'));
      r.readAsDataURL(blob);
    });
  }

  // Ask for the clipboard right away, inside the click, and hand it a promise
  // of the PNG. Waiting for the PNG first can outlast the click, or the tab
  // can lose focus meanwhile, and Chrome then refuses the write.
  async function copyImage(png) {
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
    if (!state.previewOpen || sendBtn.disabled) return;
    const png = pngOf(reviewCanvas());
    const asked = reviewText();
    sendBtn.textContent = 'Sending…';
    sendBtn.disabled = true;
    // The clipboard is left alone: the claude.ai tab copies the drawing only
    // if attaching fails there.
    const text = await asked;
    let image;
    try {
      image = await dataUrlOf(await png);
    } catch (err) {
      console.info(`[d2c] could not encode the drawing: ${err?.message || err}`);
      close();
      pageToast("Couldn't make the image. Try again, or use Copy image.");
      return;
    }
    if (!hasChrome) {
      window.dispatchEvent(new CustomEvent('dtc:send', { detail: { image, text } }));
      close();
      return;
    }
    close();
    let res = null;
    try {
      res = await chrome.runtime.sendMessage({ type: 'dtc:send', image, text });
      if (!res?.ok) console.info('[d2c] attach result', JSON.stringify(res));
    } catch (err) {
      console.warn(`[d2c] send failed: ${err?.message || err}`);
    }
    // Claude was never reached (the claude.ai tab copies on its own failures).
    if (!res?.ok && !('copied' in (res || {}))) {
      pageToast(await copyImage(png)
        ? `Couldn't reach Claude. The drawing is on your clipboard: press ${MOD}V in the message box.`
        : "Couldn't reach Claude or copy the drawing. Draw it again and use Copy image.");
    }
  }

  // ---------- toasts ----------
  let toastTimer = 0, toastOutTimer = 0;
  // kind: 'success' (green dot), 'error' (red fill), or nothing for plain news.
  function toast(message, kind) {
    toastEl.textContent = message;
    toastEl.classList.toggle('error', kind === 'error');
    toastEl.classList.toggle('success', kind === 'success');
    toastEl.classList.remove('hidden', 'out');
    // Restart the entrance, and sit above the review sheet.
    toastEl.style.animation = 'none';
    void toastEl.offsetWidth;
    toastEl.style.animation = '';
    rootEl.append(toastEl);
    clearTimeout(toastTimer);
    clearTimeout(toastOutTimer);
    toastTimer = setTimeout(() => {
      toastEl.classList.add('out');
      toastOutTimer = setTimeout(() => toastEl.classList.add('hidden'), exitMs());
    }, kind === 'error' ? 5000 : 1800);
  }

  function pageToast(message) {
    const h = document.createElement('div');
    h.style.cssText = 'position:fixed;left:50%;bottom:40px;transform:translateX(-50%);z-index:2147483647;';
    const r = h.attachShadow({ mode: 'closed' });
    const b = document.createElement('div');
    b.textContent = message;
    b.style.cssText = 'box-sizing:border-box;max-width:min(560px,calc(100vw - 32px));min-height:32px;padding:6px 14px;'
      + 'font:500 13px/20px system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;border-radius:16px;'
      + 'background:#B42318;color:#fff;box-shadow:0 0 0 1px rgba(16,17,19,.10),0 2px 4px rgba(16,17,19,.10),0 12px 32px rgba(16,17,19,.22);';
    r.append(b);
    document.documentElement.append(h);
    setTimeout(() => h.remove(), 6000);
  }

  // ---------- wiring ----------
  // Lives in the content script's isolated world: page scripts can't see it.
  // _state and _transcript are test hooks.
  window.__drawToClaude = { open, close, _state: state, _transcript: transcriptText };

  if (hasChrome && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((msg, sender) => {
      if (sender?.id !== chrome.runtime.id) return;
      if (msg?.type === 'dtc:open') open({ mode: msg.mode, screenshot: typeof msg.screenshot === 'string' ? msg.screenshot : null });
    });
  }
  if (useMicFrame && chrome.runtime.onConnect) {
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name === 'd2c-mic') onMicConnect(port);
      else if (port.name === 'd2c-review') onReviewConnect(port);
    });
  }
})();
