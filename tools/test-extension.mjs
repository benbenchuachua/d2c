// D2C extension test suite. Drives the real chrome-extension/overlay.js (and
// the real unpacked extension) in headless Chrome over CDP, with a throwaway
// profile. Never touches your own Chrome profile.
//
//   node tools/test-extension.mjs
//
// Env:
//   CHROME=/path/to/chrome   Chrome binary (default: /Applications/Google Chrome.app)
//   PORT=9341                CDP port
//   SHOTS=dir                also write screenshots into dir (off by default)
//   TIMEOUT=240              overall timeout in seconds
//   REDUCED=1                emulate prefers-reduced-motion
//
// Needs Node 22+ (built-in WebSocket). No npm dependencies.
// Prints PASS/FAIL per check (plus SKIP/INFO lines that never fail the run),
// then "N/M passed". Exit code 1 on any FAIL or harness error.
//
// HOW THE OVERLAY IS INJECTED (read this before writing security tests)
// - "overlay behaviour" sections: overlay.js is evaluated in the page's MAIN
//   world with Runtime.evaluate, and its closed shadow root is rewritten to
//   mode 'open' so the checks can query inside it. There is no `chrome`
//   object there, so overlay.js takes its no-extension path (send fires a
//   `dtc:send` DOM event instead of chrome.runtime.sendMessage). This is NOT
//   how the shipped extension runs: page scripts can see window.__drawToClaude
//   here. Do not write "the page can't reach X" tests in these sections.
// - "isolated world" section: the UNMODIFIED overlay.js (closed shadow) runs
//   in a CDP isolated world (Page.createIsolatedWorld), which is how
//   chrome.scripting.executeScript runs content scripts. Page-access security
//   tests belong there (main world = attacker page, isolated world = D2C).
// - "real extension" section: the unpacked extension is loaded into Chrome,
//   its service worker is found through the CDP Target domain, and
//   chrome-extension://<id>/canvas.html is opened for real.

import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeProfile, profileDownloads, watchDownloads } from './chrome-profile.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, 'chrome-extension');
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = Number(process.env.PORT || 9341);
const SHOTS = process.env.SHOTS ? resolve(process.env.SHOTS) : null;
const TIMEOUT_S = Number(process.env.TIMEOUT || 240);
const REDUCED = !!process.env.REDUCED;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// What the shipped manifest is expected to ask for. Update these together
// with manifest.json and the permission justifications in CHROMEWEBSTORE.md.
const EXPECTED_PERMISSIONS = ['activeTab', 'clipboardWrite', 'scripting', 'storage'];
const EXPECTED_HOST_PERMISSIONS = ['https://claude.ai/*'];
// D2C's own frames in the overlay, only through a per-session URL: the hidden
// mic frame (SEC-EXT-1) and the review sheet's message box (R3-EXT-1/2).
const EXPECTED_WAR = [{ resources: ['mic.html', 'review.html'], matches: ['http://*/*', 'https://*/*', 'file:///*'], use_dynamic_url: true }];
const warOk = (war) => JSON.stringify((war || []).map((w) => ({ resources: [...w.resources].sort(), matches: [...w.matches].sort(), use_dynamic_url: !!w.use_dynamic_url })))
  === JSON.stringify(EXPECTED_WAR.map((w) => ({ resources: [...w.resources].sort(), matches: [...w.matches].sort(), use_dynamic_url: w.use_dynamic_url })));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();

// ---------- results ----------
const results = [];
function check(name, ok, detail = '') {
  ok = !!ok;
  results.push({ status: ok ? 'PASS' : 'FAIL', name, detail });
  console.log(ok ? 'PASS' : 'FAIL', name, detail ? `(${detail})` : '');
  return ok;
}
// SKIP and INFO never fail the run and are not counted in N/M.
function skip(name, why) { results.push({ status: 'SKIP', name, detail: why }); console.log('SKIP', name, `(${why})`); }
function info(name, detail) { results.push({ status: 'INFO', name, detail }); console.log('INFO', name, `(${detail})`); }
function section(title) { console.log(`\n== ${title} ==`); }

// ---------- Chrome ----------
// Downloads stay in the temp profile; the run fails if any reach ~/Downloads.
const newInDownloads = watchDownloads();
const profile = makeProfile('d2c-test-');
let extCopyDir = null; // test copy of the extension (extra host permission), see realExtensionOnPage
const extraChromes = []; // pipe-only Chromes started by realSpeech: { proc, profile }
let server = null;
let W = 1280, H = 800;
// fd 3/4 carry a second CDP connection (--remote-debugging-pipe): only the
// pipe may call Extensions.loadUnpacked. Everything else uses the port.
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
  `--window-size=${W},${H}`, '--hide-scrollbars', '--force-device-scale-factor=1',
  '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files',
  '--disable-background-networking', '--disable-sync', '--disable-component-update',
  'about:blank'
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
let chromeExited = false;
const chromeExit = new Promise((r) => chrome.on('exit', () => { chromeExited = true; r(); }));
chrome.on('error', (e) => { console.error('ERROR could not start Chrome:', e.message); });

let cleanedUp = false;
async function cleanup() {
  if (cleanedUp) return;
  cleanedUp = true;
  try { browser?.ws.close(); } catch {}
  if (!chromeExited) {
    chrome.kill('SIGTERM');
    await Promise.race([chromeExit, sleep(3000)]);
    if (!chromeExited) { chrome.kill('SIGKILL'); await Promise.race([chromeExit, sleep(1000)]); }
  }
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  for (const x of extraChromes) {
    if (x.proc.exitCode == null) { x.proc.kill('SIGKILL'); await Promise.race([x.exited, sleep(1000)]); }
    try { rmSync(x.profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
  if (extCopyDir) try { rmSync(extCopyDir, { recursive: true, force: true }); } catch {}
  try { server?.close(); } catch {}
}
function cleanupSync() {
  if (!chromeExited) try { chrome.kill('SIGKILL'); } catch {}
  try { rmSync(profile, { recursive: true, force: true }); } catch {}
  for (const x of extraChromes) {
    try { if (x.proc.exitCode == null) x.proc.kill('SIGKILL'); } catch {}
    try { rmSync(x.profile, { recursive: true, force: true }); } catch {}
  }
  if (extCopyDir) try { rmSync(extCopyDir, { recursive: true, force: true }); } catch {}
}
process.on('exit', cleanupSync);
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => { console.error(`\n${sig}: cleaning up`); cleanupSync(); process.exit(130); });
const overall = setTimeout(async () => {
  console.error(`\nERROR overall timeout after ${TIMEOUT_S}s`);
  check('suite finished within timeout', false, `${TIMEOUT_S}s`);
  await finish(1);
}, TIMEOUT_S * 1000);

// ---------- CDP (one browser-level socket, flat sessions) ----------
class CDP {
  constructor(ws) {
    this.ws = ws; this.nextId = 0; this.pending = new Map(); this.listeners = new Set();
    ws.onmessage = (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { res, rej, timer } = this.pending.get(msg.id);
        clearTimeout(timer);
        this.pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      } else if (msg.method) for (const l of [...this.listeners]) l(msg);
    };
    ws.onclose = () => { for (const { rej, timer } of this.pending.values()) { clearTimeout(timer); rej(new Error('CDP socket closed')); } this.pending.clear(); };
  }
  send(method, params = {}, sessionId, timeoutMs = 20000) {
    return new Promise((res, rej) => {
      const id = ++this.nextId;
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error(`CDP timeout: ${method}`)); }, timeoutMs);
      this.pending.set(id, { res, rej, timer });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }
  session(sessionId) {
    const cdp = this;
    return {
      id: sessionId,
      send: (method, params, timeoutMs) => cdp.send(method, params, sessionId, timeoutMs),
      on(fn) { const l = (msg) => { if (msg.sessionId === sessionId) fn(msg); }; cdp.listeners.add(l); return () => cdp.listeners.delete(l); },
      once(method, timeoutMs = 20000) {
        return new Promise((res, rej) => {
          const off = this.on((msg) => { if (msg.method === method) { off(); clearTimeout(timer); res(msg.params); } });
          const timer = setTimeout(() => { off(); rej(new Error(`timeout waiting for ${method}`)); }, timeoutMs);
        });
      }
    };
  }
  async attach(targetId) {
    const { sessionId } = await this.send('Target.attachToTarget', { targetId, flatten: true });
    return this.session(sessionId);
  }
}
let browser;
async function connect() {
  for (let i = 0; i < 75; i++) {
    if (chromeExited) throw new Error('Chrome exited during startup');
    try {
      const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
      const ws = new WebSocket(webSocketDebuggerUrl);
      await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('ws error')); });
      browser = new CDP(ws);
      return;
    } catch {}
    await sleep(200);
  }
  throw new Error(`Chrome did not open CDP on port ${PORT}`);
}

// Pipe transport: NUL-delimited JSON on fd 3 (to Chrome) / fd 4 (from Chrome).
const pipe = { nextId: 0, pending: new Map(), buf: '' };
chrome.stdio[4]?.on('data', (d) => {
  pipe.buf += d;
  let i;
  while ((i = pipe.buf.indexOf('\0')) >= 0) {
    const msg = JSON.parse(pipe.buf.slice(0, i));
    pipe.buf = pipe.buf.slice(i + 1);
    const p = msg.id && pipe.pending.get(msg.id);
    if (p) { pipe.pending.delete(msg.id); msg.error ? p.rej(new Error(msg.error.message)) : p.res(msg.result); }
  }
});
chrome.stdio[3]?.on('error', () => {});
function pipeSend(method, params = {}, timeoutMs = 15000) {
  return new Promise((res, rej) => {
    const id = ++pipe.nextId;
    const timer = setTimeout(() => { pipe.pending.delete(id); rej(new Error(`pipe timeout: ${method}`)); }, timeoutMs);
    pipe.pending.set(id, { res: (v) => { clearTimeout(timer); res(v); }, rej: (e) => { clearTimeout(timer); rej(e); } });
    chrome.stdio[3].write(JSON.stringify({ id, method, params }) + '\0');
  });
}

// ---------- page helpers (bound to the current page session P) ----------
let P; // page session
const pageErrors = [];
const send = (method, params) => P.send(method, params);
async function evaluate(expression, contextId) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function move(x, y) { await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y }); }
async function click(x, y) {
  await move(x, y);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(80);
}
async function drag(points, { hold } = {}) {
  const [x0, y0] = points[0];
  await move(x0, y0);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i];
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
    if (i % 3 === 0) await sleep(8);
  }
  if (hold) await hold();
  const [x1, y1] = points[points.length - 1];
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(60);
}
// A hand-drawn loop: slightly wobbly, overshoots its start a little.
function loop(cx, cy, rx, ry, turns = 1.08) {
  const pts = [];
  for (let i = 0; i <= 70; i++) {
    const t = -Math.PI * 0.6 + (i / 70) * Math.PI * 2 * turns;
    const wob = 1 + 0.035 * Math.sin(i * 0.7);
    pts.push([cx + rx * wob * Math.cos(t), cy + ry * wob * Math.sin(t)]);
  }
  return pts;
}
const line = (x0, y0, x1, y1, n = 24) => Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * (i / n), y0 + (y1 - y0) * (i / n)]);
const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
  CmdEnter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 4 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  Space: { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' },
  '?': { key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8, text: '?' }
};
const kd = (k) => KEYS[k] || { key: k, code: /\d/.test(k) ? 'Digit' + k : 'Key' + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), text: k };
async function keyDown(k) { await send('Input.dispatchKeyEvent', { type: 'keyDown', ...kd(k) }); }
async function keyUp(k) { await send('Input.dispatchKeyEvent', { type: 'keyUp', ...kd(k), text: undefined }); }
async function key(k) { await keyDown(k); await keyUp(k); await sleep(80); }
// Always waits `settle` (later checks rely on that time passing); only
// captures when SHOTS is set.
async function shot(name, settle = 650) {
  await sleep(settle);
  if (!SHOTS) return;
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(SHOTS, name), Buffer.from(data, 'base64'));
  console.log('     wrote', join(SHOTS, name));
}

// Speech stub (same as tools/store-shots.mjs, plus sound events for the level bars).
const FAKE_SPEECH = `(() => {
  class FakeSR {
    constructor() { this.results = []; window.__sr = this; }
    start() { this.results = []; window.__srStarts = (window.__srStarts || 0) + 1; }
    stop() { window.__srStops = (window.__srStops || 0) + 1; setTimeout(() => this.onend && this.onend(), 0); }
    abort() { this.stop(); }
    say(text, final) {
      const r = Object.assign([{ transcript: text, confidence: 0.95 }], { isFinal: !!final });
      const last = this.results[this.results.length - 1];
      let i;
      if (last && !last.isFinal) { i = this.results.length - 1; this.results[i] = r; }
      else { i = this.results.length; this.results.push(r); }
      this.onresult && this.onresult({ resultIndex: i, results: this.results });
    }
  }
  window.SpeechRecognition = window.webkitSpeechRecognition = FakeSR;
  window.__say = (t, f) => window.__sr.say(t, f);
  window.__sound = (on) => { const f = on ? window.__sr.onsoundstart : window.__sr.onsoundend; f && f(); };
  window.__sent = [];
  window.addEventListener('dtc:send', (e) => window.__sent.push({ text: e.detail.text, len: e.detail.image.length }));
})();`;

