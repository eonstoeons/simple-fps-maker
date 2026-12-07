import { describe, expect, it, vi } from 'vitest';

// Test creatures, one for each temper and way of moving (read by src/assets/library.ts as it loads).
vi.hoisted(() => {
  const views = [0, 1, 2, 3, 4];
  const frames = [
    ...views.map((r) => `idle_r${r}`),
    ...[0, 1, 2, 3].flatMap((w) => views.map((r) => `walk${w}_r${r}`)),
    'attack0',
    'attack1',
    'pain',
    ...[0, 1, 2, 3, 4].map((d) => `death${d}`),
  ];
  const grazing = [...frames, ...[0, 1].flatMap((g) => views.map((r) => `graze${g}_r${r}`))];
  const bite = {
    kind: 'melee',
    steps: [
      { frame: 'attack0', time: 0.2 },
      { frame: 'attack1', time: 0.1, act: true },
    ],
    minRange: 0,
    maxRange: 1.2,
    cooldown: 1,
  };
  const make = (temper: string, moves: string, list = frames) => ({
    name: `Test ${temper} ${moves}`,
    group: 'animals',
    sheet: { file: 'x.png', cols: 8, tiles: 1, size: 1, frames: list, ground: list.map(() => 1.5) },
    def: { radius: 0.3, height: 5, stride: 0.4, painChance: 0, keepAway: 0, blood: 'blood', attacks: [bite] },
    stats: { health: 40, damage: 8, speed: 3, aggression: 50, sight: 16 },
    temper,
    moves,
    ...(moves === 'fly' ? { fly: { height: 4 } } : {}),
    voice: { preset: 'test', pitch: 1 },
  });
  (globalThis as Record<string, unknown>).__SFM_TEST_PACKS__ = {
    creatures: [
      {
        json: {
          pack: 'brain-tests',
          creatures: {
            t_hostile: make('hostile', 'walk'),
            t_defensive: make('defensive', 'walk'),
            t_skittish: make('skittish', 'walk'),
            t_passive: make('passive', 'walk', grazing),
            t_friendly: make('friendly', 'walk'),
            t_flier: make('hostile', 'fly'),
            t_static: make('hostile', 'static'),
          },
        },
        files: { 'x.png': 'data:image/png;base64,iVBORw0KGgo=' },
      },
    ],
  };
});

import {
  EnemyBrain,
  SHOT_MIN_RADIUS,
  countsAsFoe,
  enemyDef,
  enemyFrame,
  isHostile,
  makeEnemy,
  rayHitsEnemy,
  type Enemy,
  type EnemyHost,
  type Target,
} from './enemies';
import type { Nav } from './nav';
import type { PlayerState } from './player';

/** A flat open world with no walls: the brain's view of the game. */
function world(player: { x: number; y: number }) {
  const p: PlayerState = { x: player.x, y: player.y, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 4.6 };
  const target: Target = { p, dead: false };
  let seed = 7;
  const said: string[] = [];
  const hits: number[] = [];
  const host: EnemyHost = {
    target: () => target,
    nav: { dist: new Int32Array([5]), next: () => null, away: () => null } as unknown as Nav,
    rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    lineClear: () => true,
    moveEnemy: (e, dx, dy) => {
      e.x += dx;
      e.y += dy;
      return dx !== 0 || dy !== 0;
    },
    spanOf: () => 0,
    openDoorFor: () => {},
    columnAt: () => 0,
    hurtTarget: (_e, _t, amount) => hits.push(amount),
    bullet: () => {},
    throwFireball: () => {},
    missChance: () => 0,
    sound: (id) => said.push(id),
    voice: (e, kind) => said.push(`${e.def.id}:${kind}`),
  };
  const brain = new EnemyBrain(host);
  const run = (e: Enemy, seconds: number) => {
    for (let t = 0; t < seconds; t += 1 / 60) brain.update(e, 1 / 60);
  };
  return { p, brain, run, said, hits };
}

const spawn = (id: string, x = 5, y = 5, angle = 180) =>
  makeEnemy(`e-${id}`, id, { health: 40, damage: 8, speed: 3, aggression: 50, sight: 16 }, x, y, 0, angle, false);

