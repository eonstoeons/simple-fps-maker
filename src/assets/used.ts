/**
 * Which creature and prop pictures one map needs, so a game loads (and puts in
 * GPU texture layers) only those, never the whole library.
 */
import type { Level } from '../project/types';
import { isHordeCreature } from '../project/multiplayer';
import { CLASSIC_ENEMY_IDS, getCreature, getProp } from './library';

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
