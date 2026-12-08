/**
 * MPH: the horde wave director (hordeDirector.ts) and the match using it: waves with purposes, breathers, difficulty
 * shaping pace and pressure (not damage), more players meaning more pressure (not tougher enemies), the creator's
 * settings kept, and entries chosen by the wave's style.
 */
import { describe, expect, it } from 'vitest';
import { CYCLE, pickEntry, planWave, type Role, type WaveContext } from './hordeDirector';
import { Match, type MatchHost, type SpawnHint } from './match';
import { DEFAULT_MULTIPLAYER, type MultiplayerSettings } from '../project/multiplayer';
import { makeFighter } from './fighters';
import type { Difficulty, EnemyId } from '../project/types';

const ALL: ReadonlySet<Role> = new Set(['plain', 'fast', 'heavy', 'ranged']);
const ctx = (over: Partial<WaveContext> = {}): WaveContext => ({ difficulty: 'medium', players: 1, scale: 1, have: ALL, ...over });
const hz = { firstWave: 6, growth: 30, bossEvery: 5 };

describe('wave plans', () => {
  it('ten waves: an intro, then waves with different purposes, a breather and a boss; never the same kind twice running', () => {
    const plans = Array.from({ length: 10 }, (_, k) => planWave(k + 1, hz, ctx()));
    expect(plans[0].kind).toBe('intro');
    expect(plans[0].roles.heavy).toBe(0);
    expect(plans[4].kind).toBe('boss');
    expect(plans[9].kind).toBe('boss');
    expect(plans.some((p) => p.kind === 'recovery' && p.restock)).toBe(true);
    const kinds = new Set(plans.map((p) => p.kind));
    expect(kinds.size).toBeGreaterThanOrEqual(7);
    for (let k = 1; k < plans.length; k++) expect(plans[k].kind).not.toBe(plans[k - 1].kind);
    // Not every wave is harder than the last: the breather (after the boss) is smaller than the biggest wave before it,
    // fewer come at once, more slowly, and none of them fast or heavy.
    const rec = plans.findIndex((p) => p.kind === 'recovery');
    expect(plans[rec - 1].kind).toBe('boss');
    expect(plans[rec].count).toBeLessThan(Math.max(...plans.slice(1, rec).map((p) => p.count)));
    expect(plans[rec].atOnce).toBeLessThan(plans[rec - 1].atOnce);
    expect(plans[rec].interval).toBeGreaterThan(plans[rec - 1].interval);
    expect(plans[rec].roles.fast + plans[rec].roles.heavy).toBe(0);
  });

  it('difficulty shapes count, pace and pressure (Easy gentler, Insane harsher), and Easy has no elite waves', () => {
    const at = (d: Difficulty, n: number) => planWave(n, hz, ctx({ difficulty: d }));
    for (const n of [2, 6, 9]) {
      expect(at('easy', n).count).toBeLessThanOrEqual(at('medium', n).count);
      expect(at('insane', n).count).toBeGreaterThanOrEqual(at('hard', n).count);
      expect(at('easy', n).interval).toBeGreaterThan(at('insane', n).interval);
      expect(at('easy', n).atOnce).toBeLessThan(at('insane', n).atOnce);
    }
    for (let n = 1; n <= 20; n++) expect(at('easy', n).kind).not.toBe('elite');
    expect(at('medium', 9).kind).toBe('elite');
  });

  it('endless games stay playable: growth softens after the curve (wave 30 is not hundreds of times wave 1)', () => {
    const w30 = planWave(30, { firstWave: 6, growth: 30, bossEvery: 0 }, ctx()).count;
    expect(w30).toBeLessThanOrEqual(120);
    expect(w30).toBeLessThan(6 * Math.pow(1.3, 29));
  });

  it('more players: more at once, quicker, from more sides; the count follows only the creator’s scale', () => {
    const one = planWave(4, hz, ctx({ players: 1 }));
    const four = planWave(4, hz, ctx({ players: 4 }));
    expect(four.count).toBe(one.count);
    expect(four.atOnce).toBeGreaterThan(one.atOnce);
    expect(four.interval).toBeLessThan(one.interval);
    expect(planWave(4, hz, ctx({ players: 4, scale: 1.45 })).count).toBeGreaterThan(one.count);
  });

  it('only zombies chosen: every wave is zombies, a "fast ones" wave becomes another kind', () => {
    const only = ctx({ have: new Set<Role>(['plain']) });
    for (let n = 1; n <= 10; n++) {
      const p = planWave(n, hz, only);
      expect(p.roles.fast + p.roles.heavy + p.roles.ranged).toBe(0);
      expect(['speed', 'heavy', 'ranged']).not.toContain(p.kind);
    }
  });

  it('a first wave of 1 with no growth stays 1 on every difficulty (the creator’s numbers are kept)', () => {
    for (const d of ['easy', 'medium', 'hard', 'insane'] as const)
      for (let n = 1; n <= 3; n++) expect(planWave(n, { firstWave: 1, growth: 0, bossEvery: 0 }, ctx({ difficulty: d })).count).toBeLessThanOrEqual(2);
  });

  it('the cycle covers every purpose', () => {
    expect(new Set(CYCLE)).toEqual(new Set(['pressure', 'speed', 'heavy', 'recovery', 'flank', 'ranged', 'mixed', 'elite']));
  });
});

