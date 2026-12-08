/**
 * What the HUD works out from the game as it runs, without changing the game:
 * hit and kill markers, where an attack came from, the enemy just hit and its
 * health, the map's objectives (which are done, which is next, where its
 * marker is), and the collectibles counter.
 *
 * The game's public state (Game.state()) is read a few times a second; the
 * parts of the HUD that need it subscribe to the probe (useProbe).
 */
import { useSyncExternalStore } from 'react';
import { flagName } from '../project/dialogue';
import { currentObjective, visibleObjectives, type Objective } from '../project/story';
import { thingInfo } from '../project/things';
import type { Level, Thing, ThingType } from '../project/types';
import type { GameState } from '../runtime/game';
import { relativeAngle } from '../project/hud';

/** A placed object and where it is: its floor (index) and the height of the floor under it (height steps). */
export interface ThingSpot {
  thing: Thing;
  floor: number;
  z: number;
}

export function thingSpots(level: Level): Map<string, ThingSpot> {
  const out = new Map<string, ThingSpot>();
  level.floors.forEach((f, i) => {
    for (const t of f.things) {
      const cx = Math.max(0, Math.min(f.width - 1, Math.floor(t.x)));
      const cy = Math.max(0, Math.min(f.height - 1, Math.floor(t.y)));
      const cell = f.cells[cy * f.width + cx];
      out.set(t.id, { thing: t, floor: i, z: f.elevation + (cell?.floorHeight ?? 0) });
    }
  });
  return out;
}

/** The map's artifacts that can be taken (they count as collectibles). */
export function collectibleIds(level: Level): string[] {
  return level.floors.flatMap((f) => f.things.filter((t) => t.type === 'artifact' && t.props.collect !== false).map((t) => t.id));
}

/** What the goal checks read from the game (a slice of GameState). */
export type GoalWorld = Pick<GameState, 'x' | 'y' | 'floor' | 'finished' | 'enemies' | 'pickups' | 'secrets'> & {
  read: ReadonlySet<string>;
  collected: ReadonlySet<string>;
  flags: ReadonlySet<string>;
  fired: ReadonlySet<string>;
};

export function goalWorld(s: GameState): GoalWorld {
  return {
    x: s.x,
    y: s.y,
    floor: s.floor,
    finished: s.finished,
    enemies: s.enemies,
    pickups: s.pickups,
    secrets: s.secrets,
    read: new Set(s.story.read),
    collected: new Set(s.story.collected),
    flags: new Set(s.story.flags),
    fired: new Set(s.story.fired),
  };
}

const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
const dead = (e: { health: number; mode: string }) => e.health <= 0 || e.mode === 'dead';
/** How close "get to an object" means, in cells. */
export const REACH = 2;

/** A placed pickup (key, weapon, ammo, health…) as the game has it, found by its type and place. */
function pickupOf(w: GoalWorld, t: Thing) {
  return w.pickups.find((p) => p.type === t.type && same(p.x, t.x) && same(p.y, t.y));
}

/** Has this objective's goal happened? */
export function goalMet(o: Objective, w: GoalWorld, spots: ReadonlyMap<string, ThingSpot>, collectibles: readonly string[]): boolean {
  const spot = o.thing ? spots.get(o.thing) : undefined;
  switch (o.goal) {
    case 'take': {
      if (!spot) return false;
      if (spot.thing.type === 'artifact') return w.collected.has(spot.thing.id);
      return pickupOf(w, spot.thing)?.taken ?? false;
    }
    case 'kill': {
      const e = o.thing ? w.enemies.find((x) => x.id === o.thing) : undefined;
      return !!e && dead(e);
    }
    case 'kill_all':
      return w.enemies.every(dead);
    case 'reach':
      return !!spot && spot.floor === w.floor && Math.hypot(spot.thing.x - w.x, spot.thing.y - w.y) <= REACH;
    case 'read':
      return !!o.thing && w.read.has(o.thing);
    case 'collect_all':
      return collectibles.every((id) => w.collected.has(id));
    case 'secrets':
      return w.secrets.found >= w.secrets.total;
    case 'flag':
      return !!o.flag && !!flagName(o.flag) && w.flags.has(flagName(o.flag));
    case 'event':
      return !!o.event && w.fired.has(o.event);
    case 'exit':
      return w.finished;
  }
}

