/**
 * The pixel art maker: draw 16, 32 or 64 pixel textures and sprites, or turn
 * a picture from your computer into pixel art and touch it up. Saved art is
 * part of the project: textures can be painted on walls, floors and
 * ceilings, sprites placed as decorations. Any picture can also be
 * downloaded as a PNG file.
 */
import {
  Brush,
  Clapperboard,
  Download,
  Eraser,
  FlipHorizontal2,
  FlipVertical2,
  Grid3x3,
  ImageUp,
  PaintBucket,
  Pipette,
  Redo2,
  Slash,
  Square,
  SquareSplitHorizontal,
  Trash,
  Undo2,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ART_SIZES, ctx2d, decodeImage, downloadCanvas, makeCanvas, pictureTooBig, pixelate, tooBigMessage, type ArtSize } from '../art';
import { store } from '../store';
import { docFromPicture } from '../../studio/browser';
import { openStudio } from '../../studio/files';
import { Modal, isTopModal } from './Dialogs';
import { Segmented } from './controls';

type Tool = 'pencil' | 'eraser' | 'fill' | 'picker' | 'line' | 'rect';

/** The maker's own starting palette. */
const PALETTE = [
  '#000000',
  '#1d1d21',
  '#3a3a40',
  '#5d5d66',
  '#878791',
  '#b4b4bc',
  '#e0e0e6',
  '#ffffff',
  '#3b1f14',
  '#6b3a22',
  '#9c5a32',
  '#c98a4e',
  '#e8bf86',
  '#5a1010',
  '#9e1f1f',
  '#d8402f',
  '#f07f3a',
  '#f5c542',
  '#fff27a',
  '#1f3d1c',
  '#2f6b2b',
  '#4fa83d',
  '#9ad45a',
  '#123044',
  '#1f5c86',
  '#3a8fd0',
  '#7cc4f2',
  '#2a1d4a',
  '#56378f',
  '#9a62d8',
  '#d98bd9',
  '#8a6f5a',
];

const TOOLS: { id: Tool; name: string; key: string; icon: typeof Brush }[] = [
  { id: 'pencil', name: 'Pencil', key: 'B', icon: Brush },
  { id: 'eraser', name: 'Eraser', key: 'E', icon: Eraser },
  { id: 'fill', name: 'Fill', key: 'G', icon: PaintBucket },
  { id: 'picker', name: 'Pick a colour', key: 'I', icon: Pipette },
  { id: 'line', name: 'Line', key: 'L', icon: Slash },
  { id: 'rect', name: 'Rectangle', key: 'R', icon: Square },
];

const COLOR_COUNTS = [
  { value: 8, label: '8' },
  { value: 16, label: '16' },
  { value: 32, label: '32' },
  { value: 0, label: 'All' },
];

const VIEW = 384; // drawing area, CSS pixels

const hexToRgb = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rgbToHex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

function linePoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
  return out;
}

function rectPoints(x0: number, y0: number, x1: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)];
  const [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)];
  for (let x = ax; x <= bx; x++) out.push([x, ay], [x, by]);
  for (let y = ay + 1; y < by; y++) out.push([ax, y], [bx, y]);
  return out;
}

/** The open pixel art maker's answer to "is there a drawing not saved to the project?" (asked before the tab closes). */
let unsavedArt: () => boolean = () => false;
export const pixelArtUnsaved = (): boolean => unsavedArt();

