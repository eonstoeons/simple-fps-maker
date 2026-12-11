/**
 * The Properties panel for a selected object: the player start, weapons and
 * pickups, enemies, switches and buttons, the level exit and decorations.
 */
import { BUILTIN_DECORATIONS, decorationSize } from '../../assets/builtin';
import { Crosshair, Link2, Settings2, Trash2, Unlink, X } from 'lucide-react';
import { useEffect, useState, type RefObject } from 'react';
import { DIFFICULTIES, LIMITS } from '../../project/rules';
import { PLAY_MODES, modesValue, type PlayMode } from '../../project/multiplayer';
import { isEnemy, isStoryThing, isWallThing, thingInfo } from '../../project/things';
import { DURATION_INFO, durationOf, isDuration, isTimed, powerOfThing } from '../../project/powers';
import { PowerDurationSelect } from './PowerDuration';
import { StoryThingProps } from './StoryThingProps';
import { ConversationEditor, TalkerName } from './ConversationEditor';
import type { EnemySettings, Thing } from '../../project/types';
import { wallSides } from '../../project/ops';
import { commands } from '../commands';
import { store, useEditor } from '../store';
import { Field, Segmented, Stepper, Toggle, escPutsBack, useBoxText } from './controls';
import { ArtThumb } from './ArtThumb';
import { SpriteThumb } from './SpriteThumb';
import { CheckpointPic } from './CheckpointPic';
import { CheckpointButtons, CheckpointOrderNote, ProjectRespawnChoice } from './CheckpointPanel';
import { checkpointsOf, storedOrder } from '../../project/checkpoints';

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

export function ThingBody({ thing }: { thing: Thing }) {
  if (thing.type === 'player_start') return <StartProps thing={thing} />;
  if (isEnemy(thing.type)) return <EnemyProps thing={thing} />;
  if (isStoryThing(thing.type)) return <StoryThingProps thing={thing} />;
  if (isWallThing(thing.type)) return <SwitchProps thing={thing} />;
  if (thing.type === 'exit') return <ExitProps thing={thing} />;
  if (thing.type === 'checkpoint') return <CheckpointProps thing={thing} />;
  if (thing.type === 'decoration') return <DecorationProps thing={thing} />;
  if (thing.type === 'teleporter') return <TeleporterProps thing={thing} />;
  if (thing.type === 'teleport_dest') return <DestProps thing={thing} />;
  if (thing.type === 'barrel') return <BarrelProps thing={thing} />;
  return <PickupProps thing={thing} />;
}

export function Compass({ thing, hint }: { thing: Thing; hint: string }) {
  return (
    <Field label="Facing" hint={hint}>
      <div className="compass" data-testid="compass">
        {DIRS.map((d) => (
          <button
            key={d.a}
            className={`compass-btn${thing.angle === d.a ? ' on' : ''}`}
            style={{ transform: `rotate(${d.a}deg) translate(30px) rotate(${-d.a}deg)` }}
            data-testid={`compass-${d.label}`}
            onClick={() => commands.setThingAngle(thing.id, d.a)}
          >
            {d.label}
          </button>
        ))}
        <span className="compass-needle" style={{ transform: `rotate(${thing.angle}deg)` }} />
      </div>
    </Field>
  );
}

export function Position({ thing }: { thing: Thing }) {
  return (
    <Field label="Position" hint="Drag it with the Select tool to move it.">
      <span className="prop-readout" data-testid="prop-thing-pos">
        {thing.x.toFixed(1)}, {thing.y.toFixed(1)}
      </span>
    </Field>
  );
}

export function DeleteButton({ thing }: { thing: Thing }) {
  return (
    <section className="prop-section">
      <button
        className="btn btn-block danger-outline"
        data-testid="prop-thing-delete"
        onClick={() => {
          commands.deleteThing(thing.id);
          store.clearSelection();
        }}
      >
        <Trash2 size={14} /> Delete {thingInfo(thing.type).name.toLowerCase()}
      </button>
    </section>
  );
}

