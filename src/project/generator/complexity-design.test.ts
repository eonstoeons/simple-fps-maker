/**
 * LVX (owner's level-design and floors briefs, 2026-12-09): the complexity setting shapes the level while the way to
 * the exit stays clear. Over every complexity, size and a few themes and codes:
 * - every map passes the generator's checks, none made simpler than asked;
 * - Straightforward and Exploring maps never send the player far off the way for a key (route.ts);
 * - a room off the way with one way in, and every part of a floor above, holds something worth finding;
 * - the floors follow the complexity (Simple at most two, taller with it, small maps low, never more than five);
 * - the same settings make the same map; a generated map saves and loads with every floor;
 * - the bot plays representative maps of each complexity through to the exit.
 */
import { describe, expect, it } from 'vitest';
import { buildOnce, DEFAULT_CONTEXT, generateMap, normalizeOptions, type GenOptions, type GenResult } from './index';
import { keyRoute, tooRoundabout } from './route';
import { addGenerated } from './project';
import { createProject } from '../defaults';
import { parseProjectJson, serializeProject } from '../normalize';
import { playBot } from '../playable/bot';
import type { Story } from '../story';

const WORTH = /^(pickup_|ammo_|weapon_|power_|key_|document$|artifact$|charger$|medic_station$|npc$|terminal$)/;
const THEMES = ['horror', 'military', 'scifi'];
const SIZES = ['small', 'medium', 'large'] as const;
const opts = (theme: string, size: GenOptions['size'], complexity: number, s: number, route?: GenOptions['route']): Partial<GenOptions> => ({
  mode: 'campaign',
  theme,
  size,
  complexity,
  ...(route ? { route } : {}),
  code: `LVX${s}-${theme.slice(0, 2).toUpperCase()}${size[0].toUpperCase()}${complexity}${route ? route[0].toUpperCase() : 'D'}`,
});

const cache = new Map<string, GenResult>();
const gen = (o: Partial<GenOptions>) => {
  const k = JSON.stringify(o);
  let r = cache.get(k);
  if (!r) cache.set(k, (r = generateMap(o)));
  return r;
};
const matrix = () => {
  const out: { o: Partial<GenOptions>; r: GenResult }[] = [];
  for (const c of [1, 2, 3, 4, 5]) for (const size of SIZES) for (const theme of THEMES) for (const s of [0, 1]) out.push({ o: opts(theme, size, c, s), r: gen(opts(theme, size, c, s)) });
  return out;
};