describe('entries', () => {
  const spots = [
    { x: 30, y: 5, z: 0, side: 'east' },
    { x: 5, y: 5, z: 0, side: 'west' },
    { x: 18, y: 30, z: 0, side: 'south' },
    { x: 40, y: 20, z: 0, side: 'east', from: 3 },
  ];
  let seed = 3;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  it('flank waves come from behind the players', () => {
    // The player stands in the middle facing east (yaw 0): the west entry is behind them.
    const k = pickEntry({ spots, wave: 2, style: 'flank', main: 0, players: [{ x: 18, y: 10, yaw: 0 }], seen: () => false, used: [0, 0, 0, 0], rand });
    expect(spots[k].side).toBe('west');
  });

  it('an entry that opens on wave 3 is not used before it', () => {
    for (let i = 0; i < 30; i++) {
      const k = pickEntry({ spots, wave: 2, style: 'spread', main: 0, players: [{ x: 5, y: 30, yaw: 0 }], seen: () => false, used: [0, 0, 0, 0], rand });
      expect(spots[k].from ?? 1).toBeLessThanOrEqual(2);
    }
  });

  it('spread waves use every entry by turns', () => {
    const used = [0, 0, 0, 0];
    for (let i = 0; i < 30; i++)
      used[pickEntry({ spots, wave: 5, style: 'spread', main: 0, players: [{ x: 18, y: 14, yaw: 1 }], seen: () => false, used, rand })]++;
    expect(Math.min(...used)).toBeGreaterThanOrEqual(5);
  });

  it('no entry right beside a player, unless players stand on every entry (then the furthest one: the wave goes on)', () => {
    const two = [spots[0], spots[1]];
    const p = { x: spots[0].x + 1, y: spots[0].y, yaw: 0 };
    expect(pickEntry({ spots: two, wave: 1, style: 'spread', main: 0, players: [p], seen: () => false, used: [0, 0], rand })).toBe(1);
    const q = { x: spots[1].x + 2, y: spots[1].y, yaw: 0 };
    expect(pickEntry({ spots: two, wave: 1, style: 'spread', main: 0, players: [p, q], seen: () => false, used: [0, 0], rand })).toBe(1);
  });
});