export function PixelArtDialog(props: {
  assetId?: string;
  art: 'texture' | 'sprite';
  size?: ArtSize;
  source?: HTMLCanvasElement;
  name?: string;
  category?: 'wall' | 'floor' | 'ceiling';
}) {
  const existing = props.assetId ? store.getState().project?.assets.find((a) => a.id === props.assetId) : undefined;
  const startImage = props.assetId ? store.artImage(props.assetId) : null;
  // A new picture can still switch between texture and sprite; a saved one keeps its kind.
  const [kind, setKind] = useState<'texture' | 'sprite'>(existing?.kind === 'texture' || existing?.kind === 'sprite' ? existing.kind : props.art);
  const texture = kind === 'texture';
  const startSize = (startImage && (ART_SIZES as readonly number[]).includes(startImage.width) ? startImage.width : (props.size ?? 32)) as ArtSize;

  const [size, setSize] = useState<ArtSize>(startSize);
  const [tool, setTool] = useState<Tool>('pencil');
  const [color, setColor] = useState(texture ? '#9c5a32' : '#d8402f');
  const [recent, setRecent] = useState<string[]>([]);
  const [grid, setGrid] = useState(true);
  const [mirror, setMirror] = useState(false);
  const [name, setName] = useState(existing?.name ?? props.name ?? (texture ? 'My texture' : 'My sprite'));
  const [category, setCategory] = useState<'wall' | 'floor' | 'ceiling'>(existing?.category ?? props.category ?? 'wall');
  const [busy, setBusy] = useState(false);
  // An imported picture is kept as it was, so its pixel size and colours can still be changed.
  const [original, setOriginal] = useState<HTMLCanvasElement | null>(props.source ?? null);
  const [colors, setColors] = useState(16);
  const [frame, setFrame] = useState<'fill' | 'fit'>(texture ? 'fill' : 'fit');
  const [, setVersion] = useState(0);
  const bump = () => setVersion((v) => v + 1);

  const pixels = useRef<HTMLCanvasElement>(makeCanvas(startSize, startSize));
  const undo = useRef<ImageData[]>([]);
  const redo = useRef<ImageData[]>([]);
  const view = useRef<HTMLCanvasElement>(null);
  const preview = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{
    x: number;
    y: number;
    sx: number;
    sy: number;
    erase: boolean;
  } | null>(null);
  const ghost = useRef<[number, number][] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const edited = useRef(false);
  const firstName = useRef(name);
  /** Closing with changes not saved: the footer asks "Keep drawing / Discard / Save". */
  const [closing, setClosing] = useState(false);
  const unsaved = () => edited.current || name !== firstName.current;
  useEffect(() => {
    unsavedArt = unsaved;
    return () => {
      unsavedArt = () => false;
    };
  });
  /** Esc, a click outside the window and Cancel ask first when the drawing would be lost. */
  const requestClose = () => {
    if (unsaved()) setClosing(true);
    else store.closeDialog();
  };

  // The starting picture.
  useEffect(() => {
    const c = pixels.current;
    const g = ctx2d(c);
    if (startImage) g.drawImage(startImage, 0, 0, c.width, c.height);
    else if (props.source)
      g.drawImage(
        pixelate(props.source, {
          size: startSize,
          colors: 16,
          frame: texture ? 'fill' : 'fit',
          opaque: texture,
        }),
        0,
        0,
      );
    else if (texture) {
      g.fillStyle = '#5d5d66';
      g.fillRect(0, 0, c.width, c.height);
    }
    bump();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const data = () => ctx2d(pixels.current).getImageData(0, 0, pixels.current.width, pixels.current.height);
  const snapshot = () => {
    undo.current.push(data());
    if (undo.current.length > 60) undo.current.shift();
    redo.current = [];
    edited.current = true;
  };
  const doUndo = useCallback(() => {
    const prev = undo.current.pop();
    if (!prev) return;
    redo.current.push(data());
    resizeTo(prev.width);
    ctx2d(pixels.current).putImageData(prev, 0, 0);
    bump();
  }, []);
  const doRedo = useCallback(() => {
    const next = redo.current.pop();
    if (!next) return;
    undo.current.push(data());
    resizeTo(next.width);
    ctx2d(pixels.current).putImageData(next, 0, 0);
    bump();
  }, []);

  function resizeTo(n: number) {
    if (pixels.current.width === n) return;
    pixels.current = makeCanvas(n, n);
    setSize(n as ArtSize);
  }

  /** Change the picture size; the drawing is scaled with hard edges. */
  const changeSize = (n: ArtSize) => {
    if (n === size) return;
    snapshot();
    const old = pixels.current;
    if (original) {
      pixels.current = pixelate(original, {
        size: n,
        colors,
        frame,
        opaque: texture,
      });
    } else {
      const c = makeCanvas(n, n);
      ctx2d(c).drawImage(old, 0, 0, n, n);
      pixels.current = c;
    }
    setSize(n);
    bump();
  };

  const reimport = (o: { colors?: number; frame?: 'fill' | 'fit' }) => {
    if (!original) return;
    snapshot();
    const nc = o.colors ?? colors;
    const nf = o.frame ?? frame;
    setColors(nc);
    setFrame(nf);
    pixels.current = pixelate(original, {
      size,
      colors: nc,
      frame: nf,
      opaque: texture,
    });
    bump();
  };

  // ------------------------------------------------------------ drawing on the pixels
  const setPixel = (img: ImageData, x: number, y: number, rgba: [number, number, number, number]) => {
    const n = img.width;
    const put = (px: number) => {
      if (px < 0 || y < 0 || px >= n || y >= n) return;
      const i = (y * n + px) * 4;
      img.data[i] = rgba[0];
      img.data[i + 1] = rgba[1];
      img.data[i + 2] = rgba[2];
      img.data[i + 3] = rgba[3];
    };
    put(x);
    if (mirror) put(n - 1 - x);
  };
  const paintRGBA = (erase: boolean): [number, number, number, number] =>
    erase ? (texture ? [...hexToRgb('#000000'), 255] : [0, 0, 0, 0]) : [...hexToRgb(color), 255];

  const plot = (pts: [number, number][], erase: boolean) => {
    const img = data();
    const rgba = paintRGBA(erase);
    for (const [x, y] of pts) setPixel(img, x, y, rgba);
    ctx2d(pixels.current).putImageData(img, 0, 0);
  };

  const flood = (x: number, y: number) => {
    const img = data();
    const n = img.width;
    const d = img.data;
    const at = (px: number, py: number) => (py * n + px) * 4;
    const t = at(x, y);
    const target = [d[t], d[t + 1], d[t + 2], d[t + 3]];
    const rgba = paintRGBA(false);
    const same = (i: number) =>
      d[i + 3] === 0 && target[3] === 0 ? true : d[i] === target[0] && d[i + 1] === target[1] && d[i + 2] === target[2] && d[i + 3] === target[3];
    if (target[0] === rgba[0] && target[1] === rgba[1] && target[2] === rgba[2] && target[3] === rgba[3]) return;
    const stack = [[x, y]];
    const seen = new Uint8Array(n * n);
    while (stack.length) {
      const [px, py] = stack.pop()!;
      if (px < 0 || py < 0 || px >= n || py >= n || seen[py * n + px]) continue;
      seen[py * n + px] = 1;
      const i = at(px, py);
      if (!same(i)) continue;
      d[i] = rgba[0];
      d[i + 1] = rgba[1];
      d[i + 2] = rgba[2];
      d[i + 3] = rgba[3];
      stack.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
    }
    ctx2d(pixels.current).putImageData(img, 0, 0);
  };

  const pick = (x: number, y: number) => {
    const d = ctx2d(pixels.current).getImageData(x, y, 1, 1).data;
    if (d[3] === 0) {
      setTool('eraser');
      return;
    }
    choose(rgbToHex(d[0], d[1], d[2]));
    setTool('pencil');
  };

  const choose = (c: string) => {
    setColor(c);
    setRecent((r) => [c, ...r.filter((x) => x !== c)].slice(0, 8));
  };

  const cellOf = (e: React.PointerEvent) => {
    const r = view.current!.getBoundingClientRect();
    const n = pixels.current.width;
    return {
      x: Math.floor(((e.clientX - r.left) / r.width) * n),
      y: Math.floor(((e.clientY - r.top) / r.height) * n),
    };
  };

  const onDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.button !== 2) return;
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const { x, y } = cellOf(e);
    const erase = tool === 'eraser' || e.button === 2;
    if (tool === 'picker') return pick(x, y);
    snapshot();
    if (tool === 'fill' && !erase) {
      flood(x, y);
      if (mirror) flood(pixels.current.width - 1 - x, y);
      bump();
      return;
    }
    drag.current = { x, y, sx: x, sy: y, erase };
    if (tool === 'line' || tool === 'rect') ghost.current = [[x, y]];
    else plot([[x, y]], erase);
    bump();
  };
  const onMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = drag.current;
    if (!d) return;
    const { x, y } = cellOf(e);
    if (x === d.x && y === d.y) return;
    if (tool === 'line') ghost.current = linePoints(d.sx, d.sy, x, y);
    else if (tool === 'rect') ghost.current = rectPoints(d.sx, d.sy, x, y);
    else plot(linePoints(d.x, d.y, x, y), d.erase);
    d.x = x;
    d.y = y;
    bump();
  };
  const onUp = () => {
    const d = drag.current;
    if (d && ghost.current) plot(ghost.current, d.erase);
    ghost.current = null;
    drag.current = null;
    bump();
  };

  const flip = (axis: 'h' | 'v') => {
    snapshot();
    const c = pixels.current;
    const out = makeCanvas(c.width, c.height);
    const g = ctx2d(out);
    g.translate(axis === 'h' ? c.width : 0, axis === 'v' ? c.height : 0);
    g.scale(axis === 'h' ? -1 : 1, axis === 'v' ? -1 : 1);
    g.drawImage(c, 0, 0);
    pixels.current = out;
    bump();
  };
  const clear = () => {
    snapshot();
    const c = pixels.current;
    const g = ctx2d(c);
    g.clearRect(0, 0, c.width, c.height);
    if (texture) {
      g.fillStyle = color;
      g.fillRect(0, 0, c.width, c.height);
    }
    setOriginal(null);
    bump();
  };

  const importFile = async (file: File) => {
    const big = await pictureTooBig(file);
    if (big) {
      store.log('error', tooBigMessage(file.name, big), true);
      return;
    }
    const img = await decodeImage(file);
    if (!img) {
      const found = await pictureTooBig(file); // too big, found only when decoded
      store.log('error', found ? tooBigMessage(file.name, found) : `"${file.name}" is not a picture this browser can read. Try a PNG or JPEG.`, true);
      return;
    }
    snapshot();
    setOriginal(img);
    pixels.current = pixelate(img, { size, colors, frame, opaque: texture });
    if (!edited.current || name.startsWith('My ')) setName(file.name.replace(/\.[^.]+$/, '').slice(0, 40));
    bump();
  };

  // ------------------------------------------------------------ drawing on screen
  useEffect(() => {
    const c = view.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = VIEW * dpr;
    c.height = VIEW * dpr;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    const n = pixels.current.width;
    const k = c.width / n;
    // A checkerboard shows see-through pixels.
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        g.fillStyle = (x + y) % 2 ? '#2a2c31' : '#33363c';
        g.fillRect(x * k, y * k, k, k);
      }
    g.drawImage(pixels.current, 0, 0, c.width, c.height);
    if (ghost.current) {
      g.fillStyle = drag.current?.erase ? 'rgba(0,0,0,0.6)' : color;
      for (const [x, y] of ghost.current) {
        g.fillRect(x * k, y * k, k, k);
        if (mirror) g.fillRect((n - 1 - x) * k, y * k, k, k);
      }
    }
    if (grid && k >= 6) {
      g.strokeStyle = 'rgba(255,255,255,0.09)';
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 1; i < n; i++) {
        const p = Math.round(i * k) + 0.5;
        g.moveTo(p, 0);
        g.lineTo(p, c.height);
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
    // Preview: textures tiled 3 × 3 (seams show), sprites on a floor-coloured backdrop.
    const pv = preview.current;
    if (pv) {
      const pg = pv.getContext('2d')!;
      pg.imageSmoothingEnabled = false;
      pg.clearRect(0, 0, pv.width, pv.height);
      if (texture) {
        const t = pv.width / 3;
        for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) pg.drawImage(pixels.current, x * t, y * t, t, t);
      } else {
        const grad = pg.createLinearGradient(0, 0, 0, pv.height);
        grad.addColorStop(0, '#2b2f36');
        grad.addColorStop(0.7, '#23262b');
        grad.addColorStop(0.7, '#3a3631');
        grad.addColorStop(1, '#2a2723');
        pg.fillStyle = grad;
        pg.fillRect(0, 0, pv.width, pv.height);
        const s = pv.width * 0.7;
        pg.drawImage(pixels.current, (pv.width - s) / 2, pv.height * 0.72 - s, s, s);
      }
    }
  });

  // Keyboard: tools and undo, only while this dialog is open.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return;
      // A question shown over the drawing gets the keys.
      if (!isTopModal('pixel-art')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        doRedo();
        return;
      }
      const found = TOOLS.find((x) => x.key === e.key.toUpperCase());
      if (found && !e.ctrlKey && !e.metaKey) {
        if (found.id === 'eraser' && texture) return;
        setTool(found.id);
      }
      if (e.key.toUpperCase() === 'M' && !e.ctrlKey) setMirror((m) => !m);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [doRedo, doUndo, texture]);

  const save = async () => {
    const mine = store.getState().dialog;
    setBusy(true);
    const out = makeCanvas(pixels.current.width, pixels.current.height);
    const g = ctx2d(out);
    if (texture) {
      // Textures are solid: see-through pixels become black.
      g.fillStyle = '#000000';
      g.fillRect(0, 0, out.width, out.height);
    }
    g.drawImage(pixels.current, 0, 0);
    const id = await store.saveArt({
      id: existing?.id,
      name,
      kind,
      category: texture ? category : undefined,
      canvas: out,
    });
    setBusy(false);
    // Only this window, if it is still open: never one opened while the work was going on.
    if (id) store.closeDialogIf(mine);
  };

  const tools = useMemo(() => TOOLS.filter((t) => !(texture && t.id === 'eraser')), [texture]);

  const closingBar = (
    <div className="st-closing" data-testid="pa-closing">
      <span>Your drawing has changes that are not saved to the project.</span>
      <span className="grow" />
      <button className="btn" onClick={() => setClosing(false)} data-testid="pa-keep">
        Keep drawing
      </button>
      <button className="btn btn-danger" onClick={() => store.closeDialog()} data-testid="pa-discard">
        Discard
      </button>
      <button className="btn btn-primary" disabled={busy} onClick={() => void save()} data-testid="pa-save-close">
        Save
      </button>
    </div>
  );

  return (
    <Modal
      title={`${existing ? 'Edit' : 'New'} ${texture ? 'texture' : 'sprite'}`}
      onClose={requestClose}
      wide
      testId="pixel-art"
      footer={
        closing ? (
          closingBar
        ) : (
          <>
            <button
              className="btn"
              onClick={() => downloadCanvas(pixels.current, name)}
              data-testid="pa-export"
              data-tip="Download this picture as a PNG file, at its real size."
            >
              <Download size={14} /> PNG
            </button>
            <button
              className="btn"
              onClick={() => downloadCanvas(pixels.current, name, 8)}
              data-testid="pa-export-big"
              data-tip="Download it 8 times bigger, with sharp pixels."
            >
              <Download size={14} /> PNG ×8
            </button>
            {!texture && (
              <button
                className="btn"
                data-testid="pa-animate"
                data-tip="Carry on in the Animation studio: more frames, layers and animations"
                onClick={() => void docFromPicture(pixels.current, name).then((d) => openStudio(d, existing?.kind === 'sprite' ? existing.id : null, true))}
              >
                <Clapperboard size={14} /> Animate…
              </button>
            )}
            <span className="grow" />
            <button className="btn" onClick={requestClose} data-testid="pa-cancel">
              Cancel
            </button>
            <button className="btn btn-primary" disabled={busy} onClick={() => void save()} data-testid="pa-save">
              {existing ? 'Save changes' : `Add to my ${texture ? 'textures' : 'sprites'}`}
            </button>
          </>
        )
      }
    >
      <div className="pa">
        <div className="pa-tools" role="toolbar" aria-label="Drawing tools">
          {tools.map((t) => (
            <button
              key={t.id}
              className={`pa-tool${tool === t.id ? ' on' : ''}`}
              aria-pressed={tool === t.id}
              data-tip={`${t.name} (${t.key})`}
              data-testid={`pa-tool-${t.id}`}
              onClick={() => setTool(t.id)}
            >
              <t.icon size={17} />
            </button>
          ))}
          <span className="pa-sep" />
          <button
            className={`pa-tool${mirror ? ' on' : ''}`}
            aria-pressed={mirror}
            data-tip="Mirror: draw both halves at once (M)"
            data-testid="pa-mirror"
            onClick={() => setMirror((m) => !m)}
          >
            <SquareSplitHorizontal size={17} />
          </button>
          <button className={`pa-tool${grid ? ' on' : ''}`} aria-pressed={grid} data-tip="Show the pixel grid" onClick={() => setGrid((g) => !g)}>
            <Grid3x3 size={17} />
          </button>
          <button className="pa-tool" data-tip="Flip left to right" onClick={() => flip('h')}>
            <FlipHorizontal2 size={17} />
          </button>
          <button className="pa-tool" data-tip="Flip upside down" onClick={() => flip('v')}>
            <FlipVertical2 size={17} />
          </button>
          <span className="pa-sep" />
          <button className="pa-tool" data-tip="Undo (Ctrl+Z)" data-testid="pa-undo" disabled={!undo.current.length} onClick={doUndo}>
            <Undo2 size={17} />
          </button>
          <button className="pa-tool" data-tip="Redo (Ctrl+Y)" disabled={!redo.current.length} onClick={doRedo}>
            <Redo2 size={17} />
          </button>
          <button className="pa-tool" data-tip={texture ? 'Fill everything with the colour' : 'Clear everything'} data-testid="pa-clear" onClick={clear}>
            <Trash size={17} />
          </button>
        </div>

        <div className="pa-canvas-wrap">
          <canvas
            ref={view}
            className="pa-canvas"
            style={{ width: VIEW, height: VIEW }}
            data-testid="pa-canvas"
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            onContextMenu={(e) => e.preventDefault()}
          />
          <p className="muted small">
            {texture ? 'Left click draws.' : 'Left click draws, right click erases.'} Pictures are {size} × {size} pixels.
          </p>
        </div>

        <div className="pa-side">
          {!existing && (
            <div className="pa-field">
              <span>Use it as</span>
              <Segmented
                value={kind}
                testId="pa-kind"
                options={[
                  {
                    value: 'texture',
                    label: 'Texture',
                    tip: 'For walls, floors and ceilings. Every pixel is solid.',
                  },
                  {
                    value: 'sprite',
                    label: 'Sprite',
                    tip: 'A decoration that stands in a room. Erased pixels are see-through.',
                  },
                ]}
                onChange={(k) => {
                  setKind(k);
                  if (k === 'texture' && tool === 'eraser') setTool('pencil');
                  if (name === 'My texture' || name === 'My sprite') setName(k === 'texture' ? 'My texture' : 'My sprite');
                }}
              />
            </div>
          )}
          <label className="pa-field">
            <span>Name</span>
            <input className="text-input" value={name} maxLength={40} data-testid="pa-name" onChange={(e) => setName(e.target.value)} />
          </label>
          {texture && (
            <div className="pa-field">
              <span>Listed with</span>
              <Segmented
                value={category}
                options={[
                  { value: 'wall', label: 'Walls' },
                  { value: 'floor', label: 'Floors' },
                  { value: 'ceiling', label: 'Ceilings' },
                ]}
                onChange={setCategory}
              />
            </div>
          )}
          <div className="pa-field">
            <span>Size</span>
            <Segmented value={size} testId="pa-size" options={ART_SIZES.map((n) => ({ value: n, label: `${n}` }))} onChange={(n) => changeSize(n as ArtSize)} />
          </div>
          <div className="pa-field">
            <span>Colour</span>
            <div className="pa-color-row">
              <input type="color" value={color} data-testid="pa-color" onChange={(e) => choose(e.target.value)} aria-label="Choose any colour" />
              <code>{color}</code>
            </div>
            <div className="pa-palette" data-testid="pa-palette">
              {PALETTE.map((c) => (
                <button key={c} className={`pa-swatch${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => choose(c)} />
              ))}
            </div>
            {recent.length > 0 && (
              <div className="pa-palette recent">
                {recent.map((c) => (
                  <button key={c} className={`pa-swatch${c === color ? ' on' : ''}`} style={{ background: c }} aria-label={c} onClick={() => choose(c)} />
                ))}
              </div>
            )}
          </div>
          <div className="pa-side-row">
            <div className="pa-field">
              <span>Preview</span>
              <canvas ref={preview} className="pa-preview" width={144} height={144} />
            </div>
            <div className="pa-field">
              <span>From a picture</span>
              <button className="btn" data-testid="pa-import" onClick={() => fileRef.current?.click()}>
                <ImageUp size={14} /> Import an image…
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                data-testid="pa-import-file"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void importFile(f);
                }}
              />
              {original && (
                <div className="pa-import" data-testid="pa-import-options">
                  <span className="muted small">Turned into pixel art. Change how:</span>
                  <Segmented value={colors} testId="pa-colors" options={COLOR_COUNTS} onChange={(n) => reimport({ colors: n })} />
                  <Segmented
                    value={frame}
                    options={[
                      { value: 'fill', label: 'Crop to square' },
                      { value: 'fit', label: 'Whole picture' },
                    ]}
                    onChange={(f) => reimport({ frame: f })}
                  />
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );
}
