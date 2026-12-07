/**
 * Players in a multiplayer game: you, the other people (online) and bots. Each
 * one is a Fighter. Your own fighter's position is the game's player; the
 * others are drawn as characters in their colour (or their team's colour).
 *
 * The character's picture comes from src/assets/builtin/players (an armoured
 * operative made in tools/art/enemies.py). Its armour is painted in one key
 * colour, recoloured here for each player. Until that sheet exists the
 * soldier enemy's pictures are used.
 */
import { ENEMY_SHEETS, type EnemySheet } from './enemies';
import { enemySheetUrl } from '../assets/builtin';
import { PLAYER_COLORS } from '../project/multiplayer';
import type { WeaponId } from '../project/types';
import type { Body, PlayerState } from './player';
import { TEX_SIZE } from './renderer';
import { loadImage, type GameImage } from './textures';

export type FighterKind = 'local' | 'remote' | 'bot';

export interface Fighter {
  /** 0 … 7, the same on every computer in the game. */
  slot: number;
  name: string;
  /** Index into PLAYER_COLORS. */
  color: number;
  /** 0 red, 1 blue, −1 no team. */
  team: number;
  kind: FighterKind;
  p: PlayerState;
  body: Body;
  health: number;
  armor: number;
  dead: boolean;
  weapon: WeaponId;
  /** Seconds since its last shot (the firing picture shows just after one). */
  shotAge: number;
  /** Seconds since it was last hurt. */
  painAge: number;
  /** Seconds since it died. */
  deadTime: number;
  /** Walking: how far its legs have gone (for the walking pictures). */
  walk: number;
  moving: boolean;
  frags: number;
  deaths: number;
  /** Enemies killed (co-op and horde). */
  kills: number;
  /** Seconds until it comes back after dying (bots, and the clock shown to people). */
  respawnIn: number;
  /** NET: game time until which a fighter who has just come back cannot be hurt (spawn protection; firing ends it). */
  safeUntil?: number;
  /** The fighter who last hurt it (slot), for the "killed by" message; −1: an enemy or the map. */
  lastHurtBy: number;
  /** Shots fired, as last reported (a change means a new shot: play its sound). */
  shots: number;
  /** The position it is heading for (others' fighters glide there between updates). */
  goal: { x: number; y: number; z: number; yaw: number; pitch: number } | null;
  /** Gone from the game (left, or the connection was lost). */
  left: boolean;
}

export function makeFighter(slot: number, name: string, color: number, team: number, kind: FighterKind, p?: PlayerState): Fighter {
  const pos = p ?? { x: 0, y: 0, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 0 };
  return {
    slot,
    name,
    color,
    team,
    kind,
    p: pos,
    body: { x: pos.x, y: pos.y, z: pos.z, r: 0.24, h: 6, solid: kind !== 'local', fighter: true },
    health: 100,
    armor: 0,
    dead: false,
    weapon: 'pistol',
    shotAge: 9,
    painAge: 9,
    deadTime: 0,
    walk: 0,
    moving: false,
    frags: 0,
    deaths: 0,
    kills: 0,
    respawnIn: 0,
    lastHurtBy: -1,
    shots: 0,
    goal: null,
    left: false,
  };
}

/** The colour a fighter is drawn in: its team's, or its own. */
export function fighterColor(f: Fighter): number {
  return f.team === 0 ? 1 : f.team === 1 ? 0 : f.color;
}

// ------------------------------------------------------------------ pictures

interface PlayerSheet extends EnemySheet {
  name: string;
  /** Which pixels are the armour: hue range (degrees) and least saturation (0–1). */
  key?: { hueMin: number; hueMax: number; satMin: number };
}

