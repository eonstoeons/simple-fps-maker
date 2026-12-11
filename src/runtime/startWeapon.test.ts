// STARTW (owner, 2026-12-11): "under weapons the ability to select starting weapon".
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { handWeapon, normalizeRules, startWeapons } from '../project/rules';
import { emptyStory } from '../project/story';
import type { Floor, GameSettings, Level, WeaponId } from '../project/types';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

function hall(own?: WeaponId[]): Level {
  const base = createLevel('start-weapon', 24, 10);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 22, h: 10 }, LOOK);
  f = placeThing(f, 'exit', { x: 19, y: 5 }, 0, 'exit');
  f = placeThing(f, 'enemy_zombie', { x: 15, y: 5 }, 0, 'z');
  const l = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  return own ? { ...l, startWeapons: own } : l;
}
function settings(pick?: string): GameSettings {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  if (pick) s.player = { ...s.player, startWeapon: pick as WeaponId };
  return s;
}
function start(level: Level, s: GameSettings) {
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.2);
  return g;
}

describe('the starting weapon', () => {
  it('is kept through save and reopen; older projects (none set) read back without it; a bad value is dropped', () => {
    expect(normalizeRules({ player: { startWeapon: 'shotgun' } }).player.startWeapon).toBe('shotgun');
    expect('startWeapon' in normalizeRules({}).player).toBe(false);
    expect('startWeapon' in normalizeRules({ player: { startWeapon: 42 } }).player).toBe(false);
    expect('startWeapon' in normalizeRules({ player: { startWeapon: 'Not An Id!' } }).player).toBe(false);
  });

  it('is always carried, and chosen for the hand; automatic keeps the pistol first, as before', () => {
    const d = settings();
    expect(startWeapons({ ...d, player: { ...d.player, startWeapon: 'rocket' } })).toContain('rocket');
    expect(handWeapon(['knife', 'pistol', 'shotgun'])).toBe('pistol');
    expect(handWeapon(['knife', 'shotgun'])).toBe('shotgun');
    expect(handWeapon(['knife', 'pistol', 'shotgun'], 'shotgun')).toBe('shotgun');
    expect(handWeapon(['knife', 'pistol'], 'rocket')).toBe('pistol');
  });

  it('a game set to start with the shotgun starts with it in hand; with none set it starts exactly as before', () => {
    const before = start(hall(), settings()).state();
    expect(before.weapon).toBe(handWeapon(before.owned));
    const g = start(hall(), settings('shotgun'));
    expect(g.state().weapon).toBe('shotgun');
    expect(g.state().owned).toContain('shotgun');
    // Everything else it carries is the same as without the choice.
    expect(g.state().owned.filter((w) => w !== 'shotgun').sort()).toEqual(before.owned.filter((w) => w !== 'shotgun').sort());
  });

  it('a weapon not ticked under Start with is still carried and held; a map with its own start weapons gets it too', () => {
    const s = settings('rocket');
    expect(s.weapons.rocket.start).toBe(false);
    const g = start(hall(), s);
    expect(g.state().owned).toContain('rocket');
    expect(g.state().weapon).toBe('rocket');
    const themed = start(hall(['knife']), settings('shotgun'));
    expect(themed.state().owned.sort()).toEqual(['knife', 'shotgun']);
    expect(themed.state().weapon).toBe('shotgun');
  });

  it('a weapon the game does not have is skipped (it starts as before)', () => {
    const g = start(hall(), settings('no_such_weapon'));
    expect(g.state().owned).not.toContain('no_such_weapon');
    expect(g.state().weapon).toBe(handWeapon(g.state().owned));
  });
});