/** Hidden objects are left out of the map until an event shows them (an ambush, a reward…). */
export function HiddenToggle({ thing }: { thing: Thing }) {
  const hidden = thing.props.hidden === true;
  return (
    <Field label="Hidden" plain hint="A hidden object is not in the map at first. An event (Story tab) can show it: enemies appear in a burst of fire.">
      <Toggle
        checked={hidden}
        testId="prop-hidden"
        label={hidden ? 'Hidden until an event shows it' : 'In the map from the start'}
        onChange={(v) => commands.setThingProps(thing.id, { hidden: v ? true : undefined }, v ? 'Hide object until an event' : 'Show object from the start')}
      />
    </Field>
  );
}

/** Tick boxes for the difficulties an object appears on. */
export function AppearsOn({ thing }: { thing: Thing }) {
  const levels = useEditor((s) => s.project?.settings.difficulty.levels);
  if (!levels) return null;
  const on = DIFFICULTIES.filter((d) => thing.props[d] !== false);
  return (
    <Field
      label="Appears on"
      stacked
      hint="Untick a difficulty to leave this object out of the game on it. The Game settings can also thin out enemies and supplies by difficulty."
    >
      <div className="chip-row" data-testid="prop-appears">
        {DIFFICULTIES.map((d) => {
          const checked = thing.props[d] !== false;
          return (
            <label key={d} className={`chip${checked ? ' on' : ''}`}>
              <input
                type="checkbox"
                checked={checked}
                data-testid={`prop-appears-${d}`}
                onChange={(e) =>
                  commands.setThingProps(thing.id, { [d]: e.target.checked ? undefined : false }, `${e.target.checked ? 'Show' : 'Hide'} on ${levels[d].name}`)
                }
              />
              {levels[d].name}
            </label>
          );
        })}
      </div>
      {on.length === 0 && <p className="panel-note warn">It appears on no difficulty at all, so it never shows up.</p>}
    </Field>
  );
}

const MODE_LABELS: Record<PlayMode, string> = { single: 'Single player', coop: 'Co-op', deathmatch: 'Deathmatch', team: 'Team', horde: 'Horde' };

/** Advanced mode: tick boxes for the game modes an object appears in. */
export function AppearsInModes({ thing }: { thing: Thing }) {
  const advanced = useEditor((s) => !!s.project?.settings.multiplayer.enabled);
  if (!advanced) return null;
  const raw = typeof thing.props.modes === 'string' && thing.props.modes ? thing.props.modes.split(',') : null;
  const on = PLAY_MODES.filter((m) => !raw || raw.includes(m));
  return (
    <Field
      label="Appears in"
      stacked
      hint="Untick a mode to leave this object out of it (an extra weapon only in deathmatch, a door key only for single player…)."
    >
      <div className="chip-row" data-testid="prop-modes">
        {PLAY_MODES.map((m) => {
          const checked = on.includes(m);
          return (
            <label key={m} className={`chip${checked ? ' on' : ''}`}>
              <input
                type="checkbox"
                checked={checked}
                data-testid={`prop-mode-${m}`}
                onChange={(e) => {
                  const next = e.target.checked ? [...on, m] : on.filter((x) => x !== m);
                  commands.setThingProps(thing.id, { modes: modesValue(next) ?? undefined }, `${e.target.checked ? 'Show' : 'Hide'} in ${MODE_LABELS[m]}`);
                }}
              />
              {MODE_LABELS[m]}
            </label>
          );
        })}
      </div>
      {on.length === 0 && <p className="panel-note warn">It appears in no mode at all, so it never shows up.</p>}
    </Field>
  );
}

function StartProps({ thing }: { thing: Thing }) {
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <p className="prop-summary">Where the player begins the map. There is one per map.</p>
        <Position thing={thing} />
        <Compass thing={thing} hint="Which way the player looks when the map starts." />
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

/** A weapon, pickup, ammunition or key lying on the floor. */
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
        <Position thing={thing} />
        {info.weapon && (
          <p className="panel-note">
            Damage, fire rate, magazine and range are in{' '}
            <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'weapons' })}>
              Game settings → Weapons
            </button>
            .
          </p>
        )}
        {info.key && <p className="panel-note">Doors that need the {info.key} key open once the player has it. Set a door's key in its cell properties.</p>}
        {powerOfThing(thing.type) && <PowerNote thing={thing} />}
      </section>
      {info.key ? (
        // A key is on every difficulty and in every mode (doors need it), but an event can bring it in (a reward).
        <section className="prop-section">
          <HiddenToggle thing={thing} />
        </section>
      ) : (
        <section className="prop-section">
          <AppearsOn thing={thing} />
          <AppearsInModes thing={thing} />
          <HiddenToggle thing={thing} />
        </section>
      )}
      <DeleteButton thing={thing} />
    </div>
  );
}

