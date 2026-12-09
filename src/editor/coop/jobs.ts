/**
 * A controller's jobs at the crosshair (the middle of the picture), done through the 3D view's own Build mode
 * (view3d/build.ts), so they make the same changes, undo steps, messages and refusals as the mouse there. They act on
 * the editor's tool, brush and hand as they are now: building together lends them to a player first (session.ts).
 */
import type { Space } from '../../project/space';
import { store } from '../store';
import type { ViewCamera } from '../view3d/camera';
import { screenRay, type Pillar, type Ray } from '../view3d/pick';
import { view3d } from '../view3d/state';
import {
  aim,
  aimAs,
  cancel,
  click,
  copy,
  drawing,
  drawsWithDrag,
  drawTo,
  eraseAt,
  pickUp,
  remove,
  startDrawing,
  turn,
  type AimContext,
  type Target,
} from '../view3d/build';
import { nextItem, nextTool } from './items';

/** What a player builds in: their camera and picture. */
export interface BuildView {
  camera(): ViewCamera | null;
  /** The picture's map model and objects (what the crosshair can be on), as drawn now. */
  space(): Space | null;
  pillars(): readonly { id: string; floor: number; pillar: Pillar }[];
  /** The picture's size (CSS pixels). */
  size(): { w: number; h: number };
  /** Bring the picture up to date with the map now (a press must meet what is there, not what was a moment ago). */
  refresh(): void;
}

export const NO_KEYS = { shift: false, ctrl: false, alt: false };

/** The editor's own tool, brush, floor and hand now. */
export function editorContext(): AimContext {
  const s = store.getState();
  return { tool: s.tool, brush: s.brush, floorId: store.floor?.id ?? null, build: view3d.build };
}

/** The ray through the middle of the picture. */
export function centreRay(v: BuildView): Ray | null {
  const c = v.camera();
  if (!c) return null;
  const { w, h } = v.size();
  return screenRay(c, w / 2, h / 2, Math.max(1, w), Math.max(1, h));
}

/** What the crosshair is on, for this tool, brush, floor and hand (as the mouse pointer would be, in the middle). */
export function aimWith(v: BuildView, ctx: AimContext): Target | null {
  const level = store.level;
  const space = v.space();
  const ray = centreRay(v);
  if (!level || !space || !ray) return null;
  return aimAs(ctx, () => aim(level, space, ray, v.pillars()));
}

export type CrosshairJob = 'use' | 'erase' | 'grab' | 'copy' | 'turn' | 'cancel';

/**
 * A job at the crosshair with the editor's tool and hand. Returns true when a drag started (a room, painting): it goes
 * on with dragTo() each frame and ends with endDrawing().
 */
export function crosshairJob(job: CrosshairJob, v: BuildView): boolean {
  const ctx = editorContext();
  const held = view3d.build.held;
  switch (job) {
    case 'use': {
      if (ctx.tool === 'hand' && !held) {
        store.log('info', 'Build mode is off: press View + Y on the controller (or B on the keyboard) to build.', true);
        return false;
      }
      v.refresh();
      const t = aimWith(v, ctx);
      if (!t) return false;
      if (!held && drawsWithDrag(ctx.tool)) {
        startDrawing(t, NO_KEYS);
        return drawing();
      }
      click(t);
      v.refresh();
      return false;
    }
    case 'erase': {
      if (held) {
        // What is in hand: deleted (a copy is just let go).
        remove(null);
        v.refresh();
        return false;
      }
      v.refresh();
      const t = aimWith(v, { ...ctx, tool: 'erase' });
      if (t) eraseAt(t);
      v.refresh();
      return false;
    }
    case 'grab': {
      v.refresh();
      if (held) {
        const t = aimWith(v, ctx);
        if (t) click(t);
        v.refresh();
        return false;
      }
      const t = aimWith(v, { ...ctx, tool: 'select' });
      if (t?.kind === 'object' && t.id) pickUp(t.id);
      else store.log('info', 'Point the crosshair at an object to pick it up.', true);
      v.refresh();
      return false;
    }
    case 'copy': {
      v.refresh();
      copy(aimWith(v, { ...ctx, tool: 'select' }));
      return false;
    }
    case 'turn':
      turn(1);
      return false;
    case 'cancel':
      cancel();
      return false;
  }
}

/** A drag under way follows the crosshair. */
export function dragTo(v: BuildView): void {
  const level = store.level;
  const space = v.space();
  const ray = centreRay(v);
  if (level && space && ray && drawing()) drawTo(level, space, ray, NO_KEYS);
}

/** The editor's next or previous tool (in the 3D view, any tool but Grab is Build mode). */
export function stepTool(dir: 1 | -1): void {
  store.setTool(nextTool(store.getState().tool, dir));
}

/** The editor's next or previous item for its tool (an object, a texture), or a note that the tool has none. */
export function stepItem(dir: 1 | -1): void {
  const s = store.getState();
  const patch = nextItem(s.brush, s.tool, dir, s.project?.assets ?? [], s.options.fillLayer);
  if (patch) store.setBrush(patch);
  else store.log('info', 'This tool has nothing to choose: pick another tool with the D-pad left or right.', true);
}

/** Undo or redo (refused while someone is drawing: the drag is one change, not finished yet). */
export function history(redo: boolean): void {
  if (store.inStroke || drawing()) {
    store.log('info', 'Let go of the drag first, then undo.', true);
    return;
  }
  if (redo) store.redo();
  else store.undo();
}
