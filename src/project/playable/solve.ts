/**
 * PROG: the progress solver. On the walking graph (nav.ts) it searches every progress state the player can be in:
 * the keys they hold, the levers that are on and the story events that have happened (a door an event opens, a key a
 * person gives, an exit that appears). For each state it works out where the player can get to (forward) and from
 * where they can still finish (backward), and repeats until nothing changes. Then:
 *   finishable  — the start can still finish;
 *   softlock    — a place the player can get to (in some state) from which they can no longer finish;
 *   reach       — every node the player can ever get to (for keys, switches, objectives and items).
 * Doors: a plain door opens by hand from either side; a key door once its key is held; a switch-only door while a
 * linked lever is on, or after a linked button is pressed close enough to reach it before it shuts (BUTTON_WAIT).
 */
import { cellSpan, type Space } from '../space';
import { appearsOn } from '../rules';
import { canTalk } from '../conversation';
import { thingInfo } from '../things';
import { flagName } from '../dialogue';
import type { CutsceneStep, EventAction, GameEvent, Story } from '../story';
import type { KeyColor, Level, Thing } from '../types';
import { nodesTouching, seesFrom, type Nav } from './nav';

export const KEY_COLORS: readonly KeyColor[] = ['red', 'blue', 'yellow'];
/** Walking distance (nodes, about cells) from a pressed button to its door that is still reached before it shuts. */
const BUTTON_STEPS = 20;
/** At most this many levers and events get their own bit; a map with more is too complex to prove (fails closed). */
const MAX_BITS = 18;
/** Memory budget for the per-state arrays (reach, good, closed doors), in bytes: past it the search stops, unproven. */
const STATE_BYTES = 48_000_000;

export interface DoorM {
  id: string;
  floor: number;
  x: number;
  y: number;
  nodes: number[];
  key: KeyColor | null;
  remote: boolean;
  secret: boolean;
  levers: number[];
  buttons: number[];
  openedBy: number[];
  closedBy: number[];
  /**
   * A door story events both open and shut: the bit that says it is held open now (the last of them wins), or -1.
   * (An event that shuts a door only lets it go: it then opens as it normally does, by hand, key or switch.)
   */
  holdBit: number;
}
export interface SwitchM {
  thing: Thing;
  floor: number;
  button: boolean;
  touch: number[];
  doors: number[];
  lifts: number;
  exit: boolean;
  /** Lever bit (toggles), or -1 (a button, or a lever with no door). */
  bit: number;
  showBy: number[];
  hideBy: number[];
}
export interface ItemM {
  thing: Thing;
  floor: number;
  touch: number[];
  showBy: number[];
  hideBy: number[];
}
export interface KeyM extends ItemM {
  color: KeyColor;
}
export interface EventM {
  id: string;
  name: string;
  /** Where the player can make it happen: nodes, or anywhere. */
  touch: number[] | 'anywhere';
  opens: number[];
  closes: number[];
  gives: KeyColor[];
  shows: string[];
  hides: string[];
  finishes: boolean;
  /** Bit in the state (-1: no bit; happens at the start). */
  bit: number;
  atStart: boolean;
  /**
   * It happens whether the player wants it or not as they walk in (an 'enter' trigger) and it shuts a door or hides
   * something that matters: walking into its area moves the player into the state after it (it cannot be avoided).
   */
  forced: boolean;
  /** A 'flag' trigger: it can happen only once an event that turns this flag on has happened. */
  needFlag: string | null;
  /** Its trigger is about a hidden thing (an enemy to kill, an item to take): it can happen only once an event shows it. */
  needShown: string | null;
  /** Flags it turns on. */
  setsFlags: string[];
  /** An 'all_killed' trigger (it can happen only when every enemy can be got at: see checkPlayable). */
  allKilled: boolean;
}

export interface Model {
  nav: Nav;
  doors: DoorM[];
  doorOfNode: Int32Array;
  switches: SwitchM[];
  keys: KeyM[];
  exits: ItemM[];
  events: EventM[];
  leverBits: number;
  notes: string[];
  /** More levers or events than the solver follows one by one: it cannot prove the map (fails closed). */
  tooComplex: boolean;
  /** The project's story it was built with (dialogues), for models built again on another graph. */
  story?: Story;
  /** Nodes to keep out of (asking "is there a way without them?", such as floors that hurt). */
  avoid?: Uint8Array;
}

