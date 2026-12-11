/**
 * Pure Boomer Shooter Mode in the editor (src/project/boomer/): the checkbox and its section in the Generate window,
 * and the strip over a generated map (Generated · locked) with what can still be done to it: Play, New seed,
 * Regenerate, Settings, Rename, Make an editable copy. The map's content is locked by the store's edit rule
 * (src/project/boomer/lock.ts), not by hiding buttons.
 */
import { Copy, Dices, LoaderCircle, Lock, Pencil, Play, RefreshCw, SlidersHorizontal, Sparkles } from 'lucide-react';
import { useState } from 'react';
import { boomerIntoProject, editableCopy, generateBoomer, heldBackNote, pickNovelSeed, type BoomerResult } from '../../project/boomer/generate';
import { isLockedMap } from '../../project/boomer/record';
import { BOOMER_DEFAULTS, cleanSeed, normalizeBoomerSettings, type BoomerSettings } from '../../project/boomer/settings';
import { THEME_CHOICES } from '../../project/boomer/themes';
import { codeFrom } from '../../project/generator';
import { contextOf } from '../../project/generator/project';
import type { Difficulty } from '../../project/types';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Field, Segmented } from './controls';
import { PlainSelect } from './storyControls';

const LS_ON = 'sfm.boomer.on';
const LS_SETTINGS = 'sfm.boomer.last';

function readLocal<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(key);
    return v === null ? def : (JSON.parse(v) as T);
  } catch {
    return def;
  }
}
function writeLocal(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // Private browsing: not remembered.
  }
}

/** Is the checkbox ticked (remembered in this browser)? */
export function useBoomerMode(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(() => readLocal<boolean>(LS_ON, false) === true);
  return [
    on,
    (v: boolean) => {
      setOn(v);
      writeLocal(LS_ON, v);
    },
  ];
}

export function BoomerToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label
      className="pbs-toggle"
      data-tip="Make a whole classic shooter map from a theme and a seed. The map is then locked: you play it and regenerate it, but do not edit it by hand."
    >
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} data-testid="pbs-mode" />
      <span>Pure Boomer Shooter Mode</span>
    </label>
  );
}

const SIZES = [
  { value: 'small', label: 'Small', tip: 'About 5 minutes.' },
  { value: 'medium', label: 'Medium', tip: 'About 10 minutes.' },
  { value: 'large', label: 'Large', tip: 'About 20 minutes, with more secrets.' },
] as const;
const DIFFICULTIES = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
  { value: 'insane', label: 'Insane' },
] as const;
const PACES = [
  { value: 'calm', label: 'Calm', tip: 'More exploring, fewer fights.' },
  { value: 'normal', label: 'Normal', tip: 'Fights and exploring in turn.' },
  { value: 'intense', label: 'Intense', tip: 'Arenas, waves and a boss.' },
] as const;
const MIXES = [
  { value: 'auto', label: 'Theme decides' },
  { value: 'indoor', label: 'Indoors' },
  { value: 'outdoor', label: 'Outdoors' },
  { value: 'mixed', label: 'Both' },
] as const;

/** The settings form (the Generate window and a locked map's Settings). An empty seed: a new one each time. */
function BoomerForm({ value, onChange }: { value: BoomerSettings & { seedText: string }; onChange: (v: BoomerSettings & { seedText: string }) => void }) {
  const set = (patch: Partial<BoomerSettings & { seedText: string }>) => onChange({ ...value, ...patch });
  const everything = value.theme === 'everything';
  return (
    <div className="pbs-form">
      <Field label="Theme" hint={THEME_CHOICES.find((t) => t.id === value.theme)?.hint}>
        <PlainSelect value={value.theme} options={THEME_CHOICES} onChange={(theme) => set({ theme })} testId="pbs-theme" />
      </Field>
      <Field label="Seed" hint="The same seed and settings always make the same map. Leave it empty for a new map each time.">
        <span className="pbs-seed">
          <input
            className="input"
            value={value.seedText}
            placeholder="New each time"
            maxLength={24}
            onChange={(e) => set({ seedText: e.target.value.toUpperCase() })}
            data-testid="pbs-seed"
          />
          <button
            className="btn"
            onClick={() => set({ seedText: codeFrom(crypto.getRandomValues(new Uint32Array(1))[0]) })}
            data-tip="Pick a new seed"
            data-testid="pbs-seed-dice"
          >
            <Dices size={14} />
          </button>
        </span>
      </Field>
      {everything ? (
        <p className="pbs-note">Random everything picks the size, the pace and indoors or outdoors from the seed too.</p>
      ) : (
        <>
          <Field label="Size" plain>
            <Segmented value={value.size} options={[...SIZES]} onChange={(size) => set({ size })} testId="pbs-size" />
          </Field>
          <Field label="Pace" plain>
            <Segmented value={value.intensity} options={[...PACES]} onChange={(intensity) => set({ intensity })} testId="pbs-pace" />
          </Field>
          <Field label="Indoors or outdoors" plain>
            <Segmented value={value.mix} options={[...MIXES]} onChange={(mix) => set({ mix })} testId="pbs-mix" />
          </Field>
        </>
      )}
      <Field label="Difficulty" plain>
        <Segmented
          value={value.difficulty}
          options={[...DIFFICULTIES]}
          onChange={(difficulty) => set({ difficulty: difficulty as Difficulty })}
          testId="pbs-difficulty"
        />
      </Field>
    </div>
  );
}