/** One of an enemy's numbers: empty means it uses the Game settings number. */
function OverrideNumber({
  thing,
  field,
  label,
  hint,
  base,
  step,
  suffix,
}: {
  thing: Thing;
  field: keyof EnemySettings;
  label: string;
  hint: string;
  base: number;
  step: number;
  suffix?: string;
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
          placeholder={`${base}${suffix ? ` ${suffix}` : ''}`}
          data-testid={`prop-enemy-${field}`}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            escPutsBack(e, () => setText(own === null ? '' : String(own)));
          }}
        />
        {own !== null && (
          <button
            className="icon-btn"
            aria-label={`Use the game setting (${base})`}
            data-tip={`Back to the game setting (${base})`}
            onClick={() => commands.setThingProps(thing.id, { [field]: undefined }, `Reset ${label.toLowerCase()}`)}
          >
            <X size={13} />
          </button>
        )}
      </div>
    </Field>
  );
}

/**
 * "Friendly": an enemy or creature that does not fight. It strolls about, can be talked to, and counts as no enemy
 * (isFoe). Turning it on drops its boss bar and ambush, which a friend does not have (undo brings them back).
 */
export function FriendlyToggle({ thing }: { thing: Thing }) {
  const on = thing.props.friendly === true;
  return (
    <Field
      plain
      label="Friendly"
      hint="It never attacks: it strolls about and the player can talk to it (E). It does not count as an enemy (kills, “every enemy is defeated”, the difficulty's enemy count)."
    >
      <Toggle
        checked={on}
        onChange={(v) =>
          commands.setThingProps(
            thing.id,
            v ? { friendly: true, boss: undefined, ambush: undefined } : { friendly: undefined },
            v ? 'Make it friendly' : 'Make it an enemy',
          )
        }
        label={on ? 'Yes' : 'No'}
        testId="prop-enemy-friendly"
      />
    </Field>
  );
}

