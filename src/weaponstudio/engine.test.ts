import { afterEach, describe, expect, it } from 'vitest';
import { WEAPON_FRAMES } from '../assets/builtin';
import { getPackWeapon, PACK_WEAPON_LIST, PROJECT_WEAPON_LIST } from '../assets/weaponPacks';
import { usedPackWeapons } from '../assets/used';
import { createLevel, defaultSettings } from '../project/defaults';
import { setMapPlayerStart } from '../project/maps';
import { createRoom, placeThing } from '../project/ops';
import { headlessGame } from '../project/playable/headless';
import { normalizeProject } from '../project/normalize';
import { ALL_WEAPON_IDS, WEAPON_AMMO, shotsWithReloads, startWeapons, weaponSettingsOf, withWeaponSettings } from '../project/rules';
import { isThingType, thingInfo, weaponThing } from '../project/things';
import type { AssetMeta, ThingType, WeaponId } from '../project/types';
import { WEAPONS, type WeaponDef } from '../runtime/weapons';
import { newDesign, type WeaponDesign } from './def';
import { designToWeapon, placeFrame, registerProjectWeapons, type WeaponArtSource } from './engine';

/** Pictures as fake URLs: "url:<asset>#<frame>". */
const art: WeaponArtSource = { frame: (a, n) => `url:${a.id}#${n ?? 'all'}`, version: () => '1' };
const sheet: AssetMeta = {
  id: 'sheet1',
  name: 'Rifle art',
  kind: 'sprite',
  sheet: {
    frameW: 320,
    frameH: 200,
    animations: [
      { name: 'idle', frames: [0], fps: 1, loop: true },
      { name: 'fire', frames: [1, 2], fps: 20, loop: false },
      { name: 'reload', frames: [3, 4, 5], fps: 6, loop: false },
      { name: 'aim', frames: [6], fps: 1, loop: true },
    ],
  },
} as AssetMeta;

function rifle(over: Partial<WeaponDesign> = {}): WeaponDesign {
  const d = newDesign('assault-rifle', 'Test Rifle', 'ws_test');
  return { ...d, ...over, look: { ...d.look, sheet: 'sheet1', ...(over.look ?? {}) } };
}

afterEach(() => registerProjectWeapons(null, art));

