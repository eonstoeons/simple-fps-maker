import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { automation } from './automation';
import { HELP, checkArgs, helpMarkdown, helpText, signature } from './help';
import { TEMPLATES } from '../project/templates';

/** Every function on window.sfm: 'createRoom', 'play.start', 'story.addDocument'… */
function apiNames(): string[] {
  const out: string[] = [];
  for (const [k, v] of Object.entries(automation)) {
    if (typeof v === 'function') out.push(k);
    else if (v && typeof v === 'object') for (const [k2, v2] of Object.entries(v)) if (typeof v2 === 'function') out.push(`${k}.${k2}`);
  }
  return out.sort();
}

describe('sfm.help', () => {
  test('every function on sfm has a help entry', () => {
    const missing = apiNames().filter((n) => !HELP[n]);
    expect(missing, 'add these to HELP in src/api/help.ts').toEqual([]);
  });

  test('every help entry is a function on sfm', () => {
    const names = new Set(apiNames());
    const extra = Object.keys(HELP).filter((n) => !names.has(n));
    expect(extra, 'these HELP entries have no function on sfm').toEqual([]);
  });

  test('entries are complete', () => {
    for (const [n, e] of Object.entries(HELP)) {
      expect(e.about, n).toBeTruthy();
      expect(e.returns, n).toBeTruthy();
      expect(e.example, n).toBeTruthy();
      for (const a of e.args) expect(a.type && a.about, `${n}: ${a.name}`).toBeTruthy();
    }
  });

  test('the list and one call in full', () => {
    const all = helpText();
    expect(all).toContain('createRoom(x, y, w, h, opts?)');
    expect(all).toContain('play.start(timeoutMs?)');
    expect(all).toContain('story.addDocument(name, patch?)');
    const one = helpText('createRoom');
    expect(one).toContain('opts.roomHeight: number = 8');
    expect(one).toContain('Returns:');
    expect(one).toContain('Example:');
    expect(helpText('sfm.play.start')).toContain('Promise<boolean>');
    expect(() => helpText('createRom')).toThrow(/There is no sfm.createRom. Did you mean 'createRoom'/);
    expect(signature('placeDoor')).toBe('placeDoor(x, y, opts?)');
  });

  test('the template lists come from TEMPLATES', () => {
    for (const t of TEMPLATES) {
      expect(helpText('newProject')).toContain(`'${t.id}'`);
      expect(helpText('addMap')).toContain(`'${t.id}'`);
    }
    expect(helpText('newProject')).toContain('small ready-to-play games in a style');
  });

  test('the version is 12', () => {
    expect(automation.version).toBe(12);
  });
});

