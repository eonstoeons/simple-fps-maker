/**
 * The words and scripts that go with an itch.io upload and with Steam build folders (Export & Publishing, 2026-12-10).
 * Pure text, so it is tested on its own. Nothing here uploads anything or claims anything was uploaded: these are the
 * files and the commands for the person to run with their own logins (butler and SteamCMD keep those on their
 * computer). Ids the person has not entered are written as clear placeholders, never made up.
 *
 * Platform facts used (from itch.io's and Steamworks' own documentation, read 2026-12-10): itch.io HTML uploads are a
 * ZIP with index.html, at most 1,000 files, 500 MB in all, 200 MB a file and 240-character paths, and a 630 × 500
 * cover; butler pushes a folder to user/game:channel, channels named for windows, linux or mac are marked for those
 * systems, and --userversion sets the version shown. SteamPipe builds from an app build script (AppBuild: AppID, Desc,
 * ContentRoot, BuildOutput, Depots with FileMapping LocalPath/DepotPath/recursive) run by SteamCMD's run_app_build.
 */
import type { PublishingInfo, StoreText } from '../../project/publishing';

export type DesktopPlatform = 'windows' | 'mac' | 'linux';

export const ITCH_LIMITS = { files: 1000, totalBytes: 500 * 1024 * 1024, fileBytes: 200 * 1024 * 1024, path: 240 } as const;

export const PLACEHOLDER = {
  itchUser: 'YOUR-ITCH-NAME',
  itchGame: 'your-game-page',
  appId: 'YOUR_APP_ID',
  depot: (p: DesktopPlatform) => `YOUR_${p === 'mac' ? 'MACOS' : p.toUpperCase()}_DEPOT_ID`,
} as const;

const PLATFORM_NAME: Record<DesktopPlatform, string> = { windows: 'Windows', mac: 'macOS', linux: 'Linux' };
/** Folder names in the packages (also the itch.io channel names, which mark the download for that system). */
export const ITCH_CHANNEL: Record<DesktopPlatform | 'html5', string> = { html5: 'html5', windows: 'windows', mac: 'mac', linux: 'linux' };
export const STEAM_FOLDER: Record<DesktopPlatform, string> = { windows: 'windows', mac: 'macos', linux: 'linux' };

const mb = (n: number) => `${(n / (1024 * 1024)).toFixed(1)} MB`;
const q = (s: string) => `"${s.replace(/"/g, "'")}"`;

/** Problems with an itch.io HTML upload of these files (name, bytes), against itch.io's limits ('' when within them). */
export function itchHtmlProblems(files: { name: string; bytes: number }[]): string[] {
  const out: string[] = [];
  const total = files.reduce((s, f) => s + f.bytes, 0);
  if (files.length > ITCH_LIMITS.files) out.push(`${files.length} files: itch.io takes at most ${ITCH_LIMITS.files} in an HTML upload.`);
  if (total > ITCH_LIMITS.totalBytes) out.push(`${mb(total)} in all: itch.io takes at most 500 MB in an HTML upload.`);
  for (const f of files) {
    if (f.bytes > ITCH_LIMITS.fileBytes) out.push(`${f.name} is ${mb(f.bytes)}: itch.io takes at most 200 MB a file in an HTML upload.`);
    if (f.name.length > ITCH_LIMITS.path) out.push(`${f.name.slice(0, 40)}…: a path longer than ${ITCH_LIMITS.path} characters, which itch.io refuses.`);
  }
  return out;
}

/** The butler commands for the folders of an itch.io package (run from inside the unzipped folder). */
export function butlerCommands(info: PublishingInfo | undefined, version: string, platforms: readonly DesktopPlatform[]): string[] {
  const user = info?.itch.user || PLACEHOLDER.itchUser;
  const game = info?.itch.game || PLACEHOLDER.itchGame;
  const v = version.trim() ? ` --userversion ${q(version.trim())}` : '';
  return (['html5', ...platforms] as const).map((p) => `butler push ${q(ITCH_CHANNEL[p])} ${user}/${game}:${ITCH_CHANNEL[p]}${v}`);
}

