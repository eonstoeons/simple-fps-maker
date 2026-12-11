/**
 * What the computers in an online game say to each other. One computer hosts:
 * it runs the enemies, doors, lifts, items and the match. The others (guests)
 * each run their own player (moving, shooting, picking things up) and tell
 * the host what they did; the host tells everyone what happened.
 *
 *   guest → host   state (often, may get lost): where I am, my weapon, health
 *                  events (always arrive, in order): my shot hit something, I
 *                  fired a rocket, I pressed Use, I want this item, I read or
 *                  took something, I want health from a station, I died, I
 *                  reached the exit
 *   host → guests  snapshot (often, may get lost): everyone's positions, the
 *                  enemies that move, doors, lifts, rockets, effects, sounds
 *                  events: you were hurt, you got an item, an item was taken or
 *                  came back, an enemy came in, a key was found, a switch was
 *                  worked, a map event hid something or changed the light, a
 *                  message, the map or the match is over
 *
 * Messages are small JSON objects; numbers are rounded to keep them short.
 *
 * Nothing that arrives is trusted as it is: a guest's copy of the game may be
 * buggy or changed on purpose. guestEvent(), guestState() and hostEvent()
 * check each message's shape and numbers, and pass on only what that side may
 * say (a guest cannot hand out keys or end the match, for example).
 */
import type { MatchStatus } from '../runtime/match';
import type { DialogueView } from '../runtime/talk';
import type { KeyColor, ThingType, WeaponId } from '../project/types';

/**
 * Raised when the messages change in a way older copies of the game would not understand. 4: players join a map in
 * progress, downed and revived co-op players, pings (an older copy is told plainly it is another version). 5 (CKRT,
 * CKP-1): the host decides the team's checkpoint and tells everyone ('cp' both ways).
 */
export const NET_PROTOCOL = 5;

/** One player's state. */
export interface NetState {
  s: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Weapon (index into ALL_WEAPON_IDS: pack weapons too). */
  w: number;
  hp: number;
  ar: number;
  /** 1 when dead. */
  d: number;
  /** 1 when walking. */
  m: number;
  /** Shots fired so far (a change means a new shot). */
  n: number;
}

/**
 * An enemy that moved or changed: [id, x, y, z, yaw, mode, mode time, attack step, walk, health].
 * By id, not by place in the list: map events hide and show enemies, so the lists differ.
 */
export type NetEnemy = [string, number, number, number, number, number, number, number, number, number];

export interface NetSnapshot {
  /** The host's game time. */
  t: number;
  f: NetState[];
  e: NetEnemy[];
  /** How open each door is (while some door is moving, and once a second for players who came in late or lost a snapshot). */
  d?: number[];
  /** Where each lift is (the same). */
  l?: number[];
  /** Rockets [x, y, z] and enemy fireballs [x, y, z, 1 if a boss rocket]. */
  r: number[][];
  b: number[][];
  /** Effects since the last snapshot: [kind, x, y, z]. */
  fx: [string, number, number, number][];
  /** Sounds since the last snapshot: [sound, x, y]. */
  snd: [string, number, number][];
  /** The match (twice a second). */
  ms?: MatchStatus;
}

export type NetEvent =
  // guest → host
  /** `w`: the weapon that fired, `s`: the shot's number (a shotgun's pellets share one). */
  | { k: 'hit'; what: 'enemy' | 'barrel' | 'fighter'; id: string; a: number; how: string; w: string; s: number }
  /** A flying shot (rocket, grenade, plasma, arrow, bolt). `p`: how far a bow was drawn; `b`: the shooter's damage boost. */
  | { k: 'rocket'; x: number; y: number; z: number; vx: number; vy: number; vz: number; w?: WeaponId; p?: number; b?: number }
  | { k: 'use'; x: number; y: number; z: number; yaw: number }
  | { k: 'take'; id: string }
  | { k: 'died'; by: number; how: string }
  | { k: 'exit' }
  | { k: 'noise' }
  /** I used, read or took this thing (the host runs the map's events for it; an artifact that is a key is shared). */
  | { k: 'story'; id: string; how: 'use' | 'read' | 'artifact' }
  /** I use this health station and need this much health (the host keeps what the station holds). */
  | { k: 'heal'; id: string; need: number }
  /** I revive this downed team mate (co-op: spec §7.5; the host decides). */
  | { k: 'help'; slot: number }
  /**
   * CKRT (CKP-1), both ways. Guest → host: I am on this checkpoint (the host checks I really am). Host → guests: this
   * checkpoint is the team's now (only ever a higher one: everyone comes back there).
   */
  | { k: 'cp'; id: string }
  // host → guests
  | { k: 'hurt'; a: number; by: number; how: string; kick?: number }
  | { k: 'give'; id: string }
  /** A switch or button was worked. */
  | { k: 'sw'; id: string; on: boolean; pressed: number }
  /** A map event hid an object, or changed the light. */
  | { k: 'hide'; id: string }
  | { k: 'light'; level: number }
  /** A map event's message, sound or document. */
  | { k: 'note'; text: string }
  | { k: 'sound'; sound: string }
  | { k: 'doc'; id: string }
  /** A map event changed the music (null: none), or showed a story sequence. */
  | { k: 'music'; asset: string | null }
  | { k: 'seq'; id: string }
  /** What a health station holds now; `a`: the health this player got from it. */
  | { k: 'charge'; id: string; left: number; a?: number }
  | { k: 'pk'; id: string; taken: boolean }
  /** An item came in: dropped by an enemy (`amount`: what it gives), or handed out by a map event. */
  | { k: 'addpk'; id: string; type: ThingType; x: number; y: number; z: number; amount?: number; s?: string }
  | { k: 'enemy'; id: string; kind: string; x: number; y: number; z: number; yaw: number }
  | { k: 'barrel'; id: string }
  /** A map event showed a hidden object (an ambush). */
  | { k: 'show'; id: string }
  | { k: 'key'; color: KeyColor }
  | { k: 'msg'; text: string }
  /** PWR: the round ended (Horde: a wave was beaten): power-ups that last until the end of the round wear off. */
  | { k: 'round' }
  /** The dialogue line on the host's screen (null: it ended). */
  | { k: 'talk'; v: DialogueView | null }
  | { k: 'revive' }
  /** You were revived where you lie (co-op), by this player, with this much health. */
  | { k: 'up'; by: number; hp: number }
  /** NET: horde, between waves: refill your ammo (`all`: and health). */
  | { k: 'refill'; all: boolean }
  /** What has happened on the map so far, for a player who joins it in progress (spec §7.2). */
  | { k: 'sync'; s: NetSync }
  | { k: 'finish' }
  | { k: 'over'; status: MatchStatus };

