import { describe, expect, it, vi } from 'vitest';

// A tiny pack of test creatures, read by src/assets/library.ts as it loads (before the imports below).
vi.hoisted(() => {
  const frames = [
    ...[0, 1, 2, 3, 4].map((r) => `idle_r${r}`),
    ...[0, 1, 2, 3].flatMap((w) => [0, 1, 2, 3, 4].map((r) => `walk${w}_r${r}`)),
    'attack0',
    'attack1',
    'pain',
    ...[0, 1, 2, 3, 4].map((d) => `death${d}`),
  ];
  const bite = {
    kind: 'melee',
    steps: [
      { frame: 'attack0', time: 0.2 },
      { frame: 'attack1', time: 0.1, act: true },
    ],
    minRange: 0,
    maxRange: 1.1,
    cooldown: 1,
  };
  const make = (name: string, group: string, temper: string, moves: string, extra: Record<string, unknown> = {}) => ({
    name,
    group,
    family: 'Tests',
    tags: ['test'],
    packs: ['survival'],
    sheet: { file: 'x.png', cols: 8, tiles: 1, size: 1, frames, ground: frames.map(() => 1.5) },
    def: { radius: 0.3, height: 5, stride: 0.4, painChance: 0.4, keepAway: 0, blood: 'blood', attacks: [bite] },
    stats: { health: 40, damage: 8, speed: 2, aggression: 50, sight: 16 },
    temper,
    moves,
    voice: { preset: 'test', pitch: 1 },
    boss: false,
    ...extra,
  });
  (globalThis as Record<string, unknown>).__SFM_TEST_PACKS__ = {
    creatures: [
      {
        json: {
          pack: 'unit-tests',
          creatures: {
            test_deer: make('Test deer', 'animals', 'passive', 'walk', { stats: { health: 30, damage: 0, speed: 3, aggression: 10, sight: 20 } }),
            test_wasp: make('Test wasp', 'insects', 'hostile', 'fly', { fly: { height: 4 } }),
            test_turret: make('Test turret', 'robots', 'hostile', 'static'),
            test_guard: make('Test guard', 'people', 'friendly', 'walk'),
            test_crab: make('Test crab', 'animals', 'defensive', 'walk'),
          },
        },
        files: { 'x.png': 'data:image/png;base64,iVBORw0KGgo=' },
      },
    ],
  };
});

import { CREATURE_LIST, getCreature } from '../assets/library';
import { usedPictures } from '../assets/used';
import { createLevel } from './defaults';
import { normalizeMultiplayer } from './multiplayer';
import { normalizeProject } from './normalize';
import { createRoom, placeThing } from './ops';
import { DEFAULT_ENEMIES, defaultRules, enemyDefaults, enemySettingsOf, enemyStats, normalizeRules, withEnemySettings } from './rules';
import { enemyAt, enemyStrength } from './strength';
import { createProjectFromTemplate } from './templates';
import { CREATURE_THINGS, PLACEABLE, creatureOf, enemyThing, isThingType, npcCreature, thingInfo } from './things';
import type { GameSettings, Project } from './types';

const settingsOf = (): GameSettings => createProjectFromTemplate('Test', 'empty').settings;
const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

