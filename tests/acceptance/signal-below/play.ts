/**
 * Playing a map with the real player controls: W to walk, the arrow keys to turn, E to use, R to reload, the number
 * keys for weapons, the mouse to shoot (or Space in the alternative layout). The game is only READ to steer:
 * sfm.play.state() for where the player is, and a read-only route plan over sfm.getLevel()'s cells (A* on the grid).
 * Nothing here moves the player, opens a door or gives an item except through key presses and clicks.
 */
import { expect, type Page } from '@playwright/test';
import { note, shot } from './helpers';

export type S = NonNullable<Awaited<ReturnType<typeof readState>>>;

export async function readState(page: Page) {
  return page.evaluate(() => {
    const s = window.sfm.play.state();
    if (!s) return null;
    return {
      x: s.x,
      y: s.y,
      z: s.z,
      floor: s.floor,
      yaw: s.yaw,
      paused: s.paused,
      health: s.health,
      armor: s.armor,
      dead: s.dead,
      weapon: s.weapon,
      owned: s.owned,
      ammo: s.ammo,
      reserve: s.reserve,
      reloading: s.reloading,
      shots: s.shots,
      keys: s.keys,
      kills: s.kills,
      finished: s.finished,
      frames: s.frames,
      doors: s.doors,
      enemies: s.enemies.map((e) => ({ id: e.id, type: e.type, x: e.x, y: e.y, z: e.z, health: e.health, awake: e.awake, sees: e.sees, mode: e.mode, counts: e.counts })),
      pickups: s.pickups.filter((p) => p.taken).length,
      audio: { recent: s.audio.recent, music: s.audio.music, last: s.audio.last },
      story: { fired: s.story.fired, read: s.story.read, cutscene: s.story.cutscene, dialogue: s.story.dialogue, flags: s.story.flags, hidden: s.story.hidden },
      torch: s.torch,
    };
  });
}

type CellInfo = { walk: boolean; h: number; door: boolean; key: string | null };
export type FloorGrid = { w: number; h: number; elev: number; cells: CellInfo[]; id: string; name: string };

/** Read-only: the map's floors as a walking grid (walls, windows, holes, solid props and deep water are not walkable). */
export async function readGrid(page: Page): Promise<FloorGrid[]> {
  return page.evaluate(() => {
    const sfm = window.sfm;
    // A decoration blocks the way when its "Solid" is ticked (as the game's own bodies: runtime/game.ts ~1682).
    const wallMount = new Set(sfm.props().filter((p) => p.mount !== 'stand').map((p) => p.id));
    const lvl = sfm.getLevel()!;
    return lvl.floors.map((f) => {
      const block = new Set<number>();
      for (const t of f.things) {
        if (t.type === 'decoration' && t.props.solid === true && !wallMount.has(String(t.props.art))) block.add(Math.floor(t.y) * f.width + Math.floor(t.x));
        if (t.type === 'barrel' || t.type === 'computer') block.add(Math.floor(t.y) * f.width + Math.floor(t.x));
      }
      return {
        id: f.id,
        name: f.name,
        w: f.width,
        h: f.height,
        elev: f.elevation,
        cells: f.cells.map((c, i) => {
          const hurts = /lava|acid|slime/.test(c.floor) && c.hazard !== 'none';
          const deep = !!c.water && (c.water as { depth?: number }).depth !== undefined && ((c.water as { depth?: number }).depth ?? 0) > 2;
          return {
            walk: c.kind === 'floor' && !c.window && c.floor !== 'open' && !hurts && !deep && !block.has(i) && c.ceilingHeight - c.floorHeight >= 4,
            h: c.floorHeight,
            door: !!c.door,
            key: c.door?.key ?? null,
          };
        }),
      };
    });
  });
}

