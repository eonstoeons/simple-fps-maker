/**
 * Pickup families of the prop generator: medkits, armour, ammunition, keys, keycards, treasure, quest artifacts,
 * mission intel, batteries, tools, drinks and food, weapons lying on the floor, and backpacks. Sizes are in metres
 * (the renderer frames each prop to fill its sprite, so only proportions matter).
 */
import type { RGB } from './font';
import { chain, move, rotX, rotY, rotZ, scale, type V3 } from './prop-geo';
import { C, decal, glass, glow, painted, plastic, steel, type Ctx, type Family } from './prop-kit';
import { batteryFace, cardFace, crossFace, keysFace, labelFace, paperFace, runesFace, screenFace } from './prop-paint';
import { bar, hinge, rod, torus } from './prop-parts';
import { mat, mixRGB, shadeOf, type Mat } from './prop-tex';

export const ease = (t: number): number => t * t * (3 - 2 * t);
export const ck = (c: RGB): string => c.map((v) => Math.round(v)).join('-');
const reddish = (c: RGB) => c[0] > 140 && c[1] < 110 && c[2] < 110;
const pick = <T>(list: readonly T[], v: number): T => list[((v % list.length) + list.length) % list.length];

/** Metal recoloured (gold, brass, coloured keys): metal-plate detail kept faint. */
export const metal = (c: RGB, repeat = 0.3): Mat => mat(`metal-${ck(c)}-${repeat}`, { base: 'metal-plate', color: c, contrast: 0.55, repeat });
/** Fabric (bags, vests, mattresses). */
export const cloth = (c: RGB, repeat = 0.3): Mat => mat(`cloth-${ck(c)}-${repeat}`, { base: 'fabric', color: c, keep: 0.05, contrast: 0.8, repeat });
const gunMetal = (c: Ctx) => steel(c.st, 0.3, [62, 64, 70]);
const DARK = plastic([34, 34, 36]);

/** A glowing ball tinted brightest where it faces the viewer. */
export function glowBall(c: Ctx, col: RGB, r: number, at: V3, k = 1): void {
  const old = c.g.tint;
  c.g.tint = (_p, n) => {
    const f = Math.max(0, n[0] * c.view[0] + n[1] * c.view[1] + n[2] * c.view[2]);
    const m = mixRGB(shadeOf(col, 0.55), mixRGB(col, [255, 255, 255], 0.55), f * f);
    return [(m[0] / 255) * k, (m[1] / 255) * k, (m[2] / 255) * k, 1];
  };
  c.g.at(move(at[0], at[1], at[2]), () => c.g.ball(glow([255, 255, 255], 1, undefined, undefined, 'ball'), r, 0, 12, 8));
  c.g.tint = old;
}

// ---------------------------------------------------------------- medkits

const medkit: Family = {
  kinds: ['kit', 'case', 'stim', 'bag'],
  pick: [
    [/\b(stim\w*|syringe|injector|hypo)\b/, 'stim'],
    [/\b(bag|satchel|duffel)\b/, 'bag'],
    [/\b(wall|case)\b/, 'case'],
  ],
  pickup: true,
  anims: ['open'],
  build(c) {
    const { g, st } = c;
    const body: RGB = st.color ?? (st.theme === 'military' ? C.olive : st.theme === 'scifi' ? [205, 214, 224] : C.white);
    const crossC: RGB = reddish(body) ? C.white : st.theme === 'scifi' ? [40, 190, 90] : C.red;
    const ring: RGB | null = st.theme === 'military' ? C.white : null;
    const shell = plastic(body, 0.05);
    const open = st.broken && !c.anim ? -22 : -108 * ease(c.t);
    const lining = plastic([70, 70, 74]);
    const inside = decal(
      'med-inside',
      (p, w, h, rng) => {
        for (let k = 0; k < 5; k++) p.rect(rng.int(1, w - 6), rng.int(1, h - 5), rng.int(3, 6), rng.int(2, 4), pick<RGB>([[230, 230, 230], [200, 60, 50], [90, 140, 210]], k));
      },
      [0.6, 0.4],
      undefined,
      [60, 60, 64],
    );
    if (c.kind === 'kit') {
      const W = 0.6;
      const H0 = 0.15;
      const H1 = 0.09;
      const D = 0.4;
      g.box(shell, -W / 2, 0, -D / 2, W / 2, H0, D / 2, { pz: decal(`med-front-${ck(body)}`, crossFace(crossC, null, ring), [W, H0], undefined, body), py: inside });
      g.box(DARK, -W / 2 - 0.004, H0 - 0.008, -D / 2 - 0.004, W / 2 + 0.004, H0, D / 2 + 0.004, { py: null });
      hinge(g, [0, H0, -D / 2], 'x', open, () => {
        g.box(shell, -W / 2, H0, -D / 2, W / 2, H0 + H1, D / 2, { py: decal(`med-top-${ck(body)}`, crossFace(crossC, null, ring), [W, D], undefined, body), ny: lining });
        for (const x of [-0.09, 0.09]) g.block(DARK, x, H0 + H1, 0, 0.025, 0.035, 0.03);
        g.box(DARK, -0.11, H0 + H1 + 0.03, -0.018, 0.11, H0 + H1 + 0.052, 0.018);
      });
      for (const x of [-0.19, 0.19]) g.block(steel(st, 0.2), x, H0 - 0.045, D / 2 + 0.006, 0.045, 0.075, 0.014);
    } else if (c.kind === 'case') {
      const W = 0.48;
      const H = 0.42;
      const D = 0.16;
      g.box(shell, -W / 2, 0, -D / 2, W / 2, H, D / 2 - 0.025, { pz: inside });
      hinge(g, [-W / 2, 0, D / 2 - 0.025], 'y', open, () => {
        g.box(shell, -W / 2, 0.006, D / 2 - 0.025, W / 2, H - 0.006, D / 2, { pz: decal(`case-front-${ck(body)}`, crossFace(crossC, null, ring), [W, H], undefined, body), nz: lining });
        g.block(DARK, W / 2 - 0.05, H / 2 - 0.05, D / 2, 0.025, 0.1, 0.02);
      });
      g.box(DARK, -0.1, H, -0.02, 0.1, H + 0.03, 0.02);
    } else if (c.kind === 'stim') {
      // A small case with a syringe lying on it.
      const W = 0.3;
      const H = 0.09;
      const D = 0.18;
      g.box(shell, -W / 2, 0, -D / 2, W / 2, H, D / 2, {
        py: decal(`stim-top-${ck(body)}`, crossFace(crossC, null, ring), [W, D], undefined, body),
        pz: decal(`stim-front-${ck(body)}`, crossFace(crossC, null, ring), [W, H], undefined, body),
      });
      g.at(chain(move(0, H + 0.028, 0.01), rotY(-18), rotZ(90)), () => {
        g.cyl(glass([200, 230, 255], 0.55), 0.026, -0.11, 0.09, 10);
        g.cyl(glow(st.color && !reddish(st.color) ? st.color : [230, 40, 40], 0.85), 0.02, -0.1, 0.03, 8);
        g.cyl(plastic([230, 230, 230]), 0.006, 0.09, 0.15, 6);
        g.cyl(plastic([230, 230, 230]), 0.024, 0.15, 0.16, 8);
        g.block(plastic([220, 220, 220]), 0, 0.085, 0, 0.09, 0.01, 0.02);
        g.cyl(steel(st, 0.2), 0.01, -0.13, -0.11, 6);
        g.cyl(steel(st, 0.2), 0.003, -0.2, -0.13, 4);
      });
    } else {
      const bagC: RGB = st.color ?? (st.theme === 'military' ? C.olive : [180, 40, 36]);
      const cross2: RGB = reddish(bagC) ? C.white : C.red;
      const m = cloth(bagC, 0.25);
      const prof: [number, number][] = [
        [0, -0.3],
        [0.1, -0.29],
        [0.15, -0.25],
        [0.16, -0.2],
        [0.16, 0.2],
        [0.15, 0.25],
        [0.1, 0.29],
        [0, 0.3],
      ];
      g.at(chain(move(0, 0.148, 0), scale(1, 0.92, 1), rotZ(90)), () => g.lathe(m, prof, { segs: 12, smoothProfile: true }));
      g.box(plastic(C.white), -0.1, 0.07, 0.15, 0.1, 0.23, 0.165, { pz: decal(`bag-cross-${ck(cross2)}`, crossFace(cross2), [0.2, 0.16], undefined, C.white) });
      for (const z of [-0.04, 0.04]) g.at(chain(move(0, 0.29, z), rotX(90)), () => torus(g, DARK, 0.06, 0.012, 8, 5, 180, 270));
      g.box(DARK, -0.25, 0.288, -0.01, 0.25, 0.3, 0.01);
    }
  },
};

