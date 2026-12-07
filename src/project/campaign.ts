/**
 * Episodes and campaigns.
 *
 * An episode is an ordered list of the project's maps, with its own name,
 * description, pictures, introduction and ending. A campaign is an ordered
 * list of episodes played as one game, with its title screen, introduction,
 * ending, difficulty rules and what the player keeps between maps and
 * between episodes. Maps and episodes are referred to by id, so one map can
 * be in several episodes and one episode in several campaigns without copies.
 *
 * `makePlan` turns "what to play" (a campaign, an episode, one map, or all the
 * maps in order) into the list the game goes through.
 */
import type { Dialogue } from './dialogue';
import { makeId, renameIds } from './ids';
import { duplicateMap } from './maps';
import { mapTypesOf } from './mapTypes';
import { DIFFICULTIES } from './rules';
import { storyActions, type EpisodeStory, type StoryDocument, type StoryHolder, type StorySequence } from './story';
import type { Difficulty, Project } from './types';

export interface Episode {
  id: string;
  name: string;
  description: string;
  /** Map ids, in play order. */
  levels: string[];
  /** Small picture for menus (own picture asset id). */
  cover: string | null;
  /** Full-screen picture behind the episode's title card. */
  titleImage: string | null;
  /** Story sequence before the first map. */
  intro: string | null;
  /** Story sequence after the last map. */
  ending: string | null;
  /** Difficulty to start on when this episode is played on its own (null: the game's default). */
  difficulty: Difficulty | null;
  /** Its own story: events on every one of its maps (missing: none). */
  story?: EpisodeStory;
}

/** What the player keeps when going on. */
export interface CarryRules {
  health: boolean;
  ammo: boolean;
  weapons: boolean;
}

export interface CampaignDifficulty {
  /** Players pick a difficulty when they start (otherwise everyone gets `default`). */
  choose: boolean;
  default: Difficulty;
  /** Players may pick again at the start of each episode. */
  changeBetweenEpisodes: boolean;
}

export interface Campaign {
  id: string;
  name: string;
  description: string;
  /** Episode ids, in play order. */
  episodes: string[];
  cover: string | null;
  /** Picture behind the campaign's title screen. */
  titleImage: string | null;
  /** Music on the title screen. */
  titleMusic: string | null;
  intro: string | null;
  ending: string | null;
  difficulty: CampaignDifficulty;
  /** Kept from one map to the next inside an episode. */
  carryMaps: CarryRules;
  /** Kept from the end of one episode into the next. */
  carryEpisodes: CarryRules;
  /** Show each episode's title card before it starts. */
  titleCards: boolean;
  /** Show the score (enemies, items, time) at the end of each map and episode. */
  stats: boolean;
  /** The end-of-episode screen shows what comes next. */
  preview: boolean;
  /** Music on title cards and completion screens. */
  transitionMusic: string | null;
}

export const KEEP_ALL: CarryRules = { health: true, ammo: true, weapons: true };
export const KEEP_NONE: CarryRules = { health: false, ammo: false, weapons: false };

export function newEpisode(name: string, levels: string[] = []): Episode {
  return { id: makeId('eps'), name, description: '', levels, cover: null, titleImage: null, intro: null, ending: null, difficulty: null };
}

export function newCampaign(name: string, episodes: string[] = [], difficulty: Difficulty = 'medium'): Campaign {
  return {
    id: makeId('cmp'),
    name,
    description: '',
    episodes,
    cover: null,
    titleImage: null,
    titleMusic: null,
    intro: null,
    ending: null,
    difficulty: { choose: true, default: difficulty, changeBetweenEpisodes: false },
    carryMaps: { ...KEEP_ALL },
    carryEpisodes: { ...KEEP_NONE },
    titleCards: true,
    stats: true,
    preview: true,
    transitionMusic: null,
  };
}

// ---------------------------------------------------------------- what to play

/** What a playtest or an exported game plays. */
export type PlayTarget = { kind: 'maps' } | { kind: 'map'; id: string } | { kind: 'episode'; id: string } | { kind: 'campaign'; id: string };

