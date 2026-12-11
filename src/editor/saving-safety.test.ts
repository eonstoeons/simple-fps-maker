// Saving, undo and project data: the owner's work is never lost or silently changed.
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, test, beforeEach, vi } from 'vitest';

// The map's texture cache needs a real browser canvas; the store only tells it about pictures.
vi.mock('./map/textureCache', () => ({ textureCache: () => ({ setCustom() {}, retainCustom() {} }) }));
// Making a PNG and measuring a sound need a browser too; here only their bytes matter.
vi.mock('./art', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./art')>()),
  encodePng: async () => new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
  cloneCanvas: (c: HTMLCanvasElement) => c,
  averageColor: () => '#808080',
}));
vi.mock('./media', async (importOriginal) => ({ ...(await importOriginal<typeof import('./media')>()), audioDuration: async () => 1 }));
import { EditorStore, type EditorState } from './store';
import { pictureTooBig } from './art';
import { buildPackage } from '../project/package';
import { createLevel } from '../project/defaults';
import { newCampaign, newEpisode } from '../project/campaign';
import { alike, layOver, takeOut, putIn } from './merge';
import { ProjectLoadError, ProjectStore } from '../project/storage';
import { createRoom } from '../project/ops';
import { createProjectFromTemplate, TEMPLATES } from '../project/templates';
import { FILE_MAX_LEVELS, MAX_LEVELS, MAX_PROJECT_CELLS, ProjectError, normalizeProject, projectTooBig, serializeProject } from '../project/normalize';
import { validateStory } from '../project/validate';
import { createZip, readZip } from '../project/zip';
import { MAX_TOTAL_CELLS, type AssetMeta, type Level, type Project, type Thing } from '../project/types';
import { newDialogue, newLine, newSpeaker } from '../project/dialogue';
import type { AndroidSigningKey } from '../project/exporting';

// localStorage for node
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
};

const look = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
let factory: IDBFactory;
beforeEach(() => {
  factory = new IDBFactory();
});

async function storeWithDb(db?: ProjectStore) {
  const s = new EditorStore();
  const d = db ?? (await ProjectStore.open('saving-safety', factory));
  (s as unknown as { db: ProjectStore }).db = d;
  return { s, db: d };
}

function put(s: EditorStore, p: Project) {
  const inner = s as unknown as { state: EditorState };
  inner.state = { ...inner.state, screen: 'editor', project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id };
}

const room = (s: EditorStore, x: number) => s.editFloor('Draw room', (f) => createRoom(f, { x, y: 2, w: 6, h: 6 }, look));
const cellsUsed = (p: Project) => p.levels[0].floors[0].cells.filter((c) => c.kind !== 'empty').length;
const kindAt = (p: Project, x: number, y: number) => {
  const f = p.levels[0].floors[0];
  return f.cells[y * f.width + x].kind;
};

/** A map with a teleporter pair and an event that points at its floor and an object. */
function wiredProject(): Project {
  const p = createProjectFromTemplate('Wired', 'starter-room');
  const l = p.levels[0];
  const f = l.floors[0];
  const things: Thing[] = [
    ...f.things,
    { id: 'thg_tele', type: 'teleporter', x: 10.5, y: 10.5, angle: 0, props: { to: 'thg_dest' } },
    { id: 'thg_dest', type: 'teleport_dest', x: 12.5, y: 10.5, angle: 0, props: {} },
  ];
  l.floors[0] = { ...f, things };
  l.story = {
    ...l.story,
    events: [
      {
        id: 'evt_1',
        name: 'Walk in',
        trigger: { kind: 'enter', area: { floor: f.id, x: 10, y: 10, w: 2, h: 2 } },
        actions: [{ do: 'hide', thing: 'thg_dest' }],
        once: true,
      },
    ],
  };
  return p;
}

describe('saving', () => {
  test('an edit made while save() is still writing is kept, and the project stays unsaved', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Race', 'empty');
    put(s, p);
    const saving = s.save();
    room(s, 2); // the owner (or a script) keeps working while the save is written
    const withRoom = cellsUsed(s.getState().project!);
    expect(withRoom).toBeGreaterThan(0);
    expect(await saving).toBe(true);
    expect(cellsUsed(s.getState().project!)).toBe(withRoom);
    expect(s.dirty).toBe(true);
    // What was saved is the project as it was when Save was pressed; undo goes back to exactly that.
    expect(cellsUsed((await db.load(p.id)).project)).toBe(0);
    s.undo();
    expect(s.dirty).toBe(false);
  });

  test('a recovery copy is offered for unsaved changes outside the maps (story, settings, name)', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Recover me', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    s.editStory('New document', (st) => ({
      ...st,
      documents: [
        ...st.documents,
        {
          id: 'doc_x',
          name: 'Diary',
          kind: 'note',
          title: 'Day 1',
          author: '',
          date: '',
          pages: [{ text: 'A long text the owner typed', image: null }],
          style: 'paper',
          background: null,
          audio: null,
        } as never,
      ],
    }));
    s.setGameTitle('My new title');
    await s.flushAutosave();
    expect(await db.getAutosave(p.id)).not.toBeNull();
    // The browser crashes; next time the project is opened.
    const { s: s2 } = await storeWithDb(db);
    await s2.openProject(p.id);
    expect({ dialog: s2.getState().dialog?.kind ?? null, recoveryCopyKept: !!(await db.getAutosave(p.id)) }).toEqual({
      dialog: 'recover',
      recoveryCopyKept: true,
    });
  });

  test('two tabs: a save in one tab never silently replaces a save made in the other', async () => {
    const db = await ProjectStore.open('saving-safety', factory);
    const p = createProjectFromTemplate('Two tabs', 'empty');
    await db.save(p);
    const { s: a } = await storeWithDb(db);
    const { s: b } = await storeWithDb(db);
    await a.openProject(p.id);
    await b.openProject(p.id);
    room(a, 2);
    expect(await a.save()).toBe(true);
    room(b, 20);
    // Tab b is asked which version to keep; nothing is replaced meanwhile.
    expect(await b.save()).toBe(false);
    const d = b.getState().dialog;
    expect(d?.kind).toBe('confirm');
    let stored = (await db.load(p.id)).project;
    expect([kindAt(stored, 2, 4), kindAt(stored, 20, 4)]).toEqual(['wall', 'empty']);
    expect(b.dirty).toBe(true);
    // "Save mine as a copy": both versions are kept.
    if (d?.kind !== 'confirm') throw new Error('no question');
    d.onConfirm();
    await vi.waitFor(() => expect(b.getState().project!.id).not.toBe(p.id));
    const copy = (await db.load(b.getState().project!.id)).project;
    expect([kindAt(copy, 2, 4), kindAt(copy, 20, 4)]).toEqual(['empty', 'wall']);
    stored = (await db.load(p.id)).project;
    expect([kindAt(stored, 2, 4), kindAt(stored, 20, 4)]).toEqual(['wall', 'empty']);
    expect(b.dirty).toBe(false);
    // Tab a carries on as before: its own saves still work.
    room(a, 30);
    expect(await a.save()).toBe(true);
  });

  test('two tabs: "Keep mine" replaces the other version only when asked', async () => {
    const db = await ProjectStore.open('saving-safety', factory);
    const p = createProjectFromTemplate('Two tabs', 'empty');
    await db.save(p);
    const { s: a } = await storeWithDb(db);
    const { s: b } = await storeWithDb(db);
    await a.openProject(p.id);
    await b.openProject(p.id);
    room(a, 2);
    await a.save();
    room(b, 20);
    expect(await b.save()).toBe(false);
    expect(await b.save({ force: true })).toBe(true);
    const stored = (await db.load(p.id)).project;
    expect([kindAt(stored, 2, 4), kindAt(stored, 20, 4)]).toEqual(['empty', 'wall']);
  });

  test("a save in one tab keeps the other tab's recovery copy", async () => {
    const one = await ProjectStore.open('saving-safety', factory);
    const two = await ProjectStore.open('saving-safety', factory); // another tab: its own connection
    const p = createProjectFromTemplate('Copies', 'empty');
    await one.save(p);
    const changed = { ...p, name: 'Changed in tab two' };
    await two.saveAutosave(changed);
    await one.save({ ...p, updatedAt: p.updatedAt + 5 });
    expect((await one.getAutosave(p.id))?.project.name).toBe('Changed in tab two');
    await two.save(changed);
    expect(await one.getAutosave(p.id)).toBeNull();
  });

  test('scripts opening another project leave a recovery copy of unsaved work', async () => {
    const { s, db } = await storeWithDb();
    const first = createProjectFromTemplate('First', 'empty');
    await db.save(first);
    await s.openProject(first.id);
    s.updateSettings({ autosave: false }); // even with autosave turned off
    room(s, 2);
    await s.createProject('Second', 'empty');
    await vi.waitFor(async () => expect(await db.getAutosave(first.id)).not.toBeNull());
    await s.openProject(first.id);
    expect(s.getState().dialog?.kind).toBe('recover');
  });
});

