/**
 * The sprite sheet window: say how big one frame is, click frames in the
 * order they play, group them into named animations (idle, walk, attack…)
 * with a speed and looping, and watch them play before saving. "Find frames and directions" reads the
 * picture (assetgen/sheetread.ts): the frame size, and which rows are the sides a character is seen from.
 */
import { ArrowLeft, ArrowRight, Pause, Play, Plus, ScanSearch, Trash2, Undo2, Wand2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ANIMATION_NAMES, SHEET_LIMITS, frameRect, sheetGrid, type SheetAnimation, type SpriteSheet } from '../../project/media';
import { fromCanvas, toCanvas } from '../../assetgen/browser';
import { readSheet, sheetAnimations, SHEET_VIEWS, withoutBackground, type LineRole, type SheetReading } from '../../assetgen/sheetread';
import { emptyFrames, guessFrameSize } from '../adjust';
import { ctx2d } from '../art';
import { store, useEditor } from '../store';
import { Modal } from './Dialogs';
import { Field, Segmented, Stepper, Toggle } from './controls';
import { CloseQuestion } from './CloseQuestion';
import { useCloseGuard } from '../unsavedWork';

const VIEW_W = 520;
const VIEW_H = 380;

/** What is wrong with a sheet before it can be saved (errors), and what is only worth knowing (notes). */
export function sheetProblems(
  width: number,
  height: number,
  frameW: number,
  frameH: number,
  animations: SheetAnimation[],
): { errors: string[]; notes: string[] } {
  const errors: string[] = [];
  const notes: string[] = [];
  if (width > SHEET_LIMITS.maxImage || height > SHEET_LIMITS.maxImage)
    errors.push(`The picture is ${width} × ${height} pixels; sprite sheets can be up to ${SHEET_LIMITS.maxImage} pixels across.`);
  if (frameW > width || frameH > height) errors.push('One frame is bigger than the whole picture.');
  const { cols, rows, count } = sheetGrid(width, height, { frameW, frameH });
  if (count > SHEET_LIMITS.maxFrames) errors.push(`That makes ${count} frames; a sheet can have up to ${SHEET_LIMITS.maxFrames}. Use a bigger frame size.`);
  if (count >= 1 && (width % frameW || height % frameH))
    notes.push(
      `The frames do not fill the picture exactly: ${width - cols * frameW} pixels on the right and ${height - rows * frameH} at the bottom are left out.`,
    );
  if (!animations.length) errors.push('Add at least one animation.');
  const names = new Set<string>();
  for (const a of animations) {
    const n = a.name.trim();
    if (!n) errors.push('Every animation needs a name.');
    else if (names.has(n)) errors.push(`Two animations are called "${n}".`);
    names.add(n);
    if (!a.frames.length) errors.push(`"${n || 'An animation'}" has no frames yet: click frames in the picture to add them.`);
    if (a.frames.some((f) => f >= count)) errors.push(`"${n}" uses frames that are not in the picture at this frame size.`);
  }
  return { errors, notes };
}

