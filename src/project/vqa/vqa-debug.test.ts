/** VQA: debug probes, all off by default (each behind its own VQA_DBG* switch); run one with -t and its switch. */
import { it } from 'vitest';
import { buildSpace } from '../space';
import { playBot } from '../playable/bot';
import { floorTargets, islands, liftHall, startOf, stepsFrom, teleportEdges, twoStorey, withStartAt, withExitAt } from './vqa-floors.test';
import { stuckDiagnosis } from './vqa-stuck.test';

it.skipIf(process.env.VQA_DBG !== '1')(
  'VQA debug: stairs back trip and lift targets',
  () => {
    for (const [name, level] of [
      ['stairs', twoStorey(true)],
      ['lift16', liftHall(16)],
      ['lift12', liftHall(12)],
    ] as const) {
      const space = buildSpace(level);
      const start = startOf(level, space)!;
      const steps = stepsFrom(space, [start.span], teleportEdges(level, space));
      const t = floorTargets(level, space, start, steps);
      console.log(name, 'start', JSON.stringify(start), 'targets', JSON.stringify(t.map((q) => [q.kind, q.f, q.x, q.y, q.z, q.steps])));
      console.log(name, 'islands', JSON.stringify(islands(level, space, steps).map((i) => [i.cells, i.zMin, i.zMax, i.floors])));
      for (const q of t) {
        for (const [dir, l] of [
          ['to', withExitAt(level, q)],
          ['back', withStartAt(level, q)],
        ] as const) {
          const lines: string[] = [];
          const b = playBot(l, {
            difficulty: 'medium',
            maxSeconds: 120,
            jump: false,
            trace: (s) => lines.push(s),
          });
          console.log(name, q.kind, dir, b.finished, b.reason, 'stuck', JSON.stringify(b.stuckAt), 'detours', b.detours.slice(0, 5).join(' | '));
          if (!b.finished) console.log(lines.slice(0, 12).join('\n'), '\n...\n', lines.slice(-12).join('\n'));
        }
      }
    }
  },
  120_000,
);

it.skipIf(process.env.VQA_DBG !== '1')(
  'VQA debug: the jammed clump on HS2N-AMC2 (floors item 7)',
  async () => {
    const { generateMap } = await import('../generator');
    const { headlessGame } = await import('../playable/headless');
    const { floorsOptions } = await import('./vqa-floors.test');
    const o = floorsOptions(7);
    const r = generateMap(o);
    console.log('opts', JSON.stringify(o), 'ok', r.ok);
    const story = {
      sequences: r.sequences ?? [],
      documents: r.documents,
      speakers: r.speakers ?? [],
      dialogues: r.dialogues ?? [],
    } as never;
    const g = headlessGame(r.level, { story, difficulty: o.difficulty });
    type E = {
      id: string;
      x: number;
      y: number;
      z: number;
      span: number;
      mode: string;
      awake: boolean;
      seesPlayer: boolean;
      stuck: number;
      jam: number;
      def: { id: string; radius: number; moves?: string; swims?: boolean };
      body: { r: number };
    };
    const I = g as unknown as {
      enemies: E[];
      nav: { dist: Int32Array };
      player: { x: number; y: number; z: number };
    };
    g.setCondition(200, 100);
    g.wakeAll();
    for (let t = 0; t < 30; t += 0.25) {
      g.setCondition(200, 100);
      g.simulate({}, 0.25);
    }
    const near = I.enemies.filter((e) => Math.hypot(e.x - 15, e.y - 98.5) < 3 || Math.hypot(e.x - 32, e.y - 98.5) < 3);
    console.log('player', JSON.stringify(I.player));
    for (const e of near)
      console.log(
        'enemy',
        e.id,
        e.def.id,
        'r',
        e.def.radius,
        'moves',
        e.def.moves,
        'at',
        e.x.toFixed(2),
        e.y.toFixed(2),
        e.z.toFixed(2),
        'mode',
        e.mode,
        'awake',
        e.awake,
        'sees',
        e.seesPlayer,
        'stuck',
        e.stuck?.toFixed?.(1),
        'jam',
        e.jam?.toFixed?.(1),
        'dist',
        I.nav.dist[e.span],
      );
    const f = r.level.floors[0];
    for (const [cx, cy] of [
      [15, 98],
      [32, 98],
    ])
      for (let y = cy - 2; y <= cy + 2; y++) {
        const row: string[] = [];
        for (let x = cx - 4; x <= cx + 4; x++) {
          const c = f.cells[y * f.width + x];
          row.push(
            c.kind === 'wall'
              ? '#####'
              : `${c.door ? 'D' : c.window ? 'W' : c.lift ? 'L' : c.water ? '~' : c.stairs !== undefined ? 'S' : '.'}${c.floorHeight}/${c.ceilingHeight}`.padEnd(
                  5,
                ),
          );
        }
        console.log(`y${y} x${cx - 4}..${cx + 4}: ${row.join(' ')}`);
      }
  },
  120_000,
);

