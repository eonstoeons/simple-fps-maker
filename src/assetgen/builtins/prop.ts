/**
 * The built-in prop generator: props and pickups drawn as see-through sprites with no image service. Each one is
 * put together in code from simple solids (boxes, lathed shapes, extruded outlines, lumpy blobs; prop-geo.ts),
 * textured with the project's own procedural materials (texgen.ts, so props match the walls) and painted designs
 * (prop-paint.ts), and drawn by the project's own software 3D renderer (model3d/raster.ts), lit from the top left
 * and seen slightly from above, as the props of 1990s shooters were.
 *
 * The item picks the family (a barrel, a locker, a medkit…); the variation steps through its shapes; the words
 * steer material, colour, theme and condition ("rusty", "wooden", "military", "broken", "glowing", "red") and can
 * ask for animation: spinning or turning parts, lids and doors opening, flickering screens and lamps, a barrel
 * bursting. Every frame of an animation shares one framing (one scale, one ground line).
 */
import { registerBuiltIn, sizeFor, type BuiltInRequest, type BuiltInResult } from '../generate';
import { hexToRgb, paletteOf as imagePalette, quantize, resizeArea, resizeNearest, type RGBAImage } from '../image';
import { paletteOf } from '../settings';
import { renderModel, type RenderLight } from '../../model3d/raster';
import { hashString, Rng } from '../../music/rng';
import { clamp, mix, type RGB } from './font';
import { Geo, rotY, type V3 } from './prop-geo';
import { readStyle, type Anim, type Ctx, type Family, type Style } from './prop-kit';
import { makeTexture, type Mat } from './prop-tex';
import { PICKUP_FAMILIES } from './prop-items';
import { WORLD_FAMILIES } from './prop-world';
import { explodeFrame } from './prop-fx';

export const FAMILIES: Record<string, Family> = { ...PICKUP_FAMILIES, ...WORLD_FAMILIES };

/** Taxonomy hints that name a family under another name. */
const HINT_FAMILY: Record<string, string> = {
  medkit: 'medkit',
  armor: 'armor',
  ammo: 'ammo',
  key: 'key',
  keycard: 'keycard',
  gem: 'gem',
  battery: 'battery',
  bottle: 'bottle',
  crate: 'crate',
  table: 'table',
  bench: 'bench',
  locker: 'locker',
  shelf: 'shelf',
  bed: 'bed',
  terminal: 'terminal',
  server: 'server',
  machine: 'machine',
  pipe: 'pipe',
  'electrical-box': 'electrical',
  barrel: 'barrel',
  vending: 'vending',
  tank: 'tank',
  barrier: 'barrier',
  rock: 'rock',
  log: 'log',
  lamp: 'lamp',
};

/** Hints so general that words naming another family win ("a crate" item asked for as "barrel"). */
const GENERIC_HINTS = new Set(['crate', 'machine']);

