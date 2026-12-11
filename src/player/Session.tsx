/**
 * Playing one map: the real game full-screen, with the health and ammo
 * display, a pause menu, on-screen controls on touch screens, and the story
 * on top of it (the map's intro and outro, documents, artifacts, story
 * screens and cutscenes from events). The game shell (GameShell) decides
 * which map comes next.
 */
import { tuneRecipes } from '../project/music';
import {
  ArrowRight,
  BookOpen,
  CloudRain,
  FastForward,
  Flag,
  Flashlight,
  FlashlightOff,
  FolderOpen,
  Gauge,
  Hand,
  KeyRound,
  LifeBuoy,
  Map as MapIcon,
  Package,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Undo2,
  Wind,
} from 'lucide-react';
import { Fragment, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { CarryRules } from '../project/campaign';
import { ammoLow, hudOf, LOW_HEALTH } from '../project/hud';
import { ALL_WEAPON_IDS, DIFFICULTIES } from '../project/rules';
import type { ArtifactInfo, GotoTarget, Story } from '../project/story';
import { defaultTouchLayout, type TouchLayout } from '../project/touch';
import type { CheckpointRespawn, Difficulty, Level } from '../project/types';
import { Game, type ActiveCheckpoint, type Hud, type LevelStats, type PlayerCarry, type QuickSave } from '../runtime/game';
import type { MatchSetup, MatchStatus } from '../runtime/match';
import { DownedNote, KillFeed, MatchOver, MatchStrip, ObjectiveNote, RespawnNote, Scoreboard } from './MatchHud';
import { BossBar, Crosshair, HudLayer, HudNumber, Meter, Warnings } from './HudParts';
import { HudProbe } from './hudProbe';
import { Minimap } from './Minimap';
import { CreditsRoll, InventoryPanel, JournalPanel } from './Panels';
import type { CutsceneView } from '../runtime/storyRunner';
import type { DialogueView } from '../runtime/talk';
import { WEAPONS } from '../runtime/weapons';
import { setActiveGame, getActiveGame } from './active';
import { ArtifactView } from './ArtifactView';
import { Automap } from './Automap';
import type { GameBundle } from './bundle';
import { DialogueBox } from './DialogueBox';
import { DocumentReader } from './DocumentReader';
import { DocVoice } from './DocVoice';
import { BobOption, KeyboardOptions, LookSensitivity, MouseAssistOption, PadOptions, PadStatus, PresetOptions, SoundOptions, TextOptions, TouchOptions } from './Options';
import { BUTTON_SHORT, Gamepads, loadPadSettings, type PadAction } from './gamepad';
import { controllerOf } from '../project/controller';
import { padGameOn, setPadMenus } from './padNav';
import { padSourceFor, type PadRef } from './padSeats';
import { ScreenOwner } from './paneContext';
import { usePadPrompt } from './padPrompt';
import { ControllerPrompt } from './ControllerPrompt';
import { padGameControls } from './padControls';
import {
  actionOfKey,
  audioPrefsOf,
  bindingsOf,
  touchDevice,
  HUD_SIZES,
  keyName,
  prefs,
  setPrefs,
  usePrefs,
  type ControlScheme,
  type GameAction,
  type KeyBindings,
} from './prefs';
import { SequencePlayer } from './SequencePlayer';
import { TouchControls, TouchLayoutEditor, vibrate } from './TouchControls';
import { blurControl, isPadKey, pressesFocused, sendPadKey } from './focusKeys';

/** The weapon slots, keys 1 to 9 and 0. */
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function formatTime(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const EMPTY_HUD: Hud = {
  floorName: '',
  prompt: null,
  health: 100,
  armor: 0,
  weapon: 'pistol',
  weaponName: 'Pistol',
  ammo: 12,
  magazine: 12,
  reserve: 0,
  reloading: false,
  aim: null,
  canAim: false,
  draw: null,
  owned: ['knife', 'pistol'],
  keys: [],
  dead: false,
  powers: [],
  tint: null,
  boss: null,
  breath: null,
  torch: null,
};

const KEY_COLORS_CSS = { red: '#e0473c', blue: '#3f7fe8', yellow: '#e8c43c' } as const;

const NOT_TYPED = ['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'];
/** Is this a field the player types text into (its keys are not the game's)? */
function typingIn(t: EventTarget | null): boolean {
  if (t instanceof HTMLTextAreaElement || (t instanceof HTMLElement && t.isContentEditable)) return true;
  return t instanceof HTMLInputElement && !NOT_TYPED.includes(t.type);
}

/** Does the game start with on-screen controls? */
export function touchWanted(bundle: GameBundle, test: boolean): boolean {
  const t = bundle.project.settings.touch;
  const own = prefs().touch;
  if (!test && t.mode === 'off') return false;
  if (own !== null && (test || t.playerCanChange)) return own;
  if (t.mode === 'on') return true;
  return touchDevice();
}

/** The on-screen control layout in use: the player's own when allowed, else the creator's. */
export function useTouchLayout(bundle: GameBundle, test: boolean): TouchLayout {
  const p = usePrefs();
  const t = bundle.project.settings.touch;
  return (test || t.playerCanChange) && p.layout ? p.layout : (t.layout ?? defaultTouchLayout());
}

/** After a graphics card reset, how long to wait for the browser to give the picture back before saying it did not. */
const GPU_GIVE_UP_MS = 10_000;

/** How long after a death the death screen's buttons wait before taking a click (ms). */
const DEATH_CLICK_WAIT = 700;

/** A game kept over a page reload (after the graphics card failed), for that map's next game: F9 loads it. */
const KEPT_SAVE = 'sfm.play.keptSave';
const TYPED_ARRAYS: Record<string, { from(a: ArrayLike<number>): unknown }> = {
  Uint8Array,
  Int8Array,
  Uint8ClampedArray,
  Uint16Array,
  Int16Array,
  Uint32Array,
  Int32Array,
  Float32Array,
  Float64Array,
};
/** A quick save as text, its typed arrays, Maps, Sets and endless numbers kept (JSON alone loses them). */
function saveToText(save: QuickSave): string {
  return JSON.stringify(save, (_k, v: unknown) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $kept: 'number', v: String(v) };
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return { $kept: v.constructor.name, v: Array.from(v as unknown as ArrayLike<number>) };
    if (v instanceof Map) return { $kept: 'Map', v: [...v] };
    if (v instanceof Set) return { $kept: 'Set', v: [...v] };
    return v;
  });
}
function saveFromText(text: string): QuickSave {
  return JSON.parse(text, (_k, v: unknown) => {
    if (!v || typeof v !== 'object' || !('$kept' in v) || !('v' in v)) return v;
    const { $kept: kind, v: data } = v as { $kept: string; v: never };
    if (kind === 'number') return Number(data);
    if (kind === 'Map') return new Map(data);
    if (kind === 'Set') return new Set(data);
    return TYPED_ARRAYS[kind]?.from(data) ?? v;
  }) as QuickSave;
}
function keepSave(save: QuickSave | null): void {
  try {
    if (save) sessionStorage.setItem(KEPT_SAVE, saveToText(save));
  } catch {
    // Storage full or blocked: the page reloads all the same.
  }
}
function takeKeptSave(levelId: string): QuickSave | null {
  try {
    const raw = sessionStorage.getItem(KEPT_SAVE);
    const save = raw ? saveFromText(raw) : null;
    if (!save || save.level !== levelId) return null;
    sessionStorage.removeItem(KEPT_SAVE);
    return save;
  } catch {
    return null;
  }
}

/** A checkpoint reached, as text (kept with the game's progress for Continue). The map seen so far is left out: it is big. */
export function checkpointToText(cp: ActiveCheckpoint): string | null {
  if (!cp.save) return null;
  return saveToText({ ...cp.save, seen: [], checkpoint: { n: cp.n, id: cp.id, save: null } });
}
/** A checkpoint kept as text, or null when it does not look right (or is for another map). */
function checkpointFromText(text: string | null | undefined, levelId: string): ActiveCheckpoint | null {
  if (!text) return null;
  try {
    const save = saveFromText(text);
    const cp = save?.checkpoint;
    if (!save || save.level !== levelId || !cp || typeof cp.n !== 'number' || typeof cp.id !== 'string' || !Array.isArray(save.seen)) return null;
    delete save.checkpoint;
    return { n: cp.n, id: cp.id, save };
  } catch {
    return null;
  }
}

/**
 * Split-screen: one player's part of the screen (SplitScreen.tsx). Their own controller plays it; only player 1's part
 * takes the keyboard and mouse. Pausing is everyone's: Start, Esc or the pause button asks, and every part pauses.
 */
/** What can come after a match in split-screen (player 1's game decides, as the host does online). */
export interface SplitOver {
  title: string;
  result: string | null;
  again: (() => void) | null;
  next: (() => void) | null;
  nextName: string | null;
}

export interface PaneControl {
  /** 0 … 3: player 1 … 4. */
  player: number;
  /** This player has the keyboard and mouse. */
  keyboard: boolean;
  /** The player's own controller (or none). */
  pad: PadRef | null;
  /** Everyone's game is paused (the shared pause menu is open). */
  paused: boolean;
  /** Start, Esc, the pause button, or the mouse let go: pause everyone (true), or go on (false). */
  onPause: (on: boolean) => void;
  /** The HUD's size on this part of the screen (1: as on the whole screen). */
  hudScale: number;
  /** "P2 · Sam", in the player's colour. */
  label: string;
  color: string;
  /** The game of this part of the screen (null: it stopped). */
  onGame?: (g: Game | null) => void;
  /** The match is over on this part (its score screen is up): what comes next, for the shared menu (null: not over). */
  onMatchOver?: (over: SplitOver | null) => void;
}

export interface SessionProps {
  bundle: GameBundle;
  level: Level;
  /** The story library this map sees (its episode's view: shared items and the episode's own). Left out: the project's. */
  story?: Story;
  carry: PlayerCarry | null;
  keep: CarryRules | null;
  difficulty: Difficulty;
  /** Changes to start the map again from scratch. */
  runKey: string;
  /** A playtest from the editor (the creator can try every difficulty). */
  test: boolean;
  /** The map that comes next (and why it cannot be played yet), or null at the end of the game. */
  next: { name: string; problem: string | null } | null;
  /** The map a story "go to" action leads to instead (null: nowhere in this game, so `next`). */
  nextFor?: (to: GotoTarget) => { name: string; problem: string | null } | null;
  /** Show the score at the end of the map. */
  showStats: boolean;
  exitLabel: string;
  canChooseDifficulty: boolean;
  journal: readonly string[];
  onRead: (docId: string) => void;
  /** Go on: `to` is where the map's story sent the player (a "go to" action), or null for the next map. */
  onNext: (carry: PlayerCarry, stats: LevelStats, to: GotoTarget | null) => void;
  onFromStart: () => void;
  /** The last map: an episode or campaign ending plays after it (a playtest shows it too, before "The end"). */
  endings?: boolean;
  onDifficulty: (d: Difficulty) => void;
  onExit: () => void;
  /** A multiplayer game (with bots, or online). */
  match?: MatchPlay;
  /** Continue: the checkpoint reached on this map before (checkpointToText), to start there. */
  checkpoint?: string | null;
  /** The checkpoint reached changed (null: none, as after restarting the map), as text to keep for Continue. */
  onCheckpoint?: (text: string | null) => void;
  /** CKRT (blocks 5 and 6): this playthrough's checkpoint behavior (missing: the game settings'). */
  checkpointRespawn?: CheckpointRespawn;
  /** The player switched it in the pause menu (kept for Continue; never written to the project). */
  onCheckpointRespawn?: (mode: CheckpointRespawn) => void;
  /** Split-screen: this is one player's part of the screen (absent: the whole screen, as always). */
  pane?: PaneControl;
  /** The controller box's "Split-screen multiplayer": go to split-screen's setup with this map (absent: not offered here). */
  onSplitScreen?: () => void;
}

