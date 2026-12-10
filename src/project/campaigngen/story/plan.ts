/**
 * planStory: the whole story, planned before a word of any mission is written.
 *
 * Order of work (the ending is chosen before the first mission exists):
 * 1. words: the world's names and the genre's nouns, fixed for the campaign;
 * 2. the ending, the structure and the central mystery (a pattern from mysteries.ts);
 * 3. the cast: roles the mystery needs, a temperament and a voice each, an arc, a fate;
 * 4. the beats: the structure's fixed points, chapter shapes, then pacing-aware filling;
 * 5. payloads: clues, herrings, revelations, introductions, arc stages, deaths, setups, choices, so every mission
 *    changes something and nothing is revealed before its clues;
 * 6. the shared bible records (characters, facts, mysteries, objects, chapters, beats) and the review passes.
 */
import { Rng, hashString } from '../../../music/rng';
import type {
  Chapter,
  Character,
  CharStatus,
  Fact,
  MissionBeat,
  MissionPurpose,
  MissionType,
  Mystery,
  PlanStoryOptions,
  StatusChange,
  StoryObject,
  World,
} from '../types';
import { MINUTES_PER_DAY } from '../types';
import { BEATS, DILEMMAS, HOOKS, SAME_PLACE_HOOKS, STRUCTURES, TITLES, type Structure } from './beats';
import { ARCS, PATH_NAMES, RELATIONS, STAKES, TEMPERAMENTS, type Temperament } from './cast';
import { GENRE_NAMES, HORROR_WORDS, LEX, OUTBREAK_WORDS, bridgeFor, type Lex } from './genres';
import { ENDINGS, PATTERNS, SMALL_MYSTERIES, type ClueBy, type Pattern } from './mysteries';
import { allProvides } from '../compat';
import { NameMaker } from './names';
import { reviewPlan } from './quality';
import { fill, lower1, slug, spanWords, titleWord, type Ctx } from './text';
import type {
  ArcPath,
  Beat,
  CastRole,
  CraftCharacter,
  CraftClue,
  CraftMystery,
  CraftOptions,
  EndingKind,
  Era,
  MissionCraft,
  Setup,
  StoryChoice,
  StoryCraft,
  StoryPlanX,
  VoiceId,
} from './types';

/** How characters address the player, matching each genre's roles in order. */
// prettier-ignore
const CALLS: Record<string, string[]> = {
  zombie: ['Medic', 'Courier', 'Engineer', 'Private'], horror: ['Doctor', 'Assessor', 'Porter', 'Investigator'], military: ['Sergeant', 'Sapper', 'Scout', 'Corporal'],
  scifi: ['Engineer', 'Auditor', 'Diver', 'Officer'], fantasy: ['Sellsword', 'Brother', 'Forester', 'Writ-bearer'], ancient: ['Guide', 'Scribe', 'Guardsman', 'Surveyor'],
  prehistoric: ['Doc', 'Keeper', 'Pilot', 'Investigator'], industrial: ['Inspector', 'Rescue', 'Organiser', 'Engineer'], postapoc: ['Runner', 'Salvager', 'Rider', 'Mechanic'],
  urban: ['Reporter', 'Detective', 'Medic', 'Inspector'], western: ['Deputy', 'Hunter', 'Surveyor', 'Ma\'am'], hell: ['Officer', 'Contractor', 'Engineer', 'Doc'],
  wilderness: ['Ranger', 'Guide', 'Searcher', 'Doc'],
};

// prettier-ignore
const PATTERN_TITLES: Record<string, string[]> = {
  'early-call': ['The First Call', 'Forty Minutes Early', 'The First Call from {settlement}', 'Early at {settlement}'],
  'wrong-side': ['Admitted', 'The Inward Gate', 'Inside {settlement}', 'The Wrong Side of {settlement}'],
  'missing-are-threat': ['The Extra Shift', 'Thirty-One Names', 'The Missing of {settlement}', 'Who Left {settlement}'],
  'warning-not-call': ['Three Long, Three Short', 'Keep Away', 'Keep Away from {settlement}', 'What {settlement} Was Told'],
  'kind-lie': ['Two Days, Maybe Three', 'Good News Tonight', 'Good News from {settlement}', 'What They Told {settlement}'],
  'two-disasters': ['The Night Before', 'Cut Pages', 'Twice at {settlement}', 'The Other Night at {settlement}'],
  'the-bargain': ['The Lower Quarter', 'Terms', 'The Price of {settlement}', 'Terms for {settlement}'],
  'cure-is-cause': ['First in Line', 'The Treated', 'The Cure at {settlement}', 'Treated at {settlement}'],
  'it-happened-before': ['Twelve Missing Years', 'The Long Way Round', '{Settlement}, Again', 'The Last Time at {settlement}'],
  guarding: ['The Door at {Source}', 'Standing Guard', 'Watch on {settlement}', 'The Gate at {settlement}'],
  'stolen-credit': ['The Name on the Plaque', 'The One Who Stayed', 'Who Saved {settlement}', 'The Hero of {settlement}'],
};

// prettier-ignore
const IDEAS: Record<string, string> = {
  'early-call': 'what people will do to be seen doing the right thing', 'wrong-side': 'who a society decides it can spare',
  'missing-are-threat': 'the people a system uses up and then forgets', 'warning-not-call': 'the difference between being heard and being understood',
  'kind-lie': 'whether a kind lie is still a betrayal', 'two-disasters': 'how a catastrophe becomes a hiding place',
  'the-bargain': 'the arithmetic of who gets saved', 'cure-is-cause': 'the cost of refusing to admit a mistake',
  'it-happened-before': 'what a place chooses to forget, and what forgetting costs', guarding: 'mistaking a guard for a threat',
  'stolen-credit': 'the stories a town tells so it can live with itself',
};

// prettier-ignore
const TONES: Record<string, string> = {
  zombie: 'grim and humane, with dry humour in the worst moments', horror: 'slow dread, quiet rooms, small wrong details', military: 'tense and terse, the human cost always in view',
  scifi: 'isolated and procedural, wonder turning to unease', fantasy: 'folk-tale weight, cold and candlelit', ancient: 'sun-baked and solemn, old words with new teeth',
  prehistoric: 'humid and humbling, people out of their depth', industrial: 'soot, solidarity and anger', postapoc: 'scarce, stubborn, unexpectedly tender',
  urban: 'rain-slick and cynical, with a conscience', western: 'dust, silence and debts', hell: 'loud, sardonic and genuinely frightening underneath', wilderness: 'cold, vast and lonely',
};

const SMALL_TITLES: Record<string, string> = {
  stores: 'The Missing Bread',
  'night-visits': 'Night Visits',
  'early-leavers': 'The Tidy Houses',
  'extra-name': 'One Too Many',
  answering: 'Two Clicks',
  'chalk-marks': 'Chalk',
  'cut-line': 'The Cut Line',
  'old-map': 'The Field With a Doorstep',
};

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const GAP_MIN: Record<string, number> = { minutes: 90, hours: 8 * 60, day: MINUTES_PER_DAY, days: 3 * MINUTES_PER_DAY, weeks: 9 * MINUTES_PER_DAY };
const DURATION = 180;

function eraOf(world: World, lex: Lex): Era {
  const t = world.tech?.level;
  if (t === 'stone') return 'stone';
  if (t === 'bronze' || t === 'iron') return 'old';
  if (t === 'black-powder') return lex.era === 'old' ? 'old' : 'frontier';
  if (t === 'far-future') return 'future';
  return lex.era;
}

/** The campaign's fixed words: the world's own names first, the genre's nouns for the rest. */
function pickWords(world: World, lex: Lex, genre: string, rng: Rng, places: string[]): Record<string, string> {
  const p = <T>(a: readonly T[]) => rng.pick(a);
  const threat = p(lex.threat);
  const horror = world.horror ? HORROR_WORDS[world.horror.kind] : undefined;
  const hThreat = horror ? rng.pick(horror.threat) : null;
  const factions = world.factions ?? [];
  const friendly = factions.find((f) => !f.hostile && /military|company|council|order|court|guild|authority|government|board|church|temple/i.test(f.kind));
  const hostile = factions.find((f) => f.hostile);
  const w: Record<string, string> = {
    disaster: world.threat?.name ? lower1(world.threat.name) : horror ? p(horror.disaster) : p(lex.disaster),
    threat: hThreat ? hThreat[0] : threat[0],
    threatOne: hThreat ? hThreat[1] : threat[1],
    authority: friendly?.name ?? p(lex.authority),
    enemyGroup: hostile?.name ?? '',
    head: p(lex.head),
    relief: p(lex.relief),
    barrier: p(lex.barrier),
    comms: p(lex.comms),
    record: p(lex.record),
    cargo: p(lex.cargo),
    seal: p(lex.seal),
    workers: p(lex.workers),
    firstSign: p(lex.firstSign),
    cure: horror ? p(horror.cure) : p(lex.cure),
    alarm: p(lex.alarm),
    light: p(lex.light),
    motif: p(lex.motifs),
    comfort: p(lex.comforts),
    // Something to eat or drink, for lines that hand it over (not every comfort is a thing you can share).
    treat: p(
      lex.comforts
        .filter((c) => /coffee|\btea\b|peach|shortbread|chocolate|cider|bread|wine|beer|mango|pasty|dumpling|cobbler|pizza|trail mix|orange|mint/.test(c))
        .concat(lex.comforts.some((c) => /coffee|\btea\b|bread|wine|beer|cider|mint/.test(c)) ? [] : ['something hot to drink']),
    ),
    weather: p(lex.weather),
    dawn: lex.dawn,
    night: lex.night,
    region: world.geography?.region || p(lex.places),
    genreName: GENRE_NAMES[genre] ?? genre,
  };
  w.settlement = w.region;
  // Where it began is where it ends: the last place the campaign reaches; the workplace is one reached midway.
  w.source = places.length ? places[places.length - 1] : p(lex.source);
  w.workplace = places.length >= 3 ? places[Math.floor(places.length / 2)] : p(lex.workplace);
  w.place0 = places[0] ?? p(lex.places);
  if (horror) w.dread = horror.dread;
  return w;
}

