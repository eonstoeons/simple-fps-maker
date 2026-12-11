import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REQUIRED_FRAMES, creatureEntries, parseCreaturePack, readCreature } from './creatures';
import { parsePropPack, propEntries, propPictureSize } from './props';
import { CLASSIC_ENEMY_IDS, CREATURE_LIST, PACK_PROBLEMS, PROP_LIST, getCreature, getProp, propFrontView } from './library';
import { getSprite } from './builtin';

const ROOT = join(__dirname, 'builtin');
const jsonFiles = (dir: string) => (existsSync(join(ROOT, dir)) ? readdirSync(join(ROOT, dir)).filter((f) => f.endsWith('.json')) : []);

/** Width and height of a PNG file, from its header. */
function pngSize(path: string): { w: number; h: number } | null {
  const b = readFileSync(path);
  if (b.length < 24 || b.toString('ascii', 1, 4) !== 'PNG') return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}

/** A creature that passes every check, to change one thing at a time. */
function goodCreature(): Record<string, unknown> {
  const frames = [...REQUIRED_FRAMES];
  return {
    name: 'Test beast',
    group: 'animals',
    family: 'Tests',
    tags: ['test'],
    packs: ['survival'],
    sheet: { file: 'beast.png', cols: 8, tiles: 1, size: 1, frames, ground: frames.map(() => 1.5) },
    def: {
      radius: 0.3,
      height: 5,
      stride: 0.4,
      painChance: 0.4,
      keepAway: 0,
      blood: 'blood',
      attacks: [
        {
          kind: 'melee',
          steps: [
            { frame: 'attack0', time: 0.2 },
            { frame: 'attack1', time: 0.1, act: true },
          ],
          minRange: 0,
          maxRange: 1.1,
          cooldown: 1,
        },
      ],
    },
    stats: { health: 50, damage: 10, speed: 2, aggression: 50, sight: 16 },
    temper: 'hostile',
    moves: 'walk',
    voice: { preset: 'beast', pitch: 1 },
    boss: false,
  };
}

