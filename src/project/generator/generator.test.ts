import { describe, expect, it } from 'vitest';
import { buildOnce, generateMap, normalizeOptions, codeFrom, nextCode, cleanCode, DEFAULT_CONTEXT, GEN_MODES, resolve } from './index';
import { RULES } from './rules';
import { allThemes, themeKit, unknownIds } from './catalog';
import { THEMES } from './themes';
import { scoreLevel } from './score';
import { buildGenreLevel, GENRES } from '../genres';
import { pickMusic } from './music';

const sorted = (v: unknown): unknown =>
  Array.isArray(v)
    ? v.map(sorted)
    : v && typeof v === 'object'
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, sorted((v as Record<string, unknown>)[k])]),
        )
      : v;

describe('map generator', () => {
  it('makes the same map from the same code and settings, every time', () => {
    for (const mode of GEN_MODES) {
      const o = { theme: 'scifi', mode, size: 'medium' as const, complexity: 4, code: 'K7QM-29XA' };
      const a = generateMap(o);
      const b = generateMap(o);
      expect(JSON.stringify(sorted({ l: a.level, d: a.documents, m: a.music }))).toBe(JSON.stringify(sorted({ l: b.level, d: b.documents, m: b.music })));
      expect(a.summary).toEqual(b.summary);
    }
  });

  it('makes different maps from different codes', () => {
    const a = generateMap({ theme: 'horror', code: 'AAAA-BBBB' });
    const b = generateMap({ theme: 'horror', code: 'AAAA-BBBC' });
    expect(JSON.stringify(a.level.floors[0].cells)).not.toBe(JSON.stringify(b.level.floors[0].cells));
  });

  it('reads map codes leniently and makes new ones in the same shape', () => {
    expect(cleanCode(' k7qm-29xa ')).toBe('K7QM-29XA');
    expect(codeFrom(12345)).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(nextCode('K7QM-29XA')).not.toBe(nextCode('K7QM-29XA', 2));
    expect(normalizeOptions({ complexity: 99 }).complexity).toBe(5);
  });

  it('only uses catalog ids that exist, and every theme has enough to build with', () => {
    expect(unknownIds()).toEqual([]);
    for (const t of allThemes()) {
      const k = themeKit(t);
      expect(k.foes.length, t.id).toBeGreaterThan(1);
      expect(k.arms.length, t.id).toBeGreaterThan(0);
      expect(k.presets.rooms.length, t.id).toBeGreaterThan(0);
    }
    expect(THEMES.length).toBeGreaterThanOrEqual(12);
  });

  it('follows each mode’s rules', () => {
    const count = (r: ReturnType<typeof generateMap>, t: string) => r.level.floors[0].things.filter((x) => x.type === t).length;
    const camp = generateMap({ theme: 'military', mode: 'campaign', code: 'MODE-0001', complexity: 3 });
    expect(camp.ok).toBe(true);
    expect(count(camp, 'exit')).toBe(1);
    expect(count(camp, 'player_start')).toBe(1);
    const coop = generateMap({ theme: 'military', mode: 'coop', code: 'MODE-0002' });
    expect(count(coop, 'start_coop')).toBeGreaterThan(0);
    const dm = generateMap({ theme: 'military', mode: 'deathmatch', code: 'MODE-0003' });
    expect(count(dm, 'start_dm')).toBeGreaterThanOrEqual(4);
    expect(dm.level.floors[0].things.some((t) => t.type.startsWith('enemy_'))).toBe(false);
    const team = generateMap({ theme: 'military', mode: 'team', code: 'MODE-0004' });
    expect(count(team, 'start_red')).toBeGreaterThanOrEqual(2);
    expect(count(team, 'start_red')).toBe(count(team, 'start_blue'));
    const horde = generateMap({ theme: 'military', mode: 'horde', code: 'MODE-0005', size: 'large' });
    expect(count(horde, 'horde_spawn')).toBeGreaterThanOrEqual(2);
    for (const r of [camp, coop, dm, team, horde]) expect(r.check.failures, r.summary.line).toEqual([]);
  });

  it('resolves Random to a real theme and setting from the code', () => {
    const r = resolve(normalizeOptions({ theme: 'random', setting: 'random', code: 'RAND-0001' }));
    expect(allThemes().some((t) => t.id === r.theme.id)).toBe(true);
    expect(r.setting).not.toBe('random');
  });

  it('picks music that fits, the same for the same code, and avoids a run’s last track', () => {
    const theme = THEMES.find((t) => t.id === 'horror')!;
    const base = {
      theme,
      mix: null,
      mode: 'campaign' as const,
      setting: 'indoor' as const,
      weather: 'none' as const,
      sky: 'night' as const,
      mood: 'auto' as const,
      chaos: 0,
      code: 'MUSC-0001',
      avoid: [],
    };
    const a = pickMusic(base);
    expect(pickMusic(base)).toEqual(a);
    expect(theme.music.moods).toContain(a.mood);
    if (a.track) expect(pickMusic({ ...base, avoid: [a.track] }).track).not.toBe(a.track);
    expect(pickMusic({ ...base, mood: 'heroic' }).mood).toBe('heroic');
  });

  it('scores the built-in template maps on the same scale (they set the bar)', () => {
    const scores = GENRES.map((g) => scoreLevel(buildGenreLevel(g.id)).total);
    for (const s of scores) expect(s).toBeGreaterThan(3);
    const generated = generateMap({ theme: 'horror', code: 'SCOR-0001', complexity: 3 });
    expect(generated.score.total).toBeGreaterThanOrEqual(6);
  });

  // The tells a reviewer used to pick generated maps from hand-made ones (blind comparison, round 1).
  it('does not look machine-made: no repeated layouts, no even grid, no wall of one feature, height, varied ceilings', () => {
    const themes = allThemes().map((t) => t.id);
    const layouts = new Map<string, string>();
    let flat = 0;
    let ratio = 0;
    let n = 0;
    for (let k = 0; k < 52; k++) {
      // The same code in every theme (the round-1 case), and new codes.
      const code = k < 26 ? 'BLND-0001' : nextCode('LOOK-0001', k);
      const o = { theme: themes[k % themes.length], size: k % 2 ? ('small' as const) : ('medium' as const), complexity: 1 + (k % 5), code, music: false };
      const b = buildOnce(normalizeOptions(o), DEFAULT_CONTEXT, 0);
      // 1. A layout never repeats, across themes or codes.
      const key = JSON.stringify(b.plan.areas.map((a) => [a.rect.x, a.rect.y, a.rect.w, a.rect.h]));
      expect(layouts.get(key), `${o.theme} ${code} has the layout of ${layouts.get(key)}`).toBeUndefined();
      layouts.set(key, `${o.theme} ${code}`);
      // 2. One anchor room well over the others.
      const rooms = b.plan.areas.filter((a) => a.kind === 'room').map((a) => (a.rect.w - 2) * (a.rect.h - 2));
      if (rooms.length >= 3) {
        rooms.sort((p, q) => p - q);
        ratio += rooms[rooms.length - 1] / rooms[Math.floor(rooms.length / 2)];
        n++;
      }
      const f = b.level.floors[0];
      const W = f.width;
      // 3. A feature wall (a chalkboard, shelves, a window) never more than twice in a row.
      for (const horiz of [true, false])
        for (let a = 0; a < (horiz ? f.height : W); a++) {
          let run = 0;
          let tex = '';
          for (let c = 0; c < (horiz ? W : f.height); c++) {
            const cell = f.cells[horiz ? a * W + c : c * W + a];
            const t = cell.kind === 'wall' && RULES.features.test(cell.wall) ? cell.wall : '';
            run = t && t === tex ? run + 1 : t ? 1 : 0;
            tex = t;
            expect(run, `${t} ${o.theme} ${code}`).toBeLessThanOrEqual(RULES.featureRun);
          }
        }
      // 4. More than one floor height; rooms of more than one ceiling height; corridors lower than rooms.
      if (b.score.parts.height === 0) flat++;
      const heads = new Set(
        b.plan.areas
          .filter((a) => a.kind === 'room')
          .map((a) => {
            const c = f.cells[(a.rect.y + 1) * W + a.rect.x + 1];
            return c.ceilingHeight - c.floorHeight;
          }),
      );
      if (b.plan.areas.filter((a) => a.kind === 'room').length >= 4) expect(heads.size, `${o.theme} ${code}`).toBeGreaterThan(1);
      // 5. The exit is not in plain sight from the start.
      const s = f.things.find((t) => t.type === 'player_start')!;
      const e = f.things.find((t) => t.type === 'exit');
      if (e) {
        const m = Math.max(Math.abs(Math.floor(e.x) - Math.floor(s.x)), Math.abs(Math.floor(e.y) - Math.floor(s.y)));
        let clear = true;
        for (let j = 1; j < m && clear; j++) {
          const c =
            f.cells[
              Math.round(Math.floor(s.y) + ((Math.floor(e.y) - Math.floor(s.y)) * j) / m) * W +
                Math.round(Math.floor(s.x) + ((Math.floor(e.x) - Math.floor(s.x)) * j) / m)
            ];
          if (!c || c.kind !== 'floor' || c.door) clear = false;
        }
        expect(clear, `${o.theme} ${code}: the exit is in sight of the start`).toBe(false);
      }
    }
    expect(flat).toBeLessThanOrEqual(2);
    expect(ratio / n).toBeGreaterThanOrEqual(2);
  });
});
