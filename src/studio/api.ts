/**
 * window.studio: draw in the Animation studio from a script (or an AI tool).
 * Every call works on the picture open in the studio, as the window does, and
 * is one step of undo. Frames and layers are counted from 0; when a call takes
 * `at`, it says which frame and layer (default: the ones selected in the window).
 * Colours are '#rrggbb' (or '#rrggbbaa'); '' is see-through (erases).
 *
 * Documented in docs/STUDIO_API.md.
 */
import { store } from '../editor/store';
import type { LookId, SpriteSheet } from '../project/media';
import { LOOKS } from '../project/media';
import * as D from './doc';
import { unpackColor } from './draw';
import { bytesBase64, dataUrlBytes } from './bytes';
import { editInStudio, openStudio, readSheet, sheetFiles, sheetJson } from './files';
import { studio } from './session';

type At = { frame?: number; layer?: number };

function where(at?: At): { d: D.StudioDoc; frame: number; layer: number } {
  const d = studio.need();
  if (store.getState().dialog?.kind !== 'studio') store.openDialog({ kind: 'studio' });
  return { d, frame: at?.frame ?? studio.frame, layer: at?.layer ?? studio.layer };
}

function edit<T>(at: At | undefined, fn: (d: D.StudioDoc, frame: number, layer: number) => T): T {
  const { frame, layer } = where(at);
  return studio.change((d) => fn(d, frame, layer));
}

function info() {
  const d = studio.need();
  return {
    name: d.name,
    kind: d.kind,
    w: d.w,
    h: d.h,
    frames: d.frameCount,
    frame: studio.frame,
    layer: studio.layer,
    layers: d.layers.map((l) => ({ name: l.name, visible: l.visible, opacity: l.opacity })),
    animations: d.animations.map((a) => ({ ...a, frames: a.frames.slice() })),
    palette: d.palette.slice(),
    assetId: studio.assetId,
    saved: !studio.dirty,
  };
}

