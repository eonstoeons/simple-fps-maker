/**
 * CKRT: checkpoint respawn and game state (owner checkpoint spec, Part 4; block 3 parts 2-3; block 4 part 4.5), played
 * in the real game with no screen (src/project/playable/headless.ts: the game's own Game class). The contract these
 * tests hold the game to is .agents/ckpt/state-contract.md. Rows CKP-1..CKP-7 in tests/BUGS.md.
 *
 * The co-op tests here are SIMULATED: two real games joined by an in-memory link that carries the protocol's own
 * messages through its own checks (no WebRTC, no lobby). tests/e2e/checkpoints.spec.ts plays two real browser pages.
 */
import { describe, expect, it } from 'vitest';
import { checkpointsActive } from '../project/checkpoints';
import { createLevel, createProject, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, type MatchMode, type TeamGoal } from '../project/multiplayer';
import { normalizeProject } from '../project/normalize';
import { createRoom, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { isMelee } from '../project/rules';
import { newObjective } from '../project/story';
import type { Floor, GameSettings, Level, Thing } from '../project/types';
import { guestEvent, hostEvent, NET_PROTOCOL } from '../net/protocol';
import { HudProbe } from '../player/hudProbe';
import type { ActiveCheckpoint, Game } from './game';
import type { MatchSetup, RosterEntry } from './match';
import { RESPAWN_SAFETY, respawnTopUp, type RespawnKit } from './respawnSafety';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };

/**
 * One long room (inside x 1..30, y 1..8), the start at (2, 4) facing east, checkpoint 1 at (10, 4) facing south, a red
 * key at (6, 4) (before it), a blue key at (14, 4) (after it), a secret cell at (18, 6) and the exit at (29, 7).
 */
const BASE = createLevel('ckrt', 34, 10);
function hall(more: (f: Floor) => Floor = (f) => f): Level {
  const base = BASE;
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 32, h: 10 }, LOOK);
  f = placeThing(f, 'checkpoint', { x: 10, y: 4 }, 90, 'cp1');
  f = { ...f, things: f.things.map((t) => (t.id === 'cp1' ? { ...t, props: { ...t.props, order: 1 } } : t)) };
  f = placeThing(f, 'key_red', { x: 6, y: 4 }, 0, 'red');
  f = placeThing(f, 'key_blue', { x: 14, y: 4 }, 0, 'blue');
  f = placeThing(f, 'exit', { x: 29, y: 7 }, 0, 'exit');
  f = updateCells(f, [6 * f.width + 18], (c) => ({ ...c, secret: true }));
  f = more(f);
  return setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 4 }, 0);
}

const settingsWith = (level: Level, on: boolean | undefined): GameSettings => {
  const s = defaultSettings('ckrt', level.id);
  if (on === undefined) delete s.preventResourceSoftlocks;
  else s.preventResourceSoftlocks = on;
  return s;
};

/** The checkpoint the game would come back to, kept as Continue keeps it (no automap). */
function keptCheckpoint(g: Game): ActiveCheckpoint {
  const cp = (g as unknown as { checkpoint: ActiveCheckpoint }).checkpoint;
  return structuredClone({ ...cp, save: cp.save ? { ...cp.save, seen: [] } : null });
}
const push = (f: Floor, t: Thing): Floor => ({ ...f, things: [...f.things, t] });

/** Stand on a spot for a moment (the game checks checkpoints and pickups every step). */
function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}

type Inner = { mags: Record<string, number>; reserve: Record<string, number> };
const inner = (g: Game) => g as unknown as Inner;
/** Every round of a kind the player has: spare and loaded in the weapons that use it (pistol, rifle…: bullets). */
const bullets = (g: Game) => {
  const c = g.carryOut();
  return c.reserve.bullets + c.owned.filter((w) => ['pistol', 'rifle', 'smg', 'minigun'].includes(w)).reduce((n, w) => n + (c.mags[w] ?? 0), 0);
};
/** Out of everything: no spare rounds, empty magazines. */
function emptyOut(g: Game): void {
  const i = inner(g);
  for (const k of Object.keys(i.reserve)) i.reserve[k] = 0;
  for (const k of Object.keys(i.mags)) i.mags[k] = 0;
}

