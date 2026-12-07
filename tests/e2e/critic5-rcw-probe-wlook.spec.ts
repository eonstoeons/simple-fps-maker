/**
 * critic5-rcw probe (not a held-out test): pack weapons in hand, aimed, firing and reloading, with green alien hands
 * (Game settings → Hands), beside the game's own weapon of the same base. Contact sheets of screenshots.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const DIR = '.agents/critic5-rcw/shots/weapons';
mkdirSync(DIR, { recursive: true });

/** [pack weapon, classic of the same base] across every kind and pack file. */
const PAIRS: [string, string][] = [
  ['compact_pistol', 'pistol'],
  ['service_revolver', 'magnum'],
  ['flare_pistol', 'grenade'],
  ['dual_pistols', 'pistol'],
  ['military_rifle', 'rifle'],
  ['burst_rifle', 'rifle'],
  ['tactical_smg', 'smg'],
  ['dual_smgs', 'smg'],
  ['slug_shotgun', 'shotgun'],
  ['sawed_off', 'double'],
  ['precision_rifle', 'sniper'],
  ['lever_rifle', 'sniper'],
  ['rotary_cannon', 'minigun'],
  ['multi_rocket', 'rocket'],
  ['laser_pistol', 'pistol'],
  ['scifi_sniper', 'sniper'],
  ['freeze_gun', 'plasma'],
  ['nail_gun', 'smg'],
  ['tether_gun', 'crossbow'],
  ['fire_staff', 'rocket'],
  ['lightning_staff', 'rifle'],
  ['elemental_staff', 'shotgun'],
  ['militarybow', 'recurve'],
  ['energybow', 'compound'],
  ['flint_javelin', 'longbow'],
  ['throwing_rock', 'shortbow'],
  ['throwing_star', 'handxbow'],
  ['blowgun', 'handxbow'],
  ['harpoon_gun', 'crossbow'],
  ['kukri', 'knife'],
  ['claymore', 'axe'],
  ['great_axe', 'axe'],
  ['flail', 'axe'],
  ['naginata', 'axe'],
  ['demon_blade', 'axe'],
  ['laser_blade', 'axe'],
  ['giant_greatsword', 'axe'],
  ['khopesh', 'axe'],
  ['frying_pan', 'axe'],
  ['shock_baton', 'axe'],
  ['sledgehammer', 'axe'],
];

const CLIP = { x: 160, y: 300, width: 1280, height: 640 };

async function arena(page: Page, hands: Record<string, unknown>): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (hands) => {
    const sfm = window.sfm;
    await sfm.newProject('Weapon looks', 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 24, wall: 'wall_concrete' });
    sfm.selectRoom(10, 8);
    sfm.setLight(80);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(20, 8, 'enemy_soldier', { angle: 180, props: { ambush: true } });
    sfm.setGameSettings({
      hands,
      aim: { mode: 'hold' },
      enemies: { soldier: { health: 10000, damage: 0 } },
      player: { startAmmo: { bullets: 300, shells: 60, heavy: 60, cells: 300, rockets: 30, grenades: 30, arrows: 60, bolts: 40 } },
    } as never);
  }, hands);
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

async function take(page: Page, id: string): Promise<string | null> {
  await page.evaluate((id) => {
    const p = window.sfm.play;
    p.give(id as never);
    p.simulate({ weapon: id as never }, 0.5);
  }, id);
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.picturesLoading), { timeout: 20_000 }).toBe(0);
  return page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 8.5);
    p.face(0, 0);
    p.setCondition(100, 0);
    return p.simulate({}, 1.2).viewFrame;
  });
}

async function shoot(page: Page, name: string): Promise<string> {
  const file = `${DIR}/${name}.png`;
  await page.screenshot({ path: file, clip: CLIP });
  return file;
}

interface Row {
  id: string;
  frames: Record<string, string | null>;
  files: Record<string, string>;
}