/** Words that name a family (checked in this order). */
const FAMILY_WORDS: [RegExp, string][] = [
  [/\b(medkit|medikit|first[- ]aid|health ?pack|stimpack|syringe|bandage)s?\b/, 'medkit'],
  [/\b(armou?r|vest|helmet|flak)\b/, 'armor'],
  [/\b(treasure chest|chests?|strongbox|coffer)\b/, 'crate'],
  [/\b(ammo|ammunition|bullets?|shells?|cartridges?|magazine|clip|rockets?|cells?)\b/, 'ammo'],
  [/\b(keycard|key card|access card|pass ?card|id card|badge)s?\b/, 'keycard'],
  [/\bkeys?\b/, 'key'],
  [/\b(gem|jewel|diamond|ruby|emerald|sapphire|crystal|treasure|coins?|gold bars?|ingots?)s?\b/, 'gem'],
  [/\b(artifact|artefact|relic|idol|orb|tablet|totem|statue|statuette)s?\b/, 'artifact'],
  [/\b(briefcase|laptop|intel|documents?|dossier|files|floppy|disk|data drive|bomb|explosive charge|c4)\b/, 'intel'],
  [/\b(battery|batteries|power cell|energy cell)\b/, 'battery'],
  [/\b(toolbox|tool box|wrench|spanner|hammer|crowbar|tools?)\b/, 'tool'],
  [/\b(bottle|potion|flask|soda|can of|drink|food|canned|tin can|ration)s?\b/, 'bottle'],
  [/\b(shotgun|rifle|pistol|handgun|gun|launcher|smg|submachine|chaingun|minigun|plasma gun|blaster|weapon)s?\b/, 'gun'],
  [/\b(backpack|rucksack|satchel|knapsack|pack)\b/, 'backpack'],
  [/\b(barrels?|drums?|keg)\b/, 'barrel'],
  [/\b(chest|crates?|box|boxes)\b/, 'crate'],
  [/\b(shipping container|cargo container|dumpster|tote)\b/, 'container'],
  [/\b(traffic cone|cones|sawhorse|cable spool|cement mixer|mixer)\b/, 'construction'],
  [/\b(chairs?|stool|seat)\b/, 'chair'],
  [/\b(benches|bench|pew)\b/, 'bench'],
  [/\b(desk|tables?|workbench)\b/, 'table'],
  [/\b(lockers?|cabinets?|cupboard|wardrobe|safe|filing)\b/, 'locker'],
  [/\b(shel(f|ves)|bookcase|bookshelf|rack of)\b/, 'shelf'],
  [/\b(beds?|bunk|cot|gurney|stretcher)\b/, 'bed'],
  [/\b(iv stand|drip|heart monitor|life support)\b/, 'medical'],
  [/\b(keyboard)s?\b/, 'keyboard'],
  [/\b(server|mainframe|rack)s?\b/, 'server'],
  [/\b(terminal|computer|monitor|screen|console|control panel|kiosk|pc)s?\b/, 'terminal'],
  [/\b(vending|soda machine|snack machine|coffee machine)\b/, 'vending'],
  [/\b(generator|engine|turbine|fan|press|pump|machine|machinery)s?\b/, 'machine'],
  [/\b(valve|pipes?|pipeline)\b/, 'pipe'],
  [/\b(fuse ?box|breaker|electrical|transformer|junction box)\b/, 'electrical'],
  [/\b(tank|vat|specimen|test tube|lab|beaker)s?\b/, 'tank'],
  [/\b(barrier|barricade|sandbags?|jersey|tank trap|hedgehog)\b/, 'barrier'],
  [/\b(ladder)s?\b/, 'ladder'],
  [/\b(boulder|rocks?|stones?)\b/, 'rock'],
  [/\b(log|fallen tree|trunk|stump)s?\b/, 'log'],
  [/\b(lamp|lantern|light|torch|candle)s?\b/, 'lamp'],
];