// ---------------------------------------------------------------- armour

const VEST: [number, number][] = [
  [-0.24, 0],
  [0.24, 0],
  [0.25, 0.34],
  [0.2, 0.42],
  [0.18, 0.6],
  [0.09, 0.6],
  [0.07, 0.5],
  [0, 0.46],
  [-0.07, 0.5],
  [-0.09, 0.6],
  [-0.18, 0.6],
  [-0.2, 0.42],
  [-0.25, 0.34],
];
const PLATE: [number, number][] = [
  [-0.17, 0.1],
  [0.17, 0.1],
  [0.17, 0.37],
  [0.11, 0.43],
  [-0.11, 0.43],
  [-0.17, 0.37],
];

const armor: Family = {
  kinds: ['vest', 'heavy', 'helmet'],
  pick: [
    [/\bhelmet\b/, 'helmet'],
    [/\b(heavy|mega|power|plated)\b/, 'heavy'],
  ],
  pickup: true,
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? (st.theme === 'military' ? (st.v % 2 ? C.tan : C.olive) : c.kind === 'heavy' ? [50, 86, 190] : st.theme === 'scifi' ? [180, 190, 205] : [62, 140, 60]);
    const fab = cloth(col, 0.3);
    const plate = painted(shadeOf(col, 1.12), st, 0.4);
    const strap = plastic([40, 40, 40]);
    if (c.kind === 'helmet') {
      const prof: [number, number][] = [[0.17, 0]];
      for (let i = 0; i <= 6; i++) prof.push([0.17 * Math.cos((i / 6) * (Math.PI / 2)), 0.03 + 0.17 * Math.sin((i / 6) * (Math.PI / 2))]);
      g.at(scale(1, 1, 1.15), () => {
        g.lathe(plate, prof, { segs: 14, smoothProfile: true, bottom: null });
        g.lathe(plate, [
          [0.168, 0],
          [0.2, 0.0],
          [0.2, 0.014],
          [0.168, 0.02],
        ], { segs: 14 });
        if (st.theme === 'scifi' || st.glow) g.lathe(glow(C.cyan, 1), [[0.174, 0.07], [0.174, 0.11]], { segs: 10, arc: 120, start: 120, top: null, bottom: null });
        else g.lathe(strap, [[0.173, 0.07], [0.173, 0.09]], { segs: 14, top: null, bottom: null });
      });
      return;
    }
    g.extrude(fab, VEST, -0.1, 0.1);
    g.extrude(plate, PLATE, 0.1, 0.125);
    g.box(strap, -0.252, 0, -0.105, 0.252, 0.045, 0.108);
    for (const x of [-0.13, 0, 0.13]) {
      g.block(cloth(shadeOf(col, 0.82), 0.3), x, 0.05, 0.125, 0.1, 0.1, 0.04);
      g.block(strap, x, 0.135, 0.146, 0.1, 0.02, 0.006);
    }
    if (c.kind === 'heavy') {
      for (const sx of [-1, 1]) g.at(chain(move(sx * 0.2, 0.55, 0), rotZ(sx * -28)), () => g.block(plate, 0, -0.03, 0, 0.15, 0.07, 0.24));
      g.block(plate, 0, 0.44, 0.1, 0.16, 0.05, 0.04);
    }
  },
};

// ---------------------------------------------------------------- ammunition

function bullet(c: Ctx, x: number, z: number, h = 0.16, r = 0.022, lying = 0): void {
  const brass = metal(C.brass, 0.2);
  const tip = metal(C.copper, 0.2);
  c.g.at(chain(move(x, lying ? r : 0, z), rotZ(lying)), () => {
    c.g.lathe(brass, [[r * 0.9, 0], [r, 0.01], [r, h * 0.62]], { segs: 10 });
    c.g.lathe(tip, [[r * 0.92, h * 0.62], [r * 0.85, h * 0.75], [r * 0.5, h * 0.92], [0, h]], { segs: 10, smoothProfile: true });
  });
}

function shell(c: Ctx, x: number, z: number, col: RGB, lying = 0, yaw = 0): void {
  c.g.at(chain(move(x, lying ? 0.03 : 0, z), rotY(yaw), rotZ(lying)), () => {
    c.g.cyl(metal(C.brass, 0.2), 0.031, 0, 0.03, 10);
    c.g.cyl(plastic(col), 0.029, 0.03, 0.13, 10, { top: plastic(shadeOf(col, 0.7)) });
  });
}

