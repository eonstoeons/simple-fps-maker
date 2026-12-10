/**
 * Export settings (kept in the project so the next export remembers them) and
 * the checks run before exporting, so a broken game is never made silently.
 */
import { makePlan, mapsInTwoEpisodes, parseTarget, targetKey, type PlayTarget } from './campaign';
import { findPlayerStart } from './maps';
import { hasMapType, titleModes } from './mapTypes';
import { MATCH_MODES } from './multiplayer';
import type { Project } from './types';
import { hasStoredFile } from './music';
import { normalizePresets, type ExportPreset } from './release';
import { normalizePublishing, type PublishingInfo } from './publishing';

export type ExportPlatform = 'html' | 'windows' | 'mac' | 'linux' | 'android';

export const PLATFORMS: readonly { id: ExportPlatform; name: string; file: string; note: string }[] = [
  { id: 'html', name: 'Web page (HTML)', file: '.html', note: 'One file that plays in any modern browser, on a computer or a phone. Works offline.' },
  {
    id: 'windows',
    name: 'Windows',
    file: '.exe',
    note: 'One program file. It opens the game in its own window using Microsoft Edge, which every Windows 10 and 11 PC has.',
  },
  { id: 'mac', name: 'macOS', file: '.zip', note: 'A Mac app in a zip, with a script to turn it into a DMG on a Mac. It is not signed by Apple.' },
  { id: 'linux', name: 'Linux', file: '.sh', note: 'One file to run. It opens the game in Chrome, Chromium, Brave or Edge, or the default browser.' },
  {
    id: 'android',
    name: 'Android',
    file: '.apk',
    note: 'An app to install on Android phones and tablets (Android 7 or newer), signed and ready. For the Play Store you can make an Android Studio project instead.',
  },
];

export type Orientation = 'landscape' | 'portrait' | 'any';

/**
 * The key that signs the game's Android app (.apk). Made once, at the first APK
 * export, and kept here so every update is signed the same way: Android only
 * installs an update over an app signed with the same key. All parts base64.
 * It travels in the project's backups (.sfm) but never in exported games.
 */
export interface AndroidSigningKey {
  /** PKCS #8 private key. */
  privateKey: string;
  /** SubjectPublicKeyInfo. */
  publicKey: string;
  /** Self-signed X.509 certificate (DER). */
  certificate: string;
  /** When it was made (ISO date). */
  created: string;
}

export interface ExportSettings {
  /** What the game plays: 'maps', or 'campaign:<id>', 'episode:<id>', 'map:<id>'. */
  play: string;
  version: string;
  /** Android: a whole number that goes up with every release. */
  versionCode: number;
  /** Android: the app's unique id, like com.yourname.yourgame. */
  packageId: string;
  orientation: Orientation;
  fullscreen: boolean;
  /** Own picture used as the app icon (square works best). */
  icon: string | null;
  author: string;
  description: string;
  /** Android: the key every APK of this game is signed with (null until the first APK export). */
  signingKey: AndroidSigningKey | null;
  /** Named choices of what to include (release.ts), by stable ids. Absent: none (one-click Export includes everything). */
  presets?: ExportPreset[];
  /** itch.io and Steam details, store words, art and licence (publishing.ts). Absent until something is filled in; never in a game. */
  publishing?: PublishingInfo;
}

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '')
      .slice(0, 30) || 'game'
  );
}

// Java keywords and literals: not allowed as a part of an app id (the Android Studio project uses it as a Java package).
const JAVA_WORDS = new Set(
  'abstract assert boolean break byte case catch char class const continue default do double else enum extends false final finally float for goto if implements import instanceof int interface long native new null package private protected public return short static strictfp super switch synchronized this throw throws transient true try void volatile while'.split(
    ' ',
  ),
);

