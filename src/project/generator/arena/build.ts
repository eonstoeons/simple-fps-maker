/**
 * ARENA: from a drawn board to the map's cells, and to the plan and the build record the rest of the generator works
 * from (populate places items, starts and entries by the plan's areas; the cover, fair-start and horde passes read it
 * too). Looks come from the theme's (and the place's) rooms: the middle a hall or open ground, the belt rooms, the
 * walkways corridors, the horde gates a darker look of their own.
 */
import type { Rng } from '../../../music/rng';
import { EMPTY_CELL } from '../../defaults';
import { furnishRoom, solidRadius } from '../../presets';
import { SKY, type Cell, type CellPos, type Floor } from '../../types';
import type { ThemeKit } from '../catalog';
import type { AreaLook, Built, Opening, ZoneLook } from '../geometry';
import type { Area, Link, Plan } from '../plan';
import { RULES } from '../rules';
import type { SettingId } from '../themes';
import { FLOOR, MAT, WALL, type Board } from './board';
import type { Layout } from './layouts';

const N4: readonly [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The arena's palette (one zone): like the campaign generator's zone look, from the theme kit. */
export function arenaZone(kit: ThemeKit, rng: Rng, light: number): ZoneLook {
  const p = kit.presets;
  const anchor = rng.pick(p.rooms);
  const others = p.rooms.filter((x) => x.wall !== anchor.wall);
  const other = others.length ? rng.pick(others) : anchor;
  const hall = rng.pick(p.halls);
  const outdoor = rng.pick(p.outdoor);
  const cave = rng.pick(p.caves);
  const indoorCeil = (x: string, alt: string) => (x === SKY ? (alt === SKY ? 'ceil_concrete' : alt) : x);
  return {
    kit,
    wall: anchor.wall,
    accent: other.wall !== anchor.wall ? other.wall : hall.wall,
    floor: anchor.floor,
    alt: other.floor !== anchor.floor ? other.floor : hall.floor,
    corridor: hall.floor !== anchor.floor ? hall.floor : other.floor,
    ceiling: indoorCeil(anchor.ceiling, hall.ceiling),
    light,
    outdoor: { floor: outdoor.floor, wall: kit.theme.outdoorWall || outdoor.wall, preset: outdoor.id },
    cave: { wall: cave.wall, floor: cave.floor, ceiling: indoorCeil(cave.ceiling, 'ceil_cave'), preset: cave.id, tunnel: hall.floor },
  };
}

/** Drop regions with no cells and number the rest 0..n-1 (plan areas are indexed by id). */
function renumber(b: Board, layout: Layout): Map<number, number> {
  const count = new Int32Array(b.regions.length);
  for (let i = 0; i < b.n; i++) if (b.k[i] === FLOOR && b.reg[i] >= 0) count[b.reg[i]]++;
  const map = new Map<number, number>();
  const kept = b.regions.filter((r) => count[r.id] > 0);
  kept.forEach((r, k) => map.set(r.id, k));
  for (let i = 0; i < b.n; i++) if (b.reg[i] >= 0) b.reg[i] = map.get(b.reg[i]) ?? -1;
  b.regions = kept.map((r, k) => ({ ...r, id: k }));
  for (const g of b.gates) g.region = map.get(g.region) ?? -1;
  const bal = new Map<number, CellPos[]>();
  for (const [r, cells] of layout.balconies) if (map.has(r)) bal.set(map.get(r)!, cells);
  layout.balconies = bal;
  layout.start = map.get(layout.start) ?? 0;
  layout.hub = map.get(layout.hub) ?? 0;
  return map;
}

export interface ArenaBuild {
  plan: Plan;
  zoneLooks: ZoneLook[];
  lookOf: number[];
  looks: AreaLook[];
  /** Write the board into the map's (empty) floor. */
  build: (floor: Floor) => Built;
}

/** Plan and looks for a drawn arena; `build` writes its cells. */
export function arenaBuild(layout: Layout, kit: ThemeKit, setting: SettingId, rng: Rng, dark: number, mirrored: boolean, propCap = 40): ArenaBuild {
  const b = layout.board;
  renumber(b, layout);
  const W = b.W;
  const H = b.H;
  const zone = arenaZone(kit, rng.fork('zone'), kit.theme.light.base + dark);
  const regions = b.regions;
  const cellsOf = regions.map(() => [] as CellPos[]);
  for (let i = 0; i < b.n; i++) if (b.k[i] === FLOOR && b.reg[i] >= 0) cellsOf[b.reg[i]].push({ x: i % W, y: Math.floor(i / W) });
  // Each region's main level (its most common floor height) and its highest floor.
  const baseH = cellsOf.map((cs) => {
    const t = new Map<number, number>();
    for (const p of cs) t.set(b.h[b.i(p.x, p.y)], (t.get(b.h[b.i(p.x, p.y)]) ?? 0) + 1);
    return [...t].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0] ?? 0;
  });
  const topH = cellsOf.map((cs) => Math.max(0, ...cs.map((p) => b.h[b.i(p.x, p.y)])));

  // Links: region pairs a player walks between, and where.
  const raw = b.links();
  const links: Link[] = raw.map((l) => ({ a: l.a, b: l.b, kind: 'open', width: Math.min(4, Math.max(1, l.cells.length)) }));
  // Graph distance from the start, and the way from the start to the middle (the "main" areas). Gates, their passages
  // and the loop (where nothing is put) count as 0, so the "far" rooms that get the strong weapons are rooms that can
  // hold them, not gates (QA2-3: one weapon on a sci-fi horde map).
  const unused = (r: number) => !!(regions[r].gate || regions[r].pass || regions[r].label.includes('gate passage'));
  const depth = regions.map(() => -1);
  const prev = regions.map(() => -1);
  depth[layout.start] = 0;
  for (const into of [false, true]) {
    const q = into ? regions.map((r) => r.id).filter((r) => depth[r] >= 0) : [layout.start];
    while (q.length) {
      const a = q.shift()!;
      for (const l of links) {
        const o = l.a === a ? l.b : l.b === a ? l.a : -1;
        if (o < 0 || depth[o] >= 0 || (!into && unused(o))) continue;
        depth[o] = depth[a] + 1;
        prev[o] = a;
        q.push(o);
      }
    }
  }
  for (const r of regions) if (unused(r.id)) depth[r.id] = 0;
  const main = new Set<number>();
  for (let a = layout.hub; a >= 0; a = prev[a]) main.add(a);

  // Looks: a preset per region from the theme's rooms (the place's own when it has them), no two joined ones alike.
  const used = new Map<number, string>();
  const lr = rng.fork('looks');
  const looks: AreaLook[] = regions.map((r) => {
    const light0 = kit.theme.light.base + dark + (RULES.light[r.role] ?? 0) + (main.has(r.id) ? RULES.light.mainBoost : 0) + (r.gate ? -10 : 0);
    const light = clamp(Math.round(light0), r.gate ? 12 : 22, 95);
    if (r.kind === 'yard') {
      used.set(r.id, zone.outdoor.preset);
      return {
        preset: zone.outdoor.preset,
        wall: zone.outdoor.wall,
        floor: zone.outdoor.floor,
        ceiling: SKY,
        light: clamp(light + 18, 30, 100),
        ceilingHeight: RULES.ceilings.yard,
      };
    }
    const p = kit.presets;
    const list =
      r.role === 'hub'
        ? p.halls
        : r.gate
          ? p.small
          : r.role === 'path'
            ? [...p.halls, ...p.rooms]
            : r.role === 'base'
              ? kit.entry?.length
                ? kit.entry
                : p.rooms
              : p.rooms;
    const near = new Set(links.filter((l) => l.a === r.id || l.b === r.id).map((l) => used.get(l.a === r.id ? l.b : l.a)));
    const choices = list.filter((x) => !near.has(x.id));
    const preset = lr.pick(choices.length ? choices : list);
    used.set(r.id, preset.id);
    const special = r.role === 'hub' || r.role === 'base';
    return {
      preset: preset.id,
      wall: special ? zone.accent : preset.wall,
      floor: special ? zone.alt : preset.floor,
      ceiling: preset.ceiling === SKY ? zone.ceiling : preset.ceiling,
      light,
      ceilingHeight: Math.max(r.ceil, r.role === 'hub' ? RULES.ceilings.big : RULES.ceilings.room),
    };
  });

  const areas: Area[] = regions.map((r) => {
    const cs = cellsOf[r.id];
    const xs = cs.map((p) => p.x);
    const ys = cs.map((p) => p.y);
    const x0 = Math.max(0, Math.min(...xs) - 1);
    const y0 = Math.max(0, Math.min(...ys) - 1);
    const x1 = Math.min(W - 1, Math.max(...xs) + 1);
    const y1 = Math.min(H - 1, Math.max(...ys) + 1);
    const plots = [...new Set(cs.map((p) => `${Math.floor(p.x / 8)},${Math.floor(p.y / 8)}`))].map((k) => {
      const [c, rr] = k.split(',').map(Number);
      return { c, r: rr };
    });
    return {
      id: r.id,
      kind: r.kind,
      plots,
      rect: { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 },
      zone: 0,
      role: r.role,
      depth: Math.max(0, depth[r.id]),
      main: main.has(r.id),
      big: cs.length >= 150,
      floorHeight: baseH[r.id],
      ...(r.side !== undefined ? { side: r.side } : {}),
      ...(r.gate ? { archetype: 'gate' } : {}),
    };
  });
  const cols = Math.ceil(W / 8);
  const rows = Math.ceil(H / 8);
  const plan: Plan = {
    W,
    H,
    cols,
    rows,
    P: 8,
    margin: 1,
    colX: Array.from({ length: cols }, (_, c) => c * 8),
    colW: Array.from({ length: cols }, (_, c) => Math.min(8, W - c * 8)),
    rowY: Array.from({ length: rows }, (_, r) => r * 8),
    rowH: Array.from({ length: rows }, (_, r) => Math.min(8, H - r * 8)),
    ax: Array.from({ length: cols }, (_, c) => c * 8 + 3),
    ay: Array.from({ length: rows }, (_, r) => r * 8 + 3),
    setting,
    areas,
    links,
    zones: 1,
    start: layout.start,
    exit: null,
    keys: [],
    boss: null,
    mirrored,
  };
  const lookOf = regions.map(() => 0);

  const build = (floor: Floor): Built => {
    const cells: Cell[] = floor.cells.slice();
    const owner = new Int16Array(W * H).fill(-1);
    const lane = new Uint8Array(W * H);
    const gateRegs = new Set(regions.map((r) => r.id).filter(unused));
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (b.k[i] === FLOOR) {
          const r = b.reg[i];
          const reg = regions[r];
          const look = looks[r];
          const h = b.h[i];
          const sky = reg.kind === 'yard';
          const raised = h > baseH[r];
          const mat = b.mat[i];
          // Raised and sunken parts keep their region's floor (one space to move about in; their sides carry the trim);
          // gates take the floor of what they open to (set below).
          const floorTex = mat === MAT.path && reg.role === 'path' && !sky ? zone.corridor : look.floor;
          const ceilTop = sky ? h + RULES.ceilings.yard : Math.max(baseH[r] + look.ceilingHeight, topH[r] + 8, h + 8);
          cells[i] = {
            ...EMPTY_CELL,
            kind: 'floor',
            wall: b.st[i] ? kit.step : raised ? kit.trim : look.wall,
            floor: floorTex,
            ceiling: sky ? SKY : look.ceiling,
            floorHeight: h,
            ceilingHeight: ceilTop,
            light: look.light,
            door: null,
            ...(b.st[i] ? { stairs: b.st[i] } : {}),
          };
          owner[i] = gateRegs.has(r) ? -1 : r;
          if (gateRegs.has(r) || b.st[i]) lane[i] = 1;
        } else if (b.k[i] === WALL) {
          let tex = '';
          if (b.cov[i]) tex = zone.accent;
          else
            for (const [dx, dy] of N4) {
              const X = x + dx;
              const Y = y + dy;
              if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
              const j = Y * W + X;
              if (b.k[j] === FLOOR && b.reg[j] >= 0) {
                tex = looks[b.reg[j]].wall;
                break;
              }
            }
          if (!tex) {
            // A corner cell: the first floor diagonal to it.
            for (const [dx, dy] of [
              [1, 1],
              [-1, 1],
              [1, -1],
              [-1, -1],
            ]) {
              const j = (y + dy) * W + x + dx;
              if (x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H && b.k[j] === FLOOR && b.reg[j] >= 0) {
                tex = looks[b.reg[j]].wall;
                break;
              }
            }
          }
          cells[i] = { ...EMPTY_CELL, kind: 'wall', wall: tex || zone.wall };
        }
      }
    // Gates: the floor of the ground their passages open onto (spread from it), so a gate reads as part of the way in.
    {
      const q: number[] = [];
      const done = new Uint8Array(W * H);
      for (let i = 0; i < W * H; i++)
        if (b.k[i] === FLOOR && !gateRegs.has(b.reg[i])) {
          done[i] = 1;
          q.push(i);
        }
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        const x = i % W;
        const y = (i - x) / W;
        for (const [dx, dy] of N4) {
          const X = x + dx;
          const Y = y + dy;
          if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
          const j = Y * W + X;
          if (done[j] || b.k[j] !== FLOOR) continue;
          done[j] = 1;
          cells[j] = { ...cells[j], floor: cells[i].floor };
          q.push(j);
        }
      }
    }
    // Keep the way clear: round every doorway, and where stairs start and end.
    const clearAround = (x: number, y: number, r: number) => {
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) if (x + dx >= 0 && y + dy >= 0 && x + dx < W && y + dy < H) lane[(y + dy) * W + x + dx] = 1;
    };
    for (const d of b.doors) for (const p of d) clearAround(p.x, p.y, 1);
    for (let i = 0; i < b.n; i++) if (b.st[i]) clearAround(i % W, Math.floor(i / W), 1);
    // Furniture from each region's room preset (not in gates or on the loop), then anything solid in the way goes: in a
    // lane (doorways, stairs, gates), on a raised walkway, or off its region's floor. Kept within the size's budget.
    let fl: Floor = { ...floor, cells, things: [] };
    if (propCap > 0) for (const a of areas) if (!gateRegs.has(a.id)) fl = furnishRoom(fl, a.rect, looks[a.id].preset);
    const inWay = (t: Floor['things'][number]) => {
      const x = Math.floor(t.x);
      const y = Math.floor(t.y);
      const i = y * W + x;
      if (b.k[i] !== FLOOR || owner[i] < 0) return true;
      if (solidRadius(t) <= 0) return false;
      if (b.h[i] !== baseH[owner[i]]) return true;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (lane[(y + dy) * W + x + dx] || b.st[(y + dy) * W + x + dx]) return true;
      return false;
    };
    let props = fl.things.filter((t) => !inWay(t));
    if (props.length > propCap) {
      const pr = rng.fork('props');
      const order = props.map((t, k) => ({ k, r: pr.next() + (solidRadius(t) > 0 ? 0 : 0.35) }));
      const keep = new Set(
        order
          .sort((p, q) => p.r - q.r || p.k - q.k)
          .slice(0, propCap)
          .map((o) => o.k),
      );
      props = props.filter((_, k) => keep.has(k));
    }
    const openings: Opening[] = raw.map((l, k) => {
      const mid = l.cells[Math.floor(l.cells.length / 2)];
      return { link: k, at: { x: mid.x, y: mid.y }, area: l.a, corridor: [], door: 'none' };
    });
    return {
      floor: { ...floor, cells, things: [...floor.things, ...props] },
      looks,
      zoneLooks: [zone],
      openings,
      owner,
      lane,
      balconies: layout.balconies,
      windows: [],
      shapes: 0,
      lookOf,
    };
  };
  return { plan, zoneLooks: [zone], lookOf, looks, build };
}
