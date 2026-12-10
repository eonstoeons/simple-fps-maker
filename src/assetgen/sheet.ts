/**
 * Frames to the maker's sprite-sheet format (the grid the Animation studio saves: SHEET_COLS frames a row, every
 * animation a list of frame numbers), and back.
 */
import type { SpriteSheet } from '../project/media';
import { SHEET_COLS } from '../studio/sheet';
import { blank, type RGBAImage } from './image';

export interface FrameAnimation {
  name: string;
  from: number;
  to: number;
  fps: number;
  loop: boolean;
}

/** Pack frames (all one size) on the grid, with their animations (default: one looping 'idle' over every frame). */
export function framesToSheet(frames: RGBAImage[], animations?: FrameAnimation[]): { image: RGBAImage; sheet: SpriteSheet } {
  if (!frames.length) throw new Error('No frames.');
  const fw = frames[0].width;
  const fh = frames[0].height;
  const cols = Math.min(SHEET_COLS, frames.length);
  const rows = Math.ceil(frames.length / cols);
  const image = blank(cols * fw, rows * fh);
  frames.forEach((f, k) => {
    if (f.width !== fw || f.height !== fh) throw new Error('The frames are not all the same size.');
    const ox = (k % cols) * fw;
    const oy = Math.floor(k / cols) * fh;
    for (let y = 0; y < fh; y++) image.data.set(f.data.subarray(y * fw * 4, (y + 1) * fw * 4), ((oy + y) * image.width + ox) * 4);
  });
  const anims = (animations?.length ? animations : [{ name: 'idle', from: 0, to: frames.length - 1, fps: 8, loop: true }]).map((a) => {
    const list: number[] = [];
    for (let i = Math.max(0, a.from); i <= Math.min(frames.length - 1, a.to); i++) list.push(i);
    return { name: a.name, frames: list.length ? list : [0], fps: Math.max(1, Math.min(30, Math.round(a.fps))), loop: a.loop };
  });
  return { image, sheet: { frameW: fw, frameH: fh, animations: anims } };
}

/** Cut a sheet picture back into its frames (row by row). */
export function sheetToFrames(image: RGBAImage, frameW: number, frameH: number, count?: number): RGBAImage[] {
  const cols = Math.max(1, Math.floor(image.width / frameW));
  const rows = Math.max(1, Math.floor(image.height / frameH));
  const n = Math.min(count ?? cols * rows, cols * rows);
  const out: RGBAImage[] = [];
  for (let k = 0; k < n; k++) {
    const f = blank(frameW, frameH);
    const ox = (k % cols) * frameW;
    const oy = Math.floor(k / cols) * frameH;
    for (let y = 0; y < frameH; y++) f.data.set(image.data.subarray(((oy + y) * image.width + ox) * 4, ((oy + y) * image.width + ox + frameW) * 4), y * frameW * 4);
    out.push(f);
  }
  return out;
}
