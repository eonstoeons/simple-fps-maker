/**
 * Putting generated maps into a project (pure: a project in, a project out, for the editor's one-step edit and for
 * scripts). A map gets fresh ids (the generator's own are the same every time, so the same code twice would clash),
 * its notes become story documents, and its music becomes a made tune (the same tune is reused, never added twice).
 * A run is a new episode of maps in order, with difficulty climbing and no track twice in a row.
 */
import { newEpisode } from '../campaign';
import { makeId } from '../ids';
import { findMadeMusic, musicAsset } from '../music';
import type { Difficulty, Level, Project } from '../types';
import type { StoryDocument } from '../story';
import { generateMap, nextCode, normalizeOptions, type GenContext, type GenOptions, type GenResult } from './index';
import { pickMusic, type MusicPick } from './music';
import { resolve } from './index';

/** What the generator needs to know about a project: the weapons the player starts with and the ones the game uses. */
export function contextOf(project: Project | null): GenContext {
  if (!project) return { startArms: ['knife', 'pistol'], gameArms: ['knife', 'pistol', 'shotgun', 'rifle', 'minigun', 'rocket'] };
  const ws = project.settings.weapons as Record<string, { start?: boolean } | undefined>;
  const startArms = Object.keys(ws).filter((id) => ws[id]?.start);
  const placed = new Set<string>();
  for (const l of project.levels) for (const f of l.floors) for (const t of f.things) if (t.type.startsWith('weapon_')) placed.add(t.type.slice(7));
  const gameArms = [...new Set([...startArms, ...placed, ...Object.keys(ws)])];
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
  for (const d of docs) remap.set(d.id, makeId('doc'));
  const text = JSON.stringify({ level, docs }).replace(/"([A-Za-z0-9_-]+)"/g, (m, k: string) => (remap.has(k) ? `"${remap.get(k)}"` : m));
  return JSON.parse(text);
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
      story: { ...project.story, documents: [...project.story.documents, ...docs] },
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
export function generateRun(raw: Partial<GenOptions>, run: RunOptions, ctx: GenContext, themes: string[]): GenResult[] {
  const o = normalizeOptions(raw);
  const count = Math.max(2, Math.min(20, Math.round(run.count)));
  const out: GenResult[] = [];
  const used: string[] = [];
  const startAt = Math.max(0, LADDER.indexOf(o.difficulty));
  let genre: string | null = null;
  for (let k = 0; k < count; k++) {
    const code = k === 0 ? o.code : nextCode(o.code, k);
    const theme = run.varyThemes && k > 0 ? themes[(themes.indexOf(o.theme === 'random' ? themes[0] : o.theme) + k) % themes.length] : o.theme;
    const step = count > 1 ? k / (count - 1) : 0;
    const difficulty = LADDER[Math.min(LADDER.length - 1, startAt + Math.floor(step * 2))];
    const complexity = Math.min(5, o.complexity + Math.floor(step * 2));
    const opts: GenOptions = { ...o, code, theme, difficulty, complexity, mode: o.mode === 'campaign' || o.mode === 'coop' ? o.mode : 'campaign' };
    let r = generateMap(opts, ctx);
    // Music: no track twice in a row; one style across the run when asked.
    if (opts.music && r.music) {
      const res = resolve(opts);
      const pick = pickMusic({
        theme: res.theme,
        mix: null,
        mode: opts.mode,
        setting: r.resolved.setting,
        weather: r.level.environment.weather ?? 'none',
        sky: r.level.environment.sky,
        mood: opts.musicMood,
        chaos: opts.chaos,
        code: opts.code,
        avoid: used.slice(-1),
      });
      const keepStyle: MusicPick =
        run.sameMusic && genre && pick.genre !== genre
          ? { ...pick, recipe: { ...pick.recipe, genre: genre as typeof pick.genre }, source: 'made' as const, track: null }
          : pick;
      r = { ...r, music: keepStyle, summary: { ...r.summary, music: `${keepStyle.name} (${keepStyle.mood})` } };
      genre ??= keepStyle.genre;
      used.push(keepStyle.track ?? keepStyle.name);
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