/** Where an objective's marker points now (an enemy that moves is followed), or null. */
export function markerSpot(o: Objective, s: GameState, spots: ReadonlyMap<string, ThingSpot>): { x: number; y: number; z: number; floor: number } | null {
  if (!o.marker || !o.thing) return null;
  const spot = spots.get(o.thing);
  if (!spot) return null;
  if (spot.thing.type.startsWith('enemy_')) {
    const e = s.enemies.find((x) => x.id === o.thing);
    if (!e || dead(e)) return null;
    return { x: e.x, y: e.y, z: e.z, floor: spot.floor };
  }
  return { x: spot.thing.x, y: spot.thing.y, z: spot.z, floor: spot.floor };
}

/** Where on screen a point is: x and y from 0 to 1 (null when behind the player), and the angle to it. */
export function project(
  s: Pick<GameState, 'x' | 'y' | 'yaw' | 'pitch' | 'eyeZ' | 'aim'>,
  p: { x: number; y: number; z: number },
  aspect: number,
): { sx: number | null; sy: number; rel: number; dist: number } {
  const rel = relativeAngle(s.x, s.y, s.yaw, p.x, p.y);
  const dist = Math.hypot(p.x - s.x, p.y - s.y);
  // The same view the renderer draws: 90 degrees across on wide screens, at most 100 degrees high.
  const vf = Math.min((100 * Math.PI) / 180, 2 * Math.atan(1 / Math.max(0.2, aspect)));
  const zoom = Math.max(1, s.aim?.zoom ?? 1);
  const tanV = Math.tan(vf / 2) / zoom;
  const tanH = tanV * aspect;
  const r = (rel * Math.PI) / 180;
  const ahead = Math.cos(r) * dist;
  // Height: half a wall above the floor under it, from the eye (8 height steps make a wall as tall as a cell is wide).
  const up = (p.z + 3 - s.eyeZ) / 8;
  const vAngle = Math.atan2(up, Math.max(0.01, dist)) - s.pitch;
  const sy = Math.max(0.06, Math.min(0.94, 0.5 - (0.5 * Math.tan(Math.max(-1.4, Math.min(1.4, vAngle)))) / tanV));
  if (ahead <= 0.05) return { sx: null, sy, rel, dist };
  const sx = 0.5 + (0.5 * (Math.sin(r) * dist)) / ahead / tanH;
  return { sx: sx >= 0 && sx <= 1 ? sx : null, sy, rel, dist };
}

/** Which way an attack came from, as an angle from the view (positive: to the right), or null (a floor that hurts, drowning…). */
export function hurtFrom(s: GameState): number | null {
  if (s.hazard || s.water.under) return null;
  let best: { d: number; x: number; y: number } | null = null;
  // Shots flying near the player first (rockets, fireballs, bolts), then the nearest enemy that is awake.
  for (const f of s.shotsFlying) {
    const d = Math.hypot(f.x - s.x, f.y - s.y);
    if (d < 3 && (!best || d < best.d)) best = { d, x: f.x, y: f.y };
  }
  if (!best)
    for (const e of s.enemies) {
      if (dead(e) || !e.awake) continue;
      // An enemy that sees the player (or is right next to them) counts more than one that does not.
      const d = Math.hypot(e.x - s.x, e.y - s.y) * (e.sees || e.mode === 'attack' ? 1 : 2.5);
      if (d < 60 && (!best || d < best.d)) best = { d, x: e.x, y: e.y };
    }
  if (!best || (Math.abs(best.x - s.x) < 1e-3 && Math.abs(best.y - s.y) < 1e-3)) return null;
  return relativeAngle(s.x, s.y, s.yaw, best.x, best.y);
}

const enemyName = (type: string) => {
  try {
    return thingInfo(`enemy_${type}` as ThingType)?.name ?? type;
  } catch {
    return type;
  }
};

export interface ObjectiveView {
  o: Objective;
  done: boolean;
}

export interface MarkerView {
  id: string;
  text: string;
  /** Angle from the view (degrees; positive: right), distance in cells. */
  rel: number;
  dist: number;
  /** On screen (0 to 1), or null when off to the side or behind. */
  sx: number | null;
  sy: number;
  /** On another floor: above or below. */
  level: 'same' | 'up' | 'down';
}

