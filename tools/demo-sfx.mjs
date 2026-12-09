// Sound effects for the demo video, synthesized from the event log that
// tools/demo-video.mjs writes. No samples, no downloads: oscillators, filtered
// noise and envelopes, mixed into a 48 kHz stereo WAV that is exactly as long
// as the video, then set to about -18 LUFS with true peak under -3 dBTP.
//
//   node tools/demo-sfx.mjs <events.json> <out.wav>
//   node tools/demo-sfx.mjs --measure <file.wav>     (loudness + true peak only)
//
// events.json: { fps, length, width, events: [...] }, all times in video seconds.
//   click / release  mouse press and release on a button (x, y)
//   key              a tool or key press          -> tiny tick
//   mic              M: the voice pill starts     -> mic-on blip
//   whoosh           the notch capsule drops      -> soft whoosh
//   send             Cmd+Return sends             -> two-note chime
//   endcard          the end card's logo draws in -> swell
//   stroke           { tool, points: [[t, x, y], ...] } -> pen scratch that follows speed
// Discrete cues carry `frame`, the first video frame that shows them; the sound
// starts on that frame. Cues that start an animation (whoosh, endcard) follow
// `t`, the animation's own clock, and a release keeps its real gap after the press.

import { readFileSync, writeFileSync } from 'node:fs';

const SR = 48000;
const TARGET_LUFS = -18;
const TP_CEILING = -3.5; // dBTP; stays under the -3 asked for, with room for AAC

// ---------- small DSP kit ----------
// Seeded noise, so every run of the mix is identical.
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 * 2 - 1; };
}
// State-variable filter (topology-preserving), safe to sweep per sample.
function svf() {
  let ic1 = 0, ic2 = 0;
  return (x, fc, q) => {
    const g = Math.tan(Math.PI * Math.min(fc, SR * 0.45) / SR), k = 1 / q;
    const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2;
    const v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2;
    return { low: v2, band: v1, high: x - k * v1 - v2 };
  };
}
const db = (x) => 10 ** (x / 20);
const smoothstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// A mono voice rendered into the stereo mix at a start time, with a pan (-1..1).
function place(mix, start, mono, pan = 0, gain = 1) {
  const i0 = Math.round(start * SR);
  const th = (pan + 1) * Math.PI / 4, gl = Math.cos(th) * Math.SQRT2 * gain, gr = Math.sin(th) * Math.SQRT2 * gain;
  for (let i = 0; i < mono.length; i++) {
    const j = i0 + i;
    if (j < 0 || j >= mix.L.length) continue;
    mix.L[j] += mono[i] * gl; mix.R[j] += mono[i] * gr;
  }
}

