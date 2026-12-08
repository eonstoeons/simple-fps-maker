/**
 * SPWNQA stress batches (owner spawn spec Phase 15). Env-gated, deterministic, resumable; one JSON line per item in
 * .agents/spwnqa/stress-<kind>.jsonl, so the counts reported are the lines actually written.
 *   SPWNQA_STRESS=gen|cp|pwr|mp|save|dyn|adv   which batch
 *   SPWNQA_FROM=i  SPWNQA_N=n                   items i .. i+n-1 (each item's seed comes from its index only)
 *   SPWNQA_BUDGET_S=s                           stop starting new items after s seconds (default 480: one heavy slot)
 * Items already in the file are skipped (resume). Failing items also get their map saved to .agents/spwnqa/fail/.
 *
 * Every item runs in the REAL game (the headless Game) and is judged by spwnqa-oracle.test.ts with the game's own
 * collision (never by the spawn validator under test).
 *   gen  a generated map (any theme, mode, size, layout, setting): where everyone starts, and every start marker and
 *        checkpoint pad on it (static: can a player stand there).
 *   cp   Normal Checkpoints on a generated campaign/co-op map: reach each pad, walk off, die, "Back to checkpoint": judged.
 *   pwr  Persistent World Respawn on the same: enemies woken and the world left running before each death.
 *   mp   deathmatch / team / horde / co-op on a generated map with bots: the local player dies and comes back 6 times.
 *   save quick save on a pad + load; Continue (the kept checkpoint as text) on the map edited under the pad.
 *   dyn  Persistent: after reaching a pad, a rock appears on it / an enemy is put on it / its door shuts; then die.
 *   adv  a generated map with its player start corrupted (wall, rock, barrel, enemy, boss, lava, low ceiling, doorway).
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { Rng } from '../../music/rng';
import { codeFrom, generateMap, SETTING_IDS, type GenOptions } from '../generator';
import { allThemes } from '../generator/catalog';
import { LAYOUT_IDS } from '../generator/archetypes';
import { defaultSettings } from '../defaults';
import { DEFAULT_MULTIPLAYER, type MatchMode } from '../multiplayer';
import { findPlayerStart } from '../maps';
import { placeDoor, updateCells } from '../ops';
import { standHeight } from '../space';
import { emptyStory, type Story } from '../story';
import type { Difficulty, Floor, GameSettings, Level, Thing } from '../types';
import { headlessGame } from './headless';
import type { ActiveCheckpoint, Game, QuickSave } from '../../runtime/game';
import type { MatchSetup } from '../../runtime/match';
import { cellTruth, context, inner, judgeAt, judgeFighters, judgeMe } from '../../runtime/spwnqa-oracle.test';

const KIND = process.env.SPWNQA_STRESS ?? '';
const FROM = Number(process.env.SPWNQA_FROM ?? 0);
const N = Number(process.env.SPWNQA_N ?? 0);
const BUDGET = Number(process.env.SPWNQA_BUDGET_S ?? 480) * 1000;
const DIR = '.agents/spwnqa';
const OUT = `${DIR}/stress-${KIND}.jsonl`;
const DIFFS: Difficulty[] = ['easy', 'medium', 'hard', 'insane'];

interface Pad {
  id: string;
  n: number;
  x: number;
  y: number;
  z: number;
  floor: number;
}
const padsOf = (g: Game) => (g as unknown as { checkpoints: Pad[] }).checkpoints;
const cpOf = (g: Game) => (g as unknown as { checkpoint: ActiveCheckpoint | null }).checkpoint;

function done(): Set<number> {
  const s = new Set<number>();
  if (!existsSync(OUT)) return s;
  for (const line of readFileSync(OUT, 'utf8').split('\n'))
    if (line.trim())
      try {
        s.add(JSON.parse(line).i);
      } catch {
        /* a line cut off by a killed run: that item runs again */
      }
  return s;
}

