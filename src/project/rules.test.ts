import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from './defaults';
import { createRoom, placeDoor, placeThing, setThingProps, toggleLink, updateCells, wallSides } from './ops';
import { DEFAULT_ENEMIES, DIFFICULTIES, appearsOn, defaultRules, enemyStats, keptByCount, normalizeRules } from './rules';
import type { GameSettings, Thing } from './types';

const settings = (): GameSettings => defaultSettings('t', 'x');
const thing = (id: string, props: Thing['props'] = {}): Thing => ({ id, type: 'enemy_zombie', x: 1.5, y: 1.5, angle: 0, props });
const tex = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

describe('game rules', () => {
  it('repairs damaged or missing settings', () => {
    const r = normalizeRules({
      difficulty: { default: 'nightmare', levels: { hard: { enemyHealth: 99999, name: '  Brutal  ', startHealth: -5 } } },
      weapons: { pistol: { damage: 'lots', magazine: 0, start: false } },
      enemies: { zombie: { speed: 50, health: 12.7 } },
      player: { startAmmo: { shells: 12, rockets: -3 } },
    });
    expect(r.difficulty.default).toBe('medium');
    expect(r.difficulty.levels.hard.enemyHealth).toBe(500);
    expect(r.difficulty.levels.hard.name).toBe('Brutal');
    expect(r.difficulty.levels.hard.startHealth).toBe(1);
    expect(r.difficulty.levels.easy).toEqual(defaultRules().difficulty.levels.easy);
    expect(r.weapons.pistol.damage).toBe(14);
    expect(r.weapons.pistol.magazine).toBe(1);
    expect(r.weapons.pistol.start).toBe(false);
    expect(r.weapons.knife.magazine).toBe(0);
    expect(r.enemies.zombie.speed).toBe(12);
    expect(r.enemies.zombie.health).toBe(13);
    expect(r.player.startAmmo).toEqual({
      bullets: 50,
      shells: 12,
      rockets: 0,
      heavy: 0,
      grenades: 0,
      cells: 0,
      arrows: 0,
      bolts: 0,
      // Thrown weapons' ammunition (the weapon library).
      rocks: 0,
      javelins: 0,
      stars: 0,
      darts: 0,
      blowdarts: 0,
      harpoons: 0,
    });
    // Everything missing comes back as the default, except aiming: a game saved before aiming existed keeps playing without it (BAR.md 4).
    // The same for co-op's and horde's down-not-out revive and enemy scaling (spec §7.3, §7.5): a game saved before them plays as it did.
    const d = defaultRules();
    expect(normalizeRules({})).toEqual({
      ...d,
      aim: { ...d.aim, mode: 'off' },
      // The minigun as it came before aiming existed: it did not aim (SAV-28).
      weapons: { ...d.weapons, minigun: { ...d.weapons.minigun, aim: { on: false, style: 'zoom', zoom: 1.3 } } },
      // And the match rules (NET): as before them (1.2 s back, no protection, the game's weapons, a draw on time, no refill…).
      multiplayer: {
        ...d.multiplayer,
        deathmatch: { ...d.multiplayer.deathmatch, respawnTime: 1, spawnProtection: 0, startWith: 'start', powerups: true, tie: 'draw' },
        team: { ...d.multiplayer.team, respawnTime: 1, spawnProtection: 0, startWith: 'start', powerups: true, tie: 'draw', autoBalance: false },
        coop: { ...d.multiplayer.coop, revive: false, scaleEnemies: false },
        horde: { ...d.multiplayer.horde, revive: false, refill: 'none', toughen: 0, lives: 0 },
      },
    });
    // Damaged co-op numbers and switches are repaired (numbers to the default or the nearest allowed value; switches off).
    const co = normalizeRules({
      multiplayer: { coop: { revive: 'yes', scaleEnemies: 1, scaleHealth: 'lots', scaleCount: 999, respawnTime: 5, keepWeapons: true, friendlyFire: false } },
    } as never).multiplayer.coop;
    expect(co).toMatchObject({ revive: false, scaleEnemies: false, scaleHealth: d.multiplayer.coop.scaleHealth, scaleCount: 100 });
    // Turned on and set, they stay as they are.
    const on = normalizeRules({ multiplayer: { coop: { ...d.multiplayer.coop, revive: true, scaleEnemies: true, scaleHealth: 35, scaleCount: 0 } } } as never).multiplayer.coop;
    expect(on).toMatchObject({ revive: true, scaleEnemies: true, scaleHealth: 35, scaleCount: 0 });
  });

  it('does not share the default objects between projects', () => {
    const a = defaultRules();
    a.enemies.zombie.health = 1;
    expect(defaultRules().enemies.zombie.health).toBe(DEFAULT_ENEMIES.zombie.health);
  });

  it('scales enemies by difficulty and by their own numbers', () => {
    const s = settings();
    const k = (d: 'easy' | 'medium' | 'insane') => s.difficulty.levels[d].enemyHealth / 100;
    expect(enemyStats(s, 'zombie', null, 'medium')).toEqual({ ...DEFAULT_ENEMIES.zombie, health: Math.round(DEFAULT_ENEMIES.zombie.health * k('medium')) });
    const insane = enemyStats(s, 'zombie', null, 'insane');
    expect(insane.health).toBe(Math.round(DEFAULT_ENEMIES.zombie.health * k('insane')));
    expect(insane.damage).toBeCloseTo(DEFAULT_ENEMIES.zombie.damage * 2);
    expect(insane.aggression).toBeLessThanOrEqual(100);
    const own = enemyStats(s, 'zombie', thing('z', { health: 200, speed: 99 }), 'easy');
    expect(own.health).toBe(Math.round(200 * k('easy')));
    expect(own.speed).toBeCloseTo(12 * 0.9);
  });

  it('leaves things out by difficulty, the same way every time', () => {
    expect(appearsOn(thing('a'), 'hard')).toBe(true);
    expect(appearsOn(thing('a', { hard: false }), 'hard')).toBe(false);
    const many = Array.from({ length: 400 }, (_, i) => thing(`thg_${i}`));
    const kept = many.filter((t) => keptByCount(t, 75)).length;
    expect(kept).toBeGreaterThan(260);
    expect(kept).toBeLessThan(340);
    expect(many.filter((t) => keptByCount(t, 75)).map((t) => t.id)).toEqual(many.filter((t) => keptByCount(t, 75)).map((t) => t.id));
    // A smaller share keeps a subset of a bigger one.
    for (const t of many) if (keptByCount(t, 50)) expect(keptByCount(t, 75)).toBe(true);
    expect(many.every((t) => keptByCount(t, 100))).toBe(true);
    expect(many.some((t) => keptByCount(t, 0))).toBe(false);
  });

  it('has four named difficulties with descriptions', () => {
    const s = settings();
    for (const d of DIFFICULTIES) {
      expect(s.difficulty.levels[d].name.length).toBeGreaterThan(0);
      expect(s.difficulty.levels[d].description.length).toBeGreaterThan(0);
    }
  });
});

