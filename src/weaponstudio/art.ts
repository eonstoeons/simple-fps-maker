/**
 * The Weapon Studio's built-in weapon maker: a first-person weapon built from simple 3D parts (receiver, barrel,
 * magazine, slide, stock, sights, blades, limbs…), held by the player's hands, posed for every frame and drawn by the
 * project's own 3D renderer (model3d/raster.ts) with first-person perspective. Nothing is scaled or slid as a flat
 * picture: aiming looks down the model's own sights; a reload takes the magazine out and puts a new one in; a pump is
 * worked; a bow is drawn. Runs on this computer, no image service.
 *
 * The hands are drawn in grey with the game's hand codes in alpha (project/hands.ts), so each game colours them with its
 * own skin and sleeves. Frames are 320 × 200 (the screen, at half size); the sheet's animations are the ones the game
 * plays (src/weaponstudio/engine.ts): idle, fire, reload, aim, aimfire, draw (bows), heavy (melee).
 */
import { chain, Geo, ID, move, rotX, rotY, rotZ, type Xf } from '../assetgen/builtins/prop-geo';
import { makeTexture, mat, type Mat } from '../assetgen/builtins/prop-tex';
import { blank, type RGBAImage } from '../assetgen/image';
import { framesToSheet, sheetToFrames, type FrameAnimation } from '../assetgen/sheet';
import { hashString, Rng } from '../music/rng';
import { renderModel, type RenderLight } from '../model3d/raster';
import type { ModelData } from '../model3d/types';
import type { SpriteSheet } from '../project/media';
import { categoryOf, type WeaponDesign, type WeaponFamily } from './def';

export const FRAME_W = 320;
export const FRAME_H = 200;

/** The animations the maker draws for each kind (the ones the game plays for it). */
// reloadempty: the reload from an empty magazine, which also chambers a round (racks the slide, works the bolt or the
// pump); drawn only for weapons that have such a step (see animationParts), the game plays 'reload' for the others.
export const ANIMATION_PARTS: Record<WeaponFamily, readonly string[]> = {
  firearm: ['idle', 'fire', 'reload', 'reloadempty', 'aim', 'aimfire'],
  shotgun: ['idle', 'fire', 'reload', 'reloadempty', 'aim', 'aimfire'],
  launcher: ['idle', 'fire', 'reload', 'reloadempty', 'aim', 'aimfire'],
  energy: ['idle', 'fire', 'reload', 'reloadempty', 'aim', 'aimfire'],
  melee: ['idle', 'fire', 'heavy'],
  bow: ['idle', 'fire', 'reload', 'draw', 'aim'],
  crossbow: ['idle', 'fire', 'reload', 'aim', 'aimfire'],
};

export interface WeaponArt {
  sheet: RGBAImage;
  meta: SpriteSheet;
  pickup: RGBAImage;
  /** Where the muzzle and the sights are on a frame (0 to 1 across and down). */
  muzzle: [number, number];
  sight: [number, number];
  notes: string[];
}

// ---------------------------------------------------------------- colours and materials from words

type RGB = [number, number, number];
interface Kit {
  metal: Mat;
  dark: Mat;
  furn: Mat;
  accent: Mat;
  glow: Mat;
  skin: Mat;
  sleeve: Mat;
  flash: Mat;
  core: Mat;
  shell: Mat;
  brass: Mat;
  edge: Mat;
  string: Mat;
  words: string;
}

const has = (t: string, re: RegExp) => re.test(t);
const hex = (s: string): RGB => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

function kitFor(d: WeaponDesign, rng: Rng): Kit {
  const t = `${d.look.words} ${d.name}`.toLowerCase();
  const fam = categoryOf(d.category).family;
  const j = (c: RGB): RGB => c.map((v) => Math.max(0, Math.min(255, Math.round(v * (0.94 + rng.next() * 0.12))))) as RGB;
  let metal: RGB = [62, 64, 70];
  let furn: RGB = [34, 35, 38];
  let accent: RGB = [90, 92, 98];
  let glow: RGB = [90, 220, 255];
  let wood = fam === 'bow' || fam === 'crossbow' || d.category === 'double' || d.category === 'revolver' || d.category === 'shotgun' || d.category === 'staff' || d.category === 'spear' || d.category === 'club';
  if (has(t, /\b(chrome|silver|stainless|nickel|steel)\b/)) metal = [168, 172, 182];
  if (has(t, /\b(gold|golden|gilded)\b/)) (metal = [206, 164, 64]), (accent = [230, 196, 90]);
  if (has(t, /\b(black|tactical|stealth|night|shadow)\b/)) (metal = [36, 36, 40]), (furn = [24, 24, 26]);
  if (has(t, /\b(tan|desert|sand|coyote)\b/)) furn = [176, 146, 102];
  if (has(t, /\b(olive|military|army|green|camo|jungle)\b/)) furn = [84, 94, 58];
  if (has(t, /\b(white|futuristic|sci-?fi|space|clean|lab)\b/)) (furn = [214, 218, 224]), (accent = [70, 74, 84]);
  if (has(t, /\b(red|crimson|blood)\b/)) accent = [170, 40, 36];
  if (has(t, /\b(blue|cobalt)\b/)) accent = [50, 90, 180];
  if (has(t, /\b(alien|organic|xeno|bio|flesh|insect)\b/)) (metal = [92, 58, 108]), (furn = [64, 40, 76]), (glow = [120, 255, 120]), (accent = [140, 90, 150]);
  if (has(t, /\b(fire|flame|lava|incendiary|hell)\b/)) glow = [255, 140, 40];
  if (has(t, /\b(toxic|poison|acid|radioactive)\b/)) glow = [150, 255, 60];
  if (has(t, /\b(wood|wooden|hunting|medieval|old|antique|western|rustic|vintage)\b/)) wood = true;
  if (has(t, /\b(polymer|plastic|modern|tactical|futuristic|sci-?fi)\b/)) wood = false;
  const rust = has(t, /\b(rust|rusty|rusted|scrap|junk|crude|makeshift|improvised|post-?apocalyptic)\b/);
  const worn = rust || has(t, /\b(worn|old|battered|damaged|used|dirty)\b/);
  const metalMat = rust
    ? mat(`w-metal-rust`, { base: 'rusted-metal', color: j(metal), keep: 0.55 })
    : mat(`w-metal-${metal.join('-')}`, { color: j(metal), grain: worn ? 0.1 : 0.045 });
  const furnMat = wood ? mat('w-wood', { base: 'wood-planks', color: j([118, 74, 42]), keep: 0.35, contrast: 0.8 }) : mat(`w-furn-${furn.join('-')}`, { color: j(furn), grain: 0.05 });
  const flash = d.effects.flashColor && /^#[0-9a-f]{6}$/i.test(d.effects.flashColor) ? hex(d.effects.flashColor) : ([255, 210, 122] as RGB);
  return {
    metal: metalMat,
    dark: mat('w-dark', { color: j([metal[0] * 0.55, metal[1] * 0.55, metal[2] * 0.55].map(Math.round) as RGB), grain: 0.04 }),
    furn: furnMat,
    accent: mat(`w-accent-${accent.join('-')}`, { color: j(accent), grain: 0.04 }),
    glow: mat(`w-glow-${glow.join('-')}`, { color: glow, unlit: true, glow: 1.2 }),
    skin: mat('hand-skin', { color: [196, 196, 196], grain: 0.025 }),
    sleeve: mat('hand-sleeve', { color: [128, 128, 128], grain: 0.07 }),
    flash: mat(`w-flash-${flash.join('-')}`, { color: flash, unlit: true, glow: 1.3 }),
    core: mat('w-flash-core', { color: [255, 250, 226], unlit: true, glow: 1.4 }),
    shell: mat('w-shell', { color: [176, 36, 32], grain: 0.05 }),
    brass: mat('w-brass', { color: [196, 156, 70], grain: 0.04 }),
    edge: mat('w-edge', { color: has(t, /\b(gold|golden)\b/) ? [230, 200, 110] : [196, 200, 208], grain: 0.03 }),
    string: mat('w-string', { color: [218, 210, 186], grain: 0.02 }),
    words: t,
  };
}

// ---------------------------------------------------------------- small solids