function options(rng: Rng, modes: GenOptions['mode'][]): Partial<GenOptions> {
  const themes = allThemes().map((t) => t.id);
  return {
    theme: rng.chance(0.1) ? 'random' : rng.pick(themes),
    mode: rng.pick(modes),
    setting: rng.chance(0.3) ? 'random' : rng.pick(SETTING_IDS),
    size: rng.pick(['small', 'small', 'medium', 'medium', 'large'] as const),
    complexity: rng.int(1, 5),
    difficulty: rng.pick(DIFFS),
    boss: rng.chance(0.3),
    maze: rng.chance(0.08),
    hybrid: rng.chance(0.15),
    layout: rng.pick(LAYOUT_IDS),
    checkpoints: rng.pick(['few', 'normal', 'many', 'many'] as const),
    code: codeFrom(rng.u32()),
  } as Partial<GenOptions>;
}

function storyOf(r: ReturnType<typeof generateMap>): Story {
  return { ...emptyStory(), sequences: r.sequences ?? [], documents: r.documents ?? [], speakers: r.speakers ?? [], dialogues: r.dialogues ?? [] } as Story;
}
function settings(level: Level, mode: 'normal' | 'persistent' = 'normal'): GameSettings {
  return { ...defaultSettings('', level.id), checkpointRespawn: mode };
}
function setup(mode: MatchMode, bots: number): MatchSetup {
  return {
    mode,
    role: 'host',
    online: false,
    localSlot: 0,
    roster: [
      { slot: 0, name: 'Me', color: 0, team: mode === 'team' ? 0 : -1, bot: false },
      ...Array.from({ length: bots }, (_, i) => ({
        slot: i + 1,
        name: `Bot ${i + 1}`,
        color: i + 1,
        team: mode === 'team' ? (i + 1) % 2 : -1,
        bot: true,
        skill: 'normal' as const,
      })),
    ],
    settings: { ...structuredClone(DEFAULT_MULTIPLAYER), enabled: true },
  };
}

/** Static check of every start marker and checkpoint pad: could a player stand there right now? */
function markers(g: Game, level: Level): { what: string; at: string; bad: string[] }[] {
  const out: { what: string; at: string; bad: string[] }[] = [];
  const kinds = new Set(['player_start', 'start_coop', 'start_dm', 'start_red', 'start_blue']);
  level.floors.forEach((f, fi) => {
    for (const t of f.things) {
      if (!kinds.has(t.type) || t.props?.hidden === true) continue;
      const z = standHeight((g as unknown as { space: never }).space, fi, t.x, t.y);
      const bad = judgeAt(g, { x: t.x, y: t.y, z }, inner(g).playerBody, true);
      if (bad.length) out.push({ what: `${t.type} ${t.id}`, at: `${fi}:${t.x},${t.y},${z}`, bad });
    }
  });
  for (const p of padsOf(g)) {
    const bad = judgeAt(g, { x: p.x, y: p.y, z: p.z }, inner(g).playerBody, true);
    if (bad.length) out.push({ what: `checkpoint ${p.n} ${p.id}`, at: `${p.floor}:${p.x},${p.y},${p.z}`, bad });
  }
  return out;
}

function saveFail(i: number, level: Level, o: unknown, why: unknown): void {
  mkdirSync(`${DIR}/fail`, { recursive: true });
  writeFileSync(`${DIR}/fail/${KIND}-${i}.json`, JSON.stringify({ i, kind: KIND, options: o, why, level }));
}

/** Reach pad p (stand on it), then walk away (8 cells off, or wherever stands), as the player would. */
function reach(g: Game, p: Pad): boolean {
  g.teleport(p.x, p.y, p.floor);
  g.setCondition(100);
  g.simulate({}, 0.1);
  return cpOf(g)?.id === p.id;
}

type Item = { ok: boolean; skip?: string; [k: string]: unknown };

function genItem(i: number): Item {
  const rng = new Rng(0x5b17 + i * 7919);
  const o = options(rng, ['campaign', 'campaign', 'coop', 'deathmatch', 'team', 'horde']);
  const r = generateMap(o);
  if (!r.ok) return { ok: true, skip: 'generator refused', o };
  const level = r.level;
  const mode = o.mode as string;
  const g =
    mode === 'campaign'
      ? headlessGame(level, { settings: settings(level), story: storyOf(r) })
      : headlessGame(level, { match: setup(mode as MatchMode, mode === 'horde' ? 1 : 3), settings: settings(level), story: storyOf(r) });
  const startBad =
    mode === 'campaign' ? judgeMe(g, 0.5) : judgeFighters(g).flatMap((f) => (f.bad.length ? [`slot ${f.slot} ${f.at}: ${f.bad.join('+')}`] : []));
  const marks = markers(g, level);
  const ok = !startBad.length && !marks.length;
  if (!ok) saveFail(i, level, o, { startBad, marks });
  return { ok, mode, o: { theme: o.theme, size: o.size, layout: o.layout, code: o.code }, startBad, marks, pads: padsOf(g).length };
}

