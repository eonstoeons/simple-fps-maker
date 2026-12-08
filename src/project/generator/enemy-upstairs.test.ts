/**
 * DENS (S7; multi-level buildings): enemies, supplies and a weapon reward on the floors above (VERT's storeys, stacks
 * of three and four floors too), behind the UPSTAIRS switch. On: a fight room with floors above or a gallery has part of
 * its fight up there, sized by each part and fewer the higher it is (never an even split by floor), only on the part's
 * own cells (never its landing or next to it), only creatures that can take the stairs; supplies are moved up, not
 * added; a weapon up there is one the player has been given by then; never a key. Every map passes the generator's
 * checks, which now cover the floors above (each enemy and pickup up there reachable; no enemy on stairs, a door or a
 * lift, right over the start, or looking down on it from an open edge). Off, or a map without storeys: the map as it was.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONTEXT, buildOnce, generateMap, normalizeOptions, type GenOptions } from './index';
import { UPSTAIRS } from './populate';
import { STOREY_SWITCH } from './storeys';
import { checkMap } from './check';
import { isFoe } from '../rules';
import { enemyDef } from '../../runtime/enemies';
import type { EnemyId, Level } from '../types';

const SEEDS: Partial<GenOptions>[] = Array.from({ length: 12 }, (_, k) => ({
  mode: k % 4 === 3 ? 'coop' : 'campaign',
  theme: ['military', 'horror', 'scifi', 'industrial', 'urban'][k % 5],
  size: (['medium', 'large', 'huge'] as const)[k % 3],
  complexity: 4 + (k % 2),
  code: `DUPS-${String(k).padStart(4, '0')}`,
  difficulty: 'medium',
  music: false,
}));
const SUPPLY = (type: string) => type.startsWith('ammo_') || type === 'pickup_health' || type === 'pickup_medkit' || type === 'pickup_armor';
const saved = { up: UPSTAIRS.on, on: STOREY_SWITCH.on, stack: STOREY_SWITCH.stack };

afterEach(() => {
  UPSTAIRS.on = saved.up;
  STOREY_SWITCH.on = saved.on;
  STOREY_SWITCH.stack = saved.stack;
});

/** Everything ours on the floors above, over a set of maps, with the checks each map passed. */
function survey(d: 'normal' | 'heavy', stack: boolean) {
  STOREY_SWITCH.on = true;
  STOREY_SWITCH.stack = stack;
  UPSTAIRS.on = true;
  const out = { multi: 0, high: 0, up: 0, highUp: 0, down: 0, supplies: 0, weapons: 0, keys: 0, perMap: [] as string[] };
  for (const o of SEEDS) {
    const opts = normalizeOptions({ ...o, enemyDensity: d });
    const r = generateMap(opts);
    expect(r.ok, `${o.code}: ${r.check.failures.join(' | ')}`).toBe(true);
    if (r.level.floors.length < 2) continue;
    out.multi++;
    if (r.level.floors.length > 2) out.high++;
    const b = r.attempt < 100 ? buildOnce(opts, DEFAULT_CONTEXT, r.attempt) : null;
    const parts = b?.built.storeys ?? null;
    const counts = r.level.floors.map((fl) => fl.things.filter((t) => isFoe(t)).length);
    out.perMap.push(`${o.code}: ${counts.join('/')}`);
    out.down += counts[0];
    const g = r.level.floors[0];
    r.level.floors.forEach((fl, fi) => {
      if (!fi) return;
      for (const t of fl.things) {
        if (/^key_/.test(t.type)) out.keys++;
        const foe = isFoe(t);
        const weapon = t.type.startsWith('weapon_');
        if (!foe && !weapon && !SUPPLY(t.type)) continue;
        if (foe) {
          out.up++;
          if (fi >= 2) out.highUp++;
        } else if (weapon) out.weapons++;
        else out.supplies++;
        const k = Math.floor(t.y) * fl.width + Math.floor(t.x);
        if (parts && b) {
          const mine = parts.filter((p) => p.floor === fi && p.cells.includes(k) && !p.keep.includes(k));
          expect(mine.length, `${o.code} ${t.type} on ${fl.name}: on a part's own cells`).toBeGreaterThan(0);
          if (weapon) {
            // One the player has been given by then: the same weapon lies on the ground in that room or before it.
            const depth = b.plan.areas[mine[0].area].depth;
            const before = g.things.some(
              (w) => w.type === t.type && (b.plan.areas[b.built.owner[Math.floor(w.y) * g.width + Math.floor(w.x)]]?.depth ?? Infinity) <= depth,
            );
            expect(before, `${o.code} ${t.type} on ${fl.name}: not ahead of its place in the plan`).toBe(true);
          }
        }
        if (foe) {
          const def = enemyDef(t.type.slice(6) as EnemyId);
          expect(!def || def.moves === 'fly' || ((def.moves ?? 'walk') === 'walk' && def.radius <= 0.5), `${o.code} ${t.type} fits the stairs`).toBe(true);
        }
      }
    });
  }
  console.log(
    `DENS S7 ${d}${stack ? ' stacked' : ''}: ${out.multi} maps with floors above (${out.high} with 3+); enemies up ${out.up} (${out.highUp} on floor 3+), on the ground ${out.down}; supplies up ${out.supplies}; weapons up ${out.weapons}; keys up ${out.keys}; per map ${out.perMap.join(', ')}`,
  );
  return out;
}

