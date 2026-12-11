/**
 * Generate a game pack (owner spec Part 12): a whole game in one go. A campaign with its episodes (the campaign
 * generator), standalone horde, deathmatch and team maps that reinterpret the campaign's places (Part 11), music on
 * every map, the title-screen modes, export presets (full pack, demo, selected maps), and checks on every map and
 * on the pack as a whole before it is shown. The same options and seed make the same pack.
 *
 * Step by step (startPackBuild), so a window can say how far it is; generatePack does it all at once.
 */
import { hashString, Rng } from '../../music/rng';
import { planCampaign } from '../campaigngen/bible';
import { planIdFor, startCampaignBuild, untouchedStarter, type CampaignBuild } from '../campaigngen/build';
import { GENRE_IDS, type Bible, type CampaignSettings, type GenreId, type Place } from '../campaigngen/types';
import { genreName } from '../campaigngen/world';
import { codeFrom, nextCode, type GenContext, type GenResult } from '../generator';
import { generateArena } from '../generator/arena';
import { placeKindById } from '../generator/places';
import { addGenerated, contextOf } from '../generator/project';
import { setMapTypes, type MapType } from '../mapTypes';
import { normalizeMultiplayer, type MatchMode } from '../multiplayer';
import { planWithCheck, rememberCampaign, type OriginalityResult } from '../originality';
import { checkPlayable } from '../playable';
import { newPreset, type ExportPreset } from '../release';
import type { Project } from '../types';
import { makeId } from '../ids';
import { addCoopStarts } from './coop';
import { normalizePackOptions } from './save';
import { checkPack } from './validate';
import type { GamePack, PackMap, PackOptions } from './types';

export type StandaloneMode = 'horde' | 'deathmatch' | 'team';

export interface PackResult {
  /** The project with the pack in it (not yet in the editor: one undo step when it is). */
  project: Project;
  pack: GamePack;
  /** The campaign's originality check, or null (no campaign). */
  originality: OriginalityResult | null;
  /** Milliseconds it took. */
  ms: number;
}

export interface PackBuildOptions {
  ctx?: GenContext;
  now?: () => number;
  /** When it was made (ms since 1970; tests: 0). */
  createdAt?: number;
}

/** A pack being built a step at a time: step() does the next piece, finish() the rest and the checks. */
export interface PackBuild {
  total: number;
  done: number;
  /** What the next step does, in plain words ("Making campaign map 2 of 5"). */
  doing(): string;
  step(): boolean;
  finish(): PackResult;
}

const MODE_WORD: Record<StandaloneMode, string> = { horde: 'horde', deathmatch: 'deathmatch', team: 'team' };
/** Map names after a place: "Ashford Hospital: Last Stand". */
const SUFFIX: Record<StandaloneMode, string[]> = {
  horde: ['Last Stand', 'Holdout', 'Siege', 'Barricades', 'Final Hour'],
  deathmatch: ['Arena', 'Crossfire', 'Killing Floor', 'Pit', 'Showdown'],
  team: ['Battleground', 'Front Line', 'Standoff', 'No Man’s Land', 'Stronghold'],
};

const isGenre = (t: string): t is GenreId => (GENRE_IDS as readonly string[]).includes(t);

/** The pack's own theme choices made definite: Random Everything picks from the seed. */
export function packThemes(o: PackOptions): { primary: GenreId; secondary: GenreId | null } {
  const rng = new Rng(hashString(`pack|${o.seed}|themes`));
  const primary = isGenre(o.theme) ? o.theme : rng.pick(GENRE_IDS);
  const others = GENRE_IDS.filter((g) => g !== primary);
  const secondary = o.theme2 && isGenre(o.theme2) && o.theme2 !== primary ? o.theme2 : o.theme === 'random' && rng.next() < 0.5 ? rng.pick(others) : null;
  return { primary, secondary };
}

