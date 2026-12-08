/**
 * What each map is for (spec 1 §2–§5): Campaign, Co-op, Deathmatch, Team and Horde.
 *
 * A map's types say where the map can be picked (the campaign's maps, the co-op, horde and
 * arena menus). They are kept in the map's `modes` field: maps saved before map types
 * existed have no `modes` (or one without `campaign`) and count as every type, exactly as
 * they played before. Every new map, and every map whose types the creator changed, has
 * all five written out.
 *
 * Which modes the game offers at all is a game setting (settings.multiplayer: enabled, and
 * modes). Which objects appear in each mode is each object's own "Appears in" (props.modes).
 * The three are separate.
 */
import { MATCH_MODES, type MatchMode } from './multiplayer';
import type { Level, Project, ThingType } from './types';

export type MapType = 'campaign' | MatchMode;
export const MAP_TYPES: readonly MapType[] = ['campaign', 'coop', 'deathmatch', 'team', 'horde'];
export type MapTypes = Record<MapType, boolean>;

export const MAP_TYPE_NAMES: Record<MapType, string> = {
  campaign: 'Campaign',
  coop: 'Co-op',
  deathmatch: 'Deathmatch',
  team: 'Team',
  horde: 'Horde',
};

/** One colour per type, for the badges in the Maps panel and on map cards. */
export const MAP_TYPE_COLORS: Record<MapType, string> = {
  campaign: '#e0b040',
  coop: '#46d98a',
  deathmatch: '#ff6b5a',
  team: '#5a9bff',
  horde: '#c46bff',
};

/** A map saved before map types existed: every type (as it played before). */
export const ALL_TYPES: MapTypes = { campaign: true, coop: true, deathmatch: true, team: true, horde: true };
export const NO_TYPES: MapTypes = { campaign: false, coop: false, deathmatch: false, team: false, horde: false };

/** The most players (people and bots together) in each multiplayer mode. */
export const PLAYER_CAP: Record<MatchMode, number> = { coop: 4, deathmatch: 8, team: 8, horde: 8 };

/** The kinds of new map: an ordinary one, or one made for a section of the Maps panel (sfm.newMap's `type`). */
export type NewMapKind = 'map' | 'campaign' | 'coop' | 'horde' | 'arena' | 'none';
export const NEW_MAP_KINDS: readonly NewMapKind[] = ['map', 'campaign', 'coop', 'horde', 'arena', 'none'];

