/**
 * The automap (Tab): the map seen from above, drawn over the game while it
 * keeps running. It shows the walls the player has seen (everything after
 * the computer map power-up), doors, lifts, floors that hurt, the exit and
 * teleporters, with the player as an arrow in the middle.
 */
import { useEffect, useRef } from 'react';
import type { Level } from '../project/types';
import { floorHazard } from '../project/powers';
import type { Game } from '../runtime/game';

const KEY_CSS = { red: '#e0473c', blue: '#3f7fe8', yellow: '#e8c43c' } as const;
const HAZARD_CSS = { slime: 'rgba(90, 170, 60, 0.45)', acid: 'rgba(170, 230, 40, 0.45)', lava: 'rgba(240, 100, 20, 0.55)' } as const;

export function Automap({ game, level, onClose }: { game: React.RefObject<Game | null>; level: Level; onClose: () => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      const g = game.current;
      if (!c || !g) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.max(1, Math.round(c.clientWidth * dpr));
      const h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, w, h);
      const v = g.automap();
      const floor = level.floors[v.floor];
      if (!floor) return;
      // About 36 cells across the shorter side, centred on the player.
      const k = Math.max(8 * dpr, Math.min(28 * dpr, Math.min(w, h) / 36));
      const ox = w / 2 - v.x * k;
      const oy = h / 2 - v.y * k;
      const sx = (x: number) => ox + x * k;
      const sy = (y: number) => oy + y * k;
      const x0 = Math.max(0, Math.floor(-ox / k));
      const y0 = Math.max(0, Math.floor(-oy / k));
      const x1 = Math.min(floor.width - 1, Math.ceil((w - ox) / k));
      const y1 = Math.min(floor.height - 1, Math.ceil((h - oy) / k));
      const W = floor.width;
      const known = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < floor.height && (v.revealed || v.seen[y * W + x] === 1);
      const cellAt = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < floor.height ? floor.cells[y * W + x] : null);
      const lift = new Set(v.lifts.map((l) => l.y * W + l.x));
      // Floors.
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const cell = cellAt(x, y);
          if (!cell || cell.kind !== 'floor' || !known(x, y)) continue;
          const hz = floorHazard(cell);
          ctx.fillStyle = hz ? HAZARD_CSS[hz] : 'rgba(255, 236, 200, 0.06)';
          ctx.fillRect(sx(x), sy(y), k + 0.5, k + 0.5);
          if (lift.has(y * W + x)) {
            ctx.strokeStyle = 'rgba(90, 210, 230, 0.8)';
            ctx.lineWidth = Math.max(1, dpr);
            ctx.strokeRect(sx(x) + k * 0.2, sy(y) + k * 0.2, k * 0.6, k * 0.6);
          }
        }
      // Edges: walls (bright), steps between floor heights (dim).
      ctx.lineCap = 'round';
      const edge = (ax: number, ay: number, bx: number, by: number, color: string, width: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.beginPath();
        ctx.moveTo(sx(ax), sy(ay));
        ctx.lineTo(sx(bx), sy(by));
        ctx.stroke();
      };
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const cell = cellAt(x, y);
          if (!cell || cell.kind !== 'floor' || !known(x, y)) continue;
          const fresh = v.seen[y * W + x] === 1;
          const wall = fresh ? 'rgba(230, 95, 70, 0.95)' : 'rgba(150, 150, 160, 0.8)';
          const step = fresh ? 'rgba(210, 170, 90, 0.75)' : 'rgba(130, 130, 140, 0.55)';
          for (const [dx, dy] of [
            [1, 0],
            [0, 1],
            [-1, 0],
            [0, -1],
          ] as const) {
            const n = cellAt(x + dx, y + dy);
            const [ax, ay, bx, by] =
              dx === 1 ? [x + 1, y, x + 1, y + 1] : dx === -1 ? [x, y, x, y + 1] : dy === 1 ? [x, y + 1, x + 1, y + 1] : [x, y, x + 1, y];
            if (!n || n.kind !== 'floor') edge(ax, ay, bx, by, wall, 2 * dpr);
            else if ((dx === 1 || dy === 1) && (n.floorHeight !== cell.floorHeight || n.ceilingHeight !== cell.ceilingHeight) && !n.window && !cell.window)
              edge(ax, ay, bx, by, step, dpr);
          }
        }
      // Doors: a bar across the cell, in the key's colour.
      for (const d of v.doors) {
        if (!known(d.x, d.y)) continue;
        const along = d.axis === 'x';
        const color = d.key ? KEY_CSS[d.key] : d.open > 0.5 ? 'rgba(230, 210, 120, 0.4)' : 'rgba(230, 210, 120, 0.95)';
        if (along) edge(d.x + 0.5, d.y + 0.1, d.x + 0.5, d.y + 0.9, color, 3 * dpr);
        else edge(d.x + 0.1, d.y + 0.5, d.x + 0.9, d.y + 0.5, color, 3 * dpr);
      }
      const dot = (x: number, y: number, r: number, color: string) => {
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(sx(x), sy(y), r, 0, Math.PI * 2);
        ctx.fill();
      };
      for (const t of v.teleporters) if (known(Math.floor(t.x), Math.floor(t.y))) dot(t.x, t.y, k * 0.32, 'rgba(170, 110, 255, 0.9)');
      for (const x of v.exits)
        if (known(Math.floor(x.x), Math.floor(x.y))) {
          ctx.fillStyle = 'rgba(90, 230, 120, 0.9)';
          ctx.fillRect(sx(x.x) - k * 0.32, sy(x.y) - k * 0.32, k * 0.64, k * 0.64);
        }
      // Help for a player who is stuck: the way to the next goal (drawn where it has not been seen too), and the goal.
      const hint = g.stuckHint();
      let shown = 0;
      if (hint) {
        ctx.strokeStyle = 'rgba(120, 230, 255, 0.95)';
        ctx.lineWidth = Math.max(2, 3 * dpr);
        ctx.setLineDash([k * 0.35, k * 0.25]);
        ctx.beginPath();
        let on = false;
        for (const cell of hint.route) {
          if (cell.floor !== v.floor) {
            on = false;
            continue;
          }
          shown++;
          if (on) ctx.lineTo(sx(cell.x + 0.5), sy(cell.y + 0.5));
          else ctx.moveTo(sx(cell.x + 0.5), sy(cell.y + 0.5));
          on = true;
        }
        ctx.stroke();
        ctx.setLineDash([]);
        if (hint.goal.floor === v.floor) {
          ctx.strokeStyle = 'rgba(120, 230, 255, 0.95)';
          ctx.lineWidth = Math.max(2, 2.5 * dpr);
          ctx.beginPath();
          ctx.arc(sx(hint.goal.x), sy(hint.goal.y), k * 0.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // For tests: how many cells of the way show on this floor.
      if (c.dataset.route !== String(shown)) c.dataset.route = String(shown);
      // The player: an arrow pointing the way they look.
      const px = sx(v.x);
      const py = sy(v.y);
      const a = v.yaw;
      const r = k * 0.55;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = dpr;
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
      ctx.lineTo(px + Math.cos(a + 2.5) * r * 0.8, py + Math.sin(a + 2.5) * r * 0.8);
      ctx.lineTo(px + Math.cos(a + Math.PI) * r * 0.3, py + Math.sin(a + Math.PI) * r * 0.3);
      ctx.lineTo(px + Math.cos(a - 2.5) * r * 0.8, py + Math.sin(a - 2.5) * r * 0.8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [game, level]);
  const floor = game.current ? level.floors[game.current.automap().floor] : null;
  const hint = game.current?.stuckHint() ?? null;
  return (
    <div className="automap" data-testid="automap" onClick={onClose}>
      <canvas ref={ref} className="automap-canvas" data-testid="automap-canvas" />
      <div className="automap-title">
        Map{floor && level.floors.length > 1 ? ` · ${floor.name}` : ''}
        {hint && (
          <span className="automap-way" data-testid="automap-way">
            {' '}
            · The way to {hint.goal.label}
            {hint.goal.floor !== game.current?.automap().floor && level.floors[hint.goal.floor] ? ` (${level.floors[hint.goal.floor].name})` : ''}
          </span>
        )}{' '}
        <span className="automap-key">Tab to close</span>
      </div>
    </div>
  );
}
