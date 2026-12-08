/**
 * The Animation studio: draw objects, enemies and weapons frame by frame,
 * with layers, onion skin and a live preview, and save them as sprite sheets
 * the game animates. The picture lives in studio/session.ts, so scripts
 * (window.studio) and this window work on the same one.
 */
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  BoxSelect,
  Brush,
  Circle,
  ClipboardPaste,
  Copy,
  CopyPlus,
  Download,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  FolderOpen,
  Grid3x3,
  ImageUp,
  Layers,
  Merge,
  Minus,
  PaintBucket,
  Pause,
  Pipette,
  Play,
  Plus,
  Redo2,
  Save,
  Slash,
  Square,
  SquareSplitHorizontal,
  Trash,
  Trash2,
  Undo2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { VIEW_BASE } from '../../assets/builtin';
import { LOOKS, type LookId } from '../../project/media';
import { frameCanvas, imageIntoFrame, pixelsToCanvas, sheetCanvas } from '../../studio/browser';
import * as D from '../../studio/doc';
import { ellipsePoints, linePoints, rectPoints, unpackColor, type Point } from '../../studio/draw';
import { downloadBytes, editInStudio, fileBase, framesZip, openStudio, readChosen, sheetFiles, studioFileText } from '../../studio/files';
import { PALETTES } from '../../studio/palettes';
import { sheetCheck } from '../../studio/sheet';
import { studio } from '../../studio/session';
import { decodeImage, downloadCanvas, pictureTooBig, tooBigMessage } from '../art';
import { store, useEditor } from '../store';
import { Modal, isTopModal } from './Dialogs';
import { Segmented } from './controls';

type Tool = 'pencil' | 'eraser' | 'fill' | 'line' | 'rect' | 'ellipse' | 'select' | 'picker';

const TOOLS: { id: Tool; name: string; key: string; icon: typeof Brush }[] = [
  { id: 'pencil', name: 'Pencil', key: 'B', icon: Brush },
  { id: 'eraser', name: 'Eraser', key: 'E', icon: Eraser },
  { id: 'fill', name: 'Fill', key: 'G', icon: PaintBucket },
  { id: 'line', name: 'Line', key: 'L', icon: Slash },
  { id: 'rect', name: 'Rectangle', key: 'R', icon: Square },
  { id: 'ellipse', name: 'Ellipse', key: 'O', icon: Circle },
  { id: 'select', name: 'Select and move', key: 'V', icon: BoxSelect },
  { id: 'picker', name: 'Pick a colour', key: 'I', icon: Pipette },
];

const KINDS: { id: D.StudioKind; name: string; hint: string; w: number; h: number }[] = [
  { id: 'sprite', name: 'Object or decoration', hint: 'One animation, "idle": a flickering torch, a spinning pickup, a dripping pipe.', w: 64, h: 64 },
  { id: 'enemy', name: 'Enemy', hint: 'Idle, walk, attack, pain and death. Draw it standing on the bottom edge (the floor).', w: 64, h: 64 },
  { id: 'weapon', name: 'Weapon in hand', hint: 'Idle, fire and reload. The bottom edge is the bottom of the screen.', w: 128, h: 96 },
];

const VIEW_NAMES: Record<D.StudioView, string> = { front: 'front', 'front-side': 'front-side', side: 'side', 'back-side': 'back-side', back: 'back' };

/** "walk-side" as "walk · side". */
const animLabel = (name: string) => {
  const m = /^(.+?)-(front-side|side|back-side|back)$/.exec(name);
  return m ? `${m[1]} · ${VIEW_NAMES[m[2] as D.StudioView]}` : name;
};

