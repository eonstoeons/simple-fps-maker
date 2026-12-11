/**
 * Effects: what a bullet does to metal, stone, wood, glass, earth and water; spent cases and
 * shotgun shells; tracers; explosions with debris and smoke; blood, ichor and oil; every
 * placeable effect (fires, steam, drips, sparks, portals, spell glows, bleeding walls, ghosts,
 * a possessed object, a fear zone, healing light); and how much a busy scene costs.
 *
 * Pictures checked: 'fx_sparks' 'fx_dust' 'fx_dirt' 'fx_glass' 'fx_powder' 'fx_acid' 'fx_frost'
 * 'fx_magic' 'fx_shield' 'fx_smoke' 'fx_trail' 'fx_debris' 'fx_ember' 'fx_spark' 'fx_blast'
 * 'fx_casing' 'fx_shell' 'fx_arc' 'fx_flame' 'fx_steam' 'fx_drip' 'fx_bleed' 'fx_heal' 'fx_sparkle'
 * 'fx_leaf' 'fx_mist' 'fx_gas' 'fx_gloom' 'fx_lava' 'fx_ghost' 'fx_shade' 'fx_wisp' 'fx_curse'
 * 'fx_holy' 'fx_tele' 'fx_orbfire' 'fx_orbice' 'fx_orbshock' 'fx_orbpoison' 'fx_orbholy'
 * 'fx_orbshadow' 'fx_portal' 'fx_runes' 'fx_summon' 'fx_barrier' 'fx_bloodwall' 'fx_flesh'
 * 'fx_nest' 'fx_brazier' 'fx_firebarrel' 'fx_vent' 'fx_wire'.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/effects-shots';
mkdirSync(SHOTS, { recursive: true });

/** Every placeable effect (the tests place each one). */
const EMITTER_IDS = [
  'emit_flames',
  'emit_brazier',
  'emit_firebarrel',
  'emit_smoke',
  'emit_steam',
  'emit_drip',
  'emit_sparks',
  'emit_arcs',
  'emit_motes',
  'emit_fireflies',
  'emit_insects',
  'emit_leaves',
  'emit_mist',
  'emit_gas',
  'emit_embers',
  'emit_lava',
  'emit_spores',
  'emit_radiation',
  'emit_magic',
  'emit_heal',
  'emit_portal',
  'emit_runes',
  'emit_summon',
  'emit_barrier',
  'emit_orbfire',
  'emit_orbice',
  'emit_orbshock',
  'emit_orbpoison',
  'emit_orbholy',
  'emit_orbshadow',
  'emit_blooddrip',
  'emit_bleedwall',
  'emit_flesh',
  'emit_nest',
  'emit_gloom',
  'emit_shadow',
  'emit_ghost',
  'emit_wisps',
  'emit_possessed',
  'emit_dread',
  'emit_curse',
  'emit_holy',
];

type State = NonNullable<Awaited<ReturnType<typeof window.sfm.play.state>>>;

const sim = (page: Page, seconds: number, controls: Record<string, unknown> = {}) =>
  page.evaluate(([c, s]) => window.sfm.play.simulate(c as never, s as number), [controls, seconds] as const);
/** Stand somewhere looking a way, and wait a moment (so the gun is ready to fire again). */
const look = (page: Page, x: number, y: number, angle: number, pitch = 0) =>
  page.evaluate(
    ([x, y, a, p]) => {
      window.sfm.play.teleport(x, y);
      window.sfm.play.face(a, p);
      return window.sfm.play.simulate({}, 0.6);
    },
    [x, y, angle, pitch] as const,
  );

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

/**
 * A long hall (inside x 3…24, y 3…12). Its east wall is metal at y 3…4, wood at y 5…6, glass at
 * y 7…8 and concrete beyond; grass at x 8…9, y 10…11; shallow water at x 14…16, y 9…11.
 */