describe('duplicating and bringing in maps', () => {
  test('Duplicate map keeps its teleporters and events working in the copy', async () => {
    const { s } = await storeWithDb();
    const p = wiredProject();
    put(s, p);
    s.duplicateLevel(p.levels[0].id);
    const copy = s.getState().project!.levels[1];
    const things = copy.floors.flatMap((f) => f.things);
    const tele = things.find((t) => t.type === 'teleporter')!;
    const dest = things.find((t) => t.type === 'teleport_dest')!;
    const problems = validateStory(copy, s.getState().project!.story).map((x) => x.message);
    expect({ teleporterGoesTo: tele.props.to, problems }).toEqual({ teleporterGoesTo: dest.id, problems: [] });
    expect(dest.id).not.toBe('thg_dest');
    // The original is untouched.
    expect(s.getState().project!.levels[0]).toBe(p.levels[0]);
  });

  test('Bring in a map from a copy of this project keeps its teleporters and events working', async () => {
    const { s } = await storeWithDb();
    const p = wiredProject();
    put(s, p);
    // The source: the same project, e.g. a backup or a duplicate (Duplicate keeps every map, floor and object id).
    const source = { project: structuredClone(p), files: new Map<string, Uint8Array>(), repairs: [] };
    const n = await s.importParts(source, { levels: [p.levels[0].id], episodes: [], sequences: [], documents: [] });
    expect(n).toBe(1);
    const brought = s.getState().project!.levels[1];
    const things = brought.floors.flatMap((f) => f.things);
    const tele = things.find((t) => t.type === 'teleporter')!;
    const dest = things.find((t) => t.type === 'teleport_dest')!;
    const problems = validateStory(brought, s.getState().project!.story).map((x) => x.message);
    expect({ teleporterGoesTo: tele.props.to, problems }).toEqual({ teleporterGoesTo: dest.id, problems: [] });
  });

  test('a map with a person to talk to brings its dialogue and speaker', async () => {
    const { s } = await storeWithDb();
    const here = createProjectFromTemplate('Here', 'starter-room');
    put(s, here);
    const src = createProjectFromTemplate('There', 'starter-room');
    const guard = newSpeaker('Guard');
    const d = newDialogue('Hello', { lines: [newLine({ speaker: guard.id, text: 'Halt!' })] });
    src.story = { ...src.story, speakers: [guard], dialogues: [d] };
    const l = src.levels[0];
    l.floors[0] = { ...l.floors[0], things: [...l.floors[0].things, { id: 'thg_npc', type: 'npc', x: 6.5, y: 6.5, angle: 0, props: { dialogue: d.id } }] };
    l.story = { ...l.story, events: [{ id: 'evt_talk', name: 'Talk', trigger: { kind: 'start' }, actions: [{ do: 'dialogue', id: d.id }], once: true }] };
    const n = await s.importParts({ project: src, files: new Map(), repairs: [] }, { levels: [l.id], episodes: [], sequences: [], documents: [] });
    expect(n).toBe(1);
    const p = s.getState().project!;
    const brought = p.levels[1];
    const npc = brought.floors.flatMap((f) => f.things).find((t) => t.type === 'npc')!;
    expect({
      npcDialogue: npc.props.dialogue ?? null,
      eventActions: brought.story.events[0].actions.length,
      dialoguesHere: p.story.dialogues.length,
      speaker: p.story.dialogues[0]?.lines[0].speaker === p.story.speakers[0]?.id,
    }).toEqual({ npcDialogue: p.story.dialogues[0].id, eventActions: 1, dialoguesHere: 1, speaker: true });
  });
});

describe('opening', () => {
  test('a project that needed repairs still offers its recovery copy, after the repairs notice', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Damaged', 'starter-room');
    const raw = JSON.parse(JSON.stringify(p));
    raw.levels[0].floors[0].things.push({ type: 'barrel', x: 'bad', y: 1 }); // needs a repair every time it is opened
    await db.save(raw);
    const changed = structuredClone(p);
    changed.levels[0].floors[0] = createRoom(changed.levels[0].floors[0], { x: 30, y: 30, w: 6, h: 6 }, look);
    await db.saveAutosave(changed);
    await s.openProject(p.id);
    const d = s.getState().dialog;
    expect(d?.kind).toBe('notice');
    expect(d?.kind === 'notice' && d.next?.kind).toBe('recover');
  });

  test('Rename and Duplicate of a project that cannot be read say why instead of failing', async () => {
    const { s, db } = await storeWithDb();
    const newer = { ...createProjectFromTemplate('Newer', 'empty'), version: 99 };
    await db.save(newer as Project);
    await expect(db.rename(newer.id, 'X')).rejects.toBeInstanceOf(ProjectLoadError);
    await s.renameStoredProject(newer.id, 'Renamed');
    expect(s.getState().dialog).toMatchObject({ kind: 'notice', title: 'This project cannot be renamed' });
    s.closeDialog();
    await s.duplicateStoredProject(newer.id);
    expect(s.getState().dialog).toMatchObject({ kind: 'notice', title: 'This project cannot be copied' });
  });

  test('renaming a closed project only changes its name and keeps a backup', async () => {
    const { db } = await storeWithDb();
    const p = createProjectFromTemplate('Old name', 'starter-room');
    const raw = JSON.parse(JSON.stringify(p));
    raw.levels[0].floors[0].things.push({ type: 'barrel', x: 'bad', y: 1 }); // would be repaired by a load
    await db.save(raw);
    await db.rename(p.id, 'New name');
    const again = await db.load(p.id);
    expect(again.project.name).toBe('New name');
    expect(again.repairs.length).toBe(1); // not repaired and saved over
    expect((await db.loadBackup(p.id)).project.name).toBe('Old name');
    expect((await db.summary(p.id))?.name).toBe('New name');
  });

  test('pictures and sounds of the project open before are let go', async () => {
    const { s, db } = await storeWithDb();
    const a = createProjectFromTemplate('A', 'empty');
    const b = createProjectFromTemplate('B', 'empty');
    await db.save(a);
    await db.save(b);
    await s.openProject(a.id);
    s.art.set('tex_old.1', {} as HTMLCanvasElement);
    s.soundFiles.set('snd_old.1', new Uint8Array(4));
    await s.openProject(b.id);
    expect([s.art.size, s.soundFiles.size]).toEqual([0, 0]);
  });

  test('importing a file that needed repairs answers what it did', async () => {
    const { s } = await storeWithDb();
    const p = createProjectFromTemplate('Needs a repair', 'empty');
    const raw = JSON.parse(serializeProject(p));
    raw.levels[0].floors[0].things.push({ id: 'bad', type: 'barrel', x: 'oops', y: 1, angle: 0, props: {} });
    const r = await s.importPackage(new Blob([JSON.stringify(raw)]), 'x.sfm');
    expect(r).toMatchObject({ id: p.id, repairs: [expect.any(String)] });
    // The same file again: a script gets a copy without being asked.
    const again = await s.importPackage(new Blob([JSON.stringify(raw)]), 'x.sfm', { asCopy: true });
    expect(again?.id).not.toBe(p.id);
  });
});

// The owner chose to pause editing during AI batches, 2026-12-07: while one waits, the owner's changes
// are refused with a note (they are never mixed into its changes, nor taken back with them), and Stop ends it.
describe('an AI batch that waits while the owner works', () => {
  /** A script's change (as window.sfm makes it). */
  const scripted = (s: EditorStore, x: number) => s.asScript(() => room(s, x));
  const held = (s: EditorStore) => s.getState().log.filter((l) => /is still working/.test(l.message)).length;

  test('it fails: its changes are taken back; the owner’s room waited (refused with a note), nothing of theirs is lost', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Owner and AI', 'empty'));
    room(s, 40); // the owner's work from before
    const h = s.beginBatch('AI: slow job');
    s.runBatch(h, () => scripted(s, 2));
    s.markBatchAsync(h); // its function is waiting for something
    expect(room(s, 20)).toBe(false); // the owner tries to draw meanwhile
    expect(held(s)).toBe(1);
    scripted(s, 30); // the AI carries on
    s.endBatch(false, h); // and fails
    const p = s.getState().project!;
    expect([kindAt(p, 2, 4), kindAt(p, 20, 4), kindAt(p, 30, 4), kindAt(p, 40, 4)]).toEqual(['empty', 'empty', 'empty', 'wall']);
    expect(s.getState().past.map((e) => e.label)).toEqual(['Draw room']);
    expect(room(s, 20)).toBe(true); // editing works again
  });

  test('it succeeds: one undo step takes back the AI’s work; the owner’s work from before stays', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Owner and AI', 'empty'));
    room(s, 40);
    const h = s.beginBatch('AI: rooms');
    s.runBatch(h, () => scripted(s, 2));
    s.markBatchAsync(h);
    expect(room(s, 20)).toBe(false);
    scripted(s, 30);
    expect(s.endBatch(true, h)).not.toBeNull();
    expect(s.getState().past.map((e) => e.label)).toEqual(['Draw room', 'AI: rooms']);
    s.undo();
    let p = s.getState().project!;
    expect([kindAt(p, 2, 4), kindAt(p, 20, 4), kindAt(p, 30, 4), kindAt(p, 40, 4)]).toEqual(['empty', 'empty', 'empty', 'wall']);
    s.redo();
    p = s.getState().project!;
    expect([kindAt(p, 2, 4), kindAt(p, 20, 4), kindAt(p, 30, 4), kindAt(p, 40, 4)]).toEqual(['wall', 'empty', 'wall', 'wall']);
  });

  test('it never finishes: the owner’s undo waits too (with a note); Stop ends it and takes it back, and undo works again', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Stuck', 'empty'));
    room(s, 40);
    const h = s.beginBatch('AI: waiting for ever');
    s.runBatch(h, () => scripted(s, 2));
    s.markBatchAsync(h);
    s.undo();
    let p = s.getState().project!;
    expect([kindAt(p, 2, 4), kindAt(p, 40, 4), held(s)]).toEqual(['wall', 'wall', 1]);
    expect(s.inBatch).toBe(true);
    s.stopBatch();
    p = s.getState().project!;
    expect([kindAt(p, 2, 4), kindAt(p, 40, 4), s.inBatch]).toEqual(['empty', 'wall', false]);
    s.undo(); // the owner's own room
    expect(cellsUsed(s.getState().project!)).toBe(0);
    // When it fails at last, nothing more changes.
    s.redo();
    s.endBatch(false, h);
    expect(kindAt(s.getState().project!, 40, 4)).toBe('wall');
  });

  test('a synchronous batch inside an async one that fails takes back only its own changes', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Inner', 'empty'));
    const outer = s.beginBatch('AI: outer');
    s.runBatch(outer, () => scripted(s, 2));
    s.markBatchAsync(outer);
    expect(room(s, 40)).toBe(false); // the owner's change waits
    const inner = s.beginBatch('inner');
    s.runBatch(inner, () => scripted(s, 20));
    s.endBatch(false, inner);
    const p = s.getState().project!;
    expect([kindAt(p, 2, 4), kindAt(p, 20, 4), kindAt(p, 40, 4)]).toEqual(['wall', 'empty', 'empty']);
    s.endBatch(true, outer);
    expect(s.getState().past.map((e) => e.label)).toEqual(['AI: outer']);
  });

  test('batches without the owner working meanwhile behave as before', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Plain', 'empty'));
    const h = s.beginBatch('AI: two rooms');
    scripted(s, 2);
    scripted(s, 20);
    s.endBatch(true, h);
    expect(s.getState().past.map((e) => e.label)).toEqual(['AI: two rooms']);
    const f = s.beginBatch('AI: fails');
    s.markBatchAsync(f);
    scripted(s, 30);
    const before = s.getState().past;
    s.endBatch(false, f);
    expect(kindAt(s.getState().project!, 30, 4)).toBe('empty');
    expect(s.getState().past).toBe(before);
  });
});

