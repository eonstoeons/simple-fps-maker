/**
 * The Character Studio's built-in drawer: a CharacterSpec built as simple 3D parts (the prop generator's kit,
 * assetgen/builtins/prop-geo.ts), posed for every frame of every animation and drawn by the app's own renderer
 * (model3d/raster.ts) from each side the game shows. One figure turned and posed, so it is the same character from
 * every direction and in every frame; all frames share one framing box, so nothing changes size between them.
 * No image service: it runs offline, the same every time for the same settings.
 *
 * Conventions are model3d's: Y up, the figure faces +Z, its right side is -X. Angles in degrees.
 */
import { Geo, chain, move, rotX, rotY, rotZ, scale, type V3 } from '../assetgen/builtins/prop-geo';
import { makeTexture, mat, type Mat, type Painter } from '../assetgen/builtins/prop-tex';
import { sheetToFrames } from '../assetgen/sheet';
import { renderModel, type RenderLight } from '../model3d/raster';
import { toGameSheet, type DirectionFrame } from '../model3d/sprites';
import type { RGBAImage } from '../model3d/types';
import type { SpriteSheet } from '../project/media';
import { ANIMATIONS, BOTTOMS, HELD, SPECIES, TOPS, skinHex, type CharacterSpec, type Species } from './spec';

