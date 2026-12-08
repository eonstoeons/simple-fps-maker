/**
 * CKGEN diagnostic (not part of the normal run): why a checkpoint density falls short on generated maps.
 *
 * SFM_CK_WHY=<maps> SFM_CK_DENSITY=many|normal|few [SFM_CK_MODE=campaign|coop] [SFM_CK_CODES=CODE[:theme:size],...]
 * For each generated map that got fewer checkpoints than the density's lowest, every route step with no spot within
 * three cells is tallied by the one rule that rules each nearby cell out (the rule worth loosening), seen exactly as the
 * generator sees it (its own area hint, captured from its call). Written to .agents/ckgen/why.txt.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it, vi } from 'vitest';
import { hashString, Rng } from '../../music/rng';
import { generateMap, codeFrom, type GenOptions, type GenResult } from '../generator';
import { allThemes } from '../generator/catalog';
import { checkpointsOf } from '../checkpoints';
import { analyse, checkCheckpoints, checkpointBeforeBoss, placeGenerated, TARGETS, type AreaHint, type CheckpointDensity } from './index';
import { CK_NECK, nodeOfSpot } from './analyse';
import { crossedByEveryWay, placeCheckpoints, spotNear, spotProblems } from './place';
import { eitherOrderSections } from './order';
import { isFoe } from '../rules';
import { planCampaign } from '../campaigngen/bible';
import { buildCampaign } from '../campaigngen/build';
import { createProjectFromTemplate } from '../templates';
import { playBot } from '../playable/bot';
import { headlessGame } from '../playable/headless';
import { defaultSettings } from '../defaults';
import type { Story } from '../story';

const seen = vi.hoisted(() => ({ hint: undefined as AreaHint | undefined, opts: undefined as unknown }));
vi.mock('./index', async (original) => {
  const m = await original<typeof import('./index')>();
  return {
    ...m,
    placeGenerated: (...a: Parameters<typeof m.placeGenerated>) => {
      seen.hint = a[1].hint;
      seen.opts = a[1];
      // SFM_CK_NOSTARTSPACE: without the start's open space rule, to count the maps it costs a checkpoint.
      return m.placeGenerated(a[0], process.env.SFM_CK_NOSTARTSPACE ? { ...a[1], startSpace: false } : a[1]);
    },
  };
});

// SFM_CK_NECK=strict: patch12's strict neck rule (no one-wide corridor; off in the app), to count the maps it costs a checkpoint.
if (process.env.SFM_CK_NECK) CK_NECK.strict = process.env.SFM_CK_NECK === 'strict';

const storyOf = (r: GenResult): Story => ({ sequences: r.sequences ?? [], documents: r.documents, speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] });
const ROUTES = ['straightforward', 'exploring', 'complex'] as const;

it.skipIf(!process.env.SFM_CK_WHY)(
  'checkpoint spots: why a density falls short',
  () => {
    const density = (process.env.SFM_CK_DENSITY ?? 'many') as Exclude<CheckpointDensity, 'off'>;
    const mode = (process.env.SFM_CK_MODE ?? 'campaign') as 'campaign' | 'coop';
    const themes = allThemes().map((t) => t.id);
    const named = (process.env.SFM_CK_CODES ?? '').split(',').filter(Boolean);
    // How far from the route step to look (SFM_CK_R, default 3; 0: the route's own cell, as the placer now does).
    const R = Number(process.env.SFM_CK_R ?? 3);
    const tally = new Map<string, number>();
    let maps = 0;
    let short = 0;
    let steps = 0;
    let open = 0;
    let inEither = 0;
    const placedLines: string[] = [];
    const runs: Partial<GenOptions>[] = named.length
      ? named.map((x) => {
          // CODE or CODE:theme:size[:route:complexity]
          const [code, theme, size, route, complexity] = x.split(':');
          return {
            code,
            ...(theme ? { theme } : {}),
            ...(size ? { size: size as GenOptions['size'] } : {}),
            ...(route ? { route: route as GenOptions['route'] } : {}),
            ...(complexity ? { complexity: Number(complexity) } : {}),
          };
        })
      : Array.from({ length: Number(process.env.SFM_CK_WHY) }, (_, k) => {
          const rng = new Rng(hashString(`ckwhy|${k}`));
          return {
            theme: rng.pick(themes),
            size: rng.pick(['medium', 'large', 'huge'] as const),
            route: rng.pick(ROUTES),
            complexity: rng.int(1, 5),
            code: codeFrom(rng.u32()),
          };
        });
    for (const o of runs) {
      seen.hint = undefined;
      const r = generateMap({ mode, checkpoints: density, music: false, ...(named.length ? { complexity: 3 } : { difficulty: 'medium' }), ...o });
      if (!r.ok) continue;
      maps++;
      const size = r.options.size as keyof (typeof TARGETS)['many'];
      if (!named.length && checkpointsOf(r.level).length >= TARGETS[density][size][0]) continue;
      short++;
      const hint = seen.hint;
      const an = analyse(r.level, { mode, story: storyOf(r), hint });
      const bare = { ...r.level, floors: r.level.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'checkpoint') })) };
      const again = placeCheckpoints(bare, { mode, story: storyOf(r), density, size, seed: r.options.code, hint });
      let here = 0;
      const at: number[] = [];
      const either = eitherOrderSections(an);
      for (let i = 10; i < an.route.length - 10; i++) {
        steps++;
        if (spotNear(an, i, R)) {
          open++;
          here++;
          at.push(i);
          if (either.some((e) => i > e.from && i <= e.to)) inEither++;
          continue;
        }
        const rs = an.route[i];
        const why = new Set<string>();
        for (let dy = -R; dy <= R; dy++)
          for (let dx = -R; dx <= R; dx++) {
            const p = spotProblems(an, rs.floor, rs.x + dx, rs.y + dy, i);
            if (p.length === 1 && p[0] !== 'not on open floor' && p[0] !== 'off the map') why.add(`only: ${p[0]}`);
            else if (!p.length) why.add('only: faces a wall (no open way ahead)');
          }
        if (!why.size) why.add('(every nearby cell fails two or more rules)');
        for (const w of why) tally.set(w, (tally.get(w) ?? 0) + 1);
      }
      // SFM_CK_MAP: the map drawn (floor 0): # wall, D door, : a cell some rule rules out, - clean but not a spot
      // (side room, start room, forward-only...), space a spot, route cells by their step's last digit, things on top
      // (S start, X exit, K key, e enemy, B boss, C checkpoint, o other).
      if (process.env.SFM_CK_MAP) writeFileSync(`.agents/ckgen/map-${r.options.code}.txt`, drawMap(an, r.options.code));
      placedLines.push(
        `${r.options.code} ${r.options.theme} ${size} ${r.options.route} hint=${hint ? 'yes' : 'no'}: had ${checkpointsOf(r.level).length}, again ${again.placed.length}/${again.target} (route ${an.route.length}, ${here} steps with a spot${at.length ? ` at ${at.join(',')}` : ''}; way ${an.milestones.map((m) => `${m.kind}@${m.index}`).join(' ')}; placed at ${again.placed.map((p) => `${p.routeIndex}:${p.x},${p.y}`).join(' ')}); ${[...again.warnings, ...again.skipped.map((x) => x.reason)].join(' | ')}; notes: ${(r.checkpointNotes ?? []).join(' | ')}`,
      );
    }
    const lines = [
      `${density} ${mode}: ${maps} maps, ${short} examined; ${steps} route steps on those, ${open} with a spot, ${inEither} of them in an either-order stretch`,
    ];
    for (const [w, n] of [...tally].sort((a, b) => b[1] - a[1]).slice(0, 30)) lines.push(`${String(n).padStart(6)} ${w}`);
    lines.push(...placedLines);
    if (!existsSync('.agents/ckgen')) mkdirSync('.agents/ckgen', { recursive: true });
    appendFileSync('.agents/ckgen/why.txt', `${lines.join('\n')}\n\n`);
  },
  3_600_000,
);

/**
 * DEVQA's density matrix (DQA-30), written to CKGEN's own file (SFM_CK_CKD=1): 13 themes × small/medium/large ×
 * campaign/co-op at Normal and Many, complexity 3, the same codes (DQCD-9000…). Each map: its count against the range,
 * the boss rule, each checkpoint's distance from the (straightened) main way and the gaps between them in route steps.
 * Rows in .agents/ckgen/ckd.jsonl, totals in .agents/ckgen/ckd.txt.
 */