describe('takeOut', () => {
  test('takes one change out, keeping what changed since', () => {
    const before = { name: 'a', list: [{ id: 'x', v: 1 }], cells: [1, 2, 3] };
    const after = {
      name: 'b',
      list: [
        { id: 'x', v: 2 },
        { id: 'y', v: 1 },
      ],
      cells: [1, 9, 3],
    };
    const now = { ...after, name: 'c', cells: [7, 9, 3], list: [...after.list, { id: 'z', v: 5 }] };
    expect(takeOut(before, after, now)).toEqual({
      name: 'c',
      list: [
        { id: 'x', v: 1 },
        { id: 'z', v: 5 },
      ],
      cells: [7, 2, 3],
    });
    expect(putIn(before, after, before)).toEqual(after);
    expect(takeOut(before, after, after)).toBe(before);
  });
});

describe('normalize', () => {
  test('every template survives save and reload unchanged, with no repairs', () => {
    for (const t of TEMPLATES) {
      const p = createProjectFromTemplate(`T ${t.id}`, t.id);
      const { project, repairs } = normalizeProject(JSON.parse(serializeProject(p)));
      expect(repairs, t.id).toEqual([]);
      expect(project, t.id).toEqual(p);
    }
  });

  test('floors from a broken file stay within the height limits', () => {
    const p = createProjectFromTemplate('High', 'empty');
    const raw = JSON.parse(serializeProject(p));
    const f0 = raw.levels[0].floors[0];
    raw.levels[0].floors = [
      { ...f0, id: 'a', elevation: 5000 },
      { ...f0, id: 'b', elevation: 6000 },
    ];
    const { project, repairs } = normalizeProject(raw);
    expect(project.levels[0].floors.map((f) => f.elevation)).toEqual([2047, 2048]);
    expect(repairs.length).toBeGreaterThan(0);
    expect(normalizeProject(JSON.parse(serializeProject(project))).repairs).toEqual([]);
  });

  test('a file cannot ask for more maps than a browser can hold', () => {
    const p = createProjectFromTemplate('Many', 'empty');
    const raw = JSON.parse(serializeProject(p));
    raw.levels = Array.from({ length: FILE_MAX_LEVELS + 20 }, (_, i) => ({ ...raw.levels[0], id: `lvl_${i}`, width: 8, height: 8, floors: [] }));
    const { project, repairs } = normalizeProject(raw);
    expect(project.levels.length).toBe(FILE_MAX_LEVELS);
    expect(repairs.some((r) => r.includes('left out'))).toBe(true);
  });

  test('a ZIP entry that unpacks to more than it says is refused before it fills the memory', async () => {
    const zip = await createZip([{ name: 'project.json', data: new Uint8Array(4 * 1024 * 1024) }]);
    // Make the central directory claim the file is tiny.
    const v = new DataView(zip.buffer);
    const cd = v.getUint32(zip.length - 22 + 16, true);
    v.setUint32(cd + 24, 100, true);
    await expect(readZip(zip)).rejects.toThrow(/damaged/);
  });
});

/** A tiny seeded random generator, so failures repeat. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

const ODD: unknown[] = [null, undefined, 0, -1, 1e9, NaN, '', 'x', '__proto__', true, [], {}, [null], { length: 5 }, -0, 'constructor'];

/** Replace one value somewhere in the tree with an odd one. Returns the path. */
function mutate(root: unknown, rand: () => number): string {
  let node = root as Record<string, unknown>;
  const path: string[] = [];
  for (let depth = 0; depth < 12; depth++) {
    const keys = Object.keys(node);
    if (!keys.length) break;
    const k = keys[Math.floor(rand() * keys.length)];
    path.push(k);
    const v = node[k];
    if (v && typeof v === 'object' && rand() < 0.8) {
      node = v as Record<string, unknown>;
      continue;
    }
    node[k] = ODD[Math.floor(rand() * ODD.length)];
    return path.join('.');
  }
  return path.join('.');
}

describe('normalize with broken data', () => {
  test('never crashes with anything but a ProjectError, and a repaired project opens the second time with no more repairs', () => {
    const crashes: string[] = [];
    const unstable: string[] = [];
    const bases = ['horror', 'starter-room', 'fantasy'].map((t) => JSON.parse(serializeProject(createProjectFromTemplate('Fuzz', t as never))));
    for (let i = 0; i < 1500; i++) {
      const rand = rng(i + 1);
      const raw = structuredClone(bases[i % bases.length]);
      const paths = [mutate(raw, rand), mutate(raw, rand), mutate(raw, rand)];
      let first;
      try {
        first = normalizeProject(raw);
      } catch (e) {
        if (!(e instanceof ProjectError)) crashes.push(`${i} ${paths.join(' | ')}: ${(e as Error).message}`);
        continue;
      }
      const again = normalizeProject(JSON.parse(serializeProject(first.project)));
      if (again.repairs.length || JSON.stringify(again.project) !== JSON.stringify(first.project))
        unstable.push(`${i} ${paths.join(' | ')}: ${again.repairs.join('; ')}`);
    }
    expect(crashes.slice(0, 8)).toEqual([]);
    expect(unstable.slice(0, 8)).toEqual([]);
  }, 120_000);

  test('every template is stable through two saves', () => {
    for (const t of TEMPLATES) {
      const p = createProjectFromTemplate(`T ${t.id}`, t.id);
      const a = normalizeProject(JSON.parse(serializeProject(p))).project;
      const b = normalizeProject(JSON.parse(serializeProject(a)));
      expect(b.repairs, t.id).toEqual([]);
      expect(b.project, t.id).toEqual(a);
    }
  });
});

/** A small map (8 × 8), so a test can have hundreds. */
const smallMap = (i: number): Level => createLevel(`Map ${i + 1}`, 8, 8);

/** A project with `n` maps: the template's first, then small ones. */
function projectWithMaps(n: number): Project {
  const p = createProjectFromTemplate('Many maps', 'empty');
  return { ...p, levels: [p.levels[0], ...Array.from({ length: n - 1 }, (_, i) => smallMap(i + 1))] };
}

const rooms = (p: Project) => `${kindAt(p, 2, 4)} ${kindAt(p, 20, 4)}`;

describe('how big a project can grow', () => {
  test('maps and cells past the limit are refused; a change that adds none is fine', () => {
    const at = { levels: Array.from({ length: MAX_LEVELS }, (_, i) => smallMap(i)) };
    expect(projectTooBig(at, { levels: [...at.levels, smallMap(MAX_LEVELS)] })).toMatch(/up to 500 maps/);
    expect(projectTooBig(at, { levels: at.levels.slice(1) })).toBeNull();
    expect(projectTooBig(at, { levels: at.levels.map((l, i) => (i ? l : { ...l, name: 'Renamed' })) })).toBeNull();
    // Cells: sixteen of the biggest maps (256 × 256, 16 floors) fill a project.
    expect(MAX_PROJECT_CELLS).toBe(16 * MAX_TOTAL_CELLS);
    const biggest = () => ({ width: 256, height: 256, floors: Array(16).fill({}) }) as Level;
    const full = { levels: Array.from({ length: 16 }, biggest) };
    expect(projectTooBig({ levels: full.levels.slice(1) }, full)).toBeNull();
    expect(projectTooBig(full, { levels: [...full.levels, smallMap(0)] })).toMatch(/too big/);
  });

  test('the editor and scripts cannot add maps past the limit, and a full project saves and opens whole', async () => {
    const { s, db } = await storeWithDb();
    const p = projectWithMaps(MAX_LEVELS);
    put(s, p);
    const first = p.levels[0].id;
    s.addLevel('empty');
    s.duplicateLevel(first);
    expect([s.getState().project!.levels.length, s.getState().levelId]).toEqual([MAX_LEVELS, first]);
    // A script gets an error it can show.
    expect(() => s.asScript(() => s.addLevel('empty'), false)).toThrow(/up to 500 maps/);
    // Bringing in maps is refused too.
    const other = createProjectFromTemplate('Other', 'starter-room');
    const pick = { levels: [other.levels[0].id], episodes: [], sequences: [], documents: [] };
    expect(await s.importParts({ project: other, files: new Map(), repairs: [] }, pick)).toBe(0);
    expect(s.getState().project).toBe(p);
    // Full, it saves and opens again with every map and no repairs.
    await db.save(p);
    const again = await db.load(p.id);
    expect([again.project.levels.length, again.repairs]).toEqual([MAX_LEVELS, []]);
  });

  test('a project an older version saved with more maps than that still opens whole', () => {
    const p = projectWithMaps(MAX_LEVELS + 5);
    const { project, repairs } = normalizeProject(JSON.parse(serializeProject(p)));
    expect([project.levels.length, repairs]).toEqual([MAX_LEVELS + 5, []]);
  });
});

