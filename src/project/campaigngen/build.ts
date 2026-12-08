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
import type { Dialogue, DialogueChoice, DialogueLine, Speaker } from '../dialogue';
import { DOC_KINDS, type EventAction, type GameEvent, type Objective, type StorySequence } from '../story';
import type { Difficulty, Level, Project } from '../types';
import type { BriefCharacter, BriefDocument, MissionBrief } from '../generator/brief';
import { hashString } from '../../music/rng';
import { idPart } from '../generator/briefing';
import { themeById, themeKit } from '../generator/catalog';
import { DEFAULT_CONTEXT, generateMap, type GenContext, type GenOptions, type GenResult } from '../generator';
import { addGenerated } from '../generator/project';
import { placeKindById } from '../generator/places';
import { writeAll } from './bible';
import { formatMoment } from './calendar';
import { allProvides } from './compat';
import { auditCampaign } from './continuity';
import { STORY, type StoryFns } from './storyEntry';
import type { Bible, CampaignPlanRecord, Finding, FlagCheck, MissionStory, WrittenScene } from './types';

const LADDER: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

/**
 * A short key for one campaign (from its settings), put in front of every story id it makes (missions, people), so two
 * campaigns in one project never share a document, a speaker or a dialogue. The same campaign built again keeps it.
 */
export function campaignKey(b: Bible): string {
  return `k${hashString(JSON.stringify(b.settings)).toString(36)}`;
}
const missionKey = (b: Bible, index: number) => `${campaignKey(b)}_${b.outline[index].id}`;
const personKey = (b: Bible, id: string) => `${campaignKey(b)}_${id}`;

