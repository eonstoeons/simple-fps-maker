/**
 * A map's weather besides the rain (see Environment.weather): snow, a blizzard, hail, a storm
 * with lightning and thunder, a sandstorm or dust storm, falling ash, drifting embers, pollen or
 * spores, blowing leaves, mist, wind and heat haze.
 *
 * Particles fall, blow or drift only where the ceiling is open to the sky, near the player,
 * like the rain. Each kind can also thicken and tint the fog, grey the sky, and blow the rain
 * sideways. Lightning lights the sky at most twice per strike, with at least five seconds
 * between strikes, so it never flickers fast.
 */
import { SPAN_SKY, columnIndex, type Space } from '../project/space';
import type { Environment, WeatherKind } from '../project/types';
import { LineBatch, PointBatch, underSky, type FxParticle } from './effects';
import { UNIT } from './mesh';

type RGB = [number, number, number];

/** How one kind of weather looks: its particles (at full strength), wind, sky and fog. */
interface WeatherLook {
  name: string;
  /** Particles at full strength. */
  count: number;
  /** fall: down (snow, ash, hail); blow: with the wind (sand, dust); rise (embers); drift (pollen, spores). */
  move: 'fall' | 'blow' | 'rise' | 'drift' | 'none';
  /** Falling or rising speed, world units per second. */
  speed: [number, number];
  /** Size of a particle (world units). */
  size: [number, number];
  colors: RGB[];
  /** They glow: darkness does not dim them. */
  glow?: boolean;
  /** Drawn as streaks this long (world units), not specks. */
  streak?: number;
  /** Wind at full strength, world units per second. */
  wind: number;
  /** The sky turns grey and overcast. */
  overcast?: boolean;
  /** Fog at full strength, outdoors (it thins indoors). */
  fog?: { color: RGB; density: number };
  /** Gusts of wind can be heard. */
  gusts?: boolean;
}