export function targetKey(t: PlayTarget): string {
  return t.kind === 'maps' ? 'maps' : `${t.kind}:${t.id}`;
}

export function parseTarget(key: unknown): PlayTarget {
  if (typeof key !== 'string') return { kind: 'maps' };
  const m = /^(map|episode|campaign):(.+)$/.exec(key);
  return m ? ({ kind: m[1], id: m[2] } as PlayTarget) : { kind: 'maps' };
}

export interface PlanEpisode {
  /** The episode, or null for a plain list of maps. */
  episode: Episode | null;
  name: string;
  levels: string[];
  /**
   * Not in what was picked to play (an episode in no campaign, a map in no episode): a story "go to" led here. Its maps
   * play in order; after its last map the game ends.
   */
  side?: boolean;
}

export interface GamePlan {
  title: string;
  campaign: Campaign | null;
  episodes: PlanEpisode[];
  difficulty: CampaignDifficulty;
  carryMaps: CarryRules;
  carryEpisodes: CarryRules;
  titleCards: boolean;
  stats: boolean;
  preview: boolean;
  /** "Play this map only": a "go to" elsewhere ends the game there, as the map's exit does. */
  only?: boolean;
}

/**
 * The maps in play order when there are no episodes: the start map first, then the rest as listed. Only Campaign maps
 * (mapTypes.ts; every map saved before map types is one): a standalone Horde or Arena map is never played alone in order.
 */
export function mapsInOrder(project: Project): string[] {
  const ids = project.levels.filter((l) => mapTypesOf(l).campaign).map((l) => l.id);
  const start = ids.indexOf(project.settings.startLevelId);
  return start > 0 ? [...ids.slice(start), ...ids.slice(0, start)] : ids;
}

export function makePlan(project: Project, target: PlayTarget): GamePlan {
  const s = project.settings;
  const base: Omit<GamePlan, 'episodes' | 'title'> = {
    campaign: null,
    difficulty: { choose: s.difficulty.playerChooses, default: s.difficulty.default, changeBetweenEpisodes: false },
    carryMaps: { ...KEEP_ALL },
    carryEpisodes: { ...KEEP_NONE },
    titleCards: true,
    stats: true,
    preview: true,
  };
  const known = new Set(project.levels.map((l) => l.id));
  const levelsOf = (e: Episode) => e.levels.filter((id) => known.has(id));
  if (target.kind === 'campaign') {
    const c = project.campaigns.find((x) => x.id === target.id);
    if (c) {
      const episodes = c.episodes
        .map((id) => project.episodes.find((e) => e.id === id))
        .filter((e): e is Episode => !!e)
        .map((e) => ({ episode: e, name: e.name, levels: levelsOf(e) }))
        .filter((e) => e.levels.length > 0);
      return {
        ...base,
        title: c.name,
        campaign: c,
        episodes,
        difficulty: { ...c.difficulty },
        carryMaps: { ...c.carryMaps },
        carryEpisodes: { ...c.carryEpisodes },
        titleCards: c.titleCards,
        stats: c.stats,
        preview: c.preview,
      };
    }
  }
  if (target.kind === 'episode') {
    const e = project.episodes.find((x) => x.id === target.id);
    if (e)
      return {
        ...base,
        title: e.name,
        difficulty: { ...base.difficulty, default: e.difficulty ?? base.difficulty.default },
        episodes: levelsOf(e).length ? [{ episode: e, name: e.name, levels: levelsOf(e) }] : [],
      };
  }
  if (target.kind === 'map' && known.has(target.id)) {
    const l = project.levels.find((x) => x.id === target.id)!;
    return { ...base, title: l.name, episodes: [{ episode: null, name: l.name, levels: [l.id] }], only: true };
  }
  return { ...base, title: s.title || project.name, episodes: [{ episode: null, name: s.title || project.name, levels: mapsInOrder(project) }] };
}

/** Where the player is in a plan. */
export interface PlanPos {
  episode: number;
  level: number;
}