/** The options of the maps to look at: VQA_SRC (a storeys jsonl, the lines VQA_PICK keeps) or DENS's DUPS seeds VQA_ITEMS. */
async function pickMaps(keep: (l: { floors?: number; upEnemies?: { noWay?: string[]; notCome?: string[] } | null }) => boolean) {
  const { readFileSync } = await import('node:fs');
  if (process.env.VQA_SRC)
    return readFileSync(process.env.VQA_SRC, 'utf8')
      .split(String.fromCharCode(10))
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as { opts: Record<string, unknown>; floors?: number; upEnemies?: { noWay?: string[]; notCome?: string[] } | null })
      .filter(keep)
      .map((l) => l.opts);
  const th = ['military', 'horror', 'scifi', 'industrial', 'urban'];
  return (process.env.VQA_ITEMS ?? '2,4,10,11')
    .split(',')
    .map(Number)
    .map((k) => ({
      mode: k % 4 === 3 ? 'coop' : 'campaign',
      theme: th[k % 5],
      size: ['medium', 'large', 'huge'][k % 3],
      complexity: 4 + (k % 2),
      code: `DUPS-${String(k).padStart(4, '0')}`,
      difficulty: 'medium',
      music: false,
    }));
}

/**
 * VQA_DBG_UP=1: every woken enemy, upstairs and on the ground, by its walking distance from the start (doors open,
 * no step cap): has the game a way at the start (its own map: 400 steps, closed key and switch doors, solid props),
 * did it come in 30 s, and why not when it has no way. Fliers listed one by one (keepAway). And stair 9018 on
 * DUPS-0004: its cells and what stands at its foot.
 */