/** Every action of an event, of the cutscenes it plays and the dialogues it starts (and those they start). */
export function deepActions(actions: readonly (EventAction | CutsceneStep)[], level: Level, story?: Story): EventAction[] {
  const out: EventAction[] = [];
  const seen = new Set<string>();
  const todo = [...actions];
  while (todo.length) {
    const a = todo.shift()! as EventAction;
    if (!('do' in a)) continue;
    out.push(a);
    if (a.do === 'dialogue' && !seen.has(`d${a.id}`)) {
      seen.add(`d${a.id}`);
      const d = story?.dialogues.find((x) => x.id === a.id);
      // A line or a choice turns flags on as well as doing its actions.
      const sets = (list: readonly { flag: string; on: boolean }[] | undefined): EventAction[] =>
        (list ?? []).map((x) => ({ do: 'flag', flag: x.flag, on: x.on }));
      if (d) for (const l of d.lines) todo.push(...sets(l.set), ...l.actions, ...l.choices.flatMap((c) => [...sets(c.set), ...(c.actions ?? [])]));
    }
    if (a.do === 'cutscene' && !seen.has(`c${a.id}`)) {
      seen.add(`c${a.id}`);
      const c = level.story?.cutscenes?.find((x) => x.id === a.id);
      if (c) todo.push(...(c.steps as EventAction[]));
    }
  }
  return out;
}

/** Flags compare as the game stores them (flagName). */
const flagKey = (f: string) => flagName(f);

const keyOfItem = (item: unknown): KeyColor | null => {
  if (typeof item !== 'string' || !item.startsWith('key_')) return null;
  const k = item.slice(4);
  return k === 'red' || k === 'blue' || k === 'yellow' ? k : null;
};

/** Where to touch a thing to use it, as the game asks. */
function touchOf(nav: Nav, f: number, t: Thing): number[] {
  const info = thingInfo(t.type);
  if (t.type === 'exit') return nodesTouching(nav, f, t.x, t.y, 0.42, 1, 1);
  if (t.type === 'switch' || t.type === 'button') return nodesTouching(nav, f, Math.floor(t.x) + 0.5, Math.floor(t.y) + 0.5, 0.9, 3, 3);
  if (info?.key) return nodesTouching(nav, f, t.x, t.y, 0.55, 2, 6);
  // Used things (artifacts, documents, people): within reach of Use.
  return nodesTouching(nav, f, t.x, t.y, 1.2, 3, 3);
}