interface Built {
  craft: CraftCharacter;
  name: string;
  temper: Temperament;
  kin: string;
  history: string;
}

/** The beats for n missions: fixed points first, then chapter shapes, then filling with an eye on pacing. */
function layoutBeats(n: number, st: Structure, chapters: { from: number; to: number }[], rng: Rng): Beat[] {
  if (n === 1) return ['climax'];
  if (n === 2) return ['arrival', 'climax'];
  if (n === 3) return ['arrival', 'reveal', 'climax'];
  if (n === 4) return ['arrival', 'midpoint', 'reveal', 'climax'];
  const beats: (Beat | null)[] = new Array(n).fill(null);
  const order: Beat[] = [
    'climax',
    'arrival',
    'reveal',
    'midpoint',
    'dark',
    'turn',
    'loss',
    'herring',
    'escalate',
    'complication',
    'confront',
    'choice',
    'introduce',
  ];
  const anchors = [...st.anchors].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
  for (const [b, f] of anchors) {
    let at = f >= 1 ? n - 1 : f <= 0 ? 0 : clamp(Math.round(f * (n - 1)), 1, n - 2);
    let step = 0;
    while (beats[at] && step < n) {
      step++;
      const cand = at + (step % 2 ? step : -step);
      if (cand > 0 && cand < n - 1 && !beats[cand]) at = cand;
    }
    if (!beats[at]) beats[at] = b;
  }
  if (n >= 8 && !beats[n - 2]) beats[n - 2] = 'gather';
  // Every structure needs its answer before the end, and a long one its low point.
  const placeIn = (b: Beat, frac: number) => {
    if (beats.includes(b)) return;
    const want = clamp(Math.round(frac * (n - 1)), 1, n - 2);
    for (let d = 0; d < n; d++)
      for (const at of [want - d, want + d])
        if (at > 0 && at < n - 1 && !beats[at]) {
          beats[at] = b;
          return;
        }
  };
  placeIn('reveal', 0.78);
  if (n >= 8) placeIn('dark', 0.68);
  // Long campaigns: every chapter opens on someone or something new and closes on a turn.
  if (chapters.length > 3)
    for (const c of chapters.slice(0, -1)) {
      if (!beats[c.from]) beats[c.from] = rng.pick(['introduce', 'investigate', 'quiet'] as Beat[]);
      if (!beats[c.to]) beats[c.to] = 'turn';
    }
  const fill = Object.entries(st.fill) as [Beat, number][];
  let sinceQuiet = 0;
  for (let i = 0; i < n; i++) {
    const b0 = beats[i];
    if (b0) {
      sinceQuiet = b0 === 'quiet' || b0 === 'gather' ? 0 : sinceQuiet + 1;
      continue;
    }
    const prev = [beats[i - 1], beats[i - 2]].filter(Boolean) as Beat[];
    const hot = prev.length === 2 && prev.every((b) => BEATS[b].intensity >= 0.7);
    let pick: Beat;
    if (n > 8 && sinceQuiet >= 5) pick = 'quiet';
    else {
      const pool = fill.filter(([b]) => !(hot && BEATS[b].intensity >= 0.6) && !(prev[0] === b && prev[1] === b));
      const list = pool.length ? pool : fill;
      pick = rng.weighted(
        list.map((x) => x[0]),
        list.map((x) => x[1]),
      );
    }
    beats[i] = pick;
    sinceQuiet = pick === 'quiet' ? 0 : sinceQuiet + 1;
  }
  return beats as Beat[];
}

function chapterCount(n: number): number {
  if (n <= 4) return 1;
  if (n <= 9) return 3;
  if (n <= 20) return 4;
  if (n <= 40) return 5;
  return Math.min(10, Math.ceil(n / 10));
}

function splitChapters(n: number, k: number): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  for (let c = 0; c < k; c++) out.push({ from: Math.round((c * n) / k), to: Math.round(((c + 1) * n) / k) - 1 });
  return out;
}