describe('Weapon Studio weapons in the game', () => {
  it('a registered design is a weapon everywhere, and leaves no trace when it goes', () => {
    const libraryCount = PACK_WEAPON_LIST.length;
    const before = ALL_WEAPON_IDS.length;
    registerProjectWeapons({ weapons: [rifle()], assets: [sheet] }, art);
    const id = 'ws_test' as WeaponId;
    expect(getPackWeapon(id)?.name).toBe('Test Rifle');
    expect(PROJECT_WEAPON_LIST.map((p) => p.id)).toEqual(['ws_test']);
    expect(PACK_WEAPON_LIST.length).toBe(libraryCount);
    expect(ALL_WEAPON_IDS.length).toBe(before + 1);
    expect(ALL_WEAPON_IDS[ALL_WEAPON_IDS.length - 1]).toBe('ws_test');
    expect(WEAPON_AMMO[id]).toBe(WEAPON_AMMO.rifle);
    // Its numbers and pictures.
    const def = WEAPONS[id];
    expect(def.damage).toBe(11);
    expect(def.base).toBe('rifle');
    expect(def.frames.map(([n]) => n)).toEqual(['fire1', 'fire2']);
    expect(def.aims).toBe(true);
    expect(Object.keys(WEAPON_FRAMES[id]).sort()).toEqual(['aim', 'fire1', 'fire2', 'idle', 'reload1', 'reload2', 'reload3']);
    expect(WEAPON_FRAMES[id].fire2.url).toBe('url:sheet1#2');
    expect(WEAPON_FRAMES[id].aim.aim).toBeDefined();
    // Placed as weapon_ws_test.
    expect(isThingType('weapon_ws_test')).toBe(true);
    expect(thingInfo('weapon_ws_test' as ThingType).weapon).toBe('ws_test');
    // Gone: no longer a weapon; a map that still places it keeps a known (broken) object.
    registerProjectWeapons({ weapons: [], assets: [sheet] }, art);
    expect(getPackWeapon(id)).toBeUndefined();
    expect(WEAPONS[id]).toBeUndefined();
    expect(WEAPON_FRAMES[id]).toBeUndefined();
    expect(ALL_WEAPON_IDS.length).toBe(before);
    expect(thingInfo('weapon_ws_test' as ThingType).broken).toBeTruthy();
  });

  it('its numbers are its design alone; started with when the design says', () => {
    registerProjectWeapons({ weapons: [rifle({ start: true })], assets: [sheet] }, art);
    const settings = { weapons: { ws_test: { damage: 999, shotsPerSecond: 1, magazine: 1, reload: 1, range: 1, start: false } } } as never;
    expect(weaponSettingsOf(settings, 'ws_test' as WeaponId).damage).toBe(11);
    expect(startWeapons({ weapons: {} } as never)).toContain('ws_test');
    expect(usedPackWeapons({}, {})).toContain('ws_test');
    expect(withWeaponSettings({ ws_test: {} } as never, 'ws_test' as WeaponId, {} as never)).toEqual({});
  });

  it('a weapon with no pictures yet shows its base weapon', () => {
    const d = rifle();
    delete d.look.sheet;
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    expect(WEAPON_FRAMES.ws_test).toBe(WEAPON_FRAMES.rifle);
    expect(WEAPONS['ws_test' as WeaponId].frames).toEqual(WEAPONS.rifle.frames);
    // Its pickup is its base's.
    expect(thingInfo('weapon_ws_test' as ThingType).sprite).toBe(weaponThing('rifle').sprite);
  });

  it('semi-automatic, scope, melee and archery settings reach the game', () => {
    const semi = { ...rifle(), stats: { ...rifle().stats, fireMode: 'semi' as const } };
    expect(designToWeapon(semi, [sheet], art).studio?.semi).toBe(true);
    const sniper = newDesign('sniper', 'S', 'ws_s');
    const sw = designToWeapon(sniper, [], art);
    expect(sw.stats.scope).toBe(4);
    const bow = newDesign('bow', 'B', 'ws_b');
    const bw = designToWeapon(bow, [], art);
    expect(bw.studio?.archery?.draw).toBeGreaterThan(0);
    registerProjectWeapons({ weapons: [sniper, bow, newDesign('battle-axe', 'A', 'ws_a')], assets: [] }, art);
    expect(WEAPONS['ws_s' as WeaponId].scope).toBe(4);
    expect(weaponSettingsOf({ weapons: {} } as never, 'ws_b' as WeaponId).archery?.draw).toBe(bow.stats.draw);
    expect(WEAPONS['ws_a' as WeaponId].magazine).toBe(0);
    expect(WEAPONS['ws_a' as WeaponId].hitAt).toBeCloseTo(0.32);
  });

  it('a screen-shaped frame fills the screen; a small picture sits at the bottom centre', () => {
    expect(placeFrame(320, 200, { scale: 1, x: 0, y: 0 })).toEqual({ x: 0, y: 0, w: 640, h: 400 });
    const small = placeFrame(64, 64, { scale: 1, x: 0, y: 0 });
    expect(small.y + small.h).toBe(400);
    expect(small.x + small.w / 2).toBe(320);
  });

  it('a project file keeps its own weapons, the maps that place them and its start weapons', () => {
    const level = createLevel('Map 1');
    level.floors[0].things.push({ id: 't1', type: 'weapon_ws_test' as ThingType, x: 2, y: 2, angle: 0, props: {} });
    level.startWeapons = ['pistol', 'ws_test' as WeaponId];
    const raw = JSON.parse(JSON.stringify({ name: 'P', levels: [level], assets: [sheet], weapons: [rifle(), { id: 'not-studio' }] }));
    const { project } = normalizeProject(raw);
    expect(project.weapons?.map((w) => w.id)).toEqual(['ws_test']);
    expect(project.weapons?.[0].look.sheet).toBe('sheet1');
    expect(project.levels[0].floors[0].things.map((t) => t.type)).toContain('weapon_ws_test');
    expect(project.levels[0].startWeapons).toEqual(['pistol', 'ws_test']);
    // A picture since deleted is let go.
    const gone = normalizeProject(JSON.parse(JSON.stringify({ name: 'P', levels: [createLevel('M')], assets: [], weapons: [rifle()] }))).project;
    expect(gone.weapons?.[0].look.sheet).toBeUndefined();
  });
});

