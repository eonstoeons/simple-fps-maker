/**
 * CKGEN (owner checkpoint spec Block 7): the editor keeps every campaign-style map's checkpoints numbered by the
 * player's path, live. After a change that could alter the way through (walls, floors, doors, keys, switches, lifts,
 * stairs, objects, the start or exit, story events, a checkpoint placed, moved, deleted or copied), the map is
 * numbered again about 0.4 s after the last change, by checkpointOrder (src/project/checkpointgen/order.ts), the one
 * rule the generators, checker and API use. Changes that only change looks (textures, light) are skipped.
 *
 * The numbers go into each checkpoint's props.order with no undo step of their own (store.amendDerived): an undo
 * takes back the change and its numbers together. While numbers are waiting, the map says "Checkpoint order
 * updating…" (orderStatus 'pending'), so stale numbers never look right. With no way through, the numbers stay and
 * the status says why ('stuck'); a map whose numbers the creator typed keeps them ('manual').
 * Old projects are numbered as they open (they stay "saved" when nothing else changed).
 */
import { useSyncExternalStore } from 'react';
import { isLockedMap } from '../project/boomer/record';
import { checkpointOrder } from '../project/checkpointgen/order';
import { modesOf } from '../project/playable/project';
import type { Floor, Level, Project } from '../project/types';
import { store } from './store';

/** How long after the last change the numbers are worked out. */
export const ORDER_DELAY = 400;

export type OrderState = 'pending' | 'ok' | 'stuck' | 'manual';

export interface OrderStatus {
  state: OrderState;
  /** stuck: what needs fixing, in plain words. */
  why: string;
  /** ok: side branches and unreachable checkpoints, in plain words. */
  warnings: string[];
}

const PENDING: OrderStatus = { state: 'pending', why: '', warnings: [] };
const MANUAL: OrderStatus = { state: 'manual', why: '', warnings: [] };

const statuses = new Map<string, OrderStatus>();
const keys = new Map<string, string>();
const dirty = new Set<string>();
const listeners = new Set<() => void>();
let seen: Project | null = null;
let opened: Project | null = null;
let storyVersion = 0;
let timer: ReturnType<typeof setTimeout> | null = null;
let started = false;

function notify(): void {
  for (const f of listeners) f();
}

function setStatus(id: string, s: OrderStatus | null): void {
  if (s) statuses.set(id, s);
  else statuses.delete(id);
}

/** The mode a map's checkpoints are for, or null (deathmatch, team or horde only: no checkpoints there). */
function modeFor(level: Level): 'campaign' | 'coop' | null {
  const m = modesOf(level);
  return m.includes('campaign') ? 'campaign' : m.includes('coop') ? 'coop' : null;
}

function checkpointCount(level: Level): number {
  let n = 0;
  for (const f of level.floors) for (const t of f.things) if (t.type === 'checkpoint') n++;
  return n;
}

// ---------------------------------------------------------------- what the way through depends on

const floorKeys = new WeakMap<Floor, number>();

function mix(h: number, v: number): number {
  return Math.imul(h ^ (v | 0), 16777619) >>> 0;
}

function mixText(h: number, s: string): number {
  for (let i = 0; i < s.length; i++) h = mix(h, s.charCodeAt(i));
  return mix(h, 0x1f);
}

/** A floor's walking shape and objects: not its textures (except the floor's, which can hurt), light or looks. */
function floorKey(f: Floor): number {
  let h = floorKeys.get(f);
  if (h !== undefined) return h;
  h = mixText(2166136261, `${f.id}|${f.elevation}|${f.width}|${f.height}`);
  for (const c of f.cells) {
    h = mixText(h, c.kind);
    if (c.kind !== 'floor') continue;
    h = mixText(h, c.floor);
    h = mix(h, Math.round(c.floorHeight * 64));
    h = mix(h, Math.round(c.ceilingHeight * 64));
    if (c.door) h = mixText(h, JSON.stringify(c.door));
    if (c.window) h = mix(h, 1);
    if (c.lift) h = mixText(h, JSON.stringify(c.lift));
    if (c.secret) h = mix(h, 2);
    if (c.hazard) h = mixText(h, c.hazard);
    if (c.water) h = mixText(h, JSON.stringify(c.water));
    if (c.stairs !== undefined) h = mix(h, c.stairs + 3);
  }
  for (const t of f.things) {
    h = mixText(h, `${t.id}|${t.type}|${Math.round(t.x * 16)}|${Math.round(t.y * 16)}`);
    // A checkpoint's own number and facing never change the way through.
    if (t.type !== 'checkpoint') h = mixText(h, `${t.angle}|${JSON.stringify(t.props)}|${t.links ? JSON.stringify(t.links) : ''}`);
  }
  floorKeys.set(f, h);
  return h;
}

