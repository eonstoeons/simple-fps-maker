/** 0.7: lifts, secrets, floors that hurt, light effects, teleporters, power-up settings, copy and paste. */
import { describe, expect, it } from 'vitest';
import { copyArea, pasteArea } from './clip';
import { createLevel, createProject } from './defaults';
import { editFloor, setMapPlayerStart } from './maps';
import { normalizeProject } from './normalize';
import { createRoom, placeDoor, placeThing, setThingProps, toggleLink, updateCells } from './ops';
import { DEFAULT_POWERS } from './powers';
import { defaultRules, normalizeRules } from './rules';
import { buildSpace, canStepSpans, cellSpan, spanAt, standHeight } from './space';
import { PLAYER_HEIGHT, type Floor, type Level } from './types';
import { reachableFromStart, validateLevel } from './validate';
import { callLift, collectLifts, stepLifts } from '../runtime/lifts';

const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const on = (l: Level, fn: (f: Floor) => Floor) => editFloor(l, l.floors[0].id, fn);
const ids = (l: Level) => validateLevel(l, () => true).map((p) => p.id.split(':')[0]);

/** A 12×6 room (inside x 1..10, y 1..4), ceiling 24 so lifts have room. */
function room(): Level {
  let l = on(createLevel('t', 12, 6), (f) => createRoom(f, { x: 0, y: 0, w: 12, h: 6 }, tex));
  l = on(l, (f) =>
    updateCells(
      f,
      f.cells.map((_, i) => i),
      (c) => (c.kind === 'floor' ? { ...c, ceilingHeight: 24 } : c),
    ),
  );
  return setMapPlayerStart(l, l.floors[0].id, { x: 1, y: 1 });
}
const idx = (l: Level, x: number, y: number) => y * l.floors[0].width + x;

describe('lifts', () => {
  it('rest where their floor is and can reach a ledge at the other end', () => {
    // A ledge 16 steps up at x 8..10, a lift cell at x 7 that goes up to it.
    let l = room();
    l = on(l, (f) =>
      updateCells(
        f,
        [1, 2, 3, 4].flatMap((y) => [8, 9, 10].map((x) => y * 12 + x)),
        (c) => ({ ...c, floorHeight: 16 }),
      ),
    );
    const space0 = buildSpace(l);
    const reach0 = reachableFromStart(l, space0)!;
    expect(reach0[0][idx(l, 9, 2)]).toBe(0); // too high to climb
    l = on(l, (f) => updateCells(f, [idx(l, 7, 2)], (c) => ({ ...c, lift: { to: 16, wait: 3, speed: 16 } })));
    const space = buildSpace(l);
    const s = cellSpan(space, 0, 7, 2);
    expect(space.liftTop[s]).toBe(16);
    expect(standHeight(space, 0, 7.5, 2.5)).toBe(0);
    // The lift joins the floor next to it (at rest) and the ledge (at the top).
    expect(canStepSpans(space, cellSpan(space, 0, 6, 2), s)).toBe(true);
    expect(canStepSpans(space, s, cellSpan(space, 0, 8, 2))).toBe(true);
    expect(reachableFromStart(l, space)![0][idx(l, 9, 2)]).toBe(1);
    expect(ids(l)).not.toContain('unreachable');
  });

  it('move together, wait at the top, come back, and turn back when someone would be squeezed', () => {
    let l = room();
    l = on(l, (f) => updateCells(f, [idx(l, 4, 2), idx(l, 5, 2)], (c) => ({ ...c, lift: { to: 8, wait: 1, speed: 16 } })));
    const lifts = collectLifts(l, buildSpace(l));
    expect(lifts).toHaveLength(1);
    expect(lifts[0].cells).toHaveLength(2);
    const lift = lifts[0];
    expect(callLift(lift)).toBe(true);
    stepLifts(lifts, 0.25, () => false);
    expect(lift.pos).toBe(4);
    stepLifts(lifts, 0.5, () => false);
    expect(lift.pos).toBe(8);
    stepLifts(lifts, 1.01, () => false); // waited: starts back
    expect(lift.target).toBe(0);
    stepLifts(lifts, 1, () => false);
    expect(lift.pos).toBe(0);
    // Something in the way above: it goes back down instead.
    callLift(lift);
    stepLifts(lifts, 0.1, () => true);
    expect(lift.target).toBe(0);
  });

  it('warn when there is no room for the player at the top', () => {
    let l = room();
    l = on(l, (f) => updateCells(f, [idx(l, 5, 2)], (c) => ({ ...c, lift: { to: 24 - PLAYER_HEIGHT + 1, wait: 3, speed: 16 } })));
    expect(ids(l)).toContain('lift-no-room');
  });
});