export function planStory(
  world: World,
  length: number,
  seed: string,
  options: PlanStoryOptions & CraftOptions = { story: 0.6, horror: 0.5, documents: 0.6 },
): StoryPlanX {
  const n = clamp(Math.round(length) || 1, 1, 100);
  const root = new Rng(hashString(`story|${seed}|${n}`));
  const genre = LEX[world.primary] ? world.primary : 'zombie';
  const lex = LEX[genre];
  const era = eraOf(world, lex);
  const worldPlaces = world.places ?? [];

  // ------------------------------------------------------------ places per mission (the climax at the source)
  const placeOf: (string | undefined)[] = [];
  const placeName: string[] = [];
  if (worldPlaces.length) {
    const k = worldPlaces.length;
    for (let i = 0; i < n; i++) {
      const at = n === 1 ? 0 : Math.min(k - 1, Math.floor((i * k) / n));
      placeOf.push(worldPlaces[at].id);
      placeName.push(worldPlaces[at].name);
    }
  } else {
    const pr = root.fork('places');
    const names = [...lex.places].sort(() => pr.next() - 0.5);
    for (let i = 0; i < n; i++) {
      placeOf.push(undefined);
      placeName.push(names[Math.min(names.length - 1, Math.floor((i * names.length) / n))]);
    }
  }
  const distinctPlaces = [...new Set(placeName)];
  const words = pickWords(world, lex, genre, root.fork('words'), distinctPlaces);

  // ------------------------------------------------------------ ending, structure, central pattern
  const rs = root.fork('structure');
  const suits = STRUCTURES.filter((s) => s.suits.includes(genre));
  const structure = STRUCTURES.find((s) => s.id === options.structure) ?? rs.pick(suits.length && rs.chance(0.75) ? suits : STRUCTURES);
  const ending: EndingKind = options.ending ?? rs.pick(structure.endings);
  const patterns = PATTERNS.filter((p) => p.layers.includes('central') && !p.not?.includes(genre));
  const fitting = patterns.filter((p) => p.endings.includes(ending));
  // DESC: a description that names who is behind it picks a mystery with that culprit (the same draw otherwise).
  const steer = options.steer;
  const byCulprit = (l: Pattern[]) => (steer?.culprit ? l.filter((p) => p.culprit === steer.culprit) : l);
  const pattern: Pattern = rs.pick(
    byCulprit(fitting).length ? byCulprit(fitting) : byCulprit(patterns).length ? byCulprit(patterns) : fitting.length ? fitting : patterns,
  );

  // ------------------------------------------------------------ chapters and beats
  const k = steer?.chapters ? clamp(Math.round(steer.chapters), 1, n) : chapterCount(n);
  const chapterSpans = splitChapters(n, k);
  const beats = layoutBeats(n, structure, chapterSpans, root.fork('beats'));
  const firstOf = (b: Beat, from = 0) => beats.findIndex((x, i) => i >= from && x === b);
  // DESC: the villain held back: the reveal moves to the first mission it may happen in (swapped, so no beat is lost).
  if (steer?.revealFrom !== undefined && n >= 3) {
    const want = clamp(Math.round(steer.revealFrom), 1, n - 2);
    const r = firstOf('reveal');
    if (r >= 0 && r < want) [beats[r], beats[want]] = [beats[want], beats[r]];
    else if (r < 0) beats[want] = 'reveal';
  }
  const revealAt = n === 1 ? 0 : Math.max(firstOf('reveal'), 0) || n - 1;

  // Estimated start of each mission (minutes from day 1, 00:00); CAMP's outline holds the real times.
  const start: number[] = [];
  {
    let t = 6 * 60;
    for (let i = 0; i < n; i++) {
      start.push(t);
      const gap = BEATS[beats[i + 1] ?? 'climax'].gap[0];
      t += DURATION + GAP_MIN[gap];
    }
  }
  const dayOf = (i: number) => Math.floor(start[i] / MINUTES_PER_DAY) + 1;
  // When the disaster began (minutes from day one): the outbreak's start, else the first sign in the world's history.
  const began = world.outbreak
    ? -world.outbreak.startDay * MINUTES_PER_DAY
    : Math.min(0, ...(world.history ?? []).filter((h) => /first (sign|case)/i.test(h.title)).map((h) => h.at));
  const spanAt = (i: number) => spanWords(start[Math.max(0, Math.min(n - 1, i))] - began);

  // ------------------------------------------------------------ cast
  const rc = root.fork('cast');
  const namer = new NameMaker(rc.fork('names'), era, genre);
  const stakeDrawn = rc.pick(n >= 3 ? STAKES : STAKES.filter((s) => !s.kin));
  // DESC: someone the description makes kin to the player: a kin stake (they are the one being looked for).
  const kinStakes = STAKES.filter((s) => s.kin);
  const stake = steer?.people?.some((p) => p.kin) && n >= 3 ? kinStakes[hashString(`${seed}|kin`) % kinStakes.length] : stakeDrawn;
  const roleIndex = rc.int(0, lex.roles.length - 1);
  const player: StoryCraft['player'] = { role: steer?.player || lex.roles[roleIndex], stake: '', payoff: '' };
  const call = (CALLS[genre] ?? [])[roleIndex] ?? 'you';

  const wanted: CastRole[] = ['handler', 'witness'];
  const need = (r: CastRole | '') => {
    if (r && r !== 'antagonist' && !wanted.includes(r)) wanted.push(r);
  };
  need(pattern.culprit);
  if (n >= 3) need('authority');
  if (n >= 3) need('companion');
  if (n >= 4) need(pattern.suspect);
  if (n >= 5) need('oldhand');
  if (n >= 8) need('innocent');
  if (n >= 8) need('rival');
  for (const c of pattern.clues) if (n >= 6 && c.by !== 'ordinary' && c.by !== 'culprit' && c.by !== 'suspect') need(c.by);
  const hostile = (world.factions ?? []).find((f) => f.hostile);
  const groupAntagonist = !!hostile && n >= 10;
  if (groupAntagonist) wanted.push('antagonist');

  const usedTemper = new Set<string>();
  const voiceCount: Record<string, number> = {};
  const usedTitle = new Set<string>();
  const pathCount: Record<string, number> = {};
  const cast: Built[] = [];
  const makeChar = (role: CastRole, idx: number): Built => {
    const fits = TEMPERAMENTS.filter((t) => t.roles.includes(role) && !usedTemper.has(t.id));
    const pool = fits.length ? fits : TEMPERAMENTS.filter((t) => !usedTemper.has(t.id));
    const fresher = pool.filter((t) => (voiceCount[t.voice] ?? 0) === Math.min(...pool.map((x) => voiceCount[x.voice] ?? 0)));
    const temper = rc.pick(fresher.length ? fresher : pool.length ? pool : TEMPERAMENTS);
    usedTemper.add(temper.id);
    voiceCount[temper.voice] = (voiceCount[temper.voice] ?? 0) + 1;
    const nm = namer.person();
    const titles = lex.titles[role] ?? ['survivor'];
    const freshTitles = titles.filter((t) => !usedTitle.has(t));
    const title = rc.pick(freshTitles.length ? freshTitles : titles);
    usedTitle.add(title);
    const id = `${role}${idx ? idx + 1 : ''}_${slug(nm.first)}`;
    const least = Math.min(...temper.arcs.map((a) => pathCount[a] ?? 0));
    const path: ArcPath = rc.pick(temper.arcs.filter((a) => (pathCount[a] ?? 0) === least));
    pathCount[path] = (pathCount[path] ?? 0) + 1;
    const craft: CraftCharacter = {
      id,
      short: nm.first,
      role,
      title,
      voice: temper.voice as VoiceId,
      temperament: temper.id,
      want: '',
      fear: '',
      contradiction: '',
      habit: temper.habit,
      secret: '',
      arc: { path, stages: [], outcome: ARCS[path].outcome },
      fate: { kind: 'lives', mission: -1, how: '' },
      remote: role === 'handler' || role === 'antagonist',
    };
    return { craft, name: nm.name, temper, kin: '', history: '' };
  };
  for (const p of steer?.people ?? []) if (p.role !== 'antagonist' && !wanted.includes(p.role)) wanted.push(p.role);
  for (const role of wanted) cast.push(makeChar(role, cast.filter((c) => c.craft.role === role).length));
  // DESC: the people the description names take the roles it gives them (a second one of a role is added).
  const named = new Set<Built>();
  for (const p of steer?.people ?? []) {
    const role = p.role === 'antagonist' ? 'authority' : p.role;
    let c = cast.find((x) => x.craft.role === role && !named.has(x) && !x.craft.id.startsWith('guest'));
    if (!c) {
      c = makeChar(role, cast.filter((x) => x.craft.role === role).length);
      cast.push(c);
    }
    named.add(c);
    c.name = p.name;
    const parts = p.name.split(/\s+/);
    c.craft.short = p.title && parts.length > 1 && !p.kin ? `${p.title} ${parts[parts.length - 1]}` : parts[0];
    if (p.title) c.name = `${p.title} ${p.name}`;
    if (p.kin) c.kin = p.kin;
  }
  const byRole = (r: CastRole) => cast.find((c) => c.craft.role === r);
  const culprit = pattern.culprit ? byRole(pattern.culprit) : undefined;
  let suspect = byRole(pattern.suspect);
  if (suspect && suspect === culprit) suspect = cast.find((c) => c !== culprit && c.craft.role !== 'handler');
  const witness = byRole('witness')!;
  const handler = byRole('handler')!;

  // The player's stake; a kin stake makes the witness someone the player loves, missing until found.
  const kinSteer = cast.find((c) => named.has(c) && c.kin);
  const relation = kinSteer ? (rc.pick(RELATIONS), kinSteer.kin) : rc.pick(RELATIONS);
  if (stake.kin && !kinSteer) witness.kin = relation;
  // Chapter guests in long campaigns: someone new in each chapter, so a hundred missions are not the same faces.
  if (n >= 30)
    chapterSpans.slice(1, -1).forEach((_c, i) => {
      const g = makeChar(i % 2 ? 'companion' : 'witness', cast.length);
      g.craft.id = `guest${i + 1}_${slug(g.name.split(' ')[0])}`;
      cast.push(g);
    });

  // Text context for the plan (people and words).
  const ctxBase: Ctx = { ...words, _v: seed, call, relation, kin: named.has(witness) ? witness.craft.short : witness.name.split(' ')[0], span: spanAt(revealAt) };
  for (const c of cast) {
    ctxBase[c.craft.role] ??= c.craft.short;
    ctxBase[`${c.craft.role}Full`] ??= c.name;
  }
  if (culprit) Object.assign(ctxBase, { culprit: culprit.craft.short, culpritFull: culprit.name, culpritTitle: culprit.craft.title });
  if (suspect) Object.assign(ctxBase, { suspect: suspect.craft.short });
  const job = () => rc.pick(lex.jobs);
  for (const c of cast) {
    const t = c.temper;
    const cx = { ...ctxBase, job: job() };
    c.craft.want = fill(t.want, cx);
    c.craft.fear = fill(t.fear, cx);
    c.craft.contradiction = fill(t.contradiction, cx);
    c.history = fill(t.history, cx);
  }
  player.stake = fill(stake.text, ctxBase);
  player.payoff = fill(stake.payoff, ctxBase);

  // ------------------------------------------------------------ first appearances
  const firstAppear = new Map<string, number>();
  firstAppear.set(handler.craft.id, 0);
  const introSlots = beats.map((b, i) => (b === 'introduce' || b === 'rescue' ? i : -1)).filter((i) => i > 0);
  const laterFirst = (frac: number) => (n <= 2 ? 0 : clamp(Math.round(frac * (n - 1)), 0, Math.max(0, revealAt - 1)));
  const takeSlot = (near: number) => {
    if (!introSlots.length) return near;
    let best = introSlots[0];
    for (const s of introSlots) if (Math.abs(s - near) < Math.abs(best - near)) best = s;
    introSlots.splice(introSlots.indexOf(best), 1);
    return Math.min(best, Math.max(0, revealAt - 1));
  };
  for (const c of cast) {
    if (firstAppear.has(c.craft.id)) continue;
    const r = c.craft.role;
    let f = 0;
    if (c.craft.id.startsWith('guest')) continue;
    if (r === 'witness') f = n >= 5 ? takeSlot(Math.round(n * (witness.kin ? 0.35 : 0.2))) : 0;
    else if (r === 'companion' || r === 'authority') f = n >= 6 && r === 'companion' ? takeSlot(1) : 0;
    else if (r === 'oldhand') f = laterFirst(0.15);
    else if (r === 'rival') f = takeSlot(Math.round(n * 0.25));
    else if (r === 'innocent') f = takeSlot(Math.round(n * 0.3));
    else if (r === 'antagonist') f = laterFirst(0.2);
    if (c === culprit || c === suspect) f = Math.min(f, Math.max(0, Math.round(n * 0.25)));
    firstAppear.set(c.craft.id, clamp(f, 0, n - 1));
  }
  // Guests: the first mission of their chapter.
  cast.filter((c) => c.craft.id.startsWith('guest')).forEach((c, i) => firstAppear.set(c.craft.id, chapterSpans[i + 1]?.from ?? 0));

  // ------------------------------------------------------------ per-mission craft
  const missions: MissionCraft[] = beats.map((beat, i) => ({
    index: i,
    title: '',
    beat,
    intensity: BEATS[beat].intensity,
    day: dayOf(i),
    start: start[i],
    placeName: placeName[i],
    introduces: [],
    clues: [],
    herrings: [],
    clears: [],
    reveals: [],
    deaths: [],
    departs: [],
    arcStages: [],
    setups: [],
    payoffs: [],
    choice: '',
    acknowledges: [],
    antagonist: false,
    hook: '',
    purpose: '',
  }));
  for (const c of cast) {
    const f = firstAppear.get(c.craft.id)!;
    if (f > 0 || c.craft.role !== 'handler') missions[f].introduces.push(c.craft.id);
  }

  // ------------------------------------------------------------ facts and mysteries
  const facts: Fact[] = [];
  const fact = (f: Omit<Fact, 'canon' | 'knownBy'> & { knownBy?: Fact['knownBy'] }): Fact => {
    const full: Fact = { knownBy: [], canon: 'generated', ...f };
    facts.push(full);
    return full;
  };
  const ctxFor = (extra: Ctx = {}) => ({ ...ctxBase, ...extra });
  const mysteries: CraftMystery[] = [];
  const BEFORE = -3 * MINUTES_PER_DAY;

  /** Where a clue's carrier is a cast role: the person, or null when that role is not in the cast (then an ordinary document). */
  const carrierOf = (by: ClueBy): Built | null => {
    if (by === 'ordinary') return null;
    if (by === 'culprit') return culprit ?? null;
    if (by === 'suspect') return suspect ?? null;
    return byRole(by) ?? null;
  };

  const placeClues = (count: number, from: number, to: number, stages: number[]): number[] => {
    // Spread `count` clue missions over [from, to], keeping stage order (early stages early).
    const out: number[] = [];
    const span = Math.max(1, to - from + 1);
    for (let j = 0; j < count; j++) {
      const frac = count === 1 ? 0.5 : (stages[j] / 2) * 0.85 + (j / (count - 1)) * 0.15;
      out.push(clamp(from + Math.floor(frac * (span - 1)), from, to));
    }
    return out;
  };

  /** Questions that name only people the player knows from the first mission (or from before it). */
  const askable = (qs: string[]) => {
    const ok = qs.filter((q) =>
      [...q.matchAll(/\{([a-z]+)\}/g)].every((m) => {
        const c =
          m[1] === 'culprit'
            ? culprit
            : m[1] === 'suspect'
              ? suspect
              : (['handler', 'witness', 'oldhand', 'rival', 'innocent', 'companion', 'authority'] as string[]).includes(m[1])
                ? byRole(m[1] as CastRole)
                : undefined;
        return !c || c.kin || (firstAppear.get(c.craft.id) ?? 0) === 0;
      }),
    );
    return ok.length ? ok : qs;
  };
  // Central mystery.
  {
    const ctx = ctxFor();
    const truthId = 'truth_central';
    const truthText = fill(pattern.truth, ctx);
    const kw = pattern.keywords.map((x) => fill(x, ctx));
    fact({ id: truthId, text: truthText, truth: 'confirmed', at: BEFORE, reveal: revealAt, keywords: kw });
    const allClues = [...pattern.clues].sort((a, b) => a.stage - b.stage);
    const room = n === 1 ? 2 : Math.max(1, Math.min(allClues.length, revealAt));
    // Keep the spread of stages: always one of the first and last.
    const chosen =
      allClues.length <= room ? allClues : [allClues[0], ...allClues.slice(1, -1).slice(0, room - 2), allClues[allClues.length - 1]].slice(0, room);
    const lastClue = n === 1 ? 0 : Math.max(0, revealAt - 1);
    const at =
      n === 1
        ? chosen.map(() => 0)
        : placeClues(
            chosen.length,
            0,
            lastClue,
            chosen.map((c) => c.stage),
          );
    const clues: CraftClue[] = chosen.map((c, j) => {
      const who = carrierOf(c.by);
      const id = `clue_central_${j + 1}`;
      // A clue said aloud needs its speaker there and alive; otherwise it becomes a document by that person (or anyone).
      const mission = at[j];
      const speakerReady = !!who && (firstAppear.get(who.craft.id) ?? 0) <= mission;
      const carrier = c.carrier === 'dialogue' && speakerReady ? 'dialogue' : 'document';
      const by = who && (carrier === 'dialogue' || speakerReady || who.craft.role === 'witness') ? who.craft.id : '';
      const text = fill(c.text, ctx);
      fact({ id, text, truth: 'confirmed', at: BEFORE, reveal: mission, keywords: [], knownBy: by ? [{ who: by, from: BEFORE }] : [] });
      missions[mission].clues.push(id);
      return { fact: id, mission, carrier, by, text, misleading: false };
    });
    let herring: CraftMystery['herring'] = null;
    if (n >= 4 && suspect) {
      const hm = clamp(Math.max(Math.max(firstOf('herring'), 1) || Math.round(n * 0.33), firstAppear.get(suspect.craft.id) ?? 0), 1, revealAt - 1);
      const cleared = clamp(Math.max(firstOf('midpoint', hm + 1), hm + 1), hm + 1, revealAt);
      const hText = fill(pattern.herring.text, ctx);
      const cText = fill(pattern.herring.cleared, { ...ctx, span: spanAt(cleared) });
      fact({ id: 'herring_central', text: hText, truth: 'mistaken', at: BEFORE, reveal: hm, keywords: [] });
      fact({
        id: 'herring_central_cleared',
        text: cText,
        truth: 'confirmed',
        at: BEFORE,
        reveal: cleared,
        keywords: [],
        knownBy: [{ who: suspect.craft.id, from: BEFORE }],
      });
      missions[hm].herrings.push('herring_central');
      missions[cleared].clears.push('herring_central_cleared');
      herring = { fact: 'herring_central', mission: hm, text: hText, cleared, clearText: cText, suspect: suspect.craft.id };
    }
    if (culprit) facts.find((f) => f.id === truthId)!.knownBy.push({ who: culprit.craft.id, from: BEFORE });
    missions[revealAt].reveals.push('central');
    mysteries.push({
      id: 'central',
      layer: 'central',
      pattern: pattern.id,
      question: fill(root.fork('q').pick(askable(pattern.question)), ctx),
      truth: truthText,
      truthFact: truthId,
      clues,
      herring,
      revealAt,
      revealText: fill(pattern.reveal, ctx),
      revealer: culprit?.craft.id ?? '',
      consequence: fill(pattern.consequence, ctx),
      knownBy: culprit ? [culprit.craft.id] : [],
    });
  }

  // A second, world-history layer for long campaigns: an older truth under the new one.
  if (n >= 40) {
    const rw = root.fork('world-layer');
    const options2 = PATTERNS.filter((p) => p.layers.includes('chapter') && p.id !== pattern.id && !p.not?.includes(genre) && p.culprit !== 'handler');
    const p2 = rw.pick(options2);
    const holder = byRole(p2.culprit || 'oldhand') ?? byRole('oldhand');
    const ctx = ctxFor(holder ? { culprit: holder.craft.short, culpritFull: holder.name, culpritTitle: holder.craft.title } : {});
    const rAt = clamp(Math.round(n * 0.6), 2, revealAt - 1);
    const truth = fill(p2.truth, ctx);
    fact({
      id: 'truth_world',
      text: truth,
      truth: 'confirmed',
      at: BEFORE,
      reveal: rAt,
      keywords: [],
      knownBy: holder ? [{ who: holder.craft.id, from: BEFORE }] : [],
    });
    const cl = p2.clues.slice(0, 3);
    const at = placeClues(
      cl.length,
      Math.round(n * 0.1),
      rAt - 1,
      cl.map((c) => c.stage),
    );
    const clues: CraftClue[] = cl.map((c, j) => {
      const id = `clue_world_${j + 1}`;
      const text = fill(c.text, ctx);
      fact({ id, text, truth: 'confirmed', at: BEFORE, reveal: at[j], keywords: [] });
      missions[at[j]].clues.push(id);
      return { fact: id, mission: at[j], carrier: 'document', by: '', text, misleading: false };
    });
    missions[rAt].reveals.push('world');
    mysteries.push({
      id: 'world',
      layer: 'world',
      pattern: p2.id,
      question: fill(rw.pick(p2.question), ctx),
      truth,
      truthFact: 'truth_world',
      clues,
      herring: null,
      revealAt: rAt,
      revealText: fill(p2.reveal, ctx),
      revealer: holder?.craft.id ?? '',
      consequence: fill(p2.consequence, ctx),
      knownBy: holder ? [holder.craft.id] : [],
    });
  }

  // Chapter mysteries (long campaigns): one small question per chapter, answered at its end.
  if (n >= 16) {
    const rm = root.fork('chapter-mysteries');
    const pool = [...SMALL_MYSTERIES].sort(() => rm.next() - 0.5);
    chapterSpans.slice(0, -1).forEach((span, ci) => {
      const sm = pool[ci % pool.length];
      if (ci >= pool.length) return;
      const len = span.to - span.from + 1;
      if (len < 3) return;
      const met = (r: CastRole) => {
        const c = byRole(r);
        return c && (firstAppear.get(c.craft.id) ?? 0) <= span.from ? c : undefined;
      };
      const holder = met(sm.by);
      const placeHere = placeName[span.from + 1] ?? placeName[span.from];
      const ctx = ctxFor({
        place: placeHere,
        innocent: met('innocent')?.craft.short ?? 'the youngest of them',
        oldhand: met('oldhand')?.craft.short ?? 'the oldest of them',
        rival: met('rival')?.craft.short ?? 'a stranger',
      });
      const id = `ch${ci + 1}`;
      const truth = fill(sm.truth, ctx);
      fact({
        id: `truth_${id}`,
        text: truth,
        truth: 'confirmed',
        at: BEFORE,
        reveal: span.to,
        keywords: [],
        knownBy: holder ? [{ who: holder.craft.id, from: BEFORE }] : [],
      });
      const at = placeClues(sm.clues.length, span.from, span.to - 1, [0, 1, 2]);
      const clues: CraftClue[] = sm.clues.map((t, j) => {
        const fid = `clue_${id}_${j + 1}`;
        const text = fill(t, ctx);
        fact({ id: fid, text, truth: 'confirmed', at: BEFORE, reveal: at[j], keywords: [] });
        missions[at[j]].clues.push(fid);
        return { fact: fid, mission: at[j], carrier: 'document', by: '', text, misleading: false };
      });
      missions[span.to].reveals.push(id);
      mysteries.push({
        id,
        layer: 'chapter',
        pattern: sm.id,
        question: fill(sm.question, ctx),
        truth,
        truthFact: `truth_${id}`,
        clues,
        herring: null,
        revealAt: span.to,
        revealText: fill(sm.reveal, ctx),
        revealer: holder?.craft.id ?? '',
        consequence: '',
        knownBy: holder ? [holder.craft.id] : [],
      });
    });
  }

  // ------------------------------------------------------------ fates (deaths are earned: seen at least twice first)
  const rf = root.fork('fates');
  const deathCount = n <= 3 ? 0 : n <= 10 ? 1 : n <= 30 ? 2 : n <= 60 ? 3 : 4;
  const deathBeats = beats.map((b, i) => (b === 'loss' || b === 'dark' ? i : -1)).filter((i) => i > 0);
  if ((ending === 'sacrificial' || ending === 'tragic') && n >= 4) deathBeats.unshift(n - 1);
  const mortal = cast.filter((c) => !['handler', 'innocent'].includes(c.craft.role) && c !== culprit && !c.kin);
  const killed: string[] = [];
  for (const at of deathBeats) {
    if (killed.length >= deathCount) break;
    const need = n >= 10 ? 3 : 2;
    const cands = mortal.filter((c) => !killed.includes(c.craft.id) && (firstAppear.get(c.craft.id) ?? 0) <= at - need);
    const pref = cands.filter((c) => c.craft.arc.path === 'sacrifice' || c.craft.role === 'companion' || c.craft.role === 'oldhand');
    const who = rf.pick(pref.length ? pref : cands.length ? cands : [null as unknown as Built]);
    if (!who) continue;
    killed.push(who.craft.id);
    who.craft.fate = { kind: 'dies', mission: at, how: at === n - 1 ? 'stays behind so the rest can get out' : 'does not make it out' };
    if (at === n - 1) who.craft.arc = { path: 'sacrifice', stages: [], outcome: ARCS.sacrifice.outcome };
    missions[at].deaths.push(who.craft.id);
  }
  // Guests leave at the end of their chapter (or die there, if the chapter turns on a loss).
  cast
    .filter((c) => c.craft.id.startsWith('guest'))
    .forEach((c, i) => {
      const end = chapterSpans[i + 1]?.to ?? n - 1;
      if (c.craft.fate.kind !== 'lives' || end >= n - 1) return;
      c.craft.fate = { kind: 'leaves', mission: end, how: 'goes their own way at the end of the chapter' };
      missions[end].departs.push(c.craft.id);
    });
  if (culprit && culprit !== handler && n >= 3) {
    if (revealAt < n - 1) {
      culprit.craft.fate = { kind: 'leaves', mission: revealAt, how: 'runs once the truth is out' };
      missions[revealAt].departs.push(culprit.craft.id);
    } else culprit.craft.fate = { kind: 'lives', mission: -1, how: 'lives with it, in front of everyone' };
  }
  const antagChar = byRole('antagonist');
  if (antagChar) {
    antagChar.craft.fate = { kind: 'dies', mission: n - 1, how: 'falls at the end' };
    missions[n - 1].deaths.push(antagChar.craft.id);
  }
  // A sacrifice arc ends in a sacrifice: someone who simply lives grows instead.
  for (const c of cast)
    if (c.craft.arc.path === 'sacrifice' && c.craft.fate.kind === 'lives') c.craft.arc = { path: 'growth', stages: [], outcome: ARCS.growth.outcome };
  const lastFor = (c: Built) => (c.craft.fate.kind === 'lives' ? n - 1 : c.craft.fate.mission);

  // ------------------------------------------------------------ secrets (character mysteries)
  const rsec = root.fork('secrets');
  const secretCount = n < 6 ? 0 : n < 20 ? 1 : n < 50 ? 3 : 5;
  const keepers = cast.filter((c) => c !== culprit && c.craft.role !== 'antagonist' && lastFor(c) - (firstAppear.get(c.craft.id) ?? 0) >= 3);
  for (const c of keepers.sort(() => rsec.next() - 0.5).slice(0, secretCount)) {
    const f = firstAppear.get(c.craft.id) ?? 0;
    const end = lastFor(c);
    const clueAt = clamp(f + 1, f, end - 1);
    const admitAt = clamp(Math.round((f + end) / 2) + 1, clueAt + 1, end);
    const ctx = ctxFor({ name: c.craft.short, job: job() });
    const sid = `secret_${c.craft.id}`;
    fact({
      id: sid,
      text: `${c.name} ${fill(c.temper.secret.text, ctx)}`,
      truth: 'confirmed',
      at: BEFORE,
      reveal: admitAt,
      keywords: [],
      knownBy: [{ who: c.craft.id, from: BEFORE }],
    });
    fact({ id: `${sid}_clue`, text: fill(c.temper.secret.clue, ctx), truth: 'confirmed', at: BEFORE, reveal: clueAt, keywords: [] });
    c.craft.secret = sid;
    missions[clueAt].clues.push(`${sid}_clue`);
    missions[admitAt].reveals.push(`char_${c.craft.id}`);
    mysteries.push({
      id: `char_${c.craft.id}`,
      layer: 'character',
      pattern: c.temper.id,
      question: `What is ${c.craft.short} not saying?`,
      truth: fill(c.temper.secret.text, ctx),
      truthFact: sid,
      clues: [
        { fact: `${sid}_clue`, mission: clueAt, carrier: 'document', by: '', text: `${c.craft.short}: ${fill(c.temper.secret.clue, ctx)}`, misleading: false },
      ],
      herring: null,
      revealAt: admitAt,
      revealText: fill(c.temper.secret.admit, ctx),
      revealer: c.craft.id,
      consequence: '',
      knownBy: [c.craft.id],
    });
  }

  // ------------------------------------------------------------ arcs: three marked stages per major character
  const usedArcLines = new Set<string>();
  const majors = cast.filter((c) => !c.craft.id.startsWith('guest') && lastFor(c) - (firstAppear.get(c.craft.id) ?? 0) >= 2);
  for (const c of majors) {
    const f = firstAppear.get(c.craft.id) ?? 0;
    const end = lastFor(c);
    const secretTurn = c.craft.secret ? mysteries.find((m) => m.truthFact === c.craft.secret)?.revealAt : undefined;
    const turn = c === culprit ? revealAt : (secretTurn ?? Math.round((f + end) / 2));
    const fin = c.craft.fate.kind === 'lives' ? Math.max(turn, end - (n >= 8 ? 1 : 0)) : end;
    const marks = [f, clamp(turn, f, fin), fin];
    const arc = ARCS[c.craft.arc.path];
    c.craft.arc.stages = marks.map((m, s) => {
      const pool = arc.stages[s][1].map((l) => fill(l, ctxBase));
      // Never a line that sounds like someone else's defining trait (it would read as theirs).
      const others = cast.filter((o) => o !== c).map((o) => contentWords(`${o.temper.contradiction} ${o.temper.want} ${o.temper.fear}`));
      const own = pool.filter((l) => !others.some((w) => [...contentWords(l)].filter((x) => w.has(x)).length >= 2));
      const fresh = (own.length ? own : pool).filter((l) => !usedArcLines.has(l));
      const line = rc.pick(fresh.length ? fresh : own.length ? own : pool);
      usedArcLines.add(line);
      return { mission: m, state: arc.stages[s][0], line };
    });
    marks.forEach((m, s) => missions[m].arcStages.push(`${c.craft.id}:${s}`));
  }

  // ------------------------------------------------------------ setups and payoffs
  const rsu = root.fork('setups');
  const setups: Setup[] = [];
  const owner = witness.kin ? witness : (byRole('companion') ?? handler);
  const plantAt = n === 1 ? 0 : clamp(Math.round(n * 0.12), 0, Math.max(0, Math.floor((n - 1) / 3)));
  setups.push({
    id: 'motif_main',
    mission: plantAt,
    plant: fill(`${owner.craft.short}'s {motif}`, ctxBase),
    motif: words.motif,
    payoffMission: n - 1,
    payoff: fill(`{motif}, which belonged to ${owner.craft.short}, comes back at the end`, ctxBase),
  });
  missions[plantAt].setups.push('motif_main');
  missions[n - 1].payoffs.push('motif_main');
  if (n >= 10) {
    const mid = clamp(Math.round(n * 0.6), plantAt + 1, n - 2);
    setups.push({ id: 'motif_echo', mission: plantAt, plant: words.motif, motif: words.motif, payoffMission: mid, payoff: `${words.motif} turns up again` });
    missions[mid].payoffs.push('motif_echo');
  }
  // The first place returns at the end (circular endings), or the opening question does.
  setups.push({
    id: 'first_place',
    mission: 0,
    plant: words.place0,
    motif: words.place0,
    payoffMission: n - 1,
    payoff: `the ending looks back at ${words.place0}`,
  });
  missions[n - 1].payoffs.push('first_place');
  // Long campaigns: the dead leave something behind.
  if (n >= 20)
    for (const id of killed.slice(0, 3)) {
      const c = cast.find((x) => x.craft.id === id)!;
      const free = lex.motifs.filter((m) => m !== words.motif && !setups.some((x) => x.motif === m));
      if (!free.length) continue;
      const obj = rsu.pick(free);
      const f = firstAppear.get(id) ?? 0;
      const sid = `keepsake_${id}`;
      setups.push({
        id: sid,
        mission: f,
        plant: `${c.craft.short}'s ${obj}`,
        motif: obj,
        payoffMission: c.craft.fate.mission,
        payoff: `${c.craft.short}'s ${obj} is left behind`,
      });
      missions[f].setups.push(sid);
      missions[c.craft.fate.mission].payoffs.push(sid);
    }

  // ------------------------------------------------------------ choices
  const rch = root.fork('choices');
  const choices: StoryChoice[] = [];
  if (options.choices !== false && n >= 3) {
    // Choices scale with the campaign: one in a short run, one every five or six missions in a long one.
    const count = n <= 4 ? 1 : n <= 8 ? 2 : n <= 14 ? 3 : n <= 22 ? 4 : n <= 35 ? 5 : n <= 60 ? 7 : 9;
    const spots = new Set<number>();
    beats.forEach((b, i) => b === 'choice' && spots.add(i));
    const fr = [0.3, 0.55, 0.45, 0.7, 0.2, 0.85, 0.38, 0.62, 0.12];
    for (const f of fr) if (spots.size < count) spots.add(clamp(Math.round(f * (n - 1)), 1, n - 2));
    const dilemmas = [...DILEMMAS.keys()].sort(() => rch.next() - 0.5);
    const usedDilemmas = new Set<number>();
    // The culprit, once the truth is out, can be handed over or let go: a choice about someone you know, for a reason you heard.
    const culpritGoes =
      !!culprit &&
      culprit !== handler &&
      culprit.craft.fate.kind === 'leaves' &&
      culprit.craft.fate.mission === revealAt &&
      (firstAppear.get(culprit.craft.id) ?? 0) < revealAt;
    let order = [...spots].sort((a, b) => a - b);
    if (culpritGoes && !order.includes(revealAt) && revealAt > 0 && revealAt < n - 1) order = [revealAt, ...order].slice(0, count);
    order
      .slice(0, count)
      .sort((a, b) => a - b)
      .forEach((m, j) => {
        // The one who asks is still there afterwards (not saying goodbye in the same breath).
        const asker =
          [byRole('companion'), handler].find((c) => c && (firstAppear.get(c.craft.id) ?? 0) <= m && (c.craft.fate.kind === 'lives' || lastFor(c) > m)) ??
          handler;
        const met = (['rival', 'innocent', 'witness'] as CastRole[])
          .map((r) =>
            cast.find((c) => c !== asker && c !== culprit && c.craft.role === r && !c.kin && (firstAppear.get(c.craft.id) ?? 0) < m && lastFor(c) > m),
          )
          .find(Boolean);
        const removes = (d: (typeof DILEMMAS)[number]) => !!d.culprit;
        const needsTarget = (d: (typeof DILEMMAS)[number]) => /\{target\}/.test([d.prompt, ...d.a, ...d.b, d.echoA, d.echoB].join(' '));
        const fits = (k: number) => {
          const d = DILEMMAS[k];
          if (removes(d)) return culpritGoes && m === revealAt;
          // A choice about a door is not offered when a later mission is about closing it.
          if (/\{seal\}/.test(d.prompt) && beats.slice(m + 1).some((b) => BEATS[b].modes.includes('containment'))) return false;
          if (/\{enemyGroup\}/.test(d.prompt) && !ctxFor({}).enemyGroup) return false;
          return !needsTarget(d) || !!met;
        };
        const di =
          (culpritGoes && m === revealAt ? dilemmas.find((k) => !usedDilemmas.has(k) && removes(DILEMMAS[k])) : undefined) ??
          dilemmas.find((k) => !usedDilemmas.has(k) && fits(k)) ??
          dilemmas.find((k) => fits(k)) ??
          dilemmas[j % dilemmas.length];
        usedDilemmas.add(di);
        const d = DILEMMAS[di];
        const target = removes(d) ? culprit : met;
        const ctx = ctxFor({ target: target?.craft.short ?? 'the stranger', place: placeName[m] });
        const id = `c${j + 1}`;
        const key = slug(d.a[0]).split('_').slice(0, 2).join('_');
        const keyB = slug(d.b[0]).split('_').slice(0, 2).join('_');
        const later = Array.from({ length: n - m - 1 }, (_, x) => m + 1 + x);
        const ack = later.length ? [later[0], later[Math.floor(later.length / 2)], n - 1].filter((v, x, a) => a.indexOf(v) === x) : [];
        choices.push({
          id,
          mission: m,
          speaker: asker.craft.id,
          ...(target ? { target: target.craft.id } : {}),
          prompt: fill(d.prompt, ctx),
          options: [
            { text: fill(d.a[0], ctx), flag: `story_${id}a_${key}`.slice(0, 40), reply: fill(d.a[1], ctx), consequence: fill(d.a[2], ctx) },
            { text: fill(d.b[0], ctx), flag: `story_${id}b_${keyB}`.slice(0, 40), reply: fill(d.b[1], ctx), consequence: fill(d.b[2], ctx) },
          ],
          acknowledged: ack,
          echoes: [fill(d.echoA, ctx), fill(d.echoB, ctx)],
        });
        missions[m].choice = id;
        for (const a of ack) missions[a].acknowledges.push(id);
      });
  }

  // ------------------------------------------------------------ antagonist
  const ra = root.fork('antagonist');
  const threat = world.threat;
  const antagonist: StoryCraft['antagonist'] =
    groupAntagonist && antagChar
      ? {
          character: antagChar.craft.id,
          name: hostile!.name,
          kind: 'group',
          motive: hostile!.motive || fill('to hold {settlement} on its own terms', ctxBase),
          method: hostile!.strengths || 'numbers and patience',
          limit: hostile!.weaknesses || 'it cannot hold ground it cannot feed',
          contradiction: hostile!.internalConflict || fill(antagChar.temper.contradiction, ctxBase),
          vulnerability: hostile!.weaknesses || 'its people are tired of it',
          justification: fill(
            '[Every one of us lost someone to {disaster}|All of us buried someone after {disaster}|Nobody here came through {disaster} whole]. [We are only the ones who stopped waiting for {authority}|We just stopped waiting for {authority} to come|We are what is left when {authority} does not come].',
            ctxBase,
          ),
          appearances: [],
        }
      : culprit && culprit.craft.role !== 'handler'
        ? {
            character: culprit.craft.id,
            name: culprit.name,
            kind: 'person',
            motive: culprit.craft.want,
            method: fill("{authority}'s own procedures, used carefully", ctxBase),
            limit: 'needs everyone to keep believing the official story',
            contradiction: culprit.craft.contradiction,
            vulnerability: 'the paper trail they could not stop themselves keeping',
            justification: fill(
              ra.pick([
                "Everybody in {settlement} is alive because of a decision someone made that they wouldn't like.",
                'I did the arithmetic nobody else would do.',
              ]),
              ctxBase,
            ),
            appearances: [],
          }
        : {
            character: '',
            name: threat?.name || words.threat,
            kind: 'force',
            motive: threat?.wants || fill('to spread from {source}', ctxBase),
            method: threat?.abilities?.[0]?.can || 'numbers and patience',
            limit: threat?.abilities?.[0]?.limit || 'it is slower by day',
            contradiction: threat?.misunderstood || 'it looks like an attack and is something else',
            vulnerability: threat?.weaknesses?.[0] || 'it can be shut out',
            justification: threat?.hidden || 'it does not need a reason',
            appearances: [],
          };
  {
    const marks = n === 1 ? [0] : [...new Set([Math.round(n * 0.2), Math.round(n * 0.5), Math.round(n * 0.75), n - 1].map((x) => clamp(x, 0, n - 1)))];
    for (const m of marks) if (!antagChar || (firstAppear.get(antagChar.craft.id) ?? 0) <= m) missions[m].antagonist = true;
    antagonist.appearances = missions.filter((m) => m.antagonist).map((m) => m.index);
  }

  // ------------------------------------------------------------ chapters, titles, hooks, purposes
  const act = (i: number) => chapterSpans.findIndex((c) => i >= c.from && i <= c.to);
  const actNames = structure.acts[(k >= 5 ? 5 : k >= 4 ? 4 : 3) as 3 | 4 | 5];
  const acts = chapterSpans.map((c, ci) => {
    const chMystery = mysteries.find((m) => m.id === `ch${ci + 1}`);
    const theme = actNames[Math.min(actNames.length - 1, Math.floor((ci * actNames.length) / k))];
    const name =
      k <= 5
        ? theme
        : chMystery
          ? (SMALL_TITLES[chMystery.pattern] ?? theme)
          : ci === k - 1
            ? actNames[actNames.length - 1]
            : `${theme}: ${titleWord(placeName[c.from])}`;
    return {
      index: ci,
      name: k === 1 ? fill(rs.pick(PATTERN_TITLES[pattern.id] ?? ['{Settlement}']), ctxBase) : name,
      from: c.from,
      to: c.to,
      question: chMystery?.question ?? mysteries[0].question,
    };
  });
  const rt = root.fork('titles');
  const usedTitles = new Set<string>();
  for (const m of missions) {
    const who = m.introduces[0]
      ? cast.find((c) => c.craft.id === m.introduces[0])?.craft.short
      : (cast.find((c) => (firstAppear.get(c.craft.id) ?? 0) <= m.index && c !== handler)?.craft.short ?? handler.craft.short);
    const tctx: Ctx = { ...ctxBase, place: titleWord(m.placeName), motif: titleWord(words.motif), name: who ?? handler.craft.short, day: String(m.day) };
    const pool = [...TITLES[m.beat]].sort(() => rt.next() - 0.5);
    let t = '';
    for (const p of pool) {
      const cand = fill(p, tctx);
      if (!usedTitles.has(cand)) {
        t = cand;
        break;
      }
    }
    if (!t) t = `${titleWord(m.placeName)}, Day ${m.day}`;
    usedTitles.add(t);
    m.title = t;
  }
  const rh = root.fork('hooks');
  // Hooks: the least-used line of the next beat's pool, so long campaigns do not end missions the same way.
  const hookUses = new Map<string, number>();
  for (let i = 0; i < n - 1; i++) {
    // "Tomorrow" only when the next mission is on another day.
    const sameDay = Math.floor(start[i + 1] / 1440) === Math.floor(start[i] / 1440);
    const pool = (placeName[i + 1] === placeName[i] ? SAME_PLACE_HOOKS : HOOKS[beats[i + 1]]).filter((x) => !sameDay || !/\btomorrow\b/i.test(x));
    const least = Math.min(...pool.map((h) => hookUses.get(h) ?? 0));
    const h = rh.pick(pool.filter((x) => (hookUses.get(x) ?? 0) === least));
    hookUses.set(h, least + 1);
    missions[i].hook = fill(h, { ...ctxBase, place: placeName[i], nextPlace: placeName[i + 1] });
  }
  for (const m of missions) m.purpose = purposeText(m, cast, mysteries);

  // ------------------------------------------------------------ the shared bible records
  const title = fill(rs.pick([...(PATTERN_TITLES[pattern.id] ?? []), titleWord(words.settlement)]), ctxBase);
  const opening = genre === 'zombie' && world.outbreak ? (OUTBREAK_WORDS[outbreakKey(world.outbreak.startDay)]?.opening ?? '') : '';
  // Early on, the disaster is still taking hold; long after, you arrive in what it left.
  const late = !!world.outbreak && ['collapse', 'years-after'].includes(outbreakKey(world.outbreak.startDay));
  const when = late ? 'in what is left after {disaster}' : 'as {disaster} takes hold';
  const premise = [
    fill(
      /\bsent\b/.test(player.role) ? `You are ${player.role}. You reach {settlement} ${when}.` : `You are ${player.role}, sent to {settlement} ${when}.`,
      ctxBase,
    ),
    world.bridge?.text ?? '',
    opening || (threat?.initial ? sentence(threat.initial) : ''),
    player.stake,
    // REP: the lead-in to the central question in several wordings (was the same in every campaign).
    `${['The question nobody will answer', 'What nobody will say out loud', 'The thing nobody asks in company', 'The question under all of it', 'What you keep coming back to'][hashString(`${seed}|q`) % 5]}: ${mysteries[0].question[0].toLowerCase()}${mysteries[0].question.slice(1)}`,
  ]
    .filter(Boolean)
    .join(' ');
  const endImage = fill(rs.pick(ENDINGS[ending].image), ctxBase);
  const blend = world.secondary
    ? { themes: [world.primary, world.secondary], bridge: world.bridge?.text ?? bridgeFor(world.primary, world.secondary) ?? '' }
    : null;

  const characters: Character[] = cast.map((c) => toCharacter(c, firstAppear.get(c.craft.id) ?? 0, start, placeOf, culprit === c, n));
  // Ordinary people who write the documents: two per chapter, minor characters.
  const minorNamer = new NameMaker(
    root.fork('minor-names'),
    era,
    genre,
    cast.map((c) => c.name),
  );
  const rmin = root.fork('minor');
  const titlesTaken = new Set(cast.map((c) => c.craft.title.toLowerCase()));
  const jobPool = [...lex.jobs]
    .filter((j) => ![...titlesTaken].some((t) => j.toLowerCase().endsWith(t) || t.endsWith(j.toLowerCase())))
    .sort(() => rmin.next() - 0.5);
  let jobAt = 0;
  chapterSpans.forEach((span, ci) => {
    for (let j = 0; j < 2; j++) {
      const nm = minorNamer.person();
      // Once every job is taken, the next writers are told apart (a former cook, a relief cook).
      const round = jobPool.length ? Math.floor(jobAt / jobPool.length) : 0;
      const base = jobPool.length ? jobPool[jobAt++ % jobPool.length] : rmin.pick(lex.jobs);
      const jb = round === 0 ? base : `${['former', 'relief', 'apprentice', 'retired', 'off-duty', 'part-time'][(round - 1) % 6]} ${base}`;
      characters.push({
        id: `minor_${ci + 1}_${j + 1}`,
        name: nm.name,
        role: jb,
        faction: '',
        background: `A ${jb} in ${words.settlement}.`,
        personality: [],
        motivation: 'to get through it',
        relationships: [],
        voice: { register: 'plain', habits: [], words: [], sample: '' },
        first: span.from,
        timeline: [{ mission: -1, at: -1, status: 'alive', place: '', note: 'lives here' }],
        reliable: true,
        weight: 'minor',
        arc: '',
        canon: 'generated',
      });
    }
  });

  // Ordinary authors: a clue nobody in the cast carries is written by one of the chapter's ordinary people, who knew it.
  for (const my of mysteries) {
    for (const cl of my.clues) {
      if (cl.by) continue;
      const ch = Math.max(0, act(cl.mission));
      cl.by = `minor_${ch + 1}_${(cl.mission % 2) + 1}`;
      cl.carrier = 'document';
      facts.find((f) => f.id === cl.fact)?.knownBy.push({ who: cl.by, from: BEFORE });
    }
    if (my.herring) facts.find((f) => f.id === my.herring!.fact)?.knownBy.push({ who: `minor_${Math.max(0, act(my.herring.mission)) + 1}_2`, from: BEFORE });
  }
  // Knowledge: what is learned in a mission is known from then by everyone there and by the handler.
  for (const f of facts) {
    if (f.reveal < 0 || f.reveal >= n) continue;
    const at = start[f.reveal];
    const there = new Set<string>([handler.craft.id]);
    for (const c of cast) if ((firstAppear.get(c.craft.id) ?? 0) <= f.reveal && lastFor(c) >= f.reveal && c.craft.role === 'companion') there.add(c.craft.id);
    for (const w of there) if (!f.knownBy.some((k) => k.who === w)) f.knownBy.push({ who: w, from: at });
  }
  // Deaths are facts too, with words a document written before them must not contain.
  for (const c of cast)
    if (c.craft.fate.kind === 'dies') {
      const m = c.craft.fate.mission;
      fact({
        id: `death_${c.craft.id}`,
        text: `${c.name} dies at ${placeName[m]}: ${c.craft.fate.how}.`,
        truth: 'confirmed',
        at: start[m] + 120,
        mission: m,
        reveal: m,
        keywords: [`${c.name} is dead`, `${c.name} died`, `${c.craft.short} is dead`, `${c.craft.short} died`, `death of ${c.name}`],
        knownBy: [{ who: handler.craft.id, from: start[m] + 120 }],
      });
    }
  for (const r of world.rules ?? []) fact({ id: `rule_${facts.length}`, text: r, truth: 'confirmed', reveal: -1, keywords: [] });

  const objects: StoryObject[] = setups
    .filter((s) => s.id.startsWith('motif_main') || s.id.startsWith('keepsake'))
    .map((s) => ({ id: s.id, name: s.motif, kind: 'artifact', first: s.mission, place: placeOf[s.mission] ?? '', moves: [], keywords: [s.motif] }));

  const chapters: Chapter[] = acts.map((a) => ({
    id: `chapter_${a.index + 1}`,
    index: a.index,
    name: a.name,
    from: a.from,
    to: a.to,
    goal: a.question,
    summary: missions
      .slice(a.from, a.to + 1)
      .map((m) => m.purpose)
      .slice(0, 3)
      .join(' '),
    region: worldPlaces.find((p) => p.id === placeOf[a.from])?.region ?? words.region,
  }));

  const sharedMysteries: Mystery[] = mysteries.map((m) => ({
    id: m.id,
    layer: m.layer,
    question: m.question,
    answer: m.truthFact,
    clues: [
      ...m.clues.map((c) => ({ mission: c.mission, text: c.text, misleading: false, fact: c.fact })),
      ...(m.herring ? [{ mission: m.herring.mission, text: m.herring.text, misleading: true, fact: m.herring.fact }] : []),
    ],
    reveal: m.revealAt,
    consequence: m.consequence,
    knowers: m.knownBy,
    mistaken: m.herring ? [handler.craft.id] : [],
  }));

  const stageCount = Math.max(1, threat?.stages?.length ?? 1);
  // Worlds without radio lead on by the road (a messenger, a trail, a sign).
  const hasRadio = allProvides(world).has('radio');
  const beatsOut: MissionBeat[] = missions.map((m) => {
    const info = BEATS[m.beat];
    const type: MissionType = rc.pick(info.modes);
    const present = presentAt(m.index, cast, firstAppear, lastFor, missions, mysteries, choices);
    return {
      index: m.index,
      title: m.title,
      chapter: act(m.index),
      type,
      purposes: purposesOf(m),
      summary: m.purpose,
      ...(placeOf[m.index] ? { place: placeOf[m.index] } : {}),
      reveals: [...m.clues, ...m.herrings, ...m.clears, ...m.reveals.map((r) => mysteries.find((x) => x.id === r)?.truthFact ?? '').filter(Boolean)],
      present: present.person,
      radio: present.radio,
      transition: m.index === 0 ? 'briefing' : rc.pick(hasRadio ? info.transition : info.transition.filter((t) => t !== 'radio').concat('route')),
      gap: info.gap[0],
      atmosphere: info.atmosphere,
      stage: Math.min(stageCount - 1, Math.floor((m.index / Math.max(1, n - 1)) * stageCount)),
      boss: m.beat === 'climax' || m.beat === 'confront',
    };
  });

  const craft: StoryCraft = {
    version: 1,
    seed,
    began,
    length: n,
    genre,
    era,
    blend,
    question: mysteries[0].question,
    idea: IDEAS[pattern.id] ?? 'what people owe each other',
    player,
    words: { ...ctxBase, call },
    structure: { id: structure.id, name: structure.name },
    ending: { kind: ending, summary: ENDINGS[ending].summary, image: endImage },
    acts,
    cast: cast.map((c) => c.craft),
    antagonist,
    mysteries,
    setups,
    choices,
    missions,
    quality: null,
  };
  const plan: StoryPlanX = {
    title,
    premise,
    tone: TONES[genre] ?? 'tense',
    centralConflict: fill('{Authority} against the truth about {disaster}, with {settlement} in between.', ctxBase),
    mainMystery: mysteries[0].question,
    primaryObjective: fill('Find out what really happened at {source}, and end it there.', ctxBase),
    ending: { kind: ending, text: `${ENDINGS[ending].summary} ${endImage}`, requires: ['central', 'motif_main'] },
    style: `${structure.name}; ${PATH_NAMES[handler.craft.arc.path]} for ${handler.craft.short}; told through ${era === 'modern' || era === 'future' ? 'radio, logs and letters' : 'letters, ledgers and word of mouth'}`,
    structure: structure.id,
    chapters,
    characters,
    facts,
    mysteries: sharedMysteries,
    objects,
    beats: beatsOut,
    craft,
  };
  plan.craft.quality = reviewPlan(plan, options.reviewPasses ?? 4);
  return plan;
}

