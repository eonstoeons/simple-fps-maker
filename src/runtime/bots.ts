/**
 * Bots: computer players for multiplayer games. They run on the computer that
 * hosts the game, walk with the same rules as players, pick up weapons and
 * health, and fight:
 *
 *   deathmatch / team   hunt the other side, grab weapons, health and armour
 *   co-op / horde       stay near a person, shoot the enemies, grab health
 *
 * Skill sets how quickly they react, how well they aim and how fast they turn.
 */
import type { BotSkill, MatchMode } from '../project/multiplayer';
import { PLAYER_HEIGHT, type WeaponId } from '../project/types';
import type { Enemy } from './enemies';
import type { Fighter } from './fighters';
import { FAR, Nav } from './nav';
import { EYE_HEIGHT, PLAYER_RADIUS } from './player';
import { columnIndex, type Space } from '../project/space';

const SKILL = {
  easy: { reaction: 0.75, aimError: 0.11, turn: 3.2, fireChance: 0.55, strafe: 0.4 },
  normal: { reaction: 0.42, aimError: 0.055, turn: 5.5, fireChance: 0.8, strafe: 0.75 },
  hard: { reaction: 0.2, aimError: 0.022, turn: 9, fireChance: 1, strafe: 1 },
} as const;

/** Weapons a bot prefers, best first, with the distances (map units) each is good at. */
const PREFER: { w: WeaponId; min: number; max: number }[] = [
  { w: 'rocket', min: 3.5, max: 30 },
  { w: 'plasma', min: 0, max: 30 },
  { w: 'grenade', min: 3.5, max: 18 },
  { w: 'minigun', min: 0, max: 22 },
  { w: 'sniper', min: 6, max: 80 },
  { w: 'double', min: 0, max: 5 },
  { w: 'shotgun', min: 0, max: 6 },
  { w: 'smg', min: 0, max: 18 },
  { w: 'rifle', min: 0, max: 40 },
  { w: 'heavyxbow', min: 2, max: 50 },
  { w: 'huntxbow', min: 2, max: 60 },
  { w: 'medievalxbow', min: 2, max: 50 },
  { w: 'fantasyxbow', min: 2, max: 50 },
  { w: 'repeater', min: 0, max: 30 },
  { w: 'crossbow', min: 2, max: 45 },
  { w: 'compound', min: 2, max: 45 },
  { w: 'longbow', min: 3, max: 50 },
  { w: 'fantasybow', min: 2, max: 45 },
  { w: 'recurve', min: 2, max: 40 },
  { w: 'huntbow', min: 2, max: 40 },
  { w: 'magnum', min: 0, max: 40 },
  { w: 'handxbow', min: 0, max: 25 },
  { w: 'crudexbow', min: 2, max: 30 },
  { w: 'shortbow', min: 0, max: 30 },
  { w: 'crudebow', min: 0, max: 25 },
  { w: 'pistol', min: 0, max: 40 },
  { w: 'axe', min: 0, max: 1.4 },
  { w: 'knife', min: 0, max: 1.2 },
];
const MELEE: readonly WeaponId[] = ['knife', 'axe'];

export interface BotItem {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: 'weapon' | 'health' | 'armor' | 'power' | 'ammo' | 'other';
  weapon?: WeaponId;
}

/** What a bot needs from the game. */
export interface BotHost {
  readonly space: Space;
  readonly mode: MatchMode;
  readonly time: number;
  rand(): number;
  fighters(): readonly Fighter[];
  enemies(): readonly Enemy[];
  /** Is `b` someone `a` should shoot at? */
  isFoe(a: Fighter, b: Fighter): boolean;
  lineClear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** Walk the bot (the same collision as players). */
  move(f: Fighter, dx: number, dy: number, dt: number): void;
  jump(f: Fighter): void;
  spanAt(x: number, y: number, z: number): number;
  /** Close spans a bot cannot walk through (locked doors) when finding its way. */
  blocked(column: number, span: number): boolean;
  /** It walks into this cell: open an ordinary door there. */
  openDoorAt(x: number, y: number): void;
  items(): readonly BotItem[];
  /** Fire the bot's weapon in this direction (the game works out what it hits). */
  fire(f: Fighter, weapon: WeaponId, yaw: number, pitch: number): void;
  /** Seconds between shots of a weapon. */
  rate(w: WeaponId): number;
  /** Places to wander to when there is nothing better to do. */
  roamSpots(): readonly { x: number; y: number; z: number }[];
  /** Put the bot somewhere near this person, out of their sight if possible (co-op catching up). */
  catchUp(f: Fighter, to: Fighter): boolean;
  /** Co-op and horde, down not out: team mates who are down and can still be revived. */
  downed?(): readonly Fighter[];
  /** Revive a downed team mate beside the bot (as a person pressing Use beside them). */
  revive?(f: Fighter, mate: Fighter): boolean;
  /** MPH: team objectives: where this bot should be (the hill, a control point, a flag, home with a flag) and how close counts; null: none. */
  objective?(f: Fighter): { x: number; y: number; z: number; r: number } | null;
  /**
   * SPWN (MPH open item): would walking straight from (ax, ay) to (bx, by), feet at z, push into a solid object that
   * stands still (a prop, a barrel)? Moving away from one it is already touching does not count.
   */
  solidOnWay?(ax: number, ay: number, bx: number, by: number, z: number): boolean;
}

