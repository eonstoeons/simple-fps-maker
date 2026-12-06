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
  Map as MapIcon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Shield,
  Skull,
  Undo2,
  Wind,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { CarryRules } from '../project/campaign';
import { DIFFICULTIES } from '../project/rules';
import type { ArtifactInfo } from '../project/story';
import { WEAPON_IDS } from '../project/things';
import { defaultTouchLayout, type TouchLayout } from '../project/touch';
import type { Difficulty, Level } from '../project/types';
import { Game, type Hud, type LevelStats, type PlayerCarry, type QuickSave } from '../runtime/game';
import type { MatchSetup, MatchStatus } from '../runtime/match';
import { KillFeed, MatchOver, MatchStrip, RespawnNote, Scoreboard } from './MatchHud';
import type { CutsceneView } from '../runtime/storyRunner';
import type { DialogueView } from '../runtime/talk';
import { WEAPONS } from '../runtime/weapons';
import { setActiveGame, getActiveGame } from './active';
import { ArtifactView } from './ArtifactView';
import { Automap } from './Automap';
import type { GameBundle } from './bundle';
import { DialogueBox } from './DialogueBox';
import { DocumentReader } from './DocumentReader';
import { BobOption, KeyboardOptions, PadOptions, PresetOptions, SoundOptions, TextOptions, TouchOptions } from './Options';
import { Gamepads } from './gamepad';
import { coarsePointer, prefs, setPrefs, usePrefs, type ControlScheme } from './prefs';
import { SequencePlayer } from './SequencePlayer';
import { TouchControls, TouchLayoutEditor, vibrate } from './TouchControls';

