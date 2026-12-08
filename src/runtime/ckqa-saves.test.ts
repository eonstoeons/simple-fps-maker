/**
 * CKQA: save / load / export scenarios (owner spec Block 5 §13 asks for 100), played in the real game with no screen.
 *
 * One map, played through twelve moments (start, checkpoint 1, a weapon, a key, a kill, hurt, a locked door, a story
 * flag, a switch, checkpoint 2, a second kill, a death and comeback), under Normal Checkpoints and Persistent World
 * Respawn. At each moment the game is saved and loaded back four ways the player can do it:
 *   - quick: F5, then die and play on, then F9 in the same game (the snapshot object kept as Session keeps it);
 *   - text: the save kept as text over a page reload (Session's keepSave / takeKeptSave), loaded in a new game;
 *   - package: the same, in a game made from the project saved as a package and as an exported game file and read back;
 *   - continue: the checkpoint kept for Continue as text (Session's checkpointToText), resumed in a new game.
 * What must hold: loading gives back exactly the game as it was saved (place, health, weapons, ammo, keys, kills,
 * enemies, pickups, doors, switches, story), and dying after loading gives exactly what dying without saving gives.
 *
 * saveToText / saveFromText / checkpointToText / readKept are copies of Session.tsx's (a React screen, not imported here).
 */
import { describe, expect, it } from 'vitest';
import { createLevel, createProject, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeDoor, placeThing, updateCells } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { emptyStory, type GameEvent } from '../project/story';
import type { Cell, Floor, GameSettings, Level, Project, Thing } from '../project/types';
import type { ActiveCheckpoint, Game, QuickSave } from './game';
import { buildPackage, readPackage } from '../project/package';
import { GAME_TAG_ID, packageFromExport } from '../export/game';
import { toBase64 } from '../export/desktop/bytes';

type Mode = 'normal' | 'persistent';
const MODES: Mode[] = ['normal', 'persistent'];

const LOOK = { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' };
const setCells = (f: Floor, list: [number, number][], patch: Partial<Cell>): Floor =>
  updateCells(
    f,
    list.map(([x, y]) => y * f.width + x),
    (c) => ({ ...c, ...patch }),
  );
const push = (f: Floor, t: Partial<Thing> & Pick<Thing, 'id' | 'type' | 'x' | 'y'>): Floor => ({ ...f, things: [...f.things, { angle: 0, props: {}, ...t }] });
const cpAt = (id: string, x: number, y: number, order: number) => ({ id, type: 'checkpoint' as const, x: x + 0.5, y: y + 0.5, angle: 0, props: { order } });
const wallAt = (f: Floor, x: number): Floor => {
  const wall: [number, number][] = [];
  for (let y = 1; y <= 10; y++) if (y !== 5) wall.push([x, y]);
  return setCells(f, wall, { kind: 'wall' } as Partial<Cell>);
};

/**
 * One hall (inside x 1..38, y 1..10), the start at (3, 5) facing east:
 * checkpoint 1 at (8, 5) | shotgun (12, 7), red key (12, 3), zombie z1 (16, 8) | red door at 19 | flag area 20..23 |
 * switch (25, 1) working the door at 31 | checkpoint 2 at (27, 5) | door 31 | zombie z2 (35, 8), exit (37, 5).
 */
function build(): Level {
  const base = createLevel('ckqa-saves', 42, 12);
  let f: Floor = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 40, h: 12 }, { ...LOOK, ceilingHeight: 16 });
  f = placeThing(f, 'exit', { x: 37, y: 5 }, 0, 'exit');
  f = push(f, cpAt('cp1', 8, 5, 1));
  f = placeThing(f, 'weapon_shotgun', { x: 12, y: 7 }, 0, 'gun');
  f = placeThing(f, 'key_red', { x: 12, y: 3 }, 0, 'kr');
  f = push(f, { id: 'z1', type: 'enemy_zombie', x: 16.5, y: 8.5 });
  f = wallAt(f, 19);
  f = placeDoor(f, { x: 19, y: 5 }, { texture: 'door_metal', key: 'red' });
  f = placeThing(f, 'switch', { x: 25, y: 1 }, 270, 'sw');
  f = { ...f, things: f.things.map((t) => (t.id === 'sw' ? { ...t, links: [{ x: 31, y: 5 }] } : t)) };
  f = push(f, cpAt('cp2', 27, 5, 2));
  f = wallAt(f, 31);
  f = placeDoor(f, { x: 31, y: 5 }, { texture: 'door_metal', key: null, remote: true });
  f = push(f, { id: 'z2', type: 'enemy_zombie', x: 35.5, y: 8.5 });
  const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 3, y: 5 }, 0);
  const flag: GameEvent = {
    id: 'past-red',
    name: 'past-red',
    trigger: { kind: 'enter', area: { floor: f.id, x: 20, y: 1, w: 4, h: 10 } },
    actions: [{ do: 'flag', flag: 'pastRed', on: true }],
    once: true,
  };
  return { ...level, story: { ...level.story, events: [flag] } };
}
const LEVEL = build();

