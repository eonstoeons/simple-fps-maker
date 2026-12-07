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
      enemies: { soldier: { health: 100000, damage: 0 } },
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
