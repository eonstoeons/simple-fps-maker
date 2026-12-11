/**
 * A small stand-in for the Storytelling Director (story/), behind the same two entry points: planStory and
 * writeMission. It makes a plain but coherent plan (a cast with fates, facts with dates and keywords, a central
 * mystery with clues, a beat per mission) and plain writing that only uses what each author knows at the time.
 * The pipeline uses STORY's real implementation when it is there (storyEntry.ts).
 */
import { Rng, hashString } from '../../music/rng';
import type { DocKind } from '../story';
import { formatMoment } from './calendar';
import { fitDocKind } from './compat';
import { Namer } from './names';
import { WORLDS } from './worlddata';
import {
  CAN_SPEAK,
  MINUTES_PER_DAY,
  type Chapter,
  type Character,
  type Fact,
  type MissionBeat,
  type MissionPurpose,
  type MissionType,
  type Mystery,
  type PlanStoryFn,
  type StoryObject,
  type TransitionKind,
  type WriteMissionFn,
  type WrittenDoc,
  type WrittenScene,
} from './types';

export const STRUCTURE_OF: Record<string, { name: string; phases: string[]; types: MissionType[] }> = {
  outbreak: {
    name: 'the catastrophe',
    phases: ['The First Night', 'Spread', 'Collapse', 'The Long Road', 'Reckoning'],
    types: [
      'escape',
      'rescue',
      'evacuation',
      'recovery',
      'defense',
      'survival',
      'missing-person',
      'containment',
      'settlement',
      'sabotage',
      'abandoned-site',
      'recon',
    ],
  },
  horror: {
    name: 'the investigation',
    phases: ['Arrival', 'Unease', 'Evidence', 'The Truth Below', 'What Remains'],
    types: ['investigation', 'exploration', 'abandoned-site', 'recovery', 'missing-person', 'survival', 'escape', 'containment', 'recon'],
  },
  force: {
    name: 'the siege',
    phases: ['The Line', 'Breach', 'The Turn of the Tide', 'The Fortress'],
    types: ['recon', 'defense', 'infiltration', 'sabotage', 'assault', 'rescue', 'escort', 'pursuit', 'siege'],
  },
  rivals: {
    name: 'the political conflict',
    phases: ['Pressure', 'Open Conflict', 'Bargains', 'The Reckoning'],
    types: ['recon', 'escort', 'infiltration', 'defense', 'pursuit', 'recovery', 'assault', 'rescue', 'investigation'],
  },
  ecosystem: {
    name: 'the expedition',
    phases: ['Into the Valley', 'Hunters and Hunted', 'The Deep Country', 'The Way Out'],
    types: ['exploration', 'recon', 'rescue', 'survival', 'recovery', 'defense', 'escape', 'pursuit', 'escort'],
  },
  disaster: {
    name: 'the survival journey',
    phases: ['Warning', 'Exodus', 'Shelter', 'The Last Road'],
    types: ['evacuation', 'escape', 'survival', 'rescue', 'recovery', 'escort', 'exploration', 'defense'],
  },
  machine: {
    name: 'the investigation',
    phases: ['Faults', 'Lockdown', 'The Core'],
    types: ['investigation', 'infiltration', 'sabotage', 'escape', 'recovery', 'survival', 'containment', 'recon'],
  },
  curse: {
    name: 'the ancient mystery',
    phases: ['Omens', 'The Old Places', 'The Broken Oath', 'Undoing'],
    types: ['investigation', 'exploration', 'recovery', 'defense', 'escort', 'abandoned-site', 'pursuit', 'rescue'],
  },
  infernal: {
    name: 'the descent',
    phases: ['Containment Lost', 'Below', 'The Other Side'],
    types: ['escape', 'assault', 'sabotage', 'containment', 'exploration', 'survival', 'recovery', 'pursuit'],
  },
};

const ROLES: Record<string, string[]> = {
  modern: ['dispatcher', 'doctor', 'engineer', 'sergeant', 'teacher', 'mechanic', 'nurse', 'radio operator', 'pharmacist', 'driver'],
  frontier: ['sheriff', 'doctor', 'blacksmith', 'schoolteacher', 'telegraph clerk', 'rancher', 'preacher', 'surveyor'],
  old: ['knight', 'healer', 'scribe', 'smith', 'priest', 'ranger', 'steward', 'herbalist'],
  ancient: ['scribe', 'priestess', 'bronze-smith', 'captain of the guard', 'healer', 'merchant', 'oracle'],
  future: ['systems tech', 'medic', 'pilot', 'xenobiologist', 'security chief', 'hydroponics lead', 'comms officer'],
  wild: ['hunter', 'elder', 'tracker'],
  infernal: ['marine', 'researcher', 'chaplain', 'engineer'],
};

