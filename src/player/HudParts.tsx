/**
 * Parts of the in-game HUD: the crosshair, hit and damage markers, the compass
 * strip, objectives and their markers, the collectibles counter, the health of
 * the enemy just hit, low health and ammunition warnings, the boss bar, and
 * pixel numbers for the Retro pixel style. Session.tsx puts them on screen;
 * how they look comes from the HUD style (CSS classes hud-<style>).
 */
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, Diamond, Gem, Skull, Target } from 'lucide-react';
import type { CSSProperties } from 'react';
import { bossBarOf, COMPASS_POINTS, type CrosshairStyle, type HudSettings } from '../project/hud';
import type { Hud } from '../runtime/game';
import { useProbe, type HudProbe, type MarkerView } from './hudProbe';

// ---------------------------------------------------------------- pixel numbers (Retro pixel style)

/** A 3 × 5 pixel font for numbers, drawn here (rows top to bottom, '1' = a lit pixel). */
const GLYPHS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '011', '001', '111'],
  '4': ['101', '101', '111', '001', '001'],
  '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
  '/': ['001', '001', '010', '100', '100'],
  '-': ['000', '000', '111', '000', '000'],
  ' ': ['000', '000', '000', '000', '000'],
};

/** A number in blocky pixels (the text stays readable to screen readers and tests). */
export function PixelNumber({ value, className }: { value: string | number; className?: string }) {
  const text = String(value);
  const chars = [...text].filter((c) => GLYPHS[c]);
  const w = Math.max(1, chars.length * 4 - 1);
  return (
    <span className={`pixel-num${className ? ` ${className}` : ''}`}>
      <span className="sr-text">{text}</span>
      <svg viewBox={`0 0 ${w} 5`} width={`${w * 0.2}em`} height="1em" shapeRendering="crispEdges" aria-hidden>
        {chars.flatMap((c, i) =>
          GLYPHS[c].flatMap((row, y) =>
            [...row].map((on, x) => (on === '1' ? <rect key={`${i}-${x}-${y}`} x={i * 4 + x} y={y} width={1.02} height={1.02} /> : null)),
          ),
        )}
      </svg>
    </span>
  );
}

/** A number, in pixels for the Retro pixel style. */
export function HudNumber({ value, pixel, className }: { value: string | number; pixel: boolean; className?: string }) {
  return pixel ? <PixelNumber value={value} className={className} /> : <span className={className}>{value}</span>;
}

// ---------------------------------------------------------------- crosshair, hit markers, damage direction

export function Crosshair({ style, color, size }: { style: CrosshairStyle; color: string; size: number }) {
  if (style === 'none') return null;
  return (
    <div
      className={`play-crosshair ch-${style}`}
      data-testid="play-crosshair"
      data-style={style}
      style={{ '--ch-color': color, '--ch-size': size / 100 } as CSSProperties}
      aria-hidden
    />
  );
}

/** A small cross on the crosshair when a shot hits (red when it kills). */
function HitMarker({ hit }: { hit: { n: number; kind: 'hit' | 'kill' } }) {
  return <div key={hit.n} className={`play-hitmarker ${hit.kind}`} data-testid="play-hitmarker" data-kind={hit.kind} aria-hidden />;
}

/** Red marks round the middle of the screen, towards where attacks came from. */
function DamageMarks({ hurts }: { hurts: { n: number; rel: number | null }[] }) {
  return (
    <div className="play-dmg-wrap" aria-hidden>
      {hurts.map((h) =>
        h.rel === null ? (
          <div key={h.n} className="play-dmg all" data-testid="play-damage-dir" data-angle="none" />
        ) : (
          <div key={h.n} className="play-dmg" data-testid="play-damage-dir" data-angle={Math.round(h.rel)} style={{ transform: `rotate(${h.rel}deg)` }}>
            <span />
          </div>
        ),
      )}
    </div>
  );
}

// ---------------------------------------------------------------- compass and markers

/** Degrees either side of the middle the compass strip shows. */
const COMPASS_SPAN = 75;

