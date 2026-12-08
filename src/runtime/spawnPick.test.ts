/**
 * MPH: fair starts in deathmatch and team games (spawnPick.ts): out of foes' sight, away from fights, not the same start
 * again and again, team mates welcome, open floor when every start is seen.
 */
import { describe, expect, it } from 'vitest';
import { pickSpawn, scoreSpawn, type SpawnAsk, type SpawnSpot } from './spawnPick';

const spot = (x: number, y: number, team = -1): SpawnSpot => ({ x, y, z: 0, floor: 0, angle: 0, team });

/** A wall along x = 10 from y = 0 to y = 20 blocks sight across it. */
const wallAt10 = (ax: number, ay: number, _az: number, bx: number, by: number) => {
  if ((ax - 10) * (bx - 10) >= 0) return true;
  const t = (10 - ax) / (bx - ax);
  const y = ay + (by - ay) * t;
  return !(y >= 0 && y <= 20);
};

function ask(over: Partial<SpawnAsk>): SpawnAsk {
  let seed = 7;
  return {
    spots: [],
    people: [],
    history: [],
    now: 100,
    slot: 0,
    teams: false,
    eye: 5,
    lineClear: () => true,
    rand: () => (seed = (seed * 16807) % 2147483647) / 2147483647,
    ...over,
  };
}

describe('fair starts', () => {
  it('a start a foe can see loses to a nearer one behind a wall', () => {
    // The foe stands at (4, 5). Start A (8, 30) is far but in plain sight; B (14, 5) is nearer but behind the wall.
    const a = spot(8, 30);
    const b = spot(14, 5);
    const q = ask({ spots: [a, b], people: [{ x: 4, y: 5, eyeZ: 5, foe: true, fighting: false }], lineClear: wallAt10 });
    expect(scoreSpawn(a, q).seen).toBe(1);
    expect(scoreSpawn(b, q).seen).toBe(0);
    for (let k = 0; k < 20; k++) expect(pickSpawn(q)!.spot).toBe(b);
  });

  it('a fight going on next to a start pushes players to another one', () => {
    const near = spot(5, 5);
    const calm = spot(30, 30);
    const q = ask({
      spots: [near, calm],
      // Two team mates fighting 3 cells from the first start (no foe anywhere near either).
      people: [{ x: 7, y: 7, eyeZ: 5, foe: false, fighting: true }],
      lineClear: () => false,
    });
    expect(scoreSpawn(near, q).score).toBeLessThan(scoreSpawn(calm, q).score);
  });

  it('the same start is not used over and over: two equal starts take turns', () => {
    const a = spot(5, 5);
    const b = spot(40, 40);
    const history: { x: number; y: number; at: number; slot: number }[] = [];
    const used: SpawnSpot[] = [];
    for (let k = 0; k < 10; k++) {
      const q = ask({ spots: [a, b], history, now: 100 + k * 3, lineClear: () => false });
      const got = pickSpawn(q)!.spot;
      used.push(got);
      history.push({ x: got.x, y: got.y, at: 100 + k * 3, slot: 0 });
    }
    // Never three times running on the same start.
    for (let k = 2; k < used.length; k++) expect(used[k] === used[k - 1] && used[k] === used[k - 2]).toBe(false);
  });

  it('nobody starts on someone standing there', () => {
    const a = spot(5, 5);
    const q = ask({ spots: [a], people: [{ x: 5.2, y: 5.1, eyeZ: 5, foe: true, fighting: false }] });
    expect(pickSpawn(q)).toBeNull();
  });

  it('every start in sight on a small map: open floor out of sight is used instead', () => {
    const a = spot(5, 5);
    const b = spot(8, 8);
    const hidden = spot(15, 5);
    const q = ask({ spots: [a, b], spare: [hidden], people: [{ x: 3, y: 15, eyeZ: 5, foe: true, fighting: false }], lineClear: wallAt10 });
    expect(pickSpawn(q)!.spot).toBe(hidden);
  });

  it('team games: of two safe starts, the one near a team mate is better', () => {
    const lonely = spot(40, 5);
    const together = spot(5, 40);
    const q = ask({
      spots: [lonely, together],
      teams: true,
      people: [
        { x: 7, y: 36, eyeZ: 5, foe: false, fighting: false },
        { x: 70, y: 70, eyeZ: 5, foe: true, fighting: false },
      ],
      lineClear: () => false,
    });
    expect(scoreSpawn(together, q).score).toBeGreaterThan(scoreSpawn(lonely, q).score);
  });

  it('the same facts and random numbers give the same start (every computer agrees)', () => {
    const spots = [spot(5, 5), spot(20, 5), spot(5, 20), spot(20, 20)];
    const people = [{ x: 12, y: 12, eyeZ: 5, foe: true, fighting: true }];
    expect(pickSpawn(ask({ spots, people }))!.spot).toBe(pickSpawn(ask({ spots, people }))!.spot);
  });
});
