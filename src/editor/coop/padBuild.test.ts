import { describe, expect, it } from 'vitest';
import { PAD_BUTTONS as B } from '../../player/gamepad';
import { FLY_SPEED, PITCH_LIMIT, type ViewCamera } from '../view3d/camera';
import { PAD_BUILD_CONTROLS, PAD_TOGETHER_CONTROLS } from './padBuildControls';
import { freshMemory, padCamera, padMoves, readBuildPad, readMenuPad, step, type PadMemory } from './padBuild';
import { PAD_THINGS, PAD_TOOLS, itemLabel, nextItem, nextTool, textureIds, toolLabel } from './items';
import type { Brush } from '../types';

const NONE = Array.from({ length: 17 }, () => false);
const AXES0 = [0, 0, 0, 0];
const down = (...ids: number[]) => NONE.map((_, i) => ids.includes(i));

/** Read once with nothing held (the first read only learns what is held), then with `ids` held. */
function press(mem: PadMemory, ...ids: number[]) {
  return readBuildPad(down(...ids), AXES0, mem, 15);
}
function ready(): PadMemory {
  const mem = freshMemory();
  readBuildPad(NONE, AXES0, mem, 15);
  return mem;
}

describe('controller buttons → building jobs', () => {
  it('each button does its own job once, on the press', () => {
    const cases: [number, string][] = [
      [B.rt, 'use'],
      [B.lt, 'erase'],
      [B.a, 'grab'],
      [B.b, 'cancel'],
      [B.x, 'copy'],
      [B.y, 'turn'],
      [B.right, 'tool-next'],
      [B.left, 'tool-prev'],
      [B.up, 'item-next'],
      [B.down, 'item-prev'],
      [B.r3, 'snap'],
      [B.start, 'menu'],
    ];
    for (const [button, job] of cases) {
      const mem = ready();
      expect(press(mem, button).actions, `button ${button}`).toEqual([job]);
      // Held: no second press.
      expect(press(mem, button).actions).toEqual([]);
    }
  });

  it('PADC: building on your own, the D-pad belongs to the cursor: alone it does no job; View + D-pad steps the tool and the item, and is not Undo', () => {
    const o = { dpadCursor: true };
    for (const button of [B.right, B.left, B.up, B.down]) {
      const mem = ready();
      expect(readBuildPad(down(button), AXES0, mem, 15, o).actions, `D-pad ${button} alone`).toEqual([]);
    }
    const steps: [number, string][] = [
      [B.right, 'tool-next'],
      [B.left, 'tool-prev'],
      [B.up, 'item-next'],
      [B.down, 'item-prev'],
    ];
    for (const [button, job] of steps) {
      const mem = ready();
      expect(readBuildPad(down(B.back), AXES0, mem, 15, o).actions).toEqual([]);
      expect(readBuildPad(down(B.back, button), AXES0, mem, 15, o).actions, `View + ${button}`).toEqual([job]);
      expect(readBuildPad(down(), AXES0, mem, 15, o).actions, 'letting go of View after a combination is not Undo').toEqual([]);
    }
    // The other buttons are as before.
    const mem = ready();
    expect(readBuildPad(down(B.rt), AXES0, mem, 15, o).actions).toEqual(['use']);
  });

  it('PADC: the controller lists: building on your own names the cursor and View + D-pad; building together keeps the D-pad steps', () => {
    const solo = PAD_BUILD_CONTROLS.map((c) => `${c.button}: ${c.does}`).join(' | ');
    expect(solo).toContain('View + D-pad left / right: Previous / next tool');
    expect(solo).toMatch(/D-pad: Show the cursor/);
    expect(solo).toMatch(/On-screen keyboard/);
    const together = PAD_TOGETHER_CONTROLS.map((c) => `${c.button}: ${c.does}`).join(' | ');
    expect(together).toContain('D-pad left / right: Previous / next tool');
    expect(together).not.toMatch(/cursor/);
  });

  it('the first read is not a press (the button that showed the controller to the page)', () => {
    const mem = freshMemory();
    expect(readBuildPad(down(B.a, B.rt), AXES0, mem, 15).actions).toEqual([]);
    expect(readBuildPad(down(B.a, B.rt), AXES0, mem, 15).actions).toEqual([]);
    // Let go of RT: a drag ends (use-end), as any release of RT.
    expect(readBuildPad(down(B.a), AXES0, mem, 15).actions).toEqual(['use-end']);
  });

  it('RT pressed then let go: use, then use-end; held in between is "using"', () => {
    const mem = ready();
    const a = press(mem, B.rt);
    expect(a.actions).toEqual(['use']);
    expect(a.using).toBe(true);
    expect(press(mem, B.rt).using).toBe(true);
    const c = press(mem);
    expect(c.actions).toEqual(['use-end']);
    expect(c.using).toBe(false);
  });

  it('View alone is Undo, when it is let go', () => {
    const mem = ready();
    expect(press(mem, B.back).actions).toEqual([]);
    expect(press(mem).actions).toEqual(['undo']);
  });

  it('View + A is Redo, View + Y Build mode, View + X Play: not Undo, not their own jobs', () => {
    for (const [button, job] of [
      [B.a, 'redo'],
      [B.y, 'build'],
      [B.x, 'play'],
    ] as const) {
      const mem = ready();
      expect(press(mem, B.back).actions).toEqual([]);
      expect(press(mem, B.back, button).actions).toEqual([job]);
      expect(press(mem, B.back).actions).toEqual([]);
      expect(press(mem).actions, 'letting go of View after a combination is not Undo').toEqual([]);
    }
  });

  it('View and A pressed in the same frame is Redo', () => {
    const mem = ready();
    expect(press(mem, B.back, B.a).actions).toEqual(['redo']);
    expect(press(mem).actions).toEqual([]);
  });

  it('RB and LB fly up and down while held', () => {
    const mem = ready();
    expect(press(mem, B.rb).move.rise).toBe(1);
    expect(press(mem, B.lb).move.rise).toBe(-1);
    expect(press(mem, B.lb, B.rb).move.rise).toBe(0);
    expect(press(mem).move.rise).toBe(0);
  });

  it('L3 flies fast until the stick is let go', () => {
    const mem = ready();
    const push = (b: boolean[]) => readBuildPad(b, [0, -1, 0, 0], mem, 15);
    expect(push(NONE).move.fast).toBe(false);
    expect(push(down(B.l3)).move.fast).toBe(true);
    expect(push(NONE).move.fast).toBe(true);
    // Stick back to the middle: normal speed again.
    expect(readBuildPad(NONE, AXES0, mem, 15).move.fast).toBe(false);
  });

  it('sticks: dead zone, forward is up, the look curve', () => {
    const mem = ready();
    expect(readBuildPad(NONE, [0.1, -0.1, 0.1, 0.1], mem, 15).active).toBe(false);
    const r = readBuildPad(NONE, [0, -1, 0.5, 0], mem, 15);
    expect(r.move.forward).toBeCloseTo(1);
    expect(r.move.strafe).toBeCloseTo(0);
    expect(r.look.x).toBeGreaterThan(0);
    // Small tilts turn finely (less than in proportion).
    expect(r.look.x).toBeLessThan(0.5);
    expect(r.active).toBe(true);
  });
});