it.skipIf(process.env.VQA_DBG_UP !== '1')(
  'VQA debug: upstairs enemies with no way at the start',
  async () => {
    const { generateMap } = await import('../generator');
    const { solidRadius } = await import('../presets');
    const { headlessGame } = await import('../playable/headless');
    const { Nav, FAR } = await import('../../runtime/nav');
    const { spanAt } = await import('../space');
    const maps = await pickMaps((l) => !!(l.upEnemies?.noWay?.length || l.upEnemies?.notCome?.length));
    const SECS = Number(process.env.VQA_SECONDS ?? 30);
    const bucket = (d: number) => (d < 100 ? '<100' : d < 200 ? '100-199' : d < 400 ? '200-399' : d < 800 ? '400-799' : '800+');
    for (const o of maps) {
      const r = generateMap(o as never);
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as never;
      const level = r.level;
      const d = ((o as { difficulty?: string }).difficulty ?? 'medium') as never;
      const up = new Set<string>();
      level.floors.forEach((fl, f) => f > 0 && fl.things.forEach((t) => up.add(t.id)));
      const cause = new Map(stuckDiagnosis(level, story, d, null, 0.25).noWay.map((n) => [n.id, n.cause] as const));
      const g = headlessGame(level, { story, difficulty: d });
      type E = {
        id: string;
        x: number;
        y: number;
        z: number;
        span: number;
        mode: string;
        seesPlayer: boolean;
        def: { id?: string; radius: number; moves?: string; swims?: boolean; keepAway?: number };
      };
      const I = g as unknown as {
        enemies: E[];
        nav: InstanceType<typeof Nav>;
        flyNav?: InstanceType<typeof Nav>;
        dryNav?: InstanceType<typeof Nav>;
        space: never;
        hasWater: boolean;
        player: { x: number; y: number; z: number };
      };
      g.setCondition(200, 100);
      g.wakeAll();
      g.simulate({}, 0.05);
      const src = spanAt(I.space, Math.floor(I.player.x), Math.floor(I.player.y), I.player.z + 0.01);
      const full = new Map<string, Int32Array | Float64Array | number[]>();
      const kindOf = (e: E): boolean | 'dry' => (e.def.moves === 'fly' ? true : !e.def.swims && I.hasWater ? 'dry' : false);
      const fullDist = (e: E) => {
        const k = String(kindOf(e));
        if (!full.has(k)) {
          const n = new Nav(I.space, kindOf(e));
          n.build(src, () => false, 1 << 20, true);
          full.set(k, n.dist as never);
        }
        return (full.get(k) as number[])[e.span];
      };
      const navOf = (e: E) => (e.def.moves === 'fly' && I.flyNav ? I.flyNav : !e.def.swims && I.dryNav ? I.dryNav : I.nav);
      const ws = I.enemies
        .filter((e) => e.mode !== 'dead' && e.def.moves !== 'static')
        .map((e) => ({ e, up: up.has(e.id), d0: navOf(e).dist[e.span], full: fullDist(e), minD: navOf(e).dist[e.span], saw: false, z0: e.z, down: false }));
      for (let t = 0; t < SECS; t += 0.25) {
        g.setCondition(200, 100);
        g.simulate({}, 0.25);
        for (const w of ws) {
          if (w.e.mode === 'dead') continue;
          const dd = navOf(w.e).dist[w.e.span];
          if (dd < w.minD) w.minD = dd;
          if (w.e.seesPlayer || w.e.mode === 'attack') w.saw = true;
          if (w.z0 - w.e.z >= 4) w.down = true;
        }
      }
      try {
        g.stop();
      } catch {
        /* headless */
      }
      const table: Record<string, Record<string, { n: number; way: number; came: number; why: Record<string, number> }>> = { ground: {}, up: {} };
      for (const w of ws) {
        const row = (table[w.up ? 'up' : 'ground'][w.full >= FAR ? 'none' : bucket(w.full)] ??= { n: 0, way: 0, came: 0, why: {} });
        row.n++;
        if (w.d0 < FAR) {
          row.way++;
          if (w.saw || w.minD <= Math.max(4, w.d0 / 2)) row.came++;
        } else {
          const c = cause.get(w.e.id) ?? '?';
          row.why[c] = (row.why[c] ?? 0) + 1;
        }
      }
      const code = (o as { code: string }).code;
      console.log(`DBGUP ${code} floors ${level.floors.length} enemies ${ws.length} (up ${ws.filter((w) => w.up).length}) ${JSON.stringify(table)}`);
      for (const w of ws.filter((q) => q.up && q.d0 >= FAR))
        console.log(
          `DBGUP   up no-way ${w.e.id} ${w.e.def.id} at (${w.e.x.toFixed(1)}, ${w.e.y.toFixed(1)}, z ${w.e.z}) walk ${w.full} cause ${cause.get(w.e.id) ?? '?'}`,
        );
      for (const w of ws.filter((q) => q.e.def.moves === 'fly'))
        console.log(
          `DBGUP   flier ${w.up ? 'up' : 'ground'} ${w.e.def.id} keepAway ${w.e.def.keepAway} at (${w.e.x.toFixed(1)}, ${w.e.y.toFixed(1)}, z ${w.e.z.toFixed(1)}) d0 ${w.d0} best ${w.minD} saw ${w.saw} walk ${w.full}`,
        );
      if (code === 'DUPS-0004') {
        level.floors.forEach((fl, f) => {
          const cells: string[] = [];
          fl.cells.forEach((c, i) => {
            if (c.stairs === 9018) cells.push(`(${i % fl.width},${Math.floor(i / fl.width)}) fh ${c.floorHeight}`);
          });
          if (cells.length) console.log(`DBGUP 9018 f${f}: ${cells.join(' ')}`);
          for (const t of fl.things)
            if (Math.abs(t.x - 51.5) <= 1.5 && Math.abs(t.y - 50.5) <= 1.5)
              console.log(
                `DBGUP 9018 near f${f}: ${t.type} (${t.x}, ${t.y}) art ${String(t.props.art)} solid ${String(t.props.solid)} size ${String(t.props.size)} solidRadius ${solidRadius(t)}`,
              );
        });
      }
    }
  },
  1_200_000,
);