/** Creature ids for a mission: the map theme's creatures of the tiers the threat has reached. */
function enemiesFor(theme: string, tiers: readonly string[]): string[] {
  const t = themeById(theme);
  if (!t) return [];
  const kit = themeKit(t);
  const ids = [...kit.foes, ...(tiers.includes('boss') ? kit.bosses : [])].filter((f) => tiers.includes(f.tier)).map((f) => f.id);
  return [...new Set(ids)];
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
    enemies: enemiesFor(placeTheme(b, index), m.tiers),
    combat: m.combat,
    exploration: m.exploration,
    documents,
    characters,
    ending: [st.ending.text, st.transition].filter(Boolean).join('\n\n'),
  };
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
    code: m.code,
    music: true,
    place: p.kind,
    brief,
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
  // A distant voice: a radio where the world has radio; elsewhere a voice with no face and no static (a message,
  // a sending, a call from across the camp).
  const hasRadio = allProvides(b.world).has('radio');
  const speakerOf = (id: string, distant: boolean): string | null => {
    const radio = distant && hasRadio;
    const c = chars.get(id);
    if (!c) return null;
    const sid = distant ? `spk_c_r_${idPart(personKey(b, c.id))}` : `spk_b_${idPart(personKey(b, c.id))}`;
    if (!speakers.some((s) => s.id === sid) && !project.story.speakers.some((s) => s.id === sid))
      speakers.push({
        id: sid,
        name: c.name.slice(0, 40),
        color: distant ? '#8fd3ff' : '#ffcf5a',
        portrait: null,
        style: distant ? 'radio' : 'box',
        speak: true,
        voice: '',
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
    speak: false,
    voice: '',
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
  st.scenes.forEach((sc, k) => {
    const key = `${idPart(sc.character)}${k}`;
    const placedId = `dlg_b_${mid}_${idPart(personKey(b, sc.character))}`;
    const placed =
      sc.mode === 'person' && !sc.doc && !talked.has(placedId) && dlgs.some((d) => d.id === placedId) && things.some((t) => t.props.dialogue === placedId);
    const lines = sceneLines(mid, key, sc, (id) => speakerOf(id, sc.mode === 'radio'));
    if (!lines.length) return;
    if (placed) {
      talked.add(placedId);
      dlgs = dlgs.map((d) => (d.id === placedId ? { ...d, lines } : d));
      return;
    }
    const id = `dlg_c_${mid}_${key}`;
    dialogues.push({
      id,
      name: `${chars.get(sc.character)?.name ?? 'Voice'} (${sc.mode})`.slice(0, 80),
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
export function buildMission(
  project: Project,
  b: Bible,
  index: number,
  st: MissionStory,
  ctx: GenContext = DEFAULT_CONTEXT,
): { project: Project; levelId: string; result: GenResult } {
  const brief = missionBrief(b, index, st);
  const result = generateMap(missionOptions(b, index, brief), ctx);
  const m = b.outline[index];
  const added = addGenerated(project, result, { name: `${index + 1}. ${m.edits?.title ?? m.title}` });
  return { project: addStory(added.project, b, index, st, added.levelId), levelId: added.levelId, result };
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
const sequence = (id: string, name: string, slides: StorySequence['slides']): StorySequence => ({
  id,
  name: name.slice(0, 80),
  slides,
  music: null,
  narration: null,
  advance: 'click',
  speak: false,
  voice: '',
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

/**
 * Build a campaign (or only some chapters of it: `chapters`) into a project: its maps, an episode per chapter with
 * an intro card, and one campaign with the premise and the ending. Building again with the same record id replaces
 * that campaign's maps of those chapters.
 */
export function buildCampaign(
  project0: Project,
  b: Bible,
  o: { chapters?: number[]; ctx?: GenContext; story?: StoryFns; now?: () => number; recordId?: string; createdAt?: number } = {},
): BuildResult {
  const now = o.now ?? (() => 0);
  const t0 = now();
  const story = o.story ?? STORY;
  const want = new Set(o.chapters ?? b.plan.chapters.map((c) => c.index));
  const last = Math.max(...b.plan.chapters.filter((c) => want.has(c.index)).map((c) => c.to));
  const written = writeAll(b, story, last + 1);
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
  let count = 0;
  for (const m of b.outline) {
    if (!want.has(m.chapter)) continue;
    const r = buildMission(project, b, m.index, written.stories[m.index], o.ctx);
    project = r.project;
    built.push({ missionId: m.id, levelId: r.levelId });
    count++;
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
    const seqId = `seq_c_${idPart(recordId)}_chp${ch.index}`;
    sequences.push(sequence(seqId, `${ch.name}: intro`, [slide(`sld_c_${idPart(recordId)}_chp${ch.index}`, ch.name, ch.summary, `Chapter ${ch.index + 1}`)]));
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
  // The campaign: the premise before it, the ending after it.
  const intro = sequence(`seq_c_${idPart(recordId)}_intro`, `${b.plan.title}: intro`, [
    slide(`sld_c_${idPart(recordId)}_intro0`, b.plan.title, b.plan.premise),
    slide(`sld_c_${idPart(recordId)}_intro1`, 'What you must do', b.plan.primaryObjective),
  ]);
  const ending = sequence(`seq_c_${idPart(recordId)}_end`, `${b.plan.title}: ending`, [slide(`sld_c_${idPart(recordId)}_end0`, 'The End', b.plan.ending.text)]);
  sequences.push(intro, ending);
  const order = b.plan.chapters.map((c) => episodeIds[c.index]).filter((x): x is string => !!x);
  let campaigns = [...project.campaigns];
  const hadC = old ? campaigns.findIndex((c) => c.id === old.campaignId) : -1;
  let campaignId: string;
  if (hadC >= 0) {
    campaigns[hadC] = { ...campaigns[hadC], name: b.plan.title.slice(0, 80), episodes: order, intro: intro.id, ending: ending.id };
    campaignId = campaigns[hadC].id;
  } else {
    const c = {
      ...newCampaign(b.plan.title.slice(0, 80), order, b.settings.difficulty),
      description: b.plan.premise.slice(0, 300),
      intro: intro.id,
      ending: ending.id,
      carryEpisodes: { ...KEEP_ALL },
    };
    campaigns = [...campaigns, c];
    campaignId = c.id;
  }
  const findings = [...written.findings, ...auditCampaign(b, written.stories)];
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
}
