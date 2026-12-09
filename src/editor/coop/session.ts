/**
 * Build together: the 3D building view split into 2 to 4 parts, one for each player on this computer. Player 1 has
 * the keyboard and mouse; players 2 to 4 a controller each. Everyone has their own camera, crosshair, tool, item, hand
 * and colour, and all edit the same map: a change shows in every part, and there is one undo list (Undo, by anyone,
 * takes back the last change, whoever made it).
 *
 * Player 1 builds with the editor's own tool, brush and hand. Another player's job runs through the same code the 3D
 * view uses (jobs.ts → view3d/build.ts), with the editor's tool, brush, floor, selection and hand lent to that player
 * for the job (and given back right after), so its undo step, message and refusal are the 3D view's own. A drag (a
 * room, painting) keeps them lent until it is let go: only one drag at a time ("Wait: Player 2 is drawing").
 */
import { padDown, loadPadSettings } from '../../player/gamepad';
import { MAX_LOCAL, connectedPads, padLabel, padRef, samePad, setLocalSeats, stickDir, type PadRef, type Seat } from '../../player/padSeats';
import { PLAYER_COLORS } from '../../project/multiplayer';
import { isTextEntry } from '../shortcuts';
import { store } from '../store';
import type { Brush, Selection, ToolId } from '../types';
import { FLY_KEYS, anyHeld, clampCamera, flyStep, lookBy, overviewCamera, type FlyInput, type ViewCamera } from '../view3d/camera';
import { aimAs, cancel, checkHeld, drawing, endDrawing, inHand, remove, setBuild, turn, type AimContext, type Target } from '../view3d/build';
import { cameraFor, view3d, type Held } from '../view3d/state';
import { testSplitScreen } from '../playModes';
import { aimWith, crosshairJob, dragTo, editorContext, history, stepItem, type CrosshairJob } from './jobs';
import { itemLabel, nextItem, nextTool, toolLabel } from './items';
import { freshMemory, padCamera, padMoves, readBuildPad, readMenuPad, step, type BuildAction, type PadMemory } from './padBuild';
import { PaneView } from './pane';
import { bumpTogether, setTogetherOn, togetherOn } from './togetherState';

/** A player's own tool, brush, floor, selection and hand (player 1's are the editor's own). */
export interface Edit {
  tool: ToolId;
  brush: Brush;
  selection: Selection;
  floorId: string | null;
  build: { on: boolean; snap: boolean; held: Held | null; placeAngle: number | null };
}

export interface Player {
  seat: Seat;
  cam: ViewCamera;
  /** Null: player 1, who builds with the editor's own. */
  edit: Edit | null;
  lastTool: ToolId;
  menu: { index: number; help: boolean } | null;
  menuMem: { stick: string | null };
  note: { text: string; until: number } | null;
  /** This player's drag (a room, painting) is under way. */
  dragging: boolean;
  pane: PaneView | null;
  /** Their part of the screen (its label, and what tests read). */
  wrap: HTMLElement | null;
  target: Target | null;
}

export const session = {
  /** 'setup': players join; 'build': building. */
  phase: 'setup' as 'setup' | 'build',
  /** Building, with the join screen open over it (someone drops in). */
  joining: false,
  players: [] as Player[],
  levelId: null as string | null,
};

const shortName = (p: Player) => `P${p.seat.player + 1}`;
export const colorOf = (p: Player): string => PLAYER_COLORS[p.seat.color % PLAYER_COLORS.length];

// ---------------------------------------------------------------- lending the editor's hands

type Snap = Edit & { ceilings: boolean };

function snap(): Snap {
  const s = store.getState();
  const b = view3d.build;
  return {
    tool: s.tool,
    brush: s.brush,
    selection: s.selection,
    floorId: store.floor?.id ?? null,
    ceilings: s.layers.ceilings,
    build: { on: b.on, snap: b.snap, held: b.held, placeAngle: b.placeAngle },
  };
}

/** A selection still there (an undo may have taken what it held). */
function cleanSelection(sel: Selection, floorId: string | null): Selection {
  const floor = store.level?.floors.find((f) => f.id === floorId);
  if (!floor) return { cells: [], things: [] };
  return { cells: sel.cells.filter((i) => i < floor.cells.length), things: sel.things.filter((id) => floor.things.some((t) => t.id === id)) };
}

function put(e: Edit, ceilings: boolean): void {
  const level = store.level;
  const fid = level && e.floorId && level.floors.some((f) => f.id === e.floorId) ? e.floorId : (level?.floors[0]?.id ?? null);
  if (fid && fid !== store.floor?.id) store.switchFloor(fid);
  if (store.getState().tool !== e.tool) store.setTool(e.tool);
  if (store.getState().layers.ceilings !== ceilings) store.toggleLayer('ceilings');
  if (store.getState().brush !== e.brush) store.setBrush(e.brush);
  const sel = cleanSelection(e.selection, fid);
  const now = store.getState().selection;
  if (now.cells.join() !== sel.cells.join() || now.things.join() !== sel.things.join()) store.setSelection(sel);
  Object.assign(view3d.build, { on: e.build.on, snap: e.build.snap, held: e.build.held, placeAngle: e.build.placeAngle });
}

