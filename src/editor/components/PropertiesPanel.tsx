/** Right panel: settings for whatever is selected, or for the map when nothing is. */
import { SKIES, SKY_IDS, skyGradient } from '../../project/skies';
import { ChevronRight, Flag, Music, Pause, Play, Settings2, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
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
import { NPC_CREATURES, creatureHint, creatureOf, npcCreature, thingInfo } from '../../project/things';
import { CREATURE_GROUPS } from '../../assets/creatures';
import { PROP_LIST, getProp, type Creature, type Prop } from '../../assets/library';
import { LIMITS, enemySettingsOf, isFriendly } from '../../project/rules';
import { WEATHER_KINDS, WEATHER_NAMES, type AssetMeta, type EnemySettings, type Thing, type WeatherKind } from '../../project/types';
import { MapTypesSection } from './MapTypesSection';
import { MapSoundSection } from './EnvAudioPanel';
import { AppearsInModes, AppearsOn, Compass, DeleteButton, FriendlyToggle, HiddenToggle, Position, ThingBody } from './ThingProps';
import { LibThumb } from './Sidebar';
import { elevationRange, findPlayerStart } from '../../project/maps';
import { commands, selectedStep } from '../commands';
import { deleteHere } from '../view3d/build';
import { floorStairs, stairsJoin, type StairRun } from '../../project/stairs';
import { store, useEditor } from '../store';
import type { Brush } from '../types';
import { Field, Segmented, Slider, Stepper, Toggle, escPutsBack, useBoxText } from './controls';
import { TexturePicker } from './TexturePicker';
import { StairsEdit } from './StairsEdit';
import { ConversationEditor, TalkerName } from './ConversationEditor';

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
    // STY-58: one made friendly is no boss (no boss bar: see isBossThing), so its title does not say "(boss)".
    if (isFriendly(thing)) title = `${title.replace(/ (boss)$/, '')} (friendly)`;
    const creature = creatureOf(thing.type);
    const prop = thing.type === 'decoration' && typeof thing.props.art === 'string' ? getProp(thing.props.art) : undefined;
    if (creature) body = <CreatureProps thing={thing} creature={creature} />;
    else if (prop) {
      title = prop.name;
      body = <PropProps thing={thing} prop={prop} />;
    } else if (thing.type === 'npc')
      body = (
        <>
          <ThingBody thing={thing} />
          <NpcLook thing={thing} />
        </>
      );
    else body = <ThingBody thing={thing} />;
  } else if (cells.length) {
    const stairs = selectedStairs(level, selection.cells);
    const step = stairs ? null : selectedStep(level, selection.cells);
    title = stairs ? 'Stairs' : step ? 'Step' : cells.length === 1 ? 'Cell' : `${cells.length} Cells`;
    body = (
      <>
        {stairs && <StairsProps map={map} floor={level} run={stairs} />}
        {step && <StepProps floor={level} step={step} />}
        <CellProps cells={cells} level={level} />
      </>
    );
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

/** The staircase the selection is, exactly (a click on stairs selects all of them), or null. */
function selectedStairs(floor: Floor, cells: readonly number[]): StairRun | null {
  if (!cells.length) return null;
  const { runs, of } = floorStairs(floor);
  const r = of[cells[0]];
  if (r < 0 || runs[r].cells.length !== cells.length || !cells.every((i) => of[i] === r)) return null;
  return runs[r];
}

/** "Stairs: 8 steps, height 0 → 8", with Remove stairs and Turn around. */
function StairsProps({ map, floor, run }: { map: Level; floor: Floor; run: StairRun }) {
  const f = map.floors.indexOf(floor);
  const at = { x: run.cells[0] % floor.width, y: Math.floor(run.cells[0] / floor.width) };
  const joins = stairsJoin(map, f, run);
  return (
    <div className="prop-sections">
      <section className="prop-section" data-testid="stairs-props">
        <p className="prop-summary" data-testid="stairs-summary">
          Stairs: {run.steps} step{run.steps === 1 ? '' : 's'}, height {run.bottom} → {run.top}
        </p>
        <div className="prop-row-buttons">
          <button
            className="btn"
            data-testid="stairs-remove"
            data-tip={`Back to plain floor at height ${run.base}, the floor the stairs start from. Undo brings them back.`}
            onClick={() => commands.removeStairs(at, f)}
          >
            Remove stairs
          </button>
          <button
            className="btn"
            data-testid="stairs-turn"
            disabled={joins}
            data-tip={joins ? 'These stairs join two places at different heights: turned around they would reach neither.' : 'Climb the other way'}
            onClick={() => commands.turnStairs(at)}
          >
            Turn around
          </button>
        </div>
      </section>
      <StairsEdit map={map} floor={floor} run={run} />
    </div>
  );
}

/** One step of a staircase (a second click on the stairs): "Step 3 of 8", Raise, Lower, Delete step, Add step after, Whole staircase. */
function StepProps({ floor, step }: { floor: Floor; step: NonNullable<ReturnType<typeof selectedStep>> }) {
  const h = floor.cells[step.row[0]].floorHeight;
  const top = step.n === step.of;
  const W = floor.width;
  // In front of the top step, along the stairs (where the next step goes).
  const ahead = (() => {
    const i = step.row[0];
    const u = step.run.axis === 'x' ? step.run.climb : step.run.climb * W;
    return { x: (i + u) % W, y: Math.floor((i + u) / W) };
  })();
  const pickAll = () => store.setSelection({ cells: step.run.cells });
  return (
    <div className="prop-sections">
      <section className="prop-section" data-testid="step-props">
        <p className="prop-summary" data-testid="step-summary">
          Step {step.n} of {step.of}, height {h}
        </p>
        <div className="prop-row-buttons">
          <button className="btn btn-small" data-testid="step-raise" data-tip="One height step up. Ctrl+Z puts it back." onClick={() => commands.moveStep(1)}>
            Raise
          </button>
          <button
            className="btn btn-small"
            data-testid="step-lower"
            data-tip="One height step down. Ctrl+Z puts it back."
            onClick={() => commands.moveStep(-1)}
          >
            Lower
          </button>
          <button
            className="btn btn-small"
            data-testid="step-delete"
            data-tip={
              step.n === 1 || top
                ? 'Take this step out: the stairs are one step shorter. Ctrl+Z puts it back.'
                : 'Take this step out: it leaves a gap in the stairs (the map check offers to put it back). Ctrl+Z puts it back.'
            }
            onClick={() => commands.deleteStep()}
          >
            Delete step
          </button>
          <button
            className="btn btn-small"
            data-testid="step-add-after"
            disabled={!top}
            data-tip={top ? 'The next step, one higher, in front of this one.' : 'Steps go on from the top step: select it to add the next one.'}
            onClick={() => {
              // Added: the new top step is selected (Add step after again goes on from it).
              if (!commands.addSteps(ahead, ahead, { hand: true })) return;
              store.setSelection({ cells: [] });
              commands.selectStairs(ahead);
              commands.selectStairs(ahead);
            }}
          >
            Add step after
          </button>
          <button className="btn btn-small" data-testid="step-whole" data-tip="Select the whole staircase again." onClick={pickAll}>
            Whole staircase
          </button>
        </div>
      </section>
    </div>
  );
}

/**
 * ARCH-2: under a locked door's key, whether that key is on the map (any floor), and a button that takes the Place Object
 * tool with that key in hand. A key given by the story (a person, an event) counts too, as the map check says.
 */
function KeyNote({ color }: { color: KeyColor | null }) {
  const level = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId) ?? null);
  if (!color || !level) return null;
  const name = color[0].toUpperCase() + color.slice(1);
  const onMap = level.floors.some((f) => f.things.some((t) => t.type === `key_${color}`));
  const place = () => {
    store.setBrush({ thing: `key_${color}` as Brush['thing'] });
    store.setTool('thing');
    store.log('info', `Click the map where the ${color} key goes: somewhere the player reaches before this door.`, true);
  };
  return (
    <div className="prop-row" data-testid="prop-door-keynote">
      <p className="prop-summary">
        {onMap ? `The ${color} key is on this map.` : `No ${color} key on this map yet (unless the story gives one): the player can't open this door.`}
      </p>
      <button type="button" className="btn btn-small" data-testid="prop-door-place-key" onClick={place}>
        {onMap ? `Place another ${name.toLowerCase()} key` : `Place the ${color} key`}
      </button>
    </div>
  );
}