/** A world fragment as a sentence: "a measurement that should not be possible" -> "It began with a measurement that should not be possible." */
const STOP = new Set(
  'that this they them their there what when with have from will been were your just only then than about would could into over some more because before after every still never'.split(
    ' ',
  ),
);
/** The words that carry meaning (for telling whether two lines say the same thing). */
function contentWords(t: string): Set<string> {
  return new Set((t.toLowerCase().match(/[a-z]+/g) ?? []).filter((w) => w.length >= 4 && !STOP.has(w)));
}

function sentence(t: string): string {
  const x = t.trim().replace(/\.?$/, '.');
  return /^[a-z]/.test(x) ? `It began with ${x}` : x;
}

function outbreakKey(startDay: number): string {
  return startDay <= 0 ? 'first-hours' : startDay <= 10 ? 'spreading' : startDay <= 60 ? 'collapse' : 'years-after';
}

/** Who is in the map in person, and who is heard by radio, in a mission. */
function presentAt(
  i: number,
  cast: Built[],
  firstAppear: Map<string, number>,
  lastFor: (c: Built) => number,
  missions: MissionCraft[],
  mysteries: CraftMystery[],
  choices: StoryChoice[],
): { person: string[]; radio: string[] } {
  const m = missions[i];
  const person = new Set<string>();
  const radio = new Set<string>();
  const alive = (c: Built) => (firstAppear.get(c.craft.id) ?? 0) <= i && lastFor(c) >= i;
  const n = missions.length;
  for (const c of cast) {
    if (!alive(c)) continue;
    const id = c.craft.id;
    const role = c.craft.role;
    const marked =
      m.introduces.includes(id) ||
      m.deaths.includes(id) ||
      m.departs.includes(id) ||
      m.arcStages.some((s) => s.startsWith(`${id}:`)) ||
      mysteries.some((x) => x.revealAt === i && x.revealer === id) ||
      mysteries.some((x) => x.clues.some((cl) => cl.mission === i && cl.carrier === 'dialogue' && cl.by === id)) ||
      choices.some((ch) => ch.mission === i && ch.speaker === id) ||
      m.beat === 'gather' ||
      m.beat === 'climax';
    if (role === 'handler') radio.add(id);
    else if (role === 'antagonist') {
      if (m.antagonist || marked) (i === n - 1 || m.beat === 'confront' ? person : radio).add(id);
    } else if (role === 'companion') {
      if (marked || ['rescue', 'escalate', 'complication', 'loss', 'dark', 'quiet', 'confront', 'midpoint'].includes(m.beat) || i % 3 === 0) person.add(id);
    } else if (marked) person.add(id);
  }
  return { person: [...person], radio: [...radio] };
}

