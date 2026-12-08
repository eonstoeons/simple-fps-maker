/**
 * CKQA: the checkpoint script calls given wrong input (owner spec Block 1 Stage 5.3, Block 2 Part 9): a clear error
 * that says what is allowed, never a silent wrong result, never a crash deeper in. sfm.placeCheckpoints,
 * checkCheckpoints, renumberCheckpoints, fixCheckpoints, and the checkpoints option of generateMap, randomMap,
 * setEndless and generatePack.
 */
import { beforeEach, describe, expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation as sfm } from './automation';
import { createProjectFromTemplate } from '../project/templates';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};
type Any = (...a: unknown[]) => unknown;
const call = (name: string, ...args: unknown[]) => (sfm as unknown as Record<string, Any>)[name](...args);

beforeEach(() => {
  const p = createProjectFromTemplate('API', 'empty');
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
  sfm.createRoom(2, 2, 40, 8, { roomHeight: 16 });
  sfm.placePlayerStart(4, 5, 0);
  sfm.placeThing(38, 5, 'exit');
});

describe('CKQA API: checkpoint calls refuse wrong input plainly', () => {
  const densities = /'off', 'few', 'normal' or 'many'/;
  test.each([
    ['Normal', densities],
    ['NORMAL', densities],
    [null, densities],
    [3, densities],
    [true, densities],
    [['normal'], densities],
    [{ density: 'normal' }, densities],
    ['', densities],
  ])('placeCheckpoints density %j is refused with the allowed words', (density, msg) => {
    expect(() => call('placeCheckpoints', undefined, { density })).toThrow(msg);
  });

  test.each([['normal'], [['normal']], [3], [true]])('placeCheckpoints options %j that are not an object are refused', (opts) => {
    expect(() => call('placeCheckpoints', undefined, opts)).toThrow(/object/);
  });

  test('an unknown option is refused (with a suggestion for a near miss)', () => {
    expect(() => call('placeCheckpoints', undefined, { densty: 'few' })).toThrow(/no option "densty".*density/);
    expect(() => call('placeCheckpoints', undefined, { count: 3 })).toThrow(/no option "count"/);
  });

  test.each(['placeCheckpoints', 'checkCheckpoints', 'renumberCheckpoints', 'fixCheckpoints'])(
    '%s: a map id that is not text, or no such map, is refused',
    (name) => {
      expect(() => call(name, 42)).toThrow(/map ?id must be (a string|text)/i);
      expect(() => call(name, { id: 'x' })).toThrow(/map ?id must be (a string|text)/i);
      expect(() => call(name, 'no-such-map')).toThrow(/no map "no-such-map"/);
    },
  );

  test('fixCheckpoints: move and remove must be true or false', () => {
    expect(() => call('fixCheckpoints', undefined, { move: 'yes' })).toThrow(/true or false|boolean/);
    expect(() => call('fixCheckpoints', undefined, { remove: 1 })).toThrow(/true or false|boolean/);
  });

  test('a deathmatch-only map: place says not here (null, with the reason); check warns its checkpoints are never used', () => {
    const id = store.getState().levelId!;
    sfm.placeThing(20, 5, 'checkpoint');
    sfm.setMapTypes(id, { campaign: false, coop: false, deathmatch: true });
    expect(call('placeCheckpoints', id)).toBeNull();
    expect(sfm.lastError()?.code).toBe('not_here');
    const r = call('checkCheckpoints', id) as { warnings: { rule: string }[] };
    expect(r.warnings.map((w) => w.rule)).toContain('mode');
    expect(call('renumberCheckpoints', id)).toBeNull();
  });

  test('checkCheckpoints changes nothing', () => {
    sfm.placeThing(30, 5, 'checkpoint');
    sfm.placeThing(12, 5, 'checkpoint');
    const before = JSON.stringify(store.getState().project);
    call('checkCheckpoints');
    expect(JSON.stringify(store.getState().project)).toBe(before);
  });
});