/** What the probe shows; a new object each time something changes. */
export interface ProbeView {
  yaw: number;
  objectives: ObjectiveView[];
  /** Objective just finished (for a moment). */
  completed: { id: number; text: string } | null;
  markers: MarkerView[];
  /** Help for a player who is stuck: where the next goal is, while the way to it shows (game.ts stuckHint). */
  hint: (MarkerView & { kind: string; asked: boolean }) | null;
  collected: number;
  collectTotal: number;
  /** The last collectible taken (for a moment). */
  collectedNow: number;
  /** A shot hit or killed (counts up; the kind of the last one). */
  hit: { n: number; kind: 'hit' | 'kill' } | null;
  /** Recent attacks: angle (null: no direction) and when. */
  hurts: { n: number; rel: number | null; at: number }[];
  /** The enemy just hit, with the health it has left (0 to 1). */
  enemy: { id: string; name: string; health: number; at: number } | null;
}

export class HudProbe {
  readonly spots: Map<string, ThingSpot>;
  readonly collectibles: string[];
  readonly objectives: Objective[];
  readonly chain: boolean;
  /** Objectives done (ids), in the order they were done. */
  readonly done = new Set<string>();
  view: ProbeView;
  /** The screen's width / height (for markers). */
  aspect = 16 / 9;
  /** Seconds between reads of the game. */
  every = 0.06;
  private wait = 0;
  private health = new Map<string, number>();
  private full = new Map<string, number>();
  private shots = 0;
  private shotAt = -99;
  private clock = 0;
  private hitN = 0;
  private hurtN = 0;
  private doneN = 0;
  private listeners = new Set<() => void>();
  private last: GameState | null = null;

  private completedAt = -99;
  /** CKRT (CKP-2): the next read works the objectives out again without "done" messages (after an older save was loaded). */
  private quiet = false;