function levelKey(level: Level): string {
  return `${storyVersion}|${JSON.stringify(level.modes ?? null)}|${JSON.stringify(level.story)}|${level.floors.map(floorKey).join(',')}`;
}

// ---------------------------------------------------------------- watching the project

function schedule(ms = ORDER_DELAY): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(run, ms);
}

function reset(): void {
  statuses.clear();
  keys.clear();
  dirty.clear();
  if (timer) clearTimeout(timer);
  timer = null;
}

function onChange(): void {
  const p = store.getState().project;
  if (p === seen) return;
  const prev = seen;
  seen = p;
  if (!p) {
    reset();
    opened = null;
    notify();
    return;
  }
  const same = !!prev && prev.id === p.id;
  if (!same) {
    reset();
    opened = p;
  } else if (prev!.story !== p.story) storyVersion++;
  const before = new Map(same ? prev!.levels.map((l) => [l.id, l] as const) : []);
  const storyMoved = same && prev!.story !== p.story;
  let any = false;
  let told = false;
  for (const level of p.levels) {
    if (before.get(level.id) === level && !storyMoved) continue;
    const mode = modeFor(level);
    if (!mode || isLockedMap(level) || checkpointCount(level) < 2) {
      if (statuses.has(level.id)) told = true;
      setStatus(level.id, null);
      keys.delete(level.id);
      dirty.delete(level.id);
      continue;
    }
    if (level.checkpointNumbers === 'manual') {
      if (statuses.get(level.id) !== MANUAL) told = true;
      setStatus(level.id, MANUAL);
      keys.delete(level.id);
      dirty.delete(level.id);
      continue;
    }
    const key = levelKey(level);
    if (keys.get(level.id) === key && !dirty.has(level.id)) continue;
    dirty.add(level.id);
    setStatus(level.id, PENDING);
    any = told = true;
  }
  for (const id of [...statuses.keys()])
    if (!p.levels.some((l) => l.id === id)) {
      setStatus(id, null);
      dirty.delete(id);
      told = true;
    }
  if (any) schedule();
  if (told) notify();
}

/** Work out the numbers of every map waiting, and put them in (no undo step of their own). */
function run(): void {
  timer = null;
  const p = store.getState().project;
  if (!p || !dirty.size) return;
  const ids = [...dirty];
  dirty.clear();
  const updates = new Map<string, { from: Level; to: Level }>();
  for (const id of ids) {
    const level = p.levels.find((l) => l.id === id);
    const mode = level && modeFor(level);
    if (!level || !mode) continue;
    let status: OrderStatus;
    try {
      const r = checkpointOrder(level, { mode, story: p.story });
      status = r.ok ? { state: 'ok', why: '', warnings: r.warnings } : { state: 'stuck', why: r.why, warnings: [] };
      if (r.ok && r.changed) updates.set(id, { from: level, to: r.level });
    } catch (e) {
      console.error('Checkpoint order', e);
      status = { state: 'stuck', why: 'the checker could not follow this map (see the browser console).', warnings: [] };
    }
    keys.set(id, levelKey(level));
    setStatus(id, status);
  }
  if (updates.size) {
    const clean = store.getState().project === opened;
    const done = store.amendDerived((proj) => {
      let changed = false;
      const levels = proj.levels.map((l) => {
        const u = updates.get(l.id);
        if (!u || u.from !== l) return l;
        changed = true;
        return u.to;
      });
      return changed ? { ...proj, levels } : proj;
    }, clean);
    if (!done) {
      // Busy (a batch, a stroke): try again soon, and keep saying the numbers are waiting.
      for (const id of updates.keys()) {
        keys.delete(id);
        dirty.add(id);
        setStatus(id, PENDING);
      }
      schedule(500);
    } else if (clean) opened = store.getState().project;
  }
  notify();
}

// ---------------------------------------------------------------- for the editor and scripts

/** Start keeping the numbers (the editor does at start; tests may). Safe to call again. */
export function startCheckpointOrdering(): void {
  if (started) return;
  started = true;
  store.subscribe(onChange);
  store.settlers.add(flushCheckpointOrder);
  onChange();
}

/** Put in numbers that are waiting now, not after the delay (before a save, a play, an export, or a script reading them). */
export function flushCheckpointOrder(): void {
  if (!started) return;
  onChange();
  if (!dirty.size) return;
  if (timer) clearTimeout(timer);
  run();
}

/** A map's numbering status (null: nothing to number: fewer than two checkpoints, or not a campaign or co-op map). */
export function orderStatus(levelId: string | null | undefined): OrderStatus | null {
  return (levelId && statuses.get(levelId)) || null;
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** React: a map's numbering status, kept up to date. */
export function useOrderStatus(levelId: string | null | undefined): OrderStatus | null {
  return useSyncExternalStore(subscribe, () => orderStatus(levelId));
}
