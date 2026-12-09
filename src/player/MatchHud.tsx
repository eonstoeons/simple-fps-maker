/**
 * What a multiplayer game shows on top of the view: the clock or wave, the
 * scores, who killed whom, coming back after dying, and the end of the match.
 */
import { ArrowRight, RotateCcw, Skull, Swords, Timer, Trophy, Undo2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { GOAL_NAMES, MODE_NAMES, PLAYER_COLORS, TEAM_COLOR, TEAM_NAMES } from '../project/multiplayer';
import { killsText, type MatchStatus, type ScoreLine } from '../runtime/match';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const colorOf = (l: ScoreLine, st: MatchStatus) => PLAYER_COLORS[st.mode === 'team' && l.team >= 0 ? TEAM_COLOR[l.team] : l.color] ?? PLAYER_COLORS[0];

/** Top of the screen: the mode and how it is going. */
export function MatchStrip({ st, slot }: { st: MatchStatus; slot: number }) {
  const me = st.scores.find((l) => l.slot === slot);
  const versus = st.mode === 'deathmatch' || st.mode === 'team';
  const ranked = [...st.scores].filter((l) => !l.left).sort((a, b) => b.frags - a.frags);
  const place = me ? ranked.findIndex((l) => l.slot === slot) + 1 : 0;
  return (
    <div className="match-strip" data-testid="match-strip">
      <span className="match-mode">
        <Swords size={13} /> {st.goal && st.goal !== 'kills' ? GOAL_NAMES[st.goal] : MODE_NAMES[st.mode]}
      </span>
      {st.timeLeft !== null && (
        <span className="match-clock" data-testid="match-clock">
          <Timer size={13} /> {clock(st.timeLeft)}
        </span>
      )}
      {/* QPL-4: time ran out on a tie: say so while it lasts (the clock is gone). */}
      {st.sudden && st.phase !== 'over' && (
        <span className="match-clock" data-testid="match-clock">
          <Timer size={13} /> Sudden death: the next {st.goal === 'flag' ? 'capture' : st.goal && st.goal !== 'kills' ? 'point' : 'kill'} wins
        </span>
      )}
      {st.mode === 'team' && (
        <span className="match-teams" data-testid="match-teams">
          <b style={{ color: PLAYER_COLORS[TEAM_COLOR[0]] }}>
            {TEAM_NAMES[0]} {st.teamScores[0]}
          </b>
          <b style={{ color: PLAYER_COLORS[TEAM_COLOR[1]] }}>
            {TEAM_NAMES[1]} {st.teamScores[1]}
          </b>
        </span>
      )}
      {versus && me && (
        <span className="match-me" data-testid="match-frags">
          {killsText(me.frags)} · {place}
          {place === 1 ? 'st' : place === 2 ? 'nd' : place === 3 ? 'rd' : 'th'} of {ranked.length}
        </span>
      )}
      {st.mode === 'horde' && (
        <span className="match-wave" data-testid="match-wave">
          {st.phase === 'break' ? (
            <>
              {st.wave ? `Wave ${st.wave} beaten · ` : ''}next wave in {st.breakLeft}
            </>
          ) : (
            <>
              <Skull size={13} /> Wave {st.wave}
              {st.waves ? ` of ${st.waves}` : ''} · {st.enemiesLeft} left
            </>
          )}
        </span>
      )}
      {/* MPH: what this wave is about (the horde director), in plain words. */}
      {st.mode === 'horde' && st.phase === 'playing' && st.waveName && (
        <span className="match-me" data-testid="match-wave-kind">
          {st.waveName}
        </span>
      )}
      {/* QPL-3: the team's shared lives left (horde with Team lives set). */}
      {st.mode === 'horde' && st.livesLeft != null && (
        <span className="match-me" data-testid="match-lives">
          {st.livesLeft} team {st.livesLeft === 1 ? 'life' : 'lives'} left
        </span>
      )}
      {st.mode === 'coop' && me && <span className="match-me">{killsText(me.kills)}</span>}
    </div>
  );
}

/**
 * MPH: team objectives under the strip: who holds the hill or each point, where each flag is, and which way and how
 * far the one to go for is from you (`at`: where you are and which way you face).
 */
export function ObjectiveNote({ st, slot, at }: { st: MatchStatus; slot: number; at: { x: number; y: number; yaw: number } | null }) {
  const o = st.objectives;
  if (!o || st.phase === 'over') return null;
  const me = st.scores.find((l) => l.slot === slot);
  const team = me?.team === 0 || me?.team === 1 ? me.team : -1;
  const color = (t: number) => (t === 0 || t === 1 ? PLAYER_COLORS[TEAM_COLOR[t]] : undefined);
  const way = (x: number, y: number) => {
    if (!at) return '';
    const d = Math.hypot(x - at.x, y - at.y);
    if (d < 1.5) return ' · here';
    // Turn from where you face: ahead, left, right or behind.
    const turn = Math.atan2(y - at.y, x - at.x) - at.yaw;
    const a = Math.atan2(Math.sin(turn), Math.cos(turn));
    const dir = Math.abs(a) < Math.PI / 6 ? 'ahead' : Math.abs(a) > (Math.PI * 5) / 6 ? 'behind' : a > 0 ? 'to the right' : 'to the left';
    return ` · ${Math.round(d)} m ${dir}`;
  };
  const items: { key: string; text: string; color?: string }[] = [];
  for (const z of o.zones) {
    const who = z.contested ? 'contested' : z.owner === -1 ? 'nobody holds it' : `${TEAM_NAMES[z.owner]} ${o.goal === 'hill' ? 'holds it' : 'has it'}`;
    items.push({ key: z.id, text: `${z.name}: ${who}${way(z.x, z.y)}`, color: z.contested ? undefined : color(z.owner) });
  }
  for (const f of o.flags) {
    const carrier = f.state === 'carried' ? st.scores.find((l) => l.slot === f.carrier) : null;
    const where = f.state === 'home' ? 'at base' : f.state === 'dropped' ? 'dropped' : carrier?.slot === slot ? 'you have it, take it home' : `carried by ${carrier?.name ?? 'someone'}`;
    const mine = f.team === team;
    // Carrying it: the way is to your own base (PT2-7), not to the flag in your hands.
    const base = carrier?.slot === slot ? o.flags.find((g) => g.team === team) : null;
    const to = base ? way(base.homeX, base.homeY) : way(f.x, f.y);
    items.push({ key: `flag${f.team}`, text: `${mine ? 'Your' : TEAM_NAMES[f.team]} flag: ${where}${to}`, color: color(f.team) });
  }
  if (!items.length) return null;
  return (
    <div className="match-objectives" data-testid="match-objectives" style={{ position: 'absolute', top: 64, left: '50%', transform: 'translateX(-50%)', textAlign: 'center', fontSize: 13, textShadow: '0 1px 2px #000', pointerEvents: 'none' }}>
      {items.map((i) => (
        <div key={i.key} data-testid={`match-objective-${i.key}`} style={i.color ? { color: i.color } : undefined}>
          {i.text}
        </div>
      ))}
    </div>
  );
}

/** Recent kills and match news, top right. */
export function KillFeed({ lines }: { lines: { id: number; text: string }[] }) {
  if (!lines.length) return null;
  return (
    <ul className="kill-feed" data-testid="kill-feed" aria-live="polite">
      {lines.map((l) => (
        <li key={l.id}>{l.text}</li>
      ))}
    </ul>
  );
}

/** Everyone's score (hold Tab, and at the end). */
export function Scoreboard({ st, slot }: { st: MatchStatus; slot: number }) {
  const versus = st.mode === 'deathmatch' || st.mode === 'team';
  const lines = [...st.scores].sort((a, b) => (versus ? b.frags - a.frags || a.deaths - b.deaths : b.kills - a.kills || a.deaths - b.deaths));
  const table = (list: ScoreLine[], title?: string, color?: string) => (
    <table className="score-table">
      {title && (
        <caption style={{ color }}>
          {title} {st.mode === 'team' ? st.teamScores[title === TEAM_NAMES[0] ? 0 : 1] : ''}
        </caption>
      )}
      <thead>
        <tr>
          <th>Player</th>
          {versus ? <th>Kills</th> : <th>Enemies</th>}
          <th>Deaths</th>
        </tr>
      </thead>
      <tbody>
        {list.map((l) => (
          <tr key={l.slot} className={`${l.slot === slot ? 'me' : ''}${l.left ? ' left' : ''}`} data-testid={`score-${l.slot}`}>
            <td>
              <span className="score-dot" style={{ background: colorOf(l, st) }} />
              {l.name}
              {l.bot && <span className="score-tag">bot</span>}
              {l.left && <span className="score-tag">left</span>}
              {l.dead && !l.left && <Skull size={11} className="score-dead" />}
            </td>
            <td>{versus ? l.frags : l.kills}</td>
            <td>{l.deaths}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="scoreboard" data-testid="scoreboard">
      <h3>
        <Users size={15} /> {MODE_NAMES[st.mode]}
        {st.mode === 'horde' && st.wave > 0 && ` · wave ${st.wave}`}
      </h3>
      {st.mode === 'team' ? (
        <div className="score-teams">
          {[0, 1].map((t) =>
            table(
              lines.filter((l) => l.team === t),
              TEAM_NAMES[t],
              PLAYER_COLORS[TEAM_COLOR[t]],
            ),
          )}
        </div>
      ) : (
        table(lines)
      )}
    </div>
  );
}

/** Dead in a multiplayer game: when you come back. */
export function RespawnNote({
  st,
  wait,
  deadFor,
  touch,
  onBack,
  down,
}: {
  st: MatchStatus | null;
  wait: number;
  deadFor: number;
  touch: boolean;
  onBack: () => void;
  /** Down, not out (co-op, horde): seconds a team mate can still revive this player (undefined: not down). */
  down?: number;
}) {
  const left = Math.max(0, Math.ceil(wait - deadFor));
  const horde = st?.mode === 'horde';
  const coop = st?.mode === 'coop';
  if (down !== undefined && down > 0)
    return (
      <div className="play-dead match-dead match-down" data-testid="match-down">
        <h2>You are down!</h2>
        <p>
          A team mate can revive you: they stand next to you and press {touch ? 'Use' : <kbd>E</kbd>}.
        </p>
        <p data-testid="match-down-left">
          {horde
            ? `Not revived in ${down} s: you are out until the wave is beaten.`
            : `Not revived in ${down} s: you come back at the last checkpoint (or next to the host).`}
        </p>
      </div>
    );
  return (
    <div className="play-dead match-dead" data-testid="match-dead">
      <h2>You were killed</h2>
      {horde ? (
        <p>You are out until this wave is beaten. Watch your team!</p>
      ) : left > 0 ? (
        <p data-testid="match-respawn-wait">Back in {left}…</p>
      ) : coop ? (
        <p>Coming back…</p>
      ) : (
        <>
          <button className="btn btn-primary" data-testid="match-respawn" onClick={onBack}>
            <RotateCcw size={15} /> Back in
          </button>
          {!touch && <p>or press fire</p>}
        </>
      )}
    </div>
  );
}

/** NET builder: team mates who are down, how long they can still be revived, and how (spec §7.5). */
export function DownedNote({ st, slot, touch }: { st: MatchStatus; slot: number; touch: boolean }) {
  const down = st.scores.filter((l) => l.down !== undefined && l.slot !== slot && !l.left);
  if (!down.length) return null;
  return (
    <div className="match-downed" data-testid="match-downed" role="status">
      {down.map((l) => (
        <p key={l.slot}>
          <b>{l.name}</b> is down! Stand next to them and press {touch ? 'Use' : <kbd>E</kbd>} to revive them ({l.down} s).
        </p>
      ))}
    </div>
  );
}

/** The match (or a co-op map) is over. */
export function MatchOver({
  st,
  slot,
  title,
  onAgain,
  onNext,
  nextName,
  waitNote,
  exitLabel,
  onExit,
}: {
  st: MatchStatus | null;
  slot: number;
  title: string;
  onAgain: (() => void) | null;
  onNext: (() => void) | null;
  nextName: string | null;
  waitNote: string | null;
  exitLabel: string;
  /** Absent: no leave button (split-screen's shared menu has it). */
  onExit?: () => void;
}) {
  // A moment before the buttons work, so a held fire button does not press one.
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setArmed(true), 900);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="play-menu-wrap">
      <div className="play-menu play-done match-over" role="dialog" aria-label={title} data-testid="match-over">
        <Trophy size={26} className="play-done-flag" />
        <h2>{title}</h2>
        {st?.result && (
          <p className="play-done-map" data-testid="match-result">
            {st.result}
          </p>
        )}
        {st && <Scoreboard st={st} slot={slot} />}
        {onNext && (
          <button className="btn btn-primary" data-testid="match-next" disabled={!armed} onClick={onNext}>
            <ArrowRight size={15} /> {nextName ? `Next map: ${nextName}` : 'Next map'}
          </button>
        )}
        {onAgain && (
          <button className={`btn${onNext ? '' : ' btn-primary'}`} data-testid="match-again" disabled={!armed} onClick={onAgain}>
            <RotateCcw size={15} /> Play again
          </button>
        )}
        {waitNote && (
          <p className="play-option-note" data-testid="match-wait">
            {waitNote}
          </p>
        )}
        {onExit && (
          <button className="btn" data-testid="match-exit" onClick={onExit}>
            <Undo2 size={15} /> {exitLabel}
          </button>
        )}
      </div>
    </div>
  );
}