/** A foe nearer than this is fought first; farther ones do not stop a bot going to revive a team mate. */
const RESCUE_SAFE = 6;
/** Close enough to revive (a person's reach is a little more). */
const RESCUE_REACH = 1.3;
/** Which team mate each bot is going to revive (so only the nearest free bot goes, not all of them). */
const rescuing = new WeakMap<Fighter, Fighter>();

type Foe = { kind: 'fighter'; f: Fighter } | { kind: 'enemy'; e: Enemy };

export interface BotState {
  skill: BotSkill;
  owned: Set<WeaponId>;
  foe: Foe | null;
  /** Seconds the current foe has been in sight (shoots once past the reaction time). */
  seen: number;
  lookIn: number;
  cooldown: number;
  goal: { x: number; y: number; z: number; why: 'item' | 'roam' | 'follow' | 'hunt' | 'revive' | 'objective'; id?: string } | null;
  goalTimer: number;
  nav: Nav | null;
  navKey: number;
  navTimer: number;
  strafeDir: number;
  strafeTimer: number;
  stuck: number;
  lastX: number;
  lastY: number;
  /** Seconds far from the person it follows (co-op), before catching up. */
  behind: number;
  /** Items it recently found it could not reach, by id → game time to try again. */
  skip: Map<string, number>;
  /** MPH (PT2-5): stuck on the way to the objective: wander elsewhere until this game time, then try again. */
  detourUntil: number;
  /** MPH-15: stepping aside, until this game time, to pass someone in its way (side: which way, across its walk). */
  passUntil: number;
  passSide: number;
}

