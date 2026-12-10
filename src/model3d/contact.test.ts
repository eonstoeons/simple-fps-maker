/**
 * A visual check, skipped unless asked for: renders the test models (and any model files
 * listed) to one PNG contact sheet to look at.
 *
 *   MODEL3D_CONTACT=out.png MODEL3D_CONTACT_MODELS="a.glb;b.glb" npx vitest run src/model3d/contact --maxWorkers=1
 *
 * Each model gets two rows on a checkerboard: 8 directions (0 = front, then clockwise seen
 * from above), and 8 frames of its first animation seen from direction 1 (front-right).
 * The listed files are only read. PNG textures are decoded here (node has no image decoder);
 * other texture types are drawn in their plain colour.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { checkModel, framingBox, modelInfo, parseModel, parseOBJ, renderDirections, type ModelData, type RGBAImage } from './index';
import { CUBE_TEXTURE, cubeGLB, encodePNG, stripGLB } from './test-helpers';

const OUT = process.env.MODEL3D_CONTACT;

/** A small PNG decoder (8- and 16-bit, not interlaced) for viewing textures in node. */
function decodePNG(b: Uint8Array): RGBAImage | null {
  if (b.length < 8 || b[0] !== 0x89 || b[1] !== 0x50) return null;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  let w = 0,
    h = 0,
    depth = 0,
    type = 0,
    lace = 0;
  let pal: Uint8Array | null = null,
    trns: Uint8Array | null = null;
  const idat: Uint8Array[] = [];
  for (let o = 8; o + 8 <= b.length;) {
    const len = dv.getUint32(o);
    const t = String.fromCharCode(...b.subarray(o + 4, o + 8));
    const d = b.subarray(o + 8, o + 8 + len);
    if (t === 'IHDR') {
      w = dv.getUint32(o + 8);
      h = dv.getUint32(o + 12);
      depth = d[8];
      type = d[9];
      lace = d[12];
    } else if (t === 'PLTE') pal = d;
    else if (t === 'tRNS') trns = d;
    else if (t === 'IDAT') idat.push(d);
    else if (t === 'IEND') break;
    o += 12 + len;
  }
  if (lace || (depth !== 8 && depth !== 16)) return null;
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type as 0 | 2 | 3 | 4 | 6];
  if (!ch) return null;
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = (ch * depth) / 8;
  const stride = w * bpp;
  const px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[y * stride + x - bpp] : 0;
      const up = y ? px[(y - 1) * stride + x] : 0;
      const c = x >= bpp && y ? px[(y - 1) * stride + x - bpp] : 0;
      let v = row[x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) {
        const p = a + up - c;
        const pa = Math.abs(p - a),
          pb = Math.abs(p - up),
          pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  const out = new Uint8ClampedArray(w * h * 4);
  const s = depth / 8;
  for (let i = 0; i < w * h; i++) {
    const g = (k: number) => px[(i * ch + k) * s];
    let r: number, gg: number, bb: number, a: number;
    if (type === 0) [r, gg, bb, a] = [g(0), g(0), g(0), 255];
    else if (type === 2) [r, gg, bb, a] = [g(0), g(1), g(2), 255];
    else if (type === 3) {
      const k = px[i];
      [r, gg, bb, a] = [pal?.[k * 3] ?? 0, pal?.[k * 3 + 1] ?? 0, pal?.[k * 3 + 2] ?? 0, trns && k < trns.length ? trns[k] : 255];
    } else if (type === 4) [r, gg, bb, a] = [g(0), g(0), g(0), g(1)];
    else [r, gg, bb, a] = [g(0), g(1), g(2), g(3)];
    out.set([r, gg, bb, a], i * 4);
  }
  return { width: w, height: h, data: out };
}

const CELL = Number(process.env.MODEL3D_CONTACT_CELL) || 96;
/** Extra view options for a closer look, e.g. {"pitch":20,"outline":{"color":"#000","width":1}}. */
const EXTRA = JSON.parse(process.env.MODEL3D_CONTACT_VIEW || '{}');
const COLS = 8;

