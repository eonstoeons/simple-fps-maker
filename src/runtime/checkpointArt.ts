/**
 * Checkpoints' look in the game, drawn in code (original art, no picture files): a mark on the floor with an arrow the
 * way the player faces on coming back there, and an object standing by it that carries the checkpoint's number. Each
 * comes unlit (not reached yet: a dim glow, so it can be found in the dark) and lit (reached). QA2-9: the look follows
 * the map's theme (checkpointStyle.ts): a sandbag post with a field lamp, a banner stone, a beacon pylon, a lantern
 * post, a cairn with a torch, or the plain numbered post. The editor's marker is not drawn here and never changes.
 */
import type { CheckpointStyle } from './checkpointStyle';
import type { GameImage } from './textures';

const SIZE = 64;
const TEAL = '#35d6c1';

type G = CanvasRenderingContext2D;

function canvas(): [HTMLCanvasElement, G] {
  const c = document.createElement('canvas');
  c.width = SIZE;
  c.height = SIZE;
  return [c, c.getContext('2d')!];
}

/** A soft round glow (a lamp's light on the air around it). */
function halo(g: G, x: number, y: number, r: number, color: string, alpha: number): void {
  const grad = g.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = alpha;
  g.fillStyle = grad;
  g.fillRect(x - r, y - r, r * 2, r * 2);
  g.globalAlpha = 1;
}

