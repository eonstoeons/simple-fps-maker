/**
 * Phase B (spec §41): building the maps. For each mission, in order: its written story → a mission brief → the map
 * generator (which places the documents, the people, the ending and the objective) → the story the brief cannot
 * carry (the intro card, radio voices, choices and what they change, document kinds, extra objectives, other
 * endings) → the project. Then one episode per chapter, and one campaign over them.
 *
 * Ids made here are stable from the mission (seq_c_, dlg_c_, spk_c_, evt_c_…), so building a mission again replaces
 * its story items instead of adding new ones.
 */
import { KEEP_ALL, newCampaign, newEpisode } from '../campaign';
import { EMPTY_CELL, defaultEnvironment } from '../defaults';
import type { Dialogue, DialogueChoice, DialogueLine, Speaker } from '../dialogue';
import { DOC_KINDS, emptyLevelStory, type EventAction, type GameEvent, type Objective, type StorySequence } from '../story';
import type { Difficulty, Level, Project } from '../types';
import type { BriefCharacter, BriefDocument, MissionBrief } from '../generator/brief';
import { hashString } from '../../music/rng';
import { idPart } from '../generator/briefing';
import { creatureIdsIn, themeById, themeKit } from '../generator/catalog';
import { eraOfTech, type ArmsEra } from '../generator/eraArms';
import { DEFAULT_CONTEXT, generateMap, nextCode, type GenContext, type GenOptions, type GenResult } from '../generator';
import { addGenerated } from '../generator/project';
import { placeKindById } from '../generator/places';
import { checkPlayable } from '../playable';
import { settleCheckpoints } from '../checkpointgen';
import { writeAll } from './bible';
import { formatMoment } from './calendar';
import { allProvides } from './compat';
import { auditCampaign } from './continuity';
import { STORY, type StoryFns } from './storyEntry';
import { GAMEPLAY_PLAN, gameplayStory } from './gameplay';
import { normalizeSettings } from './settings';
import { characterVoice, voiceSpec, VOICE_VARIANTS } from '../voices';
import type { Bible, CampaignPlanRecord, CampaignSettings, Finding, FlagCheck, MissionStory, WrittenScene } from './types';

const LADDER: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

/**
 * A short key for one campaign (from its settings), put in front of every story id it makes (missions, people), so two
 * campaigns in one project never share a document, a speaker or a dialogue. The same campaign built again keeps it.
 */
export function campaignKey(b: Bible): string {
  // (The narrator is left out: it changes how the story is read, not the campaign; without one this is as before.)
  return `k${hashString(JSON.stringify({ ...b.settings, narrator: undefined })).toString(36)}`;
}

/**
 * VOICE: the campaign's narrator voice (its Narrator setting), or null for none. 'auto' narrates a story-rich campaign
 * only (Story at least half), female or male from the seed; which voice of the kind is from the seed too.
 */
export function narratorOf(b: Bible): string | null {
  const n = b.settings.narrator;
  // GAMEPLAY: nothing to narrate in a gameplay-only campaign.
  if (!n || b.settings.gameplayOnly) return null;
  const h = hashString(`${b.settings.seed}|narrator`);
  if (n === 'auto') return b.settings.story >= 0.5 ? voiceSpec(h % 2 === 0 ? 'female' : 'male', (h >>> 1) % VOICE_VARIANTS) : null;
  return voiceSpec(n, h % VOICE_VARIANTS);
}
/**
 * The id of the plan made from these choices (the record's id once built). The same choices and seed give the same
 * id even when the originality check had to plan again with another seed stream, so planning them again is not
 * compared with itself (and comes out the same), while other campaigns in the project still steer it.
 */
export function planIdFor(settings: Partial<CampaignSettings>): string {
  return `cgp_k${hashString(JSON.stringify({ ...normalizeSettings(settings), narrator: undefined })).toString(36)}`;
}

const missionKey = (b: Bible, index: number) => `${campaignKey(b)}_${b.outline[index].id}`;
const personKey = (b: Bible, id: string) => `${campaignKey(b)}_${id}`;

/** Creature ids for a mission: the map theme's creatures of the tiers the threat has reached (none the description left out). */
function enemiesFor(theme: string, tiers: readonly string[], avoid: ReadonlySet<string> = new Set()): string[] {
  const t = themeById(theme);
  if (!t) return [];
  const kit = themeKit(t);
  const ids = [...kit.foes, ...(tiers.includes('boss') ? kit.bosses : [])].filter((f) => tiers.includes(f.tier) && !avoid.has(f.id)).map((f) => f.id);
  return [...new Set(ids)];
}