const ammo: Family = {
  kinds: ['can', 'box', 'cells', 'bullets', 'shells', 'rockets'],
  pick: [
    [/\b(rockets?|missiles?|grenades?)\b/, 'rockets'],
    [/\b(cells?|energy|plasma|charge)\b/, 'cells'],
    [/\bshells?\b/, 'shells'],
    [/\b(bullets?|rounds|cartridges?|clip)\b/, 'bullets'],
    [/\bcan\b/, 'can'],
  ],
  pickup: true,
  anims: ['open'],
  build(c) {
    const { g, st } = c;
    const k = c.kind;
    if (k === 'can') {
      const col: RGB = st.color ?? (st.theme === 'scifi' ? [120, 130, 140] : C.olive);
      const body = painted(col, st, 0.4);
      const W = 0.44;
      const H = 0.25;
      const D = 0.19;
      g.box(body, -W / 2, 0, -D / 2, W / 2, H, D / 2, { pz: decal(`ammo-label-${ck(col)}`, labelFace(col, [226, 200, 60], 'AMMO'), [W, H], 'metal-plate', col), py: plastic([30, 30, 26]) });
      hinge(g, [0, H, -D / 2 - 0.005], 'x', -110 * ease(c.t), () => {
        g.box(body, -W / 2 - 0.006, H, -D / 2 - 0.006, W / 2 + 0.006, H + 0.055, D / 2 + 0.006);
        bar(g, steel(st, 0.2), [-0.09, H + 0.062, 0], [0.09, H + 0.062, 0], 0.022, 0.03);
        for (const x of [-0.1, 0.1]) g.block(steel(st, 0.2), x, H + 0.05, 0, 0.02, 0.02, 0.04);
      });
      g.block(steel(st, 0.2), W / 2 + 0.008, H - 0.07, 0, 0.016, 0.1, 0.07);
      if (c.t > 0.3) for (let i = 0; i < 4; i++) bullet(c, -0.15 + i * 0.1, 0, 0.14 + H - 0.14, 0.02);
    } else if (k === 'box') {
      const col: RGB = st.color ?? (st.wood ? C.wood : [150, 40, 30]);
      const box = st.wood ? mat('ammo-crate', { base: 'wood-planks', repeat: 0.4 }) : painted(col, st, 0.4);
      const W = 0.42;
      const H = 0.17;
      const D = 0.28;
      const t = 0.015;
      g.box(box, -W / 2, 0, -D / 2, W / 2, H, -D / 2 + t);
      g.box(box, -W / 2, 0, D / 2 - t, W / 2, H, D / 2, { pz: decal(`shellbox-${ck(col)}`, labelFace(col, [232, 222, 200], 'SHELLS'), [W, H], undefined, col) });
      g.box(box, -W / 2, 0, -D / 2, -W / 2 + t, H, D / 2);
      g.box(box, W / 2 - t, 0, -D / 2, W / 2, H, D / 2);
      g.box(plastic([40, 30, 24]), -W / 2 + t, 0, -D / 2 + t, W / 2 - t, 0.11, D / 2 - t);
      for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) shell(c, -0.16 + i * 0.08, -0.08 + j * 0.08, [190, 36, 30]);
    } else if (k === 'cells') {
      const col: RGB = st.color ?? (st.theme === 'toxic' ? C.toxic : [80, 200, 255]);
      const body = painted([70, 74, 80], st, 0.4);
      const W = 0.32;
      const H = 0.22;
      const D = 0.16;
      g.box(body, -W / 2, 0, -D / 2, W / 2, H, D / 2);
      g.box(glow(col, 0.6 + 0.6 * c.light), -W / 2 + 0.05, 0.05, D / 2, W / 2 - 0.05, H - 0.06, D / 2 + 0.008);
      for (const x of [-W / 2 + 0.045, W / 2 - 0.045]) g.block(steel(st, 0.2), x, 0.04, D / 2, 0.02, H - 0.08, 0.016);
      for (const x of [-0.08, 0.08]) g.at(move(x, H, 0), () => g.cyl(x < 0 ? plastic([200, 40, 30]) : plastic([30, 30, 30]), 0.022, 0, 0.03, 8));
      bar(g, plastic([40, 40, 40]), [-0.03, H + 0.04, 0], [0.03, H + 0.04, 0], 0.02);
    } else if (k === 'bullets') {
      g.box(steel(st, 0.2), -0.17, 0, -0.025, 0.17, 0.035, 0.025);
      for (let i = 0; i < 5; i++) bullet(c, -0.14 + i * 0.07, 0, 0.2, 0.026);
      bullet(c, 0.05, 0.09, 0.2, 0.026, Math.PI / 2 - 0.25);
      g.at(chain(move(-0.12, 0, 0.1), rotY(30)), () => bullet(c, 0, 0, 0.2, 0.026, -Math.PI / 2));
    } else if (k === 'shells') {
      const col: RGB = st.color ?? (st.v % 2 ? [40, 110, 50] : [190, 36, 30]);
      shell(c, -0.05, -0.03, col);
      shell(c, 0.03, -0.05, col);
      shell(c, -0.01, 0.04, col);
      g.at(rotY(-20), () => shell(c, 0.13, 0.03, col, -Math.PI / 2));
      g.at(rotY(35), () => shell(c, -0.12, 0.08, col, Math.PI / 2));
    } else {
      const col: RGB = st.color ?? (st.theme === 'scifi' ? [180, 186, 196] : [96, 104, 70]);
      for (const [x, z, h] of [
        [-0.07, 0, 0.5],
        [0.07, 0.02, 0.44],
      ] as [number, number, number][]) {
        g.at(move(x, 0, z), () => {
          g.cyl(steel(st, 0.2), 0.045, 0, 0.04, 10);
          g.cyl(painted(col, st, 0.3), 0.05, 0.04, h * 0.7, 12);
          g.cyl(plastic(C.yellow), 0.051, h * 0.56, h * 0.6, 12, { top: null, bottom: null });
          g.lathe(painted(shadeOf(col, 0.8), st, 0.3), [[0.05, h * 0.7], [0.04, h * 0.85], [0.02, h * 0.96], [0, h]], { segs: 12, smoothProfile: true });
          for (let f = 0; f < 4; f++) g.at(rotY(45 + f * 90), () => g.box(steel(st, 0.2), -0.004, 0, 0.04, 0.004, 0.1, 0.085));
        });
      }
    }
  },
};

// ---------------------------------------------------------------- keys and keycards

const KEY_COLOURS: RGB[] = [
  [214, 172, 48],
  [196, 40, 36],
  [48, 88, 206],
];

const key: Family = {
  kinds: ['skeleton', 'modern', 'skull'],
  pick: [
    [/\bskull\b/, 'skull'],
    [/\b(modern|car|house|door key|yale)\b/, 'modern'],
    [/\b(skeleton|old|ornate|iron|antique|dungeon|medieval)\b/, 'skeleton'],
  ],
  pickup: true,
  fill: 0.72,
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? (st.gold ? C.gold : c.kind === 'skeleton' ? pick([C.brass, [120, 120, 126], C.gold] as RGB[], st.v) : pick(KEY_COLOURS, st.v + 1));
    const m = metal(col, 0.2);
    if (c.kind === 'skeleton') {
      g.at(chain(rotZ(-14), rotX(-10)), () => {
        g.at(chain(move(0, 0.245, 0), rotX(90)), () => {
          torus(g, m, 0.052, 0.014, 14, 6);
          g.cyl(m, 0.012, -0.008, 0.008, 6);
        });
        bar(g, m, [-0.04, 0.245, 0], [0.04, 0.245, 0], 0.012);
        rod(g, m, [0, 0.02, 0], [0, 0.195, 0], 0.013, 8);
        for (const y of [0.15, 0.172]) g.at(move(0, y, 0), () => g.cyl(m, 0.02, 0, 0.01, 8));
        g.box(m, 0.008, 0.016, -0.007, 0.055, 0.036, 0.007);
        g.box(m, 0.008, 0.052, -0.007, 0.042, 0.068, 0.007);
        g.box(m, 0.038, 0.036, -0.007, 0.055, 0.052, 0.007);
      });
    } else if (c.kind === 'modern') {
      const pts: [number, number][] = [
        [-0.013, 0.0],
        [0.006, 0.0],
        [0.016, 0.02],
        [0.01, 0.032],
        [0.017, 0.046],
        [0.011, 0.06],
        [0.017, 0.074],
        [0.012, 0.09],
        [0.012, 0.125],
      ];
      for (let i = 0; i <= 8; i++) {
        const a = (-60 + (300 * i) / 8) * (Math.PI / 180);
        pts.push([0.046 * Math.cos(a), 0.17 + 0.046 * Math.sin(a)]);
      }
      pts.push([-0.013, 0.125]);
      const steelM = metal([176, 178, 184], 0.2);
      g.at(chain(rotZ(-18), rotX(-12)), () => {
        g.extrude(steelM, pts, -0.006, 0.006);
        const cap: [number, number][] = [];
        for (let i = 0; i < 10; i++) {
          const a = (i / 10) * Math.PI * 2;
          cap.push([0.05 * Math.cos(a), 0.175 + 0.05 * Math.sin(a)]);
        }
        g.extrude(plastic(col), cap, -0.011, 0.011);
        g.at(chain(move(0, 0.19, 0), rotX(90)), () => g.cyl(DARK, 0.012, -0.0125, 0.0125, 8));
      });
    } else {
      const bone: RGB = st.color ?? [222, 210, 178];
      const eye: RGB = st.color ? mixRGB(st.color, [255, 255, 255], 0.3) : pick(KEY_COLOURS, st.v);
      const m2 = metal(shadeOf(bone, 0.8), 0.2);
      g.at(rotZ(-10), () => {
        g.at(chain(move(0, 0.25, 0), scale(1, 0.92, 1.08)), () => g.ball(plastic(bone, 0.08), 0.07, 0, 12, 8));
        g.block(plastic(bone, 0.08), 0, 0.17, 0.012, 0.08, 0.04, 0.07);
        for (const x of [-0.026, 0.026]) g.at(chain(move(x, 0.255, 0.058), rotX(90)), () => g.cyl(glow(eye, 1.1), 0.017, 0, 0.02, 8));
        g.block(DARK, 0, 0.215, 0.07, 0.016, 0.018, 0.01);
        rod(g, m2, [0, 0.02, 0], [0, 0.17, 0], 0.014, 8);
        g.box(m2, 0.008, 0.016, -0.007, 0.055, 0.04, 0.007);
        g.box(m2, 0.008, 0.06, -0.007, 0.04, 0.078, 0.007);
      });
    }
  },
};