it.skipIf(!process.env.SFM_CK_CKD)(
  'checkpoint density on DEVQA’s matrix (CKGEN copy)',
  () => {
    const THEMES = [
      'horror',
      'zombie',
      'military',
      'scifi',
      'fantasy',
      'ancient',
      'prehistoric',
      'industrial',
      'postapoc',
      'urban',
      'western',
      'hell',
      'wilderness',
    ];
    const TAG = process.env.SFM_CK_CKD_TAG ?? '';
    const OUT = `.agents/ckgen/ckd${TAG}.jsonl`;
    if (!existsSync('.agents/ckgen')) mkdirSync('.agents/ckgen', { recursive: true });
    writeFileSync(OUT, '');
    const tally = new Map<string, { maps: number; below: number; zero: number; sum: number; boss: number; noBoss: number; off: number }>();
    let n = 0;
    for (const density of ['normal', 'many'] as const)
      for (const mode of ['campaign', 'coop'] as const)
        for (const size of ['small', 'medium', 'large'] as const)
          for (const theme of THEMES) {
            const code = `DQCD-${String(9000 + n++).padStart(4, '0')}`;
            seen.hint = undefined;
            const r = generateMap({ theme, size, complexity: 3, code, mode, music: false, checkpoints: density });
            const cps = checkpointsOf(r.level);
            const an = analyse(r.level, { mode, story: storyOf(r), hint: seen.hint });
            const at = cps.map((c) => {
              const node = nodeOfSpot(an.nav, c.floor, c.thing.x, c.thing.y);
              return { i: node >= 0 ? an.nearIdx[node] : -1, d: node >= 0 ? an.nearDist[node] : -1 };
            });
            const marks = [0, ...at.map((a) => a.i).filter((i) => i >= 0), an.route.length - 1].sort((a, b) => a - b);
            const gaps = marks.slice(1).map((m, k) => m - marks[k]);
            const boss = checkpointBeforeBoss(an, r.level);
            const lo = TARGETS[density][size][0];
            const row = {
              code,
              theme,
              size,
              mode,
              density,
              ok: r.ok,
              count: cps.length,
              lo,
              beforeBoss: boss,
              dist: at.map((a) => a.d),
              gaps,
              notes: r.checkpointNotes ?? [],
            };
            appendFileSync(OUT, JSON.stringify(row) + '\n');
            const k = `${density} ${size}`;
            const t = tally.get(k) ?? { maps: 0, below: 0, zero: 0, sum: 0, boss: 0, noBoss: 0, off: 0 };
            t.maps++;
            t.sum += cps.length;
            if (cps.length < lo) t.below++;
            if (!cps.length) t.zero++;
            if (boss !== null) t.boss++;
            if (boss === false) t.noBoss++;
            t.off += at.filter((a) => a.d < 0 || a.d > 1).length;
            tally.set(k, t);
          }
    const lines = [...tally].map(
      ([k, t]) =>
        `${k.padEnd(14)} maps ${t.maps}  below range ${t.below}  none ${t.zero}  avg ${(t.sum / t.maps).toFixed(2)}  boss maps ${t.boss} (none before it ${t.noBoss})  pads off the way ${t.off}`,
    );
    writeFileSync(`.agents/ckgen/ckd${TAG}.txt`, lines.join('\n') + '\n');
  },
  3_600_000,
);