describe('respawnTopUp (Prevent resource softlocks): a floor, never a gift', () => {
  const rules = { startHealth: 100, startWeapons: ['knife', 'pistol'] as RespawnKit['owned'], magazine: (w: string) => (w === 'pistol' ? 12 : 0), maxAmmo: () => 300 };
  const kit = (patch: Partial<RespawnKit> = {}): RespawnKit => ({
    health: 5,
    owned: ['knife', 'pistol'],
    mags: { pistol: 0 } as RespawnKit['mags'],
    reserve: { bullets: 0 } as RespawnKit['reserve'],
    ...patch,
  });

  it('half the start health, one pickup plus one magazine for each starting weapon, and a knife', () => {
    const r = respawnTopUp(kit(), rules);
    expect(RESPAWN_SAFETY.healthShare).toBe(0.5);
    expect(r.kit.health).toBe(50);
    // Pistol: its pickup's 12 spare rounds and one 12-round magazine.
    expect(r.kit.reserve.bullets).toBe(24);
    expect(r.melee).toBeNull();
    const noKnife = respawnTopUp(kit({ owned: ['pistol'] }), rules);
    expect(noKnife.kit.owned).toContain('knife');
    expect(noKnife.melee).toBe('knife');
  });

  it('what the player has above the floor is untouched, and the floor never goes over what can be carried', () => {
    const plenty = kit({ health: 80, mags: { pistol: 10 } as RespawnKit['mags'], reserve: { bullets: 20 } as RespawnKit['reserve'] });
    const r = respawnTopUp(plenty, rules);
    expect(r.kit).toEqual(plenty);
    expect(r.health + Object.keys(r.ammo).length).toBe(0);
    // Rounds already in the magazine count: 10 loaded + 5 spare tops up to 24 with 9 more spare.
    expect(respawnTopUp(kit({ mags: { pistol: 10 } as RespawnKit['mags'], reserve: { bullets: 5 } as RespawnKit['reserve'] }), rules).kit.reserve.bullets).toBe(14);
    expect(respawnTopUp(kit(), { ...rules, maxAmmo: () => 10 }).kit.reserve.bullets).toBe(10);
  });

  it('no exploit: topping up twice gives the same as once, and weapons picked up later get nothing', () => {
    const once = respawnTopUp(kit(), rules).kit;
    expect(respawnTopUp(once, rules).kit).toEqual(once);
    // A shotgun found on the map (not a starting weapon) gets no shells.
    const found = respawnTopUp(kit({ owned: ['knife', 'pistol', 'shotgun'], reserve: { bullets: 0, shells: 0 } as RespawnKit['reserve'] }), rules);
    expect(found.kit.reserve.shells).toBe(0);
  });
});

describe('the setting: on for new projects and generated games, off for projects saved before it', () => {
  it('new projects have it on; it survives save and reopen; an old project without it stays off', () => {
    const fresh = createProject('New');
    expect(fresh.settings.preventResourceSoftlocks).toBe(true);
    const reopened = normalizeProject(JSON.parse(JSON.stringify(fresh))).project;
    expect(reopened.settings.preventResourceSoftlocks).toBe(true);
    const old = JSON.parse(JSON.stringify(fresh));
    delete old.settings.preventResourceSoftlocks;
    expect(normalizeProject(old).project.settings.preventResourceSoftlocks).toBeUndefined();
    const off = JSON.parse(JSON.stringify(fresh));
    off.settings.preventResourceSoftlocks = false;
    expect(normalizeProject(off).project.settings.preventResourceSoftlocks).toBeUndefined();
  });
});

