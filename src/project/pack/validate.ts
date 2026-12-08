/**
 * Checking a game pack as a whole (owner spec 12.5), not only map by map. Each map: PROG's one playability check
 * (src/project/playable, strict, as for every generated map) decides whether it can be finished (campaign and co-op)
 * or played (horde and arenas); this file adds what belongs to the pack: the right map types, the mode's markers,
 * the editor's errors, its music there. The pack: the campaign's maps in order, every title-screen menu with maps
 * behind it, and the full-game export holding every map and its music.
 */
import { getTexture } from '../../assets/builtin';
import { makePlan } from '../campaign';
import type { GenResult } from '../generator';
import { mapTypesOf, titleModes, type MapType } from '../mapTypes';
import { trimProject } from '../release';
import { checkPlayable, type PlayMode } from '../playable';
import type { Level, Project } from '../types';
import { validateAll } from '../validate';
import type { GamePack, PackMapCheck, PackValidation } from './types';

const MODE_NAME: Record<MapType, string> = { campaign: 'campaign', coop: 'co-op', deathmatch: 'deathmatch', team: 'team', horde: 'horde' };
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** A map's own checks for its mode, in plain sentences (empty: fine). */
export function checkPackMap(project: Project, level: Level, mode: MapType, o: { coop?: boolean; music?: boolean; result?: GenResult } = {}): string[] {
  const out: string[] = [];
  const types = mapTypesOf(level);
  if (!types[mode]) out.push(`It is not marked as a ${MODE_NAME[mode]} map.`);
  if (mode === 'campaign' && o.coop && !types.coop) out.push('It is not marked for co-op.');
  if (mode !== 'campaign' && project.episodes.some((e) => e.levels.includes(level.id)))
    out.push('It is in an episode, so it would be played as a campaign map.');
  if (o.result && !o.result.ok) out.push(...o.result.check.failures.slice(0, 3).map((f) => `The generator's check: ${f}.`));
  for (const p of validateAll(level, (id) => !!getTexture(id) || project.assets.some((a) => a.id === id), project.story))
    if (p.severity === 'error') out.push(p.message);
  // Markers the mode needs.
  const all = level.floors.flatMap((f, fi) => f.things.map((t) => ({ t, fi })));
  const count = (type: string) => all.filter((x) => x.t.type === type).length;
  if (mode === 'campaign' && !count('exit')) out.push('It has no exit.');
  if (mode === 'campaign' && o.coop && !count('start_coop')) out.push('It has no co-op starts.');
  if (mode === 'deathmatch' && count('start_dm') < 4) out.push(`It has only ${plural(count('start_dm'), 'deathmatch start')} (4 or more are needed).`);
  if (mode === 'team' && (count('start_red') < 2 || count('start_blue') < 2)) out.push('One team has fewer than 2 starts.');
  if (mode === 'horde' && count('horde_spawn') < 2) out.push(`It has only ${plural(count('horde_spawn'), 'enemy entry')} (2 or more are needed).`);
  if (!all.some((x) => x.t.type === 'player_start')) out.push('It has no player start.');
  // Can it be finished (or played)? PROG's check is the verdict; a co-op campaign map is checked for co-op too.
  const modes: PlayMode[] = mode === 'campaign' && o.coop ? ['campaign', 'coop'] : [mode];
  for (const m of modes) {
    const r = checkPlayable(level, { mode: m, story: project.story, strict: true });
    if (!r.ok) out.push(...r.failures.slice(0, 4).map((f) => (m === 'coop' && mode === 'campaign' ? `In co-op: ${f.message}` : f.message)));
  }
  if (o.music) {
    const m = level.environment.music;
    if (!m) out.push('It has no music.');
    else if (!project.assets.some((a) => a.id === m)) out.push('Its music is missing from the project.');
  }
  return [...new Set(out)];
}

/** The pack's maps and the pack as a whole. `results`: the generator's results for maps just made (their own checks). */
/** The pack's maps, each with its mode and a label that still reads when the map is gone ("Horde map 2"). */
function packList(pack: GamePack): { levelId: string; mode: MapType; label: string }[] {
  const each = (mode: MapType, ids: string[], what: string) =>
    ids.map((levelId, i) => ({ levelId, mode, label: `${what} map ${i + 1}${ids.length > 1 ? ` of ${ids.length}` : ''}` }));
  return [
    ...each('campaign', pack.campaign?.levels ?? [], 'Campaign'),
    ...each(
      'horde',
      pack.horde.map((m) => m.levelId),
      'Horde',
    ),
    ...each(
      'deathmatch',
      pack.deathmatch.map((m) => m.levelId),
      'Deathmatch',
    ),
    ...each(
      'team',
      pack.team.map((m) => m.levelId),
      'Team',
    ),
  ];
}

/**
 * What of the pack is gone from the project since it was made (deleted maps, campaign or cover), in sentences. Quick:
 * nothing is played; a pack with any of these is not complete any more (DQA-18).
 */