/** DESC: the creature ids a description leaves out and asks for (empty without a description: nothing changes). */
export function enemyWishes(b: Bible): { avoid: string[]; prefer: string[] } {
  const e = b.settings.brief?.enemies;
  if (!e) return { avoid: [], prefer: [] };
  const had = WISHES.get(b);
  if (had) return had;
  const avoid = e.avoid.length ? creatureIdsIn(e.avoid) : [];
  let prefer = e.prefer.length ? creatureIdsIn(e.prefer).filter((id) => !avoid.includes(id)) : [];
  // "Five kinds of enemy": the campaign's first kinds (those asked for first, then in the order the missions meet them).
  if (e.kinds) {
    const seen: string[] = [];
    const notBoss = (id: string) => !/^boss/.test(id);
    for (const id of prefer) if (!seen.includes(id) && notBoss(id)) seen.push(id);
    if (!prefer.length)
      for (let i = 0; i < b.outline.length; i++)
        for (const id of enemiesFor(placeTheme(b, i), b.outline[i].tiers.filter((t) => t !== 'boss'), new Set(avoid))) if (!seen.includes(id)) seen.push(id);
    prefer = seen.slice(0, e.kinds);
  }
  const out = { avoid, prefer };
  WISHES.set(b, out);
  return out;
}
const WISHES = new WeakMap<Bible, { avoid: string[]; prefer: string[] }>();

/**
 * ERA: the weapons era of a campaign's maps: the description's ("no guns": old; "modern weapons": modern), else the
 * world's technology. A campaign mixing two genres asked for the mix, so nothing is filtered then.
 */
export function campaignArmsEra(b: Bible): ArmsEra | undefined {
  const asked = b.settings.brief?.weapons?.era;
  if (asked) return asked === 'old' ? 'old' : 'modern';
  if (b.settings.genre2) return undefined;
  const era = eraOfTech(b.world.tech?.level);
  return era === 'modern' ? undefined : era;
}

/** The map theme of a mission's place (its place kind's theme, which the generator knows). */
export function placeTheme(b: Bible, index: number): string {
  const p = b.world.places.find((x) => x.id === b.outline[index].place)!;
  return placeKindById(p.kind)?.theme ?? p.theme;
}

/** The brief the map generator gets for a mission. */
export function missionBrief(b: Bible, index: number, st: MissionStory): MissionBrief {
  const m = b.outline[index];
  const p = b.world.places.find((x) => x.id === m.place)!;
  const chars = new Map(b.plan.characters.map((c) => [c.id, c]));
  const documents: BriefDocument[] = st.documents.map((d) => ({
    id: d.id,
    title: d.title,
    text: d.text,
    author: d.author,
    date: formatMoment(b.world.calendar, d.date),
    essential: d.essential,
  }));
  // People met in person: their plain lines (those for a choice or a flag are added after, by build).
  const characters: BriefCharacter[] = [];
  for (const sc of st.scenes) {
    if (sc.mode !== 'person' || sc.doc) continue;
    const c = chars.get(sc.character);
    if (!c || characters.some((x) => x.id === personKey(b, c.id))) continue;
    const hostile = !!b.world.factions.find((f) => f.id === c.faction)?.hostile;
    characters.push({ id: personKey(b, c.id), name: c.name, role: c.role, friendly: !hostile, lines: sc.lines.filter((l) => !l.when).map((l) => l.text) });
  }
  return {
    missionId: missionKey(b, index),
    title: m.edits?.title ?? m.title,
    place: `${p.what}: ${p.name}`,
    placeKind: p.kind,
    spaces: p.spaces,
    condition: m.condition,
    atmosphere: m.atmosphere,
    landmark: p.landmark,
    objective: st.objective,
    enemies: enemiesFor(placeTheme(b, index), m.tiers, new Set(enemyWishes(b).avoid)),
    ...(enemyWishes(b).avoid.length ? { avoidFoes: enemyWishes(b).avoid } : {}),
    ...(enemyWishes(b).prefer.length ? { preferFoes: enemyWishes(b).prefer } : {}),
    combat: m.combat,
    exploration: m.exploration,
    documents,
    characters,
    ending: [st.ending.text, st.transition].filter(Boolean).join('\n\n'),
    ...(narratorOf(b) ? { narrator: narratorOf(b)! } : {}),
  };
}

/**
 * GAMEPLAY: a mission's map code. A return visit to a place shares the place's code (the same map, met again in the
 * story); a gameplay-only campaign has no story to return to, so every map gets its own layout instead.
 */
export function gameplayCode(b: Bible, index: number): string {
  const m = b.outline[index];
  if (!b.settings.gameplayOnly || !b.outline.slice(0, index).some((x) => x.code === m.code)) return m.code;
  return nextCode(m.code, 100 + index);
}

