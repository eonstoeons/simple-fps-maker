/**
 * PBS: the content lock of Pure Boomer Shooter maps, tried through every way the editor changes a map: map tools,
 * paint strokes, Properties, paste, replace and restyle, the 3D view's moves and deletes, the map's light and
 * weather, resize, undo and redo, the sfm automation API and script batches (with a rewritten seal too). And what
 * stays allowed: Rename, Regenerate, New seed, Duplicate, delete, Make an editable copy (and editing the copy), and
 * the lock lasting through save and reopen. Older projects load unchanged.
 */
import { writeFileSync } from 'node:fs';
import { beforeEach, describe, expect, test } from 'vitest';
import { replaceLevel, store, type EditorState } from './store';
import { commands } from './commands';
import { automation } from '../api/automation';
import { createRoom, paintCells } from '../project/ops';
import { editFloor } from '../project/maps';
import { createProjectFromTemplate } from '../project/templates';
import { normalizeProject, serializeProject } from '../project/normalize';
import { boomerIntoProject, editableCopy, generateBoomer } from '../project/boomer/generate';
import { lockReason, LOCK_NOTE } from '../project/boomer/lock';
import { computeSeal, isLockedMap } from '../project/boomer/record';
import type { Level, Project } from '../project/types';
import { getTexture } from '../assets/builtin';
import { mapTypesOf } from '../project/mapTypes';

const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const GEN = generateBoomer({ theme: 'hell', seed: 'LOCK-0001', size: 'small', difficulty: 'medium' });
const GEN2 = generateBoomer({ theme: 'hell', seed: 'LOCK-0002', size: 'small', difficulty: 'medium' });

const inner = () => store as unknown as { state: EditorState };
// No pictures to load here (no page): a new tune in the project would ask for them.
(store as unknown as { syncArt: () => void }).syncArt = () => {};
const project = () => store.getState().project!;
const lockedId = () => project().levels.find((l) => isLockedMap(l))!.id;
const level = (id = lockedId()) => project().levels.find((l) => l.id === id)!;
const snapshot = (id = lockedId()) => {
  const l = level(id);
  return JSON.stringify({ floors: l.floors, environment: l.environment, story: l.story, generated: l.generated, w: l.width, h: l.height });
};
const lastLogId = () => store.getState().log.at(-1)?.id ?? -1;
const notesSince = (id: number) => store.getState().log.filter((l) => l.id > id && l.message.includes(LOCK_NOTE)).length;

/** Open map `id` (as switchLevel does, without the view fitting itself to a screen: there is none here). */
function go(id: string): void {
  const l = project().levels.find((x) => x.id === id)!;
  inner().state = { ...inner().state, levelId: id, floorId: l.floors[0].id, selection: { cells: [], things: [] } };
}

/** A plain project, then a Pure Boomer Shooter map generated into it (through the store, as the window does). */
function openWithLocked(): string {
  const p = createProjectFromTemplate('PBS lock', 'empty');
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
  const added = boomerIntoProject(p, GEN, { name: 'Locked hell' });
  expect(store.edit('Generate map', () => added.project, added.levelId)).toBe(true);
  go(added.levelId);
  return added.levelId;
}

/** Each attempt: refused (returns false or changes nothing), with the plain note, and the map exactly as it was. */
function expectRefused(what: string, attempt: () => unknown) {
  const before = snapshot();
  (store as unknown as { heldNoteAt: number }).heldNoteAt = 0; // the note is said at most every few seconds: say it now
  const n = lastLogId();
  let threw = false;
  try {
    const r = attempt();
    if (typeof r === 'boolean') expect(r, what).toBe(false);
  } catch {
    threw = true; // a script call may also throw
  }
  expect(snapshot(), what).toBe(before);
  // Told: the note in the Activity list, or (a script's call, kept quiet) in sfm.lastError().
  if (!threw) expect(notesSince(n) > 0 || JSON.stringify(automation.lastError() ?? '').includes('locked'), `${what}: the note`).toBe(true);
}

