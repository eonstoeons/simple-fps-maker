/** The 3D camera drawn on the 2D map (Map + 3D): a dot where it stands and a wedge the way it looks. */
import type { View } from '../types';
import type { ViewCamera } from './camera';

export function drawCameraMark(ctx: CanvasRenderingContext2D, view: View, cam: ViewCamera, onThisFloor: boolean): void {
  const cx = view.x + cam.x * view.zoom;
  const cy = view.y + cam.y * view.zoom;
  const reach = Math.max(18, view.zoom * 2.2);
  const half = 0.6;
  ctx.save();
  ctx.globalAlpha = onThisFloor ? 1 : 0.5;
  ctx.fillStyle = 'rgba(90, 200, 255, 0.22)';
  ctx.strokeStyle = 'rgba(90, 200, 255, 0.9)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.arc(cx, cy, reach, cam.yaw - half, cam.yaw + half);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#5ac8ff';
  ctx.strokeStyle = '#0b0d10';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(4, view.zoom * 0.22), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}
