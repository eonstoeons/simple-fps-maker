/**
 * CKGEN (owner checkpoint spec Blocks 5 and 6): the checkpoint behavior choice as the generators, the editor and the
 * API show it. The stored value is CKRT's GameSettings.checkpointRespawn (one value for the whole project: absent is
 * Normal, only 'persistent' is stored). Switching it never moves, renumbers or replaces a checkpoint.
 */
import type { Project } from '../types';

export type RespawnChoice = 'normal' | 'persistent';
export const RESPAWN_CHOICES = ['normal', 'persistent'] as const;

/** The same two labels everywhere (and the owner's description of each). */
export const RESPAWN_INFO: Record<RespawnChoice, { name: string; hint: string }> = {
  normal: {
    name: 'Normal Checkpoints',
    hint: 'The usual checkpoints: after dying, the player comes back at their latest checkpoint with the world as it was when they reached it.',
  },
  persistent: {
    name: 'Persistent World Respawn',
    hint: 'Respawn at your latest checkpoint without resetting completed world progress. Defeated enemies, opened doors, collected items, and completed objectives remain preserved.',
  },
};

export const COOP_RESPAWN_NOTE = 'Co-op always keeps the world.';

export const isRespawnChoice = (v: unknown): v is RespawnChoice => v === 'normal' || v === 'persistent';

/** The project's checkpoint behavior now. */
export const respawnOf = (p: Project | null | undefined): RespawnChoice => (p?.settings.checkpointRespawn === 'persistent' ? 'persistent' : 'normal');

/** The project with the behavior set (only 'persistent' stored); the same object when it already is. undefined: unchanged. */
export function withRespawn(p: Project, r: RespawnChoice | undefined): Project {
  if (!r || respawnOf(p) === r) return p;
  const { checkpointRespawn: _old, ...rest } = p.settings;
  void _old;
  return { ...p, settings: r === 'persistent' ? { ...rest, checkpointRespawn: 'persistent' } : rest };
}
