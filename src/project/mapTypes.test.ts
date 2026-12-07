import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { makePlan, mapsInOrder, newEpisode, playTargetFor } from './campaign';
import { createLevel, createProject } from './defaults';
import { ALL_TYPES, MAP_TYPES, PLAYER_CAP, mapTypesOf, mapsByType, normalizeMapTypes, setMapTypes, titleModes, typeFromMarker, typesForNew } from './mapTypes';
import { mapModes, normalizeMultiplayer } from './multiplayer';
import { normalizeProject, serializeProject } from './normalize';
import { buildPackage, readPackage } from './package';
import { addStarterMarkers, markerCount, prepareNewMap } from './starters';
import { buildTemplateLevel } from './templates';
import type { Level, Project } from './types';
import { readZip } from './zip';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/legacy/${name}`, import.meta.url)));
const reopen = (p: Project) => normalizeProject(JSON.parse(serializeProject(p))).project;
const LEGACY = ['old.sfm', 'two.sfm', 'rich.sfm', 'campaign-3-episodes.sfm', 'no-multiplayer-field.sfm'];

describe('map types: data model', () => {
  it('a map can have several types; the others stay as they were', () => {
    let l: Level = createLevel('A');
    expect(mapTypesOf(l)).toEqual({ campaign: true, coop: true, deathmatch: false, team: false, horde: false });
    l = setMapTypes(l, { horde: true, deathmatch: true });
    expect(mapTypesOf(l)).toEqual({ campaign: true, coop: true, deathmatch: true, team: false, horde: true });
    expect(setMapTypes(l, { horde: true })).toBe(l);
    // Every type ticked is still written out (an explicit choice, not a legacy map).
    const all = setMapTypes(l, { team: true });
    expect(all.modes).toEqual(ALL_TYPES);
  });

  it('defaults for new maps of each kind (spec 4.1)', () => {
    expect(typesForNew('map')).toMatchObject({ campaign: true, coop: true, deathmatch: false, team: false, horde: false });
    expect(typesForNew('campaign')).toMatchObject({ campaign: true, coop: true, horde: false });
    expect(typesForNew('coop')).toMatchObject({ campaign: false, coop: true });
    expect(typesForNew('horde')).toEqual({ campaign: false, coop: false, deathmatch: false, team: false, horde: true });
    expect(typesForNew('arena')).toEqual({ campaign: false, coop: false, deathmatch: true, team: true, horde: false });
  });

  it('reads types from files: absent stays legacy (every type), a type not written is on', () => {
    expect(normalizeMapTypes(undefined)).toBeUndefined();
    expect(normalizeMapTypes('x')).toBeUndefined();
    // As the app before map types wrote a map left out of horde.
    expect(normalizeMapTypes({ coop: true, deathmatch: true, team: true, horde: false })).toEqual({ ...ALL_TYPES, horde: false });
    expect(normalizeMapTypes({ campaign: false, coop: false, deathmatch: false, team: false, horde: false })).toEqual({
      campaign: false,
      coop: false,
      deathmatch: false,
      team: false,
      horde: false,
    });
    expect(mapTypesOf({})).toEqual(ALL_TYPES);
  });

  it('mapsByType, player caps and the multiplayer view of a map agree', () => {
    const p = createProject('T');
    const h = prepareNewMap(createLevel('H'), 'horde');
    const a = prepareNewMap(createLevel('A'), 'arena');
    p.levels.push(h, a);
    expect(mapsByType(p, 'campaign').map((l) => l.name)).toEqual(['Map 1']);
    expect(mapsByType(p, 'coop').map((l) => l.name)).toEqual(['Map 1']);
    expect(mapsByType(p, 'horde').map((l) => l.name)).toEqual(['H']);
    expect(mapsByType(p, 'team').map((l) => l.name)).toEqual(['A']);
    expect(mapModes(h)).toEqual({ coop: false, deathmatch: false, team: false, horde: true });
    expect(PLAYER_CAP).toEqual({ coop: 4, deathmatch: 8, team: 8, horde: 8 });
    expect(MAP_TYPES).toEqual(['campaign', 'coop', 'deathmatch', 'team', 'horde']);
  });

  it('new projects have multiplayer on and offer every mode; older settings keep their state', () => {
    const p = createProject('New');
    expect(p.settings.multiplayer.enabled).toBe(true);
    expect(p.settings.multiplayer.modes).toEqual({ coop: true, deathmatch: true, team: true, horde: true });
    expect(normalizeMultiplayer(undefined).enabled).toBe(false);
    expect(normalizeMultiplayer({ enabled: false }).modes).toEqual({ coop: true, deathmatch: true, team: true, horde: true });
    expect(normalizeMultiplayer({ enabled: true, modes: { horde: false } }).modes).toEqual({ coop: true, deathmatch: true, team: true, horde: false });
  });

  it('turning multiplayer off and on keeps every type, marker and setting', () => {
    const p = createProject('Toggle');
    p.levels.push(prepareNewMap(buildTemplateLevel('starter-room', 'H'), 'horde'));
    p.settings.multiplayer = { ...p.settings.multiplayer, horde: { ...p.settings.multiplayer.horde, waves: 7 } };
    const off = reopen({ ...p, settings: { ...p.settings, multiplayer: { ...p.settings.multiplayer, enabled: false } } });
    expect(off.settings.multiplayer.enabled).toBe(false);
    expect(off.settings.multiplayer.horde.waves).toBe(7);
    expect(mapTypesOf(off.levels[1]).horde).toBe(true);
    expect(markerCount(off.levels[1], 'horde_spawn')).toBe(2);
    expect(titleModes(off, 1)).toMatchObject({ campaign: true, horde: false, coop: false });
    const on = reopen({ ...off, settings: { ...off.settings, multiplayer: { ...off.settings.multiplayer, enabled: true } } });
    expect(titleModes(on, 1)).toMatchObject({ campaign: true, horde: true, coop: true, deathmatch: false });
  });

  it('types, card picture and description survive saving and reopening', () => {
    const p = createProject('Save');
    p.assets.push({ id: 'pic_1', name: 'card', kind: 'sprite', mime: 'image/png', size: 10 });
    p.levels[0] = { ...setMapTypes(p.levels[0], { horde: true }), picture: 'pic_1', description: 'A quiet start.' };
    const back = reopen(reopen(p));
    expect(back.levels[0].modes).toEqual({ campaign: true, coop: true, deathmatch: false, team: false, horde: true });
    expect(back.levels[0].picture).toBe('pic_1');
    expect(back.levels[0].description).toBe('A quiet start.');
    // A picture that is not one of the project's pictures is dropped; a broken automatic picture too.
    const bad = normalizeProject({ ...JSON.parse(serializeProject(p)), assets: [] }).project;
    expect(bad.levels[0].picture).toBeUndefined();
    const raw = JSON.parse(serializeProject(p));
    raw.levels[0].shot = 'javascript:alert(1)';
    expect(normalizeProject(raw).project.levels[0].shot).toBeUndefined();
    raw.levels[0].shot = 'data:image/jpeg;base64,AAAA';
    expect(normalizeProject(raw).project.levels[0].shot).toBe('data:image/jpeg;base64,AAAA');
  });
});

describe('map types: campaign order', () => {
  it('"every map in order" plays Campaign maps only; a standalone Horde map plays alone', () => {
    const p = createProject('Order');
    const h = prepareNewMap(createLevel('H'), 'horde');
    const two = createLevel('Map 2');
    p.levels.push(h, two);
    expect(mapsInOrder(p)).toEqual([p.levels[0].id, two.id]);
    expect(makePlan(p, { kind: 'maps' }).episodes[0].levels).toEqual([p.levels[0].id, two.id]);
    expect(playTargetFor(p, h.id)).toEqual({ kind: 'map', id: h.id });
    expect(playTargetFor(p, two.id)).toEqual({ kind: 'maps' });
    // Put in an episode, it plays there whatever its types.
    p.episodes.push(newEpisode('E', [h.id]));
    expect(playTargetFor(p, h.id).kind).toBe('episode');
  });

  it('automatic types: the first Horde entry, Deathmatch start or team start on a standalone map turns that type on, nothing else', () => {
    const p = createProject('Auto');
    const l = p.levels[0];
    expect(typeFromMarker(p, l, 'horde_spawn')).toBe('horde');
    expect(typeFromMarker(p, l, 'start_dm')).toBe('deathmatch');
    // A red or blue team start turns on Team (owner's request); a Co-op start changes nothing.
    expect(typeFromMarker(p, l, 'start_red')).toBe('team');
    expect(typeFromMarker(p, l, 'start_blue')).toBe('team');
    expect(typeFromMarker(p, l, 'start_coop')).toBeNull();
    expect(typeFromMarker(p, setMapTypes(l, { horde: true }), 'horde_spawn')).toBeNull();
    // In an episode, or an older map (every type already): no change.
    p.episodes.push(newEpisode('E', [l.id]));
    expect(typeFromMarker(p, l, 'horde_spawn')).toBeNull();
    expect(typeFromMarker({ episodes: [] }, { ...l, modes: undefined }, 'horde_spawn')).toBeNull();
  });
});

describe('map types: starter markers', () => {
  it('a new Horde map gets a player start and two Horde entries; again adds nothing', () => {
    const l = prepareNewMap(buildTemplateLevel('starter-room', 'H'), 'horde');
    expect(markerCount(l, 'player_start')).toBe(1);
    expect(markerCount(l, 'horde_spawn')).toBe(2);
    const again = addStarterMarkers(l, 'horde');
    expect(again.added).toEqual({});
    expect(again.level).toBe(l);
  });

  it('a new Arena map gets four Deathmatch starts and two per team (red on one side, blue on the other), on separate free cells', () => {
    const l = prepareNewMap(buildTemplateLevel('starter-room', 'A'), 'arena');
    const of = (type: string) => l.floors.flatMap((f) => f.things.filter((t) => t.type === type));
    expect(of('start_dm').length).toBe(4);
    expect(of('start_red').length).toBe(2);
    expect(of('start_blue').length).toBe(2);
    // The room is wider than tall: red on the left half, blue on the right.
    expect(Math.max(...of('start_red').map((t) => t.x))).toBeLessThan(Math.min(...of('start_blue').map((t) => t.x)));
    // Each faces the middle of the room (red east, blue west).
    expect(of('start_red').every((t) => t.angle === 0)).toBe(true);
    expect(of('start_blue').every((t) => t.angle === 180)).toBe(true);
    // Run again: nothing added.
    expect(addStarterMarkers(l, 'arena').level).toBe(l);
    const cells = new Set(l.floors.flatMap((f) => f.things.map((t) => `${Math.floor(t.x)},${Math.floor(t.y)}`)));
    expect(cells.size).toBe(l.floors.flatMap((f) => f.things).length);
    expect(mapTypesOf(l)).toEqual({ campaign: false, coop: false, deathmatch: true, team: true, horde: false });
  });

  it('a new Campaign map on an empty template gets a player start once there is floor', () => {
    const l = prepareNewMap(buildTemplateLevel('starter-room', 'C'), 'campaign');
    expect(markerCount(l, 'player_start')).toBe(1);
    expect(mapTypesOf(l)).toMatchObject({ campaign: true, coop: true, horde: false });
  });
});

describe('map types: real older projects (tests/fixtures/legacy)', () => {
  it.each(LEGACY)('%s opens with every map, object, setting and episode as before, and reopens the same', async (name) => {
    const bytes = fixture(name);
    const { project, files } = await readPackage(bytes);
    const raw = JSON.parse(new TextDecoder().decode((await readZip(bytes)).get('project.json')!));
    // Maps, objects, episodes, campaigns and settings kept.
    expect(project.levels.map((l) => l.id)).toEqual(raw.levels.map((l: { id: string }) => l.id));
    // Every readable object (old.sfm has one deliberately broken one, which the normalizer has always dropped with a repair note).
    type RawThing = { x?: unknown; y?: unknown };
    const ok = (t: RawThing) => typeof t.x === 'number' && typeof t.y === 'number';
    const things = (r: { floors?: { things?: RawThing[] }[]; things?: RawThing[] }) =>
      r.floors ? r.floors.reduce((n, f) => n + (f.things ?? []).filter(ok).length, 0) : (r.things ?? []).filter(ok).length;
    project.levels.forEach((l, i) => expect(l.floors.reduce((n, f) => n + f.things.length, 0)).toBe(things(raw.levels[i])));
    expect(project.episodes.map((e) => [e.id, e.levels])).toEqual((raw.episodes ?? []).map((e: { id: string; levels: string[] }) => [e.id, e.levels]));
    expect(project.campaigns.map((c) => [c.id, c.episodes])).toEqual((raw.campaigns ?? []).map((c: { id: string; episodes: string[] }) => [c.id, c.episodes]));
    expect(project.settings.title).toBe(raw.settings.title);
    expect(project.settings.startLevelId).toBe(raw.settings.startLevelId);
    expect(project.assets.length).toBe((raw.assets ?? []).length);
    // Multiplayer keeps its state (off in all of these); every mode still offered once it is turned on.
    expect(project.settings.multiplayer.enabled).toBe(raw.settings.multiplayer?.enabled === true);
    expect(project.settings.multiplayer.modes).toEqual({ coop: true, deathmatch: true, team: true, horde: true });
    // Every map is every type, as it played before: in "every map in order" and in every multiplayer menu.
    for (const l of project.levels) {
      expect(l.modes).toBeUndefined();
      expect(mapTypesOf(l)).toEqual(ALL_TYPES);
    }
    expect(makePlan(project, { kind: 'maps' }).episodes[0].levels.length).toBe(project.levels.length);
    // Saving and reopening (twice) changes nothing: the migration is repeatable and adds nothing.
    const again = await readPackage(await buildPackage(project, files));
    const twice = await readPackage(await buildPackage(again.project, again.files));
    const strip = (p: Project) => ({ ...p, updatedAt: 0 });
    expect(strip(twice.project)).toEqual(strip(again.project));
    expect(strip(again.project)).toEqual(strip(project));
  });

  it('a project saved before map types with multiplayer on and a map left out of horde keeps both', () => {
    const p = createProject('Old MP');
    const raw = JSON.parse(serializeProject(p));
    raw.settings.multiplayer = { enabled: true, bots: { count: 2, skill: 'hard' } };
    raw.levels[0].modes = { coop: true, deathmatch: true, team: true, horde: false };
    const { project } = normalizeProject(raw);
    expect(project.settings.multiplayer.enabled).toBe(true);
    expect(project.settings.multiplayer.bots).toEqual({ count: 2, skill: 'hard' });
    expect(mapTypesOf(project.levels[0])).toEqual({ campaign: true, coop: true, deathmatch: true, team: true, horde: false });
    expect(titleModes(project, 1)).toEqual({ campaign: true, coop: true, deathmatch: true, team: true, horde: false });
    expect(reopen(project).levels[0].modes).toEqual(project.levels[0].modes);
  });
});
