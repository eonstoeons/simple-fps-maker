/**
 * The Multiplayer menu (games with Advanced mode on): play against bots on
 * this computer, host an online game, or join one with a code.
 *
 * Online games need no server: the host makes an invite code for each
 * player, the player pastes it and gets a reply code, the host pastes that
 * (see src/net). Codes can go through any chat or e-mail.
 */
import { Bot, Check, Copy, Globe, Link2, LogOut, Play, Plus, Radio, Swords, Trash2, Undo2, UserPlus, Users, Wifi } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { gotoPos, levelAt, type GamePlan } from '../project/campaign';
import { scopedStory, type GotoTarget } from '../project/story';
import {
  BOT_NAMES,
  BOT_SKILLS,
  MATCH_MODES,
  MAX_PLAYERS,
  MODE_HINTS,
  MODE_NAMES,
  PLAYER_COLORS,
  TEAM_COLOR,
  TEAM_NAMES,
  mapModes,
  type BotSkill,
  type MatchMode,
} from '../project/multiplayer';
import { readPackage } from '../project/package';
import { DIFFICULTIES } from '../project/rules';
import type { Difficulty, Level, Project } from '../project/types';
import type { MatchSetup, RosterEntry } from '../runtime/match';
import { GuestLobby, HostLobby, cleanName, packageHash, type GameTarget, type StartInfo } from '../net/lobby';
import { answerInvite, makeInvite, type Invite, type Joining } from '../net/peer';
import { bundleFromFiles, type GameBundle } from './bundle';
import { Session, type MatchPlay } from './Session';

const NAME_KEY = 'sfm.play.name';
const SKILL_NAMES: Record<BotSkill, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

function savedName(): string {
  try {
    return localStorage.getItem(NAME_KEY) || 'Player';
  } catch {
    return 'Player';
  }
}

function saveName(name: string): void {
  try {
    localStorage.setItem(NAME_KEY, cleanName(name));
  } catch {
    /* storage blocked */
  }
}

/** Maps that can be played in a mode, in play order. */
function mapsFor(project: Project, plan: GamePlan | null, mode: MatchMode): Level[] {
  const order = plan ? plan.episodes.flatMap((e) => e.levels) : [];
  const levels = [...project.levels].sort((a, b) => {
    const ia = order.indexOf(a.id);
    const ib = order.indexOf(b.id);
    return (ia < 0 ? 1e6 : ia) - (ib < 0 ? 1e6 : ib);
  });
  return levels.filter((l) => mapModes(l)[mode]);
}

/** Co-op: the map a story "go to" action on `levelId` leads to (in the game's plan), if it is one co-op can play. */
function gotoMap(project: Project, plan: GamePlan | null, levelId: string, to: GotoTarget): Level | null {
  if (!plan) return null;
  const e = plan.episodes.findIndex((x) => x.levels.includes(levelId));
  const dest = gotoPos(project, plan, { episode: Math.max(0, e), level: Math.max(0, plan.episodes[e]?.levels.indexOf(levelId) ?? 0) }, to);
  const level = project.levels.find((l) => l.id === (dest ? levelAt(plan, dest) : null));
  return level && mapModes(level).coop ? level : null;
}

/** The map after this one in the mode's order (co-op campaign, or the next arena), or null at the end. */
function nextMap(project: Project, plan: GamePlan | null, t: GameTarget): Level | null {
  const list = mapsFor(project, plan, t.mode);
  const i = list.findIndex((l) => l.id === t.levelId);
  if (t.mode === 'coop') return t.campaign && i >= 0 ? (list[i + 1] ?? null) : null;
  return list.length > 1 ? list[(i + 1) % list.length] : null;
}