/** The next place after finishing the map at `pos`, or null when the game is over. */
export function nextPos(plan: GamePlan, pos: PlanPos): { pos: PlanPos; newEpisode: boolean } | null {
  const ep = plan.episodes[pos.episode];
  if (!ep) return null;
  if (pos.level + 1 < ep.levels.length) return { pos: { episode: pos.episode, level: pos.level + 1 }, newEpisode: false };
  // A "go to" may have added episodes after the plan's own (side ones): the plan's last episode, and each of those, ends the game.
  if (!ep.side && pos.episode + 1 < plan.episodes.length && !plan.episodes[pos.episode + 1].side)
    return { pos: { episode: pos.episode + 1, level: 0 }, newEpisode: true };
  return null;
}

export function levelAt(plan: GamePlan, pos: PlanPos): string | null {
  return plan.episodes[pos.episode]?.levels[pos.level] ?? null;
}

/**
 * Where a story "go to" leads in a plan, from `pos`: an episode (its first map, or `level` when that map is in it), or a
 * map (in the episode being played when it is there, else the first episode that has it). An episode the plan leaves
 * out (a plan of every map, or of one episode) leads to its first map, if the plan has that. Null when the plan has
 * neither: the map is then left as at its exit.
 */
export function gotoPos(project: Project, plan: GamePlan, pos: PlanPos, to: { episode: string | null; level: string | null }): PlanPos | null {
  const eps = plan.episodes;
  if (to.episode) {
    const e = eps.findIndex((x) => x.episode?.id === to.episode);
    if (e >= 0) return { episode: e, level: Math.max(0, to.level ? eps[e].levels.indexOf(to.level) : 0) };
  }
  const known = new Set(project.levels.map((l) => l.id));
  const level = to.level ?? project.episodes.find((x) => x.id === to.episode)?.levels.find((id) => known.has(id)) ?? null;
  if (!level || !known.has(level)) return null;
  const here = eps[pos.episode]?.levels.indexOf(level) ?? -1;
  if (here >= 0) return { episode: pos.episode, level: here };
  const e = eps.findIndex((x) => x.levels.includes(level));
  return e >= 0 ? { episode: e, level: eps[e].levels.indexOf(level) } : null;
}

/** A side episode as a save keeps it: the episode's id (null: one map in no episode) and its maps. */
export interface SideKey {
  episode: string | null;
  levels: string[];
}

/** The side episodes (see PlanEpisode.side) of a plan, for a save. */
export function sideKeys(plan: GamePlan): SideKey[] {
  return plan.episodes.filter((e) => e.side).map((e) => ({ episode: e.episode?.id ?? null, levels: e.levels }));
}

/** The plan with the side episodes a save kept, as far as the project still has them (in their places, or none). */
export function withSides(project: Project, plan: GamePlan, sides: unknown): GamePlan {
  if (!Array.isArray(sides) || !sides.length) return plan;
  const known = new Set(project.levels.map((l) => l.id));
  const extra: PlanEpisode[] = [];
  for (const k of sides.slice(0, 50) as Partial<SideKey>[]) {
    const ep = typeof k?.episode === 'string' ? project.episodes.find((e) => e.id === k.episode) : null;
    const levels = Array.isArray(k?.levels) ? k.levels.filter((id): id is string => typeof id === 'string' && known.has(id)) : [];
    if (!levels.length || (k?.episode && !ep)) return plan;
    extra.push({ episode: ep ?? null, name: ep?.name ?? project.levels.find((l) => l.id === levels[0])!.name, levels, side: true });
  }
  return { ...plan, episodes: [...plan.episodes, ...extra] };
}

/**
 * Where a story "go to" leads, anywhere in the project: as gotoPos inside the plan; an episode the plan leaves out (one in
 * no campaign, or another than the one being played), or a map in none of its episodes, is added to the plan as a side
 * episode (an episode's maps from the one named, or the map alone when it is in no episode), whose maps then play in
 * order, after whose last map the game ends. Null: it leads nowhere (nothing picked, deleted, an episode with no maps).
 */