const REAL_SRC = readFileSync(join(ext, 'overlay.js'), 'utf8');
const CLOSED = "shadow = host.attachShadow({ mode: 'closed' })";
// Open shadow root for inspection only (main-world sections). The shipped file stays closed.
const SRC = REAL_SRC.replace(CLOSED, "shadow = host.attachShadow({ mode: 'open' })");
const Q = `(() => { const h = [...document.documentElement.children].find((e) => e.shadowRoot && e.shadowRoot.querySelector('.root')); return h && h.shadowRoot; })()`;
const q = (expr) => evaluate(`(() => { const sr = ${Q}; return ${expr}; })()`);
const rect = (sel) => q(`(() => { const r = sr.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 }; })()`);
const S = () => evaluate(`(() => { const s = window.__drawToClaude._state; return { tool: s.tool, color: s.color, bg: s.bg, n: s.history[s.hi].length, listening: s.listening, preview: s.previewOpen, keys: s.keysOpen, open: s.open, numbers: s.numbers, sound: s.sound }; })()`);

async function navigate(url) {
  const loaded = P.once('Page.loadEventFired');
  await send('Page.navigate', { url });
  await loaded;
}
// Loads a dev fixture, returns a screenshot of it (the overlay's "screen"
// background), and, unless inject is false, injects overlay.js in the main world.
async function load(page, w = 1280, h = 800, { inject = true } = {}) {
  W = w; H = h;
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  await navigate(pathToFileURL(join(ext, 'dev', page)).href);
  await sleep(300);
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  if (inject) await evaluate(SRC + ';0');
  return data;
}
// Attribute values anywhere in the page, closed shadow roots included (CDP sees through them).
async function shadowAttrs(attr, S = P) {
  const { root } = await S.send('DOM.getDocument', { depth: -1, pierce: true });
  const out = [];
  const walk = (n) => {
    const a = n.attributes || [];
    for (let i = 0; i < a.length; i += 2) if (a[i] === attr) out.push(a[i + 1]);
    (n.children || []).forEach(walk); (n.shadowRoots || []).forEach(walk);
  };
  walk(root);
  return out;
}
const box = (sel) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);

