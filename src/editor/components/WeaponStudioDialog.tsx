/**
 * The Weapon Studio: the project's own weapons. Describe one in plain words or pick a kind; set the numbers the game
 * uses for that kind; make its first-person pictures with the built-in 3D weapon maker (or draw them in the Animation
 * studio); choose its sound and muzzle flash; change it in plain words, seeing each change before it is kept. Saved
 * weapons are weapons of the game at once: placed on maps, started with, played and exported (src/weaponstudio/engine.ts).
 */
import { Crosshair, MapPin, Pencil, Play, Plus, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { toCanvas } from '../../assetgen/browser';
import { AIM_STYLES } from '../../project/aiming';
import { pickAnimation } from '../../project/media';
import type { ThingType } from '../../project/types';
import { WEAPON_SOUNDS } from '../../runtime/sound';
import { editInStudio } from '../../studio/files';
import { makeWeaponArt, animationParts } from '../../weaponstudio/art';
import { CATEGORIES, categoryOf, fieldsFor, LIMITS, newDesign, RARITIES, statsFor, type WeaponDesign, type WeaponStats } from '../../weaponstudio/def';
import { designFeelBase, placeFrame } from '../../weaponstudio/engine';
import type { FeelOverrides } from '../../project/feel';
import type { WeaponId } from '../../project/types';
import { FeelEditor } from './FeelEditor';
import { LAB_ARMOR, LAB_HEALTH, LAB_HOW, runBalanceLab, type LabResult } from '../../weaponstudio/lab';
import { applyChanges, readEdit, readWeapon, type WeaponChange, type WeaponReading } from '../../weaponstudio/read';
import { uniqueName } from '../../assetgen/library';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Field, Segmented, Stepper, Toggle } from './controls';

type Tab = 'numbers' | 'look' | 'sound' | 'feel' | 'words' | 'lab';

/** How each firing mode reads in the window. */
const FIRING: Record<WeaponStats['fireMode'], string> = { auto: 'full auto (holding fire keeps shooting)', semi: 'semi-automatic (one shot a press)', burst: 'bursts' };

/** How each number is named and shown: label, unit, step, and a hint. */
// prettier-ignore
const FIELD_INFO: Partial<Record<keyof WeaponStats, { label: string; unit?: string; step?: number; hint?: string }>> = {
  damage: { label: 'Damage', unit: 'a hit', hint: 'Damage per bullet, pellet, arrow or hit.' },
  shotsPerSecond: { label: 'Shots a second', step: 0.1, hint: 'How fast it fires or swings. Full auto keeps this rate while fire is held.' },
  magazine: { label: 'Magazine', unit: 'rounds' },
  reload: { label: 'Reload', unit: 's', step: 0.05, hint: 'A tactical reload: rounds still in the magazine.' },
  reloadEmpty: { label: 'Reload when empty', unit: 's', step: 0.05, hint: 'From an empty magazine: a round is chambered too, with its own pictures where the weapon has a slide, bolt or pump.' },
  range: { label: 'Range', unit: 'cells' },
  pellets: { label: 'Pellets', unit: 'a shot' },
  spread: { label: 'Spread', unit: '°', step: 0.1, hint: 'How far shots stray from the crosshair.' },
  burst: { label: 'Shots a burst' },
  spinUp: { label: 'Spin-up', unit: 's', step: 0.05, hint: 'Seconds the barrels spin before the first shot.' },
  hitAt: { label: 'Hit lands at', unit: 's', step: 0.01, hint: 'Seconds from the start of a swing to when it lands.' },
  heavyDamage: { label: 'Heavy attack damage', hint: 'The heavy attack (right mouse button). It needs a "heavy" animation in its pictures.' },
  heavyTime: { label: 'Heavy attack time', unit: 's', step: 0.05 },
  draw: { label: 'Draw time', unit: 's', step: 0.05, hint: 'Seconds to draw fully: hold fire to draw, let go to shoot.' },
  minPower: { label: 'Strength undrawn', unit: '%' },
  projectileSpeed: { label: 'Arrow / bolt speed', unit: 'cells/s' },
  gravity: { label: 'Drop', unit: '% of normal' },
  headshot: { label: 'Headshot', unit: '×', step: 0.1, hint: 'Damage times this on the top fifth of a body (1: no bonus).' },
  falloffStart: { label: 'Full damage up to', unit: 'cells', step: 0.5, hint: 'Bullets and pellets lose damage beyond this.' },
  falloffEnd: { label: 'Least damage from', unit: 'cells', step: 0.5, hint: 'From here on, only the least damage below (the same as the line above: no falloff).' },
  falloffMin: { label: 'Least damage', unit: '%' },
  ammoPerShot: { label: 'Rounds a shot', hint: 'Rounds each shot takes from the magazine.' },
  knockback: { label: 'Knockback', unit: 'cells', step: 0.1, hint: 'How far a hit pushes an enemy back (walls stop it; bosses stand their ground). Shared between the pellets of a shot.' },
  stagger: { label: 'Stagger', unit: '%', hint: 'Chance a hit makes an enemy flinch. Shared between the pellets of a shot.' },
  dotDamage: { label: 'Damage over time', unit: 'a second', hint: 'After a hit, the enemy keeps taking this much a second (0: none).' },
  dotSeconds: { label: 'For', unit: 's', step: 0.5, hint: 'How long it lasts; another hit starts it again.' },
  critChance: { label: 'Critical chance', unit: '%' },
  critMult: { label: 'Critical damage', unit: '×', step: 0.1 },
  pierce: { label: 'Goes through', unit: 'enemies' },
  recover: { label: 'Picked up again', unit: '%' },
  tier: { label: 'Tier' },
  recoil: { label: 'Recoil', unit: '°', step: 0.1, hint: 'Degrees the muzzle rises each shot; the view follows part of it. The Feel tab has the rest of how it kicks.' },
  recoilRecovery: { label: 'Recoil settles in', unit: 's', step: 0.01, hint: 'Seconds to settle back after a shot.' },
};