export const WEATHER_LOOKS: Readonly<Record<WeatherKind, WeatherLook>> = {
  none: { name: 'None', count: 0, move: 'none', speed: [0, 0], size: [0, 0], colors: [], wind: 0 },
  storm: { name: 'Storm', count: 0, move: 'none', speed: [0, 0], size: [0, 0], colors: [], wind: 3.2, overcast: true, gusts: true },
  snow: {
    name: 'Snow',
    count: 900,
    move: 'fall',
    speed: [0.6, 1.1],
    size: [0.026, 0.044],
    colors: [
      [0.95, 0.96, 1],
      [0.85, 0.88, 0.94],
    ],
    wind: 0.5,
    overcast: true,
    fog: { color: [0.78, 0.8, 0.84], density: 18 },
  },
  blizzard: {
    name: 'Blizzard',
    count: 1500,
    move: 'fall',
    speed: [1.1, 1.9],
    size: [0.022, 0.04],
    colors: [
      [0.96, 0.97, 1],
      [0.84, 0.87, 0.93],
    ],
    wind: 5.5,
    overcast: true,
    fog: { color: [0.8, 0.83, 0.88], density: 48 },
    gusts: true,
  },
  hail: {
    name: 'Hail',
    count: 650,
    move: 'fall',
    speed: [7, 9],
    size: [0.025, 0.035],
    colors: [[0.86, 0.9, 0.94]],
    streak: 0.09,
    wind: 0.8,
    overcast: true,
  },
  sandstorm: {
    name: 'Sandstorm',
    count: 1300,
    move: 'blow',
    speed: [-0.2, 0.2],
    size: [0.018, 0.034],
    colors: [
      [0.8, 0.64, 0.42],
      [0.7, 0.55, 0.34],
      [0.88, 0.74, 0.52],
    ],
    streak: 0.22,
    wind: 7.5,
    fog: { color: [0.74, 0.58, 0.38], density: 58 },
    gusts: true,
  },
  dust: {
    name: 'Dust storm',
    count: 800,
    move: 'blow',
    speed: [-0.15, 0.15],
    size: [0.02, 0.036],
    colors: [
      [0.56, 0.52, 0.46],
      [0.46, 0.42, 0.37],
    ],
    wind: 4.2,
    fog: { color: [0.5, 0.46, 0.41], density: 40 },
    gusts: true,
  },
  ash: {
    name: 'Ash fall',
    count: 850,
    move: 'fall',
    speed: [0.3, 0.6],
    size: [0.024, 0.05],
    colors: [
      [0.42, 0.41, 0.4],
      [0.3, 0.29, 0.29],
      [0.56, 0.54, 0.52],
    ],
    wind: 0.7,
    overcast: true,
    fog: { color: [0.32, 0.29, 0.27], density: 28 },
  },
  embers: {
    name: 'Drifting embers',
    count: 360,
    move: 'rise',
    speed: [0.25, 0.7],
    size: [0.022, 0.036],
    colors: [
      [1, 0.55, 0.15],
      [1, 0.38, 0.08],
      [1, 0.75, 0.3],
    ],
    glow: true,
    wind: 0.9,
  },
  leaves: { name: 'Blowing leaves', count: 0, move: 'none', speed: [0, 0], size: [0, 0], colors: [], wind: 1.8, gusts: true },
  pollen: {
    name: 'Pollen',
    count: 380,
    move: 'drift',
    speed: [-0.05, 0.08],
    size: [0.016, 0.024],
    colors: [
      [1, 0.95, 0.62],
      [0.95, 0.88, 0.5],
    ],
    wind: 0.35,
  },
  spores: {
    name: 'Spores',
    count: 380,
    move: 'drift',
    speed: [-0.03, 0.1],
    size: [0.02, 0.03],
    colors: [
      [0.6, 1, 0.55],
      [0.75, 0.55, 1],
    ],
    glow: true,
    wind: 0.25,
  },
  mist: { name: 'Mist', count: 0, move: 'none', speed: [0, 0], size: [0, 0], colors: [], wind: 0.3, fog: { color: [0.72, 0.75, 0.78], density: 34 } },
  wind: {
    name: 'Wind',
    count: 160,
    move: 'blow',
    speed: [-0.1, 0.1],
    size: [0.016, 0.026],
    colors: [[0.62, 0.58, 0.52]],
    streak: 0.12,
    wind: 4.5,
    gusts: true,
  },
  heat: { name: 'Heat haze', count: 0, move: 'none', speed: [0, 0], size: [0, 0], colors: [], wind: 0 },
};

/** The most weather particles at once (a blizzard at full strength). */
const MAX_PARTS = 1500;
/** How far around the player weather particles are (map units). */
const REACH = 9;

/** The floor (world units) of a column's open-sky span, or null when it has a roof. */
export function skyFloor(space: Space, x: number, y: number): number | null {
  const c = columnIndex(space, Math.floor(x), Math.floor(y));
  if (c < 0 || !space.count[c]) return null;
  const s = space.first[c] + space.count[c] - 1;
  if (!(space.flags[s] & SPAN_SKY)) return null;
  return space.bottom[s] * UNIT;
}

/** What the weather needs from the game. */
export interface WeatherHost {
  readonly space: Space;
  /** The player: map position, eye height (world units) and facing. */
  eye(): { x: number; y: number; z: number; yaw: number };
  push(e: FxParticle): void;
  count(): number;
  /** A sound preset (the first that exists), not from any place: gain 0 … 1, delay in seconds. */
  sound(ids: string[], gain: number, delay?: number): void;
}

/** 0 … 1 brightness of a lightning strike `t` seconds after it: two soft peaks in under a quarter second, then gone. */
export function lightningFlash(t: number): number {
  if (t < 0 || t > 0.75) return 0;
  if (t < 0.07) return t / 0.07;
  if (t < 0.15) return 1 - ((t - 0.07) / 0.08) * 0.75;
  if (t < 0.23) return 0.25 + ((t - 0.15) / 0.08) * 0.45;
  return 0.7 * (1 - (t - 0.23) / 0.52) ** 2;
}