const CARD_COLOURS: RGB[] = [
  [40, 90, 210],
  [200, 40, 36],
  [224, 184, 32],
  [50, 160, 70],
];

const keycard: Family = {
  kinds: ['card', 'card2', 'badge'],
  pick: [
    [/\b(badge|lanyard|pass)\b/, 'badge'],
    [/\b(chip|fob|data)\b/, 'chip'],
  ],
  pickup: true,
  fill: 0.78,
  pitch: 22,
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? pick(CARD_COLOURS, st.v);
    const back = plastic(shadeOf(col, 0.85), 0.03);
    if (c.kind === 'chip') {
      g.at(rotY(-12), () => {
        g.box(plastic([40, 42, 46]), -0.12, 0, -0.03, 0.12, 0.08, 0.03);
        g.box(glow(col, 0.7 + 0.5 * c.light), -0.1, 0.05, 0.03, 0.06, 0.065, 0.034);
        for (let i = 0; i < 4; i++) g.box(metal(C.gold, 0.1), 0.12, 0.012 + i * 0.016, -0.02, 0.14, 0.02 + i * 0.016, 0.02);
      });
      return;
    }
    const portrait = c.kind === 'badge';
    const W = portrait ? 0.22 : 0.34;
    const H = portrait ? 0.32 : 0.22;
    const T = 0.016;
    const face = decal(
      `card-${c.kind}-${ck(col)}`,
      c.kind === 'card2'
        ? (p, w, h) => {
            p.rect(0, 0, w, h, [230, 230, 224]);
            p.rect(0, 0, Math.max(2, Math.round(w * 0.22)), h, col);
            p.rect(Math.round(w * 0.32), Math.round(h * 0.18), Math.round(w * 0.56), Math.max(1, Math.round(h * 0.1)), [60, 60, 60]);
            p.rect(Math.round(w * 0.32), Math.round(h * 0.38), Math.round(w * 0.4), Math.max(1, Math.round(h * 0.08)), [120, 120, 120]);
            p.rect(Math.round(w * 0.32), Math.round(h * 0.6), Math.max(2, Math.round(w * 0.16)), Math.max(2, Math.round(h * 0.22)), [210, 175, 70]);
            p.rect(0, h - 1, w, 1, shadeOf(col, 0.6));
          }
        : cardFace(col),
      [W, H],
    );
    g.at(chain(rotY(10), rotX(-24)), () => {
      g.box(back, -W / 2, 0, -T / 2, W / 2, H, T / 2, { pz: face });
      if (portrait) {
        g.block(steel(st, 0.1), 0, H - 0.01, 0, 0.06, 0.05, T * 2.2);
        g.at(chain(move(0, H + 0.06, 0), rotX(90)), () => torus(g, steel(st, 0.1), 0.022, 0.006, 10, 4));
      }
    });
  },
};

// ---------------------------------------------------------------- treasure

const GEM_COLOURS: RGB[] = [
  [214, 30, 52],
  [40, 196, 96],
  [60, 110, 236],
  [168, 60, 226],
];

const gem: Family = {
  kinds: ['gem', 'coins', 'goldbar', 'crystal'],
  pick: [
    [/\b(coins?|money|cash)\b/, 'coins'],
    [/\b(gold bars?|ingots?|bullion)\b/, 'goldbar'],
    [/\b(crystals?|shards?)\b/, 'crystal'],
    [/\b(gem|jewel|diamond|ruby|emerald|sapphire)s?\b/, 'gem'],
  ],
  pickup: true,
  fill: 0.84,
  anims: ['spin', 'flicker'],
  build(c) {
    const { g, st } = c;
    const gold = metal(C.gold, 0.25);
    const turn = c.anim === 'spin' ? c.t * (c.kind === 'gem' ? 45 : c.kind === 'crystal' ? 120 : 360) : 0;
    const col: RGB = st.color ?? pick(GEM_COLOURS, st.v);
    const shine = c.anim === 'flicker' ? c.light : 1;
    g.at(rotY(turn), () => {
      if (c.kind === 'gem') {
        const m = st.glow || c.anim === 'flicker' ? glow(col, 0.55 + 0.6 * shine) : plastic(mixRGB(col, [255, 255, 255], 0.12), 0.03);
        // Tipped towards the viewer, so its crown's facets show; it turns about its own axis (8 facets: 45° repeats).
        g.at(chain(rotY(-turn), move(0, 0.15, 0), rotX(32), move(0, -0.095, 0), rotY(turn)), () => {
          g.lathe(m, [[0, 0], [0.15, 0.11], [0.15, 0.13], [0.095, 0.19], [0, 0.19]], { segs: 8, smooth: false });
          g.at(rotY(-turn), () => g.block(glow([255, 255, 255], shine), -0.03, 0.19, 0.03, 0.035, 0.006, 0.035));
        });
      } else if (c.kind === 'coins') {
        for (let s = 0; s < 2; s++) {
          const n = s ? 4 : 7;
          for (let i = 0; i < n; i++) g.at(move((s ? 0.1 : -0.04) + c.rng.range(-0.006, 0.006), i * 0.019, (s ? 0.05 : -0.02) + c.rng.range(-0.006, 0.006)), () => g.cyl(gold, 0.07, 0, 0.017, 14));
        }
        g.at(chain(move(0.05, 0.075, 0.12), rotX(70)), () => g.cyl(gold, 0.07, -0.009, 0.009, 14, { top: decal('coin-face', (p, w, h) => (p.disc(w / 2, h / 2, w / 2, C.gold), p.ring(w / 2, h / 2, w / 2 - 2, w / 2 - 1, shadeOf(C.gold, 0.7)), p.disc(w / 2, h / 2, w / 5, shadeOf(C.gold, 0.8))), [0.14, 0.14], undefined, C.gold) }));
      } else if (c.kind === 'goldbar') {
        const ingot: [number, number][] = [
          [-0.12, 0],
          [0.12, 0],
          [0.095, 0.065],
          [-0.095, 0.065],
        ];
        for (const z of [-0.055, 0.055]) g.at(move(0, 0, z), () => g.extrude(gold, ingot, -0.048, 0.048));
        g.at(chain(move(0, 0.065, 0), rotY(90)), () => g.extrude(gold, ingot, -0.048, 0.048));
      } else {
        const m = glow(col, 0.5 + 0.5 * shine);
        g.blob(mat('crystal-rock', { base: 'cave-rock', repeat: 0.3 }), 0.12, (d) => (d[1] < 0 ? 0.3 : 0.55 + 0.1 * Math.sin(d[0] * 7)), 1);
        const spikes: [number, number, number, number][] = [
          [0, 0, 0, 0.32],
          [-0.07, 0.03, -18, 0.22],
          [0.08, -0.02, 22, 0.24],
          [0.02, 0.07, 8, 0.18],
        ];
        for (const [x, z, a, h] of spikes) g.at(chain(move(x, 0.02, z), rotZ(a), rotX(a * 0.5)), () => g.lathe(m, [[0.035, 0], [0.04, h * 0.75], [0, h]], { segs: 6, smooth: false }));
      }
    });
  },
};