let lent: { to: Player; p1: Snap } | null = null;

function lendStart(p: Player): void {
  if (!p.edit || lent) return;
  const p1 = snap();
  lent = { to: p, p1 };
  put(p.edit, p1.ceilings);
}

function lendEnd(): void {
  if (!lent) return;
  const { to, p1 } = lent;
  const { ceilings: _c, ...mine } = snap();
  to.edit = { ...mine, build: { ...mine.build } };
  put(p1, p1.ceilings);
  lent = null;
}

/** A player's own tool, brush, floor and hand, for what their crosshair is on. */
function ctxFor(p: Player): AimContext {
  if (lent?.to === p || (!p.edit && !lent)) return editorContext();
  const e = p.edit ?? lent!.p1;
  return { tool: e.tool, brush: e.brush, floorId: e.floorId, build: e.build };
}

function selectionOf(p: Player): { cells: number[]; things: string[]; floorId: string | null } {
  if (lent?.to === p || (!p.edit && !lent)) {
    const s = store.getState().selection;
    return { ...s, floorId: store.floor?.id ?? null };
  }
  const e = p.edit ?? lent!.p1;
  return { ...e.selection, floorId: e.floorId };
}

// ---------------------------------------------------------------- notes

function toastIds(): Set<number> {
  return new Set(store.getState().toasts.map((t) => t.id));
}

/** What a job said (a refusal, a note) shows in that player's part too. */
function noteNew(p: Player, before: Set<number>): void {
  const fresh = store.getState().toasts.filter((t) => !before.has(t.id));
  if (fresh.length) tell(p, fresh[fresh.length - 1].message, false);
}

function tell(p: Player, text: string, toast = true): void {
  p.note = { text, until: performance.now() + 3200 };
  if (toast) store.log('info', `${p.seat.name}: ${text}`, true);
  changed = true;
}

// ---------------------------------------------------------------- jobs

function drawer(): Player | undefined {
  return session.players.find((p) => p.dragging);
}

/** A job at a player's crosshair, through the 3D view's own Build mode. */
export function playerJob(p: Player, j: CrosshairJob): void {
  if (!p.pane) return;
  if (j === 'cancel' && p.dragging) return endDrag(p, false);
  if (p.dragging) return;
  const other = lent ? lent.to : drawer();
  if (other && other !== p) return tell(p, `Wait: ${other.seat.name} is drawing.`, false);
  if (drawing()) return tell(p, 'Wait: someone is drawing.', false);
  const before = toastIds();
  lendStart(p);
  let drag = false;
  try {
    drag = crosshairJob(j, p.pane);
  } finally {
    if (drag) p.dragging = true;
    else lendEnd();
  }
  noteNew(p, before);
  touch();
}

function endDrag(p: Player, done: boolean): void {
  if (!p.dragging) return;
  p.dragging = false;
  const before = toastIds();
  endDrawing(done);
  if (lent?.to === p) lendEnd();
  noteNew(p, before);
  p.pane?.refresh();
  touch();
}

/** Something changed for everyone (the map, what is held): every part draws again. */
function touch(): void {
  changed = true;
  for (const q of session.players) if (q.pane) q.pane.dirty = true;
}

function stepToolFor(p: Player, dir: 1 | -1): void {
  if (p.dragging) endDrag(p, false);
  if (!p.edit) {
    if (lent) return tell(p, `Wait: ${lent.to.seat.name} is drawing.`, false);
    store.setTool(nextTool(store.getState().tool, dir));
    setBuild(true);
  } else {
    if (lent?.to === p) return;
    p.edit.tool = nextTool(p.edit.tool, dir);
    p.edit.build = { ...p.edit.build, on: true };
  }
  touch();
  bumpTogether();
}

function stepItemFor(p: Player, dir: 1 | -1): void {
  if (!p.edit) {
    if (lent) return tell(p, `Wait: ${lent.to.seat.name} is drawing.`, false);
    const before = toastIds();
    stepItem(dir);
    noteNew(p, before);
  } else {
    if (lent?.to === p) return;
    const s = store.getState();
    const patch = nextItem(p.edit.brush, p.edit.tool, dir, s.project?.assets ?? [], s.options.fillLayer);
    if (patch) p.edit.brush = { ...p.edit.brush, ...patch };
    else tell(p, 'This tool has nothing to choose: pick another tool with the D-pad left or right.', false);
  }
  touch();
}

