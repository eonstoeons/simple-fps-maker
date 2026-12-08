/**
 * CKGEN: the checkpoints the last "Check checkpoint order" or "Fix checkpoint problems" found a problem with (by id):
 * the map rings them, red for a problem and amber for advice (render.ts). No imports, so the map drawing can read it.
 */
export const checkpointMarks: { bad: Set<string>; warn: Set<string> } = { bad: new Set(), warn: new Set() };
