/**
 * "Android app (.apk)" export: a signed, ready-to-install APK of the game,
 * made in the browser with nothing installed on the computer.
 *
 * It starts from the shell (shell.apk next to this file, built once on
 * GitHub's machines from android-shell/: a full-screen WebView that serves
 * assets/game.html) and:
 *
 * 1. patches the binary AndroidManifest.xml: app id, name, version and screen
 *    direction (SHELL_PLACEHOLDERS lists what the shell holds);
 * 2. swaps the launcher icon pictures for the game's icon;
 * 3. puts the game's page in place of the shell's assets/game.html;
 * 4. drops any old signature (META-INF), writes the ZIP aligned the way
 *    Android wants (apkzip.ts) and signs it with the project's key (apksign.ts).
 */

import type { Orientation } from '../../project/exporting';
import { packageIdProblem } from '../../project/exporting';
import { drawDefaultIcon } from '../desktop/icon';
import { encodePng, pngSize } from '../desktop/png';
import { ANDROID_NS, ATTR, Axml } from './axml';
import { deflatedRecord, entryData, readZipRecords, storedRecord, writeApkZip, type ZipRecord } from './apkzip';
import { signApk, verifyApk, type SigningKey } from './apksign';

/** What the shell's manifest holds before an export patches it (android-shell/app/build.gradle and AndroidManifest.xml). */
export const SHELL_PLACEHOLDERS = {
  packageId: 'org.simplefpsmaker.placeholder',
  versionCode: 1234567890,
  versionName: 'SFM_VERSION_NAME_PLACEHOLDER',
  label: 'SFM_APP_LABEL_PLACEHOLDER',
  /** sensorLandscape */
  screenOrientation: 6,
} as const;

/** The class the shell's launcher opens. */
export const SHELL_ACTIVITY = 'org.simplefpsmaker.shell.MainActivity';

/** android:screenOrientation values (enum in the Android framework). */
export const ORIENTATIONS: Record<Orientation, { value: number; name: string }> = {
  landscape: { value: 6, name: 'sensorLandscape' },
  portrait: { value: 7, name: 'sensorPortrait' },
  any: { value: 10, name: 'fullSensor' },
};

/**
 * The shell's icon pictures, told apart by size: launcher icons are 48 dp
 * (the whole icon), adaptive icon layers 108 dp (the icon in the middle 72 dp,
 * on black; the phone cuts the shape). mdpi, hdpi, xhdpi, xxhdpi, xxxhdpi.
 */
export const ICON_SIZES = {
  full: [48, 72, 96, 144, 192],
  foreground: [108, 162, 216, 324, 432],
} as const;

export type IconKind = keyof typeof ICON_SIZES;

/** Draws the game icon as a PNG of `size` × `size`: the whole picture ('full'), or in the middle two thirds ('foreground'). */
export type IconMaker = (size: number, kind: IconKind) => Promise<Uint8Array>;

export interface ApkOptions {
  title: string;
  packageId: string;
  /** Shown to players, e.g. "1.0". */
  versionName: string;
  /** A whole number that goes up with every update. */
  versionCode: number;
  orientation: Orientation;
  key: SigningKey;
  /** The game's icon; the standard icon when left out. */
  icon?: IconMaker;
}

/** The standard icon (src/export/desktop/icon.ts) for an APK. */
export const defaultApkIcon: IconMaker = async (size, kind) => {
  if (kind === 'full') return encodePng(drawDefaultIcon(size), size, size);
  const inner = Math.round((size * 2) / 3);
  const icon = drawDefaultIcon(inner);
  const out = new Uint8Array(size * size * 4);
  const at = Math.floor((size - inner) / 2);
  for (let y = 0; y < inner; y++) out.set(icon.subarray(y * inner * 4, (y + 1) * inner * 4), ((y + at) * size + at) * 4);
  return encodePng(out, size, size);
};

/** META-INF files that belong to an old signature. */
const isSignatureFile = (name: string) => /^META-INF\/([^/]+\.(SF|RSA|DSA|EC)|MANIFEST\.MF|SIG-[^/]*)$/i.test(name);
const isGamePage = (name: string) => /^assets\/game\.html$/.test(name);

/** The app name as it goes in the manifest: one line, not empty. */
export function appLabel(title: string): string {
  return (
    title
      .replace(/[\u0000-\u001f\u007f]+/g, ' ')
      .trim()
      .slice(0, 80) || 'Game'
  );
}

/** Patch the shell's binary manifest for this game. */
export function patchManifest(manifest: Uint8Array, o: Pick<ApkOptions, 'title' | 'packageId' | 'versionName' | 'versionCode' | 'orientation'>): Uint8Array {
  const x = Axml.parse(manifest);
  const orientation = ORIENTATIONS[o.orientation] ?? ORIENTATIONS.landscape;
  x.setString('manifest', { name: 'package' }, o.packageId);
  x.setInt('manifest', { ns: ANDROID_NS, name: 'versionCode', resId: ATTR.versionCode }, Math.round(o.versionCode));
  x.setString('manifest', { ns: ANDROID_NS, name: 'versionName', resId: ATTR.versionName }, o.versionName.trim() || '1.0');
  x.setString('application', { ns: ANDROID_NS, name: 'label', resId: ATTR.label }, appLabel(o.title));
  x.setInt('activity', { ns: ANDROID_NS, name: 'screenOrientation', resId: ATTR.screenOrientation }, orientation.value, orientation.name);
  return x.toBytes();
}

/** Build the game's signed APK from the shell and the game page. */
export async function buildApk(shell: Uint8Array, gameHtml: Uint8Array, o: ApkOptions): Promise<Uint8Array> {
  const problem = packageIdProblem(o.packageId);
  if (problem) throw new Error(problem);
  if (!Number.isInteger(o.versionCode) || o.versionCode < 1 || o.versionCode > 2100000000)
    throw new Error('The version number must be a whole number from 1 to 2100000000.');
  if (!gameHtml.length) throw new Error('The game is empty.');
  const icon = o.icon ?? defaultApkIcon;

  const out: ZipRecord[] = [];
  let manifest = false;
  let page = false;
  for (const r of readZipRecords(shell)) {
    if (isSignatureFile(r.name)) continue;
    if (r.name === 'AndroidManifest.xml') {
      out.push(await deflatedRecord(r.name, patchManifest(await entryData(r), o)));
      manifest = true;
    } else if (isGamePage(r.name)) {
      out.push(await deflatedRecord(r.name, gameHtml));
      page = true;
    } else if (r.name === 'resources.arsc') {
      out.push(r.method === 0 ? r : storedRecord(r.name, await entryData(r)));
    } else if (/^res\/.+\.png$/i.test(r.name)) {
      const data = await entryData(r);
      const size = pngSize(data);
      const kind =
        size && size.width === size.height
          ? (Object.keys(ICON_SIZES) as IconKind[]).find((k) => (ICON_SIZES[k] as readonly number[]).includes(size.width))
          : undefined;
      out.push(kind && size ? storedRecord(r.name, await icon(size.width, kind)) : r);
    } else out.push(r);
  }
  if (!manifest || !page) throw new Error('The Android app template inside Simple FPS Maker - Retro is damaged.');

  const signed = await signApk(writeApkZip(out).bytes, o.key);
  // Check our own work before handing it over.
  if (!(await verifyApk(signed)).ok) throw new Error('The app could not be signed correctly.');
  return signed;
}
