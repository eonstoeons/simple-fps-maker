/**
 * Exported games.
 *
 * An exported game is this app itself (the same single HTML file) with the
 * project package inside it, in a <script id="sfm-game"> tag. When that tag
 * is there, the app starts as the game (src/player/PlayerApp.tsx) instead of
 * the editor. So a game always plays exactly like the playtest, works
 * offline, and can be opened again as a project.
 *
 * Windows, macOS and Linux wrap that HTML (src/export/desktop); Android gets
 * a signed APK (src/export/apk) or an Android Studio project (src/export/android.ts)
 * with it inside.
 */
import { ProjectError } from '../project/normalize';
import { buildPackage, readPackage, type ImportedPackage } from '../project/package';
import type { Project } from '../project/types';
import { leaveOutPictures, unusedPictures } from './builtins';
import { extractGameHtml } from './desktop';

export const GAME_TAG_ID = 'sfm-game';

let selfHtml: string | null = null;

/**
 * Remember this page's own HTML before anything changes it. Call once at
 * start-up, before React renders. In the single-file app the whole program is
 * inside the page, so this copy is a complete app.
 */
export function captureAppHtml(): void {
  if (selfHtml !== null || typeof document === 'undefined') return;
  const root = document.documentElement.cloneNode(true) as HTMLElement;
  root.querySelector(`#${GAME_TAG_ID}`)?.remove();
  const app = root.querySelector('#root');
  if (app) app.innerHTML = '';
  selfHtml = `<!doctype html>\n${root.outerHTML}`;
}

let served: Promise<string> | null = null;

/**
 * The app as one self-contained HTML text. In the single-file app that is the
 * captured page; when it is served as separate files (a local server), the
 * script and stylesheet are fetched and put inside, once: the size estimate and
 * every export share that copy.
 */
export function appHtml(): Promise<string> {
  served ??= servedAppHtml().catch((e: unknown) => {
    served = null; // try again next time
    throw e;
  });
  return served;
}

async function servedAppHtml(): Promise<string> {
  if (selfHtml === null) captureAppHtml();
  let html = selfHtml ?? '';
  const external = /<script type="module"[^>]*\ssrc="([^"]+)"[^>]*><\/script>/.exec(html);
  if (!external) return html;
  if (!/^https?:$/.test(location.protocol))
    throw new Error('This copy of Simple FPS Maker - Retro cannot export games. Use the single-file version (Simple FPS Maker - Retro.html).');
  const text = async (url: string) => {
    // Not through the browser's cache: Chrome can fail to store a script this big (net::ERR_CACHE_WRITE_FAILURE).
    const r = await fetch(new URL(url, location.href), { cache: 'no-store' });
    if (!r.ok) throw new Error(`Could not read ${url} (${r.status}).`);
    return r.text();
  };
  const js = await text(external[1]);
  if (/^\s*import\s/m.test(js.slice(0, 2000)) && /from\s+["']\/(src|@)/.test(js))
    throw new Error('Exporting needs the built app (npm run build), not the development server.');
  html = html.replace(external[0], () => `<script type="module">${js.replace(/<\/script/gi, '<\\/script')}</script>`);
  const links = [...html.matchAll(/<link rel="stylesheet"[^>]*\shref="([^"]+)"[^>]*>/g)];
  for (const m of links) {
    const css = await text(m[1]);
    html = html.replace(m[0], () => `<style>${css.replace(/<\/style/gi, '<\\/style')}</style>`);
  }
  html = html.replace(/<link rel="modulepreload"[^>]*>/g, () => '');
  return html;
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) s += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(s);
}

export function fromBase64(text: string): Uint8Array {
  const bin = atob(text.replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface GameHtmlOptions {
  title: string;
  /** What the game plays: "maps", "episode:<id>", "campaign:<id>" or "map:<id>". */
  play: string;
  description?: string;
  /** PNG for the browser tab / home screen icon. */
  iconPng?: Uint8Array | null;
  /** The project in the package: the built-in pictures its game never shows are left out (src/export/builtins.ts). */
  project?: Project;
}

/** The app's page for this project's game: without the built-in pictures the game never shows. */
export async function gameAppHtml(project: Project): Promise<string> {
  return leaveOutPictures(await appHtml(), unusedPictures(project)).html;
}

/** The finished game: one HTML file. */
export async function buildGameHtml(pkg: Uint8Array, opts: GameHtmlOptions): Promise<Uint8Array> {
  let html = opts.project ? await gameAppHtml(opts.project) : await appHtml();
  const title = escapeHtml(opts.title || 'Game');
  html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${title}</title>`);
  if (opts.description)
    html = html.replace('</title>', () => `</title>\n    <meta name="description" content="${escapeHtml(opts.description!.slice(0, 300))}" />`);
  if (opts.iconPng?.length) html = html.replace(/<link rel="icon"[^>]*>/, () => `<link rel="icon" href="data:image/png;base64,${toBase64(opts.iconPng!)}" />`);
  // The page was written out again by the browser (outerHTML), which drops the " /" of a tag like <meta ... />.
  html = html.replace(
    /<meta name="color-scheme" content="dark"\s*\/?>/,
    (m) => `${m}\n    <meta name="mobile-web-app-capable" content="yes" />\n    <meta name="apple-mobile-web-app-capable" content="yes" />`,
  );
  const tag = `<script type="application/x-sfm-game" id="${GAME_TAG_ID}" data-play="${escapeHtml(opts.play)}">${toBase64(pkg)}</script>`;
  // The game data goes before the app's own script, so it is there when the app starts.
  const at = html.search(/<script type="module"/);
  html = at >= 0 ? `${html.slice(0, at)}${tag}\n${html.slice(at)}` : html.replace('</body>', () => `${tag}\n</body>`);
  return new TextEncoder().encode(html);
}

/** Is this page an exported game? Its package and what it plays. */
export function embeddedGame(): { pkg: Uint8Array; play: string } | null {
  const el = typeof document !== 'undefined' ? document.getElementById(GAME_TAG_ID) : null;
  if (!el?.textContent) return null;
  return { pkg: fromBase64(el.textContent), play: el.getAttribute('data-play') ?? 'maps' };
}

/** The project package inside an exported game file (.html, .exe, .sh, the Mac .zip or an Android .apk/.zip), or null. */
export async function packageFromExport(bytes: Uint8Array): Promise<Uint8Array | null> {
  const html = await extractGameHtml(bytes);
  if (!html) return null;
  const text = new TextDecoder().decode(html);
  const m = new RegExp(`<script[^>]*id="${GAME_TAG_ID}"[^>]*>([^<]*)</script>`).exec(text);
  if (!m) return null;
  try {
    return fromBase64(m[1]);
  } catch {
    return null;
  }
}

/** Read a project from a package, a project.json, or an exported game. */
export async function readAnyProject(bytes: Uint8Array): Promise<ImportedPackage> {
  const looksZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  const looksJson = bytes[0] === 0x7b || (bytes[0] === 0xef && bytes[3] === 0x7b);
  if (!looksJson) {
    const inner = await packageFromExport(bytes);
    if (inner) return readPackage(inner);
    if (!looksZip) throw new ProjectError('This file is not a Simple FPS Maker - Retro project or a game made with it.');
  }
  return readPackage(bytes);
}

export { buildPackage };