/** The model of everything that changes what the player can get to. */
export function buildModel(nav: Nav, story?: Story, o: { noAllKilled?: boolean } = {}): Model {
  const { level, space } = nav;
  const d = nav.difficulty;
  const notes: string[] = [];
  const doors: DoorM[] = [];
  const doorOfNode = new Int32Array(nav.n).fill(-1);
  const doorIndex = new Map<string, number>();
  level.floors.forEach((floor, f) => {
    floor.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || !c.door) return;
      const x = i % floor.width;
      const y = (i - x) / floor.width;
      const s = cellSpan(space, f, x, y);
      if (s < 0) return;
      const nodes: number[] = [];
      for (let a = nav.spanFirst[s]; a < nav.spanFirst[s] + nav.spanCount[s]; a++) nodes.push(a);
      const k = doors.length;
      const id = `${f}:${x}:${y}`;
      doorIndex.set(id, k);
      doors.push({
        id,
        floor: f,
        x,
        y,
        nodes,
        key: c.door.key,
        remote: !!c.door.remote,
        secret: !!c.secret,
        levers: [],
        buttons: [],
        openedBy: [],
        closedBy: [],
        holdBit: -1,
      });
      for (const a of nodes) doorOfNode[a] = k;
    });
  });
  const switches: SwitchM[] = [];
  const keys: KeyM[] = [];
  const exits: ItemM[] = [];
  const byThing = new Map<string, { f: number; t: Thing }>();
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (!appearsOn(t, d)) continue;
      byThing.set(t.id, { f, t });
      const info = thingInfo(t.type);
      if (t.type === 'switch' || t.type === 'button') {
        const sw: SwitchM = {
          thing: t,
          floor: f,
          button: t.type === 'button',
          touch: touchOf(nav, f, t),
          doors: [],
          lifts: 0,
          exit: t.props.exit === true,
          bit: -1,
          showBy: [],
          hideBy: [],
        };
        for (const l of t.links ?? []) {
          const k = doorIndex.get(`${f}:${l.x}:${l.y}`);
          if (k !== undefined && !sw.doors.includes(k)) sw.doors.push(k);
          const cell = floor.cells[l.y * floor.width + l.x];
          if (cell?.kind === 'floor' && cell.lift) sw.lifts++;
        }
        switches.push(sw);
      }
      const art = t.type === 'artifact' && t.props.collect !== false ? keyOfItem(`key_${String(t.props.key)}`) : null;
      const color = info?.key ?? art;
      if (color) keys.push({ thing: t, floor: f, color, touch: touchOf(nav, f, t), showBy: [], hideBy: [] });
      if (t.type === 'exit') exits.push({ thing: t, floor: f, touch: touchOf(nav, f, t), showBy: [], hideBy: [] });
    }
  });
  // Switches wire their doors.
  switches.forEach((s, k) => {
    for (const dd of s.doors) (s.button ? doors[dd].buttons : doors[dd].levers).push(k);
  });
  // Events (and people's talks) that change progress.
  const events: EventM[] = [];
  const anywhere = 'anywhere' as const;
  const evTouch = (e: GameEvent): number[] | 'anywhere' | null => {
    const tr = e.trigger;
    switch (tr.kind) {
      case 'start':
      case 'time':
        return anywhere;
      case 'enter': {
        const a = tr.area;
        if (!a) return null;
        const f = level.floors.findIndex((fl) => fl.id === a.floor);
        if (f < 0) return null;
        const out: number[] = [];
        for (let y = a.y; y < a.y + a.h; y++)
          for (let x = a.x; x < a.x + a.w; x++) {
            const s = cellSpan(space, f, x, y);
            if (s >= 0) for (let q = nav.spanFirst[s]; q < nav.spanFirst[s] + nav.spanCount[s]; q++) out.push(q);
          }
        return out;
      }
      case 'use':
      case 'pickup':
      case 'read':
      case 'artifact':
      case 'checkpoint':
      case 'kill': {
        if (!tr.thing) {
          const all = [...byThing.values()].filter(({ t }) =>
            tr.kind === 'use' ? t.type === 'switch' || t.type === 'button' : tr.kind === 'kill' ? t.type.startsWith('enemy_') : true,
          );
          return [...new Set(all.flatMap(({ f, t }) => touchOf(nav, f, t)))];
        }
        const h = byThing.get(tr.thing);
        if (!h) return null;
        // An enemy can be shot from a little way off, where the player can see it (no wall between).
        return tr.kind === 'kill' ? nodesTouching(nav, h.f, h.t.x, h.t.y, 3, 8, 8).filter((a) => seesFrom(nav, a, h.f, h.t.x, h.t.y)) : touchOf(nav, h.f, h.t);
      }
      case 'door': {
        const k = tr.door ? doorIndex.get(`${level.floors.findIndex((fl) => fl.id === tr.door!.floor)}:${tr.door.x}:${tr.door.y}`) : undefined;
        return k === undefined ? null : doors[k].nodes;
      }
      // Every enemy defeated: anywhere, once they all can be got at (checkPlayable solves again without it if not).
      case 'all_killed':
        return o.noAllKilled ? null : anywhere;
      // A flag: anywhere, once an event that turns it on has happened (needFlag).
      case 'flag':
        return tr.flag ? anywhere : null;
      default:
        return null;
    }
  };
  const cands: { m: EventM; base: boolean }[] = [];
  const addEvent = (
    id: string,
    name: string,
    touch: number[] | 'anywhere' | null,
    acts: EventAction[],
    atStart: boolean,
    trigger: GameEvent['trigger'] | null,
  ) => {
    const m: EventM = {
      id,
      name,
      touch: touch ?? [],
      opens: [],
      closes: [],
      gives: [],
      shows: [],
      hides: [],
      finishes: false,
      bit: -1,
      atStart,
      forced: false,
      needFlag: trigger?.kind === 'flag' && trigger.flag ? flagKey(trigger.flag) : null,
      needShown: trigger?.thing && byThing.get(trigger.thing)?.t.props.hidden === true ? trigger.thing : null,
      setsFlags: [],
      allKilled: trigger?.kind === 'all_killed',
    };
    for (const a of acts) {
      if (a.do === 'door') {
        const f = level.floors.findIndex((fl) => fl.id === a.floor);
        const k = doorIndex.get(`${f}:${a.x}:${a.y}`);
        if (k !== undefined) (a.open ? m.opens : m.closes).push(k);
      } else if (a.do === 'give') {
        const k = keyOfItem(a.item);
        if (k) m.gives.push(k);
      } else if (a.do === 'show') m.shows.push(a.thing);
      else if (a.do === 'hide') m.hides.push(a.thing);
      else if (a.do === 'end' || a.do === 'goto') m.finishes = true;
      else if (a.do === 'flag' && a.on && a.flag) m.setsFlags.push(flagKey(a.flag));
    }
    const base = !!(m.opens.length || m.closes.length || m.gives.length || m.finishes || m.shows.some(relevant) || m.hides.some(relevant));
    m.forced = trigger?.kind === 'enter' && (m.closes.length > 0 || m.hides.some(relevant));
    // Shutting a door or hiding something that matters at a time the player does not choose: not followed (fails closed).
    if (trigger?.kind === 'time' && (m.closes.length > 0 || m.hides.some(relevant))) timedShut = true;
    cands.push({ m, base });
  };
  let timedShut = false;
  const relevant = (id: string) => {
    const h = byThing.get(id);
    if (!h) return false;
    const t = h.t;
    return t.type === 'exit' || t.type === 'switch' || t.type === 'button' || !!thingInfo(t.type)?.key || t.type === 'artifact' || t.type === 'teleporter';
  };
  for (const e of level.story?.events ?? []) addEvent(e.id, e.name, evTouch(e), deepActions(e.actions, level, story), e.trigger.kind === 'start', e.trigger);
  // People: talking to them is an action where they stand.
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (!appearsOn(t, d) || !canTalk(t) || typeof t.props.dialogue !== 'string') continue;
      addEvent(
        `talk:${t.id}`,
        `talking to ${typeof t.props.name === 'string' ? t.props.name : 'someone'}`,
        touchOf(nav, f, t),
        deepActions([{ do: 'dialogue', id: t.props.dialogue }], level, story),
        false,
        null,
      );
    }
  });
  // The events that matter, and those that turn on a flag such an event waits for (and so on).
  const keep = new Set(cands.filter((x) => x.base).map((x) => x.m));
  for (let grew = true; grew;) {
    grew = false;
    const wanted = new Set([...keep].map((m) => m.needFlag).filter((f): f is string => !!f));
    const shown = new Set([...keep].map((m) => m.needShown).filter((f): f is string => !!f));
    for (const { m } of cands)
      if (!keep.has(m) && (m.setsFlags.some((f) => wanted.has(f)) || m.shows.some((t) => shown.has(t)))) {
        keep.add(m);
        grew = true;
      }
  }
  for (const { m } of cands) if (keep.has(m)) events.push(m);
  // Bits: levers with doors, then events (at-start ones have none: they are in the first state).
  let bit = 3;
  let tooComplex = false;
  for (const s of switches) {
    if (s.button || !s.doors.length) continue;
    if (bit < 3 + MAX_BITS) s.bit = bit++;
    else tooComplex = true;
  }
  const leverBits = bit;
  for (const e of events) {
    if (e.atStart) continue;
    if (bit < 3 + MAX_BITS) e.bit = bit++;
    else tooComplex = true;
  }
  if (tooComplex) notes.push(`More than ${MAX_BITS} switches and story events change the way through.`);
  if (timedShut) {
    tooComplex = true;
    notes.push('A story event shuts a door or hides something after a time, wherever the player is.');
  }
  events.forEach((e, k) => {
    for (const dd of e.opens) doors[dd].openedBy.push(k);
    for (const dd of e.closes) doors[dd].closedBy.push(k);
  });
  for (const dr of doors) {
    if (!dr.openedBy.length || !dr.closedBy.length) continue;
    if (bit < 3 + MAX_BITS) dr.holdBit = bit++;
    else if (!tooComplex) {
      tooComplex = true;
      notes.push(`More than ${MAX_BITS} switches and story events change the way through.`);
    }
  }
  events.forEach((e, k) => {
    for (const id of e.shows) {
      for (const s of switches) if (s.thing.id === id) s.showBy.push(k);
      for (const it of [...keys, ...exits]) if (it.thing.id === id) it.showBy.push(k);
    }
    for (const id of e.hides) {
      for (const s of switches) if (s.thing.id === id) s.hideBy.push(k);
      for (const it of [...keys, ...exits]) if (it.thing.id === id) it.hideBy.push(k);
    }
  });
  return { nav, doors, doorOfNode, switches, keys, exits, events, leverBits, notes, tooComplex, story };
}