// ---------------------------------------------------------------- quest artifacts

const artifact: Family = {
  kinds: ['orb', 'idol', 'tablet', 'skull'],
  pick: [
    [/\b(orb|sphere|globe)\b/, 'orb'],
    [/\b(idol|statue|statuette|figure|totem)\b/, 'idol'],
    [/\b(tablet|stone|scroll|runes?)\b/, 'tablet'],
    [/\bskull\b/, 'skull'],
  ],
  pickup: true,
  anims: ['flicker', 'spin'],
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? (st.theme === 'hell' ? [255, 90, 30] : pick([[150, 80, 255], [70, 220, 255], [255, 170, 50]] as RGB[], st.v));
    const stone = mat('art-stone', { base: st.theme === 'hell' ? 'hell-stone' : 'stone-blocks', color: [128, 122, 112], keep: 0.4, repeat: 0.3 });
    const gold = metal(C.gold, 0.25);
    const spin = c.anim === 'spin' ? c.t * 360 : 0;
    if (c.kind === 'orb') {
      g.lathe(stone, [[0.13, 0], [0.13, 0.035], [0.075, 0.055], [0.045, 0.13], [0.07, 0.18], [0.085, 0.19]], { segs: 12 });
      g.at(rotY(spin), () => {
        for (let k = 0; k < 3; k++) {
          const a = (k * 120 * Math.PI) / 180;
          const p = (r: number, y: number): V3 => [r * Math.sin(a), y, r * Math.cos(a)];
          bar(g, gold, p(0.06, 0.18), p(0.11, 0.26), 0.02);
          bar(g, gold, p(0.11, 0.26), p(0.065, 0.34), 0.018);
        }
      });
      glowBall(c, col, 0.095, [0, 0.285, 0], 0.55 + 0.6 * c.light);
    } else if (c.kind === 'idol') {
      const m = st.color ? metal(st.color, 0.25) : gold;
      g.at(rotY(spin), () => {
        g.block(stone, 0, 0, 0, 0.2, 0.05, 0.16);
        g.lathe(m, [[0.07, 0.05], [0.08, 0.07], [0.06, 0.2], [0.04, 0.24]], { segs: 10 });
        g.at(move(0, 0.29, 0), () => g.ball(m, 0.05, 0, 10, 6));
        g.lathe(m, [[0.065, 0.29], [0.075, 0.3], [0.03, 0.36], [0, 0.37]], { segs: 8, smooth: false, bottom: null });
        for (const sx of [-1, 1]) bar(g, m, [sx * 0.05, 0.21, 0.01], [sx * 0.03, 0.15, 0.06], 0.025);
        for (const x of [-0.02, 0.02]) g.block(glow([255, 40, 30], 0.6 + 0.6 * c.light), x, 0.295, 0.044, 0.014, 0.012, 0.012);
      });
    } else if (c.kind === 'tablet') {
      const pts: [number, number][] = [
        [-0.13, 0.05],
        [0.13, 0.05],
      ];
      for (let i = 0; i <= 8; i++) {
        const a = (i / 8) * Math.PI;
        pts.push([0.13 * Math.cos(a), 0.3 + 0.13 * Math.sin(a)]);
      }
      const runeC: RGB = st.glow || c.anim === 'flicker' ? mixRGB(col, [255, 255, 255], 0.3 * c.light) : [60, 56, 50];
      const face = decal(`tablet-${ck(runeC)}`, runesFace([132, 126, 114], runeC), [0.26, 0.38], 'concrete', [132, 126, 114]);
      g.block(stone, 0, 0, 0, 0.34, 0.05, 0.14);
      g.at(rotY(spin), () => g.extrude(face, pts, -0.035, 0.035, stone));
    } else {
      const bone: RGB = [224, 212, 182];
      g.lathe(stone, [[0.14, 0], [0.14, 0.04], [0.1, 0.06], [0.1, 0.12], [0.13, 0.14]], { segs: 10 });
      g.at(rotY(spin), () => {
        g.at(chain(move(0, 0.24, 0), scale(1, 0.9, 1.1)), () => g.ball(plastic(bone, 0.08), 0.1, 0, 12, 8));
        g.block(plastic(bone, 0.08), 0, 0.14, 0.02, 0.11, 0.06, 0.1);
        for (const x of [-0.036, 0.036]) g.at(chain(move(x, 0.245, 0.082), rotX(90)), () => g.cyl(st.glow || c.anim === 'flicker' ? glow(col, c.light) : DARK, 0.024, 0, 0.03, 8));
        g.block(DARK, 0, 0.19, 0.1, 0.02, 0.025, 0.01);
      });
    }
  },
};

// ---------------------------------------------------------------- mission intel

const intel: Family = {
  kinds: ['briefcase', 'laptop', 'documents', 'bomb'],
  pick: [
    [/\b(laptop|computer)\b/, 'laptop'],
    [/\b(documents?|files|papers?|dossier|folders?|intel)\b/, 'documents'],
    [/\b(bomb|explosive|charge|c4|detonator)\b/, 'bomb'],
    [/\b(briefcase|case)\b/, 'briefcase'],
  ],
  pickup: true,
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    if (c.kind === 'briefcase') {
      const col: RGB = st.color ?? (st.metal ? [170, 174, 180] : pick([[52, 36, 26], [30, 30, 32]] as RGB[], st.v));
      const shellM = st.metal ? steel(st, 0.3, col) : cloth(col, 0.3);
      const W = 0.48;
      const H = 0.34;
      const D = 0.11;
      g.box(shellM, -W / 2, 0, -D / 2, W / 2, H, D / 2);
      g.box(DARK, -W / 2 - 0.004, 0, -0.006, W / 2 + 0.004, H + 0.004, 0.006);
      for (const x of [-0.15, 0.15]) g.block(metal(C.brass, 0.1), x, H - 0.05, D / 2, 0.04, 0.035, 0.012);
      for (const x of [-0.07, 0.07]) g.block(DARK, x, H, 0, 0.02, 0.04, 0.03);
      g.box(DARK, -0.08, H + 0.03, -0.017, 0.08, H + 0.055, 0.017);
    } else if (c.kind === 'laptop') {
      const shellM = plastic(st.color ?? [70, 72, 78], 0.04);
      g.box(shellM, -0.17, 0, -0.12, 0.17, 0.024, 0.12, { py: decal('laptop-keys', keysFace, [0.34, 0.24]) });
      hinge(g, [0, 0.024, -0.12], 'x', -18, () => {
        g.box(shellM, -0.17, 0.024, -0.132, 0.17, 0.25, -0.12, { pz: glow([90, 230, 120], 0.5 + 0.6 * c.light, screenFace([90, 230, 120], 'text', 1), [0.34, 0.226], 'laptop') });
      });
    } else if (c.kind === 'documents') {
      const manila: RGB = [214, 184, 112];
      for (let i = 0; i < 3; i++)
        g.at(chain(move(c.rng.range(-0.02, 0.02), i * 0.02, c.rng.range(-0.02, 0.02)), rotY(c.rng.range(-12, 12))), () =>
          g.box(plastic(i === 2 ? manila : [230, 226, 212], 0.03), -0.15, 0, -0.11, 0.15, 0.018, 0.11, { py: i === 2 ? decal('folder-top', labelFace(manila, [190, 40, 30], 'SECRET'), [0.3, 0.22], undefined, manila) : decal(`paper-${i}`, paperFace(), [0.3, 0.22]) }),
        );
      g.at(chain(move(0.02, 0.06, -0.1), rotX(-62)), () =>
        g.box(plastic(manila, 0.03), -0.14, 0, -0.008, 0.14, 0.3, 0.008, { pz: decal('folder-lean', (p, w, h, rng, t) => (paperFace([234, 230, 214])(p, w, h, rng, t), p.rect(Math.round(w * 0.55), Math.round(h * 0.06), Math.round(w * 0.38), Math.max(2, Math.round(h * 0.1)), [190, 40, 30])), [0.28, 0.3]) }),
      );
    } else {
      const wrap = plastic([200, 196, 170], 0.1);
      for (const x of [-0.09, 0, 0.09]) g.block(wrap, x, 0, 0, 0.085, 0.12, 0.2);
      for (const z of [-0.06, 0.06]) g.box(DARK, -0.14, 0, z - 0.012, 0.14, 0.125, z + 0.012);
      g.block(plastic([40, 40, 44]), 0, 0.12, 0, 0.16, 0.05, 0.1, { pz: glow([255, 40, 30], 0.4 + 0.8 * c.light, (p, w, h, _r, t) => {
        p.rect(0, 0, w, h, [40, 4, 4]);
        p.text(`0${Math.max(0, 9 - Math.floor(t * 10))}:${String(59 - Math.floor(t * 59)).padStart(2, '0')}`, 1, Math.max(0, Math.round((h - 7) / 2)), 1, [255, 60, 40]);
      }, [0.16, 0.05], 'timer') });
      for (const [col, x] of [
        [[200, 40, 30], -0.05],
        [[40, 90, 200], 0.05],
      ] as [RGB, number][])
        rod(g, plastic(col), [x, 0.17, 0.02], [x * 2.4, 0.13, 0.1], 0.006, 5);
    }
  },
};