/** A rod along Z from z0 to z1 at (x, y). */
function rodZ(g: Geo, m: Mat, x: number, y: number, z0: number, z1: number, r: number, segs = 10): void {
  g.at(chain(move(x, y, 0), rotX(-90)), () => g.cyl(m, r, -z0, -z1, segs));
}
/** A rod along Y. */
function rodY(g: Geo, m: Mat, x: number, z: number, y0: number, y1: number, r: number, segs = 10): void {
  g.at(move(x, 0, z), () => g.cyl(m, r, y0, y1, segs));
}
/** A box by its centre and size. */
function cube(g: Geo, m: Mat, cx: number, cy: number, cz: number, w: number, h: number, d: number): void {
  g.box(m, cx - w / 2, cy - h / 2, cz - d / 2, cx + w / 2, cy + h / 2, cz + d / 2);
}

// ---------------------------------------------------------------- the weapons (weapon space: the right hand's grip at
// the origin, the barrel along -Z, up +Y; metres)

type Part = 'mag' | 'slide' | 'bolt' | 'pump' | 'cyl' | 'barrels' | 'ammo' | 'string';

interface Spec {
  family: WeaponFamily;
  cat: string;
  /** Receiver: length (front at -len·0.62), height, width. */
  len: number;
  h: number;
  w: number;
  /** Barrel past the receiver, and its radius. */
  barrel: number;
  bore: number;
  stock: 'none' | 'full' | 'short';
  mag: 'none' | 'box' | 'curved' | 'drum' | 'grip' | 'tube' | 'cell';
  magLen: number;
  guard: number;
  sight: 'iron' | 'dot' | 'scope';
  barrels: number;
  action: 'slide' | 'bolt' | 'pump' | 'break' | 'revolver' | 'none';
}

function specFor(d: WeaponDesign): Spec {
  const c = categoryOf(d.category);
  const style = d.stats.ads.style;
  const sight: Spec['sight'] = !d.stats.ads.on ? 'iron' : style === 'scope' || style === 'longscope' || style === 'thermal' ? 'scope' : style === 'iron' ? 'iron' : 'dot';
  const base: Spec = { family: c.family, cat: c.id, len: 0.32, h: 0.06, w: 0.04, barrel: 0.22, bore: 0.008, stock: 'full', mag: 'box', magLen: 0.16, guard: 0.18, sight, barrels: 1, action: 'bolt' };
  // prettier-ignore
  const by: Record<string, Partial<Spec>> = {
    pistol: { len: 0.19, h: 0.034, w: 0.028, barrel: 0.006, bore: 0.006, stock: 'none', mag: 'grip', magLen: 0.1, guard: 0, action: 'slide' },
    revolver: { len: 0.13, h: 0.042, w: 0.034, barrel: 0.13, bore: 0.009, stock: 'none', mag: 'none', guard: 0, action: 'revolver' },
    'assault-rifle': { mag: 'curved', magLen: 0.17 },
    'burst-rifle': { mag: 'box', magLen: 0.15 },
    smg: { len: 0.24, h: 0.055, barrel: 0.1, stock: 'short', mag: 'box', magLen: 0.2, guard: 0.08 },
    'machine-gun': { len: 0.38, h: 0.08, w: 0.05, barrel: 0.32, mag: 'drum', magLen: 0.12, guard: 0.2 },
    minigun: { len: 0.36, h: 0.12, w: 0.12, barrel: 0.42, bore: 0.008, stock: 'none', mag: 'drum', magLen: 0.16, guard: 0, barrels: 6, action: 'none' },
    sniper: { len: 0.34, barrel: 0.44, mag: 'box', magLen: 0.08, guard: 0.24 },
    marksman: { len: 0.34, barrel: 0.3, mag: 'box', magLen: 0.1 },
    shotgun: { len: 0.3, h: 0.062, barrel: 0.36, bore: 0.011, mag: 'tube', magLen: 0, guard: 0.16, action: 'pump' },
    double: { len: 0.17, h: 0.05, w: 0.05, barrel: 0.42, bore: 0.011, mag: 'none', guard: 0.18, barrels: 2, action: 'break' },
    'rocket-launcher': { len: 0.5, h: 0.11, w: 0.11, barrel: 0.5, bore: 0.052, stock: 'none', mag: 'none', guard: 0, action: 'none' },
    'grenade-launcher': { len: 0.2, h: 0.07, w: 0.05, barrel: 0.2, bore: 0.02, stock: 'short', mag: 'none', guard: 0.1, action: 'revolver' },
    energy: { len: 0.34, h: 0.07, w: 0.05, barrel: 0.16, bore: 0.012, stock: 'short', mag: 'cell', magLen: 0.08, guard: 0.14, action: 'none' },
    alien: { len: 0.3, h: 0.08, w: 0.06, barrel: 0.14, bore: 0.014, stock: 'short', mag: 'cell', magLen: 0.08, guard: 0.12, action: 'none' },
    experimental: { len: 0.32, h: 0.07, w: 0.05, barrel: 0.18, bore: 0.012, stock: 'short', mag: 'cell', magLen: 0.08, guard: 0.14, action: 'none' },
    crossbow: { len: 0.5, h: 0.05, w: 0.04, barrel: 0, bore: 0.006, stock: 'full', mag: 'none', guard: 0, action: 'none' },
  };
  const s = { ...base, ...(by[c.id] ?? {}) };
  if (s.magLen && d.stats.magazine >= 60 && s.mag !== 'grip' && s.mag !== 'tube' && s.mag !== 'cell') s.mag = 'drum';
  return s;
}

/** Height of the line along the sights above the grip (weapon space), and how far back the rear sight is. */
function sightLine(s: Spec): { y: number; z: number } {
  const top = 0.05 + s.h;
  if (s.cat === 'rocket-launcher') return { y: 0.05 + s.h / 2 + s.bore + 0.062, z: -0.12 };
  if (s.family === 'crossbow') return { y: top + 0.03, z: 0.0 };
  return { y: top + (s.sight === 'scope' ? 0.048 : s.sight === 'dot' ? 0.034 : 0.016), z: s.sight === 'scope' ? 0.05 : -0.02 };
}

/** The muzzle in weapon space. */
function muzzleOf(s: Spec): [number, number, number] {
  const front = -s.len * 0.62;
  const y = s.cat === 'rocket-launcher' ? 0.05 + s.h / 2 : 0.05 + s.h * 0.62;
  return [0, y, front - s.barrel];
}