export function SpriteSheetDialog({
  assetId,
  source,
  name: startName,
  sheet: given,
}: {
  assetId?: string;
  source?: HTMLCanvasElement;
  name?: string;
  sheet?: SpriteSheet;
}) {
  const asset = useEditor((s) => (assetId ? s.project?.assets.find((a) => a.id === assetId) : undefined));
  const img = useMemo(() => source ?? (assetId ? store.artImage(assetId) : null), [source, assetId]);
  const guess = useMemo(() => (img ? guessFrameSize(img.width, img.height) : { frameW: 32, frameH: 32 }), [img]);
  const [name, setName] = useState(asset?.name ?? startName ?? 'My sprite sheet');
  const [frameW, setFrameW] = useState(asset?.sheet?.frameW ?? given?.frameW ?? guess.frameW);
  const [frameH, setFrameH] = useState(asset?.sheet?.frameH ?? given?.frameH ?? guess.frameH);
  const [anims, setAnims] = useState<SheetAnimation[]>(() =>
    structuredClone(asset?.sheet?.animations ?? given?.animations ?? [{ name: 'idle', frames: [], fps: 8, loop: true }]),
  );
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [saving, setSaving] = useState(false);
  // The setup as the window opened: with anything changed, Esc, Cancel, a click outside and closing the tab ask first.
  const setup = JSON.stringify({ name, frameW, frameH, anims });
  const [firstSetup] = useState(setup);
  const me = useEditor((s) => (s.dialog?.kind === 'sprite-sheet' ? s.dialog : s.dialogBehind?.kind === 'sprite-sheet' ? s.dialogBehind : null));
  const guard = useCloseGuard(setup !== firstSetup, () => (me ? store.closeDialogIf(me) : store.closeDialog()));
  const gridRef = useRef<HTMLCanvasElement>(null);
  const previewRef = useRef<HTMLCanvasElement>(null);

  const w = img?.width ?? 1;
  const h = img?.height ?? 1;
  const { cols, rows, count } = sheetGrid(w, h, { frameW, frameH });
  // A new picture with a solid background colour (found by Find frames and directions) can be saved with that colour
  // see-through; only a picture not saved yet (a sheet already in your files keeps its picture).
  const [seeThrough, setSeeThrough] = useState<{ canvas: HTMLCanvasElement; share: number } | null>(null);
  const [useSeeThrough, setUseSeeThrough] = useState(true);
  const pic = seeThrough && useSeeThrough ? seeThrough.canvas : img;
  const empty = useMemo(
    () => (img && count <= SHEET_LIMITS.maxFrames * 4 ? emptyFrames(img, { frameW, frameH }) : new Set<number>()),
    [img, frameW, frameH, count],
  );
  const scale = Math.max(0.25, Math.min(8, VIEW_W / w, VIEW_H / h));
  const shown = scale >= 1 ? Math.floor(scale) : scale;
  const anim = anims[Math.min(active, anims.length - 1)];
  const { errors, notes } = sheetProblems(w, h, frameW, frameH, anims);

  const updateAnim = (patch: Partial<SheetAnimation>) => setAnims((list) => list.map((a, i) => (i === active ? { ...a, ...patch } : a)));
  const setFrames = (frames: number[]) => updateAnim({ frames: frames.slice(0, SHEET_LIMITS.maxFrames) });

  // The picture with its grid: frames in the animation show their place in it.
  useEffect(() => {
    const c = gridRef.current;
    if (!c || !img) return;
    c.width = Math.round(w * shown);
    c.height = Math.round(h * shown);
    const g = ctx2d(c);
    g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, c.width, c.height);
    g.drawImage(pic ?? img, 0, 0, c.width, c.height);
    if (count > SHEET_LIMITS.maxFrames * 4) return;
    const order = new Map<number, number[]>();
    anim?.frames.forEach((f, i) => order.set(f, [...(order.get(f) ?? []), i + 1]));
    g.font = `600 ${Math.max(10, Math.min(16, frameW * shown * 0.28))}px system-ui, sans-serif`;
    g.textBaseline = 'top';
    for (let n = 0; n < count; n++) {
      const [x, y, fw, fh] = frameRect({ frameW, frameH }, cols, n).map((v) => v * shown);
      const used = order.get(n);
      if (empty.has(n)) {
        g.fillStyle = 'rgba(0,0,0,0.35)';
        g.fillRect(x, y, fw, fh);
      }
      if (used) {
        g.fillStyle = 'rgba(255, 170, 60, 0.22)';
        g.fillRect(x, y, fw, fh);
        g.strokeStyle = '#ffaa3c';
        g.lineWidth = 2;
        g.strokeRect(x + 1, y + 1, fw - 2, fh - 2);
        const label = used.join(',');
        const tw = g.measureText(label).width + 6;
        g.fillStyle = '#ffaa3c';
        g.fillRect(x + 2, y + 2, tw, 16);
        g.fillStyle = '#16120c';
        g.fillText(label, x + 5, y + 4);
      } else {
        g.strokeStyle = 'rgba(255,255,255,0.28)';
        g.lineWidth = 1;
        g.strokeRect(x + 0.5, y + 0.5, fw - 1, fh - 1);
      }
    }
  }, [img, pic, w, h, shown, frameW, frameH, cols, count, anim, empty]);

  // The animation playing at its own speed.
  useEffect(() => {
    const c = previewRef.current;
    if (!c || !img || !anim?.frames.length) {
      if (c) ctx2d(c).clearRect(0, 0, c.width, c.height);
      return;
    }
    const g = ctx2d(c);
    g.imageSmoothingEnabled = false;
    const start = performance.now();
    let raf = 0;
    const draw = () => {
      const t = playing ? (performance.now() - start) / 1000 : 0;
      const i = Math.floor(t * anim.fps);
      const n = anim.frames[anim.loop ? i % anim.frames.length : Math.min(i, anim.frames.length - 1)];
      const [x, y, fw, fh] = frameRect({ frameW, frameH }, Math.max(1, cols), n);
      const k = Math.min(c.width / fw, c.height / fh);
      g.clearRect(0, 0, c.width, c.height);
      g.drawImage(pic ?? img, x, y, fw, fh, (c.width - fw * k) / 2, c.height - fh * k, fw * k, fh * k);
      c.dataset.frame = String(n);
      raf = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [img, pic, anim, playing, frameW, frameH, cols]);

  if (!img) {
    return (
      <Modal title="Sprite sheet" onClose={() => store.closeDialog()} testId="sprite-sheet">
        <p>This picture is not loaded yet. Close this window and try again in a moment.</p>
      </Modal>
    );
  }

  const clickGrid = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * w;
    const py = ((e.clientY - r.top) / r.height) * h;
    const cx = Math.floor(px / frameW);
    const cy = Math.floor(py / frameH);
    if (cx < 0 || cy < 0 || cx >= cols || cy >= rows || !anim) return;
    const n = cy * cols + cx;
    // Shift-click (or right-click) takes the frame's last use back out.
    if (e.shiftKey || e.button === 2) {
      const i = anim.frames.lastIndexOf(n);
      if (i >= 0) setFrames(anim.frames.filter((_, k) => k !== i));
      return;
    }
    setFrames([...anim.frames, n]);
  };
  const move = (i: number, d: -1 | 1) => {
    const f = [...anim.frames];
    const j = i + d;
    if (j < 0 || j >= f.length) return;
    [f[i], f[j]] = [f[j], f[i]];
    setFrames(f);
  };
  // What "Find frames and directions" read from the picture, the names given to what it found, and the setup before it.
  const [reading, setReading] = useState<SheetReading | null>(null);
  const [readNames, setReadNames] = useState<string[]>([]);
  const [readNotes, setReadNotes] = useState<string[]>([]);
  const [before, setBefore] = useState<{ frameW: number; frameH: number; anims: SheetAnimation[] } | null>(null);
  const applyReading = (r: SheetReading, names: string[]) => {
    const out = sheetAnimations(r, names, anim?.fps ?? 8, anim?.loop ?? true);
    setReading(r);
    setReadNames(names);
    setReadNotes(out.notes);
    setFrameW(r.frameW);
    setFrameH(r.frameH);
    if (out.animations.length) {
      setAnims(out.animations);
      setActive(0);
    }
  };
  const findFrames = () => {
    if (!img) return;
    const picture = fromCanvas(img);
    const r = readSheet(picture);
    if (source && !seeThrough) {
      const keyed = withoutBackground(picture);
      let n = 0;
      for (let i = 3; i < keyed.data.length; i += 4) if (keyed.data[i] !== picture.data[i]) n++;
      if (n) setSeeThrough({ canvas: toCanvas(keyed), share: n / (picture.width * picture.height) });
    }
    if (!before) setBefore({ frameW, frameH, anims: structuredClone(anims) });
    const named = anims.filter((a) => a.frames.length).map((a) => a.name);
    const names =
      r.mode === 'directions'
        ? Array.from({ length: Math.ceil(r.lines.length / r.block) }, (_, b) => (b === 0 ? 'walk' : `anim${b + 1}`))
        : r.lines.map((_, i) => named[i] ?? (i === 0 ? (anims[0]?.name ?? 'idle') : `anim${i + 1}`));
    applyReading(r, names);
  };
  const setRole = (i: number, role: LineRole) => reading && applyReading({ ...reading, roles: reading.roles.map((x, k) => (k === i ? role : x)) }, readNames);
  const setMode = (mode: SheetReading['mode']) => {
    if (!reading || mode === reading.mode) return;
    const n = reading.lines.length;
    if (mode === 'animations')
      return applyReading(
        { ...reading, mode, block: 1 },
        reading.lines.map((_, i) => (i === 0 ? 'idle' : `anim${i + 1}`)),
      );
    const block = reading.block > 1 ? reading.block : n;
    const roles: LineRole[] =
      reading.block > 1
        ? reading.roles
        : n === 3
          ? ['front', 'side', 'back']
          : n === 5
            ? [...SHEET_VIEWS]
            : reading.lines.map((_, i) => (i === 0 ? 'front' : 'skip'));
    applyReading(
      { ...reading, mode, block, roles },
      Array.from({ length: Math.ceil(n / block) }, (_, b) => (b === 0 ? 'walk' : `anim${b + 1}`)),
    );
  };
  // A frame size changed by hand no longer fits what was read: the reading goes (Put back stays).
  useEffect(() => {
    if (reading && (frameW !== reading.frameW || frameH !== reading.frameH)) setReading(null);
  }, [frameW, frameH, reading]);
  const putBack = () => {
    if (!before) return;
    setFrameW(before.frameW);
    setFrameH(before.frameH);
    setAnims(before.anims);
    setActive(0);
    setReading(null);
    setBefore(null);
    setReadNotes([]);
    setSeeThrough(null);
  };

  const addAnim = () => {
    if (anims.length >= SHEET_LIMITS.maxAnimations) return;
    const used = new Set(anims.map((a) => a.name));
    const next = ANIMATION_NAMES.find((n) => !used.has(n)) ?? `animation ${anims.length + 1}`;
    setAnims([...anims, { name: next, frames: [], fps: 8, loop: next !== 'death' && next !== 'fire' }]);
    setActive(anims.length);
  };
  const removeAnim = (i: number) => {
    setAnims(anims.filter((_, k) => k !== i));
    setActive(Math.max(0, Math.min(active, anims.length - 2)));
  };
  const save = async () => {
    if (errors.length || saving) return;
    const mine = store.getState().dialog;
    setSaving(true);
    const sheet: SpriteSheet = { frameW, frameH, animations: anims.map((a) => ({ ...a, name: a.name.trim() })) };
    const id = await store.saveSheet({ id: assetId, name, canvas: source && seeThrough && useSeeThrough ? seeThrough.canvas : source, sheet });
    setSaving(false);
    // Only this window, if it is still open: never one opened while the work was going on.
    if (id) store.closeDialogIf(mine);
  };

  return (
    <Modal
      title={assetId ? `Sprite sheet: ${asset?.name ?? ''}` : 'New sprite sheet'}
      wide
      onClose={guard.request}
      testId="sprite-sheet"
      footer={
        guard.asking ? (
          <CloseQuestion
            message={errors.length ? `This sprite sheet is not saved, and cannot be yet: ${errors[0]}` : 'This sprite sheet is not saved to the project.'}
            keepLabel="Keep setting up"
            testId="sheet"
            canSave={!errors.length && !saving}
            onKeep={guard.keep}
            onDiscard={() => (me ? store.closeDialogIf(me) : store.closeDialog())}
            onSave={() => void save()}
          />
        ) : (
          <>
            <button className="btn" onClick={guard.request} data-testid="sheet-cancel">
              Cancel
            </button>
            <button className="btn btn-primary" data-testid="sheet-save" disabled={errors.length > 0 || saving} onClick={() => void save()}>
              Save sprite sheet
            </button>
          </>
        )
      }
    >
      <div className="sheet-layout">
        <div className="sheet-left">
          <div className="sheet-view">
            <canvas
              ref={gridRef}
              className="sheet-grid"
              data-testid="sheet-grid"
              onMouseDown={(e) => e.button !== 1 && clickGrid(e)}
              onContextMenu={(e) => e.preventDefault()}
              style={{ width: Math.round(w * shown), height: Math.round(h * shown) }}
            />
          </div>
          <p className="panel-note">
            Click frames in the order they play. Shift-click or right-click takes one out. Darker frames are empty. {w} × {h} pixels: {cols} × {rows} = {count}{' '}
            frames.
          </p>
        </div>
        <div className="sheet-right">
          <Field label="Name">
            <input className="text-input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} data-testid="sheet-name" />
          </Field>
          <Field label="Frame width" hint="How wide one frame is, in pixels">
            <Stepper
              value={frameW}
              min={SHEET_LIMITS.minFrame}
              max={Math.min(SHEET_LIMITS.maxFrame, w)}
              onChange={setFrameW}
              testId="sheet-frame-w"
              suffix="px"
            />
          </Field>
          <Field label="Frame height" hint="How tall one frame is, in pixels">
            <Stepper
              value={frameH}
              min={SHEET_LIMITS.minFrame}
              max={Math.min(SHEET_LIMITS.maxFrame, h)}
              onChange={setFrameH}
              testId="sheet-frame-h"
              suffix="px"
            />
          </Field>
          <button
            className="mini-btn"
            data-tip="Guess the frame size from the picture"
            onClick={() => {
              setFrameW(guess.frameW);
              setFrameH(guess.frameH);
            }}
          >
            <Wand2 size={13} /> Guess frame size
          </button>
          <button
            className="mini-btn"
            data-tip="Read the picture: the frame size from the gaps between drawings, and which rows are the sides a character is seen from (left- and right-facing rows are mirror images)"
            onClick={findFrames}
            disabled={!img}
            data-testid="sheet-find"
          >
            <ScanSearch size={13} /> Find frames and directions
          </button>
          {reading && (
            <div className="sheet-reading" data-testid="sheet-reading" style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
              <p className="panel-note" data-testid="sheet-reading-notes" style={{ margin: 0 }}>
                {[...reading.notes, ...readNotes].join(' ')}
              </p>
              <Segmented
                value={reading.mode}
                options={[
                  { value: 'directions', label: `Each ${reading.across ? 'row' : 'column'} is a side` },
                  { value: 'animations', label: 'Each is an animation' },
                ]}
                onChange={setMode}
                testId="sheet-reading-mode"
              />
              {reading.mode === 'directions' &&
                readNames.map((n, b) => (
                  <label key={b} className="panel-note" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {readNames.length > 1 ? `Animation ${b + 1}` : 'Animation'}
                    <input
                      className="text-input"
                      list="sheet-anim-names"
                      value={n}
                      maxLength={24}
                      onChange={(e) =>
                        reading &&
                        applyReading(
                          reading,
                          readNames.map((x, k) => (k === b ? e.target.value.replace(/[^\w-]/g, '') : x)),
                        )
                      }
                      data-testid={`sheet-reading-name-${b}`}
                    />
                  </label>
                ))}
              {reading.lines.map((l, i) =>
                l.length ? (
                  <label key={i} className="panel-note" style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    <span style={{ whiteSpace: 'nowrap', minWidth: 76 }}>
                      {reading.across ? 'Row' : 'Column'} {i + 1} <small>({l.length})</small>
                    </span>
                    {reading.mode === 'directions' ? (
                      <select
                        className="select"
                        value={reading.roles[i]}
                        onChange={(e) => setRole(i, e.target.value as LineRole)}
                        data-testid={`sheet-reading-role-${i}`}
                      >
                        {SHEET_VIEWS.map((v) => (
                          <option key={v} value={v}>
                            {v === 'side'
                              ? 'side (facing right)'
                              : v === 'front-side'
                                ? 'front-side (facing right)'
                                : v === 'back-side'
                                  ? 'back-side (facing right)'
                                  : v}
                          </option>
                        ))}
                        <option value="mirror">the other side (left out: the game mirrors)</option>
                        <option value="skip">not used</option>
                      </select>
                    ) : (
                      <input
                        className="text-input"
                        list="sheet-anim-names"
                        value={readNames[i] ?? ''}
                        maxLength={24}
                        onChange={(e) =>
                          reading &&
                          applyReading(
                            reading,
                            reading.lines.map((_, k) => (k === i ? e.target.value.replace(/[^\w-]/g, '') : (readNames[k] ?? ''))),
                          )
                        }
                        data-testid={`sheet-reading-name-${i}`}
                      />
                    )}
                  </label>
                ) : null,
              )}
            </div>
          )}
          {seeThrough && (
            <Toggle
              checked={useSeeThrough}
              onChange={setUseSeeThrough}
              label={`Make its background colour see-through (${Math.round(seeThrough.share * 100)}% of the picture)`}
              testId="sheet-see-through"
            />
          )}
          {before && (
            <button className="mini-btn" onClick={putBack} data-testid="sheet-reading-undo" data-tip="The frame size and animations as they were before">
              <Undo2 size={13} /> Put back what was here
            </button>
          )}

          <h4 className="sheet-head">Animations</h4>
          <div className="sheet-anims" role="tablist">
            {anims.map((a, i) => (
              <button
                key={i}
                role="tab"
                aria-selected={i === active}
                className={`sheet-anim${i === active ? ' on' : ''}`}
                data-testid={`sheet-anim-${i}`}
                onClick={() => setActive(i)}
              >
                {a.name || '(no name)'} <small>{a.frames.length}</small>
              </button>
            ))}
            <button
              className="sheet-anim add"
              data-testid="sheet-add-anim"
              disabled={anims.length >= SHEET_LIMITS.maxAnimations}
              onClick={addAnim}
              aria-label="Add an animation"
              data-tip="Add an animation"
            >
              <Plus size={13} />
            </button>
          </div>
          {anim && (
            <div className="sheet-anim-edit">
              <Field label="Name" hint="Enemies use walk, attack, pain and death; weapons in hand use idle and fire; objects and decorations use idle">
                <input
                  className="text-input"
                  list="sheet-anim-names"
                  value={anim.name}
                  maxLength={24}
                  onChange={(e) => updateAnim({ name: e.target.value })}
                  data-testid="sheet-anim-name"
                />
                <datalist id="sheet-anim-names">
                  {ANIMATION_NAMES.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </Field>
              <Field label="Speed" hint="Frames per second">
                <Stepper
                  value={anim.fps}
                  min={SHEET_LIMITS.fps[0]}
                  max={SHEET_LIMITS.fps[1]}
                  onChange={(fps) => updateAnim({ fps })}
                  testId="sheet-fps"
                  suffix="/s"
                />
              </Field>
              <Field label="Repeat" plain>
                <Toggle
                  checked={anim.loop}
                  onChange={(loop) => updateAnim({ loop })}
                  label={anim.loop ? 'Plays again and again' : 'Plays once, stops on the last frame'}
                  testId="sheet-loop"
                />
              </Field>
              <div className="sheet-frames" data-testid="sheet-frames">
                {anim.frames.length === 0 && <span className="muted">No frames yet.</span>}
                {anim.frames.map((f, i) => (
                  <span key={i} className="sheet-frame-chip" data-testid={`sheet-chip-${i}`}>
                    <button className="icon-btn" aria-label="Earlier" onClick={() => move(i, -1)} disabled={i === 0}>
                      <ArrowLeft size={11} />
                    </button>
                    {f}
                    <button className="icon-btn" aria-label="Later" onClick={() => move(i, 1)} disabled={i === anim.frames.length - 1}>
                      <ArrowRight size={11} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label="Take out"
                      data-testid={`sheet-chip-remove-${i}`}
                      onClick={() => setFrames(anim.frames.filter((_, k) => k !== i))}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
              </div>
              <div className="btn-row">
                <button
                  className="mini-btn"
                  data-testid="sheet-add-all"
                  data-tip="Add every frame that has something drawn in it, left to right, top to bottom"
                  onClick={() => setFrames([...anim.frames, ...Array.from({ length: count }, (_, n) => n).filter((n) => !empty.has(n))])}
                >
                  <Plus size={13} /> Add all frames
                </button>
                <button className="mini-btn" onClick={() => setFrames([])} disabled={!anim.frames.length}>
                  <X size={13} /> Clear
                </button>
                <button className="mini-btn danger" onClick={() => removeAnim(active)} disabled={anims.length <= 1} data-testid="sheet-remove-anim">
                  <Trash2 size={13} /> Remove animation
                </button>
              </div>
              <div className="sheet-preview-row">
                <canvas ref={previewRef} className="sheet-preview" width={128} height={128} data-testid="sheet-preview" />
                <button className="btn btn-small" onClick={() => setPlaying(!playing)} data-testid="sheet-play">
                  {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play'}
                </button>
              </div>
            </div>
          )}
          {(errors.length > 0 || notes.length > 0) && (
            <ul className="sheet-problems" data-testid="sheet-problems">
              {errors.map((e) => (
                <li key={e} className="error">
                  {e}
                </li>
              ))}
              {notes.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Modal>
  );
}
