// Types for tools/vite-webp.mjs (used by vite.config.ts and src/assets/webp.test.ts).
import type { Plugin } from 'vite';

/** The cache name of a PNG's WebP copy. */
export function cacheKey(png: Uint8Array): string;
/** Every PNG under `dir`, as absolute paths. */
export function listPngs(dir: string): string[];
/** Make the WebP copies `files` do not have yet (one Python call). Resolves to an error message, or '' when it worked. */
export function fillCache(files: string[], cacheDir: string, log?: (message: string) => void): Promise<string>;
/** The data URL a built-in picture goes into the app as: its WebP copy when there is one and it is smaller, else the PNG. */
export function builtinDataUrl(png: Uint8Array, cacheDir: string): { url: string; webp: boolean; size: number };
/** The Vite plugin. */
export function builtinWebp(options?: { dir?: string; cacheDir?: string }): Plugin;