async function range(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Effects range', 'empty');
    const cells = (x0: number, y0: number, x1: number, y1: number) => {
      const out: { x: number; y: number }[] = [];
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push({ x, y });
      return out;
    };
    sfm.createRoom(2, 2, 24, 12, { wall: 'wall_concrete', roomHeight: 16 });
    sfm.paint(cells(25, 3, 25, 4), 'wall', 'wall_metal');
    sfm.paint(cells(25, 5, 25, 6), 'wall', 'wall_wood');
    sfm.paint(cells(25, 7, 25, 8), 'wall', 'wall_glass');
    sfm.paint(cells(8, 10, 9, 11), 'floor', 'floor_grass');
    sfm.setWater({ x: 14, y: 9, w: 3, h: 3 }, { depth: 'shallow' });
    sfm.placePlayerStart(4, 4, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('effects: bullets mark each surface, guns throw cases, tracers, explosions, blood', async ({ page }) => {
  const errors = collectErrors(page);
  await range(page);
  await play(page);

  // Pistol at the metal wall: sparks (and now and then a ricochet).
  await look(page, 20.5, 3.5, 0);
  let s: State = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.fx.made.sparks).toBe(1);
  expect(s.fx.kinds.sparks).toBe(1);
  expect(s.puffs).toBe(1);
  // A spent case flew out to the right and falls to the floor.
  expect(s.fx.made.casing).toBe(1);
  expect(s.fx.kinds.casing).toBe(1);
  await page.screenshot({ path: `${SHOTS}/e01-metal-sparks.png` });
  s = await sim(page, 1.2);
  expect(s.fx.kinds.casing).toBe(1);
  await page.screenshot({ path: `${SHOTS}/e02-casing-on-floor.png` });

  // Wood: chips. Glass: shards. Concrete: dust.
  await look(page, 20.5, 5.5, 0);
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.fx.made.splinter).toBe(1);
  await look(page, 20.5, 7.5, 0);
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.fx.made.glass).toBe(1);
  await page.screenshot({ path: `${SHOTS}/e03-glass.png` });
  await look(page, 20.5, 10.5, 0);
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.fx.made.dust).toBe(1);
  await page.screenshot({ path: `${SHOTS}/e04-concrete-dust.png` });

  // Looking down at the grass: earth flies up. Into the water: a splash.
  await look(page, 7.6, 10.5, 0, -0.6);
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.fx.made.dirt).toBe(1);
  await page.screenshot({ path: `${SHOTS}/e05-grass-dirt.png` });
  await look(page, 13.6, 10, 0, -0.6);
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.fx.made.ripple).toBe(1);

  // A shotgun throws a red shell; the minigun shows tracers.
  await page.evaluate(() => {
    window.sfm.play.give('shotgun');
    window.sfm.play.simulate({ weapon: 'shotgun' }, 1);
  });
  await look(page, 12.5, 5, 0);
  s = await page.evaluate(() => window.sfm.play.fire(0.03));
  expect(s.weapon).toBe('shotgun');
  expect(s.puffs).toBeGreaterThanOrEqual(4);
  // The pump shotgun's shell comes out when the pump is worked (its second firing picture, 0.08 s after the shot:
  // weapon feel, src/project/feel.ts), not on the shot itself.
  expect(s.fx.made.shell ?? 0).toBe(0);
  s = await sim(page, 0.1);
  expect(s.fx.made.shell).toBe(1);
  await page.screenshot({ path: `${SHOTS}/e06-shotgun-shell.png` });
  await page.evaluate(() => {
    window.sfm.play.give('minigun');
    window.sfm.play.simulate({ weapon: 'minigun' }, 1);
  });
  s = await page.evaluate(() => window.sfm.play.fire(1.2));
  expect(s.weapon).toBe('minigun');
  expect(s.fx.made.tracer).toBeGreaterThan(3);
  expect(s.fx.made.casing).toBeGreaterThan(8);

  // An explosion: a fireball, a bigger blast, debris, embers and smoke.
  await page.evaluate(() => window.sfm.play.simulate({}, 3));
  await look(page, 6, 7.5, 0);
  s = await page.evaluate(() => {
    window.sfm.play.effect('explosion', 12, 7.5, 0);
    return window.sfm.play.simulate({}, 0.15);
  });
  expect(s.explosions).toBe(1);
  expect(s.fx.kinds.blast).toBe(1);
  expect(s.fx.kinds.debris).toBeGreaterThan(2);
  await page.screenshot({ path: `${SHOTS}/e07-explosion.png` });
  s = await sim(page, 0.6);
  expect(s.fx.kinds.smoke).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/e08-explosion-smoke.png` });

  // Every hit effect by name, in a row: they all draw.
  await page.evaluate(() => window.sfm.play.simulate({}, 3));
  await look(page, 3.5, 7.6, 0);
  const kinds = [
    'blood',
    'ichor',
    'oil',
    'sparks',
    'dust',
    'splinter',
    'dirt',
    'glass',
    'powder',
    'acid',
    'frost',
    'magic',
    'shield',
    'zap',
    'arc',
    'holy',
    'curse',
    'heal',
    'sparkle',
  ];
  s = await page.evaluate((kinds) => {
    kinds.forEach((k, i) => window.sfm.play.effect(k, 9, 3.8 + i * 0.42, 3));
    return window.sfm.play.simulate({}, 0.05);
  }, kinds);
  for (const k of kinds) expect(s.fx.kinds[k], k).toBe(1);
  await page.screenshot({ path: `${SHOTS}/e09-hit-effects.png` });
  await expect(page.evaluate(() => window.sfm.play.effect('fireworks', 5, 5))).rejects.toThrow(/not an effect/);

  // The fear effect: a dark edge, never a flash.
  const before = await page.evaluate(() => window.sfm.play.sample());
  s = await page.evaluate(() => {
    window.sfm.play.fear(3, 1);
    return window.sfm.play.simulate({}, 0.8);
  });
  expect(s.fx.fear).toBeGreaterThan(1.5);
  await page.screenshot({ path: `${SHOTS}/e10-fear.png` });
  const during = await page.evaluate(() => window.sfm.play.sample());
  expect(during.brightness).toBeLessThanOrEqual(before.brightness * 1.05);
  expect(errors).toEqual([]);
});

/**
 * Every placeable effect in rows in a big hall (inside x 3…40, y 3…22), with a few against the
 * north wall, and a courtyard open to the sky (x 3…40, y 25…34) for leaves and fireflies.
 */
async function showroom(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (ids) => {
    const sfm = window.sfm;
    await sfm.newProject('Effects showroom', 'empty');
    sfm.createRoom(2, 2, 40, 22, { wall: 'wall_brick', roomHeight: 20 });
    sfm.createRoom(2, 24, 40, 12, { ceiling: 'sky' });
    sfm.placePlayerStart(4, 12, 0);
    ids.forEach((id, i) => {
      // Wall pictures go next to the north wall; the rest in rows of eight, three cells apart.
      const wall = id === 'emit_bleedwall' || id === 'emit_flesh';
      const x = wall ? (id === 'emit_bleedwall' ? 10 : 14) : 6 + (i % 8) * 4;
      const y = wall ? 3 : 6 + Math.floor(i / 8) * 3;
      const at = id === 'emit_leaves' || id === 'emit_fireflies' ? { x: id === 'emit_leaves' ? 10 : 16, y: 29 } : { x, y };
      const made = sfm.placeThing(at.x, at.y, 'decoration', { props: { art: id } });
      if (!made) throw new Error(`could not place ${id}`);
    });
    // A possessed chair: decorations next to the possessed effect shake.
    const i = ids.indexOf('emit_possessed');
    sfm.placeThing(6 + (i % 8) * 4, 6 + Math.floor(i / 8) * 3 + 1, 'decoration', { props: { art: 'deco_chair' } });
  }, EMITTER_IDS);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('placed effects: every one runs and is drawn; healing, fear and ghosts react to the player', async ({ page }) => {
  const errors = collectErrors(page);
  await showroom(page);
  const listed = await page.evaluate(() => window.sfm.effects().map((e) => e.id));
  expect(listed.sort()).toEqual([...EMITTER_IDS].sort());
  await play(page);
  let s: State = await sim(page, 2);
  for (const id of EMITTER_IDS) expect(s.fx.emitters[id], id).toBe(1);

  // First (before walking past it): healing light heals; a fear zone frightens.
  const heal = EMITTER_IDS.indexOf('emit_heal');
  const dread = EMITTER_IDS.indexOf('emit_dread');
  const at = (i: number) => ({ x: 6 + (i % 8) * 4 + 0.5, y: 6 + Math.floor(i / 8) * 3 + 0.5 });
  s = await page.evaluate((p) => {
    window.sfm.play.setCondition(50);
    window.sfm.play.teleport(p.x, p.y);
    return window.sfm.play.simulate({}, 3);
  }, at(heal));
  expect(s.health).toBeGreaterThan(55);
  s = await page.evaluate((p) => {
    window.sfm.play.teleport(p.x, p.y);
    return window.sfm.play.simulate({}, 0.6);
  }, at(dread));
  expect(s.fx.fear).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/p21-fear-zone.png` });
  // Let the fright pass before the pictures of the rows.
  await page.evaluate(() => {
    window.sfm.play.teleport(4, 12.5);
    window.sfm.play.simulate({}, 5);
  });

  // Walk along the rows and look at each group.
  const rows = Math.ceil(EMITTER_IDS.length / 8);
  for (let r = 0; r < rows; r++) {
    s = await page.evaluate(
      (y) => {
        window.sfm.play.teleport(4, y + 0.5);
        window.sfm.play.face(0, -0.05);
        return window.sfm.play.simulate({}, 1.5);
      },
      6 + r * 3,
    );
    await page.screenshot({ path: `${SHOTS}/p0${r + 1}-row${r + 1}.png` });
    // Close-ups from the side, so every effect is seen near.
    for (let c = 0; c < 8; c += 2) {
      const i = r * 8 + c;
      if (i >= EMITTER_IDS.length) break;
      await page.evaluate(
        ([x, y]) => {
          // Just short of the next row (so its effects are behind), and inside the hall.
          window.sfm.play.teleport(x, Math.min(y + 2.6, 22.6));
          window.sfm.play.face(270, 0.05);
          window.sfm.play.simulate({}, 1.2);
        },
        [6 + c * 4 + 2.5, 6 + r * 3 + 0.5],
      );
      await page.screenshot({ path: `${SHOTS}/p${r + 1}${c}-close-${EMITTER_IDS[i].slice(5)}-${EMITTER_IDS[i + 1]?.slice(5) ?? ''}.png` });
    }
  }
  // Something is drawn: specks (motes, fireflies, embers…) and lights.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(20, 9.5);
    window.sfm.play.face(180, 0);
    return window.sfm.play.simulate({}, 0.5);
  });
  expect(s.fx.points).toBeGreaterThan(20);

  // Bleeding and breathing walls on the north wall.
  await look(page, 12, 6.5, 270, 0.1);
  await sim(page, 4);
  await page.screenshot({ path: `${SHOTS}/p20-bleeding-wall.png` });

  // Leaves fall in the courtyard and fireflies blink.
  await look(page, 6, 29.5, 0, 0.1);
  s = await sim(page, 3);
  expect(s.fx.kinds.leaf ?? 0).toBeGreaterThan(0);
  await page.screenshot({ path: `${SHOTS}/p22-courtyard-leaves-fireflies.png` });
  expect(errors).toEqual([]);
});

