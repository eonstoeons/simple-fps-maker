/**
 * Game settings: how each difficulty changes the game, every weapon's and
 * enemy's numbers, the player's starting ammunition, the creator's own sounds
 * and looks (GameMediaTabs.tsx). No code needed:
 * every number is a box with limits that keep the game playable.
 */
import { RotateCcw, Search } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import {
  AMMO_NAMES,
  AMMO_TYPES,
  BOWS,
  CROSSBOWS,
  CLASSIC_ENEMY_DEFAULTS,
  DEFAULT_DIFFICULTY_LEVELS,
  DEFAULT_PLAYER,
  DEFAULT_WEAPONS,
  DIFFICULTIES,
  ENEMY_IDS,
  LIMITS,
  WEAPON_AMMO,
  WEAPON_IDS,
  enemySettingsOf,
  holdsOneRound,
  isArchery,
  isBow,
  isMelee,
  shotsWithReloads,
  startWeapons,
  handWeapon,
  weaponSettingsOf,
  withEnemySettings,
  withWeaponSettings,
} from '../../project/rules';
import { PACK_WEAPON_LIST, findPackWeapons, getPackWeapon, type PackWeapon } from '../../assets/weaponPacks';
import { CREATURE_GROUPS } from '../../assets/creatures';
import { CREATURE_LIST, type Creature } from '../../assets/library';
import { LibThumb } from './Sidebar';
import { FeelEditor } from './FeelEditor';
import { ListenInRoom, SoundTweakEditor } from './EnvAudioPanel';
import { feelKindOf } from '../../project/feel';
import { WEAPONS, feelSourceOf, type WeaponDef } from '../../runtime/weapons';
import { enemyThing, weaponThing } from '../../project/things';
import { enemyAt, enemyStrength, STRENGTHS, weaponAt, weaponStrength, type Strength } from '../../project/strength';
import type { ArcherySettings, Difficulty, DifficultyRules, EnemyId, EnemySettings, GameSettings, WeaponId, WeaponSettings } from '../../project/types';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Segmented, Toggle, escPutsBack } from './controls';
import { isTextEntry } from '../shortcuts';
import { SpriteThumb } from './SpriteThumb';
import { LooksTab, SoundsTab } from './GameMediaTabs';
import { TouchTab } from './TouchTab';
import { PowerupsTab } from './PowerupsTab';
import { MultiplayerSwitch, MultiplayerTab } from './MultiplayerTab';
import { FlashlightTab } from './FlashlightTab';
import { HandsTab } from './HandsTab';
import { AimingTab } from './AimingTab';
import { HudTab } from './HudTab';
import { EndlessTab } from './EndlessTab';
import { ProjectRespawnChoice } from './CheckpointPanel';

type Tab =
  'difficulty' | 'weapons' | 'enemies' | 'powerups' | 'player' | 'hands' | 'sounds' | 'looks' | 'touch' | 'multiplayer' | 'flashlight' | 'aiming' | 'hud' | 'endless';

/** Tabs that "just the basics" (Settings) leaves out. */
// Aiming is not here: it is on for new games, so beginners can see it and turn it off.
const ADVANCED_TABS: readonly Tab[] = ['sounds', 'looks', 'touch'];

/** A number for people: at most two decimals. */
const short = (n: number): string => String(Math.round(n * 100) / 100);

/** How a weapon that reloads after every shot gets its real rate, in its own numbers. */
function realRateTip(ws: WeaponSettings): string {
  const draw = ws.archery?.draw ?? 0;
  const gap = 1 / ws.shotsPerSecond;
  const parts = `${short(gap)} s between shots (1 ÷ ${short(ws.shotsPerSecond)}), then ${short(ws.reload)} s to reload`;
  return `One shot every ${short(gap + ws.reload + draw)} s: ${parts}${draw > 0 ? ` and ${short(draw)} s to draw it fully` : ''}.`;
}

/** A number box that keeps its text while typing and saves on Enter or leaving it. */
export function NumBox({
  value,
  min,
  max,
  step = 1,
  onChange,
  testId,
  suffix,
  disabled,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
  testId?: string;
  suffix?: string;
  disabled?: boolean;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const v = Number(text);
    if (!Number.isFinite(v) || text.trim() === '') return setText(String(value));
    const c = Math.max(min, Math.min(max, Math.round(v / step) * step));
    const clean = Math.round(c * 1000) / 1000;
    setText(String(clean));
    if (clean !== value) onChange(clean);
  };
  return (
    <span className="numbox">
      <input
        inputMode="decimal"
        value={disabled ? '—' : text}
        disabled={disabled}
        data-testid={testId}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        // Esc puts the number back (and leaves the box); the next Esc closes the window.
        data-esc-reverts=""
        onKeyDown={(e) => (e.key === 'Enter' ? (e.target as HTMLInputElement).blur() : escPutsBack(e, () => setText(String(value))))}
      />
      {suffix && <span className="numbox-suffix">{suffix}</span>}
    </span>
  );
}

/** The weapons tab in three groups, so the long list reads easily. */
const WEAPON_GROUPS: { name: string; tip: string; ids: readonly WeaponId[] }[] = [
  { name: 'Guns and close combat', tip: '', ids: WEAPON_IDS.filter((w) => !isArchery(w)) },
  { name: 'Bows', tip: 'Hold fire to draw, let go to shoot. The longer the draw, the harder and straighter the arrow.', ids: BOWS },
  { name: 'Crossbows', tip: 'They shoot at once and take a while to reload. The repeating crossbow holds several bolts.', ids: CROSSBOWS },
];

/** The weapon library's groups ("Pistols", "Swords"…), in the packs' order. */
const LIBRARY_GROUPS: { name: string; weapons: PackWeapon[] }[] = [...new Set(PACK_WEAPON_LIST.map((w) => w.group))].map((name) => ({
  name,
  weapons: PACK_WEAPON_LIST.filter((w) => w.group === name),
}));

/**
 * STARTW: the weapons to choose the starting weapon from: those it starts with now, the game's own, and the library
 * weapons placed on the maps (and the chosen one, wherever it comes from).
 */