function gun(g: Geo, k: Kit, s: Spec, p: Partial<Record<Part, Xf>>, hide: ReadonlySet<Part>): void {
  const front = -s.len * 0.62;
  const rear = s.len * 0.38;
  const y0 = 0.05;
  const top = y0 + s.h;
  const by = y0 + s.h * 0.62;
  if (s.cat === 'rocket-launcher') {
    // A tube over the shoulder: grip, front grip, sight, a rocket at the front.
    const cy = y0 + s.h / 2;
    rodZ(g, k.furn, 0, cy, rear + 0.3, front - s.barrel, s.bore + 0.008, 16);
    rodZ(g, k.dark, 0, cy, front - s.barrel + 0.02, front - s.barrel - 0.015, s.bore + 0.016, 16);
    rodZ(g, k.dark, 0, cy, rear + 0.32, rear + 0.27, s.bore + 0.014, 16);
    cube(g, k.metal, 0, y0 - 0.01, -0.02, 0.03, 0.04, 0.12);
    // The sight on top of the tube: a hood with a notch the aim looks through.
    cube(g, k.accent, 0, cy + s.bore + 0.028, -0.15, 0.05, 0.034, 0.07);
    cube(g, k.dark, -0.016, cy + s.bore + 0.055, -0.12, 0.012, 0.02, 0.012);
    cube(g, k.dark, 0.016, cy + s.bore + 0.055, -0.12, 0.012, 0.02, 0.012);
    cube(g, k.dark, 0, cy + s.bore + 0.055, -0.4, 0.008, 0.02, 0.008);
    if (!hide.has('ammo'))
      g.at(p.ammo ?? ID, () => {
        g.at(chain(move(0, cy, front - s.barrel - 0.01), rotX(-90)), () => g.lathe(k.edge, [[s.bore - 0.006, 0], [s.bore - 0.006, 0.05], [0.004, 0.13]], { segs: 14 }));
      });
    return;
  }
  // Receiver, with the slide (pistols) or the bolt handle.
  if (s.action === 'slide') {
    g.at(p.slide ?? ID, () => {
      cube(g, k.metal, 0, y0 + s.h * 0.62, (front + rear) / 2, s.w, s.h * 0.76, s.len);
      cube(g, k.dark, 0, top + 0.002, front + 0.012, 0.004, 0.008, 0.006);
      cube(g, k.dark, 0, top + 0.002, rear - 0.01, 0.014, 0.008, 0.006);
    });
    cube(g, k.furn, 0, y0 + s.h * 0.18, (front + rear) / 2 + 0.01, s.w * 0.92, s.h * 0.4, s.len * 0.86);
  } else {
    cube(g, s.family === 'energy' ? k.furn : k.metal, 0, (y0 + top) / 2, (front + rear) / 2, s.w, s.h, s.len);
    cube(g, k.dark, 0, top - 0.004, (front + rear) / 2, s.w * 0.6, 0.008, s.len * 0.8);
    if (s.action === 'bolt' && !hide.has('bolt'))
      g.at(p.bolt ?? ID, () => cube(g, k.dark, s.w / 2 + 0.012, top - s.h * 0.3, rear - s.len * 0.3, 0.024, 0.012, 0.016));
  }
  // Barrel(s).
  if (s.barrels === 6) {
    g.at(p.barrels ?? ID, () => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        rodZ(g, k.dark, Math.cos(a) * 0.028, by + Math.sin(a) * 0.028, front, front - s.barrel, s.bore, 8);
      }
      rodZ(g, k.metal, 0, by, front - s.barrel * 0.3, front - s.barrel * 0.36, 0.042, 14);
      rodZ(g, k.metal, 0, by, front - s.barrel + 0.02, front - s.barrel + 0.04, 0.042, 14);
    });
  } else if (s.barrels === 2) {
    g.at(p.barrels ?? ID, () => {
      rodZ(g, k.metal, -s.bore * 1.05, by, front + 0.01, front - s.barrel, s.bore + 0.003, 12);
      rodZ(g, k.metal, s.bore * 1.05, by, front + 0.01, front - s.barrel, s.bore + 0.003, 12);
      cube(g, k.furn, 0, by - s.bore - 0.012, front - s.guard / 2, s.bore * 3.2, 0.024, s.guard);
    });
  } else if (s.barrel > 0.01) {
    rodZ(g, k.dark, 0, by, front + 0.01, front - s.barrel, s.bore + 0.002, 12);
    // A muzzle device, or an emitter for energy weapons.
    if (s.family === 'energy') {
      for (let i = 0; i < 3; i++) rodZ(g, i === 1 ? k.glow : k.accent, 0, by, front - s.barrel * (0.5 + i * 0.18), front - s.barrel * (0.5 + i * 0.18) - 0.014, s.bore + 0.014, 14);
      rodZ(g, k.glow, 0, by, front - s.barrel - 0.004, front - s.barrel - 0.012, s.bore * 0.7, 10);
    } else if (s.family !== 'launcher') rodZ(g, k.metal, 0, by, front - s.barrel + 0.035, front - s.barrel, s.bore + 0.005, 10);
  }
  // Handguard, or the pump.
  if (s.guard > 0 && s.barrels !== 2) {
    const gz = front - s.guard / 2 + 0.01;
    if (s.action === 'pump') g.at(p.pump ?? ID, () => cube(g, k.furn, 0, by - s.bore - 0.018, gz - 0.06, s.w * 0.95, 0.036, s.guard));
    else cube(g, k.furn, 0, by - 0.002, gz, s.w + 0.008, s.h * 0.82, s.guard);
  }
  if (s.mag === 'tube') rodZ(g, k.dark, 0, by - s.bore - 0.018, front, front - s.barrel * 0.8, s.bore * 0.85, 10);
  // Revolver cylinder (grenade launcher drum).
  if (s.action === 'revolver')
    g.at(p.cyl ?? ID, () => {
      const r = s.cat === 'grenade-launcher' ? 0.055 : 0.024;
      rodZ(g, k.metal, 0, by - (s.cat === 'grenade-launcher' ? 0.02 : 0.004), front + 0.04, front + 0.04 - (s.cat === 'grenade-launcher' ? 0.12 : 0.045), r, 12);
    });
  // Pistol grip (the right hand holds it).
  if (s.cat !== 'minigun') g.at(chain(move(0, y0 + 0.01, 0.012), rotX(-16)), () => cube(g, k.furn, 0, -0.045, 0, s.w * 0.9, 0.11, 0.036));
  cube(g, k.dark, 0, y0 - 0.012, -0.035, 0.008, 0.028, 0.03);
  // Stock.
  if (s.stock === 'full') {
    cube(g, k.furn, 0, (y0 + top) / 2 - 0.008, rear + 0.13, s.w * 0.9, s.h * 1.05, 0.26);
    cube(g, k.dark, 0, (y0 + top) / 2 - 0.008, rear + 0.265, s.w * 0.95, s.h * 1.15, 0.012);
  } else if (s.stock === 'short') cube(g, k.furn, 0, top - s.h * 0.4, rear + 0.08, s.w * 0.5, s.h * 0.5, 0.16);
  // Minigun: a carry handle on top, a grip below it.
  if (s.cat === 'minigun') {
    cube(g, k.dark, 0, top + 0.03, -0.14, 0.02, 0.02, 0.2);
    cube(g, k.furn, 0, y0 - 0.04, 0, 0.03, 0.1, 0.035);
  }
  // Coils and glowing parts.
  if (s.family === 'energy') {
    for (let i = 0; i < 3; i++) cube(g, k.glow, s.w / 2 + 0.002, by, front + 0.04 + i * 0.05, 0.004, s.h * 0.4, 0.018);
    cube(g, k.accent, 0, top + 0.012, front + s.len * 0.3, s.w * 0.7, 0.02, s.len * 0.4);
  }
  // Magazine.
  if (s.mag !== 'none' && s.mag !== 'tube' && !hide.has('mag'))
    g.at(p.mag ?? ID, () => {
      if (s.mag === 'grip') cube(g, k.dark, 0, -0.1, 0.03, s.w * 0.8, 0.012, 0.034);
      else if (s.mag === 'drum') rodZ(g, k.dark, 0, y0 - s.magLen * 0.45, -0.04 + 0.04, -0.04 - 0.04, s.magLen * 0.45, 16);
      else if (s.mag === 'cell') {
        cube(g, k.accent, 0, y0 - 0.03, -0.04, s.w * 0.8, 0.06, s.magLen);
        cube(g, k.glow, s.w * 0.4 + 0.001, y0 - 0.03, -0.04, 0.003, 0.04, s.magLen * 0.6);
      } else if (s.mag === 'curved') {
        g.at(move(0, y0, -0.05), () => {
          cube(g, k.dark, 0, -s.magLen * 0.28, 0.0, s.w * 0.7, s.magLen * 0.56, 0.05);
          g.at(chain(move(0, -s.magLen * 0.56, 0), rotX(22)), () => cube(g, k.dark, 0, -s.magLen * 0.22, -0.008, s.w * 0.7, s.magLen * 0.44, 0.05));
        });
      } else cube(g, k.dark, 0, y0 - s.magLen / 2, -0.05, s.w * 0.7, s.magLen, 0.045);
    });
  // Sights.
  const sl = sightLine(s);
  if (s.sight === 'scope') {
    g.at(move(0, sl.y, 0), () => {
      rodZ(g, k.dark, 0, 0, sl.z + 0.02, sl.z - 0.24, 0.016, 14);
      rodZ(g, k.dark, 0, 0, sl.z + 0.04, sl.z - 0.02, 0.022, 14);
      rodZ(g, k.dark, 0, 0, sl.z - 0.2, sl.z - 0.26, 0.024, 14);
      rodZ(g, k.glow, 0, 0, sl.z + 0.0405, sl.z + 0.04, 0.012, 12);
    });
    cube(g, k.dark, 0, top + 0.012, -0.05, 0.012, 0.024, 0.02);
    cube(g, k.dark, 0, top + 0.012, -0.15, 0.012, 0.024, 0.02);
  } else if (s.sight === 'dot') {
    cube(g, k.dark, 0, top + 0.006, sl.z - 0.03, 0.03, 0.012, 0.05);
    cube(g, k.dark, -0.014, sl.y, sl.z - 0.03, 0.004, 0.04, 0.004);
    cube(g, k.dark, 0.014, sl.y, sl.z - 0.03, 0.004, 0.04, 0.004);
    cube(g, k.dark, 0, sl.y + 0.018, sl.z - 0.03, 0.032, 0.004, 0.004);
    cube(g, k.glow, 0, sl.y, sl.z - 0.031, 0.004, 0.004, 0.002);
  } else if (s.family !== 'launcher' && s.cat !== 'minigun') {
    // Iron sights: a rear notch and a front post on the line.
    cube(g, k.dark, -0.007, sl.y - 0.004, sl.z, 0.006, 0.016, 0.006);
    cube(g, k.dark, 0.007, sl.y - 0.004, sl.z, 0.006, 0.016, 0.006);
    const fz = s.barrel > 0.05 ? front - s.barrel + 0.05 : front + 0.01;
    cube(g, k.dark, 0, (sl.y + by) / 2, fz, 0.004, sl.y - by + 0.004, 0.006);
  }
}

