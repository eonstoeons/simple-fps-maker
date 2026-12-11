/**
 * A whole game: the title screen, story sequences, episode title cards, each
 * map in turn (carrying health, ammo and weapons as the creator chose), the
 * end of each episode and the end of the game.
 *
 * In the editor, Play starts straight on the current map (a playtest) and
 * "Back to the editor" leaves. An exported game, or a campaign previewed from
 * the editor, starts at the title screen.
 */
import { useMusicUrl } from './musicUrl';
import { GameCredits } from './GameCredits';
import { ArrowRight, Dices, Flag, Gauge, Link2, Play, Repeat, RotateCcw, Settings2, Skull, Swords, Undo2, Users, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  episodeAt,
  gotoPlace,
  makePlan,
  nextPos,
  sideKeys,
  withSides,
  KEEP_ALL,
  type Campaign,
  type CarryRules,
  type GamePlan,
  type PlanPos,
  type PlayTarget,
  type SideKey,
  targetKey,
} from '../project/campaign';
import { scopedStory, type GotoTarget } from '../project/story';
import { DIFFICULTIES } from '../project/rules';
import { renameCarry } from '../assets/renamed';
import type { CheckpointRespawn, Difficulty, Level } from '../project/types';
import type { LevelStats, PlayerCarry } from '../runtime/game';
import { setDifficultyHook, setShell } from './active';
import { isPixelArt, pictureUrl, type GameBundle } from './bundle';
import { BobOption, KeyboardOptions, LookSensitivity, PresetOptions, SoundOptions, TouchOptions } from './Options';
import { prefs, setPrefs, usePrefs } from './prefs';
import { SequencePlayer } from './SequencePlayer';
import { Session, formatTime, touchWanted, useTouchLayout } from './Session';
import { TouchLayoutEditor } from './TouchControls';
import { MultiplayerShell, hasMultiplayer } from './Multiplayer';
import { EndlessRun } from './EndlessRun';
import { endlessOf } from '../project/endlessSettings';
import { titleModes, type MapType, type MpMenu } from '../project/mapTypes';
import { startPadNav } from './padNav';
import type { MatchMode } from '../project/multiplayer';
import { SplitScreen } from './SplitScreen';
import type { Seat } from './padSeats';
import { usePadPrompt } from './padPrompt';
import { ControllerPrompt } from './ControllerPrompt';
import { padGameControls } from './padControls';
import { loadPadSettings } from './gamepad';

type Step =
  | { kind: 'title' }
  | { kind: 'sequence'; id: string }
  | { kind: 'card'; episode: number }
  | { kind: 'play' }
  /** `next`: the episode that comes next (absent: the one after it in the plan). */
  | { kind: 'episode-done'; episode: number; next?: number }
  | { kind: 'the-end' }
  /** The multiplayer menus: the title screen's Co-op, Horde, Multiplayer or Join a Game (absent: every mode). */
  | { kind: 'multiplayer'; menu?: MpMenu }
  /** Campaign Select (spec 1 §6.2): a game with several campaigns, a card for each. */
  | { kind: 'campaigns' }
  /** Endless mode, or one Random map (src/player/EndlessRun.tsx). */
  | { kind: 'endless'; once?: boolean }
  /** Split-screen (SplitScreen.tsx): the setup on this map (or the first), or straight in with these players (`go`). */
  | { kind: 'split'; levelId: string | null; mode?: MatchMode; seats?: Seat[] | null; go?: boolean; back: 'title' | 'play' | 'exit' };

interface Totals {
  kills: number;
  enemies: number;
  items: number;
  itemsTotal: number;
  secrets: number;
  secretsTotal: number;
  time: number;
  maps: number;
}

const ZERO: Totals = { kills: 0, enemies: 0, items: 0, itemsTotal: 0, secrets: 0, secretsTotal: 0, time: 0, maps: 0 };
const add = (t: Totals, s: LevelStats): Totals => ({
  kills: t.kills + s.kills,
  enemies: t.enemies + s.enemies,
  items: t.items + s.items,
  itemsTotal: t.itemsTotal + s.itemsTotal,
  secrets: (t.secrets ?? 0) + (s.secrets ?? 0),
  secretsTotal: (t.secretsTotal ?? 0) + (s.secretsTotal ?? 0),
  time: t.time + s.time,
  maps: t.maps + 1,
});

interface Run {
  pos: PlanPos;
  carry: PlayerCarry | null;
  keep: CarryRules | null;
  n: number;
  /** The checkpoint reached on this map (Session's checkpointToText), kept for Continue; none on a new map. */
  checkpoint?: string | null;
}

/** What a map starts with: what the player brought (weapons, health, story flags) and the rules for what is kept. */
interface Resume {
  carry: PlayerCarry | null;
  keep: CarryRules | null;
  /** The documents read so far (the journal), in the order read. */
  journal?: string[];
  /** Episodes and maps outside what is played that a story "go to" led to (see gotoPlace). */
  side?: SideKey[];
  /** The checkpoint reached on the map (Continue starts there). */
  checkpoint?: string | null;
  /** CKRT: the checkpoint behavior the player chose in the pause menu ('normal' or 'persistent'; missing: the game's). */
  respawn?: CheckpointRespawn;
}

interface Saved extends Partial<Resume> {
  target: string;
  pos: PlanPos;
  difficulty: Difficulty;
}

const saveKey = (projectId: string) => `sfm.save.${projectId}`;

/** What the saved game plays (targetKey), or null: with several campaigns, Continue goes on in the one it was saved in. */
function savedTargetKey(projectId: string): string | null {
  try {
    const raw = JSON.parse(localStorage.getItem(saveKey(projectId)) ?? 'null') as { target?: unknown } | null;
    return typeof raw?.target === 'string' ? raw.target : null;
  } catch {
    return null;
  }
}

/** A key pressed on a focused button, link or field is that control's (Enter on "Continue" must not start a new game). */
const onControl = (e: KeyboardEvent) => e.target instanceof Element && !!e.target.closest('button, a[href], input, select, textarea, [role="button"]');

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A carry read back from storage, or null when it is missing or does not look right. */
function savedCarry(v: unknown): PlayerCarry | null {
  if (!isObj(v)) return null;
  const ok =
    typeof v.health === 'number' &&
    typeof v.armor === 'number' &&
    Array.isArray(v.owned) &&
    isObj(v.mags) &&
    isObj(v.reserve) &&
    typeof v.weapon === 'string' &&
    (v.backpack === undefined || typeof v.backpack === 'number') &&
    (v.flags === undefined || (Array.isArray(v.flags) && v.flags.every((f) => typeof f === 'string')));
  // PWR: power-ups that last the entire game (an unknown one is left out when the map starts).
  if (ok && v.powers !== undefined && !(Array.isArray(v.powers) && v.powers.every((x) => typeof x === 'string'))) delete v.powers;
  return ok ? (v as unknown as PlayerCarry) : null;
}