describe('the sticks fly the camera', () => {
  const cam: ViewCamera = { x: 10, y: 10, z: 20, yaw: 0, pitch: 0 };
  const opts = { look: 100, invertY: false };
  const still = { move: { forward: 0, strafe: 0, rise: 0, fast: false }, look: { x: 0, y: 0 } };

  it('forward goes the way the camera looks; sideways level; up straight up', () => {
    const f = padCamera(cam, { ...still, move: { ...still.move, forward: 1 } }, 1, opts);
    expect(f.x).toBeCloseTo(10 + FLY_SPEED);
    expect(f.y).toBeCloseTo(10);
    const s = padCamera(cam, { ...still, move: { ...still.move, strafe: 1 } }, 1, opts);
    expect(s.y).toBeCloseTo(10 + FLY_SPEED);
    const u = padCamera(cam, { ...still, move: { ...still.move, rise: 1 } }, 0.5, opts);
    expect(u.z).toBeGreaterThan(cam.z);
    expect(u.x).toBeCloseTo(10);
    const fast = padCamera(cam, { ...still, move: { ...still.move, forward: 1, fast: true } }, 1, opts);
    expect(fast.x - 10).toBeGreaterThan(f.x - 10);
  });

  it('the right stick turns and tilts the view (invert flips it), within the limits', () => {
    const r = padCamera(cam, { ...still, look: { x: 1, y: 0 } }, 0.1, opts);
    expect(r.yaw).toBeGreaterThan(0);
    const up = padCamera(cam, { ...still, look: { x: 0, y: -1 } }, 0.1, opts);
    expect(up.pitch).toBeGreaterThan(0);
    const inv = padCamera(cam, { ...still, look: { x: 0, y: -1 } }, 0.1, { look: 100, invertY: true });
    expect(inv.pitch).toBeLessThan(0);
    const far = padCamera(cam, { ...still, look: { x: 0, y: -1 } }, 100, opts);
    expect(far.pitch).toBeLessThanOrEqual(PITCH_LIMIT);
    const slow = padCamera(cam, { ...still, look: { x: 1, y: 0 } }, 0.1, { look: 50, invertY: false });
    expect(slow.yaw).toBeCloseTo(r.yaw / 2);
  });

  it('nothing pushed: no move', () => {
    expect(padMoves(still)).toBe(false);
    expect(padCamera(cam, still, 1, opts)).toEqual(cam);
  });
});