  constructor(level: Level) {
    this.spots = thingSpots(level);
    this.collectibles = collectibleIds(level);
    this.objectives = level.story.objectives ?? [];
    this.chain = level.story.chain !== false;
    this.view = {
      yaw: 0,
      objectives: visibleObjectives(this.objectives, this.chain, this.done).map((o) => ({ o, done: false })),
      completed: null,
      markers: [],
      hint: null,
      collected: 0,
      collectTotal: this.collectibles.length,
      collectedNow: 0,
      hit: null,
      hurts: [],
      enemy: null,
    };
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  private emit(patch: Partial<ProbeView>) {
    this.view = { ...this.view, ...patch };
    for (const l of this.listeners) l();
  }

  /** Once a frame: read the game now and then. */
  frame(read: () => GameState, dt: number): void {
    // The first frame after a map is built can say time went backwards (its frame began before the game did).
    dt = Math.max(0, dt);
    this.clock += dt;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = this.every;
    this.update(read());
  }

  /** The game state now: work out what changed. */
  update(s: GameState): void {
    this.last = s;
    const patch: Partial<ProbeView> = {};
    // Shots: a drop in an enemy's health soon after the player fired is a hit.
    if (s.shots !== this.shots) {
      this.shots = s.shots;
      this.shotAt = this.clock;
    }
    let hit: 'hit' | 'kill' | null = null;
    let struck: { id: string; type: string; health: number } | null = null;
    for (const e of s.enemies) {
      const before = this.health.get(e.id);
      if (!this.full.has(e.id) || e.health > this.full.get(e.id)!) this.full.set(e.id, Math.max(1, e.health));
      this.health.set(e.id, e.health);
      if (before === undefined || e.health >= before) continue;
      const recent = this.clock - this.shotAt < 1.5;
      if (!recent) continue;
      if (before > 0 && dead(e)) hit = 'kill';
      else if (!hit) hit = 'hit';
      struck = e;
    }
    if (hit) patch.hit = { n: ++this.hitN, kind: hit };
    if (struck) {
      const name = enemyName(struck.type);
      patch.enemy = { id: struck.id, name, health: Math.max(0, struck.health / (this.full.get(struck.id) ?? 1)), at: this.clock };
    } else if (this.view.enemy) {
      const e = s.enemies.find((x) => x.id === this.view.enemy!.id);
      if (this.clock - this.view.enemy.at > 2.5 || !e) patch.enemy = null;
    }
    // Objectives.
    const w = goalWorld(s);
    let newly: Objective | null = null;
    for (const o of visibleObjectives(this.objectives, this.chain, this.done)) {
      if (this.done.has(o.id) || o.goal === 'exit') continue;
      if (goalMet(o, w, this.spots, this.collectibles)) {
        this.done.add(o.id);
        newly = o;
      }
    }
    // In a chain, finishing one can make the next one already done (it happened earlier): check again.
    for (let i = 0; i < this.objectives.length && newly; i++) {
      let more = false;
      for (const o of visibleObjectives(this.objectives, this.chain, this.done)) {
        if (this.done.has(o.id) || o.goal === 'exit') continue;
        if (goalMet(o, w, this.spots, this.collectibles)) {
          this.done.add(o.id);
          more = true;
        }
      }
      if (!more) break;
    }
    if (newly) {
      if (!this.quiet) patch.completed = { id: ++this.doneN, text: newly.text };
      patch.objectives = visibleObjectives(this.objectives, this.chain, this.done).map((o) => ({ o, done: this.done.has(o.id) }));
    }
    this.quiet = false;
    // Collectibles.
    const got = this.collectibles.filter((id) => w.collected.has(id)).length;
    if (got !== this.view.collected) {
      patch.collected = got;
      if (got > this.view.collected) patch.collectedNow = this.clock;
    }
    // Markers: where the next objective (and side objectives) are.
    const markers: MarkerView[] = [];
    for (const v of patch.objectives ?? this.view.objectives) {
      if (v.done) continue;
      const cur = currentObjective(this.objectives, this.chain, this.done);
      if (!v.o.optional && v.o !== cur) continue;
      const at = markerSpot(v.o, s, this.spots);
      if (!at) continue;
      const p = project(s, at, this.aspect);
      markers.push({
        id: v.o.id,
        text: v.o.text,
        rel: Math.round(p.rel * 10) / 10,
        dist: Math.round(p.dist * 10) / 10,
        sx: p.sx === null ? null : Math.round(p.sx * 1000) / 1000,
        sy: Math.round(p.sy * 1000) / 1000,
        level: at.floor === s.floor ? 'same' : at.floor > s.floor ? 'up' : 'down',
      });
    }
    if (JSON.stringify(markers) !== JSON.stringify(this.view.markers)) patch.markers = markers;
    // The way to the next goal, for a player who is stuck.
    let hint: ProbeView['hint'] = null;
    if (s.stuck) {
      const p = project(s, s.stuck, this.aspect);
      hint = {
        id: 'stuck',
        text: s.stuck.label,
        kind: s.stuck.kind,
        asked: s.stuck.asked,
        rel: Math.round(p.rel * 10) / 10,
        dist: Math.round(p.dist * 10) / 10,
        sx: p.sx === null ? null : Math.round(p.sx * 1000) / 1000,
        sy: Math.round(p.sy * 1000) / 1000,
        level: s.stuck.floor === s.floor ? 'same' : s.stuck.floor > s.floor ? 'up' : 'down',
      };
    }
    if (JSON.stringify(hint) !== JSON.stringify(this.view.hint)) patch.hint = hint;
    const yaw = Math.round(s.yaw * 10) / 10;
    if (yaw !== this.view.yaw) patch.yaw = yaw;
    if (patch.completed) this.completedAt = this.clock;
    else if (this.view.completed && this.clock - this.completedAt > 4) patch.completed = null;
    // Old attack marks go.
    if (this.view.hurts.length && this.view.hurts.some((h) => this.clock - h.at > 1.4)) patch.hurts = this.view.hurts.filter((h) => this.clock - h.at <= 1.4);
    if (Object.keys(patch).length) this.emit(patch);
  }
  /**
   * CKRT (CKP-2): a checkpoint, a save or a restart put the map back as it was: the objectives done are the ones done then
   * (`ids`). Null (a save from before objectives were kept): worked out again from the map as it is, without messages.
   */
  resetDone(ids: readonly string[] | null): void {
    const known = new Set(this.objectives.map((o) => o.id));
    this.done.clear();
    for (const id of ids ?? []) if (known.has(id)) this.done.add(id);
    this.quiet = ids === null;
    this.wait = 0;
    this.emit({ objectives: visibleObjectives(this.objectives, this.chain, this.done).map((o) => ({ o, done: this.done.has(o.id) })), completed: null });
  }

  /** The player was hurt: mark where it came from. */
  hurt(s: GameState): void {
    const rel = hurtFrom(s);
    const hurts = [...this.view.hurts.filter((h) => this.clock - h.at <= 1.4).slice(-3), { n: ++this.hurtN, rel, at: this.clock }];
    this.emit({ hurts });
  }

  /** The last game state read (for the inventory and the journal). */
  state(): GameState | null {
    return this.last;
  }
}

/** The probe's view in a component (re-renders when it changes). */
export function useProbe(probe: HudProbe | null): ProbeView | null {
  return useSyncExternalStore(
    (fn) => probe?.subscribe(fn) ?? (() => {}),
    () => probe?.view ?? null,
  );
}