describe('PBS lock: every edit path is refused on a locked map', () => {
  beforeEach(() => {
    openWithLocked();
  });

  test('2D tools, paint strokes, room and corridor commands', () => {
    const id = lockedId();
    expectRefused('draw a room', () => store.editFloor('Draw room', (f) => createRoom(f, { x: 1, y: 1, w: 5, h: 5 }, look)));
    expectRefused('commands.room', () => commands.room({ x: 2, y: 2, w: 4, h: 4 }));
    expectRefused('paint stroke', () => {
      store.beginStroke('Wall');
      store.strokeFloor((f) => paintCells(f, [{ x: 3, y: 3 }], { mode: 'wall', texture: 'wall_concrete' }));
      store.endStroke();
    });
    expect(store.getState().log.at(-1)?.message).toContain('was not done: this map is made by the generator and locked');
    expect(lockedId()).toBe(id);
  });

  test('Properties, delete, move (the 3D view), light and weather, resize, add floor', () => {
    const f = level().floors[0];
    const foe = f.things.find((t) => t.type.startsWith('enemy_'))!;
    const pickup = f.things.find((t) => t.type.startsWith('pickup_') || t.type.startsWith('ammo_'))!;
    expectRefused('Properties: creature health', () => commands.setThingProps(foe.id, { health: 1 }));
    expectRefused('Properties: turn a thing', () => commands.setThingAngle(foe.id, 90));
    expectRefused('delete a thing', () => commands.deleteThing(pickup.id));
    // What the 3D view does to move a thing and to delete one (store.editLevel).
    expectRefused('3D move', () =>
      store.editLevel('Move', (l) => editFloor(l, f.id, (fl) => ({ ...fl, things: fl.things.map((t) => (t.id === foe.id ? { ...t, x: t.x + 1 } : t)) }))),
    );
    expectRefused('3D delete', () =>
      store.editLevel('Delete', (l) => editFloor(l, f.id, (fl) => ({ ...fl, things: fl.things.filter((t) => t.id !== foe.id) }))),
    );
    expectRefused('light and weather', () => store.setEnvironment({ fogDensity: 0, weather: 'snow' }));
    expectRefused('resize', () => store.resizeCurrentLevel(level().width + 4, level().height, { x: 0, y: 0 }));
    expectRefused('add a floor', () =>
      store.edit('Add floor', (p) => replaceLevel(p, lockedId(), (l) => ({ ...l, floors: [...l.floors, { ...l.floors[0], id: 'flr_extra', elevation: 20 }] }))),
    );
  });

  test('selection tools, copy and paste, replace and restyle', () => {
    const f = level().floors[0];
    const cells = f.cells
      .map((c, i) => (c.kind === 'floor' ? i : -1))
      .filter((i) => i >= 0)
      .slice(0, 30);
    // Textures of the map's own, other than the ones there (so each change would really change something).
    const floorTex = f.cells[cells[0]].floor;
    const otherFloor =
      [...new Set(f.cells.filter((c) => c.kind === 'floor').map((c) => c.floor))].find((t) => t !== floorTex && getTexture(t)) ?? 'floor_concrete';
    const wall = f.cells.find((c) => c.kind === 'wall' && getTexture(c.wall))!.wall;
    const otherWall = wall === 'wall_concrete' ? [...new Set(f.cells.map((c) => c.wall))].find((t) => t !== wall && getTexture(t))! : 'wall_concrete';
    store.setSelection({ cells, things: [] });
    expectRefused('selection light', () => commands.setSelectionLight(f.cells[cells[0]].light === 3 ? 6 : 3));
    expectRefused('selection texture', () => commands.setSelectionTexture('floor', otherFloor));
    expectRefused('selection hazard', () => commands.setSelectionHazard('lava'));
    expectRefused('erase selection', () => commands.eraseSelection());
    store.setSelection({ cells, things: [] });
    expect(commands.copySelection()).toBe(true); // copying changes nothing: allowed
    expectRefused('paste', () => commands.pasteAt({ x: 2, y: 2 }));
    expectRefused('replace a texture on this map', () => commands.replaceTextureEverywhere(wall, otherWall, ['wall'], false, lockedId()).replaced > 0);
    // On every map: the locked one is left as it is (the others would change).
    const before = snapshot();
    commands.replaceTextureEverywhere(wall, otherWall, ['wall'], true, lockedId());
    expect(snapshot()).toBe(before);
    expectRefused('restyle rooms', () => commands.applyTextureToRooms('floor', otherFloor));
  });

  test('the sfm API and script batches, even with the seal rewritten', () => {
    const f = level().floors[0];
    const foe = f.things.find((t) => t.type.startsWith('enemy_'))!;
    expectRefused('sfm.createRoom', () => automation.createRoom(1, 1, 5, 5));
    // (The owner is told in the Activity list; what sfm.createRoom answers a script is the API's: see the report.)
    const answer = (() => {
      try {
        return automation.createRoom(1, 1, 5, 5);
      } catch (e) {
        return `threw: ${(e as Error).message}`;
      }
    })();
    writeFileSync(
      '.agents/pbs/sfm-answer.txt',
      `sfm.createRoom on a locked map answered ${JSON.stringify(answer)}; sfm.lastError(): ${JSON.stringify(automation.lastError())}`,
    );
    expectRefused('sfm.placeThing', () => automation.placeThing(3.5, 3.5, 'pickup_health'));
    expectRefused('sfm.setThingProps', () => automation.setThingProps(foe.id, { health: 1 }));
    expectRefused('sfm.setEnvironment', () => automation.setEnvironment({ fogDensity: 0 }));
    const wall = f.cells.find((c) => c.kind === 'wall' && getTexture(c.wall))!.wall;
    expectRefused('sfm.replaceTexture', () => automation.replaceTexture(wall, wall === 'wall_concrete' ? 'wall_metal' : 'wall_concrete'));
    // A script that edits the content and writes the new seal with it, in one batch.
    expectRefused('script with a rewritten seal', () =>
      store.asScript(() =>
        store.edit('Script', (p) =>
          replaceLevel(p, lockedId(), (l) => {
            const edited: Level = { ...l, floors: l.floors.map((fl) => ({ ...fl, things: fl.things.filter((t) => t.id !== foe.id) })) };
            return { ...edited, generated: { ...edited.generated!, seal: computeSeal(edited) } };
          }),
        ),
      ),
    );
    expectRefused('sfm.batch with a rewritten seal', () =>
      automation.batch('Edit locked map', () => {
        store.edit('Script', (p) =>
          replaceLevel(p, lockedId(), (l) => {
            const edited: Level = { ...l, environment: { ...l.environment, fogDensity: 0 } };
            return { ...edited, generated: { ...edited.generated!, seal: computeSeal(edited) } };
          }),
        );
      }),
    );
    // Taking the lock off is refused too.
    expectRefused('unlock', () => store.edit('Unlock', (p) => replaceLevel(p, lockedId(), (l) => ({ ...l, generated: undefined }))));
    expectRefused('unlock flag', () =>
      store.edit('Unlock', (p) => replaceLevel(p, lockedId(), (l) => ({ ...l, generated: { ...l.generated!, locked: false } }))),
    );
  });

  test('a locked map made by hand (a forged seal) is refused', () => {
    const p = project();
    const fake: Level = { ...level(), id: 'lvl_fake000001', name: 'Fake', floors: [{ ...level().floors[0], things: [] }] };
    const forged = { ...fake, generated: { ...fake.generated!, seal: computeSeal(fake) } };
    expect(store.edit('Add map', () => ({ ...p, levels: [...p.levels, forged] }))).toBe(false);
    expect(project().levels.some((l) => l.id === 'lvl_fake000001')).toBe(false);
  });

  test('undo and redo never bring in content a locked map never had', () => {
    const before = project();
    const edited = replaceLevel(before, lockedId(), (l) => ({ ...l, environment: { ...l.environment, fogDensity: 1 } }));
    expect(lockReason(before, edited, lockedId())).toBe(LOCK_NOTE);
    // An undo step whose project holds an edited version (as if made before the lock): refused.
    inner().state = {
      ...inner().state,
      past: [...store.getState().past, { project: edited, levelId: lockedId(), floorId: store.getState().floorId, label: 'Old step' }],
    };
    const snap = snapshot();
    store.undo();
    expect(snapshot()).toBe(snap);
  });
});

