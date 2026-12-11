/**
 * Map checks shown in the editor's Problems panel and before a playtest.
 * Messages are plain language with a hint on how to fix them. Walking is
 * checked in 3D through every floor, using the same space model (space.ts)
 * as the game.
 */
import { allPlayerStarts } from './maps';
import { storedOrder } from './checkpoints';
import { creatureOf, isEnemy, isSwitch, isWallThing, thingInfo } from './things';
import { getProp } from '../assets/library';
import { isDeep } from './water';
import { HAZARD_TEXTURES, floorHazard } from './powers';
import { BUILTIN_DECORATIONS, BUILTIN_TEXTURES } from '../assets/builtin';
import { DIFFICULTIES, isFoe, storyWords } from './rules';
import { cellAt, doorAxis, inBounds, wallSides } from './ops';
import { SPAN_PIT, buildSpace, canStepSpans, cellSpan, columnIndex, reachableSpans, spanAt, type Space } from './space';
import { solidRadius } from './presets';
import { deadEndStairs } from './stairs';
import { stepProblemId, stepProblems } from './stairSteps';
import { MAX_STEP_UP, OPEN, PLAYER_HEIGHT, SKY, type Cell, type CellPos, type Floor, type KeyColor, type Level, type Thing } from './types';
import { storyActions, type Cutscene, type CutsceneStep, type EventAction, type GameEvent, type Story } from './story';
import { mapsInTwoEpisodes, parseTarget, storyHolders } from './campaign';
import { canTalk } from './conversation';
import { flagName } from './dialogue';
import { storyUse } from './story-maps';
import { presetProblems } from './release';
import type { Project } from './types';

export type Severity = 'error' | 'warning' | 'info';

/** How tall the classic enemies are, in height steps (as in ENEMY_DEFS in the game): the map check points out one taller than its room. */
export const CLASSIC_HEIGHTS: Partial<Record<string, number>> = {
  enemy_soldier: 6.4,
  enemy_zombie: 6.2,
  enemy_demon: 7.8,
  enemy_skitter: 3,
  enemy_boss: 13,
  enemy_alien: 7.4,
  enemy_gunner: 7,
  enemy_hound: 3.6,
  enemy_bloater: 6.4,
};

export interface Problem {
  /** Stable key, e.g. "no-start" or "unreachable:204". */
  id: string;
  levelId: string;
  /** The floor the problem is on (absent for map-wide problems). */
  floorId?: string;
  severity: Severity;
  message: string;
  hint?: string;
  /** Where to look on the map. */
  at?: CellPos;
  /** Cells to highlight on that floor. */
  cells?: number[];
}

/**
 * Can the player walk from open cell a into open neighbour b on the same
 * floor? They can climb up to MAX_STEP_UP, drop down any distance, and need
 * PLAYER_HEIGHT of headroom through the gap. The map editor uses this to
 * colour ledges; the full 3D check is space.ts canStepSpans.
 */
export function canStep(a: Cell, b: Cell): boolean {
  if (a.kind !== 'floor' || b.kind !== 'floor') return false;
  if (b.floorHeight - a.floorHeight > MAX_STEP_UP) return false;
  const gap = Math.min(a.ceilingHeight, b.ceilingHeight) - Math.max(a.floorHeight, b.floorHeight);
  return gap >= PLAYER_HEIGHT;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Group a set of cell indices into 4-connected pieces. */
function components(floor: Floor, member: Uint8Array): number[][] {
  const seen = new Uint8Array(member.length);
  const out: number[][] = [];
  for (let i = 0; i < member.length; i++) {
    if (!member[i] || seen[i]) continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      comp.push(j);
      const x = j % floor.width;
      const y = (j - x) / floor.width;
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(floor, nx, ny)) continue;
        const nj = ny * floor.width + nx;
        if (member[nj] && !seen[nj]) {
          seen[nj] = 1;
          stack.push(nj);
        }
      }
    }
    out.push(comp.sort((p, q) => p - q));
  }
  return out;
}

function posOf(floor: Floor, i: number): CellPos {
  return { x: i % floor.width, y: Math.floor(i / floor.width) };
}

/** The span the player start stands in, or -1. */
function startSpan(level: Level, space: Space): number {
  const start = allPlayerStarts(level)[0];
  if (!start) return -1;
  const f = level.floors.indexOf(start.floor);
  return cellSpan(space, f, Math.floor(start.thing.x), Math.floor(start.thing.y));
}

/** Teleporters with a destination on this map: the span of the pad and of where it sends the player. */
export function teleportLinks(level: Level, space: Space): { from: number; to: number }[] {
  const dests = new Map<string, number>();
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) if (t.type === 'teleport_dest') dests.set(t.id, cellSpan(space, f, Math.floor(t.x), Math.floor(t.y)));
  });
  const out: { from: number; to: number }[] = [];
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (t.type !== 'teleporter' || typeof t.props.to !== 'string') continue;
      const to = dests.get(t.props.to);
      const from = cellSpan(space, f, Math.floor(t.x), Math.floor(t.y));
      if (to !== undefined && to >= 0 && from >= 0) out.push({ from, to });
    }
  });
  return out;
}

/** Walk from `start`, also through teleporters the player can reach. */
function reachWithTeleports(space: Space, start: number, tele: readonly { from: number; to: number }[], blocked?: Uint8Array): Uint8Array {
  const starts = [start];
  for (;;) {
    const reach = reachableSpans(space, starts, blocked);
    const more = tele.filter((t) => reach[t.from] && !reach[t.to]);
    if (!more.length) return reach;
    for (const t of more) starts.push(t.to);
  }
}

/**
 * For each floor, which of its cells the player can walk to from the player
 * start (1 = reachable, teleporters included), or null without a valid start.
 */
export function reachableFromStart(level: Level, space = buildSpace(level)): Uint8Array[] | null {
  const s = startSpan(level, space);
  if (s < 0) return null;
  const reach = reachWithTeleports(space, s, teleportLinks(level, space));
  return level.floors.map((floor, f) => {
    const out = new Uint8Array(floor.cells.length);
    for (let i = 0; i < floor.cells.length; i++) {
      if (floor.cells[i].kind !== 'floor') continue;
      const sp = cellSpan(space, f, i % floor.width, Math.floor(i / floor.width));
      if (sp >= 0 && reach[sp]) out[i] = 1;
    }
    return out;
  });
}

/** Doors ("floorIndex:x:y") that the map's events or cutscenes open. */
export function storyOpenedDoors(level: Level, story?: Story): Set<string> {
  const out = new Set<string>();
  const add = (a: { do: string; floor?: string; x?: number; y?: number; open?: boolean }) => {
    if (a.do !== 'door' || !a.open) return;
    const f = level.floors.findIndex((fl) => fl.id === a.floor);
    if (f >= 0) out.add(`${f}:${a.x}:${a.y}`);
  };
  for (const e of level.story?.events ?? []) e.actions.forEach(add);
  // STY-58: only cutscenes something starts (one that never plays opens nothing).
  for (const c of playedCutscenes(level, story)) c.steps.forEach(add);
  // Dialogue lines (and choices) open doors too, but only those of a dialogue something on this map starts. A dialogue nothing starts never opens its doors.
  for (const d of startedDialogues(level, story)) for (const a of talkActions(d)) add(a);
  return out;
}

/**
 * Keys the story gives on this map: an event, a cutscene, or a line or answer of a dialogue something here starts
 * (a person's "Give the player something"). As with doors the story opens, the checker cannot tell when that
 * happens, so it counts them as had from the start.
 */
export function storyGivenKeys(level: Level, story?: Story): Set<KeyColor> {
  const out = new Set<KeyColor>();
  const add = (a: { do: string; item?: unknown }) => {
    if (a.do !== 'give' || typeof a.item !== 'string' || !a.item.startsWith('key_')) return;
    const k = a.item.slice(4);
    if (k === 'red' || k === 'blue' || k === 'yellow') out.add(k);
  };
  for (const e of level.story?.events ?? []) e.actions.forEach(add);
  // STY-58: only cutscenes something starts (a cutscene that never plays gives nothing).
  for (const c of playedCutscenes(level, story)) c.steps.forEach(add);
  for (const d of startedDialogues(level, story)) for (const a of talkActions(d)) add(a);
  return out;
}

/**
 * The keys of storyGivenKeys, split: those given whatever the player does (an event, a cutscene, or a dialogue one of
 * them starts), and those only a person's dialogue gives (STY-41): the player has them once they can get to that person.
 */
function givenKeysByWho(level: Level, story?: Story): { always: Set<KeyColor>; people: { f: number; x: number; y: number; keys: KeyColor[] }[] } {
  const keyOf = (a: { do: string; item?: unknown }): KeyColor | null => {
    if (a.do !== 'give' || typeof a.item !== 'string' || !a.item.startsWith('key_')) return null;
    const k = a.item.slice(4);
    return k === 'red' || k === 'blue' || k === 'yellow' ? k : null;
  };
  // STY-58: what the map's events start (dialogues and cutscenes, and what those start in turn): given whatever the
  // player does. A cutscene nothing starts gives nothing; one only a person's dialogue starts counts for that person.
  const events = (level.story?.events ?? []).flatMap((e) => e.actions);
  const byEvents = startedBy(level, story, events);
  const always = new Set<KeyColor>();
  for (const a of [...events, ...byEvents.cutscenes.flatMap((c) => c.steps), ...byEvents.dialogues.flatMap(talkActions)]) {
    const k = keyOf(a);
    if (k) always.add(k);
  }
  const people: { f: number; x: number; y: number; keys: KeyColor[] }[] = [];
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (!canTalk(t)) continue;
      const theirs = startedBy(level, story, [{ do: 'dialogue', id: t.props.dialogue }]);
      const acts = [...theirs.dialogues.flatMap(talkActions), ...theirs.cutscenes.flatMap((c) => c.steps)];
      const keys = [...new Set(acts.map(keyOf))].filter((k): k is KeyColor => !!k && !always.has(k));
      if (keys.length) people.push({ f, x: Math.floor(t.x), y: Math.floor(t.y), keys });
    }
  });
  return { always, people };
}

