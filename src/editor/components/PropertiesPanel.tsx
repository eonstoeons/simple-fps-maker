/** Right panel: settings for whatever is selected, or for the map when nothing is. */
import { SKIES, SKY_IDS, skyGradient } from '../../project/skies';
import { ChevronRight, Flag, Music, Pause, Play, Settings2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  HAZARD_KINDS,
  KEY_COLORS,
  LIGHT_FX,
  OPEN,
  PLAYER_HEIGHT,
  WADE_DEPTH,
  WATER_COLORS,
  type Cell,
  type Floor,
  type HazardKind,
  type KeyColor,
  type Level,
  type LightFx,
  type WaterColor,
} from '../../project/types';
import { CURRENT_DIRECTIONS, WATER_LOOKS } from '../../project/water';
import { HAZARDS, LIGHT_FX_NAMES, floorHazard } from '../../project/powers';
import { thingInfo } from '../../project/things';
import { MATCH_MODES, MODE_NAMES, mapModes } from '../../project/multiplayer';
import { ThingBody } from './ThingProps';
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
    body = <ThingBody thing={thing} />;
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
          <button
            className="mini-btn props-map"
            data-tip="Clear the selection and show this map's settings (Esc)"
            data-testid="props-map"
            onClick={() => store.clearSelection()}
          >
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
            <TexturePicker
              use="wall"
              value={common(
                cells.filter((c) => c.kind !== 'empty'),
                (c) => c.wall,
              )}
              onChange={(t) => commands.setSelectionTexture('wall', t)}
              testId="prop-wall-tex"
            />
          </Field>
          {floors.length > 0 && (
            <>
              <Field label="Floor texture">
                <TexturePicker
                  use="floor"
                  value={common(floors, (c) => c.floor)}
                  onChange={(t) => commands.setSelectionTexture('floor', t)}
                  testId="prop-floor-tex"
                />
              </Field>
              <Field label="Ceiling texture">
                <TexturePicker
                  use="ceiling"
                  value={common(floors, (c) => c.ceiling)}
                  onChange={(t) => commands.setSelectionTexture('ceiling', t)}
                  testId="prop-ceiling-tex"
                />
              </Field>
            </>
          )}
        </section>
      )}

      {floors.length > 0 && (
        <section className="prop-section">
          <h3>Height</h3>
          <Field label="Floor height" hint="In height steps. 8 steps make one standard wall. The player can climb 2 steps at a time.">
            <Stepper
              value={common(floors, (c) => c.floorHeight)}
              min={-64}
              max={128}
              onChange={(v) => commands.setSelectionHeights({ floorHeight: v })}
              testId="prop-floor-height"
            />
          </Field>
          <Field label="Ceiling height" hint={`The ceiling must be at least ${PLAYER_HEIGHT} steps above the floor so the player fits.`}>
            <Stepper
              value={common(floors, (c) => c.ceilingHeight)}
              min={-58}
              max={128}
              onChange={(v) => commands.setSelectionHeights({ ceilingHeight: v })}
              testId="prop-ceiling-height"
            />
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
              onChange={(v) => commands.setSelectionDoor(v === 'yes' ? { texture: store.getState().brush.door, key: null } : null)}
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
              <Field
                label="Needs key"
                stacked
                hint="A locked door opens only for a player carrying that key. Place the key somewhere the player can reach first."
              >
                <Segmented<KeyColor | 'none'>
                  value={common(doors, (c) => c.door!.key ?? 'none')}
                  options={[
                    { value: 'none', label: 'None' },
                    ...KEY_COLORS.map((k) => ({ value: k, label: <span className={`key-dot ${k}`}>{k[0].toUpperCase() + k.slice(1)}</span> })),
                  ]}
                  onChange={(k) =>
                    commands.setSelectionDoor({ texture: common(doors, (c) => c.door!.texture) ?? store.getState().brush.door, key: k === 'none' ? null : k })
                  }
                />
              </Field>
              <Field
                plain
                label="Opens only with a switch"
                hint="The player cannot open it by hand. Link it to a switch or button: select the switch and press Pick doors on the map."
              >
                <Toggle
                  checked={common(doors, (c) => !!c.door!.remote) === true}
                  onChange={(remote) =>
                    commands.setSelectionDoor({
                      texture: common(doors, (c) => c.door!.texture) ?? store.getState().brush.door,
                      key: common(doors, (c) => c.door!.key) ?? null,
                      remote,
                    })
                  }
                  label={common(doors, (c) => !!c.door!.remote) === null ? 'Mixed' : common(doors, (c) => !!c.door!.remote) ? 'Yes' : 'No'}
                  testId="prop-door-remote"
                />
              </Field>
            </>
          )}
        </section>
      )}

      {floors.length > 0 && <SpecialProps floors={floors} />}
      {floors.some((c) => !c.door && !c.window && !c.lift) && <WaterProps floors={floors.filter((c) => !c.door && !c.window && !c.lift)} />}

      <section className="prop-section">
        <button className="btn btn-block danger-outline" onClick={() => commands.eraseSelection()}>
          <Trash2 size={14} /> Erase selection
        </button>
      </section>
    </div>
  );
}

