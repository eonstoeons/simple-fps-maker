/**
 * Checks each export format's file before its job is marked completed (owner export spec, Phase 8). Each returns what
 * it checked (in words) and throws an Error saying what is wrong. What cannot be checked in a browser (starting a
 * Windows program, a Mac app or an Android app) is said in `notes`, never claimed.
 */
import { readPackage } from '../../project/package';
import { crc32, readZip, verifyZip } from '../../project/zip';
import { verifyApk } from '../apk/apksign';
import { readLinuxPayload } from '../desktop/linux';
import { readWindowsPayload } from '../desktop/windows';
import { GAME_TAG_ID, fromBase64 } from '../game';

export interface Checked {
  checks: string[];
  notes: string[];
}

const fail = (why: string): never => {
  throw new Error(`The file did not pass its check: ${why}`);
};

const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && crc32(a) === crc32(b);

/** What a game file should hold. */
export interface GameExpect {
  /** The maps the game plays (counted in its package). */
  maps: number;
  /** Own pictures and sounds with files the game keeps. */
  files: number;
}

/** Where `needle` first is in `hay` from `from` (-1: nowhere). Works on bytes, so a 40 MB page is never made into text. */
export function findBytes(hay: Uint8Array, needle: string, from = 0): number {
  const n = new TextEncoder().encode(needle);
  for (let i = hay.indexOf(n[0], from); i >= 0 && i <= hay.length - n.length; i = hay.indexOf(n[0], i + 1)) {
    let k = 1;
    while (k < n.length && hay[i + k] === n[k]) k++;
    if (k === n.length) return i;
  }
  return -1;
}

/** The web page: an HTML file with the app and the game's project inside, which reads back complete. */
export async function checkGameHtml(html: Uint8Array, want: GameExpect): Promise<Checked> {
  if (!html.length) fail('it is empty.');
  const head = new TextDecoder().decode(html.subarray(0, 64)).toLowerCase();
  if (!head.includes('<!doctype html')) fail('it is not a web page.');
  if (findBytes(html, '<script type="module"') < 0) fail('the game program is missing from it.');
  const tag = findBytes(html, `id="${GAME_TAG_ID}"`);
  const open = tag < 0 ? -1 : html.indexOf(0x3e, tag); // ">"
  const close = open < 0 ? -1 : findBytes(html, '</script>', open);
  if (close < 0) fail('the game data is missing from it.');
  let pkg;
  try {
    pkg = await readPackage(fromBase64(new TextDecoder().decode(html.subarray(open + 1, close))));
  } catch (e) {
    return fail(`the game data inside cannot be read (${(e as Error).message}).`);
  }
  if (pkg.project.levels.length !== want.maps) fail(`it holds ${pkg.project.levels.length} maps, not ${want.maps}.`);
  if (pkg.missing?.length) fail(`the files for ${pkg.missing.map((n) => `"${n}"`).join(', ')} are missing from it.`);
  if (pkg.files.size !== want.files) fail(`it holds ${pkg.files.size} of your own picture and sound files, not ${want.files}.`);
  return {
    checks: [
      `A web page of ${(html.length / 1048576).toFixed(1)} MB with the game program in it.`,
      `The game inside reads back: ${want.maps} map${want.maps === 1 ? '' : 's'}, ${want.files} of your own picture and sound file${want.files === 1 ? '' : 's'}.`,
    ],
    notes: ['It is not opened on every export; the automated tests open exported web pages offline.'],
  };
}

/** The Windows program: the launcher with exactly this game and its settings after it. */
export function checkWindows(exe: Uint8Array, html: Uint8Array): Checked {
  if (exe[0] !== 0x4d || exe[1] !== 0x5a) fail('it is not a Windows program.');
  const payload = readWindowsPayload(exe);
  if (!payload) fail('the game is not inside the program.');
  if (!same(payload!.html, html)) fail('the game inside the program is not the one made.');
  if (typeof payload!.config.title !== 'string') fail('its settings are missing.');
  return {
    checks: ['A Windows program with the game inside, byte for byte, and its settings.'],
    notes: ['Not started here: a browser cannot run Windows programs. It is not signed, so Windows may warn the first time (More info → Run anyway).'],
  };
}