/** A crossbow: a stock with a prod across the front, a string and a bolt on the rail. */
function crossbow(g: Geo, k: Kit, s: Spec, p: Partial<Record<Part, Xf>>, hide: ReadonlySet<Part>, cocked: boolean): void {
  const y = 0.06;
  cube(g, k.furn, 0, y, -0.12, 0.04, 0.04, 0.5);
  cube(g, k.furn, 0, y - 0.01, 0.22, 0.04, 0.06, 0.24);
  g.at(chain(move(0, y - 0.005, 0.0), rotX(-14)), () => cube(g, k.furn, 0, -0.05, 0, 0.03, 0.1, 0.035));
  const fz = -0.34;
  // The prod: two limbs, swept back a little.
  for (const side of [-1, 1]) g.at(chain(move(0, y + 0.01, fz), rotY(side * -12)), () => cube(g, k.metal, (side * 0.2) / 2, 0, 0, 0.2, 0.014, 0.022));
  const tip = 0.195;
  const sz = cocked ? 0.02 : fz + 0.03;
  g.at(p.string ?? ID, () => {
    for (const side of [-1, 1]) {
      const x0 = side * tip;
      const z0 = fz + 0.04;
      const len = Math.hypot(x0, sz - z0);
      const ang = (Math.atan2(-x0, sz - z0) * 180) / Math.PI;
      g.at(chain(move(x0, y + 0.012, z0), rotY(ang)), () => cube(g, k.string, 0, 0, len / 2, 0.003, 0.003, len));
    }
  });
  if (!hide.has('ammo')) g.at(p.ammo ?? ID, () => bolt(g, k, 0, y + 0.024, sz - 0.01, 0.32));
  void s;
}

/** A standard crossbow bolt (or arrow, longer) lying along -Z from z0. */
function bolt(g: Geo, k: Kit, x: number, y: number, z0: number, len: number): void {
  rodZ(g, k.furn, x, y, z0, z0 - len, 0.004, 6);
  g.at(chain(move(x, y, z0 - len), rotX(-90)), () => g.lathe(k.edge, [[0.007, 0], [0.0005, 0.035]], { segs: 6 }));
  for (const a of [0, 120, 240]) g.at(chain(move(x, y, z0 - 0.02), rotZ(a)), () => cube(g, k.shell, 0, 0.008, 0, 0.002, 0.014, 0.05));
}

/** A bow held upright in the left hand (grip at the origin), string pulled back `pull` metres, an arrow on it unless gone. */
function bow(g: Geo, k: Kit, pull: number, arrow: boolean): void {
  // Bow limbs in plain wood (the planks texture would stripe them), or the weapon's own colour when it is not wood.
  const limb = k.furn.base === 'wood-planks' ? mat('w-bow', { color: [122, 78, 44], grain: 0.07 }) : k.furn;
  const segs = 7;
  const H = 0.62;
  const tips: [number, number][] = [];
  for (const side of [1, -1]) {
    let prev: [number, number] = [0, side * 0.05];
    cube(g, limb, 0, 0, 0, 0.03, 0.12, 0.032);
    for (let i = 1; i <= segs; i++) {
      const t = i / segs;
      const yy = side * (0.05 + t * (H / 2 - 0.05));
      // Limbs curve forward (away from the archer), more as it is drawn.
      const zz = -Math.sin(t * Math.PI * 0.5) * (0.05 + pull * 0.25) + t * t * 0.03;
      const dy = yy - prev[1];
      const dz = zz - prev[0];
      const len = Math.hypot(dy, dz);
      const ang = (Math.atan2(dz, dy) * 180) / Math.PI;
      g.at(chain(move(0, (yy + prev[1]) / 2, (zz + prev[0]) / 2), rotX(ang)), () => cube(g, limb, 0, 0, 0, 0.026 - t * 0.01, len + 0.004, 0.018));
      prev = [zz, yy];
    }
    tips.push([prev[0], prev[1]]);
  }
  // The string, from each tip to the nock point.
  const nock: [number, number] = [0.02 + pull, 0];
  for (const [tz, ty] of tips) {
    const dy = nock[1] - ty;
    const dz = nock[0] - tz;
    const len = Math.hypot(dy, dz);
    const ang = (Math.atan2(dz, dy) * 180) / Math.PI;
    g.at(chain(move(0, (ty + nock[1]) / 2, (tz + nock[0]) / 2), rotX(ang)), () => cube(g, k.string, 0, 0, 0, 0.003, len, 0.003));
  }
  if (arrow) bolt(g, k, 0.012, 0.004, nock[0], 0.7);
}

/** Melee weapons: the handle in the right hand (origin), the business end up (+Y). */
function melee(g: Geo, k: Kit, cat: string): void {
  const blade = (len: number, w: number, guard: number) => {
    cube(g, k.furn, 0, 0, 0, 0.03, 0.12, 0.03);
    cube(g, k.metal, 0, 0.07, 0, guard, 0.016, 0.03);
    g.extrude(k.edge, [[-w / 2, 0.078], [w / 2, 0.078], [w / 2, 0.078 + len * 0.82], [0, 0.078 + len], [-w / 2, 0.078 + len * 0.82]], -0.004, 0.004);
    cube(g, k.metal, 0, -0.07, 0, 0.036, 0.02, 0.036);
  };
  const shaft = (len: number, r: number, m: Mat = k.furn) => rodY(g, m, 0, 0, -0.1, len, r, 10);
  switch (cat) {
    case 'knife':
      blade(0.17, 0.032, 0.05);
      break;
    case 'dagger':
      blade(0.16, 0.026, 0.07);
      break;
    case 'sword':
      blade(0.7, 0.045, 0.16);
      break;
    case 'axe':
      shaft(0.42, 0.015);
      g.extrude(k.metal, [[0, 0.34], [-0.1, 0.3], [-0.13, 0.4], [-0.1, 0.48], [0, 0.44]], -0.008, 0.008);
      cube(g, k.edge, -0.128, 0.39, 0, 0.008, 0.16, 0.018);
      break;
    case 'battle-axe':
      shaft(0.8, 0.018);
      for (const sd of [-1, 1]) g.extrude(k.metal, [[0, 0.62], [sd * 0.16, 0.55], [sd * 0.2, 0.7], [sd * 0.16, 0.85], [0, 0.78]], -0.01, 0.01);
      break;
    case 'hammer':
      shaft(0.55, 0.016);
      cube(g, k.metal, 0, 0.55, 0, 0.2, 0.09, 0.09);
      break;
    case 'club':
      g.lathe(k.furn, [[0.016, -0.1], [0.02, 0.1], [0.034, 0.45], [0.04, 0.55], [0.0, 0.58]], { segs: 10 });
      break;
    case 'spear':
      shaft(1.2, 0.014);
      g.extrude(k.edge, [[-0.022, 1.2], [0.022, 1.2], [0, 1.38]], -0.004, 0.004);
      break;
    case 'staff':
      g.at(move(0, -0.5, 0), () => shaft(1.6, 0.017));
      rodY(g, k.metal, 0, 0, 1.05, 1.1, 0.022);
      break;
    default:
      // Improvised: a length of pipe with a fitting.
      shaft(0.5, 0.017, k.metal);
      rodY(g, k.dark, 0, 0, 0.46, 0.53, 0.026);
  }
}

// ---------------------------------------------------------------- hands (grey, coded: project/hands.ts)

