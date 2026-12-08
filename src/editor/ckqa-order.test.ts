/**
 * CKQA: checkpoint numbers follow the player's way through, in the regular map editor (owner spec Block 7). Edits go
 * through the script API and the editor store, as the editor's own tools do, and the live numbering
 * (src/editor/checkpointOrder.ts) is flushed before reading, as save, play and export do. The numbers are read three
 * ways: as stored on the map (the editor labels, the saved project), as the game numbers them (activation and
 * respawn), and after a save and reopen (normalizeProject). Coordinator's rule (decision #3): a side-branch checkpoint
 * is numbered where its branch leaves the way through, with a warning; an unreachable one goes last.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import { replaceLevel, store, type EditorState } from './store';
import { flushCheckpointOrder, orderStatus, startCheckpointOrdering } from './checkpointOrder';
import { automation as sfm } from '../api/automation';
import { createProjectFromTemplate } from '../project/templates';
import { headlessGame } from '../project/playable/headless';
import { normalizeProject } from '../project/normalize';
import type { Level, Project } from '../project/types';
import { addFloor, editFloor, setMapPlayerStart } from '../project/maps';
import { createLevel, createProject } from '../project/defaults';
import { createRoom, placeThing } from '../project/ops';
import { checkpointsOf } from '../project/checkpoints';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};

function load(p: Project): void {
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
  };
}
const project = (): Project => store.getState().project!;
const level = (): Level => project().levels.find((l) => l.id === store.getState().levelId)!;
const key = (x: number, y: number) => `${Math.floor(x)},${Math.floor(y)}`;

/** Checkpoints by cell → their stored numbers (what the editor labels show and the project saves). */
function stored(l: Level = level()): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of l.floors) for (const t of f.things) if (t.type === 'checkpoint') out[key(t.x, t.y)] = t.props.order as number;
  return out;
}
/** As the game numbers them. */
function played(): Record<string, number> {
  const out: Record<string, number> = {};
  for (const c of headlessGame(level()).state().checkpoints) out[key(c.x, c.y)] = c.n;
  return out;
}
/** After saving and opening again. */
function reopened(): Record<string, number> {
  const r = normalizeProject(JSON.parse(JSON.stringify(project())));
  return stored(r.project.levels.find((x) => x.id === level().id)!);
}
/** The numbers once the live numbering has run, the same in the editor, the game and a reopened project. */
const agree = () => {
  flushCheckpointOrder();
  const s = stored();
  expect(played()).toEqual(s);
  expect(reopened()).toEqual(s);
  return s;
};

/** A long hall (inside x 3..60, y 3..8): start at the west end facing east, exit at the east end. */
function hall(): void {
  sfm.createRoom(2, 2, 60, 8, { roomHeight: 16 });
  sfm.placePlayerStart(4, 5, 0);
  sfm.placeThing(59, 5, 'exit');
}
const cp = (x: number, y = 5) => sfm.placeThing(x, y, 'checkpoint')!;
const moveThing = (id: string, x: number, y: number) =>
  store.editFloor('Move object', (f) => ({ ...f, things: f.things.map((t) => (t.id === id ? { ...t, x: x + 0.5, y: y + 0.5 } : t)) }));

beforeEach(() => {
  // A 72 × 24 map (the empty template's is 48 × 48: too narrow for the long halls here).
  load(createProject('Order', createLevel('Map 1', 72, 24)));
  startCheckpointOrdering();
  flushCheckpointOrder();
});

