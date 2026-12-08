import { describe, expect, it } from 'vitest';
import { createProject } from '../defaults';
import { createProjectFromTemplate } from '../templates';
import { parseProjectJson, serializeProject } from '../normalize';
import { mapTypesOf, titleModes } from '../mapTypes';
import { makePlan } from '../campaign';
import { included } from '../release';
import { addCoopStarts, coopStartCount } from './coop';
import { planCampaign } from '../campaigngen/bible';
import { placeKindById } from '../generator/places';
import { campaignSettingsFor, generatePack, generatePackAsync, packMaps, planStandalone, startPackBuild } from './generate';
import { DEFAULT_PACK_OPTIONS, normalizePackOptions, normalizePacks } from './save';
import { checkPack, packMissing } from './validate';
import { isPackExport, playChecksRun, stuckMaps, stuckMessage } from '../../editor/exportPlayable';
import type { PackOptions } from './types';

const SMALL: Partial<PackOptions> = {
  title: 'Dead Harbour',
  description: 'A test pack.',
  seed: 'PACK-T1',
  theme: 'zombie',
  themeMode: 'matching',
  campaign: { ...DEFAULT_PACK_OPTIONS.campaign, count: 2, story: true, coop: true },
  horde: 1,
  deathmatch: 1,
  team: 1,
  music: true,
};

describe('pack options', () => {
  it('fills in and clamps everything', () => {
    const o = normalizePackOptions({
      horde: 40,
      deathmatch: -3,
      team: 2.6,
      campaign: { count: 0, layout: 'odd' },
      themeMode: 'nope',
      size: 'giant',
      hordeWaves: 500,
    });
    expect(o.horde).toBe(10);
    expect(o.deathmatch).toBe(0);
    expect(o.team).toBe(3);
    expect(o.campaign.count).toBe(1);
    expect(o.campaign.layout).toBe('straightforward');
    expect(o.themeMode).toBe('one');
    expect(o.size).toBe('small');
    expect(o.hordeWaves).toBe(99);
    expect(normalizePackOptions(undefined)).toEqual(DEFAULT_PACK_OPTIONS);
  });

  it('plans the arenas in the campaign world, the same every time', () => {
    const o = normalizePackOptions({ ...SMALL, horde: 2, deathmatch: 2, team: 2, themeMode: 'random' });
    const a = planStandalone(o, null);
    expect(a.map((p) => p.mode)).toEqual(['horde', 'horde', 'deathmatch', 'deathmatch', 'team', 'team']);
    expect(planStandalone(o, null)).toEqual(a);
    expect(new Set(a.map((p) => p.code)).size).toBe(6);
  });
});