// ---------------------------------------------------------------- batteries

const battery: Family = {
  kinds: ['cell', 'car', 'power'],
  pick: [
    [/\b(car|lead|12v|truck)\b/, 'car'],
    [/\b(power cell|energy|fusion|plasma|sci-?fi|glowing)\b/, 'power'],
  ],
  pickup: true,
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    if (c.kind === 'cell') {
      const body: RGB = st.color ?? pick([[36, 36, 40], [40, 70, 150]] as RGB[], st.v);
      const band: RGB = st.color ? shadeOf(st.color, 0.6) : [212, 160, 40];
      g.cyl(steel(st, 0.2), 0.072, 0, 0.012, 14);
      g.cyl(decal(`batt-${ck(body)}`, batteryFace(body), [0.45, 0.24], undefined, body), 0.075, 0.012, 0.25, 14, { top: null, bottom: null });
      g.cyl(metal(band, 0.2), 0.076, 0.2, 0.25, 14, { bottom: null, top: steel(st, 0.2) });
      g.cyl(steel(st, 0.2), 0.022, 0.25, 0.27, 8);
    } else if (c.kind === 'car') {
      const body = plastic(st.color ?? [30, 30, 34], 0.05);
      g.box(body, -0.17, 0, -0.1, 0.17, 0.2, 0.1, { pz: decal('carbatt-label', labelFace([30, 30, 34], [230, 200, 60], '12V'), [0.34, 0.2], undefined, [30, 30, 34]) });
      g.box(plastic([50, 50, 54]), -0.175, 0.2, -0.105, 0.175, 0.225, 0.105);
      for (const [x, col] of [
        [-0.11, [200, 40, 30]],
        [0.11, [40, 40, 40]],
      ] as [number, RGB][]) {
        g.at(move(x, 0.225, -0.04), () => {
          g.cyl(plastic(col), 0.028, 0, 0.012, 8);
          g.cyl(metal([150, 150, 150], 0.1), 0.016, 0.012, 0.045, 8);
        });
      }
    } else {
      const col: RGB = st.color ?? (st.theme === 'toxic' ? C.toxic : [80, 200, 255]);
      const caps = steel(st, 0.25);
      g.cyl(caps, 0.085, 0, 0.06, 12);
      g.cyl(caps, 0.085, 0.3, 0.36, 12);
      g.cyl(caps, 0.03, 0.36, 0.39, 8);
      g.cyl(glow(col, 0.55 + 0.6 * c.light), 0.055, 0.06, 0.3, 12, { top: null, bottom: null });
      for (let k = 0; k < 3; k++) g.at(rotY(k * 120 + 30), () => g.block(caps, 0, 0.06, 0.07, 0.022, 0.24, 0.022));
      for (const y of [0.12, 0.24]) g.cyl(darkSteel(c), 0.064, y, y + 0.015, 12);
    }
  },
};
const darkSteel = (c: Ctx) => steel(c.st, 0.25, [70, 72, 78]);

// ---------------------------------------------------------------- tools

const tool: Family = {
  kinds: ['toolbox', 'wrench', 'hammer', 'crowbar'],
  pick: [
    [/\b(wrench|spanner)\b/, 'wrench'],
    [/\bhammer\b/, 'hammer'],
    [/\b(crowbar|pry bar)\b/, 'crowbar'],
    [/\b(toolbox|tool box|tool kit)\b/, 'toolbox'],
  ],
  pickup: true,
  anims: ['open'],
  build(c) {
    const { g, st } = c;
    const steelM = metal([168, 170, 176], 0.2);
    if (c.kind === 'toolbox') {
      const col: RGB = st.color ?? pick([[190, 36, 30], [40, 80, 170], [200, 150, 30]] as RGB[], st.v);
      const body = painted(col, st, 0.4);
      const W = 0.52;
      const H = 0.2;
      const D = 0.24;
      g.box(body, -W / 2, 0, -D / 2, W / 2, H, D / 2, { py: decal('tray', (p, w, h, rng) => { p.rect(0, 0, w, h, [50, 50, 52]); for (let k = 0; k < 6; k++) p.rect(rng.int(1, w - 8), rng.int(1, h - 4), rng.int(4, 9), 2, pick<RGB>([[170, 170, 176], [200, 40, 30], [230, 190, 50]], k)); }, [W, D]) });
      g.box(DARK, -W / 2, 0.02, D / 2, W / 2, 0.035, D / 2 + 0.004);
      hinge(g, [0, H, -D / 2], 'x', -115 * ease(c.t), () => {
        g.box(body, -W / 2, H, -D / 2, W / 2, H + 0.06, D / 2);
        for (const x of [-0.12, 0.12]) g.block(DARK, x, H + 0.06, 0, 0.03, 0.04, 0.04);
        g.box(DARK, -0.14, H + 0.09, -0.02, 0.14, H + 0.11, 0.02);
      });
      for (const x of [-0.2, 0.2]) g.block(steel(st, 0.1), x, H - 0.05, D / 2 + 0.004, 0.04, 0.08, 0.012);
    } else if (c.kind === 'wrench') {
      const head = (cx: number, open: boolean): [number, number][] => {
        const pts: [number, number][] = [];
        for (let i = 0; i <= 10; i++) {
          const a = ((open ? 40 : 0) + ((open ? 280 : 360) * i) / 10) * (Math.PI / 180) + (cx > 0 ? 0 : Math.PI);
          pts.push([cx + 0.04 * Math.cos(a), 0.04 * Math.sin(a)]);
        }
        if (open) pts.push([cx + (cx > 0 ? 0.012 : -0.012), -0.012], [cx + (cx > 0 ? 0.012 : -0.012), 0.012]);
        return pts;
      };
      g.at(chain(move(0, 0.16, 0), rotZ(32), rotX(-14)), () => {
        g.box(steelM, -0.15, -0.014, -0.008, 0.15, 0.014, 0.008);
        g.extrude(steelM, head(0.17, true), -0.009, 0.009);
        g.at(chain(move(-0.17, 0, 0), rotX(90)), () => torus(g, steelM, 0.03, 0.011, 12, 4));
      });
    } else if (c.kind === 'hammer') {
      g.at(chain(move(0, 0.03, 0), rotZ(-35), rotX(-10)), () => {
        g.box(wood(c), -0.018, 0, -0.014, 0.018, 0.34, 0.014);
        g.box(DARK, -0.02, 0.0, -0.016, 0.02, 0.1, 0.016);
        g.box(steelM, -0.05, 0.31, -0.022, 0.07, 0.37, 0.022);
        g.extrude(steelM, [[-0.05, 0.315], [-0.13, 0.28], [-0.12, 0.3], [-0.05, 0.365]], -0.016, 0.016);
      });
    } else {
      const col: RGB = st.color ?? [190, 40, 30];
      const m = painted(col, st, 0.2);
      g.at(chain(move(0, 0.04, 0), rotZ(-28), rotX(-12)), () => {
        bar(g, m, [0, 0, 0], [0, 0.5, 0], 0.024);
        bar(g, m, [0, 0.5, 0], [-0.05, 0.56, 0], 0.024);
        bar(g, m, [-0.05, 0.56, 0], [-0.1, 0.55, 0], 0.022);
        bar(g, m, [0, 0, 0], [0.04, -0.03, 0], 0.024);
      });
    }
  },
};
const wood = (c: Ctx): Mat => mat(`tool-wood-${c.st.v % 2}`, { base: 'wood-planks', color: [150, 104, 60], keep: 0.4, repeat: 0.2 });