type Talk = Story['dialogues'][number];

/** What a dialogue's lines and choices do. */
function talkActions(d: Talk): EventAction[] {
  return d.lines.flatMap((l) => [...l.actions, ...l.choices.flatMap((c) => c.actions ?? [])]);
}

/**
 * The dialogues and cutscenes that these actions start, and those they start in turn (a line or answer of a dialogue,
 * a cutscene's step). STY-58: a cutscene nothing starts never plays, so what it would give, open or start is not
 * counted. Without the story library a dialogue might start any cutscene (as the never-plays check): all count.
 */
function startedBy(level: Level, story: Story | undefined, seeds: readonly { do: string; id?: unknown }[]): { dialogues: Talk[]; cutscenes: Cutscene[] } {
  const talks = new Map((story?.dialogues ?? []).map((d) => [d.id, d]));
  const scenes = new Map((level.story?.cutscenes ?? []).map((c) => [c.id, c]));
  const dialogues: Talk[] = [];
  const cutscenes: Cutscene[] = [];
  const start = (a: { do: string; id?: unknown }) => {
    if (typeof a.id !== 'string') return;
    if (a.do === 'dialogue') {
      const d = talks.get(a.id);
      if (d && !dialogues.includes(d)) dialogues.push(d);
    } else if (a.do === 'cutscene') {
      const c = scenes.get(a.id);
      if (c && !cutscenes.includes(c)) cutscenes.push(c);
    }
  };
  seeds.forEach(start);
  if (!story) for (const c of scenes.values()) start({ do: 'cutscene', id: c.id });
  for (let i = 0, j = 0; i < dialogues.length || j < cutscenes.length; )
    if (i < dialogues.length) talkActions(dialogues[i++]).forEach(start);
    else cutscenes[j++].steps.forEach(start);
  return { dialogues, cutscenes };
}

/** What starts things on this map: its people's dialogues and its events. */
function mapStarts(level: Level): { do: string; id?: unknown }[] {
  const out: { do: string; id?: unknown }[] = [];
  for (const f of level.floors) for (const t of f.things) if (canTalk(t)) out.push({ do: 'dialogue', id: t.props.dialogue });
  for (const e of level.story?.events ?? []) out.push(...e.actions);
  return out;
}

/** The dialogues something on this map starts: a person, an event, a cutscene that plays, or a line of such a dialogue. */
export function startedDialogues(level: Level, story?: Story): Talk[] {
  return startedBy(level, story, mapStarts(level)).dialogues;
}

/** The cutscenes something on this map starts (an event, a dialogue, a cutscene that plays): those that can play. */
export function playedCutscenes(level: Level, story?: Story): Cutscene[] {
  return startedBy(level, story, mapStarts(level)).cutscenes;
}

export interface Progress {
  /** Spans the player can get to (1), opening doors only as the game allows. */
  reach: Uint8Array;
  /** Keys the player can pick up. */
  keys: Set<KeyColor>;
  /** Doors ("floorIndex:x:y") a reachable switch or button opens, or the map's events open. */
  opened: Set<string>;
}

/**
 * Where the player can really get to: a locked door opens only once they
 * can reach its key, and a switch-only door only once they can reach a
 * switch linked to it. Repeats until nothing new opens up.
 */
export function progressReach(level: Level, space: Space, start: number, story?: Story, solid?: Uint8Array): Progress {
  const doors: { span: number; key: KeyColor | null; remote: boolean; id: string }[] = [];
  const keys: { span: number; color: KeyColor }[] = [];
  const switches: { span: number; f: number; links: CellPos[] }[] = [];
  level.floors.forEach((floor, f) => {
    floor.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || !c.door || (!c.door.key && !c.door.remote)) return;
      const p = posOf(floor, i);
      const span = cellSpan(space, f, p.x, p.y);
      if (span >= 0) doors.push({ span, key: c.door.key, remote: !!c.door.remote, id: `${f}:${p.x}:${p.y}` });
    });
    for (const t of floor.things) {
      const span = cellSpan(space, f, Math.floor(t.x), Math.floor(t.y));
      if (span < 0) continue;
      const k = t.props.key;
      const key =
        thingInfo(t.type).key ?? (t.type === 'artifact' && t.props.collect !== false && (k === 'red' || k === 'blue' || k === 'yellow') ? k : undefined);
      if (key) keys.push({ span, color: key });
      if (isSwitch(t.type) && t.links?.length) switches.push({ span, f, links: t.links });
    }
  });
  // Doors an event opens count as open, and keys the story gives as had (the checker cannot tell when an event happens);
  // a key a person gives, once the player can get to them (STY-41: not a guard behind the door his key opens).
  const given = givenKeysByWho(level, story);
  const have = given.always;
  const people = given.people.map((p) => ({
    keys: p.keys,
    spans: [[0, 0], ...N4].map(([dx, dy]) => cellSpan(space, p.f, p.x + dx, p.y + dy)).filter((sp) => sp >= 0),
  }));
  const opened = storyOpenedDoors(level, story);
  const tele = teleportLinks(level, space);
  for (;;) {
    // `solid`: spans solid objects stand in, as the game's own way-finding counts them.
    const blocked = solid ? solid.slice() : new Uint8Array(space.spanCount);
    for (const d of doors) {
      // A switch opens its doors whatever key they need; by hand a door needs its key and must not be switch-only.
      const ok = opened.has(d.id) || (!d.remote && (!d.key || have.has(d.key)));
      if (!ok && d.span !== start) blocked[d.span] = 1;
    }
    const reach = reachWithTeleports(space, start, tele, blocked);
    let changed = false;
    for (const k of keys)
      if (reach[k.span] && !have.has(k.color)) {
        have.add(k.color);
        changed = true;
      }
    for (const p of people)
      if (p.spans.some((sp) => reach[sp]))
        for (const k of p.keys)
          if (!have.has(k)) {
            have.add(k);
            changed = true;
          }
    for (const s of switches)
      if (reach[s.span])
        for (const l of s.links) {
          const id = `${s.f}:${l.x}:${l.y}`;
          if (!opened.has(id)) {
            opened.add(id);
            changed = true;
          }
        }
    if (!changed) return { reach, keys: have, opened };
  }
}

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