describe('library creatures: tempers and ways of moving', () => {
  it('hostile creatures fight like the classic enemies; only hostile and defensive ones count as enemies', () => {
    const w = world({ x: 2, y: 5 });
    const e = spawn('t_hostile');
    w.run(e, 0.5);
    expect(e.awake).toBe(true);
    expect(['chase', 'attack']).toContain(e.mode);
    expect(w.said).toContain('t_hostile:alert');
    expect(countsAsFoe(enemyDef('t_hostile')!)).toBe(true);
    expect(countsAsFoe(enemyDef('t_defensive')!)).toBe(true);
    for (const id of ['t_skittish', 't_passive', 't_friendly']) expect(countsAsFoe(enemyDef(id)!)).toBe(false);
    // The nine classic enemies count, and their sounds are still their own.
    expect(countsAsFoe(enemyDef('zombie')!)).toBe(true);
    const z = makeEnemy('z', 'zombie', { health: 60, damage: 15, speed: 1.3, aggression: 70, sight: 12 }, 5, 5, 0, 180, false);
    w.run(z, 0.5);
    expect(w.said).toContain('zombie_sight');
  });

  it('a passive creature strolls about near home and grazes, and runs when hurt', () => {
    const w = world({ x: 40, y: 40 });
    const e = spawn('t_passive');
    const modes = new Set<string>();
    let grazed = false;
    let far = 0;
    for (let i = 0; i < 60 * 30; i++) {
      w.brain.update(e, 1 / 60);
      modes.add(e.mode);
      if (e.grazing && enemyFrame(e, 40, 40, i / 60).frame.startsWith('graze')) grazed = true;
      far = Math.max(far, Math.hypot(e.x - e.homeX, e.y - e.homeY));
    }
    expect(modes.has('wander')).toBe(true);
    expect(grazed).toBe(true);
    expect(far).toBeGreaterThan(0.5);
    expect(far).toBeLessThan(8);
    expect(e.awake).toBe(false);
    // Hurt: it runs from the player.
    w.p.x = e.x - 2;
    w.p.y = e.y;
    w.brain.hurt(e, 5);
    const x0 = e.x;
    w.run(e, 1);
    expect(e.x).toBeGreaterThan(x0 + 1);
    expect(isHostile(e)).toBe(false);
    expect(w.hits).toEqual([]);
  });

  it('a skittish creature runs when it sees the player coming', () => {
    const w = world({ x: 1, y: 5 });
    const e = spawn('t_skittish');
    w.run(e, 1.5);
    expect(e.fleeFor).toBeGreaterThan(0);
    expect(e.x).toBeGreaterThan(6);
    expect(w.hits).toEqual([]);
  });

  it('a defensive creature leaves the player alone until hurt or crowded, then fights', () => {
    const w = world({ x: 3, y: 5 });
    const e = spawn('t_defensive');
    w.run(e, 2);
    expect(e.awake).toBe(false);
    expect(w.hits).toEqual([]);
    // Crowded: standing right next to it.
    w.p.x = e.x - 0.9;
    w.p.y = e.y;
    w.run(e, 3);
    expect(e.provoked).toBe(true);
    expect(e.awake).toBe(true);
    expect(w.hits.length).toBeGreaterThan(0);
    // Hurt: another one fights back at once.
    const w2 = world({ x: 1, y: 5 });
    const e2 = spawn('t_defensive');
    w2.brain.hurt(e2, 3);
    expect(e2.provoked).toBe(true);
    expect(e2.mode).toBe('chase');
  });

  it('a friendly creature never attacks, even when hurt and cornered', () => {
    const w = world({ x: 5.8, y: 5 });
    const e = spawn('t_friendly');
    expect(enemyDef('t_friendly')!.attacks).toEqual([]);
    w.brain.hurt(e, 5);
    w.run(e, 4);
    expect(w.hits).toEqual([]);
    expect(e.awake).toBe(false);
  });

  it('a static creature turns to face the player but never moves; a flier dives when it is close', () => {
    // In front of it and to one side: it sees the player and turns to face them.
    const w = world({ x: 9, y: 8 });
    const s = spawn('t_static', 5, 5, 0);
    w.run(s, 2);
    expect([s.x, s.y]).toEqual([5, 5]);
    const want = Math.atan2(8 - 5, 9 - 5);
    expect(Math.abs(Math.atan2(Math.sin(s.yaw - want), Math.cos(s.yaw - want)))).toBeLessThan(0.2);
    const f = spawn('t_flier', 5, 5);
    const w2 = world({ x: 3, y: 5 });
    w2.run(f, 0.3);
    expect(f.swoop).toBe(true);
    const far = spawn('t_flier', 5, 5);
    const w3 = world({ x: 5, y: 15 });
    w3.run(far, 0.3);
    expect(far.swoop).toBe(false);
  });
});

describe('shooting small creatures', () => {
  it('a creature thinner than a beetle is still as wide as SHOT_MIN_RADIUS to shots; the classic enemies are wider already', () => {
    const tiny = spawn('zombie');
    tiny.def = { ...tiny.def, radius: 0.05, height: 0.4 };
    const eye = { x: tiny.x - 2, y: tiny.y + 0.15, z: 0.2 };
    // A shot that passes 0.15 cells beside its middle hits it; one 0.3 cells beside does not.
    expect(rayHitsEnemy(tiny, eye, { x: 1, y: 0, z: 0 }, 10, 2.5)).not.toBeNull();
    expect(rayHitsEnemy(tiny, { ...eye, y: tiny.y + 0.3 }, { x: 1, y: 0, z: 0 }, 10, 2.5)).toBeNull();
    for (const id of ['soldier', 'zombie', 'demon', 'skitter', 'boss', 'alien', 'gunner', 'hound', 'bloater'])
      expect(enemyDef(id)!.radius, id).toBeGreaterThan(SHOT_MIN_RADIUS);
  });
});
