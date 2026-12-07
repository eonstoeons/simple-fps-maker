/**
 * Game settings → HUD: how the game's heads-up display looks (eight styles:
 * the same numbers in different frames, colours and type), the crosshair, the
 * helpers it shows (hit markers, damage direction, warnings, compass,
 * objectives, enemy health, collectibles, boss bar) and the end credits.
 * Below that, the current map's objectives: what the player has to do, in
 * order, with a marker pointing the way.
 */
import { ArrowDown, ArrowUp, Plus, RotateCcw, Trash2 } from 'lucide-react';
import {
  BOSS_BARS,
  CROSSHAIRS,
  DEFAULT_HUD,
  HUD_LIMITS,
  HUD_STYLES,
  hudOf,
  type BossBarStyle,
  type CrosshairStyle,
  type HudSettings,
  type HudStyle,
} from '../../project/hud';
import { TARGET_GROUPS, matchesSearch, objectiveTargets } from '../../project/objective-targets';
import { flagName } from '../../project/dialogue';
import { GOALS, newObjective, type GoalKind, type Objective, type Story } from '../../project/story';
import { useState } from 'react';
import type { GameSettings, Level } from '../../project/types';
import { store, useEditor } from '../store';
import { Segmented, Toggle } from './controls';
import { NumBox } from './GameSettingsDialog';

const HELPERS: {
  key: keyof HudSettings & ('hitMarkers' | 'damageMarkers' | 'warnings' | 'compass' | 'minimap' | 'objectives' | 'enemyHealth' | 'collectibles' | 'shake');
  label: string;
}[] = [
  { key: 'hitMarkers', label: 'Hit markers: a small cross on the crosshair when a shot hits' },
  { key: 'damageMarkers', label: 'Damage direction: red marks show where an attack came from' },
  { key: 'warnings', label: 'Low health and low ammunition warnings' },
  { key: 'objectives', label: 'Objectives on screen, with a marker on the next one' },
  { key: 'compass', label: 'A compass strip across the top' },
  { key: 'minimap', label: 'A minimap in the top right corner' },
  { key: 'enemyHealth', label: 'A health bar over an enemy the player hits' },
  { key: 'collectibles', label: 'Collectibles counter (artifacts found on the map)' },
  { key: 'shake', label: 'The screen shakes a little when the player is hurt' },
];

/** A tiny picture of each HUD style, drawn with CSS. */
function StylePreview({ id }: { id: HudStyle }) {
  return (
    <span className={`hud-pv pv-${id}`} aria-hidden>
      {id === 'boomer' && <i className="hud-pv-bar" />}
      <b className="hud-pv-health">
        {id === 'fantasy' ? '' : id === 'pixel' ? '♥' : '+'}
        <em>100</em>
      </b>
      <b className="hud-pv-ammo">
        <em>24</em>
      </b>
      <i className="hud-pv-cross" />
    </span>
  );
}

