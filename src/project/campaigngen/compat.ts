/**
 * The compatibility and world-rules engine. Every element of a world (a place, a group, a creature, a threat, a kind
 * of document, a weapon) declares what it needs ("electricity", "magic", "dinosaurs"…); the world provides tags from
 * its era's technology, its genres and the bridge that explains why two genres share it. An element is
 * - ok: the world provides everything it needs;
 * - explained: the bridge provides what is missing (the reason is the bridge's text);
 * - rejected: nothing explains it, so it is left out (and the reason is kept for the bible view).
 */
import type { Rng } from '../../music/rng';
import type { DocKind } from '../story';
import { WORLDS } from './worlddata';
import type { Bridge, CompatFinding, CompatKind, GenreId, Tag, TechLevel, World } from './types';

/** What each technology level provides (each includes the ones before it). */
const TECH_STEPS: [TechLevel, Tag[]][] = [
  ['stone', ['fire', 'spears', 'bows']],
  ['bronze', ['writing', 'bronze', 'boats', 'wheels']],
  ['iron', ['iron', 'crossbows', 'stone-castles']],
  ['black-powder', ['black-powder', 'printing', 'muskets']],
  ['steam', ['firearms', 'rail', 'telegraph', 'photography', 'steam-engines']],
  ['modern', ['electricity', 'radio', 'motor', 'computers', 'networks', 'video', 'aircraft', 'genetics', 'audio-recording']],
  ['near-future', ['robots', 'ai', 'drones']],
  ['far-future', ['spaceflight', 'energy-weapons', 'holograms', 'cryo']],
];

export function techProvides(level: TechLevel): Tag[] {
  const out: Tag[] = [];
  for (const [l, tags] of TECH_STEPS) {
    out.push(...tags);
    if (l === level) break;
  }
  return out;
}

/** The tags a world provides on its own (era and primary genre), and with its bridge. */
export function baseProvides(w: Pick<World, 'tech' | 'primary'>): Set<Tag> {
  return new Set([...techProvides(w.tech.level), ...WORLDS[w.primary].provides, ...w.tech.provides]);
}
export function allProvides(w: Pick<World, 'tech' | 'primary' | 'secondary' | 'bridge'>): Set<Tag> {
  const s = baseProvides(w);
  if (w.bridge) {
    for (const t of w.bridge.provides) s.add(t);
    if (w.secondary) for (const t of WORLDS[w.secondary].provides) s.add(t);
  }
  return s;
}