// ---------- the sounds ----------
// Button press: a short, dull tap (filtered noise) on a small soft body.
function click(seed, soft = 1) {
  const n = Math.round(0.06 * SR), out = new Float32Array(n), r = rng(seed), f = svf();
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const tap = f(r(), 2600 * soft + 600, 1.1).band * Math.exp(-t / 0.0022);
    const body = Math.sin(2 * Math.PI * 210 * t) * Math.exp(-t / 0.014) * 0.35;
    const edge = Math.sin(2 * Math.PI * 1350 * t) * Math.exp(-t / 0.004) * 0.12;
    out[i] = (tap * 1.6 + body + edge) * Math.min(1, t / 0.0004);
  }
  return out;
}
// Key press: a tiny, high, very short tick. Pitch varies a little per key.
function tick(seed) {
  const n = Math.round(0.03 * SR), out = new Float32Array(n), r = rng(seed), f = svf();
  const pitch = 2300 * (1 + 0.06 * r());
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    out[i] = (Math.sin(2 * Math.PI * pitch * t) * Math.exp(-t / 0.0028) * 0.5
      + f(r(), 5200, 1.4).band * Math.exp(-t / 0.0012) * 1.2) * Math.min(1, t / 0.0003);
  }
  return out;
}
// Mic on: a short rising "bloop".
function blip() {
  const n = Math.round(0.22 * SR), out = new Float32Array(n);
  let ph = 0, ph2 = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 620 * (1.5 ** smoothstep(0, 0.055, t));
    ph += 2 * Math.PI * f / SR; ph2 += 2 * Math.PI * f * 2 / SR;
    const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.05);
    out[i] = (Math.sin(ph) + 0.12 * Math.sin(ph2)) * env;
  }
  return out;
}
// Capsule drop: band-passed air that rises then settles, and a faint landing.
function whoosh(seed) {
  const len = 0.62, n = Math.round(len * SR), out = new Float32Array(n), r = rng(seed), f = svf(), f2 = svf();
  for (let i = 0; i < n; i++) {
    const t = i / SR, p = t / len;
    const fc = 320 + 1500 * Math.sin(Math.PI * Math.min(1, p * 1.25)) ** 1.5;
    const env = Math.sin(Math.PI * Math.min(1, p)) ** 2 * (1 - 0.35 * p);
    const air = f2(f(r(), fc, 0.8).band, 180, 0.7).high;
    const land = t > 0.3 ? Math.sin(2 * Math.PI * 110 * (t - 0.3)) * Math.exp(-(t - 0.3) / 0.05) * Math.min(1, (t - 0.3) / 0.004) * 0.12 : 0;
    out[i] = air * env * 1.4 + land;
  }
  return out;
}
// Send: a soft two-note bell (G5 then D6), sine with quiet upper partials.
function chime() {
  const n = Math.round(1.4 * SR), out = new Float32Array(n);
  const notes = [[783.99, 0, 1], [1174.66, 0.11, 0.8]];
  for (const [f, at, g] of notes) {
    const i0 = Math.round(at * SR);
    for (let i = i0; i < n; i++) {
      const t = (i - i0) / SR, a = Math.min(1, t / 0.004);
      out[i] += g * a * (Math.sin(2 * Math.PI * f * t) * Math.exp(-t / 0.42)
        + 0.18 * Math.sin(2 * Math.PI * f * 2.001 * t) * Math.exp(-t / 0.16)
        + 0.05 * Math.sin(2 * Math.PI * f * 3.01 * t) * Math.exp(-t / 0.07));
    }
  }
  return out;
}
// End card: a warm open chord that swells while the logo draws, then fades out
// before the loop starts again.
function swell(seed, untilEnd) {
  const n = Math.round(untilEnd * SR), out = new Float32Array(n), r = rng(seed), f = svf();
  const chord = [146.83, 220, 293.66, 440, 554.37, 659.25]; // D3 A3 D4 A4 C#5 E5
  const amps = [0.5, 0.45, 0.4, 0.28, 0.16, 0.14];
  const rise0 = 0.12, rise1 = 1.0; // the swirl draws from +0.12s for about 0.95s
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const up = smoothstep(rise0, rise1, t);
    const down = t > rise1 ? Math.exp(-(t - rise1) / 0.75) : 1;
    const tail = 1 - smoothstep(untilEnd - 0.35, untilEnd, t);
    const env = up * up * down * tail;
    let s = 0;
    chord.forEach((fr, k) => {
      for (const cents of [-4, 4]) s += amps[k] * Math.sin(2 * Math.PI * fr * 2 ** (cents / 1200) * t + k);
    });
    const air = f(r(), 700 + 3000 * up, 0.6).low * 0.25;
    out[i] = (s * 0.18 + air) * env;
  }
  return out;
}

