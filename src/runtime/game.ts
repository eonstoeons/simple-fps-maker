/**
 * The game: runs one map of a project. It only reads the project; the editor
 * hands it a copy when Play is pressed, so the playtest is the real game.
 *
 * The simulation runs in fixed steps of 1/60 s, separate from drawing, so it
 * behaves the same on every computer (and tests can run it without waiting).
 */
import { findPlayerStart } from '../project/maps';
import { doorAxis } from '../project/ops';
import { SPAN_SKY, bandAt, buildSpace, columnIndex, spanAt, standHeight, type Space } from '../project/space';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Level } from '../project/types';
import { MeshBuilder, UNIT, buildMapMesh } from './mesh';
import { EYE_HEIGHT, Mover, RUN_SPEED, WALK_SPEED, type Blocker, type PlayerState } from './player';
import { Renderer, type Preset } from './renderer';
import { loadGameImages } from './textures';

const TICK = 1 / 60;
const RAIN_DROPS = 1400;
const TURN_SPEED = 2.4; // radians per second for keyboard turning
const DOOR_SPEED = 1.6; // fraction of the door per second
const DOOR_WAIT = 4; // seconds a door stays open

export interface Controls {
  /** −1 … 1: backwards / forwards. */
  forward: number;
  /** −1 … 1: left / right. */
  strafe: number;
  /** −1 … 1: turn left / right (keyboard). */
  turn: number;
  run: boolean;
}

interface DoorState {
  x: number;
  y: number;
  column: number;
  floor: number;
  bottom: number;
  top: number;
  key: string | null;
  texture: string;
  axis: 'x' | 'y' | null;
  open: number;
  target: 0 | 1;
  wait: number;
}

interface Sprite {
  x: number;
  y: number;
  z: number;
  texture: string;
}

export interface GameOptions {
  preset: Preset;
  /** null: follow the map's setting. */
  rain: boolean | null;
}

export interface GameState {
  x: number;
  y: number;
  z: number;
  floor: number;
  floorName: string;
  yaw: number;
  pitch: number;
  onGround: boolean;
  paused: boolean;
  rain: boolean;
  rainDrops: number;
  preset: Preset;
  quads: number;
  doors: { x: number; y: number; floor: number; open: number }[];
  frames: number;
}