/** NET builder: the map as it is now, for a player joining it in progress. */
export interface NetSync {
  /** Keys found (shared). */
  keys: KeyColor[];
  /** Objects map events hid (the placed ones hidden from the start included). */
  hidden: string[];
  /** Placed items taken (not to come back yet). */
  taken: string[];
  /** Enemies dead (their bodies lie there). */
  dead: string[];
  /** Barrels blown up. */
  gone: string[];
  /** Switches: [id, on (1/0), pressed]. */
  sw: [string, number, number][];
  /** Health stations: [id, what is left]. */
  charge: [string, number][];
  /** The light a map event set (null: the map's own). */
  light: number | null;
  /** Co-op: the checkpoint the team reached (its id), or null. */
  cp: string | null;
  /** Enemies that came in during play (horde waves) and are alive: [id, kind, x, y, z, yaw]. */
  enemies: [string, string, number, number, number, number][];
  /** Items dropped during play and not taken: [id, type, x, y, z, amount (−1: none), sprite ('' : its own)]. */
  drops: [string, string, number, number, number, number, string][];
}

/** How a game reaches the other computers (set by the online session; null offline). */
export interface NetLink {
  readonly role: 'host' | 'guest';
  /** Always arrives, in order: to the host (guests), or to one guest / every guest (host; `to` = their slot). */
  event(ev: NetEvent, to?: number): void;
  /** Often, may get lost: a guest's own state. */
  state(st: NetState): void;
  /** Often, may get lost: the host's snapshot for every guest. */
  snapshot(snap: NetSnapshot): void;
}

/** Round to a few decimals (shorter messages). */
export const r2 = (v: number): number => Math.round(v * 100) / 100;
export const r3 = (v: number): number => Math.round(v * 1000) / 1000;

// ------------------------------------------------------------ checking what arrives

/** Most damage one message may carry. */
export const MAX_HIT = 1000;
/** Fastest a guest's shot may fly (cells a second, each way). */
const MAX_SPEED = 100;
const ID_MAX = 80;

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const int = (v: unknown, lo: number, hi: number): v is number => num(v) && Number.isInteger(v) && v >= lo && v <= hi;
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const record = (v: unknown): Record<string, unknown> | null => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** The events a guest may send the host. */
export const GUEST_EVENTS: ReadonlySet<string> = new Set(['hit', 'rocket', 'use', 'take', 'died', 'exit', 'noise', 'story', 'heal', 'help', 'cp']);
/** The events only the host may send. */
export const HOST_EVENTS: ReadonlySet<string> = new Set([
  'hurt',
  'give',
  'pk',
  'addpk',
  'enemy',
  'barrel',
  'show',
  'key',
  'msg',
  'round',
  'talk',
  'revive',
  'up',
  'refill',
  'sync',
  'finish',
  'over',
  'sw',
  'hide',
  'light',
  'note',
  'sound',
  'doc',
  'music',
  'seq',
  'charge',
  'cp',
]);

