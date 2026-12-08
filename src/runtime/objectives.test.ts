/**
 * MPH: team objectives (objectives.ts) and the match running them: King of the Hill scoring, contesting and winning;
 * old settings without a goal play team deathmatch as before; the hill's status reaches guests.
 */
import { describe, expect, it } from 'vitest';
import { botObjective, makeObjectives, tickObjectives, type ObjPerson } from './objectives';
import { Match, type MatchHost } from './match';
import { DEFAULT_MULTIPLAYER, normalizeMultiplayer, type MultiplayerSettings, type TeamSettings } from '../project/multiplayer';
import { makeFighter, type Fighter } from './fighters';

const person = (slot: number, team: number, x: number, y: number, alive = true): ObjPerson => ({ slot, team, x, y, z: 0, alive, name: `P${slot}` });

function teamMatch(team: Partial<TeamSettings>, n = 4) {
  const settings: MultiplayerSettings = { ...structuredClone(DEFAULT_MULTIPLAYER), team: { ...DEFAULT_MULTIPLAYER.team, ...team } };
  const fighters: Fighter[] = Array.from({ length: n }, (_, k) => makeFighter(k, `P${k}`, k, k % 2, k ? 'bot' : 'local'));
  const said: string[] = [];
  let seed = 5;
  const host: MatchHost = {
    time: 0,
    rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    fighters: () => fighters,
    enemiesAlive: () => 0,
    spawnEnemy: () => false,
    revive: () => {},
    restoreItems: () => {},
    announce: (t) => void said.push(t),
    over: () => {},
    difficulty: () => 'medium',
    entryCount: () => 0,
  };
  const m = new Match({ mode: 'team', role: 'host', online: false, localSlot: 0, roster: [], settings }, host);
  const at = (f: Fighter, x: number, y: number) => {
    f.p.x = x;
    f.p.y = y;
    f.p.z = 0;
  };
  return { m, fighters, said, at };
}

describe('King of the Hill', () => {
  it('a team alone on the hill scores a point a second; both teams there: contested, nobody scores', () => {
    const st = makeObjectives('hill', { hill: { x: 10, y: 10, z: 0 } });
    // Red alone for 5 s.
    for (let k = 0; k < 50; k++) tickObjectives(st, [person(0, 0, 10, 11), person(1, 1, 30, 30)], 0.1);
    expect(st.score).toEqual([5, 0]);
    expect(st.zones[0].owner).toBe(0);
    // Blue comes in: contested for 4 s, no points.
    for (let k = 0; k < 40; k++) tickObjectives(st, [person(0, 0, 10, 11), person(1, 1, 11, 10)], 0.1);
    expect(st.score).toEqual([5, 0]);
    expect(st.zones[0].contested).toBe(true);
    expect(st.zones[0].owner).toBe(-1);
    // Red dies: blue alone for 3 s.
    for (let k = 0; k < 30; k++) tickObjectives(st, [person(0, 0, 10, 11, false), person(1, 1, 11, 10)], 0.1);
    expect(st.score).toEqual([5, 3]);
    // Outside the zone (and far above it) does not count.
    const before = [...st.score];
    for (let k = 0; k < 30; k++) tickObjectives(st, [person(1, 1, 10 + 3.5, 10), { ...person(0, 0, 10, 10), z: 9 }], 0.1);
    expect(st.score).toEqual(before);
  });

  it('the match: plays to the hill score, the team score is the hill score (kills do not add), the end says so', () => {
    const { m, fighters, said, at } = teamMatch({ goal: 'hill', hillScore: 10, timeLimit: 0 });
    m.setObjectives(makeObjectives('hill', { hill: { x: 5, y: 5, z: 0 } }));
    for (const f of fighters) at(f, 40, 40);
    // A kill: the player's own score goes up, the team's does not.
    m.died(fighters[1], fighters[0], '');
    expect(fighters[0].frags).toBe(1);
    expect(m.teamScores).toEqual([0, 0]);
    at(fighters[2], 5, 5); // red (slot 2, team 0)
    for (let k = 0; k < 200 && m.phase !== 'over'; k++) m.tick(0.1);
    expect(m.phase).toBe('over');
    expect(m.teamScores[0]).toBe(10);
    expect(m.result).toBe('Red team wins, 10 points to 0 (King of the Hill)!');
    expect(said).toContain('Red team holds the hill.');
    // Guests get the hill as the host has it.
    const st = m.status();
    expect(st.goal).toBe('hill');
    expect(st.objectives?.zones[0].owner).toBe(0);
  });

  it('time up: the team with more hill points wins; a tie with sudden death goes on to the next point', () => {
    const { m, fighters, at } = teamMatch({ goal: 'hill', hillScore: 0, timeLimit: 1, tie: 'sudden' });
    m.setObjectives(makeObjectives('hill', { hill: { x: 5, y: 5, z: 0 } }));
    for (const f of fighters) at(f, 40, 40);
    for (let k = 0; k < 601; k++) m.tick(0.1);
    expect(m.sudden).toBe(true);
    expect(m.phase).toBe('playing');
    at(fighters[1], 5, 5); // blue
    for (let k = 0; k < 15 && m.phase !== 'over'; k++) m.tick(0.1);
    expect(m.phase).toBe('over');
    expect(m.result).toContain('Blue team wins');
  });

  it('team deathmatch is as before: no objectives, kills make the team score', () => {
    const { m, fighters } = teamMatch({});
    expect(m.goal).toBe('kills');
    m.died(fighters[1], fighters[0], '');
    expect(m.teamScores).toEqual([1, 0]);
    expect(m.status().objectives).toBeUndefined();
  });

  it('bots go to the hill and move about inside it', () => {
    const st = makeObjectives('hill', { hill: { x: 10, y: 10, z: 0 } });
    const go = botObjective(st, { slot: 3, team: 1, x: 40, y: 2 }, 0.3);
    expect(go).toMatchObject({ x: 10, y: 10 });
    expect(go!.r).toBeLessThan(3);
    expect(botObjective(st, { slot: 3, team: -1, x: 40, y: 2 }, 0.3)).toBeNull();
  });
});