/** The generator's settings for a mission. */
export function missionOptions(b: Bible, index: number, brief: MissionBrief): Partial<GenOptions> {
  const m = b.outline[index];
  const p = b.world.places.find((x) => x.id === m.place)!;
  const n = b.outline.length;
  const step = n > 1 ? index / (n - 1) : 0;
  const start = Math.max(0, LADDER.indexOf(b.settings.difficulty));
  const theme = placeTheme(b, index);
  return {
    mode: 'campaign',
    theme,
    setting: (placeKindById(p.kind)?.settings ?? []).includes(p.setting) ? p.setting : 'random',
    size: b.settings.mapSize,
    complexity: Math.min(5, 2 + Math.floor(step * 2.5) + (m.boss ? 1 : 0)),
    difficulty: LADDER[Math.min(LADDER.length - 1, start + (step > 0.66 ? 1 : 0))],
    weapons: 'theme',
    mixIn: p.mix && p.mix !== theme ? p.mix : null,
    boss: m.boss,
    code: gameplayCode(b, index),
    music: true,
    place: p.kind,
    brief,
    // CKGEN: the campaign's checkpoints choice (Normal unless changed).
    ...(b.settings.checkpoints ? { checkpoints: b.settings.checkpoints } : {}),
    // DENS: the campaign's enemy density (Normal unless changed).
    ...(b.settings.enemyDensity ? { enemyDensity: b.settings.enemyDensity } : {}),
    // PWR: the campaign's Power-ups choice (off unless turned on).
    ...(b.settings.powerups ? { powerups: b.settings.powerups } : {}),
    // ERA: weapons of the world's era (an old world's maps hand out no guns), the world's own theme's when the place has none.
    ...(campaignArmsEra(b)
      ? { armsEra: campaignArmsEra(b), armsTheme: themeById(b.world.primary) ? b.world.primary : undefined, ...(b.settings.brief?.weapons?.era ? { armsEraStrict: true } : {}) }
      : {}),
    // DESC: weapons that grow stronger through the campaign: basic ones first, the strongest only in the last missions.
    // GAMEPLAY: a gameplay-only campaign of three or more maps always does (owner, 2026-12-11: "middle maps introduce
    // ... additional weapons"): the arsenal grows map by map.
    ...((b.settings.brief?.weapons?.progression && n > 1) || (b.settings.gameplayOnly && n > 2) ? { armsTierCap: Math.min(5, 2 + Math.round(step * 3)) } : {}),
  };
}

const lineId = (mission: string, scene: string, k: string | number) => `lin_c_${mission}_${scene}_${k}`;
const cond = (w: FlagCheck | undefined) => (w ? ({ if: w.on ? 'flag' : 'no_flag', flag: w.flag } as const) : null);

/** A scene as dialogue lines: its lines (with their conditions), then its choice and a reply per option. */
function sceneLines(mission: string, sceneKey: string, sc: WrittenScene, speakerOf: (id: string) => string | null): DialogueLine[] {
  const lines: DialogueLine[] = sc.lines.map((l, j) => ({
    id: lineId(mission, sceneKey, j),
    speaker: l.speaker ? speakerOf(l.speaker) : null,
    text: l.text.slice(0, 400),
    audio: null,
    voiced: true,
    when: cond(l.when),
    set: [],
    actions: [],
    choices: [],
    next: 'next',
  }));
  if (sc.choice && sc.choice.options.length && lines.length) {
    const replies: DialogueLine[] = sc.choice.options.map((o, j) => ({
      id: lineId(mission, sceneKey, `r${j}`),
      speaker: speakerOf(sc.character),
      text: o.reply.slice(0, 400),
      audio: null,
      voiced: true,
      when: null,
      set: [],
      actions: [],
      choices: [],
      next: 'end',
    }));
    const choices: DialogueChoice[] = sc.choice.options.map((o, j) => ({
      id: `chc_c_${mission}_${sceneKey}_${j}`,
      text: o.text.slice(0, 200),
      goto: replies[j].id,
      when: null,
      set: [{ flag: o.flag, on: true }],
      actions: [],
    }));
    // The choice goes on the last line always said (a conditional last line might be skipped).
    const host = [...lines].reverse().find((l) => !l.when) ?? lines[lines.length - 1];
    host.choices = choices;
    host.next = 'end';
    const at = lines.indexOf(host);
    lines.splice(at + 1, 0, ...replies);
  }
  return lines;
}

/** How word reaches the player from far away: radio, else the best the world has (spec §52: nothing out of its era). */
export type Carrier = 'radio' | 'telegram' | 'letter' | 'runner';
// REP (owner, 2026-12-09: "the campaign generator … seems to repeat a lot of the same phrasing"): each way has several
// phrasings, taken in turn through the campaign (carrierLine: by 11 a mission, which shares no factor with 5, 6 or 7, so
// every phrasing comes once before any comes again), so the same words do not come every mission.
const CARRIER: Record<Carrier, { word: string; start: ((name: string) => string)[]; later: ((name: string) => string)[] }> = {
  radio: { word: 'radio', start: [() => ''], later: [() => ''] },
  telegram: {
    word: 'telegram',
    start: [
      (n) => `A telegram from ${n} is waiting for you.`,
      (n) => `There is a telegram for you, from ${n}.`,
      (n) => `The telegraph clerk hands you a telegram form with ${n}'s name at the bottom.`,
      (n) => `A telegram from ${n} got here before you did.`,
      (n) => `${n} has wired ahead. The telegram is waiting.`,
      (n) => `Word from ${n} is waiting for you, in a telegram.`,
      (n) => `The wire office has kept a telegram back for you. It is from ${n}.`,
    ],
    later: [
      (n) => `A runner catches up with you, a telegram from ${n} in hand.`,
      (n) => `A telegram from ${n} reaches you on the way.`,
      (n) => `Someone has run a telegram out to you. It is from ${n}.`,
      (n) => `A folded telegram is pressed into your hand. ${n} sent it.`,
      (n) => `A boy on a bicycle finds you with a telegram from ${n}.`,
      (n) => `${n} has wired, and the telegram catches up with you here.`,
      (n) => `The telegram from ${n} finds you halfway in.`,
    ],
  },
  letter: {
    word: 'letter',
    start: [
      (n) => `A letter from ${n} was left for you.`,
      (n) => `There is a letter waiting, in ${n}'s hand.`,
      (n) => `Someone has left a letter for you. It is from ${n}.`,
      (n) => `A sealed letter from ${n} is waiting where you stop.`,
      (n) => `${n} has written ahead. The letter is waiting.`,
      (n) => `A letter in ${n}'s writing was left where you would find it.`,
    ],
    later: [
      (n) => `A messenger finds you with a letter from ${n}.`,
      (n) => `A letter from ${n} catches up with you.`,
      (n) => `A rider brings a letter from ${n}.`,
      (n) => `A folded letter reaches you on the way. It is from ${n}.`,
      (n) => `Someone presses a letter into your hand: ${n} has written.`,
      (n) => `A letter from ${n} is handed to you, the seal still warm from someone's pocket.`,
    ],
  },
  runner: {
    word: 'message',
    start: [
      (n) => `A runner is waiting for you with word from ${n}.`,
      (n) => `Word from ${n} is waiting for you, carried by a runner.`,
      (n) => `A runner has been waiting for you. ${n} sent them.`,
      (n) => `Someone sent by ${n} is waiting, with a message for you.`,
      (n) => `${n} has sent word ahead with a runner.`,
    ],
    later: [
      (n) => `A runner finds you, out of breath, with word from ${n}.`,
      (n) => `Someone catches up with you, sent by ${n}.`,
      (n) => `A runner reaches you with a message from ${n}.`,
      (n) => `Word from ${n} catches up with you, carried at a run.`,
      (n) => `A messenger, still breathing hard, brings word from ${n}.`,
    ],
  },
};

