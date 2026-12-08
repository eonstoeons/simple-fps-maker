/**
 * PROG: the playability check over a whole project: one map in each mode it is for, a campaign's maps in order, or
 * every map of a game pack. Hand-made maps get the creator's rules (advice stays advice, jumping counts when the game
 * allows it); `strict` gives a generator's rules.
 */
import { mapTypesOf, typesChosen } from '../mapTypes';
import type { Level, Project } from '../types';
import { checkPlayable, type Finding, type PlayMode } from './index';

export interface MapCheck {
  levelId: string;
  name: string;
  mode: PlayMode;
  ok: boolean;
  /** Proven finishable on every difficulty (false with ok true: too many switches and story steps to be sure). */
  finishable: boolean;
  failures: Finding[];
  warnings: Finding[];
}

export interface ProjectCheck {
  ok: boolean;
  maps: MapCheck[];
  /** Plain sentences, one per failed map ("Map 2 (campaign): …"). */
  problems: string[];
  /** Plain sentences, one per hand-made map the checker could not prove either way (play it through to be sure). */
  unproven: string[];
}

const has = (level: Level, ...types: string[]) => level.floors.some((f) => f.things.some((t) => types.includes(t.type)));

/** The modes a map is checked in: those chosen for it; an older map (every type) only in those it is set up for. */
export function modesOf(level: Level): PlayMode[] {
  const t = mapTypesOf(level);
  const chosen = typesChosen(level);
  const out: PlayMode[] = [];
  // Co-op covers playing it alone too.
  if (t.coop && (chosen || has(level, 'start_coop'))) out.push('coop');
  else if (t.campaign && (chosen || has(level, 'player_start'))) out.push('campaign');
  if (t.deathmatch && (chosen || has(level, 'start_dm'))) out.push('deathmatch');
  if (t.team && (chosen || has(level, 'start_red', 'start_blue'))) out.push('team');
  if (t.horde && (chosen || has(level, 'horde_spawn'))) out.push('horde');
  return out;
}

/** One map, in each of its modes (or just `only`). */
export function checkMapIn(project: Project, levelId: string, o: { strict?: boolean; only?: PlayMode[] } = {}): MapCheck[] {
  const level = project.levels.find((l) => l.id === levelId);
  if (!level) return [];
  return (o.only ?? modesOf(level)).map((mode) => {
    const r = checkPlayable(level, { mode, story: project.story, strict: o.strict, jump: project.settings.allowJump, runSpeed: project.settings.player.runSpeed });
    return { levelId, name: level.name, mode, ok: r.ok, finishable: r.finishable, failures: r.failures, warnings: r.warnings };
  });
}

function sum(maps: MapCheck[]): ProjectCheck {
  const problems = maps.filter((m) => !m.ok).map((m) => `${m.name} (${m.mode}): ${m.failures[0]?.message ?? 'it cannot be finished.'}`);
  const unproven = maps
    .filter((m) => m.ok && !m.finishable)
    .map(
      (m) => `${m.name} (${m.mode}): the checker couldn't prove it can be finished (too many switches and story steps to follow). Play it through to be sure.`,
    );
  return { ok: problems.length === 0, maps, problems, unproven };
}

/** The maps of a campaign (every episode in it, in order), or of every episode, or the start map: as campaign maps. */
export function campaignLevels(project: Project, campaignId?: string): string[] {
  const camp = campaignId ? project.campaigns.find((c) => c.id === campaignId) : project.campaigns[0];
  const episodes = camp ? camp.episodes.map((id) => project.episodes.find((e) => e.id === id)).filter((e) => !!e) : project.episodes;
  const ids = [...new Set(episodes.flatMap((e) => e!.levels))];
  return ids.length ? ids : [project.settings.startLevelId].filter((id) => project.levels.some((l) => l.id === id));
}

/** Every map of a campaign, as it is played (co-op maps in co-op, which covers playing alone). */
export function checkCampaign(project: Project, campaignId?: string, o: { strict?: boolean } = {}): ProjectCheck {
  const maps = campaignLevels(project, campaignId).flatMap((id) => {
    const level = project.levels.find((l) => l.id === id);
    if (!level) return [];
    const only: PlayMode[] = [mapTypesOf(level).coop && typesChosen(level) ? 'coop' : 'campaign'];
    return checkMapIn(project, id, { strict: o.strict, only });
  });
  return sum(maps);
}

/** Every map of the project (a game pack), in every mode it is for. */
export function checkPack(project: Project, o: { strict?: boolean } = {}): ProjectCheck {
  return sum(project.levels.flatMap((l) => checkMapIn(project, l.id, o)));
}
