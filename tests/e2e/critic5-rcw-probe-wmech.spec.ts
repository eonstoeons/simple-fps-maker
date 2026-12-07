/**
 * critic5-rcw probe (not a held-out test): how pack weapons work in play. WPN-16 rates for every single-round
 * weapon, numbers against the base, melee hit timing, thrown weapons, running out of the new ammunition kinds,
 * 30+ weapons on the number keys and wheel, a quick save mid-reload. Logs JSON and a few screenshots.
 */
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const SHOTS = '.agents/critic5-rcw/shots';
mkdirSync(SHOTS, { recursive: true });
const PACKS = resolve('src/assets/builtin/weapons/packs');
type Raw = { base: string; stats: { magazine: number }; hits?: { light?: string | string[]; heavy?: string }; anims?: Record<string, [string, number][]>; anim?: [string, number][] };
const RAW: Record<string, Raw> = Object.assign(
  {},
  ...readdirSync(PACKS)
    .filter((f) => f.endsWith('.json'))
    .map((f) => (JSON.parse(readFileSync(join(PACKS, f), 'utf8')) as { weapons?: Record<string, Raw> }).weapons ?? {}),
);

async function arena(page: Page, settings: Record<string, unknown> = {}): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (settings) => {
    const sfm = window.sfm;
    await sfm.newProject('Weapon mechanics', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 11, 'enemy_soldier', { angle: 180, props: { ambush: true } });
    sfm.setGameSettings({ enemies: { soldier: { health: 10000, damage: 0 } }, aim: { mode: 'hold' }, ...(settings as object) } as never);
  }, settings);
  await expect(page.getByTestId('editor')).toBeVisible();
}
async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}
const AMMO = { bullets: 300, shells: 60, heavy: 60, cells: 300, rockets: 30, grenades: 30, arrows: 60, bolts: 40 };

