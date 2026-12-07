/**
 * Adjust a texture: start from a built-in or own texture and change its
 * colours (brightness, contrast, saturation, tint), turn, flip or shift it,
 * and choose how many cells one repeat covers. The result is saved as one of
 * the project's own textures; the original is never changed.
 */
import { RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BUILTIN_TEXTURES, getTexture } from '../../assets/builtin';
import { TEXTURE_SCALES, defaultAdjust, type TextureAdjust } from '../../project/media';
import { adjustTexture } from '../adjust';
import { ctx2d } from '../art';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Field, Segmented, Toggle } from './controls';
import { CloseQuestion } from './CloseQuestion';
import { useCloseGuard } from '../unsavedWork';

type Use = 'wall' | 'floor' | 'ceiling';

function useSourceImage(id: string): HTMLCanvasElement | HTMLImageElement | null {
  const [img, setImg] = useState<HTMLCanvasElement | HTMLImageElement | null>(null);
  const assets = useEditor((s) => s.project?.assets);
  useEffect(() => {
    const own = store.artImage(id);
    if (own) return setImg(own);
    const t = getTexture(id);
    if (!t?.url) return setImg(null);
    let live = true;
    const el = new Image();
    el.onload = () => live && setImg(el);
    el.onerror = () => live && setImg(null);
    el.src = t.url;
    return () => {
      live = false;
    };
  }, [id, assets]);
  return img;
}

function Range({
  label,
  value,
  min,
  max,
  onChange,
  testId,
  suffix = '',
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
  testId: string;
  suffix?: string;
}) {
  return (
    <label className="adj-range">
      <span>{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} data-testid={testId} />
      <output>
        {value > 0 && min < 0 ? '+' : ''}
        {value}
        {suffix}
      </output>
    </label>
  );
}

