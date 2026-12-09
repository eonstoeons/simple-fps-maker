/**
 * WPN (owner spec 2026-12-09): "the procedural map generator sometimes fails to spawn enough weapons… players can end up
 * exploring substantial portions of a map with nothing but their starting pistol". Campaign and co-op maps get weapon
 * pickups by their rooms (1–5: 2–4, 6–12: 4–7, 13–24: 7–11, 25+: 10–16, targets not hard limits), a real upgrade early
 * and before the first hard fight, the rest spread room to room along the way, stronger as it goes, every one on walkable
 * floor, reachable, clear of other pickups and enemies. SFM_WEAPONS=0 (WEAPONS_V2) puts back the placement before it.
 * Deathmatch, team and horde maps are not touched.
 * WPV (owner, 2026-12-09: "make it spawn and generate more weapons … especially machine guns but keep it balanced", and
 * the overhaul brief: "Weapon availability should scale with the amount of combat"): the bands are now 1–5: 3–5, 6–12:
 * 5–9, 13–24: 9–14, 25+: 13–20, and the count the middle way between the rooms' and one for every 2.5 enemies, up to half
 * 1.3 times the band's most on a map with heavy fighting (fewer than its least with very few enemies). Horde and deathmatch: the same counts and places, the weapons by
 * weight (weaponMix.ts), so switching WEAPONS_V2 still leaves them alone.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Placed, PopulateInput } from './populate';

/** Each populate call's input and output: the last is the map generateMap returns (its plan, areas and stats). */
const calls: { i: PopulateInput; r: Placed }[] = [];
vi.mock('./populate', async (orig) => {
  const m = await orig<typeof import('./populate')>();
  return {
    ...m,
    populate: (i: PopulateInput) => {
      const r = m.populate(i);
      calls.push({ i, r });
      return r;
    },
  };
});
import { generateMap, type GenOptions, type GenResult } from './index';
import { WEAPONS_V2 } from './populate';

const CODES = ['AAAA-AAAA', 'K7QM-29XA', 'BCDE-2345', 'MNPQ-RSTU', 'WPN1-0001', 'WPN2-0002', 'WPN3-0003', 'WPN4-0004'];
const THEMES = ['horror', 'military', 'scifi', 'fantasy', 'zombie', 'industrial', 'urban', 'hell'];
const BANDS = [
  { to: 5, least: 3, most: 5 },
  { to: 12, least: 5, most: 9 },
  { to: 24, least: 9, most: 14 },
  { to: Infinity, least: 13, most: 20 },
];

interface Pickup {
  id: string;
  tier: number;
  area: number;
  progress: number | null;
  main: boolean;
  floor: number;
}

function generate(o: Partial<GenOptions>) {
  calls.length = 0;
  const r = generateMap({ music: false, ...o });
  const last = calls[calls.length - 1];
  return { r, i: last.i, placed: last.r };
}

/** The map's weapon pickups with their area and progress along the way on (0 the start … 1 its end); secrets: null. */
function weaponsOf(r: GenResult, i: PopulateInput) {
  const { plan, built } = i;
  const W = r.level.floors[0].width;
  const main = plan.areas.filter((a) => a.main);
  const last = Math.max(1, ...main.map((a) => a.depth));
  const tier = new Map(i.arms.map((a) => [a.id, a.tier]));
  const out: Pickup[] = [];
  r.level.floors.forEach((fl, fi) =>
    fl.things.forEach((t) => {
      if (!t.type.startsWith('weapon_')) return;
      const k = Math.floor(t.y) * W + Math.floor(t.x);
      const area = fi === 0 ? built.owner[k] : ((built.storeys ?? []).find((p) => p.floor === fi && p.cells.includes(k))?.area ?? -1);
      const a = plan.areas[area];
      const id = t.type.slice(7);
      out.push({ id, tier: tier.get(id) ?? 0, area, progress: a ? Math.min(1, a.depth / last) : null, main: !!a?.main, floor: fi });
    }),
  );
  return out;
}