describe('Weapon Studio: empty and tactical reloads in the game', () => {
  // A rifle whose sheet has both reloads: 'reload' (tactical, 3 frames) and 'reloadempty' (chambers a round, 4 frames).
  const both: AssetMeta = {
    ...sheet,
    sheet: { ...sheet.sheet!, animations: [...sheet.sheet!.animations, { name: 'reloadempty', frames: [7, 8, 9, 10], fps: 6, loop: false }] },
  } as AssetMeta;
  type Peek = { reloadLeft: number; mags: Record<string, number>; weaponPicture(): unknown; viewFrame: string | null };
  const play = (d: WeaponDesign, assets: AssetMeta[]) => {
    registerProjectWeapons({ weapons: [d], assets }, art);
    const base = createLevel('Reloads', 12, 8);
    let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 10, h: 6 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    f = placeThing(f, 'exit', { x: 8, y: 3 }, 0, 'exit');
    const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 3 }, 0);
    const g = headlessGame(level, { settings: defaultSettings('', level.id) });
    g.simulate({}, 0.1);
    g.giveWeapon(d.id as WeaponId);
    g.simulate({ weapon: d.id as WeaponId }, 1);
    expect(g.state().weapon).toBe(d.id);
    return { g, peek: g as unknown as Peek };
  };
  /** Start a reload with `inMag` rounds left; the seconds it takes and the pictures it shows (a quarter of the way in). */
  const reloadFrom = (g: ReturnType<typeof play>['g'], peek: Peek, id: string, inMag: number) => {
    peek.mags[id] = inMag;
    g.simulate({ reload: true }, 1 / 60);
    const left = peek.reloadLeft;
    const total = left + 1 / 60;
    g.simulate({}, total * 0.25);
    peek.weaponPicture();
    const pic = peek.viewFrame;
    g.simulate({}, total);
    return { total, pic, mag: peek.mags[id] };
  };

  it('an empty magazine takes the empty reload time and plays its own pictures; with rounds left, the tactical one', () => {
    const d = rifle();
    d.stats = { ...d.stats, reload: 1.6, reloadEmpty: 2.4, magazine: 30 };
    const w = designToWeapon(d, [both], art);
    expect(w.studio?.reloadEmpty).toBe(2.4);
    expect(Object.keys(w.frames).filter((n) => n.startsWith('reloadempty'))).toHaveLength(4);
    const { g, peek } = play(d, [both]);
    expect(WEAPONS[d.id as WeaponId].reloadEmpty).toBe(2.4);

    const empty = reloadFrom(g, peek, d.id, 0);
    expect(empty.total).toBeCloseTo(2.4, 1);
    expect(empty.pic).toMatch(new RegExp(`^${d.id}/reloadempty[1-4]$`));
    expect(empty.mag).toBe(30);

    const tactical = reloadFrom(g, peek, d.id, 12);
    expect(tactical.total).toBeCloseTo(1.6, 1);
    expect(tactical.pic).toMatch(new RegExp(`^${d.id}/reload[1-3]$`));
    expect(tactical.mag).toBe(30);
  });

  it('the same times: no separate number, but an empty reload still shows its own pictures; none drawn: the reload ones', () => {
    const d = rifle();
    d.stats = { ...d.stats, reload: 1.5, reloadEmpty: 1.5 };
    expect(designToWeapon(d, [both], art).studio?.reloadEmpty).toBeUndefined();
    const { g, peek } = play(d, [both]);
    expect(WEAPONS[d.id as WeaponId].reloadEmpty).toBeUndefined();
    const empty = reloadFrom(g, peek, d.id, 0);
    expect(empty.total).toBeCloseTo(1.5, 1);
    expect(empty.pic).toMatch(/\/reloadempty[1-4]$/);

    // An older sheet with only 'reload': an empty reload plays those, over the empty reload time.
    const old = rifle();
    old.stats = { ...old.stats, reload: 1.2, reloadEmpty: 2 };
    const o = play(old, [sheet]);
    const r = reloadFrom(o.g, o.peek, old.id, 0);
    expect(r.total).toBeCloseTo(2, 1);
    expect(r.pic).toMatch(/\/reload[1-3]$/);
  });

  it('the game carries it for studio weapons only, and held fire counts the empty reload', () => {
    const d = rifle();
    d.stats = { ...d.stats, reload: 2, reloadEmpty: 3, magazine: 30, shotsPerSecond: 10 };
    const { g } = play(d, [both]);
    const defs = (g as unknown as { defs: Record<string, { reload: number; reloadEmpty?: number }> }).defs;
    expect([defs[d.id].reload, defs[d.id].reloadEmpty]).toEqual([2, 3]);
    // The game's own weapons have no empty reload: every reload takes their one reload time, as before.
    for (const w of ['pistol', 'shotgun', 'rifle', 'minigun', 'rocket']) expect(defs[w].reloadEmpty, w).toBeUndefined();
    // Holding fire: 30 rounds in 3 s, then the 3 s reload from empty.
    expect(shotsWithReloads(d.id as WeaponId, weaponSettingsOf({ weapons: {} } as never, d.id as WeaponId))).toBeCloseTo(30 / 6);
    expect(shotsWithReloads('rifle', weaponSettingsOf({ weapons: {} } as never, 'rifle'))).toBeCloseTo(30 / (30 / 10 + 1.6));
  });
});