// =====================================================================
// overlay behaviour: page mode (main world, shadow opened for inspection)
// =====================================================================
async function pageMode() {
  section('overlay behaviour: page mode');
  let data = await load('store-page.html');
  // Opening takes the cursor out of a field; closing puts it back.
  await evaluate(`(() => { const i = document.createElement('input'); i.id = 'd2c-focus-probe'; document.body.append(i); i.focus(); })()`);
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`);
  await sleep(400);
  const focusLeft = await evaluate(`document.activeElement?.id !== 'd2c-focus-probe'`);
  await key('Escape');
  await sleep(500);
  check('closing gives focus back to the field the user was typing in', focusLeft && await evaluate(`!window.__drawToClaude._state.open && document.activeElement?.id === 'd2c-focus-probe'`));
  await evaluate(`document.getElementById('d2c-focus-probe').remove()`);
  const team = await box('.plan.best');
  const price = await box('.plan.best .price');
  const discount = await box('.faq div:nth-child(2)');
  await evaluate(`window.__drawToClaude.open({ mode: 'screen', screenshot: 'data:image/png;base64,${data}' })`);
  await sleep(400);
  check('open', (await S()).open);

  // markers 1-4 and tool keys
  for (const [k, c] of [['2', '#2F5BD3'], ['3', '#23845A'], ['4', '#1C2024'], ['1', '#D93A3A']]) { await key(k); check(`marker key ${k}`, (await S()).color === c); }
  for (const [k, t] of [['h', 'highlighter'], ['a', 'arrow'], ['b', 'rect'], ['e', 'eraser'], ['p', 'pen']]) { await key(k); check(`tool key ${k}`, (await S()).tool === t); }
  check('pressed marker = red', await q(`sr.querySelector('.marker.red').getAttribute('aria-pressed') === 'true' && sr.querySelector('.marker.blue').getAttribute('aria-pressed') === 'false'`));

  // marks, with the inking fade checked mid-stroke
  let midOpacity = null, midBackdrop = null;
  await drag(loop(team.x + team.w / 2, team.y + 52, team.w / 2 + 6, 46), { hold: async () => {
    await sleep(250);
    midOpacity = await q(`[getComputedStyle(sr.querySelector('.tray')).opacity, getComputedStyle(sr.querySelector('.tray')).pointerEvents, getComputedStyle(sr.querySelector('.status')).opacity]`);
    midBackdrop = await q(`['.tray', '.status', '.toast'].map((s) => getComputedStyle(sr.querySelector(s)).backdropFilter)`);
  } });
  check('PERF-1: no backdrop-filter while inking', midBackdrop && midBackdrop.every((v) => v === 'none'), JSON.stringify(midBackdrop));
  check('inking fade', midOpacity && Math.abs(midOpacity[0] - 0.16) < 0.02 && midOpacity[1] === 'none' && Math.abs(midOpacity[2] - 0.55) < 0.02, JSON.stringify(midOpacity));
  await sleep(700);
  check('tray back after pen-up', Math.abs(Number(await q(`getComputedStyle(sr.querySelector('.tray')).opacity`)) - 1) < 0.01);
  await key('3');
  await drag(loop(discount.x + discount.w / 2, discount.y + discount.h / 2, discount.w / 2 + 10, discount.h / 2 + 8));
  check('two marks', (await S()).n === 2);
  await move(1200, 300);
  await shot('ext-tray.png');

  // tooltip after hover delay
  const pen = await rect('button[data-tip="Pen"]');
  await move(pen.cx, pen.cy);
  await sleep(300);
  check('tooltip not before 600ms', !(await q(`sr.querySelector('.tip').classList.contains('show')`)));
  await sleep(450);
  check('tooltip shows', await q(`sr.querySelector('.tip').classList.contains('show') && sr.querySelector('.tip').textContent === 'PenP'`), await q(`sr.querySelector('.tip').textContent`));
  await shot('ext-tooltip.png', 250);
  const arrowB = await rect('button[data-tip="Arrow"]');
  await move(arrowB.cx, arrowB.cy);
  await sleep(40);
  check('tooltip instant on neighbour', await q(`sr.querySelector('.tip').classList.contains('show') && sr.querySelector('.tip').textContent.startsWith('Arrow')`));
  await move(1200, 300);
  await sleep(200);
  check('tooltip hides', !(await q(`sr.querySelector('.tip').classList.contains('show')`)));

  // listening: mic on, sound, interim words, an arrow
  await key('m');
  check('mic on (M)', (await S()).listening);
  check('bars flat without sound', await q(`getComputedStyle(sr.querySelector('.bars i')).height`) === '4px');
  await evaluate(`__sound(true)`);
  await evaluate(`__say('Make this stand out more,', true)`);
  await evaluate(`__say('and move this')`);
  await key('a'); await key('2');
  await drag(line(discount.x + 40, discount.y - 6, price.x + price.w + 30, price.y + price.h / 2 + 4, 30));
  await evaluate(`__say('and move this up next to the')`);
  await move(1200, 300);
  check('status live + sound', await q(`sr.querySelector('.status').className`) === 'status live sound', await q(`sr.querySelector('.status').className`));
  check('mic button accent', await q(`getComputedStyle(sr.querySelector('.mic')).backgroundColor`) === 'rgb(194, 83, 31)');
  await shot('ext-listening.png', 700);
  await evaluate(`__sound(false)`);
  await sleep(300);
  check('bars flat after soundend', await q(`getComputedStyle(sr.querySelector('.bars i')).height`) === '4px');
  await evaluate(`__say('and move this up next to the price.', true)`);
  await key('m');
  check('mic off (M)', !(await S()).listening);
  const transcript = await evaluate(`window.__drawToClaude._transcript()`);
  check('transcript has refs', transcript.includes('[3]'), transcript);

  // hold Space for the mic
  await keyDown('Space');
  await sleep(150);
  check('Space hold starts mic', (await S()).listening);
  await keyDown('Space'); // auto-repeat is ignored
  await keyUp('Space');
  await sleep(500);
  check('Space release stops mic', !(await S()).listening);

  // shortcut sheet
  await key('?');
  check('? opens sheet', (await S()).keys && await q(`!!sr.querySelector('.keys')`));
  await move(1200, 200);
  await shot('ext-shortcuts.png');
  await key('?');
  await sleep(250);
  check('? closes sheet', !(await S()).keys && await q(`!sr.querySelector('.keys')`));
  await key('?');
  await key('Escape');
  await sleep(250);
  check('Esc closes sheet first', !(await S()).keys && (await S()).open);

  // background toggle
  const bg0 = (await S()).bg;
  await key('g');
  check('g cycles background', (await S()).bg !== bg0 && await q(`sr.querySelector('.toast').textContent.startsWith('Whiteboard')`));
  await key('g'); await key('g'); await key('g');
  check('g wraps to page', (await S()).bg === bg0);
  await sleep(2200);
  check('toast hidden after timeout', await q(`sr.querySelector('.toast').classList.contains('hidden')`));

  // eraser and undo
  const nBefore = (await S()).n;
  await key('e');
  await drag(line(discount.x + discount.w / 2 - 30, discount.y + discount.h / 2 - 60, discount.x + discount.w / 2 + 30, discount.y + discount.h / 2 + 60, 30));
  const nErase = (await S()).n;
  check('eraser removes a mark', nErase < nBefore, `${nBefore} -> ${nErase}`);
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 4 });
  await sleep(100);
  check('undo restores', (await S()).n === nBefore);
  await key('p');

  // review sheet
  await key('Enter');
  await sleep(200);
  check('Return opens review', (await S()).preview);
  check('tray hidden in review', await q(`getComputedStyle(sr.querySelector('.tray')).display`) === 'none');
  await move(1240, 40);
  await shot('ext-review.png');
  const cw1 = await q(`sr.querySelector('.imgwrap canvas').width`);
  await q(`(() => { const c = sr.querySelector('.sheet input[type=checkbox]'); c.click(); return 0; })()`);
  const cw2 = await q(`sr.querySelector('.imgwrap canvas').width`);
  check('crop toggle changes image', cw1 !== cw2, `${cw1} -> ${cw2}`);
  const copy = await q(`(() => { const b = [...sr.querySelectorAll('.sheet button')].find((x) => x.textContent === 'Copy image'); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  await click(copy.x, copy.y);
  await sleep(500);
  check('copy image', await q(`[...sr.querySelectorAll('.sheet button')].some((x) => x.textContent === 'Copied' || x.textContent === 'Copy failed')`), await q(`sr.querySelector('.toast').className + ' | ' + sr.querySelector('.toast').textContent`));
  await key('Escape');
  await sleep(250);
  check('Esc closes review', !(await S()).preview && (await S()).open && await q(`!sr.querySelector('.scrim')`));
  await key('Enter');
  await sleep(200);
  // Count PNG encodes on the send path (PERF-4), and keep a handle on the host
  // to look at its canvases after it leaves the page (PERF-2).
  await evaluate(`(() => {
    window.__enc = { toDataURL: 0, toBlob: 0 };
    const P = HTMLCanvasElement.prototype, d = P.toDataURL, b = P.toBlob;
    P.toDataURL = function (...a) { window.__enc.toDataURL++; return d.apply(this, a); };
    P.toBlob = function (...a) { window.__enc.toBlob++; return b.apply(this, a); };
    window.__restoreEnc = () => { P.toDataURL = d; P.toBlob = b; };
    window.__d2cHost = [...document.documentElement.children].find((e) => e.shadowRoot && e.shadowRoot.querySelector('.root'));
    return 0;
  })()`);
  await key('CmdEnter');
  await sleep(500);
  const sent = await evaluate(`window.__sent`);
  check('Cmd+Return sends (dtc:send)', sent.length === 1 && sent[0].len > 1000, JSON.stringify(sent.map((s) => s.text)));
  const enc = await evaluate(`(() => { const e = window.__enc; window.__restoreEnc(); return e; })()`);
  check('PERF-4: send encodes the PNG once (one toBlob, no toDataURL)', enc.toBlob === 1 && enc.toDataURL === 0, JSON.stringify(enc));
  check('closed after send', !(await S()).open);
  check('host removed after fade', await evaluate(`!${Q}`));
  const released = await evaluate(`(() => {
    const cs = [...window.__d2cHost.shadowRoot.querySelectorAll('canvas.layer')];
    const s = window.__drawToClaude._state;
    return { canvases: cs.map((c) => c.width + 'x' + c.height), strokes: s.history.length + ':' + s.history[0].length, parts: s.parts.length };
  })()`);
  check('PERF-2: canvases and drawing released after close', released.canvases.length === 3 && released.canvases.every((d) => d === '0x0') && released.strokes === '1:0' && released.parts === 0, JSON.stringify(released));

  // reopen and Esc close
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`);
  await sleep(300);
  check('reopen', (await S()).open && (await S()).bg === 'white');
  await key('Escape');
  check('Esc closes overlay', !(await S()).open);
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`);
  await sleep(50);
  check('reopen during fade keeps host', await evaluate(`!!${Q}`));
  await sleep(300);
  check('host still there after old timer', await evaluate(`!!${Q}`) && (await S()).open);
  await key('Escape');
  await sleep(300);
}

// =====================================================================
// overlay behaviour: blank board
// =====================================================================
async function blankBoard() {
  section('overlay behaviour: blank board');
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`);
  await sleep(300);
  await key('g'); await key('g');
  check('dots background', (await S()).bg === 'dots');
  await key('b'); await key('4');
  const boxes = [[150, 300, 330, 420], [540, 300, 720, 420], [930, 300, 1110, 420]];
  await key('m');
  await evaluate(`__say('The app')`);
  await drag(line(...boxes[0], 16));
  await evaluate(`__say('The app calls the API')`);
  await drag(line(...boxes[1], 16));
  await evaluate(`__say('The app calls the API, which reads the database')`);
  await drag(line(...boxes[2], 16));
  await evaluate(`__say('The app calls the API, which reads the database.', true)`);
  await evaluate(`__say('Put a cache')`);
  await key('1');
  await drag(line(735, 150, 885, 235, 16));
  await evaluate(`__say('Put a cache in front of it.', true)`);
  await key('m');
  await key('a'); await key('4');
  await drag(line(338, 360, 532, 360));
  await drag(line(728, 360, 922, 360));
  check('board marks recorded', (await S()).n === 6, String((await S()).n));
  await move(1240, 100);
  await shot('ext-board.png');
  await key('Enter');
  await sleep(300);
  check('board review opens', (await S()).preview);
  await key('Escape'); await key('Escape');
  await sleep(300);
  check('board closes with Esc Esc', !(await S()).open);
}

// =====================================================================
// overlay behaviour: narrow layouts
// =====================================================================
async function narrow() {
  section('overlay behaviour: narrow layouts');
  let data = await load('store-page.html', 700, 800);
  await evaluate(`window.__drawToClaude.open({ mode: 'screen', screenshot: 'data:image/png;base64,${data}' })`);
  await sleep(300);
  check('narrow hides .opt', await q(`getComputedStyle(sr.querySelector('.opt')).display`) === 'none');
  check('narrow keeps Esc keycap', await q(`getComputedStyle(sr.querySelector('.cancel kbd')).display`) !== 'none');
  await drag(loop(200, 260, 120, 50));
  await key('2');
  await drag(line(420, 420, 560, 330));
  await move(680, 100);
  const trayN = await rect('.tray');
  check('narrow tray fits', trayN.x >= 0 && trayN.x + trayN.w <= 700, JSON.stringify(trayN));
  await shot('ext-narrow.png');
  await key('Escape');
  await sleep(300);
  data = await load('store-page.html', 520, 800);
  await evaluate(`window.__drawToClaude.open({ mode: 'screen', screenshot: 'data:image/png;base64,${data}' })`);
  await sleep(300);
  check('<560 hides keycaps', await q(`getComputedStyle(sr.querySelector('.cancel kbd')).display`) === 'none' && await q(`getComputedStyle(sr.querySelector('.review kbd')).display`) === 'none');
  const trayS = await rect('.tray');
  check('520 tray fits', trayS.x >= 0 && trayS.x + trayS.w <= 520, JSON.stringify(trayS));
  await shot('ext-520.png', 0);
  await key('Escape');
  await sleep(300);
}

// =====================================================================
// isolated world: the unmodified overlay.js, as a content script would run
// (main world = the page, which may be hostile; isolated world = D2C)
// =====================================================================
async function isolatedWorld() {
  section('isolated world (unmodified overlay.js)');
  await load('store-page.html', 1280, 800, { inject: false });
  const { frameTree } = await send('Page.getFrameTree');
  const { executionContextId: iso } = await send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'd2c-test-isolated' });
  await evaluate(REAL_SRC + ';0', iso);
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`, iso);
  await sleep(300);
  check('isolated: overlay opens', await evaluate(`window.__drawToClaude._state.open`, iso));
  const hostInfo = await evaluate(`(() => {
    const h = [...document.documentElement.children].find((e) => e.tagName === 'DIV' && e.style.zIndex === '2147483647');
    return { found: !!h, shadowRoot: h ? h.shadowRoot === null ? 'null' : typeof h.shadowRoot : 'n/a' };
  })()`);
  check('isolated: host element is in the page DOM', hostInfo.found, JSON.stringify(hostInfo));
  await key('Escape');
  await sleep(300);
  check('isolated: real Esc key closes overlay', !(await evaluate(`window.__drawToClaude._state.open`, iso)));

  // ---- security checks ----
  // Tests for security fixes go here: one check per fix, named after the
  // finding ID in .impeccable/hardening/CONTEXT.md (e.g. 'S1: ...'). Use the
  // isolated world (`iso`) for D2C and plain evaluate() for the page.
  section('security checks');
  check('static: shipped overlay.js builds a closed shadow root', REAL_SRC.includes(CLOSED));
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`, iso);
  await sleep(300);
  check('page cannot reach overlay shadow root (host.shadowRoot === null)', await evaluate(`(() => {
    const h = [...document.documentElement.children].find((e) => e.tagName === 'DIV' && e.style.zIndex === '2147483647');
    return !!h && h.shadowRoot === null;
  })()`));
  check('page world does not see window.__drawToClaude', await evaluate(`typeof window.__drawToClaude === 'undefined'`));
  check('page querySelector cannot find overlay UI', await evaluate(`!document.querySelector('.tray, .root, .sheet')`));
  const hostExpr = `[...document.documentElement.children].find((e) => e.tagName === 'DIV' && e.style.zIndex === '2147483647')`;
  const isoState = () => evaluate(`(() => { const s = window.__drawToClaude._state; return { open: s.open, bg: s.bg, listening: s.listening, preview: s.previewOpen, keys: s.keysOpen }; })()`, iso);
  // Page-synthesized keys (isTrusted false) must not drive the overlay (SEC-EXT-2).
  const synth = (type, init) => evaluate(`document.body.dispatchEvent(new KeyboardEvent(${JSON.stringify(type)}, Object.assign({ bubbles: true, composed: true, cancelable: true }, ${JSON.stringify(init)}))); 0`);
  const bgBefore = (await isoState()).bg;
  await synth('keydown', { key: 'g', code: 'KeyG' });
  await sleep(100);
  check('SEC-EXT-2: synthetic keydown g is ignored', (await isoState()).bg === bgBefore);
  await synth('keydown', { key: ' ', code: 'Space' });
  await sleep(150);
  check('SEC-EXT-2: synthetic Space does not start the mic', !(await isoState()).listening);
  await synth('keyup', { key: ' ', code: 'Space' });
  await synth('keydown', { key: 'Escape', code: 'Escape' });
  await sleep(100);
  check('SEC-EXT-2: synthetic Escape does not close the overlay', (await isoState()).open);
  await key('Enter');
  await sleep(250);
  const sentBefore = await evaluate(`window.__sent.length`);
  await synth('keydown', { key: 'Enter', code: 'Enter', ctrlKey: true });
  await synth('keydown', { key: 'Enter', code: 'Enter', metaKey: true });
  await sleep(400);
  const afterSynthSend = await isoState();
  check('SEC-EXT-2: synthetic Ctrl/Cmd+Enter in review does not send', afterSynthSend.open && afterSynthSend.preview && (await evaluate(`window.__sent.length`)) === sentBefore, JSON.stringify(afterSynthSend));
  await synth('keydown', { key: 'Escape', code: 'Escape' });
  await sleep(100);
  check('SEC-EXT-2: synthetic Escape does not close the review', (await isoState()).preview);
  await key('Escape');
  await sleep(250);

  // R3-EXT-1: the words in the status pill are not text the page can search.
  await evaluate(`(() => { const s = window.__drawToClaude._state; s.parts.push({ kind: 'text', text: 'zqxsecretword spoken note' }); s.interim = 'zqyinterimword'; return 0; })()`, iso);
  await key('n');
  await key('n'); // numbers off and on again: re-renders the pill
  await sleep(100);
  const pillWords = (await shadowAttrs('data-t')).join('|');
  const pageFind = await evaluate(`(() => {
    const f = (w) => { getSelection().removeAllRanges(); const r = window.find(w, false, false, true); getSelection().removeAllRanges(); return r; };
    return { full: f('zqxsecretword'), prefix: f('zqxs'), interim: f('zqyinter'), pageText: f('Simple pricing') };
  })()`);
  check('R3-EXT-1: page window.find cannot match the live transcript in the status pill', pillWords.includes('zqxsecretword') && pillWords.includes('zqyinterimword')
    && !pageFind.full && !pageFind.prefix && !pageFind.interim && pageFind.pageText, JSON.stringify({ pageFind, shown: pillWords.slice(0, 80) }));
  await shot('ext-status-words.png', 100);
  await evaluate(`(() => { const s = window.__drawToClaude._state; s.parts = []; s.interim = ''; return 0; })()`, iso);

  // Page CSS and DOM tampering (SEC-EXT-4).
  await evaluate(`(() => { const st = document.createElement('style'); st.id = 'evil'; st.textContent = 'html > div, div { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important; display: none !important; transform: scale(0) !important; }'; document.head.append(st); return 0; })()`);
  await sleep(50);
  const hostCss = await evaluate(`(() => { const h = ${hostExpr}; const cs = getComputedStyle(h); return { opacity: cs.opacity, visibility: cs.visibility, pe: cs.pointerEvents, display: cs.display, transform: cs.transform, hit: document.elementFromPoint(640, 400) === h }; })()`);
  check('SEC-EXT-4: page !important CSS cannot hide the host or make it click-through', hostCss.opacity === '1' && hostCss.visibility === 'visible' && hostCss.pe === 'auto' && hostCss.display === 'block' && hostCss.transform === 'none' && hostCss.hit, JSON.stringify(hostCss));
  await evaluate(`document.getElementById('evil').remove(); 0`);
  check('SEC-EXT-4: host sits in the top layer (popover)', await evaluate(`${hostExpr}.matches(':popover-open')`));
  await evaluate(`(() => { const h = ${hostExpr}; h.style.opacity = '0'; h.setAttribute('inert', ''); h.hidePopover?.(); return 0; })()`);
  await sleep(100);
  const tampered = await evaluate(`(() => { const h = ${hostExpr}; return { opacity: getComputedStyle(h).opacity, inert: h.hasAttribute('inert'), top: h.matches(':popover-open') }; })()`);
  check('SEC-EXT-4: page edits to the host are undone', tampered.opacity === '1' && !tampered.inert && tampered.top, JSON.stringify(tampered));
  await evaluate(`${hostExpr}.remove(); 0`);
  await sleep(100);
  check('SEC-EXT-4: page removing the host closes the overlay', !(await isoState()).open);
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`, iso);
  await sleep(300);
  check('SEC-EXT-4: overlay reopens after the page removed it', (await isoState()).open && await evaluate(`!!${hostExpr}`));
  await key('Escape');
  await sleep(300);

  // Named-access DOM globals must not block a fresh injection (SEC-EXT-5).
  await evaluate(`(() => { const d = document.createElement('div'); d.id = '__drawToClaude'; document.body.append(d); return 0; })()`);
  const { executionContextId: iso2 } = await send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'd2c-test-isolated-2' });
  const clobbered = await evaluate(`String(window.__drawToClaude)`, iso2);
  await evaluate(REAL_SRC + ';0', iso2);
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`, iso2);
  await sleep(300);
  check('SEC-EXT-5: <div id="__drawToClaude"> does not block the overlay', clobbered.includes('HTMLDivElement') && await evaluate(`typeof window.__drawToClaude.open === 'function' && window.__drawToClaude._state.open`, iso2), clobbered);
  await key('Escape');
  await sleep(300);
  await evaluate(`document.getElementById('__drawToClaude').remove(); 0`);
}

// =====================================================================
// real extension: load unpacked, service worker, canvas.html
// =====================================================================
// Why not --load-extension: branded Google Chrome 137+ ignores
// --load-extension (and --disable-extensions-except is then moot), so the
// extension is loaded with CDP Extensions.loadUnpacked, which Chrome only
// accepts over --remote-debugging-pipe with --enable-unsafe-extension-debugging.
// If that is unavailable (older Chrome), this section SKIPs instead of failing.
async function realExtension() {
  section('real extension');
  let id;
  try {
    ({ id } = await pipeSend('Extensions.loadUnpacked', { path: ext }));
  } catch (e) {
    skip('real extension section', `Extensions.loadUnpacked unavailable: ${e.message}`);
    return;
  }
  check('extension loads unpacked', !!id, id);
  const prefix = `chrome-extension://${id}/`;

  let sw;
  for (let i = 0; i < 50 && !sw; i++) {
    const { targetInfos } = await browser.send('Target.getTargets');
    sw = targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith(prefix));
    if (!sw) await sleep(100);
  }
  if (!check('service worker target found', !!sw, sw?.url)) return;
  const SW = await browser.attach(sw.targetId);
  const swEval = async (expression) => {
    const r = await SW.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const m = await swEval('chrome.runtime.getManifest()');
  const sorted = (a) => [...(a || [])].sort();
  check('manifest permissions equal expected set', JSON.stringify(sorted(m.permissions)) === JSON.stringify(sorted(EXPECTED_PERMISSIONS)), JSON.stringify(m.permissions));
  check('manifest host_permissions equal expected set', JSON.stringify(sorted(m.host_permissions)) === JSON.stringify(sorted(EXPECTED_HOST_PERMISSIONS)), JSON.stringify(m.host_permissions));
  check('manifest has no content_scripts', !m.content_scripts || m.content_scripts.length === 0);
  check('SEC-EXT-1: manifest web_accessible_resources is only mic.html and review.html, with use_dynamic_url', warOk(m.web_accessible_resources), JSON.stringify(m.web_accessible_resources));
  check('manifest keeps default extension CSP', !m.content_security_policy, JSON.stringify(m.content_security_policy));
  check('manifest has no externally_connectable', !m.externally_connectable);

  // canvas.html in a fresh tab, with console errors collected from the start.
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const C = await browser.attach(targetId);
  const errors = [];
  C.on((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && (msg.params.type === 'error' || msg.params.type === 'assert')) errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text);
  });
  await C.send('Page.enable');
  await C.send('Runtime.enable');
  await C.send('Log.enable');
  const cEval = async (expression) => {
    const r = await C.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const cNav = async (url) => { const l = C.once('Page.loadEventFired'); await C.send('Page.navigate', { url }); await l; await sleep(600); };

  await cNav(prefix + 'canvas.html');
  check('canvas.html opens the overlay', await cEval(`!!window.__drawToClaude && window.__drawToClaude._state.open`));
  check('canvas.html loads without console errors', errors.length === 0, errors.join(' | ').slice(0, 300));

  // One-time open state handed from the service worker to canvas.html.
  const k1 = 'open-' + randomUUID();
  await swEval(`chrome.storage.session.set({ '${k1}': { mode: 'blank', screenshot: null, at: Date.now() } })`);
  await cNav('about:blank'); // a hash-only change would not reload the page
  await cNav(prefix + 'canvas.html#' + k1);
  check('canvas.html consumes its one-time open state', await swEval(`chrome.storage.session.get('${k1}').then((v) => !('${k1}' in v))`));
  check('canvas.html clears the key from its URL', await cEval(`location.hash === ''`));
  check('canvas.html still error-free after reload', errors.length === 0, errors.join(' | ').slice(0, 300));

  // SEC-EXT-6: the service worker checks who is asking and what for.
  const k2 = 'open-' + randomUUID();
  await swEval(`chrome.storage.session.set({ '${k2}': { mode: 'blank', screenshot: null, at: Date.now() } })`);
  const within = (expr, ms = 3000) => cEval(`Promise.race([${expr}, new Promise((r) => setTimeout(() => r('TIMEOUT'), ${ms}))])`);
  const bad = await within(`Promise.all([null, ['${k2}'], 'open-test', { k: 1 }].map((key) => chrome.runtime.sendMessage({ type: 'dtc:take-open-state', key })))`);
  check('SEC-EXT-6: take-open-state with a bad key responds null and deletes nothing', Array.isArray(bad) && bad.every((v) => v === null)
    && await swEval(`chrome.storage.session.get('${k2}').then((v) => '${k2}' in v)`), JSON.stringify(bad));
  const badSend = await within(`chrome.runtime.sendMessage({ type: 'dtc:send', image: 'data:text/html;base64,PHA+aGk8L3A+', text: 'x' })`);
  check('SEC-EXT-6: dtc:send refuses a non-PNG image', badSend?.ok === false && badSend.reason === 'bad-request', JSON.stringify(badSend));
  const bigText = await within(`chrome.runtime.sendMessage({ type: 'dtc:send', image: 'data:image/png;base64,iVBORw0KGgo=', text: 'x'.repeat(100001) })`);
  check('SEC-EXT-6: dtc:send refuses oversized text', bigText?.ok === false && bigText.reason === 'bad-request', JSON.stringify(bigText));
  await swEval(`chrome.storage.session.remove('${k2}')`);
  await browser.send('Target.closeTarget', { targetId }).catch(() => {});

  // SEC-EXT-7 / POL-3 / PRIV-4: the attach step, as shipped.
  const attachSrc = await swEval(`attachToClaude.toString()`);
  check('PRIV-4: attach check never reads page text (no innerText)', !/innerText/.test(attachSrc) && !/body\.textContent/.test(attachSrc));
  check('POL-3: send keeps no record (no lastSend in storage)', await swEval(`chrome.storage.session.get('lastSend').then((v) => !('lastSend' in v))`) && !readFileSync(join(ext, 'background.js'), 'utf8').includes('lastSend'));
  globalThis.__attachSrc = attachSrc;
}