/** The right hand round a grip at the origin (fingers to -Z), its forearm going back and down out of view. */
function rightHand(g: Geo, k: Kit): void {
  cube(g, k.skin, 0.004, -0.04, 0.004, 0.052, 0.085, 0.056);
  for (let i = 0; i < 4; i++) cube(g, k.skin, -0.012, -0.004 - i * 0.021, -0.034, 0.05, 0.018, 0.02);
  g.at(chain(move(-0.026, 0.002, -0.012), rotZ(-20)), () => cube(g, k.skin, 0, 0, 0, 0.016, 0.05, 0.018));
  g.at(chain(move(0.012, -0.085, 0.03), rotX(58)), () => {
    cube(g, k.skin, 0, -0.03, 0, 0.05, 0.07, 0.048);
    cube(g, k.sleeve, 0, -0.26, 0, 0.075, 0.4, 0.07);
  });
}

/** The left hand under a fore-end at the origin (palm up), its forearm going down and to the left. */
function leftHand(g: Geo, k: Kit): void {
  cube(g, k.skin, 0, -0.02, 0, 0.05, 0.028, 0.08);
  for (let i = 0; i < 4; i++) cube(g, k.skin, 0.028, 0.0, -0.03 + i * 0.02, 0.016, 0.04, 0.017);
  cube(g, k.skin, -0.028, 0.0, -0.02, 0.014, 0.036, 0.03);
  g.at(chain(move(-0.01, -0.05, 0.05), rotX(50), rotZ(-28)), () => {
    cube(g, k.skin, 0, -0.02, 0, 0.05, 0.06, 0.045);
    cube(g, k.sleeve, 0, -0.24, 0, 0.075, 0.38, 0.07);
  });
}

/** A left hand holding something at the origin from below (a magazine, a shell, a cell). */
function holdingHand(g: Geo, k: Kit): void {
  cube(g, k.skin, 0, -0.02, 0, 0.055, 0.05, 0.05);
  for (let i = 0; i < 3; i++) cube(g, k.skin, 0.03, 0.005, -0.016 + i * 0.016, 0.012, 0.03, 0.014);
  g.at(chain(move(0, -0.05, 0.03), rotX(40), rotZ(-20)), () => {
    cube(g, k.skin, 0, -0.02, 0, 0.05, 0.06, 0.045);
    cube(g, k.sleeve, 0, -0.24, 0, 0.075, 0.38, 0.07);
  });
}

// ---------------------------------------------------------------- muzzle flash

function flash(g: Geo, k: Kit, at: [number, number, number], size: number, rng: Rng, energy: boolean): void {
  if (size <= 0) return;
  g.at(move(at[0], at[1], at[2]), () => {
    if (energy) {
      g.ball(k.glow, 0.03 * size, 0, 8, 6);
      g.ball(k.core, 0.016 * size, 0, 8, 6);
      return;
    }
    const n = 5 + rng.int(0, 2);
    const turn = rng.next() * 360;
    for (let i = 0; i < n; i++) {
      const len = (0.05 + rng.next() * 0.05) * size;
      g.at(rotZ(turn + (i * 360) / n), () => g.extrude(k.flash, [[-0.008 * size, 0], [0.008 * size, 0], [0, len]], -0.001, 0.001));
    }
    g.at(chain(move(0, 0, -0.03 * size), rotX(-90)), () => g.lathe(k.flash, [[0.018 * size, 0], [0.0, 0.09 * size]], { segs: 8 }));
    g.ball(k.core, 0.017 * size, 0, 8, 6);
  });
}

// ---------------------------------------------------------------- poses and frames

/** Where a pose puts things: the weapon in view, its parts, the left hand, the flash. */
interface Pose {
  gun: Xf;
  parts: Partial<Record<Part, Xf>>;
  hide: Part[];
  /** Left hand in weapon space: on the fore-end ('guard'), on the part it holds (held: 'mag'…), or out of view. */
  left: 'guard' | 'pump' | 'bolt' | 'none' | { at: Xf; holding?: 'mag' | 'shell' | 'cell' | 'rocket' | 'bolt' | 'arrow' };
  flash: number;
  /** Bows: how far the string is drawn (m); crossbows: cocked. */
  pull?: number;
  cocked?: boolean;
}

const FOV = 54;
const F = 1 / Math.tan(((FOV / 2) * Math.PI) / 180);
const NEAR = 0.1;
const FIT = { min: [-1.6, -1, -0.0005] as [number, number, number], max: [1.6, 1, 0.0005] as [number, number, number] };
const LIGHT: RenderLight = { dir: [-0.4, 0.75, 0.55], ambient: 0.48, intensity: 0.7 };

/**
 * First-person perspective on the view-space model (eye at the origin, looking down -Z), into the screen plane. Parts
 * nearer than NEAR (a stock at the shoulder, a forearm going past the eye) are cut off there, as a camera would.
 */
function project(m: ModelData): void {
  for (const p of m.meshes) {
    clipNear(p);
    const a = p.positions;
    for (let i = 0; i < a.length; i += 3) {
      const k = F / -a[i + 2];
      a[i] *= k;
      a[i + 1] *= k;
    }
  }
}

/** Cut a piece's triangles at z = -NEAR, keeping the part in front of the eye (normals, uvs and colours carried along). */
function clipNear(p: ModelData['meshes'][number]): void {
  const P = p.positions;
  const z = (i: number) => P[i * 3 + 2];
  const inside = (i: number) => z(i) <= -NEAR;
  let any = false;
  for (let i = 0; i < P.length / 3; i++) if (!inside(i)) any = true;
  if (!any) return;
  const arrays: [Float32Array | undefined, number][] = [[p.positions, 3], [p.normals, 3], [p.uvs, 2], [p.colors, 4]];
  const out: number[][] = arrays.map(() => []);
  const kept = new Map<number, number>();
  let count = 0;
  const vert = (i: number, j = -1, t = 0): number => {
    if (j < 0) {
      const was = kept.get(i);
      if (was !== undefined) return was;
    }
    arrays.forEach(([arr, n], a) => {
      if (!arr) return;
      for (let k = 0; k < n; k++) out[a].push(j < 0 ? arr[i * n + k] : arr[i * n + k] + (arr[j * n + k] - arr[i * n + k]) * t);
    });
    if (j < 0) kept.set(i, count);
    return count++;
  };
  const idx: number[] = [];
  const I = p.indices;
  for (let t = 0; t < I.length; t += 3) {
    const tri = [I[t], I[t + 1], I[t + 2]];
    const n = tri.filter(inside).length;
    if (n === 0) continue;
    if (n === 3) {
      idx.push(vert(tri[0]), vert(tri[1]), vert(tri[2]));
      continue;
    }
    const poly: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = tri[k];
      const b = tri[(k + 1) % 3];
      if (inside(a)) poly.push(vert(a));
      if (inside(a) !== inside(b)) poly.push(vert(a, b, (-NEAR - z(a)) / (z(b) - z(a))));
    }
    for (let k = 1; k + 1 < poly.length; k++) idx.push(poly[0], poly[k], poly[k + 1]);
  }
  p.positions = Float32Array.from(out[0]);
  if (p.normals) p.normals = Float32Array.from(out[1]);
  if (p.uvs) p.uvs = Float32Array.from(out[2]);
  if (p.colors) p.colors = Float32Array.from(out[3]);
  p.indices = Uint32Array.from(idx);
}

const screenOf = (p: [number, number, number]): [number, number] => {
  const z = Math.min(p[2], -NEAR);
  const x = (p[0] * F) / -z;
  const y = (p[1] * F) / -z;
  return [Math.max(0, Math.min(1, (x + 1.6) / 3.2)), Math.max(0, Math.min(1, (1 - y) / 2))];
};

function apply(x: Xf, p: [number, number, number]): [number, number, number] {
  const m = x.m;
  return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + x.t[0], m[3] * p[0] + m[4] * p[1] + m[5] * p[2] + x.t[1], m[6] * p[0] + m[7] * p[1] + m[8] * p[2] + x.t[2]];
}

class Painter {
  private tex = new Map<string, RGBAImage>();
  constructor(
    private seed: string,
    private worn: boolean,
  ) {}