/**
 * VQA_DBG_ROUTE=1: for each map with floors above, does the shortest walk from the start to the nearest exit (doors
 * open, teleporters followed) pass over a floor above, and where the checkpoints are (per floor).
 */
it.skipIf(process.env.VQA_DBG_ROUTE !== '1')(
  'VQA debug: does the route to the exit pass a floor above',
  async () => {
    const { generateMap } = await import('../generator');
    const { buildSpace, cellSpan } = await import('../space');
    const { startOf, stepsFrom, teleportEdges } = await import('./vqa-floors.test');
    const maps = await pickMaps((l) => (l.floors ?? 1) > 1);
    for (const o of maps) {
      const r = generateMap(o as never);
      const level = r.level;
      if (level.floors.length < 2) continue;
      const space = buildSpace(level);
      const start = startOf(level, space);
      const tele = teleportEdges(level, space);
      const exits: number[] = [];
      level.floors.forEach((fl, f) => fl.things.forEach((t) => t.type === 'exit' && exits.push(cellSpan(space, f, Math.floor(t.x), Math.floor(t.y)))));
      const code = (o as { code: string }).code;
      const cks = level.floors.map((fl) => fl.things.filter((t) => t.type === 'checkpoint').length);
      if (!start || !exits.length) {
        console.log(`DBGROUTE ${code} floors ${level.floors.length} start ${!!start} exits ${exits.length} checkpoints/floor ${JSON.stringify(cks)}`);
        continue;
      }
      const dS = stepsFrom(space, [start.span], tele);
      const dE = stepsFrom(space, exits, tele, true);
      const best = Math.min(...exits.filter((e) => e >= 0 && dS[e] >= 0).map((e) => dS[e]));
      let onRoute = 0;
      let onRouteUp = 0;
      const upFloors = new Set<number>();
      for (let s = 0; s < space.spanCount; s++)
        if (dS[s] >= 0 && dE[s] >= 0 && dS[s] + dE[s] === best) {
          onRoute++;
          if (space.floorOf[s] > 0) {
            onRouteUp++;
            upFloors.add(space.floorOf[s]);
          }
        }
      const exitFloors = [...new Set(exits.filter((e) => e >= 0).map((e) => space.floorOf[e]))];
      console.log(
        `DBGROUTE ${code} floors ${level.floors.length} route ${best} steps; spans on a shortest route ${onRoute}, on a floor above ${onRouteUp} (floors ${JSON.stringify([...upFloors])}); exit on floor ${JSON.stringify(exitFloors)}; start floor ${start.f}; checkpoints/floor ${JSON.stringify(cks)}`,
      );
    }
  },
  600_000,
);