describe('recovery copies from more than one tab', () => {
  async function twoTabs() {
    const db = await ProjectStore.open('saving-safety', factory);
    const p = createProjectFromTemplate('Two tabs', 'empty');
    await db.save(p);
    const { s: a } = await storeWithDb(db);
    const { s: b } = await storeWithDb(db);
    await a.openProject(p.id);
    await b.openProject(p.id);
    return { db, p, a, b };
  }

  test("each tab's unsaved changes are offered back: one to recover, the next to keep as a project", async () => {
    const { db, p, a, b } = await twoTabs();
    room(a, 2);
    await a.flushAutosave(true);
    await new Promise((r) => setTimeout(r, 5)); // the second copy is the newer one
    room(b, 20);
    await b.flushAutosave(true); // does not write over the first tab's copy
    expect((await db.getAutosaves(p.id)).length).toBe(2);
    // Both tabs crashed. The project is opened again.
    const { s: c } = await storeWithDb(db);
    await c.openProject(p.id);
    const first = c.getState().dialog;
    if (first?.kind !== 'recover') throw new Error('nothing was offered');
    expect(rooms(first.recovered)).toBe('empty wall'); // the newest first
    c.acceptRecovery(first.recovered);
    const second = c.getState().dialog;
    if (second?.kind !== 'recover') throw new Error('the other copy was not offered');
    expect(rooms(second.recovered)).toBe('wall empty');
    // RECOV-LOOP (owner P0, 2026-12-11): each says which of how many it is; the older one, offered after the newer was
    // recovered, can only be kept as a project of its own (never recovered over it).
    expect([first.n, first.of, second.n, second.of, !!first.after, second.after]).toEqual([1, 2, 2, 2, false, true]);
    const kept = await c.keepRecoveryAsCopy();
    expect(rooms((await db.load(kept!)).project)).toBe('wall empty');
    // The open project has the recovered changes, untouched by the copy kept.
    expect([c.getState().project!.id, rooms(c.getState().project!)]).toEqual([p.id, 'empty wall']);
    // RECOV-LOOP: and they are saved (before, they stayed unsaved, so the same window came back at every start).
    await vi.waitFor(() => expect(c.dirty).toBe(false));
    expect(rooms((await db.load(p.id)).project)).toBe('empty wall');
    // Nothing is left to offer again: both copies were answered (one saved, one kept as a project).
    await vi.waitFor(async () => expect((await db.getAutosaves(p.id)).map((x) => rooms(x.project))).toEqual([]));
  });

  test('discarding one copy offers the next; each is kept until it is answered', async () => {
    const { db, p, a, b } = await twoTabs();
    room(a, 2);
    await a.flushAutosave(true);
    await new Promise((r) => setTimeout(r, 5)); // the second copy is the newer one
    room(b, 20);
    await b.flushAutosave(true);
    const { s: c } = await storeWithDb(db);
    await c.openProject(p.id);
    await c.discardRecovery();
    expect((await db.getAutosaves(p.id)).map((x) => rooms(x.project))).toEqual(['wall empty']);
    const next = c.getState().dialog;
    expect(next?.kind === 'recover' && rooms(next.recovered)).toBe('wall empty');
    await c.discardRecovery();
    expect([c.getState().dialog, (await db.getAutosaves(p.id)).length]).toEqual([null, 0]);
  });

  test('recovered changes that began before a later save ask before replacing it', async () => {
    const { db, p, a, b } = await twoTabs();
    room(b, 20);
    await b.flushAutosave(true); // unsaved changes to the first saved version
    room(a, 2);
    expect(await a.save()).toBe(true); // a later save, in the other tab
    // The first tab crashed; the project is opened again and its changes recovered.
    const { s: c } = await storeWithDb(db);
    await c.openProject(p.id);
    const d = c.getState().dialog;
    if (d?.kind !== 'recover') throw new Error('nothing was offered');
    c.acceptRecovery(d.recovered);
    expect(await c.save()).toBe(false);
    expect(c.getState().dialog?.kind).toBe('confirm');
    expect(rooms((await db.load(p.id)).project)).toBe('wall empty');
  });

  test('the saved-elsewhere question: every answer', async () => {
    const results: Record<string, unknown> = {};
    for (const answer of ['copy', 'other', 'mine', 'cancel'] as const) {
      factory = new IDBFactory();
      const { db, p, a, b } = await twoTabs();
      room(a, 2);
      await a.save();
      room(b, 20);
      expect(await b.save()).toBe(false);
      const d = b.getState().dialog;
      if (d?.kind !== 'confirm') throw new Error('no question');
      expect([d.confirmLabel, d.altLabel, d.moreLabel, d.altDanger]).toEqual([
        'Save mine as a copy',
        'Open the other copy (drop mine)',
        'Keep mine (replace the other)',
        true,
      ]);
      if (answer === 'copy') d.onConfirm();
      if (answer === 'other') d.onAlt!();
      if (answer === 'mine') d.onMore!();
      if (answer === 'cancel') b.closeDialog();
      const here = () => b.getState().project!;
      if (answer === 'copy') await vi.waitFor(() => expect(here().id).not.toBe(p.id));
      if (answer === 'other') await vi.waitFor(() => expect(kindAt(here(), 2, 4)).toBe('wall'));
      if (answer === 'mine') await vi.waitFor(() => expect(b.dirty).toBe(false));
      results[answer] = {
        stored: rooms((await db.load(p.id)).project),
        here: rooms(here()),
        same: here().id === p.id,
        dirty: b.dirty,
        projects: (await db.list()).length,
      };
    }
    expect(results).toEqual({
      copy: { stored: 'wall empty', here: 'empty wall', same: false, dirty: false, projects: 2 },
      other: { stored: 'wall empty', here: 'wall empty', same: true, dirty: false, projects: 1 },
      mine: { stored: 'empty wall', here: 'empty wall', same: true, dirty: false, projects: 1 },
      cancel: { stored: 'wall empty', here: 'empty wall', same: true, dirty: true, projects: 1 },
    });
  });

  test('a recovery copy is offered for changes to any part of the project', async () => {
    const base = createProjectFromTemplate('Parts', 'starter-room');
    const sound: AssetMeta = { id: 'snd_mine', name: 'Mine', kind: 'sound', mime: 'audio/wav', size: 4, duration: 1, file: 'snd_mine.1' };
    const changes: Record<string, (p: Project) => Project> = {
      name: (p) => ({ ...p, name: 'Renamed' }),
      settings: (p) => ({ ...p, settings: { ...p.settings, title: 'Another title' } }),
      levels: (p) => ({ ...p, levels: p.levels.map((l, i) => (i ? l : { ...l, name: 'Renamed map' })) }),
      assets: (p) => ({ ...p, assets: [...p.assets, sound] }),
      story: (p) => ({ ...p, story: { ...p.story, speakers: [...p.story.speakers, newSpeaker('Guard')] } }),
      episodes: (p) => ({ ...p, episodes: [...p.episodes, newEpisode('Part one', [p.levels[0].id])] }),
      campaigns: (p) => {
        const e = newEpisode('Part one', [p.levels[0].id]);
        return { ...p, episodes: [...p.episodes, e], campaigns: [...p.campaigns, newCampaign('Main', [e.id])] };
      },
    };
    // Every part of a project is here (a new part needs a line above).
    const parts = Object.keys(base).filter((k) => !['format', 'version', 'id', 'createdAt', 'updatedAt'].includes(k));
    expect(parts.sort()).toEqual(Object.keys(changes).sort());
    const offered: Record<string, boolean> = {};
    for (const [part, change] of Object.entries(changes)) {
      const { s, db } = await storeWithDb();
      const p = { ...structuredClone(base), id: `prj_parts_${part}` };
      await db.save(p);
      await s.openProject(p.id);
      s.edit(`Change ${part}`, change);
      await s.flushAutosave(true);
      const { s: again } = await storeWithDb(db);
      await again.openProject(p.id);
      offered[part] = again.getState().dialog?.kind === 'recover';
    }
    expect(offered).toEqual(Object.fromEntries(Object.keys(changes).map((k) => [k, true])));
  });
});

describe('an AI batch waiting for a call that takes time', () => {
  const scripted = (s: EditorStore, x: number) => s.asScript(() => room(s, x));

  // The owner chose to pause editing during AI batches, 2026-12-07.
  test('the owner draws meanwhile: it is the owner’s, so it waits (refused with a note), never the script’s', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Slow call', 'empty'));
    const h = s.beginBatch('AI: slow');
    s.runBatch(h, () => scripted(s, 2));
    s.markBatchAsync(h);
    // It waits for a call that takes time (as sfm.save() with slow storage): only code running now is the script.
    const slow = s.asScript(() => new Promise((r) => setTimeout(r, 30)), false);
    expect(room(s, 20)).toBe(false);
    await slow;
    s.endBatch(false, h);
    expect([rooms(s.getState().project!), s.getState().past.map((e) => e.label)]).toEqual(['empty empty', []]);
    expect(s.getState().log.some((l) => l.message === '"Draw room" was not done: "AI: slow" is still working. Wait for it to finish, or press Stop.')).toBe(true);
  });

  test('what a script’s slow call changes after it waited is still the script’s', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Art', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    const h = s.beginBatch('AI: art');
    s.markBatchAsync(h);
    const adding = s.asScript(() => s.saveArt({ name: 'Bricks', kind: 'texture', canvas: { width: 4, height: 4 } as HTMLCanvasElement }), false);
    expect(room(s, 20)).toBe(false); // the owner, while the picture is being stored: waits (2026-12-07)
    expect(await adding).not.toBeNull();
    s.endBatch(false, h);
    expect([s.getState().project!.assets.length, rooms(s.getState().project!)]).toEqual([0, 'empty empty']);
  });
});

