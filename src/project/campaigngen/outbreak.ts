/**
 * Zombie outbreak rules: where the infection came from, what it is, how it spreads and changes people, what stops it,
 * how it unfolds day by day (the stages), where the campaign joins it, how places decay as it goes on, and which kinds
 * of infected appear when, and why. Unexplained origins are allowed; their rules are as fixed as any other.
 */
import type { Rng } from '../../music/rng';
import {
  MINUTES_PER_DAY,
  type EnemyStep,
  type Outbreak,
  type OutbreakStage,
  type OutbreakStart,
  type PlaceCondition,
  type TechLevel,
  type Threat,
} from './types';

interface OriginSeed {
  origin: string;
  nature: string;
  /** Needs a modern lab, a space programme, or nothing. */
  era: 'modern' | 'any' | 'space';
  transmission: string[];
  cure: Outbreak['cure'][];
  cureNote: string;
  hidden: string;
}

// prettier-ignore
const ORIGINS: OriginSeed[] = [
  { origin: 'a contract laboratory testing a treatment for nerve damage on samples taken from a mining accident', nature: 'a virus that rebuilds the nervous system around one urge: to feed', era: 'modern', transmission: ['a bite or any wound that touches an infected person’s saliva', 'blood into a wound, or a bite'], cure: ['possible', 'partial'], cureNote: 'the laboratory’s first samples could be used to make a vaccine, but not to bring the turned back', hidden: 'the laboratory saw the effect months ago and kept testing' },
  { origin: 'a fungus that came in with a grain shipment and bloomed in the warm cellars of the old town', nature: 'a fungus that grows through the brain and drives its host to crowded places to spread', era: 'any', transmission: ['spores breathed in closed, damp rooms', 'spores, and bites that carry them deep'], cure: ['none', 'partial'], cureNote: 'cold and dry air slow it; nothing kills it once it reaches the brain', hidden: 'the shipment was turned away by two ports before it was accepted here' },
  { origin: 'a burial ground opened by a road crew, with bodies that were never meant to be moved', nature: 'nobody knows; the dead simply stopped staying dead, starting there', era: 'any', transmission: ['nothing passes it on; everyone who dies within the region rises within hours', 'a bite kills, and everyone who dies rises'], cure: ['impossible'], cureNote: 'there is no disease to cure; the dead rise because they rise', hidden: 'the burial ground was walled off for a reason the old parish records give' },
  { origin: 'a military trial of an agent meant to make soldiers ignore pain', nature: 'an engineered prion that eats away judgement and leaves hunger and rage', era: 'modern', transmission: ['blood and bites', 'blood, bites, and the agent itself where it was stored'], cure: ['partial', 'none'], cureNote: 'an antidote works in the first hours, before the fever breaks', hidden: 'the trial was approved by the people now running the containment' },
  { origin: 'a meteorite that fell in a field and was taken to the county hospital', nature: 'something that is not from here and adapts to whatever it infects', era: 'any', transmission: ['bites and touch through broken skin', 'bites, and the dust from the stone'], cure: ['none', 'possible'], cureNote: 'it can be killed in a living host with extreme cold, if anyone has the equipment', hidden: 'the stone is still sending something into the ground' },
  { origin: 'a sample returned from orbit and opened in a university lab', nature: 'an organism that hijacks dead and dying tissue', era: 'space', transmission: ['bites, and fluids into wounds'], cure: ['possible'], cureNote: 'its weakness is in the original sample, if anyone can reach the lab', hidden: 'the return was ordered early to avoid an inquiry' },
  { origin: 'a parasite in a reservoir after a hot summer, first noticed as a bad stomach bug', nature: 'a waterborne parasite that settles in the brain and takes over its host’s movement', era: 'any', transmission: ['drinking untreated water', 'bites, and the water'], cure: ['partial'], cureNote: 'boiled and treated water stops new infections; those already turned cannot be saved', hidden: 'the water board knew the filters had failed and kept the reservoir open' },
];

const SYMPTOMS: string[][] = [
  ['a high fever', 'shaking hands', 'loss of speech', 'a hunger that food does not ease', 'pale, clouded eyes'],
  ['headaches and confusion', 'a rash spreading from the wound', 'violent fits', 'a sudden calm before the end'],
  ['sleeplessness', 'sensitivity to light', 'grinding teeth', 'forgetting faces, then names, then words'],
];