export class Game {
  readonly space: Space;
  readonly renderer: Renderer;
  readonly player: PlayerState;
  private mover: Mover;
  private doors: DoorState[] = [];
  private sprites: Sprite[] = [];
  private dynamic = new MeshBuilder(64);
  private blockers: Blocker[] = [];
  readonly controls: Controls = { forward: 0, strafe: 0, turn: 0, run: false };
  private look = { x: 0, y: 0 };
  private useQueued = false;
  private raf = 0;
  private last = 0;
  private acc = 0;
  time = 0;
  frames = 0;
  paused = false;
  rain: boolean;
  private rainPos = new Float32Array(RAIN_DROPS * 4); // x, y, z, speed (world units)
  private rainVerts = new Float32Array(RAIN_DROPS * 8);
  private rainCount = 0;
  private audio: { ctx: AudioContext; gain: GainNode } | null = null;
  /** Called with short messages for the player (locked doors, hints). */
  onMessage: (text: string) => void = () => {};
  /** Called when something the HUD shows changes (floor, prompts). */
  onHud: (hud: { floorName: string; prompt: string | null }) => void = () => {};
  private hudKey = '';

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly level: Level,
    renderer: Renderer,
    options: GameOptions,
  ) {
    this.renderer = renderer;
    this.space = buildSpace(level);
    this.mover = new Mover(this.space, () => this.blockers);
    this.rain = options.rain ?? level.environment.rain;
    renderer.setPreset(options.preset);
    const mesh = new MeshBuilder(8192);
    buildMapMesh(this.space, renderer.layerOf, mesh);
    renderer.setStaticMesh(mesh);
    this.collectDoors();
    this.player = { x: 0, y: 0, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 0 };
    this.restart();
  }

  /** Make a game for one map. Throws a plain-language Error if it cannot run. */
  static async create(canvas: HTMLCanvasElement, level: Level, options: GameOptions): Promise<Game> {
    if (!findPlayerStart(level)) throw new Error('This map has no player start. Place one with the Player Start tool (P).');
    const renderer = new Renderer(canvas);
    renderer.setTextures(await loadGameImages());
    return new Game(canvas, level, renderer, options);
  }

  private collectDoors(): void {
    this.level.floors.forEach((floor, f) => {
      floor.cells.forEach((c, i) => {
        if (c.kind !== 'floor' || !c.door) return;
        const x = i % floor.width;
        const y = Math.floor(i / floor.width);
        this.doors.push({
          x,
          y,
          column: i,
          floor: f,
          bottom: floor.elevation + c.floorHeight,
          top: floor.elevation + c.ceilingHeight,
          key: c.door.key,
          texture: c.door.texture,
          axis: doorAxis(floor, { x, y }),
          open: 0,
          target: 0,
          wait: 0,
        });
      });
    });
    this.updateBlockers();
  }

  private updateBlockers(): void {
    this.blockers = this.doors.map((d) => ({ column: d.column, bottom: d.bottom + d.open * (d.top - d.bottom), top: d.top }));
  }

  /** Back to the player start with every door closed. */
  restart(): void {
    const found = findPlayerStart(this.level)!;
    const f = this.level.floors.indexOf(found.floor);
    const p = this.player;
    p.x = found.thing.x;
    p.y = found.thing.y;
    p.z = standHeight(this.space, f, p.x, p.y);
    p.vz = 0;
    p.yaw = (found.thing.angle * Math.PI) / 180;
    p.pitch = 0;
    p.onGround = true;
    p.eyeZ = p.z + EYE_HEIGHT;
    for (const d of this.doors) {
      d.open = 0;
      d.target = 0;
      d.wait = 0;
    }
    this.updateBlockers();
    this.rainCount = 0;
  }

  // ------------------------------------------------------------ control

  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.paused) {
        this.acc += dt;
        while (this.acc >= TICK) {
          this.tick(TICK);
          this.acc -= TICK;
        }
      }
      this.draw();
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    void this.audio?.ctx.close();
    this.audio = null;
    this.renderer.dispose();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    this.updateAudio();
  }

  setRain(on: boolean): void {
    this.rain = on;
    if (!on) this.rainCount = 0;
    this.updateAudio();
  }

  setPreset(p: Preset): void {
    this.renderer.setPreset(p);
  }

  /** Mouse or touch look, in pixels moved. */
  addLook(dx: number, dy: number): void {
    this.look.x += dx;
    this.look.y += dy;
  }

  use(): void {
    this.useQueued = true;
  }

  /** Put a test sprite (a lamp) on a floor; proves sprites stand at the right height. */
  addSprite(x: number, y: number, floor: number): void {
    this.sprites.push({ x, y, z: standHeight(this.space, floor, x, y), texture: 'spr_lamp' });
  }

  /** Move the player (for tests and the debug panel). */
  teleport(x: number, y: number, floor: number): void {
    const p = this.player;
    p.x = x;
    p.y = y;
    p.z = standHeight(this.space, floor, x, y);
    p.eyeZ = p.z + EYE_HEIGHT;
    p.vz = 0;
  }

  // ------------------------------------------------------------ simulation

  /** Run the simulation for `seconds` straight away with fixed controls (tests). */
  simulate(controls: Partial<Controls> & { use?: boolean; lookX?: number; lookY?: number }, seconds: number): void {
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, run: false }, controls);
    if (controls.use) this.useQueued = true;
    if (controls.lookX || controls.lookY) this.addLook(controls.lookX ?? 0, controls.lookY ?? 0);
    const n = Math.round(seconds / TICK);
    for (let i = 0; i < n; i++) this.tick(TICK);
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, run: false });
    this.draw();
  }

  private tick(dt: number): void {
    this.time += dt;
    const p = this.player;
    const c = this.controls;
    // Look.
    p.yaw += this.look.x * 0.0026 + c.turn * TURN_SPEED * dt;
    p.pitch = Math.max(-1.15, Math.min(1.15, p.pitch - this.look.y * 0.0026));
    this.look.x = 0;
    this.look.y = 0;
    // Move.
    const speed = (c.run ? RUN_SPEED : WALK_SPEED) * dt;
    let fx = c.forward;
    let sx = c.strafe;
    const len = Math.hypot(fx, sx);
    if (len > 1) {
      fx /= len;
      sx /= len;
    }
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    const dx = (cos * fx - sin * sx) * speed;
    const dy = (sin * fx + cos * sx) * speed;
    this.mover.move(p, dx, dy, dt);
    this.mover.settleEye(p, dt);
    // Doors.
    if (this.useQueued) {
      this.useQueued = false;
      this.tryUse();
    }
    let moved = false;
    for (const d of this.doors) {
      if (d.target === 1 && d.open >= 1) {
        d.wait -= dt;
        if (d.wait <= 0 && !this.playerUnder(d)) d.target = 0;
      }
      const goal = d.target;
      if (d.open !== goal) {
        const step = DOOR_SPEED * dt * (goal ? 1 : -1);
        let next = Math.max(0, Math.min(1, d.open + step));
        // A closing door stops above the player instead of crushing them.
        if (goal === 0 && this.playerUnder(d)) next = d.open;
        if (next !== d.open) {
          d.open = next;
          moved = true;
        }
      }
    }
    if (moved) this.updateBlockers();
    this.stepRain(dt);
    this.updateHud();
  }

  private playerUnder(d: DoorState): boolean {
    const p = this.player;
    const r = 0.26;
    const inX = p.x + r > d.x && p.x - r < d.x + 1;
    const inY = p.y + r > d.y && p.y - r < d.y + 1;
    return inX && inY && p.z < d.top && p.z + PLAYER_HEIGHT > d.bottom;
  }

  /** The door in front of the player within reach, if any. */
  private doorAhead(): DoorState | null {
    const p = this.player;
    for (let t = 0.2; t <= 1.4; t += 0.1) {
      const x = Math.floor(p.x + Math.cos(p.yaw) * t);
      const y = Math.floor(p.y + Math.sin(p.yaw) * t);
      const d = this.doors.find(
        (q) => q.x === x && q.y === y && q.bottom <= p.z + MAX_STEP_UP && q.top >= p.z + PLAYER_HEIGHT - 1,
      );
      if (d) return d;
      const c = columnIndex(this.space, x, y);
      if (c < 0 || spanAt(this.space, x, y, p.z + 1) < 0) return null;
    }
    return null;
  }

  private tryUse(): void {
    const d = this.doorAhead();
    if (!d) return;
    if (d.key) {
      this.onMessage(`This door is locked. It needs the ${d.key} key.`);
      return;
    }
    d.target = 1;
    d.wait = DOOR_WAIT;
  }

  private updateHud(): void {
    const p = this.player;
    const floor = this.level.floors[bandAt(this.level, p.z + 1)];
    const d = this.doorAhead();
    const prompt = d && d.open < 0.5 ? (d.key ? `Locked: needs the ${d.key} key` : 'Open the door') : null;
    const key = `${floor.name}|${prompt}`;
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.onHud({ floorName: floor.name, prompt });
    }
  }

  // ------------------------------------------------------------ rain

  /** Height (world units) where rain stops in a column: the bottom of its open-sky span. */
  private rainFloor(x: number, z: number): number | null {
    const c = columnIndex(this.space, Math.floor(x), Math.floor(z));
    if (c < 0 || !this.space.count[c]) return null;
    const s = this.space.first[c] + this.space.count[c] - 1;
    if (!(this.space.flags[s] & SPAN_SKY)) return null;
    return this.space.bottom[s] * UNIT;
  }

  private spawnDrop(i: number, eye: number, anywhere: boolean): boolean {
    const p = this.player;
    for (let tries = 0; tries < 4; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * 9;
      const x = p.x + Math.cos(a) * r;
      const z = p.y + Math.sin(a) * r;
      const ground = this.rainFloor(x, z);
      if (ground === null || ground > eye + 6) continue;
      const lo = Math.max(ground, eye - 4);
      const y = anywhere ? lo + Math.random() * 10 : eye + 5 + Math.random() * 4;
      const o = i * 4;
      this.rainPos[o] = x;
      this.rainPos[o + 1] = Math.max(y, ground + 0.05);
      this.rainPos[o + 2] = z;
      this.rainPos[o + 3] = 11 + Math.random() * 4;
      return true;
    }
    this.rainPos[i * 4 + 3] = 0; // nowhere to fall near here
    return false;
  }

  private stepRain(dt: number): void {
    if (!this.rain) return;
    const eye = this.player.eyeZ * UNIT;
    if (this.rainCount === 0) {
      for (let i = 0; i < RAIN_DROPS; i++) this.spawnDrop(i, eye, true);
      this.rainCount = RAIN_DROPS;
    }
    const pos = this.rainPos;
    for (let i = 0; i < RAIN_DROPS; i++) {
      const o = i * 4;
      if (pos[o + 3] === 0) {
        if (Math.random() < 0.05) this.spawnDrop(i, eye, false);
        continue;
      }
      pos[o + 1] -= pos[o + 3] * dt;
      pos[o] += 0.6 * dt;
      const ground = this.rainFloor(pos[o], pos[o + 2]);
      const far = Math.hypot(pos[o] - this.player.x, pos[o + 2] - this.player.y) > 10;
      if (ground === null || pos[o + 1] < ground || pos[o + 1] < eye - 5 || far) this.spawnDrop(i, eye, false);
    }
  }

  private buildRainVerts(): number {
    const pos = this.rainPos;
    const v = this.rainVerts;
    let n = 0;
    for (let i = 0; i < RAIN_DROPS; i++) {
      const o = i * 4;
      if (pos[o + 3] === 0) continue;
      const k = n * 8;
      v[k] = pos[o];
      v[k + 1] = pos[o + 1];
      v[k + 2] = pos[o + 2];
      v[k + 3] = 0.55;
      v[k + 4] = pos[o] - 0.03;
      v[k + 5] = pos[o + 1] + 0.32;
      v[k + 6] = pos[o + 2];
      v[k + 7] = 0.05;
      n++;
    }
    return n;
  }

  // ------------------------------------------------------------ sound

  /** Start the rain sound (browsers only allow sound after a click or key press). */
  enableAudio(): void {
    if (this.audio || typeof AudioContext === 'undefined') return;
    try {
      const ctx = new AudioContext();
      const len = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        last = (last + 0.035 * (Math.random() * 2 - 1)) / 1.035; // soft brown noise
        data[i] = last * 3.2 + (Math.random() * 2 - 1) * 0.04;
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(lp).connect(gain).connect(ctx.destination);
      src.start();
      this.audio = { ctx, gain };
      this.updateAudio();
    } catch {
      this.audio = null;
    }
  }

  private updateAudio(): void {
    if (!this.audio) return;
    const on = this.rain && !this.paused;
    this.audio.gain.gain.setTargetAtTime(on ? 0.22 : 0, this.audio.ctx.currentTime, 0.3);
  }

  // ------------------------------------------------------------ drawing

  private draw(): void {
    const p = this.player;
    const dyn = this.dynamic;
    dyn.reset();
    for (const d of this.doors) {
      if (d.open >= 1) continue;
      const b = (d.bottom + d.open * (d.top - d.bottom)) * UNIT;
      const t = d.top * UNIT;
      const layer = this.renderer.layerOf(d.texture);
      const light = (this.level.floors[d.floor].cells[d.column].light / 100) * 0.95;
      // Faces towards the open sides; the sides against walls are hidden anyway.
      const sides: [number, number][] = d.axis === 'y' ? [[0, 1], [0, -1]] : d.axis === 'x' ? [[1, 0], [-1, 0]] : [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [sx, sy] of sides) this.doorFace(d, sx, sy, b, t, layer, light);
      dyn.flat(d.x, d.y, b, layer, light * 0.7);
    }
    const right = [-Math.sin(p.yaw), Math.cos(p.yaw)];
    for (const s of this.sprites) {
      const h = 0.9;
      const w = 0.45;
      const y0 = s.z * UNIT;
      const lx = s.x - right[0] * w;
      const lz = s.y - right[1] * w;
      const rx = s.x + right[0] * w;
      const rz = s.y + right[1] * w;
      dyn.quad(
        [
          [lx, y0 + h, lz, 0, 0],
          [rx, y0 + h, rz, 1, 0],
          [rx, y0, rz, 1, 1],
          [lx, y0, lz, 0, 1],
        ],
        this.renderer.layerOf(s.texture),
        1,
      );
    }
    const rainCount = this.rain ? this.buildRainVerts() : 0;
    this.renderer.render({
      camera: { eye: [p.x, p.eyeZ * UNIT, p.y], yaw: p.yaw, pitch: p.pitch },
      env: this.level.environment,
      time: this.time,
      rain: this.rain ? this.rainVerts : null,
      rainCount,
      dynamic: dyn,
    });
    this.frames++;
  }

  /** A door panel face on the cell edge towards (sx, sy), facing out of the door cell. */
  private doorFace(d: DoorState, sx: number, sy: number, b: number, t: number, layer: number, light: number): void {
    const x = d.x;
    const y = d.y;
    let ax: number, az: number, bx: number, bz: number;
    if (sx === 1) [ax, az, bx, bz] = [x + 1, y + 1, x + 1, y];
    else if (sx === -1) [ax, az, bx, bz] = [x, y, x, y + 1];
    else if (sy === 1) [ax, az, bx, bz] = [x, y + 1, x + 1, y + 1];
    else [ax, az, bx, bz] = [x + 1, y, x, y];
    // The picture rides up with the door: its bottom edge stays on the door's bottom.
    const vb = 1;
    const vt = 1 - (t - b);
    this.dynamic.quad(
      [
        [ax, t, az, 0, vt],
        [bx, t, bz, 1, vt],
        [bx, b, bz, 1, vb],
        [ax, b, az, 0, vb],
      ],
      layer,
      light * (sx !== 0 ? 0.84 : 1),
    );
  }

  // ------------------------------------------------------------ reading

  state(): GameState {
    const p = this.player;
    const f = bandAt(this.level, p.z + 1);
    return {
      x: p.x,
      y: p.y,
      z: p.z,
      floor: f,
      floorName: this.level.floors[f].name,
      yaw: (((p.yaw * 180) / Math.PI) % 360 + 360) % 360,
      pitch: p.pitch,
      onGround: p.onGround,
      paused: this.paused,
      rain: this.rain,
      rainDrops: this.rain ? this.rainPos.reduce((n, v, i) => (i % 4 === 3 && v > 0 ? n + 1 : n), 0) : 0,
      preset: this.renderer.preset,
      quads: this.renderer.quads,
      doors: this.doors.map((d) => ({ x: d.x, y: d.y, floor: d.floor, open: d.open })),
      frames: this.frames,
    };
  }
}
