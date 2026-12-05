/**
 * Level checks shown in the editor's Problems panel (and, from Phase 2, before
 * a playtest). Messages are plain language with a hint on how to fix them.
 */
import { cellAt, doorAxis, inBounds, isOpen, playerStart } from './ops';
import { MAX_STEP_UP, PLAYER_HEIGHT, SKY, type Cell, type CellPos, type Level } from './types';

export type Severity = 'error' | 'warning' | 'info';

export interface Problem {
  /** Stable key, e.g. "no-start" or "unreachable:204". */
  id: string;
  levelId: string;
  severity: Severity;
  message: string;
  hint?: string;
  /** Where to look on the map. */
  at?: CellPos;
  /** Cells to highlight. */
  cells?: number[];
}

/**
 * Can the player walk from open cell a into open neighbour b? They can climb
 * up to MAX_STEP_UP, drop down any distance, and need PLAYER_HEIGHT of
 * headroom through the gap. Doors count as open (keys arrive in Phase 4).
 */
export function canStep(a: Cell, b: Cell): boolean {
  if (a.kind !== 'floor' || b.kind !== 'floor') return false;
  if (b.floorHeight - a.floorHeight > MAX_STEP_UP) return false;
  const gap = Math.min(a.ceilingHeight, b.ceilingHeight) - Math.max(a.floorHeight, b.floorHeight);
  return gap >= PLAYER_HEIGHT;
}

const N4 = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;

/** Cells the player can walk to from the player start (1 = reachable), or null without a valid start. */
export function reachableFromStart(level: Level): Uint8Array | null {
  const start = playerStart(level);
  if (!start) return null;
  const sx = Math.floor(start.x);
  const sy = Math.floor(start.y);
  if (!isOpen(cellAt(level, sx, sy))) return null;
  const seen = new Uint8Array(level.width * level.height);
  const stack = [sy * level.width + sx];
  seen[stack[0]] = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % level.width;
    const y = (i - x) / level.width;
    const here = level.cells[i];
    for (const [dx, dy] of N4) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(level, nx, ny)) continue;
      const ni = ny * level.width + nx;
      if (seen[ni]) continue;
      if (canStep(here, level.cells[ni])) {
        seen[ni] = 1;
        stack.push(ni);
      }
    }
  }
  return seen;
}

/** Group a set of cell indices into 4-connected pieces. */
function components(level: Level, member: Uint8Array): number[][] {
  const seen = new Uint8Array(member.length);
  const out: number[][] = [];
  for (let i = 0; i < member.length; i++) {
    if (!member[i] || seen[i]) continue;
    const comp: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop()!;
      comp.push(j);
      const x = j % level.width;
      const y = (j - x) / level.width;
      for (const [dx, dy] of N4) {
        const nx = x + dx;
        const ny = y + dy;
        if (!inBounds(level, nx, ny)) continue;
        const nj = ny * level.width + nx;
        if (member[nj] && !seen[nj]) {
          seen[nj] = 1;
          stack.push(nj);
        }
      }
    }
    out.push(comp.sort((p, q) => p - q));
  }
  return out;
}

function posOf(level: Level, i: number): CellPos {
  return { x: i % level.width, y: Math.floor(i / level.width) };
}

const SEVERITY_ORDER: Record<Severity, number> = { error: 0, warning: 1, info: 2 };