  /** Draw a model built in view space as one frame, the hand pixels coded. */
  frame(g: Geo, w = FRAME_W, h = FRAME_H): RGBAImage {
    const mats = g.materials();
    const textures = mats.map((m) => {
      let t = this.tex.get(m.id);
      if (!t) {
        t = makeTexture(m, { seed: this.seed, pxPerUnit: 420, condition: this.worn ? 'worn' : 'new', overlays: [], t: 0 }) as unknown as RGBAImage;
        this.tex.set(m.id, t);
      }
      return t;
    });
    const model = g.toModel(mats);
    project(model);
    const view = { width: w, height: h, projection: 'orthographic' as const, fit: FIT, margin: 0, supersample: 2 as const, crisp: true, light: LIGHT };
    const lit = renderModel(model, textures as never, view);
    if (!mats.some((m) => m.id.startsWith('hand-'))) return lit;
    const idModel: ModelData = {
      ...model,
      materials: model.materials.map((mm) => ({
        ...mm,
        texture: undefined,
        unlit: true,
        baseColor: mm.name.startsWith('hand-skin') ? [1, 0, 0, 1] : mm.name.startsWith('hand-sleeve') ? [0, 1, 0, 1] : [0, 0, 1, 1],
      })),
    };
    const id = renderModel(idModel, [], view);
    const d = lit.data;
    const q = id.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0 || q[i + 3] === 0) continue;
      const r = q[i];
      const gg = q[i + 1];
      const b = q[i + 2];
      const code = r > gg && r > b ? 254 : gg > r && gg > b ? 250 : 0;
      if (!code) continue;
      const grey = Math.max(d[i], d[i + 1], d[i + 2]);
      d[i] = d[i + 1] = d[i + 2] = grey;
      d[i + 3] = code;
    }
    return lit;
  }
}

/** The poses of every animation of one kind. */
function posesFor(s: Spec, d: WeaponDesign): Record<string, Pose[]> {
  const fam = s.family;
  const sl = sightLine(s);
  const pistol = s.cat === 'pistol' || s.cat === 'revolver';
  // Hip: the grip low and to the right, the barrel towards the middle of the screen.
  const hip = (dx = 0, dy = 0, dz = 0, rx = 0, ry = 0, rz = 0): Xf => {
    const [x, y, z, yaw, pitch] = HIP[pistol ? 'pistol' : s.cat === 'rocket-launcher' ? 'rocket' : s.cat === 'minigun' ? 'minigun' : 'long'];
    return chain(move(x + dx, y + dy, z + dz), rotY(yaw + ry), rotX(pitch + rx), rotZ(rz));
  };
  // Aiming: the line along the sights through the middle of the screen.
  const ads = (dz = 0, rx = 0): Xf => chain(move(0, -sl.y, -(pistol ? 0.34 : 0.22) - sl.z + dz), rotX(rx));
  const P = (gunXf: Xf, o: Partial<Pose> = {}): Pose => ({ gun: gunXf, parts: {}, hide: [], left: pistol ? 'none' : s.action === 'pump' ? 'pump' : 'guard', flash: 0, ...o });
  const out: Record<string, Pose[]> = {};
  out.idle = [P(hip())];
  if (fam === 'melee') return out;
  if (fam === 'bow') return out;
  const recoil = Math.min(1.6, 0.5 + d.stats.recoil * 0.12);
  const kick = (k: number) => ({ rx: 3.5 * recoil * k, dz: 0.028 * recoil * k });
  const back = (k: number): Partial<Record<Part, Xf>> => (s.action === 'slide' ? { slide: move(0, 0, 0.035 * k) } : s.action === 'pump' ? {} : s.barrels === 6 ? { barrels: rotZ(k * 30) } : {});
  out.fire = [
    P(hip(0, 0, kick(1).dz, kick(1).rx), { flash: 1, parts: back(1) }),
    P(hip(0, 0, kick(0.55).dz, kick(0.55).rx), { flash: 0.45, parts: back(0.6) }),
    P(hip(0, 0, kick(0.15).dz, kick(0.15).rx), { parts: back(0.1) }),
  ];
  if (s.action === 'pump') out.fire.push(P(hip(0, -0.01, 0.01, 1), { parts: { pump: move(0, 0, 0.07) } }), P(hip(0, 0, 0, 0.3), { parts: { pump: move(0, 0, 0.02) } }));
  if (s.action === 'bolt' && s.cat === 'sniper') out.fire.push(P(hip(0, -0.01, 0.01, 1.5, 0, 8), { left: 'bolt', parts: { bolt: move(0, 0, 0.07) } }), P(hip(0, 0, 0, 0.5), { parts: {} }));
  out.aim = [P(ads())];
  out.aimfire = [P(ads(kick(0.8).dz * 0.6, kick(0.8).rx * 0.5), { flash: 0.8, parts: back(1) })];
  // Reloads.
  // Reloading: the gun comes up and in, rolled so its underside (the magazine well) faces the left hand.
  const tilt = (k: number, dy = 0) => hip(-0.035 * k, (0.04 + dy) * k, 0.02 * k, 9 * k, 9 * k, -30 * k);
  const fresh = (y: number, z = 0): Xf => move(0, y, z);
  const r: Pose[] = [];
  let empty: Pose[] | null = null;
  if (s.mag === 'none' && s.action === 'break') {
    // Break open, old shells out, two new ones in, close.
    const open = (k: number) => ({ barrels: chain(move(0, 0.05, -s.len * 0.62), rotX(-34 * k), move(0, -0.05, s.len * 0.62)) });
    r.push(P(tilt(0.5), { parts: open(0.5) }), P(tilt(1), { parts: open(1) }), P(tilt(1, 0.01), { parts: open(1), left: { at: move(0, -0.06, 0.02), holding: 'shell' } }));
    r.push(P(tilt(1), { parts: open(1), left: { at: move(0, 0.02, -0.12), holding: 'shell' } }), P(tilt(1), { parts: open(1), left: 'guard' }), P(tilt(0.4), { parts: open(0.2) }), P(hip()));
  } else if (s.action === 'revolver') {
    const out$ = (k: number) => ({ cyl: chain(move(-0.03 * k, -0.01 * k, 0), rotZ(55 * k)) });
    r.push(P(tilt(0.6), { parts: out$(0.5) }), P(tilt(1), { parts: out$(1) }), P(tilt(1, 0.01), { parts: out$(1), left: { at: move(-0.05, -0.08, -0.05), holding: 'shell' } }));
    r.push(P(tilt(1), { parts: out$(1), left: { at: move(-0.04, -0.03, -0.06), holding: 'shell' } }), P(tilt(1), { parts: out$(1) }), P(tilt(0.5), { parts: out$(0.3) }), P(hip()));
  } else if (s.mag === 'tube' || s.cat === 'rocket-launcher') {
    // Shell by shell (a shotgun), or a new rocket in the front.
    if (s.cat === 'rocket-launcher') {
      r.push(P(tilt(0.6, -0.12)), P(tilt(1, -0.12), { hide: ['ammo'] }), P(tilt(1, -0.12), { hide: ['ammo'], left: { at: move(0, 0.0, -0.95), holding: 'rocket' } }));
      r.push(P(tilt(1, -0.12), { left: { at: move(0, 0.0, -0.85) } }), P(tilt(0.5, -0.12)), P(hip()));
    } else {
      r.push(P(tilt(0.8)));
      for (let i = 0; i < 3; i++) r.push(P(tilt(1), { left: { at: move(0.02, -0.09, -0.06), holding: 'shell' } }), P(tilt(1), { left: { at: move(0.0, -0.035, -0.08), holding: 'shell' } }));
      // A round is still in the chamber after a tactical reload; from empty, the pump is worked to chamber one.
      if (s.action === 'pump') empty = [...r, P(tilt(0.6)), P(tilt(0.6), { parts: { pump: move(0, 0, 0.07) } }), P(hip())];
      r.push(P(tilt(0.6)), P(hip()));
    }
  } else if (s.mag === 'none') {
    r.push(P(tilt(0.5)), P(tilt(1)), P(tilt(0.5)), P(hip()));
  } else {
    // Magazine (or cell): out, a new one in, chambered when the gun was empty.
    const holding = s.mag === 'cell' ? 'cell' : 'mag';
    r.push(P(tilt(0.5)), P(tilt(1), { left: { at: fresh(-0.02, -0.05), holding } }));
    r.push(P(tilt(1), { parts: { mag: fresh(-0.12) }, left: 'none' }), P(tilt(1), { hide: ['mag'], left: 'none' }));
    r.push(P(tilt(1), { hide: ['mag'], left: { at: fresh(-0.2, -0.05), holding } }), P(tilt(1), { parts: { mag: fresh(-0.07) }, left: { at: fresh(-0.07 - 0.02, -0.05), holding } }));
    r.push(P(tilt(1.05), { parts: { mag: fresh(0) }, left: { at: fresh(-0.02, -0.05) } }));
    // From empty, the round is chambered: the slide racked or the bolt worked. A tactical reload skips that.
    if (s.action === 'slide') empty = [...r, P(tilt(0.6), { parts: { slide: move(0, 0, 0.035) } }), P(tilt(0.2)), P(hip())];
    else if (s.action === 'bolt') empty = [...r, P(tilt(0.7), { left: 'bolt', parts: { bolt: move(0, 0, 0.06) } }), P(tilt(0.25)), P(hip())];
    r.push(P(tilt(0.3)), P(hip()));
  }
  out.reload = r;
  if (empty && chambers(s)) out.reloadempty = empty;
  return out;
}

