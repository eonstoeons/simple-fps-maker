/**
 * SPWN (Phase 16): how long the universal spawn check takes on the real respawn paths of Huge generated maps, in the
 * real game with no screen: back to each checkpoint (Normal) on a Huge campaign map, and bots coming back in a Huge
 * deathmatch. The times come from the game's own spawn log (game.spawnChecks(): each check's ms). Numbers are written to
 * .agents/spwn/perf.json and printed. Repeat with: npx vitest run src/runtime/spawnPerf.test.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultSettings } from '../project/defaults';
import { generateMap } from '../project/generator';
import { DEFAULT_MULTIPLAYER } from '../project/multiplayer';
import { headlessGame } from '../project/playable/headless';
import type { Fighter } from './fighters';
import type { Game } from './game';
import type { RosterEntry } from './match';

const stats = (ms: number[]) => {
  const s = [...ms].sort((a, b) => a - b);
  const q = (f: number) => (s.length ? s[Math.min(s.length - 1, Math.floor(f * s.length))] : 0);
  return { n: s.length, median: +q(0.5).toFixed(3), p95: +q(0.95).toFixed(3), max: +(s.at(-1) ?? 0).toFixed(3) };
};

describe('SPWN performance on Huge maps', () => {
  it('Normal checkpoint comebacks (Huge campaign) and bot comebacks (Huge deathmatch, 7 bots)', { timeout: 300_000 }, () => {
    const out: Record<string, unknown> = {};
    // Huge campaign map: reach each checkpoint, die, come back.
    const camp = generateMap({ music: false, size: 'huge', complexity: 5, checkpoints: 'many', mode: 'campaign', route: 'complex', theme: 'military' });
    const level = camp.level;
    const settings = { ...defaultSettings('spwn-perf', level.id), preventResourceSoftlocks: true };
    const g = headlessGame(level, { settings });
    const pads = (g as unknown as { checkpoints: { x: number; y: number; floor: number; n: number }[] }).checkpoints;
    const back: number[] = [];
    const whole: number[] = [];
    for (const c of pads) {
      g.teleport(c.x, c.y, c.floor);
      g.simulate({}, 0.2);
      if (g.state().checkpoint !== c.n) continue;
      g.setCondition(0);
      const before = g.spawnChecks().length;
      const t0 = performance.now();
      g.backToCheckpoint();
      whole.push(performance.now() - t0);
      for (const r of g.spawnChecks().slice(before)) if (r.pathway === 'checkpoint') back.push(r.ms);
    }
    out.mapSize = `${level.width}x${level.height}, ${level.floors.length} floor(s)`;
    out.checkpointChecks = stats(back);
    out.backToCheckpointWhole = stats(whole);
    // Huge deathmatch with bots: everyone placed at the start, then each bot brought back 20 times.
    const dm = generateMap({ music: false, size: 'huge', complexity: 3, mode: 'deathmatch', theme: 'industrial' } as Parameters<typeof generateMap>[0]);
    const roster: RosterEntry[] = [{ slot: 0, name: 'Me', color: 0, team: 0, bot: false }];
    for (let i = 1; i < 8; i++) roster.push({ slot: i, name: `Bot ${i}`, color: i, team: i % 2, bot: true, skill: 'normal' });
    const mp = { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true };
    const d = headlessGame(dm.level, {
      match: { mode: 'deathmatch', role: 'host', online: false, localSlot: 0, roster, settings: mp },
      settings: defaultSettings('spwn-perf', dm.level.id),
    });
    const starts = d.spawnChecks().filter((r) => r.pathway === 'match-start').map((r) => r.ms);
    const inner = d as unknown as { fighters: Fighter[]; revive(f: Fighter): void };
    const revives: number[] = [];
    for (let k = 0; k < 20; k++)
      for (const f of inner.fighters) {
        if (f.kind !== 'bot') continue;
        f.dead = true;
        const before = d.spawnChecks().length;
        inner.revive(f);
        for (const r of d.spawnChecks().slice(before)) revives.push(r.ms);
        d.simulate({}, 0.05);
      }
    out.dmMapSize = `${dm.level.width}x${dm.level.height}`;
    out.matchStartChecks = stats(starts);
    out.botComebackChecks = stats(revives);
    out.unsafeAsked = d.spawnChecks().filter((r) => r.reasons.length).length;
    out.noneFound = d.spawnChecks().filter((r) => r.result === 'none').length;
    mkdirSync('.agents/spwn', { recursive: true });
    writeFileSync('.agents/spwn/perf.json', JSON.stringify(out, null, 2));
    // eslint-disable-next-line no-console
    console.log('SPWN perf', JSON.stringify(out));
    expect(back.length).toBeGreaterThan(0);
    expect((out.checkpointChecks as { p95: number }).p95).toBeLessThan(50);
    expect((out.botComebackChecks as { p95: number }).p95).toBeLessThan(50);
    void (g as Game);
  });
});
