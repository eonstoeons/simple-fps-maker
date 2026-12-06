/**
 * The playtest screen: the real game running full-screen over the editor,
 * with a pause menu and, on touch screens, on-screen controls.
 */
import { CloudRain, Hand, Pause, Play, RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Game, type GameState } from '../../runtime/game';
import { PRESETS, type Preset } from '../../runtime/renderer';
import type { Level } from '../../project/types';
import { store, useEditor } from '../store';

let activeGame: Game | null = null;
/** The running game, for the automation API and tests. */
export function getActiveGame(): Game | null {
  return activeGame;
}

const LS_PRESET = 'sfm.play.preset';
const LS_TOUCH = 'sfm.play.touch';

function savedPreset(): Preset {
  const v = localStorage.getItem(LS_PRESET);
  return v === 'dos' || v === 'enhanced' || v === 'hires' ? v : 'enhanced';
}

function touchDefault(): boolean {
  const v = localStorage.getItem(LS_TOUCH);
  if (v === 'on') return true;
  if (v === 'off') return false;
  return typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
}

export function PlayView() {
  const play = useEditor((s) => s.play);
  if (!play) return null;
  return <PlaySession level={play.level} />;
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

function PlaySession({ level }: { level: Level }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<{ floorName: string; prompt: string | null }>({ floorName: '', prompt: null });
  const [message, setMessage] = useState<string | null>(null);
  const [preset, setPresetState] = useState<Preset>(savedPreset);
  const [rain, setRainState] = useState(level.environment.rain);
  const [touch, setTouchState] = useState(touchDefault);
  const [hint, setHint] = useState(true);

  const pause = (on: boolean) => {
    const g = gameRef.current;
    setPaused(on);
    g?.setPaused(on);
    if (on && document.pointerLockElement) document.exitPointerLock();
  };
  const leave = () => store.stopPlay();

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
    Game.create(canvas, level, { preset: savedPreset(), rain: null })
      .then((g) => {
        if (cancelled) return g.stop();
        game = g;
        gameRef.current = g;
        activeGame = g;
        g.onHud = setHud;
        let timer: ReturnType<typeof setTimeout> | undefined;
        g.onMessage = (text) => {
          setMessage(text);
          clearTimeout(timer);
          timer = setTimeout(() => setMessage(null), 2600);
        };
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
      ro.disconnect();
      game?.stop();
      if (activeGame === game) activeGame = null;
      gameRef.current = null;
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, [level]);

  // Keyboard and mouse.
  useEffect(() => {
    const held = new Set<string>();
    const apply = () => {
      const g = gameRef.current;
      if (!g) return;
      const has = (k: string) => [...held].some((code) => KEYS[code] === k);
      g.controls.forward = (has('forward') ? 1 : 0) - (has('back') ? 1 : 0);
      g.controls.strafe = (has('right') ? 1 : 0) - (has('left') ? 1 : 0);
      g.controls.turn = (has('turnRight') ? 1 : 0) - (has('turnLeft') ? 1 : 0);
      g.controls.run = held.has('ShiftLeft') || held.has('ShiftRight');
    };
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'KeyP') {
        e.preventDefault();
        pause(!gameRef.current?.paused);
        return;
      }
      if (gameRef.current?.paused) return;
      if (e.code === 'KeyE' || e.code === 'Space') {
        e.preventDefault();
        gameRef.current?.use();
        return;
      }
      if (KEYS[e.code] || e.code.startsWith('Shift')) {
        e.preventDefault();
        held.add(e.code);
        setHint(false);
        apply();
      }
    };
    const up = (e: KeyboardEvent) => {
      held.delete(e.code);
      apply();
    };
    const blur = () => {
      held.clear();
      apply();
    };
    const move = (e: MouseEvent) => {
      if (document.pointerLockElement === canvasRef.current) gameRef.current?.addLook(e.movementX, e.movementY);
    };
    const lockChange = () => {
      // Leaving mouse-look with Esc pauses the game, like most PC games.
      if (!document.pointerLockElement && gameRef.current && !gameRef.current.paused && !touch) pause(true);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    document.addEventListener('mousemove', move);
    document.addEventListener('pointerlockchange', lockChange);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('pointerlockchange', lockChange);
    };
  }, [touch]);

  const lockMouse = () => {
    if (touch || paused) return;
    setHint(false);
    const c = canvasRef.current;
    if (c && document.pointerLockElement !== c) void Promise.resolve(c.requestPointerLock()).catch(() => {});
  };

  const setPreset = (p: Preset) => {
    setPresetState(p);
    localStorage.setItem(LS_PRESET, p);
    gameRef.current?.setPreset(p);
  };
  const setRain = (on: boolean) => {
    setRainState(on);
    gameRef.current?.setRain(on);
  };
  const setTouch = (on: boolean) => {
    setTouchState(on);
    localStorage.setItem(LS_TOUCH, on ? 'on' : 'off');
  };

  return (
    <div className="play-view" data-testid="play-view">
      <canvas ref={canvasRef} className="play-canvas" data-testid="play-canvas" onClick={lockMouse} />
      {status === 'loading' && <div className="play-center">Building the level…</div>}
      {status === 'error' && (
        <div className="play-center play-error">
          <p>{error}</p>
          <button className="btn" onClick={leave}>
            Back to the editor
          </button>
        </div>
      )}
      {status === 'ready' && (
        <>
          <div className="play-hud-top">
            <span className="play-map">{level.name}</span>
            {level.floors.length > 1 && <span className="play-floor" data-testid="play-floor">{hud.floorName}</span>}
          </div>
          <div className="play-crosshair" aria-hidden />
          {hud.prompt && !paused && (
            <div className="play-prompt">
              {touch ? <Hand size={14} /> : <kbd>E</kbd>} {hud.prompt}
            </div>
          )}
          {message && <div className="play-message">{message}</div>}
          {hint && !paused && !touch && (
            <div className="play-hint">
              Click to look around with the mouse · <kbd>W</kbd>
              <kbd>A</kbd>
              <kbd>S</kbd>
              <kbd>D</kbd> move · <kbd>Shift</kbd> run · <kbd>E</kbd> open doors · <kbd>Esc</kbd> pause
            </div>
          )}
          <button className="play-pause-btn" aria-label="Pause" data-testid="play-pause" onClick={() => pause(true)}>
            <Pause size={18} />
          </button>
          {touch && !paused && <TouchControls game={gameRef} />}
          {paused && (
            <div className="play-menu-wrap">
              <div className="play-menu" role="dialog" aria-label="Paused" data-testid="play-menu">
                <h2>Paused</h2>
                <button className="btn primary" data-testid="play-resume" onClick={() => pause(false)}>
                  <Play size={15} /> Resume
                </button>
                <button
                  className="btn"
                  data-testid="play-restart"
                  onClick={() => {
                    gameRef.current?.restart();
                    pause(false);
                  }}
                >
                  <RotateCcw size={15} /> Restart
                </button>
                <div className="play-options">
                  <label className="play-option">
                    <CloudRain size={15} />
                    <span>Rain</span>
                    <input type="checkbox" checked={rain} data-testid="play-rain" onChange={(e) => setRain(e.target.checked)} />
                    <span className="play-switch" aria-hidden />
                  </label>
                  <label className="play-option">
                    <Hand size={15} />
                    <span>Touch controls</span>
                    <input type="checkbox" checked={touch} data-testid="play-touch" onChange={(e) => setTouch(e.target.checked)} />
                    <span className="play-switch" aria-hidden />
                  </label>
                  <div className="play-option column">
                    <span>Visual style</span>
                    <div className="play-presets">
                      {PRESETS.map((p) => (
                        <button
                          key={p.id}
                          className={`play-preset${preset === p.id ? ' on' : ''}`}
                          aria-pressed={preset === p.id}
                          data-testid={`play-preset-${p.id}`}
                          onClick={() => setPreset(p.id)}
                        >
                          {p.name}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <button className="btn" data-testid="play-exit" onClick={leave}>
                  <Undo2 size={15} /> Back to the editor
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * On-screen controls: drag anywhere on the left half to move (the stick
 * appears under your thumb), drag on the right half to look, tap the hand to
 * open doors.
 */
function TouchControls({ game }: { game: React.RefObject<Game | null> }) {
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const pointers = useRef(new Map<number, { role: 'move' | 'look'; x: number; y: number; ox: number; oy: number }>());
  const R = 52;

  const onDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    const role = e.clientX < window.innerWidth / 2 ? 'move' : 'look';
    if (role === 'move' && [...pointers.current.values()].some((p) => p.role === 'move')) return;
    pointers.current.set(e.pointerId, { role, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY });
    if (role === 'move') setStick({ x: e.clientX, y: e.clientY, dx: 0, dy: 0 });
  };
  const onMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointers.current.get(e.pointerId);
    const g = game.current;
    if (!p || !g) return;
    if (p.role === 'look') {
      g.addLook((e.clientX - p.x) * 1.6, (e.clientY - p.y) * 1.6);
      p.x = e.clientX;
      p.y = e.clientY;
      return;
    }
    let dx = e.clientX - p.ox;
    let dy = e.clientY - p.oy;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx = (dx / len) * R;
      dy = (dy / len) * R;
    }
    const dead = 0.12;
    const nx = Math.abs(dx / R) < dead ? 0 : dx / R;
    const ny = Math.abs(dy / R) < dead ? 0 : dy / R;
    g.controls.strafe = nx;
    g.controls.forward = -ny;
    g.controls.run = len > R * 0.95;
    setStick({ x: p.ox, y: p.oy, dx, dy });
  };
  const onUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (p?.role === 'move') {
      setStick(null);
      const g = game.current;
      if (g) {
        g.controls.forward = 0;
        g.controls.strafe = 0;
        g.controls.run = false;
      }
    }
  };

  return (
    <div
      className="touch-layer"
      data-testid="touch-controls"
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
    >
      {stick ? (
        <div className="touch-stick" style={{ left: stick.x, top: stick.y }}>
          <div className="touch-knob" style={{ transform: `translate(${stick.dx}px, ${stick.dy}px)` }} />
        </div>
      ) : (
        <div className="touch-stick idle" aria-hidden>
          <div className="touch-knob" />
        </div>
      )}
      <span className="touch-label left">Drag to move</span>
      <span className="touch-label right">Drag to look</span>
      <button
        className="touch-btn use"
        aria-label="Use: open doors"
        data-testid="touch-use"
        onPointerDown={(e) => {
          e.stopPropagation();
          game.current?.use();
        }}
      >
        <Hand size={26} />
      </button>
    </div>
  );
}

export type { GameState };