/** One frame of a firearm / launcher / energy weapon. */
function gunFrame(k: Kit, s: Spec, pose: Pose, rng: Rng, painter: Painter): RGBAImage {
  const g = new Geo();
  const hide = new Set(pose.hide);
  g.at(pose.gun, () => {
    if (s.family === 'crossbow') crossbow(g, k, s, pose.parts, hide, pose.cocked ?? true);
    else gun(g, k, s, pose.parts, hide);
    if (s.cat !== 'rocket-launcher') rightHand(g, k);
    else g.at(move(0, 0.03, -0.02), () => rightHand(g, k));
    const front = -s.len * 0.62;
    const by = 0.05 + s.h * 0.62;
    const left = pose.left;
    if (left === 'guard') g.at(move(0, s.cat === 'minigun' ? by - 0.06 : by - s.bore - (s.guard > 0 ? 0.035 : 0.02), s.family === 'crossbow' ? -0.2 : front - Math.max(0.06, s.guard * 0.45)), () => leftHand(g, k));
    else if (left === 'pump') g.at(chain(pose.parts.pump ?? ID, move(0, by - s.bore - 0.04, front - 0.07)), () => leftHand(g, k));
    else if (left === 'bolt') g.at(chain(pose.parts.bolt ?? ID, move(s.w / 2 + 0.04, 0.05 + s.h * 0.7, s.len * 0.38 - s.len * 0.3)), () => holdingHand(g, k));
    else if (left !== 'none') {
      g.at(left.at, () => {
        holdingHand(g, k);
        if (left.holding === 'mag') {
          if (s.mag === 'drum') rodZ(g, k.dark, 0, 0.01 + s.magLen * 0.4, 0.04, -0.04, s.magLen * 0.4, 14);
          else cube(g, k.dark, 0, 0.01 + s.magLen / 2, 0, s.w * 0.7, s.magLen, 0.045);
        } else if (left.holding === 'cell') {
          cube(g, k.accent, 0, 0.035, 0, s.w * 0.8, 0.06, s.magLen);
          cube(g, k.glow, s.w * 0.4 + 0.001, 0.035, 0, 0.003, 0.04, s.magLen * 0.6);
        } else if (left.holding === 'shell') {
          rodZ(g, k.shell, 0, 0.012, 0.03, -0.04, s.bore * 0.95 + 0.003, 8);
          rodZ(g, k.brass, 0, 0.012, 0.045, 0.03, s.bore * 0.95 + 0.004, 8);
        } else if (left.holding === 'rocket') {
          g.at(chain(move(0, 0.06, 0.04), rotX(-90)), () => g.lathe(k.edge, [[s.bore - 0.006, 0], [s.bore - 0.006, 0.05], [0.004, 0.13]], { segs: 12 }));
        }
      });
    }
    flash(g, k, muzzleOf(s), pose.flash, rng, s.family === 'energy');
  });
  return painter.frame(g);
}

function meleeFrames(k: Kit, d: WeaponDesign, painter: Painter): Record<string, RGBAImage[]> {
  const cat = d.category;
  const long = ['sword', 'battle-axe', 'spear', 'staff', 'hammer'].includes(cat);
  const twoHands = ['battle-axe', 'spear', 'staff', 'hammer'].includes(cat);
  const reach = cat === 'spear' || cat === 'staff' ? 0.35 : long ? 0.15 : 0;
  // The handle in the right hand, low right, the head up and a little forward and to the left.
  const at = (dx: number, dy: number, dz: number, rx: number, ry: number, rz: number): Xf => chain(move(0.15 + dx, -0.155 + dy, -0.32 - reach + dz), rotY(ry), rotX(rx), rotZ(rz));
  const pose = (x: Xf) => {
    const g = new Geo();
    g.at(x, () => {
      melee(g, k, cat);
      // The handle runs up through the fist the way a pistol grip does.
      rightHand(g, k);
      if (twoHands) g.at(chain(move(0, -0.2, 0.01), rotY(180)), () => holdingHand(g, k));
    });
    return painter.frame(g);
  };
  const lean = cat === 'spear' ? -70 : -25;
  const idle = at(0, 0, 0, lean, 0, 12);
  const swing = cat === 'spear' || cat === 'staff'
    ? [at(0.02, -0.02, 0.06, lean, 0, 10), at(-0.04, 0.02, -0.2, lean - 5, 0, 6), at(-0.05, 0.02, -0.28, lean - 8, 0, 4), at(-0.02, 0, -0.1, lean, 0, 8), at(0, 0, 0, lean, 0, 12)]
    : // A slash from right to left: drawn back to the right, swept across the middle, followed through, back.
      [at(0.06, 0.03, 0.02, -10, 0, -35), at(0.02, 0.02, -0.06, -35, 0, 20), at(-0.1, 0, -0.1, -55, 0, 65), at(-0.2, -0.03, -0.08, -60, 0, 95), at(-0.02, -0.02, 0, -20, 0, 20)];
  // A heavy blow: raised and drawn back, then brought down hard through the middle.
  const heavy = [at(0.05, 0.06, 0.02, 12, 0, -18), at(0.07, 0.1, 0.04, 22, 0, -26), at(0, 0.04, -0.08, -30, 0, 0), at(-0.02, -0.02, -0.12, -62, 0, 5), at(-0.02, -0.03, -0.11, -66, 0, 5), at(0, -0.01, -0.02, -25, 0, 10)];
  return { idle: [pose(idle)], fire: swing.map(pose), heavy: heavy.map(pose) };
}

function bowFrames(k: Kit, painter: Painter): Record<string, RGBAImage[]> {
  // The bow in the left hand, left of the middle, canted; the right hand on the string.
  // Turned a little, so the limbs' curve shows and the arrow points in towards the crosshair.
  const at = (dx = 0, dy = 0, dz = 0, rz = -16): Xf => chain(move(-0.09 + dx, -0.06 + dy, -0.4 + dz), rotY(-25), rotZ(rz));
  const pose = (x: Xf, pull: number, arrow: boolean, rightAt: 'string' | 'quiver' | 'nock' | 'rest') => {
    const g = new Geo();
    g.at(x, () => {
      bow(g, k, pull, arrow);
      g.at(chain(move(-0.01, 0, 0), rotY(180)), () => holdingHand(g, k));
      if (rightAt === 'string' || rightAt === 'nock') g.at(chain(move(0.03, -0.02, 0.04 + pull), rotY(-90)), () => holdingHand(g, k));
      else if (rightAt === 'quiver') g.at(chain(move(0.16, -0.16, 0.12), rotZ(30)), () => {
        holdingHand(g, k);
        bolt(g, k, 0, 0.02, 0.2, 0.7);
      });
    });
    return painter.frame(g);
  };
  return {
    idle: [pose(at(), 0, true, 'string')],
    draw: [pose(at(0, 0.01, 0.02, -10), 0.16, true, 'string'), pose(at(0, 0.02, 0.04, -6), 0.32, true, 'string')],
    fire: [pose(at(0, 0.03, 0.03, -8), 0, false, 'rest'), pose(at(0, 0.01, 0.01, -12), 0, false, 'rest')],
    reload: [pose(at(0, -0.02), 0, false, 'quiver'), pose(at(0, -0.01), 0, false, 'quiver'), pose(at(), 0, true, 'nock'), pose(at(), 0, true, 'string')],
    aim: [pose(chain(move(-0.02, -0.02, -0.4), rotZ(-6)), 0.32, true, 'string')],
  };
}