export class Weather {
  kind: WeatherKind = 'none';
  /** 0 … 1. */
  strength = 0.5;
  /** The wind now (world units per second, map x and y). */
  windX = 0;
  windY = 0;
  /** Lightning lighting the sky now, 0 … 1. */
  flash = 0;
  /** How much the player is out under the sky (0 indoors … 1 outdoors), smoothed. */
  outside = 1;
  readonly points = new PointBatch(MAX_PARTS);
  readonly streaks = new LineBatch(MAX_PARTS);
  readonly bolt = new LineBatch(64);
  /** x, height, y, speed, size, colour index: per particle. */
  private parts = new Float32Array(MAX_PARTS * 6);
  private live = 0;
  private filled = false;
  private time = 0;
  private nextStrike = 4;
  private strikeAge = 99;
  private boltPath: number[] = [];
  private nextGust = 3;
  private spawnLeft = 0;
  /** For tests: lightning strikes so far. */
  strikes = 0;

  constructor(private host: WeatherHost) {}

  /** Change the weather (strength 0 … 100). */
  set(kind: WeatherKind | undefined, strength: number | undefined): void {
    const k = kind && kind in WEATHER_LOOKS ? kind : 'none';
    if (k !== this.kind) this.filled = false;
    this.kind = k;
    this.strength = Math.max(0, Math.min(1, (strength ?? 50) / 100));
    this.live = Math.round(WEATHER_LOOKS[k].count * (0.2 + 0.8 * this.strength));
    this.nextStrike = Math.min(this.nextStrike, 3);
  }

  private look(): WeatherLook {
    return WEATHER_LOOKS[this.kind];
  }

  private spawn(i: number, anywhere: boolean): void {
    const look = this.look();
    const p = this.host.eye();
    const o = i * 6;
    for (let tries = 0; tries < 4; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * REACH;
      const x = p.x + Math.cos(a) * r;
      const y = p.y + Math.sin(a) * r;
      const ground = skyFloor(this.host.space, x, y);
      if (ground === null || ground > p.z + 5) continue;
      const lo = Math.max(ground, p.z - 4);
      let h: number;
      if (look.move === 'fall') h = anywhere ? lo + Math.random() * (p.z + 6 - lo) : p.z + 3 + Math.random() * 3;
      else if (look.move === 'rise') h = anywhere ? lo + Math.random() * (p.z + 4 - lo) : ground + Math.random() * 0.4;
      else h = lo + Math.random() * Math.max(0.5, Math.min(5, p.z + 3 - lo));
      this.parts[o] = x;
      this.parts[o + 1] = Math.max(h, ground + 0.02);
      this.parts[o + 2] = y;
      this.parts[o + 3] = look.speed[0] + Math.random() * (look.speed[1] - look.speed[0]);
      this.parts[o + 4] = look.size[0] + Math.random() * (look.size[1] - look.size[0]);
      this.parts[o + 5] = Math.floor(Math.random() * look.colors.length) + Math.random() * 0.99;
      return;
    }
    this.parts[o + 4] = 0; // no open sky near here
  }

