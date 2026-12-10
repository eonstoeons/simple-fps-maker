/** API-45: createRoom off the map's edge answers false and says why (lastError), and changes nothing. */
import { expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation as sfm } from './automation';
import { createProjectFromTemplate } from '../project/templates';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};

test('createRoom off the map: false, off_map with the map size, nothing changed; on the map: true', () => {
  const p = createProjectFromTemplate('API', 'empty');
  inner().state = { ...inner().state, screen: 'editor', project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id, past: [], future: [] };
  const before = JSON.stringify(store.getState().project);
  const { width } = sfm.getLevel()!;
  for (const [x, y] of [
    [width - 3, 2],
    [-1, 2],
    [2, -4],
  ]) {
    expect(sfm.createRoom(x, y, 6, 6)).toBe(false);
    expect(sfm.lastError()?.code).toBe('off_map');
    expect(sfm.lastError()?.message).toMatch(new RegExp(`${width} ×`));
  }
  expect(JSON.stringify(store.getState().project)).toBe(before);
  expect(sfm.createRoom(2, 2, 6, 6)).toBe(true);
});