/**
 * VQA_DBG_UPCMP=1: the two one-floor maps of the 200-map run that differ with UPSTAIRS on and off (TNLK-H7B2,
 * M2ZY-2AC2). Same switch twice (is the generator repeatable here?), then on against off: what differs; and per
 * attempt (buildOnce), with each switch: storey parts, floors above, floors in the level, check, score.
 */
it.skipIf(process.env.VQA_DBG_UPCMP !== '1')(
  'VQA debug: UPSTAIRS on and off on one-floor maps',
  async () => {
    const { generateMap, buildOnce, normalizeOptions, DEFAULT_CONTEXT } = await import('../generator');
    const { UPSTAIRS } = await import('../generator/populate');
    const { levelsFingerprint } = await import('../normalize');
    const base = { mode: 'campaign', boss: false, maze: false, route: 'straightforward' };
    const list = [
      { ...base, theme: 'hell', setting: 'random', size: 'small', complexity: 5, difficulty: 'medium', layout: 'auto', code: 'TNLK-H7B2' },
      { ...base, theme: 'hell', setting: 'fortress', size: 'huge', complexity: 2, difficulty: 'insane', layout: 'grid', code: 'M2ZY-2AC2' },
    ];
    const withSwitch = <T>(on: boolean, f: () => T): T => {
      const was = UPSTAIRS.on;
      UPSTAIRS.on = on;
      try {
        return f();
      } finally {
        UPSTAIRS.on = was;
      }
    };
    for (const o of list) {
      const gen = (on: boolean) => withSwitch(on, () => generateMap(o as never));
      const a1 = gen(false);
      const a2 = gen(false);
      const b1 = gen(true);
      const b2 = gen(true);
      const fp = (r: typeof a1) => levelsFingerprint([r.level]);
      const info = (r: typeof a1) => {
        const x = r as unknown as { attempt?: number; storeys?: unknown[]; summary?: { storeyNotes?: string[] } };
        return `floors ${r.level.floors.length} attempt ${x.attempt} storeys ${x.storeys?.length ?? 0} notes ${JSON.stringify(x.summary?.storeyNotes ?? null)}`;
      };
      console.log(
        `DBGCMP ${o.code} off==off ${fp(a1) === fp(a2)} on==on ${fp(b1) === fp(b2)} off==on ${fp(a1) === fp(b1)} | off: ${info(a1)} | on: ${info(b1)}`,
      );
      const key = (t: { type: string; x: number; y: number }) => `${t.type}@${t.x},${t.y}`;
      const A = a1.level.floors.flatMap((fl, f) => fl.things.map((t) => `f${f}:${key(t)}`));
      const B = b1.level.floors.flatMap((fl, f) => fl.things.map((t) => `f${f}:${key(t)}`));
      const onlyA = A.filter((k) => !B.includes(k));
      const onlyB = B.filter((k) => !A.includes(k));
      const cells = a1.level.floors[0].cells.filter((c, i) => JSON.stringify(c) !== JSON.stringify(b1.level.floors[0]?.cells[i])).length;
      console.log(
        `DBGCMP ${o.code} things off ${A.length} on ${B.length}; only off ${onlyA.length} ${onlyA.slice(0, 10).join(' ')}; only on ${onlyB.length} ${onlyB.slice(0, 10).join(' ')}; cells differing on floor 0: ${cells}`,
      );
      const ka = Object.keys(a1 as object).filter((k) => JSON.stringify((a1 as never)[k]) !== JSON.stringify((b1 as never)[k]));
      console.log(`DBGCMP ${o.code} result fields differing: ${ka.join(', ')}`);
      const n = normalizeOptions(o as never);
      for (const on of [false, true])
        for (const attempt of [0, 1]) {
          const r = withSwitch(on, () => buildOnce(n, DEFAULT_CONTEXT, attempt));
          const b = r.built as unknown as { storeys?: unknown[]; upper?: unknown[] };
          const p = r.placed as unknown as { upper?: unknown[] };
          console.log(
            `DBGCMP ${o.code} UPSTAIRS ${on ? 'on' : 'off'} attempt ${attempt}: built.storeys ${b.storeys?.length ?? 'none'} built.upper ${b.upper?.length ?? 'none'} placed.upper ${p.upper?.length ?? 'none'} level floors ${r.level.floors.length} check ok ${r.check.ok} score ${r.score.total.toFixed(2)} fp ${levelsFingerprint([r.level]).slice(0, 12)}`,
          );
        }
    }
  },
  600_000,
);