/**
 * Make the map and put it in the project (one undo step): a new map, or in place of `replaceId`. An empty seed: a
 * new one, steered away from maps made before in this project. Returns the result, or null when it was refused.
 */
function makeMap(
  s: BoomerSettings & { seedText: string },
  o: { name?: string; replaceId?: string; episode?: string | null; label: string },
): BoomerResult | null {
  const p = store.getState().project;
  if (!p) return null;
  const ctx = contextOf(p);
  const history = p.generationHistory ?? [];
  const settings = normalizeBoomerSettings({ ...s, seed: s.seedText || 'AAAA-AAAA' });
  const r = s.seedText.trim()
    ? generateBoomer({ ...settings, seed: cleanSeed(s.seedText) }, ctx, history)
    : pickNovelSeed(settings, crypto.getRandomValues(new Uint32Array(1))[0], ctx, history).result;
  // Never a map that was not proved playable: say why, change nothing.
  if (!r.ok) {
    store.log('warning', heldBackNote(r), true);
    return null;
  }
  const added = boomerIntoProject(p, r, { name: o.name, replaceId: o.replaceId, episode: o.episode });
  if (!store.edit(o.label, () => added.project, added.levelId)) return null;
  store.switchLevel(added.levelId);
  const weak = r.review.passes.filter((x) => !x.ok && x.n !== 10);
  store.log(
    'info',
    `${o.replaceId ? 'Made again' : 'Made'} "${added.project.levels.find((l) => l.id === added.levelId)?.name}": ${r.level.generated?.summary} (seed ${r.settings.seed}). ` +
      `Checked ${r.review.passes.length - 1} ways${weak.length ? `; could be better: ${weak.map((x) => x.notes[0]).join('; ')}` : ', all fine'}.`,
    true,
  );
  return r;
}

/** The checkbox's section in the Generate window: name, theme, seed, a few settings, Generate. */
export function BoomerSection({ episode }: { episode?: string }) {
  const [s, setS] = useState(() => ({ ...normalizeBoomerSettings(readLocal(LS_SETTINGS, BOOMER_DEFAULTS)), seedText: '' }));
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const change = (v: typeof s) => {
    setS(v);
    writeLocal(LS_SETTINGS, { ...v, seedText: undefined });
  };
  const go = (play: boolean) => {
    setBusy(true);
    setTimeout(() => {
      try {
        const r = makeMap(s, { name: name.trim() || undefined, episode, label: 'Generate a boomer shooter map' });
        if (!r) return;
        store.closeDialog();
        if (play) startPlay();
      } catch (e) {
        store.log('error', `Could not make the map: ${(e as Error).message}`, true);
      } finally {
        setBusy(false);
      }
    }, 30);
  };
  return (
    <div className="pbs-section" data-testid="pbs-section">
      <p className="pbs-note">
        <Lock size={13} /> The generator makes everything: the buildings and outdoors, the creatures, weapons, ammunition, health, armour, power-ups, secrets
        and lighting. The map is then locked: you can play it, rename it, change its settings and make it again, but not edit it by hand (you can always make an
        editable copy). Its own choices are below; untick Pure Boomer Shooter Mode to get every other choice back (theme, mode, size, layout,
        enemies and the rest).
      </p>
      <Field label="Map name">
        <input
          className="input"
          value={name}
          placeholder="Named after the theme"
          maxLength={80}
          onChange={(e) => setName(e.target.value)}
          data-testid="pbs-name"
        />
      </Field>
      <BoomerForm value={s} onChange={change} />
      <div className="pbs-actions">
        <button className="btn" onClick={() => go(false)} disabled={busy} data-testid="pbs-generate">
          {busy ? <LoaderCircle size={14} className="music-spin" /> : <Sparkles size={14} />} {busy ? 'Making the map…' : 'Generate'}
        </button>
        <button className="btn btn-primary" onClick={() => go(true)} disabled={busy} data-testid="pbs-generate-play">
          <Play size={14} /> Generate and play
        </button>
      </div>
    </div>
  );
}

function startPlay(): void {
  const st = store.getState();
  const l = st.project?.levels.find((x) => x.id === st.levelId);
  if (!l) return;
  store.startPlay({ kind: 'map', id: l.id }, false, true, undefined, { difficulty: l.generated?.settings.difficulty });
}

