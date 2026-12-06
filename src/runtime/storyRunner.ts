/**
 * Runs a map's events and cutscenes inside the game.
 *
 * Events: the game tells the runner what happened (an object used, a door
 * opened, an enemy defeated…) and the runner checks the time, areas and
 * "every enemy defeated" itself each step. Matching events run their actions
 * through the host, which owns the world.
 *
 * Cutscenes: steps run one after another. Camera moves, waits, fades and
 * captions take time; everything else happens at once. While a cutscene runs
 * the player cannot move and the host draws from the cutscene's camera.
 */
import type { Cutscene, CutsceneStep, EventAction, GameEvent, TriggerKind } from '../project/story';

export interface StoryHost {
  /** The player's position and the index of the floor they are on. */
  playerAt(): { x: number; y: number; floor: number };
  /** Floor index of a floor id (-1 if unknown). */
  floorIndex(id: string): number;
  enemiesLeft(): number;
  /** Do one action now (doors, objects, messages, sounds, story sequences…). */
  act(a: EventAction): void;
  /** Where the camera is now (when a cutscene starts). */
  camera(): Cam;
  /** Eye height (world units) for a camera standing at (x, y) on a floor. */
  eyeAt(floor: number, x: number, y: number): number;
  /** Start an enemy walking somewhere (cutscene "walk"). */
  walk(thing: string, x: number, y: number): void;
  /** Is a dialogue being said (a cutscene's dialogue step waits for it)? */
  talking(): boolean;
  /** Stop the dialogues (a cutscene was skipped). */
  stopTalk(): void;
}

export interface Cam {
  x: number;
  y: number;
  /** World units (already scaled), as the renderer wants it. */
  z: number;
  yaw: number;
  pitch: number;
}

export interface CutsceneView {
  /** Camera to draw from. */
  cam: Cam;
  /** 0 = clear, 1 = black. */
  fade: number;
  caption: string | null;
  skippable: boolean;
  name: string;
}

interface Running {
  scene: Cutscene;
  i: number;
  /** Seconds into the current step. */
  t: number;
  cam: Cam;
  from: Cam;
  to: Cam | null;
  fade: number;
  fadeFrom: number;
  caption: string | null;
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
/** Turn the short way round. */
const lerpAngle = (a: number, b: number, t: number) => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
};

export class StoryRunner {
  /** Events that only happen once and have happened. */
  readonly fired = new Set<string>();
  /** Area events whose area the player is in. */
  private inside = new Set<string>();
  private time = 0;
  private wasAllKilled = false;
  private running: Running | null = null;
  /** Actions waiting until a cutscene ends (an event fired during one). */
  private queue: EventAction[] = [];
  /** How many events have run (for tests). */
  count = 0;

  constructor(
    private host: StoryHost,
    private events: readonly GameEvent[],
    private cutscenes: readonly Cutscene[],
  ) {}

  reset(): void {
    this.fired.clear();
    this.inside.clear();
    this.time = 0;
    this.wasAllKilled = false;
    this.running = null;
    this.queue = [];
    this.count = 0;
  }

  /** What a quick save keeps: the events that have happened, timers and areas. */
  save(): { fired: string[]; inside: string[]; time: number; allKilled: boolean } {
    return { fired: [...this.fired], inside: [...this.inside], time: this.time, allKilled: this.wasAllKilled };
  }

  load(s: { fired: string[]; inside: string[]; time: number; allKilled: boolean }): void {
    this.reset();
    for (const id of s.fired) this.fired.add(id);
    for (const id of s.inside) this.inside.add(id);
    this.time = s.time;
    this.wasAllKilled = s.allKilled;
  }

  /** The map has started (after its intro). */
  start(): void {
    for (const e of this.events) if (e.trigger.kind === 'start') this.fire(e);
  }

  /** Something happened in the game. */
  notify(
    kind: Exclude<TriggerKind, 'start' | 'enter' | 'all_killed' | 'time'>,
    ref: { thing?: string; door?: { floor: string; x: number; y: number }; flag?: string },
  ): void {
    for (const e of this.events) {
      const t = e.trigger;
      if (t.kind !== kind) continue;
      if (kind === 'flag') {
        if (!t.flag || t.flag !== ref.flag) continue;
      } else if (kind === 'door') {
        if (!t.door || !ref.door || t.door.floor !== ref.door.floor || t.door.x !== ref.door.x || t.door.y !== ref.door.y) continue;
      } else if (t.thing && t.thing !== ref.thing) continue;
      this.fire(e);
    }
  }

  /** One game step (not during cutscenes: then `tickCutscene` runs instead). */
  tick(dt: number): void {
    this.time += dt;
    const p = this.host.playerAt();
    for (const e of this.events) {
      const t = e.trigger;
      if (t.kind === 'time') {
        if ((t.seconds ?? 0) <= this.time && !this.fired.has(e.id)) {
          this.fire(e);
          this.fired.add(e.id); // a timer goes off once even when the event repeats
        }
      } else if (t.kind === 'enter' && t.area) {
        const a = t.area;
        const inside = this.host.floorIndex(a.floor) === p.floor && p.x >= a.x && p.y >= a.y && p.x < a.x + a.w && p.y < a.y + a.h;
        if (inside && !this.inside.has(e.id)) {
          this.inside.add(e.id);
          this.fire(e);
        } else if (!inside) this.inside.delete(e.id);
      }
    }
    const allKilled = this.host.enemiesLeft() === 0;
    if (allKilled && !this.wasAllKilled) for (const e of this.events) if (e.trigger.kind === 'all_killed') this.fire(e);
    this.wasAllKilled = allKilled;
  }

