/**
 * Sprite-sheet layout: puts separate frames onto one picture and records where each one went.
 * Pure TypeScript, no DOM or canvas, so it runs in Node and in tests. Output is deterministic.
 * Pixel data is straight RGBA, width * height * 4 bytes. All result coordinates are scaled pixels.
 */

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface SourceFrame {
  name: string;
  image: RgbaImage;
  durationMs: number;
  /** In the frame's own (unscaled, untrimmed) pixels. Default: bottom centre. */
  pivot?: { x: number; y: number };
}

export type AnimDirection = 'forward' | 'reverse' | 'pingpong';

export interface SourceAnimation {
  name: string;
  /** Indexes into the SourceFrame list, in play order. Repeats are allowed. */
  frames: number[];
  loop: boolean;
  direction?: AnimDirection;
  tags?: string[];
  /** `frame` is the position inside the animation's play list (0 = its first frame). */
  events?: { frame: number; name: string }[];
}

export interface SheetOptions {
  layout: 'horizontal' | 'vertical' | 'grid' | 'packed';
  columns?: number;
  maxWidth?: number;
  order?: 'frames' | 'animations';
  padding?: number;
  spacing?: number;
  margin?: number;
  scale?: number;
  trim?: boolean;
  powerOfTwo?: boolean;
  background?: [number, number, number, number] | null;
}

export interface PlacedFrame {
  /** Position in the sheet's frame sequence (not the geometric position for 'packed'). */
  index: number;
  /** Index of the SourceFrame it came from. */
  source: number;
  name: string;
  /** Where the (possibly trimmed) picture sits in the sheet, without padding. */
  x: number;
  y: number;
  w: number;
  h: number;
  trimmed: boolean;
  /** Where the trimmed picture sat inside the untrimmed frame, and the untrimmed size. */
  sourceX: number;
  sourceY: number;
  sourceW: number;
  sourceH: number;
  durationMs: number;
  /** Relative to the untrimmed frame's top-left corner. */
  pivot: { x: number; y: number };
}

export interface PlacedAnimation {
  name: string;
  from: number;
  to: number;
  /** Sheet indexes in play order. */
  frames: number[];
  loop: boolean;
  direction: AnimDirection;
  tags: string[];
  events: { frame: number; name: string }[];
}

export interface SheetResult {
  width: number;
  height: number;
  data: Uint8Array;
  frames: PlacedFrame[];
  animations: PlacedAnimation[];
  scale: number;
  warnings: string[];
  errors: string[];
}

export const MAX_SHEET_SIZE = 16384;

// ------------------------------------------------------------------ small image helpers

/** Smallest box holding every pixel with alpha above 0; null when the picture is fully transparent. */
export function trimBounds(img: RgbaImage): { x: number; y: number; w: number; h: number } | null {
  let minX = img.width;
  let minY = img.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      if (img.data[(y * img.width + x) * 4 + 3] !== 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
}

/** Enlarge by a whole number, nearest neighbour (no smoothing). */
export function scaleNearest(img: RgbaImage, k: number): RgbaImage {
  if (!Number.isInteger(k) || k < 1) throw new Error('Scale must be a whole number of 1 or more.');
  if (k === 1) return { width: img.width, height: img.height, data: img.data.slice() };
  const w = img.width * k;
  const h = img.height * k;
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.floor(y / k);
    for (let x = 0; x < w; x++) {
      const s = (sy * img.width + Math.floor(x / k)) * 4;
      const d = (y * w + x) * 4;
      out[d] = img.data[s];
      out[d + 1] = img.data[s + 1];
      out[d + 2] = img.data[s + 2];
      out[d + 3] = img.data[s + 3];
    }
  }
  return { width: w, height: h, data: out };
}

function cropImage(img: RgbaImage, x: number, y: number, w: number, h: number): RgbaImage {
  const out = new Uint8Array(w * h * 4);
  for (let row = 0; row < h; row++) {
    const s = ((y + row) * img.width + x) * 4;
    out.set(img.data.subarray(s, s + w * 4), row * w * 4);
  }
  return { width: w, height: h, data: out };
}

const nextPow2 = (n: number) => {
  let p = 1;
  while (p < n) p *= 2;
  return p;
};

// ------------------------------------------------------------------ cutting an app sheet

/** Cut an app sprite sheet (fixed-size frames) into separate frames and carry its animations over. */
export function framesFromSheet(
  image: RgbaImage,
  sheet: { frameW: number; frameH: number; animations: { name: string; frames: number[]; fps: number; loop: boolean }[] },
  names?: (n: number) => string,
): { frames: SourceFrame[]; animations: SourceAnimation[] } {
  const cols = Math.max(0, Math.floor(image.width / sheet.frameW));
  const rows = Math.max(0, Math.floor(image.height / sheet.frameH));
  const frames: SourceFrame[] = [];
  for (let n = 0; n < cols * rows; n++) {
    const a = sheet.animations.find((an) => an.frames.includes(n) && an.fps > 0);
    frames.push({
      name: names ? names(n) : `frame_${n}`,
      image: cropImage(image, (n % cols) * sheet.frameW, Math.floor(n / cols) * sheet.frameH, sheet.frameW, sheet.frameH),
      durationMs: a ? Math.round(1000 / a.fps) : 100,
    });
  }
  const animations: SourceAnimation[] = sheet.animations.map((a) => ({
    name: a.name,
    frames: a.frames.slice(),
    loop: a.loop,
    direction: 'forward',
  }));
  return { frames, animations };
}