// ---------------------------------------------------------------- drinks and food

const bottle: Family = {
  kinds: ['bottle', 'can', 'potion', 'food'],
  pick: [
    [/\b(potion|elixir|flask|vial)\b/, 'potion'],
    [/\b(soda|can|cola|beer can|energy drink)\b/, 'can'],
    [/\b(food|ration|canned|beans|tin|meal)\b/, 'food'],
    [/\b(bottle|wine|whiskey|beer|water)\b/, 'bottle'],
  ],
  pickup: true,
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    const label = (id: string, bg: RGB, fg: RGB): Mat =>
      decal(
        id,
        (p, w, h, rng) => {
          p.rect(0, 0, w, h, bg);
          p.rect(0, Math.round(h * 0.15), w, Math.max(1, Math.round(h * 0.12)), fg);
          p.rect(Math.round(w * 0.38), Math.round(h * 0.38), Math.round(w * 0.24), Math.max(2, Math.round(h * 0.3)), fg);
          p.rect(Math.round(w * 0.4), Math.round(h * 0.8), Math.round(w * 0.2 * rng.range(0.6, 1)), 1, shadeOf(fg, 0.7));
        },
        [0.35, 0.08],
      );
    if (c.kind === 'bottle') {
      const col: RGB = st.color ?? pick([[50, 120, 60], [110, 62, 26], [150, 190, 200]] as RGB[], st.v);
      const m = plastic(col, 0.03);
      g.lathe(m, [[0.0, 0], [0.06, 0], [0.065, 0.01], [0.065, 0.16], [0.05, 0.2], [0.022, 0.24], [0.02, 0.3], [0.024, 0.305], [0.024, 0.32], [0, 0.32]], { segs: 12, smoothProfile: true });
      g.cyl(label(`bottle-label-${ck(col)}`, [226, 216, 180], [160, 40, 30]), 0.067, 0.05, 0.14, 12, { top: null, bottom: null });
      g.block(glow([255, 255, 255], 0.75), -0.03, 0.02, 0.058, 0.01, 0.13, 0.005);
      g.cyl(metal(C.gold, 0.1), 0.026, 0.3, 0.325, 8);
    } else if (c.kind === 'can') {
      const col: RGB = st.color ?? pick([[200, 30, 30], [40, 90, 200], [60, 170, 60]] as RGB[], st.v);
      const rim = metal([190, 192, 198], 0.1);
      g.cyl(rim, 0.06, 0, 0.012, 12);
      g.cyl(label(`can-${ck(col)}`, col, [240, 240, 240]), 0.066, 0.012, 0.21, 14, { top: null, bottom: null });
      g.lathe(rim, [[0.066, 0.21], [0.056, 0.225], [0.058, 0.23], [0, 0.23]], { segs: 14 });
      g.block(rim, 0.015, 0.23, 0.02, 0.025, 0.004, 0.03);
    } else if (c.kind === 'potion') {
      const col: RGB = st.color ?? pick([[220, 30, 40], [60, 120, 255], [80, 220, 70]] as RGB[], st.v);
      g.ball(glass([210, 230, 240], 0.45), 0.11, 0.11, 12, 8);
      g.at(move(0, 0.002, 0), () => glowBall(c, col, 0.095, [0, 0.105, 0], 0.6 + 0.5 * c.light));
      g.cyl(glass([210, 230, 240], 0.5), 0.03, 0.2, 0.29, 10, { bottom: null });
      g.cyl(mat('cork', { base: 'wood-planks', color: [170, 120, 70], keep: 0.3, repeat: 0.1 }), 0.026, 0.28, 0.32, 8);
    } else {
      const cols: RGB[] = [
        [200, 60, 40],
        [60, 140, 60],
        [210, 170, 50],
      ];
      const tin = metal([180, 182, 186], 0.1);
      const can = (x: number, y: number, z: number, col: RGB) =>
        g.at(move(x, y, z), () => {
          g.cyl(tin, 0.07, 0, 0.012, 14);
          g.cyl(label(`tin-${ck(col)}`, col, [240, 230, 200]), 0.072, 0.012, 0.11, 14, { top: null, bottom: null });
          g.cyl(tin, 0.07, 0.11, 0.122, 14);
        });
      can(-0.05, 0, 0, pick(cols, st.v));
      can(0.1, 0, 0.04, pick(cols, st.v + 1));
      can(0.02, 0.122, 0.01, pick(cols, st.v + 2));
    }
  },
};

// ---------------------------------------------------------------- weapons lying on the floor

const STOCK: [number, number][] = [
  [-0.08, 0.115],
  [-0.08, 0.05],
  [-0.2, 0.01],
  [-0.44, -0.03],
  [-0.46, 0.0],
  [-0.455, 0.095],
  [-0.2, 0.105],
];

