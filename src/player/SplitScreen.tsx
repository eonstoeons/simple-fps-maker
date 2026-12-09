/**
 * Split-screen: up to 4 players on one screen. Player 1 plays with the keyboard and mouse (and may hold a controller
 * too); players 2 to 4 each have a controller. Co-op (the maps together, against the enemies), deathmatch, team games
 * and horde, with bots if wanted: the same games as online play, joined inside this page (splitLobby.ts), each player
 * on their own part of the screen with their own view and HUD (Session's `pane`).
 *
 * Setup: a controller that is not playing yet joins with A (B leaves again). Once playing, another controller joins
 * with Start, straight into the map being played. Start on any controller (or Esc) pauses everyone, in one shared menu.
 */
import { ArrowRight, Gamepad2, Keyboard, LogOut, Play, RotateCcw, Trophy, Undo2, UserMinus, Users } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import type { GamePlan } from '../project/campaign';
import { scopedStory } from '../project/story';
import {
  BOT_SKILLS,
  BOT_SKILL_NAMES,
  MATCH_MODES,
  MODE_HINTS,
  MODE_NAMES,
  PLAYER_COLORS,
  PLAYER_COLOR_NAMES,
  normalizeMultiplayer,
  type BotSkill,
  type MatchMode,
  type MatchRules,
} from '../project/multiplayer';
import { PLAYER_CAP } from '../project/mapTypes';
import { DIFFICULTIES } from '../project/rules';
import type { Difficulty, Level } from '../project/types';
import type { MatchSetup } from '../runtime/match';
import type { GameTarget, StartInfo } from '../net/lobby';
import { setSplitGame } from './active';
import type { GameBundle } from './bundle';
import { PadControlList } from './ControllerPrompt';
import { setKeyboardOwner } from './focusKeys';
import { savedIdentity, saveIdentity } from './identity';
import { MapCards } from './MapCards';
import { matchRulesOf } from './MatchRules';
import { gotoMap, mapsFor, nextMap } from './Multiplayer';
import { PAD_GAME_CONTROLS, PAD_JOIN_CONTROLS, PAD_PAUSE_CONTROLS } from './padControls';
import { holdPadNav, setPadMenus } from './padNav';
import { takeChosenPad } from './padPrompt';
import { MAX_LOCAL, PAD_BUTTONS, PadPresses, findPad, listPads, padLabel, padRef, samePad, setLocalSeats, type Seat } from './padSeats';
import { Session, type MatchPlay, type SplitOver } from './Session';
import { SplitLobby } from './splitLobby';

/** Two players: side by side, or one above the other. */
export type SplitLayout = 'columns' | 'rows';
const LAYOUT_KEY = 'sfm.split.layout';

function savedLayout(): SplitLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'rows' ? 'rows' : 'columns';
  } catch {
    return 'columns';
  }
}

/** Where each player's part of the screen is (percent of the screen), for 1 to 4 players. */
export function splitRects(n: number, layout: SplitLayout): { left: number; top: number; width: number; height: number }[] {
  if (n <= 1) return [{ left: 0, top: 0, width: 100, height: 100 }];
  if (n === 2)
    return layout === 'rows'
      ? [
          { left: 0, top: 0, width: 100, height: 50 },
          { left: 0, top: 50, width: 100, height: 50 },
        ]
      : [
          { left: 0, top: 0, width: 50, height: 100 },
          { left: 50, top: 0, width: 50, height: 100 },
        ];
  if (n === 3)
    return [
      { left: 0, top: 0, width: 100, height: 50 },
      { left: 0, top: 50, width: 50, height: 50 },
      { left: 50, top: 50, width: 50, height: 50 },
    ];
  return [
    { left: 0, top: 0, width: 50, height: 50 },
    { left: 50, top: 0, width: 50, height: 50 },
    { left: 0, top: 50, width: 50, height: 50 },
    { left: 50, top: 50, width: 50, height: 50 },
  ];
}

/** How big the HUD is on each part of the screen. */
const hudScaleFor = (n: number, layout: SplitLayout): number => (n <= 1 ? 1 : n === 2 ? (layout === 'rows' ? 0.72 : 0.8) : 0.68);