describe('another project opened while something is being added', () => {
  test('nothing lands in the other project: pictures, sounds, copied assets, brought-in maps', async () => {
    const { s, db } = await storeWithDb();
    const a = createProjectFromTemplate('First', 'starter-room');
    const b = createProjectFromTemplate('Second', 'empty');
    const c = createProjectFromTemplate('Third', 'empty');
    const sound: AssetMeta = { id: 'snd_mine', name: 'Mine', kind: 'sound', mime: 'audio/wav', size: 4, duration: 1, file: 'snd_mine.1' };
    c.assets = [sound];
    for (const x of [a, b, c]) await db.save(x);
    await db.putFiles(c.id, new Map([['snd_mine.1', new Uint8Array([1, 2, 3, 4])]]));
    // A map that uses a picture of its own, to bring in.
    const src = createProjectFromTemplate('Source', 'starter-room');
    const tex: AssetMeta = {
      id: 'tex_mine',
      name: 'Bricks',
      kind: 'texture',
      mime: 'image/png',
      size: 3,
      width: 4,
      height: 4,
      file: 'tex_mine.1',
      category: 'wall',
    };
    src.assets = [tex];
    const f = src.levels[0].floors[0];
    const wall = f.cells.findIndex((x) => x.kind === 'wall');
    src.levels[0].floors[0] = { ...f, cells: f.cells.map((x, i) => (i === wall ? { ...x, wall: tex.id } : x)) };
    const source = { project: src, files: new Map([['tex_mine.1', new Uint8Array([1, 2, 3])]]), repairs: [] };
    const calls: Record<string, () => Promise<unknown>> = {
      picture: () => s.saveArt({ name: 'Bricks', kind: 'texture', canvas: { width: 4, height: 4 } as HTMLCanvasElement }),
      sound: () => s.importSound(new Blob([new Uint8Array([1, 2, 3, 4]) as BlobPart]), 'beep.wav'),
      copied: () => s.copyAssetsFrom(c.id, [sound.id]),
      broughtIn: () => s.importParts(source, { levels: [src.levels[0].id], episodes: [], sequences: [], documents: [] }),
    };
    const out: Record<string, unknown> = {};
    for (const [what, call] of Object.entries(calls)) {
      put(s, a);
      const running = call();
      put(s, b); // the owner opens another project before it is done
      out[what] = { answer: await running, other: s.getState().project === b };
    }
    expect(out).toEqual({
      picture: { answer: null, other: true },
      sound: { answer: null, other: true },
      copied: { answer: 0, other: true },
      broughtIn: { answer: 0, other: true },
    });
  });
});

describe('saving twice', () => {
  test('Save pressed again while a save is being written saves once more after it', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Twice', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    const write = db.saveChecked.bind(db);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let writes = 0;
    db.saveChecked = async (...args: Parameters<ProjectStore['saveChecked']>) => {
      writes++;
      await gate;
      return write(...args);
    };
    room(s, 2);
    const first = s.save();
    room(s, 20);
    const second = s.save();
    const third = s.save(); // pressed once more: the same save after the first
    open();
    expect(await Promise.all([first, second, third])).toEqual([true, true, true]);
    expect([writes, rooms((await db.load(p.id)).project), s.dirty]).toEqual([2, 'wall wall', false]);
  });
});

describe('pictures too big for the app', () => {
  /** The first bytes of a PNG of this size (all the size check reads). */
  const png = (w: number, h: number) => {
    const b = new Uint8Array(33);
    const v = new DataView(b.buffer);
    v.setUint32(0, 0x89504e47);
    v.setUint32(4, 0x0d0a1a0a);
    v.setUint32(8, 13);
    b.set([73, 72, 68, 82], 12);
    v.setUint32(16, w);
    v.setUint32(20, h);
    return b;
  };

  test('are found from the header, for bytes and for a chosen file', async () => {
    expect(await pictureTooBig(png(8193, 1))).toEqual({ w: 8193, h: 1 });
    expect(await pictureTooBig(new Blob([png(1, 8193) as BlobPart]))).toEqual({ w: 1, h: 8193 });
    expect(await pictureTooBig(new Blob([png(8192, 8192) as BlobPart]))).toBeNull();
  });

  test('a backup with one says so when it is imported', async () => {
    const { s } = await storeWithDb();
    const p = createProjectFromTemplate('Huge picture', 'empty');
    p.assets = [{ id: 'tex_huge', name: 'Huge', kind: 'texture', mime: 'image/png', size: 33, width: 64, height: 64, file: 'tex_huge.1', category: 'wall' }];
    const bytes = await buildPackage(p, new Map([['tex_huge.1', png(8193, 1)]]));
    const r = await s.importPackage(new Blob([bytes as BlobPart]), 'huge.sfm');
    expect(r?.repairs.filter((x) => x.includes('"Huge" is 8193 × 1 pixels'))).toHaveLength(1);
  });
});

describe('a save while an AI batch waits', () => {
  const scripted = (s: EditorStore, x: number) => s.asScript(() => room(s, x));

  /**
   * An AI batch draws a room, then saves; the owner tries to draw a room while the save is being written
   * (the owner chose to pause editing during AI batches, 2026-12-07: it waits, refused with a note).
   */
  async function saveDuringBatch() {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Save in a batch', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    const h = s.beginBatch('AI: room and save');
    s.runBatch(h, () => scripted(s, 2));
    s.markBatchAsync(h);
    const saving = s.asScript(() => s.save(), false);
    expect(room(s, 20)).toBe(false); // the owner, while it is being written
    expect(await saving).toBe(true);
    return { s, h };
  }

  test('the batch fails: it is taken back, and undo and redo afterwards change nothing of it', async () => {
    const { s, h } = await saveDuringBatch();
    s.endBatch(false, h);
    const seen = [rooms(s.getState().project!)];
    s.undo();
    seen.push(rooms(s.getState().project!));
    s.redo();
    seen.push(rooms(s.getState().project!));
    expect(seen).toEqual(['empty empty', 'empty empty', 'empty empty']);
    expect(room(s, 20)).toBe(true);
  });

  test('it keeps waiting: Ctrl+Z waits too; Stop takes it back, and the saved version is still what it saved', async () => {
    const { s } = await saveDuringBatch();
    const seen: string[] = [];
    for (const step of ['undo', 'redo'] as const) {
      s[step]();
      seen.push(rooms(s.getState().project!));
    }
    s.stopBatch();
    seen.push(rooms(s.getState().project!));
    expect(seen).toEqual(['wall empty', 'wall empty', 'empty empty']);
    expect(s.dirty).toBe(true); // the saved version has its room: taking it back is a change to save
  });

  test('a signing key kept while it waits: the batch failing still keeps the owner’s room and the key', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Key in a batch', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    const h = s.beginBatch('AI: room');
    s.runBatch(h, () => scripted(s, 2));
    s.markBatchAsync(h);
    expect(room(s, 20)).toBe(false); // the owner's change waits (2026-12-07)
    await s.keepSigningKey(signingKey);
    s.endBatch(false, h);
    expect([rooms(s.getState().project!), s.getState().project!.settings.export.signingKey?.created]).toEqual(['empty empty', signingKey.created]);
    s.undo();
    expect([rooms(s.getState().project!), s.getState().project!.settings.export.signingKey?.created]).toEqual(['empty empty', signingKey.created]);
  });
});

const signingKey: AndroidSigningKey = { privateKey: 'cHJpdmF0ZQ==', publicKey: 'cHVibGlj', certificate: 'Y2VydA==', created: '2026-12-06' };

describe('the Android signing key', () => {
  test('is never written over a save made in another tab: it waits, unsaved, for a save that asks', async () => {
    const db = await ProjectStore.open('saving-safety', factory);
    const p = createProjectFromTemplate('Signed', 'empty');
    await db.save(p);
    const { s: a } = await storeWithDb(db);
    const { s: b } = await storeWithDb(db);
    await a.openProject(p.id);
    await b.openProject(p.id);
    room(b, 20);
    expect(await b.save()).toBe(true); // the other tab saves
    await a.keepSigningKey(signingKey); // this tab's first APK export
    const stored = (await db.load(p.id)).project;
    expect([rooms(stored), stored.settings.export.signingKey ?? null]).toEqual(['empty wall', null]);
    expect([a.dirty, a.getState().project!.settings.export.signingKey?.created]).toEqual([true, signingKey.created]);
    expect(await a.save()).toBe(false); // asks which version to keep
    expect(a.getState().dialog?.kind).toBe('confirm');
  });

  test('with no other save, it is saved at once, and a later save is not taken for another tab’s', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Signed', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    await s.keepSigningKey(signingKey);
    expect([(await db.load(p.id)).project.settings.export.signingKey?.created, s.dirty]).toEqual([signingKey.created, false]);
    room(s, 2);
    expect(await s.save()).toBe(true);
  });
});

