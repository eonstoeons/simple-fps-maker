import { describe, expect, it } from 'vitest';
import {
  canDecodeImages,
  decodeTextures,
  framingBox,
  gameView,
  ModelError,
  parseGLB,
  parseOBJ,
  renderDirections,
  renderModel,
  toGameSheet,
  toSheet,
  type RGBAImage,
} from './index';
import { BLUE, CUBE_TEXTURE, GREEN, RED, YELLOW, ballGLB, cubeGLB, image, stripGLB } from './test-helpers';

const FLAT = { dir: [0, 0, 1] as [number, number, number], ambient: 1, intensity: 0 };
const px = (img: RGBAImage, x: number, y: number) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
/** The box round the pixels with alpha ≥ 128: [minX, minY, maxX, maxY], or null. */
function opaqueBox(img: RGBAImage): [number, number, number, number] | null {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -1,
    y1 = -1;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++)
      if (img.data[(y * img.width + x) * 4 + 3] >= 128) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  return x1 < 0 ? null : [x0, y0, x1, y1];
}
const differing = (a: RGBAImage, b: RGBAImage) => a.data.reduce((n, v, i) => n + (v !== b.data[i] ? 1 : 0), 0);

describe('renderModel', () => {
  const cube = parseGLB(cubeGLB());
  const tex = [CUBE_TEXTURE];

  it("shows the cube's texture colours on a transparent background, front, back and side differing", () => {
    const view = { width: 32, height: 32, light: FLAT };
    const front = renderModel(cube, tex, view);
    const back = renderModel(cube, tex, { ...view, yaw: 180 });
    const side = renderModel(cube, tex, { ...view, yaw: 90 });
    expect(px(front, 16, 16)).toEqual(RED);
    expect(px(back, 16, 16)).toEqual(BLUE);
    expect(px(side, 16, 16)).toEqual(GREEN);
    expect(px(front, 0, 0)[3]).toBe(0);
    expect(px(front, 31, 31)[3]).toBe(0);
    expect(differing(front, back)).toBeGreaterThan(100);
    // From above, the top (yellow) shows over the front.
    const above = renderModel(cube, tex, { ...view, pitch: 60 });
    const box = opaqueBox(above)!;
    expect(px(above, 16, box[1] + 2)).toEqual(YELLOW);
    expect(px(above, 16, box[3] - 1)).toEqual(RED);
  });

  it('lights faces by their angle to the light, in linear light', () => {
    const lit = renderModel(cube, tex, { width: 32, height: 32, light: { dir: [0, 0, 1], ambient: 0.2, intensity: 0.8 } });
    expect(px(lit, 16, 16)).toEqual(RED); // facing the light: 0.2 + 0.8
    const side = renderModel(cube, tex, { width: 32, height: 32, light: { dir: [1, 0, 0], ambient: 0.2, intensity: 0.8 } });
    // Lit by ambient only: 0.2 linear is about 124 in sRGB.
    expect(px(side, 16, 16)[0]).toBeGreaterThan(115);
    expect(px(side, 16, 16)[0]).toBeLessThan(130);
  });

  it('puts the lowest opaque pixel on the bottom row with groundAlign, whatever the direction', () => {
    for (const yaw of [0, 45, 90, 200]) {
      const img = renderModel(cube, tex, { width: 40, height: 48, yaw, groundAlign: true });
      expect(opaqueBox(img)![3]).toBe(47);
    }
    const tilted = renderModel(cube, tex, { width: 40, height: 48, yaw: 45, pitch: 30, groundAlign: true, supersample: 2 });
    expect(opaqueBox(tilted)![3]).toBe(47);
    const persp = renderModel(cube, tex, { width: 40, height: 48, yaw: 45, groundAlign: true, projection: 'perspective' });
    expect(opaqueBox(persp)![3]).toBe(47);
    // Without it the model is centred.
    const centred = renderModel(cube, tex, { width: 40, height: 48 });
    const b = opaqueBox(centred)!;
    expect(Math.abs(b[1] + b[3] - 47)).toBeLessThanOrEqual(1);
  });

  it('supersampling averages by alpha: soft edges, no dark fringe', () => {
    // 31 pixels: the cube's edges fall part-way across pixels.
    const img = renderModel(cube, tex, { width: 31, height: 31, light: FLAT, supersample: 3 });
    let partial = 0;
    for (let i = 0; i < img.data.length; i += 4) {
      const a = img.data[i + 3];
      if (!a) continue;
      if (a < 255) partial++;
      expect(img.data[i]).toBeGreaterThanOrEqual(250);
      expect(img.data[i + 1]).toBeLessThanOrEqual(3);
    }
    expect(partial).toBeGreaterThan(0);
    const crisp = renderModel(cube, tex, { width: 31, height: 31, light: FLAT, supersample: 3, crisp: true });
    expect(crisp.data.filter((_, i) => i % 4 === 3 && crisp.data[i] > 0 && crisp.data[i] < 255).length).toBe(0);
  });

  it('draws an outline round the model', () => {
    // The outline's room is kept round the model: margin 3 = margin 1 + outline 2, the same framing.
    const plain = renderModel(cube, tex, { width: 32, height: 32, light: FLAT, margin: 3 });
    const lined = renderModel(cube, tex, { width: 32, height: 32, light: FLAT, outline: { color: '#102030', width: 2 } });
    const b = opaqueBox(plain)!;
    expect(px(lined, b[0] - 1, 16)).toEqual([16, 32, 48, 255]);
    expect(px(lined, b[0] - 2, 16)).toEqual([16, 32, 48, 255]);
    expect(px(lined, b[0] - 3, 16)[3]).toBe(0);
    expect(px(lined, 16, 16)).toEqual(RED);
  });

  it('BLEND is see-through, MASK cuts out, a background fills the rest', () => {
    const blend = parseGLB(cubeGLB({ alpha: 'BLEND', baseAlpha: 0.5 }));
    const img = renderModel(blend, tex, { width: 32, height: 32, light: FLAT });
    expect(px(img, 16, 16)).toEqual([255, 0, 0, 128]);
    const mask = parseGLB(cubeGLB({ alpha: 'MASK' }));
    const holey = image(2, 2, [[255, 0, 0, 0], GREEN, BLUE, YELLOW]);
    expect(px(renderModel(mask, [holey], { width: 32, height: 32, light: FLAT }), 16, 16)[3]).toBe(0);
    const onGrey = renderModel(mask, [holey], { width: 32, height: 32, light: FLAT, background: [128, 128, 128, 255] });
    expect(px(onGrey, 16, 16)).toEqual([128, 128, 128, 255]);
    // A missing texture leaves the plain colour (white here).
    expect(px(renderModel(cube, [], { width: 32, height: 32, light: FLAT }), 16, 16)).toEqual([255, 255, 255, 255]);
  });

  it('perspective texture coordinates are perspective-correct: a texture seam lands where the same seam in the geometry does', () => {
    // One quad, half red half green by its texture, and the same quad cut in two with a red and a green material.
    const textured = parseOBJ('mtllib t.mtl\nusemtl T\nv -1 0 0\nv 1 0 0\nv 1 1 0\nv -1 1 0\nvt 0 0\nvt 1 0\nvt 1 1\nvt 0 1\nf 1/1 2/2 3/3 4/4\n', (u) =>
      u === 't.mtl' ? new TextEncoder().encode('newmtl T\nmap_Kd t.png\n') : u === 't.png' ? new Uint8Array([1]) : null,
    );
    const split = parseOBJ('mtllib s.mtl\nv -1 0 0\nv 0 0 0\nv 0 1 0\nv -1 1 0\nv 1 0 0\nv 1 1 0\nusemtl R\nf 1 2 3 4\nusemtl G\nf 2 5 6 3\n', (u) =>
      u === 's.mtl' ? new TextEncoder().encode('newmtl R\nKd 1 0 0\nnewmtl G\nKd 0 1 0\n') : null,
    );
    const view = { width: 96, height: 96, light: FLAT, projection: 'perspective' as const, fov: 70, yaw: 55 };
    const a = renderModel(textured, [image(2, 1, [RED, GREEN])], view);
    const b = renderModel(split, [], view);
    const seam = (img: RGBAImage, y: number) => {
      for (let x = 0; x < img.width; x++) if (img.data[(y * img.width + x) * 4 + 1] > 128) return x;
      return -1;
    };
    for (const y of [40, 48, 56]) {
      const sa = seam(a, y),
        sb = seam(b, y);
      expect(sb).toBeGreaterThan(0);
      expect(Math.abs(sa - sb)).toBeLessThanOrEqual(1);
    }
    // Plain (affine) interpolation would put the seam halfway across the quad's picture, which is far from it here.
    const box = opaqueBox(b)!;
    expect(Math.abs(seam(b, 48) - (box[0] + box[2]) / 2)).toBeGreaterThan(4);
  });

  it('perspective and bilinear sampling draw too', () => {
    const img = renderModel(cube, tex, { width: 32, height: 32, light: FLAT, projection: 'perspective', yaw: 30, pitch: 20 });
    expect(px(img, 16, 16)[3]).toBe(255);
    const smooth = renderModel(cube, tex, { width: 32, height: 32, light: FLAT, filter: 'bilinear' });
    expect(px(smooth, 16, 16)[3]).toBe(255);
  });

  it("a side view shows the model facing right, like the game's side sprites (yaw 90 = its right side)", () => {
    // A grey body with a red nose sticking out of its front (+Z).
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, o: number) =>
      [
        `v ${x0} ${y0} ${z1}\nv ${x1} ${y0} ${z1}\nv ${x1} ${y1} ${z1}\nv ${x0} ${y1} ${z1}`,
        `v ${x0} ${y0} ${z0}\nv ${x1} ${y0} ${z0}\nv ${x1} ${y1} ${z0}\nv ${x0} ${y1} ${z0}`,
        [
          [1, 2, 3, 4],
          [6, 5, 8, 7],
          [2, 6, 7, 3],
          [5, 1, 4, 8],
          [4, 3, 7, 8],
          [1, 5, 6, 2],
        ]
          .map((f) => `f ${f.map((i) => i + o).join(' ')}`)
          .join('\n'),
      ].join('\n');
    const text = `mtllib m.mtl\nusemtl Body\n${box(-0.5, 0, -0.5, 0.5, 1, 0.5, 0)}\nusemtl Nose\n${box(-0.1, 0.4, 0.5, 0.1, 0.6, 1.2, 8)}\n`;
    const m = parseOBJ(text, (u) => (u === 'm.mtl' ? new TextEncoder().encode('newmtl Body\nKd 0.5 0.5 0.5\nnewmtl Nose\nKd 1 0 0\n') : null));
    const meanX = (img: RGBAImage, red: boolean) => {
      let s = 0,
        n = 0;
      for (let y = 0; y < img.height; y++)
        for (let x = 0; x < img.width; x++) {
          const [r, g, , a] = px(img, x, y);
          if (a < 128 || (r > 200 && g < 60) !== red) continue;
          s += x;
          n++;
        }
      return s / n;
    };
    const right = renderModel(m, [], { width: 48, height: 48, yaw: 90, light: FLAT });
    expect(meanX(right, true)).toBeGreaterThan(meanX(right, false) + 8);
    const left = renderModel(m, [], { width: 48, height: 48, yaw: 270, light: FLAT });
    expect(meanX(left, true)).toBeLessThan(meanX(left, false) - 8);
    // And the game's mirroring holds: the left side is the right side flipped.
    const flipped = { ...right, data: right.data.slice() };
    for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) flipped.data.set(px(right, 47 - x, y), (y * 48 + x) * 4);
    expect(differing(flipped, left)).toBeLessThan(48 * 4);
  });
});