/** Comebacks sound at the moment they happened where the player was then killed or hemmed in by enemies right there. */
const combat: { i: number; n: number; live: string[]; enemiesNear: unknown; dead: unknown }[] = [];
let CUR = -1;
function respawnItem(i: number, mode: 'normal' | 'persistent'): Item {
  CUR = i;
  const rng = new Rng((mode === 'normal' ? 0xc0de : 0x9e57) + i * 104729);
  const o = options(rng, ['campaign', 'campaign', 'coop']);
  o.checkpoints = 'many';
  const r = generateMap(o);
  const level = r.level;
  const g = r.ok ? headlessGame(level, { settings: settings(level, mode), story: storyOf(r) }) : null;
  if (!g || !padsOf(g).length) return { ok: true, skip: r.ok ? 'no checkpoints' : 'generator refused', respawns: 0 };
  g.simulate({}, 0.2);
  const rows: { n: number; bad: string[]; back: boolean; num: number | null; ctx?: unknown; spawned?: string }[] = [];
  const pads = [...padsOf(g)].sort((a, b) => a.n - b.n);
  for (const p of pads) {
    if (!reach(g, p)) continue;
    // Off the pad: the next one's way, or wherever: the world runs a little (Persistent: enemies awake, 2 s).
    if (mode === 'persistent') {
      g.wakeAll();
      g.setCondition(100);
      g.simulate({ forward: 1 }, 2);
    } else g.simulate({ forward: 1 }, 0.5);
    // The checkpoint held when dying (walking on may have reached the next one).
    const held = g.state().checkpoint ?? 0;
    g.damage(100000);
    const back = g.backToCheckpoint();
    const spot = g.state();
    // Judge v3 (12:20): the spot itself at the moment of the comeback, before the world runs (walls, things, enemies,
    // hazard, floor under the feet); then 1 s of play. A comeback that was sound at that moment but where the player is
    // then dead or hemmed in by enemies that are right there (Persistent: every enemy awake and chasing) is counted
    // apart as 'combat', not as a spawn fault.
    const I = inner(g);
    const atOnce = back ? [...judgeAt(g, I.player, I.playerBody), ...cellTruth(I.level, I.player)] : [];
    const live = back ? judgeMe(g, 1) : ['no comeback'];
    const ctx = live.length || atOnce.length ? context(g) : null;
    const fought =
      !!ctx && !atOnce.length && back && (ctx.dead || (ctx.enemiesNear as number) > 0) && !live.some((b) => /^(hurt|died):|^cell-|^in-|^hazard/.test(b));
    const bad = fought ? [] : [...new Set([...atOnce, ...live])];
    if (fought) combat.push({ i: CUR, n: held, live, enemiesNear: ctx!.enemiesNear, dead: ctx!.dead });
    rows.push({
      n: held,
      bad,
      back,
      num: spot.checkpoint ?? null,
      ...(bad.length ? { ctx, spawned: `${spot.x.toFixed(2)},${spot.y.toFixed(2)},${spot.z.toFixed(2)}` } : {}),
    });
    if (g.dead) g.restart();
  }
  const failed = rows.filter((x) => x.bad.length || x.num !== x.n);
  const ok = !failed.length;
  if (!ok) saveFail(i, level, o, failed);
  const fights = combat.splice(0);
  return {
    ok,
    o: { theme: o.theme, size: o.size, layout: o.layout, code: o.code, mode: o.mode },
    respawns: rows.length,
    failed,
    ...(fights.length ? { combat: fights } : {}),
  };
}

