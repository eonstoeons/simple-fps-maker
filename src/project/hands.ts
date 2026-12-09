/**
 * The player's hands in first person: skin, gloves, sleeves, size and which hand.
 *
 * The built-in weapon pictures carry the hands in grey, with a code in the alpha
 * channel saying what each grey pixel is (tools/art/sprites.py writes them):
 *
 *   254 skin of the hand · 253 fingernail · 252 fingertip · 251 wrist (a glove's cuff)
 *   250 sleeve
 *
 * The grey is the shading alone. When a game starts, each coded pixel is coloured
 * through a three-step ramp (shadow, the colour itself, highlight) picked from these
 * settings, so one set of pictures gives any skin: people of every skin tone, robots,
 * aliens and creatures, and any colour the creator picks. Alpha 250–254 is opaque to
 * the eye, so a picture that is never coloured still looks right.
 */
export type RGB = readonly [number, number, number];

/** How a colour is shaded: skin (warm shadows), metal (dark shadows, bright shine) or matte (cloth, plastic, stone). */
export type HandFinish = 'skin' | 'metal' | 'matte';
export const HAND_FINISHES: readonly HandFinish[] = ['skin', 'metal', 'matte'];

export interface HandLook {
  id: string;
  name: string;
  group: 'people' | 'machines' | 'creatures';
  color: RGB;
  finish: HandFinish;
}

/** Skins: people first (light to deep), then machines and creatures. */
export const SKINS: readonly HandLook[] = [
  { id: 'skin1', name: 'Very light', group: 'people', color: [241, 207, 188], finish: 'skin' },
  { id: 'skin2', name: 'Light', group: 'people', color: [224, 178, 152], finish: 'skin' },
  { id: 'skin3', name: 'Light medium', group: 'people', color: [206, 156, 122], finish: 'skin' },
  { id: 'skin4', name: 'Medium', group: 'people', color: [178, 124, 93], finish: 'skin' },
  { id: 'skin5', name: 'Olive', group: 'people', color: [170, 132, 92], finish: 'skin' },
  { id: 'skin6', name: 'Tan', group: 'people', color: [150, 101, 68], finish: 'skin' },
  { id: 'skin7', name: 'Brown', group: 'people', color: [120, 79, 53], finish: 'skin' },
  { id: 'skin8', name: 'Dark brown', group: 'people', color: [93, 59, 39], finish: 'skin' },
  { id: 'skin9', name: 'Deep', group: 'people', color: [68, 42, 29], finish: 'skin' },
  { id: 'steel', name: 'Robot steel', group: 'machines', color: [140, 148, 160], finish: 'metal' },
  { id: 'gunmetal', name: 'Gunmetal', group: 'machines', color: [86, 90, 100], finish: 'metal' },
  { id: 'chrome', name: 'Chrome', group: 'machines', color: [196, 202, 212], finish: 'metal' },
  { id: 'brass', name: 'Brass', group: 'machines', color: [190, 150, 70], finish: 'metal' },
  { id: 'android', name: 'Android white', group: 'machines', color: [222, 224, 228], finish: 'matte' },
  { id: 'alien_green', name: 'Alien green', group: 'creatures', color: [104, 164, 92], finish: 'skin' },
  { id: 'alien_grey', name: 'Alien grey', group: 'creatures', color: [150, 156, 164], finish: 'skin' },
  { id: 'alien_blue', name: 'Alien blue', group: 'creatures', color: [84, 126, 196], finish: 'skin' },
  { id: 'alien_violet', name: 'Alien violet', group: 'creatures', color: [134, 92, 176], finish: 'skin' },
  { id: 'undead', name: 'Undead', group: 'creatures', color: [150, 160, 128], finish: 'matte' },
  { id: 'demon', name: 'Demon red', group: 'creatures', color: [168, 52, 40], finish: 'skin' },
  { id: 'orc', name: 'Orc green', group: 'creatures', color: [104, 132, 62], finish: 'skin' },
  { id: 'lizard', name: 'Lizard', group: 'creatures', color: [118, 144, 70], finish: 'matte' },
  { id: 'stone', name: 'Stone', group: 'creatures', color: [132, 126, 118], finish: 'matte' },
  { id: 'shadow', name: 'Shadow', group: 'creatures', color: [44, 44, 56], finish: 'matte' },
  { id: 'ice', name: 'Ice', group: 'creatures', color: [172, 212, 236], finish: 'metal' },
];

export interface GloveLook {
  id: string;
  name: string;
  color: RGB;
  finish: HandFinish;
  /** The cuff at the wrist (when it differs from the glove). */
  cuff?: RGB;
  /** Fingertips and nails stay bare. */
  fingerless?: boolean;
}

