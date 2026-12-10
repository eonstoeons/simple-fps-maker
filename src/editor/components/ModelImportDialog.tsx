/**
 * 3D model to sprites: open a model made in another app (GLB/glTF, OBJ with its MTL and textures, STL), look at it,
 * choose the views, animations, size, light and look, draw it into frames, and add the sheet to the library like any
 * sprite sheet (then use it for an enemy, a decoration, or open it in the Animation studio to draw over it).
 *
 * Nothing is modelled or animated here: the model and its animations are drawn as they are in the file
 * (src/model3d, a software renderer, so it runs the same everywhere and needs nothing installed).
 */
import { Box, Check, Download, Film, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { downloadBytes, toCanvas, toPng } from '../../assetgen/browser';
import { paletteOf, quantize, type RGBAImage } from '../../assetgen/image';
import { uniqueName } from '../../assetgen/library';
import {
  checkModel,
  decodeTextures,
  DEFAULT_LIGHT,
  framingBox,
  MODEL_EXTENSIONS,
  modelInfo,
  ModelError,
  parseModel,
  renderDirections,
  renderModel,
  toGameSheet,
  toSheet,
  type DirectionFrame,
  type ModelData,
  type RenderView,
} from '../../model3d';
import type { SpriteSheet } from '../../project/media';
import { editInStudio } from '../../studio/files';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Field, Segmented, Toggle } from './controls';

type Purpose = 'enemy' | 'sprite' | 'directions';
const GAME_NAMES = ['idle', 'walk', 'attack', 'pain', 'death'] as const;

/** The game's name for a model's animation, guessed from its own ("Run" → walk), or its own name. */
export function guessGameName(name: string): string {
  const n = name.toLowerCase();
  if (/idle|stand|breath|rest/.test(n)) return 'idle';
  if (/walk|run|move|jog|crawl|fly/.test(n)) return 'walk';
  if (/attack|shoot|fire|punch|bite|slash|swing|strike|cast/.test(n)) return 'attack';
  if (/death|die|dead|dying/.test(n)) return 'death';
  if (/hurt|pain|damage|hit|react|flinch/.test(n)) return 'pain';
  return name;
}

interface Opts {
  purpose: Purpose;
  directions: 4 | 8 | 16;
  size: number;
  frames: number;
  fps: number;
  pitch: number;
  turn: number;
  lightYaw: number;
  ambient: number;
  intensity: number;
  outline: boolean;
  outlineColor: string;
  smooth: boolean;
  crisp: boolean;
  ground: boolean;
  colours: number;
  perspective: boolean;
}
const DEFAULTS: Opts = {
  purpose: 'enemy',
  directions: 8,
  size: 64,
  frames: 6,
  fps: 8,
  pitch: 10,
  turn: 0,
  lightYaw: -35,
  ambient: DEFAULT_LIGHT.ambient,
  intensity: DEFAULT_LIGHT.intensity,
  outline: false,
  outlineColor: '#101010',
  smooth: true,
  crisp: true,
  ground: true,
  colours: 0,
  perspective: false,
};

/** An animation of the model to draw (null: the model at rest), under which name. */
interface AnimPick {
  anim: number | null;
  label: string;
  on: boolean;
  name: string;
}

function lightOf(o: Opts): NonNullable<RenderView['light']> {
  const a = (o.lightYaw * Math.PI) / 180;
  return { dir: [Math.sin(a) * 0.7, 0.7, Math.cos(a) * 0.7], ambient: o.ambient, intensity: o.intensity };
}

function Pic({ img, scale = 2, testId }: { img: RGBAImage | null; scale?: number; testId?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !img) return;
    c.width = img.width;
    c.height = img.height;
    c.getContext('2d')!.drawImage(toCanvas(img), 0, 0);
  }, [img]);
  if (!img) return null;
  return (
    <canvas
      ref={ref}
      data-testid={testId}
      style={{
        width: img.width * scale,
        height: img.height * scale,
        imageRendering: 'pixelated',
        background: 'repeating-conic-gradient(#444 0% 25%, #2a2a2a 0% 50%) 50% / 12px 12px',
        borderRadius: 4,
      }}
    />
  );
}