function startChoices(settings: GameSettings, placed: string): { name: string; ids: WeaponId[] }[] {
  const now = startWeapons(settings);
  const own = WEAPON_IDS.filter((w) => !now.includes(w));
  const lib = [...new Set(placed.split(',').filter(Boolean))].filter((w) => getPackWeapon(w) && !now.includes(w as WeaponId)) as WeaponId[];
  return [
    { name: 'Weapons it starts with', ids: now },
    { name: "The game's own weapons", ids: own },
    { name: 'Library weapons on the maps', ids: lib },
  ].filter((g) => g.ids.length);
}

/** Pack weapons placed on any map of the project, as "id,id…" (a string, so the editor store can compare it). */
function placedPackWeapons(project: { levels: { floors: { things: { type: string }[] }[] }[] } | null | undefined): string {
  const ids = new Set<string>();
  for (const l of project?.levels ?? [])
    for (const f of l.floors) for (const t of f.things) if (t.type.startsWith('weapon_') && PACK_IDS.has(t.type.slice(7))) ids.add(t.type.slice(7));
  return [...ids].sort().join(',');
}
const PACK_IDS = new Set(PACK_WEAPON_LIST.map((w) => w.id));

/**
 * The weapons tab's rows, in groups: a search looks through every weapon; otherwise "show" picks the
 * game's own weapons, the library weapons in use (numbers changed, starting, or on a map), every
 * weapon, or one library group.
 */
function weaponTable(settings: GameSettings, q: string, show: string, used: ReadonlySet<string>): { name: string; tip: string; ids: readonly WeaponId[] }[] {
  const lib = (keep: (w: PackWeapon) => boolean) =>
    LIBRARY_GROUPS.map((g) => ({ name: g.name, tip: 'Weapon library', ids: g.weapons.filter(keep).map((w) => w.id as WeaponId) })).filter((g) => g.ids.length);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length) {
    const found = new Set(findPackWeapons({ search: q }).map((w) => w.id));
    const own = WEAPON_GROUPS.map((g) => ({ ...g, ids: g.ids.filter((w) => words.every((x) => `${w} ${weaponThing(w).name}`.toLowerCase().includes(x))) }));
    return [...own.filter((g) => g.ids.length), ...lib((w) => found.has(w.id))];
  }
  if (show === 'all') return [...WEAPON_GROUPS, ...lib(() => true)];
  if (show === 'used') return lib((w) => !!settings.weapons[w.id as WeaponId] || used.has(w.id));
  if (show.startsWith('group:')) return lib((w) => w.group === show.slice(6));
  return WEAPON_GROUPS;
}

/** A bow's or crossbow's arrow and bolt settings (the "More" row). */
const ARCHERY_FIELDS: { key: keyof ArcherySettings; label: string; tip: string; step: number; suffix?: string; bowOnly?: boolean }[] = [
  { key: 'draw', label: 'Draw time', tip: 'Seconds to draw fully. 0: no drawing, it shoots at once at full strength.', step: 0.05, suffix: 's', bowOnly: true },
  {
    key: 'minPower',
    label: 'Weakest shot',
    tip: 'Strength with no draw at all, in % of the full damage. 100: every shot does the same damage.',
    step: 5,
    suffix: '%',
    bowOnly: true,
  },
  { key: 'speed', label: 'Speed', tip: 'How fast arrows or bolts fly, in map cells a second.', step: 1 },
  { key: 'drop', label: 'Drop', tip: 'How much they fall in flight. 100: a normal arrow. 0: dead straight.', step: 5, suffix: '%' },
  { key: 'spread', label: 'Wander', tip: 'How far shots stray from the crosshair, in degrees. A full draw halves it.', step: 0.1, suffix: '°' },
  { key: 'headshot', label: 'Headshot', tip: 'Damage times this for a hit on the head.', step: 0.1, suffix: '×' },
  { key: 'crit', label: 'Critical chance', tip: 'Chance of a critical hit.', step: 1, suffix: '%' },
  { key: 'critMult', label: 'Critical damage', tip: 'Damage times this for a critical hit.', step: 0.1, suffix: '×' },
  { key: 'pierce', label: 'Passes through', tip: 'How many enemies one arrow or bolt can go through.', step: 1 },
  { key: 'recover', label: 'Pick up again', tip: 'Chance that one that hits a wall or floor can be picked up again.', step: 5, suffix: '%' },
];

const DIFF_ROWS: { key: keyof DifficultyRules; label: string; hint: string; suffix: string; lim: readonly [number, number] }[] = [
  { key: 'enemyHealth', label: 'Enemy health', hint: 'How much damage enemies take before they die.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemyDamage', label: 'Enemy damage', hint: 'How hard enemies hit.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemySpeed', label: 'Enemy speed', hint: 'How fast enemies move.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemyAggression', label: 'Enemy aggression', hint: 'How quickly enemies react and how often they attack.', suffix: '%', lim: LIMITS.percent },
  { key: 'enemySight', label: 'Enemy sight', hint: 'How far enemies can see the player.', suffix: '%', lim: LIMITS.percent },
  {
    key: 'enemyCount',
    label: 'Enemies that appear',
    hint: 'Share of the enemies you placed that are in the game. Which ones are left out is always the same.',
    suffix: '%',
    lim: LIMITS.enemyCount,
  },
  {
    key: 'playerDamage',
    label: 'Damage the player takes',
    hint: "From everything: enemies, fireballs and the player's own rockets.",
    suffix: '%',
    lim: LIMITS.percent,
  },
  {
    key: 'startHealth',
    label: 'Starting health',
    hint: 'Health at the start of the game (health packs fill up to 100).',
    suffix: 'hp',
    lim: LIMITS.startHealth,
  },
  { key: 'startAmmo', label: 'Starting ammo', hint: 'Of the starting ammunition set on the Player tab.', suffix: '%', lim: LIMITS.percent },
  { key: 'healthPickups', label: 'Health pack strength', hint: 'How much each health pack heals (normally 25).', suffix: '%', lim: LIMITS.percent },
  { key: 'ammoPickups', label: 'Ammo pickup size', hint: 'How much ammunition each ammo pickup and weapon pickup gives.', suffix: '%', lim: LIMITS.percent },
  // ADROP (owner, 2026-12-11): enemies sometimes leave a small ammo pack.
  {
    key: 'enemyAmmoDrops',
    label: 'Enemies that drop ammo',
    hint: 'Share of enemies that leave a small ammo pack when they die (for the weapon in hand). Enemies with a drop of their own always drop it. 0: none.',
    suffix: '%',
    lim: LIMITS.pickupCount,
  },
  {
    key: 'pickupCount',
    label: 'Supplies that appear',
    hint: 'Share of the health packs, armor and ammo you placed that are in the game.',
    suffix: '%',
    lim: LIMITS.pickupCount,
  },
];