function toggleBuildFor(p: Player): void {
  if (p.dragging) endDrag(p, false);
  if (!p.edit) {
    if (lent) return tell(p, `Wait: ${lent.to.seat.name} is drawing.`, false);
    if (view3d.build.on) {
      p.lastTool = store.getState().tool;
      store.setTool('hand');
      setBuild(false);
    } else {
      store.setTool(p.lastTool !== 'hand' ? p.lastTool : 'thing');
      setBuild(true);
    }
  } else if (lent?.to !== p) {
    const e = p.edit;
    if (e.build.on) {
      p.lastTool = e.tool;
      p.edit = { ...e, tool: 'hand', build: { ...e.build, on: false, held: null } };
    } else p.edit = { ...e, tool: p.lastTool !== 'hand' ? p.lastTool : 'thing', build: { ...e.build, on: true } };
  }
  touch();
}

function toggleSnapFor(p: Player): void {
  if (!p.edit && !lent) view3d.setSnap(!view3d.build.snap);
  else if (p.edit && lent?.to !== p) p.edit.build = { ...p.edit.build, snap: !p.edit.build.snap };
  touch();
}

function turnFor(p: Player, wheel?: { deltaY: number; carry: number }): number {
  if (lent && lent.to !== p) {
    tell(p, `Wait: ${lent.to.seat.name} is drawing.`, false);
    return 0;
  }
  let carry = 0;
  lendStart(p);
  try {
    carry = turn(wheel ?? 1);
  } finally {
    if (!p.dragging) lendEnd();
  }
  touch();
  return carry;
}

function act(p: Player, a: BuildAction): void {
  switch (a) {
    case 'use':
    case 'erase':
    case 'grab':
    case 'copy':
    case 'cancel':
      return playerJob(p, a);
    case 'turn':
      return void turnFor(p);
    case 'use-end':
      return endDrag(p, true);
    case 'tool-next':
    case 'tool-prev':
      return stepToolFor(p, a === 'tool-next' ? 1 : -1);
    case 'item-next':
    case 'item-prev':
      return stepItemFor(p, a === 'item-next' ? 1 : -1);
    case 'undo':
    case 'redo': {
      if (lent || drawer()) return tell(p, `Wait: ${(lent?.to ?? drawer())!.seat.name} is drawing.`, false);
      const before = toastIds();
      history(a === 'redo');
      noteNew(p, before);
      return touch();
    }
    case 'build':
      return toggleBuildFor(p);
    case 'snap':
      return toggleSnapFor(p);
    case 'play':
      return void playTogether();
    case 'menu':
      return p.menu ? closeMenu(p) : openMenu(p);
  }
}

// ---------------------------------------------------------------- menus

export interface MenuItem {
  id: string;
  label: string;
  keys?: string;
}

export function menuItems(p: Player): MenuItem[] {
  const pad = !p.seat.keyboard;
  const ctx = ctxFor(p);
  const k = (padKey: string, key: string) => (pad ? padKey : key);
  const items: MenuItem[] = [
    { id: 'grab', label: ctx.build.held ? 'Put it down' : 'Pick up the object at the crosshair', keys: k('A', 'Click it') },
    { id: 'copy', label: 'Copy the object at the crosshair', keys: k('X', 'C') },
    { id: 'turn', label: 'Turn it', keys: k('Y', 'T') },
    { id: 'cancel', label: 'Put back / cancel', keys: k('B', 'Esc') },
    { id: 'tool-next', label: 'Next tool', keys: k('D-pad right', '.') },
    { id: 'tool-prev', label: 'Previous tool', keys: k('D-pad left', ',') },
    { id: 'item-next', label: 'Next item (object, texture)', keys: k('D-pad up', ']') },
    { id: 'item-prev', label: 'Previous item', keys: k('D-pad down', '[') },
    { id: 'undo', label: 'Undo (the last change, whoever made it)', keys: k('View', 'Ctrl+Z') },
    { id: 'redo', label: 'Redo', keys: k('View + A', 'Ctrl+Y') },
    { id: 'build', label: ctx.build.on ? 'Build mode: turn off' : 'Build mode: turn on', keys: k('View + Y', 'B') },
    { id: 'snap', label: ctx.build.snap ? 'Snap: grid (switch to free)' : 'Snap: free (switch to grid)', keys: k('R3', 'G') },
    { id: 'play', label: 'Play this map together', keys: k('View + X', '') },
    { id: 'join', label: 'Let another player join' },
  ];
  if (pad) items.push({ id: 'leave', label: 'Leave (this controller stops building)' });
  items.push(
    { id: 'exit', label: 'Back to the editor (everyone)' },
    { id: 'help', label: pad ? 'Controller buttons' : 'Keys and buttons' },
    { id: 'close', label: 'Close', keys: k('B or Start', 'Tab') },
  );
  return items;
}