// ------------------------------------------------------------------ states

/** An event has happened in state c (at-start events and those without a bit always count). */
export function fired(m: Model, c: number, e: number): boolean {
  const ev = m.events[e];
  return ev.atStart || ev.bit < 0 || (c & (1 << ev.bit)) !== 0;
}

export function hasKey(c: number, color: KeyColor): boolean {
  return (c & (1 << KEY_COLORS.indexOf(color))) !== 0;
}

export function visible(m: Model, c: number, it: { thing: Thing; showBy: number[]; hideBy: number[] }): boolean {
  if (it.hideBy.some((e) => fired(m, c, e))) return false;
  if (it.thing.props.hidden === true) return it.showBy.some((e) => fired(m, c, e));
  return true;
}

/** Door k: 'open', 'closed', or 'button' (opens for a while after a linked button). */
export function doorState(m: Model, c: number, k: number): 'open' | 'closed' | 'button' {
  const dr = m.doors[k];
  // Held open by a story event (the last one to open or shut it wins).
  if (dr.holdBit >= 0 ? (c & (1 << dr.holdBit)) !== 0 : dr.openedBy.some((e) => fired(m, c, e))) return 'open';
  if (
    dr.levers.some((s) => {
      const b = m.switches[s].bit;
      return b < 0 ? visible(m, c, m.switches[s]) : (c & (1 << b)) !== 0;
    })
  )
    return 'open';
  if (dr.remote) return dr.buttons.length ? 'button' : 'closed';
  if (!dr.key || hasKey(c, dr.key)) return 'open';
  return 'closed';
}

