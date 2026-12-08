/**
 * ARENA: deathmatch, team and horde maps get layouts of their own, made for the mode, instead of a campaign plan with
 * the exit taken out. generator/index.ts calls arenaSetup for those modes (in place of the campaign planner and its
 * geometry); everything after (populate, cover, fair starts, horde entries, the checks) runs on the arena's plan.
 */
import { Rng, hashString } from '../../../music/rng';
import type { Floor } from '../../types';
import { placeKit, type ThemeKit } from '../catalog';
import type { AreaLook, Built, ZoneLook } from '../geometry';
import type { Plan } from '../plan';
import { placeKindById, placeKindsFor, type PlaceKind } from '../places';
import type { SettingId, ThemeProfile } from '../themes';
import { pickStyle } from '../horde';
import { RULES, type SizeId } from '../rules';
import { arenaBuild } from './build';
import { gridArena } from './grid';
import { hubArena, teamArena, type ArenaMode, type Layout } from './layouts';
import { styleFor, type ArenaStyle } from './styles';

/** Horde entries MPH's pass wants by size (horde.ts ENTRIES); a gate more than that, so it has a choice. */
const ENTRIES: Record<SizeId, number> = { small: 3, medium: 4, large: 5, huge: 6 };

export interface ArenaSetup {
  plan: Plan;
  zoneLooks: ZoneLook[];
  lookOf: number[];
  looks: AreaLook[];
  build: (floor: Floor) => Built;
  /** The map's name when it reinterprets a place ("Overrun hospital: Courtyard"), else the style's ("Factory floor"). */
  name: string;
  style: ArenaStyle;
  place: PlaceKind | null;
  layout: Layout;
}

export interface ArenaSetupInput {
  mode: ArenaMode;
  size: SizeId;
  theme: ThemeProfile;
  kit: ThemeKit;
  setting: SettingId;
  /** A place kind id to reinterpret, 'auto' (maybe one of the theme's, from the code) or none. */
  place?: string;
  /** A proper name for the place (a campaign's "St. Norovawick Hospital"). */
  placeName?: string;
  hordeStyle?: string;
  /** A deathmatch map that is a horde map too: it gets the horde gates. */
  hybrid?: boolean;
  code: string;
  /** The map's seeded generator (the same one buildOnce uses, so the horde style matches). */
  rng: Rng;
  dark: number;
}

/** The theme's biggest enemy's height, so every way where enemies walk is tall enough for it. */
function enemyCeiling(kit: ThemeKit): number {
  const tallest = Math.max(7, ...kit.foes.map((f) => f.height), ...kit.bosses.map((f) => f.height));
  return Math.max(12, Math.ceil((tallest + 2) / 2) * 2);
}

/** The arena for a deathmatch, team or horde map: layout, plan, looks, and the builder of its cells. */
export function arenaSetup(i: ArenaSetupInput): ArenaSetup {
  const rng = i.rng.fork('arena');
  // A place to reinterpret: the one asked for, else (auto) often one of the theme's, from the code alone.
  const asked = placeKindById(i.place);
  const own = placeKindsFor(i.theme.id);
  const pr = new Rng(hashString(`arena-place|${i.code}|${i.theme.id}|${i.mode}`));
  const place: PlaceKind | null = asked ?? (i.place !== 'none' && own.length && pr.chance(0.6) ? pr.pick(own) : null);
  const kit = placeKit(i.kit, place ?? undefined);
  const style = styleFor(i.theme.id, place, (l) => rng.fork('style').pick(l));
  const hordeStyle = i.mode === 'horde' ? pickStyle(i.hordeStyle, i.rng.fork('horde-style')) : null;
  const gates = i.mode === 'horde' || (i.mode === 'deathmatch' && i.hybrid) ? Math.min(6, ENTRIES[i.size] + (hordeStyle === 'barricade' ? 1 : 0) + 1) : 0;
  const input = { mode: i.mode, size: i.size, style, rng: rng.fork('layout'), gates, bigGate: hordeStyle === 'boss', ceil: enemyCeiling(kit) };
  // The form, from the style (so from the theme and the place) and the code.
  const form = rng.fork('form').pick(style.forms);
  const layout = form !== 'hub' ? gridArena(input, form) : i.mode === 'team' ? teamArena(input) : hubArena(input);
  // Furniture within the map's thing budget (team maps already carry two of everything, mirrored: none there).
  const made = arenaBuild(
    layout,
    kit,
    i.setting,
    rng.fork('build'),
    i.dark,
    i.mode === 'team',
    Math.round(RULES.sizes[i.size].props * (i.mode === 'team' ? 0 : 0.3)),
  );
  const piece = style.piece.charAt(0).toUpperCase() + style.piece.slice(1);
  const name = place ? `${(i.placeName?.trim() || place.name).slice(0, 50)}: ${piece}` : `${style.name} ${i.code}`;
  return { ...made, name, style, place, layout };
}