describe('animation and framing', () => {
  const strip = parseGLB(stripGLB());

  it("the animated strip's pixels move between frames", () => {
    const fit = framingBox(strip, [0]);
    const at = (time: number) => renderModel(strip, [], { width: 48, height: 48, anim: 0, time, fit });
    const a = at(0),
      b = at(1);
    expect(differing(a, b)).toBeGreaterThan(50);
    const leftHalf = (img: RGBAImage) => {
      let n = 0;
      for (let y = 0; y < 48; y++) for (let x = 0; x < 20; x++) if (px(img, x, y)[3]) n++;
      return n;
    };
    // At rest the strip stands right of the framing centre; bent, its top reaches left.
    expect(leftHalf(a)).toBe(0);
    expect(leftHalf(b)).toBeGreaterThan(20);
  });

  it('every frame and direction of a model shares one framing', () => {
    // Step moves the whole strip 1 unit right per key: same size, shifted by the same step.
    const frames = renderDirections(strip, [], { directions: 1, frames: 3, animations: [1], size: 64, loop: false });
    expect(frames.map((f) => f.time)).toEqual([0, 0.5, 1]);
    const boxes = frames.map((f) => opaqueBox(f.image)!);
    expect(new Set(boxes.map((b) => b[3] - b[1])).size).toBe(1);
    const centres = boxes.map((b) => (b[0] + b[2]) / 2);
    expect(centres[1] - centres[0]).toBeGreaterThan(20);
    expect(Math.abs(centres[2] - centres[1] - (centres[1] - centres[0]))).toBeLessThanOrEqual(1);
    // The cube from 8 directions: the same height and ground line every time.
    const cube = parseGLB(cubeGLB());
    const dirs = renderDirections(cube, [CUBE_TEXTURE], { directions: 8, size: 40, groundAlign: true });
    expect(dirs.map((d) => d.angle)).toEqual([0, 45, 90, 135, 180, 225, 270, 315]);
    expect(new Set(dirs.map((d) => opaqueBox(d.image)![1])).size).toBe(1);
    expect(new Set(dirs.map((d) => opaqueBox(d.image)![3])).size).toBe(1);
  });

  it('AUD-13: looking down, a figure with its arms out stands on the bottom row (it floated 3-8 px), same size, nothing cut off', () => {
    const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, base: number) =>
      [
        ...[[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]].map((p) => `v ${p.join(' ')}`),
        ...[[1, 2, 3, 4], [5, 8, 7, 6], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 8, 4], [4, 8, 5, 1]].map((q) => `f ${q.map((i) => i + base).join(' ')}`),
      ].join('\n');
    // A body 1.8 tall with arms out to 0.8 either side (a T-pose), as the model importer draws it by default.
    const figure = parseOBJ([box(-0.15, 0, -0.1, 0.15, 1.8, 0.1, 0), box(-0.8, 1.3, -0.05, 0.8, 1.4, 0.05, 8)].join('\n'));
    for (const projection of ['orthographic', 'perspective'] as const) {
      const frames = renderDirections(figure, [], { directions: 8, size: 64, pitch: 10, groundAlign: true, supersample: 2, projection });
      for (const f of frames) expect(opaqueBox(f.image)![3], `${projection} ${f.angle}°`).toBeGreaterThanOrEqual(62);
    }
    // The same scale as the footprint circle's framing (only the ground line moved): the same height, lower down.
    const fit = framingBox(figure);
    expect(fit.ground?.length).toBeGreaterThan(0);
    const view = { width: 64, height: 64, yaw: 45, pitch: 10, groundAlign: true, light: FLAT };
    const now = opaqueBox(renderModel(figure, [], { ...view, fit }))!;
    const circle = opaqueBox(renderModel(figure, [], { ...view, fit: { min: fit.min, max: fit.max } }))!;
    expect(Math.abs(now[3] - now[1] - (circle[3] - circle[1]))).toBeLessThanOrEqual(1); // a sub-pixel move rounds either way
    expect(now[3] - circle[3]).toBeGreaterThanOrEqual(3);
    // A model that does reach the ground at its footprint's corners (a slab with a post) is framed as before: its
    // nearest corner was already on the bottom row, so nothing new can be cut off.
    const slab = parseOBJ([box(-1, 0, -1, 1, 0.1, 1, 0), box(-0.1, 0.1, -0.1, 0.1, 1.5, 0.1, 8)].join('\n'));
    const slabFit = framingBox(slab);
    for (const yaw of [0, 30, 45, 90]) {
      const a = renderModel(slab, [], { ...view, yaw, fit: slabFit });
      const b = renderModel(slab, [], { ...view, yaw, fit: { min: slabFit.min, max: slabFit.max } });
      expect(differing(a, b), `slab ${yaw}°`).toBe(0);
    }
  });

  it('renders every animation, ordered animation → direction → frame', () => {
    const frames = renderDirections(strip, [], { directions: 4, frames: 2, size: 24 });
    expect(frames).toHaveLength(3 * 4 * 2);
    expect(frames.slice(0, 4).map((f) => [f.animation, f.direction, f.frame])).toEqual([
      ['Bend', 0, 0],
      ['Bend', 0, 1],
      ['Bend', 1, 0],
      ['Bend', 1, 1],
    ]);
    // A model without animations gives its rest pose.
    const rest = renderDirections(parseGLB(cubeGLB()), [CUBE_TEXTURE], { directions: 1, frames: 4, size: 16 });
    expect(rest.map((f) => [f.animation, f.anim, f.frame])).toEqual([['rest', null, 0]]);
  });
});