function settings(mode: Mode): GameSettings {
  const s: GameSettings = { ...defaultSettings('', 'x') };
  delete s.checkpointRespawn;
  delete s.preventResourceSoftlocks;
  if (mode === 'persistent') s.checkpointRespawn = 'persistent';
  return s;
}
function newGame(mode: Mode, level: Level = LEVEL, s: GameSettings = settings(mode)): Game {
  const g = headlessGame(level, { settings: s, story: emptyStory() });
  g.simulate({}, 0.2);
  return g;
}
const me = (g: Game) => g as unknown as { player: { yaw: number; pitch: number } };
function stand(g: Game, x: number, y: number, secs = 0.3): void {
  g.teleport(x, y, 0);
  g.simulate({}, secs);
}
function shootDead(g: Game, id: string, secs = 15): boolean {
  for (let t = 0; t < secs; t += 0.1) {
    const e = g.state().enemies.find((q) => q.id === id)!;
    if (e.mode === 'dead') return true;
    const s = g.state();
    me(g).player.yaw = Math.atan2(e.y - s.y, e.x - s.x);
    me(g).player.pitch = 0;
    g.setCondition(100);
    g.simulate({ fire: true }, 0.1);
  }
  return g.state().enemies.find((q) => q.id === id)!.mode === 'dead';
}
function use(g: Game, x: number, y: number, yaw: number): void {
  g.teleport(x, y, 0);
  me(g).player.yaw = yaw;
  g.simulate({ use: true }, 0.1);
  g.simulate({}, 2);
}
/** Dying, then what the death screen does: back to the checkpoint, or the map from the start when there is none. */
function comeBack(g: Game): void {
  g.damage(10000);
  expect(g.dead).toBe(true);
  if (!g.backToCheckpoint()) g.restart();
}

/** The moments, in the order they are played; each one's step is played after the ones before it. */
const STEPS: [string, (g: Game) => void][] = [
  ['start', () => {}],
  ['checkpoint 1', (g) => stand(g, 8.5, 5.5)],
  ['shotgun taken', (g) => stand(g, 12.5, 7.5)],
  ['red key taken', (g) => stand(g, 12.5, 3.5)],
  ['z1 killed', (g) => (g.teleport(14.5, 5.5, 0), shootDead(g, 'z1'))],
  ['hurt', (g) => g.damage(30)],
  ['red door opened', (g) => use(g, 18.5, 5.5, 0)],
  ['story flag set', (g) => stand(g, 21.5, 5.5)],
  ['switch thrown', (g) => use(g, 25.5, 1.6, -Math.PI / 2)],
  ['checkpoint 2', (g) => stand(g, 27.5, 5.5)],
  ['z2 killed', (g) => (g.teleport(33.5, 5.5, 0), shootDead(g, 'z2'))],
  ['died and came back', (g) => comeBack(g)],
];
const MOMENTS = STEPS.map(([name]) => name);

