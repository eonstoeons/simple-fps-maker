/**
 * The editor's two extra play buttons (spec 1 §5.6), on the same game runtime as exported games:
 * - Play from Title Screen: the game as players get it (what the export plays), from its title screen, with every
 *   menu (Campaign, Co-op, Horde, Multiplayer, Join a Game) and the map cards' automatic pictures.
 * - Test Multiplayer: the multiplayer setup screen opens at once on the current map, with three bots and a mode that
 *   suits the map; the owner can change the mode, bots and difficulty, then Start.
 */
import { parseTarget, playTargetFor } from '../project/campaign';
import { mapTypesOf, testModeFor } from '../project/mapTypes';
import { MATCH_MODES, MAX_PLAYERS, type MatchMode } from '../project/multiplayer';
import type { Project } from '../project/types';
import type { Seat } from '../player/padSeats';
import { withMapShots } from './mapShots';
import { store } from './store';

/** The playtest's game copy with the maps' automatic pictures (made now, or kept from before). */
async function addShots(project: Project): Promise<void> {
  const shots = await withMapShots(project);
  const byId = new Map(shots.levels.map((l) => [l.id, l.shot]));
  store.patchPlay((play) => {
    const levels = play.bundle.project.levels.map((l) => (byId.get(l.id) && !l.picture ? { ...l, shot: byId.get(l.id)! } : l));
    return { ...play, bundle: { ...play.bundle, project: { ...play.bundle.project, levels } } };
  });
}

/** Play from Title Screen. Resolves true once the game is running (its pictures follow a moment later). */
export async function playFromTitle(): Promise<boolean> {
  const project = store.getState().project;
  if (!project || store.getState().play) return false;
  if (!store.startPlay(parseTarget(project.settings.export.play), true)) return false;
  store.patchPlay((play) => ({ ...play, asGame: true }));
  await addShots(project);
  return true;
}

export interface TestMatch {
  levelId?: string;
  mode?: MatchMode;
  bots?: number;
}

/** Why a map cannot be tested in a mode (null: it can). */
export function testProblem(project: Project, levelId: string, mode: MatchMode): string | null {
  const level = project.levels.find((l) => l.id === levelId);
  if (!level) return 'There is no such map.';
  if (!mapTypesOf(level)[mode]) return `"${level.name}" is not a ${mode === 'team' ? 'Team' : mode === 'coop' ? 'Co-op' : mode[0].toUpperCase() + mode.slice(1)} map. Tick it in Map properties → This map is for.`;
  return null;
}

/** Test Multiplayer: the setup screen for the map (the current one), a mode that suits it, three bots. */
export async function testMultiplayer(opts: TestMatch = {}): Promise<boolean> {
  const s = store.getState();
  const project = s.project;
  const levelId = opts.levelId ?? s.levelId;
  if (!project || !levelId || s.play) return false;
  const level = project.levels.find((l) => l.id === levelId);
  if (!level) return false;
  const mode = opts.mode ?? testModeFor(level, project);
  const why = testProblem(project, levelId, mode);
  if (why) {
    store.openDialog({ kind: 'notice', title: 'Cannot test this map in multiplayer yet', message: why });
    return false;
  }
  const bots = Math.max(0, Math.min(MAX_PLAYERS - 1, Math.round(opts.bots ?? 3)));
  // Multiplayer may be off: the test still runs (the game copy has it on), the project is not changed.
  if (!store.startPlay(playTargetFor(project, levelId), true)) return false;
  const mp = project.settings.multiplayer;
  store.patchPlay((play) => {
    const on = { ...play.bundle.project, settings: { ...play.bundle.project.settings, multiplayer: { ...mp, enabled: true, modes: { ...mp.modes, [mode]: true } } } };
    return { ...play, mp: { mode, levelId, bots }, bundle: { ...play.bundle, project: on } };
  });
  await addShots(project);
  return true;
}

/** A multiplayer mode the map has, for the Test Multiplayer button (null: it has none). */
export function testableMode(project: Project, levelId: string | null): MatchMode | null {
  const level = levelId ? project.levels.find((l) => l.id === levelId) : undefined;
  if (!level) return null;
  const t = mapTypesOf(level);
  return MATCH_MODES.some((m) => t[m]) ? testModeFor(level, project) : null;
}

export interface TestSplit {
  levelId?: string;
  /** Co-op (the default: every map can be played together), or a versus mode the map is made for. */
  mode?: MatchMode;
  /** The players and their controllers (building together hands them over); absent: they join on the setup screen. */
  seats?: Seat[];
  /** Straight into the game (the seats are given); false: the split-screen setup first. */
  go?: boolean;
}

/** Split-screen on this map: the setup screen (players join with their controllers), or straight into the game. */
export async function testSplitScreen(opts: TestSplit = {}): Promise<boolean> {
  const s = store.getState();
  const project = s.project;
  const levelId = opts.levelId ?? s.levelId;
  if (!project || !levelId || s.play) return false;
  const level = project.levels.find((l) => l.id === levelId);
  if (!level) return false;
  const mode = opts.mode ?? 'coop';
  const why = mode === 'coop' ? null : testProblem(project, levelId, mode);
  if (why) {
    store.openDialog({ kind: 'notice', title: 'Cannot play this map in split-screen yet', message: why });
    return false;
  }
  if (!store.startPlay(playTargetFor(project, levelId), true)) return false;
  store.patchPlay((play) => ({ ...play, split: { levelId, mode, seats: opts.seats ?? null, go: !!opts.go && !!opts.seats?.length } }));
  return true;
}
