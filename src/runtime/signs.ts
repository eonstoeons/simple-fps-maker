/**
 * Draws signs: the board with its text, colours, border and icon, or the
 * creator's own sign picture. A wall sign is a 128 × 64 picture (two texture
 * tiles side by side); a sign on a post is 128 × 128 (four tiles), the board
 * on top and the post below. The same drawing is used by the editor's preview.
 */
import { SIGN_FONTS, type SignIcon, type SignStyle } from '../project/story';
import type { GameImage } from './textures';

export const SIGN_TILE = 64;

function canvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function drawIcon(g: CanvasRenderingContext2D, icon: SignIcon, cx: number, cy: number, s: number, fg: string, bg: string): void {
  g.save();
  g.translate(cx, cy);
  g.fillStyle = fg;
  g.strokeStyle = fg;
  g.lineWidth = s * 0.16;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  const arrow = (rot: number) => {
    g.rotate(rot);
    g.beginPath();
    g.moveTo(-s * 0.42, -s * 0.13);
    g.lineTo(s * 0.05, -s * 0.13);
    g.lineTo(s * 0.05, -s * 0.36);
    g.lineTo(s * 0.46, 0);
    g.lineTo(s * 0.05, s * 0.36);
    g.lineTo(s * 0.05, s * 0.13);
    g.lineTo(-s * 0.42, s * 0.13);
    g.closePath();
    g.fill();
  };
  switch (icon) {
    case 'arrow_right':
      arrow(0);
      break;
    case 'arrow_left':
      arrow(Math.PI);
      break;
    case 'arrow_up':
      arrow(-Math.PI / 2);
      break;
    case 'arrow_down':
      arrow(Math.PI / 2);
      break;
    case 'warning':
      g.beginPath();
      g.moveTo(0, -s * 0.44);
      g.lineTo(s * 0.47, s * 0.38);
      g.lineTo(-s * 0.47, s * 0.38);
      g.closePath();
      g.fill();
      g.fillStyle = bg;
      g.fillRect(-s * 0.05, -s * 0.16, s * 0.1, s * 0.3);
      g.fillRect(-s * 0.05, s * 0.2, s * 0.1, s * 0.09);
      break;
    case 'skull':
      g.beginPath();
      g.arc(0, -s * 0.08, s * 0.3, 0, Math.PI * 2);
      g.fill();
      g.fillRect(-s * 0.17, s * 0.1, s * 0.34, s * 0.24);
      g.fillStyle = bg;
      g.beginPath();
      g.arc(-s * 0.12, -s * 0.08, s * 0.08, 0, Math.PI * 2);
      g.arc(s * 0.12, -s * 0.08, s * 0.08, 0, Math.PI * 2);
      g.fill();
      g.fillRect(-s * 0.02, s * 0.14, s * 0.04, s * 0.2);
      g.fillRect(-s * 0.11, s * 0.14, s * 0.04, s * 0.2);
      g.fillRect(s * 0.07, s * 0.14, s * 0.04, s * 0.2);
      break;
    case 'exit':
      // A doorway and a running figure.
      g.lineWidth = s * 0.08;
      g.strokeRect(s * 0.08, -s * 0.42, s * 0.34, s * 0.84);
      g.lineWidth = s * 0.11;
      g.beginPath();
      g.arc(-s * 0.12, -s * 0.3, s * 0.08, 0, Math.PI * 2);
      g.fill();
      g.beginPath();
      g.moveTo(-s * 0.16, -s * 0.16);
      g.lineTo(-s * 0.2, s * 0.08);
      g.lineTo(-s * 0.02, s * 0.22);
      g.lineTo(s * 0.02, s * 0.42);
      g.moveTo(-s * 0.2, s * 0.08);
      g.lineTo(-s * 0.4, s * 0.4);
      g.moveTo(-s * 0.18, -s * 0.08);
      g.lineTo(s * 0.02, -s * 0.02);
      g.moveTo(-s * 0.18, -s * 0.08);
      g.lineTo(-s * 0.4, s * 0.02);
      g.stroke();
      break;
    case 'star': {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? s * 0.2 : s * 0.46;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
      break;
    }
    case 'none':
      break;
  }
  g.restore();
}

/**
 * A sign's words as lines, and their letter size: the biggest size (34 down to 7) at which they fit the board, a line
 * too long for it broken between words, so "RESTRICTED ACCESS" goes onto two lines rather than shrink to a smudge.
 * `measure`: a line's width at a letter size.
 */