describe('switches and links', () => {
  const room = () => createRoom(createLevel('t', 10, 10).floors[0], { x: 0, y: 0, w: 6, h: 6 }, tex);

  it('only hangs switches on walls, facing the room', () => {
    let f = room();
    expect(wallSides(f, { x: 1, y: 1 }).sort()).toEqual([180, 270]);
    expect(wallSides(f, { x: 3, y: 3 })).toEqual([]);
    expect(placeThing(f, 'switch', { x: 3, y: 3 })).toBe(f);
    f = placeThing(f, 'switch', { x: 1, y: 3 }, 0, 'sw');
    expect(f.things.find((t) => t.id === 'sw')?.angle).toBe(180);
  });

  it('can make a door open only with a switch', () => {
    const f = placeDoor(room(), { x: 5, y: 3 }, { texture: 'door_metal', key: null });
    const g = updateCells(f, [3 * 10 + 5], (c) => ({ ...c, door: { ...c.door!, remote: true } }));
    expect(g).not.toBe(f);
    expect(g.cells[3 * 10 + 5].door?.remote).toBe(true);
  });

  it('links and unlinks doors, and changes props', () => {
    let f = placeThing(room(), 'button', { x: 4, y: 1 }, 270, 'b');
    f = toggleLink(f, 'b', { x: 5, y: 3 });
    f = toggleLink(f, 'b', { x: 2, y: 0 });
    expect(f.things.find((t) => t.id === 'b')?.links).toEqual([
      { x: 5, y: 3 },
      { x: 2, y: 0 },
    ]);
    f = toggleLink(f, 'b', { x: 5, y: 3 });
    expect(f.things.find((t) => t.id === 'b')?.links).toEqual([{ x: 2, y: 0 }]);
    f = toggleLink(f, 'b', { x: 2, y: 0 });
    expect(f.things.find((t) => t.id === 'b')?.links).toBeUndefined();
    f = setThingProps(f, 'b', { exit: true });
    expect(f.things.find((t) => t.id === 'b')?.props).toEqual({ exit: true });
    f = setThingProps(f, 'b', { exit: undefined });
    expect(f.things.find((t) => t.id === 'b')?.props).toEqual({});
  });
});