test('a busy scene stays cheap: frame time with every effect, a blizzard and a minigun', async ({ page }) => {
  await showroom(page);
  await play(page);
  // Real frames for a while (time running), measured in the page.
  const measure = () =>
    page.evaluate(async () => {
      window.sfm.play.holdTime(false);
      const times: number[] = [];
      let last = performance.now();
      await new Promise<void>((done) => {
        const tick = () => {
          const now = performance.now();
          times.push(now - last);
          last = now;
          if (times.length < 120) requestAnimationFrame(tick);
          else done();
        };
        requestAnimationFrame(tick);
      });
      window.sfm.play.holdTime(true);
      // One game second of steps and a frame, timed.
      const t0 = performance.now();
      window.sfm.play.simulate({}, 1);
      const step = performance.now() - t0;
      times.sort((a, b) => a - b);
      return { median: times[60], p90: times[108], step };
    });
  // Plain: looking at an empty wall of the hall with no weather.
  await look(page, 38, 20.5, 90, 0);
  const plain = await measure();
  // Busy: every placed effect in view, a blizzard outside, and the minigun firing.
  await page.evaluate(() => {
    window.sfm.play.give('minigun');
    window.sfm.play.setWeather('blizzard', 100);
    window.sfm.play.simulate({ weapon: 'minigun' }, 1);
  });
  await look(page, 4, 12.5, 0, -0.05);
  const fired = await page.evaluate(() => window.sfm.play.fire(1));
  const busy = await measure();
  const s = await page.evaluate(() => window.sfm.play.state()!);
  await page.screenshot({ path: `${SHOTS}/p30-busy.png` });
  // Outdoors in the full blizzard, with the leaves and fireflies, still firing.
  await look(page, 6, 29.5, 0, 0.05);
  await page.evaluate(() => window.sfm.play.fire(1));
  const outdoor = await measure();
  const o = await page.evaluate(() => window.sfm.play.state()!);
  await page.screenshot({ path: `${SHOTS}/p31-busy-blizzard.png` });
  expect(o.fx.weather.particles).toBeGreaterThan(500);
  const n = (g: typeof s) => Object.values(g.fx.kinds).reduce((a, b) => a + b, 0);
  console.log(
    `frame time ms: plain median ${plain.median.toFixed(1)} p90 ${plain.p90.toFixed(1)} (1 s of steps ${plain.step.toFixed(0)} ms); ` +
      `busy hall median ${busy.median.toFixed(1)} p90 ${busy.p90.toFixed(1)} (1 s of steps ${busy.step.toFixed(0)} ms, effects ${n(s)}, specks ${s.fx.points}); ` +
      `blizzard courtyard median ${outdoor.median.toFixed(1)} p90 ${outdoor.p90.toFixed(1)} (1 s of steps ${outdoor.step.toFixed(0)} ms, effects ${n(o)}, weather particles ${o.fx.weather.particles})`,
  );
  expect(outdoor.step).toBeLessThan(600);
  expect(fired.fx.made.tracer).toBeGreaterThan(0);
  // The list of effects is capped.
  expect(Object.values(s.fx.kinds).reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(420);
  // A game second of steps with everything running stays well under a second.
  expect(busy.step).toBeLessThan(600);
});