export function makeBot(skill: BotSkill, owned: Iterable<WeaponId>): BotState {
  return {
    skill,
    owned: new Set(owned),
    foe: null,
    seen: 0,
    lookIn: 0,
    cooldown: 0,
    goal: null,
    goalTimer: 0,
    detourUntil: 0,
    passUntil: 0,
    passSide: 1,
    nav: null,
    navKey: -1,
    navTimer: 0,
    strafeDir: 1,
    strafeTimer: 0,
    stuck: 0,
    lastX: 0,
    lastY: 0,
    behind: 0,
    skip: new Map(),
  };
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function foePos(foe: Foe): { x: number; y: number; z: number; eye: number; dead: boolean } {
  if (foe.kind === 'fighter') return { x: foe.f.p.x, y: foe.f.p.y, z: foe.f.p.z, eye: foe.f.p.eyeZ, dead: foe.f.dead || foe.f.left };
  const e = foe.e;
  return { x: e.x, y: e.y, z: e.z, eye: e.z + e.def.height * 0.6, dead: e.mode === 'dead' };
}

/** One step of a bot's thinking and moving. */
export function thinkBot(h: BotHost, f: Fighter, b: BotState, dt: number): void {
  if (f.dead || f.left) return;
  const s = SKILL[b.skill];
  const p = f.p;
  b.cooldown = Math.max(0, b.cooldown - dt);
  b.navTimer -= dt;

  // Looking for something to shoot, a few times a second.
  b.lookIn -= dt;
  if (b.lookIn <= 0) {
    b.lookIn = 0.2 + h.rand() * 0.1;
    const next = pickFoe(h, f);
    if (!next) b.foe = null;
    else if (!b.foe || foeKey(next) !== foeKey(b.foe)) {
      b.foe = next;
      b.seen = 0;
    }
  }
  if (b.foe && foePos(b.foe).dead) b.foe = null;
  const foe = b.foe ? foePos(b.foe) : null;
  const dist = foe ? Math.hypot(foe.x - p.x, foe.y - p.y) : Infinity;
  if (foe) b.seen += dt;
  // A team mate down: the nearest free bot goes to revive them, when no foe is close.
  const mate = rescueTarget(h, f);

  // Weapon: the best one it has for this distance.
  const want = PREFER.find((x) => b.owned.has(x.w) && dist >= x.min && dist <= x.max)?.w ?? PREFER.find((x) => b.owned.has(x.w))?.w ?? 'pistol';
  if (want !== f.weapon) {
    f.weapon = want;
    b.cooldown = Math.max(b.cooldown, 0.4);
  }

  // Turning: towards the foe, or the way it is walking.
  let wantYaw = p.yaw;
  let wantPitch = 0;
  if (foe) {
    wantYaw = Math.atan2(foe.y - p.y, foe.x - p.x);
    wantPitch = Math.atan2((foe.eye - 0.8 - p.eyeZ) / 8, Math.max(0.3, dist));
  }

  // Moving.
  let mx = 0;
  let my = 0;
  let obj: { x: number; y: number; z: number; r: number } | null = null;
  let walking = false;
  b.goalTimer -= dt;
  if (mate && (!foe || dist > RESCUE_SAFE)) {
    const d = Math.hypot(mate.p.x - p.x, mate.p.y - p.y);
    if (d <= RESCUE_REACH && Math.abs(mate.p.z - p.z) < 2) {
      h.revive?.(f, mate);
      rescuing.delete(f);
      b.goal = null;
    } else {
      if (!b.goal || b.goal.why !== 'revive' || b.goalTimer <= 0) {
        b.goal = { x: mate.p.x, y: mate.p.y, z: mate.p.z, why: 'revive' };
        b.goalTimer = 1;
      }
      const step = nextStep(h, f, b);
      if (step) {
        walking = true;
        mx = step.x - p.x;
        my = step.y - p.y;
        if (!foe) wantYaw = Math.atan2(my, mx);
        h.openDoorAt(step.x, step.y);
      }
    }
  } else if (foe && b.detourUntil <= h.time && (obj = h.objective?.(f) ?? null) && Math.hypot(obj.x - p.x, obj.y - p.y) > obj.r + (obj.r < 0.5 ? 0 : 1)) {
    // MPH: a foe in sight on the way to the objective (or home with the flag): keep going there, shooting as it goes.
    if (!b.goal || b.goal.why !== 'objective' || b.goalTimer <= 0) {
      b.goal = { x: obj.x, y: obj.y, z: obj.z, why: 'objective' };
      b.goalTimer = 1;
    }
    const step = nextStep(h, f, b);
    if (step) {
      walking = true;
      mx = step.x - p.x;
      my = step.y - p.y;
      h.openDoorAt(step.x, step.y);
    }
  } else if (foe) {
    // Fight: side-step, and keep a sensible distance for the weapon.
    b.strafeTimer -= dt;
    if (b.strafeTimer <= 0) {
      b.strafeTimer = 0.5 + h.rand() * 1.2;
      b.strafeDir = h.rand() < 0.5 ? -1 : 1;
    }
    const ideal =
      f.weapon === 'shotgun' || f.weapon === 'double' || MELEE.includes(f.weapon)
        ? 1.5
        : f.weapon === 'rocket' || f.weapon === 'grenade'
          ? 7
          : f.weapon === 'sniper'
            ? 12
            : 5;
    const toward = dist > ideal + 1.5 ? 1 : dist < ideal - 1.5 ? -0.7 : 0;
    const fx = Math.cos(wantYaw);
    const fy = Math.sin(wantYaw);
    mx = fx * toward - fy * b.strafeDir * s.strafe;
    my = fy * toward + fx * b.strafeDir * s.strafe;
    // A melee foe (an enemy) up close: back off rather than stand in its reach.
    if (b.foe?.kind === 'enemy' && dist < 1.6 && !MELEE.includes(f.weapon)) {
      mx -= fx;
      my -= fy;
    }
  } else {
    if (!b.goal || b.goalTimer <= 0 || Math.hypot(b.goal.x - p.x, b.goal.y - p.y) < 0.6) chooseGoal(h, f, b);
    const step = b.goal ? nextStep(h, f, b) : null;
    if (step) {
      walking = true;
      mx = step.x - p.x;
      my = step.y - p.y;
      wantYaw = Math.atan2(my, mx);
      h.openDoorAt(step.x, step.y);
    }
  }
  if (walking) [mx, my] = giveWay(h, f, b, mx, my);
  const len = Math.hypot(mx, my);
  const speed = 4.6;
  const x0 = p.x;
  const y0 = p.y;
  if (len > 0.01) h.move(f, (mx / len) * speed * dt, (my / len) * speed * dt, dt);
  else h.move(f, 0, 0, dt);
  const moved = Math.hypot(p.x - x0, p.y - y0);
  f.moving = moved > 0.002;
  f.walk += moved / 0.45;

  // Stuck against something while trying to walk: jump, then try somewhere else.
  if (len > 0.01 && moved < speed * dt * 0.2) {
    b.stuck += dt;
    if (b.stuck > 0.6 && p.onGround) h.jump(f);
    if (b.stuck > 1.6) {
      if (b.goal?.id) b.skip.set(b.goal.id, h.time + 20);
      // Stuck on the way to the objective: somewhere else for a few seconds (else it picks the same way again).
      if (b.goal?.why === 'objective') b.detourUntil = h.time + 2 + h.rand() * 2;
      b.goal = null;
      b.stuck = 0;
      b.strafeDir = -b.strafeDir;
    }
  } else b.stuck = Math.max(0, b.stuck - dt * 2);

  // Aim: turn at the bot's turning speed.
  const turn = wrap(wantYaw - p.yaw);
  p.yaw += Math.max(-s.turn * dt, Math.min(s.turn * dt, turn));
  p.pitch += (wantPitch - p.pitch) * Math.min(1, dt * 6);

  // Fire when facing the foe, after its reaction time.
  if (foe && b.seen >= s.reaction && b.cooldown <= 0 && Math.abs(wrap(wantYaw - p.yaw)) < 0.25) {
    b.cooldown = h.rate(f.weapon) * (b.skill === 'easy' ? 1.6 : b.skill === 'normal' ? 1.2 : 1);
    if (h.rand() <= s.fireChance) {
      const err = () => (h.rand() * 2 - 1) * s.aimError * (1 + Math.min(2, dist / 15));
      h.fire(f, f.weapon, p.yaw + err(), p.pitch + err() * 0.5);
    }
  }

  // Co-op and horde: keep up with the people.
  if (h.mode === 'coop' || h.mode === 'horde') {
    const lead = leader(h, f);
    if (lead && Math.hypot(lead.p.x - p.x, lead.p.y - p.y) > 14) b.behind += dt;
    else b.behind = 0;
    if (lead && b.behind > 6 && h.catchUp(f, lead)) b.behind = 0;
  }
}

/** The downed team mate this bot should go and revive: one it is the nearest free bot to (null: none). */
function rescueTarget(h: BotHost, f: Fighter): Fighter | null {
  if (h.mode !== 'coop' && h.mode !== 'horde') return null;
  const down = h.downed?.() ?? [];
  if (!down.length) {
    rescuing.delete(f);
    return null;
  }
  const near = (a: Fighter, t: Fighter) => Math.hypot(a.p.x - t.p.x, a.p.y - t.p.y);
  const was = rescuing.get(f);
  if (was && down.includes(was)) return was;
  let best: Fighter | null = null;
  for (const t of down) {
    if (t === f) continue;
    const d = near(f, t);
    if (d > 40 || (best && d >= near(f, best))) continue;
    // Another bot already on its way, or a free bot nearer: leave it to them.
    const taken = h.fighters().some((o) => o !== f && o.kind === 'bot' && !o.dead && !o.left && rescuing.get(o) === t);
    const nearer = h.fighters().some((o) => o !== f && o.kind === 'bot' && !o.dead && !o.left && !rescuing.has(o) && near(o, t) < d);
    if (taken || nearer) continue;
    best = t;
  }
  if (best) rescuing.set(f, best);
  else rescuing.delete(f);
  return best;
}

function foeKey(foe: Foe): string {
  return foe.kind === 'fighter' ? `f${foe.f.slot}` : `e${foe.e.id}`;
}

/** The nearest foe it can see (people and bots of the other side, or enemies in co-op and horde). */
function pickFoe(h: BotHost, f: Fighter): Foe | null {
  const p = f.p;
  let best: Foe | null = null;
  let bestD = 40;
  const consider = (foe: Foe, x: number, y: number, eye: number) => {
    const d = Math.hypot(x - p.x, y - p.y);
    if (d >= bestD) return;
    if (!h.lineClear(p.x, p.y, p.eyeZ, x, y, eye)) return;
    best = foe;
    bestD = d;
  };
  for (const e of h.enemies()) if (e.mode !== 'dead' && (e.awake || h.mode === 'horde')) consider({ kind: 'enemy', e }, e.x, e.y, e.z + e.def.height * 0.6);
  for (const o of h.fighters()) if (o !== f && !o.dead && !o.left && h.isFoe(f, o)) consider({ kind: 'fighter', f: o }, o.p.x, o.p.y, o.p.eyeZ);
  return best;
}

/** The person (not a bot) a co-op bot stays near: the nearest one alive. */
function leader(h: BotHost, f: Fighter): Fighter | null {
  let best: Fighter | null = null;
  let bestD = Infinity;
  for (const o of h.fighters()) {
    if (o.kind === 'bot' || o.dead || o.left) continue;
    const d = Math.hypot(o.p.x - f.p.x, o.p.y - f.p.y);
    if (d < bestD) {
      best = o;
      bestD = d;
    }
  }
  return best;
}

function chooseGoal(h: BotHost, f: Fighter, b: BotState): void {
  const p = f.p;
  b.goalTimer = 4 + h.rand() * 3;
  const near = (x: number, y: number) => Math.hypot(x - p.x, y - p.y);
  const usable = (i: BotItem) => (b.skip.get(i.id) ?? 0) < h.time;
  const closest = (list: readonly BotItem[]) => {
    let best: BotItem | null = null;
    for (const i of list) if (usable(i) && (!best || near(i.x, i.y) < near(best.x, best.y))) best = i;
    return best as BotItem | null;
  };
  const items = h.items();
  const coop = h.mode === 'coop' || h.mode === 'horde';
  const obj = b.detourUntil > h.time ? null : (h.objective?.(f) ?? null);
  // MPH: with an objective (and not carrying a flag home) only low health sends it for health first.
  if (f.health < (coop ? 45 : obj ? (obj.r < 0.5 ? 0 : 35) : 60)) {
    const hp = closest(items.filter((i) => i.kind === 'health' || (i.kind === 'power' && /mega|health/.test(i.id))));
    if (hp && near(hp.x, hp.y) < 30) {
      b.goal = { x: hp.x, y: hp.y, z: hp.z, why: 'item', id: hp.id };
      return;
    }
  }
  if (coop) {
    const lead = leader(h, f);
    if (lead) {
      // Somewhere just behind the person it follows.
      const a = lead.p.yaw + Math.PI + (h.rand() - 0.5) * 1.6;
      b.goal = { x: lead.p.x + Math.cos(a) * 1.6, y: lead.p.y + Math.sin(a) * 1.6, z: lead.p.z, why: 'follow' };
      b.goalTimer = 1.5;
      return;
    }
  }
  const weapon = closest(items.filter((i) => i.kind === 'weapon' && i.weapon && !b.owned.has(i.weapon)));
  if (obj) {
    // MPH: the objective: a weapon close by on the way first, then there; once there, move about inside it.
    if (weapon && obj.r >= 0.5 && near(weapon.x, weapon.y) < 8) {
      b.goal = { x: weapon.x, y: weapon.y, z: weapon.z, why: 'item', id: weapon.id };
      return;
    }
    const inside = near(obj.x, obj.y) <= obj.r;
    const a = h.rand() * Math.PI * 2;
    const rr = inside ? h.rand() * obj.r : 0;
    b.goal = { x: obj.x + Math.cos(a) * rr, y: obj.y + Math.sin(a) * rr, z: obj.z, why: 'objective' };
    b.goalTimer = inside ? 1.5 + h.rand() : 1.2;
    return;
  }
  if (weapon && near(weapon.x, weapon.y) < 35) {
    b.goal = { x: weapon.x, y: weapon.y, z: weapon.z, why: 'item', id: weapon.id };
    return;
  }
  if (f.armor < 50) {
    const armor = closest(items.filter((i) => i.kind === 'armor' || i.kind === 'power'));
    if (armor && near(armor.x, armor.y) < 25) {
      b.goal = { x: armor.x, y: armor.y, z: armor.z, why: 'item', id: armor.id };
      return;
    }
  }
  // Hunt: head for the nearest foe it knows of (deathmatch bots know roughly where everyone is).
  let hunt: Fighter | null = null;
  for (const o of h.fighters()) if (o !== f && !o.dead && !o.left && h.isFoe(f, o) && (!hunt || near(o.p.x, o.p.y) < near(hunt.p.x, hunt.p.y))) hunt = o;
  if (hunt && h.rand() < 0.7) {
    b.goal = { x: hunt.p.x, y: hunt.p.y, z: hunt.p.z, why: 'hunt' };
    b.goalTimer = 2.5;
    return;
  }
  const spots = h.roamSpots();
  if (spots.length) {
    const s = spots[Math.floor(h.rand() * spots.length)];
    b.goal = { x: s.x, y: s.y, z: s.z, why: 'roam' };
  }
}

/**
 * The middle of the cell beside span `here` nearest the goal on the map (null: none beside it is on the map).
 * SPWN (MPH open item, a bot frozen in a small solid prop's cell): a cell the bot can walk to straight, without pushing
 * into the prop, comes before one nearer the goal through it (the Mover never lets it through, so it stood there).
 */
function stepOut(h: BotHost, nav: Nav, here: number, from: { x: number; y: number }): { x: number; y: number } | null {
  const s = h.space;
  const c = s.column[here];
  const x = c % s.width;
  const y = (c - x) / s.width;
  let best: { x: number; y: number } | null = null;
  let bd = FAR;
  let bestClear = false;
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const nc = columnIndex(s, x + dx, y + dy);
    if (nc < 0) continue;
    for (let k = s.first[nc]; k < s.first[nc] + s.count[nc]; k++) {
      if (nav.dist[k] >= FAR || Math.abs(s.bottom[k] - s.bottom[here]) > 2) continue;
      const tx = x + dx + 0.5;
      const ty = y + dy + 0.5;
      const clear = !h.solidOnWay?.(from.x, from.y, tx, ty, s.bottom[here]);
      if ((clear && !bestClear) || (clear === bestClear && nav.dist[k] < bd)) {
        bd = nav.dist[k];
        bestClear = clear;
        best = { x: tx, y: ty };
      }
    }
  }
  return best;
}

