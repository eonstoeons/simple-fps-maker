/**
 * CKQA: game-mode isolation at runtime (owner spec Block 3 Part 3, Block 4 Part 5). In the real game (no screen):
 * deathmatch, team (kills, King of the Hill, Domination, Capture the Flag) and horde on a map full of checkpoints,
 * some right on the starts. Checkpoint logic must do nothing there: none lit, no "Checkpoint" message, no callback,
 * no change to where anyone starts or comes back, to the clock, the score or the waves. Proved by playing the same
 * map with and without the checkpoints, step for step with the same random numbers, and comparing everything.
 * Also: one map, the project switched between modes (campaign, co-op, deathmatch, horde and back).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, type MatchMode, type TeamGoal } from '../project/multiplayer';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import type { Floor, GameSettings, Level, ThingType } from '../project/types';
import type { Game } from './game';
import type { MatchSetup } from './match';
import { generateMap } from '../project/generator';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/** Starts and objective markers, and (with cps) a checkpoint on each start and between them. */
const MARKS: [ThingType, number, number][] = [
  ['start_dm', 4, 3],
  ['start_dm', 34, 3],
  ['start_dm', 4, 9],
  ['start_dm', 34, 9],
  ['start_red', 3, 6],
  ['start_red', 5, 6],
  ['start_blue', 33, 6],
  ['start_blue', 35, 6],
  ['start_coop', 7, 6],
  ['start_coop', 8, 7],
  ['horde_spawn', 19, 2],
  ['horde_spawn', 19, 10],
  ['mp_hill', 19, 6],
  ['mp_point', 12, 6],
  ['mp_point', 26, 6],
  ['flag_red', 2, 2],
  ['flag_blue', 36, 10],
];
/** Where the checkpoints go: on the starts and between them (a), right on the objectives (b), on the horde entries and co-op starts (c). */
const VARIANTS: Record<'a' | 'b' | 'c', [number, number][]> = {
  a: [
    [4, 3],
    [34, 3],
    [3, 6],
    [33, 6],
    [10, 4],
    [16, 8],
    [22, 4],
    [28, 8],
    [7, 6],
  ],
  b: [
    [19, 6],
    [12, 6],
    [26, 6],
    [2, 2],
    [36, 10],
    [4, 9],
  ],
  c: [
    [19, 2],
    [19, 10],
    [7, 6],
    [8, 7],
    [34, 9],
  ],
};
type Variant = keyof typeof VARIANTS;
const CPS = VARIANTS.a;

function arena(withCps: boolean, variant: Variant = 'a'): Level {
  const base = createLevel('ckqa-modes', 40, 13);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 39, h: 13 }, LOOK);
  for (const [t, x, y] of MARKS) f = { ...f, things: [...f.things, { id: `${t}_${x}_${y}`, type: t, x: x + 0.5, y: y + 0.5, angle: 0, props: {} }] };
  // Checkpoints are pushed (not placeThing), so they can share a start's cell as a careless map might.
  if (withCps)
    VARIANTS[variant].forEach(
      ([x, y], i) => (f = { ...f, things: [...f.things, { id: `cp${i + 1}`, type: 'checkpoint', x: x + 0.5, y: y + 0.5, angle: 0, props: { order: i + 1 } }] }),
    );
  f = placeThing(f, 'exit', { x: 37, y: 6 }, 0, 'exit');
  const l: Level = { ...base, floors: [f] };
  return setMapPlayerStart(l, f.id, { x: 6, y: 6 }, 0);
}

/** Math.random made repeatable (effects and spread use it), the same sequence for both runs. */
function seedRandom(seed: number) {
  let s = seed >>> 0;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  });
}
afterEach(() => vi.restoreAllMocks());

interface Trace {
  messages: string[];
  callbacks: number;
  litEver: number;
  cpEver: number;
  steps: string[];
}

