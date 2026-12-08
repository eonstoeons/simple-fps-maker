/**
 * Putting generated maps into a project (pure: a project in, a project out, for the editor's one-step edit and for
 * scripts). A map gets fresh ids (the generator's own are the same every time, so the same code twice would clash),
 * its notes become story documents, and its music becomes a made tune (the same tune is reused, never added twice).
 * A run is a new episode of maps in order, with difficulty climbing and no track twice in a row.
 */
import { newEpisode } from '../campaign';
import { makeId } from '../ids';
import { findMadeMusic, musicAsset } from '../music';
import { isClassicWeapon } from '../rules';
import type { Difficulty, Level, Project } from '../types';
import type { StoryDocument } from '../story';
import type { GenreId } from '../../music';
import { allThemes } from './catalog';
import { DEFAULT_CONTEXT, generateMap, nextCode, normalizeOptions, repickMusic, withMusic, type GenContext, type GenOptions, type GenResult } from './index';

/** What the generator needs to know about a project: the weapons the player starts with and the ones the game uses. */
export function contextOf(project: Project | null): GenContext {
  if (!project) return { startArms: ['knife', 'pistol'], gameArms: ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'] };
  const ws = project.settings.weapons as Record<string, { start?: boolean } | undefined>;
  const startArms = Object.keys(ws).filter((id) => ws[id]?.start);
  const placed = new Set<string>();
  for (const l of project.levels) for (const f of l.floors) for (const t of f.things) if (t.type.startsWith('weapon_')) placed.add(t.type.slice(7));
  // QGN-1: the game's own weapons are always in the settings, so only the pack weapons there count (the creator set them up).
  const used = [...new Set([...startArms, ...placed, ...Object.keys(ws).filter((id) => !isClassicWeapon(id))])];
  // A new game (only its start weapons so far): the game's original six.
  const gameArms = used.length >= 3 ? used : [...new Set([...used, ...DEFAULT_CONTEXT.gameArms])];
  return { startArms: startArms.length ? startArms : ['knife', 'pistol'], gameArms };
}

/** Give a generated map (and its documents) fresh ids, so it can sit in a project next to anything. */
function freshIds(level: Level, docs: StoryDocument[]): { level: Level; docs: StoryDocument[] } {
  const remap = new Map<string, string>();
  remap.set(level.id, makeId('lvl'));
  for (const f of level.floors) {
    remap.set(f.id, makeId('flr'));
    for (const t of f.things) remap.set(t.id, makeId('thg'));
  }
  for (const e of level.story.events) remap.set(e.id, makeId('evt'));
  // A mission brief's documents keep their ids (made from the brief): regenerating the mission updates them.
  for (const d of docs) if (!d.id.startsWith('doc_b_')) remap.set(d.id, makeId('doc'));
  const text = JSON.stringify({ level, docs }).replace(/"([A-Za-z0-9_-]+)"/g, (m, k: string) => (remap.has(k) ? `"${remap.get(k)}"` : m));
  return JSON.parse(text);
}

/** Put story items in a list, replacing those with the same id (a mission brief's, generated again). */
function upsert<T extends { id: string }>(list: readonly T[], add: readonly T[] | undefined): T[] {
  if (!add?.length) return [...list];
  const ids = new Set(add.map((x) => x.id));
  return [...list.filter((x) => !ids.has(x.id)), ...add];
}

/** Add a generated map to a project. `episode`: put it last in that episode. */
export function addGenerated(
  project: Project,
  r: GenResult,
  o: { name?: string; episode?: string | null } = {},
): { project: Project; levelId: string; musicId: string | null } {
  const { level: fresh, docs } = freshIds(r.level, r.documents);
  let level: Level = { ...fresh, name: (o.name ?? fresh.name).slice(0, 80) };
  let assets = project.assets;
  let musicId: string | null = null;
  if (r.music) {
    const had = findMadeMusic(project, r.music.recipe);
    if (had) musicId = had.id;
    else {
      const a = musicAsset(r.music.recipe, r.music.name);
      assets = [...assets, a];
      musicId = a.id;
    }
    level = { ...level, environment: { ...level.environment, music: musicId } };
  }
  const ep = o.episode && project.episodes.some((e) => e.id === o.episode) ? o.episode : null;
  return {
    project: {
      ...project,
      assets,
      levels: [...project.levels, level],
      story: {
        ...project.story,
        documents: upsert(project.story.documents, docs),
        dialogues: upsert(project.story.dialogues, r.dialogues),
        speakers: upsert(project.story.speakers, r.speakers),
        sequences: upsert(project.story.sequences, r.sequences),
      },
      episodes: ep ? project.episodes.map((e) => (e.id === ep ? { ...e, levels: [...e.levels, level.id] } : e)) : project.episodes,
    },
    levelId: level.id,
    musicId,
  };
}

export interface RunOptions {
  count: number;
  /** Each map a different theme (else all the first map's). */
  varyThemes: boolean;
  /** Keep one music style across the run (the first map's genre). */
  sameMusic: boolean;
  name?: string;
}

const LADDER: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

/** Generate a run: maps in order, difficulty and complexity climbing, codes following on from the first. */
export function generateRun(raw: Partial<GenOptions>, run: RunOptions, ctx: GenContext = DEFAULT_CONTEXT): GenResult[] {
  const o = normalizeOptions(raw);
  const count = Math.max(2, Math.min(20, Math.round(run.count)));
  const themes = allThemes().map((t) => t.id);
  const out: GenResult[] = [];
  const used: string[] = [];
  const startAt = Math.max(0, LADDER.indexOf(o.difficulty));
  let genre: GenreId | null = null;
  let first = o.theme;
  for (let k = 0; k < count; k++) {
    const code = k === 0 ? o.code : nextCode(o.code, k);
    const theme = run.varyThemes && k > 0 ? themes[(Math.max(0, themes.indexOf(first)) + k) % themes.length] : first;
    const step = k / (count - 1);
    const difficulty = LADDER[Math.min(LADDER.length - 1, startAt + Math.floor(step * 2))];
    const complexity = Math.min(5, o.complexity + Math.floor(step * 2));
    // GF: a run from the Random theme keeps mixed weapons on every map, not only the first.
    const byChance = o.themeByChance || !allThemes().some((t) => t.id === o.theme);
    const opts: GenOptions = { ...o, code, theme, difficulty, complexity, mode: o.mode === 'coop' ? 'coop' : 'campaign', ...(byChance ? { themeByChance: true } : {}) };
    // The run's earlier maps' layouts are avoided (the last few), so no two maps of a run read as one layout.
    const avoid = out.map((m) => m.signature).filter((x): x is NonNullable<typeof x> => !!x).slice(-6);
    let r = generateMap(opts, avoid.length ? { ...ctx, avoid } : ctx);
    // Fail closed: a map that did not pass is replaced by the next codes' (the same each time); still none, it stays !ok.
    for (let j = 1; !r.ok && j <= 4; j++) r = generateMap({ ...opts, code: nextCode(code, 1000 + j) }, avoid.length ? { ...ctx, avoid } : ctx);
    if (k === 0) first = r.resolved.theme;
    // Music: no track twice in a row; one style across the run when asked (a made tune in that style if need be).
    if (opts.music && r.music) {
      let m = repickMusic(r, used.slice(-1));
      if (run.sameMusic && genre && m.genre !== genre) {
        const name = `${r.summary.themeName} ${code.slice(0, 4)}`;
        m = { ...m, source: 'made', track: null, name, genre, recipe: { ...m.recipe, name, genre } };
      }
      r = withMusic(r, m);
      genre ??= m.genre;
      used.push(m.track ?? m.name);
    }
    out.push(r);
  }
  return out;
}

/** Add a run's maps to a project as a new episode. */
export function addRun(project: Project, maps: GenResult[], name: string): { project: Project; episodeId: string; levelIds: string[] } {
  let p = project;
  const ids: string[] = [];
  maps.forEach((r, k) => {
    const added = addGenerated(p, r, { name: `${name} ${k + 1}: ${r.summary.themeName}` });
    p = added.project;
    ids.push(added.levelId);
  });
  const ep = newEpisode(name, ids);
  return { project: { ...p, episodes: [...p.episodes, ep] }, episodeId: ep.id, levelIds: ids };
}