/**
 * VQA_DBG_POKE=1 VQA_SRC=<storeys jsonl>: solid props (decorations, usables, barrels) taller than the floor above them:
 * a prop on the ground whose body reaches up past an upper floor's surface in the same cell. The game's bodies collide by
 * height, so such a prop stands in the way on the floor above too. For each (up to 3 a map), the real player walks at
 * it on the floor above from a free cell beside: blocked or not.
 */
it.skipIf(process.env.VQA_DBG_POKE !== '1')(
  'VQA debug: props poking through a floor above',
  async () => {
    const { generateMap } = await import('../generator');
    const { headlessGame } = await import('../playable/headless');
    const { columnIndex, SPAN_ROOF } = await import('../space');
    const { PLAYER_HEIGHT } = await import('../types');
    const maps = await pickMaps((l) => (l.floors ?? 1) > 1);
    // VQA_UPPER_ONLY=1: only a walkable floor of a storey above (not a roof top, not floor 0's own spans).
    const upperOnly = process.env.VQA_UPPER_ONLY === '1';
    let total = 0;
    let blocked = 0;
    let mapsWith = 0;
    for (const o of maps) {
      const r = generateMap(o as never);
      const level = r.level;
      if (level.floors.length < 2) continue;
      const story = { sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as never;
      const g = headlessGame(level, { story, difficulty: 'easy' as never });
      type B = { x: number; y: number; z: number; r: number; h: number; solid: boolean };
      const I = g as unknown as {
        decorations: { id: string; body?: B }[];
        space: { width: number; first: Int32Array; count: Int32Array; bottom: Float64Array; top: Float64Array; floorOf: Int32Array; flags: Uint8Array };
        player: { x: number; y: number; z: number; yaw: number };
      };
      const sp = I.space;
      const pokes: { id: string; x: number; y: number; z: number; h: number; through: number; f: number }[] = [];
      for (const d of I.decorations) {
        const b = d.body;
        if (!b?.solid) continue;
        const c = columnIndex(sp as never, Math.floor(b.x), Math.floor(b.y));
        if (c < 0) continue;
        for (let k = sp.first[c]; k < sp.first[c] + sp.count[c]; k++) {
          const bot = sp.bottom[k];
          if (
            bot > b.z + 0.5 &&
            b.z + b.h > bot + 0.01 &&
            sp.top[k] - bot >= PLAYER_HEIGHT &&
            (!upperOnly || (sp.floorOf[k] > 0 && !(sp.flags[k] & SPAN_ROOF) && level.floors[sp.floorOf[k]]?.cells[c]?.kind === 'floor'))
          )
            pokes.push({ id: d.id, x: b.x, y: b.y, z: b.z, h: b.h, through: bot, f: sp.floorOf[k] });
        }
      }
      const code = (o as { code: string }).code;
      if (!pokes.length) continue;
      mapsWith++;
      total += pokes.length;
      const tries: string[] = [];
      for (const p of pokes.slice(0, 3)) {
        // A free cell beside, on that floor at that height: walk from its middle at the prop for 2 s.
        let res = 'no free cell beside';
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const cx = Math.floor(p.x) + dx;
          const cy = Math.floor(p.y) + dy;
          const c = columnIndex(sp as never, cx, cy);
          if (c < 0) continue;
          let ok = false;
          for (let k = sp.first[c]; k < sp.first[c] + sp.count[c]; k++)
            if (Math.abs(sp.bottom[k] - p.through) < 0.5 && sp.top[k] - sp.bottom[k] >= PLAYER_HEIGHT) ok = true;
          if (!ok) continue;
          g.teleport(cx + 0.5, cy + 0.5, p.f);
          g.simulate({}, 0.1);
          if (Math.abs(I.player.z - p.through) > 0.5) continue;
          const tx = Math.floor(p.x) + 0.5;
          const ty = Math.floor(p.y) + 0.5;
          let best = 9;
          for (let t = 0; t < 2; t += 0.05) {
            I.player.yaw = Math.atan2(ty - I.player.y, tx - I.player.x);
            g.setCondition(200, 100);
            g.simulate({ forward: 1 }, 0.05);
            best = Math.min(best, Math.hypot(tx - I.player.x, ty - I.player.y));
          }
          const stop = best >= 0.5;
          if (stop) blocked++;
          res = `${stop ? 'BLOCKED' : 'walked over'} (closest ${best.toFixed(2)} to the cell middle, z ${I.player.z.toFixed(1)})`;
          break;
        }
        tries.push(`${p.id} at (${p.x}, ${p.y}) z ${p.z}..${(p.z + p.h).toFixed(1)} through floor ${p.f} at z ${p.through}: ${res}`);
      }
      console.log(`DBGPOKE ${code} floors ${level.floors.length} pokes ${pokes.length}: ${tries.join(' | ')}`);
      try {
        g.stop();
      } catch {
        /* headless */
      }
    }
    console.log(`DBGPOKE total: maps ${maps.length}, maps with a prop through a floor above ${mapsWith}, props ${total}, tried and blocked ${blocked}`);
  },
  900_000,
);

