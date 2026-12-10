/**
 * Export pictures and animations (Export & Publishing, 2026-12-10): one of the project's own pictures or sprite sheets
 * as a PNG sprite sheet laid out as chosen, its frames one by one, a GIF for each animation, BMP copies, and the
 * sheet's description (SFM JSON, Aseprite-style JSON). Made here in the browser and saved to the downloads: one file
 * as it is, several in one zip. The choices are remembered in this browser.
 */
import { ArrowLeft, Download } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { APP_VERSION } from '../../project/package';
import { createZipBlob } from '../../project/zip';
import { assetFiles, DEFAULT_ASSET_EXPORT, filePart, type AssetExportChoice, type AssetFiles } from '../../export/assets/bundle';
import type { RgbaImage, SheetOptions } from '../../export/assets/layout';
import { fromCanvas, toCanvas } from '../../assetgen/browser';
import { encodePng } from '../art';
import { downloadBlob } from '../exportSession';
import { formatBytes, store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Field, Segmented, Stepper, Toggle } from './controls';

const PREFS_KEY = 'sfm.assetexport.prefs';

function loadChoice(): AssetExportChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return DEFAULT_ASSET_EXPORT;
    const d = DEFAULT_ASSET_EXPORT;
    const b = (v: unknown, def: boolean) => (typeof v === 'boolean' ? v : def);
    const n = (v: unknown, lo: number, hi: number, def: number) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : def;
    const l = raw.layout ?? {};
    return {
      sheet: b(raw.sheet, d.sheet),
      frames: b(raw.frames, d.frames),
      gif: b(raw.gif, d.gif),
      bmp: b(raw.bmp, d.bmp),
      sfmJson: b(raw.sfmJson, d.sfmJson),
      aseprite: raw.aseprite === 'hash' || raw.aseprite === 'array' ? raw.aseprite : 'none',
      layout: {
        layout: ['horizontal', 'vertical', 'grid', 'packed'].includes(l.layout) ? l.layout : 'grid',
        // Absent: about square (the layout's own choice), until the person sets a number.
        columns: l.columns === undefined ? undefined : n(l.columns, 1, 64, 4),
        order: l.order === 'frames' ? 'frames' : 'animations',
        padding: n(l.padding, 0, 16, 0),
        spacing: n(l.spacing, 0, 16, 0),
        margin: n(l.margin, 0, 16, 0),
        scale: n(l.scale, 1, 8, 1),
        trim: b(l.trim, false),
        powerOfTwo: b(l.powerOfTwo, false),
      },
    };
  } catch {
    return DEFAULT_ASSET_EXPORT;
  }
}

const png = (img: RgbaImage) =>
  encodePng(toCanvas({ width: img.width, height: img.height, data: new Uint8ClampedArray(img.data.buffer, img.data.byteOffset, img.data.length) }));

