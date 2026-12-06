/**
 * The playtest screen: the real game running full-screen over the editor,
 * with the health and ammo display, a pause menu and, on touch screens,
 * on-screen controls.
 */
import { ArrowUpFromLine, CloudRain, Crosshair, Hand, Keyboard, Pause, Play, Plus, RefreshCw, RotateCcw, Shield, Undo2, Repeat } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Game, type GameState, type Hud } from '../../runtime/game';
import { PRESETS, type Preset } from '../../runtime/renderer';
import { WEAPON_IDS } from '../../project/things';
import type { GameSettings, Level } from '../../project/types';
import { WEAPONS } from '../../runtime/weapons';
import { store, useEditor } from '../store';

let activeGame: Game | null = null;
/** The running game, for the automation API and tests. */
export function getActiveGame(): Game | null {
  return activeGame;
}

const LS_PRESET = 'sfm.play.preset';
const LS_TOUCH = 'sfm.play.touch';
const LS_CONTROLS = 'sfm.play.controls';

/**
 * Keyboard layouts. Standard: Space jumps and the mouse shoots. Alternative:
 * Space shoots and V jumps. V jumps in both, left click shoots in both.
 */
export type ControlScheme = 'standard' | 'alternative';

const SCHEMES: { id: ControlScheme; name: string; note: string }[] = [
  { id: 'standard', name: 'Standard', note: 'Space or V to jump, left click to shoot.' },
  { id: 'alternative', name: 'Alternative', note: 'Space or left click to shoot, V to jump.' },
];

function savedPreset(): Preset {
  const v = localStorage.getItem(LS_PRESET);
  return v === 'dos' || v === 'enhanced' || v === 'hires' ? v : 'enhanced';
}

function savedScheme(): ControlScheme {
  return localStorage.getItem(LS_CONTROLS) === 'alternative' ? 'alternative' : 'standard';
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
  return <PlaySession level={play.level} settings={play.settings} />;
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
  reloading: false,
  owned: ['knife', 'pistol'],
  dead: false,
};