/** A guest's event as the host may take it: a fresh copy with only the parts it knows, numbers checked. Null: drop it. */
export function guestEvent(raw: unknown): NetEvent | null {
  const e = record(raw);
  if (!e) return null;
  switch (e.k) {
    case 'hit':
      if ((e.what !== 'enemy' && e.what !== 'barrel' && e.what !== 'fighter') || !text(e.id, ID_MAX) || !num(e.a)) return null;
      if (!text(e.w, 80) || !int(e.s, 0, Number.MAX_SAFE_INTEGER)) return null;
      return { k: 'hit', what: e.what, id: e.id, a: clamp(e.a, 0, MAX_HIT), how: text(e.how, 40) ? e.how : '', w: e.w, s: e.s };
    case 'rocket': {
      const { x, y, z, vx, vy, vz, w, p, b } = e;
      if (!num(x) || !num(y) || !num(z) || !num(vx) || !num(vy) || !num(vz)) return null;
      if ((w !== undefined && !text(w, 80)) || (p !== undefined && !num(p)) || (b !== undefined && !num(b))) return null;
      const v = (n: number) => clamp(n, -MAX_SPEED, MAX_SPEED);
      return {
        k: 'rocket',
        x,
        y,
        z,
        vx: v(vx),
        vy: v(vy),
        vz: v(vz),
        ...(w !== undefined ? { w: w as WeaponId } : {}),
        ...(p !== undefined ? { p: clamp(p, 0, 1) } : {}),
        ...(b !== undefined ? { b: clamp(b, 0, 100) } : {}),
      };
    }
    case 'use':
      if (!num(e.x) || !num(e.y) || !num(e.z) || !num(e.yaw)) return null;
      return { k: 'use', x: e.x, y: e.y, z: e.z, yaw: e.yaw };
    case 'take':
      return text(e.id, ID_MAX) ? { k: 'take', id: e.id } : null;
    case 'died':
      if (!int(e.by, -1, 63)) return null;
      return { k: 'died', by: e.by, how: text(e.how, 80) ? e.how : '' };
    case 'exit':
      return { k: 'exit' };
    case 'noise':
      return { k: 'noise' };
    case 'story':
      if (!text(e.id, ID_MAX) || (e.how !== 'use' && e.how !== 'read' && e.how !== 'artifact')) return null;
      return { k: 'story', id: e.id, how: e.how };
    case 'heal':
      if (!text(e.id, ID_MAX) || !num(e.need)) return null;
      return { k: 'heal', id: e.id, need: clamp(e.need, 0, 1000) };
    case 'help':
      return int(e.slot, 0, 63) ? { k: 'help', slot: e.slot } : null;
    case 'cp':
      return text(e.id, ID_MAX) ? { k: 'cp', id: e.id } : null;
  }
  return null;
}

/** A guest's own state as the host may take it (numbers checked), or null. */
export function guestState(raw: unknown): NetState | null {
  const s = record(raw);
  if (!s) return null;
  const { x, y, z, yaw, pitch, w, hp, ar, n } = s;
  if (!int(s.s, 0, 63) || !num(x) || !num(y) || !num(z) || !num(yaw) || !num(pitch) || !num(w) || !num(hp) || !num(ar) || !num(n)) return null;
  return {
    s: s.s,
    x,
    y,
    z,
    yaw,
    pitch: clamp(pitch, -2, 2),
    w: Math.round(w),
    hp: clamp(Math.round(hp), 0, 1000),
    ar: clamp(Math.round(ar), 0, 1000),
    d: s.d === 1 ? 1 : 0,
    m: s.m === 1 ? 1 : 0,
    n: Math.round(n),
  };
}

/** An event from the host, if it is one only the host sends and its numbers are numbers; else null. */
export function hostEvent(raw: unknown): NetEvent | null {
  const e = record(raw);
  if (!e || typeof e.k !== 'string' || !HOST_EVENTS.has(e.k)) return null;
  if (e.k === 'hurt' && !num(e.a)) return null;
  if (e.k === 'light' && !num(e.level)) return null;
  if (e.k === 'charge' && (!num(e.left) || (e.a !== undefined && !num(e.a)))) return null;
  if ((e.k === 'addpk' || e.k === 'enemy') && (!num(e.x) || !num(e.y) || !num(e.z))) return null;
  if ((e.k === 'msg' || e.k === 'note') && typeof e.text !== 'string') return null;
  if (e.k === 'up' && (!num(e.hp) || !num(e.by))) return null;
  if (e.k === 'refill' && typeof e.all !== 'boolean') return null;
  if (e.k === 'cp' && (typeof e.id !== 'string' || !e.id || e.id.length > 200)) return null;
  if (e.k === 'sync') {
    const y = record(e.s);
    const lists = ['keys', 'hidden', 'taken', 'dead', 'gone', 'sw', 'charge', 'enemies', 'drops'];
    if (!y || lists.some((k) => !Array.isArray(y[k]))) return null;
  }
  return e as NetEvent;
}

/** A snapshot from the host, if it has the parts every snapshot has; else null. */
export function hostSnapshot(raw: unknown): NetSnapshot | null {
  const s = record(raw);
  if (!s || !num(s.t)) return null;
  for (const k of ['f', 'e', 'r', 'b', 'fx', 'snd']) if (!Array.isArray(s[k])) return null;
  if ((s.d !== undefined && !Array.isArray(s.d)) || (s.l !== undefined && !Array.isArray(s.l))) return null;
  return s as unknown as NetSnapshot;
}