describe('going back to a checkpoint (solo): the map as it was the moment it was reached', () => {
  it('CKP-3: reached nearly dead and out of ammo: back with half health, a little ammo and the knife, the same after 10 deaths', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsWith(level, true) });
    stand(g, 6.5, 4.5);
    expect(g.state().keys).toEqual(['red']);
    g.setCondition(5);
    emptyOut(g);
    stand(g, 10.5, 4.5);
    expect(g.state().checkpoint).toBe(1);
    const first = { health: -1, bullets: -1 };
    for (let death = 1; death <= 10; death++) {
      // After the checkpoint: the blue key, then death.
      stand(g, 14.5, 4.5);
      expect(g.state().keys).toEqual(['red', 'blue']);
      g.damage(1000);
      expect(g.dead).toBe(true);
      expect(g.backToCheckpoint()).toBe(true);
      const s = g.state();
      expect(s.dead).toBe(false);
      expect(s.checkpoint).toBe(1);
      expect(Math.hypot(s.x - 10.5, s.y - 4.5)).toBeLessThan(0.05);
      expect(Math.round(s.yaw)).toBe(90);
      // Keys: the red one (before the checkpoint) once; the blue one lies there again, once.
      expect(s.keys).toEqual(['red']);
      expect(s.pickups.filter((p) => p.type === 'key_blue' && !p.taken)).toHaveLength(1);
      expect(s.pickups.filter((p) => p.type === 'key_red' && p.taken)).toHaveLength(1);
      expect(s.health).toBe(50);
      expect(s.owned.some(isMelee)).toBe(true);
      expect(bullets(g)).toBeGreaterThanOrEqual(1);
      if (death === 1) {
        first.health = s.health;
        first.bullets = bullets(g);
      }
      // No drift: every return is the same.
      expect(s.health).toBe(first.health);
      expect(bullets(g)).toBe(first.bullets);
      expect(Number.isFinite(s.health) && Number.isFinite(bullets(g))).toBe(true);
    }
  });

  it('CKP-3: with the setting off (a project from before it) the player comes back exactly as they were', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsWith(level, undefined) });
    g.setCondition(5);
    emptyOut(g);
    stand(g, 10.5, 4.5);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    expect(g.state().health).toBe(5);
    expect(bullets(g)).toBe(0);
  });

  it('CKP-3: the start of the map is checkpoint 0: dying with no checkpoint and restarting tops up too', () => {
    const level = hall();
    const carry = { health: 3, armor: 0, owned: ['pistol' as const], mags: { pistol: 0 } as never, reserve: { bullets: 0 } as never, weapon: 'pistol' as const };
    const g = headlessGame(level, { settings: settingsWith(level, true), carry });
    expect(g.state().health).toBe(3);
    g.damage(1000);
    g.restart();
    expect(g.respawnSafety()).toBe(true);
    expect(g.state().health).toBe(50);
    expect(g.state().owned).toContain('knife');
    expect(bullets(g)).toBe(24);
  });

  it('CKP-4: a secret found after the checkpoint stays found; what was picked up after it lies there again', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsWith(level, true) });
    stand(g, 10.5, 4.5);
    stand(g, 18.5, 6.5);
    expect(g.state().secrets.found).toBe(1);
    g.damage(1000);
    g.backToCheckpoint();
    expect(g.state().secrets.found).toBe(1);
    stand(g, 18.5, 6.5);
    expect(g.state().secrets.found).toBe(1);
  });

  it('CKP-2: objectives done after the checkpoint are undone with it; those done before stay done', () => {
    let level = hall();
    const red = newObjective('Take the red key', 'take', { thing: 'red' });
    const blue = newObjective('Take the blue key', 'take', { thing: 'blue' });
    level = { ...level, story: { ...level.story, objectives: [red, blue] } };
    const g = headlessGame(level, { settings: settingsWith(level, true) });
    const probe = new HudProbe(level);
    g.objectivesDone = () => [...probe.done];
    g.onObjectives = (ids) => probe.resetDone(ids);
    const look = () => probe.update(g.state());
    stand(g, 6.5, 4.5);
    look();
    expect([...probe.done]).toEqual([red.id]);
    stand(g, 10.5, 4.5);
    stand(g, 14.5, 4.5);
    look();
    expect([...probe.done]).toEqual([red.id, blue.id]);
    g.damage(1000);
    g.backToCheckpoint();
    look();
    expect([...probe.done]).toEqual([red.id]);
    // Continue after a reload: a new screen, the checkpoint's save brings the same list.
    const again = headlessGame(level, { settings: settingsWith(level, true) });
    const probe2 = new HudProbe(level);
    again.objectivesDone = () => [...probe2.done];
    again.onObjectives = (ids) => probe2.resetDone(ids);
    expect(again.backToCheckpoint(keptCheckpoint(g))).toBe(true);
    expect([...probe2.done]).toEqual([red.id]);
    // Restart the map: nothing done.
    g.restart();
    expect([...probe.done]).toEqual([]);
  });
});