function mpItem(i: number): Item {
  const rng = new Rng(0x3a11 + i * 15485863);
  const o = options(rng, ['deathmatch', 'team', 'horde', 'coop']);
  const r = generateMap(o);
  if (!r.ok) return { ok: true, skip: 'generator refused', respawns: 0 };
  const level = r.level;
  const mode = o.mode as MatchMode;
  const g = headlessGame(level, { match: setup(mode, mode === 'horde' ? 1 : 5), settings: settings(level), story: storyOf(r) });
  const start = judgeFighters(g).filter((f) => f.bad.length);
  const rows: string[][] = [];
  for (let k = 0; k < 6; k++) {
    g.setCondition(100);
    g.simulate({}, 2);
    g.damage(100000);
    g.respawnLocal();
    const b = judgeAt(g, inner(g).player, inner(g).playerBody);
    rows.push(b.length ? [...b, JSON.stringify(context(g))] : b);
  }
  const bots = judgeFighters(g)
    .filter((f) => f.bad.length && f.slot !== 0)
    .map((f) => ({
      ...f,
      bodiesNear: inner(g).bodies.filter((b) => b.solid && Math.hypot(b.x - Number(f.at.split(',')[0]), b.y - Number(f.at.split(',')[1])) < 1).length,
    }));
  const failed = rows.map((b, k) => ({ k, b })).filter((x) => x.b.length);
  const ok = !start.length && !failed.length && !bots.length;
  if (!ok) saveFail(i, level, o, { start, failed, bots });
  return { ok, mode, o: { theme: o.theme, size: o.size, layout: o.layout, code: o.code }, respawns: rows.length, start, failed, bots };
}

/** Continue's kept checkpoint as text and back (Session.tsx's checkpointToText / reader, copied: it is a React screen). */
function keptText(cp: ActiveCheckpoint): string | null {
  if (!cp.save) return null;
  return JSON.stringify({ ...cp.save, seen: [], checkpoint: { n: cp.n, id: cp.id, save: null } }, (_k, v: unknown) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $kept: 'number', v: String(v) };
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return { $kept: v.constructor.name, v: Array.from(v as unknown as ArrayLike<number>) };
    if (v instanceof Map) return { $kept: 'Map', v: [...v] };
    if (v instanceof Set) return { $kept: 'Set', v: [...v] };
    return v;
  });
}
function readKept(text: string): ActiveCheckpoint | null {
  const save = JSON.parse(text, (_k, v: unknown) => {
    if (!v || typeof v !== 'object' || !('$kept' in v) || !('v' in v)) return v;
    const { $kept: kind, v: data } = v as { $kept: string; v: never };
    if (kind === 'number') return Number(data);
    if (kind === 'Map') return new Map(data);
    if (kind === 'Set') return new Set(data);
    const T = (globalThis as unknown as Record<string, { from(a: ArrayLike<number>): unknown } | undefined>)[kind];
    return T?.from(data) ?? v;
  }) as QuickSave;
  const cp = save.checkpoint;
  if (!cp) return null;
  delete save.checkpoint;
  return { n: cp.n, id: cp.id, save };
}
const cellsAround = (f: Floor, x: number, y: number, r: number): number[] => {
  const out: number[] = [];
  for (let yy = Math.floor(y) - r; yy <= Math.floor(y) + r; yy++)
    for (let xx = Math.floor(x) - r; xx <= Math.floor(x) + r; xx++) if (xx >= 0 && yy >= 0 && xx < f.width && yy < f.height) out.push(yy * f.width + xx);
  return out;
};
const EDITS = ['wall', 'lava', 'rock', 'low'] as const;
function edit(level: Level, p: Pad, how: (typeof EDITS)[number]): Level {
  return {
    ...level,
    floors: level.floors.map((f, fi) => {
      if (fi !== p.floor) return f;
      if (how === 'rock')
        return {
          ...f,
          things: [...f.things, { id: 'spwnqa-rock', type: 'decoration', x: p.x, y: p.y, angle: 0, props: { art: 'deco_rock', solid: true } } as Thing],
        };
      const only = [Math.floor(p.y) * f.width + Math.floor(p.x)];
      if (how === 'wall') return updateCells(f, only, (c) => ({ ...c, kind: 'wall', door: null, lift: undefined }));
      if (how === 'lava')
        return updateCells(f, cellsAround(f, p.x, p.y, 1), (c) => (c.kind === 'floor' && !c.door ? { ...c, floor: 'floor_lava', hazard: 'lava' } : c));
      return updateCells(f, only, (c) => ({ ...c, ceilingHeight: c.floorHeight + 3 }));
    }),
  };
}

