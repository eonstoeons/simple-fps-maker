/**
 * The built-in texture generator: a seamless material from texgen.ts, in the look the settings ask for. Doors,
 * switches, conveyors and menu panels are designs, not plain surfaces: they are drawn over a material here (a frame,
 * panels, a handle, a lever…).
 */
import { registerBuiltIn, type BuiltInRequest, type BuiltInResult } from '../generate';
import { hexToRgb, type RGBAImage } from '../image';
import { paletteOf } from '../settings';
import { findMaterial, generateTexture, materialMaps, MATERIALS, type TexRequest } from '../texgen';

type Design = 'door' | 'door-tech' | 'door-blast' | 'door-wood' | 'switch' | 'conveyor' | 'panel-bg';

const DESIGNS: Record<string, { design: Design; base: string }> = {
  door: { design: 'door', base: 'metal-plate' },
  'door-tech': { design: 'door-tech', base: 'tech-panel' },
  'door-blast': { design: 'door-blast', base: 'diamond-plate' },
  'door-wood': { design: 'door-wood', base: 'wood-planks' },
  switch: { design: 'switch', base: 'metal-plate' },
  conveyor: { design: 'conveyor', base: 'metal-plate' },
  'panel-bg': { design: 'panel-bg', base: 'tech-panel' },
  panels: { design: 'panel-bg', base: 'concrete-panels' },
};

/** The material a request means: the item's hint, else its words, else its name. */
export function materialFor(r: Pick<BuiltInRequest, 'item' | 'words'>): { material: string; design: Design | null } | null {
  const hint = r.item.hint ?? '';
  // Words that name a material outright win over the item's usual one ("wooden security door" is wood).
  const said = findMaterial(r.words);
  if (DESIGNS[hint]) {
    const d = DESIGNS[hint];
    if (d.design === 'panel-bg' && hint === 'panels') return { material: said?.id ?? d.base, design: null };
    return { material: said && /wood|metal|steel|rust|iron|tech|plate|stone|brick/.test(r.words) ? said.id : d.base, design: d.design };
  }
  if (said) return { material: said.id, design: null };
  if (MATERIALS.some((m) => m.id === hint)) return { material: hint, design: null };
  const byHint = findMaterial(hint.replace(/-/g, ' '));
  if (byHint) return { material: byHint.id, design: null };
  const byName = findMaterial(r.item.name);
  return byName ? { material: byName.id, design: null } : null;
}

// ---------------------------------------------------------------- drawing designs over a material

function shade(img: RGBAImage, x0: number, y0: number, w: number, h: number, k: number): void {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++)
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) {
      const i = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c++) img.data[i + c] = k >= 1 ? img.data[i + c] + (255 - img.data[i + c]) * (k - 1) : img.data[i + c] * k;
    }
}

function fill(img: RGBAImage, x0: number, y0: number, w: number, h: number, rgb: [number, number, number], mix = 1): void {
  for (let y = Math.max(0, y0); y < Math.min(img.height, y0 + h); y++)
    for (let x = Math.max(0, x0); x < Math.min(img.width, x0 + w); x++) {
      const i = (y * img.width + x) * 4;
      for (let c = 0; c < 3; c++) img.data[i + c] = img.data[i + c] * (1 - mix) + rgb[c] * mix;
    }
}

/** A raised (or sunk) bevelled box: light on the top and left, dark on the bottom and right. */
function bevel(img: RGBAImage, x: number, y: number, w: number, h: number, t: number, raised = true): void {
  const hi = raised ? 1.35 : 0.55;
  const lo = raised ? 0.55 : 1.3;
  shade(img, x, y, w, t, hi);
  shade(img, x, y + t, t, h - t, hi);
  shade(img, x, y + h - t, w, t, lo);
  shade(img, x + w - t, y, t, h - t, lo);
}