/** `story`: the project's story, for doors its dialogues open. */
export function validateLevel(level: Level, textureExists: (id: string) => boolean, story?: Story): Problem[] {
  const out: Problem[] = [];
  const add = (p: Omit<Problem, 'levelId'>) => out.push({ ...p, levelId: level.id });
  const space = buildSpace(level);
  const multi = level.floors.length > 1;
  const on = (floor: Floor) => (multi ? ` on ${floor.name}` : '');

  let openCount = 0;
  for (const f of level.floors) for (const c of f.cells) if (c.kind === 'floor') openCount++;
  if (!openCount) {
    add({
      id: 'no-floor',
      severity: 'info',
      message: 'This map has no floor yet.',
      hint: 'Drag with the Room tool (R) to make your first room.',
    });
  }

  // Player start.
  const starts = allPlayerStarts(level);
  let startOk = false;
  if (!starts.length) {
    add({
      id: 'no-start',
      severity: 'error',
      message: 'There is no player start.',
      hint: 'Pick the Player Start tool (P) and click inside a room.',
    });
  } else {
    const { floor, thing } = starts[0];
    const f = level.floors.indexOf(floor);
    const sx = Math.floor(thing.x);
    const sy = Math.floor(thing.y);
    const cell = cellAt(floor, sx, sy);
    const sp = cellSpan(space, f, sx, sy);
    if (!cell || cell.kind !== 'floor' || sp < 0) {
      add({
        id: 'start-in-wall',
        floorId: floor.id,
        severity: 'error',
        message: `The player start is inside a wall or outside the level${on(floor)}.`,
        hint: 'Move it onto an open floor with the Player Start tool (P).',
        at: { x: sx, y: sy },
      });
    } else if (space.top[sp] - space.bottom[sp] < PLAYER_HEIGHT) {
      add({
        id: 'start-low',
        floorId: floor.id,
        severity: 'error',
        message: 'The ceiling above the player start is too low to stand in.',
        hint: `Give that spot at least ${PLAYER_HEIGHT} height steps between floor and ceiling.`,
        at: { x: sx, y: sy },
      });
    } else startOk = true;
    // An exit the player stands on when the map begins ends it at once.
    const atStart = floor.things.find((t) => t.type === 'exit' && Math.hypot(t.x - thing.x, t.y - thing.y) < 1);
    if (atStart) {
      add({
        id: 'exit-at-start',
        floorId: floor.id,
        severity: 'warning',
        message: 'A Level Exit is right where the player starts, so the map ends the moment it begins.',
        hint: 'Move the exit (or the player start) to another spot: select it and drag it.',
        at: { x: Math.floor(atStart.x), y: Math.floor(atStart.y) },
      });
    }
    // A checkpoint on the start is reached the moment the map begins: going back to it is the same as restarting.
    for (const cp of floor.things)
      if (cp.type === 'checkpoint' && Math.floor(cp.x) === sx && Math.floor(cp.y) === sy)
        add({
          id: `checkpoint-at-start:${cp.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `Checkpoint ${storedOrder(cp)} is right where the player starts, so it is reached the moment the map begins.`,
          hint: 'Move it further into the map, to a place the player should come back to after dying.',
          at: { x: sx, y: sy },
        });
    if (starts.length > 1) {
      add({
        id: 'many-starts',
        severity: 'warning',
        message: `There are ${starts.length} player starts; only the first one is used.`,
        hint: 'Delete the extra ones.',
      });
    }
  }

  // Deathmatch with fewer than 6 starts: the game makes up the rest on open floor players can walk to from the starts
  // (not behind a locked door or one only a switch opens); with too little of it, some may be shut in.
  const dmStarts = level.floors.flatMap((fl, f) => fl.things.filter((t) => t.type === 'start_dm').map((t) => ({ f, t })));
  if (startOk && dmStarts.length > 0 && dmStarts.length < 6) {
    const shut = new Uint8Array(space.spanCount);
    const each = (fn: (c: Cell, k: number) => void) =>
      level.floors.forEach((fl, f) => fl.cells.forEach((c, i) => c.kind === 'floor' && fn(c, cellSpan(space, f, i % fl.width, Math.floor(i / fl.width)))));
    each((c, k) => {
      if (k >= 0 && c.door && (c.door.key || c.door.remote)) shut[k] = 1;
    });
    const reach = reachableSpans(space, [startSpan(level, space), ...dmStarts.map(({ f, t }) => cellSpan(space, f, Math.floor(t.x), Math.floor(t.y)))], shut);
    let room = 0;
    each((c, k) => {
      if (k >= 0 && reach[k] && !c.door && !c.window) room++;
    });
    if (room < 6 + dmStarts.length)
      add({
        id: 'dm-starts-shut',
        severity: 'warning',
        message: `Deathmatch needs 6 starts and this map has ${dmStarts.length}: the game adds the rest where players can walk from them, but there is too little room there, so some may be behind a locked door or one only a switch opens.`,
        hint: 'Place more Deathmatch start markers where everyone can walk.',
      });
  }

  // Weapon library weapons left out of this version's library (a missing picture, a bad base…): the game leaves them out.
  for (const floor of level.floors)
    for (const t of floor.things) {
      const broken = thingInfo(t.type)?.broken;
      if (!broken) continue;
      add({
        id: `weapon-left-out:${t.id}`,
        floorId: floor.id,
        severity: 'error',
        message: `The ${thingInfo(t.type).name.toLowerCase()} here${on(floor)} is left out of the weapon library, so the game leaves it out (${broken}).`,
        hint: 'Delete it, or put another weapon from the library in its place.',
        at: { x: Math.floor(t.x), y: Math.floor(t.y) },
      });
    }

  // The start, the keys and the exits on a floor that hurts (lava, acid, slime) or in deep water.
  level.floors.forEach((floor) => {
    for (const t of floor.things) {
      const key = thingInfo(t.type).key;
      const what = t.type === 'player_start' ? 'The player start' : t.type === 'exit' ? 'An exit' : key ? `The ${key} key` : '';
      if (!what) continue;
      const p = { x: Math.floor(t.x), y: Math.floor(t.y) };
      const cell = cellAt(floor, p.x, p.y);
      if (!cell || cell.kind !== 'floor') continue;
      const hurts = floorHazard(cell);
      if (!hurts && !isDeep(cell.water)) continue;
      add({
        id: `${hurts ? 'on-hazard' : 'in-deep-water'}:${t.id}`,
        floorId: floor.id,
        severity: 'warning',
        message: `${what}${on(floor)} is ${hurts ? `on ${hurts}, which hurts` : 'at the bottom of deep water'}.`,
        hint: 'Move it onto dry floor that does not hurt, with the Select tool.',
        at: p,
        cells: [p.y * floor.width + p.x],
      });
    }
  });

  // Areas the player cannot reach, floor by floor.
  if (startOk) {
    const reach = reachableFromStart(level, space)!;
    level.floors.forEach((floor, f) => {
      const unreached = new Uint8Array(floor.cells.length);
      let any = false;
      floor.cells.forEach((c, i) => {
        if (c.kind === 'floor' && c.floor !== OPEN && !c.window && !reach[f][i]) {
          unreached[i] = 1;
          any = true;
        }
      });
      if (!any) return;
      for (const comp of components(floor, unreached)) {
        add({
          id: `unreachable:${floor.id}:${comp[0]}`,
          floorId: floor.id,
          severity: 'warning',
          message:
            comp.length === 1
              ? `One floor cell${on(floor)} cannot be reached from the player start.`
              : `An area of ${comp.length} floor cells${on(floor)} cannot be reached from the player start.`,
          hint: multi
            ? 'Connect it with a corridor, a door or stairs. Stairs reach another floor when their top step is level with it.'
            : `Connect it with a corridor, a door or stairs. The player can climb ${MAX_STEP_UP} height steps at a time.`,
          at: posOf(floor, comp[0]),
          cells: comp,
        });
      }
    });
    // Checkpoints the player cannot walk to.
    level.floors.forEach((floor, f) => {
      for (const t of floor.things) {
        if (t.type !== 'checkpoint') continue;
        const x = Math.floor(t.x);
        const y = Math.floor(t.y);
        const i = y * floor.width + x;
        if (!inBounds(floor, x, y) || reach[f][i]) continue;
        add({
          id: `checkpoint-unreachable:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `Checkpoint ${storedOrder(t)}${on(floor)} cannot be reached from the player start, so players never get to it.`,
          hint: 'Move it to where the player can walk, or connect its room with a corridor, a door or stairs.',
          at: { x, y },
          cells: [i],
        });
      }
    });
  }

  // Stairs that lead nowhere: their top (or bottom) stair ends at a wall or empty space.
  for (const d of deadEndStairs(level, space)) {
    const floor = level.floors[d.floor];
    add({
      id: `stairs-dead-end:${d.at.x},${d.at.y}`,
      floorId: floor.id,
      severity: 'warning',
      message:
        d.end === 'top'
          ? `Stairs${on(floor)} lead nowhere: their top step ends at a wall or empty space.`
          : `Stairs${on(floor)} cannot be walked onto: their bottom step starts at a wall or empty space.`,
      hint: 'Build a room (or a floor above) where they end and start, drag the stairs into one, or right-click them and choose Remove stairs.',
      at: d.at,
      cells: [d.at.y * floor.width + d.at.x],
    });
  }

  // STAIR S5: one step of hand-built stairs taken out, or raised or lowered too far. Fix it puts it back (one undo step).
  for (const p of stepProblems(level)) {
    const floor = level.floors[p.floor];
    add({
      id: stepProblemId(p),
      floorId: floor.id,
      severity: 'warning',
      message:
        p.kind === 'gap'
          ? `Stairs${on(floor)} have a gap: step ${p.n} of ${p.of} is down at height ${p.height}, so they cannot be climbed past it.`
          : `Step ${p.n} of ${p.of} of stairs${on(floor)} is at height ${p.height}: too far from the steps beside it to climb.`,
      hint: `Fix it puts the step back at height ${p.to} (one undo step). Or click the stairs twice with Select to pick the step, and use Raise or Lower.`,
      at: p.at,
      cells: p.row,
    });
  }

  // Weapons and pickups: inside walls, or where the player cannot walk to.
  const reach = startOk ? reachableFromStart(level, space) : null;
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      if (t.type === 'player_start') continue;
      const p = { x: Math.floor(t.x), y: Math.floor(t.y) };
      const cell = cellAt(floor, p.x, p.y);
      const i = p.y * floor.width + p.x;
      const name = thingInfo(t.type).name.toLowerCase();
      if (!cell || cell.kind !== 'floor') {
        add({
          id: `thing-in-wall:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A ${name} is inside a wall${on(floor)}.`,
          hint: 'Move it onto open floor with the Select tool, or delete it.',
          at: p,
          cells: cell ? [i] : undefined,
        });
      } else if (reach && !reach[f][i] && cell.floor !== OPEN) {
        add({
          id: `thing-unreachable:${t.id}`,
          floorId: floor.id,
          severity: 'info',
          message: `A ${name}${on(floor)} cannot be reached by walking.`,
          hint: 'Players may still reach it by jumping. Connect the area with a corridor, door or stairs to be sure.',
          at: p,
          cells: [i],
        });
      }
      if (cell?.kind === 'floor' && cell.door && isEnemy(t.type)) {
        add({
          id: `enemy-in-door:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A ${name}${on(floor)} stands in a doorway, where the door closes: the game starts it on the open floor beside the door (with none, it stays shut in).`,
          hint: 'Move it onto open floor beside the door with the Select tool.',
          at: p,
          cells: [i],
        });
      }
      // A very tall creature (the Warlord, a dinosaur) in a room lower than it.
      const tall = isEnemy(t.type) ? (creatureOf(t.type)?.def.height ?? CLASSIC_HEIGHTS[t.type] ?? 0) : 0;
      if (cell?.kind === 'floor' && cell.ceiling !== SKY && tall > cell.ceilingHeight - cell.floorHeight) {
        const need = Math.ceil(tall + 1);
        const room = cell.ceilingHeight - cell.floorHeight;
        // One decimal (8.4 steps), more if that would read as no taller than the room.
        const height = Math.round(tall * 10) / 10 > room ? Math.round(tall * 10) / 10 : Math.ceil(tall * 100) / 100;
        // "A Warlord", "An elephant": a boss by its name, without "(boss)".
        const boss = t.type === 'enemy_boss' || !!creatureOf(t.type)?.boss;
        const label = boss ? thingInfo(t.type).name.replace(/ \(boss\)$/i, '') : name;
        add({
          id: `enemy-too-tall:${t.id}`,
          floorId: floor.id,
          severity: 'info',
          // FXC-2: "A utahraptor", "A unicorn" (a "you" sound), but "An undead knight".
          message: `${/^[aeiou]/i.test(label) && !/^(u[^n]|uni|eu|use)/i.test(label) ? 'An' : 'A'} ${label}${on(floor)} is ${height} steps tall, but its room is only ${Math.round(room * 10) / 10} steps high.`,
          hint: `Give it a room at least ${need} steps high (raise the ceiling in the right panel), or open it to the sky, so it fits.`,
          at: p,
          cells: [i],
        });
      }
    }
  });

  // Gameplay: locked doors, switches, the exit, objects left out of every difficulty.
  const progress = startOk ? progressReach(level, space, startSpan(level, space), story) : null;
  let exits = 0;
  let exitReached = false;
  const exitSpans: number[] = [];
  const switchedDoors = storyOpenedDoors(level, story);
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) if (isSwitch(t.type)) for (const l of t.links ?? []) switchedDoors.add(`${f}:${l.x}:${l.y}`);
  });
  level.floors.forEach((floor, f) => {
    for (const t of floor.things) {
      const p = { x: Math.floor(t.x), y: Math.floor(t.y) };
      const i = p.y * floor.width + p.x;
      const name = thingInfo(t.type).name.toLowerCase();
      const span = cellSpan(space, f, p.x, p.y);
      if (t.type !== 'player_start' && DIFFICULTIES.every((d) => t.props[d] === false)) {
        add({
          id: `thing-no-difficulty:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A ${name}${on(floor)} is switched off on every difficulty, so it never appears.`,
          hint: 'Select it and tick at least one difficulty under "Appears on".',
          at: p,
          cells: [i],
        });
      }
      const exitSwitch = isSwitch(t.type) && t.props.exit === true;
      if (t.type === 'exit' || exitSwitch) {
        exits++;
        if (span >= 0) exitSpans.push(span);
        if (!progress || (span >= 0 && progress.reach[span])) exitReached = true;
      }
      if (!isWallThing(t.type)) continue;
      if (!wallSides(floor, p).length) {
        add({
          id: `switch-no-wall:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A ${name}${on(floor)} is not beside a wall.`,
          hint: 'Switches, buttons, wall signs and wall computers hang on a wall. Move it next to one with the Select tool.',
          at: p,
          cells: [i],
        });
      }
      if (!isSwitch(t.type)) continue;
      const links = t.links ?? [];
      // A switch that starts an event (Story: "The player uses an object") does something too.
      const startsEvent = (level.story?.events ?? []).some((e) => e.trigger.kind === 'use' && e.trigger.thing === t.id);
      if (!links.length && !exitSwitch && !startsEvent) {
        add({
          id: `switch-unlinked:${t.id}`,
          floorId: floor.id,
          severity: 'info',
          message: `A ${name}${on(floor)} does not do anything yet.`,
          hint: 'Select it and press "Pick doors and lifts on the map", make it end the map, or start an event with it (Story: "The player uses an object").',
          at: p,
          cells: [i],
        });
      }
      const bad = links.filter((l) => {
        const c = cellAt(floor, l.x, l.y);
        return !c?.door && !c?.lift;
      });
      if (bad.length) {
        add({
          id: `switch-bad-link:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A ${name}${on(floor)} is linked to ${bad.length === 1 ? 'a place that has' : `${bad.length} places that have`} no door or lift any more.`,
          hint: 'Select it and unlink the missing ones, or put doors or lifts back there.',
          at: bad[0],
          cells: bad.map((l) => l.y * floor.width + l.x),
        });
      }
    }
    // Teleporters need somewhere to go; destinations need a teleporter.
    for (const t of floor.things) {
      const p = { x: Math.floor(t.x), y: Math.floor(t.y) };
      const i = p.y * floor.width + p.x;
      if (t.type === 'teleporter') {
        const to = typeof t.props.to === 'string' ? t.props.to : '';
        const found = to && level.floors.some((fl) => fl.things.some((q) => q.id === to && q.type === 'teleport_dest'));
        if (!found)
          add({
            id: `teleport-nowhere:${t.id}`,
            floorId: floor.id,
            severity: 'warning',
            message: `A teleporter${on(floor)} does not go anywhere${to ? ': its destination was deleted' : ' yet'}.`,
            hint: 'Place a Teleport destination (Objects), then select the teleporter and choose it under "Sends to".',
            at: p,
            cells: [i],
          });
      } else if (t.type === 'npc' && !(typeof t.props.dialogue === 'string' && t.props.dialogue)) {
        add({
          id: `npc-silent:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A person${on(floor)} has nothing to say yet.`,
          hint: 'Select them and type what they say under "What they say" in the Properties panel.',
          at: p,
          cells: [i],
        });
      } else if (t.type === 'teleport_dest' && !level.floors.some((fl) => fl.things.some((q) => q.type === 'teleporter' && q.props.to === t.id))) {
        add({
          id: `teleport-dest-unused:${t.id}`,
          floorId: floor.id,
          severity: 'info',
          message: `A teleport destination${on(floor)} has no teleporter leading to it.`,
          hint: 'Select a teleporter and choose this destination under "Sends to", or delete it.',
          at: p,
          cells: [i],
        });
      }
    }
    // Lifts need room for the player at the top of their trip.
    floor.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || !c.lift) return;
      const top = Math.max(c.floorHeight, c.lift.to);
      if (c.ceilingHeight - top >= PLAYER_HEIGHT) return;
      add({
        id: `lift-no-room:${floor.id}:${i}`,
        floorId: floor.id,
        severity: 'warning',
        message: `A lift${on(floor)} goes up to ${top}, but its ceiling is at ${c.ceilingHeight}: the player does not fit at the top.`,
        hint: `Raise its ceiling to at least ${top + PLAYER_HEIGHT}, or make "Goes to height" lower.`,
        at: posOf(floor, i),
        cells: [i],
      });
    });
    floor.cells.forEach((c, i) => {
      if (c.kind !== 'floor' || !c.door) return;
      const p = posOf(floor, i);
      const id = `${f}:${p.x}:${p.y}`;
      if (c.door.remote && !switchedDoors.has(id)) {
        add({
          id: `remote-unlinked:${floor.id}:${i}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A door${on(floor)} opens only with a switch, but no switch or button is linked to it, and no event opens it.`,
          hint: 'Place a switch or button (Objects), select it and pick this door, or open it from an event (Story tab). Or untick "Opens only with a switch".',
          at: p,
          cells: [i],
        });
        return;
      }
      if (!progress) return;
      const span = cellSpan(space, f, p.x, p.y);
      // Only doors the player can walk up to: the others are already reported as unreachable areas.
      const near =
        span >= 0 &&
        N4.some(([dx, dy]) => {
          const n = cellSpan(space, f, p.x + dx, p.y + dy);
          return n >= 0 && progress.reach[n];
        });
      if (!near || progress.opened.has(id)) return;
      if (c.door.remote) {
        add({
          id: `remote-no-switch:${floor.id}:${i}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A switch-only door${on(floor)} can never be opened: the player cannot get to its switch.`,
          hint: 'Move the switch or button somewhere the player can reach before this door.',
          at: p,
          cells: [i],
        });
      } else if (c.door.key && !progress.keys.has(c.door.key)) {
        const k = c.door.key;
        add({
          id: `locked-no-key:${floor.id}:${i}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A ${k}-key door${on(floor)} can never be opened: the player cannot get to a ${k} key first.`,
          hint: `Place a ${k[0].toUpperCase() + k.slice(1)} Key (Objects tab) somewhere the player reaches before this door, or give one from an event or a person's answer (Give the player something).`,
          at: p,
          cells: [i],
        });
      }
    });
  });
  // A story event that ends the map (or goes to another one) finishes it too.
  const storyEnds = (level.story?.events ?? []).some((e) => e.actions.some((a) => a.do === 'end' || a.do === 'goto'));
  if (openCount && !exits && !storyEnds) {
    add({
      id: 'no-exit',
      severity: 'info',
      message: "No exit: the player can't finish this map.",
      hint: 'Put a Level Exit with its tool (under Player Start), or make a switch or a story event end the map, so players can finish it and go on to the next map.',
    });
  } else if (exits && progress && !exitReached) {
    add({
      id: 'exit-unreachable',
      severity: 'warning',
      message: 'The player cannot get to any exit of this map.',
      hint: 'Check that keys come before their doors and that switch-only doors have a switch the player can reach.',
    });
  } else if (exits && progress) {
    // Solid objects (furniture, a crate, a tank) in the only way: the player cannot walk through them either.
    const solid = new Uint8Array(space.spanCount);
    const stand: { floor: Floor; f: number; t: Thing; span: number; spans: number[] }[] = [];
    level.floors.forEach((floor, f) => {
      for (const t of floor.things) {
        if (!standsInTheWay(t)) continue;
        const span = cellSpan(space, f, Math.floor(t.x), Math.floor(t.y));
        if (span < 0) continue;
        solid[span] = 1;
        stand.push({ floor, f, t, span, spans: [span] });
      }
    });
    // A big one (a cargo container) reaches into the cells beside it too: those the player no longer fits through.
    level.floors.forEach((floor, f) => {
      const own = stand.filter((b) => b.f === f);
      if (!own.length) return;
      for (const [span, by] of closedBeside(space, f, floor, own, solid)) for (const k of by) own[k].spans.push(span);
    });
    const start = startSpan(level, space);
    if (stand.length && start >= 0) {
      solid[start] = 0;
      const left = progressReach(level, space, start, story, solid);
      if (!exitSpans.some((sp) => left.reach[sp])) {
        // The ones in the way: between where the player can still go and the open floor only they keep them from. Solid
        // objects side by side count as one block (two chairs across a corridor); a block that touches no such floor (a
        // tank beside a bench in a corner) is in no one's way, however many solid objects stand next to it.
        const near = (sp: number) => sp >= 0 && !!left.reach[sp];
        const far = (sp: number) => sp >= 0 && !left.reach[sp] && !solid[sp] && !!progress.reach[sp];
        // The cells beside the ones it closes (its own, and those beside it a big one closes: see closedBeside).
        const around = (b: (typeof stand)[number]) =>
          b.spans.flatMap((sp) => {
            const x = space.column[sp] % space.width;
            const y = (space.column[sp] - x) / space.width;
            return N4.map(([dx, dy]) => cellSpan(space, b.f, x + dx, y + dy)).filter((q) => !b.spans.includes(q));
          });
        const bySpan = new Map<number, (typeof stand)[number][]>();
        for (const b of stand) for (const sp of b.spans) bySpan.set(sp, [...(bySpan.get(sp) ?? []), b]);
        const seen = new Set<number>();
        const edge: (typeof stand)[number][] = [];
        for (const b of stand) {
          if (seen.has(b.span)) continue;
          // One block: the solid objects joined to this one, side by side.
          const block: (typeof stand)[number][] = [];
          const todo = [b.span];
          seen.add(b.span);
          while (todo.length) {
            const sp = todo.pop()!;
            for (const x of bySpan.get(sp) ?? []) {
              if (block.includes(x)) continue;
              block.push(x);
              for (const q of x.spans)
                if (!seen.has(q)) {
                  seen.add(q);
                  todo.push(q);
                }
              for (const q of around(x))
                if (q >= 0 && solid[q] && bySpan.has(q) && !seen.has(q)) {
                  seen.add(q);
                  todo.push(q);
                }
            }
          }
          const sides = block.map((x) => around(x));
          if (!sides.some((a) => a.some(near)) || !sides.some((a) => a.some(far))) continue;
          // Of a block, the ones that stand between both sides themselves (a rock in front of a door, not the row it ends);
          // else (two in a row in a narrow way) the ones at either end.
          const own = block.filter((_, k) => sides[k].some(near) && sides[k].some(far));
          edge.push(...(own.length ? own : block.filter((_, k) => sides[k].some(near) || sides[k].some(far))));
        }
        const shown = (edge.length ? edge : stand).slice(0, 3);
        const first = shown[0];
        const named = shown.map((b) => `${propName(b.t)} at (${Math.floor(b.t.x)}, ${Math.floor(b.t.y)})`);
        add({
          id: `exit-blocked:${first.t.id}`,
          floorId: first.floor.id,
          severity: 'warning',
          message: `Solid objects stand in the way: the player cannot get past ${andList(named)}${edge.length > 3 ? ' and more' : ''} to any exit.`,
          hint: 'Move or remove them (or untick Solid), so a way of at least one cell stays open to the exit.',
          at: { x: Math.floor(first.t.x), y: Math.floor(first.t.y) },
          cells: shown.filter((b) => b.floor === first.floor).map((b) => Math.floor(b.t.y) * first.floor.width + Math.floor(b.t.x)),
        });
      }
    }
  }

  // Per-cell checks, floor by floor.
  const missing = new Map<string, { floor: Floor; cells: number[]; total: number }>();
  level.floors.forEach((floor, f) => {
    const lowCeilings: number[] = [];
    const openToVoid: number[] = [];
    const pits: number[] = [];
    // 'sky' is a ceiling open to the sky and 'open' a hole in a floor: anywhere else they are no texture.
    const noteTexture = (id: string, i: number, special: string | null = null) => {
      if (id === special || (id !== SKY && id !== OPEN && textureExists(id))) return;
      const m = missing.get(id);
      if (!m) missing.set(id, { floor, cells: [i], total: 1 });
      else {
        m.total++;
        if (m.floor === floor) m.cells.push(i);
      }
    };
    floor.cells.forEach((c, i) => {
      if (c.kind === 'empty') return;
      const p = posOf(floor, i);
      noteTexture(c.wall, i);
      if (c.kind !== 'floor') return;
      noteTexture(c.floor, i, OPEN);
      noteTexture(c.ceiling, i, SKY);
      if (c.floor === OPEN) {
        const sp = spanAt(space, p.x, p.y, floor.elevation + c.floorHeight);
        if (sp >= 0 && space.flags[sp] & SPAN_PIT) pits.push(i);
      }
      if (c.door) {
        noteTexture(c.door.texture, i);
        if (!doorAxis(floor, p)) {
          add({
            id: `door-frame:${floor.id}:${i}`,
            floorId: floor.id,
            severity: 'warning',
            message: `This door${on(floor)} is not set in a wall.`,
            hint: 'Doors work best in a one-cell gap between two walls, like the end of a corridor.',
            at: p,
            cells: [i],
          });
        }
      } else if (c.ceilingHeight - c.floorHeight < PLAYER_HEIGHT && c.floor !== OPEN && !c.window) {
        const sp = cellSpan(space, f, p.x, p.y);
        // Joined with the floor above (stairs into the next floor) it can be fine.
        if (sp < 0 || space.top[sp] - space.bottom[sp] < PLAYER_HEIGHT) lowCeilings.push(i);
      }
      for (const [dx, dy] of N4) {
        const n = cellAt(floor, p.x + dx, p.y + dy);
        if (n && n.kind === 'empty') {
          openToVoid.push(i);
          break;
        }
      }
    });
    // Floors that hurt (set to lava, acid or slime) but show a built-in floor that looks harmless.
    const hidden = floor.cells.flatMap((c, i) =>
      c.kind === 'floor' && c.hazard && c.hazard !== 'none' && c.floor !== OPEN && !c.water && looksHurting(c.floor) === false ? [i] : [],
    );
    if (hidden.length) {
      add({
        id: `hidden-hazard:${floor.id}`,
        floorId: floor.id,
        severity: 'warning',
        message: `${hidden.length} floor cell${hidden.length === 1 ? ' hurts' : 's hurt'} (lava, acid or slime) but ${hidden.length === 1 ? 'looks' : 'look'} like ordinary floor${on(floor)}.`,
        hint: 'Paint them with the floor that goes with it (floor_lava, floor_acid or floor_slime), or make them stop hurting (Floor hurts: none).',
        at: posOf(floor, hidden[0]),
        cells: hidden,
      });
    }
    if (lowCeilings.length) {
      add({
        id: `low-ceiling:${floor.id}`,
        floorId: floor.id,
        severity: 'warning',
        message: `${lowCeilings.length} floor cell${lowCeilings.length === 1 ? ' has' : 's have'} a ceiling too low to walk under${on(floor)}.`,
        hint: `Leave at least ${PLAYER_HEIGHT} height steps between floor and ceiling.`,
        at: posOf(floor, lowCeilings[0]),
        cells: lowCeilings,
      });
    }
    if (pits.length) {
      add({
        id: `open-pit:${floor.id}`,
        floorId: floor.id,
        severity: 'warning',
        message: `${pits.length} opening${pits.length === 1 ? ' has' : 's have'} nothing underneath${on(floor)}.`,
        hint: 'An opening drops to the floor below. Build a room under it, or paint a normal floor there.',
        at: posOf(floor, pits[0]),
        cells: pits,
      });
    }
    if (openToVoid.length) {
      add({
        id: `open-to-void:${floor.id}`,
        floorId: floor.id,
        severity: 'info',
        message: `${openToVoid.length} floor cell${openToVoid.length === 1 ? ' touches' : 's touch'} empty space with no wall${on(floor)}.`,
        hint: 'The player can walk out there if something is built below it. Paint walls around them to close the room.',
        at: posOf(floor, openToVoid[0]),
        cells: openToVoid,
      });
    }
  });
  for (const [id, m] of missing) {
    add({
      id: `missing-texture:${id}`,
      floorId: m.floor.id,
      severity: 'warning',
      message:
        id === SKY || id === OPEN
          ? `"${id}" is used where it is no texture (${id === OPEN ? 'a hole only goes in a floor' : 'sky only goes on a ceiling'}), in ${m.total} place${m.total === 1 ? '' : 's'}.`
          : `Missing texture "${id}" (used in ${m.total} place${m.total === 1 ? '' : 's'}).`,
      hint: 'It shows as a checkerboard or a plain wall. Repaint those cells with a texture from the library.',
      at: posOf(m.floor, m.cells[0]),
      cells: m.cells,
    });
  }

  // Library creatures and props: a swimmer out of deep water, a wall prop with no wall beside it.
  level.floors.forEach((floor) => {
    for (const t of floor.things) {
      const p = { x: Math.floor(t.x), y: Math.floor(t.y) };
      const cell = cellAt(floor, p.x, p.y);
      if (!cell || cell.kind !== 'floor') continue;
      const i = p.y * floor.width + p.x;
      const creature = creatureOf(t.type);
      if (creature?.moves === 'swim' && !isDeep(cell.water)) {
        add({
          id: `swimmer-on-land:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `${creature.name}${on(floor)} swims, but it is not in deep water, so it cannot move.`,
          hint: 'Move it into deep water (a floor cell with water at least waist deep), or pick a creature that walks.',
          at: p,
          cells: [i],
        });
      }
      const prop = t.type === 'decoration' && typeof t.props.art === 'string' ? getProp(t.props.art) : undefined;
      if (prop?.mount === 'wall' && !wallSides(floor, p).length) {
        add({
          id: `prop-off-wall:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `${prop.name}${on(floor)} goes on a wall, but there is no wall beside it.`,
          hint: 'Move it to a floor cell right next to a wall: it hangs on the wall it faces, or the nearest one.',
          at: p,
          cells: [i],
        });
      }
    }
  });

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

