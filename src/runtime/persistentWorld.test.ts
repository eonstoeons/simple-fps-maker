/**
 * CKRT: Persistent World Respawn and switching between it and Normal Checkpoints (owner checkpoint spec, blocks 5, 6 and 7)
 * in the real game with no screen (src/project/playable/headless.ts: the game's own Game class). Normal Checkpoints is the
 * snapshot restore it always was (tests here and in checkpointRespawn.test.ts); Persistent World Respawn puts the player
 * back at the latest checkpoint with the world as it is. The state contract: .agents/ckpt/state-contract.md.
 */
import { describe, expect, it } from 'vitest';
import { createLevel, createProject, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { DEFAULT_MULTIPLAYER, type MatchMode } from '../project/multiplayer';
import { normalizeProject } from '../project/normalize';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory, type GameEvent } from '../project/story';
import type { Cell, CheckpointRespawn, Floor, GameSettings, Level, Thing } from '../project/types';
import type { ActiveCheckpoint, Game, QuickSave } from './game';
import type { MatchSetup } from './match';

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
const ev = (id: string, trigger: GameEvent['trigger'], actions: GameEvent['actions'], once = true): GameEvent => ({ id, name: id, trigger, actions, once });

const BASE = createLevel('pwr', 42, 12);
const FID = BASE.floors[0].id;

/**
 * One long hall (inside x 1..38, y 1..10): the start at (3, 5) facing east; a red key at (6, 5); checkpoint 1 at (10, 5)
 * facing east; a blue key at (13, 5) and bullets at (14, 7) after it; a secret cell at (15, 8); a wall at x 18 with a
 * switch-only door at (18, 5) that an event opens when the player walks up to it (x 16, y 4..6); beyond, two zombies
 * shut in a box of their own (x 31..38, y 8..10: they cannot reach anyone). Checkpoint 1's own event says something.
 */