/** The state after the events that happen at the start. */
export function startState(m: Model): number {
  let c = 0;
  for (const e of m.events) if (e.atStart) c = afterEvent(m, c, e);
  return c;
}

/** The state after event e happens in state c: its bit, keys it gives, doors it holds open or lets go. */
function afterEvent(m: Model, c: number, e: EventM): number {
  let to = e.bit >= 0 ? c | (1 << e.bit) : c;
  for (const k of e.gives) to |= 1 << KEY_COLORS.indexOf(k);
  for (const d of e.opens) if (m.doors[d].holdBit >= 0) to |= 1 << m.doors[d].holdBit;
  for (const d of e.closes) if (m.doors[d].holdBit >= 0) to &= ~(1 << m.doors[d].holdBit);
  return to;
}

/** An action and the state it leads to, where the player can do it. */
export interface Action {
  kind: 'key' | 'lever' | 'event';
  index: number;
  touch: number[] | 'anywhere';
  to: number;
}

export function actionsIn(m: Model, c: number): Action[] {
  const out: Action[] = [];
  m.keys.forEach((k, i) => {
    if (!hasKey(c, k.color) && visible(m, c, k)) out.push({ kind: 'key', index: i, touch: k.touch, to: c | (1 << KEY_COLORS.indexOf(k.color)) });
  });
  m.switches.forEach((s, i) => {
    if (s.bit >= 0 && visible(m, c, s)) out.push({ kind: 'lever', index: i, touch: s.touch, to: c ^ (1 << s.bit) });
  });
  m.events.forEach((e, i) => {
    if (e.bit < 0 || fired(m, c, i)) return;
    // A flag trigger: only once something that turns the flag on has happened.
    if (e.needFlag && !m.events.some((x, j) => x.setsFlags.includes(e.needFlag!) && fired(m, c, j))) return;
    // About a hidden thing: only once something has shown it.
    if (e.needShown && !m.events.some((x, j) => x.shows.includes(e.needShown!) && fired(m, c, j))) return;
    out.push({ kind: 'event', index: i, touch: e.touch, to: afterEvent(m, c, e) });
  });
  return out;
}

/** Where the player has finished, in state c: an exit, an exit switch, or an event that ends the map. */
export function goalNodes(m: Model, c: number): number[] | 'anywhere' {
  const out: number[] = [];
  for (const x of m.exits) if (visible(m, c, x)) out.push(...x.touch);
  for (const s of m.switches) if (s.exit && visible(m, c, s)) out.push(...s.touch);
  for (let i = 0; i < m.events.length; i++) {
    const e = m.events[i];
    if (!e.finishes) continue;
    // PROG-6: once an event that ends the map (or goes to another) has happened, the map is over: not a trap.
    if (e.bit >= 0 && fired(m, c, i)) return 'anywhere';
    if (e.touch === 'anywhere') return 'anywhere';
    out.push(...e.touch);
  }
  return out;
}

// ------------------------------------------------------------------ walking in one state

/** The graph of one state: closed doors, and button doors entered only from close enough to a pressed button. */
export interface StateGraph {
  c: number;
  blocked: Uint8Array;
  /** Button doors: the nodes they can be entered from (door node → allowed from-nodes). */
  gates: Map<number, Uint8Array>;
  /** Nodes where an unavoidable event (forced) happens: walking in moves the player to the state after it. */
  sink: Uint8Array | null;
}

