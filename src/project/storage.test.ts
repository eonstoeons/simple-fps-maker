import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { ProjectLoadError, ProjectStore } from './storage';
import { createProjectFromTemplate } from './templates';
import { editFloor } from './maps';
import { createRoom } from './ops';

let store: ProjectStore;
beforeEach(async () => {
  store = await ProjectStore.open('test', new IDBFactory());
});

describe('ProjectStore', () => {
  it('saves, lists and loads projects', async () => {
    const a = createProjectFromTemplate('Alpha', 'starter-room');
    const b = createProjectFromTemplate('Beta', 'two-rooms');
    b.updatedAt = a.updatedAt + 10;
    await store.save(a, 'data:image/png;base64,AAA');
    await store.save(b);
    const list = await store.list();
    expect(list.map((s) => s.name)).toEqual(['Beta', 'Alpha']);
    expect(list[1]).toMatchObject({ levelCount: 1, thumbnail: 'data:image/png;base64,AAA' });
    const { project, repairs } = await store.load(a.id);
    expect(project).toEqual(a);
    expect(repairs).toEqual([]);
  });

  it('keeps the previous save as a backup', async () => {
    const p = createProjectFromTemplate('Backup', 'starter-room');
    await store.save(p);
    const edited = { ...p, name: 'Backup v2', updatedAt: p.updatedAt + 1 };
    await store.save(edited);
    expect((await store.load(p.id)).project.name).toBe('Backup v2');
    expect((await store.loadBackup(p.id)).project.name).toBe('Backup');
  });

  it('keeps autosave apart from the saved project until saved', async () => {
    const p = createProjectFromTemplate('Auto', 'starter-room');
    await store.save(p);
    const lvl = p.levels[0];
    const changed = { ...p, levels: [editFloor(lvl, lvl.floors[0].id, (f) => createRoom(f, { x: 1, y: 1, w: 5, h: 5 }, { wall: 'a', floor: 'b', ceiling: 'c' }))] };
    await store.saveAutosave(changed);
    expect((await store.load(p.id)).project).toEqual(p);
    const auto = await store.getAutosave(p.id);
    expect(auto!.project.levels[0].floors[0].cells[2 * 48 + 2].floor).toBe('b');
    await store.save(changed);
    expect(await store.getAutosave(p.id)).toBeNull();
  });

  it('duplicates with files, renames and deletes', async () => {
    const p = createProjectFromTemplate('Original', 'starter-room');
    await store.save(p);
    await store.putFiles(p.id, new Map([['img_1', new Uint8Array([1, 2])]]));
    const copy = await store.duplicate(p.id, 'Original (copy)');
    expect(copy.id).not.toBe(p.id);
    expect((await store.getFiles(copy.id)).get('img_1')).toEqual(new Uint8Array([1, 2]));
    await store.rename(copy.id, 'Renamed');
    const loaded = (await store.load(copy.id)).project;
    expect(loaded.name).toBe('Renamed');
    expect(loaded.settings.title).toBe('Renamed');
    await store.delete(p.id);
    expect(await store.exists(p.id)).toBe(false);
    expect((await store.getFiles(p.id)).size).toBe(0);
    expect((await store.list()).map((s) => s.name)).toEqual(['Renamed']);
  });

  it('reports missing and damaged projects with backup availability', async () => {
    await expect(store.load('nope')).rejects.toBeInstanceOf(ProjectLoadError);
    const p = createProjectFromTemplate('Damaged', 'starter-room');
    await store.save(p);
    await store.save({ ...p, format: 'garbage' as never });
    const err = await store.load(p.id).catch((e) => e);
    expect(err).toBeInstanceOf(ProjectLoadError);
    expect(err.hasBackup).toBe(true);
    expect((await store.loadBackup(p.id)).project.name).toBe('Damaged');
  });
});
