/**
 * Releases from one project (spec 1, §8.1–8.3 and the export tests of §11.6, data side): the representative project
 * (Campaign 1: Episode 1 with two maps, Episode 2 with one; one Horde map; two Arena maps; story and pictures).
 * Everything exports by default; an "itch demo" preset (Campaign 1, first map only) keeps only that and what it uses,
 * refers to nothing left out, and leaves the Horde and Arena menus with nothing (so the title screen hides them).
 */
import { describe, expect, test } from 'vitest';
import { makePlan, newCampaign, newEpisode, parseTarget } from './campaign';
import { newDialogue, newLine, newSpeaker } from './dialogue';
import { normalizeExportSettings, forGame } from './exporting';
import { setMapTypes, titleModes, typesForNew } from './mapTypes';
import { normalizeProject, serializeProject } from './normalize';
import { exportSummary, included, newPreset, normalizePresets, presetProblems, trimProject, withoutDeleted, EMPTY_SELECTION } from './release';
import { newDocument, newEvent, newSequence } from './story';
import { createProjectFromTemplate } from './templates';
import type { AssetMeta, Level, Project } from './types';
import { validateGame } from './validate';
import { readPackage } from './package';
import { backupBytes, representativeGame } from '../../tests/fixtures/release-project';

const pic = (id: string, name: string): AssetMeta => ({
  id,
  name,
  kind: 'texture',
  mime: 'image/png',
  size: 4,
  width: 1,
  height: 1,
  file: `${id}.f`,
  category: 'wall',
});

export function representativeProject(): Project {
  const p = createProjectFromTemplate('Release Test', 'starter-room');
  const base = p.levels[0];
  const map = (id: string, name: string, kind: Parameters<typeof typesForNew>[0]): Level => {
    const l = structuredClone(base);
    l.floors.forEach((f, fi) => {
      f.id = `flr_${id}_${fi}`;
      f.things.forEach((t, ti) => (t.id = `thg_${id}_${fi}_${ti}`));
    });
    return setMapTypes({ ...l, id, name, modes: undefined }, typesForNew(kind));
  };
  p.levels = [
    map('lvl_m1', 'Gate', 'campaign'),
    map('lvl_m2', 'Yard', 'campaign'),
    map('lvl_m3', 'Tower', 'campaign'),
    map('lvl_h1', 'The Pit', 'horde'),
    map('lvl_a1', 'Arena One', 'arena'),
    map('lvl_a2', 'Arena Two', 'arena'),
  ];
  p.settings.startLevelId = 'lvl_m1';
  p.settings.multiplayer = { ...p.settings.multiplayer, enabled: true };
  p.assets = [
    pic('tex_gate', 'gate.png'),
    pic('tex_yard', 'yard.png'),
    pic('tex_pit', 'pit.png'),
    pic('tex_cover', 'cover.png'),
    pic('tex_unused', 'unused.png'),
  ];
  const paint = (l: Level, tex: string) => (l.floors[0].cells = l.floors[0].cells.map((c) => (c.kind === 'wall' ? { ...c, wall: tex } : c)));
  paint(p.levels[0], 'tex_gate');
  paint(p.levels[1], 'tex_yard');
  paint(p.levels[3], 'tex_pit');
  // Story: an intro on the first map, a guard to talk to on it, a diary on the second, an ending sequence for episode 2.
  const intro = newSequence('Intro');
  const ending = newSequence('Ending');
  const diary = newDocument('Diary', 'journal', 'Day one.');
  const guard = newSpeaker('Guard');
  const talk = newDialogue('Greeting', { lines: [newLine({ speaker: guard.id, text: 'Halt!' })] });
  p.story = { ...p.story, sequences: [intro, ending], documents: [diary], speakers: [guard], dialogues: [talk] };
  const m1 = p.levels[0];
  m1.story = {
    ...m1.story,
    intro: intro.id,
    events: [
      { ...newEvent('Talk'), actions: [{ do: 'dialogue', id: talk.id }] },
      { ...newEvent('Shortcut'), actions: [{ do: 'goto', episode: null, level: 'lvl_m3', transition: null }] },
    ],
  };
  p.levels[1].floors[0].things.push({ id: 'thg_diary', type: 'document', x: 5.5, y: 5.5, angle: 0, props: { doc: diary.id } });
  const e1 = { ...newEpisode('Episode 1', ['lvl_m1', 'lvl_m2']), id: 'eps_1', cover: 'tex_cover' };
  const e2 = { ...newEpisode('Episode 2', ['lvl_m3']), id: 'eps_2', ending: ending.id };
  p.episodes = [e1, e2];
  p.campaigns = [{ ...newCampaign('Campaign 1', ['eps_1', 'eps_2']), id: 'cmp_1' }];
  p.settings.export = { ...p.settings.export, play: 'campaign:cmp_1' };
  return normalizeProject(JSON.parse(serializeProject(p))).project;
}

/** Read back as any saved project is: nothing to repair means nothing refers to what was left out. */
const reread = (p: Project) => normalizeProject(JSON.parse(serializeProject(p)));

