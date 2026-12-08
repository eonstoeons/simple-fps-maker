/**
 * QA2-9: which look a map's checkpoints have in the game, so they read as part of the place (owner checkpoint spec 5.7
 * and 11.6): a sandbag post with a field lamp on a military map, a banner stone on a fantasy one, a beacon pylon on a
 * sci-fi one, a lantern post on a horror one, a cairn with a torch out in the wild, and a plain numbered post otherwise.
 * A map made by the Pure Boomer Shooter generator says its theme; any other map is judged by its textures (the built-in
 * textures' theme packs, counted over every wall, floor and ceiling). The editor's marker never changes.
 */
import { getTexture } from '../assets/builtin';
import type { Level } from '../project/types';

export type CheckpointStyle = 'military' | 'fantasy' | 'scifi' | 'horror' | 'wild' | 'default';

export const CHECKPOINT_STYLES: readonly CheckpointStyle[] = ['military', 'fantasy', 'scifi', 'horror', 'wild', 'default'];

/** The generator's theme ids (src/project/generator/themes.ts) and the look each one's checkpoints have. */
const BY_THEME: Record<string, CheckpointStyle> = {
  military: 'military',
  postapoc: 'military',
  industrial: 'military',
  western: 'wild',
  wilderness: 'wild',
  prehistoric: 'wild',
  fantasy: 'fantasy',
  ancient: 'fantasy',
  scifi: 'scifi',
  hell: 'horror',
  horror: 'horror',
  zombie: 'horror',
  urban: 'default',
};

/** The built-in textures' theme packs and the look each one points to (urban and classic: the plain post). */
const BY_PACK: Record<string, CheckpointStyle> = {
  military: 'military',
  postapoc: 'military',
  industrial: 'military',
  fantasy: 'fantasy',
  medieval: 'fantasy',
  ancient: 'fantasy',
  scifi: 'scifi',
  horror: 'horror',
  nature: 'wild',
  hunting: 'wild',
  prehistoric: 'wild',
  urban: 'default',
  classic: 'default',
};

/** The look for a generator theme id ('' or unknown: none). */
export function styleOfTheme(theme: string | undefined): CheckpointStyle | null {
  return (theme && BY_THEME[theme]) || null;
}

/**
 * The look of `level`'s checkpoints. Textures: each cell's wall (wall cells) or floor and ceiling (floor cells) gives
 * its packs one vote between them; the look with most votes wins if it has at least a third of them, else the plain post.
 */
export function checkpointStyleOf(level: Level): CheckpointStyle {
  const themed = styleOfTheme(level.generated?.world?.theme);
  if (themed) return themed;
  const votes = new Map<CheckpointStyle, number>();
  let total = 0;
  const vote = (id: string | undefined) => {
    const packs = (id && getTexture(id)?.packs) || [];
    const styles = packs.map((p) => BY_PACK[p]).filter((s): s is CheckpointStyle => !!s);
    if (!styles.length) return;
    total++;
    for (const s of styles) votes.set(s, (votes.get(s) ?? 0) + 1 / styles.length);
  };
  for (const f of level.floors)
    for (const c of f.cells) {
      if (c.kind === 'wall') vote(c.wall);
      else if (c.kind === 'floor') {
        vote(c.floor);
        vote(c.ceiling);
      }
    }
  let best: CheckpointStyle = 'default';
  let most = 0;
  // (In CHECKPOINT_STYLES order, so a tie always goes the same way.)
  for (const s of CHECKPOINT_STYLES) {
    const n = votes.get(s) ?? 0;
    if (n > most + 1e-9) {
      best = s;
      most = n;
    }
  }
  return total > 0 && most >= total / 3 ? best : 'default';
}