function CellProps({ cells, level }: { cells: Cell[]; level: Floor }) {
  const walls = cells.filter((c) => c.kind === 'wall').length;
  const floors = cells.filter((c) => c.kind === 'floor');
  const empty = cells.length - walls - floors.length;
  const kind = common(cells, (c) => c.kind);
  const doors = floors.filter((c) => c.door);
  const allDoors = floors.length > 0 && doors.length === floors.length;
  // ARCH-2 (owner, 2026-12-09: "when you pick a door you need the option to add a keycard … the layout is a bit
  // confusing"): a door selected shows what a door has (its look, the key that locks it, a switch) straight after the
  // cell's type, not below the textures, heights and light; a selection with other cells keeps it where it was.
  const doorOnly = doors.length > 0 && allDoors && walls === 0 && empty === 0;
  const doorSection = floors.length > 0 && (
    <section className="prop-section" data-testid="prop-door-section">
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
            label="Locked with"
            stacked
            hint="A locked door opens only for a player carrying that key (a keycard in some looks). None: anyone can open it."
          >
            <Segmented<KeyColor | 'none'>
              testId="prop-door-key"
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
          <KeyNote color={common(doors, (c) => c.door!.key ?? null)} />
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
  );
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

      {doorOnly && doorSection}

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
              <div className="prop-row-buttons">
                <button
                  className="btn btn-small"
                  data-testid="prop-restyle"
                  data-tip="Give the selected rooms a room style's floor, ceiling and walls"
                  onClick={() => store.openDialog({ kind: 'restyle-rooms' })}
                >
                  Restyle rooms…
                </button>
                <button
                  className="btn btn-small"
                  data-testid="prop-reset-textures"
                  data-tip="Put the floor, ceiling and walls of the selected rooms back to the textures a new room gets"
                  onClick={() => commands.resetRoomTextures()}
                >
                  Reset to default
                </button>
              </div>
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
              onStep={(d) => commands.shiftSelectionFloors(d)}
              testId="prop-floor-height"
            />
          </Field>
          <Field label="Ceiling height" hint={`The ceiling must be at least ${PLAYER_HEIGHT} steps above the floor so the player fits.`}>
            <Stepper
              value={common(floors, (c) => c.ceilingHeight)}
              min={-58}
              max={128}
              onChange={(v) => commands.setSelectionHeights({ ceilingHeight: v })}
              onStep={(d) => commands.shiftSelectionCeilings(d)}
              testId="prop-ceiling-height"
            />
          </Field>
          <Field label="Light" hint="How bright these cells are in the game. 100% is full brightness.">
            <Slider value={common(floors, (c) => c.light)} min={0} max={100} onChange={(v) => commands.setSelectionLight(v)} testId="prop-light" />
          </Field>
        </section>
      )}

      {!doorOnly && doorSection}

      {floors.length > 0 && <SpecialProps floors={floors} />}
      {floors.some((c) => !c.door && !c.window && !c.lift) && <WaterProps floors={floors.filter((c) => !c.door && !c.window && !c.lift)} />}

      <section className="prop-section">
        <button className="btn btn-block danger-outline" onClick={() => deleteHere()}>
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
  const [text, setText, ref] = useBoxText(value);
  // Esc puts the old name back: the blur it causes must not keep what was typed.
  const cancelled = useRef(false);
  return (
    <input
      ref={ref as RefObject<HTMLInputElement>}
      className="text-input"
      value={text}
      data-testid={testId}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (cancelled.current) {
          cancelled.current = false;
          setText(value);
          return;
        }
        if (text.trim()) {
          if (text !== value) onCommit(text);
        } else setText(value);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
        if (e.key === 'Escape') {
          cancelled.current = true;
          setText(value);
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

/**
 * The map's own sky picture instead of the drawn sky: the project's sky pictures (the Asset Studio makes them) and any
 * wide picture (twice as wide as tall, or more). The light still comes from the sky chosen above.
 */
function SkyPictureField({ env, assets }: { env: Level['environment']; assets: readonly AssetMeta[] }) {
  const skies = assets.filter((a) => a.kind === 'sky');
  const wide = assets.filter((a) => (a.kind === 'texture' || a.kind === 'sprite') && !a.sheet && (a.width ?? 0) >= (a.height ?? 1) * 2);
  const gone = !!env.skyPicture && !assets.some((a) => a.id === env.skyPicture);
  return (
    <Field
      label="Sky picture"
      hint="A picture all the way round instead of the drawn sky, its horizon about two thirds of the way down (make one in the Asset Studio: Skies). The light under the open sky still comes from the sky above."
    >
      <select
        className="select"
        value={env.skyPicture ?? ''}
        onChange={(e) => store.setEnvironment({ skyPicture: e.target.value || undefined })}
        data-testid="prop-sky-picture"
        aria-label="Sky picture"
      >
        <option value="">None: the drawn sky</option>
        {skies.length > 0 && (
          <optgroup label="Sky pictures">
            {skies.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </optgroup>
        )}
        {wide.length > 0 && (
          <optgroup label="Wide pictures">
            {wide.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </optgroup>
        )}
        {gone && <option value={env.skyPicture}>(a picture no longer in the project)</option>}
      </select>
      {gone && <p className="panel-note">That picture is no longer in the project: the drawn sky shows.</p>}
    </Field>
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
        <SkyPictureField env={env} assets={project.assets} />
        <Field plain label="Rain" hint="Rain falls wherever the ceiling is open to the sky. Players can still turn it off in the game's pause menu.">
          <Toggle checked={env.rain} onChange={(rain) => store.setEnvironment({ rain })} label={env.rain ? 'On' : 'Off'} testId="prop-rain" />
        </Field>
        <Field
          label="Weather"
          hint={`${WEATHER_NAMES[env.weather ?? 'none'].hint} Weather shows wherever the ceiling is open to the sky, like the rain; a storm brings the rain with it.`}
        >
          <select
            className="select"
            value={env.weather ?? 'none'}
            data-testid="prop-weather"
            onChange={(e) => {
              const weather = e.target.value as WeatherKind;
              store.setEnvironment(weather === 'none' ? { weather: undefined } : { weather, ...(weather === 'storm' ? { rain: true } : {}) });
            }}
          >
            {WEATHER_KINDS.map((k) => (
              <option key={k} value={k}>
                {WEATHER_NAMES[k].name}
              </option>
            ))}
          </select>
        </Field>
        {env.weather && (
          <Field label="Strength" hint="How much weather: a few flakes or a whiteout, a distant storm or one right overhead.">
            <Slider
              value={env.weatherStrength ?? 50}
              min={0}
              max={100}
              onChange={(weatherStrength) => store.setEnvironment({ weatherStrength })}
              testId="prop-weather-strength"
            />
          </Field>
        )}
        <Field
          label="Music"
          hint="Played over and over while this map is played. Pick one of the built-in tunes or make your own with Music…, or import a sound in Files / Creation Studio."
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
      <MapSoundSection level={level} project={project} />
      <MapTypesSection level={level} project={project} />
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

// ---------------------------------------------------------------- library creatures, props and people

const TEMPER_TEXT: Record<Creature['temper'], string> = {
  hostile: 'It attacks the player on sight.',
  defensive: 'It leaves the player alone until it is hurt or crowded, then fights.',
  skittish: 'It runs from the player and from gunfire.',
  passive: 'It wanders and grazes, and runs when hurt. It does not count as an enemy.',
  friendly: 'It never attacks. It does not count as an enemy.',
};

/** One of a placed creature's numbers: empty means it uses the Game settings number. */
function CreatureNumber({
  thing,
  field,
  label,
  hint,
  base,
  step,
}: {
  thing: Thing;
  field: keyof EnemySettings;
  label: string;
  hint: string;
  base: number;
  step: number;
}) {
  const own = typeof thing.props[field] === 'number' ? (thing.props[field] as number) : null;
  const [text, setText] = useState(own === null ? '' : String(own));
  useEffect(() => setText(own === null ? '' : String(own)), [own]);
  const [lo, hi] = LIMITS.enemy[field];
  const commit = () => {
    if (text.trim() === '') {
      if (own !== null) commands.setThingProps(thing.id, { [field]: undefined }, `Reset ${label.toLowerCase()}`);
      return;
    }
    const v = Number(text);
    if (!Number.isFinite(v)) return setText(own === null ? '' : String(own));
    const c = Math.max(lo, Math.min(hi, Math.round(v / step) * step));
    setText(String(c));
    if (c !== own) commands.setThingProps(thing.id, { [field]: c }, `Change ${label.toLowerCase()}`);
  };
  return (
    <Field label={label} hint={hint}>
      <div className={`override${own === null ? '' : ' set'}`}>
        <input
          inputMode="decimal"
          value={text}
          placeholder={String(base)}
          data-testid={`prop-enemy-${field}`}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            escPutsBack(e, () => setText(own === null ? '' : String(own)));
          }}
        />
      </div>
    </Field>
  );
}

/** A placed creature from the library: where it is and faces, whether it is a boss, its own numbers. */
function CreatureProps({ thing, creature: c }: { thing: Thing; creature: Creature }) {
  const settings = useEditor((s) => s.project?.settings);
  const name = typeof thing.props.name === 'string' ? thing.props.name : '';
  const [bossName, setBossName, bossRef] = useBoxText(name);
  if (!settings) return null;
  const base = enemySettingsOf(settings, c.id);
  const boss = c.boss || thing.props.boss === true;
  const moves = c.moves === 'fly' ? ' It flies.' : c.moves === 'swim' ? ' It swims, and stays in deep water.' : c.moves === 'static' ? ' It never moves.' : '';
  // Made friendly in its Properties (a creature not friendly by nature): it talks and fights no one, as a friendly one.
  const friend = c.temper !== 'friendly' && thing.props.friendly === true;
  const temper = friend ? 'friendly' : c.temper;
  const foe = c.counts && !friend;
  return (
    <div className="prop-sections" data-testid="prop-creature">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <LibThumb id={`enemy_${c.id}`} size={64} />
          </span>
          <p className="prop-summary" data-testid="prop-creature-summary">
            {c.name} ({c.family}). {TEMPER_TEXT[temper]}
            {moves}
          </p>
        </div>
        <Position thing={thing} />
        <Compass thing={thing} hint="Which way it looks at first. It notices the player in front of it." />
        {c.temper !== 'friendly' && <FriendlyToggle thing={thing} />}
        {foe && (
          <>
            <Field plain label="Boss" hint="A boss shows a health bar with its name at the top of the screen while it fights.">
              <Toggle
                checked={boss}
                onChange={(v) => !c.boss && commands.setThingProps(thing.id, { boss: v ? true : undefined }, v ? 'Make it a boss' : 'Not a boss')}
                label={c.boss ? 'Always' : boss ? 'Yes' : 'No'}
                testId="prop-enemy-boss"
              />
            </Field>
            {boss && (
              <Field label="Boss name" hint="Shown above its health bar. Empty: its usual name.">
                <input
                  className="text-input"
                  value={bossName}
                  placeholder={c.name}
                  maxLength={40}
                  ref={bossRef as RefObject<HTMLInputElement>}
                  data-testid="prop-enemy-name"
                  onChange={(e) => setBossName(e.target.value)}
                  onBlur={() => {
                    const v = bossName.trim().slice(0, 40);
                    if (v !== name) commands.setThingProps(thing.id, { name: v || undefined }, v ? 'Name boss' : 'Clear boss name');
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    escPutsBack(e, () => setBossName(name));
                  }}
                />
              </Field>
            )}
            <Field plain label="Ambush" hint="Waits silently until it sees the player: gunfire does not wake it.">
              <Toggle
                checked={thing.props.ambush === true}
                onChange={(on) => commands.setThingProps(thing.id, { ambush: on ? true : undefined }, on ? 'Set ambush' : 'Clear ambush')}
                label={thing.props.ambush === true ? 'On' : 'Off'}
                testId="prop-enemy-ambush"
              />
            </Field>
          </>
        )}
      </section>
      {/* Friendly people and creatures can be talked to: their name and what they say. */}
      {temper === 'friendly' && (
        <>
          <section className="prop-section">
            <TalkerName thing={thing} placeholder={c.name} />
          </section>
          <ConversationEditor thing={thing} />
        </>
      )}
      <section className="prop-section">
        <h3>This {c.name.toLowerCase()}</h3>
        <p className="panel-note">Empty boxes use the numbers in Game settings → Enemies. Difficulty then makes them stronger or weaker.</p>
        <CreatureNumber thing={thing} field="health" label="Health" hint="How much damage it takes to kill." base={base.health} step={1} />
        {temper !== 'friendly' && <CreatureNumber thing={thing} field="damage" label="Damage" hint="Damage per hit." base={base.damage} step={1} />}
        {c.moves !== 'static' && (
          <CreatureNumber
            thing={thing}
            field="speed"
            label="Speed"
            hint="Map cells per second. The player walks at 3.4 and runs at 5.6."
            base={base.speed}
            step={0.1}
          />
        )}
        {foe && (
          <CreatureNumber
            thing={thing}
            field="aggression"
            label="Aggression"
            hint="0 to 100: how quickly it reacts and how often it attacks."
            base={base.aggression}
            step={1}
          />
        )}
        <CreatureNumber thing={thing} field="sight" label="Sight" hint="How far it can see the player, in map cells." base={base.sight} step={1} />
        <button className="mini-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'enemies' })}>
          <Settings2 size={13} /> Game settings for all creatures
        </button>
      </section>
      <section className="prop-section">
        <AppearsOn thing={thing} />
        <AppearsInModes thing={thing} />
        <HiddenToggle thing={thing} />
      </section>
      <DeleteButton thing={thing} />
    </div>
  );
}

const MOUNT_TEXT: Record<Prop['mount'], string> = {
  stand: 'stands on the floor',
  wall: 'hangs flat on the wall beside it',
  floor: 'lies flat on the floor',
  ceiling: 'hangs from the ceiling',
  ceiling_flat: 'lies flat on the ceiling',
};

/** A placed prop from the library: its picture, size, facing and whether it is in the way. */
function PropProps({ thing, prop: p }: { thing: Thing; prop: Prop }) {
  const size = typeof thing.props.size === 'number' ? thing.props.size : p.size;
  const faces = p.views === 5 || p.mount === 'floor' || p.mount === 'ceiling_flat' || p.mount === 'wall';
  const groups = [...new Set(PROP_LIST.map((x) => x.group))];
  return (
    <div className="prop-sections" data-testid="prop-libprop">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <LibThumb id={p.id} size={64} />
          </span>
          <p className="prop-summary" data-testid="prop-deco-summary">
            {p.name}: it {MOUNT_TEXT[p.mount]}
            {p.views === 5 ? ', and looks different from each side' : ''}
            {p.light ? `, and gives off ${p.light.flicker ? 'flickering ' : ''}light` : ''}.
          </p>
        </div>
        <Position thing={thing} />
        {faces && (
          <Compass
            thing={thing}
            hint={p.mount === 'wall' ? 'The wall it hangs on (when there is a wall that way; otherwise the nearest one).' : 'Which way its front faces.'}
          />
        )}
        <Field label="Picture" stacked hint="Swap it for another prop. It stays where it is.">
          <select
            className="select"
            value={p.id}
            data-testid="prop-deco-art"
            onChange={(e) => {
              const next = getProp(e.target.value);
              if (next)
                commands.setThingProps(
                  thing.id,
                  { art: next.id, size: undefined, solid: next.solid && next.mount === 'stand' ? true : undefined },
                  'Change picture',
                );
            }}
          >
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {PROP_LIST.filter((x) => x.group === g).map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
        <Field label="Size" hint="How wide and tall it is, in map cells (a wall is 1 tall).">
          <Stepper
            value={size}
            min={0.25}
            max={8}
            step={0.25}
            onChange={(v) => commands.setThingProps(thing.id, { size: v === p.size ? undefined : v }, 'Resize prop')}
            testId="prop-deco-size"
          />
        </Field>
        {p.mount === 'stand' && (
          <Field plain label="Solid" hint="Players and enemies bump into it instead of walking through.">
            <Toggle
              checked={thing.props.solid === true}
              onChange={(on) => commands.setThingProps(thing.id, { solid: on ? true : undefined }, on ? 'Make solid' : 'Make walk-through')}
              label={thing.props.solid === true ? 'Yes' : 'No'}
              testId="prop-deco-solid"
            />
          </Field>
        )}
      </section>
      <section className="prop-section">
        <AppearsOn thing={thing} />
        <AppearsInModes thing={thing} />
        <HiddenToggle thing={thing} />
      </section>
      <DeleteButton thing={thing} />
    </div>
  );
}

/** A person to talk to can look like someone from the creature library's People group. */
function NpcLook({ thing }: { thing: Thing }) {
  if (!NPC_CREATURES.length) return null;
  const look = npcCreature(thing.props.art);
  const own = typeof thing.props.art === 'string' && thing.props.art && !look;
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <Field label="Or a person from the library" stacked hint="Their standing pictures from every side. Empty: the look chosen above.">
          <select
            className="select"
            value={look ? look.id : ''}
            data-testid="prop-npc-creature"
            onChange={(e) => commands.setThingProps(thing.id, { art: e.target.value ? `creature:${e.target.value}` : undefined }, 'Change how they look')}
          >
            <option value="">{own ? 'Your own picture (above)' : 'The built-in person'}</option>
            {CREATURE_GROUPS.filter((g) => g.id === 'people').map((g) => (
              <optgroup key={g.id} label={g.name}>
                {NPC_CREATURES.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
        {look && (
          <div className="pickup-head">
            <span className="thing-card-pic">
              <LibThumb id={`enemy_${look.id}`} size={64} />
            </span>
            <p className="prop-summary">{creatureHint(look)}</p>
          </div>
        )}
      </section>
    </div>
  );
}