const clone = (d: WeaponDesign): WeaponDesign => structuredClone(d);
const show = (v: unknown): string =>
  typeof v === 'number' ? String(Math.round(v * 100) / 100) : typeof v === 'object' && v !== null ? Object.entries(v as Record<string, unknown>).filter(([k]) => k === 'on' || k === 'zoom' || k === 'style').map(([k, x]) => `${k} ${String(x)}`).join(', ') : String(v);

export function WeaponStudioDialog({ id }: { id?: string }) {
  const project = useEditor((s) => s.project);
  const weapons = useMemo(() => project?.weapons ?? [], [project?.weapons]);
  const [sel, setSel] = useState<string | null>(id ?? weapons[0]?.id ?? null);
  const saved = weapons.find((w) => w.id === sel) ?? null;
  const [draft, setDraft] = useState<WeaponDesign | null>(saved ? clone(saved) : null);
  const [tab, setTab] = useState<Tab>('numbers');
  // The balance lab's last results, for the design as it was when tried (null: not tried since it changed).
  const [lab, setLab] = useState<{ key: string; results: LabResult[] } | null>(null);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState<'delete' | 'close' | null>(null);
  // Making a new one.
  const [making, setMaking] = useState(!saved);
  const [words, setWords] = useState('');
  const [reading, setReading] = useState<WeaponReading | null>(null);
  const [kind, setKind] = useState('pistol');
  // Changing one in words.
  const [editWords, setEditWords] = useState('');
  const [edit, setEdit] = useState<WeaponReading | null>(null);
  const [keep, setKeep] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState('');

  useEffect(() => {
    setDraft(saved ? clone(saved) : null);
    setEdit(null);
    setConfirm(null);
    // Only when another weapon is chosen (or it is saved under a new version).
  }, [sel, saved]);

  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  const set = (fn: (d: WeaponDesign) => WeaponDesign) => setDraft((d) => (d ? fn(clone(d)) : d));
  const setStat = <K extends keyof WeaponStats>(k: K, v: WeaponStats[K]) => set((d) => ({ ...d, stats: { ...d.stats, [k]: v } }));

  const save = (d: WeaponDesign | null = draft, label = `Change ${d?.name ?? 'weapon'}`) => {
    if (!d) return;
    store.setStudioWeapons(label, weapons.map((w) => (w.id === d.id ? d : w)));
    setMessage(`Saved ${d.name}.`);
  };

  const create = (d: WeaponDesign) => {
    const taken = new Set(weapons.map((w) => w.name.toLowerCase()));
    const named = { ...d, name: uniqueName(d.name, taken) };
    store.setStudioWeapons(`Make ${named.name}`, [...weapons, named]);
    setSel(named.id);
    setMaking(false);
    setReading(null);
    setWords('');
    setTab('numbers');
    setMessage(`${named.name} is in the project. Make its pictures under Look, or place it on the map.`);
  };

  const remove = () => {
    if (!saved) return;
    const rest = weapons.filter((w) => w.id !== saved.id);
    store.setStudioWeapons(`Delete ${saved.name}`, rest);
    setSel(rest[0]?.id ?? null);
    setMaking(!rest.length);
    setConfirm(null);
    setMessage(`Deleted ${saved.name}. Its pictures stay in the library; maps that place it show a problem in the map check.`);
  };

  const place = () => {
    if (!saved) return;
    store.setBrush({ thing: `weapon_${saved.id}` as Exclude<ThingType, 'player_start'> });
    store.setTool('thing');
    store.closeDialog();
  };

  /** Make the weapon's pictures (all, or only some animations: the rest of its sheet is kept exactly). */
  const makeArt = async (only?: string[]) => {
    if (!draft) return;
    setBusy(only?.length ? `Making the ${only.join(', ')} pictures…` : 'Making its pictures…');
    // Let the message show before the work starts.
    await new Promise((r) => setTimeout(r, 30));
    try {
      const old = only?.length && draft.look.sheet ? store.artImage(draft.look.sheet) : null;
      const oldMeta = draft.look.sheet ? project?.assets.find((a) => a.id === draft.look.sheet)?.sheet : undefined;
      const keepSheet = old && oldMeta ? { image: imageOf(old), meta: oldMeta } : undefined;
      const art = makeWeaponArt(draft, { only, keep: keepSheet, seed: `${draft.id}|${Date.now()}` });
      const taken = new Set((project?.assets ?? []).map((a) => a.name.toLowerCase()));
      const gen = { route: 'weapon', prompt: draft.look.words || categoryOf(draft.category).name, at: Date.now() };
      const sheetId = await store.saveArt({ name: uniqueName(`${draft.name} pictures`, taken), kind: 'sprite', canvas: toCanvas(art.sheet), extra: { sheet: art.meta, gen } });
      taken.add(`${draft.name} pictures`.toLowerCase());
      const pickupId = only?.length ? draft.look.pickup : await store.saveArt({ name: uniqueName(`${draft.name} pickup`, taken), kind: 'sprite', canvas: toCanvas(art.pickup), extra: { gen } });
      if (!sheetId) throw new Error('The pictures could not be added to the library.');
      const next = { ...draft, look: { ...draft.look, sheet: sheetId, ...(pickupId ? { pickup: pickupId } : {}), muzzle: art.muzzle, sight: art.sight } };
      setDraft(next);
      save(next, only?.length ? `Make ${draft.name}'s ${only.join(', ')} again` : `Make ${draft.name}'s pictures`);
      setMessage(`${art.notes.join(' ')} Added to the library as new pictures (nothing was replaced).`);
    } catch (e) {
      setMessage(`The pictures could not be made: ${String((e as Error)?.message ?? e)}`);
    } finally {
      setBusy('');
    }
  };

  // ---------------------------------------------------------------- parts

  const list = (
    <div className="wst-list" style={{ minWidth: 190, maxWidth: 220, borderRight: '1px solid var(--border, #444)', paddingRight: 8 }} data-testid="wst-list">
      <button className={`btn btn-small${making ? ' btn-primary' : ''}`} onClick={() => (setMaking(true), setSel(null))} data-testid="wst-new">
        <Plus size={13} /> New weapon
      </button>
      {weapons.length === 0 && <p className="panel-note">No weapons of your own yet.</p>}
      {weapons.map((w) => (
        <button
          key={w.id}
          className={`btn btn-small btn-ghost${w.id === sel ? ' on' : ''}`}
          style={{ display: 'block', width: '100%', textAlign: 'left', marginTop: 4, fontWeight: w.id === sel ? 700 : 400 }}
          onClick={() => {
            setMaking(false);
            setSel(w.id);
          }}
          data-testid={`wst-pick-${w.id}`}
        >
          {w.name}
          <span className="panel-note"> · {categoryOf(w.category).name}</span>
        </button>
      ))}
    </div>
  );

  const groups = [...new Set(CATEGORIES.map((c) => c.group))];
  const maker = (
    <div data-testid="wst-maker">
      <Field label="Describe it" stacked hint="The kind of weapon, how it looks and how it should behave. Its numbers and pictures can be changed afterwards.">
        <textarea
          rows={3}
          value={words}
          placeholder="A futuristic military assault rifle with high damage, moderate recoil, a 30-round magazine and fast reload speed"
          onChange={(e) => setWords(e.target.value)}
          data-testid="wst-describe"
        />
      </Field>
      <div className="btn-row">
        <button className="btn" disabled={!words.trim()} onClick={() => setReading(readWeapon(words))} data-testid="wst-read">
          <Wand2 size={14} /> Read it
        </button>
      </div>
      {reading && (
        <div className="ag-box" data-testid="wst-understood" style={{ border: '1px solid var(--border, #444)', borderRadius: 6, padding: '8px 10px', margin: '8px 0' }}>
          <b>What I understood:</b> {reading.design.name}, a {categoryOf(reading.design.category).name.toLowerCase()} (works like the game's {reading.design.base}).
          {reading.design.look.words && <div className="panel-note">Looks: {reading.design.look.words}</div>}
          {fieldsFor(reading.design.category).includes('fireMode') && (
            <div className="panel-note" data-testid="wst-understood-firing">
              Firing: {FIRING[reading.design.stats.fireMode]}
              {reading.design.stats.fireMode === 'burst' ? ` of ${reading.design.stats.burst}` : ''}, {reading.design.stats.shotsPerSecond} shots a second
            </div>
          )}
          {reading.changes.length > 0 && (
            <ul data-testid="wst-understood-changes">
              {reading.changes.map((c, i) => (
                <li key={i}>
                  {c.label}: {show(c.from)} → <b>{show(c.to)}</b> <span className="panel-note">(“{c.because}”)</span>
                </li>
              ))}
            </ul>
          )}
          {reading.notes.map((n, i) => (
            <p key={i} className="panel-note">
              {n}
            </p>
          ))}
          <button className="btn btn-primary" onClick={() => create(reading.design)} data-testid="wst-create">
            <Plus size={14} /> Add this weapon
          </button>
        </div>
      )}
      <hr />
      <Field label="Or start from a kind">
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value)} data-testid="wst-kind">
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {CATEGORIES.filter((c) => c.group === g).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <button className="btn" onClick={() => create(newDesign(kind))} data-testid="wst-create-kind">
        <Plus size={14} /> Add a {categoryOf(kind).name.toLowerCase()}
      </button>
      <p className="panel-note">Bows and crossbows shoot the game's standard arrows and bolts.</p>
    </div>
  );

  const numbers = draft && (
    <div data-testid="wst-numbers">
      <Field label="Name">
        <input value={draft.name} maxLength={60} onChange={(e) => set((d) => ({ ...d, name: e.target.value }))} data-testid="wst-name" />
      </Field>
      <Field label="Kind" hint="How it works: what it fires and what ammunition it uses. Changing it keeps its pictures and numbers.">
        <select
          className="select"
          value={draft.category}
          onChange={(e) => set((d) => ({ ...d, category: e.target.value, base: categoryOf(e.target.value).base }))}
          data-testid="wst-category"
        >
          {groups.map((g) => (
            <optgroup key={g} label={g}>
              {CATEGORIES.filter((c) => c.group === g).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <button className="btn btn-small btn-ghost" title="Put back this kind's usual numbers" onClick={() => set((d) => ({ ...d, stats: { ...statsFor(d.category), tags: d.stats.tags, rarity: d.stats.rarity, tier: d.stats.tier } }))}>
          Usual numbers
        </button>
      </Field>
      <Toggle checked={draft.start} onChange={(v) => set((d) => ({ ...d, start: v }))} label="The player starts with it" testId="wst-start" />
      {fieldsFor(draft.category).map((f) => {
        if (f === 'infiniteAmmo')
          return <Toggle key={f} checked={draft.stats.infiniteAmmo} onChange={(v) => setStat('infiniteAmmo', v)} label="Never runs out (never reloads)" testId="wst-infinite" />;
        if (f === 'ammoPerShot' && draft.stats.infiniteAmmo) return null;
        if (f === 'dotKind')
          return draft.stats.dotDamage > 0 ? (
            <Field key={f} label="Burns, poisons or shocks">
              <Segmented
                value={draft.stats.dotKind}
                options={[
                  { value: 'fire', label: 'Fire' },
                  { value: 'poison', label: 'Poison' },
                  { value: 'shock', label: 'Shock' },
                ]}
                onChange={(v) => setStat('dotKind', v)}
                testId="wst-dotkind"
              />
            </Field>
          ) : null;
        if (f === 'dotSeconds' && !(draft.stats.dotDamage > 0)) return null;
        if (f === 'fireMode')
          return (
            <Field key={f} label="Firing" hint="Full auto: holding fire keeps shooting. Semi-automatic: one shot a press. Burst: a press fires a burst.">
              <Segmented
                value={draft.stats.fireMode}
                options={[
                  { value: 'auto', label: 'Full auto' },
                  { value: 'semi', label: 'Semi-automatic' },
                  { value: 'burst', label: 'Burst' },
                ]}
                onChange={(v) => setStat('fireMode', v)}
                testId="wst-firemode"
              />
            </Field>
          );
        if (f === 'ads')
          return (
            <div key={f}>
              <Toggle checked={draft.stats.ads.on} onChange={(v) => setStat('ads', { ...draft.stats.ads, on: v })} label="Aims down the sights" testId="wst-ads" />
              {draft.stats.ads.on && (
                <>
                  <Field label="Sights">
                    <select className="select" value={draft.stats.ads.style} onChange={(e) => setStat('ads', { ...draft.stats.ads, style: e.target.value as WeaponStats['ads']['style'] })} data-testid="wst-ads-style">
                      {AIM_STYLES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Zoom" hint="How many times closer things look while aiming.">
                    <Stepper value={draft.stats.ads.zoom} min={1.1} max={10} step={0.1} onChange={(v) => setStat('ads', { ...draft.stats.ads, zoom: v })} testId="wst-ads-zoom" suffix="×" />
                  </Field>
                  <p className="panel-note">Aiming speed, accuracy and walking speed while aiming are the game's (Game settings → Aiming).</p>
                </>
              )}
            </div>
          );
        if (f === 'rarity')
          return (
            <Field key={f} label="Rarity">
              <select className="select" value={draft.stats.rarity} onChange={(e) => setStat('rarity', e.target.value as WeaponStats['rarity'])} data-testid="wst-rarity">
                {RARITIES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </Field>
          );
        if (f === 'tags')
          return (
            <Field key={f} label="Tags" hint="Words to find it by, separated by commas.">
              <input
                value={draft.stats.tags.join(', ')}
                onChange={(e) => setStat('tags', e.target.value.split(',').map((t) => t.trim()).filter(Boolean).slice(0, 16))}
                data-testid="wst-tags"
              />
            </Field>
          );
        const info = FIELD_INFO[f];
        const lim = LIMITS[f];
        if (!info || !lim || typeof draft.stats[f] !== 'number') return null;
        if (f === 'burst' && draft.stats.fireMode !== 'burst') return null;
        return (
          <Field key={f} label={info.label} hint={info.hint}>
            <Stepper value={draft.stats[f] as number} min={lim[0]} max={lim[1]} step={info.step ?? 1} onChange={(v) => setStat(f, v as never)} testId={`wst-stat-${f}`} suffix={info.unit} />
          </Field>
        );
      })}
    </div>
  );

  const sheets = (project?.assets ?? []).filter((a) => a.kind === 'sprite' && a.sheet);
  const pictures = (project?.assets ?? []).filter((a) => a.kind === 'sprite' || a.kind === 'texture');
  const look = draft && (
    <div data-testid="wst-look">
      <Field label="What it looks like" stacked hint="Words for its pictures: colours, materials and style (futuristic, rusty, gold, alien, wooden…). How it looks never changes its numbers.">
        <input value={draft.look.words} maxLength={400} onChange={(e) => set((d) => ({ ...d, look: { ...d.look, words: e.target.value } }))} data-testid="wst-look-words" />
      </Field>
      <div className="btn-row">
        <button className="btn btn-primary" disabled={!!busy} onClick={() => void makeArt()} data-testid="wst-make-art">
          <Sparkles size={14} /> {draft.look.sheet ? 'Make new pictures' : 'Make its pictures'}
        </button>
        {draft.look.sheet && (
          <>
            {animationParts(draft).map((p) => (
              <button key={p} className="btn btn-small" disabled={!!busy} onClick={() => void makeArt([p])} title={`Make only the ${p} pictures again: the others stay exactly as they are`} data-testid={`wst-again-${p}`}>
                {p} again
              </button>
            ))}
            <button className="btn btn-small" onClick={() => void editInStudio(draft.look.sheet!).catch((e) => setMessage(String((e as Error)?.message ?? e)))} data-testid="wst-edit-art">
              <Pencil size={13} /> Draw on them (Animation studio)
            </button>
          </>
        )}
      </div>
      {busy && (
        <p className="panel-note" data-testid="wst-busy">
          {busy}
        </p>
      )}
      <Field label="First-person pictures" hint="A sprite sheet with animations named idle, fire, reload, aim, aimfire (and draw for bows, heavy for a melee heavy attack).">
        <select className="select" value={draft.look.sheet ?? ''} onChange={(e) => set((d) => ({ ...d, look: { ...d.look, ...(e.target.value ? { sheet: e.target.value } : { sheet: undefined }) } }))} data-testid="wst-sheet">
          <option value="">None: the {draft.base}'s pictures</option>
          {sheets.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Pickup picture">
        <select className="select" value={draft.look.pickup ?? ''} onChange={(e) => set((d) => ({ ...d, look: { ...d.look, ...(e.target.value ? { pickup: e.target.value } : { pickup: undefined }) } }))} data-testid="wst-pickup">
          <option value="">None: the {draft.base}'s pickup</option>
          {pictures.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </select>
      </Field>
      <Toggle checked={draft.look.hands} onChange={(v) => set((d) => ({ ...d, look: { ...d.look, hands: v } }))} label="Its hands take the game's skin and sleeves (Game settings → Hands)" testId="wst-hands" />
      <Field label="Size on screen">
        <Stepper value={draft.look.scale} min={0.25} max={3} step={0.05} onChange={(v) => set((d) => ({ ...d, look: { ...d.look, scale: v } }))} testId="wst-scale" suffix="×" />
      </Field>
      <Field label="Across / up">
        <Stepper value={draft.look.x} min={-320} max={320} step={4} onChange={(v) => set((d) => ({ ...d, look: { ...d.look, x: v } }))} testId="wst-x" />
        <Stepper value={draft.look.y} min={-200} max={200} step={4} onChange={(v) => set((d) => ({ ...d, look: { ...d.look, y: v } }))} testId="wst-y" />
      </Field>
      <WeaponPreview design={draft} />
    </div>
  );

  const groupsOfSounds = [...new Set(WEAPON_SOUNDS.map((s) => s.group))];
  const sound = draft && (
    <div data-testid="wst-sound">
      <Field label="Shot sound">
        <select
          className="select"
          value={draft.sounds.fire?.preset ?? ''}
          onChange={(e) => set((d) => ({ ...d, sounds: { ...d.sounds, ...(e.target.value ? { fire: { ...d.sounds.fire, preset: e.target.value } } : { fire: undefined }) } }))}
          data-testid="wst-fire-sound"
        >
          <option value="">The {draft.base}'s sound</option>
          {groupsOfSounds.map((g) => (
            <optgroup key={g} label={g}>
              {WEAPON_SOUNDS.filter((s) => s.group === g).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {draft.sounds.fire?.preset && (
          <button className="btn btn-small btn-ghost" title="Listen" onClick={() => store.previewWeaponSound(draft.sounds.fire!.preset!, draft.sounds.fire?.pitch ?? 1)} data-testid="wst-listen">
            <Play size={13} />
          </button>
        )}
      </Field>
      {draft.sounds.fire?.preset && (
        <Field label="Pitch">
          <Stepper value={draft.sounds.fire?.pitch ?? 1} min={0.25} max={3} step={0.05} onChange={(v) => set((d) => ({ ...d, sounds: { ...d.sounds, fire: { ...d.sounds.fire, pitch: v } } }))} testId="wst-pitch" suffix="×" />
        </Field>
      )}
      <Field label="Muzzle flash light" hint="How much each shot lights up the room (0: none).">
        <Stepper value={draft.effects.flash} min={0} max={1} step={0.05} onChange={(v) => set((d) => ({ ...d, effects: { ...d.effects, flash: v } }))} testId="wst-flash" />
      </Field>
      <Toggle
        checked={draft.effects.casings || draft.effects.tracers}
        onChange={(v) => set((d) => ({ ...d, effects: { ...d.effects, casings: v, tracers: v } }))}
        label={`Spent cases and tracers (as the ${draft.base} shows them)`}
        testId="wst-casings"
      />
    </div>
  );

  // Its feel (recoil, cases, handling): a gun's muzzle rise, settle time and kick while aiming are its numbers (stats.recoil,
  // recoilRecovery, ads.recoil, also on the Numbers tab); the rest is kept in design.feel, only what differs from its kind's.
  const feelBase = useMemo(() => (draft ? designFeelBase(draft, project?.assets ?? []) : null), [draft, project?.assets]);
  const fam = draft ? categoryOf(draft.category).family : 'firearm';
  const gun = fam === 'firearm' || fam === 'shotgun' || fam === 'launcher' || fam === 'energy';
  const setFeel = (next: FeelOverrides | undefined) =>
    set((d) => {
      const feel: FeelOverrides = structuredClone(next ?? {});
      let stats = d.stats;
      if (gun) {
        // A change, else as they are; "As it comes" (no changes): its kind's numbers, as a new design has them.
        const k = next ? null : newDesign(d.category, d.name, d.id).stats;
        const r = feel.recoil ?? {};
        stats = {
          ...d.stats,
          recoil: r.up ?? k?.recoil ?? d.stats.recoil,
          recoilRecovery: r.recover ?? k?.recoilRecovery ?? d.stats.recoilRecovery,
          ads: { ...d.stats.ads, recoil: r.ads ?? k?.ads.recoil ?? d.stats.ads.recoil },
        };
        delete r.up;
        delete r.recover;
        delete r.ads;
        if (Object.keys(r).length) feel.recoil = r;
        else delete feel.recoil;
      }
      const { feel: _was, ...rest } = d;
      return { ...rest, stats, ...(Object.keys(feel).length ? { feel } : {}) };
    });
  const feel$ = draft && feelBase && (
    <div data-testid="wst-feel">
      {fam === 'melee' ? (
        <p className="muted">Swings do not kick: a melee weapon has no recoil or cases.</p>
      ) : (
        <>
          <FeelEditor
            base={feelBase.base}
            over={draft.feel}
            kind={feelBase.kind}
            rate={1 / Math.max(0.1, draft.stats.shotsPerSecond)}
            auto={draft.stats.fireMode !== 'semi' && fam !== 'bow' && fam !== 'crossbow' && draft.stats.shotsPerSecond >= 4}
            archery={fam === 'bow' || fam === 'crossbow'}
            testId="wst-feel-editor"
            onChange={(next) => setFeel(next)}
          />
          <button
            className="btn"
            disabled={dirty || !saved}
            title={dirty ? 'Save first' : 'Play it in the real game, on a range of its own (your maps are not changed)'}
            onClick={() => store.tryWeapon(draft.id as WeaponId, draft.name)}
            data-testid="wst-try"
          >
            <Play size={13} /> Try it in a test range
          </button>
        </>
      )}
    </div>
  );

  // The balance lab: the weapon tried in the real game (src/weaponstudio/lab.ts); numbers only, its pictures untouched.
  const labKey = draft ? JSON.stringify([draft.category, draft.base, draft.stats]) : '';
  const tryInLab = () => {
    if (!draft) return;
    try {
      setLab({ key: labKey, results: runBalanceLab(draft) });
    } catch (e) {
      setMessage(`The balance lab could not try it: ${String((e as Error)?.message ?? e)}`);
    }
  };
  const lab$ = draft && (
    <div data-testid="wst-lab">
      <p className="muted" style={{ marginTop: 0 }}>
        {LAB_HOW} Time to kill: {LAB_HEALTH} health{' '}(the armored target has {LAB_ARMOR} armor as well, which takes a third of each hit while it lasts, as players and bots wear it in a match).
      </p>
      <button className="btn btn-primary" onClick={tryInLab} data-testid="wst-lab-run">
        {lab ? 'Try it again' : 'Try it in the lab'}
      </button>
      {lab && lab.key !== labKey && (
        <span className="muted" style={{ marginLeft: 8 }} data-testid="wst-lab-stale">
          Its numbers changed since: try it again.
        </span>
      )}
      {lab && (
        <table className="gs-table" style={{ marginTop: 8 }} data-testid="wst-lab-results">
          <thead>
            <tr>
              <th style={{ textAlign: 'left' }}>Target</th>
              <th>Shots</th>
              <th>Hit</th>
              <th>Damage a second</th>
              <th>Time to kill</th>
            </tr>
          </thead>
          <tbody>
            {lab.results.map((r) => (
              <tr key={r.target} data-testid={`wst-lab-${r.target}`}>
                <td style={{ textAlign: 'left' }}>{r.label}</td>
                <td>{r.shots}</td>
                <td>{r.fired ? `${Math.round((r.hits / r.fired) * 100)}%` : '–'}</td>
                <td>{r.dps}</td>
                <td>{r.ttk === null ? `not in ${r.seconds} s` : `${r.ttk} s`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );

  const words$ = draft && (
    <div data-testid="wst-words">
      <Field label="Change it in words" stacked hint='"Increase damage by 20%", "make the reload faster", "make it full auto", "give it a scope", "change the appearance to look alien without changing the stats", "regenerate the reload animation".'>
        <textarea rows={2} value={editWords} onChange={(e) => setEditWords(e.target.value)} data-testid="wst-edit-words" />
      </Field>
      <button
        className="btn"
        disabled={!editWords.trim()}
        onClick={() => {
          const r = readEdit(draft, editWords);
          setEdit(r);
          setKeep(new Set(r.changes.map((_c, i) => i)));
        }}
        data-testid="wst-edit-read"
      >
        <Wand2 size={14} /> Read it
      </button>
      {edit && (
        <div className="ag-box" style={{ border: '1px solid var(--border, #444)', borderRadius: 6, padding: '8px 10px', margin: '8px 0' }} data-testid="wst-changes">
          {edit.changes.length > 0 && <b>Changes (untick any to leave it out):</b>}
          {edit.changes.map((c: WeaponChange, i) => (
            <label key={i} style={{ display: 'block' }}>
              <input type="checkbox" checked={keep.has(i)} onChange={(e) => setKeep((k) => (e.target.checked ? new Set(k).add(i) : new Set([...k].filter((x) => x !== i))))} data-testid={`wst-change-${i}`} /> {c.label}:{' '}
              {show(c.from)} → <b>{show(c.to)}</b> <span className="panel-note">(“{c.because}”)</span>
            </label>
          ))}
          {edit.notes.map((n, i) => (
            <p key={i} className="panel-note">
              {n}
            </p>
          ))}
          <div className="btn-row">
            {edit.changes.length > 0 && (
              <button
                className="btn btn-primary"
                onClick={() => {
                  setDraft(applyChanges(draft, edit.changes.filter((_c, i) => keep.has(i))));
                  setEdit(null);
                  setEditWords('');
                  setMessage('Changes made: Save to keep them.');
                }}
                data-testid="wst-apply"
              >
                Make these changes
              </button>
            )}
            {edit.art.length > 0 && (
              <button className="btn" disabled={!!busy} onClick={() => void makeArt(edit.art.includes('look') ? undefined : edit.art)} data-testid="wst-edit-art-again">
                <Sparkles size={14} /> Make {edit.art.includes('look') ? 'new pictures' : `the ${edit.art.join(', ')} pictures again`}
              </button>
            )}
            <button className="btn btn-ghost" onClick={() => setEdit(null)}>
              Leave it
            </button>
          </div>
        </div>
      )}
    </div>
  );

  const editor = draft && (
    <div style={{ flex: 1, minWidth: 0 }}>
      <Segmented
        value={tab}
        options={[
          { value: 'numbers', label: 'Numbers' },
          { value: 'look', label: 'Look' },
          { value: 'sound', label: 'Sound & flash' },
          { value: 'feel', label: 'Feel' },
          { value: 'words', label: 'Change in words' },
          { value: 'lab', label: 'Balance lab' },
        ]}
        onChange={setTab}
        testId="wst-tabs"
      />
      <div style={{ marginTop: 8, maxHeight: '58vh', overflowY: 'auto' }}>
        {tab === 'numbers' && numbers}
        {tab === 'look' && look}
        {tab === 'sound' && sound}
        {tab === 'feel' && feel$}
        {tab === 'words' && words$}
        {tab === 'lab' && lab$}
      </div>
    </div>
  );

  const footer = (
    <>
      {message && (
        <span className="panel-note" style={{ marginRight: 'auto' }} data-testid="wst-message">
          {message}
        </span>
      )}
      {confirm === 'delete' && saved && (
        <>
          <span className="panel-note">Delete {saved.name}?</span>
          <button className="btn btn-danger" onClick={remove} data-testid="wst-delete-yes">
            Delete
          </button>
          <button className="btn" onClick={() => setConfirm(null)}>
            Keep it
          </button>
        </>
      )}
      {confirm === 'close' && (
        <>
          <span className="panel-note">Save the changes to {draft?.name}?</span>
          <button className="btn btn-primary" onClick={() => (save(), store.closeDialog())} data-testid="wst-close-save">
            Save
          </button>
          <button className="btn" onClick={() => store.closeDialog()} data-testid="wst-close-discard">
            Discard
          </button>
        </>
      )}
      {!confirm && saved && !making && (
        <>
          <button className="btn btn-ghost" onClick={() => setConfirm('delete')} data-testid="wst-delete" title="Delete this weapon">
            <Trash2 size={14} />
          </button>
          <button className="btn" onClick={place} disabled={dirty} title={dirty ? 'Save first' : 'Put a pickup of it on the map'} data-testid="wst-place">
            <MapPin size={14} /> Place on the map
          </button>
          {dirty && (
            <button className="btn" onClick={() => setDraft(clone(saved))} data-testid="wst-revert">
              Undo changes
            </button>
          )}
          <button className="btn btn-primary" disabled={!dirty} onClick={() => save()} data-testid="wst-save">
            Save
          </button>
        </>
      )}
      {!confirm && (
        <button className="btn" onClick={() => (dirty ? setConfirm('close') : store.closeDialog())} data-testid="wst-close">
          Close
        </button>
      )}
    </>
  );

  return (
    <Modal title="Weapon Studio" wide onClose={() => (dirty ? setConfirm('close') : store.closeDialog())} testId="weapon-studio" footer={footer}>
      <div style={{ display: 'flex', gap: 12 }}>
        {list}
        <div style={{ flex: 1, minWidth: 0 }}>{making || !draft ? maker : editor}</div>
      </div>
    </Modal>
  );
}

/** RGBA pixels of a canvas. */
function imageOf(c: HTMLCanvasElement) {
  const g = c.getContext('2d', { willReadFrequently: true })!;
  const d = g.getImageData(0, 0, c.width, c.height);
  return { width: c.width, height: c.height, data: d.data };
}

/** The weapon on a small game screen: idle, a shot, mid-reload and aiming, as the game places them. */
function WeaponPreview({ design }: { design: WeaponDesign }) {
  const project = useEditor((s) => s.project);
  const sheet = design.look.sheet ? project?.assets.find((a) => a.id === design.look.sheet) : undefined;
  const img = sheet ? store.artImage(sheet.id) : null;
  const shots = useMemo(() => {
    if (!sheet?.sheet || !img) return [];
    const out: { name: string; url: string }[] = [];
    const W = 160;
    const H = 100;
    for (const name of ['idle', 'fire', 'reload', 'aim']) {
      const a = pickAnimation(sheet.sheet, [name]);
      if (!a || (name !== 'idle' && a.name !== name)) continue;
      const n = name === 'reload' ? a.frames[Math.floor(a.frames.length / 2)] : name === 'fire' ? a.frames[0] : a.frames[0];
      const c = document.createElement('canvas');
      c.width = W;
      c.height = H;
      const g = c.getContext('2d')!;
      g.fillStyle = '#2b2f36';
      g.fillRect(0, 0, W, H);
      g.fillStyle = '#3c4250';
      g.fillRect(0, H * 0.55, W, H * 0.45);
      const fw = sheet.sheet.frameW;
      const fh = sheet.sheet.frameH;
      const cols = Math.max(1, Math.floor(img.width / fw));
      const r = placeFrame(fw, fh, design.look);
      g.imageSmoothingEnabled = false;
      g.drawImage(img, (n % cols) * fw, Math.floor(n / cols) * fh, fw, fh, (r.x * W) / 640, (r.y * H) / 400, (r.w * W) / 640, (r.h * H) / 400);
      if (name === 'aim') {
        g.strokeStyle = 'rgba(255,255,255,0.6)';
        g.strokeRect(W / 2 - 1, H / 2 - 1, 2, 2);
      }
      out.push({ name, url: c.toDataURL() });
    }
    return out;
  }, [sheet, img, design.look]);
  if (!shots.length) return <p className="panel-note">No pictures of its own yet: in the game it shows the {design.base}'s.</p>;
  return (
    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 8 }} data-testid="wst-preview">
      {shots.map((s) => (
        <figure key={s.name} style={{ margin: 0, textAlign: 'center' }}>
          <img src={s.url} width={160} height={100} alt={s.name} style={{ imageRendering: 'pixelated', border: '1px solid var(--border, #444)' }} />
          <figcaption className="panel-note">
            {s.name === 'aim' ? (
              <>
                <Crosshair size={11} /> aiming
              </>
            ) : (
              s.name
            )}
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