export function gotoPlace(
  project: Project,
  plan: GamePlan,
  pos: PlanPos,
  to: { episode: string | null; level: string | null },
): { plan: GamePlan; pos: PlanPos } | null {
  const known = new Set(project.levels.map((l) => l.id));
  const ep = to.episode ? project.episodes.find((e) => e.id === to.episode) : undefined;
  const mapsOf = (e: Episode) => e.levels.filter((id) => known.has(id));
  // A plan of episodes plays a named episode as itself (its intro, story and ending), not one of its maps elsewhere.
  const byEpisode = plan.episodes.some((e) => e.episode);
  const leftOut = !!ep && mapsOf(ep).length > 0 && byEpisode && !plan.episodes.some((x) => x.episode?.id === ep.id);
  if (!leftOut || plan.only) {
    const at = gotoPos(project, plan, pos, to);
    if (at || plan.only) return at ? { plan, pos: at } : null;
  }
  let side: PlanEpisode | null = null;
  let level = 0;
  if (ep && mapsOf(ep).length) {
    const maps = mapsOf(ep);
    side = { episode: ep, name: ep.name, levels: maps, side: true };
    level = Math.max(0, to.level ? maps.indexOf(to.level) : 0);
  } else if (!to.episode && to.level && known.has(to.level)) {
    const home = project.episodes.find((e) => e.levels.includes(to.level!));
    const maps = home ? mapsOf(home) : [to.level];
    side = { episode: home ?? null, name: home?.name ?? project.levels.find((l) => l.id === to.level)!.name, levels: maps, side: true };
    level = Math.max(0, maps.indexOf(to.level));
  }
  if (!side) return null;
  const same = plan.episodes.findIndex((x) => x.side && (x.episode?.id ?? null) === (side.episode?.id ?? null) && x.levels.join() === side.levels.join());
  if (same >= 0) return { plan, pos: { episode: same, level } };
  return { plan: { ...plan, episodes: [...plan.episodes, side] }, pos: { episode: plan.episodes.length, level } };
}

/**
 * What the editor's Play button plays for a map: the first campaign that has it, else the first episode that has it
 * (so "Next" goes on as players will see it, with episode endings and intros), else every map in order.
 */
export function playTargetFor(project: Project, levelId: string): PlayTarget {
  const inEpisode = (id: string) => project.episodes.find((e) => e.id === id)?.levels.includes(levelId) ?? false;
  const c = project.campaigns.find((x) => x.episodes.some(inEpisode));
  if (c) return { kind: 'campaign', id: c.id };
  const e = project.episodes.find((x) => x.levels.includes(levelId));
  if (e) return { kind: 'episode', id: e.id };
  // Not a Campaign map (a standalone Horde or Arena map): not in "every map in order", so it plays alone.
  const level = project.levels.find((l) => l.id === levelId);
  return level && !mapTypesOf(level).campaign ? { kind: 'map', id: levelId } : { kind: 'maps' };
}

/**
 * The episode a map is played in at `pos`: the plan's episode there, or (a map on its own, every map in order) the
 * first episode with that map. Null: the map is in no episode.
 */
export function episodeAt(project: Project, plan: GamePlan, pos: PlanPos): Episode | null {
  const pe = plan.episodes[pos.episode];
  if (pe?.episode) return pe.episode;
  const id = pe?.levels[pos.level];
  return (id && project.episodes.find((e) => e.levels.includes(id))) || null;
}

const nameAfter = (base: string, taken: Set<string>): string => {
  let n = base;
  for (let i = 2; taken.has(n); i++) n = `${base} ${i}`;
  taken.add(n);
  return n;
};

/**
 * A copy of an episode with its own copies of its maps, so the copy has a story of its own (events, cutscenes and
 * objectives added to it stay out of the original). Its story items (dialogues, documents, sequences only for that
 * episode) are copied for it too. Inside the copies, every reference to the episode, its maps and those items points
 * at the copies ("go to" actions, people's dialogues, documents placed on the map). Null: no such episode.
 */