/** Weak / Normal / Strong for one enemy or weapon; "Custom" when its numbers were changed by hand. */
function StrengthPick({ value, onPick, testId }: { value: Strength | 'custom'; onPick: (s: Strength) => void; testId: string }) {
  return (
    <span className="gs-strength">
      <Segmented
        value={value === 'custom' ? null : value}
        options={STRENGTHS.map((x) => ({ value: x.id, label: x.name, tip: x.tip }))}
        onChange={onPick}
        testId={testId}
      />
      {value === 'custom' && <small className="muted">Custom</small>}
    </span>
  );
}

/** One creature's numbers in Game settings → Enemies: a strength choice and five number boxes. */
function EnemyRow({
  id: e,
  settings,
  update,
  pic,
  name,
}: {
  id: EnemyId;
  settings: GameSettings;
  update: (label: string, fn: (s: GameSettings) => GameSettings) => void;
  pic: ReactNode;
  name?: string;
}) {
  const es = enemySettingsOf(settings, e);
  const info = { name: name ?? enemyThing(e).name };
  // Library creatures back at their pack's numbers are not stored (withEnemySettings).
  const set = (patch: Partial<EnemySettings>, what: string) =>
    update(`Change ${info.name.toLowerCase()} ${what}`, (s) => ({ ...s, enemies: withEnemySettings(s.enemies, e, { ...enemySettingsOf(s, e), ...patch }) }));
  return (
    <tr data-testid={`gs-enemy-${e}`}>
      <th>
        <span className="gs-thing">
          {pic}
          {info.name}
        </span>
      </th>
      <td>
        <StrengthPick value={enemyStrength(e, es)} testId={`gs-enemy-${e}-strength`} onPick={(k) => set(enemyAt(e, k), `strength (${k})`)} />
      </td>
      <td>
        <NumBox
          value={es.health}
          min={LIMITS.enemy.health[0]}
          max={LIMITS.enemy.health[1]}
          testId={`gs-enemy-${e}-health`}
          onChange={(v) => set({ health: v }, 'health')}
        />
      </td>
      <td>
        <NumBox
          value={es.damage}
          min={LIMITS.enemy.damage[0]}
          max={LIMITS.enemy.damage[1]}
          testId={`gs-enemy-${e}-damage`}
          onChange={(v) => set({ damage: v }, 'damage')}
        />
      </td>
      <td>
        <NumBox
          value={es.speed}
          min={LIMITS.enemy.speed[0]}
          max={LIMITS.enemy.speed[1]}
          step={0.1}
          testId={`gs-enemy-${e}-speed`}
          onChange={(v) => set({ speed: v }, 'speed')}
        />
      </td>
      <td>
        <NumBox
          value={es.aggression}
          min={LIMITS.enemy.aggression[0]}
          max={LIMITS.enemy.aggression[1]}
          testId={`gs-enemy-${e}-aggression`}
          onChange={(v) => set({ aggression: v }, 'aggression')}
        />
      </td>
      <td>
        <NumBox
          value={es.sight}
          min={LIMITS.enemy.sight[0]}
          max={LIMITS.enemy.sight[1]}
          testId={`gs-enemy-${e}-sight`}
          onChange={(v) => set({ sight: v }, 'sight')}
        />
      </td>
    </tr>
  );
}

/** Words to find a library creature by in Game settings. */
const creatureWords = (c: Creature) =>
  [c.name, c.family, CREATURE_GROUPS.find((g) => g.id === c.group)?.name ?? '', c.group, c.temper, c.moves, ...c.tags, ...c.packs].join(' ').toLowerCase();

/**
 * Library creatures' numbers: the ones on the project's maps and the ones already changed,
 * or any others found by searching, under their groups' headings.
 */
function CreatureNumbers({
  settings,
  update,
  basics,
}: {
  settings: GameSettings;
  update: (label: string, fn: (s: GameSettings) => GameSettings) => void;
  basics: boolean;
}) {
  const [q, setQ] = useState('');
  const levels = useEditor((s) => s.project?.levels);
  const used = new Set<string>();
  for (const l of levels ?? []) for (const f of l.floors) for (const t of f.things) if (t.type.startsWith('enemy_')) used.add(t.type.slice(6));
  for (const k of Object.keys(settings.enemies)) used.add(k);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? CREATURE_LIST.filter((c) => words.every((w) => creatureWords(c).includes(w))) : CREATURE_LIST.filter((c) => used.has(c.id));
  const shown = found.slice(0, 80);
  return (
    <div className="gs-creatures" data-testid="gs-creatures">
      <h4 className="gs-sub">Creatures from the library</h4>
      <input
        type="search"
        className="input"
        placeholder={`Search ${CREATURE_LIST.length} creatures by name, group or kind`}
        value={q}
        onChange={(e) => setQ(e.target.value)}
        data-testid="gs-creatures-search"
        aria-label="Search creatures"
      />
      {!shown.length && (
        <p className="muted" data-testid="gs-creatures-none">
          {words.length ? 'No creature matches.' : 'None on your maps yet. Search to change any creature’s numbers before you place it.'}
        </p>
      )}
      {shown.length > 0 && (
        <table className={`gs-table${basics ? ' basics' : ''}`}>
          <tbody>
            {CREATURE_GROUPS.flatMap((g) => {
              const list = shown.filter((c) => c.group === g.id);
              if (!list.length) return [];
              return [
                <tr key={`g-${g.id}`} className="gs-group">
                  <th colSpan={7}>{g.name}</th>
                </tr>,
                ...list.map((c) => (
                  <EnemyRow key={c.id} id={c.id} name={c.name} settings={settings} update={update} pic={<LibThumb id={`enemy_${c.id}`} size={28} />} />
                )),
              ];
            })}
          </tbody>
        </table>
      )}
      {found.length > shown.length && (
        <p className="muted">
          Showing {shown.length} of {found.length}: search for more.
        </p>
      )}
    </div>
  );
}