function EnemyProps({ thing }: { thing: Thing }) {
  const info = thingInfo(thing.type);
  const base = useEditor((s) => s.project?.settings.enemies[info.enemy!]);
  if (!base) return null;
  const friend = thing.props.friendly === true;
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <SpriteThumb id={info.sprite} size={64} />
          </span>
          <p className="prop-summary">{friend ? 'Friendly: it never attacks, and does not count as an enemy.' : info.hint}</p>
        </div>
        <Position thing={thing} />
        <Compass thing={thing} hint="Which way it looks while it waits. It notices the player in front of it, and anyone shooting nearby." />
        <FriendlyToggle thing={thing} />
        {!friend && <BossFields thing={thing} />}
        {!friend && (
          <Field plain label="Ambush" hint="Waits silently until it sees the player: gunfire does not wake it.">
            <Toggle
              checked={thing.props.ambush === true}
              onChange={(on) => commands.setThingProps(thing.id, { ambush: on ? true : undefined }, on ? 'Set ambush' : 'Clear ambush')}
              label={thing.props.ambush === true ? 'On' : 'Off'}
              testId="prop-enemy-ambush"
            />
          </Field>
        )}
      </section>
      {/* A friend can be talked to: their name and what they say. */}
      {friend && (
        <>
          <section className="prop-section">
            <TalkerName thing={thing} placeholder={info.name} />
          </section>
          <ConversationEditor thing={thing} />
        </>
      )}
      <section className="prop-section">
        <h3>This {info.name.toLowerCase()}</h3>
        <p className="panel-note">Empty boxes use the numbers in Game settings → Enemies. Difficulty then makes them stronger or weaker.</p>
        <OverrideNumber thing={thing} field="health" label="Health" hint="How much damage it takes to kill." base={base.health} step={1} />
        {!friend && (
          <OverrideNumber
            thing={thing}
            field="damage"
            label="Damage"
            hint="Damage per hit (per bullet for the soldier, per fireball for the demon)."
            base={base.damage}
            step={1}
          />
        )}
        <OverrideNumber
          thing={thing}
          field="speed"
          label="Speed"
          hint="Map cells per second. The player walks at 3.4 and runs at 5.6."
          base={base.speed}
          step={0.1}
        />
        {!friend && (
          <OverrideNumber
            thing={thing}
            field="aggression"
            label="Aggression"
            hint="0 to 100: how quickly it reacts and how often it attacks."
            base={base.aggression}
            step={1}
          />
        )}
        <OverrideNumber thing={thing} field="sight" label="Sight" hint="How far it can see the player, in map cells." base={base.sight} step={1} />
        <button className="mini-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'enemies' })}>
          <Settings2 size={13} /> Game settings for all enemies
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

/** A boss shows a health bar at the top of the screen while it fights. */
function BossFields({ thing }: { thing: Thing }) {
  const always = thing.type === 'enemy_boss';
  const on = always || thing.props.boss === true;
  const name = typeof thing.props.name === 'string' ? thing.props.name : '';
  const [text, setText, ref] = useBoxText(name);
  const commit = () => {
    const v = text.trim().slice(0, 40);
    if (v !== name) commands.setThingProps(thing.id, { name: v || undefined }, v ? 'Name boss' : 'Clear boss name');
  };
  return (
    <>
      <Field plain label="Boss" hint="A boss shows a health bar with its name at the top of the screen while it fights. The Warlord is always a boss.">
        <Toggle
          checked={on}
          onChange={(v) => !always && commands.setThingProps(thing.id, { boss: v ? true : undefined }, v ? 'Make it a boss' : 'Not a boss')}
          label={always ? 'Always' : on ? 'Yes' : 'No'}
          testId="prop-enemy-boss"
        />
      </Field>
      {on && (
        <Field label="Boss name" hint="Shown above its health bar. Empty: its usual name.">
          <input
            className="text-input"
            value={text}
            placeholder={thingInfo(thing.type).name.replace(/ \(boss\)$/, '')}
            maxLength={40}
            ref={ref as RefObject<HTMLInputElement>}
            data-testid="prop-enemy-name"
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              escPutsBack(e, () => setText(name));
            }}
          />
        </Field>
      )}
    </>
  );
}

/** What a power-up does with this game's settings. */
function PowerNote({ thing }: { thing: Thing }) {
  const p = powerOfThing(thing.type)!;
  const cur = useEditor((s) => s.project?.settings.powerups[p.id]);
  if (!cur) return null;
  // PWR: how long it lasts is shown as its duration (this one's own when it has one: a generated map's).
  const own = isDuration(thing.props.lasts) ? thing.props.lasts : null;
  const setting = durationOf(cur);
  const settingName = setting ? DURATION_INFO[setting].name : `Custom: ${cur.seconds} s`;
  const parts = p.fields.map((f) =>
    f.key === 'seconds' ? `${f.label} ${own ? DURATION_INFO[own].name : settingName}` : `${f.label} ${cur[f.key]}${f.unit === 's' ? ' s' : ` ${f.unit}`}`,
  );
  return (
    <>
      {isTimed(p.id) && (
        <Field label="Lasts" hint="How long this power-up lasts. As set in Power-ups: the game settings' duration for every one of its kind.">
          <PowerDurationSelect
            value={own}
            inherit={`As set in Power-ups (${settingName})`}
            testId="prop-power-lasts"
            onChange={(d) => commands.setThingProps(thing.id, { lasts: d ?? undefined }, d ? `Power-up lasts: ${DURATION_INFO[d].name}` : 'Power-up lasts as set in Power-ups')}
          />
        </Field>
      )}
      <p className="panel-note" data-testid="prop-power-note">
        {parts.length ? `${parts.join(' · ')}. ` : ''}
        <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'powerups' })}>
          Change in Game settings → Power-ups
        </button>
      </p>
    </>
  );
}

