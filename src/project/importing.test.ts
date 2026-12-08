/**
 * Import from Another Project (spec 1, §8.6–8.8 and the import tests of §11.7): two projects with overlapping names,
 * different assets, different campaigns and episodes, shared file names and different map ids. One is imported into
 * the other: nothing here is overwritten, the imported parts keep working (references, story, assets), clashing names
 * are renamed "(Imported)", pictures are shared only when they are the same byte for byte, and the result saves and
 * opens again with nothing to repair.
 */
import { describe, expect, test } from 'vitest';
import { newCampaign, newEpisode, makePlan } from './campaign';
import { newDialogue, newLine, newSpeaker } from './dialogue';
import { applyImport, importedName, planImport, unknownContent, type ImportSource } from './importing';
import { normalizeProject, serializeProject } from './normalize';
import { newDocument, newEvent, newSequence } from './story';
import { createProjectFromTemplate } from './templates';
import { isThingType } from './things';
import type { AssetMeta, Project } from './types';

const bytes = (...v: number[]) => new Uint8Array(v);

function pictureAsset(id: string, name: string, file: string): AssetMeta {
  return { id, name, kind: 'texture', mime: 'image/png', size: 4, width: 1, height: 1, file, category: 'wall' };
}

/** A project with a campaign (two episodes), story, a person to talk to and two pictures; its names overlap with the other's. */
function makeGame(name: string, opts: { pictures: [AssetMeta, Uint8Array][]; mapNames: string[] }): { project: Project; files: Map<string, Uint8Array> } {
  const p = createProjectFromTemplate(name, 'starter-room');
  const base = p.levels[0];
  p.levels = opts.mapNames.map((n, i) => ({ ...structuredClone(base), id: `lvl_${name.toLowerCase()}_${i}`, name: n }));
  // Give every floor and object its own id per map (a template copies them).
  p.levels.forEach((l, i) =>
    l.floors.forEach((f, fi) => {
      f.id = `flr_${name.toLowerCase()}_${i}_${fi}`;
      f.things.forEach((t, ti) => (t.id = `thg_${name.toLowerCase()}_${i}_${fi}_${ti}`));
    }),
  );
  p.settings.startLevelId = p.levels[0].id;
  const files = new Map<string, Uint8Array>();
  for (const [a, b] of opts.pictures) {
    p.assets.push(a);
    files.set(a.file!, b);
  }
  // The first map's walls use the first picture.
  const first = p.levels[0];
  first.floors[0].cells = first.floors[0].cells.map((c) => (c.kind === 'wall' ? { ...c, wall: opts.pictures[0][0].id } : c));
  // Story: an intro sequence, a note on the second map, a person with a dialogue (and its speaker) on the first.
  const intro = newSequence('Intro');
  const note = newDocument('Diary', 'journal', 'Day one.');
  const guard = newSpeaker('Guard');
  const talk = newDialogue('Greeting', { lines: [newLine({ speaker: guard.id, text: 'Halt!' })] });
  p.story = { ...p.story, sequences: [intro], documents: [note], speakers: [guard], dialogues: [talk] };
  first.story = { ...first.story, intro: intro.id, events: [{ ...newEvent('Talk'), actions: [{ do: 'dialogue', id: talk.id }] }] };
  const second = p.levels[1];
  second.floors[0].things.push({ id: `thg_${name.toLowerCase()}_note`, type: 'document', x: 5.5, y: 5.5, angle: 0, props: { doc: note.id } });
  // A go to from the first map to the second.
  first.story.events.push({ ...newEvent('Leave'), actions: [{ do: 'goto', episode: null, level: second.id, transition: null }] });
  const e1 = { ...newEpisode('Episode 1', [p.levels[0].id, p.levels[1].id]), cover: opts.pictures[1][0].id };
  const e2 = newEpisode('Episode 2', [p.levels[2].id]);
  p.episodes = [e1, e2];
  p.campaigns = [newCampaign('Campaign 1', [e1.id, e2.id])];
  return { project: normalizeProject(JSON.parse(serializeProject(p))).project, files };
}

const RED = bytes(1, 2, 3, 4);
const BLUE = bytes(9, 9, 9, 9);
const GREEN = bytes(5, 6, 7, 8);