function saveItem(i: number): Item {
  const rng = new Rng(0x5a7e + i * 32452843);
  const o = options(rng, ['campaign']);
  o.checkpoints = 'many';
  const r = generateMap(o);
  const level = r.level;
  const g = r.ok ? headlessGame(level, { settings: settings(level), story: storyOf(r) }) : null;
  if (!g || !padsOf(g).length) return { ok: true, skip: r.ok ? 'no checkpoints' : 'generator refused', restores: 0 };
  g.simulate({}, 0.2);
  const pads = padsOf(g);
  const p = pads[rng.int(0, pads.length - 1)];
  if (!reach(g, p)) return { ok: true, skip: 'pad not reached', restores: 0 };
  const rows: { what: string; bad: string[]; ctx?: unknown }[] = [];
  // Quick save on the pad, walk on, quick load.
  const snap = g.snapshot();
  g.simulate({ forward: 1 }, 1);
  if (snap && g.restore(snap)) rows.push({ what: 'quick load', bad: judgeMe(g, 1) });
  // Continue on the map edited under the pad.
  const kept = cpOf(g);
  const text = kept && keptText(kept);
  const how = EDITS[i % EDITS.length];
  if (text) {
    const edited = edit(level, p, how);
    const g2 = headlessGame(edited, { settings: settings(edited), story: storyOf(r) });
    g2.simulate({}, 0.2);
    const back = g2.backToCheckpoint(readKept(text));
    const bad2 = back ? judgeMe(g2, 1) : ['no comeback'];
    rows.push({ what: `continue, map edited (${how})`, bad: bad2, ...(bad2.length ? { ctx: context(g2) } : {}) });
  }
  const failed = rows.filter((x) => x.bad.length);
  const ok = !failed.length;
  if (!ok) saveFail(i, level, o, { pad: p, how, failed });
  return { ok, o: { theme: o.theme, size: o.size, layout: o.layout, code: o.code }, restores: rows.length, failed };
}

const DYN = ['rock', 'enemy', 'door'] as const;
function dynItem(i: number): Item {
  const rng = new Rng(0xd7a + i * 49979687);
  const o = options(rng, ['campaign']);
  o.checkpoints = 'many';
  const r = generateMap(o);
  const how = DYN[i % DYN.length];
  let level = r.level;
  if (!r.ok) return { ok: true, skip: 'generator refused', respawns: 0 };
  // A hidden rock on every pad (shown later by the test's own hand: the game's show-thing).
  if (how === 'rock')
    level = {
      ...level,
      floors: level.floors.map((f) => ({
        ...f,
        things: [
          ...f.things,
          ...f.things
            .filter((t) => t.type === 'checkpoint')
            .map(
              (t) =>
                ({ id: `spwnqa-rock-${t.id}`, type: 'decoration', x: t.x, y: t.y, angle: 0, props: { art: 'deco_rock', solid: true, hidden: true } }) as Thing,
            ),
        ],
      })),
    };
  const g = headlessGame(level, { settings: settings(level, 'persistent'), story: storyOf(r) });
  if (!padsOf(g).length) return { ok: true, skip: 'no checkpoints', respawns: 0 };
  g.simulate({}, 0.2);
  const rows: { n: number; bad: string[]; ctx?: unknown }[] = [];
  for (const p of [...padsOf(g)].sort((a, b) => a.n - b.n)) {
    if (!reach(g, p)) continue;
    g.simulate({ forward: 1 }, 0.5);
    // The game's own story actions (what a map event does): show a thing, shut a door.
    const act = (a: unknown) => (g as unknown as { act(a: unknown): void }).act(a);
    if (how === 'rock') act({ do: 'show', thing: `spwnqa-rock-${p.id}` });
    else if (how === 'enemy') {
      const e = g.state().enemies.find((q) => q.mode !== 'dead');
      if (e) g.moveEnemy(e.id, p.x, p.y, p.floor);
    } else {
      // A door within 3 cells of the pad shut (and locked by its own kind).
      const d = g.state().doors.find((q) => q.floor === p.floor && Math.hypot(q.x + 0.5 - p.x, q.y + 0.5 - p.y) < 3);
      if (d) act({ do: 'door', floor: level.floors[d.floor].id, x: d.x, y: d.y, open: false });
    }
    g.damage(100000);
    const back = g.backToCheckpoint();
    const bad = back ? judgeMe(g, 1) : ['no comeback'];
    rows.push({ n: p.n, bad, ...(bad.length ? { ctx: context(g) } : {}) });
    if (g.dead) g.restart();
  }
  const failed = rows.filter((x) => x.bad.length);
  const ok = !failed.length;
  if (!ok) saveFail(i, level, o, { how, failed });
  return { ok, how, o: { theme: o.theme, size: o.size, layout: o.layout, code: o.code }, respawns: rows.length, failed };
}