/** Every teleport destination on this map, with the floor it is on. */
function useDestinations(): { id: string; label: string; floorId: string; x: number; y: number }[] {
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const map = project?.levels.find((l) => l.id === levelId);
  if (!map) return [];
  const multi = map.floors.length > 1;
  const out: { id: string; label: string; floorId: string; x: number; y: number }[] = [];
  let n = 0;
  for (const f of map.floors)
    for (const t of f.things)
      if (t.type === 'teleport_dest') {
        n++;
        const name = typeof t.props.name === 'string' && t.props.name ? t.props.name : `Destination ${n}`;
        out.push({ id: t.id, label: `${name} (${Math.floor(t.x)}, ${Math.floor(t.y)}${multi ? `, ${f.name}` : ''})`, floorId: f.id, x: t.x, y: t.y });
      }
  return out;
}

function showOnMap(d: { floorId: string; x: number; y: number; id: string }) {
  store.switchFloor(d.floorId);
  store.setSelection({ things: [d.id] });
  store.centerOn(Math.floor(d.x), Math.floor(d.y));
}

function TeleporterProps({ thing }: { thing: Thing }) {
  const dests = useDestinations();
  const to = typeof thing.props.to === 'string' ? thing.props.to : '';
  const dest = dests.find((d) => d.id === to);
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <SpriteThumb id="floor_teleport" size={64} />
          </span>
          <p className="prop-summary">Step on the pad to be sent to its destination. It works again once the player steps off.</p>
        </div>
        <Position thing={thing} />
        <Field
          label="Sends to"
          stacked
          hint="A Teleport destination on this map (any floor). Place one from the library, Objects. The player faces the way the destination faces."
        >
          {dests.length ? (
            <select
              className="select"
              value={dest ? to : ''}
              data-testid="prop-teleport-to"
              onChange={(e) => commands.setThingProps(thing.id, { to: e.target.value || undefined }, 'Change teleporter destination')}
            >
              <option value="">Nowhere yet</option>
              {dests.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="panel-note warn" data-testid="prop-teleport-none">
              No destination on this map yet. Place a Teleport destination (library, Objects), then pick it here.
            </span>
          )}
        </Field>
        {dest && (
          <button className="mini-btn" onClick={() => showOnMap(dest)}>
            <Crosshair size={13} /> Show the destination
          </button>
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

function DestProps({ thing }: { thing: Thing }) {
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const map = project?.levels.find((l) => l.id === levelId);
  const from = map ? map.floors.flatMap((f) => f.things.filter((t) => t.type === 'teleporter' && t.props.to === thing.id).map((t) => ({ t, f }))) : [];
  const name = typeof thing.props.name === 'string' ? thing.props.name : '';
  const [text, setText, ref] = useBoxText(name);
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <p className="prop-summary">Where a teleporter sends the player. Players do not see it.</p>
        <Position thing={thing} />
        <Field label="Name" hint="So you can tell destinations apart in a teleporter's list.">
          <input
            className="text-input"
            value={text}
            maxLength={40}
            ref={ref as RefObject<HTMLInputElement>}
            data-testid="prop-dest-name"
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text.trim() !== name && commands.setThingProps(thing.id, { name: text.trim() || undefined }, 'Name destination')}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              escPutsBack(e, () => setText(name));
            }}
          />
        </Field>
        <Compass thing={thing} hint="Which way the player faces on arrival." />
        <Field label="Teleporters" hint="The teleporters that send players here.">
          <span className="prop-readout" data-testid="prop-dest-from">
            {from.length ? `${from.length} lead${from.length === 1 ? 's' : ''} here` : 'None yet: select a teleporter and pick this'}
          </span>
        </Field>
        {from.map(({ t, f }) => (
          <button key={t.id} className="mini-btn" onClick={() => showOnMap({ floorId: f.id, x: t.x, y: t.y, id: t.id })}>
            <Crosshair size={13} /> Teleporter at {Math.floor(t.x)}, {Math.floor(t.y)}
          </button>
        ))}
      </section>
      <DeleteButton thing={thing} />
    </div>
  );
}