/** SteamPipe's app build script: one depot per platform, each mapping its content folder to the depot's root. */
export function steamAppBuild(info: PublishingInfo | undefined, platforms: readonly DesktopPlatform[], desc: string): string {
  const appId = info?.steam.appId || PLACEHOLDER.appId;
  const depots = platforms
    .map((p) => {
      const id = info?.steam.depots[p] || PLACEHOLDER.depot(p);
      return [
        `\t\t"${id}" // ${PLATFORM_NAME[p]}`,
        '\t\t{',
        '\t\t\t"FileMapping"',
        '\t\t\t{',
        `\t\t\t\t"LocalPath" "${STEAM_FOLDER[p]}\\*"`,
        '\t\t\t\t"DepotPath" "."',
        '\t\t\t\t"recursive" "1"',
        '\t\t\t}',
        '\t\t}',
      ].join('\n');
    })
    .join('\n');
  return [
    '"AppBuild"',
    '{',
    `\t"AppID" "${appId}"`,
    `\t"Desc" ${q(desc.replace(/[\r\n]+/g, ' ').slice(0, 200))}`,
    '\t"ContentRoot" "..\\content\\"',
    '\t"BuildOutput" "..\\output\\"',
    '\t"Depots"',
    '\t{',
    depots,
    '\t}',
    '}',
    '',
  ].join('\n');
}

/** The file name of the app build script. */
export const steamScriptName = (info: PublishingInfo | undefined) => `app_build_${info?.steam.appId || PLACEHOLDER.appId}.vdf`;

/** The store page's words as one text file: what the person wrote, or a draft from the game's facts when nothing is written. */
export function storePage(title: string, author: string, s: StoreText | undefined, facts: string[], description: string, license = ''): string {
  const has = !!s && Object.values(s).some((v) => (Array.isArray(v) ? v.length > 0 : !!v));
  const lines: string[] = [title, '='.repeat(Math.min(60, Math.max(8, title.length)))];
  if (!has) {
    lines.push(
      '',
      'DRAFT: nothing is written for the store page yet (Export → Publishing). This is only what the game itself holds;',
      'check every line, and write the description in your own words.',
      '',
    );
    if (author) lines.push(`By ${author}`);
    if (description) lines.push('', description);
    if (facts.length) lines.push('', 'What is in it:', ...facts.map((f) => `- ${f}`));
    if (license) lines.push('', `Licence: ${license}`);
    return `${lines.join('\n')}\n`;
  }
  const add = (label: string, v: string) => v && lines.push('', `${label}:`, v);
  if (s!.subtitle) lines.push(s!.subtitle);
  if (author) lines.push(`By ${author}`);
  add('Short description', s!.short);
  add('Description', s!.description || description);
  add('Genre', s!.genre);
  if (s!.tags.length) add('Tags', s!.tags.join(', '));
  add('Status', s!.status);
  add('Price', s!.price);
  add('Controls', s!.controls);
  add('System requirements', s!.requirements);
  add('Content warnings', s!.warnings);
  add('Credits', s!.credits);
  if (s!.links.length) add('Links', s!.links.map((l) => `${l.label || l.url}: ${l.url}`).join('\n'));
  if (facts.length) lines.push('', 'What is in it (from the game):', ...facts.map((f) => `- ${f}`));
  if (license) lines.push('', `Licence: ${license}`);
  return `${lines.join('\n')}\n`;
}

/** The READ ME part about store pictures and what to look at before the page goes up. */
export function artSection(art: readonly string[], checks: readonly string[]): string[] {
  const out: string[] = [];
  if (art.length) out.push('Store pictures (store-art/), made from the pictures you chose under Publishing', '-'.repeat(60), ...art, '');
  if (checks.length) out.push('Before the store page goes up', '-'.repeat(29), ...checks.map((c) => `- ${c}`), '');
  return out;
}