const ADV = ['wall', 'rock', 'barrel', 'enemy', 'boss', 'lava', 'low', 'door'] as const;
function advItem(i: number): Item {
  const rng = new Rng(0xad7 + i * 86028121);
  const o = options(rng, ['campaign']);
  const r = generateMap(o);
  if (!r.ok) return { ok: true, skip: 'generator refused' };
  const how = ADV[i % ADV.length];
  const found = findPlayerStart(r.level)!;
  const fi = r.level.floors.indexOf(found.floor);
  const s = found.thing;
  const cell = Math.floor(s.y) * found.floor.width + Math.floor(s.x);
  const level: Level = {
    ...r.level,
    floors: r.level.floors.map((f, k) => {
      if (k !== fi) return f;
      const add = (t: Partial<Thing>) => ({ ...f, things: [...f.things, { angle: 0, props: {}, x: s.x, y: s.y, ...t } as Thing] });
      if (how === 'wall') return updateCells(f, [cell], (c) => ({ ...c, kind: 'wall', door: null, lift: undefined }));
      if (how === 'rock') return add({ id: 'adv', type: 'decoration', props: { art: 'deco_rock', solid: true } });
      if (how === 'barrel') return add({ id: 'adv', type: 'barrel' });
      if (how === 'enemy') return add({ id: 'adv', type: 'enemy_zombie' });
      if (how === 'boss') return add({ id: 'adv', type: 'enemy_boss' });
      if (how === 'lava')
        return updateCells(f, cellsAround(f, s.x, s.y, 1), (c) => (c.kind === 'floor' && !c.door ? { ...c, floor: 'floor_lava', hazard: 'lava' } : c));
      if (how === 'low') return updateCells(f, cellsAround(f, s.x, s.y, 1), (c) => (c.kind === 'floor' ? { ...c, ceilingHeight: c.floorHeight + 4 } : c));
      return placeDoor(f, { x: Math.floor(s.x), y: Math.floor(s.y) }, { texture: 'door_metal', key: 'red' });
    }),
  };
  const g = headlessGame(level, { settings: settings(level), story: storyOf(r) });
  g.simulate({}, 0.2);
  const bad = judgeMe(g, 1);
  const ok = !bad.length;
  if (!ok) saveFail(i, level, o, { how, bad, ctx: context(g) });
  return { ok, how, o: { theme: o.theme, size: o.size, layout: o.layout, code: o.code }, bad, ...(ok ? {} : { ctx: context(g) }) };
}

const RUN: Record<string, (i: number) => Item> = {
  gen: genItem,
  cp: (i) => respawnItem(i, 'normal'),
  pwr: (i) => respawnItem(i, 'persistent'),
  mp: mpItem,
  save: saveItem,
  dyn: dynItem,
  adv: advItem,
};

it.skipIf(!KIND || !N || !RUN[KIND])(
  `SPWNQA stress batch ${KIND} ${FROM}..${FROM + N - 1}`,
  () => {
    mkdirSync(DIR, { recursive: true });
    const have = done();
    const t0 = Date.now();
    let ran = 0;
    for (let i = FROM; i < FROM + N; i++) {
      if (have.has(i)) continue;
      if (Date.now() - t0 > BUDGET) break;
      const t = Date.now();
      let row: Item;
      try {
        row = RUN[KIND](i);
      } catch (e) {
        row = { ok: false, crash: String((e as Error)?.stack ?? e).slice(0, 600) };
      }
      appendFileSync(OUT, JSON.stringify({ i, ms: Date.now() - t, ...row }) + '\n');
      ran++;
    }
    appendFileSync(
      `${DIR}/stress-runs.log`,
      `${new Date().toISOString()} ${KIND} from ${FROM} n ${N}: ran ${ran} in ${Math.round((Date.now() - t0) / 1000)} s\n`,
    );
  },
  12 * 60 * 1000,
);
