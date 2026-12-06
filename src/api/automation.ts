/**
 * window.sfm: a stable, documented way for scripts, tests and (later) AI
 * tools to drive the editor without clicking pixels. Every call goes through
 * the same commands and undo history as the mouse.
 *
 * Coordinates are map cells: x to the right, y downwards, from 0.
 */
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { commands } from '../editor/commands';
import { getActiveGame, type GameState } from '../editor/components/PlayView';
import type { Actions, Controls } from '../runtime/game';
import type { Preset } from '../runtime/renderer';
import { store } from '../editor/store';
import { levelProblems } from '../editor/problems';
import { TEMPLATES, type TemplateId } from '../project/templates';
import { paintCells, cellIndex } from '../project/ops';
import type { CellPos, Environment, Floor, Level, Project, ThingType } from '../project/types';
import { PLACEABLE, type WeaponId } from '../project/things';
import type { ToolId } from '../editor/types';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function needLevel(): Level {
  const l = store.level;
  if (!l) throw new Error('No map is open. Open or create a project first.');
  return l;
}

function needFloor(): Floor {
  needLevel();
  return store.floor!;
}

export const automation = {
  /** 3: weapons and pickups (placeThing), jumping, shooting. 2: maps have floors. */
  version: 3,

  // --- reading
  /** A copy of the open project (changes to it do nothing). */
  getProject(): Project | null {
    const p = store.getState().project;
    return p ? clone(p) : null;
  },
  /** A copy of the map being edited. */
  getLevel(): Level | null {
    return store.level ? clone(store.level) : null;
  },
  getCell(x: number, y: number) {
    const l = needFloor();
    return x >= 0 && y >= 0 && x < l.width && y < l.height ? clone(l.cells[cellIndex(l, x, y)]) : null;
  },
  // --- floors
  /** The floors of the current map, bottom to top, and which one is being edited. */
  floors(): { id: string; name: string; elevation: number; current: boolean }[] {
    const cur = needFloor().id;
    return needLevel().floors.map((f) => ({ id: f.id, name: f.name, elevation: f.elevation, current: f.id === cur }));
  },
  /** Edit another floor, by id or by number from the bottom (0 = lowest). */
  switchFloor(which: string | number): boolean {
    const l = needLevel();
    const f = typeof which === 'number' ? l.floors[which] : l.floors.find((x) => x.id === which);
    if (!f) return false;
    store.switchFloor(f.id);
    return store.floor?.id === f.id;
  },
  /** Add an empty floor on top of the building (or below it) and switch to it. Returns its id. */
  addFloor(where: 'top' | 'bottom' = 'top'): string | null {
    const before = needLevel().floors.length;
    store.addFloor(where);
    return needLevel().floors.length > before ? store.floor!.id : null;
  },
  /** Change the map's atmosphere, e.g. setEnvironment({ rain: true }). */
  setEnvironment(patch: Partial<Environment>): boolean {
    return store.setEnvironment(patch);
  },
  /** Problems on the current map, as shown in the Problems panel. */
  problems() {
    return clone(levelProblems(needLevel()));
  },
  textures() {
    return BUILTIN_TEXTURES.map(({ id, name, category }) => ({ id, name, category }));
  },
  templates() {
    return TEMPLATES.map(({ id, name, description }) => ({ id, name, description }));
  },
  /** The map view: pixels per cell and where the map's corner is on the canvas (for tests and tools that must click). */
  getView() {
    return { ...store.view };
  },
  /** Move or zoom the map view (any of zoom, x, y). */
  setView(view: Partial<{ zoom: number; x: number; y: number }>): void {
    store.setView({ ...store.view, ...view });
  },
  /** Names of the steps Undo and Redo would take, oldest first. */
  history(): { undo: string[]; redo: string[] } {
    const s = store.getState();
    return { undo: s.past.map((e) => e.label), redo: s.future.map((e) => e.label) };
  },
  isDirty(): boolean {
    return store.dirty;
  },
  listProjects() {
    return clone(store.getState().projects);
  },

  // --- projects
  newProject(name: string, template: TemplateId = 'starter-room'): Promise<void> {
    return store.createProject(name, template);
  },
  openProject(id: string): Promise<void> {
    return store.openProject(id);
  },
  save(): Promise<boolean> {
    return store.save();
  },
  addMap(template: TemplateId = 'empty', name?: string): string {
    store.addLevel(template, name);
    return store.getState().levelId!;
  },
  switchMap(id: string): void {
    store.switchLevel(id);
  },

  // --- building (each call is one undo step)
  createRoom(x: number, y: number, w: number, h: number, opts?: { wall?: string; floor?: string; ceiling?: string; floorHeight?: number; roomHeight?: number }): boolean {
    applyBrush(opts);
    if (opts?.floorHeight !== undefined) store.setOptions({ roomFloorHeight: opts.floorHeight });
    if (opts?.roomHeight !== undefined) store.setOptions({ roomCeilingHeight: opts.roomHeight });
    return commands.room({ x, y, w, h });
  },
  /** Connect two points with a corridor; it cuts through walls on the way. */
  connect(from: CellPos, to: CellPos, opts?: { width?: number; bend?: 'horizontal-first' | 'vertical-first'; wall?: string; floor?: string; ceiling?: string }): boolean {
    applyBrush(opts);
    if (opts?.width) store.setOptions({ corridorWidth: opts.width });
    if (opts?.bend) store.setOptions({ corridorBend: opts.bend });
    return commands.corridor(from, to);
  },
  createStairs(from: CellPos, to: CellPos, opts?: { direction?: 'up' | 'down' | 'next-floor'; stepHeight?: 1 | 2; width?: number; step?: string }): boolean {
    if (opts?.direction) store.setOptions({ stairsDirection: opts.direction });
    if (opts?.stepHeight) store.setOptions({ stairsStep: opts.stepHeight });
    if (opts?.width) store.setOptions({ stairsWidth: opts.width });
    if (opts?.step) store.setBrush({ step: opts.step });
    return commands.stairs(from, to);
  },
  placeDoor(x: number, y: number, opts?: { texture?: string; key?: 'red' | 'blue' | 'yellow' | null }): boolean {
    if (opts?.texture) store.setBrush({ door: opts.texture });
    if (opts?.key !== undefined) store.setOptions({ doorKey: opts.key ?? 'none' });
    return commands.door({ x, y });
  },
  placePlayerStart(x: number, y: number, angle?: number): boolean {
    return commands.playerStart({ x, y }, angle);
  },
  /** Put a weapon or pickup on an open floor cell of the floor being edited, e.g. placeThing(4, 3, 'weapon_shotgun'). */
  placeThing(x: number, y: number, type: Exclude<ThingType, 'player_start'>): boolean {
    return commands.placeThing({ x, y }, type);
  },
  /** Objects on the floor being edited. */
  things(): { id: string; type: ThingType; x: number; y: number; angle: number }[] {
    return needFloor().things.map(({ id, type, x, y, angle }) => ({ id, type, x, y, angle }));
  },
  removeThing(id: string): boolean {
    return commands.deleteThing(id);
  },
  /** Everything the Place Object tool can put down. */
  thingTypes() {
    return PLACEABLE.map(({ type, name, tab }) => ({ type, name, tab }));
  },
  /** The creator's "Players can jump" setting. */
  setAllowJump(on: boolean): void {
    store.setAllowJump(on);
  },
  paint(cells: CellPos[], what: 'wall' | 'floor' | 'ceiling' | 'erase', texture?: string): boolean {
    const b = store.getState().brush;
    const paint =
      what === 'erase'
        ? ({ mode: 'erase' } as const)
        : what === 'wall'
          ? ({ mode: 'wall', texture: texture ?? b.wall } as const)
          : what === 'floor'
            ? ({ mode: 'floor', texture: texture ?? b.floor, ceiling: b.ceiling } as const)
            : ({ mode: 'ceiling', texture: texture ?? b.ceiling } as const);
    return store.editFloor(what === 'erase' ? 'Erase' : `Paint ${what}`, (l) => paintCells(l, cells, paint));
  },
  fill(x: number, y: number, layer: 'floor' | 'wall' | 'ceiling', texture?: string): boolean {
    if (texture) store.setBrush(layer === 'wall' ? { wall: texture } : layer === 'ceiling' ? { ceiling: texture } : { floor: texture });
    return commands.fill({ x, y }, layer);
  },
  /** Select cells, then use setHeights / setLight / setTexture on them. */
  select(cells: CellPos[]): void {
    const l = needFloor();
    store.setSelection({ cells: cells.filter((c) => c.x >= 0 && c.y >= 0 && c.x < l.width && c.y < l.height).map((c) => cellIndex(l, c.x, c.y)) });
  },
  selectRoom(x: number, y: number): number {
    commands.selectRoom({ x, y });
    return store.getState().selection.cells.length;
  },
  setHeights(h: { floorHeight?: number; ceilingHeight?: number }): boolean {
    return commands.setSelectionHeights(h);
  },
  setLight(light: number): boolean {
    return commands.setSelectionLight(light);
  },
  setTexture(slot: 'wall' | 'floor' | 'ceiling', texture: string): boolean {
    return commands.setSelectionTexture(slot, texture);
  },
  undo(): void {
    store.undo();
  },
  redo(): void {
    store.redo();
  },
  setTool(tool: ToolId): void {
    store.setTool(tool);
  },
  /** The playtest: start it, drive it and read it. */
  play: {
    /** Start playing the current map. Resolves once the game is running (false if it cannot start). */
    async start(timeoutMs = 10_000): Promise<boolean> {
      if (!store.startPlay() && !store.getState().play) return false;
      const until = Date.now() + timeoutMs;
      while (Date.now() < until) {
        const g = getActiveGame();
        if (g && g.frames > 0) return true;
        await new Promise((r) => setTimeout(r, 30));
      }
      return false;
    },
    stop(): void {
      store.stopPlay();
    },
    state(): GameState | null {
      return getActiveGame()?.state() ?? null;
    },
    /** Hold the given controls for `seconds` of game time (runs instantly), then draw a frame. */
    simulate(controls: Partial<Controls> & Actions, seconds: number): GameState {
      const g = needGame();
      g.simulate(controls, seconds);
      return g.state();
    },
    /** Turn to face a compass angle in degrees (0 east, 90 south, 180 west, 270 north). */
    face(angle: number, pitch = 0): GameState {
      const g = needGame();
      g.player.yaw = (angle * Math.PI) / 180;
      g.player.pitch = pitch;
      g.simulate({}, 0);
      return g.state();
    },
    teleport(x: number, y: number, floor = 0): GameState {
      const g = needGame();
      g.teleport(x, y, floor);
      g.simulate({}, 0);
      return g.state();
    },
    setRain(on: boolean): void {
      needGame().setRain(on);
    },
    setPreset(preset: Preset): void {
      needGame().setPreset(preset);
    },
    addSprite(x: number, y: number, floor = 0): void {
      needGame().addSprite(x, y, floor);
    },
    /** Brightness and coverage of the last picture drawn. */
    sample() {
      return needGame().renderer.sample();
    },
    /**
     * Stop game time from running by itself (true), so that only simulate() and fire()
     * move it on: steps then never depend on how fast the computer is. false lets it run again.
     */
    holdTime(on = true): void {
      const g = needGame();
      g.timeHeld = on;
      g.acc = 0;
    },
    /** Hold fire for `seconds` (with any other controls), then draw a frame. */
    fire(seconds = 0.05, controls: Partial<Controls> & Actions = {}): GameState {
      const g = needGame();
      g.simulate({ ...controls, fire: true }, seconds);
      return g.state();
    },
    give(weapon: WeaponId): GameState {
      const g = needGame();
      g.giveWeapon(weapon);
      g.simulate({}, 0);
      return g.state();
    },
    setCondition(health: number, armor?: number): GameState {
      const g = needGame();
      g.setCondition(health, armor);
      g.simulate({}, 0);
      return g.state();
    },
    damage(amount: number): GameState {
      const g = needGame();
      g.damage(amount);
      g.simulate({}, 0);
      return g.state();
    },
    restart(): GameState {
      const g = needGame();
      g.restart();
      g.simulate({}, 0);
      return g.state();
    },
  },
};

function needGame() {
  const g = getActiveGame();
  if (!g) throw new Error('The game is not running. Call sfm.play.start() first.');
  return g;
}

function applyBrush(opts?: { wall?: string; floor?: string; ceiling?: string }): void {
  if (!opts) return;
  const patch: Record<string, string> = {};
  if (opts.wall) patch.wall = opts.wall;
  if (opts.floor) patch.floor = opts.floor;
  if (opts.ceiling) patch.ceiling = opts.ceiling;
  if (Object.keys(patch).length) store.setBrush(patch);
}

export type Automation = typeof automation;

declare global {
  interface Window {
    sfm: Automation;
  }
}
