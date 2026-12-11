/**
 * EXPM: the native project file (.sfm) is a complete, checked, editable project: everything round-trips (checkpoints
 * and their numbers, Normal/Persistent, modes, campaign order, story, generator records, packs, own assets), a written
 * file is read back before it is handed out, and reading reports (never silently drops) what it cannot keep.
 */
import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from './templates';
import { serializeProject } from './normalize';
import { buildPackage, readPackage, SFM_FORMAT_VERSION, type PackageManifest } from './package';
import { checkProjectText, projectContents, readSfm, SfmError, validateSfm, writeSfm } from './sfm';
import { generatePack } from './pack/generate';
import { DEFAULT_PACK_OPTIONS } from './pack/save';
import type { PackOptions } from './pack/types';
import type { Project } from './types';
import { createZip, readZip } from './zip';
import { newDialogue, newLine, newSpeaker } from './dialogue';
import { newDocument, newEvent, newSequence, newSlide } from './story';

const enc = new TextEncoder();
const dec = new TextDecoder();

const PACK: Partial<PackOptions> = {
  title: 'Sfm Harbour',
  description: 'A test pack.',
  seed: 'SFM-T1',
  theme: 'zombie',
  themeMode: 'matching',
  campaign: { ...DEFAULT_PACK_OPTIONS.campaign, count: 2, story: true, coop: true },
  horde: 1,
  deathmatch: 1,
  team: 0,
  music: true,
};

/**
 * A project with a generated campaign (checkpoints), standalone mode maps, Persistent respawn, own files, and a story.
 * GAMEPLAY (owner, 2026-12-11): a generated campaign has no story of its own, so the creator's story is added afterwards
 * (a speaker, a dialogue when map 1 starts, a note, an intro card), as a creator would.
 */
function richProject(): { project: Project; files: Map<string, Uint8Array> } {
  const base = createProjectFromTemplate('Rich Sfm', 'empty');
  const project = generatePack(base, PACK).project;
  const spk = newSpeaker('Control');
  const dlg = newDialogue('Radio check', { lines: [newLine({ speaker: spk.id, text: 'Control here. Find the way out.' })] });
  const doc = newDocument('Left behind', 'note', 'The east stairs are still clear.');
  const seq = newSequence('Arrival');
  seq.slides = [newSlide({ title: 'Sfm Harbour', text: 'Night.' })];
  project.story = {
    ...project.story,
    speakers: [...project.story.speakers, spk],
    dialogues: [...project.story.dialogues, dlg],
    documents: [...project.story.documents, doc],
    sequences: [...project.story.sequences, seq],
  };
  const first = project.levels[0];
  const ev = newEvent('Radio at the start', 'start');
  ev.actions = [{ do: 'dialogue', id: dlg.id }];
  first.story = { ...first.story, intro: seq.id, events: [...first.story.events, ev] };
  project.settings.checkpointRespawn = 'persistent';
  project.assets.push({ id: 'tex_own', name: 'Own Wall', kind: 'texture', mime: 'image/png', size: 4, category: 'wall' });
  project.assets.push({ id: 'snd_own', name: 'Own Bang', kind: 'sound', mime: 'audio/wav', size: 6 });
  const files = new Map([
    ['tex_own', new Uint8Array([137, 80, 78, 71])],
    ['snd_own', new Uint8Array([82, 73, 70, 70, 1, 2])],
  ]);
  return { project, files };
}

