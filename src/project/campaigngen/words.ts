/** Plain words for the campaign window and the sample outlines. */
import type { CharStatus, Character } from './types';

export const STATUS_WORDS: Record<CharStatus, string> = {
  alive: 'alive',
  dead: 'dies',
  missing: 'goes missing',
  captured: 'is captured',
  transformed: 'is changed by the threat',
  rescued: 'is rescued',
  betrayed: 'turns against the others',
  changed: 'changes sides',
  unknown: 'fate unknown',
  infected: 'is infected',
};

/** "Met in mission 2; dies in mission 7." */
export function fateOf(c: Character, words: Record<string, string> = STATUS_WORDS): string {
  const steps = c.timeline.filter((t) => t.mission >= 0).map((t) => `${words[t.status] ?? t.status} in mission ${t.mission + 1}`);
  return [`Met in mission ${c.first + 1}`, ...steps].join('; ') + '.';
}