describe('LVX: complexity shapes the level, the main way stays clear', () => {
  it('every map passes its checks and none is made simpler than asked', { timeout: 10 * 60 * 1000 }, () => {
    const bad = matrix().filter(({ r }) => !r.check.ok || r.simplified);
    expect(bad.map(({ o, r }) => `${o.code}: ${r.check.failures.join('; ') || r.simplified}`)).toEqual([]);
  });

  it('Straightforward maps never send the player far off the way for a key', { timeout: 10 * 60 * 1000 }, () => {
    const far = matrix().filter(({ r }) => tooRoundabout(r.level, 'straightforward'));
    expect(far.map(({ o }) => o.code)).toEqual([]);
    // (A key costs a detour, never a negative one.)
    for (const { r } of matrix()) {
      const k = keyRoute(r.level);
      if (k) expect(k.tour).toBeGreaterThanOrEqual(k.direct);
    }
  });

  it('the maps that were too roundabout before are not now (Straightforward and Exploring)', { timeout: 5 * 60 * 1000 }, () => {
    // Measured on 2026-12-09 before the change: keys 50-200 cells off the way.
    const was = [
      opts('horror', 'large', 3, 1),
      opts('military', 'large', 2, 2),
      opts('scifi', 'small', 2, 3),
      opts('scifi', 'medium', 4, 1),
      opts('horror', 'large', 3, 1, 'exploring'),
      opts('military', 'small', 3, 3, 'exploring'),
      opts('military', 'large', 5, 2, 'exploring'),
    ];
    for (const o of was) {
      const r = gen(o);
      expect(r.check.ok, String(o.code)).toBe(true);
      expect(tooRoundabout(r.level, o.route), String(o.code)).toBe(false);
    }
  });

  it('dead ends and floors above hold something worth finding', { timeout: 10 * 60 * 1000 }, () => {
    const empty: string[] = [];
    for (const c of [1, 2, 3, 4, 5])
      for (const size of SIZES)
        for (const theme of THEMES) {
          const o = opts(theme, size, c, 0);
          // Every variation gets the rewards: the first, with its plan.
          const b = buildOnce(normalizeOptions(o), DEFAULT_CONTEXT, 0);
          const W = b.level.width;
          const held = new Set<number>();
          for (const t of b.level.floors[0].things) if (WORTH.test(t.type)) held.add(b.built.owner[Math.floor(t.y) * W + Math.floor(t.x)]);
          for (const a of b.plan.areas) {
            const ways = b.plan.links.filter((l) => l.a === a.id || l.b === a.id).length;
            if (a.main || a.id === b.plan.start || a.id === b.plan.exit || a.role === 'boss' || ways !== 1) continue;
            if (!held.has(a.id)) empty.push(`${o.code} room ${a.id}`);
          }
          // The map handed out: each part of a floor above.
          // (Its own width: the variation handed out may not be the first.)
          const r = gen(o);
          const RW = r.level.width;
          for (const part of r.storeys ?? []) {
            const mine = new Set(part.cells);
            const fl = r.level.floors[part.floor];
            if (!fl?.things.some((t) => WORTH.test(t.type) && mine.has(Math.floor(t.y) * RW + Math.floor(t.x)))) empty.push(`${o.code} floor ${part.floor + 1} over room ${part.area}`);
          }
        }
    expect(empty).toEqual([]);
  });

  it('the floors follow the complexity: Simple low, taller with it, small maps low, never more than five', { timeout: 10 * 60 * 1000 }, () => {
    const floors = (c: number, sizes: readonly string[] = SIZES) =>
      matrix()
        .filter(({ o }) => o.complexity === c && sizes.includes(o.size!))
        .map(({ r }) => r.level.floors.length);
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    expect(floors(1).every((n) => n === 1)).toBe(true);
    expect(floors(2).every((n) => n <= 2)).toBe(true);
    expect(floors(2, ['small']).every((n) => n === 1)).toBe(true);
    for (const c of [3, 4, 5]) expect(floors(c, ['small']).every((n) => n <= 3)).toBe(true);
    for (const c of [1, 2, 3, 4, 5]) expect(floors(c).every((n) => n <= 5)).toBe(true);
    const big = ['medium', 'large'];
    expect(mean(floors(3, big))).toBeGreaterThan(mean(floors(2, big)));
    expect(mean(floors(5, big))).toBeGreaterThan(mean(floors(3, big)) + 0.3);
  });

  it('the same settings make the same map', { timeout: 5 * 60 * 1000 }, () => {
    for (const o of [opts('horror', 'large', 5, 0), opts('scifi', 'medium', 2, 1)]) {
      const a = generateMap(o);
      const b = generateMap(o);
      expect(JSON.stringify(b.level)).toBe(JSON.stringify(a.level));
    }
  });

  it('a generated map with floors above saves and loads with every floor and what is on it', { timeout: 5 * 60 * 1000 }, () => {
    const r = matrix().find(({ r }) => r.level.floors.length >= 3)!.r;
    const { project, levelId } = addGenerated(createProject('LVX'), r);
    const back = parseProjectJson(serializeProject(project));
    expect(back.project).toBeTruthy();
    const saved = project.levels.find((l) => l.id === levelId)!;
    const loaded = back.project!.levels.find((l) => l.id === levelId)!;
    expect(loaded.floors.length).toBe(r.level.floors.length);
    loaded.floors.forEach((f, k) => {
      expect(f.things.length).toBe(saved.floors[k].things.length);
      expect(JSON.stringify(f.cells)).toBe(JSON.stringify(saved.floors[k].cells));
    });
  });
});

describe('LVX: the bot plays a map of each complexity through', () => {
  it('finishes a medium map at every complexity, and a tall one', { timeout: 15 * 60 * 1000 }, () => {
    const picks = [1, 2, 3, 4, 5].map((c) => opts(THEMES[c % THEMES.length], 'medium', c, 0));
    const tall = matrix().find(({ r }) => r.level.floors.length >= 4);
    const runs = [...picks.map((o) => ({ o, r: gen(o) })), ...(tall ? [tall] : [])];
    const failed: string[] = [];
    for (const { o, r } of runs) {
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
      const b = playBot(r.level, { story, difficulty: 'medium', maxSeconds: 900 });
      if (!b.finished) failed.push(`${o.code} (${r.level.floors.length} floors): ${b.reason}`);
      // (It really walked there: never fewer cells than the direct walk to the exit.)
      else if (b.walked < (keyRoute(r.level)?.direct ?? 1)) failed.push(`${o.code}: walked only ${b.walked} cells`);
    }
    expect(failed).toEqual([]);
  });
});