// Pen scratch along one stroke. Loudness and brightness follow pointer speed;
// a soft paper texture follows distance travelled. Tuned to glide, not crackle:
// speed is averaged across neighbouring points and eased over ~70 ms, the
// texture is shallow and slow, the hiss is kept low and warm, and each stroke
// fades in and out instead of starting on a click.
const TIP = {
  pen: { gain: 0.6, bright: 1, grain: 0.18, body: 1 },
  highlighter: { gain: 0.8, bright: 0.75, grain: 0.12, body: 1.3 },
  rect: { gain: 0.8, bright: 0.85, grain: 0.15, body: 0.8 },
  arrow: { gain: 0.9, bright: 0.9, grain: 0.16, body: 0.8 },
  eraser: { gain: 0.5, bright: 0.6, grain: 0.1, body: 1 }
};
function scratch(points, toolName, seed) {
  const tip = TIP[toolName] || TIP.pen;
  const t0 = points[0][0], t1 = points[points.length - 1][0];
  const tail = 0.12, n = Math.round((t1 - t0 + tail) * SR) + 1;
  // Speed (px per video second) and distance at each logged point.
  const raw = [0], dist = [0];
  for (let i = 1; i < points.length; i++) {
    const [ta, xa, ya] = points[i - 1], [tb, xb, yb] = points[i];
    const d = Math.hypot(xb - xa, yb - ya), dt = Math.max(1e-4, tb - ta);
    raw.push(d / dt); dist.push(dist[i - 1] + d);
  }
  raw[0] = raw[1] || 0;
  // Uneven point timing makes single-point speed spikes; average them out.
  const sp = raw.map((_, i) => {
    let sum = 0, w = 0;
    for (let j = Math.max(0, i - 3); j <= Math.min(raw.length - 1, i + 3); j++) { const k = 4 - Math.abs(i - j); sum += raw[j] * k; w += k; }
    return sum / w;
  });
  // Paper texture: smoothed random values every 9 px, eased between.
  const tex = rng(seed + 7), rough = Array.from({ length: 4096 }, () => tex());
  const grainTable = rough.map((_, i) => (rough[(i + 4095) & 4095] + 2 * rough[i] + rough[(i + 1) & 4095]) / 4);
  const grainAt = (s) => { const u = s / 9, i = Math.floor(u), fr = u - i, e = fr * fr * (3 - 2 * fr); return grainTable[i & 4095] * (1 - e) + grainTable[(i + 1) & 4095] * e; };
  const out = new Float32Array(n), r = rng(seed), f = svf(), hp = svf(), lp = svf();
  let k = 0, vs = 0;
  const ease = 1 - Math.exp(-1 / (0.07 * SR)); // ~70 ms
  for (let i = 0; i < n; i++) {
    const t = t0 + i / SR;
    while (k + 1 < points.length - 1 && points[k + 1][0] <= t) k++;
    let v = 0, s = dist[dist.length - 1];
    if (t <= t1) {
      const [ta] = points[k], [tb] = points[Math.min(k + 1, points.length - 1)];
      const u = tb > ta ? Math.min(1, Math.max(0, (t - ta) / (tb - ta))) : 0;
      v = sp[k] * (1 - u) + sp[Math.min(k + 1, sp.length - 1)] * u;
      s = dist[k] * (1 - u) + dist[Math.min(k + 1, dist.length - 1)] * u;
    }
    vs += (v - vs) * ease;
    const norm = Math.min(1, vs / 1100);
    const amp = norm * norm * (3 - 2 * norm); // smoothstep: soft at low speed, no jumps
    const fc = (650 + 1500 * norm) * tip.bright;
    const grain = 1 + tip.grain * grainAt(s);
    const band = hp(f(r(), fc, 0.7).band, 320 * tip.body, 0.6).high;
    const y = lp(band, 3200, 0.6).low; // take the fizz off the top
    const env = Math.min(1, (t - t0) / 0.03) * (t > t1 ? Math.exp(-(t - t1) / 0.045) : 1);
    out[i] = y * amp * grain * env * tip.gain * 2.1;
  }
  return out;
}

function biquad(b, a) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x) => { const y = b[0] * x + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2; x2 = x1; x1 = x; y2 = y1; y1 = y; return y; };
}
function kWeight(ch) {
  // 48 kHz coefficients from BS.1770: high shelf, then RLB high-pass.
  const s1 = biquad([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585]);
  const s2 = biquad([1, -2, 1], [1, -1.99004745483398, 0.99007225036621]);
  const out = new Float64Array(ch.length);
  for (let i = 0; i < ch.length; i++) out[i] = s2(s1(ch[i]));
  return out;
}
export function loudness(channels) {
  const kw = channels.map(kWeight);
  const block = Math.round(0.4 * SR), hop = Math.round(0.1 * SR);
  const powers = [];
  for (let s = 0; s + block <= kw[0].length; s += hop) {
    let p = 0;
    for (const c of kw) { let m = 0; for (let i = s; i < s + block; i++) m += c[i] * c[i]; p += m / block; }
    powers.push(p);
  }
  const L = (p) => -0.691 + 10 * Math.log10(p);
  const abs = powers.filter((p) => L(p) > -70);
  if (!abs.length) return { integrated: -Infinity, shortMax: -Infinity, momentaryMax: -Infinity };
  const rel = L(abs.reduce((a, b) => a + b, 0) / abs.length) - 10;
  const gated = abs.filter((p) => L(p) > rel);
  const integrated = L(gated.reduce((a, b) => a + b, 0) / gated.length);
  // Short-term (3 s) max, from the same 100 ms hop.
  let shortMax = -Infinity;
  for (let i = 0; i + 27 < powers.length; i++) {
    let p = 0;
    for (let j = i; j < i + 30 && j < powers.length; j += 4) p += powers[j];
    shortMax = Math.max(shortMax, L(p / Math.ceil(30 / 4)));
  }
  return { integrated, momentaryMax: L(Math.max(...powers)), shortMax };
}
// True peak: 4x oversampling with a windowed-sinc interpolator (BS.1770 Annex 2 style).
export function truePeak(channels) {
  const taps = 48, os = 4, h = [];
  for (let p = 0; p < os; p++) {
    const ph = [];
    for (let k = 0; k < taps; k++) {
      const x = k - taps / 2 + p / os;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
      const w = 0.5 + 0.5 * Math.cos(Math.PI * (k - taps / 2 + p / os) / (taps / 2 + 1));
      ph.push(sinc * w);
    }
    h.push(ph);
  }
  let peak = 0;
  for (const c of channels) {
    for (let i = taps; i < c.length; i++) {
      for (let p = 0; p < os; p++) {
        let y = 0;
        for (let k = 0; k < taps; k++) y += c[i - k] * h[p][taps - 1 - k];
        if (Math.abs(y) > peak) peak = Math.abs(y);
      }
    }
  }
  return 20 * Math.log10(peak);
}
function samplePeak(channels) { let m = 0; for (const c of channels) for (const v of c) m = Math.max(m, Math.abs(v)); return 20 * Math.log10(m); }

