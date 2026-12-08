/**
 * Export runs PROG's one playability check (src/project/playable) on every map it ships (DQA-19, the coordinator's
 * rule): a game-pack export refuses a map that fails the strict check, as generation does (owner spec 6.4); an
 * ordinary export of the creator's own project never refuses for it, but lists each map a player would be stuck on
 * (a warning in the Export window, `stuck` in sfm.exportGame's answer). Results are kept per map version: the store keeps an unchanged map the same object, so a
 * second export (or the Export window drawing again) does not check it again.
 */
import { mapTypesOf, modeOffered } from '../project/mapTypes';
import { MATCH_MODES } from '../project/multiplayer';
import { checkPlayable, type PlayMode } from '../project/playable';
import type { ExportSelection } from '../project/release';
import type { Story } from '../project/story';
import type { Level, Project } from '../project/types';

/** A map the export would ship that cannot be finished (or played) in a mode the game offers it for. */
export interface StuckMap {
  mapId: string;
  map: string;
  mode: PlayMode;
  reason: string;
}

const MODE_NAME: Record<PlayMode, string> = { campaign: 'campaign', coop: 'co-op', deathmatch: 'deathmatch', team: 'team', horde: 'horde' };

const cache = new WeakMap<Level, { story: Story | undefined; results: Map<string, string> }>();
let checks = 0;
/** How many checks ran (not answered from the cache): for tests. */
export const playChecksRun = (): number => checks;

/** Why the map cannot be finished in the mode ('' when it can), from the cache when this version was checked. */
function whyStuck(level: Level, mode: PlayMode, story: Story | undefined, strict: boolean): string {
  let c = cache.get(level);
  if (!c || c.story !== story) {
    c = { story, results: new Map() };
    cache.set(level, c);
  }
  const key = `${mode}|${strict ? 'strict' : 'plain'}`;
  let why = c.results.get(key);
  if (why === undefined) {
    checks++;
    const r = checkPlayable(level, { mode, story, strict });
    why = r.ok ? '' : (r.failures[0]?.message ?? 'it cannot be finished');
    c.results.set(key, why);
  }
  return why;
}

/**
 * The maps of `part` (what the export holds) a player could not finish, each in the first mode that fails: the
 * campaign for every map marked for it, and each multiplayer mode a map is marked for by name and the game offers.
 * `strict`: generated content's rule (a pack export); plain: the creator's own maps (only what strands a player).
 */
export function stuckMaps(project: Project, part: Project, strict: boolean): StuckMap[] {
  const out: StuckMap[] = [];
  for (const shipped of part.levels) {
    // The project's own object (the cache knows it); the exported copy when it is not there.
    const level = project.levels.find((l) => l.id === shipped.id) ?? shipped;
    const types = mapTypesOf(level);
    const modes: PlayMode[] = [
      ...(types.campaign ? (['campaign'] as const) : []),
      ...MATCH_MODES.filter((m) => level.modes?.[m] === true && modeOffered(part, m)),
    ];
    for (const mode of modes) {
      const why = whyStuck(level, mode, project.story, strict);
      if (why) {
        out.push({ mapId: level.id, map: level.name, mode, reason: why });
        break;
      }
    }
  }
  return out;
}

/** '"Harbour Road" cannot be finished (campaign): the exit is behind a wall.' */
export function stuckMessage(s: StuckMap): string {
  const how = s.mode === 'campaign' || s.mode === 'coop' ? 'cannot be finished' : 'cannot be played';
  return `"${s.map}" ${how} (${MODE_NAME[s.mode]}): ${s.reason.replace(/\.$/, '')}.`;
}

/** The preset is one a game pack made (its full game, demo or selected maps): the pack's rule applies. */
export function isPackExport(project: Project, preset: (ExportSelection & { id?: string }) | null | undefined): boolean {
  return !!preset?.id && (project.packs ?? []).some((pk) => pk.export.presets.includes(preset.id!));
}