export function AssetExportDialog({ assetId }: { assetId?: string }) {
  const project = useEditor((s) => s.project);
  const pictures = useMemo(() => (project?.assets ?? []).filter((a) => a.kind === 'sprite' || a.kind === 'texture' || a.kind === 'sky'), [project]);
  const [id, setId] = useState(assetId && pictures.some((a) => a.id === assetId) ? assetId : (pictures.find((a) => a.sheet)?.id ?? pictures[0]?.id ?? ''));
  const [choice, setChoiceState] = useState<AssetExportChoice>(loadChoice);
  const [made, setMade] = useState<AssetFiles | null>(null);
  const [message, setMessage] = useState('');
  const [working, setWorking] = useState(false);
  const preview = useRef<HTMLCanvasElement>(null);
  const asset = pictures.find((a) => a.id === id) ?? null;
  const setChoice = (patch: Partial<AssetExportChoice>) =>
    setChoiceState((c) => {
      const next = { ...c, ...patch };
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(next));
      } catch {
        // Remembering is a convenience.
      }
      return next;
    });
  const setLayout = (patch: Partial<SheetOptions>) => setChoice({ layout: { ...choice.layout, ...patch } });

  const source = () => {
    const c = asset ? store.artImage(asset.id) : null;
    if (!asset || !c) return null;
    const img = fromCanvas(c);
    return {
      name: asset.name,
      kind: asset.kind,
      image: { width: img.width, height: img.height, data: new Uint8Array(img.data.buffer) },
      sheet: asset.sheet ?? null,
    };
  };
  // Work out the files (and the sheet for the preview) a moment after each change.
  useEffect(() => {
    setMessage('');
    const t = setTimeout(() => {
      const src = source();
      if (!src) return setMade(null);
      void assetFiles(src, choice, { appVersion: APP_VERSION, png: async () => new Uint8Array(), preview: true }).then(setMade, (e) =>
        setMade({ files: [], sheet: null, notes: [], errors: [String((e as Error).message ?? e)] }),
      );
    }, 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, choice, project]);
  useEffect(() => {
    const c = preview.current;
    const s = made?.sheet;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.clearRect(0, 0, c.width, c.height);
    if (!s || !s.width || !s.height) return;
    const k = Math.min(c.width / s.width, c.height / s.height, 8);
    g.imageSmoothingEnabled = false;
    g.drawImage(toCanvas({ width: s.width, height: s.height, data: new Uint8ClampedArray(s.data) }), 0, 0, s.width * k, s.height * k);
  }, [made]);

  const go = async () => {
    const src = source();
    if (!src) return;
    setWorking(true);
    try {
      const r = await assetFiles(src, choice, { appVersion: APP_VERSION, png });
      if (r.errors.length) return setMessage(r.errors.join(' '));
      if (r.files.length === 1) {
        const f = r.files[0];
        downloadBlob(new Blob([f.data as BlobPart]), f.name);
        setMessage(`Saved "${f.name}" (${formatBytes(f.data.length)}) to your downloads.`);
      } else {
        const name = `${filePart(src.name)} (pictures).zip`;
        const blob = await createZipBlob(r.files.map((f) => ({ name: f.name, data: f.data, compress: !f.name.endsWith('.png') && !f.name.endsWith('.gif') })));
        downloadBlob(blob, name);
        setMessage(`Saved "${name}" (${r.files.length} files, ${formatBytes(blob.size)}) to your downloads.`);
      }
      store.log('success', `Exported the pictures of "${src.name}".`, true);
    } catch (e) {
      setMessage(`The pictures were not made: ${(e as Error).message}`);
    } finally {
      setWorking(false);
    }
  };

  const L = choice.layout;
  const sheetMade = made?.sheet;
  return (
    <Modal
      title="Export pictures and animations"
      wide
      testId="asset-export-dialog"
      onClose={() => store.closeDialog()}
      footer={
        <>
          <button className="btn" data-testid="asset-export-back" onClick={() => store.openDialog({ kind: 'export' })}>
            <ArrowLeft size={14} /> Export the game
          </button>
          <button className="btn btn-primary" data-testid="asset-export-go" disabled={!asset || working || !!made?.errors.length} onClick={() => void go()}>
            <Download size={14} /> {working ? 'Making…' : 'Download'}
          </button>
        </>
      }
    >
      <div className="story-form">
        {!pictures.length && <p className="panel-note">This project has no pictures of its own yet: make or import one in the Library or the Asset Studio.</p>}
        {pictures.length > 0 && (
          <>
            <Field label="Picture" stacked>
              <select className="select" value={id} data-testid="asset-export-asset" onChange={(e) => setId(e.target.value)}>
                {pictures.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.kind}
                    {a.sheet ? `, ${a.sheet.animations.length} animation${a.sheet.animations.length === 1 ? '' : 's'}` : ''})
                  </option>
                ))}
              </select>
            </Field>
            <h3 className="sub-head">Files</h3>
            <Toggle checked={choice.sheet} testId="asset-export-sheet" label="Sprite sheet (PNG)" onChange={(v) => setChoice({ sheet: v })} />
            <Toggle
              checked={choice.sfmJson}
              testId="asset-export-sfmjson"
              label="Its description: SFM JSON (frames, pivots, animations, timings)"
              onChange={(v) => setChoice({ sfmJson: v })}
            />
            <Field
              label="Aseprite-style JSON"
              hint="The layout Aseprite writes with an exported sheet, for engines and tools that read it (not an .aseprite file)"
            >
              <Segmented<AssetExportChoice['aseprite']>
                value={choice.aseprite}
                testId="asset-export-aseprite"
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'hash', label: 'Hash' },
                  { value: 'array', label: 'Array' },
                ]}
                onChange={(v) => setChoice({ aseprite: v })}
              />
            </Field>
            <Toggle checked={choice.frames} testId="asset-export-frames" label="Each frame as its own PNG" onChange={(v) => setChoice({ frames: v })} />
            <Toggle checked={choice.gif} testId="asset-export-gif" label="A GIF for each animation" onChange={(v) => setChoice({ gif: v })} />
            <Toggle checked={choice.bmp} testId="asset-export-bmp" label="BMP copies" onChange={(v) => setChoice({ bmp: v })} />
            <h3 className="sub-head">Sheet layout</h3>
            <Field label="Frames">
              <Segmented<NonNullable<SheetOptions['layout']>>
                value={L.layout}
                testId="asset-export-layout"
                options={[
                  { value: 'horizontal', label: 'In a row' },
                  { value: 'vertical', label: 'In a column' },
                  { value: 'grid', label: 'Grid' },
                  { value: 'packed', label: 'Packed', tip: 'As small as it goes; the JSON says where each frame is' },
                ]}
                onChange={(v) => setLayout({ layout: v })}
              />
            </Field>
            {L.layout === 'grid' && (
              <Field label="Columns" hint={L.columns === undefined ? 'Until you change it: about square' : undefined}>
                <Stepper value={L.columns ?? Math.max(1, Math.ceil(Math.sqrt(made?.sheet?.frames.length ?? 1)))} min={1} max={64} testId="asset-export-columns" onChange={(v) => setLayout({ columns: v })} />
              </Field>
            )}
            <Field label="Order">
              <Segmented<'animations' | 'frames'>
                value={L.order ?? 'animations'}
                testId="asset-export-order"
                options={[
                  { value: 'animations', label: 'Animation by animation' },
                  { value: 'frames', label: 'As in the picture' },
                ]}
                onChange={(v) => setLayout({ order: v })}
              />
            </Field>
            <Field label="Bigger (pixels stay sharp)">
              <Stepper value={L.scale ?? 1} min={1} max={8} suffix="×" testId="asset-export-scale" onChange={(v) => setLayout({ scale: v })} />
            </Field>
            <Field label="Space around each frame">
              <Stepper value={L.padding ?? 0} min={0} max={16} suffix="px" testId="asset-export-padding" onChange={(v) => setLayout({ padding: v })} />
            </Field>
            <Field label="Space between frames">
              <Stepper value={L.spacing ?? 0} min={0} max={16} suffix="px" testId="asset-export-spacing" onChange={(v) => setLayout({ spacing: v })} />
            </Field>
            <Field label="Border">
              <Stepper value={L.margin ?? 0} min={0} max={16} suffix="px" testId="asset-export-margin" onChange={(v) => setLayout({ margin: v })} />
            </Field>
            <Toggle
              checked={!!L.trim}
              testId="asset-export-trim"
              label="Trim the empty edges of each frame (the JSON keeps where they were)"
              onChange={(v) => setLayout({ trim: v })}
            />
            <Toggle
              checked={!!L.powerOfTwo}
              testId="asset-export-pot"
              label="Sheet sides a power of two (64, 128, 256…)"
              onChange={(v) => setLayout({ powerOfTwo: v })}
            />
            <h3 className="sub-head">Preview</h3>
            <canvas ref={preview} width={480} height={240} className="asset-export-preview" data-testid="asset-export-preview" />
            {sheetMade && sheetMade.width > 0 && (
              <p className="muted" data-testid="asset-export-size">
                Sheet {sheetMade.width} × {sheetMade.height} pixels, {sheetMade.frames.length} frame{sheetMade.frames.length === 1 ? '' : 's'},{' '}
                {sheetMade.animations.length} animation{sheetMade.animations.length === 1 ? '' : 's'}. {made!.files.length} file
                {made!.files.length === 1 ? '' : 's'}
                {made!.files.length > 1 ? ' in one zip' : ''}.
              </p>
            )}
            {made?.errors.map((e, i) => (
              <p key={`e${i}`} className="panel-note warn" data-testid="asset-export-error">
                {e}
              </p>
            ))}
            {made?.notes.map((n, i) => (
              <p key={`n${i}`} className="panel-note" data-testid="asset-export-note">
                {n}
              </p>
            ))}
            {message && (
              <p className="panel-note" data-testid="asset-export-message">
                {message}
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