/** The weapon slots, keys 1 to 9 and 0. */
const SLOTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function formatTime(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const KEYS: Record<string, 'forward' | 'back' | 'left' | 'right' | 'turnLeft' | 'turnRight'> = {
  KeyW: 'forward',
  ArrowUp: 'forward',
  KeyS: 'back',
  ArrowDown: 'back',
  KeyA: 'left',
  KeyD: 'right',
  ArrowLeft: 'turnLeft',
  ArrowRight: 'turnRight',
};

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

/** Does the game start with on-screen controls? */
export function touchWanted(bundle: GameBundle, test: boolean): boolean {
  const t = bundle.project.settings.touch;
  const own = prefs().touch;
  if (!test && t.mode === 'off') return false;
  if (own !== null && (test || t.playerCanChange)) return own;
  if (t.mode === 'on') return true;
  return coarsePointer();
}

/** The on-screen control layout in use: the player's own when allowed, else the creator's. */
export function useTouchLayout(bundle: GameBundle, test: boolean): TouchLayout {
  const p = usePrefs();
  const t = bundle.project.settings.touch;
  return (test || t.playerCanChange) && p.layout ? p.layout : (t.layout ?? defaultTouchLayout());
}

export interface SessionProps {
  bundle: GameBundle;
  level: Level;
  carry: PlayerCarry | null;
  keep: CarryRules | null;
  difficulty: Difficulty;
  /** Changes to start the map again from scratch. */
  runKey: string;
  /** A playtest from the editor (the creator can try every difficulty). */
  test: boolean;
  /** The map that comes next (and why it cannot be played yet), or null at the end of the game. */
  next: { name: string; problem: string | null } | null;
  /** Show the score at the end of the map. */
  showStats: boolean;
  exitLabel: string;
  canChooseDifficulty: boolean;
  journal: readonly string[];
  onRead: (docId: string) => void;
  onNext: (carry: PlayerCarry, stats: LevelStats) => void;
  onFromStart: () => void;
  onDifficulty: (d: Difficulty) => void;
  onExit: () => void;
  /** A multiplayer game (with bots, or online). */
  match?: MatchPlay;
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
  /** Shown at the end on computers that wait for the host. */
  waitNote: string | null;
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
  const matchRef = useRef(match);
  matchRef.current = match;
  const [matchSt, setMatchSt] = useState<MatchStatus | null>(null);
  const [matchOver, setMatchOver] = useState(false);
  const [scores, setScores] = useState(false);
  const [feed, setFeed] = useState<{ id: number; text: string; at: number }[]>([]);
  const [deadFor, setDeadFor] = useState(0);
  const settings = bundle.project.settings;
  const story = bundle.project.story;
  const prefsNow = usePrefs();
  const scheme: ControlScheme = prefsNow.scheme;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const [message, setMessage] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ kind: 'pickup' | 'hurt'; n: number } | null>(null);
  const [rain, setRainState] = useState(level.environment.rain);
  const [touch, setTouchState] = useState(() => touchWanted(bundle, test));
  const layout = useTouchLayout(bundle, test);
  const [hint, setHint] = useState(true);
  const [done, setDone] = useState<LevelStats | null>(null);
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
  const [journalOpen, setJournalOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  /** A game controller, once one is connected (its name). */
  const pads = useRef<Gamepads | null>(null);
  pads.current ??= new Gamepads();
  const [pad, setPad] = useState<string | null>(null);
  /** The quick save (F5) of this map, kept while it is being played. */
  const quick = useRef<QuickSave | null>(null);
  const [hasQuick, setHasQuick] = useState(false);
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
    if (held && document.pointerLockElement) document.exitPointerLock();
  }, [held, status]);

  const pausedRef = useRef(false);
  const pause = (on: boolean) => {
    const g = gameRef.current;
    setPaused(on);
    pausedRef.current = on;
    // Online, the game goes on while the menu is open (the others are still playing).
    if (!online) g?.setPaused(on);
    else if (g && on) {
      g.controls.fire = false;
      g.controls.forward = g.controls.strafe = g.controls.turn = 0;
    }
    if (!on) setJournalOpen(false);
    if (on) setMapOpen(false);
    if (on && document.pointerLockElement) document.exitPointerLock();
  };
  const restart = () => {
    gameRef.current?.restart();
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
  const quickRef = useRef({ quickSave, quickLoad });
  quickRef.current = { quickSave, quickLoad };
  const nextProblem = props.next?.problem ?? null;
  const goNext = () => {
    const g = gameRef.current;
    if (!g || !finishedStats.current) return;
    if (props.next && nextProblem) return;
    props.onNext(g.carryOut(), finishedStats.current);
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
  const doneRef = useRef({ goNext, restart });
  doneRef.current = { goNext: props.next && !nextProblem ? goNext : restart, restart };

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
      audio: bundle.audio,
      tunes: tuneRecipes(bundle.project),
      music: p.music,
      textureScales: bundle.textureScales,
      sheets: bundle.sheets,
      story,
      volumes: { music: p.volMusic, sfx: p.volSfx },
      bob: p.bob,
      ...(match ? { match: match.setup } : {}),
    })
      .then((g) => {
        if (cancelled) return g.stop();
        game = g;
        gameRef.current = g;
        setActiveGame(g);
        g.timeHeld = heldRef.current;
        g.onHud = setHud;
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
          if (matchRef.current) {
            if (document.pointerLockElement) document.exitPointerLock();
            setMatchSt(g.matchStatus());
            setMatchOver(true);
            return;
          }
          if (document.pointerLockElement) document.exitPointerLock();
          const outro = level.story.outro;
          if (outro && story.sequences.some((q) => q.id === outro)) {
            queue.current = [];
            setOverlayNow({ kind: 'outro', id: outro });
          } else afterOutroRef.current();
        };
        g.onMessage = (text) => {
          setMessage(text);
          clearTimeout(timer);
          timer = setTimeout(() => setMessage(null), 2600);
        };
        say.current = g.onMessage;
        g.onFlash = (kind) => {
          setFlash((f) => ({ kind, n: (f?.n ?? 0) + 1 }));
          if (kind === 'hurt') {
            vibrate(layoutRef.current, 40);
            pads.current?.rumble(0.6);
          }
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
            talkHeld = true;
            if (document.pointerLockElement) document.exitPointerLock();
          } else if (talkHeld) {
            talkHeld = false;
            relockRef.current();
          }
        };
        g.onCutscene = (v) => {
          setCutscene(v);
          if (v) {
            // Mark the game as held before letting go of the mouse, so losing mouse-look is not taken for Esc (a pause).
            heldRef.current = true;
            if (document.pointerLockElement) document.exitPointerLock();
          }
        };
        // A controller works as soon as one is connected (read once a frame, even while paused, for Start).
        let padName: string | null = null;
        g.onFrame = (dt) => {
          const r = pads.current!.poll(pausedRef.current || heldRef.current ? null : g, dt);
          if (r.connected !== padName) {
            const was = padName;
            padName = r.connected;
            setPad(r.connected);
            g.onMessage(r.connected ? 'Controller connected.' : was ? 'Controller disconnected.' : '');
          }
          if (r.pause && !g.dead && !g.finished && !heldRef.current) pause(!pausedRef.current);
          if (r.map && !pausedRef.current) {
            if (matchRef.current) setScores((o) => !o);
            else setMapOpen((o) => !o);
          }
        };
        g.refreshHud();
        g.enableAudio();
        g.start();
        setStatus('ready');
      })
      .catch((e: Error) => {
        setError(e.message);
        setStatus('error');
      });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      ro.disconnect();
      if (game) matchRef.current?.detach?.(game);
      game?.stop();
      if (getActiveGame() === game) setActiveGame(null);
      gameRef.current = null;
      if (document.pointerLockElement) document.exitPointerLock();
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
      if (!g.finished) setMatchSt(g.matchStatus());
      setDeadFor(g.dead ? g.deadTime : 0);
      setFeed((f) => (f.length && performance.now() - f[0].at > 6000 ? f.slice(1) : f));
    }, 250);
    return () => clearInterval(t);
  }, [match, status]);

  // Volumes follow the options.
  useEffect(() => {
    gameRef.current?.setVolumes({ music: prefsNow.volMusic, sfx: prefsNow.volSfx });
    if (gameRef.current) gameRef.current.viewBobOn = prefsNow.bob;
    gameRef.current?.setMusic(prefsNow.music);
  }, [prefsNow.volMusic, prefsNow.volSfx, prefsNow.music, prefsNow.bob, status]);

  // Keyboard and mouse.
  useEffect(() => {
    const held = new Set<string>();
    const fire = { key: false, mouse: false };
    const apply = () => {
      const g = gameRef.current;
      if (!g) return;
      const has = (k: string) => [...held].some((code) => KEYS[code] === k);
      g.controls.forward = (has('forward') ? 1 : 0) - (has('back') ? 1 : 0);
      g.controls.strafe = (has('right') ? 1 : 0) - (has('left') ? 1 : 0);
      g.controls.turn = (has('turnRight') ? 1 : 0) - (has('turnLeft') ? 1 : 0);
      g.controls.run = held.has('ShiftLeft') || held.has('ShiftRight');
      g.controls.fire = !g.paused && (fire.key || fire.mouse);
      // Deep water: Space (or V) swims up, C swims down. (Not Ctrl: Ctrl+W would close the browser tab.)
      g.controls.rise = (held.has('Space') || held.has('KeyV') ? 1 : 0) - (held.has('KeyC') ? 1 : 0);
    };
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const g = gameRef.current;
      if (g?.storyRunner.cutscene) {
        if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'Space') {
          e.preventDefault();
          g.skipCutscene();
        }
        return;
      }
      if (g?.finished && matchRef.current) return;
      if (g?.finished) {
        if (e.code === 'Enter') {
          e.preventDefault();
          doneRef.current.goNext();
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
        if (!e.repeat && !matchRef.current) (e.code === 'F5' ? quickRef.current.quickSave : quickRef.current.quickLoad)();
        return;
      }
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'KeyP') {
        e.preventDefault();
        if (g?.dead && e.code === 'Enter' && !matchRef.current) doneRef.current.restart();
        else pause(!pausedRef.current);
        return;
      }
      if (!g || g.paused || pausedRef.current) return;
      if (e.code === 'Space') e.preventDefault();
      if (e.repeat && !KEYS[e.code]) return;
      // Number keys pick a slot (0 is slot 10); pressing one again goes to the next weapon in it.
      const slot = /^Digit([0-9])$/.exec(e.code);
      if (slot) {
        g.selectSlot(Number(slot[1]) || 10);
        return;
      }
      switch (e.code) {
        case 'KeyE':
          g.use();
          return;
        case 'Tab':
          e.preventDefault();
          // In a match, hold Tab for the scores (M is the map).
          if (matchRef.current) setScores(true);
          else setMapOpen((o) => !o);
          return;
        case 'KeyM':
          e.preventDefault();
          setMapOpen((o) => !o);
          return;
        case 'Space':
          if (scheme === 'alternative') {
            fire.key = true;
          } else {
            if (!e.repeat) g.jump();
            held.add('Space');
          }
          apply();
          setHint(false);
          return;
        case 'KeyV':
          if (!e.repeat) g.jump();
          held.add('KeyV');
          apply();
          return;
        case 'KeyF':
          g.toggleFlashlight();
          return;
        case 'KeyR':
          g.reload();
          return;
        case 'KeyT':
          g.cycleWeapon(1);
          return;
        case 'KeyJ':
          if (props.journal.length) {
            pause(true);
            setJournalOpen(true);
          }
          return;
      }
      if (KEYS[e.code] || e.code.startsWith('Shift') || e.code === 'KeyC') {
        e.preventDefault();
        held.add(e.code);
        setHint(false);
        apply();
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Tab') setScores(false);
      if (e.code === 'Space') fire.key = false;
      held.delete(e.code);
      apply();
    };
    const blur = () => {
      held.clear();
      fire.key = false;
      fire.mouse = false;
      apply();
    };
    const locked = () => document.pointerLockElement === canvasRef.current;
    const move = (e: MouseEvent) => {
      if (locked()) gameRef.current?.addLook(e.movementX, e.movementY);
    };
    const mouseDown = (e: MouseEvent) => {
      if (e.button === 0 && locked()) {
        fire.mouse = true;
        apply();
      }
      // The right mouse button aims (when the game has aiming).
      if (e.button === 2 && locked() && gameRef.current) gameRef.current.controls.aim = true;
    };
    const noMenu = (e: MouseEvent) => {
      if (locked()) e.preventDefault();
    };
    const mouseUp = (e: MouseEvent) => {
      if (e.button === 2 && gameRef.current) gameRef.current.controls.aim = false;
      if (e.button === 0) {
        fire.mouse = false;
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
        fire.mouse = false;
        apply();
      }
      // Leaving mouse-look with Esc pauses the game, like most PC games (not when a story screen took the mouse).
      const g = gameRef.current;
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

  const lockMouse = () => {
    if (touch || paused || done || held || cutscene || talkHolds) return;
    setHint(false);
    const c = canvasRef.current;
    if (c && document.pointerLockElement !== c) void Promise.resolve(c.requestPointerLock()).catch(() => {});
  };
  /** After closing a story screen with a click, go back to mouse-look. */
  const relock = () => {
    if (touch) return;
    const c = canvasRef.current;
    if (c && !pausedRef.current && !gameRef.current?.finished && document.pointerLockElement !== c)
      void Promise.resolve(c.requestPointerLock()).catch(() => {});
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

  const healthClass = hud.health > 50 ? 'good' : hud.health > 25 ? 'warn' : 'bad';
  const docOf = (id: string) => story.documents.find((d) => d.id === id);
  const seqOf = (id: string) => story.sequences.find((q) => q.id === id);
  const hasMusic = !!level.environment.music;
  const levels = settings.difficulty.levels;

  return (
    <div className={`play-view${touch ? ' touch' : ''}${cutscene ? ' in-cutscene' : ''}`} data-testid="play-view">
      {/* A fresh canvas for every game: a stopped game gives its graphics memory back, which ends its canvas's drawing context. */}
      <canvas key={props.runKey} ref={canvasRef} className="play-canvas" data-testid="play-canvas" onClick={lockMouse} />
      {status === 'ready' && hud.tint && !cutscene && <div className="play-tint" style={{ background: hud.tint }} data-testid="play-tint" aria-hidden />}
      {flash && <div key={flash.n} className={`play-flash ${flash.kind}`} aria-hidden />}
      {status === 'loading' && !overlay && <div className="play-center">Building the level…</div>}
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
          {match && <KillFeed lines={feed} />}
          {match && matchSt && scores && !matchOver && <Scoreboard st={matchSt} slot={match.setup.localSlot} />}
          {hud.aim && !hud.dead && <AimMarks aim={hud.aim} />}
          {!hud.dead && !(hud.aim && hud.aim.t >= 0.5 && hud.aim.style !== 'zoom') && <div className="play-crosshair" aria-hidden />}
          {hud.draw !== null && !hud.dead && (
            <div className="play-draw" data-testid="play-draw" aria-label={`Bow drawn ${Math.round(hud.draw * 100)}%`}>
              <span style={{ width: `${hud.draw * 100}%` }} className={hud.draw >= 1 ? 'full' : ''} />
            </div>
          )}
          {hud.boss && !hud.dead && (
            <div className="play-boss" data-testid="play-boss">
              <span className="play-boss-name">
                <Skull size={14} /> {hud.boss.name}
              </span>
              <span className="play-boss-bar">
                <span style={{ width: `${hud.boss.health * 100}%` }} />
              </span>
            </div>
          )}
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
            <div className={`play-stat health ${healthClass}`} data-tip="Health">
              <Plus size={20} strokeWidth={3.5} />
              <span data-testid="play-health">{hud.health}</span>
            </div>
            <div className={`play-stat armor${hud.armor ? '' : ' none'}`} data-tip="Armor">
              <Shield size={18} strokeWidth={2.5} />
              <span data-testid="play-armor">{hud.armor}</span>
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
                const inSlot = WEAPON_IDS.filter((w) => WEAPONS[w].slot === n);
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
                  <span className={hud.ammo === 0 ? 'empty' : ''}>{hud.ammo}</span>
                  <span className={`dim${hud.reserve === 0 ? ' empty' : ''}`} data-testid="play-reserve">
                    {' '}
                    / {hud.reserve}
                  </span>
                </>
              )}
            </div>
          </div>
          {hud.prompt && !paused && !held && (
            <div className="play-prompt" data-testid="play-prompt">
              {touch ? <Hand size={14} /> : <kbd>E</kbd>} {hud.prompt}
            </div>
          )}
          {message && !hud.dead && !done && (
            <div className="play-message" data-testid="play-message">
              {message}
            </div>
          )}
          {hint && !paused && !touch && !done && !held && (
            <ControlsHint scheme={scheme} allowJump={allowJump} match={!!match} torch={!!hud.torch} pad={!!pad} aim={hud.canAim} />
          )}
          <button className="play-pause-btn" aria-label="Pause" data-testid="play-pause" onClick={() => pause(true)}>
            <Pause size={18} />
          </button>
          {mapOpen && !paused && !done && !held && <Automap game={gameRef} level={level} onClose={() => setMapOpen(false)} />}
          {touch && !paused && !hud.dead && !done && !held && (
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
                <h2>{props.next ? 'Map complete' : 'You finished the game!'}</h2>
                <p className="play-done-map">{level.name}</p>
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
                  <div>
                    <dt>Time</dt>
                    <dd data-testid="play-done-time">{formatTime(done.time)}</dd>
                  </div>
                </dl>
                {props.next && (
                  <button className="btn btn-primary" data-testid="play-next" disabled={!!nextProblem} onClick={goNext}>
                    <ArrowRight size={15} /> Next map: {props.next.name}
                  </button>
                )}
                {props.next && nextProblem && (
                  <p className="play-option-note" data-testid="play-next-problem">
                    "{props.next.name}" is not ready to play yet: {nextProblem}
                  </p>
                )}
                {!props.next && (
                  <button className="btn btn-primary" data-testid="play-from-start" onClick={test ? props.onFromStart : goNext}>
                    {test ? <RotateCcw size={15} /> : <ArrowRight size={15} />} {test ? 'Play from the start' : 'Continue'}
                  </button>
                )}
                <button className="btn" data-testid="play-again" onClick={restart}>
                  <RotateCcw size={15} /> Play this map again
                </button>
                <button className="btn" data-testid="play-done-exit" onClick={props.onExit}>
                  <Undo2 size={15} /> {props.exitLabel}
                </button>
                {!touch && props.next && !nextProblem && (
                  <p className="play-option-note">
                    or press <kbd>Enter</kbd> for the next map
                  </p>
                )}
              </div>
            </div>
          )}
          {match && hud.dead && !paused && !matchOver && (
            <RespawnNote
              st={matchSt}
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
              onAgain={match.onAgain}
              onNext={match.onNext}
              nextName={match.nextName}
              waitNote={match.waitNote}
              exitLabel={props.exitLabel}
              onExit={props.onExit}
            />
          )}
          {!match && hud.dead && !paused && !done && (
            <div className="play-dead" data-testid="play-dead">
              <h2>You died</h2>
              <button className="btn btn-primary" data-testid="play-dead-restart" onClick={restart}>
                <RotateCcw size={15} /> Restart
              </button>
              {hasQuick && (
                <button className="btn" data-testid="play-dead-load" onClick={quickLoad}>
                  <FolderOpen size={15} /> Load your save{touch ? '' : ' (F9)'}
                </button>
              )}
              {!touch && (
                <p>
                  or press <kbd>Enter</kbd>
                </p>
              )}
            </div>
          )}
          {paused && !journalOpen && (
            <div className="play-menu-wrap">
              <div className="play-menu" role="dialog" aria-label="Paused" data-testid="play-menu">
                <h2>{online ? 'Menu' : 'Paused'}</h2>
                {online && <p className="play-option-note">The game goes on while this menu is open.</p>}
                <button className="btn btn-primary" data-testid="play-resume" onClick={() => pause(false)}>
                  <Play size={15} /> Resume
                </button>
                {/* Testing from the editor, the way back is near the top; in a game it is the last thing in the menu. */}
                {test && (
                  <button className="btn" data-testid="play-exit" onClick={props.onExit}>
                    <Undo2 size={15} /> {props.exitLabel}
                  </button>
                )}
                {!match && (
                  <button className="btn" data-testid="play-restart" onClick={restart}>
                    <RotateCcw size={15} /> Restart
                  </button>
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
                {props.journal.length > 0 && !match && (
                  <button className="btn" data-testid="play-journal" onClick={() => setJournalOpen(true)}>
                    <BookOpen size={15} /> Journal ({props.journal.length})
                  </button>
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
                  {pad && <PadOptions pads={pads.current} name={pad} />}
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
          {paused && journalOpen && (
            <div className="play-menu-wrap">
              <div className="play-menu journal" role="dialog" aria-label="Journal" data-testid="journal">
                <h2>
                  <BookOpen size={20} /> Journal
                </h2>
                <p className="play-option-note">Everything you have read in this game.</p>
                <ul className="journal-list">
                  {props.journal.map((id) => {
                    const d = docOf(id);
                    if (!d) return null;
                    return (
                      <li key={id}>
                        <button
                          className="journal-item"
                          data-testid={`journal-item-${id}`}
                          onClick={() => setOverlayNow({ kind: 'doc', id, screen: false, fromJournal: true })}
                        >
                          <span className="journal-title">{d.title || d.name}</span>
                          {d.author && <span className="journal-meta">{d.author}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <button className="btn" data-testid="journal-close" onClick={() => setJournalOpen(false)}>
                  <Undo2 size={15} /> Back
                </button>
              </div>
            </div>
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
              {message}
            </div>
          )}
          {cutscene.caption && (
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
    </div>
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
  scheme,
  allowJump,
  match,
  torch,
  pad,
  aim,
}: {
  scheme: ControlScheme;
  allowJump: boolean;
  match: boolean;
  torch: boolean;
  pad: boolean;
  aim: boolean;
}) {
  const alt = scheme === 'alternative';
  if (pad)
    return (
      <div className="play-hint" data-testid="play-hint">
        Controller: <kbd>L stick</kbd> move · <kbd>R stick</kbd> look · <kbd>RT</kbd> shoot ·{' '}
        {aim && (
          <>
            <kbd>LT</kbd> aim ·{' '}
          </>
        )}
        <kbd>A</kbd> jump · <kbd>X</kbd> use · <kbd>B</kbd> reload · <kbd>Y</kbd> weapon ·{' '}
        {torch && (
          <>
            <kbd>D-pad ↑</kbd> flashlight ·{' '}
          </>
        )}
        <kbd>Start</kbd> pause
      </div>
    );
  return (
    <div className="play-hint" data-testid="play-hint">
      Click to look around · <kbd>W</kbd>
      <kbd>A</kbd>
      <kbd>S</kbd>
      <kbd>D</kbd> move ·{' '}
      {alt ? (
        <>
          <kbd>Space</kbd> shoot
        </>
      ) : (
        <>click shoot</>
      )}
      {allowJump && (
        <>
          {' '}
          · <kbd>{alt ? 'V' : 'Space'}</kbd> jump
        </>
      )}{' '}
      · <kbd>R</kbd> reload · <kbd>1</kbd>–<kbd>0</kbd> weapons · <kbd>E</kbd> use · {aim && <>right-click aim · </>}
      {torch && (
        <>
          <kbd>F</kbd> flashlight ·{' '}
        </>
      )}
      {match ? (
        <>
          <kbd>Tab</kbd> scores · <kbd>M</kbd> map · <kbd>Esc</kbd> menu
        </>
      ) : (
        <>
          <kbd>Tab</kbd> map · <kbd>F5</kbd>/<kbd>F9</kbd> save/load · <kbd>Esc</kbd> pause
        </>
      )}
    </div>
  );
}