export interface MatchPlay {
  setup: MatchSetup;
  /** Online: connect the game to the other computers (and let go of it). */
  attach?: (g: Game) => void;
  detach?: (g: Game) => void;
  /** When it is over: play again, or go on (null: not this computer's choice). */
  onAgain: (() => void) | null;
  onNext: (() => void) | null;
  nextName: string | null;
  /** Co-op: the map a story "go to" leads every player to instead, and going there (null: nowhere in this game). */
  goto?: (to: GotoTarget) => { name: string; go: () => void } | null;
  /** Shown at the end on computers that wait for the host. */
  waitNote: string | null;
  /** NET builder: the players, Kick and Invite a player, shown in the in-game menu (spec §7.1, §7.6). */
  menu?: ReactNode;
}

type Overlay =
  | { kind: 'intro'; id: string }
  | { kind: 'outro'; id: string }
  | { kind: 'sequence'; id: string }
  | { kind: 'doc'; id: string; screen: boolean; fromJournal?: boolean }
  | { kind: 'artifact'; thing: string; info: ArtifactInfo }
  | { kind: 'layout' };

export function Session(props: SessionProps) {
  const { bundle, level, test } = props;
  const match = props.match ?? null;
  const online = !!match?.setup.online;
  /** Split-screen: this player's part of the screen (null: the whole screen). */
  const pane = props.pane ?? null;
  const paneRef = useRef(pane);
  paneRef.current = pane;
  /** This game takes the keyboard and mouse (always, except the parts of a split screen played with a controller). */
  const ownsKeys = !pane || pane.keyboard;
  /** Let go of the mouse (only the game that has it: another player's part of the screen never takes it away). */
  const freeMouse = () => {
    if (ownsKeys && document.pointerLockElement) document.exitPointerLock();
  };
  /** Split-screen: players 2 to 4 hear the game more softly and without music (player 1's game plays it for everyone). */
  const sfxShare = pane && pane.player > 0 ? 0.5 : 1;
  const musicHere = !pane || pane.player === 0;
  const matchRef = useRef(match);
  matchRef.current = match;
  const [matchSt, setMatchSt] = useState<MatchStatus | null>(null);
  /** MPH: where you are, for the objective note (team objectives only). */
  const [meAt, setMeAt] = useState<{ x: number; y: number; yaw: number } | null>(null);
  const [matchOver, setMatchOver] = useState(false);
  const [scores, setScores] = useState(false);
  const [feed, setFeed] = useState<{ id: number; text: string; at: number }[]>([]);
  const [deadFor, setDeadFor] = useState(0);
  const settings = bundle.project.settings;
  const story = props.story ?? bundle.project.story;
  const prefsNow = usePrefs();
  const scheme: ControlScheme = prefsNow.scheme;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  /** The graphics card was reset: the picture is being made again, or that failed (the player is told what to do). */
  const [gpuReset, setGpuReset] = useState<'restoring' | 'failed' | null>(null);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  /** The message on screen; pickups show lower down, by the health. */
  /** `when`: the game's clock when it was said. */
  const [message, setMessage] = useState<{ text: string; pickup: boolean; when?: number } | null>(null);
  /** What the HUD works out from the game: hits, attacks, objectives, collectibles (see hudProbe.ts). */
  const [probe, setProbe] = useState<HudProbe | null>(null);
  const [flash, setFlash] = useState<{ kind: 'pickup' | 'hurt'; n: number } | null>(null);
  const [rain, setRainState] = useState(level.environment.rain);
  const [touch, setTouchState] = useState(() => !props.pane && touchWanted(bundle, test));
  const layout = useTouchLayout(bundle, test);
  // Auto mode: a touch on the screen during play (a touch laptop, a phone the checks missed) shows the controls, unless the player turned them off.
  const touchAuto = settings.touch.mode === 'auto';
  useEffect(() => {
    if (!touchAuto || touch || props.pane) return;
    const onTouch = (e: Event) => {
      if (e instanceof PointerEvent && e.pointerType !== 'touch') return;
      if (prefs().touch === false && (test || settings.touch.playerCanChange)) return;
      setTouchState(true);
    };
    window.addEventListener('pointerdown', onTouch, true);
    window.addEventListener('touchstart', onTouch, true);
    return () => {
      window.removeEventListener('pointerdown', onTouch, true);
      window.removeEventListener('touchstart', onTouch, true);
    };
  }, [touchAuto, touch, test, settings.touch.playerCanChange]);
  const [hint, setHint] = useState(true);
  const [done, setDone] = useState<LevelStats | null>(null);
  /** Words an event said as the map ended ("reaches the exit" → a message): the score screen shows them (it hides messages). */
  const [lastWords, setLastWords] = useState<string | null>(null);
  const said = useRef<{ text: string; at: number } | null>(null);
  const [overlay, setOverlay] = useState<Overlay | null>(() => {
    const intro = level.story.intro;
    return intro && story.sequences.some((q) => q.id === intro) ? { kind: 'intro', id: intro } : null;
  });
  /** Story screens and documents that wait for the current one to close. */
  const queue = useRef<Overlay[]>([]);
  const [cutscene, setCutscene] = useState<CutsceneView | null>(null);
  /** The dialogue line on screen. */
  const [talk, setTalk] = useState<DialogueView | null>(null);
  const talkHolds = !!talk?.holds;
  /** A panel open over the pause menu: the journal (documents, codex, objectives) or the inventory. */
  const [panel, setPanel] = useState<'journal' | 'inventory' | null>(null);
  const objectivesRef = useRef(0);
  objectivesRef.current = (level.story.objectives ?? []).length;
  const [mapOpen, setMapOpen] = useState(false);
  /** A game controller, once one is connected (its name). */
  const pads = useRef<Gamepads | null>(null);
  // Split-screen: the player's own controller only (player 1 with the keyboard: theirs, if they have one).
  pads.current ??= props.pane ? new Gamepads(padSourceFor(props.pane.pad), props.pane.player) : new Gamepads();
  const [pad, setPad] = useState<string | null>(null);
  // While this game is on screen the controller plays it; the menus get it back for the pause menu (setPadMenus).
  useEffect(() => padGameOn(), []);
  /** The quick save (F5) of this map, kept while it is being played. */
  const quick = useRef<QuickSave | null>(null);
  const [hasQuick, setHasQuick] = useState(false);
  // CKRT (blocks 5 and 6): Normal Checkpoints or Persistent World Respawn, as the game has it (the pause menu switches it).
  const respawnStart = useRef(props.checkpointRespawn);
  respawnStart.current = props.checkpointRespawn;
  const [respawnMode, setRespawnMode] = useState<CheckpointRespawn>('normal');
  const allowJump = settings.allowJump;
  const finishedStats = useRef<LevelStats | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const held = overlay !== null && overlay.kind !== 'layout';
  const heldRef = useRef(held);
  heldRef.current = held || cutscene !== null || talkHolds;
  // The game waits while a story screen, document or artifact is open.
  useEffect(() => {
    const g = gameRef.current;
    if (g) g.timeHeld = held && !online;
    if (held) freeMouse();
  }, [held, status]);

  const pausedRef = useRef(false);
  const pause = (on: boolean) => {
    // Split-screen: everyone pauses together, in the shared menu (SplitScreen.tsx); this part follows pane.paused.
    if (paneRef.current) {
      if (on !== pausedRef.current) paneRef.current.onPause(on);
      return;
    }
    // Never while a story screen, document, cutscene or a conversation that stops the game is up (whatever asks: a key,
    // a pause button, the controller, the journal or inventory): the menu would open under it.
    if (on && !pausedRef.current && heldRef.current) return;
    const g = gameRef.current;
    setPaused(on);
    pausedRef.current = on;
    // Online, the game goes on while the menu is open (the others are still playing).
    if (!online) g?.setPaused(on);
    else if (g && on) {
      g.controls.fire = false;
      g.controls.forward = g.controls.strafe = g.controls.turn = 0;
    }
    if (!on) setPanel(null);
    // Back to play: a menu button left focused lets go, so Space jumps and Enter is the game's again.
    if (!on) blurControl();
    if (on) setMapOpen(false);
    if (on) freeMouse();
  };
  // Split-screen: every part pauses and goes on together (the shared menu).
  const panePaused = pane?.paused ?? false;
  useEffect(() => {
    if (!paneRef.current) return;
    const g = gameRef.current;
    setPaused(panePaused);
    pausedRef.current = panePaused;
    g?.setPaused(panePaused);
    if (panePaused) {
      if (g) {
        g.controls.fire = false;
        g.controls.forward = g.controls.strafe = g.controls.turn = 0;
      }
      setMapOpen(false);
      freeMouse();
    } else {
      setPanel(null);
      blurControl();
      // Player 1 goes back to mouse-look (the browser may want a click first: "Click to look around").
      if (ownsKeys && g && !g.dead && !g.finished) relockRef.current();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panePaused, status]);
  // Split-screen, a controller's part: its keyboard hint goes after a while (it never sees a key press).
  useEffect(() => {
    if (ownsKeys) return;
    const t = setTimeout(() => setHint(false), 9000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // "Controller detected" (padPrompt.ts): the game waits while the box asks how to play, except online (the others play on).
  const padAsk = usePadPrompt(!pane && status === 'ready');
  const askPaused = useRef(false);
  useEffect(() => {
    if (!padAsk || online) return;
    // Not over the death or score screen (nothing runs there to wait for).
    const g = gameRef.current;
    if (!pausedRef.current && g && !g.dead && !g.finished) {
      pause(true);
      askPaused.current = pausedRef.current;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [padAsk]);
  const answerPad = (id: string) => {
    const resume = askPaused.current;
    askPaused.current = false;
    if (id === 'split' && props.onSplitScreen) return props.onSplitScreen();
    if (resume) pause(false);
  };

  /** The view shakes a little when the player is hurt (more for a big hit), unless the game or the player turned it off. */
  const shakeView = (amount: number) => {
    const c = canvasRef.current;
    if (!c || amount <= 0 || !hudOf(settings).shake || prefs().calm || typeof c.animate !== 'function') return;
    const a = Math.min(9, 2 + amount / 6);
    c.animate(
      [
        { transform: 'translate(0, 0) scale(1.01)' },
        { transform: `translate(${-a}px, ${a * 0.6}px) scale(1.02)` },
        { transform: `translate(${a * 0.8}px, ${-a * 0.5}px) scale(1.02)` },
        { transform: `translate(${-a * 0.4}px, ${a * 0.3}px) scale(1.02)` },
        { transform: 'translate(0, 0) scale(1.02)' },
      ],
      { duration: 260, easing: 'ease-out' },
    );
  };
  const restart = () => {
    const g = gameRef.current;
    // CKRT (CKP-3): after dying, the start of the map is checkpoint 0: "Prevent resource softlocks" applies there too.
    const wasDead = !!g?.dead;
    g?.restart();
    if (wasDead) g?.respawnSafety();
    setMessage(null);
    setDone(null);
    finishedStats.current = null;
    queue.current = [];
    setOverlayNow(null);
    pause(false);
  };
  const say = useRef<(text: string) => void>(() => {});
  const quickSave = () => {
    const g = gameRef.current;
    if (!g) return;
    const snap = g.snapshot();
    if (!snap) {
      say.current('You cannot save right now.');
      return;
    }
    quick.current = snap;
    setHasQuick(true);
    say.current(touch ? 'Game saved.' : 'Game saved. F9 loads it.');
  };
  const quickLoad = () => {
    const g = gameRef.current;
    if (!g) return;
    if (!quick.current) {
      say.current(touch ? 'Nothing saved yet.' : 'Nothing saved yet: F5 saves the game.');
      return;
    }
    if (!g.restore(quick.current)) return;
    setDone(null);
    finishedStats.current = null;
    queue.current = [];
    setOverlayNow(null);
    pause(false);
    say.current('Game loaded.');
  };
  /** After a graphics card failure: try to make the picture again. */
  const retryGpu = () => {
    if (gameRef.current?.renderer.restore()) setGpuReset(null);
  };
  /** After a graphics card failure: keep where the player is (or their quick save) for F9 after the reload, and reload. */
  const reloadKeepingGame = () => {
    keepSave(gameRef.current?.snapshot() ?? quick.current);
    location.reload();
  };
  const quickRef = useRef({ quickSave, quickLoad });
  quickRef.current = { quickSave, quickLoad };
  /** Where the map's story sent the player (a "go to" action), when that is somewhere in this game: shown and gone to instead of the next map. */
  const leaving = gameRef.current?.finished ? gameRef.current.leaveTo : null;
  const next = (leaving && props.nextFor?.(leaving)) || props.next;
  const nextProblem = next?.problem ?? null;
  const goNext = () => {
    const g = gameRef.current;
    if (!g || !finishedStats.current) return;
    if (next && nextProblem) return;
    props.onNext(g.carryOut(), finishedStats.current, g.leaveTo);
  };
  /** Show a story screen now, or after the one that is open. */
  const overlayRef = useRef(overlay);
  overlayRef.current = overlay;
  const setOverlayNow = (o: Overlay | null) => {
    overlayRef.current = o;
    setOverlay(o);
  };
  const show = (o: Overlay) => {
    const cur = overlayRef.current;
    if (cur && cur.kind !== 'layout') queue.current.push(o);
    else setOverlayNow(o);
  };
  const closeOverlay = () => {
    const cur = overlayRef.current;
    setOverlayNow(queue.current.shift() ?? null);
    if (cur?.kind === 'outro') afterOutro();
  };
  /** The map is over and its outro (if any) has been shown. */
  const afterOutro = () => {
    if (props.showStats || test || !finishedStats.current) setDone(finishedStats.current);
    else setTimeout(() => goNextRef.current(), 0);
  };
  const goNextRef = useRef(goNext);
  goNextRef.current = goNext;
  /**
   * The score screen's main button, which Enter presses too: the next map; after the last one Continue (a playtest:
   * the endings, as players see them, when there are any; else play from the start).
   */
  const doneMain = !next && test && !props.endings ? props.onFromStart : goNext;
  /** Co-op: the host's "go to" takes every player to that map (deathmatch never has one: its story does not run). */
  const away = match && leaving && match.goto ? match.goto(leaving) : null;
  // Split-screen: the score screen at the end of a match is up on this part: the shared menu shows what comes next.
  useEffect(() => {
    const m = matchRef.current;
    paneRef.current?.onMatchOver?.(
      m && matchOver
        ? {
            title: m.setup.mode === 'coop' && !matchSt?.result ? 'Map complete' : 'Match over',
            result: matchSt?.result ?? null,
            again: away ? null : m.onAgain,
            next: away ? away.go : m.onNext,
            nextName: away ? away.name : m.nextName,
          }
        : null,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchOver, !!away, matchSt?.result]);
  const doneRef = useRef({ goNext: doneMain, restart, shown: false });
  doneRef.current = { goNext: doneMain, restart, shown: done !== null };
  /** Back to the checkpoint reached (the death screen's first button). */
  const toCheckpoint = () => {
    const g = gameRef.current;
    if (!g?.backToCheckpoint()) return;
    setDone(null);
    finishedStats.current = null;
    queue.current = [];
    setOverlayNow(null);
    pause(false);
    // (A checkpoint with no room left to stand: the map started again, and the game said so.)
    const n = g.state().checkpoint;
    if (n) say.current(`Back to checkpoint ${n}.`);
  };
  /** CKRT (block 6): switch the checkpoint behavior for this game, from the next death on (nothing else changes). */
  const chooseRespawn = (m: CheckpointRespawn) => {
    const g = gameRef.current;
    if (!g || g.checkpointRespawn === m || !g.setCheckpointRespawn(m)) return;
    setRespawnMode(m);
    props.onCheckpointRespawn?.(m);
    say.current(
      m === 'persistent'
        ? 'Persistent World Respawn: from the next death, the world stays as it is.'
        : 'Normal Checkpoints: from the next death, back to the checkpoint as it was.',
    );
  };
  /** Persistent World Respawn alone: after dying, back to the checkpoint, or the start of the map before one. */
  const keepsWorld = !match && respawnMode === 'persistent';
  /**
   * The death screen's main button, which Enter (and a controller's A) presses too: back to the checkpoint
   * reached if there is one (Persistent World Respawn: or the start), else the save if there is one, else Restart.
   */
  const deathMain = () => (hud.checkpoint || keepsWorld ? toCheckpoint() : quick.current ? quickLoad() : restart());
  const deathMainRef = useRef(deathMain);
  deathMainRef.current = deathMain;

  // Create the game.
  useEffect(() => {
    const canvas = canvasRef.current!;
    let game: Game | null = null;
    let cancelled = false;
    const fit = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    // The graphics card was reset: the game waits and the renderer makes the picture again. Say so if that takes a moment.
    let resetTimer: ReturnType<typeof setTimeout> | undefined;
    let giveUpTimer: ReturnType<typeof setTimeout> | undefined;
    const gpuFailed = () => {
      setGpuReset('failed');
      // The mouse is let go, for the buttons that say what to do.
      freeMouse();
    };
    const onGpuLost = () => {
      clearTimeout(resetTimer);
      clearTimeout(giveUpTimer);
      resetTimer = setTimeout(() => setGpuReset('restoring'), 400);
      // The browser may never give the picture back: then say so, with what to do.
      giveUpTimer = setTimeout(gpuFailed, GPU_GIVE_UP_MS);
    };
    const onGpuBack = () => {
      clearTimeout(resetTimer);
      clearTimeout(giveUpTimer);
      // The renderer makes the picture again in its own handler, after this one: then see whether it could.
      setTimeout(() => {
        if (game?.renderer.failed) gpuFailed();
        else setGpuReset(null);
      }, 0);
    };
    canvas.addEventListener('webglcontextlost', onGpuLost);
    canvas.addEventListener('webglcontextrestored', onGpuBack);
    let timer: ReturnType<typeof setTimeout> | undefined;
    setStatus('loading');
    setMessage(null);
    quick.current = null;
    setHasQuick(false);
    setMapOpen(false);
    const p = prefs();
    Game.create(canvas, level, {
      preset: p.preset,
      rain: null,
      allowJump: settings.allowJump,
      settings,
      difficulty: props.difficulty,
      carry: props.carry,
      keep: props.keep ?? undefined,
      images: bundle.images,
      skies: bundle.skies,
      audio: bundle.audio,
      tunes: tuneRecipes(bundle.project),
      music: p.music && musicHere,
      textureScales: bundle.textureScales,
      textureNames: bundle.textureNames,
      audioPrefs: audioPrefsOf(p),
      sheets: bundle.sheets,
      story,
      volumes: { music: p.volMusic * p.volMaster, sfx: p.volSfx * p.volMaster * sfxShare },
      bob: p.bob,
      calm: p.calm,
      noGore: p.noGore,
      paintball: p.paintball,
      ...(match ? { match: match.setup } : {}),
      ...(respawnStart.current ? { checkpointRespawn: respawnStart.current } : {}),
    })
      .then((g) => {
        if (cancelled) return g.stop();
        game = g;
        gameRef.current = g;
        // Split-screen: player 1's game is the one the automation API (window.sfm.play) works.
        if (!paneRef.current || paneRef.current.player === 0) setActiveGame(g);
        paneRef.current?.onGame?.(g);
        g.timeHeld = heldRef.current;
        g.onHud = setHud;
        setRespawnMode(g.checkpointRespawn);
        const hp = new HudProbe(level);
        setProbe(hp);
        // CKRT (CKP-2): the objectives done go into saves and checkpoints, and come back with them.
        g.objectivesDone = () => [...hp.done];
        g.onObjectives = (ids) => hp.resetDone(ids);
        setMatchOver(false);
        setFeed([]);
        if (matchRef.current) {
          matchRef.current.attach?.(g);
          g.onAnnounce = (text) => {
            const now = performance.now();
            setFeed((f) => [...f.filter((x) => now - x.at < 6000).slice(-3), { id: now + Math.random(), text, at: now }]);
          };
        }
        g.onFinish = (stats) => {
          finishedStats.current = stats;
          const w = said.current;
          setLastWords(w && performance.now() - w.at < 500 ? w.text : null);
          if (matchRef.current) {
            freeMouse();
            setMatchSt(g.matchStatus());
            setMatchOver(true);
            return;
          }
          freeMouse();
          const outro = level.story.outro;
          if (outro && story.sequences.some((q) => q.id === outro)) {
            queue.current = [];
            setOverlayNow({ kind: 'outro', id: outro });
          } else afterOutroRef.current();
        };
        // A message said in the same moment as a pickup flash is a pickup notice (the flash can come just before or just after
        // it): the same frame, by the game's clock (a test running many frames at once is many moments, not one).
        let pickupAt = -1;
        g.onMessage = (text) => {
          const at = performance.now();
          const when = g.time;
          said.current = text && pickupAt !== when ? { text, at } : null;
          queueMicrotask(() => {
            const pickup = pickupAt === when;
            // A pickup notice just after an event's own words (an event that says something and gives a weapon: the
            // item is taken the next frame) goes under them instead of over them.
            setMessage((m) =>
              text && pickup && m && !m.pickup && m.when !== undefined && when - m.when < 0.1
                ? { text: `${m.text}\n${text}`, pickup: false, when: m.when }
                : text
                  ? { text, pickup, when }
                  : null,
            );
            clearTimeout(timer);
            // Gone after 2.6 seconds of play: not while the game is paused (or its clock held), so it is not missed.
            const expire = () => {
              if (g.time - when < 2.6) timer = setTimeout(expire, 400);
              else setMessage(null);
            };
            timer = setTimeout(expire, 2600);
          });
        };
        say.current = g.onMessage;
        let lastHealth = g.state().health;
        g.onFlash = (kind) => {
          if (kind === 'pickup') pickupAt = g.time;
          setFlash((f) => ({ kind, n: (f?.n ?? 0) + 1 }));
          if (kind === 'hurt') {
            vibrate(layoutRef.current, 40);
            pads.current?.rumble(0.6);
            const st = g.state();
            hp.hurt(st);
            shakeView(Math.max(0, lastHealth - st.health));
          }
          lastHealth = g.state().health;
        };
        g.onRead = (docId, _thing, screen) => {
          if (!story.documents.some((d) => d.id === docId)) return;
          props.onRead(docId);
          show({ kind: 'doc', id: docId, screen });
        };
        g.onInspect = (thing, info) => show({ kind: 'artifact', thing, info });
        g.onStory = (id) => {
          if (story.sequences.some((q) => q.id === id)) show({ kind: 'sequence', id });
        };
        let talkHeld = false;
        g.onDialogue = (v) => {
          setTalk(v);
          if (v?.holds) {
            // The player may click a choice: let go of the mouse (not taken for Esc, a pause).
            heldRef.current = true;
            // Starting: the map, inventory or journal close, rather than stay behind the conversation (M can't close
            // the map while the game waits for an answer).
            if (!talkHeld) {
              setMapOpen(false);
              setPanel(null);
            }
            talkHeld = true;
            freeMouse();
          } else if (talkHeld) {
            talkHeld = false;
            relockRef.current();
          }
        };
        let cutFreed = false;
        g.onCutscene = (v) => {
          setCutscene(v);
          if (v) {
            // Mark the game as held before letting go of the mouse, so losing mouse-look is not taken for Esc (a pause).
            heldRef.current = true;
            if (ownsKeys && document.pointerLockElement) {
              cutFreed = true;
              document.exitPointerLock();
            }
          } else if (cutFreed) {
            // Over by itself: back to mouse-look (or, when the browser wants a click first, "Click to look around").
            cutFreed = false;
            relockRef.current();
          }
        };
        // A controller works as soon as one is connected (read once a frame, even while paused, for Start).
        let padName: string | null = null;
        g.onFrame = (dt) => {
          const c = canvasRef.current;
          if (c && c.clientHeight) hp.aspect = c.clientWidth / c.clientHeight;
          hp.frame(() => g.state(), dt);
          // LOOKS: the player's Look sensitivity turns the controller's view too.
          pads.current!.lookScale = prefsRef.current.mouse / 100;
          const r = pads.current!.poll(pausedRef.current || heldRef.current ? null : g, dt);
          // The pause menu's buttons are the controller's menus (padNav.ts): D-pad to choose, A to press, B to go back.
          // (Split-screen: the shared menu gives the menus the controllers, SplitScreen.tsx.)
          if (!paneRef.current) setPadMenus(pausedRef.current && !heldRef.current && !g.dead && !(g.finished && doneRef.current.shown));
          if (r.connected !== padName) {
            const was = padName;
            padName = r.connected;
            setPad(r.connected);
            g.onMessage(r.connected ? 'Controller connected.' : was ? 'Controller disconnected.' : '');
          }
          // Start pauses and resumes (and closes a pause menu opened over a story screen or conversation).
          if (r.pause && !g.dead && !g.finished && (!heldRef.current || pausedRef.current)) pause(!pausedRef.current);
          if (r.map && !pausedRef.current && !heldRef.current) {
            if (matchRef.current) setScores((o) => !o);
            else setMapOpen((o) => !o);
          }
          // A controller alone gets past what waits for a key, each press doing one thing (never the pause menu as well):
          // story screens, documents and conversations take A (Enter), B (Esc) and the D-pad (arrows); A or B skips a
          // cutscene; A restarts after death and presses the score screen's main button. In play, the buttons play.
          for (const code of r.keys) {
            // A screen waiting for the player goes first, even in a cutscene (one the cutscene opened, or its conversation):
            // A goes on there as Enter does, rather than skipping the cutscene, which may not be skippable at all.
            if (heldRef.current && sendPadKey(code, paneRef.current ? paneRef.current.player : null)) continue;
            if (g.storyRunner.cutscene) {
              if (code === 'Enter' || code === 'Escape') g.skipCutscene();
            } else if (code === 'Enter' && !heldRef.current && !pausedRef.current && !matchRef.current) {
              if (g.dead) deathMainRef.current();
              else if (g.finished && doneRef.current.shown) doneRef.current.goNext();
            }
          }
        };
        g.onCheckpoint = (cp) => props.onCheckpoint?.(cp ? checkpointToText(cp) : null);
        // Continue: back at the checkpoint reached before, with the game as it was then.
        const resumeAt = checkpointFromText(props.checkpoint, level.id);
        if (resumeAt) g.backToCheckpoint(resumeAt);
        g.refreshHud();
        g.enableAudio();
        g.start();
        setStatus('ready');
        // Where the player was when the graphics card failed and they reloaded the page: F9 brings them back.
        const kept = takeKeptSave(level.id);
        if (kept) {
          quick.current = kept;
          setHasQuick(true);
          say.current(
            touch ? 'Your game from before the reload is kept: Load brings you back.' : 'Your game from before the reload is kept: F9 brings you back.',
          );
        }
      })
      .catch((e: Error) => {
        setError(e.message);
        setStatus('error');
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ro.disconnect();
      // Before the game lets its context go on purpose.
      canvas.removeEventListener('webglcontextlost', onGpuLost);
      canvas.removeEventListener('webglcontextrestored', onGpuBack);
      clearTimeout(resetTimer);
      clearTimeout(giveUpTimer);
      setGpuReset(null);
      if (game) matchRef.current?.detach?.(game);
      game?.stop();
      if (getActiveGame() === game) setActiveGame(null);
      if (game) paneRef.current?.onGame?.(null);
      gameRef.current = null;
      freeMouse();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.runKey]);
  const afterOutroRef = useRef(afterOutro);
  afterOutroRef.current = afterOutro;

  useEffect(() => {
    if (!match || status !== 'ready') return;
    const t = setInterval(() => {
      const g = gameRef.current;
      if (!g) return;
      if (!g.finished) {
        const st = g.matchStatus();
        setMatchSt(st);
        setMeAt(st?.objectives ? { x: g.me.p.x, y: g.me.p.y, yaw: g.me.p.yaw } : null);
      }
      setDeadFor(g.dead ? g.deadTime : 0);
      setFeed((f) => (f.length && performance.now() - f[0].at > 6000 ? f.slice(1) : f));
    }, 250);
    return () => clearInterval(t);
  }, [match, status]);

  // Volumes follow the options.
  useEffect(() => {
    gameRef.current?.setVolumes({ music: prefsNow.volMusic * prefsNow.volMaster, sfx: prefsNow.volSfx * prefsNow.volMaster * sfxShare });
    if (gameRef.current) {
      gameRef.current.viewBobOn = prefsNow.bob;
      gameRef.current.calmOn = prefsNow.calm;
      gameRef.current.noGoreOn = prefsNow.noGore;
      gameRef.current.paintballOn = prefsNow.paintball;
      // Environmental audio: the player's reverb, 3D sound, quality and ambience (Options → Sound).
      gameRef.current.setAudioPrefs(audioPrefsOf(prefsNow));
    }
    gameRef.current?.setMusic(prefsNow.music && musicHere);
  }, [
    prefsNow.volMusic,
    prefsNow.volSfx,
    prefsNow.volMaster,
    prefsNow.volAmbience,
    prefsNow.audioReverb,
    prefsNow.audio3d,
    prefsNow.audioQuality,
    prefsNow.music,
    prefsNow.bob,
    prefsNow.calm,
    prefsNow.noGore,
    prefsNow.paintball,
    status,
  ]);

  // Keyboard and mouse. Which key does what comes from the player's layout and their own keys (Options → Keys).
  const prefsRef = useRef(prefsNow);
  prefsRef.current = prefsNow;
  useEffect(() => {
    // Split-screen: only player 1's part takes the keyboard and mouse.
    if (!ownsKeys) return;
    const held = new Set<string>();
    const mouse = { fire: false, aim: false };
    /** Aiming down the sights: the right mouse button or the aim key (Q) while held, or pressed once with "press to aim". */
    let aimKey = false;
    let aimToggled = false;
    let runToggled = false;
    const keys = () => bindingsOf(prefsRef.current);
    // The player's "press to aim" only matters when the game aims while held (a game set to press-to-aim already toggles).
    const toggleAim = () => prefsRef.current.toggleAim && settings.aim.mode === 'hold';
    const aim = () => {
      gameRef.current?.setAim('keys', toggleAim() ? aimToggled : aimKey || mouse.aim);
    };
    const apply = () => {
      const g = gameRef.current;
      if (!g) return;
      const b = keys();
      const has = (a: GameAction) => b[a].some((code) => held.has(code));
      const speed = prefsRef.current.turnSpeed / 100;
      g.controls.forward = (has('forward') ? 1 : 0) - (has('back') ? 1 : 0);
      g.controls.strafe = (has('right') ? 1 : 0) - (has('left') ? 1 : 0);
      g.controls.turn = ((has('turnRight') ? 1 : 0) - (has('turnLeft') ? 1 : 0)) * speed;
      g.controls.pitch = ((has('lookUp') ? 1 : 0) - (has('lookDown') ? 1 : 0)) * speed;
      g.controls.run = prefsRef.current.toggleRun ? runToggled : has('run');
      g.controls.fire = !g.paused && (has('fire') || mouse.fire);
      // Deep water: the jump keys swim up, C swims down. (Never Ctrl: Ctrl+W would close the browser tab.)
      g.controls.rise = (has('jump') ? 1 : 0) - (has('down') ? 1 : 0);
    };
    const down = (e: KeyboardEvent) => {
      // Taken before it got here (looked at before F5 and F9 are, just below, so those still save and load).
      const taken = e.defaultPrevented;
      // F5 and F9 are the game's quick save and load: never the browser's reload, which would end the run.
      if (e.code === 'F5' || e.code === 'F9') e.preventDefault();
      // Already taken (a document or story screen took Android's Back, sent at the page), or a controller's button sent
      // for such a screen: one press does one thing, so not a pause as well.
      if (taken || isPadKey(e)) return;
      // Keys typed into a text field are not the game's (a switch or slider in the pause menu still lets Esc close it).
      if (typingIn(e.target)) return;
      // The on-screen controls editor, opened from the pause menu: Esc (Android's Back) closes it. The game stays paused behind it.
      if (overlayRef.current?.kind === 'layout') {
        if (e.code === 'Escape') {
          e.preventDefault();
          setOverlayNow(queue.current.shift() ?? null);
        }
        return;
      }
      const g = gameRef.current;
      if (g?.storyRunner.cutscene) {
        if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          g.skipCutscene();
        }
        return;
      }
      // Enter or Space on a focused button in one of the player's menus (pause, score or death screen) presses that button.
      // A button anywhere else (the editor's Play) doesn't: in play, the game's keys win.
      if (pressesFocused(e)) return;
      if (g?.finished && matchRef.current) return;
      if (g?.finished) {
        if (e.code === 'Enter') {
          e.preventDefault();
          // Once a press, not again for each repeat of a held Enter.
          if (!e.repeat) doneRef.current.goNext();
        }
        if (e.code === 'F9') {
          e.preventDefault();
          quickRef.current.quickLoad();
        }
        return;
      }
      // Quick save and quick load (F5 would also reload the page: not while playing).
      if (e.code === 'F5' || e.code === 'F9') {
        e.preventDefault();
        const died = !!g?.dead;
        if (!e.repeat && !matchRef.current) (e.code === 'F5' ? quickRef.current.quickSave : quickRef.current.quickLoad)();
        // Loaded from the death screen, which let go of the mouse: back to mouse-look.
        if (died) afterDeathRef.current();
        return;
      }
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'KeyP') {
        e.preventDefault();
        // A held key (repeating) is not pressed again: no pause, resume, pause… while Enter is held into a new map.
        if (e.repeat) return;
        if (g?.dead && e.code === 'Enter' && !matchRef.current) {
          deathMainRef.current();
          afterDeathRef.current();
        }
        // Not while a story screen, document or artifact is open (it takes its own keys): the menu would open out of sight
        // behind it, and the game be paused when it closes.
        else if (!overlayRef.current) pause(!pausedRef.current);
        return;
      }
      if (!g || g.paused || pausedRef.current) return;
      if (e.code === 'Space' || e.code === 'Tab') e.preventDefault();
      // In a match, hold Tab for the scores (M is the map).
      if (e.code === 'Tab' && matchRef.current) {
        setScores(true);
        return;
      }
      // Number keys pick a slot (0 is slot 10); pressing one again goes to the next weapon in it.
      const slot = /^Digit([0-9])$/.exec(e.code);
      if (slot) {
        if (!e.repeat) g.selectSlot(Number(slot[1]) || 10);
        return;
      }
      const act = actionOfKey(keys(), e.code);
      if (!act) return;
      e.preventDefault();
      if (e.repeat) return;
      switch (act) {
        case 'use':
          g.use();
          return;
        case 'reload':
          g.reload();
          return;
        case 'flashlight':
          g.toggleFlashlight();
          return;
        case 'nextWeapon':
          g.cycleWeapon(1);
          return;
        case 'map':
          // Not while a story screen or a conversation that stops the game waits for the player.
          if (!heldRef.current) setMapOpen((o) => !o);
          return;
        case 'journal':
          if (props.journal.length || objectivesRef.current) {
            pause(true);
            // Only if it paused (not under a conversation that stops the game, say).
            if (pausedRef.current) setPanel('journal');
          }
          return;
        case 'inventory':
          pause(true);
          if (pausedRef.current) setPanel('inventory');
          return;
        case 'jump':
          g.jump();
          break;
        case 'aim':
          aimKey = true;
          if (toggleAim()) aimToggled = !aimToggled;
          aim();
          break;
        case 'run':
          runToggled = !runToggled;
          break;
      }
      held.add(e.code);
      setHint(false);
      apply();
    };
    const up = (e: KeyboardEvent) => {
      if (isPadKey(e)) return;
      if (e.code === 'Tab') setScores(false);
      if (actionOfKey(keys(), e.code) === 'aim') {
        aimKey = false;
        aim();
      }
      held.delete(e.code);
      apply();
    };
    const blur = () => {
      held.clear();
      mouse.fire = false;
      mouse.aim = false;
      aimKey = false;
      aimToggled = false;
      aim();
      apply();
    };
    const locked = () => document.pointerLockElement === canvasRef.current;
    const move = (e: MouseEvent) => {
      if (!locked()) return;
      // The player's mouse speed and "invert up and down".
      const p = prefsRef.current;
      const k = p.mouse / 100;
      // Aim assist for the mouse only when the creator gave it the mouse (Game settings → Aiming); the player's switch is the controller's.
      const s = pads.current?.settings;
      gameRef.current?.mouseLook(e.movementX * k, e.movementY * k * (p.invertY ? -1 : 1), { on: s?.aimAssist ?? null, strength: s?.assistStrength ?? null });
    };
    const mouseDown = (e: MouseEvent) => {
      if (e.button === 0 && locked()) {
        mouse.fire = true;
        apply();
      }
      // The right mouse button aims down the sights (when the game has aiming).
      if (e.button === 2 && locked()) {
        mouse.aim = true;
        if (toggleAim()) aimToggled = !aimToggled;
        aim();
      }
    };
    const noMenu = (e: MouseEvent) => {
      if (locked()) e.preventDefault();
    };
    const mouseUp = (e: MouseEvent) => {
      if (e.button === 2) {
        mouse.aim = false;
        aim();
      }
      if (e.button === 0) {
        mouse.fire = false;
        apply();
      }
    };
    let lastWheel = 0;
    const wheel = (e: WheelEvent) => {
      const g = gameRef.current;
      if (!g || g.paused || !locked() || !e.deltaY) return;
      const now = performance.now();
      if (now - lastWheel < 120) return;
      lastWheel = now;
      g.cycleWeapon(e.deltaY > 0 ? 1 : -1);
    };
    const lockChange = () => {
      if (!locked()) {
        mouse.fire = false;
        apply();
      }
      // Leaving mouse-look with Esc pauses the game, like most PC games (not when a story screen took the mouse).
      const g = gameRef.current;
      // The mouse was taken just as the map ended or the player died (the browser answers a request later): give it back
      // for the score screen's or the death screen's buttons.
      if (locked() && g?.dead && !matchRef.current) freedAtDeath.current = true;
      if (locked() && (g?.finished || (g?.dead && !matchRef.current))) document.exitPointerLock();
      if (!document.pointerLockElement && g && !pausedRef.current && !g.dead && !g.finished && !touch && !heldRef.current) pause(true);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    document.addEventListener('mousemove', move);
    document.addEventListener('mousedown', mouseDown);
    document.addEventListener('mouseup', mouseUp);
    document.addEventListener('contextmenu', noMenu);
    document.addEventListener('wheel', wheel, { passive: true });
    document.addEventListener('pointerlockchange', lockChange);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mousedown', mouseDown);
      document.removeEventListener('mouseup', mouseUp);
      document.removeEventListener('contextmenu', noMenu);
      document.removeEventListener('wheel', wheel);
      document.removeEventListener('pointerlockchange', lockChange);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [touch, scheme, props.journal.length]);

  /** The death screen is up (online the game brings the player back by itself): its buttons want the mouse. */
  const deathScreen = !match && hud.dead;
  // Its buttons take clicks only after a moment: a shot fired a moment too late is not a click on Restart.
  const [deathReady, setDeathReady] = useState(false);
  useEffect(() => {
    if (!deathScreen) {
      setDeathReady(false);
      return;
    }
    const t = setTimeout(() => setDeathReady(true), DEATH_CLICK_WAIT);
    return () => clearTimeout(t);
  }, [deathScreen]);
  const lockMouse = () => {
    if (!ownsKeys || touch || paused || done || held || cutscene || talkHolds || deathScreen) return;
    setHint(false);
    const c = canvasRef.current;
    if (c && document.pointerLockElement !== c) void Promise.resolve(c.requestPointerLock()).catch(() => {});
  };
  /** Mouse-look asked for and not answered yet: asking again then makes the browser let go in between (a pause). */
  const lockAsked = useRef(false);
  /** After closing a story screen with a click, go back to mouse-look. */
  const relock = () => {
    if (touch || !ownsKeys) return;
    // Not while something on screen still wants the mouse: another story screen or document (queued), a cutscene (its
    // Skip button), or a conversation the player clicks through or answers (a question left after Skip, say).
    const g = gameRef.current;
    const said = g?.talk.view();
    if (overlayRef.current || g?.storyRunner.cutscene || (said && (said.holds || said.choices.length > 0))) return;
    // Nor while the death screen is up (F9 with nothing saved leaves it there).
    if (g?.dead && !matchRef.current) return;
    const c = canvasRef.current;
    // Not when the map is ending (a "go to" or "end the map" answer): the score screen comes next and its buttons want the mouse.
    if (c && !pausedRef.current && !gameRef.current?.ending && document.pointerLockElement !== c && !lockAsked.current) {
      lockAsked.current = true;
      // The browser may want a click first (Esc is not one): then show "Click to look around".
      void Promise.resolve(c.requestPointerLock())
        .catch(() => setHint(true))
        .finally(() => (lockAsked.current = false));
    }
  };
  // Browsers whose requestPointerLock gives no promise say it failed with an event.
  useEffect(() => {
    const failed = () => setHint(true);
    document.addEventListener('pointerlockerror', failed);
    return () => document.removeEventListener('pointerlockerror', failed);
  }, []);
  // Play starts: the button that started it (the editor's Play) lets go of the keys.
  useEffect(blurControl, []);
  // Died: the mouse is let go, so the death screen's buttons (Restart, Load your save) can be clicked. It stays free until
  // the player picks one (a click, F9 or Enter), which goes back to mouse-look.
  const freedAtDeath = useRef(false);
  useEffect(() => {
    if (!deathScreen) freedAtDeath.current = false;
    else if (ownsKeys && document.pointerLockElement) {
      freedAtDeath.current = true;
      document.exitPointerLock();
    }
  }, [deathScreen]);
  /** A choice made on the death screen: back to mouse-look if the player was in it when they died (the click or key is
   * the browser's go-ahead). Not if they were not, nor while still dead (F9 with nothing saved). */
  const afterDeath = () => {
    if (!freedAtDeath.current || gameRef.current?.dead) return;
    freedAtDeath.current = false;
    relock();
  };
  const afterDeathRef = useRef(afterDeath);
  afterDeathRef.current = afterDeath;
  const fromDeath = (choice: () => void) => {
    choice();
    afterDeath();
  };

  const relockRef = useRef(relock);
  relockRef.current = relock;

  const setRain = (on: boolean) => {
    setRainState(on);
    gameRef.current?.setRain(on);
  };
  const setTouch = (on: boolean) => {
    setTouchState(on);
    setPrefs({ touch: on });
  };
  const canChangeTouch = test || (settings.touch.playerCanChange && settings.touch.mode !== 'off');

  const healthClass = hud.health > 50 ? 'good' : hud.health > LOW_HEALTH ? 'warn' : 'bad';
  // The HUD: the creator's style and helpers, with the player's own crosshair, size, colours and calmer screen.
  const hudSet = hudOf(settings);
  const pixel = hudSet.style === 'pixel';
  const calm = prefsNow.calm;
  const crosshair = prefsNow.crosshair === 'game' ? hudSet.crosshair : prefsNow.crosshair;
  const crosshairColor = prefsNow.crosshairColor ?? hudSet.crosshairColor;
  const lowHealth = hudSet.warnings && !hud.dead && hud.health <= LOW_HEALTH;
  const lowAmmo = hudSet.warnings && !hud.dead && !hud.reloading ? ammoLow(hud.ammo, hud.magazine, hud.reserve) : null;
  const hudZoom = HUD_SIZES.find((h) => h.id === prefsNow.hudSize)?.zoom ?? 1;
  const viewClass = [
    'play-view',
    touch ? 'touch' : '',
    cutscene ? 'in-cutscene' : '',
    paused ? 'paused' : '',
    talkHolds ? 'talking' : '',
    `hud-${hudSet.style}`,
    prefsNow.hudColors !== 'normal' ? `hud-cb-${prefsNow.hudColors}` : '',
    prefsNow.contrast ? 'hud-contrast' : '',
    calm ? 'hud-calm' : '',
  ]
    .filter(Boolean)
    .join(' ');
  const gamma = prefsNow.brightness === 100 ? null : (100 / prefsNow.brightness).toFixed(3);
  const docOf = (id: string) => story.documents.find((d) => d.id === id);
  const seqOf = (id: string) => story.sequences.find((q) => q.id === id);
  const hasMusic = !!level.environment.music;
  const levels = settings.difficulty.levels;

  return (
    <ScreenOwner.Provider value={pane ? pane.player : null}>
    <div
      className={viewClass}
      data-testid="play-view"
      data-hud={hudSet.style}
      data-player={pane ? pane.player + 1 : undefined}
      style={{ '--hud-zoom': hudZoom * (pane?.hudScale ?? 1) } as CSSProperties}
    >
      {pane && (
        <div className="split-tag" data-testid="split-tag" style={{ '--tag': pane.color } as CSSProperties}>
          {pane.label}
        </div>
      )}
      {/* Brightness (the player's option): a gamma curve, so shadows lift without washing out the light. */}
      {gamma && (
        <svg className="play-filters" width="0" height="0" aria-hidden>
          <filter id="sfm-brightness" colorInterpolationFilters="sRGB">
            <feComponentTransfer>
              <feFuncR type="gamma" amplitude="1" exponent={gamma} offset="0" />
              <feFuncG type="gamma" amplitude="1" exponent={gamma} offset="0" />
              <feFuncB type="gamma" amplitude="1" exponent={gamma} offset="0" />
            </feComponentTransfer>
          </filter>
        </svg>
      )}
      {/* A fresh canvas for every game: a stopped game gives its graphics memory back, which ends its canvas's drawing context. */}
      <canvas
        key={props.runKey}
        ref={canvasRef}
        className="play-canvas"
        data-testid="play-canvas"
        data-brightness={prefsNow.brightness}
        style={gamma ? { filter: 'url(#sfm-brightness)' } : undefined}
        onClick={lockMouse}
      />
      {status === 'ready' && hud.tint && !cutscene && <div className="play-tint" style={{ background: hud.tint }} data-testid="play-tint" aria-hidden />}
      {status === 'ready' && !cutscene && hudSet.style === 'horror' && <div className="play-vignette" aria-hidden />}
      {status === 'ready' && !cutscene && lowHealth && <div className="play-lowhealth" data-testid="play-lowhealth" aria-hidden />}
      {flash && <div key={flash.n} className={`play-flash ${flash.kind}`} aria-hidden />}
      {status === 'loading' && !overlay && (
        <div className="play-center play-loading" data-testid="play-loading">
          <span className="play-loading-map">{level.name}</span>
          <span className="play-loading-bar" aria-hidden>
            <span />
          </span>
          <span className="play-loading-note">Building the level…</span>
        </div>
      )}
      {gpuReset === 'restoring' && status === 'ready' && (
        <div className="play-center play-loading" data-testid="play-gpu-reset" role="status">
          <span className="play-loading-note">The graphics card was reset; restoring…</span>
        </div>
      )}
      {gpuReset === 'failed' && status === 'ready' && (
        <div className="play-center play-error play-gpu-failed" data-testid="play-gpu-failed" role="alert">
          {/* RND-18: its own card, so its words never sit on the (dimmed) pause menu's. */}
          <div className="play-gpu-failed-card">
            <span>The graphics card stopped working</span>
            <p>The game could not be drawn again. Your game is paused and kept: try again, or reload the page and then load it with {touch ? 'Load' : 'F9'}.</p>
            <div className="play-gpu-failed-buttons">
              <button className="btn" data-testid="play-gpu-retry" onClick={retryGpu}>
                Try again
              </button>
              <button className="btn btn-primary" data-testid="play-gpu-reload" onClick={reloadKeepingGame}>
                Reload the page
              </button>
            </div>
          </div>
        </div>
      )}
      {status === 'error' && (
        <div className="play-center play-error">
          <p>{error}</p>
          <button className="btn" onClick={props.onExit}>
            {props.exitLabel}
          </button>
        </div>
      )}
      {status === 'ready' && !cutscene && (
        <>
          <div className="play-hud-top">
            <span className="play-map">{level.name}</span>
            {level.floors.length > 1 && (
              <span className="play-floor" data-testid="play-floor">
                {hud.floorName}
              </span>
            )}
            <span className="play-difficulty" data-testid="play-difficulty">
              {levels[props.difficulty].name}
            </span>
          </div>
          {match && matchSt && <MatchStrip st={matchSt} slot={match.setup.localSlot} />}
          {match && matchSt?.objectives && <ObjectiveNote st={matchSt} slot={match.setup.localSlot} at={meAt} />}
          {match && <KillFeed lines={feed} />}
          {match && matchSt && scores && !matchOver && <Scoreboard st={matchSt} slot={match.setup.localSlot} />}
          {hud.aim && !hud.dead && <AimMarks aim={hud.aim} />}
          {!hud.dead && !(hud.aim && hud.aim.t >= 0.5 && hud.aim.style !== 'zoom') && (
            <Crosshair style={crosshair} color={crosshairColor} size={hudSet.crosshairSize} />
          )}
          {probe && !hud.dead && (
            <HudLayer probe={probe} hud={hudSet} bossShown={!!hud.boss} calm={calm} showObjectives={!paused && !held && !done && !mapOpen} />
          )}
          {hudSet.style === 'boomer' && <div className="play-bar" aria-hidden />}
          {hudSet.minimap && !touch && !match && !hud.dead && <Minimap game={gameRef} level={level} probe={probe} />}
          {hud.draw !== null && !hud.dead && (
            <div className="play-draw" data-testid="play-draw" aria-label={`Bow drawn ${Math.round(hud.draw * 100)}%`}>
              <span style={{ width: `${hud.draw * 100}%` }} className={hud.draw >= 1 ? 'full' : ''} />
            </div>
          )}
          {hud.boss && !hud.dead && <BossBar boss={hud.boss} hud={hudSet} />}
          {hud.powers.length > 0 && (
            <div className="play-powers" data-testid="play-powers">
              {hud.powers.map((p) => (
                <div key={p.id} className={`play-power${p.left !== null && p.left <= 3 ? ' ending' : ''}`} data-testid={`play-power-${p.id}`}>
                  <span>{p.name}</span>
                  <b>{p.left === null ? '∞' : p.left}</b>
                </div>
              ))}
            </div>
          )}
          <div className="play-status" data-testid="play-status">
            <div className={`play-stat health ${healthClass}`} data-tip="Health" style={{ '--fill': Math.min(1, hud.health / 100) } as CSSProperties}>
              <Plus size={20} strokeWidth={3.5} />
              <span className="play-num" data-testid="play-health">
                <HudNumber value={hud.health} pixel={pixel} />
              </span>
              <Meter value={hud.health / 100} testId="play-health-bar" />
            </div>
            <div className={`play-stat armor${hud.armor ? '' : ' none'}`} data-tip="Armor" style={{ '--fill': Math.min(1, hud.armor / 100) } as CSSProperties}>
              <Shield size={18} strokeWidth={2.5} />
              <span className="play-num" data-testid="play-armor">
                <HudNumber value={hud.armor} pixel={pixel} />
              </span>
              <Meter value={hud.armor / 100} testId="play-armor-bar" />
            </div>
            {hud.torch && (hud.torch.on || hud.torch.battery !== null) && (
              <div
                className={`play-stat torch${hud.torch.on ? ' on' : ''}${hud.torch.battery !== null && hud.torch.battery < 0.15 ? ' low' : ''}`}
                data-tip={hud.torch.charging ? 'Flashlight: charging' : `Flashlight: ${hud.torch.on ? 'on' : 'off'} (F)`}
                data-testid="play-torch"
              >
                {hud.torch.on ? <Flashlight size={18} strokeWidth={2.4} /> : <FlashlightOff size={18} strokeWidth={2.4} />}
                {hud.torch.battery !== null && (
                  <span className={`play-battery${hud.torch.charging ? ' charging' : ''}`} data-testid="play-battery">
                    <span style={{ width: `${hud.torch.battery * 100}%` }} />
                  </span>
                )}
              </div>
            )}
            {hud.breath !== null && (
              <div className={`play-stat breath${hud.breath < 0.25 ? ' low' : ''}`} data-tip="Breath: come up for air" data-testid="play-breath">
                <Wind size={18} strokeWidth={2.4} />
                <span className="play-battery">
                  <span style={{ width: `${hud.breath * 100}%` }} />
                </span>
              </div>
            )}
            {hud.keys.length > 0 && (
              <div className="play-keys" data-testid="play-keys">
                {hud.keys.map((k) => (
                  <KeyRound key={k} size={18} strokeWidth={2.6} color={KEY_COLORS_CSS[k]} aria-label={`${k} key`} data-testid={`play-key-${k}`} />
                ))}
              </div>
            )}
          </div>
          <div className="play-weapon-box">
            <div className="play-slots">
              {SLOTS.map((n) => {
                const inSlot = ALL_WEAPON_IDS.filter((w) => WEAPONS[w].slot === n);
                const has = inSlot.filter((w) => hud.owned.includes(w));
                return (
                  <button
                    key={n}
                    className={`play-slot${has.length ? ' has' : ''}${inSlot.includes(hud.weapon) ? ' on' : ''}`}
                    data-testid={`play-slot-${n % 10}`}
                    aria-label={has.length ? has.map((w) => WEAPONS[w].name).join(', ') : `Slot ${n % 10} (nothing yet)`}
                    disabled={!has.length}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      gameRef.current?.selectSlot(n);
                    }}
                  >
                    {n % 10}
                  </button>
                );
              })}
            </div>
            <div className="play-weapon" data-testid="play-weapon">
              {hud.weaponName}
            </div>
            <div className="play-ammo" data-testid="play-ammo">
              {hud.reloading ? (
                <span className="reloading">Reloading…</span>
              ) : hud.ammo === null ? (
                <span className="dim">—</span>
              ) : (
                <>
                  <HudNumber value={hud.ammo} pixel={pixel} className={hud.ammo === 0 ? 'empty' : ''} />
                  <span className={`dim${hud.reserve === 0 ? ' empty' : ''}`} data-testid="play-reserve">
                    {' '}
                    {pixel ? <HudNumber value={`/${hud.reserve}`} pixel /> : <>/ {hud.reserve}</>}
                  </span>
                </>
              )}
            </div>
          </div>
          {/* Not under a dialogue box that waits for the player (its E goes on with the talk). */}
          {hud.prompt && !paused && !held && !talk?.holds && (
            <div className="play-prompt" data-testid="play-prompt">
              {touch ? <Hand size={14} /> : <kbd>{pad ? BUTTON_SHORT[pads.current!.settings.buttons.use] : 'E'}</kbd>} {hud.prompt}
            </div>
          )}
          {!paused && !done && <Warnings health={lowHealth} ammo={lowAmmo} />}
          {message && !hud.dead && !done && (
            <div className={`play-message${message.pickup ? ' pickup' : ''}`} data-testid="play-message" data-kind={message.pickup ? 'pickup' : 'note'}>
              {message.text}
            </div>
          )}
          {hint && !paused && !touch && !done && !held && (
            <ControlsHint keys={bindingsOf(prefsNow)} allowJump={allowJump} match={!!match} torch={!!hud.torch} pad={!!pad || !ownsKeys} aim={hud.canAim} buttons={pads.current!.settings.buttons} />
          )}
          <button
            className="play-pause-btn"
            aria-label="Pause"
            data-testid="play-pause"
            onClick={(e) => {
              // Not kept focused: Enter then resumes, rather than pressing this button again.
              e.currentTarget.blur();
              pause(true);
            }}
          >
            <Pause size={18} />
          </button>
          {mapOpen && !paused && !done && !held && <Automap game={gameRef} level={level} onClose={() => setMapOpen(false)} />}
          {/* Not while a conversation stops the game either: only it takes the player's touches then (no pause menu under it). */}
          {touch && !paused && !hud.dead && !done && !held && !talkHolds && (
            <TouchControls
              game={gameRef}
              layout={layout}
              allowJump={allowJump}
              owned={hud.owned}
              weapon={hud.weapon}
              onPause={() => pause(true)}
              onMap={() => setMapOpen((o) => !o)}
              torch={hud.torch}
              aim={hud.canAim ? { can: true, on: (hud.aim?.t ?? 0) > 0 } : null}
            />
          )}
          {done && (
            <div className="play-menu-wrap">
              <div className="play-menu play-done" role="dialog" aria-label="Map complete" data-testid="play-done">
                <Flag size={26} className="play-done-flag" />
                <h2>{next ? 'Map complete' : 'You finished the game!'}</h2>
                <p className="play-done-map">{level.name}</p>
                {lastWords && (
                  <p className="play-done-words" data-testid="play-done-words">
                    {lastWords}
                  </p>
                )}
                <dl className="play-stats">
                  <div>
                    <dt>Enemies</dt>
                    <dd data-testid="play-done-kills">
                      {done.kills} / {done.enemies}
                    </dd>
                  </div>
                  <div>
                    <dt>Items</dt>
                    <dd data-testid="play-done-items">
                      {done.items} / {done.itemsTotal}
                    </dd>
                  </div>
                  {done.secretsTotal > 0 && (
                    <div>
                      <dt>Secrets</dt>
                      <dd data-testid="play-done-secrets">
                        {done.secrets} / {done.secretsTotal}
                      </dd>
                    </div>
                  )}
                  {probe && probe.view.collectTotal > 0 && (
                    <div>
                      <dt>Collectibles</dt>
                      <dd data-testid="play-done-collectibles">
                        {probe.view.collected} / {probe.view.collectTotal}
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>Time</dt>
                    <dd data-testid="play-done-time">{formatTime(done.time)}</dd>
                  </div>
                </dl>
                {!next && hudSet.credits.trim() && <CreditsRoll text={hudSet.credits} title={bundle.project.settings.title || bundle.project.name} />}
                {next && (
                  <button className="btn btn-primary" data-testid="play-next" disabled={!!nextProblem} onClick={goNext}>
                    <ArrowRight size={15} /> Next map: {next.name}
                  </button>
                )}
                {next && nextProblem && (
                  <p className="play-option-note" data-testid="play-next-problem">
                    "{next.name}" is not ready to play yet: {nextProblem}
                  </p>
                )}
                {!next && (
                  <button className="btn btn-primary" data-testid="play-from-start" onClick={doneMain}>
                    {test && !props.endings ? <RotateCcw size={15} /> : <ArrowRight size={15} />}{' '}
                    {test && !props.endings ? 'Play from the start' : test ? 'Continue to the ending' : 'Continue'}
                  </button>
                )}
                <button className="btn" data-testid="play-again" onClick={restart}>
                  <RotateCcw size={15} /> Play this map again
                </button>
                <button className="btn" data-testid="play-done-exit" onClick={props.onExit}>
                  <Undo2 size={15} /> {props.exitLabel}
                </button>
                {!touch && next && !nextProblem && (
                  <p className="play-option-note">
                    or press <kbd>Enter</kbd> for the next map
                  </p>
                )}
              </div>
            </div>
          )}
          {/* NET builder: team mates who are down and can be revived (spec §7.5). */}
          {match && matchSt && !matchOver && <DownedNote st={matchSt} slot={match.setup.localSlot} touch={touch} />}
          {match && hud.dead && !paused && !matchOver && (
            <RespawnNote
              st={matchSt}
              down={matchSt?.scores.find((l) => l.slot === match.setup.localSlot)?.down}
              wait={gameRef.current?.respawnWait() ?? 0}
              deadFor={deadFor}
              touch={touch}
              onBack={() => {
                const g = gameRef.current;
                if (g && g.deadTime >= g.respawnWait()) g.respawnLocal();
              }}
            />
          )}
          {match && matchOver && (
            <MatchOver
              st={matchSt}
              slot={match.setup.localSlot}
              title={match.setup.mode === 'coop' && !matchSt?.result ? 'Map complete' : 'Match over'}
              // Split-screen: the shared menu over every part has the buttons (any controller works them there).
              onAgain={pane ? null : away ? null : match.onAgain}
              onNext={pane ? null : away ? away.go : match.onNext}
              nextName={away ? away.name : match.nextName}
              waitNote={pane ? null : match.waitNote}
              exitLabel={props.exitLabel}
              onExit={pane ? undefined : props.onExit}
            />
          )}
          {!match && hud.dead && !paused && !done && (
            <div className="play-dead" data-testid="play-dead">
              <h2>You died</h2>
              {/* Well below the crosshair, the safe choice first: a late shot or click there does not throw the run away. */}
              <div className="play-dead-actions">
                {(!!hud.checkpoint || keepsWorld) && (
                  <button className="btn btn-primary" data-testid="play-dead-checkpoint" disabled={!deathReady} onClick={() => fromDeath(toCheckpoint)}>
                    <Flag size={15} /> {hud.checkpoint ? `Back to Checkpoint ${hud.checkpoint}` : 'Back to the start'}
                  </button>
                )}
                {hasQuick && (
                  <button
                    className={hud.checkpoint ? 'btn' : 'btn btn-primary'}
                    data-testid="play-dead-load"
                    disabled={!deathReady}
                    onClick={() => fromDeath(quickLoad)}
                  >
                    <FolderOpen size={15} /> Load your save{touch ? '' : ' (F9)'}
                  </button>
                )}
                <button
                  className={hasQuick || hud.checkpoint ? 'btn' : 'btn btn-primary'}
                  data-testid="play-dead-restart"
                  disabled={!deathReady}
                  onClick={() => fromDeath(restart)}
                >
                  <RotateCcw size={15} /> Restart{hasQuick || hud.checkpoint ? ' the map' : ''}
                </button>
              </div>
              {!touch && (
                <p>
                  or press <kbd>Enter</kbd>{' '}
                  {hud.checkpoint ? `to go back to checkpoint ${hud.checkpoint}` : keepsWorld ? 'to go back to the start' : hasQuick ? 'to load your save' : 'to restart'}
                </p>
              )}
            </div>
          )}
          {paused && !panel && !pane && (
            <div className="play-menu-wrap">
              <div className="play-menu" role="dialog" aria-label="Paused" data-testid="play-menu">
                <h2>{online ? 'Menu' : 'Paused'}</h2>
                {online && <p className="play-option-note">The game goes on while this menu is open.</p>}
                <button className="btn btn-primary" data-testid="play-resume" onClick={() => pause(false)}>
                  <Play size={15} /> Resume
                </button>
                {/* NET builder: players, Kick, Invite a player. */}
                {match?.menu}
                {/* Testing from the editor, the way back is near the top; in a game it is the last thing in the menu. */}
                {test && (
                  <button className="btn" data-testid="play-exit" onClick={props.onExit}>
                    <Undo2 size={15} /> {props.exitLabel}
                  </button>
                )}
                {!match && (
                  <button className="btn" data-testid="play-restart" onClick={restart}>
                    <RotateCcw size={15} /> Restart level
                  </button>
                )}
                {/* CKRT (owner's request): back to the checkpoint reached, the same as "Back to Checkpoint N" after dying. */}
                {!match && !!hud.checkpoint && (
                  <button className="btn" data-testid="play-restart-checkpoint" onClick={toCheckpoint}>
                    <Flag size={15} /> Restart from checkpoint {hud.checkpoint}
                  </button>
                )}
                {/* CKRT (block 6): what dying does in this game, switched at any time; it applies from the next death. */}
                {!match && (
                  <div className="play-menu-row" role="group" aria-label="Checkpoints" data-testid="play-respawn">
                    {(['normal', 'persistent'] as const).map((m) => (
                      <button
                        key={m}
                        className={respawnMode === m ? 'btn btn-primary' : 'btn'}
                        aria-pressed={respawnMode === m}
                        data-testid={`play-respawn-${m}`}
                        title={
                          m === 'normal'
                            ? 'After dying, back to the latest checkpoint with the game as it was then.'
                            : 'After dying, back to the latest checkpoint with the world as it is: defeated enemies, opened doors, items taken and objectives done stay that way.'
                        }
                        onClick={() => chooseRespawn(m)}
                      >
                        {m === 'normal' ? 'Normal Checkpoints' : 'Persistent World Respawn'}
                      </button>
                    ))}
                  </div>
                )}
                <div className="play-menu-row">
                  {!match && (
                    <>
                      <button className="btn" data-testid="play-quicksave" onClick={quickSave}>
                        <Save size={15} /> Save{touch ? '' : ' (F5)'}
                      </button>
                      <button className="btn" data-testid="play-quickload" disabled={!hasQuick} onClick={quickLoad}>
                        <FolderOpen size={15} /> Load{touch ? '' : ' (F9)'}
                      </button>
                    </>
                  )}
                  <button
                    className="btn"
                    data-testid="play-map"
                    onClick={() => {
                      pause(false);
                      setMapOpen(true);
                    }}
                  >
                    <MapIcon size={15} /> Map{touch ? '' : match ? ' (M)' : ' (Tab)'}
                  </button>
                </div>
                {/* Help for a player who is stuck (Game settings → Help when stuck): the way to the next goal, on the map at once. */}
                {gameRef.current?.stuckHelp && (
                  <button
                    className="btn"
                    data-testid="play-stuck-help"
                    onClick={() => {
                      const g = gameRef.current;
                      const way = g?.askStuck();
                      pause(false);
                      if (way) setMapOpen(true);
                      else g?.onMessage('There is no key, door or exit to show the way to from here.');
                    }}
                  >
                    <LifeBuoy size={15} /> I&rsquo;m stuck
                  </button>
                )}
                {!match && (
                  <div className="play-menu-row">
                    {(props.journal.length > 0 || objectivesRef.current > 0) && (
                      <button className="btn" data-testid="play-journal" onClick={() => setPanel('journal')}>
                        <BookOpen size={15} /> Journal{props.journal.length > 0 && ` (${props.journal.length})`}
                        {touch ? '' : ' (J)'}
                      </button>
                    )}
                    <button className="btn" data-testid="play-inventory-open" onClick={() => setPanel('inventory')}>
                      <Package size={15} /> Inventory{touch ? '' : ' (I)'}
                    </button>
                  </div>
                )}
                <div className="play-options">
                  {(test || props.canChooseDifficulty) && !match && (
                    <div className="play-option column">
                      <span className="play-option-title">
                        <Gauge size={15} /> Difficulty
                      </span>
                      <div className="play-presets">
                        {DIFFICULTIES.map((d) => (
                          <button
                            key={d}
                            className={`play-preset${props.difficulty === d ? ' on' : ''}`}
                            aria-pressed={props.difficulty === d}
                            data-testid={`play-difficulty-${d}`}
                            onClick={() => props.difficulty !== d && props.onDifficulty(d)}
                          >
                            {levels[d].name}
                          </button>
                        ))}
                      </div>
                      <p className="play-option-note" data-testid="play-difficulty-note">
                        {levels[props.difficulty].description} Changing it starts the map again.
                        {test &&
                          !settings.difficulty.playerChooses &&
                          ` Players of your game always get ${levels[settings.difficulty.default].name}; you can still test the others here.`}
                      </p>
                    </div>
                  )}
                  <LookSensitivity />
                  <label className="play-option">
                    <CloudRain size={15} />
                    <span>Rain</span>
                    <input type="checkbox" checked={rain} data-testid="play-rain" onChange={(e) => setRain(e.target.checked)} />
                    <span className="play-switch" aria-hidden />
                  </label>
                  <SoundOptions hasMusic={hasMusic} />
                  <TextOptions />
                  <BobOption />
                  <TouchOptions touch={touch} onTouch={setTouch} canChange={canChangeTouch} onLayout={() => setOverlayNow({ kind: 'layout' })} />
                  <KeyboardOptions allowJump={allowJump} />
                  {pad ? (
                    <PadOptions pads={pads.current} name={pad} controller={controllerOf(settings)} aiming={settings.aim.mode !== 'off'} />
                  ) : (
                    <>
                      <PadStatus />
                      <MouseAssistOption pads={pads.current} controller={settings.controller} />
                    </>
                  )}
                  <PresetOptions onPreset={(p) => gameRef.current?.setPreset(p)} />
                </div>
                {!test && (
                  <button className="btn" data-testid="play-exit" onClick={props.onExit}>
                    <Undo2 size={15} /> {props.exitLabel}
                  </button>
                )}
              </div>
            </div>
          )}
          {paused && !pane && panel === 'journal' && (
            <JournalPanel
              journal={props.journal}
              docOf={docOf}
              probe={probe}
              onOpen={(id) => setOverlayNow({ kind: 'doc', id, screen: false, fromJournal: true })}
              onClose={() => setPanel(null)}
            />
          )}
          {paused && !pane && panel === 'inventory' && gameRef.current && (
            <InventoryPanel state={gameRef.current.state()} hud={hud} level={level} probe={probe} onClose={() => setPanel(null)} />
          )}
        </>
      )}
      {cutscene && (
        <div className="cutscene" data-testid="cutscene">
          <div className="cutscene-bar top" />
          <div className="cutscene-bar bottom" />
          <div className="cutscene-fade" style={{ opacity: cutscene.fade }} />
          {message && (
            <div className="play-message" data-testid="play-message">
              {message.text}
            </div>
          )}
          {/* While a dialogue is up, the dialogue box shows the caption just above itself. */}
          {cutscene.caption && !talk && (
            <div className="cutscene-caption" data-testid="cutscene-caption">
              {cutscene.caption}
            </div>
          )}
          {cutscene.skippable && (
            <button
              className="story-btn cutscene-skip"
              data-testid="cutscene-skip"
              onClick={() => {
                gameRef.current?.skipCutscene();
                relock();
              }}
            >
              <FastForward size={14} /> Skip
            </button>
          )}
        </div>
      )}
      {talk && status === 'ready' && !done && (
        <DialogueBox
          view={talk}
          bundle={bundle}
          active={!paused && !held}
          // The line holds only while the game itself is stopped (online it never is: the others play on).
          hold={!online && (paused || held)}
          caption={cutscene?.caption ?? null}
          inCutscene={!!cutscene}
          onNext={() => gameRef.current?.talk.next()}
          onChoose={(i) => gameRef.current?.talk.choose(i)}
          onSkip={() => gameRef.current?.talk.skip()}
        />
      )}
      {overlay && (overlay.kind === 'intro' || overlay.kind === 'outro' || overlay.kind === 'sequence') && seqOf(overlay.id) && (
        <SequencePlayer
          key={`${overlay.kind}-${overlay.id}`}
          bundle={bundle}
          sequence={seqOf(overlay.id)!}
          onDone={() => {
            closeOverlay();
            if (overlay.kind !== 'outro') relock();
          }}
        />
      )}
      {overlay?.kind === 'doc' && docOf(overlay.id) && (
        <DocumentReader
          key={overlay.id}
          bundle={bundle}
          doc={docOf(overlay.id)!}
          screen={overlay.screen}
          onClose={() => {
            const fromJournal = overlay.fromJournal;
            closeOverlay();
            if (!fromJournal) relock();
          }}
        />
      )}
      {overlay?.kind === 'doc' && docOf(overlay.id) && (
        <DocVoice key={`voice-${overlay.id}`} bundle={bundle} doc={docOf(overlay.id)!} auto={!overlay.fromJournal} />
      )}
      {overlay?.kind === 'artifact' && (
        <ArtifactView
          bundle={bundle}
          info={overlay.info}
          onTake={() => {
            gameRef.current?.takeArtifact(overlay.thing);
            closeOverlay();
            relock();
          }}
          onClose={() => {
            closeOverlay();
            relock();
          }}
        />
      )}
      {overlay?.kind === 'layout' && (
        <TouchLayoutEditor
          layout={layout}
          onChange={(l) => setPrefs({ layout: l })}
          onClose={() => setOverlayNow(queue.current.shift() ?? null)}
          title="Your on-screen controls"
        />
      )}
      {padAsk && (
        <ControllerPrompt
          pad={padAsk}
          question="How do you want to play?"
          note={online ? 'The game goes on: you are playing online.' : 'The game is paused.'}
          controls={padGameControls(pads.current?.settings.buttons ?? loadPadSettings().buttons)}
          choices={[
            { id: 'single', button: 'A', label: 'Play on my own with this controller', note: 'It works alongside the keyboard and mouse.' },
            {
              id: 'split',
              button: 'X',
              label: 'Split-screen multiplayer',
              note: 'Up to 4 players on this screen: one on the keyboard and mouse, the others on controllers. Co-op or versus.',
              blocked: online
                ? 'Not during an online game: leave it first.'
                : !props.onSplitScreen
                  ? 'Not from here: choose Split-screen on the title screen (or in the editor).'
                  : null,
            },
          ]}
          onChoose={answerPad}
        />
      )}
    </div>
    </ScreenOwner.Provider>
  );
}

/** What aiming adds to the screen: a sight mark, or a scope round the view. */
function AimMarks({ aim }: { aim: NonNullable<Hud['aim']> }) {
  if (aim.scope) {
    const shown = Math.max(0, Math.min(1, (aim.t - 0.6) / 0.4));
    return (
      <div className={`play-scope ${aim.style}`} style={{ opacity: shown }} data-testid="play-scope" aria-hidden>
        <div className="play-scope-ring" />
        {aim.style === 'longscope' && <div className="play-scope-marks" />}
      </div>
    );
  }
  if (aim.style === 'iron' || aim.style === 'zoom') return null;
  return <div className={`play-sight ${aim.style}`} style={{ opacity: Math.max(0, (aim.t - 0.4) / 0.6) }} data-testid="play-sight" aria-hidden />;
}

function ControlsHint({
  keys,
  allowJump,
  match,
  torch,
  pad,
  aim,
  buttons,
}: {
  keys: KeyBindings;
  allowJump: boolean;
  match: boolean;
  torch: boolean;
  pad: boolean;
  aim: boolean;
  /** The controller's buttons (the player can set them: More controller settings). */
  buttons: Record<PadAction, number>;
}) {
  if (pad) {
    const b = (a: PadAction) => <kbd>{BUTTON_SHORT[buttons[a]]}</kbd>;
    return (
      <div className="play-hint" data-testid="play-hint">
        Controller: <kbd>L stick</kbd> move · <kbd>R stick</kbd> look · {b('fire')} shoot ·{' '}
        {aim && <>{b('aim')} aim · </>}
        {b('jump')} jump · {b('use')} use · {b('reload')} reload · {b('next')} weapon ·{' '}
        {torch && <>{b('light')} flashlight · </>}
        <kbd>Start</kbd> pause
      </div>
    );
  }
  // Each key stays on one line with what it does.
  const items: React.ReactNode[] = [
    'Click to look around',
    <>
      {(['forward', 'left', 'back', 'right'] as const).map((a) => (
        <K key={a} k={keys[a]} />
      ))}{' '}
      move
    </>,
    keys.fire.length ? (
      <>
        <K k={keys.fire} /> shoot
      </>
    ) : (
      'click shoot'
    ),
    allowJump && keys.jump.length > 0 && (
      <>
        <K k={keys.jump} /> jump
      </>
    ),
    keys.lookUp.length > 0 && (
      <>
        <K k={keys.turnLeft} />
        <K k={keys.lookUp} />
        <K k={keys.lookDown} />
        <K k={keys.turnRight} /> look
      </>
    ),
    <>
      <K k={keys.reload} /> reload
    </>,
    <>
      <kbd>1</kbd>–<kbd>0</kbd> weapons
    </>,
    <>
      <K k={keys.use} /> use
    </>,
    aim && (
      <>
        right-click or <K k={keys.aim} /> aim
      </>
    ),
    torch && (
      <>
        <K k={keys.flashlight} /> flashlight
      </>
    ),
    ...(match
      ? [
          <>
            <kbd>Tab</kbd> scores
          </>,
          <>
            <K k={keys.map.filter((c) => c !== 'Tab')} /> map
          </>,
          <>
            <kbd>Esc</kbd> menu
          </>,
        ]
      : [
          <>
            <K k={keys.map} /> map
          </>,
          <>
            <kbd>F5</kbd>/<kbd>F9</kbd> save/load
          </>,
          <>
            <kbd>Esc</kbd> pause
          </>,
        ]),
  ].filter(Boolean);
  return (
    <div className="play-hint" data-testid="play-hint">
      {items.map((x, i) => (
        <Fragment key={i}>
          {i > 0 && ' '}
          <span className="play-hint-item">
            {x}
            {i < items.length - 1 && ' ·'}
          </span>
        </Fragment>
      ))}
    </div>
  );
}

/** The first key of an action, as a key cap (nothing when it has no key). */
function K({ k }: { k: string[] }) {
  return k.length ? <kbd>{keyName(k[0])}</kbd> : null;
}
