/**
 * World families of the prop generator: crates and containers, barrels, furniture (tables, chairs, benches,
 * lockers, shelves, beds), screens and computers, servers, machines, pipes, electrical boxes, vending machines,
 * lab tanks, barriers, ladders, rocks, logs and lamps. Sizes are in metres; the renderer frames each prop.
 */
import type { RGB } from './font';
import { chain, move, rotX, rotY, rotZ, scale, type Geo, type V3 } from './prop-geo';
import { C, darkMetal, decal, glass, glow, painted, plastic, steel, wood, type Ctx, type Family, type Style } from './prop-kit';
import { booksFace, bordered, inset, controlsFace, gaugeFace, hazardFace, keysFace, labelFace, paperFace, ringsFace, screenFace, serverFace, vendingFace, ventsFace } from './prop-paint';
import { bar, caster, hinge, legs, rod, torus, wheel } from './prop-parts';
import { mat, mixRGB, shadeOf, type Mat, type Painter } from './prop-tex';
import { DARK, ck, cloth, ease, glowBall, metal, pick } from './prop-items';
import type { Rng } from '../../music/rng';

// ---------------------------------------------------------------- shared bits

const screenColour = (st: Style): RGB =>
  st.color ?? (st.theme === 'scifi' ? C.cyan : st.theme === 'hell' ? [255, 80, 40] : /\b(amber|retro|old)\b/.test(st.words) ? [255, 176, 40] : [90, 230, 120]);

/** A glowing screen (off and dark when the prop is broken). */
function screen(c: Ctx, w: number, h: number, kind: 'text' | 'graph' | 'radar' = 'text', tag = ''): Mat {
  const col = screenColour(c.st);
  if (c.st.broken)
    return decal(
      `scr-broken-${tag}`,
      (p, pw, ph, rng) => {
        p.rect(0, 0, pw, ph, [16, 20, 18]);
        let x = rng.range(pw * 0.3, pw * 0.7);
        let y = rng.range(ph * 0.3, ph * 0.7);
        for (let k = 0; k < 4; k++) {
          const nx = x + rng.range(-pw * 0.4, pw * 0.4);
          const ny = y + rng.range(-ph * 0.4, ph * 0.4);
          p.line(x, y, nx, ny, [120, 130, 130]);
          x = nx;
          y = ny;
        }
      },
      [w, h],
    );
  return glow(col, 0.55 + 0.55 * c.light, screenFace(col, kind, c.light), [w, h], `scr-${kind}-${tag}`);
}

/** Bars along the 12 edges of a box (crate frames, containers). */
function edges(g: Geo, m: Mat, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: number): void {
  const o = t * 0.3;
  for (const x of [x0 - o, x1 + o - t]) for (const z of [z0 - o, z1 + o - t]) g.box(m, x, y0, z, x + t, y1, z + t);
  for (const y of [y0, y1 - t]) {
    for (const z of [z0 - o, z1 + o - t]) g.box(m, x0, y, z, x1, y + t, z + t);
    for (const x of [x0 - o, x1 + o - t]) g.box(m, x, y, z0, x + t, y + t, z1);
  }
}

/** A flat half-disc (the ends of a chest's lid), in the ZY plane at x. */
function halfDisc(g: Geo, m: Mat, x: number, y: number, r: number, out: number): void {
  const pts: V3[] = [];
  const uvs: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    pts.push([x, y + r * Math.sin(a), r * Math.cos(a)]);
    uvs.push([0.5 + 0.5 * Math.cos(a), 1 - Math.sin(a)]);
  }
  g.poly(m, pts, uvs, [out, 0, 0]);
}

const stripes = (repeat = 0.3): Mat => mat(`hazard-${repeat}`, { base: 'hazard-stripes', repeat });
const rubber = plastic([26, 26, 28], 0.04);

/** A painter that runs several in turn. */
const layers =
  (...ps: Painter[]): Painter =>
  (p, w, h, rng, t) => {
    for (const f of ps) f(p, w, h, rng, t);
  };

/** A door's face: a frame, louvres, a number plate. */
const lockerDoor =
  (col: RGB, n: number): Painter =>
  (p, w, h) => {
    p.rect(0, 0, w, h, col);
    const dk = shadeOf(col, 0.55);
    for (const [a, b] of [
      [0.05, 0.16],
      [0.82, 0.93],
    ])
      for (let y = Math.round(h * a); y < h * b; y += 3) p.rect(Math.round(w * 0.2), y, Math.round(w * 0.6), 1, dk);
    p.rect(Math.round(w * 0.3), Math.round(h * 0.2), Math.round(w * 0.4), Math.max(3, Math.round(h * 0.05)), [210, 210, 200]);
    const txt = String(n);
    if (w > 14) p.text(txt, Math.round(w / 2 - (txt.length * 6 - 1) / 2), Math.round(h * 0.2) + Math.max(0, Math.round((Math.max(3, h * 0.05) - 7) / 2)), 1, [40, 40, 40]);
    p.rect(Math.round(w * 0.78), Math.round(h * 0.46), Math.max(1, Math.round(w * 0.08)), Math.max(2, Math.round(h * 0.08)), [40, 40, 40]);
    bordered(col)(p, w, h, null as unknown as Rng, 0);
  };

// ---------------------------------------------------------------- crates

const crate: Family = {
  kinds: ['wood', 'metal', 'chest', 'cardboard', 'military'],
  pick: [
    [/\b(chest|treasure)\b/, 'chest'],
    [/\b(cardboard|carton|parcel|package)\b/, 'cardboard'],
    [/\b(military|army|supply|ammo crate)\b/, 'military'],
    [/\b(metal|steel|sci-?fi|tech|iron)\b/, 'metal'],
    [/\b(wood|wooden)\b/, 'wood'],
  ],
  anims: ['open'],
  symmetry: 90,
  build(c) {
    const { g, st } = c;
    const opening = c.anim === 'open' || c.t > 0;
    const lid = -112 * ease(c.t);
    const k = c.kind;
    if (k === 'wood') {
      const S = 0.9 * (1 + c.rng.range(-0.04, 0.04));
      const face = mat(`crate-face-${st.v % 3}`, { base: 'crate', fit: true, size: [S, S], variant: st.v % 3, ...(st.color ? { color: st.color, keep: 0.5 } : {}) });
      const planks = wood(0.5, st.color ? shadeOf(st.color, 0.8) : null);
      if (!opening) {
        g.at(rotY(st.broken ? 6 : 0), () => g.box(face, -S / 2, 0, -S / 2, S / 2, S, S / 2));
        if (Math.floor(st.v / 3) % 2 === 1 && !st.broken) g.at(chain(move(0.04, S, -0.03), rotY(17)), () => g.box(face, -0.3, 0, -0.3, 0.3, 0.6, 0.3));
      } else {
        g.box(face, -S / 2, 0, -S / 2, S / 2, S - 0.07, S / 2, { py: mat('crate-inside', { base: 'wood-planks', color: [70, 52, 36], keep: 0.3, repeat: 0.5 }) });
        hinge(g, [0, S - 0.07, -S / 2], 'x', lid, () => g.box(planks, -S / 2, S - 0.07, -S / 2, S / 2, S, S / 2, { py: face }));
        g.at(move(0, S - 0.12, 0), () => g.blob(plastic([200, 170, 90], 0.15), S * 0.4, (d) => (d[1] > 0 ? 0.35 : 0.15) + 0.05 * Math.sin(d[0] * 9), 1));
      }
      if (st.broken) g.at(chain(move(0.1, 0, S / 2 + 0.08), rotX(-18), rotZ(8)), () => g.box(planks, -0.35, 0, -0.02, 0.35, 0.14, 0.02));
    } else if (k === 'metal') {
      const S = 0.85;
      const col: RGB = st.color ?? pick([[112, 120, 126], [72, 92, 112], [150, 122, 60]] as RGB[], Math.floor(st.v / 3));
      const body = st.theme === 'scifi' ? mat('crate-tech', { base: 'tech-panel', fit: true, size: [S, S] }) : painted(col, st, S);
      const frame = darkMetal(st, 0.5);
      const top = opening ? S - 0.06 : S;
      g.box(body, -S / 2, 0, -S / 2, S / 2, top, S / 2, { pz: decal(`mcrate-front-${ck(col)}`, layers(labelFace(col, [236, 236, 230], st.theme === 'scifi' ? '' : `${10 + (st.v % 90)}`), bordered(col)), [S, top], 'metal-plate', col), ...(opening ? { py: plastic([30, 32, 34]) } : {}) });
      g.box(stripes(0.25), -S / 2 - 0.004, 0.08, -S / 2 - 0.004, S / 2 + 0.004, 0.18, S / 2 + 0.004, { py: null, ny: null });
      edges(g, frame, -S / 2, 0, -S / 2, S / 2, top, S / 2, 0.06);
      if (opening) hinge(g, [0, top, -S / 2], 'x', lid, () => g.box(body, -S / 2 - 0.02, top, -S / 2 - 0.02, S / 2 + 0.02, S + 0.01, S / 2 + 0.02));
    } else if (k === 'chest') {
      const W = 0.8;
      const H = 0.42;
      const D = 0.5;
      const planks = wood(0.45, st.color);
      const iron = darkMetal(st, 0.3);
      const goldM = metal(C.gold, 0.2);
      g.box(planks, -W / 2, 0, -D / 2, W / 2, H, D / 2, { py: plastic([40, 30, 22]) });
      for (const x of [-0.27, 0.27]) {
        g.box(iron, x - 0.03, 0, D / 2, x + 0.03, H, D / 2 + 0.012);
        g.box(iron, x - 0.03, 0, -D / 2 - 0.012, x + 0.03, H, -D / 2);
      }
      if (opening || st.open) g.at(move(0, H - 0.08, 0), () => g.blob(goldM, 0.28, (d) => (d[1] > 0 ? 0.42 + 0.05 * Math.sin(d[0] * 11 + d[2] * 7) : 0.1), 1));
      hinge(g, [0, H, -D / 2], 'x', st.open && !c.anim ? -112 : lid, () => {
        g.at(chain(move(0, H, 0), rotZ(90)), () => g.lathe(planks, [[D / 2, -W / 2], [D / 2, W / 2]], { segs: 8, arc: 180, start: 180, top: null, bottom: null }));
        halfDisc(g, planks, -W / 2, H, D / 2, -1);
        halfDisc(g, planks, W / 2, H, D / 2, 1);
        for (const x of [-0.27, 0.27]) g.at(chain(move(x, H, 0), rotZ(90)), () => g.lathe(iron, [[D / 2 + 0.012, -0.03], [D / 2 + 0.012, 0.03]], { segs: 8, arc: 180, start: 180, top: null, bottom: null }));
      });
      g.box(goldM, -0.06, H - 0.12, D / 2, 0.06, H + 0.02, D / 2 + 0.02, { pz: decal('lock', (p, w, h) => (p.rect(0, 0, w, h, C.gold), p.rect(Math.floor(w / 2) - 1, Math.round(h * 0.35), 2, Math.max(2, Math.round(h * 0.35)), [30, 20, 10])), [0.12, 0.14], undefined, C.gold) });
    } else if (k === 'cardboard') {
      const W = 0.7;
      const H = 0.48;
      const D = 0.5;
      const card = plastic(st.color ?? [176, 136, 86], 0.09);
      const tape = plastic([206, 182, 128], 0.03);
      g.box(card, -W / 2, 0, -D / 2, W / 2, H, D / 2, {
        pz: decal(`box-label-${st.v % 3}`, (p, w, h, rng) => {
          p.rect(0, 0, w, h, st.color ?? [176, 136, 86]);
          p.rect(Math.round(w * 0.1), Math.round(h * 0.15), Math.round(w * 0.3), Math.round(h * 0.25), [234, 230, 214]);
          for (let y = Math.round(h * 0.2); y < h * 0.36; y += 2) p.rect(Math.round(w * 0.13), y, Math.round(w * 0.22 * rng.range(0.5, 1)), 1, [90, 90, 90]);
          const ax = Math.round(w * 0.75);
          p.line(ax, Math.round(h * 0.5), ax, Math.round(h * 0.2), [40, 30, 20]);
          p.line(ax - 2, Math.round(h * 0.26), ax, Math.round(h * 0.2), [40, 30, 20]);
          p.line(ax + 2, Math.round(h * 0.26), ax, Math.round(h * 0.2), [40, 30, 20]);
        }, [W, H]),
        ...(opening || st.open ? { py: plastic([60, 46, 30]) } : {}),
      });
      if (opening || st.open) {
        const a = st.open && !c.anim ? 1 : ease(c.t);
        hinge(g, [0, H, D / 2], 'x', 200 * a, () => g.box(card, -W / 2, H, D / 2 - D / 2, W / 2, H + 0.006, D / 2));
        hinge(g, [0, H, -D / 2], 'x', -200 * a, () => g.box(card, -W / 2, H, -D / 2, W / 2, H + 0.006, 0));
      } else {
        g.box(tape, -W / 2 - 0.002, H, -0.05, W / 2 + 0.002, H + 0.004, 0.05);
        g.box(tape, -0.05, H - 0.14, D / 2, 0.05, H + 0.004, D / 2 + 0.004);
      }
    } else {
      const col: RGB = st.color ?? C.olive;
      const W = 1.0;
      const H = 0.5;
      const D = 0.6;
      const body = mat(`mil-crate-${ck(col)}`, { base: 'wood-planks', color: col, keep: 0.12, repeat: 0.5 });
      const top = opening ? H - 0.07 : H;
      g.box(body, -W / 2, 0, -D / 2, W / 2, top, D / 2, { pz: decal(`mil-front-${ck(col)}`, labelFace(col, [232, 228, 210], pick(['SUPPLY', 'AMMO', 'RATIONS'], st.v)), [W, top], 'wood-planks', col), ...(opening ? { py: plastic([30, 30, 26]) } : {}) });
      if (opening) hinge(g, [0, top, -D / 2], 'x', lid, () => g.box(body, -W / 2, top, -D / 2, W / 2, H, D / 2));
      for (const x of [-W / 2, W / 2 - 0.08]) for (const z of [-D / 2 - 0.004, D / 2 - 0.076]) g.box(darkMetal(st, 0.3), x, 0, z, x + 0.08, 0.08, z + 0.08);
      for (const sx of [-1, 1]) g.at(chain(move(sx * (W / 2 + 0.01), H * 0.55, 0), rotZ(90)), () => torus(g, mat('rope', { base: 'fabric', color: [180, 160, 110], keep: 0.2, repeat: 0.1 }), 0.07, 0.012, 8, 4, 180, 90 + sx * 90));
    }
  },
};

// ---------------------------------------------------------------- containers