function design(img: RGBAImage, d: Design, accent: [number, number, number]): void {
  const s = img.width;
  const u = Math.max(1, Math.round(s / 32));
  if (d === 'door' || d === 'door-wood' || d === 'door-tech' || d === 'door-blast') {
    // Frame round the edge (it tiles: the door is one cell wide).
    bevel(img, 0, 0, s, s, 2 * u, true);
    shade(img, 2 * u, 2 * u, s - 4 * u, s - 4 * u, 0.92);
    if (d === 'door-tech') {
      // Two sliding halves meeting in the middle, a light strip down the seam.
      bevel(img, 3 * u, 3 * u, s / 2 - 4 * u, s - 6 * u, u, true);
      bevel(img, s / 2 + u, 3 * u, s / 2 - 4 * u, s - 6 * u, u, true);
      fill(img, s / 2 - u, 3 * u, 2 * u, s - 6 * u, accent, 0.85);
    } else if (d === 'door-blast') {
      // Heavy slab with yellow-black hazard bands and bolts.
      bevel(img, 3 * u, 3 * u, s - 6 * u, s - 6 * u, 2 * u, true);
      for (let y = Math.round(s * 0.42); y < Math.round(s * 0.58); y++)
        for (let x = 4 * u; x < s - 4 * u; x++) {
          const stripe = Math.floor((x + y) / (3 * u)) % 2 === 0;
          fill(img, x, y, 1, 1, stripe ? [222, 180, 32] : [24, 22, 20], 0.9);
        }
      for (const [bx, by] of [[6, 6], [s / u - 8, 6], [6, s / u - 8], [s / u - 8, s / u - 8]]) bevel(img, bx * u, by * u, 2 * u, 2 * u, Math.max(1, u >> 1), true);
    } else {
      // Panelled door: two raised panels, a handle on the right.
      bevel(img, 5 * u, 4 * u, s - 10 * u, Math.round(s * 0.38), u, true);
      bevel(img, 5 * u, Math.round(s * 0.5), s - 10 * u, Math.round(s * 0.4), u, true);
      fill(img, s - 8 * u, Math.round(s * 0.45), 2 * u, 3 * u, d === 'door-wood' ? [176, 140, 60] : [190, 190, 196], 1);
      bevel(img, s - 8 * u, Math.round(s * 0.45), 2 * u, 3 * u, Math.max(1, u >> 1), true);
    }
    return;
  }
  if (d === 'switch') {
    // A plate with a lever and a lamp.
    bevel(img, Math.round(s * 0.25), Math.round(s * 0.2), Math.round(s * 0.5), Math.round(s * 0.6), u, true);
    fill(img, Math.round(s * 0.45), Math.round(s * 0.3), Math.round(s * 0.1), Math.round(s * 0.3), [40, 40, 44], 1);
    fill(img, Math.round(s * 0.43), Math.round(s * 0.26), Math.round(s * 0.14), Math.round(s * 0.08), [200, 40, 30], 1);
    bevel(img, Math.round(s * 0.43), Math.round(s * 0.26), Math.round(s * 0.14), Math.round(s * 0.08), Math.max(1, u >> 1), true);
    fill(img, Math.round(s * 0.46), Math.round(s * 0.68), Math.round(s * 0.08), Math.round(s * 0.06), accent, 1);
    return;
  }
  if (d === 'conveyor') {
    // Rollers across the belt (seamless: an even number of rollers per tile).
    const n = 4;
    for (let k = 0; k < n; k++) {
      const y = Math.round((k * s) / n);
      shade(img, 0, y, s, Math.round(s / n), 0.8);
      bevel(img, 0, y + u, s, Math.round(s / n) - 2 * u, u, true);
    }
    return;
  }
  // panel-bg: a framed panel with a lit header strip.
  bevel(img, 2 * u, 2 * u, s - 4 * u, s - 4 * u, u, false);
  fill(img, 3 * u, 3 * u, s - 6 * u, 3 * u, accent, 0.6);
}

// ---------------------------------------------------------------- the generator

export function materialBuiltIn(r: BuiltInRequest): BuiltInResult {
  const m = materialFor(r);
  if (!m) throw new Error(`No built-in material fits "${r.words || r.item.name}". Try words like concrete, brick, rusted metal, tiles or wood.`);
  const s = r.settings;
  const req: TexRequest = {
    material: m.material,
    size: s.size,
    seed: r.seed,
    condition: s.condition,
    era: s.era,
    lighting: s.lighting,
    overlays: s.overlays,
    ...(paletteOf(s).length ? { palette: paletteOf(s) } : {}),
    ...(s.tint ? { tint: s.tint } : {}),
    brightness: s.brightness,
    variant: r.variation,
  };
  const tex = generateTexture(req);
  const notes = [...tex.notes];
  if (m.design) {
    const accent = (s.lighting === 'emissive' ? hexToRgb('#5ad1ff') : s.tint ? hexToRgb(s.tint) : [210, 168, 40]) as [number, number, number];
    design(tex.image, m.design, accent);
    notes.push(`${tex.material.name} with a ${m.design.replace('-', ' ')} design drawn over it.`);
  }
  const extras = materialMaps(tex).map((x) => ({ name: x.kind, image: x.image, provenance: x.provenance, note: x.note }));
  return { frames: [tex.image], extras, notes };
}

registerBuiltIn('material', materialBuiltIn);