/** Items whose shapes are set by the item itself (the hint alone would say less). */
const ITEM_KINDS: Record<string, { family: string; kinds?: string[] }> = {
  'D/health': { family: 'medkit', kinds: ['kit', 'stim', 'bag'] },
  'D/medkit': { family: 'medkit', kinds: ['kit', 'case', 'bag'] },
  'D/ammo-box': { family: 'ammo', kinds: ['can', 'box', 'cells'] },
  'D/ammo': { family: 'ammo', kinds: ['bullets', 'shells', 'rockets'] },
  'D/weapon-pickup': { family: 'gun', kinds: ['shotgun', 'rifle', 'pistol'] },
  'D/access-card': { family: 'keycard', kinds: ['badge', 'card', 'chip'] },
  'D/quest': { family: 'artifact', kinds: ['orb', 'idol', 'tablet'] },
  'D/objective': { family: 'intel', kinds: ['briefcase', 'laptop', 'documents'] },
  'D/tool': { family: 'tool', kinds: ['toolbox', 'wrench', 'hammer'] },
  'D/consumable': { family: 'bottle', kinds: ['bottle', 'can', 'food'] },
  'D/loot': { family: 'crate', kinds: ['chest', 'military', 'wood'] },
  'F/table': { family: 'table', kinds: ['table', 'round', 'workbench'] },
  'F/desk': { family: 'table', kinds: ['desk', 'officedesk'] },
  'F/chair': { family: 'chair' },
  'F/cabinet': { family: 'locker', kinds: ['cabinet', 'cupboard', 'safe'] },
  'F/locker': { family: 'locker', kinds: ['locker', 'single', 'triple'] },
  'F/bed': { family: 'bed', kinds: ['bed', 'bunk', 'cot'] },
  'F/hospital': { family: 'bed', kinds: ['hospital', 'gurney'] },
  'F/medical': { family: 'medical', kinds: ['iv', 'monitor', 'gurney'] },
  'F/computer': { family: 'terminal', kinds: ['pc', 'tower'] },
  'F/monitor': { family: 'terminal', kinds: ['crt', 'flat'] },
  'F/control-panel': { family: 'terminal', kinds: ['console', 'panel'] },
  'H/terminal': { family: 'terminal', kinds: ['kiosk', 'console', 'wall'] },
  'F/keyboard': { family: 'keyboard' },
  'F/server': { family: 'server' },
  'F/machine': { family: 'machine', kinds: ['press', 'pump', 'fan'] },
  'H/machinery': { family: 'machine', kinds: ['press', 'fan', 'pump'] },
  'N/industrial': { family: 'machine', kinds: ['press', 'pump', 'fan'] },
  'F/generator': { family: 'machine', kinds: ['generator', 'gen2'] },
  'N/generator': { family: 'machine', kinds: ['generator', 'gen2'] },
  'N/engine': { family: 'machine', kinds: ['engine', 'engine2'] },
  'F/pipe': { family: 'pipe', kinds: ['vertical', 'elbow', 'junction'] },
  'F/valve': { family: 'pipe', kinds: ['valve', 'wheel'] },
  'F/electrical': { family: 'electrical' },
  'F/crate': { family: 'crate', kinds: ['wood', 'metal', 'cardboard'] },
  'H/breakable': { family: 'crate', kinds: ['wood', 'cardboard', 'metal'] },
  'F/container': { family: 'container' },
  'F/construction': { family: 'construction' },
  'F/barrel': { family: 'barrel', kinds: ['drum', 'explosive', 'toxic'] },
  'F/vending': { family: 'vending' },
  'F/lab-equipment': { family: 'tank' },
  'H/barrier': { family: 'barrier' },
  'H/ladder': { family: 'ladder' },
  'J/rock': { family: 'rock', kinds: ['rock', 'pile', 'flat'] },
  'J/boulder': { family: 'rock', kinds: ['boulder', 'boulder2'] },
  'J/fallen-tree': { family: 'log' },
  'O/light': { family: 'lamp', kinds: ['floor', 'tech', 'lantern'] },
  'L/inventory': { family: 'backpack' },
};

/** Icon-like pickups (L/inventory) with no words step through these. */
const INVENTORY_CYCLE = ['backpack', 'medkit', 'ammo', 'key', 'gem', 'battery'];

export interface PropPlan {
  family: string;
  kind: string;
  anim: Anim | null;
}

/** Which family and shape a request makes, and the animation it asks for. */
export function planProp(r: BuiltInRequest, st: Style = readStyle(r)): PropPlan {
  const w = st.words;
  const byWords = FAMILY_WORDS.find(([re]) => re.test(w))?.[1] ?? null;
  const set = ITEM_KINDS[r.item.id];
  const hinted = r.item.hint ? HINT_FAMILY[r.item.hint] : undefined;
  let family: string;
  let kinds: string[] | undefined;
  if (r.item.id === 'L/inventory') {
    family = byWords ?? INVENTORY_CYCLE[r.variation % INVENTORY_CYCLE.length];
  } else if (set && !(byWords && GENERIC_HINTS.has(r.item.hint ?? '') && byWords !== set.family)) {
    family = set.family;
    kinds = set.kinds;
  } else if (hinted && !(byWords && GENERIC_HINTS.has(r.item.hint ?? ''))) family = hinted;
  else family = byWords ?? idFamily(r.item.id) ?? 'crate';
  const fam = FAMILIES[family] ?? FAMILIES.crate;
  if (!FAMILIES[family]) family = 'crate';
  // A kind the words name wins; else the variation steps through the item's kinds (or the family's).
  const named = fam.pick?.find(([re]) => re.test(w))?.[1];
  const list = kinds ?? fam.kinds;
  const step = r.item.id === 'L/inventory' && !byWords ? Math.floor(r.variation / INVENTORY_CYCLE.length) : r.variation;
  const kind = named ?? list[step % list.length];
  // "Still" (null) is a choice too: only undefined (as the words say) asks the words.
  const chosen = animChosen(r.settings.motion, fam);
  return { family, kind, anim: chosen === undefined ? animAsked(w, fam) : chosen };
}

