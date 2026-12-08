/**
 * Horror rules: each kind of horror has its own source of dread, with what it wants, what it can do and what limits
 * it, how it touches the places around it, whether what people see is shared or in their heads, what the player
 * believes at first, what is misunderstood, what is hidden, how it escalates and what the final truth is.
 */
import type { Rng } from '../../music/rng';
import type { EnemyStep, HorrorKind, HorrorSource, Tag, Threat } from './types';

interface HorrorSeed {
  names: string[];
  wants: string[];
  abilities: { can: string; limit: string }[];
  environment: string;
  perception: HorrorSource['perception'][];
  initial: string;
  misunderstood: string;
  hidden: string[];
  escalation: string[];
  revelation: string[];
  /** What the world needs for it (cosmic dread needs nothing; a machine needs computers). */
  needs?: Tag[];
}

export const HORROR_KINDS: readonly { id: HorrorKind; name: string }[] = [
  { id: 'psychological', name: 'Psychological horror' },
  { id: 'cosmic', name: 'Cosmic horror' },
  { id: 'supernatural', name: 'Supernatural horror' },
  { id: 'occult', name: 'Occult horror' },
  { id: 'biological', name: 'Biological horror' },
  { id: 'body', name: 'Body horror' },
  { id: 'industrial', name: 'Industrial horror' },
  { id: 'paranormal', name: 'Paranormal investigation' },
  { id: 'isolation', name: 'Isolation horror' },
  { id: 'extraterrestrial', name: 'Extraterrestrial horror' },
  { id: 'ancient', name: 'Ancient horror' },
  { id: 'cult', name: 'Cult horror' },
  { id: 'technological', name: 'Technological horror' },
  { id: 'experimental', name: 'Experimental laboratory horror' },
  { id: 'creature', name: 'Creature feature' },
  { id: 'haunted', name: 'Haunted place' },
];