/** The strip over a locked generated map: what it is, and what can be done with it. */
export function BoomerBanner() {
  const project = useEditor((s) => s.project);
  const levelId = useEditor((s) => s.levelId);
  const level = project?.levels.find((l) => l.id === levelId);
  const [settings, setSettings] = useState<(BoomerSettings & { seedText: string }) | null>(null);
  const [rename, setRename] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  if (!level || !isLockedMap(level)) return null;
  const g = level.generated!;
  const later = (label: string, fn: () => void) => {
    setBusy(label);
    setTimeout(() => {
      try {
        fn();
      } catch (e) {
        store.log('error', `Could not make the map: ${(e as Error).message}`, true);
      } finally {
        setBusy(null);
      }
    }, 30);
  };
  const again = (s: BoomerSettings & { seedText: string }, label: string) => later(label, () => void makeMap(s, { replaceId: level.id, label }));
  const regenerate = () =>
    later('Regenerate', () => {
      const r = generateBoomer(g.settings, contextOf(store.getState().project), store.getState().project?.generationHistory ?? []);
      if (!r.ok) {
        store.log('warning', heldBackNote(r), true);
        return;
      }
      const same = boomerIntoProject(store.getState().project!, r, { replaceId: level.id });
      const now = same.project.levels.find((l) => l.id === level.id)!;
      if (now.generated?.seal === g.seal) {
        store.log('info', 'Made again from the same seed and settings: it is the same map. Press New seed for a different one, or change its settings.', true);
        return;
      }
      if (store.edit('Regenerate map', () => same.project, level.id)) store.log('info', `Made "${level.name}" again from seed ${g.settings.seed}.`, true);
    });
  const copy = () => {
    const p = store.getState().project;
    const made = p && editableCopy(p, level.id);
    if (!made || !store.edit('Make an editable copy', () => made.project, made.levelId)) return;
    store.switchLevel(made.levelId);
    store.log('info', `Made an editable copy, "${made.project.levels.find((l) => l.id === made.levelId)?.name}". The generated map is kept as it was.`, true);
  };
  return (
    <div className="pbs-banner" data-testid="pbs-banner">
      <span
        className="pbs-badge"
        data-tip="Made by Pure Boomer Shooter Mode. Its content is locked: change its settings or make it again."
        data-testid="pbs-badge"
      >
        <Lock size={12} /> Generated · locked
      </span>
      {rename !== null ? (
        <form
          className="pbs-rename"
          onSubmit={(e) => {
            e.preventDefault();
            if (rename.trim()) store.renameLevel(level.id, rename);
            setRename(null);
          }}
        >
          <input
            className="input"
            autoFocus
            value={rename}
            maxLength={80}
            onChange={(e) => setRename(e.target.value)}
            onBlur={() => setRename(null)}
            data-testid="pbs-rename-input"
          />
        </form>
      ) : (
        <span className="pbs-summary" data-testid="pbs-summary">
          {g.summary} · seed {g.settings.seed}
        </span>
      )}
      <span className="pbs-spacer" />
      <button className="btn btn-primary" onClick={startPlay} disabled={!!busy} data-testid="pbs-play" data-tip="Play this map from the start.">
        <Play size={13} /> Play
      </button>
      <button
        className="btn"
        onClick={() => again({ ...g.settings, seedText: '' }, 'New seed')}
        disabled={!!busy}
        data-testid="pbs-new-seed"
        data-tip="A different map with the same settings."
      >
        {busy === 'New seed' ? <LoaderCircle size={13} className="music-spin" /> : <Dices size={13} />} New seed
      </button>
      <button className="btn" onClick={regenerate} disabled={!!busy} data-testid="pbs-regenerate" data-tip="Make the map again from its seed and settings.">
        <RefreshCw size={13} /> Regenerate
      </button>
      <button
        className="btn"
        onClick={() => setSettings({ ...g.settings, seedText: g.settings.seed })}
        disabled={!!busy}
        data-testid="pbs-settings"
        data-tip="Change the theme, size, pace or seed, and make it again."
      >
        <SlidersHorizontal size={13} /> Settings…
      </button>
      <button className="btn" onClick={() => setRename(level.name)} data-testid="pbs-rename" data-tip="Rename this map.">
        <Pencil size={13} /> Rename
      </button>
      <button className="btn" onClick={copy} data-testid="pbs-copy" data-tip="A copy you can edit by hand, as any map. This one stays as it is.">
        <Copy size={13} /> Make an editable copy
      </button>
      {settings && (
        <Modal
          title={`Settings of "${level.name}"`}
          onClose={() => setSettings(null)}
          testId="pbs-settings-dialog"
          footer={
            <>
              <button className="btn" onClick={() => setSettings(null)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                data-testid="pbs-settings-apply"
                onClick={() => {
                  const s = settings;
                  setSettings(null);
                  again(s, 'Change settings and make again');
                }}
              >
                <RefreshCw size={14} /> Make it again with these settings
              </button>
            </>
          }
        >
          <BoomerForm value={settings} onChange={setSettings} />
        </Modal>
      )}
    </div>
  );
}