/** A family from the item's own name ('F/chair' → chair). */
function idFamily(id: string): string | null {
  const name = id.split('/')[1] ?? '';
  for (const f of Object.keys(FAMILIES)) if (name === f || name.startsWith(f)) return f;
  return FAMILY_WORDS.find(([re]) => re.test(` ${name.replace(/-/g, ' ')} `))?.[1] ?? null;
}

/** The move chosen in the settings (undefined: as the words say). A family with no lid or door of its own uses its own move. */
function animChosen(m: string | undefined, fam: Family): Anim | null | undefined {
  if (!m || m === 'auto') return undefined;
  if (m === 'none') return null;
  const own = fam.anims ?? [];
  if (m === 'open') return own.includes('open') ? 'open' : (own[0] ?? 'spin');
  return m === 'spin' || m === 'flicker' || m === 'explode' ? m : undefined;
}

function animAsked(w: string, fam: Family): Anim | null {
  const own = fam.anims ?? [];
  if (/\b(explod\w*|burst\w*|blow\w* up|detonat\w*|blast\w*)\b/.test(w)) return 'explode';
  if (/\b(opening|closing|opens|closes|open and close|swinging open)\b/.test(w)) return own.includes('open') ? 'open' : (own[0] ?? 'spin');
  if (/\b(spinning|spins|rotating|rotates|turning|turns|whirring|revolving|spin|rotate)\b/.test(w)) return 'spin';
  if (/\b(flicker\w*|blink\w*|flash\w*|puls\w*|strobe\w*|buzzing|sparking)\b/.test(w)) return 'flicker';
  if (/\b(animated|animation|moving|working|running|active)\b/.test(w)) return own[0] ?? 'spin';
  return null;
}

// ---------------------------------------------------------------- the view and the light

function viewFor(r: BuiltInRequest, fam: Family): { yaw: number; pitch: number } {
  const jitter = (((r.variation * 7) % 5) - 2) * 3;
  const p = r.settings.perspective;
  if (p === 'side') return { yaw: -80, pitch: 8 };
  if (p === 'top-down') return { yaw: -20 + jitter, pitch: 62 };
  if (p === 'isometric') return { yaw: -45, pitch: 30 };
  if (p === 'first-person') return { yaw: (fam.yaw ?? -24) * 0.5 + jitter, pitch: Math.max(4, (fam.pitch ?? 16) - 8) };
  return { yaw: (fam.yaw ?? -24) + jitter, pitch: fam.pitch ?? (fam.pickup ? 24 : 16) };
}

function lightFor(r: BuiltInRequest): RenderLight {
  switch (r.settings.lighting) {
    case 'dramatic':
      return { dir: [-0.85, 0.45, 0.28], ambient: 0.16, intensity: 1.15 };
    case 'dark':
      return { dir: [-0.55, 0.7, 0.45], ambient: 0.2, intensity: 0.5 };
    case 'ambient':
      return { dir: [-0.4, 0.75, 0.5], ambient: 0.62, intensity: 0.42 };
    case 'emissive':
      return { dir: [-0.55, 0.7, 0.45], ambient: 0.3, intensity: 0.72 };
    default:
      return { dir: [-0.55, 0.7, 0.45], ambient: 0.36, intensity: 0.82 };
  }
}

/** Flicker levels for n frames: all different (so every frame shows), bright and dim mixed. */
function flickerLevels(n: number, rng: Rng): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j], order[i]];
  }
  // Start lit; the rest spread between dim and full.
  const lv = order.map((k) => 0.12 + (0.88 * k) / Math.max(1, n - 1));
  const top = lv.indexOf(Math.max(...lv));
  [lv[0], lv[top]] = [lv[top], lv[0]];
  return lv;
}

// ---------------------------------------------------------------- the generator

