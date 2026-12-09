/**
 * Build together on screen (session.ts runs it): the join screen ("Press A on a controller to join"), then the 3D
 * building view split into a part for each player (2 side by side; 3: player 1 wide on top, two below; 4: 2 × 2), each
 * with its label, notes and menu. It covers the editor until Back to the editor (Esc for player 1, or the menu).
 */
import { useEffect, useRef } from 'react';
import { Gamepad2, Keyboard, Users } from 'lucide-react';
import { PadControlList } from '../../player/ControllerPrompt';
import type { PadControl } from '../../player/padControls';
import { MAX_LOCAL, connectedPads, padLabel, samePad } from '../../player/padSeats';
import { useEditor } from '../store';
import { PAD_TOGETHER_CONTROLS } from './padBuildControls';
import {
  attachPane,
  beginBuilding,
  chooseMenu,
  closeJoin,
  closeMenu,
  colorOf,
  coopHooks,
  exitTogether,
  menuItems,
  openMenu,
  session,
  type Player,
} from './session';
import { useTogetherOn, useTogetherVersion } from './togetherState';
import './coop.css';

// Tests and scripts read and set the players' cameras here.
(window as unknown as { sfmCoop?: typeof coopHooks }).sfmCoop = coopHooks;

/** Player 1's keys while building together. */
export const KEYS_TOGETHER: readonly PadControl[] = [
  { button: 'W A S D', does: 'Fly around (Shift: fast)' },
  { button: 'E or Space / Q', does: 'Fly up / fly down' },
  { button: 'Mouse', does: 'Look around (click your picture first: the pointer stays in it until Esc)' },
  { button: 'Arrow keys', does: 'Look around' },
  { button: 'Left click', does: 'Use the tool at the crosshair (hold and move to drag: rooms, painting)' },
  { button: 'Right click', does: 'Erase what is at the crosshair' },
  { button: 'Mouse wheel or [ ]', does: 'Previous / next item (object, texture); holding an object: turn it' },
  { button: ', and .', does: 'Previous / next tool (the tool letters work too: V Select, H Corridor, F Floor, O Place Object…)' },
  { button: 'Click an object (Place Object)', does: 'Pick it up; click again to put it down' },
  { button: 'T', does: 'Turn what you hold (or the next object)' },
  { button: 'C', does: 'Copy the object at the crosshair' },
  { button: 'Del', does: 'Delete what you hold, or what you selected' },
  { button: 'B / G', does: 'Build mode on or off / snap to the grid on or off' },
  { button: 'R', does: 'Your view back over the map' },
  { button: 'Ctrl+Z / Ctrl+Y', does: 'Undo / redo: Undo (by anyone) takes back the last change, whoever made it' },
  { button: 'Tab', does: 'Your menu (Play this map together, Let another player join…)' },
  { button: 'Esc', does: 'Put back what you hold; otherwise back to the editor' },
];

export function BuildTogether() {
  const on = useTogetherOn();
  useTogetherVersion();
  const playing = useEditor((s) => !!s.play);
  if (!on) return null;
  const players = session.players;
  const setup = session.phase === 'setup';
  return (
    <div className="coop-overlay" data-testid="coop" data-phase={session.joining ? 'joining' : session.phase}>
      {playing ? (
        <div className="coop-rest" data-testid="coop-resting">
          Playing together. You come back here when the game ends.
        </div>
      ) : (
        !setup && (
          <div className={`coop-panes coop-n${players.length}`} data-testid="coop-panes">
            {players.map((p) => (
              <Pane key={p.seat.player} player={p} />
            ))}
          </div>
        )
      )}
      {!playing && (setup || session.joining) && <JoinScreen />}
    </div>
  );
}

