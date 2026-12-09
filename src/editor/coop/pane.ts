/**
 * One player's part of the screen when building together: the 3D view's own picture (Preview) from that player's
 * camera, with a crosshair in their colour, what it is on, and where the other players are. Built again a moment
 * after each change, as the 3D view is (camera.ts rebuildWait and waitEnds); the panes take turns, so four of them
 * never all build in one go.
 */
import { UNIT } from '../../runtime/mesh';
import { standHeight } from '../../project/space';
import { store } from '../store';
import { rebuildNeed, rebuildWait, sameCells, waitEnds, type BuiltFrom, type ViewCamera } from '../view3d/camera';
import { drawn, type Target } from '../view3d/build';
import { project, type Vec3 } from '../view3d/pick';
import { Preview, type Ghost } from '../view3d/preview';
import { textureCache } from '../map/textureCache';
import type { BuildView } from './jobs';
import { drawCrosshair } from './padView';

/** Another player, as a pane shows them: where their camera is, in their colour. */
export interface Marker {
  label: string;
  color: string;
  x: number;
  y: number;
  z: number;
}

/** What a pane draws over its picture. */
export interface PaneDraw {
  cam: ViewCamera;
  target: Target | null;
  /** What this player is putting down (a ghost where the crosshair is), and the object they carry (not drawn where it was). */
  hand: { type: string; props: Record<string, string | number | boolean> } | null;
  color: string;
  /** This player's drag (a room, painting) is under way: what it would make. */
  drawing: boolean;
  placing: boolean;
  tool: string;
  snap: boolean;
  selection: { cells: number[]; things: string[]; floorId: string | null };
  others: Marker[];
}

let turn = 0;

export class PaneView implements BuildView {
  readonly preview: Preview;
  private built: BuiltFrom | null = null;
  private pictures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private firstChange = 0;
  private lastChange = 0;
  private ghostKey = '';
  private offs: (() => void)[] = [];
  private disposed = false;
  /** Something it shows changed: draw again at the next frame. */
  dirty = true;
  /** Its place in the turns (a little later each, so the panes build one after another). */
  private readonly order = turn++ % 4;

  constructor(
    readonly canvas: HTMLCanvasElement,
    readonly overlay: HTMLCanvasElement,
    private readonly cam: () => ViewCamera | null,
  ) {
    this.preview = new Preview(canvas);
    this.preview.edges = true;
    this.preview.onPictures = () => {
      this.pictures++;
      this.check();
    };
    this.offs.push(
      store.subscribe(() => this.check()),
      textureCache().onChange(() => {
        this.pictures++;
        this.check();
      }),
    );
    this.check();
  }

  camera(): ViewCamera | null {
    return this.cam();
  }
  space() {
    return this.preview.spaceNow;
  }
  pillars() {
    return this.preview.pillars();
  }
  size(): { w: number; h: number } {
    return { w: this.canvas.clientWidth || 1, h: this.canvas.clientHeight || 1 };
  }
  /** Up to date with the map now (a press meets what is there). */
  refresh(): void {
    if (this.disposed || store.level === this.built?.level) return;
    if (this.timer) clearTimeout(this.timer);
    this.build();
  }