// ---------- WAV io ----------
function writeWav(path, L, R) {
  const n = L.length, data = Buffer.alloc(n * 4), d = rng(99);
  for (let i = 0; i < n; i++) {
    for (const [c, v] of [[0, L[i]], [1, R[i]]]) {
      const dither = (d() + d()) * 0.5; // TPDF, about 1 LSB
      const s = Math.max(-32768, Math.min(32767, Math.round(v * 32767 + dither)));
      data.writeInt16LE(s, i * 4 + c * 2);
    }
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8);
  h.write('fmt ', 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 4, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34);
  h.write('data', 36); h.writeUInt32LE(data.length, 40);
  writeFileSync(path, Buffer.concat([h, data]));
}
function readWav(path) {
  const b = readFileSync(path);
  let o = 12, fmt, data;
  while (o + 8 <= b.length) {
    const id = b.toString('ascii', o, o + 4), size = b.readUInt32LE(o + 4);
    if (id === 'fmt ') fmt = { format: b.readUInt16LE(o + 8), ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) };
    if (id === 'data') data = b.subarray(o + 8, o + 8 + size);
    o += 8 + size + (size & 1);
  }
  if (!fmt || !data) throw new Error('not a WAV file');
  if (fmt.rate !== SR) throw new Error(`expected ${SR} Hz, got ${fmt.rate}`);
  const bps = fmt.bits / 8, n = Math.floor(data.length / (bps * fmt.ch));
  const chans = Array.from({ length: fmt.ch }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < fmt.ch; c++) {
    const at = (i * fmt.ch + c) * bps;
    chans[c][i] = fmt.format === 3 ? data.readFloatLE(at) : fmt.bits === 16 ? data.readInt16LE(at) / 32768 : data.readIntLE(at, bps) / 2 ** (fmt.bits - 1);
  }
  return chans;
}
function report(label, chans) {
  const l = loudness(chans), tp = truePeak(chans);
  console.log(`${label}: ${l.integrated.toFixed(1)} LUFS integrated, short-term max ${l.shortMax.toFixed(1)} LUFS, momentary max ${l.momentaryMax.toFixed(1)} LUFS, true peak ${tp.toFixed(1)} dBTP, sample peak ${samplePeak(chans).toFixed(1)} dBFS, ${(chans[0].length / SR).toFixed(3)} s`);
  return { ...l, truePeak: tp };
}