describe('Weapon Studio: headshots, critical hits and falloff in the game', () => {
  it('only kinds whose hits the game works out get them, and only when they change something', () => {
    const hitOf = (cat: string, over: Partial<WeaponDesign['stats']> = {}) => {
      const d = newDesign(cat, cat, `ws_h_${cat}`);
      d.stats = { ...d.stats, ...over };
      return designToWeapon(d, [], art).studio?.hit;
    };
    expect(hitOf('sniper')).toEqual({ headshot: 2, crit: 0, critMult: 2 });
    expect(hitOf('shotgun')).toEqual({ headshot: 1, crit: 0, critMult: 2, falloff: { start: 8, end: 24, min: 40 } });
    expect(hitOf('dagger')).toEqual({ headshot: 1, crit: 15, critMult: 2 });
    expect(hitOf('energy', { headshot: 1.5 })).toEqual({ headshot: 1.5, crit: 0, critMult: 2 });
    // Plain ones change nothing; launchers blast; bows and crossbows keep theirs in archery.
    for (const c of ['pistol', 'assault-rifle', 'smg', 'knife', 'rocket-launcher', 'bow', 'crossbow']) expect(hitOf(c), c).toBeUndefined();
    expect(hitOf('rocket-launcher', { headshot: 3, critChance: 50 })).toBeUndefined();
    // Falloff only for bullets and pellets.
    expect(hitOf('energy', { falloffStart: 2, falloffEnd: 10, falloffMin: 50 })).toBeUndefined();
  });

  /** A game with one zombie `dist` cells east of the player, and a way to shoot it at a height (0 feet, 1 top of the head). */
  const range = (d: WeaponDesign, dist: number) => {
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    const base = createLevel('Range', 40, 9);
    let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 38, h: 7 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    f = placeThing(f, 'enemy_zombie', { x: 2 + dist, y: 3 }, 180, 'z1');
    f = placeThing(f, 'exit', { x: 36, y: 5 }, 0, 'exit');
    const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 3 }, 0);
    const g = headlessGame(level, { settings: defaultSettings('', level.id) });
    type E = { id: string; x: number; y: number; z: number; health: number; def: { height: number } };
    const peek = g as unknown as {
      enemies: E[];
      defs: Record<string, WeaponDef>;
      me: unknown;
      player: { x: number; y: number; eyeZ: number };
      lastShotNote: string | null;
      resolveShot(s: unknown, def: WeaponDef, eye: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }): void;
    };
    const shoot = (height: number): { damage: number; note: string | null } => {
      const e = peek.enemies.find((x) => x.id === 'z1')!;
      e.health = 10_000;
      const p = peek.player;
      const eye = { x: p.x, y: p.y, z: p.eyeZ };
      const dx = e.x - eye.x;
      const dy = e.y - eye.y;
      const flat = Math.hypot(dx, dy);
      const aimZ = e.z + e.def.height * height;
      peek.lastShotNote = null;
      peek.resolveShot(peek.me, peek.defs[d.id], eye, { x: dx / flat, y: dy / flat, z: (aimZ - eye.z) / flat });
      return { damage: 10_000 - e.health, note: peek.lastShotNote };
    };
    return { g, shoot, def: () => peek.defs[d.id] };
  };

  it('a headshot does the design\'s headshot times; the body as before', () => {
    const d = newDesign('sniper', 'Long', 'ws_hs');
    d.stats = { ...d.stats, damage: 100, headshot: 2.5 };
    const { shoot, def } = range(d, 5);
    expect(def().hit?.headshot).toBe(2.5);
    for (let i = 0; i < 6; i++) {
      const body = shoot(0.5);
      expect(body.damage, 'body').toBeGreaterThanOrEqual(85);
      expect(body.damage, 'body').toBeLessThanOrEqual(115);
      expect(body.note).toBeNull();
      const head = shoot(0.93);
      expect(head.damage, 'head').toBeGreaterThanOrEqual(Math.round(85 * 2.5) - 1);
      expect(head.damage, 'head').toBeLessThanOrEqual(Math.round(115 * 2.5) + 1);
      expect(head.note).toBe('head');
    }
  });

  it('a certain critical hit multiplies every hit; none ever with no chance', () => {
    const d = newDesign('assault-rifle', 'Crit', 'ws_cr');
    d.stats = { ...d.stats, damage: 20, critChance: 100, critMult: 3 };
    const { shoot } = range(d, 4);
    for (let i = 0; i < 5; i++) {
      const s = shoot(0.5);
      expect(s.damage).toBeGreaterThanOrEqual(Math.round(17 * 3) - 1);
      expect(s.damage).toBeLessThanOrEqual(Math.round(23 * 3) + 1);
      expect(s.note).toBe('crit');
    }
  });

  it('falloff: full damage up close, the minimum share past the end, in between on the way', () => {
    const d = newDesign('shotgun', 'Falloff', 'ws_fo');
    // One pellet (no spread to miss with) for a clean number; full damage to 4 cells, 25% from 12.
    d.stats = { ...d.stats, damage: 40, pellets: 1, falloffStart: 4, falloffEnd: 12, falloffMin: 25 };
    const avg = (dist: number) => {
      const { shoot } = range(d, dist);
      let n = 0;
      for (let i = 0; i < 20; i++) n += shoot(0.5).damage;
      return n / 20;
    };
    const near = avg(3);
    const mid = avg(8);
    const far = avg(20);
    expect(near).toBeGreaterThan(34);
    expect(near).toBeLessThan(46);
    expect(far).toBeGreaterThan(40 * 0.25 * 0.8);
    expect(far).toBeLessThan(40 * 0.25 * 1.2);
    expect(mid).toBeLessThan(near * 0.8);
    expect(mid).toBeGreaterThan(far * 1.3);
  });

  it('an energy shot hits the head and critically by the design too', () => {
    const d = newDesign('energy', 'Zap', 'ws_zp');
    d.stats = { ...d.stats, damage: 20, headshot: 2, critChance: 100, critMult: 1.5 };
    const { g } = range(d, 5);
    const peek = g as unknown as {
      enemies: { id: string; x: number; y: number; z: number; health: number; def: { height: number } }[];
      defs: Record<string, WeaponDef>;
      me: { slot: number };
      lastShotNote: string | null;
      shotHits(r: unknown, def: WeaponDef, s: { enemy?: unknown }, x: number, y: number, z: number): void;
    };
    const e = peek.enemies.find((x) => x.id === 'z1')!;
    const hitAt = (share: number) => {
      e.health = 10_000;
      peek.lastShotNote = null;
      peek.shotHits({ damage: 20, owner: peek.me.slot, kind: 'plasma' }, peek.defs[d.id], { enemy: e }, e.x, e.y, e.z + e.def.height * share);
      return { damage: 10_000 - e.health, note: peek.lastShotNote };
    };
    expect(hitAt(0.5)).toEqual({ damage: 30, note: 'crit' });
    expect(hitAt(0.95)).toEqual({ damage: 60, note: 'head' });
  });

  it('the game\'s own weapons and plain studio weapons hit exactly as before (no extra chance rolls)', () => {
    const plain = newDesign('assault-rifle', 'Plain', 'ws_pl');
    const { g, def } = range(plain, 5);
    expect(def().hit).toBeUndefined();
    const defs = (g as unknown as { defs: Record<string, WeaponDef> }).defs;
    for (const w of ALL_WEAPON_IDS.filter((w) => !w.startsWith('ws_'))) expect(defs[w].hit, w).toBeUndefined();
    const peek = g as unknown as { studioHit(def: WeaponDef, amount: number, dist: number, z: number, top: number | null, height: number, mine: boolean): number; rand(): number };
    let rolls = 0;
    const was = peek.rand.bind(g);
    peek.rand = () => (rolls++, was());
    expect(peek.studioHit(defs.pistol, 14, 30, 5, 5.2, 1, true)).toBe(14);
    expect(peek.studioHit(def(), 11, 30, 5, 5.2, 1, true)).toBe(11);
    expect(rolls).toBe(0);
  });
});

