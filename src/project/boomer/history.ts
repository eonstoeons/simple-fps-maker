/**
 * Generation history and similarity: a short signature of each Pure Boomer Shooter map (what it is made of, and its
 * shape), and how alike two maps are (0 = nothing in common, 1 = the same map). New seeds are steered away from maps
 * already made in the project (generate.ts pickNovelSeed); a seed typed in is always used as it is.
 */
import { SKY, type Level } from '../types';
import type { GenerationHistoryEntry } from './record';

/** What a map is made of, as words (see GenerationHistoryEntry.features). */
export function mapFeatures(level: Level, world: { theme: string; place: string; layout: string; setting: string; size: string }): string[] {
  const f = level.floors[0];
  const out = new Set<string>([`theme:${world.theme}`, `place:${world.place}`, `layout:${world.layout}`, `setting:${world.setting}`, `size:${world.size}`]);
  let enemies = 0;
  let secrets = 0;
  let outdoor = 0;
  let floor = 0;
  const heights = new Set<number>();
  const decor = new Map<string, number>();
  for (const t of f.things) {
    if (t.type.startsWith('enemy_')) {
      enemies++;
      out.add(`c:${t.type.slice(6)}`);
    } else if (t.type.startsWith('weapon_')) out.add(`w:${t.type.slice(7)}`);
    else if (t.type.startsWith('power_')) out.add(`p:${t.type.slice(6)}`);
    else if (t.type === 'decoration' && typeof t.props.art === 'string') decor.set(t.props.art, (decor.get(t.props.art) ?? 0) + 1);
    else if (t.type.startsWith('key_')) out.add(t.type);
  }
  for (const c of f.cells) {
    if (c.kind !== 'floor') continue;
    floor++;
    if (c.ceiling === SKY) outdoor++;
    if (c.secret && c.door) secrets++;
    if (c.hazard && c.hazard !== 'none') out.add(`hz:${c.hazard}`);
    if (c.water) out.add('water');
    heights.add(c.floorHeight);
  }
  [...decor.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 12)
    .forEach(([id]) => out.add(`d:${id}`));
  out.add(`enemies:${Math.round(enemies / 8)}`);
  out.add(`secrets:${secrets}`);
  out.add(`outdoor:${floor ? Math.round((4 * outdoor) / floor) : 0}`);
  out.add(`heights:${Math.min(6, heights.size)}`);
  return [...out].sort();
}

/** The map's shape: its floor in 8 × 8 squares over the part of the map that is built, 1 where most of a square is floor. */
export function mapShape(level: Level): string {
  const f = level.floors[0];
  let x0 = f.width;
  let y0 = f.height;
  let x1 = 0;
  let y1 = 0;
  for (let y = 0; y < f.height; y++)
    for (let x = 0; x < f.width; x++)
      if (f.cells[y * f.width + x].kind === 'floor') {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
  if (x1 < x0) return '0'.repeat(64);
  const counts = new Array<number>(64).fill(0);
  const sizes = new Array<number>(64).fill(0);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const k = Math.min(7, Math.floor(((y - y0) * 8) / (y1 - y0 + 1))) * 8 + Math.min(7, Math.floor(((x - x0) * 8) / (x1 - x0 + 1)));
      sizes[k]++;
      if (f.cells[y * f.width + x].kind === 'floor') counts[k]++;
    }
  return counts.map((n, k) => (sizes[k] && n * 2.5 >= sizes[k] ? '1' : '0')).join('');
}

/**
 * How alike two maps are, 0 … 1: half what they are made of (shared features), a third their shape (squares that
 * agree), the rest their plan (theme, place, layout, setting).
 */
export function similarity(a: Pick<GenerationHistoryEntry, 'features' | 'shape' | 'theme' | 'place' | 'layout' | 'setting'>, b: typeof a): number {
  const fa = new Set(a.features);
  const fb = new Set(b.features);
  let both = 0;
  for (const x of fa) if (fb.has(x)) both++;
  const union = fa.size + fb.size - both;
  const made = union ? both / union : 1;
  let same = 0;
  if (a.shape.length === 64 && b.shape.length === 64) for (let k = 0; k < 64; k++) same += a.shape[k] === b.shape[k] ? 1 : 0;
  const shape = a.shape.length === 64 && b.shape.length === 64 ? same / 64 : 0.5;
  const plan = ([a.theme === b.theme, a.place === b.place, a.layout === b.layout, a.setting === b.setting].filter(Boolean).length as number) / 4;
  return Math.round((0.5 * made + (1 / 3) * shape + (1 / 6) * plan) * 1000) / 1000;
}

/** The most alike a map is to any in the history (0 with no history). */
export function mostAlike(entry: GenerationHistoryEntry, history: readonly GenerationHistoryEntry[]): number {
  let best = 0;
  for (const h of history) if (h.seed !== entry.seed || h.theme !== entry.theme) best = Math.max(best, similarity(entry, h));
  return best;
}
