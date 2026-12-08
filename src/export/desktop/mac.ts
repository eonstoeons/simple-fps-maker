/**
 * macOS export: a ZIP holding "<Title>.app" (a standard app bundle whose program
 * is a small shell script), "Make DMG.command" and "READ ME FIRST.txt".
 *
 * The app is not signed or notarized: that needs an Apple Developer account and
 * a Mac. READ ME FIRST.txt says so and explains how to open it anyway.
 */

import { createZip, type ZipEntry } from '../../project/zip';
import { concatBytes, utf8 } from './bytes';
import { cleanOptions, defaultIconPng, safeFileName, shellQuote, xmlEscape, type CleanOptions, type DesktopOptions } from './common';
import { pngSize } from './png';
import { commentText, fillTemplate, TEMPLATES } from './scripts';

/** ICNS entry types that hold PNG data, by pixel size. */
const ICNS_PNG_TYPES: Record<number, string> = { 16: 'icp4', 32: 'icp5', 64: 'icp6', 128: 'ic07', 256: 'ic08', 512: 'ic09', 1024: 'ic10' };

/**
 * An .icns file. With a square PNG of a size ICNS supports (16 to 1024, powers of
 * two) the caller's picture is used; otherwise the default icon at 128, 256 and 512.
 */
export async function buildIcns(iconPng?: Uint8Array): Promise<Uint8Array> {
  const images: [string, Uint8Array][] = [];
  const size = iconPng ? pngSize(iconPng) : null;
  const type = size && size.width === size.height ? ICNS_PNG_TYPES[size.width] : undefined;
  if (iconPng && type) images.push([type, iconPng]);
  else for (const s of [128, 256, 512]) images.push([ICNS_PNG_TYPES[s], await defaultIconPng(s)]);

  const parts: Uint8Array[] = [];
  for (const [t, data] of images) {
    const head = new Uint8Array(8);
    for (let i = 0; i < 4; i++) head[i] = t.charCodeAt(i);
    new DataView(head.buffer).setUint32(4, 8 + data.length); // big-endian, includes the 8-byte header
    parts.push(head, data);
  }
  const body = concatBytes(parts);
  const head = new Uint8Array(8);
  head.set(utf8('icns'));
  new DataView(head.buffer).setUint32(4, 8 + body.length);
  return concatBytes([head, body]);
}

/** The program name inside Contents/MacOS: plain ASCII, no spaces. */
export function macExecutableName(title: string): string {
  const name = title
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return name || 'launcher';
}

/** Version for CFBundleVersion and CFBundleShortVersionString: numbers and dots only. */
function bundleVersion(version: string): string {
  const v = (version.match(/\d+(\.\d+){0,2}/) ?? [''])[0];
  return v || '1.0';
}

