/**
 * RECOV: which changes are risky (Version History keeps the project from before them, and checks the result before
 * it goes in), and that check. Every change goes through store.edit with a label, so the label says what it is.
 */
import { serializeProject } from '../normalize';
import { checkProjectText } from '../sfm';
import type { Project } from '../types';
import type { VersionKind } from './versions';

export interface Risk {
  kind: VersionKind;
  /** Plain words for Version History: "Before Campaign Generation". */
  reason: string;
  /** The result is checked before it goes in. */
  check: boolean;
}

/** Every pattern is anchored to the start of a label (most to the whole label), so an ordinary edit never matches by accident (see risk tests). */
const RULES: readonly [RegExp, VersionKind, string][] = [
  [/^Generate campaign/i, 'generation', 'Before Campaign Generation'],
  [/^Generate game pack/i, 'generation', 'Before Game Pack Generation'],
  [/^Regenerate/i, 'generation', 'Before Map Regeneration'],
  [/^Generate a run/i, 'generation', 'Before Run Generation'],
  [/^Generate/i, 'generation', 'Before Map Generation'],
  [/^Make an editable copy/i, 'generation', 'Before Map Generation'],
  [/^Random map$/, 'generation', 'Before Map Generation'],
  [/^Replace /, 'destructive', 'Before Replacing a Surface'],
  [/^Delete map$/, 'destructive', 'Before Deleting a Map'],
  [/^Delete floor$/, 'destructive', 'Before Deleting a Floor'],
  [/^Resize map$/, 'destructive', 'Before Resizing a Map'],
  [/^Delete episode/, 'destructive', 'Before Deleting an Episode'],
  [/^Delete campaign/, 'destructive', 'Before Deleting a Campaign'],
  [/^Delete "/, 'destructive', 'Before Deleting a Picture or Sound'],
  [/^Checkpoint behavior: /, 'destructive', 'Before Changing Checkpoint Behavior'],
  // Only the map-wide ones: placing ONE checkpoint by hand ("Place checkpoint") is an ordinary edit.
  [/^(Place checkpoints( for me)?|Renumber checkpoints by player progression|Fix checkpoint problems)$/, 'destructive', 'Before Checkpoint Changes'],
  [/^(Check and fix map|Fix map problem)/, 'destructive', 'Before Fixing a Map'],
  [/^Import \d+ part/, 'destructive', 'Before Importing'],
  [/^Copy \d+ from/, 'destructive', 'Before Importing'],
];

/** The risk of a change, by its undo label, or null for an ordinary edit. */
export function riskOf(label: string): Risk | null {
  for (const [re, kind, reason] of RULES) if (re.test(label)) return { kind, reason, check: true };
  return null;
}

/**
 * Check the result of a risky change before it goes in (spec Phase 6). Returns why it must not, or null.
 * Only what the change made worse counts: a project that already needed a repair is not blamed for it.
 */
export function checkChange(before: Project, after: Project): string | null {
  if (!after || !Array.isArray(after.levels) || !after.levels.length) return 'it would leave the project with no maps';
  const ids = new Set<string>();
  for (const l of after.levels) {
    if (ids.has(l.id)) return 'two maps would have the same id';
    ids.add(l.id);
  }
  if (!ids.has(after.settings?.startLevelId)) return 'the start map would be missing';
  if (after.id !== before.id) return 'it would change which project this is';
  let text: string;
  try {
    text = serializeProject(after);
  } catch (e) {
    return `it could not be stored (${(e as Error).message})`;
  }
  const check = checkProjectText(text);
  if (!check.ok) return check.problem ?? 'it would not load';
  if (check.project && check.project.levels.length !== after.levels.length) return 'some maps would not load';
  return null;
}