/** Every check: the map's own (validateLevel) and its story (validateStory). */
export function validateAll(level: Level, textureExists: (id: string) => boolean, story?: Story): Problem[] {
  return [...validateLevel(level, textureExists, story), ...validateStory(level, story)].sort(
    (a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity],
  );
}

/** A solid object the game's way-finding cannot pass: a standing decoration marked solid (as runtime/game.ts builds its body). */
function standsInTheWay(t: Thing): boolean {
  if (t.type !== 'decoration' || t.props.solid !== true) return false;
  const prop = typeof t.props.art === 'string' ? getProp(t.props.art) : undefined;
  return !prop || prop.mount === 'stand';
}

/** The player's radius in the game (PLAYER_RADIUS in runtime/player.ts): how near it comes to a wall or a solid object. */
const BODY = 0.24;

/**
 * The cells beside solid objects (not the ones they stand on: those are closed already) that the player cannot get
 * through any more: a big object reaches into the cells around it, and the player, as wide as it is, may not fit past
 * it there (a cargo container in a corridor two cells wide). A cell counts when no part of it the player can stand on
 * joins two of its ways out, nor (with something in it, such as a key) one. Marks them in `solid`, and gives, for each,
 * which of `bodies` close it. The game's way: round bodies, the player's as wide as BODY.
 */