function Compass({ yaw, markers }: { yaw: number; markers: MarkerView[] }) {
  const ticks: { rel: number; label: string | null; major: boolean }[] = [];
  for (let d = 0; d < 360; d += 15) {
    let rel = d - yaw;
    rel = ((((rel + 180) % 360) + 360) % 360) - 180;
    if (Math.abs(rel) > COMPASS_SPAN) continue;
    const point = COMPASS_POINTS.find((p) => p.deg === d);
    ticks.push({ rel, label: point?.label ?? null, major: !!point && point.label.length === 1 });
  }
  const at = (rel: number) => `${50 + (Math.max(-COMPASS_SPAN, Math.min(COMPASS_SPAN, rel)) / COMPASS_SPAN) * 50}%`;
  const heading = COMPASS_POINTS.reduce(
    (best, p) => {
      const d = Math.abs(((((p.deg - yaw + 180) % 360) + 360) % 360) - 180);
      return d < best.d ? { d, label: p.label } : best;
    },
    { d: 999, label: '' },
  ).label;
  return (
    <div className="play-compass" data-testid="play-compass" data-heading={heading} aria-label={`Facing ${heading}`}>
      {ticks.map((t) => (
        <span key={`${t.rel}`} className={`play-compass-tick${t.label ? ' label' : ''}${t.major ? ' major' : ''}`} style={{ left: at(t.rel) }}>
          {t.label}
        </span>
      ))}
      {markers.map((m) => (
        <span
          key={m.id}
          className={`play-compass-mark${Math.abs(m.rel) > COMPASS_SPAN ? ' edge' : ''}`}
          data-testid="play-compass-marker"
          style={{ left: at(m.rel) }}
        >
          <Diamond size={11} strokeWidth={3} />
        </span>
      ))}
      <span className="play-compass-needle" aria-hidden />
    </div>
  );
}

/** Metres shown for a distance in cells (a cell is about two metres). */
const metres = (cells: number) => `${Math.max(1, Math.round(cells * 2))} m`;

function ObjectiveMarkers({ markers }: { markers: MarkerView[] }) {
  return (
    <>
      {markers.map((m) =>
        m.sx !== null ? (
          <div
            key={m.id}
            className="play-marker"
            data-testid="play-marker"
            data-objective={m.id}
            style={{ left: `${m.sx * 100}%`, top: `${m.sy * 100}%` }}
            aria-hidden
          >
            <Diamond size={14} strokeWidth={3} />
            <span>
              {m.level === 'up' && <ArrowUp size={11} />}
              {m.level === 'down' && <ArrowDown size={11} />}
              {metres(m.dist)}
            </span>
          </div>
        ) : (
          <div
            key={m.id}
            className={`play-marker edge ${m.rel < 0 ? 'left' : 'right'}`}
            data-testid="play-marker"
            data-objective={m.id}
            data-edge={m.rel < 0 ? 'left' : 'right'}
            aria-hidden
          >
            {m.rel < 0 ? <ChevronLeft size={18} strokeWidth={3} /> : null}
            <span>{metres(m.dist)}</span>
            {m.rel >= 0 ? <ChevronRight size={18} strokeWidth={3} /> : null}
          </div>
        ),
      )}
    </>
  );
}

// ---------------------------------------------------------------- the layer that follows the game

