/**
 * The game: runs one map of a project. It only reads the project; the editor
 * hands it a copy when Play is pressed, so the playtest is the real game.
 *
 * The simulation runs in fixed steps of 1/60 s, separate from drawing, so it
 * behaves the same on every computer (and tests can run it without waiting).
 */
import { SPRITE_UNITS, VIEW_BASE, WEAPON_FRAMES } from '../assets/builtin';
import { findPlayerStart } from '../project/maps';
import { doorAxis } from '../project/ops';
import { SPAN_SKY, bandAt, buildSpace, columnIndex, spanAt, standHeight, type Space } from '../project/space';
import { WEAPON_IDS, thingInfo, type WeaponId } from '../project/things';
import { MAX_STEP_UP, PLAYER_HEIGHT, type Level, type ThingType } from '../project/types';
import { MeshBuilder, UNIT, buildMapMesh } from './mesh';
import { EYE_HEIGHT, Mover, RUN_SPEED, WALK_SPEED, type Blocker, type PlayerState } from './player';
import { Renderer, type OverlayItem, type Preset } from './renderer';
import { Sounds, type SoundId } from './sound';
import { loadGameImages, loadWeaponImages } from './textures';
import { SWITCH_TIME, WEAPONS, type WeaponDef } from './weapons';

const TICK = 1 / 60;
const RAIN_DROPS = 1400;
const TURN_SPEED = 2.4; // radians per second for keyboard turning
const DOOR_SPEED = 1.6; // fraction of the door per second
const DOOR_WAIT = 4; // seconds a door stays open
const MAX_HEALTH = 100;
const HEALTH_PACK = 25;
const ARMOR_VEST = 100;
/** How close (map units) the player must come to collect a pickup. */
const PICKUP_REACH = 0.55;
const PUFF_TIME = 0.3;
const BOOM_TIME = 0.6;
const START_WEAPONS: readonly WeaponId[] = ['knife', 'pistol'];

export interface Controls {
  /** −1 … 1: backwards / forwards. */
  forward: number;
  /** −1 … 1: left / right. */
  strafe: number;
  /** −1 … 1: turn left / right (keyboard). */
  turn: number;
  run: boolean;
  /** Fire held down. */
  fire: boolean;
}

/** One-off actions (pressed, not held), for simulate() and tests. */
export interface Actions {
  use?: boolean;
  jump?: boolean;
  reload?: boolean;
  /** Switch to this weapon if the player has it. */
  weapon?: WeaponId;
  /** Next (1) or previous (−1) weapon the player has. */
  cycle?: 1 | -1;
  lookX?: number;
  lookY?: number;
}