export function openMenu(p: Player): void {
  if (p.dragging) endDrag(p, false);
  p.menu = { index: 0, help: false };
  if (p.seat.keyboard && document.pointerLockElement) document.exitPointerLock();
  bumpTogether();
}

export function closeMenu(p: Player): void {
  p.menu = null;
  bumpTogether();
}

/** A menu choice (a click, or A on the controller). */
export function chooseMenu(p: Player, id: string): void {
  if (id === 'help') {
    p.menu = { index: p.menu?.index ?? 0, help: !p.menu?.help };
    return bumpTogether();
  }
  closeMenu(p);
  switch (id) {
    case 'grab':
    case 'copy':
    case 'cancel':
      return playerJob(p, id);
    case 'turn':
      return void turnFor(p);
    case 'tool-next':
    case 'tool-prev':
    case 'item-next':
    case 'item-prev':
    case 'undo':
    case 'redo':
    case 'build':
    case 'snap':
    case 'play':
      return act(p, id);
    case 'join':
      return openJoin();
    case 'leave':
      return leave(p);
    case 'exit':
      return exitTogether();
  }
}

// ---------------------------------------------------------------- players

function freshEdit(): Edit {
  const s = store.getState();
  const tool = s.tool === 'hand' ? 'thing' : s.tool;
  return {
    tool,
    brush: { ...s.brush },
    selection: { cells: [], things: [] },
    floorId: store.floor?.id ?? null,
    build: { on: true, snap: view3d.build.snap, held: null, placeAngle: null },
  };
}

function newPlayer(seat: Seat, cam: ViewCamera, edit: Edit | null): Player {
  return {
    seat,
    cam,
    edit,
    lastTool: edit?.tool ?? store.getState().tool,
    menu: null,
    menuMem: { stick: null },
    note: null,
    dragging: false,
    pane: null,
    wrap: null,
    target: null,
  };
}

export function seats(): Seat[] {
  return session.players.map((p) => p.seat);
}

/** A controller joins (A on the join screen): the next free player, 2 to 4. */
export function join(pad: PadRef): Player | null {
  if (!togetherOn()) return null;
  if (session.players.some((p) => p.seat.pad?.index === pad.index && p.seat.pad.id === pad.id)) return null;
  if (session.players.length >= MAX_LOCAL) {
    store.log('info', `${MAX_LOCAL} players at most can build together.`, true);
    return null;
  }
  let n = 1;
  while (session.players.some((p) => p.seat.player === n)) n++;
  const p1 = session.players[0];
  const player = newPlayer(
    { player: n, name: `Player ${n + 1}`, color: n, keyboard: false, pad: { index: pad.index, id: pad.id } },
    { ...p1.cam },
    freshEdit(),
  );
  session.players = [...session.players, player].sort((a, b) => a.seat.player - b.seat.player);
  setLocalSeats(seats());
  touch();
  bumpTogether();
  return player;
}

/** A controller player leaves (their own B on the join screen, or Leave in their menu). Player 1 is always in. */
export function leave(p: Player): void {
  if (p.seat.keyboard) return;
  if (p.dragging) endDrag(p, false);
  session.players = session.players.filter((q) => q !== p);
  setLocalSeats(seats());
  touch();
  bumpTogether();
}

// ---------------------------------------------------------------- starting and ending

let raf = 0;
let lastT = 0;
let changed = true;
let wasPlaying = false;
let offs: (() => void)[] = [];
let settings = loadPadSettings();
const padMems = new Map<string, PadMemory>();
/** Player 1's flying keys held, and the build state before Build together (given back after). */
const keys: FlyInput = {};
const held = new Set<string>();
let wasOn = false;

/**
 * Start Build together on the map being edited: the join screen first. `pad`: a controller already joining (the
 * controller box's "Split-screen: build together").
 */
export function startTogether(opts: { pad?: PadRef | null } = {}): boolean {
  const s = store.getState();
  const level = store.level;
  if (togetherOn() || !level || s.play || !s.project) return false;
  const f = store.floor ? level.floors.indexOf(store.floor) : 0;
  session.phase = 'setup';
  session.joining = false;
  session.levelId = level.id;
  const p1 = newPlayer({ player: 0, name: 'Player 1', color: 0, keyboard: true, pad: null }, cameraFor(level, Math.max(0, f)), null);
  session.players = [p1];
  wasOn = view3d.build.on;
  // Everyone builds: player 1 too (Grab only looks).
  if (s.tool === 'hand') store.setTool('thing');
  setBuild(true);
  setTogetherOn(true);
  if (opts.pad) join(opts.pad);
  setLocalSeats(seats());
  padMems.clear();
  installInput();
  lastT = 0;
  if (!raf) raf = requestAnimationFrame(tick);
  bumpTogether();
  return true;
}