function PlaySession({ level, settings }: { level: Level; settings: GameSettings }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState('');
  const [paused, setPaused] = useState(false);
  const [hud, setHud] = useState<Hud>(EMPTY_HUD);
  const [message, setMessage] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ kind: 'pickup' | 'hurt'; n: number } | null>(null);
  const [preset, setPresetState] = useState<Preset>(savedPreset);
  const [scheme, setSchemeState] = useState<ControlScheme>(savedScheme);
  const [rain, setRainState] = useState(level.environment.rain);
  const [touch, setTouchState] = useState(touchDefault);
  const [hint, setHint] = useState(true);
  const allowJump = settings.allowJump;

  const pause = (on: boolean) => {
    const g = gameRef.current;
    setPaused(on);
    g?.setPaused(on);
    if (on && document.pointerLockElement) document.exitPointerLock();
  };
  const restart = () => {
    gameRef.current?.restart();
    setMessage(null);
    pause(false);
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
    let timer: ReturnType<typeof setTimeout> | undefined;
    Game.create(canvas, level, { preset: savedPreset(), rain: null, allowJump: settings.allowJump })
      .then((g) => {
        if (cancelled) return g.stop();
        game = g;
        gameRef.current = g;
        activeGame = g;
        g.onHud = setHud;
        g.onMessage = (text) => {
          setMessage(text);
          clearTimeout(timer);
          timer = setTimeout(() => setMessage(null), 2600);
        };
        g.onFlash = (kind) => setFlash((f) => ({ kind, n: (f?.n ?? 0) + 1 }));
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
      game?.stop();
      if (activeGame === game) activeGame = null;
      gameRef.current = null;
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, [level, settings.allowJump]);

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
    };
    const down = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      const g = gameRef.current;
      if (e.code === 'Escape' || e.code === 'Enter' || e.code === 'KeyP') {
        e.preventDefault();
        if (g?.dead && e.code === 'Enter') restart();
        else pause(!g?.paused);
        return;
      }
      if (!g || g.paused) return;
      if (e.code === 'Space') e.preventDefault();
      if (e.repeat && !KEYS[e.code]) return;
      const slot = /^Digit([1-6])$/.exec(e.code);
      if (slot) {
        g.selectWeapon(WEAPON_IDS[Number(slot[1]) - 1]);
        return;
      }
      switch (e.code) {
        case 'KeyE':
          g.use();
          return;
        case 'Space':
          if (scheme === 'alternative') {
            fire.key = true;
            apply();
          } else g.jump();
          setHint(false);
          return;
        case 'KeyV':
          g.jump();
          return;
        case 'KeyR':
          g.reload();
          return;
        case 'KeyT':
          g.cycleWeapon(1);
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
    };
    const mouseUp = (e: MouseEvent) => {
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
      // Leaving mouse-look with Esc pauses the game, like most PC games.
      if (!document.pointerLockElement && gameRef.current && !gameRef.current.paused && !gameRef.current.dead && !touch) pause(true);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    document.addEventListener('mousemove', move);
    document.addEventListener('mousedown', mouseDown);
    document.addEventListener('mouseup', mouseUp);
    document.addEventListener('wheel', wheel, { passive: true });
    document.addEventListener('pointerlockchange', lockChange);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mousedown', mouseDown);
      document.removeEventListener('mouseup', mouseUp);
      document.removeEventListener('wheel', wheel);
      document.removeEventListener('pointerlockchange', lockChange);
    };
  }, [touch, scheme]);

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
  const setScheme = (s: ControlScheme) => {
    setSchemeState(s);
    localStorage.setItem(LS_CONTROLS, s);
  };
  const setRain = (on: boolean) => {
    setRainState(on);
    gameRef.current?.setRain(on);
  };
  const setTouch = (on: boolean) => {
    setTouchState(on);
    localStorage.setItem(LS_TOUCH, on ? 'on' : 'off');
  };

  const healthClass = hud.health > 50 ? 'good' : hud.health > 25 ? 'warn' : 'bad';

  return (
    <div className={`play-view${touch ? ' touch' : ''}`} data-testid="play-view">
      <canvas ref={canvasRef} className="play-canvas" data-testid="play-canvas" onClick={lockMouse} />
      {flash && <div key={flash.n} className={`play-flash ${flash.kind}`} aria-hidden />}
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
          {!hud.dead && <div className="play-crosshair" aria-hidden />}
          <div className="play-status" data-testid="play-status">
            <div className={`play-stat health ${healthClass}`} data-tip="Health">
              <Plus size={20} strokeWidth={3.5} />
              <span data-testid="play-health">{hud.health}</span>
            </div>
            <div className={`play-stat armor${hud.armor ? '' : ' none'}`} data-tip="Armor">
              <Shield size={18} strokeWidth={2.5} />
              <span data-testid="play-armor">{hud.armor}</span>
            </div>
          </div>
          <div className="play-weapon-box">
            <div className="play-slots">
              {WEAPON_IDS.map((w, i) => {
                const has = hud.owned.includes(w);
                return (
                  <button
                    key={w}
                    className={`play-slot${has ? ' has' : ''}${hud.weapon === w ? ' on' : ''}`}
                    data-testid={`play-slot-${w}`}
                    aria-label={`${WEAPONS[w].name}${has ? '' : ' (not found yet)'}`}
                    disabled={!has}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      gameRef.current?.selectWeapon(w);
                    }}
                  >
                    {i + 1}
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
                  <span className="dim"> / ∞</span>
                </>
              )}
            </div>
          </div>
          {hud.prompt && !paused && (
            <div className="play-prompt">
              {touch ? <Hand size={14} /> : <kbd>E</kbd>} {hud.prompt}
            </div>
          )}
          {message && !hud.dead && <div className="play-message">{message}</div>}
          {hint && !paused && !touch && <ControlsHint scheme={scheme} allowJump={allowJump} />}
          <button className="play-pause-btn" aria-label="Pause" data-testid="play-pause" onClick={() => pause(true)}>
            <Pause size={18} />
          </button>
          {touch && !paused && !hud.dead && <TouchControls game={gameRef} allowJump={allowJump} />}
          {hud.dead && !paused && (
            <div className="play-dead" data-testid="play-dead">
              <h2>You died</h2>
              <button className="btn primary" data-testid="play-dead-restart" onClick={restart}>
                <RotateCcw size={15} /> Restart
              </button>
              {!touch && (
                <p>
                  or press <kbd>Enter</kbd>
                </p>
              )}
            </div>
          )}
          {paused && (
            <div className="play-menu-wrap">
              <div className="play-menu" role="dialog" aria-label="Paused" data-testid="play-menu">
                <h2>Paused</h2>
                <button className="btn primary" data-testid="play-resume" onClick={() => pause(false)}>
                  <Play size={15} /> Resume
                </button>
                <button className="btn" data-testid="play-restart" onClick={restart}>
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
                    <span className="play-option-title">
                      <Keyboard size={15} /> Keyboard controls
                    </span>
                    <div className="play-presets">
                      {SCHEMES.map((s) => (
                        <button
                          key={s.id}
                          className={`play-preset${scheme === s.id ? ' on' : ''}`}
                          aria-pressed={scheme === s.id}
                          data-testid={`play-controls-${s.id}`}
                          onClick={() => setScheme(s.id)}
                        >
                          {s.name}
                        </button>
                      ))}
                    </div>
                    <p className="play-option-note" data-testid="play-controls-note">
                      {allowJump ? SCHEMES.find((s) => s.id === scheme)!.note : scheme === 'alternative' ? 'Space or left click to shoot. Jumping is off for this game.' : 'Left click to shoot. Jumping is off for this game.'}{' '}
                      E opens doors, R reloads, 1–6 or T or the mouse wheel change weapons.
                    </p>
                  </div>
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

function ControlsHint({ scheme, allowJump }: { scheme: ControlScheme; allowJump: boolean }) {
  const alt = scheme === 'alternative';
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
      · <kbd>R</kbd> reload · <kbd>1</kbd>–<kbd>6</kbd> weapons · <kbd>E</kbd> doors · <kbd>Esc</kbd> pause
    </div>
  );
}

/**
 * On-screen controls: drag anywhere on the left half to move (the stick
 * appears under your thumb), drag on the right half to look, and buttons to
 * shoot, jump, reload, change weapon and open doors.
 */
function TouchControls({ game, allowJump }: { game: React.RefObject<Game | null>; allowJump: boolean }) {
  const [stick, setStick] = useState<{ x: number; y: number; dx: number; dy: number } | null>(null);
  const [firing, setFiring] = useState(false);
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
  const setFire = (on: boolean) => {
    setFiring(on);
    if (game.current) game.current.controls.fire = on;
  };
  /** A button that acts once when pressed (and does not start a look drag). */
  const tap = (fn: (g: Game) => void) => (e: React.PointerEvent) => {
    e.stopPropagation();
    if (game.current) fn(game.current);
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
        className={`touch-btn fire${firing ? ' held' : ''}`}
        aria-label="Shoot"
        data-testid="touch-fire"
        onPointerDown={(e) => {
          e.stopPropagation();
          (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
          setFire(true);
        }}
        onPointerUp={(e) => {
          e.stopPropagation();
          setFire(false);
        }}
        onPointerCancel={() => setFire(false)}
        onLostPointerCapture={() => setFire(false)}
      >
        <Crosshair size={34} />
      </button>
      {allowJump && (
        <button className="touch-btn jump" aria-label="Jump" data-testid="touch-jump" onPointerDown={tap((g) => g.jump())}>
          <ArrowUpFromLine size={24} />
        </button>
      )}
      <button className="touch-btn use" aria-label="Use: open doors" data-testid="touch-use" onPointerDown={tap((g) => g.use())}>
        <Hand size={22} />
      </button>
      <button className="touch-btn reload" aria-label="Reload" data-testid="touch-reload" onPointerDown={tap((g) => g.reload())}>
        <RefreshCw size={20} />
      </button>
      <button className="touch-btn switch" aria-label="Next weapon" data-testid="touch-switch" onPointerDown={tap((g) => g.cycleWeapon(1))}>
        <Repeat size={20} />
      </button>
    </div>
  );
}

export type { GameState };
