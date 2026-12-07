/**
 * The generator's design library, as data: layout patterns (how the areas hang together), design personalities
 * (compact and tactical, open and expansive, made for exploring…), room archetypes (what each space is for) and
 * encounter archetypes (how a fight uses its space). Tune or add entries here; the planner, builder and filler read them.
 */
import type { AreaKind, Role } from './plan';
import type { GenMode } from './rules';

// ---------------------------------------------------------------- layout patterns

export type LayoutId = 'auto' | 'branching' | 'hub' | 'ring' | 'horseshoe' | 'grid' | 'lanes' | 'line';
export const LAYOUT_IDS: readonly LayoutId[] = ['auto', 'branching', 'hub', 'ring', 'horseshoe', 'grid', 'lanes', 'line'];

export const LAYOUTS: Record<LayoutId, { name: string; hint: string; modes: GenMode[] }> = {
  auto: { name: 'Auto', hint: 'Chosen from the mode, the personality and the map code.', modes: [] },
  branching: { name: 'Branching', hint: 'Grows out from the middle in branches, with loops joining some of them.', modes: ['campaign', 'coop'] },
  hub: {
    name: 'Central hub',
    hint: 'A big middle space with wings off it; you keep coming back through the hub.',
    modes: ['campaign', 'coop', 'horde', 'deathmatch'],
  },
  ring: { name: 'Ring', hint: 'Areas round a loop, often round a middle space: every way leads back round.', modes: ['horde', 'deathmatch', 'coop'] },
  horseshoe: {
    name: 'Horseshoe',
    hint: 'A U-shaped route: the far end turns back towards the start, which you can see but not reach early on.',
    modes: ['campaign', 'coop'],
  },
  grid: { name: 'Interconnected', hint: 'A block of areas joined many ways, like a town or a big complex.', modes: ['deathmatch', 'horde', 'campaign'] },
  lanes: { name: 'Three lanes', hint: 'Three routes across the map with crossings between them (good for team games).', modes: ['team', 'deathmatch'] },
  line: { name: 'Line with shortcuts', hint: 'One way from start to exit, folded back on itself, with shortcuts opening back.', modes: ['campaign'] },
};

// ---------------------------------------------------------------- design personalities

export type PersonalityId = 'auto' | 'hybrid' | 'tactical' | 'expansive' | 'explorer' | 'labyrinth' | 'arena';
export const PERSONALITY_IDS: readonly PersonalityId[] = ['auto', 'hybrid', 'tactical', 'expansive', 'explorer', 'labyrinth', 'arena'];

export interface Personality {
  name: string;
  hint: string;
  /** Layouts it prefers (a pick is made from these on Auto). */
  layouts: LayoutId[];
  /** Added to the plot size (smaller plots: more, closer areas). */
  plot: number;
  /** How much of its plot a room takes: added to the usual share. */
  roomShare: number;
  /** Added to the share of extra links (loops). */
  loops: number;
  /** Added to corridor widths. */
  width: number;
  /** Times the usual secrets. */
  secrets: number;
  /** Times the usual enemies. */
  enemies: number;
  /** Times the usual cover outdoors and shapes in rooms. */
  shapes: number;
  /** A bias towards outdoor ground (−1 … 1). */
  outdoor: number;
  /** Encounter weights it favours. */
  encounters: Partial<Record<EncounterId, number>>;
}