  /** Move the weather on by dt seconds. */
  step(dt: number): void {
    this.time += dt;
    const look = this.look();
    const p = this.host.eye();
    // Wind: its direction turns slowly, and it gusts.
    const gust = 1 + 0.3 * Math.sin(this.time * 0.7) + 0.2 * Math.sin(this.time * 1.9 + 1);
    const dir = 0.6 + 0.5 * Math.sin(this.time * 0.045);
    const w = look.wind * (0.3 + 0.7 * this.strength) * gust;
    this.windX = Math.cos(dir) * w;
    this.windY = Math.sin(dir) * w;
    // Out under the open sky (not under a roof, even one with sky above it).
    const sky = underSky(this.host.space, p.x, p.y, p.z);
    this.outside += ((sky ? 1 : 0) - this.outside) * Math.min(1, dt * 2);
    if (this.kind === 'none') {
      this.flash = 0;
      return;
    }
    if (look.gusts) {
      this.nextGust -= dt;
      if (this.nextGust <= 0) {
        this.nextGust = 6 + Math.random() * (14 - 8 * this.strength);
        this.host.sound(['wind-gust'], (0.35 + 0.55 * this.strength) * (0.4 + 0.6 * this.outside));
      }
    }
    if (this.kind === 'storm') this.lightning(dt);
    else this.flash = 0;
    if (this.kind === 'leaves' || this.kind === 'mist' || this.kind === 'wind') this.spawnBillboards(dt);
    if (!look.count) return;
    if (!this.filled) {
      for (let i = 0; i < this.live; i++) this.spawn(i, true);
      this.filled = true;
    }
    const a = this.parts;
    const t = this.time;
    for (let i = 0; i < this.live; i++) {
      const o = i * 6;
      if (a[o + 4] === 0) {
        if (Math.random() < 0.05) this.spawn(i, false);
        continue;
      }
      const sp = a[o + 3];
      const seed = a[o + 5];
      if (look.move === 'fall') {
        a[o + 1] -= sp * dt;
        // Light flakes and ash flutter; hail goes straight.
        const flutter = sp < 3 ? 0.35 : 0;
        a[o] += (this.windX * (sp < 3 ? 1 : 0.25) + Math.sin(t * 1.3 + seed * 7) * flutter) * dt;
        a[o + 2] += (this.windY * (sp < 3 ? 1 : 0.25) + Math.cos(t * 1.1 + seed * 5) * flutter) * dt;
      } else if (look.move === 'blow') {
        const k = 0.75 + (seed % 1) * 0.5;
        a[o] += this.windX * k * dt;
        a[o + 2] += this.windY * k * dt;
        a[o + 1] += (sp + Math.sin(t * 2.1 + seed * 9) * 0.3) * dt;
      } else if (look.move === 'rise') {
        a[o + 1] += sp * dt;
        a[o] += (this.windX * 0.5 + Math.sin(t * 1.7 + seed * 6) * 0.25) * dt;
        a[o + 2] += (this.windY * 0.5 + Math.cos(t * 1.4 + seed * 4) * 0.25) * dt;
      } else {
        a[o] += (this.windX + Math.sin(t * 0.6 + seed * 8) * 0.12) * dt;
        a[o + 2] += (this.windY + Math.cos(t * 0.5 + seed * 6) * 0.12) * dt;
        a[o + 1] += (sp + Math.sin(t * 0.8 + seed * 3) * 0.05) * dt;
      }
      const ground = skyFloor(this.host.space, a[o], a[o + 2]);
      const far = Math.hypot(a[o] - p.x, a[o + 2] - p.y) > REACH + 0.5;
      const gone = look.move === 'rise' ? a[o + 1] > p.z + 5 : a[o + 1] < (ground ?? 0) || a[o + 1] > p.z + 7;
      if (ground === null || far || gone || a[o + 1] < p.z - 5) this.spawn(i, look.move === 'blow' || look.move === 'drift');
    }
  }