/** The campaign generator's settings for the pack's campaign. */
export function campaignSettingsFor(o: PackOptions): Partial<CampaignSettings> {
  const t = packThemes(o);
  return {
    length: o.campaign.count,
    genre: t.primary,
    genre2: t.secondary,
    seed: o.seed,
    story: o.campaign.story ? 0.6 : 0.2,
    documents: o.campaign.story ? 0.5 : 0,
    mapSize: o.size,
    difficulty: o.campaign.difficulty,
    // DESC: what a description asked of the campaign (sliders it set, its story); nothing when there was none.
    ...((o.tune ?? {}) as Partial<CampaignSettings>),
    ...(o.brief ? { brief: o.brief } : {}),
    // GAMEPLAY (owner, 2026-12-11): the pack's campaign is gameplay only; the creator adds their own story afterwards.
    // (campaign.story is still read from older saved choices and scripts, and changes nothing now.)
    gameplayOnly: true,
  };
}

/** The places of the campaign's world, those the campaign visits first, in visiting order. */
function worldPlaces(b: Bible | null): Place[] {
  if (!b) return [];
  const seen = new Set<string>();
  const out: Place[] = [];
  for (const m of b.outline)
    if (!seen.has(m.place)) {
      seen.add(m.place);
      const p = b.world.places.find((x) => x.id === m.place);
      if (p) out.push(p);
    }
  for (const p of b.world.places) if (!seen.has(p.id)) out.push(p);
  return out;
}

const themeOfPlace = (p: Place): string => placeKindById(p.kind)?.theme ?? p.theme;

interface Planned {
  mode: StandaloneMode;
  index: number;
  theme: string;
  place: Place | null;
  code: string;
}

/** What each horde, deathmatch and team map will be: its theme, the place it reinterprets, its code. */
export function planStandalone(o: PackOptions, b: Bible | null): Planned[] {
  const t = packThemes(o);
  // One theme for everything: only the world's places of that theme (a western pack has no horror monastery arena).
  const all = worldPlaces(b);
  const places = o.themeMode === 'one' ? all.filter((p) => themeOfPlace(p) === t.primary) : all;
  const out: Planned[] = [];
  const modes: [StandaloneMode, number][] = [
    ['horde', o.horde],
    ['deathmatch', o.deathmatch],
    ['team', o.team],
  ];
  let k = 0;
  for (const [mode, n] of modes)
    for (let i = 0; i < n; i++, k++) {
      const place = places.length ? places[(k * 3 + (mode === 'horde' ? 0 : mode === 'deathmatch' ? 1 : 2)) % places.length] : null;
      const rng = new Rng(hashString(`pack|${o.seed}|${mode}|${i}`));
      const theme = o.themeMode === 'random' ? rng.pick(GENRE_IDS) : o.themeMode === 'matching' && place ? themeOfPlace(place) : t.primary;
      out.push({ mode, index: i, theme, place: o.themeMode === 'random' ? null : place, code: codeFrom(hashString(`pack|${o.seed}|${mode}|${i}|code`)) });
    }
  return out;
}

/** Passed the generator's checks and PROG's playability check (strict, as for every generated map). */
const playable = (r: GenResult, mode: StandaloneMode) => r.ok && checkPlayable(r.level, { mode, strict: true }).ok;

/**
 * A horde, deathmatch or team map from ARENA's arena generator: with a campaign place, the place rebuilt for the mode
 * (a hospital's courtyard, a lab's hub), named after it. Only a map that passes is kept; after four codes the last
 * one is returned, and the pack leaves it out.
 */
function makeStandalone(p: Planned, o: PackOptions, ctx: GenContext, weapons: 'theme' | 'game'): { r: GenResult; ok: boolean } {
  const make = (code: string) =>
    generateArena(
      {
        mode: p.mode,
        theme: p.theme,
        code,
        size: o.size,
        difficulty: p.mode === 'horde' ? o.hordeDifficulty : o.campaign.difficulty,
        music: o.music,
        ...(p.place ? { place: { kind: p.place.kind, name: p.place.name, theme: p.theme } } : {}),
        options: { weapons },
      },
      ctx,
    );
  let r = make(p.code);
  for (let t = 1; t <= 3; t++) {
    if (playable(r, p.mode)) return { r, ok: true };
    r = make(nextCode(p.code, 30 + t));
  }
  return { r, ok: playable(r, p.mode) };
}