export const PERSONALITIES: Record<Exclude<PersonalityId, 'auto'>, Personality> = {
  hybrid: {
    name: 'Hybrid',
    hint: 'A bit of everything: exploring, fights, keys and secrets in balance.',
    layouts: ['branching', 'hub', 'horseshoe', 'line'],
    plot: 0,
    roomShare: 0,
    loops: 0,
    width: 0,
    secrets: 1,
    enemies: 1,
    shapes: 1,
    outdoor: 0,
    encounters: {},
  },
  tactical: {
    name: 'Compact tactical',
    hint: 'Short routes, many crossings, frequent close fights and plenty of cover.',
    layouts: ['grid', 'hub', 'lanes'],
    plot: -3,
    roomShare: -0.1,
    loops: 0.2,
    width: 0,
    secrets: 0.7,
    enemies: 1.1,
    shapes: 1.5,
    outdoor: -0.3,
    encounters: { surprise: 2, pressure: 2, crossfire: 1.5 },
  },
  expansive: {
    name: 'Expansive combat',
    hint: 'Big spaces, long sightlines, height changes and open ground to move through.',
    layouts: ['hub', 'ring', 'grid'],
    plot: 2,
    roomShare: 0.25,
    loops: 0.1,
    width: 1,
    secrets: 0.8,
    enemies: 1.15,
    shapes: 1.2,
    outdoor: 0.4,
    encounters: { open: 2.5, elevated: 2, crossfire: 1.5, waves: 1.5 },
  },
  explorer: {
    name: 'Exploration-heavy',
    hint: 'Interconnected places, hidden branches, shortcuts back, secrets and landmarks.',
    layouts: ['horseshoe', 'branching', 'line'],
    plot: 0,
    roomShare: 0,
    loops: 0.15,
    width: 0,
    secrets: 1.8,
    enemies: 0.8,
    shapes: 1,
    outdoor: 0,
    encounters: { surprise: 1.5, secret: 3, ambush: 1.5 },
  },
  labyrinth: {
    name: 'Industrial labyrinth',
    hint: 'Narrow maintenance ways between large machine halls, on several levels.',
    layouts: ['grid', 'line', 'branching'],
    plot: -2,
    roomShare: -0.2,
    loops: 0.1,
    width: -1,
    secrets: 1.2,
    enemies: 1,
    shapes: 1.3,
    outdoor: -0.6,
    encounters: { pressure: 2.5, elevated: 1.5, surprise: 1.5 },
  },
  arena: {
    name: 'Arena-focused',
    hint: 'Large fighting spaces with several ways in, supplies placed to keep you moving.',
    layouts: ['ring', 'hub'],
    plot: 1,
    roomShare: 0.3,
    loops: 0.3,
    width: 1,
    secrets: 0.6,
    enemies: 1.25,
    shapes: 1.2,
    outdoor: 0.2,
    encounters: { open: 3, waves: 2.5, crossfire: 2 },
  },
};

/** Two personalities mixed ("tactical+explorer"): the numbers averaged, the layouts and encounters pooled. */
export function personalityOf(id: string): Personality {
  const ids = String(id || 'hybrid')
    .split('+')
    .map((s) => s.trim())
    .filter((s): s is Exclude<PersonalityId, 'auto'> => s in PERSONALITIES);
  const list = (ids.length ? ids : ['hybrid' as const]).map((k) => PERSONALITIES[k]);
  if (list.length === 1) return list[0];
  const avg = (k: 'plot' | 'roomShare' | 'loops' | 'width' | 'secrets' | 'enemies' | 'shapes' | 'outdoor') => list.reduce((s, p) => s + p[k], 0) / list.length;
  const encounters: Partial<Record<EncounterId, number>> = {};
  for (const p of list) for (const [k, v] of Object.entries(p.encounters)) encounters[k as EncounterId] = Math.max(encounters[k as EncounterId] ?? 0, v ?? 0);
  return {
    name: list.map((p) => p.name).join(' + '),
    hint: list.map((p) => p.hint).join(' '),
    layouts: [...new Set(list.flatMap((p) => p.layouts))],
    plot: Math.round(avg('plot')),
    roomShare: avg('roomShare'),
    loops: avg('loops'),
    width: Math.round(avg('width')),
    secrets: avg('secrets'),
    enemies: avg('enemies'),
    shapes: avg('shapes'),
    outdoor: avg('outdoor'),
    encounters,
  };
}

// ---------------------------------------------------------------- encounter archetypes

