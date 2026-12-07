import { describe, expect, it } from 'vitest';
import { BUILTIN_DECORATIONS, decorationProps, getTexture } from '../assets/builtin';
import { getProp } from '../assets/library';
import { buildLevel } from './build';
import { createLevel } from './defaults';
import { setMapPlayerStart } from './maps';
import { createCorridor, createRoom, placeDoor, placeThing } from './ops';
import { HAZARD_TEXTURES, floorHazard } from './powers';
import { ROOM_PRESETS, ROOM_PRESET_GROUPS, bodyReaches, createPresetRoom, furnishRoom, getRoomPreset, hangsOnWall, solidRadius } from './presets';
import { MAX_STEP_UP, type CellPos, type Floor } from './types';
import { validateLevel } from './validate';

const blank = (): Floor => createLevel('Test', 32, 32).floors[0];
const solidAt = (f: Floor) => {
  const s = new Set<number>();
  for (const t of f.things) if (t.type === 'decoration' && t.props.solid === true) s.add(Math.floor(t.y) * f.width + Math.floor(t.x));
  return s;
};

/** Open cells you can walk to from `from`, going round solid furniture. */
function walkable(f: Floor, from: CellPos): Set<number> {
  const solid = solidAt(f);
  const seen = new Set<number>([from.y * f.width + from.x]);
  const todo = [from];
  while (todo.length) {
    const p = todo.pop()!;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const q = { x: p.x + dx, y: p.y + dy };
      const i = q.y * f.width + q.x;
      const c = f.cells[i];
      if (!c || c.kind !== 'floor' || solid.has(i) || seen.has(i)) continue;
      seen.add(i);
      todo.push(q);
    }
  }
  return seen;
}

const openCells = (f: Floor) => f.cells.map((c, i) => (c.kind === 'floor' ? i : -1)).filter((i) => i >= 0);

