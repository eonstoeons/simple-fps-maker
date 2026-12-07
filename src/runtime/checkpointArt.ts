/**
 * Checkpoints' look in the game, drawn in code: a ring on the floor with an arrow the way the player
 * faces on coming back there, and a beacon on a post with the checkpoint's number. Each comes unlit
 * (not reached yet) and lit (reached).
 */
import type { GameImage } from './textures';

const SIZE = 64;
const TEAL = '#35d6c1';

function canvas(): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  return [c, c.getContext('2d')!];
}

/** The floor ring: its arrow points up the picture (the game turns it the way the checkpoint faces). */
function pad(lit: boolean): HTMLCanvasElement {
  const [c, g] = canvas();
  g.lineWidth = 5;
  g.strokeStyle = lit ? TEAL : '#3a5255';
  g.fillStyle = lit ? 'rgba(53,214,193,0.35)' : 'rgba(20,32,34,0.55)';
  g.beginPath();
  g.arc(32, 32, 27, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = lit ? '#c8fff6' : '#4d6669';
  g.beginPath();
  g.arc(32, 32, 20, 0, Math.PI * 2);
  g.stroke();
  // The arrow.
  g.fillStyle = lit ? '#eafffb' : '#5d7a7d';
  g.beginPath();
  g.moveTo(32, 14);
  g.lineTo(44, 30);
  g.lineTo(36, 30);
  g.lineTo(36, 46);
  g.lineTo(28, 46);
  g.lineTo(28, 30);
  g.lineTo(20, 30);
  g.closePath();
  g.fill();
  return c;
}

/** The beacon: a post with a plate showing the number, standing on the bottom edge. */
function beacon(n: number, lit: boolean): HTMLCanvasElement {
  const [c, g] = canvas();
  g.fillStyle = '#1d2224';
  g.fillRect(23, 59, 18, 5);
  g.fillStyle = '#56616a';
  g.fillRect(30, 26, 4, 34);
  g.fillStyle = '#7d8b94';
  g.fillRect(30, 26, 1, 34);
  // The plate.
  g.fillStyle = lit ? '#c8fff6' : '#566a6e';
  g.fillRect(13, 3, 38, 26);
  g.fillStyle = lit ? TEAL : '#24363a';
  g.fillRect(15, 5, 34, 22);
  const label = String(n);
  g.fillStyle = lit ? '#04201c' : '#9fb4b7';
  g.font = `bold ${label.length > 2 ? 12 : label.length > 1 ? 16 : 19}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, 32, 17);
  // A small lamp on top: on once reached.
  g.fillStyle = lit ? '#eafffb' : '#33403f';
  g.fillRect(28, 0, 8, 3);
  return c;
}

export const padTexture = (lit: boolean) => `cp/pad/${lit ? 1 : 0}`;
export const beaconTexture = (n: number, lit: boolean) => `cp/post/${n}/${lit ? 1 : 0}`;

/** The pictures for checkpoints numbered `numbers` (none: no pictures). */
export function checkpointImages(numbers: Iterable<number>): GameImage[] {
  const list = [...new Set(numbers)];
  if (!list.length || typeof document === 'undefined') return [];
  const out: GameImage[] = [
    { id: padTexture(false), source: pad(false) },
    { id: padTexture(true), source: pad(true) },
  ];
  for (const n of list) out.push({ id: beaconTexture(n, false), source: beacon(n, false) }, { id: beaconTexture(n, true), source: beacon(n, true) });
  return out;
}