describe('CKP-5: a checkpoint walked over during a dialogue that does not pause the game', () => {
  it('is taken the moment the dialogue is over, with the player put on it (the player stayed by it)', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsWith(level, true) });
    // A line being said that does not hold the game (as a radio line does).
    let talking = true;
    Object.defineProperty(g.talk, 'active', { configurable: true, get: () => talking });
    expect(g.talk.active).toBe(true);
    stand(g, 10.5, 4.5, 0.2);
    stand(g, 10.9, 4.9, 0.2);
    expect(g.state().checkpoint).toBe(0);
    talking = false;
    g.simulate({}, 0.1);
    expect(g.state().checkpoint).toBe(1);
    g.damage(1000);
    g.backToCheckpoint();
    expect(Math.hypot(g.state().x - 10.5, g.state().y - 4.5)).toBeLessThan(0.05);
  });

  it('CKP-25: walked over and on, the key after it picked up on the way: still taken when the dialogue is over, and dying comes back on it', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsWith(level, true) });
    let talking = true;
    Object.defineProperty(g.talk, 'active', { configurable: true, get: () => talking });
    for (let x = 8.5; x <= 15; x += 0.25) stand(g, x, 4.5, 0.05);
    expect(g.state().keys).toContain('blue');
    expect(g.state().checkpoint).toBe(0);
    g.simulate({}, 1);
    talking = false;
    g.simulate({}, 0.1);
    expect(g.state().checkpoint).toBe(1);
    g.damage(1000);
    g.backToCheckpoint();
    expect(Math.hypot(g.state().x - 10.5, g.state().y - 4.5)).toBeLessThan(0.05);
    // Kept with the checkpoint: the key is held, and not lying there again (never twice).
    expect(g.state().keys).toContain('blue');
    expect(g.state().pickups.some((pk) => pk.type === 'key_blue' && !pk.taken)).toBe(false);
  });

  it('CKP-23: the player hurt since: not taken (never a checkpoint with the world moved on); walked over again later, taken', () => {
    const level = hall();
    const g = headlessGame(level, { settings: settingsWith(level, true) });
    let talking = true;
    Object.defineProperty(g.talk, 'active', { configurable: true, get: () => talking });
    stand(g, 10.5, 4.5, 0.2);
    stand(g, 12.5, 4.5, 0.2);
    g.damage(10);
    talking = false;
    g.simulate({}, 0.1);
    expect(g.dead).toBe(false);
    expect(g.state().checkpoint).toBe(0);
    // Walked over again with nobody talking: taken.
    stand(g, 10.5, 4.5, 0.2);
    expect(g.state().checkpoint).toBe(1);
  });
});

