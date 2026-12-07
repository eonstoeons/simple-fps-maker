// Types for tools/vite-webp.mjs (used by vite.config.ts and src/assets/webp.test.ts).
import type { Plugin } from 'vite';

/** Pictures whose colours are rounded before packing, by folder under src/assets/builtin: [folder, bits]. */
export const ROUND: [string, number][];
/** The cache name of a PNG's WebP copy (with its colours rounded to `bits`, when not 0). */
export function cacheKey(png: Uint8Array, bits?: number): string;
/** The rounding bits for a picture at `rel` (its path under src/assets/builtin), by `rules`. */
export function roundBits(rel: string, rules?: [string, number][]): number;
/** Every PNG under `dir`, as absolute paths. */
export function listPngs(dir: string): string[];
/** Make the WebP copies `files` do not have yet (one Python call). Resolves to an error message, or '' when it worked. */
export function fillCache(files: string[], cacheDir: string, log?: (message: string) => void, bitsOf?: (file: string) => number): Promise<string>;
/** The data URL a built-in picture goes into the app as: its WebP copy (colours rounded to `bits`) when there is one and it is smaller, else the PNG. */
export function builtinDataUrl(png: Uint8Array, cacheDir: string, bits?: number): { url: string; webp: boolean; size: number };
/** The Vite plugin. */
export function builtinWebp(options?: { dir?: string; cacheDir?: string; round?: [string, number][] }): Plugin;