describe('CKQA API: the checkpoints option of the generator calls', () => {
  test.each([['Normal'], [3], [null], [['few']], ['lots']])('generateMap({ checkpoints: %j }) is refused', (v) => {
    expect(() => call('generateMap', { mode: 'campaign', size: 'small', checkpoints: v })).toThrow(/'off', 'few', 'normal' or 'many'/);
  });
  test.each([['Normal'], [3], ['lots']])('randomMap({ checkpoints: %j }) is refused', (v) => {
    expect(() => call('randomMap', { checkpoints: v })).toThrow(/'off', 'few', 'normal' or 'many'/);
  });
  test.each([['Normal'], [3], ['lots']])('setEndless({ checkpoints: %j }) is refused', (v) => {
    expect(() => call('setEndless', { checkpoints: v })).toThrow(/'off', 'few', 'normal' or 'many'/);
  });
  test.each([['Normal'], [3], ['lots']])('generatePack({ campaign: { checkpoints: %j } }) is refused', (v) => {
    expect(() => call('generatePack', { campaign: { checkpoints: v } })).toThrow(/checkpoints/);
  });
});

describe('CKQA API: checkpoint behavior (Normal Checkpoints / Persistent World Respawn, Blocks 5-6)', () => {
  test.each([['Persistent'], ['PERSISTENT'], [true], [1], [null], ['']])(
    'setGameSettings({ checkpointRespawn: %j }) is refused, the setting unchanged',
    (v) => {
      expect(() => call('setGameSettings', { checkpointRespawn: v })).toThrow(/'normal' or 'persistent'/);
      expect(sfm.gameSettings().checkpointRespawn).toBe('normal');
    },
  );

  test('setGameSettings persistent then normal: gameSettings says so; one undo step each; the project stores only persistent', () => {
    sfm.setGameSettings({ checkpointRespawn: 'persistent' });
    expect(sfm.gameSettings().checkpointRespawn).toBe('persistent');
    expect(store.getState().project!.settings.checkpointRespawn).toBe('persistent');
    sfm.setGameSettings({ checkpointRespawn: 'normal' });
    expect(sfm.gameSettings().checkpointRespawn).toBe('normal');
    expect('checkpointRespawn' in store.getState().project!.settings).toBe(false);
    sfm.undo();
    expect(sfm.gameSettings().checkpointRespawn).toBe('persistent');
  });

  test.each([['Persistent'], [true], ['on']])('generateMap({ checkpointRespawn: %j }) is refused', (v) => {
    expect(() => call('generateMap', { mode: 'campaign', size: 'small', checkpointRespawn: v })).toThrow(/'normal' or 'persistent'/);
  });

  test.each(['deathmatch', 'team', 'horde'])('generateMap({ mode: %s, checkpointRespawn }) is refused (no checkpoints there)', (mode) => {
    expect(() => call('generateMap', { mode, size: 'small', checkpointRespawn: 'persistent' })).toThrow(/campaign and co-op/);
    expect(sfm.gameSettings().checkpointRespawn).toBe('normal');
  });

  test('generatePack({ checkpointRespawn }) with no campaign is refused; a bad value is refused', () => {
    expect(() => call('generatePack', { checkpointRespawn: 'Persistent', campaign: { enabled: true } })).toThrow(/'normal' or 'persistent'/);
    expect(() => call('generatePack', { checkpointRespawn: 'persistent', campaign: { enabled: false }, horde: 1 })).toThrow(/campaign/);
  });

  test('switching the behavior never touches a checkpoint (ids, places, numbers the same)', () => {
    sfm.placeThing(12, 5, 'checkpoint');
    sfm.placeThing(24, 5, 'checkpoint');
    const cps = () =>
      JSON.stringify(
        store
          .getState()
          .project!.levels.flatMap((l) => l.floors.flatMap((f) => f.things))
          .filter((t) => t.type === 'checkpoint'),
      );
    const before = cps();
    for (let i = 0; i < 6; i++) sfm.setGameSettings({ checkpointRespawn: i % 2 ? 'normal' : 'persistent' });
    expect(cps()).toBe(before);
  });
});
