/**
 * GEN-7: an exported game carries only the built-in pictures it can show.
 * The collector must find every kind of reference, on every map and floor,
 * and keep what the game shows by itself.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_SPRITES, BUILTIN_TEXTURES, WEAPON_FRAMES, enemySheetUrl } from '../assets/builtin';
import { getCreature, getProp } from '../assets/library';
import { LEFT_OUT_URL } from '../assets/leftOut';
import { DEFAULT_TEXTURES, createFloor, createLevel, createProject } from '../project/defaults';
import { newDialogue, newLine } from '../project/dialogue';
import { makeId } from '../project/ids';
import { createPresetRoom, getRoomPreset } from '../project/presets';
import { newEvent } from '../project/story';
import { WEAPON_IDS } from '../project/things';
import type { Cell, Floor, Level, Project, Thing, ThingType } from '../project/types';
import { ENEMY_SHEETS } from '../runtime/enemies';
import { FIGHTER_SHEET_URL } from '../runtime/fighters';
import { placedOnly } from '../runtime/textures';
import { leaveOutPictures, unusedPictures, usedBuiltins } from './builtins';

const thing = (type: string, props: Record<string, string | number | boolean> = {}): Thing => ({
  id: makeId('thg'),
  type: type as ThingType,
  x: 2.5,
  y: 2.5,
  angle: 0,
  props,
});

/** Built-in textures of a category that are not defaults (so finding them proves the cell was read). */
const tex = (category: string, n = 0) =>
  BUILTIN_TEXTURES.filter((t) => t.category === category && !Object.values(DEFAULT_TEXTURES).includes(t.id as never))[n].id;

function paint(f: Floor, i: number, patch: Partial<Cell>): void {
  f.cells = f.cells.slice();
  f.cells[i] = { ...f.cells[i], kind: 'floor', ...patch };
}

/** No weapon from the start (so only what the maps and story give counts). */
function bare(name = 'Test'): Project {
  const p = createProject(name);
  for (const w of WEAPON_IDS) p.settings.weapons[w] = { ...p.settings.weapons[w], start: false };
  return p;
}

const framesOf = (w: string) => Object.values(WEAPON_FRAMES[w]).map((f) => f.url);