// ---------- mix ----------
function mixFrom(log) {
  const n = Math.round(log.length * SR);
  const mix = { L: new Float32Array(n), R: new Float32Array(n) };
  const panX = (x) => ((x ?? log.width / 2) / log.width - 0.5) * 0.5; // a quarter of the way out at most
  const onFrame = (e) => (Number.isInteger(e.frame) ? e.frame / log.fps : e.t);
  let pressed = null; // the last click, so its release keeps the real gap
  const at = (e) => {
    if (e.type === 'whoosh' || e.type === 'endcard') return e.t;
    if (e.type === 'release' && pressed) return onFrame(pressed) + Math.max(0.04, e.t - pressed.t);
    return onFrame(e);
  };
  // Relative levels (before loudness normalization). The scratch carries most
  // of the loudness; everything else sits around or under it.
  const LEVEL = { click: db(-14), release: db(-20), key: db(-22), mic: db(-14), whoosh: db(-9), send: db(-16), endcard: db(-6), stroke: db(-6) };
  let seed = 1;
  for (const e of log.events) {
    seed++;
    if (e.type === 'stroke') {
      if (e.points.length < 2) continue;
      // Pan follows where the tip is, sampled at the middle of the stroke.
      const mid = e.points[e.points.length >> 1];
      place(mix, e.points[0][0], scratch(e.points, e.tool, seed * 31), panX(mid[1]), LEVEL.stroke);
    } else if (e.type === 'click') { pressed = e; place(mix, at(e), click(seed), panX(e.x), LEVEL.click); }
    else if (e.type === 'release') place(mix, at(e), click(seed, 1.5), panX(e.x), LEVEL.release);
    else if (e.type === 'key') place(mix, at(e), tick(seed), 0, LEVEL.key);
    else if (e.type === 'mic') place(mix, at(e), blip(), 0, LEVEL.mic);
    else if (e.type === 'whoosh') place(mix, at(e), whoosh(seed), panX(e.x), LEVEL.whoosh);
    else if (e.type === 'send') place(mix, at(e), chime(), 0.08, LEVEL.send);
    else if (e.type === 'endcard') place(mix, at(e), swell(seed, log.length - at(e)), 0, LEVEL.endcard);
  }
  // Nothing at the very start or end, so the loop is seamless.
  const edge = Math.round(0.01 * SR);
  for (let i = 0; i < edge; i++) { const g = i / edge; mix.L[i] *= g; mix.R[i] *= g; mix.L[n - 1 - i] *= g; mix.R[n - 1 - i] *= g; }
  return mix;
}
function scale(mix, g) { for (const c of [mix.L, mix.R]) for (let i = 0; i < c.length; i++) c[i] *= g; }
// A gentle lookahead peak limiter, used only if a transient would cross the ceiling.
function limit(mix, ceilingDb) {
  const ceil = db(ceilingDb), look = Math.round(0.002 * SR), rel = Math.exp(-1 / (0.06 * SR));
  const n = mix.L.length, need = new Float32Array(n);
  for (let i = 0; i < n; i++) { const p = Math.max(Math.abs(mix.L[i]), Math.abs(mix.R[i])); need[i] = p > ceil ? ceil / p : 1; }
  let g = 1, engaged = 0;
  const gains = new Float32Array(n);
  for (let i = n - 1; i >= 0; i--) { let m = 1; for (let k = 0; k <= look && i + k < n; k++) m = Math.min(m, need[i + k]); gains[i] = m; }
  for (let i = 0; i < n; i++) { g = gains[i] < g ? gains[i] : 1 - (1 - g) * rel; if (g < 0.999) engaged++; mix.L[i] *= g; mix.R[i] *= g; }
  return engaged / SR;
}

const args = process.argv.slice(2);
if (args[0] === '--measure') {
  report(args[1], readWav(args[1]));
} else if (args.length === 2) {
  const log = JSON.parse(readFileSync(args[0], 'utf8'));
  const mix = mixFrom(log);
  const before = loudness([mix.L, mix.R]);
  scale(mix, db(TARGET_LUFS - before.integrated));
  let limited = 0;
  // Ceiling a little under the target so the 4x true peak stays below it too.
  for (let pass = 0; pass < 4 && truePeak([mix.L, mix.R]) > TP_CEILING; pass++) {
    limited = Math.max(limited, limit(mix, TP_CEILING - 1));
    scale(mix, db(TARGET_LUFS - loudness([mix.L, mix.R]).integrated));
  }
  writeWav(args[1], mix.L, mix.R);
  const counts = {};
  for (const e of log.events) counts[e.type] = (counts[e.type] || 0) + 1;
  console.log(`mixed ${Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', ')}; limiter active ${(limited * 1000).toFixed(0)} ms`);
  report(args[1], readWav(args[1]));
} else {
  console.log('usage: node tools/demo-sfx.mjs <events.json> <out.wav> | --measure <file.wav>');
  process.exit(2);
}
