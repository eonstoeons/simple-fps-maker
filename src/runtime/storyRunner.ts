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
import { flagName } from '../project/dialogue';
import type { Cutscene, CutsceneStep, EventAction, GameEvent, TriggerKind } from '../project/story';

export interface StoryHost {
  /** The player's position and the index of the floor they are on. */
  playerAt(): { x: number; y: number; floor: number };
  /** The other players in a co-op game (and bots), the same way: anyone walking into an area sets off its events. */
  othersAt?(): { x: number; y: number; floor: number }[];
  /** Floor index of a floor id (-1 if unknown). */
  floorIndex(id: string): number;
  enemiesLeft(): number;
  /** Do one action now (doors, objects, messages, sounds, story sequences…). */
  act(a: EventAction): void;
  /** Where the camera is now (when a cutscene starts). */
  camera(): Cam;
  /** Eye height (world units) for a camera standing at (x, y) on a floor. */
  eyeAt(floor: number, x: number, y: number): number;
  /** Start an enemy walking somewhere (cutscene "walk"); one still walking goes there next (a walk in legs). */
  walk(thing: string, x: number, y: number): void;
  /** Is a dialogue being said (a cutscene's dialogue step waits for it)? */
  talking(): boolean;
  /**
   * A skipped cutscene's dialogue: it is not shown, but its lines still set their flags and do their actions.
   * `started`: the cutscene was waiting for it (it is being said, or waits behind another dialogue).
   * Returns 'question' if it stopped at a question, on screen, or 'behind' if another dialogue is said first (nothing
   * done yet): the cutscene's rest waits. Anything else ('done', or nothing): it has gone through.
   */
  stopTalk(id: string, started: boolean): unknown;
  /** The cutscene ended (watched or skipped, the same): walks not finished yet end where they lead; none goes on after it. */
  walksDone?(skipped: boolean): void;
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

/** Flag events inside flag events, at most this deep; and at most this many flag events in one game step. */
const FLAG_DEPTH = 16;
const FLAG_RUNS = 200;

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
  /** "Every enemy is defeated" goes off when the last enemy falls, or at the start on a map with none (the map checker warns). */
  private wasAllKilled = false;
  private running: Running | null = null;
  /**
   * A skipped cutscene's steps after a question still on screen (or a dialogue said before its own): they go on,
   * skipped, once it is over, so they happen with the player's answer.
   */
  private held: { scene: Cutscene; i: number } | null = null;
  /** Actions waiting until a cutscene ends (an event fired during one). */
  private queue: EventAction[] = [];
  /** Flag events that turn each other on: how deep they are now, how many ran this step, and the flags left for the next step. */
  private flagDepth = 0;
  private flagRuns = 0;
  private flagsLater: string[] = [];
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
    this.held = null;
    this.queue = [];
    this.flagDepth = 0;
    this.flagRuns = 0;
    this.flagsLater = [];
    this.count = 0;
  }

  /** CKRT (Persistent World Respawn): event `id` can go off again (an arena that shut the player in, opened as they came back). */
  rearm(id: string): void {
    this.fired.delete(id);
    this.inside.delete(id);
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
    if (kind === 'flag') {
      // Flag events that turn each other on go round a few times at once at most; the rest waits for the next step (never a crash).
      if (this.flagDepth >= FLAG_DEPTH || this.flagRuns >= FLAG_RUNS) {
        if (ref.flag && !this.flagsLater.includes(ref.flag)) this.flagsLater.push(ref.flag);
        return;
      }
      this.flagDepth++;
      this.flagRuns++;
      try {
        this.notifyNow(kind, ref);
      } finally {
        this.flagDepth--;
      }
      return;
    }
    this.notifyNow(kind, ref);
  }

  private notifyNow(
    kind: Exclude<TriggerKind, 'start' | 'enter' | 'all_killed' | 'time'>,
    ref: { thing?: string; door?: { floor: string; x: number; y: number }; flag?: string },
  ): void {
    for (const e of this.events) {
      const t = e.trigger;
      if (t.kind !== kind) continue;
      if (kind === 'flag') {
        if (!t.flag || !ref.flag || flagName(t.flag) !== flagName(ref.flag)) continue;
      } else if (kind === 'door') {
        if (!t.door || !ref.door || t.door.floor !== ref.door.floor || t.door.x !== ref.door.x || t.door.y !== ref.door.y) continue;
      } else if (t.thing && t.thing !== ref.thing) continue;
      this.fire(e);
    }
  }

  /** One game step (not during cutscenes: then `tickCutscene` runs instead). */
  tick(dt: number): void {
    this.time += dt;
    this.flagRuns = 0;
    // A skipped cutscene's rest goes on once its question is answered (or the dialogue said first is over).
    if (this.held && !this.host.talking()) {
      const h = this.held;
      this.held = null;
      this.skipFrom(h.scene, h.i, -1);
    }
    const p = this.host.playerAt();
    const others = this.host.othersAt?.() ?? [];
    for (const e of this.events) {
      const t = e.trigger;
      if (t.kind === 'time') {
        if ((t.seconds ?? 0) <= this.time && !this.fired.has(e.id)) {
          this.fire(e);
          this.fired.add(e.id); // a timer goes off once even when the event repeats
        }
      } else if (t.kind === 'enter' && t.area) {
        const a = t.area;
        const f = this.host.floorIndex(a.floor);
        const isIn = (q: { x: number; y: number; floor: number }) => f === q.floor && q.x >= a.x && q.y >= a.y && q.x < a.x + a.w && q.y < a.y + a.h;
        // Someone is in the area (it goes off when the first one walks in).
        const inside = isIn(p) || others.some(isIn);
        if (inside && !this.inside.has(e.id)) {
          this.inside.add(e.id);
          this.fire(e);
        } else if (!inside) this.inside.delete(e.id);
      }
    }
    const allKilled = this.host.enemiesLeft() === 0;
    if (allKilled && !this.wasAllKilled) for (const e of this.events) if (e.trigger.kind === 'all_killed') this.fire(e);
    this.wasAllKilled = allKilled;
    this.flagsAfter();
  }

  /**
   * Flag events put off before (flags that turn each other on) go on now, with the turns this step has left.
   * Those it has no turns for go first next step, ahead of what this step put off: a loop never starves the others.
   */
  private flagsAfter(): void {
    const later = this.flagsLater;
    this.flagsLater = [];
    for (let i = 0; i < later.length; i++) {
      if (this.flagRuns >= FLAG_RUNS) {
        this.flagsLater = [...new Set([...later.slice(i), ...this.flagsLater])];
        return;
      }
      this.notify('flag', { flag: later[i] });
    }
  }

  private fire(e: GameEvent): void {
    if (e.once && this.fired.has(e.id)) return;
    this.fired.add(e.id);
    this.count++;
    // "End the map" comes last: what follows it still happens first (a cutscene after it plays, then the map ends).
    const actions = [...e.actions.filter((a) => a.do !== 'end'), ...e.actions.filter((a) => a.do === 'end')];
    for (const a of actions) {
      if (this.busy && a.do !== 'cutscene') this.queue.push(a);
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

  /** A cutscene is playing, or a skipped one's rest waits for a question to be answered: what comes after waits too. */
  get busy(): boolean {
    return this.running !== null || this.held !== null;
  }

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
    if (this.busy) {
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
    this.flagRuns = 0;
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
    this.running = null;
    this.skipFrom(r.scene, r.i, r.i);
  }

  /**
   * A skipped cutscene's steps from `from` on (`waitedOn`: the step it was waiting on, if any). Its dialogues are not
   * shown, but their lines still set flags and do their actions. Only the player answers a question: the steps after
   * one wait (`held`) until it is answered, and then happen with the answer, as when watched.
   */
  private skipFrom(scene: Cutscene, from: number, waitedOn: number): void {
    for (let i = from; i < scene.steps.length; i++) {
      const s = scene.steps[i];
      if (s.do === 'camera' || s.do === 'wait' || s.do === 'fade' || s.do === 'text' || s.do === 'cutscene') continue;
      if (s.do === 'dialogue') {
        const left = this.host.stopTalk(s.id, i === waitedOn);
        if (left === 'question' || left === 'behind') {
          this.held = { scene, i: left === 'question' ? i + 1 : i };
          this.host.walksDone?.(true);
          return;
        }
      } else if (s.do === 'walk') {
        // A walk in legs (round a wall) goes leg by leg, as when watched: the host walks them in turn when it ends.
        this.host.walk(s.thing, s.x, s.y);
      } else this.host.act(s as EventAction);
    }
    this.end(true);
  }

  private end(skipped = false): void {
    this.running = null;
    this.host.walksDone?.(skipped);
    // Actions that waited for the cutscene run now, until one starts another cutscene: the rest wait for that one.
    while (this.queue.length && !this.running) this.run(this.queue.shift()!);
  }
}
