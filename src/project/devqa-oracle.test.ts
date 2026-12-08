// DEVQA / GENSTRESS: the finishability oracle (devqa-oracle.ts) on small hand-drawn maps, so its verdicts can be trusted.
import { describe, expect, it } from 'vitest';
import { createLevel, emptyCell } from './defaults';
import type { Cell, Level, Thing } from './types';
import { oracle } from './devqa-oracle';

/**
 * '#' wall, '.' floor, 'S' start, 'E' exit, 'b' blue key, 'B' blue door, 'D' plain door, 'R' switch-only door,
 * 's' switch (linked to every R), 'H' floor raised 4 steps (a ledge: drop down, no way up), 'P' a solid prop, 'Q' secret door.
 */
function draw(rows: string[]): Level {
  const h = rows.length;
  const w = rows[0].length;
  const level = createLevel('t', w, h);
  const f = level.floors[0];
  const cells: Cell[] = [];
  const things: Thing[] = [];
  const remotes: { x: number; y: number }[] = [];
  let n = 0;
  const put = (type: string, x: number, y: number, props: Thing['props'] = {}) =>
    things.push({ id: `t${n++}`, type: type as Thing['type'], x: x + 0.5, y: y + 0.5, angle: 0, props });
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => {
      const c: Cell = { ...emptyCell(), kind: ch === '#' ? 'wall' : 'floor' };
      if (ch === 'H') c.floorHeight = 4;
      if (ch === 'H') c.ceilingHeight = 12;
      if (ch === 'B') c.door = { key: 'blue', texture: 'door_metal' };
      if (ch === 'D') c.door = { key: null, texture: 'door_metal' };
      if (ch === 'Q') c.door = { key: null, texture: 'door_metal' };
      if (ch === 'R') {
        c.door = { key: null, texture: 'door_metal', remote: true };
        remotes.push({ x, y });
      }
      if (ch !== '#' && ch !== 'H') c.ceilingHeight = 12;
      cells.push(c);
      if (ch === 'S') put('player_start', x, y);
      if (ch === 'E') put('exit', x, y);
      if (ch === 'b') put('key_blue', x, y);
      if (ch === 'P') put('decoration', x, y, { art: '', size: 2, solid: true });
    }),
  );
  rows.forEach((row, y) =>
    [...row].forEach((ch, x) => ch === 's' && things.push({ id: `t${n++}`, type: 'switch', x: x + 0.5, y: y + 0.5, angle: 0, props: {}, links: remotes })),
  );
  level.floors[0] = { ...f, cells, things };
  return level;
}

