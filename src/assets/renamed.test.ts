/**
 * Built-in assets given new ids (src/assets/renamed.ts): an old project that uses every old id
 * opens with the new ids, with nothing left out and no problems, and lookups by an old id still work.
 */
import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from '../project/templates';
import { normalizeProject, parseProjectJson, serializeProject } from '../project/normalize';
import { validateLevel } from '../project/validate';
import { startWeapons } from '../project/rules';
import { isThingType } from '../project/things';
import type { Project } from '../project/types';
import { CREATURE_LIST, getCreature } from './library';
import { PACK_WEAPON_LIST, getPackWeapon, parseWeaponPack } from './weaponPacks';
import { RENAMED_CREATURES, RENAMED_SOUNDS, RENAMED_VOICES, RENAMED_WEAPONS, renameCarry, renameOldIds, thingTypeId } from './renamed';
import { VOICE_KINDS, VOICE_PRESETS, isVoicePreset, playVoiceWith, voiceVariants } from '../runtime/voices';
import { WEAPON_SOUNDS, isWeaponSound, playWeapon, seeded, weaponClass } from '../runtime/sound';
import { fingerprint, renderOneShot } from '../runtime/sound-offline';

const OLD_THINGS = [
  'enemy_undead_shambler',
  'enemy_undead_revenant',
  'enemy_demon_imp',
  'enemy_demon_bomb_imp',
  'enemy_demon_imp_swarm',
  'weapon_gravity_gun',
] as const;
const NEW_THINGS = [
  'enemy_undead_lost_clerk',
  'enemy_undead_rustbound_knight',
  'enemy_demon_cinderling',
  'enemy_demon_bomb_cinderling',
  'enemy_demon_cinder_swarm',
  'weapon_implosion_projector',
];