function hall(more: (f: Floor) => Floor = (f) => f, events: GameEvent[] = []): Level {
  let f: Floor = createRoom({ ...BASE.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, LOOK);
  const wall: [number, number][] = [];
  for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([18, y]);
  for (let y = 8; y <= 10; y++) wall.push([30, y]);
  for (let x = 30; x <= 38; x++) wall.push([x, 7]);
  f = setCells(f, wall, { kind: 'wall' });
  f = placeDoor(f, { x: 18, y: 5 }, { texture: 'door_metal', key: null, remote: true });
  f = push(f, { id: 'cp1', type: 'checkpoint', x: 10.5, y: 5.5, props: { order: 1 } });
  f = placeThing(f, 'key_red', { x: 6, y: 5 }, 0, 'red');
  f = placeThing(f, 'key_blue', { x: 13, y: 5 }, 0, 'blue');
  f = placeThing(f, 'ammo_bullets', { x: 14, y: 7 }, 0, 'ammo1');
  f = push(f, { id: 'z1', type: 'enemy_zombie', x: 33.5, y: 9.5 });
  f = push(f, { id: 'z2', type: 'enemy_zombie', x: 36.5, y: 9.5 });
  f = placeThing(f, 'exit', { x: 37, y: 3 }, 0, 'exit');
  f = updateCells(f, [8 * f.width + 15], (c) => ({ ...c, secret: true }));
  f = more(f);
  const level = setMapPlayerStart({ ...BASE, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  return {
    ...level,
    story: {
      ...level.story,
      events: [
        ev('gate', { kind: 'enter', area: { floor: FID, x: 16, y: 4, w: 1, h: 3 } }, [{ do: 'door', floor: FID, x: 18, y: 5, open: true }]),
        ev('cpSays', { kind: 'checkpoint', thing: 'cp1' }, [{ do: 'message', text: 'Checkpoint event' }], false),
        ...events,
      ],
    },
  };
}

/** The hall with an arena past the gate: walking in (x 22..29, y 1..6) shuts the gate and shows a zombie; killing it opens the gate. */
const arenaHall = () =>
  hall(
    (f) => push(f, { id: 'boss', type: 'enemy_zombie', x: 26.5, y: 3.5, props: { hidden: true } }),
    [
      ev('lock', { kind: 'enter', area: { floor: FID, x: 22, y: 1, w: 8, h: 6 } }, [
        { do: 'door', floor: FID, x: 18, y: 5, open: false },
        { do: 'show', thing: 'boss' },
      ]),
      ev('free', { kind: 'kill', thing: 'boss' }, [{ do: 'door', floor: FID, x: 18, y: 5, open: true }]),
    ],
  );

function settingsFor(level: Level, respawn: CheckpointRespawn | undefined, safeguard = false): GameSettings {
  const s = defaultSettings('pwr', level.id);
  if (respawn) s.checkpointRespawn = respawn;
  else delete s.checkpointRespawn;
  if (!safeguard) delete s.preventResourceSoftlocks;
  return s;
}
const game = (level: Level, respawn?: CheckpointRespawn, safeguard = false) =>
  headlessGame(level, { story: emptyStory(), settings: settingsFor(level, respawn, safeguard) });

function stand(g: Game, x: number, y: number, secs = 0.2): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
type Inside = {
  enemies: { id: string; health: number; mode: string }[];
  hurtEnemy(e: unknown, amount: number): void;
  checkpoint: ActiveCheckpoint | null;
  doors: { x: number; y: number; open: number; target: number }[];
};
const inside = (g: Game) => g as unknown as Inside;
const enemy = (g: Game, id: string) => inside(g).enemies.find((e) => e.id === id)!;
const hurt = (g: Game, id: string, n: number) => inside(g).hurtEnemy(enemy(g, id), n);
const gate = (g: Game) => g.state().doors.find((d) => d.x === 18 && d.y === 5)!.open;
const taken = (g: Game, type: string) => g.state().pickups.filter((p) => p.type === type && p.taken).length;
const lying = (g: Game, type: string) => g.state().pickups.filter((p) => p.type === type && !p.taken).length;
const fired = (g: Game) => g.storyRunner.count;

/** Reach checkpoint 1 (red key on the way), then after it: blue key, bullets, the secret, the gate opened, z1 killed, z2 hurt. */
function playOn(g: Game): void {
  stand(g, 6.5, 5.5);
  stand(g, 10.5, 5.5);
  expect(g.state().checkpoint).toBe(1);
  stand(g, 13.5, 5.5);
  stand(g, 14.5, 7.5);
  stand(g, 15.5, 8.5);
  stand(g, 16.5, 5.5, 2);
  hurt(g, 'z1', 1000);
  hurt(g, 'z2', 5);
}

describe('the setting: Normal Checkpoints unless Persistent World Respawn is chosen', () => {
  it('new projects: Normal; an older project (no setting): Normal; Persistent survives save and reopen; anything else is Normal', () => {
    const p = createProject('New');
    expect(p.settings.checkpointRespawn).toBeUndefined();
    const raw = JSON.parse(JSON.stringify(p));
    expect(normalizeProject(raw).project.settings.checkpointRespawn).toBeUndefined();
    raw.settings.checkpointRespawn = 'persistent';
    const again = normalizeProject(JSON.parse(JSON.stringify(normalizeProject(raw).project))).project;
    expect(again.settings.checkpointRespawn).toBe('persistent');
    for (const junk of ['normal', 'PERSISTENT', 1, true, null]) {
      raw.settings.checkpointRespawn = junk;
      expect(normalizeProject(raw).project.settings.checkpointRespawn).toBeUndefined();
    }
  });

  it('the game takes it from the settings, the playthrough choice over it; checkpoints are numbered and placed the same either way', () => {
    const level = hall();
    const n = game(level);
    const pw = game(level, 'persistent');
    expect([n.checkpointRespawn, pw.checkpointRespawn]).toEqual(['normal', 'persistent']);
    expect(headlessGame(level, { settings: settingsFor(level, 'persistent'), checkpointRespawn: 'normal' }).checkpointRespawn).toBe('normal');
    expect(pw.state().checkpoints).toEqual(n.state().checkpoints);
  });
});

describe('Normal Checkpoints: exactly as before (regression)', () => {
  it('dying goes back to the game as it was at the checkpoint: the enemy alive again, the key and bullets lying there again, the gate shut', () => {
    const g = game(hall());
    playOn(g);
    expect(enemy(g, 'z1').mode).toBe('dead');
    expect(gate(g)).toBeGreaterThan(0.9);
    const events = fired(g);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect([s.x, s.y, Math.round(s.yaw)]).toEqual([10.5, 5.5, 0]);
    expect(enemy(g, 'z1').mode).not.toBe('dead');
    expect(enemy(g, 'z2').health).toBe(enemy(game(hall()), 'z2').health);
    expect(s.keys).toEqual(['red']);
    expect([lying(g, 'key_blue'), lying(g, 'ammo_bullets')]).toEqual([1, 1]);
    g.simulate({}, 0.1);
    expect(gate(g)).toBe(0);
    // The checkpoint's own event happens again, as the moment it was reached comes back (CKRT state contract).
    expect(fired(g)).toBeGreaterThan(0);
    expect(events).toBeGreaterThan(0);
  });
});

describe('CKP-23 / CKP-25: a checkpoint crossed while a radio line is said (Normal Checkpoints)', () => {
  it('a map event since the crossing (the gate opening as the player walks up to it): it is not taken when the line ends', () => {
    const g = game(hall());
    let talking = true;
    Object.defineProperty(g.talk, 'active', { configurable: true, get: () => talking });
    stand(g, 10.5, 5.5);
    stand(g, 16.5, 5.5, 0.5);
    expect(inside(g).doors.find((d) => d.x === 18 && d.y === 5)!.target).toBe(1);
    talking = false;
    g.simulate({}, 0.1);
    expect(g.state().checkpoint).toBe(0);
  });

  it('walking on with nothing happening: taken when the line ends; the gate event still ahead runs again after a death', () => {
    const g = game(hall());
    let talking = true;
    Object.defineProperty(g.talk, 'active', { configurable: true, get: () => talking });
    for (let x = 9; x <= 12; x += 0.25) stand(g, x, 5.5, 0.05);
    talking = false;
    g.simulate({}, 0.1);
    expect(g.state().checkpoint).toBe(1);
    stand(g, 16.5, 5.5, 0.5);
    g.damage(1000);
    g.backToCheckpoint();
    expect(Math.hypot(g.state().x - 10.5, g.state().y - 5.5)).toBeLessThan(0.05);
    expect(inside(g).doors.find((d) => d.x === 18 && d.y === 5)!.target).toBe(0);
  });
});

describe('Persistent World Respawn', () => {
  it('back at the checkpoint, facing its way, with the world as it is: nothing comes back, nothing is undone', () => {
    const g = game(hall(), 'persistent');
    playOn(g);
    const before = g.state();
    const z2 = enemy(g, 'z2').health;
    const kept = g.carryOut();
    g.setCondition(7);
    const events = fired(g);
    g.damage(1000);
    expect(g.dead).toBe(true);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect(s.dead).toBe(false);
    expect(s.checkpoint).toBe(1);
    expect([s.x, s.y, Math.round(s.yaw)]).toEqual([10.5, 5.5, 0]);
    expect(s.health).toBe(100);
    // Enemies as they were: the dead one stays dead, the hurt one keeps its wound; no kill counted twice.
    expect(enemy(g, 'z1').mode).toBe('dead');
    expect(enemy(g, 'z2').health).toBe(z2);
    expect(s.kills).toBe(before.kills);
    // Keys, items and ammo as they were: nothing to pick up again, nothing given (Prevent resource softlocks off here).
    expect(s.keys).toEqual(['red', 'blue']);
    expect([taken(g, 'key_red'), taken(g, 'key_blue'), taken(g, 'ammo_bullets')]).toEqual([1, 1, 1]);
    expect([lying(g, 'key_blue'), lying(g, 'ammo_bullets')]).toEqual([0, 0]);
    const c = g.carryOut();
    expect([c.owned, c.mags, c.reserve]).toEqual([kept.owned, kept.mags, kept.reserve]);
    // The gate the event opened stays open; the secret stays found; no event happens again (the checkpoint's neither).
    g.simulate({}, 0.5);
    expect(gate(g)).toBeGreaterThan(0.9);
    expect(s.secrets.found).toBe(1);
    expect(fired(g)).toBe(events);
    // The player can walk on through the gate.
    stand(g, 17.5, 5.5);
    g.simulate({ forward: 1 }, 0.6);
    expect(g.state().x).toBeGreaterThan(18.5);
    // Restart from checkpoint (or a second press): the record this comeback kept, so nothing that was done comes back.
    expect(g.backToCheckpoint()).toBe(true);
    const r = g.state();
    expect([r.dead, r.x, r.y, r.health, r.kills]).toEqual([false, 10.5, 5.5, 100, before.kills]);
    expect([enemy(g, 'z1').mode, enemy(g, 'z2').health]).toEqual(['dead', z2]);
    expect([lying(g, 'key_blue'), lying(g, 'ammo_bullets')]).toEqual([0, 0]);
    expect(gate(g)).toBeGreaterThan(0.9);
  });

  it('before any checkpoint: back at the start of the map, the world kept', () => {
    const g = game(hall(), 'persistent');
    stand(g, 6.5, 5.5);
    hurt(g, 'z1', 1000);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect([s.x, s.y, Math.round(s.yaw), s.checkpoint, s.health]).toEqual([3.5, 5.5, 0, 0, 100]);
    expect(s.keys).toEqual(['red']);
    expect(enemy(g, 'z1').mode).toBe('dead');
  });

  it('ten deaths in a row at one checkpoint: the same place, health, kit and world every time (no drift, no farming)', () => {
    const g = game(hall(), 'persistent', true);
    playOn(g);
    let first = '';
    for (let i = 0; i < 10; i++) {
      g.damage(1000);
      expect(g.backToCheckpoint()).toBe(true);
      const s = g.state();
      const c = g.carryOut();
      const now = JSON.stringify({
        at: [s.x, s.y, s.yaw, s.checkpoint],
        health: s.health,
        kit: [c.owned, c.mags, c.reserve, s.keys],
        world: [s.pickups, s.enemies.map((e) => [e.id, e.health, e.mode === 'dead']), s.secrets, s.kills, s.checkpoints],
      });
      if (i === 0) first = now;
      expect(now).toBe(first);
      expect(s.pickups.length).toBe(g.state().pickups.length);
    }
  });

  it('with Prevent resource softlocks: raised to its floor only, never more, never twice', () => {
    const g = game(hall(), 'persistent', true);
    stand(g, 10.5, 5.5);
    const i = g as unknown as { reserve: Record<string, number>; mags: Record<string, number> };
    for (const k of Object.keys(i.reserve)) i.reserve[k] = 0;
    for (const k of Object.keys(i.mags)) i.mags[k] = 0;
    g.damage(1000);
    g.backToCheckpoint();
    const once = g.carryOut();
    expect(once.reserve.bullets).toBe(24);
    g.damage(1000);
    g.backToCheckpoint();
    expect(g.carryOut().reserve).toEqual(once.reserve);
  });

  it('an arena that shut the player in: dying there opens it; walking back in shuts it again with its enemy as it was; killing it frees the way', () => {
    const g = game(arenaHall(), 'persistent');
    playOn(g);
    stand(g, 24.5, 3.5, 2);
    expect(gate(g)).toBeLessThan(0.1);
    hurt(g, 'boss', 3);
    const boss = enemy(g, 'boss').health;
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 1.2);
    // Not shut out: the gate is open again and the boss keeps its wound.
    expect(gate(g)).toBeGreaterThan(0.9);
    expect(enemy(g, 'boss').health).toBe(boss);
    // Back in: the arena shuts again (the event went off again), the boss is the same one, not a second.
    stand(g, 24.5, 3.5, 2);
    expect(gate(g)).toBeLessThan(0.1);
    expect(g.state().enemies.filter((e) => e.id === 'boss')).toHaveLength(1);
    // Killing it opens the way: it can be finished.
    hurt(g, 'boss', 1000);
    g.simulate({}, 2);
    expect(gate(g)).toBeGreaterThan(0.9);
  });

  it('a trap ahead (taking the bullets shuts the gate the player has not gone through yet): dying on the near side leaves it shut', () => {
    const g = game(
      hall((f) => f, [ev('trap', { kind: 'pickup', thing: 'ammo1' }, [{ do: 'door', floor: FID, x: 18, y: 5, open: false }])]),
      'persistent',
    );
    stand(g, 10.5, 5.5);
    stand(g, 16.5, 5.5, 2);
    expect(gate(g)).toBeGreaterThan(0.9);
    stand(g, 14.5, 7.5, 2);
    expect(gate(g)).toBeLessThan(0.1);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 1.5);
    // Not a lock-in (the player was never shut off from the checkpoint): the trap still stands in the way.
    expect(gate(g)).toBeLessThan(0.1);
    expect(g.storyRunner.fired.has('trap')).toBe(true);
  });

  it('a barricade an event put across the way (a solid object, not a door): dying behind it takes it away until they go back in', () => {
    const level = hall(
      (f) => push(f, { id: 'crate', type: 'barrel', x: 18.5, y: 5.5, props: { hidden: true } }),
      [ev('block', { kind: 'enter', area: { floor: FID, x: 22, y: 1, w: 8, h: 6 } }, [{ do: 'show', thing: 'crate' }])],
    );
    const g = game(level, 'persistent');
    stand(g, 10.5, 5.5);
    stand(g, 16.5, 5.5, 2);
    expect(gate(g)).toBeGreaterThan(0.9);
    stand(g, 24.5, 3.5, 0.5);
    expect(g.state().barrels.filter((b) => b.id === 'crate' && !b.gone)).toHaveLength(1);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    expect(g.state().barrels.filter((b) => b.id === 'crate')).toHaveLength(0);
    expect(g.storyRunner.fired.has('block')).toBe(false);
  });

  it('a checkpoint hidden by an event after it was reached: back where it was, never back at the start', () => {
    const g = game(
      hall((f) => f, [ev('hideCp', { kind: 'checkpoint', thing: 'cp1' }, [{ do: 'hide', thing: 'cp1' }])]),
      'persistent',
    );
    stand(g, 10.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    expect(g.state().checkpoints).toHaveLength(0);
    stand(g, 14.5, 5.5);
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    expect([s.x, s.y, Math.round(s.yaw), s.checkpoint]).toEqual([10.5, 5.5, 0, 1]);
  });

  it('a checkpoint blocked now (an enemy standing on it): the nearest free floor around it, never a step back', () => {
    const g = game(hall(), 'persistent');
    playOn(g);
    // An enemy standing on the pad (alive, solid): z2 brought there.
    const z = enemy(g, 'z2') as unknown as { x: number; y: number; body: { x: number; y: number } };
    z.x = z.body.x = 10.5;
    z.y = z.body.y = 5.5;
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    const s = g.state();
    const d = Math.hypot(s.x - 10.5, s.y - 5.5);
    expect(d).toBeGreaterThan(0.5);
    expect(d).toBeLessThan(3.6);
    expect(s.checkpoint).toBe(1);
    expect(Math.round(s.yaw)).toBe(0);
  });
});

describe('switching during play (block 6): from the next death on, nothing else changes', () => {
  it('switching is not a death, a restart or a checkpoint: everything stays as it is', () => {
    const g = game(hall());
    playOn(g);
    const a = JSON.stringify(g.state());
    for (const m of ['persistent', 'normal', 'persistent', 'normal'] as const) {
      expect(g.setCheckpointRespawn(m)).toBe(true);
      expect(g.checkpointRespawn).toBe(m);
    }
    expect(JSON.stringify(g.state())).toBe(a);
    expect(g.setCheckpointRespawn('other' as CheckpointRespawn)).toBe(false);
  });

  it('Normal → Persistent: the next death keeps the world as it is now', () => {
    const g = game(hall());
    playOn(g);
    g.setCheckpointRespawn('persistent');
    g.damage(1000);
    g.backToCheckpoint();
    expect(enemy(g, 'z1').mode).toBe('dead');
    expect(g.state().keys).toEqual(['red', 'blue']);
  });

  it('Persistent → Normal: the next death goes back to the checkpoint as it was kept (reached, or last come back to)', () => {
    const g = game(hall(), 'persistent');
    playOn(g);
    // Persistent death: z1 stays dead, and this is now what the checkpoint keeps.
    g.damage(1000);
    g.backToCheckpoint();
    // After it: the blue key's twin is gone already; kill z2 now, then switch to Normal and die.
    hurt(g, 'z2', 1000);
    g.setCheckpointRespawn('normal');
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    // Back to the record: z1 dead (kept at the Persistent death), z2 alive again (killed after it); no mixed state.
    expect(enemy(g, 'z1').mode).toBe('dead');
    expect(enemy(g, 'z2').mode).not.toBe('dead');
    expect(g.state().keys).toEqual(['red', 'blue']);
    expect([g.state().x, g.state().y]).toEqual([10.5, 5.5]);
  });

  it('switching back and forth with deaths in between: checkpoints, numbers and items never doubled or lost', () => {
    const g = game(hall());
    playOn(g);
    const cps = JSON.stringify(g.state().checkpoints);
    const things = g.state().pickups.length;
    for (let i = 0; i < 8; i++) {
      g.setCheckpointRespawn(i % 2 ? 'normal' : 'persistent');
      g.damage(1000);
      expect(g.backToCheckpoint()).toBe(true);
      const s = g.state();
      expect(s.checkpoint).toBe(1);
      expect(JSON.stringify(s.checkpoints)).toBe(cps);
      expect(s.pickups.length).toBe(things);
      expect(s.keys.filter((k) => k === 'blue').length).toBeLessThanOrEqual(1);
      expect(taken(g, 'key_blue') + lying(g, 'key_blue')).toBe(1);
    }
  });
});

describe('saves: Continue and quick saves keep what Persistent World Respawn kept', () => {
  it('Continue after a Persistent death comes back to the world as it was then', () => {
    const level = hall();
    const g = game(level, 'persistent');
    playOn(g);
    g.damage(1000);
    g.backToCheckpoint();
    const cp = inside(g).checkpoint!;
    const kept = structuredClone({ ...cp, save: { ...cp.save!, seen: [] } });
    const later = game(level, 'persistent');
    expect(later.backToCheckpoint(kept)).toBe(true);
    expect(enemy(later, 'z1').mode).toBe('dead');
    expect(later.state().keys).toEqual(['red', 'blue']);
    expect(later.state().checkpoint).toBe(1);
  });

  it('CKP-28: a game kept before the map was changed: its pickups as the map is now (removed: gone, added: there, taken: still taken)', () => {
    const g = game(hall());
    stand(g, 6.5, 5.5);
    stand(g, 10.5, 5.5);
    expect(g.state().checkpoint).toBe(1);
    const cp = inside(g).checkpoint!;
    const kept = structuredClone({ ...cp, save: { ...cp.save!, seen: [] } });
    // The game updated since: the bullets after the checkpoint taken out, a medkit put in.
    const changed = hall((f) => placeThing({ ...f, things: f.things.filter((t) => t.id !== 'ammo1') }, 'pickup_medkit', { x: 12, y: 7 }, 0, 'med1'));
    for (const respawn of ['normal', 'persistent'] as const) {
      const later = game(changed, respawn);
      expect(later.backToCheckpoint(kept)).toBe(true);
      expect([lying(later, 'ammo_bullets'), lying(later, 'pickup_medkit'), lying(later, 'key_red'), taken(later, 'key_red'), lying(later, 'key_blue')]).toEqual(
        [0, 1, 0, 1, 1],
      );
      expect(later.state().keys).toEqual(['red']);
    }
  });

  it('CKP-29: Persistent, dying while a line is being said: the comeback is kept for Continue once the line is over', () => {
    const g = game(hall(), 'persistent');
    playOn(g);
    let talking = false;
    Object.defineProperty(g.talk, 'active', { configurable: true, get: () => talking });
    talking = true;
    g.damage(1000);
    expect(g.backToCheckpoint()).toBe(true);
    g.simulate({}, 0.5);
    talking = false;
    g.simulate({}, 0.1);
    const cp = inside(g).checkpoint!;
    const kept = structuredClone({ ...cp, save: { ...cp.save!, seen: [] } });
    const later = game(hall(), 'persistent');
    expect(later.backToCheckpoint(kept)).toBe(true);
    expect([enemy(later, 'z1').mode, later.state().kills, later.state().keys]).toEqual(['dead', g.state().kills, ['red', 'blue']]);
    expect(Math.hypot(later.state().x - 10.5, later.state().y - 5.5)).toBeLessThan(0.05);
  });

  it('doors and lifts are found by their place on the map, not their place in a list (older saves: the list)', () => {
    const level = hall((f) => placeDoor(f, { x: 18, y: 9 }, { texture: 'door_metal', key: null }));
    const g = game(level);
    stand(g, 16.5, 5.5, 2);
    expect(gate(g)).toBeGreaterThan(0.9);
    const save = g.snapshot()!;
    expect(save.doors.every((d) => typeof d.x === 'number' && typeof d.y === 'number')).toBe(true);
    // The same doors listed the other way round: each still gets its own state.
    const turned: QuickSave = { ...save, doors: [...save.doors].reverse() };
    const h = game(level);
    expect(h.restore(turned)).toBe(true);
    h.simulate({}, 0.1);
    expect(gate(h)).toBeGreaterThan(0.9);
    expect(h.state().doors.find((d) => d.y === 9)!.open).toBe(0);
    // An older save (no places): by the list, as before.
    const old: QuickSave = { ...save, doors: save.doors.map(({ open, target, wait, held }) => ({ open, target, wait, held })) };
    const o = game(level);
    expect(o.restore(old)).toBe(true);
    o.simulate({}, 0.1);
    expect(gate(o)).toBeGreaterThan(0.9);
    expect(o.state().doors.find((d) => d.y === 9)!.open).toBe(0);
  });

  it('lifts too: by place, and a save from before (no places) by the list as it always was', () => {
    // Two lifts on their own at (5, 8) and (8, 8), each going up 8 steps.
    const level = hall((f) =>
      setCells(
        f,
        [
          [5, 8],
          [8, 8],
        ],
        { lift: { to: f.cells[8 * f.width + 5].floorHeight + 8, wait: 100, speed: 16 } },
      ),
    );
    const g = game(level);
    type Lift = { pos: number; target: number; rest: number; cells: { x: number; y: number }[] };
    const lifts = (x: Game) => (x as unknown as { lifts: Lift[] }).lifts;
    const at = (x: Game, cx: number) => lifts(x).find((l) => l.cells.some((c) => c.x === cx))!;
    expect(lifts(g)).toHaveLength(2);
    // The lift at x 8 is up; the one at x 5 is down.
    const up = at(g, 8);
    up.pos = up.target = up.rest + 8;
    const save = g.snapshot()!;
    expect(save.lifts.every((l) => typeof l.x === 'number')).toBe(true);
    const h = game(level);
    expect(h.restore({ ...save, lifts: [...save.lifts].reverse() })).toBe(true);
    expect([at(h, 5).pos - at(h, 5).rest, at(h, 8).pos - at(h, 8).rest]).toEqual([0, 8]);
    // A save made before this change (no places): each lift by its place in the list, as before.
    const old: QuickSave = { ...save, lifts: save.lifts.map(({ pos, target, wait, held }) => ({ pos, target, wait, held })) };
    const o = game(level);
    expect(o.restore(old)).toBe(true);
    expect([at(o, 5).pos - at(o, 5).rest, at(o, 8).pos - at(o, 8).rest]).toEqual([0, 8]);
  });

  it('block 7: a checkpoint kept with an old number comes back with the number the map gives it now', () => {
    const level = hall();
    const g = game(level);
    stand(g, 10.5, 5.5);
    const cp = inside(g).checkpoint!;
    const kept = structuredClone({ ...cp, n: 4, save: { ...cp.save!, seen: [] } });
    const later = game(level);
    expect(later.backToCheckpoint(kept)).toBe(true);
    expect(later.state().checkpoint).toBe(1);
    expect(inside(later).checkpoint!.n).toBe(1);
  });
});

describe('only alone: co-op always keeps the world, deathmatch, team and horde have no checkpoints', () => {
  const modes: MatchMode[] = ['coop', 'deathmatch', 'team', 'horde'];
  for (const mode of modes)
    it(`${mode}: the setting changes nothing`, () => {
      const level = hall();
      const m: MatchSetup = {
        mode,
        role: 'host',
        online: false,
        localSlot: 0,
        roster: [{ slot: 0, name: 'Me', color: 0, team: mode === 'team' ? 0 : -1, bot: false }],
        settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true },
      };
      const g = headlessGame(level, { match: m, settings: settingsFor(level, 'persistent') });
      expect(g.persistentWorld).toBe(false);
      g.damage(1000);
      expect(g.backToCheckpoint()).toBe(false);
    });

  it('alone with Persistent World Respawn: on', () => {
    expect(game(hall(), 'persistent').persistentWorld).toBe(true);
    expect(game(hall()).persistentWorld).toBe(false);
  });
});

describe('CKP-7: co-op, the whole team down inside an arena that shut behind them', () => {
  it('the arena opens and its lock is set to go again (co-op never winds back, so this is what keeps it finishable)', () => {
    const level = arenaHall();
    const m: MatchSetup = {
      mode: 'coop',
      role: 'host',
      online: false,
      localSlot: 0,
      roster: [{ slot: 0, name: 'Me', color: 0, team: -1, bot: false }],
      settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true },
    };
    const g = headlessGame(level, { match: m, story: emptyStory(), settings: settingsFor(level, undefined) });
    g.simulate({}, 0.5);
    stand(g, 16.5, 5.5, 2);
    expect(gate(g)).toBeGreaterThan(0.9);
    stand(g, 24.5, 3.5, 2);
    expect(gate(g)).toBeLessThan(0.1);
    expect(g.storyRunner.fired.has('lock')).toBe(true);
    g.damage(1000);
    expect(g.dead).toBe(true);
    g.simulate({}, 1.5);
    expect(gate(g)).toBeGreaterThan(0.9);
    expect(g.storyRunner.fired.has('lock')).toBe(false);
  });
});