function savedKeep(v: unknown): CarryRules | null {
  return isObj(v) && typeof v.health === 'boolean' && typeof v.ammo === 'boolean' && typeof v.weapons === 'boolean'
    ? { health: v.health, ammo: v.ammo, weapons: v.weapons }
    : null;
}

function readSave(projectId: string, target: string): Saved | null {
  try {
    const raw = JSON.parse(localStorage.getItem(saveKey(projectId)) ?? 'null') as Saved | null;
    if (!raw || raw.target !== target || !DIFFICULTIES.includes(raw.difficulty)) return null;
    // Older saves have no carry: Continue then starts the map with a fresh kit (and no journal, older still).
    const journal = Array.isArray(raw.journal) ? raw.journal.filter((d): d is string => typeof d === 'string').slice(0, 2000) : [];
    // A weapon that was given a new id keeps going under it (src/assets/renamed.ts).
    const checkpoint = typeof raw.checkpoint === 'string' ? raw.checkpoint : null;
    const respawn = raw.respawn === 'persistent' || raw.respawn === 'normal' ? raw.respawn : undefined;
    return { ...raw, carry: savedCarry(renameCarry(raw.carry)), keep: savedKeep(raw.keep), journal, checkpoint, respawn };
  } catch {
    return null;
  }
}

function writeSave(projectId: string, s: Saved | null): void {
  try {
    if (s) localStorage.setItem(saveKey(projectId), JSON.stringify(s));
    else localStorage.removeItem(saveKey(projectId));
  } catch {
    // Storage full: the progress is kept without the checkpoint (Continue starts the map); blocked: no Continue next time.
    if (s?.checkpoint) writeSave(projectId, { ...s, checkpoint: null });
  }
}

export interface ShellProps {
  bundle: GameBundle;
  target: PlayTarget;
  /** A playtest from the editor: start on this map with no title screen. */
  startLevel?: string | null;
  /** With startLevel on the first map of an episode: its title card and intro first (false: straight into the map). */
  intros?: boolean;
  /** In the editor: leave the game. Absent in exported games (they go back to their title screen). */
  onExit?: () => void;
  /** Why a map cannot be played yet (the editor's checks), or null. */
  notReady?: (level: Level) => string | null;
  /** This game as a package (online games send it to players with another version). */
  getPackage?: () => Promise<Uint8Array>;
  /** Test Multiplayer (the editor): the multiplayer setup first, with this map, mode and bots chosen. */
  multiplayer?: { mode: MatchMode; levelId: string; bots: number };
  /** The game as players get it (exported, or Play from Title Screen): with several campaigns, Campaign Select (spec 1 §6.2). */
  campaignSelect?: boolean;
  /** GF: start at this difficulty (the editor's Keep and play on the Generate screen); absent: the game's default. */
  difficulty?: Difficulty;
  /** Split-screen from the editor (editor/playModes.ts testSplitScreen): its setup (or game) on this map first. */
  split?: { levelId: string; mode: MatchMode; seats: Seat[] | null; go: boolean };
}