const container: Family = {
  kinds: ['cargo', 'dumpster', 'tote'],
  pick: [
    [/\b(dumpster|skip|bin|trash)\b/, 'dumpster'],
    [/\b(tote|plastic|storage box)\b/, 'tote'],
    [/\b(shipping|cargo)\b/, 'cargo'],
  ],
  anims: ['open'],
  build(c) {
    const { g, st } = c;
    const a = ease(c.t);
    if (c.kind === 'cargo') {
      const col: RGB = st.color ?? pick([[160, 50, 36], [40, 84, 140], [52, 110, 60], [196, 120, 40]] as RGB[], st.v);
      const L = 2.0;
      const H = 1.25;
      const D = 1.25;
      const ribs = mat(`cont-${ck(col)}`, { base: 'corrugated', color: col, keep: 0.12, repeat: 0.6 });
      const frame = steel(st, 0.5, shadeOf(col, 0.6));
      g.box(ribs, -L / 2, 0, -D / 2, L / 2 - 0.03, H, D / 2, { px: plastic([22, 22, 24]) });
      edges(g, frame, -L / 2, 0, -D / 2, L / 2, H, D / 2, 0.08);
      for (const [zh, sgn] of [
        [-D / 2 + 0.04, 1],
        [D / 2 - 0.04, -1],
      ] as [number, number][]) {
        hinge(g, [L / 2, 0, zh], 'y', sgn * 105 * a, () => {
          const z0 = zh;
          const z1 = zh + sgn * (D / 2 - 0.04);
          g.box(ribs, L / 2 - 0.03, 0.06, Math.min(z0, z1), L / 2, H - 0.06, Math.max(z0, z1));
          for (const f of [0.3, 0.7]) rod(g, steel(st, 0.3), [L / 2 + 0.02, 0.1, z0 + (z1 - z0) * f], [L / 2 + 0.02, H - 0.1, z0 + (z1 - z0) * f], 0.018, 6);
        });
      }
    } else if (c.kind === 'dumpster') {
      const col: RGB = st.color ?? pick([[52, 100, 60], [40, 70, 130]] as RGB[], st.v);
      const body = painted(col, st, 0.7);
      g.box(body, -0.7, 0.12, -0.45, 0.7, 1.0, 0.45, { py: plastic([20, 20, 20]) });
      for (const z of [-0.47, 0.47]) g.box(darkMetal(st, 0.4), -0.72, 0.6, z - 0.02, 0.72, 0.66, z + 0.02);
      hinge(g, [0, 1.0, -0.45], 'x', -100 * a, () => g.at(chain(move(0, 1.0, -0.45), rotX(6), move(0, -1.0, 0.45)), () => g.box(plastic([30, 30, 32], 0.05), -0.72, 1.0, -0.46, 0.72, 1.05, 0.47)));
      for (const x of [-0.6, 0.6]) for (const z of [-0.35, 0.35]) caster(g, rubber, x, z, 0.06);
    } else {
      const col: RGB = st.color ?? pick([[50, 90, 160], [200, 200, 196], [60, 60, 64]] as RGB[], st.v);
      const body = plastic(col, 0.04);
      g.at(scale(1.4, 1, 1), () => g.lathe(body, [[0.24, 0], [0.3, 0.34]], { segs: 4, smooth: false, start: 45, top: null }));
      hinge(g, [0, 0.34, -0.21], 'x', -105 * a, () => g.at(chain(move(0, 0.34, 0), scale(1.4, 1, 1)), () => g.lathe(plastic(shadeOf(col, 0.8), 0.04), [[0.32, 0], [0.32, 0.03], [0.28, 0.05]], { segs: 4, smooth: false, start: 45, top: plastic(shadeOf(col, 0.8)) })));
      for (const sx of [-1, 1]) g.block(plastic(shadeOf(col, 0.7)), sx * 0.4, 0.24, 0, 0.03, 0.05, 0.16);
    }
  },
};

// ---------------------------------------------------------------- construction

const construction: Family = {
  kinds: ['sawhorse', 'cones', 'spool', 'mixer'],
  pick: [
    [/\b(cones?|traffic)\b/, 'cones'],
    [/\b(spool|cable|reel|drum of)\b/, 'spool'],
    [/\b(mixer|cement|concrete mixer)\b/, 'mixer'],
    [/\b(sawhorse|barricade|road ?block)\b/, 'sawhorse'],
  ],
  anims: ['flicker', 'spin'],
  build(c) {
    const { g, st } = c;
    if (c.kind === 'sawhorse') {
      const board = mat('saw-board', { base: 'hazard-stripes', color: st.color ?? [230, 110, 30], keep: 0.5, repeat: 0.35 });
      g.box(board, -0.65, 0.62, -0.02, 0.65, 0.84, 0.02);
      const legM = wood(0.4, [190, 170, 130]);
      for (const x of [-0.5, 0.5]) for (const z of [-1, 1]) bar(g, legM, [x, 0.86, 0], [x + (x < 0 ? -0.06 : 0.06), 0, z * 0.32], 0.05, 0.05);
      g.at(move(-0.5, 0.86, 0), () => {
        g.cyl(plastic([40, 40, 40]), 0.05, 0, 0.04, 8);
        g.at(move(0, 0.04, 0), () => g.ball(glow([255, 170, 40], 0.4 + 0.8 * c.light), 0.06, 0.03, 8, 5));
      });
    } else if (c.kind === 'cones') {
      const orange = plastic(st.color ?? [240, 110, 30], 0.04);
      const white = plastic([240, 240, 236], 0.03);
      const cone = (x: number, z: number, h: number, tilt = 0) =>
        g.at(chain(move(x, 0, z), rotZ(tilt)), () => {
          g.block(orange, 0, 0, 0, 0.36 * h, 0.04 * h, 0.36 * h);
          g.lathe(orange, [[0.14 * h, 0.04 * h], [0.11 * h, 0.3 * h]], { segs: 12, bottom: null, top: null });
          g.lathe(white, [[0.11 * h, 0.3 * h], [0.085 * h, 0.44 * h]], { segs: 12, bottom: null, top: null });
          g.lathe(orange, [[0.085 * h, 0.44 * h], [0.03 * h, 0.7 * h], [0.025 * h, 0.72 * h], [0, 0.72 * h]], { segs: 12, bottom: null });
        });
      cone(-0.2, -0.1, 1);
      cone(0.22, -0.05, 0.9);
      cone(0.02, 0.25, 0.8);
    } else if (c.kind === 'spool') {
      const discs = wood(0.4, [170, 130, 84]);
      const turn = c.anim === 'spin' ? c.t * 90 : 0;
      g.at(chain(move(0, 0.48, 0), rotX(turn), rotZ(90)), () => {
        for (const y of [-0.32, 0.27]) g.cyl(discs, 0.48, y, y + 0.05, 16, { top: decal('spool-end', (p, w, h) => (p.rect(0, 0, w, h, [168, 128, 82]), p.ring(w / 2, h / 2, w * 0.12, w * 0.16, [80, 60, 40]), p.disc(w / 2, h / 2, w * 0.08, [30, 24, 18]), p.rect(Math.round(w * 0.2), Math.round(h * 0.3), 2, 2, [60, 50, 40]), p.rect(Math.round(w * 0.7), Math.round(h * 0.6), 2, 2, [60, 50, 40])), [0.96, 0.96], undefined, [168, 128, 82]), bottom: discs });
        g.cyl(plastic([30, 30, 32], 0.08), 0.33, -0.27, 0.27, 16, { top: null, bottom: null });
      });
    } else {
      const drum = painted(st.color ?? [222, 120, 30], st, 0.4);
      const frameM = darkMetal(st, 0.4);
      bar(g, frameM, [-0.45, 0.25, 0], [0.4, 0.25, 0], 0.06);
      bar(g, frameM, [0.35, 0.25, 0], [0.35, 0.7, 0], 0.06);
      for (const z of [-0.3, 0.3]) wheel(g, rubber, steel(st, 0.2), [-0.4, 0.2, z], 0.2, 0.08);
      bar(g, frameM, [-0.4, 0.2, -0.3], [-0.4, 0.2, 0.3], 0.04);
      bar(g, frameM, [0.4, 0.25, 0], [0.7, 0.05, 0], 0.05);
      const spin = c.anim === 'spin' ? c.t * 90 : 0;
      g.at(chain(move(0.05, 0.7, 0), rotZ(55), rotY(spin)), () => {
        g.lathe(drum, [[0.1, -0.35], [0.33, -0.2], [0.36, 0.05], [0.28, 0.3], [0.17, 0.42]], { segs: 12, top: plastic([30, 26, 22]), bottom: drum });
        for (let k = 0; k < 4; k++) g.at(rotY(k * 90), () => g.box(darkMetal(st, 0.3), -0.02, -0.15, 0.33, 0.02, 0.2, 0.37));
      });
    }
  },
};

// ---------------------------------------------------------------- barrels

const DRUM: [number, number][] = [
  [0.285, 0],
  [0.3, 0.02],
  [0.3, 0.28],
  [0.315, 0.29],
  [0.3, 0.3],
  [0.3, 0.57],
  [0.315, 0.58],
  [0.3, 0.59],
  [0.3, 0.86],
  [0.285, 0.88],
];
const KEG: [number, number][] = [
  [0.25, 0],
  [0.28, 0.12],
  [0.3, 0.3],
  [0.305, 0.44],
  [0.3, 0.58],
  [0.28, 0.76],
  [0.25, 0.88],
];
const kegR = (y: number) => {
  for (let i = 0; i + 1 < KEG.length; i++) if (y <= KEG[i + 1][1]) return KEG[i][0] + ((KEG[i + 1][0] - KEG[i][0]) * (y - KEG[i][1])) / (KEG[i + 1][1] - KEG[i][1]);
  return KEG[KEG.length - 1][0];
};

const barrel: Family = {
  kinds: ['drum', 'explosive', 'toxic', 'wood', 'oil'],
  pick: [
    [/\b(wood|wooden|keg|cask|ale|wine|medieval|pirate)\b/, 'wood'],
    [/\b(toxic|radioactive|nuclear|nukage|slime|waste|biohazard|chemical|acid|glow\w*)\b/, 'toxic'],
    [/\b(explosive|exploding|fuel|flammable|red|tnt|danger)\b/, 'explosive'],
    [/\boil\b/, 'oil'],
  ],
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    const lean = st.broken ? 5 : 0;
    g.at(chain(rotZ(lean), scale(st.condition === 'destroyed' ? 0.94 : 1, 1, 1)), () => {
      if (c.kind === 'wood') {
        const staves = mat(`staves-${st.v % 2}`, { base: 'wood-planks', turn: true, repeat: 0.45, ...(st.color ? { color: st.color, keep: 0.4 } : {}) });
        g.lathe(staves, KEG, { segs: 14, smoothProfile: true, top: wood(0.6), bottom: wood(0.6) });
        const iron = darkMetal(st, 0.3);
        for (const [y0, y1] of [
          [0.05, 0.1],
          [0.25, 0.3],
          [0.58, 0.63],
          [0.78, 0.83],
        ])
          g.lathe(iron, [[kegR(y0) + 0.008, y0], [kegR(y1) + 0.008, y1]], { segs: 14, top: null, bottom: null });
        g.at(chain(move(0, 0.44, kegR(0.44)), rotX(90)), () => g.cyl(wood(0.2, [90, 60, 36]), 0.03, 0, 0.02, 8));
        return;
      }
      const toxic = c.kind === 'toxic';
      const col: RGB = st.color ?? (c.kind === 'explosive' ? [186, 38, 28] : toxic ? [96, 112, 66] : c.kind === 'oil' ? [44, 42, 44] : pick([[40, 80, 160], [70, 100, 70], [130, 132, 138]] as RGB[], Math.floor(st.v / 3)));
      const body = c.kind === 'oil' || st.rust ? mat(`drum-rust-${ck(col)}`, { base: 'rusted-metal', color: col, keep: 0.45, repeat: 0.5 }) : mat(`drum-paint-${ck(col)}`, { color: col, grain: 0.07 });
      const lidM = decal(`drum-lid-${ck(col)}`, (p, w, h) => {
        p.disc(w / 2, h / 2, w / 2, shadeOf(col, 0.9));
        p.ring(w / 2, h / 2, w / 2 - Math.max(1.5, w * 0.08), w / 2 - Math.max(0.5, w * 0.04), shadeOf(col, 0.6));
        p.disc(w * 0.3, h * 0.35, Math.max(1, w * 0.07), [60, 60, 60]);
        p.disc(w * 0.72, h * 0.62, Math.max(0.8, w * 0.04), [60, 60, 60]);
      }, [0.6, 0.6], undefined, col);
      g.lathe(body, DRUM, { segs: 16, top: toxic ? null : lidM, bottom: body });
      const band: Painter =
        c.kind === 'explosive'
          ? hazardFace(col, [240, 200, 40], 'flame')
          : toxic
            ? hazardFace(col, [235, 200, 40], 'radiation')
            : labelFace(col, [236, 236, 230], c.kind === 'oil' ? 'OIL' : pick(['FUEL', 'H2O', 'N2', 'CO2'], st.v));
      g.lathe(decal(`drum-band-${c.kind}-${ck(col)}`, band, [1.9, 0.21], undefined, col), [[0.302, 0.33], [0.302, 0.54]], { segs: 16, top: null, bottom: null });
      if (toxic) {
        const goo = glow(st.color ? mixRGB(st.color, [255, 255, 255], 0.2) : C.toxic, 0.65 + 0.5 * c.light);
        g.lathe(lidM, [[0.29, 0.86], [0.26, 0.865]], { segs: 16, top: null, bottom: null });
        g.lathe(goo, [[0.27, 0.85], [0.27, 0.875], [0.2, 0.89], [0, 0.895]], { segs: 16, smoothProfile: true, bottom: null });
        for (const [x, l] of [
          [-0.1, 0.22],
          [0.06, 0.12],
          [0.15, 0.3],
        ])
          g.at(rotY(x * 120), () => g.box(goo, -0.022, 0.86 - l, 0.296, 0.022, 0.87, 0.312));
        g.at(move(0.08, 0.9, 0.05), () => g.ball(goo, 0.03, 0, 6, 4));
      }
    });
  },
};

// ---------------------------------------------------------------- tables and desks

function crt(g: Geo, c: Ctx, x: number, y: number, z: number, s = 1, yaw = 0): void {
  const shell = plastic(c.st.color ?? (c.st.theme === 'scifi' ? [170, 176, 186] : [196, 188, 166]), 0.04);
  g.at(chain(move(x, y, z), rotY(yaw), scale(s)), () => {
    g.cyl(shell, 0.12, 0, 0.03, 10);
    g.block(shell, 0, 0.03, 0, 0.08, 0.04, 0.08);
    g.box(shell, -0.2, 0.07, 0.0, 0.2, 0.43, 0.08);
    g.box(shadeOf(c.st.color ?? [196, 188, 166], 0.85) ? plastic(shadeOf(c.st.color ?? [196, 188, 166], 0.85), 0.04) : shell, -0.15, 0.1, -0.24, 0.15, 0.4, 0.0);
    g.box(screen(c, 0.32, 0.28, 'text', 'crt'), -0.16, 0.11, 0.08, 0.16, 0.39, 0.088);
    g.block(plastic([60, 200, 80]), 0.15, 0.085, 0.082, 0.015, 0.012, 0.006);
  });
}

function keyboard(g: Geo, x: number, y: number, z: number, w = 0.44): void {
  g.at(chain(move(x, y, z), rotX(5)), () => g.box(plastic([190, 184, 168], 0.04), -w / 2, 0, -0.08, w / 2, 0.03, 0.08, { py: decal(`keys-${w}`, keysFace, [w, 0.16]) }));
}