describe('enemies, supplies and a weapon on the floors above', () => {
  it('off, or no storeys: every map is exactly as it was', () => {
    STOREY_SWITCH.on = false;
    for (const o of SEEDS.slice(0, 5)) {
      UPSTAIRS.on = false;
      const a = JSON.stringify(generateMap(o).level);
      UPSTAIRS.on = true;
      expect(JSON.stringify(generateMap(o).level), `${o.code}`).toBe(a);
    }
    // Storeys on, UPSTAIRS off: the floors above stay as storeys.ts made them (nothing of ours on them).
    STOREY_SWITCH.on = true;
    UPSTAIRS.on = false;
    for (const o of SEEDS.slice(0, 5)) {
      const r = generateMap(o);
      for (const fl of r.level.floors.slice(1))
        expect(
          fl.things.filter((t) => isFoe(t) || SUPPLY(t.type) || t.type.startsWith('weapon_')),
          `${o.code} ${fl.name}`,
        ).toEqual([]);
    }
  }, 600000);

  for (const d of ['normal', 'heavy'] as const)
    it(`${d}, on: up there only on the part's own cells, creatures that take the stairs, a part of the fight, every map passes`, () => {
      const s = survey(d, false);
      expect(s.multi, 'maps with a floor above').toBeGreaterThanOrEqual(3);
      expect(s.up, 'enemies up there').toBeGreaterThan(0);
      expect(s.up, 'a part of the fight, not an even split').toBeLessThan(s.down);
      expect(s.supplies + s.weapons, 'supplies or a weapon up there').toBeGreaterThan(0);
      expect(s.keys, 'no key up there').toBe(0);
    }, 900000);

  it('stacks of three and four floors: things on the higher floors too, fewer than on the first floor above', () => {
    const s = survey('normal', true);
    expect(s.multi).toBeGreaterThanOrEqual(3);
    if (s.high) expect(s.up - s.highUp, 'the first floor above has more than the ones higher up').toBeGreaterThanOrEqual(s.highUp);
    expect(s.keys).toBe(0);
  }, 900000);

  it('the checks see the floors above: an enemy up there that cannot be reached, right over the start or looking down on it fails', () => {
    STOREY_SWITCH.on = true;
    UPSTAIRS.on = true;
    let tried = 0;
    for (const o of SEEDS) {
      const opts = normalizeOptions(o);
      const r = generateMap(opts);
      if (r.level.floors.length < 2 || r.attempt >= 100) continue;
      const b = buildOnce(opts, DEFAULT_CONTEXT, r.attempt);
      const fl = r.level.floors[1];
      // A cell of that floor that is not floor at all (outside the building): no one can get there.
      const k = fl.cells.findIndex((c) => c.kind === 'empty');
      if (k < 0) continue;
      const start = r.level.floors[0].things.find((t) => t.type === 'player_start')!;
      const put = (x: number, y: number): Level => ({
        ...r.level,
        floors: r.level.floors.map((f, i) =>
          i === 1 ? { ...f, things: [...f.things, { id: 'dens_probe', type: 'enemy_zombie', x, y, angle: 0, props: {} }] } : f,
        ),
      });
      const cut = checkMap(put((k % fl.width) + 0.5, Math.floor(k / fl.width) + 0.5), opts.mode, b.placed.stats, [], opts.size, false, opts.difficulty);
      expect(
        cut.failures.some((f) => /cannot reach the enemy zombie/.test(f)),
        cut.failures.join(' | '),
      ).toBe(true);
      const over = checkMap(put(start.x, start.y), opts.mode, b.placed.stats, [], opts.size, false, opts.difficulty);
      expect(
        over.failures.some((f) => /right over the start/.test(f)),
        over.failures.join(' | '),
      ).toBe(true);
      tried++;
      if (tried >= 2) break;
    }
    expect(tried).toBeGreaterThan(0);
  }, 300000);
});