/** A valid Android app id made from the game title: com.example.<title in letters and digits>. */
export function defaultPackageId(title: string): string {
  let name = slug(title);
  if (!/^[a-z]/.test(name)) name = `game${name}`.slice(0, 30);
  if (JAVA_WORDS.has(name)) name += 'game';
  return `com.example.${name}`;
}

export function defaultExportSettings(title = 'My Game'): ExportSettings {
  return {
    play: 'maps',
    version: '1.0',
    versionCode: 1,
    packageId: defaultPackageId(title),
    orientation: 'landscape',
    fullscreen: true,
    icon: null,
    author: '',
    description: '',
    signingKey: null,
  };
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

function normalizeSigningKey(raw: unknown): AndroidSigningKey | null {
  if (!isObj(raw)) return null;
  const ok = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max && BASE64.test(v);
  if (!ok(raw.privateKey, 8000) || !ok(raw.publicKey, 4000) || !ok(raw.certificate, 8000)) return null;
  const created = typeof raw.created === 'string' && !Number.isNaN(Date.parse(raw.created)) ? raw.created : new Date(0).toISOString();
  return { privateKey: raw.privateKey, publicKey: raw.publicKey, certificate: raw.certificate, created };
}

/** The project without its Android signing key, for what goes inside an exported game. */
export function withoutSigningKey(project: Project): Project {
  const ex = project.settings.export;
  return ex.signingKey ? { ...project, settings: { ...project.settings, export: { ...ex, signingKey: null } } } : project;
}

/** What goes inside an exported game: no signing key, no export presets or publishing details, and no Animation studio layers (the game only needs the sheets). */
export function forGame(project: Project): Project {
  let p = withoutSigningKey(project);
  if (p.settings.export.presets || p.settings.export.publishing) {
    const { presets: _presets, publishing: _publishing, ...ex } = p.settings.export;
    p = { ...p, settings: { ...p.settings, export: ex } };
  }
  if (!p.assets.some((a) => a.studio)) return p;
  return { ...p, assets: p.assets.map((a) => (a.studio ? (({ studio: _studio, ...rest }) => rest)(a) : a)) };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function normalizeExportSettings(raw: unknown, title: string, picture: (v: unknown) => string | null): ExportSettings {
  const d = defaultExportSettings(title);
  if (!isObj(raw)) return d;
  return {
    play: targetKey(parseTarget(raw.play)),
    version: typeof raw.version === 'string' && raw.version.trim() ? raw.version.trim().slice(0, 20) : d.version,
    versionCode: typeof raw.versionCode === 'number' && Number.isFinite(raw.versionCode) ? Math.max(1, Math.min(2100000000, Math.round(raw.versionCode))) : 1,
    packageId: typeof raw.packageId === 'string' && raw.packageId.trim() ? raw.packageId.trim().slice(0, 150) : d.packageId,
    orientation: raw.orientation === 'portrait' || raw.orientation === 'any' ? raw.orientation : 'landscape',
    fullscreen: raw.fullscreen !== false,
    icon: picture(raw.icon),
    author: typeof raw.author === 'string' ? raw.author.slice(0, 80) : '',
    description: typeof raw.description === 'string' ? raw.description.slice(0, 1000) : '',
    signingKey: normalizeSigningKey(raw.signingKey),
    // Only written when there are some, so projects without presets read back exactly as they were.
    ...(Array.isArray(raw.presets) && normalizePresets(raw.presets).length ? { presets: normalizePresets(raw.presets) } : {}),
    // The same for publishing details (only when something is filled in).
    ...((pub) => (pub ? { publishing: pub } : {}))(normalizePublishing(raw.publishing, picture)),
  };
}

/** Problems with an Android package id, in plain words ('' when fine). */
export function packageIdProblem(id: string): string {
  if (!id) return 'The Android app id is empty.';
  if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(id))
    return 'The Android app id must look like com.yourname.yourgame: at least two parts joined by dots, each starting with a letter, using only letters, digits and _.';
  if (/^(android|com\.android|com\.google)\./.test(id)) return 'The Android app id cannot start with android., com.android. or com.google.';
  const word = id.split('.').find((p) => JAVA_WORDS.has(p));
  if (word) return `The Android app id cannot use "${word}" as a part: Android tools keep that word for themselves.`;
  return '';
}

export interface ExportProblem {
  severity: 'error' | 'warning';
  message: string;
}

/**
 * Everything that would make the exported game broken (errors) or surprising
 * (warnings). `mapErrors` gives a map's blocking problems (the editor's
 * checker), so this file does not depend on the editor.
 */
export function exportProblems(
  project: Project,
  target: PlayTarget,
  platform: ExportPlatform,
  mapErrors: (levelId: string) => string[],
  hasFile: (assetId: string) => boolean,
): ExportProblem[] {
  const out: ExportProblem[] = [];
  const err = (message: string) => out.push({ severity: 'error', message });
  const warn = (message: string) => out.push({ severity: 'warning', message });
  const plan = makePlan(project, target);
  const s = project.settings;

  if (target.kind === 'campaign' && !project.campaigns.some((c) => c.id === target.id)) err('The campaign chosen to export no longer exists.');
  if (target.kind === 'episode' && !project.episodes.some((e) => e.id === target.id)) err('The episode chosen to export no longer exists.');
  if (target.kind === 'map' && !project.levels.some((l) => l.id === target.id)) err('The map chosen to export no longer exists.');
  if (target.kind === 'campaign') {
    const c = project.campaigns.find((x) => x.id === target.id);
    if (c) {
      if (!c.episodes.length) err(`The campaign "${c.name}" has no episodes. Add at least one.`);
      const missing = c.episodes.filter((id) => !project.episodes.some((e) => e.id === id)).length;
      if (missing) err(`The campaign "${c.name}" lists ${missing} episode${missing === 1 ? '' : 's'} that no longer exist.`);
      for (const id of c.episodes) {
        const e = project.episodes.find((x) => x.id === id);
        if (e && !e.levels.length) err(`The episode "${e.name}" has no maps. Add a map or take the episode out of the campaign.`);
      }
      if (new Set(c.episodes).size !== c.episodes.length) warn(`The campaign "${c.name}" has the same episode in it more than once.`);
      // One map in two of its episodes: played once in each, and they share its story (its events, cutscenes, objectives).
      for (const { level, episodes } of mapsInTwoEpisodes(project, c)) {
        const name = project.levels.find((l) => l.id === level)?.name ?? 'A map';
        warn(
          `"${name}" is in ${episodes.length} episodes of "${c.name}" (${episodes.map((e) => `"${e.name}"`).join(', ')}): players play it once in each, and those episodes share its story. Take it out of all but one (Campaigns tab), or copy the map for the other episode.`,
        );
      }
    }
  }
  // Every map in order leaves a campaign's episode choice, title cards, intros and endings out of the game.
  if (target.kind === 'maps')
    for (const c of project.campaigns)
      warn(
        `"Every map, in order" leaves out the campaign "${c.name}": no episode choice, title cards, intros or endings, and "go to" actions only find maps. To export it as made, choose it under "What the game plays".`,
      );
  if (target.kind === 'episode') {
    const e = project.episodes.find((x) => x.id === target.id);
    if (e && !e.levels.length) err(`The episode "${e.name}" has no maps. Add at least one.`);
  }
  // A game of only Horde or Arena maps (no Campaign maps) still has its multiplayer modes on the title screen (spec 1 §6.1).
  const modes = titleModes(project, 0);
  if ((!plan.episodes.length || !plan.episodes.some((e) => e.levels.length)) && !MATCH_MODES.some((m) => modes[m]))
    err('There is nothing to play: no maps are included.');

  // Every map that will be played.
  const seen = new Set<string>();
  plan.episodes.forEach((ep, ei) =>
    ep.levels.forEach((id, li) => {
      const level = project.levels.find((l) => l.id === id);
      if (!level || seen.has(id)) return;
      seen.add(id);
      for (const m of mapErrors(id)) err(`"${level.name}": ${m}`);
      if (!findPlayerStart(level)) err(`"${level.name}" has no player start.`);
      const last = ei === plan.episodes.length - 1 && li === ep.levels.length - 1;
      const hasExit = level.floors.some((f) =>
        f.things.some((t) => t.type === 'exit' || ((t.type === 'switch' || t.type === 'button') && t.props.exit === true)),
      );
      const endsByEvent = level.story.events.some((e) => e.actions.some((a) => a.do === 'end' || a.do === 'goto'));
      if (!last && !hasExit && !endsByEvent) warn(`"${level.name}" has no exit, so players cannot go on to the next map.`);
      // The last map needs an exit too, or the game can never be finished. Multiplayer maps can do without, but a Campaign
      // map cannot: multiplayer is on in every new game, so it alone no longer excuses the campaign's last map (RR-3).
      if (last && !hasExit && !endsByEvent && (!s.multiplayer.enabled || hasMapType(level, 'campaign')))
        warn(`"${level.name}" has no exit, so players can never finish the game. Put a Level Exit on it (the tool under Player Start).`);
    }),
  );

  // Pictures and sounds must still have their files.
  const used = new Set<string>();
  const add = (id: string | null | undefined) => {
    if (id) used.add(id);
  };
  for (const v of Object.values(s.sounds)) add(v);
  for (const v of Object.values(s.looks)) add(v);
  add(s.titleMusic);
  for (const l of project.levels) {
    add(l.environment.music);
    for (const f of l.floors)
      for (const c of f.cells) {
        add(project.assets.some((a) => a.id === c.wall) ? c.wall : null);
        add(project.assets.some((a) => a.id === c.floor) ? c.floor : null);
        add(project.assets.some((a) => a.id === c.ceiling) ? c.ceiling : null);
      }
  }
  for (const q of project.story.sequences) {
    add(q.music);
    add(q.narration);
    for (const sl of q.slides) [sl.image, sl.portrait, sl.sound, sl.narration].forEach(add);
  }
  for (const d of project.story.documents) {
    add(d.background);
    add(d.audio);
    d.pages.forEach((p) => add(p.image));
  }
  for (const id of used) {
    const a = project.assets.find((x) => x.id === id);
    if (a && hasStoredFile(a) && !hasFile(a.file ?? a.id)) err(`The file for "${a.name}" is missing from this project. Import it again or stop using it.`);
  }

  // Story references in placed objects.
  const docs = new Set(project.story.documents.map((d) => d.id));
  for (const l of project.levels)
    for (const f of l.floors)
      for (const t of f.things) {
        if ((t.type === 'document' || t.type === 'terminal' || t.type === 'computer') && !docs.has(String(t.props.doc ?? '')))
          warn(`"${l.name}": a ${t.type === 'document' ? 'document' : 'computer'} object has no document chosen, so it shows nothing.`);
      }
  if (project.story.sequences.some((q) => q.speak))
    warn('Some story sequences are read aloud by the device voice. That voice depends on the player’s computer or phone, and some have none.');

  if (platform === 'android') {
    const p = packageIdProblem(s.export.packageId);
    if (p) err(p);
    if (!s.export.icon) warn('No app icon is chosen, so the game uses the standard Simple FPS Maker - Retro icon.');
  }
  if ((platform === 'windows' || platform === 'mac' || platform === 'linux') && !s.export.icon && platform !== 'windows')
    warn('No app icon is chosen, so the game uses the standard Simple FPS Maker - Retro icon.');
  if (s.touch.mode === 'off' && platform === 'android') warn('On-screen controls are turned off, so the game cannot be played on a phone without a keyboard.');
  if (!(s.title || '').trim()) warn('The game has no title. Set one in Game settings.');
  return out;
}