describe('CKQA Block 7: placing numbers by the way through, not by when', () => {
  test('placed end, start, middle → 1 start, 2 middle, 3 end; the game and a reopened project agree', () => {
    hall();
    cp(48);
    cp(14);
    cp(30);
    expect(agree()).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
    expect(orderStatus(level().id)?.state).toBe('ok');
  });

  test('placed in a scrambled order (6 checkpoints) → numbered west to east', () => {
    hall();
    for (const x of [40, 12, 52, 24, 33, 18]) cp(x);
    expect(agree()).toEqual({ '12,5': 1, '18,5': 2, '24,5': 3, '33,5': 4, '40,5': 5, '52,5': 6 });
  });

  test('ids and places never change when numbers do', () => {
    hall();
    const a = cp(48);
    const b = cp(14);
    agree();
    const list = level()
      .floors.flatMap((f) => f.things)
      .filter((t) => t.type === 'checkpoint')
      .map((t) => `${t.id}@${t.x},${t.y}`)
      .sort();
    expect(list).toEqual([`${a}@48.5,5.5`, `${b}@14.5,5.5`].sort());
  });

  test('right after an edit the map says the numbers are being worked out (never stale numbers shown as right)', () => {
    hall();
    cp(48);
    cp(14);
    flushCheckpointOrder();
    cp(30);
    // The store has told the numbering (subscribe); it has not run yet.
    expect(orderStatus(level().id)?.state).toBe('pending');
    flushCheckpointOrder();
    expect(orderStatus(level().id)?.state).toBe('ok');
  });
});

describe('CKQA Block 7: live renumbering after edits', () => {
  test('moving a checkpoint past another renumbers both; one undo puts the place and the numbers back', () => {
    hall();
    cp(14);
    cp(30);
    const c = cp(48);
    agree();
    moveThing(c, 9, 5);
    expect(agree()).toEqual({ '9,5': 1, '14,5': 2, '30,5': 3 });
    sfm.undo();
    expect(agree()).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
  });

  test('deleting one leaves no gap', () => {
    hall();
    cp(14);
    const mid = cp(30);
    cp(48);
    agree();
    sfm.removeThing(mid);
    expect(agree()).toEqual({ '14,5': 1, '48,5': 2 });
  });

  test('a copy (copy and paste of the area) is numbered by where it lands', () => {
    hall();
    cp(30);
    cp(48);
    agree();
    sfm.copyArea({ x: 29, y: 4, w: 3, h: 3 });
    sfm.pasteArea(9, 4);
    expect(agree()).toEqual({ '10,5': 1, '30,5': 2, '48,5': 3 });
  });

  test('moving the start to the other end turns the numbers round', () => {
    hall();
    cp(14);
    cp(30);
    cp(48);
    agree();
    sfm.placePlayerStart(58, 5, 180);
    const exit = sfm.things().find((t) => t.type === 'exit')!;
    moveThing(exit.id, 4, 5);
    expect(agree()).toEqual({ '48,5': 1, '30,5': 2, '14,5': 3 });
  });

  test('a locked door and its key decide the order; moving the key changes it', () => {
    // West hall (inside 3..17) with the exit | red door at 19 | hub (inside 23..36) with the start | key room (inside 41..58).
    sfm.createRoom(2, 2, 17, 8, { roomHeight: 16 });
    sfm.createRoom(22, 2, 16, 8, { roomHeight: 16 });
    sfm.createRoom(40, 2, 20, 8, { roomHeight: 16 });
    sfm.connect({ x: 17, y: 5 }, { x: 23, y: 5 }, { width: 1 });
    sfm.connect({ x: 36, y: 5 }, { x: 41, y: 5 }, { width: 1 });
    sfm.placeDoor(19, 5, { key: 'red' });
    sfm.placePlayerStart(30, 5, 0);
    const k = sfm.placeThing(57, 5, 'key_red')!;
    sfm.placeThing(4, 5, 'exit');
    // West of the door (reached last) placed first; by the key (reached first) placed second.
    cp(10);
    cp(50);
    expect(agree()).toEqual({ '50,5': 1, '10,5': 2 });
    expect(orderStatus(level().id)?.warnings.join(' ') ?? '').not.toMatch(/side branch/);
    // The key moves into the hub: the key room becomes a side room off the way. Decision #3: its checkpoint keeps the
    // number of the place its branch leaves the way (the hub, before the red door), and it now carries a side-branch warning.
    moveThing(k, 33, 7);
    expect(agree()).toEqual({ '50,5': 1, '10,5': 2 });
    expect(orderStatus(level().id)?.warnings.join(' ')).toMatch(/\(50, 5\) is on a side branch/);
  });
});