const table: Family = {
  kinds: ['table', 'round', 'lab', 'desk', 'officedesk', 'workbench'],
  pick: [
    [/\b(round|cafe|café|bistro)\b/, 'round'],
    [/\b(lab|laboratory|science|steel table)\b/, 'lab'],
    [/\b(workbench|work bench|garage|bench vise)\b/, 'workbench'],
    [/\b(office desk|computer desk)\b/, 'officedesk'],
    [/\bdesk\b/, 'desk'],
  ],
  build(c) {
    const { g, st } = c;
    const woodTop = st.metal ? steel(st, 0.6) : wood(0.6, st.color);
    if (c.kind === 'table') {
      const W = 1.3;
      const D = 0.8;
      const H = 0.74;
      g.box(woodTop, -W / 2, H - 0.06, -D / 2, W / 2, H, D / 2);
      legs(g, woodTop, W, D, H - 0.06, 0.07, 0.05);
      g.box(woodTop, -W / 2 + 0.06, H - 0.16, D / 2 - 0.08, W / 2 - 0.06, H - 0.06, D / 2 - 0.06);
      g.box(woodTop, -W / 2 + 0.06, H - 0.16, -D / 2 + 0.06, W / 2 - 0.06, H - 0.06, -D / 2 + 0.08);
      if (c.rng.chance(0.7)) g.at(move(c.rng.range(-0.4, 0.2), H, c.rng.range(-0.15, 0.15)), () => (g.cyl(plastic(pick([C.white, [180, 60, 40], [60, 90, 150]] as RGB[], st.v)), 0.045, 0, 0.1, 10, { top: plastic([50, 30, 20]) }), g.at(chain(move(0.06, 0.05, 0), rotX(90)), () => torus(g, plastic(C.white), 0.025, 0.008, 8, 4))));
      if (c.rng.chance(0.6)) g.at(chain(move(0.3, H, 0.05), rotY(c.rng.range(-30, 30))), () => g.box(plastic([232, 228, 212]), -0.11, 0, -0.15, 0.11, 0.008, 0.15, { py: decal('table-paper', paperFace(), [0.22, 0.3]) }));
    } else if (c.kind === 'round') {
      g.cyl(woodTop, 0.55, 0.71, 0.76, 16);
      g.cyl(darkMetal(st, 0.3), 0.045, 0.04, 0.71, 8);
      g.cyl(darkMetal(st, 0.3), 0.3, 0, 0.04, 12);
      if (c.rng.chance(0.7)) g.at(move(0.12, 0.76, 0.1), () => g.lathe(glass([200, 220, 230], 0.6), [[0.03, 0], [0.04, 0.12]], { segs: 8, top: null }));
    } else if (c.kind === 'lab') {
      const top = steel(st, 0.6, [176, 180, 186]);
      const W = 1.4;
      const D = 0.7;
      const H = 0.9;
      g.box(top, -W / 2, H - 0.05, -D / 2, W / 2, H, D / 2);
      legs(g, steel(st, 0.4), W, D, H - 0.05, 0.05, 0.03);
      g.box(steel(st, 0.5), -W / 2 + 0.04, 0.18, -D / 2 + 0.04, W / 2 - 0.04, 0.21, D / 2 - 0.04);
      for (const [x, col] of [
        [-0.45, C.toxic],
        [-0.2, [80, 160, 255]],
        [0.35, [230, 70, 200]],
      ] as [number, RGB][]) {
        g.at(move(x, H, c.rng.range(-0.1, 0.1)), () => {
          g.cyl(glow(col, 0.7 * c.light + 0.3), 0.055, 0, 0.1, 10);
          g.lathe(glass([210, 230, 240], 0.5), [[0.06, 0], [0.06, 0.16], [0.07, 0.17]], { segs: 10, top: null });
        });
      }
      g.at(move(0.1, H, -0.1), () => {
        g.block(plastic([40, 40, 44]), 0, 0, 0, 0.14, 0.03, 0.18);
        bar(g, plastic([40, 40, 44]), [0, 0.03, -0.06], [0, 0.3, -0.02], 0.04);
        bar(g, plastic([200, 200, 200]), [0, 0.3, -0.04], [0, 0.18, 0.06], 0.035);
      });
    } else if (c.kind === 'desk' || c.kind === 'officedesk') {
      const office = c.kind === 'officedesk';
      const W = 1.4;
      const D = 0.72;
      const H = 0.75;
      const m = office ? painted(st.color ?? [124, 128, 132], st, 0.6) : woodTop;
      g.box(m, -W / 2, H - 0.04, -D / 2, W / 2, H, D / 2);
      const pedestal = (x0: number, x1: number) => {
        g.box(m, x0, 0, -D / 2 + 0.02, x1, H - 0.04, D / 2 - 0.02);
        for (let i = 0; i < 3; i++) {
          const y = 0.04 + i * 0.22;
          g.box(m, x0 + 0.02, y, D / 2 - 0.02, x1 - 0.02, y + 0.2, D / 2);
          g.block(office ? DARK : metal(C.brass, 0.1), (x0 + x1) / 2, y + 0.12, D / 2, 0.1, 0.02, 0.025);
        }
      };
      pedestal(-W / 2, -W / 2 + 0.42);
      if (office) pedestal(W / 2 - 0.42, W / 2);
      else g.box(m, W / 2 - 0.05, 0, -D / 2 + 0.02, W / 2, H - 0.04, D / 2 - 0.02);
      g.box(m, -W / 2 + 0.42, 0.3, -D / 2 + 0.02, W / 2 - 0.05, H - 0.04, -D / 2 + 0.05);
      if (office) {
        crt(g, c, 0.1, H, -0.12, 0.9, 8);
        keyboard(g, 0.05, H, 0.2, 0.4);
      } else {
        g.at(chain(move(0.3, H, 0.05), rotY(12)), () => g.box(plastic([232, 228, 212]), -0.11, 0, -0.15, 0.11, 0.008, 0.15, { py: decal('desk-paper', paperFace(), [0.22, 0.3]) }));
        g.at(move(-0.15, H, -0.15), () => {
          g.cyl(darkMetal(st, 0.2), 0.07, 0, 0.02, 8);
          rod(g, darkMetal(st, 0.2), [0, 0.02, 0], [0.05, 0.3, 0], 0.012, 6);
          g.at(chain(move(0.05, 0.3, 0), rotZ(-120)), () => g.lathe(painted([40, 90, 60], st, 0.2), [[0.0, 0], [0.09, 0.12]], { segs: 10, top: null }));
        });
      }
    } else {
      const W = 1.5;
      const D = 0.7;
      const H = 0.85;
      const top = wood(0.6, [150, 112, 70]);
      const frame = painted(st.color ?? [70, 90, 120], st, 0.4);
      g.box(top, -W / 2, H - 0.08, -D / 2, W / 2, H, D / 2);
      legs(g, frame, W, D, H - 0.08, 0.06, 0.03);
      g.box(top, -W / 2 + 0.04, 0.15, -D / 2 + 0.05, W / 2 - 0.04, 0.18, D / 2 - 0.05);
      g.block(painted([60, 70, 90], st, 0.2), W / 2 - 0.18, H, D / 2 - 0.1, 0.16, 0.1, 0.12);
      g.block(steel(st, 0.2), W / 2 - 0.18, H + 0.1, D / 2 - 0.1, 0.2, 0.04, 0.05);
      rod(g, steel(st, 0.2), [W / 2 - 0.18, H + 0.05, D / 2 - 0.04], [W / 2 - 0.18, H + 0.05, D / 2 + 0.12], 0.01, 6);
      g.block(painted([190, 36, 30], st, 0.3), -0.2, 0.18, 0, 0.45, 0.2, 0.25);
      g.at(chain(move(-0.3, H + 0.01, 0.1), rotY(30)), () => g.box(steel(st, 0.2), -0.12, 0, -0.012, 0.12, 0.012, 0.012));
    }
  },
};

// ---------------------------------------------------------------- chairs and benches

const chair: Family = {
  kinds: ['office', 'wood', 'folding'],
  pick: [
    [/\b(office|swivel|desk chair|computer chair)\b/, 'office'],
    [/\b(folding|metal|plastic|school)\b/, 'folding'],
    [/\b(wood|wooden|kitchen|dining|old)\b/, 'wood'],
  ],
  anims: ['spin'],
  yaw: -35,
  build(c) {
    const { g, st } = c;
    if (c.kind === 'office') {
      const seat = cloth(st.color ?? pick([[40, 40, 44], [60, 70, 110], [110, 40, 36]] as RGB[], st.v), 0.3);
      const frame = plastic([40, 40, 42], 0.03);
      for (let k = 0; k < 5; k++)
        g.at(rotY(k * 72 + 18), () => {
          bar(g, frame, [0, 0.07, 0], [0, 0.05, 0.3], 0.045, 0.03);
          caster(g, rubber, 0, 0.3, 0.035);
        });
      g.cyl(steel(st, 0.2), 0.03, 0.07, 0.42, 8);
      g.at(rotY(c.anim === 'spin' ? c.t * 360 : 0), () => {
        g.box(seat, -0.25, 0.42, -0.24, 0.25, 0.5, 0.24);
        g.at(chain(move(0, 0.5, -0.24), rotX(-8)), () => {
          g.box(frame, -0.03, 0, -0.03, 0.03, 0.15, 0.0);
          g.box(seat, -0.23, 0.12, -0.05, 0.23, 0.6, 0.02);
        });
        for (const sx of [-1, 1]) {
          bar(g, frame, [sx * 0.24, 0.5, 0.05], [sx * 0.24, 0.66, 0.05], 0.03);
          g.box(frame, sx * 0.24 - 0.03, 0.66, -0.12, sx * 0.24 + 0.03, 0.69, 0.14);
        }
      });
    } else if (c.kind === 'wood') {
      const m = wood(0.4, st.color);
      const H = 0.46;
      legs(g, m, 0.44, 0.42, H, 0.045, 0);
      g.box(m, -0.24, H, -0.23, 0.24, H + 0.04, 0.23);
      for (const sx of [-1, 1]) g.box(m, sx * 0.2 - 0.022, H, -0.21, sx * 0.2 + 0.022, 1.0, -0.17);
      for (const y of [0.62, 0.76, 0.9]) g.box(m, -0.2, y, -0.205, 0.2, y + 0.06, -0.18);
      for (const sx of [-1, 1]) g.box(m, sx * 0.2 - 0.015, 0.14, -0.19, sx * 0.2 + 0.015, 0.17, 0.19);
    } else {
      const tube = steel(st, 0.3, [150, 152, 158]);
      const panel = plastic(st.color ?? pick([[60, 60, 64], [150, 40, 36], [40, 90, 150]] as RGB[], st.v), 0.05);
      for (const sx of [-1, 1]) {
        bar(g, tube, [sx * 0.2, 0, 0.22], [sx * 0.2, 0.92, -0.2], 0.03);
        bar(g, tube, [sx * 0.2, 0, -0.22], [sx * 0.2, 0.46, 0.18], 0.03);
      }
      g.box(panel, -0.22, 0.44, -0.2, 0.22, 0.47, 0.2);
      g.at(chain(move(0, 0.62, -0.15), rotX(-15)), () => g.box(panel, -0.22, 0, -0.015, 0.22, 0.26, 0.015));
    }
  },
};

const bench: Family = {
  kinds: ['park', 'gym', 'pew'],
  pick: [
    [/\b(park|garden|street)\b/, 'park'],
    [/\b(gym|locker room|plank|simple)\b/, 'gym'],
    [/\b(pew|church|chapel)\b/, 'pew'],
  ],
  build(c) {
    const { g, st } = c;
    const m = wood(0.5, st.color);
    if (c.kind === 'park') {
      const iron = darkMetal(st, 0.3);
      for (const z of [-0.14, 0.0, 0.14]) g.box(m, -0.75, 0.42, z - 0.055, 0.75, 0.46, z + 0.055);
      g.at(chain(move(0, 0.48, -0.24), rotX(-12)), () => {
        for (const y of [0.1, 0.26]) g.box(m, -0.75, y, -0.02, 0.75, y + 0.11, 0.02);
      });
      for (const x of [-0.62, 0.62])
        g.at(chain(move(x, 0, 0), rotY(90)), () =>
          g.extrude(iron, [[0.24, 0], [0.18, 0], [0.12, 0.38], [-0.2, 0.4], [-0.22, 0], [-0.28, 0], [-0.26, 0.42], [-0.2, 0.44], [0.2, 0.44], [0.32, 0.86], [0.28, 0.88], [0.17, 0.48], [0.18, 0.4]], -0.025, 0.025),
        );
    } else if (c.kind === 'gym') {
      g.box(m, -0.8, 0.42, -0.16, 0.8, 0.47, 0.16);
      for (const x of [-0.6, 0.6]) g.box(painted(st.color ?? [60, 80, 120], st, 0.3), x - 0.04, 0, -0.13, x + 0.04, 0.42, 0.13);
      g.box(painted(st.color ?? [60, 80, 120], st, 0.3), -0.6, 0.08, -0.02, 0.6, 0.12, 0.02);
    } else {
      g.box(m, -0.9, 0.42, -0.2, 0.9, 0.47, 0.2);
      g.at(chain(move(0, 0.42, -0.2), rotX(-8)), () => g.box(m, -0.9, 0, -0.04, 0.9, 0.62, 0));
      for (const x of [-0.92, 0.88])
        g.at(chain(move(x, 0, 0), rotY(90)), () => {
          const pts: [number, number][] = [
            [0.24, 0],
            [-0.26, 0],
            [-0.32, 1.02],
          ];
          for (let i = 0; i <= 5; i++) pts.push([-0.32 + 0.3 * Math.sin((i / 5) * (Math.PI / 2)), 1.02 - 0.1 * (1 - Math.cos((i / 5) * (Math.PI / 2)))]);
          pts.push([0.24, 0.6]);
          g.extrude(m, pts, 0, 0.04);
        });
    }
  },
};

// ---------------------------------------------------------------- lockers and cabinets