describe('GENSTRESS oracle on hand-drawn maps', () => {
  it('a straight way is finishable', () => {
    expect(oracle(draw(['#####', '#S.E#', '#####']), 'campaign').verdict).toBe('finishable');
  });
  it('no exit', () => {
    expect(oracle(draw(['#####', '#S..#', '#####']), 'campaign').kind).toBe('no-exit');
  });
  it('exit walled off', () => {
    expect(oracle(draw(['######', '#S.#E#', '######']), 'campaign').kind).toBe('exit-unreachable');
  });
  it('blue key before its door: finishable; plain and secret doors open by hand', () => {
    expect(oracle(draw(['########', '#SbDBQE#', '########']), 'campaign').verdict).toBe('finishable');
  });
  it('blue key behind the blue door (on the way to the exit)', () => {
    const r = oracle(draw(['#######', '#S.B.bE', '#######']), 'campaign');
    expect(r.kind).toBe('key-behind-own-door');
  });
  it('blue door with no blue key', () => {
    const r = oracle(draw(['#######', '#S.B.E#', '#######']), 'campaign');
    expect(r.kind).toBe('key-missing');
  });
  it('a side room behind a blue door with no blue key: finishable, with a warning', () => {
    const r = oracle(draw(['#######', '#S...E#', '###B###', '###.###', '#######']), 'campaign');
    expect([r.verdict, r.warnings[0]]).toEqual(['finishable', expect.stringContaining('key-missing')]);
  });
  it('blue key inside its own locked room', () => {
    const r = oracle(draw(['#########', '#S..B.E.#', '####B####', '####b####', '#########']), 'campaign');
    expect([r.kind, r.reason]).toEqual(['key-behind-own-door', expect.stringContaining('blue key behind the blue door')]);
  });
  it('switch-only door with its switch on the far side', () => {
    const r = oracle(draw(['#######', '#S.R.s#', '####E##', '#######']), 'campaign');
    expect(r.kind).toBe('switch-behind-own-door');
  });
  it('switch-only door with its switch on the near side: finishable', () => {
    expect(oracle(draw(['#######', '#Ss.R.E#', '########'].map((s) => s.slice(0, 7))), 'campaign').verdict).toBe('finishable');
  });
  it('a solid prop fills a one-cell corridor', () => {
    const r = oracle(draw(['#######', '#S.P.E#', '#######']), 'campaign');
    expect(r.kind).toMatch(/^prop-blocks/);
  });
  it('two solid props side by side close a two-cell way (neither alone would)', () => {
    const r = oracle(draw(['########', '#S..P.E#', '#...P..#', '########']), 'campaign');
    expect(r.kind).toMatch(/^prop-blocks/);
    expect(oracle(draw(['########', '#S..P.E#', '#......#', '########']), 'campaign').verdict).toBe('finishable');
  });
  it('a solid prop in a wide room is walked round', () => {
    expect(oracle(draw(['#######', '#.....#', '#S.P.E#', '#.....#', '#######']), 'campaign').verdict).toBe('finishable');
  });
  it('soft-lock: a drop into a pit with no way back', () => {
    const l = draw(['########', '#SHHHHE#', '###..###', '########']);
    l.floors[0].cells[1 * 8 + 1] = { ...l.floors[0].cells[1 * 8 + 1], floorHeight: 4 };
    const t = oracle(l, 'campaign');
    expect([t.verdict, t.kind]).toEqual(['softlock', 'softlock-trap']);
  });
  it('soft-lock: dropping down past the key into the locked part', () => {
    // Raised walkway (H) with the blue key at its far end; a drop to the low floor, whose only way on is the blue door.
    const l = draw(['#########', '#SHHHHHb#', '#.......#', '####B####', '####E####', '#########']);
    l.floors[0].cells[1 * 9 + 1] = { ...l.floors[0].cells[1 * 9 + 1], floorHeight: 4 };
    l.floors[0].cells[1 * 9 + 7] = { ...l.floors[0].cells[1 * 9 + 7], floorHeight: 4 };
    const r = oracle(l, 'campaign');
    expect([r.verdict, r.kind]).toEqual(['softlock', 'softlock-missing-item']);
  });
  it('no false soft-lock: a dead-end room with two ways in (a key door and a switch door) is left the way one came', () => {
    const r = oracle(draw(['#########', '#S.b.s.E#', '##B###R##', '##.....##', '#########']), 'campaign');
    expect([r.verdict, r.reason]).toEqual(['finishable', 'the exit can be reached']);
  });
  it('versus: an island start is cut off', () => {
    const r = oracle(
      (() => {
        const l = draw(['#########', '#.......#', '#.......#', '#########', '#..######', '#########']);
        const f = l.floors[0];
        f.things.push(
          { id: 'a', type: 'start_dm', x: 2.5, y: 1.5, angle: 0, props: {} },
          { id: 'b', type: 'start_dm', x: 6.5, y: 2.5, angle: 0, props: {} },
          { id: 'c', type: 'start_dm', x: 1.5, y: 4.5, angle: 0, props: {} },
        );
        return l;
      })(),
      'deathmatch',
    );
    expect(r.kind).toBe('start_dm-cut-off');
  });
  it('a key that is not there on hard', () => {
    const l = draw(['########', '#SbB..E#', '########']);
    const key = l.floors[0].things.find((t) => t.type === 'key_blue')!;
    key.props.hard = false;
    const r = oracle(l, 'campaign');
    expect([r.verdict, r.reason]).toEqual(['stuck', expect.stringContaining('on hard')]);
  });
});
