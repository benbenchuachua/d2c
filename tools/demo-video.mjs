// Records the 20-second D2C demo video on a generic, made-up Mac desktop
// (chrome-extension/dev/demo-scene.html): asking Claude about an architecture
// diagram in Chrome, then sketching a backend from the Mac notch. The drawing
// is the real overlay.js with real mouse strokes and keys; speech is scripted.
//
// Smoothness: everything runs SLOW times slower than the final video (page
// animations too), then the frames are sped back up. That gives several
// captured frames per output frame, so the cursor glides instead of stepping.
//
// Sound: every click, key, stroke point and scene cue is logged, mapped to
// video time on the same clock as the frames, and handed to tools/demo-sfx.mjs,
// which synthesizes the effects into a 48 kHz WAV. encode-video.swift muxes it
// as AAC.
//
//   node tools/demo-video.mjs     -> docs/media/d2c-demo.mp4 (+ poster)
//   KEEP_WORK=/some/dir node tools/demo-video.mjs
//     keeps the frames, frames.txt, events.json and sfx.wav there, so the
//     sound can be remixed without recording again:
//     node tools/demo-sfx.mjs dir/events.json dir/sfx.wav
//     swift tools/encode-video.swift dir/frames.txt out.mp4 30 1280 800 dir/sfx.wav
//
// Needs Google Chrome in /Applications, Node 22+, and Swift (for encoding).