/**
 * QA2's four review maps (SFM_CK_QA2=1): each checkpoint's route step, distance from the way, facing against the way
 * on, and the gaps in route steps (start, checkpoints, exit). Written to .agents/ckgen/qa2.txt.
 */
it.skipIf(!process.env.SFM_CK_QA2)(
  'checkpoints on QA2’s review maps',
  () => {
    const maps: (Partial<GenOptions> & { name: string })[] = [
      { name: 'ck-straight', theme: 'military', size: 'medium', complexity: 3, route: 'straightforward', checkpoints: 'normal', code: 'QA2K-101S' },
      { name: 'ck-explore', theme: 'fantasy', size: 'large', complexity: 4, route: 'exploring', checkpoints: 'normal', code: 'QA2K-201E' },
      { name: 'ck-complex', theme: 'scifi', size: 'large', complexity: 5, route: 'complex', checkpoints: 'normal', code: 'QA2K-301C' },
      { name: 'ck-many', theme: 'horror', size: 'large', complexity: 4, route: 'exploring', checkpoints: 'many', code: 'QA2K-401M' },
    ];
    const out: string[] = [];
    for (const { name, ...o } of maps) {
      seen.hint = undefined;
      const r = generateMap({ mode: 'campaign', music: false, ...o });
      const an = analyse(r.level, { mode: 'campaign', story: storyOf(r), hint: seen.hint });
      const cps = checkpointsOf(r.level);
      const rows = cps.map((c) => {
        const node = nodeOfSpot(an.nav, c.floor, c.thing.x, c.thing.y);
        const i = node >= 0 ? an.nearIdx[node] : -1;
        // The way on: the first route step 5+ cells past it.
        let way = NaN;
        for (let j = Math.max(0, i); j < an.route.length && j <= i + 40; j++) {
          const s = an.route[j];
          const d = Math.hypot(s.x + 0.5 - c.thing.x, s.y + 0.5 - c.thing.y);
          if (s.floor === c.floor && d >= 5) {
            way = (Math.atan2(s.y + 0.5 - c.thing.y, s.x + 0.5 - c.thing.x) * 180) / Math.PI;
            break;
          }
        }
        const off = Number.isNaN(way) ? NaN : Math.abs(((((c.thing.angle - way) % 360) + 540) % 360) - 180);
        // QA2-4: what the placer's own rules say about the start there (the start room, the start's open space).
        const start = spotProblems(an, c.floor, Math.floor(c.thing.x), Math.floor(c.thing.y), i >= 0 ? i : undefined).filter((w) => /start/.test(w));
        return { n: c.n, id: c.thing.id, x: c.thing.x, y: c.thing.y, i, d: node >= 0 ? an.nearDist[node] : -1, facingOff: Math.round(off), start };
      });
      // QA2-5: the game's own record of the pads a player walking the plain way takes (PROG's bot, no fights).
      const bot = playBot(r.level, { story: storyOf(r), maxSeconds: 900, settings: defaultSettings('', r.level.id) });
      // QA2-8: the checker's facing findings (a wall, or back the way the player came).
      const report = checkCheckpoints(r.level, { mode: 'campaign', story: storyOf(r), hint: seen.hint, generated: true });
      const facing = [...report.failed, ...report.warnings].filter((f) => f.rule === 'facing');
      const marks = [0, ...rows.map((x) => x.i).filter((i) => i >= 0), an.route.length - 1].sort((a, b) => a - b);
      const t = (k: number) => an.route[k]?.t ?? 0;
      out.push(
        `${name} ${o.code}: ${cps.length} checkpoints, route ${an.route.length}, gaps ${marks
          .slice(1)
          .map((m, k) => m - marks[k])
          .join('/')} steps, ${marks
          .slice(1)
          .map((m, k) => Math.round(t(m) - t(marks[k])))
          .join(
            '/',
          )} s; beforeBoss ${checkpointBeforeBoss(an, r.level)}; walk finished ${bot.finished}, taken ${JSON.stringify(bot.checkpointsTaken)}; milestones ${an.milestones.map((m) => `${m.kind}@${m.index}`).join(' ')}`,
      );
      for (const x of rows) {
        out.push(
          `  cp${x.n} (${x.x},${x.y}) step ${x.i} off-way ${x.d} facing-off ${x.facingOff} ${bot.checkpointsTaken.includes(x.n) ? 'TAKEN' : 'MISSED'}; start: ${x.start.join(', ') || 'clear'}; facing finding: ${
            facing
              .filter((f) => f.thing === x.id)
              .map((f) => f.message)
              .join(' ') || 'none'
          }`,
        );
        // QA2-7, as QA2 measured it (in the game, Normal respawn): stand on the pad, die, come back; who is awake
        // within 16 cells then and 3 s later, health lost, and whether the boss's health bar shows.
        const c = cps.find((p) => p.n === x.n)!;
        const g = headlessGame(r.level, { settings: defaultSettings('', r.level.id) });
        let bossBar = false;
        g.onHud = (h) => {
          bossBar = !!h.boss;
        };
        g.teleport(c.thing.x, c.thing.y, c.floor);
        g.simulate({}, 0.3);
        const took = g.state().checkpoint;
        g.damage(1000);
        const back = g.backToCheckpoint();
        g.simulate({}, 0.02);
        const awake = () =>
          g
            .state()
            .enemies.filter((e) => e.health > 0 && e.awake && Math.hypot(e.x - g.state().x, e.y - g.state().y) < 16)
            .map((e) => `${e.type} ${Math.hypot(e.x - g.state().x, e.y - g.state().y).toFixed(1)}`);
        const hp0 = g.state().health;
        const atRespawn = { awake: awake(), boss: bossBar };
        g.simulate({}, 3);
        out.push(
          `    respawn (taken ${took}, back ${back}): awake ${atRespawn.awake.join(', ') || 'none'}, boss bar ${atRespawn.boss}; after 3 s: health lost ${hp0 - g.state().health}, awake ${awake().join(', ') || 'none'}, boss bar ${bossBar}`,
        );
      }
      out.push(`  notes: ${(r.checkpointNotes ?? []).join(' | ')}`);
    }
    writeFileSync('.agents/ckgen/qa2.txt', out.join('\n') + '\n');
  },
  600_000,
);

