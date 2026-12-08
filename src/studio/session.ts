/**
 * The picture open in the Animation studio, shared by its window and by
 * window.studio (scripts and AI): the picture, the frame, layer and animation
 * being worked on, and undo. The window redraws whenever it changes.
 */
import { cloneDoc, docBytes, type StudioDoc } from './doc';

/** Undo keeps at most this many steps, and at most this many bytes of pictures. */
const UNDO_STEPS = 60;
const UNDO_BYTES = 160 * 1024 * 1024;

interface Snapshot {
  doc: StudioDoc;
  frame: number;
  layer: number;
}

class StudioSession {
  doc: StudioDoc | null = null;
  /** The project sprite being edited (null: a new one). */
  assetId: string | null = null;
  frame = 0;
  layer = 0;
  /** The animation shown in the timeline; null shows every frame. */
  anim: string | null = null;
  /** Changed since it was opened or saved. */
  dirty = false;
  version = 0;
  /** Which drawing is open: changes each time one is opened or closed (SAV-37: a slow import knows its drawing went). */
  opened = 0;
  private undoStack: Snapshot[] = [];
  private redoStack: Snapshot[] = [];
  private listeners = new Set<() => void>();

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;

  /** Tell the window to redraw. */
  touch(): void {
    this.version++;
    for (const fn of this.listeners) fn();
  }

  open(doc: StudioDoc, assetId: string | null = null): void {
    this.opened++;
    this.doc = doc;
    this.assetId = assetId;
    this.frame = 0;
    this.layer = Math.min(doc.layers.length - 1, doc.layers.length > 1 ? 1 : 0);
    this.anim = doc.animations.find((a) => a.frames.length)?.name ?? null;
    if (this.anim) this.frame = doc.animations.find((a) => a.name === this.anim)!.frames[0];
    this.dirty = false;
    this.undoStack = [];
    this.redoStack = [];
    this.touch();
  }

  close(): void {
    this.opened++;
    this.doc = null;
    this.assetId = null;
    this.undoStack = [];
    this.redoStack = [];
    this.touch();
  }

  need(): StudioDoc {
    if (!this.doc) throw new Error('No picture is open in the Animation studio. Call studio.open({ kind: "enemy" }) first.');
    return this.doc;
  }

  /** Keep the picture as it is now, so the next change can be undone. */
  snapshot(): void {
    const d = this.need();
    this.undoStack.push({ doc: cloneDoc(d), frame: this.frame, layer: this.layer });
    let bytes = 0;
    for (const s of this.undoStack) bytes += docBytes(s.doc);
    while (this.undoStack.length > UNDO_STEPS || (this.undoStack.length > 3 && bytes > UNDO_BYTES)) bytes -= docBytes(this.undoStack.shift()!.doc);
    this.redoStack = [];
    this.dirty = true;
  }

  /** One undoable change. */
  change<T>(fn: (d: StudioDoc) => T): T {
    const d = this.need();
    this.snapshot();
    try {
      return fn(d);
    } finally {
      this.clamp();
      this.touch();
    }
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  undo(): boolean {
    const s = this.undoStack.pop();
    if (!s || !this.doc) return false;
    this.redoStack.push({ doc: this.doc, frame: this.frame, layer: this.layer });
    this.restore(s);
    return true;
  }

  redo(): boolean {
    const s = this.redoStack.pop();
    if (!s || !this.doc) return false;
    this.undoStack.push({ doc: this.doc, frame: this.frame, layer: this.layer });
    this.restore(s);
    return true;
  }

  private restore(s: Snapshot): void {
    this.doc = s.doc;
    this.frame = s.frame;
    this.layer = s.layer;
    this.dirty = true;
    this.clamp();
    this.touch();
  }

  /** Keep the frame, layer and animation pointing at things that exist. */
  clamp(): void {
    const d = this.doc;
    if (!d) return;
    this.frame = Math.max(0, Math.min(d.frameCount - 1, this.frame));
    this.layer = Math.max(0, Math.min(d.layers.length - 1, this.layer));
    if (this.anim && !d.animations.some((a) => a.name === this.anim)) this.anim = null;
  }

  /** The frames the timeline shows: those of the chosen animation, or every frame. */
  shown(): number[] {
    const d = this.doc;
    if (!d) return [];
    const a = this.anim ? d.animations.find((x) => x.name === this.anim) : null;
    return a ? a.frames : Array.from({ length: d.frameCount }, (_, i) => i);
  }

  select(o: { frame?: number; layer?: number; anim?: string | null }): void {
    const d = this.need();
    if (o.anim !== undefined) {
      this.anim = o.anim && d.animations.some((a) => a.name === o.anim) ? o.anim : null;
      const shown = this.shown();
      if (shown.length && !shown.includes(this.frame)) this.frame = shown[0];
    }
    if (o.frame !== undefined) this.frame = o.frame;
    if (o.layer !== undefined) this.layer = o.layer;
    this.clamp();
    this.touch();
  }

  saved(assetId: string): void {
    this.assetId = assetId;
    this.dirty = false;
    this.touch();
  }
}

export const studio = new StudioSession();
