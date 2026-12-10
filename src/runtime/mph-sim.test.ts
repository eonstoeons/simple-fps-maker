/**
 * MPH playtest harness (mph-sim.ts): bot matches and horde runs with no browser.
 *
 * By default a short smoke run (one versus map each rule, one horde run, one audit) checks the harness works and that
 * nothing is plainly broken. Set MPH_SIM to run the big tables (they print, and are written to .agents/mph/playtest/):
 *   MPH_SIM=versus   deathmatch 4/8 bots and team 2v2/4v4 over many map codes, old vs new spawn rule
 *   MPH_SIM=horde    horde 1/2/4 bots on each difficulty over many codes
 *   MPH_SIM=audit    static map checks over many codes (deathmatch, team, horde) and the camping test
 * MPH_CODES=n picks how many map codes (default 10); MPH_SECONDS the versus length (default 120).
 */
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import {
  auditMap,
  describeCell,
  hordeTable,
  loadMap,
  oneDoorPockets,
  parkTest,
  runHorde,
  runVersus,
  standNear,
  versusTable,
  type HordeResult,
  type SimMap,
  type Spot,
  type VersusResult,
} from './mph-sim';
import { spanAt } from '../project/space';

const RUN = process.env.MPH_SIM ?? '';
const CODES = Number(process.env.MPH_CODES ?? 10);
const SECONDS = Number(process.env.MPH_SECONDS ?? 120);
/** The first map code's number (to split a big run into short ones). */
const FROM = Number(process.env.MPH_FROM ?? 0);
const DT = Number(process.env.MPH_DT ?? 1 / 60);
/** Spawn protection seconds in versus runs (the game's default 2). */
const PROT = Number(process.env.MPH_PROT ?? 2);
/** MPH_AVOID=1: bots find their way round solid props (what a fix would do; the game's bots do not). */
const AVOID = process.env.MPH_AVOID === '1';
const THEMES = ['horror', 'military', 'scifi', 'fantasy', 'industrial', 'urban', 'western', 'hell', 'ancient', 'postapoc', 'zombie', 'wilderness'];
const codes = (n: number) =>
  Array.from({ length: n }, (_, k) => FROM + k).map((i) => `MPH${String.fromCharCode(65 + (i % 26))}-${(1000 + i * 137).toString(36).toUpperCase()}`);
const themeAt = (i: number, shift: number) => THEMES[(FROM + i + shift) % THEMES.length];
const smoke: string[] = [];