const locker: Family = {
  kinds: ['locker', 'single', 'triple', 'cabinet', 'cupboard', 'safe'],
  pick: [
    [/\b(filing|file cabinet|drawers?)\b/, 'cabinet'],
    [/\b(cupboard|wardrobe|armoire|kitchen)\b/, 'cupboard'],
    [/\b(safe|vault|strongbox)\b/, 'safe'],
    [/\b(single|one)\b/, 'single'],
    [/\b(row|bank|three|triple)\b/, 'triple'],
  ],
  anims: ['open'],
  build(c) {
    const { g, st } = c;
    const a = st.open && !c.anim ? 1 : ease(c.t);
    if (c.kind === 'locker' || c.kind === 'single' || c.kind === 'triple') {
      const n = c.kind === 'single' ? 1 : c.kind === 'triple' ? 3 : 2;
      const col: RGB = st.color ?? pick([[92, 112, 128], [70, 110, 80], [150, 140, 110], [140, 50, 40]] as RGB[], Math.floor(st.v / 3) + n);
      const body = painted(col, st, 0.6);
      const W = 0.42;
      const H = 1.85;
      const D = 0.5;
      const x0 = (-n * W) / 2;
      g.box(DARK, x0, 0, -D / 2 + 0.02, -x0, 0.08, D / 2 - 0.04);
      for (let i = 0; i < n; i++) {
        const xl = x0 + i * W;
        g.box(body, xl, 0.08, -D / 2, xl + W, H, D / 2 - 0.02, { pz: decal('locker-in', (p, w, h) => (p.rect(0, 0, w, h, [26, 28, 30]), p.rect(0, Math.round(h * 0.2), w, 2, [70, 72, 76])), [W, H]) });
        const swing = i === 0 ? -125 * a : st.broken && i === n - 1 ? -25 : 0;
        hinge(g, [xl + 0.01, 0, D / 2 - 0.02], 'y', swing, () => {
          g.box(body, xl + 0.01, 0.09, D / 2 - 0.02, xl + W - 0.01, H - 0.01, D / 2, { pz: decal(`locker-door-${ck(col)}-${i}`, lockerDoor(col, 10 + i + (st.v % 7) * 3), [W, H - 0.1], 'metal-plate', col) });
          g.block(DARK, xl + W - 0.07, H * 0.48, D / 2, 0.025, 0.12, 0.02);
        });
        if (i === 0 && a > 0) {
          g.box(steel(st, 0.3), xl + 0.02, H * 0.75, -D / 2 + 0.02, xl + W - 0.02, H * 0.75 + 0.02, D / 2 - 0.04);
          g.at(move(xl + W / 2, H * 0.5, 0), () => g.blob(cloth(pick([[60, 70, 110], [110, 60, 40]] as RGB[], st.v), 0.2), 0.16, (d) => (d[1] > 0 ? 1.4 : 1.6) * (Math.abs(d[2]) > 0.5 ? 0.45 : 1), 1));
        }
      }
      g.box(body, x0 - 0.01, H, -D / 2, -x0 + 0.01, H + 0.03, D / 2 + 0.005);
    } else if (c.kind === 'cabinet') {
      const col: RGB = st.color ?? pick([[120, 126, 130], [150, 140, 116], [80, 90, 80]] as RGB[], Math.floor(st.v / 3));
      const body = painted(col, st, 0.6);
      const W = 0.5;
      const H = 1.32;
      const D = 0.62;
      g.box(body, -W / 2, 0, -D / 2, W / 2, H, D / 2);
      for (let i = 0; i < 4; i++) {
        const y = 0.04 + i * 0.32;
        const out = i === 3 ? 0.42 * a : st.broken && i === 1 ? 0.12 : 0;
        g.at(move(0, 0, out), () => {
          g.box(body, -W / 2 + 0.02, y, D / 2, W / 2 - 0.02, y + 0.3, D / 2 + 0.015, { pz: decal(`drawer-${ck(col)}`, (p, w, h) => (p.rect(0, 0, w, h, col), p.rect(Math.round(w * 0.38), Math.round(h * 0.18), Math.round(w * 0.24), Math.max(2, Math.round(h * 0.12)), [220, 216, 200]), bordered(col)(p, w, h, null as unknown as Rng, 0)), [W, 0.3], 'metal-plate', col) });
          g.block(steel(st, 0.2), 0, y + 0.15, D / 2 + 0.015, 0.14, 0.025, 0.025);
          if (out > 0) {
            g.box(body, -W / 2 + 0.03, y + 0.02, D / 2 - 0.5, -W / 2 + 0.04, y + 0.26, D / 2);
            g.box(body, W / 2 - 0.04, y + 0.02, D / 2 - 0.5, W / 2 - 0.03, y + 0.26, D / 2);
            g.box(plastic([220, 214, 190], 0.05), -W / 2 + 0.04, y + 0.02, D / 2 - 0.48, W / 2 - 0.04, y + 0.22, D / 2 - 0.02, { py: decal('files-top', (p, w, h) => { for (let x = 0; x < w; x += 2) p.rect(x, 0, 1, h, x % 6 === 0 ? [214, 184, 112] : [232, 226, 206]); }, [W, 0.46]) });
          }
        });
      }
    } else if (c.kind === 'cupboard') {
      const m = wood(0.5, st.color);
      const W = 1.0;
      const H = 1.8;
      const D = 0.5;
      g.box(m, -W / 2, 0.08, -D / 2, W / 2, H, D / 2 - 0.02, { pz: decal('cup-in', (p, w, h) => (p.rect(0, 0, w, h, [30, 22, 16]), p.rect(0, Math.round(h * 0.35), w, 2, [80, 60, 40]), p.rect(0, Math.round(h * 0.65), w, 2, [80, 60, 40])), [W, H]) });
      g.box(m, -W / 2 - 0.03, H, -D / 2 - 0.02, W / 2 + 0.03, H + 0.06, D / 2 + 0.03);
      for (const x of [-W / 2 + 0.04, W / 2 - 0.04]) for (const z of [-D / 2 + 0.04, D / 2 - 0.06]) g.block(m, x, 0, z, 0.06, 0.08, 0.06);
      for (const sx of [-1, 1]) {
        const xh = sx * (W / 2 - 0.005);
        hinge(g, [xh, 0, D / 2 - 0.02], 'y', sx * -100 * a, () => {
          const x0 = sx < 0 ? -W / 2 + 0.005 : 0.003;
          const x1 = sx < 0 ? -0.003 : W / 2 - 0.005;
          g.box(m, x0, 0.1, D / 2 - 0.02, x1, H - 0.02, D / 2 + 0.005, { pz: decal(`cup-door-${st.v % 2}`, (p, w, h) => { bordered([120, 84, 50], 1.5)(p, w, h, null as unknown as Rng, 0); const mm = Math.round(w * 0.18); for (const [y0, y1] of [[0.08, 0.45], [0.55, 0.92]]) p.frame(mm, Math.round(h * y0), w - 2 * mm, Math.round(h * (y1 - y0)), [80, 54, 32], 1); }, [W / 2, H - 0.12], 'wood-planks', st.color ?? undefined) });
          g.at(move(sx < 0 ? x1 - 0.06 : x0 + 0.06, H * 0.5, D / 2 + 0.02), () => g.ball(metal(C.brass, 0.1), 0.022, 0, 6, 4));
        });
      }
    } else {
      const col: RGB = st.color ?? pick([[44, 60, 50], [40, 40, 44], [110, 110, 114]] as RGB[], st.v);
      const body = painted(col, st, 0.5);
      const W = 0.7;
      const H = 0.85;
      const D = 0.65;
      g.box(body, -W / 2, 0.04, -D / 2, W / 2, H, D / 2 - 0.06, { pz: plastic([20, 20, 22]) });
      g.box(DARK, -W / 2 + 0.03, 0, -D / 2 + 0.03, W / 2 - 0.03, 0.04, D / 2 - 0.1);
      if (a > 0) {
        const goldM = metal(C.gold, 0.2);
        for (const [x, y, z] of [
          [-0.12, 0.05, 0],
          [0.12, 0.05, 0],
          [0, 0.1, 0],
        ])
          g.at(move(x, y + 0.04, z), () => g.extrude(goldM, [[-0.1, 0], [0.1, 0], [0.08, 0.05], [-0.08, 0.05]], -0.04, 0.04));
      }
      hinge(g, [-W / 2 + 0.02, 0, D / 2 - 0.06], 'y', -100 * a, () => {
        g.box(body, -W / 2 + 0.02, 0.06, D / 2 - 0.06, W / 2 - 0.02, H - 0.02, D / 2);
        g.at(chain(move(-0.05, H * 0.6, D / 2), rotX(90)), () => g.cyl(decal('safe-dial', (p, w, h) => { p.disc(w / 2, h / 2, w / 2, [200, 200, 196]); for (let k = 0; k < 12; k++) { const an = (k / 12) * Math.PI * 2; p.set(Math.round(w / 2 + Math.cos(an) * w * 0.4), Math.round(h / 2 + Math.sin(an) * h * 0.4), [30, 30, 30]); } }, [0.15, 0.15], undefined, [200, 200, 196]), 0.075, 0, 0.03, 12, { bottom: null }));
        g.at(move(0.16, H * 0.45, D / 2 + 0.03), () => {
          g.at(rotX(90), () => g.cyl(steel(st, 0.2), 0.03, -0.03, 0.02, 8));
          for (let k = 0; k < 3; k++) g.at(rotZ(k * 120), () => bar(g, steel(st, 0.2), [0, 0, 0.0], [0, 0.11, 0.0], 0.018));
        });
      });
      for (const y of [0.2, 0.65]) g.at(move(-W / 2 + 0.02, y, D / 2 - 0.03), () => g.cyl(steel(st, 0.2), 0.02, 0, 0.08, 6));
    }
  },
};

// ---------------------------------------------------------------- shelves

const shelf: Family = {
  kinds: ['metal', 'bookcase'],
  pick: [
    [/\b(book|books|bookcase|bookshelf|library)\b/, 'bookcase'],
    [/\b(metal|steel|warehouse|storage|industrial)\b/, 'metal'],
  ],
  build(c) {
    const { g, st, rng } = c;
    if (c.kind === 'metal') {
      const post = painted(st.color ?? pick([[70, 90, 130], [140, 140, 140], [200, 120, 40]] as RGB[], st.v), st, 0.4);
      const deck = steel(st, 0.5);
      const W = 1.0;
      const D = 0.45;
      for (const x of [-W / 2, W / 2 - 0.04]) for (const z of [-D / 2, D / 2 - 0.04]) g.box(post, x, 0, z, x + 0.04, 1.8, z + 0.04);
      const ys = [0.08, 0.55, 1.02, 1.49, 1.77];
      for (const y of ys) g.box(deck, -W / 2, y, -D / 2, W / 2, y + 0.03, D / 2);
      for (const y of ys.slice(0, 4)) {
        let x = -W / 2 + 0.03;
        while (x < W / 2 - 0.12) {
          const w = rng.range(0.12, 0.3);
          if (x + w > W / 2 - 0.03) break;
          const kind = rng.int(0, 3);
          const h = rng.range(0.12, 0.38);
          if (kind < 2) g.box(plastic(pick([[176, 136, 86], [160, 120, 76], [120, 130, 140], [190, 60, 40]] as RGB[], rng.int(0, 3)), 0.08), x, y + 0.03, -D / 2 + 0.04, x + w, y + 0.03 + h, D / 2 - 0.06);
          else if (kind === 2) for (let k = 0; k < 2; k++) g.at(move(x + 0.05 + k * 0.08, y + 0.03, 0.05), () => g.cyl(plastic(pick([[200, 60, 40], [60, 140, 70], [220, 200, 60]] as RGB[], rng.int(0, 2))), 0.04, 0, 0.12, 8, { top: steel(st, 0.1) }));
          x += w + rng.range(0.01, 0.06);
        }
      }
    } else {
      const m = wood(0.5, st.color);
      const W = 1.0;
      const H = 1.9;
      const D = 0.35;
      for (const x of [-W / 2, W / 2 - 0.04]) g.box(m, x, 0, -D / 2, x + 0.04, H, D / 2);
      g.box(m, -W / 2, H - 0.04, -D / 2, W / 2, H, D / 2 + 0.01);
      g.box(m, -W / 2, 0, -D / 2, W / 2, 0.08, D / 2);
      g.box(m, -W / 2, 0, -D / 2, W / 2, H, -D / 2 + 0.02);
      const ys = [0.08, 0.52, 0.96, 1.4];
      for (const y of ys.slice(1)) g.box(m, -W / 2 + 0.04, y - 0.03, -D / 2, W / 2 - 0.04, y, D / 2);
      ys.forEach((y, i) => {
        const fillW = rng.range(0.6, 0.92) * (W - 0.08);
        const x0 = -W / 2 + 0.04 + (rng.chance(0.5) ? 0 : W - 0.08 - fillW);
        const h = rng.range(0.28, 0.36);
        g.box(plastic([60, 40, 30]), x0, y, -D / 2 + 0.03, x0 + fillW, y + h, D / 2 - 0.04, { pz: decal(`books-${i}`, booksFace, [fillW, h]) });
        const gap = x0 > -W / 2 + 0.1 ? -W / 2 + 0.06 : x0 + fillW + 0.02;
        if (rng.chance(0.7)) g.at(chain(move(gap + 0.12, y, 0), rotZ(-28)), () => g.box(plastic(pick([[120, 30, 30], [40, 60, 110], [50, 90, 50]] as RGB[], i)), -0.02, 0, -0.1, 0.02, 0.26, 0.1));
      });
    }
  },
};

// ---------------------------------------------------------------- beds and medical things

const bed: Family = {
  kinds: ['bed', 'bunk', 'cot', 'hospital', 'gurney'],
  pick: [
    [/\b(hospital|medical|patient)\b/, 'hospital'],
    [/\b(gurney|stretcher|trolley)\b/, 'gurney'],
    [/\b(bunk|bunks|bunk ?bed)\b/, 'bunk'],
    [/\b(cot|camp|military|army)\b/, 'cot'],
  ],
  yaw: -30,
  build(c) {
    const { g, st } = c;
    const sheet = cloth([232, 232, 226], 0.3);
    const blanketC: RGB = st.color ?? pick([[150, 40, 40], [60, 80, 130], [90, 110, 70], [170, 150, 110]] as RGB[], st.v);
    const blanket = cloth(blanketC, 0.3);
    const pillow = (x: number, y: number) => g.at(chain(move(x, y, 0), scale(0.17, 0.065, 0.3)), () => g.ball(sheet, 1, 0, 10, 6));
    if (c.kind === 'bed' || c.kind === 'bunk') {
      const m = wood(0.5, null);
      const levels = c.kind === 'bunk' ? [0.25, 1.15] : [0.3];
      const top = c.kind === 'bunk' ? 1.75 : 1.0;
      for (const [x, h] of [
        [-1.0, top],
        [0.94, c.kind === 'bunk' ? top : 0.6],
      ] as [number, number][]) {
        g.box(m, x, 0, -0.5, x + 0.06, h, 0.5);
      }
      for (const y of levels) {
        for (const z of [-0.5, 0.46]) g.box(m, -0.94, y - 0.1, z, 0.94, y, z + 0.04);
        g.box(sheet, -0.94, y, -0.45, 0.94, y + 0.18, 0.45);
        g.box(blanket, -0.4, y + 0.02, -0.47, 0.95, y + 0.21, 0.47);
        g.box(sheet, -0.46, y + 0.17, -0.47, -0.38, y + 0.22, 0.47);
        pillow(-0.72, y + 0.24);
      }
      if (c.kind === 'bunk') for (let k = 1; k < 5; k++) g.box(m, 0.94, k * 0.3, 0.38, 1.0, k * 0.3 + 0.04, 0.48);
    } else if (c.kind === 'cot') {
      const can = cloth(st.color ?? C.olive, 0.3);
      const frame = darkMetal(st, 0.3);
      g.box(can, -0.95, 0.42, -0.33, 0.95, 0.45, 0.33);
      for (const z of [-0.35, 0.35]) rod(g, frame, [-0.98, 0.44, z], [0.98, 0.44, z], 0.02, 6);
      for (const x of [-0.8, 0, 0.8]) {
        bar(g, frame, [x, 0, -0.33], [x, 0.43, 0.33], 0.025);
        bar(g, frame, [x, 0, 0.33], [x, 0.43, -0.33], 0.025);
      }
      g.box(blanket, 0.2, 0.45, -0.32, 0.9, 0.52, 0.32);
      pillow(-0.75, 0.5);
    } else if (c.kind === 'hospital') {
      const frame = steel(st, 0.4, [190, 194, 200]);
      const panel = plastic(st.color ?? [120, 170, 170], 0.04);
      g.box(frame, -0.95, 0.25, -0.45, 0.95, 0.32, 0.45);
      for (const x of [-0.85, 0.85]) for (const z of [-0.38, 0.38]) {
        g.box(frame, x - 0.02, 0.06, z - 0.02, x + 0.02, 0.25, z + 0.02);
        caster(g, rubber, x, z, 0.05);
      }
      g.box(sheet, -0.2, 0.32, -0.42, 0.94, 0.48, 0.42);
      g.box(blanket, 0.1, 0.33, -0.44, 0.95, 0.5, 0.44);
      hinge(g, [-0.2, 0.32, 0], 'z', -32, () => {
        g.box(sheet, -0.94, 0.32, -0.42, -0.2, 0.48, 0.42);
        pillow(-0.75, 0.52);
      });
      g.box(panel, -1.0, 0.25, -0.46, -0.95, 1.05, 0.46);
      g.box(panel, 0.95, 0.25, -0.46, 1.0, 0.8, 0.46);
      for (const y of [0.62, 0.75]) rod(g, frame, [-0.3, y, 0.47], [0.5, y, 0.47], 0.015, 6);
      for (const x of [-0.3, 0.5]) rod(g, frame, [x, 0.32, 0.47], [x, 0.75, 0.47], 0.015, 6);
    } else {
      const frame = steel(st, 0.4, [180, 184, 190]);
      for (const x of [-0.8, 0.8]) for (const z of [-0.25, 0.25]) {
        rod(g, frame, [x, 0.1, z], [x, 0.75, z], 0.02, 6);
        caster(g, rubber, x, z, 0.05);
      }
      for (const z of [-0.27, 0.27]) rod(g, frame, [-1.0, 0.76, z], [1.0, 0.76, z], 0.02, 6);
      for (const x of [-0.8, 0.8]) rod(g, frame, [x, 0.25, -0.25], [x, 0.25, 0.25], 0.015, 6);
      g.box(cloth(st.color ?? [70, 90, 110], 0.3), -0.9, 0.76, -0.26, 0.9, 0.84, 0.26);
      g.box(sheet, -0.2, 0.84, -0.27, 0.9, 0.86, 0.27);
      pillow(-0.7, 0.87);
    }
  },
};