export function AdjustTextureDialog({ assetId, from: startFrom }: { assetId?: string; from?: string }) {
  const assets = useEditor((s) => s.project?.assets);
  const wallBrush = useEditor((s) => s.brush.wall);
  const editing = assetId ? assets?.find((a) => a.id === assetId) : undefined;
  const ownTextures = (assets ?? []).filter((a) => a.kind === 'texture' && a.id !== assetId);
  const firstFrom = editing?.adjust?.from ?? startFrom ?? wallBrush ?? BUILTIN_TEXTURES[0].id;
  const [adj, setAdj] = useState<TextureAdjust>(() => (editing?.adjust ? { ...editing.adjust } : defaultAdjust(firstFrom)));
  const [scale, setScale] = useState<number>(editing?.scale ?? 1);
  const fromName = (id: string) => getTexture(id)?.name ?? assets?.find((a) => a.id === id)?.name ?? id;
  const fromCategory = (id: string): Use => {
    const c = getTexture(id)?.category ?? assets?.find((a) => a.id === id)?.category;
    return c === 'floor' || c === 'ceiling' ? c : 'wall';
  };
  const [use, setUse] = useState<Use>(editing?.category ?? fromCategory(firstFrom));
  const [name, setName] = useState(editing?.name ?? `${fromName(firstFrom)} (adjusted)`);
  const [saving, setSaving] = useState(false);
  // The settings as the window opened: with anything changed, Esc, Cancel, a click outside and closing the tab ask first.
  const settings = JSON.stringify({ adj, scale, use, name });
  const [firstSettings] = useState(settings);
  const me = useEditor((s) => (s.dialog?.kind === 'adjust-texture' ? s.dialog : s.dialogBehind?.kind === 'adjust-texture' ? s.dialogBehind : null));
  const closeMe = () => (me ? store.closeDialogIf(me) : store.closeDialog());
  const guard = useCloseGuard(settings !== firstSettings, closeMe);
  const src = useSourceImage(adj.from);
  const result = useMemo(() => (src ? adjustTexture(src, adj) : null), [src, adj]);
  const beforeRef = useRef<HTMLCanvasElement>(null);
  const afterRef = useRef<HTMLCanvasElement>(null);
  const tiledRef = useRef<HTMLCanvasElement>(null);

  const set = (patch: Partial<TextureAdjust>) => setAdj((a) => ({ ...a, ...patch }));

  useEffect(() => {
    const draw = (c: HTMLCanvasElement | null, img: CanvasImageSource | null) => {
      if (!c) return;
      const g = ctx2d(c);
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, c.width, c.height);
      if (img) g.drawImage(img, 0, 0, c.width, c.height);
    };
    draw(beforeRef.current, src);
    draw(afterRef.current, result);
    // A 4 × 4 cell patch of wall or floor, at the chosen scale.
    const t = tiledRef.current;
    if (t) {
      const g = ctx2d(t);
      g.imageSmoothingEnabled = false;
      g.clearRect(0, 0, t.width, t.height);
      if (result) {
        const cell = t.width / 4;
        const rep = cell * scale;
        for (let y = 0; y < t.height; y += rep) for (let x = 0; x < t.width; x += rep) g.drawImage(result, x, y, rep, rep);
        g.strokeStyle = 'rgba(255,255,255,0.18)';
        for (let i = 1; i < 4; i++) {
          g.beginPath();
          g.moveTo(i * cell + 0.5, 0);
          g.lineTo(i * cell + 0.5, t.height);
          g.moveTo(0, i * cell + 0.5);
          g.lineTo(t.width, i * cell + 0.5);
          g.stroke();
        }
      }
    }
  }, [src, result, scale]);

  const save = async () => {
    if (!result || saving) return;
    const mine = store.getState().dialog;
    setSaving(true);
    const id = await store.saveAdjusted({ id: assetId, name: name.trim() || 'Adjusted texture', canvas: result, adjust: adj, scale, category: use });
    setSaving(false);
    if (!id) return;
    // Only this window, if it is still open: never one opened while the work was going on.
    store.closeDialogIf(mine);
    // Ready to paint with.
    store.setBrush({ [use]: id });
  };

  const size = result?.width ?? 64;
  return (
    <Modal
      title={editing ? `Adjust texture: ${editing.name}` : 'Adjust a texture'}
      wide
      onClose={guard.request}
      testId="adjust-texture"
      footer={
        guard.asking ? (
          <CloseQuestion
            message="This adjusted texture is not saved to the project."
            keepLabel="Keep adjusting"
            testId="adjust"
            canSave={!!result && !saving}
            onKeep={guard.keep}
            onDiscard={closeMe}
            onSave={() => void save()}
          />
        ) : (
          <>
            <button className="btn" onClick={guard.request} data-testid="adjust-cancel">
              Cancel
            </button>
            <button className="btn btn-primary" data-testid="adjust-save" disabled={!result || saving} onClick={() => void save()}>
              {editing ? 'Save changes' : 'Save as a new texture'}
            </button>
          </>
        )
      }
    >
      <div className="adj-layout">
        <div className="adj-previews">
          <figure>
            <canvas ref={beforeRef} width={128} height={128} className="adj-canvas" />
            <figcaption>Before</figcaption>
          </figure>
          <figure>
            <canvas ref={afterRef} width={128} height={128} className="adj-canvas" data-testid="adjust-after" />
            <figcaption>After</figcaption>
          </figure>
          <figure className="adj-tiled">
            <canvas ref={tiledRef} width={264} height={264} className="adj-canvas" data-testid="adjust-tiled" />
            <figcaption>4 × 4 cells on the map</figcaption>
          </figure>
        </div>
        <div className="adj-controls">
          <Field label="Start from">
            <select
              className="select"
              value={adj.from}
              data-testid="adjust-from"
              onChange={(e) => {
                const f = e.target.value;
                set({ from: f });
                if (!editing) {
                  setName(`${fromName(f)} (adjusted)`);
                  setUse(fromCategory(f));
                }
              }}
            >
              {ownTextures.length > 0 && (
                <optgroup label="Your textures">
                  {ownTextures.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </optgroup>
              )}
              {(['wall', 'door', 'trim', 'floor', 'ceiling'] as const).map((c) => (
                <optgroup key={c} label={`Built-in ${c === 'trim' ? 'trim and steps' : c}`}>
                  {BUILTIN_TEXTURES.filter((t) => t.category === c).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          {!src && <p className="panel-note warn">That texture is not available.</p>}
          <h4 className="sheet-head">Colour</h4>
          <Range label="Brightness" value={adj.brightness} min={-100} max={100} onChange={(v) => set({ brightness: v })} testId="adjust-brightness" />
          <Range label="Contrast" value={adj.contrast} min={-100} max={100} onChange={(v) => set({ contrast: v })} testId="adjust-contrast" />
          <Range label="Saturation" value={adj.saturation} min={-100} max={100} onChange={(v) => set({ saturation: v })} testId="adjust-saturation" />
          <div className="adj-tint">
            <Range label="Tint" value={adj.tintAmount} min={0} max={100} onChange={(v) => set({ tintAmount: v })} testId="adjust-tint-amount" suffix="%" />
            <input type="color" value={adj.tint} onChange={(e) => set({ tint: e.target.value })} aria-label="Tint colour" data-testid="adjust-tint" />
          </div>
          <h4 className="sheet-head">Turn, flip and shift</h4>
          <Field label="Turn">
            <Segmented
              value={adj.rotate}
              testId="adjust-rotate"
              options={([0, 90, 180, 270] as const).map((r) => ({ value: r, label: r === 0 ? 'None' : `${r}°` }))}
              onChange={(r) => set({ rotate: r })}
            />
          </Field>
          <div className="btn-row">
            <Toggle checked={adj.flipX} onChange={(v) => set({ flipX: v })} label="Mirror left to right" testId="adjust-flip-x" />
            <Toggle checked={adj.flipY} onChange={(v) => set({ flipY: v })} label="Upside down" testId="adjust-flip-y" />
          </div>
          <Range label="Shift across" value={adj.offsetX} min={0} max={size - 1} onChange={(v) => set({ offsetX: v })} testId="adjust-offset-x" suffix=" px" />
          <Range label="Shift down" value={adj.offsetY} min={0} max={size - 1} onChange={(v) => set({ offsetY: v })} testId="adjust-offset-y" suffix=" px" />
          <h4 className="sheet-head">Size on the map</h4>
          <Field label="One repeat covers" hint="Bigger: the picture is stretched over more cells, so patterns look larger">
            <Segmented
              value={scale}
              testId="adjust-scale"
              options={TEXTURE_SCALES.map((s) => ({ value: s, label: s === 0.5 ? '½ cell' : s === 1 ? '1 cell' : `${s} cells` }))}
              onChange={setScale}
            />
          </Field>
          <h4 className="sheet-head">Save as</h4>
          <Field label="Name">
            <input className="text-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} data-testid="adjust-name" />
          </Field>
          <Field label="Use for">
            <Segmented
              value={use}
              testId="adjust-use"
              options={[
                { value: 'wall', label: 'Walls' },
                { value: 'floor', label: 'Floors' },
                { value: 'ceiling', label: 'Ceilings' },
              ]}
              onChange={setUse}
            />
          </Field>
          <button
            className="mini-btn"
            onClick={() => {
              setAdj(defaultAdjust(adj.from));
              setScale(1);
            }}
          >
            <RotateCcw size={13} /> Reset all
          </button>
        </div>
      </div>
    </Modal>
  );
}