function save(name: string, text: string): void {
  const dir = '.agents/mph/playtest';
  mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${name}`, text);
}

describe('playtest harness (smoke)', () => {
  it('a deathmatch map: bots fight, both spawn rules run, the numbers add up', () => {
    const map = loadMap({ mode: 'deathmatch', size: 'small', theme: 'military', complexity: 2, code: 'SMOK-0001' });
    expect(map.starts.length).toBeGreaterThan(1);
    const rows = (['old', 'new'] as const).map((rule) => runVersus(map, { bots: 4, rule, seconds: 45 }));
    smoke.push(versusTable(rows));
    for (const r of rows) {
      expect(r.kills, 'bots kill each other in 45 s').toBeGreaterThan(0);
      expect(r.spawnKills).toBeLessThanOrEqual(r.kills);
      expect(r.play?.kills).toBe(r.kills);
    }
    // The same seed runs the same match.
    expect(runVersus(map, { bots: 4, rule: 'new', seconds: 20 }).deaths).toBe(runVersus(map, { bots: 4, rule: 'new', seconds: 20 }).deaths);
  });

  it('a horde map: a wave comes, is fought and ends', () => {
    const map = loadMap({ mode: 'horde', size: 'small', theme: 'horror', complexity: 2, difficulty: 'easy', code: 'SMOK-0002' });
    const r = runHorde(map, { bots: 2, waves: 1, seconds: 200 });
    smoke.push(hordeTable([r]));
    expect(r.waves.length).toBeGreaterThan(0);
    expect(r.waves[0].spawned).toBeGreaterThan(0);
    expect(r.waves[0].hung, 'the first wave ends').toBe(false);
  });

  it('the audit runs on each mode', () => {
    for (const mode of ['deathmatch', 'team', 'horde'] as const) {
      const map = loadMap({ mode, size: 'small', theme: 'scifi', complexity: 2, code: 'SMOK-0003' });
      const a = auditMap(map);
      smoke.push(`${mode} ${JSON.stringify({ ...a, perches: a.perches.length, pockets: a.pockets.slice(0, 3) })}`);
      expect(a.walkable).toBeGreaterThan(50);
    }
    save('smoke.txt', smoke.join('\n\n'));
  });
});

// ------------------------------------------------------------------ the big runs (MPH_SIM=...)

describe.runIf(RUN.includes('versus'))('versus tables', () => {
  it('deathmatch and team: old vs new spawn rule', () => {
    const rows: VersusResult[] = [];
    const list = codes(CODES);
    list.forEach((code, i) => {
      const theme = themeAt(i, 0);
      for (const [mode, size, bots] of [
        ['deathmatch', 'small', 4],
        ['deathmatch', 'medium', 8],
        ['team', 'small', 4],
        ['team', 'medium', 8],
      ] as const) {
        const map = loadMap({ mode, size, theme, complexity: 3, code });
        for (const rule of ['old', 'new'] as const)
          rows.push(runVersus(map, { bots, rule, seconds: SECONDS, dt: DT, protection: PROT, botsAvoidProps: AVOID }));
      }
    });
    const text = versusTable(rows) + '\n\n' + summary(rows);
    console.log(text);
    const tag = `${FROM}-p${PROT}${AVOID ? '-avoid' : ''}`;
    save(`versus-${tag}.txt`, text);
    save(`versus-${tag}.json`, JSON.stringify(rows, null, 1));
  }, 3_600_000);
});

function summary(rows: VersusResult[]): string {
  const out: string[] = [];
  for (const rule of ['old', 'new'] as const)
    for (const key of ['deathmatch small', 'deathmatch medium', 'team small', 'team medium']) {
      const r = rows.filter((x) => x.rule === rule && x.label.startsWith(key));
      if (!r.length) continue;
      const deaths = r.reduce((s, x) => s + x.deaths, 0);
      const sk = r.reduce((s, x) => s + x.spawnKills, 0);
      const spawns = r.reduce((s, x) => s + x.spawns, 0);
      const seen = r.reduce((s, x) => s + x.seenRate * x.spawns, 0);
      const close = r.reduce((s, x) => s + x.seenCloseRate * x.spawns, 0);
      const fc = r.map((x) => x.firstContact).filter((x): x is number => x !== null);
      const fk = r.map((x) => x.firstKill).filter((x): x is number => x !== null);
      const med = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] : NaN);
      out.push(
        `${rule.padEnd(4)} ${key.padEnd(18)} runs ${r.length}  deaths ${deaths}  spawn kills/100 ${((100 * sk) / Math.max(1, deaths)).toFixed(1)}  seen ${((100 * seen) / Math.max(1, spawns)).toFixed(0)}%  seen<20 ${((100 * close) / Math.max(1, spawns)).toFixed(0)}%  repeat ${r.reduce((s, x) => s + x.repeatStarts, 0)}/${spawns}  contact med ${med(fc)} s  first kill med ${med(fk)} s  kills/min ${(r.reduce((s, x) => s + x.killsPerMinute, 0) / r.length).toFixed(1)}  stuck ${r.reduce((s, x) => s + x.stuck.length, 0)}`,
      );
    }
  return out.join('\n');
}

describe.runIf(RUN.includes('horde'))('horde tables', () => {
  it('1, 2 and 4 bots on each difficulty', () => {
    const rows: HordeResult[] = [];
    codes(CODES).forEach((code, i) => {
      const theme = themeAt(i, 3);
      const size = (FROM + i) % 2 ? 'medium' : 'small';
      for (const difficulty of ['easy', 'medium', 'hard', 'insane'] as const) {
        const map = loadMap({ mode: 'horde', size, theme, complexity: 3, difficulty, code });
        for (const bots of [1, 2, 4]) rows.push(runHorde(map, { bots, waves: Number(process.env.MPH_WAVES ?? 4), seconds: 900, dt: DT }));
      }
    });
    const text = hordeTable(rows);
    console.log(text);
    save(`horde-${FROM}.txt`, text);
    save(`horde-${FROM}.json`, JSON.stringify(rows, null, 1));
  }, 3_600_000);
});

// MPH-8: creatures the stuck rescue keeps bringing back (it was 13-18 times a run on one map, waves 50-123 s instead of
// about 30). MPH_SIM=stuck: 24 codes (every theme, small and medium), medium and hard, 1 and 4 bots, 4 waves.
describe.runIf(RUN.includes('stuck'))('horde: creatures do not keep getting stuck', () => {
  it('few stuck rescues and no long waves over many maps', () => {
    let runs = 0;
    let rescues = 0;
    const bad: string[] = [];
    for (let i = 0; i < 24; i++) {
      const code = `MPH${String.fromCharCode(65 + (i % 26))}-${(1000 + i * 137).toString(36).toUpperCase()}`;
      for (const difficulty of ['medium', 'hard'] as const) {
        const map = loadMap({ mode: 'horde', size: i % 2 ? 'medium' : 'small', theme: THEMES[(i + 3) % THEMES.length] as never, complexity: 3, difficulty, code });
        for (const bots of [1, 4]) {
          const r = runHorde(map, { bots, waves: 4, seconds: 900, dt: DT });
          runs++;
          const res = r.waves.reduce((s, w) => s + w.rescued, 0);
          rescues += res;
          const long = r.waves.filter((w) => w.seconds > 120);
          if (res > 4 || long.length) bad.push(`${map.label} ${difficulty} ${bots} bots: rescued ${res}, waves ${r.waves.map((w) => `${w.seconds}s`).join(' ')}`);
        }
      }
    }
    console.log(`MPH-8 sweep: ${runs} runs, ${rescues} rescues`);
    expect(bad).toEqual([]);
    expect(rescues, 'stuck rescues over every run').toBeLessThanOrEqual(12);
  }, 3_600_000);
});

describe.runIf(RUN.includes('audit'))('map audit', () => {
  it('starts, reachability, power weapons, perches and one-door pockets', () => {
    const lines: string[] = [];
    codes(CODES).forEach((code, i) => {
      const theme = themeAt(i, 5);
      for (const mode of ['deathmatch', 'team', 'horde'] as const)
        for (const size of ['small', 'medium'] as const) {
          const map = loadMap({ mode, size, theme, complexity: 3, code });
          const a = auditMap(map);
          lines.push(
            `${a.label.padEnd(36)} starts ${a.starts} sight ${a.sightPairs.length} deadEnd ${a.deadEnds.length} noReachItems ${a.unreachableItems.length} noReachEntries ${a.unreachableEntries.length} powerByStart ${a.powerByStart.length} teamBias ${a.teamBias.length} perches ${a.perches.length} pockets ${a.pockets.length}`,
          );
          const detail = {
            sight: a.sightPairs,
            deadEnds: a.deadEnds,
            items: a.unreachableItems,
            entries: a.unreachableEntries,
            power: a.powerByStart,
            bias: a.teamBias,
            perches: a.perches.slice(0, 5),
            pockets: a.pockets.slice(0, 4),
          };
          lines.push('   ' + JSON.stringify(detail));
        }
    });
    const text = lines.join('\n');
    console.log(text);
    save(`audit-${FROM}.txt`, text);
  }, 3_600_000);
});

describe.runIf(RUN.includes('park'))('camping test', () => {
  it('fighters parked in one-door pockets and on perches vs at the start', () => {
    const lines: string[] = [];
    codes(CODES).forEach((code, i) => {
      const theme = themeAt(i, 7);
      const map: SimMap = loadMap({ mode: 'horde', size: (FROM + i) % 2 ? 'medium' : 'small', theme, complexity: 3, difficulty: 'medium', code });
      const s = map.starts[0];
      const root = spanAt(map.space, Math.floor(s.x), Math.floor(s.y), s.z + 0.01);
      const pockets = oneDoorPockets(map, root, 0.2).slice(0, 2);
      const perch = auditMap(map).perches[0];
      const spots: { what: string; at: Spot | Spot[] }[] = [
        { what: 'start', at: { x: s.x, y: s.y, z: s.z } },
        ...pockets.map((p) => ({ what: `pocket ${p.pocket} door ${p.door.x},${p.door.y}`, at: { x: p.x + 0.5, y: p.y + 0.5, z: p.z } })),
        // One fighter standing on each entry (fighters = bots + 1; entries beyond that stay open).
        { what: `on the ${map.hordeSpots.length} entries`, at: map.hordeSpots.map(({ x, y, z }) => ({ x, y, z })) },
      ];
      // A funnel: every entry but one blocked by a fighter standing on it, one fighter 3.5 cells from the open one.
      const open = map.hordeSpots[0];
      const camp = open ? standNear(map, open, 3.5) : null;
      if (camp && map.hordeSpots.length > 1)
        spots.push({ what: 'funnel: 1 open entry', at: [camp, ...map.hordeSpots.slice(1).map(({ x, y, z }) => ({ x, y, z }))] });
      if (perch) spots.push({ what: 'perch', at: { x: perch.x + 0.5, y: perch.y + 0.5, z: perch.z } });
      for (const sp of spots) {
        const bots = Array.isArray(sp.at) ? Math.max(1, sp.at.length - 1) : 2;
        const r = parkTest(map, sp.at, { bots, waves: 3, seconds: 600, waveLimit: 150, dt: DT });
        const where = Array.isArray(sp.at) ? '' : `at ${sp.at.x.toFixed(1)},${sp.at.y.toFixed(1)},${sp.at.z}`;
        lines.push(
          `${map.label.padEnd(36)} ${sp.what.padEnd(26)} ${where.padEnd(16)} fighters ${bots + 1} waves ${r.waves} dmg/wave ${r.damagePerWave} stuck/wave ${r.stuckPerWave} unreached/wave ${r.neverReachedPerWave} refused ${r.refused}${r.hung ? ' HUNG' : ''} ${r.result ?? ''}`,
        );
      }
    });
    const text = lines.join('\n');
    console.log(text);
    save(`park-${FROM}.txt`, text);
  }, 3_600_000);
});

/** MPH_SIM=inspect MPH_INSPECT="team|small|industrial|MPHE-170|14,23;28,23": what is at those cells (inspect.txt). */
describe.runIf(RUN.includes('inspect'))('look at cells', () => {
  it('prints the cells', () => {
    const out: string[] = [];
    for (const one of (process.env.MPH_INSPECT ?? '').split('/')) {
      const [mode, size, theme, code, cells, difficulty] = one.split('|');
      const map = loadMap({
        mode: mode as SimMap['mode'],
        size: size as 'small',
        theme,
        complexity: 3,
        code,
        ...(difficulty ? { difficulty: difficulty as 'medium' } : {}),
      });
      out.push(`== ${map.label}`);
      for (const xy of (cells ?? '').split(';')) {
        const [x, y] = xy.split(',').map(Number);
        out.push(describeCell(map, x, y));
      }
    }
    save('inspect.txt', out.join('\n'));
  });
});