/** One player's part of the screen. */
function Pane({ player }: { player: Player }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => attachPane(player, canvasRef.current!, overlayRef.current!, wrapRef.current!), [player]);
  const color = colorOf(player);
  const pad = !player.seat.keyboard;
  return (
    <div
      className="coop-pane"
      ref={wrapRef}
      data-testid={`coop-pane-${player.seat.player + 1}`}
      data-player={player.seat.player + 1}
      style={{ ['--seat' as string]: color }}
    >
      <canvas
        ref={canvasRef}
        className="coop-canvas"
        data-testid={`coop-canvas-${player.seat.player + 1}`}
        tabIndex={-1}
        aria-label={`${player.seat.name}'s view`}
      />
      <canvas ref={overlayRef} className="coop-overlay-canvas" aria-hidden="true" />
      <div className="coop-label">
        <span className="coop-dot" aria-hidden="true" />
        <span data-coop-label data-testid={`coop-label-${player.seat.player + 1}`}>
          P{player.seat.player + 1}
        </span>
        {pad ? <Gamepad2 size={13} /> : <Keyboard size={13} />}
        {!pad && (
          <button className="coop-menu-btn" data-testid="coop-menu-1" onClick={() => (player.menu ? closeMenu(player) : openMenu(player))}>
            Menu (Tab)
          </button>
        )}
      </div>
      <div className="coop-note" data-coop-note hidden data-testid={`coop-note-${player.seat.player + 1}`} />
      {pad && (
        <div className="coop-gone" data-coop-gone hidden>
          Controller unplugged: plug it back in, or press Leave in this player's menu.
        </div>
      )}
      {player.menu && <PaneMenu player={player} />}
    </div>
  );
}

/** A player's menu: the D-pad (or the mouse) chooses, A (or a click) presses. */
function PaneMenu({ player }: { player: Player }) {
  const items = menuItems(player);
  const menu = player.menu!;
  const pad = !player.seat.keyboard;
  return (
    <div className="coop-menu" role="menu" data-testid={`coop-menu-${player.seat.player + 1}-list`} aria-label={`${player.seat.name}'s menu`}>
      <h3>{player.seat.name}</h3>
      {menu.help ? (
        <div className="coop-help">
          <PadControlList controls={pad ? PAD_TOGETHER_CONTROLS : KEYS_TOGETHER} testid={`coop-help-${player.seat.player + 1}`} />
          <button className="coop-item" onClick={() => chooseMenu(player, 'help')}>
            Back to the menu
          </button>
        </div>
      ) : (
        items.map((it, i) => (
          <button
            key={it.id}
            role="menuitem"
            className={`coop-item${i === menu.index ? ' on' : ''}`}
            data-testid={`coop-item-${it.id}`}
            onClick={() => chooseMenu(player, it.id)}
          >
            <span>{it.label}</span>
            {it.keys && <kbd>{it.keys}</kbd>}
          </button>
        ))
      )}
    </div>
  );
}

/** The join screen: player 1 is always in; controllers join with A and leave with B. */
function JoinScreen() {
  const players = session.players;
  const joining = session.joining;
  const slots = Array.from({ length: MAX_LOCAL }, (_, n) => players.find((p) => p.seat.player === n) ?? null);
  const pads = connectedPads();
  return (
    <div className="coop-join" role="dialog" aria-label="Build together" data-testid="coop-join">
      <h2>
        <Users size={22} /> Build together
      </h2>
      <p className="coop-join-lead">
        Up to {MAX_LOCAL} people build this map at the same time, each with their own part of the screen. Player 1 uses the keyboard and mouse. Players 2 to 4:{' '}
        <strong>press A on a controller to join</strong> (B leaves).
      </p>
      <div className="coop-seats">
        {slots.map((p, n) => (
          <div
            key={n}
            className={`coop-seat${p ? ' in' : ''}`}
            data-testid={`coop-seat-${n + 1}`}
            data-joined={p ? '1' : ''}
            style={p ? { ['--seat' as string]: colorOf(p) } : undefined}
          >
            <strong>Player {n + 1}</strong>
            {p ? (
              <span>{p.seat.keyboard ? 'Keyboard and mouse' : p.seat.pad ? padLabel(p.seat.pad.id) : 'Controller'}</span>
            ) : (
              <span className="coop-wait">Press A on a controller to join</span>
            )}
            {p && !p.seat.keyboard && !pads.some((q) => samePad(q, p.seat.pad)) && <small>Unplugged</small>}
          </div>
        ))}
      </div>
      {pads.length === 0 && <p className="coop-join-note">No controller yet: plug one in and press a button on it, so the browser shows it.</p>}
      <details className="coop-join-buttons">
        <summary>Controller buttons</summary>
        <PadControlList controls={PAD_TOGETHER_CONTROLS} testid="coop-join-controls" />
      </details>
      <div className="coop-join-actions">
        <button className="btn btn-primary" data-testid="coop-start" onClick={() => (joining ? closeJoin() : beginBuilding())}>
          {joining ? 'Done' : `Start building (${players.length} ${players.length === 1 ? 'player' : 'players'})`} <small>Start on a controller</small>
        </button>
        {!joining && (
          <button className="btn" data-testid="coop-exit" onClick={() => exitTogether()}>
            Back to the editor <small>Esc</small>
          </button>
        )}
      </div>
    </div>
  );
}
