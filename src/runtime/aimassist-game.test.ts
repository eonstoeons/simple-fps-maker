/**
 * Controller aim assist in the real game with no screen (headless.ts: the game's own Game class): which things it
 * helps with (enemies in sight only), that it only ever slows the player's own turning, the creator's "None" switch,
 * the controller's ADS look speed, and the mouse left alone unless the creator gave it aim assist.
 */
import { describe, expect, it } from 'vitest';
import type { ControllerSettings } from '../project/controller';
import { DEFAULT_CONTROLLER } from '../project/controller';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import type { Floor, GameSettings, Level, Thing } from '../project/types';
import type { Game } from './game';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const BASE = createLevel('aimassist', 34, 10);
const TICK = 1 / 60;

/** One long room, the player at (2, 4) facing east, a zombie at (12, 4); `more` changes the room. */
function hall(more: (f: Floor) => Floor = (f) => f, props: Thing['props'] = {}): Level {
  let f: Floor = createRoom({ ...BASE.floors[0], things: [] }, { x: 0, y: 0, w: 32, h: 10 }, LOOK);
  f = placeThing(f, 'enemy_zombie', { x: 12, y: 4 }, 180, 'z1');
  f = { ...f, things: f.things.map((t) => (t.id === 'z1' ? { ...t, props: { ...t.props, ...props } } : t)) };
  f = more(f);
  return setMapPlayerStart({ ...BASE, floors: [f] }, f.id, { x: 2, y: 4 }, 0);
}

const settings = (level: Level, controller?: Partial<ControllerSettings>): GameSettings => {
  const s = defaultSettings('aimassist', level.id);
  return controller ? { ...s, controller: { ...DEFAULT_CONTROLLER, ...controller } } : s;
};

const player = (g: Game) => (g as unknown as { player: { x: number; y: number; yaw: number; pitch: number } }).player;
/** Face the zombie's middle exactly. */
function faceZombie(g: Game): void {
  const p = player(g);
  const z = g.state().enemies?.find?.((e: { id: string }) => e.id === 'z1') as { x: number; y: number } | undefined;
  const at = z ?? { x: 12.5, y: 4.5 };
  p.yaw = Math.atan2(at.y - p.y, at.x - p.x);
  p.pitch = 0;
}
const ASSIST = { on: null, strength: null };
/** How far one frame of right-stick turning (dx pixels) turns the view. */
function padTurn(g: Game, dx: number, o: { ads?: number; assist?: { on: boolean | null; strength: number | null } } = {}): number {
  const before = player(g).yaw;
  g.padLook(dx, 0, TICK, { ads: o.ads ?? 1, assist: o.assist ?? ASSIST, active: true });
  g.simulate({}, TICK);
  return player(g).yaw - before;
}

describe('controller aim assist in the game', () => {
  it('helps with an enemy in sight in front; not one behind a wall, nor a friendly one', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settings(level) });
    g.simulate({}, 0.1);
    faceZombie(g);
    expect(g.assistTarget()?.id).toBe('z1');
    player(g).yaw += Math.PI / 2;
    expect(g.assistTarget()).toBeNull();

    // A wall across the room between them.
    const walled = hall((f) =>
      updateCells(
        f,
        [1, 2, 3, 4, 5, 6, 7, 8].map((y) => y * f.width + 7),
        (c) => ({ ...c, kind: 'wall' }),
      ),
    );
    const w = headlessGame(walled, { settings: settings(walled) });
    w.simulate({}, 0.1);
    faceZombie(w);
    expect(w.assistTarget()).toBeNull();

    const friendly = hall(undefined, { friendly: true });
    const fr = headlessGame(friendly, { settings: settings(friendly) });
    fr.simulate({}, 0.1);
    faceZombie(fr);
    expect(fr.assistTarget()).toBeNull();
  });

  it("slows the player's own turning on an enemy (never adds to it, never turns by itself); off: the turn as given", () => {
    const level = hall();
    const on = headlessGame(level, { settings: settings(level) });
    on.simulate({}, 0.1);
    faceZombie(on);
    const helped = padTurn(on, 10);
    faceZombie(on);
    const playerOff = padTurn(on, 10, { assist: { on: false, strength: null } });
    expect(helped).toBeGreaterThan(0);
    expect(helped).toBeLessThan(playerOff * 0.95);
    // No stick, standing still: the view does not move.
    faceZombie(on);
    const still = player(on).yaw;
    on.padLook(0, 0, TICK, { ads: 1, assist: ASSIST, active: false });
    on.simulate({}, TICK);
    expect(player(on).yaw).toBe(still);

    // The creator's "None in this game" wins over the player's switch.
    const none = hall();
    const off = headlessGame(none, { settings: settings(none, { aimAssist: 'off' }) });
    off.simulate({}, 0.1);
    faceZombie(off);
    expect(padTurn(off, 10, { assist: { on: true, strength: 100 } })).toBeCloseTo(playerOff, 6);
    expect(off.assistTarget()?.id).toBe('z1'); // (the enemy is there; the game just does not help)
  });

  it('a slower look while aiming down the sights, from the controller settings', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settings(level, { aimAssist: 'off' }) });
    g.simulate({}, 0.1);
    player(g).yaw = Math.PI / 2; // away from the zombie
    g.simulate({ aim: true }, 0.6);
    const full = padTurn(g, 10, { ads: 1 });
    g.simulate({ aim: true }, 0.1);
    const half = padTurn(g, 10, { ads: 0.5 });
    expect(half / full).toBeGreaterThan(0.4);
    expect(half / full).toBeLessThan(0.6);
  });

  it('the mouse is left alone unless the creator gives it aim assist', () => {
    const level = hall();
    const plain = headlessGame(level, { settings: settings(level) });
    plain.simulate({}, 0.1);
    faceZombie(plain);
    let before = player(plain).yaw;
    plain.mouseLook(10, 0, ASSIST);
    plain.simulate({}, TICK);
    const free = player(plain).yaw - before;

    const withMouse = headlessGame(level, { settings: settings(level, { mouse: true }) });
    withMouse.simulate({}, 0.1);
    faceZombie(withMouse);
    before = player(withMouse).yaw;
    withMouse.mouseLook(10, 0, ASSIST);
    withMouse.simulate({}, TICK);
    expect(player(withMouse).yaw - before).toBeLessThan(free * 0.95);
    // The player's own switch turns it off for the mouse too.
    faceZombie(withMouse);
    before = player(withMouse).yaw;
    withMouse.mouseLook(10, 0, { on: false, strength: null });
    withMouse.simulate({}, TICK);
    expect(player(withMouse).yaw - before).toBeCloseTo(free, 6);
  });
});