interface Choice {
  mode: MatchMode;
  levelId: string;
  difficulty: Difficulty;
  /** Co-op: on through the maps after this one. */
  campaign: boolean;
  bots: number;
  skill: BotSkill;
  rules: MatchRules;
}

/** The first colour nobody has. */
function freeColor(seats: readonly Seat[], from = 0): number {
  for (let k = 0; k < PLAYER_COLORS.length; k++) {
    const c = (from + k) % PLAYER_COLORS.length;
    if (!seats.some((s) => s.color === c)) return c;
  }
  return 0;
}

/** The next colour nobody else has, going one way round. */
function nextColor(seats: readonly Seat[], seat: Seat, dir: 1 | -1): number {
  for (let k = 1; k <= PLAYER_COLORS.length; k++) {
    const c = (seat.color + dir * k + PLAYER_COLORS.length * 2) % PLAYER_COLORS.length;
    if (!seats.some((s) => s !== seat && s.color === c)) return c;
  }
  return seat.color;
}

/** The lowest free player number (1 … 3: player 2 … 4). */
function freePlayer(seats: readonly Seat[]): number {
  for (let p = 1; p < MAX_LOCAL; p++) if (!seats.some((s) => s.player === p)) return p;
  return -1;
}

export interface SplitScreenProps {
  bundle: GameBundle;
  plan: GamePlan | null;
  /** The map to start on (the playtest's, or the game being played); absent: the first one the mode can play. */
  levelId?: string | null;
  mode?: MatchMode;
  /** The players already (building together hands them over). */
  seats?: Seat[] | null;
  /** Straight into the game with these players. */
  go?: boolean;
  onExit: () => void;
  /** What leaving says ("Back to the editor", "Back to the title screen"). */
  exitLabel: string;
}