describe('creature packs', () => {
  // One line per problem, naming the pack and the creature, so a content mistake is easy to find.
  it('every creature in src/assets/builtin/creatures passes the checks', () => {
    const problems: string[] = [];
    for (const file of jsonFiles('creatures')) {
      let json: unknown;
      try {
        json = JSON.parse(readFileSync(join(ROOT, 'creatures', file), 'utf8'));
      } catch (err) {
        problems.push(`${file}: not valid JSON (${String(err)})`);
        continue;
      }
      const { creatures, problems: found } = parseCreaturePack(json, file, new Set(CLASSIC_ENEMY_IDS));
      for (const p of found) problems.push(`${file}, ${p.id ?? '(pack)'}: ${p.message}`);
      const base = file.replace(/\.json$/, '');
      for (const c of creatures) {
        const path = [join(ROOT, 'creatures', base, c.sheet.file), join(ROOT, 'creatures', c.pack, c.sheet.file)].find((p) => existsSync(p));
        if (!path) {
          problems.push(`${file}, ${c.id}: its sheet ${base}/${c.sheet.file} is missing`);
          continue;
        }
        const size = pngSize(path);
        const cell = 64 * c.sheet.tiles;
        const rows = Math.ceil(c.sheet.frames.length / c.sheet.cols);
        if (!size) problems.push(`${file}, ${c.id}: ${c.sheet.file} is not a PNG`);
        else if (size.w < c.sheet.cols * cell || size.h < rows * cell)
          problems.push(
            `${file}, ${c.id}: ${c.sheet.file} is ${size.w} x ${size.h}; ${c.sheet.frames.length} frames need ${c.sheet.cols * cell} x ${rows * cell}`,
          );
      }
    }
    expect(problems).toEqual([]);
  });

  it('ids are unique across packs, and never one of the nine classic enemies', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const file of jsonFiles('creatures')) {
      const json = JSON.parse(readFileSync(join(ROOT, 'creatures', file), 'utf8')) as { creatures?: Record<string, unknown> };
      for (const id of Object.keys(json.creatures ?? {})) {
        if (CLASSIC_ENEMY_IDS.includes(id)) clashes.push(`${file}, ${id}: a classic enemy's id`);
        if (seen.has(id)) clashes.push(`${file}, ${id}: also in ${seen.get(id)}`);
        seen.set(id, file);
      }
    }
    expect(clashes).toEqual([]);
  });

  it('the game loads every good creature, with its picture, and skips the broken ones', () => {
    for (const c of CREATURE_LIST) {
      expect(c.url, c.id).not.toBe('');
      expect(getCreature(c.id)).toBe(c);
      // The editor's map and cards find it as a sprite, showing its front standing picture.
      const s = getSprite(`enemy_${c.id}`);
      expect(s?.url).toBe(c.url);
    }
    // Problems found while loading are kept (and were warned about), never thrown.
    expect(Array.isArray(PACK_PROBLEMS)).toBe(true);
  });

  it('reports each mistake with its creature, and never accepts a broken one', () => {
    const ok = readCreature('beast', goodCreature(), 'tests');
    expect(ok.errors).toEqual([]);
    const missing = goodCreature();
    (missing.sheet as { frames: string[] }).frames = REQUIRED_FRAMES.filter((f) => f !== 'death4');
    (missing.sheet as { ground: number[] }).ground = (missing.sheet as { frames: string[] }).frames.map(() => 1.5);
    expect(readCreature('beast', missing, 'tests').errors.join(' ')).toContain('death4');
    const badNumber = goodCreature();
    (badNumber.stats as { health: number }).health = -5;
    expect(readCreature('beast', badNumber, 'tests').errors.join(' ')).toContain('stats.health');
    const badFrame = goodCreature();
    ((badFrame.def as { attacks: { steps: { frame: string }[] }[] }).attacks[0].steps[0].frame as string) = 'attack9';
    expect(readCreature('beast', badFrame, 'tests').errors.join(' ')).toContain('attack9');
    const noAttack = goodCreature();
    (noAttack.def as { attacks: unknown[] }).attacks = [];
    expect(readCreature('beast', noAttack, 'tests').errors.join(' ')).toContain('needs at least one attack');
    // A calm animal needs no attack.
    expect(readCreature('beast', { ...noAttack, temper: 'passive' }, 'tests').errors).toEqual([]);
    const pack = parseCreaturePack(
      { pack: 'tests', creatures: { beast: goodCreature(), broken: { name: 'Broken' }, zombie: goodCreature() } },
      'tests.json',
      new Set(CLASSIC_ENEMY_IDS),
    );
    expect(pack.creatures.map((c) => c.id)).toEqual(['beast']);
    expect(pack.problems.some((p) => p.id === 'broken')).toBe(true);
    expect(pack.problems.some((p) => p.id === 'zombie' && p.message.includes("game's own enemies"))).toBe(true);
    // Not even a pack at all: a problem, no crash.
    expect(parseCreaturePack('nonsense', 'x.json').problems).toHaveLength(1);
  });

  it('lists every creature with its file and group for the asset tracker', () => {
    const rows = creatureEntries({ pack: 'tests', creatures: { beast: goodCreature(), broken: { name: 'Broken' } } }, 'animals-tests.json');
    expect(rows.map((r) => [r.id, r.group, r.file, r.ok])).toEqual([
      ['beast', 'animals', 'animals-tests/beast.png', true],
      ['broken', 'undead', 'animals-tests/', false],
    ]);
  });
});

describe('prop packs', () => {
  it('every prop in src/assets/builtin/props passes the checks, and its picture is the right size', () => {
    const problems: string[] = [];
    for (const file of jsonFiles('props')) {
      let json: unknown;
      try {
        json = JSON.parse(readFileSync(join(ROOT, 'props', file), 'utf8'));
      } catch (err) {
        problems.push(`${file}: not valid JSON (${String(err)})`);
        continue;
      }
      const { props, problems: found } = parsePropPack(json, file);
      for (const p of found) problems.push(`${file}, ${p.id ?? '(pack)'}: ${p.message}`);
      const base = file.replace(/\.json$/, '');
      for (const p of props) {
        const path = [join(ROOT, 'props', base, p.file), join(ROOT, 'props', p.pack, p.file)].find((x) => existsSync(x));
        if (!path) {
          problems.push(`${file}, ${p.id}: its picture ${base}/${p.file} is missing`);
          continue;
        }
        const size = pngSize(path);
        const want = propPictureSize(p);
        if (!size) problems.push(`${file}, ${p.id}: ${p.file} is not a PNG`);
        else if (size.w !== want.w || size.h !== want.h) problems.push(`${file}, ${p.id}: ${p.file} is ${size.w} x ${size.h}, not ${want.w} x ${want.h}`);
      }
    }
    expect(problems).toEqual([]);
  });

  it('the game loads every good prop as a decoration picture', () => {
    for (const p of PROP_LIST) {
      expect(getProp(p.id)).toBe(p);
      const s = getSprite(p.id);
      expect(s?.kind, p.id).toBe('decoration');
      expect(s?.box[2]).toBe(64 * p.tiles);
    }
  });

  it('checks mounts, views, lights and sizes, and lists props for the tracker', () => {
    const good = { name: 'Lamp', group: 'Lights', file: 'lamp.png', views: 5, mount: 'ceiling', light: { color: '#ffcc88', radius: 4, flicker: true } };
    const { props, problems } = parsePropPack(
      { pack: 'tests', props: { lamp: good, bad: { ...good, views: 3, mount: 'roof', light: { color: 'red' } } } },
      'tests.json',
    );
    expect(props.map((p) => [p.id, p.views, p.mount, p.light?.flicker])).toEqual([['lamp', 5, 'ceiling', true]]);
    const said = problems.filter((p) => p.id === 'bad').map((p) => p.message);
    expect(said.some((m) => m.includes('views'))).toBe(true);
    expect(said.some((m) => m.includes('mount'))).toBe(true);
    expect(said.some((m) => m.includes('light.color'))).toBe(true);
    expect(parsePropPack({ props: { deco_crate: good } }, 't.json', new Set(['deco_crate'])).problems[0].message).toContain('built-in');
    expect(propEntries({ props: { lamp: good } }, 'props-tests.json')[0]).toMatchObject({
      id: 'lamp',
      group: 'Lights',
      file: 'props-tests/lamp.png',
      ok: true,
    });
    expect(propPictureSize({ views: 5, tiles: 2 })).toEqual({ w: 640, h: 128 });
  });
});