/** Everything a save must bring back, read from the game. */
function fp(g: Game) {
  const s = g.state();
  const r = (v: number) => Math.round(v * 100) / 100;
  return {
    checkpoint: s.checkpoint,
    at: [r(s.x), r(s.y)],
    dead: s.dead,
    health: s.health,
    armor: s.armor,
    owned: s.owned,
    reserve: s.reserve,
    keys: [...s.keys].sort(),
    kills: s.kills,
    alive: s.enemies.filter((e) => e.mode !== 'dead').map((e) => `${e.id}:${Math.round(e.health)}`),
    left: s.pickups.filter((p) => !p.taken).map((p) => `${p.type}@${Math.floor(p.x)},${Math.floor(p.y)}`),
    doors: s.doors.map((d) => `${d.x},${d.y}:${r(d.open)}`),
    switches: s.switches.map((w) => w.on),
    flags: s.story.flags,
    fired: [...s.story.fired].sort(),
  };
}
type Print = ReturnType<typeof fp>;

// ------------------------------------------------------------------ Session's save text (copied)

function saveToText(save: QuickSave): string {
  return JSON.stringify(save, (_k, v: unknown) => {
    if (typeof v === 'number' && !Number.isFinite(v)) return { $kept: 'number', v: String(v) };
    if (ArrayBuffer.isView(v) && !(v instanceof DataView)) return { $kept: v.constructor.name, v: Array.from(v as unknown as ArrayLike<number>) };
    if (v instanceof Map) return { $kept: 'Map', v: [...v] };
    if (v instanceof Set) return { $kept: 'Set', v: [...v] };
    return v;
  });
}
function saveFromText(text: string): QuickSave {
  return JSON.parse(text, (_k, v: unknown) => {
    if (!v || typeof v !== 'object' || !('$kept' in v) || !('v' in v)) return v;
    const { $kept: kind, v: data } = v as { $kept: string; v: never };
    if (kind === 'number') return Number(data);
    if (kind === 'Map') return new Map(data);
    if (kind === 'Set') return new Set(data);
    const T = (globalThis as unknown as Record<string, { from(a: ArrayLike<number>): unknown } | undefined>)[kind];
    return T?.from(data) ?? v;
  }) as QuickSave;
}
function checkpointToText(cp: ActiveCheckpoint): string | null {
  if (!cp.save) return null;
  return saveToText({ ...cp.save, seen: [], checkpoint: { n: cp.n, id: cp.id, save: null } });
}
function readKept(text: string, levelId: string): ActiveCheckpoint | null {
  const save = saveFromText(text);
  const cp = save.checkpoint;
  if (save.level !== levelId || !cp || typeof cp.n !== 'number' || typeof cp.id !== 'string' || !Array.isArray(save.seen)) return null;
  delete save.checkpoint;
  return { n: cp.n, id: cp.id, save };
}

// ------------------------------------------------------------------ one play-through per mode and moment

interface Played {
  /** The save made at the moment, as text (kept straight away, as keepSave does). */
  text: string;
  /** The game read at the moment, just before saving. */
  saved: Print;
  /** Dying right then, without saving or loading. */
  died: Print;
  /** Continue's checkpoint as text, written when the checkpoint was reported (null: none reached). */
  keptText: string | null;
  /** The same checkpoint, kept in memory (a deep copy taken then). */
  keptCopy: ActiveCheckpoint | null;
}
function playTo(mode: Mode, k: number): { g: Game; s: QuickSave; kept: { text: string | null; copy: ActiveCheckpoint | null } } {
  const g = newGame(mode);
  const kept: { text: string | null; copy: ActiveCheckpoint | null } = { text: null, copy: null };
  g.onCheckpoint = (cp) => {
    kept.text = cp ? checkpointToText(cp) : null;
    kept.copy = cp ? { n: cp.n, id: cp.id, save: cp.save ? structuredClone(cp.save) : null } : null;
  };
  for (let i = 0; i <= k; i++) STEPS[i][1](g);
  g.simulate({}, 1.5);
  const s = g.snapshot();
  expect(s, `can save at "${MOMENTS[k]}"`).not.toBeNull();
  return { g, s: s!, kept };
}
const cache = new Map<string, Played>();
function played(mode: Mode, k: number): Played {
  const key = `${mode}:${k}`;
  let p = cache.get(key);
  if (!p) {
    const { g, s, kept } = playTo(mode, k);
    const saved = fp(g);
    const text = saveToText(s);
    // Taken before dying: a Persistent comeback reports a new record.
    const { text: keptText, copy: keptCopy } = kept;
    comeBack(g);
    p = { text, saved, died: fp(g), keptText, keptCopy };
    cache.set(key, p);
  }
  return p;
}