describe('generate a game pack', () => {
  const p0 = createProjectFromTemplate('Pack', 'empty');
  const r = generatePack(p0, SMALL);
  const p = r.project;
  const pack = r.pack;

  it('makes a campaign, horde, deathmatch and team maps, all checked', () => {
    expect(pack.validation.problems).toEqual([]);
    expect(pack.validation.ok).toBe(true);
    expect(pack.validation.summary).toBe('2 campaign maps, 1 horde map, 2 arena maps (1 deathmatch, 1 team), all checked and finishable.');
    expect(pack.campaign?.levels).toHaveLength(2);
    expect(pack.horde).toHaveLength(1);
    expect(pack.deathmatch).toHaveLength(1);
    expect(pack.team).toHaveLength(1);
    expect(p.packs).toHaveLength(1);
    expect(
      p.levels.some((l) => l.name === 'Map 1'),
      'the blank Map 1 made way',
    ).toBe(false);
    expect(p.levels).toHaveLength(5);
  });

  it('gives every map the right types: standalone maps in no episode', () => {
    const byId = new Map(p.levels.map((l) => [l.id, l]));
    for (const id of pack.campaign!.levels) expect(mapTypesOf(byId.get(id)!)).toMatchObject({ campaign: true, coop: true, horde: false });
    expect(mapTypesOf(byId.get(pack.horde[0].levelId)!)).toMatchObject({ horde: true, campaign: false, deathmatch: false });
    expect(mapTypesOf(byId.get(pack.deathmatch[0].levelId)!)).toMatchObject({ deathmatch: true, campaign: false, horde: false });
    expect(mapTypesOf(byId.get(pack.team[0].levelId)!)).toMatchObject({ team: true, campaign: false, horde: false });
    const inEpisodes = new Set(p.episodes.flatMap((e) => e.levels));
    for (const m of [...pack.horde, ...pack.deathmatch, ...pack.team]) expect(inEpisodes.has(m.levelId)).toBe(false);
  });

  it('turns on the title-screen modes, names the game and plays the campaign', () => {
    expect(p.settings.multiplayer.enabled).toBe(true);
    expect(titleModes(p, 2)).toEqual({ campaign: true, coop: true, deathmatch: true, team: true, horde: true });
    expect(p.settings.title).toBe('Dead Harbour');
    expect(p.settings.titleMusic, 'the title screen plays the first map tune').toBe(pack.music[pack.campaign!.levels[0]]);
    expect(p.settings.export.play).toBe(`campaign:${pack.campaign!.campaignId}`);
    expect(p.settings.startLevelId).toBe(pack.campaign!.levels[0]);
    const c = p.campaigns.find((x) => x.id === pack.campaign!.campaignId)!;
    expect(c.name).toBe('Dead Harbour');
    expect(makePlan(p, { kind: 'campaign', id: c.id }).episodes.flatMap((e) => e.levels)).toEqual(pack.campaign!.levels);
  });

  it('reuses campaign places for the arenas, with music on every map', () => {
    const places = new Set(p.campaignPlans![0].bible.world.places.map((x) => x.name));
    for (const m of [...pack.horde, ...pack.deathmatch, ...pack.team]) {
      expect(places.has(m.place), m.place).toBe(true);
      expect(p.levels.find((l) => l.id === m.levelId)!.name.startsWith(`${m.place}: `)).toBe(true);
    }
    for (const id of packMaps(pack).map((x) => x.levelId)) {
      const music = pack.music[id];
      expect(music).toBeTruthy();
      expect(p.assets.some((a) => a.id === music)).toBe(true);
    }
  });

  it('puts co-op starts on every campaign map, in reach', () => {
    for (const id of pack.campaign!.levels) expect(coopStartCount(p.levels.find((l) => l.id === id)!)).toBeGreaterThanOrEqual(1);
  });

  it('makes export presets: the full game holds every map, the demo fewer', () => {
    const presets = (p.settings.export.presets ?? []).filter((x) => pack.export.presets.includes(x.id));
    expect(presets.map((x) => x.name)).toEqual(['Dead Harbour: full game', 'Dead Harbour: demo']);
    const full = included(p, presets[0]);
    for (const x of packMaps(pack)) expect(full.levels.has(x.levelId)).toBe(true);
    const demo = included(p, presets[1]);
    expect(demo.levels.size).toBeLessThanOrEqual(full.levels.size);
    expect(demo.levels.has(pack.horde[0].levelId)).toBe(true);
  });

  it('survives save, close and reopen exactly', () => {
    const back = parseProjectJson(serializeProject(p)).project;
    expect(back.packs).toEqual(p.packs);
    // Byte for byte too (the browser test compares the saved text).
    expect(JSON.stringify(back.packs)).toBe(JSON.stringify(p.packs));
    expect(checkPack(back, back.packs![0]).ok).toBe(true);
  });

  it('is the same pack from the same options and seed', () => {
    const again = generatePack(createProjectFromTemplate('Pack', 'empty'), SMALL);
    const names = (x: typeof p) => x.levels.map((l) => l.name);
    expect(names(again.project)).toEqual(names(p));
    expect([...again.pack.horde, ...again.pack.deathmatch, ...again.pack.team].map((m) => [m.code, m.theme, m.place])).toEqual(
      [...pack.horde, ...pack.deathmatch, ...pack.team].map((m) => [m.code, m.theme, m.place]),
    );
  });

  it('catches a broken map', () => {
    const id = pack.campaign!.levels[1];
    const broken = {
      ...p,
      levels: p.levels.map((l) => (l.id === id ? { ...l, floors: l.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'exit') })) } : l)),
    };
    const c = checkPack(broken, pack);
    expect(c.ok).toBe(false);
    expect(c.problems.some((x) => x.includes('It has no exit.'))).toBe(true);
    expect(c.summary).toMatch(/problems? to fix/);
  });

  it('remembers maps that were deleted and says so, also after reopening (DQA-18, DQA-21)', () => {
    const gone = new Set([pack.horde[0].levelId, pack.campaign!.levels[1]]);
    // As the editor deletes a map: from the maps and from its episode.
    const less = {
      ...p,
      levels: p.levels.filter((l) => !gone.has(l.id)),
      episodes: p.episodes.map((e) => ({ ...e, levels: e.levels.filter((x) => !gone.has(x)) })),
    };
    const back = parseProjectJson(serializeProject(less)).project;
    expect(back.packs![0].horde).toEqual(pack.horde);
    expect(back.packs![0].campaign!.levels).toEqual(pack.campaign!.levels);
    expect(packMissing(back, back.packs![0])).toEqual(['Campaign map 2 of 2 was deleted from the project.', 'Horde map 1 was deleted from the project.']);
    const c = checkPack(back, back.packs![0]);
    expect(c.ok).toBe(false);
    expect(c.problems).toContain('Campaign map 2 of 2: It was deleted from the project.');
    expect(c.problems).toContain('The title screen would not offer horde: its maps were deleted from the project.');
    expect(c.problems.join(' ')).not.toMatch(/lvl_|Game settings/);
  });

  it('the same choices again make a second pack with its own campaign; the first stays whole (DQA-17)', () => {
    const two = generatePack(p, SMALL);
    expect(two.pack.validation.ok).toBe(true);
    expect(two.pack.campaign!.campaignId).not.toBe(pack.campaign!.campaignId);
    expect(two.pack.campaign!.planId).not.toBe(pack.campaign!.planId);
    expect(checkPack(two.project, pack).ok).toBe(true);
    const names = two.project.settings.export.presets!.map((x) => x.name);
    expect(new Set(names).size).toBe(names.length);
    expect(names).toContain('Dead Harbour: full game (2)');
  });
});

