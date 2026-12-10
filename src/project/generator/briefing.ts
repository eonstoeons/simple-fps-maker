/**
 * What a mission brief (brief.ts) changes in a generated map, as tables: the place's condition (intact … ruined,
 * reclaimed) changes the light and the dressing (decay, debris, overgrowth); the atmosphere (calm … siege) changes the
 * light, how many fights and quiet rooms there are and which encounters are favoured; combat and exploration scale the
 * enemies and the secrets; the enemy list limits the creatures. The story parts (documents, people, the ending, the
 * objective) are placed by populate.ts and turned into story items by index.ts, with ids stable from the brief.
 */
import type { Atmosphere, MissionBrief, PlaceCondition } from './brief';
import type { EncounterId } from './archetypes';
import { foesByIds, type Foe } from './catalog';

export interface BriefTune {
  /** Added to every room's light. */
  light: number;
  /** Fog added (0–100). */
  fog: number;
  /** Times the usual enemies. */
  enemies: number;
  /** Share of the rooms on the way that hold nobody (the usual is 0.25). */
  quiet: number;
  /** Times the usual secrets. */
  secrets: number;
  /** Encounter weights (times the usual). */
  encounters: Partial<Record<EncounterId, number>>;
  /** Dressing props for the place's condition (floor and wall details), and how many per room. */
  decay: string[];
  decayPerRoom: number;
  /** Bodies, bones and blood left out of staged scenes (an intact place, before anything happened). */
  noBodies: boolean;
  /** Extra lamps per room. */
  lamps: number;
  /** Creature ids allowed (empty: the theme's). */
  foes: string[];
  /** DESC: creature ids never placed, and the creatures placed instead (any theme's). Absent: as before. */
  avoid?: string[];
  prefer?: Foe[];
}

const CONDITION: Record<PlaceCondition, Pick<BriefTune, 'light' | 'decay' | 'decayPerRoom' | 'noBodies' | 'lamps'>> = {
  intact: { light: 6, decay: [], decayPerRoom: 0, noBodies: true, lamps: 1 },
  early: { light: 0, decay: ['blood_splat', 'scattered_papers', 'table_overturned', 'suitcase', 'footprints_bloody'], decayPerRoom: 1, noBodies: false, lamps: 0 },
  damaged: { light: -5, decay: ['debris_scatter', 'cracks_floor', 'bullet_holes', 'shattered_glass', 'blood_splat', 'scorch_mark'], decayPerRoom: 2, noBodies: false, lamps: 0 },
  ruined: {
    light: -10,
    decay: ['debris_scatter', 'cracks_floor', 'ceiling_debris', 'broken_plaster', 'shattered_glass', 'puddle', 'moss_floor', 'leak_stain'],
    decayPerRoom: 3,
    noBodies: false,
    lamps: 0,
  },
  reclaimed: { light: -2, decay: ['moss_floor', 'ivy_wall', 'grass_patch', 'roots_floor', 'mushrooms', 'moss_wall'], decayPerRoom: 2, noBodies: false, lamps: 0 },
};

const ATMOSPHERE: Record<Atmosphere, Pick<BriefTune, 'light' | 'fog' | 'enemies' | 'quiet' | 'encounters'>> = {
  calm: { light: 8, fog: -10, enemies: 0.6, quiet: 0.45, encounters: { surprise: 2, secret: 1.5 } },
  tense: { light: 0, fog: 0, enemies: 1, quiet: 0.3, encounters: { surprise: 1.5, ambush: 1.3 } },
  dread: { light: -12, fog: 15, enemies: 0.8, quiet: 0.4, encounters: { ambush: 2, surprise: 2, open: 0.5, waves: 0.6 } },
  action: { light: 4, fog: -5, enemies: 1.3, quiet: 0.12, encounters: { open: 2, crossfire: 1.5, waves: 1.5, elevated: 1.5 } },
  siege: { light: -2, fog: 5, enemies: 1.2, quiet: 0.15, encounters: { holdout: 3, waves: 2, crossfire: 1.5 } },
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** The tuning a brief asks for (null without a brief: the map is made exactly as before). */
export function briefTune(b: MissionBrief | undefined): BriefTune | null {
  if (!b) return null;
  const c = CONDITION[b.condition ?? 'damaged'] ?? CONDITION.damaged;
  const a = ATMOSPHERE[b.atmosphere ?? 'tense'] ?? ATMOSPHERE.tense;
  const combat = typeof b.combat === 'number' ? clamp(b.combat, 0, 1) : 0.5;
  const explore = typeof b.exploration === 'number' ? clamp(b.exploration, 0, 1) : 0.5;
  return {
    light: c.light + a.light,
    fog: a.fog,
    enemies: a.enemies * (0.6 + 0.8 * combat),
    quiet: clamp(a.quiet + (0.5 - combat) * 0.2, 0.05, 0.6),
    secrets: 0.5 + 1.5 * explore,
    encounters: a.encounters,
    decay: c.decay,
    decayPerRoom: c.decayPerRoom,
    noBodies: c.noBodies,
    lamps: c.lamps,
    foes: (b.enemies ?? []).filter((x) => typeof x === 'string' && !!x),
    ...(b.avoidFoes?.length ? { avoid: b.avoidFoes.filter((x) => typeof x === 'string') } : {}),
    ...(b.preferFoes?.length ? { prefer: foesByIds(b.preferFoes) } : {}),
  };
}

/** Scene props that show death (left out of an intact place). */
export const BODY_PROPS = /body|bones|blood|corpse|skull|grave|coffin|bag/;

/** A brief's part made safe for an id: lower case letters, digits and underscores. */
export function idPart(s: string): string {
  return (
    String(s ?? '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'x'
  );
}

/** The fields of a brief that change how the map is built and played (its words do not move a wall). */
export function briefKey(b: MissionBrief): string {
  return JSON.stringify([
    b.placeKind ?? '',
    b.spaces ?? [],
    b.condition ?? '',
    b.atmosphere ?? '',
    b.combat ?? '',
    b.exploration ?? '',
    b.enemies ?? [],
    (b.documents ?? []).length,
    (b.characters ?? []).filter((c) => c.friendly).length,
    // DESC: only when a description changed the enemies (older briefs keep their key, so their maps).
    ...(b.avoidFoes?.length || b.preferFoes?.length ? [b.avoidFoes ?? [], b.preferFoes ?? []] : []),
  ]);
}