/** Lifts, secret areas, floors that hurt and light effects. */
function SpecialProps({ floors }: { floors: Cell[] }) {
  const liftable = floors.filter((c) => !c.door && !c.window);
  const lifts = floors.filter((c) => c.lift);
  const allLifts = liftable.length > 0 && lifts.length === liftable.length;
  const secret = common(floors, (c) => !!c.secret);
  const hazard = common(floors, (c) => floorHazard(c) ?? 'none');
  const fx = common(floors, (c) => c.lightFx ?? 'none');
  const rest = common(lifts, (c) => c.floorHeight);
  return (
    <section className="prop-section" data-testid="prop-special">
      <h3>Special</h3>
      <Field
        plain
        label="Lift"
        hint="A floor that moves up or down. Players use it with E while standing on it or facing it. A switch or button can call it too: select the switch, press Pick on the map and click the lift."
      >
        <Toggle
          checked={allLifts}
          onChange={(on) => commands.setSelectionLift(on ? {} : null)}
          label={allLifts ? 'Yes' : lifts.length ? 'Some' : 'No'}
          testId="prop-lift"
        />
      </Field>
      {lifts.length > 0 && (
        <>
          <Field
            label="Goes to height"
            hint={`The other end of its trip, in height steps like Floor height. It rests at the floor height${rest !== null ? ` (${rest})` : ''}.`}
          >
            <Stepper value={common(lifts, (c) => c.lift!.to)} min={-64} max={128} onChange={(to) => commands.setSelectionLift({ to })} testId="prop-lift-to" />
          </Field>
          <Field label="Waits" hint="Seconds it stays at the other end before it comes back. A switch that is on keeps it there.">
            <Stepper
              value={common(lifts, (c) => c.lift!.wait)}
              min={0}
              max={60}
              onChange={(wait) => commands.setSelectionLift({ wait })}
              testId="prop-lift-wait"
              suffix="s"
            />
          </Field>
          <Field label="Speed" hint="Height steps per second. 16 is two walls a second.">
            <Stepper
              value={common(lifts, (c) => c.lift!.speed)}
              min={1}
              max={64}
              onChange={(speed) => commands.setSelectionLift({ speed })}
              testId="prop-lift-speed"
            />
          </Field>
          <Field plain label="Goes when stepped on" hint="Off: the player presses E to send it.">
            <Toggle
              checked={common(lifts, (c) => !!c.lift!.touch) === true}
              onChange={(touch) => commands.setSelectionLift({ touch })}
              label={common(lifts, (c) => !!c.lift!.touch) ? 'Yes' : 'No'}
              testId="prop-lift-touch"
            />
          </Field>
        </>
      )}
      <Field plain label="Secret area" hint="Players find it by stepping in. Secrets are counted on the score screen. Joined secret cells count as one secret.">
        <Toggle
          checked={secret === true}
          onChange={(on) => commands.setSelectionSecret(on)}
          label={secret === null ? 'Mixed' : secret ? 'Yes' : 'No'}
          testId="prop-secret"
        />
      </Field>
      <Field
        label="Floor hurts"
        stacked
        hint="Slime, acid and lava hurt whoever stands on them, every second. Painting a lava, acid or slime floor texture makes it hurt by itself; No makes it harmless. How much it hurts is set in Game settings, Power-ups. The hazard suit protects."
      >
        <Segmented<HazardKind | 'none'>
          value={hazard}
          testId="prop-hazard"
          options={[
            { value: 'none', label: 'No' },
            ...HAZARD_KINDS.map((k) => ({ value: k, label: HAZARDS.find((h) => h.id === k)!.name, tip: HAZARDS.find((h) => h.id === k)!.hint })),
          ]}
          onChange={(k) => commands.setSelectionHazard(k === 'none' ? null : k)}
        />
      </Field>
      <Field
        label="Light effect"
        stacked
        hint="The light in these cells flickers, pulses, strobes or dances like firelight. Lights near each other move together."
      >
        <Segmented<LightFx | 'none'>
          value={fx}
          testId="prop-light-fx"
          options={[{ value: 'none', label: 'Steady' }, ...LIGHT_FX.map((f) => ({ value: f, label: LIGHT_FX_NAMES[f] }))]}
          onChange={(f) => commands.setSelectionLightFx(f === 'none' ? null : f)}
        />
      </Field>
    </section>
  );
}