describe('special cells survive saving and loading', () => {
  it('keeps lifts, secrets, floors that hurt and light effects, and drops bad ones', () => {
    let l = room();
    l = on(l, (f) => updateCells(f, [idx(l, 2, 2)], (c) => ({ ...c, lift: { to: 8, wait: 2, speed: 20, touch: true } })));
    l = on(l, (f) => updateCells(f, [idx(l, 3, 2)], (c) => ({ ...c, secret: true, hazard: 'lava', lightFx: 'flicker' })));
    // A lift that goes nowhere, and a made-up hazard.
    l = on(l, (f) => updateCells(f, [idx(l, 4, 2)], (c) => ({ ...c, lift: { to: c.floorHeight, wait: 2, speed: 20 } })));
    l = on(l, (f) => updateCells(f, [idx(l, 5, 2)], (c) => ({ ...c, hazard: 'custard' as never })));
    const p = createProject('p');
    p.levels = [l];
    const back = normalizeProject(JSON.parse(JSON.stringify(p))).project!.levels[0].floors[0];
    expect(back.cells[idx(l, 2, 2)].lift).toEqual({ to: 8, wait: 2, speed: 20, touch: true });
    expect(back.cells[idx(l, 3, 2)]).toMatchObject({ secret: true, hazard: 'lava', lightFx: 'flicker' });
    expect(back.cells[idx(l, 4, 2)].lift).toBeUndefined();
    expect(back.cells[idx(l, 5, 2)].hazard).toBeUndefined();
  });

  it('keeps power-up, hazard and barrel settings within their limits', () => {
    const r = defaultRules();
    expect(r.powerups).toEqual(DEFAULT_POWERS);
    const bad = JSON.parse(JSON.stringify(r));
    bad.powerups.speed.amount = 99;
    bad.powerups.invuln.seconds = -5;
    bad.hazards.lava = 5000;
    bad.barrels.radius = 'big';
    delete bad.powerups.mega;
    const fixed = normalizeRules(bad);
    expect(fixed.powerups.speed.amount).toBe(3);
    expect(fixed.powerups.invuln.seconds).toBe(1);
    expect(fixed.powerups.mega).toEqual(DEFAULT_POWERS.mega);
    expect(fixed.hazards.lava).toBe(200);
    expect(fixed.barrels.radius).toBe(r.barrels.radius);
  });
});

describe('teleporters', () => {
  /** Two rooms with no way between them except a teleporter. */
  function islands(): Level {
    let l = on(createLevel('t', 20, 8), (f) => createRoom(createRoom(f, { x: 0, y: 0, w: 8, h: 8 }, tex), { x: 11, y: 0, w: 8, h: 8 }, tex));
    l = setMapPlayerStart(l, l.floors[0].id, { x: 2, y: 2 });
    return on(l, (f) => placeThing(f, 'exit', { x: 15, y: 4 }));
  }

  it('count as a way across when checking the map', () => {
    let l = islands();
    expect(ids(l)).toContain('exit-unreachable');
    l = on(l, (f) => placeThing(f, 'teleport_dest', { x: 13, y: 3 }, 0, 'thg_dest'));
    l = on(l, (f) => placeThing(f, 'teleporter', { x: 4, y: 4 }, 0, 'thg_tele', { to: 'thg_dest' }));
    const found = ids(l);
    expect(found).not.toContain('exit-unreachable');
    expect(found).not.toContain('teleport-nowhere');
  });

  it('warn when they go nowhere, and destinations without a teleporter are noted', () => {
    let l = islands();
    l = on(l, (f) => placeThing(f, 'teleporter', { x: 4, y: 4 }, 0, 'thg_tele'));
    l = on(l, (f) => placeThing(f, 'teleport_dest', { x: 13, y: 3 }, 0, 'thg_dest'));
    expect(ids(l)).toEqual(expect.arrayContaining(['teleport-nowhere', 'teleport-dest-unused']));
  });
});