/** What the on-screen display shows. */
export interface Hud {
  floorName: string;
  prompt: string | null;
  health: number;
  armor: number;
  weapon: WeaponId;
  weaponName: string;
  /** Rounds in the magazine, or null for the knife. */
  ammo: number | null;
  magazine: number;
  reloading: boolean;
  owned: WeaponId[];
  dead: boolean;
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

interface Pickup {
  id: string;
  type: ThingType;
  x: number;
  y: number;
  /** Floor height under it, in height steps. */
  z: number;
  sprite: string;
  light: number;
  taken: boolean;
}

/** A bullet puff or an explosion, in world units (y up). */
interface Effect {
  kind: 'puff' | 'boom';
  x: number;
  y: number;
  z: number;
  age: number;
}

interface Rocket {
  x: number;
  y: number;
  /** Height in height steps. */
  z: number;
  /** Map units per second (vz in height steps per second). */
  vx: number;
  vy: number;
  vz: number;
  age: number;
}

/** Where a shot or a rocket stopped. */
export interface Hit {
  x: number;
  y: number;
  /** Height in height steps. */
  z: number;
  /** Distance travelled, map units. */
  dist: number;
  /** It flew out into the open sky (no puff). */
  sky: boolean;
}

export interface GameOptions {
  preset: Preset;
  /** null: follow the map's setting. */
  rain: boolean | null;
  /** The creator's "Players can jump" setting. */
  allowJump?: boolean;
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
  eyeZ: number;
  vz: number;
  allowJump: boolean;
  health: number;
  armor: number;
  dead: boolean;
  weapon: WeaponId;
  owned: WeaponId[];
  ammo: number | null;
  reloading: boolean;
  switching: boolean;
  shots: number;
  lastHit: Hit | null;
  puffs: number;
  explosions: number;
  rockets: number;
  pickups: { type: ThingType; x: number; y: number; taken: boolean }[];
  /** The weapon picture drawn last frame, e.g. "pistol/fire1" (null when none). */
  viewFrame: string | null;
}

export class Game {
  readonly space: Space;
  readonly renderer: Renderer;
  readonly player: PlayerState;
  private mover: Mover;
  private doors: DoorState[] = [];
  private sprites: Sprite[] = [];
  private pickups: Pickup[] = [];
  private effects: Effect[] = [];
  private rockets: Rocket[] = [];
  private dynamic = new MeshBuilder(64);
  private blockers: Blocker[] = [];
  readonly controls: Controls = { forward: 0, strafe: 0, turn: 0, run: false, fire: false };
  private look = { x: 0, y: 0 };
  private useQueued = false;
  private jumpQueued = false;
  private reloadQueued = false;
  readonly allowJump: boolean;
  // Player condition and weapons.
  health = MAX_HEALTH;
  armor = 0;
  dead = false;
  weapon: WeaponId = 'pistol';
  private owned = new Set<WeaponId>(START_WEAPONS);
  private ammo = {} as Record<WeaponId, number>;
  private cooldown = 0;
  private reloadLeft = 0;
  private switchTo: WeaponId | null = null;
  /** 0 = weapon up, 1 = fully lowered (while switching). */
  private lowered = 0;
  private anim: { frames: readonly [string, number][]; i: number; t: number } | null = null;
  private spin = 0;
  private flash = 0;
  private bob = { phase: 0, amount: 0 };
  private shots = 0;
  private lastHit: Hit | null = null;
  private viewFrame: string | null = null;
  private raf = 0;
  private last = 0;
  /** Real time not yet turned into game steps. */
  acc = 0;
  time = 0;
  frames = 0;
  paused = false;
  /** For tests: game time only moves through simulate(); the picture keeps being drawn. */
  timeHeld = false;
  rain: boolean;
  private rainPos = new Float32Array(RAIN_DROPS * 4); // x, y, z, speed (world units)
  private rainVerts = new Float32Array(RAIN_DROPS * 8);
  private rainCount = 0;
  private audio: { ctx: AudioContext; gain: GainNode } | null = null;
  private sounds: Sounds | null = null;
  /** Called with short messages for the player (locked doors, pickups). */
  onMessage: (text: string) => void = () => {};
  /** Called when something the HUD shows changes (floor, prompts, health, ammo). */
  onHud: (hud: Hud) => void = () => {};
  /** Called when the player picks something up or gets hurt (for a screen flash). */
  onFlash: (kind: 'pickup' | 'hurt') => void = () => {};
  private hudKey = '';

  private constructor(
    readonly canvas: HTMLCanvasElement,
    readonly level: Level,
    renderer: Renderer,
    options: GameOptions,
  ) {
    this.renderer = renderer;
    this.allowJump = options.allowJump ?? true;
    this.space = buildSpace(level);
    this.mover = new Mover(this.space, () => this.blockers);
    this.rain = options.rain ?? level.environment.rain;
    renderer.setPreset(options.preset);
    const mesh = new MeshBuilder(8192);
    buildMapMesh(this.space, renderer.layerOf, mesh);
    renderer.setStaticMesh(mesh);
    this.collectDoors();
    this.collectPickups();
    this.player = { x: 0, y: 0, z: 0, vz: 0, yaw: 0, pitch: 0, onGround: true, eyeZ: 0 };
    this.restart();
  }