test('M1 WPN-16: every single-round weapon (game’s own and pack) fires at the rate Game settings shows', async ({ page }) => {
  test.setTimeout(900_000);
  await arena(page, { player: { startAmmo: AMMO } });
  // The Game settings Weapons tab, every weapon: the "with reloads" rate of each.
  await page.getByTestId('open-game-settings').click();
  await page.getByTestId('game-settings-tabs').getByText('Weapons', { exact: true }).click();
  const sel = page.locator('select').filter({ has: page.locator('option[value="all"]') }).first();
  if (await sel.count()) await sel.selectOption('all');
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${SHOTS}/wpn16-game-settings-all.png` });
  const labels = await page.evaluate(() =>
    Object.fromEntries(
      [...document.querySelectorAll('[data-testid^="gs-weapon-"][data-testid$="-real-rate"]')].map((e) => [
        e.getAttribute('data-testid')!.replace(/^gs-weapon-/, '').replace(/-real-rate$/, ''),
        Number(/≈ ([\d.]+)\/s/.exec(e.textContent ?? '')?.[1]),
      ]),
    ),
  );
  await page.getByTestId('game-settings-done').click();
  const single = await page.evaluate(() => {
    const set = window.sfm.gameSettings().weapons as Record<string, { magazine: number; archery?: { draw: number } }>;
    const melee = new Set(window.sfm.weapons({ kind: 'melee' }).map((w) => w.id).concat(['knife', 'axe']));
    const pack = window.sfm.weapons().filter((w) => !melee.has(w.id) && ((w.numbers as { magazine: number }).magazine <= 1 || ['bow'].includes(w.kind) || (w.kind === 'thrown' && ['shortbow', 'longbow'].includes(w.base))));
    const own = Object.keys(set).filter((w) => !melee.has(w) && (set[w].magazine <= 1 || (set[w].archery?.draw ?? 0) > 0));
    return [...own, ...pack.map((w) => w.id)];
  });
  const missingLabel = single.filter((w) => !(w in labels));
  await play(page);
  const rows = await page.evaluate(async (ids) => {
    const p = window.sfm.play;
    const out: { id: string; real: number; shots: number }[] = [];
    for (const w of ids) {
      p.give(w as never);
      const s0 = p.simulate({ weapon: w as never }, 0.6);
      const before = s0.reserve as Record<string, number>;
      for (const k of Object.keys(before)) if (before[k] < 30) p.setReserve(k as never, 30);
      p.teleport(6.5, 8.5);
      p.face(0, 0.05);
      const times: number[] = [];
      let shots = p.state()!.shots;
      for (let t = 1; t <= 60 * 40 && times.length < 6; t++) {
        const st = p.state()!;
        const release = st.draw >= 0.999;
        const s2 = release ? p.simulate({ fire: false }, 1 / 60) : p.fire(1 / 60);
        if (s2.shots > shots) {
          times.push(t / 60);
          shots = s2.shots;
        }
      }
      out.push({ id: w, real: times.length < 6 ? 0 : Math.round((5 / (times[5] - times[0])) * 1000) / 1000, shots: times.length });
      p.simulate({}, 0.5);
    }
    return out;
  }, single);
  const table = rows.map((r) => ({ ...r, label: labels[r.id] ?? null, off: labels[r.id] ? Math.round((r.real / labels[r.id] - 1) * 1000) / 10 : null }));
  console.log('M1 rows', JSON.stringify(table));
  console.log('M1 off by more than 5%', JSON.stringify(table.filter((r) => r.off === null || Math.abs(r.off) > 5)));
  console.log('M1 single-round weapons with no "with reloads" label', JSON.stringify(missingLabel));
});

test('M2 numbers against the base, real automatic rates, burst and spin-up', async ({ page }) => {
  test.setTimeout(300_000);
  await arena(page, { player: { startAmmo: AMMO } });
  const table = await page.evaluate(() => {
    const set = window.sfm.gameSettings().weapons as Record<string, { damage: number; shotsPerSecond: number; magazine: number; reload: number; range: number }>;
    return window.sfm.weapons().map((w) => {
      const b = set[w.base] ?? { damage: NaN, shotsPerSecond: NaN, magazine: NaN, reload: NaN, range: NaN };
      const n = w.numbers as { damage: number; shotsPerSecond: number; magazine: number; reload: number; range: number };
      const pel = (w.pellets ?? 1) as number;
      const dps = n.damage * n.shotsPerSecond;
      const bdps = b.damage * b.shotsPerSecond;
      return { id: w.id, kind: w.kind, base: w.base, dps: Math.round(dps), bdps: Math.round(bdps), ratio: Math.round((dps / bdps) * 100) / 100, n, b, pel, ammo: w.ammo };
    });
  });
  const odd = table.filter((r) => r.ratio > 2.5 || r.ratio < 0.4);
  console.log('M2 dps ratio outliers (pack vs base, damage x shots/s)', JSON.stringify(odd.map((r) => `${r.id}<${r.base}> ${r.dps} vs ${r.bdps} (x${r.ratio})`)));
  console.log('M2 ammo of magic and energy weapons', JSON.stringify(table.filter((r) => ['magic', 'energy'].includes(r.kind)).map((r) => `${r.id}:${r.ammo}`)));
  await play(page);
  const rates = await page.evaluate(() => {
    const p = window.sfm.play;
    const out: Record<string, unknown> = {};
    for (const w of ['military_rifle', 'gpmg', 'tactical_smg', 'burst_rifle', 'rotary_cannon', 'gatling', 'compact_pistol', 'nail_gun', 'freeze_gun']) {
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.6);
      p.teleport(6.5, 8.5);
      p.face(0, 0.05);
      const s0 = p.state()!.shots;
      // First shot time (spin-up), then shots in 1 s of holding.
      let first = -1;
      for (let t = 1; t <= 120; t++) {
        const s = p.fire(1 / 60);
        if (s.shots > s0) {
          first = t / 60;
          break;
        }
      }
      const s1 = p.state()!.shots;
      for (let t = 0; t < 60; t++) p.fire(1 / 60);
      const perSecond = p.state()!.shots - s1;
      p.simulate({}, 0.5);
      // One tap: how many shots?
      const s2 = p.state()!.shots;
      p.fire(1 / 60);
      p.simulate({}, 1);
      out[w] = { set: (window.sfm.weapons().find((x) => x.id === w)?.numbers as { shotsPerSecond: number } | undefined)?.shotsPerSecond, first, perSecond, tap: p.state()!.shots - s2 };
      p.simulate({ reload: true }, 3);
    }
    return out;
  });
  console.log('M2 rates', JSON.stringify(rates));
});

test('M3 melee: the light and heavy hits land on their hit pictures (many weapons)', async ({ page }) => {
  test.setTimeout(300_000);
  await arena(page);
  const ids = ['kukri', 'claymore', 'great_axe', 'flail', 'naginata', 'demon_blade', 'laser_blade', 'giant_greatsword', 'khopesh', 'frying_pan', 'shock_baton', 'sledgehammer', 'spear', 'brass_knuckles', 'power_fist', 'pike'];
  const expected = Object.fromEntries(ids.map((id) => [id, RAW[id]?.hits ?? null]));
  await play(page);
  const out = await page.evaluate(
    async ({ ids, expected }) => {
      const p = window.sfm.play;
      const res: Record<string, unknown> = {};
      for (const id of ids) {
        p.give(id as never);
        p.simulate({ weapon: id as never }, 0.6);
        for (let i = 0; i < 100 && p.state()!.picturesLoading > 0; i++) await new Promise((r) => setTimeout(r, 50));
        p.teleport(6.5, 8.5);
        p.face(0, 0);
        const e = p.state()!.enemies[0];
        p.moveEnemy(e.id, 7.3, 8.5);
        p.simulate({}, 1);
        const hp = () => p.state()!.enemies[0].health;
        const one = (aim: boolean) => {
          const h0 = hp();
          const seq: string[] = [];
          let landed: string | null = null;
          let at = -1;
          for (let t = 0; t < 90; t++) {
            const s = aim ? p.simulate({ aim: t === 0 }, 1 / 60) : t === 0 ? p.fire(1 / 60) : p.simulate({}, 1 / 60);
            const f = (s.viewFrame ?? '').replace(/^.*\//, '');
            if (seq.at(-1) !== f) seq.push(f);
            if (landed === null && hp() < h0) {
              landed = f;
              at = t + 1;
            }
          }
          p.simulate({}, 1);
          return { landed, at, dmg: h0 - hp(), seq: seq.join(' ') };
        };
        res[id] = { expected: expected[id], light: one(false), heavy: one(true) };
      }
      return res;
    },
    { ids, expected },
  );
  console.log('M3', JSON.stringify(out));
});

test('M4 thrown weapons fly, land or stick, and are picked up again; running out of each new ammunition kind', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const thrown = ['throwing_rock', 'flint_javelin', 'bronze_javelin', 'throwing_star', 'throwing_darts', 'blowgun', 'wooden_slingshot', 'hunting_slingshot', 'shepherds_sling', 'throwing_harpoon', 'harpoon_gun'];
  await arena(page, { weapons: Object.fromEntries(thrown.map((t) => [t, { archery: { recover: 100 } }])) });
  await play(page);
  const res: Record<string, unknown> = {};
  for (const id of thrown) {
    const r = await page.evaluate(async (id) => {
      const p = window.sfm.play;
      p.give(id as never);
      p.simulate({ weapon: id as never }, 0.6);
      for (let i = 0; i < 100 && p.state()!.picturesLoading > 0; i++) await new Promise((r) => setTimeout(r, 50));
      p.teleport(6.5, 6.5);
      p.face(0, 0.02);
      const AM: Record<string, string> = { Rocks: 'rocks', Javelins: 'javelins', 'Throwing stars': 'stars', Darts: 'darts', 'Blowgun darts': 'blowdarts', Harpoons: 'harpoons' };
      const ammo = AM[window.sfm.weapons().find((w) => w.id === id)!.ammo as string] ?? String(window.sfm.weapons().find((w) => w.id === id)!.ammo).toLowerCase();
      const before = p.state()!.reserve[ammo as never] as number;
      const mag0 = p.state()!.ammo;
      const pk0 = p.state()!.pickups.length;
      // Draw (if it draws) and let go.
      p.simulate({ fire: true }, 0.9);
      p.simulate({ fire: false }, 1 / 60);
      const pics = new Set<string>();
      let flying = 0;
      for (let i = 0; i < 90; i++) {
        const s = p.simulate({}, 1 / 30);
        for (const f of s.shotsFlying) {
          flying++;
          if (f.picture) pics.add(f.picture);
        }
      }
      const s = p.state()!;
      const lying = s.pickups.slice(pk0).filter((k) => !k.taken);
      const pick = lying[0];
      let back = null;
      if (pick) {
        const r0 = p.state()!.reserve[ammo as never] as number;
        p.teleport(pick.x, pick.y);
        p.simulate({}, 0.4);
        back = (p.state()!.reserve[ammo as never] as number) - r0;
      }
      return { ammo, before, mag0, pics: [...pics], flying, landed: lying.map((k) => ({ type: k.type, x: +k.x.toFixed(2), y: +k.y.toFixed(2), z: k.z })), back };
    }, id);
    res[id] = r;
  }
  // A javelin stuck in the wall and a rock on the floor, seen from near by.
  await page.evaluate(async () => {
    const p = window.sfm.play;
    p.give('flint_javelin' as never);
    p.simulate({ weapon: 'flint_javelin' as never }, 0.6);
    p.teleport(18.5, 8.5);
    p.face(0, 0);
    p.simulate({ fire: true }, 1);
    p.simulate({ fire: false }, 1 / 60);
    p.simulate({}, 1);
    p.teleport(21.5, 8.5);
    p.face(0, -0.1);
    p.simulate({}, 0.1);
  });
  await page.screenshot({ path: `${SHOTS}/thrown-javelin-stuck.png` });
  // Running out: own only the thrown weapon and the knife; no spare; throw what is in hand, then press fire again.
  const out: Record<string, unknown> = {};
  for (const id of ['throwing_rock', 'flint_javelin', 'throwing_star', 'throwing_darts', 'blowgun', 'harpoon_gun']) {
    await page.evaluate(() => window.sfm.play.restart());
    await page.evaluate(() => window.sfm.play.holdTime(true));
    const r = await page.evaluate(async (id) => {
      const p = window.sfm.play;
      p.give(id as never);
      p.simulate({ weapon: id as never }, 0.6);
      const AM: Record<string, string> = { Rocks: 'rocks', Javelins: 'javelins', 'Throwing stars': 'stars', Darts: 'darts', 'Blowgun darts': 'blowdarts', Harpoons: 'harpoons' };
      const ammo = AM[window.sfm.weapons().find((w) => w.id === id)!.ammo as string] ?? String(window.sfm.weapons().find((w) => w.id === id)!.ammo).toLowerCase();
      p.setReserve(ammo as never, 0);
      p.teleport(6.5, 6.5);
      p.face(180, 0);
      const seq: string[] = [];
      for (let i = 0; i < 8; i++) {
        p.simulate({ fire: true }, 0.9);
        const s = p.simulate({ fire: false }, 0.5);
        seq.push(`${s.weapon}:${s.ammo}/${s.reserve[ammo as never]}`);
      }
      const msg = document.querySelector('[data-testid=play-view]')!.textContent ?? '';
      return { ammo, seq, out: /Out of [a-z ]+\./i.exec(msg)?.[0] ?? null, now: p.state()!.weapon };
    }, id);
    out[id] = r;
  }
  console.log('M4 thrown', JSON.stringify(res));
  console.log('M4 out of ammo', JSON.stringify(out));
  console.log('M4 errors', JSON.stringify(errors));
});

test('M5 35 weapons owned: number keys, the mouse wheel and Q from the keyboard, and the HUD', async ({ page }) => {
  test.setTimeout(300_000);
  await arena(page, { player: { startAmmo: AMMO } });
  await play(page);
  const owned = await page.evaluate(() => {
    const p = window.sfm.play;
    const ids = window.sfm.weapons().map((w) => w.id);
    const pick = ids.filter((_, i) => i % 8 === 0).slice(0, 35);
    for (const id of pick) p.give(id as never);
    p.simulate({}, 0.5);
    return p.state()!.owned.length;
  });
  await page.evaluate(() => window.sfm.play.holdTime(false));
  await page.locator('[data-testid=play-canvas]').click();
  const seq: { key: string; weapon: string }[] = [];
  const press = async (key: string) => {
    await page.keyboard.press(key);
    await page.waitForTimeout(350);
    seq.push({ key, weapon: await page.evaluate(() => window.sfm.play.state()!.weapon) });
  };
  for (const k of ['Digit1', 'Digit1', 'Digit1', 'Digit2', 'Digit2', 'Digit4', 'Digit4', 'Digit6', 'Digit9', 'Digit9', 'Digit0', 'Digit0', 'Digit7', 'Digit8', 'Digit3', 'Digit5']) await press(k);
  for (let i = 0; i < 6; i++) {
    await page.mouse.wheel(0, 120);
    await page.waitForTimeout(350);
    seq.push({ key: 'wheel+', weapon: await page.evaluate(() => window.sfm.play.state()!.weapon) });
  }
  for (let i = 0; i < 3; i++) {
    await page.mouse.wheel(0, -120);
    await page.waitForTimeout(350);
    seq.push({ key: 'wheel-', weapon: await page.evaluate(() => window.sfm.play.state()!.weapon) });
  }
  await page.screenshot({ path: `${SHOTS}/weapons-35-owned-hud.png` });
  const slots = await page.evaluate(() => [...document.querySelectorAll('[data-testid^=play-slot-]')].map((e) => `${e.getAttribute('data-testid')}=${e.getAttribute('aria-label')}`));
  console.log('M5', JSON.stringify({ owned, seq, slots }));
});

test('M6 quick save in the middle of a reload, then quick load', async ({ page }) => {
  await arena(page, { player: { startAmmo: AMMO } });
  await play(page);
  const r = await page.evaluate(() => {
    const p = window.sfm.play;
    const out: Record<string, unknown> = {};
    for (const w of ['compact_pistol', 'slug_shotgun', 'flintlock_pistol', 'militarybow', 'flint_javelin', 'rotary_cannon']) {
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.6);
      p.teleport(6.5, 8.5);
      p.face(0, 0.05);
      p.fire(0.5);
      p.simulate({ fire: false }, 0.6);
      p.simulate({ reload: true }, 1 / 60);
      const mid = p.simulate({}, 0.2);
      const saved = p.quickSave();
      const at = { ammo: mid.ammo, reserve: { ...mid.reserve }, reloading: mid.reloading };
      const done = p.simulate({}, 4);
      const after = { ammo: done.ammo, reloading: done.reloading };
      const loaded = p.quickLoad()!;
      const l = { ammo: loaded.ammo, reserve: { ...loaded.reserve }, reloading: loaded.reloading, weapon: loaded.weapon };
      const fin = p.simulate({}, 4);
      out[w] = { saved, at, after, loaded: l, finished: { ammo: fin.ammo, reloading: fin.reloading } };
    }
    return out;
  });
  console.log('M6', JSON.stringify(r));
});

test('M7 a web export with three pack weapons (a thrown one at the start, two pickups), opened offline', async ({ page, browser }) => {
  test.setTimeout(600_000);
  const { mkdtempSync, rmSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { pathToFileURL } = await import('node:url');
  const out = mkdtempSync(join(tmpdir(), 'sfm-c5-'));
  const sizes: Record<string, number> = {};
  const pageErrors: string[] = [];
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && pageErrors.push(m.text()));
  const exportNow = async (name: string): Promise<string> => {
    await page.getByTestId('export-button').click();
    await expect(page.getByTestId('export-dialog')).toBeVisible();
    await page.getByTestId('export-platform-html').click();
    const sized = await page.getByTestId('export-size').waitFor({ timeout: 30_000 }).then(() => true, () => false);
    console.log('M7 export-size shown', name, sized, sized ? await page.getByTestId('export-size').textContent() : JSON.stringify(pageErrors));
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 300_000 }), page.getByTestId('export-go').click()]);
    const file = join(out, `${name}.html`);
    await download.saveAs(file);
    sizes[name] = statSync(file).size;
    await page.keyboard.press('Escape');
    return file;
  };
  try {
    await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Three pack weapons', 'empty');
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 24 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(22, 11, 'exit');
    });
    const plain = await exportNow('none');
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.placeThing(8, 8, 'weapon_precision_rifle' as never);
      sfm.placeThing(9, 8, 'weapon_rotary_cannon' as never);
      sfm.setGameSettings({ weapons: { flint_javelin: { start: true, archery: { recover: 100 } } } } as never);
    });
    const file = await exportNow('three');
    void plain;
    const ctx = await browser.newContext();
    await ctx.setOffline(true);
    const net: string[] = [];
    await ctx.route(/^(https?|wss?|ftp):/, (r) => {
      net.push(r.request().url());
      return r.abort();
    });
    const game = await ctx.newPage();
    const errors: string[] = [];
    game.on('pageerror', (e) => errors.push(String(e)));
    game.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await game.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
    await game.goto(pathToFileURL(file).href);
    await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 120_000 });
    await game.getByTestId('title-new').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
    const r = await game.evaluate(async () => {
      const p = window.sfm.play;
      p.holdTime(true);
      const s0 = p.state()!;
      const res: Record<string, unknown> = { start: s0.owned, weapon: s0.weapon };
      p.teleport(8.5, 8.5);
      p.simulate({}, 0.5);
      p.teleport(9.5, 8.5);
      p.simulate({}, 0.5);
      res.owned = p.state()!.owned;
      for (const w of ['flint_javelin', 'precision_rifle', 'rotary_cannon']) {
        p.simulate({ weapon: w as never }, 0.6);
        for (let i = 0; i < 50 && p.state()!.picturesLoading > 0; i++) await new Promise((ok) => setTimeout(ok, 100));
        const idle = p.simulate({}, 0.3);
        const aim = p.simulate({ aim: true }, 1);
        p.simulate({ aim: false }, 0.5);
        res[w] = { idle: idle.viewFrame, idleLoaded: idle.viewFrameLoaded, aim: aim.viewFrame, zoom: aim.aim.zoom };
      }
      // Throw a javelin at the east wall: what flies, and what it leaves.
      p.simulate({ weapon: 'flint_javelin' as never }, 0.6);
      p.teleport(10.5, 8.5);
      p.face(0, 0.05);
      const pk0 = p.state()!.pickups.length;
      p.simulate({ fire: true }, 1.2);
      p.simulate({ fire: false }, 1 / 60);
      const pics = new Set<string>();
      for (let i = 0; i < 60; i++) for (const f of p.simulate({}, 1 / 30).shotsFlying) if (f.picture) pics.add(f.picture);
      res.thrown = { pics: [...pics], left: p.state()!.pickups.slice(pk0).map((k) => k.type) };
      return res;
    });
    await game.evaluate(() => {
      window.sfm.play.teleport(19.5, 8.5);
      window.sfm.play.face(0, -0.1);
      window.sfm.play.simulate({}, 0);
    });
    await game.screenshot({ path: `${SHOTS}/export-offline-javelin.png` });
    console.log('M7', JSON.stringify({ sizes, r, net, errors }));
    await ctx.close();
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