export function copyEpisode(project: Project, id: string, name: string): { project: Project; episode: Episode } | null {
  const ep = project.episodes.find((e) => e.id === id);
  if (!ep) return null;
  const newId = makeId('eps');
  const remap = new Map<string, string>([[id, newId]]);
  const mapNames = new Set(project.levels.map((l) => l.name));
  const copies = [...new Set(ep.levels)]
    .map((lid) => project.levels.find((l) => l.id === lid))
    .filter((l) => !!l)
    .map((l) => {
      const c = duplicateMap(l, nameAfter(`${l.name} (${name})`, mapNames));
      remap.set(l.id, c.id);
      return c;
    });
  // The episode's own dialogues, documents and sequences.
  const st = project.story;
  const own = <T extends { id: string; scope?: { episode: string } }>(list: T[], prefix: string): T[] =>
    list
      .filter((x) => x.scope?.episode === id)
      .map((x) => {
        const n = makeId(prefix);
        remap.set(x.id, n);
        return { ...structuredClone(x), id: n };
      });
  const dialogues = own<Dialogue>(st.dialogues, 'dlg').map((d) => {
    // New line and choice ids, with the jumps between lines kept.
    const lines = new Map(d.lines.map((l) => [l.id, makeId('lin')]));
    return renameIds(
      { ...d, lines: d.lines.map((l) => ({ ...l, choices: l.choices.map((c) => ({ ...c, id: makeId('chc') })) })) },
      lines,
    );
  });
  const documents = own<StoryDocument>(st.documents, 'doc');
  const sequences = own<StorySequence>(st.sequences, 'seq');
  const re = <T>(v: T): T => renameIds(v, remap);
  const episode: Episode = {
    ...re(structuredClone(ep)),
    id: newId,
    name,
    levels: ep.levels.map((l) => remap.get(l) ?? l),
    ...(ep.story ? { story: { events: re(ep.story.events).map((e) => ({ ...e, id: makeId('evt') })) } } : {}),
  };
  const story = {
    ...st,
    dialogues: [...st.dialogues, ...dialogues.map(re)],
    documents: [...st.documents, ...documents.map(re)],
    sequences: [...st.sequences, ...sequences.map(re)],
  };
  return { project: { ...project, levels: [...project.levels, ...copies.map(re)], story, episodes: [...project.episodes, episode] }, episode };
}

/** The project's maps and episodes, for going through every event (`storyActions`). */
export function storyHolders(project: Pick<Project, 'levels' | 'episodes'>): StoryHolder[] {
  return [...project.levels, ...project.episodes.flatMap((e) => (e.story ? [{ story: e.story }] : []))];
}

/** What points at an episode, for "Delete episode": campaigns with it, "go to" actions that lead there, story items only for it, the export. */
export function episodeUsers(project: Project, id: string): string[] {
  const out: string[] = [];
  for (const c of project.campaigns) if (c.episodes.includes(id)) out.push(`the campaign "${c.name}"`);
  let gotos = 0;
  for (const a of storyActions(storyHolders(project), project.story)) if (a.do === 'goto' && a.episode === id) gotos++;
  if (gotos) out.push(`${gotos} "go to" action${gotos === 1 ? '' : 's'}`);
  const st = project.story;
  const items = [...st.dialogues, ...st.documents, ...st.sequences].filter((x) => x.scope?.episode === id).length;
  if (items) out.push(`${items} story item${items === 1 ? '' : 's'} only for it (they become shared)`);
  if (project.settings.export.play === `episode:${id}`) out.push('the export (it plays every map instead)');
  return out;
}

/**
 * The project without an episode: out of its campaigns, "go to" actions that led there go nowhere (the checker says
 * so), its story items are shared again, and an export of it plays every map instead.
 */
export function withoutEpisode(project: Project, id: string): Project {
  const p = structuredClone(project);
  p.episodes = p.episodes.filter((e) => e.id !== id);
  p.campaigns = p.campaigns.map((c) => ({ ...c, episodes: c.episodes.filter((x) => x !== id) }));
  for (const a of storyActions(storyHolders(p), p.story)) if (a.do === 'goto' && a.episode === id) a.episode = null;
  for (const x of [...p.story.dialogues, ...p.story.documents, ...p.story.sequences]) if (x.scope?.episode === id) delete x.scope;
  if (p.settings.export.play === `episode:${id}`) p.settings.export = { ...p.settings.export, play: 'maps' };
  return p;
}