/** Hub with the start; blue key room west, red key room east; the exit room south behind a red door then a blue door. */
function twoKeys(): void {
  sfm.createRoom(2, 2, 17, 8, { roomHeight: 16 });
  sfm.createRoom(22, 2, 16, 8, { roomHeight: 16 });
  sfm.createRoom(40, 2, 20, 8, { roomHeight: 16 });
  sfm.createRoom(26, 12, 8, 6, { roomHeight: 16 });
  sfm.connect({ x: 17, y: 5 }, { x: 23, y: 5 }, { width: 1 });
  sfm.connect({ x: 36, y: 5 }, { x: 41, y: 5 }, { width: 1 });
  sfm.connect({ x: 30, y: 8 }, { x: 30, y: 13 }, { width: 1 });
  sfm.placeDoor(30, 10, { key: 'red' });
  sfm.placeDoor(30, 11, { key: 'blue' });
  sfm.placePlayerStart(30, 5, 90);
  sfm.placeThing(50, 5, 'key_red');
  sfm.placeThing(10, 5, 'key_blue');
  sfm.placeThing(30, 15, 'exit');
}

describe('CKQA Block 7: side branches, unreachable, ambiguous', () => {
  test('a side-room checkpoint is numbered where its branch leaves the way (coordinator rule), with a warning', () => {
    hall();
    sfm.createRoom(26, 9, 9, 8, { roomHeight: 16 });
    sfm.connect({ x: 30, y: 8 }, { x: 30, y: 10 }, { width: 1 });
    cp(14);
    cp(48);
    cp(30, 14);
    expect(agree()).toEqual({ '14,5': 1, '30,14': 2, '48,5': 3 });
    expect(orderStatus(level().id)?.warnings.join(' ')).toMatch(/side branch/);
  });

  test('an unreachable checkpoint goes last, with a warning', () => {
    hall();
    sfm.createRoom(26, 12, 9, 6, { roomHeight: 16 });
    cp(30, 14);
    cp(14);
    cp(48);
    expect(agree()).toEqual({ '14,5': 1, '48,5': 2, '30,14': 3 });
    expect(orderStatus(level().id)?.warnings.join(' ')).toMatch(/cannot be reached/);
  });

  test('no way through (no exit): numbers stay as they are and the map says why', () => {
    sfm.createRoom(2, 2, 60, 8, { roomHeight: 16 });
    sfm.placePlayerStart(4, 5, 0);
    cp(48);
    cp(14);
    flushCheckpointOrder();
    expect(stored()).toEqual({ '48,5': 1, '14,5': 2 });
    expect(orderStatus(level().id)).toMatchObject({ state: 'stuck', why: expect.stringMatching(/exit/) });
  });

  test('two keys that can be taken in either order (ambiguous): the order is reported, not silently guessed', () => {
    twoKeys();
    cp(57);
    cp(4);
    flushCheckpointOrder();
    const st = orderStatus(level().id);
    // Spec B7: "If multiple paths create ambiguous ordering, report the ambiguity and use a deterministic documented rule."
    expect(st?.warnings.join(' ') ?? '').toMatch(/either|any order|ambig|more than one way|alternat/i);
  });

  test('hand-made either-order map (coordinator ruling): warned in plain words, nothing moved; in the game the higher number still wins', () => {
    // Each checkpoint is at the back of its key room, past the key.
    twoKeys();
    cp(57);
    cp(4);
    const places = () =>
      level()
        .floors.flatMap((f) => f.things)
        .filter((t) => t.type === 'checkpoint')
        .map((t) => `${t.id}@${t.x},${t.y}`)
        .sort()
        .join(' ');
    const before = places();
    const nums = agree();
    expect(places()).toBe(before);
    expect(orderStatus(level().id)?.warnings.join(' ') ?? '').toMatch(/either order/i);
    // The checker says it too, and changes nothing.
    const said = sfm.checkCheckpoints() as { warnings?: { message: string }[]; numbering?: { warnings?: string[] } } | null;
    expect(JSON.stringify(said)).toMatch(/either order/i);
    expect(places()).toBe(before);
    // Runtime unchanged: the other way round, the lower-numbered checkpoint does not take over.
    const [first, second] =
      nums['57,5'] > nums['4,5']
        ? [
            [50, 57],
            [10, 4],
          ]
        : [
            [10, 4],
            [50, 57],
          ];
    const g = headlessGame(level());
    g.simulate({}, 0.2);
    for (const [key, pad] of [first, second]) {
      g.teleport(key + 0.5, 5.5, 0);
      g.simulate({}, 0.3);
      g.teleport(pad + 0.5, 5.5, 0);
      g.simulate({}, 0.3);
    }
    expect(g.state().checkpoint).toBe(Math.max(nums['57,5'], nums['4,5']));
  });
});