async function row(page: Page, id: string, tag: string): Promise<Row> {
  const frames: Record<string, string | null> = {};
  const files: Record<string, string> = {};
  frames.idle = await take(page, id);
  files.idle = await shoot(page, `${tag}-${id}-idle`);
  // Aimed: held one second.
  frames.aim = await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 1).viewFrame);
  files.aim = await shoot(page, `${tag}-${id}-aim`);
  const aimZoom = await page.evaluate(() => window.sfm.play.state()!.aim);
  frames.aimZoom = JSON.stringify(aimZoom);
  await page.evaluate(() => window.sfm.play.simulate({ aim: false }, 0.8));
  // Fired: one frame after the trigger (bows and throws: drawn 0.6 s, then let go).
  frames.fire = await page.evaluate(() => {
    const p = window.sfm.play;
    const s0 = p.state()!;
    const w = window.sfm.weapons().find((x) => x.id === s0.weapon);
    const draws = w && ['bow', 'thrown'].includes(w.kind) && ['shortbow', 'longbow', 'recurve', 'compound', 'huntbow', 'fantasybow', 'crudebow'].includes(w.base);
    if (draws) {
      p.simulate({ fire: true }, 0.6);
      return `draw:${p.state()!.viewFrame}`;
    }
    const spin = w?.spinUp;
    return p.fire(spin ? spin + 0.05 : 1 / 60).viewFrame;
  });
  files.fire = await shoot(page, `${tag}-${id}-fire`);
  frames.fire2 = await page.evaluate(() => window.sfm.play.simulate({ fire: false }, 1 / 60).viewFrame);
  await page.evaluate(() => window.sfm.play.simulate({}, 1.5));
  // Reloading: half way.
  frames.reload = await page.evaluate(() => {
    const p = window.sfm.play;
    p.simulate({ reload: true }, 1 / 60);
    const s = p.simulate({}, 0.3);
    return `${s.viewFrame} reloading=${s.reloading}`;
  });
  files.reload = await shoot(page, `${tag}-${id}-reload`);
  await page.evaluate(() => window.sfm.play.simulate({}, 3));
  return { id, frames, files };
}