describe('Weapon Studio: infinite ammunition and rounds a shot in the game', () => {
  const arm = (d: WeaponDesign) => {
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    const base = createLevel('Ammo', 12, 8);
    let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 10, h: 6 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    f = placeThing(f, 'exit', { x: 8, y: 3 }, 0, 'exit');
    const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 3 }, 0);
    const g = headlessGame(level, { settings: defaultSettings('', level.id) });
    g.simulate({}, 0.1);
    g.giveWeapon(d.id as WeaponId);
    g.simulate({ weapon: d.id as WeaponId }, 1);
    expect(g.state().weapon).toBe(d.id);
    const peek = g as unknown as { mags: Record<string, number>; reloadLeft: number };
    return { g, peek };
  };

  it('never running out: fire held a long time, the magazine stays full and it never reloads', () => {
    const d = newDesign('smg', 'Endless', 'ws_inf');
    d.stats = { ...d.stats, infiniteAmmo: true, magazine: 20, shotsPerSecond: 10 };
    expect(designToWeapon(d, [], art).studio?.infinite).toBe(true);
    const { g, peek } = arm(d);
    const before = g.state().shots;
    let reloaded = false;
    for (let i = 0; i < 60; i++) {
      g.simulate({ fire: true }, 0.1);
      if (peek.reloadLeft > 0) reloaded = true;
    }
    expect(g.state().shots - before).toBeGreaterThan(50);
    expect(peek.mags[d.id]).toBe(20);
    expect(reloaded).toBe(false);
  });

  it('several rounds a shot: the magazine goes down by that many, and the last rounds still fire', () => {
    const d = newDesign('shotgun', 'Hungry', 'ws_aps');
    d.stats = { ...d.stats, ammoPerShot: 3, magazine: 10, fireMode: 'semi', shotsPerSecond: 2 };
    expect(designToWeapon(d, [], art).studio?.ammoPerShot).toBe(3);
    const { g, peek } = arm(d);
    const left: number[] = [];
    for (let i = 0; i < 4; i++) {
      g.simulate({ fire: true }, 0.05);
      g.simulate({}, 0.6);
      left.push(peek.mags[d.id] ?? -1);
      if (peek.reloadLeft > 0) break;
    }
    expect(left.slice(0, 4)).toEqual([7, 4, 1, 0]);
  });

  it('a plain studio weapon and the game\'s own use one round a shot, as before', () => {
    const d = newDesign('pistol', 'Plain', 'ws_pp');
    const w = designToWeapon(d, [], art);
    expect([w.studio?.infinite, w.studio?.ammoPerShot]).toEqual([undefined, undefined]);
    const { g, peek } = arm(d);
    const full = peek.mags[d.id];
    g.simulate({ fire: true }, 0.05);
    g.simulate({}, 0.5);
    expect(peek.mags[d.id]).toBe(full - 1);
    const defs = (g as unknown as { defs: Record<string, WeaponDef> }).defs;
    for (const id of ALL_WEAPON_IDS.filter((x) => !x.startsWith('ws_'))) expect([defs[id].infinite, defs[id].ammoPerShot], id).toEqual([undefined, undefined]);
  });
});