describe('argument checks', () => {
  test('wrong types and unknown options throw with a pointer to help', () => {
    expect(() => checkArgs('story.addDocument', [{ title: 'Note', text: 'Hi' }])).toThrow(/name must be a string, not an object/);
    expect(() => checkArgs('createRoom', [1, 2, '5', 4])).toThrow(/w must be a whole number, not "5"/);
    expect(() => checkArgs('createRoom', [1, 2, 5])).toThrow(/h is missing/);
    expect(() => checkArgs('createRoom', [1, 2, 5, 5, { roomheight: 24 }])).toThrow(/no option "roomheight". Did you mean "roomHeight"\?/);
    expect(() => checkArgs('placeDoor', [3, 4, { key: 'green' }])).toThrow(/opts.key must be 'red', 'blue', 'yellow' or null, not "green"/);
    expect(() => checkArgs('setEnvironment', [{ sky: 'purple' }])).toThrow(/'sunny', 'cloudy', 'dusk' or 'night', not "purple"/);
    expect(() => checkArgs('createStairs', [{ x: 1, y: 1 }, { x: 4, y: 1 }, { stepHeight: 3 }])).toThrow(/stepHeight must be 1 or 2/);
    expect(() => checkArgs('addFloor', ['left'])).toThrow(/'top' or 'bottom'/);
  });

  test("help('play') lists the play calls; a call's own name still shows it in full", () => {
    const play = helpText('play');
    expect(play).toMatch(/^sfm\.play: \d+ calls\./);
    expect(play).toContain('play.quickSave()');
    expect(helpText('sfm.shell')).toContain('shell.skipStory()');
    expect(helpText('play.quickSave')).toMatch(/^sfm\.play\.quickSave\(\)/);
    expect(() => helpText('plai')).toThrow(/There is no sfm\.plai/);
  });

  test('a slightly wrong option name or word names the nearest one', () => {
    expect(() => checkArgs('textures', [{ surface: 'flor' }])).toThrow(/not "flor"\. Did you mean 'floor'\?/);
    expect(() => checkArgs('textures', [{ serch: 'rust' }])).toThrow(/no option "serch"\. Did you mean "search"\?/);
    expect(() => checkArgs('replaceTexture', ['floor_concrete', 'floor_grate', { surfce: 'floor' }])).toThrow(/Did you mean "surface"\?/);
    expect(() => checkArgs('applyRoomStyle', [{ x: 5, y: 5 }, { floar: 'floor_grate' }])).toThrow(/style has no option "floar"\. Did you mean "floor"\?/);
    expect(() => checkArgs('applyRoomStyle', [{ x: 5, y: 5 }, 'lab', { furnture: true }])).toThrow(/Did you mean "furniture"\?/);
    expect(() => checkArgs('resetRoomTextures', [{ x: 5, y: 5 }, { surface: ['floor'] }])).toThrow(/Did you mean "surfaces"\?/);
    expect(() => checkArgs('applyRoomStyle', [{ x: 5, y: 5 }, 'lab', { surfaces: ['floor'], furniture: true }])).not.toThrow();
  });

  test('right input passes', () => {
    expect(() => checkArgs('createRoom', [1, 2, 5, 5, { roomHeight: 24, wall: 'wall_brick' }])).not.toThrow();
    expect(() => checkArgs('setLift', [[{ x: 1, y: 1 }], null])).not.toThrow();
    expect(() =>
      checkArgs('setWater', [
        { x: 1, y: 1, w: 2, h: 2 },
        { depth: 'deep', current: null },
      ]),
    ).not.toThrow();
    expect(() => checkArgs('addLine', ['d', 'Hello', { set: [{ flag: 'a', on: true }] }])).not.toThrow();
    expect(() => checkArgs('addLine', ['d', 'Hello', { set: { a: true } }])).not.toThrow();
    expect(() => checkArgs('placeDoor', [3, 4, { key: null }])).not.toThrow();
    expect(() => checkArgs('triggerDialogue', ['d', 'start'])).not.toThrow();
    expect(() => checkArgs('play.teleport', [9.5, 6.5])).not.toThrow();
  });
});

describe('docs/SFM_API.md', () => {
  // The Reference section is made from HELP. To rewrite it: SFM_UPDATE_DOCS=1 npx vitest run src/api/help.test.ts
  test('its Reference section matches sfm.help', () => {
    const file = resolve(__dirname, '../../docs/SFM_API.md');
    const doc = readFileSync(file, 'utf8');
    const start = '<!-- reference:start (made from src/api/help.ts; do not edit by hand) -->';
    const end = '<!-- reference:end -->';
    const a = doc.indexOf(start);
    const b = doc.indexOf(end);
    expect(a, 'docs/SFM_API.md needs the reference markers').toBeGreaterThan(0);
    const want = `${start}\n\n${helpMarkdown()}\n${end}`;
    const have = doc.slice(a, b + end.length);
    if (process.env.SFM_UPDATE_DOCS && have !== want) {
      writeFileSync(file, doc.slice(0, a) + want + doc.slice(b + end.length));
      return;
    }
    expect(have.replace(/\r\n/g, '\n')).toBe(want);
  });
});