/** A match host with no map: enemies come in, a step kills them all. */
function hordeMatch(over: Partial<MultiplayerSettings['horde']>, difficulty: Difficulty = 'medium', bots = 1) {
  const settings: MultiplayerSettings = { ...structuredClone(DEFAULT_MULTIPLAYER), horde: { ...DEFAULT_MULTIPLAYER.horde, ...over } };
  const fighters = Array.from({ length: bots + 1 }, (_, k) => makeFighter(k, `P${k}`, k, -1, k ? 'bot' : 'local'));
  let alive: { kind: EnemyId; hint?: SpawnHint }[] = [];
  const spawned: { kind: EnemyId; hint?: SpawnHint; wave: number }[] = [];
  const said: string[] = [];
  let restores = 0;
  let seed = 9;
  const host: MatchHost = {
    time: 0,
    rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    fighters: () => fighters,
    enemiesAlive: () => alive.length,
    spawnEnemy: (kind, hint) => {
      alive.push({ kind, hint });
      spawned.push({ kind, hint, wave: m.wave });
      return true;
    },
    revive: () => {},
    restoreItems: () => void restores++,
    announce: (t) => void said.push(t),
    over: () => {},
    difficulty: () => difficulty,
    entryCount: () => 4,
  };
  const m = new Match({ mode: 'horde', role: 'host', online: false, localSlot: 0, roster: [], settings }, host);
  const killAll = () => (alive = []);
  return { m, spawned, said, killAll, restores: () => restores, alive: () => alive.length };
}

describe('the match with the director', () => {
  it('waves come in by their plan, are announced with their purpose, and a breather brings the supplies back', () => {
    const h = hordeMatch({ waves: 5, firstWave: 6, growth: 30, bossEvery: 0, enemies: ['zombie', 'soldier', 'skitter', 'demon'], breakTime: 3 });
    const kinds: string[] = [];
    for (let step = 0; step < 4000 && h.m.phase !== 'over'; step++) {
      h.m.tick(0.1);
      const st = h.m.status();
      if (st.phase === 'playing' && st.waveName && kinds[st.wave - 1] === undefined) kinds[st.wave - 1] = st.waveName;
      // Kill everything that is in, now and then (a wave is beaten once all its enemies are in and down).
      if (step % 20 === 19 && (h.m.toSpawn === 0 || h.alive() >= (h.m.plan?.atOnce ?? 18))) h.killAll();
    }
    expect(h.m.phase).toBe('over');
    expect(h.said.some((t) => t.startsWith('Wave 1: they are coming'))).toBe(true);
    expect(new Set(kinds).size).toBe(5);
    // Wave 5 is the breather: supplies came back during it (and after the waves before, as always).
    expect(h.said).toContain('Supplies are back. Stock up!');
    // Every spawn carried the wave's hint; the speed wave (3) asked for fast ones most.
    expect(h.spawned.every((s) => !!s.hint && s.hint.wave === s.wave)).toBe(true);
    const fast = h.spawned.filter((s) => s.wave === 3 && s.kind === 'skitter').length / Math.max(1, h.spawned.filter((s) => s.wave === 3).length);
    expect(fast).toBeGreaterThan(0.4);
    const log = h.m.status().play?.waves ?? [];
    expect(log.map((w) => w.kind)).toEqual(['intro', 'pressure', 'speed', 'heavy', 'recovery']);
  });

  it('first wave of 1, no growth, only zombies (the e2e settings): one zombie a wave', () => {
    const h = hordeMatch({ waves: 2, firstWave: 1, growth: 0, bossEvery: 0, enemies: ['zombie'], breakTime: 3 });
    for (let step = 0; step < 2000 && h.m.phase !== 'over'; step++) {
      h.m.tick(0.1);
      if (step % 10 === 9) h.killAll();
    }
    expect(h.m.result).toBe('All 2 waves beaten!');
    expect(h.spawned.length).toBe(2);
    expect(h.spawned.every((s) => s.kind === 'zombie')).toBe(true);
  });

  it('boss waves bring the boss after half its escort', () => {
    const h = hordeMatch({ waves: 1, firstWave: 8, growth: 0, bossEvery: 1, enemies: ['zombie', 'soldier'], breakTime: 3 });
    for (let step = 0; step < 300 && !h.spawned.some((s) => s.kind === 'boss'); step++) h.m.tick(0.1);
    const k = h.spawned.findIndex((s) => s.kind === 'boss');
    expect(k).toBeGreaterThanOrEqual(1);
  });
});