export function itchReadme(o: {
  title: string;
  version: string;
  info: PublishingInfo | undefined;
  platforms: readonly DesktopPlatform[];
  files: Record<DesktopPlatform, string>;
  htmlBytes: number;
  made: Date;
  art?: readonly string[];
  checks?: readonly string[];
}): string {
  const named = !!(o.info?.itch.user && o.info?.itch.game);
  const L: string[] = [
    `${o.title}: itch.io upload`,
    '='.repeat(40),
    '',
    `Made by Simple FPS Maker - Retro, ${o.made.toISOString().slice(0, 16).replace('T', ' ')} UTC. Nothing has been uploaded: these are`,
    "the files to upload, and the commands to do it with butler, itch.io's upload tool.",
    '',
    'What is here',
    '------------',
    `html5.zip   The web game, with index.html at its top (${mb(o.htmlBytes)}). Upload it on the game's itch.io page as an`,
    '            HTML game and choose that it is played in the browser.',
    'html5/      The same web game as a folder, for butler.',
    ...o.platforms.map((p) => `${(ITCH_CHANNEL[p] + '/').padEnd(12)}${o.files[p]}  (a download for ${PLATFORM_NAME[p]})`),
    'store-page.txt  The store page words (or a draft from the game when none are written yet).',
    '',
    `itch.io's limits for HTML games: at most ${ITCH_LIMITS.files} files, 500 MB in all, 200 MB a file and ${ITCH_LIMITS.path}-character paths.`,
    `This web game is one file of ${mb(o.htmlBytes)}.`,
    "itch.io shows a cover picture of 630 × 500 pixels (315:250); add it on the game's page.",
    '',
    'Uploading with butler (https://itch.io/docs/butler/)',
    '-----------------------------------------------------',
    'Once: install butler and run  butler login  (butler keeps its own login on your computer; this file holds none).',
    'Then, in this folder:',
    '',
    ...butlerCommands(o.info, o.version, o.platforms).map((c) => `  ${c}`),
    '',
    named
      ? `These go to ${o.info!.itch.user}.itch.io/${o.info!.itch.game}.`
      : `Replace ${PLACEHOLDER.itchUser} and ${PLACEHOLDER.itchGame} with your itch.io name and the game page's name (NAME.itch.io/GAME), or enter them under Publishing in the Export window and export again.`,
    'Channels named windows, mac and linux are marked for those systems. Pushing the same channel again sends only what changed.',
    '',
    ...artSection(o.art ?? [], o.checks ?? []),
  ];
  return L.join('\n');
}

export function steamReadme(o: {
  title: string;
  info: PublishingInfo | undefined;
  platforms: readonly DesktopPlatform[];
  files: Record<DesktopPlatform, string>;
  problem: string;
  made: Date;
  art?: readonly string[];
  checks?: readonly string[];
}): string {
  const script = steamScriptName(o.info);
  const L: string[] = [
    `${o.title}: Steam build folders`,
    '='.repeat(40),
    '',
    `Made by Simple FPS Maker - Retro, ${o.made.toISOString().slice(0, 16).replace('T', ' ')} UTC. Nothing has been uploaded, and no`,
    'Steam store page or app is made from here: that is done on Steamworks with your own account.',
    '',
    'What is here (the folders SteamPipe builds from)',
    '------------------------------------------------',
    ...o.platforms.map((p) => {
      const id = o.info?.steam.depots[p] || PLACEHOLDER.depot(p);
      return `content/${STEAM_FOLDER[p]}/  ${o.files[p]}  → depot ${id} (${PLATFORM_NAME[p]})`;
    }),
    `scripts/${script}  The app build script: one depot for each folder above.`,
    'store-page.txt  The store page words (or a draft from the game when none are written yet).',
    '',
    ...(o.problem ? [`Still to do: ${o.problem}`, ''] : []),
    ...(o.platforms.includes('mac')
      ? [
          'macOS: content/macos holds the Mac app in a zip. On a Mac, unzip it there (so the app keeps the permission to run)',
          'and delete the zip before uploading.',
          '',
        ]
      : []),
    'Uploading with SteamCMD',
    '-----------------------',
    'With the Steamworks SDK installed, from this folder:',
    '',
    `  steamcmd +login YOUR_STEAMWORKS_BUILD_ACCOUNT +run_app_build "${'<full path of this folder>'}\\scripts\\${script}" +quit`,
    '',
    'SteamCMD asks for the password and Steam Guard code itself; this file holds none. Build logs go to output/.',
    'Then on Steamworks: set the build live on a branch, and set the launch option for each system to the file above',
    ...o.platforms.map((p) => `  ${PLATFORM_NAME[p]}: ${p === 'mac' ? 'the .app from the unzipped Mac app' : o.files[p]}`),
    '',
    'About the game files: the Windows program opens the game in its own window using Microsoft Edge (part of',
    'Windows 10 and 11); the Linux file opens it in Chrome, Chromium, Brave or Edge, or the default browser; the Mac',
    'app is not signed by Apple.',
    '',
    'Store graphics Steam asks for (pixels): header capsule 920 × 430, small capsule 462 × 174, main capsule 1232 × 706,',
    'vertical capsule 748 × 896, library capsule 600 × 900, library hero 3840 × 1240, library logo 1280 wide or 720 tall,',
    'screenshots 1920 × 1080 or larger. Make them in the Asset Studio or the Animation studio and upload them on Steamworks.',
    '',
    ...artSection(o.art ?? [], o.checks ?? []),
  ];
  return L.join('\n');
}