const manifests = import.meta.glob('../assets/builtin/players/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const sheetUrls = import.meta.glob('../assets/builtin/players/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

/** The operative's sheet, if it has been made. */
function playerSheet(): { sheet: PlayerSheet; url: string } | null {
  for (const m of Object.values(manifests)) {
    const players = (m as { players?: Record<string, PlayerSheet> }).players;
    const sheet = players ? Object.values(players)[0] : undefined;
    if (!sheet) continue;
    const url = sheetUrls[`../assets/builtin/players/${sheet.file}`];
    if (url) return { sheet, url };
  }
  return null;
}

const OWN = playerSheet();
/** The sheet fighters are drawn from: the operative, or the soldier until it exists. */
export const FIGHTER_SHEET: PlayerSheet = OWN?.sheet ?? { ...ENEMY_SHEETS.soldier, name: 'Soldier' };
/** The picture of that sheet (an exported game keeps it when it can show fighters or people: src/export/builtins.ts). */
export const FIGHTER_SHEET_URL: string = OWN ? OWN.url : enemySheetUrl(FIGHTER_SHEET.file);
const FRAMES = new Set(FIGHTER_SHEET.frames);

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const DEATH_TIMES = [0.1, 0.12, 0.14, 0.16];

/** The picture of a fighter seen from (vx, vy). */
export function fighterFrame(f: Fighter, vx: number, vy: number): { frame: string; flip: boolean } {
  if (f.dead) {
    let t = f.deadTime;
    let i = 0;
    while (i < DEATH_TIMES.length && t >= DEATH_TIMES[i]) t -= DEATH_TIMES[i++];
    return { frame: `death${Math.min(i, 4)}`, flip: false };
  }
  if (f.painAge < 0.18 && FRAMES.has('pain')) return { frame: 'pain', flip: false };
  const toViewer = Math.atan2(vy - f.p.y, vx - f.p.x);
  const rel = wrap(f.p.yaw - toViewer);
  const k = Math.min(4, Math.round(Math.abs(rel) / (Math.PI / 4)));
  const flip = rel > 0 && k > 0 && k < 4;
  const pick = (base: string) => (FRAMES.has(`${base}_r${k}`) ? `${base}_r${k}` : FRAMES.has(base) ? base : `idle_r${k}`);
  if (f.shotAge < 0.12) return { frame: pick('attack1'), flip: FRAMES.has(`attack1_r${k}`) && flip };
  if (f.shotAge < 0.6 && !f.moving) return { frame: pick('attack0'), flip: FRAMES.has(`attack0_r${k}`) && flip };
  if (f.moving) return { frame: `walk${Math.floor(f.walk) % 4}_r${k}`, flip };
  return { frame: `idle_r${k}`, flip };
}

/** Pixels between the bottom of a fighter picture and the ground, in 64-pixel units. */
export function fighterGround(frame: string): number {
  const i = FIGHTER_SHEET.frames.indexOf(frame);
  return i >= 0 ? FIGHTER_SHEET.ground[i] : 1.5;
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The sheet with its armour pixels changed to one colour, keeping their light and shade. */
function recolor(img: HTMLImageElement, key: NonNullable<PlayerSheet['key']>, color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  const [tr, tg, tb] = hexRgb(color);
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] === 0) continue;
    const r = px[i] / 255;
    const gg = px[i + 1] / 255;
    const b = px[i + 2] / 255;
    const max = Math.max(r, gg, b);
    const min = Math.min(r, gg, b);
    const d = max - min;
    if (max <= 0 || d / max < key.satMin) continue;
    let h = max === r ? ((gg - b) / d) % 6 : max === gg ? (b - r) / d + 2 : (r - gg) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    if (h < key.hueMin || h > key.hueMax) continue;
    // Brightness of the original pixel carries the shading; the target colour gives the hue.
    const v = Math.min(1.25, max * 1.15);
    px[i] = Math.min(255, tr * v);
    px[i + 1] = Math.min(255, tg * v);
    px[i + 2] = Math.min(255, tb * v);
  }
  g.putImageData(data, 0, 0);
  return c;
}

/** Fighter pictures for the colours in the game, keyed "fighter/<colour>/<frame>". */
export async function loadFighterImages(colors: Iterable<number>): Promise<GameImage[]> {
  const sheet = FIGHTER_SHEET;
  const img = await loadImage(OWN ? OWN.url : enemySheetUrl(sheet.file));
  if (!img) return [];
  const out: GameImage[] = [];
  for (const color of new Set(colors)) {
    const source = OWN && sheet.key ? recolor(img, sheet.key, PLAYER_COLORS[color] ?? PLAYER_COLORS[0]) : img;
    sheet.frames.forEach((name, i) => {
      const x0 = (i % sheet.cols) * TEX_SIZE;
      const y0 = Math.floor(i / sheet.cols) * TEX_SIZE;
      out.push({ id: `fighter/${color}/${name}`, source, rect: [x0, y0, TEX_SIZE, TEX_SIZE] });
    });
  }
  return out;
}