function purposesOf(m: MissionCraft): MissionPurpose[] {
  const p = new Set<MissionPurpose>(BEATS[m.beat].purposes);
  if (m.introduces.length) p.add('introduce-character');
  if (m.arcStages.length) p.add('develop-character');
  if (m.clues.length) p.add('reveal');
  if (m.reveals.length) p.add('resolve-mystery');
  if (m.acknowledges.length) p.add('consequence');
  return [...p];
}

function purposeText(m: MissionCraft, cast: Built[], mysteries: CraftMystery[]): string {
  const nm = (id: string) => cast.find((c) => c.craft.id === id)?.name ?? id;
  const bits: string[] = [];
  if (m.introduces.length) bits.push(`meet ${m.introduces.map(nm).join(' and ')}`);
  if (m.clues.length) bits.push(`find ${m.clues.length === 1 ? 'a clue' : `${m.clues.length} clues`}`);
  if (m.herrings.length) bits.push('follow evidence that points the wrong way');
  if (m.clears.length) bits.push('clear the wrong suspect');
  for (const r of m.reveals) {
    const my = mysteries.find((x) => x.id === r);
    if (my) bits.push(`learn the answer to "${my.question}"`);
  }
  if (m.deaths.length) bits.push(`lose ${m.deaths.map(nm).join(' and ')}`);
  if (m.departs.length) bits.push(`part with ${m.departs.map(nm).join(' and ')}`);
  if (m.choice) bits.push('make a choice that later missions remember');
  if (m.acknowledges.length) bits.push('see the effects of an earlier choice');
  if (m.arcStages.length && !bits.length) bits.push(`see ${m.arcStages.map((s) => nm(s.split(':')[0])).join(' and ')} change`);
  if (m.setups.length) bits.push('notice a detail that matters later');
  if (!bits.length) bits.push(`learn more of what ${m.placeName} was before`);
  return `${m.placeName} (${m.beat}): ${bits.join('; ')}.`;
}

