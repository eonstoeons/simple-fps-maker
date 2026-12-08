/**
 * DENS (density spec 5): what each enemy does in a fight, read from its real numbers (runtime/enemies.ts: its attacks,
 * how it moves, whether it bursts; project/rules.ts: its speed; catalog.ts: its weight class by health). A role is a
 * reading of the existing roster, not a new kind of enemy: the generator mixes roles so a bigger fight asks for more
 * decisions, not just more of the same.
 *
 *   boss       the boss tier
 *   heavy      the heavy weight class (250 health or more): the priority target
 *   flyer      it flies: a threat from above, over gaps and heights
 *   explosive  it bursts when killed: dangerous in a pack, better killed early or from range
 *   elite      a tough one (80 to 249 health) with 150 or more: a strong target without being heavy
 *   hitscan    shoots bursts that hit at once: makes cover matter
 *   ranged     throws dodgeable missiles (fireballs, volleys): forces moving sideways
 *   charger    leaps at the player: punishes standing still
 *   fast       a quick walker (speed 3 or more) that only bites: closes distance
 *   fodder     the rest: slow, close range, pressure
 */
import { enemyDef } from '../../runtime/enemies';
import { DEFAULT_ENEMIES } from '../rules';
import type { EnemyId } from '../types';
import type { Foe } from './catalog';

export type Role = 'boss' | 'heavy' | 'flyer' | 'explosive' | 'elite' | 'hitscan' | 'ranged' | 'charger' | 'fast' | 'fodder';
export const ROLES: readonly Role[] = ['boss', 'heavy', 'flyer', 'explosive', 'elite', 'hitscan', 'ranged', 'charger', 'fast', 'fodder'];

/** A tough enemy with at least this much health is an elite. */
export const ELITE_HEALTH = 150;
/** A melee-only walker at least this quick is fast. */
export const FAST_SPEED = 3;

/** Roles that hurt from a distance. */
export const AT_RANGE: ReadonlySet<Role> = new Set<Role>(['hitscan', 'ranged', 'flyer']);
/** Roles that rush the player. */
export const RUSHERS: ReadonlySet<Role> = new Set<Role>(['charger', 'fast', 'explosive']);
/** Roles that make a priority target. */
export const ANCHORS: ReadonlySet<Role> = new Set<Role>(['heavy', 'elite', 'boss']);

const cache = new Map<string, Role>();

/** The role of an enemy of the generator's catalog. */
export function roleOf(foe: Pick<Foe, 'id' | 'tier' | 'health' | 'flies'>): Role {
  const key = `${foe.id}|${foe.tier}|${foe.health}|${foe.flies}`;
  const had = cache.get(key);
  if (had) return had;
  const def = enemyDef(foe.id as EnemyId);
  const kinds = new Set((def?.attacks ?? []).map((a) => a.kind));
  const speed = DEFAULT_ENEMIES[foe.id]?.speed ?? 2;
  const role: Role =
    foe.tier === 'boss'
      ? 'boss'
      : foe.tier === 'heavy'
        ? 'heavy'
        : foe.flies || def?.moves === 'fly'
          ? 'flyer'
          : def?.burst
            ? 'explosive'
            : foe.tier === 'tough' && foe.health >= ELITE_HEALTH
              ? 'elite'
              : kinds.has('burst')
                ? 'hitscan'
                : kinds.has('fireball') || kinds.has('volley')
                  ? 'ranged'
                  : kinds.has('leap')
                    ? 'charger'
                    : speed >= FAST_SPEED
                      ? 'fast'
                      : 'fodder';
  cache.set(key, role);
  return role;
}

/**
 * The role a fight lacks most, given the roles it already has: something that hurts from a distance first, then
 * something that rushes, then (in a big fight) a priority target; null when it has all three.
 */
export function missingRole(have: readonly Role[], big: boolean): 'range' | 'rush' | 'anchor' | null {
  if (!have.some((r) => AT_RANGE.has(r))) return 'range';
  if (!have.some((r) => RUSHERS.has(r))) return 'rush';
  if (big && !have.some((r) => ANCHORS.has(r))) return 'anchor';
  return null;
}

/** Does a role fill a need? */
export const fills = (role: Role, need: 'range' | 'rush' | 'anchor'): boolean => (need === 'range' ? AT_RANGE : need === 'rush' ? RUSHERS : ANCHORS).has(role);