export function fitSignText(text: string, measure: (line: string, px: number) => number, maxW: number, maxH: number): { lines: string[]; px: number } {
  const given = text.split('\n').filter((l, _i, a) => l.trim() || a.length === 1);
  const wrap = (px: number) => {
    const out: string[] = [];
    for (const line of given) {
      const words = line.trim().split(/\s+/).filter(Boolean);
      if (!words.length) {
        out.push(line);
        continue;
      }
      let cur = words[0];
      for (const w of words.slice(1)) {
        if (measure(`${cur} ${w}`, px) <= maxW) cur += ` ${w}`;
        else {
          out.push(cur);
          cur = w;
        }
      }
      out.push(cur);
    }
    return out;
  };
  for (let px = 34; px > 7; px--) {
    const lines = wrap(px);
    if (px * lines.length * 1.05 <= maxH && lines.every((l) => measure(l, px) <= maxW)) return { lines, px };
  }
  return { lines: wrap(7), px: 7 };
}

/** Draw the board (128 × 64) at (0, top) of a canvas. */
function drawBoard(g: CanvasRenderingContext2D, style: SignStyle, top: number, picture: CanvasImageSource | null): void {
  const W = 128;
  const H = 64;
  g.save();
  g.translate(0, top);
  if (picture) {
    g.imageSmoothingEnabled = false;
    g.drawImage(picture, 0, 0, W, H);
    g.restore();
    return;
  }
  roundRect(g, 1, 1, W - 2, H - 2, 6);
  g.fillStyle = style.bg;
  g.fill();
  // A little wear and shading so it is not flat.
  const shade = g.createLinearGradient(0, 0, 0, H);
  shade.addColorStop(0, 'rgba(255,255,255,0.10)');
  shade.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = shade;
  g.fill();
  if (style.border) {
    roundRect(g, 5, 5, W - 10, H - 10, 4);
    g.strokeStyle = style.fg;
    g.lineWidth = 2.5;
    g.stroke();
  }
  const hasIcon = style.icon !== 'none';
  const iconSize = 38;
  if (hasIcon) drawIcon(g, style.icon, 30, H / 2, iconSize, style.fg, style.bg);
  const left = hasIcon ? 52 : 10;
  const right = W - 10;
  const font = SIGN_FONTS.find((f) => f.id === style.font) ?? SIGN_FONTS[0];
  const measure = (line: string, size: number) => {
    g.font = font.css.replace('{px}', String(size));
    return g.measureText(line).width;
  };
  const { lines, px } = fitSignText(style.text, measure, right - left, H - 16);
  g.font = font.css.replace('{px}', String(px));
  g.fillStyle = style.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const lineH = px * 1.05;
  const y0 = H / 2 - ((lines.length - 1) * lineH) / 2 + 1;
  lines.forEach((l, i) => g.fillText(l, (left + right) / 2, y0 + i * lineH));
  g.restore();
}

export interface SignPicture {
  canvas: HTMLCanvasElement;
  /** Texture tiles across and down. */
  cols: number;
  rows: number;
}

/** A sign's picture. `post`: a free-standing sign on a post (board on top). */
export function drawSign(style: SignStyle, post: boolean, picture: CanvasImageSource | null = null): SignPicture {
  const c = canvas(128, post ? 128 : 64);
  const g = c.getContext('2d')!;
  if (post) {
    // The post, then the board over it.
    g.fillStyle = '#3c3f44';
    g.fillRect(59, 56, 10, 72);
    g.fillStyle = '#5b6067';
    g.fillRect(59, 56, 3, 72);
    g.fillStyle = '#26282c';
    g.fillRect(56, 124, 16, 4);
  }
  drawBoard(g, style, 0, picture);
  return { canvas: c, cols: 2, rows: post ? 2 : 1 };
}

/** The tiles of a sign picture as game images "<prefix>#<col>,<row>". */
export function signTiles(prefix: string, pic: SignPicture): GameImage[] {
  const out: GameImage[] = [];
  for (let r = 0; r < pic.rows; r++)
    for (let c = 0; c < pic.cols; c++) out.push({ id: `${prefix}#${c},${r}`, source: pic.canvas, rect: [c * SIGN_TILE, r * SIGN_TILE, SIGN_TILE, SIGN_TILE] });
  return out;
}

/** Make sure the sign fonts are loaded before drawing (web fonts load lazily). */
export async function loadSignFonts(fonts: Iterable<string>): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const wanted = new Set(fonts);
  await Promise.all(SIGN_FONTS.filter((f) => wanted.has(f.id)).map((f) => document.fonts.load(f.css.replace('{px}', '30')).catch(() => [])));
}