type RGB = [number, number, number];
const rgbOf = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const shade = (c: RGB, k: number): RGB => [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hexOf = (c: RGB) =>
  `#${c
    .map((v) =>
      Math.round(Math.max(0, Math.min(255, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

// ---------------------------------------------------------------- poses

interface Limb {
  /** Forward swing at the shoulder or hip (+ forward). */
  swing: number;
  /** Out to the side (+ away from the body). */
  out: number;
  /** Elbow (forward) or knee (back) bend. */
  bend: number;
}
const L = (swing = 0, out = 0, bend = 0): Limb => ({ swing, out, bend });

interface Pose {
  /** Whole body: up, forward and sideways (fractions of the height), tipped forward (+) or back, rolled to its left (+). */
  bob: number;
  shift: number;
  side: number;
  pitch: number;
  roll: number;
  /** Bend at the waist (+ forward), turn of the upper body (+ to its left). */
  lean: number;
  twist: number;
  /** Head down (+) and turned (+ to its left). */
  head: number;
  headTurn: number;
  /** Right then left. */
  arms: [Limb, Limb];
  legs: [Limb, Limb];
  /** The weapon's muzzle flash this frame. */
  flash: boolean;
  /** Jaw open (animals), tail swing, rotor turn, 0..1 gait phase (spiders), legs curled (dead spiders). */
  jaw: number;
  tail: number;
  spin: number;
  gait: number;
  curl: number;
  /** Shrinks the figure (a ghost fading), 1 = full size. */
  size: number;
}

const rest = (): Pose => ({
  bob: 0,
  shift: 0,
  side: 0,
  pitch: 0,
  roll: 0,
  lean: 0,
  twist: 0,
  head: 0,
  headTurn: 0,
  arms: [L(), L()],
  legs: [L(), L()],
  flash: false,
  jaw: 0,
  tail: 0,
  spin: 0,
  gait: 0,
  curl: 0,
  size: 1,
});

const S = Math.sin;
const TAU = Math.PI * 2;
const ease = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** 0..1 over [a, b] of t. */
const span = (t: number, a: number, b: number) => ease((t - a) / (b - a));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

interface Ctx {
  sp: CharacterSpec;
  species: Species;
  /** How the hands are taken: nothing, one hand (pistol, melee), two (rifles, staff). */
  grip: 'none' | 'one' | 'two';
  ranged: boolean;
  zombie: boolean;
}

/** The arms when standing ready with what is held. */
function readyArms(c: Ctx): [Limb, Limb] {
  if (c.zombie) return [L(80, 4, 10), L(76, 4, 14)];
  if (c.grip === 'two' && c.ranged) return [L(30, 6, 75), L(52, -14, 62)];
  if (c.grip === 'two') return [L(26, 4, 70), L(30, -12, 66)];
  if (c.ranged) return [L(18, 6, 34), L(-4, 6, 8)];
  if (c.grip === 'one') return [L(14, 6, 34), L(-4, 6, 8)];
  return [L(0, 6, 8), L(0, 6, 8)];
}

function bipedPose(anim: string, t: number, c: Ctx): Pose {
  const p = rest();
  const ready = readyArms(c);
  const hunch = c.species.traits.includes('hunch') ? 12 : 0;
  p.arms = [{ ...ready[0] }, { ...ready[1] }];
  p.lean = hunch + (c.zombie ? 6 : 0);
  const free = c.grip === 'none' && !c.zombie;
  const w = S(TAU * t);
  switch (anim) {
    case 'idle': {
      p.bob = 0.004 * S(TAU * t);
      p.head = 2 * S(TAU * t) + (c.zombie ? 10 : 0);
      p.arms[0].swing += 3 * S(TAU * t);
      p.arms[1].swing -= 3 * S(TAU * t);
      if (c.zombie) p.roll = 3 * S(TAU * t);
      break;
    }
    case 'walk': {
      const a = c.zombie ? 18 : 26;
      p.legs = [L(a * w, 2, Math.max(0, 38 * S(TAU * t + 1.6))), L(-a * w, 2, Math.max(0, 38 * S(TAU * t + 1.6 + Math.PI)))];
      p.bob = 0.012 * Math.abs(Math.cos(TAU * t)) - 0.006;
      if (free) {
        p.arms[0].swing = -20 * w;
        p.arms[1].swing = 20 * w;
      }
      if (c.zombie) {
        p.roll = 5 * w;
        p.head = 12;
        p.legs[1].bend += 10;
      }
      break;
    }
    case 'run': {
      p.legs = [L(42 * w, 2, 25 + Math.max(0, 70 * S(TAU * t + 1.4))), L(-42 * w, 2, 25 + Math.max(0, 70 * S(TAU * t + 1.4 + Math.PI)))];
      p.bob = 0.03 * Math.abs(Math.cos(TAU * t)) - 0.012;
      p.lean += 14;
      if (free) {
        p.arms[0] = L(-38 * w, 8, 85);
        p.arms[1] = L(38 * w, 8, 85);
      }
      if (c.zombie) p.arms = [L(85 + 10 * w, 6, 10), L(80 - 10 * w, 6, 14)];
      break;
    }
    case 'attack': {
      // Wind up over the head, then strike down and forward.
      const up = span(t, 0, 0.4);
      const down = span(t, 0.4, 0.65);
      if (c.zombie) {
        // A lunge with both arms to grab.
        p.lean += lerp(0, 24, up) - lerp(0, 10, span(t, 0.7, 1));
        p.arms = [L(lerp(80, 105, up) - 20 * down, 10, 10), L(lerp(76, 100, up) - 20 * down, 10, 14)];
        p.shift = 0.05 * up - 0.05 * span(t, 0.7, 1);
        p.head = 12;
      } else {
        const swing = lerp(lerp(ready[0].swing, 160, up), 35, down);
        p.arms[0] = L(swing, lerp(6, 18, up), lerp(lerp(ready[0].bend, 50, up), 0, down));
        if (c.grip === 'two') p.arms[1] = L(swing - 6, -8, lerp(lerp(ready[1].bend, 55, up), 6, down));
        else p.arms[1] = L(lerp(0, -20, up), 14, 30);
        p.lean += lerp(-6, 22, down) * (t < 0.4 ? up : 1);
        p.twist = lerp(0, 14, up) - lerp(0, 24, down);
        p.legs = [L(18 * down, 3, 10 * down), L(-10 * down, 3, 15 * down)];
      }
      break;
    }
    case 'shoot': {
      const kick = t > 0.2 && t < 0.6 ? 1 : 0;
      if (c.grip === 'two') {
        p.arms = [L(80 + 8 * kick, 4, 22), L(86 + 8 * kick, -26, 24)];
      } else p.arms = [L(86 + 10 * kick, 4, 0), c.grip === 'none' && !c.ranged ? L(86 + 10 * kick, 4, 0) : L(-4, 8, 10)];
      p.lean += -4 - 5 * kick;
      p.head = -2;
      p.flash = kick === 1 && c.ranged;
      p.legs = [L(10, 3, 6), L(-12, 3, 10)];
      break;
    }
    case 'hurt': {
      const k = S(Math.PI * Math.min(1, t * 1.4));
      p.lean += -18 * k;
      p.head = -16 * k;
      p.arms[0].out += 22 * k;
      p.arms[1].out += 22 * k;
      p.arms[0].swing -= 10 * k;
      p.arms[1].swing -= 10 * k;
      p.shift = -0.02 * k;
      break;
    }
    case 'stagger': {
      const k = S(Math.PI * t);
      p.lean += -22 * k + 8 * span(t, 0.6, 1);
      p.shift = -0.07 * ease(t);
      p.legs = [L(-20 * S(TAU * t), 4, 20 * k), L(18 * S(TAU * t), 4, 24 * k)];
      p.arms[0].out += 30 * k;
      p.arms[1].out += 36 * k;
      p.roll = 8 * S(TAU * t);
      p.head = -10 * k;
      break;
    }
    case 'death':
    case 'getup': {
      const u = anim === 'getup' ? 1 - t : t;
      const buckle = span(u, 0, 0.35);
      const fall = span(u, 0.3, 0.95);
      p.legs = [
        L(lerp(0, 20, buckle) - 10 * fall, 6, lerp(0, 70, buckle) * (1 - fall) + 10 * fall),
        L(lerp(0, 8, buckle) - 4 * fall, 8, lerp(0, 60, buckle) * (1 - fall) + 16 * fall),
      ];
      p.lean = lerp(p.lean, 24, buckle) * (1 - fall);
      p.bob = -0.12 * buckle * (1 - fall) + 0.035 * fall;
      p.pitch = -90 * fall;
      // Falling back: the body ends lying across where it stood, not off to one side.
      p.shift = 0.45 * fall;
      p.arms = [
        L(lerp(ready[0].swing, 40, buckle) * (1 - fall) + 120 * fall, lerp(6, 40, fall), 20),
        L(lerp(ready[1].swing, 30, buckle) * (1 - fall) + 150 * fall, lerp(6, 30, fall), 30),
      ];
      p.head = 20 * buckle * (1 - fall) - 10 * fall;
      break;
    }
    case 'jump': {
      const crouch = span(t, 0, 0.2) * (1 - span(t, 0.2, 0.32)) + span(t, 0.78, 0.9) * (1 - span(t, 0.9, 1));
      const air = t > 0.25 && t < 0.85 ? S((Math.PI * (t - 0.25)) / 0.6) : 0;
      p.bob = -0.08 * crouch + 0.16 * air;
      p.legs = [L(30 * crouch + 26 * air, 4, 70 * crouch + 50 * air), L(26 * crouch + 18 * air, 4, 66 * crouch + 60 * air)];
      p.lean += 18 * crouch;
      if (free) {
        p.arms[0] = L(-30 * crouch + 60 * air, 14, 30);
        p.arms[1] = L(-30 * crouch + 60 * air, 14, 30);
      }
      break;
    }
    case 'talk': {
      p.arms[0] = L(30 + 14 * S(TAU * t), 10, 75 + 20 * S(2 * TAU * t));
      if (free) p.arms[1] = L(8 + 8 * S(TAU * t + 2), 8, 20);
      p.head = 5 * S(2 * TAU * t);
      p.headTurn = 8 * S(TAU * t);
      p.twist = 5 * S(TAU * t);
      break;
    }
    case 'interact': {
      const k = S(Math.PI * t);
      p.arms[0] = L(lerp(ready[0].swing, 72, k), 4, lerp(ready[0].bend, 18, k));
      p.lean += 12 * k;
      p.head = 14 * k;
      break;
    }
    case 'special': {
      // A roar (or a machine charging): chest up, arms thrown wide, head back.
      const k = span(t, 0, 0.35) * (1 - span(t, 0.8, 1));
      p.arms[0] = L(lerp(ready[0].swing, 30, k), lerp(6, 75, k), lerp(ready[0].bend, 40, k));
      p.arms[1] = L(lerp(ready[1].swing, 30, k), lerp(6, 75, k), lerp(ready[1].bend, 40, k));
      p.lean += -16 * k;
      p.head = -26 * k + 4 * k * S(6 * TAU * t);
      p.bob = 0.01 * k;
      p.flash = c.species.id === 'robot' && k > 0.5;
      break;
    }
  }
  return p;
}

function quadPose(anim: string, t: number): Pose {
  const p = rest();
  const w = S(TAU * t);
  p.tail = 10 * S(TAU * t);
  switch (anim) {
    case 'idle':
      p.bob = 0.006 * w;
      p.head = 4 * w;
      p.tail = 18 * w;
      break;
    case 'walk':
    case 'stagger':
      // Diagonal pairs: right front with left back.
      p.arms = [L(22 * w, 0, Math.max(0, 30 * S(TAU * t + 1.6))), L(-22 * w, 0, Math.max(0, 30 * S(TAU * t + 1.6 + Math.PI)))];
      p.legs = [L(-22 * w, 0, Math.max(0, 30 * S(TAU * t + 1.6 + Math.PI))), L(22 * w, 0, Math.max(0, 30 * S(TAU * t + 1.6)))];
      p.bob = 0.01 * Math.abs(w);
      break;
    case 'run':
    case 'jump': {
      // A gallop: front legs together, then back legs.
      p.arms = [L(40 * w, 0, 30 + 30 * Math.max(0, w)), L(40 * S(TAU * t + 0.4), 0, 30 + 30 * Math.max(0, S(TAU * t + 0.4)))];
      p.legs = [L(-40 * w, 0, 40 * Math.max(0, -w)), L(-40 * S(TAU * t + 0.4), 0, 40 * Math.max(0, -S(TAU * t + 0.4)))];
      p.pitch = 8 * w;
      p.bob = 0.04 * Math.abs(S(TAU * t)) + (anim === 'jump' ? 0.18 * S(Math.PI * t) : 0);
      break;
    }
    case 'attack':
    case 'special': {
      const k = span(t, 0, 0.45) * (1 - span(t, 0.75, 1));
      p.shift = 0.12 * k;
      p.pitch = -10 * k;
      p.arms = [L(35 * k, 0, 20), L(30 * k, 0, 24)];
      p.head = -18 * k;
      p.jaw = k;
      p.tail = 30 * k;
      break;
    }
    case 'hurt':
    case 'interact':
    case 'talk': {
      const k = S(Math.PI * Math.min(1, t * 1.4));
      p.shift = -0.04 * k;
      p.head = -16 * k;
      p.roll = 8 * k;
      p.jaw = 0.4 * k;
      break;
    }
    case 'death':
    case 'getup': {
      const u = anim === 'getup' ? 1 - t : t;
      const k = span(u, 0, 0.8);
      p.roll = 90 * k;
      p.bob = -0.02 * k;
      p.arms = [L(20 * k, 0, 30 * k), L(10 * k, 0, 40 * k)];
      p.legs = [L(-20 * k, 0, 30 * k), L(-10 * k, 0, 20 * k)];
      p.head = 20 * k;
      p.jaw = 0.5 * k;
      break;
    }
    case 'shoot':
      p.jaw = span(t, 0, 0.3);
      p.head = -10 * span(t, 0, 0.3);
      break;
  }
  return p;
}

function spiderPose(anim: string, t: number): Pose {
  const p = rest();
  p.gait = t;
  switch (anim) {
    case 'idle':
      p.bob = 0.008 * S(TAU * t);
      p.gait = 0;
      break;
    case 'walk':
    case 'run':
    case 'stagger':
      p.bob = 0.01 * Math.abs(S(2 * TAU * t));
      p.spin = anim === 'run' ? 1.5 : 1;
      break;
    case 'attack':
    case 'special':
    case 'shoot': {
      const k = span(t, 0, 0.4) * (1 - span(t, 0.75, 1));
      p.pitch = -24 * k;
      p.arms = [L(70 * k), L(70 * k)];
      p.jaw = k;
      p.gait = 0;
      break;
    }
    case 'hurt':
    case 'talk':
    case 'interact':
      p.bob = -0.02 * S(Math.PI * t);
      p.roll = 10 * S(Math.PI * t);
      p.gait = 0;
      break;
    case 'death':
    case 'getup': {
      const u = anim === 'getup' ? 1 - t : t;
      p.curl = span(u, 0, 0.7);
      p.roll = 180 * span(u, 0.3, 0.9);
      // On its back, resting on the ground (the body is 0.35 of the height up).
      p.bob = 0.62 * span(u, 0.3, 0.9);
      p.gait = 0;
      break;
    }
    case 'jump':
      p.bob = 0.2 * S(Math.PI * t);
      p.curl = 0.3 * S(Math.PI * t);
      break;
  }
  return p;
}

function floatPose(anim: string, t: number, c: Ctx): Pose {
  const p = bipedPose(anim === 'run' ? 'walk' : anim, t, c);
  p.legs = [L(), L()];
  p.bob = 0.08 + 0.02 * S(TAU * t);
  p.spin = t;
  if (anim === 'walk' || anim === 'run') p.lean = 14;
  if (anim === 'death') {
    p.pitch = 0;
    p.shift = 0;
    p.size = 1 - 0.85 * span(t, 0.2, 1);
    p.bob = 0.08 - 0.08 * span(t, 0, 1);
    if (c.species.id === 'drone') {
      p.size = 1;
      p.roll = 70 * span(t, 0.1, 0.8);
      // Falls out of the air onto the ground (it flies 0.9 of the height up).
      p.bob = -0.8 * span(t, 0.05, 0.75);
    }
  }
  return p;
}

// ---------------------------------------------------------------- materials

interface Kit {
  skin: Mat;
  skinDark: Mat;
  top: Mat;
  topDark: Mat;
  bottom: Mat;
  shoes: Mat;
  hair: Mat;
  head: Mat;
  eye: Mat;
  mouth: Mat;
  metal: Mat;
  wood: Mat;
  leather: Mat;
  white: Mat;
  flash: Mat;
  blood: Mat;
  gear: Mat;
}

/** Wear painted on a surface: dirt, blood and damage, 0 to 3 each. */
function wear(dirt: number, blood: number, damage: number): Painter | undefined {
  if (!dirt && !blood && !damage) return undefined;
  return (p, w, h, rng) => {
    for (let i = 0; i < dirt * 5; i++) p.disc(rng.range(0, w), rng.range(0, h), rng.range(1, Math.max(2, w / 6)), [70, 54, 34], 90);
    for (let i = 0; i < damage * 3; i++) p.disc(rng.range(0, w), rng.range(0, h), rng.range(1, Math.max(2, w / 8)), [24, 20, 18], 220);
    for (let i = 0; i < blood * 4; i++) {
      const x = rng.range(0, w);
      const y = rng.range(0, h);
      p.disc(x, y, rng.range(1, Math.max(2, w / 7)), [120, 12, 10], 235);
      p.line(x, y, x + rng.range(-1, 1), y + rng.range(2, h / 4), [96, 8, 8], 1, 220);
    }
  };
}

function kitFor(sp: CharacterSpec): Kit {
  const key = `${sp.seed}|${sp.dirt}${sp.blood}${sp.damage}`;
  const species = speciesOf(sp);
  const skin = rgbOf(skinHex(sp.skin));
  const metalSkin = ['robot', 'drone'].includes(species.id);
  const worn = wear(sp.dirt, sp.blood, sp.damage);
  const plain = (name: string, c: RGB, o: Partial<Mat> = {}) => mat(`chr|${name}|${hexOf(c)}|${key}`, { color: c, grain: 0.05, ...o });
  const glow = species.glow && sp.eyes;
  return {
    skin: plain('skin', skin, {
      grain: metalSkin ? 0.08 : 0.03,
      paint: species.id === 'zombie' || species.id === 'mutant' ? wear(0, sp.blood, sp.damage) : undefined,
    }),
    skinDark: plain('skin-dark', shade(skin, 0.72)),
    top: plain('top', rgbOf(sp.topColour), { paint: worn }),
    topDark: plain('top-dark', shade(rgbOf(sp.topColour), 0.7), {
      paint: worn,
    }),
    bottom: plain('bottom', rgbOf(sp.bottomColour), { paint: worn }),
    shoes: plain('shoes', sp.shoes === 'sneakers' ? [214, 214, 210] : sp.shoes === 'boots' ? [52, 40, 30] : [30, 28, 28]),
    hair: plain('hair', rgbOf(sp.hairColour), { grain: 0.1 }),
    head: plain('headwear', rgbOf(sp.headColour)),
    eye: glow
      ? mat(`chr|eye-glow|${sp.eyes}`, {
          color: rgbOf(sp.eyes),
          unlit: true,
          glow: 1.2,
        })
      : plain('eye', rgbOf(sp.eyes)),
    mouth: plain('mouth', shade(skin, 0.45)),
    metal: plain('metal', [70, 72, 78], { grain: 0.08 }),
    wood: plain('wood', [104, 72, 44], { grain: 0.12 }),
    leather: plain('leather', [62, 44, 30]),
    white: plain('white', [226, 228, 230]),
    flash: mat('chr|flash', { color: [255, 216, 120], unlit: true, glow: 1.4 }),
    blood: plain('blood', [118, 14, 12]),
    gear: plain('gear', [46, 48, 44]),
  };
}

export const speciesOf = (sp: CharacterSpec): Species => SPECIES.find((s) => s.id === sp.species) ?? SPECIES[0];

// ---------------------------------------------------------------- building

/** Body measurements in model units (a 1.8-unit adult). */
function dims(sp: CharacterSpec, species: Species) {
  const ageK = sp.age === 'child' ? 0.62 : sp.age === 'young' ? 0.96 : sp.age === 'elder' ? 0.96 : 1;
  const H = 1.8 * sp.height * ageK;
  const fem = sp.presentation === 'feminine';
  const neutral = sp.presentation === 'neutral';
  const bw = sp.build === 'slim' ? 0.85 : sp.build === 'heavy' ? 1.22 : sp.build === 'muscular' ? 1.12 : 1;
  const bd = sp.build === 'heavy' ? 1.4 : sp.build === 'muscular' ? 1.15 : sp.build === 'slim' ? 0.9 : 1;
  const thin = species.traits.includes('bones') ? 0.4 : 1;
  const headK = (sp.age === 'child' ? 1.28 : 1) * (species.traits.includes('big-head') ? 1.45 : 1);
  const armK = species.id === 'alien' ? 1.15 : 1;
  const shoulders = (fem ? 0.1 : neutral ? 0.108 : 0.115) * H * bw * (sp.build === 'muscular' ? 1.12 : 1);
  return {
    H,
    hipY: 0.5 * H,
    shY: 0.8 * H,
    neckY: 0.835 * H,
    headR: 0.062 * H * headK,
    shoulders,
    waist: (fem ? 0.085 : 0.09) * H * bw,
    hips: (fem ? 0.105 : neutral ? 0.098 : 0.095) * H * bw,
    depth: 0.055 * H * bd,
    ua: 0.175 * H * armK,
    fa: 0.16 * H * armK,
    armR: 0.026 * H * bw * (sp.build === 'muscular' ? 1.25 : 1) * thin,
    handR: 0.03 * H,
    hipX: 0.052 * H * bw,
    thigh: 0.24 * H,
    shin: 0.22 * H,
    legR: 0.037 * H * bw * thin,
    shinR: 0.03 * H * bw * thin,
    footL: 0.13 * H,
    footH: 0.04 * H,
  };
}
type Dims = ReturnType<typeof dims>;

/** A limb part hanging down from its joint: a rounded box (robots) or a short tube. */
function limb(g: Geo, m: Mat, r: number, len: number, robot: boolean, r2 = r): void {
  if (robot) g.box(m, -r, -len, -r, r, 0, r);
  else
    g.lathe(
      m,
      [
        [r2, -len],
        [r, 0],
      ],
      { segs: 8 },
    );
}

function held(g: Geo, k: Kit, id: string, H: number, flash: boolean): void {
  const u = H / 1.8;
  const gun = (len: number, w: number, stock: boolean) => {
    // Along -y (down the forearm, as the arm points it).
    g.box(k.metal, -w, -len, -w * 1.6, w, 0.02 * u, w * 1.6);
    g.box(k.gear, -w * 0.9, -0.05 * u, w * 1.4, w * 0.9, 0.03 * u, w * 1.4 + 0.07 * u);
    if (stock) g.box(k.wood, -w, 0, -w * 1.4, w, 0.16 * u, w * 1.4);
    if (flash) g.at(move(0, -len - 0.05 * u, 0), () => g.ball(k.flash, 0.06 * u, 0, 8, 6));
  };
  switch (id) {
    case 'pistol':
      return gun(0.12 * u, 0.018 * u, false);
    case 'smg':
      return gun(0.26 * u, 0.022 * u, false);
    case 'rifle':
      return gun(0.5 * u, 0.022 * u, true);
    case 'shotgun':
      return gun(0.48 * u, 0.026 * u, true);
    case 'launcher':
      g.at(move(0, 0.08 * u, 0), () => g.cyl(k.gear, 0.05 * u, -0.55 * u, 0.15 * u, 8));
      if (flash) g.at(move(0, -0.5 * u, 0), () => g.ball(k.flash, 0.09 * u, 0, 8, 6));
      return;
    case 'flashlight':
      g.cyl(k.gear, 0.018 * u, -0.14 * u, 0.02 * u, 6);
      g.at(move(0, -0.15 * u, 0), () => g.ball(k.flash, 0.02 * u, 0, 6, 4));
      return;
    case 'syringe':
      g.cyl(k.white, 0.01 * u, -0.08 * u, 0.02 * u, 6);
      return;
    case 'staff':
      g.cyl(k.wood, 0.018 * u, -0.6 * u, 0.9 * u, 6);
      g.at(move(0, 0.92 * u, 0), () => g.ball(k.flash, 0.05 * u, 0, 8, 6));
      return;
  }
  // Held across the fist, pointing forward.
  g.at(rotX(90), () => {
    switch (id) {
      case 'knife':
        g.box(k.metal, -0.006 * u, -0.02 * u, -0.012 * u, 0.006 * u, 0.16 * u, 0.012 * u);
        break;
      case 'machete':
      case 'sword':
        g.box(k.metal, -0.008 * u, 0, -0.02 * u, 0.008 * u, (id === 'sword' ? 0.62 : 0.4) * u, 0.02 * u);
        g.box(k.gear, -0.04 * u, -0.01 * u, -0.012 * u, 0.04 * u, 0.012 * u, 0.012 * u);
        break;
      case 'axe':
        g.cyl(k.wood, 0.014 * u, -0.05 * u, 0.5 * u, 6);
        g.box(k.metal, -0.008 * u, 0.36 * u, -0.01 * u, 0.008 * u, 0.5 * u, 0.12 * u);
        break;
      case 'pipe':
        g.cyl(k.metal, 0.016 * u, -0.05 * u, 0.5 * u, 6);
        break;
      case 'bat':
        g.lathe(
          k.wood,
          [
            [0.014 * u, -0.05 * u],
            [0.03 * u, 0.55 * u],
          ],
          { segs: 8 },
        );
        break;
      case 'wrench':
        g.box(k.metal, -0.008 * u, -0.02 * u, -0.012 * u, 0.008 * u, 0.26 * u, 0.012 * u);
        g.box(k.metal, -0.01 * u, 0.24 * u, -0.03 * u, 0.01 * u, 0.29 * u, 0.03 * u);
        break;
      case 'clipboard':
        g.box(k.wood, -0.005 * u, -0.02 * u, -0.08 * u, 0.005 * u, 0.2 * u, 0.08 * u);
        g.box(k.white, -0.007 * u, 0, -0.065 * u, 0.007 * u, 0.17 * u, 0.065 * u);
        break;
    }
  });
}

function headParts(g: Geo, sp: CharacterSpec, species: Species, k: Kit, d: Dims): void {
  const r = d.headR;
  const robot = species.id === 'robot';
  const cy = r * 1.05;
  // The head itself.
  if (robot) {
    g.box(k.skin, -r * 0.9, 0, -r * 0.9, r * 0.9, r * 2, r * 0.9);
    // A visor band glowing across the face.
    g.box(k.eye, -r * 0.75, r * 0.95, r * 0.85, r * 0.75, r * 1.3, r * 0.95);
    g.box(k.skinDark, -r * 0.15, r * 2, -r * 0.15, r * 0.15, r * 2.4, r * 0.15);
    return;
  }
  g.at(chain(move(0, cy, 0), scale(species.traits.includes('big-head') ? 1 : 0.92, 1.12, 1)), () => g.ball(k.skin, r, 0, 12, 9));
  // Face: eyes, and for people a nose and mouth.
  const alien = species.id === 'alien';
  const ex = r * (alien ? 0.42 : 0.36);
  const ey = cy + r * 0.12;
  const es = r * (alien ? 0.36 : species.glow ? 0.2 : 0.17);
  for (const s of [-1, 1]) g.box(k.eye, s * ex - es, ey - es * (alien ? 0.6 : 0.8), r * 0.84, s * ex + es, ey + es * (alien ? 0.6 : 0.8), r * 1.02);
  if (species.hair || species.id === 'zombie' || species.id === 'orc' || species.id === 'goblin') {
    g.box(k.skinDark, -r * 0.08, cy - r * 0.15, r * 0.9, r * 0.08, cy + r * 0.12, r * 1.08);
    g.box(k.mouth, -r * 0.26, cy - r * 0.5, r * 0.84, r * 0.26, cy - r * 0.38, r * 0.98);
  }
  if (species.id === 'skeleton') {
    g.box(k.mouth, -r * 0.4, cy - r * 0.55, r * 0.78, r * 0.4, cy - r * 0.3, r * 0.95);
  }
  // Traits on the head.
  const t = species.traits;
  if (t.includes('horns'))
    for (const s of [-1, 1])
      g.at(chain(move(s * r * 0.55, cy + r * 0.7, 0), rotZ(-s * 25)), () =>
        g.lathe(
          k.white,
          [
            [r * 0.22, 0],
            [0.001, r * 0.9],
          ],
          { segs: 6 },
        ),
      );
  if (t.includes('ears'))
    for (const s of [-1, 1])
      g.at(chain(move(s * r * 0.95, cy + r * 0.1, -r * 0.1), rotZ(-s * 60)), () =>
        g.lathe(
          k.skin,
          [
            [r * 0.18, 0],
            [0.001, r * 0.7],
          ],
          { segs: 5 },
        ),
      );
  if (t.includes('tusks'))
    for (const s of [-1, 1])
      g.at(move(s * r * 0.3, cy - r * 0.55, r * 0.8), () =>
        g.lathe(
          k.white,
          [
            [r * 0.08, 0],
            [0.001, r * 0.35],
          ],
          { segs: 5 },
        ),
      );
  if (t.includes('antennae'))
    for (const s of [-1, 1]) g.at(chain(move(s * r * 0.3, cy + r * 0.9, 0), rotZ(-s * 20)), () => g.cyl(k.skinDark, r * 0.05, 0, r * 0.9, 4));
  // Facial hair.
  if (species.hair && sp.facialHair !== 'none') {
    const m = sp.facialHair === 'stubble' ? k.skinDark : k.hair;
    if (sp.facialHair === 'moustache') g.box(m, -r * 0.32, cy - r * 0.36, r * 0.86, r * 0.32, cy - r * 0.24, r * 1.04);
    else
      g.box(m, -r * 0.62, cy - r * (sp.facialHair === 'beard' ? 1.05 : 0.7), r * 0.35, r * 0.62, cy - r * 0.3, r * (sp.facialHair === 'beard' ? 1.02 : 0.96));
  }
  // Hair.
  if (species.hair && sp.hair !== 'none' && !['helmet', 'hood', 'wizard', 'hardhat'].includes(sp.head)) {
    const h = k.hair;
    const cap = (rr: number, up: number, back: number) => g.at(chain(move(0, cy + r * up, -r * back), scale(0.95, 1.08, 1)), () => g.ball(h, r * rr, 0, 10, 8));
    switch (sp.hair) {
      case 'buzz':
        cap(1.02, 0.1, 0.12);
        break;
      case 'short':
      case 'messy':
        cap(1.07, 0.16, 0.14);
        if (sp.hair === 'messy')
          for (const [x, z] of [
            [-0.5, 0.3],
            [0.45, 0.2],
            [0, 0.5],
            [0.2, -0.4],
          ])
            g.at(move(x * r, cy + r * 0.95, z * r), () => g.ball(h, r * 0.28, 0, 6, 4));
        break;
      case 'long':
        cap(1.08, 0.16, 0.14);
        g.box(h, -r * 0.92, cy - r * 1.6, -r * 0.95, r * 0.92, cy + r * 0.4, -r * 0.1);
        break;
      case 'ponytail':
        cap(1.06, 0.16, 0.14);
        g.at(chain(move(0, cy + r * 0.3, -r * 1.0), rotX(25)), () =>
          g.lathe(
            h,
            [
              [r * 0.22, -r * 1.3],
              [r * 0.3, 0],
            ],
            { segs: 6 },
          ),
        );
        break;
      case 'bun':
        cap(1.06, 0.16, 0.14);
        g.at(move(0, cy + r * 0.85, -r * 0.6), () => g.ball(h, r * 0.4, 0, 8, 6));
        break;
      case 'mohawk':
        g.box(h, -r * 0.14, cy + r * 0.2, -r * 1.0, r * 0.14, cy + r * 1.45, r * 0.7);
        break;
      case 'afro':
        g.at(move(0, cy + r * 0.35, -r * 0.25), () => g.ball(h, r * 1.42, 0, 12, 8));
        break;
      case 'braids':
        cap(1.06, 0.16, 0.14);
        for (const s of [-1, 1]) g.at(move(s * r * 0.55, cy - r * 0.1, -r * 0.6), () => g.cyl(h, r * 0.14, -r * 1.7, 0, 5));
        break;
    }
  }
  // Headwear.
  const hm = k.head;
  switch (sp.head) {
    case 'cap':
      g.at(move(0, cy + r * 0.25, -r * 0.05), () =>
        g.lathe(
          hm,
          [
            [r * 1.04, 0],
            [r * 1.02, r * 0.45],
            [r * 0.6, r * 0.85],
            [0.001, r * 0.92],
          ],
          { segs: 10 },
        ),
      );
      g.box(hm, -r * 0.8, cy + r * 0.22, r * 0.6, r * 0.8, cy + r * 0.32, r * 1.55);
      break;
    case 'helmet':
      g.at(move(0, cy + r * 0.05, -r * 0.05), () =>
        g.lathe(
          hm,
          [
            [r * 1.22, 0],
            [r * 1.18, r * 0.5],
            [r * 0.85, r * 1.05],
            [0.001, r * 1.18],
          ],
          { segs: 10 },
        ),
      );
      break;
    case 'hardhat':
      g.at(move(0, cy + r * 0.3, 0), () =>
        g.lathe(
          hm,
          [
            [r * 1.35, 0],
            [r * 1.0, r * 0.08],
            [r * 0.95, r * 0.6],
            [0.001, r * 0.95],
          ],
          { segs: 10 },
        ),
      );
      break;
    case 'beret':
      g.at(chain(move(-r * 0.15, cy + r * 0.75, 0), rotZ(12), scale(1, 0.35, 1)), () => g.ball(hm, r * 1.05, 0, 10, 6));
      break;
    case 'hood':
      g.at(move(0, cy - r * 0.3, -r * 0.15), () =>
        g.lathe(
          hm,
          [
            [r * 1.2, -r * 0.9],
            [r * 1.25, r * 0.4],
            [r * 0.9, r * 1.2],
            [0.001, r * 1.4],
          ],
          { segs: 10 },
        ),
      );
      break;
    case 'gasmask':
      g.box(hm, -r * 0.75, cy - r * 0.75, r * 0.4, r * 0.75, cy + r * 0.45, r * 1.15);
      for (const s of [-1, 1]) g.box(k.flash, s * r * 0.36 - r * 0.2, cy + r * 0.0, r * 1.1, s * r * 0.36 + r * 0.2, cy + r * 0.3, r * 1.18);
      g.at(chain(move(0, cy - r * 0.6, r * 1.1), rotX(90)), () => g.cyl(hm, r * 0.3, 0, r * 0.35, 8));
      break;
    case 'surgical':
      g.box(hm, -r * 0.72, cy - r * 0.8, r * 0.55, r * 0.72, cy - r * 0.05, r * 1.06);
      g.at(move(0, cy + r * 0.35, -r * 0.1), () =>
        g.lathe(
          hm,
          [
            [r * 1.08, 0],
            [r * 0.95, r * 0.6],
            [0.001, r * 0.85],
          ],
          { segs: 10 },
        ),
      );
      break;
    case 'wizard':
      g.at(move(0, cy + r * 0.55, 0), () =>
        g.lathe(
          hm,
          [
            [r * 1.6, 0],
            [r * 1.0, r * 0.12],
            [0.001, r * 2.6],
          ],
          { segs: 10 },
        ),
      );
      break;
    case 'crown':
      g.at(move(0, cy + r * 0.7, 0), () =>
        g.lathe(
          hm,
          [
            [r * 0.82, 0],
            [r * 0.86, r * 0.45],
          ],
          { segs: 8 },
        ),
      );
      break;
  }
}

function biped(g: Geo, sp: CharacterSpec, species: Species, k: Kit, p: Pose): void {
  const d = dims(sp, species);
  const robot = species.id === 'robot';
  const bones = species.traits.includes('bones');
  const top = TOPS.find((x) => x.id === sp.top) ?? TOPS[0];
  const bottom = BOTTOMS.find((x) => x.id === sp.bottom) ?? BOTTOMS[0];
  const clothed = species.clothed;
  const topM = clothed && top.id !== 'none' ? k.top : k.skin;
  const legM = clothed && bottom.id !== 'none' ? k.bottom : k.skin;
  const shinM = clothed && bottom.id !== 'none' && !bottom.short ? k.bottom : k.skin;
  const sleeveM = clothed && top.id !== 'none' ? k.top : k.skin;
  const foreM = clothed && top.long ? k.top : k.skin;
  const floating = species.plan === 'floater';
  const ghost = species.id === 'ghost';

  // Legs.
  const leg = (side: 1 | -1, l: Limb) =>
    g.at(chain(move(side * -d.hipX, d.hipY, 0), rotZ(side * -l.out), rotX(-l.swing)), () => {
      limb(g, legM, d.legR, d.thigh, robot, d.legR * 0.85);
      if (robot) g.ball(k.skinDark, d.legR * 1.1, 0, 8, 6);
      g.at(chain(move(0, -d.thigh, 0), rotX(l.bend)), () => {
        limb(g, shinM, d.shinR, d.shin, robot, d.shinR * 0.8);
        // The foot, pointing forward.
        const fm = clothed && sp.shoes !== 'none' ? k.shoes : k.skin;
        const tall = sp.shoes === 'boots' && clothed ? d.footH * 2.2 : d.footH;
        g.box(fm, -d.footL * 0.32, -d.shin - d.footH, -d.footL * 0.28, d.footL * 0.32, -d.shin - d.footH + tall, d.footL * 0.72);
        if (bones) g.box(k.skin, -d.footL * 0.25, -d.shin - d.footH, -d.footL * 0.2, d.footL * 0.25, -d.shin, d.footL * 0.6);
      });
    });
  if (!floating) {
    leg(1, p.legs[0]);
    leg(-1, p.legs[1]);
  }

  // The hips and the lower half of long clothes.
  if (!floating) {
    if (bones) g.box(k.skin, -d.hips * 0.8, d.hipY - d.depth * 0.5, -d.depth * 0.6, d.hips * 0.8, d.hipY + d.depth * 0.7, d.depth * 0.6);
    else g.box(legM, -d.hips, d.hipY - 0.05 * d.H, -d.depth, d.hips, d.hipY + 0.06 * d.H, d.depth);
  }
  if (clothed && (top.coat || bottom.id === 'skirt' || floating)) {
    const len = floating ? d.hipY * 0.95 : top.id === 'robe' ? d.hipY * 0.85 : top.coat ? d.hipY * 0.55 : d.hipY * 0.3;
    const m = top.coat || floating ? k.top : k.bottom;
    g.at(move(0, d.hipY + 0.05 * d.H, 0), () =>
      g.lathe(
        m,
        [
          [(d.hips + d.depth) * (floating ? 0.4 : 0.75) * (ghost ? 0.4 : 1), -len],
          [(d.hips + d.depth) * 0.72, -len * 0.5],
          [d.hips * 1.05, 0],
        ],
        { segs: 10 },
      ),
    );
  }

  // The upper body: leaning and turning at the waist.
  g.at(chain(move(0, d.hipY, 0), rotX(p.lean), rotY(p.twist)), () => {
    const sy = d.shY - d.hipY;
    if (bones) {
      // A spine and ribs.
      g.box(k.skin, -d.armR * 0.6, 0, -d.depth * 0.5, d.armR * 0.6, sy, -d.depth * 0.3);
      for (let i = 0; i < 5; i++) {
        const y = sy * (0.4 + i * 0.12);
        g.box(k.skin, -d.shoulders * (0.6 + i * 0.06), y, -d.depth * 0.6, d.shoulders * (0.6 + i * 0.06), y + sy * 0.05, d.depth * 0.7);
      }
      g.box(k.skin, -d.shoulders, sy - 0.02 * d.H, -d.depth * 0.4, d.shoulders, sy + 0.01 * d.H, d.depth * 0.4);
    } else if (robot) {
      g.box(k.skin, -d.waist, 0.02 * d.H, -d.depth, d.waist, sy * 0.5, d.depth);
      g.box(k.skin, -d.shoulders, sy * 0.45, -d.depth * 1.25, d.shoulders, sy + 0.02 * d.H, d.depth * 1.25);
      g.box(k.eye, -d.shoulders * 0.25, sy * 0.65, d.depth * 1.25, d.shoulders * 0.25, sy * 0.8, d.depth * 1.32);
    } else {
      // Abdomen, then the chest widening to the shoulders.
      g.box(topM, -d.waist, 0.03 * d.H, -d.depth, d.waist, sy * 0.55, d.depth);
      g.lathe(
        topM,
        [
          [d.waist * 1.02, sy * 0.5],
          [d.shoulders * 0.98, sy * 0.88],
          [d.shoulders * 0.7, sy + 0.025 * d.H],
        ],
        { segs: 8, ...{} },
      );
      // The lathe is round: flatten it front to back to a chest.
      if (sp.build === 'heavy') g.at(move(0, sy * 0.3, d.depth * 0.5), () => g.ball(topM, d.waist * 0.85, 0, 10, 8));
      if (sp.presentation === 'feminine' && clothed)
        g.at(move(0, sy * 0.72, d.depth * 0.75), () => g.at(scale(1.6, 0.8, 0.7), () => g.ball(topM, d.depth * 0.6, 0, 8, 6)));
      if (species.traits.includes('ribs') || (species.id === 'zombie' && sp.damage >= 3))
        for (let i = 0; i < 3; i++)
          g.box(k.skinDark, -d.waist * 0.7, sy * (0.45 + i * 0.12), d.depth * 0.95, d.waist * 0.7, sy * (0.48 + i * 0.12), d.depth * 1.05);
      // Clothes' details.
      if (clothed && top.armour) g.box(k.topDark, -d.shoulders * 0.85, sy * 0.25, -d.depth * 1.3, d.shoulders * 0.85, sy * 0.92, d.depth * 1.3);
      if (clothed && top.id === 'labcoat') g.box(k.topDark, -0.004 * d.H, 0.03 * d.H, d.depth * 0.98, 0.004 * d.H, sy * 0.85, d.depth * 1.02);
      if (clothed && top.id === 'suit') g.box(k.white, -d.waist * 0.25, sy * 0.6, d.depth * 0.97, d.waist * 0.25, sy * 0.95, d.depth * 1.02);
      if (clothed && top.id === 'hazmat') g.box(k.topDark, -d.waist, sy * 0.48, -d.depth * 1.02, d.waist, sy * 0.52, d.depth * 1.02);
    }
    // Extras on the body.
    const ex = sp.extras;
    if (clothed || robot) {
      if (ex.includes('backpack')) g.box(k.gear, -d.shoulders * 0.75, sy * 0.35, -d.depth * 2.6, d.shoulders * 0.75, sy * 0.95, -d.depth * 0.95);
      if (ex.includes('belt')) g.box(k.leather, -d.waist * 1.06, 0.02 * d.H, -d.depth * 1.08, d.waist * 1.06, 0.05 * d.H, d.depth * 1.08);
      if (ex.includes('badge')) g.box(k.flash, d.shoulders * 0.35, sy * 0.72, d.depth * 1.0, d.shoulders * 0.6, sy * 0.8, d.depth * 1.12);
      if (ex.includes('tie')) g.box(k.blood, -0.01 * d.H, sy * 0.35, d.depth * 1.0, 0.01 * d.H, sy * 0.95, d.depth * 1.08);
      if (ex.includes('apron')) g.box(k.white, -d.waist * 0.9, -0.2 * d.H, d.depth * 1.0, d.waist * 0.9, sy * 0.6, d.depth * 1.08);
      if (ex.includes('bandolier'))
        g.at(chain(move(0, sy * 0.55, 0), rotZ(40)), () => g.box(k.leather, -0.012 * d.H, -sy * 0.6, -d.depth * 1.12, 0.012 * d.H, sy * 0.6, d.depth * 1.12));
      if (ex.includes('cape')) {
        const flap = 8 + 6 * Math.abs(p.legs[0].swing) * 0.1 + Math.max(0, p.lean) * 0.3;
        g.at(chain(move(0, sy, -d.depth * 1.1), rotX(flap)), () =>
          g.box(k.topDark, -d.shoulders * 0.95, -sy * 1.5, -0.008 * d.H, d.shoulders * 0.95, 0, 0.008 * d.H),
        );
      }
    }
    if (species.traits.includes('tail'))
      g.at(chain(move(0, -0.02 * d.H, -d.depth), rotX(60 + p.tail), rotY(p.tail)), () => limb(g, k.skin, d.legR * 0.55, 0.35 * d.H, false, 0.004 * d.H));

    // Arms.
    const arm = (side: 1 | -1, l: Limb, right: boolean) =>
      g.at(chain(move(side * -(d.shoulders + d.armR * 0.6), sy - d.armR, 0), rotZ(side * -l.out), rotX(-l.swing)), () => {
        if (ex.includes('shoulder-pads') || (robot && sp.build !== 'slim'))
          g.at(move(0, d.armR * 0.4, 0), () => g.ball(robot ? k.skinDark : k.topDark, d.armR * 1.8, 0, 8, 6));
        limb(g, sleeveM, d.armR * 1.05, d.ua, robot, d.armR * 0.9);
        g.at(chain(move(0, -d.ua, 0), rotX(-l.bend)), () => {
          limb(g, foreM, d.armR * 0.92, d.fa, robot, d.armR * 0.75);
          g.at(move(0, -d.fa, 0), () => {
            g.ball(robot ? k.skinDark : k.skin, d.handR * (species.traits.includes('claws') ? 1.3 : 1), -d.handR * 0.8, 8, 6);
            if (species.traits.includes('claws'))
              for (const s of [-1, 0, 1])
                g.at(chain(move(s * d.handR * 0.5, -d.handR * 1.6, d.handR * 0.3), rotX(-20)), () =>
                  g.lathe(
                    k.white,
                    [
                      [d.handR * 0.22, 0],
                      [0.001, -d.handR * 1.6],
                    ],
                    { segs: 4 },
                  ),
                );
            if (right && sp.held !== 'none') g.at(move(0, -d.handR, 0), () => held(g, k, sp.held, d.H, p.flash));
          });
        });
      });
    arm(1, p.arms[0], true);
    arm(-1, p.arms[1], false);

    // Neck and head.
    g.at(chain(move(0, d.neckY - d.hipY, 0), rotX(p.head), rotY(p.headTurn)), () => {
      if (!robot) g.cyl(bones ? k.skin : k.skin, d.armR * (bones ? 0.8 : 1.4), -0.03 * d.H, 0.03 * d.H, 6);
      g.at(move(0, 0.01 * d.H, 0), () => headParts(g, sp, species, k, d));
    });
  });
}

function quadruped(g: Geo, sp: CharacterSpec, species: Species, k: Kit, p: Pose): void {
  const H = 1.8 * sp.height;
  const rat = species.id === 'rat';
  const bear = species.id === 'bear';
  const len = H * (rat ? 1.6 : bear ? 1.1 : 1.2);
  const legLen = H * (rat ? 0.35 : 0.55);
  const bodyR = H * (rat ? 0.26 : bear ? 0.32 : 0.22);
  const by = legLen + bodyR * 0.6;
  // Body: a long blob along z.
  g.at(chain(move(0, by, 0), scale(1, 0.9, len / (bodyR * 2))), () => g.ball(k.skin, bodyR, 0, 10, 8));
  const leg = (x: number, z: number, l: Limb) =>
    g.at(chain(move(x, by, z), rotX(-l.swing)), () => {
      limb(g, k.skin, bodyR * 0.35, legLen * 0.55, false, bodyR * 0.28);
      g.at(chain(move(0, -legLen * 0.55, 0), rotX(z > 0 ? -l.bend : l.bend)), () => {
        limb(g, k.skinDark, bodyR * 0.26, legLen * 0.45, false, bodyR * 0.22);
        g.box(k.skinDark, -bodyR * 0.24, -legLen * 0.47, -bodyR * 0.1, bodyR * 0.24, -legLen * 0.4, bodyR * 0.45);
      });
    });
  const fx = bodyR * 0.55;
  const fz = len * 0.36;
  leg(-fx, fz, p.arms[0]);
  leg(fx, fz, p.arms[1]);
  leg(fx, -fz, p.legs[0]);
  leg(-fx, -fz, p.legs[1]);
  // Head on a neck, front.
  const hr = bodyR * (rat ? 0.6 : 0.72);
  g.at(chain(move(0, by + bodyR * 0.45, len * 0.48), rotX(p.head - 10)), () => {
    g.ball(k.skin, hr, hr * 0.2, 10, 8);
    // Snout with a jaw that opens.
    g.box(k.skin, -hr * 0.45, -hr * 0.1, hr * 0.5, hr * 0.45, hr * 0.4, hr * (rat ? 1.7 : 1.5));
    g.at(chain(move(0, -hr * 0.1, hr * 0.5), rotX(22 * p.jaw)), () => {
      g.box(k.skinDark, -hr * 0.4, -hr * 0.25, 0, hr * 0.4, 0, hr * (rat ? 1.1 : 0.95));
      if (p.jaw > 0.2) g.box(k.white, -hr * 0.35, 0, hr * 0.6, hr * 0.35, hr * 0.08, hr * 0.9);
    });
    g.box(k.mouth, -hr * 0.15, hr * 0.3, hr * 1.45, hr * 0.15, hr * 0.45, hr * (rat ? 1.75 : 1.55));
    for (const s of [-1, 1]) {
      g.box(k.eye, s * hr * 0.45 - hr * 0.13, hr * 0.42, hr * 0.62, s * hr * 0.45 + hr * 0.13, hr * 0.58, hr * 0.8);
      g.at(chain(move(s * hr * 0.55, hr * 0.85, -hr * 0.1), rotZ(-s * 15)), () =>
        g.lathe(
          k.skin,
          [
            [hr * (rat ? 0.4 : 0.3), 0],
            [0.001, hr * (rat ? 0.4 : 0.75)],
          ],
          { segs: 5 },
        ),
      );
    }
  });
  // Tail.
  g.at(chain(move(0, by + bodyR * 0.3, -len * 0.48), rotY(p.tail), rotX(rat ? 100 : 140)), () =>
    limb(g, k.skin, bodyR * (rat ? 0.16 : 0.2), H * (rat ? 0.9 : 0.4), false, bodyR * 0.04),
  );
}

function spider(g: Geo, sp: CharacterSpec, k: Kit, p: Pose): void {
  const H = 1.8 * sp.height;
  const r = H * 0.22;
  const by = H * 0.35;
  g.at(chain(move(0, by, -r * 0.95), scale(1, 0.8, 1.15)), () => g.ball(k.skin, r * 0.95, 0, 12, 8));
  g.at(move(0, by - r * 0.05, r * 0.35), () => g.ball(k.skinDark, r * 0.62, 0, 10, 8));
  // Eyes in a cluster and fangs.
  for (const [x, y, s] of [
    [-0.28, 0.25, 0.14],
    [0.28, 0.25, 0.14],
    [-0.12, 0.38, 0.1],
    [0.12, 0.38, 0.1],
  ] as const)
    g.box(k.eye, x * r - s * r, by + y * r - s * r, r * 1.02, x * r + s * r, by + y * r + s * r, r * 1.16);
  for (const s of [-1, 1])
    g.at(chain(move(s * r * 0.2, by - r * 0.4, r * 1.0), rotX(30 - 40 * p.jaw)), () =>
      g.lathe(
        k.white,
        [
          [r * 0.08, 0],
          [0.001, -r * 0.45],
        ],
        { segs: 4 },
      ),
    );
  // Eight legs: each a raised upper part and a lower part down to the ground.
  for (let i = 0; i < 4; i++)
    for (const s of [-1, 1] as const) {
      const front = i === 0;
      const phase = (i + (s > 0 ? 0 : 1)) % 2 === 0 ? 0 : 0.5;
      const lift = p.spin ? Math.max(0, S(TAU * (p.gait * 2 + phase))) * 25 : 0;
      const sweep = p.spin ? 14 * S(TAU * (p.gait * 2 + phase) + 1.5) : 0;
      const yaw = -50 + i * 32 + sweep;
      const raise = front ? p.arms[0].swing : 0;
      g.at(chain(move(s * r * 0.5, by, r * 0.35 - i * r * 0.22), rotY(s > 0 ? -yaw : yaw + 180), rotZ(-(35 + lift + raise) + 70 * p.curl)), () => {
        g.at(rotZ(-90), () => limb(g, k.skin, r * 0.12, r * 2.0, false, r * 0.09));
        g.at(chain(move(-r * 2.0, 0, 0), rotZ(110 - 60 * p.curl)), () => g.at(rotZ(-90), () => limb(g, k.skinDark, r * 0.09, H * 0.5, false, r * 0.04)));
      });
    }
}

function drone(g: Geo, sp: CharacterSpec, k: Kit, p: Pose): void {
  const H = 1.8 * sp.height;
  const by = H * 0.9;
  g.at(move(0, by, 0), () => {
    g.at(scale(1, 0.55, 1), () => g.ball(k.skin, H * 0.27, 0, 12, 8));
    g.at(chain(move(0, 0, H * 0.24), rotX(90)), () => g.cyl(k.eye, H * 0.08, 0, H * 0.05, 10));
    g.box(k.skinDark, -H * 0.04, -H * 0.2, -H * 0.04, H * 0.04, -H * 0.08, H * 0.04);
    if (p.flash) g.at(move(0, -H * 0.22, H * 0.05), () => g.ball(k.flash, H * 0.05, 0, 8, 6));
    for (const [x, z] of [
      [1, 1],
      [-1, 1],
      [1, -1],
      [-1, -1],
    ]) {
      g.box(k.skinDark, Math.min(0, x * H * 0.42), -H * 0.015, Math.min(0, z * H * 0.42), Math.max(0, x * H * 0.42), H * 0.015, Math.max(0, z * H * 0.42));
      g.at(chain(move(x * H * 0.42, H * 0.04, z * H * 0.42), rotY(p.spin * 720 + x * 30)), () =>
        g.box(k.metal, -H * 0.18, 0, -H * 0.025, H * 0.18, H * 0.012, H * 0.025),
      );
    }
  });
}

/** The figure in one pose, standing at the origin. */
function build(sp: CharacterSpec, k: Kit, p: Pose, c: Ctx): Geo {
  const g = new Geo();
  const H = 1.8 * sp.height;
  g.at(chain(move(p.side * H, p.bob * H, p.shift * H), rotX(p.pitch), rotZ(p.roll), scale(p.size)), () => {
    if (c.species.plan === 'quadruped') quadruped(g, sp, c.species, k, p);
    else if (c.species.plan === 'spider') spider(g, sp, k, p);
    else if (c.species.id === 'drone') drone(g, sp, k, p);
    else biped(g, sp, c.species, k, p);
  });
  return g;
}

// ---------------------------------------------------------------- frames and the sheet

export interface CharacterAnimation {
  id: string;
  /** Its name in the game's sheet (hurt is "pain"; a gun's firing is "attack" when there is one). */
  game: string;
  frames: number;
  fps: number;
  loop: boolean;
}

/** The animations a spec gets, in order, with their names in the game. */
export function animationsOf(sp: CharacterSpec): CharacterAnimation[] {
  const ranged = !!HELD.find((h) => h.id === sp.held)?.ranged || speciesOf(sp).id === 'drone';
  const has = new Set(sp.animations);
  const out: CharacterAnimation[] = [];
  for (const a of ANIMATIONS) {
    if (!has.has(a.id)) continue;
    let game = a.id;
    if (a.id === 'hurt') game = 'pain';
    else if (a.id === 'shoot' && (ranged || !has.has('attack'))) game = 'attack';
    else if (a.id === 'attack' && has.has('shoot') && ranged) game = 'melee';
    out.push({ id: a.id, game, frames: a.frames, fps: a.fps, loop: a.loop });
  }
  return out;
}

/** The game's views drawn for a number of directions: their direction numbers and camera turn. */
export function viewsOf(directions: 1 | 4 | 8): { direction: number; angle: number; name: string }[] {
  if (directions === 1) return [{ direction: 0, angle: 0, name: 'front' }];
  if (directions === 4)
    return [
      { direction: 0, angle: 0, name: 'front' },
      { direction: 1, angle: 90, name: 'side' },
      { direction: 2, angle: 180, name: 'back' },
    ];
  return ['front', 'front-side', 'side', 'back-side', 'back'].map((name, i) => ({ direction: i, angle: i * 45, name }));
}

const LIGHT: RenderLight = {
  dir: [-0.45, 0.7, 0.55],
  ambient: 0.52,
  intensity: 0.62,
};
// Eye level, as the game sees enemies: with the camera tipped down, the feet stand a few pixels above the bottom row
// (the framing keeps the whole footprint circle in view), and the game's billboards would float.
const PITCH = 0;

function ctxOf(sp: CharacterSpec): Ctx {
  const species = speciesOf(sp);
  const h = HELD.find((x) => x.id === sp.held);
  return {
    sp,
    species,
    grip: !h || h.id === 'none' ? 'none' : h.two ? 'two' : 'one',
    ranged: !!h?.ranged,
    zombie: species.id === 'zombie' || (species.id === 'mutant' && sp.held === 'none'),
  };
}

function poseOf(c: Ctx, anim: string, t: number): Pose {
  if (c.species.plan === 'quadruped') return quadPose(anim, t);
  if (c.species.plan === 'spider') return spiderPose(anim, t);
  if (c.species.plan === 'floater') return floatPose(anim, t, c);
  return bipedPose(anim, t, c);
}

const tOf = (a: CharacterAnimation, i: number) => (a.loop ? i / a.frames : a.frames > 1 ? i / (a.frames - 1) : 0);

/**
 * The box every frame is framed by: round the figure in every animation the drawer can make for this body (not only
 * those chosen), so adding or drawing again one animation later keeps the same scale as the frames already made.
 */
export function framingOf(sp: CharacterSpec): { min: V3; max: V3 } {
  const c = ctxOf(sp);
  const k = kitFor(sp);
  let r = 0.05;
  let top = 0.1;
  for (const a of ANIMATIONS)
    for (let i = 0; i < 5; i++) {
      const g = build(sp, k, poseOf(c, a.id, i / 4), c);
      const m = g.toModel(g.materials());
      for (const mesh of m.meshes) {
        const ps = mesh.positions;
        for (let j = 0; j < ps.length; j += 3) {
          r = Math.max(r, Math.hypot(ps[j], ps[j + 2]));
          top = Math.max(top, ps[j + 1]);
        }
      }
    }
  // The renderer frames the circle round the box's footprint: a box of half-size r/√2 has exactly radius r.
  const a = (r * 1.02) / Math.SQRT2;
  return { min: [-a, 0, -a], max: [a, top * 1.02, a] };
}

export interface CharacterArt {
  image: RGBAImage;
  sheet: SpriteSheet;
  /** Frames by animation id, then view, in order (for previews and tests). */
  frames: Record<string, Record<string, RGBAImage[]>>;
  warnings: string[];
  notes: string[];
}

export interface DrawOptions {
  /** Only these animations (ids) drawn again; the others copied from `keep`. */
  only?: readonly string[];
  /** Only these views ('front', 'side'…) drawn again; the others copied from `keep`. */
  views?: readonly string[];
  /** Draw only what `keep` does not have yet (new directions or animations). */
  missingOnly?: boolean;
  /** The sheet made before (its frames are kept where not drawn again). */
  keep?: { image: RGBAImage; meta: SpriteSheet };
}

/** Draw a character: every chosen animation from every view the game shows, as one sheet in the game's format. */
export function drawCharacter(sp: CharacterSpec, opts: DrawOptions = {}): CharacterArt {
  const c = ctxOf(sp);
  const k = kitFor(sp);
  const anims = animationsOf(sp);
  const views = viewsOf(sp.directions);
  const box = framingOf(sp);
  const size = sp.size;
  const textures = new Map<string, RGBAImage>();
  const texOf = (m: Mat): RGBAImage => {
    let t = textures.get(m.id);
    if (!t)
      textures.set(
        m.id,
        (t = makeTexture(m, {
          seed: sp.seed,
          pxPerUnit: size / 1.4,
          condition: 'new',
          overlays: [],
          t: 0,
        }) as unknown as RGBAImage),
      );
    return t;
  };
  const old = opts.keep ? sheetToFrames(opts.keep.image, opts.keep.meta.frameW, opts.keep.meta.frameH) : [];
  const keptOf = (name: string): RGBAImage[] | null => {
    if (!opts.keep || opts.keep.meta.frameW !== size || opts.keep.meta.frameH !== size) return null;
    const a = opts.keep.meta.animations.find((x) => x.name === name);
    return a ? a.frames.map((n) => old[n]).filter(Boolean) : null;
  };
  const out: DirectionFrame[] = [];
  const frames: CharacterArt['frames'] = {};
  let drawn = 0;
  let kept = 0;
  for (const a of anims) {
    frames[a.id] = {};
    for (const v of views) {
      const name = v.name === 'front' ? a.game : `${a.game}-${v.name}`;
      const keep = keptOf(name);
      const redraw = !(keep && keep.length) || ((!opts.only || opts.only.includes(a.id)) && (!opts.views || opts.views.includes(v.name)) && !opts.missingOnly);
      const list: RGBAImage[] = [];
      if (!redraw && keep) {
        list.push(...keep);
        kept += keep.length;
      } else
        for (let i = 0; i < a.frames; i++) {
          const g = build(sp, k, poseOf(c, a.id, tOf(a, i)), c);
          const mats = g.materials();
          const img = renderModel(g.toModel(mats), mats.map(texOf) as never, {
            width: size,
            height: size,
            yaw: v.angle,
            pitch: PITCH,
            fit: box,
            groundAlign: true,
            margin: 1,
            supersample: 2,
            crisp: true,
            light: LIGHT,
            outline: sp.outline ? { color: '#141210', width: 1 } : null,
          }) as unknown as RGBAImage;
          list.push(img);
          drawn++;
        }
      frames[a.id][v.name] = list;
      list.forEach((image, i) =>
        out.push({
          direction: v.direction,
          angle: v.angle,
          animation: a.id,
          anim: null,
          frame: i,
          time: i / a.fps,
          image: image as never,
        }),
      );
    }
  }
  const names = Object.fromEntries(anims.map((a) => [a.id, a.game]));
  const total = out.length;
  const cols = Math.max(8, Math.min(16, Math.ceil(Math.sqrt(total))));
  const { image, sheet, warnings } = toGameSheet(out, {
    names,
    cols,
    fps: Object.fromEntries(anims.map((a) => [a.game, a.fps])),
    loop: Object.fromEntries(anims.map((a) => [a.game, a.loop])),
  });
  // Timing the creator gave animations that were kept, kept.
  if (opts.keep)
    for (const s of sheet.animations) {
      const was = opts.keep.meta.animations.find((x) => x.name === s.name);
      const base = anims.find((a) => s.name === a.game || s.name.startsWith(`${a.game}-`));
      if (was && base && opts.only && !opts.only.includes(base.id)) ((s.fps = was.fps), (s.loop = was.loop));
    }
  const notes = [
    `${anims.length} animation${anims.length === 1 ? '' : 's'} × ${views.length} view${views.length === 1 ? '' : 's'} (${views.map((v) => v.name).join(', ')}${sp.directions === 8 ? '; the game mirrors these for the other side' : sp.directions === 4 ? '; the game mirrors the side for the other one' : ''}), ${size} × ${size} pixels a frame: ${drawn} frame${drawn === 1 ? '' : 's'} drawn${kept ? `, ${kept} kept as they were` : ''}, built from 3D parts by the built-in renderer (no image service).`,
  ];
  return {
    image: image as unknown as RGBAImage,
    sheet,
    frames,
    warnings,
    notes,
  };
}

/** The game's limits for one sheet, checked before drawing: what to change, in plain words ('' when it fits). */
export function sheetProblem(sp: CharacterSpec): string {
  const anims = animationsOf(sp);
  const views = viewsOf(sp.directions).length;
  const sheets = anims.length * views;
  const frames = anims.reduce((n, a) => n + a.frames, 0) * views;
  if (!anims.length) return 'Choose at least one animation.';
  if (sheets > 40)
    return `${anims.length} animations × ${views} views make ${sheets} animations in one sheet; the game takes up to 40. Choose fewer animations, or 4 directions (3 views).`;
  if (frames > 256) return `${frames} frames in one sheet; the game takes up to 256. Choose fewer animations, or 4 directions.`;
  const cols = Math.max(8, Math.min(16, Math.ceil(Math.sqrt(frames))));
  if (Math.ceil(frames / cols) * sp.size > 4096) return `The sheet would be more than 4096 pixels tall; choose a smaller frame size.`;
  return '';
}

/** One frame (for previews): an animation's frame from one view. */
export function characterFrame(sp: CharacterSpec, anim: string, view: string, frame = 0): RGBAImage {
  const a = animationsOf({ ...sp, animations: [anim] })[0] ?? {
    id: anim,
    game: anim,
    frames: 1,
    fps: 8,
    loop: true,
  };
  const one = drawCharacter({ ...sp, animations: [a.id] });
  return one.frames[a.id]?.[view]?.[Math.min(frame, a.frames - 1)] ?? one.frames[a.id]?.front?.[0];
}

/**
 * Drawn again with changed settings, hand edits kept: every pixel of `current` that is still exactly as `before`
 * drew it takes the new drawing; pixels the creator painted stay theirs. All three the same size.
 */
export function redrawKeepingEdits(current: RGBAImage, before: RGBAImage, after: RGBAImage): { image: RGBAImage; edited: number } {
  const out = {
    width: current.width,
    height: current.height,
    data: new Uint8ClampedArray(current.data),
  };
  let edited = 0;
  if (before.width !== current.width || after.width !== current.width || before.height !== current.height || after.height !== current.height)
    return { image: out, edited: -1 };
  const a = current.data;
  const b = before.data;
  for (let i = 0; i < a.length; i += 4) {
    if (a[i] === b[i] && a[i + 1] === b[i + 1] && a[i + 2] === b[i + 2] && a[i + 3] === b[i + 3]) out.data.set(after.data.subarray(i, i + 4), i);
    else edited++;
  }
  return { image: out, edited };
}

export { mix as mixColour, hexOf };