const BEHAVIOR = [
  'The infected follow sound, gather where noise was, and drift apart again in silence.',
  'The infected hunt in loose crowds, follow the loudest noise, and rest in the dark during the day.',
  'The infected return to places they knew: homes, workplaces, the routes they walked in life.',
];

const MEMORY = [
  'They keep nothing of who they were, except where they used to go.',
  'In the first days some still say names; that fades within a week.',
  'Nothing remains of them; anyone who says otherwise has seen a body twitch and hoped.',
];

const MUTATION = [
  'Those that go a long time without feeding grow lean and fast; those that feed often grow heavy and slow.',
  'The infection keeps changing its hosts: after weeks some grow armoured skin; after months a few grow huge.',
  'It does not mutate, but the long-turned grow stronger as the body hardens.',
];

const CONTAINMENT = [
  ['quarantine', 'cordons', 'burning the dead'],
  ['noise to lure them away', 'walls', 'killing the brain'],
  ['cold storage of the dead', 'sealing water and air', 'isolation of the bitten'],
];

const WEAKNESSES = [
  ['destroying the brain', 'fire', 'their poor sight in daylight'],
  ['destroying the brain', 'cold, which makes them sluggish', 'noise traps'],
  ['destroying the brain', 'deep water, which they cannot cross', 'locked doors, which they cannot open'],
];

/** The stages and their usual day after the first incident (each campaign shifts them a little). */
const STAGES: [OutbreakStage['id'], string, number, string][] = [
  ['incident', 'Initial incident', 0, 'The first case, which nobody recognises for what it is.'],
  ['unrecognized', 'Unrecognised spread', 1, 'More cases, written up as something ordinary.'],
  ['first-cases', 'First confirmed cases', 2, 'Doctors and police compare notes and realise it is one thing.'],
  ['local-containment', 'Local containment', 3, 'The hospital and the town try to hold it with what they have.'],
  ['comms-down', 'Communications failure', 4, 'The phone network fails under the load; rumours outrun the news.'],
  ['panic', 'Civilian panic', 5, 'People flee, the roads jam, the shops are stripped.'],
  ['response', 'Military response', 6, 'The army arrives with orders to contain the region.'],
  ['infrastructure', 'Infrastructure failure', 8, 'Power, water and fuel fail one after another.'],
  ['collapse', 'Containment collapse', 11, 'The cordon breaks; soldiers and civilians fall back.'],
  ['displacement', 'Survivor displacement', 15, 'Those left alive move between safe places, looking for any way out.'],
  ['breakdown', 'Regional breakdown', 30, 'No authority is left in the region; every group fends for itself.'],
  ['adaptation', 'Long-term adaptation', 120, 'Survivors learn the infected’s habits and live around them.'],
  ['settlements', 'New factions and settlements', 400, 'Walled settlements, trade, and rival groups with their own laws.'],
  ['turning-point', 'Escalation or resolution', 900, 'Something changes: a cure, a new strain, or the last push.'],
];

export function makeOutbreak(rng: Rng, tech: TechLevel, start: OutbreakStart, spaceOk: boolean): Outbreak {
  const modern = tech === 'modern' || tech === 'near-future' || tech === 'far-future';
  const pool = ORIGINS.filter((o) => o.era === 'any' || (o.era === 'modern' && modern) || (o.era === 'space' && spaceOk));
  const o = rng.pick(pool);
  // Stages: the usual days, stretched or squeezed a little, always in order.
  const stretch = rng.range(0.8, 1.4);
  let last = -1;
  const stages: OutbreakStage[] = STAGES.map(([id, name, day, text]) => {
    const d = Math.max(last + 1, Math.round(day * stretch));
    last = d;
    return { id, name, day: d, text };
  });
  const startPick: Exclude<OutbreakStart, 'auto'> = start === 'auto' ? rng.pick(['first-hours', 'spreading', 'spreading', 'collapse', 'years-after']) : start;
  const at = (id: OutbreakStage['id']) => stages.find((s) => s.id === id)!.day;
  const startDay =
    startPick === 'first-hours'
      ? 0
      : startPick === 'spreading'
        ? at('first-cases')
        : startPick === 'collapse'
          ? at('collapse') - 1
          : at('settlements') + rng.int(0, 200);
  return {
    origin: o.origin,
    nature: o.nature,
    transmission: rng.pick(o.transmission),
    incubation: rng.pick(['a few hours', 'six to twelve hours', 'about a day', 'minutes after death']),
    symptoms: rng.pick(SYMPTOMS),
    behavior: rng.pick(BEHAVIOR),
    memory: rng.pick(MEMORY),
    mutation: rng.pick(MUTATION),
    containment: rng.pick(CONTAINMENT),
    weaknesses: rng.pick(WEAKNESSES),
    cure: rng.pick(o.cure),
    cureNote: o.cureNote,
    stages,
    startDay,
  };
}