export function SplitScreen(props: SplitScreenProps) {
  const { bundle, plan } = props;
  const project = bundle.project;
  const mp = project.settings.multiplayer;
  const player1 = (): Seat => {
    const id = savedIdentity();
    return { player: 0, name: id.name, color: id.color, keyboard: true, pad: null };
  };
  const [seats, setSeatsState] = useState<Seat[]>(() => {
    if (props.seats?.length) return props.seats.map((s) => ({ ...s }));
    const first = player1();
    const list = [first];
    // The controller the box was answered with ("Split-screen multiplayer") is player 2 already.
    const chosen = takeChosenPad();
    if (chosen) list.push({ player: 1, name: 'Player 2', color: freeColor(list, first.color + 1), keyboard: false, pad: { index: chosen.index, id: chosen.id } });
    return list;
  });
  const seatsRef = useRef(seats);
  seatsRef.current = seats;
  const setSeats = (f: (s: Seat[]) => Seat[]) =>
    setSeatsState((s) => {
      const next = f(s);
      seatsRef.current = next;
      return next;
    });

  // The modes this game offers (co-op always: any map can be played together), with maps to play them on.
  const modes = useMemo(
    () =>
      MATCH_MODES.filter((m) => m === 'coop' || (mp.modes?.[m] !== false && mapsFor(project, plan, m).length > 0)),
    [project, plan, mp.modes],
  );
  const modesRef = useRef(modes);
  modesRef.current = modes;
  const mapsOf = (mode: MatchMode): Level[] => {
    const list = mapsFor(project, plan, mode);
    // Co-op: every map can be played together; those made for it first.
    if (mode !== 'coop') return list;
    return [...list, ...project.levels.filter((l) => !list.includes(l))];
  };
  const mapsOfRef = useRef(mapsOf);
  mapsOfRef.current = mapsOf;
  const [choice, setChoiceState] = useState<Choice>(() => {
    const mode = props.mode && modes.includes(props.mode) ? props.mode : 'coop';
    const maps = mapsOf(mode);
    const levelId = props.levelId && maps.some((l) => l.id === props.levelId) ? props.levelId : (maps[0]?.id ?? '');
    return { mode, levelId, difficulty: project.settings.difficulty.default, campaign: !props.levelId, bots: 0, skill: mp.bots.skill, rules: matchRulesOf(mp) };
  });
  const choiceRef = useRef(choice);
  choiceRef.current = choice;
  const setChoice = (c: Choice) => {
    choiceRef.current = c;
    setChoiceState(c);
  };
  const setMode = (mode: MatchMode) => {
    const maps = mapsOf(mode);
    const c = choiceRef.current;
    setChoice({ ...c, mode, levelId: maps.some((l) => l.id === c.levelId) ? c.levelId : (maps[0]?.id ?? '') });
  };
  const setModeRef = useRef(setMode);
  setModeRef.current = setMode;
  const [layout, setLayoutState] = useState<SplitLayout>(savedLayout);
  const setLayout = (l: SplitLayout) => {
    setLayoutState(l);
    try {
      localStorage.setItem(LAYOUT_KEY, l);
    } catch {
      // Private browsing: for this visit.
    }
  };
  const [p1Pad, setP1Pad] = useState(false);
  const [showButtons, setShowButtons] = useState(false);
  const [note, setNote] = useState('');

  // ---------------------------------------------------------------- playing
  const [playing, setPlaying] = useState<{ n: number } | null>(null);
  const lobby = useRef<SplitLobby | null>(null);
  /** Each player's start of the map now (player 0: the host's). */
  const [starts, setStarts] = useState<Record<number, StartInfo>>({});
  const [paused, setPaused] = useState(false);
  const [over, setOver] = useState<SplitOver | null>(null);
  const overRef = useRef<SplitOver | null>(null);

  // While split-screen is on: the players' controllers are theirs (no "Controller detected" box for them), and the
  // keyboard's keys go to player 1's screens only.
  useEffect(() => {
    setLocalSeats(seats);
  }, [seats]);
  useEffect(() => {
    setKeyboardOwner(playing ? 0 : null);
  }, [playing]);
  useEffect(
    () => () => {
      lobby.current?.close();
      lobby.current = null;
      setLocalSeats(null);
      setKeyboardOwner(null);
      for (let p = 0; p < MAX_LOCAL; p++) setSplitGame(p, null);
    },
    [],
  );
  // The shared pause menu and the end-of-match menu are the controllers' menus (padNav.ts): any controller works them.
  useEffect(() => {
    if (playing) setPadMenus(paused || !!over);
  }, [playing, paused, over]);

  const peopleCap = PLAYER_CAP[choice.mode];
  const canStart = seats.length >= 2 && !!choice.levelId;

  const start = async () => {
    if (!canStart || lobby.current) return;
    const c = choiceRef.current;
    saveIdentity({ name: seats[0].name, color: seats[0].color });
    const list = seatsRef.current.slice(0, peopleCap);
    const l = new SplitLobby(list);
    lobby.current = l;
    l.onStart = (player, info) => setStarts((s) => ({ ...s, [player]: info }));
    l.onChange = () => setNote('');
    if (!(await l.whenReady())) {
      setNote('A player could not join. Try again.');
      l.close();
      lobby.current = null;
      return;
    }
    l.setBots(Math.max(0, Math.min(c.bots, PLAYER_CAP[c.mode] - list.length)), c.skill);
    const info = l.start(target(c, c.levelId));
    setStarts({ 0: info });
    setOver(null);
    overRef.current = null;
    setPaused(false);
    setPlaying({ n: 1 });
  };

  const target = (c: Choice, levelId: string): GameTarget => ({ mode: c.mode, levelId, difficulty: c.difficulty, campaign: c.campaign, rules: c.rules });

  /** Play a map (again, or the next) together. */
  const go = (levelId: string) => {
    const l = lobby.current;
    if (!l) return;
    const info = l.start(target(choiceRef.current, levelId));
    setChoice({ ...choiceRef.current, levelId });
    setStarts({ 0: info });
    setOver(null);
    overRef.current = null;
    setPaused(false);
    setPlaying((p) => ({ n: (p?.n ?? 0) + 1 }));
  };

  const leave = () => {
    lobby.current?.close();
    lobby.current = null;
    setPlaying(null);
    props.onExit();
  };

  /** Back to the setup (the players stay). */
  const toSetup = () => {
    lobby.current?.close();
    lobby.current = null;
    for (let p = 0; p < MAX_LOCAL; p++) setSplitGame(p, null);
    setStarts({});
    setOver(null);
    setPaused(false);
    setPlaying(null);
  };

  const removePlayer = (player: number) => {
    if (player === 0) return;
    lobby.current?.leave(player);
    setSplitGame(player, null);
    setSeats((s) => s.filter((x) => x.player !== player));
    setStarts((st) => {
      const next = { ...st };
      delete next[player];
      return next;
    });
  };

  /** A controller not playing yet: in the setup it joins; in a game it joins the map being played. */
  const seatPad = (p: Gamepad): boolean => {
    const list = seatsRef.current;
    if (list.some((s) => samePad(p, s.pad))) return false;
    // Player 1 asked to use a controller too: this is it.
    if (p1Pad && !list[0].pad && !lobby.current) {
      setSeats((s) => s.map((x) => (x.player === 0 ? { ...x, pad: padRef(p) } : x)));
      setP1Pad(false);
      return true;
    }
    // A player whose controller was unplugged: this one is theirs now.
    const lost = list.find((s) => s.pad && !findPad(s.pad));
    if (lost) {
      setSeats((s) => s.map((x) => (x === lost ? { ...x, pad: padRef(p) } : x)));
      setNote(`${lost.name} has a controller again.`);
      return true;
    }
    const player = freePlayer(list);
    const cap = Math.min(MAX_LOCAL, lobby.current ? PLAYER_CAP[choiceRef.current.mode] : MAX_LOCAL);
    if (player < 0 || list.length >= cap) {
      setNote(list.length >= MAX_LOCAL ? 'Split-screen is full: 4 players at most.' : `${MODE_NAMES[choiceRef.current.mode]} takes ${cap} players at most.`);
      return false;
    }
    const seat: Seat = { player, name: `Player ${player + 1}`, color: freeColor(list, list[0].color + player), keyboard: false, pad: padRef(p) };
    setSeats((s) => [...s, seat].sort((a, b) => a.player - b.player));
    if (lobby.current) {
      lobby.current.join(seat);
      setNote(`${seat.name} joined (${padLabel(p.id)}).`);
    }
    return true;
  };
  const seatPadRef = useRef(seatPad);
  seatPadRef.current = seatPad;

  // The controllers on the setup screen: A joins, B leaves, the D-pad changes colour, Y the mode, X the map, Start starts.
  // In a game: Start on a controller that is not playing joins (each player's own controller is read by their game).
  useEffect(() => {
    const release = playing ? null : holdPadNav();
    const presses = new PadPresses();
    let frame = 0;
    const tick = () => {
      frame = requestAnimationFrame(tick);
      for (const r of presses.read(listPads())) {
        if (!r.pressed.size) continue;
        const list = seatsRef.current;
        const seat = list.find((s) => samePad(r.pad, s.pad));
        if (playing) {
          if (!seat && r.pressed.has(PAD_BUTTONS.start)) seatPadRef.current(r.pad);
          continue;
        }
        if (!seat) {
          if (r.pressed.has(PAD_BUTTONS.a)) seatPadRef.current(r.pad);
          continue;
        }
        if (r.pressed.has(PAD_BUTTONS.b) && seat.player !== 0) setSeats((s) => s.filter((x) => x !== seat));
        else if (r.pressed.has(PAD_BUTTONS.b) && seat.player === 0) setSeats((s) => s.map((x) => (x.player === 0 ? { ...x, pad: null } : x)));
        if (r.pressed.has(PAD_BUTTONS.left) || r.pressed.has(PAD_BUTTONS.right)) {
          const dir = r.pressed.has(PAD_BUTTONS.right) ? 1 : -1;
          setSeats((s) => s.map((x) => (x.player === seat.player ? { ...x, color: nextColor(s, x, dir) } : x)));
        }
        if (r.pressed.has(PAD_BUTTONS.y)) {
          const all = modesRef.current;
          const m = all[(all.indexOf(choiceRef.current.mode) + 1) % all.length];
          if (m) setModeRef.current(m);
        }
        if (r.pressed.has(PAD_BUTTONS.x)) {
          const maps = mapsOfRef.current(choiceRef.current.mode);
          const i = maps.findIndex((l) => l.id === choiceRef.current.levelId);
          const next = maps[(i + 1) % Math.max(1, maps.length)];
          if (next) setChoice({ ...choiceRef.current, levelId: next.id });
        }
        if (r.pressed.has(PAD_BUTTONS.start)) void startRef.current();
      }
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      release?.();
    };
    // Only when the game starts or ends: a new reading would take a button held now for a fresh press (or miss one).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [!!playing]);
  const startRef = useRef(start);
  startRef.current = start;

  // Building together handed the players over: straight in.
  const went = useRef(false);
  useEffect(() => {
    if (props.go && !went.current && seats.length >= 2) {
      went.current = true;
      void start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- the game
  if (playing) {
    const host = starts[0];
    const shown = seats.filter((s) => s.player === 0 || starts[s.player]);
    const rects = splitRects(shown.length, layout);
    const hudScale = hudScaleFor(shown.length, layout);
    const levelOf = (id: string): Level | null => {
      const map = project.levels.find((l) => l.id === id) ?? null;
      const ep = project.episodes.find((e) => e.levels.includes(id)) ?? null;
      const events = ep?.story?.events;
      return map && events?.length ? { ...map, story: { ...map.story, events: [...map.story.events, ...events] } } : map;
    };
    const next = host ? nextMap(project, plan, host) : null;
    return (
      <div className={`play-view split-view split-${shown.length}`} data-testid="split-view" data-players={shown.length}>
        {shown.map((seat, i) => {
          const info = starts[seat.player];
          const level = info ? levelOf(info.levelId) : null;
          const rect = rects[i];
          const style = { left: `${rect.left}%`, top: `${rect.top}%`, width: `${rect.width}%`, height: `${rect.height}%` } as CSSProperties;
          if (!info || !level || !host || info.round !== host.round)
            return (
              <div key={seat.player} className="split-pane" style={style} data-testid={`split-pane-${seat.player + 1}`}>
                <div className="play-center play-loading">
                  <span className="play-loading-note">{info && !level ? 'The map to play was not found.' : `${seat.name} is joining…`}</span>
                </div>
              </div>
            );
          const ep = project.episodes.find((e) => e.levels.includes(info.levelId)) ?? null;
          const guest = seat.player === 0 ? null : lobby.current?.guest(seat.player);
          const setup: MatchSetup = {
            mode: info.mode,
            role: seat.player === 0 ? 'host' : 'guest',
            online: true,
            localSlot: info.slot,
            roster: info.roster,
            settings: info.rules ? normalizeMultiplayer({ ...mp, ...info.rules }) : mp,
            ...(info.late ? { spawn: info.late } : {}),
          };
          const matchPlay: MatchPlay =
            seat.player === 0
              ? {
                  setup,
                  attach: (g) => lobby.current?.host.attach(g),
                  onAgain: !(info.mode === 'coop' && next) ? () => go(info.levelId) : null,
                  onNext: next ? () => go(next.id) : null,
                  nextName: next?.name ?? null,
                  goto:
                    info.mode === 'coop'
                      ? (to) => {
                          const l = gotoMap(project, plan, info.levelId, to);
                          return l ? { name: l.name, go: () => go(l.id) } : null;
                        }
                      : undefined,
                  waitNote: null,
                }
              : {
                  setup,
                  attach: (g) => guest?.attach(g),
                  detach: (g) => guest?.detach(g),
                  onAgain: null,
                  onNext: null,
                  nextName: null,
                  waitNote: null,
                };
          return (
            <div key={seat.player} className="split-pane" style={style} data-testid={`split-pane-${seat.player + 1}`}>
              <Session
                key={`${playing.n}-${info.round}`}
                bundle={bundle}
                level={level}
                story={scopedStory(project.story, ep?.id ?? null)}
                carry={null}
                keep={null}
                difficulty={info.difficulty}
                runKey={`split-${seat.player}-${playing.n}-${info.round}`}
                test={false}
                next={null}
                showStats={false}
                exitLabel={props.exitLabel}
                canChooseDifficulty={false}
                journal={[]}
                onRead={() => {}}
                onNext={() => {}}
                onFromStart={() => {}}
                onDifficulty={() => {}}
                onExit={leave}
                match={matchPlay}
                pane={{
                  player: seat.player,
                  keyboard: seat.keyboard,
                  pad: seat.pad,
                  paused,
                  onPause: (on) => setPaused(on),
                  hudScale,
                  label: `P${seat.player + 1} · ${seat.name}`,
                  color: PLAYER_COLORS[seat.color] ?? PLAYER_COLORS[0],
                  onGame: (g) => setSplitGame(seat.player, g),
                  onMatchOver: seat.player === 0 ? (o) => ((overRef.current = o), setOver(o)) : undefined,
                }}
              />
            </div>
          );
        })}
        {note && !paused && (
          <div className="split-note" data-testid="split-note" role="status">
            {note}
          </div>
        )}
        {paused && (
          <SplitPauseMenu
            seats={seats}
            full={seats.length >= Math.min(MAX_LOCAL, PLAYER_CAP[choice.mode])}
            exitLabel={props.exitLabel}
            onResume={() => setPaused(false)}
            onRemove={removePlayer}
            onSetup={toSetup}
            onExit={leave}
          />
        )}
        {over && !paused && <SplitOverMenu over={over} exitLabel={props.exitLabel} onSetup={toSetup} onExit={leave} />}
      </div>
    );
  }

  // ---------------------------------------------------------------- setup
  const maps = mapsOf(choice.mode);
  const people = seats.length;
  const botRoom = Math.max(0, PLAYER_CAP[choice.mode] - people);
  const enemiesHere = choice.mode === 'coop' || choice.mode === 'horde' || !!mp[choice.mode as 'deathmatch' | 'team']?.enemies;
  return (
    <div className="play-view shell title-screen split-screen" data-testid="split-setup">
      <div className="title-panel split-panel">
        <h1 className="title-name" data-testid="split-title">
          <Users size={26} /> Split-screen
        </h1>
        <p className="split-intro">
          Up to 4 players on this screen. Player 1 plays with the keyboard and mouse; everyone else with a controller. Press <b>A</b> on a controller
          to join.
        </p>
        <div className="split-seats" data-testid="split-seats">
          {Array.from({ length: MAX_LOCAL }, (_, i) => {
            const seat = seats.find((s) => s.player === i);
            if (!seat)
              return (
                <div key={i} className="split-seat empty" data-testid={`split-seat-${i + 1}`}>
                  <span className="split-seat-n">P{i + 1}</span>
                  <Gamepad2 size={22} />
                  <span>Press A on a controller to join</span>
                </div>
              );
            const lost = seat.pad && !findPad(seat.pad);
            return (
              <div
                key={i}
                className="split-seat"
                data-testid={`split-seat-${i + 1}`}
                style={{ '--seat': PLAYER_COLORS[seat.color] } as CSSProperties}
              >
                <span className="split-seat-n">P{i + 1}</span>
                <input
                  value={seat.name}
                  maxLength={16}
                  aria-label={`Player ${i + 1}'s name`}
                  data-testid={`split-name-${i + 1}`}
                  onChange={(e) => {
                    const name = e.target.value;
                    setSeats((s) => s.map((x) => (x.player === i ? { ...x, name } : x)));
                  }}
                />
                <span className="split-seat-input">
                  {seat.keyboard && (
                    <>
                      <Keyboard size={15} /> Keyboard &amp; mouse
                    </>
                  )}
                  {seat.keyboard && seat.pad && ' + '}
                  {seat.pad && (
                    <>
                      <Gamepad2 size={15} /> {lost ? 'Controller unplugged' : padLabel(seat.pad.id)}
                    </>
                  )}
                </span>
                <div className="split-colors" role="radiogroup" aria-label={`Player ${i + 1}'s colour`}>
                  {PLAYER_COLORS.map((c, ci) => {
                    const taken = seats.some((x) => x !== seat && x.color === ci);
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={seat.color === ci}
                        aria-label={PLAYER_COLOR_NAMES[ci]}
                        disabled={taken}
                        className={seat.color === ci ? 'on' : ''}
                        style={{ background: c }}
                        data-testid={`split-color-${i + 1}-${ci}`}
                        onClick={() => setSeats((s) => s.map((x) => (x.player === i ? { ...x, color: ci } : x)))}
                      />
                    );
                  })}
                </div>
                {i === 0 ? (
                  <label className="split-check">
                    <input
                      type="checkbox"
                      checked={!!seat.pad || p1Pad}
                      data-testid="split-p1-pad"
                      onChange={(e) => {
                        if (e.target.checked) setP1Pad(true);
                        else {
                          setP1Pad(false);
                          setSeats((s) => s.map((x) => (x.player === 0 ? { ...x, pad: null } : x)));
                        }
                      }}
                    />
                    {p1Pad && !seat.pad ? 'Press A on your controller' : 'Also use a controller'}
                  </label>
                ) : (
                  <button className="btn btn-small" data-testid={`split-remove-${i + 1}`} onClick={() => setSeats((s) => s.filter((x) => x !== seat))}>
                    <UserMinus size={14} /> Leave (B)
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="split-modes" role="radiogroup" aria-label="Game" data-testid="split-modes">
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={choice.mode === m}
              className={`btn${choice.mode === m ? ' btn-primary' : ''}`}
              data-testid={`split-mode-${m}`}
              onClick={() => setMode(m)}
            >
              {MODE_NAMES[m]}
            </button>
          ))}
        </div>
        <p className="split-hint">{MODE_HINTS[choice.mode]}</p>
        {people > PLAYER_CAP[choice.mode] && (
          <p className="mp-error" role="alert" data-testid="split-too-many">
            {MODE_NAMES[choice.mode]} takes {PLAYER_CAP[choice.mode]} players at most.
          </p>
        )}

        <div className="mp-field">
          <span className="shell-label">Map</span>
          <MapCards bundle={bundle} maps={maps} value={choice.levelId} testId="split-map" onPick={(levelId) => setChoice({ ...choice, levelId })} />
        </div>
        <div className="split-row">
          {enemiesHere && (
            <label className="mp-field">
              <span className="shell-label">Difficulty</span>
              <select
                value={choice.difficulty}
                data-testid="split-difficulty"
                onChange={(e) => setChoice({ ...choice, difficulty: e.target.value as Difficulty })}
              >
                {DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {project.settings.difficulty.levels[d].name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {choice.mode === 'coop' && (
            <label className="split-check">
              <input type="checkbox" checked={choice.campaign} data-testid="split-campaign" onChange={(e) => setChoice({ ...choice, campaign: e.target.checked })} />
              Go on to the next maps after this one
            </label>
          )}
          {botRoom > 0 && (
            <label className="mp-field">
              <span className="shell-label">Bots</span>
              <select
                value={Math.min(choice.bots, botRoom)}
                data-testid="split-bots"
                onChange={(e) => setChoice({ ...choice, bots: Number(e.target.value) })}
              >
                {Array.from({ length: botRoom + 1 }, (_, n) => (
                  <option key={n} value={n}>
                    {n === 0 ? 'None' : n}
                  </option>
                ))}
              </select>
            </label>
          )}
          {botRoom > 0 && choice.bots > 0 && (
            <label className="mp-field">
              <span className="shell-label">Bot skill</span>
              <select value={choice.skill} data-testid="split-skill" onChange={(e) => setChoice({ ...choice, skill: e.target.value as BotSkill })}>
                {BOT_SKILLS.map((s) => (
                  <option key={s} value={s}>
                    {BOT_SKILL_NAMES[s]}
                  </option>
                ))}
              </select>
            </label>
          )}
          {people === 2 && (
            <label className="mp-field">
              <span className="shell-label">Two players</span>
              <select value={layout} data-testid="split-layout" onChange={(e) => setLayout(e.target.value as SplitLayout)}>
                <option value="columns">Side by side</option>
                <option value="rows">One above the other</option>
              </select>
            </label>
          )}
        </div>

        <button className="link-btn" data-testid="split-buttons" aria-expanded={showButtons} onClick={() => setShowButtons((s) => !s)}>
          {showButtons ? 'Hide' : 'Show'} the controller buttons
        </button>
        {showButtons && (
          <div className="split-buttons">
            <h3>On this screen</h3>
            <PadControlList controls={PAD_JOIN_CONTROLS} testid="split-join-controls" />
            <h3>Playing</h3>
            <PadControlList controls={PAD_GAME_CONTROLS} testid="split-game-controls" />
          </div>
        )}
        {note && (
          <p className="split-note-inline" role="status" data-testid="split-note">
            {note}
          </p>
        )}
        <div className="split-actions">
          <button className="btn btn-primary" data-testid="split-start" disabled={!canStart || people > PLAYER_CAP[choice.mode]} onClick={() => void start()}>
            <Play size={16} /> {canStart ? 'Start (Start button)' : 'Start: at least one controller player needed'}
          </button>
          <button className="btn" data-testid="split-back" onClick={props.onExit}>
            <Undo2 size={15} /> {props.exitLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Everyone's pause menu: any controller works it (D-pad, A; B or Start goes back to the game). */
function SplitPauseMenu({
  seats,
  full,
  exitLabel,
  onResume,
  onRemove,
  onSetup,
  onExit,
}: {
  seats: readonly Seat[];
  full: boolean;
  exitLabel: string;
  onResume: () => void;
  onRemove: (player: number) => void;
  onSetup: () => void;
  onExit: () => void;
}) {
  const [buttons, setButtons] = useState(false);
  return (
    <div className="play-menu-wrap split-menu-wrap">
      <div className="play-menu split-menu" role="dialog" aria-label="Paused" data-testid="split-pause">
        <h2>Paused</h2>
        <ul className="split-players" data-testid="split-players">
          {seats.map((s) => (
            <li key={s.player} style={{ '--seat': PLAYER_COLORS[s.color] } as CSSProperties}>
              <span className="split-dot" />
              <span>
                P{s.player + 1} · {s.name}
              </span>
              {s.player > 0 && (
                <button className="btn btn-small" data-testid={`split-kick-${s.player + 1}`} onClick={() => onRemove(s.player)}>
                  <UserMinus size={13} /> Leave
                </button>
              )}
            </li>
          ))}
        </ul>
        <button className="btn btn-primary" data-testid="split-resume" autoFocus onClick={onResume}>
          <Play size={15} /> Resume
        </button>
        <p className="play-option-note">{full ? 'Every seat is taken.' : 'Another controller can join any time: press its Start button.'}</p>
        <button className="btn" data-testid="split-pause-buttons" onClick={() => setButtons((b) => !b)}>
          <Gamepad2 size={15} /> {buttons ? 'Hide' : 'Show'} the controller buttons
        </button>
        {buttons && (
          <>
            <PadControlList controls={PAD_GAME_CONTROLS} testid="split-pause-game-controls" />
            <PadControlList controls={PAD_PAUSE_CONTROLS} testid="split-pause-menu-controls" />
          </>
        )}
        <button className="btn" data-testid="split-to-setup" onClick={onSetup}>
          <RotateCcw size={15} /> Change the game or map
        </button>
        <button className="btn" data-testid="split-leave" onClick={onExit}>
          <LogOut size={15} /> {exitLabel}
        </button>
      </div>
    </div>
  );
}

/** The end of a map or match: what comes next (player 1's game decides, as the host does online). */
function SplitOverMenu({ over, exitLabel, onSetup, onExit }: { over: SplitOver; exitLabel: string; onSetup: () => void; onExit: () => void }) {
  // A moment before the buttons work, so a held fire button does not press one.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), 900);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="split-over-wrap">
      <div className="play-menu split-menu split-over" role="dialog" aria-label={over.title} data-testid="split-over">
        <h2>
          <Trophy size={22} /> {over.title}
        </h2>
        {over.result && <p className="play-done-map">{over.result}</p>}
        {over.next && (
          <button className="btn btn-primary" data-testid="split-next" disabled={!armed} autoFocus onClick={over.next}>
            <ArrowRight size={15} /> {over.nextName ? `Next map: ${over.nextName}` : 'Next map'}
          </button>
        )}
        {over.again && (
          <button className={`btn${over.next ? '' : ' btn-primary'}`} data-testid="split-again" disabled={!armed} autoFocus={!over.next} onClick={over.again}>
            <RotateCcw size={15} /> Play again
          </button>
        )}
        <button className="btn" data-testid="split-over-setup" onClick={onSetup}>
          <Users size={15} /> Change the game or map
        </button>
        <button className="btn" data-testid="split-over-leave" onClick={onExit}>
          <Undo2 size={15} /> {exitLabel}
        </button>
      </div>
    </div>
  );
}