describe('things that finish while the owner holds the mouse', () => {
  test('pictures, sounds, copied assets and brought-in maps are added when the stroke ends, not dropped', async () => {
    const { s, db } = await storeWithDb();
    const a = createProjectFromTemplate('First', 'starter-room');
    const c = createProjectFromTemplate('Third', 'empty');
    const sound: AssetMeta = { id: 'snd_mine', name: 'Mine', kind: 'sound', mime: 'audio/wav', size: 4, duration: 1, file: 'snd_mine.1' };
    c.assets = [sound];
    for (const x of [a, c]) await db.save(x);
    await db.putFiles(c.id, new Map([['snd_mine.1', new Uint8Array([1, 2, 3, 4])]]));
    await s.openProject(a.id);
    const src = createProjectFromTemplate('Source', 'starter-room');
    const calls: Record<string, () => Promise<unknown>> = {
      picture: () => s.saveArt({ name: 'Bricks', kind: 'texture', canvas: { width: 4, height: 4 } as HTMLCanvasElement }),
      sound: () => s.importSound(new Blob([new Uint8Array([1, 2, 3, 4]) as BlobPart]), 'beep.wav'),
      copied: () => s.copyAssetsFrom(c.id, [sound.id]),
      broughtIn: () =>
        s.importParts({ project: src, files: new Map(), repairs: [] }, { levels: [src.levels[0].id], episodes: [], sequences: [], documents: [] }),
    };
    const out: Record<string, unknown> = {};
    for (const [what, call] of Object.entries(calls)) {
      const before = s.getState().project!;
      s.beginStroke('Paint floor'); // the owner holds the mouse
      const running = call();
      await new Promise((r) => setTimeout(r, 80));
      const whileDrawing = s.getState().project === before;
      s.endStroke();
      const answer = await running;
      const now = s.getState().project!;
      out[what] = {
        whileDrawing,
        done: answer !== null && answer !== 0,
        added: now.assets.length + now.levels.length > before.assets.length + before.levels.length,
      };
    }
    const fine = { whileDrawing: true, done: true, added: true };
    expect(out).toEqual({ picture: fine, sound: fine, copied: fine, broughtIn: fine });
  });
});

describe('a second request while an AI batch waits', () => {
  test('one that does not wait is its own undo step, kept when the waiting batch fails', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Two requests', 'empty'));
    const h = s.beginBatch('AI: request one');
    s.runBatch(h, () => s.asScript(() => room(s, 2)));
    s.markBatchAsync(h);
    const two = s.runApart('AI: request two', () => s.asScript(() => room(s, 20)));
    expect(two.before).not.toBeNull();
    s.endBatch(false, h); // request one fails
    expect([rooms(s.getState().project!), s.getState().past.map((e) => e.label)]).toEqual(['empty wall', ['AI: request two']]);
    s.undo();
    expect(rooms(s.getState().project!)).toBe('empty empty');
  });

  test('one that fails, or returns a promise, is taken back', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Two requests', 'empty'));
    const h = s.beginBatch('AI: request one');
    s.markBatchAsync(h);
    expect(() =>
      s.runApart('AI: fails', () => {
        room(s, 20);
        throw new Error('no');
      }),
    ).toThrow('no');
    const r = s.runApart(
      'AI: waits',
      () => {
        room(s, 20);
        return Promise.resolve(1);
      },
      (out) => out instanceof Promise,
    );
    expect([r.refused, rooms(s.getState().project!), s.getState().past.length]).toEqual([true, 'empty empty', 0]);
  });
});

describe('browser storage still opening', () => {
  test('a project made meanwhile waits for it', async () => {
    const s = new EditorStore();
    const db = await ProjectStore.open('saving-safety', factory);
    setTimeout(() => ((s as unknown as { db: ProjectStore }).db = db), 150);
    await s.createProject('Early', 'empty');
    expect(s.getState().project?.name).toBe('Early');
    expect((await db.list()).map((x) => x.name)).toEqual(['Early']);
  });

  test('when it cannot open, the reason is given', async () => {
    const s = new EditorStore();
    const inner = s as unknown as { state: EditorState };
    inner.state = { ...inner.state, ready: true };
    await expect(s.createProject('Never', 'empty')).rejects.toThrow(/Browser storage is not available/);
  });

  // TSAVE-4: storage open, its list of projects not read yet. sfm.openProject waited only for storage, then waited
  // again at once, and again, with no pause: the list was never read and the tab stopped answering.
  test('storageReady waits for the list of projects too, not only for storage to open', async () => {
    const { s } = await storeWithDb();
    const inner = s as unknown as { state: EditorState; set: (p: Partial<EditorState>) => void };
    expect(inner.state.ready).toBe(false);
    let done = false;
    const waiting = s.storageReady().then(() => (done = true));
    await new Promise((r) => setTimeout(r, 200));
    expect(done).toBe(false);
    inner.set({ ready: true });
    await waiting;
    expect(done).toBe(true);
  });

  test('storageReady gives the reason when the list of projects never comes', async () => {
    const { s } = await storeWithDb();
    await expect(s.storageReady(300)).rejects.toThrow(/did not open within/);
  });
});

describe('picture sizes from the header', () => {
  test('a GIF frame reaching past its screen counts', async () => {
    // GIF89a, a 10 × 10 screen, then one 8193 × 1 frame.
    const gif = new Uint8Array([
      ...[0x47, 0x49, 0x46, 0x38, 0x39, 0x61],
      ...[10, 0, 10, 0, 0, 0, 0],
      ...[0x2c, 0, 0, 0, 0, 0x01, 0x20, 1, 0, 0],
      ...[2, 2, 0x4c, 0x01, 0],
      0x3b,
    ]);
    expect(await pictureTooBig(gif)).toEqual({ w: 8193, h: 10 });
  });

  test('an AVIF says its size in its meta box (and only there)', async () => {
    const box = (type: string, body: number[]) => {
      const size = 8 + body.length;
      return [(size >>> 24) & 255, (size >>> 16) & 255, (size >>> 8) & 255, size & 255, ...[...type].map((ch) => ch.charCodeAt(0)), ...body];
    };
    const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
    const ftyp = box(
      'ftyp',
      [...'avif']
        .map((ch) => ch.charCodeAt(0))
        .concat(
          u32(0),
          [...'avif'].map((ch) => ch.charCodeAt(0)),
        ),
    );
    const meta = box('meta', [...u32(0), ...box('ispe', [...u32(0), ...u32(9000), ...u32(100)])]);
    // Picture data that happens to hold the same letters: not read.
    const mdat = box('mdat', [...'ispe'].map((ch) => ch.charCodeAt(0)).concat(u32(0), u32(99999), u32(99999)));
    expect(await pictureTooBig(new Uint8Array([...ftyp, ...meta, ...mdat]))).toEqual({ w: 9000, h: 100 });
    const small = box('meta', [...u32(0), ...box('ispe', [...u32(0), ...u32(640), ...u32(480)])]);
    expect(await pictureTooBig(new Uint8Array([...ftyp, ...small, ...mdat]))).toBeNull();
  });
});

/** Wait (up to two seconds) until `ok()` is true. */
async function until(ok: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 10));
}

describe('the open project replaced by another version while an AI batch waits', () => {
  for (const ending of ['fails', 'succeeds'] as const)
    test(`"Open the other copy (drop mine)", then the batch ${ending}: the other tab's room stays, and nothing is saved over it`, async () => {
      const db = await ProjectStore.open('saving-safety', factory);
      const p = createProjectFromTemplate('Replaced', 'empty');
      await db.save(p);
      const { s: a } = await storeWithDb(db);
      const { s: b } = await storeWithDb(db);
      await a.openProject(p.id);
      await b.openProject(p.id);
      const h = a.beginBatch('AI: request');
      a.runBatch(h, () => a.asScript(() => room(a, 2)));
      a.markBatchAsync(h);
      room(b, 20);
      expect(await b.save()).toBe(true); // the other tab saves
      expect(await a.save()).toBe(false); // this tab is asked
      (a.getState().dialog as { onAlt: () => void }).onAlt(); // "Open the other copy (drop mine)"
      await until(() => rooms(a.getState().project!) === 'empty wall');
      a.endBatch(ending === 'succeeds', h);
      const seen = [rooms(a.getState().project!)];
      a.undo();
      seen.push(rooms(a.getState().project!));
      expect(await a.save()).toBe(true);
      seen.push(rooms((await db.load(p.id)).project));
      expect(seen).toEqual(['empty wall', 'empty wall', 'empty wall']);
    });

  test('a backup imported with Replace while it waits (the project closed without saving first): the import stays', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('Replaced by import', 'empty');
    await db.save(p);
    const { s: other } = await storeWithDb(db);
    put(other, p);
    room(other, 20);
    const backup = await buildPackage(other.getState().project!, new Map());
    await s.openProject(p.id);
    const h = s.beginBatch('AI: request');
    s.runBatch(h, () => s.asScript(() => room(s, 2)));
    s.markBatchAsync(h);
    s.closeProject();
    await (s.getState().dialog as unknown as { onAlt: () => Promise<void> }).onAlt(); // "Don't Save"
    expect(s.getState().project).toBeNull();
    expect(await s.importPackage(new Blob([backup as BlobPart]), 'backup.sfm', { open: true })).toBeNull();
    (s.getState().dialog as { onReplace: () => void }).onReplace();
    await until(() => !!s.getState().project && rooms(s.getState().project!) === 'empty wall');
    s.endBatch(false, h);
    const seen = [rooms(s.getState().project!), s.dirty];
    s.undo();
    seen.push(rooms(s.getState().project!));
    expect(seen).toEqual(['empty wall', false, 'empty wall']);
  });
});

describe('two tabs saving at the same moment', () => {
  test('one is saved, the other is asked, and nothing is lost (20 times)', async () => {
    const db = await ProjectStore.open('saving-safety', factory);
    const out: string[] = [];
    for (let i = 0; i < 20; i++) {
      const p = createProjectFromTemplate(`Same moment ${i}`, 'empty');
      await db.save(p);
      const { s: a } = await storeWithDb(db);
      const { s: b } = await storeWithDb(db);
      await a.openProject(p.id);
      await b.openProject(p.id);
      room(a, 2);
      room(b, 20);
      const [ra, rb] = await Promise.all([a.save(), b.save()]);
      const [won, lost] = ra ? [a, b] : [b, a];
      const stored = rooms((await db.load(p.id)).project);
      out.push(
        [
          ra !== rb ? 'one saved' : `both ${ra}`,
          stored === rooms(won.getState().project!) ? 'storage has the saved one' : `storage has ${stored}`,
          lost.getState().dialog?.kind === 'confirm' ? 'the other asked' : 'the other not asked',
          lost.dirty && rooms(lost.getState().project!) !== stored ? 'its room still open' : 'its room lost',
        ].join(', '),
      );
    }
    expect(new Set(out)).toEqual(new Set(['one saved, storage has the saved one, the other asked, its room still open']));
  });
});