/**
 * CKQA's story campaigns (ckqa-story-campaign.test.ts: two missions, small maps, Many): each map's checkpoints as the
 * generator made them (with its notes) and as kept after the story went in. SFM_CK_STORY=1 -> .agents/ckgen/story.txt.
 */
it.skipIf(!process.env.SFM_CK_STORY)(
  "checkpoints on CKQA's story campaign maps",
  () => {
    const out: string[] = [];
    for (const c of [
      { genre: 'horror', seed: 'CKQA-ST-1' },
      { genre: 'zombie', seed: 'CKQA-ST-2' },
    ] as const) {
      const plan = planCampaign({ length: 2, genre: c.genre, seed: c.seed, mapSize: 'small', checkpoints: 'many' }).bible;
      const made: string[] = [];
      const r = buildCampaign(createProjectFromTemplate('CKGEN story probe', 'starter-room'), plan, {
        onMap: (k, _id, g) =>
          made.push(
            `  mission ${k + 1}: code ${g.options.code} ${g.options.size} ${g.options.route}: made ${checkpointsOf(g.level).length}; notes ${(g.checkpointNotes ?? []).join(' | ') || '-'}`,
          ),
      });
      out.push(`${c.seed} (${c.genre}):`, ...made);
      for (const x of r.record.built) {
        const l = r.project.levels.find((v) => v.id === x.levelId);
        if (l) out.push(`  kept ${l.name}: ${checkpointsOf(l).length}`);
      }
    }
    writeFileSync('.agents/ckgen/story.txt', out.join('\n') + '\n');
  },
  600000,
);