/** From the join screen: everyone builds. */
export function beginBuilding(): void {
  session.phase = 'build';
  session.joining = false;
  touch();
  bumpTogether();
}

export function openJoin(): void {
  session.joining = true;
  if (document.pointerLockElement) document.exitPointerLock();
  bumpTogether();
}

export function closeJoin(): void {
  session.joining = false;
  touch();
  bumpTogether();
}

function endAllDrags(): void {
  for (const p of session.players) if (p.dragging) endDrag(p, false);
  if (lent) lendEnd();
  if (drawing()) endDrawing(false);
}

/** Back to the editor (Esc, or the menu's Back to the editor): player 1's camera is the 3D view's. */
export function exitTogether(): void {
  if (!togetherOn()) return;
  endAllDrags();
  if (document.pointerLockElement) document.exitPointerLock();
  cancelAnimationFrame(raf);
  raf = 0;
  offs.forEach((f) => f());
  offs = [];
  held.clear();
  for (const k of Object.keys(keys) as (keyof FlyInput)[]) keys[k] = false;
  const level = store.level;
  const p1 = session.players[0];
  if (level && p1 && level.id === session.levelId) view3d.setCamera(level.id, clampCamera(p1.cam, level));
  // The 3D view as it was: in Map + 3D and 3D, Build mode follows the tool; on the map, as before.
  if (store.getState().viewMode === 'map') setBuild(wasOn);
  else setBuild(store.getState().tool !== 'hand');
  for (const p of session.players) p.pane = null;
  session.players = [];
  session.levelId = null;
  setLocalSeats(null);
  setTogetherOn(false);
  bumpTogether();
}

/** "Play this map together": split-screen play with the same players, straight in (playModes.ts). */
export async function playTogether(): Promise<boolean> {
  if (!togetherOn()) return false;
  endAllDrags();
  for (const p of session.players) p.menu = null;
  if (document.pointerLockElement) document.exitPointerLock();
  bumpTogether();
  const ok = await testSplitScreen({ levelId: session.levelId ?? undefined, seats: seats(), go: true });
  if (!ok) store.log('info', 'Split-screen could not start on this map.', true);
  return ok;
}

// ---------------------------------------------------------------- the panes

/** A player's part of the screen is on the page: its picture, and (player 1) the mouse. Returns what lets it go. */
export function attachPane(p: Player, canvas: HTMLCanvasElement, overlay: HTMLCanvasElement, wrap: HTMLElement): () => void {
  let pane: PaneView;
  try {
    pane = new PaneView(canvas, overlay, () => p.cam);
  } catch (e) {
    wrap.dataset.failed = e instanceof Error ? e.message : String(e);
    return () => {};
  }
  p.pane = pane;
  p.wrap = wrap;
  changed = true;
  const mouseOffs = p.seat.keyboard ? mouseFor(p, canvas) : () => {};
  return () => {
    mouseOffs();
    if (p.dragging) endDrag(p, false);
    if (p.pane === pane) p.pane = null;
    if (p.wrap === wrap) p.wrap = null;
    pane.dispose();
  };
}

/** Player 1's mouse on their part: looks round (the pointer stays in it once clicked), left click the tool, right click erases. */
function mouseFor(p: Player, canvas: HTMLCanvasElement): () => void {
  let press: { x: number; y: number; sx: number; sy: number; button: number; moved: boolean } | null = null;
  let wheelCarry = 0;
  let itemCarry = 0;
  const locked = () => document.pointerLockElement === canvas;
  const look = (dx: number, dy: number) => {
    const level = store.level;
    if (!level) return;
    p.cam = clampCamera(lookBy(p.cam, dx, dy), level);
    changed = true;
    if (p.dragging && p.pane) dragTo(p.pane);
  };
  const down = (e: PointerEvent) => {
    e.preventDefault();
    if (e.button !== 0 && e.button !== 2) return;
    if (p.menu || session.phase !== 'build' || session.joining) return;
    if (locked()) return playerJob(p, e.button === 2 ? 'erase' : 'use');
    try {
      const r = canvas.requestPointerLock() as unknown;
      if (r instanceof Promise) r.catch(() => {});
    } catch {
      // No pointer lock here: a drag looks round, a click uses the tool.
    }
    press = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, button: e.button, moved: false };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Gone already.
    }
  };
  const move = (e: PointerEvent) => {
    if (locked()) return look(e.movementX, e.movementY);
    if (!press) return;
    if (!press.moved && Math.hypot(e.clientX - press.sx, e.clientY - press.sy) < 6) return;
    press.moved = true;
    look(e.clientX - press.x, e.clientY - press.y);
    press.x = e.clientX;
    press.y = e.clientY;
  };
  const up = (e: PointerEvent) => {
    if (locked()) {
      if (e.button === 0 && p.dragging) endDrag(p, true);
      press = null;
      return;
    }
    const was = press;
    press = null;
    if (!was || was.moved || e.type !== 'pointerup') return;
    // Not locked (yet): a click is a press and a release at the crosshair.
    playerJob(p, was.button === 2 ? 'erase' : 'use');
    if (p.dragging) endDrag(p, true);
  };
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    if (p.menu || session.phase !== 'build') return;
    const dy = e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
    if (view3d.build.held && !lent) {
      wheelCarry = turnFor(p, { deltaY: dy, carry: wheelCarry });
      return;
    }
    itemCarry += dy;
    while (Math.abs(itemCarry) >= 50) {
      const dir = itemCarry > 0 ? 1 : -1;
      itemCarry -= dir * 100;
      stepItemFor(p, dir);
    }
  };
  const noMenu = (e: Event) => e.preventDefault();
  canvas.addEventListener('pointerdown', down);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', wheel, { passive: false });
  canvas.addEventListener('contextmenu', noMenu);
  return () => {
    canvas.removeEventListener('pointerdown', down);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', up);
    canvas.removeEventListener('pointercancel', up);
    canvas.removeEventListener('wheel', wheel);
    canvas.removeEventListener('contextmenu', noMenu);
    if (locked()) document.exitPointerLock();
  };
}