function Copyable({ text, testid }: { text: string; testid: string }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const copy = () => {
    ref.current?.select();
    void navigator.clipboard
      ?.writeText(text)
      .then(() => setCopied(true))
      .catch(() => setCopied(false));
  };
  return (
    <div className="mp-code">
      <textarea ref={ref} readOnly value={text} rows={3} data-testid={testid} onFocus={(e) => e.target.select()} />
      <button className="btn" data-testid={`${testid}-copy`} onClick={copy}>
        {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

function InternetSwitch({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label
      className="play-option mp-internet"
      data-tip="Over the internet, each computer asks a free public address server (STUN) how it looks from outside. No game data goes through it."
    >
      {on ? <Globe size={15} /> : <Wifi size={15} />}
      <span>{on ? 'Over the internet' : 'Same network only'}</span>
      <input type="checkbox" checked={on} data-testid="mp-internet" onChange={(e) => onChange(e.target.checked)} />
      <span className="play-switch" aria-hidden />
    </label>
  );
}

interface Choice extends GameTarget {
  bots: number;
  skill: BotSkill;
}

/** Mode, map, difficulty (and bots, offline). */
function SetupForm({
  project,
  plan,
  value,
  onChange,
  showBots,
  locked,
}: {
  project: Project;
  plan: GamePlan | null;
  value: Choice;
  onChange: (c: Choice) => void;
  showBots: boolean;
  locked?: boolean;
}) {
  const maps = mapsFor(project, plan, value.mode);
  const levels = project.settings.difficulty.levels;
  const setMode = (mode: MatchMode) => {
    const list = mapsFor(project, plan, mode);
    onChange({ ...value, mode, levelId: list.some((l) => l.id === value.levelId) ? value.levelId : (list[0]?.id ?? '') });
  };
  return (
    <div className="mp-setup">
      <span className="shell-label">Mode</span>
      <div className="mp-modes">
        {MATCH_MODES.map((m) => (
          <button
            key={m}
            className={`mp-mode${value.mode === m ? ' on' : ''}`}
            aria-pressed={value.mode === m}
            data-testid={`mp-mode-${m}`}
            disabled={locked || !mapsFor(project, plan, m).length}
            onClick={() => setMode(m)}
          >
            <strong>{MODE_NAMES[m]}</strong>
            <small>{MODE_HINTS[m]}</small>
          </button>
        ))}
      </div>
      {value.mode === 'coop' && (
        <div className="play-presets mp-campaign">
          <button
            className={`play-preset${value.campaign ? ' on' : ''}`}
            data-testid="mp-campaign"
            disabled={locked}
            onClick={() => onChange({ ...value, campaign: true })}
          >
            Campaign: every map in order
          </button>
          <button
            className={`play-preset${value.campaign ? '' : ' on'}`}
            data-testid="mp-mission"
            disabled={locked}
            onClick={() => onChange({ ...value, campaign: false })}
          >
            One mission
          </button>
        </div>
      )}
      <label className="mp-field">
        <span className="shell-label">{value.mode === 'coop' && value.campaign ? 'Start at' : 'Map'}</span>
        <select value={value.levelId} disabled={locked} data-testid="mp-map" onChange={(e) => onChange({ ...value, levelId: e.target.value })}>
          {maps.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      {(value.mode === 'coop' || value.mode === 'horde' || project.settings.multiplayer[value.mode as 'deathmatch' | 'team']?.enemies) && (
        <label className="mp-field">
          <span className="shell-label">Difficulty</span>
          <select
            value={value.difficulty}
            disabled={locked}
            data-testid="mp-difficulty"
            onChange={(e) => onChange({ ...value, difficulty: e.target.value as Difficulty })}
          >
            {DIFFICULTIES.map((d) => (
              <option key={d} value={d}>
                {levels[d].name}
              </option>
            ))}
          </select>
        </label>
      )}
      {showBots && (
        <div className="mp-bots">
          <label className="mp-field">
            <span className="shell-label">
              <Bot size={13} /> Bots
            </span>
            <input
              type="range"
              min={0}
              max={MAX_PLAYERS - 1}
              value={value.bots}
              data-testid="mp-bots"
              onChange={(e) => onChange({ ...value, bots: Number(e.target.value) })}
            />
            <b data-testid="mp-bots-count">{value.bots}</b>
          </label>
          <div className="play-presets">
            {BOT_SKILLS.map((s) => (
              <button
                key={s}
                className={`play-preset${value.skill === s ? ' on' : ''}`}
                data-testid={`mp-skill-${s}`}
                onClick={() => onChange({ ...value, skill: s })}
              >
                {SKILL_NAMES[s]}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function Roster({
  roster,
  mode,
  me,
  waiting,
  progress,
  onTeam,
  onRemove,
}: {
  roster: RosterEntry[];
  mode: MatchMode | null;
  me: number;
  waiting: number[];
  progress?: (slot: number) => number;
  onTeam?: (slot: number, team: number) => void;
  onRemove?: (slot: number) => void;
}) {
  return (
    <ul className="mp-roster" data-testid="mp-roster">
      {roster.map((r) => {
        const color = PLAYER_COLORS[mode === 'team' && r.team >= 0 ? TEAM_COLOR[r.team] : r.color];
        const wait = waiting.includes(r.slot);
        return (
          <li key={r.slot} className={r.slot === me ? 'me' : ''} data-testid={`mp-player-${r.slot}`}>
            <span className="score-dot" style={{ background: color }} />
            <span className="mp-name">{r.name}</span>
            {r.slot === 0 && <span className="score-tag">host</span>}
            {r.bot && <span className="score-tag">bot{r.skill ? ` · ${SKILL_NAMES[r.skill]}` : ''}</span>}
            {wait && <span className="score-tag wait">getting the game {progress ? `${Math.round(progress(r.slot) * 100)}%` : '…'}</span>}
            {mode === 'team' &&
              (onTeam ? (
                <button className="btn btn-small" data-testid={`mp-team-${r.slot}`} onClick={() => onTeam(r.slot, r.team === 0 ? 1 : 0)}>
                  {TEAM_NAMES[r.team === 1 ? 1 : 0]}
                </button>
              ) : (
                <span className="score-tag">{TEAM_NAMES[r.team === 1 ? 1 : 0]}</span>
              ))}
            {onRemove && r.slot !== 0 && (
              <button className="btn btn-small btn-icon" aria-label={`Remove ${r.name}`} data-testid={`mp-remove-${r.slot}`} onClick={() => onRemove(r.slot)}>
                <Trash2 size={13} />
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

type Screen =
  | { kind: 'menu' }
  | { kind: 'bots' }
  | { kind: 'host' }
  | { kind: 'join' }
  | { kind: 'guest' }
  | { kind: 'play'; info: StartInfo; online: 'host' | 'guest' | null; n: number };

export function MultiplayerShell({
  bundle,
  plan,
  getPackage,
  onExit,
}: {
  bundle: GameBundle;
  plan: GamePlan | null;
  /** This copy of the game as a package (to send to players who have another version). */
  getPackage?: () => Promise<Uint8Array>;
  onExit: () => void;
}) {
  const project = bundle.project;
  const mp = project.settings.multiplayer;
  const [screen, setScreen] = useState<Screen>({ kind: 'menu' });
  const [name, setName] = useState(savedName);
  const [internet, setInternet] = useState(mp.internet);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const firstMode = MATCH_MODES.find((m) => mapsFor(project, plan, m).length) ?? 'deathmatch';
  const [choice, setChoice] = useState<Choice>(() => ({
    mode: firstMode,
    levelId: mapsFor(project, plan, firstMode)[0]?.id ?? '',
    difficulty: project.settings.difficulty.default,
    campaign: true,
    bots: mp.bots.count,
    skill: mp.bots.skill,
  }));
  const host = useRef<HostLobby | null>(null);
  const guest = useRef<GuestLobby | null>(null);
  const [guestBundle, setGuestBundle] = useState<GameBundle | null>(null);
  const [invite, showInvite] = useState<Invite | null>(null);
  const [reply, setReply] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [joining, showJoining] = useState<Joining | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const note = (text: string) => setNotes((n) => [...n.slice(-4), text]);
  // The invite and the join waiting now, also kept in refs: closing the menu must close the latest ones, not the first render's.
  const inviteRef = useRef<Invite | null>(null);
  const joiningRef = useRef<Joining | null>(null);
  const setInvite = (i: Invite | null) => {
    inviteRef.current = i;
    showInvite(i);
  };
  const setJoining = (j: Joining | null) => {
    joiningRef.current = j;
    showJoining(j);
  };
  const mounted = useRef(true);

  // Close connections when leaving the menu.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      host.current?.close();
      guest.current?.leave();
      inviteRef.current?.cancel();
      joiningRef.current?.cancel();
    };
  }, []);

  const myHash = useRef<Promise<string> | null>(null);
  const ownHash = () => (myHash.current ??= getPackage ? getPackage().then(packageHash) : Promise.resolve(''));

  const active = guestBundle ?? bundle;
  const levelOf = (id: string) => active.project.levels.find((l) => l.id === id) ?? null;

  const leaveAll = () => {
    host.current?.close();
    host.current = null;
    guest.current?.leave();
    guest.current = null;
    inviteRef.current?.cancel();
    setInvite(null);
    joiningRef.current?.cancel();
    setJoining(null);
    setGuestBundle(null);
    setNotes([]);
    setError('');
    setScreen({ kind: 'menu' });
  };

  // ---------------------------------------------------------------- playing

  if (screen.kind === 'play') {
    const info = screen.info;
    // The episode the map is in (the first with it: every computer works it out the same way from the game it plays), as
    // in a game alone: its story items only for it with the shared ones, and its own events on the map.
    const ep = active.project.episodes.find((e) => e.levels.includes(info.levelId)) ?? null;
    const story = scopedStory(active.project.story, ep?.id ?? null);
    const map = levelOf(info.levelId);
    const epEvents = ep?.story?.events;
    const level = map && epEvents?.length ? { ...map, story: { ...map.story, events: [...map.story.events, ...epEvents] } } : map;
    const setup: MatchSetup = {
      mode: info.mode,
      role: screen.online === 'guest' ? 'guest' : 'host',
      online: screen.online !== null,
      localSlot: info.slot,
      roster: info.roster,
      settings: active.project.settings.multiplayer,
    };
    const next = nextMap(active.project, screen.online === 'guest' ? null : plan, info);
    const decide = screen.online !== 'guest';
    const go = (levelId: string) => {
      const t: GameTarget = { mode: info.mode, levelId, difficulty: info.difficulty, campaign: info.campaign };
      if (screen.online === 'host' && host.current) setScreen({ kind: 'play', info: host.current.start(t), online: 'host', n: screen.n + 1 });
      else setScreen({ kind: 'play', info: { ...info, ...t, round: info.round + 1 }, online: null, n: screen.n + 1 });
    };
    const matchPlay: MatchPlay = {
      setup,
      attach: screen.online === 'host' ? (g) => host.current?.attach(g) : screen.online === 'guest' ? (g) => guest.current?.attach(g) : undefined,
      detach: screen.online === 'guest' ? (g) => guest.current?.detach(g) : undefined,
      onAgain: decide && !(info.mode === 'coop' && next) ? () => go(info.levelId) : null,
      onNext: decide && next ? () => go(next.id) : null,
      nextName: next?.name ?? null,
      // The host's story sent everyone elsewhere ("Go to…"): every player goes to that map together.
      goto:
        decide && info.mode === 'coop'
          ? (to) => {
              const l = gotoMap(active.project, plan, info.levelId, to);
              return l ? { name: l.name, go: () => go(l.id) } : null;
            }
          : undefined,
      waitNote: decide ? null : `Waiting for ${guest.current?.hostName ?? 'the host'} to choose what is next…`,
    };
    if (!level)
      return (
        <div className="play-view shell">
          <div className="play-center play-error">
            <p>The map to play was not found in this copy of the game.</p>
            <button className="btn" onClick={leaveAll}>
              Back
            </button>
          </div>
        </div>
      );
    const exitLabel = screen.online === 'host' ? 'Back to the lobby' : screen.online === 'guest' ? 'Leave the game' : 'Back to the menu';
    return (
      <Session
        key={`${screen.n}-${info.round}`}
        bundle={active}
        level={level}
        story={story}
        carry={null}
        keep={null}
        difficulty={info.difficulty}
        runKey={`mp-${screen.n}-${info.round}`}
        test={false}
        next={null}
        showStats={false}
        exitLabel={exitLabel}
        canChooseDifficulty={false}
        journal={[]}
        onRead={() => {}}
        onNext={() => {}}
        onFromStart={() => {}}
        onDifficulty={() => {}}
        onExit={() => {
          if (screen.online === 'host' && host.current) {
            host.current.back();
            setScreen({ kind: 'host' });
          } else if (screen.online === 'guest') leaveAll();
          else setScreen({ kind: 'bots' });
        }}
        match={matchPlay}
      />
    );
  }

  // ---------------------------------------------------------------- menus

  const startBots = () => {
    saveName(name);
    const roster: RosterEntry[] = [{ slot: 0, name: cleanName(name), color: 0, team: 0, bot: false }];
    for (let i = 1; i <= choice.bots; i++)
      roster.push({ slot: i, name: BOT_NAMES[(i - 1) % BOT_NAMES.length], color: i % PLAYER_COLORS.length, team: i % 2, bot: true, skill: choice.skill });
    const info: StartInfo = { ...choice, roster, slot: 0, seed: Math.floor(Math.random() * 2 ** 31), round: 1 };
    setScreen({ kind: 'play', info, online: null, n: 1 });
  };

  const startHosting = async () => {
    if (!getPackage) return;
    saveName(name);
    setBusy(true);
    setError('');
    try {
      const pkg = await getPackage();
      const lobby = new HostLobby(name, pkg, await packageHash(pkg));
      lobby.onChange = refresh;
      lobby.onNote = note;
      lobby.setTarget(choice);
      host.current = lobby;
      setScreen({ kind: 'host' });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const newInvite = async () => {
    setBusy(true);
    setError('');
    try {
      setReply('');
      const made = await makeInvite(internet);
      // The menu was closed meanwhile: nobody will use it.
      if (!mounted.current) return made.cancel();
      setInvite(made);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const connectReply = async () => {
    if (!invite || !host.current) return;
    setBusy(true);
    setError('');
    try {
      const pipe = await invite.accept(reply);
      if (inviteRef.current !== invite) return pipe.close();
      host.current?.addGuest(pipe);
      setInvite(null);
      setReply('');
    } catch (e) {
      // Cancelled meanwhile: nothing to say.
      if (inviteRef.current !== invite) return;
      // A connection that failed used the invite up: show the buttons to make a new one.
      if (invite.spent) {
        invite.cancel();
        setInvite(null);
        setReply('');
        setError(`${(e as Error).message} Make a new invite to try again.`);
      } else setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const makeReply = async () => {
    saveName(name);
    setBusy(true);
    setError('');
    let j: Joining;
    try {
      j = await answerInvite(inviteCode, internet);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
      return;
    }
    if (!mounted.current) return j.cancel();
    setJoining(j);
    // The reply code is on screen: nothing is busy while the host pastes it (Cancel and the other buttons work).
    setBusy(false);
    try {
      const hash = await ownHash();
      const pipe = await j.ready;
      // Cancelled, or the menu was left, meanwhile.
      if (joiningRef.current !== j) return pipe.close();
      const lobby = new GuestLobby(pipe, name, hash, async (pkg) => {
        const { project: p, files } = await readPackage(pkg);
        setGuestBundle(await bundleFromFiles(p, files));
      });
      lobby.onChange = () => {
        if (lobby.state === 'closed') {
          setError(lobby.closedWhy);
          guest.current = null;
          setGuestBundle(null);
          setScreen((s) => (s.kind === 'menu' ? s : { kind: 'join' }));
        }
        refresh();
      };
      lobby.onStart = (info) => setScreen((s) => ({ kind: 'play', info, online: 'guest', n: (s.kind === 'play' ? s.n : 0) + 1 }));
      lobby.onBack = () => setScreen({ kind: 'guest' });
      guest.current = lobby;
      setJoining(null);
      setScreen({ kind: 'guest' });
    } catch (e) {
      // Cancelled (Cancel, Back or leaving the menu): nothing to say.
      if (joiningRef.current !== j) return;
      setError((e as Error).message);
      setJoining(null);
    }
  };

  const hl = host.current;
  const gl = guest.current;
  const targetName = (t: GameTarget | null) => {
    if (!t) return 'The host is choosing.';
    const l = levelOf(t.levelId);
    return `${MODE_NAMES[t.mode]}${t.mode === 'coop' ? (t.campaign ? ' (campaign)' : ' (one mission)') : ''} on ${l?.name ?? 'a map'}`;
  };

  return (
    <div className="play-view shell title-screen mp-screen" data-testid="mp-screen">
      <div className="title-panel mp-panel">
        <h1 className="title-name">
          <Swords size={26} /> Multiplayer
        </h1>
        {error && (
          <p className="mp-error" role="alert" data-testid="mp-error">
            {error}
          </p>
        )}

        {screen.kind === 'menu' && (
          <>
            <label className="mp-field">
              <span className="shell-label">Your name</span>
              <input value={name} maxLength={16} data-testid="mp-name" onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="mp-choices">
              <button className="mp-choice" data-testid="mp-bots-menu" onClick={() => setScreen({ kind: 'bots' })}>
                <Bot size={22} />
                <strong>Play with bots</strong>
                <small>On this computer, against (or with) computer players.</small>
              </button>
              <button className="mp-choice" data-testid="mp-host-menu" disabled={!getPackage || busy} onClick={() => void startHosting()}>
                <Radio size={22} />
                <strong>Host an online game</strong>
                <small>Up to 8 players. You invite each one with a code.</small>
              </button>
              <button className="mp-choice" data-testid="mp-join-menu" onClick={() => setScreen({ kind: 'join' })}>
                <Link2 size={22} />
                <strong>Join a game</strong>
                <small>Paste the invite code the host sent you.</small>
              </button>
            </div>
            <button className="btn" data-testid="mp-back" onClick={onExit}>
              <Undo2 size={15} /> Back
            </button>
          </>
        )}

        {screen.kind === 'bots' && (
          <>
            <SetupForm project={project} plan={plan} value={choice} onChange={setChoice} showBots />
            <div className="title-actions">
              <button className="btn btn-primary" data-testid="mp-start-bots" disabled={!choice.levelId} onClick={startBots}>
                <Play size={15} /> Start
              </button>
              <button className="btn" data-testid="mp-back" onClick={() => setScreen({ kind: 'menu' })}>
                <Undo2 size={15} /> Back
              </button>
            </div>
          </>
        )}

        {screen.kind === 'host' && hl && (
          <div className="mp-lobby">
            <div className="mp-col">
              <SetupForm
                project={project}
                plan={plan}
                value={choice}
                onChange={(c) => {
                  setChoice(c);
                  hl.setTarget(c);
                }}
                showBots={false}
              />
              {notes.length > 0 && (
                <ul className="mp-notes" data-testid="mp-notes">
                  {notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="mp-col">
              <span className="shell-label">
                <Users size={13} /> Players {hl.roster.length} / {MAX_PLAYERS}
              </span>
              <Roster
                roster={hl.roster}
                mode={choice.mode}
                me={0}
                waiting={[...hl.guests.values()].filter((g) => g.state !== 'ready').map((g) => g.slot)}
                progress={(slot) => hl.guests.get(slot)?.progress ?? 0}
                onTeam={(slot, team) => hl.setTeam(slot, team)}
                onRemove={(slot) => hl.remove(slot)}
              />
              {!invite && (
                <div className="title-actions">
                  <button className="btn" data-testid="mp-invite" disabled={hl.full || busy} onClick={() => void newInvite()}>
                    <UserPlus size={15} /> Invite a player
                  </button>
                  <button className="btn" data-testid="mp-add-bot" disabled={hl.full} onClick={() => hl.addBot(choice.skill)}>
                    <Plus size={15} /> Add a bot
                  </button>
                </div>
              )}
              {!invite && <InternetSwitch on={internet} onChange={setInternet} />}
              {invite && (
                <div className="mp-invite" data-testid="mp-invite-panel">
                  <p>
                    <b>1.</b> Send this invite code to the player (any chat or e-mail):
                  </p>
                  <Copyable text={invite.code} testid="mp-invite-code" />
                  <p>
                    <b>2.</b> Paste the reply code they send back:
                  </p>
                  <textarea rows={3} value={reply} placeholder="SFM1-R-…" data-testid="mp-reply-input" onChange={(e) => setReply(e.target.value)} />
                  <div className="title-actions">
                    <button className="btn btn-primary" data-testid="mp-connect" disabled={!reply.trim() || busy} onClick={() => void connectReply()}>
                      <Link2 size={15} /> {busy ? 'Connecting…' : 'Connect'}
                    </button>
                    <button
                      className="btn"
                      onClick={() => {
                        invite.cancel();
                        setInvite(null);
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <div className="title-actions">
                <button
                  className="btn btn-primary"
                  data-testid="mp-start-online"
                  disabled={!choice.levelId || !hl.allReady || !!invite}
                  onClick={() => setScreen({ kind: 'play', info: hl.start(choice), online: 'host', n: 1 })}
                >
                  <Play size={15} /> Start{hl.roster.length > 1 ? ` with ${hl.roster.length} players` : ''}
                </button>
                <button className="btn" data-testid="mp-close" onClick={leaveAll}>
                  <LogOut size={15} /> Close the game
                </button>
              </div>
              {!hl.allReady && <p className="play-option-note">Waiting for everyone to get the game…</p>}
            </div>
          </div>
        )}

        {screen.kind === 'join' && (
          <div className="mp-join">
            {!joining && (
              <>
                <label className="mp-field">
                  <span className="shell-label">Your name</span>
                  <input value={name} maxLength={16} data-testid="mp-name" onChange={(e) => setName(e.target.value)} />
                </label>
                <p>
                  <b>1.</b> Paste the invite code from the host:
                </p>
                <textarea rows={3} value={inviteCode} placeholder="SFM1-I-…" data-testid="mp-invite-input" onChange={(e) => setInviteCode(e.target.value)} />
                <InternetSwitch on={internet} onChange={setInternet} />
                <div className="title-actions">
                  <button className="btn btn-primary" data-testid="mp-make-reply" disabled={!inviteCode.trim() || busy} onClick={() => void makeReply()}>
                    <Link2 size={15} /> {busy ? 'Working…' : 'Make my reply code'}
                  </button>
                  <button className="btn" data-testid="mp-back" onClick={leaveAll}>
                    <Undo2 size={15} /> Back
                  </button>
                </div>
              </>
            )}
            {joining && (
              <>
                <p>
                  <b>2.</b> Send this reply code back to the host:
                </p>
                <Copyable text={joining.reply} testid="mp-reply-code" />
                <p className="play-option-note" data-testid="mp-waiting-host">
                  Waiting for the host to paste it… (keep this page open)
                </p>
                <button className="btn" onClick={leaveAll}>
                  Cancel
                </button>
              </>
            )}
          </div>
        )}

        {screen.kind === 'guest' && gl && (
          <div className="mp-join" data-testid="mp-guest-lobby">
            <p className="mp-target" data-testid="mp-guest-target">
              {targetName(gl.target)}
            </p>
            {gl.state === 'download' && <p data-testid="mp-download">Getting the host's copy of the game… {Math.round(gl.progress * 100)}%</p>}
            {gl.state === 'loading' && <p>Opening the host's copy of the game…</p>}
            {gl.state === 'ready' && (
              <p className="play-option-note" data-testid="mp-guest-ready">
                {guestBundle ? "You have the host's version of the game. " : ''}Waiting for {gl.hostName} to start…
              </p>
            )}
            <Roster roster={gl.roster} mode={gl.target?.mode ?? null} me={gl.slot} waiting={gl.waiting} />
            <button className="btn" data-testid="mp-leave" onClick={leaveAll}>
              <LogOut size={15} /> Leave
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

/** For the title screen: is there a Multiplayer menu in this game? */
export const hasMultiplayer = (project: Project): boolean => project.settings.multiplayer.enabled && project.levels.length > 0;