describe('Domination', () => {
  const three = () =>
    makeObjectives('points', {
      points: [
        { x: 0, y: 0, z: 0 },
        { x: 20, y: 0, z: 0 },
        { x: 40, y: 0, z: 0 },
      ],
    });

  it('a team alone on a point takes it in 4 s (faster with more, up to three); each point held scores every second', () => {
    const st = three();
    expect(st.zones.map((z) => z.name)).toEqual(['Point A', 'Point B', 'Point C']);
    const ev: string[] = [];
    for (let k = 0; k < 39; k++) ev.push(...tickObjectives(st, [person(0, 0, 0, 1)], 0.1).map((e) => e.text));
    expect(st.zones[0].owner).toBe(-1);
    for (let k = 0; k < 2; k++) ev.push(...tickObjectives(st, [person(0, 0, 0, 1)], 0.1).map((e) => e.text));
    expect(st.zones[0].owner).toBe(0);
    expect(ev).toContain('Red team took Point A.');
    // Two of blue on point C: quicker (4 / √2 s).
    for (let k = 0; k < 30; k++) tickObjectives(st, [person(1, 1, 40, 1), person(3, 1, 41, 0)], 0.1);
    expect(st.zones[2].owner).toBe(1);
    // Held with nobody on them: both keep scoring, a point a second each.
    const before = [...st.score];
    for (let k = 0; k < 100; k++) tickObjectives(st, [], 0.1);
    expect(st.score[0] - before[0]).toBe(10);
    expect(st.score[1] - before[1]).toBe(10);
  });

  it('taking a point from the other team: it goes neutral first, then turns; contested stops it turning', () => {
    const st = three();
    for (let k = 0; k < 41; k++) tickObjectives(st, [person(0, 0, 20, 0)], 0.1);
    expect(st.zones[1].owner).toBe(0);
    const ev: string[] = [];
    for (let k = 0; k < 41; k++) ev.push(...tickObjectives(st, [person(1, 1, 20, 0)], 0.1).map((e) => e.text));
    expect(ev).toContain('Point B is neutral again.');
    expect(st.zones[1].owner).toBe(-1);
    const turn = st.zones[1].turn;
    for (let k = 0; k < 30; k++) tickObjectives(st, [person(1, 1, 20, 0), person(0, 0, 21, 0)], 0.1);
    expect(st.zones[1].turn).toBe(turn);
    expect(st.zones[1].contested).toBe(true);
    for (let k = 0; k < 41; k++) tickObjectives(st, [person(1, 1, 20, 0)], 0.1);
    expect(st.zones[1].owner).toBe(1);
  });

  it('bots go for points their team does not hold, the nearest first; all held: they guard', () => {
    const st = three();
    expect(botObjective(st, { slot: 2, team: 0, x: 18, y: 0 }, 0)).toMatchObject({ x: 20 });
    expect(botObjective(st, { slot: 2, team: 0, x: 18, y: 0 }, 0.8)).not.toMatchObject({ x: 20 });
    for (const z of st.zones) z.owner = 0;
    expect(botObjective(st, { slot: 2, team: 0, x: 38, y: 0 }, 0)).toMatchObject({ x: 40 });
  });
});

