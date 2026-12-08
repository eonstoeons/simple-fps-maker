/**
 * ARENA: arena styles. Each is an architecture (what the middle is, what rings it, how high it goes, how much stands in
 * the way) that suits some themes and some campaign places. The textures come from the theme (and the place's own
 * rooms), so a hospital's courtyard looks like the hospital; the style decides the shape.
 */
import type { PlaceKind } from '../places';

export type HubShape = 'rect' | 'octagon' | 'round' | 'cross';
export type Belt = 'rooms' | 'yard' | 'split';
export type Core = 'tower' | 'dais' | 'bowl' | 'pillars';
/**
 * The arena's form: a hub (a middle with a belt of rooms or ground round it; on team maps, three lanes between the
 * bases), or a grid of blocks: a warren of rooms and halls, streets round solid blocks, or terraces a step apart.
 */
export type ArenaForm = 'hub' | 'warren' | 'blocks' | 'terraces';

export interface ArenaStyle {
  id: string;
  /** Plain words, shown in the map's name: "Factory floor". */
  name: string;
  /** What the middle of a place becomes ("courtyard", "atrium"): "Overrun hospital: Courtyard". */
  piece: string;
  themes: string[];
  /** Open to the sky: the middle, the ring of rooms or ground round it, the outer loop. */
  hubSky: boolean;
  beltSky: boolean;
  ringSky: boolean;
  shapes: HubShape[];
  belts: Belt[];
  cores: Core[];
  /** Chance of a raised walkway along each wall of the middle without doorways. */
  gallery: number;
  /** Solid cover pieces per 100 open cells of the middle. */
  cover: number;
  /** Chance of an outer loop round everything. */
  ring: number;
  /** The forms it is built in (one from the code; a form listed twice comes twice as often). */
  forms: ArenaForm[];
}

// prettier-ignore
export const ARENA_STYLES: readonly ArenaStyle[] = [
  { id: 'foundry', name: 'Factory floor', piece: 'factory floor', themes: ['industrial'], hubSky: false, beltSky: false, ringSky: false, shapes: ['rect', 'cross'], belts: ['rooms', 'split'], cores: ['tower', 'dais'], gallery: 0.7, cover: 2.4, ring: 0.8, forms: ['hub', 'warren', 'terraces'] },
  { id: 'labs', name: 'Research labs', piece: 'lab hub', themes: ['scifi', 'horror'], hubSky: false, beltSky: false, ringSky: false, shapes: ['octagon', 'rect'], belts: ['rooms'], cores: ['dais', 'pillars', 'tower'], gallery: 0.45, cover: 1.7, ring: 0.9, forms: ['hub', 'warren', 'warren'] },
  { id: 'compound', name: 'Military compound', piece: 'compound yard', themes: ['military'], hubSky: true, beltSky: true, ringSky: true, shapes: ['rect', 'octagon'], belts: ['yard', 'split'], cores: ['tower', 'dais'], gallery: 0.35, cover: 2.6, ring: 0.7, forms: ['blocks', 'hub', 'terraces'] },
  { id: 'plaza', name: 'City plaza', piece: 'plaza', themes: ['urban', 'zombie'], hubSky: true, beltSky: true, ringSky: true, shapes: ['round', 'octagon', 'rect'], belts: ['yard', 'split'], cores: ['dais', 'bowl', 'pillars'], gallery: 0.3, cover: 2.1, ring: 0.6, forms: ['blocks', 'blocks', 'hub'] },
  { id: 'bunker', name: 'Underground bunker', piece: 'command hub', themes: ['military', 'horror', 'postapoc'], hubSky: false, beltSky: false, ringSky: false, shapes: ['cross', 'rect'], belts: ['rooms'], cores: ['pillars', 'dais'], gallery: 0.25, cover: 1.9, ring: 1, forms: ['warren', 'hub'] },
  { id: 'ruins', name: 'Temple ruins', piece: 'sunken court', themes: ['ancient'], hubSky: true, beltSky: true, ringSky: true, shapes: ['round', 'octagon', 'cross'], belts: ['yard', 'split'], cores: ['bowl', 'dais', 'pillars'], gallery: 0.5, cover: 2.4, ring: 0.5, forms: ['terraces', 'hub', 'blocks'] },
  { id: 'courtyard', name: 'Castle courtyard', piece: 'courtyard', themes: ['fantasy'], hubSky: true, beltSky: false, ringSky: false, shapes: ['rect', 'octagon'], belts: ['rooms', 'split'], cores: ['dais', 'tower'], gallery: 0.75, cover: 1.6, ring: 0.6, forms: ['hub', 'warren', 'terraces'] },
  { id: 'clearing', name: 'Forest clearing', piece: 'clearing', themes: ['wilderness', 'prehistoric'], hubSky: true, beltSky: true, ringSky: true, shapes: ['round'], belts: ['yard'], cores: ['dais', 'pillars', 'bowl'], gallery: 0.3, cover: 3, ring: 0.4, forms: ['terraces', 'blocks', 'hub'] },
  { id: 'mall', name: 'Shopping centre', piece: 'atrium', themes: ['zombie', 'urban'], hubSky: false, beltSky: false, ringSky: false, shapes: ['rect', 'octagon'], belts: ['rooms'], cores: ['dais', 'pillars'], gallery: 0.9, cover: 1.4, ring: 0.7, forms: ['warren', 'hub'] },
  { id: 'inferno', name: 'Hell pit', piece: 'pit', themes: ['hell'], hubSky: true, beltSky: false, ringSky: true, shapes: ['round', 'cross', 'octagon'], belts: ['yard', 'rooms'], cores: ['bowl', 'tower'], gallery: 0.5, cover: 2, ring: 0.8, forms: ['terraces', 'hub', 'blocks'] },
  { id: 'station', name: 'Space station', piece: 'core ring', themes: ['scifi'], hubSky: false, beltSky: false, ringSky: false, shapes: ['octagon', 'cross'], belts: ['rooms'], cores: ['tower', 'dais'], gallery: 0.5, cover: 1.6, ring: 1, forms: ['hub', 'warren'] },
  { id: 'settlement', name: 'Scrap settlement', piece: 'market', themes: ['postapoc', 'zombie'], hubSky: true, beltSky: true, ringSky: true, shapes: ['rect', 'round'], belts: ['yard'], cores: ['tower', 'dais'], gallery: 0.3, cover: 2.7, ring: 0.5, forms: ['blocks', 'hub'] },
  { id: 'square', name: 'Frontier square', piece: 'town square', themes: ['western'], hubSky: true, beltSky: true, ringSky: true, shapes: ['rect', 'cross'], belts: ['yard', 'split'], cores: ['dais', 'tower'], gallery: 0.4, cover: 2.2, ring: 0.5, forms: ['blocks', 'hub', 'terraces'] },
];