export const GLOVES: readonly GloveLook[] = [
  { id: 'none', name: 'Bare hands', color: [0, 0, 0], finish: 'skin' },
  { id: 'fingerless', name: 'Fingerless', color: [44, 42, 40], finish: 'matte', cuff: [30, 29, 28], fingerless: true },
  { id: 'military', name: 'Military', color: [82, 88, 54], finish: 'matte', cuff: [58, 62, 38] },
  { id: 'tactical', name: 'Tactical', color: [40, 40, 44], finish: 'matte', cuff: [62, 62, 66] },
  { id: 'leather', name: 'Leather', color: [100, 64, 40], finish: 'skin', cuff: [70, 44, 28] },
  { id: 'work', name: 'Work gloves', color: [180, 150, 98], finish: 'matte', cuff: [128, 100, 60] },
  { id: 'scifi', name: 'Sci-fi', color: [200, 208, 218], finish: 'metal', cuff: [70, 200, 220] },
  { id: 'gauntlet', name: 'Gauntlets', color: [150, 152, 160], finish: 'metal', cuff: [110, 84, 52] },
];

export interface SleeveLook {
  id: string;
  name: string;
  color: RGB;
  finish: HandFinish;
}

/** Sleeves: 'bare' shows bare arms in the skin colour. */
export const SLEEVES: readonly SleeveLook[] = [
  { id: 'olive', name: 'Olive', color: [86, 94, 54], finish: 'matte' },
  { id: 'black', name: 'Black', color: [46, 46, 50], finish: 'matte' },
  { id: 'navy', name: 'Navy', color: [42, 54, 88], finish: 'matte' },
  { id: 'desert', name: 'Desert', color: [176, 150, 104], finish: 'matte' },
  { id: 'grey', name: 'Grey', color: [112, 114, 120], finish: 'matte' },
  { id: 'white', name: 'Lab coat', color: [222, 224, 226], finish: 'matte' },
  { id: 'red', name: 'Red', color: [150, 42, 38], finish: 'matte' },
  { id: 'brown', name: 'Leather', color: [102, 68, 42], finish: 'skin' },
  { id: 'armor', name: 'Armour', color: [168, 176, 188], finish: 'metal' },
  { id: 'bare', name: 'Bare arms', color: [0, 0, 0], finish: 'skin' },
];

export interface HandSettings {
  /** A skin from SKINS, or a colour '#rrggbb' of the creator's own (shaded with `finish`). */
  skin: string;
  /** How an own skin colour is shaded. */
  finish: HandFinish;
  /** A glove from GLOVES ('none': bare hands). */
  gloves: string;
  /** A sleeve from SLEEVES, or a colour '#rrggbb'. */
  sleeve: string;
  /** Size of the weapon and hands on screen, in percent (100: as drawn). */
  size: number;
  /** Left-handed: the weapon is held in the left hand (the picture is mirrored). */
  left: boolean;
  /** Moved right (+) or left (−) on screen, in pixels of a 640 × 400 view. */
  x: number;
  /** Moved down (+) or up (−) on screen, in pixels of a 640 × 400 view. */
  y: number;
  /** How much the hands sway with walking and breathing, in percent (0: steady, 100: normal). */
  sway: number;
}

export const DEFAULT_HANDS: HandSettings = { skin: 'skin4', finish: 'skin', gloves: 'none', sleeve: 'olive', size: 100, left: false, x: 0, y: 0, sway: 100 };
export const HAND_SIZE_LIMITS: readonly [number, number] = [60, 140];
export const HAND_MOVE_LIMITS: readonly [number, number] = [-60, 60];
export const HAND_SWAY_LIMITS: readonly [number, number] = [0, 200];