/** The types a new map starts with (spec §4.1). */
export function typesForNew(kind: NewMapKind = 'map'): MapTypes {
  switch (kind) {
    case 'horde':
      return { ...NO_TYPES, horde: true };
    case 'arena':
      return { ...NO_TYPES, deathmatch: true, team: true };
    case 'coop':
      return { ...NO_TYPES, coop: true };
    case 'none':
      return { ...NO_TYPES };
    default:
      return { ...NO_TYPES, campaign: true, coop: true };
  }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A map's types as read from a file: absent stays absent (every type); a type not written is on (older files). */
export function normalizeMapTypes(raw: unknown): MapTypes | undefined {
  if (!isObj(raw)) return undefined;
  const out = { ...ALL_TYPES };
  for (const t of MAP_TYPES) if (raw[t] === false) out[t] = false;
  return out;
}

/** What a map is for. */
export function mapTypesOf(level: Pick<Level, 'modes'>): MapTypes {
  return { ...ALL_TYPES, ...(level.modes ?? {}) };
}

/** The creator (or a script) has chosen this map's types; false: an older map, every type. */
export function typesChosen(level: Pick<Level, 'modes'>): boolean {
  return !!level.modes;
}

export const hasMapType = (level: Pick<Level, 'modes'>, t: MapType): boolean => mapTypesOf(level)[t];

/** The map with some of its types changed (the rest kept); always written out in full. */
export function setMapTypes<L extends Pick<Level, 'modes'>>(level: L, patch: Partial<MapTypes>): L {
  const next = { ...mapTypesOf(level) };
  for (const t of MAP_TYPES) if (typeof patch[t] === 'boolean') next[t] = patch[t]!;
  const same = level.modes && MAP_TYPES.every((t) => level.modes![t] === next[t]);
  return same ? level : { ...level, modes: next };
}

/** The project's maps of one type, in the project's order. */
export function mapsByType(project: Pick<Project, 'levels'>, t: MapType): Level[] {
  return project.levels.filter((l) => mapTypesOf(l)[t]);
}

/** The map's types as words for its badges, e.g. ['Campaign', 'Co-op']. With multiplayer off only Campaign shows. */
export function typeBadges(level: Pick<Level, 'modes'>, multiplayer = true): MapType[] {
  const t = mapTypesOf(level);
  return MAP_TYPES.filter((x) => t[x] && (multiplayer || x === 'campaign'));
}

/** Multiplayer is on in this game (the MULTIPLAYER switch in Game settings). */
export const multiplayerOn = (project: Pick<Project, 'settings'>): boolean => !!project.settings.multiplayer?.enabled;

/** A multiplayer mode the game offers: multiplayer is on and the mode is ticked in Game settings. */
export function modeOffered(project: Pick<Project, 'settings'>, m: MatchMode): boolean {
  const mp = project.settings.multiplayer;
  return !!mp?.enabled && mp.modes?.[m] !== false;
}

/**
 * What the title screen offers (spec §6.1): Campaign when there are maps to play alone, and each multiplayer mode
 * the game offers that has a map for it. `campaignMaps`: how many maps the single-player game plays.
 */
export function titleModes(project: Pick<Project, 'settings' | 'levels'>, campaignMaps: number): Record<MapType, boolean> {
  const out = { ...NO_TYPES, campaign: campaignMaps > 0 };
  for (const m of MATCH_MODES) out[m] = modeOffered(project, m) && project.levels.some((l) => mapTypesOf(l)[m]);
  return out;
}

/** A sensible mode to test a map in (Test Multiplayer): the first multiplayer type it has, in the order horde, deathmatch, team, co-op. */
export function testModeFor(level: Pick<Level, 'modes'>, project?: Pick<Project, 'settings'>): MatchMode {
  const t = mapTypesOf(level);
  const order: MatchMode[] = ['horde', 'deathmatch', 'team', 'coop'];
  return order.find((m) => t[m] && (!project || modeOffered(project, m))) ?? order.find((m) => t[m]) ?? 'coop';
}

// ---------------------------------------------------------------- automatic types (spec §4.2)

/** A map is standalone when it is in no episode. */
export const inAnEpisode = (project: Pick<Project, 'episodes'>, levelId: string): boolean => project.episodes.some((e) => e.levels.includes(levelId));

/**
 * The type placing a marker turns on, on a standalone map whose types were chosen: the first Horde entry turns on
 * Horde, a Deathmatch start turns on Deathmatch, a red or blue team start turns on Team. Nothing else changes, and
 * nothing is ever turned off. Null: no change.
 */
export function typeFromMarker(project: Pick<Project, 'episodes'>, level: Level, type: ThingType): MapType | null {
  const t: MapType | null =
    type === 'horde_spawn'
      ? 'horde'
      : type === 'start_dm'
        ? 'deathmatch'
        : type === 'start_red' || type === 'start_blue' || type === 'mp_hill' || type === 'mp_point' || type === 'flag_red' || type === 'flag_blue'
          ? 'team'
          : null;
  if (!t || !typesChosen(level) || mapTypesOf(level)[t] || inAnEpisode(project, level.id)) return null;
  return t;
}

/** The longest automatic picture kept (a data URL): a small JPEG is far under it. */
export const MAX_SHOT_LENGTH = 400_000;

/** A map's card (picture, description, automatic picture) as read from a file; only what is set. */
export function normalizeMapCard(raw: Record<string, unknown>, picture: (v: unknown) => string | null): Pick<Level, 'picture' | 'description' | 'shot'> {
  const out: Pick<Level, 'picture' | 'description' | 'shot'> = {};
  const pic = picture(raw.picture);
  if (pic) out.picture = pic;
  if (typeof raw.description === 'string' && raw.description.trim()) out.description = raw.description.slice(0, 300);
  if (typeof raw.shot === 'string' && raw.shot.length <= MAX_SHOT_LENGTH && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(raw.shot))
    out.shot = raw.shot;
  return out;
}

/** The title screen's multiplayer menus (spec §6.3–§6.6) and the modes each offers. */
export type MpMenu = 'coop' | 'horde' | 'versus' | 'join';
export const MENU_MODES: Record<MpMenu, readonly MatchMode[]> = {
  coop: ['coop'],
  horde: ['horde'],
  versus: ['deathmatch', 'team'],
  join: MATCH_MODES,
};
export const MENU_TITLES: Record<MpMenu, string> = { coop: 'Co-op', horde: 'Horde', versus: 'Multiplayer', join: 'Join a Game' };