describe('CKQA Block 7: numbers as I set them (typed in Properties)', () => {
  test('typing a number keeps the numbers as set, says so, and "by the path again" puts them back; undo too', () => {
    hall();
    cp(14);
    cp(30);
    const end = cp(48);
    expect(agree()).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
    sfm.setThingProps(end, { order: 1 });
    flushCheckpointOrder();
    expect(level().checkpointNumbers).toBe('manual');
    expect(orderStatus(level().id)?.state).toBe('manual');
    const manual = agree();
    expect(manual['48,5']).toBe(1);
    // Moving things while manual: numbers stay as set.
    moveThing(end, 50, 5);
    expect(agree()['50,5']).toBe(1);
    // Back to the path (the API's renumber clears "as I set them").
    sfm.renumberCheckpoints();
    expect(level().checkpointNumbers).toBeUndefined();
    expect(agree()).toEqual({ '14,5': 1, '30,5': 2, '50,5': 3 });
    // Undo the renumber: manual again with the typed numbers.
    sfm.undo();
    flushCheckpointOrder();
    expect(level().checkpointNumbers).toBe('manual');
    expect(stored()['50,5']).toBe(1);
  });

  test('"manual" survives a save and reopen', () => {
    hall();
    cp(14);
    const end = cp(48);
    sfm.setThingProps(end, { order: 1 });
    flushCheckpointOrder();
    const r = normalizeProject(JSON.parse(JSON.stringify(project())));
    expect(r.project.levels[0].checkpointNumbers).toBe('manual');
    expect(stored(r.project.levels[0])['48,5']).toBe(1);
  });
});

describe('CKQA Block 7: old projects', () => {
  test('an old project whose numbers follow placement opens numbered by the path, still "saved"', () => {
    hall();
    cp(48);
    cp(14);
    cp(30);
    // As saved before Block 7: placement order.
    const old = JSON.parse(JSON.stringify(project())) as Project;
    old.id = 'ckqa-old-project';
    for (const t of old.levels[0].floors[0].things) if (t.type === 'checkpoint') t.props.order = t.x > 40 ? 1 : t.x < 20 ? 2 : 3;
    const opened = normalizeProject(old).project;
    load(opened);
    flushCheckpointOrder();
    expect(stored()).toEqual({ '14,5': 1, '30,5': 2, '48,5': 3 });
    expect(store.getState().savedProject).toBe(store.getState().project);
  });
});

describe('CKQA: the editor keeps the numbers a checkpoint tool gives (Place checkpoints for me, the script API)', () => {
  test('a way that starts upstairs and goes down: numbers along the way survive the editor (not floor by floor)', () => {
    // Top floor: the start and a teleporter down; ground floor: the way on to the exit. The placer numbers the top
    // floor's checkpoint 1 and the ground floor's 2 (the order they are reached) and hands the map to the editor.
    const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
    let l = addFloor(createLevel('ckqa-down', 44, 10), 'top').level;
    l = editFloor(l, l.floors[1].id, (f) => {
      f = createRoom({ ...f, things: [] }, { x: 0, y: 0, w: 42, h: 8 }, LOOK);
      return placeThing(f, 'teleporter', { x: 39, y: 3 }, 0, 'down', { to: 'dest' });
    });
    l = editFloor(l, l.floors[0].id, (f) => {
      f = createRoom({ ...f, things: [] }, { x: 0, y: 0, w: 42, h: 8 }, LOOK);
      f = placeThing(f, 'teleport_dest', { x: 3, y: 3 }, 0, 'dest');
      return placeThing(f, 'exit', { x: 39, y: 3 }, 0, 'exit');
    });
    l = setMapPlayerStart(l, l.floors[1].id, { x: 2, y: 3 }, 0);
    const p0 = createProjectFromTemplate('Down', 'empty');
    const before: Project = { ...p0, levels: [{ ...l, id: p0.levels[0].id }] };
    load(before);
    const id = before.levels[0].id;
    const placed = editFloor(
      editFloor(before.levels[0], l.floors[1].id, (f) => ({
        ...f,
        things: [...f.things, { id: 'cpTop', type: 'checkpoint', x: 20.5, y: 3.5, angle: 0, props: { order: 1 } }],
      })),
      l.floors[0].id,
      (f) => ({ ...f, things: [...f.things, { id: 'cpGround', type: 'checkpoint', x: 20.5, y: 3.5, angle: 0, props: { order: 2 } }] }),
    );
    store.edit('Place checkpoints', (proj) => replaceLevel(proj, id, () => placed));
    flushCheckpointOrder();
    const nums = Object.fromEntries(checkpointsOf(level()).map((c) => [c.thing.id, c.n]));
    expect(nums).toEqual({ cpTop: 1, cpGround: 2 });
  });
});