import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, copyFileSync } from 'node:fs';
import { seedProfile } from './chrome-profile.mjs';
import { tmpdir } from 'node:os';
import { join, dirname, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'store-assets');
mkdirSync(out, { recursive: true });
// The video lives with the website (docs/, served by GitHub Pages).
const media = join(root, 'docs', 'media');
mkdirSync(media, { recursive: true });
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9334, W = 1280, H = 800, FPS = 30, LENGTH = 20, SLOW = 5;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Serve the project over http so the scene can reach into its page frame.
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.png': 'image/png', '.css': 'text/css' };
const server = createServer((req, res) => {
  const path = normalize(join(root, decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!path.startsWith(root) || !existsSync(path)) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[extname(path)] || 'application/octet-stream' });
  res.end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const keepWork = process.env.KEEP_WORK;
const work = keepWork || mkdtempSync(join(tmpdir(), 'd2c-video-'));
mkdirSync(work, { recursive: true });
seedProfile(join(work, 'profile')); // downloads stay inside it
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${join(work, 'profile')}`,
  `--window-size=${W},${H}`, '--hide-scrollbars', '--force-device-scale-factor=1', '--no-first-run',
  '--no-default-browser-check', 'about:blank'
], { stdio: 'ignore' });

let ws, nextId = 0;
const pending = new Map();
const listeners = [];
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()).find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = (m) => {
          const msg = JSON.parse(m.data);
          if (msg.id && pending.has(msg.id)) {
            const { res, rej } = pending.get(msg.id);
            pending.delete(msg.id);
            msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
          } else if (msg.method) for (const l of listeners) l(msg);
        };
        return;
      }
    } catch {}
    await sleep(200);
  }
  throw new Error('Chrome did not start');
}
const send = (method, params = {}) => new Promise((res, rej) => {
  const id = ++nextId;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params }));
});
const once = (method) => new Promise((res) => {
  const l = (msg) => { if (msg.method === method) { listeners.splice(listeners.indexOf(l), 1); res(msg.params); } };
  listeners.push(l);
});
async function js(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || expression);
  return r.result.value;
}
const inPage = (code) => js(`document.getElementById('page').contentWindow.eval(${JSON.stringify(code)})`);

// ---------- recording ----------
const frames = []; // { t: capture time (s, wall clock), file, got: arrival (ms) }
let recording = false;
// Sound cues, in wall-clock ms; mapped to video time after recording.
const events = [];
const cue = (type, extra = {}) => { if (recording) events.push({ type, wall: Date.now(), ...extra }); };
listeners.push(async (msg) => {
  if (msg.method !== 'Page.screencastFrame') return;
  const { data, metadata, sessionId } = msg.params;
  send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  if (!recording) return;
  const file = join(work, `f${String(frames.length).padStart(5, '0')}.jpg`);
  writeFileSync(file, Buffer.from(data, 'base64'));
  frames.push({ t: metadata.timestamp, file, got: Date.now() });
});

// ---------- time: all durations below are in final-video seconds ----------
let start = 0;
const now = () => (Date.now() - start) / 1000 / SLOW;
const at = async (sec) => { const wait = start + sec * SLOW * 1000 - Date.now(); if (wait > 0) await sleep(wait); };
const pause = (sec) => sleep(sec * SLOW * 1000);

// ---------- input, with a visible cursor ----------
let cx = 900, cy = 600;
let stroke = null; // points of the stroke being drawn, for the pen scratch
async function point(x, y, buttons = 0) {
  cx = x; cy = y;
  await Promise.all([
    send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons, button: buttons ? 'left' : 'none' }),
    js(`scene.cursor(${x.toFixed(1)}, ${y.toFixed(1)})`)
  ]);
  if (stroke && buttons) stroke.points.push([Date.now(), +x.toFixed(1), +y.toFixed(1)]);
}
// Minimum-jerk easing: how a hand speeds up and settles.
const ease = (p) => p * p * p * (10 - 15 * p + 6 * p * p);
// Run fn(progress 0..1) for `sec` of video time, as often as Chrome keeps up.
async function over(sec, fn) {
  const t0 = Date.now(), ms = sec * SLOW * 1000;
  for (;;) {
    const p = Math.min(1, (Date.now() - t0) / ms);
    await fn(p);
    if (p >= 1) break;
    await sleep(4);
  }
}
// Glide along a slight arc, like a wrist, not a ruler.
async function glide(x, y, sec) {
  const x0 = cx, y0 = cy, dx = x - x0, dy = y - y0, len = Math.hypot(dx, dy) || 1;
  const bend = Math.min(60, len * 0.12);
  const mx = (x0 + x) / 2 - (dy / len) * bend, my = (y0 + y) / 2 + (dx / len) * bend;
  await over(sec, (p) => {
    const e = ease(p), u = 1 - e;
    return point(u * u * x0 + 2 * u * e * mx + e * e * x, u * u * y0 + 2 * u * e * my + e * e * y);
  });
}
async function press(x, y, type) {
  await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
}
async function click(x, y) {
  await press(x, y, 'mousePressed'); cue('click', { x, y });
  await pause(0.08);
  await press(x, y, 'mouseReleased'); cue('release', { x, y });
}
// Draw along path(u), u from 0 to 1. Gentle ease so strokes start and end softly.
let tool = 'pen';
async function draw(path, sec, glideSec = 0.35) {
  const [x0, y0] = path(0);
  await glide(x0, y0, glideSec);
  await press(x0, y0, 'mousePressed');
  stroke = { type: 'stroke', tool, points: [[Date.now(), x0, y0]] };
  await over(sec, (p) => { const [x, y] = path(0.5 - Math.cos(Math.PI * p) / 2); return point(x, y, 1); });
  const [x1, y1] = path(1);
  await press(x1, y1, 'mouseReleased');
  stroke.points.push([Date.now(), x1, y1]);
  if (recording) events.push(stroke);
  stroke = null;
}
// A hand-drawn loop around a box: a bit more than one turn, slightly wobbly.
const loopAround = (b, pad = 14) => (u) => {
  const t = -Math.PI * 0.75 + u * Math.PI * 2 * 1.1, w = 1 + 0.03 * Math.sin(u * 9);
  return [b.x + b.w / 2 + (b.w / 2 + pad) * w * Math.cos(t), b.y + b.h / 2 + (b.h / 2 + pad * 0.8) * w * Math.sin(t)];
};
// The box tool only needs a diagonal; a slight curve keeps it human.
const diag = (x0, y0, x1, y1) => (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(Math.PI * u) * 10];
const straight = (x0, y0, x1, y1) => (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + Math.sin(Math.PI * u) * 2];

const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
  CmdEnter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, modifiers: 4 }
};
const TOOLS = { p: 'pen', h: 'highlighter', a: 'arrow', b: 'rect', r: 'rect', e: 'eraser' };
// Keys typed together get a small human gap, so each tick lands on its own frame.
async function key(...ks) {
  for (const [i, k] of ks.entries()) {
    if (i) await pause(0.05);
    const d = KEYS[k] || { key: k, code: /\d/.test(k) ? 'Digit' + k : 'Key' + k.toUpperCase(),
      windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), text: k };
    await send('Input.dispatchKeyEvent', { type: 'keyDown', ...d });
    cue(k === 'CmdEnter' ? 'send' : k === 'm' ? 'mic' : 'key', { key: k });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...d, text: undefined });
    if (TOOLS[k]) tool = TOOLS[k];
  }
}

const FAKE_SPEECH = `(() => {
  class FakeSR {
    constructor() { this.results = []; window.__sr = this; }
    start() { this.results = []; setTimeout(() => this.onsoundstart && this.onsoundstart(), 0); }
    stop() { setTimeout(() => { this.onsoundend && this.onsoundend(); this.onend && this.onend(); }, 0); }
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
  // Recording only: open the overlay's shadow root so the script can find Send.
  const attach = Element.prototype.attachShadow;
  Element.prototype.attachShadow = function (o) { return attach.call(this, { ...o, mode: 'open' }); };
  window.__sendAt = () => {
    for (const el of document.querySelectorAll('*')) {
      const b = el.shadowRoot && [...el.shadowRoot.querySelectorAll('button')].find((x) => x.textContent.startsWith('Send to Claude'));
      if (b) { const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }
    }
    return null;
  };
  window.__say = (t, f) => window.__sr.say(t, f);
})();`;

const step = (m) => process.env.VERBOSE && console.log(`[${new Date().toISOString().slice(11, 19)}] ${m}`);

async function main() {
  await connect();
  step('connected');
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Animation.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Browser.grantPermissions', { origin: base, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});
  await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_SPEECH });
  const loaded = once('Page.loadEventFired');
  await send('Page.navigate', { url: `${base}/chrome-extension/dev/demo-scene.html?page=architecture-page.html&url=fieldnote.example/docs/backend/sync` });
  await loaded;
  step('scene loaded');
  for (let i = 0; i < 50 && !(await js(`!!document.getElementById('page').contentDocument?.getElementById('n-db')`)); i++) await sleep(100);
  await sleep(400);

  const overlaySrc = readFileSync(join(root, 'chrome-extension', 'overlay.js'), 'utf8');
  const frame = await js(`(() => { const r = document.getElementById('page').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const node = async (id) => {
    const r = await inPage(`(() => { const r = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
    return { x: r.x + frame.x, y: r.y + frame.y, w: r.w, h: r.h };
  };
  const queue = await node('n-queue'), db = await node('n-db'), workers = await node('n-workers');
  const ext = await js(`scene.rect('ext')`);
  const board = await js(`scene.rect('btn-board')`);
  const { data: pageShot } = await send('Page.captureScreenshot', { format: 'png',
    clip: { x: frame.x, y: frame.y, width: frame.w, height: frame.h, scale: 1 } });
  await inPage(overlaySrc + ';0');
  await js(overlaySrc + ';0');
  await js(`scene.cursor(${cx}, ${cy})`);
  // For measuring smoothness: a pure magenta cursor that's easy to track.
  if (process.env.TRACK_CURSOR) await js(`document.querySelector('#cursor path').setAttribute('fill', '#FF00FF')`);

  // Slow every page animation by the same factor as the script.
  await send('Animation.setPlaybackRate', { playbackRate: 1 / SLOW });
  await send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: W, maxHeight: H, everyNthFrame: 1 });
  await sleep(300);
  recording = true;
  step('recording');
  start = Date.now();

  // ---- Chrome extension: ask about a diagram (0s to 7.9s) ----
  tool = 'pen';
  await js(`scene.caption('Chrome extension <small>ask Claude about any diagram on a page</small>')`);
  await pause(0.25);
  await glide(ext.x + ext.w / 2, ext.y + ext.h / 2, 0.85);
  await js(`scene.pressExt(true)`);
  await click(ext.x + ext.w / 2, ext.y + ext.h / 2);
  await inPage(`window.__drawToClaude.open({ mode: 'screen', screenshot: 'data:image/png;base64,${pageShot}' })`);
  await js(`scene.pressExt(false)`);
  // Mic on (M). The overlay ignores page-made key events (isTrusted), so give
  // the page frame focus and press a real key through CDP.
  await inPage(`window.focus()`);
  await key('m');
  // The fake recognizer exists only once the overlay really started listening.
  if (!(await inPage(`!!window.__sr`))) {
    step('mic did not start; focusing the frame element and pressing M again');
    events.pop();
    await js(`document.getElementById('page').focus()`);
    await key('m');
    if (!(await inPage(`!!window.__sr`))) throw new Error('mic pill did not start (M key not delivered to the page frame)');
  }
  step('mic on (chrome half)');
  await pause(0.2);

  await inPage(`__say('Why does the job queue')`);
  await draw(loopAround(queue), 1.0, 0.45);
  await inPage(`__say('Why does the job queue back up when Postgres')`);
  await key('2', 'b');
  await draw(diag(db.x - 10, db.y - 10, db.x + db.w + 10, db.y + db.h + 10), 0.55);
  await inPage(`__say('Why does the job queue back up when Postgres is slow?', true)`);
  await pause(0.15);
  await inPage(`__say('What are the workers')`);
  await key('h', '3');
  await draw(straight(workers.x + 10, workers.y + 22, workers.x + workers.w - 20, workers.y + 22), 0.5);
  await inPage(`__say('What are the workers doing?', true)`);
  await at(5.5);
  await key('Enter');
  await js(`scene.caption('Chrome extension <small>review it, then ⌘↵ sends it to Claude</small>')`);
  await pause(0.3);
  const send1 = (await inPage(`__sendAt()`)) || { x: 1064 - frame.x, y: 616 - frame.y };
  await glide(send1.x + frame.x, send1.y + frame.y, 0.9);
  await at(7.2);
  await key('CmdEnter');

  step('chrome half done');
  // ---- Mac notch app: sketch a backend (7.9s to 17.9s) ----
  await at(7.9);
  await js(`document.getElementById('page').blur(); window.focus(); scene.caption('Mac notch app <small>sketch a system while you explain it</small>')`);
  await glide(640, 14, 0.8);
  await js(`scene.capsule(true)`);
  cue('whoosh', { x: 640, y: 40 });
  await pause(0.3);
  await glide(board.x + board.w / 2, board.y + board.h / 2, 0.45);
  await js(`scene.hot(true)`);
  await pause(0.45);
  await click(board.x + board.w / 2, board.y + board.h / 2);
  await js(`scene.hot(false); scene.capsule(false)`);
  await js(`window.__drawToClaude.open({ mode: 'blank' })`);
  await js(`scene.raiseCursor()`);
  tool = 'pen';
  await key('g', 'm', 'b', '4');
  if (!(await js(`!!window.__sr`))) throw new Error('mic pill did not start (Mac half)');
  await pause(0.2);

  const Y0 = 330, Y1 = 440, MID = 385;
  await js(`__say('Phones')`);
  await draw(diag(160, Y0, 360, Y1), 0.5, 0.4);
  await js(`__say('Phones send edits')`);
  await key('a');
  await draw(straight(374, MID, 526, MID), 0.4, 0.25);
  await js(`__say('Phones send edits to the API')`);
  await key('b');
  await draw(diag(540, Y0, 740, Y1), 0.5, 0.25);
  await js(`__say('Phones send edits to the API, which writes')`);
  await key('a');
  await draw(straight(754, MID, 906, MID), 0.4, 0.25);
  await js(`__say('Phones send edits to the API, which writes to Postgres')`);
  await key('b');
  await draw(diag(920, Y0, 1120, Y1), 0.5, 0.25);
  await js(`__say('Phones send edits to the API, which writes to Postgres.', true)`);
  await pause(0.15);
  await js(`__say('Where should a cache')`);
  await key('1');
  await draw(diag(570, 170, 710, 250), 0.45, 0.4);
  await js(`__say('Where should a cache go?', true)`);
  await at(15.3);
  await key('Enter');
  await pause(0.3);
  const send2 = (await js(`__sendAt()`)) || { x: 1064, y: 526 };
  await glide(send2.x, send2.y, 0.8);
  await at(17.0);
  await key('CmdEnter');

  step('mac half done');
  // ---- End card ----
  await at(17.5);
  await js(`scene.endcard()`);
  cue('endcard', { x: 640, y: 400 });
  await at(LENGTH + 0.2);
  recording = false;
  await send('Page.stopScreencast');
  console.log(`recorded ${frames.length} frames over ${now().toFixed(1)}s of video time`);

  // Resample to exactly LENGTH seconds at FPS, playing SLOW times faster.
  const t0 = frames[0].t;
  const list = [];
  let j = 0;
  for (let i = 0; i < LENGTH * FPS; i++) {
    const t = t0 + (i / FPS) * SLOW;
    while (j + 1 < frames.length && frames[j + 1].t <= t) j++;
    const k = j + 1 < frames.length && frames[j + 1].t - t < t - frames[j].t ? j + 1 : j; // nearest in time
    list.push(frames[k].file);
  }
  writeFileSync(join(work, 'frames.txt'), list.join('\n'));

  // Sound cues to video time. Frames carry Chrome's capture time (wall clock,
  // seconds); output frame i shows the capture nearest t0 + i / FPS * SLOW. So a
  // cue at wall time w is at video time (w - t0) / SLOW, and it first shows in
  // the first output frame whose capture was taken at or after w.
  const chosen = []; // capture time of the frame each output frame shows
  j = 0;
  for (let i = 0; i < LENGTH * FPS; i++) {
    const t = t0 + (i / FPS) * SLOW;
    while (j + 1 < frames.length && frames[j + 1].t <= t) j++;
    chosen.push(j + 1 < frames.length && frames[j + 1].t - t < t - frames[j].t ? frames[j + 1].t : frames[j].t);
  }
  const vt = (wall) => +((wall / 1000 - t0) / SLOW).toFixed(5);
  const firstFrame = (wall) => { const i = chosen.findIndex((c) => c >= wall / 1000); return i < 0 ? LENGTH * FPS - 1 : i; };
  const lag = frames.map((f) => f.got / 1000 - f.t).sort((a, b) => a - b);
  const log = {
    fps: FPS, length: LENGTH, slow: SLOW, width: W, height: H,
    // Sanity check that Node's clock and Chrome's frame clock agree: how long
    // after its capture time each frame reached Node (wall-clock ms).
    clockCheckMs: { min: +(lag[0] * 1000).toFixed(1), median: +(lag[lag.length >> 1] * 1000).toFixed(1) },
    events: events.map((e) => e.type === 'stroke'
      ? { type: 'stroke', tool: e.tool, t: vt(e.points[0][0]), points: e.points.map(([w, x, y]) => [vt(w), x, y]) }
      : { ...e, wall: undefined, t: vt(e.wall), frame: firstFrame(e.wall) })
  };
  const eventsFile = join(work, 'events.json');
  writeFileSync(eventsFile, JSON.stringify(log, null, 1));
  const wav = join(work, 'sfx.wav');
  execFileSync(process.execPath, [join(root, 'tools', 'demo-sfx.mjs'), eventsFile, wav], { stdio: ['ignore', 'inherit', 'inherit'] });

  execFileSync('swift', [join(root, 'tools', 'encode-video.swift'), join(work, 'frames.txt'),
    join(media, process.env.TRACK_CURSOR ? 'track.mp4' : 'd2c-demo.mp4'), String(FPS), String(W), String(H), wav], { stdio: ['ignore', 'inherit', 'ignore'] });
  if (!process.env.TRACK_CURSOR) {
    // A still for the site and link previews: the Chrome half, all three marks and the full sentence.
    writeFileSync(join(media, 'd2c-demo-poster.jpg'), readFileSync(list[Math.round(5.4 * FPS)]));
    // The same file is the Chrome Web Store promo video (uploaded to YouTube by hand).
    copyFileSync(join(media, 'd2c-demo.mp4'), join(out, 'd2c-promo-video.mp4'));
  }
}

try {
  await main();
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  server.close();
  await sleep(300);
  if (keepWork) rmSync(join(work, 'profile'), { recursive: true, force: true });
  else rmSync(work, { recursive: true, force: true });
}