const medical: Family = {
  kinds: ['iv', 'monitor', 'gurney'],
  pick: [
    [/\b(iv|drip|saline|stand)\b/, 'iv'],
    [/\b(monitor|heart|ecg|life support|cart)\b/, 'monitor'],
    [/\b(gurney|stretcher|bed)\b/, 'gurney'],
  ],
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    if (c.kind === 'gurney') return bed.build({ ...c, kind: 'gurney' });
    const frame = steel(st, 0.4, [190, 194, 200]);
    if (c.kind === 'iv') {
      for (let k = 0; k < 5; k++)
        g.at(rotY(k * 72), () => {
          bar(g, frame, [0, 0.08, 0], [0, 0.06, 0.28], 0.03, 0.02);
          caster(g, rubber, 0, 0.28, 0.035);
        });
      rod(g, frame, [0, 0.06, 0], [0, 1.85, 0], 0.016, 6);
      bar(g, frame, [-0.16, 1.8, 0], [0.16, 1.8, 0], 0.018);
      for (const sx of [-1, 1]) {
        g.at(chain(move(sx * 0.13, 1.58, 0), scale(0.08, 0.13, 0.035)), () => g.ball(glass(sx < 0 ? [220, 236, 240] : [240, 200, 120], 0.55), 1, 0, 10, 6));
        g.at(chain(move(sx * 0.13, 1.56, 0), scale(0.065, 0.08, 0.025)), () => g.ball(plastic(sx < 0 ? [200, 230, 236] : [230, 180, 90], 0.02), 1, -0.3, 8, 5));
        rod(g, plastic([220, 230, 236]), [sx * 0.13, 1.44, 0], [sx * 0.05, 0.9, 0.05], 0.005, 4);
      }
    } else {
      const cart = plastic(st.color ?? [200, 204, 196], 0.04);
      g.box(cart, -0.3, 0.12, -0.25, 0.3, 0.85, 0.25);
      for (const x of [-0.25, 0.25]) for (const z of [-0.2, 0.2]) caster(g, rubber, x, z, 0.05);
      g.box(cart, -0.3, 0.12, -0.25, 0.3, 0.14, 0.25);
      for (const y of [0.3, 0.55]) g.block(DARK, 0, y, 0.25, 0.35, 0.015, 0.01);
      g.at(chain(move(0, 0.85, 0), rotX(-8)), () => {
        g.box(plastic([60, 64, 70], 0.04), -0.24, 0.0, -0.12, 0.24, 0.36, 0.08);
        g.box(screen(c, 0.4, 0.28, 'graph', 'ecg'), -0.2, 0.04, 0.08, 0.2, 0.32, 0.088);
      });
      rod(g, frame, [0.28, 0.85, -0.2], [0.28, 1.3, -0.2], 0.012, 6);
    }
  },
};

// ---------------------------------------------------------------- screens and computers

const terminal: Family = {
  kinds: ['kiosk', 'pc', 'tower', 'crt', 'flat', 'console', 'panel', 'wall'],
  pick: [
    [/\b(kiosk|terminal)\b/, 'kiosk'],
    [/\b(flat ?screen|lcd|modern monitor)\b/, 'flat'],
    [/\b(console|control desk|desk)\b/, 'console'],
    [/\b(control panel|panel|switchboard)\b/, 'panel'],
    [/\b(wall|mounted)\b/, 'wall'],
    [/\b(tower)\b/, 'tower'],
    [/\b(crt|monitor)\b/, 'crt'],
    [/\b(computer|pc)\b/, 'pc'],
  ],
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    const sci = st.theme === 'scifi';
    const hull: Mat = sci ? mat('term-tech', { base: 'tech-panel', repeat: 0.5 }) : painted(st.color ?? pick([[88, 96, 104], [70, 80, 74], [110, 104, 92]] as RGB[], st.v), st, 0.5);
    const beige = plastic(st.color ?? (sci ? [170, 176, 186] : [196, 188, 166]), 0.04);
    switch (c.kind) {
      case 'pc':
        g.box(beige, -0.24, 0, -0.22, 0.24, 0.15, 0.2, { pz: decal('pc-front', (p, w, h) => (p.rect(0, 0, w, h, [196, 188, 166]), p.rect(Math.round(w * 0.55), Math.round(h * 0.3), Math.round(w * 0.35), Math.max(1, Math.round(h * 0.12)), [40, 40, 40]), p.set(Math.round(w * 0.1), Math.round(h * 0.6), [60, 220, 80])), [0.48, 0.15]) });
        crt(g, c, 0, 0.15, -0.05, 1, 0);
        keyboard(g, 0, 0, 0.36, 0.42);
        break;
      case 'tower':
        crt(g, c, -0.12, 0, -0.04, 1, 6);
        g.box(beige, 0.18, 0, -0.22, 0.38, 0.46, 0.2, { pz: decal('tower-front', (p, w, h) => { p.rect(0, 0, w, h, [196, 188, 166]); for (let k = 0; k < 2; k++) p.rect(Math.round(w * 0.15), Math.round(h * (0.08 + k * 0.1)), Math.round(w * 0.7), Math.max(1, Math.round(h * 0.06)), [150, 144, 128]); p.rect(Math.round(w * 0.4), Math.round(h * 0.7), Math.max(1, Math.round(w * 0.2)), Math.max(1, Math.round(w * 0.2)), [90, 86, 76]); }, [0.2, 0.46]) });
        keyboard(g, -0.1, 0, 0.32, 0.42);
        break;
      case 'crt':
        crt(g, c, 0, 0, 0, 1.2, 0);
        break;
      case 'flat': {
        const black = plastic([30, 30, 34], 0.03);
        g.block(black, 0, 0, 0, 0.26, 0.02, 0.18);
        g.box(black, -0.03, 0.02, -0.04, 0.03, 0.2, -0.02);
        g.box(black, -0.32, 0.12, -0.04, 0.32, 0.5, 0.0, { pz: screen(c, 0.62, 0.36, 'graph', 'flat') });
        break;
      }
      case 'console': {
        const W = 1.2;
        g.box(hull, -W / 2, 0, -0.3, W / 2, 0.75, 0.28);
        g.at(chain(move(0, 0.75, 0.3), rotX(35)), () => g.box(hull, -W / 2, 0, -0.34, W / 2, 0.04, 0, { py: decal(`console-top-${st.v % 3}`, controlsFace(screenColour(st), c.t), [W, 0.34]) }));
        g.box(hull, -W / 2, 0.75, -0.3, W / 2, 1.38, -0.12);
        for (const x of [-0.28, 0.28]) g.box(screen(c, 0.46, 0.36, x < 0 ? 'text' : 'radar', `con${x}`), x - 0.23, 0.9, -0.12, x + 0.23, 1.26, -0.11);
        break;
      }
      case 'panel': {
        g.box(hull, -0.42, 0, -0.22, 0.42, 1.65, 0.2, { pz: decal('panel-vents', ventsFace(st.color ?? [88, 96, 104], 5), [0.84, 1.65], 'metal-plate', st.color ?? [88, 96, 104]) });
        g.box(hull, -0.38, 0.75, 0.2, 0.38, 1.45, 0.24, { pz: decal(`panel-controls-${st.v % 3}`, controlsFace(screenColour(st), c.t), [0.76, 0.7]) });
        g.box(screen(c, 0.5, 0.14, 'graph', 'panel'), -0.25, 1.48, 0.2, 0.25, 1.6, 0.205);
        break;
      }
      case 'wall': {
        g.block(hull, 0, 0, 0, 0.5, 0.06, 0.4);
        g.box(hull, -0.06, 0.06, -0.06, 0.06, 1.1, 0.06);
        g.at(chain(move(0, 1.1, 0), rotX(-8)), () => {
          g.box(hull, -0.42, 0, -0.06, 0.42, 0.6, 0.04);
          g.box(screen(c, 0.72, 0.46, 'radar', 'wall'), -0.36, 0.07, 0.04, 0.36, 0.53, 0.046);
        });
        break;
      }
      default: {
        g.box(hull, -0.25, 0, -0.2, 0.25, 0.08, 0.2);
        g.box(hull, -0.2, 0.08, -0.16, 0.2, 0.95, 0.14);
        g.at(chain(move(0, 0.95, 0.14), rotX(-28)), () => {
          g.box(hull, -0.3, 0, -0.32, 0.3, 0.5, 0.02);
          g.box(screen(c, 0.5, 0.4, 'text', 'kiosk'), -0.25, 0.05, 0.02, 0.25, 0.45, 0.028);
        });
        g.at(chain(move(0, 0.88, 0.14), rotX(30)), () => g.box(hull, -0.25, 0, 0, 0.25, 0.03, 0.2, { py: decal('kiosk-keys', keysFace, [0.5, 0.2]) }));
        g.block(glow(sci ? C.cyan : [255, 200, 60], 0.5 + 0.5 * c.light), 0, 0.4, 0.14, 0.3, 0.03, 0.01);
      }
    }
  },
};

const keyboardFam: Family = {
  kinds: ['keyboard', 'combo'],
  pick: [[/\b(mouse|combo|set)\b/, 'combo']],
  pickup: true,
  pitch: 34,
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? pick([[196, 190, 172], [44, 44, 48]] as RGB[], st.v);
    const shell = plastic(col, 0.04);
    g.at(rotX(4), () => g.box(shell, -0.23, 0, -0.09, 0.23, 0.035, 0.09, { py: decal(`kb-${ck(col)}`, (p, w, h, rng, t) => { keysFace(p, w, h, rng, t); p.rect(0, 0, w, 1, col); }, [0.46, 0.18]) }));
    g.box(shell, -0.23, 0, -0.09, 0.23, 0.02, 0.09);
    if (c.kind === 'combo') {
      g.at(chain(move(0.34, 0, 0.02), scale(0.035, 0.022, 0.055)), () => g.ball(shell, 1, 0, 10, 6));
      rod(g, plastic([40, 40, 40]), [0.34, 0.01, -0.05], [0.2, 0.01, -0.12], 0.004, 4);
    }
  },
};

// ---------------------------------------------------------------- servers

const server: Family = {
  kinds: ['rack', 'pair', 'mainframe'],
  pick: [
    [/\b(mainframe|tape|retro|old)\b/, 'mainframe'],
    [/\b(pair|row|two|bank)\b/, 'pair'],
  ],
  anims: ['flicker', 'spin'],
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? (st.theme === 'scifi' ? C.cyan : [255, 170, 40]);
    const shell = painted(st.color ? shadeOf(st.color, 0.4) : [44, 46, 52], st, 0.6);
    const rack = (x: number, i: number) => {
      g.box(shell, x - 0.3, 0.06, -0.45, x + 0.3, 2.0, 0.42, { py: decal('rack-top', ventsFace([44, 46, 52], 6), [0.6, 0.87]) });
      g.box(DARK, x - 0.28, 0, -0.43, x + 0.28, 0.06, 0.4);
      g.box(glow([255, 255, 255], 0.5 + 0.5 * c.light, serverFace(col, c.anim === 'flicker' ? c.t + i * 0.37 : i * 0.37), [0.52, 1.84], `rack${i}`), x - 0.26, 0.1, 0.42, x + 0.26, 1.96, 0.425);
      for (const xs of [x - 0.29, x + 0.27]) g.box(steel(st, 0.3, [80, 84, 92]), xs, 0.06, 0.42, xs + 0.02, 2.0, 0.45);
    };
    if (c.kind === 'rack') rack(0, 0);
    else if (c.kind === 'pair') {
      rack(-0.31, 0);
      rack(0.31, 1);
    } else {
      const body = plastic(st.color ?? [180, 176, 160], 0.04);
      g.box(body, -0.6, 0, -0.35, 0.6, 1.8, 0.35);
      g.box(plastic([30, 32, 36]), -0.5, 1.0, 0.35, 0.5, 1.65, 0.36);
      const turn = c.anim === 'spin' ? c.t * 120 : 0;
      for (const [x, dir] of [
        [-0.24, 1],
        [0.24, -1],
      ] as [number, number][])
        g.at(chain(move(x, 1.33, 0.36), rotZ(turn * dir), rotX(90)), () => {
          g.cyl(decal('reel', (p, w, h) => { p.disc(w / 2, h / 2, w / 2, [150, 150, 156]); p.disc(w / 2, h / 2, w * 0.36, [60, 40, 30]); p.disc(w / 2, h / 2, w * 0.14, [180, 180, 186]); for (let k = 0; k < 3; k++) { const a = (k * 2 * Math.PI) / 3; p.disc(w / 2 + Math.cos(a) * w * 0.25, h / 2 + Math.sin(a) * h * 0.25, w * 0.06, [30, 30, 30]); } }, [0.3, 0.3], undefined, [150, 150, 156]), 0.15, 0, 0.02, 14, { bottom: null });
        });
      g.box(glow([255, 255, 255], 0.6 + 0.5 * c.light, serverFace(col, c.anim === 'flicker' ? c.t : 0), [1.0, 0.3], 'mf-lights'), -0.5, 0.6, 0.35, 0.5, 0.9, 0.355);
      g.box(body, -0.6, 0.45, 0.35, 0.6, 0.55, 0.5, { py: decal('mf-switches', (p, w, h) => { p.rect(0, 0, w, h, [170, 166, 150]); for (let x = 2; x < w - 2; x += 3) p.rect(x, Math.round(h * 0.3), 1, Math.max(1, Math.round(h * 0.4)), x % 9 === 2 ? [200, 40, 30] : [40, 40, 40]); }, [1.2, 0.15]) });
    }
  },
};

// ---------------------------------------------------------------- machines