function setup(mode: MatchMode, goal: TeamGoal | null, bots: number): MatchSetup {
  const settings = { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true };
  if (goal) settings.team = { ...settings.team, goal };
  return {
    mode,
    role: 'host',
    online: false,
    localSlot: 0,
    roster: [
      { slot: 0, name: 'Me', color: 0, team: mode === 'team' ? 0 : -1, bot: false },
      ...Array.from({ length: bots }, (_, i) => ({
        slot: i + 1,
        name: `Bot ${i + 1}`,
        color: i + 1,
        team: mode === 'team' ? (i + 1) % 2 : -1,
        bot: true,
        skill: 'normal' as const,
      })),
    ],
    settings,
  };
}

/** Play a scripted match: walk onto every checkpoint spot, die three times, run the clock; record what matters each second. */
function play(level: Level, mode: MatchMode, goal: TeamGoal | null, secs: number, bots = 2, variant: Variant = 'a', settings?: GameSettings): Trace {
  seedRandom(12345);
  const g = headlessGame(level, { match: setup(mode, goal, bots), ...(settings ? { settings } : {}) }) as Game & {
    player: { x: number; y: number; yaw: number };
  };
  const tr: Trace = { messages: [], callbacks: 0, litEver: 0, cpEver: 0, steps: [] };
  g.onMessage = (t) => tr.messages.push(t);
  g.onCheckpoint = (cp) => {
    if (cp) tr.callbacks++;
  };
  const r = (v: number) => Math.round(v * 1000) / 1000;
  const snap = (label: string) => {
    const s = g.state();
    const m = g.matchStatus();
    tr.litEver += s.checkpoints.filter((c) => c.lit).length;
    tr.cpEver = Math.max(tr.cpEver, s.checkpoint);
    const fighters = (g as unknown as { fighters: { slot: number; dead: boolean; p: { x: number; y: number } }[] }).fighters.map(
      (f) => `${f.slot}:${f.dead ? 'dead' : `${r(f.p.x)},${r(f.p.y)}`}`,
    );
    tr.steps.push(
      `${label} me ${s.dead ? 'dead' : `${r(s.x)},${r(s.y)}`} hp ${s.health} | ${fighters.join(' ')} | ${m ? `${m.phase} t${m.timeLeft === null ? '-' : Math.round(m.timeLeft)} w${m.wave}/${m.enemiesLeft} ${m.teamScores.join(':')}` : 'no match'}`,
    );
  };
  let t = 0;
  const step = (input: Parameters<Game['simulate']>[0], s: number) => {
    g.simulate(input, s);
    t += s;
  };
  step({}, 1);
  snap('start');
  for (const [x, y] of VARIANTS[variant]) {
    if (g.dead) step({ fire: true }, 0.5);
    g.teleport(x + 0.5, y + 0.5, 0);
    step({}, 0.3);
    snap(`on ${x},${y}`);
  }
  for (let d = 0; d < 3; d++) {
    g.damage(1000);
    snap(`died ${d}`);
    for (let w = 0; w < 12 && g.dead; w += 0.05) step({ fire: w > 3 }, 0.05);
    snap(`back ${d}`);
    step({ forward: 1 }, 1);
  }
  while (t < secs) {
    step({ forward: 0.5, turn: 0.2 }, 1);
    snap(`t${Math.round(t)}`);
  }
  return tr;
}

const MODES: { mode: MatchMode; goal: TeamGoal | null; name: string }[] = [
  { mode: 'deathmatch', goal: null, name: 'deathmatch' },
  { mode: 'team', goal: 'kills', name: 'team deathmatch' },
  { mode: 'team', goal: 'hill', name: 'King of the Hill' },
  { mode: 'team', goal: 'points', name: 'Domination' },
  { mode: 'team', goal: 'flag', name: 'Capture the Flag' },
  { mode: 'horde', goal: null, name: 'horde' },
];