/** Everything a map's weapons must be: see the file's comment. */
function checkMap(o: Partial<GenOptions>) {
  const { r, i, placed } = generate(o);
  const what = `${o.mode} ${o.size} ${o.difficulty} ${o.code} ${o.theme}`;
  expect(r.ok, `${what}: ${r.check.failures.join(' | ')}`).toBe(true);
  expect(
    r.check.failures.filter((f) => /weapon/.test(f)),
    what,
  ).toEqual([]);
  const ws = weaponsOf(r, i);
  const plan = i.plan;
  // How many: in the band for the map's rooms (a target: one either side allowed; up to 1.3 times its most with heavy
  // fighting, fewer than its least on a map with very few enemies: about one for two).
  const band = BANDS.find((b) => plan.areas.length <= b.to)!;
  const foes = r.level.floors.flatMap((fl) => fl.things).filter((t) => t.type.startsWith('enemy_')).length;
  expect(ws.length, `${what}: ${plan.areas.length} areas`).toBeGreaterThanOrEqual(Math.min(band.least, Math.max(2, Math.ceil(foes / 2))) - 1);
  expect(ws.length, `${what}: ${plan.areas.length} areas`).toBeLessThanOrEqual(Math.ceil(band.most * 1.3) + 1);
  // Every one on walkable floor, clear of other pickups and enemies.
  for (const fl of r.level.floors)
    for (const t of fl.things.filter((x) => x.type.startsWith('weapon_'))) {
      const x = Math.floor(t.x);
      const y = Math.floor(t.y);
      expect(fl.cells[y * fl.width + x]?.kind, `${what}: ${t.type} at (${x}, ${y})`).toBe('floor');
      const others = fl.things.filter((u) => u !== t && u.type !== 'decoration' && Math.floor(u.x) === x && Math.floor(u.y) === y);
      expect(
        others.map((u) => u.type),
        `${what}: ${t.type} at (${x}, ${y})`,
      ).toEqual([]);
      const foe = fl.things.find((u) => u.type.startsWith('enemy_') && Math.hypot(u.x - t.x, u.y - t.y) < 1);
      expect(foe?.type, `${what}: ${t.type} at (${x}, ${y}) under an enemy`).toBeUndefined();
    }
  // An early upgrade: a weapon stronger than the start's (when the theme has one), within about the first quarter of
  // the way (on a short way: its first room), and before the first set piece or climax.
  const startTier = Math.max(0, ...i.arms.filter((a) => i.startArms.includes(a.id)).map((a) => a.tier));
  const better = i.arms.some((a) => a.tier > startTier && !i.startArms.includes(a.id));
  const upgrades = ws.filter((w) => w.progress !== null && !i.startArms.includes(w.id) && (!better || w.tier > startTier));
  expect(upgrades.length, `${what}: an upgrade on the way`).toBeGreaterThan(0);
  const first = Math.min(...upgrades.map((w) => w.progress!));
  const route = plan.areas.filter((a) => a.main && a.id !== plan.start).sort((a, b) => a.depth - b.depth);
  const last = Math.max(1, ...route.map((a) => a.depth));
  const firstRoom = route.length ? route[0].depth / last : 0;
  expect(first, `${what}: the first upgrade`).toBeLessThanOrEqual(Math.max(0.25, firstRoom) + 1e-9);
  const fights = (placed.stats.beats ?? []).filter((b) => b.beat === 'set' || b.beat === 'climax').map((b) => plan.areas[b.area].depth / last);
  if (fights.length) expect(first === 0 || first < Math.min(...fights), `${what}: the first upgrade before the first hard fight`).toBe(true);
  // Spread: never more than two in a room (a cache in a big one), most rooms one each; most past the start.
  const per = new Map<number, number>();
  for (const w of ws.filter((x) => x.floor === 0 && x.area >= 0)) per.set(w.area, (per.get(w.area) ?? 0) + 1);
  expect(Math.max(0, ...per.values()), `${what}: weapons in one room`).toBeLessThanOrEqual(2);
  expect([...per.values()].filter((n) => n > 1).length, `${what}: rooms with two`).toBeLessThanOrEqual(Math.max(1, Math.floor(ws.length / 4)));
  expect(per.get(plan.start) ?? 0, `${what}: in the start room`).toBeLessThanOrEqual(1);
  const along = ws.filter((w) => w.progress !== null).map((w) => w.progress!);
  expect(along.filter((p) => p >= 0.5).length, `${what}: weapons in the second half`).toBeGreaterThanOrEqual(Math.min(1, along.length - 1));
  // Heavy ones (minigun class and up) mid or late on the way on, when the theme has lighter ones to come first.
  const lighter = i.arms.some((a) => a.tier >= 1 && a.tier < 4 && !i.startArms.includes(a.id));
  if (lighter) for (const w of ws.filter((x) => x.tier >= 4 && x.main)) expect(w.progress!, `${what}: ${w.id} early`).toBeGreaterThanOrEqual(0.3);
  return { ws, areas: plan.areas.length };
}