const TYPES: Record<StandaloneMode, Partial<Record<MapType, boolean>>> = {
  horde: { campaign: false, coop: false, deathmatch: false, team: false, horde: true },
  deathmatch: { campaign: false, coop: false, deathmatch: true, team: false, horde: false },
  team: { campaign: false, coop: false, deathmatch: false, team: true, horde: false },
};

/** A name for a standalone map: after the place it reinterprets, or its theme; never one the project has. */
function standaloneName(p: Planned, taken: Set<string>): string {
  const base = p.place ? p.place.name : genreName(p.theme as GenreId) || p.theme;
  const list = SUFFIX[p.mode];
  for (let i = 0; i < list.length * 2; i++) {
    const n = `${base}: ${list[(p.index + i) % list.length]}`.slice(0, 80);
    if (!taken.has(n.toLowerCase())) return n;
  }
  return `${base}: ${list[p.index % list.length]} (${p.code})`.slice(0, 80);
}

export function startPackBuild(project0: Project, raw: Partial<PackOptions> | unknown, bo: PackBuildOptions = {}): PackBuild {
  const o = normalizePackOptions(raw);
  const now = bo.now ?? (() => 0);
  const t0 = now();
  const themes = packThemes(o);
  const fresh = project0.levels.length === 0 || !!untouchedStarter(project0);
  const results = new Map<string, GenResult>();
  let project = project0;
  let bible: Bible | null = null;
  let originality: OriginalityResult | null = null;
  let run: CampaignBuild | null = null;
  let campaign: GamePack['campaign'] = null;
  let planned: Planned[] = [];
  const made: Record<StandaloneMode, PackMap[]> = { horde: [], deathmatch: [], team: [] };
  const leftOut: string[] = [];
  // A pack's campaign is always a new one: the same choices again must not build over the first pack's maps (DQA-17).
  const planIds = new Set((project0.campaignPlans ?? []).map((r) => r.id));
  let recordId = planIdFor(campaignSettingsFor(o));
  for (let k = 2, base = recordId; planIds.has(recordId); k++) recordId = `${base}_${k}`;

  // The steps: plan, each campaign map, the campaign's episodes, each standalone map. finish() adds the rest.
  type Step = { label: string; run: () => void };
  const steps: Step[] = [];
  const plan = () => {
    const settings = campaignSettingsFor(o);
    if (o.campaign.enabled) {
      const checked = planWithCheck(
        (sd) => planCampaign({ ...settings, seed: sd }),
        (m) => m.bible,
        o.seed,
        { memory: project0.originality ?? null, id: recordId },
      );
      bible = checked.value.bible;
      originality = checked.result;
      bible.plan.title = o.title;
    } else if (o.horde + o.deathmatch + o.team > 0) {
      // No campaign: a small world all the same, so the arenas are places of one world with fitting names.
      bible = planCampaign({ ...settings, length: 3 }).bible;
    }
    planned = planStandalone(o, bible);
  };
  steps.push({ label: o.campaign.enabled ? 'Planning the campaign' : 'Planning the maps', run: plan });
  if (o.campaign.enabled) {
    for (let i = 0; i < o.campaign.count; i++)
      steps.push({
        label: `Making campaign map ${i + 1} of ${o.campaign.count}`,
        run: () => {
          run ??= startCampaignBuild(project, bible!, {
            ctx: bo.ctx ?? contextOf(project),
            recordId,
            createdAt: bo.createdAt ?? 0,
            extras: { plain: !o.campaign.story, music: o.music, gen: { route: o.campaign.layout, checkpoints: o.campaign.checkpoints ?? 'normal' } },
            onMap: (_i, levelId, r) => results.set(levelId, r),
          });
          run.step();
        },
      });
    steps.push({
      label: 'Putting the campaign together',
      run: () => {
        const r = run!.finish();
        project = rememberCampaign(r.project, bible!, r.record.id, r.record.campaignId, bo.createdAt ?? 0);
        const levels = r.record.built.map((x) => x.levelId);
        const set = new Set(levels);
        // Co-op: starts for the other players on every campaign map; off: the maps are for one player.
        project = {
          ...project,
          levels: project.levels.map((l) =>
            set.has(l.id) ? (o.campaign.coop ? setMapTypes(addCoopStarts(l), { coop: true }) : setMapTypes(l, { coop: false })) : l,
          ),
          campaigns: project.campaigns.map((c) =>
            c.id === r.record.campaignId ? { ...c, cover: o.cover, titleImage: o.cover, description: (o.description || c.description).slice(0, 300) } : c,
          ),
        };
        const c = project.campaigns.find((x) => x.id === r.record.campaignId)!;
        const order = c.episodes.flatMap((e) => project.episodes.find((x) => x.id === e)?.levels ?? []);
        campaign = {
          campaignId: c.id,
          planId: r.record.id,
          episodes: [...c.episodes],
          levels: order,
          story: o.campaign.story,
          layout: o.campaign.layout,
          ...(o.campaign.checkpoints && o.campaign.checkpoints !== 'normal' ? { checkpoints: o.campaign.checkpoints } : {}),
          difficulty: o.campaign.difficulty,
          coop: o.campaign.coop,
        };
      },
    });
  }
  const standaloneCount = o.horde + o.deathmatch + o.team;
  for (let k = 0; k < standaloneCount; k++)
    steps.push({
      label: `Making ${k < o.horde ? 'horde' : k < o.horde + o.deathmatch ? 'deathmatch' : 'team'} map ${k + 1} of ${standaloneCount}`,
      run: () => {
        const p = planned[k];
        const ctx = bo.ctx ?? contextOf(project);
        // One game, one armoury: with a campaign, the arenas use the game's weapons (Random per map: each its theme's).
        const weapons = campaign && o.themeMode !== 'random' && ctx.gameArms.length >= 3 ? 'game' : 'theme';
        const { r, ok } = makeStandalone(p, o, ctx, weapons);
        if (!ok) {
          leftOut.push(`A ${MODE_WORD[p.mode]} map (${p.code}) did not pass its checks after four tries and was left out.`);
          return;
        }
        const taken = new Set(project.levels.map((l) => l.name.toLowerCase()));
        // The arena generator's own name for a campaign place ("Ashford Hospital: Courtyard"), unless the game has it.
        const own = p.place && r.level.name.startsWith(`${p.place.name}: `) && !taken.has(r.level.name.toLowerCase()) ? r.level.name : null;
        // A map name starts with a capital, even after a place called "the Bramton Heights subdivision".
        const name = own ?? standaloneName(p, taken);
        const added = addGenerated(project, r, { name: name.charAt(0).toUpperCase() + name.slice(1) });
        project = { ...added.project, levels: added.project.levels.map((l) => (l.id === added.levelId ? setMapTypes(l, TYPES[p.mode]) : l)) };
        results.set(added.levelId, r);
        made[p.mode].push({ levelId: added.levelId, theme: r.resolved.theme, place: p.place?.name ?? '', code: r.options.code });
      },
    });

  let done = 0;
  const step = (): boolean => {
    const s = steps[done];
    if (!s) return false;
    s.run();
    done++;
    return true;
  };

  const finish = (): PackResult => {
    while (step());
    project = finishSettings(project, project0, o, campaign, made, fresh);
    const packId = makeId('pck');
    const levelIds = [
      ...(campaign?.levels ?? []),
      ...made.horde.map((m) => m.levelId),
      ...made.deathmatch.map((m) => m.levelId),
      ...made.team.map((m) => m.levelId),
    ];
    const music: Record<string, string | null> = {};
    for (const id of levelIds) music[id] = project.levels.find((l) => l.id === id)?.environment.music ?? null;
    const presetNames = new Set((project.settings.export.presets ?? []).map((x) => x.name.toLowerCase()));
    const presets = packPresets(o.title, campaign, made, o.export === 'selected' ? (o.selected.length ? o.selected : levelIds) : null, presetNames);
    project = {
      ...project,
      settings: { ...project.settings, export: { ...project.settings.export, presets: [...(project.settings.export.presets ?? []), ...presets] } },
    };
    const modes: Record<MapType, boolean> = {
      campaign: !!campaign,
      coop: !!campaign?.coop,
      deathmatch: made.deathmatch.length > 0,
      team: made.team.length > 0,
      horde: made.horde.length > 0,
    };
    const pack: GamePack = {
      id: packId,
      version: 1,
      title: o.title,
      description: o.description,
      cover: o.cover,
      seed: o.seed,
      createdAt: bo.createdAt ?? 0,
      theme: { mode: o.themeMode, primary: themes.primary, secondary: themes.secondary },
      campaign,
      horde: made.horde,
      deathmatch: made.deathmatch,
      team: made.team,
      music,
      assets: [...new Set([...Object.values(music).filter((x): x is string => !!x), ...(o.cover ? [o.cover] : [])])],
      modes,
      export: { choice: o.export, presets: presets.map((p) => p.id) },
      validation: { ok: false, at: 0, summary: '', maps: [], problems: [], leftOut },
      options: { ...o, selected: o.selected.filter((id) => levelIds.includes(id)) },
    };
    // In the order a reopened project has it (save.ts), so the pack reads back byte for byte.
    const v = checkPack(project, pack, results);
    pack.validation = { ok: v.ok, at: bo.createdAt ?? 0, summary: v.summary, maps: v.maps, problems: v.problems, leftOut };
    project = { ...project, packs: [...(project.packs ?? []), pack] };
    return { project, pack, originality, ms: Math.max(0, now() - t0) };
  };

  return {
    total: steps.length,
    get done() {
      return done;
    },
    doing: () => steps[done]?.label ?? 'Checking every map',
    step,
    finish,
  };
}