function closedBeside(space: Space, f: number, floor: Floor, bodies: readonly { t: Thing; span: number }[], solid: Uint8Array): Map<number, number[]> {
  const out = new Map<number, number[]>();
  const disks = bodies.map((b) => ({ x: b.t.x, y: b.t.y, r: solidRadius(b.t) + BODY }));
  // The cells a body reaches into, as far as the player's middle goes.
  const near = new Map<number, number[]>();
  disks.forEach((d, k) => {
    const reach = Math.ceil(d.r);
    for (let y = Math.floor(d.y) - reach; y <= Math.floor(d.y) + reach; y++)
      for (let x = Math.floor(d.x) - reach; x <= Math.floor(d.x) + reach; x++) {
        const sp = cellSpan(space, f, x, y);
        if (sp < 0 || solid[sp] || Math.hypot(Math.max(x - d.x, 0, d.x - x - 1), Math.max(y - d.y, 0, d.y - y - 1)) >= d.r) continue;
        near.set(sp, [...(near.get(sp) ?? []), k]);
      }
  });
  const holds = (x: number, y: number) => floor.things.some((t) => Math.floor(t.x) === x && Math.floor(t.y) === y && !standsInTheWay(t));
  const N = 8; // points across a cell, edge to edge
  for (let changed = true; changed; ) {
    changed = false;
    for (const [sp, by] of near) {
      if (solid[sp]) continue;
      const x = space.column[sp] % space.width;
      const y = (space.column[sp] - x) / space.width;
      // Its ways out (a side the player can step through), and its walls (the player keeps BODY from them).
      const side = N4.map(([dx, dy]) => {
        const c = columnIndex(space, x + dx, y + dy);
        let way = false;
        let wall = true;
        if (c >= 0)
          for (let t = space.first[c]; t < space.first[c] + space.count[c]; t++)
            if (canStepSpans(space, sp, t)) {
              wall = false;
              if (!solid[t]) way = true;
            }
        return { way, wall };
      });
      // Where the player's middle can be: BODY from its walls, and out of every body's reach.
      const off = (k: number, u: number) => side[k].wall && u < BODY - 1e-9;
      const free = new Uint8Array((N + 1) * (N + 1));
      for (let j = 0; j <= N; j++)
        for (let i = 0; i <= N; i++) {
          const px = x + i / N;
          const py = y + j / N;
          if (off(0, 1 - i / N) || off(1, i / N) || off(2, 1 - j / N) || off(3, j / N)) continue;
          if (by.some((k) => Math.hypot(px - disks[k].x, py - disks[k].y) < disks[k].r)) continue;
          free[j * (N + 1) + i] = 1;
        }
      // Which ways out each piece of what is left touches (east, west, south, north: as N4).
      let joins = 0;
      const seen = new Uint8Array(free.length);
      for (let p0 = 0; p0 < free.length && joins < 2; p0++) {
        if (!free[p0] || seen[p0]) continue;
        const touch = new Set<number>();
        const todo = [p0];
        seen[p0] = 1;
        while (todo.length) {
          const p = todo.pop()!;
          const i = p % (N + 1);
          const j = (p - i) / (N + 1);
          if (i === N && side[0].way) touch.add(0);
          if (i === 0 && side[1].way) touch.add(1);
          if (j === N && side[2].way) touch.add(2);
          if (j === 0 && side[3].way) touch.add(3);
          for (const [di, dj] of N4) {
            const q = (j + dj) * (N + 1) + i + di;
            if (i + di < 0 || i + di > N || j + dj < 0 || j + dj > N || !free[q] || seen[q]) continue;
            seen[q] = 1;
            todo.push(q);
          }
        }
        joins = Math.max(joins, touch.size);
      }
      if (joins >= 2 || (joins === 1 && holds(x, y))) continue;
      solid[sp] = 1;
      out.set(sp, by);
      changed = true;
    }
  }
  return out;
}

