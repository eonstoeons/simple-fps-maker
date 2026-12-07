/**
 * What an exported game holds in place of a built-in picture it never shows
 * (src/export/builtins.ts leaves those out, so the game file stays small): a
 * see-through 1 × 1 picture. The lists of built-in pictures stay whole, so
 * nothing else changes; the game's loaders treat it as "not here".
 */
export const LEFT_OUT_URL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Was this built-in picture left out of this exported game? */
export const isLeftOut = (url: string): boolean => url === LEFT_OUT_URL;