export function stateGraph(m: Model, c: number, inn: Reverse): StateGraph {
  const nav = m.nav;
  const blocked = m.avoid ? m.avoid.slice() : new Uint8Array(nav.n);
  const buttonDoors: number[] = [];
  m.doors.forEach((dr, k) => {
    const st = doorState(m, c, k);
    if (st === 'open') return;
    for (const a of dr.nodes) blocked[a] = 1;
    if (st === 'button') buttonDoors.push(k);
  });
  const gates = new Map<number, Uint8Array>();
  for (const k of buttonDoors) {
    // Nodes within BUTTON_STEPS of a linked button (walking from it, doors as they are).
    const near = new Uint8Array(nav.n);
    const dist = new Int32Array(nav.n).fill(-1);
    const q: number[] = [];
    for (const s of m.doors[k].buttons) {
      const sw = m.switches[s];
      if (!visible(m, c, sw)) continue;
      for (const a of sw.touch)
        if (!blocked[a] && dist[a] < 0) {
          dist[a] = 0;
          q.push(a);
        }
    }
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      near[a] = 1;
      if (dist[a] >= BUTTON_STEPS) continue;
      for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
        const b = nav.outTo[e];
        if (blocked[b] || dist[b] >= 0) continue;
        dist[b] = dist[a] + 1;
        q.push(b);
      }
    }
    for (const a of m.doors[k].nodes) gates.set(a, near);
  }
  void inn;
  let sink: Uint8Array | null = null;
  m.events.forEach((e, i) => {
    if (!e.forced || e.bit < 0 || fired(m, c, i) || e.touch === 'anywhere') return;
    sink ??= new Uint8Array(nav.n);
    for (const a of e.touch) sink[a] = 1;
  });
  return { c, blocked, gates, sink };
}

export const canEnter = (g: StateGraph, from: number, to: number): boolean => {
  if (!g.blocked[to]) return true;
  const gate = g.gates.get(to);
  return !!gate && gate[from] === 1;
};

/** Reverse edges of the walking graph. */
export interface Reverse {
  inStart: Int32Array;
  inFrom: Int32Array;
}

export function reverseOf(nav: Nav): Reverse {
  const count = new Int32Array(nav.n + 1);
  for (let e = 0; e < nav.outTo.length; e++) count[nav.outTo[e] + 1]++;
  for (let i = 0; i < nav.n; i++) count[i + 1] += count[i];
  const inFrom = new Int32Array(nav.outTo.length);
  const fill = count.slice(0, nav.n);
  for (let a = 0; a < nav.n; a++) for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) inFrom[fill[nav.outTo[e]]++] = a;
  return { inStart: count, inFrom };
}

/** Walk forward from new seeds, adding to `seen`. */
function forward(nav: Nav, g: StateGraph, seen: Uint8Array, seeds: number[]): void {
  const stack: number[] = [];
  const sink = g.sink;
  for (const s of seeds)
    if (!seen[s]) {
      seen[s] = 1;
      if (!sink?.[s]) stack.push(s);
    }
  while (stack.length) {
    const a = stack.pop()!;
    for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
      const b = nav.outTo[e];
      if (seen[b] || !canEnter(g, a, b)) continue;
      seen[b] = 1;
      // An unavoidable event happens here: the player goes on only in the state after it.
      if (!sink?.[b]) stack.push(b);
    }
  }
}

/** Walk backward from new seeds (who can get to them), adding to `good`. */
function backward(inn: Reverse, g: StateGraph, good: Uint8Array, seeds: number[]): boolean {
  const stack: number[] = [];
  let grew = false;
  for (const s of seeds)
    if (!good[s] && (!g.blocked[s] || g.gates.has(s))) {
      good[s] = 1;
      grew = true;
      stack.push(s);
    }
  while (stack.length) {
    const b = stack.pop()!;
    for (let e = inn.inStart[b]; e < inn.inStart[b + 1]; e++) {
      const a = inn.inFrom[e];
      // A button door (blocked, with a gate) can be stood in once entered: the gate is checked on the way into it.
      if (good[a] || (g.blocked[a] && !g.gates.has(a)) || g.sink?.[a] || !canEnter(g, a, b)) continue;
      good[a] = 1;
      grew = true;
      stack.push(a);
    }
  }
  return grew;
}

// ------------------------------------------------------------------ the search

/**
 * The most a player could ever get to, assuming the best at every turn: every key, lever, button and story event in
 * reach is used, nothing ever shuts or hides again, and hidden things count as shown. It only grows, so it is quick
 * whatever the number of switches. If even this never reaches the goal, the map can't be finished: proven, when the
 * full search is too big to run. `doors`: the doors still shut at its edge (the way on is behind one of them).
 */