const isolated = (withCps: Trace, without: Trace) => {
  expect(withCps.cpEver).toBe(0);
  expect(withCps.litEver).toBe(0);
  expect(withCps.callbacks).toBe(0);
  expect(withCps.messages.filter((x) => /checkpoint/i.test(x))).toEqual([]);
  // Same starts, same comebacks, same clock, scores and waves, step for step.
  expect(withCps.steps).toEqual(without.steps);
};

describe('CKQA mode isolation: checkpoints do nothing in modes with their own respawning (real game, no screen)', () => {
  for (const m of MODES)
    for (const variant of ['a', 'b', 'c'] as const)
      for (const bots of [1, 3])
        it(`${m.name}, checkpoints ${variant === 'a' ? 'on the starts' : variant === 'b' ? 'on the objectives' : 'on horde entries and co-op starts'}, ${bots} bot${bots > 1 ? 's' : ''}: nothing reached, lit, announced or saved; play the same as without them`, () => {
          isolated(play(arena(true, variant), m.mode, m.goal, 20, bots, variant), play(arena(false, variant), m.mode, m.goal, 20, bots, variant));
        }, 120000);
});

describe('CKQA mode isolation: the resource safeguard (CKP-3) never acts in these modes', () => {
  for (const m of MODES)
    it(`${m.name}: the same with "Prevent resource softlocks" on and off`, () => {
      const on = { ...defaultSettings('', 'x'), preventResourceSoftlocks: true };
      const off = { ...defaultSettings('', 'x') };
      delete (off as { preventResourceSoftlocks?: boolean }).preventResourceSoftlocks;
      const level = arena(true);
      on.startLevelId = off.startLevelId = level.id;
      isolated(play(level, m.mode, m.goal, 20, 2, 'a', on), play(arena(false), m.mode, m.goal, 20, 2, 'a', off));
    }, 120000);
});

describe('CKQA mode isolation: Persistent World Respawn (Block 5 §9) never acts in these modes', () => {
  const pwr = (level: Level) => {
    const s = { ...defaultSettings('', 'x'), checkpointRespawn: 'persistent' as const };
    s.startLevelId = level.id;
    return s;
  };
  for (const m of MODES)
    for (const variant of ['a', 'b', 'c'] as const)
      it(`${m.name}, checkpoints ${variant}: Persistent World Respawn chosen plays exactly like Normal and like no checkpoints`, () => {
        const level = arena(true, variant);
        const withPwr = play(level, m.mode, m.goal, 20, 2, variant, pwr(level));
        isolated(withPwr, play(arena(false, variant), m.mode, m.goal, 20, 2, variant));
        const g = headlessGame(level, { match: setup(m.mode, m.goal, 2), settings: pwr(level) });
        expect(g.persistentWorld).toBe(false);
      }, 120000);
  for (const m of MODES)
    it(`${m.name}: switched to Persistent World Respawn and back again and again mid-match, deaths between: the same as never switching`, () => {
      const level = arena(true);
      const run = (sw: boolean) => {
        seedRandom(777);
        const g = headlessGame(level, { match: setup(m.mode, m.goal, 2) });
        const msgs: string[] = [];
        g.onMessage = (t) => msgs.push(t);
        g.simulate({}, 1);
        for (let i = 0; i < 20; i++) {
          if (sw) {
            expect(g.setCheckpointRespawn(i % 2 ? 'normal' : 'persistent')).toBe(true);
            expect(g.persistentWorld).toBe(false);
          }
          if (i % 4 === 0) g.damage(1000);
          for (let w = 0; w < 1; w += 0.05) g.simulate({ fire: g.dead }, 0.05);
        }
        const st = g.state();
        return {
          me: [st.dead, Math.round(st.x * 100), Math.round(st.y * 100), st.health, st.checkpoint],
          match: g.matchStatus(),
          cp: msgs.filter((x) => /checkpoint/i.test(x)),
        };
      };
      const a = run(true);
      expect(a.cp).toEqual([]);
      expect(a.me[4]).toBe(0);
      expect(a).toEqual(run(false));
    }, 120000);
});

