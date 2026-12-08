/**
 * PT2 adversarial playtest: generated team maps with the hill / points / flags.
 *  1. static: walking steps (the enemies' Nav: real spans, climbs, drops) from each team's starts to every marker;
 *  2. bot matches (the mph-sim arena with objectives wired in as game.ts does): who holds what, captures, stuck bots.
 * Env: PT2_MAPS (how many codes), PT2_SECONDS, PT2_DT, PT2_BOTS, PT2_PART ('static' | 'sim' | 'all').
 */
import { describe, expect, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { Arena, loadMap, objectivesFor, type SimMap } from '../../.agents/mph/pt2/sim';
import { spanAt, standHeight } from '../project/space';
import { FAR, Nav } from './nav';
import { DEFAULT_MULTIPLAYER, type TeamGoal } from '../project/multiplayer';

import { HILL_RADIUS, POINT_RADIUS, makeObjectives } from './objectives';

const MAPS = Number(process.env.PT2_MAPS ?? 6);
const SECONDS = Number(process.env.PT2_SECONDS ?? 150);
const DT = Number(process.env.PT2_DT ?? 1 / 60);
const BOTS = Number(process.env.PT2_BOTS ?? 6);
const PART = process.env.PT2_PART ?? 'all';
const OUT = '.agents/mph/pt2/';
const THEMES = ['horror', 'military', 'scifi', 'fantasy', 'industrial', 'urban', 'western', 'hell', 'ancient', 'postapoc', 'zombie', 'wilderness'];
const SIZES = ['small', 'medium', 'large'] as const;

function maps(): SimMap[] {
  const out: SimMap[] = [];
  for (let i = 0; i < MAPS; i++) {
    if (process.env.PT2_ONLY && !process.env.PT2_ONLY.split(",").includes(String(i))) continue;
    const code = `PT2${String.fromCharCode(65 + i)}-${1000 + i * 37}`;
    out.push(loadMap({ mode: 'team', size: SIZES[i % SIZES.length], theme: THEMES[(i * 5) % THEMES.length], complexity: 3, code }, 'team'));
  }
  return out;
}

const spanOf = (m: SimMap, s: { x: number; y: number; z: number }) => spanAt(m.space, Math.floor(s.x), Math.floor(s.y), s.z + 0.01);

/** Steps from each team's starts to a spot: [red min, red mean, blue min, blue mean] (FAR: unreachable). */
function walks(m: SimMap, spot: { x: number; y: number; z: number }) {
  const nav = new Nav(m.space);
  nav.build([spanOf(m, spot)].filter((s) => s >= 0), () => false, 100000);
  const of = (team: number) => {
    const d = m.starts.filter((s) => s.team === team).map((s) => nav.dist[spanOf(m, s)] ?? FAR);
    const ok = d.filter((v) => v < FAR);
    return { min: ok.length ? Math.min(...ok) : FAR, mean: ok.length ? Math.round(ok.reduce((a, b) => a + b, 0) / ok.length) : FAR, unreachable: d.length - ok.length, n: d.length };
  };
  return { red: of(0), blue: of(1) };
}

describe.runIf(PART === 'all' || PART === 'static')('PT2 static fairness of generated markers', () => {
  it('walk steps from red and blue starts to the hill, the points and the flags', () => {
    const rows: string[] = [];
    const json: unknown[] = [];
    let worstHill = 0;
    let missing = 0;
    for (const m of maps()) {
      const st = objectivesFor(m, 'hill');
      const pts = objectivesFor(m, 'points');
      const fl = objectivesFor(m, 'flag');
      const red = m.starts.filter((s) => s.team === 0).length;
      const blue = m.starts.filter((s) => s.team === 1).length;
      const line: Record<string, unknown> = { map: m.label, w: m.level.width, h: m.level.height, floors: m.level.floors.length, redStarts: red, blueStarts: blue };
      if (!st.zones.length) missing++;
      if (st.zones[0]) {
        const w = walks(m, st.zones[0]);
        line.hill = w;
        worstHill = Math.max(worstHill, Math.abs(w.red.min - w.blue.min));
      }
      line.points = pts.zones.map((z) => walks(m, z));
      if (fl.flags.length) {
        // A capture run: from your starts to their flag, then back to yours.
        const rf = walks(m, { x: fl.flags[0].homeX, y: fl.flags[0].homeY, z: fl.flags[0].homeZ });
        const bf = walks(m, { x: fl.flags[1].homeX, y: fl.flags[1].homeY, z: fl.flags[1].homeZ });
        line.flags = { redToBlueFlag: bf.red, blueToRedFlag: rf.blue, redOwnFlag: rf.red, blueOwnFlag: bf.blue, flagGapEuclid: Math.round(Math.hypot(fl.flags[0].homeX - fl.flags[1].homeX, fl.flags[0].homeY - fl.flags[1].homeY)) };
      } else line.flags = null;
      json.push(line);
      const h = line.hill as ReturnType<typeof walks> | undefined;
      const f = line.flags as { redToBlueFlag: { min: number }; blueToRedFlag: { min: number }; redOwnFlag: { min: number }; blueOwnFlag: { min: number } } | null;
      rows.push(
        `${m.label.padEnd(36)} starts r${red}/b${blue}  hill ${h ? `${h.red.min}/${h.blue.min} (mean ${h.red.mean}/${h.blue.mean}${h.red.unreachable + h.blue.unreachable ? ' UNREACH' : ''})` : 'NONE'}  points ${(line.points as ReturnType<typeof walks>[]).map((p) => `${p.red.min}/${p.blue.min}`).join(' ') || 'NONE'}  flags ${f ? `attack ${f.redToBlueFlag.min}/${f.blueToRedFlag.min} own ${f.redOwnFlag.min}/${f.blueOwnFlag.min}` : 'NONE'}`,
      );
    }
    const text = rows.join('\n');
    console.log(text);
    writeFileSync(`${OUT}static.txt`, text);
    writeFileSync(`${OUT}static.json`, JSON.stringify(json, null, 1));
    console.log('worst hill gap (min steps)', worstHill, 'maps without a hill marker', missing);
    expect(missing).toBe(0);
  }, 600000);
});

interface SimRow {
  map: string;
  goal: TeamGoal;
  seconds: number;
  score: [number, number];
  result: string | null;
  /** hill: seconds red held / blue held / contested / empty. points: point-seconds held red / blue. */
  held: number[];
  /** Per bot: share of alive seconds inside any zone (hill/points). */
  inZone: number[];
  firstIn: (number | null)[];
  events: Record<string, number>;
  stuck: number;
  stuckAt: string[];
  /** MPH: Capture the Flag: bots standing by their own flag's home (guarding it, or a carrier waiting there): not stuck. */
  guarding?: number;
  /** MPH: pinned: stayed inside 2 × 2 cells for 10 s, out of the zones and away from its own flag (a jam, not a round trip). */
  pinned?: number;
  pinnedAt?: string[];
  /** MPH: what each stuck bot was doing (slot, team, spot, its goal, carrying). */
  stuckInfo?: string[];
  kills: number;
  maxPointsOneTeam?: number;
  visited?: boolean[];
}

function runGoal(m: SimMap, goal: TeamGoal, seed: number): SimRow {
  const a = new Arena(m, {
    seed,
    bots: BOTS,
    botsAvoidProps: process.env.PT2_AVOID === '1',
    mp: { team: { ...DEFAULT_MULTIPLAYER.team, goal, hillScore: 0, pointScore: 0, flagScore: 0, timeLimit: 0, fragLimit: 0, spawnProtection: 2 } },
  });
  const st = a.match.objectives ?? makeObjectives('hill', {});
  if (process.env.PT2_MIRROR_HILL === '1') {
    // Move the hill (and the middle point, which is the hill's cell) to its mirror twin across the map's middle.
    const hill = m.level.floors[0].things.find((t) => t.type === 'mp_hill');
    for (const z of st.zones)
      if (hill && Math.abs(z.x - hill.x) < 0.01 && Math.abs(z.y - hill.y) < 0.01) {
        z.x = m.level.width - z.x;
        z.z = standHeight(m.space, 0, z.x, z.y);
      }
  }
  const held = [0, 0, 0, 0];
  const inZone = a.fighters.map(() => 0);
  const alive = a.fighters.map(() => 0);
  const firstIn: (number | null)[] = a.fighters.map(() => null);
  const visited = st.zones.map(() => false);
  let maxPts = 0;
  let next = 0;
  let stuck = 0;
  let guarding = 0;
  let pinned = 0;
  const pinnedAt: string[] = [];
  const stuckInfo: string[] = [];
  const stuckAt: string[] = [];
  const trail: { x: number; y: number }[][] = a.fighters.map(() => []);
  // MPH-10: what each bot was doing each second (for the trail of a stuck one).
  const notes: string[][] = a.fighters.map(() => []);
  while (a.time < SECONDS && !a.over) {
    a.tick(DT);
    if (a.time >= next) {
      next += 1;
      if (goal === 'hill' && st.zones[0]) {
        const z = st.zones[0];
        held[z.contested ? 2 : z.owner === 0 ? 0 : z.owner === 1 ? 1 : 3]++;
      }
      if (goal === 'flag' && st.flags.length === 2) {
        if (st.flags[0].state === 'carried' && st.flags[1].state === 'carried') held[2]++;
        else if (st.flags.some((f) => f.state === 'carried')) held[3]++;
      }
      if (goal === 'points') {
        for (const z of st.zones) if (z.owner === 0 || z.owner === 1) held[z.owner]++;
        for (const t of [0, 1]) maxPts = Math.max(maxPts, st.zones.filter((z) => z.owner === t).length);
      }
      a.fighters.forEach((f, i) => {
        if (f.dead || f.left) {
          trail[i] = [];
          return;
        }
        alive[i]++;
        trail[i].push({ x: f.p.x, y: f.p.y });
        {
          const bb = a.bots.get(f);
          const gg = bb?.goal;
          notes[i].push(
            `${f.p.x.toFixed(0)},${f.p.y.toFixed(0)},${f.p.z.toFixed(1)}:${gg ? `${gg.why[0]}>${gg.x.toFixed(0)},${gg.y.toFixed(0)}` : '-'}${bb?.foe ? 'F' : ''}${bb && bb.detourUntil > a.time ? 'D' : ''}h${Math.round(f.health)}`,
          );
          if (notes[i].length > 11) notes[i].shift();
        }
        if (trail[i].length > 10) {
          const o = trail[i].shift()!;
          const xs = trail[i].map((q) => q.x);
          const ys = trail[i].map((q) => q.y);
          const spread = `${(Math.max(...xs) - Math.min(...xs)).toFixed(1)}x${(Math.max(...ys) - Math.min(...ys)).toFixed(1)}`;
          const inAny = st.zones.some((z) => Math.hypot(f.p.x - z.x, f.p.y - z.y) <= z.r + 1);
          const home = st.flags.find((g) => g.team === f.team);
          const byHome = !!home && Math.hypot(f.p.x - home.homeX, f.p.y - home.homeY) <= 4;
          const nearHome = !!home && Math.hypot(f.p.x - home.homeX, f.p.y - home.homeY) <= 8;
          if (!inAny && !nearHome && Math.hypot(o.x - f.p.x, o.y - f.p.y) < 1 && Math.max(...xs) - Math.min(...xs) < 2 && Math.max(...ys) - Math.min(...ys) < 2) {
            pinned++;
            if (pinnedAt.length < 8) pinnedAt.push(`${f.slot}@${f.p.x.toFixed(1)},${f.p.y.toFixed(1)},${f.p.z.toFixed(1)}${a.bots.get(f)?.foe ? 'F' : ''}`);
          }
          if (!inAny && Math.hypot(o.x - f.p.x, o.y - f.p.y) < 1) {
            if (byHome) guarding++;
            else {
              stuck++;
              stuckAt.push(`${f.slot}@${Math.round(f.p.x)},${Math.round(f.p.y)}`);
              const b = a.bots.get(f);
              const g = b?.goal;
              const carry = st.flags.some((q) => q.state === 'carried' && q.carrier === f.slot);
              if (stuckInfo.length < 12 && process.env.PT2_TRAIL === '1') stuckInfo.push(`   trail ${notes[i].join(' ')}`);
              if (stuckInfo.length < 12)
                stuckInfo.push(
                  `t${Math.round(a.time)} s${f.slot}/T${f.team} spread ${spread}${b?.foe ? ' FOE' : ''} at ${f.p.x.toFixed(1)},${f.p.y.toFixed(1)},${f.p.z.toFixed(1)} goal ${g ? `${g.why}@${g.x.toFixed(1)},${g.y.toFixed(1)}` : 'none'}${carry ? ' CARRY' : ''} flags ${st.flags.map((q) => `${q.state}${q.state === 'carried' ? q.carrier : ''}@${q.x.toFixed(0)},${q.y.toFixed(0)}`).join('|')}`,
                );
            }
            trail[i] = [];
          }
        }
        st.zones.forEach((z, k) => {
          if (Math.hypot(f.p.x - z.x, f.p.y - z.y) <= z.r && Math.abs(f.p.z - z.z) < 4) {
            visited[k] = true;
            inZone[i]++;
            firstIn[i] ??= Math.round(a.time);
          }
        });
      });
    }
  }
  const events: Record<string, number> = {};
  for (const line of a.announcements) {
    const k = /has the (red|blue) flag/.test(line)
      ? 'pickup'
      : /captured the red/.test(line)
        ? 'cap-by-blue'
        : /captured the blue/.test(line)
          ? 'cap-by-red'
          : /flag is down/.test(line)
            ? 'drop'
            : /sent the .* flag home/.test(line)
              ? 'returned'
              : /went back to base/.test(line)
                ? 'auto-home'
                : /team took Point/.test(line)
                  ? 'point-taken'
                  : /neutral again/.test(line)
                    ? 'point-neutral'
                    : /holds the hill/.test(line)
                      ? 'hill-change'
                      : null;
    if (k) events[k] = (events[k] ?? 0) + 1;
  }
  return {
    map: m.label,
    goal,
    seconds: Math.round(a.time),
    score: goal === 'kills' ? ([...a.match.teamScores] as [number, number]) : ([...st.score] as [number, number]),
    result: a.match.result,
    held,
    inZone: inZone.map((v, i) => (alive[i] ? Math.round((100 * v) / alive[i]) : 0)),
    firstIn,
    events,
    stuck,
    stuckAt: stuckAt.slice(0, 6),
    ...(goal === 'flag' ? { guarding, stuckInfo } : {}),
    pinned,
    pinnedAt,
    kills: a.kills,
    ...(goal === 'points' ? { maxPointsOneTeam: maxPts, visited } : {}),
  };
}

describe.runIf(PART === 'all' || PART === 'sim')('PT2 bot matches on generated team maps', () => {
  it('hill, points and flag: who holds what', () => {
    const rows: SimRow[] = [];
    const goals = (process.env.PT2_GOALS ?? 'hill,points,flag').split(',') as TeamGoal[];
    for (const m of maps()) {
      for (const goal of goals) {
        const t0 = Date.now();
        for (const seed of (process.env.PT2_SEEDS ?? '1234').split(',').map(Number)) {
        const r = runGoal(m, goal, seed);
        rows.push(r);
        console.log(
          `${r.map.padEnd(36)} ${goal.padEnd(6)} score ${r.score.join('-')} held ${r.held.join('/')} inZone% ${r.inZone.join(',')} firstIn ${r.firstIn.join(',')} ev ${JSON.stringify(r.events)} kills ${r.kills} stuck ${r.stuck} ${r.stuckAt.join(' ')}${r.visited ? ` visited ${r.visited.map((v) => (v ? 1 : 0)).join('')} maxPts ${r.maxPointsOneTeam}` : ''} (${Date.now() - t0} ms)`,
        );
        }
      }
    }
    writeFileSync(`.agents/arena/sim-${process.env.PT2_TAG ?? 'run'}.json`, JSON.stringify(rows, null, 1));
    expect(rows.length).toBeGreaterThan(0);
  }, 3600000);
});

// keep the radii in the log for reference
console.log('PT2 radii: hill', HILL_RADIUS, 'point', POINT_RADIUS);