/** The drawing's biggest size on screen: smaller on short screens, so the timeline stays in view. */
function useViewMax(): number {
  const pick = () => Math.max(200, Math.min(480, window.innerHeight - 470));
  const [n, setN] = useState(pick);
  useEffect(() => {
    const on = () => setN(pick());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return n;
}
const ZOOMS = [0.5, 0.75, 1, 1.5, 2, 3];

/** Frames copied with Copy frame, for Paste frame. */
let frameClip: { w: number; h: number; cels: (Uint32Array | null)[] } | null = null;

function useSession() {
  useSyncExternalStore(studio.subscribe, studio.getVersion);
  return studio;
}

function pickFiles(accept: string, multiple: boolean, then: (files: File[]) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
  input.onchange = () => then([...(input.files ?? [])]);
  input.click();
}

const fail = (e: unknown) => store.log('error', e instanceof Error ? e.message : String(e), true);

// ---------------------------------------------------------------- the start page

function StartPage() {
  const assets = useEditor((s) => s.project?.assets);
  const sprites = useMemo(() => (assets ?? []).filter((a) => a.kind === 'sprite'), [assets]);
  const [kind, setKind] = useState<D.StudioKind>('enemy');
  const [w, setW] = useState(64);
  const [h, setH] = useState(64);
  const [views, setViews] = useState<'one' | 'three' | 'eight'>('one');
  const pickKind = (k: D.StudioKind) => {
    setKind(k);
    const def = KINDS.find((x) => x.id === k)!;
    setW(def.w);
    setH(def.h);
  };
  const begin = () =>
    openStudio(
      D.newDoc({ kind, w, h, views: kind === 'enemy' ? views : 'one', name: kind === 'enemy' ? 'My enemy' : kind === 'weapon' ? 'My weapon' : 'My animation' }),
    );
  const square = (D.STUDIO_SIZES as readonly number[]).includes(w) && w === h ? w : null;
  const num = (v: string) => Math.max(D.STUDIO_LIMITS.minSize, Math.min(D.STUDIO_LIMITS.maxSize, Math.round(Number(v) || 0)));
  return (
    <div className="st-start" data-testid="st-start">
      <p className="st-lead">Draw something that moves. Pick what it is: the studio lays out the animations the game uses for it.</p>
      <div className="st-kinds" role="radiogroup" aria-label="What are you drawing?">
        {KINDS.map((k) => (
          <button
            key={k.id}
            role="radio"
            aria-checked={kind === k.id}
            className={`st-kind${kind === k.id ? ' on' : ''}`}
            data-testid={`st-kind-${k.id}`}
            onClick={() => pickKind(k.id)}
          >
            <strong>{k.name}</strong>
            <span>{k.hint}</span>
            <em>{D.SETS[k.id].map((s) => s.name).join(' · ')}</em>
          </button>
        ))}
      </div>
      <div className="st-start-row">
        <div className="pa-field">
          <span>Size in pixels</span>
          <Segmented
            value={square}
            testId="st-size"
            options={D.STUDIO_SIZES.map((n) => ({ value: n, label: `${n}` }))}
            onChange={(n) => {
              setW(n);
              setH(n);
            }}
          />
          <div className="st-wh">
            <input
              className="text-input"
              type="number"
              aria-label="Width"
              data-testid="st-w"
              value={w}
              min={4}
              max={512}
              onChange={(e) => setW(num(e.target.value))}
            />
            <span>×</span>
            <input
              className="text-input"
              type="number"
              aria-label="Height"
              data-testid="st-h"
              value={h}
              min={4}
              max={512}
              onChange={(e) => setH(num(e.target.value))}
            />
          </div>
        </div>
        {kind === 'enemy' && (
          <div className="pa-field">
            <span>Seen from</span>
            <Segmented
              value={views}
              testId="st-views"
              options={[
                { value: 'one', label: 'The front', tip: 'One drawing for every side: simplest.' },
                { value: 'three', label: 'Front, side, back', tip: 'The game mirrors the side for the other side.' },
                { value: 'eight', label: '8 directions', tip: 'Front, front-side, side, back-side and back; the other three are mirrored.' },
              ]}
              onChange={setViews}
            />
          </div>
        )}
      </div>
      <div className="btn-row">
        <button className="btn btn-primary" data-testid="st-begin" onClick={begin} data-autofocus>
          <Brush size={14} /> Start drawing
        </button>
        <button
          className="btn"
          data-testid="st-open"
          data-tip="A studio file (.sfmsprite), or a sprite sheet PNG with its .json description"
          onClick={() => pickFiles('.sfmsprite,.json,image/png,image/webp,image/gif', true, (f) => void readChosen(f).then((d) => openStudio(d), fail))}
        >
          <FolderOpen size={14} /> Open a file…
        </button>
      </div>
      {sprites.length > 0 && (
        <>
          <h3 className="sub-head">Or animate one of your sprites</h3>
          <ul className="st-mine">
            {sprites.map((a) => (
              <li key={a.id}>
                <button className="btn btn-small" data-testid={`st-edit-${a.id}`} onClick={() => void editInStudio(a.id).catch(fail)}>
                  {a.name}
                  <span className="muted small">{a.sheet ? ` · ${new Set(a.sheet.animations.flatMap((x) => x.frames)).size} frames` : ' · 1 frame'}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- a frame in the timeline

function FrameThumb({ doc, frame, stamp, size }: { doc: D.StudioDoc; frame: number; stamp: number; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, c.width, c.height);
    if (frame >= doc.frameCount) return;
    const k = Math.min(c.width / doc.w, c.height / doc.h);
    const src = frameCanvas(doc, frame);
    g.drawImage(src, (c.width - doc.w * k) / 2, c.height - doc.h * k, doc.w * k, doc.h * k);
  }, [doc, frame, stamp]);
  return <canvas ref={ref} width={size} height={size} />;
}

// ---------------------------------------------------------------- the studio

/** What waits on the "not saved" question: closing the studio, or opening another drawing (`open`: its name) in its place. */
type Ask = { open?: string; go: () => void };

export function StudioDialog() {
  const s = useSession();
  const d = s.doc;
  const [asking, setAsking] = useState<Ask | null>(null);
  // This window's own entry: closing it (after "Save and close" has waited for the save) never closes
  // another window opened meanwhile, and does nothing once this one is gone.
  const me = useEditor((st) => (st.dialog?.kind === 'studio' ? st.dialog : st.dialogBehind?.kind === 'studio' ? st.dialogBehind : null));
  const reallyClose = () => {
    const st = store.getState();
    if (me && st.dialog !== me && st.dialogBehind !== me) return;
    studio.close();
    if (me) store.closeDialogIf(me);
    else store.closeDialog();
  };
  // Esc, a click outside and Close never close with unsaved work: they ask, and while the question shows they
  // leave it showing. Only "Close without saving" throws the drawing away. The session is read live.
  const close = () => {
    if (studio.doc && studio.dirty) return setAsking((a) => a ?? { go: reallyClose });
    reallyClose();
  };
  return (
    <Modal
      title={d ? `Animation studio · ${d.name}` : 'Animation studio'}
      onClose={close}
      wide
      testId="studio"
      footer={d ? <Footer asking={asking} setAsking={setAsking} close={close} /> : undefined}
    >
      {d ? <Workbench /> : <StartPage />}
    </Modal>
  );
}

function Footer({ asking, setAsking, close }: { asking: Ask | null; setAsking: (v: Ask | null) => void; close: () => void }) {
  const s = useSession();
  const d = s.doc!;
  const [busy, setBusy] = useState(false);
  const asset = useEditor((st) => (s.assetId ? st.project?.assets.find((a) => a.id === s.assetId) : undefined));
  const looks = useEditor((st) => st.project?.settings.looks);
  const group = d.kind === 'enemy' ? 'Enemies' : d.kind === 'weapon' ? 'Weapons in hand' : 'Objects';
  const usedFor = (s.assetId && looks ? (Object.entries(looks).find(([, v]) => v === s.assetId)?.[0] as LookId | undefined) : undefined) ?? '';
  const [useFor, setUseFor] = useState<LookId | ''>(usedFor);
  const problems = sheetCheck(d);

  const save = async () => {
    setBusy(true);
    const drawing = studio.opened;
    try {
      const id = await store.saveStudio({ id: s.assetId, doc: d });
      if (!id) return;
      // Another drawing opened while it saved: that one is not the sprite just saved (SAV-37's sibling).
      if (studio.opened === drawing) studio.saved(id);
      if (useFor && looks?.[useFor] !== id) store.setLook(useFor, id);
      // Saved from the question: now close, or open the other drawing.
      if (asking) {
        setAsking(null);
        asking.go();
      }
    } finally {
      setBusy(false);
    }
  };
  const base = fileBase(d.name);
  /** Do `o.go` now, or, with unsaved changes, ask first (Save / Don't save / Keep drawing). */
  const ask = (o: Ask) => (studio.doc && studio.dirty ? setAsking(o) : o.go());

  if (asking)
    return (
      <div className="st-closing" data-testid="st-closing">
        <span>
          {asking.open
            ? `Open "${asking.open}" in place of this drawing? Its changes are not saved to the project.`
            : 'Your drawing has changes that are not saved to the project.'}
        </span>
        <span className="grow" />
        <button className="btn" onClick={() => setAsking(null)} data-testid="st-keep">
          Keep drawing
        </button>
        <button
          className="btn btn-danger"
          data-testid="st-discard"
          onClick={() => {
            setAsking(null);
            asking.go();
          }}
        >
          {asking.open ? 'Open without saving' : 'Close without saving'}
        </button>
        <button className="btn btn-primary" data-testid="st-save-close" disabled={busy || problems.length > 0} onClick={() => void save()}>
          {asking.open ? 'Save, then open' : 'Save and close'}
        </button>
      </div>
    );
  return (
    <div className="st-foot">
      <div className="st-downloads">
        <button
          className="btn btn-small"
          data-testid="st-dl-sheet"
          data-tip="The sprite sheet PNG and its .json description (frame size and animations), ready for any project"
          onClick={() =>
            void sheetFiles(d).then((f) => {
              downloadBytes(f.png, `${base}.png`, 'image/png');
              downloadBytes(f.json, `${base}.json`, 'application/json');
            }, fail)
          }
        >
          <Download size={13} /> Sheet + data
        </button>
        <button
          className="btn btn-small"
          data-testid="st-dl-big"
          data-tip="The sheet 8 times bigger, with sharp pixels"
          onClick={() => downloadCanvas(sheetCanvas(d).canvas, base, 8)}
        >
          <Download size={13} /> Sheet ×8
        </button>
        <button
          className="btn btn-small"
          data-testid="st-dl-frames"
          data-tip="Every frame as its own PNG, in a zip"
          onClick={() => void framesZip(d).then((z) => downloadBytes(z, `${base}-frames.zip`, 'application/zip'), fail)}
        >
          <Download size={13} /> Frames
        </button>
        <button
          className="btn btn-small"
          data-testid="st-dl-studio"
          data-tip="A studio file that keeps the layers, to open again here or in another project"
          onClick={() => downloadBytes(studioFileText(d), `${base}.sfmsprite`, 'application/json')}
        >
          <Save size={13} /> Studio file
        </button>
        <button
          className="btn btn-small"
          data-testid="st-open-file"
          data-tip="Open a studio file, or a sheet PNG with its .json, in place of this drawing"
          onClick={() =>
            pickFiles(
              '.sfmsprite,.json,image/png,image/webp,image/gif',
              true,
              (f) =>
                // Never in place of unsaved changes without asking.
                void readChosen(f).then((doc) => ask({ open: doc.name, go: () => openStudio(doc) }), fail),
            )
          }
        >
          <FolderOpen size={13} /> Open…
        </button>
      </div>
      <span className="grow" />
      <label className="st-usefor">
        <span>Use it for</span>
        <select className="text-input" data-testid="st-use-for" value={useFor} onChange={(e) => setUseFor(e.target.value as LookId | '')}>
          <option value="">Nothing yet</option>
          {LOOKS.filter((l) => l.group === group).map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <button className="btn" onClick={close}>
        Close
      </button>
      <button
        className="btn btn-primary"
        data-testid="st-save"
        disabled={busy || problems.length > 0}
        data-tip={problems[0] ?? (asset ? `Save the changes to "${asset.name}"` : 'Add it to your sprites, inside the project')}
        onClick={() => void save()}
      >
        <Save size={14} /> {s.dirty || !s.assetId ? (s.assetId ? 'Save changes' : 'Save to my sprites') : 'Saved'}
      </button>
    </div>
  );
}

function Workbench() {
  const s = useSession();
  const d = s.doc!;
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState('#d8402f');
  const [recent, setRecent] = useState<string[]>([]);
  const [paletteId, setPaletteId] = useState('maker');
  const [brush, setBrush] = useState(1);
  const [filled, setFilled] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [grid, setGrid] = useState(true);
  const [onion, setOnion] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [playing, setPlaying] = useState(true);
  const [sel, setSel] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const [newAnim, setNewAnim] = useState<string | null>(null);
  const [size, setSize] = useState({ w: d.w, h: d.h });
  const [, setTick] = useState(0);
  const redraw = () => setTick((t) => t + 1);

  const view = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ x: number; y: number; sx: number; sy: number; erase: boolean; mode: 'paint' | 'shape' | 'select' | 'move' } | null>(null);
  const ghost = useRef<{ pts: Point[]; erase: boolean } | null>(null);
  const moveBy = useRef<{ dx: number; dy: number } | null>(null);
  const thumbStamp = useRef(0);
  if (!drag.current) thumbStamp.current = s.version;

  useEffect(() => setSize({ w: d.w, h: d.h }), [d.w, d.h]);
  useEffect(() => setSel(null), [s.frame, s.layer, d]);

  const viewMax = useViewMax();
  const fit = Math.min(viewMax / d.w, viewMax / d.h);
  const scale = (fit >= 1 ? Math.floor(fit) : fit) * zoom;
  const cssW = Math.round(d.w * scale);
  const cssH = Math.round(d.h * scale);
  const shown = s.shown();
  const anim = s.anim ? d.animations.find((a) => a.name === s.anim) : undefined;
  const pos = shown.indexOf(s.frame);
  const fps = anim?.fps ?? 8;

  const choose = (c: string) => {
    setColor(c);
    setRecent((r) => [c, ...r.filter((x) => x !== c)].slice(0, 8));
    if (tool === 'eraser' || tool === 'picker') setTool('pencil');
  };

  // ------------------------------------------------------------ painting
  const expand = (pts: Point[]): Point[] => {
    const out: Point[] = [];
    const o = Math.floor((brush - 1) / 2);
    for (const [x, y] of pts)
      for (let dy = 0; dy < brush; dy++)
        for (let dx = 0; dx < brush; dx++) {
          const px = x + dx - o;
          const py = y + dy - o;
          out.push([px, py]);
          if (mirror) out.push([d.w - 1 - px, py]);
        }
    return out;
  };
  const shape = (x0: number, y0: number, x1: number, y1: number): Point[] =>
    tool === 'line'
      ? expand(linePoints(x0, y0, x1, y1))
      : tool === 'rect'
        ? expand(rectPoints(x0, y0, x1, y1, filled))
        : expand(ellipsePoints(x0, y0, x1, y1, filled));

  const cellOf = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    return { x: Math.floor(((e.clientX - r.left) / r.width) * d.w), y: Math.floor(((e.clientY - r.top) / r.height) * d.h) };
  };
  const inSel = (x: number, y: number) => !!sel && x >= sel.x && y >= sel.y && x < sel.x + sel.w && y < sel.y + sel.h;
  const layerHidden = !d.layers[s.layer].visible;

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const { x, y } = cellOf(e);
    const erase = tool === 'eraser' || e.button === 2;
    if (tool === 'picker') {
      const p = D.flatten(d, s.frame)[y * d.w + x] ?? 0;
      const c = unpackColor(p);
      if (c) choose(c);
      else setTool('eraser');
      return;
    }
    if (tool === 'select') {
      if (sel && inSel(x, y)) {
        drag.current = { x, y, sx: x, sy: y, erase: false, mode: 'move' };
        moveBy.current = { dx: 0, dy: 0 };
      } else {
        drag.current = { x, y, sx: x, sy: y, erase: false, mode: 'select' };
        setSel({ x, y, w: 1, h: 1 });
      }
      return;
    }
    if (layerHidden) {
      store.log('info', `"${d.layers[s.layer].name}" is hidden: show it (the eye) to draw on it.`, true);
      return;
    }
    if (tool === 'fill') {
      studio.change((doc) => {
        D.fillAt(doc, s.layer, s.frame, x, y, erase ? '' : color);
        if (mirror && d.w - 1 - x !== x) D.fillAt(doc, s.layer, s.frame, d.w - 1 - x, y, erase ? '' : color);
      });
      return;
    }
    if (tool === 'line' || tool === 'rect' || tool === 'ellipse') {
      drag.current = { x, y, sx: x, sy: y, erase, mode: 'shape' };
      ghost.current = { pts: shape(x, y, x, y), erase };
      redraw();
      return;
    }
    studio.snapshot();
    D.paint(d, s.layer, s.frame, expand([[x, y]]), erase ? '' : color);
    drag.current = { x, y, sx: x, sy: y, erase, mode: 'paint' };
    studio.touch();
  };

  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const { x, y } = cellOf(e);
    if (!hover || hover.x !== x || hover.y !== y) setHover({ x, y });
    const g = drag.current;
    if (!g || (x === g.x && y === g.y)) return;
    if (g.mode === 'paint') {
      D.paint(d, s.layer, s.frame, expand(linePoints(g.x, g.y, x, y)), g.erase ? '' : color);
      studio.touch();
    } else if (g.mode === 'shape') {
      ghost.current = { pts: shape(g.sx, g.sy, x, y), erase: g.erase };
      redraw();
    } else if (g.mode === 'select') {
      const x0 = Math.max(0, Math.min(g.sx, x));
      const y0 = Math.max(0, Math.min(g.sy, y));
      const x1 = Math.min(d.w - 1, Math.max(g.sx, x));
      const y1 = Math.min(d.h - 1, Math.max(g.sy, y));
      setSel({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 });
    } else if (g.mode === 'move') {
      moveBy.current = { dx: x - g.sx, dy: y - g.sy };
      redraw();
    }
    g.x = x;
    g.y = y;
  };

  const onUp = () => {
    const g = drag.current;
    drag.current = null;
    if (g?.mode === 'shape' && ghost.current) {
      const { pts, erase } = ghost.current;
      ghost.current = null;
      studio.change((doc) => D.paint(doc, s.layer, s.frame, pts, erase ? '' : color));
    } else if (g?.mode === 'move' && moveBy.current && sel) {
      const { dx, dy } = moveBy.current;
      moveBy.current = null;
      if (dx || dy) {
        studio.change((doc) => D.movePixels(doc, s.layer, s.frame, dx, dy, sel));
        setSel({ ...sel, x: sel.x + dx, y: sel.y + dy });
      }
    } else if (g?.mode === 'select' && sel && sel.w === 1 && sel.h === 1 && g.sx === g.x && g.sy === g.y) setSel(null);
    else if (g?.mode === 'paint') studio.touch();
    redraw();
  };

  // ------------------------------------------------------------ frames and animations
  const goFrame = (n: number) => studio.select({ frame: n });
  const step = (by: number) => {
    if (!shown.length) return;
    goFrame(shown[(Math.max(0, pos) + by + shown.length) % shown.length]);
  };
  const addFrame = (copy: boolean) =>
    studio.change((doc) => {
      const at = D.addFrame(doc, s.frame, copy ? s.frame : undefined);
      const a = s.anim ? doc.animations.find((x) => x.name === s.anim) : undefined;
      if (a) {
        const i = a.frames.indexOf(s.frame);
        a.frames.splice(i < 0 ? a.frames.length : i + 1, 0, at);
      }
      studio.frame = at;
    });
  const deleteFrame = () => {
    if (d.frameCount <= 1) return store.log('info', 'A drawing needs at least one frame.', true);
    const next = shown[pos + 1] ?? shown[pos - 1];
    studio.change((doc) => {
      D.deleteFrame(doc, s.frame);
      if (next !== undefined) studio.frame = next > s.frame ? next - 1 : next;
    });
  };
  const moveFrame = (by: number) => {
    const to = pos + by;
    if (pos < 0 || to < 0 || to >= shown.length) return;
    studio.change((doc) => {
      if (anim) {
        const a = doc.animations.find((x) => x.name === anim.name)!;
        [a.frames[pos], a.frames[to]] = [a.frames[to], a.frames[pos]];
      } else {
        D.moveFrame(doc, s.frame, to);
        studio.frame = to;
      }
    });
  };
  const copyFrame = () => {
    frameClip = { w: d.w, h: d.h, cels: d.layers.map((l) => (l.cels[s.frame] ? l.cels[s.frame]!.slice() : null)) };
    redraw();
  };
  const pasteFrame = () => {
    const clip = frameClip;
    if (!clip) return;
    if (clip.w !== d.w || clip.h !== d.h) return store.log('info', `The copied frame is ${clip.w} × ${clip.h}; this drawing is ${d.w} × ${d.h}.`, true);
    studio.change((doc) => doc.layers.forEach((l, i) => i < clip.cels.length && (l.cels[s.frame] = clip.cels[i] ? clip.cels[i]!.slice() : null)));
  };
  const addAnimation = (name: string) => {
    const n = name.trim().toLowerCase().replace(/\s+/g, '-');
    if (!n) return;
    try {
      studio.change((doc) => {
        const existing = doc.animations.find((a) => a.name === n);
        if (existing) {
          studio.anim = n;
          return;
        }
        const f = D.addFrame(doc);
        D.setAnimation(doc, n, [f], { fps: 8, loop: !/^(attack|pain|death|fire|reload)/.test(n) });
        studio.anim = n;
        studio.frame = f;
      });
      setNewAnim(null);
    } catch (e) {
      fail(e);
    }
  };
  const animSuggestions = useMemo(() => {
    const out = new Set<string>();
    for (const set of D.SETS[d.kind]) {
      out.add(set.name);
      if (set.views) for (const v of D.VIEWS) out.add(D.animationName(set.name, v));
    }
    for (const n of ['idle', 'walk', 'attack', 'pain', 'death', 'fire', 'reload']) out.add(n);
    return [...out].filter((n) => !d.animations.some((a) => a.name === n));
  }, [d]);

  // ------------------------------------------------------------ layers
  const L = d.layers[s.layer];
  const layerOp = (fn: (doc: D.StudioDoc) => void) => {
    try {
      studio.change(fn);
    } catch (e) {
      fail(e);
    }
  };

  // ------------------------------------------------------------ keys
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      // A question shown over the studio gets the keys.
      if (!isTopModal('studio')) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      if (ctrl && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) studio.redo();
        else studio.undo();
        return;
      }
      if (ctrl && k === 'y') {
        e.preventDefault();
        studio.redo();
        return;
      }
      if (ctrl && k === 'c') return copyFrame();
      if (ctrl && k === 'v') return pasteFrame();
      if (ctrl) return;
      if (k === ',') return step(-1);
      if (k === '.') return step(1);
      if (k === ' ') {
        e.preventDefault();
        setPlaying((p) => !p);
        return;
      }
      if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        const dx = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
        const dy = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
        studio.change((doc) => D.movePixels(doc, studio.layer, studio.frame, dx, dy, sel ?? undefined));
        if (sel) setSel({ ...sel, x: sel.x + dx, y: sel.y + dy });
        return;
      }
      if (k === 'delete' || k === 'backspace') {
        if (sel) studio.change((doc) => D.paint(doc, studio.layer, studio.frame, rectPoints(sel.x, sel.y, sel.x + sel.w - 1, sel.y + sel.h - 1, true), ''));
        return;
      }
      const found = TOOLS.find((x) => x.key.toLowerCase() === k);
      if (found) setTool(found.id);
      if (k === 'm') setMirror((m) => !m);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // ------------------------------------------------------------ the drawing on screen
  const checker = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 2;
    c.height = 2;
    const g = c.getContext('2d')!;
    g.fillStyle = '#2a2c31';
    g.fillRect(0, 0, 2, 2);
    g.fillStyle = '#33363c';
    g.fillRect(0, 0, 1, 1);
    g.fillRect(1, 1, 1, 1);
    return c;
  }, []);

  useEffect(() => {
    const c = view.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = Math.round(cssW * dpr);
    c.height = Math.round(cssH * dpr);
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    const k = c.width / d.w;
    // A checkerboard shows see-through pixels (two pixels of the drawing per square).
    g.save();
    g.scale(k * 2, k * 2);
    g.fillStyle = g.createPattern(checker, 'repeat')!;
    g.fillRect(0, 0, d.w / 2, d.h / 2);
    g.restore();
    // Onion skin: the frames before and after this one, faint.
    if (onion && pos >= 0 && shown.length > 1) {
      const prev = shown[(pos - 1 + shown.length) % shown.length];
      const next = shown[(pos + 1) % shown.length];
      if (prev !== s.frame) {
        g.globalAlpha = 0.28;
        g.drawImage(frameCanvas(d, prev), 0, 0, c.width, c.height);
      }
      if (next !== s.frame && next !== prev) {
        g.globalAlpha = 0.14;
        g.drawImage(frameCanvas(d, next), 0, 0, c.width, c.height);
      }
      g.globalAlpha = 1;
    }
    let px = D.flatten(d, s.frame);
    if (moveBy.current && sel) {
      // While moving a selection, show it where it will land.
      const tmp = D.cloneDoc(d);
      D.movePixels(tmp, s.layer, s.frame, moveBy.current.dx, moveBy.current.dy, sel);
      px = D.flatten(tmp, s.frame);
    }
    g.drawImage(pixelsToCanvas(d.w, d.h, px), 0, 0, c.width, c.height);
    if (ghost.current) {
      g.fillStyle = ghost.current.erase ? 'rgba(0,0,0,0.6)' : color;
      for (const [x, y] of ghost.current.pts) g.fillRect(x * k, y * k, k, k);
    }
    if (grid && k >= 6 * dpr) {
      g.strokeStyle = 'rgba(255,255,255,0.08)';
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 1; i < d.w; i++) {
        const p = Math.round(i * k) + 0.5;
        g.moveTo(p, 0);
        g.lineTo(p, c.height);
      }
      for (let i = 1; i < d.h; i++) {
        const p = Math.round(i * k) + 0.5;
        g.moveTo(0, p);
        g.lineTo(c.width, p);
      }
      g.stroke();
    }
    if (mirror) {
      g.strokeStyle = 'rgba(95,211,255,0.7)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(c.width / 2, 0);
      g.lineTo(c.width / 2, c.height);
      g.stroke();
    }
    if (d.kind === 'weapon') {
      // The middle of the screen, where shots go.
      g.strokeStyle = 'rgba(242,163,58,0.35)';
      g.setLineDash([4 * dpr, 4 * dpr]);
      g.beginPath();
      g.moveTo(c.width / 2, 0);
      g.lineTo(c.width / 2, c.height);
      g.stroke();
      g.setLineDash([]);
    }
    if (sel) {
      const o = moveBy.current ?? { dx: 0, dy: 0 };
      g.strokeStyle = '#ffc067';
      g.lineWidth = Math.max(1, dpr);
      g.setLineDash([5 * dpr, 4 * dpr]);
      g.strokeRect((sel.x + o.dx) * k + 0.5, (sel.y + o.dy) * k + 0.5, sel.w * k - 1, sel.h * k - 1);
      g.setLineDash([]);
    }
    if (hover && !drag.current && tool !== 'select' && tool !== 'fill' && tool !== 'picker') {
      g.strokeStyle = 'rgba(255,255,255,0.55)';
      g.lineWidth = 1;
      const o = Math.floor((brush - 1) / 2);
      g.strokeRect((hover.x - o) * k + 0.5, (hover.y - o) * k + 0.5, brush * k - 1, brush * k - 1);
    }
  });

  // ------------------------------------------------------------ the preview, playing
  useEffect(() => {
    const c = preview.current;
    if (!c) return;
    const frames = shown.map((f) => frameCanvas(d, f));
    const loop = anim?.loop ?? true;
    let raf = 0;
    const start = performance.now();
    const paint = (now: number) => {
      const g = c.getContext('2d')!;
      g.imageSmoothingEnabled = false;
      const W = c.width;
      const H = c.height;
      let i = Math.max(0, pos);
      if (playing && frames.length) {
        const t = ((now - start) / 1000) * fps;
        const len = frames.length;
        // A one-shot animation holds its last frame for a moment, then plays again.
        i = loop ? Math.floor(t) % len : Math.min(len - 1, Math.floor(t % (len + Math.ceil(fps * 0.6))));
      }
      const img = frames[i];
      if (d.kind === 'weapon') {
        const grad = g.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, '#1d2127');
        grad.addColorStop(0.55, '#2a2e35');
        grad.addColorStop(0.55, '#3a342c');
        grad.addColorStop(1, '#221f1a');
        g.fillStyle = grad;
        g.fillRect(0, 0, W, H);
        g.fillStyle = 'rgba(255,255,255,0.65)';
        g.fillRect(W / 2 - 1, H / 2 - 4, 2, 8);
        g.fillRect(W / 2 - 4, H / 2 - 1, 8, 2);
        if (img) {
          // As the game draws it: as big as fits in the lower middle of the screen.
          const sx = W / VIEW_BASE.w;
          const k = Math.min((VIEW_BASE.w * 0.4) / d.w, (VIEW_BASE.h * 0.5) / d.h) * sx;
          g.drawImage(img, W / 2 - (d.w * k) / 2, H - d.h * k, d.w * k, d.h * k);
        }
      } else {
        const grad = g.createLinearGradient(0, 0, 0, H);
        grad.addColorStop(0, '#2b2f36');
        grad.addColorStop(0.78, '#23262b');
        grad.addColorStop(0.78, '#3a3631');
        grad.addColorStop(1, '#2a2723');
        g.fillStyle = grad;
        g.fillRect(0, 0, W, H);
        if (img) {
          const k = Math.min((W * 0.8) / d.w, (H * 0.74) / d.h);
          g.drawImage(img, (W - d.w * k) / 2, H * 0.8 - d.h * k, d.w * k, d.h * k);
        }
      }
      if (playing) raf = requestAnimationFrame(paint);
    };
    raf = requestAnimationFrame(paint);
    return () => cancelAnimationFrame(raf);
  }, [d, s.version, playing, s.anim, fps, pos, anim?.loop]); // eslint-disable-line react-hooks/exhaustive-deps

  // ------------------------------------------------------------ importing a picture into the frame
  const importImage = () => {
    // The picture is for the drawing open now: if that drawing is closed (or another opened) before the picture is
    // read, it is not put into whatever drawing is open then (SAV-37).
    const drawing = studio.opened;
    pickFiles('image/png,image/jpeg,image/webp,image/gif', false, async ([f]) => {
      if (!f) return;
      const big = await pictureTooBig(f);
      if (big) return fail(new Error(tooBigMessage(f.name, big)));
      const img = await decodeImage(f);
      const found = img ? null : await pictureTooBig(f); // too big, found only when decoded
      if (found) return fail(new Error(tooBigMessage(f.name, found)));
      if (!img) return fail(new Error(`"${f.name}" could not be read. Try a PNG or JPEG.`));
      if (studio.opened !== drawing || !studio.doc)
        return store.log('info', `"${f.name}" was not put in: the drawing it was chosen for was closed before it was ready.`, true);
      studio.change((doc) => imageIntoFrame(doc, studio.layer, studio.frame, img, 32));
    });
  };

  const palette = PALETTES.find((p) => p.id === paletteId) ?? PALETTES[0];
  const hoverColor = hover && hover.x >= 0 && hover.y >= 0 && hover.x < d.w && hover.y < d.h ? unpackColor(D.flatten(d, s.frame)[hover.y * d.w + hover.x]) : '';

  return (
    <div className="st">
      <div className="pa-tools st-tools" role="toolbar" aria-label="Drawing tools">
        {TOOLS.map((t) => (
          <button
            key={t.id}
            className={`pa-tool${tool === t.id ? ' on' : ''}`}
            aria-pressed={tool === t.id}
            data-tip={`${t.name} (${t.key})`}
            data-testid={`st-tool-${t.id}`}
            onClick={() => setTool(t.id)}
          >
            <t.icon size={17} />
          </button>
        ))}
        <span className="pa-sep" />
        {[1, 2, 3, 4].map((n) => (
          <button
            key={n}
            className={`pa-tool st-brush${brush === n ? ' on' : ''}`}
            aria-pressed={brush === n}
            data-tip={`Brush ${n} pixel${n > 1 ? 's' : ''} wide`}
            data-testid={`st-brush-${n}`}
            onClick={() => setBrush(n)}
          >
            <i style={{ width: 2 + n * 3, height: 2 + n * 3 }} />
          </button>
        ))}
        <button
          className={`pa-tool${filled ? ' on' : ''}`}
          aria-pressed={filled}
          data-tip="Filled rectangles and ellipses"
          data-testid="st-filled"
          onClick={() => setFilled((f) => !f)}
        >
          <Square size={17} fill="currentColor" />
        </button>
        <span className="pa-sep" />
        <button
          className={`pa-tool${mirror ? ' on' : ''}`}
          aria-pressed={mirror}
          data-tip="Mirror: draw both halves at once (M)"
          data-testid="st-mirror"
          onClick={() => setMirror((m) => !m)}
        >
          <SquareSplitHorizontal size={17} />
        </button>
        <button
          className={`pa-tool${onion ? ' on' : ''}`}
          aria-pressed={onion}
          data-tip="Onion skin: see the frames before and after, faintly"
          data-testid="st-onion"
          onClick={() => setOnion((o) => !o)}
        >
          <Layers size={17} />
        </button>
        <button className={`pa-tool${grid ? ' on' : ''}`} aria-pressed={grid} data-tip="Show the pixel grid" onClick={() => setGrid((g) => !g)}>
          <Grid3x3 size={17} />
        </button>
        <span className="pa-sep" />
        <button className="pa-tool" data-tip="Undo (Ctrl+Z)" data-testid="st-undo" disabled={!s.canUndo} onClick={() => studio.undo()}>
          <Undo2 size={17} />
        </button>
        <button className="pa-tool" data-tip="Redo (Ctrl+Y)" data-testid="st-redo" disabled={!s.canRedo} onClick={() => studio.redo()}>
          <Redo2 size={17} />
        </button>
        <button
          className="pa-tool"
          data-tip="Zoom in"
          disabled={zoom >= ZOOMS[ZOOMS.length - 1]}
          onClick={() => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(zoom) + 1)])}
        >
          <ZoomIn size={17} />
        </button>
        <button className="pa-tool" data-tip="Zoom out" disabled={zoom <= ZOOMS[0]} onClick={() => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(zoom) - 1)])}>
          <ZoomOut size={17} />
        </button>
      </div>

      <div className="st-stage">
        <div className="st-canvas-wrap" style={{ maxHeight: viewMax + 40 }}>
          <canvas
            ref={view}
            className={`pa-canvas st-canvas tool-${tool}`}
            style={{ width: cssW, height: cssH }}
            data-testid="st-canvas"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onPointerLeave={() => setHover(null)}
            onContextMenu={(e) => e.preventDefault()}
          />
        </div>
        <p className="muted small st-status" data-testid="st-status">
          {d.w} × {d.h} · frame {s.frame + 1} of {d.frameCount} · {L.name}
          {hover && hover.x >= 0 && hover.y >= 0 && hover.x < d.w && hover.y < d.h ? ` · x ${hover.x}, y ${hover.y}${hoverColor ? ` ${hoverColor}` : ''}` : ''}
          {d.kind === 'weapon' ? ' · the bottom edge is the bottom of the screen' : d.kind === 'enemy' ? ' · the bottom edge is the floor' : ''}
        </p>
      </div>

      <div className="st-side">
        <div className="pa-field">
          <span>Name</span>
          <input
            className="text-input"
            value={d.name}
            maxLength={40}
            data-testid="st-name"
            onChange={(e) => {
              d.name = e.target.value;
              studio.dirty = true;
              studio.touch();
            }}
          />
        </div>
        <div className="pa-field">
          <span>Colour</span>
          <div className="pa-color-row">
            <input type="color" value={color} data-testid="st-color" onChange={(e) => choose(e.target.value)} aria-label="Choose any colour" />
            <code>{color}</code>
            <select
              className="text-input st-palette-pick"
              value={paletteId}
              aria-label="Colour set"
              data-testid="st-palette"
              onChange={(e) => setPaletteId(e.target.value)}
            >
              {PALETTES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="pa-palette">
            {palette.colors.map((c) => (
              <button key={c} className={`pa-swatch${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => choose(c)} />
            ))}
          </div>
          <div className="pa-palette recent" data-testid="st-my-colours">
            {d.palette.map((c) => (
              <button
                key={c}
                className={`pa-swatch${c === color ? ' on' : ''}`}
                style={{ background: c }}
                aria-label={c}
                data-tip="Your colour (right click removes it)"
                onClick={() => choose(c)}
                onContextMenu={(e) => {
                  e.preventDefault();
                  studio.change((doc) => (doc.palette = doc.palette.filter((x) => x !== c)));
                }}
              />
            ))}
            {recent
              .filter((c) => !d.palette.includes(c))
              .map((c) => (
                <button
                  key={`r${c}`}
                  className={`pa-swatch faint${c === color ? ' on' : ''}`}
                  style={{ background: c }}
                  aria-label={c}
                  data-tip="Used lately"
                  onClick={() => choose(c)}
                />
              ))}
            <button
              className="pa-swatch st-keep"
              data-tip="Keep this colour with the drawing"
              data-testid="st-keep-colour"
              disabled={d.palette.includes(color) || d.palette.length >= 64}
              onClick={() => studio.change((doc) => doc.palette.push(color))}
            >
              <Plus size={12} />
            </button>
          </div>
        </div>
        <div className="pa-field">
          <span>Layers</span>
          <ul className="st-layers" data-testid="st-layers">
            {d.layers
              .map((l, i) => ({ l, i }))
              .reverse()
              .map(({ l, i }) => (
                <li key={l.id} className={`st-layer${i === s.layer ? ' on' : ''}`} data-testid={`st-layer-${i}`} onClick={() => studio.select({ layer: i })}>
                  <button
                    className="icon-btn"
                    aria-label={l.visible ? 'Hide' : 'Show'}
                    data-testid={`st-layer-eye-${i}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      layerOp((doc) => D.setLayer(doc, i, { visible: !l.visible }));
                    }}
                  >
                    {l.visible ? <Eye size={14} /> : <EyeOff size={14} />}
                  </button>
                  <input
                    className="st-layer-name"
                    value={l.name}
                    maxLength={40}
                    aria-label="Layer name"
                    onFocus={() => studio.select({ layer: i })}
                    onChange={(e) => {
                      D.setLayer(d, i, { name: e.target.value || ' ' });
                      studio.dirty = true;
                      studio.touch();
                    }}
                  />
                  {l.opacity < 1 && <span className="muted small">{Math.round(l.opacity * 100)}%</span>}
                </li>
              ))}
          </ul>
          <div className="st-layer-tools">
            <button
              className="icon-btn"
              data-tip="New layer"
              data-testid="st-layer-add"
              disabled={d.layers.length >= D.STUDIO_LIMITS.maxLayers}
              onClick={() => layerOp((doc) => (studio.layer = D.addLayer(doc, undefined, s.layer + 1)))}
            >
              <Plus size={14} />
            </button>
            <button
              className="icon-btn"
              data-tip="Move the layer up"
              data-testid="st-layer-up"
              disabled={s.layer >= d.layers.length - 1}
              onClick={() => layerOp((doc) => (D.moveLayer(doc, s.layer, s.layer + 1), (studio.layer = s.layer + 1)))}
            >
              <ArrowUp size={14} />
            </button>
            <button
              className="icon-btn"
              data-tip="Move the layer down"
              data-testid="st-layer-down"
              disabled={s.layer <= 0}
              onClick={() => layerOp((doc) => (D.moveLayer(doc, s.layer, s.layer - 1), (studio.layer = s.layer - 1)))}
            >
              <ArrowDown size={14} />
            </button>
            <button
              className="icon-btn"
              data-tip="Merge into the layer below"
              data-testid="st-layer-merge"
              disabled={s.layer <= 0}
              onClick={() => layerOp((doc) => (D.mergeDown(doc, s.layer), (studio.layer = s.layer - 1)))}
            >
              <Merge size={14} />
            </button>
            <button
              className="icon-btn"
              data-tip="Delete the layer"
              data-testid="st-layer-del"
              disabled={d.layers.length <= 1}
              onClick={() => layerOp((doc) => D.deleteLayer(doc, s.layer))}
            >
              <Trash2 size={14} />
            </button>
            <label className="st-opacity" data-tip="How solid this layer is">
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(L.opacity * 100)}
                data-testid="st-layer-opacity"
                aria-label="Layer opacity"
                onChange={(e) => {
                  D.setLayer(d, s.layer, { opacity: Number(e.target.value) / 100 });
                  studio.dirty = true;
                  studio.touch();
                }}
              />
              <span>{Math.round(L.opacity * 100)}%</span>
            </label>
          </div>
        </div>

        <div className="pa-field">
          <span>Size</span>
          <div className="st-size-row">
            <div className="st-wh">
              <input
                className="text-input"
                type="number"
                aria-label="Width"
                data-testid="st-resize-w"
                min={4}
                max={512}
                value={size.w}
                onChange={(e) => setSize({ ...size, w: Number(e.target.value) || 4 })}
              />
              <span>×</span>
              <input
                className="text-input"
                type="number"
                aria-label="Height"
                data-testid="st-resize-h"
                min={4}
                max={512}
                value={size.h}
                onChange={(e) => setSize({ ...size, h: Number(e.target.value) || 4 })}
              />
            </div>
            <button
              className="btn btn-small"
              data-testid="st-resize"
              disabled={size.w === d.w && size.h === d.h}
              data-tip="The drawing keeps its size, centred and standing on the bottom edge"
              onClick={() => studio.change((doc) => D.resizeDoc(doc, size.w, size.h))}
            >
              Change
            </button>
            <button
              className="btn btn-small"
              data-testid="st-import-image"
              data-tip="Turn a picture into pixel art in this frame and layer"
              onClick={importImage}
            >
              <ImageUp size={13} /> Picture…
            </button>
          </div>
        </div>
      </div>

      <div className="st-timeline" data-testid="st-timeline">
        <canvas
          ref={preview}
          className="st-preview"
          width={d.kind === 'weapon' ? 176 : 132}
          height={d.kind === 'weapon' ? 110 : 132}
          data-testid="st-preview"
        />
        <div className="st-tl-main">
          <div className="st-tl-head">
            <button
              className="icon-btn"
              aria-label={playing ? 'Pause' : 'Play'}
              data-tip="Play or pause the preview (Space)"
              data-testid="st-play"
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? <Pause size={15} /> : <Play size={15} />}
            </button>
            <select
              className="text-input st-anim"
              value={s.anim ?? ''}
              data-testid="st-anim"
              aria-label="Animation"
              onChange={(e) => studio.select({ anim: e.target.value || null })}
            >
              {d.animations.map((a) => (
                <option key={a.name} value={a.name}>
                  {animLabel(a.name)} ({a.frames.length})
                </option>
              ))}
              <option value="">Every frame ({d.frameCount})</option>
            </select>
            {anim && (
              <>
                <label className="st-fps">
                  <input
                    className="text-input"
                    type="number"
                    min={1}
                    max={30}
                    value={anim.fps}
                    data-testid="st-fps"
                    aria-label="Frames a second"
                    onChange={(e) => studio.change((doc) => D.setAnimation(doc, anim.name, anim.frames, { fps: Number(e.target.value) || 1 }))}
                  />
                  <span>a second</span>
                </label>
                <label className="st-check">
                  <input
                    type="checkbox"
                    checked={anim.loop}
                    data-testid="st-loop"
                    onChange={(e) => studio.change((doc) => D.setAnimation(doc, anim.name, anim.frames, { loop: e.target.checked }))}
                  />{' '}
                  Loops
                </label>
                <button
                  className="icon-btn"
                  data-tip="Delete this animation (its frames stay, under Every frame)"
                  data-testid="st-anim-del"
                  onClick={() => studio.change((doc) => D.deleteAnimation(doc, anim.name))}
                >
                  <Minus size={14} />
                </button>
              </>
            )}
            {newAnim === null ? (
              <button className="btn btn-small" data-testid="st-anim-add" onClick={() => setNewAnim('')}>
                <Plus size={13} /> Animation
              </button>
            ) : (
              <form
                className="st-anim-new"
                onSubmit={(e) => {
                  e.preventDefault();
                  addAnimation(newAnim);
                }}
              >
                <input
                  className="text-input"
                  list="st-anim-names"
                  autoFocus
                  placeholder="walk-side"
                  value={newAnim}
                  data-testid="st-anim-name"
                  onChange={(e) => setNewAnim(e.target.value)}
                  onBlur={() => !newAnim && setNewAnim(null)}
                />
                <datalist id="st-anim-names">
                  {animSuggestions.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                <button className="btn btn-small" type="submit" data-testid="st-anim-ok">
                  Add
                </button>
              </form>
            )}
            <span className="grow" />
            <div className="st-frame-tools">
              <button className="icon-btn" data-tip="New empty frame after this one" data-testid="st-frame-add" onClick={() => addFrame(false)}>
                <Plus size={14} />
              </button>
              <button className="icon-btn" data-tip="Duplicate this frame" data-testid="st-frame-dup" onClick={() => addFrame(true)}>
                <CopyPlus size={14} />
              </button>
              <button className="icon-btn" data-tip="Move the frame earlier" data-testid="st-frame-left" disabled={pos <= 0} onClick={() => moveFrame(-1)}>
                <ArrowLeft size={14} />
              </button>
              <button
                className="icon-btn"
                data-tip="Move the frame later"
                data-testid="st-frame-right"
                disabled={pos < 0 || pos >= shown.length - 1}
                onClick={() => moveFrame(1)}
              >
                <ArrowRight size={14} />
              </button>
              <button className="icon-btn" data-tip="Copy this frame (Ctrl+C)" data-testid="st-frame-copy" onClick={copyFrame}>
                <Copy size={14} />
              </button>
              <button
                className="icon-btn"
                data-tip="Paste the copied frame over this one (Ctrl+V)"
                data-testid="st-frame-paste"
                disabled={!frameClip}
                onClick={pasteFrame}
              >
                <ClipboardPaste size={14} />
              </button>
              <button
                className="icon-btn"
                data-tip="Mirror this frame left to right (every layer)"
                data-testid="st-frame-mirror"
                onClick={() => studio.change((doc) => D.mirror(doc, -1, s.frame))}
              >
                <FlipHorizontal2 size={14} />
              </button>
              <button
                className="icon-btn"
                data-tip="Clear this layer in this frame"
                data-testid="st-frame-clear"
                onClick={() => studio.change((doc) => D.clearFrame(doc, s.layer, s.frame))}
              >
                <Trash size={14} />
              </button>
              <button className="icon-btn danger" data-tip="Delete this frame" data-testid="st-frame-del" disabled={d.frameCount <= 1} onClick={deleteFrame}>
                <Trash2 size={14} />
              </button>
            </div>
          </div>
          <div className="st-strip" data-testid="st-frames">
            {shown.map((f, i) => (
              <button
                key={`${i}-${f}`}
                className={`st-frame${f === s.frame ? ' on' : ''}`}
                data-testid={`st-frame-${f}`}
                onClick={() => goFrame(f)}
                data-tip={`Frame ${f + 1} (, and . step)`}
              >
                <FrameThumb doc={d} frame={f} stamp={f === s.frame ? s.version : thumbStamp.current} size={52} />
                <span>{i + 1}</span>
              </button>
            ))}
            {!shown.length && <p className="muted small">This animation has no frames: add one with +.</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