function twoGames() {
  // Both have a picture called "brick.png" (a shared file name) with different content, and "logo.png" with the same.
  const here = makeGame('Here', {
    mapNames: ['Hospital', 'Morgue', 'Roof'],
    pictures: [
      [pictureAsset('tex_here_brick', 'brick.png', 'tex_here_brick.a'), RED],
      [pictureAsset('tex_here_logo', 'logo.png', 'tex_here_logo.a'), GREEN],
    ],
  });
  const there = makeGame('There', {
    mapNames: ['Hospital', 'Sewers', 'Exit'],
    pictures: [
      [pictureAsset('tex_there_brick', 'brick.png', 'tex_there_brick.b'), BLUE],
      [pictureAsset('tex_there_logo', 'logo.png', 'tex_there_logo.b'), GREEN],
    ],
  });
  return { here, there };
}

const source = (g: { project: Project; files: Map<string, Uint8Array> }): ImportSource => ({ project: g.project, files: g.files, repairs: [] });

describe('import from another project', () => {
  test('everything: nothing here changes, clashing names get (Imported), references follow, and it reopens clean', async () => {
    const { here, there } = twoGames();
    const before = structuredClone(here.project);
    const plan = await planImport(here.project, source(there), undefined, (a) => here.files.get(a.file ?? a.id) ?? null);
    const merged = normalizeProject(JSON.parse(serializeProject(applyImport(here.project, plan))));
    const p = merged.project;
    expect(merged.repairs).toEqual([]);

    // Nothing that was here changed: the same maps, episodes, campaign, story and pictures, first and as they were.
    expect(p.levels.slice(0, 3)).toEqual(before.levels);
    expect(p.episodes.slice(0, 2)).toEqual(before.episodes);
    expect(p.campaigns[0]).toEqual(before.campaigns[0]);
    expect(p.story.sequences[0]).toEqual(before.story.sequences[0]);
    expect(p.assets.slice(0, 2)).toEqual(before.assets);
    expect(p.settings).toEqual(before.settings);

    // Names already used here are renamed; others are not.
    expect(p.levels.map((l) => l.name)).toEqual(['Hospital', 'Morgue', 'Roof', 'Hospital (Imported)', 'Sewers', 'Exit']);
    expect(p.episodes.map((e) => e.name)).toEqual(['Episode 1', 'Episode 2', 'Episode 1 (Imported)', 'Episode 2 (Imported)']);
    expect(p.campaigns.map((c) => c.name)).toEqual(['Campaign 1', 'Campaign 1 (Imported)']);
    expect(p.story.sequences.map((q) => q.name)).toEqual(['Intro', 'Intro (Imported)']);
    expect(p.story.documents.map((d) => d.name)).toEqual(['Diary', 'Diary (Imported)']);
    expect(plan.preview.conflicts).toContainEqual({ what: 'map', from: 'Hospital', to: 'Hospital (Imported)' });
    expect(plan.preview.conflicts).toContainEqual({ what: 'episode', from: 'Episode 1', to: 'Episode 1 (Imported)' });
    expect(plan.preview.conflicts).toContainEqual({ what: 'picture', from: 'brick.png', to: 'brick.png (Imported)' });

    // Every id is unique, and the imported campaign plays its own episodes and maps.
    const ids = [...p.levels, ...p.episodes, ...p.campaigns, ...p.story.sequences, ...p.story.documents, ...p.story.dialogues, ...p.assets].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    const imported = p.campaigns[1];
    const plan2 = makePlan(p, { kind: 'campaign', id: imported.id });
    expect(plan2.episodes.map((e) => e.levels.map((id) => p.levels.find((l) => l.id === id)!.name))).toEqual([['Hospital (Imported)', 'Sewers'], ['Exit']]);

    // References inside the imported parts point at the imported copies.
    const hosp = p.levels[3];
    expect(hosp.story.intro).toBe(p.story.sequences[1].id);
    const talk = hosp.story.events[0].actions[0] as { do: 'dialogue'; id: string };
    const d = p.story.dialogues.find((x) => x.id === talk.id)!;
    expect(d).toBeTruthy();
    expect(p.story.speakers.find((sp) => sp.id === d.lines[0].speaker)?.name).toBe('Guard');
    const leave = hosp.story.events[1].actions[0] as { do: 'goto'; level: string };
    expect(leave.level).toBe(p.levels[4].id);
    const note = p.levels[4].floors[0].things.find((t) => t.type === 'document')!;
    expect(note.props.doc).toBe(p.story.documents[1].id);

    // Pictures: the same file byte for byte is shared ("logo.png"); the same name with other bytes is a new picture.
    expect(plan.preview.sameAssets).toEqual(['logo.png']);
    expect(plan.preview.assets).toEqual(['brick.png (Imported)']);
    expect(p.assets.map((a) => a.name)).toEqual(['brick.png', 'logo.png', 'brick.png (Imported)']);
    const newBrick = p.assets[2];
    expect(plan.files.get(newBrick.file!)).toEqual(BLUE);
    expect(hosp.floors[0].cells.some((c) => c.wall === newBrick.id)).toBe(true);
    expect(hosp.floors[0].cells.some((c) => c.wall === 'tex_here_brick')).toBe(false);
    expect(p.episodes[2].cover).toBe('tex_here_logo');
  });

  test('one map: it brings only what it uses, and says what it leads to that is not coming', async () => {
    const { here, there } = twoGames();
    const map = there.project.levels[0];
    const plan = await planImport(here.project, source(there), { levels: [map.id] }, (a) => here.files.get(a.file ?? a.id) ?? null);
    expect(plan.preview.maps).toEqual(['Hospital (Imported)']);
    expect(plan.preview.episodes).toEqual([]);
    expect(plan.preview.story).toEqual({ sequences: 1, documents: 0, dialogues: 1, speakers: 1 });
    expect(plan.preview.assets).toEqual(['brick.png (Imported)']);
    expect(plan.preview.missing.join(' ')).toMatch(/"go to".*the map "Sewers"/);
    expect(plan.preview.count).toBe(2); // the map and its intro sequence
    const merged = normalizeProject(JSON.parse(serializeProject(applyImport(here.project, plan))));
    // The "go to" that led out goes nowhere (the checker says so); nothing else needed repairing.
    expect(merged.repairs).toEqual([]);
    const goto = merged.project.levels[3].story.events[1].actions[0] as { do: 'goto'; level: string | null };
    expect(goto.level).toBeNull();
  });

  test('a campaign brings its episodes and maps; a copy of this same project imports as copies, sharing every picture', async () => {
    const { here } = twoGames();
    const copy = { project: structuredClone(here.project), files: new Map(here.files) };
    const plan = await planImport(here.project, source(copy), { campaigns: [here.project.campaigns[0].id] }, (a) => here.files.get(a.file ?? a.id) ?? null);
    expect(plan.preview.maps).toEqual(['Hospital (Imported)', 'Morgue (Imported)', 'Roof (Imported)']);
    expect(plan.preview.campaigns).toEqual(['Campaign 1 (Imported)']);
    expect(plan.preview.assets).toEqual([]);
    expect(plan.preview.sameAssets.sort()).toEqual(['brick.png', 'logo.png']);
    const p = normalizeProject(JSON.parse(serializeProject(applyImport(here.project, plan)))).project;
    // New ids for everything that came in, so the two never get mixed up.
    expect(new Set(p.levels.map((l) => l.id)).size).toBe(6);
    expect(new Set(p.levels.flatMap((l) => l.floors.flatMap((f) => f.things.map((t) => t.id)))).size).toBe(
      p.levels.flatMap((l) => l.floors.flatMap((f) => f.things)).length,
    );
    expect(p.campaigns[1].episodes.every((id) => !here.project.episodes.some((e) => e.id === id))).toBe(true);
    // Imported twice: the next clash is "(Imported 2)".
    const again = await planImport(p, source(copy), { levels: [here.project.levels[0].id] });
    expect(again.preview.maps).toEqual(['Hospital (Imported 2)']);
  });

  test('a picture whose file is missing is left out and said; unknown objects from a newer version are named', async () => {
    const { here, there } = twoGames();
    const files = new Map(there.files);
    files.delete('tex_there_brick.b');
    const plan = await planImport(here.project, { ...source(there), files }, { levels: [there.project.levels[0].id] });
    expect(plan.preview.missing.join(' ')).toMatch(/picture "brick.png" has no file/);
    expect(plan.assets).toEqual([]);
    const raw = { levels: [{ name: 'Lab', floors: [{ things: [{ type: 'teleporter' }, { type: 'hover_tank' }, { type: 'hover_tank' }] }] }] };
    expect(unknownContent(raw, isThingType)).toEqual([
      '"Lab" has 2 objects of a kind this version of Simple FPS Maker - Retro does not know (hover_tank), probably made with a newer version: they are left out.',
    ]);
  });

  test('names: (Imported), then (Imported 2)', () => {
    const taken = new Set(['Hospital', 'Hospital (Imported)']);
    expect(importedName('Hospital', taken)).toBe('Hospital (Imported 2)');
    expect(importedName('Roof', taken)).toBe('Roof');
    expect(importedName('Roof', taken)).toBe('Roof (Imported)');
  });
});