export type EncounterId = 'surprise' | 'ambush' | 'holdout' | 'open' | 'pressure' | 'elevated' | 'crossfire' | 'boss' | 'waves' | 'secret';

/** Where a squad stands: far from the way in, spread out, round the sides, up high, hidden, in a line down the room. */
export type Placement = 'far' | 'spread' | 'flanks' | 'high' | 'hidden' | 'line' | 'centre' | 'doors';

export interface Encounter {
  name: string;
  note: string;
  /** The squad, in placing order: common, tough (or heavy), ranged. */
  squad: ('common' | 'tough' | 'ranged')[];
  placement: Placement;
  /** Usual weight; personalities and rooms change it. */
  weight: number;
  /** Needs: a big room, a balcony or dais, a long room. */
  needs?: 'big' | 'high' | 'long';
}

export const ENCOUNTERS: Record<EncounterId, Encounter> = {
  surprise: {
    name: 'Small surprise',
    note: 'One or two enemies out of sight of the doorway, round a corner.',
    squad: ['common', 'tough'],
    placement: 'flanks',
    weight: 2,
  },
  ambush: {
    name: 'Ambush from all sides',
    note: 'Hidden enemies appear on several sides when the key is taken or the room is entered.',
    squad: ['common', 'common', 'tough', 'common'],
    placement: 'hidden',
    weight: 1,
  },
  holdout: {
    name: 'Holdout',
    note: 'Enemies come in through the doorways while the player holds the room, with cover in the middle.',
    squad: ['common', 'common', 'common', 'tough'],
    placement: 'doors',
    weight: 1,
    needs: 'big',
  },
  open: {
    name: 'Open battle',
    note: 'A mixed group spread round a large space: room to strafe and circle.',
    squad: ['common', 'common', 'ranged', 'tough', 'common', 'ranged'],
    placement: 'spread',
    weight: 2,
    needs: 'big',
  },
  pressure: {
    name: 'Corridor pressure',
    note: 'Enemies down the length of a long, narrow space, coming at the player.',
    squad: ['common', 'common', 'common', 'tough'],
    placement: 'line',
    weight: 1.5,
    needs: 'long',
  },
  elevated: {
    name: 'Attack from above',
    note: 'Ranged enemies on a balcony or a raised floor, melee ones below.',
    squad: ['ranged', 'ranged', 'common'],
    placement: 'high',
    weight: 2,
    needs: 'high',
  },
  crossfire: {
    name: 'Crossfire',
    note: 'Two ranged groups on opposite sides of the room.',
    squad: ['ranged', 'common', 'ranged', 'common'],
    placement: 'flanks',
    weight: 1.5,
  },
  boss: { name: 'Boss', note: 'The boss in the middle of the biggest room, with an escort.', squad: ['tough', 'common'], placement: 'centre', weight: 0 },
  waves: {
    name: 'Two waves',
    note: 'A first group, and a second that appears when the first one’s leader falls.',
    squad: ['common', 'tough', 'common', 'ranged', 'common'],
    placement: 'spread',
    weight: 1,
    needs: 'big',
  },
  secret: {
    name: 'Guarded reward',
    note: 'An optional room off the way with a tough guard and a good reward.',
    squad: ['tough', 'common'],
    placement: 'far',
    weight: 0,
  },
};

// ---------------------------------------------------------------- room archetypes

export type Family = 'combat' | 'exploration' | 'traversal' | 'objective' | 'architecture';
export type Shape = 'pillars' | 'dais' | 'pit' | 'cut' | 'balcony' | 'none';

export interface RoomArchetype {
  name: string;
  family: Family;
  /** The jobs it fits, and the kinds of ground. */
  roles: Role[];
  kinds: AreaKind[];
  /** Shapes it likes, in order. */
  shapes: Shape[];
  /** Encounters it suits. */
  encounters: EncounterId[];
  /** Light, added to the area's own (contrast). */
  light: number;
  /** Has a staged scene (props telling what happened, with a note). */
  scene: boolean;
  /** Ceiling: 'low', 'room', 'tall'. */
  height: 'low' | 'room' | 'tall';
}