/** A sheet: one row per weapon, columns idle / aim / fire / reload, each scaled to 240 x 120. */
async function sheet(page: Page, rows: Row[], out: string, title: string): Promise<void> {
  const cell = (f: string) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}" style="width:240px;height:120px;object-fit:cover;display:block">`;
  const html = `<html><body style="margin:0;background:#111;color:#eee;font:12px sans-serif"><div style="padding:4px">${title}</div><table style="border-collapse:collapse">${rows
    .map(
      (r) =>
        `<tr><td style="padding:2px 4px;width:120px;vertical-align:middle">${r.id}<br><span style="color:#888">${(r.frames.fire ?? '').replace(/^[a-z_]+\//, '')}</span></td>${['idle', 'aim', 'fire', 'reload'].map((k) => `<td style="padding:1px">${cell(r.files[k])}</td>`).join('')}</tr>`,
    )
    .join('')}</table></body></html>`;
  await page.setViewportSize({ width: 1110, height: 140 + rows.length * 124 });
  await page.setContent(html);
  await page.screenshot({ path: out, fullPage: true });
}

test('W1 contact sheets: pack weapons (green alien hands) and the classic of the same base', async ({ page, browser }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await arena(page, { skin: 'alien_green', gloves: 'none' });
  const packRows: Row[] = [];
  const classicRows: Row[] = [];
  const known = new Set(await page.evaluate(() => window.sfm.weapons().map((w) => w.id)));
  for (const [id, classic] of PAIRS) {
    if (!known.has(id)) {
      packRows.push({ id: `${id} (MISSING)`, frames: {}, files: {} });
      continue;
    }
    packRows.push(await row(page, id, 'pack'));
  }
  const classics = [...new Set(PAIRS.map(([, c]) => c))];
  for (const c of classics) classicRows.push(await row(page, c, 'classic'));
  writeFileSync(`${DIR}/frames.json`, JSON.stringify({ packRows, classicRows, errors }, null, 1));
  const sheetPage = await browser.newPage();
  const ok = packRows.filter((r) => r.files.idle);
  for (let i = 0; i < ok.length; i += 14) await sheet(sheetPage, ok.slice(i, i + 14), `${DIR}/../weapons-sheet-pack-${i / 14 + 1}.png`, `Pack weapons ${i + 1}-${Math.min(ok.length, i + 14)} (hands: alien green, no gloves): idle | aimed | fired | reloading`);
  await sheet(sheetPage, classicRows, `${DIR}/../weapons-sheet-classic.png`, 'Classic weapons (same hands): idle | aimed | fired | reloading');
  await sheetPage.close();
  console.log('W1 errors', JSON.stringify(errors));
  console.log('W1 frames', JSON.stringify(packRows.map((r) => [r.id, r.frames])));
});

test('W2 the dual melee weapons (melee-dual pack): in hand, and each hit of a light and a heavy swing', async ({ page, browser }) => {
  test.setTimeout(900_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const raw = JSON.parse(readFileSync('src/assets/builtin/weapons/packs/melee-dual.json', 'utf8')) as { weapons: Record<string, { hits?: unknown }> };
  const ids = Object.keys(raw.weapons);
  await arena(page, { skin: 'alien_green', gloves: 'none' });
  const known = new Set(await page.evaluate(() => window.sfm.weapons().map((w) => w.id)));
  const rows: Row[] = [];
  const info: Record<string, unknown> = {};
  for (const id of ids) {
    if (!known.has(id)) {
      info[id] = 'MISSING';
      continue;
    }
    const files: Record<string, string> = {};
    const frames: Record<string, string | null> = {};
    frames.idle = await take(page, id);
    files.idle = await shoot(page, `dual-${id}-idle`);
    const res: Record<string, unknown> = { expected: raw.weapons[id].hits };
    for (const [kind, keys] of [
      ['light', ['aim', 'fire']],
      ['heavy', ['reload']],
    ] as const) {
      await page.evaluate(() => {
        const p = window.sfm.play;
        p.teleport(6.5, 8.5);
        p.face(0, 0);
        p.moveEnemy(p.state()!.enemies[0].id, 7.3, 8.5);
        p.simulate({}, 0.5);
      });
      const hp = () => page.evaluate(() => window.sfm.play.state()!.enemies[0].health);
      let h0 = await hp();
      const hits: { t: number; f: string; dmg: number }[] = [];
      const seq: string[] = [];
      for (let t = 0; t < 100; t++) {
        const f = await page.evaluate(
          ([t, kind]) => {
            const p = window.sfm.play;
            const s = kind === 'heavy' ? p.simulate({ aim: t === 0 }, 1 / 60) : t === 0 ? p.fire(1 / 60) : p.simulate({}, 1 / 60);
            return (s.viewFrame ?? '').replace(/^.*\//, '');
          },
          [t, kind] as const,
        );
        if (seq.at(-1) !== f) seq.push(f);
        const h1 = await hp();
        if (h1 < h0) {
          hits.push({ t: t + 1, f, dmg: h0 - h1 });
          const k = keys[hits.length - 1];
          if (k) files[k] = await shoot(page, `dual-${id}-${kind}-hit${hits.length}`);
          h0 = h1;
        }
      }
      await page.evaluate(() => window.sfm.play.simulate({}, 1));
      res[kind] = { hits, seq: seq.join(' ') };
    }
    for (const k of ['aim', 'fire', 'reload']) files[k] ??= files.idle;
    frames.fire = JSON.stringify((res.light as { hits: { f: string }[] }).hits.map((h) => h.f));
    rows.push({ id, frames, files });
    info[id] = res;
  }
  const sheetPage = await browser.newPage();
  if (rows.length) await sheet(sheetPage, rows, `${DIR}/../weapons-sheet-dual.png`, 'Dual melee weapons (alien green hands): idle | light swing, 1st hit | light swing, 2nd hit | heavy swing hit');
  await sheetPage.close();
  console.log('W2', JSON.stringify(info));
  console.log('W2 errors', JSON.stringify(errors));
});

/**
 * W3: does aiming (or just holding) a weapon hide what the player aims at? Every non-melee weapon (library and the
 * game's own) in a room whose walls are plain magenta, nothing else in view: the share of the screen's middle
 * (a box 8 % of the height across, around the crosshair) that is no longer magenta, held and aimed.
 */
test('W3 every non-melee weapon: how much of the crosshair area its picture covers, held and aimed', async ({ page }) => {
  test.setTimeout(900_000);
  await page.addInitScript(() => {
    const w = window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } };
    w.__gl = { ctx: [] };
    const gc = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, opts?: unknown) {
      const c = (gc as (t: string, o?: unknown) => RenderingContext | null).call(this, type, opts);
      if (type === 'webgl2' && c && !w.__gl.ctx.includes(c as WebGL2RenderingContext)) w.__gl.ctx.push(c as WebGL2RenderingContext);
      return c;
    } as typeof gc;
  });
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Crosshair cover', 'empty');
    const rows = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#ff00ff'));
    const tex = await sfm.addArt('plain magenta', 'texture', rows, 'wall');
    if (!tex) throw new Error(JSON.stringify(sfm.lastError()));
    sfm.createRoom(4, 4, 30, 12, { roomHeight: 24, wall: tex });
    sfm.selectRoom(10, 9);
    sfm.setLight(100);
    sfm.setEnvironment({ fogDensity: 0 } as never);
    sfm.placePlayerStart(6, 10, 0);
    sfm.setGameSettings({
      hands: { skin: 'alien_green', gloves: 'none' },
      aim: { mode: 'hold' },
      player: { startAmmo: { bullets: 300, shells: 60, heavy: 60, cells: 300, rockets: 30, grenades: 30, arrows: 60, bolts: 40 } },
    } as never);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  const ids = await page.evaluate(() => {
    const melee = new Set(window.sfm.weapons({ kind: 'melee' }).map((w) => w.id));
    const own = Object.keys(window.sfm.gameSettings().weapons).filter((w) => !['knife', 'axe'].includes(w));
    return [...own, ...window.sfm.weapons().filter((w) => !melee.has(w.id)).map((w) => w.id)];
  });
  const res = await page.evaluate(async (ids) => {
    const p = window.sfm.play;
    p.holdTime(true);
    const gl = (window as unknown as { __gl: { ctx: WebGL2RenderingContext[] } }).__gl.ctx.at(-1)!;
    const cover = (s: () => void): number => {
      s();
      const W = gl.drawingBufferWidth;
      const H = gl.drawingBufferHeight;
      const r = Math.round(H * 0.04);
      const px = new Uint8Array(4 * (2 * r) * (2 * r));
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.readPixels(Math.round(W / 2) - r, Math.round(H / 2) - r, 2 * r, 2 * r, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let off = 0;
      for (let i = 0; i < px.length; i += 4) if (!(px[i] > px[i + 1] + 40 && px[i + 2] > px[i + 1] + 40)) off++;
      return Math.round((off / (px.length / 4)) * 100) / 100;
    };
    // Nothing in hand at all: the empty view (should be 0).
    const out: Record<string, { held: number; aimed: number; zoom: number; frame: string | null }> = {};
    for (const w of ids) {
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.6);
      for (let i = 0; i < 60 && p.state()!.picturesLoading > 0; i++) await new Promise((ok) => setTimeout(ok, 50));
      p.teleport(6.5, 10.5);
      p.face(0, 0);
      const held = cover(() => p.simulate({}, 0.8));
      let zoom = 1;
      let frame: string | null = null;
      const aimed = cover(() => {
        const s = p.simulate({ aim: true }, 1);
        zoom = s.aim.zoom;
        frame = s.viewFrame;
      });
      p.simulate({ aim: false }, 0.6);
      out[w] = { held, aimed, zoom, frame };
    }
    return out;
  }, ids);
  const bad = Object.entries(res)
    .filter(([, r]) => r.aimed > 0.5 || r.held > 0.3)
    .map(([w, r]) => `${w} held ${r.held} aimed ${r.aimed} (zoom ${r.zoom}, ${r.frame})`);
  console.log('W3 count', Object.keys(res).length);
  console.log('W3 covering', JSON.stringify(bad));
  console.log('W3 all', JSON.stringify(res));
  // Evidence: a few of the worst, aimed.
  const worst = Object.entries(res)
    .sort((a, b) => b[1].aimed - a[1].aimed)
    .slice(0, 6)
    .map(([w]) => w);
  for (const w of worst) {
    await page.evaluate((w) => {
      const p = window.sfm.play;
      p.simulate({ weapon: w as never }, 0.6);
      p.teleport(6.5, 10.5);
      p.face(0, 0);
      p.simulate({ aim: true }, 1);
    }, w);
    await page.screenshot({ path: `${DIR}/../aim-covers-${w}.png` });
    await page.evaluate(() => window.sfm.play.simulate({ aim: false }, 0.6));
  }
});

test('W4 evidence: weapons whose picture covers the crosshair (aimed or held), in the magenta room', async ({ page }) => {
  test.setTimeout(300_000);
  await page.addInitScript(() => localStorage.setItem('sfm.play.touch', 'off'));
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Crosshair cover 2', 'empty');
    const rows = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#ff00ff'));
    const tex = await sfm.addArt('plain magenta', 'texture', rows, 'wall');
    sfm.createRoom(4, 4, 30, 12, { roomHeight: 24, wall: tex! });
    sfm.selectRoom(10, 9);
    sfm.setLight(100);
    sfm.placePlayerStart(6, 10, 0);
    sfm.placeThing(30, 10, 'enemy_soldier', { angle: 180, props: { ambush: true } });
    sfm.setGameSettings({ hands: { skin: 'alien_green', gloves: 'none' }, aim: { mode: 'hold' }, enemies: { soldier: { health: 10000, damage: 0 } } } as never);
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  for (const [w, aim] of [
    ['bullpup_rifle', true],
    ['military_smg', true],
    ['throwing_darts', true],
    ['lmg', true],
    ['repeater', false],
    ['energy_pistol', false],
  ] as const) {
    await page.evaluate(async (w) => {
      const p = window.sfm.play;
      p.give(w as never);
      p.simulate({ weapon: w as never }, 0.6);
      for (let i = 0; i < 60 && p.state()!.picturesLoading > 0; i++) await new Promise((ok) => setTimeout(ok, 50));
      p.teleport(6.5, 10.5);
      p.face(0, 0);
      p.simulate({}, 0.8);
    }, w);
    if (aim) await page.evaluate(() => window.sfm.play.simulate({ aim: true }, 1));
    await page.screenshot({ path: `${DIR}/../${aim ? 'aim' : 'held'}-covers-${w}.png` });
    await page.evaluate(() => window.sfm.play.simulate({ aim: false }, 0.6));
  }
});