// ---------------------------------------------------------------- player 1's keys

function fromHeld(): void {
  for (const k of Object.values(FLY_KEYS)) keys[k] = false;
  for (const key of held) keys[FLY_KEYS[key]] = true;
}

function installInput(): void {
  const keyDown = (e: KeyboardEvent) => {
    const s = store.getState();
    if (!togetherOn() || s.play || s.dialog || isTextEntry(e.target)) return;
    const key = e.key.toLowerCase();
    const ctrl = e.ctrlKey || e.metaKey;
    const own = () => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    if (session.phase === 'setup' || session.joining) {
      // The join screen: Esc goes back, Enter starts; Tab and a focused button's own keys work it; nothing else reaches the editor.
      const onButton = (e.target as HTMLElement | null)?.tagName === 'BUTTON' || (e.target as HTMLElement | null)?.tagName === 'INPUT';
      if (key === 'escape') {
        own();
        if (session.joining) closeJoin();
        else exitTogether();
      } else if (key === 'enter' && !onButton) {
        own();
        if (session.joining) closeJoin();
        else beginBuilding();
      } else if (key === 'tab' || ((key === 'enter' || key === ' ') && onButton) || (ctrl && key === 's')) return;
      else own();
      return;
    }
    const p1 = session.players[0];
    if (!p1) return;
    if (e.key === 'Shift') keys.fast = true;
    if (ctrl || e.altKey) {
      if (lent) {
        own();
        return tell(p1, `Wait: ${lent.to.seat.name} is drawing.`, false);
      }
      if (ctrl && (key === 'z' || key === 'y')) {
        own();
        act(p1, key === 'y' || e.shiftKey ? 'redo' : 'undo');
      }
      return;
    }
    if (e.key === 'F5') return own();
    if (p1.menu) {
      own();
      if (key === 'escape' || key === 'tab') closeMenu(p1);
      return;
    }
    if (Object.hasOwn(FLY_KEYS, key)) {
      own();
      held.add(key);
      fromHeld();
      keys.fast = e.shiftKey;
      return;
    }
    if (e.key === 'Shift') return;
    const once = !e.repeat;
    switch (key) {
      case 'escape':
        own();
        if (p1.dragging) return endDrag(p1, false);
        if (!lent && view3d.build.held) {
          cancel();
          return touch();
        }
        return exitTogether();
      case 'tab':
        own();
        return openMenu(p1);
      case 'b':
        own();
        return void (once && toggleBuildFor(p1));
      case 'g':
        own();
        return void (once && toggleSnapFor(p1));
      case 'c':
        own();
        return void (once && playerJob(p1, 'copy'));
      case 't':
        own();
        return void turnFor(p1);
      case '[':
      case ']':
        own();
        if (view3d.build.held && !lent) return void turnFor(p1, { deltaY: key === ']' ? 100 : -100, carry: 0 });
        return stepItemFor(p1, key === ']' ? 1 : -1);
      case ',':
      case '.':
        own();
        return stepToolFor(p1, key === '.' ? 1 : -1);
      case 'delete':
      case 'backspace':
        own();
        if (!once) return;
        if (lent) return tell(p1, `Wait: ${lent.to.seat.name} is drawing.`, false);
        remove(null);
        return touch();
      case 'r': {
        own();
        const level = store.level;
        if (level && once) p1.cam = overviewCamera(level);
        return touch();
      }
      case '3':
        // The view switch (Map, Map + 3D, 3D) waits until you are back in the editor.
        return own();
    }
    // The editor's other keys (tools by their letter, floors) work for player 1, unless their hands are lent out.
    if (lent && e.key.length === 1) {
      own();
      tell(p1, `Wait: ${lent.to.seat.name} is drawing.`, false);
    }
  };
  const keyUp = (e: KeyboardEvent) => {
    if (e.key === 'Shift') keys.fast = false;
    if (held.delete(e.key.toLowerCase())) fromHeld();
  };
  const blur = () => {
    held.clear();
    fromHeld();
    keys.fast = false;
  };
  window.addEventListener('keydown', keyDown, true);
  window.addEventListener('keyup', keyUp, true);
  window.addEventListener('blur', blur);
  const offStore = store.subscribe(() => (changed = true));
  const offView = view3d.subscribe(() => (changed = true));
  offs.push(
    () => window.removeEventListener('keydown', keyDown, true),
    () => window.removeEventListener('keyup', keyUp, true),
    () => window.removeEventListener('blur', blur),
    offStore,
    offView,
  );
}