describe('a window that finishes its work after an await', () => {
  test('closes only itself: never a drawing opened meanwhile', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Windows', 'empty'));
    s.openDialog({ kind: 'copy-assets' });
    const mine = s.getState().dialog;
    s.closeDialog(); // Esc while it works
    s.openDialog({ kind: 'pixel-art', art: 'texture' }); // a drawing is started
    const drawing = s.getState().dialog;
    s.closeDialogIf(mine); // the copy finishes
    expect(s.getState().dialog).toBe(drawing);
  });

  test('an import that asks nothing does not close a drawing opened while the file was read', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Windows', 'empty'));
    const bytes = await buildPackage(createProjectFromTemplate('Brought', 'empty'), new Map());
    const importing = s.importPackage(new Blob([bytes as BlobPart]), 'brought.sfm');
    s.openDialog({ kind: 'pixel-art', art: 'texture' });
    const drawing = s.getState().dialog;
    expect(await importing).not.toBeNull();
    expect(s.getState().dialog).toBe(drawing);
  });

  test('a notice for work that finished late waits over any window, which comes back with what was done in it', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Windows', 'empty'));
    s.openDialog({ kind: 'story-doc', id: 'doc_1' }); // a story document being typed
    const doc = s.getState().dialog;
    s.noticeOver('The picture was not opened', 'Close that window, then import the picture again.');
    expect([s.getState().dialog?.kind, s.getState().dialogBehind]).toEqual(['notice', doc]);
    s.closeDialog();
    expect(s.getState().dialog).toBe(doc);
    // A question over a drawing: neither is replaced; it is only said.
    s.openDialog({ kind: 'pixel-art', art: 'texture' });
    s.openDialog({ kind: 'notice', title: 'Unsaved changes', message: '…' });
    const [question, drawing] = [s.getState().dialog, s.getState().dialogBehind];
    s.noticeOver('Late', 'The picture was not opened.');
    expect([s.getState().dialog, s.getState().dialogBehind]).toEqual([question, drawing]);
    expect(s.getState().log.at(-1)?.message).toBe('Late: The picture was not opened.');
  });

  test('a file read to bring in parts opens only where it was chosen: a window opened meanwhile stays', async () => {
    const { s } = await storeWithDb();
    put(s, createProjectFromTemplate('Windows', 'empty'));
    const bytes = await buildPackage(createProjectFromTemplate('Brought', 'empty'), new Map());
    const reading = s.importPartsFile(new Blob([bytes as BlobPart]), 'brought.sfm');
    s.openDialog({ kind: 'sprite-sheet', source: {} as HTMLCanvasElement, name: 'My walking man' } as Parameters<EditorStore['openDialog']>[0]);
    const sheet = s.getState().dialog;
    await reading;
    expect([s.getState().dialog?.kind, s.getState().dialogBehind]).toEqual(['notice', sheet]);
    s.closeDialog();
    expect(s.getState().dialog).toBe(sheet);
    // Chosen with no window open, nothing opened meanwhile: it opens.
    s.closeDialog();
    await s.importPartsFile(new Blob([bytes as BlobPart]), 'brought.sfm');
    expect(s.getState().dialog?.kind).toBe('import-parts');
  });
});

describe('a JPEG with stray bytes before its frame header', () => {
  test('its size is still read', async () => {
    const jpeg = new Uint8Array([
      ...[0xff, 0xd8],
      ...[0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00],
      ...[0x00, 0x00], // stray bytes
      ...[0xff, 0xff], // fill
      ...[0xff, 0xc0, 0x00, 0x11, 0x08, 0x00, 0x10, 0x20, 0x01, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01],
      ...[0xff, 0xd9],
    ]);
    expect(await pictureTooBig(jpeg)).toEqual({ w: 8193, h: 16 });
  });
});

describe('Recover while an AI request waits', () => {
  /** A tab left a room at (20, 2) unsaved and crashed; this tab opens the project, and a request tries to draw at (2, 2) while asked, and waits. */
  async function recoverWhileWaiting() {
    const db = await ProjectStore.open('saving-safety', factory);
    const p = createProjectFromTemplate('Recover while waiting', 'empty');
    await db.save(p);
    const { s: crashed } = await storeWithDb(db);
    await crashed.openProject(p.id);
    room(crashed, 20);
    await crashed.flushAutosave(true);
    const { s } = await storeWithDb(db);
    await s.openProject(p.id);
    const d = s.getState().dialog;
    if (d?.kind !== 'recover') throw new Error('nothing was offered');
    const h = s.beginBatch('AI: request');
    const drew = s.runBatch(h, () => s.asScript(() => room(s, 2)));
    s.markBatchAsync(h);
    s.acceptRecovery(d.recovered);
    return { s, h, db, p, drew };
  }
  const walk = (s: EditorStore) => {
    const seen = [rooms(s.getState().project!)];
    for (const step of ['undo', 'redo', 'undo', 'redo'] as const) {
      s[step]();
      seen.push(rooms(s.getState().project!));
    }
    return seen;
  };

  test('it fails: undo and redo never bring its room back, and a save keeps the recovered changes', async () => {
    const { s, h, db, p, drew } = await recoverWhileWaiting();
    expect(drew, 'nothing changes the version that may be replaced while the owner is asked').toBe(false);
    // Recovering replaced the version it began on: what it does next is refused until it ends.
    expect([s.replacedBatch, s.asScript(() => room(s, 2))]).toEqual(['AI: request', false]);
    s.endBatch(false, h);
    expect(s.replacedBatch).toBe(null);
    expect(walk(s)).toEqual(['empty wall', 'empty empty', 'empty wall', 'empty empty', 'empty wall']);
    expect(await s.save()).toBe(true);
    expect(rooms((await db.load(p.id)).project)).toBe('empty wall');
  });

  test('it succeeds: the recovered changes stay, and it has no undo step in the recovered version', async () => {
    const { s, h } = await recoverWhileWaiting();
    expect(s.asScript(() => room(s, 2))).toBe(false);
    s.endBatch(true, h);
    expect(walk(s)).toEqual(['empty wall', 'empty empty', 'empty wall', 'empty empty', 'empty wall']);
    expect(s.getState().past.map((e) => e.label)).toEqual(['Recover unsaved changes']);
  });
});

describe('the signing key and a save in one tab', () => {
  /** Holds back this store's checked writes until open() (a slow disk). */
  function slowWrites(db: ProjectStore) {
    const write = db.saveChecked.bind(db);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    db.saveChecked = async (...args: Parameters<ProjectStore['saveChecked']>) => {
      await gate;
      return write(...args);
    };
    return () => open();
  }

  test('a save asked for while the key is being written is not taken for another tab’s', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('One tab', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    room(s, 20); // unsaved
    const open = slowWrites(db);
    const keeping = s.keepSigningKey(signingKey);
    const saving = s.save();
    await new Promise((r) => setTimeout(r, 20));
    open();
    await keeping;
    expect([await saving, s.getState().dialog?.kind ?? null, s.dirty]).toEqual([true, null, false]);
    const stored = (await db.load(p.id)).project;
    expect([rooms(stored), stored.settings.export.signingKey?.created]).toEqual(['empty wall', signingKey.created]);
  });

  test('a save asked for first, then the key: both are saved, with no question', async () => {
    const { s, db } = await storeWithDb();
    const p = createProjectFromTemplate('One tab', 'empty');
    await db.save(p);
    await s.openProject(p.id);
    room(s, 20);
    const open = slowWrites(db);
    const saving = s.save();
    const keeping = s.keepSigningKey(signingKey);
    await new Promise((r) => setTimeout(r, 20));
    open();
    expect(await saving).toBe(true);
    await keeping;
    const stored = (await db.load(p.id)).project;
    expect([s.getState().dialog?.kind ?? null, rooms(stored), stored.settings.export.signingKey?.created]).toEqual([null, 'empty wall', signingKey.created]);
    expect(s.dirty, 'both are saved: nothing is left unsaved').toBe(false);
  });

  test('another tab saving while the key is being written is still asked about', async () => {
    const dbA = await ProjectStore.open('saving-safety', factory);
    const dbB = await ProjectStore.open('saving-safety', factory);
    const p = createProjectFromTemplate('Two tabs', 'empty');
    await dbA.save(p);
    const { s: a } = await storeWithDb(dbA);
    const { s: b } = await storeWithDb(dbB);
    await a.openProject(p.id);
    await b.openProject(p.id);
    room(a, 2);
    const open = slowWrites(dbA);
    const keeping = a.keepSigningKey(signingKey);
    const saving = a.save();
    room(b, 20);
    expect(await b.save()).toBe(true); // the other tab, meanwhile
    open();
    await keeping;
    expect([await saving, a.getState().dialog?.kind]).toEqual([false, 'confirm']);
    const stored = (await dbA.load(p.id)).project;
    expect([rooms(stored), stored.settings.export.signingKey ?? null]).toEqual(['empty wall', null]);
    expect([rooms(a.getState().project!), a.getState().project!.settings.export.signingKey?.created]).toEqual(['wall empty', signingKey.created]);
  });
});