export const studioApi = {
  /**
   * Open the studio on a new picture. kind: 'sprite' (an object: idle), 'enemy' (idle, walk,
   * attack, pain, death) or 'weapon' (idle, fire, reload, in hand); w, h: its size in pixels
   * (4 to 512; default 64 × 64, weapons 128 × 96). views (enemies): 'one' (front only), 'three'
   * (front, side, back) or 'eight'. Its frames start empty, already grouped into animations.
   */
  open(opts: { kind?: D.StudioKind; w?: number; h?: number; name?: string; views?: 'one' | 'three' | 'eight'; layers?: number } = {}) {
    openStudio(D.newDoc(opts));
    return info();
  },
  /** Open one of the project's sprites in the studio (with its layers if it was drawn here). */
  async edit(assetId: string) {
    await editInStudio(assetId);
    return info();
  },
  /** Open a sprite sheet: a PNG (data URL) and its description { frameW, frameH, animations }. */
  async openSheet(png: string, sheet?: SpriteSheet, name?: string) {
    openStudio(await readSheet(new Blob([dataUrlBytes(png).slice()], { type: 'image/png' }), sheet, name));
    return info();
  },
  /** The picture open now: size, frames, layers, animations, the frame and layer selected. */
  info,
  /** Choose the frame and layer the next calls draw on (and the window shows). */
  select(o: { frame?: number; layer?: number; animation?: string | null }) {
    studio.need();
    studio.select({ frame: o.frame, layer: o.layer, anim: o.animation });
    return info();
  },
  /** Set one pixel. */
  setPixel(x: number, y: number, color: string, at?: At): number {
    return edit(at, (d, f, l) => D.paint(d, l, f, [[Math.round(x), Math.round(y)]], color));
  },
  /** The colour of one pixel of a layer ('' when see-through). layer -1: what you see, every layer. */
  getPixel(x: number, y: number, at?: At): string {
    const { d, frame, layer } = where(at);
    if (layer < 0) return x >= 0 && y >= 0 && x < d.w && y < d.h ? unpackColor(D.flatten(d, frame)[y * d.w + x]) : '';
    return unpackColor(D.pixelAt(d, layer, frame, x, y));
  },
  /**
   * Paint rows of colours with their top left corner at (x, y): rows[0] is the top row.
   * '' (or null) leaves a pixel as it is; use erase() to clear.
   */
  pixels(rows: (string | null)[][], x = 0, y = 0, at?: At): number {
    return edit(at, (d, f, l) => {
      let n = 0;
      rows.forEach((row, ry) =>
        row.forEach((c, rx) => {
          if (c) n += D.paint(d, l, f, [[x + rx, y + ry]], c);
        }),
      );
      return n;
    });
  },
  line(x0: number, y0: number, x1: number, y1: number, color: string, at?: At): number {
    return edit(at, (d, f, l) => D.drawLine(d, l, f, x0, y0, x1, y1, color));
  },
  rect(x0: number, y0: number, x1: number, y1: number, color: string, opts: At & { filled?: boolean } = {}): number {
    return edit(opts, (d, f, l) => D.drawRect(d, l, f, x0, y0, x1, y1, color, opts.filled));
  },
  ellipse(x0: number, y0: number, x1: number, y1: number, color: string, opts: At & { filled?: boolean } = {}): number {
    return edit(opts, (d, f, l) => D.drawEllipse(d, l, f, x0, y0, x1, y1, color, opts.filled));
  },
  /** Fill the area of one colour touching (x, y), like the paint bucket. */
  fill(x: number, y: number, color: string, at?: At): number {
    return edit(at, (d, f, l) => D.fillAt(d, l, f, x, y, color));
  },
  /** Make pixels see-through: a rectangle, or the whole layer in that frame. */
  erase(rect?: { x: number; y: number; w: number; h: number }, at?: At): void {
    edit(at, (d, f, l) => {
      if (rect) D.drawRect(d, l, f, rect.x, rect.y, rect.x + rect.w - 1, rect.y + rect.h - 1, '', true);
      else D.clearFrame(d, l, f);
    });
  },
  /** Move a layer's pixels (or a rectangle of them) by dx, dy. */
  move(dx: number, dy: number, rect?: { x: number; y: number; w: number; h: number }, at?: At): void {
    edit(at, (d, f, l) => D.movePixels(d, l, f, dx, dy, rect));
  },
  /** Mirror a frame left to right: one layer, or every layer with { layer: -1 }. */
  mirror(at?: At): void {
    edit(at, (d, f, l) => D.mirror(d, l, f));
  },
  /**
   * Add a frame after `after` (default: the selected frame), empty or a copy of frame `copyOf`.
   * With `animation`, it is also added to that animation (after `after` in it, or at its end).
   * Returns the new frame's number; the window moves to it.
   */
  addFrame(opts: { after?: number; copyOf?: number; animation?: string } = {}): number {
    where();
    return studio.change((d) => {
      const anim = opts.animation ? d.animations.find((a) => a.name === opts.animation) : undefined;
      if (opts.animation && !anim) throw new Error(`There is no animation "${opts.animation}". Make it with setAnimation("${opts.animation}", [frames]).`);
      const after = opts.after ?? (anim && anim.frames.length ? anim.frames[anim.frames.length - 1] : studio.frame);
      const at = D.addFrame(d, after, opts.copyOf);
      if (anim) {
        const i = anim.frames.indexOf(after >= at ? after + 1 : after);
        anim.frames.splice(i < 0 ? anim.frames.length : i + 1, 0, at);
      }
      studio.frame = at;
      return at;
    });
  },
  /** Copy every layer of frame `from` over frame `to`. */
  copyFrame(from: number, to: number): void {
    where();
    studio.change((d) => D.copyFrame(d, from, to));
  },
  deleteFrame(frame: number): void {
    where();
    studio.change((d) => D.deleteFrame(d, frame));
  },
  /** Move a frame to another place; animations keep showing the same pictures. */
  moveFrame(from: number, to: number): void {
    where();
    studio.change((d) => D.moveFrame(d, from, to));
  },
  /** Add a layer above the others (or at `at`). Returns its number. */
  addLayer(name?: string, at?: number): number {
    where();
    return studio.change((d) => (studio.layer = D.addLayer(d, name, at)));
  },
  setLayer(layer: number, patch: { name?: string; visible?: boolean; opacity?: number }): void {
    where();
    studio.change((d) => D.setLayer(d, layer, patch));
  },
  deleteLayer(layer: number): void {
    where();
    studio.change((d) => D.deleteLayer(d, layer));
  },
  mergeDown(layer: number): void {
    where();
    studio.change((d) => D.mergeDown(d, layer));
  },
  /**
   * Make or change an animation: its frames in the order they play, frames a second (1 to 30) and
   * whether it loops. Names the game uses: idle, walk, attack, pain, death (enemies; add -side,
   * -back, -front-side or -back-side for other views) and idle, fire, reload (weapons in hand).
   */
  setAnimation(name: string, frames: number[], opts: { fps?: number; loop?: boolean } = {}) {
    where();
    const a = studio.change((d) => D.setAnimation(d, name, frames, opts));
    return { ...a, frames: a.frames.slice() };
  },
  deleteAnimation(name: string): void {
    where();
    studio.change((d) => D.deleteAnimation(d, name));
  },
  /** The colours kept with the drawing; give a list to replace them. */
  palette(colors?: string[]): string[] {
    if (colors) {
      where();
      studio.change((d) => (d.palette = colors.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 64)));
    }
    return studio.need().palette.slice();
  },
  /** Change the picture's size; drawings stay centred and standing on the bottom edge. */
  resize(w: number, h: number): void {
    where();
    studio.change((d) => D.resizeDoc(d, w, h));
  },
  rename(name: string): void {
    where();
    studio.change((d) => (d.name = String(name).slice(0, 40) || d.name));
  },
  undo: () => studio.undo(),
  redo: () => studio.redo(),
  /**
   * The sprite sheet: the PNG as a data URL, its size, and its description in the exact format
   * the maker reads (docs/SPRITE_SHEETS.md). `json` is that description as text.
   */
  async exportSheet(): Promise<{ png: string; width: number; height: number; sheet: SpriteSheet; json: string }> {
    const d = studio.need();
    const f = await sheetFiles(d);
    return { png: `data:image/png;base64,${bytesBase64(f.png)}`, width: f.width, height: f.height, sheet: f.sheet, json: sheetJson(f.sheet) };
  },
  /**
   * Save it to the project's sprites (a new one, or the one it was opened from). useFor: also use
   * it as the look of an enemy, a weapon in hand or an object (e.g. 'enemy_zombie',
   * 'hand_pistol'; see looks()). Returns the sprite's id.
   */
  async save(opts: { useFor?: LookId; name?: string } = {}): Promise<string> {
    const d = studio.need();
    if (opts.name) d.name = opts.name.slice(0, 40);
    if (opts.useFor && !LOOKS.some((l) => l.id === opts.useFor))
      throw new Error(`"${opts.useFor}" is not something a sprite can be the look of. See studio.looks().`);
    const id = await store.saveStudio({ id: studio.assetId, doc: d });
    if (!id) throw new Error('The sprite could not be saved (see the message in the editor).');
    studio.saved(id);
    if (opts.useFor) store.setLook(opts.useFor, id);
    return id;
  },
  /** What a sprite can be the look of: enemies, weapons in hand and objects, with the animations each uses. */
  looks() {
    return LOOKS.map((l) => ({ id: l.id, name: l.name, group: l.group, animations: l.animations.slice() }));
  },
  /** Close the studio window (unsaved changes are dropped). */
  close(): void {
    studio.close();
    if (store.getState().dialog?.kind === 'studio') store.closeDialog();
  },
};

export type StudioApi = typeof studioApi;

declare global {
  interface Window {
    studio: StudioApi;
  }
}
