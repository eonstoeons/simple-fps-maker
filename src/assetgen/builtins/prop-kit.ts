/**
 * What every prop family shares: the request read as a style (material, colour, theme, condition, glow, from the
 * words and the settings), the family interface, and ready-made materials (painted metal, bare steel, wood, plastic,
 * glass, glowing parts) built on the texgen surfaces.
 */
import type { BuiltInRequest } from '../generate';
import type { Condition } from '../texgen';
import type { Rng } from '../../music/rng';
import { colourOf, type RGB } from './font';
import type { Geo, V3 } from './prop-geo';
import { mat, shadeOf, type Mat, type Painter } from './prop-tex';

export type Anim = 'open' | 'spin' | 'flicker' | 'explode';
export type Theme = 'medical' | 'military' | 'scifi' | 'medieval' | 'hell' | 'toxic' | 'industrial' | 'office';

export interface Style {
  words: string;
  /** The variation number. */
  v: number;
  /** A colour the words ask for. */
  color: RGB | null;
  wood: boolean;
  metal: boolean;
  rust: boolean;
  plastic: boolean;
  stone: boolean;
  gold: boolean;
  theme: Theme | null;
  condition: Condition;
  /** Damaged or destroyed: dents, tilts, missing bits. */
  broken: boolean;
  /** Glowing parts glow harder. */
  glow: boolean;
  /** "open" (still): lids and doors drawn open. */
  open: boolean;
}

const has = (w: string, re: RegExp) => re.test(w);

/** The request's words and settings, read once. */
export function readStyle(r: BuiltInRequest): Style {
  const w = ` ${(r.words || '').toLowerCase()} `;
  let condition: Condition = r.settings.condition;
  if (has(w, /\b(destroyed|wrecked|ruined|smashed|shattered)\b/)) condition = 'destroyed';
  else if (has(w, /\b(broken|damaged|dented|busted|cracked|battered)\b/)) condition = 'damaged';
  else if (has(w, /\b(weathered|faded|mossy)\b/)) condition = 'weathered';
  else if (has(w, /\b(old|worn|used|dirty|grimy|rusty|rusted)\b/)) condition = 'worn';
  else if (has(w, /\b(new|clean|shiny|pristine|polished)\b/)) condition = 'new';
  const theme: Theme | null = has(w, /\b(medical|hospital|medic|first aid|clinic|surgical)\b/)
    ? 'medical'
    : has(w, /\b(military|army|tactical|camo|soldier|combat)\b/)
      ? 'military'
      : has(w, /\b(sci-?fi|futuristic|space|alien|tech|cyber|laser|plasma|hi-?tech)\b/)
        ? 'scifi'
        : has(w, /\b(medieval|fantasy|ancient|castle|dungeon|old-world|pirate|wizard)\b/)
          ? 'medieval'
          : has(w, /\b(hell|demonic|infernal|satanic|occult|blood)\b/)
            ? 'hell'
            : has(w, /\b(toxic|radioactive|nuclear|chemical|acid|slime|nukage|biohazard)\b/)
              ? 'toxic'
              : has(w, /\b(industrial|factory|construction|warehouse)\b/)
                ? 'industrial'
                : has(w, /\b(office|corporate|home|kitchen)\b/)
                  ? 'office'
                  : null;
  return {
    words: w,
    v: r.variation,
    color: colourOf(w),
    wood: has(w, /\b(wood|wooden|timber|oak|plank)\b/),
    metal: has(w, /\b(metal|metallic|steel|iron|chrome|aluminium|aluminum|tin)\b/),
    rust: has(w, /\b(rust|rusty|rusted|corroded)\b/),
    plastic: has(w, /\bplastic\b/),
    stone: has(w, /\b(stone|marble|granite|concrete)\b/),
    gold: has(w, /\b(gold|golden|gilded|brass)\b/),
    theme,
    condition,
    broken: condition === 'damaged' || condition === 'destroyed',
    glow: r.settings.lighting === 'emissive' || has(w, /\b(glow|glowing|lit|neon|luminous|emissive|shining|bright|powered)\b/),
    open: has(w, /\b(open|opened|ajar|empty)\b/) && !has(w, /\b(opening|closing)\b/),
  };
}

/** What a family's builder gets for one frame. */
export interface Ctx {
  g: Geo;
  st: Style;
  /** Seeded the same for every frame, so a prop's random details stay put while it moves. */
  rng: Rng;
  /** The moment in the animation, 0..1 (0 when still). */
  t: number;
  anim: Anim | null;
  /** How lit the glowing parts are this frame (1 steady; a flicker changes it per frame). */
  light: number;
  /** The shape asked for (one of the family's kinds). */
  kind: string;
  /** Towards the camera (model space). */
  view: V3;
  /** The item's id ('F/crate'). */
  item: string;
}

