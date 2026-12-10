/**
 * The Asset Studio's Characters tab (owner, 2026-12-10): choose a template or describe a character, change any of it
 * (skin tone, hair, clothes, what they hold, wear, directions, animations), see it from every side and animated, draw
 * it, draw one animation or one side again, and add it to the library, then use it in the game. Everything is drawn
 * by the built-in character drawer (charstudio/draw.ts), offline. Nothing in the library is ever overwritten: a
 * character drawn again is added as a new picture, and "keeping your hand edits" carries painted pixels over.
 */
import { Check, Copy, Pencil, Play, RefreshCw, Save, Sparkles, Trash2, Wand2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { fromCanvas, toCanvas } from '../../assetgen/browser';
import { uniqueName } from '../../assetgen/library';
import { sheetToFrames } from '../../assetgen/sheet';
import { drawCharacter, redrawKeepingEdits, sheetProblem, viewsOf, animationsOf, type CharacterArt } from '../../charstudio/draw';
import { readCharacter } from '../../charstudio/read';
import {
  ANIMATIONS,
  BOTTOMS,
  EXTRA_SKINS,
  EXTRAS,
  FACIAL_HAIR,
  HAIR_COLOURS,
  HAIR_STYLES,
  HEADWEAR,
  HELD,
  ROLES,
  SHOES,
  skinHex,
  SPECIES,
  TOPS,
  type CharacterSpec,
} from '../../charstudio/spec';
import { normalizeSpec, TEMPLATES, templateById } from '../../charstudio/templates';
import type { RGBAImage } from '../../model3d/types';
import { SKINS } from '../../project/hands';
import { LOOKS, type LookId, type SpriteSheet } from '../../project/media';
import { editInStudio } from '../../studio/files';
import { commands } from '../commands';
import { store, useEditor } from '../store';
import { Field, Segmented, Toggle } from './controls';

const LS_LAST = 'sfm.charstudio.last';
const LS_MINE = 'sfm.charstudio.templates';

interface MyTemplate {
  id: string;
  name: string;
  spec: CharacterSpec;
}

const loadJson = (k: string): unknown => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null');
  } catch {
    return null;
  }
};
const saveJson = (k: string, v: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full or blocked: the settings just are not remembered */
  }
};
function loadMine(): MyTemplate[] {
  const raw = loadJson(LS_MINE);
  return Array.isArray(raw)
    ? raw
        .filter((t): t is { id: string; name: string; spec: unknown } => !!t && typeof t.id === 'string' && typeof t.name === 'string')
        .slice(0, 100)
        .map((t) => ({
          id: t.id,
          name: t.name.slice(0, 60),
          spec: normalizeSpec(t.spec),
        }))
    : [];
}

/** A small picture of an RGBA frame, scaled up crisply. */
function Frame({ img, scale = 2, testId, title }: { img: RGBAImage | null | undefined; scale?: number; testId?: string; title?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    if (!img) {
      c.getContext('2d')?.clearRect(0, 0, c.width, c.height);
      return;
    }
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), 0, 0);
  }, [img]);
  return (
    <canvas
      ref={ref}
      title={title}
      data-testid={testId}
      style={{
        width: (img?.width ?? 64) * scale,
        height: (img?.height ?? 64) * scale,
        imageRendering: 'pixelated',
        background: 'repeating-conic-gradient(#3a424c 0 25%, #46505a 0 50%) 0 0 / 16px 16px',
        borderRadius: 4,
      }}
    />
  );
}

/** What the game will play of a character used as an enemy's look, in plain words (as drawEnemy in runtime/game.ts picks). */
function lookAnimations(anims: { game: string }[]): string {
  const has = (n: string) => anims.some((a) => a.game === n);
  const notes: string[] = [];
  if (!has('attack')) notes.push('it has no attack animation, so attacking shows its idle or walk');
  if (!has('pain')) notes.push('being hurt shows its idle or walk');
  if (!has('death') && !has('pain')) notes.push('with no death animation it disappears when it dies');
  const plays = ['idle', 'walk', 'attack', 'pain', 'death'].filter(has);
  return `it plays ${plays.join(', ')} from every side${notes.length ? `; ${notes.join('; ')}` : ''}`;
}