describe('sheets', () => {
  it('toSheet packs frames on a grid', () => {
    const f = (c: [number, number, number, number]) => image(2, 2, [c, c, c, c]);
    const s = toSheet([f(RED), f(GREEN), f(BLUE)], 2);
    expect(s).toMatchObject({ cols: 2, rows: 2, frameW: 2, frameH: 2 });
    expect(s.image.width).toBe(4);
    expect(s.rects).toEqual([
      [0, 0, 2, 2],
      [2, 0, 2, 2],
      [0, 2, 2, 2],
    ]);
    expect(px(s.image, 3, 1)).toEqual(GREEN);
    expect(px(s.image, 1, 3)).toEqual(BLUE);
    expect(px(s.image, 3, 3)[3]).toBe(0);
  });

  it("gameView maps directions to the game's five views and its mirrored ones", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map((i) => gameView(i, 8))).toEqual([
      { view: 'front', mirrored: false },
      { view: 'front-side', mirrored: false },
      { view: 'side', mirrored: false },
      { view: 'back-side', mirrored: false },
      { view: 'back', mirrored: false },
      { view: 'back-side', mirrored: true },
      { view: 'side', mirrored: true },
      { view: 'front-side', mirrored: true },
    ]);
    expect([0, 1, 2, 3].map((i) => gameView(i, 4)?.view)).toEqual(['front', 'side', 'back', 'side']);
    expect(gameView(1, 16)).toBeNull();
    expect(gameView(4, 16)).toEqual({ view: 'side', mirrored: false });
  });

  it("toGameSheet keeps the game's five views, named as the game looks them up", () => {
    const strip = parseGLB(stripGLB());
    const frames = renderDirections(strip, [], { directions: 8, frames: 2, animations: [0, 1], size: 16 });
    const { image: sheetImg, sheet, warnings } = toGameSheet(frames, { names: { Bend: 'walk', Step: 'attack' } });
    expect(warnings).toEqual([]);
    expect(sheet.frameW).toBe(16);
    expect(sheet.animations.map((a) => a.name)).toEqual([
      'walk',
      'walk-front-side',
      'walk-side',
      'walk-back-side',
      'walk-back',
      'attack',
      'attack-front-side',
      'attack-side',
      'attack-back-side',
      'attack-back',
    ]);
    expect(sheet.animations[0]).toMatchObject({ frames: [0, 1], fps: 8, loop: true });
    expect(sheet.animations[5].loop).toBe(false);
    expect(sheetImg.width).toBe(8 * 16);
    expect(sheetImg.height).toBe(Math.ceil(20 / 8) * 16);
    // The "walk-side" frames are the ones drawn from yaw 90.
    const side = frames.filter((f) => f.animation === 'Bend' && f.angle === 90);
    expect(px(sheetImg, 4 * 16 + 8, 8)).toEqual(px(side[0].image, 8, 8));
  });
});