describe('block 3 part 2.4: the checkpoint spot blocked (a map changed since a game was kept for Continue)', () => {
  /** Reach checkpoint 1 in `level` and keep its save as Continue keeps it. */
  function kept(level: Level) {
    const g = headlessGame(level, { settings: settingsWith(level, true) });
    stand(g, 10.5, 4.5);
    return keptCheckpoint(g);
  }
  const barrelOnPad = (f: Floor) => push(f, { id: 'b1', type: 'barrel', x: 10.5, y: 4.5, angle: 0, props: {} });

  it('a barrel now on the spot: the nearest free floor around the same checkpoint, facing its way', () => {
    const cp = kept(hall());
    const changed = hall(barrelOnPad);
    const g = headlessGame(changed, { settings: settingsWith(changed, true) });
    expect(g.backToCheckpoint(cp)).toBe(true);
    const s = g.state();
    expect(s.checkpoint).toBe(1);
    const d = Math.hypot(s.x - 10.5, s.y - 4.5);
    expect(d).toBeGreaterThan(0.5);
    expect(d).toBeLessThanOrEqual(1.5);
    expect(Math.round(s.yaw)).toBe(90);
    // The player can move off it.
    const before = { x: s.x, y: s.y };
    g.simulate({ forward: 1 }, 0.3);
    expect(Math.hypot(g.state().x - before.x, g.state().y - before.y)).toBeGreaterThan(0.3);
  });

  it('walled in all round: the map starts again, said plainly, never inside the wall', () => {
    const cp = kept(hall());
    const changed = hall((f) => {
      const around: number[] = [];
      for (let y = 1; y <= 8; y++) for (let x = 7; x <= 13; x++) if (x !== 10 || y !== 4) around.push(y * f.width + x);
      return barrelOnPad(updateCells(f, around, (c) => ({ ...c, kind: 'wall' })));
    });
    const g = headlessGame(changed, { settings: settingsWith(changed, true) });
    const said: string[] = [];
    g.onMessage = (t) => said.push(t);
    expect(g.backToCheckpoint(cp)).toBe(true);
    expect(g.state().checkpoint).toBe(0);
    expect(Math.hypot(g.state().x - 2.5, g.state().y - 4.5)).toBeLessThan(0.05);
    expect(said.join(' ')).toContain('Checkpoint 1 is blocked, so the map starts again.');
  });
});

// ---------------------------------------------------------------- modes and co-op

const person = (slot: number, name: string): RosterEntry => ({ slot, name, color: slot, team: slot % 2, bot: false });
const mpSettings = () => ({ ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true });

describe('block 3 part 3: checkpoints only alone and in co-op', () => {
  it('the one check: single and co-op yes; deathmatch, team and horde no', () => {
    expect(['single', 'coop', 'deathmatch', 'team', 'horde', 'other'].map(checkpointsActive)).toEqual([true, true, false, false, false, false]);
  });

  const modes: [MatchMode, TeamGoal | null][] = [
    ['deathmatch', null],
    ['team', 'kills'],
    ['team', 'hill'],
    ['team', 'points'],
    ['team', 'flag'],
    ['horde', null],
  ];
  for (const [mode, goal] of modes)
    it(`${mode}${goal ? ` (${goal})` : ''}: a checkpoint on the map does nothing`, () => {
      const level = hall();
      const settings = mpSettings();
      if (goal) settings.team = { ...settings.team, goal };
      const m: MatchSetup = { mode, role: 'host', online: false, localSlot: 0, roster: [person(0, 'Me')], settings };
      const g = headlessGame(level, { match: m, settings: settingsWith(level, true) });
      const said: string[] = [];
      g.onMessage = (t) => said.push(t);
      stand(g, 10.5, 4.5, 0.5);
      const s = g.state();
      expect(s.checkpoint).toBe(0);
      expect(s.checkpoints).toEqual([]);
      expect(said.some((t) => /checkpoint/i.test(t))).toBe(false);
      expect(g.respawnSafety()).toBe(false);
    });
});

// Co-op with two real games over an in-memory link (SIMULATED network): src/runtime/ckqa-coop.test.ts (CKP-1, CKP-6, deaths at once,
// a lower checkpoint never taking over). Two real browsers: tests/e2e/ckrt-checkpoints.spec.ts.
describe('co-op: the checkpoint message', () => {
  it('protocol 5: the checkpoint message both ways, checked like every other', () => {
    expect(NET_PROTOCOL).toBe(5);
    expect(guestEvent({ k: 'cp', id: 'cp1' })).toEqual({ k: 'cp', id: 'cp1' });
    expect(hostEvent({ k: 'cp', id: 'cp1' })).toEqual({ k: 'cp', id: 'cp1' });
    expect(guestEvent({ k: 'cp', id: 5 })).toBeNull();
    expect(hostEvent({ k: 'cp' })).toBeNull();
  });

});