describe('choosing what an export includes', () => {
  test('one click (no choice) includes everything, unchanged', () => {
    const p = representativeProject();
    expect(trimProject(p, null).project).toBe(p);
    expect(trimProject(p, { ...EMPTY_SELECTION }).project).toBe(p);
  });

  test('the export summary counts each map once, and each type it has', () => {
    const p = representativeProject();
    expect(exportSummary(p)).toEqual({
      campaigns: 1,
      episodes: 2,
      campaignMaps: 3,
      coopMaps: 3,
      hordeMaps: 1,
      deathmatchMaps: 2,
      teamMaps: 2,
      uniqueMaps: 6,
      assets: 5,
    });
  });

  test('the itch demo: Campaign 1, first map only, keeps just that and what it uses', () => {
    const p = representativeProject();
    const demo = newPreset('itch demo', { campaigns: ['cmp_1'], maps: ['lvl_m1'] });
    const { project: t, left } = trimProject(p, demo);
    expect(t.levels.map((l) => l.name)).toEqual(['Gate']);
    expect(t.episodes.map((e) => [e.name, e.levels])).toEqual([['Episode 1', ['lvl_m1']]]);
    expect(t.campaigns.map((c) => [c.name, c.episodes])).toEqual([['Campaign 1', ['eps_1']]]);
    // The story and pictures it uses come; the rest stays out.
    expect(t.story.sequences.map((q) => q.name)).toEqual(['Intro']);
    expect(t.story.dialogues.map((d) => d.name)).toEqual(['Greeting']);
    expect(t.story.speakers.map((s) => s.name)).toEqual(['Guard']);
    expect(t.story.documents).toEqual([]);
    expect(t.assets.map((a) => a.name).sort()).toEqual(['cover.png', 'gate.png']);
    expect(left).toEqual({ maps: 5, episodes: 1, campaigns: 0, assets: 3, story: 2 });
    // The shortcut to a map left out finishes the map instead (the demo ends there), so nothing is broken.
    expect(t.levels[0].story.events[1].actions).toEqual([{ do: 'end' }]);
    const again = reread(t);
    expect(again.repairs).toEqual([]);
    expect(again.project.levels.length).toBe(1);
    // It plays Campaign 1, starting at its first map, and the title screen offers only what has maps.
    expect(parseTarget(t.settings.export.play)).toEqual({ kind: 'campaign', id: 'cmp_1' });
    expect(t.settings.startLevelId).toBe('lvl_m1');
    const plan = makePlan(t, parseTarget(t.settings.export.play));
    const maps = plan.episodes.reduce((n, e) => n + e.levels.length, 0);
    expect(maps).toBe(1);
    expect(titleModes(t, maps)).toEqual({ campaign: true, coop: true, deathmatch: false, team: false, horde: false });
    // The full game offers every mode.
    const full = makePlan(p, parseTarget(p.settings.export.play));
    expect(
      titleModes(
        p,
        full.episodes.reduce((n, e) => n + e.levels.length, 0),
      ),
    ).toEqual({ campaign: true, coop: true, deathmatch: true, team: true, horde: true });
    expect(exportSummary(t)).toMatchObject({
      campaigns: 1,
      episodes: 1,
      campaignMaps: 1,
      hordeMaps: 0,
      deathmatchMaps: 0,
      teamMaps: 0,
      uniqueMaps: 1,
      assets: 2,
    });
  });

  test('a map ticked inside a campaign brings its episode and campaign; an episode ticked alone brings the campaign data', () => {
    const p = representativeProject();
    const a = included(p, { ...EMPTY_SELECTION, maps: ['lvl_m3'] });
    expect([...a.campaigns]).toEqual([['cmp_1', ['eps_2']]]);
    expect([...a.episodes]).toEqual([['eps_2', ['lvl_m3']]]);
    const b = trimProject(p, { ...EMPTY_SELECTION, episodes: ['eps_1'] }).project;
    expect(b.campaigns.map((c) => c.episodes)).toEqual([['eps_1']]);
    expect(b.levels.map((l) => l.id)).toEqual(['lvl_m1', 'lvl_m2']);
    expect(b.story.documents.map((d) => d.name)).toEqual(['Diary']);
    expect(reread(b).repairs).toEqual([]);
  });

  test('a Horde edition: the Horde maps only, and only Horde in its menus', () => {
    const p = representativeProject();
    const t = trimProject(p, { ...EMPTY_SELECTION, horde: true }).project;
    expect(t.levels.map((l) => l.name)).toEqual(['The Pit']);
    expect(t.campaigns).toEqual([]);
    expect(t.episodes).toEqual([]);
    expect(t.assets.map((a) => a.name)).toEqual(['pit.png']);
    expect(t.settings.export.play).toBe('maps');
    expect(t.settings.startLevelId).toBe('lvl_h1');
    const maps = makePlan(t, { kind: 'maps' }).episodes.reduce((n, e) => n + e.levels.length, 0);
    expect(titleModes(t, maps)).toEqual({ campaign: false, coop: false, deathmatch: false, team: false, horde: true });
    expect(reread(t).repairs).toEqual([]);
  });

  test('a multiplayer edition: arena maps plus one chosen campaign map', () => {
    const p = representativeProject();
    const t = trimProject(p, { ...EMPTY_SELECTION, arena: true, maps: ['lvl_m2'] }).project;
    expect(t.levels.map((l) => l.name)).toEqual(['Yard', 'Arena One', 'Arena Two']);
    expect(exportSummary(t)).toMatchObject({ uniqueMaps: 3, deathmatchMaps: 2, teamMaps: 2, hordeMaps: 0, campaignMaps: 1 });
  });

  test('presets are saved with the project by id, and one that points at deleted content says so without breaking', () => {
    const p = representativeProject();
    const demo = newPreset('itch demo', { campaigns: ['cmp_1'], maps: ['lvl_m1'] });
    const settings = normalizeExportSettings({ ...p.settings.export, presets: [demo, { name: 'Bad', maps: [7, 'lvl_a1'] }, 'junk'] }, 'x', () => null);
    expect(settings.presets).toEqual([
      demo,
      { id: expect.stringMatching(/^pre_/), name: 'Bad', campaigns: [], episodes: [], maps: ['lvl_a1'], horde: false, arena: false },
    ]);
    // A project without presets reads back without the field.
    expect('presets' in normalizeExportSettings({ play: 'maps' }, 'x', () => null)).toBe(false);
    expect(normalizePresets(undefined)).toEqual([]);
    // Saved and opened again, they are still there.
    const withPresets = { ...p, settings: { ...p.settings, export: { ...p.settings.export, presets: [demo] } } };
    expect(reread(withPresets).project.settings.export.presets).toEqual([demo]);
    // They never go inside a game.
    expect(forGame(withPresets).settings.export.presets).toBeUndefined();
    // The first map is deleted: the preset says so (nothing breaks), and saving it again forgets the deleted map.
    const gone = { ...p, levels: p.levels.filter((l) => l.id !== 'lvl_m1') };
    expect(presetProblems(gone, demo)).toEqual([
      'The export preset "itch demo" includes 1 map that was deleted, so it may now include more or less than you meant. Choose it under Export, check what it includes, and save it again.',
    ]);
    expect(trimProject(gone, demo).project.levels.map((l) => l.id)).toEqual(['lvl_m2', 'lvl_m3']);
    expect(withoutDeleted(gone, demo).maps).toEqual([]);
    expect(presetProblems(p, demo)).toEqual([]);
  });

  test("the browser tests' representative project (tests/fixtures) reads as a saved project with nothing to repair", async () => {
    const g = representativeGame();
    const pkg = await readPackage(await backupBytes(g));
    expect(pkg.repairs).toEqual([]);
    const p = pkg.project;
    expect(p.levels.map((l) => l.name)).toEqual(['Gate', 'Yard', 'Tower', 'The Pit', 'Arena One', 'Arena Two']);
    expect(exportSummary(p)).toEqual({
      campaigns: 1,
      episodes: 2,
      campaignMaps: 3,
      coopMaps: 3,
      hordeMaps: 1,
      deathmatchMaps: 2,
      teamMaps: 2,
      uniqueMaps: 6,
      assets: 7,
    });
    expect(pkg.files.size).toBe(7);
    expect(p.levels[0].story.intro).toBe(p.story.sequences[0].id);
    expect(p.story.sequences[0].slides[0].image).toBe('spr_rep_slide');
    expect(p.levels[0].picture).toBe('spr_rep_card');
    const demo = trimProject(p, newPreset('itch demo', { campaigns: [g.ids.campaign], maps: [g.ids.maps[0]] })).project;
    expect(demo.assets.map((a) => a.name).sort()).toEqual(['bell.wav', 'card.png', 'gate.png', 'slide.png']);
    expect(reread(demo).repairs).toEqual([]);
  });

  test('9.7: a preset naming deleted content is a warning in Problems (on the first map), and goes when saved again', () => {
    const g = representativeGame();
    const p = normalizeProject(g.raw).project;
    const preset = newPreset('itch demo', { campaigns: [g.ids.campaign], maps: [g.ids.maps[0], 'lvl_gone'] });
    const withPreset = (x: Project, pre: (typeof preset)[]): Project => ({ ...x, settings: { ...x.settings, export: { ...x.settings.export, presets: pre } } });
    const bad = withPreset(p, [preset]);
    const said = validateGame(bad.levels[0], bad).filter((x) => x.id.startsWith('export-preset:'));
    expect(said.map((x) => [x.id, x.severity])).toEqual([[`export-preset:${preset.id}`, 'warning']]);
    expect(said[0].message).toContain('"itch demo" includes 1 map that was deleted');
    expect(validateGame(bad.levels[1], bad).filter((x) => x.id.startsWith('export-preset:'))).toEqual([]);
    const fixed = withPreset(p, [withoutDeleted(p, preset)]);
    expect(validateGame(fixed.levels[0], fixed).filter((x) => x.id.startsWith('export-preset:'))).toEqual([]);
  });
});