  /** Make a game for one map. Throws a plain-language Error if it cannot run. */
  static async create(canvas: HTMLCanvasElement, level: Level, options: GameOptions): Promise<Game> {
    if (!findPlayerStart(level)) throw new Error('This map has no player start. Place one with the Player Start tool (P).');
    const renderer = new Renderer(canvas);
    const [images, weapons] = await Promise.all([loadGameImages(), loadWeaponImages()]);
    renderer.setTextures(images);
    renderer.setOverlayImages(weapons);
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

  private collectPickups(): void {
    this.level.floors.forEach((floor, f) => {
      for (const t of floor.things) {
        if (t.type === 'player_start') continue;
        const cell = floor.cells[Math.floor(t.y) * floor.width + Math.floor(t.x)];
        this.pickups.push({
          id: t.id,
          type: t.type,
          x: t.x,
          y: t.y,
          z: standHeight(this.space, f, t.x, t.y),
          sprite: thingInfo(t.type).sprite,
          light: cell ? cell.light / 100 : 1,
          taken: false,
        });
      }
    });
  }

  private updateBlockers(): void {
    this.blockers = this.doors.map((d) => ({ column: d.column, bottom: d.bottom + d.open * (d.top - d.bottom), top: d.top }));
  }

  /** Back to the player start with every door closed, every pickup back and the starting weapons. */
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
    for (const pk of this.pickups) pk.taken = false;
    this.effects = [];
    this.rockets = [];
    this.health = MAX_HEALTH;
    this.armor = 0;
    this.dead = false;
    this.owned = new Set(START_WEAPONS);
    for (const w of WEAPON_IDS) this.ammo[w] = WEAPONS[w].magazine;
    this.weapon = 'pistol';
    this.cooldown = 0;
    this.reloadLeft = 0;
    this.switchTo = null;
    this.lowered = 0;
    this.anim = null;
    this.spin = 0;
    this.flash = 0;
    this.controls.fire = false;
    this.jumpQueued = false;
    this.reloadQueued = false;
    this.updateHud();
  }

  // ------------------------------------------------------------ control

  start(): void {
    if (this.raf) return;
    this.last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      if (!this.paused && !this.timeHeld) {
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
    this.sounds = null;
    this.renderer.dispose();
  }

  setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.controls.fire = false;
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

  jump(): void {
    if (this.allowJump) this.jumpQueued = true;
  }

  reload(): void {
    this.reloadQueued = true;
  }

  /** Switch to a weapon the player has. Returns false if they do not have it. */
  selectWeapon(w: WeaponId): boolean {
    if (!this.owned.has(w) || this.dead) return false;
    if (w === (this.switchTo ?? this.weapon)) return true;
    this.switchTo = w;
    this.reloadLeft = 0;
    this.anim = null;
    return true;
  }

  /** Next (1) or previous (−1) weapon the player has, in slot order. */
  cycleWeapon(dir: 1 | -1): void {
    const owned = WEAPON_IDS.filter((w) => this.owned.has(w));
    const cur = owned.indexOf(this.switchTo ?? this.weapon);
    this.selectWeapon(owned[(cur + dir + owned.length) % owned.length]);
  }

  /** Give a weapon (tests and the debug panel). */
  giveWeapon(w: WeaponId): void {
    this.owned.add(w);
    this.ammo[w] = WEAPONS[w].magazine;
  }

  /** Set health and armor directly (tests and the debug panel). */
  setCondition(health: number, armor?: number): void {
    this.health = Math.max(0, Math.min(MAX_HEALTH, Math.round(health)));
    if (armor !== undefined) this.armor = Math.max(0, Math.min(100, Math.round(armor)));
    this.dead = this.health <= 0;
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
  simulate(input: Partial<Controls> & Actions, seconds: number): void {
    const { use, jump, reload, weapon, cycle, lookX, lookY, ...held } = input;
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, run: false, fire: false }, held);
    if (use) this.use();
    if (jump) this.jump();
    if (reload) this.reload();
    if (weapon) this.selectWeapon(weapon);
    if (cycle) this.cycleWeapon(cycle);
    if (lookX || lookY) this.addLook(lookX ?? 0, lookY ?? 0);
    const n = Math.round(seconds / TICK);
    for (let i = 0; i < n; i++) this.tick(TICK);
    Object.assign(this.controls, { forward: 0, strafe: 0, turn: 0, run: false, fire: false });
    this.updateHud();
    this.draw();
  }