/** A sheet's animations playing, one at a time (chosen from a list). */
function SheetPreview({ frames, sheet }: { frames: RGBAImage[]; sheet: SpriteSheet }) {
  const [which, setWhich] = useState(0);
  const [k, setK] = useState(0);
  const a = sheet.animations[Math.min(which, sheet.animations.length - 1)];
  useEffect(() => {
    setK(0);
    const t = setInterval(() => setK((x) => x + 1), 1000 / Math.max(1, a?.fps ?? 8));
    return () => clearInterval(t);
  }, [a]);
  if (!a) return null;
  const f = a.loop ? a.frames[k % a.frames.length] : a.frames[Math.min(k, a.frames.length - 1)];
  return (
    <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
      <Pic img={frames[f] ?? null} scale={Math.max(1, Math.floor(160 / sheet.frameH))} testId="mi-sheet-preview" />
      <select className="select" size={Math.min(8, sheet.animations.length)} value={which} onChange={(e) => setWhich(+e.target.value)} aria-label="Animation" data-testid="mi-anim-list">
        {sheet.animations.map((x, i) => (
          <option key={x.name} value={i}>
            {x.name} ({x.frames.length})
          </option>
        ))}
      </select>
    </div>
  );
}

export function ModelImportDialog() {
  const project = useEditor((s) => s.project);
  const [fileName, setFileName] = useState('');
  const [model, setModel] = useState<ModelData | null>(null);
  const [textures, setTextures] = useState<(RGBAImage | null)[]>([]);
  const [error, setError] = useState('');
  const [o, setO] = useState<Opts>(DEFAULTS);
  const [anims, setAnims] = useState<AnimPick[]>([]);
  const [look, setLook] = useState({ yaw: 30, anim: null as number | null, time: 0 });
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ image: RGBAImage; sheet: SpriteSheet; frames: RGBAImage[]; warnings: string[] } | null>(null);
  const [name, setName] = useState('');
  const [added, setAdded] = useState<string | null>(null);
  const set = (p: Partial<Opts>) => {
    setO((x) => ({ ...x, ...p }));
    setResult(null);
  };

  const open = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = [...list];
    const bytes = new Map<string, Uint8Array>();
    for (const f of files) bytes.set(f.name.toLowerCase(), new Uint8Array(await f.arrayBuffer()));
    // The model is the first file that is one; the others are what it refers to (.bin, .mtl, textures).
    const main = files.find((f) => MODEL_EXTENSIONS.some((x) => f.name.toLowerCase().endsWith(x))) ?? files[0];
    const resolve = (uri: string) => {
      const base = decodeURIComponent(uri).split(/[\\/]/).pop()!.toLowerCase();
      return bytes.get(base) ?? null;
    };
    setResult(null);
    setAdded(null);
    try {
      const m = parseModel(main.name, bytes.get(main.name.toLowerCase())!, resolve);
      setModel(m);
      setFileName(main.name);
      setError('');
      setName(main.name.replace(/\.[^.]+$/, ''));
      setTextures(await decodeTextures(m).catch(() => []));
      // Each animation under the game's name for it, once (a second attack is attack2); the model at rest stands in for idle.
      const used = new Set<string>();
      const list: AnimPick[] = m.animations.map((a, i) => {
        const base = guessGameName(a.name || `anim${i + 1}`).replace(/[^\w-]/g, '').toLowerCase() || `anim${i + 1}`;
        let n = base;
        for (let k = 2; used.has(n); k++) n = `${base}${k}`;
        used.add(n);
        return { anim: i, label: a.name || `Animation ${i + 1}`, on: true, name: n };
      });
      if (!used.has('idle')) list.unshift({ anim: null, label: 'At rest (no animation)', on: true, name: 'idle' });
      setAnims(list.slice(0, 24));
      setLook({ yaw: 30, anim: list[0]?.anim ?? null, time: 0 });
    } catch (e) {
      setModel(null);
      setError(e instanceof ModelError ? e.message : `That file could not be read: ${(e as Error).message}`);
    }
  };

  const info = useMemo(() => (model ? modelInfo(model) : null), [model]);
  const advice = useMemo(() => (model ? checkModel(model) : []), [model]);
  const fit = useMemo(() => (model ? framingBox(model, anims.filter((a) => a.on).map((a) => a.anim)) : undefined), [model, anims]);
  const duration = look.anim !== null && model ? model.animations[look.anim]?.duration ?? 0 : 0;

  // The live look at the model, as it will be drawn (but bigger).
  const preview = useMemo(() => {
    if (!model) return null;
    try {
      return renderModel(model, textures, {
        width: 160,
        height: 160,
        yaw: look.yaw + o.turn,
        pitch: o.pitch,
        anim: look.anim,
        time: look.time,
        loop: true,
        light: lightOf(o),
        outline: o.outline ? { color: o.outlineColor, width: 1 } : null,
        fit,
        groundAlign: o.ground,
        supersample: o.smooth ? 2 : 1,
        projection: o.perspective ? 'perspective' : 'orthographic',
        crisp: o.crisp,
      });
    } catch {
      return null;
    }
  }, [model, textures, look, o, fit]);

  const draw = () => {
    if (!model) return;
    setBusy(true);
    setAdded(null);
    // Let the window say "Drawing…" before the work starts.
    setTimeout(() => {
      try {
        const chosen = anims.filter((a) => a.on);
        const frames: DirectionFrame[] = renderDirections(model, textures, {
          directions: o.purpose === 'sprite' ? 1 : o.directions,
          frames: o.frames,
          animations: chosen.length ? chosen.map((a) => a.anim) : [null],
          size: o.size,
          pitch: o.pitch,
          turn: o.turn,
          light: lightOf(o),
          outline: o.outline ? { color: o.outlineColor, width: 1 } : null,
          groundAlign: o.ground,
          supersample: o.smooth ? 2 : 1,
          projection: o.perspective ? 'perspective' : 'orthographic',
          crisp: o.crisp,
        });
        // Fewer colours, the same palette for every frame (so they match).
        if (o.colours > 0) {
          const pal = paletteOf(
            frames.map((f) => f.image),
            o.colours,
          );
          for (const f of frames) quantize(f.image, pal, 0);
        }
        const names: Record<string, string> = {};
        for (const a of chosen) names[a.anim === null ? 'rest' : (model.animations[a.anim]?.name ?? '')] = a.name || a.label;
        let out: { image: RGBAImage; sheet: SpriteSheet; warnings: string[] };
        let cut: RGBAImage[];
        if (o.purpose === 'directions') {
          const packed = toSheet(frames, 8);
          const animations: SpriteSheet['animations'] = [];
          const by = new Map<string, number[]>();
          frames.forEach((f, i) => {
            const key = `${names[f.animation] ?? f.animation}-d${f.direction}`;
            by.set(key, [...(by.get(key) ?? []), i]);
          });
          for (const [n, list] of by) animations.push({ name: n.slice(0, 40), frames: list, fps: o.fps, loop: true });
          out = { image: packed.image, sheet: { frameW: packed.frameW, frameH: packed.frameH, animations: animations.slice(0, 64) }, warnings: animations.length > 64 ? ['Only the first 64 animations are kept.'] : [] };
          cut = frames.map((f) => f.image);
        } else {
          const g = toGameSheet(frames, { names, fps: o.fps });
          out = g;
          cut = cutFrames(g.image, g.sheet);
        }
        setResult({ ...out, frames: cut });
      } catch (e) {
        setError(e instanceof ModelError ? e.message : `It could not be drawn: ${(e as Error).message}`);
      } finally {
        setBusy(false);
      }
    }, 30);
  };

  const add = async (thenEdit: boolean) => {
    if (!result || !project) return;
    const taken = new Set(project.assets.map((a) => a.name.toLowerCase()));
    const n = uniqueName(name || 'Model', taken);
    const id = await store.saveArt({
      name: n,
      kind: 'sprite',
      canvas: toCanvas(result.image),
      extra: { sheet: result.sheet, gen: { route: 'model', item: fileName.slice(0, 60), at: Date.now() } },
    });
    if (!id) return;
    setAdded(n);
    if (thenEdit) await editInStudio(id).catch((e) => store.log('error', String((e as Error)?.message ?? e), true));
  };

  const footer = (
    <>
      <button className="btn" onClick={() => store.closeDialog()} data-testid="mi-close">
        Close
      </button>
      {result && (
        <>
          <button className="btn" onClick={async () => downloadBytes(await toPng(result.image), `${(name || 'model').replace(/[^\w -]/g, '')}.png`)} data-testid="mi-download">
            <Download size={14} /> PNG
          </button>
          <button className="btn" onClick={() => void add(true)} disabled={!!result.warnings.length} data-testid="mi-add-edit">
            <Film size={14} /> Add and open in the Animation studio
          </button>
          <button className="btn btn-primary" onClick={() => void add(false)} disabled={!!result.warnings.length} data-testid="mi-add">
            <Check size={14} /> Add to the library
          </button>
        </>
      )}
      {!result && (
        <button className="btn btn-primary" disabled={!model || busy || !anims.some((a) => a.on)} onClick={draw} data-testid="mi-draw">
          <Box size={14} /> {busy ? 'Drawing…' : 'Draw the frames'}
        </button>
      )}
    </>
  );

  const frameCount = (o.purpose === 'sprite' ? 1 : o.purpose === 'enemy' ? 5 : o.directions) * anims.filter((a) => a.on).reduce((s, a) => s + (a.anim === null ? 1 : o.frames), 0);
  return (
    <Modal title="3D model to sprites" onClose={() => store.closeDialog()} wide testId="model-import" footer={footer}>
      <p className="panel-note">
        Open a model made in Blender or another 3D app (GLB or glTF; OBJ with its .mtl and textures; STL). Pick its other files at the same time if it has them. FBX: export it as GLB first.
      </p>
      <label className="btn btn-small" style={{ display: 'inline-flex', gap: 6 }}>
        <Upload size={14} /> Open a model…
        <input type="file" multiple accept={[...MODEL_EXTENSIONS, '.bin', '.mtl', '.png', '.jpg', '.jpeg', '.webp', '.fbx'].join(',')} style={{ display: 'none' }} onChange={(e) => void open(e.target.files)} data-testid="mi-file" />
      </label>{' '}
      {fileName && <b data-testid="mi-name">{fileName}</b>}
      {error && (
        <p className="panel-note" role="alert" style={{ color: 'var(--danger, #e66)' }} data-testid="mi-error">
          {error}
        </p>
      )}
      {model && info && (
        <div style={{ display: 'flex', gap: 16, marginTop: 10, flexWrap: 'wrap' }}>
          <div>
            <Pic img={preview} scale={2} testId="mi-preview" />
            <Field label="Turn to look">
              <input type="range" min={-180} max={180} value={look.yaw} onChange={(e) => setLook((l) => ({ ...l, yaw: +e.target.value }))} aria-label="Turn to look" data-testid="mi-look-yaw" />
            </Field>
            {model.animations.length > 0 && (
              <Field label="Pose">
                <select className="select" value={look.anim ?? ''} onChange={(e) => setLook((l) => ({ ...l, anim: e.target.value === '' ? null : +e.target.value, time: 0 }))} aria-label="Pose">
                  <option value="">At rest</option>
                  {model.animations.map((a, i) => (
                    <option key={i} value={i}>
                      {a.name || `Animation ${i + 1}`}
                    </option>
                  ))}
                </select>
                {duration > 0 && (
                  <input type="range" min={0} max={duration} step={duration / 50} value={look.time} onChange={(e) => setLook((l) => ({ ...l, time: +e.target.value }))} aria-label="Time" />
                )}
              </Field>
            )}
            <ul className="panel-note" data-testid="mi-info" style={{ maxWidth: 340 }}>
              {info.lines.map((l, i) => (
                <li key={i}>{l}</li>
              ))}
              {advice.map((l, i) => (
                <li key={`a${i}`} style={{ color: 'var(--warn, #db3)' }}>
                  {l}
                </li>
              ))}
            </ul>
          </div>
          <div style={{ flex: 1, minWidth: 320 }} className="cg-choices">
            <Field label="For">
              <Segmented
                value={o.purpose}
                options={[
                  { value: 'enemy', label: 'Enemy or person (5 views)' },
                  { value: 'sprite', label: 'One view' },
                  { value: 'directions', label: 'Every direction' },
                ]}
                onChange={(v) => set({ purpose: v })}
                testId="mi-purpose"
              />
            </Field>
            {o.purpose === 'directions' && (
              <Field label="Directions">
                <Segmented value={o.directions} options={[4, 8, 16].map((n) => ({ value: n as 4 | 8 | 16, label: String(n) }))} onChange={(v) => set({ directions: v })} testId="mi-directions" />
              </Field>
            )}
            <Field label="Animations" hint="The game looks for idle, walk, attack, pain and death. Untick what you don't need.">
              <ul style={{ listStyle: 'none', paddingLeft: 0, margin: 0 }} data-testid="mi-anims">
                {anims.map((a, i) => (
                  <li key={i} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <input type="checkbox" checked={a.on} onChange={(e) => setAnims((l) => l.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} aria-label={a.label} data-testid={`mi-anim-${i}`} />
                    <span style={{ flex: 1 }}>{a.label}</span>
                    as
                    <input
                      className="input"
                      list="mi-game-names"
                      value={a.name}
                      maxLength={30}
                      style={{ width: 110 }}
                      aria-label={`Name for ${a.label}`}
                      onChange={(e) => {
                        setAnims((l) => l.map((x, j) => (j === i ? { ...x, name: e.target.value.replace(/[^\w-]/g, '').toLowerCase() } : x)));
                        setResult(null);
                      }}
                    />
                  </li>
                ))}
              </ul>
              <datalist id="mi-game-names">
                {GAME_NAMES.map((n) => (
                  <option key={n} value={n} />
                ))}
              </datalist>
            </Field>
            <Field label="Frame size (pixels)">
              <Segmented value={[32, 48, 64, 96, 128].includes(o.size) ? o.size : null} options={[32, 48, 64, 96, 128].map((n) => ({ value: n, label: String(n) }))} onChange={(v) => set({ size: v })} testId="mi-size" />
            </Field>
            <Field label="Frames per animation">
              <input className="input" type="number" min={1} max={24} value={o.frames} style={{ width: 70 }} onChange={(e) => set({ frames: Math.max(1, Math.min(24, +e.target.value || 1)) })} data-testid="mi-frames" aria-label="Frames per animation" />{' '}
              <span className="panel-note">
                at <input className="input" type="number" min={1} max={30} value={o.fps} style={{ width: 56 }} onChange={(e) => set({ fps: Math.max(1, Math.min(30, +e.target.value || 8)) })} aria-label="Frames a second" /> a second · {frameCount} frames in all
              </span>
            </Field>
            <Field label="Camera">
              <span className="panel-note">Looking down</span>{' '}
              <input type="range" min={0} max={60} value={o.pitch} onChange={(e) => set({ pitch: +e.target.value })} aria-label="Looking down" data-testid="mi-pitch" />{' '}
              <span className="panel-note">Front faces</span>{' '}
              <input type="range" min={-180} max={180} step={15} value={o.turn} onChange={(e) => set({ turn: +e.target.value })} aria-label="Turn the model" data-testid="mi-turn" />
              <Toggle checked={o.perspective} onChange={(v) => set({ perspective: v })} label="Perspective" />
            </Field>
            <Field label="Light">
              <span className="panel-note">From</span>{' '}
              <input type="range" min={-180} max={180} value={o.lightYaw} onChange={(e) => set({ lightYaw: +e.target.value })} aria-label="Light direction" />{' '}
              <span className="panel-note">Ambient</span>{' '}
              <input type="range" min={0} max={100} value={Math.round(o.ambient * 100)} onChange={(e) => set({ ambient: +e.target.value / 100 })} aria-label="Ambient light" />{' '}
              <span className="panel-note">Strength</span>{' '}
              <input type="range" min={0} max={150} value={Math.round(o.intensity * 100)} onChange={(e) => set({ intensity: +e.target.value / 100 })} aria-label="Light strength" />
            </Field>
            <Field label="Look">
              <div className="btn-row" style={{ flexWrap: 'wrap' }}>
                <Toggle checked={o.outline} onChange={(v) => set({ outline: v })} label="Outline" testId="mi-outline" />
                {o.outline && <input type="color" value={o.outlineColor} onChange={(e) => set({ outlineColor: e.target.value })} aria-label="Outline colour" />}
                <Toggle checked={o.smooth} onChange={(v) => set({ smooth: v })} label="Smooth edges" />
                <Toggle checked={o.crisp} onChange={(v) => set({ crisp: v })} label="Hard see-through edge (as the game draws)" />
                <Toggle checked={o.ground} onChange={(v) => set({ ground: v })} label="Feet on the bottom" />
                <select className="select" value={o.colours} onChange={(e) => set({ colours: +e.target.value })} aria-label="Colours" data-testid="mi-colours">
                  <option value={0}>All colours</option>
                  {[8, 16, 32, 64].map((n) => (
                    <option key={n} value={n}>
                      {n} colours (retro)
                    </option>
                  ))}
                </select>
              </div>
            </Field>
          </div>
        </div>
      )}
      {result && (
        <div style={{ borderTop: '1px solid var(--border, #444)', marginTop: 10, paddingTop: 8 }} data-testid="mi-result">
          <p className="panel-note" data-testid="mi-result-info">
            {result.sheet.animations.length} animation{result.sheet.animations.length === 1 ? '' : 's'}, {result.frames.length} frames of {result.sheet.frameW} × {result.sheet.frameH} ({result.image.width} × {result.image.height} sheet).
          </p>
          {result.warnings.map((w, i) => (
            <p key={i} className="panel-note" style={{ color: 'var(--warn, #db3)' }} data-testid="mi-warning">
              {w}
            </p>
          ))}
          <SheetPreview frames={result.frames} sheet={result.sheet} />
          <Field label="Name">
            <input className="input" value={name} maxLength={70} onChange={(e) => setName(e.target.value)} data-testid="mi-asset-name" aria-label="Name" />
          </Field>
          {added && (
            <p className="panel-note" role="status" data-testid="mi-added">
              Added "{added}" to the library's sprite sheets. Use it as an enemy's or a person's look, or as a decoration.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** The frames of a sheet picture, in order (frameW × frameH on its grid). */
function cutFrames(image: RGBAImage, sheet: SpriteSheet): RGBAImage[] {
  const cols = Math.max(1, Math.floor(image.width / sheet.frameW));
  const n = Math.max(0, ...sheet.animations.flatMap((a) => a.frames)) + 1;
  const out: RGBAImage[] = [];
  for (let k = 0; k < n; k++) {
    const f = { width: sheet.frameW, height: sheet.frameH, data: new Uint8ClampedArray(sheet.frameW * sheet.frameH * 4) };
    const ox = (k % cols) * sheet.frameW;
    const oy = Math.floor(k / cols) * sheet.frameH;
    for (let y = 0; y < sheet.frameH && oy + y < image.height; y++)
      f.data.set(image.data.subarray(((oy + y) * image.width + ox) * 4, ((oy + y) * image.width + ox + sheet.frameW) * 4), y * sheet.frameW * 4);
    out.push(f);
  }
  return out;
}