/** VQA_DBG_SAME=1: TNLK-H7B2 and M2ZY-2AC2 made twice with the same switches: where the two levels differ (paths). */
it.skipIf(process.env.VQA_DBG_SAME !== '1')(
  'VQA debug: what differs between two same-switch runs',
  async () => {
    const { generateMap } = await import('../generator');
    const { levelsFingerprint } = await import('../normalize');
    const base = { mode: 'campaign', boss: false, maze: false, route: 'straightforward' };
    const list = [
      { ...base, theme: 'hell', setting: 'random', size: 'small', complexity: 5, difficulty: 'medium', layout: 'auto', code: 'TNLK-H7B2' },
      { ...base, theme: 'hell', setting: 'fortress', size: 'huge', complexity: 2, difficulty: 'insane', layout: 'grid', code: 'M2ZY-2AC2' },
      { ...base, theme: 'military', setting: 'random', size: 'small', complexity: 3, difficulty: 'medium', layout: 'auto', code: 'VQAS-AME1' },
    ];
    const diff = (a: unknown, b: unknown, path: string, out: string[]) => {
      if (out.length >= 12) return;
      if (a === b) return;
      if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) {
        out.push(`${path}: ${JSON.stringify(a)?.slice(0, 80)} vs ${JSON.stringify(b)?.slice(0, 80)}`);
        return;
      }
      const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
      for (const k of keys) diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
    };
    for (const o of list) {
      const a = generateMap(o as never);
      const b = generateMap(o as never);
      const out: string[] = [];
      diff(a.level, b.level, 'level', out);
      const fa = levelsFingerprint([a.level]);
      const fb = levelsFingerprint([b.level]);
      let at = 0;
      while (at < fa.length && fa[at] === fb[at]) at++;
      console.log(
        `DBGSAME ${o.code} same fingerprint ${fa === fb}; first fingerprint difference at ${at}: ${fa.slice(Math.max(0, at - 60), at + 60)} || ${fb.slice(Math.max(0, at - 60), at + 60)}`,
      );
      console.log(`DBGSAME ${o.code} level paths differing (${out.length}): ${out.join(' | ')}`);
    }
  },
  300_000,
);