/**
 * MPH-15: held up by someone right in front (two bots meeting head on in a doorway, both walking the middle of the same
 * cells, so neither slides past): step aside for a moment, away from them (to its left when dead in line, so two
 * walking at each other always split). Only when it is already held up, so free walking is unchanged.
 */
function giveWay(h: BotHost, f: Fighter, b: BotState, mx: number, my: number): [number, number] {
  const len = Math.hypot(mx, my);
  if (len < 0.01) return [mx, my];
  const ux = mx / len;
  const uy = my / len;
  if (b.passUntil <= h.time && b.stuck > 0.15) {
    for (const o of h.fighters()) {
      if (o === f || o.dead || o.left || Math.abs(o.p.z - f.p.z) >= PLAYER_HEIGHT) continue;
      const dx = o.p.x - f.p.x;
      const dy = o.p.y - f.p.y;
      const ahead = dx * ux + dy * uy;
      const side = dy * ux - dx * uy;
      if (ahead > 0 && ahead < PLAYER_RADIUS * 2 + 0.4 && Math.abs(side) < PLAYER_RADIUS * 2 + 0.05) {
        b.passSide = Math.abs(side) < 0.05 || side < 0 ? 1 : -1;
        b.passUntil = h.time + 0.35;
        break;
      }
    }
  }
  if (b.passUntil <= h.time) return [mx, my];
  return [ux * 0.3 - uy * b.passSide, uy * 0.3 + ux * b.passSide];
}
function nextStep(h: BotHost, f: Fighter, b: BotState): { x: number; y: number } | null {
  const g = b.goal!;
  const p = f.p;
  const goalSpan = h.spanAt(g.x, g.y, g.z + 0.5);
  if (goalSpan < 0) {
    b.goal = null;
    return null;
  }
  if (!b.nav) b.nav = new Nav(h.space);
  if (goalSpan !== b.navKey || b.navTimer <= 0) {
    b.nav.build(goalSpan, (c, k) => h.blocked(c, k), 600);
    b.navKey = goalSpan;
    b.navTimer = 1;
  }
  const here = h.spanAt(p.x, p.y, p.z + 0.01);
  if (here < 0) return null;
  if (here === goalSpan) return { x: g.x, y: g.y };
  if (b.nav.dist[here] === FAR) {
    // MPH: standing in a cell a solid prop takes (the way round leaves those out): step into the best cell beside it.
    const out = stepOut(h, b.nav, here, p);
    if (out) return out;
    if (g.id) b.skip.set(g.id, h.time + 15);
    b.goal = null;
    return null;
  }
  // Its feet too: on the edge of a slab over a stairwell, it first steps into the middle of its cell and drops in.
  return b.nav.next(here, p);
}

/** Eye height of a fighter standing at z. */
export const eyeAt = (z: number): number => z + EYE_HEIGHT;
