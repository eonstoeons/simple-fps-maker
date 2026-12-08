/**
 * Story shapes: a campaign reduced to abstract features (what kind of premise, what kind of twist, what kind of
 * ending), compared with the hashed shapes of very famous game, film and book stories (data.ts PLOTS).
 *
 * The features are plain, generic story ideas ("a research lab", "an experiment goes wrong", "the employer betrays
 * you"), found in the campaign's own text with word patterns. A campaign is flagged only on a strong match: most of
 * a famous story's premise features AND its kind of twist AND its kind of ending. Any one of these ideas alone is
 * ordinary storytelling and never flagged.
 */
import { featureKey } from './hash';

type Table = Record<string, RegExp>;

/** Premise features: the setting, the threat, the hero, the goal. */
export const PREMISE: Table = {
  lab: /\b(research (facility|station|base|complex|centre|center|site)|laborator(y|ies)|test(ing)? (site|facility|range)|experimental (site|facility))\b/,
  experiment: /\b(experiment(s|al)?|test (went|gone) wrong|containment (breach|failure)|resonance cascade)\b/,
  portal: /\b(portal|rift|gateway|tear in (the )?(air|sky|world|space)|other dimension|another dimension|between worlds)\b/,
  aliens: /\b(alien|aliens|extraterrestrial|from the stars|from another world|invaders from)\b/,
  demons: /\b(demon(s|ic)?|infernal|hell|hellish|devils?)\b/,
  mars: /\b(mars|martian|red planet)\b/,
  spaceship: /\b(starship|spaceship|space ?craft|space freighter|mining (ship|vessel)|towing (ship|vessel))\b/,
  derelict: /\b(derelict|drifting (ship|hulk|vessel)|ghost ship|abandoned (ship|vessel))\b/,
  distress: /\b(distress (signal|call|beacon)|mayday|signal from)\b/,
  parasite: /\b(parasit(e|es|ic)|host body|gestat\w*|burst(s|ing)? (out )?(from|of) (his|her|the|a) (chest|body))\b/,
  underwater: /\b(underwater|beneath the (sea|ocean|waves)|sunken city|ocean floor|deep sea)\b/,
  sky: /\b(sky city|floating city|city in the clouds|airship city|city above the clouds)\b/,
  utopia: /\b(utopia|perfect society|founded on (an? )?(ideal|idea|philosophy|creed)|visionary founder)\b/,
  powers: /\b(genetic (power|powers|gifts|modification)|injected (powers|gifts)|gene tonic|powers in a (syringe|bottle))\b/,
  asylum: /\b(asylum|psychiatric|sanatorium|mental hospital)\b/,
  fog: /\b(fog|mist)\b/,
  town: /\b(small town|village|hamlet|township|the town)\b/,
  mansion: /\b(mansion|manor house|manor)\b/,
  castle: /\b(castle|fortress|keep)\b/,
  hotel: /\b(hotel|lodge)\b/,
  winter: /\b(winter|blizzard|frozen|arctic|antarctic|polar|ice station)\b/,
  island: /\b(island|isle|atoll)\b/,
  park: /\b(theme park|zoo|attraction|exhibits?|wildlife park)\b/,
  dinosaurs: /\b(dinosaurs?|raptors?|tyrannosaur\w*|cloned (beasts?|animals?|creatures?)|saurians?)\b/,
  clone: /\b(clones?|cloned|cloning)\b/,
  corp: /\b(corporation|company|conglomerate|firm|employer|contractor)\b/,
  bioweapon: /\b(bioweapons?|biological weapons?|weaponi[sz]ed (virus|strain|pathogen)|engineered (virus|pathogen|strain))\b/,
  virus: /\b(virus|infection|plague|contagion|outbreak|pathogen)\b/,
  fungus: /\b(fung(us|al|i)|spores?|mycel\w*|mould|mold)\b/,
  zombies: /\b(zombies?|undead|walking dead|reanimated|risen dead|the dead (rise|walk))\b/,
  nuclear: /\b(nuclear|atomic|radiation|the bombs)\b/,
  shelter: /\b(bunker|fallout shelter|vault|underground (city|refuge))\b/,
  wasteland: /\b(wasteland|ruins of (the )?(world|civili[sz]ation)|after the (fall|collapse|war)|post-?apocalyp\w*)\b/,
  ai: /\b(artificial intelligence|computer (mind|intelligence)|machine mind|thinking machine|sentient (computer|machine|program))\b/,
  robots: /\b(robots?|androids?|cyborgs?|synthetic (soldiers?|humans?)|killing machines?)\b/,
  timetravel: /\b(time travel\w*|from the future|back in time|future war|time machine)\b/,
  'ancient-evil': /\b(ancient (evil|god|being|power|horror)|old gods|sealed away|buried (god|evil))\b/,
  cosmic: /\b(cosmic|unknowable|from beyond|outer dark|elder (gods?|beings?))\b/,
  cult: /\b(cults?|sect|cultists?|zealots?)\b/,
  masked: /\b(masked (killer|man|figure|stalker)|slasher|serial killer)\b/,
  ghost: /\b(ghosts?|haunt(ed|ing)?|apparitions?|spect(er|re)s?|poltergeist)\b/,
  artifact: /\b(artifact|artefact|relic|ring of power|amulet|talisman)\b/,
  darklord: /\b(dark lord|dark king|evil (overlord|sorcerer|king)|necromancer king)\b/,
  empire: /\b(empire|emperor|imperial)\b/,
  rebellion: /\b(rebels?|rebellion|resistance|insurgen\w*|uprising|freedom fighters?)\b/,
  occupation: /\b(occupation|occupied|regime|overlords|puppet government)\b/,
  shapeshifter: /\b(shape-?shift\w*|takes the (form|shape) of|mimics? (its|their) (victims|hosts|prey)|anyone could be)\b/,
  kids: /\b(children|kids|boys|girls|teenagers?)\b/,
  govlab: /\b(government (lab|laboratory|facility|project|experiment)|secret (agency|program|programme|project))\b/,
  escort: /\b(escort(s|ing)?|protect (a|the) (girl|child|boy)|deliver (her|him|the (girl|child|boy)))\b/,
  immune: /\b(immune|immunity|cure|vaccine)\b/,
  'desert-planet': /\b(desert (planet|world|moon)|sand world)\b/,
  spice: /\b(spice|precious (resource|substance))\b/,
  chosen: /\b(chosen one|prophec(y|ies)|foretold|destined)\b/,
  farmboy: /\b(farm ?boy|farmer'?s (son|nephew)|humble (origins|beginnings))\b/,
  mentor: /\b(mentor|old master|wise old)\b/,
  school: /\b(school|academy|college)\b/,
  magic: /\b(magic|wizards?|witch(es)?|sorcer\w*|spells?)\b/,
  orphan: /\b(orphan\w*)\b/,
  spouse: /\b(wife|husband|spouse|fianc[eé]e?)\b/,
  letter: /\b(letter|message from (his|her) (dead|late))\b/,
  'dead-spouse': /\b(dead wife|late wife|dead husband|late husband|wife (who )?died|wife has been dead)\b/,
  grief: /\b(grief|grieving|mourning)\b/,
  military: /\b(soldiers?|marines?|squad|platoon|army|military|troops|commandos?|special forces)\b/,
  scientist: /\b(scientists?|physicists?|researchers?)\b/,
  lone: /\b(lone|alone|sole survivor|last survivor|only survivor)\b/,
  revenge: /\b(revenge|vengeance|avenge\w*)\b/,
  family: /\b(family|daughter|son|brother|sister|mother)\b/,
  father: /\b(father|dad)\b/,
  hunter: /\b(invisible (hunter|killer)|hunts? (them|men|people) for sport|trophy (hunter|skulls))\b/,
  jungle: /\b(jungle|rainforest)\b/,
  cabin: /\b(cabin in the woods|forest cabin|cabin)\b/,
  book: /\b(book of the dead|forbidden book|ancient (tome|book)|incantation)\b/,
  clown: /\b(clown|jester)\b/,
  ring: /\b(ring-?shaped|ring ?world|artificial ring)\b/,
  superweapon: /\b(superweapon|planet killer|doomsday (device|weapon)|weapon that (can|could) (destroy|wipe out))\b/,
  supersoldier: /\b(super ?soldiers?|augmented soldiers?|enhanced soldiers?|power armou?r)\b/,
  'ai-companion': /\b((ai|computer|digital) (companion|partner|assistant|construct)|voice in (his|her|your) (head|helmet))\b/,
  test: /\b(test chambers?|test subjects?|puzzle chambers?)\b/,
  stasis: /\b(cryo\w*|stasis|hibernation|frozen (for|in) (time|sleep))\b/,
  coma: /\b(coma|wakes? (up )?in (a|an empty|the) hospital)\b/,
  siege: /\b(siege|holed up|barricaded?|besieged|hold out)\b/,
  farmhouse: /\b(farmhouse)\b/,
  rescue: /\b(rescue|save (the|his|her)|bring (her|him|them) back)\b/,
  investigation: /\b(investigat\w*|detective|marshal|inspector)\b/,
  amnesia: /\b(amnesia|lost (his|her|your) memory|remembers nothing|memory (was )?erased)\b/,
  'animals-rule': /\b(apes rule|animals (rule|ruled)|beasts that speak|ruled by (apes|beasts|animals))\b/,
  'harvest-cycle': /\b(cycle of (extinction|harvest)|every (\w+ )?(thousand|hundred thousand) years|wipe out (all )?advanced (life|civili[sz]ations))\b/,
};

/** Twist features: what the big revelation is. */
export const TWIST: Table = {
  'employer-betrayal':
    /\b((employer|company|corporation|handler|superiors?|client|government) (was|were|had been) (lying|behind|using)|betrayed by (his|her|your|their) (employer|company|handler|superiors|government))\b/,
  'mysterious-observer':
    /\b(mysterious (man|figure|stranger|observer|employer)|man in (a|the) (grey |gray |black )?suit|has been watching (him|her|you|them) all along)\b/,
  'trigger-phrase': /\b((trigger|code|command) (phrase|word)|conditioned to obey|mind control\w*|brainwash\w*|obey(ed)? (every|any) (command|order))\b/,
  'protagonist-villain':
    /\b((you|he|she|the hero) (was|were|is|are) the (villain|killer|monster|one responsible|tyrant)|(you|he|she) (are|is|was|were) (another|an older|a younger) version of)\b/,
  'protagonist-killed-loved': /\b((he|she|you) (killed|murdered|smothered) (his|her|your) (own )?(wife|husband|child|daughter|son|family))\b/,
  'dead-all-along': /\b(dead (all along|the whole time)|had (already )?died (long )?before|was a ghost all along|never (actually )?alive)\b/,
  'never-existed': /\b(never (really )?existed|hallucinat\w*|imagined (her|him|them|it all)|figment)\b/,
  simulation: /\b(simulation|simulated|virtual (world|reality)|programmed reality)\b/,
  'ai-betrays': /\b((ai|computer|machine|android|robot|construct) (betray\w*|turn(s|ed)? on|lied|was lying|tried to kill))\b/,
  'mentor-betrayal':
    /\b((mentor|captain|commander|leader|friend|ally|partner) (was|had been) (a |the )?(traitor|spy|mole|double agent|working for)|(captain|leader|commander|mentor) betray\w*)\b/,
  'villain-parent': /\b((villain|enemy|tyrant|killer|monster|antagonist) (is|was) (his|her|your|their) (own )?(father|mother|parent))\b/,
  'villain-sibling': /\b((villain|enemy|rival|antagonist|killer) (is|was) (his|her|your|their) (own )?(brother|sister|twin)|twin (brother|sister))\b/,
  'villain-child': /\b((villain|enemy|leader|antagonist) (is|was) (his|her|your|their) (own )?(son|daughter|child))\b/,
  'android-crew': /\b((crew ?member|crewman|officer|science officer|doctor) (was|is) (an? )?(android|robot|machine|synthetic))\b/,
  'corp-wants-monster':
    /\b((company|corporation|employer|government|military) (wanted|wants|sought) (the )?(creature|organism|specimen|energy|thing)|crew (was|were) expendable|harness (the )?(power|energy) of (hell|the rift|the creature))\b/,
  'cure-costs-child': /\b(cure (would|will|requires|meant|means) (kill\w*|her death|his death|the death)|(her|his) (death|life) for (the|a) cure)\b/,
  'clone-hero': /\b((you|he|she|the hero) (is|was|are|were) (a |the )?(clone|copy)|cloned from)\b/,
  'humans-monsters': /\b((real|true) monsters (were|are) (the )?(humans|people|us|soldiers|survivors))\b/,
  'player-caused': /\b((you|he|she) caused (it|all of it|this)|it was (you|your fault) all along|(you|he|she) (were|was) responsible all along)\b/,
  'ally-infected': /\b((ally|friend|companion|crew ?mate|one of them) (was|had been|is) (already )?(infected|turned|bitten|taken|replaced))\b/,
  'planet-earth': /\b(was earth all along|this was earth)\b/,
  'mentor-returns': /\b((mentor|wizard|teacher|guide) (returns|came back|returned|was not dead|survived))\b/,
  saboteur: /\b(saboteur|sabotaged by (an? )?(insider|employee|technician|programmer)|insider (sold|stole))\b/,
  'prophecy-engineered': /\b(prophecy (was|had been) (planted|engineered|invented|a lie|fabricated))\b/,
  'hero-must-die': /\b((he|she|you) (must|had to) die (to|for)|part of (the enemy|its|his) soul (lives|lived) in (him|her|you))\b/,
  'protector-is-parent': /\b((protector|bodyguard|soldier from the future) (is|was) (the )?(child'?s |boy'?s |girl'?s )?(father|mother))\b/,
  patient: /\b((he|she|you) (is|was|were|are) (a |the )?patient|inmate all along|investigation was (a |an )?(role-?play|treatment|staged))\b/,
  loop: /\b(time loop|loops? back|(repeats?|repeating) (the|this) (day|night|cycle))\b/,
  'harvest-cycle': /\b(cycle of (extinction|harvest)|wipe out (all )?advanced (life|civili[sz]ations))\b/,
  'hybrid-heritage': /\b((his|her|your) (own )?(blood|ancestry|lineage|family) (is|was) (tied to|part of|of) (them|the creatures|the deep))\b/,
  'child-vessel': /\b((daughter|child|girl) (is|was) (a |the )?(vessel|host|key|reincarnation))\b/,
};

/** Ending features: how it ends. */
export const ENDING: Table = {
  recruited:
    /\b(offer(s|ed)? (him|her|you|them) (a )?(job|position|contract)|recruited|hired again|puts? (him|her|you|them) (back )?(in|into) (stasis|storage|sleep))\b/,
  sacrifice: /\b(sacrific\w*|gives? (his|her|their) life|laid down (his|her) life|stays? behind (to|so))\b/,
  'lie-protect': /\b(lie(s|d)? to (protect|spare|save)|never told (her|him)|swears? (it|that it) (is|was) true)\b/,
  'choice-three': /\b(three (choices|paths|options)|destroy, control or)\b/,
  'escape-alone': /\b(escapes? alone|sole survivor|only survivor|last survivor|alone in the (escape pod|pod|lifeboat))\b/,
  'destroy-it': /\b(destroy(s|ed)? (the )?(station|ship|base|facility|ring|weapon|superweapon|device|mansion)|blows? up|self-?destruct\w*|detonat\w*)\b/,
  'destroy-artifact': /\b(destroy(s|ed)? the (ring|artifact|artefact|relic|amulet|crown)|cast(s)? (it|the (ring|artifact|relic)) into)\b/,
  'leave-sail': /\b(sail(s|ed)? (away|west|into)|depart(s|ed)? (forever|across the sea))\b/,
  dies: /\b((hero|protagonist|he|she|you) dies|killed in the end|does not survive|falls in (the final )?battle)\b/,
  cliffhanger: /\b(frozen in time|cliffhanger|to be continued)\b/,
  'killer-returns': /\b((body|corpse) (vanish\w*|disappear\w*|is gone)|(killer|monster|creature) (is|was) (still alive|not dead))\b/,
  'final-survivor': /\b(final girl|last one standing|only (she|he) survives)\b/,
  'loop-restart': /\b(begins? again|starts? over|cycle (begins|starts|repeats))\b/,
  overthrow: /\b(overthrow\w*|takes? the throne|seize(s|d)? (the )?(throne|power)|new (ruler|emperor))\b/,
  'return-home-changed': /\b(returns? home|home at last|back home)\b/,
  'hallucination-ending': /\b((it|everything) was (all )?(a dream|in (his|her|your) head|imagined))\b/,
  'killed-by-rescuers': /\b((killed|shot) by (the )?(rescuers|soldiers|posse|militia) who (mistook|mistake))\b/,
  'escape-by-air': /\b(helicopter|chopper|airlift\w*|flown out|by air)\b/,
};

/** The features found in a campaign, with their role. */
export interface StoryShape {
  premise: string[];
  twist: string[];
  ending: string[];
}

const found = (table: Table, text: string): string[] => {
  const t = text.toLowerCase();
  return Object.keys(table).filter((k) => table[k].test(t));
};

/**
 * The shape of a story from its text: the premise text (premise, setting, threat), the twist text (mysteries'
 * answers, revelations, secret facts) and the ending text. Extra feature ids can be given directly (a story library
 * that knows its twist pattern can name it).
 */
export function shapeOf(text: { premise: string; twist: string; ending: string }, extra?: Partial<StoryShape>): StoryShape {
  const add = (a: string[], b: string[] | undefined) => [...new Set([...a, ...(b ?? [])])];
  return {
    premise: add(found(PREMISE, text.premise), extra?.premise),
    twist: add(found(TWIST, text.twist), extra?.twist),
    ending: add(found(ENDING, text.ending), extra?.ending),
  };
}

/** Every feature id, with its role prefix, as hashed in data.ts. */
export function featureIds(): string[] {
  return [...Object.keys(PREMISE).map((k) => `p:${k}`), ...Object.keys(TWIST).map((k) => `t:${k}`), ...Object.keys(ENDING).map((k) => `e:${k}`)];
}

/** A famous story's hashed shape (data.ts). */
export interface PlotSignature {
  /** g game, f film or television, b book. */
  kind: string;
  premise: string[];
  twist: string[];
  ending: string[];
}

export interface ShapeMatch {
  kind: string;
  /** Share of the famous story's premise features found (0..1). */
  premise: number;
  twist: boolean;
  ending: boolean;
}

/** Least share of a famous premise that counts as a strong match (with its twist and its ending as well). */
export const STRONG_PREMISE = 0.75;

/** The famous shapes this one strongly matches: most of the premise, and the twist, and the ending. */
export function strongMatches(shape: StoryShape, signatures: readonly PlotSignature[]): ShapeMatch[] {
  const p = new Set(shape.premise.map((f) => featureKey(`p:${f}`)));
  const t = new Set(shape.twist.map((f) => featureKey(`t:${f}`)));
  const e = new Set(shape.ending.map((f) => featureKey(`e:${f}`)));
  const out: ShapeMatch[] = [];
  for (const s of signatures) {
    if (!s.premise.length) continue;
    const share = s.premise.filter((h) => p.has(h)).length / s.premise.length;
    const twist = !s.twist.length || s.twist.some((h) => t.has(h));
    const ending = !s.ending.length || s.ending.some((h) => e.has(h));
    if (share >= STRONG_PREMISE && twist && ending) out.push({ kind: s.kind, premise: share, twist, ending });
  }
  return out;
}
