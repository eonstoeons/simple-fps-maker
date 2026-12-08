/**
 * CKGEN (owner checkpoint spec Blocks 5-6): the checkpoint behavior choice through the generators' API and the
 * project: set when asked, left as it is when not, never by the Randomizer, refused for deathmatch, team and horde;
 * switching it never moves, renumbers or replaces a checkpoint; it survives save and reopen, a copy and an export, and
 * an old project opens as Normal.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { store, type EditorState } from '../../editor/store';
import { automation as sfm } from '../../api/automation';
import { exportedProject } from '../../editor/releases';
import { createProjectFromTemplate } from '../templates';
import { normalizeProject } from '../normalize';
import { checkpointsOf } from '../checkpoints';
import { respawnOf, withRespawn } from './respawn';
import type { Project } from '../types';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};

function fresh(): void {
  const p = createProjectFromTemplate('Respawn', 'empty');
  inner().state = {
    ...inner().state,
    screen: 'editor',
    project: p,
    savedProject: p,
    levelId: p.levels[0].id,
    floorId: p.levels[0].floors[0].id,
    past: [],
    future: [],
  };
}
const project = (): Project => store.getState().project!;
const reopen = (p: Project): Project => normalizeProject(JSON.parse(JSON.stringify(p))).project;
const cps = (p: Project) =>
  p.levels.flatMap((l) => checkpointsOf(l).map((c) => `${l.id}/${c.thing.id}@${c.floor}:${c.thing.x},${c.thing.y},${c.thing.angle}#${c.n}`)).sort();

beforeEach(fresh);

describe('checkpoint behavior: Normal Checkpoints or Persistent World Respawn', () => {
  it('a new project is Normal; generateMap sets it when asked and leaves it when not', () => {
    expect(respawnOf(project())).toBe('normal');
    const a = sfm.generateMap({ mode: 'campaign', size: 'small', code: 'CKRSP-001', music: false, checkpointRespawn: 'persistent' });
    expect(a?.ok).toBe(true);
    expect(project().settings.checkpointRespawn).toBe('persistent');
    sfm.generateMap({ mode: 'campaign', size: 'small', code: 'CKRSP-002', music: false });
    expect(respawnOf(project())).toBe('persistent');
    sfm.generateMap({ mode: 'coop', size: 'small', code: 'CKRSP-003', music: false, checkpointRespawn: 'normal' });
    expect(project().settings.checkpointRespawn).toBeUndefined();
  }, 120000);

  it('refuses a wrong value, and refuses it for deathmatch, team and horde maps', () => {
    expect(() => sfm.generateMap({ mode: 'campaign', checkpointRespawn: 'always' as never })).toThrow(/checkpointRespawn must be 'normal' or 'persistent'/);
    for (const mode of ['deathmatch', 'team', 'horde'] as const)
      expect(() => sfm.generateMap({ mode, checkpointRespawn: 'persistent' })).toThrow(/campaign and co-op/);
    expect(() => sfm.randomMap({ mode: 'horde', checkpointRespawn: 'persistent' })).toThrow(/campaign and co-op/);
    expect(respawnOf(project())).toBe('normal');
  });

  it('the Randomizer never turns it on', () => {
    for (let k = 0; k < 3; k++) sfm.randomMap({ mode: 'campaign', code: `CKRSP-R0${k}`, music: false, locks: { size: 'small' } });
    expect(respawnOf(project())).toBe('normal');
    sfm.randomMap({ mode: 'campaign', code: 'CKRSP-R09', music: false, locks: { size: 'small' }, checkpointRespawn: 'persistent' });
    expect(respawnOf(project())).toBe('persistent');
  }, 180000);

  it('switching it after generating leaves every checkpoint as it was (place, number, id); one undo step', () => {
    sfm.generateMap({ mode: 'campaign', size: 'medium', code: 'CKRSP-004', music: false, checkpoints: 'many' });
    const before = cps(project());
    expect(before.length).toBeGreaterThan(0);
    const steps = store.getState().past.length;
    sfm.setGameSettings({ checkpointRespawn: 'persistent' });
    expect(cps(project())).toEqual(before);
    expect(store.getState().past.length).toBe(steps + 1);
    sfm.setGameSettings({ checkpointRespawn: 'normal' });
    expect(cps(project())).toEqual(before);
    sfm.undo();
    expect(respawnOf(project())).toBe('persistent');
  }, 120000);

  it('survives save and reopen, a copy and an export; an old project opens as Normal', () => {
    const p = withRespawn(project(), 'persistent');
    expect(reopen(p).settings.checkpointRespawn).toBe('persistent');
    // A copy (the store's duplicate writes the same project under a new id and name).
    expect(reopen({ ...p, id: `${p.id}-copy`, name: `${p.name} (copy)` }).settings.checkpointRespawn).toBe('persistent');
    // The exported game's project, and that opened again.
    const out = exportedProject(p, null).project;
    expect(out.settings.checkpointRespawn).toBe('persistent');
    expect(reopen(out).settings.checkpointRespawn).toBe('persistent');
    // A project saved before the setting existed: Normal, nothing stored.
    const old = JSON.parse(JSON.stringify(project())) as Project;
    delete (old.settings as { checkpointRespawn?: unknown }).checkpointRespawn;
    expect(respawnOf(reopen(old))).toBe('normal');
    expect(reopen(old).settings.checkpointRespawn).toBeUndefined();
    // Only the two values are kept.
    expect(reopen({ ...p, settings: { ...p.settings, checkpointRespawn: 'sometimes' as never } }).settings.checkpointRespawn).toBeUndefined();
  });

  it('withRespawn: the same project when nothing changes; Normal is never stored', () => {
    const p = project();
    expect(withRespawn(p, undefined)).toBe(p);
    expect(withRespawn(p, 'normal')).toBe(p);
    const q = withRespawn(p, 'persistent');
    expect(q.settings.checkpointRespawn).toBe('persistent');
    expect('checkpointRespawn' in withRespawn(q, 'normal').settings).toBe(false);
  });
});