const sameLayout = (a: SpriteSheet, b: SpriteSheet) =>
  a.frameW === b.frameW &&
  a.frameH === b.frameH &&
  a.animations.length === b.animations.length &&
  a.animations.every((x, i) => x.name === b.animations[i].name && x.frames.join() === b.animations[i].frames.join());

export function CharacterTab() {
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const [spec, setSpec] = useState<CharacterSpec>(() => normalizeSpec(loadJson(LS_LAST) ?? templateById('npc')!.spec));
  const [desc, setDesc] = useState('');
  const [understood, setUnderstood] = useState<string[] | null>(null);
  const [art, setArt] = useState<CharacterArt | null>(null);
  const [drawnWith, setDrawnWith] = useState<CharacterSpec | null>(null);
  const [base, setBase] = useState<{
    assetId: string;
    name: string;
    image: RGBAImage;
    meta: SpriteSheet;
    spec: CharacterSpec;
  } | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [anim, setAnim] = useState('walk');
  const [view, setView] = useState('front-side');
  const [tick, setTick] = useState(0);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [mine, setMine] = useState<MyTemplate[]>(loadMine);
  const [look, setLookTarget] = useState<LookId>('enemy_zombie' as LookId);

  useEffect(() => saveJson(LS_LAST, spec), [spec]);
  const set = (patch: Partial<CharacterSpec>) => setSpec((s) => ({ ...s, ...patch }));
  const species = SPECIES.find((s) => s.id === spec.species) ?? SPECIES[0];
  const problem = sheetProblem(spec);
  const anims = useMemo(() => animationsOf(spec), [spec]);
  const views = viewsOf(spec.directions);
  const previewAnim = anims.find((a) => a.id === anim) ? anim : (anims[0]?.id ?? 'idle');
  const previewView = views.some((v) => v.name === view) ? view : views[Math.min(1, views.length - 1)].name;

  // The live preview: the chosen animation from every side, drawn again a moment after each change.
  const [preview, setPreview] = useState<CharacterArt | null>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        setPreview(drawCharacter({ ...spec, animations: [previewAnim] }));
      } catch (e) {
        setMessage(`The preview could not be drawn: ${(e as Error).message}`);
      }
    }, 120);
    return () => clearTimeout(t);
  }, [spec, previewAnim]);
  const asDrawn = !!art && !!drawnWith && JSON.stringify(drawnWith) === JSON.stringify(spec);
  const cut = useMemo(() => (art && !Object.keys(art.frames).length ? sheetToFrames(art.image, art.sheet.frameW, art.sheet.frameH) : null), [art]);
  const framesOf = (id: string, v: string): RGBAImage[] => {
    if (!asDrawn || !art) return preview?.frames[id]?.[v] ?? [];
    if (!cut) return art.frames[id]?.[v] ?? [];
    const game = anims.find((x) => x.id === id)?.game ?? id;
    const s = art.sheet.animations.find((x) => x.name === (v === 'front' ? game : `${game}-${v}`));
    return s ? s.frames.map((i) => cut[i]).filter(Boolean) : [];
  };
  const frames = framesOf(previewAnim, previewView);
  const a = anims.find((x) => x.id === previewAnim);
  useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), 1000 / Math.max(2, a?.fps ?? 8));
    return () => clearInterval(t);
  }, [a?.fps]);

  const characters = (project?.assets ?? []).filter((x) => x.gen?.character && x.sheet);
  const selectedNpc = (() => {
    const id = selection.things[0];
    const level = store.level;
    const t = level?.floors.flatMap((f) => f.things).find((x) => x.id === id);
    return t?.type === 'npc' ? t : null;
  })();

  const read = () => {
    if (!desc.trim()) return;
    const r = readCharacter(desc);
    setSpec({
      ...r.spec,
      seed: spec.seed,
      size: spec.size,
      directions: r.fixed.includes('directions') ? r.spec.directions : spec.directions,
      outline: spec.outline,
    });
    setUnderstood(r.understood);
    setMessage('');
  };
  const fromTemplate = (id: string) => {
    const t = templateById(id) ?? mine.find((m) => m.id === id);
    if (!t) return;
    setSpec({
      ...t.spec,
      size: spec.size,
      outline: spec.outline,
      extras: [...t.spec.extras],
      animations: [...t.spec.animations],
    });
    setUnderstood(null);
  };
  const open = (assetId: string) => {
    const asset = project?.assets.find((x) => x.id === assetId);
    const canvas = asset ? store.artImage(assetId) : null;
    if (!asset?.gen?.character || !asset.sheet || !canvas) return;
    const s = normalizeSpec(asset.gen.character);
    setSpec(s);
    setBase({
      assetId,
      name: asset.name,
      image: fromCanvas(canvas),
      meta: asset.sheet,
      spec: s,
    });
    setArt({
      image: fromCanvas(canvas),
      sheet: asset.sheet,
      frames: {},
      warnings: [],
      notes: [],
    });
    setDrawnWith(s);
    setSavedId(assetId);
    setMessage(`Opened "${asset.name}": change anything and draw it again (it is added as a new picture; the one in your files stays as it is).`);
  };

  /** Draw: everything, or only some animations or one side again (the rest kept from what was drawn last). */
  const draw = (o: { only?: string[]; views?: string[]; missingOnly?: boolean } = {}) => {
    if (problem) return setMessage(problem);
    setBusy(true);
    setMessage('Drawing…');
    setTimeout(() => {
      try {
        const keep = art && (o.only || o.views || o.missingOnly) ? { image: art.image, meta: art.sheet } : undefined;
        const r = drawCharacter(spec, { ...o, keep });
        setArt(r);
        setDrawnWith(spec);
        setSavedId(null);
        setMessage([...r.notes, ...r.warnings].join(' '));
      } catch (e) {
        setMessage(`It could not be drawn: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    }, 20);
  };

  /** The opened character drawn again with the new settings; every pixel painted by hand stays. */
  const keepEdits = () => {
    if (!base) return;
    const before = drawCharacter(base.spec);
    const after = drawCharacter(spec);
    if (!sameLayout(before.sheet, base.meta) || !sameLayout(after.sheet, base.meta))
      return setMessage(
        'Hand edits can be kept only when the frames are laid out as before: the same animations, directions and size, and no frames added or taken away in the Animation studio. Draw it instead (your edits are not carried over), or change only looks (skin, hair, clothes, colours).',
      );
    const r = redrawKeepingEdits(base.image, before.image, after.image);
    setArt({
      image: r.image,
      sheet: base.meta,
      frames: {},
      warnings: [],
      notes: [],
    });
    setDrawnWith(spec);
    setSavedId(null);
    setMessage(
      r.edited
        ? `Drawn again with the new settings; ${r.edited} pixel${r.edited === 1 ? '' : 's'} you painted kept as they were.`
        : 'Drawn again with the new settings (no hand-painted pixels were found to keep).',
    );
  };

  const add = async () => {
    if (!art) return;
    const taken = new Set((project?.assets ?? []).map((x) => x.name.toLowerCase()));
    const t = templateById(spec.template);
    const name = uniqueName(base ? `${base.name}` : (t?.name ?? 'Character'), taken);
    const id = await store.saveArt({
      name,
      kind: 'sprite',
      canvas: toCanvas(art.image),
      extra: {
        sheet: art.sheet,
        gen: {
          route: 'character',
          item: t?.item ?? 'A/npc',
          at: Date.now(),
          character: spec,
          ...(desc.trim() ? { prompt: desc.trim().slice(0, 600) } : {}),
        },
      },
    });
    if (!id) return setMessage('It was not added (the project is busy saving; try again).');
    setSavedId(id);
    setMessage(`Added "${name}" to your files. Use it in the game below, or edit its frames in the Animation studio.`);
  };

  const saveTemplate = () => {
    const t: MyTemplate = {
      id: `my-${Date.now().toString(36)}`,
      name: `${templateById(spec.template)?.name ?? 'Character'} (mine)`,
      spec,
    };
    const next = [...mine, t];
    setMine(next);
    saveJson(LS_MINE, next);
    setMessage(`Saved as a template: "${t.name}". Rename it below.`);
  };
  const editMine = (id: string, change: Partial<MyTemplate> | null) => {
    const next = change === null ? mine.filter((m) => m.id !== id) : mine.map((m) => (m.id === id ? { ...m, ...change } : m));
    setMine(next);
    saveJson(LS_MINE, next);
  };

  const swatch = (hex: string, on: boolean, onClick: () => void, title: string, testId: string) => (
    <button
      key={testId}
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={on}
      onClick={onClick}
      data-testid={testId}
      style={{
        width: 20,
        height: 20,
        borderRadius: 4,
        background: hex,
        border: on ? '2px solid var(--accent, #f5a623)' : '1px solid #0006',
        padding: 0,
        cursor: 'pointer',
      }}
    />
  );
  const select = (label: string, value: string, options: readonly { id: string; name: string }[], onChange: (v: string) => void, testId: string) => (
    <label
      className="panel-note"
      style={{
        display: 'inline-flex',
        flexDirection: 'column',
        gap: 2,
        minWidth: 120,
      }}
    >
      {label}
      <select className="select" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId}>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  const colour = (label: string, value: string, onChange: (v: string) => void, testId: string) => (
    <label className="panel-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} data-testid={testId} aria-label={label} /> {label}
    </label>
  );
  const named = (list: readonly string[]) =>
    list.map((x) => ({
      id: x,
      name: x === 'none' ? 'None' : x[0].toUpperCase() + x.slice(1).replace(/-/g, ' '),
    }));
  const groups = [...new Set(TEMPLATES.map((t) => t.group))];
  const people = species.clothed;

  return (
    <div data-testid="cs-panel">
      <div className="btn-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <label className="panel-note" style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
          Start from a template
          <select className="select" value="" onChange={(e) => e.target.value && fromTemplate(e.target.value)} data-testid="cs-template">
            <option value="">{templateById(spec.template)?.name ?? 'Choose…'}…</option>
            {groups.map((g) => (
              <optgroup key={g} label={g}>
                {TEMPLATES.filter((t) => t.group === g).map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            ))}
            {mine.length > 0 && (
              <optgroup label="My templates">
                {mine.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {characters.length > 0 && (
          <label className="panel-note" style={{ display: 'inline-flex', flexDirection: 'column', gap: 2 }}>
            Or open one from your files
            <select className="select" value={base?.assetId ?? ''} onChange={(e) => e.target.value && open(e.target.value)} data-testid="cs-open">
              <option value="">Characters you made…</option>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <Field
        label="Or describe it"
        hint='Plain words: "a nurse with dark skin and red hair", "a fast zombie in rags", "a robot with glowing blue eyes", "an old man with a beard holding a pipe". Anything it does not know is left as the template has it.'
      >
        <div className="btn-row">
          <input
            className="input"
            style={{ flex: 1 }}
            value={desc}
            maxLength={600}
            onChange={(e) => setDesc(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && read()}
            placeholder="a man"
            data-testid="cs-describe"
            aria-label="Describe the character"
          />
          <button className="btn btn-small" onClick={read} disabled={!desc.trim()} data-testid="cs-read">
            <Wand2 size={14} /> Read it
          </button>
        </div>
        {understood && (
          <ul className="panel-note" style={{ margin: '4px 0 0 16px' }} data-testid="cs-understood">
            {understood.map((u, i) => (
              <li key={i}>{u}</li>
            ))}
          </ul>
        )}
      </Field>

      <div
        style={{
          display: 'flex',
          gap: 12,
          alignItems: 'flex-start',
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            flex: '1 1 380px',
            minWidth: 320,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
          data-testid="cs-settings"
        >
          <div className="btn-row" style={{ flexWrap: 'wrap' }}>
            {select(
              'Body',
              spec.species,
              SPECIES,
              (v) => {
                const s = SPECIES.find((x) => x.id === v)!;
                set({
                  species: v,
                  skin: s.skin,
                  ...(s.glow ? { eyes: s.glow } : {}),
                  ...(s.hair ? {} : { hair: 'none' }),
                  ...(s.clothed ? {} : { top: 'none', bottom: 'none', shoes: 'none' }),
                });
              },
              'cs-species',
            )}
            {select(
              'In the game',
              spec.role,
              ROLES.map((r) => ({
                id: r,
                name: r === 'player' ? 'Player character' : r[0].toUpperCase() + r.slice(1),
              })),
              (v) => set({ role: v as CharacterSpec['role'] }),
              'cs-role',
            )}
          </div>
          {species.plan === 'biped' && (
            <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
              <Segmented
                value={spec.presentation}
                options={[
                  { value: 'masculine', label: 'Masculine' },
                  { value: 'feminine', label: 'Feminine' },
                  { value: 'neutral', label: 'Androgynous' },
                ]}
                onChange={(v) => set({ presentation: v })}
                testId="cs-presentation"
              />
              <Segmented
                value={spec.build}
                options={[
                  { value: 'slim', label: 'Slim' },
                  { value: 'average', label: 'Average' },
                  { value: 'heavy', label: 'Heavy' },
                  { value: 'muscular', label: 'Muscular' },
                ]}
                onChange={(v) => set({ build: v })}
                testId="cs-build"
              />
              <Segmented
                value={spec.age}
                options={[
                  { value: 'child', label: 'Child' },
                  { value: 'young', label: 'Young' },
                  { value: 'adult', label: 'Adult' },
                  { value: 'elder', label: 'Older' },
                ]}
                onChange={(v) => set({ age: v })}
                testId="cs-age"
              />
            </div>
          )}
          <label className="panel-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            Size {Math.round(spec.height * 100)}%
            <input
              type="range"
              min={30}
              max={160}
              value={Math.round(spec.height * 100)}
              onChange={(e) => set({ height: +e.target.value / 100 })}
              data-testid="cs-height"
              aria-label="Size"
            />
          </label>
          <div>
            <div className="panel-note">
              Skin tone{species.plan !== 'biped' ? ' (hide, fur or hull)' : ''}:{' '}
              {SKINS.find((s) => s.id === spec.skin)?.name ?? EXTRA_SKINS.find((s) => s.id === spec.skin)?.name ?? spec.skin}
            </div>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                gap: 3,
                marginTop: 2,
              }}
              data-testid="cs-skins"
            >
              {SKINS.map((s) => swatch(skinHex(s.id), spec.skin === s.id, () => set({ skin: s.id }), `${s.name} (${s.group})`, `cs-skin-${s.id}`))}
              {EXTRA_SKINS.map((s) => swatch(skinHex(s.id), spec.skin === s.id, () => set({ skin: s.id }), s.name, `cs-skin-${s.id}`))}
              {colour('Own colour', skinHex(spec.skin), (v) => set({ skin: v }), 'cs-skin-custom')}
            </div>
          </div>
          {species.hair && (
            <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
              {select('Hair', spec.hair, named(HAIR_STYLES), (v) => set({ hair: v as CharacterSpec['hair'] }), 'cs-hair')}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                {HAIR_COLOURS.map((c) => swatch(c.hex, spec.hairColour === c.hex, () => set({ hairColour: c.hex }), c.name, `cs-hair-colour-${c.id}`))}
                {colour('', spec.hairColour, (v) => set({ hairColour: v }), 'cs-hair-colour-custom')}
              </div>
              {species.plan === 'biped' &&
                select('Facial hair', spec.facialHair, named(FACIAL_HAIR), (v) => set({ facialHair: v as CharacterSpec['facialHair'] }), 'cs-facial')}
            </div>
          )}
          {people && (
            <>
              <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
                {select(
                  'Wearing',
                  spec.top,
                  TOPS,
                  (v) =>
                    set({
                      top: v,
                      topColour: TOPS.find((x) => x.id === v)!.hex,
                    }),
                  'cs-top',
                )}
                {colour('', spec.topColour, (v) => set({ topColour: v }), 'cs-top-colour')}
                {select(
                  'Below',
                  spec.bottom,
                  BOTTOMS,
                  (v) =>
                    set({
                      bottom: v,
                      bottomColour: BOTTOMS.find((x) => x.id === v)!.hex,
                    }),
                  'cs-bottom',
                )}
                {colour('', spec.bottomColour, (v) => set({ bottomColour: v }), 'cs-bottom-colour')}
                {select('Feet', spec.shoes, named(SHOES), (v) => set({ shoes: v as CharacterSpec['shoes'] }), 'cs-shoes')}
              </div>
              <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
                {select(
                  'On the head',
                  spec.head,
                  HEADWEAR,
                  (v) =>
                    set({
                      head: v,
                      headColour: HEADWEAR.find((x) => x.id === v)!.hex,
                    }),
                  'cs-head',
                )}
                {colour('', spec.headColour, (v) => set({ headColour: v }), 'cs-head-colour')}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px' }} data-testid="cs-extras">
                {EXTRAS.map((x) => (
                  <label
                    key={x}
                    className="panel-note"
                    style={{
                      display: 'inline-flex',
                      gap: 3,
                      alignItems: 'center',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={spec.extras.includes(x)}
                      onChange={(e) =>
                        set({
                          extras: e.target.checked ? [...spec.extras, x] : spec.extras.filter((y) => y !== x),
                        })
                      }
                      data-testid={`cs-extra-${x}`}
                    />
                    {x.replace(/-/g, ' ')}
                  </label>
                ))}
              </div>
            </>
          )}
          <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'flex-end' }}>
            {species.plan === 'biped' &&
              select(
                'Holding',
                spec.held,
                HELD,
                (v) => {
                  const h = HELD.find((x) => x.id === v)!;
                  const animations = h.ranged ? [...new Set([...spec.animations, 'shoot'])] : spec.animations;
                  set({ held: v, animations });
                },
                'cs-held',
              )}
            {colour('Eyes', spec.eyes, (v) => set({ eyes: v }), 'cs-eyes')}
          </div>
          <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            {(['dirt', 'blood', 'damage'] as const).map((k) => (
              <label key={k} className="panel-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                {k === 'dirt' ? 'Dirt' : k === 'blood' ? 'Blood' : 'Damage'}
                <input type="range" min={0} max={3} value={spec[k]} onChange={(e) => set({ [k]: +e.target.value })} data-testid={`cs-${k}`} aria-label={k} />
              </label>
            ))}
          </div>
          <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="panel-note">Directions</span>
            <Segmented
              value={String(spec.directions)}
              options={[
                { value: '8', label: '8 (5 views)' },
                { value: '4', label: '4 (3 views)' },
                { value: '1', label: 'Front only' },
              ]}
              onChange={(v) => set({ directions: +v as 1 | 4 | 8 })}
              testId="cs-directions"
            />
            <label className="panel-note" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              Frame size
              <select className="select" value={spec.size} onChange={(e) => set({ size: +e.target.value })} data-testid="cs-size">
                {[32, 48, 64, 96, 128].map((n) => (
                  <option key={n} value={n}>
                    {n} px
                  </option>
                ))}
              </select>
            </label>
            <Toggle checked={spec.outline} onChange={(v) => set({ outline: v })} label="Outline" testId="cs-outline" />
          </div>
          <div>
            <div className="panel-note">Animations (the game plays idle, walk, attack, pain and death; the others are for your own use)</div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '2px 10px' }} data-testid="cs-anims">
              {ANIMATIONS.filter((x) => x.for === 'all' || (x.for === 'people' ? people : true)).map((x) => (
                <label
                  key={x.id}
                  className="panel-note"
                  style={{
                    display: 'inline-flex',
                    gap: 3,
                    alignItems: 'center',
                  }}
                  title={`${x.frames} frames at ${x.fps} a second${x.loop ? ', repeating' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={spec.animations.includes(x.id)}
                    onChange={(e) =>
                      set({
                        animations: e.target.checked ? [...spec.animations, x.id] : spec.animations.filter((y) => y !== x.id),
                      })
                    }
                    data-testid={`cs-anim-${x.id}`}
                  />
                  {x.name}
                </label>
              ))}
            </div>
          </div>
          {problem && (
            <div className="panel-note" style={{ color: 'var(--warn, #e0a030)' }} data-testid="cs-problem">
              {problem}
            </div>
          )}
        </div>

        <div
          style={{
            flex: '0 1 340px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            alignItems: 'flex-start',
          }}
          data-testid="cs-preview"
        >
          <div className="btn-row" style={{ alignItems: 'center' }}>
            <Play size={14} />
            <select className="select" value={previewAnim} onChange={(e) => setAnim(e.target.value)} data-testid="cs-preview-anim" aria-label="Animation shown">
              {anims.map((x) => (
                <option key={x.id} value={x.id}>
                  {ANIMATIONS.find((y) => y.id === x.id)?.name} ({x.game})
                </option>
              ))}
            </select>
          </div>
          <Frame
            img={frames.length ? frames[tick % frames.length] : null}
            scale={Math.max(2, Math.round(192 / spec.size))}
            testId="cs-preview-main"
            title={`${previewAnim}, ${previewView}`}
          />
          <div className="btn-row" style={{ flexWrap: 'wrap' }}>
            {views.map((v) => (
              <button
                key={v.name}
                type="button"
                className={`btn btn-small${v.name === previewView ? ' btn-primary' : ''}`}
                onClick={() => setView(v.name)}
                style={{ padding: 2, height: 'auto', lineHeight: 0 }}
                title={`From the ${v.name}`}
                data-testid={`cs-view-${v.name}`}
              >
                <Frame img={framesOf(previewAnim, v.name)[0]} scale={48 / spec.size} />
              </button>
            ))}
          </div>
          <div className="panel-note">
            {drawnWith && JSON.stringify(drawnWith) === JSON.stringify(spec) ? 'As drawn.' : 'Preview: it changes as you change the settings.'} The game mirrors
            the side views for the other side.
          </div>
        </div>
      </div>

      <div className="btn-row" style={{ flexWrap: 'wrap', marginTop: 8 }}>
        <button className="btn btn-primary" onClick={() => draw()} disabled={busy || !!problem} data-testid="cs-draw">
          <Sparkles size={14} /> Draw it
        </button>
        {art && drawnWith && (
          <>
            <button
              className="btn"
              onClick={() => draw({ only: [previewAnim] })}
              disabled={busy || !!problem}
              data-testid="cs-again-anim"
              title="Only this animation is drawn again; every other frame stays exactly as it is"
            >
              <RefreshCw size={14} /> Draw “{ANIMATIONS.find((y) => y.id === previewAnim)?.name}” again
            </button>
            <button
              className="btn"
              onClick={() => draw({ views: [previewView] })}
              disabled={busy || !!problem}
              data-testid="cs-again-view"
              title="Only this side is drawn again, in every animation"
            >
              <RefreshCw size={14} /> Draw the {previewView} again
            </button>
            <button
              className="btn"
              onClick={() => draw({ missingOnly: true })}
              disabled={busy || !!problem}
              data-testid="cs-fill"
              title="New directions or animations are drawn; what was drawn before stays"
            >
              <RefreshCw size={14} /> Draw only what is missing
            </button>
          </>
        )}
        {base && (
          <button
            className="btn"
            onClick={keepEdits}
            disabled={busy}
            data-testid="cs-keep-edits"
            title="For a new skin tone, colours or clothes on a character you painted on: every pixel you painted stays"
          >
            <Pencil size={14} /> Draw again keeping your hand edits
          </button>
        )}
        <button className="btn" onClick={() => void add()} disabled={!art || busy || !!savedId} data-testid="cs-add">
          <Check size={14} /> {savedId ? 'In your files' : 'Add to the library'}
        </button>
        <button className="btn btn-ghost" onClick={saveTemplate} data-testid="cs-save-template">
          <Save size={14} /> Save as my template
        </button>
      </div>

      {savedId && (
        <div className="btn-row" style={{ flexWrap: 'wrap', alignItems: 'center', marginTop: 6 }} data-testid="cs-use">
          <span className="panel-note">Use it in the game:</span>
          <select
            className="select"
            value={look}
            onChange={(e) => setLookTarget(e.target.value as LookId)}
            data-testid="cs-use-look"
            aria-label="Enemy it replaces"
          >
            {LOOKS.filter((l) => l.group === 'Enemies').map((l) => (
              <option key={l.id} value={l.id}>
                as the {l.name}
              </option>
            ))}
          </select>
          <button
            className="btn btn-small"
            onClick={() => {
              store.setLook(look, savedId);
              setMessage(
                `Every ${LOOKS.find((l) => l.id === look)?.name} in the game now looks like this character (${lookAnimations(anims)}). Undo puts the old look back.`,
              );
            }}
            data-testid="cs-use-look-go"
          >
            Use the look
          </button>
          <button
            className="btn btn-small"
            disabled={!selectedNpc}
            title={selectedNpc ? 'The selected person on the map shows this character' : 'Select a person (NPC) on the map first'}
            onClick={() => {
              if (selectedNpc && commands.setThingProps(selectedNpc.id, { art: savedId }, 'Change how they look'))
                setMessage('The selected person now looks like this character.');
            }}
            data-testid="cs-use-npc"
          >
            For the selected person
          </button>
          <button className="btn btn-small btn-ghost" onClick={() => void editInStudio(savedId)} data-testid="cs-studio">
            <Pencil size={12} /> Edit its frames in the Animation studio
          </button>
        </div>
      )}
      {message && (
        <div className="panel-note" role="status" style={{ marginTop: 6 }} data-testid="cs-message">
          {message}
        </div>
      )}
      {mine.length > 0 && (
        <details style={{ marginTop: 8 }} data-testid="cs-mine">
          <summary className="panel-note">My templates ({mine.length})</summary>
          {mine.map((t) => (
            <div key={t.id} className="btn-row" style={{ alignItems: 'center' }}>
              <input
                className="input"
                value={t.name}
                maxLength={60}
                onChange={(e) => editMine(t.id, { name: e.target.value })}
                aria-label="Template name"
                data-testid={`cs-mine-name-${t.id}`}
                style={{ flex: 1 }}
              />
              <button className="btn btn-small" onClick={() => fromTemplate(t.id)} title="Use it">
                Use
              </button>
              <button className="btn btn-small" onClick={() => editMine(t.id, { spec })} title="Replace its settings with the ones above">
                <Save size={12} />
              </button>
              <button
                className="btn btn-small"
                onClick={() => {
                  const copy = {
                    ...t,
                    id: `my-${Date.now().toString(36)}`,
                    name: `${t.name} copy`,
                  };
                  const next = [...mine, copy];
                  setMine(next);
                  saveJson(LS_MINE, next);
                }}
                title="Duplicate"
              >
                <Copy size={12} />
              </button>
              <button className="btn btn-small" onClick={() => editMine(t.id, null)} title="Delete this template" data-testid={`cs-mine-delete-${t.id}`}>
                <Trash2 size={12} />
              </button>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}