function toCharacter(c: Built, first: number, start: number[], placeOf: (string | undefined)[], isCulprit: boolean, n: number): Character {
  const timeline: StatusChange[] = [
    {
      mission: -1,
      at: -1,
      status: (c.kin && first > 0 ? 'missing' : 'alive') as CharStatus,
      place: '',
      note: c.kin && first > 0 ? 'missing when the campaign starts' : 'alive',
    },
  ];
  if (c.kin && first > 0) timeline.push({ mission: first, at: start[first], status: 'rescued', place: placeOf[first] ?? '', note: 'found' });
  const f = c.craft.fate;
  if (f.kind === 'dies')
    timeline.push({ mission: f.mission, at: start[Math.min(n - 1, f.mission)] + 120, status: 'dead', place: placeOf[f.mission] ?? '', note: f.how });
  if (f.kind === 'leaves' || f.kind === 'missing')
    timeline.push({ mission: f.mission, at: start[Math.min(n - 1, f.mission)] + 150, status: 'missing', place: '', note: f.how });
  const t = c.temper;
  return {
    id: c.craft.id,
    name: c.name,
    role: c.craft.title,
    faction: '',
    background: c.history,
    personality: t.personality,
    motivation: c.craft.want,
    relationships: c.kin ? [{ to: 'player', kind: c.kin }] : [],
    voice: {
      register: c.craft.voice === 'wry' ? 'dry' : c.craft.voice === 'weathered' ? 'folksy' : c.craft.voice,
      habits: t.habits,
      words: t.words,
      sample: c.craft.arc.stages[0]?.line ?? '',
    },
    first,
    timeline,
    reliable: !isCulprit && c.craft.role !== 'rival',
    weight: c.craft.id.startsWith('guest') ? 'minor' : 'major',
    arc: `${PATH_NAMES[c.craft.arc.path]}: ${c.craft.arc.outcome}`,
    canon: 'generated',
  };
}