describe('.sfm: complete editable project', () => {
  it('round-trips a rich project exactly, with a versioned manifest that lists what it holds', async () => {
    const { project, files } = richProject();
    const c = projectContents(project);
    // The fixture really has what the spec lists.
    expect(c.maps).toBeGreaterThanOrEqual(4);
    expect(c.campaigns).toBe(1);
    expect(c.episodes).toBeGreaterThanOrEqual(1);
    expect(c.checkpoints).toBeGreaterThan(0);
    expect(c.sequences + c.documents + c.dialogues).toBeGreaterThan(0);
    expect(c.packs).toBe(1);
    expect(c.campaignPlans).toBeGreaterThan(0);
    expect(c.checkpointRespawn).toBe('persistent');
    expect(c.modes).toEqual(expect.arrayContaining(['campaign', 'horde', 'deathmatch']));

    const w = await writeSfm(project, files);
    expect(w.check.ok).toBe(true);
    expect(w.check.problems).toEqual([]);
    expect(w.name).toBe('Rich Sfm.sfm');
    expect(w.check.formatVersion).toBe(SFM_FORMAT_VERSION);
    const zip = await readZip(w.bytes);
    const manifest = JSON.parse(dec.decode(zip.get('manifest.json'))) as PackageManifest;
    expect(manifest.formatVersion).toBe(SFM_FORMAT_VERSION);
    expect(manifest.projectVersion).toBe(project.version);
    expect(manifest.contents).toEqual(c);
    expect(manifest.files?.map((f) => f.file).sort()).toEqual(['snd_own', 'tex_own']);

    const back = await readSfm(w.bytes);
    expect(back.repairs).toEqual([]);
    expect(back.check.ok).toBe(true);
    // Everything comes back: settings (Persistent), campaign order, checkpoints with their numbers, story, records.
    expect(back.project).toEqual(project);
    expect(back.project.campaigns[0].episodes).toEqual(project.campaigns[0].episodes);
    expect(back.project.episodes.map((e) => e.levels)).toEqual(project.episodes.map((e) => e.levels));
    const orders = (p: Project) => p.levels.flatMap((l) => l.floors.flatMap((f) => f.things.filter((t) => t.type === 'checkpoint').map((t) => t.props.order)));
    expect(orders(back.project)).toEqual(orders(project));
    expect(back.files.get('tex_own')).toEqual(files.get('tex_own'));
    expect(back.files.get('snd_own')).toEqual(files.get('snd_own'));
    // Normal (the default) also round-trips.
    project.settings.checkpointRespawn = undefined;
    const normal = await readSfm((await writeSfm(project, files)).bytes);
    expect(normal.project.settings.checkpointRespawn).toBeUndefined();
    expect(normal.check.contents?.checkpointRespawn).toBe('normal');
  });

  it('writing never changes the project it was made from', async () => {
    const { project, files } = richProject();
    const before = serializeProject(project);
    await writeSfm(project, files);
    expect(serializeProject(project)).toBe(before);
  });

  it('a check finds every kind of damage: cut short, a changed byte, a missing or damaged asset, a wrong manifest', async () => {
    const { project, files } = richProject();
    const good = (await writeSfm(project, files)).bytes;
    expect((await validateSfm(good.slice(0, good.length - 40))).ok).toBe(false);
    expect((await validateSfm(new Uint8Array())).problems[0]).toMatch(/empty/);
    expect((await validateSfm(enc.encode('hello'))).ok).toBe(false);

    const zip = await readZip(good);
    const rebuild = async (edit: (m: Map<string, Uint8Array>) => void) => {
      const m = new Map(zip);
      edit(m);
      return createZip([...m].map(([name, data]) => ({ name, data })));
    };
    const noAsset = await validateSfm(await rebuild((m) => m.delete('assets/tex_own')));
    expect(noAsset.ok).toBe(false);
    expect(noAsset.problems.join(' ')).toMatch(/"Own Wall" is missing/);
    const changedAsset = await validateSfm(await rebuild((m) => m.set('assets/snd_own', new Uint8Array([1]))));
    expect(changedAsset.problems.join(' ')).toMatch(/"Own Bang" is damaged/);
    const lessMaps = await rebuild((m) => {
      const p = JSON.parse(dec.decode(m.get('project.json'))) as Project;
      p.levels.pop();
      m.set('project.json', enc.encode(JSON.stringify(p)));
    });
    expect((await validateSfm(lessMaps)).problems.join(' ')).toMatch(/does not match its manifest \(maps: expected/);
    const badJson = await validateSfm(await rebuild((m) => m.set('project.json', enc.encode('{ nope'))));
    expect(badJson.problems.join(' ')).toMatch(/damaged/);
    const noProject = await validateSfm(await rebuild((m) => m.delete('project.json')));
    expect(noProject.problems.join(' ')).toMatch(/no Simple FPS Maker - Retro project inside/);
    const extra = await validateSfm(await rebuild((m) => m.set('Thumbs.db', new Uint8Array([1]))));
    expect(extra.ok).toBe(true);
    expect(extra.warnings.join(' ')).toMatch(/Thumbs\.db/);
  });

  it('writeSfm refuses to hand out a file whose read-back differs (asset bytes compared with the source)', async () => {
    const { project, files } = richProject();
    const bytes = await buildPackage(project, files);
    const other = new Map(files);
    other.set('tex_own', new Uint8Array([0, 0, 0, 0]));
    const c = await validateSfm(bytes, { text: serializeProject(project), files: other });
    expect(c.ok).toBe(false);
    expect(c.problems.join(' ')).toMatch(/"Own Wall" is not the same/);
    const t = await validateSfm(bytes, { text: serializeProject({ ...project, name: 'Changed' }) });
    expect(t.problems.join(' ')).toMatch(/not the same as the project/);
    expect(new SfmError('x', ['y']).problems).toEqual(['y']);
  });

  it('an asset with no file in the project is written, named in the manifest, and reported on import (never silently)', async () => {
    const { project, files } = richProject();
    files.delete('snd_own');
    const w = await writeSfm(project, files);
    expect(w.check.ok).toBe(true);
    expect(w.check.warnings.join(' ')).toMatch(/"Own Bang" had no file/);
    const back = await readSfm(w.bytes);
    expect(back.missing).toEqual(['Own Bang']);
    expect(back.repairs.join(' ')).toMatch(/Own Bang/);
  });

  it('reads older backups (format 1, no manifest numbers) and says what it migrated', async () => {
    const p = createProjectFromTemplate('Old One', 'two-rooms');
    const old = await createZip([
      {
        name: 'manifest.json',
        data: enc.encode(JSON.stringify({ kind: 'simple-fps-maker/package', appVersion: '0.6.0', exportedAt: '2026-01-01T00:00:00Z', projectName: 'Old One' })),
      },
      { name: 'project.json', data: enc.encode(JSON.stringify({ ...p, version: 1 })) },
    ]);
    const back = await readSfm(old);
    expect(back.project.name).toBe('Old One');
    expect(back.check.ok).toBe(true);
    expect(back.check.formatVersion).toBe(1);
    expect(back.migrations?.join(' ')).toMatch(/format 1/);
    expect(back.repairs).toEqual([]);
  });

  it('refuses newer projects with a clear message, and reports unknown parts instead of dropping them silently', async () => {
    const p = createProjectFromTemplate('Next', 'starter-room');
    const newer = checkProjectText(JSON.stringify({ ...p, version: 99 }));
    expect(newer.ok).toBe(false);
    expect(newer.problem).toMatch(/newer version/);
    const extra = checkProjectText(JSON.stringify({ ...p, weatherSystem: { rain: true } }));
    expect(extra.ok).toBe(true);
    expect(extra.unknownParts).toEqual(['weatherSystem']);
    expect(extra.repairs.join(' ')).toMatch(/"weatherSystem"/);
    const pkg = await readPackage(enc.encode(JSON.stringify({ ...p, weatherSystem: 1 })));
    expect(pkg.repairs.join(' ')).toMatch(/does not know/);
    expect(checkProjectText('{ broken').problem).toMatch(/damaged/);
    expect(checkProjectText('"a string"').ok).toBe(false);
    const clean = checkProjectText(serializeProject(p));
    expect(clean.ok && clean.repairs.length === 0 && clean.unknownParts.length === 0).toBe(true);
  });
});