/** A* over one floor, 8 directions (no corner cutting), steps of at most 2. Returns cell centres, or null. */
export function route(g: FloorGrid, from: [number, number], to: [number, number], blocked = new Set<number>()): [number, number][] | null {
  const idx = (x: number, y: number) => y * g.w + x;
  const ok = (x: number, y: number) => x >= 0 && y >= 0 && x < g.w && y < g.h && g.cells[idx(x, y)].walk && !blocked.has(idx(x, y));
  const start = idx(from[0], from[1]);
  const goal = idx(to[0], to[1]);
  const near = (i: number) => {
    const x = i % g.w;
    const y = Math.floor(i / g.w);
    let n = 0;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ])
      if (!ok(x + dx, y + dy) && !g.cells[idx(x + dx, y + dy)]?.door) n++;
    return n;
  };
  const dist = new Map<number, number>([[start, 0]]);
  const prev = new Map<number, number>();
  const open: [number, number][] = [[0, start]];
  const hx = (i: number) => Math.hypot((i % g.w) - to[0], Math.floor(i / g.w) - to[1]);
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]);
    const [, cur] = open.shift()!;
    if (cur === goal) break;
    const cx = cur % g.w;
    const cy = Math.floor(cur / g.w);
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (!ok(nx, ny)) continue;
      if (dx && dy && (!ok(cx + dx, cy) || !ok(cx, cy + dy))) continue;
      const ni = idx(nx, ny);
      // Doors: go straight through them, never diagonally.
      if ((g.cells[ni].door || g.cells[cur].door) && dx && dy) continue;
      if (Math.abs(g.cells[ni].h - g.cells[cur].h) > 2) continue;
      const step = (dx && dy ? Math.SQRT2 : 1) + near(ni) * 0.6;
      const d = dist.get(cur)! + step;
      if (d < (dist.get(ni) ?? Infinity)) {
        dist.set(ni, d);
        prev.set(ni, cur);
        open.push([d + hx(ni), ni]);
      }
    }
  }
  if (!dist.has(goal)) return null;
  const cells: number[] = [];
  for (let i: number | undefined = goal; i !== undefined; i = prev.get(i)) cells.unshift(i);
  return cells.map((i) => [(i % g.w) + 0.5, Math.floor(i / g.w) + 0.5]);
}

const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

export class Pilot {
  /** Mouse (standard layout, needs the pointer locked) or Space (alternative layout) to shoot. */
  fireBy: 'mouse' | 'space' = 'mouse';
  /** Side-step while shooting and back off from enemies at arm's length (a fight() option). */
  strafe = false;
  /** yaw (degrees) of walking along +x. */
  yaw0 = 0;
  /** +1: the angle grows turning towards +y. */
  sign = 1;
  log: string[] = [];
  blockedCells = new Map<number, Set<number>>();
  answers: number[] = [];
  said: string[] = [];
  onDialogue?: (s: S) => Promise<void>;

  constructor(
    readonly page: Page,
    public grid: FloorGrid[],
  ) {}

  /** The run log's prefix (the spec's number). */
  tagName = '05';
  say(line: string) {
    this.log.push(line);
    note(`${this.tagName}: ${line}`);
  }

  state = async (): Promise<S> => {
    const s = await readState(this.page);
    expect(s, 'a game is running').toBeTruthy();
    return s!;
  };

  heading(s: S) {
    return this.yaw0 + this.sign * s.yaw;
  }

  /** Learn which way the yaw goes from one real step forward and one turn (both with keys). */
  async calibrate(): Promise<void> {
    const a = await this.state();
    await this.page.keyboard.down('KeyW');
    await this.page.waitForTimeout(350);
    await this.page.keyboard.up('KeyW');
    await this.page.waitForTimeout(150);
    const b = await this.state();
    const moved = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    this.yaw0 = wrap(moved - b.yaw);
    // Back to where it was.
    await this.page.keyboard.down('KeyS');
    await this.page.waitForTimeout(350);
    await this.page.keyboard.up('KeyS');
    const c = await this.state();
    await this.page.keyboard.down('ArrowRight');
    await this.page.waitForTimeout(250);
    await this.page.keyboard.up('ArrowRight');
    const d = await this.state();
    const turned = wrap(d.yaw - c.yaw);
    // Turning right with y pointing down the map is towards +y (clockwise on the map).
    this.sign = 1;
    this.say(
      `calibrate: W for 0.35 s moved ${Math.hypot(b.x - a.x, b.y - a.y).toFixed(2)} cells heading ${moved.toFixed(0)}° while yaw was ${b.yaw.toFixed(0)} → offset ${this.yaw0.toFixed(0)}°; → for 0.25 s turned the yaw by ${turned.toFixed(0)}°`,
    );
    if (turned < 0) this.say('turning right lowers the yaw: the map angle grows the other way');
    if (turned < 0) this.sign = -1;
    if (this.sign === -1) this.yaw0 = wrap(moved + b.yaw);
  }