export function carrierOf(b: Bible): Carrier {
  const tags = allProvides(b.world);
  return tags.has('radio') ? 'radio' : tags.has('telegraph') ? 'telegram' : tags.has('writing') ? 'letter' : 'runner';
}

/**
 * The narrator's line that says how a distant scene's words came, before them: the phrasing taken in turn by `turn`
 * (the mission and the scene, offset by the campaign), so the next missions say it differently.
 */
function carrierLine(id: string, carrier: Carrier, sc: WrittenScene, name: string, turn: number): DialogueLine {
  const c = CARRIER[carrier];
  const pool = sc.when === 'start' ? c.start : c.later;
  return {
    id,
    speaker: null,
    text: pool[((turn % pool.length) + pool.length) % pool.length](name).slice(0, 400),
    audio: null,
    voiced: true,
    when: null,
    set: [],
    actions: [],
    choices: [],
    next: 'next',
  };
}

/** Add the story the brief cannot carry to a generated map that is already in the project. */
function addStory(project: Project, b: Bible, index: number, st: MissionStory, levelId: string): Project {
  const m = b.outline[index];
  const mid = idPart(missionKey(b, index));
  const chars = new Map(b.plan.characters.map((c) => [c.id, c]));
  const p = b.world.places.find((x) => x.id === m.place)!;
  const level0 = project.levels.find((l) => l.id === levelId)!;
  const things = level0.floors.flatMap((f) => f.things);
  const docId = (d: string) => `doc_b_${mid}_${idPart(d)}`;
  const noteOf = (d: string) => things.find((t) => t.props.doc === docId(d));
  const sequences: StorySequence[] = [];
  const dialogues: Dialogue[] = [];
  const speakers: Speaker[] = [];
  const events: GameEvent[] = [];
  // A distant voice: a radio where the world has radio; before radios the same words come by telegram, by letter
  // or by a runner, and the scene says so first.
  const carrier = carrierOf(b);
  // (Where the campaign starts in the courier phrasings: from its seed, so campaigns differ too.)
  const turnBase = [...String(b.settings.seed || b.plan.title)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7) % 97;
  const speakerOf = (id: string, distant: boolean): string | null => {
    const radio = distant && carrier === 'radio';
    const c = chars.get(id);
    if (!c) return null;
    const sid = !distant ? `spk_b_${idPart(personKey(b, c.id))}` : radio ? `spk_c_r_${idPart(personKey(b, c.id))}` : `spk_c_m_${idPart(personKey(b, c.id))}`;
    if (!speakers.some((s) => s.id === sid) && !project.story.speakers.some((s) => s.id === sid))
      speakers.push({
        id: sid,
        name: (distant && !radio ? `${c.name} (${CARRIER[carrier].word})` : c.name).slice(0, 40),
        color: radio ? '#8fd3ff' : distant ? '#e6d3a8' : '#ffcf5a',
        portrait: null,
        style: radio ? 'radio' : 'box',
        speak: true,
        // VOICE: the person's own voice, the same in every mission and on the radio (voices.ts).
        voice: characterVoice(personKey(b, c.id)),
        pitch: 1,
        rate: 1,
        radio,
      });
    return sid;
  };
  // The intro card: the mission's title, the place and the date, then the writing.
  const date = formatMoment(b.world.calendar, m.start);
  const intro: StorySequence = {
    id: `seq_c_${mid}_intro`,
    name: `${m.title}: intro`.slice(0, 80),
    slides: st.intro.map((s, k) => ({
      id: `sld_c_${mid}_intro${k}`,
      image: null,
      portrait: null,
      title: (k === 0 ? (m.edits?.title ?? s.title) : s.title).slice(0, 80),
      text: s.text.slice(0, 1200),
      subtext: k === 0 ? `${p.name} — ${date}`.slice(0, 120) : '',
      sound: null,
      narration: null,
      seconds: 8,
      fade: true,
    })),
    music: null,
    narration: null,
    advance: 'click',
    // VOICE: read aloud by the campaign's narrator, if it has one.
    speak: !!narratorOf(b),
    voice: narratorOf(b) ?? '',
    rate: 1,
    skippable: true,
  };
  if (intro.slides.length) sequences.push(intro);
  // Scenes: people the generator placed get their whole dialogue (choices and conditions); radio voices, people it
  // could not place and scenes started by a document get a dialogue started by an event.
  const story = { ...project.story };
  let dlgs = [...story.dialogues];
  // A person the generator placed is talked to once: their first scene; a second scene of theirs plays by itself.
  const talked = new Set<string>();
  // (REP: how many words-from-afar lines this mission has had, for the turn of their phrasing.)
  let via = 0;
  st.scenes.forEach((sc, k) => {
    const key = `${idPart(sc.character)}${k}`;
    const placedId = `dlg_b_${mid}_${idPart(personKey(b, sc.character))}`;
    const placed =
      sc.mode === 'person' && !sc.doc && !talked.has(placedId) && dlgs.some((d) => d.id === placedId) && things.some((t) => t.props.dialogue === placedId);
    const lines = sceneLines(mid, key, sc, (id) => speakerOf(id, sc.mode === 'radio'));
    if (!lines.length) return;
    if (sc.mode === 'radio' && carrier !== 'radio')
      lines.unshift(carrierLine(lineId(mid, key, 'via'), carrier, sc, chars.get(sc.character)?.name ?? 'someone', turnBase + index * 11 + via++));
    if (placed) {
      talked.add(placedId);
      dlgs = dlgs.map((d) => (d.id === placedId ? { ...d, lines } : d));
      return;
    }
    const id = `dlg_c_${mid}_${key}`;
    dialogues.push({
      id,
      name: `${chars.get(sc.character)?.name ?? 'Voice'} (${sc.mode === 'radio' ? CARRIER[carrier].word : sc.mode})`.slice(0, 80),
      lines,
      pause: sc.mode === 'person' || !!sc.choice,
      skippable: true,
    });
    const note = sc.doc ? noteOf(sc.doc) : undefined;
    const trigger: GameEvent['trigger'] = note
      ? { kind: 'read', thing: note.id }
      : sc.when === 'start'
        ? { kind: 'start' }
        : { kind: 'time', seconds: sc.when === 'midway' ? 120 : 300 };
    events.push({
      id: `evt_c_${mid}_${key}`,
      name: `${chars.get(sc.character)?.name ?? 'Voice'} speaks`.slice(0, 80),
      trigger,
      actions: [{ do: 'dialogue', id }],
      once: true,
    });
  });
  // Other endings: a narrator's lines when the map is finished, each said only when its flag is right.
  if (st.endingVariants?.length) {
    const id = `dlg_c_${mid}_endings`;
    dialogues.push({
      id,
      name: `${m.title}: what your choices changed`.slice(0, 80),
      lines: st.endingVariants.map((v, j) => ({
        id: lineId(mid, 'end', j),
        speaker: null,
        text: v.text.slice(0, 400),
        audio: null,
        voiced: true,
        when: cond(v.when),
        set: [],
        actions: [],
        choices: [],
        next: 'next' as const,
      })),
      pause: true,
      skippable: true,
    });
    events.push({ id: `evt_c_${mid}_endings`, name: 'Ending', trigger: { kind: 'finish' }, actions: [{ do: 'dialogue', id } as EventAction], once: true });
  }
  // Documents: the kind the writer chose (a journal, a security log…), with its look.
  const kindOf = new Map(st.documents.map((d) => [docId(d.id), d.kind]));
  const documents = story.documents.map((d) => {
    const kind = kindOf.get(d.id);
    if (!kind) return d;
    const info = DOC_KINDS.find((x) => x.id === kind);
    return { ...d, kind, style: info?.style ?? d.style };
  });
  // Objectives: those that can be tied to the map (read the essential document, defeat them all, find the secrets),
  // before the generator's own "reach the exit".
  const objectives: Objective[] = [];
  (st.objectives ?? []).forEach((o, k) => {
    const id = `obj_c_${mid}_${k}`;
    if (o.goal === 'read') {
      const d = st.documents.find((x) => x.essential) ?? st.documents[0];
      const note = d ? noteOf(d.id) : undefined;
      if (note) objectives.push({ id, text: o.text.slice(0, 200), goal: 'read', thing: note.id, flag: null, event: null, optional: o.optional, marker: true });
    } else if (o.goal === 'kill_all' || o.goal === 'secrets' || o.goal === 'collect_all')
      objectives.push({
        id,
        text: o.text.slice(0, 200),
        goal: o.goal,
        thing: null,
        flag: null,
        event: null,
        optional: o.optional || o.goal !== 'kill_all',
        marker: false,
      });
  });
  const levels = project.levels.map((l): Level => {
    if (l.id !== levelId) return l;
    // The generator's own "reach the exit" says what the exit means (never the same words as an objective before it).
    const exitText = (st.objectives ?? []).find((o) => o.goal === 'exit')?.text;
    const own = (l.story.objectives ?? [])
      .filter((o) => !o.id.startsWith('obj_c_'))
      .map((o) =>
        o.goal === 'exit' && (exitText || objectives.some((x) => x.text === o.text)) ? { ...o, text: (exitText ?? 'Find the way out.').slice(0, 200) } : o,
      );
    return {
      ...l,
      story: {
        ...l.story,
        intro: intro.slides.length ? intro.id : l.story.intro,
        events: [...l.story.events.filter((e) => !e.id.startsWith(`evt_c_${mid}_`)), ...events],
        objectives: [...objectives, ...own],
      },
    };
  });
  const upsert = <T extends { id: string }>(list: readonly T[], add: readonly T[]) => {
    const ids = new Set(add.map((x) => x.id));
    return [...list.filter((x) => !ids.has(x.id)), ...add];
  };
  return {
    ...project,
    levels,
    story: {
      ...story,
      documents,
      dialogues: upsert(dlgs, dialogues),
      speakers: upsert(story.speakers, speakers),
      sequences: upsert(story.sequences, sequences),
    },
  };
}