  /** Leaves, mist and wind-blown debris are billboard effects in the game's effect list. */
  private spawnBillboards(dt: number): void {
    const p = this.host.eye();
    const rate = this.kind === 'leaves' ? 3 + 9 * this.strength : this.kind === 'mist' ? 1.5 + 2.5 * this.strength : 0.6 + 1.5 * this.strength;
    this.spawnLeft += rate * dt;
    while (this.spawnLeft >= 1) {
      this.spawnLeft -= 1;
      if (this.host.count() > 300) return;
      // A few tries for a spot under the open sky near the player.
      let x = 0;
      let y = 0;
      let ground: number | null = null;
      for (let tries = 0; tries < 5 && ground === null; tries++) {
        const a = Math.random() * Math.PI * 2;
        // Mist lies a few steps away, low on the ground, never in the player's face.
        const r = this.kind === 'mist' ? 3 + Math.sqrt(Math.random()) * 7 : 1 + Math.sqrt(Math.random()) * 7;
        x = p.x + Math.cos(a) * r;
        y = p.y + Math.sin(a) * r;
        ground = skyFloor(this.host.space, x, y);
        // Not on wall tops for mist (it lies on the player's own ground level or below).
        if (ground !== null && (ground > p.z + (this.kind === 'mist' ? 0 : 3) || ground < p.z - 6)) ground = null;
      }
      if (ground === null) continue;
      if (this.kind === 'mist')
        this.host.push({
          kind: 'mist',
          x,
          y,
          z: ground + 0.02 + Math.random() * 0.25,
          age: 0,
          vx: this.windX * 0.6,
          vz: this.windY * 0.6,
          vy: 0.02,
          s: 0.5 + Math.random() * 0.45,
          r: Math.random(),
          life: 5,
        });
      else
        this.host.push({
          kind: this.kind === 'wind' && Math.random() < 0.5 ? 'debris' : 'leaf',
          x,
          y,
          z: Math.min(ground + 4, p.z + 1.5 + Math.random() * 2),
          age: 0,
          vx: this.windX * 0.8,
          vz: this.windY * 0.8,
          vy: -(0.3 + Math.random() * 0.3),
          r: Math.random(),
          life: 7,
        });
    }
  }

  /** Storms: now and then a strike far off, lighting the sky, and thunder after it. */
  private lightning(dt: number): void {
    this.strikeAge += dt;
    this.nextStrike -= dt;
    if (this.nextStrike <= 0) {
      // At least 5 seconds apart; more often in a stronger storm.
      this.nextStrike = Math.max(5, (24 - 16 * this.strength) * (0.6 + Math.random() * 0.8));
      this.strikeAge = 0;
      this.strikes++;
      const p = this.host.eye();
      const a = p.yaw + (Math.random() - 0.5) * 2.2;
      const d = 34 + Math.random() * 18;
      const bx = p.x + Math.cos(a) * d;
      const by = p.y + Math.sin(a) * d;
      const top = p.z + 26;
      const path: number[] = [bx, top, by];
      let x = bx;
      let y = by;
      for (let h = top; h > p.z - 4;) {
        h -= 2 + Math.random() * 3;
        x += (Math.random() - 0.5) * 3;
        y += (Math.random() - 0.5) * 3;
        path.push(x, Math.max(h, p.z - 4), y);
      }
      this.boltPath = path;
      const delay = 0.5 + Math.random() * 2.2;
      this.host.sound(delay < 1.3 ? ['thunder'] : ['thunder-distant', 'thunder'], (0.55 + 0.45 * this.strength) * (delay < 1.3 ? 1 : 0.8), delay);
    }
    this.flash = lightningFlash(this.strikeAge) * (0.55 + 0.45 * this.strength) * (0.5 + 0.5 * this.outside);
  }