/** Judge one element against a world. */
export function checkElement(
  w: Pick<World, 'tech' | 'primary' | 'secondary' | 'bridge'>,
  element: string,
  kind: CompatKind,
  needs: readonly Tag[] = [],
): CompatFinding {
  const base = baseProvides(w);
  const missing = needs.filter((t) => !base.has(t));
  if (!missing.length) return { element, kind, verdict: 'ok', reason: needs.length ? `The world has ${needs.join(', ')}.` : 'Fits the world.' };
  const all = allProvides(w);
  const still = missing.filter((t) => !all.has(t));
  if (!still.length && w.bridge) return { element, kind, verdict: 'explained', reason: `${cap(missing.join(', '))}: ${w.bridge.text}` };
  return { element, kind, verdict: 'rejected', reason: `Needs ${still.join(', ')}, which this world does not have.` };
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

// ---------------------------------------------------------------- documents

/** What each kind of document needs; kinds left out need nothing. */
export const DOC_NEEDS: Partial<Record<DocKind, Tag[]>> = {
  email: ['networks'],
  computer: ['computers'],
  video: ['video'],
  footage: ['video'],
  audio: ['audio-recording'],
  radio: ['radio'],
  hologram: ['holograms'],
  newspaper: ['printing'],
  photo: ['photography'],
  research: ['printing'],
  classified: ['printing'],
  military: ['printing'],
  security: ['printing'],
  incident: ['printing'],
  personnel: ['printing'],
  briefing: ['printing'],
  lab: ['printing'],
  schematic: ['printing'],
  blueprint: ['printing'],
  medical: ['writing'],
  letter: ['writing'],
  journal: ['writing'],
  diary: ['writing'],
  note: ['writing'],
  logbook: ['writing'],
  field: ['writing'],
  evidence: ['writing'],
  transcript: ['writing'],
  map: ['writing'],
  scroll: ['writing'],
  charter: ['writing'],
  codex: ['writing'],
};

/** A stand-in for a kind of document the world cannot have (an email in a castle becomes a letter). */
const DOC_FALLBACK: Partial<Record<DocKind, DocKind[]>> = {
  email: ['letter', 'note'],
  computer: ['note', 'logbook'],
  video: ['transcript', 'journal'],
  footage: ['transcript', 'journal'],
  audio: ['journal', 'transcript'],
  radio: ['letter', 'note'],
  hologram: ['codex', 'scroll'],
  newspaper: ['letter', 'charter'],
  photo: ['map', 'note'],
  research: ['journal', 'scroll'],
  classified: ['letter', 'scroll'],
  military: ['letter', 'scroll'],
  security: ['logbook', 'note'],
  incident: ['logbook', 'note'],
  personnel: ['charter', 'letter'],
  briefing: ['letter', 'scroll'],
  lab: ['field', 'journal'],
  schematic: ['map', 'scroll'],
  blueprint: ['map', 'scroll'],
  medical: ['journal', 'fragment'],
  letter: ['tablet', 'fragment'],
  journal: ['tablet', 'fragment'],
  diary: ['tablet', 'fragment'],
  note: ['fragment', 'tablet'],
  logbook: ['tablet', 'fragment'],
  field: ['tablet', 'fragment'],
  evidence: ['fragment'],
  transcript: ['fragment', 'tablet'],
  map: ['tablet'],
  scroll: ['tablet', 'fragment'],
  charter: ['tablet', 'fragment'],
  codex: ['tablet', 'fragment'],
};

export function docKindFits(w: Pick<World, 'tech' | 'primary' | 'secondary' | 'bridge'>, kind: DocKind): boolean {
  const all = allProvides(w);
  return (DOC_NEEDS[kind] ?? []).every((t) => all.has(t));
}

/** The kind itself when the world can have it, else the nearest kind it can. */
export function fitDocKind(w: Pick<World, 'tech' | 'primary' | 'secondary' | 'bridge'>, kind: DocKind): DocKind {
  if (docKindFits(w, kind)) return kind;
  for (const k of DOC_FALLBACK[kind] ?? []) if (docKindFits(w, k)) return k;
  return 'fragment';
}

// ---------------------------------------------------------------- weapons (gameplay)

/** Weapon families and what they need. */
export const WEAPON_NEEDS: { family: string; needs: Tag[] }[] = [
  { family: 'Blades and clubs', needs: [] },
  { family: 'Bows and spears', needs: [] },
  { family: 'Crossbows', needs: ['crossbows'] },
  { family: 'Guns', needs: ['firearms'] },
  { family: 'Explosives and rockets', needs: ['electricity'] },
  { family: 'Energy weapons', needs: ['energy-weapons'] },
];

// ---------------------------------------------------------------- bridges between genres

interface BridgeSeed {
  id: string;
  /** Primary genres it fits (empty: any). */
  a: GenreId[];
  /** Secondary genres it fits (empty: any). */
  b: GenreId[];
  texts: string[];
  provides: Tag[];
  /** Specific bridges are preferred over generic ones. */
  specific: boolean;
}

const OLD: GenreId[] = ['fantasy', 'ancient', 'western', 'prehistoric'];
const MODERN: GenreId[] = ['zombie', 'horror', 'military', 'urban', 'industrial', 'wilderness', 'postapoc'];

// prettier-ignore
const BRIDGES: BridgeSeed[] = [
  { id: 'containment-program', a: ['zombie'], b: ['military'], specific: true, provides: [], texts: ['The infection broke out inside a military containment programme, and the soldiers sent to hold it were its first victims.', 'The army ran the quarantine from the first day; its bases are where the outbreak was fought and lost.'] },
  { id: 'military-outbreak', a: ['military'], b: ['zombie'], specific: true, provides: ['undead', 'infection'], texts: ['A garrison was ordered to contain an outbreak it was never told the truth about.', 'A weapons trial at a remote base went wrong, and the dead it made got up again.'] },
  { id: 'sample-return', a: ['zombie'], b: ['scifi'], specific: true, provides: ['spaceflight'], texts: ['The infection came down from orbit in a sealed sample, and the lab that opened it was not told what it held.', 'A crewed return capsule landed off course; what its crew brought back spread from the recovery team.'] },
  { id: 'colony-plague', a: ['scifi'], b: ['zombie'], specific: true, provides: ['undead', 'infection'], texts: ['A colony’s research into a native organism made the dead walk, and the colony was sealed with its people inside.'] },
  { id: 'deep-dig', a: ['industrial'], b: ['horror'], specific: true, provides: ['spirits'], texts: ['The works dug deeper than any survey allowed and broke into something that had been sealed below the valley.', 'The plant was built on ground the old farmers would not touch, and the night shift learned why.'] },
  { id: 'old-ground', a: ['horror'], b: ['industrial'], specific: true, provides: [], texts: ['The district’s mills and pits were sunk into ground with a long and quiet history of disappearances.'] },
  { id: 'bio-facility', a: ['horror'], b: ['scifi'], specific: true, provides: ['genetics', 'aliens'], texts: ['A research facility kept something alive that should have been left frozen, and the facility is where the fear began.'] },
  { id: 'preserve-escape', a: ['postapoc'], b: ['prehistoric'], specific: true, provides: ['dinosaurs'], texts: ['When the old world fell, a breeding preserve’s fences failed; its animals have spread through the ruins for twenty years.'] },
  { id: 'colony-martial', a: ['scifi'], b: ['military'], specific: true, provides: [], texts: ['The colony is under martial law; a patrol detachment runs it, and its soldiers are as far from home as the colonists.'] },
  { id: 'recovered-tech', a: ['military'], b: ['scifi'], specific: true, provides: ['energy-weapons', 'aliens'], texts: ['The army recovered a craft it cannot explain, and its research sites are building weapons from what was inside.'] },
  { id: 'buried-temple', a: ['horror'], b: ['ancient'], specific: true, provides: ['writing'], texts: ['A temple of a forgotten empire lies under the town; its rites were written down, and they still work.'] },
  { id: 'old-rites', a: ['ancient'], b: ['horror'], specific: true, provides: ['spirits'], texts: ['The priests’ rites were never only ceremony: what they kept away is still there.'] },
  { id: 'lost-valley', a: ['military', 'urban', 'industrial', 'wilderness', 'zombie', 'horror'], b: ['prehistoric'], specific: true, provides: ['dinosaurs'], texts: ['A valley sealed by cliffs and cloud kept the old world alive, and a modern team has found the way in.', 'A cloning programme bred animals that died out long ago, and the preserve that held them has failed.'] },
  { id: 'giant-world', a: ['scifi'], b: ['prehistoric'], specific: true, provides: ['dinosaurs'], texts: ['The colony world’s own life never moved past an age of giants, and the colony was built on the edge of their range.'] },
  { id: 'restless-dead', a: ['fantasy'], b: ['horror', 'zombie'], specific: true, provides: ['undead', 'spirits'], texts: ['The kingdom’s dead do not always rest; the church keeps the old burial rites for a reason nobody says aloud.', 'A plague that raises the dead came in on the trade roads, and the old rites are all anyone has against it.'] },
  { id: 'star-ruins', a: ['fantasy', 'ancient'], b: ['scifi'], specific: true, provides: ['ancient-tech', 'energy-weapons'], texts: ['The realm was founded on the ruins of a people who crossed the stars; what the court calls sorcery is their machinery.'] },
  { id: 'frontier-legend', a: ['western'], b: ['horror', 'hell'], specific: true, provides: ['spirits', 'undead'], texts: ['The first people of the territory warned the settlers about the mesa; the mine broke into what their stories described.'] },
  { id: 'frontier-world', a: ['western'], b: ['scifi'], specific: true, provides: ['spaceflight', 'energy-weapons'], texts: ['This frontier is on another world: horses came out with the settlers because machines fail in the dust.'] },
  { id: 'buried-cities', a: ['postapoc'], b: ['ancient'], specific: true, provides: ['writing'], texts: ['The collapse stripped the topsoil and uncovered cities older than any record; survivors live in them now.'] },
  { id: 'sealed-gate', a: ['ancient', 'hell'], b: ['hell', 'ancient'], specific: true, provides: ['infernal'], texts: ['The old empire’s priests kept a gate shut with rites now forgotten; the gate was never destroyed.'] },
  { id: 'rift-program', a: ['military', 'scifi', 'industrial'], b: ['hell'], specific: true, provides: ['infernal'], texts: ['A research programme opened a rift to somewhere else, and what lives there has been coming through ever since.'] },
  { id: 'city-outbreak', a: ['urban'], b: ['zombie'], specific: true, provides: ['undead', 'infection'], texts: ['The outbreak began in the crowded heart of the city and spread on the night trains.'] },
  { id: 'backcountry', a: ['wilderness'], b: ['horror', 'zombie'], specific: true, provides: ['spirits', 'undead'], texts: ['The backcountry holds something the rangers only talk about off the radio, and the people who fled the cities brought worse.'] },
  { id: 'industrial-plague', a: ['industrial', 'zombie'], b: ['zombie', 'industrial'], specific: true, provides: ['infection'], texts: ['A chemical release at the works changed the people who breathed it; the company called it a strike.'] },
  { id: 'west-rail', a: ['western'], b: ['industrial'], specific: true, provides: ['steam-engines'], texts: ['The railroad brought the mills and the smelters, and the frontier turned into a company territory in ten years.'] },
  { id: 'industrial-west', a: ['industrial'], b: ['western'], specific: true, provides: [], texts: ['The works stand on an old frontier, and the ranching families still fight the company for the water.'] },
  // Generic bridges: any pair, judged by era.
  { id: 'expedition', a: [...MODERN, 'scifi'], b: OLD, specific: false, provides: [], texts: ['A modern team has reached a place cut off from the world, where an older way of life has carried on unchanged.', 'An expedition has crossed into a hidden region that kept the ways of an older age.'] },
  { id: 'remnant', a: OLD, b: [...MODERN, 'scifi'], specific: false, provides: ['ancient-tech'], texts: ['Under the realm lie the ruins of a lost later age: machines and weapons nobody alive can build again.', 'The world fell once before; this age grew on its ruins, and the old machines sometimes still wake.'] },
  { id: 'rift', a: [], b: ['hell', 'horror', 'scifi', 'prehistoric'], specific: false, provides: ['infernal', 'spirits', 'aliens', 'dinosaurs'], texts: ['A breach between places opened in the region; what came through it stays, and it does not belong here.'] },
  { id: 'plague', a: [], b: ['zombie'], specific: false, provides: ['undead', 'infection'], texts: ['A plague that makes the dead walk has reached the region, and nobody here has seen it before.'] },
  { id: 'legend', a: [], b: ['horror', 'hell'], specific: false, provides: ['spirits', 'undead'], texts: ['The things the old stories describe have always been real here; the stories were warnings.'] },
  { id: 'neighbours', a: MODERN, b: MODERN, specific: false, provides: [], texts: ['Both belong to the same modern region; the crisis simply touches all of it.'] },
  { id: 'colony', a: ['scifi'], b: [], specific: false, provides: [], texts: ['The colony was settled by people who brought their old ways with them, and rebuilt them on a new world.'] },
  { id: 'old-neighbours', a: OLD, b: OLD, specific: false, provides: [], texts: ['Two ages share one land: the older people’s ruins, rites and ways still stand beside the younger ones, and both are in the way of what is coming.', 'Beyond the last fort lies country that still lives by older ways; the frontier and the old land meet there.'] },
  { id: 'invasion', a: ['hell'], b: [], specific: false, provides: [], texts: ['The infernal host has broken through into an ordinary land, and that land is where the fighting happens.', 'What came through the breach is overrunning a country that has its own ways, its own people and its own quarrels.'] },
  { id: 'castaways', a: ['prehistoric'], b: [], specific: false, provides: [], texts: ['Strangers from a later age have come into the valley of giants and cannot find the way back out.'] },
  { id: 'after-fall', a: ['postapoc'], b: [], specific: false, provides: [], texts: ['When the old world fell, older ways came back; the survivors live by them now.'] },
];

/** The best bridge for two genres (specific first), or null with the reason it is rejected. */
export function findBridge(primary: GenreId, secondary: GenreId, rng: Rng): { bridge: Bridge | null; finding: CompatFinding } {
  const element = `${WORLDS[primary].name} with ${WORLDS[secondary].name.toLowerCase()}`;
  if (primary === secondary)
    return { bridge: null, finding: { element, kind: 'cultural', verdict: 'rejected', reason: 'The second genre is the same as the first.' } };
  const fits = (s: BridgeSeed) => (!s.a.length || s.a.includes(primary)) && (!s.b.length || s.b.includes(secondary));
  const specific = BRIDGES.filter((s) => s.specific && fits(s));
  const generic = BRIDGES.filter((s) => !s.specific && fits(s));
  const pool = specific.length ? specific : generic;
  if (!pool.length)
    return {
      bridge: null,
      finding: { element, kind: 'cultural', verdict: 'rejected', reason: 'No explanation lets these two share one world without breaking its rules.' },
    };
  const seed = rng.pick(pool);
  const text = rng.pick(seed.texts);
  // A bridge provides only what the secondary genre brings (a rift into a dinosaur world brings dinosaurs, not demons).
  const brings = new Set(WORLDS[secondary].provides);
  const provides = seed.id === 'rift' || seed.id === 'legend' ? seed.provides.filter((t) => brings.has(t)) : seed.provides;
  return {
    bridge: { id: seed.id, primary, secondary, text, provides },
    finding: { element, kind: 'cultural', verdict: 'explained', reason: text },
  };
}

/** Is there a specific (not generic) bridge for two genres? Random Everything prefers those. */
export function hasSpecificBridge(primary: GenreId, secondary: GenreId): boolean {
  return BRIDGES.some((s) => s.specific && (!s.a.length || s.a.includes(primary)) && (!s.b.length || s.b.includes(secondary)));
}

// ---------------------------------------------------------------- ecology

/** Does a creature fit a climate? 'any' fits everywhere. */
export function climateFits(climates: readonly string[] | undefined, climate: string): boolean {
  return !climates || climates.includes('any') || climates.includes(climate);
}