const SIZES = ['small', 'medium', 'large'] as const;

describe('WPN: weapons on generated campaign and co-op maps', () => {
  for (const size of SIZES)
    it(`campaign ${size}: enough weapons, an early upgrade, spread, varied, all valid and reachable (8 codes)`, () => {
      let kinds = 0;
      for (const [k, code] of CODES.entries())
        kinds += new Set(checkMap({ mode: 'campaign', size, difficulty: 'medium', code, theme: THEMES[k] }).ws.map((w) => w.id)).size;
      // Variety: two or more kinds on most maps.
      expect(kinds / CODES.length).toBeGreaterThanOrEqual(size === 'small' ? 2 : 2.5);
    });

  for (const half of [0, 1])
    it(`campaign huge (codes ${half * 4 + 1}–${half * 4 + 4}): the same`, () => {
      for (const [k, code] of CODES.slice(half * 4, half * 4 + 4).entries())
        checkMap({ mode: 'campaign', size: 'huge', difficulty: 'medium', code, theme: THEMES[half * 4 + k] });
    });

  it('co-op, Easy, Hard and Insane: the same rules; Easy at least as many as Insane', () => {
    for (const size of ['small', 'medium', 'large'] as const) checkMap({ mode: 'coop', size, difficulty: 'medium', code: CODES[1], theme: 'military' });
    const n = (difficulty: GenOptions['difficulty']) => checkMap({ mode: 'campaign', size: 'large', difficulty, code: CODES[0], theme: 'horror' }).ws.length;
    expect(n('easy')).toBeGreaterThanOrEqual(n('insane'));
    n('hard');
  });

  it('the switch (SFM_WEAPONS=0) puts back the placement before; the same code makes the same map', () => {
    const o = { mode: 'campaign', size: 'medium', code: CODES[0], theme: 'horror' } as const;
    const on = generateMap({ ...o, music: false });
    expect(JSON.stringify(generateMap({ ...o, music: false }).level)).toBe(JSON.stringify(on.level));
    WEAPONS_V2.on = false;
    try {
      const off = generateMap({ ...o, music: false });
      expect(off.ok).toBe(true);
      const count = (r: GenResult) => r.level.floors.flatMap((f) => f.things).filter((t) => t.type.startsWith('weapon_')).length;
      expect(count(off)).toBeLessThan(count(on));
    } finally {
      WEAPONS_V2.on = true;
    }
  });

  it('deathmatch and horde maps are not touched; the other supplies, keys and exit stay', () => {
    const things = (o: Partial<GenOptions>) =>
      generateMap({ size: 'small', music: false, ...o })
        .level.floors.flatMap((f) => f.things)
        .map((t) => `${t.type}@${t.x},${t.y}`)
        .join(';');
    const versus = [
      { mode: 'deathmatch', code: CODES[1], theme: 'military' },
      { mode: 'horde', code: CODES[2], theme: 'horror' },
    ] as Partial<GenOptions>[];
    const on = versus.map(things);
    const count = (r: GenResult, re: RegExp) => r.level.floors.flatMap((f) => f.things).filter((t) => re.test(t.type)).length;
    const camp = CODES.slice(0, 3).map((code) => generateMap({ mode: 'campaign', size: 'medium', code, theme: 'urban', music: false }));
    WEAPONS_V2.on = false;
    try {
      expect(versus.map(things)).toEqual(on);
      CODES.slice(0, 3).forEach((code, k) => {
        const off = generateMap({ mode: 'campaign', size: 'medium', code, theme: 'urban', music: false });
        const on2 = camp[k];
        for (const re of [/^key_/, /^exit$/, /^enemy_/]) expect(count(on2, re), `${code} ${re}`).toBe(count(off, re));
        // Ammunition and health: still there, the same budget (the kinds of ammunition follow the weapons placed).
        for (const re of [/^ammo_/, /^pickup_(health|medkit)$/]) {
          expect(count(on2, re), `${code} ${re}`).toBeGreaterThan(0);
          expect(Math.abs(count(on2, re) - count(off, re)), `${code} ${re}`).toBeLessThanOrEqual(Math.max(3, count(off, re) * 0.35));
        }
      });
    } finally {
      WEAPONS_V2.on = true;
    }
  });
});
