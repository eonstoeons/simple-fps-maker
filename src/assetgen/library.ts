/**
 * Approved results into the project's library: the kind and list each goes in, names that never clash with an existing
 * asset (nothing is ever overwritten), look-alike warnings, and the record of how it was made.
 */
import type { AssetGenInfo, AssetMeta } from '../project/types';
import type { SpriteSheet } from '../project/media';
import { hashDistance, lookHash, type RGBAImage } from './image';
import type { GenResult } from './generate';
import type { PlannedAsset } from './read';
import { framesToSheet } from './sheet';

export interface LibrarySave {
  name: string;
  kind: 'texture' | 'sprite' | 'sky';
  category?: 'wall' | 'floor' | 'ceiling';
  image: RGBAImage;
  sheet?: SpriteSheet;
  gen: AssetGenInfo;
}

/** A name not used by any asset of the project (or earlier in this batch): "Concrete", "Concrete 2"… */
export function uniqueName(name: string, taken: Set<string>): string {
  const base = name.trim().slice(0, 70) || 'Asset';
  let n = base;
  for (let k = 2; taken.has(n.toLowerCase()); k++) n = `${base} ${k}`;
  taken.add(n.toLowerCase());
  return n;
}

export function libraryKind(a: PlannedAsset): LibrarySave['kind'] {
  return a.item.output === 'texture' ? 'texture' : a.item.output === 'sky' ? 'sky' : 'sprite';
}

/** What to save for an approved result. */
export function saveFor(a: PlannedAsset, r: GenResult, name: string, collection: string, at = Date.now()): LibrarySave {
  const kind = libraryKind(a);
  const gen: AssetGenInfo = {
    route: r.route,
    item: a.item.id,
    at,
    ...(collection ? { collection } : {}),
    ...(r.provider ? { provider: r.provider } : {}),
    ...((r.prompt ?? a.words) ? { prompt: (r.prompt ?? a.words).slice(0, 600) } : {}),
    ...(r.character ? { character: r.character } : {}),
  };
  if (r.frames.length > 1 || a.item.output === 'enemy' || a.item.output === 'weapon') {
    const { image, sheet } = framesToSheet(r.frames, r.animations);
    return { name, kind: 'sprite', image, sheet, gen };
  }
  return { name, kind, ...(kind === 'texture' ? { category: a.surface ?? a.item.surface ?? 'wall' } : {}), image: r.frames[0], gen };
}

/** Results that look almost the same as one already in the project or earlier in the batch: index → the other's name. */
export function lookAlikes(results: { image: RGBAImage; name: string }[], existing: { image: RGBAImage; name: string }[], maxBits = 3): Map<number, string> {
  const out = new Map<number, string>();
  const known = existing.map((e) => ({ h: lookHash(e.image), name: e.name }));
  results.forEach((r, i) => {
    const h = lookHash(r.image);
    const same = known.find((k) => hashDistance(k.h, h) <= maxBits);
    if (same) out.set(i, same.name);
    known.push({ h, name: r.name });
  });
  return out;
}

/** The project's assets the Asset Studio made, by collection (for "Collections"). */
export function collectionsOf(assets: readonly AssetMeta[]): Map<string, AssetMeta[]> {
  const m = new Map<string, AssetMeta[]>();
  for (const a of assets) {
    if (!a.gen) continue;
    const k = a.gen.collection ?? '(no collection)';
    m.set(k, [...(m.get(k) ?? []), a]);
  }
  return m;
}
