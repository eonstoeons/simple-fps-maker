/**
 * Which creature and prop pictures one map needs, so a game loads (and puts in
 * GPU texture layers) only those, never the whole library.
 */
import type { Level } from '../project/types';
import { isHordeCreature } from '../project/multiplayer';
import { CLASSIC_ENEMY_IDS, getCreature, getProp } from './library';
import { getPackWeapon, PROJECT_WEAPON_LIST } from './weaponPacks';

export interface UsedPictures {
  /** Enemy ids (the classic nine and library creatures) whose frames are needed. */
  creatures: string[];
  /** Library prop ids. */
  props: string[];
}

/**
 * The creatures and props a map needs: everything placed on any of its floors
 * (hidden ones too, which story events can show), people to talk to who look
 * like a library creature, and, when `horde` is given (a horde match), the kinds
 * its waves can send and the Warlord if bosses come.
 */
export function usedPictures(level: Level, horde?: { enemies: readonly string[]; bossEvery: number } | null): UsedPictures {
  const creatures = new Set<string>();
  const props = new Set<string>();
  const enemy = (id: string) => {
    if (CLASSIC_ENEMY_IDS.includes(id) || getCreature(id)) creatures.add(id);
  };
  for (const f of level.floors)
    for (const t of f.things) {
      if (t.type.startsWith('enemy_')) enemy(t.type.slice(6));
      else if (t.type === 'npc' && typeof t.props.art === 'string' && t.props.art.startsWith('creature:')) {
        const c = getCreature(t.props.art.slice(9));
        if (c?.group === 'people') creatures.add(c.id);
      } else if (t.type === 'decoration' && typeof t.props.art === 'string' && getProp(t.props.art)) props.add(t.props.art);
    }
  if (horde) {
    for (const id of horde.enemies) if (CLASSIC_ENEMY_IDS.includes(id) || isHordeCreature(id)) creatures.add(id);
    if (horde.bossEvery > 0) creatures.add('boss');
  }
  return { creatures: [...creatures].sort(), props: [...props].sort() };
}

/**
 * The weapon library's weapons a game can give, so only their pictures are loaded: every one named in
 * `data` (a map: placed pickups weapon_<id>, story steps that give one…), those started with
 * (Game settings → Weapons) and `also` (carried in from the last map).
 */
export function usedPackWeapons(data: unknown, weapons: Partial<Record<string, { start?: boolean }>> = {}, also: Iterable<string> = []): string[] {
  const out = new Set<string>();
  const name = (s: string) => {
    const id = s.startsWith('weapon_') ? s.slice(7) : s.startsWith('hand_') ? s.slice(5) : s;
    if (getPackWeapon(id)) out.add(id);
  };
  const walk = (v: unknown): void => {
    if (typeof v === 'string') name(v);
    else if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x);
  };
  walk(data);
  for (const [id, w] of Object.entries(weapons)) if (w?.start && getPackWeapon(id)) out.add(id);
  // Weapon Studio weapons the game starts with (their design says so, not Game settings).
  for (const p of PROJECT_WEAPON_LIST) if (p.studio?.start) out.add(p.id);
  for (const id of also) if (getPackWeapon(id)) out.add(id);
  return [...out].sort();
}