function propName(t: Thing): string {
  const art = typeof t.props.art === 'string' ? t.props.art : '';
  // A library prop's name, a built-in decoration's ("Specimen tank", not deco_specimen_tank), else the picture's id.
  const name = getProp(art)?.name ?? BUILTIN_DECORATIONS.find((d) => d.id === art)?.name ?? (art || 'object');
  return `the ${name.toLowerCase()}`;
}

const HURT_WORDS = new Set(['lava', 'magma', 'acid', 'slime', 'toxic', 'poison', 'hazard', 'contaminated', 'ooze', 'sludge', 'molten']);
let hurtLooks: Map<string, boolean> | null = null;

/** Does a built-in floor texture look like it hurts? Null for the project's own pictures (the checker cannot tell). */
function looksHurting(id: string): boolean | null {
  hurtLooks ??= new Map(BUILTIN_TEXTURES.map((t) => [t.id, !!HAZARD_TEXTURES[t.id] || [...t.id.split('_'), ...(t.tags ?? [])].some((w) => HURT_WORDS.has(w))]));
  return hurtLooks.get(id) ?? null;
}

/** "an object", "an object and a door", "an object, a door and a floor". */
function andList(words: readonly string[]): string {
  return words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

/** Documents, wall computers and computer consoles: they show one of the project's documents. */
const SHOWS_DOCUMENT = new Set(['document', 'terminal', 'computer']);

/**
 * Story checks for one map: events and cutscenes that point at something
 * deleted (or not picked yet), documents and computers with nothing to show,
 * and hidden objects that nothing ever shows. `story` is the project's story
 * library; without it, the parts that need it (deleted sequences, documents
 * and dialogues, empty documents, dialogues that show objects) are skipped.
 *
 * Loading a project drops references to deleted story (normalize.ts); these
 * warnings tell the creator while they edit, before anything is dropped.
 */
/** An event with no actions (it does nothing), or one whose message has no words (the player sees nothing). */
function eventSaysNothing(e: GameEvent, add: (p: Omit<Problem, 'levelId'>) => void, episode?: string) {
  const name = episode ? `The event "${e.name}" of the episode "${episode}"` : `The event "${e.name}"`;
  const where = episode ? 'Story tab, "Events on every map of"' : 'Story tab';
  if (!e.actions.length)
    add({
      id: `event-empty:${e.id}`,
      severity: 'warning',
      message: `${name} does nothing yet: it has no actions.`,
      hint: `Open it (${where}) and choose what happens under "…do this": show a message, open a door, start a dialogue… Or delete it.`,
    });
  else if (e.actions.some((a) => a.do === 'message' && !a.text.trim()))
    add({
      id: `event-blank:${e.id}`,
      severity: 'warning',
      message: `${name} shows a message with no words: the player sees nothing.`,
      hint: `Open it (${where}) and type the message, or take that action out.`,
    });
}

export function validateStory(level: Level, story?: Story): Problem[] {
  const out: Problem[] = [];
  const add = (p: Omit<Problem, 'levelId'>) => out.push({ ...p, levelId: level.id });
  const multi = level.floors.length > 1;
  const on = (floor: Floor) => (multi ? ` on ${floor.name}` : '');
  const ls = level.story ?? { intro: null, outro: null, events: [], cutscenes: [] };
  const things = new Set(level.floors.flatMap((f) => f.things.map((t) => t.id)));
  const floors = new Map(level.floors.map((f) => [f.id, f]));
  const cutscenes = new Set(ls.cutscenes.map((c) => c.id));
  const ids = (list: readonly { id: string }[] | undefined) => (list ? new Set(list.map((x) => x.id)) : null);
  const sequences = ids(story?.sequences);
  const documents = ids(story?.documents);
  const dialogues = ids(story?.dialogues);
  const isDoor = (floor: string, x: number, y: number) => {
    const c = cellAt(floors.get(floor)!, x, y);
    return !!(c && c.kind === 'floor' && c.door);
  };

  /** What one action or step points at that is gone (added to `gone`), or whether nothing is picked yet. */
  const check = (a: CutsceneStep, gone: Set<string>): boolean => {
    const ref = (id: string, known: Set<string> | null, what: string) => {
      if (!id) return true;
      if (known && !known.has(id)) gone.add(what);
      return false;
    };
    switch (a.do) {
      case 'show':
      case 'hide':
        return ref(a.thing, things, 'an object');
      case 'walk':
        return ref(a.thing, things, 'an enemy');
      case 'door':
        if (!a.floor) return true;
        if (!floors.has(a.floor)) gone.add('a floor');
        else if (!isDoor(a.floor, a.x, a.y)) gone.add('a door');
        return false;
      case 'camera':
        if (a.floor && !floors.has(a.floor)) gone.add('a floor');
        return false;
      case 'cutscene':
        return ref(a.id, cutscenes, 'a cutscene');
      case 'sequence':
        return ref(a.id, sequences, 'a story sequence');
      case 'document':
        return ref(a.id, documents, 'a document');
      case 'dialogue':
        return ref(a.id, dialogues, 'a dialogue');
      default:
        return false;
    }
  };

  const report = (kind: 'event' | 'cutscene', id: string, name: string, gone: Set<string>, blank: boolean, triggerGone: boolean) => {
    if (!gone.size && !blank) return;
    const what = [...gone];
    add({
      id: `${kind}-missing:${id}`,
      severity: 'warning',
      message: what.length
        ? `The ${kind} "${name}" points at ${andList(what)} that ${what.length === 1 ? 'does' : 'do'} not exist.`
        : `The ${kind} "${name}" has a step with nothing picked yet.`,
      hint: triggerGone
        ? 'Open it (Story tab) and pick what sets it off again. Until then it never happens.'
        : 'Open it (Story tab) and pick another one, or take that step out. Until then that step does nothing.',
    });
  };

  for (const e of ls.events) {
    const gone = new Set<string>();
    let blank = false;
    const t = e.trigger;
    if (t.thing && !things.has(t.thing)) gone.add(t.kind === 'kill' ? 'an enemy' : 'an object');
    if (t.kind === 'door') {
      if (!t.door) blank = true;
      else if (!floors.has(t.door.floor)) gone.add('a floor');
      else if (!isDoor(t.door.floor, t.door.x, t.door.y)) gone.add('a door');
    }
    if (t.kind === 'enter') {
      if (!t.area) blank = true;
      else if (!floors.has(t.area.floor)) gone.add('a floor');
    }
    if (t.kind === 'flag' && !t.flag) blank = true;
    const triggerGone = gone.size > 0;
    for (const a of e.actions) if (check(a, gone)) blank = true;
    report('event', e.id, e.name, gone, blank, triggerGone);
    eventSaysNothing(e, add);
  }

  // A line or choice that waits for an enemy no longer on this map (removed, or on another map) never shows here.
  for (const d of startedDialogues(level, story)) {
    const waits = [...d.lines.map((l) => l.when), ...d.lines.flatMap((l) => l.choices.map((c) => c.when))];
    const gone = waits.filter((w) => w?.if === 'killed' && !things.has(w.thing)).length;
    if (gone)
      add({
        id: `dialogue-thing-gone:${d.id}`,
        severity: 'warning',
        message: `The dialogue "${d.name}" has ${gone === 1 ? 'a line that waits' : `${gone} lines or choices that wait`} for an enemy that is not on this map, so ${gone === 1 ? 'it never shows' : 'they never show'}.`,
        hint: 'Open it (Story tab) and pick an enemy on this map under "Only if", or take that condition off.',
      });
    // An answer with no words shows as its number alone.
    const blank = d.lines.find((l) => l.choices.some((c) => !c.text.trim()));
    if (blank) {
      const q = blank.text.trim();
      add({
        id: `dialogue-answer-blank:${d.id}`,
        severity: 'warning',
        message: `The dialogue "${d.name}" has an answer with no words${q ? ` (after "${q.length > 40 ? `${q.slice(0, 40)}…` : q}")` : ''}: the player sees only its number.`,
        hint: "Open it (Story tab, or the person's Properties) and type what the answer says, or delete the answer.",
      });
    }
  }

  // "Every time" flag events that turn each other's flags off and on again: they go round and round.
  const flagEvents = ls.events.filter((e) => !e.once && e.trigger.kind === 'flag' && e.trigger.flag);
  const turnsOn = (e: (typeof ls.events)[number]) => e.actions.flatMap((a) => (a.do === 'flag' && a.on && a.flag ? [a.flag] : []));
  const reaches = (from: string[], to: string): boolean => {
    const seen = new Set<string>();
    const todo = [...from];
    while (todo.length) {
      const f = todo.pop()!;
      if (f === to) return true;
      if (seen.has(f)) continue;
      seen.add(f);
      for (const e of flagEvents) if (e.trigger.flag === f) todo.push(...turnsOn(e));
    }
    return false;
  };
  const looping = flagEvents.filter((e) => reaches(turnsOn(e), e.trigger.flag!));
  const loopFlags = new Set(looping.map((e) => e.trigger.flag!));
  if (looping.some((e) => e.actions.some((a) => a.do === 'flag' && !a.on && loopFlags.has(a.flag))))
    add({
      id: `event-flag-loop:${looping[0].id}`,
      severity: 'warning',
      message:
        looping.length === 1
          ? `The event "${looping[0].name}" turns its own flag off and on again, over and over.`
          : `The events ${andList(looping.map((e) => `"${e.name}"`))} turn each other's flags on again, over and over.`,
      hint: 'Make one of them happen only the first time, or stop it turning the flag off first. In the game the loop never ends.',
    });

  // "Every enemy is defeated" on a map with no enemies that count, on some difficulty (an enemy's tick boxes leave it
  // out there): there it happens as soon as the map starts, as in the game. (The enemy count never leaves out the last one.)
  const cleared = ls.events.filter((e) => e.trigger.kind === 'all_killed');
  const none = DIFFICULTIES.filter((d) => !level.floors.some((f) => f.things.some((t) => isFoe(t) && t.props[d] !== false)));
  if (cleared.length && none.length) {
    const who = cleared.length === 1 ? `The event "${cleared[0].name}" waits` : `The events ${andList(cleared.map((e) => `"${e.name}"`))} wait`;
    const where =
      none.length === DIFFICULTIES.length
        ? 'this map has no enemies'
        : `on ${andList(none.map((d) => d[0].toUpperCase() + d.slice(1)))} this map has no enemies`;
    add({
      id: `event-no-enemies:${cleared[0].id}`,
      severity: 'warning',
      message: `${who} for every enemy to be defeated, but ${where} (animals and friends do not count). ${none.length === DIFFICULTIES.length ? 'It happens' : 'There it happens'} as soon as the map starts.`,
      hint:
        none.length === DIFFICULTIES.length
          ? 'Place an enemy, or pick another "When…" for it.'
          : 'Tick those difficulties on an enemy (select it), or place one for them, or pick another "When…".',
    });
  }

  // An enemy the story names (an event, cutscene, objective or dialogue line) but its own tick boxes leave out on a difficulty:
  // there, what waits for it never happens. (The enemy count never leaves one out: see thinnedEnemies.)
  const named = storyWords(level, story);
  for (const floor of level.floors)
    for (const t of floor.things) {
      if (!isEnemy(t.type) || !named.has(t.id)) continue;
      const off = DIFFICULTIES.filter((d) => t.props[d] === false).map((d) => d[0].toUpperCase() + d.slice(1));
      if (off.length)
        add({
          id: `story-enemy-left-out:${t.id}`,
          severity: 'warning',
          message: `The story waits for a ${thingInfo(t.type).name}${on(floor)}, but it is left out on ${andList(off)}: there, what waits for it never happens.`,
          hint: 'Select it and tick those difficulties, or let the story go on without it.',
        });
    }

  for (const c of ls.cutscenes) {
    const gone = new Set<string>();
    let blank = false;
    for (const s of c.steps) if (check(s, gone)) blank = true;
    report('cutscene', c.id, c.name, gone, blank, false);
  }

  // A cutscene nothing starts (an event, another cutscene, a dialogue line or choice) is kept but never plays.
  // (Without the story library, a dialogue might start it: not said.)
  if (story) {
    const started = new Set<string>();
    const starts = (a: CutsceneStep) => {
      if (a.do === 'cutscene' && a.id) started.add(a.id);
    };
    for (const e of ls.events) e.actions.forEach(starts);
    for (const c of ls.cutscenes) for (const s of c.steps) if (!(s.do === 'cutscene' && s.id === c.id)) starts(s);
    for (const d of story.dialogues) talkActions(d).forEach(starts);
    for (const c of ls.cutscenes)
      if (!started.has(c.id))
        add({
          id: `cutscene-never-plays:${c.id}`,
          severity: 'warning',
          message: `The cutscene "${c.name}" never plays: no event, cutscene or dialogue starts it.`,
          hint: 'Make an event in the Story tab ("New event") with the action "Play a cutscene", for example when the map starts. Or delete the cutscene.',
        });
  }
  if (sequences)
    for (const [key, when] of [
      ['intro', 'before'],
      ['outro', 'after'],
    ] as const) {
      const id = ls[key];
      if (id && !sequences.has(id))
        add({
          id: `map-story-missing:${key}`,
          severity: 'warning',
          message: `The story sequence ${when} this map was deleted.`,
          hint: 'Pick another one in the Story tab, under "This map: before and after".',
        });
    }

  // Objects that show a document, and hidden objects nothing ever shows.
  const shown = new Set<string>();
  const noteShown = (a: CutsceneStep) => {
    if (a.do === 'show' && a.thing) shown.add(a.thing);
  };
  for (const e of ls.events) e.actions.forEach(noteShown);
  for (const c of ls.cutscenes) c.steps.forEach(noteShown);
  for (const d of story?.dialogues ?? []) for (const l of d.lines) l.actions.forEach(noteShown);
  for (const floor of level.floors) {
    for (const t of floor.things) {
      const p = { x: Math.floor(t.x), y: Math.floor(t.y) };
      const cells = inBounds(floor, p.x, p.y) ? [p.y * floor.width + p.x] : undefined;
      const name = thingInfo(t.type).name.toLowerCase();
      if (SHOWS_DOCUMENT.has(t.type)) {
        const id = typeof t.props.doc === 'string' && t.props.doc ? t.props.doc : null;
        const doc = id ? story?.documents.find((d) => d.id === id) : undefined;
        const why = !id
          ? 'no document is chosen'
          : story && !doc
            ? 'its document was deleted'
            : doc && !doc.audio && doc.pages.every((pg) => !pg.text.trim() && !pg.image)
              ? `"${doc.name}" has no text yet`
              : null;
        if (why)
          add({
            id: `doc-empty:${t.id}`,
            floorId: floor.id,
            severity: 'warning',
            message: `A ${name}${on(floor)} shows nothing: ${why}.`,
            hint: 'Select it and choose a document, or write a new one. Documents are in the Story tab.',
            at: p,
            cells,
          });
      }
      if (t.props.hidden === true && !shown.has(t.id))
        add({
          id: `hidden-never-shown:${t.id}`,
          floorId: floor.id,
          severity: 'warning',
          message: `A hidden ${name}${on(floor)} never appears: no event shows it.`,
          hint: 'Make an event in the Story tab with "Show (spawn) a hidden object or enemy", or untick Hidden in its properties.',
          at: p,
          cells,
        });
    }
  }
  return out;
}

/**
 * Checks of one map that need the whole game: the map is in two episodes of one campaign (played once in each, and
 * they share its story), and "go to" actions (its events and cutscenes, and the dialogues it starts) that lead
 * nowhere, to an episode or map that was deleted, or to a map not in the episode they name.
 */
export function validateGame(
  level: Level,
  project: Pick<Project, 'episodes' | 'campaigns' | 'levels' | 'story'> & { settings?: Pick<Project['settings'], 'export'> },
): Problem[] {
  const out: Problem[] = [];
  for (const c of project.campaigns) {
    const twice = mapsInTwoEpisodes(project as Project, c).find((x) => x.level === level.id);
    if (twice)
      out.push({
        id: `map-in-two-episodes:${c.id}`,
        levelId: level.id,
        severity: 'warning',
        message: `"${level.name}" is in ${twice.episodes.length} episodes of the campaign "${c.name}" (${andList(twice.episodes.map((e) => `"${e.name}"`))}): players play it once in each, and those episodes share its story (events, cutscenes, objectives).`,
        hint: 'Take it out of all but one of them (Campaigns tab), or make a copy of the map for the other episode.',
      });
  }
  const ls = level.story ?? { events: [], cutscenes: [] };
  // The campaigns that play this map (in one of their episodes).
  const playedIn = project.campaigns.filter((c) => project.episodes.some((e) => c.episodes.includes(e.id) && e.levels.includes(level.id)));
  const gotos: { who: string; a: Extract<CutsceneStep, { do: 'goto' }> }[] = [];
  const note = (who: string) => (a: CutsceneStep) => {
    if (a.do === 'goto') gotos.push({ who, a });
  };
  for (const e of ls.events) e.actions.forEach(note(`The event "${e.name}"`));
  for (const c of ls.cutscenes) c.steps.forEach(note(`The cutscene "${c.name}"`));
  for (const d of startedDialogues(level, project.story)) talkActions(d).forEach(note(`The dialogue "${d.name}"`));
  const said = new Set<string>();
  gotos.forEach(({ who, a }, i) => {
    const ep = a.episode ? project.episodes.find((e) => e.id === a.episode) : undefined;
    const why =
      !a.episode && !a.level
        ? 'nowhere yet: no episode or map is picked'
        : a.episode && !ep
          ? 'an episode that was deleted'
          : a.level && !project.levels.some((l) => l.id === a.level)
            ? 'a map that was deleted'
            : ep && !ep.levels.length
              ? `the episode "${ep.name}", which has no maps`
              : ep && a.level && !ep.levels.includes(a.level)
                ? `a map that is not in the episode "${ep.name}" (it starts at the episode's first map instead)`
                : null;
    if (why) {
      if (said.has(`${who}>${why}`)) return;
      said.add(`${who}>${why}`);
      out.push({
        id: `goto-nowhere:${i}`,
        levelId: level.id,
        severity: 'warning',
        message: `${who} goes to ${why}.`,
        hint: 'Open it (Story tab) and pick where its "Go to another episode or map" leads.',
      });
      return;
    }
    // It leads somewhere: outside the campaign that plays this map, it is played all the same, and the game ends after it.
    const map = !a.episode && a.level ? project.levels.find((l) => l.id === a.level) : undefined;
    const homes = ep ? [ep] : map ? project.episodes.filter((e) => e.levels.includes(map.id)) : [];
    if (map && !homes.length && project.episodes.length) {
      if (said.has(`${who}>alone:${map.id}`)) return;
      said.add(`${who}>alone:${map.id}`);
      out.push({
        id: `goto-map-alone:${i}`,
        levelId: level.id,
        severity: 'warning',
        message: `${who} goes to the map "${map.name}", which is in no episode: it plays that map alone, and then the game ends.`,
        hint: 'Put the map in an episode (Campaigns tab), or pick the episode it belongs to as well (an episode that was deleted leaves just its map).',
      });
      return;
    }
    const outside = playedIn.filter((c) => !homes.some((e) => c.episodes.includes(e.id)));
    if (!homes.length || !outside.length || said.has(`${who}>outside:${homes[0].id}`)) return;
    said.add(`${who}>outside:${homes[0].id}`);
    out.push({
      id: `goto-outside-campaign:${i}`,
      levelId: level.id,
      severity: 'info',
      message: `${who} goes to the episode "${homes[0].name}", which is not in the campaign ${andList(outside.map((c) => `"${c.name}"`))}: it is played there all the same, and the game ends after its last map.`,
      hint: 'To go on in the campaign afterwards, add the episode to the campaign (open it in the Campaigns tab).',
    });
  });
  // "Go to"s that run as each map starts, leading round and round: the player never gets to play.
  {
    const startGoto = (l: Level | undefined): string | null => {
      for (const e of l?.story?.events ?? []) {
        if (e.trigger.kind !== 'start') continue;
        for (const a of e.actions) {
          if (a.do !== 'goto') continue;
          const ep = a.episode ? project.episodes.find((x) => x.id === a.episode) : undefined;
          const to = a.level && (!ep || ep.levels.includes(a.level)) ? a.level : (ep?.levels[0] ?? null);
          if (to && project.levels.some((x) => x.id === to)) return to;
        }
      }
      return null;
    };
    const path = [level.id];
    let at = startGoto(level);
    while (at && !path.includes(at)) {
      path.push(at);
      at = startGoto(project.levels.find((l) => l.id === at));
    }
    if (at === level.id) {
      const names = path.map((id) => `"${project.levels.find((l) => l.id === id)?.name ?? '?'}"`);
      out.push({
        id: `goto-loop:${level.id}`,
        levelId: level.id,
        severity: 'warning',
        message:
          path.length === 1
            ? `"${level.name}" goes to itself as it starts (a "go to" in an event that runs when the map starts): it starts over and over, and the player never gets to play.`
            : `${[...names, names[0]].join(' → ')}: each goes on to the next as it starts (a "go to" in an event that runs when the map starts), round and round, and the player never gets to play.`,
        hint: 'Start the "go to" some other way (when the player walks into an area, uses something, or turns a flag on), or take it out of one of these maps.',
      });
    }
  }
  // Events waiting for a flag nothing on this map turns on: if an earlier map did (the flag carried in), they run as this
  // map starts; if nothing anywhere does, they never run.
  {
    const ons = (list: readonly (EventAction | CutsceneStep)[]) => list.flatMap((a) => (a.do === 'flag' && a.on && a.flag ? [flagName(a.flag)] : []));
    const lineOns = (d: (typeof project.story.dialogues)[number]) =>
      d.lines.flatMap((l) => [...l.set, ...l.choices.flatMap((c) => c.set)].filter((s) => s.on).map((s) => flagName(s.flag)));
    const epEvents = project.episodes.filter((e) => e.levels.includes(level.id)).flatMap((e) => e.story?.events ?? []);
    const events = [...ls.events, ...epEvents];
    const here = new Set<string>([
      ...events.flatMap((e) => ons(e.actions)),
      ...ls.cutscenes.flatMap((c) => ons(c.steps)),
      ...startedDialogues(level, project.story).flatMap((d) => [...ons(talkActions(d)), ...lineOns(d)]),
    ]);
    let anywhere: Set<string> | null = null;
    for (const e of events) {
      if (e.trigger.kind !== 'flag' || !e.trigger.flag) continue;
      const f = flagName(e.trigger.flag);
      if (!f || here.has(f)) continue;
      if (!anywhere) {
        anywhere = new Set<string>(project.story.dialogues.flatMap(lineOns));
        for (const a of storyActions(storyHolders(project), project.story)) if (a.do === 'flag' && a.on && a.flag) anywhere.add(flagName(a.flag));
      }
      out.push({
        id: `flag-event-carried:${e.id}`,
        levelId: level.id,
        severity: 'info',
        message: anywhere.has(f)
          ? `The event "${e.name}" waits for the flag "${f}", which only other maps turn on: when it is already on as this map starts (carried from an earlier map), the event runs then, once.`
          : `The event "${e.name}" waits for the flag "${f}", which nothing turns on (no event, cutscene, line or answer): it never runs.`,
        hint: anywhere.has(f)
          ? 'Nothing to do if that is the plan. Played on its own (this map only), the flag is off and the event waits.'
          : 'Turn the flag on somewhere (an event, a line or an answer), or check its name.',
      });
    }
  }
  // An episode's event that does nothing, or shows a message with no words (said on the episode's first map).
  {
    const known = new Set(project.levels.map((l) => l.id));
    for (const ep of project.episodes) {
      if (ep.levels.find((id) => known.has(id)) !== level.id) continue;
      for (const e of ep.story?.events ?? []) eventSaysNothing(e, (p) => out.push({ ...p, id: `episode-${p.id}`, levelId: level.id }), ep.name);
    }
  }
  // An episode no campaign has and no "go to" leads into: players of the campaign never get there (said on its first map).
  const exported = project.settings ? parseTarget(project.settings.export.play) : null;
  if (project.campaigns.length && (!exported || exported.kind === 'campaign')) {
    const known = new Set(project.levels.map((l) => l.id));
    for (const e of project.episodes) {
      if (e.levels.find((id) => known.has(id)) !== level.id || project.campaigns.some((c) => c.episodes.includes(e.id))) continue;
      let led = false;
      for (const a of storyActions(storyHolders(project), project.story))
        if (a.do === 'goto' && (a.episode === e.id || (!a.episode && a.level && e.levels.includes(a.level)))) {
          led = true;
          break;
        }
      if (led) continue;
      out.push({
        id: `episode-unreached:${e.id}`,
        levelId: level.id,
        severity: 'warning',
        message: `The episode "${e.name}" is in no campaign, and no "go to" leads there: players of ${andList(project.campaigns.map((c) => `"${c.name}"`))} never get to it.`,
        hint: 'Add it to a campaign (open the campaign in the Campaigns tab), or make a "go to" lead there.',
      });
    }
  }
  // Dialogues, documents and story sequences this map uses that play in one other episode only: here they do not start.
  const here = project.episodes.filter((e) => e.levels.includes(level.id));
  const st = project.story;
  const kinds: [string, { id: string; name: string; scope?: { episode: string } }[]][] = [
    ['dialogue', st.dialogues],
    ['document', st.documents],
    ['story sequence', st.sequences],
  ];
  const used = storyUse([level], st);
  for (const [kind, list] of kinds)
    for (const x of list) {
      if (!x.scope || !used.has(x.id) || here.some((e) => e.id === x.scope!.episode)) continue;
      const only = project.episodes.find((e) => e.id === x.scope!.episode);
      out.push({
        id: `story-other-episode:${x.id}`,
        levelId: level.id,
        severity: 'warning',
        message: `The ${kind} "${x.name}" plays only in ${only ? `the episode "${only.name}"` : 'another episode'}, and "${level.name}" is ${here.length ? `in ${andList(here.map((e) => `"${e.name}"`))}` : 'in no episode'}: here it does not start.`,
        hint: `Open it (Story tab) and set "Plays in" to every episode${here.length === 1 ? ` or to "${here[0].name}"` : ''}, or use another one here.`,
      });
    }
  // Export presets naming campaigns, episodes or maps that were deleted (said on the first map; Export says it too).
  if (level.id === project.levels[0]?.id)
    for (const preset of project.settings?.export.presets ?? [])
      for (const message of presetProblems(project as Project, preset))
        out.push({
          id: `export-preset:${preset.id}`,
          levelId: level.id,
          severity: 'warning',
          message,
          hint: 'Open Export, pick the preset under "What to include", then save it again or delete it.',
        });
  return out;
}

export function countBySeverity(problems: readonly Problem[]): Record<Severity, number> {
  const c: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const p of problems) c[p.severity]++;
  return c;
}