const files = new Map<Mode, Promise<{ level: Level; settings: GameSettings }>>();
/** The project as saved, then read back from a package and from an exported game file: its map and settings. */
function throughFiles(mode: Mode): Promise<{ level: Level; settings: GameSettings }> {
  if (!files.has(mode)) files.set(mode, readBack(mode));
  return files.get(mode)!;
}
async function readBack(mode: Mode): Promise<{ level: Level; settings: GameSettings }> {
  const p0 = createProject('Saves', LEVEL);
  const p: Project = { ...p0, settings: settings(mode) };
  const pkg = await buildPackage(p);
  const html = new TextEncoder().encode(
    `<!DOCTYPE html><html><head><title>x</title></head><body><script type="application/x-sfm-game" id="${GAME_TAG_ID}" data-play="maps">${toBase64(pkg)}</script></body></html>`,
  );
  const inner = await packageFromExport(html);
  expect(inner).not.toBeNull();
  const again = (await readPackage(inner!)).project;
  const direct = (await readPackage(pkg)).project;
  expect(direct.levels[0].id).toBe(again.levels[0].id);
  return { level: again.levels[0], settings: again.settings };
}

const grid = MODES.flatMap((mode) => MOMENTS.map((moment, k) => ({ mode, moment, k })));

describe('CKQA saves: the play-through itself (fixture check, not a scenario)', () => {
  it.each(MODES)('%s: each step does what it says, so every moment saved really differs', (mode) => {
    // The red door, when it was opened (doors shut again by themselves after a few seconds).
    const atDoor = playTo(mode, MOMENTS.indexOf('red door opened')).g.state();
    expect(atDoor.doors.find((d) => d.x === 19)!.open).toBeGreaterThan(0.9);
    const { g } = playTo(mode, MOMENTS.indexOf('z2 killed'));
    const s = g.state();
    const dead = (id: string) => s.enemies.find((e) => e.id === id)!.mode === 'dead';
    expect({
      checkpoint: s.checkpoint,
      shotgun: s.owned.includes('shotgun'),
      red: s.keys.includes('red'),
      z1: dead('z1'),
      z2: dead('z2'),
      switchDoor: s.doors.find((d) => d.x === 31)!.open > 0.9,
      switched: s.switches.map((w) => w.on),
      // Flag names are kept in lower case (flagName).
      flag: s.story.flags.includes('pastred'),
    }).toEqual({ checkpoint: 2, shotgun: true, red: true, z1: true, z2: true, switchDoor: true, switched: [true], flag: true });
  });
});

describe('CKQA saves: F5, play on, F9 in the same game (24 scenarios)', () => {
  it.each(grid)('$mode, saved at "$moment": F9 gives the game back; dying after F9 = dying without saving', ({ mode, k }) => {
    // Compared with this game itself (a second play-through need not match the first to the last hit point).
    const { g, s } = playTo(mode, k);
    const saved = fp(g);
    // Die, come back, play everything that is left (the world changes), then F9.
    comeBack(g);
    const died = fp(g);
    for (let i = k + 1; i < STEPS.length; i++) STEPS[i][1](g);
    g.simulate({}, 1);
    expect(g.restore(s)).toBe(true);
    expect(fp(g)).toEqual(saved);
    expect(g.checkpointRespawn).toBe(mode);
    comeBack(g);
    expect(fp(g)).toEqual(died);
  });
});

describe('CKQA saves: kept over a page reload as text, loaded in a new game (24 scenarios)', () => {
  it.each(grid)('$mode, saved at "$moment": the new game is the saved game; dying after = dying without saving', ({ mode, k }) => {
    const want = played(mode, k);
    const g = newGame(mode);
    expect(g.restore(saveFromText(want.text))).toBe(true);
    expect(fp(g)).toEqual(want.saved);
    comeBack(g);
    expect(fp(g)).toEqual(want.died);
  });
});