const HEX = /^#[0-9a-f]{6}$/i;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Repair hand settings read from a file. */
export function normalizeHands(raw: unknown): HandSettings {
  const r = isObj(raw) ? raw : {};
  const d = DEFAULT_HANDS;
  const pick = (v: unknown, ok: (s: string) => boolean, fallback: string) => (typeof v === 'string' && ok(v) ? v.toLowerCase() : fallback);
  const n = (v: unknown, [lo, hi]: readonly [number, number], fallback: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : fallback;
  return {
    skin: pick(r.skin, (s) => HEX.test(s) || SKINS.some((k) => k.id === s), d.skin),
    finish: HAND_FINISHES.includes(r.finish as HandFinish) ? (r.finish as HandFinish) : d.finish,
    gloves: pick(r.gloves, (s) => GLOVES.some((g) => g.id === s), d.gloves),
    sleeve: pick(r.sleeve, (s) => HEX.test(s) || SLEEVES.some((k) => k.id === s), d.sleeve),
    size: n(r.size, HAND_SIZE_LIMITS, d.size),
    left: r.left === true,
    x: n(r.x, HAND_MOVE_LIMITS, d.x),
    y: n(r.y, HAND_MOVE_LIMITS, d.y),
    sway: n(r.sway, HAND_SWAY_LIMITS, d.sway),
  };
}

/**
 * The hands to draw during play: the saved settings, with the sleeves in `colour` ('#rrggbb') when given.
 * Multiplayer deathmatch and team games pass the player's colour (the team's, or their own); everything else
 * passes null and gets the saved settings back unchanged. Never alters the saved settings.
 */
export function handsFor(hands: HandSettings | undefined, colour: string | null): HandSettings | undefined {
  if (!colour || !HEX.test(colour)) return hands;
  return { ...(hands ?? DEFAULT_HANDS), sleeve: colour };
}

export function hexToRgb(hex: string): RGB {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function rgbToHex(c: RGB): string {
  return `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const mul = (a: RGB, k: RGB): RGB => [a[0] * k[0], a[1] * k[1], a[2] * k[2]];

/** Shadow, the colour, highlight. Skin has warm, reddish shadows; metal goes dark and shines; matte is soft. */
export function ramp(color: RGB, finish: HandFinish): [RGB, RGB, RGB] {
  if (finish === 'metal') return [mul(color, [0.16, 0.17, 0.19]), color, mix(color, [255, 255, 255], 0.78)];
  if (finish === 'matte') return [mul(color, [0.24, 0.24, 0.25]), color, mix(color, [255, 252, 246], 0.38)];
  return [mul(color, [0.3, 0.25, 0.24]), color, mix(color, [255, 238, 220], 0.66)];
}

/** The colour and finish of the skin these settings ask for. */
export function skinOf(h: HandSettings): { color: RGB; finish: HandFinish } {
  if (HEX.test(h.skin)) return { color: hexToRgb(h.skin), finish: h.finish };
  const s = SKINS.find((k) => k.id === h.skin) ?? SKINS.find((k) => k.id === DEFAULT_HANDS.skin)!;
  return { color: s.color, finish: s.finish };
}

/** Alpha codes of the hand pixels in the built-in weapon pictures. */
export const HAND_CODES = { skin: 254, nail: 253, tip: 252, wrist: 251, sleeve: 250 } as const;

/**
 * For each code (index 254 − alpha: skin, nail, tip, wrist, sleeve), 256 colours, one for
 * each grey level: what the settings make of the shaded grey hands.
 */
export function handColors(h: HandSettings): Uint8ClampedArray[] {
  const skin = skinOf(h);
  const skinRamp = ramp(skin.color, skin.finish);
  // Nails: a paler, pinker skin on people; darker, claw-like on others.
  const nailRamp =
    skin.finish === 'skin' && SKINS.find((k) => k.id === h.skin)?.group !== 'creatures' && !HEX.test(h.skin)
      ? ramp(mix(skin.color, [250, 222, 214], 0.42), 'skin')
      : ramp(mul(skin.color, [0.72, 0.72, 0.72]), skin.finish === 'skin' ? 'matte' : skin.finish);
  const glove = GLOVES.find((g) => g.id === h.gloves);
  const gloved = glove && glove.id !== 'none' ? glove : null;
  const gloveRamp = gloved ? ramp(gloved.color, gloved.finish) : null;
  const cuffRamp = gloved ? ramp(gloved.cuff ?? mul(gloved.color, [0.75, 0.75, 0.75]), gloved.finish) : null;
  const sleeveLook: SleeveLook = HEX.test(h.sleeve)
    ? { id: h.sleeve, name: 'Own colour', color: hexToRgb(h.sleeve), finish: 'matte' }
    : (SLEEVES.find((s) => s.id === h.sleeve) ?? SLEEVES[0]);
  const sleeveRamp = sleeveLook.id === 'bare' ? skinRamp : ramp(sleeveLook.color, sleeveLook.finish);
  const ramps = [
    gloveRamp ?? skinRamp, // skin of the hand
    gloveRamp && !gloved!.fingerless ? gloveRamp : nailRamp, // nail
    gloveRamp && !gloved!.fingerless ? gloveRamp : skinRamp, // fingertip
    cuffRamp ?? skinRamp, // wrist
    sleeveRamp, // sleeve
  ];
  return ramps.map(([lo, mid, hi]) => {
    const out = new Uint8ClampedArray(256 * 3);
    for (let l = 0; l < 256; l++) {
      const t = l / 255;
      const c = t < 0.5 ? mix(lo, mid, t * 2) : mix(mid, hi, (t - 0.5) * 2);
      out[l * 3] = c[0];
      out[l * 3 + 1] = c[1];
      out[l * 3 + 2] = c[2];
    }
    return out;
  });
}

/**
 * Colour the hand pixels of one weapon picture in place (RGBA, as from getImageData).
 * Returns how many pixels were hand pixels.
 */
export function paintHands(data: Uint8ClampedArray, colors: Uint8ClampedArray[]): number {
  let n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a < 250 || a > 254) continue;
    const lut = colors[254 - a];
    const l = Math.max(data[i], data[i + 1], data[i + 2]) * 3;
    data[i] = lut[l];
    data[i + 1] = lut[l + 1];
    data[i + 2] = lut[l + 2];
    data[i + 3] = 255;
    n++;
  }
  return n;
}