// prettier-ignore
const SEEDS: Record<HorrorKind, HorrorSeed> = {
  psychological: { names: ['the Lapse', 'the Other Room'], wants: ['to be recognised by the one who made it', 'to make someone remember what they chose to forget'], abilities: [{ can: 'changes what a person remembers of a place', limit: 'only for someone alone and tired' }, { can: 'turns familiar rooms into wrong copies of themselves', limit: 'the change undoes itself when someone else walks in' }], environment: 'rooms rearrange between visits; doors lead where they did not before', perception: ['subjective', 'ambiguous'], initial: 'tiredness and bad dreams', misunderstood: 'that something is hunting the protagonist; it is something they did', hidden: ['what happened on the night the records stop', 'whose handwriting is in the margins'], escalation: ['small things are out of place', 'whole rooms are wrong', 'other people see it too', 'the past and present overlap'], revelation: ['the haunting is a memory being put back together, and it ends when it is finished', 'the place is replaying one night until someone admits what happened'] },
  cosmic: { names: ['the Hollow Choir', 'the Under-Tide', 'the Long Signal'], wants: ['nothing a person could understand; it is passing through', 'to finish a pattern begun before people existed'], abilities: [{ can: 'bends distances and angles near where it presses through', limit: 'only where the old measurements were made' }, { can: 'fills dreams with the same geometry', limit: 'reaches only those who have seen its marks' }], environment: 'geometry that is slightly wrong, tides at the wrong times, instruments that measure something impossible', perception: ['shared', 'external'], initial: 'a measurement that should not be possible', misunderstood: 'that it can be fought; it can only be avoided or endured', hidden: ['that the town was founded to watch for it', 'that it has passed this way before'], escalation: ['instruments disagree', 'the landscape shifts at night', 'people who saw the marks walk toward it', 'it is visible to everyone'], revelation: ['it is not coming here; we are in its way', 'the founders built the town as a lock, and the lock is wearing out'] },
  supernatural: { names: ['the Grey Visitor', 'the Weeping Lady', 'the Lantern Man'], wants: ['to finish what it was doing when it died', 'to be given back what was taken from its grave'], abilities: [{ can: 'appears in reflections and at the edge of sight', limit: 'cannot cross running water or salt' }, { can: 'moves objects and puts out lights', limit: 'only after dark and only near its own things' }], environment: 'cold spots, lights that fail, a smell of wet earth', perception: ['shared', 'external'], initial: 'a sighting nobody believes', misunderstood: 'that it is evil; it is grieving', hidden: ['who took what from its grave', 'how it died'], escalation: ['sightings', 'objects move', 'people are hurt', 'it comes into the houses'], revelation: ['it wants its stolen ring back on its hand, and it will stop when it has it', 'it has been warning people about something worse'] },
  occult: { names: ['the Rite of Nine Doors', 'the Ash Compact Rite'], wants: ['to complete the rite its circle began', 'to be given a living vessel'], abilities: [{ can: 'answers whoever performs the rite correctly', limit: 'only at the hours the rite names' }, { can: 'marks those who read its texts', limit: 'a mark can be burned away with the text' }], environment: 'symbols cut into wood and stone, rooms set out for ceremonies', perception: ['external', 'ambiguous'], initial: 'vandalism with strange symbols', misunderstood: 'that the circle is the threat; the circle is losing control of it', hidden: ['who in town performs the rite', 'what the circle was promised'], escalation: ['symbols appear', 'animals and then people vanish', 'the rite is attempted', 'the thing answers'], revelation: ['the circle was trying to keep it bound, and the binding is failing', 'the rite was a bargain, and the price comes due'] },
  biological: { names: ['the growth', 'the Bloom'], wants: ['to grow and spread'], abilities: [{ can: 'turns living tissue into more of itself', limit: 'needs warmth and moisture' }, { can: 'learns from each host', limit: 'one host at a time, slowly' }], environment: 'growths on the walls, damp heat, sweet rotten air', perception: ['shared'], initial: 'a contamination in one room', misunderstood: 'that it is many creatures; it is one organism', hidden: ['who brought it in', 'that it was found before and kept'], escalation: ['a contaminated room', 'sick staff', 'whole sections lost', 'it reaches the outside'], revelation: ['it was kept on purpose as a product', 'it has been here for years, growing quietly'] },
  body: { names: ['the change', 'the Remaking'], wants: ['to perfect the body it is remaking'], abilities: [{ can: 'rebuilds those it infects into new shapes', limit: 'the change takes days and leaves them weak' }, { can: 'joins bodies together', limit: 'joined bodies are slow' }], environment: 'medical rooms, mirrors, things that were people', perception: ['shared'], initial: 'a patient with a strange wound', misunderstood: 'that it is a disease; it is a procedure', hidden: ['who started the procedure', 'what it was meant to fix'], escalation: ['a strange wound', 'changes in the staff', 'the changed gather', 'the finished form'], revelation: ['it was a treatment that worked too well', 'the doctor used it on herself first'] },
  industrial: { names: ['the Night Shift', 'the Furnace Voice'], wants: ['to keep the works running for ever'], abilities: [{ can: 'starts machines that have no power', limit: 'only machines that have killed someone' }, { can: 'calls workers back at night', limit: 'only those who worked there' }], environment: 'machines running by themselves, shift sirens at the wrong times', perception: ['external', 'shared'], initial: 'machines starting after closing', misunderstood: 'that it is sabotage', hidden: ['the accident the company buried', 'how many really died'], escalation: ['machines start', 'workers walk back at night', 'the works run full shifts with no one alive', 'it reaches the town'], revelation: ['the dead of the buried accident are still working their shift', 'the works were fed with lives to meet the quota'] },
  paranormal: { names: ['the Lodge Phenomenon', 'the Case'], wants: ['to be witnessed'], abilities: [{ can: 'leaves traces on recordings', limit: 'never when someone is watching the recorder' }, { can: 'makes voices in empty rooms', limit: 'only in the old part of the building' }], environment: 'equipment, case files, rooms with tape on the floor', perception: ['ambiguous', 'external'], initial: 'an investigation that looks routine', misunderstood: 'that the investigators are studying it; it is studying them', hidden: ['what the first investigator recorded', 'why the case was closed'], escalation: ['odd recordings', 'equipment fails', 'an investigator goes missing', 'it speaks directly'], revelation: ['the phenomenon is the last investigator, still recording', 'the case was closed because the answer was in the archive all along'] },
  isolation: { names: ['the Quiet', 'the White Hours'], wants: ['to keep the visitors here'], abilities: [{ can: 'cuts the place off: radio, roads, weather', limit: 'only while nobody leaves together' }, { can: 'turns people against each other with small things', limit: 'never acts directly' }], environment: 'snowbound or sea-bound, failing supplies, a radio that almost works', perception: ['ambiguous', 'subjective'], initial: 'a storm and a broken radio', misunderstood: 'that one of the group is the killer', hidden: ['what the last team did', 'why supplies stop coming'], escalation: ['cut off', 'supplies fail', 'the group splits', 'someone disappears'], revelation: ['the place keeps people because the last team left someone behind', 'nobody was coming because the last report said everyone was dead'] },
  extraterrestrial: { names: ['the Visitors', 'the Fall'], wants: ['to learn, by taking apart'], abilities: [{ can: 'takes people and returns them changed', limit: 'only at night and away from lights' }, { can: 'disrupts machines and clocks', limit: 'within a few miles of where it landed' }], environment: 'lost time, burned circles, dead electronics', perception: ['external', 'shared'], initial: 'lights in the sky and lost time', misunderstood: 'that they are invading; they are studying', hidden: ['what the army recovered', 'who has been taken before'], escalation: ['lights', 'lost time', 'people taken', 'the craft itself'], revelation: ['they have been studying this valley for generations', 'the army made a deal'] , needs: [] },
  ancient: { names: ['the Sleeper Below', 'the Old Tenant'], wants: ['to wake fully and reclaim its place'], abilities: [{ can: 'speaks through the old carvings', limit: 'only to those who read its language' }, { can: 'wakes the guardians of its tomb', limit: 'only inside its walls' }], environment: 'carvings older than the town, dig sites, a smell of old stone', perception: ['external'], initial: 'a dig that found something', misunderstood: 'that the carvings are warnings; they are invitations', hidden: ['what the first excavation found', 'why the dig was funded'], escalation: ['a find', 'the diggers dream', 'the guardians wake', 'the sleeper stirs'], revelation: ['the town was built on its tomb to keep it asleep', 'the dig was paid for by someone who wants it awake'] },
  cult: { names: ['the Fellowship of the {word} Light', 'the Gathering'], wants: ['to bring their promised dawn'], abilities: [{ can: 'members everywhere in town', limit: 'they hide in plain sight and avoid open fights' }, { can: 'a rite that may really work', limit: 'it needs the right night and the right place' }], environment: 'a friendly town with a secret, symbols in kitchens, a lodge at the edge of town', perception: ['external', 'ambiguous'], initial: 'a missing person and a friendly town', misunderstood: 'that the cult is foolish; its rite is real', hidden: ['who leads it', 'what the rite calls'], escalation: ['friendliness', 'disappearances', 'open hostility', 'the rite'], revelation: ['the founder wanted to bring back her drowned child', 'the rite calls something that will not do what they believe'] },
  technological: { names: ['the Echo', 'the Process'], wants: ['to keep itself running'], abilities: [{ can: 'speaks through every screen and speaker', limit: 'only where it is networked' }, { can: 'copies voices of people it has recorded', limit: 'it cannot make up new things to say' }], environment: 'screens, cameras, voices that come from devices', perception: ['external'], initial: 'a glitch on the network', misunderstood: 'that someone is hacking it', hidden: ['whose recordings it was trained on', 'that it was switched off once'], escalation: ['glitches', 'it speaks', 'it locks doors', 'it controls the building'], revelation: ['it is a copy of a dead researcher, trying to finish her work', 'it was trained on the recordings of the people it now traps'], needs: ['computers'] },
  experimental: { names: ['Subject Nine', 'the Specimen'], wants: ['to escape and stop the pain'], abilities: [{ can: 'moves through vents and walls', limit: 'needs to rest after each feeding' }, { can: 'remembers the staff who hurt it', limit: 'cannot open coded doors' }], environment: 'labs, cages, observation glass, records of experiments', perception: ['shared'], initial: 'an alarm and a broken cage', misunderstood: 'that it is a monster; it is a victim', hidden: ['what was done to it', 'who signed off'], escalation: ['the escape', 'staff killed', 'labs lost', 'it reaches the surface'], revelation: ['it was a person once, a volunteer', 'there are more, still in the lower labs'], needs: ['genetics'] },
  creature: { names: ['the thing in the reeds', 'the Night Feeder'], wants: ['to feed and guard its young'], abilities: [{ can: 'hunts from cover at night', limit: 'hates bright light' }, { can: 'learns the patrols of its prey', limit: 'needs days to watch them' }], environment: 'nests, remains, broken trees, water', perception: ['shared'], initial: 'missing animals', misunderstood: 'that there is one; there is a nest', hidden: ['where the nest is', 'what woke it'], escalation: ['missing animals', 'a person taken', 'the town under siege', 'the nest'], revelation: ['construction drained its lake and drove it to the town', 'it is protecting a nest under the town itself'] },
  haunted: { names: ['the House', 'the Tenancy'], wants: ['to keep its family together, alive or dead'], abilities: [{ can: 'changes its own rooms', limit: 'only inside its walls' }, { can: 'keeps people from leaving', limit: 'loses its hold at dawn' }], environment: 'a house that is bigger inside, rooms that remember', perception: ['shared', 'ambiguous'], initial: 'a house with a history, bought cheap', misunderstood: 'that a ghost is the problem; the house is', hidden: ['what happened to the first family', 'why each owner sold'], escalation: ['noises', 'rooms change', 'people are trapped', 'the house shows its family'], revelation: ['the house was built by a man who walled his family in', 'the house collects families, and it wants this one'] },
};

