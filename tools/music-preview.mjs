// Music generator preview: renders tracks to WAV files and spectrogram/waveform
// PNGs so the generator can be checked by eye (and ear), and prints timings
// and loudness. Outputs go to tools/art/out/music/ (ignored by git).
//
//   node tools/music-preview.mjs                    every library track, all layers, 22.05 kHz
//   node tools/music-preview.mjs hospital-ward      one track (ids from MUSIC_LIBRARY)
//   node tools/music-preview.mjs --rate 44100 --layers full --stingers
//   node tools/music-preview.mjs --speed            timing only (60 s renders at each rate)
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { rolldown } from 'rolldown';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'tools/art/out/music');
mkdirSync(out, { recursive: true });

const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const value = (name, d) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : d;
};
const ids = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && ['--rate', '--layers'].includes(args[i - 1])));
const rate = Number(value('--rate', 22050));
const layers = value('--layers', 'base,tension,combat').split(',');

// Bundle the TypeScript once, then import it.
const bundlePath = join(out, 'music.bundle.mjs');
const bundle = await rolldown({ input: join(root, 'src/music/index.ts'), logLevel: 'silent' });
await bundle.write({ file: bundlePath, format: 'esm' });
const M = await import('file://' + bundlePath.replace(/\\/g, '/') + '?t=' + Date.now());

if (flag('--speed-one')) {
  // One timing in this fresh process: a short warm-up, then 60 s of music.
  const [sr, layer] = process.argv.slice(process.argv.indexOf('--speed-one') + 1);
  const r = { ...M.MUSIC_LIBRARY.find((t) => t.id === 'blast-radius').recipe, tempo: 128, bars: 32 };
  M.renderTrack({ ...r, bars: 2 }, { sampleRate: Number(sr), layer });
  const t0 = performance.now();
  const tr = M.renderTrack(r, { sampleRate: Number(sr), layer });
  console.log(`${sr} Hz ${layer.padEnd(7)} ${tr.seconds.toFixed(1)} s audio in ${(performance.now() - t0).toFixed(0)} ms`);
  process.exit(0);
}

if (flag('--speed')) {
  // Each timing in its own process: Windows slows a busy process down after a few
  // seconds, so timings taken one after another in one process are misleading.
  const { execFileSync } = await import('node:child_process');
  for (const sr of ['22050', '32000', '44100']) {
    for (const layer of ['base', 'combat']) {
      process.stdout.write(execFileSync(process.execPath, [process.argv[1], '--speed-one', sr, layer], { encoding: 'utf8' }));
    }
  }
  process.exit(0);
}

const list = ids.length ? M.MUSIC_LIBRARY.filter((t) => ids.includes(t.id)) : M.MUSIC_LIBRARY;
for (const t of list) {
  for (const layer of layers) {
    const t0 = performance.now();
    const tr = M.renderTrack(t.recipe, { sampleRate: rate, layer });
    const ms = performance.now() - t0;
    const a = M.analyse(tr);
    const name = `${t.id}-${layer}`;
    writeFileSync(join(out, name + '.wav'), M.encodeWav(tr));
    writePng(join(out, name + '.png'), picture(tr));
    console.log(
      `${name.padEnd(34)} ${tr.seconds.toFixed(1).padStart(5)} s  ${String(tr.bpm).padStart(3)} bpm  ${ms.toFixed(0).padStart(5)} ms  rms ${a.rmsDb.toFixed(1)} dB  peak ${a.peak.toFixed(2)}  loopJump ${a.loopJump.toFixed(2)}  dc ${a.dc.toExponential(1)}`,
    );
  }
}
if (flag('--stingers')) {
  for (const s of M.STINGERS) {
    const recipe = ids.length ? list[0].recipe : undefined;
    const tr = M.renderStinger(s.id, recipe, { sampleRate: rate });
    const a = M.analyse(tr);
    writeFileSync(join(out, `stinger-${s.id}.wav`), M.encodeWav(tr));
    writePng(join(out, `stinger-${s.id}.png`), picture(tr));
    console.log(`stinger ${s.id.padEnd(12)} ${tr.seconds.toFixed(2)} s  rms ${a.rmsDb.toFixed(1)} dB  peak ${a.peak.toFixed(2)}`);
  }
}