export function validateLevel(level: Level, textureExists: (id: string) => boolean): Problem[] {
  const out: Problem[] = [];
  const add = (p: Omit<Problem, 'levelId'>) => out.push({ ...p, levelId: level.id });

  let openCount = 0;
  for (const c of level.cells) if (c.kind === 'floor') openCount++;
  if (!openCount) {
    add({
      id: 'no-floor',
      severity: 'info',
      message: 'This map has no floor yet.',
      hint: 'Drag with the Room tool (R) to make your first room.',
    });
  }

  // Player start.
  const start = playerStart(level);
  const starts = level.things.filter((t) => t.type === 'player_start');
  let startOk = false;
  if (!start) {
    add({
      id: 'no-start',
      severity: 'error',
      message: 'There is no player start.',
      hint: 'Pick the Player Start tool (P) and click inside a room.',
    });
  } else {
    const sx = Math.floor(start.x);
    const sy = Math.floor(start.y);
    const cell = cellAt(level, sx, sy);
    if (!isOpen(cell)) {
      add({
        id: 'start-in-wall',
        severity: 'error',
        message: 'The player start is inside a wall or outside the level.',
        hint: 'Move it onto an open floor with the Player Start tool (P).',
        at: { x: sx, y: sy },
      });
    } else if (cell!.ceilingHeight - cell!.floorHeight < PLAYER_HEIGHT) {
      add({
        id: 'start-low',
        severity: 'error',
        message: 'The ceiling above the player start is too low to stand in.',
        hint: `Give that spot at least ${PLAYER_HEIGHT} height steps between floor and ceiling.`,
        at: { x: sx, y: sy },
      });
    } else startOk = true;
    if (starts.length > 1) {
      add({
        id: 'many-starts',
        severity: 'warning',
        message: `There are ${starts.length} player starts; only the first one is used.`,
        hint: 'Delete the extra ones.',
      });
    }
  }

  // Areas the player cannot reach.
  if (startOk) {
    const reach = reachableFromStart(level)!;
    const unreached = new Uint8Array(level.cells.length);
    let any = false;
    level.cells.forEach((c, i) => {
      if (c.kind === 'floor' && !reach[i]) {
        unreached[i] = 1;
        any = true;
      }
    });
    if (any) {
      for (const comp of components(level, unreached)) {
        add({
          id: `unreachable:${comp[0]}`,
          severity: 'warning',
          message:
            comp.length === 1
              ? 'One floor cell cannot be reached from the player start.'
              : `An area of ${comp.length} floor cells cannot be reached from the player start.`,
          hint: 'Connect it with a corridor, a door or stairs. The player can climb 2 height steps at a time.',
          at: posOf(level, comp[0]),
          cells: comp,
        });
      }
    }
  }

  // Per-cell checks.
  const lowCeilings: number[] = [];
  const openToVoid: number[] = [];
  const missing = new Map<string, number[]>();
  const noteTexture = (id: string, i: number) => {
    if (id === SKY || textureExists(id)) return;
    const list = missing.get(id);
    if (list) list.push(i);
    else missing.set(id, [i]);
  };
  level.cells.forEach((c, i) => {
    if (c.kind === 'empty') return;
    const p = posOf(level, i);
    noteTexture(c.wall, i);
    if (c.kind !== 'floor') return;
    noteTexture(c.floor, i);
    noteTexture(c.ceiling, i);
    if (c.door) {
      noteTexture(c.door.texture, i);
      if (!doorAxis(level, p)) {
        add({
          id: `door-frame:${i}`,
          severity: 'warning',
          message: 'This door is not set in a wall.',
          hint: 'Doors work best in a one-cell gap between two walls, like the end of a corridor.',
          at: p,
          cells: [i],
        });
      }
    } else if (c.ceilingHeight - c.floorHeight < PLAYER_HEIGHT) lowCeilings.push(i);
    for (const [dx, dy] of N4) {
      const n = cellAt(level, p.x + dx, p.y + dy);
      if (n && n.kind === 'empty') {
        openToVoid.push(i);
        break;
      }
    }
  });

  if (lowCeilings.length) {
    add({
      id: 'low-ceiling',
      severity: 'warning',
      message: `${lowCeilings.length} floor cell${lowCeilings.length === 1 ? ' has' : 's have'} a ceiling too low to walk under.`,
      hint: `Leave at least ${PLAYER_HEIGHT} height steps between floor and ceiling.`,
      at: posOf(level, lowCeilings[0]),
      cells: lowCeilings,
    });
  }
  for (const [id, cells] of missing) {
    add({
      id: `missing-texture:${id}`,
      severity: 'warning',
      message: `Missing texture "${id}" (used in ${cells.length} place${cells.length === 1 ? '' : 's'}).`,
      hint: 'It shows as a checkerboard. Repaint those cells with a texture from the library.',
      at: posOf(level, cells[0]),
      cells,
    });
  }
  if (openToVoid.length) {
    add({
      id: 'open-to-void',
      severity: 'info',
      message: `${openToVoid.length} floor cell${openToVoid.length === 1 ? ' touches' : 's touch'} empty space with no wall.`,
      hint: 'The game shows the default wall there. Paint walls around them to choose the look.',
      at: posOf(level, openToVoid[0]),
      cells: openToVoid,
    });
  }

  return out.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
}

export function countBySeverity(problems: readonly Problem[]): Record<Severity, number> {
  const c: Record<Severity, number> = { error: 0, warning: 0, info: 0 };
  for (const p of problems) c[p.severity]++;
  return c;
}
