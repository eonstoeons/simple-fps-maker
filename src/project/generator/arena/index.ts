/**
 * ARENA: arena maps for game packs and scripts. generateArena makes a deathmatch, team or horde map for a theme, and
 * optionally reinterprets a campaign place for the mode ("St. Norovawick Hospital" -> its courtyard as an arena): the
 * place's rooms, textures and landmarks on a layout built for the mode, never the campaign map's geometry.
 */
import type { Difficulty } from '../../types';
import type { SizeId } from '../rules';
import { DEFAULT_CONTEXT, generateMap, type GenContext, type GenOptions, type GenResult } from '../index';
import type { ArenaMode } from './layouts';

export { ARENA_STYLES, styleById, type ArenaStyle } from './styles';
export { arenaSetup, type ArenaSetup } from './setup';
export type { ArenaMode } from './layouts';

/** What a game pack (or a script) asks for. */
export interface ArenaRequest {
  mode: ArenaMode;
  theme: string;
  /** The map code (the seed): the same request and code make the same map. */
  code: string;
  size?: SizeId;
  /** A place kind id (places.ts), or a campaign's place: its kind, and its proper name for the map's name. */
  place?: string | { kind: string; name?: string; theme?: string };
  music?: boolean;
  difficulty?: Difficulty;
  /** Deathmatch and team: monsters too. */
  monsters?: boolean;
  /** Horde: a survival style (horde.ts), or 'auto'. */
  hordeStyle?: string;
  /** Anything else generateMap takes. */
  options?: Partial<GenOptions>;
}

/** Make an arena map: the same result generateMap gives (never use one with ok === false). */
export function generateArena(req: ArenaRequest, ctx: GenContext = DEFAULT_CONTEXT): GenResult {
  const place = typeof req.place === 'string' ? req.place : req.place?.kind;
  const placeName = typeof req.place === 'object' ? req.place.name : undefined;
  return generateMap(
    {
      ...req.options,
      mode: req.mode,
      theme: req.theme,
      code: req.code,
      ...(req.size ? { size: req.size } : {}),
      ...(place ? { place } : {}),
      ...(placeName ? { placeName } : {}),
      ...(req.music !== undefined ? { music: req.music } : {}),
      ...(req.difficulty ? { difficulty: req.difficulty } : {}),
      ...(req.monsters !== undefined ? { monsters: req.monsters } : {}),
      ...(req.hordeStyle ? { hordeStyle: req.hordeStyle } : {}),
    },
    ctx,
  );
}