export const ROOM_ARCHETYPES: Record<string, RoomArchetype> = {
  // Combat spaces.
  encounter: {
    name: 'Encounter room',
    family: 'combat',
    roles: ['path'],
    kinds: ['room'],
    shapes: ['cut', 'pillars'],
    encounters: ['surprise', 'crossfire'],
    light: 0,
    scene: false,
    height: 'room',
  },
  arena: {
    name: 'Combat arena',
    family: 'combat',
    roles: ['hub', 'path', 'mid'],
    kinds: ['room', 'yard'],
    shapes: ['pillars', 'dais', 'balcony'],
    encounters: ['open', 'waves', 'elevated'],
    light: 5,
    scene: false,
    height: 'tall',
  },
  multilevel: {
    name: 'Multi-level hall',
    family: 'combat',
    roles: ['hub', 'path', 'mid'],
    kinds: ['room'],
    shapes: ['balcony', 'pit', 'dais'],
    encounters: ['elevated', 'crossfire', 'open'],
    light: 0,
    scene: false,
    height: 'tall',
  },
  defence: {
    name: 'Defensive position',
    family: 'combat',
    roles: ['path', 'base'],
    kinds: ['room'],
    shapes: ['dais', 'pillars'],
    encounters: ['holdout', 'crossfire'],
    light: 0,
    scene: false,
    height: 'room',
  },
  ambush: {
    name: 'Ambush room',
    family: 'combat',
    roles: ['key', 'path'],
    kinds: ['room', 'cave'],
    shapes: ['pillars', 'cut'],
    encounters: ['ambush', 'surprise'],
    light: -10,
    scene: false,
    height: 'room',
  },
  boss: {
    name: 'Boss arena',
    family: 'combat',
    roles: ['boss'],
    kinds: ['room', 'cave'],
    shapes: ['dais', 'pillars'],
    encounters: ['boss'],
    light: -5,
    scene: false,
    height: 'tall',
  },
  longrange: {
    name: 'Long-range ground',
    family: 'combat',
    roles: ['path', 'hub', 'mid'],
    kinds: ['yard'],
    shapes: ['none'],
    encounters: ['elevated', 'open', 'crossfire'],
    light: 0,
    scene: false,
    height: 'tall',
  },
  // Exploration spaces.
  overlook: {
    name: 'Observation room',
    family: 'exploration',
    roles: ['path', 'side'],
    kinds: ['room'],
    shapes: ['dais', 'balcony'],
    encounters: ['surprise'],
    light: 5,
    scene: true,
    height: 'room',
  },
  storage: {
    name: 'Storage',
    family: 'exploration',
    roles: ['side', 'path'],
    kinds: ['room'],
    shapes: ['cut', 'none'],
    encounters: ['surprise', 'secret'],
    light: -8,
    scene: true,
    height: 'low',
  },
  story: {
    name: 'Story room',
    family: 'exploration',
    roles: ['side', 'path'],
    kinds: ['room', 'cave'],
    shapes: ['none', 'cut'],
    encounters: ['surprise'],
    light: -4,
    scene: true,
    height: 'room',
  },
  maintenance: {
    name: 'Maintenance space',
    family: 'exploration',
    roles: ['side'],
    kinds: ['room'],
    shapes: ['cut'],
    encounters: ['pressure', 'surprise'],
    light: -12,
    scene: true,
    height: 'low',
  },
  chamber: {
    name: 'Ruined chamber',
    family: 'exploration',
    roles: ['side', 'path'],
    kinds: ['room', 'cave'],
    shapes: ['pit', 'pillars'],
    encounters: ['surprise', 'secret'],
    light: -6,
    scene: true,
    height: 'room',
  },
  // Traversal spaces.
  junction: {
    name: 'Intersection',
    family: 'traversal',
    roles: ['path'],
    kinds: ['room'],
    shapes: ['pillars', 'none'],
    encounters: ['crossfire', 'surprise'],
    light: 0,
    scene: false,
    height: 'room',
  },
  atrium: {
    name: 'Atrium',
    family: 'traversal',
    roles: ['hub', 'mid'],
    kinds: ['room'],
    shapes: ['balcony', 'pit', 'pillars'],
    encounters: ['elevated', 'open'],
    light: 10,
    scene: false,
    height: 'tall',
  },
  tunnel: {
    name: 'Tunnels',
    family: 'traversal',
    roles: ['path', 'side'],
    kinds: ['cave'],
    shapes: ['none'],
    encounters: ['pressure', 'surprise'],
    light: -8,
    scene: false,
    height: 'room',
  },
  // Objective spaces.
  keyroom: {
    name: 'Key room',
    family: 'objective',
    roles: ['key'],
    kinds: ['room', 'cave', 'yard'],
    shapes: ['dais'],
    encounters: ['ambush'],
    light: 6,
    scene: true,
    height: 'room',
  },
  checkpoint: {
    name: 'Checkpoint',
    family: 'objective',
    roles: ['path'],
    kinds: ['room'],
    shapes: ['pillars', 'cut'],
    encounters: ['holdout', 'crossfire'],
    light: 4,
    scene: true,
    height: 'room',
  },
  control: {
    name: 'Control room',
    family: 'objective',
    roles: ['side', 'path'],
    kinds: ['room'],
    shapes: ['dais'],
    encounters: ['surprise', 'crossfire'],
    light: 4,
    scene: true,
    height: 'room',
  },
  extraction: {
    name: 'Exit area',
    family: 'objective',
    roles: ['exit'],
    kinds: ['room', 'yard', 'cave'],
    shapes: ['dais', 'none'],
    encounters: ['waves', 'open', 'holdout'],
    light: 12,
    scene: false,
    height: 'tall',
  },
  spawn: {
    name: 'Start area',
    family: 'objective',
    roles: ['start', 'base'],
    kinds: ['room', 'yard', 'cave'],
    shapes: ['none', 'pillars'],
    encounters: [],
    light: 10,
    scene: false,
    height: 'room',
  },
  // Architectural spaces.
  courtyard: {
    name: 'Courtyard',
    family: 'architecture',
    roles: ['hub', 'path', 'mid', 'side'],
    kinds: ['yard'],
    shapes: ['none'],
    encounters: ['open', 'crossfire'],
    light: 0,
    scene: false,
    height: 'tall',
  },
  hall: {
    name: 'Industrial hall',
    family: 'architecture',
    roles: ['hub', 'path', 'mid'],
    kinds: ['room'],
    shapes: ['pillars', 'balcony'],
    encounters: ['open', 'elevated', 'pressure'],
    light: 0,
    scene: false,
    height: 'tall',
  },
  cavern: {
    name: 'Underground cavern',
    family: 'architecture',
    roles: ['hub', 'path', 'side', 'mid'],
    kinds: ['cave'],
    shapes: ['none'],
    encounters: ['open', 'surprise', 'elevated'],
    light: -4,
    scene: false,
    height: 'tall',
  },
};

/** Area kinds horde arenas are built from, by setting (the arena archetypes). */
export const HORDE_ARENAS: { name: string; layout: LayoutId; setting: string }[] = [
  { name: 'Ring arena', layout: 'ring', setting: 'arena' },
  { name: 'Multi-level hall', layout: 'hub', setting: 'indoor' },
  { name: 'Industrial compound', layout: 'grid', setting: 'mixed' },
  { name: 'Courtyard', layout: 'ring', setting: 'fortress' },
  { name: 'Warehouse', layout: 'hub', setting: 'indoor' },
  { name: 'Underground chamber', layout: 'hub', setting: 'caves' },
  { name: 'Survival complex', layout: 'grid', setting: 'town' },
];