export function HudLayer({
  probe,
  hud,
  bossShown,
  calm,
  showObjectives,
}: {
  probe: HudProbe;
  hud: HudSettings;
  /** A boss bar is up (the enemy bar then stays away). */
  bossShown: boolean;
  calm: boolean;
  /** Objectives may show now (not while a menu or a story screen is open). */
  showObjectives: boolean;
}) {
  const v = useProbe(probe);
  if (!v) return null;
  const objectives = hud.objectives && v.objectives.length > 0;
  const markers = hud.objectives ? v.markers : [];
  return (
    <>
      {hud.hitMarkers && v.hit && <HitMarker hit={v.hit} />}
      {hud.damageMarkers && v.hurts.length > 0 && !calm && <DamageMarks hurts={v.hurts} />}
      {hud.damageMarkers && v.hurts.length > 0 && calm && <DamageMarks hurts={v.hurts.slice(-1)} />}
      {hud.compass && <Compass yaw={v.yaw} markers={markers} />}
      {showObjectives && markers.length > 0 && <ObjectiveMarkers markers={markers} />}
      {/* Help for a player who is stuck: the next goal's marker, whatever the HUD shows otherwise. */}
      {showObjectives && v.hint && <ObjectiveMarkers markers={[v.hint]} />}
      {showObjectives && v.hint && (
        <div className="play-stuck" data-testid="play-stuck" data-kind={v.hint.kind}>
          Way to {v.hint.text} · {metres(v.hint.dist)} · the map shows the route
        </div>
      )}
      {showObjectives && objectives && (
        <div className="play-objectives" data-testid="play-objectives">
          {v.objectives.map(({ o, done }) => (
            <div
              key={o.id}
              className={`play-objective${done ? ' done' : ''}${o.optional ? ' side' : ''}`}
              data-testid={`play-objective-${o.id}`}
              data-done={done ? 'yes' : 'no'}
            >
              {done ? <Check size={13} strokeWidth={3} /> : <Target size={13} strokeWidth={2.6} />}
              <span>{o.text}</span>
              {o.optional && <em>side</em>}
            </div>
          ))}
        </div>
      )}
      {showObjectives && v.completed && (
        <div key={v.completed.id} className="play-objective-done" data-testid="play-objective-done">
          <Check size={16} strokeWidth={3} /> Objective complete: {v.completed.text}
        </div>
      )}
      {hud.collectibles && v.collectTotal > 0 && (
        <div
          className={`play-collect${v.collected === v.collectTotal ? ' all' : ''}`}
          data-testid="play-collectibles"
          data-tip="Artifacts collected on this map"
        >
          <Gem size={14} strokeWidth={2.4} />
          <span>
            {v.collected} / {v.collectTotal}
          </span>
        </div>
      )}
      {hud.enemyHealth && v.enemy && !bossShown && (
        <div className="play-enemy" data-testid="play-enemy-health">
          <span className="play-enemy-name">{v.enemy.name}</span>
          <span className="play-enemy-bar">
            <span style={{ width: `${Math.round(v.enemy.health * 100)}%` }} />
          </span>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------- warnings and the boss bar

/** "Low health", "Low ammo" and "No ammo" over the boxes. */
export function Warnings({ health, ammo }: { health: boolean; ammo: 'empty' | 'low' | null }) {
  if (!health && !ammo) return null;
  return (
    <>
      {health && (
        <div className="play-warning health" data-testid="play-warning-health">
          Low health
        </div>
      )}
      {ammo && (
        <div className={`play-warning ammo ${ammo}`} data-testid="play-warning-ammo" data-kind={ammo}>
          {ammo === 'empty' ? 'No ammo' : 'Low ammo'}
        </div>
      )}
    </>
  );
}

export function BossBar({ boss, hud }: { boss: NonNullable<Hud['boss']>; hud: HudSettings }) {
  const look = bossBarOf(hud);
  const pct = Math.max(0, Math.min(1, boss.health));
  return (
    <div className={`play-boss boss-${look}`} data-testid="play-boss" data-look={look}>
      <span className="play-boss-name">
        <Skull size={14} /> {boss.name}
      </span>
      {look === 'segmented' ? (
        <span className="play-boss-bar segmented">
          {Array.from({ length: 10 }, (_, i) => (
            <i key={i} className={pct * 10 > i + 0.001 ? 'on' : ''} />
          ))}
        </span>
      ) : (
        <span className="play-boss-bar">
          <span style={{ width: `${pct * 100}%` }} />
        </span>
      )}
    </div>
  );
}

/** A thin bar under a number (health, armour). */
export function Meter({ value, testId }: { value: number; testId: string }) {
  return (
    <span className="play-meter" data-testid={testId} aria-hidden>
      <span style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </span>
  );
}