describe('library creatures in projects', () => {
  it('the test pack loads, and each creature is an object type enemy_<id>', () => {
    expect(getCreature('test_deer')?.temper).toBe('passive');
    expect(CREATURE_LIST.some((c) => c.id === 'test_wasp')).toBe(true);
    expect(isThingType('enemy_test_deer')).toBe(true);
    expect(isThingType('enemy_not_a_creature')).toBe(false);
    expect(thingInfo('enemy_test_wasp')).toMatchObject({ name: 'Test wasp', tab: 'enemies', enemy: 'test_wasp', sprite: 'enemy_test_wasp', facing: true });
    expect(thingInfo('enemy_test_wasp').hint).toContain('Flies');
    expect(enemyThing('test_crab').type).toBe('enemy_test_crab');
    expect(enemyThing('zombie').type).toBe('enemy_zombie');
    expect(creatureOf('enemy_test_turret')?.moves).toBe('static');
    expect(creatureOf('enemy_zombie')).toBeUndefined();
    expect(CREATURE_THINGS.find((t) => t.type === 'enemy_test_deer')).toBeTruthy();
    // The Place tool's classic list is unchanged: the nine classic enemies.
    expect(PLACEABLE.filter((t) => t.tab === 'enemies')).toHaveLength(9);
  });

  it('Game settings keep only the creatures the creator changed; the nine classic enemies are always there', () => {
    const s = settingsOf();
    expect(Object.keys(s.enemies).sort()).toEqual(['alien', 'bloater', 'boss', 'demon', 'gunner', 'hound', 'skitter', 'soldier', 'zombie']);
    expect(Object.keys(defaultRules().enemies)).toHaveLength(9);
    // Untouched: the pack's own numbers.
    expect(enemySettingsOf(s, 'test_deer')).toEqual({ health: 30, damage: 0, speed: 3, aggression: 10, sight: 20 });
    expect(enemyDefaults('test_deer')).toEqual(getCreature('test_deer')!.stats);
    expect(DEFAULT_ENEMIES.test_deer).toEqual(getCreature('test_deer')!.stats);
    // Changed: stored, and used.
    const tougher = withEnemySettings(s.enemies, 'test_deer', { ...enemyDefaults('test_deer'), health: 90 });
    expect(tougher.test_deer?.health).toBe(90);
    expect(enemySettingsOf({ enemies: tougher }, 'test_deer').health).toBe(90);
    // Back to the pack's numbers: taken out again.
    const back = withEnemySettings(tougher, 'test_deer', enemyDefaults('test_deer'));
    expect('test_deer' in back).toBe(false);
    // The classic ones stay even at their defaults.
    expect(withEnemySettings(s.enemies, 'zombie', DEFAULT_ENEMIES.zombie).zombie).toEqual(DEFAULT_ENEMIES.zombie);
  });

  it('reading settings from a file keeps changed creatures, drops unchanged ones and repairs bad numbers', () => {
    const rules = normalizeRules({
      enemies: {
        zombie: { health: 70 },
        test_deer: { health: 99999, speed: 4 },
        test_wasp: { ...getCreature('test_wasp')!.stats },
        gone_from_packs: { health: 12, damage: 3, speed: 1, aggression: 5, sight: 9 },
        'Bad id!': { health: 5 },
        test_crab: 'nonsense',
      },
    });
    expect(rules.enemies.zombie.health).toBe(70);
    expect(rules.enemies.test_deer).toEqual({ health: 10000, damage: 0, speed: 4, aggression: 10, sight: 20 });
    expect('test_wasp' in rules.enemies).toBe(false);
    expect('test_crab' in rules.enemies).toBe(false);
    expect('Bad id!' in rules.enemies).toBe(false);
    // A creature whose pack is not installed keeps its numbers, so they come back with the pack.
    expect(rules.enemies.gone_from_packs).toEqual({ health: 12, damage: 3, speed: 1, aggression: 5, sight: 9 });
  });

  it('a placed creature uses its numbers, its own overrides and the difficulty', () => {
    const s = settingsOf();
    const thing = { id: 't', type: 'enemy_test_deer' as const, x: 1.5, y: 1.5, angle: 0, props: { health: 55 } };
    // Its own number, times the difficulty's enemy health (BALANCE, 2026-12-08: Normal is 80%, so 55 is 44).
    expect(enemyStats(s, 'test_deer', thing, 'medium').health).toBe(Math.round((55 * s.difficulty.levels.medium.enemyHealth) / 100));
    expect(s.difficulty.levels.medium.enemyHealth).toBe(80);
    // No overrides: the pack's numbers, with health at the difficulty's share (Normal 80%).
    const plain = enemyStats(s, 'test_deer', null, 'medium');
    expect({ ...plain, health: enemyDefaults('test_deer').health }).toEqual(enemyDefaults('test_deer'));
    expect(plain.health).toBe(Math.round((enemyDefaults('test_deer').health * s.difficulty.levels.medium.enemyHealth) / 100));
    expect(enemyStats(s, 'test_deer', null, 'insane').health).toBeGreaterThan(30);
    // Weak, Normal and Strong work from the pack's numbers.
    expect(enemyAt('test_deer', 'normal')).toEqual(enemyDefaults('test_deer'));
    expect(enemyStrength('test_deer', enemyAt('test_deer', 'strong'))).toBe('strong');
  });

  it('a project with library creatures opens with them; one whose pack is gone is left out', () => {
    const p = createProjectFromTemplate('Test', 'empty');
    const level = p.levels[0];
    let floor = createRoom(level.floors[0], { x: 1, y: 1, w: 10, h: 6 }, tex);
    floor = placeThing(floor, 'enemy_test_deer', { x: 3, y: 3 }, 90);
    floor = placeThing(floor, 'enemy_zombie', { x: 4, y: 3 }, 0);
    floor = { ...floor, things: [...floor.things, { id: 'thg_gone', type: 'enemy_gone_creature', x: 5.5, y: 3.5, angle: 0, props: {} }] };
    floor = placeThing(floor, 'npc', { x: 6, y: 3 }, 0, undefined, { art: 'creature:test_guard' });
    floor = placeThing(floor, 'npc', { x: 7, y: 3 }, 0, undefined, { art: 'creature:test_deer' });
    const raw = { ...p, levels: [{ ...level, floors: [floor, ...level.floors.slice(1)] }] } as Project;
    const { project } = normalizeProject(JSON.parse(JSON.stringify(raw)));
    const things = project.levels[0].floors[0].things;
    expect(things.map((t) => t.type)).toContain('enemy_test_deer');
    expect(things.map((t) => t.type)).toContain('enemy_zombie');
    expect(things.map((t) => t.type)).not.toContain('enemy_gone_creature');
    // People can look like a creature from the People group, and nothing else.
    const npcs = things.filter((t) => t.type === 'npc');
    expect(npcs.map((t) => t.props.art)).toEqual(['creature:test_guard', undefined]);
    expect(npcCreature('creature:test_guard')?.id).toBe('test_guard');
    expect(npcCreature('creature:test_deer')).toBeUndefined();
  });

  it('a game loads pictures only for the creatures and props its map uses', () => {
    const p = createProjectFromTemplate('Test', 'empty');
    const level = p.levels[0];
    let floor = createRoom(level.floors[0], { x: 1, y: 1, w: 10, h: 6 }, tex);
    floor = placeThing(floor, 'enemy_test_deer', { x: 3, y: 3 }, 90);
    floor = placeThing(floor, 'enemy_zombie', { x: 4, y: 3 }, 0);
    floor = placeThing(floor, 'enemy_test_crab', { x: 5, y: 3 }, 0, undefined, { hidden: true });
    floor = placeThing(floor, 'npc', { x: 6, y: 3 }, 0, undefined, { art: 'creature:test_guard' });
    const map = { ...level, floors: [floor, ...level.floors.slice(1)] };
    expect(usedPictures(map)).toEqual({ creatures: ['test_crab', 'test_deer', 'test_guard', 'zombie'], props: [] });
    // A horde match adds the kinds its waves send (only hostile walkers and fliers from the library) and the Warlord.
    expect(usedPictures(map, { enemies: ['hound', 'test_wasp', 'test_turret', 'test_deer'], bossEvery: 3 }).creatures).toEqual([
      'boss',
      'hound',
      'test_crab',
      'test_deer',
      'test_guard',
      'test_wasp',
      'zombie',
    ]);
    expect(usedPictures({ ...level })).toEqual({ creatures: [], props: [] });
  });

  it('horde waves can use hostile creatures that walk or fly', () => {
    const mp = normalizeMultiplayer({ horde: { enemies: ['zombie', 'test_wasp', 'test_deer', 'test_turret', 'nobody', 'boss', 'test_wasp'] } });
    expect(mp.horde.enemies).toEqual(['zombie', 'test_wasp']);
  });

  it('an old project with only classic enemies is read exactly as before', () => {
    const p = createProjectFromTemplate('Test', 'empty');
    const level = createLevel('Old', 16, 16);
    const old = { ...p, levels: [level], settings: { ...p.settings, startLevelId: level.id } };
    const { project, repairs } = normalizeProject(JSON.parse(JSON.stringify(old)));
    expect(repairs).toEqual([]);
    expect(project.settings.enemies).toEqual(p.settings.enemies);
  });
});