describe('the browser tests’ own packs (tests/fixtures/packs)', () => {
  const dir = join(__dirname, '..', '..', 'tests', 'fixtures', 'packs');
  it('pass every check, with pictures of the right size', () => {
    const c = parseCreaturePack(JSON.parse(readFileSync(join(dir, 'test-creatures.json'), 'utf8')), 'test-creatures.json', new Set(CLASSIC_ENEMY_IDS));
    const p = parsePropPack(JSON.parse(readFileSync(join(dir, 'test-props.json'), 'utf8')), 'test-props.json', new Set());
    expect([...c.problems, ...p.problems]).toEqual([]);
    expect(c.creatures.map((x) => x.temper).sort()).toEqual([
      'defensive',
      'friendly',
      'hostile',
      'hostile',
      'hostile',
      'hostile',
      'hostile',
      'passive',
      'skittish',
    ]);
    expect(new Set(c.creatures.map((x) => x.moves))).toEqual(new Set(['walk', 'fly', 'swim', 'static']));
    expect(new Set(p.props.map((x) => x.mount))).toEqual(new Set(['stand', 'wall', 'floor', 'ceiling']));
    for (const x of c.creatures) {
      const size = pngSize(join(dir, 'test-creatures', x.sheet.file))!;
      const cell = 64 * x.sheet.tiles;
      expect(size, x.id).toEqual({ w: x.sheet.cols * cell, h: Math.ceil(x.sheet.frames.length / x.sheet.cols) * cell });
    }
    for (const x of p.props) expect(pngSize(join(dir, 'test-props', x.file)), x.id).toEqual(propPictureSize(x));
  });
});

describe('a library prop shown in the editor (3D view, Place Object picture, Properties)', () => {
  // Owner, 2026-12-11: the shuttle craft, submarine, mech walker and the rest of Vehicles showed as a row of small
  // copies: the whole sheet (every view side by side) was drawn as one picture. Only the front view is one prop.
  it('is its front view: the left square of its sheet, one view tall', () => {
    for (const id of ['shuttle_craft', 'submarine', 'mech', 'spaceship', 'hover_car', 'hover_tank', 'alien_craft', 'fighter_jet', 'walker_quad']) {
      const p = getProp(id)!;
      expect(p, id).toBeTruthy();
      const { w, h } = propPictureSize(p);
      expect(propFrontView(id, w, h), id).toEqual([0, 0, 64 * p.tiles, 64 * p.tiles]);
      // Loaded at another scale, still one view.
      expect(propFrontView(id, w / 2, h / 2), id).toEqual([0, 0, 32 * p.tiles, 32 * p.tiles]);
    }
  });
  it('every prop with more than one view is cut to one; a one-view prop and anything not a library prop are left whole', () => {
    for (const p of PROP_LIST) {
      const { w, h } = propPictureSize(p);
      if (p.views > 1) expect(propFrontView(p.id, w, h), p.id).toEqual([0, 0, h, h]);
      else expect(propFrontView(p.id, w, h), p.id).toBeNull();
    }
    expect(propFrontView('deco_barrel', 64, 64)).toBeNull();
    expect(propFrontView('my_own_sprite', 320, 64)).toBeNull();
    expect(propFrontView('mech', 0, 0)).toBeNull();
  });
});