function rowsFor(m: ModelData, tex: (RGBAImage | null)[], log: string[]): RGBAImage[][] {
  const a0 = m.animations.length ? 0 : null;
  const fit = framingBox(m, [a0]);
  const t0 = performance.now();
  const dirs = renderDirections(m, tex, { directions: 8, animations: [a0], size: CELL, groundAlign: true, supersample: 2, fit, ...EXTRA });
  const t1 = performance.now();
  const anim =
    a0 === null ? [] : renderDirections(m, tex, { directions: 8, frames: 8, animations: [a0], size: CELL, groundAlign: true, supersample: 2, fit, ...EXTRA });
  const t2 = performance.now();
  log.push(`  8 directions ${(t1 - t0).toFixed(0)} ms; 64 animation frames ${(t2 - t1).toFixed(0)} ms (${CELL}px, supersample 2)`);
  return [dirs.map((f) => f.image), anim.filter((f) => f.direction === 1).map((f) => f.image)].filter((r) => r.length);
}

describe.skipIf(!OUT)('contact sheet (visual check)', () => {
  it('renders the test models and listed model files to one PNG', () => {
    const log: string[] = [];
    const rows: RGBAImage[][] = [];
    const add = (name: string, m: ModelData, tex: (RGBAImage | null)[]) => {
      const info = modelInfo(m);
      log.push(`${name}: ${info.lines.join(' ')}`);
      for (const w of checkModel(m)) log.push(`  note: ${w}`);
      rows.push(...rowsFor(m, tex, log));
    };
    add('cube', parseModel('cube.glb', cubeGLB()), [CUBE_TEXTURE]);
    add('strip', parseModel('strip.glb', stripGLB()), []);
    const mtl = new TextEncoder().encode('newmtl Body\nKd 0.5 0.5 0.6\nnewmtl Nose\nKd 0.9 0.1 0.1\n');
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: number) =>
      `v ${x0} ${y0} ${z1}\nv ${x1} ${y0} ${z1}\nv ${x1} ${y1} ${z1}\nv ${x0} ${y1} ${z1}\nv ${x0} ${y0} ${z0}\nv ${x1} ${y0} ${z0}\nv ${x1} ${y1} ${z0}\nv ${x0} ${y1} ${z0}\n` +
      ['1 2 3 4', '6 5 8 7', '2 6 7 3', '5 1 4 8', '4 3 7 8', '1 5 6 2']
        .map(
          (f) =>
            `f ${f
              .split(' ')
              .map((i) => +i + o)
              .join(' ')}`,
        )
        .join('\n');
    add(
      'nose (front +Z)',
      parseOBJ(`mtllib m.mtl\nusemtl Body\n${box(-0.4, 0, -0.3, 0.4, 1.2, 0.3, 0)}\nusemtl Nose\n${box(-0.1, 0.8, 0.3, 0.1, 1, 0.8, 8)}\n`, () => mtl),
      [],
    );
    for (const file of (process.env.MODEL3D_CONTACT_MODELS ?? '').split(';').filter(Boolean)) {
      try {
        const t0 = performance.now();
        const m = parseModel(file, new Uint8Array(readFileSync(file)));
        const t1 = performance.now();
        const tex = m.images.map((i) => (i.mime === 'image/png' ? decodePNG(i.bytes) : null));
        log.push(`(${file.replace(/^.*[\\/]/, '')} read in ${(t1 - t0).toFixed(0)} ms; textures decoded here: ${tex.filter(Boolean).length} of ${tex.length})`);
        add(file.replace(/^.*[\\/]/, ''), m, tex);
      } catch (e) {
        log.push(`${file}: ${(e as Error).message}`);
      }
    }
    // Lay the rows out on a checkerboard so see-through pixels show.
    const W = COLS * CELL,
      H = rows.length * CELL;
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const v = ((x >> 3) + (y >> 3)) & 1 ? 70 : 90;
        data.set([v, v, v + 10, 255], (y * W + x) * 4);
      }
    rows.forEach((row, ry) =>
      row.slice(0, COLS).forEach((img, cx) => {
        for (let y = 0; y < img.height; y++)
          for (let x = 0; x < img.width; x++) {
            const s = (y * img.width + x) * 4;
            const a = img.data[s + 3] / 255;
            const d = ((ry * CELL + y) * W + cx * CELL + x) * 4;
            for (let k = 0; k < 3; k++) data[d + k] = img.data[s + k] * a + data[d + k] * (1 - a);
          }
        // A thin line under each row.
        for (let x = 0; x < W; x++) data.set([40, 40, 48, 255], (((ry + 1) * CELL - 1) * W + x) * 4);
      }),
    );
    writeFileSync(OUT!, encodePNG({ width: W, height: H, data }));
    console.log(log.join('\n'));
    expect(rows.length).toBeGreaterThan(0);
  });
});