describe('menus by controller', () => {
  it('D-pad and stick move, A presses, B or Start closes', () => {
    const mem = { stick: null as string | null };
    expect(readMenuPad(new Set([B.down]), null, mem)).toBe('down');
    expect(readMenuPad(new Set([B.up]), null, mem)).toBe('up');
    expect(readMenuPad(new Set([B.a]), null, mem)).toBe('press');
    expect(readMenuPad(new Set([B.b]), null, mem)).toBe('close');
    expect(readMenuPad(new Set([B.start]), null, mem)).toBe('close');
    // The stick: once per push.
    expect(readMenuPad(new Set(), 'down', mem)).toBe('down');
    expect(readMenuPad(new Set(), 'down', mem)).toBe(null);
    expect(readMenuPad(new Set(), null, mem)).toBe(null);
    expect(readMenuPad(new Set(), 'down', mem)).toBe('down');
    expect(step(0, 5, -1)).toBe(4);
    expect(step(4, 5, 1)).toBe(0);
  });
});

describe('tools and items', () => {
  const brush: Brush = { wall: 'brick_red', floor: 'floor_tiles', ceiling: 'ceiling_panels', door: 'door_metal', step: 'trim_metal', size: 1, thing: 'barrel' };

  it('tools go round, Grab is not among them', () => {
    expect(PAD_TOOLS).not.toContain('hand');
    expect(nextTool('select', 1)).toBe('room');
    expect(nextTool('select', -1)).toBe(PAD_TOOLS[PAD_TOOLS.length - 1]);
    expect(nextTool('hand', 1)).toBe(PAD_TOOLS[0]);
  });

  it('objects go round the library list; no object that opens a window to write in', () => {
    expect(PAD_THINGS.length).toBeGreaterThan(20);
    for (const t of ['document', 'computer', 'terminal', 'sign', 'decoration', 'player_start']) expect(PAD_THINGS).not.toContain(t);
    const next = nextItem({ ...brush, thing: PAD_THINGS[0] }, 'thing', 1);
    expect(next).toEqual({ thing: PAD_THINGS[1] });
    expect(nextItem({ ...brush, thing: PAD_THINGS[0] }, 'thing', -1)).toEqual({ thing: PAD_THINGS[PAD_THINGS.length - 1] });
  });

  it('textures for the paint tools, rooms and doors; nothing for tools without one', () => {
    const walls = textureIds('wall');
    expect(walls.length).toBeGreaterThan(3);
    const w = nextItem({ ...brush, wall: walls[0] }, 'wall', 1);
    expect(w).toEqual({ wall: walls[1] });
    expect(nextItem({ ...brush, wall: walls[0] }, 'room', 1)).toEqual({ wall: walls[1] });
    expect(textureIds('ceiling')[0]).toBe('sky');
    const own = [{ id: 'tex_mine', name: 'My wall', kind: 'texture', category: 'wall' }] as never;
    expect(textureIds('wall', own).at(-1)).toBe('tex_mine');
    for (const t of ['select', 'erase', 'start', 'exit', 'pick', 'window'] as const) expect(nextItem(brush, t, 1)).toBeNull();
  });

  it('labels in words', () => {
    expect(toolLabel('wall')).toBe('Paint wall');
    expect(toolLabel('thing')).toBe('Place Object');
    expect(itemLabel(brush, 'thing')).toBe('Exploding barrel');
    expect(itemLabel(brush, 'erase')).toBeNull();
    const walls = textureIds('wall');
    expect(itemLabel({ ...brush, wall: walls[0] }, 'wall')).not.toBe(walls[0]);
  });

  it('the controller list names every button the mapping reads', () => {
    const text = PAD_BUILD_CONTROLS.map((c) => `${c.button}: ${c.does}`).join(' | ');
    for (const b of [
      'Left stick',
      'Right stick',
      'RT',
      'LT',
      'RB',
      'LB',
      'A [Cross]',
      'B [Circle]',
      'X [Square]',
      'Y [Triangle]',
      'D-pad',
      'R3',
      'L3',
      'View + A',
      'View + Y',
      'View + X',
      'Start',
    ])
      expect(text, b).toContain(b);
  });
});