/**
 * The map drawn (floor 0): # wall, D door, : a cell some rule rules out, - clean but not a spot (side room, start room,
 * forward-only...), space a spot, route cells by their step's last digit, things on top (S start, X exit, K key,
 * e enemy, B boss, C checkpoint, o other).
 */
function drawMap(an: ReturnType<typeof analyse>, title: string): string {
  const f0 = an.level.floors[0];
  const W = f0.width;
  const grid: string[][] = [];
  for (let y = 0; y < f0.height; y++) {
    const row: string[] = [];
    for (let x = 0; x < W; x++) {
      const c = f0.cells[y * W + x];
      row.push(!c || c.kind !== 'floor' ? '#' : c.door ? 'D' : an.bad[0][y * W + x] ? ':' : spotProblems(an, 0, x, y).length ? '-' : ' ');
    }
    grid.push(row);
  }
  an.route.forEach((st, k) => {
    if (st.floor === 0) grid[st.y][st.x] = String(k % 10);
  });
  for (const t of f0.things) {
    const ch = isFoe(t)
      ? t.type === 'enemy_boss' || t.props.boss === true
        ? 'B'
        : 'e'
      : t.type === 'player_start' || t.type === 'start_coop'
        ? 'S'
        : t.type.startsWith('exit')
          ? 'X'
          : t.type.startsWith('key')
            ? 'K'
            : t.type === 'checkpoint'
              ? 'C'
              : 'o';
    const y = Math.floor(t.y);
    const x = Math.floor(t.x);
    if (grid[y]?.[x] !== undefined) grid[y][x] = ch;
  }
  return [
    `${title}: way ${an.milestones.map((m) => `${m.kind}@${m.index}`).join(' ')}`,
    `route ${an.route.map((st, k) => `${k}:${st.x},${st.y}/${st.state}`).join(' ')}`,
    '     ' + Array.from({ length: W }, (_, x) => (x % 10 === 0 ? String((x / 10) % 10) : ' ')).join(''),
    ...grid.map((row, y) => String(y).padStart(4) + ' ' + row.join('')),
  ].join('\n');
}