export interface Family {
  /** Shapes it can make; the variation steps through them (unless the item or the words name one). */
  kinds: string[];
  /** Words that name a kind. */
  pick?: [RegExp, string][];
  build(c: Ctx): void;
  /** A pickup: drawn a little smaller in its frame, seen a little more from above. */
  pickup?: boolean;
  pitch?: number;
  yaw?: number;
  /** Animations it draws itself (the first is what "animated" means). Spinning the whole prop, a flickering light
   *  over it and bursting apart work for every family. */
  anims?: Anim[];
  /** Degrees after which the whole prop looks the same again when it spins (a six-sided gem: 60). */
  symmetry?: number;
  /** Part of the frame its width may take (default 1). */
  fill?: number;
}

// ---------------------------------------------------------------- colours and materials

export const C = {
  white: [228, 226, 220] as RGB,
  red: [196, 36, 30] as RGB,
  olive: [92, 102, 58] as RGB,
  tan: [150, 128, 88] as RGB,
  steel: [150, 154, 160] as RGB,
  dark: [52, 54, 58] as RGB,
  black: [28, 28, 30] as RGB,
  yellow: [222, 178, 36] as RGB,
  blue: [44, 92, 196] as RGB,
  green: [52, 160, 64] as RGB,
  orange: [222, 112, 30] as RGB,
  brass: [196, 156, 70] as RGB,
  gold: [232, 186, 60] as RGB,
  copper: [176, 100, 60] as RGB,
  beige: [198, 186, 160] as RGB,
  cyan: [80, 220, 255] as RGB,
  toxic: [110, 230, 60] as RGB,
  wood: [140, 96, 58] as RGB,
};

const key = (c: RGB) => c.map((v) => Math.round(v)).join('-');

/** Painted metal sheet (rusty when asked). `repeat` is the part's scale; the sheets are a few times larger, so
 * seams show now and then rather than as a grid. */
export const painted = (c: RGB, st: Style, repeat = 1): Mat => {
  const r = Math.max(1, repeat * 3);
  return st.rust
    ? mat(`rust-${key(c)}-${r}`, { base: 'rusted-metal', color: c, keep: 0.45, repeat: r })
    : mat(`paint-${key(c)}-${r}`, { base: 'metal-plate', color: c, keep: 0.08, contrast: 0.7, repeat: r });
};

/** Bare steel. */
export const steel = (st: Style, repeat = 1, c: RGB = C.steel): Mat => {
  const r = Math.max(0.6, repeat * 2);
  return st.rust ? mat(`rsteel-${r}-${key(c)}`, { base: 'rusted-metal', keep: 0.7, color: c, repeat: r }) : mat(`steel-${r}-${key(c)}`, { base: 'metal-plate', color: c, keep: 0.25, repeat: r });
};

/** A darker metal for frames, legs and trims. */
export const darkMetal = (st: Style, repeat = 1): Mat => steel(st, repeat, C.dark);

/** Wood: planks (or crate boards), keeping their own colour unless one is given. */
export const wood = (repeat = 1, c: RGB | null = null, base = 'wood-planks'): Mat =>
  c ? mat(`wood-${base}-${key(c)}-${repeat}`, { base, color: c, keep: 0.35, repeat }) : mat(`wood-${base}-${repeat}`, { base, repeat });

/** Plastic or painted plain surfaces with a little grain. */
export const plastic = (c: RGB, grain = 0.05): Mat => mat(`plastic-${key(c)}-${grain}`, { color: c, grain });

/** A glowing part (screens, bulbs, LEDs): not lit by the light, as bright as `k`. */
export const glow = (c: RGB, k = 1, paint?: Painter, size?: [number, number], tag = ''): Mat =>
  mat(`glow-${key(c)}-${tag}`, { color: c, grain: 0.02, unlit: true, glow: k, ...(paint ? { paint, fit: true, size, live: true } : {}) });

/** See-through glass. */
export const glass = (c: RGB, a = 0.5): Mat => mat(`glass-${key(c)}-${a}`, { color: c, grain: 0.03, alpha: a });

/** A face with a painted design over a surface (fit: spans the face). */
export const decal = (id: string, paint: Painter, size: [number, number], base?: string, c?: RGB): Mat =>
  mat(`decal-${id}`, { paint, fit: true, size, ...(base ? { base } : {}), ...(c ? { color: c } : {}) });

/** The colour the words ask for, else the given one. */
export const asked = (st: Style, fallback: RGB): RGB => st.color ?? fallback;
export const dim = shadeOf;
