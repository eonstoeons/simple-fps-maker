import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { areaCells, cellList, num, onlyKeys } from './errors';
import { ERROR_CODES, helpText } from './help';

describe('argument checks', () => {
  test('a rectangle is cut to the map, so a huge one costs nothing', () => {
    const cells = areaCells({ x: -5, y: 2, w: 1_000_000, h: 2 }, 'area', { width: 10, height: 8 });
    expect(cells).toHaveLength(20);
    expect(cells.every((c) => c.x >= 0 && c.x < 10 && c.y >= 2 && c.y < 4)).toBe(true);
  });

  test('a rectangle wholly off the map gives just its corner, for the call to report', () => {
    expect(areaCells({ x: 40, y: 40, w: 3, h: 3 }, 'area', { width: 10, height: 8 })).toEqual([{ x: 40, y: 40 }]);
  });

  test('a list of cells must hold cells, not null', () => {
    expect(() => cellList([{ x: 1, y: 1 }, null], 'select: cells')).toThrow(/select: cells\[1\] must be a cell/);
    expect(() => areaCells({ x: 1, y: 1, w: 0, h: 2 }, 'area')).toThrow(/1 or more/);
  });

  test('a number out of its range is refused, naming the range', () => {
    expect(() => num(900, 'fogDensity', [0, 100])).toThrow('fogDensity must be from 0 to 100, not 900.');
    expect(num(50, 'fogDensity', [0, 100])).toBe(50);
  });

  test('a misspelt key is refused with the nearest one', () => {
    expect(() => onlyKeys({ helth: 5 }, ['health', 'damage'], 'props')).toThrow('props has no "helth". Did you mean "health"?');
    expect(() => onlyKeys({ text: 'x' }, [], "actions[0] ({ do: 'end' })")).toThrow('It takes: nothing more.');
  });
});

describe('lastError codes', () => {
  const source = readFileSync(new URL('./automation.ts', import.meta.url), 'utf8');
  const used = new Set(['bad_input', 'error']);
  for (const m of source.matchAll(/\b(?:fail|failNull)\(\s*'([a-z_]+)'/g)) used.add(m[1]);
  for (const m of source.matchAll(/\bcode: '([a-z_]+)'/g)) used.add(m[1]);
  const documented = ERROR_CODES.map(([code]) => code);

  test('every code a call can give is explained, and no other', () => {
    expect([...used].filter((c) => !documented.includes(c))).toEqual([]);
    expect(documented.filter((c) => !used.has(c))).toEqual([]);
    const text = helpText('lastError');
    for (const c of used) expect(text).toContain(`'${c}'`);
  });

  test('help knows only the calls, not what every object has', () => {
    expect(() => helpText('constructor')).toThrow('There is no sfm.constructor.');
    expect(() => helpText('toString')).toThrow('There is no sfm.toString.');
    expect(() => helpText(5 as unknown as string)).toThrow('sfm.help(name) takes the name of a call as text');
    expect(helpText('sfm.createRoom')).toContain('sfm.createRoom(');
  });

  test('the API guide names every code', () => {
    const guide = readFileSync(new URL('../../docs/SFM_API.md', import.meta.url), 'utf8').split('## Reference')[0];
    expect([...used].filter((c) => !guide.includes(`\`${c}\``))).toEqual([]);
  });
});
