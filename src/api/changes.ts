/**
 * A short record of what an sfm.batch changed: which maps and floors were
 * added or removed, how many cells were added, removed or changed (and where),
 * which objects were added, removed or changed, and what else (game settings,
 * story, pictures). sfm.changes() returns the last few.
 */
import type { Cell, Floor, Level, Project, Rect, Thing } from '../project/types';

export interface ThingNote {
  id: string;
  type: string;
  /** The cell it stands in. */
  x: number;
  y: number;
}

export interface FloorChange {
  map: string;
  mapName: string;
  floor: string;
  floorName: string;
  /** The whole floor was added or removed, or things on it changed. */
  status: 'added' | 'removed' | 'changed';
  /** Cells that became something (were empty space), became empty space, or changed otherwise. */
  cells: { added: number; removed: number; changed: number; area: Rect | null };
  things: { added: ThingNote[]; removed: ThingNote[]; changed: ThingNote[] };
}

export interface BatchRecord {
  label: string;
  /** When it ended (ISO time). */
  time: string;
  /** false: it threw, and everything it did was undone. */
  ok: boolean;
  error?: string;
  maps: { added: { id: string; name: string }[]; removed: { id: string; name: string }[] };
  floors: FloorChange[];
  /** Other parts that changed: 'game settings', 'story', 'pictures and sounds', 'episodes', 'campaigns', 'project name', and per map 'atmosphere of …', 'story of …'. */
  other: string[];
}

const note = (t: Thing): ThingNote => ({ id: t.id, type: t.type, x: Math.floor(t.x), y: Math.floor(t.y) });
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

function floorChange(level: Level, before: Floor | null, after: Floor | null): FloorChange | null {
  const base = {
    map: level.id,
    mapName: level.name,
    floor: (after ?? before)!.id,
    floorName: (after ?? before)!.name,
  };
  const cells = { added: 0, removed: 0, changed: 0, area: null as Rect | null };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const mark = (i: number, w: number) => {
    const x = i % w;
    const y = (i - x) / w;
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  const solid = (c: Cell | undefined) => !!c && c.kind !== 'empty';
  if (before && after && before.cells !== after.cells) {
    const sameSize = before.width === after.width && before.height === after.height;
    for (let i = 0; i < after.cells.length; i++) {
      const a = sameSize ? before.cells[i] : undefined;
      const b = after.cells[i];
      if (a === b || (a && same(a, b))) continue;
      if (!solid(a) && solid(b)) cells.added++;
      else if (solid(a) && !solid(b)) cells.removed++;
      else if (solid(a) || solid(b)) cells.changed++;
      else continue;
      mark(i, after.width);
    }
  } else if (!before && after) {
    after.cells.forEach((c, i) => {
      if (!solid(c)) return;
      cells.added++;
      mark(i, after.width);
    });
  } else if (before && !after) {
    before.cells.forEach((c, i) => {
      if (!solid(c)) return;
      cells.removed++;
      mark(i, before.width);
    });
  }
  if (x0 !== Infinity) cells.area = { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };

  const things = { added: [] as ThingNote[], removed: [] as ThingNote[], changed: [] as ThingNote[] };
  const was = new Map((before?.things ?? []).map((t) => [t.id, t]));
  const now = new Map((after?.things ?? []).map((t) => [t.id, t]));
  if (before?.things !== after?.things) {
    for (const [id, t] of now) {
      const old = was.get(id);
      if (!old) things.added.push(note(t));
      else if (old !== t && !same(old, t)) things.changed.push(note(t));
    }
    for (const [id, t] of was) if (!now.has(id)) things.removed.push(note(t));
  }
  const status = !before ? 'added' : !after ? 'removed' : 'changed';
  const nothing = cells.added + cells.removed + cells.changed + things.added.length + things.removed.length + things.changed.length === 0;
  if (status === 'changed' && nothing && before?.name === after?.name && before?.elevation === after?.elevation) return null;
  return { ...base, status, cells, things };
}

/** What changed from `before` to `after` (the same project), as a record for sfm.changes(). */
export function describeChanges(label: string, before: Project | null, after: Project | null): BatchRecord {
  const rec: BatchRecord = { label, time: new Date().toISOString(), ok: true, maps: { added: [], removed: [] }, floors: [], other: [] };
  if (!after) return rec;
  const old = new Map((before?.levels ?? []).map((l) => [l.id, l]));
  for (const level of after.levels) {
    const was = old.get(level.id);
    if (!was) rec.maps.added.push({ id: level.id, name: level.name });
    if (was === level) continue;
    const oldFloors = new Map((was?.floors ?? []).map((f) => [f.id, f]));
    for (const f of level.floors) {
      const prev = oldFloors.get(f.id) ?? null;
      if (prev === f) continue;
      const c = floorChange(level, prev, f);
      if (c) rec.floors.push(c);
    }
    for (const f of was?.floors ?? []) if (!level.floors.some((x) => x.id === f.id)) rec.floors.push(floorChange(level, f, null)!);
    if (was && !same(was.environment, level.environment)) rec.other.push(`atmosphere of "${level.name}"`);
    if (was && !same(was.story, level.story)) rec.other.push(`story of "${level.name}"`);
  }
  for (const l of before?.levels ?? []) if (!after.levels.some((x) => x.id === l.id)) rec.maps.removed.push({ id: l.id, name: l.name });
  if (before) {
    if (before.settings !== after.settings && !same(before.settings, after.settings)) rec.other.push('game settings');
    if (before.story !== after.story && !same(before.story, after.story)) rec.other.push('story');
    if (before.assets !== after.assets && !same(before.assets, after.assets)) rec.other.push('pictures and sounds');
    if (before.episodes !== after.episodes && !same(before.episodes, after.episodes)) rec.other.push('episodes');
    if (before.campaigns !== after.campaigns && !same(before.campaigns, after.campaigns)) rec.other.push('campaigns');
    if (before.name !== after.name) rec.other.push('project name');
  }
  return rec;
}

const n = (k: number, one: string, many = `${one}s`) => `${k} ${k === 1 ? one : many}`;

/**
 * What a batch changed, in one plain sentence for the Activity list ("Added map
 * "Hospital"; 212 cells and 18 objects on Hospital, Ground floor; game settings."),
 * and the area to show: the biggest change on a floor.
 */
export function plainChanges(rec: BatchRecord): { text: string; area: { levelId: string; floorId: string; rect: Rect } | null } {
  const parts: string[] = [];
  for (const m of rec.maps.added) parts.push(`added map "${m.name}"`);
  for (const m of rec.maps.removed) parts.push(`removed map "${m.name}"`);
  let best: FloorChange | null = null;
  let bestSize = 0;
  for (const f of rec.floors) {
    const cells = f.cells.added + f.cells.removed + f.cells.changed;
    const things = f.things.added.length + f.things.removed.length + f.things.changed.length;
    if (!cells && !things) continue;
    const what = [cells ? n(cells, 'cell') : '', things ? n(things, 'object') : ''].filter(Boolean).join(' and ');
    parts.push(`${what} on ${f.mapName}, ${f.floorName}`);
    const size = cells + things;
    if (f.status !== 'removed' && f.cells.area && size > bestSize) {
      best = f;
      bestSize = size;
    }
  }
  parts.push(...rec.other);
  const text = parts.length ? parts.join('; ') : 'nothing changed';
  return { text: text[0].toUpperCase() + text.slice(1), area: best?.cells.area ? { levelId: best.map, floorId: best.floor, rect: best.cells.area } : null };
}