/**
 * PROG's plain-path maps (a death-test jsonl, SFM_CK_PLAIN=<file>, SFM_CK_PLAIN_CODES=A,B,...): each map made again,
 * its checkpoints placed as before the chokepoint ruling and as now, and for each pad: where it is on the way, whether
 * it is a chokepoint, and whether the plain walk (the bot, no deaths) took it, by the game's own record; the bot's legs
 * from its trace. Drawings in .agents/ckgen/map-<code>-before.txt and -now.txt; the rest in plain-maps.txt.
 */
it.skipIf(!process.env.SFM_CK_PLAIN)(
  'plain-path maps: where the pads sit and whether the walk takes them',
  () => {
    const rows = readFileSync(process.env.SFM_CK_PLAIN!, 'utf8')
      .split('\n')
      .filter((l) => l.trim())
      .map((l) => JSON.parse(l) as { code: string; opts: Partial<GenOptions> & { mode: 'campaign' | 'coop' } });
    const codes = (process.env.SFM_CK_PLAIN_CODES ?? '').split(',').filter(Boolean);
    const out: string[] = [];
    for (const code of codes) {
      const row = rows.find((x) => x.code === code);
      if (!row) {
        out.push(`${code}: not in the file`);
        continue;
      }
      seen.hint = undefined;
      const r = generateMap(row.opts);
      const mode = row.opts.mode === 'coop' ? 'coop' : 'campaign';
      const difficulty = row.opts.difficulty;
      const story = storyOf(r);
      const hint = seen.hint;
      const bare = { ...r.level, floors: r.level.floors.map((f) => ({ ...f, things: f.things.filter((t) => t.type !== 'checkpoint') })) };
      // As the generator placed them (its own options, captured), but with the older chokepoint weighting.
      const gen = seen.opts as Parameters<typeof placeGenerated>[1] | undefined;
      if (!gen) {
        out.push(`${code}: the generator placed no checkpoints (none asked for)`);
        continue;
      }
      const before = placeGenerated(bare, { ...gen, reuse: undefined, chokepointsFirst: false });
      out.push(`${code} ${row.opts.theme} ${mode} ${row.opts.size} ${row.opts.checkpoints} (difficulty ${difficulty}):`);
      for (const [name, level] of [
        ['before', before.level],
        ['now', r.level],
      ] as const) {
        const an = analyse(level, { mode, story, difficulty, hint });
        writeFileSync(`.agents/ckgen/map-${code}-${name}.txt`, drawMap(an, `${code} ${name}`));
        const trace: string[] = [];
        const b = playBot(level, { story, difficulty, maxSeconds: 900, settings: defaultSettings('', level.id), trace: (l) => trace.push(l) });
        out.push(`  ${name}: finished ${b.finished}; taken ${JSON.stringify(b.checkpointsTaken)}; stepped on ${JSON.stringify(b.checkpointOrder)}`);
        for (const c of checkpointsOf(level)) {
          const x = Math.floor(c.thing.x);
          const y = Math.floor(c.thing.y);
          const node = nodeOfSpot(an.nav, c.floor, x, y);
          const at = node >= 0 ? an.nearIdx[node] : -1;
          const choke = at >= 0 ? crossedByEveryWay(an, { floor: c.floor, x, y }, at) : false;
          out.push(
            `    cp${c.n} at (${x},${y}) route step ${at} of ${an.route.length}, ${node >= 0 ? an.nearDist[node] : '?'} off the way, chokepoint ${choke}, ${b.checkpointsTaken.includes(c.n) ? 'TAKEN' : 'MISSED'}`,
          );
        }
        // For a pad the walk missed: does its gap (from the pad before it to the one after, or the start and the exit)
        // have a chokepoint at all, and a safe one? (The coordinator's types: no chokepoint in the gap, chokepoint not
        // safe, other.)
        const list = checkpointsOf(level)
          .map((c) => {
            const node = nodeOfSpot(an.nav, c.floor, Math.floor(c.thing.x), Math.floor(c.thing.y));
            return { n: c.n, at: node >= 0 ? an.nearIdx[node] : -1 };
          })
          .sort((p, q) => p.at - q.at);
        for (const [k, c] of list.entries()) {
          if (b.checkpointsTaken.includes(c.n) || c.at < 0) continue;
          const lo = k > 0 ? list[k - 1].at + 1 : 0;
          const hi = k + 1 < list.length ? list[k + 1].at - 1 : an.route.length - 1;
          let chokes = 0;
          let safe = 0;
          const done = new Set<string>();
          for (let i = lo; i <= hi; i++) {
            const st = an.route[i];
            for (let dy = -1; dy <= 1; dy++)
              for (let dx = -1; dx <= 1; dx++) {
                const key = `${st.floor}:${st.x + dx},${st.y + dy}`;
                if (done.has(key)) continue;
                done.add(key);
                if (!crossedByEveryWay(an, { floor: st.floor, x: st.x + dx, y: st.y + dy }, i)) continue;
                chokes++;
                if (!spotProblems(an, st.floor, st.x + dx, st.y + dy).length && !spotProblems(an, st.floor, st.x + dx, st.y + dy, i).length) safe++;
              }
          }
          out.push(
            `    cp${c.n} missed: its gap (route steps ${lo}-${hi}) has ${chokes} chokepoint cells, ${safe} of them safe -> ${!chokes ? 'no chokepoint in the gap' : !safe ? 'chokepoint not safe' : 'other'}`,
          );
        }
        out.push(...trace.filter((l) => /went for|opened|pressed/.test(l)).map((l) => `      ${l}`));
      }
    }
    writeFileSync('.agents/ckgen/plain-maps.txt', out.join('\n') + '\n');
  },
  600000,
);
