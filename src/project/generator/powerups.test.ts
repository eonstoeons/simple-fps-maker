/**
 * PWR (owner spec, 2026-12-11): the map and campaign generators' Power-ups option. Off by default (the map exactly as
 * without it); on, a few power-ups placed where they help, each with the chosen duration as its own, on safe, open,
 * reachable spots well apart, never on or by an enemy, a start, a door, a key or another object; the same code places
 * the same ones; the rest of the map never moves.
 */
import { describe, expect, it } from 'vitest';
import { generateMap, type GenOptions, type GenResult } from './index';
import { powerCount } from './powerups';
import { isEnemy, isPower } from '../things';
import { floorHazard } from '../powers';
import type { Thing } from '../types';

const base: Partial<GenOptions> = { mode: 'campaign', theme: 'military', size: 'small', complexity: 3, difficulty: 'medium', music: false };
const make = (o: Partial<GenOptions>) => generateMap({ ...base, ...o });
/** The power-ups the option added (they carry their own duration). */
const added = (r: GenResult) => r.level.floors.flatMap((f, floor) => f.things.filter((t) => isPower(t.type) && t.props.lasts !== undefined).map((t) => ({ t, floor })));
/** The map without the option's power-ups. */
const without = (r: GenResult) =>
  JSON.stringify(r.level.floors.map((f) => ({ ...f, things: f.things.filter((t) => !(isPower(t.type) && t.props.lasts !== undefined)) })));

function checkSpots(r: GenResult): void {
  const got = added(r);
  for (const { t, floor } of got) {
    const fl = r.level.floors[floor];
    const cell = fl.cells[Math.floor(t.y) * fl.width + Math.floor(t.x)];
    expect(cell.door, `${t.type} in a doorway`).toBeFalsy();
    expect(floorHazard(cell), `${t.type} on a floor that hurts`).toBeNull();
    for (const o of fl.things as Thing[]) {
      if (o === t) continue;
      const d = Math.hypot(o.x - t.x, o.y - t.y);
      expect(d, `${t.type} on top of ${o.type}`).toBeGreaterThanOrEqual(1.5);
      if (isEnemy(o.type)) expect(d, `${t.type} by an enemy`).toBeGreaterThanOrEqual(3);
      if (o.type === 'player_start' || o.type.startsWith('start_')) expect(d, `${t.type} by a start`).toBeGreaterThanOrEqual(6);
    }
  }
  // Well apart from one another.
  for (let i = 0; i < got.length; i++)
    for (let j = i + 1; j < got.length; j++)
      if (got[i].floor === got[j].floor) expect(Math.hypot(got[i].t.x - got[j].t.x, got[i].t.y - got[j].t.y)).toBeGreaterThanOrEqual(8);
}

