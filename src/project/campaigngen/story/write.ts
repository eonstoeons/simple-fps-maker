/**
 * writeMission: one mission's words, from the plan and the state.
 *
 * - The intro: how this mission follows the last, the situation, who is with you (a chapter's first mission names its
 *   question).
 * - Objectives from the mission kind, with the place's landmark.
 * - Documents: the clues planned here (in their author's hand), the herring, a planted detail, and the writing of the
 *   ordinary people who were there (what it felt like at that stage of things). Each has an author, a date before the
 *   mission and after what it tells of, a place and its references.
 * - Scenes: the handler on the radio at the start (with grief for the latest loss, and lines that answer earlier choices
 *   only when their flags are on), the people met (introductions, clues said aloud, arc stages, admissions, choices,
 *   farewells), the reaction when a clue is read, the antagonist when it shows itself, and the close.
 * - The ending: what happened, what was learned, the hook into the next mission; the last mission ends the campaign the
 *   way the plan chose at the start, with its callbacks.
 *
 * Nobody speaks after their death or departure; nobody refers to a fact before they could know it. Phrases are chosen
 * least-used-first against the campaign's phrase counts (state.used.phrases, which the Campaign Director rebuilds from
 * the written missions), so the same state always gives the same words and a long campaign does not repeat itself.
 * The state is never changed here.
 */
import { Rng, hashString } from '../../../music/rng';
import type { DocKind } from '../../story';
import { fitDocKind } from '../compat';
import { phrasesOf, shortsOf } from '../state';
import type { Bible, CampaignState, Character, MissionStory, WriteMissionOptions, WrittenDoc, WrittenLine, WrittenScene } from '../types';
import { CAN_SPEAK, MINUTES_PER_DAY } from '../types';
import { OBJECTIVES, REASONS, RESULTS, SITUATIONS, TRANSITIONS } from './beats';
import { ARC_SHOWN, TEMPERAMENTS } from './cast';
import {
  FACTION_INTRO,
  HISTORY_AFTER,
  HISTORY_AFTER_FOR,
  HISTORY_LEAD,
  KNOWN_RULES,
  RECENT_AFTER,
  RECENT_LEAD,
  JOURNAL_HEAD,
  KINDS,
  OPEN_CLOSE,
  PERSONAL,
  RECIPIENTS,
  RECIPIENTS_OLD,
  ROUTINE,
  SHAPE_OF,
  TITLES as DOC_TITLES,
  WARNINGS,
  type DocShape,
} from './docs';
import { LEX, OUTBREAK_WORDS } from './genres';
import {
  ACCUSE,
  ANTAGONIST_LAST,
  ANTAGONIST_LINES,
  CALLBACKS,
  CONFRONT,
  DYING,
  FATE_HEARD,
  FATE_SEEN,
  FOUND_OUT,
  KNEW_HOW,
  KNEW_HOW_UNSIGNED,
  LAST_WORDS,
  AFTER_CONFESSION,
  LIE_AFTER,
  LIE_AFTER_HANDLER,
  LIE_AFTER_MET,
  LIE_AFTER_NEAR,
  LIE_AFTER_RADIO,
  LINES,
  STEP_BACK,
  TRUTH_LEADS,
  TRUTH_TITLES,
  WHY,
  WHY_TRUTH,
  YOU_FOUND_IT,
  type Purpose,
} from './lines';
import { ENDINGS } from './mysteries';
import { ANCHORS, RELATIONS_AWAY, keptThingsFor, type AnchorGroup } from './personal';
import { fill, fitsEra, formatMoment, longSentences, lower1, para, sharesRun, stripTag, type Ctx } from './text';
import type { CraftMystery, StoryChoice, StoryPlanX, VoiceId } from './types';

const HOUR = 60;

interface Person {
  id: string;
  name: string;
  short: string;
  title: string;
  voice: VoiceId;
  shared: Character;
}

/** How the handler brings an old choice back up, before saying what came of it. */
const ECHO_LEADS = [
  // REP: each with other wordings, chosen by the campaign, so two campaigns do not share the same lead word for word.
  '[I keep coming back to it|I keep turning it over|It keeps coming back to me].',
  '[I still think about that day|That day is still with me|I think about that day more than I should].',
  '[It comes back to me at odd hours|It wakes me some nights|It finds me when I least want it].',
  '[I went over it again last night|I lay awake going over it again|I was turning it over half the night].',
  '[People still talk about it here|It still gets talked about here|They still talk about it round here].',
  '[It came up again over supper|Somebody raised it again over supper|It came up again while we ate].',
  '[Somebody brought it up again today|Someone mentioned it again today|It got brought up again today].',
  '[The new arrivals have all heard about it|Everyone new here has heard the story|Even the newcomers know about it].',
  '[We are still living with that choice|We live with that choice every day|That choice is with us every day].',
  '[That choice still follows us about|That choice follows us around still|We have not got out from under that choice].',
  '[What you chose then is still with us|What you decided then is with us yet|Your choice then is still with us].',
  '[Nobody here has forgotten it|Nobody here forgets it|It has not been forgotten here].',
  "[It has not gone away, you know|It hasn't gone anywhere, you know|It did not go away, you know].",
  '[Some things stay with a place|Some things stay in a place|A place holds on to some things].',
  '[I heard two people arguing about it|Two people were arguing about it this morning|I heard it argued over again].',
  '[You can still feel it in the place|You can still feel it here|The place still feels it].',
];

/** Quiet talk, where a person may say something of their own life. Never a briefing, a confession, grief or a goodbye. */
const MEMORY_MOMENTS: Purpose[] = ['meet', 'quiet', 'hope', 'levity', 'react', 'deflect'];
/** What each person has said, by campaign (its craft), and the first mission they said it in. */
const SAID = new WeakMap<object, Map<string, number>>();
/** Each mission's ending text, by campaign, so the next intro can stay clear of its words. */
const ENDS = new WeakMap<object, Map<number, string>>();

/** The writer's phrase chooser: fills every candidate, scores it by how often its phrases were used, picks the least used. */
export class Phrasing {
  private local: Record<string, number> = {};
  constructor(
    private used: Record<string, number>,
    private rng: Rng,
    private era: StoryPlanX['craft']['era'],
  ) {}
  /** How many times this text (its most-used sentence opening) was used before, here or in earlier missions. */
  uses(t: string): number {
    const ph = [...phrasesOf(t), ...shortsOf(t)];
    return Math.max(this.local[`=${t.toLowerCase()}`] ?? 0, ...ph.map((p) => (this.used[p] ?? 0) + (this.local[p] ?? 0)));
  }
  /**
   * The least-used line of the pool, filled. With `maxUses`, a line already used that often is not used again: '' when
   * the whole pool is spent (for lines that are flavour, not information).
   */
  pick(pool: readonly string[], ctx: Ctx, maxUses = Infinity): string {
    // A template that needs a slot this mission cannot fill (empty in the context) is left out.
    const usable = (l: string) =>
      !/\{([A-Za-z]+)\}/.test(l) || [...l.matchAll(/\{([A-Za-z]+)\}/g)].every((m) => (ctx[m[1]] ?? ctx[m[1][0].toLowerCase() + m[1].slice(1)]) !== '');
    const fit = pool.filter((l) => fitsEra(l, this.era) && usable(l));
    const tpl = (fit.length ? fit : pool).map((l) => stripTag(l));
    const list = tpl.map((l) => fill(l, ctx));
    if (!list.length) return '';
    // A line with no sentence of four words or more leaves no trace between missions, so it would always look unused and
    // win every time: it counts as used as often as the most-used countable line of the pool.
    const raw = list.map((t) => this.uses(t));
    const seen = list.map((t) => phrasesOf(t).length > 0 || shortsOf(t).length > 0);
    const top = Math.max(0, ...raw.filter((_s, i) => seen[i]));
    const scores = raw.map((s, i) => (seen[i] ? s : Math.max(s, top)));
    const best = Math.min(...scores);
    if (best >= maxUses) return '';
    const ties = list.filter((_t, i) => scores[i] === best);
    let got = this.rng.pick(ties);
    // A line used before comes back with other choices in its [a|b] parts, where that gives a sentence not yet said.
    const t0 = tpl[list.indexOf(got)];
    if (t0?.includes('[') && this.uses(got) > 0)
      for (const k of [1, 2, 3]) {
        const alt = fill(t0, { ...ctx, _v: `${ctx._v ?? ''}|${k}` });
        if (this.uses(alt) < this.uses(got)) got = alt;
      }
    for (const p of [...phrasesOf(got), ...shortsOf(got)]) this.local[p] = (this.local[p] ?? 0) + 1;
    this.local[`=${got.toLowerCase()}`] = (this.local[`=${got.toLowerCase()}`] ?? 0) + 1;
    return got;
  }
}

