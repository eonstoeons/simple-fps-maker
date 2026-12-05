/**
 * window.sfm: a stable, documented way for scripts, tests and (later) AI
 * tools to drive the editor without clicking pixels. Every call goes through
 * the same commands and undo history as the mouse.
 *
 * Coordinates are map cells: x to the right, y downwards, from 0.
 */
import { BUILTIN_TEXTURES } from '../assets/builtin';
import { commands } from '../editor/commands';
import { store } from '../editor/store';
import { levelProblems } from '../editor/problems';
import { TEMPLATES, type TemplateId } from '../project/templates';
import { paintCells, cellIndex } from '../project/ops';
import type { CellPos, Level, Project } from '../project/types';
import type { ToolId } from '../editor/types';

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));

function needLevel(): Level {
  const l = store.level;
  if (!l) throw new Error('No map is open. Open or create a project first.');
  return l;
}

export const automation = {
  version: 1,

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
    const l = needLevel();
    return x >= 0 && y >= 0 && x < l.width && y < l.height ? clone(l.cells[cellIndex(l, x, y)]) : null;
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
  createStairs(from: CellPos, to: CellPos, opts?: { direction?: 'up' | 'down'; stepHeight?: 1 | 2; width?: number; step?: string }): boolean {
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
    return store.editLevel(what === 'erase' ? 'Erase' : `Paint ${what}`, (l) => paintCells(l, cells, paint));
  },
  fill(x: number, y: number, layer: 'floor' | 'wall' | 'ceiling', texture?: string): boolean {
    if (texture) store.setBrush(layer === 'wall' ? { wall: texture } : layer === 'ceiling' ? { ceiling: texture } : { floor: texture });
    return commands.fill({ x, y }, layer);
  },
  /** Select cells, then use setHeights / setLight / setTexture on them. */
  select(cells: CellPos[]): void {
    const l = needLevel();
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
  /** Running playtests arrives with the game engine in Phase 2. */
  playtest(): never {
    throw new Error('Playtesting arrives in Phase 2.');
  },
};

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