describe('export checks every map it ships (DQA-19)', () => {
  const r = generatePack(createProjectFromTemplate('Pack', 'empty'), { ...SMALL, seed: 'PACK-EX', horde: 1, deathmatch: 0, team: 0 });
  const p = r.project;
  const full = p.settings.export.presets!.find((x) => x.name === 'Dead Harbour: full game')!;
  const noExit = (q: typeof p, id: string) => ({
    ...q,
    levels: q.levels.map((l) => (l.id === id ? { ...l, floors: l.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'exit') })) } : l)),
  });

  it('a whole pack has no stuck map; its presets are pack exports, others are not', () => {
    expect(stuckMaps(p, p, true)).toEqual([]);
    expect(stuckMaps(p, p, false)).toEqual([]);
    expect(isPackExport(p, full)).toBe(true);
    expect(isPackExport(p, { ...full, id: 'pre_other' })).toBe(false);
    expect(isPackExport(p, undefined)).toBe(false);
  });

  it('names a map that cannot be finished and why, and checks each map version once', () => {
    const id = r.pack.campaign!.levels[0];
    const q = noExit(p, id);
    const stuck = stuckMaps(q, q, false);
    expect(stuck.map((x) => [x.mapId, x.mode])).toEqual([[id, 'campaign']]);
    const msg = stuckMessage(stuck[0]);
    expect(msg.startsWith(`"${q.levels.find((l) => l.id === id)!.name}" cannot be finished (campaign): `), msg).toBe(true);
    expect(msg.endsWith('.')).toBe(true);
    // Again, nothing changed: answered from the cache.
    const n0 = playChecksRun();
    expect(stuckMaps(q, q, false)).toEqual(stuck);
    expect(playChecksRun()).toBe(n0);
    // One other map changed: only it is checked again (campaign, and co-op as it is marked for it).
    const other = r.pack.campaign!.levels[1];
    const q2 = { ...q, levels: q.levels.map((l) => (l.id === other ? { ...l } : l)) };
    stuckMaps(q2, q2, false);
    expect(playChecksRun() - n0).toBeGreaterThan(0);
    expect(playChecksRun() - n0).toBeLessThanOrEqual(2);
  });
});