// ---------------------------------------------------------------- each frame

function padKey(p: { index: number; id: string }): string {
  return `${p.index}:${p.id}`;
}

function tick(t: number): void {
  raf = 0;
  if (!togetherOn()) return;
  raf = requestAnimationFrame(tick);
  const s = store.getState();
  const level = store.level;
  if (!s.project || !level || s.screen !== 'editor' || level.id !== session.levelId) return exitTogether();
  if (s.play) {
    if (!wasPlaying) {
      wasPlaying = true;
      endAllDrags();
    }
    lastT = 0;
    return;
  }
  if (wasPlaying) {
    // Back from playing together: the players' seats again; what the controllers hold now is not a press.
    wasPlaying = false;
    setLocalSeats(seats());
    padMems.clear();
    settings = loadPadSettings();
    touch();
  }
  const dt = lastT ? Math.min(0.1, (t - lastT) / 1000) : 1 / 60;
  lastT = t;
  const blocked = !!s.dialog;
  const setup = session.phase === 'setup' || session.joining;
  const seen = new Set<string>();
  for (const pad of connectedPads()) {
    const key = padKey(pad);
    seen.add(key);
    let mem = padMems.get(key);
    if (!mem) padMems.set(key, (mem = freshMemory()));
    const before = mem.down;
    const buttons = pad.buttons.map((_, i) => padDown(pad, i));
    const r = readBuildPad(buttons, pad.axes, mem, settings.deadZone);
    const pressed = new Set<number>();
    if (before.length) buttons.forEach((d, i) => d && !before[i] && pressed.add(i));
    if (blocked) continue;
    const owner = session.players.find((p) => samePad(pad, p.seat.pad));
    if (setup) {
      setupInput(pad, owner, pressed);
      continue;
    }
    if (!owner) continue;
    if (owner.menu) {
      const m = readMenuPad(pressed, stickDir(pad), owner.menuMem);
      const items = menuItems(owner);
      if (m === 'up' || m === 'down') {
        owner.menu = { ...owner.menu, index: step(owner.menu.index, items.length, m === 'up' ? -1 : 1) };
        bumpTogether();
      } else if (m === 'press') chooseMenu(owner, items[Math.min(owner.menu.index, items.length - 1)].id);
      else if (m === 'close') closeMenu(owner);
      continue;
    }
    if (padMoves(r)) {
      owner.cam = clampCamera(padCamera(owner.cam, r, dt, settings), level);
      changed = true;
      if (owner.dragging && owner.pane) dragTo(owner.pane);
    }
    for (const a of r.actions) {
      if (!togetherOn() || store.getState().play) return;
      act(owner, a);
    }
  }
  for (const k of [...padMems.keys()]) if (!seen.has(k)) padMems.delete(k);
  if (!togetherOn()) return;
  // Player 1 flies with the keys.
  const p1 = session.players[0];
  if (p1 && !setup && !blocked && anyHeld(keys)) {
    p1.cam = clampCamera(flyStep(p1.cam, keys, dt), level);
    changed = true;
    if (p1.dragging && p1.pane) dragTo(p1.pane);
  }
  if (!lent) checkHeld(level);
  draw();
}

function setupInput(pad: Gamepad, owner: Player | undefined, pressed: Set<number>): void {
  if (!owner) {
    if (pressed.has(0)) join(padRef(pad));
    return;
  }
  if (pressed.has(1) && !owner.seat.keyboard) return leave(owner);
  if (pressed.has(9)) {
    if (session.joining) closeJoin();
    else beginBuilding();
  }
}