describe('Weapon Studio hits online', () => {
  it('the host lets a guest\'s headshot or critical hit through, up to a critical headshot; other weapons as before', () => {
    const d = newDesign('sniper', 'Net', 'ws_net');
    d.stats = { ...d.stats, damage: 100, headshot: 2, critChance: 10, critMult: 1.5 };
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    const base = createLevel('Net', 12, 8);
    let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 10, h: 6 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    f = placeThing(f, 'exit', { x: 8, y: 3 }, 0, 'exit');
    const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 3 }, 0);
    const g = headlessGame(level, { settings: defaultSettings('', level.id) });
    const peek = g as unknown as { defs: Record<string, WeaponDef>; guestHitMost(t: unknown, def: WeaponDef): number };
    const t = { powers: new Map() };
    // A critical headshot: 100 × 2 × 1.5, with the usual 15% of spread and 1 to spare.
    expect(peek.guestHitMost(t, peek.defs[d.id])).toBeCloseTo(100 * 1.15 * 2 * 1.5 + 1);
    // The game's own weapons: exactly as before.
    expect(peek.guestHitMost(t, peek.defs.pistol)).toBeCloseTo(peek.defs.pistol.damage * 1.15 + 1);
    // No crit chance: the headshot alone.
    const noCrit = newDesign('sniper', 'Net2', 'ws_net2');
    noCrit.stats = { ...noCrit.stats, damage: 100, headshot: 2, critChance: 0, critMult: 5 };
    registerProjectWeapons({ weapons: [noCrit], assets: [] }, art);
    const g2 = headlessGame(level, { settings: defaultSettings('', level.id) });
    const p2 = g2 as unknown as typeof peek;
    expect(p2.guestHitMost(t, p2.defs[noCrit.id])).toBeCloseTo(100 * 1.15 * 2 + 1);
  });
});