describe('decode (browser only)', () => {
  it('refuses plainly in node instead of crashing', async () => {
    expect(canDecodeImages()).toBe(false);
    await expect(decodeTextures(parseGLB(cubeGLB()))).rejects.toThrow(ModelError);
  });
});

describe('speed', () => {
  it('draws a 20,000-triangle model quickly enough for sprites', () => {
    const ball = parseGLB(ballGLB(20000));
    expect(ball.stats.triangles).toBeGreaterThan(19000);
    const times: string[] = [];
    for (const [size, ss] of [
      [32, 1],
      [64, 1],
      [128, 1],
      [256, 1],
      [128, 2],
      [256, 2],
    ] as const) {
      renderModel(ball, [CUBE_TEXTURE], { width: size, height: size, supersample: ss }); // warm up
      const t0 = performance.now();
      const n = 3;
      for (let i = 0; i < n; i++) renderModel(ball, [CUBE_TEXTURE], { width: size, height: size, yaw: i * 40, supersample: ss });
      const ms = (performance.now() - t0) / n;
      times.push(`${size}px x${ss}: ${ms.toFixed(1)} ms`);
      expect(ms).toBeLessThan(2000);
    }
    console.log(`[model3d speed] ${ball.stats.triangles} triangles: ${times.join(', ')}`);
  });
});