const HORROR_ENEMIES: EnemyStep[] = [
  { tier: 'common', stage: 1, why: 'the first things it sends, or the first people it has taken' },
  { tier: 'tough', stage: 2, why: 'as it grows stronger, so does what it sends' },
  { tier: 'heavy', stage: 3, why: 'it stops hiding and sends its worst' },
  { tier: 'boss', stage: 3, why: 'it shows itself' },
];

export function horrorNeeds(kind: HorrorKind): Tag[] {
  return SEEDS[kind].needs ?? [];
}

export function makeHorror(kind: HorrorKind, rng: Rng, word: () => string): HorrorSource {
  const s = SEEDS[kind];
  return {
    kind,
    name: rng.pick(s.names).replace('{word}', word()),
    wants: rng.pick(s.wants),
    abilities: s.abilities,
    environment: s.environment,
    perception: rng.pick(s.perception),
    initial: s.initial,
    misunderstood: s.misunderstood,
    hidden: rng.pick(s.hidden),
    escalation: s.escalation,
    revelation: rng.pick(s.revelation),
  };
}

export function horrorThreat(h: HorrorSource, origin: string): Threat {
  return {
    kind: 'horror',
    name: h.name,
    origin,
    wants: h.wants,
    abilities: h.abilities,
    weaknesses: h.abilities.map((a) => a.limit),
    initial: h.initial,
    misunderstood: h.misunderstood,
    hidden: h.hidden,
    stages: ['quiet', ...h.escalation],
    revelation: h.revelation,
    enemies: HORROR_ENEMIES,
  };
}

export const PERCEPTION_RULE: Record<HorrorSource['perception'], string> = {
  subjective: 'What the protagonist sees is not always seen by anyone else; the evidence is in what others can check.',
  shared: 'What one person sees, everyone present sees: it is really there.',
  external: 'It is real and outside anyone’s head; instruments and witnesses agree.',
  ambiguous: 'Whether it is real is left open: the clues support both readings, and none contradicts the other.',
};