/** The checkpoint's number, centred on (x, y), with a dark edge so it reads on any background. */
function number(g: G, n: number, x: number, y: number, big: number, color: string): void {
  const label = String(n);
  g.font = `bold ${label.length > 2 ? big - 7 : label.length > 1 ? big - 3 : big}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(0,0,0,0.7)';
  g.strokeText(label, x, y);
  g.fillStyle = color;
  g.fillText(label, x, y);
}

/** An arrow up the picture (the game turns the floor mark the way the checkpoint faces). */
function arrow(g: G, color: string, from = 14, to = 46): void {
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(32, from);
  g.lineTo(44, from + 16);
  g.lineTo(36, from + 16);
  g.lineTo(36, to);
  g.lineTo(28, to);
  g.lineTo(28, from + 16);
  g.lineTo(20, from + 16);
  g.closePath();
  g.fill();
}

const circle = (g: G, x: number, y: number, r: number) => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
};

// ------------------------------------------------------------------ floor marks

function padDefault(g: G, lit: boolean): void {
  g.lineWidth = 5;
  g.strokeStyle = lit ? TEAL : '#2f7d74';
  g.fillStyle = lit ? 'rgba(53,214,193,0.35)' : 'rgba(30,70,66,0.5)';
  circle(g, 32, 32, 27);
  g.fill();
  g.stroke();
  g.lineWidth = 2;
  g.strokeStyle = lit ? '#c8fff6' : '#4f8f88';
  circle(g, 32, 32, 20);
  g.stroke();
  arrow(g, lit ? '#eafffb' : '#7fb5ae');
}

/** Military: a stencilled square with hazard corners. */
function padMilitary(g: G, lit: boolean): void {
  g.fillStyle = lit ? 'rgba(120,110,60,0.55)' : 'rgba(60,62,40,0.55)';
  g.fillRect(6, 6, 52, 52);
  g.lineWidth = 3;
  g.strokeStyle = lit ? '#f2d04a' : '#9c8a3c';
  g.strokeRect(7, 7, 50, 50);
  g.fillStyle = lit ? '#f2d04a' : '#8f7f38';
  for (const [x, y] of [
    [7, 7],
    [45, 7],
    [7, 45],
    [45, 45],
  ]) {
    g.fillRect(x, y, 12, 4);
    g.fillRect(x + (x > 30 ? 8 : 0), y, 4, 12);
  }
  arrow(g, lit ? '#fff2b0' : '#c2b37a');
}

/** Fantasy: a circle of carved runes on the stones. */
function padFantasy(g: G, lit: boolean): void {
  g.fillStyle = lit ? 'rgba(110,90,40,0.45)' : 'rgba(50,56,72,0.5)';
  circle(g, 32, 32, 28);
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = lit ? '#ffd772' : '#6f8fc4';
  circle(g, 32, 32, 26);
  g.stroke();
  g.lineWidth = 2;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const x = 32 + Math.cos(a) * 21;
    const y = 32 + Math.sin(a) * 21;
    g.beginPath();
    g.moveTo(x - 2, y - 3);
    g.lineTo(x + 2, y);
    g.lineTo(x - 2, y + 3);
    g.stroke();
  }
  arrow(g, lit ? '#fff0c0' : '#9fb7e0', 17, 44);
}

/** Sci-fi: a glowing hexagonal pad. */
function padScifi(g: G, lit: boolean): void {
  const hex = (r: number) => {
    g.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      if (i) g.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
      else g.moveTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
    }
    g.closePath();
  };
  g.fillStyle = lit ? 'rgba(40,140,170,0.45)' : 'rgba(20,50,64,0.6)';
  hex(29);
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = lit ? '#7ff6ff' : '#2f8fa0';
  hex(29);
  g.stroke();
  g.lineWidth = 1.5;
  g.strokeStyle = lit ? '#c8fbff' : '#3f7f8c';
  hex(21);
  g.stroke();
  arrow(g, lit ? '#e8fdff' : '#6fc2cf');
}

/** Horror: a chalk circle with candles. */
function padHorror(g: G, lit: boolean): void {
  g.fillStyle = 'rgba(20,14,12,0.45)';
  circle(g, 32, 32, 28);
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = lit ? '#e8dcc0' : '#9a9080';
  circle(g, 32, 32, 26);
  g.stroke();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
    const x = 32 + Math.cos(a) * 26;
    const y = 32 + Math.sin(a) * 26;
    halo(g, x, y, lit ? 7 : 6, lit ? '#ffc65a' : '#e09040', lit ? 0.9 : 0.75);
    g.fillStyle = '#e6dcc4';
    g.fillRect(x - 1.5, y - 1.5, 3, 3);
  }
  arrow(g, lit ? '#f3e6c8' : '#a89c86', 18, 44);
}

/** Out in the wild: a ring of stones round the ashes. */
function padWild(g: G, lit: boolean): void {
  g.fillStyle = lit ? 'rgba(90,50,24,0.5)' : 'rgba(44,36,30,0.5)';
  circle(g, 32, 32, 24);
  g.fill();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.fillStyle = i % 2 ? '#8b857a' : '#a39c8f';
    g.beginPath();
    g.ellipse(32 + Math.cos(a) * 26, 32 + Math.sin(a) * 26, 5, 4, a, 0, Math.PI * 2);
    g.fill();
  }
  if (lit) halo(g, 32, 32, 18, '#ff9a3a', 0.45);
  arrow(g, lit ? '#ffe2b0' : '#bba98c', 17, 44);
}

const PADS: Record<CheckpointStyle, (g: G, lit: boolean) => void> = {
  default: padDefault,
  military: padMilitary,
  fantasy: padFantasy,
  scifi: padScifi,
  horror: padHorror,
  wild: padWild,
};

// ------------------------------------------------------------------ the standing object (with the number)

/** The plain post: a plate with the number and a small lamp on top. */
function postDefault(g: G, n: number, lit: boolean): void {
  g.fillStyle = '#1d2224';
  g.fillRect(23, 59, 18, 5);
  g.fillStyle = '#56616a';
  g.fillRect(30, 26, 4, 34);
  g.fillStyle = '#7d8b94';
  g.fillRect(30, 26, 1, 34);
  g.fillStyle = lit ? '#c8fff6' : '#4f8f88';
  g.fillRect(13, 5, 38, 24);
  g.fillStyle = lit ? TEAL : '#24504b';
  g.fillRect(15, 7, 34, 20);
  number(g, n, 32, 17, 19, lit ? '#04201c' : '#bfe6e0');
  if (lit) halo(g, 32, 3, 9, '#eafffb', 0.8);
  g.fillStyle = lit ? '#eafffb' : '#5fa39a';
  g.fillRect(28, 1, 8, 4);
}

/** Military: sandbags round a pole with a field lamp, the number stencilled on a plate. */
function postMilitary(g: G, n: number, lit: boolean): void {
  g.fillStyle = '#4c5638';
  g.fillRect(30, 10, 4, 40);
  halo(g, 32, 9, lit ? 14 : 9, lit ? '#ffd35a' : '#c8902c', lit ? 0.95 : 0.55);
  g.fillStyle = '#3b4430';
  g.fillRect(25, 4, 14, 8);
  g.fillStyle = lit ? '#fff0a8' : '#b8862e';
  circle(g, 32, 9, 3.5);
  g.fill();
  const bag = (x: number, y: number) => {
    g.fillStyle = '#8d8259';
    g.beginPath();
    g.ellipse(x, y, 8, 4.5, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#5b5338';
    g.lineWidth = 1;
    g.stroke();
  };
  for (const x of [15, 31, 47]) bag(x, 59);
  for (const x of [23, 39]) bag(x, 52);
  bag(31, 45);
  g.fillStyle = '#3f4a2c';
  g.fillRect(19, 24, 26, 17);
  g.strokeStyle = lit ? '#f2d04a' : '#8f7f38';
  g.lineWidth = 1.5;
  g.strokeRect(19.5, 24.5, 25, 16);
  number(g, n, 32, 33, 16, lit ? '#fff4c0' : '#d6cc9c');
}

/** Fantasy: a standing stone with the number carved in, a banner, and a flame on top. */
function postFantasy(g: G, n: number, lit: boolean): void {
  g.fillStyle = '#5a3a1e';
  g.fillRect(46, 8, 2, 50);
  g.fillStyle = lit ? '#c8323f' : '#7a2630';
  g.beginPath();
  g.moveTo(48, 9);
  g.lineTo(60, 13);
  g.lineTo(48, 18);
  g.closePath();
  g.fill();
  g.fillStyle = '#6b6f78';
  g.beginPath();
  g.moveTo(20, 64);
  g.lineTo(22, 20);
  g.lineTo(32, 15);
  g.lineTo(42, 20);
  g.lineTo(44, 64);
  g.closePath();
  g.fill();
  g.fillStyle = '#545861';
  g.fillRect(38, 22, 4, 42);
  halo(g, 32, 12, lit ? 12 : 8, lit ? '#ffb347' : '#b5652e', lit ? 0.95 : 0.6);
  g.fillStyle = lit ? '#ffe08a' : '#c9783a';
  g.beginPath();
  g.ellipse(32, 11, 2.5, 4.5, 0, 0, Math.PI * 2);
  g.fill();
  if (lit) halo(g, 31, 38, 12, '#ffe08a', 0.5);
  number(g, n, 31, 38, 18, lit ? '#ffe9a8' : '#a9c4ee');
}

/** Sci-fi: a beacon pylon with a light ring on top and the number on its screen. */
function postScifi(g: G, n: number, lit: boolean): void {
  g.fillStyle = '#2a303a';
  g.fillRect(20, 58, 24, 6);
  g.fillStyle = '#3a4250';
  g.beginPath();
  g.moveTo(25, 58);
  g.lineTo(28, 12);
  g.lineTo(36, 12);
  g.lineTo(39, 58);
  g.closePath();
  g.fill();
  g.fillStyle = '#5b6678';
  g.fillRect(28, 12, 1, 46);
  halo(g, 32, 9, lit ? 15 : 10, lit ? '#7ff6ff' : '#2fa8bb', lit ? 0.95 : 0.6);
  g.strokeStyle = lit ? '#d8fdff' : '#3fb3c4';
  g.lineWidth = 2.5;
  g.beginPath();
  g.ellipse(32, 9, 9, 3, 0, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = '#151a22';
  g.fillRect(18, 26, 28, 18);
  g.fillStyle = lit ? '#0e5b66' : '#0f3540';
  g.fillRect(20, 28, 24, 14);
  number(g, n, 32, 35, 15, lit ? '#e6feff' : '#6fd3e2');
}

/** Horror: a crooked post with a hanging lantern, the number chalked on a board. */
function postHorror(g: G, n: number, lit: boolean): void {
  g.fillStyle = '#5e4a36';
  g.fillRect(28, 8, 5, 56);
  g.fillRect(28, 8, 20, 3);
  g.fillStyle = '#2a2420';
  g.fillRect(45, 11, 1, 5);
  halo(g, 45, 23, lit ? 15 : 11, lit ? '#ffcf6a' : '#d88a3a', lit ? 0.95 : 0.75);
  g.fillStyle = '#26211d';
  g.fillRect(40, 15, 11, 3);
  g.fillRect(40, 29, 11, 2);
  g.fillStyle = lit ? '#ffe09a' : '#e8a050';
  g.fillRect(41, 18, 9, 11);
  g.fillStyle = '#26211d';
  g.fillRect(45, 18, 1, 11);
  g.fillStyle = '#76604a';
  g.fillRect(16, 38, 26, 14);
  g.fillStyle = '#4a3a2c';
  g.fillRect(16, 51, 26, 1);
  number(g, n, 29, 45, 14, lit ? '#fff3c8' : '#f4ecd6');
}

/** In the wild: a cairn of stones with a torch stuck in the top, the number on a pale painted blaze (a trail mark). */
function postWild(g: G, n: number, lit: boolean): void {
  g.fillStyle = '#5b3a1c';
  g.fillRect(31, 10, 3, 26);
  halo(g, 32, 9, lit ? 15 : 11, lit ? '#ff9a3a' : '#d86a2a', lit ? 0.95 : 0.75);
  g.fillStyle = lit ? '#ffd36a' : '#ffa04a';
  g.beginPath();
  g.moveTo(32.5, 1);
  g.quadraticCurveTo(38, 8, 32.5, 12);
  g.quadraticCurveTo(27, 8, 32.5, 1);
  g.fill();
  const stone = (x: number, y: number, rx: number, ry: number, c: string) => {
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  };
  stone(32, 59, 18, 6, '#8e887c');
  stone(31, 50, 14, 5.5, '#aaa293');
  stone(33, 42, 11, 5, '#bab2a2');
  stone(32, 35, 8, 4, '#9c9588');
  g.fillStyle = lit ? '#fff2d0' : '#e6dcc4';
  g.fillRect(24, 44, 16, 12);
  g.strokeStyle = '#6a5a44';
  g.lineWidth = 1;
  g.strokeRect(24.5, 44.5, 15, 11);
  number(g, n, 32, 50, 12, lit ? '#a8400c' : '#4a2e14');
}

const POSTS: Record<CheckpointStyle, (g: G, n: number, lit: boolean) => void> = {
  default: postDefault,
  military: postMilitary,
  fantasy: postFantasy,
  scifi: postScifi,
  horror: postHorror,
  wild: postWild,
};

export const padTexture = (style: CheckpointStyle, lit: boolean) => `cp/pad/${style}/${lit ? 1 : 0}`;
export const beaconTexture = (style: CheckpointStyle, n: number, lit: boolean) => `cp/post/${style}/${n}/${lit ? 1 : 0}`;

/** The pictures for a map's checkpoints numbered `numbers`, in its look `style` (no checkpoints: no pictures). */
export function checkpointImages(numbers: Iterable<number>, style: CheckpointStyle = 'default'): GameImage[] {
  const list = [...new Set(numbers)];
  if (!list.length || typeof document === 'undefined') return [];
  const out: GameImage[] = [];
  for (const lit of [false, true]) {
    const [c, g] = canvas();
    PADS[style](g, lit);
    out.push({ id: padTexture(style, lit), source: c });
  }
  for (const n of list)
    for (const lit of [false, true]) {
      const [c, g] = canvas();
      POSTS[style](g, n, lit);
      out.push({ id: beaconTexture(style, n, lit), source: c });
    }
  return out;
}