  private tick(dt: number): void {
    this.time += dt;
    const p = this.player;
    const c = this.controls;
    // Look.
    if (!this.dead) {
      p.yaw += this.look.x * 0.0026 + c.turn * TURN_SPEED * dt;
      p.pitch = Math.max(-1.15, Math.min(1.15, p.pitch - this.look.y * 0.0026));
    }
    this.look.x = 0;
    this.look.y = 0;
    // Jump.
    if (this.jumpQueued) {
      this.jumpQueued = false;
      if (this.allowJump && !this.dead) this.mover.jump(p);
    }
    // Move.
    const speed = this.dead ? 0 : (c.run ? RUN_SPEED : WALK_SPEED) * dt;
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
    if (this.dead) p.eyeZ = Math.max(p.z + 1.5, p.eyeZ - dt * 12);
    // The weapon bobs while walking.
    const walking = p.onGround && Math.hypot(dx, dy) > 0.001;
    this.bob.amount += ((walking ? 1 : 0) - this.bob.amount) * Math.min(1, dt * 8);
    if (walking) this.bob.phase += dt * (c.run ? 11 : 8);
    // Weapons, rockets, effects, pickups.
    if (!this.dead) this.tickWeapon(dt);
    this.tickRockets(dt);
    this.effects = this.effects.filter((e) => (e.age += dt) < (e.kind === 'puff' ? PUFF_TIME : BOOM_TIME));
    this.flash = Math.max(0, this.flash - dt * 9);
    if (!this.dead) this.collect();
    // Doors.
    if (this.useQueued) {
      this.useQueued = false;
      if (!this.dead) this.tryUse();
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
    const d = this.dead ? null : this.doorAhead();
    const prompt = d && d.open < 0.5 ? (d.key ? `Locked: needs the ${d.key} key` : 'Open the door') : null;
    const def = WEAPONS[this.weapon];
    const hud: Hud = {
      floorName: floor.name,
      prompt,
      health: this.health,
      armor: this.armor,
      weapon: this.weapon,
      weaponName: def.name,
      ammo: def.magazine ? this.ammo[this.weapon] : null,
      magazine: def.magazine,
      reloading: this.reloadLeft > 0,
      owned: WEAPON_IDS.filter((w) => this.owned.has(w)),
      dead: this.dead,
    };
    const key = JSON.stringify(hud);
    if (key !== this.hudKey) {
      this.hudKey = key;
      this.onHud(hud);
    }
  }

  // ------------------------------------------------------------ weapons

  private tickWeapon(dt: number): void {
    const c = this.controls;
    this.cooldown = Math.max(0, this.cooldown - dt);
    if (this.anim) {
      this.anim.t += dt;
      while (this.anim && this.anim.t >= this.anim.frames[this.anim.i][1]) {
        this.anim.t -= this.anim.frames[this.anim.i][1];
        this.anim.i++;
        if (this.anim.i >= this.anim.frames.length) this.anim = null;
      }
    }
    // Switching: lower the old weapon, then raise the new one.
    if (this.switchTo) {
      this.lowered = Math.min(1, this.lowered + dt / SWITCH_TIME);
      if (this.lowered >= 1) {
        this.weapon = this.switchTo;
        this.switchTo = null;
        this.spin = 0;
        this.play('switch');
      }
      return;
    }
    if (this.lowered > 0) {
      this.lowered = Math.max(0, this.lowered - dt / SWITCH_TIME);
      if (this.lowered > 0) return;
    }
    const def = WEAPONS[this.weapon];
    if (this.reloadLeft > 0) {
      this.reloadLeft -= dt;
      if (this.reloadLeft <= 0) {
        this.reloadLeft = 0;
        this.ammo[this.weapon] = def.magazine;
      }
      this.reloadQueued = false;
      return;
    }
    if (this.reloadQueued) {
      this.reloadQueued = false;
      this.startReload();
      if (this.reloadLeft > 0) return;
    }
    // An empty magazine reloads by itself once the last shot is done.
    if (def.magazine && this.ammo[this.weapon] === 0 && this.cooldown === 0) {
      this.startReload();
      return;
    }
    if (def.spinUp) {
      if (c.fire && this.spin === 0) this.play('spin');
      this.spin = c.fire ? Math.min(1, this.spin + dt / def.spinUp) : Math.max(0, this.spin - dt / (def.spinUp * 2));
      if (this.spin < 1) return;
    }
    if (c.fire && this.cooldown === 0) this.fire(def);
  }

  private startReload(): void {
    const def = WEAPONS[this.weapon];
    if (!def.magazine || this.ammo[this.weapon] >= def.magazine) return;
    this.reloadLeft = def.reload;
    this.anim = null;
    this.play('reload');
  }

  private fire(def: WeaponDef): void {
    if (def.magazine) this.ammo[def.id]--;
    this.cooldown = def.rate;
    this.anim = { frames: def.frames, i: 0, t: 0 };
    this.flash = Math.max(this.flash, def.flash);
    this.shots++;
    this.play(def.id);
    const p = this.player;
    const eye = { x: p.x, y: p.y, z: p.eyeZ };
    if (def.projectile) {
      const d = this.aim(p.yaw, p.pitch);
      // It leaves from just in front of the player, so it never starts inside a wall.
      this.rockets.push({
        x: eye.x + d.x * 0.3,
        y: eye.y + d.y * 0.3,
        z: eye.z - 0.6 + d.z * 0.3,
        vx: d.x * def.projectile.speed,
        vy: d.y * def.projectile.speed,
        vz: d.z * def.projectile.speed,
        age: 0,
      });
      return;
    }
    for (let i = 0; i < def.pellets; i++) {
      const yaw = p.yaw + (Math.random() * 2 - 1) * def.spread;
      const pitch = p.pitch + (Math.random() * 2 - 1) * def.spread * 0.6;
      const d = this.aim(yaw, pitch);
      const hit = this.trace(eye, d, def.range);
      if (!hit) continue;
      this.lastHit = hit;
      if (!hit.sky) this.addPuff(hit, d);
    }
  }

  /** Direction for a yaw and pitch, per map unit travelled (z in height steps). */
  private aim(yaw: number, pitch: number): { x: number; y: number; z: number } {
    const cp = Math.cos(pitch);
    return { x: Math.cos(yaw) * cp, y: Math.sin(yaw) * cp, z: Math.sin(pitch) / UNIT };
  }

  private addPuff(hit: Hit, d: { x: number; y: number; z: number }): void {
    // Step back towards the shooter so the puff sits in front of the surface.
    const back = 0.06;
    this.effects.push({ kind: 'puff', x: hit.x - d.x * back, y: hit.y - d.y * back, z: (hit.z - d.z * back) * UNIT, age: 0 });
  }

  /**
   * What is at a point: open air, solid (wall, floor, ceiling, door) or the open
   * sky above the top of the map. Height z in height steps.
   */
  private pointAt(x: number, y: number, z: number): 'open' | 'solid' | 'sky' {
    const s = this.space;
    const c = columnIndex(s, Math.floor(x), Math.floor(y));
    if (c < 0) return 'solid';
    const end = s.first[c] + s.count[c];
    for (let k = s.first[c]; k < end; k++) {
      if (z < s.bottom[k]) return 'solid';
      if (z < s.top[k]) {
        for (const bl of this.blockers) if (bl.column === c && z >= bl.bottom && z < bl.top) return 'solid';
        return 'open';
      }
    }
    const last = end - 1;
    return last >= s.first[c] && s.flags[last] & SPAN_SKY ? 'sky' : 'solid';
  }

  /** Follow a straight line until it hits something. Distances in map units. */
  trace(from: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }, range: number): Hit | null {
    const STEP = 0.03;
    const at = (t: number) => this.pointAt(from.x + d.x * t, from.y + d.y * t, from.z + d.z * t);
    let prev = 0;
    for (let t = STEP; t <= range; t += STEP) {
      const what = at(t);
      if (what === 'open') {
        prev = t;
        continue;
      }
      // Narrow down the exact surface between the last open point and here.
      let lo = prev;
      let hi = t;
      for (let i = 0; i < 10; i++) {
        const mid = (lo + hi) / 2;
        if (at(mid) === 'open') lo = mid;
        else hi = mid;
      }
      return { x: from.x + d.x * lo, y: from.y + d.y * lo, z: from.z + d.z * lo, dist: lo, sky: what === 'sky' };
    }
    return null;
  }