const machine: Family = {
  kinds: ['generator', 'gen2', 'engine', 'engine2', 'press', 'pump', 'fan', 'turbine'],
  pick: [
    [/\b(fan|ventilator|blower)\b/, 'fan'],
    [/\b(turbine|jet)\b/, 'turbine'],
    [/\b(pump)\b/, 'pump'],
    [/\b(press|stamp|hydraulic)\b/, 'press'],
    [/\b(engine|motor)\b/, 'engine'],
    [/\b(generator|genset|dynamo)\b/, 'generator'],
  ],
  anims: ['spin', 'flicker'],
  build(c) {
    const { g, st } = c;
    const spin = c.anim === 'spin' ? c.t : 0;
    const col: RGB = st.color ?? pick([[214, 170, 36], [70, 110, 70], [60, 90, 140], [200, 100, 36]] as RGB[], Math.floor(st.v / 2) + c.kind.length);
    const body = painted(col, st, 0.5);
    const frame = darkMetal(st, 0.4);
    const pipeM = steel(st, 0.4);
    const lamp = (x: number, y: number, z: number) => g.at(move(x, y, z), () => g.ball(glow(st.broken ? [90, 30, 20] : [255, 60, 30], 0.4 + 0.7 * c.light), 0.035, 0, 8, 5));
    const flywheel = (cx: number, cy: number, cz: number, r: number, spokes: number, axis: 'x' | 'z', turn: number) =>
      g.at(chain(move(cx, cy, cz), axis === 'x' ? rotZ(90) : rotX(90), rotY(turn)), () => {
        torus(g, frame, r, r * 0.12, 18, 5);
        g.cyl(pipeM, r * 0.18, -r * 0.1, r * 0.1, 10);
        for (let k = 0; k < spokes; k++) g.at(rotY((k * 360) / spokes), () => g.box(frame, -r * 0.05, -r * 0.04, 0, r * 0.05, r * 0.04, r));
      });
    switch (c.kind) {
      case 'generator':
      case 'gen2': {
        const big = c.kind === 'generator';
        const L = big ? 1.6 : 1.1;
        for (const z of [-0.38, 0.32]) g.box(frame, -L / 2, 0, z, L / 2, 0.1, z + 0.06);
        g.box(stripes(0.25), -L / 2, 0.1, -0.4, L / 2, 0.16, 0.4, { py: frame });
        g.box(body, -L / 2 + 0.05, 0.16, -0.36, L / 2 - 0.25, 0.86, 0.36, { pz: decal(`gen-side-${ck(col)}`, ventsFace(col, 6), [L - 0.3, 0.7], 'metal-plate', col) });
        g.box(mat('gen-grille', { base: 'grate-floor', repeat: 0.3 }), L / 2 - 0.25, 0.18, -0.34, L / 2 - 0.05, 0.84, 0.34);
        g.at(chain(move(-0.1, 1.0, 0), rotZ(90)), () => g.cyl(body, 0.15, -L / 2 + 0.2, L / 2 - 0.4, 12));
        g.at(move(-L / 2 + 0.2, 0.86, -0.2), () => g.cyl(pipeM, 0.05, 0, 0.5, 8));
        g.at(move(-L / 2 + 0.2, 1.36, -0.2), () => g.cyl(darkMetal(st, 0.2), 0.08, 0, 0.12, 8));
        g.box(painted([60, 64, 70], st, 0.3), -0.05, 0.4, 0.36, 0.35, 0.75, 0.4, { pz: decal('gen-panel', controlsFace([90, 230, 120], c.t), [0.4, 0.35]) });
        lamp(0.42, 0.7, 0.4);
        break;
      }
      case 'engine':
      case 'engine2': {
        g.box(frame, -0.6, 0, -0.25, 0.6, 0.08, -0.18);
        g.box(frame, -0.6, 0, 0.18, 0.6, 0.08, 0.25);
        g.box(body, -0.45, 0.08, -0.25, 0.45, 0.6, 0.25);
        for (const s of [-1, 1]) g.at(chain(move(0, 0.6, s * 0.12), rotX(s * 30)), () => g.box(painted(shadeOf(col, 0.8), st, 0.3), -0.4, 0, -0.1, 0.4, 0.12, 0.1));
        g.at(move(0, 0.7, 0), () => g.cyl(darkMetal(st, 0.2), 0.16, 0, 0.1, 12));
        flywheel(-0.55, 0.38, 0, 0.3, 6, 'x', spin * 60);
        for (let k = 0; k < 4; k++) rod(g, pipeM, [-0.3 + k * 0.2, 0.5, 0.25], [-0.3 + k * 0.2, 0.25, 0.4], 0.03, 6);
        rod(g, pipeM, [-0.35, 0.25, 0.4], [0.5, 0.25, 0.4], 0.04, 8);
        if (c.kind === 'engine2') g.box(mat('rad', { base: 'grate-floor', repeat: 0.3 }), 0.5, 0.1, -0.3, 0.6, 0.75, 0.3);
        break;
      }
      case 'press': {
        g.box(stripes(0.3), -0.5, 0, -0.4, 0.5, 0.3, 0.4, { py: frame });
        for (const x of [-0.38, 0.38]) g.at(move(x, 0, 0), () => g.cyl(pipeM, 0.07, 0.3, 1.7, 10));
        g.box(body, -0.55, 1.6, -0.35, 0.55, 2.0, 0.35);
        const ram = 1.0 - 0.25 * Math.sin(spin * Math.PI * 2);
        g.at(move(0, ram, 0), () => {
          g.cyl(pipeM, 0.1, 0.12, 1.6 - ram, 10);
          g.box(frame, -0.32, 0, -0.28, 0.32, 0.12, 0.28);
        });
        g.box(frame, -0.32, 0.3, -0.28, 0.32, 0.42, 0.28);
        flywheel(0.62, 1.8, 0, 0.34, 6, 'x', spin * 60);
        g.box(painted([60, 64, 70], st, 0.3), -0.75, 0.6, 0.0, -0.55, 1.1, 0.2, { px: decal('press-box', controlsFace([90, 230, 120], c.t), [0.2, 0.5]) });
        lamp(-0.65, 1.15, 0.1);
        break;
      }
      case 'pump': {
        g.box(frame, -0.7, 0, -0.3, 0.7, 0.1, 0.3);
        g.at(chain(move(-0.25, 0.38, 0), rotZ(90)), () => {
          g.cyl(body, 0.24, -0.4, 0.2, 14);
          for (let k = 0; k < 8; k++) g.at(rotY(k * 45), () => g.box(painted(shadeOf(col, 0.8), st, 0.2), -0.01, -0.35, 0.22, 0.01, 0.15, 0.26));
        });
        g.at(chain(move(0.35, 0.38, 0), rotX(90)), () => g.cyl(pipeM, 0.28, -0.14, 0.14, 14));
        rod(g, pipeM, [0.35, 0.38, 0], [0.35, 1.0, 0], 0.09, 10);
        g.at(move(0.35, 0.95, 0), () => g.cyl(darkMetal(st, 0.2), 0.14, 0, 0.05, 10));
        rod(g, pipeM, [0.5, 0.38, 0], [0.8, 0.38, 0], 0.09, 10);
        g.at(chain(move(0.75, 0.38, 0), rotZ(90)), () => g.cyl(darkMetal(st, 0.2), 0.14, -0.03, 0.03, 10));
        g.at(chain(move(0.35, 0.55, 0.15), rotX(90)), () => g.cyl(decal('pump-gauge', gaugeFace, [0.14, 0.14]), 0.07, 0, 0.04, 10, { bottom: null }));
        flywheel(-0.66, 0.38, 0, 0.12, 4, 'x', spin * 90);
        break;
      }
      case 'fan': {
        const S = 1.2;
        const t = 0.08;
        for (const [x0, y0, x1, y1] of [
          [-S / 2, 0.1, -S / 2 + t, 0.1 + S],
          [S / 2 - t, 0.1, S / 2, 0.1 + S],
          [-S / 2, 0.1, S / 2, 0.1 + t],
          [-S / 2, 0.1 + S - t, S / 2, 0.1 + S],
        ])
          g.box(body, x0, y0, -0.18, x1, y1, 0.18);
        for (const x of [-0.4, 0.4]) g.block(frame, x, 0, 0, 0.12, 0.1, 0.5);
        g.at(chain(move(0, 0.1 + S / 2, 0), rotZ(spin * 72)), () => {
          g.at(rotX(90), () => g.cyl(darkMetal(st, 0.2), 0.1, -0.1, 0.12, 10));
          for (let k = 0; k < 5; k++) g.at(chain(rotZ(k * 72), rotY(22)), () => g.extrude(steel(st, 0.4, [150, 156, 160]), [[-0.05, 0.08], [0.06, 0.08], [0.13, 0.5], [-0.09, 0.52]], -0.008, 0.008));
        });
        for (let k = -4; k <= 4; k++) rod(g, steel(st, 0.3, [120, 124, 130]), [k * 0.13, 0.12, 0.17], [k * 0.13, 0.08 + S, 0.17], 0.008, 4);
        g.at(chain(move(0, 0.1 + S / 2, 0.17), rotX(90)), () => torus(g, steel(st, 0.3, [120, 124, 130]), 0.3, 0.008, 16, 4));
        break;
      }
      default: {
        g.box(frame, -0.6, 0, -0.08, 0.6, 0.3, 0.08);
        g.at(chain(move(0, 0.65, 0), rotX(90)), () => {
          g.lathe(body, [[0.3, -0.7], [0.36, -0.6], [0.36, 0.3], [0.3, 0.55], [0.22, 0.7]], { segs: 16, top: plastic([20, 20, 20]), bottom: null });
          g.lathe(darkMetal(st, 0.3), [[0.36, -0.72], [0.3, -0.72], [0.3, -0.62]], { segs: 16, top: null, bottom: null });
        });
        g.at(chain(move(0, 0.65, 0.62), rotZ(spin * 45)), () => {
          g.at(rotX(90), () => g.lathe(steel(st, 0.2), [[0.1, 0], [0.06, 0.08], [0, 0.12]], { segs: 10 }));
          for (let k = 0; k < 8; k++) g.at(chain(rotZ(k * 45), rotY(25)), () => g.box(steel(st, 0.3, [170, 174, 180]), -0.035, 0.06, -0.004, 0.035, 0.29, 0.004));
        });
      }
    }
  },
};

// ---------------------------------------------------------------- pipes and valves

function flange(g: Geo, m: Mat, p: V3, axis: 'x' | 'y' | 'z', r: number): void {
  g.at(chain(move(p[0], p[1], p[2]), axis === 'x' ? rotZ(90) : axis === 'z' ? rotX(90) : rotY(0)), () => g.cyl(m, r * 1.35, -0.025, 0.025, 12));
}

function handwheel(g: Geo, m: Mat, hub: Mat, turn: number, r: number): void {
  g.at(rotY(turn), () => {
    torus(g, m, r, r * 0.1, 16, 5);
    g.cyl(hub, r * 0.2, -r * 0.1, r * 0.12, 8);
    for (let k = 0; k < 4; k++) g.at(rotY(k * 90 + 20), () => g.box(m, -r * 0.05, -r * 0.04, 0, r * 0.05, r * 0.04, r));
  });
}

const pipe: Family = {
  kinds: ['vertical', 'elbow', 'junction', 'valve', 'wheel'],
  pick: [
    [/\b(handwheel|wheel valve|big valve)\b/, 'wheel'],
    [/\bvalve\b/, 'valve'],
    [/\b(elbow|bend|corner)\b/, 'elbow'],
    [/\b(junction|tee|t-piece|gauge)\b/, 'junction'],
  ],
  anims: ['spin'],
  build(c) {
    const { g, st } = c;
    const col: RGB | null = st.color ?? (st.theme === 'industrial' ? C.yellow : null);
    const m = col ? painted(col, st, 0.4) : steel(st, 0.4);
    const fl = darkMetal(st, 0.3);
    const red = painted(st.color && c.kind === 'valve' ? st.color : [190, 36, 30], st, 0.2);
    const r = 0.11;
    const turn = c.anim === 'spin' ? c.t * 90 : 0;
    const stand = (x: number, h: number) => {
      g.box(fl, x - 0.12, 0, -0.12, x + 0.12, 0.04, 0.12);
      g.box(fl, x - 0.04, 0.04, -0.04, x + 0.04, h - r, 0.04);
      g.at(chain(move(x, h, 0), rotZ(90)), () => torus(g, fl, r + 0.015, 0.015, 12, 4, 180, 180));
    };
    if (c.kind === 'vertical' || c.kind === 'elbow') {
      const R = 0.22;
      const tall = c.kind === 'vertical' ? 1.5 : 0.7;
      const ex = c.kind === 'vertical' ? 0 : -0.45;
      g.box(fl, ex - 0.2, 0, -0.2, ex + 0.2, 0.05, 0.2);
      rod(g, m, [ex, 0.05, 0], [ex, tall, 0], r, 12);
      flange(g, fl, [ex, 0.08, 0], 'y', r);
      flange(g, fl, [ex, tall * 0.55, 0], 'y', r);
      g.lathe(decal('pipe-band', labelFace(col ?? [150, 154, 160], [240, 240, 236], 'H2O'), [0.7, 0.1]), [[r + 0.004, tall * 0.7], [r + 0.004, tall * 0.7 + 0.1]], { segs: 12, top: null, bottom: null });
      if (c.kind === 'vertical') {
        g.at(chain(move(0, tall, -R), rotY(90), rotX(-90)), () => torus(g, m, R, r, 12, 8, 90, 90));
        rod(g, m, [0, tall + R, -R], [0, tall + R, -0.6], r, 12);
      } else {
        g.at(chain(move(ex + R, tall, 0), rotX(-90)), () => torus(g, m, R, r, 12, 8, 90, 90));
        rod(g, m, [ex + R, tall + R, 0], [0.8, tall + R, 0], r, 12);
        flange(g, fl, [0.8, tall + R, 0], 'x', r);
        stand(0.45, tall + R);
      }
    } else if (c.kind === 'junction') {
      const h = 0.5;
      rod(g, m, [-0.85, h, 0], [0.85, h, 0], r, 12);
      for (const x of [-0.85, 0.85]) flange(g, fl, [x, h, 0], 'x', r);
      rod(g, m, [0, h, 0], [0, h + 0.6, 0], r * 0.9, 12);
      flange(g, fl, [0, h + 0.6, 0], 'y', r * 0.9);
      stand(-0.55, h);
      stand(0.55, h);
      g.at(chain(move(0.25, h + r, 0), rotY(0)), () => {
        g.cyl(fl, 0.015, 0, 0.1, 6);
        g.at(chain(move(0, 0.16, 0), rotX(90)), () => g.cyl(decal('junction-gauge', gaugeFace, [0.12, 0.12]), 0.06, -0.025, 0.025, 12));
      });
    } else if (c.kind === 'valve') {
      const h = 0.45;
      rod(g, m, [-0.85, h, 0], [0.85, h, 0], r, 12);
      for (const x of [-0.85, -0.25, 0.25, 0.85]) flange(g, fl, [x, h, 0], 'x', r);
      g.at(move(0, h, 0), () => g.lathe(darkMetal(st, 0.3), [[0.16, -0.16], [0.2, -0.05], [0.2, 0.05], [0.12, 0.14], [0.05, 0.2]], { segs: 12 }));
      rod(g, steel(st, 0.2), [0, h + 0.2, 0], [0, h + 0.42, 0], 0.02, 6);
      g.at(move(0, h + 0.4, 0), () => handwheel(g, red, fl, turn, 0.2));
      stand(-0.6, h);
      stand(0.6, h);
    } else {
      g.box(fl, -0.2, 0, -0.2, 0.2, 0.05, 0.2);
      rod(g, m, [0, 0.05, -0.1], [0, 1.6, -0.1], r, 12);
      g.at(move(0, 0.9, -0.1), () => g.lathe(darkMetal(st, 0.3), [[0.18, -0.18], [0.22, -0.05], [0.22, 0.05], [0.18, 0.18]], { segs: 12 }));
      rod(g, steel(st, 0.2), [0, 0.9, 0.1], [0, 0.9, 0.3], 0.025, 6);
      g.at(chain(move(0, 0.9, 0.3), rotX(90)), () => handwheel(g, red, fl, turn, 0.26));
      flange(g, fl, [0, 0.12, -0.1], 'y', r);
      flange(g, fl, [0, 1.5, -0.1], 'y', r);
    }
  },
};

// ---------------------------------------------------------------- electrical boxes