export function optimisticReach(m: Model, start: number): { ever: Uint8Array; goal: boolean; doors: number[] } {
  const nav = m.nav;
  const free = <T extends { hideBy: number[] }>(x: T): T => ({ ...x, hideBy: [] });
  const base: Model = {
    ...m,
    keys: m.keys.map(free),
    switches: m.switches.map(free),
    exits: m.exits.map(free),
    doors: m.doors.map((d) => ({ ...d, closedBy: [] })),
  };
  // Levers past the search's budget have no bit (the full search counts them as pulled): here only once reached.
  const pulled = new Set<number>();
  const unbudgeted = (s: SwitchM) => s.bit < 0 && !s.button && !s.exit && s.doors.length > 0;
  const modelNow = (): Model => ({
    ...base,
    switches: base.switches.map((s, i) =>
      unbudgeted(s) && !pulled.has(i) ? { ...s, thing: { ...s.thing, props: { ...s.thing.props, hidden: true } }, showBy: [] } : s,
    ),
  });
  let mo = modelNow();
  const inn = reverseOf(nav);
  let c = startState(mo);
  let ever = new Uint8Array(nav.n);
  // Proof only when it settled (it always does: each round adds a key, a bit or a lever, or stops).
  let settled = false;
  for (let round = 0; round < 4 * (mo.events.length + mo.switches.length + 40); round++) {
    mo = modelNow();
    const g = stateGraph(mo, c, inn);
    ever = new Uint8Array(nav.n);
    if (g.blocked[start] && !g.gates.has(start)) break;
    ever[start] = 1;
    const q = [start];
    for (let h = 0; h < q.length; h++) {
      const a = q[h];
      for (let e = nav.outStart[a]; e < nav.outStart[a + 1]; e++) {
        const b = nav.outTo[e];
        if (ever[b] || !canEnter(g, a, b)) continue;
        ever[b] = 1;
        q.push(b);
      }
    }
    // The goal in this state (checked before going on: an event that ends the map no longer counts once it has).
    const goalHere = goalNodes(mo, c);
    if (goalHere === 'anywhere' || goalHere.some((a) => ever[a])) return { ever, goal: true, doors: [] };
    let next = c;
    for (const act of actionsIn(mo, c)) if (act.touch === 'anywhere' || act.touch.some((a) => ever[a])) next |= act.to;
    // Story events past the search's budget have no bit (they count as happened): what they give still has to be got.
    for (const e of mo.events)
      if (e.bit < 0 && !e.atStart && (e.touch === 'anywhere' || (e.touch && e.touch.some((a) => ever[a])))) next |= afterEvent(mo, c, e);
    const had = pulled.size;
    base.switches.forEach((s, i) => {
      if (unbudgeted(s) && !pulled.has(i) && visible(base, next, s) && s.touch.some((a) => ever[a])) pulled.add(i);
    });
    if (next === c && pulled.size === had) {
      settled = true;
      break;
    }
    c = next;
  }
  mo = modelNow();
  const doors: number[] = [];
  mo.doors.forEach((d, k) => {
    if (doorState(mo, c, k) === 'open') return;
    const atEdge = d.nodes.some((b) => {
      for (let e = inn.inStart[b]; e < inn.inStart[b + 1]; e++) if (ever[inn.inFrom[e]]) return true;
      return false;
    });
    if (atEdge && !d.nodes.some((b) => ever[b])) doors.push(k);
  });
  return { ever, goal: !settled, doors };
}

export interface Solved {
  model: Model;
  inn: Reverse;
  start: number;
  c0: number;
  /** Where the player can get to in each state reached. */
  reach: Map<number, Uint8Array>;
  /** From where they can still finish (or get back, for modes without an exit), in each state reached. */
  good: Map<number, Uint8Array>;
  graphs: Map<number, StateGraph>;
  /** Every node the player can ever get to. */
  ever: Uint8Array;
  finishable: boolean;
  /** States and nodes the player can get to but never finish from. */
  traps: { c: number; node: number }[];
  /** The search hit its step, round or memory budget (or the model is too complex): nothing is proven. */
  incomplete: boolean;
}

/**
 * Solve from `start`. `target`: the goal nodes for a state ('exit': the map's exits; or a fixed list, such as the
 * starts, for modes where the player must be able to get back). `c0`: the state to start in (default: the map's
 * first state; the in-game hint starts from the player's own).
 */