export function HudTab({ settings }: { settings: GameSettings }) {
  const hud = hudOf(settings);
  const update = (label: string, patch: Partial<HudSettings>) => store.updateGameSettings(label, (s) => ({ ...s, hud: { ...hudOf(s), ...patch } }));
  const changed = JSON.stringify(hud) !== JSON.stringify(DEFAULT_HUD);
  return (
    <div className="gs-body" data-testid="gs-hud">
      <p className="muted">
        The HUD shows health, armour and ammunition while playing. Every style shows the same things; only the frames, colours and letters change. Players can
        still make it bigger, pick colours for colour blindness and their own crosshair in their options.
      </p>
      <h4 className="gs-sub">Style</h4>
      <div className="hud-styles" role="radiogroup" data-testid="gs-hud-style">
        {HUD_STYLES.map((s) => (
          <button
            key={s.id}
            type="button"
            role="radio"
            aria-checked={hud.style === s.id}
            className={`hud-style-card${hud.style === s.id ? ' on' : ''}`}
            data-testid={`gs-hud-style-${s.id}`}
            data-tip={s.about}
            onClick={() => update(`HUD style: ${s.name}`, { style: s.id })}
          >
            <StylePreview id={s.id} />
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      <p className="muted tiny" data-testid="gs-hud-style-about">
        {HUD_STYLES.find((s) => s.id === hud.style)?.about}
      </p>

      <h4 className="gs-sub">Crosshair</h4>
      <div className="gs-row">
        <Segmented
          value={hud.crosshair}
          testId="gs-hud-crosshair"
          options={CROSSHAIRS.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(v) => update(`Crosshair: ${v}`, { crosshair: v as CrosshairStyle })}
        />
        <label className="gs-field">
          <span>Colour</span>
          <input
            type="color"
            value={hud.crosshairColor}
            data-testid="gs-hud-crosshair-color"
            onChange={(e) => update('Change the crosshair colour', { crosshairColor: e.target.value })}
          />
        </label>
        <label className="gs-field">
          <span>Size</span>
          <NumBox
            value={hud.crosshairSize}
            min={HUD_LIMITS.crosshairSize[0]}
            max={HUD_LIMITS.crosshairSize[1]}
            step={10}
            suffix="%"
            testId="gs-hud-crosshair-size"
            onChange={(v) => update('Change the crosshair size', { crosshairSize: v })}
          />
        </label>
        <span
          className={`hud-ch-sample play-crosshair ch-${hud.crosshair}`}
          style={{ '--ch-color': hud.crosshairColor, '--ch-size': hud.crosshairSize / 100 } as React.CSSProperties}
          aria-hidden
        />
      </div>

      <h4 className="gs-sub">What the HUD shows</h4>
      <div className="hud-helpers">
        {HELPERS.map((h) => (
          <Toggle
            key={h.key}
            checked={hud[h.key]}
            label={h.label}
            testId={`gs-hud-${h.key}`}
            onChange={(on) => update(`${on ? 'Show' : 'Hide'}: ${h.label.split(':')[0].toLowerCase()}`, { [h.key]: on })}
          />
        ))}
      </div>

      <h4 className="gs-sub">Boss health bar</h4>
      <Segmented
        value={hud.bossBar}
        testId="gs-hud-boss"
        options={BOSS_BARS.map((b) => ({ value: b.id, label: b.name, tip: b.about }))}
        onChange={(v) => update('Change the boss bar', { bossBar: v as BossBarStyle })}
      />

      <h4 className="gs-sub">End credits</h4>
      <label className="gs-field wide">
        <span>Shown when the player finishes the game (one name or line per line; leave empty for none).</span>
        <textarea
          rows={4}
          value={hud.credits}
          maxLength={4000}
          placeholder={'Made by\nYour name\n\nThanks for playing!'}
          data-testid="gs-hud-credits"
          onChange={(e) => update('Change the end credits', { credits: e.target.value })}
        />
      </label>
      {changed && (
        <button className="btn btn-small" data-testid="gs-hud-reset" onClick={() => update('Reset the HUD', { ...DEFAULT_HUD })}>
          <RotateCcw size={13} /> Back to the standard HUD
        </button>
      )}

      <hr className="gs-rule" />
      <ObjectivesEditor />
    </div>
  );
}

/**
 * The object an objective is about: only objects that suit its goal (enemies to defeat, documents to read…), in
 * groups, documents by their title, with a search once the list is long. The one chosen stays listed.
 */
function ObjectPick({
  level,
  story,
  goal,
  value,
  none,
  testId,
  onChange,
}: {
  level: Level;
  story: Story | undefined;
  goal: GoalKind;
  value: string | null;
  none: string;
  testId: string;
  onChange: (id: string | null) => void;
}) {
  const [query, setQuery] = useState('');
  const all = objectiveTargets(level, story, goal, value);
  const shown = all.filter((t) => t.id === value || matchesSearch(t.label, query));
  const groups = [...TARGET_GROUPS, { id: null, name: 'Chosen before (does not suit this goal)' }];
  return (
    <>
      {all.length > 8 && (
        <input
          className="obj-search"
          type="search"
          value={query}
          placeholder={`Search ${all.length} objects`}
          aria-label="Search the objects"
          data-testid={`${testId}-search`}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}
      <select value={value ?? ''} data-testid={testId} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">{shown.length || !query ? none : 'Nothing matches the search'}</option>
        {groups.map((g) => {
          const list = shown.filter((t) => t.group === g.id);
          return list.length ? (
            <optgroup key={g.id ?? 'other'} label={g.name}>
              {list.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </optgroup>
          ) : null;
        })}
      </select>
    </>
  );
}

/** The objectives of the map open in the editor. */
export function ObjectivesEditor() {
  const level = useEditor((s) => s.project?.levels.find((l) => l.id === s.levelId) ?? null);
  const story = useEditor((s) => s.project?.story);
  if (!level) return null;
  const list = level.story.objectives ?? [];
  const chain = level.story.chain !== false;
  const set = (label: string, fn: (l: Objective[]) => Objective[]) => store.editLevelStory(label, (s) => ({ ...s, objectives: fn(s.objectives ?? []) }));
  const patch = (id: string, label: string, p: Partial<Objective>) => set(label, (l) => l.map((o) => (o.id === id ? { ...o, ...p } : o)));
  const move = (i: number, d: number) =>
    set('Move an objective', (l) => {
      const n = [...l];
      const [o] = n.splice(i, 1);
      n.splice(i + d, 0, o);
      return n;
    });
  return (
    <section data-testid="gs-objectives">
      <h4 className="gs-sub">Objectives on this map ({level.name})</h4>
      <p className="muted">
        What the player has to do here, shown at the top left of the screen. Each one ticks itself off when it happens. In order, the player sees one at a time;
        side objectives show from the start and nothing waits for them.
      </p>
      <Toggle
        checked={chain}
        label="One after another (the next shows when the last is done)"
        testId="gs-objectives-chain"
        onChange={(on) => store.editLevelStory(on ? 'Objectives in order' : 'Objectives all at once', (s) => ({ ...s, chain: on }))}
      />
      <ol className="obj-list">
        {list.map((o, i) => {
          const need = GOALS.find((g) => g.id === o.goal)?.needs;
          return (
            <li key={o.id} className="obj-row" data-testid={`gs-objective-${i}`}>
              <div className="obj-line">
                <span className="obj-n">{i + 1}</span>
                <input
                  className="obj-text"
                  value={o.text}
                  maxLength={120}
                  placeholder="What to do, e.g. Find the red key"
                  data-testid={`gs-objective-text-${i}`}
                  onChange={(e) => patch(o.id, 'Change an objective', { text: e.target.value })}
                />
                <button className="icon-btn" aria-label="Up" disabled={i === 0} onClick={() => move(i, -1)}>
                  <ArrowUp size={14} />
                </button>
                <button className="icon-btn" aria-label="Down" disabled={i === list.length - 1} onClick={() => move(i, 1)}>
                  <ArrowDown size={14} />
                </button>
                <button
                  className="icon-btn"
                  aria-label="Remove"
                  data-testid={`gs-objective-remove-${i}`}
                  onClick={() => set('Remove an objective', (l) => l.filter((x) => x.id !== o.id))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
              <div className="obj-line">
                <select
                  value={o.goal}
                  data-testid={`gs-objective-goal-${i}`}
                  onChange={(e) => patch(o.id, 'Change an objective goal', { goal: e.target.value as GoalKind })}
                >
                  {GOALS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.name}
                    </option>
                  ))}
                </select>
                {(need === 'thing' || o.marker) && need !== 'flag' && need !== 'event' && (
                  <ObjectPick
                    level={level}
                    story={story}
                    goal={o.goal}
                    value={o.thing ?? null}
                    none={need === 'thing' ? 'Choose an object…' : 'No object (no marker)'}
                    testId={`gs-objective-thing-${i}`}
                    onChange={(thing) => patch(o.id, 'Choose an objective object', { thing })}
                  />
                )}
                {need === 'flag' && (
                  <input
                    value={o.flag ?? ''}
                    placeholder="Flag name"
                    data-testid={`gs-objective-flag-${i}`}
                    onChange={(e) => patch(o.id, 'Change an objective flag', { flag: e.target.value.trim() || null })}
                    // Stored as events and dialogues store flags (SIGNAL FOUND is signal_found); the game matches them either way.
                    onBlur={(e) => {
                      const f = flagName(e.target.value) || null;
                      if (f !== (o.flag ?? null)) patch(o.id, 'Change an objective flag', { flag: f });
                    }}
                  />
                )}
                {need === 'event' && (
                  <select
                    value={o.event ?? ''}
                    data-testid={`gs-objective-event-${i}`}
                    onChange={(e) => patch(o.id, 'Choose an objective event', { event: e.target.value || null })}
                  >
                    <option value="">Choose an event…</option>
                    {level.story.events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.name || ev.id}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="obj-line">
                <Toggle
                  checked={o.optional}
                  label="Side objective"
                  testId={`gs-objective-optional-${i}`}
                  onChange={(on) => patch(o.id, on ? 'Make a side objective' : 'Make an objective needed', { optional: on })}
                />
                <Toggle
                  checked={o.marker}
                  label="Marker on screen"
                  testId={`gs-objective-marker-${i}`}
                  onChange={(on) => patch(o.id, on ? 'Show an objective marker' : 'Hide an objective marker', { marker: on })}
                />
                {need === 'thing' && !o.thing && <span className="obj-warn">Choose the object it is about.</span>}
                {need === 'event' && !o.event && <span className="obj-warn">Choose the event.</span>}
                {need === 'flag' && !o.flag && <span className="obj-warn">Type the flag's name.</span>}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="gs-row">
        <button
          className="btn btn-small"
          data-testid="gs-objective-add"
          onClick={() => set('Add an objective', (l) => [...l, newObjective(l.length ? 'Reach the exit' : 'Find the exit', 'exit')])}
        >
          <Plus size={13} /> Add an objective
        </button>
        {list.length === 0 && <span className="muted tiny">No objectives: the HUD shows none on this map.</span>}
      </div>
    </section>
  );
}
