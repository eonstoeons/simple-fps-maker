/**
 * Weapon feel through the automation API: gameSettings() says whether shots kick the view (the project stores only
 * "off"), a weapon's feel changes are kept as the game keeps them (only what changed, in range), anything that is not
 * part of a feel is refused with its name, and a project saved and loaded again keeps all of it.
 */
import { describe, expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation } from './automation';
import { createProjectFromTemplate } from '../project/templates';
import { normalizeProject } from '../project/normalize';

const inner = () => store as unknown as { state: EditorState };
// No pictures to load here (no page).
(store as unknown as { syncArt: () => void }).syncArt = () => {};

function open(): void {
  const p = createProjectFromTemplate('Weapon feel', 'empty');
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
const settings = () => store.getState().project!.settings;

describe('sfm.setGameSettings: view kick and weapon feel', () => {
  test('the view kick is on by default; off and on again; only booleans', () => {
    open();
    expect(automation.gameSettings().viewKick).toBe(true);
    expect('viewKick' in settings()).toBe(false);
    automation.setGameSettings({ viewKick: false });
    expect(automation.gameSettings().viewKick).toBe(false);
    expect(settings().viewKick).toBe(false);
    automation.setGameSettings({ hazardEnemies: false });
    expect(automation.gameSettings().viewKick).toBe(false);
    automation.setGameSettings({ viewKick: true });
    expect('viewKick' in settings()).toBe(false);
    expect(() => automation.setGameSettings({ viewKick: 'no' as unknown as boolean })).toThrow('setGameSettings: viewKick must be true or false, not "no".');
  });

  test('a weapon’s feel: the game’s own and a library weapon’s, only the changes kept', () => {
    open();
    automation.setGameSettings({ weapons: { pistol: { feel: { recoil: { up: 3 }, casing: { kind: 'big' } } } } } as never);
    expect(settings().weapons.pistol.feel).toEqual({ recoil: { up: 3 }, casing: { kind: 'big' } });
    // More changes join the ones there.
    automation.setGameSettings({ weapons: { pistol: { feel: { recoil: { side: 1 } } } } } as never);
    expect(settings().weapons.pistol.feel).toEqual({ recoil: { up: 3, side: 1 }, casing: { kind: 'big' } });
    // A library weapon: stored only for its change; its numbers stay its pack's.
    automation.setGameSettings({ weapons: { military_rifle: { feel: { handling: { weight: 150 } } } } } as never);
    expect(settings().weapons.military_rifle?.feel).toEqual({ handling: { weight: 150 } });
    expect(settings().weapons.military_rifle?.damage).toBe(automation.gameSettings().weapons.military_rifle?.damage);
  });

  test('anything that is not part of a feel, or out of range, is refused', () => {
    open();
    expect(() => automation.setGameSettings({ weapons: { pistol: { feel: { wobble: {} } } } } as never)).toThrow('weapons.pistol.feel has no "wobble"');
    expect(() => automation.setGameSettings({ weapons: { pistol: { feel: { recoil: { upp: 1 } } } } } as never)).toThrow(
      'weapons.pistol.feel.recoil has no "upp"',
    );
    expect(() => automation.setGameSettings({ weapons: { pistol: { feel: { casing: { kind: 'bottle' } } } } } as never)).toThrow(
      'must be one of none, brass, big',
    );
    expect(() => automation.setGameSettings({ weapons: { pistol: { feel: { recoil: { up: 'lots' } } } } } as never)).toThrow('must be a number');
    expect(() => automation.setGameSettings({ weapons: { pistol: { feel: { recoil: { up: 500 } } } } } as never)).toThrow('must be from 0 to 20');
    expect(settings().weapons.pistol.feel).toBeUndefined();
  });

  test('saved and loaded again, it is all still there; an old project has none of it', () => {
    open();
    const before = normalizeProject(JSON.parse(JSON.stringify(store.getState().project))).project;
    expect(before.settings.viewKick).toBeUndefined();
    expect(before.settings.weapons.pistol.feel).toBeUndefined();
    automation.setGameSettings({ viewKick: false, weapons: { shotgun: { feel: { casing: { when: 'shot' } } } } } as never);
    const again = normalizeProject(JSON.parse(JSON.stringify(store.getState().project))).project;
    expect(again.settings.viewKick).toBe(false);
    expect(again.settings.weapons.shotgun.feel).toEqual({ casing: { when: 'shot' } });
  });
});