describe('Capture the Flag', () => {
  const flags = () =>
    makeObjectives('flag', {
      flags: [
        { x: 0, y: 0, z: 0 },
        { x: 50, y: 0, z: 0 },
      ],
    });

  it('take, carry, capture: the carrier brings the flag to their own flag at home and scores; the flag goes back', () => {
    const st = flags();
    const ev: string[] = [];
    const step = (people: ObjPerson[]) => ev.push(...tickObjectives(st, people, 0.1).map((e) => e.text));
    step([person(0, 0, 49.5, 0)]);
    expect(st.flags[1].state).toBe('carried');
    expect(st.flags[1].carrier).toBe(0);
    expect(ev).toContain('P0 has the blue flag!');
    // It moves with the carrier.
    step([person(0, 0, 25, 3)]);
    expect([st.flags[1].x, st.flags[1].y]).toEqual([25, 3]);
    // Home with it: a capture.
    step([person(0, 0, 0.5, 0)]);
    expect(st.score).toEqual([1, 0]);
    expect(st.flags[1].state).toBe('home');
    expect([st.flags[1].x, st.flags[1].y]).toEqual([50, 0]);
    expect(ev.some((t) => t.includes('captured the blue flag'))).toBe(true);
  });

  it('no capture while your own flag is away; the carrier dies: dropped; owners touch it: home; left: home by itself', () => {
    const st = flags();
    const step = (people: ObjPerson[], dt = 0.1) => tickObjectives(st, people, dt);
    step([person(0, 0, 49.5, 0), person(1, 1, 0.5, 0)]);
    expect(st.flags.map((f) => f.state)).toEqual(['carried', 'carried']);
    // Red's carrier at red's base, but red's flag is away: no point.
    step([person(0, 0, 0.5, 0), person(1, 1, 30, 0)]);
    expect(st.score).toEqual([0, 0]);
    // Blue's carrier (of the red flag) dies at x 30: red's flag lies there.
    step([person(0, 0, 0.5, 0), person(1, 1, 30, 0, false)]);
    expect(st.flags[0]).toMatchObject({ state: 'dropped', x: 30 });
    // A blue player picks it up again; then drops it again by dying.
    step([person(0, 0, 0.5, 0), person(3, 1, 30, 0.5)]);
    expect(st.flags[0]).toMatchObject({ state: 'carried', carrier: 3 });
    step([person(0, 0, 0.5, 0), person(3, 1, 31, 0, false)]);
    // A red player touches it: home. Now red's carrier captures.
    step([person(0, 0, 0.5, 0), person(2, 0, 31, 0.3)]);
    expect(st.flags[0].state).toBe('home');
    step([person(0, 0, 0.5, 0)]);
    expect(st.score).toEqual([1, 0]);
    // A dropped flag nobody touches goes home after 25 s.
    step([person(1, 1, 0.5, 0)]);
    step([person(1, 1, 20, 0, false)]);
    expect(st.flags[0].state).toBe('dropped');
    for (let k = 0; k < 24; k++) step([], 1);
    expect(st.flags[0].state).toBe('dropped');
    step([], 1);
    expect(st.flags[0].state).toBe('home');
  });

  it('bots: the carrier heads home; attackers go for the flag; defenders stay by theirs and chase a carrier', () => {
    const st = flags();
    expect(botObjective(st, { slot: 2, team: 0, x: 10, y: 0 }, 0)).toMatchObject({ x: 50 });
    expect(botObjective(st, { slot: 4, team: 0, x: 10, y: 0 }, 0.6)).toMatchObject({ x: 0, r: 3 });
    tickObjectives(st, [person(2, 0, 49.5, 0), person(5, 1, 0.5, 0)], 0.1);
    tickObjectives(st, [person(2, 0, 40, 0), person(5, 1, 12, 4)], 0.1);
    expect(botObjective(st, { slot: 2, team: 0, x: 40, y: 0 }, 0)).toMatchObject({ x: 0, y: 0 });
    // Red's defender chases blue's carrier (where red's flag is now).
    expect(botObjective(st, { slot: 4, team: 0, x: 3, y: 0 }, 0.6)).toMatchObject({ x: 12, y: 4 });
  });
});