export function GameShell({
  bundle,
  target,
  startLevel = null,
  intros = true,
  onExit,
  notReady,
  getPackage,
  multiplayer,
  campaignSelect,
  difficulty: startDifficulty,
  split,
}: ShellProps) {
  const project = bundle.project;
  const targetPlan = useMemo(() => makePlan(project, target), [project, target]);
  // Campaign Select (spec 1 §6.2): the campaign the player picked, when the game has several (absent: what it plays).
  const [picked, setPicked] = useState<{ target: PlayTarget; plan: GamePlan } | null>(null);
  const basePlan = picked?.plan ?? targetPlan;
  const active = picked?.target ?? target;
  // With what a story "go to" added to it (an episode in no campaign, a map in no episode), for the game being played.
  const [sides, setSides] = useState<{ base: GamePlan; plan: GamePlan } | null>(null);
  const plan = sides && sides.base === basePlan ? sides.plan : basePlan;
  const usePlan = (next: GamePlan) => setSides(next === basePlan ? null : { base: basePlan, plan: next });
  const test = !!startLevel;
  const inEditor = !!onExit;
  // The campaigns players can pick from: each with maps to play, when the game plays a campaign (not a playtest).
  const choices = useMemo(
    () =>
      !campaignSelect || test || multiplayer || target.kind !== 'campaign'
        ? []
        : project.campaigns
            .map((campaign) => ({ campaign, plan: makePlan(project, { kind: 'campaign', id: campaign.id }) }))
            .filter((x) => x.plan.episodes.length > 0),
    [project, target, test, multiplayer, campaignSelect],
  );
  const chooser = choices.length > 1;
  /** Play this campaign from now on (Campaign Select, or Continue in the campaign the game was saved in). */
  const pick = (id: string): GamePlan => {
    if (basePlan.campaign?.id === id) return basePlan;
    const next = choices.find((x) => x.campaign.id === id)?.plan ?? makePlan(project, { kind: 'campaign', id });
    setPicked({ target: { kind: 'campaign', id }, plan: next });
    setSides(null);
    return next;
  };
  const startPos = useMemo<PlanPos>(() => {
    if (startLevel)
      for (let e = 0; e < plan.episodes.length; e++) {
        const l = plan.episodes[e].levels.indexOf(startLevel);
        if (l >= 0) return { episode: e, level: l };
      }
    return { episode: 0, level: 0 };
  }, [plan, startLevel]);
  const [difficulty, setDifficulty] = useState<Difficulty>(startDifficulty ?? plan.difficulty.default);
  // CKRT (block 6): this playthrough's checkpoint behavior: the game's setting, or what the player switched to in the pause
  // menu (kept for Continue, never written to the project). A new game starts with the game's setting again.
  const gameRespawn: CheckpointRespawn = project.settings.checkpointRespawn === 'persistent' ? 'persistent' : 'normal';
  const [respawn, setRespawn] = useState<CheckpointRespawn>(gameRespawn);
  const [run, setRun] = useState<Run>({ pos: startPos, carry: null, keep: null, n: 0 });
  const [steps, setSteps] = useState<Step[]>(() => {
    if (multiplayer) return [{ kind: 'multiplayer' }];
    if (split) return [{ kind: 'split', levelId: split.levelId, mode: split.mode, seats: split.seats, go: split.go, back: 'exit' }];
    if (!test) return [{ kind: 'title' }];
    // Play from the editor on the first map of an episode: what players see before it first (the campaign's intro on
    // its first map, the episode's title card and intro), each skippable as in the game. Further in, and "Play this map
    // only", straight into the map.
    const out: Step[] = [];
    const first = intros && target.kind !== 'map' && startPos.level === 0 && plan.episodes[startPos.episode]?.levels[0] === startLevel;
    if (first) {
      const has = (id: string | null | undefined) => (id && project.story.sequences.some((q) => q.id === id) ? id : null);
      const opening = startPos.episode === 0 ? has(plan.campaign?.intro) : null;
      if (opening) out.push({ kind: 'sequence', id: opening });
      const ep = plan.episodes[startPos.episode]?.episode;
      if (ep && plan.titleCards) out.push({ kind: 'card', episode: startPos.episode });
      const intro = has(ep?.intro);
      if (intro) out.push({ kind: 'sequence', id: intro });
    }
    out.push({ kind: 'play' });
    return out;
  });
  const [episodeTotals, setEpisodeTotals] = useState<Totals>(ZERO);
  const [gameTotals, setGameTotals] = useState<Totals>(ZERO);
  const [journal, setJournal] = useState<string[]>([]);
  const step = steps[0] ?? { kind: 'title' };
  const stepsRef = useRef(steps);
  stepsRef.current = steps;

  const levelOf = (pos: PlanPos, p: GamePlan = plan): Level | null => {
    const id = p.episodes[pos.episode]?.levels[pos.level];
    return project.levels.find((l) => l.id === id) ?? null;
  };
  const seq = (id: string | null | undefined) => (id && project.story.sequences.some((q) => q.id === id) ? id : null);
  const exit = () => {
    if (onExit) onExit();
    else setSteps([{ kind: 'title' }]);
  };
  const advance = () => setSteps((s) => (s.length > 1 ? s.slice(1) : [{ kind: 'title' }]));

  /** What happens before an episode's first map. */
  const episodeIntro = (e: number, p: GamePlan = plan): Step[] => {
    const ep = p.episodes[e]?.episode;
    const out: Step[] = [];
    if (ep && p.titleCards) out.push({ kind: 'card', episode: e });
    const intro = seq(ep?.intro);
    if (intro) out.push({ kind: 'sequence', id: intro });
    return out;
  };

  /** Start a new game at an episode (from the title screen); Continue gives the map's place and what the player brought into it. */
  const newGame = (episode = 0, from: PlanPos | null = null, resume: Resume | null = null, base: GamePlan = basePlan) => {
    const pos = from ?? { episode, level: 0 };
    // Continue where a "go to" had led (an episode outside the campaign): that place again.
    const p = withSides(project, base, resume?.side);
    // `base`: a campaign just picked (pick), which is basePlan from the next render on.
    if (base === basePlan) usePlan(p);
    else setSides(p === base ? null : { base, plan: p });
    const out: Step[] = [];
    const intro = seq(base.campaign?.intro);
    if (intro && !from && episode === 0) out.push({ kind: 'sequence', id: intro });
    if (pos.level === 0) out.push(...episodeIntro(pos.episode, p));
    out.push({ kind: 'play' });
    setEpisodeTotals(ZERO);
    setGameTotals(ZERO);
    setJournal(resume?.journal ?? []);
    setRespawn(resume?.respawn ?? gameRespawn);
    setRun((r) => ({ pos, carry: resume?.carry ?? null, keep: resume?.keep ?? null, n: r.n + 1, checkpoint: resume?.checkpoint ?? null }));
    setSteps(out);
    if (!inEditor && project.settings.export.fullscreen && touchWanted(bundle, false) && document.fullscreenElement === null)
      void document.documentElement.requestFullscreen?.().catch(() => {});
  };

  // Remember where the player got to, what they brought into that map and the documents read (exported games: Continue on the title screen).
  useEffect(() => {
    if (inEditor || step.kind !== 'play') return;
    const side = sideKeys(plan);
    writeSave(project.id, {
      target: targetKey(active),
      pos: run.pos,
      difficulty,
      carry: run.carry,
      keep: run.keep,
      journal,
      ...(side.length ? { side } : {}),
      ...(run.checkpoint ? { checkpoint: run.checkpoint } : {}),
      ...(respawn !== gameRespawn ? { respawn } : {}),
    });
  }, [inEditor, step.kind, run.pos, run.carry, run.keep, run.checkpoint, difficulty, project.id, active, journal, plan, respawn, gameRespawn]);

  /** The map at run.pos is finished; `to`: where a story "go to" action sends the player (absent: on, in order). */
  const mapDone = (carry: PlayerCarry, stats: LevelStats, to: GotoTarget | null = null) => {
    const ep = plan.episodes[run.pos.episode];
    setEpisodeTotals((t) => add(t, stats));
    setGameTotals((t) => add(t, stats));
    // A "go to" (the map's own ending events have run): the episode's ending when the episode changes, the progress
    // saved, the carry rules, then the place it leads to and that episode's intro. Anywhere in the project: an episode in
    // no campaign (or a map in no episode) is played as a side episode, after whose last map the game ends. One that
    // leads nowhere (nothing picked, deleted) goes on in order, as the exit does; the checker says so.
    const place = to ? gotoPlace(project, plan, run.pos, to) : null;
    const dest = place?.pos ?? null;
    if (to && place && dest && levelOf(dest, place.plan)) {
      const other = dest.episode !== run.pos.episode;
      const out: Step[] = [];
      const epEnd = other ? seq(ep?.episode?.ending) : null;
      if (epEnd) out.push({ kind: 'sequence', id: epEnd });
      if (other && ep?.episode && (plan.stats || plan.preview)) out.push({ kind: 'episode-done', episode: run.pos.episode, next: dest.episode });
      const between = seq(to.transition);
      if (between) out.push({ kind: 'sequence', id: between });
      if (other) out.push(...episodeIntro(dest.episode, place.plan));
      out.push({ kind: 'play' });
      const keep = other ? plan.carryEpisodes : plan.carryMaps;
      const side = sideKeys(place.plan);
      if (!inEditor)
        writeSave(project.id, {
          target: targetKey(active),
          pos: dest,
          difficulty,
          carry,
          keep,
          journal,
          ...(side.length ? { side } : {}),
          ...(respawn !== gameRespawn ? { respawn } : {}),
        });
      usePlan(place.plan);
      setRun((r) => ({ pos: dest, carry, keep, n: r.n + 1 }));
      setSteps(out);
      return;
    }
    const n = nextPos(plan, run.pos);
    if (!n) {
      const out: Step[] = [];
      const epEnd = seq(ep?.episode?.ending);
      if (epEnd) out.push({ kind: 'sequence', id: epEnd });
      const end = seq(plan.campaign?.ending);
      if (end) out.push({ kind: 'sequence', id: end });
      out.push({ kind: 'the-end' });
      if (!inEditor) writeSave(project.id, null);
      setSteps(out);
      return;
    }
    if (!n.newEpisode) {
      setRun((r) => ({ pos: n.pos, carry, keep: plan.carryMaps, n: r.n + 1 }));
      setSteps([{ kind: 'play' }]);
      return;
    }
    const out: Step[] = [];
    const epEnd = seq(ep?.episode?.ending);
    if (epEnd) out.push({ kind: 'sequence', id: epEnd });
    if (ep?.episode && (plan.stats || plan.preview)) out.push({ kind: 'episode-done', episode: run.pos.episode });
    out.push(...episodeIntro(n.pos.episode));
    out.push({ kind: 'play' });
    // The episode's carry rules decide what of the kit is kept; story flags always go on (they last the whole game).
    const keep = plan.carryEpisodes;
    setRun((r) => ({ pos: n.pos, carry, keep, n: r.n + 1 }));
    setSteps(out);
  };

  // A game controller works the menus as well as the game (padNav.ts): plugged in and a button pressed, it is detected.
  useEffect(() => startPadNav(), []);
  // "Controller detected" on the title screen (a game being played asks for itself, in Session; split-screen seats new
  // controllers itself; the other screens wait for the next of these).
  const shellAsks = step.kind === 'title';
  const padAsk = usePadPrompt(shellAsks);
  /** Split-screen on a map (the one being played, or the first): its setup. */
  const toSplit = (levelId: string | null, back: 'title' | 'play' | 'exit') => setSteps([{ kind: 'split', levelId, back }]);
  const prompt = padAsk && (
    <ControllerPrompt
      pad={padAsk}
      question="How do you want to play?"
      controls={padGameControls(loadPadSettings().buttons)}
      choices={[
        { id: 'single', button: 'A', label: 'Play on my own with this controller', note: 'It works alongside the keyboard and mouse.' },
        {
          id: 'split',
          button: 'X',
          label: 'Split-screen multiplayer',
          note: 'Up to 4 players on this screen: one on the keyboard and mouse, the others on controllers. Co-op or versus.',
        },
      ]}
      onChoose={(id) => {
        if (id === 'split') toSplit(test ? startLevel : null, test ? 'exit' : 'title');
      }}
    />
  );
  // Hooks for the automation API.
  useEffect(() => {
    setDifficultyHook((d) => {
      setDifficulty(d);
      setRun((r) => ({ ...r, n: r.n + 1, checkpoint: null }));
    });
    return () => setDifficultyHook(null);
  }, []);
  useEffect(() => {
    setShell({
      screen: () => stepsRef.current[0]?.kind ?? 'title',
      skipStory: () => {
        const s = stepsRef.current[0];
        if (s && s.kind !== 'play' && s.kind !== 'title') {
          advance();
          return true;
        }
        const btn = document.querySelector<HTMLElement>('[data-testid="story-skip"], [data-testid="doc-close"], [data-testid="artifact-leave"]');
        if (btn) {
          btn.click();
          return true;
        }
        return false;
      },
      position: () => ({ ...runRef.current.pos, levelId: plan.episodes[runRef.current.pos.episode]?.levels[runRef.current.pos.level] ?? null }),
      journal: () => journalRef.current,
    });
    return () => setShell(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);
  const runRef = useRef(run);
  runRef.current = run;
  const journalRef = useRef(journal);
  journalRef.current = journal;

  const mapHere = levelOf(run.pos);
  // The episode this map is played in: its story items (dialogues, documents, sequences only for it, and the shared
  // ones) and its own events, which run on each of its maps as the map's own do.
  const episodeHere = episodeAt(project, plan, run.pos);
  const storyHere = useMemo(() => scopedStory(project.story, episodeHere?.id ?? null), [project.story, episodeHere?.id]);
  const epEvents = episodeHere?.story?.events;
  const level = useMemo(
    () => (mapHere && epEvents?.length ? { ...mapHere, story: { ...mapHere.story, events: [...mapHere.story.events, ...epEvents] } } : mapHere),
    [mapHere, epEvents],
  );
  /** The map a story "go to" leads to, for the end-of-map screen (null: nowhere in this game, so on in order). */
  const gotoInfo = (to: GotoTarget) => {
    const place = gotoPlace(project, plan, run.pos, to);
    const l = place ? levelOf(place.pos, place.plan) : null;
    return l ? { name: l.name, problem: notReady ? notReady(l) : null } : null;
  };
  const nextInfo = (() => {
    const n = nextPos(plan, run.pos);
    if (!n) return null;
    const l = levelOf(n.pos);
    if (!l) return null;
    return { name: l.name, problem: notReady ? notReady(l) : null };
  })();

  if (step.kind === 'split') {
    const back = step.back;
    const leaveSplit = () => {
      if (back === 'exit') exit();
      else if (back === 'play') setSteps([{ kind: 'play' }]);
      else setSteps([{ kind: 'title' }]);
    };
    return (
      <SplitScreen
        key={`split-${step.levelId ?? ''}`}
        bundle={bundle}
        plan={plan}
        levelId={step.levelId}
        mode={step.mode}
        seats={step.seats}
        go={step.go}
        exitLabel={back === 'exit' && inEditor ? 'Back to the editor' : back === 'play' ? 'Back to the game' : 'Back to the title screen'}
        onExit={leaveSplit}
      />
    );
  }
  if (step.kind === 'title') {
    // Several campaigns: the game is saved in one of them, maybe not the one played now; Continue goes on in that one.
    const savedKey = chooser && !inEditor ? savedTargetKey(project.id) : null;
    const savedIn = savedKey ? choices.find((x) => targetKey({ kind: 'campaign', id: x.campaign.id }) === savedKey) : undefined;
    return (
      <TitleScreen
        bundle={bundle}
        plan={basePlan}
        difficulty={difficulty}
        setDifficulty={setDifficulty}
        inEditor={inEditor}
        onExit={onExit}
        onStart={(episode, from, resume) => newGame(episode, from, resume, from && savedIn ? pick(savedIn.campaign.id) : basePlan)}
        onCampaigns={chooser ? () => setSteps([{ kind: 'campaigns' }]) : undefined}
        savePlan={savedIn?.plan}
        // The title screen's menus (spec 1 §6.1): Campaign, Co-op, Horde, Multiplayer and Join a Game, each only when it can be played.
        offered={titleModes(project, basePlan.episodes.reduce((n, e) => n + e.levels.length, 0))}
        onMultiplayer={hasMultiplayer(project) ? (menu: MpMenu) => setSteps([{ kind: 'multiplayer', menu }]) : undefined}
        saveTarget={savedKey && savedIn ? savedKey : targetKey(active)}
        onEndless={endlessOf(project.settings).on ? (once) => setSteps([{ kind: 'endless', once }]) : undefined}
        onSplit={() => toSplit(null, 'title')}
        prompt={prompt}
      />
    );
  }
  if (step.kind === 'endless') return <EndlessRun bundle={bundle} once={step.once} onExit={() => setSteps([{ kind: 'title' }])} />;
  if (step.kind === 'campaigns')
    return (
      <CampaignSelect
        bundle={bundle}
        plan={basePlan}
        choices={choices}
        difficulty={difficulty}
        setDifficulty={setDifficulty}
        onPick={(id) => id !== basePlan.campaign?.id && setDifficulty(pick(id).difficulty.default)}
        onStart={(episode) => newGame(episode)}
        onBack={() => setSteps([{ kind: 'title' }])}
      />
    );
  if (step.kind === 'multiplayer')
    return (
      <MultiplayerShell
        bundle={bundle}
        plan={plan}
        getPackage={getPackage}
        menu={step.menu}
        start={multiplayer}
        // Test Multiplayer goes back to the editor; the title screen's menus back to the title screen.
        onExit={() => (multiplayer ? exit() : setSteps([{ kind: 'title' }]))}
      />
    );
  if (step.kind === 'sequence') {
    const q = project.story.sequences.find((x) => x.id === step.id);
    if (!q) {
      advance();
      return null;
    }
    return (
      <div className="play-view shell">
        <SequencePlayer key={`${steps.length}-${step.id}`} bundle={bundle} sequence={q} onDone={advance} />
      </div>
    );
  }
  if (step.kind === 'card')
    return (
      <EpisodeCard
        bundle={bundle}
        plan={plan}
        episode={step.episode}
        difficulty={difficulty}
        canChoose={plan.difficulty.choose && plan.difficulty.changeBetweenEpisodes && step.episode > 0}
        setDifficulty={setDifficulty}
        onGo={advance}
        onBack={inEditor ? exit : undefined}
      />
    );
  if (step.kind === 'episode-done')
    return (
      <EpisodeDone
        bundle={bundle}
        plan={plan}
        episode={step.episode}
        next={step.next}
        totals={episodeTotals}
        onGo={() => (setEpisodeTotals(ZERO), advance())}
      />
    );
  if (step.kind === 'the-end')
    return (
      <TheEnd
        bundle={bundle}
        plan={plan}
        totals={gameTotals}
        inEditor={inEditor}
        onAgain={() => newGame(0)}
        onTitle={() => setSteps([{ kind: 'title' }])}
        onExit={onExit}
      />
    );
  if (!level)
    return (
      <div className="play-view shell">
        <div className="play-center play-error">
          <p>There is no map to play here.</p>
          <button className="btn" onClick={exit}>
            {inEditor ? 'Back to the editor' : 'Back to the title screen'}
          </button>
        </div>
      </div>
    );
  return (
    <Session
      key={run.n}
      bundle={bundle}
      level={level}
      story={storyHere}
      carry={run.carry}
      keep={run.keep ?? KEEP_ALL}
      difficulty={difficulty}
      runKey={`${run.n}-${difficulty}`}
      test={test}
      next={nextInfo}
      endings={!nextInfo && !!(seq(plan.episodes[run.pos.episode]?.episode?.ending) || seq(plan.campaign?.ending))}
      nextFor={gotoInfo}
      showStats={plan.stats}
      exitLabel={inEditor ? 'Back to the editor' : 'Quit to the title screen'}
      canChooseDifficulty={plan.difficulty.choose}
      journal={journal}
      onRead={(id) => setJournal((j) => (j.includes(id) ? j : [...j, id]))}
      onNext={mapDone}
      onFromStart={() => {
        setRun((r) => ({ pos: { episode: 0, level: 0 }, carry: null, keep: null, n: r.n + 1 }));
        setSteps([...episodeIntro(0), { kind: 'play' }]);
      }}
      onDifficulty={(d) => {
        setDifficulty(d);
        setRun((r) => ({ ...r, n: r.n + 1, checkpoint: null }));
      }}
      checkpoint={run.checkpoint}
      onCheckpoint={inEditor ? undefined : (text) => setRun((r) => (r.checkpoint === text ? r : { ...r, checkpoint: text }))}
      checkpointRespawn={respawn}
      onCheckpointRespawn={setRespawn}
      onExit={exit}
      // The controller box's Split-screen: this map, together (a playtest goes back to the editor after; a game, to its title).
      onSplitScreen={() => toSplit(level.id, test ? 'exit' : 'title')}
    />
  );
}

// ---------------------------------------------------------------- screens

/** A picture behind a menu screen. */
function Backdrop({ bundle, id }: { bundle: GameBundle; id: string | null | undefined }) {
  const url = pictureUrl(bundle, id);
  if (!url) return <div className="shell-backdrop plain" />;
  return <img className={`shell-backdrop${isPixelArt(bundle, id) ? ' pixel' : ''}`} src={url} alt="" draggable={false} />;
}

/** Music on menu screens (the title, cards). */
function useMenuMusic(bundle: GameBundle, id: string | null | undefined) {
  const p = usePrefs();
  const ref = useRef<HTMLAudioElement | null>(null);
  const url = useMusicUrl(bundle, id);
  useEffect(() => {
    if (!url) return;
    const a = new Audio(url);
    a.loop = true;
    a.volume = 0.45 * prefs().volMusic * prefs().volMaster * (prefs().music ? 1 : 0);
    // Browsers only play sound after the first click or key: try again then.
    const start = () => void a.play().catch(() => {});
    start();
    window.addEventListener('pointerdown', start, { once: true });
    window.addEventListener('keydown', start, { once: true });
    ref.current = a;
    return () => {
      a.pause();
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
      ref.current = null;
    };
  }, [url]);
  useEffect(() => {
    if (ref.current) ref.current.volume = 0.45 * p.volMusic * p.volMaster * (p.music ? 1 : 0);
  }, [p.volMusic, p.volMaster, p.music]);
}

function DifficultyPicker({
  plan,
  bundle,
  difficulty,
  setDifficulty,
  prefix,
}: {
  plan: GamePlan;
  bundle: GameBundle;
  difficulty: Difficulty;
  setDifficulty: (d: Difficulty) => void;
  prefix: string;
}) {
  const levels = bundle.project.settings.difficulty.levels;
  void plan;
  return (
    <div className="shell-difficulty">
      <span className="shell-label">
        <Gauge size={14} /> Difficulty
      </span>
      <div className="play-presets">
        {DIFFICULTIES.map((d) => (
          <button
            key={d}
            className={`play-preset${difficulty === d ? ' on' : ''}`}
            aria-pressed={difficulty === d}
            data-testid={`${prefix}-difficulty-${d}`}
            onClick={() => setDifficulty(d)}
          >
            {levels[d].name}
          </button>
        ))}
      </div>
      <p className="play-option-note">{levels[difficulty].description}</p>
    </div>
  );
}

function TitleScreen({
  bundle,
  plan,
  difficulty,
  setDifficulty,
  inEditor,
  onExit,
  onStart,
  offered,
  onMultiplayer,
  saveTarget,
  onCampaigns,
  savePlan,
  onEndless,
  onSplit,
  prompt,
}: {
  bundle: GameBundle;
  plan: GamePlan;
  difficulty: Difficulty;
  setDifficulty: (d: Difficulty) => void;
  inEditor: boolean;
  onExit?: () => void;
  onStart: (episode?: number, from?: PlanPos | null, resume?: Resume | null) => void;
  /** Several campaigns: Campaign opens Campaign Select (the game's own title here; episodes and difficulty are picked there). */
  onCampaigns?: () => void;
  /** The plan the save was made in, when it is another campaign than `plan`'s. */
  savePlan?: GamePlan;
  /** What the title screen offers: the campaign and each multiplayer mode the game has maps for. */
  offered: Record<MapType, boolean>;
  onMultiplayer?: (menu: MpMenu) => void;
  /** What the game plays, as its save is kept (targetKey): the save is read back under the same key it was written. */
  saveTarget: string;
  /** Endless mode is on (Game settings → Endless): its button, and Random map's (once). */
  onEndless?: (once: boolean) => void;
  /** Split-screen: up to 4 players on this screen. */
  onSplit?: () => void;
  /** The "Controller detected" box, when it is up. */
  prompt?: ReactNode;
}) {
  const project = bundle.project;
  const c = plan.campaign;
  const firstEp = plan.episodes[0]?.episode;
  const title = (onCampaigns ? '' : c?.name) || project.settings.title || project.name;
  const description = (onCampaigns ? '' : c?.description) || project.settings.export.description || '';
  // A campaign with no title music of its own plays the game's.
  useMenuMusic(bundle, c?.titleMusic ?? project.settings.titleMusic ?? null);
  const [options, setOptions] = useState(false);
  const [layoutOpen, setLayoutOpen] = useState(false);
  const [episode, setEpisode] = useState(0);
  const saved = inEditor ? null : readSave(project.id, saveTarget);
  const savedLevel = saved ? withSides(project, savePlan ?? plan, saved.side).episodes[saved.pos.episode]?.levels[saved.pos.level] : null;
  const savedName = savedLevel ? project.levels.find((l) => l.id === savedLevel)?.name : null;
  const many = !onCampaigns && plan.episodes.length > 1 && plan.episodes.every((e) => e.episode);
  // Any multiplayer mode on the title screen (then the campaign's button says "Campaign", and Join a Game shows).
  const multi = !!onMultiplayer && (offered.coop || offered.horde || offered.deathmatch || offered.team);
  const touchAllowed = project.settings.touch.mode !== 'off' && project.settings.touch.playerCanChange;
  const [touch, setTouch] = useState(() => touchWanted(bundle, false));
  const layout = useTouchLayout(bundle, false);

  useEffect(() => {
    document.title = title;
  }, [title]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // Esc (Android's Back) closes the on-screen controls editor, then the options, wherever the focus is.
      if (e.code === 'Escape' && !e.defaultPrevented && (layoutOpen || options)) {
        e.preventDefault();
        if (layoutOpen) setLayoutOpen(false);
        else setOptions(false);
        return;
      }
      // HNT-1: Play from Title in the editor: Esc goes back to the editor, as on the title card and Campaign Select.
      if (e.code === 'Escape' && !e.defaultPrevented && inEditor && onExit) {
        e.preventDefault();
        onExit();
        return;
      }
      if (onControl(e)) return;
      // Not for a held Enter (repeating) from the screen before.
      if (e.code === 'Enter' && !options && !e.repeat && offered.campaign) {
        e.preventDefault();
        if (onCampaigns) onCampaigns();
        else onStart(episode);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [episode, onStart, onCampaigns, options, layoutOpen, offered.campaign, inEditor, onExit]);

  return (
    <div className="play-view shell title-screen" data-testid="title-screen">
      {prompt}
      <Backdrop bundle={bundle} id={c?.titleImage ?? firstEp?.titleImage ?? c?.cover ?? null} />
      <div className="title-panel">
        <h1 className="title-name" data-testid="title-name">
          {title}
        </h1>
        {description && <p className="title-desc">{description}</p>}
        {!options && (
          <>
            {many && (
              <div className="title-episodes">
                <span className="shell-label">Episode</span>
                {plan.episodes.map((e, i) => (
                  <button key={i} className={`title-episode${episode === i ? ' on' : ''}`} data-testid={`title-episode-${i}`} onClick={() => setEpisode(i)}>
                    {pictureUrl(bundle, e.episode?.cover) && (
                      <img src={pictureUrl(bundle, e.episode?.cover)!} alt="" className={isPixelArt(bundle, e.episode?.cover) ? 'pixel' : ''} />
                    )}
                    <span>
                      <strong>{e.name}</strong>
                      {e.episode?.description && <small>{e.episode.description}</small>}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {plan.difficulty.choose && !onCampaigns && (
              <DifficultyPicker plan={plan} bundle={bundle} difficulty={difficulty} setDifficulty={setDifficulty} prefix="title" />
            )}
            <div className="title-actions">
              {saved && savedName && (
                <button
                  className="btn btn-primary"
                  data-testid="title-continue"
                  onClick={() => {
                    setDifficulty(saved.difficulty);
                    onStart(saved.pos.episode, saved.pos, {
                      carry: saved.carry ?? null,
                      keep: saved.keep ?? null,
                      journal: saved.journal ?? [],
                      side: saved.side,
                      checkpoint: saved.checkpoint ?? null,
                      ...(saved.respawn ? { respawn: saved.respawn } : {}),
                    });
                  }}
                >
                  <Play size={15} /> Continue: {savedName}
                </button>
              )}
              {offered.campaign && (
                <button className={`btn${saved ? '' : ' btn-primary'}`} data-testid="title-new" onClick={() => (onCampaigns ? onCampaigns() : onStart(episode))}>
                  <Play size={15} /> {saved ? 'New game' : multi ? 'Campaign' : 'Start'}
                </button>
              )}
              {onMultiplayer && offered.coop && (
                <button className="btn" data-testid="title-coop" onClick={() => onMultiplayer('coop')}>
                  <Users size={15} /> Co-op
                </button>
              )}
              {onMultiplayer && offered.horde && (
                <button className="btn" data-testid="title-horde" onClick={() => onMultiplayer('horde')}>
                  <Skull size={15} /> Horde
                </button>
              )}
              {onMultiplayer && (offered.deathmatch || offered.team) && (
                <button className="btn" data-testid="title-multiplayer" onClick={() => onMultiplayer('versus')}>
                  <Swords size={15} /> Multiplayer
                </button>
              )}
              {onMultiplayer && multi && (
                <button className="btn" data-testid="title-join" onClick={() => onMultiplayer('join')}>
                  <Link2 size={15} /> Join a Game
                </button>
              )}
              {onEndless && (
                <button className="btn" data-testid="title-endless" onClick={() => onEndless(false)}>
                  <Repeat size={15} /> Endless
                </button>
              )}
              {onEndless && endlessOf(project.settings).randomMap && (
                <button className="btn" data-testid="title-random-map" onClick={() => onEndless(true)}>
                  <Dices size={15} /> Random map
                </button>
              )}
              {onSplit && (
                <button className="btn" data-testid="title-split" onClick={onSplit}>
                  <Users size={15} /> Split-screen
                </button>
              )}
              <button className="btn" data-testid="title-options" onClick={() => setOptions(true)}>
                <Settings2 size={15} /> Options
              </button>
              {onExit && (
                <button className="btn" data-testid="title-exit" onClick={onExit}>
                  <Undo2 size={15} /> Back to the editor
                </button>
              )}
            </div>
          </>
        )}
        {options && (
          <div className="play-options title-options" data-testid="title-options-panel">
            <LookSensitivity />
            <SoundOptions hasMusic={true} />
            <BobOption />
            <TouchOptions
              touch={touch}
              onTouch={(on) => {
                setTouch(on);
                setPrefs({ touch: on });
              }}
              canChange={touchAllowed}
              onLayout={() => setLayoutOpen(true)}
            />
            <KeyboardOptions allowJump={project.settings.allowJump} />
            <PresetOptions />
            <GameCredits project={project} />
            <button className="btn" data-testid="title-options-done" onClick={() => setOptions(false)}>
              <X size={15} /> Close options
            </button>
          </div>
        )}
      </div>
      {layoutOpen && (
        <TouchLayoutEditor layout={layout} onChange={(l) => setPrefs({ layout: l })} onClose={() => setLayoutOpen(false)} title="Your on-screen controls" />
      )}
    </div>
  );
}

/** Campaign Select (spec 1 §6.2): a card for each campaign (cover, name, description, episodes); Play starts the one picked. */
function CampaignSelect({
  bundle,
  plan,
  choices,
  difficulty,
  setDifficulty,
  onPick,
  onStart,
  onBack,
}: {
  bundle: GameBundle;
  /** The picked campaign's plan. */
  plan: GamePlan;
  choices: { campaign: Campaign; plan: GamePlan }[];
  difficulty: Difficulty;
  setDifficulty: (d: Difficulty) => void;
  onPick: (id: string) => void;
  onStart: (episode: number) => void;
  onBack: () => void;
}) {
  const project = bundle.project;
  const c = plan.campaign;
  useMenuMusic(bundle, c?.titleMusic ?? project.settings.titleMusic ?? null);
  const [episode, setEpisode] = useState(0);
  const many = plan.episodes.length > 1 && plan.episodes.every((e) => e.episode);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        onBack();
        return;
      }
      if (onControl(e)) return;
      if (e.code === 'Enter' && !e.repeat) {
        e.preventDefault();
        onStart(episode);
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [episode, onStart, onBack]);
  return (
    <div className="play-view shell title-screen" data-testid="campaign-select">
      <Backdrop bundle={bundle} id={c?.titleImage ?? c?.cover ?? null} />
      <div className="title-panel">
        <h1 className="title-name">Choose a campaign</h1>
        <div className="title-episodes">
          {choices.map((x, i) => {
            const n = x.plan.episodes.length;
            return (
              <button
                key={x.campaign.id}
                className={`title-episode${x.campaign.id === c?.id ? ' on' : ''}`}
                aria-pressed={x.campaign.id === c?.id}
                data-testid={`campaign-select-card-${i}`}
                onClick={() => {
                  if (x.campaign.id !== c?.id) setEpisode(0);
                  onPick(x.campaign.id);
                }}
              >
                {pictureUrl(bundle, x.campaign.cover) && (
                  <img src={pictureUrl(bundle, x.campaign.cover)!} alt="" className={isPixelArt(bundle, x.campaign.cover) ? 'pixel' : ''} />
                )}
                <span>
                  <strong>{x.campaign.name}</strong>
                  {x.campaign.description && <small>{x.campaign.description}</small>}
                  <small>{n === 1 ? '1 episode' : `${n} episodes`}</small>
                </span>
              </button>
            );
          })}
        </div>
        {many && (
          <div className="title-episodes">
            <span className="shell-label">Episode</span>
            {plan.episodes.map((e, i) => (
              <button key={i} className={`title-episode${episode === i ? ' on' : ''}`} data-testid={`campaign-select-episode-${i}`} onClick={() => setEpisode(i)}>
                <span>
                  <strong>{e.name}</strong>
                  {e.episode?.description && <small>{e.episode.description}</small>}
                </span>
              </button>
            ))}
          </div>
        )}
        {plan.difficulty.choose && <DifficultyPicker plan={plan} bundle={bundle} difficulty={difficulty} setDifficulty={setDifficulty} prefix="campaign-select" />}
        <div className="title-actions">
          <button className="btn btn-primary" data-testid="campaign-select-play" onClick={() => onStart(episode)}>
            <Play size={15} /> Play {c?.name ?? ''}
          </button>
          <button className="btn" data-testid="campaign-select-back" onClick={onBack}>
            <Undo2 size={15} /> Back
          </button>
        </div>
      </div>
    </div>
  );
}

function EpisodeCard({
  bundle,
  plan,
  episode,
  difficulty,
  canChoose,
  setDifficulty,
  onGo,
  onBack,
}: {
  bundle: GameBundle;
  plan: GamePlan;
  episode: number;
  difficulty: Difficulty;
  canChoose: boolean;
  setDifficulty: (d: Difficulty) => void;
  onGo: () => void;
  /** A playtest: back to the editor (a button, and Esc). */
  onBack?: () => void;
}) {
  const e = plan.episodes[episode];
  useMenuMusic(bundle, plan.campaign?.transitionMusic);
  const go = useRef(onGo);
  go.current = onGo;
  const back = useRef(onBack);
  back.current = onBack;
  useEffect(() => {
    const key = (ev: KeyboardEvent) => {
      if (ev.code === 'Escape' && back.current && !ev.defaultPrevented) {
        ev.preventDefault();
        back.current();
        return;
      }
      if (onControl(ev)) return;
      // Not for a held Enter (repeating) from the map before.
      if ((ev.code === 'Enter' || ev.code === 'Space') && !ev.repeat) {
        ev.preventDefault();
        go.current();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div className="play-view shell episode-card" data-testid="episode-card">
      <Backdrop bundle={bundle} id={e?.episode?.titleImage ?? e?.episode?.cover} />
      <div className="card-panel">
        {plan.episodes.length > 1 && <div className="card-kicker">Episode {episode + 1}</div>}
        <h1 className="card-title" data-testid="episode-card-title">
          {e?.name}
        </h1>
        {e?.episode?.description && <p className="card-desc">{e.episode.description}</p>}
        {canChoose && <DifficultyPicker plan={plan} bundle={bundle} difficulty={difficulty} setDifficulty={setDifficulty} prefix="card" />}
        <button className="btn btn-primary" data-testid="episode-card-go" onClick={onGo}>
          <Play size={15} /> Begin
        </button>
        {onBack && (
          <button className="btn" data-testid="episode-card-back" onClick={onBack}>
            <Undo2 size={15} /> Back to the editor
          </button>
        )}
      </div>
    </div>
  );
}

function Stats({ totals }: { totals: Totals }) {
  return (
    <dl className="play-stats">
      <div>
        <dt>Enemies</dt>
        <dd>
          {totals.kills} / {totals.enemies}
        </dd>
      </div>
      <div>
        <dt>Items</dt>
        <dd>
          {totals.items} / {totals.itemsTotal}
        </dd>
      </div>
      {totals.secretsTotal > 0 && (
        <div>
          <dt>Secrets</dt>
          <dd>
            {totals.secrets} / {totals.secretsTotal}
          </dd>
        </div>
      )}
      <div>
        <dt>Time</dt>
        <dd>{formatTime(totals.time)}</dd>
      </div>
    </dl>
  );
}

function EpisodeDone({
  bundle,
  plan,
  episode,
  next: nextEpisode,
  totals,
  onGo,
}: {
  bundle: GameBundle;
  plan: GamePlan;
  episode: number;
  next?: number;
  totals: Totals;
  onGo: () => void;
}) {
  const e = plan.episodes[episode];
  const next = plan.episodes[nextEpisode ?? episode + 1];
  useMenuMusic(bundle, plan.campaign?.transitionMusic);
  return (
    <div className="play-view shell" data-testid="episode-done">
      <Backdrop bundle={bundle} id={e?.episode?.titleImage ?? e?.episode?.cover} />
      <div className="play-menu-wrap">
        <div className="play-menu play-done">
          <Flag size={26} className="play-done-flag" />
          <h2>Episode complete</h2>
          <p className="play-done-map">{e?.name}</p>
          {plan.stats && <Stats totals={totals} />}
          {plan.preview && next && (
            <p className="shell-next" data-testid="episode-done-next">
              Next: <strong>{next.name}</strong>
              {next.episode?.description ? ` — ${next.episode.description}` : ''}
            </p>
          )}
          <button className="btn btn-primary" data-testid="episode-done-go" onClick={onGo}>
            <ArrowRight size={15} /> Continue
          </button>
        </div>
      </div>
    </div>
  );
}

function TheEnd({
  bundle,
  plan,
  totals,
  inEditor,
  onAgain,
  onTitle,
  onExit,
}: {
  bundle: GameBundle;
  plan: GamePlan;
  totals: Totals;
  inEditor: boolean;
  onAgain: () => void;
  onTitle: () => void;
  onExit?: () => void;
}) {
  useMenuMusic(bundle, plan.campaign?.transitionMusic);
  return (
    <div className="play-view shell" data-testid="the-end">
      <Backdrop bundle={bundle} id={plan.campaign?.titleImage ?? plan.episodes[0]?.episode?.titleImage} />
      <div className="play-menu-wrap">
        <div className="play-menu play-done">
          <Flag size={26} className="play-done-flag" />
          <h2>The end</h2>
          <p className="play-done-map">You finished {plan.title}!</p>
          {plan.stats && totals.maps > 0 && <Stats totals={totals} />}
          <button className="btn btn-primary" data-testid="the-end-again" onClick={onAgain}>
            <RotateCcw size={15} /> Play again
          </button>
          {!inEditor && (
            <button className="btn" data-testid="the-end-title" onClick={onTitle}>
              <Undo2 size={15} /> Title screen
            </button>
          )}
          {onExit && (
            <button className="btn" data-testid="the-end-exit" onClick={onExit}>
              <Undo2 size={15} /> Back to the editor
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