describe('usedBuiltins (GEN-7)', () => {
  it('a new project keeps the defaults, the start weapons and the sprites the game shows by itself, nothing else', () => {
    const p = createProject('New');
    const u = usedBuiltins(p);
    expect([...u.textures].sort()).toEqual([...new Set(Object.values(DEFAULT_TEXTURES))].sort());
    expect([...u.weapons].sort()).toEqual(WEAPON_IDS.filter((w) => p.settings.weapons[w].start).sort());
    expect(u.creatures.size).toBe(0);
    expect(u.props.size).toBe(0);
    // New projects have multiplayer on (spec 1 §3.1) and their first map is a Co-op map: other players' pictures go in; no horde map, so no horde enemies.
    expect(u.fighters).toBe(true);
    // Pickups, effects, documents and artifacts: always (drops, effects and story screens show them); placed-only decorations: never.
    for (const s of BUILTIN_SPRITES) expect(u.sprites.has(s.id), s.id).toBe(!placedOnly(s));
  });

  it('with no start weapon, the game gives the knife', () => {
    expect([...usedBuiltins(bare()).weapons]).toEqual(['knife']);
  });

  it('finds every kind of reference on every map and floor, in the story and in the settings', () => {
    const p = bare('Everything');
    const a = p.levels[0];
    const f = a.floors[0];
    // Painted cells: wall, floor, ceiling and a door.
    paint(f, 10, { wall: tex('wall', 1), floor: tex('floor', 1), ceiling: tex('ceiling', 1), door: { key: null, texture: tex('door', 1) } });
    const decoration = BUILTIN_SPRITES.find((s) => placedOnly(s) && s.id.startsWith('deco_'))!.id;
    const effect = BUILTIN_SPRITES.find((s) => placedOnly(s) && s.id.startsWith('emit_'))!.id;
    const prop = 'clay_tablets';
    expect(getProp(prop)).toBeTruthy();
    expect(getCreature('brown_bear')).toBeTruthy();
    expect(getCreature('ppl_scientist')).toBeTruthy();
    f.things = [
      thing('player_start'),
      thing('enemy_zombie'), // a classic enemy
      thing('enemy_brown_bear'), // a library creature
      thing('npc', { art: 'creature:ppl_scientist' }), // a person that looks like a library creature
      thing('npc', { name: 'Guard' }), // a person drawn from the fighters' sheet
      thing('decoration', { art: decoration }), // a built-in decoration
      thing('decoration', { art: prop }), // a library prop
      thing('decoration', { art: effect }),
      thing('weapon_shotgun'), // a weapon pickup
      thing('health'),
      thing('document', { art: 'doc_folder' }),
      thing('artifact', { art: 'artifact_orb' }),
      thing('sign', { text: 'EXIT' }),
    ];
    // A story event that gives a weapon.
    const give = newEvent('Gift', 'start');
    give.actions = [{ do: 'give', item: 'weapon_minigun' }];
    a.story.events = [give];
    // A second map with an upper floor, played only in a campaign.
    const b: Level = createLevel('Upstairs');
    const up = createFloor(b.width, b.height, 16, 'Floor 2');
    paint(up, 20, { wall: tex('wall', 2), floor: tex('floor', 2), ceiling: tex('ceiling', 2) });
    up.things = [thing('enemy_soldier'), thing('weapon_plasma')];
    b.floors = [...b.floors, up];
    // A third map with a room style applied: its paint and its furniture count.
    const c: Level = createLevel('Styled');
    const style = getRoomPreset('office')!;
    c.floors = [createPresetRoom(c.floors[0], { x: 2, y: 2, w: 10, h: 8 }, 'office')];
    p.levels = [a, b, c];
    // A dialogue line that gives a weapon, and a start weapon.
    p.story.dialogues = [newDialogue('Talk', { lines: [newLine({ text: 'Take this.', actions: [{ do: 'give', item: 'weapon_rifle' }] })] })];
    p.settings.weapons.sniper = { ...p.settings.weapons.sniper, start: true };

    const u = usedBuiltins(p);
    for (const t of [tex('wall', 1), tex('floor', 1), tex('ceiling', 1), tex('door', 1), tex('wall', 2), tex('floor', 2), tex('ceiling', 2)])
      expect(u.textures.has(t), t).toBe(true);
    for (const t of [style.wall, style.floor, style.ceiling]) expect(u.textures.has(t), `office ${t}`).toBe(true);
    const styled = c.floors[0].things.flatMap((t) => (typeof t.props.art === 'string' ? [t.props.art] : []));
    expect(styled.length).toBeGreaterThan(0);
    for (const art of styled) expect(u.sprites.has(art) || u.props.has(art), `office furniture ${art}`).toBe(true);
    expect([...u.creatures].sort()).toEqual(['brown_bear', 'ppl_scientist', 'soldier', 'zombie']);
    expect(u.props.has(prop)).toBe(true);
    for (const s of [decoration, effect, 'doc_folder', 'artifact_orb', 'pickup_health']) expect(u.sprites.has(s), s).toBe(true);
    // Weapons: pickups on any map, story and dialogue gifts, start weapons; never one nothing gives.
    expect([...u.weapons].sort()).toEqual(['minigun', 'plasma', 'rifle', 'shotgun', 'sniper']);
    expect(u.fighters).toBe(true);

    // The pictures left out: none the game uses, and the ones it does not.
    const unused = unusedPictures(p);
    const kept = [
      enemySheetUrl(ENEMY_SHEETS.zombie.file),
      enemySheetUrl(ENEMY_SHEETS.soldier.file),
      getCreature('brown_bear')!.url,
      getCreature('ppl_scientist')!.url,
      getProp(prop)!.url,
      FIGHTER_SHEET_URL,
      // Every picture of each weapon the game gives (the player's hands are drawn in them).
      ...['shotgun', 'minigun', 'plasma', 'rifle', 'sniper'].flatMap(framesOf),
      ...[...u.textures, ...u.sprites].map((id) => BUILTIN_TEXTURES.find((t) => t.id === id)?.url ?? BUILTIN_SPRITES.find((s) => s.id === id)!.url),
    ];
    for (const url of kept) expect(unused.has(url), url).toBe(false);
    for (const url of [...framesOf('rocket'), ...framesOf('knife'), enemySheetUrl(ENEMY_SHEETS.boss.file), getCreature('black_bear')!.url])
      expect(unused.has(url), url).toBe(true);
    expect([...unused.values()].some((k) => k.startsWith('texture:'))).toBe(true);
    expect([...unused.values()].some((k) => k.startsWith('prop:'))).toBe(true);
  });

  it('multiplayer: the horde creatures, the boss and the fighters', () => {
    const p = bare('Arena');
    p.settings.multiplayer = {
      ...p.settings.multiplayer,
      enabled: true,
      horde: { ...p.settings.multiplayer.horde, enemies: ['demon', 'brown_bear'], bossEvery: 5 },
    };
    // No Horde map yet: the game shows no Horde, so its creatures stay out (spec 1 §6.1); the Co-op map needs the fighters.
    expect(usedBuiltins(p).creatures.has('demon')).toBe(false);
    expect(usedBuiltins(p).fighters).toBe(true);
    p.levels[0] = { ...p.levels[0], modes: { campaign: true, coop: true, deathmatch: false, team: false, horde: true } };
    const u = usedBuiltins(p);
    for (const c of ['demon', 'brown_bear', 'boss', 'zombie']) expect(u.creatures.has(c), c).toBe(true);
    expect(u.fighters).toBe(true);
    // Off: the horde list (still in the settings) does not count.
    p.settings.multiplayer = { ...p.settings.multiplayer, enabled: false };
    const off = usedBuiltins(p);
    expect(off.creatures.size).toBe(0);
    expect(off.fighters).toBe(false);
  });
});

describe('leaveOutPictures', () => {
  it('swaps only the unused data: URLs, in one pass', () => {
    const a = 'data:image/webp;base64,UklGRgAAAABXRUJQ';
    const b = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==';
    const c = 'data:image/png;base64,iVBORw0KGgoBBBB';
    const html = `<script>const x="${a}",y="${b}",z='${c}';const w="${a}";</script>`;
    const r = leaveOutPictures(
      html,
      new Map([
        [a, 'x'],
        [b, 'y'],
      ]),
    );
    expect(r.html).toBe(`<script>const x="${LEFT_OUT_URL}",y="${LEFT_OUT_URL}",z='${c}';const w="${LEFT_OUT_URL}";</script>`);
    expect(r.removed).toBe(3);
    expect(r.saved).toBe(2 * a.length + b.length - 3 * LEFT_OUT_URL.length);
    expect(leaveOutPictures(html, new Map()).html).toBe(html);
  });
});