/** One mission: written story → brief → map → project. */
/** How a mission's map is made beyond its brief: no story (plain maps), generator options on top, music. */
export interface MissionExtras {
  /** Only the intro card and the objectives: no people, notes, voices or choices. */
  plain?: boolean;
  /** Generator options laid over the mission's own (a layout, a lower complexity…). */
  gen?: Partial<GenOptions>;
  /** Music on the map (default true). */
  music?: boolean;
}

/** A mission's story with nothing but its intro card and its map objectives (a campaign with the story off). */
const plainStory = (st: MissionStory): MissionStory => ({
  ...st,
  scenes: [],
  documents: [],
  endingVariants: [],
  objectives: (st.objectives ?? []).filter((o) => o.goal !== 'read'),
});

export function buildMission(
  project: Project,
  b: Bible,
  index: number,
  st0: MissionStory,
  ctx: GenContext = DEFAULT_CONTEXT,
  x: MissionExtras = {},
): { project: Project; levelId: string; result: GenResult } {
  const gameplay = !!b.settings.gameplayOnly;
  const st = gameplay ? gameplayStory(b, index) : x.plain ? plainStory(st0) : st0;
  const brief0 = missionBrief(b, index, st);
  // GAMEPLAY: no sign naming the landmark either (nothing to read on the map).
  const brief: MissionBrief = gameplay ? { ...brief0, landmark: undefined } : brief0;
  const opts: Partial<GenOptions> = {
    ...missionOptions(b, index, brief),
    ...(x.gen ?? {}),
    music: x.music ?? true,
    // GAMEPLAY: no notes or documents to read on the map.
    ...(gameplay ? { notes: false } : {}),
  };
  const m = b.outline[index];
  const title = m.edits?.title ?? m.title;
  // Fail closed (owner spec 6.4): only a map that passes the generator's checks and, with its story in place, PROG's
  // playability check is kept. Another code is tried (the mission keeps its place and story); after four, the build
  // stops with the reason and nothing of it is added.
  let why = '';
  for (let t = 0; t <= 3; t++) {
    const result = generateMap(t ? { ...opts, code: nextCode(opts.code ?? m.code, 20 + t) } : opts, ctx);
    if (!result.ok) {
      why = result.check.failures[0] ?? 'it did not pass its checks';
      continue;
    }
    const added = addGenerated(project, result, { name: `${index + 1}. ${title}` });
    let p = addStory(added.project, b, index, st, added.levelId);
    // CKGEN: the map's checkpoints checked again with its story in place (one a story trigger now crowds is moved, or
    // removed and the rest renumbered), so the map checked below is the map kept.
    const lv0 = p.levels.find((l) => l.id === added.levelId)!;
    const cps = settleCheckpoints(lv0, { mode: 'campaign', story: p.story, size: opts.size, density: opts.checkpoints });
    if (!cps.ok) {
      why = cps.report.failed[0]?.message ?? 'a checkpoint did not pass its checks';
      continue;
    }
    if (cps.level !== lv0) p = { ...p, levels: p.levels.map((l) => (l.id === added.levelId ? cps.level : l)) };
    const play = checkPlayable(
      p.levels.find((l) => l.id === added.levelId)!,
      { mode: 'campaign', story: p.story, strict: true },
    );
    if (play.ok) return { project: p, levelId: added.levelId, result };
    why = play.failures[0]?.message ?? 'it cannot be finished';
  }
  throw new Error(`Mission ${index + 1} ("${title}") could not be made into a map that passes its checks (${why}). Nothing was added: try another seed.`);
}