// ------------------------------------------------------------------ layout

interface Prepared {
  img: RgbaImage; // trimmed (if asked) and scaled
  trimmed: boolean;
  trimX: number; // unscaled
  trimY: number;
}

function failure(errors: string[], warnings: string[], scale: number): SheetResult {
  return { width: 0, height: 0, data: new Uint8Array(0), frames: [], animations: [], scale, warnings, errors };
}

export function layoutSheet(frames: SourceFrame[], animations: SourceAnimation[], options: SheetOptions): SheetResult {
  const warnings: string[] = [];
  const errors: string[] = [];
  const scale = options.scale ?? 1;
  const padding = Math.max(0, Math.floor(options.padding ?? 0));
  const spacing = Math.max(0, Math.floor(options.spacing ?? 0));
  const margin = Math.max(0, Math.floor(options.margin ?? 0));

  if (!Number.isInteger(scale) || scale < 1 || scale > 16) errors.push(`Scale must be a whole number from 1 to 16 (got ${scale}).`);
  if (!frames.length) errors.push('There are no frames to lay out.');
  frames.forEach((f, i) => {
    const im = f.image;
    if (!(im.width >= 1) || !(im.height >= 1) || im.data.length !== im.width * im.height * 4)
      errors.push(`Frame ${i} ("${f.name}") has a bad picture size or pixel data length.`);
  });
  if (errors.length) return failure(errors, warnings, scale);

  // Warnings about the input.
  const sizes = new Set(frames.map((f) => `${f.image.width}x${f.image.height}`));
  if (sizes.size > 1) warnings.push(`Frames have different sizes (${[...sizes].join(', ')}). Cells are as large as the biggest frame in a grid.`);
  frames.forEach((f, i) => {
    if (!trimBounds(f.image)) warnings.push(`Frame ${i} ("${f.name}") is fully transparent (empty).`);
    if (f.pivot && (f.pivot.x < 0 || f.pivot.y < 0 || f.pivot.x > f.image.width || f.pivot.y > f.image.height))
      warnings.push(`Frame ${i} ("${f.name}") has its pivot (${f.pivot.x}, ${f.pivot.y}) outside the frame.`);
  });

  // Animations: drop references to frames that do not exist.
  const anims: SourceAnimation[] = [];
  for (const a of animations) {
    const good: number[] = [];
    for (const r of a.frames) {
      if (Number.isInteger(r) && r >= 0 && r < frames.length) good.push(r);
      else warnings.push(`Animation "${a.name}" refers to missing frame ${r}; the reference was dropped.`);
    }
    if (!good.length) {
      warnings.push(`Animation "${a.name}" has no usable frames and was left out.`);
      continue;
    }
    (a.events ?? []).forEach((e) => {
      if (!Number.isInteger(e.frame) || e.frame < 0 || e.frame >= good.length)
        warnings.push(`Animation "${a.name}" has event "${e.name}" on frame ${e.frame}, which is not in the animation.`);
    });
    anims.push({ ...a, frames: good });
  }

  // The sequence of source frames, one cell each.
  let seq: number[];
  const animSheetFrames: number[][] = [];
  if (options.order === 'animations' && anims.length) {
    seq = [];
    for (const a of anims) {
      const run: number[] = [];
      for (const s of a.frames) {
        run.push(seq.length);
        seq.push(s);
      }
      animSheetFrames.push(run);
    }
    const used = new Set(seq);
    for (let i = 0; i < frames.length; i++) if (!used.has(i)) seq.push(i);
  } else {
    seq = frames.map((_, i) => i);
    for (const a of anims) animSheetFrames.push(a.frames.slice());
  }

  // Prepare pictures (trim, scale) once per source frame.
  const prep = new Map<number, Prepared>();
  const prepare = (s: number): Prepared => {
    let p = prep.get(s);
    if (p) return p;
    let img = frames[s].image;
    let trimmed = false;
    let trimX = 0;
    let trimY = 0;
    if (options.trim) {
      const b = trimBounds(img);
      if (b && (b.w !== img.width || b.h !== img.height)) {
        img = cropImage(img, b.x, b.y, b.w, b.h);
        trimmed = true;
        trimX = b.x;
        trimY = b.y;
      }
    }
    p = { img: scaleNearest(img, scale), trimmed, trimX, trimY };
    prep.set(s, p);
    return p;
  };

  const n = seq.length;
  const cw = seq.map((s) => prepare(s).img.width + 2 * padding);
  const ch = seq.map((s) => prepare(s).img.height + 2 * padding);
  const pos: { x: number; y: number }[] = new Array(n); // cell origins
  let W = 0;
  let H = 0;

  switch (options.layout) {
    case 'horizontal': {
      let x = margin;
      for (let i = 0; i < n; i++) {
        pos[i] = { x, y: margin };
        x += cw[i] + spacing;
      }
      W = x - spacing + margin;
      H = 2 * margin + Math.max(...ch);
      break;
    }
    case 'vertical': {
      let y = margin;
      for (let i = 0; i < n; i++) {
        pos[i] = { x: margin, y };
        y += ch[i] + spacing;
      }
      H = y - spacing + margin;
      W = 2 * margin + Math.max(...cw);
      break;
    }
    case 'grid': {
      const cols = Math.max(1, Math.min(n, Math.floor(options.columns ?? Math.ceil(Math.sqrt(n)))));
      const rows = Math.ceil(n / cols);
      const cellW = Math.max(...cw);
      const cellH = Math.max(...ch);
      for (let i = 0; i < n; i++) pos[i] = { x: margin + (i % cols) * (cellW + spacing), y: margin + Math.floor(i / cols) * (cellH + spacing) };
      W = 2 * margin + cols * cellW + (cols - 1) * spacing;
      H = 2 * margin + rows * cellH + (rows - 1) * spacing;
      break;
    }
    case 'packed': {
      const maxW = Math.max(1, Math.floor(options.maxWidth ?? 2048));
      const limit = maxW - margin; // right edge a cell may reach
      const order = seq.map((_, i) => i).sort((a, b) => ch[b] - ch[a] || (frames[seq[a]].name < frames[seq[b]].name ? -1 : frames[seq[a]].name > frames[seq[b]].name ? 1 : 0) || a - b);
      let x = margin;
      let y = margin;
      let shelfH = 0;
      let right = 0;
      let wide = false;
      for (const i of order) {
        if (x > margin && x + cw[i] > limit) {
          y += shelfH + spacing;
          x = margin;
          shelfH = 0;
        }
        if (x + cw[i] > limit) wide = true;
        pos[i] = { x, y };
        x += cw[i] + spacing;
        shelfH = Math.max(shelfH, ch[i]);
        right = Math.max(right, pos[i].x + cw[i]);
      }
      if (wide) warnings.push(`A frame is wider than the maximum sheet width (${maxW}); the sheet was made wider.`);
      W = right + margin;
      H = y + shelfH + margin;
      break;
    }
  }

  if (options.powerOfTwo) {
    W = nextPow2(W);
    H = nextPow2(H);
  }
  if (W > MAX_SHEET_SIZE || H > MAX_SHEET_SIZE) {
    errors.push(`The sheet would be ${W} x ${H} pixels; the most allowed is ${MAX_SHEET_SIZE} in each direction.`);
    return failure(errors, warnings, scale);
  }

  // Draw.
  const data = new Uint8Array(W * H * 4);
  const placed: PlacedFrame[] = [];
  for (let i = 0; i < n; i++) {
    const s = seq[i];
    const src = frames[s];
    const p = prepare(s);
    const px = pos[i].x + padding;
    const py = pos[i].y + padding;
    for (let row = 0; row < p.img.height; row++) {
      data.set(p.img.data.subarray(row * p.img.width * 4, (row + 1) * p.img.width * 4), ((py + row) * W + px) * 4);
    }
    const pv = src.pivot ?? { x: src.image.width / 2, y: src.image.height };
    placed.push({
      index: i,
      source: s,
      name: src.name,
      x: px,
      y: py,
      w: p.img.width,
      h: p.img.height,
      trimmed: p.trimmed,
      sourceX: p.trimX * scale,
      sourceY: p.trimY * scale,
      sourceW: src.image.width * scale,
      sourceH: src.image.height * scale,
      durationMs: src.durationMs,
      pivot: { x: pv.x * scale, y: pv.y * scale },
    });
  }

  const bg = options.background;
  if (bg && bg[3] > 0) {
    const ba = bg[3] / 255;
    for (let o = 0; o < data.length; o += 4) {
      const a = data[o + 3];
      if (a === 255) continue;
      const sa = a / 255;
      const oa = sa + ba * (1 - sa);
      for (let c = 0; c < 3; c++) data[o + c] = Math.round((data[o + c] * sa + bg[c] * ba * (1 - sa)) / oa);
      data[o + 3] = Math.round(oa * 255);
    }
  }

  const outAnims: PlacedAnimation[] = anims.map((a, k) => {
    const fr = animSheetFrames[k];
    return {
      name: a.name,
      from: Math.min(...fr),
      to: Math.max(...fr),
      frames: fr,
      loop: a.loop,
      direction: a.direction ?? 'forward',
      tags: (a.tags ?? []).slice(),
      events: (a.events ?? []).map((e) => ({ frame: e.frame, name: e.name })),
    };
  });

  return { width: W, height: H, data, frames: placed, animations: outAnims, scale, warnings, errors };
}
