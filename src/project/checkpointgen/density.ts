/**
 * CKGEN: how many checkpoints a map gets (owner spec 5.6). Off, Few, Normal (the default) or Many; the number is
 * picked inside the size's range by the map's expected play time along the main way, never more than the map can
 * hold safely (fewer, with the reason, when there are not enough safe spots).
 */
import type { SizeId } from '../generator/rules';
import type { Level } from '../types';

export type CheckpointDensity = 'off' | 'few' | 'normal' | 'many';
export const CHECKPOINT_DENSITIES: readonly CheckpointDensity[] = ['off', 'few', 'normal', 'many'];
export const DEFAULT_DENSITY: CheckpointDensity = 'normal';

export const DENSITY_INFO: Record<CheckpointDensity, { name: string; hint: string }> = {
  off: { name: 'Off', hint: 'No checkpoints: dying starts the map again.' },
  few: { name: 'Few', hint: 'A checkpoint now and then, after the biggest steps.' },
  normal: { name: 'Normal', hint: 'Checkpoints after keys, locked doors and fights, and one before the boss.' },
  many: { name: 'Many', hint: 'Checkpoints often, so there is less to play again after dying.' },
};

export function isDensity(x: unknown): x is CheckpointDensity {
  return typeof x === 'string' && (CHECKPOINT_DENSITIES as readonly string[]).includes(x);
}

/** The range of checkpoints per size (Normal: the owner's table). */
export const TARGETS: Record<Exclude<CheckpointDensity, 'off'>, Record<SizeId, readonly [number, number]>> = {
  few: { small: [1, 1], medium: [1, 2], large: [2, 3], huge: [3, 4] },
  normal: { small: [1, 1], medium: [2, 3], large: [3, 5], huge: [5, 7] },
  many: { small: [2, 2], medium: [3, 5], large: [5, 7], huge: [8, 10] },
};

/** Seconds of expected play per checkpoint, which picks the number inside the range. */
export const SPACING: Record<Exclude<CheckpointDensity, 'off'>, number> = { few: 150, normal: 70, many: 40 };

/** How many checkpoints to aim for. */
export function targetCount(density: CheckpointDensity, size: SizeId, seconds: number): number {
  if (density === 'off') return 0;
  const [lo, hi] = TARGETS[density][size];
  return Math.max(lo, Math.min(hi, Math.round(seconds / SPACING[density])));
}

/** The most a density allows on a size (the check's limit). */
export function maxCount(density: CheckpointDensity, size: SizeId): number {
  return density === 'off' ? 0 : TARGETS[density][size][1];
}

/** A hand-made map's size, by its largest floor (the generator's sizes are 46, 64, 90 and 120 cells across). */
export function sizeOfMap(level: Level): SizeId {
  const d = Math.max(1, ...level.floors.map((f) => Math.max(f.width, f.height)));
  return d <= 52 ? 'small' : d <= 76 ? 'medium' : d <= 104 ? 'large' : 'huge';
}