const slide = (id: string, title: string, text: string, subtext = '') => ({
  id,
  image: null,
  portrait: null,
  title: title.slice(0, 80),
  text: text.slice(0, 1200),
  subtext,
  sound: null,
  narration: null,
  seconds: 8,
  fade: true,
});
const sequence = (id: string, name: string, slides: StorySequence['slides'], narrator: string | null = null): StorySequence => ({
  id,
  name: name.slice(0, 80),
  slides,
  music: null,
  narration: null,
  advance: 'click',
  // VOICE: read aloud by the campaign's narrator, if it has one.
  speak: !!narrator,
  voice: narrator ?? '',
  rate: 1,
  skippable: true,
});

export interface BuildResult {
  project: Project;
  record: CampaignPlanRecord;
  findings: Finding[];
  /** Milliseconds it took. */
  ms: number;
  /** Missions built this time. */
  built: number;
}

export interface BuildOptions {
  chapters?: number[];
  ctx?: GenContext;
  story?: StoryFns;
  now?: () => number;
  recordId?: string;
  createdAt?: number;
  /** Take the place of a new project's blank, never edited Map 1 (default true). */
  replaceBlank?: boolean;
  /** How each map is made (story off, a layout, music): see MissionExtras. */
  extras?: MissionExtras;
  /** Called with each map as it is made (the game pack checks them). */
  onMap?: (missionIndex: number, levelId: string, result: GenResult) => void;
}