export function packMissing(project: Project, pack: GamePack): string[] {
  const have = new Set(project.levels.map((l) => l.id));
  const out = packList(pack)
    .filter((x) => !have.has(x.levelId))
    .map((x) => `${x.label} was deleted from the project.`);
  if (pack.campaign && !project.campaigns.some((c) => c.id === pack.campaign!.campaignId)) out.push('The campaign was deleted from the project.');
  if (pack.cover && !project.assets.some((a) => a.id === pack.cover)) out.push('The cover picture is missing from the project.');
  return out;
}

export function checkPack(project: Project, pack: GamePack, results?: ReadonlyMap<string, GenResult>): Omit<PackValidation, 'leftOut' | 'at'> {
  const maps: PackMapCheck[] = [];
  const problems: string[] = [];
  const byId = new Map(project.levels.map((l) => [l.id, l]));
  const list = packList(pack);
  const label = new Map(list.map((x) => [x.levelId, x.label]));
  for (const { levelId, mode } of list) {
    const level = byId.get(levelId);
    const p = level
      ? checkPackMap(project, level, mode, { coop: pack.campaign?.coop, music: pack.options.music, result: results?.get(levelId) })
      : ['It was deleted from the project.'];
    maps.push({ levelId, mode, ok: !p.length, problems: p });
  }
  const name = (id: string) => byId.get(id)?.name ?? label.get(id) ?? 'A map';
  for (const m of maps) for (const p of m.problems) problems.push(`${name(m.levelId)}: ${p}`);

  // The campaign: its episodes and maps in the order the pack has them, and playable as one game.
  if (pack.campaign) {
    const c = project.campaigns.find((x) => x.id === pack.campaign!.campaignId);
    if (!c) problems.push('The campaign is missing from the project.');
    else {
      const plan = makePlan(project, { kind: 'campaign', id: c.id });
      const order = plan.episodes.flatMap((e) => e.levels);
      if (order.join() !== pack.campaign.levels.join()) problems.push(`The campaign "${c.name}" does not play its maps in the pack's order.`);
      if (!order.length) problems.push(`The campaign "${c.name}" has no maps to play.`);
    }
  }
  // The title screen: every mode of the pack offered, with maps behind it.
  const offered = titleModes(project, pack.campaign?.levels.length ?? 0);
  const left = (t: MapType) => list.filter((x) => (x.mode === t || (t === 'coop' && x.mode === 'campaign')) && byId.has(x.levelId)).length;
  for (const t of Object.keys(pack.modes) as MapType[])
    if (pack.modes[t] && !offered[t])
      problems.push(
        left(t)
          ? `The title screen would not offer ${MODE_NAME[t]}: turn it on in Game settings → Multiplayer.`
          : `The title screen would not offer ${MODE_NAME[t]}: its maps were deleted from the project.`,
      );
  if (pack.cover && !project.assets.some((a) => a.id === pack.cover)) problems.push('The cover picture is missing from the project.');
  // The full game as exported: every map and its music in it.
  const trimmed = trimProject(project, {
    campaigns: pack.campaign ? [pack.campaign.campaignId] : [],
    episodes: [],
    maps: list.filter((x) => x.mode !== 'campaign').map((x) => x.levelId),
    horde: false,
    arena: false,
  }).project;
  const kept = new Set(trimmed.levels.map((l) => l.id));
  const assets = new Set(trimmed.assets.map((a) => a.id));
  const lost = list.filter((x) => byId.has(x.levelId) && !kept.has(x.levelId));
  if (lost.length) problems.push(`The exported game would leave out ${plural(lost.length, 'map')}: ${lost.map((x) => name(x.levelId)).join(', ')}.`);
  const noMusic = trimmed.levels.filter((l) => l.environment.music && !assets.has(l.environment.music));
  if (noMusic.length) problems.push(`The exported game would be missing the music of ${plural(noMusic.length, 'map')}.`);

  const ok = !problems.length && maps.every((m) => m.ok);
  return { ok, summary: packSummary(pack, ok, problems.length), maps, problems: [...new Set(problems)].slice(0, 60) };
}

/** "5 campaign maps, 3 horde maps, 4 arena maps, all checked and finishable." */
export function packSummary(pack: GamePack, ok: boolean, problems: number): string {
  const arena = pack.deathmatch.length + pack.team.length;
  const parts = [
    pack.campaign ? plural(pack.campaign.levels.length, 'campaign map') : '',
    pack.horde.length ? plural(pack.horde.length, 'horde map') : '',
    arena
      ? `${plural(arena, 'arena map')}${pack.team.length && pack.deathmatch.length ? ` (${pack.deathmatch.length} deathmatch, ${pack.team.length} team)` : ''}`
      : '',
  ].filter(Boolean);
  const what = parts.length ? parts.join(', ') : 'No maps';
  return ok ? `${what}, all checked and finishable.` : `${what}; ${plural(problems, 'problem')} to fix before it is ready.`;
}