describe('BMP sizes', () => {
  const bmp = (header: number, w: number, h: number) => {
    const b = new Uint8Array(14 + header);
    const v = new DataView(b.buffer);
    b.set([0x42, 0x4d]);
    v.setUint32(14, header, true);
    if (header === 12) {
      v.setUint16(18, w, true);
      v.setUint16(20, h, true);
    } else {
      v.setInt32(18, w, true);
      v.setInt32(22, h, true);
    }
    return b;
  };
  test('an old OS/2 BMP (16-bit sizes) and a Windows one (32-bit, drawn top down) give their real size', async () => {
    expect(await pictureTooBig(bmp(12, 9000, 10))).toEqual({ w: 9000, h: 10 });
    expect(await pictureTooBig(bmp(12, 640, 480))).toBeNull();
    expect(await pictureTooBig(bmp(40, 9000, -10))).toEqual({ w: 9000, h: 10 });
  });
});

describe('a batch is bound to the project it began on', () => {
  /** Projects A and B; A is open, and a request draws a room at (2, 2) in it and waits. */
  async function waitingInA() {
    const { s, db } = await storeWithDb();
    const a = createProjectFromTemplate('A', 'empty');
    const b = createProjectFromTemplate('B', 'empty');
    await db.save(a);
    await db.save(b);
    await s.openProject(a.id);
    const h = s.beginBatch('AI: request');
    s.runBatch(h, () => s.asScript(() => room(s, 2)));
    s.markBatchAsync(h);
    return { s, db, a, b, h };
  }

  for (const ok of [false, true])
    test(`another project opened while it waits: nothing more it does goes into it, and it ${ok ? 'succeeding' : 'failing'} changes nothing there`, async () => {
      const { s, b, h } = await waitingInA();
      await s.openProject(b.id);
      expect(s.replacedBatch).toBe('AI: request');
      expect(
        s.asScript(() => room(s, 2)),
        'refused: its project was replaced',
      ).toBe(false);
      expect(room(s, 20), 'the owner works on').toBe(true);
      s.endBatch(ok, h);
      const p = s.getState().project!;
      expect([p.name, rooms(p), s.getState().past.map((e) => e.label)]).toEqual(['B', 'empty wall', ['Draw room']]);
      s.undo();
      expect(rooms(s.getState().project!)).toBe('empty empty');
      // Once it has ended, scripts change the project again.
      expect([s.replacedBatch, s.asScript(() => room(s, 2))]).toEqual([null, true]);
    });

  test('the project opened again from storage, or closed: it ends there too', async () => {
    const { s, a, h } = await waitingInA();
    await s.save(); // its room is saved with the project
    s.closeProject();
    expect([s.getState().project, s.replacedBatch]).toEqual([null, 'AI: request']);
    await s.openProject(a.id);
    expect(s.asScript(() => room(s, 20))).toBe(false);
    s.endBatch(false, h);
    expect([rooms(s.getState().project!), s.dirty]).toEqual(['wall empty', false]);
  });
});

describe('a waiting batch that fails is taken out by what was done, not by what the cells hold', () => {
  const aiRoom = { x: 2, y: 3, w: 8, h: 6 };
  const ownerRoom = { x: 6, y: 4, w: 8, h: 6 };
  const grid = (p: Project) => {
    const f = p.levels[0].floors[0];
    const out: string[] = [];
    for (let y = 2; y <= 10; y++) {
      let row = '';
      for (let x = 1; x <= 15; x++) {
        const k = f.cells[y * f.width + x].kind;
        row += k === 'empty' ? '.' : k[0];
      }
      out.push(row);
    }
    return out;
  };
  /** The AI's room waits; the owner draws a room over part of it (its walls go only where the map was empty). */
  async function overlapping(owner: (s: EditorStore) => void) {
    const p = createProjectFromTemplate('Overlap', 'empty');
    const { s: t } = await storeWithDb();
    put(t, p);
    owner(t);
    const alone = grid(t.getState().project!);
    const { s } = await storeWithDb();
    put(s, p);
    const h = s.beginBatch('AI: request');
    s.runBatch(h, () => s.asScript(() => s.editFloor('Draw room', (f) => createRoom(f, aiRoom, look))));
    s.markBatchAsync(h);
    owner(s);
    return { s, h, alone, empty: grid(p) };
  }
  const drawRoom = (s: EditorStore) => s.editFloor('Draw room', (f) => createRoom(f, ownerRoom, look));
  const strokeRoom = (s: EditorStore) => {
    s.beginStroke('Paint');
    s.strokeFloor((f) => createRoom(f, ownerRoom, look));
    s.endStroke();
  };

  // The owner chose to pause editing during AI batches, 2026-12-07: what they try over the AI's room waits.
  let tex = 'floor_concrete';
  const paint = (s: EditorStore) =>
    s.editFloor('Paint floor', (f) => ({
      ...f,
      cells: f.cells.map((c, n) => (n === 5 * f.width + 5 || n === 6 * f.width + 12 ? { ...c, kind: 'floor' as const, floor: tex } : c)),
    }));
  for (const [how, owner] of [
    ['a room', drawRoom],
    ['a stroke', strokeRoom],
    ['a paint', paint],
  ] as const)
    test(`the owner's ${how} over the AI's room waits (a note says so); the AI fails: the map is as before it, through undo and redo`, async () => {
      const { s, h, empty } = await overlapping(owner);
      const ai = grid(s.getState().project!);
      expect(ai.join('')).toContain('w');
      expect(s.getState().log.at(-1)?.message).toMatch(/was not done: "AI: request" is still working/);
      s.endBatch(false, h);
      const seen = [grid(s.getState().project!)];
      s.undo();
      seen.push(grid(s.getState().project!));
      s.redo();
      seen.push(grid(s.getState().project!));
      expect(seen).toEqual([empty, empty, empty]);
    });

  test("the AI succeeds: its room is one undo step; the owner's room drawn meanwhile waited, so nothing is mixed into it", async () => {
    const { s, h, empty } = await overlapping(drawRoom);
    const ai = grid(s.getState().project!);
    s.endBatch(true, h);
    const seen = [grid(s.getState().project!)];
    for (const step of ['undo', 'redo'] as const) {
      s[step]();
      seen.push(grid(s.getState().project!));
    }
    expect(seen).toEqual([ai, empty, ai]);
    tex = 'floor_wood';
    expect(paint(s)).toBe(true); // editing works again
  });

  test('layOver makes a change again whatever is there, and says where something else had changed it first', () => {
    const before = { cells: [{ k: 'a' }, { k: 'b' }], things: [{ id: 't1', x: 1 }], name: 'x' };
    const after = {
      cells: [before.cells[0], { k: 'B' }],
      things: [
        { id: 't1', x: 2 },
        { id: 't2', x: 5 },
      ],
      name: 'x',
    };
    let clashes = 0;
    const now = { cells: [{ k: 'z' }, { k: 'y' }], things: [{ id: 't0', x: 0 }], name: 'n' };
    const out = layOver(before, after, now, () => clashes++);
    // Cell 1 and t1 were changed by the step; t1 is not in `now` (something else took it out first): it comes back, and that is said.
    expect(out).toEqual({
      cells: [{ k: 'z' }, { k: 'B' }],
      things: [
        { id: 't1', x: 2 },
        { id: 't2', x: 5 },
        { id: 't0', x: 0 },
      ],
      name: 'n',
    });
    expect(clashes).toBe(2);
    expect([alike(out, structuredClone(out)), alike(out, { ...out, name: 'm' })]).toEqual([true, false]);
  });
});

// SAV-38: the saving critic's mutants E11, E13 and U15 survived the builders' tests (E9 and E10 were caught
// only by the critic's held-out browser tests): each is now caught here.
describe('SAV-38: what the saving mutants showed was untested', () => {
  test('E13: a request waits before changing anything; the owner saves; it then draws and fails: the project is as saved, not unsaved', async () => {
    const { s, db } = await storeWithDb();
    const a = createProjectFromTemplate('A', 'empty');
    await db.save(a);
    await s.openProject(a.id);
    const h = s.beginBatch('AI: request');
    s.markBatchAsync(h);
    // The owner's own edits are held back while it waits; Ctrl+S is not.
    expect(room(s, 20)).toBe(false);
    expect(await s.save()).toBe(true);
    const saved = s.getState().project!;
    expect([s.dirty, s.getState().savedProject === saved]).toEqual([false, true]);
    expect(s.runBatch(h, () => s.asScript(() => room(s, 2)))).toBe(true);
    expect(s.dirty).toBe(true);
    s.endBatch(false, h);
    // Taken back to what was saved: the saved object itself, so nothing reads as unsaved.
    expect([rooms(s.getState().project!), s.getState().project === saved, s.dirty]).toEqual(['empty empty', true, false]);
  });

  test('E11: a change that would go into a batch begun on another project ends that batch instead (and a script is refused)', async () => {
    const { s } = await storeWithDb();
    const a = createProjectFromTemplate('A', 'empty');
    const b = createProjectFromTemplate('B', 'empty');
    put(s, a);
    const h = s.beginBatch('AI: request');
    s.runBatch(h, () => s.asScript(() => room(s, 2)));
    s.markBatchAsync(h);
    // Project B put in without the usual way of opening one (which ends the batch first): the backstop in edit.
    put(s, b);
    expect(s.asScript(() => room(s, 2)), 'a script call never lands in a project its batch did not begin on').toBe(false);
    expect(rooms(s.getState().project!)).toBe('empty empty');
    // The batch is over for B: the owner's change is its own undo step.
    expect(room(s, 20)).toBe(true);
    expect(s.getState().past.map((e) => e.label)).toEqual(['Draw room']);
  });

  test('U15: laying a change over a value something else changed first says so (and the change wins)', () => {
    let clashes = 0;
    expect(layOver({ n: 1, m: 1 }, { n: 2, m: 1 }, { n: 3, m: 5 }, () => clashes++)).toEqual({ n: 2, m: 5 });
    expect(clashes).toBe(1);
    // Untouched by anything else: no note.
    expect(layOver({ n: 1 }, { n: 2 }, { n: 1 }, () => clashes++)).toEqual({ n: 2 });
    expect(clashes).toBe(1);
  });
});
