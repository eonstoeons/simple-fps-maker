/**
 * Help for a player who is stuck (owner spec Stage 4.5), through the automation API: gameSettings() says whether it is
 * on, setGameSettings({ stuckHelp }) turns it off and on (the project stores only "off"), and anything but true or
 * false is refused.
 */
import { describe, expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation } from './automation';
import { createProjectFromTemplate } from '../project/templates';

const inner = () => store as unknown as { state: EditorState };
// No pictures to load here (no page).
(store as unknown as { syncArt: () => void }).syncArt = () => {};

describe('sfm.setGameSettings({ stuckHelp })', () => {
  test('on by default; off and on again; only booleans', () => {
    const p = createProjectFromTemplate('Stuck help', 'empty');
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
    expect(automation.gameSettings().stuckHelp).toBe(true);
    automation.setGameSettings({ stuckHelp: false });
    expect(automation.gameSettings().stuckHelp).toBe(false);
    expect(store.getState().project!.settings.stuckHelp).toBe(false);
    automation.setGameSettings({ stuckHelp: true });
    expect(automation.gameSettings().stuckHelp).toBe(true);
    expect('stuckHelp' in store.getState().project!.settings).toBe(false);
    // Other changes leave it as it is.
    automation.setGameSettings({ stuckHelp: false });
    automation.setGameSettings({ hazardEnemies: false });
    expect(automation.gameSettings().stuckHelp).toBe(false);
    expect(() => automation.setGameSettings({ stuckHelp: 'no' as unknown as boolean })).toThrow('setGameSettings: stuckHelp must be true or false, not "no".');
    expect(automation.gameSettings().stuckHelp).toBe(false);
  });
});