function BarrelProps({ thing }: { thing: Thing }) {
  const b = useEditor((s) => s.project?.settings.barrels);
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <SpriteThumb id="barrel" size={64} />
          </span>
          <p className="prop-summary">Shoot it and it explodes, hurting everyone nearby and setting off other barrels. Solid: nobody walks through it.</p>
        </div>
        <Position thing={thing} />
        {b && (
          <p className="panel-note">
            Health {b.health} · blast {b.damage} damage, {b.radius} cells.{' '}
            <button className="link-btn" onClick={() => store.openDialog({ kind: 'game-settings', tab: 'powerups' })}>
              Change in Game settings → Power-ups
            </button>
          </p>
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

const SIDE_LABEL: Record<number, string> = { 270: 'North', 0: 'East', 90: 'South', 180: 'West' };

function SwitchProps({ thing }: { thing: Thing }) {
  const info = thingInfo(thing.type);
  const floor = useEditor(() => store.floor);
  const linking = useEditor((s) => s.linking);
  const sides = floor ? wallSides(floor, { x: Math.floor(thing.x), y: Math.floor(thing.y) }) : [];
  const links = thing.links ?? [];
  const isButton = thing.type === 'button';
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <SpriteThumb id={info.sprite} size={64} />
          </span>
          <p className="prop-summary">
            {isButton
              ? 'The player presses it with E (or the hand button on a phone). Its doors open for a few seconds, then close again.'
              : 'The player flips it with E. Its doors open and stay open; flipping it back closes them.'}
          </p>
        </div>
        <Position thing={thing} />
        <Field label="On the wall" hint="Which wall of its cell it hangs on.">
          {sides.length ? (
            <Segmented
              value={thing.angle}
              testId="prop-switch-wall"
              options={[270, 0, 90, 180].filter((a) => sides.includes(a)).map((a) => ({ value: a, label: SIDE_LABEL[a] }))}
              onChange={(a) => commands.setThingAngle(thing.id, a)}
            />
          ) : (
            <span className="panel-note warn">No wall next to it. Move it beside a wall.</span>
          )}
        </Field>
      </section>
      <section className="prop-section">
        <h3>What it does</h3>
        <Field
          label="Doors and lifts"
          hint="The doors and lifts this works. They must be on this floor. A lift goes to its other end; a switch that is on keeps it there."
        >
          <span className="prop-readout" data-testid="prop-switch-links">
            {links.length} linked
          </span>
        </Field>
        <button
          className={`btn btn-block${linking === thing.id ? ' btn-primary' : ''}`}
          data-testid="prop-switch-pick"
          onClick={() => store.setLinking(linking === thing.id ? null : thing.id)}
        >
          <Link2 size={14} /> {linking === thing.id ? 'Done picking' : 'Pick doors and lifts on the map'}
        </button>
        {links.length > 0 && (
          <ul className="link-list">
            {links.map((l) => (
              <li key={`${l.x},${l.y}`}>
                <button className="link-btn" onClick={() => store.centerOn(l.x, l.y)}>
                  {floor?.cells[l.y * floor.width + l.x]?.lift ? 'Lift' : 'Door'} at {l.x}, {l.y}
                </button>
                <button className="icon-btn" aria-label="Unlink" data-tip="Unlink it" onClick={() => commands.toggleLink(thing.id, l)}>
                  <Unlink size={13} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <Field plain label="Ends the map" hint="Using it finishes the map, like walking onto a level exit.">
          <Toggle
            checked={thing.props.exit === true}
            onChange={(on) => commands.setThingProps(thing.id, { exit: on ? true : undefined }, on ? 'Make it an exit switch' : 'Not an exit switch')}
            label={thing.props.exit === true ? 'Yes' : 'No'}
            testId="prop-switch-exit"
          />
        </Field>
        <p className="panel-note">Tip: tick "Opens only with a switch" on a door (select its cell) so the player cannot open it by hand.</p>
      </section>
      <DeleteButton thing={thing} />
    </div>
  );
}

function CheckpointProps({ thing }: { thing: Thing }) {
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const map = project?.levels.find((l) => l.id === levelId);
  const total = map ? checkpointsOf(map).length : 1;
  const n = storedOrder(thing) || total;
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <CheckpointPic size={64} n={n} />
          </span>
          <p className="prop-summary">
            <strong data-testid="prop-checkpoint-name">Checkpoint {n}</strong>. Walking onto it saves the game there. After dying, the player can go back to the
            highest-numbered checkpoint they reached; going back past a lower one changes nothing. Checkpoints are numbered by themselves in the order the
            player reaches them on the way to the exit.
          </p>
        </div>
        <CheckpointOrderNote />
        <Field
          label="Number"
          hint={`Checkpoint ${n} of ${total} on this map (all floors). Give it another number and the others move up or down to make room; the map then keeps the numbers as you set them, until "Number by the player's path again".`}
        >
          <Stepper
            value={n}
            min={1}
            max={Math.max(1, total)}
            testId="prop-checkpoint-order"
            onChange={(v) => commands.setThingProps(thing.id, { order: v }, `Make it checkpoint ${v}`)}
          />
        </Field>
        <Position thing={thing} />
        <Compass thing={thing} hint="Which way the player faces on coming back here." />
        <CheckpointButtons />
        <ProjectRespawnChoice testId="prop-checkpoint-respawn" />
      </section>
      <DeleteButton thing={thing} />
    </div>
  );
}

function ExitProps({ thing }: { thing: Thing }) {
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">
            <SpriteThumb id="floor_exit" size={64} />
          </span>
          <p className="prop-summary">
            Walking onto it finishes the map and shows the score. Then the game goes on to the next map, or to the next episode in a campaign; after the last one the game is complete.
          </p>
        </div>
        <Position thing={thing} />
      </section>
      <DeleteButton thing={thing} />
    </div>
  );
}

/** Built-in decorations by name, for the picture list. */
const DECORATIONS_BY_NAME = [...BUILTIN_DECORATIONS].sort((a, b) => a.name.localeCompare(b.name));

/** Whether a decoration picture is usually solid (built-in barrels, crates…). */
const usuallySolid = (art: string) => BUILTIN_DECORATIONS.some((d) => d.id === art && d.solid);

function DecorationProps({ thing }: { thing: Thing }) {
  const assets = useEditor((s) => s.project?.assets);
  const sprites = (assets ?? []).filter((a) => a.kind === 'sprite');
  const art = typeof thing.props.art === 'string' ? thing.props.art : '';
  const builtin = BUILTIN_DECORATIONS.find((d) => d.id === art);
  const own = sprites.find((a) => a.id === art);
  const natural = decorationSize(art);
  const size = typeof thing.props.size === 'number' ? thing.props.size : natural;
  const swap = (next: string) => {
    if (!next || next === art) return;
    // "Solid" follows the new picture, unless the creator changed it from the old picture's usual setting.
    const solid = thing.props.solid === true;
    const patch = solid === usuallySolid(art) ? { art: next, solid: usuallySolid(next) ? true : undefined } : { art: next };
    commands.setThingProps(thing.id, patch, 'Change decoration');
  };
  return (
    <div className="prop-sections">
      <section className="prop-section">
        <div className="pickup-head">
          <span className="thing-card-pic">{builtin ? <SpriteThumb id={art} size={64} /> : <ArtThumb id={art} size={64} />}</span>
          <p className="prop-summary" data-testid="prop-deco-summary">
            {builtin
              ? `${builtin.name}: a built-in decoration, standing on the floor and always facing the player.`
              : own
                ? `${own.name}: one of your own sprites, standing on the floor and always facing the player.`
                : 'Its picture is missing. Pick another one below.'}
          </p>
        </div>
        <Position thing={thing} />
        <Field label="Picture" stacked hint="Swap it for any built-in decoration or one of your own sprites. It stays where it is.">
          <select className="select" value={art} data-testid="prop-deco-art" onChange={(e) => swap(e.target.value)}>
            {!builtin && !own && <option value={art}>(missing picture)</option>}
            <optgroup label="Built-in">
              {DECORATIONS_BY_NAME.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </optgroup>
            {sprites.length > 0 && (
              <optgroup label="Your sprites">
                {sprites.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </Field>
        <Field label="Size" hint="How wide and tall it stands, in map cells (a wall is 1 tall).">
          <Stepper
            value={size}
            min={0.25}
            max={3}
            step={0.25}
            onChange={(v) => commands.setThingProps(thing.id, { size: v === natural ? undefined : v }, 'Resize decoration')}
            testId="prop-deco-size"
          />
        </Field>
        <Field plain label="Solid" hint="Players and enemies bump into it instead of walking through.">
          <Toggle
            checked={thing.props.solid === true}
            onChange={(on) => commands.setThingProps(thing.id, { solid: on ? true : undefined }, on ? 'Make solid' : 'Make walk-through')}
            label={thing.props.solid === true ? 'Yes' : 'No'}
            testId="prop-deco-solid"
          />
        </Field>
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
