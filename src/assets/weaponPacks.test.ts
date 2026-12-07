/** The weapon library: every pack loads with no problems, every picture is there, every base is real. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CLASSIC_WEAPON_IDS,
  LEFT_OUT_WEAPONS,
  PACK_AMMO,
  PACK_WEAPON_LIST,
  WEAPON_PACK_PROBLEMS,
  findPackWeapons,
  getPackWeapon,
  parseWeaponPack,
} from './weaponPacks';

const DIR = join(__dirname, 'builtin', 'weapons', 'packs');
const packFiles = readdirSync(DIR).filter((f) => f.endsWith('.json'));
const read = (f: string) =>
  JSON.parse(readFileSync(join(DIR, f), 'utf8')) as { pack?: string; weapons?: Record<string, Record<string, unknown>>; ammo?: Record<string, unknown> };

/** A weapon that passes every check, to change one thing at a time. */
function goodWeapon(): Record<string, unknown> {
  const frame = (file: string) => ({ file, x: 200, y: 200, w: 100, h: 100, muzzle: [320, 200] });
  return {
    name: 'Test gun',
    base: 'pistol',
    group: 'Pistols',
    packs: ['urban'],
    tags: ['test'],
    stats: { damage: 10, shotsPerSecond: 3, magazine: 8, reload: 1, range: 30 },
    frames: { idle: frame('t_idle.png'), fire1: frame('t_fire1.png') },
    anim: [['fire1', 0.06]],
    pickup: 't',
    sound: { preset: 'pistol', pitch: 1.1 },
  };
}
const files = new Set(['t_idle.png', 't_fire1.png', 't.png']);
const url = (f: string) => (files.has(f) ? `data:${f}` : '');

describe('the weapon packs', () => {
  it('every pack weapon loads, with no problems', () => {
    expect(WEAPON_PACK_PROBLEMS).toEqual([]);
    expect(LEFT_OUT_WEAPONS.size).toBe(0);
    const inFiles = packFiles.reduce((n, f) => n + Object.keys(read(f).weapons ?? {}).length, 0);
    expect(PACK_WEAPON_LIST.length).toBe(inFiles);
    expect(PACK_WEAPON_LIST.length).toBeGreaterThan(150);
    expect(PACK_AMMO.size).toBe(packFiles.reduce((n, f) => n + Object.keys(read(f).ammo ?? {}).length, 0));
    // The block and inspect pictures are not loaded (the game has no block or inspect).
    expect(PACK_WEAPON_LIST.flatMap((w) => Object.keys(w.frames)).filter((f) => /^(block|inspect)/.test(f))).toEqual([]);
  });

  it('every picture a pack names is in its folder; every base is one of the game’s own weapons', () => {
    for (const f of packFiles) {
      const j = read(f);
      const folder = join(DIR, f.replace(/\.json$/, ''));
      for (const [id, w] of Object.entries(j.weapons ?? {})) {
        expect(CLASSIC_WEAPON_IDS, `${f} ${id} base`).toContain(w.base);
        expect(CLASSIC_WEAPON_IDS, `${f} ${id} id`).not.toContain(id);
        for (const [name, fr] of Object.entries(w.frames as Record<string, { file: string }>))
          expect(existsSync(join(folder, fr.file)), `${f} ${id} ${name}`).toBe(true);
        expect(existsSync(join(folder, `${w.pickup as string}.png`)), `${f} ${id} pickup`).toBe(true);
        const pr = w.projectile as { flying: string | string[]; rest?: string; stuck?: string } | undefined;
        if (pr)
          for (const file of [pr.flying, pr.rest, pr.stuck].flat().filter(Boolean) as string[])
            expect(existsSync(join(folder, file)), `${f} ${id} ${file}`).toBe(true);
      }
      for (const [id, a] of Object.entries(j.ammo ?? {})) expect(existsSync(join(folder, (a as { file: string }).file)), `${f} ${id}`).toBe(true);
    }
  });

  it('each weapon gets its kind from its base and pack', () => {
    const kinds = new Set(PACK_WEAPON_LIST.map((w) => w.kind));
    for (const k of ['firearm', 'shotgun', 'launcher', 'energy', 'magic', 'melee', 'bow', 'thrown'] as const) expect(kinds, k).toContain(k);
    expect(getPackWeapon('compact_pistol')?.kind).toBe('firearm');
    expect(getPackWeapon('tactical_shotgun')?.kind).toBe('shotgun');
    expect(getPackWeapon('survival_knife')).toMatchObject({ kind: 'melee', profile: 'knife', hits: { light: ['light2'], heavy: ['heavy3'] } });
    expect(getPackWeapon('throwing_star')).toMatchObject({ kind: 'thrown', ammo: 'stars' });
    expect(getPackWeapon('throwing_star')!.projectile!.flying).toHaveLength(2);
    expect(getPackWeapon('militarybow')?.kind).toBe('bow');
    expect(getPackWeapon('magic_staff')?.kind).toBe('magic');
    expect(getPackWeapon('experimental_rifle')?.kind).toBe('energy');
    expect(getPackWeapon('rotary_cannon')?.stats.spinUp).toBe(0.7);
    expect(getPackWeapon('burst_rifle')?.stats.burst).toBe(3);
    expect(getPackWeapon('slug_shotgun')?.stats.pellets).toBe(1);
    expect(getPackWeapon('precision_rifle')?.stats.scope).toBe(5);
  });

  it('search, group, theme and tag filters', () => {
    expect(findPackWeapons({ search: 'revolver' }).every((w) => /revolver/i.test([w.name, w.group, ...w.tags, w.notes].join(' ')))).toBe(true);
    expect(findPackWeapons({ group: 'Swords' }).length).toBeGreaterThan(5);
    expect(findPackWeapons({ pack: 'western' }).every((w) => w.packs.includes('western'))).toBe(true);
    expect(findPackWeapons({ tags: ['scope'] }).every((w) => w.tags.includes('scope'))).toBe(true);
    expect(findPackWeapons({ kind: 'thrown' }).length).toBe(11);
  });

  it('a weapon with a bad base, a missing picture or a bad animation is left out with a clear message', () => {
    const pack = (w: Record<string, unknown>) => parseWeaponPack({ pack: 'test', weapons: { tester: w } }, 'test', url);
    expect(pack(goodWeapon()).weapons.map((w) => w.id)).toEqual(['tester']);
    const badBase = pack({ ...goodWeapon(), base: 'laser' });
    expect(badBase.weapons).toEqual([]);
    expect(badBase.leftOut[0].message).toMatch(/base "laser" is not one of the game’s own weapons/);
    const missing = pack({
      ...goodWeapon(),
      frames: { ...(goodWeapon().frames as object), fire2: { file: 'gone.png', x: 0, y: 0, w: 1, h: 1, muzzle: [0, 0] } },
    });
    expect(missing.leftOut[0].message).toMatch(/"fire2" \(gone\.png\) is not in the pack’s folder/);
    expect(pack({ ...goodWeapon(), anim: [['fire9', 0.1]] }).leftOut[0].message).toMatch(/shows "fire9"/);
    expect(pack({ ...goodWeapon(), stats: { damage: 1 } }).leftOut[0].message).toMatch(/no shotsPerSecond, magazine, reload, range/);
    expect(parseWeaponPack({ weapons: { pistol: goodWeapon() } }, 'test', url).leftOut[0].message).toMatch(/game’s own weapons/);
  });
});