describe('one theme for everything', () => {
  it('reinterprets only places of that theme (no horror monastery in a western pack)', () => {
    for (const seed of ['W1', 'W2', 'W3', 'W4', 'W5', 'W6']) {
      const o = normalizePackOptions({ seed, theme: 'western', themeMode: 'one', horde: 3, deathmatch: 3, team: 3 });
      const b = planCampaign(campaignSettingsFor(o)).bible;
      for (const x of planStandalone(o, b)) {
        expect(x.theme).toBe('western');
        if (x.place) expect(placeKindById(x.place.kind)?.theme ?? x.place.theme, `${seed}: ${x.place.name}`).toBe('western');
      }
    }
  });
});

describe('packs without a campaign, and older projects', () => {
  it('makes only arenas when the campaign is off, in place of the blank Map 1', () => {
    const r = generatePack(createProjectFromTemplate('Arenas', 'empty'), {
      ...SMALL,
      campaign: { ...SMALL.campaign!, enabled: false },
      horde: 1,
      deathmatch: 1,
      team: 0,
      themeMode: 'one',
    });
    expect(r.pack.campaign).toBeNull();
    expect(r.pack.validation.ok).toBe(true);
    expect(r.project.levels).toHaveLength(2);
    expect(r.project.campaigns).toHaveLength(0);
    expect(titleModes(r.project, 0)).toMatchObject({ campaign: false, horde: true, deathmatch: true, team: false, coop: false });
    expect(r.project.settings.startLevelId).toBe(r.pack.horde[0].levelId);
    for (const m of [...r.pack.horde, ...r.pack.deathmatch]) expect(m.theme).toBe('zombie');
  });

  it('keeps an existing game: its maps, title and start stay', () => {
    const p0 = createProjectFromTemplate('Mine', 'starter-room');
    const r = generatePack(p0, { ...SMALL, campaign: { ...SMALL.campaign!, enabled: false }, horde: 1, deathmatch: 0, team: 0 });
    expect(r.project.levels.map((l) => l.id)).toContain(p0.levels[0].id);
    expect(r.project.settings.title).toBe(p0.settings.title);
    expect(r.project.settings.startLevelId).toBe(p0.settings.startLevelId);
  });

  it('reads older projects unchanged (no packs)', () => {
    const old = createProject('Old');
    const back = parseProjectJson(serializeProject(old)).project;
    expect(back.packs).toBeUndefined();
    expect(normalizePacks('nonsense')).toBeUndefined();
    expect(normalizePacks([{ id: '' }, 7])).toBeUndefined();
  });

  it('builds a step at a time, saying what it does', async () => {
    const run = startPackBuild(createProjectFromTemplate('Steps', 'empty'), {
      ...SMALL,
      campaign: { ...SMALL.campaign!, count: 1 },
      horde: 1,
      deathmatch: 0,
      team: 0,
    });
    expect(run.total).toBe(4);
    expect(run.doing()).toBe('Planning the campaign');
    run.step();
    expect(run.doing()).toBe('Making campaign map 1 of 1');
    const seen: string[] = [];
    const r = await generatePackAsync(
      createProjectFromTemplate('Steps', 'empty'),
      { ...SMALL, campaign: { ...SMALL.campaign!, count: 1 }, horde: 1, deathmatch: 0, team: 0 },
      {
        onProgress: (d, t, what) => seen.push(`${d}/${t} ${what}`),
        pause: async () => {},
      },
    );
    expect(r?.pack.validation.ok).toBe(true);
    expect(seen[0]).toBe('0/4 Planning the campaign');
    expect(seen.at(-1)).toBe('4/4 Checking every map');
    const stopped = await generatePackAsync(createProjectFromTemplate('Steps', 'empty'), SMALL, { pause: async () => {}, cancelled: () => true });
    expect(stopped).toBeNull();
  });
});

describe('co-op starts', () => {
  it('puts up to 3 next to the start, on open floor, once', () => {
    const r = generatePack(createProjectFromTemplate('C', 'empty'), {
      ...SMALL,
      campaign: { ...SMALL.campaign!, count: 1, coop: false },
      horde: 0,
      deathmatch: 0,
      team: 0,
    });
    const l = r.project.levels.find((x) => x.id === r.pack.campaign!.levels[0])!;
    expect(coopStartCount(l)).toBe(0);
    expect(mapTypesOf(l).coop).toBe(false);
    const withStarts = addCoopStarts(l);
    expect(coopStartCount(withStarts)).toBe(3);
    expect(addCoopStarts(withStarts)).toBe(withStarts);
  });
});