/**
 * The blank first map of a new project ("Empty Map" or no template), never edited: one map, one floor, every cell
 * empty, nothing on it, no story, the default look and name. A campaign built into the project takes its place (it
 * has no player start, so the game could not be exported with it). Anything the owner changed keeps it.
 */
export function untouchedStarter(project: Project): Level | null {
  if (project.levels.length !== 1 || (project.campaignPlans ?? []).length) return null;
  const l = project.levels[0];
  if (l.name !== 'Map 1' || l.floors.length !== 1 || project.episodes.some((e) => e.levels.includes(l.id))) return null;
  const f = l.floors[0];
  if (f.things.length || f.elevation !== 0) return null;
  const empty = JSON.stringify(EMPTY_CELL);
  if (f.cells.some((c) => c !== EMPTY_CELL && JSON.stringify(c) !== empty)) return null;
  const st = l.story;
  if (st.intro || st.outro || st.events.length || st.cutscenes.length || (st.objectives ?? []).length) return null;
  if (JSON.stringify({ ...emptyLevelStory(), ...st }) !== JSON.stringify(emptyLevelStory())) return null;
  return JSON.stringify(l.environment) === JSON.stringify(defaultEnvironment()) ? l : null;
}

/** A campaign build one map at a time (so a window can say how far it is): step() builds the next map, finish() the rest. */
export interface CampaignBuild {
  /** Maps to build. */
  total: number;
  /** Maps built so far. */
  done: number;
  /** Build the next map; false when there was none left. */
  step(): boolean;
  /** Episodes, the campaign and the saved plan (builds any maps left first). */
  finish(): BuildResult;
}

/**
 * Build a campaign (or only some chapters of it: `chapters`) into a project: its maps, an episode per chapter with
 * an intro card, and one campaign with the premise and the ending. Building again with the same record id replaces
 * that campaign's maps of those chapters.
 */
export function buildCampaign(project0: Project, b: Bible, o: BuildOptions = {}): BuildResult {
  return startCampaignBuild(project0, b, o).finish();
}

/** The same, a map at a time, letting the page paint between maps and saying how far it is. */
export async function buildCampaignAsync(
  project0: Project,
  b: Bible,
  o: BuildOptions & { onProgress?: (done: number, total: number) => void; pause?: () => Promise<void>; cancelled?: () => boolean } = {},
): Promise<BuildResult | null> {
  const pause = o.pause ?? (() => new Promise<void>((r) => setTimeout(r, 0)));
  const run = startCampaignBuild(project0, b, o);
  o.onProgress?.(0, run.total);
  await pause();
  while (run.done < run.total) {
    if (o.cancelled?.()) return null;
    run.step();
    o.onProgress?.(run.done, run.total);
    await pause();
  }
  return o.cancelled?.() ? null : run.finish();
}