/** Open floor cells on the first map's ground floor, away from what is already there. */
function openCells(p: Project, n: number): { x: number; y: number }[] {
  const l = p.levels[0];
  const f = l.floors[0];
  const taken = new Set(f.things.map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`));
  const out: { x: number; y: number }[] = [];
  for (let y = 1; y < l.height - 1 && out.length < n; y++)
    for (let x = 1; x < l.width - 1 && out.length < n; x++) {
      const c = f.cells[y * l.width + x];
      if (c.kind === 'floor' && !c.door && !c.window && !c.water && !c.lift && !taken.has(`${x},${y}`)) out.push({ x, y });
    }
  return out;
}

/**
 * A project saved before the renames, as its file holds it: every old id on a map, in the Game
 * settings (a start weapon, changed creature numbers), in the horde, and objects the story names.
 */
function oldProject(types: readonly string[], weapon: string, creature: string, knight: string, horde: string[]): Record<string, unknown> {
  const p = createProjectFromTemplate('Old names', 'two-rooms');
  const spots = openCells(p, types.length);
  const raw = JSON.parse(serializeProject(p));
  const floor = raw.levels[0].floors[0];
  types.forEach((type, i) =>
    floor.things.push({ id: `old${i}`, type, x: spots[i].x + 0.5, y: spots[i].y + 0.5, angle: 90, props: i === 1 ? { ambush: true } : {} }),
  );
  raw.settings.weapons[weapon] = { damage: 50, shotsPerSecond: 1.4, magazine: 20, reload: 2.2, range: 40, start: true };
  raw.settings.enemies[creature] = { health: 77, damage: 10, speed: 3.6, aggression: 85, sight: 18 };
  raw.settings.enemies[knight] = { health: 999, damage: 24, speed: 2.3, aggression: 85, sight: 18 };
  raw.settings.multiplayer = { ...raw.settings.multiplayer, horde: { ...raw.settings.multiplayer.horde, enemies: horde } };
  const story = raw.levels[0].story;
  story.objectives = [{ id: 'obj1', text: 'Put the clerk down', goal: 'kill', thing: 'old0', flag: null, event: null, optional: false, marker: true }];
  story.events = [
    { id: 'ev1', name: 'The knight falls', trigger: { kind: 'kill', thing: 'old1' }, actions: [{ do: 'message', text: 'It falls.' }], once: true },
  ];
  return raw;
}

const render = (play: (ctx: BaseAudioContext, d: AudioNode) => void) => {
  const r = renderOneShot(play, 16000, 2, 4);
  return fingerprint(r.left, r.right, r.sampleRate);
};

describe('renamed built-in assets', () => {
  it('every new id is in the library, and no old id is', () => {
    for (const [old, now] of Object.entries(RENAMED_CREATURES)) {
      expect(
        CREATURE_LIST.some((c) => c.id === now),
        now,
      ).toBe(true);
      expect(
        CREATURE_LIST.some((c) => c.id === old),
        old,
      ).toBe(false);
      expect(getCreature(old)?.id, old).toBe(now);
    }
    for (const [old, now] of Object.entries(RENAMED_WEAPONS)) {
      expect(
        PACK_WEAPON_LIST.some((w) => w.id === now),
        now,
      ).toBe(true);
      expect(
        PACK_WEAPON_LIST.some((w) => w.id === old),
        old,
      ).toBe(false);
      expect(getPackWeapon(old)?.id, old).toBe(now);
    }
    for (const [old, now] of Object.entries(RENAMED_VOICES)) {
      expect(
        VOICE_PRESETS.some((v) => v.id === now),
        now,
      ).toBe(true);
      expect(
        VOICE_PRESETS.some((v) => v.id === old),
        old,
      ).toBe(false);
    }
    for (const [old, now] of Object.entries(RENAMED_SOUNDS)) {
      expect(
        WEAPON_SOUNDS.some((s) => s.id === now),
        now,
      ).toBe(true);
      expect(
        WEAPON_SOUNDS.some((s) => s.id === old),
        old,
      ).toBe(false);
    }
    expect(getCreature('demon_cinderling')?.name).toBe('Cinderling');
    expect(getCreature('undead_lost_clerk')?.name).toBe('Lost clerk');
    expect(getCreature('undead_rustbound_knight')?.name).toBe('Rustbound knight');
    expect(getPackWeapon('implosion_projector')?.name).toBe('Implosion projector');
    expect(VOICE_PRESETS.find((v) => v.id === 'cinderling')?.name).toBe('Cinderling');
    expect(WEAPON_SOUNDS.find((s) => s.id === 'implosion')?.name).toBe('Implosion');
    // No built-in creature still asks for the old voice.
    expect(CREATURE_LIST.filter((c) => c.voice.preset in RENAMED_VOICES).map((c) => c.id)).toEqual([]);
  });

  it('opens an old project with the new ids, nothing left out and no problems', () => {
    const horde = ['zombie', 'demon_imp', 'undead_shambler'];
    const raw = oldProject(OLD_THINGS, 'gravity_gun', 'demon_imp', 'undead_revenant', horde);
    const before = JSON.stringify(raw);
    const { project, repairs } = normalizeProject(raw);
    expect(JSON.stringify(raw), 'the file data itself is not changed').toBe(before);
    expect(repairs).toEqual([]);

    const things = project.levels[0].floors[0].things.filter((t) => t.id.startsWith('old'));
    expect(things.map((t) => t.type)).toEqual(NEW_THINGS);
    expect(things[1].props).toEqual({ ambush: true });
    for (const t of things) expect(isThingType(t.type), t.type).toBe(true);

    const s = project.settings;
    expect(s.weapons.implosion_projector).toMatchObject({ damage: 50, start: true });
    expect(s.weapons.gravity_gun).toBeUndefined();
    expect(startWeapons(s)).toContain('implosion_projector');
    expect(s.enemies.demon_cinderling).toMatchObject({ health: 77 });
    expect(s.enemies.undead_rustbound_knight).toMatchObject({ health: 999 });
    expect(s.enemies.demon_imp).toBeUndefined();
    expect(s.enemies.undead_revenant).toBeUndefined();
    expect(s.multiplayer.horde.enemies).toEqual(['zombie', 'demon_cinderling', 'undead_lost_clerk']);

    // The story still points at the same objects.
    const story = project.levels[0].story;
    expect(story.objectives?.map((o) => o.thing)).toEqual(['old0']);
    expect(story.events.map((e) => e.trigger.thing)).toEqual(['old1']);

    // The map checks find exactly what they find on the same map made with the new ids.
    const made = normalizeProject(
      oldProject(NEW_THINGS, 'implosion_projector', 'demon_cinderling', 'undead_rustbound_knight', ['zombie', 'demon_cinderling', 'undead_lost_clerk']),
    );
    expect(made.repairs).toEqual([]);
    const check = (p: Project) => validateLevel(p.levels[0], () => true, p.story).map((x) => `${x.severity} ${x.id}: ${x.message}`);
    expect(check(project)).toEqual(check(made.project));
    expect(check(project).filter((m) => /left out|not an object|unknown/i.test(m))).toEqual([]);
    expect({ ...project.settings, startLevelId: '' }).toEqual({ ...made.project.settings, startLevelId: '' });

    // Saved again, it opens the same (and names no old id).
    const again = parseProjectJson(serializeProject(project));
    expect(again.repairs).toEqual([]);
    expect(again.project).toEqual(project);
    expect(serializeProject(project)).not.toMatch(/shambler|revenant|demon_imp|bomb_imp|gravity_gun/);
  });

  it('opens the oldest saves (things on the map itself) too', () => {
    const p = createProjectFromTemplate('Oldest', 'two-rooms');
    const spot = openCells(p, 1)[0];
    const raw = JSON.parse(JSON.stringify(p));
    raw.version = 1;
    raw.levels = raw.levels.map((l: { floors: { cells: unknown[]; things: unknown[] }[] }) => {
      const { floors, ...rest } = l;
      return {
        ...rest,
        cells: floors[0].cells,
        things: [...floors[0].things, { id: 'imp1', type: 'enemy_demon_imp', x: spot.x + 0.5, y: spot.y + 0.5, angle: 0 }],
      };
    });
    const { project, repairs } = normalizeProject(raw);
    expect(repairs).toEqual([]);
    expect(project.levels[0].floors[0].things.find((t) => t.id === 'imp1')?.type).toBe('enemy_demon_cinderling');
  });

  it('leaves data with no old ids as it is', () => {
    const raw = JSON.parse(serializeProject(createProjectFromTemplate('New', 'two-rooms')));
    expect(renameOldIds(raw)).toBe(raw);
    expect(renameOldIds(null)).toBe(null);
    expect(thingTypeId('enemy_zombie')).toBe('enemy_zombie');
    expect(thingTypeId('weapon_pistol')).toBe('weapon_pistol');
    // Words that happen to be old ids are only changed where they name an id.
    expect(thingTypeId('imp')).toBe('imp');
    expect(thingTypeId('enemy_constructor')).toBe('enemy_constructor');
  });

  it('keeps a Continue save that carries an old weapon', () => {
    const carry = {
      health: 80,
      armor: 0,
      owned: ['knife', 'gravity_gun'],
      mags: { gravity_gun: 12, pistol: 3 },
      reserve: { cells: 40 },
      weapon: 'gravity_gun',
    };
    expect(renameCarry(carry)).toEqual({
      ...carry,
      owned: ['knife', 'implosion_projector'],
      mags: { implosion_projector: 12, pistol: 3 },
      weapon: 'implosion_projector',
    });
    const fresh = { ...carry, owned: ['knife'], mags: {}, weapon: 'knife' };
    expect(renameCarry(fresh)).toBe(fresh);
  });

  it('a creature with the old voice preset "imp" sounds as the cinderling', () => {
    expect(isVoicePreset('imp')).toBe(true);
    for (const kind of VOICE_KINDS) expect(voiceVariants('imp', kind), kind).toBe(voiceVariants('cinderling', kind));
    const play = (preset: string) => render((ctx, d) => playVoiceWith(ctx, d, preset, 'alert', { rng: seeded(7), variant: 0 }));
    expect(play('imp')).toEqual(play('cinderling'));
    expect(play('imp')).not.toEqual(play('demon'));
  });

  it('a weapon with the old sound preset "gravity" uses the implosion sound', () => {
    const frame = (file: string) => ({ file, x: 200, y: 200, w: 100, h: 100, muzzle: [320, 200] });
    const weapon = {
      name: 'Old pull gun',
      base: 'plasma',
      group: 'Odd and experimental',
      stats: { damage: 30, shotsPerSecond: 1.4, magazine: 20, reload: 2.2, range: 40 },
      frames: { idle: frame('t_idle.png'), fire1: frame('t_fire1.png') },
      anim: [['fire1', 0.06]],
      pickup: 't',
      sound: { preset: 'gravity', pitch: 0.8 },
    };
    const files = new Set(['t_idle.png', 't_fire1.png', 't.png']);
    const { weapons, problems } = parseWeaponPack({ pack: 'test', weapons: { old_pull_gun: weapon } }, 'test', (f) => (files.has(f) ? `data:${f}` : ''));
    expect(problems).toEqual([]);
    expect(weapons[0].sound).toEqual({ preset: 'implosion', pitch: 0.8 });
    expect(isWeaponSound('gravity')).toBe(true);
    expect(weaponClass('gravity')).toBe(weaponClass('implosion'));
    const shot = (preset: string) => render((ctx, d) => void playWeapon(ctx, d, preset, { rng: seeded(3) }));
    expect(shot('gravity')).toEqual(shot('implosion'));
    expect(shot('gravity')).not.toEqual(shot('pistol'));
  });
});