describe('Weapon Studio: knockback and stagger in the game', () => {
  const yard = (d: WeaponDesign, wallAt?: number) => {
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    const base = createLevel('Yard', 40, 9);
    // A room 38 cells long (or shorter, so its far wall is right behind the zombie).
    const w = wallAt ?? 38;
    let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w, h: 7 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    f = placeThing(f, 'enemy_zombie', { x: 7, y: 3 }, 180, 'z1');
    f = placeThing(f, 'exit', { x: 2, y: 5 }, 0, 'exit');
    const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 3 }, 0);
    const g = headlessGame(level, { settings: defaultSettings('', level.id) });
    type E = { id: string; x: number; y: number; z: number; health: number; mode: string; def: { height: number; boss?: boolean } };
    const peek = g as unknown as {
      enemies: E[];
      defs: Record<string, WeaponDef>;
      me: unknown;
      player: { x: number; y: number; eyeZ: number };
      resolveShot(s: unknown, def: WeaponDef, eye: { x: number; y: number; z: number }, d: { x: number; y: number; z: number }): void;
    };
    const z = () => peek.enemies.find((x) => x.id === 'z1')!;
    const shoot = () => {
      const e = z();
      e.health = 10_000;
      const p = peek.player;
      const eye = { x: p.x, y: p.y, z: p.eyeZ };
      const flat = Math.hypot(e.x - eye.x, e.y - eye.y);
      peek.resolveShot(peek.me, peek.defs[d.id], eye, { x: (e.x - eye.x) / flat, y: (e.y - eye.y) / flat, z: (e.z + e.def.height * 0.5 - eye.z) / flat });
    };
    return { g, z, shoot };
  };

  it('a hit pushes the enemy back along the shot, by the design\'s cells, shared by the pellets', () => {
    const d = newDesign('shotgun', 'Push', 'ws_kb');
    d.stats = { ...d.stats, knockback: 1.4, stagger: 0, pellets: 7, spread: 0 };
    expect(designToWeapon(d, [], art).studio?.hit?.knockback).toBe(1.4);
    const { z, shoot } = yard(d);
    const x0 = z().x;
    for (let i = 0; i < 7; i++) shoot(); // seven pellets: one shot's push
    expect(z().x - x0).toBeCloseTo(1.4, 1);
    expect(Math.abs(z().y - 3.5)).toBeLessThan(0.05);
  });

  it('a wall stops the push; a boss stands its ground', () => {
    const d = newDesign('hammer', 'Wall', 'ws_kw');
    d.stats = { ...d.stats, knockback: 5, stagger: 0, range: 40 };
    // The room ends a cell behind the zombie.
    const { z, shoot } = yard(d, 9);
    shoot();
    expect(z().x).toBeLessThan(9 - 0.2);
    expect(z().x).toBeGreaterThan(7.5);
    const b = yard(d);
    b.z().def = { ...b.z().def, boss: true };
    const bx = b.z().x;
    b.shoot();
    expect(b.z().x).toBe(bx);
  });

  it('a certain stagger makes it flinch every hit; none without it', () => {
    const d = newDesign('assault-rifle', 'Stun', 'ws_st');
    d.stats = { ...d.stats, stagger: 100, knockback: 0 };
    const { g, z, shoot } = yard(d);
    for (let i = 0; i < 4; i++) {
      g.simulate({}, 0.6); // over the last flinch
      shoot();
      expect(z().mode).toBe('pain');
    }
    const plain = newDesign('assault-rifle', 'Plain', 'ws_st0');
    expect(designToWeapon(plain, [], art).studio?.hit).toBeUndefined();
  });
});