describe("the playtester's cases (PT2)", () => {
  const points2 = () => makeObjectives('points', { points: [{ x: 0, y: 0, z: 0 }, { x: 30, y: 0, z: 0 }] });

  it('PT2-1, PT2-1b: both teams reach the score together, level: sudden death, then a draw if it stays level', () => {
    const { m, fighters, said, at } = teamMatch({ goal: 'points', pointScore: 5, timeLimit: 0 }, 2);
    const st = points2();
    m.setObjectives(st);
    at(fighters[0], 0, 0); // red on A
    at(fighters[1], 30, 0); // blue on B
    for (let k = 0; k < 120 && m.phase !== 'over'; k++) m.tick(0.1);
    expect(m.phase).toBe('playing');
    expect(m.sudden).toBe(true);
    expect(said.some((t) => t.includes('sudden death'))).toBe(true);
    // Level for ever (each holds one point): a draw after two minutes, not a red win.
    for (let k = 0; k < 1300 && m.phase !== 'over'; k++) m.tick(0.1);
    expect(m.phase).toBe('over');
    expect(m.result).toMatch(/^Still level after 2 minutes of sudden death: a draw/);
  });

  it('PT2-1: level at the score with draws on (no sudden death): a draw', () => {
    const { m, fighters, at } = teamMatch({ goal: 'points', pointScore: 5, timeLimit: 0, tie: 'draw' }, 2);
    m.setObjectives(points2());
    at(fighters[0], 0, 0);
    at(fighters[1], 30, 0);
    for (let k = 0; k < 120 && m.phase !== 'over'; k++) m.tick(0.1);
    expect(m.result).toBe('Both teams reached the score together: a draw, 5 points each.');
  });

  it('PT2-1: level at the score, then one team pulls ahead: it wins', () => {
    const { m, fighters, at } = teamMatch({ goal: 'points', pointScore: 5, timeLimit: 0 }, 2);
    m.setObjectives(points2());
    at(fighters[0], 0, 0);
    at(fighters[1], 30, 0);
    for (let k = 0; k < 120 && m.phase !== 'over'; k++) m.tick(0.1);
    // Red takes B as well.
    at(fighters[1], 60, 60);
    at(fighters[0], 30, 0);
    for (let k = 0; k < 200 && m.phase !== 'over'; k++) m.tick(0.1);
    expect(m.result).toContain('Red team wins');
  });

  it('PT2-2: no capture from a floor above your own flag', () => {
    const st = makeObjectives('flag', { flags: [{ x: 0, y: 0, z: 0 }, { x: 50, y: 0, z: 0 }] });
    tickObjectives(st, [person(0, 0, 49.5, 0)], 0.1);
    tickObjectives(st, [{ ...person(0, 0, 0.5, 0), z: 20 }], 0.1);
    expect(st.score).toEqual([0, 0]);
    tickObjectives(st, [person(0, 0, 0.5, 0)], 0.1);
    expect(st.score).toEqual([1, 0]);
  });

  it('PT2-3: a dropped flag touched by both teams at once goes home, whoever is listed first', () => {
    for (const order of [0, 1]) {
      const st = makeObjectives('flag', { flags: [{ x: 0, y: 0, z: 0 }, { x: 50, y: 0, z: 0 }] });
      tickObjectives(st, [person(1, 1, 0.5, 0)], 0.1);
      tickObjectives(st, [person(1, 1, 20, 0)], 0.1);
      tickObjectives(st, [person(1, 1, 20, 0, false)], 0.1);
      expect(st.flags[0]).toMatchObject({ state: 'dropped', x: 20 });
      const both = [person(0, 0, 20.5, 0), person(3, 1, 19.5, 0)];
      tickObjectives(st, order ? both.reverse() : both, 0.1);
      expect(st.flags[0].state).toBe('home');
    }
  });

  it('PT2-4: part of a second on the hill does not carry over after losing it', () => {
    const st = makeObjectives('hill', { hill: { x: 0, y: 0, z: 0 } });
    for (let k = 0; k < 9; k++) tickObjectives(st, [person(0, 0, 0, 0)], 0.1);
    tickObjectives(st, [person(0, 0, 0, 0), person(1, 1, 0, 1)], 0.1);
    tickObjectives(st, [person(0, 0, 0, 0)], 0.1);
    expect(st.score).toEqual([0, 0]);
  });

  it('bots: a carrier whose own flag lies dropped goes to send it home; with a team mate holding theirs, all chase', () => {
    const st = makeObjectives('flag', { flags: [{ x: 0, y: 0, z: 0 }, { x: 50, y: 0, z: 0 }] });
    tickObjectives(st, [person(2, 0, 49.5, 0), person(5, 1, 0.5, 0)], 0.1);
    tickObjectives(st, [person(2, 0, 10, 0), person(5, 1, 30, 2)], 0.1);
    tickObjectives(st, [person(2, 0, 10, 0), person(5, 1, 30, 2, false)], 0.1);
    expect(st.flags[0]).toMatchObject({ state: 'dropped', x: 30, y: 2 });
    expect(botObjective(st, { slot: 2, team: 0, x: 10, y: 0 }, 0)).toMatchObject({ x: 30, y: 2 });
    // Blue takes it again: red's attacker (role 0) chases too, since red's carrier waits with blue's flag.
    tickObjectives(st, [person(2, 0, 10, 0), person(7, 1, 30, 2)], 0.1);
    expect(botObjective(st, { slot: 4, team: 0, x: 40, y: 0 }, 0)).toMatchObject({ x: 30, y: 2 });
  });
});

describe('the settings', () => {
  it('older projects (no goal) load as team deathmatch with the default scores; the goal and scores are kept and limited', () => {
    const old = normalizeMultiplayer({ team: { fragLimit: 25, friendlyFire: true } });
    expect(old.team.goal).toBe('kills');
    expect(old.team.fragLimit).toBe(25);
    expect([old.team.hillScore, old.team.pointScore, old.team.flagScore]).toEqual([100, 200, 3]);
    const set = normalizeMultiplayer({ team: { goal: 'hill', hillScore: 5000, flagScore: 2 } });
    expect(set.team.goal).toBe('hill');
    expect(set.team.hillScore).toBe(999);
    expect(set.team.flagScore).toBe(2);
    expect(normalizeMultiplayer({ team: { goal: 'nonsense' } }).team.goal).toBe('kills');
    // The defaults come out of normalize unchanged, key for key.
    expect(JSON.stringify(normalizeMultiplayer(structuredClone(DEFAULT_MULTIPLAYER)))).toBe(JSON.stringify(DEFAULT_MULTIPLAYER));
  });
});
