/**
 * Weapon feel in the real game with no screen (headless.ts: the game's own Game class): the view's kick after a shot
 * and the shots following it, settling back, the player's own aim untouched, steady from run to run, the game's and
 * the player's switches, and cases thrown out at the right moment: on the shot, when a pump or bolt is worked, at a
 * revolver's or energy weapon's reload; never twice, never after a switch or a death.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import type { GameSettings, Level, WeaponId } from '../project/types';
import type { Game, GameOptions } from './game';
import { CASE_EFFECTS, CASE_SOUNDS } from './effects';
import { isSoundPreset } from './sound';
import { CASING_KINDS } from '../project/feel';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const TICK = 1 / 60;

function range(): Level {
  const base = createLevel('feel', 34, 10);
  const f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 32, h: 10 }, LOOK);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 4 }, 0);
}

function game(w: WeaponId, settings: (s: GameSettings) => GameSettings = (s) => s, options: Partial<GameOptions> = {}): Game {
  const level = range();
  const g = headlessGame(level, { settings: settings(defaultSettings('feel', level.id)), ...options });
  g.simulate({}, TICK);
  g.giveWeapon(w);
  g.simulate({ weapon: w }, 1);
  expect(g.state().weapon).toBe(w);
  return g;
}

const made = (g: Game, k: string) => g.state().fx.made[k] ?? 0;
const player = (g: Game) => (g as unknown as { player: { yaw: number; pitch: number } }).player;

describe('the view kicks with each shot and settles', () => {
  it('a pistol shot: the view rises, the player’s own aim does not move, and it is back within a second', () => {
    const g = game('pistol');
    const pitch = player(g).pitch;
    g.simulate({ fire: true }, TICK);
    g.simulate({}, TICK * 2);
    const r = g.state().recoil;
    expect(r.up).toBeGreaterThan(0.1);
    expect(r.view).toBe(1);
    expect(player(g).pitch).toBe(pitch);
    g.simulate({}, 1);
    expect(Math.abs(g.state().recoil.up)).toBeLessThan(0.01);
  });

  it('is the same every run (no random numbers of the game’s spent on it)', () => {
    const run = () => {
      const g = game('rifle');
      const ups: number[] = [];
      for (let i = 0; i < 40; i++) {
        g.simulate({ fire: true }, TICK);
        ups.push(g.state().recoil.up, g.state().recoil.side);
      }
      return { ups, shots: g.state().shots };
    };
    const a = run();
    expect(a.shots).toBeGreaterThan(4);
    expect(run()).toEqual(a);
  });

  it('held fire climbs within its limit and comes back once let go', () => {
    const g = game('rifle');
    let top = 0;
    for (let i = 0; i < 120; i++) {
      g.simulate({ fire: true }, TICK);
      top = Math.max(top, g.state().recoil.up);
    }
    expect(top).toBeGreaterThan(0.5);
    expect(top).toBeLessThan(2.5);
    g.simulate({}, 1.5);
    expect(Math.abs(g.state().recoil.up)).toBeLessThan(0.02);
  });

  it('none when the game turns the view kick off, or the player asks for a calm screen; half without head bob', () => {
    const fire = (g: Game) => {
      g.simulate({ fire: true }, TICK);
      g.simulate({}, TICK * 2);
      return g.state().recoil;
    };
    const normal = fire(game('pistol')).up;
    expect(fire(game('pistol', (s) => ({ ...s, viewKick: false }))).up).toBe(0);
    expect(fire(game('pistol', (s) => s, { calm: true })).up).toBe(0);
    expect(fire(game('pistol', (s) => s, { bob: false })).up).toBeCloseTo(normal / 2, 5);
  });

  it('a creator’s Game settings change is what the game plays', () => {
    const g = game('pistol', (s) => ({ ...s, weapons: { ...s.weapons, pistol: { ...s.weapons.pistol, feel: { recoil: { camera: 0 } } } } }));
    g.simulate({ fire: true }, TICK);
    g.simulate({}, TICK * 2);
    expect(g.state().recoil.up).toBe(0);
  });

  it('shots stray more in the air when its feel says so; as every weapon comes, not at all', () => {
    // The same game and the same shot, jumping: where it lands on the far wall (the rifle's spread, its own random numbers).
    const shot = (feel?: { recoil: { air: number } }) => {
      const g = game('rifle', (s) => (feel ? { ...s, weapons: { ...s.weapons, rifle: { ...s.weapons.rifle, feel } } } : s));
      g.simulate({ jump: true }, 0.15);
      g.simulate({ fire: true }, TICK);
      const h = g.state().lastHit!;
      return { y: h.y, z: h.z };
    };
    const plain = shot();
    expect(shot({ recoil: { air: 0 } })).toEqual(plain);
    const wild = shot({ recoil: { air: 500 } });
    const off = (h: { y: number; z: number }) => Math.hypot(h.y - plain.y, h.z - plain.z);
    expect(off(wild)).toBeGreaterThan(0.01);
  });

  it('kicks less while aiming down the sights', () => {
    const hip = game('rifle');
    hip.simulate({ fire: true }, TICK);
    hip.simulate({}, TICK * 2);
    const aimed = game('rifle');
    aimed.simulate({ aim: true }, 0.6);
    aimed.simulate({ aim: true, fire: true }, TICK);
    aimed.simulate({ aim: true }, TICK * 2);
    expect(aimed.state().aim).not.toBeNull();
    expect(aimed.state().recoil.up).toBeLessThan(hip.state().recoil.up);
  });
});

describe('cases come out as the weapon works', () => {
  it('each case lands with a sound the game has (WPN-25: brass played "casing-drop", which does not exist)', () => {
    expect(isSoundPreset('casing-drop')).toBe(false);
    for (const k of CASING_KINDS) {
      if (k === 'none') continue;
      const fx = CASE_EFFECTS[k];
      for (const id of CASE_SOUNDS[fx] ?? []) expect(isSoundPreset(id), `${k}: ${id}`).toBe(true);
      // Every case but an alien fragment clinks.
      if (k !== 'shard') expect(CASE_SOUNDS[fx]?.length, k).toBeGreaterThan(0);
    }
  });

  it('a pistol: one brass case on each shot, at once', () => {
    const g = game('pistol');
    g.simulate({ fire: true }, TICK);
    expect(made(g, 'casing')).toBe(1);
    g.simulate({}, 0.5);
    g.simulate({ fire: true }, TICK);
    expect(made(g, 'casing')).toBe(2);
  });

  it('a pump shotgun: its shell when the pump is worked, not on the shot; none when switched away first', () => {
    const g = game('shotgun');
    g.simulate({ fire: true }, TICK);
    expect(made(g, 'shell')).toBe(0);
    expect(g.state().recoil.pending).toBe(1);
    g.simulate({}, 0.1);
    expect(made(g, 'shell')).toBe(1);
    expect(g.state().recoil.pending).toBe(0);
    // Fired, then put away at once: the pump is never worked, no shell.
    g.simulate({}, 1);
    g.simulate({ fire: true }, TICK);
    g.simulate({ weapon: 'pistol' }, 1);
    expect(made(g, 'shell')).toBe(1);
    expect(g.state().recoil.pending).toBe(0);
  });

  it('a revolver keeps its cases until the reload, then all come out together', () => {
    const g = game('magnum');
    for (let i = 0; i < 3; i++) {
      g.simulate({ fire: true }, TICK);
      g.simulate({}, 0.7);
    }
    expect(made(g, 'casing')).toBe(0);
    expect(g.state().recoil.spent).toBe(3);
    g.simulate({ reload: true }, TICK);
    g.simulate({}, 1);
    expect(made(g, 'casing')).toBe(3);
    expect(g.state().recoil.spent).toBe(0);
  });

  it('a double-barrelled shotgun drops its two shells when opened to reload', () => {
    const g = game('double');
    g.simulate({ fire: true }, TICK);
    g.simulate({}, 1.6);
    g.simulate({ fire: true }, TICK);
    expect(made(g, 'shell')).toBe(0);
    // The empty gun is opened once the shot is done (its 1.4 s between shots), and the shells drop part way in.
    g.simulate({}, 1.3);
    expect(made(g, 'shell')).toBe(0);
    g.simulate({}, 0.9);
    expect(made(g, 'shell')).toBe(2);
  });

  it('an energy weapon: never brass; sparks from its vent on each shot, its spent cell at the reload', () => {
    const g = game('plasma');
    for (let i = 0; i < 5; i++) g.simulate({ fire: true }, TICK * 7);
    expect(made(g, 'casing')).toBe(0);
    expect(made(g, 'spark')).toBeGreaterThan(0);
    g.simulate({ reload: true }, TICK);
    g.simulate({}, 2.5);
    expect(made(g, 'cell')).toBe(1);
    expect(made(g, 'casing')).toBe(0);
  });

  it('a bolt-action rifle: a large case when the bolt is drawn back', () => {
    const g = game('sniper');
    g.simulate({ fire: true }, TICK);
    expect(made(g, 'bigcase')).toBe(0);
    g.simulate({}, 0.5);
    expect(made(g, 'bigcase')).toBe(1);
  });

  it('melee weapons and bows throw nothing and do not kick the view', () => {
    for (const w of ['knife', 'longbow', 'shortbow'] as WeaponId[]) {
      const g = game(w);
      // A swing, or a bow drawn and let go: the view never moves (the bow's release snaps only its picture).
      let most = 0;
      for (let t = 0; t < (w === 'knife' ? 1 : 1.6); t += TICK) {
        g.simulate({ fire: w === 'knife' ? t < TICK : t < 1 }, TICK);
        most = Math.max(most, Math.abs(g.state().recoil.up), Math.abs(g.state().recoil.side));
      }
      expect(g.state().shots, w).toBeGreaterThan(0);
      expect(most, w).toBe(0);
      const kinds = Object.keys(g.state().fx.made).filter((k) => ['casing', 'shell', 'bigcase', 'cell', 'core', 'shard'].includes(k));
      expect(kinds, w).toEqual([]);
    }
  });

  it('a death drops cases still due out', () => {
    const g = game('shotgun');
    g.simulate({ fire: true }, TICK);
    expect(g.state().recoil.pending).toBe(1);
    g.setCondition(0);
    (g as unknown as { dead: boolean }).dead = true;
    g.simulate({}, 0.5);
    expect(g.state().recoil.pending).toBe(0);
    expect(made(g, 'shell')).toBe(0);
  });

  it('a minigun streams its cases, at most its own limit about at once', () => {
    const g = game('minigun');
    g.simulate({ fire: true }, 2.5);
    const s = g.state();
    expect(made(g, 'casing')).toBeGreaterThan(20);
    expect(s.fx.kinds.casing ?? 0).toBeLessThanOrEqual(g.defs.minigun.feel!.casing.max);
  });
});

describe('a bow', () => {
  it('reload while drawing lets the string down without shooting; fire must be let go before the next draw', () => {
    const g = game('longbow');
    const shots = g.state().shots;
    g.simulate({ fire: true }, 0.5);
    g.simulate({ fire: true, reload: true }, TICK);
    g.simulate({ fire: true }, 0.3);
    expect(g.state().shots).toBe(shots);
    g.simulate({}, TICK);
    expect(g.state().shots).toBe(shots);
    g.simulate({ fire: true }, 1.2);
    g.simulate({}, TICK);
    expect(g.state().shots).toBe(shots + 1);
  });
});
