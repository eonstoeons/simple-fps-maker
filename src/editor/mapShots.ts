/**
 * Automatic map pictures for the game's map cards (spec 1 §6.7): a still from the player start, drawn with the game's
 * own renderer through the 3D view's Preview (src/editor/view3d/preview.ts), as a small JPEG. They are made when a
 * game is played from the title screen, tested in multiplayer or exported, for maps without a picture of their own,
 * and kept per map object (maps never change in place, so an edited map gets a new picture). They are not saved
 * with the project: only the game copies carry them (Level.shot).
 */
import { findPlayerStart } from '../project/maps';
import type { AssetMeta, Level, Project } from '../project/types';
import { cameraAtCell, overviewCamera } from './view3d/camera';
import { Preview } from './view3d/preview';

const cache = new WeakMap<Level, string | null>();
const SHOT_W = 384;
const SHOT_H = 216;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** One picture at a time (each needs its own graphics context for a moment). */
let queue: Promise<unknown> = Promise.resolve();

async function draw(level: Level, assets: readonly AssetMeta[]): Promise<string | null> {
  const canvas = document.createElement('canvas');
  canvas.width = SHOT_W;
  canvas.height = SHOT_H;
  let pv: Preview;
  try {
    pv = new Preview(canvas);
  } catch {
    return null;
  }
  try {
    let loaded = 0;
    pv.onPictures = () => loaded++;
    pv.build(level, assets);
    // Pictures still loading come in over the next moments: build again until nothing new comes.
    for (let i = 0; i < 12; i++) {
      await wait(i < 2 ? 120 : 200);
      if (loaded) {
        loaded = 0;
        pv.build(level, assets);
      } else if (i >= 1) break;
    }
    pv.build(level, assets);
    const start = findPlayerStart(level);
    const cam = start
      ? cameraAtCell(start.floor, Math.floor(start.thing.x), Math.floor(start.thing.y), { yaw: (start.thing.angle * Math.PI) / 180, pitch: -0.05 })
      : overviewCamera(level);
    pv.render(cam);
    const url = canvas.toDataURL('image/jpeg', 0.72);
    return url.startsWith('data:image/jpeg') ? url : null;
  } catch {
    return null;
  } finally {
    pv.dispose();
  }
}

/** The automatic picture of a map (null: it cannot be drawn here, e.g. no graphics card). */
export function mapShot(level: Level, assets: readonly AssetMeta[]): Promise<string | null> {
  if (cache.has(level)) return Promise.resolve(cache.get(level)!);
  const job = queue.then(async () => {
    if (cache.has(level)) return cache.get(level)!;
    const url = await draw(level, assets);
    cache.set(level, url);
    return url;
  });
  queue = job.catch(() => null);
  return job;
}

/** The picture already made for this map, if any (no drawing). */
export const cachedShot = (level: Level): string | null => cache.get(level) ?? null;

/** A copy of the project whose maps without a picture of their own carry their automatic picture. */
export async function withMapShots(project: Project): Promise<Project> {
  const levels: Level[] = [];
  for (const l of project.levels) {
    if (l.picture) {
      levels.push(l);
      continue;
    }
    const shot = await mapShot(l, project.assets);
    levels.push(shot ? { ...l, shot } : l);
  }
  return { ...project, levels };
}