export function writeMission(bible: Bible, state: CampaignState, index: number, options: WriteMissionOptions = {}): MissionStory {
  const plan = bible.plan as StoryPlanX;
  const craft = plan.craft;
  const n = craft.length;
  const mc = craft.missions[index];
  const beat = plan.beats[index];
  const world = bible.world;
  const outline = bible.outline?.[index];
  const rng = new Rng(hashString(`write|${craft.seed}|${index}|${options.attempt ?? 0}`));
  const era = craft.era;
  const phr = new Phrasing(state.used?.phrases ?? {}, rng, era);
  const lex = LEX[craft.genre] ?? LEX.zombie;
  const cal = world?.calendar;
  const start = outline?.start ?? mc.start;
  const placeId = outline?.place ?? beat.place ?? world?.places?.[0]?.id ?? '';
  const placeAt = (i: number) => {
    const id = bible.outline?.[i]?.place ?? plan.beats[i]?.place;
    return world?.places?.find((p) => p.id === id);
  };
  const place = placeAt(index);
  const placeName = place?.name ?? mc.placeName;
  const prevPlace = index > 0 ? (placeAt(index - 1)?.name ?? craft.missions[index - 1].placeName) : placeName;
  const nextPlace = index < n - 1 ? (placeAt(index + 1)?.name ?? craft.missions[index + 1].placeName) : placeName;
  const landmark = place?.landmark ? lower1(place.landmark) : '';
  const avoid = new Set((options.avoid ?? []).map((f) => f.subject));

  // ------------------------------------------------------------ people
  const people = new Map<string, Person>();
  for (const c of plan.characters) {
    const cr = craft.cast.find((x) => x.id === c.id);
    people.set(c.id, { id: c.id, name: c.name, short: cr?.short ?? c.name.split(' ')[0], title: cr?.title ?? c.role, voice: cr?.voice ?? 'terse', shared: c });
  }
  const P = (id: string) => people.get(id);
  const handler = craft.cast.find((c) => c.role === 'handler')!;
  /** Can this person speak in this mission (`late`: in its closing scene)? Never after their death or departure. */
  const canSpeak = (id: string, late = false): boolean => {
    const c = craft.cast.find((x) => x.id === id);
    if (!c || avoid.has(id)) return false;
    if (c.fate.kind !== 'lives' && c.fate.mission >= 0) {
      if (index > c.fate.mission) return false;
      if (index === c.fate.mission && late) return false;
    }
    const st = state.characters?.[id]?.status;
    if (st && !CAN_SPEAK.includes(st) && st !== 'missing') return false;
    return (P(id)?.shared.first ?? 0) <= index;
  };
  const factOf = (id: string) => plan.facts.find((f) => f.id === id);
  /** Does this person know a fact by this moment? */
  const knows = (who: string, factId: string, at: number) => !!factOf(factId)?.knownBy.some((k) => k.who === who && k.from <= at);

  // ------------------------------------------------------------ context
  const deadSoFar = craft.cast.filter((c) => c.fate.kind === 'dies' && c.fate.mission < index).sort((a, b) => b.fate.mission - a.fate.mission);
  const lastLoss = deadSoFar[0] && index - deadSoFar[0].fate.mission <= 2 ? deadSoFar[0] : undefined;
  const ctx: Ctx = {
    ...craft.words,
    // The campaign's own choice among a line's wordings (see choose()).
    _v: craft.seed,
    place: placeName,
    prevPlace: index > 0 ? prevPlace : '',
    nextPlace,
    landmark,
    dead: lastLoss ? P(lastLoss.id)!.short : 'them',
    handler: handler.short,
    other: '',
    gap:
      ({ minutes: 'an hour', hours: 'a few hours', day: 'a day', days: 'three days', weeks: 'two weeks' } as Record<string, string>)[
        plan.beats[Math.max(0, index - 1)].gap
      ] ?? 'a day',
    opening: '',
    weather: rng.pick(lex.weather),
  };
  if (craft.genre === 'zombie' && world?.outbreak) {
    const d = world.outbreak.startDay;
    ctx.opening = OUTBREAK_WORDS[d <= 0 ? 'first-hours' : d <= 10 ? 'spreading' : d <= 60 ? 'collapse' : 'years-after']?.opening ?? '';
  }
  if (index === 0) ctx.opening = '';
  const say = (pool: readonly string[], extra: Ctx = {}, maxUses = Infinity) => phr.pick(pool, { ...ctx, ...extra }, maxUses);
  /** Narration pools (intros, results) are not counted between missions, so they turn in order instead: no line twice running. */
  // The next mission is later the same day: no "tomorrow" in this one's ending.
  const nextStart = bible.outline?.[index + 1]?.start ?? craft.missions[index + 1]?.start;
  const sameDayNext = index < n - 1 && nextStart !== undefined && Math.floor(nextStart / 1440) === Math.floor(start / 1440);
  const turn = (pool: readonly string[], salt: string, k: number) =>
    (pool.length ? say([pool[(k + hashString(`${craft.seed}|${salt}`)) % pool.length]]) : '') || say(pool);
  // ------------------------------------------------------------ whose line it is
  // Words that belong to this campaign alone (its disaster, its jobs, its things): a line with one of them is already its own.
  const ownWords = [...Object.values(craft.words), ...craft.cast.map((c) => c.title), ...plan.characters.map((c) => c.role)]
    .filter((w): w is string => typeof w === 'string' && w.length >= 5 && /^[a-z]/.test(w))
    .map((w) => w.replace(/^(the|a|an) /, ''))
    // A name is not enough: names look alike from one campaign to the next. Only plain words count.
    .filter((w) => !/[A-Z]/.test(w))
    .map((w) => w.toLowerCase());
  const isOwn = (t: string) => ownWords.some((w) => t.toLowerCase().includes(w));
  // Nobody else's keepsake: not the campaign's motif, and not a thing someone in the cast already carries.
  const owned = new Set([craft.words.motif, ...craft.setups.map((x) => x.motif)].filter(Boolean).map((x) => String(x).toLowerCase()));
  const things = keptThingsFor(era).filter((x) => !owned.has(x.toLowerCase()));
  /** The speaker's own life, fixed for the campaign: their job, someone of theirs who is not here, a thing they keep, where you met. */
  // No two people of one campaign miss the same relative or keep the same thing.
  const lifeOrder = [handler.id, ...craft.cast.map((c) => c.id).filter((id) => id !== handler.id)];
  const lifeMix = new Rng(hashString(`life|${craft.seed}`));
  const relations = [...RELATIONS_AWAY].sort(() => lifeMix.next() - 0.5);
  const keepsakes = [...things].sort(() => lifeMix.next() - 0.5);
  const lifeOf = (who: string): Ctx => {
    const i = lifeOrder.indexOf(who);
    const at = i >= 0 ? i : hashString(who);
    const first = plan.beats.findIndex((b) => b.present.includes(who));
    const home = first >= 0 ? (placeAt(first)?.name ?? craft.missions[first]?.placeName ?? placeName) : placeName;
    return {
      job: (P(who)?.title ?? 'worker').replace(/^(the|a|an) /i, '').replace(/^(former|retired|off-duty|part-time|relief|apprentice) /i, ''),
      relation: relations[at % relations.length],
      thing: keepsakes.length ? keepsakes[at % keepsakes.length] : 'a coat button',
      disaster: craft.words.disaster ?? 'all this',
      home,
    };
  };
  /**
   * Now and then a person says something of their own life: someone of theirs, a thing they keep. Once per person per
   * mission at most, only in quiet talk (see MEMORY_MOMENTS), and only after a line that carries nothing of this campaign.
   */
  const keptSaid = new Set<string>();
  const spokeOfLife = new Set<string>();
  const own = (who: string, text: string, group: AnchorGroup): string => {
    if (!text || !who || spokeOfLife.has(who) || isOwn(text)) return text;
    // The memories are shared out: the handler (who speaks most) has a third of them, everyone else three each, so the
    // same turn of phrase does not go round the whole cast.
    const r = new Rng(hashString(`anchors|${craft.seed}|${group}`));
    const pool = ANCHORS[group];
    const order = [...pool].sort(() => r.next() - 0.5);
    const third = Math.ceil(order.length / 3);
    const others = craft.cast.map((c) => c.id).filter((id) => id !== handler.id);
    const k = others.indexOf(who);
    const rest = order.slice(third);
    const mine = who === handler.id ? order.slice(0, third) : [0, 1, 2].map((j) => rest[(Math.max(0, k) * 3 + j) % Math.max(1, rest.length)]).filter(Boolean);
    // The small thing a person keeps comes up once in every third mission at most.
    const thingOk = !keptSaid.has(who) && (index + Math.max(0, k) + 1) % 3 === 0;
    const can = (list: string[]) => list.filter((x) => thingOk || !x.includes('{thing}'));
    // Each memory once per person: their own share first, then the rest of the group; after that, the line stands alone.
    const life = lifeOf(who);
    const a = say(can(mine), life, 1) || say(can(pool), life, 1);
    if (!a) return text;
    spokeOfLife.add(who);
    if (a.includes(life.thing)) keptSaid.add(who);
    return a.startsWith('^') ? `${a.slice(1).trim()} ${text}` : `${text} ${a}`;
  };
  const groupOf = (p: Purpose): AnchorGroup => (p === 'meet' ? 'who' : p === 'hope' || p === 'deflect' ? 'feel' : 'work');

  // How many earlier missions had this transition, or this beat (so each gets the next line of its pool).
  const sameTransition = plan.beats.slice(0, index).filter((b) => b.transition === beat.transition).length;
  const sameBeat = craft.missions.slice(0, index).filter((m) => m.beat === mc.beat).length;

  // ------------------------------------------------------------ objectives
  const type = beat.type;
  // The things to bring back: the campaign's own cargo first, then the genre's others, then plain words (no repeats in long runs).
  function cargoFor(): string {
    const k = plan.beats.slice(0, index).filter((b) => b.type === 'recovery' || b.type === 'infiltration').length;
    const pool = [craft.words.cargo ?? 'the records', ...(lex.cargo ?? []).filter((x: string) => x !== craft.words.cargo)];
    return k < pool.length
      ? pool[k]
      : rng.pick(['the supplies', 'what they came for', 'the rest of the stores', 'what was left behind', 'the cache', 'the last of it']);
  }
  // A person is the target only of missions about people; the rest go after a thing.
  const forPeople = ['rescue', 'missing-person', 'escort', 'evacuation'].includes(type);
  const rescueTarget = forPeople ? mc.introduces.map(P).find(Boolean) : undefined;
  const targetName =
    rescueTarget?.name ?? (forPeople ? 'the survivors' : type === 'recovery' || type === 'infiltration' ? cargoFor() : (craft.words.record ?? 'the records'));
  const objCtx = { ...ctx, landmark: landmark || 'the far end', target: targetName, seal: craft.words.seal ?? 'the door' };
  // REP: the least-used wording through the campaign (was a plain random pick, so two missions of one kind often had
  // word for word the same objective).
  const objectives = (OBJECTIVES[type] ?? OBJECTIVES.recon).map((o) => ({
    text: phr.pick(o.text, objCtx) || fill(o.text[0], objCtx),
    goal: o.goal,
    optional: o.goal === 'secrets',
  }));
  const objective = objectives[0].text;
  ctx.objective = objective.charAt(0).toLowerCase() + objective.slice(1);
  ctx.Objective = objective;

  // ------------------------------------------------------------ documents
  const documents: WrittenDoc[] = [];
  const docIds = new Set<string>();
  /** A date before the mission, after the facts it tells of, and before the author's death. */
  const docDate = (author: string, hoursBack: [number, number], facts: string[] = []): number => {
    let d = start - Math.round((hoursBack[0] + rng.next() * (hoursBack[1] - hoursBack[0])) * HOUR);
    for (const f of facts) {
      const at = factOf(f)?.at;
      if (at !== undefined) d = Math.max(d, at + 30);
    }
    const death = P(author)?.shared.timeline.find((t) => t.status === 'dead' || t.status === 'missing');
    if (death && death.mission >= 0) d = Math.min(d, death.at - 2 * HOUR);
    return Math.min(d, start - 10);
  };
  const authorLabel = (id: string) => {
    const p = P(id);
    return p ? `${p.name}, ${p.title}` : 'unsigned';
  };
  const WARN_KINDS: DocKind[] = era === 'modern' || era === 'future' ? ['logbook', 'note', 'journal', 'field'] : ['note', 'journal', 'logbook'];
  const HISTORY_KINDS: DocKind[] = era === 'modern' || era === 'future' ? ['letter', 'journal', 'diary'] : ['letter', 'journal', 'scroll'];
  const kindFor = (author: string, purpose: 'personal' | 'official' | 'record' | 'voice' | 'warning' | 'history'): DocKind => {
    const role = craft.cast.find((c) => c.id === author)?.role;
    const k = KINDS[era] ?? KINDS.modern;
    const pool =
      purpose === 'warning'
        ? WARN_KINDS
        : purpose === 'history'
          ? HISTORY_KINDS
          : purpose !== 'personal' && (role === 'authority' || role === 'antagonist')
            ? k.official
            : role === 'handler'
              ? k.record
              : k[purpose];
    const kind = rng.pick(pool);
    return world ? fitDocKind(world, kind) : kind;
  };
  const minorsHere = plan.characters.filter((c) => c.id.startsWith(`minor_${beat.chapter + 1}_`));
  const ordinary = (j: number) => minorsHere[j % Math.max(1, minorsHere.length)]?.id ?? '';

  let letterCount = 0;
  /** A diary opens with the time of day it was really written at. */
  const journalHeads = (at: number): string[] => {
    const h = Math.floor((((at % 1440) + 1440) % 1440) / 60);
    return h >= 4 && h < 10 ? JOURNAL_HEAD.morning : h < 17 && h >= 10 ? JOURNAL_HEAD.day : h >= 17 && h < 22 ? JOURNAL_HEAD.evening : JOURNAL_HEAD.night;
  };
  const compose = (shape: DocShape, author: string, body: string[], day: number): string => {
    const p = P(author);
    const cx = {
      ...ctx,
      from: p?.short ?? 'me',
      to: (() => {
        const pool = era === 'old' || era === 'stone' ? RECIPIENTS_OLD : RECIPIENTS;
        return pool[(index * 3 + letterCount++ + (hashString(bible.settings?.seed ?? '') % pool.length)) % pool.length];
      })(),
      day: formatMoment(cal, day, false),
    };
    switch (shape) {
      case 'log': {
        const t0 = day - body.length * 2 * HOUR;
        const routine = say(ROUTINE[era] ?? ROUTINE.modern, {}, 2);
        const entries = routine ? [`${formatMoment(cal, t0)}. ${routine}`] : [];
        body.forEach((b, i) => entries.push(`${formatMoment(cal, t0 + (i + 1) * 2 * HOUR - 17)}. ${b}`));
        return entries.join('\n\n');
      }
      case 'letter':
        // "My dear" and "it's me" are for one person you know, not "whoever finds this".
        return [
          say(
            OPEN_CLOSE.letterOpen.filter((o) => !/^(whoever|the )/i.test(String(cx.to)) || !/it's me|My dear/.test(o)),
            cx,
          ),
          ...body,
          say(OPEN_CLOSE.letterClose, cx),
        ].join('\n\n');
      case 'journal':
        return [say(journalHeads(day), cx), ...body].join('\n\n');
      case 'memo': {
        const head =
          era === 'modern' || era === 'future'
            ? `**From:** ${authorLabel(author)}\n**About:** ${placeName}`
            : `By the hand of ${p?.name ?? 'the clerk'}, concerning ${placeName}.`;
        return [head, ...body].join('\n\n');
      }
      case 'report':
        return [`**Place:** ${placeName}`, `**Written by:** ${authorLabel(author)}`, ...body.map((b, i) => (i === 0 ? `**What was found:** ${b}` : b))].join(
          '\n\n',
        );
      case 'transcript': {
        const lines = body.map((b) => `${p?.short.toUpperCase() ?? 'VOICE'}: ${b}`);
        return [`[${formatMoment(cal, day)}, recording starts]`, ...lines, '[recording ends]'].join('\n\n');
      }
      case 'notice':
        return [`# ${era === 'old' || era === 'stone' ? 'BE IT KNOWN' : 'NOTICE'}`, ...body].join('\n\n');
      default:
        return [...body, p ? say(OPEN_CLOSE.scrawlEnd, cx) : ''].filter(Boolean).join('\n\n');
    }
  };
  /** Where someone of the cast was when they wrote: here if they are here, else where you last met them (or will). */
  const whereWas = (author: string): string => {
    if (!craft.cast.some((c) => c.id === author) || beat.present.includes(author)) return placeId;
    for (let i = index - 1; i >= 0; i--) if (plan.beats[i]?.present.includes(author)) return bible.outline?.[i]?.place ?? placeId;
    for (let i = index + 1; i < n; i++) if (plan.beats[i]?.present.includes(author)) return bible.outline?.[i]?.place ?? placeId;
    return placeId;
  };
  const addDoc = (key: string, d: Omit<WrittenDoc, 'id' | 'place'>) => {
    let id = `doc_m${index + 1}_${key}`.replace(/[^a-z0-9_]/gi, '_');
    while (docIds.has(id)) id += 'x';
    docIds.add(id);
    if (avoid.has(id)) return null;
    const doc: WrittenDoc = { id, place: d.authorId ? whereWas(d.authorId) : placeId, ...d };
    documents.push(doc);
    return doc;
  };
  // An email is not "posted": it gets titles of its own.
  const EMAIL_TITLES = ['Message from {from}', 'Draft, never sent', 'Printed email, folded small', 'Email, saved to drafts'];
  const docTitle = (shape: DocShape, author: string, kind?: string) =>
    ((pool: string[], c: Ctx) => say(pool, c, 1) || say(pool, c))(kind === 'email' ? EMAIL_TITLES : DOC_TITLES[shape], {
      from: P(author)?.short ?? 'someone',
      to: 'someone',
      subject: placeName,
    });
  const shapeOf = (k: DocKind): DocShape => SHAPE_OF[k] ?? 'scrawl';

  const progress = n <= 1 ? 0.5 : index / (n - 1);
  const stage: keyof typeof PERSONAL = progress < 0.3 ? 'early' : progress < 0.72 ? 'middle' : 'late';
  // A keepsake belongs to one person: only its owner writes about having it.
  const motifOwner = craft.cast.find((c) => craft.setups.find((x) => x.id === 'motif_main')?.plant.startsWith(`${c.short}'s`))?.id ?? '';
  const personal = (author: string) => PERSONAL[stage].filter((t) => !t.includes('{motif}') || (!!author && author === motifOwner));
  const allMysteries = craft.mysteries;
  const clueDocs: { doc: string; fact: string }[] = [];
  const places = placeId ? [placeId] : [];

  // A clue meant to be said aloud whose speaker cannot say it here goes on paper instead.
  const willSay = (cl: CraftMystery['clues'][number]) =>
    cl.carrier === 'dialogue' &&
    canSpeak(cl.by) &&
    knows(cl.by, cl.fact, start) &&
    (cl.by === handler.id || (beat.present.includes(cl.by) && cl.by !== craft.antagonist.character));
  const said = new Set(allMysteries.flatMap((m) => m.clues.filter((cl) => cl.mission === index && willSay(cl)).map((cl) => cl.fact)));
  // Clues found on paper, in the hand of the person who knew.
  for (const my of allMysteries)
    for (const cl of my.clues) {
      if (cl.mission !== index || said.has(cl.fact)) continue;
      const author = P(cl.by) ? cl.by : ordinary(clueDocs.length);
      const kind = kindFor(author, my.layer === 'character' ? 'personal' : rng.pick(['record', 'personal', 'official'] as const));
      const shape = shapeOf(kind);
      const date = docDate(author, my.layer === 'central' && my.clues.indexOf(cl) === 0 ? [20, 60] : [3, 30], [cl.fact]);
      const body = [cl.text];
      if ((shape === 'letter' || shape === 'journal') && rng.chance(0.6)) body.push(say(personal(author), {}, 1));
      const d = addDoc(cl.fact, {
        kind,
        title: docTitle(shape, author, kind),
        author: authorLabel(author),
        authorId: author,
        date,
        purpose: my.layer === 'character' ? 'personal' : 'clue',
        essential: my.layer === 'central',
        text: compose(shape, author, body, date),
        refs: { facts: [cl.fact], characters: [author], places },
      });
      if (d) clueDocs.push({ doc: d.id, fact: cl.fact });
    }
  // The red herring: believable evidence, in an ordinary record.
  for (const my of allMysteries) {
    if (my.herring?.mission !== index) continue;
    const author = `minor_${beat.chapter + 1}_2`;
    if (!P(author)) continue;
    const kind = kindFor(author, 'record');
    const shape = shapeOf(kind);
    const date = docDate(author, [4, 30], [my.herring.fact]);
    const d = addDoc('herring', {
      kind,
      title: docTitle(shape, author, kind),
      author: authorLabel(author),
      authorId: author,
      date,
      purpose: 'misdirection',
      essential: true,
      text: compose(shape, author, [my.herring.text], date),
      refs: { facts: [my.herring.fact], characters: [author, my.herring.suspect].filter(Boolean), places },
      truth: 'mistaken',
    });
    if (d) clueDocs.push({ doc: d.id, fact: my.herring.fact });
  }
  // A planted detail, in the hand of the person it belongs to (or found, with a note).
  for (const sid of mc.setups) {
    const su = craft.setups.find((s) => s.id === sid);
    if (!su) continue;
    const ownerId = craft.cast.find((c) => su.plant.startsWith(`${c.short}'s`))?.id ?? '';
    const ownerDead =
      !!ownerId && craft.cast.find((c) => c.id === ownerId)!.fate.kind === 'dies' && craft.cast.find((c) => c.id === ownerId)!.fate.mission < index;
    const author = ownerId && !ownerDead ? ownerId : ordinary(0);
    const kind = kindFor(author, 'personal');
    const shape = shapeOf(kind);
    const date = docDate(author, [6, 48]);
    // The thing in this setup (the campaign's keepsake, or one a person leaves behind), not always the campaign's.
    const thing: Ctx = { motif: su.motif };
    const line =
      ownerId === author
        ? say(
            [
              "I still have {motif}. Don't laugh. I'll give it back when I see you, and you can laugh then.",
              'Keeping {motif} in my pocket. It is the one thing in here that is still mine.',
              'If I am not there and you find {motif}, keep it. That is the whole instruction.',
            ],
            thing,
          )
        : fill(`Found {motif} by the door at ${placeName}. Nobody has claimed it. ${P(ownerId)?.short ?? 'Someone'} will want it back, I expect.`, {
            ...ctx,
            ...thing,
          });
    addDoc(sid, {
      kind,
      title: docTitle(shape, author, kind),
      author: authorLabel(author),
      authorId: author,
      date,
      purpose: 'background',
      essential: false,
      text: compose(shape, author, [line], date),
      refs: { characters: [author, ownerId].filter(Boolean), objects: [sid], places },
    });
  }
  // What it was like: ordinary people at this stage of things (and how the threat behaves, learned the hard way).
  const docBudget = Math.round(1 + 3 * (bible.settings?.documents ?? 0.6));
  const abilities = world?.horror?.abilities?.length ? world.horror.abilities : (world?.threat?.abilities ?? []);
  if (documents.length < docBudget) {
    const author = ordinary(index + 1);
    // Only what is known by now (the world dates each rule); a rule is never told before people could know it.
    const knownNow = abilities.filter((a) => ((a as { known?: number }).known ?? -Infinity) <= start);
    const ab = index < knownNow.length ? knownNow[index] : undefined;
    const body = !author
      ? ''
      : ab
        ? /^[A-Z]/.test(ab.can.trim()) || /^(the|a|an|its|their|every|some|no|one)\b/i.test(ab.can.trim())
          ? say(KNOWN_RULES, {
              rule: (ab.can.trim()[0].toUpperCase() + ab.can.trim().slice(1)).replace(/([^.!?])$/, '$1.'),
              limit: lower1(ab.limit.replace(/\.$/, '')),
            })
          : say(WARNINGS, { can: lower1(ab.can.replace(/\.$/, '')), limit: lower1(ab.limit.replace(/\.$/, '')) })
        : say(personal(author), {}, 1);
    if (author && body) {
      const kind = kindFor(author, ab ? 'warning' : 'personal');
      const shape = shapeOf(kind);
      const date = docDate(author, [2, 26]);
      addDoc('life', {
        kind,
        title: docTitle(shape, author, kind),
        author: authorLabel(author),
        authorId: author,
        date,
        purpose: ab ? 'warning' : 'feelings',
        essential: false,
        text: compose(shape, author, shape === 'log' || shape === 'transcript' ? [body] : [body, say(lex.textures, {}, 1)].filter(Boolean), date),
        refs: { characters: [author], places },
        ...(/will come|is coming|on the way/i.test(body) ? { truth: 'rumor' as const } : {}),
      });
    }
  }
  // History: each event of the world's past is told once, spread over the campaign, where a mission has room.
  const H = world?.history?.length ?? 0;
  const hSlot = H ? Math.floor((index * H) / n) : -1;
  // A faction's past told as a sentence: what it began as, then what it did.
  const eventText = (ev: { text: string; factions?: string[] }) => {
    const f = world?.factions?.find((x) => ev.factions?.includes(x.id));
    const t =
      f?.origin && f.history
        ? `${fill(say(FACTION_INTRO, {}, 2) || 'About {name}: {origin}.', { name: f.name, Name: f.name[0].toUpperCase() + f.name.slice(1), origin: f.origin.replace(/\.$/, '') })} ${f.history}`
        : ev.text.trim();
    const u = t.replace(/;\s+at its root lay ([A-Z])/g, '. $1');
    return /[.!?]["”']?$/.test(u) ? u : `${u}.`;
  };
  /** A past event, framed: a lead-in, the event in its own sentences, a reaction (each from a pool, each used at most twice). */
  const historyBody = (recent: boolean, event: string): string[] => {
    const lead = say(recent ? RECENT_LEAD : HISTORY_LEAD, {}, 2);
    const after = say(recent ? RECENT_AFTER : (HISTORY_AFTER_FOR[lead] ?? HISTORY_AFTER), {}, 2);
    return [[lead, event, after].filter(Boolean).join(' ')];
  };
  const firstOfSlot = H > 0 && (index === 0 || Math.floor(((index - 1) * H) / n) !== hSlot);
  if (firstOfSlot && documents.length < Math.max(2, docBudget) && world?.history?.length) {
    const ev = world.history[hSlot];
    const author = ordinary(index);
    if (author) {
      const kind = kindFor(author, 'history');
      const shape = shapeOf(kind);
      // Written after the event it describes, never before it.
      const early = docDate(author, [24, 24 * 20]);
      const date = early > ev.at ? early : Math.min(start - 10, ev.at + 6 * HOUR + Math.round(rng.next() * 48) * HOUR);
      addDoc('history', {
        kind,
        title: ev.title ? ev.title[0].toUpperCase() + ev.title.slice(1) : docTitle(shape, author, kind),
        author: authorLabel(author),
        authorId: author,
        date,
        purpose: 'background',
        essential: false,
        text: compose(shape, author, historyBody(ev.at > -365 * MINUTES_PER_DAY, eventText(ev)), date),
        refs: { characters: [author], places: [...new Set([...ev.places, placeId].filter(Boolean))] },
      });
    }
  }

  // ------------------------------------------------------------ scenes
  // Whose lie has come out by now (they told it themselves, in an earlier mission).
  const confessed = (id: string) =>
    allMysteries.some((m) => m.revealer === id && m.revealAt >= 0 && m.revealAt < index && !plan.characters.find((c) => c.id === id)?.reliable);
  const scenes: WrittenScene[] = [];
  const line = (speaker: string, text: string, facts: string[] = [], extra: Partial<WrittenLine> = {}): WrittenLine => ({
    speaker,
    text,
    refs: { ...(facts.length ? { facts } : {}), characters: [speaker].filter(Boolean) },
    ...extra,
  });
  const voiced = (who: string, purpose: Purpose, extra: Ctx = {}, maxUses = Infinity) => {
    const p = P(who)!;
    // A handler who has confessed does not give orders, or joke, as if nothing happened.
    if (who === handler.id && confessed(who) && (purpose === 'brief' || purpose === 'quiet' || purpose === 'dread'))
      return say(AFTER_CONFESSION, { name: p.short, title: p.title, ...extra }, maxUses);
    if (who === handler.id && confessed(who) && (purpose === 'levity' || purpose === 'hope')) return '';
    const pool = LINES[purpose][p.voice];
    // On the first day there is no earlier order to refer back to.
    const fresh =
      index === 0 && (purpose === 'brief' || purpose === 'open')
        ? pool.filter((l) => !/\b(unchanged|again|as before|next item|following|address is new)\b/i.test(l))
        : pool;
    const said = say(fresh.length ? fresh : pool, { name: p.short, title: p.title, ...extra }, maxUses);
    // Now and then, in a quiet moment, a person says something of their own life; never on a beat that matters more.
    return MEMORY_MOMENTS.includes(purpose) && index < n - 1 ? own(who, said, groupOf(purpose)) : said;
  };
  /** An optional line: nothing once its pool is spent. */
  /** Lines from a pool (a reaction, a remark): they may refer to a clue's fact, but they do not carry it. */
  const pooled = new WeakSet<WrittenLine>();
  const optional = (lines: WrittenLine[], who: string, purpose: Purpose, maxUses: number, facts: string[] = []) => {
    const t = voiced(who, purpose, {}, maxUses);
    if (!t) return;
    const l = line(who, t, facts);
    pooled.add(l);
    lines.push(l);
  };
  const hOk = canSpeak(handler.id);
  const narration: string[] = [];
  const closing: string[] = [];

  // Start: the handler on the radio.
  const startLines: WrittenLine[] = [];
  if (hOk) {
    if (index === 0) startLines.push(line(handler.id, voiced(handler.id, 'open')));
    // The first time the handler speaks after confessing, they step back first.
    if (allMysteries.some((m) => m.revealer === handler.id && m.revealAt === index - 1) && confessed(handler.id))
      startLines.push(line(handler.id, say(STEP_BACK)));
    if (lastLoss && knows(handler.id, `death_${lastLoss.id}`, start)) startLines.push(line(handler.id, voiced(handler.id, 'grief'), [`death_${lastLoss.id}`]));
    {
      for (const chId of mc.acknowledges) {
        const ch = craft.choices.find((c) => c.id === chId);
        // The last choice is answered by the ending itself.
        if (!ch || (index === n - 1 && ch === craft.choices[craft.choices.length - 1])) continue;
        // A choice about a place's fate is not talked about while you are still there, or within a day of it (the same
        // day, or the small hours after, is too soon for news of who moved in).
        const chPlaces = [placeAt(ch.mission)?.name, craft.missions[ch.mission]?.placeName].filter((x): x is string => !!x);
        const aboutPlace = ch.echoes.concat(ch.options.map((o) => o.consequence)).some((e) => chPlaces.some((pl) => e.includes(pl)));
        const at = (j: number) => bible.outline?.[j]?.start ?? craft.missions[j]?.start ?? 0;
        const tooSoon = (j: number) =>
          aboutPlace && ([placeAt(j)?.name, craft.missions[j]?.placeName].some((pl) => !!pl && chPlaces.includes(pl)) || at(j) - at(ch.mission) < 1440);
        if (tooSoon(index)) continue;
        const firstTime = ch.acknowledged.filter((j) => !tooSoon(j)).indexOf(index) === 0;
        // One opener per choice, a different one each time, none more than twice in a campaign (then the news stands alone).
        const lead = firstTime ? '' : say(ECHO_LEADS, {}, 2);
        ch.options.forEach((o, oi) =>
          startLines.push(
            line(handler.id, firstTime ? ch.echoes[oi] : [lead, o.consequence].filter(Boolean).join(' '), [], { when: { flag: o.flag, on: true } }),
          ),
        );
      }
    }
    for (const my of allMysteries)
      for (const cl of my.clues)
        if (cl.mission === index && cl.carrier === 'dialogue' && cl.by === handler.id && knows(handler.id, cl.fact, start))
          startLines.push(line(handler.id, cl.text, [cl.fact]));
    const purpose: Purpose = index === 0 ? 'brief' : ['quiet', 'gather', 'aftermath'].includes(mc.beat) ? 'quiet' : mc.intensity >= 0.75 ? 'dread' : 'brief';
    if (startLines.length && purpose === 'brief') optional(startLines, handler.id, 'brief', 2);
    else startLines.push(line(handler.id, voiced(handler.id, purpose)));
    if (purpose !== 'brief' && index > 0) optional(startLines, handler.id, 'brief', 3);
    if ((mc.beat === 'quiet' || mc.beat === 'gather') && rng.chance(0.7)) optional(startLines, handler.id, mc.beat === 'gather' ? 'hope' : 'levity', 1);
  }
  if (startLines.length) scenes.push({ character: handler.id, mode: 'radio', when: 'start', lines: startLines });

  // Who is here and can speak (the handler and the antagonist have scenes of their own).
  const presentIds = beat.present.filter((id) => canSpeak(id) && id !== handler.id && id !== craft.antagonist.character);
  // The antagonist's last words: what they wanted all along, in their own words.
  // Last words come from what the antagonist's own character wanted, in their own voice.
  const lastWords = (a: typeof craft.antagonist) => {
    if (a.kind === 'force' || !a.character) return '';
    const raw = fill(craft.cast.find((c) => c.id === a.character)?.want || (a.kind === 'person' ? (a.motive ?? '') : ''), ctx);
    const w = raw.trim().replace(/[.!]+$/, '');
    if (!w) return '';
    const low = /^[A-Z][a-z]/.test(w) ? w[0].toLowerCase() + w.slice(1) : w;
    const want = low
      .replace(/\bthey went in with\b/g, 'I went in with')
      .replace(/\bleaves them behind\b/g, 'leaves me behind')
      .replace(/\bof theirs\b/g, 'of mine');
    const why = (a.justification ?? '').trim().replace(/[.!]+$/, '');
    return say(
      ANTAGONIST_LAST[a.kind].filter((t) => why || !t.includes('{why}')),
      { want, why },
    );
  };

  // The antagonist shows itself: in its own voice, or (a force) in what it does.
  if (mc.antagonist) {
    const a = craft.antagonist;
    const isLast = index === n - 1;
    const pool = isLast ? ANTAGONIST_LINES[a.kind].last : a.appearances.indexOf(index) === 0 ? ANTAGONIST_LINES[a.kind].first : ANTAGONIST_LINES[a.kind].argue;
    if (a.kind !== 'force' && a.character && canSpeak(a.character)) {
      const inPerson = isLast || mc.beat === 'confront';
      const answer = isLast ? presentIds.find((x) => craft.cast.find((c) => c.id === x)?.role === 'companion') : undefined;
      scenes.push({
        character: a.character,
        mode: inPerson ? 'person' : 'radio',
        when: isLast ? 'midway' : 'midway',
        lines: [line(a.character, (isLast ? lastWords(a) : '') || say(pool)), ...(answer ? [line(answer, voiced(answer, 'pushback'))] : [])],
      });
    } else if (a.kind === 'force') (isLast ? closing : narration).push(say(pool));
  }
  // The antagonist's end is played, not only told in the ending: in the last mission someone with you watches it happen
  // and says so, or the voice on the {comms} hears it happen.
  {
    const a = craft.antagonist;
    const fate = a.character ? craft.cast.find((c) => c.id === a.character)?.fate : undefined;
    if (index === n - 1 && a.character && P(a.character) && fate && fate.kind !== 'lives' && fate.mission === index) {
      const lasts = (x: string) => {
        const f = craft.cast.find((c) => c.id === x)?.fate;
        return !!f && (f.kind === 'lives' || f.mission > index);
      };
      const witness = presentIds.find((x) => lasts(x) && !craft.cast.find((c) => c.id === x)?.remote) ?? '';
      const who = witness || (hOk ? handler.id : '');
      const kind = fate.kind === 'dies' ? 'dies' : 'gone';
      const seen = who ? say(witness ? FATE_SEEN[kind] : FATE_HEARD[kind], { name: P(a.character)!.short }) : '';
      if (seen) scenes.push({ character: who, mode: witness ? 'person' : 'radio', when: 'midway', lines: [line(who, seen)] });
    }
  }

  // A choice about the culprit, asked once the truth is out (in the reveal scene, after the confession).
  const handOver = craft.choices.find(
    (x) => x.mission === index && !!x.target && allMysteries.some((m) => m.layer === 'central' && m.revealAt === index && m.revealer === x.target),
  );
  const handOverHere = handOver && canSpeak(handOver.target!, index === n - 1) ? handOver : undefined;
  let handOverDone = false;
  // People met in the map.
  // A culprit's own arc line in the mission of their confession waits until after it (see the reveal below).
  const heldBack = new Map<string, string>();
  for (const id of presentIds) {
    const c = craft.cast.find((x) => x.id === id);
    if (!c) continue;
    const lines: WrittenLine[] = [];
    const goingNow = c.fate.kind !== 'lives' && c.fate.mission === index;
    const meeting = mc.introduces.includes(id);
    const kin = P(id)!.shared.relationships.find((r) => r.to === 'player');
    if (meeting) {
      if (!kin) lines.push(line(id, voiced(id, 'meet')));
      if (kin)
        lines.push(
          line(
            id,
            say(
              [
                "It's you. It's really you. I kept thinking I'd imagined you coming.",
                'You came. Of course you came. You always did turn up late and right.',
                "Don't. If you hug me I'll fall apart, and I haven't got time to fall apart.",
              ],
              { relation: kin.kind },
            ),
          ),
        );
      else lines.push(line(id, fill(TEMPERAMENTS.find((t) => t.id === c.temperament)?.self ?? '', ctx)));
    }
    for (const my of allMysteries)
      for (const cl of my.clues)
        if (cl.mission === index && cl.carrier === 'dialogue' && cl.by === id && knows(id, cl.fact, start)) lines.push(line(id, cl.text, [cl.fact]));
    const confessesNow = allMysteries.some((m) => m.revealAt === index && m.layer === 'central' && m.revealer === id && !P(id)!.shared.reliable);
    const st = c.arc.stages.findIndex((s) => s.mission === index);
    if (st >= 0 && !(st === 0 && meeting && lines.length > 2)) {
      const said = fill(c.arc.stages[st].line, ctx);
      if (confessesNow) heldBack.set(id, said);
      else lines.push(line(id, said));
    }
    // Where the arc ends, it is shown: what they do (the price, the turn), told in the mission's ending.
    // Each deed once per campaign: the k-th person on a path has the k-th deed, and a third has none. Someone who dies
    // here is shown by their last words and their death, not by a deed that has them walk away from it.
    const dyingHere = c.fate.kind === 'dies' && c.fate.mission === index;
    const samePath = craft.cast.filter((x) => x.arc.path === c.arc.path).map((x) => x.id);
    // A quiet day's ending has no wreckage in it: the arc is shown in something done on a quiet day.
    const calmDay = (mc.beat === 'quiet' || mc.beat === 'gather') && !dyingHere;
    const deed = (calmDay ? ARC_SHOWN[c.arc.path].calm : ARC_SHOWN[c.arc.path].deed)[samePath.indexOf(id)];
    if (st === 2 && deed && (c.arc.path === 'sacrifice' ? dyingHere || calmDay : !dyingHere))
      closing.push(fill(deed, { ...ctx, ...lifeOf(id), name: P(id)!.short }));
    const secret = allMysteries.find((m) => m.layer === 'character' && m.revealer === id && m.revealAt === index);
    if (secret) {
      const unmaskedHere = allMysteries.filter((m) => m.revealAt === index && m.layer === 'central').map((m) => m.revealer);
      const asker =
        presentIds.find((x) => x !== id && !unmaskedHere.includes(x) && craft.cast.find((c) => c.id === x)?.role === 'companion') ??
        (hOk && !unmaskedHere.includes(handler.id) ? handler.id : '');
      // Pushed, they push back; nobody asking, they just say it.
      if (asker) lines.push(line(asker, voiced(asker, 'push')), line(id, voiced(id, 'pushback')));
      lines.push(line(id, secret.revealText, [secret.truthFact]));
    } else if (c.secret && (factOf(c.secret)?.reveal ?? 0) > index && rng.chance(0.3)) optional(lines, id, 'deflect', 1);
    const ch = craft.choices.find((x) => x.mission === index && x.speaker === id && x !== handOverHere);
    if (ch) lines.push(line(id, ch.prompt));
    for (const sid of mc.payoffs) {
      const su = craft.setups.find((s) => s.id === sid);
      if (su && (sid === 'motif_echo' || sid.startsWith('keepsake'))) {
        const main = craft.setups.find((x) => x.id === 'motif_main');
        const ownerName = craft.cast.find((x) => (sid === 'motif_echo' ? main?.plant : su.plant)?.startsWith(`${x.short}'s`))?.short;
        if (ownerName && ownerName !== P(id)!.short) lines.push(line(id, say(CALLBACKS, { motif: su.motif, who: ownerName })));
      }
    }
    // Someone who confesses here says goodbye after the confession, not before it.
    // A death gets last words that sound like it; a goodbye for someone leaving can be lighter.
    if (goingNow && !confessesNow) lines.push(line(id, c.fate.kind === 'dies' ? say(DYING[c.voice]) || voiced(id, 'farewell') : voiced(id, 'farewell')));
    if (!lines.length) continue;
    scenes.push({
      character: id,
      mode: c.remote ? 'radio' : 'person',
      when: ch ? 'end' : goingNow || meeting || index === n - 1 ? 'midway' : 'start',
      lines,
      ...(ch ? { choice: { id: ch.id, options: ch.options.map((o) => ({ text: o.text, flag: o.flag, reply: o.reply })) } } : {}),
    });
  }
  // The handler's own secret comes out over the radio; any other admission nobody was there to make is told plainly.
  for (const my of allMysteries.filter((m) => m.layer === 'character' && m.revealAt === index)) {
    if (my.revealer === handler.id && hOk) {
      const lines: WrittenLine[] = [];
      const asker = presentIds.find((x) => craft.cast.find((c) => c.id === x)?.role === 'companion');
      if (asker) lines.push(line(asker, voiced(asker, 'push')));
      lines.push(line(handler.id, voiced(handler.id, 'pushback')), line(handler.id, my.revealText, [my.truthFact]));
      scenes.push({ character: handler.id, mode: 'radio', when: 'midway', lines });
    } else if (!scenes.some((sc) => sc.lines.some((l) => l.text === my.revealText)))
      closing.push(`${P(my.revealer)?.short ?? 'Someone'} told you, in the end: "${my.revealText}"`);
  }
  // A choice the handler puts to you.
  const hChoice = craft.choices.find((x) => x.mission === index && x.speaker === handler.id && x !== handOverHere);
  if (hChoice && hOk)
    scenes.push({
      character: handler.id,
      mode: 'radio',
      when: 'midway',
      lines: [line(handler.id, hChoice.prompt)],
      choice: { id: hChoice.id, options: hChoice.options.map((o) => ({ text: o.text, flag: o.flag, reply: o.reply })) },
    });

  // Reading a clue: the handler reacts, without saying more than they know.
  for (const cd of clueDocs.slice(0, 2)) {
    if (!hOk || !knows(handler.id, cd.fact, start)) continue;
    const r: WrittenLine[] = [];
    optional(r, handler.id, 'react', 3, [cd.fact]);
    if (r.length) scenes.push({ character: handler.id, mode: 'radio', when: 'midway', doc: cd.doc, lines: r });
  }
  // A herring cleared: the innocent explanation, from the suspect if they can say it.
  for (const my of allMysteries) {
    if (!my.herring || my.herring.cleared !== index) continue;
    const f = `${my.herring.fact}_cleared`;
    closing.push(my.herring.clearText);
    if (my.herring.suspect && canSpeak(my.herring.suspect) && beat.present.includes(my.herring.suspect) && knows(my.herring.suspect, f, start)) {
      const r: WrittenLine[] = [];
      optional(r, my.herring.suspect, 'pushback', Infinity, [f]);
      if (r.length) scenes.push({ character: my.herring.suspect, mode: 'person', when: 'midway', lines: r });
    }
  }

  // The answers given here: played in a scene or found on paper, never only told in the ending.
  const revealed = allMysteries.filter((m) => m.revealAt === index && m.layer !== 'character');
  const playedOut = new Set<string>();
  for (const my of revealed) {
    const lines: WrittenLine[] = [];
    const culpable = my.layer === 'central' && !!plan.characters.find((c) => c.id === my.revealer && !c.reliable);
    const rv = culpable && canSpeak(my.revealer, index === n - 1) ? my.revealer : '';
    // The player finds the truth first, on paper, in the hand of someone who knew (or unsigned): nobody reads it out.
    // Not the culprit's own hand (a confession is for their face), and not someone the account names: a witness who
    // knew, or an unsigned paper. Notes, logs and diaries: a paper someone kept, not a letter or a report.
    const named = (id: string) => !!P(id)?.short && my.revealText.includes(P(id)!.short);
    const author =
      [...my.knownBy, my.revealer].find((id) => !!id && !(culpable && id === my.revealer) && !named(id) && !!P(id) && knows(id, my.truthFact, start)) ?? '';
    const kind = kindFor(author, 'warning');
    const shape = shapeOf(kind);
    const date = docDate(author, [1, 12], [my.truthFact]);
    const found = addDoc(`truth_${my.id}`, {
      kind,
      title: say(TRUTH_TITLES),
      author: authorLabel(author),
      authorId: author,
      date,
      purpose: 'clue',
      essential: true,
      // A diary or a letter says why it was written; a report or a log just states it.
      text: compose(
        shape,
        author,
        [
          say(TRUTH_LEADS),
          `${say(author ? KNEW_HOW : KNEW_HOW_UNSIGNED)} ${my.revealText.replace(/^(The|A|An|Nobody|No|Nothing|There|It|Every|Everyone|Everything|All|Some|Someone|Somebody|This|That|They|What|None|Most|Half|Each|Only)\b/, (w) => w.toLowerCase())}`,
        ],
        date,
      ),
      refs: { facts: [my.truthFact], characters: author ? [author] : [], places },
    });
    if (found) playedOut.add(my.id);
    if (rv) {
      const asker =
        presentIds.find((x) => x !== rv && craft.cast.find((c) => c.id === x)?.role === 'companion') ?? (hOk && rv !== handler.id ? handler.id : '');
      // Then it is put to their face (what was found, not a summary of it), admitted, and they say why. With nobody here
      // to ask, they know what you are holding.
      if (asker) lines.push(line(asker, found ? say(CONFRONT) : `${say(ACCUSE)} ${my.revealText}`));
      else if (found) lines.push(line(rv, say(YOU_FOUND_IT)));
      lines.push(line(rv, voiced(rv, 'confess'), [my.truthFact]));
      const want = craft.cast.find((c) => c.id === rv)?.want;
      // The want is written about them; they say it about themselves.
      const mine = (w: string) =>
        fill(w, ctx)
          .replace(/they went in with/, 'I went in with')
          .replace(/leaves them behind/, 'leaves me behind')
          .replace(/of theirs/, 'of mine');
      const why = my.revealText.match(/\b(so that [^.;]+|so nobody [^.;]+|because [^.;]+)/)?.[1];
      if (why) lines.push(line(rv, say(WHY_TRUTH, { why })));
      else if (want) lines.push(line(rv, say(WHY, { want: ((w) => w.charAt(0).toLowerCase() + w.slice(1))(mine(want)) })));
      if (heldBack.has(rv)) lines.push(line(rv, heldBack.get(rv)!));
      const f = craft.cast.find((c) => c.id === rv)?.fate;
      if (handOver && handOver.target === rv) lines.push(line(canSpeak(handOver.speaker) ? handOver.speaker : rv, handOver.prompt));
      else if (f && f.kind !== 'lives' && f.mission === index)
        lines.push(line(rv, f.kind === 'dies' ? say(DYING[craft.cast.find((c) => c.id === rv)!.voice]) || voiced(rv, 'farewell') : voiced(rv, 'farewell')));
    } else if (!found && hOk) lines.push(line(handler.id, `${say(FOUND_OUT)} ${my.revealText}`));
    if (lines.some((l) => l.text.includes(my.revealText))) playedOut.add(my.id);
    const remote = rv ? !!craft.cast.find((c) => c.id === rv)?.remote : true;
    const asked = !!rv && handOver?.target === rv;
    if (asked) handOverDone = true;
    if (lines.length)
      scenes.push({
        character: rv || handler.id,
        mode: remote ? 'radio' : 'person',
        when: 'end',
        lines,
        ...(asked ? { choice: { id: handOver!.id, options: handOver!.options.map((o) => ({ text: o.text, flag: o.flag, reply: o.reply })) } } : {}),
      });
  }

  // The mission after a lie comes out, someone who heard it is still turning it over.
  for (const my of allMysteries.filter(
    (m) => m.layer === 'central' && m.revealAt === index - 1 && !!plan.characters.find((c) => c.id === m.revealer && !c.reliable),
  )) {
    const by = presentIds.find((x) => x !== my.revealer) ?? (hOk && my.revealer !== handler.id ? handler.id : '');
    // "Sat with us" only for a companion who travelled with the group; someone met face to face before the reveal, and a
    // voice on the radio (the handler, a remote voice, an antagonist heard but not yet confronted), each get their own lines.
    const liar = craft.cast.find((c) => c.id === my.revealer);
    const isAnt = my.revealer === craft.antagonist.character;
    const met =
      my.revealer !== handler.id &&
      !liar?.remote &&
      plan.beats.slice(0, index - 1).some((b, j) => b.present.includes(my.revealer) && (!isAnt || craft.missions[j]?.beat === 'confront'));
    const how =
      my.revealer === handler.id
        ? [...LIE_AFTER_RADIO, ...LIE_AFTER_HANDLER]
        : met && liar?.role === 'companion'
          ? LIE_AFTER_NEAR
          : met
            ? LIE_AFTER_MET
            : LIE_AFTER_RADIO;
    const text = by && P(my.revealer) ? say([...LIE_AFTER, ...how], { culprit: P(my.revealer)!.short }) : '';
    // Said first in their own scene, if they have one here; otherwise a scene of its own.
    const theirs = scenes.find((sc) => sc.character === by);
    if (text && theirs) theirs.lines.unshift(line(by, text));
    else if (text)
      scenes.push({
        character: by,
        mode: by === handler.id || craft.cast.find((c) => c.id === by)?.remote ? 'radio' : 'person',
        when: 'start',
        lines: [line(by, text)],
      });
  }

  // The culprit could not be asked in person: the handler puts it to you.
  if (handOverHere && !handOverDone && hOk)
    scenes.push({
      character: handler.id,
      mode: 'radio',
      when: 'end',
      lines: [line(handler.id, handOverHere.prompt)],
      choice: { id: handOverHere.id, options: handOverHere.options.map((o) => ({ text: o.text, flag: o.flag, reply: o.reply })) },
    });

  // Close: the handler (on the last night, the hope before it).
  if (hOk && index < n - 1) {
    const r: WrittenLine[] = [];
    optional(r, handler.id, mc.beat === 'gather' ? 'hope' : 'end', 1);
    if (r.length) scenes.push({ character: handler.id, mode: 'radio', when: 'end', lines: r });
  }
  // The last mission ends on someone who made it, saying so.
  if (index === n - 1) {
    const survives = (id: string) => {
      const f = craft.cast.find((c) => c.id === id)?.fate;
      return !!f && (f.kind === 'lives' || f.mission > index);
    };
    const last =
      presentIds.find((x) => craft.cast.find((c) => c.id === x)?.role === 'companion' && survives(x)) ?? (hOk && survives(handler.id) ? handler.id : '');
    // Nobody of the company left: anyone here who lives, or the voice on the {comms}.
    const anyone = last || presentIds.find(survives) || (hOk ? handler.id : '');
    if (anyone) {
      // Not one closing line: the ones still standing answer each other, and the voice on the {comms} has the last word.
      const answer = presentIds.find((x) => x !== anyone && x !== handler.id && survives(x) && canSpeak(x)) ?? '';
      const voices = [anyone, answer, hOk && anyone !== handler.id && survives(handler.id) ? handler.id : ''].filter(Boolean);
      voices.forEach((id) => {
        const text = say(LAST_WORDS[P(id)!.voice], {}, 1);
        const remote = id === handler.id || !!craft.cast.find((c) => c.id === id)?.remote;
        if (text) scenes.push({ character: id, mode: remote ? 'radio' : 'person', when: 'end', lines: [line(id, text)] });
      });
    }
    // And it has a middle: if nobody spoke while it happened, someone with you does now.
    if (!scenes.some((sc) => sc.when === 'midway')) {
      const mid = presentIds.find((x) => craft.cast.find((c) => c.id === x)?.role === 'companion') ?? presentIds[0] ?? (hOk ? handler.id : '');
      if (mid) {
        const remote = mid === handler.id || !!craft.cast.find((c) => c.id === mid)?.remote;
        scenes.push({ character: mid, mode: remote ? 'radio' : 'person', when: 'midway', lines: [line(mid, voiced(mid, 'dread'))] });
      }
    }
  }

  // ------------------------------------------------------------ intro
  const intro: MissionStory['intro'] = [];
  const act = craft.acts[beat.chapter];
  const prevHook = index > 0 ? (craft.missions[index - 1]?.hook ?? '') : '';
  // The intro does not repeat five words of the last ending (names aside), whichever wording of a line comes up.
  const prevEnd = index > 0 ? (ENDS.get(craft)?.get(index - 1) ?? '') : '';
  const unnamed = (t: string) => t.replace(/\b[A-Z][a-z']+\b/g, ' ');
  const clash = (t: string) => sharesRun(t, prevHook, 4) || (!!prevEnd && sharesRun(unnamed(t), unnamed(prevEnd), 5));
  const situations = SITUATIONS[mc.beat].filter((l) => !clash(fill(l, ctx)));
  const picked = turn(situations.length ? situations : SITUATIONS[mc.beat], `s|${mc.beat}`, sameBeat);
  const wordings = (pool: readonly string[]) => pool.flatMap((l) => [0, 1, 2, 3, 4, 5].map((k) => fill(l, k ? { ...ctx, _v: `${ctx._v ?? ''}|${k}` } : ctx)));
  // VOICE-1: a place's own name can be four words ("the House of Aresh"), so every wording naming it can trip the strict
  // check against the hook; then one that repeats neither the hook nor the ending (names aside, five words) is used,
  // never the echo itself.
  const echoes = (t: string) => sharesRun(unnamed(t), unnamed(prevHook), 5) || (!!prevEnd && sharesRun(unnamed(t), unnamed(prevEnd), 5));
  const situation = !clash(picked)
    ? picked
    : (wordings(SITUATIONS[mc.beat]).find((t) => !clash(t)) ?? (echoes(picked) ? wordings(SITUATIONS[mc.beat]).find((t) => !echoes(t)) : undefined) ?? picked);
  // Why this mission: what is lost if nobody goes.
  const reason = phr.pick(REASONS[type] ?? REASONS.recon, objCtx);
  if (index === 0) {
    intro.push({ title: plan.title, text: plan.premise });
    intro.push({ title: mc.title, text: para(situation, reason, ...narration) });
  } else {
    if (act && act.from === index && craft.acts.length > 1) {
      const own = act.question !== craft.question && !craft.acts.slice(0, beat.chapter).some((a) => a.question === act.question);
      intro.push({ title: act.name, text: own ? act.question : `Part ${beat.chapter + 1} of ${craft.acts.length}.` });
    }
    const companions = (i: number) =>
      plan.beats[i].present.filter((id) => craft.cast.some((c) => c.id === id && c.role === 'companion' && (c.fate.kind === 'lives' || c.fate.mission >= i)));
    const company = companions(index).map((id) => P(id)!.short);
    const sameAsBefore = companions(index - 1).join() === companions(index).join();
    intro.push({
      title: mc.title,
      text: para(
        prevPlace === placeName
          ? [
              say(
                [
                  'You are still at {place}.',
                  '[You have not left {place}. It has not finished with you|{place} again. It is not done with you yet|You never got clear of {place}, and now you know why].',
                  '[Still {place}. It feels bigger than it did|Still {place}. It has changed since this morning|Still at {place}, and it feels less like shelter now].',
                ],
                {},
                2,
              ),
            ].map((t) => (t && !clash(t) ? t : `You are still at ${placeName}.`))[0]
          : turn(TRANSITIONS[beat.transition], `t|${beat.transition}`, sameTransition),
        situation,
        reason,
        company.length && !sameAsBefore
          ? say(
              company.length > 1
                ? ['{who} are with you this time.', '{who} came too.', 'You are not alone this time: {who} insisted on coming.']
                : [
                    '{who} is with you this time.',
                    '{who} came too.',
                    'You are not alone this time: {who} insisted on coming.',
                    '{who} walks beside you, saying nothing much.',
                  ],
              { who: company.join(' and ') },
              2,
            )
          : '',
        ...narration,
      ),
    });
  }

  // ------------------------------------------------------------ ending
  let endingText: string;
  // Sentences anybody has said aloud in an earlier mission (choice-dependent lines included).
  const spokenBefore = (t: string) => longSentences(t).some((x) => (SAID.get(craft)?.get(`*|${x}`) ?? Infinity) < index);
  const endingVariants: NonNullable<MissionStory['endingVariants']> = [];
  const nm = (id: string) => P(id)?.short ?? id;
  if (index < n - 1) {
    const lost = mc.deaths.length
      ? fill(
          `${mc.deaths.map(nm).join(' and ')} [did not come back|is not coming back|was left where they fell|is one more name lost since {disaster}|did not make it back|stayed where they fell, and you could not stop|will not be coming home].`,
          ctx,
        )
      : '';
    const gone = mc.departs.length ? fill(`${mc.departs.map(nm).join(' and ')} [went another way|took a different road|left before the end of it].`, ctx) : '';
    endingText = para(
      turn(
        RESULTS[mc.beat].filter((t) => !sameDayNext || !/\btomorrow\b/i.test(t)),
        `r|${mc.beat}`,
        sameBeat,
      ),
      ...closing,
      lost,
      gone,
      ...revealed.filter((m) => !playedOut.has(m.id)).map((m) => m.revealText),
      sameDayNext
        ? mc.hook
            .replace(/\bTomorrow\b/g, 'Soon')
            .replace(/\btomorrow\b/g, 'soon')
            .replace(/ Sleep on it, if you can\./, '')
        : mc.hook,
    );
  } else {
    endingText = para(...closing, finalEnding(plan, ctx, new Rng(hashString(`end|${craft.seed}`)), P, lifeOf, undefined, spokenBefore));
    const lastChoice = craft.choices[craft.choices.length - 1];
    if (lastChoice)
      lastChoice.options.forEach((o, k) =>
        endingVariants.push({
          when: { flag: o.flag, on: true },
          text: para(
            ...closing,
            finalEnding(plan, ctx, new Rng(hashString(`end|${craft.seed}`)), P, lifeOf, { choice: lastChoice, option: k as 0 | 1 }, spokenBefore),
          ),
        }),
      );
  }

  // Nobody says the same thing twice in one campaign: a line someone said in an earlier mission is left out (a clue is
  // kept), and a scene with nothing new in it (and no choice) is left out with it.
  // Missions are written in order from the first (writeAll), so what is recorded for this mission or later is left over
  // from an earlier attempt or an earlier write of the campaign: forget it.
  const saidBefore = SAID.get(craft) ?? new Map<string, number>();
  SAID.set(craft, saidBefore);
  for (const [k, at] of saidBefore) if (at >= index) saidBefore.delete(k);
  const keyOf = (l: WrittenLine) => `${l.speaker}|${l.text}`;
  const carriesClue = (l: WrittenLine) => !!l.refs?.facts?.length && !pooled.has(l);
  // Nobody says the same sentence twice in a campaign: not in an earlier mission, not earlier in this one. Lines that
  // depend on a choice (alternatives) and lines that carry a clue are kept.
  const sentKeys = (l: WrittenLine) => longSentences(l.text).map((x) => `${l.speaker}|s|${x}`);
  const stale = new Set<WrittenLine>();
  const seenNow = new Set<string>();
  for (const sc of scenes)
    for (const l of sc.lines) {
      if (!l.speaker || l.when) continue;
      const keys = sentKeys(l);
      if (carriesClue(l)) {
        for (const x of keys) seenNow.add(x);
        continue;
      }
      const whole = l.text.split(/\s+/).length >= 3 && (saidBefore.get(keyOf(l)) ?? index) < index;
      if (whole || keys.some((x) => (saidBefore.get(x) ?? index) < index || seenNow.has(x))) stale.add(l);
      else for (const x of keys) seenNow.add(x);
    }
  for (let k = scenes.length - 1; k >= 0; k--) {
    const sc = scenes[k];
    const fresh = sc.lines.filter((l) => !stale.has(l));
    if (fresh.length) sc.lines = fresh;
    else if (!sc.choice) scenes.splice(k, 1);
  }
  for (const sc of scenes)
    for (const l of sc.lines) {
      if (!l.speaker) continue;
      for (const x of [keyOf(l), ...(l.when ? [] : sentKeys(l)), ...longSentences(l.text).map((y) => `*|${y}`)])
        if ((saidBefore.get(x) ?? Infinity) > index) saidBefore.set(x, index);
    }

  if (!ENDS.has(craft)) ENDS.set(craft, new Map());
  ENDS.get(craft)!.set(index, endingText);

  return {
    missionId: outline?.id ?? `mission_${index + 1}`,
    intro,
    objective,
    documents,
    scenes,
    ending: { title: index === n - 1 ? plan.title : mc.title, text: endingText },
    transition: index < n - 1 ? mc.hook : '',
    objectives,
    ...(endingVariants.length ? { endingVariants } : {}),
  };
}

/** The campaign's ending: the answer, what became of everyone, the planted detail, the first place, the final image. */
function finalEnding(
  plan: StoryPlanX,
  ctx: Ctx,
  rng: Rng,
  P: (id: string) => Person | undefined,
  life: (id: string) => Ctx,
  v?: { choice: StoryChoice; option: 0 | 1 },
  spokenBefore: (text: string) => boolean = () => false,
): string {
  const craft = plan.craft;
  const n = craft.length;
  const alive = (id: string) => {
    const c = craft.cast.find((x) => x.id === id);
    return !!c && (c.fate.kind === 'lives' || c.fate.mission >= n);
  };
  // The person the last choice leaves beside you, or not.
  const who = v ? [v.choice.speaker, v.choice.target ?? ''].find((id) => id && alive(id)) : undefined;
  const whoName = who ? (P(who)?.short ?? '') : '';
  // An echo somebody already said aloud is not quoted again: it is only told.
  const quoted = !!v && !spokenBefore(v.choice.echoes[v.option]);
  const happened = v
    ? para(
        v.choice.options[v.option].consequence,
        !quoted
          ? fill(
              rng.pick(
                whoName
                  ? [
                      '{who} does not bring it up again, and neither do you.',
                      'Nobody needs to say it twice. {who} nods to you once, and that is all.',
                      'You both know what was decided there. {who} leaves it at that.',
                    ]
                  : ['Nobody brings it up again.', 'People stop talking about it, after a while.', 'Nobody says it out loud any more.'],
              ),
              { who: whoName },
            )
          : whoName && v.choice.speaker === who
            ? fill(
                rng.pick([
                  '{who} says it once, on the way out: "{echo}"',
                  'On the way out, {who} says only: "{echo}"',
                  '{who} puts it into words just once: "{echo}"',
                ]),
                {
                  who: whoName,
                  echo: v.choice.echoes[v.option],
                },
              )
            : `People still say it, afterwards: "${v.choice.echoes[v.option]}"`,
      )
    : '';
  const left = !whoName
    ? ''
    : v!.option === 0
      ? fill(
          rng.pick([
            '[{who} is beside you at the end. {who} did not have to be|{who} is beside you at the end, by choice|{who} stays at your side to the end, unasked].',
            '{who} walks out of {place} with you. [Neither of you says much|You do not need to talk|Neither of you looks back].',
            'At the end it is {who} beside you, the way it was through the worst of {disaster}.',
          ]),
          { ...ctx, who: whoName },
        )
      : fill(
          rng.pick([
            '{who} is not beside you at the end. [{who} stayed at {place} to deal with what that choice left behind, and you let them|{who} stayed behind at {place}, to answer for that choice|{who} would not leave {place} after that choice, and you did not argue].',
            '{who} stays at {place}. [Someone has to live with what was decided there, and {who} chose to|Somebody has to see the choice through, and {who} does|{who} means to make that choice come out right].',
            "[You leave {who} at {place}, by {who}'s own choice. You look back once|{who} waves you off from {place} and turns back to the work|The last you see of {who} is at {place}, already busy].",
          ]),
          { ...ctx, who: whoName },
        );
  const central = craft.mysteries.find((m) => m.layer === 'central') as CraftMystery | undefined;
  // What became of the one behind it, first: the antagonist's end is part of the ending.
  const ant = craft.antagonist.character ? craft.cast.find((c) => c.id === craft.antagonist.character) : undefined;
  const antName = ant ? (P(ant.id)?.short ?? ant.short) : '';
  const antLine = !ant
    ? ''
    : ant.fate.kind === 'dies'
      ? ant.fate.mission === n - 1
        ? fill(
            `${antName} [did not come out of {place}. Nobody went back to look|stayed inside {place} when it fell|is under what is left of {place}|was never found in what is left of {place}|went into the dark of {place} and stayed there|was the last thing {disaster} took|went down with {place}, and the rest of {threat} scattered].`,
            ctx,
          )
        : fill(
            `${antName} is gone. [Nobody says the name now, which is its own kind of answer|The name has stopped coming up|People have started to forget the name, on purpose].`,
            ctx,
          )
      : ant.fate.kind === 'leaves'
        ? fill(
            `${antName} [walked away into what is left, and nobody followed|took the road out, and nobody went after|is somewhere out there now, alone].`,
            ctx,
          )
        : `${antName} is still out there, still sure of being right.`;
  const fates = craft.cast
    // The people the choice was about are told by the choice, not again by the list.
    .filter((c) => c.role !== 'handler' && c.id !== ant?.id && !c.id.startsWith('guest') && c.id !== who && c.id !== v?.choice.target)
    .map((c) => {
      const p = P(c.id);
      if (!p) return '';
      if (c.fate.kind === 'dies') return c.fate.mission === craft.length - 1 ? `${p.short} stayed behind so the rest of you could get out.` : '';
      if (c.fate.kind === 'leaves')
        return fill(
          `${p.short} [was last seen on the road out|left at first light, with a pack and no goodbye|took the long road out, and wrote once|packed in the night and was gone by breakfast|went looking for somewhere quieter|walked away from {disaster} and did not look back|went to find whatever {disaster} left of home].`,
          ctx,
        );
      // Someone whose arc ended in this last mission has just been seen doing it.
      if (c.arc.stages[2]?.mission === craft.length - 1) return '';
      // How they are at the end, shown in what they do: never the arc's own summary.
      return fill(rng.pick(ARC_SHOWN[c.arc.path].after), { ...ctx, ...life(c.id), name: p.short });
    })
    .filter(Boolean)
    .slice(0, 3);
  if (antLine && ant?.id !== v?.choice.target) fates.unshift(antLine);
  const lost = craft.cast
    .filter((c) => c.fate.kind === 'dies' && c.fate.mission < craft.length - 1 && c.role !== 'antagonist')
    .map((c) => P(c.id)?.short ?? c.short);
  if (lost.length)
    fates.push(
      fill(
        `[You think of|You miss|You keep a place for] ${lost.length > 1 ? `${lost.slice(0, -1).join(', ')} and ${lost[lost.length - 1]}` : lost[0]}, [who did not see this|who should have been here|who did not get this far|who lived through {disaster} and not through this|who would have liked to see this].`,
        ctx,
      ),
    );
  const motif = craft.setups.find((s) => s.id === 'motif_main');
  const owner = craft.cast.find((c) => motif?.plant.startsWith(`${c.short}'s`));
  const motifLine = motif
    ? fill(
        rng.pick([
          `You think of {motif}${owner ? `, ${P(owner.id)?.short ?? owner.short}'s` : ''}. [You noticed it on the first days without knowing why. Now you know|It meant nothing to you then. It means a great deal now|You did not know what it was worth when you first saw it].`,
          `At the end someone presses {motif}${owner ? `, ${P(owner.id)?.short ?? owner.short}'s,` : ''} into your hand. It weighs nothing. You carry it anyway.`,
          `{Motif}${owner ? `, ${P(owner.id)?.short ?? owner.short}'s,` : ''} turns up in the last of the packing, and it goes with you. [Some things are worth more than they look|It is small, and it outlasted {disaster}|You will keep it longer than you keep the memory of {disaster}].`,
        ]),
        ctx,
      )
    : '';
  const first =
    craft.ending.kind === 'circular'
      ? fill('You end where you started, at {place0}, and it is not the same place.', ctx)
      : fill(
          [
            '[You think about {place0}, and the first day, and how little you knew|{place0} feels like a long time ago|You were someone else at {place0}].',
            'Somewhere behind you is {place0}, where this started. You were someone else there.',
            "[You remember arriving at {place0}, and thinking it would take a day or two|At {place0} you thought this would be quick|You think of the first night at {place0}, and almost laugh|The first night at {place0} seems like someone else's story|On the way in to {place0}, you had a plan. You almost smile at it].",
            'It started at {place0}. It is hard now to remember what you expected.',
          ][hashString(craft.seed) % 4],
          ctx,
        );
  const closes = ENDINGS[craft.ending.kind].close;
  const closeAt = rng.int(0, closes.length - 1) + (v?.option === 1 ? 1 : 0);
  const close = fill(closes[closeAt % closes.length], ctx);
  const answer = central && central.revealAt === craft.length - 1 ? central.revealText : '';
  // The second answer ends on a different image of the same ending.
  const keep = String(ctx.motif ?? '').toLowerCase();
  const images = ENDINGS[craft.ending.kind].image
    .map((x) => fill(x, ctx))
    .filter((x) => x !== craft.ending.image && !(motifLine && keep && x.toLowerCase().includes(keep)));
  const image = v?.option === 1 && images.length ? images[0] : craft.ending.image;
  return para(answer, central?.consequence ?? '', fill(happened, ctx), fill(left, ctx), ...fates, craft.player.payoff ?? '', motifLine, first, image, close);
}