export function GameSettingsDialog({ tab: first }: { tab?: Tab }) {
  /** Bows and crossbows whose arrow or bolt settings are open. */
  const [more, setMore] = useState<Set<WeaponId>>(() => new Set());
  /** Weapons whose feel (recoil, cases, handling) is open. */
  const [feelOpen, setFeelOpen] = useState<Set<WeaponId>>(() => new Set());
  /** Weapons whose sound (environmental audio: reverb, reach, muffling…) is open. */
  const [soundOpen, setSoundOpen] = useState<Set<WeaponId>>(() => new Set());
  const settings = useEditor((s) => s.project?.settings);
  const studioWeapons = useEditor((s) => s.project?.weapons) ?? [];
  const basics = useEditor((s) => s.settings.basics);
  const [tab, setTab] = useState<Tab>(first ?? 'difficulty');
  const [diff, setDiff] = useState<Difficulty>(settings?.difficulty.default ?? 'medium');
  /** The Weapons tab: what to search for, and which weapons to show without a search. */
  const [weaponQuery, setWeaponQuery] = useState('');
  const [weaponShow, setWeaponShow] = useState('own');
  const placed = useEditor((s) => placedPackWeapons(s.project));
  // Ctrl+Z / Ctrl+Y undo and redo changes made here (out of a text box, where they undo the typing).
  // Only those: a map edit made before the window opened is never undone behind it (EDT-46 G2).
  useEffect(() => {
    const base = store.getState().past.at(-1);
    let undone = 0;
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (!(e.ctrlKey || e.metaKey) || (k !== 'z' && k !== 'y') || isTextEntry(e.target)) return;
      e.preventDefault();
      const { past } = store.getState();
      if (k === 'y' || e.shiftKey) {
        if (undone > 0) {
          undone--;
          store.redo();
        }
      } else if (past.length && past.at(-1) !== base) {
        undone++;
        store.undo();
      } else store.log('info', 'Nothing changed in Game settings to undo. Close it to undo map edits.', true);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  if (!settings) return null;
  const close = () => store.closeDialog();
  const update = (label: string, fn: (s: GameSettings) => GameSettings) => store.updateGameSettings(label, fn);
  const setLevel = (d: Difficulty, patch: Partial<DifficultyRules>, label: string) =>
    update(label, (s) => ({
      ...s,
      difficulty: { ...s.difficulty, levels: { ...s.difficulty.levels, [d]: { ...s.difficulty.levels[d], ...patch } } },
    }));
  const lv = settings.difficulty.levels[diff];

  return (
    <Modal
      title="Game settings"
      onClose={close}
      wide
      testId="game-settings"
      footer={
        <button className="btn btn-primary" data-testid="game-settings-done" onClick={close}>
          Done
        </button>
      }
    >
      <MultiplayerSwitch settings={settings} onOpen={() => setTab('multiplayer')} />
      <Segmented
        value={tab}
        testId="game-settings-tabs"
        options={(
          [
            { value: 'difficulty', label: 'Difficulty' },
            { value: 'weapons', label: 'Weapons' },
            { value: 'enemies', label: 'Enemies' },
            { value: 'powerups', label: 'Power-ups' },
            { value: 'player', label: 'Player' },
            { value: 'hands', label: 'Hands' },
            { value: 'flashlight', label: 'Flashlight' },
            { value: 'aiming', label: 'Aiming' },
            { value: 'sounds', label: 'Sounds' },
            { value: 'looks', label: 'Looks' },
            { value: 'hud', label: 'HUD' },
            { value: 'touch', label: 'Phone controls' },
            { value: 'multiplayer', label: 'Multiplayer' },
            { value: 'endless', label: 'Endless' },
          ] as { value: Tab; label: string }[]
        ).filter((o) => !basics || !ADVANCED_TABS.includes(o.value) || o.value === tab)}
        onChange={setTab}
      />
      {basics && (
        <p className="muted tiny" data-testid="gs-basics-note">
          Showing just the basics.{' '}
          <button className="link-btn" onClick={() => store.updateSettings({ basics: false })}>
            Show every tab
          </button>
        </p>
      )}

      {tab === 'difficulty' && (
        <div className="gs-body" data-testid="gs-difficulty">
          <div className="gs-row">
            <span className="gs-label">The game starts on</span>
            <Segmented
              value={settings.difficulty.default}
              testId="gs-default-difficulty"
              options={DIFFICULTIES.map((d) => ({ value: d, label: settings.difficulty.levels[d].name }))}
              onChange={(d) => update('Change starting difficulty', (s) => ({ ...s, difficulty: { ...s.difficulty, default: d } }))}
            />
          </div>
          <div className="gs-row">
            <Toggle
              checked={settings.difficulty.playerChooses}
              onChange={(on) =>
                update(on ? 'Let players choose difficulty' : 'Fix the difficulty', (s) => ({ ...s, difficulty: { ...s.difficulty, playerChooses: on } }))
              }
              label="Players choose the difficulty when they start"
              testId="gs-player-chooses"
            />
          </div>
          <p className="muted">
            {settings.difficulty.playerChooses
              ? 'Players pick one of the four at the start of your game.'
              : `Everyone plays on ${settings.difficulty.levels[settings.difficulty.default].name}. You can still test every difficulty from the pause menu.`}
          </p>
          <div className="gs-row">
            <Toggle
              checked={settings.stuckHelp !== false}
              onChange={(on) =>
                update(on ? 'Turn on help when stuck' : 'Turn off help when stuck', (s) => {
                  const { stuckHelp: _was, ...rest } = s;
                  return on ? rest : { ...rest, stuckHelp: false };
                })
              }
              label="Help when stuck"
              testId="gs-stuck-help"
            />
          </div>
          <p className="muted">
            A player who makes no progress for a few minutes is shown the way to the next key, door or exit: a marker, and the route on the map. The pause menu
            has &ldquo;I&rsquo;m stuck&rdquo; to show it at once. Campaign and co-op maps.
          </p>
          <div className="gs-row">
            <Toggle
              checked={settings.preventResourceSoftlocks === true}
              onChange={(on) =>
                update(on ? 'Turn on prevent resource softlocks' : 'Turn off prevent resource softlocks', (s) => {
                  const { preventResourceSoftlocks: _was, ...rest } = s;
                  return on ? { ...rest, preventResourceSoftlocks: true } : rest;
                })
              }
              label="Prevent resource softlocks"
              testId="gs-prevent-softlocks"
            />
          </div>
          <p className="muted">
            A player who dies and comes back at a checkpoint (or at the start of the map) has at least half health, a little ammo for the weapons they
            started the map with, and a knife if they have no close-up weapon, so they never get stuck dying again and again. It only tops up what is
            missing. Campaign maps played alone.
          </p>
          {/* CKGEN (checkpoint spec Blocks 5-6): one checkpoint behavior for every map; checkpoints themselves never change. */}
          <div className="gs-checkpoints" data-testid="gs-checkpoints">
            <ProjectRespawnChoice testId="gs-checkpoint-respawn" />
            <p className="muted">
              For every Campaign and Co-op map of this game, at once: the checkpoints stay where they are, with the same numbers, and nothing is generated
              again. Players can also switch it for their own game in the pause menu. Never in Deathmatch, Team or Horde.
            </p>
          </div>
          <hr className="gs-rule" />
          <div className="gs-row">
            <span className="gs-label">Edit</span>
            <Segmented
              value={diff}
              testId="gs-edit-difficulty"
              options={DIFFICULTIES.map((d) => ({ value: d, label: settings.difficulty.levels[d].name }))}
              onChange={setDiff}
            />
          </div>
          <div className="gs-grid">
            <label className="gs-field wide">
              <span>Name</span>
              <input
                className="text-input"
                defaultValue={lv.name}
                key={`${diff}-name-${lv.name}`}
                maxLength={40}
                data-testid="gs-diff-name"
                onBlur={(e) =>
                  e.target.value.trim() && e.target.value.trim() !== lv.name && setLevel(diff, { name: e.target.value.trim() }, 'Rename difficulty')
                }
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
            </label>
            <label className="gs-field wide">
              <span>Description (shown to players)</span>
              <textarea
                className="text-input"
                rows={2}
                maxLength={300}
                defaultValue={lv.description}
                key={`${diff}-desc-${lv.description}`}
                data-testid="gs-diff-description"
                onBlur={(e) => e.target.value !== lv.description && setLevel(diff, { description: e.target.value }, 'Change difficulty description')}
              />
            </label>
            {DIFF_ROWS.map((r) => (
              <label key={r.key} className="gs-field" data-tip={r.hint}>
                <span>{r.label}</span>
                <NumBox
                  value={lv[r.key] as number}
                  min={r.lim[0]}
                  max={r.lim[1]}
                  suffix={r.suffix}
                  testId={`gs-diff-${r.key}`}
                  onChange={(v) => setLevel(diff, { [r.key]: v } as Partial<DifficultyRules>, `Change ${r.label.toLowerCase()} on ${lv.name}`)}
                />
              </label>
            ))}
          </div>
          <button className="mini-btn" data-testid="gs-diff-reset" onClick={() => setLevel(diff, { ...DEFAULT_DIFFICULTY_LEVELS[diff] }, `Reset ${lv.name}`)}>
            <RotateCcw size={13} /> Reset {lv.name} to the usual numbers
          </button>
        </div>
      )}

      {tab === 'weapons' && (
        <div className="gs-body" data-testid="gs-weapons">
          <div className="gs-weapons-own" data-testid="gs-your-weapons">
            <span className="muted">
              {studioWeapons.length
                ? `Your weapons (made in the Weapon Studio, their numbers set there): ${studioWeapons.map((w) => w.name).join(', ')}`
                : 'Make a weapon of your own: describe it or pick a kind, then set its numbers, firing, aiming, look and sound.'}
            </span>
            <button className="btn btn-small" onClick={() => store.openDialog({ kind: 'weapon-studio' })} data-testid="gs-weapon-studio">
              Weapon Studio…
            </button>
          </div>
          <div className="gs-weapons-find">
            <label className="lib-search">
              <Search size={14} />
              <input
                type="search"
                placeholder="Search every weapon"
                value={weaponQuery}
                onChange={(e) => setWeaponQuery(e.target.value)}
                data-testid="gs-weapons-search"
                aria-label="Search every weapon"
              />
            </label>
            <select
              className="select"
              value={weaponShow}
              onChange={(e) => setWeaponShow(e.target.value)}
              disabled={!!weaponQuery.trim()}
              data-testid="gs-weapons-show"
              aria-label="Show weapons"
            >
              <option value="own">The game's own weapons ({WEAPON_IDS.length})</option>
              <option value="used">
                Library weapons in use ({weaponTable(settings, '', 'used', new Set(placed.split(',').filter(Boolean))).reduce((n, g) => n + g.ids.length, 0)})
              </option>
              <option value="all">Every weapon ({WEAPON_IDS.length + PACK_WEAPON_LIST.length})</option>
              <optgroup label="Weapon library">
                {LIBRARY_GROUPS.map((g) => (
                  <option key={g.name} value={`group:${g.name}`}>
                    {g.name} ({g.weapons.length})
                  </option>
                ))}
              </optgroup>
            </select>
          </div>
          <div className="gs-row">
            <Toggle
              checked={settings.viewKick !== false}
              onChange={(on) =>
                update(on ? 'Shots kick the view' : 'Shots do not kick the view', (s) => {
                  const { viewKick: _was, ...rest } = s;
                  return on ? rest : { ...rest, viewKick: false };
                })
              }
              label="Shots kick the view (recoil)"
              testId="gs-view-kick"
            />
          </div>
          <p className="muted">
            Each weapon kicks as its kind does (Feel… under its name: recoil, cases and how it moves in the hands). Off, the view and the aim stay still; the
            weapon picture still kicks. Players can calm it further for themselves (Options: Calm screen, Head bob).
          </p>
          <p className="muted" data-testid="gs-start-weapons">
            Starts with:{' '}
            {startWeapons(settings)
              .map((w) => weaponThing(w).name)
              .join(', ') || 'the knife (nothing is ticked)'}
            . In hand: {weaponThing(handWeapon(startWeapons(settings).length ? startWeapons(settings) : ['knife'], settings.player.startWeapon)).name}.
          </p>
          {/* STARTW (owner, 2026-12-11): the weapon the player holds when the game starts. */}
          <label className="gs-start-weapon" data-tip="The weapon in the player's hands when the game starts (and after a respawn). It is always carried: choosing one ticks its Start with box.">
            <span>Starting weapon</span>
            <select
              className="select"
              data-testid="gs-start-weapon"
              value={settings.player.startWeapon ?? ''}
              onChange={(e) => {
                const w = e.target.value as WeaponId | '';
                if (!w)
                  update('Starting weapon: automatic', (s) => {
                    const { startWeapon: _was, ...player } = s.player;
                    return { ...s, player };
                  });
                else
                  update(`Start with the ${weaponThing(w).name.toLowerCase()} in hand`, (s) => ({
                    ...s,
                    player: { ...s.player, startWeapon: w },
                    weapons: weaponSettingsOf(s, w).start ? s.weapons : withWeaponSettings(s.weapons, w, { ...weaponSettingsOf(s, w), start: true }),
                  }));
              }}
            >
              <option value="">Automatic (the pistol, else the first gun it starts with)</option>
              {startChoices(settings, placed).map((g) => (
                <optgroup key={g.name} label={g.name}>
                  {g.ids.map((w) => (
                    <option key={w} value={w}>
                      {weaponThing(w).name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <table className={`gs-table${basics ? ' basics' : ''}`}>
            <thead>
              <tr>
                <th />
                <th data-tip="Quick choice: weaker or stronger than the built-in damage and rate of fire.">Strength</th>
                <th className="gs-num" data-tip="Damage per bullet, shotgun pellet, rocket, arrow or bolt (a fully drawn bow).">
                  Damage
                </th>
                <th
                  className="gs-num"
                  data-tip="Shots a second while the magazine has rounds. A reload takes its Reload time on top, so with Magazine 1 a weapon fires once every 1 ÷ Shots/s + Reload seconds, and a bow also needs the time to draw it fully. For those, the real rate is shown under the number."
                >
                  Shots / s
                </th>
                <th className="gs-num" data-tip="Rounds before it needs a reload.">
                  Magazine
                </th>
                <th className="gs-num" data-tip="Seconds a reload takes.">
                  Reload
                </th>
                <th className="gs-num" data-tip="How far a shot reaches, in map cells.">
                  Range
                </th>
                <th data-tip="The player has it from the start of the game.">Start with</th>
              </tr>
            </thead>
            <tbody>
              {weaponTable(settings, weaponQuery, weaponShow, new Set(placed.split(',').filter(Boolean))).flatMap((g) => [
                <tr key={`group-${g.name}`} className="gs-group">
                  <th colSpan={8}>
                    {g.name}
                    {g.tip && <small>{g.tip}</small>}
                  </th>
                </tr>,
                ...g.ids.flatMap((w) => {
                  const ws = weaponSettingsOf(settings, w);
                  const info = weaponThing(w);
                  // A library weapon's numbers are stored only while they differ from its own (withWeaponSettings).
                  const set = (patch: Partial<WeaponSettings>, what: string) =>
                    update(`Change ${info.name.toLowerCase()} ${what}`, (s) => ({
                      ...s,
                      weapons: withWeaponSettings(s.weapons, w, { ...weaponSettingsOf(s, w), ...patch }),
                    }));
                  const knife = isMelee(w);
                  const bow = isBow(w);
                  const ar = ws.archery;
                  const open = more.has(w);
                  // Its feel: Weapon Studio weapons' is set in the studio (their numbers are kept in their design).
                  const wdef = (WEAPONS as unknown as Record<string, WeaponDef>)[w];
                  const feels = !knife && !!wdef?.feel && !w.startsWith('ws_');
                  const feelShown = feels && feelOpen.has(w);
                  const soundShown = soundOpen.has(w);
                  const row = (
                    <tr key={w} data-testid={`gs-weapon-${w}`}>
                      <th>
                        <span className="gs-thing">
                          <SpriteThumb id={info.sprite} size={28} />
                          {info.name}
                        </span>
                        <small>
                          {WEAPON_AMMO[w] ? `uses ${AMMO_NAMES[WEAPON_AMMO[w]!].toLowerCase()}` : 'no ammo'}
                          {ar && (
                            <button
                              className="link-btn gs-more"
                              data-testid={`gs-weapon-${w}-more`}
                              aria-expanded={open}
                              onClick={() =>
                                setMore((m) => {
                                  const n = new Set(m);
                                  if (open) n.delete(w);
                                  else n.add(w);
                                  return n;
                                })
                              }
                            >
                              {open ? 'Less' : bow ? 'Arrows…' : 'Bolts…'}
                            </button>
                          )}
                          {feels && (
                            <button
                              className="link-btn gs-more"
                              data-testid={`gs-weapon-${w}-feel`}
                              aria-expanded={feelShown}
                              data-tip="How it kicks, what it throws out and how it moves in the hands."
                              onClick={() =>
                                setFeelOpen((m) => {
                                  const n = new Set(m);
                                  if (feelShown) n.delete(w);
                                  else n.add(w);
                                  return n;
                                })
                              }
                            >
                              {feelShown ? 'Less' : ws.feel ? 'Feel… (changed)' : 'Feel…'}
                            </button>
                          )}
                          <button
                            className="link-btn gs-more"
                            data-testid={`gs-weapon-${w}-sound`}
                            aria-expanded={soundShown}
                            data-tip="How its shots sound in the world: volume, reverb, reach, muffling by walls."
                            onClick={() =>
                              setSoundOpen((m) => {
                                const n = new Set(m);
                                if (soundShown) n.delete(w);
                                else n.add(w);
                                return n;
                              })
                            }
                          >
                            {soundShown ? 'Less' : ws.sound ? 'Sound… (changed)' : 'Sound…'}
                          </button>
                        </small>
                      </th>
                      <td>
                        <StrengthPick
                          value={weaponStrength(w, ws)}
                          testId={`gs-weapon-${w}-strength`}
                          onPick={(k) => set(weaponAt(w, k, ws), `strength (${k})`)}
                        />
                      </td>
                      <td>
                        <NumBox
                          value={ws.damage}
                          min={LIMITS.weapon.damage[0]}
                          max={LIMITS.weapon.damage[1]}
                          testId={`gs-weapon-${w}-damage`}
                          onChange={(v) => set({ damage: v }, 'damage')}
                        />
                      </td>
                      <td>
                        <NumBox
                          value={ws.shotsPerSecond}
                          min={LIMITS.weapon.shotsPerSecond[0]}
                          max={LIMITS.weapon.shotsPerSecond[1]}
                          step={0.05}
                          testId={`gs-weapon-${w}-rate`}
                          onChange={(v) => set({ shotsPerSecond: v }, 'fire rate')}
                        />
                        {holdsOneRound(w, ws) && (
                          <small className="gs-real-rate" data-testid={`gs-weapon-${w}-real-rate`} data-tip={realRateTip(ws)}>
                            ≈ {short(shotsWithReloads(w, ws))}/s with reloads
                          </small>
                        )}
                      </td>
                      <td>
                        <NumBox
                          value={ws.magazine}
                          min={LIMITS.weapon.magazine[0]}
                          max={LIMITS.weapon.magazine[1]}
                          disabled={knife || bow}
                          testId={`gs-weapon-${w}-magazine`}
                          onChange={(v) => set({ magazine: v }, 'magazine')}
                        />
                      </td>
                      <td>
                        <NumBox
                          value={ws.reload}
                          min={LIMITS.weapon.reload[0]}
                          max={LIMITS.weapon.reload[1]}
                          step={0.05}
                          suffix="s"
                          disabled={knife}
                          testId={`gs-weapon-${w}-reload`}
                          onChange={(v) => set({ reload: v }, 'reload time')}
                        />
                      </td>
                      <td>
                        <NumBox
                          value={ws.range}
                          min={LIMITS.weapon.range[0]}
                          max={LIMITS.weapon.range[1]}
                          step={0.05}
                          testId={`gs-weapon-${w}-range`}
                          onChange={(v) => set({ range: v }, 'range')}
                        />
                      </td>
                      <td className="center">
                        <input
                          type="checkbox"
                          checked={ws.start}
                          data-testid={`gs-weapon-${w}-start`}
                          onChange={(e) =>
                            // STARTW: unticking the starting weapon also sets the starting weapon back to automatic.
                            !e.target.checked && settings.player.startWeapon === w
                              ? update(`Change ${info.name.toLowerCase()} not at the start`, (s) => {
                                  const { startWeapon: _was, ...player } = s.player;
                                  return { ...s, player, weapons: withWeaponSettings(s.weapons, w, { ...weaponSettingsOf(s, w), start: false }) };
                                })
                              : set({ start: e.target.checked }, e.target.checked ? 'at the start' : 'not at the start')
                          }
                        />
                      </td>
                    </tr>
                  );
                  const feelRow = feelShown ? (
                    <tr key={`${w}-feel`} className="gs-archery" data-testid={`gs-feel-${w}`}>
                      <td colSpan={8}>
                        <FeelEditor
                          base={wdef.feel!}
                          over={ws.feel}
                          kind={feelKindOf(feelSourceOf(wdef, getPackWeapon(w)))}
                          rate={1 / Math.max(0.05, ws.shotsPerSecond)}
                          auto={!wdef.semi && !ar && ws.shotsPerSecond >= 4}
                          archery={!!ar}
                          testId={`gs-feel-${w}-editor`}
                          onChange={(next, what) =>
                            update(`Change ${info.name.toLowerCase()} ${what}`, (s) => {
                              const { feel: _was, ...rest } = weaponSettingsOf(s, w);
                              return { ...s, weapons: withWeaponSettings(s.weapons, w, next ? { ...rest, feel: next } : rest) };
                            })
                          }
                        />
                        <button className="btn btn-small" onClick={() => store.tryWeapon(w, info.name.toLowerCase())} data-testid={`gs-feel-${w}-try`}>
                          Try it in a test range
                        </button>
                      </td>
                    </tr>
                  ) : null;
                  const soundRow = soundShown ? (
                    <tr key={`${w}-sound`} className="gs-archery" data-testid={`gs-wsound-${w}`}>
                      <td colSpan={8}>
                        <SoundTweakEditor
                          tweak={ws.sound}
                          reach={w === 'rocket' || w === 'grenade' ? 36 : 24}
                          testId={`gs-wsound-${w}-editor`}
                          onChange={(next, what) =>
                            update(`Change ${info.name.toLowerCase()} sound: ${what}`, (s) => {
                              const { sound: _was, ...rest } = weaponSettingsOf(s, w);
                              return { ...s, weapons: withWeaponSettings(s.weapons, w, next ? { ...rest, sound: next } : rest) };
                            })
                          }
                        />
                        <ListenInRoom sound={wdef?.sound?.preset ?? wdef?.base ?? w} own={ws.sound} testId={`gs-wsound-${w}-listen`} />
                      </td>
                    </tr>
                  ) : null;
                  const extra = [...(feelRow ? [feelRow] : []), ...(soundRow ? [soundRow] : [])];
                  if (!ar || !open) return [row, ...extra];
                  return [
                    row,
                    ...extra,
                    <tr key={`${w}-archery`} className="gs-archery" data-testid={`gs-archery-${w}`}>
                      <td colSpan={8}>
                        <div className="gs-archery-grid">
                          {ARCHERY_FIELDS.filter((f) => bow || !f.bowOnly).map((f) => (
                            <label key={f.key} data-tip={f.tip}>
                              <span>{f.label}</span>
                              <NumBox
                                value={ar[f.key]}
                                min={LIMITS.archery[f.key][0]}
                                max={LIMITS.archery[f.key][1]}
                                step={f.step}
                                suffix={f.suffix}
                                testId={`gs-archery-${w}-${f.key}`}
                                onChange={(v) => set({ archery: { ...ar, [f.key]: v } }, f.label.toLowerCase())}
                              />
                            </label>
                          ))}
                        </div>
                        {bow && (
                          <p className="muted">
                            {ar.draw === 0
                              ? 'Shoots at once, at full strength (no drawing).'
                              : ar.minPower >= 100
                                ? `Draws in ${ar.draw} s; every arrow does ${ws.damage} damage.`
                                : `Draws in ${ar.draw} s: from ${Math.round((ws.damage * ar.minPower) / 100)} damage (a quick tap) to ${ws.damage} (fully drawn).`}
                          </p>
                        )}
                      </td>
                    </tr>,
                  ];
                }),
              ])}
            </tbody>
          </table>
          <p className="muted">
            If no weapon is ticked under "Start with", the player starts with the knife. Number keys pick weapons by slot (1 to 9, then 0 for crossbows);
            pressing a key again goes to the next weapon in that slot.
          </p>
          <button
            className="mini-btn"
            data-testid="gs-weapons-reset"
            onClick={() => update('Reset weapons', (s) => ({ ...s, weapons: structuredClone(DEFAULT_WEAPONS) }))}
          >
            <RotateCcw size={13} /> Reset every weapon
          </button>
        </div>
      )}

      {tab === 'enemies' && (
        <div className="gs-body" data-testid="gs-enemies">
          <table className={`gs-table${basics ? ' basics' : ''}`}>
            <thead>
              <tr>
                <th />
                <th data-tip="Quick choice: weaker or stronger than the built-in numbers.">Strength</th>
                <th className="gs-num" data-tip="How much damage it takes to kill.">
                  Health
                </th>
                <th className="gs-num" data-tip="Damage per hit (per bullet for the soldier, per fireball for the demon).">
                  Damage
                </th>
                <th className="gs-num" data-tip="Map cells per second. The player walks at 3.4 and runs at 5.6.">
                  Speed
                </th>
                <th className="gs-num" data-tip="0 to 100: how quickly it reacts and how often it attacks.">
                  Aggression
                </th>
                <th className="gs-num" data-tip="How far it can see the player, in map cells.">
                  Sight
                </th>
              </tr>
            </thead>
            <tbody>
              {ENEMY_IDS.map((e) => (
                <EnemyRow key={e} id={e} settings={settings} update={update} pic={<SpriteThumb id={enemyThing(e).sprite} size={28} />} />
              ))}
            </tbody>
          </table>
          <p className="muted">
            These are the numbers on Medium; the Difficulty tab makes them stronger or weaker. A placed enemy can have its own numbers too (select it on the
            map).
          </p>
          {CREATURE_LIST.length > 0 && <CreatureNumbers settings={settings} update={update} basics={basics} />}
          <button
            className="mini-btn"
            data-testid="gs-enemies-reset"
            onClick={() => update('Reset enemies', (s) => ({ ...s, enemies: structuredClone(CLASSIC_ENEMY_DEFAULTS) }))}
          >
            <RotateCcw size={13} /> Reset every enemy
          </button>
        </div>
      )}

      {tab === 'player' && (
        <div className="gs-body" data-testid="gs-player">
          <p className="muted">
            Spare ammunition the player starts the game with (on Medium; the Difficulty tab scales it). Magazines of starting weapons start full.
          </p>
          <div className="gs-grid">
            {AMMO_TYPES.map((a) => (
              <label key={a} className="gs-field">
                <span>{AMMO_NAMES[a]}</span>
                <NumBox
                  value={settings.player.startAmmo[a]}
                  min={LIMITS.startAmmo[0]}
                  max={LIMITS.startAmmo[1]}
                  testId={`gs-player-${a}`}
                  onChange={(v) =>
                    update(`Change starting ${AMMO_NAMES[a].toLowerCase()}`, (s) => ({
                      ...s,
                      player: { ...s.player, startAmmo: { ...s.player.startAmmo, [a]: v } },
                    }))
                  }
                />
              </label>
            ))}
          </div>
          <p className="muted">Starting health is set per difficulty. Health, weapons and ammo carry over from one map to the next; keys do not.</p>
          <h4 className="gs-sub">Moving</h4>
          <div className="gs-grid">
            <label className="gs-field">
              <span>Walking speed</span>
              <NumBox
                value={settings.player.walkSpeed}
                min={LIMITS.speed[0]}
                max={LIMITS.speed[1]}
                step={0.2}
                suffix=" cells/s"
                testId="gs-player-walk"
                onChange={(v) => update('Change walking speed', (s) => ({ ...s, player: { ...s.player, walkSpeed: v } }))}
              />
            </label>
            <label className="gs-field">
              <span>Running speed (Shift)</span>
              <NumBox
                value={settings.player.runSpeed}
                min={LIMITS.speed[0]}
                max={LIMITS.speed[1]}
                step={0.2}
                suffix=" cells/s"
                testId="gs-player-run"
                onChange={(v) => update('Change running speed', (s) => ({ ...s, player: { ...s.player, runSpeed: v } }))}
              />
            </label>
            <label className="gs-field">
              <span>Head bob</span>
              <NumBox
                value={settings.player.viewBob}
                min={LIMITS.viewBob[0]}
                max={LIMITS.viewBob[1]}
                suffix="%"
                testId="gs-player-bob"
                onChange={(v) => update('Change head bob', (s) => ({ ...s, player: { ...s.player, viewBob: v } }))}
              />
            </label>
          </div>
          <p className="muted">
            Speeds are in map cells per second (default {DEFAULT_PLAYER.walkSpeed} walking, {DEFAULT_PLAYER.runSpeed} running). Head bob is how much the view
            rises and falls with each step (0 turns it off); players can also switch it off in their options.
          </p>
          <button className="mini-btn" onClick={() => update('Reset player settings', (s) => ({ ...s, player: structuredClone(DEFAULT_PLAYER) }))}>
            <RotateCcw size={13} /> Reset
          </button>
        </div>
      )}
      {tab === 'powerups' && <PowerupsTab settings={settings} />}
      {tab === 'hands' && <HandsTab settings={settings} />}
      {tab === 'sounds' && <SoundsTab settings={settings} />}
      {tab === 'looks' && <LooksTab settings={settings} />}
      {tab === 'touch' && <TouchTab settings={settings} />}
      {tab === 'multiplayer' && <MultiplayerTab settings={settings} />}
      {tab === 'flashlight' && <FlashlightTab settings={settings} />}
      {tab === 'aiming' && <AimingTab settings={settings} />}
      {tab === 'hud' && <HudTab settings={settings} />}
      {tab === 'endless' && <EndlessTab settings={settings} />}
    </Modal>
  );
}