const REGISTERS = ['plain', 'terse', 'warm', 'nervous', 'gruff', 'scholarly', 'dry', 'formal'];

export const stubPlanStory: PlanStoryFn = (world, length, seed) => {
  const rng = new Rng(hashString(`story|${seed}`));
  const namer = new Namer(rng.fork('names'));
  namer.reserve(world.places.map((p) => p.name));
  const style = WORLDS[world.primary].style;
  const st = STRUCTURE_OF[world.threat.kind] ?? STRUCTURE_OF.horror;
  const regions = [...new Set(world.places.map((p) => p.region))];
  // Chapters.
  const nChap = length <= 3 ? 1 : length <= 8 ? 2 : length <= 15 ? 3 : Math.min(12, Math.ceil(length / 9));
  const chapters: Chapter[] = [];
  for (let c = 0; c < nChap; c++) {
    const from = Math.round((c * length) / nChap);
    const to = Math.round(((c + 1) * length) / nChap) - 1;
    const phase = st.phases[Math.min(st.phases.length - 1, Math.floor((c * st.phases.length) / nChap))];
    const region = regions[Math.min(regions.length - 1, Math.floor((c * regions.length) / nChap))];
    const name = chapters.some((x) => x.name === phase) ? `${phase}: ${region}` : phase;
    chapters.push({ id: `chp${c}`, index: c, name, from, to, goal: `Get through ${region}.`, summary: `${phase} in ${region}.`, region });
  }
  const chapterOf = (i: number) => chapters.findIndex((c) => i >= c.from && i <= c.to);
  // Cast.
  const friendly = world.factions.filter((f) => !f.hostile);
  const hostile = world.factions.find((f) => f.hostile);
  const count = Math.max(3, Math.min(14, 3 + Math.floor(length / 6)));
  const roles = ROLES[style] ?? ROLES.modern;
  const characters: Character[] = [];
  for (let k = 0; k < count; k++) {
    const kind = k === 0 ? 'guide' : k === 1 ? 'expert' : k === 2 && hostile && length >= 3 ? 'antagonist' : 'ally';
    const first =
      kind === 'guide'
        ? 0
        : kind === 'expert'
          ? Math.min(length - 1, 1)
          : kind === 'antagonist'
            ? Math.min(length - 1, Math.floor(length * 0.3))
            : Math.min(length - 1, Math.floor(((k - 2) * length) / count));
    const fac = kind === 'antagonist' ? hostile! : (friendly[k % Math.max(1, friendly.length)] ?? world.factions[0]);
    const role =
      kind === 'antagonist'
        ? `leader of ${fac.name}`
        : kind === 'expert'
          ? style === 'old' || style === 'ancient'
            ? 'scholar'
            : 'scientist'
          : rng.pick(roles);
    const register = REGISTERS[k % REGISTERS.length];
    characters.push({
      id: `chr${k}`,
      name: namer.person(style),
      role,
      faction: fac?.id ?? '',
      background: `${cap(role)} with ${fac?.name ?? 'no one'}.`,
      personality: [register, rng.pick(['stubborn', 'careful', 'loyal', 'proud', 'kind', 'restless'])],
      motivation:
        kind === 'antagonist'
          ? fac.motive
          : kind === 'expert'
            ? 'to understand what is happening before it is too late'
            : kind === 'guide'
              ? 'to get people out alive'
              : 'to protect the people they still have',
      relationships: [],
      voice: { register, habits: [], words: [], sample: '' },
      first,
      timeline: [{ mission: -1, at: -MINUTES_PER_DAY * 30, status: 'alive', place: world.places[0].id, note: 'Before the campaign.' }],
      reliable: kind !== 'antagonist',
      weight: k < 4 ? 'major' : 'minor',
      arc: kind === 'expert' ? 'learns the truth and pays for it' : kind === 'antagonist' ? 'holds on to the plan to the end' : 'keeps going',
      canon: 'generated',
    });
  }
  // Fates: the expert dies late in long campaigns; one ally per two chapters; the antagonist falls at the end.
  const fate = (c: Character, mission: number, status: Character['timeline'][number]['status'], note: string) => {
    if (mission <= c.first || mission >= length) return;
    c.timeline.push({ mission, at: mission * MINUTES_PER_DAY, status, place: '', note });
  };
  const expert = characters[1];
  if (length >= 5) fate(expert, Math.floor(length * 0.7), 'dead', `${expert.name} dies.`);
  const allies = characters.filter((_c, k) => k >= 3);
  allies.forEach((c, k) => {
    if (k % 2 === 0 && length >= 8)
      fate(c, Math.min(length - 2, c.first + Math.max(2, Math.floor(length / count))), k % 4 === 0 ? 'dead' : 'missing', `${c.name} is lost.`);
  });
  const antagonist = characters.find((c) => c.role.startsWith('leader of'));
  if (antagonist && length >= 4) fate(antagonist, length - 1, 'dead', `${antagonist.name} falls.`);
  // Facts: the threat's truth, revealed in four steps, and an event per mission.
  const facts: Fact[] = [];
  const knowers = [expert, antagonist].filter((c): c is Character => !!c);
  const truth = (id: string, text: string, reveal: number) =>
    facts.push({
      id,
      text,
      truth: 'confirmed',
      at: -MINUTES_PER_DAY * 10,
      reveal,
      knownBy: knowers.map((c) => ({ who: c.id, from: -MINUTES_PER_DAY * 10 })),
      keywords: [],
      canon: 'generated',
    });
  const t = world.threat;
  truth('tru0', `It began as ${t.initial}.`, 0);
  truth('tru1', `People believed ${t.misunderstood}, and they were wrong.`, Math.floor(length * 0.3));
  truth('tru2', `What was hidden: ${t.hidden}.`, Math.floor(length * 0.65));
  truth('tru3', `The truth: ${t.revelation}.`, length - 1);
  for (const c of characters)
    for (const s of c.timeline.slice(1))
      facts.push({
        id: `fate_${c.id}`,
        text: s.note,
        truth: 'confirmed',
        mission: s.mission,
        at: s.at,
        reveal: s.mission,
        knownBy: [],
        keywords: [`${c.name} is dead`, `${c.name} died`, `death of ${c.name}`],
        canon: 'generated',
      });
  // Mysteries: the central one, with clues spread before its reveal.
  const clueAt = (k: number, n: number, end: number) => Math.min(end, Math.floor((k * (end + 1)) / (n + 1)));
  const mysteries: Mystery[] = [
    {
      id: 'mys0',
      layer: 'central',
      question: `What is really behind ${t.name}?`,
      answer: 'tru3',
      clues: [0, 1, 2].map((k) => ({
        mission: clueAt(k, 3, Math.max(0, length - 2)),
        text: k === 0 ? t.initial : k === 1 ? t.misunderstood : t.hidden,
        misleading: k === 1,
        fact: k === 2 ? 'tru2' : '',
      })),
      reveal: length - 1,
      consequence: 'It changes what the ending must do.',
      knowers: knowers.map((c) => c.id),
      mistaken: characters.filter((c) => !knowers.includes(c)).map((c) => c.id),
    },
  ];
  // One important object.
  const objName =
    {
      outbreak: 'the sample case',
      horror: 'the keeper’s ledger',
      force: 'the codebook',
      rivals: 'the deed box',
      ecosystem: 'the field journal',
      disaster: 'the survey maps',
      machine: 'the override key',
      curse: 'the oath tablet',
      infernal: 'the seal',
    }[t.kind as string] ?? 'the ledger';
  const objects: StoryObject[] = [{ id: 'obj0', name: objName, kind: 'evidence', first: Math.min(length - 1, 1), place: '', moves: [], keywords: [objName] }];
  // Beats.
  const beats: MissionBeat[] = [];
  const used: Record<string, number> = {};
  for (let i = 0; i < length; i++) {
    const ch = chapterOf(i);
    const last = i === length - 1;
    const chEnd = i === chapters[ch].to;
    let type: MissionType;
    if (last && length > 1) type = 'final';
    else {
      const prev = beats[i - 1]?.type;
      const opts = st.types.filter((x) => x !== prev);
      const least = Math.min(...opts.map((x) => used[x] ?? 0));
      type = rng.pick(opts.filter((x) => (used[x] ?? 0) === least));
    }
    used[type] = (used[type] ?? 0) + 1;
    const purposes: MissionPurpose[] = [];
    if (i === 0) purposes.push('introduce-threat', 'new-place');
    if (characters.some((c) => c.first === i && i > 0)) purposes.push('introduce-character');
    if (facts.some((f) => f.reveal === i && f.id.startsWith('tru') && i > 0)) purposes.push('reveal');
    if (facts.some((f) => f.mission === i)) purposes.push('consequence');
    if (chEnd && !last) purposes.push('escalate');
    if (last) purposes.push('resolve-mystery');
    if (!purposes.length) purposes.push(i % 5 === 4 ? 'change-of-pace' : 'advance');
    const nextCh = chapterOf(i + 1);
    const transition: TransitionKind = last
      ? 'consequence'
      : nextCh !== ch
        ? rng.pick(['time-jump', 'vehicle', 'briefing'] as TransitionKind[])
        : rng.pick(['continuation', 'route', 'radio', 'objective', 'chase'] as TransitionKind[]);
    const gap =
      transition === 'continuation' || transition === 'chase'
        ? 'minutes'
        : transition === 'time-jump'
          ? length > 30
            ? 'weeks'
            : 'days'
          : transition === 'briefing'
            ? 'day'
            : 'hours';
    const alive = (c: Character) => {
      const s = [...c.timeline].reverse().find((x) => x.mission < i || x.mission === -1);
      return !!s && CAN_SPEAK.includes(s.status) && !c.timeline.some((x) => x.mission === i && x.status === 'dead');
    };
    const met = characters.filter((c) => c.first <= i && alive(c));
    const present = met
      .filter((c) => c.id !== characters[0].id && c !== antagonist)
      .filter((_, k) => k < 2)
      .map((c) => c.id);
    const radio =
      alive(characters[0]) && i % 2 === 0 ? [characters[0].id] : antagonist && antagonist.first <= i && alive(antagonist) && i % 3 === 1 ? [antagonist.id] : [];
    beats.push({
      index: i,
      chapter: ch,
      type,
      purposes,
      summary: `${cap(type.replace('-', ' '))} in ${chapters[ch].region}.`,
      reveals: facts.filter((f) => f.reveal === i).map((f) => f.id),
      present,
      radio,
      transition,
      gap,
      stage: Math.min(t.stages.length - 1, Math.floor((i * t.stages.length) / Math.max(1, length))),
      boss: last || (chEnd && length >= 6),
    });
  }
  return {
    title: `${t.name.replace(/^the /, '').replace(/^./, (c) => c.toUpperCase())}`,
    premise: `${world.summary} The player must get through it and learn what really happened.`,
    tone: world.primary === 'horror' ? 'slow dread' : world.primary === 'zombie' ? 'grim survival' : 'tense',
    centralConflict: `${t.name} against the people of ${world.geography.region}`,
    mainMystery: mysteries[0].question,
    primaryObjective: 'Survive, and learn the truth.',
    ending: { kind: 'resolution', text: `The truth comes out: ${t.revelation}.`, requires: ['tru3'] },
    style: 'plain',
    structure: st.name,
    chapters,
    characters,
    facts,
    mysteries,
    objects,
    beats,
  };
};