export const styleById = (id: string | undefined): ArenaStyle | undefined => ARENA_STYLES.find((s) => s.id === id);

/** Words in a place kind's id that say which arena it becomes. */
const PLACE_WORDS: [RegExp, string][] = [
  [/hospital|asylum|clinic|lab|research|school|hotel|office|government|ai_core|colony/, 'labs'],
  [/mall|market|transit|airport|train_station|subway/, 'mall'],
  [/prison|base|camp|depot|border|naval|hangar|arctic|outpost/, 'compound'],
  [/bunker|vault|shelter|mine|dungeon|tomb|hold|sewer|water_treatment|parking/, 'bunker'],
  [/factory|foundry|refinery|plant|power|chemical|warehouse|rail|construction/, 'foundry'],
  [/station|starship|ship/, 'station'],
  [/temple|pyramid|necropolis|buried|citadel|palace|excavation|harbour|dig_site/, 'ruins'],
  [/castle|keep|tower|cathedral|monastery|walled|fort/, 'courtyard'],
  [/suburb|downtown|rooftops|megacity|apartment|quarantine|city/, 'plaza'],
  [/settlement|survivor|scrap|highway|fallout|wasteland/, 'settlement'],
  [/frontier|ranch|mining_town|rail_station|saloon/, 'square'],
  [/jungle|valley|nesting|delta|forest|farm|village|cave_tribe|alien_world|park/, 'clearing'],
];

/** The arena style for a theme (and a place, when the arena reinterprets one), from the code's choice `pick`. */
export function styleFor(theme: string, place: PlaceKind | null, pick: <T>(list: readonly T[]) => T): ArenaStyle {
  if (place) {
    const hit = PLACE_WORDS.find(([re]) => re.test(place.id));
    const s = hit ? styleById(hit[1]) : undefined;
    if (s) return s;
  }
  const own = ARENA_STYLES.filter((s) => s.themes.includes(theme));
  if (own.length) return pick(own);
  // A theme with no style of its own (a pack theme): any, from the code.
  return pick(ARENA_STYLES);
}