  /** Fill the point and streak lists for this frame. `light`: how bright the sky's light is (0 … 1.5). */
  build(light: number): void {
    const look = this.look();
    this.points.reset();
    this.streaks.reset();
    this.bolt.reset();
    if (this.kind === 'storm' && this.strikeAge < 0.24 && this.boltPath.length > 3) {
      const b = this.boltPath;
      // Three lines side by side, so the far-off bolt is a few pixels wide.
      for (const o of [0, 0.07, -0.07])
        for (let i = 3; i < b.length; i += 3) this.bolt.add(b[i - 3] + o, b[i - 2], b[i - 1] - o, 1, b[i] + o, b[i + 1], b[i + 2] - o, 1);
    }
    if (!look.count || !this.filled) return;
    const a = this.parts;
    // Snow and ash stay visible at night (a little), and light up with lightning.
    const k = look.glow ? 1 : Math.min(1.25, Math.max(0.4, light) * (1 + this.flash * 0.8));
    const t = this.time;
    for (let i = 0; i < this.live; i++) {
      const o = i * 6;
      const size = a[o + 4];
      if (size === 0) continue;
      const c = look.colors[Math.floor(a[o + 5]) % look.colors.length];
      if (look.streak) {
        if (look.move === 'fall') {
          const sp = a[o + 3];
          this.streaks.add(a[o], a[o + 1], a[o + 2], 0.85, a[o] - this.windX * 0.02, a[o + 1] + look.streak * (sp / 8), a[o + 2] - this.windY * 0.02, 0.1);
          // Hail: a short blur with a white stone at its head.
          if (this.kind !== 'hail') continue;
        }
        // Blowing sand: every third grain is a streak along the wind.
        if (i % 3 === 0) {
          const s = look.streak / Math.max(1, Math.hypot(this.windX, this.windY));
          this.streaks.add(a[o], a[o + 1], a[o + 2], 0.7, a[o] - this.windX * s, a[o + 1], a[o + 2] - this.windY * s, 0.05);
          continue;
        }
      }
      let g = k;
      if (look.glow) g = 0.7 + 0.3 * Math.sin(t * 5 + (a[o + 5] % 1) * 40);
      this.points.add(a[o], a[o + 1], a[o + 2], size, c[0] * g, c[1] * g, c[2] * g);
    }
  }

  /** The streaks' colour (they are drawn in one colour). */
  streakColor(light: number): RGB {
    const c = this.look().colors[0] ?? [1, 1, 1];
    const k = Math.min(1.2, Math.max(0.15, light) * (1 + this.flash));
    return [c[0] * k, c[1] * k, c[2] * k];
  }

  /** The sky turns grey (storms, snow, hail, ash). */
  overcast(): boolean {
    return !!this.look().overcast;
  }

  /** Heat haze on the screen, 0 … 1 (outdoors). */
  heat(): number {
    return this.kind === 'heat' ? (0.35 + 0.65 * this.strength) * this.outside : 0;
  }

  /** How much the weather's fog colours the sky, 0 … 1. */
  private fogAmount(): number {
    return this.look().fog ? this.strength * (0.35 + 0.65 * this.outside) : 0;
  }

  /** The weather's fog colour, dimmed at night (`light`: the sky's light, 0 … 1.5). */
  private fogColor(light: number): RGB {
    const c = this.look().fog?.color ?? [0, 0, 0];
    const k = Math.min(1, Math.max(0.22, light * 1.1));
    return [c[0] * k, c[1] * k, c[2] * k];
  }

  /** The sky behind thick weather (sand, snow, ash, mist) takes on the fog's colour. */
  skyTint(light: number): { color: RGB; amount: number } | undefined {
    const k = this.fogAmount();
    return k > 0 ? { color: this.fogColor(light), amount: Math.min(0.85, k * 0.9) } : undefined;
  }

  /** The environment with this weather's fog (outdoors, thinner indoors). Returns `env` itself without weather fog. */
  env(env: Environment, light = 1): Environment {
    const fog = this.look().fog;
    if (!fog) return env;
    const k = this.fogAmount();
    const base = hexRgb(env.fogColor);
    const tint = this.fogColor(light);
    const col = base.map((v, i) => v + (tint[i] - v) * k);
    const density = Math.max(env.fogDensity, env.fogDensity + (fog.density - env.fogDensity) * k);
    return { ...env, fogColor: rgbHex(col), fogDensity: density };
  }

  /** For tests and the script API. */
  info() {
    return {
      kind: this.kind,
      strength: Math.round(this.strength * 100),
      particles: this.points.count + this.streaks.count,
      wind: Math.round(Math.hypot(this.windX, this.windY) * 10) / 10,
      strikes: this.strikes,
      flash: Math.round(this.flash * 100) / 100,
      outside: Math.round(this.outside * 100) / 100,
    };
  }
}

function hexRgb(hex: string): number[] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1], 16) : 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function rgbHex(c: number[]): string {
  return (
    '#' +
    c
      .map((v) =>
        Math.round(Math.max(0, Math.min(1, v)) * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