  /** Turn with the arrow keys until facing `angle` (map degrees: 0 east, 90 south). */
  async turnTo(angle: number, tol = 4): Promise<void> {
    for (let tries = 0; tries < 6; tries++) {
      const s = await this.state();
      const err = wrap(angle - this.heading(s));
      if (Math.abs(err) <= tol) return;
      const key = err > 0 ? 'ArrowRight' : 'ArrowLeft';
      await this.page.keyboard.down(key);
      const t0 = Date.now();
      for (;;) {
        const n = await this.state();
        const e = wrap(angle - this.heading(n));
        if (Math.abs(e) <= tol || Math.sign(e) !== Math.sign(err) || Date.now() - t0 > 3000) break;
      }
      await this.page.keyboard.up(key);
    }
  }

  async face(x: number, y: number, tol = 4): Promise<void> {
    const s = await this.state();
    await this.turnTo((Math.atan2(y - s.y, x - s.x) * 180) / Math.PI, tol);
  }

  /** A story moment in the way: a dialogue (answered from `answers`, else Space) or a cutscene (watched). */
  async story(): Promise<boolean> {
    let s = await this.state();
    if (!s.story.dialogue && !s.story.cutscene) return false;
    await this.messages();
    for (let guard = 0; guard < 200 && (s.story.dialogue || s.story.cutscene); guard++) {
      const d = s.story.dialogue;
      if (d) {
        if (this.onDialogue) await this.onDialogue(s);
        const key = `${d.name}#${d.line.index}`;
        if (this.said.at(-1) !== key) {
          this.said.push(key);
          this.say(`dialogue "${d.name}" line ${d.line.index + 1}: ${d.speaker?.name ?? 'narrator'}: "${d.line.text}"${d.choices.length ? ` choices ${JSON.stringify(d.choices)}` : ''}`);
        }
        if (d.choices.length) {
          await this.page.waitForTimeout(900);
          const pick = this.answers.shift() ?? 0;
          this.say(`answer ${pick + 1}: "${d.choices[pick]}" (key ${pick + 1})`);
          // A number key does nothing until the line has finished typing (DialogueBox: digit && full): press it again
          // until the answer is taken (the line changes or the talk ends), for up to about 6 seconds.
          for (let t = 0; t < 40; t++) {
            await this.page.keyboard.press(`Digit${pick + 1}`);
            await this.page.waitForTimeout(150);
            const n = await this.state();
            if (!n.story.dialogue || n.story.dialogue.line.id !== d.line.id) break;
          }
        } else if (d.holds) {
          await this.page.waitForTimeout(700);
          await this.page.keyboard.press('Space');
          await this.page.waitForTimeout(120);
          const n = await this.state();
          if (n.story.dialogue && n.story.dialogue.n === d.n) await this.page.keyboard.press('Space');
        } else await this.page.waitForTimeout(300);
      } else {
        // A cutscene: watched (no key pressed: Space, Enter or Esc would skip it); its captions are written down.
        const el = this.page.getByTestId('cutscene-caption');
        const cap = (await el.count()) ? (await el.first().innerText({ timeout: 300 }).catch(() => '')).replace(/\s+/g, ' ').trim() : '';
        if (cap && !this.captions.includes(cap)) {
          this.captions.push(cap);
          this.say(`cutscene caption: "${cap}"`);
          await shot(this.page, `${this.shotPrefix}-caption-${this.captions.length}`);
        }
        await this.messages();
        await this.page.waitForTimeout(150);
      }
      s = await this.state();
    }
    return true;
  }