describe('CKQA Block 7: cheap and plain (B7 §6, §9)', () => {
  test('looks-only edits (light, light effect, ceiling and wall texture) leave the numbers settled; a real change does not', () => {
    hall();
    const far = cp(48);
    cp(14);
    cp(30);
    agree();
    const settled = () => orderStatus(level().id)?.state;
    sfm.select([
      { x: 20, y: 5 },
      { x: 21, y: 5 },
    ]);
    expect(sfm.setLight(40)).toBe(true);
    expect(settled()).toBe('ok');
    expect(sfm.setLightEffect([{ x: 20, y: 5 }], 'flicker')).toBe(true);
    expect(settled()).toBe('ok');
    sfm.select([{ x: 20, y: 5 }]);
    expect(sfm.setTexture('ceiling', 'ceil_concrete')).toBe(true);
    expect(settled()).toBe('ok');
    expect(sfm.paint([{ x: 2, y: 2 }], 'wall', 'wall_brick')).toBe(true);
    expect(settled()).toBe('ok');
    moveThing(far, 8, 5);
    expect(settled()).toBe('pending');
    expect(agree()).toEqual({ '8,5': 1, '14,5': 2, '30,5': 3 });
  });

  test('"Renumber by the way through" gives what the live numbering gives, keeps ids and places, and is one undo step', () => {
    hall();
    const ids = [cp(40), cp(12), cp(26)];
    const auto = agree();
    // Typed numbers: the map follows them now.
    for (const [i, id] of ids.entries()) sfm.setThingProps(id, { order: i + 1 });
    flushCheckpointOrder();
    expect(orderStatus(level().id)?.state).toBe('manual');
    expect(stored()).toEqual({ '40,5': 1, '12,5': 2, '26,5': 3 });
    const things = () =>
      level()
        .floors.flatMap((f) => f.things)
        .filter((t) => t.type === 'checkpoint')
        .map((t) => `${t.id}@${t.x},${t.y}`)
        .sort();
    const before = things();
    sfm.renumberCheckpoints();
    flushCheckpointOrder();
    expect(stored()).toEqual(auto);
    expect(things()).toEqual(before);
    expect(level().checkpointNumbers).toBeUndefined();
    sfm.undo();
    flushCheckpointOrder();
    expect(stored()).toEqual({ '40,5': 1, '12,5': 2, '26,5': 3 });
    expect(level().checkpointNumbers).toBe('manual');
  });

  test('ordering a big map with 24 checkpoints placed back to front stays quick (under 250 ms per run)', () => {
    load(createProject('Big', createLevel('Big', 200, 40)));
    startCheckpointOrdering();
    sfm.createRoom(2, 2, 190, 30, { roomHeight: 16 });
    sfm.placePlayerStart(4, 16, 0);
    sfm.placeThing(190, 16, 'exit');
    for (let i = 23; i >= 0; i--) cp(8 + i * 7, 5 + (i % 4) * 7);
    const t0 = performance.now();
    flushCheckpointOrder();
    const ms = performance.now() - t0;
    const nums = checkpointsOf(level()).map((c) => Math.floor(c.thing.x));
    expect(nums).toEqual([...nums].sort((a, b) => a - b));
    expect(ms).toBeLessThan(250);
  });
});