const electrical: Family = {
  kinds: ['box', 'transformer', 'fusebox'],
  pick: [
    [/\b(transformer|substation)\b/, 'transformer'],
    [/\b(fuse ?box|breaker|switch ?box|lever)\b/, 'fusebox'],
  ],
  anims: ['open', 'flicker'],
  build(c) {
    const { g, st } = c;
    const a = c.anim === 'open' ? ease(c.t) : st.open ? 1 : 0;
    const col: RGB = st.color ?? pick([[140, 146, 150], [196, 168, 40], [80, 100, 84]] as RGB[], st.v);
    const body = painted(col, st, 0.5);
    const inside = glow([255, 255, 255], 0.85, (p, w, h) => {
      p.rect(0, 0, w, h, [40, 42, 46]);
      for (let r = 0; r < 4; r++)
        for (let x = 2; x < w - 2; x += 3) {
          const y = Math.round(h * (0.12 + r * 0.2));
          p.rect(x, y, 2, Math.max(2, Math.round(h * 0.1)), [26, 26, 28]);
          p.set(x, y + 1, x % 2 ? [220, 220, 220] : [200, 40, 30]);
        }
      p.disc(w * 0.85, h * 0.92, Math.max(1, w * 0.05), c.light > 0.5 ? [80, 255, 90] : [30, 80, 30]);
    }, [0.62, 1.1], 'ebox-in');
    if (c.kind === 'box') {
      const W = 0.7;
      const H = 1.3;
      const D = 0.36;
      g.box(DARK, -W / 2 + 0.02, 0, -D / 2 + 0.02, W / 2 - 0.02, 0.1, D / 2 - 0.02);
      g.box(body, -W / 2, 0.1, -D / 2, W / 2, H, D / 2 - 0.03, { pz: inside });
      g.box(body, -W / 2 - 0.02, H, -D / 2 - 0.02, W / 2 + 0.02, H + 0.04, D / 2 + 0.02);
      hinge(g, [-W / 2, 0, D / 2 - 0.03], 'y', -105 * a + (st.broken && !a ? -14 : 0), () => {
        g.box(body, -W / 2, 0.12, D / 2 - 0.03, W / 2, H - 0.02, D / 2, {
          pz: decal(`ebox-door-${ck(col)}`, (p, w, h, rng, t) => {
            p.rect(0, 0, w, h, col);
            const sw = Math.round(w * 0.42);
            inset(p, Math.round(w * 0.29), Math.round(h * 0.08), sw, sw, hazardFace(col, [240, 200, 40], 'bolt'), rng, t);
            for (let y = Math.round(h * 0.75); y < h * 0.93; y += 3) p.rect(Math.round(w * 0.2), y, Math.round(w * 0.6), 1, shadeOf(col, 0.55));
            bordered(col)(p, w, h, rng, t);
          }, [W, H - 0.14], 'metal-plate', col),
        });
        g.block(DARK, W / 2 - 0.07, H * 0.5, D / 2, 0.03, 0.14, 0.03);
      });
      for (const x of [-0.18, 0.18]) rod(g, steel(st, 0.3, [110, 114, 120]), [x, H + 0.04, -0.05], [x, H + 0.45, -0.05], 0.035, 8);
      g.at(move(W / 2 - 0.1, H + 0.04, 0.1), () => g.ball(glow(c.light > 0.5 ? [80, 255, 90] : [255, 60, 30], 0.5 + 0.6 * c.light), 0.035, 0, 8, 5));
    } else if (c.kind === 'transformer') {
      const W = 1.0;
      const H = 1.0;
      const D = 0.7;
      g.box(body, -W / 2, 0.05, -D / 2, W / 2, H, D / 2, { pz: decal(`trans-front-${ck(col)}`, layers((p, w, h) => p.rect(0, 0, w, h, col), (p, w, h, rng, t) => inset(p, Math.round(w * 0.38), Math.round(h * 0.1), Math.round(w * 0.24), Math.round(w * 0.24), hazardFace(col, [240, 200, 40], 'bolt'), rng, t), bordered(col)), [W, H - 0.05], 'metal-plate', col) });
      g.box(DARK, -W / 2 + 0.03, 0, -D / 2 + 0.03, W / 2 - 0.03, 0.05, D / 2 - 0.03);
      for (let k = 0; k < 7; k++) for (const sx of [-1, 1]) g.box(body, sx * (W / 2) - (sx < 0 ? 0.06 : 0), 0.15, -D / 2 + 0.08 + k * 0.09, sx * (W / 2) + (sx > 0 ? 0.06 : 0), H - 0.1, -D / 2 + 0.1 + k * 0.09);
      for (const x of [-0.3, 0, 0.3])
        g.at(move(x, H, -0.1), () => {
          for (let k = 0; k < 4; k++) g.cyl(plastic(k % 2 ? [120, 70, 40] : [150, 90, 50]), 0.06 - k * 0.006, k * 0.06, k * 0.06 + 0.05, 10);
          g.cyl(steel(st, 0.1), 0.015, 0.24, 0.3, 6);
        });
    } else {
      const W = 0.42;
      const H = 0.55;
      const D = 0.2;
      g.box(darkMetal(st, 0.3), -0.04, 0, -0.04, 0.04, 0.9, 0.04);
      g.block(darkMetal(st, 0.3), 0, 0, 0, 0.3, 0.04, 0.3);
      g.box(body, -W / 2, 0.9, -D / 2, W / 2, 0.9 + H, D / 2, { pz: decal(`fuse-front-${ck(col)}`, layers((p, w, h) => p.rect(0, 0, w, h, col), (p, w, h, rng, t) => inset(p, Math.round(w * 0.25), Math.round(h * 0.15), Math.round(w * 0.5), Math.round(w * 0.5), hazardFace(col, [240, 200, 40], 'bolt'), rng, t), bordered(col)), [W, H], 'metal-plate', col) });
      const lever = c.anim === 'open' ? -60 + 120 * ease(c.t) : st.v % 2 ? 60 : -60;
      g.at(chain(move(W / 2 + 0.03, 0.9 + H / 2, 0), rotX(lever)), () => {
        g.at(rotZ(90), () => g.cyl(DARK, 0.04, -0.03, 0.03, 8));
        bar(g, steel(st, 0.2), [0.02, 0, 0], [0.02, 0.22, 0], 0.025);
        g.at(chain(move(0.02, 0.24, 0), rotZ(90)), () => g.cyl(plastic([200, 36, 30]), 0.025, -0.05, 0.05, 8));
      });
    }
  },
};

// ---------------------------------------------------------------- vending machines

const vending: Family = {
  kinds: ['snack', 'soda', 'coffee'],
  pick: [
    [/\b(soda|drinks?|cola|pop)\b/, 'soda'],
    [/\b(coffee|tea|hot drinks?)\b/, 'coffee'],
    [/\b(snacks?|candy|food)\b/, 'snack'],
  ],
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    const col: RGB = st.color ?? pick([[180, 36, 32], [40, 80, 160], [50, 50, 56]] as RGB[], st.v);
    const body = painted(col, st, 0.6);
    const lit = st.broken ? 0.25 : c.light;
    if (c.kind === 'snack') {
      g.box(body, -0.45, 0.06, -0.4, 0.45, 1.8, 0.38);
      g.box(glow([255, 255, 255], 0.45 + 0.5 * lit, vendingFace(col, lit), [0.86, 1.68], 'snack'), -0.43, 0.08, 0.38, 0.43, 1.76, 0.39);
    } else if (c.kind === 'soda') {
      g.box(body, -0.45, 0.06, -0.4, 0.45, 1.85, 0.38);
      g.box(
        glow([255, 255, 255], 0.5 + 0.5 * lit, (p, w, h) => {
          p.rect(0, 0, w, h, col);
          const pw = Math.round(w * 0.7);
          p.rect(Math.round(w * 0.06), Math.round(h * 0.06), pw, Math.round(h * 0.7), mixRGB(col, [255, 255, 255], 0.25 * lit));
          p.poly([[w * 0.06, h * 0.5], [w * 0.06 + pw, h * 0.3], [w * 0.06 + pw, h * 0.42], [w * 0.06, h * 0.62]], [245, 245, 240]);
          p.disc(w * 0.41, h * 0.22, Math.max(2, w * 0.15), [245, 245, 240]);
          p.disc(w * 0.41, h * 0.22, Math.max(1, w * 0.1), col);
          for (let k = 0; k < 6; k++) p.rect(Math.round(w * 0.82), Math.round(h * (0.1 + k * 0.07)), Math.max(2, Math.round(w * 0.12)), Math.max(1, Math.round(h * 0.04)), k === 2 ? [240, 220, 60] : [220, 220, 220]);
          p.rect(Math.round(w * 0.82), Math.round(h * 0.6), Math.max(2, Math.round(w * 0.1)), Math.max(2, Math.round(h * 0.03)), [20, 20, 20]);
          p.rect(Math.round(w * 0.1), Math.round(h * 0.84), Math.round(w * 0.6), Math.max(2, Math.round(h * 0.08)), [20, 20, 22]);
          bordered(col)(p, w, h, null as unknown as Rng, 0);
        }, [0.86, 1.73], 'soda'),
        -0.43,
        0.08,
        0.38,
        0.43,
        1.81,
        0.39,
      );
    } else {
      g.box(body, -0.35, 0.06, -0.32, 0.35, 1.7, 0.3);
      g.box(screen(c, 0.4, 0.22, 'text', 'coffee'), -0.25, 1.3, 0.3, 0.15, 1.52, 0.305);
      g.box(plastic([20, 20, 22]), -0.15, 0.6, 0.1, 0.15, 0.9, 0.3);
      g.at(move(0, 0.6, 0.2), () => g.lathe(plastic([236, 232, 220]), [[0.03, 0], [0.04, 0.1]], { segs: 8, top: plastic([70, 44, 30]) }));
      for (let k = 0; k < 4; k++) g.block(plastic(k === 0 ? [240, 200, 60] : [200, 200, 200]), 0.24, 1.2 - k * 0.08, 0.3, 0.07, 0.04, 0.02);
    }
    g.box(DARK, -0.42, 0, -0.36, 0.42, 0.06, 0.34);
  },
};

// ---------------------------------------------------------------- lab tanks

const tank: Family = {
  kinds: ['tube', 'bench', 'vat'],
  pick: [
    [/\b(tube|specimen|stasis|cloning|capsule|pod)\b/, 'tube'],
    [/\b(vat|cauldron|boiler|chemical tank)\b/, 'vat'],
    [/\b(bench|beakers?|flasks?|microscope)\b/, 'bench'],
  ],
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    const liquid: RGB = st.color ?? (st.theme === 'hell' ? [255, 70, 30] : pick([[90, 230, 90], [70, 200, 255], [230, 80, 200]] as RGB[], st.v));
    const metalM = steel(st, 0.5);
    if (c.kind === 'tube') {
      g.cyl(metalM, 0.42, 0, 0.28, 16);
      g.lathe(darkMetal(st, 0.3), [[0.4, 0.28], [0.34, 0.32]], { segs: 16, top: null, bottom: null });
      for (let k = 0; k < 6; k++) g.at(rotY(k * 60 + 30), () => g.block(glow(liquid, 0.4 + 0.6 * c.light), 0, 0.12, 0.42, 0.06, 0.05, 0.01));
      g.at(chain(move(0, 0.95, 0), scale(1, 1, 0.8)), () => {
        g.ball(plastic(shadeOf(liquid, 0.3), 0.1), 0.12, 0.32, 8, 6);
        g.lathe(plastic(shadeOf(liquid, 0.3), 0.1), [[0.06, -0.55], [0.13, -0.1], [0.16, 0.05], [0.1, 0.22], [0, 0.24]], { segs: 8, smoothProfile: true });
      });
      g.cyl(glow(liquid, 0.5 + 0.45 * c.light), 0.3, 0.3, 1.55, 16, { top: null, bottom: null });
      g.cyl(mat(`tube-liquid-${ck(liquid)}`, { color: liquid, unlit: true, glow: 0.5 + 0.45 * c.light, alpha: 0.55, grain: 0.05 }), 0.3, 0.3, 1.55, 16);
      g.cyl(glass([200, 240, 230], 0.3), 0.33, 0.28, 1.68, 16, { top: null, bottom: null });
      for (let k = 0; k < 5; k++) {
        const y = 0.35 + ((c.rng.range(0, 1) + (c.anim ? c.t : 0)) % 1) * 1.15;
        g.at(move(c.rng.range(-0.18, 0.18), y, c.rng.range(0.1, 0.25)), () => g.ball(glow([240, 255, 240], 0.9), 0.025, 0, 6, 4));
      }
      g.cyl(metalM, 0.42, 1.68, 1.9, 16);
      for (const x of [-0.2, 0.2]) rod(g, darkMetal(st, 0.3), [x, 1.9, 0], [x * 1.5, 2.15, -0.15], 0.05, 8);
    } else if (c.kind === 'vat') {
      for (let k = 0; k < 4; k++) g.at(rotY(k * 90 + 45), () => bar(g, darkMetal(st, 0.3), [0, 0, 0.42], [0, 0.6, 0.38], 0.06));
      g.lathe(metalM, [[0.05, 0.3], [0.45, 0.6], [0.45, 1.5], [0.4, 1.6], [0.1, 1.65]], { segs: 16 });
      g.lathe(glow(liquid, 0.5 + 0.5 * c.light), [[0.452, 0.8], [0.452, 1.3]], { segs: 16, arc: 40, start: 160, top: null, bottom: null });
      g.at(chain(move(0.25, 1.62, 0), rotZ(-12)), () => g.cyl(darkMetal(st, 0.2), 0.12, 0, 0.06, 10));
      rod(g, metalM, [-0.2, 1.62, 0], [-0.2, 1.95, 0], 0.06, 8);
      rod(g, metalM, [-0.2, 1.95, 0], [-0.6, 1.95, 0], 0.06, 8);
      g.at(chain(move(0.3, 1.1, 0.34), rotY(40), rotX(90)), () => g.cyl(decal('vat-gauge', gaugeFace, [0.14, 0.14]), 0.07, 0, 0.04, 10, { bottom: null }));
    } else {
      const top = steel(st, 0.6, [176, 180, 186]);
      g.box(top, -0.7, 0.85, -0.35, 0.7, 0.9, 0.35);
      g.box(painted([200, 204, 200], st, 0.4), -0.68, 0, -0.33, 0.68, 0.85, 0.3, { pz: decal('bench-doors', (p, w, h) => { p.rect(0, 0, w, h, [200, 204, 200]); for (let k = 1; k < 3; k++) p.rect(Math.round((w * k) / 3), 0, 1, h, [120, 124, 120]); for (let k = 0; k < 3; k++) p.rect(Math.round((w * (k + 0.5)) / 3) - 2, Math.round(h * 0.2), 4, 1, [60, 60, 60]); }, [1.36, 0.85]) });
      const flasks: [number, number, RGB][] = [
        [-0.5, 0.05, liquid],
        [-0.25, -0.1, [230, 200, 60]],
        [0.05, 0.08, [230, 70, 200]],
      ];
      for (const [x, z, col] of flasks)
        g.at(move(x, 0.9, z), () => {
          g.lathe(glow(col, 0.5 + 0.5 * c.light), [[0.08, 0], [0.08, 0.04], [0.04, 0.1]], { segs: 10, top: null });
          g.lathe(glass([210, 230, 240], 0.45), [[0.09, 0], [0.09, 0.05], [0.03, 0.16], [0.03, 0.24]], { segs: 10, top: null });
        });
      g.at(move(0.45, 0.9, -0.05), () => {
        g.block(plastic([40, 40, 44]), 0, 0, 0, 0.18, 0.04, 0.22);
        bar(g, plastic([40, 40, 44]), [0, 0.04, -0.08], [0, 0.38, -0.04], 0.05);
        bar(g, plastic([220, 220, 220]), [0, 0.38, -0.06], [0, 0.22, 0.06], 0.045);
      });
      for (const x of [-0.6, -0.45, -0.3]) g.at(move(x, 0.9, -0.25), () => g.cyl(glass([210, 230, 240], 0.55), 0.025, 0, 0.18, 6));
    }
  },
};

// ---------------------------------------------------------------- barriers