  /** The canvas fits its box (device pixels, at most twice the CSS size). */
  fit(): void {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.overlay.width = w;
      this.overlay.height = h;
      this.dirty = true;
    }
  }

  /** The object this player carries is not drawn where it was; the ghost's pictures are loaded with the map's. */
  syncHand(hidden: string | null, hand: { type: string; props: Record<string, string | number | boolean> } | null): void {
    const key = hand ? `${hand.type}|${JSON.stringify(hand.props)}` : '';
    if (hidden === this.preview.hidden && key === this.ghostKey) return;
    this.preview.hidden = hidden;
    this.preview.ghostKind = hand ? ({ type: hand.type, props: hand.props } as Preview['ghostKind']) : null;
    this.ghostKey = key;
    if (this.built) this.build();
  }

  private build(): void {
    this.timer = null;
    if (this.disposed) return;
    const s = store.getState();
    const level = store.level;
    this.built = { level, assets: s.project?.assets ?? null, pictures: this.pictures };
    if (!level || !s.project) return;
    this.preview.build(level, s.project.assets);
    this.dirty = true;
  }

  private check(): void {
    if (this.disposed) return;
    const next: BuiltFrom = { level: store.level, assets: store.getState().project?.assets ?? null, pictures: this.pictures };
    const need = rebuildNeed(this.built, next);
    if (need === 'none') {
      this.dirty = true;
      return;
    }
    if (need === 'now') {
      if (this.timer) clearTimeout(this.timer);
      return this.build();
    }
    const now = performance.now();
    if (!this.timer) this.firstChange = now;
    this.lastChange = now;
    if (this.timer) clearTimeout(this.timer);
    // Only objects moved: quick (but one pane after another). The walls changed: as the 3D view waits, longer on a big map.
    const thingsOnly = sameCells(this.built?.level ?? null, next.level);
    const wait = (thingsOnly ? 30 : rebuildWait(this.preview.solidMs)) + this.order * 40;
    this.timer = setTimeout(() => this.build(), Math.max(0, waitEnds(this.firstChange, this.lastChange, wait) - now));
  }

  /** Draw the picture and what goes over it. */
  draw(d: PaneDraw): void {
    if (this.disposed) return;
    this.dirty = false;
    const t = d.target;
    let ghost: Ghost | null = null;
    if (t && d.hand && t.kind !== 'object' && t.kind !== 'none')
      ghost = this.preview.ghost({ type: d.hand.type as never, props: d.hand.props, x: t.x, y: t.y, angle: t.angle }, Math.max(0, t.floor), t.z);
    this.preview.render(d.cam, ghost);
    this.drawOverlay(d, ghost);
  }

  private drawOverlay(d: PaneDraw, ghost: Ghost | null): void {
    const g = this.overlay.getContext('2d');
    if (!g) return;
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    const dpr = this.overlay.width / w;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.overlay.width, this.overlay.height);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = d.cam;
    const pt = (p: Vec3) => project(c, p, w, h);
    const shape = (pts: Vec3[], stroke: string, fill: string | null, width = 2.5) => {
      const ps = pts.map(pt);
      if (ps.some((q) => !q)) return;
      g.beginPath();
      ps.forEach((q, k) => (k ? g.lineTo(q!.x, q!.y) : g.moveTo(q!.x, q!.y)));
      g.closePath();
      if (fill) {
        g.fillStyle = fill;
        g.fill();
      }
      g.lineWidth = width;
      g.strokeStyle = stroke;
      g.stroke();
    };
    const box = (x: number, y: number, r: number, y0: number, y1: number) => {
      const rx = -Math.sin(c.yaw) * r;
      const rz = Math.cos(c.yaw) * r;
      const ps = [pt([x - rx, y0, y - rz]), pt([x + rx, y0, y + rz]), pt([x - rx, y1, y - rz]), pt([x + rx, y1, y + rz])];
      if (ps.some((p) => !p)) return null;
      const xs = ps.map((p) => p!.x);
      const ys = ps.map((p) => p!.y);
      return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    };
    const cellAt = (cx: number, cy: number, z: number): Vec3[] => [
      [cx, z, cy],
      [cx + 1, z, cy],
      [cx + 1, z, cy + 1],
      [cx, z, cy + 1],
    ];
    const level = store.level;
    const space = this.preview.spaceNow;
    // What this player selected (Select tool): cyan.
    const SELECTED = 'rgba(76, 201, 255, 0.95)';
    const fi = level && d.selection.floorId ? level.floors.findIndex((f) => f.id === d.selection.floorId) : -1;
    const floor = fi >= 0 ? level!.floors[fi] : null;
    if (floor && space && d.selection.cells.length <= 4000)
      for (const i of d.selection.cells) {
        if (i >= floor.cells.length) continue;
        const cx = i % floor.width;
        const cy = Math.floor(i / floor.width);
        shape(cellAt(cx, cy, standHeight(space, fi, cx + 0.5, cy + 0.5) * UNIT + 0.025), SELECTED, 'rgba(76, 201, 255, 0.16)', 1.5);
      }
    if (d.selection.things.length)
      for (const q of this.preview.pillars()) {
        if (!d.selection.things.includes(q.id)) continue;
        const r = box(q.pillar.x, q.pillar.y, q.pillar.r * 1.3, q.pillar.y0, q.pillar.y1);
        if (!r) continue;
        g.strokeStyle = SELECTED;
        g.lineWidth = 3;
        g.strokeRect(r.x - 5, r.y - 5, r.w + 10, r.h + 10);
      }
    const good = '#46d98a';
    const bad = '#ff4d4d';
    // A drag under way (this player's): what it would make.
    if (d.drawing) {
      const gz = drawn.z * UNIT + 0.03;
      const no = drawn.ghost?.tone === 'invalid';
      const ink = no ? bad : good;
      const wash = no ? 'rgba(255, 70, 70, 0.22)' : 'rgba(70, 217, 138, 0.2)';
      for (const q of drawn.ghost?.steps ?? []) shape(cellAt(q.x, q.y, q.top * UNIT + 0.03), ink, wash, 1.5);
      if (!drawn.ghost?.steps?.length) for (const q of drawn.ghost?.cells ?? []) shape(cellAt(q.x, q.y, gz), ink, wash, 1);
      const r = drawn.ghost?.outline;
      if (r)
        shape(
          [
            [r.x, gz, r.y],
            [r.x + r.w, gz, r.y],
            [r.x + r.w, gz, r.y + r.h],
            [r.x, gz, r.y + r.h],
          ],
          ink,
          null,
        );
      const label = drawn.ghost?.label;
      if (label) this.caption(g, label, w / 2 + 16, h / 2 + 36, no ? '#ff8a8a' : '#e8f5ee');
    }
    const t = d.target;
    if (t && t.kind === 'object') {
      const p = this.preview.pillars().find((q) => q.id === t.id)?.pillar;
      const r = p && box(p.x, p.y, p.r * 1.3, p.y0, p.y1);
      if (r) {
        g.strokeStyle = '#ffcc33';
        g.lineWidth = 2;
        g.setLineDash([5, 4]);
        g.strokeRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6);
        g.setLineDash([]);
      }
    } else if (t && t.kind !== 'none') {
      const look = !d.placing && d.tool === 'pick';
      const hover = !d.placing && d.tool === 'select';
      const tone = !t.ok ? bad : hover ? 'rgba(255, 255, 255, 0.9)' : look ? '#4cc9ff' : good;
      const tint = !t.ok ? 'rgba(255, 70, 70, 0.22)' : hover ? null : look ? 'rgba(76, 201, 255, 0.2)' : 'rgba(70, 217, 138, 0.2)';
      if (hover) g.setLineDash([6, 4]);
      const f = t.face;
      if (f && f.toward !== null) {
        const y0 = f.bottom * UNIT;
        const y1 = f.top * UNIT;
        const { x: wx, y: wy } = f.cell;
        const ns = f.toward === 90 || f.toward === 270;
        const at = f.toward === 0 ? wx : f.toward === 180 ? wx + 1 : f.toward === 90 ? wy : wy + 1;
        const a: [number, number] = ns ? [wx, at] : [at, wy];
        const b: [number, number] = ns ? [wx + 1, at] : [at, wy + 1];
        shape(
          [
            [a[0], y0, a[1]],
            [b[0], y0, b[1]],
            [b[0], y1, b[1]],
            [a[0], y1, a[1]],
          ],
          tone,
          tint,
        );
      }
      const hz = t.z * UNIT + (t.kind === 'ceiling' ? -0.02 : 0.02);
      if ((t.kind === 'floor' || t.kind === 'ceiling') && t.cell) shape(cellAt(t.cell.x, t.cell.y, hz), tone, tint);
      g.setLineDash([]);
      if (!t.ok && !t.edge && ghost?.stands[0]) {
        const s = ghost.stands[0];
        const r = box(s.x, s.y, s.size / 2, s.y0, s.y0 + s.size);
        if (r) {
          g.fillStyle = 'rgba(255, 60, 60, 0.38)';
          g.fillRect(r.x, r.y, r.w, r.h);
        }
      }
    }
    // The Eraser (and LT): what goes.
    if (t?.does) this.caption(g, t.does, w / 2 + 16, h / 2 + 14, t.ok ? '#ffd27a' : '#ff8a8a');
    // The other players: a dot in their colour where their camera is, with their name.
    g.font = '700 12px system-ui, sans-serif';
    for (const m of d.others) {
      const p = pt([m.x, m.z * UNIT, m.y]);
      if (!p || p.x < -20 || p.y < -20 || p.x > w + 20 || p.y > h + 20) continue;
      const r = Math.max(4, Math.min(12, 40 / Math.max(1, p.depth)));
      g.beginPath();
      g.arc(p.x, p.y, r, 0, Math.PI * 2);
      g.fillStyle = m.color;
      g.fill();
      g.lineWidth = 2;
      g.strokeStyle = '#0b0d10';
      g.stroke();
      g.fillStyle = '#0b0d10';
      g.fillRect(p.x + r + 2, p.y - 9, g.measureText(m.label).width + 8, 18);
      g.fillStyle = m.color;
      g.fillText(m.label, p.x + r + 6, p.y + 4);
    }
    drawCrosshair(this.overlay, w, h, d.color);
  }

  private caption(g: CanvasRenderingContext2D, text: string, x: number, y: number, ink: string): void {
    g.font = '600 13px system-ui, sans-serif';
    const tw = g.measureText(text).width;
    const w = this.canvas.clientWidth || 1;
    const lx = Math.max(4, Math.min(x, w - tw - 16));
    g.fillStyle = 'rgba(11, 13, 16, 0.85)';
    g.fillRect(lx, y - 16, tw + 12, 22);
    g.fillStyle = ink;
    g.fillText(text, lx + 6, y);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.timer) clearTimeout(this.timer);
    this.offs.forEach((f) => f());
    this.preview.dispose();
  }
}