const gun: Family = {
  kinds: ['shotgun', 'rifle', 'pistol', 'launcher', 'plasma'],
  pick: [
    [/\b(shotgun|scattergun)\b/, 'shotgun'],
    [/\b(pistol|handgun|revolver|sidearm)\b/, 'pistol'],
    [/\b(rocket|launcher|bazooka|rpg)\b/, 'launcher'],
    [/\b(plasma|laser|blaster|energy|ray ?gun|sci-?fi)\b/, 'plasma'],
    [/\b(rifle|smg|machine ?gun|assault|carbine|chaingun|minigun)\b/, 'rifle'],
  ],
  pickup: true,
  fill: 0.92,
  pitch: 28,
  yaw: -12,
  build(c) {
    const { g, st } = c;
    const metalM = gunMetal(c);
    const woodM = mat(`gun-wood-${st.v % 2}`, { base: 'wood-planks', color: st.color ?? [128, 82, 46], keep: 0.4, repeat: 0.25 });
    const black = plastic([40, 40, 42], 0.04);
    // Lying on its side, tipped up a little towards the viewer.
    g.at(chain(rotY(-8), rotX(-68)), () => {
      if (c.kind === 'shotgun') {
        rod(g, metalM, [0.05, 0.1, 0], [0.64, 0.1, 0], 0.017, 8);
        rod(g, metalM, [0.05, 0.068, 0], [0.54, 0.068, 0], 0.014, 8);
        g.box(woodM, 0.24, 0.045, -0.026, 0.44, 0.095, 0.026);
        g.box(metalM, -0.08, 0.04, -0.022, 0.1, 0.12, 0.022);
        g.extrude(woodM, STOCK, -0.022, 0.022);
        g.box(metalM, -0.04, 0.0, -0.005, 0.03, 0.01, 0.005);
        g.box(metalM, 0.025, 0.0, -0.005, 0.035, 0.04, 0.005);
        g.box(metalM, 0.62, 0.115, -0.004, 0.63, 0.125, 0.004);
      } else if (c.kind === 'rifle') {
        g.box(metalM, -0.1, 0.05, -0.022, 0.18, 0.12, 0.022);
        rod(g, metalM, [0.18, 0.095, 0], [0.6, 0.095, 0], 0.013, 8);
        g.box(black, 0.18, 0.06, -0.026, 0.42, 0.125, 0.026);
        g.box(metalM, 0.58, 0.08, -0.018, 0.63, 0.11, 0.018);
        g.extrude(black, [[0.02, 0.05], [0.09, 0.05], [0.13, -0.12], [0.06, -0.14]], -0.018, 0.018);
        g.extrude(black, [[-0.09, 0.05], [-0.04, 0.05], [-0.06, -0.06], [-0.11, -0.06]], -0.02, 0.02);
        g.extrude(st.wood ? woodM : black, [[-0.1, 0.115], [-0.1, 0.055], [-0.42, 0.02], [-0.43, 0.105]], -0.02, 0.02);
        g.box(metalM, -0.04, 0.12, -0.012, 0.12, 0.15, 0.012);
        g.box(metalM, 0.5, 0.11, -0.004, 0.51, 0.14, 0.004);
      } else if (c.kind === 'pistol') {
        g.box(metalM, -0.03, 0.08, -0.016, 0.17, 0.125, 0.016);
        g.box(metalM, -0.03, 0.06, -0.014, 0.14, 0.082, 0.014);
        g.extrude(black, [[-0.03, 0.065], [0.03, 0.065], [0.0, -0.08], [-0.065, -0.075]], -0.018, 0.018);
        g.box(metalM, 0.02, 0.02, -0.004, 0.07, 0.028, 0.004);
        g.box(metalM, 0.065, 0.02, -0.004, 0.073, 0.062, 0.004);
        g.box(metalM, 0.16, 0.125, -0.003, 0.167, 0.135, 0.003);
      } else if (c.kind === 'launcher') {
        const tube = painted(st.color ?? [92, 100, 64], st, 0.3);
        g.at(chain(move(0, 0.1, 0), rotZ(-90)), () => {
          g.cyl(tube, 0.055, -0.42, 0.42, 12);
          g.cyl(metalM, 0.065, 0.36, 0.44, 12, { top: null });
          g.cyl(metalM, 0.062, -0.44, -0.36, 12, { bottom: null });
        });
        g.at(chain(move(0.45, 0.1, 0), rotZ(-90)), () => g.lathe(painted([170, 60, 40], st, 0.2), [[0.04, 0], [0.035, 0.05], [0, 0.1]], { segs: 10 }));
        for (const x of [-0.12, 0.12]) g.extrude(black, [[x - 0.03, 0.05], [x + 0.02, 0.05], [x, -0.07], [x - 0.05, -0.07]], -0.016, 0.016);
        g.box(metalM, -0.05, 0.155, -0.02, 0.08, 0.2, 0.02);
      } else {
        const col: RGB = st.color ?? C.cyan;
        const body = painted([190, 196, 206], st, 0.3);
        g.box(body, -0.2, 0.04, -0.03, 0.28, 0.14, 0.03);
        g.box(body, 0.28, 0.06, -0.022, 0.44, 0.12, 0.022);
        g.at(chain(move(0.44, 0.09, 0), rotZ(-90)), () => g.cyl(metalM, 0.03, 0, 0.05, 10));
        for (let i = 0; i < 4; i++) g.at(chain(move(0.06 + i * 0.05, 0.09, 0), rotZ(-90)), () => g.cyl(glow(col, 0.6 + 0.5 * c.light), 0.055, -0.012, 0.012, 10));
        g.extrude(black, [[-0.05, 0.05], [0.02, 0.05], [-0.01, -0.09], [-0.08, -0.09]], -0.02, 0.02);
        g.extrude(body, [[-0.2, 0.13], [-0.2, 0.05], [-0.4, 0.03], [-0.4, 0.12]], -0.025, 0.025);
      }
    });
  },
};

// ---------------------------------------------------------------- backpacks

const backpack: Family = {
  kinds: ['backpack', 'satchel'],
  pick: [[/\b(satchel|shoulder bag|messenger)\b/, 'satchel']],
  pickup: true,
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? (st.theme === 'medieval' ? [120, 84, 50] : pick([C.olive, [120, 92, 60], [70, 80, 96]] as RGB[], st.v));
    const fab = cloth(col, 0.25);
    const dark = cloth(shadeOf(col, 0.75), 0.25);
    const buckle = metal([180, 180, 186], 0.1);
    const rounded = (w: number, h: number, r: number): [number, number][] => {
      const pts: [number, number][] = [
        [-w / 2, 0],
        [w / 2, 0],
      ];
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * (Math.PI / 2);
        pts.push([w / 2 - r + r * Math.cos(a), h - r + r * Math.sin(a)]);
      }
      for (let i = 0; i <= 6; i++) {
        const a = Math.PI / 2 + (i / 6) * (Math.PI / 2);
        pts.push([-w / 2 + r + r * Math.cos(a), h - r + r * Math.sin(a)]);
      }
      return pts;
    };
    if (c.kind === 'backpack') {
      g.extrude(fab, rounded(0.36, 0.46, 0.1), -0.12, 0.1);
      g.at(move(0, 0.03, 0), () => g.extrude(dark, rounded(0.26, 0.2, 0.05), 0.1, 0.17));
      g.extrude(dark, [[-0.17, 0.46], [0.17, 0.46], [0.15, 0.25], [-0.15, 0.25]], 0.1, 0.125);
      for (const x of [-0.08, 0.08]) {
        g.block(dark, x, 0.16, 0.125, 0.035, 0.2, 0.01);
        g.block(buckle, x, 0.21, 0.132, 0.04, 0.03, 0.01);
      }
      g.at(chain(move(0, 0.5, -0.01), rotZ(90)), () => g.cyl(cloth([150, 132, 96], 0.2), 0.06, -0.2, 0.2, 10));
      for (const x of [-0.12, 0.12]) g.box(dark, x - 0.02, 0.46, -0.08, x + 0.02, 0.565, 0.06);
    } else {
      g.extrude(fab, rounded(0.4, 0.28, 0.06), -0.07, 0.07);
      g.extrude(dark, [[-0.2, 0.29], [0.2, 0.29], [0.19, 0.12], [-0.19, 0.12]], 0.07, 0.085);
      g.block(buckle, 0, 0.12, 0.085, 0.05, 0.04, 0.01);
      g.at(chain(move(0, 0.24, 0), rotX(90)), () => torus(g, dark, 0.18, 0.012, 12, 4, 180, 270));
    }
  },
};

export const PICKUP_FAMILIES: Record<string, Family> = { medkit, armor, ammo, key, keycard, gem, artifact, intel, battery, tool, bottle, gun, backpack };
/** Shared helpers for the other family files. */
export const ITEM_FAMILIES = PICKUP_FAMILIES;
export { DARK, pick };