const barrier: Family = {
  kinds: ['jersey', 'sandbags', 'barricade', 'tanktrap'],
  pick: [
    [/\b(sandbags?|sand bags?|bags)\b/, 'sandbags'],
    [/\b(wood|wooden|planks?|barricade|boarded)\b/, 'barricade'],
    [/\b(tank ?trap|hedgehog|czech|anti-tank)\b/, 'tanktrap'],
    [/\b(concrete|jersey|road)\b/, 'jersey'],
  ],
  build(c) {
    const { g, st, rng } = c;
    if (c.kind === 'jersey') {
      const conc = mat(`jersey-${st.v % 2}`, { base: 'concrete', repeat: 0.8, ...(st.color ? { color: st.color, keep: 0.5 } : {}) });
      const prof: [number, number][] = [
        [-0.3, 0],
        [0.3, 0],
        [0.3, 0.08],
        [0.1, 0.25],
        [0.08, 0.8],
        [-0.08, 0.8],
        [-0.1, 0.25],
        [-0.3, 0.08],
      ];
      g.at(rotY(90), () => g.extrude(conc, prof, -0.8, 0.8));
      if (st.v % 2 === 0) g.box(stripes(0.3), -0.8, 0.6, 0.085, 0.8, 0.72, 0.092);
    } else if (c.kind === 'sandbags') {
      const bag = mat(`sandbag-${st.v % 2}`, { base: 'fabric', color: st.color ?? [132, 116, 76], keep: 0.15, contrast: 1, repeat: 0.25 });
      // A short wall of bags laid like bricks, bending back a little at the ends.
      const rows = [3, 2, 3, 2];
      rows.forEach((n, r) =>
        Array.from({ length: n }, (_, i) => {
          const x = (i - (n - 1) / 2) * 0.46 + rng.range(-0.02, 0.02);
          const z = -0.18 * Math.abs(x) ** 2 + rng.range(-0.02, 0.02);
          g.at(chain(move(x, 0.1 + r * 0.17, z), rotY(-x * 22 + rng.range(-6, 6)), scale(1, 0.42, 0.6)), () =>
            // A pillow: a rounded box (superellipsoid), a little lumpy.
            g.blob(bag, 0.24, (d) => (1 + 0.05 * Math.sin(d[0] * 5 + i + r)) / Math.pow(d[0] ** 4 + d[1] ** 4 + d[2] ** 4, 0.25), 2, false),
          );
        }),
      );
    } else if (c.kind === 'barricade') {
      const planks = wood(0.5, st.color);
      for (const x of [-0.6, 0.6]) g.box(planks, x - 0.06, 0, -0.06, x + 0.06, 1.1, 0.06);
      const boards: [number, number, number][] = [
        [0.3, 4, 0],
        [0.62, -6, 0.06],
        [0.88, 3, 0],
      ];
      for (const [y, a, dz] of boards) g.at(chain(move(0, y, 0.08 + dz), rotZ(a + rng.range(-2, 2))), () => g.box(planks, -0.8, -0.08, -0.02, 0.8, 0.08, 0.02));
      g.at(chain(move(0, 0.6, 0.12), rotZ(35)), () => g.box(planks, -0.75, -0.07, -0.02, 0.75, 0.07, 0.02));
    } else {
      const beam = steel(st, 0.4, [96, 90, 84]);
      const dirs: V3[] = [
        [1, 1, 0],
        [-1, 1, 0.3],
        [0, 1, -1],
      ];
      for (const d of dirs) {
        const l = Math.hypot(d[0], d[1], d[2]);
        const u: V3 = [(d[0] / l) * 0.75, (d[1] / l) * 0.75, (d[2] / l) * 0.75];
        bar(g, beam, [-u[0], 0.6 - u[1], -u[2]], [u[0], 0.6 + u[1], u[2]], 0.09, 0.04);
        bar(g, beam, [-u[0], 0.6 - u[1], -u[2]], [u[0], 0.6 + u[1], u[2]], 0.04, 0.09);
      }
    }
  },
};

// ---------------------------------------------------------------- ladders

const ladder: Family = {
  kinds: ['metal', 'wood', 'cage'],
  pick: [
    [/\b(wood|wooden|rope|old)\b/, 'wood'],
    [/\b(cage|caged|safety|industrial)\b/, 'cage'],
    [/\b(metal|steel|iron|aluminium)\b/, 'metal'],
  ],
  yaw: -30,
  build(c) {
    const { g, st } = c;
    const H = 2.2;
    const m = c.kind === 'wood' ? wood(0.5, st.color) : st.color ? painted(st.color, st, 0.4) : c.kind === 'cage' ? painted(C.yellow, st, 0.4) : steel(st, 0.5);
    for (const x of [-0.23, 0.23]) g.box(m, x - 0.03, 0, -0.03, x + 0.03, H, 0.03);
    for (let y = 0.28; y < H - 0.1; y += 0.28) {
      if (c.kind === 'wood') g.box(m, -0.21, y - 0.025, -0.02, 0.21, y + 0.025, 0.02);
      else rod(g, m, [-0.21, y, 0], [0.21, y, 0], 0.018, 6);
    }
    if (c.kind === 'cage') {
      for (let y = 0.9; y < H; y += 0.45) g.at(chain(move(0, y, 0.25), rotY(0)), () => torus(g, m, 0.3, 0.015, 12, 4, 200, 80));
      for (const a of [-60, 0, 60]) {
        const r = (a * Math.PI) / 180;
        bar(g, m, [Math.sin(r) * 0.3, 0.9, 0.25 + Math.cos(r) * 0.3], [Math.sin(r) * 0.3, H, 0.25 + Math.cos(r) * 0.3], 0.025);
      }
    }
  },
};

// ---------------------------------------------------------------- rocks

/** A rock's lumpy surface from a few random waves (the same per prop). */
function rockBump(rng: Rng, amount: number, flat: number): (d: V3) => number {
  const waves = Array.from({ length: 7 }, () => ({ d: [rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1)] as V3, f: rng.range(1.5, 4.5), p: rng.range(0, 6.28) }));
  return (d) => {
    let s = 0;
    for (const w of waves) s += Math.sin((d[0] * w.d[0] + d[1] * w.d[1] + d[2] * w.d[2]) * w.f + w.p);
    return Math.max(0.35, 1 + (amount * s) / 3 - (d[1] < -0.3 ? flat * (-0.3 - d[1]) : 0));
  };
}

const rock: Family = {
  kinds: ['rock', 'pile', 'flat', 'boulder', 'boulder2'],
  pick: [
    [/\b(pile|heap|cluster|rocks|stones)\b/, 'pile'],
    [/\b(boulder|huge|big|large)\b/, 'boulder'],
    [/\b(flat|slab)\b/, 'flat'],
  ],
  symmetry: 360,
  build(c) {
    const { g, st, rng } = c;
    const base = st.theme === 'hell' ? 'hell-stone' : /\b(snow|ice)\b/.test(st.words) ? 'ice' : /\b(sand|desert)\b/.test(st.words) ? 'sand' : 'cave-rock';
    const tone: RGB | null = st.color ?? (base === 'cave-rock' ? pick([[122, 116, 106], [112, 106, 96], [126, 116, 100]] as RGB[], st.v) : null);
    const m = mat(`rock-${base}-${st.v % 3}`, { base, repeat: c.kind.startsWith('boulder') ? 2.4 : 1.4, variant: st.v % 2, ...(tone ? { color: tone, keep: 0.35, contrast: 0.8 } : {}), ...(st.condition === 'weathered' ? { overlays: ['moss'] as const } : {}) } as Mat);
    const one = (x: number, z: number, r: number, sq: number, detail: number, amt: number) =>
      g.at(chain(move(x, r * sq * 0.72, z), rotY(rng.range(0, 360)), scale(1, sq, 1)), () => g.blob(m, r, rockBump(rng, amt, 0.9), detail));
    if (c.kind === 'rock') one(0, 0, 0.5, 0.7, 2, 0.28);
    else if (c.kind === 'pile') {
      one(-0.2, -0.05, 0.42, 0.72, 2, 0.3);
      one(0.32, 0.05, 0.3, 0.75, 1, 0.3);
      one(0.02, 0.3, 0.2, 0.7, 1, 0.3);
    } else if (c.kind === 'flat') {
      one(0, 0, 0.6, 0.38, 2, 0.22);
      one(0.55, 0.25, 0.14, 0.8, 1, 0.3);
    } else if (c.kind === 'boulder') one(0, 0, 1.0, 0.85, 2, 0.16);
    else {
      g.at(rotZ(4), () => one(-0.18, 0, 0.9, 0.8, 2, 0.18));
      one(0.75, 0.2, 0.35, 0.7, 1, 0.3);
    }
  },
};

// ---------------------------------------------------------------- logs

const log: Family = {
  kinds: ['log', 'trunk', 'stump'],
  pick: [
    [/\b(stump)\b/, 'stump'],
    [/\b(trunk|fallen tree|uprooted|roots?)\b/, 'trunk'],
  ],
  build(c) {
    const { g, st, rng } = c;
    const bark = mat(`bark-${st.v % 2}`, { base: 'bark', repeat: 0.6, variant: st.v % 2, ...(st.color ? { color: st.color, keep: 0.5 } : {}), ...(st.condition === 'weathered' || /moss/.test(st.words) ? { overlays: ['moss'] } : {}) } as Mat);
    const ends = decal('log-end', ringsFace, [0.5, 0.5]);
    const branch = (p: V3, dir: V3, len: number, r: number) => rod(g, bark, p, [p[0] + dir[0] * len, p[1] + dir[1] * len, p[2] + dir[2] * len], r, 6, false);
    if (c.kind === 'stump') {
      g.lathe(bark, [[0.34, 0], [0.3, 0.1], [0.28, 0.45]], { segs: 12, top: ends, bottom: null });
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2 + rng.range(-0.3, 0.3);
        rod(g, bark, [Math.sin(a) * 0.2, 0.15, Math.cos(a) * 0.2], [Math.sin(a) * 0.55, 0.0, Math.cos(a) * 0.55], 0.07, 6);
      }
      return;
    }
    const L = c.kind === 'trunk' ? 2.6 : 1.6;
    const r0 = c.kind === 'trunk' ? 0.32 : 0.24;
    g.at(chain(move(0, r0 * 0.95, 0), rotY(c.kind === 'trunk' ? -8 : 6), rotZ(90)), () => {
      g.lathe(bark, [[r0, -L / 2], [r0 * 0.92, 0], [r0 * 0.8, L / 2]], { segs: 12, top: ends, bottom: c.kind === 'trunk' ? null : ends });
    });
    branch([0.2, r0 * 1.6, 0.05], [0.4, 0.9, 0.1], 0.35, 0.05);
    branch([-0.3, r0 * 1.5, -0.08], [-0.3, 0.8, -0.5], 0.25, 0.04);
    if (c.kind === 'trunk') {
      branch([0.7, r0 * 1.4, 0.1], [0.6, 0.7, 0.4], 0.6, 0.06);
      branch([1.0, r0 * 1.2, 0.1], [0.4, 0.9, 0.0], 0.35, 0.03);
      for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2;
        const p: V3 = [L / 2 - 0.05, r0 * 0.95 + Math.sin(a) * r0 * 0.8, Math.cos(a) * r0 * 0.8];
        rod(g, bark, p, [p[0] + 0.25 + rng.range(0, 0.2), Math.max(0.02, p[1] + Math.sin(a) * 0.35), p[2] + Math.cos(a) * 0.35], 0.06, 5);
      }
    }
  },
};

// ---------------------------------------------------------------- lamps

const lamp: Family = {
  kinds: ['floor', 'tech', 'lantern', 'hanging', 'street', 'candle'],
  pick: [
    [/\b(lantern|oil lamp)\b/, 'lantern'],
    [/\b(hanging|ceiling|pendant|chandelier)\b/, 'hanging'],
    [/\b(street|lamp ?post|post)\b/, 'street'],
    [/\b(candle|candles|candelabra|torch)\b/, 'candle'],
    [/\b(tech|sci-?fi|column|pillar)\b/, 'tech'],
    [/\b(floor|standing|table lamp|desk lamp)\b/, 'floor'],
  ],
  anims: ['flicker'],
  build(c) {
    const { g, st } = c;
    const lit = st.broken ? 0.15 : c.light;
    const warm: RGB = st.color ?? (st.theme === 'scifi' ? [150, 220, 255] : st.theme === 'hell' ? [255, 90, 40] : [255, 214, 140]);
    const metalM = darkMetal(st, 0.3);
    const bulb = (x: number, y: number, z: number, r: number) => glowBall(c, warm, r, [x, y, z], 0.3 + 0.85 * lit);
    switch (c.kind) {
      case 'floor': {
        g.cyl(metalM, 0.18, 0, 0.03, 12);
        rod(g, metalM, [0, 0.03, 0], [0, 1.42, 0], 0.016, 6);
        bulb(0, 1.47, 0, 0.06);
        const shade = mat(`shade-${ck(warm)}`, { base: 'fabric', color: mixRGB(st.color ?? [226, 204, 160], warm, 0.3), keep: 0, repeat: 0.3, unlit: true, glow: 0.18 + 0.85 * lit });
        g.lathe(shade, [[0.25, 1.36], [0.16, 1.66]], { segs: 14, top: null, bottom: null });
        break;
      }
      case 'tech': {
        const col = steel(st, 0.4, [120, 128, 140]);
        g.lathe(col, [[0.22, 0], [0.22, 0.06], [0.12, 0.12], [0.09, 0.2], [0.09, 1.3], [0.13, 1.36]], { segs: 12 });
        g.cyl(glow(warm, 0.35 + 0.85 * lit), 0.12, 1.36, 1.6, 12, { bottom: null });
        g.lathe(col, [[0.14, 1.6], [0.14, 1.64], [0.06, 1.68]], { segs: 12 });
        for (let k = 0; k < 4; k++) g.at(rotY(k * 90 + 45), () => g.box(col, -0.015, 1.36, 0.115, 0.015, 1.6, 0.135));
        break;
      }
      case 'lantern': {
        const frame = metal(st.gold ? C.brass : [70, 66, 60], 0.2);
        g.cyl(frame, 0.13, 0, 0.04, 8);
        for (let k = 0; k < 4; k++) g.at(rotY(k * 90 + 45), () => g.box(frame, -0.012, 0.04, 0.1, 0.012, 0.34, 0.124));
        g.cyl(glass([255, 236, 190], 0.4), 0.1, 0.04, 0.34, 8, { top: null, bottom: null });
        g.at(chain(move(0, 0.17, 0), scale(1, 1.6, 1)), () => bulb(0, 0, 0, 0.045));
        g.lathe(frame, [[0.15, 0.34], [0.14, 0.37], [0.05, 0.46], [0.03, 0.47]], { segs: 8 });
        g.at(chain(move(0, 0.52, 0), rotX(90)), () => torus(g, frame, 0.05, 0.008, 10, 4));
        break;
      }
      case 'hanging': {
        rod(g, metalM, [0, 0.35, 0], [0, 1.2, 0], 0.008, 4);
        g.lathe(painted(st.color ?? [60, 90, 70], st, 0.3), [[0.3, 0.12], [0.26, 0.16], [0.08, 0.32], [0.04, 0.36]], { segs: 14, bottom: null });
        g.lathe(glow(warm, 0.3 + 0.6 * lit), [[0.29, 0.125], [0.07, 0.31]], { segs: 14, top: null, bottom: null });
        bulb(0, 0.12, 0, 0.08);
        break;
      }
      case 'street': {
        const pole = darkMetal(st, 0.4);
        g.lathe(pole, [[0.16, 0], [0.16, 0.3], [0.08, 0.4], [0.06, 2.8]], { segs: 10 });
        bar(g, pole, [0, 2.75, 0], [0.55, 2.85, 0], 0.05);
        g.at(move(0.6, 2.75, 0), () => {
          g.lathe(pole, [[0.18, 0], [0.12, 0.12], [0.04, 0.16]], { segs: 10, bottom: null });
          g.lathe(glow(warm, 0.35 + 0.8 * lit), [[0.17, -0.002], [0, -0.005]], { segs: 10 });
          bulb(0, -0.02, 0, 0.07);
        });
        break;
      }
      default: {
        const brass = metal(C.brass, 0.2);
        g.lathe(brass, [[0.14, 0], [0.14, 0.02], [0.03, 0.08], [0.025, 0.45]], { segs: 10 });
        bar(g, brass, [-0.22, 0.42, 0], [0.22, 0.42, 0], 0.025);
        for (const x of [-0.22, 0, 0.22]) {
          const h = x === 0 ? 0.48 : 0.44;
          g.at(move(x, h, 0), () => {
            g.cyl(brass, 0.04, -0.02, 0.0, 8);
            g.cyl(plastic([236, 228, 200], 0.03), 0.025, 0.0, 0.16 - Math.abs(x) * 0.2, 8);
          });
          g.at(chain(move(x, h + 0.2 - Math.abs(x) * 0.2, 0), scale(1, 1.8, 1)), () => bulb(0, 0, 0, 0.028));
        }
      }
    }
  },
};

export const WORLD_FAMILIES: Record<string, Family> = {
  crate,
  container,
  construction,
  barrel,
  table,
  chair,
  bench,
  locker,
  shelf,
  bed,
  medical,
  terminal,
  keyboard: keyboardFam,
  server,
  machine,
  pipe,
  electrical,
  vending,
  tank,
  barrier,
  ladder,
  rock,
  log,
  lamp,
};