/** The outbreak stage index on a campaign day (day 1 = the campaign's first day). */
export function stageOn(ob: Outbreak, campaignDay: number): number {
  const d = ob.startDay + Math.max(0, campaignDay - 1);
  let k = 0;
  ob.stages.forEach((s, i) => {
    if (s.day <= d) k = i;
  });
  return k;
}

/** How a place looks on an outbreak day: fresh at first, then damaged, ruined and finally reclaimed by nature. */
export function decayOn(ob: Outbreak, campaignDay: number, role: string): PlaceCondition {
  const d = ob.startDay + Math.max(0, campaignDay - 1);
  if (role === 'haven') return d > 60 ? 'intact' : d > 6 ? 'damaged' : 'early';
  if (d < 2) return 'intact';
  if (d < 7) return 'early';
  if (d < 45) return 'damaged';
  if (d < 500) return 'ruined';
  return 'reclaimed';
}

/** The enemy tiers of an outbreak, each with its in-world reason, tied to the stages. */
export function outbreakEnemies(ob: Outbreak): EnemyStep[] {
  const idx = (id: OutbreakStage['id']) => ob.stages.findIndex((s) => s.id === id);
  const lean = ob.mutation.includes('lean and fast');
  const armour = ob.mutation.includes('armoured');
  return [
    { tier: 'common', stage: 0, why: 'the newly turned, as many as there were people' },
    {
      tier: 'tough',
      stage: idx('panic'),
      why: lean
        ? 'the infected that went days without feeding have grown lean and fast'
        : 'the turned that have hardened over days are quicker and harder to stop',
    },
    {
      tier: 'heavy',
      stage: idx('collapse'),
      why: armour ? 'after weeks some of the turned have grown armoured skin' : 'the ones that fed through the collapse have grown heavy and strong',
    },
    {
      tier: 'boss',
      stage: idx('displacement'),
      why: armour ? 'months of changes have made a few of them huge' : 'a handful have fed and changed for so long they lead the crowds',
    },
  ];
}

export function outbreakThreat(ob: Outbreak, name: string): Threat {
  // Known from the day of the stage that shows it, counted from the campaign's day 1: how it spreads and what the
  // infected do once doctors compare notes; that they change only after weeks, at the collapse.
  const known = (id: OutbreakStage['id']) => ((ob.stages.find((s) => s.id === id)?.day ?? 0) - ob.startDay) * MINUTES_PER_DAY;
  return {
    kind: 'outbreak',
    name,
    origin: ob.origin,
    wants: 'to spread; the infected want only to feed',
    abilities: [
      { can: `spreads by ${ob.transmission}`, limit: `takes ${ob.incubation} to turn someone`, known: known('first-cases') },
      { can: ob.behavior.replace(/\.$/, '').toLowerCase(), limit: `stopped by ${ob.weaknesses.join(', ')}`, known: known('first-cases') },
      { can: ob.mutation.replace(/\.$/, '').toLowerCase(), limit: 'changes take days or weeks, never hours', known: known('collapse') },
    ],
    weaknesses: ob.weaknesses,
    initial: 'a fever going round, then a violent patient, then a rumour',
    misunderstood: 'that it is an ordinary disease that will pass',
    hidden: ob.cure === 'impossible' ? 'that nothing caused it that can be undone' : 'where it really came from, and who knew first',
    stages: ob.stages.map((s) => s.name),
    revelation: `it began with ${ob.origin}`,
    enemies: outbreakEnemies(ob),
  };
}