describe('CKQA mode isolation: one map, the project switched between modes', () => {
  const walk = (g: Game) => {
    g.simulate({}, 0.5);
    for (const [x, y] of CPS.slice(4, 8)) {
      g.teleport(x + 0.5, y + 0.5, 0);
      g.simulate({}, 0.3);
    }
    return g.state().checkpoint;
  };
  it('campaign: checkpoints work; then deathmatch and horde on the same map: none; then campaign and co-op again: they work', () => {
    const level = arena(true);
    expect(walk(headlessGame(level))).toBeGreaterThan(0);
    expect(walk(headlessGame(level, { match: setup('deathmatch', null, 1) }))).toBe(0);
    expect(walk(headlessGame(level, { match: setup('horde', null, 1) }))).toBe(0);
    expect(walk(headlessGame(level, { match: setup('team', 'flag', 1) }))).toBe(0);
    expect(walk(headlessGame(level))).toBeGreaterThan(0);
    expect(walk(headlessGame(level, { match: setup('coop', null, 1) }))).toBeGreaterThan(0);
    // The checkpoint objects are still on the map (switching modes never deletes them).
    expect(level.floors[0].things.filter((t) => t.type === 'checkpoint')).toHaveLength(CPS.length);
  });
});

describe('CKQA mode isolation: random sequences of mode switches on one project', () => {
  type Pick = 'single' | 'coop' | 'deathmatch' | 'team-hill' | 'team-flag' | 'horde';
  const PICKS: Pick[] = ['single', 'coop', 'deathmatch', 'team-hill', 'team-flag', 'horde'];
  const gameFor = (level: Level, p: Pick) =>
    p === 'single'
      ? headlessGame(level)
      : headlessGame(level, { match: p.startsWith('team') ? setup('team', p === 'team-hill' ? 'hill' : 'flag', 1) : setup(p as MatchMode, null, 1) });
  const walkAll = (g: Game) => {
    g.simulate({}, 0.5);
    for (const [x, y] of CPS.slice(4, 8)) {
      g.teleport(x + 0.5, y + 0.5, 0);
      g.simulate({}, 0.3);
    }
    return g.state();
  };
  for (let k = 0; k < 10; k++)
    it(`sequence ${k + 1}: each switch only turns checkpoints on in campaign and co-op`, () => {
      let r = (k + 1) * 7919;
      const next = () => (r = (r * 48271) % 2147483647);
      const level = arena(true);
      const seq: Pick[] = Array.from({ length: 6 }, () => PICKS[next() % PICKS.length]);
      const seen = seq.map((p) => {
        const s = walkAll(gameFor(level, p));
        return `${p}:${s.checkpoint > 0 ? 'on' : 'off'}:${s.checkpoints.length}`;
      });
      expect(seen).toEqual(seq.map((p) => (p === 'single' || p === 'coop' ? `${p}:on:${CPS.length}` : `${p}:off:0`)));
      expect(level.floors[0].things.filter((t) => t.type === 'checkpoint')).toHaveLength(CPS.length);
    }, 120000);
});

describe('CKQA mode isolation: the generator never places checkpoints in deathmatch, team or horde maps', () => {
  for (const mode of ['deathmatch', 'team', 'horde'] as const)
    for (const size of ['small', 'medium', 'large'] as const)
      it(`${mode} ${size}, checkpoints asked for (Many)`, () => {
        const r = generateMap({
          mode,
          size,
          theme: 'military',
          complexity: 3,
          music: false,
          checkpoints: 'many',
          code: `CKQA-${mode.slice(0, 2).toUpperCase()}${size[0].toUpperCase()}1`,
        });
        expect(r.level.floors.flatMap((f) => f.things).filter((t) => t.type === 'checkpoint')).toEqual([]);
      }, 60000);
});
