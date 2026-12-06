/** Right panel: settings for whatever is selected, or for the map when nothing is. */
import { ChevronRight, Flag, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { KEY_COLORS, OPEN, PLAYER_HEIGHT, type Cell, type Floor, type KeyColor, type Level, type Thing } from '../../project/types';
import { thingInfo } from '../../project/things';
import { SpriteThumb } from './SpriteThumb';
import { elevationRange, findPlayerStart } from '../../project/maps';
import { commands } from '../commands';
import { store, useEditor } from '../store';
import { Field, Segmented, Slider, Stepper, Toggle } from './controls';
import { TexturePicker } from './TexturePicker';

/** The shared value of a property across cells, or null when they differ. */
function common<T>(cells: Cell[], get: (c: Cell) => T): T | null {
  if (!cells.length) return null;
  const first = get(cells[0]);
  return cells.every((c) => get(c) === first) ? first : null;
}

export function PropertiesPanel() {
  const open = useEditor((s) => s.panels.right);
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const floorId = useEditor((s) => s.floorId);
  const selection = useEditor((s) => s.selection);
  const tick = useEditor((s) => s.focusPropsTick);
  const ref = useRef<HTMLDivElement>(null);
  const map = project?.levels.find((l) => l.id === levelId) ?? null;
  const level = map ? (map.floors.find((f) => f.id === floorId) ?? map.floors[0]) : null;

  useEffect(() => {
    if (!tick || !ref.current) return;
    const el = ref.current;
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
  }, [tick]);

  if (!open || !project || !map || !level) {
    return (
      <aside className="props collapsed">
        <button className="props-open" data-tip="Show properties" data-tip-side="above" data-testid="props-open" onClick={() => store.focusProperties()}>
          Properties
        </button>
      </aside>
    );
  }

  const thing = selection.things.length ? level.things.find((t) => t.id === selection.things[0]) : null;
  const cells = selection.cells.map((i) => level.cells[i]).filter(Boolean);

  let title = 'Map';
  let body;
  if (thing) {
    title = thingInfo(thing.type).name;
    body = thing.type === 'player_start' ? <ThingProps thing={thing} /> : <PickupProps thing={thing} />;
  } else if (cells.length) {
    title = cells.length === 1 ? 'Cell' : `${cells.length} Cells`;
    body = <CellProps cells={cells} level={level} />;
  } else {
    body = <LevelProps level={map} floor={level} />;
  }

  return (
    <aside className="props" data-testid="properties" ref={ref}>
      <div className="panel-head">
        <h2>{title}</h2>
        {title !== 'Map' && (
          <button className="mini-btn props-map" data-tip="Clear the selection and show this map's settings (Esc)" data-testid="props-map" onClick={() => store.clearSelection()}>
            Map settings
          </button>
        )}
        <button className="icon-btn props-close" data-tip="Hide panel" data-testid="props-close" onClick={() => store.setPanels({ right: false })}>
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="panel-body">{body}</div>
    </aside>
  );
}

// ---------------------------------------------------------------- cells

function CellProps({ cells, level }: { cells: Cell[]; level: Floor }) {
  const walls = cells.filter((c) => c.kind === 'wall').length;
  const floors = cells.filter((c) => c.kind === 'floor');
  const empty = cells.length - walls - floors.length;
  const kind = common(cells, (c) => c.kind);
  const doors = floors.filter((c) => c.door);
  const allDoors = floors.length > 0 && doors.length === floors.length;
  const selection = store.getState().selection.cells;
  const first = selection.length === 1 ? { x: selection[0] % level.width, y: Math.floor(selection[0] / level.width) } : null;

  return (
    <div className="prop-sections">
      <section className="prop-section">
        <p className="prop-summary">
          {first ? `Cell ${first.x}, ${first.y} · ` : ''}
          {[walls && `${walls} wall`, floors.length && `${floors.length} floor`, empty && `${empty} empty`].filter(Boolean).join(' · ')}
        </p>
        <Field label="Type">
          <Segmented
            value={kind}
            testId="prop-kind"
            options={[
              { value: 'wall', label: 'Wall' },
              { value: 'floor', label: 'Floor' },
              { value: 'empty', label: 'Empty' },
            ]}
            onChange={(v) => {
              if (v === 'empty') {
                const keep = store.getState().selection.cells;
                commands.eraseSelection();
                store.setSelection({ cells: keep });
              } else commands.paintSelection(v);
            }}
          />
        </Field>
      </section>

      {(walls > 0 || floors.length > 0) && (
        <section className="prop-section">
          <h3>Textures</h3>
          <Field label={floors.length && !walls ? 'Step & edge' : 'Wall texture'} hint="Walls use it all over. Raised floors and stairs use it on their sides.">
            <TexturePicker use="wall" value={common(cells.filter((c) => c.kind !== 'empty'), (c) => c.wall)} onChange={(t) => commands.setSelectionTexture('wall', t)} testId="prop-wall-tex" />
          </Field>
          {floors.length > 0 && (
            <>
              <Field label="Floor texture">
                <TexturePicker use="floor" value={common(floors, (c) => c.floor)} onChange={(t) => commands.setSelectionTexture('floor', t)} testId="prop-floor-tex" />
              </Field>
              <Field label="Ceiling texture">
                <TexturePicker use="ceiling" value={common(floors, (c) => c.ceiling)} onChange={(t) => commands.setSelectionTexture('ceiling', t)} testId="prop-ceiling-tex" />
              </Field>
            </>
          )}
        </section>
      )}

      {floors.length > 0 && (
        <section className="prop-section">
          <h3>Height</h3>
          <Field label="Floor height" hint="In height steps. 8 steps make one standard wall. The player can climb 2 steps at a time.">
            <Stepper value={common(floors, (c) => c.floorHeight)} min={-64} max={128} onChange={(v) => commands.setSelectionHeights({ floorHeight: v })} testId="prop-floor-height" />
          </Field>
          <Field label="Ceiling height" hint={`The ceiling must be at least ${PLAYER_HEIGHT} steps above the floor so the player fits.`}>
            <Stepper value={common(floors, (c) => c.ceilingHeight)} min={-58} max={128} onChange={(v) => commands.setSelectionHeights({ ceilingHeight: v })} testId="prop-ceiling-height" />
          </Field>
          <Field label="Light" hint="How bright these cells are in the game. 100% is full brightness.">
            <Slider value={common(floors, (c) => c.light)} min={0} max={100} onChange={(v) => commands.setSelectionLight(v)} testId="prop-light" />
          </Field>
        </section>
      )}

      {floors.length > 0 && (
        <section className="prop-section">
          <h3>Door</h3>
          <Field label="Door">
            <Segmented
              value={allDoors ? 'yes' : doors.length ? null : 'no'}
              testId="prop-door"
              options={[
                { value: 'no', label: 'No door' },
                { value: 'yes', label: 'Door' },
              ]}
              onChange={(v) =>
                commands.setSelectionDoor(v === 'yes' ? { texture: store.getState().brush.door, key: null } : null)
              }
            />
          </Field>
          {doors.length > 0 && (
            <>
              <Field label="Door texture">
                <TexturePicker
                  use="door"
                  value={common(doors, (c) => c.door!.texture)}
                  onChange={(texture) => commands.setSelectionDoor({ texture, key: common(doors, (c) => c.door!.key) ?? null })}
                />
              </Field>
              <Field label="Needs key" stacked hint="A locked door stays shut in the game. Keys to pick up arrive with gameplay in Phase 5.">
                <Segmented<KeyColor | 'none'>
                  value={common(doors, (c) => c.door!.key ?? 'none')}
                  options={[{ value: 'none', label: 'None' }, ...KEY_COLORS.map((k) => ({ value: k, label: <span className={`key-dot ${k}`}>{k[0].toUpperCase() + k.slice(1)}</span> }))]}
                  onChange={(k) =>
                    commands.setSelectionDoor({ texture: common(doors, (c) => c.door!.texture) ?? store.getState().brush.door, key: k === 'none' ? null : k })
                  }
                />
              </Field>
            </>
          )}
        </section>
      )}

      <section className="prop-section">
        <button className="btn btn-block danger-outline" onClick={() => commands.eraseSelection()}>
          <Trash2 size={14} /> Erase selection
        </button>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- things

const DIRS = [
  { a: 270, label: 'N' },
  { a: 315, label: 'NE' },
  { a: 0, label: 'E' },
  { a: 45, label: 'SE' },
  { a: 90, label: 'S' },
  { a: 135, label: 'SW' },
  { a: 180, label: 'W' },
  { a: 225, label: 'NW' },
];

function ThingProps({ thing }: { thing: Thing }) {
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <p className="prop-summary">Where the player begins the map. There is one per map.</p>
        <Field label="Position">
          <span className="prop-readout">
            {thing.x.toFixed(1)}, {thing.y.toFixed(1)}
          </span>
        </Field>
        <Field label="Facing" hint="Which way the player looks when the map starts.">
          <div className="compass" data-testid="compass">
            {DIRS.map((d) => (
              <button
                key={d.a}
                className={`compass-btn${thing.angle === d.a ? ' on' : ''}`}
                style={{ transform: `rotate(${d.a}deg) translate(30px) rotate(${-d.a}deg)` }}
                onClick={() => commands.setThingAngle(thing.id, d.a)}
              >
                {d.label}
              </button>
            ))}
            <span className="compass-needle" style={{ transform: `rotate(${thing.angle}deg)` }} />
          </div>
        </Field>
      </section>
      <section className="prop-section">
        <button
          className="btn btn-block danger-outline"
          onClick={() => {
            store.editFloor('Delete player start', (l) => ({ ...l, things: l.things.filter((t) => t.id !== thing.id) }));
            store.clearSelection();
          }}
        >
          <Trash2 size={14} /> Delete player start
        </button>
      </section>
    </div>
  );
}

/** A weapon or pickup lying on the floor. */
function PickupProps({ thing }: { thing: Thing }) {
  const info = thingInfo(thing.type);
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <SpriteThumb id={info.sprite} size={64} />
          </span>
          <p className="prop-summary">{info.hint} The player picks it up by walking over it.</p>
        </div>
        <Field label="Position" hint="Drag it with the Select tool to move it.">
          <span className="prop-readout" data-testid="prop-thing-pos">
            {thing.x.toFixed(1)}, {thing.y.toFixed(1)}
          </span>
        </Field>
        {info.weapon && (
          <p className="panel-note">Damage, fire rate and ammunition for each weapon become editable in Phase 5.</p>
        )}
      </section>
      <section className="prop-section">
        <button
          className="btn btn-block danger-outline"
          data-testid="prop-thing-delete"
          onClick={() => {
            commands.deleteThing(thing.id);
            store.clearSelection();
          }}
        >
          <Trash2 size={14} /> Delete {info.name.toLowerCase()}
        </button>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- map

function TextInput({ value, onCommit, testId }: { value: string; onCommit: (v: string) => void; testId?: string }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className="text-input"
      value={text}
      data-testid={testId}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => (text.trim() ? text !== value && onCommit(text) : setText(value))}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          setText(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function LevelProps({ level, floor }: { level: Level; floor: Floor }) {
  const project = useEditor((s) => s.project)!;
  const found = findPlayerStart(level);
  const isStart = project.settings.startLevelId === level.id;
  const env = level.environment;
  const range = elevationRange(level, floor.id);
  const multi = level.floors.length > 1;
  let floors = 0;
  let walls = 0;
  let openings = 0;
  for (const c of floor.cells) {
    if (c.kind === 'floor') {
      if (c.floor === OPEN) openings++;
      else floors++;
    } else if (c.kind === 'wall') walls++;
  }
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <p className="prop-summary">Nothing selected. Click a cell with the Select tool (V) to edit it.</p>
        <Field label="Map name">
          <TextInput value={level.name} onCommit={(v) => store.renameLevel(level.id, v)} testId="prop-map-name" />
        </Field>
        <Field label="Size">
          <div className="inline-row">
            <span className="prop-readout">
              {level.width} × {level.height}
            </span>
            <button className="mini-btn" onClick={() => store.openDialog({ kind: 'resize-map' })}>
              Change…
            </button>
          </div>
        </Field>
        <Field label="Start map">
          {isStart ? (
            <span className="prop-readout good">
              <Flag size={12} /> The game starts here
            </span>
          ) : (
            <button className="mini-btn" onClick={() => store.setStartLevel(level.id)}>
              Start the game on this map
            </button>
          )}
        </Field>
        <Field label="Player start">
          {found ? (
            <button
              className="mini-btn"
              onClick={() => {
                store.switchFloor(found.floor.id);
                store.setSelection({ things: [found.thing.id] });
                store.centerOn(Math.floor(found.thing.x), Math.floor(found.thing.y));
              }}
            >
              {multi && found.floor.id !== floor.id ? `Show it (${found.floor.name})` : 'Show it'}
            </button>
          ) : (
            <button className="mini-btn warn" onClick={() => store.setTool('start')}>
              Place one (P)
            </button>
          )}
        </Field>
      </section>
      <section className="prop-section" data-testid="floor-props">
        <h3>
          This floor{multi ? ` (${level.floors.indexOf(floor) + 1} of ${level.floors.length})` : ''}
        </h3>
        <Field label="Floor name">
          <TextInput value={floor.name} onCommit={(v) => store.renameFloor(floor.id, v)} testId="prop-floor-name" />
        </Field>
        <Field label="Height" hint="How high this whole floor sits, in height steps (8 steps = one wall). Everything on it moves too.">
          <Stepper
            value={floor.elevation}
            min={range.min}
            max={range.max}
            onChange={(v) => store.setFloorElevation(floor.id, v)}
          />
        </Field>
        <p className="prop-stats">
          {floors} floor cells · {walls} wall cells
          {openings ? ` · ${openings} opening${openings === 1 ? '' : 's'}` : ''} · {floor.things.length} object
          {floor.things.length === 1 ? '' : 's'}
        </p>
      </section>
      <section className="prop-section" data-testid="atmosphere">
        <h3>Atmosphere</h3>
        <Field plain label="Rain" hint="Rain falls wherever the ceiling is open to the sky. Players can still turn it off in the game's pause menu.">
          <Toggle checked={env.rain} onChange={(rain) => store.setEnvironment({ rain })} label={env.rain ? 'On' : 'Off'} testId="prop-rain" />
        </Field>
        <Field label="Fog" hint="How quickly distant things fade into the fog colour.">
          <Slider value={env.fogDensity} min={0} max={100} onChange={(fogDensity) => store.setEnvironment({ fogDensity })} testId="prop-fog" />
        </Field>
        <Field label="Darkness" hint="How dark unlit places are. Higher means brighter shadows.">
          <Slider value={env.ambientLight} min={0} max={100} onChange={(ambientLight) => store.setEnvironment({ ambientLight })} testId="prop-ambient" />
        </Field>
      </section>
      <section className="prop-section">
        <h3>Game</h3>
        <Field label="Game title" hint="Shown on the title screen of the exported game.">
          <TextInput value={project.settings.title} onCommit={(v) => store.setGameTitle(v.trim())} testId="prop-game-title" />
        </Field>
        <Field plain label="Players can jump" hint="Jumping uses Space or V. A full jump needs a ceiling at least 10 steps high; in lower rooms the player bumps their head. The map checker still only counts places the player can walk to.">
          <Toggle
            checked={project.settings.allowJump}
            onChange={(on) => store.setAllowJump(on)}
            label={project.settings.allowJump ? 'On' : 'Off'}
            testId="prop-allow-jump"
          />
        </Field>
      </section>
    </div>
  );
}