export function startCampaignBuild(project0: Project, b: Bible, o: BuildOptions = {}): CampaignBuild {
  const now = o.now ?? (() => 0);
  const t0 = now();
  const gameplay = !!b.settings.gameplayOnly;
  const story = o.story ?? (gameplay ? GAMEPLAY_PLAN : STORY);
  const want = new Set(o.chapters ?? b.plan.chapters.map((c) => c.index));
  const last = Math.max(...b.plan.chapters.filter((c) => want.has(c.index)).map((c) => c.to));
  // GAMEPLAY: nothing is written (the storyteller is never asked): every mission's story is empty.
  const written = gameplay
    ? { stories: b.outline.slice(0, last + 1).map((_, i) => gameplayStory(b, i)), findings: [] as Finding[] }
    : writeAll(b, story, last + 1);
  const recordId = o.recordId ?? `cgp_${campaignKey(b)}`;
  const old = (project0.campaignPlans ?? []).find((r) => r.id === recordId);
  let project = project0;
  // Replace the maps of the chapters being built again.
  const rebuilt = new Set(b.outline.filter((m) => want.has(m.chapter)).map((m) => m.id));
  const gone = new Set((old?.built ?? []).filter((x) => rebuilt.has(x.missionId)).map((x) => x.levelId));
  if (gone.size)
    project = {
      ...project,
      levels: project.levels.filter((l) => !gone.has(l.id)),
      episodes: project.episodes.map((e) => ({ ...e, levels: e.levels.filter((x) => !gone.has(x)) })),
    };
  const built = (old?.built ?? []).filter((x) => !rebuilt.has(x.missionId));
  const blank = o.replaceBlank === false ? null : untouchedStarter(project0);
  const todo = b.outline.filter((m) => want.has(m.chapter));
  let count = 0;
  const step = (): boolean => {
    const m = todo[count];
    if (!m) return false;
    const r = buildMission(project, b, m.index, written.stories[m.index], o.ctx, o.extras);
    o.onMap?.(m.index, r.levelId, r.result);
    project = r.project;
    built.push({ missionId: m.id, levelId: r.levelId });
    count++;
    return true;
  };
  const finish = (): BuildResult => {
    while (step());
    return finishBuild();
  };
  const finishBuild = (): BuildResult => {
    // The blank Map 1 of a new project goes; the first map built is where the game starts.
    if (blank && built.length) {
      const first = built[0].levelId;
      project = {
        ...project,
        levels: project.levels.filter((l) => l.id !== blank.id),
        settings: project.settings.startLevelId === blank.id ? { ...project.settings, startLevelId: first } : project.settings,
      };
    }
    // Episodes: one per chapter, its maps in mission order, with an intro card.
    const levelOf = new Map(built.map((x) => [x.missionId, x.levelId]));
    const episodes = [...project.episodes];
    const episodeIds: string[] = [];
    const sequences: StorySequence[] = [];
    for (const ch of b.plan.chapters) {
      const levels = b.outline.filter((m) => m.chapter === ch.index && levelOf.has(m.id)).map((m) => levelOf.get(m.id)!);
      if (!levels.length) continue;
      const had = old?.episodes[ch.index] ? episodes.findIndex((e) => e.id === old.episodes[ch.index]) : -1;
      // GAMEPLAY: no chapter card (no story text): the episode is its maps in order.
      const seqId = gameplay ? null : `seq_c_${idPart(recordId)}_chp${ch.index}`;
      if (seqId)
        sequences.push(sequence(seqId, `${ch.name}: intro`, [slide(`sld_c_${idPart(recordId)}_chp${ch.index}`, ch.name, ch.summary, `Chapter ${ch.index + 1}`)], narratorOf(b)));
      const name = b.plan.chapters.length > 1 ? `${ch.index + 1}. ${ch.name}` : b.plan.title;
      if (had >= 0) {
        episodes[had] = { ...episodes[had], name: name.slice(0, 80), levels, intro: seqId };
        episodeIds[ch.index] = episodes[had].id;
      } else {
        const ep = { ...newEpisode(name.slice(0, 80), levels), description: ch.goal.slice(0, 300), intro: seqId };
        episodes.push(ep);
        episodeIds[ch.index] = ep.id;
      }
    }
    // The campaign: the premise before it, the ending after it (GAMEPLAY: neither: no story text).
    const intro = sequence(`seq_c_${idPart(recordId)}_intro`, `${b.plan.title}: intro`, [
      slide(`sld_c_${idPart(recordId)}_intro0`, b.plan.title, b.plan.premise),
      slide(`sld_c_${idPart(recordId)}_intro1`, 'What you must do', b.plan.primaryObjective),
    ], narratorOf(b));
    const ending = sequence(`seq_c_${idPart(recordId)}_end`, `${b.plan.title}: ending`, [
      slide(`sld_c_${idPart(recordId)}_end0`, 'The End', b.plan.ending.text),
    ], narratorOf(b));
    if (!gameplay) sequences.push(intro, ending);
    const introId = gameplay ? null : intro.id;
    const endingId = gameplay ? null : ending.id;
    const order = b.plan.chapters.map((c) => episodeIds[c.index]).filter((x): x is string => !!x);
    let campaigns = [...project.campaigns];
    const hadC = old ? campaigns.findIndex((c) => c.id === old.campaignId) : -1;
    let campaignId: string;
    if (hadC >= 0) {
      campaigns[hadC] = { ...campaigns[hadC], name: b.plan.title.slice(0, 80), episodes: order, intro: introId, ending: endingId };
      campaignId = campaigns[hadC].id;
    } else {
      const c = {
        ...newCampaign(b.plan.title.slice(0, 80), order, b.settings.difficulty),
        description: b.plan.premise.slice(0, 300),
        intro: introId,
        ending: endingId,
        carryEpisodes: { ...KEEP_ALL },
      };
      campaigns = [...campaigns, c];
      campaignId = c.id;
    }
    const findings = gameplay ? [] : [...written.findings, ...auditCampaign(b, written.stories)];
    const record: CampaignPlanRecord = {
      id: recordId,
      bible: b,
      built,
      episodes: b.plan.chapters.map((c) => episodeIds[c.index] ?? old?.episodes[c.index] ?? ''),
      campaignId,
      findings: findings.filter((f) => f.class !== 'variation').slice(0, 400),
      createdAt: old?.createdAt ?? o.createdAt ?? 0,
    };
    const ids = new Set(sequences.map((s) => s.id));
    project = {
      ...project,
      episodes,
      campaigns,
      story: { ...project.story, sequences: [...project.story.sequences.filter((s) => !ids.has(s.id)), ...sequences] },
      campaignPlans: [...(project.campaignPlans ?? []).filter((r) => r.id !== recordId), record],
    };
    return { project, record, findings, ms: Math.max(0, now() - t0), built: count };
  };
  return {
    total: todo.length,
    get done() {
      return count;
    },
    step,
    finish,
  };
}