describe('room presets', () => {
  it('use only built-in pictures and textures', () => {
    const decos = new Set(BUILTIN_DECORATIONS.map((d) => d.id));
    for (const p of ROOM_PRESETS) {
      for (const id of [p.wall, p.floor, p.ceiling]) expect(getTexture(id), `${p.id} ${id}`).toBeTruthy();
      for (const d of [...p.corners, ...p.edge, ...(p.middle ? [p.middle] : [])]) expect(decos.has(d) || !!getProp(d), `${p.id} ${d}`).toBe(true);
      for (const id of [p.centre?.floor, p.centre?.side]) if (id) expect(getTexture(id), `${p.id} centre ${id}`).toBeTruthy();
    }
  });

  it('have unique ids, a known group each, and every group has styles', () => {
    const ids = ROOM_PRESETS.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id, id).toMatch(/^[a-z][a-z0-9_]*$/);
    // 'hospital' is left free on purpose: asking for it suggests 'ward'.
    expect(getRoomPreset('hospital')).toBeUndefined();
    for (const p of ROOM_PRESETS) expect(ROOM_PRESET_GROUPS, p.id).toContain(p.group);
    for (const g of ROOM_PRESET_GROUPS)
      expect(
        ROOM_PRESETS.some((p) => p.group === g),
        g,
      ).toBe(true);
    for (const p of ROOM_PRESETS) expect(p.corners.length, `${p.id} has corner pieces`).toBeGreaterThan(0);
  });

  it('keep the middle piece off water and hurting floors', () => {
    for (const p of ROOM_PRESETS) {
      const wet = !!p.centre?.water || !!(p.centre?.floor && HAZARD_TEXTURES[p.centre.floor]);
      if (wet) expect(p.middle, p.id).toBeUndefined();
    }
  });

  for (const p of ROOM_PRESETS.filter((r) => r.centre)) {
    it(`${p.id}: its centre is set inside a dry, level ring`, () => {
      const c = p.centre!;
      const f = createPresetRoom(blank(), { x: 4, y: 4, w: 12, h: 9 }, p.id);
      const at = (x: number, y: number) => f.cells[y * 32 + x];
      // The ring along the walls keeps the room's floor, at the room's height, dry.
      for (const [x, y] of [
        [5, 5],
        [9, 5],
        [5, 8],
        [14, 8],
        [10, 11],
      ]) {
        expect(at(x, y).floor, `${p.id} ring ${x},${y}`).toBe(p.floor);
        expect(at(x, y).floorHeight).toBe(0);
        expect(at(x, y).water).toBeUndefined();
      }
      // The centre: rows 6..10, columns 6..13.
      for (const [x, y] of [
        [6, 6],
        [13, 10],
        [9, 8],
      ]) {
        const cell = at(x, y);
        const top = c.height ?? 0;
        expect(cell.floor, `${p.id} centre ${x},${y}`).toBe(c.floor ?? p.floor);
        if (c.water) {
          expect(cell.water).toEqual({ depth: c.water.depth, color: c.water.color });
          expect(cell.floorHeight).toBe(top - c.water.depth);
        } else {
          expect(cell.water).toBeUndefined();
          expect(cell.floorHeight).toBe(top);
          // A dais or pit can be climbed in and out of.
          expect(Math.abs(top), p.id).toBeLessThanOrEqual(MAX_STEP_UP);
        }
        expect(cell.ceilingHeight - Math.max(cell.floorHeight, top)).toBeGreaterThanOrEqual(6);
      }
    });
  }

  it('a small room gets no centre', () => {
    // 3 × 3 inside: too small for a ring and a centre.
    const f = createPresetRoom(blank(), { x: 2, y: 2, w: 5, h: 5 }, 'lake');
    for (let y = 3; y <= 5; y++)
      for (let x = 3; x <= 5; x++) {
        expect(f.cells[y * 32 + x].water).toBeUndefined();
        expect(f.cells[y * 32 + x].floorHeight).toBe(0);
      }
  });

  for (const p of ROOM_PRESETS) {
    it(`${p.id}: furnished, and every open cell can still be reached`, () => {
      const f = createPresetRoom(blank(), { x: 4, y: 4, w: 12, h: 9 }, p.id);
      const inside = openCells(f);
      expect(inside.length).toBe(10 * 7);
      expect(f.cells[8 * 32 + 9].floor).toBe(p.centre?.floor ?? p.floor);
      expect(f.cells[4 * 32 + 9].wall).toBe(p.wall);
      if (p.id !== 'corridor') expect(f.things.length, p.id).toBeGreaterThanOrEqual(4);
      // Walk from the middle of the west wall's inside: every open cell without furniture is reachable.
      const solid = solidAt(f);
      const reach = walkable(f, { x: 5, y: 8 });
      for (const i of inside) if (!solid.has(i)) expect(reach.has(i), `${p.id} cell ${i % 32},${Math.floor(i / 32)}`).toBe(true);
      // The middle of each wall is kept clear for a door.
      for (const c of [
        { x: 9, y: 5 },
        { x: 10, y: 11 },
        { x: 5, y: 8 },
        { x: 14, y: 8 },
      ])
        expect(solid.has(c.y * 32 + c.x), `${p.id} wall middle ${c.x},${c.y}`).toBe(false);
    });
  }

  it('keeps the way in clear when a corridor or door is already there', () => {
    let f = blank();
    f = createRoom(f, { x: 2, y: 2, w: 6, h: 6 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' });
    f = createRoom(f, { x: 12, y: 2, w: 12, h: 10 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' });
    // A corridor reaching the east room near its top-left corner, and a door low on its west wall.
    f = createCorridor(
      f,
      { x: 6, y: 3 },
      { x: 13, y: 3 },
      { width: 1, bend: 'horizontal-first', wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' },
    );
    f = placeDoor(f, { x: 12, y: 9 }, { texture: 'door_metal', key: null });
    f = furnishRoom(f, { x: 12, y: 2, w: 12, h: 10 }, 'storage');
    const solid = solidAt(f);
    expect(solid.has(3 * 32 + 13)).toBe(false); // in front of the corridor
    expect(solid.has(9 * 32 + 13)).toBe(false); // in front of the door
    expect(f.things.length).toBeGreaterThan(3);
  });

  it('list signs and other wall pieces only among the corner pieces', () => {
    for (const p of ROOM_PRESETS) for (const d of [...p.edge, ...(p.middle ? [p.middle] : [])]) expect(hangsOnWall(d), `${p.id} ${d}`).toBe(false);
  });

  // buildLevel cuts its doorways after the furniture is in: doors, or corridors up to 3 wide,
  // in the middle of the walls. Wall pieces (signs, shields, stains…) must still have a wall.
  const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_concrete' };
  for (const p of ROOM_PRESETS.filter((r) => r.corners.some(hangsOnWall))) {
    it(`${p.id}: its signs and wall pieces keep a wall, whatever the room size, with doorways on all four sides`, () => {
      let hung = 0;
      for (const w of [3, 4, 5, 6, 7, 8, 9, 12])
        for (const h of [3, 4, 5, 6, 7, 8, 9, 12])
          for (const width of [1, 3])
            for (const round of [Math.floor, Math.ceil]) {
              const level = createLevel('Test', 32, 32);
              const r = { x: 6, y: 6, w, h };
              let f = createPresetRoom(level.floors[0], r, p.id);
              const mx = round(r.x + (w - 1) / 2);
              const my = round(r.y + (h - 1) / 2);
              const ways: [CellPos, CellPos][] = [
                [
                  { x: mx, y: r.y },
                  { x: mx, y: r.y - 3 },
                ],
                [
                  { x: mx, y: r.y + h - 1 },
                  { x: mx, y: r.y + h + 2 },
                ],
                [
                  { x: r.x, y: my },
                  { x: r.x - 3, y: my },
                ],
                [
                  { x: r.x + w - 1, y: my },
                  { x: r.x + w + 2, y: my },
                ],
              ];
              for (const [a, b] of ways)
                f = width === 1 ? placeDoor(f, a, { texture: 'door_metal', key: null }) : createCorridor(f, a, b, { width, bend: 'horizontal-first', ...look });
              const off = validateLevel({ ...level, floors: [f] }, (id) => !!getTexture(id)).filter((q) => q.id.startsWith('prop-off-wall'));
              expect(
                off.map((q) => q.message),
                `${p.id} ${w} × ${h}, doorways ${width} wide`,
              ).toEqual([]);
              hung += f.things.filter((t) => typeof t.props.art === 'string' && hangsOnWall(t.props.art)).length;
            }
      // Not vacuous: big rooms do show them.
      expect(hung, p.id).toBeGreaterThan(0);
    });
  }

  it('a narrow room gets no furniture in the way, and a tiny or unknown one is left alone', () => {
    const passage = createPresetRoom(blank(), { x: 2, y: 2, w: 10, h: 4 }, 'office');
    expect(solidAt(passage).size).toBe(0);
    const tiny = createPresetRoom(blank(), { x: 2, y: 2, w: 3, h: 3 }, 'storage');
    expect(tiny.things).toHaveLength(0);
    const f = blank();
    expect(createPresetRoom(f, { x: 2, y: 2, w: 8, h: 8 }, 'no-such-room')).toBe(f);
  });

  // A big solid prop (a tree, a vehicle) reaches into the cells round it. Nothing solid may
  // stand in, or reach into, the middle of a wall or the cell just inside it.
  for (const p of ROOM_PRESETS) {
    it(`${p.id}: nothing solid stands in or reaches into a wall middle, whatever the room size`, () => {
      for (const w of [3, 4, 5, 6, 7, 8, 9, 10, 12, 16])
        for (const h of [3, 4, 5, 6, 7, 9, 12]) {
          const r = { x: 4, y: 4, w, h };
          const f = createPresetRoom(createLevel('Test', 32, 32).floors[0], r, p.id);
          const [x0, y0, x1, y1] = [r.x + 1, r.y + 1, r.x + w - 2, r.y + h - 2];
          const mids: CellPos[] = [];
          for (const x of [Math.floor((x0 + x1) / 2), Math.ceil((x0 + x1) / 2)])
            for (const y of [y0, y0 + 1, y1, y1 - 1]) if (y >= y0 && y <= y1) mids.push({ x, y });
          for (const y of [Math.floor((y0 + y1) / 2), Math.ceil((y0 + y1) / 2)])
            for (const x of [x0, x0 + 1, x1, x1 - 1]) if (x >= x0 && x <= x1) mids.push({ x, y });
          for (const t of f.things) {
            const rad = solidRadius(t);
            for (const c of mids)
              expect(bodyReaches(t.x, t.y, rad, c), `${p.id} ${w} × ${h}: ${String(t.props.art)} at ${t.x},${t.y} reaches ${c.x},${c.y}`).toBe(false);
          }
        }
    });
  }

  it('solidRadius matches the bodies the game gives decorations', () => {
    expect(solidRadius({ type: 'decoration', props: decorationProps('deco_crate') })).toBeCloseTo(0.3);
    expect(solidRadius({ type: 'decoration', props: { art: 'deco_lamp' } })).toBe(0); // not solid
    expect(solidRadius({ type: 'enemy_zombie', props: {} })).toBe(0);
    expect(bodyReaches(5.5, 5.5, 0.9, { x: 6, y: 5 })).toBe(true);
    expect(bodyReaches(5.5, 5.5, 0.45, { x: 6, y: 5 })).toBe(false);
  });

  // buildLevel puts the start, keys, objects and the exit only where a player can stand:
  // not on lava or acid, not in water, not inside a big prop.
  for (const p of ROOM_PRESETS) {
    it(`${p.id}: buildLevel puts the start, keys and exit on dry, safe floor`, () => {
      for (const [w, h] of [
        [14, 11],
        [9, 8],
        [6, 6],
      ]) {
        const { level } = buildLevel({
          width: 32,
          height: 32,
          rooms: [
            { id: 'a', x: 2, y: 2, w, h, preset: p.id },
            { id: 'b', x: 2 + w + 3, y: 2, w: 6, h: 6 },
          ],
          links: [{ from: 'a', to: 'b', door: true, key: 'red' }],
          things: [{ type: 'pickup_health', room: 'a', count: 3 }],
          start: 'a',
          exit: 'a',
        });
        const f = level.floors[0];
        const bodies = f.things.map((t) => ({ t, r: solidRadius(t) })).filter((b) => b.r > 0);
        const placed = f.things.filter((t) => t.type === 'player_start' || t.type === 'exit' || t.type.startsWith('key_') || t.type.startsWith('pickup_'));
        expect(
          placed.filter((t) => t.type === 'player_start'),
          `${p.id} ${w} × ${h} start`,
        ).toHaveLength(1);
        for (const t of placed) {
          const c = f.cells[Math.floor(t.y) * f.width + Math.floor(t.x)];
          const where = `${p.id} ${w} × ${h}: ${t.type} at ${t.x},${t.y}`;
          expect(c.water, where).toBeUndefined();
          expect(floorHazard(c), where).toBeNull();
          for (const b of bodies) expect(Math.hypot(b.t.x - t.x, b.t.y - t.y), `${where} inside ${String(b.t.props.art)}`).toBeGreaterThanOrEqual(b.r + 0.24);
        }
        const unsafe = validateLevel(level, (id) => !!getTexture(id)).filter((q) => /^(on-hazard|in-deep-water):/.test(q.id));
        expect(unsafe.map((q) => q.message)).toEqual([]);
      }
    });
  }

  it('the map check warns about a start, key or exit on lava or in deep water', () => {
    const level = createLevel('Test', 32, 32);
    let f = createPresetRoom(level.floors[0], { x: 2, y: 2, w: 14, h: 11 }, 'volcanic_cave');
    f = placeThing(f, 'key_red', { x: 10, y: 7 });
    f = createPresetRoom(f, { x: 2, y: 16, w: 14, h: 11 }, 'lake');
    f = placeThing(f, 'exit', { x: 9, y: 21 });
    const built = setMapPlayerStart({ ...level, floors: [f] }, f.id, { x: 9, y: 7 }, 0);
    const ids = validateLevel(built, (id) => !!getTexture(id)).map((q) => q.id.split(':')[0]);
    expect(ids.filter((i) => i === 'on-hazard')).toHaveLength(2);
    expect(ids).toContain('in-deep-water');
  });
});