  private fire(e: GameEvent): void {
    if (e.once && this.fired.has(e.id)) return;
    this.fired.add(e.id);
    this.count++;
    for (const a of e.actions) {
      if (this.running && a.do !== 'cutscene') this.queue.push(a);
      else this.run(a);
    }
  }

  private run(a: EventAction): void {
    if (a.do === 'cutscene') {
      const scene = this.cutscenes.find((c) => c.id === a.id);
      if (scene) this.play(scene);
      return;
    }
    this.host.act(a);
  }

  // ------------------------------------------------------------ cutscenes

  get cutscene(): CutsceneView | null {
    const r = this.running;
    if (!r) return null;
    return { cam: r.cam, fade: r.fade, caption: r.caption, skippable: r.scene.skippable, name: r.scene.name };
  }

  /** Start a cutscene by id (from an event, or the editor's preview). */
  playById(id: string): boolean {
    const scene = this.cutscenes.find((c) => c.id === id);
    if (!scene) return false;
    this.play(scene);
    return true;
  }

  private play(scene: Cutscene): void {
    if (this.running) {
      // One at a time: a cutscene started during another waits for it.
      this.queue.push({ do: 'cutscene', id: scene.id });
      return;
    }
    const cam = this.host.camera();
    this.running = { scene, i: 0, t: 0, cam: { ...cam }, from: { ...cam }, to: null, fade: 0, fadeFrom: 0, caption: null };
    this.enter();
  }

  /** Begin the current step; instant steps run and move on. */
  private enter(): void {
    const r = this.running;
    while (r && this.running === r && r.i < r.scene.steps.length) {
      const s = r.scene.steps[r.i];
      r.t = 0;
      if (s.do === 'camera') {
        const f = this.host.floorIndex(s.floor);
        r.from = { ...r.cam };
        r.to = {
          x: s.x,
          y: s.y,
          z: this.host.eyeAt(f < 0 ? 0 : f, s.x, s.y),
          yaw: (s.angle * Math.PI) / 180,
          pitch: (s.pitch * Math.PI) / 180,
        };
        if (s.seconds <= 0) {
          r.cam = { ...r.to };
          r.i++;
          continue;
        }
        return;
      }
      if (s.do === 'fade') {
        r.fadeFrom = r.fade;
        if (s.seconds <= 0) {
          r.fade = s.out ? 1 : 0;
          r.i++;
          continue;
        }
        return;
      }
      if (s.do === 'wait') {
        if (s.seconds <= 0) {
          r.i++;
          continue;
        }
        return;
      }
      if (s.do === 'text') {
        r.caption = s.text;
        return;
      }
      if (s.do === 'dialogue') {
        // The cutscene waits until the dialogue is over.
        this.host.act(s);
        if (this.host.talking()) return;
        r.i++;
        continue;
      }
      if (s.do === 'walk') this.host.walk(s.thing, s.x, s.y);
      else if (s.do === 'cutscene') this.queue.push(s);
      else this.host.act(s as EventAction);
      r.i++;
    }
    if (r && this.running === r && r.i >= r.scene.steps.length) this.end();
  }

  /** Advance the cutscene by dt seconds. */
  tickCutscene(dt: number): void {
    const r = this.running;
    if (!r) return;
    r.t += dt;
    const s = r.scene.steps[r.i] as CutsceneStep | undefined;
    if (!s) return this.end();
    let done = false;
    if (s.do === 'camera' && r.to) {
      const k = smooth(Math.min(1, r.t / s.seconds));
      r.cam = {
        x: lerp(r.from.x, r.to.x, k),
        y: lerp(r.from.y, r.to.y, k),
        z: lerp(r.from.z, r.to.z, k),
        yaw: lerpAngle(r.from.yaw, r.to.yaw, k),
        pitch: lerp(r.from.pitch, r.to.pitch, k),
      };
      done = r.t >= s.seconds;
    } else if (s.do === 'fade') {
      r.fade = lerp(r.fadeFrom, s.out ? 1 : 0, Math.min(1, r.t / s.seconds));
      done = r.t >= s.seconds;
    } else if (s.do === 'wait') done = r.t >= s.seconds;
    else if (s.do === 'dialogue') done = !this.host.talking();
    else if (s.do === 'text') {
      done = r.t >= s.seconds;
      if (done) r.caption = null;
    } else done = true;
    if (done) {
      r.i++;
      this.enter();
    }
  }

  /** Jump to the end: every remaining action still happens, so the map is left as the cutscene would leave it. */
  skip(): void {
    const r = this.running;
    if (!r || !r.scene.skippable) return;
    if (r.scene.steps[r.i]?.do === 'dialogue') this.host.stopTalk();
    for (let i = r.i; i < r.scene.steps.length; i++) {
      const s = r.scene.steps[i];
      if (s.do === 'camera' || s.do === 'wait' || s.do === 'fade' || s.do === 'text' || s.do === 'dialogue') continue;
      if (s.do === 'walk') this.host.walk(s.thing, s.x, s.y);
      else if (s.do === 'cutscene') continue;
      else this.host.act(s as EventAction);
    }
    this.end();
  }

  private end(): void {
    this.running = null;
    // Actions that waited for the cutscene run now (another cutscene may start).
    const waiting = this.queue;
    this.queue = [];
    for (const a of waiting) this.run(a);
  }
}