/** Game settings for the pack: multiplayer modes on for what it has, the title, what the game plays, where it starts. */
function finishSettings(
  project: Project,
  project0: Project,
  o: PackOptions,
  campaign: GamePack['campaign'],
  made: Record<StandaloneMode, PackMap[]>,
  fresh: boolean,
): Project {
  const blank = untouchedStarter(project0);
  let levels = project.levels;
  // No campaign took the blank Map 1's place: the pack's first map does.
  if (blank && levels.some((l) => l.id === blank.id) && levels.length > 1) levels = levels.filter((l) => l.id !== blank.id);
  const first = campaign?.levels[0] ?? made.horde[0]?.levelId ?? made.deathmatch[0]?.levelId ?? made.team[0]?.levelId ?? project.settings.startLevelId;
  const want: Record<MatchMode, boolean> = {
    coop: !!campaign?.coop,
    deathmatch: made.deathmatch.length > 0,
    team: made.team.length > 0,
    horde: made.horde.length > 0,
  };
  const mp0 = normalizeMultiplayer(project.settings.multiplayer);
  const any = Object.values(want).some(Boolean);
  const multiplayer = any
    ? {
        ...mp0,
        enabled: true,
        modes: mp0.enabled
          ? {
              coop: mp0.modes.coop || want.coop,
              deathmatch: mp0.modes.deathmatch || want.deathmatch,
              team: mp0.modes.team || want.team,
              horde: mp0.modes.horde || want.horde,
            }
          : want,
        horde: want.horde ? { ...mp0.horde, waves: o.hordeWaves } : mp0.horde,
      }
    : mp0;
  const s = project.settings;
  const titleTune = levels.find((l) => l.id === first)?.environment.music ?? null;
  const startGone = !levels.some((l) => l.id === s.startLevelId);
  const play = campaign && (fresh || s.export.play === 'maps' || !project0.campaigns.length) ? `campaign:${campaign.campaignId}` : s.export.play;
  return {
    ...project,
    levels,
    settings: {
      ...s,
      title: fresh ? o.title : s.title,
      // One sound for the game: the title screen plays the first map's tune (unless the game has its own).
      ...(fresh && o.music && !s.titleMusic && titleTune ? { titleMusic: titleTune } : {}),
      startLevelId: fresh || startGone ? first : s.startLevelId,
      multiplayer,
      export: { ...s.export, play, description: fresh && o.description ? o.description.slice(0, 300) : s.export.description },
    },
  };
}

