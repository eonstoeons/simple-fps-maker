/**
 * The Generate screen (Maps panel → Generate map): a whole map from a few choices, made by the built-in generator
 * (src/project/generator: pure and seeded, so a map code and the same choices make the same map again). The preview
 * shows the map from above and from its start, a one-line summary, the hand-made feel score with plain notes on its
 * weak parts, and the music picked for it. Keep adds it to the project in one step (one undo).
 */
import { ChevronDown, ChevronRight, Dices, ListOrdered, LoaderCircle, Music, Play, RefreshCw, Sparkles, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { MOODS, MUSIC_LIBRARY, type MoodId } from '../../music';
import {
  GEN_MODES,
  MODE_INFO,
  RULES,
  SETTING_IDS,
  SETTING_INFO,
  SIZE_IDS,
  allThemes,
  codeFrom,
  cleanCode,
  generateMap,
  repickMusic,
  withMusic,
  type GenMode,
  type GenOptions,
  type GenResult,
  type LightMood,
  type WeaponChoice,
} from '../../project/generator';
import { LAYOUT_IDS, LAYOUTS, PERSONALITIES, PERSONALITY_IDS, type LayoutId } from '../../project/generator/archetypes';
import { themeKit } from '../../project/generator/catalog';
import { HORDE_STYLES, HORDE_STYLE_INFO } from '../../project/generator/horde';
import { MATCH_PRESETS, presetOptions } from '../../project/generator/matchPresets';
import { CAMPAIGN_PRESETS, FORM_NAMES, campaignPresetOptions } from '../../project/generator/campaignPresets';
import { placeKindsFor } from '../../project/generator/places';
import { FORM_IDS } from '../../project/generator/plan';
import { addGenerated, addRun, contextOf, generateRun } from '../../project/generator/project';
import { LOCK_KEYS, randomOptions, type LockKey } from '../../project/generator/randomize';
import { SCORE_NAMES, diagnose, type ScorePart } from '../../project/generator/score';
import { WEATHER_KINDS, WEATHER_NAMES, type Difficulty, type WeatherKind } from '../../project/types';
import { mapShot } from '../mapShots';
import { PowerGenField } from './PowerDuration';
import { drawThumbnail } from '../map/render';
import { textureCache } from '../map/textureCache';
import { store, useEditor } from '../store';
import { ArtThumb } from './ArtThumb';
import { Modal } from './Dialogs';
import { Field, Segmented, Slider, Stepper, Toggle } from './controls';
import { PlainSelect } from './storyControls';
import { BoomerSection, BoomerToggle, useBoomerMode } from './BoomerMode';
import { CHECKPOINT_DENSITIES, DENSITY_INFO } from '../../project/checkpointgen/density';
import { ENEMY_DENSITIES, ENEMY_DENSITY } from '../../project/generator/rules';
import { respawnOf, withRespawn, type RespawnChoice } from '../../project/checkpointgen/respawn';
import { CheckpointRespawnChoice } from './CheckpointPanel';

interface Saved {
  options: Partial<GenOptions>;
  locks: LockKey[];
  chaos: number;
  run: { count: number; varyThemes: boolean; sameMusic: boolean };
  more: boolean;
}
const LS = 'sfm.generate.last';
const SAVED: Saved = { options: {}, locks: [], chaos: 20, run: { count: 4, varyThemes: false, sameMusic: true }, more: false };
function loadSaved(): Saved {
  try {
    const v = JSON.parse(localStorage.getItem(LS) ?? 'null');
    return v && typeof v === 'object' ? { ...SAVED, ...v, run: { ...SAVED.run, ...(v.run ?? {}) } } : SAVED;
  } catch {
    return SAVED;
  }
}
function save(s: Saved): void {
  try {
    localStorage.setItem(LS, JSON.stringify(s));
  } catch {
    // Private browsing: choices are not remembered.
  }
}
/** A new map code (the core itself never uses chance: only the screen picks new codes). */
const newCode = () => codeFrom(crypto.getRandomValues(new Uint32Array(1))[0]);

const WEAPONS: { value: WeaponChoice; label: string; tip: string }[] = [
  { value: 'theme', label: 'Theme', tip: "Weapons that fit the theme (from its asset packs and the game's own)." },
  { value: 'game', label: "My game's", tip: 'Only the weapons your game already uses.' },
  { value: 'any', label: 'Anything', tip: 'Any weapon at all.' },
];
const MOOD_OPTIONS: { value: LightMood; label: string; tip: string }[] = [
  { value: 'auto', label: 'Auto', tip: 'As the theme likes it.' },
  { value: 'day', label: 'Day', tip: 'Bright, a day sky outdoors.' },
  { value: 'dusk', label: 'Dusk', tip: 'Evening light.' },
  { value: 'night', label: 'Night', tip: 'Dark outdoors, lamps inside.' },
  { value: 'dark', label: 'Dark', tip: 'Very dark: torches and lamps matter.' },
];
const LOCK_NAMES: Record<LockKey, string> = {
  theme: 'Theme',
  mode: 'Mode',
  setting: 'Setting',
  size: 'Size',
  complexity: 'Complexity',
  difficulty: 'Difficulty',
  weapons: 'Weapons',
  mixIn: 'Mix-in',
  boss: 'Boss',
  weather: 'Weather',
  mood: 'Light',
  music: 'Music on/off',
  musicMood: 'Music mood',
  checkpoints: 'Checkpoints',
};

/** Deathmatch, team and horde maps: no checkpoints, so no checkpoint behavior either. */
const versusMap = (m: string) => m === 'deathmatch' || m === 'team' || m === 'horde';

export function GenerateDialog({ mode, episode }: { mode?: GenMode; episode?: string }) {
  const project = useEditor((s) => s.project);
  const [saved, setSaved] = useState<Saved>(() => {
    const s = loadSaved();
    return mode ? { ...s, options: { ...s.options, mode } } : s;
  });
  const [code, setCode] = useState(newCode);
  // FRESH (owner, 2026-12-09: "it should never be the same map twice … it needs to be the default"): every Generate makes
  // a new map with a new code, as Regenerate does. Only a code typed into Map code is kept (to make that map again) until
  // the box is cleared or Regenerate / Surprise me pick a new one.
  const [pinned, setPinned] = useState(false);
  const fresh = (): string => {
    if (pinned) return code;
    const c = newCode();
    setCode(c);
    return c;
  };
  const [result, setResult] = useState<GenResult | null>(null);
  // CKGEN (Blocks 5-6): the checkpoint behavior for the game the map goes into (as the project has it now).
  const [respawn, setRespawn] = useState<RespawnChoice>(() => respawnOf(project));
  const [busy, setBusy] = useState<string | null>(null);
  const [runOpen, setRunOpen] = useState(false);
  const [musicAvoid, setMusicAvoid] = useState<string[]>([]);
  // PBS: Pure Boomer Shooter Mode (its own section, BoomerMode.tsx).
  const [boomer, setBoomer] = useBoomerMode();
  const o = saved.options;
  const themes = useMemo(() => allThemes(), []);
  const ctx = useMemo(() => contextOf(project), [project]);
  // PWR: how many choices the person has changed (a map being made shows its own options only if none changed since).
  const edits = useRef(0);
  const set = (patch: Partial<GenOptions>) => {
    edits.current++;
    setSaved((s) => ({ ...s, options: { ...s.options, ...patch } }));
  };
  const opts = (c = code): Partial<GenOptions> => ({ ...o, code: c });

  const run = (label: string, fn: () => void) => {
    setBusy(label);
    // Let "Generating…" show before the work (a Huge map takes up to a second).
    setTimeout(() => {
      try {
        fn();
      } catch (e) {
        store.log('error', `Could not generate the map: ${(e as Error).message}`, true);
      } finally {
        setBusy(null);
      }
    }, 30);
  };
  const generate = (c = code, options = opts(c)) => {
    // PWR: a choice changed while this map was being made (the first map is made as the screen opens) is kept: the
    // map's own options are shown only when nothing was changed meanwhile (before, a choice made then was undone).
    const asked = edits.current;
    run('Generating…', () => {
      const r = generateMap(options, ctx, () => performance.now());
      setResult(r);
      setMusicAvoid([]);
      setSaved((s) => (edits.current === asked ? { ...s, options: { ...r.options, code: undefined, sketch: null } } : s));
    });
  };
  // The first map as soon as the screen opens.
  useEffect(() => generate(), []);
  // Remember the choices for next time.
  useEffect(() => save(saved), [saved]);
  // Stop a tune left playing when the screen closes.
  useEffect(() => () => void (store.getState().previewing?.startsWith('gen|') && store.previewSound(null)), []);

  const regenerate = () => {
    const c = newCode();
    setCode(c);
    setPinned(false);
    generate(c);
  };
  const surprise = () => {
    const c = newCode();
    setCode(c);
    setPinned(false);
    const r = randomOptions(opts(c), saved.locks, saved.chaos);
    setSaved((s) => ({ ...s, options: { ...r, code: undefined, sketch: null } }));
    generate(c, r);
  };
  const changeMusic = () => {
    if (!result?.music) return;
    const avoid = [...musicAvoid, result.music.track ?? result.music.name];
    setMusicAvoid(avoid);
    setResult(withMusic(result, repickMusic(result, avoid)));
  };
  const keep = (play: boolean) => {
    const p = store.getState().project;
    if (!p || !result) return;
    const added = addGenerated(p, result, { episode });
    // CKGEN (Blocks 5-6): the checkpoint behavior chosen here, for the whole game (Campaign and Co-op maps only).
    const out = versusMap(result.options.mode) ? added.project : withRespawn(added.project, respawn);
    if (!store.edit('Generate map', () => out, added.levelId)) return;
    store.switchLevel(added.levelId);
    store.closeDialog();
    store.log('info', `Added generated map "${result.level.name}" (code ${result.options.code}).`, true);
    // GF: the playtest starts at the difficulty chosen here (the map's enemies and supplies were made for it).
    if (play) store.startPlay({ kind: 'map', id: added.levelId }, false, true, undefined, { difficulty: result.options.difficulty });
  };
  const makeRun = () =>
    run('Generating the run…', () => {
      const p = store.getState().project;
      if (!p) return;
      const maps = generateRun(opts(fresh()), saved.run, ctx);
      // Fail closed (owner spec Part 6): a run with a map that did not pass is never added.
      if (maps.some((m) => !m.ok)) {
        store.log('error', 'A map of the run did not pass the checks, so the run was not added. Try another code or simpler choices.', true);
        return;
      }
      const name = `Generated run ${maps[0].options.code}`;
      const added = addRun(p, maps, name);
      const out = versusMap(maps[0].options.mode) ? added.project : withRespawn(added.project, respawn);
      if (!store.edit('Generate a run', () => out, added.levelIds[0])) return;
      store.switchLevel(added.levelIds[0]);
      store.closeDialog();
      store.log('info', `Added "${name}": ${maps.length} maps in a new episode.`, true);
    });

  const versus = o.mode === 'deathmatch' || o.mode === 'team' || o.mode === 'horde';
  const difficulty = (o.difficulty ?? 'medium') as Difficulty;
  const complexity = o.complexity ?? 3;
  const footer = (
    <>
      <button className="btn" onClick={() => setRunOpen((v) => !v)} data-testid="gen-run" aria-expanded={runOpen}>
        <ListOrdered size={14} /> Generate a run…
      </button>
      <button
        className="btn"
        onClick={surprise}
        disabled={!!busy}
        data-testid="gen-surprise"
        data-tip="Random choices (the locked ones are kept), always right for the mode."
      >
        <Dices size={14} /> Surprise me
      </button>
      <span className="gen-spacer" />
      <button className="btn" onClick={regenerate} disabled={!!busy} data-testid="gen-regenerate" data-tip="A new map code, the same choices.">
        <RefreshCw size={14} /> Regenerate
      </button>
      <button className="btn" onClick={() => keep(false)} disabled={!!busy || !result?.ok} data-testid="gen-keep">
        Keep
      </button>
      <button className="btn btn-primary" onClick={() => keep(true)} disabled={!!busy || !result?.ok} data-testid="gen-keep-play">
        <Play size={14} /> Keep and play
      </button>
    </>
  );

  return (
    <Modal
      title="Generate a map"
      onClose={() => store.closeDialog()}
      wide
      testId="generate-dialog"
      footer={
        <>
          <BoomerToggle on={boomer} onChange={setBoomer} />
          {!boomer && footer}
        </>
      }
    >
      {boomer ? <BoomerSection episode={episode} /> : (
      <div className="gen-dialog">
        <div className="gen-choices">
          <h4 className="gen-head">Theme</h4>
          <div className="gen-themes" role="radiogroup" aria-label="Theme">
            {themes.map((t) => (
              <ThemeCard key={t.id} id={t.id} on={(o.theme ?? 'horror') === t.id} onPick={() => set({ theme: t.id, themeByChance: false })} />
            ))}
            <button
              role="radio"
              aria-checked={o.theme === 'random'}
              className={`gen-card gen-theme${o.theme === 'random' ? ' on' : ''}`}
              onClick={() => set({ theme: 'random' })}
              data-autofocus={o.theme === 'random' || undefined}
              data-testid="gen-theme-random"
              data-tip="A theme picked by the map code."
            >
              <span className="gen-theme-art gen-random">
                <Dices size={26} />
              </span>
              <span className="gen-card-name">Random</span>
            </button>
          </div>
          <Field label="Mode">
            <Segmented
              value={o.mode ?? 'campaign'}
              options={GEN_MODES.map((m) => ({ value: m, label: MODE_INFO[m].name, tip: MODE_INFO[m].hint }))}
              onChange={(mode) => set({ mode })}
              testId="gen-mode"
            />
          </Field>
          {/* LVL: ready-made campaign and co-op choices (size, complexity, design style, outline, light), then the map is made. */}
          {(o.mode ?? 'campaign') !== 'deathmatch' && o.mode !== 'team' && o.mode !== 'horde' && (
            <Field label="Map presets">
              <div className="gen-settings" role="group" aria-label="Map presets">
                {CAMPAIGN_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    className="gen-card gen-setting"
                    onClick={() => {
                      const patch = campaignPresetOptions(p.id, o.mode ?? 'campaign');
                      set(patch);
                      const c = fresh();
                      generate(c, { ...o, ...patch, code: c });
                    }}
                    data-testid={`gen-cpreset-${p.id}`}
                    data-tip={p.hint}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {/* MPH: ready-made multiplayer and horde choices (each sets the mode, size, layout, style…), then the map is made. */}
          {(o.mode === 'deathmatch' || o.mode === 'team' || o.mode === 'horde') && (
            <Field label="Match presets">
              <div className="gen-settings" role="group" aria-label="Match presets">
                {MATCH_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    className="gen-card gen-setting"
                    onClick={() => {
                      const c = fresh();
                      const patch = presetOptions(p.id, c);
                      set(patch);
                      generate(c, { ...o, ...patch, code: c });
                    }}
                    data-testid={`gen-preset-${p.id}`}
                    data-tip={p.hint}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
            </Field>
          )}
          {o.mode === 'horde' && (
            <Field label="Survival style">
              <PlainSelect
                value={(o.hordeStyle ?? 'auto') as string}
                options={[{ id: 'auto', name: 'Chosen by the map code' }, ...HORDE_STYLES.map((s) => ({ id: s as string, name: `${HORDE_STYLE_INFO[s].name}: ${HORDE_STYLE_INFO[s].hint}` }))]}
                onChange={(hordeStyle) => set({ hordeStyle })}
                testId="gen-horde-style"
              />
            </Field>
          )}
          <h4 className="gen-head">Setting</h4>
          <div className="gen-settings" role="radiogroup" aria-label="Setting">
            {(['random', ...SETTING_IDS] as const).map((s) => (
              <button
                key={s}
                role="radio"
                aria-checked={(o.setting ?? 'random') === s}
                className={`gen-card gen-setting${(o.setting ?? 'random') === s ? ' on' : ''}`}
                onClick={() => set({ setting: s })}
                data-testid={`gen-setting-${s}`}
                data-tip={SETTING_INFO[s].hint}
              >
                {SETTING_INFO[s].name}
              </button>
            ))}
          </div>
          <Field label="Size">
            <Segmented
              value={o.size ?? 'medium'}
              options={SIZE_IDS.map((s) => ({ value: s, label: RULES.sizes[s].name, tip: `About ${RULES.sizes[s].minutes} to play.` }))}
              onChange={(size) => set({ size })}
              testId="gen-size"
            />
          </Field>
          <Field label="Complexity">
            <span className="gen-stack">
              <Segmented
                value={complexity}
                options={RULES.complexity.map((c, i) => ({ value: i + 1, label: `${i + 1} ${c.name}`, tip: c.hint }))}
                onChange={(complexity) => set({ complexity })}
                testId="gen-complexity"
              />
              <span className="muted gen-hint" data-testid="gen-complexity-hint">
                {RULES.complexity[complexity - 1].hint}
              </span>
            </span>
          </Field>
          {!versus && (
            <Field label="Layout">
              <span className="gen-stack">
                <Segmented
                  value={o.route === 'complex' ? null : (o.route ?? 'straightforward')}
                  options={[
                    { value: 'straightforward', label: 'Straightforward', tip: 'One clear way on, few keys and each near the way, short side rooms. Easy to follow.' },
                    { value: 'exploring', label: 'Some exploring', tip: 'More side rooms, keys and secrets; the way on stays clear.' },
                  ]}
                  onChange={(route) => set({ route })}
                  testId="gen-route"
                />
                <Toggle
                  checked={o.route === 'complex'}
                  onChange={(on) => set({ route: on ? 'complex' : 'straightforward' })}
                  label="Complex layouts with backtracking and more exploration"
                  testId="gen-route-complex"
                />
                <Toggle
                  checked={!!o.breadcrumbs}
                  onChange={(breadcrumbs) => set({ breadcrumbs })}
                  label="Breadcrumbs: small health vials along the way on"
                  testId="gen-breadcrumbs"
                />
              </span>
            </Field>
          )}
          {!versus && (
            <Field label="Checkpoints" hint={DENSITY_INFO[o.checkpoints ?? 'normal'].hint}>
              <Segmented
                value={o.checkpoints ?? 'normal'}
                options={CHECKPOINT_DENSITIES.map((d) => ({ value: d, label: DENSITY_INFO[d].name, tip: DENSITY_INFO[d].hint }))}
                onChange={(checkpoints) => set({ checkpoints })}
                testId="gen-checkpoints"
              />
            </Field>
          )}
          {/* PWR (owner spec, 2026-12-11): power-ups placed where they help (off by default), and how long each lasts. */}
          <PowerGenField value={o.powerups} onChange={(powerups) => set({ powerups })} testId="gen-powerups" />
          {/* DENS (owner spec 2.C): how many enemies, apart from how tough they are (horde's come in waves). */}
          {(!versus || (o.mode !== 'horde' && !!o.monsters)) && (
            <Field label="Enemy density" hint={`${ENEMY_DENSITY[o.enemyDensity ?? 'normal'].hint} How tough they are is the difficulty's.`}>
              <Segmented
                value={o.enemyDensity ?? 'normal'}
                options={ENEMY_DENSITIES.map((d) => ({ value: d, label: ENEMY_DENSITY[d].name, tip: ENEMY_DENSITY[d].hint }))}
                onChange={(enemyDensity) => set({ enemyDensity })}
                testId="gen-enemy-density"
              />
            </Field>
          )}
          <Field label="Difficulty">
            <Segmented
              value={difficulty}
              options={(['easy', 'medium', 'hard', 'insane'] as Difficulty[]).map((d) => ({
                value: d,
                label: project?.settings.difficulty.levels[d]?.name ?? d,
                tip: project?.settings.difficulty.levels[d]?.description,
              }))}
              onChange={(difficulty) => set({ difficulty })}
              testId="gen-difficulty"
            />
          </Field>
          <Field
            label="Weapons"
            hint={
              (o.weapons ?? 'theme') === 'theme' && (o.theme === 'random' || o.themeByChance)
                ? 'The theme is left to chance, so the weapons are a random mix from any theme.'
                : undefined
            }
          >
            <Segmented value={o.weapons ?? 'theme'} options={WEAPONS} onChange={(weapons) => set({ weapons })} testId="gen-weapons" />
          </Field>
          <Field label="Music" plain>
            <Toggle checked={o.music ?? true} onChange={(music) => set({ music })} label="Add music that fits the map" testId="gen-music" />
          </Field>

          <button
            className="link-btn gen-more-toggle"
            onClick={() => setSaved((s) => ({ ...s, more: !s.more }))}
            data-testid="gen-more"
            aria-expanded={saved.more}
          >
            {saved.more ? <ChevronDown size={13} /> : <ChevronRight size={13} />} More options
          </button>
          {saved.more && (
            <div className="gen-more">
              <Field label="Mix in a theme" hint="One part of the map takes a second theme's look and enemies.">
                <PlainSelect
                  value={o.mixIn ?? ''}
                  options={[{ id: '', name: 'None' }, ...themes.filter((t) => t.id !== o.theme).map((t) => ({ id: t.id, name: t.name }))]}
                  onChange={(v) => set({ mixIn: v || null })}
                  testId="gen-mix"
                />
              </Field>
              {!versus && <CheckpointRespawnChoice value={respawn} onChange={setRespawn} coop={o.mode === 'coop'} testId="gen-checkpoint-respawn" />}
              {!versus && (
                <Field label="Boss" plain>
                  <Toggle checked={!!o.boss} onChange={(boss) => set({ boss })} label="A boss fight before the exit" testId="gen-boss" />
                </Field>
              )}
              {(o.mode === 'deathmatch' || o.mode === 'team') && (
                <Field label="Monsters" plain>
                  <Toggle checked={!!o.monsters} onChange={(monsters) => set({ monsters })} label="Add monsters too" testId="gen-monsters" />
                </Field>
              )}
              {(o.mode === 'horde' || o.mode === 'deathmatch') && (
                <Field label="Both modes" plain>
                  <Toggle
                    checked={!!o.hybrid}
                    onChange={(hybrid) => set({ hybrid })}
                    label={o.mode === 'horde' ? 'Also a deathmatch map (adds deathmatch starts)' : 'Also a horde map (adds horde entries)'}
                    testId="gen-hybrid"
                  />
                </Field>
              )}
              <Field label="Weather">
                <PlainSelect
                  value={(o.weather ?? 'auto') as WeatherKind | 'auto'}
                  options={[{ id: 'auto' as const, name: 'As the theme likes' }, ...WEATHER_KINDS.map((w) => ({ id: w, name: WEATHER_NAMES[w].name }))]}
                  onChange={(weather) => set({ weather })}
                  testId="gen-weather"
                />
              </Field>
              <Field label="Light">
                <Segmented value={o.mood ?? 'auto'} options={MOOD_OPTIONS} onChange={(mood) => set({ mood })} testId="gen-light" />
              </Field>
              {!versus && (o.route === 'exploring' || o.route === 'complex') && (
                <Field label="Maze" plain>
                  <Toggle checked={!!o.maze} onChange={(maze) => set({ maze })} label="Twisty: more corridors and turns" testId="gen-maze" />
                </Field>
              )}
              <Field label="Floor plan" hint={LAYOUTS[(o.layout ?? 'auto') as LayoutId].hint}>
                <PlainSelect
                  value={(o.layout ?? 'auto') as LayoutId}
                  options={LAYOUT_IDS.map((l) => ({ id: l, name: LAYOUTS[l].name }))}
                  onChange={(layout) => set({ layout })}
                  testId="gen-layout"
                />
              </Field>
              <PersonalityField value={o.personality ?? 'auto'} onChange={(personality) => set({ personality })} />
              {/* ARENA: deathmatch, team and horde arenas can be made from one of the theme's places too. */}
              {placeKindsFor(o.theme ?? '').length > 0 && (
                <Field
                  label="Place"
                  hint={
                    versus
                      ? 'The place the arena is made from (its look and its name), or a plain arena.'
                      : 'What the map is a map of: its rooms, what sits next to what, its name and notes.'
                  }
                >
                  <PlainSelect
                    value={!versus && o.place === 'none' ? 'auto' : (o.place ?? 'auto')}
                    options={[
                      { id: 'auto', name: 'Picked by the map code' },
                      ...(versus ? [{ id: 'none', name: 'No place: a plain arena' }] : []),
                      ...placeKindsFor(o.theme ?? '').map((k) => ({ id: k.id, name: k.name })),
                    ]}
                    onChange={(place) => set({ place })}
                    testId="gen-place"
                  />
                </Field>
              )}
              {!versus && (
                <Field label="Outline" hint="The shape of the place seen from above.">
                  <PlainSelect
                    value={o.form ?? 'auto'}
                    options={['auto', ...FORM_IDS].map((id) => ({ id, name: FORM_NAMES[id] ?? id }))}
                    onChange={(form) => set({ form })}
                    testId="gen-form"
                  />
                </Field>
              )}
              <Field label="Music mood">
                <PlainSelect
                  value={(o.musicMood ?? 'auto') as MoodId | 'auto'}
                  options={[{ id: 'auto' as const, name: 'Fitted to the map' }, ...MOODS.map((m) => ({ id: m.id, name: m.name }))]}
                  onChange={(musicMood) => set({ musicMood })}
                  testId="gen-music-mood"
                />
              </Field>
              <Field
                label="Map code"
                hint={
                  pinned
                    ? 'Kept: Generate makes the map of this code again (the same code and choices make the same map). Clear it, or press Regenerate, for new maps.'
                    : 'Every Generate makes a new map with a new code. Type a code here to make that map again.'
                }
              >
                <input
                  className="input gen-code"
                  value={code}
                  spellCheck={false}
                  onChange={(e) => {
                    setCode(e.target.value.toUpperCase());
                    setPinned(!!e.target.value.trim());
                  }}
                  onBlur={() => setCode(code.trim() ? cleanCode(code) : newCode())}
                  data-testid="gen-code"
                />
              </Field>
              <Field
                label="Surprise me: chaos"
                hint={saved.chaos < 35 ? 'Random but sensible: matched themes.' : saved.chaos < 70 ? 'Some odd mixes.' : 'Wild mixes, still playable.'}
              >
                <Slider value={saved.chaos} min={0} max={100} onChange={(chaos) => setSaved((s) => ({ ...s, chaos }))} testId="gen-chaos" />
              </Field>
              <div className="gen-locks" data-testid="gen-locks">
                <span className="muted">Surprise me keeps:</span>
                {LOCK_KEYS.filter((k) => k !== 'checkpoints' || !versus).map((k) => (
                  <label key={k} className="gen-lock">
                    <input
                      type="checkbox"
                      checked={saved.locks.includes(k)}
                      onChange={(e) => setSaved((s) => ({ ...s, locks: e.target.checked ? [...s.locks, k] : s.locks.filter((x) => x !== k) }))}
                      data-testid={`gen-lock-${k}`}
                    />
                    {LOCK_NAMES[k]}
                  </label>
                ))}
              </div>
            </div>
          )}
          {runOpen && (
            <div className="gen-run" data-testid="gen-run-panel">
              <h4 className="gen-head">Generate a run</h4>
              <p className="muted">A new episode of maps in order, harder as it goes, ready to play as a campaign.</p>
              <Field label="Maps" hint="2 to 20 maps.">
                <Stepper
                  value={saved.run.count}
                  min={2}
                  max={20}
                  onChange={(count) => setSaved((s) => ({ ...s, run: { ...s.run, count } }))}
                  testId="gen-run-count"
                />
              </Field>
              <Field label="Themes" plain>
                <Toggle
                  checked={saved.run.varyThemes}
                  onChange={(varyThemes) => setSaved((s) => ({ ...s, run: { ...s.run, varyThemes } }))}
                  label="A different theme on each map"
                  testId="gen-run-vary"
                />
              </Field>
              <Field label="Music" plain>
                <Toggle
                  checked={saved.run.sameMusic}
                  onChange={(sameMusic) => setSaved((s) => ({ ...s, run: { ...s.run, sameMusic } }))}
                  label="The same music style across the run"
                  testId="gen-run-same-music"
                />
              </Field>
              <button className="btn btn-primary" onClick={makeRun} disabled={!!busy} data-testid="gen-run-create">
                <ListOrdered size={14} /> Create the run
              </button>
            </div>
          )}
          <button className="btn btn-primary gen-big" onClick={() => generate(fresh())} disabled={!!busy} data-testid="gen-generate">
            {busy ? <LoaderCircle size={16} className="music-spin" /> : <Sparkles size={16} />} {busy ?? 'Generate'}
          </button>
        </div>
        <Preview result={result} busy={busy} onChangeMusic={changeMusic} />
      </div>
      )}
    </Modal>
  );
}

function ThemeCard({ id, on, onPick }: { id: string; on: boolean; onPick: () => void }) {
  const t = allThemes().find((x) => x.id === id)!;
  const p = themeKit(t).presets.rooms[0];
  return (
    <button
      role="radio"
      aria-checked={on}
      className={`gen-card gen-theme${on ? ' on' : ''}`}
      onClick={onPick}
      // (The window opens with the chosen theme in focus, so it opens at the top: the first box further down would
      // scroll it to the settings on a short screen. Owner, 2026-12-09.)
      data-autofocus={on || undefined}
      data-testid={`gen-theme-${id}`}
      data-tip={t.description}
    >
      <span className="gen-theme-art">
        <ArtThumb id={p?.wall ?? ''} size={30} />
        <ArtThumb id={p?.floor ?? ''} size={30} />
      </span>
      <span className="gen-card-name">{t.name}</span>
    </button>
  );
}

function PersonalityField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [a, b = ''] = value.split('+');
  const ids = PERSONALITY_IDS.filter((p) => p !== 'auto');
  const name = (p: string) => PERSONALITIES[p as keyof typeof PERSONALITIES]?.name ?? 'Auto';
  const hint =
    a === 'auto'
      ? 'Chosen to suit the mode.'
      : `${PERSONALITIES[a as keyof typeof PERSONALITIES]?.hint ?? ''}${b ? ` Mixed with ${name(b).toLowerCase()}.` : ''}`;
  return (
    <Field label="Personality" hint={hint}>
      <span className="gen-pair">
        <PlainSelect
          value={a}
          options={PERSONALITY_IDS.map((p) => ({ id: p, name: name(p) }))}
          onChange={(v) => onChange(v === 'auto' || !b || b === v ? v : `${v}+${b}`)}
          testId="gen-personality"
        />
        {a !== 'auto' && (
          <PlainSelect
            value={b}
            options={[{ id: '', name: 'Alone' }, ...ids.filter((p) => p !== a).map((p) => ({ id: p, name: `+ ${name(p)}` }))]}
            onChange={(v) => onChange(v ? `${a}+${v}` : a)}
            testId="gen-personality-2"
          />
        )}
      </span>
    </Field>
  );
}

function Preview({ result, busy, onChangeMusic }: { result: GenResult | null; busy: string | null; onChangeMusic: () => void }) {
  const project = useEditor((s) => s.project);
  const [tick, setTick] = useState(0);
  const [shot, setShot] = useState<string | null>(null);
  const [parts, setParts] = useState(false);
  useEffect(() => textureCache().onChange(() => setTick((t) => t + 1)), []);
  const top = useMemo(() => (result ? (drawThumbnail(result.level, textureCache(), 360, 360) ?? '') : ''), [result?.level, tick]);
  useEffect(() => {
    setShot(null);
    if (!result) return;
    let live = true;
    void mapShot(result.level, project?.assets ?? []).then((s) => live && setShot(s));
    return () => {
      live = false;
    };
  }, [result?.level]);
  if (!result) return <div className="gen-preview gen-empty">{busy ?? 'Generating…'}</div>;
  const s = result.summary;
  const notes = diagnose(result.score, result.options.mode);
  return (
    <div className="gen-preview" data-testid="gen-preview" aria-busy={!!busy}>
      {result.ok ? (
        <div className="gen-pictures">
          <img src={top} alt="The map from above" className="gen-top" data-testid="gen-top" />
          {shot ? (
            <img src={shot} alt="The view from the start" className="gen-shot" data-testid="gen-shot" />
          ) : (
            <div className="gen-shot gen-empty">From the start…</div>
          )}
        </div>
      ) : (
        <div className="gen-pictures">
          {/* LVL (owner spec Part 6): a map that did not pass is never shown. */}
          <div className="gen-shot gen-empty">Held back</div>
        </div>
      )}
      <p className="gen-summary" data-testid="gen-summary">
        {s.line}
      </p>
      <p className="muted gen-facts">
        Code <b data-testid="gen-result-code">{s.code}</b> · {s.minutes} · {s.enemies} enemies · {s.secrets} {s.secrets === 1 ? 'secret' : 'secrets'} · made in{' '}
        {Math.round(result.ms)} ms
      </p>
      {result.ok && result.simplified && (
        <p className="muted" data-testid="gen-simplified">
          {result.simplified}
        </p>
      )}
      {!result.ok && (
        <p className="gen-bad" data-testid="gen-failed">
          This map did not pass the checks, so it cannot be kept: {result.check.failures[0]}. Try Regenerate or other choices.
        </p>
      )}
      <div className="gen-score" data-testid="gen-score">
        <button className="link-btn" onClick={() => setParts((v) => !v)} aria-expanded={parts}>
          {parts ? <ChevronDown size={13} /> : <ChevronRight size={13} />} Hand-made feel: <b>{result.score.total.toFixed(1)}/10</b>
        </button>
        {parts && (
          <ul className="gen-parts" data-testid="gen-score-parts">
            {(Object.keys(result.score.parts) as ScorePart[]).map((k) => (
              <li key={k}>
                <span>{SCORE_NAMES[k]}</span>
                <span className="gen-bar">
                  <span style={{ width: `${Math.round(result.score.parts[k] * 100)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        )}
        {notes.length > 0 && (
          <ul className="gen-notes" data-testid="gen-notes">
            {notes.slice(0, 3).map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
      </div>
      <MusicRow result={result} onChange={onChangeMusic} />
    </div>
  );
}

function MusicRow({ result, onChange }: { result: GenResult; onChange: () => void }) {
  const m = result.music;
  const key = m ? `gen|${m.track ?? m.recipe.seed}|${m.recipe.genre}` : '';
  const on = useEditor((s) => !!key && s.previewing === key);
  const making = useEditor((s) => !!key && s.previewing === key && s.previewBusy);
  if (!m)
    return (
      <p className="muted gen-music" data-testid="gen-music-name">
        <Music size={13} /> No music.
      </p>
    );
  const lib = m.source === 'library' && MUSIC_LIBRARY.some((t) => t.id === m.track);
  return (
    <div className="gen-music" data-testid="gen-music-row">
      <Music size={13} />
      <span data-testid="gen-music-name">
        {m.name}{' '}
        <span className="muted">
          ({m.mood}, {lib ? 'from the library' : 'made for this map'})
        </span>
      </span>
      <button
        className={`btn btn-small${on ? ' music-on' : ''}`}
        onClick={() => store.previewTune(key, m.recipe)}
        data-testid="gen-music-listen"
        aria-pressed={on}
      >
        {making ? <LoaderCircle size={13} className="music-spin" /> : on ? <Square size={12} /> : <Play size={12} />}{' '}
        {making ? 'Making…' : on ? 'Stop' : 'Listen'}
      </button>
      <button className="btn btn-small" onClick={onChange} data-testid="gen-music-change" data-tip="The next best match.">
        Change music
      </button>
    </div>
  );
}