// ---------------------------------------------------------------------------
// Pictures: a waveform strip on top (with beat lines), a spectrogram below
// (log frequency, 30 Hz … Nyquist), and the loop join marked at both edges.

function picture(tr) {
  const W = 1200;
  const WH = 120;
  const SH = 300;
  const H = WH + SH;
  const img = new Uint8Array(W * H * 3);
  const n = tr.left.length;
  // Waveform: min/max per column.
  for (let x = 0; x < W; x++) {
    const i0 = Math.floor((x * n) / W);
    const i1 = Math.max(i0 + 1, Math.floor(((x + 1) * n) / W));
    let lo = 0;
    let hi = 0;
    for (let i = i0; i < i1; i++) {
      const v = (tr.left[i] + tr.right[i]) / 2;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    const y0 = Math.round(WH / 2 - hi * (WH / 2));
    const y1 = Math.round(WH / 2 - lo * (WH / 2));
    for (let y = 0; y < WH; y++) {
      const p = (y * W + x) * 3;
      const on = y >= y0 && y <= y1;
      img[p] = on ? 90 : 18;
      img[p + 1] = on ? 200 : 18;
      img[p + 2] = on ? 255 : 24;
    }
  }
  // Bar lines.
  const beats = tr.bars * tr.beatsPerBar;
  for (let b = 0; b <= beats; b++) {
    const x = Math.min(W - 1, Math.round((b / beats) * W));
    const bar = b % tr.beatsPerBar === 0;
    for (let y = 0; y < (bar ? WH : 10); y++) {
      const p = (y * W + x) * 3;
      img[p] = bar ? 255 : 120;
      img[p + 1] = bar ? 200 : 120;
      img[p + 2] = 60;
    }
  }
  // Spectrogram.
  const N = 2048;
  const win = new Float32Array(N).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const fmin = 30;
  const fmax = tr.sampleRate / 2;
  for (let x = 0; x < W; x++) {
    const c = Math.floor(((x + 0.5) * n) / W);
    for (let i = 0; i < N; i++) {
      const j = (((c - N / 2 + i) % n) + n) % n;
      re[i] = ((tr.left[j] + tr.right[j]) / 2) * win[i];
      im[i] = 0;
    }
    fft(re, im);
    for (let y = 0; y < SH; y++) {
      const f = fmin * Math.pow(fmax / fmin, 1 - y / (SH - 1));
      const k = Math.min(N / 2 - 1, Math.max(1, Math.round((f / tr.sampleRate) * N)));
      const mag = Math.hypot(re[k], im[k]);
      // dBFS: a full-scale sine reads about 0 dB (Hann window, N/4 gain).
      const db = 20 * Math.log10(mag / (N / 4) + 1e-9);
      const v = Math.max(0, Math.min(1, (db + 80) / 80));
      const p = ((WH + y) * W + x) * 3;
      img[p] = Math.round(255 * Math.min(1, v * 1.8));
      img[p + 1] = Math.round(255 * Math.max(0, v * 1.6 - 0.6));
      img[p + 2] = Math.round(255 * Math.max(0, (v - 0.75) * 4) + 40 * (1 - v));
    }
  }
  // Frequency guides at 100 Hz, 1 kHz, 10 kHz.
  for (const f of [100, 1000, 10000]) {
    if (f >= fmax) continue;
    const y = Math.round((1 - Math.log(f / fmin) / Math.log(fmax / fmin)) * (SH - 1));
    for (let x = 0; x < W; x += 4) {
      const p = ((WH + y) * W + x) * 3;
      img[p] = img[p + 1] = img[p + 2] = 200;
    }
  }
  return { W, H, img };
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const ar = re[i + k];
        const ai = im[i + k];
        const br = re[i + k + len / 2] * cr - im[i + k + len / 2] * ci;
        const bi = re[i + k + len / 2] * ci + im[i + k + len / 2] * cr;
        re[i + k] = ar + br;
        im[i + k] = ai + bi;
        re[i + k + len / 2] = ar - br;
        im[i + k + len / 2] = ai - bi;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

function writePng(file, { W, H, img }) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    Buffer.from(img.buffer, y * W * 3, W * 3).copy(raw, y * (W * 3 + 1) + 1);
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  writeFileSync(
    file,
    Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]),
  );
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  }
  return ~c;
}
