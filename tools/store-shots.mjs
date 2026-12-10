// Takes the Chrome Web Store screenshots (1280x800) by driving the real
// overlay.js in headless Chrome: real mouse strokes, real keys, and a stand-in
// for speech recognition so the spoken note is the same every time.
//
//   node tools/store-shots.mjs            -> store-assets/*.png
//
// Needs Google Chrome in /Applications and Node 22+ (for the built-in WebSocket).

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { makeProfile } from './chrome-profile.mjs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ext = join(root, 'chrome-extension');
const out = join(root, 'store-assets');
mkdirSync(out, { recursive: true });

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PORT = 9333;
const W = 1280, H = 800;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const profile = makeProfile('d2c-shots-'); // downloads stay inside it
const chrome = spawn(CHROME, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  `--window-size=${W},${H}`, '--hide-scrollbars', '--force-device-scale-factor=1',
  '--no-first-run', '--no-default-browser-check', '--allow-file-access-from-files', 'about:blank'
], { stdio: 'ignore' });

let ws, nextId = 0;
const pending = new Map();
const listeners = [];

async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find((t) => t.type === 'page');
      if (page) {
        ws = new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
        ws.onmessage = (m) => {
          const msg = JSON.parse(m.data);
          if (msg.id && pending.has(msg.id)) {
            const { res, rej } = pending.get(msg.id);
            pending.delete(msg.id);
            msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
          } else if (msg.method) {
            for (const l of listeners) l(msg);
          }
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
async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'evaluate failed');
  return r.result.value;
}

// ---------- input ----------
async function drag(points) {
  const [x0, y0] = points[0];
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0 });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: x0, y: y0, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i < points.length; i++) {
    const [x, y] = points[i];
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
    if (i % 3 === 0) await sleep(8);
  }
  const [x1, y1] = points[points.length - 1];
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x1, y: y1, button: 'left', buttons: 0, clickCount: 1 });
  await sleep(60);
}
// A hand-drawn loop: slightly wobbly, overshoots its start a little.
function loop(cx, cy, rx, ry, turns = 1.08) {
  const pts = [];
  const n = 70;
  for (let i = 0; i <= n; i++) {
    const t = -Math.PI * 0.6 + (i / n) * Math.PI * 2 * turns;
    const wob = 1 + 0.035 * Math.sin(i * 0.7);
    pts.push([cx + rx * wob * Math.cos(t), cy + ry * wob * Math.sin(t)]);
  }
  return pts;
}
function line(x0, y0, x1, y1, n = 24) {
  return Array.from({ length: n + 1 }, (_, i) => [x0 + (x1 - x0) * (i / n), y0 + (y1 - y0) * (i / n)]);
}
const KEYS = {
  Enter: { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 },
  Escape: { key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 },
  '?': { key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8, text: '?' }
};
async function key(k) {
  const d = KEYS[k] || { key: k, code: /\d/.test(k) ? 'Digit' + k : 'Key' + k.toUpperCase(),
    windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), text: k };
  await send('Input.dispatchKeyEvent', { type: 'keyDown', ...d });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...d, text: undefined });
  await sleep(80);
}
const say = (text, final = false) => evaluate(`window.__say(${JSON.stringify(text)}, ${final})`);
async function shot(name) {
  await sleep(450); // let the tray and sheets finish moving
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, name), Buffer.from(data, 'base64'));
  console.log('wrote store-assets/' + name);
}

// Stand-in for Chrome's speech recognition: the script decides what was "said".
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
  window.__say = (t, f) => window.__sr.say(t, f);
})();`;

async function main() {
  await connect();
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_SPEECH });
  const loaded = once('Page.loadEventFired');
  await send('Page.navigate', { url: pathToFileURL(join(ext, 'dev', 'store-page.html')).href });
  await loaded;
  await sleep(300);

  // Where things are on the demo page.
  const box = (sel) => evaluate(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height }; })()`);
  const team = await box('.plan.best');
  const price = await box('.plan.best .price');
  const discount = await box('.faq div:nth-child(2)');

  // The page itself is what the overlay draws on, like the real extension.
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  await evaluate(readFileSync(join(ext, 'overlay.js'), 'utf8') + ';0');
  await evaluate(`window.__drawToClaude.open({ mode: 'screen', screenshot: 'data:image/png;base64,${data}' })`);
  await sleep(300);

  // 1. Draw on the page while talking.
  await key('m');
  await say('Make this');
  await drag(loop(team.x + team.w / 2, team.y + 52, team.w / 2 + 6, 46));
  await say('Make this stand out more,', true);
  await say('and move this');
  await key('3');
  await drag(loop(discount.x + discount.w / 2, discount.y + discount.h / 2, discount.w / 2 + 10, discount.h / 2 + 8));
  await say('and move this up next to');
  await key('a'); await key('2');
  await drag(line(discount.x + 40, discount.y - 6, price.x + price.w + 30, price.y + price.h / 2 + 4, 30));
  await say('and move this up next to the price.', true);
  await key('m');
  await sleep(200);
  await shot('1-draw-while-you-talk.png');

  // 2. The shortcut sheet.
  await key('?');
  await shot('3-shortcuts.png');
  await key('Escape');

  // 3. The review sheet.
  await key('Enter');
  await sleep(400);
  await shot('2-review-and-send.png');
  await key('Escape');
  await key('Escape');

  // 4. A blank board for a quick system sketch.
  await evaluate(`window.__drawToClaude.open({ mode: 'blank' })`);
  await sleep(300);
  await key('g'); // grid
  await key('b'); await key('4');
  const boxes = [[150, 300, 330, 420], [540, 300, 720, 420], [930, 300, 1110, 420]];
  const rect = ([x0, y0, x1, y1]) => line(x0, y0, x1, y1, 16);
  await key('m');
  await say('The app');
  await drag(rect(boxes[0]));
  await say('The app calls the API');
  await drag(rect(boxes[1]));
  await say('The app calls the API, which reads the database');
  await drag(rect(boxes[2]));
  await say('The app calls the API, which reads the database.', true);
  await say('Put a cache');
  await key('1');
  await drag(rect([735, 150, 885, 235]));
  await say('Put a cache in front of it.', true);
  await key('m');
  await key('a'); await key('4');
  await drag(line(338, 360, 532, 360));
  await drag(line(728, 360, 922, 360));
  await sleep(200);
  await shot('4-sketch-on-a-blank-board.png');
}

try {
  await main();
} finally {
  try { ws?.close(); } catch {}
  chrome.kill();
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
