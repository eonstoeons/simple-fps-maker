/**
 * Critic 3 (API) held-out tests: written by the critic, never seen by the builder. Each states what
 * docs/AI_GUIDE.md, docs/SFM_API.md or tests/BAR.md promise; a failing test is a bug.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { createZip, readZip } from '../../src/project/zip';
import { cellPoint, collectErrors } from './helpers';

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

// ------------------------------------------------------------------------------------------------
// HO1 (AI_GUIDE "Floors, ceilings and room looks"): "`{ surfaces: ['floor'] }` changes only the floor."
test('HO1 applyRoomStyle with surfaces: [floor] changes only the floor, not the light', async ({ page }) => {
  await open(page, 'HO1');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    const look = () => {
      const c = sfm.getCell(5, 5)!;
      return { floor: c.floor, ceiling: c.ceiling, light: c.light, lightFx: c.lightFx ?? null, wall: sfm.getCell(2, 5)!.wall };
    };
    const before = look();
    sfm.applyRoomStyle({ x: 5, y: 5 }, 'abandoned_hospital', { surfaces: ['floor'] });
    return { before, after: look() };
  });
  expect(r.after.floor).toBe('floor_tile_cracked');
  expect({ ...r.after, floor: r.before.floor }, 'everything but the floor stays as it was').toEqual(r.before);
});

// ------------------------------------------------------------------------------------------------
// HO2 (SFM_API applyRoomStyle: "Doors, windows, holes in the floor, heights, water and objects stay";
// furniture goes "where it fits"): furniture never stands on a lift, in water or over a hole, and
// never on or right next to the player start.
test('HO2 furniture from applyRoomStyle keeps off lifts, water, holes and the player start', async ({ page }) => {
  await open(page, 'HO2');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10); // inside x 3..12, y 3..10
    sfm.placePlayerStart(4, 4, 0);
    sfm.setLift([{ x: 12, y: 3 }], { to: 8 });
    sfm.setWater({ x: 3, y: 9, w: 2, h: 2 }, { depth: 'shallow' });
    sfm.paint([{ x: 12, y: 10 }], 'floor', 'open');
    const res = sfm.applyRoomStyle({ x: 6, y: 6 }, 'lab', { furniture: true })!;
    const bad: string[] = [];
    for (const t of sfm.things()) {
      if (t.type === 'player_start') continue;
      const x = Math.floor(t.x);
      const y = Math.floor(t.y);
      const c = sfm.getCell(x, y)!;
      if (c.lift) bad.push(`${t.type} on the lift at (${x}, ${y})`);
      if (c.water) bad.push(`${t.type} in water at (${x}, ${y})`);
      if (c.floor === 'open') bad.push(`${t.type} over the hole at (${x}, ${y})`);
      if (Math.abs(t.x - 4.5) < 1 && Math.abs(t.y - 4.5) < 1) bad.push(`${t.type} on the player start's cell at (${x}, ${y})`);
    }
    return { furniture: res.furniture, bad };
  });
  expect(r.furniture).toBeGreaterThan(0);
  expect(r.bad).toEqual([]);
});

// ------------------------------------------------------------------------------------------------
// HO3 (API-M1's promise, "huge areas cost nothing", BAR 2 "nothing freezes"): naming a room by every
// cell in it is a long list, but the room calls must not freeze the page for seconds.
test('HO3 the room calls with a long list of cells in one room finish within a second', async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, 'HO3');
  const ms = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(1, 1, 40, 40); // inside 2..39: 1444 cells
    const cells: { x: number; y: number }[] = [];
    for (let y = 2; y < 40; y++) for (let x = 2; x < 40; x++) cells.push({ x, y });
    const time = (f: () => unknown) => {
      const t = performance.now();
      f();
      return Math.round(performance.now() - t);
    };
    return {
      applyRoomStyle: time(() => sfm.applyRoomStyle(cells, 'lab')),
      replaceTexture: time(() => sfm.replaceTexture('floor_lab', 'floor_grate', { rooms: cells })),
      resetRoomTextures: time(() => sfm.resetRoomTextures(cells)),
    };
  });
  console.log(JSON.stringify(ms));
  for (const [k, v] of Object.entries(ms)) expect.soft(v, `${k} with 1444 cells of one room (ms)`).toBeLessThan(1000);
});

// ------------------------------------------------------------------------------------------------
// HO4 (Part 11 "find missing materials, replace broken references"; SFM_API: from null is "every
// texture that does not exist"): after replaceTexture(null), sfm.problems() lists no missing texture,
// on walls and floors alike. And (SFM_API: "'open' only on floors") a wall cannot be made of 'open'
// (a hole): the game draws it as a plain wall, and neither the checker nor the repair finds it.
test('HO4 replaceTexture(null) repairs every texture the checker calls missing; open is no wall', async ({ page }) => {
  await open(page, 'HO4');
  const b64 = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.paint([{ x: 2, y: 5 }], 'wall', 'wall_brick');
    sfm.paint([{ x: 5, y: 5 }], 'floor', 'floor_grate');
    await sfm.save();
    return (await sfm.backupFile()).base64;
  });
  const entries = await readZip(new Uint8Array(Buffer.from(b64, 'base64')));
  const json = new TextDecoder().decode(entries.get('project.json')!).replaceAll('"wall_brick"', '"wall_gone"').replaceAll('"floor_grate"', '"floor_gone"');
  entries.set('project.json', new TextEncoder().encode(json));
  const broken = Buffer.from(await createZip([...entries].map(([name, data]) => ({ name, data })))).toString('base64');
  const r = await page.evaluate(async (b) => {
    const sfm = window.sfm;
    await sfm.importBackup(b);
    const missing = () =>
      sfm
        .problems()
        .filter((p) => p.id.startsWith('missing-texture'))
        .map((p) => p.message);
    const before = missing();
    const repaired = sfm.replaceTexture(null);
    const after = missing();
    let openWall = 'accepted';
    try {
      const v = sfm.applyRoomStyle({ x: 5, y: 5 }, { wall: 'open' });
      if (v === null) openWall = `null ${sfm.lastError()?.code}`;
    } catch (e) {
      openWall = `refused: ${(e as Error).message}`;
    }
    return { before, repaired: repaired?.replaced, after, openWall, wallNow: sfm.getCell(2, 5)!.wall };
  }, broken);
  console.log(JSON.stringify(r));
  expect(r.before.length).toBe(2);
  expect.soft(r.after, 'missing textures left after the repair').toEqual([]);
  expect.soft(r.openWall, "a wall of 'open'").toMatch(/^refused/);
});

// ------------------------------------------------------------------------------------------------
// HO5 (API-12, the owner's rule "never act while the owner is holding the mouse"): a Room-tool drag
// is the owner holding the mouse too. A call made meanwhile changes nothing and says busy, and the
// owner's room is built on the map they were drawing on.
test('HO5 while the owner drags out a room, calls answer busy and the room lands where they drew it', async ({ page }) => {
  await open(page, 'HO5');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    const second = sfm.addMap('empty', 'Second');
    sfm.switchMap(sfm.getProject()!.levels[0].id);
    sfm.setTool('room');
    return { first: sfm.getLevel()!.id, second };
  });
  const a = await cellPoint(page, 26, 26);
  const b = await cellPoint(page, 34, 32);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  const during = await page.evaluate((second) => {
    const sfm = window.sfm;
    const room = sfm.createRoom(14, 2, 6, 6);
    const roomCode = sfm.lastError()?.code ?? null;
    let switched = 'done';
    try {
      sfm.switchMap(second);
    } catch {
      switched = 'refused';
    }
    return { room, roomCode, switched, code: sfm.lastError()?.code ?? null };
  }, ids.second);
  await page.mouse.up();
  const after = await page.evaluate((ids) => {
    const sfm = window.sfm;
    sfm.switchMap(ids.first);
    const first = [sfm.getCell(26, 26)?.kind, sfm.getCell(14, 2)?.kind];
    sfm.switchMap(ids.second);
    const second = sfm.getCell(26, 26)?.kind;
    return { first, second };
  }, ids);
  expect
    .soft(during, 'calls made while the owner holds the mouse in a room drag')
    .toEqual({ room: false, roomCode: 'busy', switched: 'refused', code: 'busy' });
  expect.soft(after, "the owner's room is on the map they drew it on, and nothing else changed").toEqual({ first: ['wall', 'empty'], second: 'empty' });
});

// ------------------------------------------------------------------------------------------------
// HO6 (API-19 has no regression test): help with names that are Object's own keys, or not names,
// says so plainly; it never throws a raw TypeError.
test('HO6 help for constructor, __proto__, toString, a number and null is a plain message', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const r = await page.evaluate(() => {
    const out: Record<string, string> = {};
    for (const [k, v] of [
      ['constructor', 'constructor'],
      ['proto', '__proto__'],
      ['toString', 'toString'],
      ['hasOwnProperty', 'hasOwnProperty'],
      ['number', 5],
      ['null', null],
    ] as [string, unknown][]) {
      try {
        out[k] = `answered: ${String(window.sfm.help(v as string)).slice(0, 80)}`;
      } catch (e) {
        out[k] = `${(e as Error).name}: ${(e as Error).message}`;
      }
    }
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  for (const k of ['constructor', 'proto', 'toString', 'hasOwnProperty']) expect.soft(r[k], k).toMatch(/^SfmInputError: There is no sfm\./);
  for (const k of ['number', 'null']) expect.soft(r[k], k).not.toMatch(/^TypeError|is not a function|Cannot read/);
});

// ------------------------------------------------------------------------------------------------
// HO7 (API-18 has no regression test): every lastError code the code can set is in the docs'
// list and in sfm.help('lastError').
test('HO7 every error code the API can set is documented', async ({ page }) => {
  const files: string[] = [];
  const walk = (d: string) => {
    for (const f of readdirSync(d)) {
      const p = join(d, f);
      if (statSync(p).isDirectory()) walk(p);
      else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) files.push(p);
    }
  };
  walk(resolve('src'));
  const used = new Set<string>();
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    for (const m of s.matchAll(/\b(?:fail|failNull)\(\s*'([a-z_]+)'/g)) used.add(m[1]);
    // Adapted (FXB): the map generator's plan checks (src/project/generator/graph.ts) name their problems with a
    // `code:` too ('empty', 'unreachable'); those are never a lastError code (sfm.generator.plan() gives only their
    // messages, and generator calls fail through src/api/generatorApi.ts, which is still read here). So in the
    // generator only fail()/failNull() count.
    if (/[\\/]src[\\/]project[\\/]generator[\\/]/.test(f)) continue;
    for (const m of s.matchAll(/code:\s*'([a-z_]+)'/g)) used.add(m[1]);
  }
  expect(used.size).toBeGreaterThan(30);
  const top = readFileSync(resolve('docs/SFM_API.md'), 'utf8').slice(0, 5000);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const help = await page.evaluate(() => window.sfm.help('lastError'));
  const missing = [...used].filter((c) => !top.includes(`\`${c}\``) || !help.includes(`'${c}'`));
  expect(missing).toEqual([]);
  expect(help).not.toContain('nothing_changed');
});

// ------------------------------------------------------------------------------------------------
// HO8 (SFM_API: "A call that cannot work here answers false or null; sfm.lastError() says why"):
// the play calls that answer false or null say why, quick save and quick load too.
test('HO8 quick save and quick load that cannot work say why', async ({ page }) => {
  await open(page, 'HO8');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.placePlayerStart(4, 5, 0);
    sfm.placeThing(8, 5, 'exit');
    await sfm.play.start();
    sfm.play.holdTime(true);
    const load = [sfm.play.quickLoad(), sfm.lastError()?.code ?? null];
    sfm.play.damage(1000);
    const save = [sfm.play.quickSave(), sfm.lastError()?.code ?? null];
    sfm.play.stop();
    return { load, save };
  });
  expect.soft(r.load[0]).toBeNull();
  expect.soft(r.load[1], 'quickLoad with no quick save: lastError').not.toBeNull();
  expect.soft(r.save[0]).toBe(false);
  expect.soft(r.save[1], 'quickSave while dead: lastError').not.toBeNull();
});

// ------------------------------------------------------------------------------------------------
// HO9 (BAR 2: saves load back exactly what was saved; API-16/17's rule: a call never stores what the
// next load changes): a lift set out of range, and a lift whose floor is then raised to its top,
// read the same after save and reload.
test('HO9 lifts made by script read the same after save and reload', async ({ page }) => {
  await open(page, 'HO9');
  const before = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    let refused = '';
    try {
      sfm.setLift([{ x: 4, y: 4 }], { to: 500 });
    } catch (e) {
      refused = (e as Error).message;
    }
    sfm.setLift([{ x: 6, y: 4 }], { to: 8 });
    sfm.select([{ x: 6, y: 4 }]);
    sfm.setHeights({ floorHeight: 8 });
    const cells = JSON.stringify([sfm.getCell(4, 4), sfm.getCell(6, 4)]);
    await sfm.save();
    return { id: sfm.getProject()!.id, cells, refused };
  });
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  const after = await page.evaluate(async (id) => {
    if (window.sfm.getProject()?.id !== id) await window.sfm.openProject(id);
    return JSON.stringify([window.sfm.getCell(4, 4), window.sfm.getCell(6, 4)]);
  }, before.id);
  console.log(JSON.stringify({ before, after }));
  expect(after).toBe(before.cells);
});

// ------------------------------------------------------------------------------------------------
// HO10 (Part 11 examples as AI_GUIDE writes them): "a stained suspended ceiling" and "illuminated
// modular ceiling panels" found with the guide's own searches are what the owner asked for: a
// stained one, and a lit (white light panel) one.
test('HO10 the guide’s searches for the owner’s ceilings find what the owner asked for', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const r = await page.evaluate(() => {
    const first = (surface: string, words: string) => window.sfm.textures({ surface: surface as never, search: words })[0];
    const suspended = first('ceiling', 'suspended');
    const panel = first('ceiling', 'light panel');
    return { suspended: { id: suspended.id, name: suspended.name, tags: suspended.tags }, panel: { id: panel.id, name: panel.name, tags: panel.tags } };
  });
  console.log(JSON.stringify(r));
  expect
    .soft(
      r.suspended.tags.some((t) => /stain/.test(t)),
      `"stained suspended ceiling" → ${r.suspended.id} (${r.suspended.name})`,
    )
    .toBe(true);
  expect.soft(r.suspended.tags, `"stained suspended ceiling" → ${r.suspended.id}`).not.toContain('missing');
  expect.soft(r.panel.tags, `"illuminated modular ceiling panels" → ${r.panel.id} (${r.panel.name})`).not.toContain('dark');
});

// ------------------------------------------------------------------------------------------------
// HO11 (Part 13: "a material that disappears after export is not complete"): a room restyled and a
// texture replaced by script, saved and exported as a web page, is drawn with those textures in the
// exported game opened from a file with no network.
test('HO11 restyled rooms play the same in the web export opened offline', async ({ browser }, testInfo) => {
  test.setTimeout(240_000);
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  const errors = collectErrors(page);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const made = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('HO11 export', 'empty');
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(5, 6, 0);
    sfm.placeThing(11, 6, 'exit');
    const a = sfm.applyRoomStyle({ x: 6, y: 6 }, 'dungeon_cell');
    const b = sfm.replaceTexture('wall_dungeon', 'wall_brick', { surface: 'wall' });
    await sfm.save();
    await sfm.play.start();
    sfm.play.holdTime(true);
    const look = (pitch: number) => {
      sfm.play.teleport(6.5, 6.5, 0);
      sfm.play.face(0, pitch);
      return sfm.play.sample();
    };
    const s = { floor: look(-0.8), ceiling: look(0.8), wall: look(0) };
    return { a, b, s, cell: sfm.getCell(6, 6), wall: sfm.getCell(2, 6)!.wall };
  });
  await page.screenshot({ path: '.agents/critic3-api/shots/ho11-maker-wall.png' });
  await page.evaluate(() => window.sfm.play.stop());
  expect(made.cell!.floor).toBe('floor_dungeon');
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-go').click()]);
  const file = testInfo.outputPath('ho11.html');
  await download.saveAs(file);
  await ctx.setOffline(true);
  const game = await ctx.newPage();
  const gameErrors = collectErrors(game);
  await game.goto(pathToFileURL(file).href);
  await game.getByTestId('title-new').click();
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
  const played = await game.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    const look = (pitch: number) => {
      p.teleport(6.5, 6.5, 0);
      p.face(0, pitch);
      return p.sample();
    };
    return { floor: look(-0.8), ceiling: look(0.8), wall: look(0), gpu: p.gpu() };
  });
  await game.screenshot({ path: '.agents/critic3-api/shots/ho11-export-wall.png' });
  console.log(JSON.stringify({ editor: made.s, exported: played }).slice(0, 2000));
  // The same view in the maker's playtest and in the exported game: the same brightness and colour.
  for (const k of ['floor', 'ceiling', 'wall'] as const) {
    const a = made.s[k];
    const b = played[k];
    expect.soft(Math.abs(a.brightness - b.brightness), `${k}: brightness ${a.brightness} in the maker, ${b.brightness} exported`).toBeLessThan(0.08);
    const d = Math.max(...a.center.map((v, i) => Math.abs(v - b.center[i])));
    expect.soft(d, `${k}: centre colour ${a.center} in the maker, ${b.center} exported`).toBeLessThan(40);
  }
  expect(played.gpu.failed ?? 0).toBeFalsy();
  expect(gameErrors).toEqual([]);
  expect(errors).toEqual([]);
  await ctx.close();
});

// ------------------------------------------------------------------------------------------------
// HO12 (API-23 has only a probe that logs, no assertion): a document made by script with no text
// starts with one empty page, like the editor's, for every kind; and it reads the same after reopen.
test('HO12 story.addDocument with no text starts with one empty page, kept after reopen', async ({ page }) => {
  await open(page, 'HO12');
  const before = await page.evaluate(async () => {
    const sfm = window.sfm;
    const ids = [sfm.story.addDocument('A note'), sfm.story.addDocument('A screen', { kind: 'computer' })];
    await sfm.save();
    const docs = sfm.getProject()!.story.documents.filter((d) => ids.includes(d.id));
    return { id: sfm.getProject()!.id, pages: docs.map((d) => d.pages) };
  });
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  const after = await page.evaluate(async (id) => {
    if (window.sfm.getProject()?.id !== id) await window.sfm.openProject(id);
    return window.sfm.getProject()!.story.documents.map((d) => d.pages);
  }, before.id);
  expect(before.pages).toEqual([[{ text: '', image: null }], [{ text: '', image: null }]]);
  expect(after).toEqual(before.pages);
});