/** Export presets for the pack: everything, a demo (the first maps of the campaign and one map of each mode), the maps chosen. */
export function packPresets(
  title: string,
  campaign: GamePack['campaign'],
  made: Record<StandaloneMode, PackMap[]>,
  selected: string[] | null = null,
  taken: ReadonlySet<string> = new Set(),
): ExportPreset[] {
  const standalone = [...made.horde, ...made.deathmatch, ...made.team].map((m) => m.levelId);
  // A second pack with the same title: "Dead Harbour: full game (2)", never two presets of one name.
  const name = (what: string) => {
    const base = `${title}: ${what}`.slice(0, 54);
    let n = base;
    for (let k = 2; taken.has(n.toLowerCase()); k++) n = `${base} (${k})`;
    return n;
  };
  const out = [newPreset(name('full game'), { campaigns: campaign ? [campaign.campaignId] : [], maps: standalone })];
  const demoMaps = [
    ...(campaign ? campaign.levels.slice(0, Math.min(2, campaign.levels.length)) : []),
    ...[made.horde[0], made.deathmatch[0], made.team[0]].filter((m): m is PackMap => !!m).map((m) => m.levelId),
  ];
  out.push(newPreset(name('demo'), { campaigns: campaign ? [campaign.campaignId] : [], maps: demoMaps }));
  // Selected maps: those chosen (to start with, every map of the pack; Export → Include changes it).
  if (selected) {
    const inCampaign = new Set(campaign?.levels ?? []);
    const picked = selected.filter((id) => inCampaign.has(id) || standalone.includes(id));
    out.push(newPreset(name('selected maps'), { campaigns: picked.some((id) => inCampaign.has(id)) && campaign ? [campaign.campaignId] : [], maps: picked }));
  }
  return out;
}