describe('Weapon Studio: damage over time in the game', () => {
  const pit = (d: WeaponDesign) => {
    registerProjectWeapons({ weapons: [d], assets: [] }, art);
    const base = createLevel('Pit', 20, 9);
    let f = createRoom({ ...base.floors[0], things: [] }, { x: 0, y: 0, w: 18, h: 7 }, { wall: 'wall_concrete', floor: 'floor_concrete', ceiling: 'ceil_panels' });
    f = placeThing(f, 'enemy_zombie', { x: 6, y: 3 }, 180, 'z1');
    f = placeThing(f, 'exit', { x: 16, y: 5 }, 0, 'exit');
    const level = setMapPlayerStart({ ...base, floors: [f] }, f.id, { x: 2, y: 3 }, 0);
    const g = headlessGame(level, { settings: defaultSettings('', level.id) });
    type E = { id: string; health: number; mode: string; dot?: { dps: number; bites: number; kind: string; by: number } };
    const peek = g as unknown as { enemies: E[]; defs: Record<string, WeaponDef>; me: { slot: number }; studioImpact(def: WeaponDef, e: E, dx: number, dy: number, by: unknown): void };
    const z = () => peek.enemies.find((x) => x.id === 'z1')!;
    return { g, z, hit: () => peek.studioImpact(peek.defs[d.id], z(), 1, 0, peek.me), peek };
  };

  it('a hit sets it burning: half the damage a second every half second, for the design\'s seconds, then it stops', () => {
    const d = newDesign('energy', 'Burner', 'ws_dot');
    d.stats = { ...d.stats, dotDamage: 10, dotSeconds: 3, dotKind: 'fire', headshot: 1, critChance: 0 };
    expect(designToWeapon(d, [], art).studio?.hit?.dot).toEqual({ dps: 10, seconds: 3, kind: 'fire' });
    const { g, z, hit, peek } = pit(d);
    z().health = 1000;
    hit();
    expect(z().dot).toMatchObject({ dps: 10, bites: 6, kind: 'fire', by: peek.me.slot });
    g.simulate({}, 1.05);
    expect(1000 - z().health).toBe(10);
    g.simulate({}, 2.5);
    expect(1000 - z().health).toBe(30);
    expect(z().dot).toBeUndefined();
    g.simulate({}, 2);
    expect(1000 - z().health).toBe(30);
  });

  it('it can kill (counted for the player), and the alien weapon\'s own poison reaches the game', () => {
    const d = newDesign('energy', 'Burner', 'ws_dot2');
    d.stats = { ...d.stats, dotDamage: 40, dotSeconds: 4, dotKind: 'shock' };
    const { g, z, hit } = pit(d);
    z().health = 30;
    const kills = g.state().kills;
    hit();
    g.simulate({}, 2);
    expect(z().mode).toBe('dead');
    expect(z().dot).toBeUndefined();
    expect(g.state().kills).toBe(kills + 1);
    const alien = designToWeapon(newDesign('alien', 'A', 'ws_al'), [], art);
    expect(alien.studio?.hit?.dot).toEqual({ dps: 4, seconds: 3, kind: 'poison' });
    // Bullets and pellets do not offer it, so it never reaches them.
    const gun = newDesign('assault-rifle', 'G', 'ws_g');
    gun.stats = { ...gun.stats, dotDamage: 10, dotSeconds: 3 };
    expect(designToWeapon(gun, [], art).studio?.hit).toBeUndefined();
  });
});