/** A player's carried object is gone (undone, or deleted by someone else): let go of it. */
function dropGone(p: Player): void {
  const held = p.edit?.build.held;
  const level = store.level;
  if (held?.kind === 'move' && lent?.to !== p && level && !level.floors.some((f) => f.things.some((t) => t.id === held.id))) {
    p.edit!.build = { ...p.edit!.build, held: null };
    changed = true;
  }
}

function draw(): void {
  const now = performance.now();
  let notes = false;
  for (const p of session.players) {
    dropGone(p);
    if (p.note && p.note.until < now) {
      p.note = null;
      notes = true;
    }
  }
  const any = changed || notes || session.players.some((p) => p.pane?.dirty);
  if (!any || session.phase !== 'build') return;
  changed = false;
  for (const p of session.players) {
    const pane = p.pane;
    if (!pane) continue;
    pane.fit();
    const ctx = ctxFor(p);
    const hand = aimAs(ctx, () => inHand());
    pane.syncHand(ctx.build.held?.kind === 'move' ? ctx.build.held.id : null, hand ? { type: hand.type, props: hand.props } : null);
    const target = ctx.build.on || ctx.build.held ? aimWith(pane, ctx) : null;
    p.target = target;
    const others = session.players.filter((q) => q !== p).map((q) => ({ label: shortName(q), color: colorOf(q), x: q.cam.x, y: q.cam.y, z: q.cam.z }));
    pane.draw({
      cam: p.cam,
      target,
      hand: hand ? { type: hand.type, props: hand.props } : null,
      color: colorOf(p),
      drawing: p.dragging,
      placing: !!hand,
      tool: ctx.tool,
      snap: ctx.build.snap,
      selection: selectionOf(p),
      others,
    });
    label(p, ctx, target);
  }
}

/** The words on a player's part ("P2 · Paint wall · Brick"), and what tests read. */
function label(p: Player, ctx: AimContext, target: Target | null): void {
  const wrap = p.wrap;
  if (!wrap) return;
  const s = store.getState();
  const held = ctx.build.held;
  const assets = s.project?.assets ?? [];
  const item = itemLabel(ctx.brush, ctx.tool, assets, s.options.fillLayer);
  const what = held
    ? `${held.kind === 'move' ? 'Holding' : 'Copy of'}: ${aimAs(ctx, () => inHand())?.name ?? ''}`
    : [toolLabel(ctx.tool), item].filter(Boolean).join(' · ');
  const text = `${shortName(p)} · ${what}`;
  const el = wrap.querySelector<HTMLElement>('[data-coop-label]');
  if (el && el.textContent !== text) el.textContent = text;
  const note = wrap.querySelector<HTMLElement>('[data-coop-note]');
  const nt = p.note?.text ?? '';
  if (note && note.textContent !== nt) {
    note.textContent = nt;
    note.hidden = !nt;
  }
  const pad = p.seat.pad ? connectedPads().find((q) => samePad(q, p.seat.pad)) : null;
  const gone = wrap.querySelector<HTMLElement>('[data-coop-gone]');
  if (gone) gone.hidden = !p.seat.pad || !!pad;
  wrap.dataset.tool = ctx.tool;
  wrap.dataset.item = item ?? '';
  wrap.dataset.held = held ? held.type : '';
  wrap.dataset.aim = target?.kind ?? '';
  wrap.dataset.ok = target ? String(target.ok) : '';
  wrap.dataset.cell = target?.cell ? `${target.floor}:${target.cell.x},${target.cell.y}` : '';
  wrap.dataset.drawing = p.dragging ? '1' : '';
  wrap.dataset.cam = `${p.cam.x.toFixed(2)},${p.cam.y.toFixed(2)},${p.cam.z.toFixed(2)}`;
}

/** For tests and scripts (window.sfmCoop): the players' cameras, set and read. */
export const coopHooks = {
  players: () =>
    session.players.map((p) => ({ player: p.seat.player + 1, name: p.seat.name, pad: p.seat.pad ? padLabel(p.seat.pad.id) : null, cam: { ...p.cam } })),
  setCamera(player: number, cam: Partial<ViewCamera> & { yawDeg?: number; pitchDeg?: number }): boolean {
    const p = session.players.find((q) => q.seat.player === player - 1);
    const level = store.level;
    if (!p || !level) return false;
    const yaw = cam.yawDeg !== undefined ? (cam.yawDeg * Math.PI) / 180 : (cam.yaw ?? p.cam.yaw);
    const pitch = cam.pitchDeg !== undefined ? (cam.pitchDeg * Math.PI) / 180 : (cam.pitch ?? p.cam.pitch);
    p.cam = clampCamera({ ...p.cam, ...cam, yaw, pitch }, level);
    touch();
    return true;
  },
  phase: () => (togetherOn() ? (session.joining ? 'joining' : session.phase) : 'off'),
};