// =====================================================================
// attach step (NEW-EXT-3) on fake claude-like pages. attachToClaude only runs
// on https://claude.ai, so this takes the shipped source from the service
// worker and, IN THE TEST ONLY, swaps its origin check for `false` before
// running it in a local page's main world. Nothing in the extension changes.
// Each page logs which attach events reached it and how many thumbnails it
// showed, so a second (duplicate) attach is visible.
// =====================================================================
const CLAUDE_LIKE = `<!doctype html><meta charset="utf-8"><title>claude-like</title>
<main id="conv"><p>Earlier message about drawing-123.png</p></main>
<fieldset id="box"><div id="thumbs"></div>
<div class="ProseMirror" contenteditable="true"><p><br></p></div>
<div id="tools"><button aria-label="Attach">+</button></div></fieldset>
<script>
const cfg = JSON.parse(decodeURIComponent(location.hash.slice(1)));
window.__events = []; window.__thumbs = 0; window.__copies = 0;
// Count clipboard writes (a data: page has no clipboard API of its own).
if (!window.ClipboardItem) window.ClipboardItem = class { constructor(items) { this.items = items; } };
Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { write: async () => { window.__copies++; } } });
if (cfg.noBox) document.getElementById('box').remove();
const blob = () => URL.createObjectURL(new Blob(['x'], { type: 'image/png' }));
function add(kind) {
  const t = document.getElementById('thumbs');
  if (kind === 'img') { const i = document.createElement('img'); i.src = blob(); t.append(i); }
  else if (kind === 'remove') { const d = document.createElement('div'); d.innerHTML = '<span>image</span><button aria-label="Remove file">x</button>'; t.append(d); }
  else if (kind === 'testid') { const d = document.createElement('div'); d.setAttribute('data-testid', 'file-thumbnail'); d.innerHTML = '<span>image</span>'; t.append(d); }
  else if (kind === 'spinner') { const d = document.createElement('div'); d.className = 'uploading'; t.append(d); return; }
  else return;
  window.__thumbs++;
}
// Something unrelated appears in the conversation (a blob image) whenever the page is poked.
const noise = () => { if (cfg.noise) setTimeout(() => { const i = document.createElement('img'); i.src = blob(); document.getElementById('conv').append(i); }, 50); };
if (cfg.input) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.setAttribute('data-testid', 'file-upload'); inp.hidden = true;
  document.getElementById('tools').append(inp);
  inp.addEventListener('change', () => { if (!inp.files.length) return; window.__events.push('change'); noise(); setTimeout(() => { add(cfg.input); inp.value = ''; }, 150); });
}
document.addEventListener('paste', (e) => { if (!e.clipboardData?.files.length) return; window.__events.push('paste'); e.preventDefault(); noise(); setTimeout(() => add(cfg.paste), 150); }, true);
document.addEventListener('drop', (e) => { if (!e.dataTransfer?.files.length) return; window.__events.push('drop'); e.preventDefault(); setTimeout(() => add(cfg.drop), 150); }, true);
</script>`;