  /** Cutscene captions seen while walking (story()). */
  captions: string[] = [];
  /** Screenshot names start with this (p14 for the playtest, p14b for the death test). */
  shotPrefix = 'p14';

  /** Messages seen at the top of the screen, in order (read from the page). */
  seen: string[] = [];
  async messages(): Promise<void> {
    const el = this.page.getByTestId('play-message');
    const n = await el.count();
    for (let i = 0; i < n; i++) {
      const m = (await el.nth(i).innerText({ timeout: 300 }).catch(() => '')).replace(/\s+/g, ' ').trim();
      if (m && this.seen.at(-1) !== m && !this.seen.slice(-3).includes(m)) {
        this.seen.push(m);
        this.say(`message: "${m}"`);
      }
    }
  }

  /** Follow cell centres with W held, steering with the arrow keys. */
  async follow(points: [number, number][], floor: number, opts: { fight?: boolean } = {}): Promise<boolean> {
    const kb = this.page.keyboard;
    let i = 0;
    let lastMove = Date.now();
    let last = await this.state();
    let walking = false;
    const stop = async () => {
      if (walking) await kb.up('KeyW');
      walking = false;
    };
    let tick = 0;
    while (i < points.length) {
      if (tick++ % 5 === 0) await this.messages();
      const s = await this.state();
      if (s.dead) {
        await stop();
        this.say(`DIED at ${s.x.toFixed(1)},${s.y.toFixed(1)} floor ${s.floor}`);
        return false;
      }
      if (s.finished) {
        await stop();
        return true;
      }
      if (s.story.dialogue || s.story.cutscene) {
        await stop();
        await this.story();
        continue;
      }
      if (opts.fight !== false && this.threat(s)) {
        await stop();
        await this.fight();
        continue;
      }
      const [tx, ty] = points[i];
      const g = this.grid[s.floor] ?? this.grid[floor];
      const ci = Math.floor(ty) * g.w + Math.floor(tx);
      // A closed door ahead: stop in front, face it, press E.
      if (g.cells[ci]?.door && Math.hypot(tx - s.x, ty - s.y) < 1.6) {
        const d = s.doors.find((d) => d.x === Math.floor(tx) && d.y === Math.floor(ty) && d.floor === s.floor);
        if (d && d.open < 0.9) {
          await stop();
          if (await this.open(Math.floor(tx), Math.floor(ty))) continue;
          // A door that does not open after three tries: plan around it (the run log says why).
          const key = `${s.floor}:${Math.floor(tx)},${Math.floor(ty)}`;
          const fails = (this.doorFails.get(key) ?? 0) + 1;
          this.doorFails.set(key, fails);
          if (fails >= 3) {
            const stuck = this.blockedCells.get(s.floor) ?? new Set<number>();
            stuck.add(ci);
            this.blockedCells.set(s.floor, stuck);
            this.say(`door ${key} did not open after ${fails} tries: planning around it`);
            return false;
          }
          continue;
        }
      }
      const dist = Math.hypot(tx - s.x, ty - s.y);
      if (dist < (i === points.length - 1 ? 0.3 : 0.55)) {
        i++;
        continue;
      }
      const want = (Math.atan2(ty - s.y, tx - s.x) * 180) / Math.PI;
      const err = wrap(want - this.heading(s));
      if (Math.abs(err) > 30) {
        await stop();
        await this.turnTo(want, 5);
        continue;
      }
      if (!walking) {
        await kb.down('KeyW');
        walking = true;
        lastMove = Date.now();
      }
      if (Math.abs(err) > 7) {
        const key = err > 0 ? 'ArrowRight' : 'ArrowLeft';
        await kb.down(key);
        await this.page.waitForTimeout(Math.min(120, Math.abs(err) * 2));
        await kb.up(key);
      } else await this.page.waitForTimeout(40);
      if (Math.hypot(s.x - last.x, s.y - last.y) > 0.08) {
        last = s;
        lastMove = Date.now();
      } else if (Date.now() - lastMove > 1500) {
        await stop();
        this.say(`stuck at ${s.x.toFixed(2)},${s.y.toFixed(2)} on the way to ${tx},${ty}; trying E, then a step back`);
        await kb.press('KeyE');
        await this.page.waitForTimeout(600);
        await kb.down('KeyS');
        await this.page.waitForTimeout(250);
        await kb.up('KeyS');
        lastMove = Date.now();
        last = await this.state();
        const stuck = this.blockedCells.get(s.floor) ?? new Set<number>();
        if (stuck.size > 30) return false;
        // The cell just ahead (towards the target), unless it is the target itself.
        const h = (this.heading(s) * Math.PI) / 180;
        const ax = Math.floor(s.x + Math.cos(h) * 0.7);
        const ay = Math.floor(s.y + Math.sin(h) * 0.7);
        const ahead = ay * g.w + ax;
        if (ahead !== ci && ahead !== Math.floor(s.y) * g.w + Math.floor(s.x)) stuck.add(ahead);
        this.blockedCells.set(s.floor, stuck);
        return false;
      }
    }
    await stop();
    return true;
  }