/** Maps that are in more than one episode of a campaign: each is played once per episode, and those episodes share its story. */
export function mapsInTwoEpisodes(project: Project, c: Campaign): { level: string; episodes: Episode[] }[] {
  const out = new Map<string, Episode[]>();
  for (const id of new Set(c.episodes)) {
    const e = project.episodes.find((x) => x.id === id);
    for (const l of new Set(e?.levels ?? [])) out.set(l, [...(out.get(l) ?? []), e!]);
  }
  return [...out].filter(([, eps]) => eps.length > 1).map(([level, episodes]) => ({ level, episodes }));
}

// ---------------------------------------------------------------- reading from files

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number, d = '') => (typeof v === 'string' ? v.slice(0, max) : d);
const idList = (v: unknown, ok: (id: string) => boolean) => {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === 'string' && ok(x)).slice(0, 500);
};
const carry = (v: unknown, d: CarryRules): CarryRules => {
  const r = isObj(v) ? v : {};
  return {
    health: typeof r.health === 'boolean' ? r.health : d.health,
    ammo: typeof r.ammo === 'boolean' ? r.ammo : d.ammo,
    weapons: typeof r.weapons === 'boolean' ? r.weapons : d.weapons,
  };
};
const diff = (v: unknown): Difficulty | null => (DIFFICULTIES.includes(v as Difficulty) ? (v as Difficulty) : null);

export type Refs = {
  picture: (v: unknown) => string | null;
  sound: (v: unknown) => string | null;
  sequence: (v: unknown) => string | null;
  /** An episode's own story (left out, or undefined: none). */
  episodeStory?: (v: unknown) => EpisodeStory | undefined;
};

export function normalizeEpisodes(raw: unknown, levelIds: Set<string>, refs: Refs): Episode[] {
  const out: Episode[] = [];
  const used = new Set<string>();
  for (const r of Array.isArray(raw) ? raw.slice(0, 200) : []) {
    if (!isObj(r)) continue;
    let id = typeof r.id === 'string' && r.id ? r.id : '';
    if (!id || used.has(id)) id = makeId('eps');
    used.add(id);
    out.push({
      id,
      name: text(r.name, 80, 'Episode') || 'Episode',
      description: text(r.description, 2000),
      levels: idList(r.levels, (x) => levelIds.has(x)),
      cover: refs.picture(r.cover),
      titleImage: refs.picture(r.titleImage),
      intro: refs.sequence(r.intro),
      ending: refs.sequence(r.ending),
      difficulty: diff(r.difficulty),
    });
    const story = refs.episodeStory?.(r.story);
    if (story) out[out.length - 1].story = story;
  }
  return out;
}

export function normalizeCampaigns(raw: unknown, episodeIds: Set<string>, refs: Refs, defaultDifficulty: Difficulty): Campaign[] {
  const out: Campaign[] = [];
  const used = new Set<string>();
  for (const r of Array.isArray(raw) ? raw.slice(0, 100) : []) {
    if (!isObj(r)) continue;
    let id = typeof r.id === 'string' && r.id ? r.id : '';
    if (!id || used.has(id)) id = makeId('cmp');
    used.add(id);
    const d = isObj(r.difficulty) ? r.difficulty : {};
    out.push({
      id,
      name: text(r.name, 80, 'Campaign') || 'Campaign',
      description: text(r.description, 2000),
      episodes: idList(r.episodes, (x) => episodeIds.has(x)),
      cover: refs.picture(r.cover),
      titleImage: refs.picture(r.titleImage),
      titleMusic: refs.sound(r.titleMusic),
      intro: refs.sequence(r.intro),
      ending: refs.sequence(r.ending),
      difficulty: { choose: d.choose !== false, default: diff(d.default) ?? defaultDifficulty, changeBetweenEpisodes: d.changeBetweenEpisodes === true },
      carryMaps: carry(r.carryMaps, KEEP_ALL),
      carryEpisodes: carry(r.carryEpisodes, KEEP_NONE),
      titleCards: r.titleCards !== false,
      stats: r.stats !== false,
      preview: r.preview !== false,
      transitionMusic: refs.sound(r.transitionMusic),
    });
  }
  return out;
}