/** The macOS app zip: a complete .app bundle (Info.plist, a runnable launcher, the game), the READ ME and the DMG script. */
export async function checkMac(zip: Uint8Array, html: Uint8Array): Promise<Checked> {
  let list;
  try {
    list = await verifyZip(zip);
  } catch (e) {
    return fail(`the zip is damaged (${(e as Error).message}).`);
  }
  const names = list.map((e) => e.name);
  const app = names.find((n) => /^[^/]+\.app\/Contents\/Info\.plist$/.test(n))?.split('/')[0];
  if (!app) fail('there is no app in it.');
  const exec = list.find((e) => e.name.startsWith(`${app}/Contents/MacOS/`) && !e.name.endsWith('/'));
  if (!exec) fail('the app has no program in it.');
  if (exec!.mode === null || (exec!.mode & 0o111) === 0) fail('the app’s program is not marked as runnable.');
  const game = `${app}/Contents/Resources/game.html`;
  if (!names.includes(game)) fail('the game is not inside the app.');
  const files = await readZip(zip);
  if (!same(files.get(game)!, html)) fail('the game inside the app is not the one made.');
  for (const n of ['READ ME FIRST.txt', 'Make DMG.command']) if (!names.includes(n)) fail(`"${n}" is missing.`);
  return {
    checks: ['A readable zip with a complete Mac app (its settings, a runnable launcher and the game, byte for byte), the READ ME and the DMG script.'],
    notes: ['Not started here: it needs a Mac. It is not signed by Apple, so macOS asks before the first launch (the READ ME says how).'],
  };
}

/** The Linux script: a shell script with exactly this game after it. */
export function checkLinux(sh: Uint8Array, html: Uint8Array): Checked {
  const out = readLinuxPayload(sh);
  if (!out) fail('it is not a game script.');
  if (!same(out!, html)) fail('the game inside the script is not the one made.');
  return {
    checks: ['A shell script with the game inside, byte for byte, and its checksum line.'],
    notes: ['Not started here: a browser cannot run Linux programs. Players may need to mark it as runnable first.'],
  };
}

/** The Android app: a correctly signed APK with exactly this game in it. */
export async function checkApk(apk: Uint8Array, html: Uint8Array): Promise<Checked> {
  let sig;
  try {
    sig = await verifyApk(apk);
  } catch (e) {
    return fail(`it is not a signed Android app (${(e as Error).message}).`);
  }
  if (!sig.ok) fail('its signature does not check out.');
  const files = await readZip(apk);
  const game = files.get('assets/game.html');
  if (!game || !same(game, html)) fail('the game inside the app is not the one made.');
  return {
    checks: ['A signed Android app whose signature checks out, with the game inside, byte for byte.'],
    notes: ['Not installed here: that needs an Android phone or tablet.'],
  };
}

/** The Android Studio project zip: readable, with the game and the build files. */
export async function checkStudio(zip: Uint8Array, html: Uint8Array): Promise<Checked> {
  try {
    await verifyZip(zip);
  } catch (e) {
    return fail(`the zip is damaged (${(e as Error).message}).`);
  }
  const files = await readZip(zip);
  const names = [...files.keys()];
  const game = names.find((n) => n.endsWith('/app/src/main/assets/game.html'));
  if (!game || !same(files.get(game)!, html)) fail('the game is not inside the project.');
  if (!names.some((n) => n.endsWith('/app/build.gradle') || n.endsWith('/app/build.gradle.kts'))) fail('its build files are missing.');
  return {
    checks: ['A readable zip with the Android Studio project and the game inside, byte for byte.'],
    notes: ['Not built here: build it in Android Studio.'],
  };
}

/** A ZIP package: readable, every entry intact, exactly the files planned (no extra or temporary ones), in one folder. */
export async function checkPackage(zip: Uint8Array, want: { name: string; bytes: number }[]): Promise<Checked> {
  let list;
  try {
    list = await verifyZip(zip);
  } catch (e) {
    return fail(`the zip is damaged (${(e as Error).message}).`);
  }
  const files = list.filter((e) => !e.name.endsWith('/'));
  const got = new Map(files.map((e) => [e.name, e.size]));
  for (const w of want) {
    if (!got.has(w.name)) fail(`"${w.name}" is missing from it.`);
    else if (got.get(w.name) !== w.bytes) fail(`"${w.name}" is not the right size in it.`);
  }
  const planned = new Set(want.map((w) => w.name));
  const extra = files.filter((e) => !planned.has(e.name));
  if (extra.length) fail(`it holds files that were not planned (${extra.map((e) => e.name).join(', ')}).`);
  const roots = new Set(files.map((e) => e.name.split('/')[0]));
  if (roots.size !== 1) fail('its files are not in one folder.');
  return {
    checks: [`A readable zip: ${files.length} files in one folder, each intact (checksums), exactly the files planned and nothing else.`],
    notes: [],
  };
}