  /** Walk to a cell on the floor the player is on (plans the route, re-plans when stuck). */
  async goTo(x: number, y: number, why: string, opts: { fight?: boolean } = {}): Promise<boolean> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const s = await this.state();
      const g = this.grid[s.floor];
      const from: [number, number] = [Math.floor(s.x), Math.floor(s.y)];
      const path = route(g, from, [x, y], this.blockedCells.get(s.floor));
      if (!path) {
        this.say(`no route on ${g.name} from ${from} to ${x},${y} (${why})`);
        return false;
      }
      if (attempt === 0) this.say(`walk to ${x},${y} on ${g.name} (${why}): ${path.length} cells`);
      const done = await this.follow(path.slice(1), s.floor, opts);
      const n = await this.state();
      if (n.dead) return false;
      if (done || (Math.floor(n.x) === x && Math.floor(n.y) === y)) return true;
    }
    this.say(`gave up walking to ${x},${y} (${why})`);
    return false;
  }

  /** Doors that did not open, by "floor:x,y": how many tries. */
  doorFails = new Map<string, number>();
  doorShots = new Set<string>();

  /** Face a door and press E; returns whether it opened. */
  async open(x: number, y: number): Promise<boolean> {
    const s = await this.state();
    await this.face(x + 0.5, y + 0.5, 5);
    await this.page.keyboard.press('KeyE');
    for (let t = 0; t < 20; t++) {
      await this.page.waitForTimeout(100);
      const n = await this.state();
      const d = n.doors.find((d) => d.x === x && d.y === y && d.floor === n.floor);
      if (d && d.open >= 0.9) return true;
    }
    const n = await this.state();
    const d = n.doors.find((d) => d.x === x && d.y === y && d.floor === n.floor);
    const why = await this.page.evaluate(() => ({
      locked: document.pointerLockElement !== null,
      menu: !!document.querySelector('[data-testid="play-menu"]'),
      reader: !!document.querySelector('[data-testid="doc-reader"]'),
      dialogue: !!document.querySelector('[data-testid="dialogue-text"]'),
      message: document.querySelector('[data-testid="play-message"]')?.textContent ?? '',
    }));
    const dist = Math.hypot(x + 0.5 - n.x, y + 0.5 - n.y);
    const facing = wrap((Math.atan2(y + 0.5 - n.y, x + 0.5 - n.x) * 180) / Math.PI - this.heading(n));
    this.say(
      `door ${x},${y}: still ${d ? `open ${d.open.toFixed(2)}` : 'not found'} after E (player ${n.x.toFixed(2)},${n.y.toFixed(2)} floor ${n.floor}, ${dist.toFixed(2)} from the door's centre, ${facing.toFixed(0)}° off; keys ${JSON.stringify(s.keys)}; sounds ${JSON.stringify(n.audio.recent.slice(-3))}; screen ${JSON.stringify(why)})`,
    );
    const key = `${n.floor}:${x},${y}`;
    if (!this.doorShots.has(key)) {
      this.doorShots.add(key);
      await shot(this.page, `${this.shotPrefix}-door-${n.floor}-${x}-${y}-stuck`);
    }
    return false;
  }

  /** A creature that fights (friendly people, who can talk, do not count as foes: phase B's researcher). */
  foe(e: S['enemies'][number]) {
    return e.counts !== false;
  }

  threat(s: S) {
    if (s.dead) return false;
    return s.enemies.some((e) => this.foe(e) && e.health > 0 && Math.abs(e.z - s.z) < 5 && (e.sees || Math.hypot(e.x - s.x, e.y - s.y) < 2.2) && Math.hypot(e.x - s.x, e.y - s.y) < 14);
  }

  async trigger(holdMs = 70): Promise<void> {
    if (this.fireBy === 'space') {
      await this.page.keyboard.down('Space');
      await this.page.waitForTimeout(holdMs);
      await this.page.keyboard.up('Space');
    } else {
      // Take the mouse first (lock() refuses on a death or end screen, whose buttons sit under the crosshair).
      if (!(await this.lock())) return;
      await this.page.mouse.down();
      await this.page.waitForTimeout(holdMs);
      await this.page.mouse.up();
    }
  }

  /** Make sure the mouse is locked to the game (a click on the view), for mouse shooting. */
  async lock(): Promise<boolean> {
    if (this.fireBy === 'space') return true;
    if (await this.page.evaluate(() => document.pointerLockElement !== null)) return true;
    // Never click the middle of a death or end screen: its Restart / Next button sits there (phase B, ACC-13).
    const blocked = await this.page.evaluate(() => !!document.querySelector('[data-testid="play-dead"], [data-testid="play-done"], [data-testid="episode-done"]') || !!window.sfm.play.state()?.dead);
    if (blocked) return false;
    const b = (await this.page.getByTestId('play-view').boundingBox())!;
    await this.page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    await this.page.waitForTimeout(200);
    return this.page.evaluate(() => document.pointerLockElement !== null);
  }

  /** Fight the nearest enemy that is after the player, with the weapon in hand: turn with the arrows, hold fire while on target. */
  async fight(maxSeconds = 30): Promise<void> {
    const kb = this.page.keyboard;
    const t0 = Date.now();
    let target: string | null = null;
    let firing = false;
    let turning: string | null = null;
    const fire = async (on: boolean) => {
      if (on === firing) return;
      // Never press the mouse button once the game has let the mouse go (the death screen frees it, and its Restart
      // button sits under the crosshair: a press there restarts the map, phase B's ACC-13).
      if (on && this.fireBy === 'mouse' && !(await this.page.evaluate(() => document.pointerLockElement !== null))) return;
      firing = on;
      if (this.fireBy === 'space') await (on ? kb.down('Space') : kb.up('Space'));
      else await (on ? this.page.mouse.down() : this.page.mouse.up());
    };
    const turn = async (key: string | null) => {
      if (key === turning) return;
      if (turning) await kb.up(turning);
      turning = key;
      if (key) await kb.down(key);
    };
    // Dodging (this.strafe): side-step left and right in turn while shooting, and back off from an enemy at arm's length.
    const held = new Set<string>();
    const move = async (keys: string[]) => {
      for (const k of [...held]) if (!keys.includes(k)) { await kb.up(k); held.delete(k); }
      for (const k of keys) if (!held.has(k)) { await kb.down(k); held.add(k); }
    };
    const release = async () => {
      await fire(false);
      await turn(null);
      await move([]);
    };
    if ((await this.state()).dead) return;
    await this.lock();
    let tick = 0;
    while (Date.now() - t0 < maxSeconds * 1000) {
      if (tick++ % 8 === 0) await this.messages();
      const s = await this.state();
      if (s.dead || s.finished) return release();
      if (s.story.dialogue || s.story.cutscene) {
        await release();
        await this.story();
        continue;
      }
      const near = (e: S['enemies'][number]) => Math.hypot(e.x - s.x, e.y - s.y);
      const foes = s.enemies.filter((e) => this.foe(e) && e.health > 0 && Math.abs(e.z - s.z) < 5 && near(e) < 16 && (e.sees || near(e) < 2.2)).sort((a, b) => near(a) - near(b));
      const e = foes[0];
      if (!e) {
        await release();
        if (target) this.say(`fight over: ${target} (health ${s.health}, armor ${s.armor}, ${s.weapon} ammo ${s.ammo})`);
        return;
      }
      const d = near(e);
      if (target !== `${e.type} ${e.id}`) {
        target = `${e.type} ${e.id}`;
        this.say(`fight ${e.type} at ${e.x.toFixed(1)},${e.y.toFixed(1)} (${d.toFixed(1)} away) with the ${s.weapon}; health ${s.health}, armour ${s.armor}`);
      }
      const melee = s.weapon === 'knife' || s.weapon === 'axe';
      if (!melee && s.ammo === 0 && !s.reloading) {
        await release();
        // Reload only from the weapon's own ammo; with none left, change to another owned weapon that has some.
        const AMMO: Record<string, string> = { pistol: 'bullets', rifle: 'bullets', minigun: 'bullets', shotgun: 'shells', rocket: 'rockets' };
        const KEY: Record<string, string> = { minigun: 'Digit5', rifle: 'Digit4', shotgun: 'Digit3', pistol: 'Digit2', rocket: 'Digit6' };
        const reserve = s.reserve as Record<string, number>;
        const own = AMMO[s.weapon] ? (reserve[AMMO[s.weapon]] ?? 0) > 0 : Object.values(reserve).some((n) => n > 0);
        if (own) {
          this.say(`R: reload the ${s.weapon} (magazine empty)`);
          await kb.press('KeyR');
          await this.page.waitForTimeout(300);
          continue;
        }
        const other = Object.keys(KEY).find((w) => w !== s.weapon && (s.owned as string[]).includes(w) && (reserve[AMMO[w]] ?? 0) > 0);
        this.say(other ? `out of ammo for the ${s.weapon}: ${KEY[other].slice(5)} for the ${other}` : `out of ammo for the ${s.weapon}: 1 for the knife`);
        await kb.press(other ? KEY[other] : 'Digit1');
        await this.page.waitForTimeout(500);
        continue;
      }
      const err = wrap((Math.atan2(e.y - s.y, e.x - s.x) * 180) / Math.PI - this.heading(s));
      const tol = Math.max(3, Math.min(25, (Math.atan(0.4 / Math.max(d, 0.1)) * 180) / Math.PI));
      await turn(Math.abs(err) > tol * 0.5 ? (err > 0 ? 'ArrowRight' : 'ArrowLeft') : null);
      if (melee && d > 1.0) {
        await kb.down('KeyW');
        await this.page.waitForTimeout(Math.min(200, d * 100));
        await kb.up('KeyW');
      }
      if (this.strafe && !melee) {
        const side = Math.floor((Date.now() - t0) / 700) % 2 === 0 ? 'KeyA' : 'KeyD';
        await move(d < 1.8 ? [side, 'KeyS'] : [side]);
      }
      await fire(Math.abs(err) <= tol && (!melee || d <= 1.3));
      await this.page.waitForTimeout(25);
    }
    await release();
    this.say(`fight stopped after ${maxSeconds} s`);
  }

  /** Stand at a free cell next to a thing, face it, press E. */
  async use(x: number, y: number, from: [number, number], why: string): Promise<void> {
    await this.goTo(from[0], from[1], why);
    await this.face(x + 0.5, y + 0.5, 4);
    await this.page.keyboard.press('KeyE');
    await this.page.waitForTimeout(500);
    const n = await this.state();
    const dist = Math.hypot(x + 0.5 - n.x, y + 0.5 - n.y);
    const off = wrap((Math.atan2(y + 0.5 - n.y, x + 0.5 - n.x) * 180) / Math.PI - this.heading(n));
    this.say(`E at ${x},${y} from ${n.x.toFixed(2)},${n.y.toFixed(2)}: ${dist.toFixed(2)} away, ${off.toFixed(0)}° off; reader open: ${await this.page.getByTestId('doc-reader').isVisible().catch(() => false)}`);
  }

  async snap(name: string): Promise<void> {
    await shot(this.page, name);
  }
}
