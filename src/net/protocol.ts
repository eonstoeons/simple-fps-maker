/**
 * What the computers in an online game say to each other. One computer hosts:
 * it runs the enemies, doors, lifts, items and the match. The others (guests)
 * each run their own player (moving, shooting, picking things up) and tell
 * the host what they did; the host tells everyone what happened.
 *
 *   guest → host   state (often, may get lost): where I am, my weapon, health
 *                  events (always arrive, in order): my shot hit something, I
 *                  fired a rocket, I pressed Use, I want this item, I died, I
 *                  reached the exit
 *   host → guests  snapshot (often, may get lost): everyone's positions, the
 *                  enemies that move, doors, lifts, rockets, effects, sounds
 *                  events: you were hurt, you got an item, an item was taken or
 *                  came back, an enemy came in, a key was found, a message, the
 *                  map or the match is over
 *
 * Messages are small JSON objects; numbers are rounded to keep them short.
 */
import type { MatchStatus } from '../runtime/match';
import type { DialogueView } from '../runtime/talk';
import type { KeyColor, ThingType, WeaponId } from '../project/types';

/** Raised when the messages change in a way older copies of the game would not understand. */
export const NET_PROTOCOL = 1;

/** One player's state. */
export interface NetState {
  s: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Weapon (index into WEAPON_IDS). */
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

/** An enemy that moved or changed: [index, x, y, z, yaw, mode, mode time, attack step, walk, health]. */
export type NetEnemy = [number, number, number, number, number, number, number, number, number, number];

export interface NetSnapshot {
  /** The host's game time. */
  t: number;
  f: NetState[];
  e: NetEnemy[];
  /** How open each door is (only while some door is moving). */
  d?: number[];
  /** Where each lift is (only while some lift is moving). */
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
  | { k: 'hit'; what: 'enemy' | 'barrel' | 'fighter'; id: string; a: number; how: string }
  | { k: 'rocket'; x: number; y: number; z: number; vx: number; vy: number; vz: number; w?: WeaponId; p?: number }
  | { k: 'use'; x: number; y: number; z: number; yaw: number }
  | { k: 'take'; id: string }
  | { k: 'died'; by: number; how: string }
  | { k: 'exit' }
  | { k: 'noise' }
  // host → guests
  | { k: 'hurt'; a: number; by: number; how: string; kick?: number }
  | { k: 'give'; id: string }
  | { k: 'pk'; id: string; taken: boolean }
  | { k: 'addpk'; id: string; type: ThingType; x: number; y: number; z: number; amount: number; s?: string }
  | { k: 'enemy'; id: string; kind: string; x: number; y: number; z: number; yaw: number }
  | { k: 'barrel'; id: string }
  /** A map event showed a hidden object (an ambush). */
  | { k: 'show'; id: string }
  | { k: 'key'; color: KeyColor }
  | { k: 'msg'; text: string }
  /** The dialogue line on the host's screen (null: it ended). */
  | { k: 'talk'; v: DialogueView | null }
  | { k: 'revive' }
  | { k: 'finish' }
  | { k: 'over'; status: MatchStatus };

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
