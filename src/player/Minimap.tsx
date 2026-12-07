/**
 * The minimap (Game settings → HUD → Minimap): a small round map in the top
 * right corner, turning with the player (the way they look is always up). It
 * shows what the automap shows (only the walls the player has seen), doors in
 * their key's colour, the exit, and a diamond towards the next objective.
 */
import { useEffect, useRef } from 'react';
import type { Level } from '../project/types';
import type { Game } from '../runtime/game';
import type { HudProbe } from './hudProbe';

const KEY_CSS = { red: '#e0473c', blue: '#3f7fe8', yellow: '#e8c43c' } as const;
/** Cells from the middle to the edge. */
const RADIUS = 9;

export function Minimap({ game, level, probe }: { game: React.RefObject<Game | null>; level: Level; probe: HudProbe | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      const g = game.current;
      if (!c || !g) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const size = Math.max(1, Math.round(c.clientWidth * dpr));
      if (c.width !== size || c.height !== size) {
        c.width = size;
        c.height = size;
      }
      const ctx = c.getContext('2d');
      if (!ctx) return;
      const v = g.automap();
      const floor = level.floors[v.floor];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, size, size);
      if (!floor) return;
      const k = size / 2 / RADIUS;
      // The player in the middle, looking up: turn the map the other way.
      ctx.save();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2 - dpr, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = 'rgba(8, 9, 11, 0.62)';
      ctx.fillRect(0, 0, size, size);
      ctx.translate(size / 2, size / 2);
      ctx.rotate(-v.yaw - Math.PI / 2);
      ctx.scale(k, k);
      ctx.translate(-v.x, -v.y);
      const W = floor.width;
      const x0 = Math.max(0, Math.floor(v.x - RADIUS - 1));
      const x1 = Math.min(W - 1, Math.ceil(v.x + RADIUS + 1));
      const y0 = Math.max(0, Math.floor(v.y - RADIUS - 1));
      const y1 = Math.min(floor.height - 1, Math.ceil(v.y + RADIUS + 1));
      const known = (x: number, y: number) => v.revealed || v.seen[y * W + x] === 1;
      const cellAt = (x: number, y: number) => (x >= 0 && y >= 0 && x < W && y < floor.height ? floor.cells[y * W + x] : null);
      ctx.fillStyle = 'rgba(255, 236, 200, 0.09)';
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (cellAt(x, y)?.kind === 'floor' && known(x, y)) ctx.fillRect(x, y, 1.02, 1.02);
      ctx.lineCap = 'round';
      ctx.lineWidth = 2.2 / k;
      ctx.strokeStyle = 'rgba(235, 225, 205, 0.9)';
      ctx.beginPath();
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          if (cellAt(x, y)?.kind !== 'floor' || !known(x, y)) continue;
          if (cellAt(x + 1, y)?.kind !== 'floor') (ctx.moveTo(x + 1, y), ctx.lineTo(x + 1, y + 1));
          if (cellAt(x - 1, y)?.kind !== 'floor') (ctx.moveTo(x, y), ctx.lineTo(x, y + 1));
          if (cellAt(x, y + 1)?.kind !== 'floor') (ctx.moveTo(x, y + 1), ctx.lineTo(x + 1, y + 1));
          if (cellAt(x, y - 1)?.kind !== 'floor') (ctx.moveTo(x, y), ctx.lineTo(x + 1, y));
        }
      ctx.stroke();
      ctx.lineWidth = 3.2 / k;
      for (const d of v.doors) {
        if (!known(d.x, d.y) || d.open > 0.5) continue;
        ctx.strokeStyle = d.key ? KEY_CSS[d.key] : 'rgba(230, 210, 120, 0.95)';
        ctx.beginPath();
        if (d.axis === 'x') (ctx.moveTo(d.x + 0.5, d.y + 0.1), ctx.lineTo(d.x + 0.5, d.y + 0.9));
        else (ctx.moveTo(d.x + 0.1, d.y + 0.5), ctx.lineTo(d.x + 0.9, d.y + 0.5));
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(90, 230, 120, 0.9)';
      for (const e of v.exits) if (known(Math.floor(e.x), Math.floor(e.y))) ctx.fillRect(e.x - 0.32, e.y - 0.32, 0.64, 0.64);
      ctx.restore();
      // The next objective: a diamond (at the rim when it is further away).
      const marks = probe?.view.markers ?? [];
      for (const m of marks) {
        const a = ((m.rel - 90) * Math.PI) / 180;
        const d = Math.min(m.dist, RADIUS - 0.7) * k;
        const mx = size / 2 + Math.cos(a) * d;
        const my = size / 2 + Math.sin(a) * d;
        const r = 5 * dpr;
        ctx.fillStyle = '#ffd35c';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = dpr;
        ctx.beginPath();
        ctx.moveTo(mx, my - r);
        ctx.lineTo(mx + r, my);
        ctx.lineTo(mx, my + r);
        ctx.lineTo(mx - r, my);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      // North, on the rim.
      const n = -v.yaw - Math.PI;
      const nr = size / 2 - 9 * dpr;
      ctx.font = `700 ${11 * dpr}px "Big Shoulders Display", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = '#f2a33a';
      ctx.fillText('N', size / 2 + Math.cos(n) * nr, size / 2 + Math.sin(n) * nr);
      // The player: an arrow pointing up.
      const px = size / 2;
      const py = size / 2;
      const r = 7 * dpr;
      ctx.fillStyle = '#fff';
      ctx.strokeStyle = '#000';
      ctx.lineWidth = dpr;
      ctx.beginPath();
      ctx.moveTo(px, py - r);
      ctx.lineTo(px + r * 0.7, py + r * 0.7);
      ctx.lineTo(px, py + r * 0.3);
      ctx.lineTo(px - r * 0.7, py + r * 0.7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [game, level, probe]);
  return (
    <div className="play-minimap" data-testid="play-minimap" aria-hidden>
      <canvas ref={ref} />
    </div>
  );
}