describe('copy and paste', () => {
  it('copies cells and the objects in them, and pastes them elsewhere with new ids', () => {
    let l = room();
    l = on(l, (f) => updateCells(f, [idx(l, 2, 2)], (c) => ({ ...c, floorHeight: 2, secret: true })));
    l = on(l, (f) => placeThing(f, 'pickup_health', { x: 2, y: 2 }, 0, 'thg_a'));
    const f = l.floors[0];
    const clip = copyArea(f, [idx(l, 2, 2), idx(l, 3, 2), idx(l, 2, 3)])!;
    expect(clip).toMatchObject({ w: 2, h: 2 });
    expect(clip.cells.filter(Boolean)).toHaveLength(3); // an L, not a square
    expect(clip.things).toHaveLength(1);
    const r = pasteArea(f, clip, { x: 7, y: 1 });
    expect(r.floor.cells[idx(l, 7, 1)]).toMatchObject({ floorHeight: 2, secret: true });
    expect(r.floor.cells[idx(l, 8, 2)].floorHeight).toBe(f.cells[idx(l, 8, 2)].floorHeight); // the hole stays as it was
    const pasted = r.floor.things.find((t) => t.type === 'pickup_health' && t.id !== 'thg_a')!;
    expect(pasted).toMatchObject({ x: 7.5, y: 1.5 });
    expect(r.things).toEqual([pasted.id]);
    expect(r.cells).toHaveLength(3);
  });

  it('keeps switches working: links inside move with the copy, links outside stay', () => {
    let l = room();
    l = on(l, (f) => placeDoor(f, { x: 3, y: 1 }, { key: null, texture: 'door_metal' }));
    l = on(l, (f) => placeThing(f, 'switch', { x: 2, y: 1 }, 270, 'thg_sw'));
    l = on(l, (f) => toggleLink(f, 'thg_sw', { x: 3, y: 1 }));
    l = on(l, (f) => toggleLink(f, 'thg_sw', { x: 9, y: 4 }));
    const f = l.floors[0];
    const clip = copyArea(f, [idx(l, 2, 1), idx(l, 3, 1)])!;
    const r = pasteArea(f, clip, { x: 6, y: 1 });
    const sw = r.floor.things.find((t) => t.type === 'switch' && t.id !== 'thg_sw')!;
    expect(sw.links).toEqual([
      { x: 7, y: 1 },
      { x: 9, y: 4 },
    ]);
  });

  it('sends a copied teleporter to the copied destination', () => {
    let l = room();
    l = on(l, (f) => placeThing(f, 'teleport_dest', { x: 3, y: 2 }, 90, 'thg_d'));
    l = on(l, (f) => setThingProps(placeThing(f, 'teleporter', { x: 2, y: 2 }, 0, 'thg_t'), 'thg_t', { to: 'thg_d' }));
    const f = l.floors[0];
    const r = pasteArea(f, copyArea(f, [idx(l, 2, 2), idx(l, 3, 2)])!, { x: 6, y: 3 });
    const t = r.floor.things.find((q) => q.type === 'teleporter' && q.id !== 'thg_t')!;
    const d = r.floor.things.find((q) => q.type === 'teleport_dest' && q.id !== 'thg_d')!;
    expect(t.props.to).toBe(d.id);
    // Copying only the teleporter keeps the old destination.
    const r2 = pasteArea(f, copyArea(f, [idx(l, 2, 2)])!, { x: 8, y: 4 });
    expect(r2.floor.things.find((q) => q.type === 'teleporter' && q.x === 8.5)!.props.to).toBe('thg_d');
  });

  it('never copies the player start', () => {
    const l = room();
    expect(copyArea(l.floors[0], [idx(l, 1, 1)])!.things).toEqual([]);
    expect(spanAt(buildSpace(l), 1, 1, 0.01)).toBeGreaterThanOrEqual(0);
  });
});
