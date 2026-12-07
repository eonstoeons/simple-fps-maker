/**
 * The multiplayer part of the in-game menu (spec §7.1, §7.6): who is playing (name, host, bot, team, how
 * quickly their messages come back, whether they are still joining), Kick for the host (asked first), and the
 * host's "Invite a player" with the same invite and reply codes as the lobby. Online the game goes on behind it.
 */
import { Check, Copy, Flag, Link2, UserMinus, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TEAM_NAMES } from '../project/multiplayer';

/** One line of the player list. */
export interface MenuPlayer {
  slot: number;
  name: string;
  host: boolean;
  bot: boolean;
  me: boolean;
  /** Red or Blue (team games only). */
  team: string | null;
  /** Milliseconds there and back to the host (null: not measured, or not online). */
  ping: number | null;
  /** Still joining, getting the game, not answering… (null: playing). */
  status: string | null;
}

/** The host's invite, as the lobby makes it. */
export interface MenuInvite {
  code: string | null;
  reply: string;
  busy: boolean;
  error: string;
  /** No room for anyone else (the mode's player cap is reached by people). */
  full: boolean;
  make: () => void;
  setReply: (text: string) => void;
  connect: () => void;
  cancel: () => void;
}

function CopyCode({ text, testid }: { text: string; testid: string }) {
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div className="mp-code">
      <textarea ref={ref} readOnly value={text} rows={3} data-testid={testid} onFocus={(e) => e.target.select()} />
      <button
        className="btn"
        data-testid={`${testid}-copy`}
        onClick={() => {
          ref.current?.select();
          void navigator.clipboard
            ?.writeText(text)
            .then(() => setCopied(true))
            .catch(() => setCopied(false));
        }}
      >
        {copied ? <Check size={15} /> : <Copy size={15} />} {copied ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/** Ping in plain words: a number, and how it feels. */
function pingText(ms: number): string {
  return `${Math.round(ms)} ms${ms < 80 ? '' : ms < 200 ? ' (a little slow)' : ' (slow)'}`;
}

export function MatchMenu({
  players,
  canKick,
  onKick,
  invite,
  onEnd,
}: {
  /** Read again every second (pings change). */
  players: () => MenuPlayer[];
  canKick: boolean;
  onKick: (slot: number) => void;
  invite: MenuInvite | null;
  /** The host (or a game with bots): end the match now and show the scores (needed when there is no limit). */
  onEnd?: () => void;
}) {
  const [, setTick] = useState(0);
  const [asking, setAsking] = useState<number | null>(null);
  const [ending, setEnding] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const list = players();
  const askingFor = list.find((p) => p.slot === asking) ?? null;
  return (
    <div className="mpx-menu" data-testid="mpx-menu">
      <span className="play-option-title">Players ({list.length})</span>
      <ul className="mp-roster mpx-players" data-testid="mpx-players">
        {list.map((p) => (
          <li key={p.slot} className={p.me ? 'me' : ''} data-testid={`mpx-player-${p.slot}`}>
            <span className="mp-name">{p.name}</span>
            {p.host && <span className="score-tag">host</span>}
            {p.me && <span className="score-tag">you</span>}
            {p.bot && <span className="score-tag">bot</span>}
            {p.team && <span className="score-tag">{p.team}</span>}
            {p.status && (
              <span className="score-tag wait" data-testid={`mpx-status-${p.slot}`}>
                {p.status}
              </span>
            )}
            {p.ping !== null && (
              <span className="score-tag" data-testid={`mpx-ping-${p.slot}`} data-tip="How long a message takes to the host and back">
                {pingText(p.ping)}
              </span>
            )}
            {canKick && !p.host && (
              <button className="btn btn-small" data-testid={`mpx-kick-${p.slot}`} onClick={() => setAsking(p.slot)}>
                <UserMinus size={13} /> {p.bot ? 'Remove' : 'Kick'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {askingFor && (
        <div className="mpx-confirm" role="alertdialog" aria-label="Kick" data-testid="mpx-kick-confirm">
          <p>
            {askingFor.bot
              ? `Take ${askingFor.name} out of the game?`
              : `Kick ${askingFor.name}? They leave the game at once (they can join again with a new invite).`}
          </p>
          <div className="play-menu-row">
            <button
              className="btn btn-primary"
              data-testid="mpx-kick-yes"
              onClick={() => {
                onKick(askingFor.slot);
                setAsking(null);
              }}
            >
              <UserMinus size={15} /> {askingFor.bot ? 'Remove' : 'Kick'} {askingFor.name}
            </button>
            <button className="btn" data-testid="mpx-kick-no" onClick={() => setAsking(null)}>
              <X size={15} /> Keep them
            </button>
          </div>
        </div>
      )}
      {invite && !invite.code && (
        <button className="btn" data-testid="mpx-invite" disabled={invite.busy || invite.full} onClick={invite.make}>
          <UserPlus size={15} /> {invite.busy ? 'Making a code…' : 'Invite a player'}
        </button>
      )}
      {invite?.full && !invite.code && <p className="play-option-note">The game is full.</p>}
      {/* QPL (MPX-4): a game with bots on this computer has no connection to invite into: say how to play with friends. */}
      {!invite && onEnd && (
        <p className="play-option-note" data-testid="mpx-offline-note">
          This game is on this computer only. To play with friends, choose Host an online game: add bots there, and friends can join at any time.
        </p>
      )}
      {invite && invite.code && (
        <div className="mp-invite" data-testid="mpx-invite-panel">
          <p>
            <b>1.</b> Send this invite code to your friend. They open this game, choose <b>Join a game</b> and paste it:
          </p>
          <CopyCode text={invite.code} testid="mpx-invite-code" />
          <p>
            <b>2.</b> Paste the reply code they send back. They join this map straight away:
          </p>
          <textarea
            rows={3}
            value={invite.reply}
            placeholder="SFM1-R-…"
            data-testid="mpx-reply-input"
            onChange={(e) => invite.setReply(e.target.value)}
            onKeyDown={(e) => e.stopPropagation()}
          />
          <div className="play-menu-row">
            <button className="btn btn-primary" data-testid="mpx-connect" disabled={!invite.reply.trim() || invite.busy} onClick={invite.connect}>
              <Link2 size={15} /> {invite.busy ? 'Connecting…' : 'Connect'}
            </button>
            <button className="btn" data-testid="mpx-invite-cancel" onClick={invite.cancel}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {onEnd && !ending && (
        <button className="btn" data-testid="mpx-end" onClick={() => setEnding(true)}>
          <Flag size={15} /> End the match
        </button>
      )}
      {onEnd && ending && (
        <div className="mpx-confirm" role="alertdialog" aria-label="End the match" data-testid="mpx-end-confirm">
          <p>End the match for everyone now? The scores as they are decide who won.</p>
          <div className="play-menu-row">
            <button
              className="btn btn-primary"
              data-testid="mpx-end-yes"
              onClick={() => {
                setEnding(false);
                onEnd();
              }}
            >
              <Flag size={15} /> End the match
            </button>
            <button className="btn" data-testid="mpx-end-no" onClick={() => setEnding(false)}>
              <X size={15} /> Keep playing
            </button>
          </div>
        </div>
      )}
      {invite?.error && (
        <p className="mp-error" role="alert" data-testid="mpx-error">
          {invite.error}
        </p>
      )}
    </div>
  );
}

/** Team name for a roster entry in a team game, else null. */
export const teamName = (team: number, teamGame: boolean): string | null => (teamGame ? TEAM_NAMES[team === 1 ? 1 : 0] : null);
