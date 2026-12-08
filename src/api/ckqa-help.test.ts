/**
 * CKQA: what sfm.help() says about checkpoints, checked against what the calls do (API-04). The checkpoint calls'
 * examples are run as written; the stated failures, option values and the behavior setting are tried; the words are
 * plain (no inside names).
 */
import { beforeEach, describe, expect, test } from 'vitest';
import { store, type EditorState } from '../editor/store';
import { automation as sfm } from './automation';
import { HELP } from './help';
import { createProjectFromTemplate } from '../project/templates';

const inner = () => store as unknown as { state: EditorState };
(store as unknown as { syncArt: () => void }).syncArt = () => {};
type Any = (...a: unknown[]) => unknown;
const call = <T>(name: string, ...args: unknown[]) => (sfm as unknown as Record<string, Any>)[name](...args) as T;

beforeEach(() => {
  const p = createProjectFromTemplate('Help', 'empty');
  inner().state = { ...inner().state, screen: 'editor', project: p, savedProject: p, levelId: p.levels[0].id, floorId: p.levels[0].floors[0].id, past: [], future: [] };
});
const respawn = () => store.getState().project!.settings.checkpointRespawn ?? 'normal';

/** A hall with a red door half way and its key in a side room: a map the checkpoint calls have something to do on. */
function hall(): void {
  sfm.createRoom(2, 2, 44, 8, { roomHeight: 16 });
  sfm.placePlayerStart(4, 5, 0);
  sfm.placeThing(43, 5, 'exit');
}
const CALLS = ['placeCheckpoints', 'checkCheckpoints', 'renumberCheckpoints', 'fixCheckpoints'] as const;
const JARGON = /\b(PWR|snapshot|respawnInWorld|BFS|navmesh|span|spans|CKP-?\d*|CKGEN|CKRT|CKQA|Block \d|B[4-7])\b/;

describe('CKQA: sfm.help() on checkpoints says what the calls do', () => {
  test('the list names the four checkpoint calls, and each has its own page', () => {
    const list = sfm.help();
    for (const c of CALLS) {
      expect(list, c).toContain(c);
      const page = sfm.help(c);
      expect(page.length, c).toBeGreaterThan(100);
      expect(page).toContain(HELP[c].about);
    }
  });

  test('each checkpoint call’s example runs as written on a map with a way through', () => {
    hall();
    const said: unknown[] = [];
    const fakeConsole = { log: (...a: unknown[]) => said.push(a) };
    for (const c of CALLS) {
      const ex = HELP[c].example!;
      expect(ex, c).toBeTruthy();
      expect(() => new Function('sfm', 'console', ex)(sfm, fakeConsole), `${c}: ${ex}`).not.toThrow();
    }
    // placeCheckpoints' example placed some; the rest ran on them.
    const n = sfm.getLevel()!.floors.flatMap((f) => f.things).filter((t) => t.type === 'checkpoint').length;
    expect(n).toBeGreaterThan(0);
    expect(said.length).toBeGreaterThanOrEqual(2);
  });

  test('the density values the help gives are the ones taken; others are refused with the values named', () => {
    for (const name of ['generateMap', 'generateRun', 'randomMap', 'setEndless']) {
      const page = sfm.help(name);
      expect(page, name).toMatch(/checkpoints.*'off' \| 'few' \| 'normal' \| 'many'/);
    }
    expect(sfm.help('generatePack')).toMatch(/checkpoints \('off' \| 'few' \| 'normal' \| 'many', default 'normal'\)/);
    hall();
    for (const d of ['off', 'few', 'normal', 'many']) expect(sfm.placeCheckpoints(undefined, { density: d as 'normal' }), d).not.toBeNull();
    let msg = '';
    try {
      sfm.placeCheckpoints(undefined, { density: 'lots' as 'normal' });
    } catch (e) {
      msg = String(e);
    }
    expect(msg).toMatch(/off.*few.*normal.*many/);
  });

  test("'Fails (null, not_here) on Deathmatch, Team and Horde maps': so it does", () => {
    for (const type of ['horde', 'arena'] as const) {
      sfm.newMap({ type, name: `CKQA ${type}` });
      expect(sfm.placeCheckpoints(), type).toBeNull();
      expect(sfm.lastError()?.code, type).toBe('not_here');
    }
  });

  test('checkpointRespawn: documented where it is taken, and it does what the help says (whole game, normal or persistent)', () => {
    for (const name of ['generateMap', 'generateRun', 'randomMap', 'generatePack', 'setGameSettings']) expect(sfm.help(name), name).toMatch(/checkpointRespawn/);
    expect(sfm.help('setGameSettings')).toMatch(/"normal" or "persistent"/);
    sfm.setGameSettings({ checkpointRespawn: 'persistent' });
    expect(respawn()).toBe('persistent');
    expect(() => sfm.setGameSettings({ checkpointRespawn: 'sometimes' as 'normal' })).toThrow(/'normal' or 'persistent'/);
    expect(respawn()).toBe('persistent');
    sfm.setGameSettings({ checkpointRespawn: 'normal' });
    expect(respawn()).toBe('normal');
    // "Not for deathmatch, team or horde": refused there, the setting unchanged.
    expect(() => call('generateMap', { mode: 'horde', size: 'small', checkpointRespawn: 'persistent' })).toThrow(/campaign and co-op/);
    expect(respawn()).toBe('normal');
    // "Left out: the game's setting stays as it is."
    sfm.setGameSettings({ checkpointRespawn: 'persistent' });
    expect(call('generateMap', { size: 'small' })).toBeTruthy();
    expect(respawn()).toBe('persistent');
    // Given: it sets the whole game's setting.
    expect(call('generateMap', { size: 'small', checkpointRespawn: 'normal' })).toBeTruthy();
    expect(respawn()).toBe('normal');
  });

  test('plain words: no inside names in the checkpoint help', () => {
    const pages = [...CALLS, 'generateMap', 'generateRun', 'randomMap', 'setEndless', 'generatePack', 'setGameSettings', 'play.state'].map((c) => [c, sfm.help(c)] as const);
    const bad = pages.filter(([, t]) => JARGON.test(t)).map(([c, t]) => `${c}: ${t.match(JARGON)![0]}`);
    expect(bad).toEqual([]);
  });
});