export function solve(m: Model, start: number, target: 'exit' | number[], c0 = startState(m)): Solved {
  const nav = m.nav;
  const inn = reverseOf(nav);
  const graphs = new Map<number, StateGraph>();
  const graphOf = (c: number) => {
    let g = graphs.get(c);
    if (!g) graphs.set(c, (g = stateGraph(m, c, inn)));
    return g;
  };
  const actionCache = new Map<number, Action[]>();
  const actsOf = (c: number) => {
    let a = actionCache.get(c);
    if (!a) actionCache.set(c, (a = actionsIn(m, c)));
    return a;
  };
  // Forward: every state and place the player can get to.
  const reach = new Map<number, Uint8Array>();
  const todo: { c: number; seeds: number[] }[] = [{ c: c0, seeds: [start] }];
  // Budgets: steps, and states (each state keeps about three arrays of one byte a node).
  const maxStates = Math.max(16, Math.floor(STATE_BYTES / (3 * Math.max(1, nav.n))));
  let guard = 0;
  let incomplete = m.tooComplex;
  while (todo.length) {
    if (guard++ >= 20000) {
      incomplete = true;
      break;
    }
    const { c, seeds } = todo.pop()!;
    let r = reach.get(c);
    if (!r) {
      if (reach.size >= maxStates) {
        incomplete = true;
        break;
      }
      reach.set(c, (r = new Uint8Array(nav.n)));
    }
    const fresh = seeds.filter((s) => !r![s]);
    if (!fresh.length) continue;
    const before = r.slice();
    forward(nav, graphOf(c), r, fresh);
    for (const a of actsOf(c)) {
      const at = a.touch === 'anywhere' ? null : a.touch.filter((n) => r![n] && !before[n]);
      if (a.touch === 'anywhere') {
        // Anywhere: carry over every newly reached node.
        const nodes: number[] = [];
        for (let i = 0; i < nav.n; i++) if (r[i] && !before[i]) nodes.push(i);
        if (nodes.length) todo.push({ c: a.to, seeds: nodes.filter((n) => !graphOf(a.to).blocked[n]) });
      } else if (at!.length) todo.push({ c: a.to, seeds: at!.filter((n) => !graphOf(a.to).blocked[n] || graphOf(a.to).gates.has(n)) });
    }
  }
  // Backward: from where the player can still finish, in each state reached.
  const good = new Map<number, Uint8Array>();
  for (const c of reach.keys()) {
    const gd = new Uint8Array(nav.n);
    good.set(c, gd);
    const goal = target === 'exit' ? goalNodes(m, c) : target;
    if (goal === 'anywhere') gd.fill(1);
    else backward(inn, graphOf(c), gd, goal);
  }
  let rounds = 0;
  for (let changed = true; changed; rounds++) {
    if (rounds >= 200) {
      incomplete = true;
      break;
    }
    changed = false;
    for (const c of reach.keys()) {
      const gd = good.get(c)!;
      const g = graphOf(c);
      const seeds: number[] = [];
      for (const a of actsOf(c)) {
        const next = good.get(a.to);
        if (!next) continue;
        if (a.touch === 'anywhere') {
          for (let i = 0; i < nav.n; i++) if (next[i] && !gd[i]) seeds.push(i);
        } else for (const n of a.touch) if (next[n] && !gd[n]) seeds.push(n);
      }
      if (seeds.length && backward(inn, g, gd, seeds)) changed = true;
    }
  }
  const ever = new Uint8Array(nav.n);
  const traps: { c: number; node: number }[] = [];
  for (const [c, r] of reach) {
    const gd = good.get(c)!;
    for (let i = 0; i < nav.n; i++) {
      if (!r[i]) continue;
      ever[i] = 1;
      if (!gd[i]) traps.push({ c, node: i });
    }
  }
  const finishable = !incomplete && !!good.get(c0)?.[start];
  return { model: m, inn, start, c0, reach, good, graphs, ever, finishable, traps, incomplete };
}

/** Forward reach in one state from some nodes (for explanations). */
export function reachIn(m: Model, s: Solved, c: number, seeds: number[], open: number[] = []): Uint8Array {
  const g0 = s.graphs.get(c) ?? stateGraph(m, c, s.inn);
  const g: StateGraph = open.length ? { c, blocked: g0.blocked.slice(), gates: g0.gates, sink: g0.sink } : g0;
  for (const k of open) for (const a of m.doors[k].nodes) g.blocked[a] = 0;
  const seen = new Uint8Array(m.nav.n);
  forward(m.nav, g, seen, seeds);
  return seen;
}

/** The space the model was built on (for messages). */
export const spaceOf = (m: Model): Space => m.nav.space;