describe('CKQA saves: the project saved as a package and exported as a game file, read back, then the save loaded (24 scenarios)', () => {
  it.each(grid)('$mode, saved at "$moment": the read-back map takes the save; dying after = dying without saving', async ({ mode, k }) => {
    const want = played(mode, k);
    const back = await throughFiles(mode);
    expect(back.level.id).toBe(LEVEL.id);
    const g = newGame(mode, back.level, back.settings);
    expect(g.checkpointRespawn).toBe(mode);
    expect(g.restore(saveFromText(want.text))).toBe(true);
    expect(fp(g)).toEqual(want.saved);
    comeBack(g);
    expect(fp(g)).toEqual(want.died);
  });
});

describe('CKQA saves: Continue from the kept checkpoint (22 scenarios)', () => {
  const withCheckpoint = grid.filter(({ k }) => k >= 1);
  it.each(withCheckpoint)('$mode, quit at "$moment": Continue as text = Continue from memory; dying after is the same too', ({ mode, k }) => {
    const want = played(mode, k);
    expect(want.keptText).not.toBeNull();
    const fromText = readKept(want.keptText!, LEVEL.id);
    expect(fromText).not.toBeNull();
    expect(fromText!.n).toBe(want.keptCopy!.n);
    // Checkpoint 2 from "checkpoint 2" on; checkpoint 1 before.
    expect(fromText!.n).toBe(k >= 9 ? 2 : 1);
    const a = newGame(mode);
    const b = newGame(mode);
    expect(a.backToCheckpoint(fromText)).toBe(true);
    expect(b.backToCheckpoint(want.keptCopy)).toBe(true);
    const pa = fp(a);
    expect(pa).toEqual(fp(b));
    expect(pa.checkpoint).toBe(fromText!.n);
    const [px, py] = k >= 9 ? [27.5, 5.5] : [8.5, 5.5];
    expect(Math.hypot(pa.at[0] - px, pa.at[1] - py)).toBeLessThan(0.6);
    // Nothing done after the checkpoint is in the kept game (Normal) / the world kept at the last comeback (Persistent).
    expect(pa.kills).toBeLessThanOrEqual(want.saved.kills);
    comeBack(a);
    comeBack(b);
    expect(fp(a)).toEqual(fp(b));
  });
});

describe('CKQA saves: odd cases (6 scenarios)', () => {
  it.each(MODES)('%s: an older save that keeps doors by their place in the list loads them right', (mode) => {
    const k = MOMENTS.indexOf('switch thrown');
    const want = played(mode, k);
    const old = saveFromText(want.text);
    old.doors = old.doors.map(({ open, target, wait, held }) => ({ open, target, wait, held }));
    const g = newGame(mode);
    expect(g.restore(old)).toBe(true);
    expect(fp(g).doors).toEqual(want.saved.doors);
    expect(fp(g)).toEqual(want.saved);
  });

  it.each(MODES)('%s: no save while dead', (mode) => {
    const g = newGame(mode);
    stand(g, 8.5, 5.5);
    g.damage(10000);
    expect(g.canSave()).toBe(false);
    expect(g.snapshot()).toBeNull();
  });

  it.each(MODES)("%s: the behavior switched in the pause menu, then F9: the player's choice stays; the next death follows it", (mode) => {
    const other: Mode = mode === 'normal' ? 'persistent' : 'normal';
    const k = MOMENTS.indexOf('z1 killed');
    const { g, s } = playTo(mode, k);
    expect(g.setCheckpointRespawn(other)).toBe(true);
    expect(g.restore(s)).toBe(true);
    expect(g.checkpointRespawn).toBe(other);
    comeBack(g);
    // z1 was killed after checkpoint 1: Normal brings it back, Persistent keeps it dead.
    const z1 = g.state().enemies.find((e) => e.id === 'z1')!;
    expect({ behavior: other, z1Alive: z1.mode !== 'dead' }).toEqual({ behavior: other, z1Alive: other === 'normal' });
    const st = g.state();
    expect(st.kills).toBe(st.enemies.filter((e) => e.mode === 'dead').length);
  });
});