export function infoPlist(o: CleanOptions, exec: string): string {
  const version = bundleVersion(o.version);
  const bundleId = `com.simplefpsmaker.game.${o.gameId.replace(/[^A-Za-z0-9.-]/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'game'}`;
  const entries: [string, string][] = [
    ['CFBundleDevelopmentRegion', 'en'],
    ['CFBundleDisplayName', o.title],
    ['CFBundleExecutable', exec],
    ['CFBundleIconFile', 'AppIcon'],
    ['CFBundleIdentifier', bundleId],
    ['CFBundleInfoDictionaryVersion', '6.0'],
    ['CFBundleName', o.title],
    ['CFBundlePackageType', 'APPL'],
    ['CFBundleShortVersionString', version],
    ['CFBundleVersion', version],
    ['LSApplicationCategoryType', 'public.app-category.action-games'],
    ['LSMinimumSystemVersion', '10.13'],
  ];
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    ...entries.map(([k, v]) => `\t<key>${k}</key>\n\t<string>${xmlEscape(v)}</string>`),
    '\t<key>NSHighResolutionCapable</key>',
    '\t<true/>',
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

/** Contents/MacOS/<exec>: copies the game out of the app and opens it. */
export function macLauncherScript(o: CleanOptions): string {
  return fillTemplate(TEMPLATES.macLauncher, {
    TITLE_COMMENT: commentText(o.title),
    GAME_ID: shellQuote(o.gameId),
    GAME_TITLE: shellQuote(o.title),
    GAME_WIDTH: String(o.width),
    GAME_HEIGHT: String(o.height),
    GAME_FULLSCREEN: o.fullscreen ? '1' : '0',
  });
}

/** "Make DMG.command": runs hdiutil on a Mac to make a disk image of the app. */
export function makeDmgScript(o: CleanOptions, appName: string): string {
  return fillTemplate(TEMPLATES.macMakeDmg, {
    APP_NAME: shellQuote(appName),
    // Keep the volume name short: older disk formats allow 27 characters.
    VOLUME_NAME: shellQuote(Array.from(o.title).slice(0, 27).join('').trim() || 'Game'),
    DMG_NAME: shellQuote(`${safeFileName(`${o.title} ${o.version}`)}.dmg`),
  });
}

export function macReadMe(o: CleanOptions, appName: string): string {
  const heading = `${o.title} (version ${o.version}) for macOS`;
  const contents: [string, string][] = [
    [appName, 'the game'],
    ['Make DMG.command', 'makes a .dmg disk image of the game (optional)'],
    ['READ ME FIRST.txt', 'this file'],
  ];
  const width = Math.max(...contents.map(([n]) => Array.from(n).length)) + 4;
  return `${heading}
${'='.repeat(Math.min(72, Array.from(heading).length))}

Made with Simple FPS Maker - Retro.

WHAT IS IN HERE

${contents.map(([n, what]) => `  ${n}${' '.repeat(width - Array.from(n).length)}${what}`).join('\n')}


PLAYING THE GAME

1. Drag "${appName}" into your Applications folder (or anywhere you like).
2. Open it. The first time, macOS will stop it (see below).

The game runs in a browser window without the address bar. It uses Google
Chrome, Microsoft Edge, Brave or Chromium if one of them is installed, and
Safari otherwise. It works offline. With Chrome, Edge, Brave or Chromium the
game and its saves are kept on this Mac in
~/Library/Application Support/${o.gameId}/ (Safari keeps saves itself).


THE FIRST TIME: WHY MACOS WARNS YOU

This app is not signed or notarized by Apple, so macOS does not trust it
automatically. That does not mean anything is wrong with it; it means the
maker did not pay for an Apple Developer account. To open it anyway:

  macOS 14 (Sonoma) and earlier:
    Right-click (or Control-click) the app and choose Open, then Open again.

  macOS 15 (Sequoia) and later:
    Try to open the app once and close the warning. Then open
    System Settings > Privacy & Security, scroll down to the message about
    "${appName}" and click "Open Anyway". Confirm with your password.

You only need to do this once. If macOS says the app "is damaged and can't be
opened", it is the same protection: in Terminal, run

    xattr -dr com.apple.quarantine "/Applications/${appName}"

(change the path if you put the app somewhere else), then open it again.

Only do this for games from people you trust.


SIGNING AND NOTARIZATION (FOR GAME MAKERS)

To make macOS open the game without warnings, the app must be signed with a
"Developer ID Application" certificate and notarized by Apple. Both need an
Apple Developer Program membership (paid, yearly) and a Mac with Xcode's
command line tools (codesign, xcrun notarytool, xcrun stapler). Simple FPS
Maker does not do this for you.


MAKING A DMG

A .dmg disk image is the usual way to hand out Mac apps. On a Mac, unzip this
download, then double-click "Make DMG.command" (right-click > Open the first
time, for the same reason as above). It makes a .dmg next to it with the game
and a shortcut to Applications. It uses hdiutil, which comes with macOS.
`;
}

export async function buildMacZip(html: Uint8Array, opts: DesktopOptions): Promise<Uint8Array> {
  if (!html.length) throw new Error('The game is empty.');
  const o = cleanOptions(opts);
  const appName = `${safeFileName(o.title)}.app`;
  const exec = macExecutableName(o.title);
  const contents = `${appName}/Contents/`;
  const dir = (name: string): ZipEntry => ({ name, data: new Uint8Array(0), mode: 0o755 });
  const file = (name: string, data: Uint8Array | string, mode = 0o644): ZipEntry => ({
    name,
    data: typeof data === 'string' ? utf8(data) : data,
    mode,
  });
  const entries: ZipEntry[] = [
    dir(`${appName}/`),
    dir(contents),
    file(`${contents}Info.plist`, infoPlist(o, exec)),
    file(`${contents}PkgInfo`, 'APPL????'),
    dir(`${contents}MacOS/`),
    file(`${contents}MacOS/${exec}`, macLauncherScript(o), 0o755),
    dir(`${contents}Resources/`),
    file(`${contents}Resources/game.html`, html),
    file(`${contents}Resources/AppIcon.icns`, await buildIcns(o.iconPng)),
    file('Make DMG.command', makeDmgScript(o, appName), 0o755),
    file('READ ME FIRST.txt', macReadMe(o, appName)),
  ];
  return createZip(entries);
}