/** The hip position of each sort of weapon: grip x, y, z (view space, metres), yaw and pitch (degrees). */
const HIP: Record<'pistol' | 'rocket' | 'minigun' | 'long', [number, number, number, number, number]> = {
  pistol: [0.085, -0.125, -0.3, 6, 1],
  rocket: [0.17, -0.17, -0.1, 4, 0],
  minigun: [0.13, -0.2, -0.3, 5, 2],
  long: [0.12, -0.165, -0.3, 5, 1.5],
};

const FPS: Record<string, number> = { idle: 1, fire: 18, reload: 8, reloadempty: 8, aim: 1, aimfire: 1, draw: 4, heavy: 10 };

/** An empty reload differs from a tactical one: a round has to be chambered (a slide, a bolt, or a pump after shells). */
function chambers(s: Spec): boolean {
  if (s.family === 'melee' || s.family === 'bow' || s.family === 'crossbow') return false;
  if (s.mag === 'none' || s.action === 'revolver' || s.action === 'break' || s.cat === 'rocket-launcher') return false;
  return s.mag === 'tube' ? s.action === 'pump' : s.action === 'slide' || s.action === 'bolt';
}

/** The animations the maker draws for this weapon (ANIMATION_PARTS, with an empty reload only where it differs). */
export function animationParts(d: WeaponDesign): string[] {
  const s = specFor(d);
  return ANIMATION_PARTS[s.family].filter((n) => n !== 'reloadempty' || chambers(s));
}

/** Every frame of every animation the kind needs (or only `only`). */
function drawAll(d: WeaponDesign, seed: string, only?: readonly string[]): { frames: Record<string, RGBAImage[]>; spec: Spec } {
  // Colours and textures come from the weapon itself (so frames drawn again match the ones kept); the seed only varies
  // the muzzle flashes.
  const rng = new Rng(hashString(seed));
  const k = kitFor(d, new Rng(hashString(`${d.id}|${d.look.words}`)));
  const s = specFor(d);
  const worn = /\b(worn|old|rust|rusty|battered|scrap|crude|damaged)\b/.test(k.words);
  const painter = new Painter(d.id, worn);
  const want = (n: string) => !only?.length || only.includes(n);
  const fam = s.family;
  let frames: Record<string, RGBAImage[]>;
  if (fam === 'melee') frames = meleeFrames(k, d, painter);
  else if (fam === 'bow') frames = bowFrames(k, painter);
  else {
    const poses = posesFor(s, d);
    if (fam === 'crossbow') {
      // A crossbow: the string snaps forward and the bolt is gone; the reload cocks it and lays a new bolt.
      for (const p of poses.fire) (p.cocked = false), p.hide.push('ammo');
      poses.fire[0].flash = 0;
      poses.fire[1].flash = 0;
      poses.aimfire[0].cocked = false;
      poses.aimfire[0].flash = 0;
      poses.aimfire[0].hide.push('ammo');
      poses.reload = poses.reload.map((p, i, all) => ({ ...p, cocked: i >= all.length / 2, hide: i < all.length - 2 ? ['ammo'] : [], left: i === all.length - 2 ? { at: move(0, 0.03, -0.1), holding: 'bolt' as const } : p.left }));
    }
    frames = {};
    for (const [name, list] of Object.entries(poses)) if (want(name)) frames[name] = list.map((p) => gunFrame(k, s, p, rng, painter));
  }
  if (only?.length) for (const n of Object.keys(frames)) if (!only.includes(n)) delete frames[n];
  return { frames, spec: s };
}

/** A sheet from named frame lists, in the kind's animation order. */
function toSheet(d: WeaponDesign, frames: Record<string, RGBAImage[]>): { image: RGBAImage; meta: SpriteSheet } {
  const order = ANIMATION_PARTS[categoryOf(d.category).family].filter((n) => frames[n]?.length);
  const all: RGBAImage[] = [];
  const anims: FrameAnimation[] = [];
  for (const n of order) {
    const from = all.length;
    all.push(...frames[n]);
    anims.push({ name: n, from, to: all.length - 1, fps: FPS[n] ?? 8, loop: n === 'idle' });
  }
  const { image, sheet } = framesToSheet(all, anims);
  return { image, meta: sheet };
}

/** The pickup: the weapon alone, seen from its side, fitted into 64 × 64. */
function pickupOf(d: WeaponDesign): RGBAImage {
  const k = kitFor(d, new Rng(hashString(`${d.id}|${d.look.words}`)));
  const s = specFor(d);
  const g = new Geo();
  g.at(rotY(90), () => {
    if (s.family === 'melee') g.at(rotZ(-90), () => melee(g, k, d.category));
    else if (s.family === 'bow') g.at(rotY(-90), () => bow(g, k, 0, false));
    else if (s.family === 'crossbow') crossbow(g, k, s, {}, new Set(), true);
    else gun(g, k, s, {}, new Set());
  });
  const mats = g.materials();
  const painter = new Map<string, RGBAImage>();
  const textures = mats.map((m) => {
    let t = painter.get(m.id);
    if (!t) {
      t = makeTexture(m, { seed: d.id, pxPerUnit: 100, condition: 'new', overlays: [], t: 0 }) as unknown as RGBAImage;
      painter.set(m.id, t);
    }
    return t;
  });
  const img = renderModel(g.toModel(mats), textures as never, { width: 64, height: 64, yaw: 0, pitch: 12, groundAlign: true, margin: 2, supersample: 2, crisp: true, light: LIGHT });
  return img as unknown as RGBAImage;
}

/**
 * Make a weapon's first-person pictures (and its pickup). With `only` and `keep` (its current sheet), only those
 * animations are drawn again; every other frame of `keep` is copied unchanged.
 */
export function makeWeaponArt(d: WeaponDesign, opts: { seed?: string; only?: readonly string[]; keep?: { image: RGBAImage; meta: SpriteSheet } } = {}): WeaponArt {
  const seed = opts.seed ?? d.id;
  // Only some animations drawn again: only when there is a sheet to keep the others from.
  const partial = !!(opts.keep && opts.only?.length);
  const { frames, spec } = drawAll(d, seed, partial ? opts.only : undefined);
  if (partial && opts.keep && opts.only) {
    // Every animation not asked for: its frames exactly as they are in the current sheet.
    const old = sheetToFrames(opts.keep.image, opts.keep.meta.frameW, opts.keep.meta.frameH);
    for (const a of opts.keep.meta.animations) if (!opts.only.includes(a.name) && !frames[a.name]) frames[a.name] = a.frames.map((n) => old[n] ?? blank(FRAME_W, FRAME_H));
  }
  const { image, meta } = toSheet(d, frames);
  // Keep the timing the creator gave animations that were not drawn again.
  if (opts.keep)
    for (const a of meta.animations) {
      const was = opts.keep.meta.animations.find((x) => x.name === a.name);
      if (was && partial && !opts.only?.includes(a.name)) (a.fps = was.fps), (a.loop = was.loop);
    }
  const fam = spec.family;
  const hipMuzzle: [number, number, number] = fam === 'melee' || fam === 'bow' ? [0.05, -0.05, -0.6] : muzzleView(spec);
  const notes = [
    `${d.name}: ${Object.entries(frames)
      .map(([n, f]) => `${f.length} ${n}`)
      .join(', ')} frames, built from 3D parts and drawn by the built-in renderer (no image service)${partial ? `; only ${opts.only!.join(', ')} made again, the other frames copied unchanged` : ''}.`,
  ];
  return { sheet: image, meta, pickup: partial ? blank(64, 64) : pickupOf(d), muzzle: screenOf(hipMuzzle), sight: [0.5, 0.5], notes };
}

/** The muzzle on screen in the hip pose (view space). */
function muzzleView(s: Spec): [number, number, number] {
  const pistol = s.cat === 'pistol' || s.cat === 'revolver';
  const [x, y, z, yaw, pitch] = HIP[pistol ? 'pistol' : s.cat === 'rocket-launcher' ? 'rocket' : s.cat === 'minigun' ? 'minigun' : 'long'];
  return apply(chain(move(x, y, z), rotY(yaw), rotX(pitch)), muzzleOf(s));
}

/** For tests and tools: one frame of an animation, as drawn. */
export function weaponFrames(d: WeaponDesign, seed = d.id): Record<string, RGBAImage[]> {
  return drawAll(d, seed).frames;
}