  private tickRockets(dt: number): void {
    const def = WEAPONS.rocket;
    const keep: Rocket[] = [];
    for (const r of this.rockets) {
      r.age += dt;
      const dist = Math.hypot(r.vx, r.vy, r.vz * UNIT) * dt;
      const steps = Math.max(1, Math.ceil(dist / 0.05));
      let gone = false;
      for (let i = 0; i < steps && !gone; i++) {
        const nx = r.x + (r.vx * dt) / steps;
        const ny = r.y + (r.vy * dt) / steps;
        const nz = r.z + (r.vz * dt) / steps;
        const what = this.pointAt(nx, ny, nz);
        if (what === 'open') {
          r.x = nx;
          r.y = ny;
          r.z = nz;
        } else {
          gone = true;
          if (what === 'solid') this.explode(r.x, r.y, r.z, def);
        }
      }
      if (!gone && r.age < 8) keep.push(r);
    }
    this.rockets = keep;
  }

  private explode(x: number, y: number, z: number, def: WeaponDef): void {
    this.effects.push({ kind: 'boom', x, y, z: z * UNIT, age: 0 });
    this.lastHit = { x, y, z, dist: 0, sky: false };
    this.play('explosion');
    const p = this.player;
    const r = def.projectile!.radius;
    // Distance to the middle of the player's body, in map units.
    const d = Math.hypot(p.x - x, p.y - y, (p.z + PLAYER_HEIGHT / 2 - z) * UNIT);
    this.flash = Math.max(this.flash, 1.4 * Math.max(0, 1 - d / 8));
    if (d < r) {
      const k = 1 - d / r;
      // Your own rockets hurt you at half strength, and throw you upwards.
      this.damage(Math.round(def.damage * 0.5 * k));
      if (!this.dead) {
        p.vz = Math.max(p.vz, 46 * k);
        p.onGround = false;
      }
    }
  }