/** Water over the selected floors: how deep, its colour, a current, whether it hurts, and whether bodies sink. */
function WaterProps({ floors }: { floors: Cell[] }) {
  const wet = floors.filter((c) => c.water);
  const kind = common(floors, (c) => (!c.water ? 'none' : c.water.depth > WADE_DEPTH ? 'deep' : 'shallow'));
  const current = common(wet, (c) => c.water!.current?.angle ?? -1);
  const speed = common(wet, (c) => c.water!.current?.speed ?? 0);
  const hasCurrent = wet.some((c) => c.water!.current);
  const sink = common(wet, (c) => !!c.water!.sink);
  return (
    <section className="prop-section" data-testid="prop-water">
      <h3>Water</h3>
      <Field
        label="Water"
        stacked
        hint="Shallow water is waded through: it slows the player and splashes. Deep water is swum in: Space (or Jump) swims up, C swims down, and the player has to come up for air. Adding water digs the floor down, so the top of the water is where the floor was; Dry fills it back in."
      >
        <Segmented<'none' | 'shallow' | 'deep'>
          value={kind}
          testId="prop-water-kind"
          options={[
            { value: 'none', label: 'Dry' },
            { value: 'shallow', label: 'Shallow', tip: 'Up to half a wall deep: wading' },
            { value: 'deep', label: 'Deep', tip: 'Two walls deep: swimming' },
          ]}
          onChange={(k) => commands.setSelectionWater(k === 'none' ? null : { depth: k })}
        />
      </Field>
      {wet.length > 0 && (
        <>
          <Field
            label="Depth"
            hint={`How far down the bottom is, in height steps (a wall is 8). ${WADE_DEPTH} or less is waded through, deeper is swum in. The top of the water stays put; the floor moves. A ceiling below the top of the water makes an underwater passage.`}
          >
            <Stepper
              value={common(wet, (c) => c.water!.depth)}
              min={1}
              max={64}
              onChange={(depth) => commands.setSelectionWater({ depth })}
              testId="prop-water-depth"
            />
          </Field>
          <Field label="Colour" stacked hint="Murky, sewer and blood water are harder to see through underwater.">
            <Segmented<WaterColor>
              value={common(wet, (c) => c.water!.color)}
              testId="prop-water-color"
              options={WATER_COLORS.map((k) => ({ value: k, label: WATER_LOOKS[k].name }))}
              onChange={(color) => commands.setSelectionWater({ color })}
            />
          </Field>
          <Field label="Hurts" stacked hint="The water burns like this floor hazard while the player is in it. The hazard suit protects.">
            <Segmented<HazardKind | 'none'>
              value={common(wet, (c) => c.water!.hazard ?? 'none')}
              testId="prop-water-hazard"
              options={[{ value: 'none', label: 'No' }, ...HAZARD_KINDS.map((k) => ({ value: k, label: HAZARDS.find((h) => h.id === k)!.name }))]}
              onChange={(k) => commands.setSelectionWater({ hazard: k === 'none' ? null : k })}
            />
          </Field>
          <Field label="Current" stacked hint="The water pushes whoever is in it this way (north is the top of the map).">
            <Segmented<number>
              value={current}
              testId="prop-water-current"
              options={[{ value: -1, label: 'None' }, ...CURRENT_DIRECTIONS.map((d) => ({ value: d.angle, label: d.name }))]}
              onChange={(angle) => commands.setSelectionWater({ current: angle < 0 ? null : { angle, speed: speed || 2 } })}
            />
          </Field>
          {hasCurrent && (
            <Field label="Current speed" hint="Cells per second. Walking is about 4.">
              <Stepper
                value={speed}
                min={0.5}
                max={8}
                step={0.5}
                onChange={(v) => commands.setSelectionWater({ current: { angle: current !== null && current >= 0 ? current : 0, speed: v } })}
                testId="prop-water-current-speed"
              />
            </Field>
          )}
          <Field plain label="Bodies and items" hint="Float at the top of deep water, or sink to the bottom.">
            <Toggle
              checked={sink === true}
              onChange={(on) => commands.setSelectionWater({ sink: on })}
              label={sink === null ? 'Mixed' : sink ? 'Sink' : 'Float'}
              testId="prop-water-sink"
            />
          </Field>
        </>
      )}
    </section>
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
        <h3>This floor{multi ? ` (${level.floors.indexOf(floor) + 1} of ${level.floors.length})` : ''}</h3>
        <Field label="Floor name">
          <TextInput value={floor.name} onCommit={(v) => store.renameFloor(floor.id, v)} testId="prop-floor-name" />
        </Field>
        <Field label="Height" hint="How high this whole floor sits, in height steps (8 steps = one wall). Everything on it moves too.">
          <Stepper value={floor.elevation} min={range.min} max={range.max} onChange={(v) => store.setFloorElevation(floor.id, v)} />
        </Field>
        <p className="prop-stats">
          {floors} floor cells · {walls} wall cells
          {openings ? ` · ${openings} opening${openings === 1 ? '' : 's'}` : ''} · {floor.things.length} object
          {floor.things.length === 1 ? '' : 's'}
        </p>
      </section>
      <section className="prop-section" data-testid="atmosphere">
        <h3>Atmosphere</h3>
        <Field
          plain
          label="Sky"
          hint="What players see where the ceiling is open to the sky, and how brightly it lights those places. The fog colour changes to suit it."
        >
          <div className="sky-picks" role="radiogroup" aria-label="Sky" data-testid="prop-sky">
            {SKY_IDS.map((id) => (
              <button
                key={id}
                role="radio"
                aria-checked={env.sky === id}
                aria-label={SKIES[id].name}
                className={`sky-pick${env.sky === id ? ' on' : ''}`}
                data-tip={SKIES[id].hint}
                data-testid={`prop-sky-${id}`}
                onClick={() => store.setSky(id)}
              >
                <span className="sky-swatch" style={{ background: skyGradient(id) }} />
                <span>{SKIES[id].name}</span>
              </button>
            ))}
          </div>
        </Field>
        <Field plain label="Rain" hint="Rain falls wherever the ceiling is open to the sky. Players can still turn it off in the game's pause menu.">
          <Toggle checked={env.rain} onChange={(rain) => store.setEnvironment({ rain })} label={env.rain ? 'On' : 'Off'} testId="prop-rain" />
        </Field>
        <Field
          label="Music"
          hint="Played over and over while this map is played. Pick one of the built-in tunes or make your own with Music…, or import a sound in My files."
        >
          <div className="music-field">
            <div className="music-pick">
              <select
                className="select"
                value={env.music ?? ''}
                data-testid="prop-music"
                onChange={(e) => {
                  if (e.target.value === '+import') {
                    store.setSidebarTab('library');
                    return;
                  }
                  if (e.target.value === '+make') {
                    store.openDialog({ kind: 'music' });
                    return;
                  }
                  store.setMusic(e.target.value || null);
                }}
              >
                <option value="">No music</option>
                {project.assets
                  .filter((a) => a.kind === 'sound' || a.kind === 'music')
                  .map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                {env.music && !project.assets.some((a) => a.id === env.music) && <option value={env.music}>Missing sound</option>}
                <option value="+make">Pick or make a tune…</option>
                <option value="+import">Import a sound…</option>
              </select>
              {env.music && project.assets.some((a) => a.id === env.music) && <MusicListen id={env.music} />}
            </div>
            <button
              className="btn btn-small music-browse"
              data-tip="Listen to the built-in tunes, or make your own"
              data-testid="prop-music-browse"
              onClick={() => store.openDialog({ kind: 'music' })}
            >
              <Music size={14} /> Music…
            </button>
          </div>
        </Field>
        <Field label="Fog" hint="How quickly distant things fade into the fog colour.">
          <Slider value={env.fogDensity} min={0} max={100} onChange={(fogDensity) => store.setEnvironment({ fogDensity })} testId="prop-fog" />
        </Field>
        <Field label="Darkness" hint="How dark unlit places are. Higher means brighter shadows.">
          <Slider value={env.ambientLight} min={0} max={100} onChange={(ambientLight) => store.setEnvironment({ ambientLight })} testId="prop-ambient" />
        </Field>
      </section>
      {project.settings.multiplayer.enabled && (
        <section className="prop-section" data-testid="prop-map-modes">
          <h3>Multiplayer</h3>
          <Field
            label="Can be played in"
            stacked
            hint="Which multiplayer modes offer this map. Starts and horde entries are in the Multiplayer tab of the library."
          >
            <div className="chip-row">
              {MATCH_MODES.map((m) => {
                const modes = mapModes(level);
                return (
                  <label key={m} className={`chip${modes[m] ? ' on' : ''}`}>
                    <input
                      type="checkbox"
                      checked={modes[m]}
                      data-testid={`prop-map-mode-${m}`}
                      onChange={(e) => store.setMapModes({ ...modes, [m]: e.target.checked })}
                    />
                    {MODE_NAMES[m]}
                  </label>
                );
              })}
            </div>
          </Field>
        </section>
      )}
      <section className="prop-section">
        <h3>Game</h3>
        <Field label="Game title" hint="Shown on the title screen of the exported game.">
          <TextInput value={project.settings.title} onCommit={(v) => store.setGameTitle(v.trim())} testId="prop-game-title" />
        </Field>
        <Field
          plain
          label="Players can jump"
          hint="Jumping uses Space or V. A full jump needs a ceiling at least 10 steps high; in lower rooms the player bumps their head. The map checker still only counts places the player can walk to."
        >
          <Toggle
            checked={project.settings.allowJump}
            onChange={(on) => store.setAllowJump(on)}
            label={project.settings.allowJump ? 'On' : 'Off'}
            testId="prop-allow-jump"
          />
        </Field>
        <button className="btn btn-block" data-testid="open-game-settings" onClick={() => store.openDialog({ kind: 'game-settings' })}>
          <Settings2 size={14} /> Difficulty, weapons and enemies…
        </button>
      </section>
    </div>
  );
}

/** Listen to the map's music in the editor. */
function MusicListen({ id }: { id: string }) {
  const playing = useEditor((s) => s.previewing === id);
  return (
    <button
      className={`icon-btn${playing ? ' on' : ''}`}
      aria-label={playing ? 'Stop' : 'Listen'}
      data-tip={playing ? 'Stop' : 'Listen'}
      data-testid="prop-music-play"
      onClick={() => store.previewSound(id)}
    >
      {playing ? <Pause size={14} /> : <Play size={14} />}
    </button>
  );
}