export function propBuiltIn(r: BuiltInRequest): BuiltInResult {
  const st = readStyle(r);
  const plan = planProp(r, st);
  const fam = FAMILIES[plan.family];
  const { w, h } = sizeFor(r.item, r.settings);
  const anim = plan.anim;
  const loop = anim === 'spin' || anim === 'flicker';
  const n = anim ? clamp(Math.round(r.settings.frames || 6), 4, 24) : 1;
  const { yaw, pitch } = viewFor(r, fam);
  const yr = (yaw * Math.PI) / 180;
  const pr = (pitch * Math.PI) / 180;
  const view: V3 = [-Math.sin(yr) * Math.cos(pr), Math.sin(pr), Math.cos(yr) * Math.cos(pr)];
  const seed = `${r.seed}|${r.variation}|${plan.family}|${plan.kind}`;
  const levels = anim === 'flicker' ? flickerLevels(n, new Rng(hashString(`${seed}|flicker`))) : [];
  const ownAnim = anim && (fam.anims ?? []).includes(anim) ? anim : null;

  const buildInto = (g: Geo, t: number, k: number, a: Anim | null) => {
    const c: Ctx = {
      g,
      st,
      rng: new Rng(hashString(`${seed}|shape`)),
      t,
      anim: a,
      light: anim === 'flicker' ? levels[k] : 1,
      kind: plan.kind,
      view,
      item: r.item.id,
    };
    fam.build(c);
  };

  // Every frame's model.
  const geos: Geo[] = [];
  for (let k = 0; k < n; k++) {
    const t = !anim ? (st.open ? 1 : 0) : loop ? k / n : k / (n - 1);
    const g = new Geo();
    if (anim === 'explode') explodeFrame(g, t, view, new Rng(hashString(`${seed}|burst`)), (gg, tt) => buildInto(gg, tt, k, null));
    else if (anim === 'spin' && ownAnim !== 'spin') g.at(rotY((fam.symmetry ?? 360) * t), () => buildInto(g, 0, k, null));
    else buildInto(g, t, k, anim === 'flicker' && ownAnim !== 'flicker' ? null : ownAnim);
    geos.push(g);
  }

  // One framing for all frames.
  let box: { min: V3; max: V3 } | null = null;
  for (const g of geos) {
    const b = g.bounds();
    if (!b) continue;
    if (!box) box = { min: [...b.min], max: [...b.max] };
    else
      for (let c = 0; c < 3; c++) {
        box.min[c] = Math.min(box.min[c], b.min[c]);
        box.max[c] = Math.max(box.max[c], b.max[c]);
      }
  }
  if (!box) throw new Error('The prop generator made nothing to draw.');
  const fill = (fam.fill ?? (fam.pickup ? 0.8 : 1)) * (r.item.id === 'L/inventory' ? 1.08 : 1);
  if (fill < 1) {
    for (const c of [0, 2]) {
      const mid = (box.min[c] + box.max[c]) / 2;
      const half = (box.max[c] - box.min[c]) / 2 / fill;
      box.min[c] = mid - half;
      box.max[c] = mid + half;
    }
    box.max[1] = box.min[1] + (box.max[1] - box.min[1]) / fill;
  }
  const margin = Math.max(1, Math.round(Math.min(w, h) / 32));
  const rh = h - margin;
  const hx = (box.max[0] - box.min[0]) / 2;
  const hy = (box.max[1] - box.min[1]) / 2;
  const hz = (box.max[2] - box.min[2]) / 2;
  const radXZ = Math.max(1e-6, Math.hypot(hx, hz));
  const V = hy * Math.abs(Math.cos(pr)) + radXZ * Math.abs(Math.sin(pr));
  const pxPerUnit = Math.min((w / 2 - margin) / radXZ, (rh - margin) / (2 * Math.max(1e-6, V)));

  // Textures: one per material (painted again per frame when the design moves).
  const s = r.settings;
  const light = lightFor(r);
  const cache = new Map<string, RGBAImage>();
  const frames: RGBAImage[] = [];
  const matNames = new Set<string>();
  geos.forEach((g, k) => {
    const t = !anim ? 0 : loop ? k / n : k / (n - 1);
    const mats: Mat[] = g.materials();
    const textures = mats.map((m) => {
      const key = m.live ? `${m.id}@${k}` : m.id;
      let img = cache.get(key);
      if (!img) {
        img = makeTexture(m, { seed, pxPerUnit, condition: st.condition, overlays: s.overlays, t });
        cache.set(key, img);
      }
      if (m.base) matNames.add(m.base);
      return img;
    });
    const model = g.toModel(mats);
    // "Glowing": lit parts glow harder against a slightly darker body.
    if (st.glow) for (const m of model.materials) if (m.unlit) m.baseColor = [m.baseColor[0] * 1.3, m.baseColor[1] * 1.3, m.baseColor[2] * 1.3, m.baseColor[3]];
    let lt = st.glow && s.lighting !== 'emissive' ? { ...light, ambient: light.ambient * 0.85, intensity: light.intensity * 0.9 } : light;
    if (anim === 'flicker' && ownAnim !== 'flicker')
      lt = { ...light, intensity: light.intensity * (0.25 + 0.75 * levels[k]), ambient: light.ambient * (0.45 + 0.55 * levels[k]) };
    const img = renderModel(model, textures, {
      width: w,
      height: rh,
      yaw,
      pitch,
      light: lt,
      fit: box!,
      groundAlign: true,
      margin,
      supersample: 2,
      crisp: true,
    });
    const out: RGBAImage = { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
    out.data.set(img.data, 0);
    frames.push(out);
  });

  const done = finishProp(frames, r);
  const animations =
    anim === null
      ? undefined
      : [
          {
            name: anim === 'open' ? 'open' : anim === 'explode' ? 'explode' : 'idle',
            from: 0,
            to: n - 1,
            fps: anim === 'explode' ? 12 : anim === 'open' ? 8 : anim === 'spin' ? 10 : 8,
            loop,
          },
        ];
  const notes = [
    `A ${plan.kind === plan.family ? plan.family : `${plan.kind} ${plan.family}`} built from simple 3D shapes${matNames.size ? `, textured with ${[...matNames].join(', ')}` : ''}, drawn by the built-in 3D renderer (no image service).`,
  ];
  if (anim)
    notes.push(
      `${n} frames: ${anim === 'spin' ? 'spinning' : anim === 'open' ? 'opening' : anim === 'flicker' ? 'flickering' : 'bursting'} (${loop ? 'it loops' : 'it plays once'}), all on one framing.`,
    );
  return { frames: done, ...(animations ? { animations } : {}), notes };
}

/** Light, tint, era, palette and a clear border, once, on finished frames (one palette for all of them). */
function finishProp(frames: RGBAImage[], r: BuiltInRequest): RGBAImage[] {
  const s = r.settings;
  const tint: RGB | null = s.tint ? hexToRgb(s.tint) : null;
  const k = (s.lighting === 'emissive' ? 1.05 : 1) * (1 + 0.5 * s.brightness);
  let out = frames.map((f) => {
    const d = f.data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] === 0) continue;
      let c: RGB = [d[i], d[i + 1], d[i + 2]];
      if (tint) c = mix(c, tint, 0.22);
      d[i] = clamp(c[0] * k);
      d[i + 1] = clamp(c[1] * k);
      d[i + 2] = clamp(c[2] * k);
    }
    return f;
  });
  if (s.era !== 'modern') {
    if (s.era === '8-bit')
      out = out.map((f) => (f.width > 32 ? resizeNearest(resizeArea(f, 32, Math.max(1, Math.round((f.height * 32) / f.width))), f.width, f.height) : f));
    const n = s.era === '8-bit' ? 12 : s.era === '16-bit' ? 32 : s.era === '1990s' ? 64 : 128;
    const pal = imagePalette(out, n);
    for (const f of out) quantize(f, pal, s.era === '1990s' ? 10 : 0);
  }
  const pal = paletteOf(s).map(hexToRgb);
  if (pal.length) for (const f of out) quantize(f, pal, s.era === '1990s' ? 8 : 0);
  for (const f of out) {
    for (let i = 3; i < f.data.length; i += 4) f.data[i] = f.data[i] >= 128 ? 255 : 0;
    const m = Math.max(1, Math.round(Math.min(f.width, f.height) / 32));
    for (let y = 0; y < f.height; y++)
      for (let x = 0; x < f.width; x++) if (x < m || y < m || x >= f.width - m || y >= f.height - m) f.data[(y * f.width + x) * 4 + 3] = 0;
  }
  return out;
}

registerBuiltIn('prop', propBuiltIn);