  /** Hurt the player. Armor soaks up a third of the damage while it lasts. */
  damage(amount: number): void {
    if (this.dead || amount <= 0) return;
    const soaked = Math.min(this.armor, Math.round(amount / 3));
    this.armor -= soaked;
    this.health = Math.max(0, this.health - (amount - soaked));
    this.play('hurt');
    this.onFlash('hurt');
    if (this.health <= 0) {
      this.dead = true;
      this.controls.fire = false;
    }
  }

  // ------------------------------------------------------------ pickups

  private collect(): void {
    const p = this.player;
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Math.hypot(pk.x - p.x, pk.y - p.y) > PICKUP_REACH) continue;
      if (pk.z < p.z - MAX_STEP_UP - 0.01 || pk.z > p.z + PLAYER_HEIGHT) continue;
      const info = thingInfo(pk.type);
      if (info.weapon) {
        const w = info.weapon;
        const isNew = !this.owned.has(w);
        this.owned.add(w);
        this.ammo[w] = WEAPONS[w].magazine;
        if (isNew) this.selectWeapon(w);
        this.onMessage(
          isNew ? `You got the ${WEAPONS[w].name.toLowerCase()}! Key ${WEAPONS[w].slot} selects it.` : `${WEAPONS[w].name}: magazine refilled.`,
        );
        this.play('pickup');
      } else if (pk.type === 'pickup_health') {
        if (this.health >= MAX_HEALTH) continue; // left for later
        const gain = Math.min(HEALTH_PACK, MAX_HEALTH - this.health);
        this.health += gain;
        this.onMessage(`Health pack: +${gain} health.`);
        this.play('health');
      } else if (pk.type === 'pickup_armor') {
        if (this.armor >= ARMOR_VEST) continue;
        this.armor = ARMOR_VEST;
        this.onMessage('Armor: 100.');
        this.play('armor');
      } else continue;
      pk.taken = true;
      this.onFlash('pickup');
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