const cap = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

const DOC_PREF: DocKind[] = ['journal', 'security', 'letter', 'radio', 'incident', 'note', 'email', 'logbook', 'medical', 'field'];

export const stubWriteMission: WriteMissionFn = (bible, _state, index, options) => {
  const { world, plan, outline } = bible;
  const m = outline[index];
  const beat = plan.beats[index];
  const rng = new Rng(hashString(`write|${bible.settings.seed}|${m.id}|${m.variant}|${options?.attempt ?? 0}`));
  const namer = new Namer(rng.fork('names'));
  namer.reserve([...plan.characters.map((c) => c.name), ...world.places.map((p) => p.name)]);
  const place = world.places.find((p) => p.id === m.place)!;
  const style = WORLDS[world.primary].style;
  const when = (x: number) => formatMoment(world.calendar, x);
  const char = (id: string) => plan.characters.find((c) => c.id === id)!;
  const statusAt = (c: Character, at: number) => [...c.timeline].filter((s) => s.at <= at).pop()?.status ?? 'alive';
  // Documents: the first carries this mission's reveal (written by someone who knows it, before the player comes).
  const n = Math.max(1, Math.round(1 + bible.settings.documents * 2));
  const docs: WrittenDoc[] = [];
  const reveals = plan.facts.filter((f) => f.reveal === index && f.id.startsWith('tru'));
  for (let k = 0; k < n; k++) {
    const date = m.start - rng.int(2, 60) * 60 - k * 37;
    const fact = k === 0 ? reveals[0] : undefined;
    const knower = fact ? fact.knownBy.map((kb) => char(kb.who)).find((c) => c && kb(c) <= date && CAN_SPEAK.includes(statusAt(c, date))) : undefined;
    function kb(c: Character): number {
      return fact!.knownBy.find((x) => x.who === c.id)!.from;
    }
    const kind = fitDocKind(world, DOC_PREF[(index + k) % DOC_PREF.length]);
    const author = knower ? knower.name : namer.signature(style);
    const happened = plan.facts.filter((f) => f.id.startsWith('ev') && (f.at ?? 0) <= date).pop();
    const lines = [
      `${place.name}, ${when(date)}.`,
      fact && knower
        ? fact.text
        : `Nobody here can say what is happening at ${place.name}. We keep to the rooms near the ${pick(rng, ['stairs', 'loading door', 'old wing', 'east gate'])}.`,
      happened
        ? `Word came that ${happened.text.charAt(0).toLowerCase()}${happened.text.slice(1)}`
        : `${cap(place.landmark)} is the one thing everyone here still recognises.`,
      pick(rng, [
        'If you are reading this, do not stay long.',
        'I am writing it down so someone knows.',
        'Whoever finds this: the way on is past the landmark.',
        'More tomorrow, if there is a tomorrow.',
      ]),
    ];
    docs.push({
      id: `d${k}`,
      kind,
      title: k === 0 ? `${cap(kind)}: ${place.name}` : `${cap(kind)} ${k + 1}`,
      author,
      authorId: knower?.id ?? '',
      date,
      place: place.id,
      purpose: fact ? 'truth' : 'background',
      essential: k === 0,
      text: lines.join('\n\n'),
      refs: { facts: fact && knower ? [fact.id] : [], places: [place.id], characters: knower ? [knower.id] : [] },
    });
  }
  // Scenes: people met here, and a voice on the radio.
  const scenes: WrittenScene[] = [];
  for (const id of beat.present) {
    const c = char(id);
    scenes.push({
      character: id,
      mode: 'person',
      when: 'start',
      lines: [
        {
          speaker: id,
          text:
            c.first === index
              ? `I'm ${c.name}. ${cap(c.role)}. You picked a bad day to come to ${place.name}.`
              : `Still here. ${place.name} is worse than last time.`,
        },
        {
          speaker: id,
          text: pick(rng, [`The way through is past ${place.landmark}.`, `Keep your voice down near ${place.landmark}.`, 'Go. I’ll hold this end.']),
        },
      ],
    });
  }
  for (const id of beat.radio) {
    const c = char(id);
    scenes.push({
      character: id,
      mode: 'radio',
      when: 'start',
      lines: [
        {
          speaker: id,
          text: c.role.startsWith('leader of')
            ? `You are in our way at ${place.name}. Turn back.`
            : `${place.name}. I have you on the map. ${cap(m.type.replace('-', ' '))}, then out.`,
        },
      ],
    });
  }
  const next = outline[index + 1];
  const nextPlace = next ? world.places.find((p) => p.id === next.place) : undefined;
  return {
    missionId: m.id,
    intro: [{ title: m.title, text: `${when(m.start)}. ${cap(place.what)}: ${place.name}. ${beat.summary}` }],
    objective: `${cap(m.type.replace('-', ' '))} at ${place.name}, then find the way out.`,
    documents: docs,
    scenes,
    ending: { title: m.title, text: next ? `${place.name} is behind you.` : `It is over. ${plan.ending.text}` },
    transition: nextPlace ? `Next: ${nextPlace.name}.` : '',
  };
};

function pick<T>(rng: Rng, list: readonly T[]): T {
  return rng.pick(list);
}