/** The whole pack at once. */
export function generatePack(project: Project, raw: Partial<PackOptions> | unknown, o: PackBuildOptions = {}): PackResult {
  return startPackBuild(project, raw, o).finish();
}

/** The same, a step at a time, letting the page paint between steps and saying how far it is; null when cancelled. */
export async function generatePackAsync(
  project: Project,
  raw: Partial<PackOptions> | unknown,
  o: PackBuildOptions & { onProgress?: (done: number, total: number, doing: string) => void; pause?: () => Promise<void>; cancelled?: () => boolean } = {},
): Promise<PackResult | null> {
  const pause = o.pause ?? (() => new Promise<void>((r) => setTimeout(r, 0)));
  const run = startPackBuild(project, raw, o);
  while (run.done < run.total) {
    o.onProgress?.(run.done, run.total, run.doing());
    await pause();
    if (o.cancelled?.()) return null;
    run.step();
  }
  o.onProgress?.(run.done, run.total, run.doing());
  await pause();
  return o.cancelled?.() ? null : run.finish();
}

/** Every map of a pack, with its mode, in pack order. */
export function packMaps(pack: GamePack): { levelId: string; mode: MapType }[] {
  return [
    ...(pack.campaign?.levels ?? []).map((levelId) => ({ levelId, mode: 'campaign' as const })),
    ...pack.horde.map((m) => ({ levelId: m.levelId, mode: 'horde' as const })),
    ...pack.deathmatch.map((m) => ({ levelId: m.levelId, mode: 'deathmatch' as const })),
    ...pack.team.map((m) => ({ levelId: m.levelId, mode: 'team' as const })),
  ];
}