describe('PBS lock: what stays allowed', () => {
  test('rename, regenerate, new seed, undo/redo between versions, duplicate, delete', () => {
    const id = openWithLocked();
    expect(store.renameLevel(id, 'Renamed hell')).toBeUndefined();
    expect(level(id).name).toBe('Renamed hell');
    // What the map is for (Campaign, Co-op…) is a setting too.
    const coop = mapTypesOf(level(id)).coop;
    expect(store.setMapTypes(id, { coop: !coop })).toBe(true);
    expect(mapTypesOf(level(id)).coop).toBe(!coop);
    const first = snapshot(id);
    // Regenerate with a new seed: the same map id and name, new content, one undo step.
    const regen = boomerIntoProject(project(), GEN2, { replaceId: id });
    expect(store.edit('Regenerate map', () => regen.project, id)).toBe(true);
    expect(level(id).name).toBe('Renamed hell');
    expect(level(id).generated!.settings.seed).toBe('LOCK-0002');
    expect(snapshot(id)).not.toBe(first);
    store.undo();
    expect(snapshot(id)).toBe(first);
    store.redo();
    expect(level(id).generated!.settings.seed).toBe('LOCK-0002');
    // Duplicate: a locked copy (the same content).
    store.duplicateLevel(id);
    const copies = project().levels.filter((l) => isLockedMap(l));
    expect(copies.length).toBe(2);
    // Delete the copy (from the original; yes to "Delete map?").
    go(id);
    store.deleteLevel(copies[1].id);
    const ask = store.getState().dialog as { onConfirm?: () => void } | null;
    ask?.onConfirm?.();
    expect(project().levels.filter((l) => isLockedMap(l)).length).toBe(1);
  });

  test('make an editable copy: the original stays locked, the copy edits freely', () => {
    const id = openWithLocked();
    const made = editableCopy(project(), id)!;
    expect(store.edit('Make an editable copy', () => made.project, made.levelId)).toBe(true);
    go(made.levelId);
    expect(isLockedMap(level(made.levelId))).toBe(false);
    expect(store.editFloor('Draw room', (f) => createRoom(f, { x: 1, y: 1, w: 5, h: 5 }, look))).toBe(true);
    const foe = level(made.levelId).floors[0].things.find((t) => t.type.startsWith('enemy_'))!;
    expect(commands.deleteThing(foe.id)).toBe(true);
    expect(isLockedMap(level(id))).toBe(true);
    expect(computeSeal(level(id))).toBe(level(id).generated!.seal);
  });

  test('the lock and the settings survive save and reopen; the reopened map is still locked', () => {
    const id = openWithLocked();
    const saved = serializeProject(project());
    const { project: back, repairs } = normalizeProject(JSON.parse(saved));
    expect(repairs).toEqual([]);
    const l = back.levels.find((x) => x.id === id)!;
    expect(isLockedMap(l)).toBe(true);
    expect(l.generated!.settings).toEqual(GEN.settings);
    expect(l.generated!.world.theme).toBe('hell');
    expect(computeSeal(l)).toBe(l.generated!.seal);
    expect(back.generationHistory?.length).toBe(1);
    // Open it again and try to edit.
    inner().state = { ...inner().state, project: back, savedProject: back, levelId: id, floorId: l.floors[0].id, past: [], future: [] };
    expectRefused('edit after reopening', () => store.editFloor('Draw room', (f) => createRoom(f, { x: 1, y: 1, w: 5, h: 5 }, look)));
    expect(store.renameLevel(id, 'Still renameable')).toBeUndefined();
    expect(level(id).name).toBe('Still renameable');
  });

  test('older projects load unchanged (no lock, no history), and saving them twice is stable', () => {
    const old: Project = createProjectFromTemplate('Old', 'starter-room');
    const a = normalizeProject(JSON.parse(serializeProject(old))).project;
    expect(a.levels.every((l) => !('generated' in l))).toBe(true);
    expect('generationHistory' in a).toBe(false);
    const b = normalizeProject(JSON.parse(serializeProject(a))).project;
    expect(serializeProject(b)).toBe(serializeProject(a));
    // And ordinary maps edit as before, with the rule in place.
    inner().state = { ...inner().state, project: a, savedProject: a, levelId: a.levels[0].id, floorId: a.levels[0].floors[0].id, past: [], future: [] };
    expect(store.editFloor('Draw room', (f) => createRoom(f, { x: 1, y: 1, w: 5, h: 5 }, look))).toBe(true);
  });
});