  /** Start sound: rain and effects (browsers only allow sound after a click or key press). */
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
      this.sounds = new Sounds(ctx);
      this.updateAudio();
    } catch {
      this.audio = null;
    }
  }

  private play(id: SoundId): void {
    const a = this.audio;
    if (!a || !this.sounds) return;
    if (a.ctx.state === 'suspended') void a.ctx.resume();
    if (a.ctx.state !== 'closed') this.sounds.play(id);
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
    for (const s of this.sprites) this.billboard(s.x, s.y, s.z * UNIT, 0.9, s.texture, 1);
    for (const pk of this.pickups) if (!pk.taken) this.billboard(pk.x, pk.y, pk.z * UNIT, SPRITE_UNITS, pk.sprite, pk.light);
    for (const e of this.effects) {
      if (e.kind === 'puff') {
        const f = Math.min(3, Math.floor((e.age / PUFF_TIME) * 4));
        this.billboard(e.x, e.y, e.z - 0.14, 0.28, `fx_puff${f}`, 1.1);
      } else {
        const f = Math.min(5, Math.floor((e.age / BOOM_TIME) * 6));
        this.billboard(e.x, e.y, e.z - 0.8, 1.6, `fx_boom${f}`, 2.2);
      }
    }
    for (const r of this.rockets) this.billboard(r.x, r.y, r.z * UNIT - 0.12, 0.24, 'fx_rocket', 2.2);
    const rainCount = this.rain ? this.buildRainVerts() : 0;
    const overlay = this.weaponOverlay();
    this.renderer.render({
      camera: { eye: [p.x, p.eyeZ * UNIT, p.y], yaw: p.yaw, pitch: p.pitch },
      env: this.level.environment,
      time: this.time,
      rain: this.rain ? this.rainVerts : null,
      rainCount,
      dynamic: dyn,
      flash: this.flash,
      overlay: overlay ? { items: overlay, light: this.viewLight(), base: VIEW_BASE } : undefined,
    });
    this.frames++;
  }

  /** A flat picture standing at (x, y) with its bottom at height y0 (world units), always facing the camera. */
  private billboard(x: number, y: number, y0: number, size: number, texture: string, light: number): void {
    const yaw = this.player.yaw;
    const rx = -Math.sin(yaw) * (size / 2);
    const rz = Math.cos(yaw) * (size / 2);
    this.dynamic.quad(
      [
        [x - rx, y0 + size, y - rz, 0, 0],
        [x + rx, y0 + size, y + rz, 1, 0],
        [x + rx, y0, y + rz, 1, 1],
        [x - rx, y0, y - rz, 0, 1],
      ],
      this.renderer.layerOf(texture),
      light,
    );
  }

  /** The weapon picture for this frame, moved by walking, switching and reloading. */
  private weaponOverlay(): OverlayItem[] | null {
    this.viewFrame = null;
    if (this.dead) return null;
    const frames = WEAPON_FRAMES[this.weapon];
    if (!frames) return null;
    let name = 'idle';
    if (this.anim) name = this.anim.frames[this.anim.i][0];
    else if (this.weapon === 'minigun' && this.spin > 0 && this.spin < 1) name = Math.floor(this.time * 24) % 2 ? 'fire2' : 'idle';
    if (!frames[name]) name = 'idle';
    const f = frames[name];
    const b = this.bob;
    let dx = Math.sin(b.phase) * 9 * b.amount;
    let dy = Math.abs(Math.cos(b.phase)) * 7 * b.amount + this.lowered * 300;
    const def = WEAPONS[this.weapon];
    if (this.reloadLeft > 0 && def.reload > 0) {
      const t = 1 - this.reloadLeft / def.reload;
      dy += Math.sin(t * Math.PI) * 190;
      dx += Math.sin(t * Math.PI) * 30;
    }
    dy += Math.max(-10, Math.min(16, this.player.vz * 0.35));
    this.viewFrame = `${this.weapon}/${name}`;
    // Shrink towards the bottom centre of the screen, where the arms come in.
    const k = def.viewScale ?? 1;
    const bw = VIEW_BASE.w;
    const bh = VIEW_BASE.h;
    return [{ id: this.viewFrame, x: bw / 2 + (f.x - bw / 2) * k + dx, y: bh - (bh - f.y) * k + dy, w: f.w * k, h: f.h * k }];
  }

  /** How bright the weapon looks: the light where the player stands, plus muzzle flash. */
  private viewLight(): number {
    const p = this.player;
    const floor = this.level.floors[bandAt(this.level, p.z + 1)];
    const cell = floor.cells[Math.floor(p.y) * floor.width + Math.floor(p.x)];
    const cellLight = cell ? cell.light / 100 : 1;
    const ambient = (this.level.environment.ambientLight / 100) * 0.75;
    return Math.min(1.7, Math.max(ambient, cellLight) + this.flash * 0.6);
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
      eyeZ: p.eyeZ,
      vz: p.vz,
      allowJump: this.allowJump,
      health: this.health,
      armor: this.armor,
      dead: this.dead,
      weapon: this.weapon,
      owned: WEAPON_IDS.filter((w) => this.owned.has(w)),
      ammo: WEAPONS[this.weapon].magazine ? this.ammo[this.weapon] : null,
      reloading: this.reloadLeft > 0,
      switching: this.switchTo !== null || this.lowered > 0,
      shots: this.shots,
      lastHit: this.lastHit,
      puffs: this.effects.filter((e) => e.kind === 'puff').length,
      explosions: this.effects.filter((e) => e.kind === 'boom').length,
      rockets: this.rockets.length,
      pickups: this.pickups.map((pk) => ({ type: pk.type, x: pk.x, y: pk.y, taken: pk.taken })),
      viewFrame: this.viewFrame,
    };
  }
}