describe('generator power-ups', () => {
  it('off by default: the map is exactly as without the option, with none of its power-ups', () => {
    const a = make({ code: 'PWR-0001' });
    const b = make({ code: 'PWR-0001', powerups: undefined });
    expect(JSON.stringify(a.level)).toBe(JSON.stringify(b.level));
    expect(added(a)).toHaveLength(0);
    expect(a.powerups).toBeUndefined();
    expect(a.options.powerups).toBeUndefined();
  });

  it('on: places them with the chosen duration, on safe spots by the way through, and moves nothing else', () => {
    for (const code of ['PWR-0001', 'K7QM-29XA', 'BCDE-2345']) {
      const off = make({ code });
      const on = make({ code, powerups: '30' });
      expect(on.ok, `${code}: ${on.check.failures.join('; ')}`).toBe(true);
      const got = added(on);
      expect(got.length, code).toBeGreaterThanOrEqual(1);
      expect(got.length).toBeLessThanOrEqual(powerCount('small', '30'));
      expect(got.every(({ t }) => t.props.lasts === '30')).toBe(true);
      expect(on.powerups?.length).toBe(got.length);
      // Every one by the way the solver proved (campaign): a step of it, and how far off.
      for (const p of on.powerups ?? []) {
        expect(p.at).toBeGreaterThan(0);
        expect(p.off).toBeGreaterThanOrEqual(0);
        expect(p.why.length).toBeGreaterThan(0);
      }
      // The walls, enemies and every other object exactly as with the option off (same code, same attempt).
      expect(off.ok).toBe(true);
      expect(without(on)).toBe(JSON.stringify(off.level.floors));
      checkSpots(on);
    }
  });

  it('the same code places the same ones; another code places others', () => {
    const a = make({ code: 'PWR-0002', powerups: '60' });
    const b = make({ code: 'PWR-0002', powerups: '60' });
    expect(JSON.stringify(added(a).map(({ t }) => [t.type, t.x, t.y, t.id]))).toBe(JSON.stringify(added(b).map(({ t }) => [t.type, t.x, t.y, t.id])));
    const c = make({ code: 'PWR-0003', powerups: '60' });
    expect(JSON.stringify(added(c).map(({ t }) => [t.x, t.y]))).not.toBe(JSON.stringify(added(a).map(({ t }) => [t.x, t.y])));
  });

  it('long durations place fewer (never none) and no invulnerability; the entire game no invisibility either', () => {
    expect(powerCount('medium', '15')).toBeGreaterThan(powerCount('medium', '30'));
    expect(powerCount('medium', 'round')).toBeLessThan(powerCount('medium', '30'));
    expect(powerCount('medium', 'game')).toBeLessThan(powerCount('medium', '30'));
    for (const size of ['small', 'medium', 'large', 'huge'] as const) expect(powerCount(size, 'game')).toBeGreaterThanOrEqual(1);
    for (const lasts of ['round', 'game'] as const) {
      const r = make({ code: 'PWR-0004', powerups: lasts, boss: true });
      const got = added(r);
      expect(got.length).toBeGreaterThanOrEqual(1);
      expect(got.every(({ t }) => t.props.lasts === lasts)).toBe(true);
      expect(got.some(({ t }) => t.type === 'power_invuln')).toBe(false);
      if (lasts === 'game') {
        expect(got.some(({ t }) => t.type === 'power_invis')).toBe(false);
        // Each kind once on a map that lasts the entire game.
        expect(new Set(got.map(({ t }) => t.type)).size).toBe(got.length);
      }
      checkSpots(r);
    }
  });

  it('places some before the challenges they help with: the boss, and big fights', () => {
    const whys = new Set<string>();
    for (const code of ['PWR-0005', 'PWR-0006', 'PWR-0007']) {
      const r = make({ code, powerups: '30', boss: true, size: 'medium' });
      expect(r.ok, r.check.failures.join('; ')).toBe(true);
      for (const p of r.powerups ?? []) whys.add(p.why);
      checkSpots(r);
    }
    expect(whys.has('before the boss')).toBe(true);
    expect([...whys].some((w) => w.includes('fight') || w === 'along the way')).toBe(true);
  });

  it('deathmatch and horde: spread over the arena, far from every start', () => {
    for (const mode of ['deathmatch', 'horde'] as const) {
      const r = make({ code: 'PWR-0008', mode, powerups: '15' });
      expect(r.ok, `${mode}: ${r.check.failures.join('; ')}`).toBe(true);
      expect(added(r).length).toBeGreaterThanOrEqual(1);
      checkSpots(r);
    }
  });

  it('co-op works the same way', () => {
    const r = make({ code: 'PWR-0009', mode: 'coop', powerups: 'round' });
    expect(r.ok, r.check.failures.join('; ')).toBe(true);
    expect(added(r).length).toBeGreaterThanOrEqual(1);
    checkSpots(r);
  });
});

describe('campaign generator and Endless power-ups', () => {
  it('a campaign’s Power-ups choice reaches every mission’s map (off: none), and is kept when its settings are read back', async () => {
    const { planCampaign, writeAll } = await import('../campaigngen/bible');
    const { missionBrief, missionOptions } = await import('../campaigngen/build');
    const { STUB_STORY } = await import('../campaigngen/storyEntry');
    const { normalizeSettings } = await import('../campaigngen/settings');
    for (const powerups of [undefined, 'game'] as const) {
      const { bible } = planCampaign({ length: 2, genre: 'random', seed: 'PWR-CAMP', mapSize: 'small', difficulty: 'medium', ...(powerups ? { powerups } : {}) } as never, STUB_STORY);
      const written = writeAll(bible, STUB_STORY, 2);
      const o = missionOptions(bible, 1, missionBrief(bible, 1, written.stories[1]));
      expect(o.powerups).toBe(powerups);
      const r = generateMap(o);
      expect(r.ok, r.check.failures.join('; ')).toBe(true);
      if (powerups) {
        expect(added(r).length).toBeGreaterThanOrEqual(1);
        expect(added(r).every(({ t }) => t.props.lasts === 'game')).toBe(true);
        checkSpots(r);
      } else expect(added(r)).toHaveLength(0);
    }
    expect(normalizeSettings({ powerups: '15' } as never).powerups).toBe('15');
    expect(normalizeSettings({ powerups: 'lots' } as never).powerups).toBeUndefined();
    expect(normalizeSettings({} as never).powerups).toBeUndefined();
  });

  it('Endless keeps its Power-ups choice (only one of the five; off is not written)', async () => {
    const { normalizeEndless } = await import('../endlessSettings');
    expect(normalizeEndless({ powerups: 'round' }).powerups).toBe('round');
    expect('powerups' in normalizeEndless({ powerups: 'sometimes' })).toBe(false);
    expect('powerups' in normalizeEndless({})).toBe(false);
  });
});