async function attachScenarios() {
  section('attach step on fake claude-like pages (NEW-EXT-3)');
  const shipped = globalThis.__attachSrc;
  if (!shipped) { skip('attach scenarios', 'attachToClaude source unavailable (real extension section skipped)'); return; }
  const GUARD = "location.origin !== 'https://claude.ai'";
  if (!check('attach source has exactly one claude.ai origin guard', shipped.split(GUARD).length === 2)) return;
  const testOnly = shipped.replace(GUARD, 'false');
  const scenarios = [
    // name, page config, expected
    // copies: clipboard writes. Only an unconfirmed or failed attach copies the drawing.
    ['file input works: no second try', { input: 'img', paste: 'img', drop: 'img' }, { ok: true, method: 'file-input', confirmed: true, events: ['change'], thumbs: 1, copies: 0 }],
    ['conversation changes are not taken as an attach', { input: 'none', paste: 'remove', drop: 'img', noise: true }, { ok: true, method: 'paste', confirmed: true, events: ['change', 'paste'], thumbs: 1, copies: 0 }],
    ['upload in progress (box changed): no second try', { input: 'spinner', paste: 'img', drop: 'img' }, { ok: true, method: 'file-input', confirmed: false, events: ['change'], thumbs: 0, copies: 1 }],
    ['no file input: paste, then drop', { paste: 'none', drop: 'testid' }, { ok: true, method: 'drop', confirmed: true, events: ['paste', 'drop'], thumbs: 1, copies: 0 }],
    ['nothing works: one fallback at most', { input: 'none', paste: 'none', drop: 'img' }, { ok: false, events: ['change', 'paste'], thumbs: 0, copies: 1 }],
    ['no message box: copies and says so', { noBox: true }, { ok: false, events: [], thumbs: 0, copies: 1, noBox: true }],
  ];
  const runs = scenarios.map(async ([name, cfg, want]) => {
    const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const S = await browser.attach(targetId);
    await S.send('Page.enable');
    const loaded = S.once('Page.loadEventFired');
    await S.send('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(CLAUDE_LIKE) + '#' + encodeURIComponent(JSON.stringify(cfg)) });
    await loaded;
    const ev = async (expression) => {
      const r = await S.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, 30000);
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const result = await ev(`(${testOnly})('data:image/png;base64,iVBORw0KGgo=', 'my words')`);
    await sleep(400); // a late handler would show up here
    const page = await ev(`({ events: window.__events, thumbs: window.__thumbs, copies: window.__copies, text: document.querySelector('.ProseMirror')?.textContent ?? '' })`);
    await browser.send('Target.closeTarget', { targetId }).catch(() => {});
    return { name, want, result, page };
  });
  for (const { name, want, result, page } of await Promise.all(runs)) {
    const ok = result?.ok === want.ok && (!want.ok || (result.method === want.method && result.confirmed === want.confirmed))
      && JSON.stringify(page.events) === JSON.stringify(want.events) && page.thumbs === want.thumbs && page.copies === want.copies
      && (want.noBox ? result.reason === 'composer-not-found' && result.copied === true : page.text.includes('my words'));
    check(`NEW-EXT-3: ${name}`, ok, JSON.stringify({ result, page }));
  }
}

// =====================================================================
// real extension on a web page. Starting the overlay needs a toolbar click
// (activeTab), which CDP can't make, so this loads a TEST COPY of the
// extension with one extra host permission for http://127.0.0.1/* and calls
// the service worker's start() directly. Everything else is the shipped code.
// The copy can also inject into http://localhost and file:// pages, and its
// mic frame is web-accessible on http://127.0.0.1, https and file:// but NOT
// on http://localhost, so a localhost page stands in for any page where
// Chrome refuses the frame (NEW-EXT-2 fast failure).
// =====================================================================
async function realExtensionOnPage() {
  section('real extension on a web page (test copy, +127.0.0.1 host permission)');
  // The clipboard grant at startup denies every other permission everywhere;
  // start from Chrome's defaults ("prompt") for the mic checks.
  await browser.send('Browser.resetPermissions').catch(() => {});
  extCopyDir = mkdtempSync(join(tmpdir(), 'd2c-ext-copy-'));
  cpSync(ext, extCopyDir, { recursive: true, filter: (src) => !src.includes(`${ext}/dev`) });
  const man = JSON.parse(readFileSync(join(extCopyDir, 'manifest.json'), 'utf8'));
  man.host_permissions.push('http://127.0.0.1/*', 'http://localhost/*', 'file:///*');
  man.web_accessible_resources[0].matches = man.web_accessible_resources[0].matches.map((m) => m === 'http://*/*' ? 'http://127.0.0.1/*' : m);
  writeFileSync(join(extCopyDir, 'manifest.json'), JSON.stringify(man, null, 2));
  let id;
  try {
    ({ id } = await pipeSend('Extensions.loadUnpacked', { path: extCopyDir }));
  } catch (e) {
    skip('real extension on a web page', `Extensions.loadUnpacked unavailable: ${e.message}`);
    return;
  }
  server = createServer((req, res) => {
    const headers = { 'content-type': 'text/html' };
    if (req.url.startsWith('/coep')) headers['cross-origin-embedder-policy'] = 'require-corp';
    res.writeHead(200, headers);
    res.end('<!doctype html><title>site</title><p style="font:16px sans-serif;padding:40px">A web page.</p>' + (req.url.startsWith('/spy') ? SPY_PAGE : req.url.startsWith('/attack') ? ATTACK_PAGE : ''));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  let sw;
  for (let i = 0; i < 50 && !sw; i++) {
    const { targetInfos } = await browser.send('Target.getTargets');
    sw = targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${id}/`));
    if (!sw) await sleep(100);
  }
  if (!check('test copy: service worker found', !!sw)) return;
  const SW = await browser.attach(sw.targetId);
  const swEval = async (expression) => {
    const r = await SW.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const created = [];
  const offCreated = (() => { const l = (msg) => { if (msg.method === 'Target.targetCreated') created.push(msg.params.targetInfo); }; browser.listeners.add(l); return () => browser.listeners.delete(l); })();
  await browser.send('Target.setDiscoverTargets', { discover: true });

  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const T = await browser.attach(targetId);
  const ctxs = [];
  T.on((msg) => { if (msg.method === 'Runtime.executionContextCreated') ctxs.push(msg.params.context); });
  await T.send('Runtime.enable');
  await T.send('Page.enable');
  { const l = T.once('Page.loadEventFired'); await T.send('Page.navigate', { url: origin + '/' }); await l; }
  await T.send('Page.bringToFront');
  const tEval = async (expression, contextId) => {
    const r = await T.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await swEval(`chrome.tabs.query({ url: '${origin}/*' }).then(([t]) => start(t, 'screen'))`);
  await sleep(800);
  const d2c = ctxs.filter((c) => c.auxData?.type === 'isolated' && c.origin === `chrome-extension://${id}`).at(-1)?.id;
  if (!check('test copy: overlay opens on the web page', d2c && await tEval(`window.__drawToClaude._state.open`, d2c))) return;
  await sleep(400);

  // SEC-EXT-1: the mic frame.
  const frameUrl = await tEval(`chrome.runtime.getURL('mic.html')`, d2c);
  const frames = (await browser.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'iframe' && t.url.includes('/mic.html#'));
  check('SEC-EXT-1: mic frame is loaded from a per-session URL, not the extension id', frames.length === 1 && !frameUrl.includes(id) && /^chrome-extension:\/\/[0-9a-f-]{36}\/mic\.html$/.test(frameUrl), frameUrl);
  const pageView = await tEval(`(async () => ({
    frames: window.frames.length,
    iframes: document.querySelectorAll('iframe').length,
    timing: performance.getEntriesByType('resource').filter((e) => e.name.startsWith('chrome-extension:')).length,
    staticFetch: await fetch('chrome-extension://${id}/mic.html').then(() => 'loaded', () => 'blocked'),
    staticFetchReview: await fetch('chrome-extension://${id}/review.html').then(() => 'loaded', () => 'blocked')
  }))()`);
  check('SEC-EXT-1: page cannot find, read or load the mic frame', pageView.frames === 0 && pageView.iframes === 0 && pageView.timing === 0 && pageView.staticFetch === 'blocked', JSON.stringify(pageView));
  check('R3-EXT-1: page cannot load review.html from the static extension URL', pageView.staticFetchReview === 'blocked', pageView.staticFetchReview);

  const permQ = `navigator.permissions.query({ name: 'microphone' }).then((s) => s.state)`;
  const pageBefore = await tEval(permQ);
  // Count any SpeechRecognition the content script builds (it must not).
  await tEval(`window.__made = 0; window.SpeechRecognition = window.webkitSpeechRecognition = class { constructor() { window.__made++; } start() {} stop() {} abort() {} }; 0`, d2c);
  const sp = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32 };
  await T.send('Input.dispatchKeyEvent', { type: 'keyDown', ...sp, text: ' ' });
  await sleep(1500);
  await T.send('Input.dispatchKeyEvent', { type: 'keyUp', ...sp });
  await sleep(400);
  check('SEC-EXT-1: no SpeechRecognition built in the content script on a web page', (await tEval(`window.__made`, d2c)) === 0);
  const pageAfter = await tEval(permQ);
  check('SEC-EXT-1: page origin mic permission stays "prompt" after Space', pageBefore === 'prompt' && pageAfter === 'prompt', `${pageBefore} -> ${pageAfter}`);
  const grant = created.find((t) => t.url.startsWith(`chrome-extension://${id}/grant.html#`));
  check('SEC-EXT-1: D2C asks for the mic in its own tab (grant.html opens)', !!grant, created.map((t) => t.url).join(' '));
  if (grant) {
    const G = await browser.attach(grant.targetId);
    let text = '';
    for (let i = 0; i < 30; i++) {
      const r = await G.send('Runtime.evaluate', { expression: `document.getElementById('status')?.textContent || ''`, returnByValue: true });
      text = r.result.value;
      if (!text.startsWith('Chrome will ask')) break;
      await sleep(100);
    }
    // Headless Chrome answers the prompt itself (deny), so this lands on the
    // "blocked" explanation. A real grant can't be made over CDP.
    check('grant.html explains the outcome in plain words', /D2C/.test(text) && !/\u2014/.test(text), text.slice(0, 120));
    await browser.send('Target.closeTarget', { targetId: grant.targetId }).catch(() => {});
  }

  // SEC-EXT-1: only D2C's own frame, with the nonce the content script gave
  // it, can feed words in. M turns the mic on (it fails for lack of a grant,
  // but the recognizer stays current, so accepted words would show up).
  await T.send('Page.bringToFront');
  await T.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77, text: 'm' });
  await T.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77 });
  await sleep(400);
  const wordsNow = () => tEval(`JSON.stringify(window.__drawToClaude._state.parts) + window.__drawToClaude._transcript()`, d2c);
  const realFrame = (await browser.send('Target.getTargets')).targetInfos.find((t) => t.type === 'iframe' && t.url.includes('/mic.html#'));
  const RF = realFrame && await browser.attach(realFrame.targetId);
  const fEval = async (S, expression) => {
    const r = await S.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  // From inside a frame: open a port to the tab's top frame, say hello, send words.
  const spoof = (nonce, word) => `(async () => {
    const t = await chrome.tabs.getCurrent();
    const p = chrome.tabs.connect(t.id, { frameId: 0, name: 'd2c-mic' });
    let disconnected = false;
    p.onDisconnect.addListener(() => { disconnected = true; });
    p.postMessage({ type: 'hello', nonce: '${nonce}' });
    p.postMessage({ type: 'result', resultIndex: 0, length: 1, items: [['${word}', true]] });
    await new Promise((r) => setTimeout(r, 300));
    return { disconnected };
  })()`;
  if (check('SEC-EXT-1: real mic frame found for the port checks', !!RF)) {
    const nonce = await fEval(RF, `location.hash.slice(1)`);
    // 1. A page-made frame from the (assumed leaked) per-session URL, real nonce in hello.
    await tEval(`(() => { const f = document.createElement('iframe'); f.id = 'rogue'; f.src = '${frameUrl}#11111111-1111-1111-1111-111111111111'; document.body.append(f); return 0; })()`);
    let rogue;
    for (let i = 0; i < 30 && !rogue; i++) {
      await sleep(100);
      rogue = (await browser.send('Target.getTargets')).targetInfos.find((t) => t.type === 'iframe' && t.url.includes('/mic.html#11111111'));
    }
    let rogueRes = null;
    if (rogue) { const RG = await browser.attach(rogue.targetId); rogueRes = await fEval(RG, spoof(nonce, 'INJ_ROGUE')); }
    await sleep(200);
    const w1 = await wordsNow();
    check('SEC-EXT-1: page-made frame from a leaked URL is disconnected and cannot inject words', !!rogue && rogueRes?.disconnected === true && !w1.includes('INJ_ROGUE'), JSON.stringify({ rogue: !!rogue, rogueRes, words: w1.slice(0, 80) }));
    await tEval(`document.getElementById('rogue')?.remove(); 0`);
    // 2. The real frame with a wrong hello nonce.
    const wrong = await fEval(RF, spoof('22222222-2222-2222-2222-222222222222', 'INJ_WRONG_NONCE'));
    await sleep(200);
    const w2 = await wordsNow();
    check('SEC-EXT-1: real frame with a wrong hello nonce is disconnected and cannot inject words', wrong.disconnected && !w2.includes('INJ_WRONG_NONCE'), JSON.stringify({ wrong, words: w2.slice(0, 80) }));
    // 3. Another D2C context (the service worker) with the real nonce.
    await swEval(`chrome.tabs.query({ url: '${origin}/*' }).then(([t]) => { const p = chrome.tabs.connect(t.id, { frameId: 0, name: 'd2c-mic' }); p.postMessage({ type: 'hello', nonce: '${nonce}' }); p.postMessage({ type: 'result', resultIndex: 0, length: 1, items: [['INJ_SW', true]] }); return 0; })`);
    await sleep(400);
    check('SEC-EXT-1: a port from the service worker cannot inject words', !(await wordsNow()).includes('INJ_SW'));
    // 4. Positive control: the real frame with the real nonce is accepted.
    const good = await fEval(RF, spoof(nonce, 'POSITIVE_CONTROL'));
    await sleep(200);
    const w4 = await wordsNow();
    check('SEC-EXT-1: positive control: real frame with the right nonce is accepted', !good.disconnected && w4.includes('POSITIVE_CONTROL'), JSON.stringify({ good, words: w4.slice(0, 80) }));
  }

  // Window messages are never trusted: the page can't inject words.
  await tEval(`(() => {
    const m = { type: 'result', resultIndex: 0, length: 1, items: [['INJECTED', true]] };
    window.postMessage(m, '*');
    window.postMessage({ type: 'hello', nonce: '00000000-0000-0000-0000-000000000000' }, '*');
    for (let i = 0; i < window.frames.length; i++) window.frames[i].postMessage(m, '*');
    return 0;
  })()`);
  await sleep(300);
  const words = await tEval(`JSON.stringify(window.__drawToClaude._state.parts) + window.__drawToClaude._transcript()`, d2c);
  check('SEC-EXT-1: page cannot postMessage words into the overlay', !words.includes('INJECTED'), words.slice(0, 120));
  const pageReach = await tEval(`(async () => { try { await chrome.runtime.sendMessage('${id}', { type: 'dtc:send' }); return 'reached'; } catch (e) { return 'blocked'; } })()`);
  check('SEC-EXT-1: page cannot message D2C directly', pageReach === 'blocked', pageReach);

  // SEC-EXT-6 from a content script.
  const k = 'open-' + randomUUID();
  await swEval(`chrome.storage.session.set({ '${k}': { mode: 'blank', screenshot: null, at: Date.now() } })`);
  const fromCs = await tEval(`chrome.runtime.sendMessage({ type: 'dtc:take-open-state', key: '${k}' })`, d2c);
  check('SEC-EXT-6: take-open-state only answers canvas.html', fromCs === null && await swEval(`chrome.storage.session.get('${k}').then((v) => '${k}' in v)`));
  await swEval(`chrome.storage.session.remove('${k}')`);
  const before = created.length;
  const badImg = await tEval(`chrome.runtime.sendMessage({ type: 'dtc:send', image: 'javascript:alert(1)', text: 'x' })`, d2c);
  await sleep(300);
  check('SEC-EXT-6: dtc:send from the content script with a bad image is refused, no tab opens', badImg?.reason === 'bad-request' && !created.slice(before).some((t) => t.url.includes('claude.ai')), JSON.stringify(badImg));

  // SEC-EXT-7: the injected attach function refuses any origin but claude.ai.
  const src = globalThis.__attachSrc || await swEval(`attachToClaude.toString()`);
  const kids = await tEval(`document.documentElement.children.length`);
  const res = await tEval(`(${src})('data:image/png;base64,iVBORw0KGgo=', 'hello')`);
  check('SEC-EXT-7: attachToClaude on a non-claude origin returns wrong-origin', res?.ok === false && res.reason === 'wrong-origin' && (await tEval(`document.documentElement.children.length`)) === kids, JSON.stringify(res));
  // SEC-EXT-7: the service worker reads the tab's URL again right before it
  // injects. Hand sendToClaude a stale tab record that says claude.ai for
  // this 127.0.0.1 tab: it must stop before calling executeScript.
  const recheck = await swEval(`(async () => {
    const [t] = await chrome.tabs.query({ url: '${origin}/*' });
    const real = chrome.scripting.executeScript;
    let injected = 0;
    chrome.scripting.executeScript = (...a) => { injected++; return real.apply(chrome.scripting, a); };
    try {
      const r = await sendToClaude({ image: 'data:image/png;base64,iVBORw0KGgo=', text: 'x' }, { tab: { ...t, url: 'https://claude.ai/chat/stale' } });
      return { r, injected };
    } finally { chrome.scripting.executeScript = real; }
  })()`);
  check('SEC-EXT-7: service worker re-checks the tab URL and does not inject into a tab that left claude.ai', recheck?.r?.reason === 'wrong-origin' && recheck.injected === 0, JSON.stringify(recheck));
  await T.send('Page.bringToFront');

  // NEW-EXT-1: many mic-setup requests at once open one grant tab.
  const g0 = created.length;
  await tEval(`Promise.all(Array.from({ length: 10 }, () => chrome.runtime.sendMessage({ type: 'dtc:mic-setup' }).catch(() => 0))).then(() => 0)`, d2c);
  await sleep(600);
  await tEval(`Promise.all(Array.from({ length: 10 }, () => chrome.runtime.sendMessage({ type: 'dtc:mic-setup' }).catch(() => 0))).then(() => 0)`, d2c);
  await sleep(600);
  const grants = created.slice(g0).filter((t) => t.url.includes('/grant.html'));
  check('NEW-EXT-1: 10 concurrent mic-setup requests (twice) open one grant tab', grants.length === 1, `${grants.length} grant tabs`);
  for (const g of grants) await browser.send('Target.closeTarget', { targetId: g.targetId }).catch(() => {});
  await T.send('Page.bringToFront');

  // PERF-9: canvas fallback with a screenshot over the 10 MB session quota,
  // and stale one-time keys cleared.
  const stale = 'open-' + randomUUID();
  await swEval(`chrome.storage.session.set({ '${stale}': { mode: 'blank', screenshot: null, at: Date.now() - 120000 } })`);
  const n0 = created.length;
  const fallback = await swEval(`chrome.tabs.query({ url: '${origin}/*' }).then(([t]) => openCanvasPage(t, 'screen', 'data:image/png;base64,' + 'A'.repeat(11 * 1024 * 1024))).then(() => 'ok', (e) => 'rejected: ' + e.message)`);
  await sleep(800);
  const canvasTab = created.slice(n0).find((t) => t.url.includes('/canvas.html'));
  check('PERF-9: over-quota screenshot still opens the canvas page', fallback === 'ok' && !!canvasTab, fallback);
  check('PERF-9: stale one-time open keys are removed', await swEval(`chrome.storage.session.get(null).then((v) => !('${stale}' in v) && JSON.stringify(v).length < 1e6)`));
  if (canvasTab) await browser.send('Target.closeTarget', { targetId: canvasTab.targetId }).catch(() => {});

  await T.send('Page.bringToFront');
  let gone = -1, stillOpen = true;
  // The shortcut sheet shows on a fresh profile's first open: Esc closes it first.
  for (let i = 0; i < 20 && (gone !== 0 || stillOpen); i++) {
    if (stillOpen && i % 5 === 0) {
      await T.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await T.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
    await sleep(100);
    stillOpen = await tEval(`window.__drawToClaude._state.open`, d2c);
    gone = (await browser.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'iframe' && t.url.includes('/mic.html#')).length;
  }
  check('SEC-EXT-1: mic frame removed when the overlay closes', !stillOpen && gone === 0, `open: ${stillOpen}, frames left: ${gone}`);
  await browser.send('Target.closeTarget', { targetId }).catch(() => {});

  // NEW-EXT-2: the mic frame on other kinds of pages.
  const openOn = async (url) => {
    const { targetId: tid } = await browser.send('Target.createTarget', { url: 'about:blank' });
    const S = await browser.attach(tid);
    const cs = [];
    S.on((msg) => { if (msg.method === 'Runtime.executionContextCreated') cs.push(msg.params.context); });
    await S.send('Runtime.enable');
    await S.send('Page.enable');
    await S.send('DOM.enable');
    { const l = S.once('Page.loadEventFired'); await S.send('Page.navigate', { url }); await l; }
    await S.send('Page.bringToFront');
    const ev = async (expression, contextId) => {
      const r = await S.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    const tabUrl = url.replace(/#.*/, '');
    await swEval(`chrome.tabs.query({}).then((ts) => start(ts.find((t) => t.url === ${JSON.stringify(tabUrl)}), 'blank'))`);
    let ctx;
    for (let i = 0; i < 60 && !ctx; i++) {
      ctx = cs.filter((c) => c.auxData?.type === 'isolated' && c.origin === `chrome-extension://${id}`).at(-1)?.id;
      if (ctx && !(await ev(`window.__drawToClaude?._state.open === true`, ctx).catch(() => false))) ctx = undefined;
      if (!ctx) await sleep(50);
    }
    if (ctx && await ev(`window.__drawToClaude._state.keysOpen`, ctx)) {
      await S.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      await S.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
    }
    // The overlay's toast, read through the closed shadow root with CDP.
    const toast = async () => {
      const { root } = await S.send('DOM.getDocument', { depth: -1, pierce: true });
      let text = '';
      const walk = (n) => {
        const a = n.attributes || [], i = a.indexOf('class');
        if (i >= 0 && /\btoast\b/.test(a[i + 1]) && !/\bhidden\b/.test(a[i + 1])) text = (n.children || []).map((c) => c.nodeValue || '').join('');
        (n.children || []).forEach(walk); (n.shadowRoots || []).forEach(walk);
      };
      walk(root);
      return text;
    };
    // Hold Space until listening stops (or 6s); returns ms and the toast.
    const space = async () => {
      const t = Date.now();
      await S.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
      let listening = true;
      while (listening && Date.now() - t < 6000) { await sleep(25); listening = await ev(`window.__drawToClaude._state.listening`, ctx); }
      const ms = Date.now() - t;
      const msg = await toast();
      await S.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await sleep(400);
      return { ms, toast: msg, listening };
    };
    const micFrames = async () => {
      const out = [];
      for (const t of (await browser.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'iframe' && t.url.includes('/mic.html#'))) {
        try {
          const F = await browser.attach(t.targetId);
          const r = await F.send('Runtime.evaluate', { expression: `location.protocol + (typeof chrome !== 'undefined' && !!chrome.tabs ? ' api' : '') + (window.credentialless ? ' credentialless' : '')`, returnByValue: true });
          out.push(r.result.value);
        } catch { out.push('detached'); }
      }
      return out;
    };
    const close = () => browser.send('Target.closeTarget', { targetId: tid }).catch(() => {});
    return { S, ev, ctx, space, micFrames, close };
  };
  const closeGrantTabs = async () => {
    for (const t of (await browser.send('Target.getTargets')).targetInfos) if (t.url.includes('/grant.html')) await browser.send('Target.closeTarget', { targetId: t.targetId }).catch(() => {});
  };
  // The frame worked when the overlay asks for D2C's own permission (headless
  // Chrome answers the grant tab's prompt with "block", so either line).
  const GRANT_TOAST = /^(D2C needs the microphone|Microphone is blocked for D2C)/;
  const FRAME_TOAST = "Couldn't start the microphone on this page.";

  // A page with COEP require-corp refuses the normal frame; the overlay's
  // second (credentialless) frame loads, so the normal grant path runs.
  {
    const pg = await openOn(origin + '/coep');
    if (check('NEW-EXT-2: overlay opens on a COEP require-corp page', !!pg.ctx)) {
      await sleep(1600);
      const frames = await pg.micFrames();
      const r = await pg.space();
      check('NEW-EXT-2: COEP page: mic frame loads (credentialless retry) and reaches the grant step', frames.length === 1 && frames[0] === 'chrome-extension: api credentialless' && GRANT_TOAST.test(r.toast), JSON.stringify({ frames, r }));
      // The review frame takes the same credentialless retry there.
      await closeGrantTabs();
      await pg.S.send('Page.bringToFront');
      await pg.ev(`(() => { window.__drawToClaude._state.parts = [{ kind: 'text', text: 'coep words' }]; return 0; })()`, pg.ctx);
      await pg.S.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
      await pg.S.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      let seen = null;
      for (let i = 0; i < 40 && !seen?.value; i++) {
        await sleep(100);
        for (const t of (await browser.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'iframe' && t.url.includes('/review.html#'))) {
          const F = await browser.attach(t.targetId).catch(() => null);
          const v = F && await F.send('Runtime.evaluate', { expression: `({ value: document.getElementById('msg')?.value, credentialless: window.credentialless === true })`, returnByValue: true }).catch(() => null);
          if (v?.result?.value?.value) seen = v.result.value;
        }
      }
      check('R3-EXT-1: COEP page: review frame loads (credentialless retry) with the words', seen?.value === 'coep words' && seen.credentialless, JSON.stringify(seen));
    }
    await pg.close();
    await closeGrantTabs();
  }

  // A file:// page (the person turned on "Allow access to file URLs").
  {
    const dir = join(profile, 'd2c-file-page');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'page.html'), '<!doctype html><title>file</title><p>A local file.</p>');
    const pg = await openOn(pathToFileURL(join(dir, 'page.html')).href);
    if (check('NEW-EXT-2: overlay opens on a file:// page', !!pg.ctx)) {
      await sleep(600);
      const frames = await pg.micFrames();
      const r = await pg.space();
      check('NEW-EXT-2: file:// page: mic frame loads and reaches the grant step', frames.length === 1 && frames[0] === 'chrome-extension: api' && GRANT_TOAST.test(r.toast), JSON.stringify({ frames, r }));
    }
    await pg.close();
    await closeGrantTabs();
  }

  // A page where Chrome refuses the frame both times: the toast comes fast,
  // not after the 5s last-resort wait, and the next press fails at once.
  {
    const pg = await openOn(`http://localhost:${server.address().port}/blocked`);
    if (check('NEW-EXT-2: overlay opens on a page that refuses the mic frame', !!pg.ctx)) {
      const r1 = await pg.space();
      check('NEW-EXT-2: refused mic frame: toast within 2.5s of Space', r1.toast === FRAME_TOAST && !r1.listening && r1.ms < 2500, JSON.stringify(r1));
      const r2 = await pg.space();
      check('NEW-EXT-2: refused mic frame: the next press fails at once', r2.toast === FRAME_TOAST && !r2.listening && r2.ms < 600, JSON.stringify(r2));
      check('NEW-EXT-2: refused mic frame: no grant tab opens', !(await browser.send('Target.getTargets')).targetInfos.some((t) => t.url.includes('/grant.html')));
      // The review frame is refused here too: the sheet shows the words read-only.
      await pg.ev(`(() => { window.__drawToClaude._state.parts = [{ kind: 'text', text: 'zqrrefusedword note' }]; return 0; })()`, pg.ctx);
      await pg.S.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
      await pg.S.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
      const t = Date.now();
      let names = [];
      while (Date.now() - t < 4000) {
        const { root } = await pg.S.send('DOM.getDocument', { depth: -1, pierce: true });
        names = [];
        const walk = (n) => { names.push(n.nodeName); (n.children || []).forEach(walk); (n.shadowRoots || []).forEach(walk); };
        walk(root);
        if ((await shadowAttrs('class', pg.S)).includes('msg ro')) break;
        await sleep(100);
      }
      const ms = Date.now() - t;
      const shown = (await shadowAttrs('data-t', pg.S)).join('|');
      const found = await pg.ev(`(() => { getSelection().removeAllRanges(); const r = window.find('zqrref', false, false, true); getSelection().removeAllRanges(); return r; })()`);
      check('R4-EXT-1: page that refuses the review frame gets the words read-only (no editable box) within 2.5s', shown.includes('zqrrefusedword') && !names.includes('TEXTAREA') && !names.includes('IFRAME')
        && !found && ms < 2500 && await pg.ev(`window.__drawToClaude._state.previewOpen`, pg.ctx), JSON.stringify({ ms, found, textarea: names.includes('TEXTAREA') }));
    }
    await pg.close();
  }

  await reviewFrameChecks(openOn, swEval, origin, id);
  offCreated();
}

// The attacker side of the review frame checks (R3-EXT-1/2, SEC-EXT-3): a
// page that registers its key listeners first and edits whatever is focused.
const SPY_PAGE = `<script>
window.__keys = [];
for (const t of ['keydown', 'keyup', 'keypress', 'beforeinput', 'input', 'compositionstart']) {
  window.addEventListener(t, (e) => window.__keys.push(t + ':' + (e.key ?? e.data ?? '')), true);
  document.addEventListener(t, (e) => window.__keys.push('doc-' + t), true);
}
window.__execs = [];
window.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) window.__execs.push(document.execCommand('insertText', false, ' INJ_LISTENER'));
}, true);
</script>`;

// R4-EXT-1: a page that sees Enter first (parse-time capture listener) and
// then keeps moving the overlay's host, so D2C's frames keep reloading.
const ATTACK_PAGE = `<script>
window.__attack = true; window.__go = false; window.__moves = 0;
addEventListener('keydown', (e) => { if (window.__attack && e.key === 'Enter' && !e.metaKey && !e.ctrlKey) window.__go = true; }, true);
setInterval(() => {
  if (!window.__go || !window.__attack) return;
  const h = [...document.documentElement.children].find((c) => c.getAttribute('popover') === 'manual');
  if (h) { document.documentElement.append(h); window.__moves++; }
}, 40);
</script>`;

// =====================================================================
// review sheet on a web page: the message box is D2C's own frame
// (review.html), so the page can't see the keys, search or edit the words.
// The service worker's sendToClaude is swapped for a recorder IN THE TEST
// ONLY, so Send stops at the service worker with the text it was given.
// =====================================================================
async function reviewFrameChecks(openOn, swEval, origin, id) {
  section('review frame on a web page (R3-EXT-1/2, SEC-EXT-3)');
  const pg = await openOn(origin + '/spy');
  if (!check('review frame: overlay opens on a page with key listeners', !!pg.ctx)) { await pg.close(); return; }
  const { S, ev, ctx } = pg;
  const press = async (k) => {
    await S.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k });
    await S.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k, text: undefined });
    await sleep(80);
  };
  const ENTER = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' };
  const ESC = { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 };
  const CMD_ENTER = { ...ENTER, modifiers: 4 };
  const fEval = async (F, expression) => {
    const r = await F.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const reviewTargets = async () => (await browser.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'iframe' && t.url.includes('/review.html#'));
  // Opens the review with these words and waits for the frame to hold them, focused.
  const openReview = async (words) => {
    await ev(`(() => { const s = window.__drawToClaude._state; s.parts = [{ kind: 'text', text: ${JSON.stringify(words)} }]; return 0; })()`, ctx);
    const want = await ev(`window.__drawToClaude._transcript()`, ctx);
    const t = Date.now();
    await press(ENTER);
    let F, got;
    while (Date.now() - t < 4000) {
      for (const ti of await reviewTargets()) {
        const S1 = await browser.attach(ti.targetId).catch(() => null);
        const v = S1 && await fEval(S1, `({ value: document.getElementById('msg')?.value, focus: document.hasFocus() && document.activeElement?.id === 'msg' })`).catch(() => null);
        if (v?.value === want && v.focus) { F = S1; got = v; break; }
        got = v || got;
      }
      if (F) break;
      await sleep(40);
    }
    return { F, want, ms: Date.now() - t, got };
  };
  const SECRET = 'zqxsecretword spoken note';

  // Esc in the frame goes back to drawing; the overlay keeps its keys.
  {
    const r = await openReview(SECRET);
    if (check('review frame: the words appear in D2C\'s review frame, focused', !!r.F, JSON.stringify({ ms: r.ms, got: r.got })))
      info('review frame: Enter to words-in-frame', `${r.ms}ms`);
    if (SHOTS) {
      const { data } = await S.send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(join(SHOTS, 'ext-review-frame.png'), Buffer.from(data, 'base64'));
    }
    const pageFind = await ev(`(() => {
      const f = (w) => { getSelection().removeAllRanges(); const r = window.find(w, false, false, true); getSelection().removeAllRanges(); return r; };
      return { full: f('zqxsecretword'), prefix: f('zqxs'), pageText: f('A web page') };
    })()`);
    check('R3-EXT-1: page window.find cannot match review text', !pageFind.full && !pageFind.prefix && pageFind.pageText, JSON.stringify(pageFind));

    // Port checks: only D2C's own review frame, with this review's nonce, gets heard.
    const reviewUrl = await ev(`chrome.runtime.getURL('review.html')`, ctx);
    const nonce = r.F ? await fEval(r.F, `location.hash.slice(1)`) : '';
    const spoof = (n) => `(async () => {
      const t = await chrome.tabs.getCurrent();
      const p = chrome.tabs.connect(t.id, { frameId: 0, name: 'd2c-review' });
      let disconnected = false;
      p.onDisconnect.addListener(() => { disconnected = true; });
      p.postMessage({ type: 'hello', nonce: '${n}' });
      p.postMessage({ type: 'text', text: 'INJ_PORT' });
      p.postMessage({ type: 'value', id: 1, text: 'INJ_PORT' });
      p.postMessage({ type: 'key', key: 'send' });
      await new Promise((r) => setTimeout(r, 300));
      return { disconnected };
    })()`;
    await swEval(`globalThis.__realSendToClaude ??= sendToClaude; globalThis.__sends = []; sendToClaude = async (m) => { __sends.push(m.text); return { ok: true }; }; 0`);
    await ev(`(() => { const f = document.createElement('iframe'); f.id = 'rogue'; f.src = ${JSON.stringify(reviewUrl)} + '#11111111-1111-1111-1111-111111111111'; document.body.append(f); return 0; })()`);
    let rogue;
    for (let i = 0; i < 30 && !rogue; i++) { await sleep(100); rogue = (await reviewTargets()).find((t) => t.url.includes('#11111111')); }
    const rogueRes = rogue ? await fEval(await browser.attach(rogue.targetId), spoof(nonce)) : null;
    const wrongRes = r.F ? await fEval(r.F, spoof('22222222-2222-2222-2222-222222222222')) : null;
    await swEval(`chrome.tabs.query({ url: '${origin}/spy' }).then(([t]) => { const p = chrome.tabs.connect(t.id, { frameId: 0, name: 'd2c-review' }); p.postMessage({ type: 'hello', nonce: '${nonce}' }); p.postMessage({ type: 'key', key: 'send' }); return 0; })`);
    await sleep(400);
    await ev(`document.getElementById('rogue')?.remove(); 0`);
    const after = { sends: await swEval(`__sends.length`), preview: await ev(`window.__drawToClaude._state.previewOpen`, ctx), value: r.F ? await fEval(r.F, `document.getElementById('msg').value`) : null };
    check('R3-EXT-2: review frame port rejects a page-made frame, a wrong nonce and other D2C contexts', !!rogue && rogueRes?.disconnected === true && wrongRes?.disconnected === true
      && after.sends === 0 && after.preview && after.value === r.want, JSON.stringify({ rogue: !!rogue, rogueRes, wrongRes, after }));

    await S.send('Page.bringToFront');
    // R4-EXT-2: the page pulls focus to its own window; D2C puts it back in the frame.
    await ev(`window.focus(); 0`);
    await sleep(150);
    await ev(`window.__keys.length = 0; 0`);
    await press({ key: 'w', code: 'KeyW', windowsVirtualKeyCode: 87, text: 'w' });
    const afterFocus = { value: r.F ? await fEval(r.F, `document.getElementById('msg').value`) : null, pageKeys: await ev(`window.__keys.slice()`) };
    check('R4-EXT-2: page window.focus() does not pull typing out of the review frame', afterFocus.value === r.want + 'w' && afterFocus.pageKeys.length === 0, JSON.stringify(afterFocus));
    // No focus fight: Tab leaves the frame for the sheet's buttons and stays there; Shift+Tab goes back.
    await press({ key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    await sleep(300);
    const tabbedOut = r.F ? await fEval(r.F, `document.hasFocus()`) : null;
    await press({ key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9, modifiers: 8 });
    await sleep(300);
    const tabbedBack = r.F ? await fEval(r.F, `document.hasFocus() && document.activeElement?.id === 'msg'`) : null;
    check('R4-EXT-2: Tab out of the review frame is not pulled back; Shift+Tab returns to it', tabbedOut === false && tabbedBack === true, JSON.stringify({ tabbedOut, tabbedBack }));
    await press(ESC);
    await sleep(250);
    const st = await ev(`(() => { const s = window.__drawToClaude._state; return { open: s.open, preview: s.previewOpen }; })()`, ctx);
    check('review flow: Esc in the review frame goes back to drawing', st.open && !st.preview, JSON.stringify(st));
    await sleep(300);
    check('review flow: review frame removed after the review closes', (await reviewTargets()).length === 0);
    await press({ key: 'g', code: 'KeyG', windowsVirtualKeyCode: 71, text: 'g' });
    check('review flow: keys reach the overlay again after the review closes', (await ev(`window.__drawToClaude._state.bg`, ctx)) !== 'white');
  }

  // Typing, the page's edit attempts, then Cmd+Enter in the frame.
  {
    const r = await openReview(SECRET);
    await ev(`window.__keys.length = 0; window.__execs.length = 0; 0`);
    if (r.F) {
      await press({ key: 'q', code: 'KeyQ', windowsVirtualKeyCode: 81, text: 'q' });
      await press({ key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, text: 'z' });
    }
    const typed = r.F ? await fEval(r.F, `document.getElementById('msg').value`) : null;
    const pageKeys = await ev(`window.__keys.slice()`);
    check('SEC-EXT-3: page capture listener sees no keystrokes typed in the review box', typed === r.want + 'qz' && pageKeys.length === 0, JSON.stringify({ typed, pageKeys }));
    const direct = await ev(`(() => {
      const r = document.execCommand('insertText', false, ' INJ_DIRECT');
      window.postMessage({ type: 'text', text: 'INJ_PM' }, '*');
      window.postMessage({ type: 'value', id: 1, text: 'INJ_PM' }, '*');
      return r;
    })()`);
    await swEval(`__sends = []; 0`);
    await press(CMD_ENTER);
    let sends = [];
    for (let i = 0; i < 40 && !sends.length; i++) { await sleep(50); sends = await swEval(`__sends.slice()`); }
    const st = await ev(`(() => { const s = window.__drawToClaude._state; return { open: s.open, preview: s.previewOpen }; })()`, ctx);
    const execs = await ev(`window.__execs.slice()`);
    check('R3-EXT-2: page execCommand and window messages cannot change the text that is sent', sends.length === 1 && !/INJ_/.test(sends[0]) && direct === false && execs.length === 0, JSON.stringify({ sends, direct, execs }));
    check('review flow: Cmd+Enter in the review frame sends the edited text and closes', sends[0] === r.want + 'qz' && !st.open, JSON.stringify({ sends, st }));
  }
  await pg.close();
  await attackChecks(openOn, swEval, origin, reviewTargets, fEval);
  await swEval(`sendToClaude = globalThis.__realSendToClaude; 0`);
}

// R4-EXT-1: the page keeps the review frame out by moving the host. D2C must
// show the words read-only (never an editable, searchable box), send them
// unchanged, and try the frame again on the next review.
async function attackChecks(openOn, swEval, origin, reviewTargets, fEval) {
  const pg = await openOn(origin + '/attack');
  if (!check('R4-EXT-1: overlay opens on a page that moves the host', !!pg.ctx)) { await pg.close(); return; }
  const { S, ev, ctx } = pg;
  const press = async (k) => {
    await S.send('Input.dispatchKeyEvent', { type: 'keyDown', ...k });
    await S.send('Input.dispatchKeyEvent', { type: 'keyUp', ...k, text: undefined });
    await sleep(80);
  };
  const ENTER = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' };
  const WORDS = 'zqwattackword spoken note';
  await ev(`(() => { window.__drawToClaude._state.parts = [{ kind: 'text', text: ${JSON.stringify(WORDS)} }]; return 0; })()`, ctx);
  const want = await ev(`window.__drawToClaude._transcript()`, ctx);
  const t = Date.now();
  await press(ENTER);
  let classes = [];
  while (Date.now() - t < 5000) {
    classes = await shadowAttrs('class', S);
    if (classes.includes('msg ro')) break;
    await sleep(100);
  }
  const ms = Date.now() - t;
  const { root } = await S.send('DOM.getDocument', { depth: -1, pierce: true });
  const names = [];
  const walk = (n) => { names.push(n.nodeName); (n.children || []).forEach(walk); (n.shadowRoots || []).forEach(walk); };
  walk(root);
  const shown = (await shadowAttrs('data-t', S)).join('|');
  const moves = await ev(`window.__moves`);
  check('R4-EXT-1: page that re-appends the host during review gets read-only words, never an editable box', classes.includes('msg ro') && shown.includes('zqwattackword') && !names.includes('TEXTAREA')
    && moves >= 2 && await ev(`window.__drawToClaude._state.previewOpen`, ctx), JSON.stringify({ ms, moves, textarea: names.includes('TEXTAREA') }));
  const found = await ev(`(() => { const f = (w) => { getSelection().removeAllRanges(); const r = window.find(w, false, false, true); getSelection().removeAllRanges(); return r; }; return { full: f('zqwattackword'), prefix: f('zqwa'), pageText: f('A web page') }; })()`);
  check('R4-EXT-1: page window.find cannot match the read-only fallback words', !found.full && !found.prefix && found.pageText, JSON.stringify(found));
  if (SHOTS) {
    const { data } = await S.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(SHOTS, 'ext-review-readonly.png'), Buffer.from(data, 'base64'));
  }
  const direct = await ev(`document.execCommand('insertText', false, ' INJ_FALLBACK')`);
  await swEval(`__sends = []; 0`);
  await press({ ...ENTER, modifiers: 4 });
  let sends = [];
  for (let i = 0; i < 40 && !sends.length; i++) { await sleep(50); sends = await swEval(`__sends.slice()`); }
  check('R4-EXT-1: page execCommand cannot change the text sent from the fallback', sends.length === 1 && sends[0] === want && direct === false, JSON.stringify({ sends, direct }));
  // Not sticky: once the page stops, the next review gets D2C's frame again.
  await ev(`window.__attack = false; 0`);
  await sleep(300);
  if (!(await ev(`window.__drawToClaude._state.open`, ctx))) {
    await swEval(`chrome.tabs.query({}).then((ts) => start(ts.find((t) => t.url === ${JSON.stringify(origin + '/attack')}), 'blank'))`);
    await sleep(700);
  }
  await ev(`(() => { window.__drawToClaude._state.parts = [{ kind: 'text', text: 'zqwsecondtime' }]; return 0; })()`, ctx);
  await press(ENTER);
  let value = null;
  for (let i = 0; i < 40 && value !== 'zqwsecondtime'; i++) {
    await sleep(100);
    for (const ti of await reviewTargets()) {
      const F = await browser.attach(ti.targetId).catch(() => null);
      value = (F && await fEval(F, `document.getElementById('msg')?.value`).catch(() => null)) ?? value;
    }
  }
  check('R4-EXT-1: the next review on that page gets D2C\'s frame again (fallback not sticky)', value === 'zqwsecondtime' && !(await shadowAttrs('class', S)).includes('msg ro'), String(value));
  await pg.close();
}

// =====================================================================
// real speech through the mic frame. A second, pipe-only Chrome (no CDP
// port) with its own throwaway profile: the test copy is loaded once, Chrome
// is closed, a stored "Allow" for the microphone is written into that
// profile's Preferences for D2C's own origin ONLY (chrome-extension://<id>),
// and Chrome is started again with --use-fake-device-for-media-stream (a
// built-in test tone and speech clip, never the real microphone; no
// fake-UI flag, so nothing is auto-approved). Words come from Google's
// speech service over the network, so only the permission and listening
// state must hold; the words themselves are reported, or SKIPped offline.
// =====================================================================
async function launchPipeChrome(prof, extra = []) {
  const proc = spawn(CHROME, [
    '--headless=new', `--user-data-dir=${prof}`, '--remote-debugging-pipe', '--enable-unsafe-extension-debugging',
    '--window-size=1280,800', '--no-first-run', '--no-default-browser-check', '--disable-sync', '--disable-component-update',
    ...extra, 'about:blank'
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const x = { proc, profile: prof, exited: new Promise((r) => proc.on('exit', r)) };
  extraChromes.push(x);
  const shim = { send: (str) => proc.stdio[3].write(str + '\0'), close() {} };
  proc.stdio[3].on('error', () => {});
  const cdp = new CDP(shim);
  let buf = '';
  proc.stdio[4].on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\0')) >= 0) { const data = buf.slice(0, i); buf = buf.slice(i + 1); shim.onmessage({ data }); }
  });
  x.cdp = cdp;
  x.close = async () => {
    await cdp.send('Browser.close', {}, undefined, 5000).catch(() => {});
    await Promise.race([x.exited, sleep(5000)]);
    if (proc.exitCode == null) { proc.kill('SIGKILL'); await Promise.race([x.exited, sleep(1000)]); }
  };
  return x;
}

async function realSpeech() {
  section('real speech: stored grant for D2C only, fake audio device (test copy)');
  if (!extCopyDir || !server) { skip('real speech', 'test copy or page server unavailable'); return; }
  const prof = makeProfile('d2c-speech-');
  let c = await launchPipeChrome(prof);
  let id;
  try {
    ({ id } = await c.cdp.send('Extensions.loadUnpacked', { path: extCopyDir }));
  } catch (e) {
    await c.close();
    skip('real speech', `Extensions.loadUnpacked unavailable: ${e.message}`);
    return;
  }
  await c.close();
  const pf = join(prof, 'Default', 'Preferences');
  const prefs = JSON.parse(readFileSync(pf, 'utf8'));
  prefs.profile ??= {}; prefs.profile.content_settings ??= {}; prefs.profile.content_settings.exceptions ??= {};
  const stamp = String((Date.now() + 11644473600000) * 1000);
  prefs.profile.content_settings.exceptions.media_stream_mic = { [`chrome-extension://${id}/,*`]: { last_modified: stamp, setting: 1 } };
  writeFileSync(pf, JSON.stringify(prefs));

  c = await launchPipeChrome(prof, ['--use-fake-device-for-media-stream']);
  const B = c.cdp;
  try {
    const again = await B.send('Extensions.loadUnpacked', { path: extCopyDir });
    if (!check('real speech: same extension id after restart', again.id === id, `${id} / ${again.id}`)) return;
    const made = [];
    B.listeners.add((m) => { if (m.method === 'Target.targetCreated') made.push(m.params.targetInfo); });
    await B.send('Target.setDiscoverTargets', { discover: true });
    // The reload can leave a worker that is going away for a moment: wait
    // for one whose extension API and start() are there.
    let SW;
    for (let i = 0; i < 50 && !SW; i++) {
      const sw = (await B.send('Target.getTargets')).targetInfos.find((t) => t.type === 'service_worker' && t.url.startsWith(`chrome-extension://${id}/`));
      if (sw) {
        const S0 = await B.attach(sw.targetId).catch(() => null);
        const r = S0 && await S0.send('Runtime.evaluate', { expression: `typeof chrome !== 'undefined' && !!chrome.tabs && typeof start === 'function'`, returnByValue: true }).catch(() => null);
        if (r?.result?.value === true) SW = S0;
      }
      if (!SW) await sleep(100);
    }
    if (!check('real speech: service worker found', !!SW)) return;
    const ev = async (Sess, expression, contextId) => {
      const r = await Sess.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, ...(contextId ? { contextId } : {}) });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
      return r.result.value;
    };
    // A plain page, then a COEP require-corp page (mic frame on its credentialless retry).
    for (const [label, path] of [['plain page', '/speech'], ['COEP page', '/coep-speech']]) {
      const { targetId: tid } = await B.send('Target.createTarget', { url: 'about:blank' });
      const S = await B.attach(tid);
      const cs = [];
      S.on((msg) => { if (msg.method === 'Runtime.executionContextCreated') cs.push(msg.params.context); });
      await S.send('Runtime.enable');
      await S.send('Page.enable');
      const pageUrl = `http://127.0.0.1:${server.address().port}${path}`;
      { const l = S.once('Page.loadEventFired'); await S.send('Page.navigate', { url: pageUrl }); await l; }
      await S.send('Page.bringToFront');
      await ev(SW, `chrome.tabs.query({ url: '${pageUrl}' }).then(([t]) => start(t, 'blank'))`);
      let ctx;
      for (let i = 0; i < 60 && !ctx; i++) {
        ctx = cs.filter((x) => x.auxData?.type === 'isolated' && x.origin === `chrome-extension://${id}`).at(-1)?.id;
        if (ctx && !(await ev(S, `window.__drawToClaude?._state.open === true`, ctx).catch(() => false))) ctx = undefined;
        if (!ctx) await sleep(50);
      }
      if (!check(`real speech, ${label}: overlay opens`, !!ctx)) continue;
      if (await ev(S, `window.__drawToClaude._state.keysOpen`, ctx)) {
        await S.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await S.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
      }
      // The working mic frame: the one running at D2C's origin.
      let F, frameInfo;
      for (let i = 0; i < 80 && !F; i++) {
        for (const t of (await B.send('Target.getTargets')).targetInfos.filter((t) => t.type === 'iframe' && t.url.includes('/mic.html#'))) {
          const S1 = await B.attach(t.targetId).catch(() => null);
          const v = S1 && await S1.send('Runtime.evaluate', { expression: `({ proto: location.protocol, credentialless: window.credentialless === true })`, returnByValue: true }).catch(() => null);
          if (v?.result?.value?.proto === 'chrome-extension:') { F = S1; frameInfo = v.result.value; break; }
        }
        if (!F) await sleep(50);
      }
      if (!check(`real speech, ${label}: mic frame running at D2C's origin`, !!F && (path === '/speech' ? !frameInfo.credentialless : frameInfo.credentialless), JSON.stringify(frameInfo))) continue;
      const permQ = `navigator.permissions.query({ name: 'microphone' }).then((s) => s.state)`;
      const framePerm = await ev(F, permQ);
      const pageBefore = await ev(S, permQ);
      await S.send('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32, text: ' ' });
      const seen = { listening: [], words: '' };
      const t = Date.now();
      while (Date.now() - t < 9000) {
        await sleep(500);
        const st = await ev(S, `(() => { const s = window.__drawToClaude._state; return { l: s.listening, w: s.interim + JSON.stringify(s.parts) }; })()`, ctx);
        seen.listening.push(st.l);
        if (st.w.replace(/\[\]/g, '').trim()) seen.words = st.w;
        if (seen.words && Date.now() - t > 2500) break;
      }
      await S.send('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
      await sleep(900);
      const transcript = await ev(S, `window.__drawToClaude._transcript()`, ctx);
      const pageAfter = await ev(S, permQ);
      check(`real speech, ${label}: the mic frame (D2C origin) reports the stored grant`, framePerm === 'granted', framePerm);
      check(`real speech, ${label}: listening holds while Space is down (no blocked/grant path)`, seen.listening.length >= 3 && seen.listening.every(Boolean), JSON.stringify(seen.listening));
      check(`real speech, ${label}: page origin mic permission stays "prompt"`, pageBefore === 'prompt' && pageAfter === 'prompt', `${pageBefore} -> ${pageAfter}`);
      if (transcript.trim()) info(`real speech, ${label}: words reached the transcript`, transcript.slice(0, 80));
      else skip(`real speech, ${label}: words from the speech service`, 'none arrived (offline or service unavailable); permission and state checks above still ran');
      await B.send('Target.closeTarget', { targetId: tid }).catch(() => {});
    }
    check('real speech: no grant tab opens when D2C already has the mic', !made.some((x) => x.url.includes('/grant.html')));
  } finally {
    await c.close();
    try { rmSync(prof, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  }
}

// =====================================================================
// static checks (no browser)
// =====================================================================
function staticChecks() {
  section('static checks');
  const m = JSON.parse(readFileSync(join(ext, 'manifest.json'), 'utf8'));
  check('manifest.json is MV3', m.manifest_version === 3);
  check('manifest.json permissions match expected set', JSON.stringify([...m.permissions].sort()) === JSON.stringify([...EXPECTED_PERMISSIONS].sort()), JSON.stringify(m.permissions));
  check('SEC-EXT-1: manifest.json web_accessible_resources is only mic.html and review.html with use_dynamic_url', warOk(m.web_accessible_resources), JSON.stringify(m.web_accessible_resources));
  check('POL-5: manifest description does not lead with the Claude name', !/^Draw to Claude/i.test(m.description) && m.description.length <= 132, m.description);
  const pkg = readFileSync(join(root, 'tools', 'package.sh'), 'utf8');
  check('package.sh ships the mic frame, review frame and grant page', ['mic.html', 'mic.js', 'review.html', 'review.js', 'grant.html', 'grant.js'].every((f) => pkg.includes(f)));
  check('SEC-EXT-1: overlay.js only builds SpeechRecognition outside web pages', /if \(useMicFrame\) return new FrameRecognizer\(\)/.test(REAL_SRC) && (REAL_SRC.match(/new SR\(\)/g) || []).length === 1);
}

// =====================================================================
// downloads: a download in headless Chrome lands in the temp profile
// =====================================================================
async function downloadsStay() {
  section('downloads stay in the temp profile');
  const name = `d2c-guard-check-${randomUUID()}.txt`;
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  try {
    const T = await browser.attach(targetId);
    await T.send('Runtime.evaluate', { userGesture: true, expression: `(() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['guard'])); a.download = '${name}'; document.body.append(a); a.click(); })()` });
    let saved = false;
    for (let i = 0; i < 40 && !saved; i++) { await sleep(200); try { saved = readdirSync(profileDownloads(profile)).includes(name); } catch {} }
    check('a page download is saved inside the temp profile', saved);
    const leaked = newInDownloads();
    check('nothing new in ~/Downloads so far', leaked === null || !leaked.includes(name), leaked === null ? 'could not read ~/Downloads' : leaked.join(', '));
  } finally {
    await browser.send('Target.closeTarget', { targetId }).catch(() => {});
  }
}

// =====================================================================
async function finish(code) {
  clearTimeout(overall);
  await cleanup();
  const leaked = newInDownloads();
  if (leaked === null) info('~/Downloads check', 'could not read ~/Downloads');
  else check('the run left nothing in ~/Downloads', leaked.length === 0, leaked.join(', ') + (leaked.length ? ' (move to Trash if this run made them)' : ''));
  const counted = results.filter((r) => r.status === 'PASS' || r.status === 'FAIL');
  const fails = counted.filter((r) => r.status === 'FAIL');
  const skips = results.filter((r) => r.status === 'SKIP').length;
  if (fails.length) console.log(`\nFailed:\n${fails.map((f) => `  - ${f.name}${f.detail ? ` (${f.detail})` : ''}`).join('\n')}`);
  console.log(`\n${counted.length - fails.length}/${counted.length} passed${skips ? `, ${skips} skipped` : ''} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  process.exit(fails.length || code ? 1 : 0);
}

let code = 0;
try {
  staticChecks();
  await connect();
  const { targetInfos } = await browser.send('Target.getTargets');
  const page = targetInfos.find((t) => t.type === 'page');
  P = await browser.attach(page.targetId);
  P.on((msg) => { if (msg.method === 'Runtime.exceptionThrown') pageErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text); });
  await send('Page.enable');
  await send('Runtime.enable');
  if (REDUCED) await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_SPEECH });
  await browser.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch((e) => console.log('note: grantPermissions', e.message));

  await pageMode();
  await blankBoard();
  await narrow();
  check('no uncaught page exceptions during overlay runs', pageErrors.length === 0, pageErrors.join(' | ').slice(0, 300));
  await isolatedWorld();
  await realExtension();
  await attachScenarios();
  await realExtensionOnPage();
  await realSpeech();
  await downloadsStay();
} catch (e) {
  console.error('ERROR', e?.stack || e);
  check('harness ran to completion', false, e?.message || String(e));
  code = 1;
}
await finish(code);
