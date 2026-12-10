/**
 * Publishing details kept with a project (Export & Publishing, 2026-12-10): where it goes on itch.io and Steam, the
 * store page's words, the pictures chosen for it, and the game's licence. Optional: written only when something is
 * filled in, so projects without it read back exactly as before. Never inside an exported game (forGame leaves it out),
 * and it holds no passwords or keys: butler and SteamCMD keep their own logins on the person's computer.
 */

export interface StoreText {
  /** One line under the title ("A retro shooter in a flooded research base"). */
  subtitle: string;
  /** A short description (a sentence or two). */
  short: string;
  /** The full description. */
  description: string;
  genre: string;
  tags: string[];
  /** Content warnings in plain words (violence, blood, flashing lights…). */
  warnings: string;
  /** Released, in development, prototype, demo… ('' not set). */
  status: string;
  /** Price or donation words, as the store should show them. */
  price: string;
  /** How to play: controls, written by the person (the drafts fill it from the game). */
  controls: string;
  /** System requirements as the person wants them shown (the measured ones are worked out separately). */
  requirements: string;
  credits: string;
  links: { label: string; url: string }[];
}

export interface PublishingInfo {
  itch: { user: string; game: string };
  steam: {
    appId: string;
    depots: { windows: string; mac: string; linux: string };
  };
  store: StoreText;
  /** Own pictures chosen for the store (asset ids): cover, logo, screenshots in order, and other graphics by kind. */
  art: {
    cover: string | null;
    logo: string | null;
    screenshots: string[];
    graphics: Record<string, string>;
  };
  /** The game's licence, as it should be stated ('' not chosen). */
  license: string;
}

export const EMPTY_STORE: StoreText = {
  subtitle: '',
  short: '',
  description: '',
  genre: '',
  tags: [],
  warnings: '',
  status: '',
  price: '',
  controls: '',
  requirements: '',
  credits: '',
  links: [],
};

export function emptyPublishing(): PublishingInfo {
  return {
    itch: { user: '', game: '' },
    steam: { appId: '', depots: { windows: '', mac: '', linux: '' } },
    store: { ...EMPTY_STORE, tags: [], links: [] },
    art: { cover: null, logo: null, screenshots: [], graphics: {} },
    license: '',
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\r\n/g, '\n').slice(0, max) : '');
const line = (v: unknown, max: number): string =>
  text(v, max)
    .replace(/[\r\n\t]+/g, ' ')
    .trim();

/** An itch.io name or game page part: lower case letters, digits and dashes (as itch.io addresses are). */
export const itchPart = (v: unknown): string =>
  line(v, 80)
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

/** Steam ids are whole numbers; anything else is kept out ('' not set). */
export const steamId = (v: unknown): string => {
  const s = line(v, 12);
  return /^\d{1,10}$/.test(s) ? s : '';
};

/** Publishing details read from a file, repaired; undefined when nothing is set (so it is not written). */
export function normalizePublishing(raw: unknown, picture: (v: unknown) => string | null): PublishingInfo | undefined {
  if (!isObj(raw)) return undefined;
  const p = emptyPublishing();
  if (isObj(raw.itch)) p.itch = { user: itchPart(raw.itch.user), game: itchPart(raw.itch.game) };
  if (isObj(raw.steam)) {
    const d = isObj(raw.steam.depots) ? raw.steam.depots : {};
    p.steam = {
      appId: steamId(raw.steam.appId),
      depots: {
        windows: steamId(d.windows),
        mac: steamId(d.mac),
        linux: steamId(d.linux),
      },
    };
  }
  if (isObj(raw.store)) {
    const s = raw.store;
    p.store = {
      subtitle: line(s.subtitle, 160),
      short: text(s.short, 600).trim(),
      description: text(s.description, 12000).trim(),
      genre: line(s.genre, 80),
      tags: Array.isArray(s.tags) ? [...new Set(s.tags.map((t) => line(t, 40)).filter(Boolean))].slice(0, 20) : [],
      warnings: text(s.warnings, 1000).trim(),
      status: line(s.status, 60),
      price: line(s.price, 200),
      controls: text(s.controls, 3000).trim(),
      requirements: text(s.requirements, 3000).trim(),
      credits: text(s.credits, 8000).trim(),
      links: Array.isArray(s.links)
        ? s.links
            .filter(isObj)
            .map((l) => ({ label: line(l.label, 80), url: line(l.url, 400) }))
            .filter((l) => /^https?:\/\/\S+$/i.test(l.url))
            .slice(0, 12)
        : [],
    };
  }
  if (isObj(raw.art)) {
    const a = raw.art;
    const graphics: Record<string, string> = {};
    if (isObj(a.graphics)) for (const [k, v] of Object.entries(a.graphics)) if (/^[a-z0-9-]{1,40}$/.test(k) && picture(v)) graphics[k] = picture(v)!;
    p.art = {
      cover: picture(a.cover),
      logo: picture(a.logo),
      screenshots: Array.isArray(a.screenshots) ? [...new Set(a.screenshots.map(picture).filter((x): x is string => !!x))].slice(0, 40) : [],
      graphics,
    };
  }
  p.license = line(raw.license, 200);
  return isEmptyPublishing(p) ? undefined : p;
}

export function isEmptyPublishing(p: PublishingInfo): boolean {
  return JSON.stringify(p) === JSON.stringify(emptyPublishing());
}

/** What is wrong with the itch.io name and game page parts, in plain words ('' when fine or not set). */
export function itchProblem(p: Pick<PublishingInfo, 'itch'>): string {
  const { user, game } = p.itch;
  if (!user && !game) return '';
  if (!user) return 'Enter your itch.io user name (the first part of your page address: NAME.itch.io).';
  if (!game) return 'Enter the game page name (the last part of its address: NAME.itch.io/GAME).';
  return '';
}

/** What is missing for Steam build scripts ('' when the app and every depot named have ids). */
export function steamProblem(p: Pick<PublishingInfo, 'steam'>, platforms: readonly ('windows' | 'mac' | 'linux')[]): string {
  const missing: string[] = [];
  if (!p.steam.appId) missing.push('the App ID');
  for (const k of platforms) if (!p.steam.depots[k]) missing.push(`the ${k === 'mac' ? 'macOS' : k === 'linux' ? 'Linux' : 'Windows'} depot ID`);
  return missing.length
    ? `Enter ${missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ${missing[missing.length - 1]}` : missing[0]} from your Steamworks app page: the build scripts are made with placeholders until then, and SteamCMD will refuse them.`
    : '';
}
