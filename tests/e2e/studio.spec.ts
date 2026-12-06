/**
 * The Animation studio: drawing frame by frame with layers, by script
 * (window.studio) and with the mouse; sheets exported in the maker's format,
 * imported again, and animating in a map; enemies' side views and weapons'
 * reload animations in the game.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, readFileSync } from 'node:fs';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/play-shots';

/** An empty project with one long room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

const info = (page: Page) => page.evaluate(() => window.studio.info());

test('a four-frame walk drawn by script, exported, imported, and walking in a map', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Studio walk');
  const out = await page.evaluate(async () => {
    const st = window.studio;
    const start = st.open({ kind: 'enemy', w: 32, h: 48, name: 'Stomper' });
    const walk = start.animations.find((a) => a.name === 'walk')!.frames;
    // A body on layer 1 and legs on layer 2, the legs swinging a little more each frame.
    walk.forEach((f, i) => {
      st.ellipse(11, 0, 20, 9, '#c9a070', { frame: f, layer: 1, filled: true });
      st.setPixel(13, 4, '#ff2020', { frame: f, layer: 1 });
      st.setPixel(18, 4, '#ff2020', { frame: f, layer: 1 });
      st.rect(10, 10, 21, 30, '#6a8a3a', { frame: f, layer: 1, filled: true });
      const swing = [-4, -1, 4, 1][i];
      st.line(13, 31, 13 + swing, 47, '#3a2a1a', { frame: f, layer: 2 });
      st.line(18, 31, 18 - swing, 47, '#3a2a1a', { frame: f, layer: 2 });
    });
    st.copyFrame(walk[1], 0); // it stands like the second step
    st.setAnimation('walk', walk, { fps: 8, loop: true });
    const sheet = await st.exportSheet();
    const looks = st.looks().filter((l) => l.group === 'Enemies').length;
    st.close();
    return { walk, sheet, looks };
  });
  await expect(page.getByTestId('studio')).toBeHidden();
  expect(out.walk).toEqual([1, 2, 3, 4]);
  expect(out.looks).toBe(9);
  // The sheet: 12 frames of 32 × 48, eight to a row; its description is exactly what the maker reads.
  expect([out.sheet.width, out.sheet.height]).toEqual([256, 96]);
  expect(JSON.parse(out.sheet.json)).toEqual(out.sheet.sheet);
  expect(out.sheet.sheet.frameW).toBe(32);
  // Attack, pain and death were never drawn, so they are left out: the game uses idle or walk instead.
  expect(out.sheet.sheet.animations.map((a) => a.name)).toEqual(['idle', 'walk']);
  expect(out.sheet.png.startsWith('data:image/png;base64,')).toBe(true);

  // Import it into the project as a sheet and use it for the zombie.
  const id = await page.evaluate(async (s) => {
    const sfm = window.sfm;
    const id = await sfm.addSheet('Stomper', s.png, JSON.parse(s.json));
    sfm.setLook('enemy_zombie', id);
    return id;
  }, out.sheet);
  const asset = await page.evaluate((id) => window.sfm.art().find((a) => a.id === id)!, id);
  expect(asset.sheet!.animations.find((a) => a.name === 'walk')!.frames).toEqual([1, 2, 3, 4]);
  // Opened in the studio again, the pixels are where they were drawn.
  expect(await page.evaluate(async (id) => (await window.studio.edit(id), window.studio.getPixel(13, 4, { frame: 2, layer: 0 })), id)).toBe('#ff2020');
  expect(await page.evaluate(() => window.studio.getPixel(13 - 1, 47, { frame: 2, layer: 0 }))).toBe('#3a2a1a');
  await page.evaluate(() => window.studio.close());

  // In a map it walks: the frames shown change through the walk animation.
  await page.evaluate(() => {
    const zid = window.sfm.placeThing(18, 8, 'enemy_zombie', { angle: 180 })!;
    window.sfm.setThingProps(zid, { damage: 0 });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  const seen = await page.evaluate(() => {
    const p = window.sfm.play;
    p.holdTime(true);
    p.simulate({}, 0.2);
    const out: { frame: string; mode: string }[] = [];
    for (let i = 0; i < 30; i++) {
      const s = p.simulate({}, 0.05);
      out.push({ frame: s.enemies[0].frame, mode: s.enemies[0].mode });
    }
    return out;
  });
  const walking = new Set(seen.filter((s) => s.mode === 'chase').map((s) => s.frame));
  expect([...walking].every((f) => f.startsWith(`${id}#`))).toBe(true);
  expect(walking.size).toBeGreaterThanOrEqual(3);
  mkdirSync(SHOTS, { recursive: true });
  await page.getByTestId('play-view').screenshot({ path: `${SHOTS}/studio-walk.png` });
  expect(errors).toEqual([]);
});

test('the studio window: draw with the mouse, undo, frames, layers, save, reopen, download, import with its .json', async ({ page, browserName }, testInfo) => {
  void browserName;
  const errors = collectErrors(page);
  await arena(page, 'Studio window');
  await openTab(page, 'library');
  await page.getByTestId('lib-new-animation').click();
  await expect(page.getByTestId('st-start')).toBeVisible();
  await page.getByTestId('st-kind-enemy').click();
  mkdirSync(SHOTS, { recursive: true });
  await page.getByTestId('studio').screenshot({ path: `${SHOTS}/studio-start.png` });
  await page.getByTestId('st-views').getByRole('radio', { name: 'Front, side, back' }).click();
  await page.getByTestId('st-size').getByRole('radio', { name: '32', exact: true }).click();
  await page.getByTestId('st-begin').click();
  const canvas = page.getByTestId('st-canvas');
  await expect(canvas).toBeVisible();
  expect((await info(page)).animations.map((a) => a.name)).toContain('walk-side');

  // The window is centred, so it moves when it grows: measure the drawing before each use.
  const at = async (x: number, y: number) => {
    const box = (await canvas.boundingBox())!;
    return [box.x + ((x + 0.5) * box.width) / 32, box.y + ((y + 0.5) * box.height) / 32] as const;
  };
  const pixel = (x: number, y: number, layer?: number) =>
    page.evaluate(([x, y, layer]) => window.studio.getPixel(x, y, layer === undefined ? undefined : { layer }), [x, y, layer] as const);

  // The pencil.
  await page.mouse.click(...(await at(5, 6)));
  expect(await pixel(5, 6)).toBe('#d8402f');
  // A line, dragged.
  await page.getByTestId('st-tool-line').click();
  await page.mouse.move(...(await at(0, 20)));
  await page.mouse.down();
  await page.mouse.move(...(await at(10, 20)), { steps: 5 });
  await page.mouse.up();
  expect(await pixel(5, 20)).toBe('#d8402f');
  // Undo takes the line away; redo brings it back.
  await page.getByTestId('st-undo').click();
  expect(await pixel(5, 20)).toBe('');
  await page.getByTestId('st-redo').click();
  expect(await pixel(5, 20)).toBe('#d8402f');
  // The paint bucket, with another colour, inside a box.
  await page.getByTestId('st-tool-rect').click();
  await page.mouse.move(...(await at(14, 2)));
  await page.mouse.down();
  await page.mouse.move(...(await at(24, 12)), { steps: 4 });
  await page.mouse.up();
  await page.getByTestId('st-color').fill('#3060ff');
  await page.getByTestId('st-tool-fill').click();
  await page.mouse.click(...(await at(18, 6)));
  expect(await pixel(18, 6)).toBe('#3060ff');
  expect(await pixel(14, 2)).toBe('#d8402f');

  // Frames: duplicate this one; the copy has the drawing.
  const before = (await info(page)).animations.find((a) => a.name === 'idle')!.frames.length;
  await page.getByTestId('st-frame-dup').click();
  const after = await info(page);
  expect(after.animations.find((a) => a.name === 'idle')!.frames.length).toBe(before + 1);
  expect(await pixel(18, 6)).toBe('#3060ff');
  await expect(page.getByTestId('st-frames').locator('.st-frame')).toHaveCount(before + 1);
  // The walk seen from the side, in the timeline.
  await page.getByTestId('st-anim').selectOption('walk-side');
  await expect(page.getByTestId('st-frames').locator('.st-frame')).toHaveCount(4);

  // Layers: a new one on top; hiding it shows what is under it.
  await page.getByTestId('st-anim').selectOption('idle');
  await page.getByTestId('st-layer-add').click();
  const layers = (await info(page)).layers.length;
  expect(layers).toBe(4);
  const top = (await info(page)).layer;
  await page.getByTestId('st-tool-pencil').click();
  await page.getByTestId('st-color').fill('#00ff00');
  await page.mouse.click(...(await at(18, 6)));
  expect(await pixel(18, 6, top)).toBe('#00ff00');
  expect(await pixel(18, 6, -1)).toBe('#00ff00');
  await page.getByTestId(`st-layer-eye-${top}`).click();
  expect(await pixel(18, 6, -1)).toBe('#3060ff');
  await page.getByTestId(`st-layer-eye-${top}`).click();

  await page.getByTestId('studio').screenshot({ path: `${SHOTS}/studio-window.png` });
  // Closing with changes asks first.
  await page.getByTestId('studio').getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(page.getByTestId('st-closing')).toBeVisible();
  await page.getByTestId('st-keep').click();

  // Save to the project, as the zombie's look.
  await page.getByTestId('st-name').fill('Blue box');
  await page.getByTestId('st-use-for').selectOption('enemy_zombie');
  await page.getByTestId('st-save').click();
  await expect(page.getByTestId('st-save')).toContainText('Saved');
  const id = (await info(page)).assetId!;
  expect(id).toBeTruthy();
  const meta = await page.evaluate((id) => window.sfm.art().find((a) => a.id === id)!, id);
  expect(meta.name).toBe('Blue box');
  expect(meta.studio!.layers).toHaveLength(4);
  expect(await page.evaluate(() => window.sfm.gameSettings().looks.enemy_zombie)).toBe(id);

  // Downloads: the sheet and its .json description.
  const downloads: { name: string; path: string }[] = [];
  page.on('download', async (d) => {
    const path = testInfo.outputPath(d.suggestedFilename());
    await d.saveAs(path);
    downloads.push({ name: d.suggestedFilename(), path });
  });
  await page.getByTestId('st-dl-sheet').click();
  await expect.poll(() => downloads.length).toBe(2);
  const png = downloads.find((d) => d.name.endsWith('.png'))!;
  const json = downloads.find((d) => d.name.endsWith('.json'))!;
  expect(png.name).toBe('Blue-box.png');
  const description = JSON.parse(readFileSync(json.path, 'utf8'));
  expect(description).toMatchObject({ frameW: 32, frameH: 32 });
  expect(description.animations.find((a: { name: string }) => a.name === 'idle').frames).toHaveLength(before + 1);
  await page.getByTestId('st-dl-studio').click();
  await expect.poll(() => downloads.length).toBe(3);
  expect(downloads[2].name).toBe('Blue-box.sfmsprite');

  // Close; open it again from the library with its layers.
  await page.getByTestId('studio').getByRole('button', { name: 'Close', exact: true }).last().click();
  await expect(page.getByTestId('studio')).toBeHidden();
  await page.getByTestId(`art-edit-${id}`).click();
  await expect(page.getByTestId('st-canvas')).toBeVisible();
  const again = await info(page);
  expect(again.layers).toHaveLength(4);
  expect(await page.evaluate(() => window.studio.getPixel(5, 6, { frame: 0, layer: 1 }))).toBe('#d8402f');
  await page.getByTestId('studio').getByRole('button', { name: 'Close', exact: true }).last().click();

  // The sheet and its .json imported through the library come in with their animations.
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import-sheet').click();
  await (await chooser).setFiles([png.path, json.path]);
  await expect(page.getByTestId('sprite-sheet')).toBeVisible();
  await page.getByTestId('sheet-name').fill('Blue box copy');
  await page.getByTestId('sheet-save').click();
  await expect(page.getByTestId('sprite-sheet')).toBeHidden();
  const copy = await page.evaluate(() => window.sfm.art().find((a) => a.name === 'Blue box copy')!);
  expect(copy.sheet).toEqual(description);
  expect(errors).toEqual([]);
});

test('an enemy drawn from the side is mirrored for the other side; a weapon has its own reload animation', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Studio views');
  const ids = await page.evaluate(async () => {
    const st = window.studio;
    // An enemy in three views, each a different colour: front red, side green, back blue.
    const e = st.open({ kind: 'enemy', w: 16, h: 32, views: 'three', name: 'Views' });
    const colours: Record<string, string> = { '': '#ff0000', '-side': '#00ff00', '-back': '#0000ff' };
    for (const a of e.animations) {
      const view = /-side$|-back$/.exec(a.name)?.[0] ?? '';
      // The side view has a mark at its right edge: mirrored, it moves to the left.
      for (const f of a.frames) {
        st.rect(2, 4, 13, 31, colours[view], { frame: f, layer: 1, filled: true });
        if (view === '-side') st.rect(14, 10, 15, 14, '#ffffff', { frame: f, layer: 1, filled: true });
      }
    }
    const enemy = await st.save({ useFor: 'enemy_zombie' });
    // A weapon: idle grey, fire yellow, reload four frames of purple.
    const w = st.open({ kind: 'weapon', w: 32, h: 24, name: 'Purple gun' });
    for (const a of w.animations)
      for (const f of a.frames) st.rect(8, 6, 23, 23, a.name === 'fire' ? '#ffd000' : a.name === 'reload' ? '#9030c0' : '#808080', { frame: f, filled: true });
    const weapon = await st.save({ useFor: 'hand_pistol' });
    st.close();
    return { enemy, weapon, reload: w.animations.find((a) => a.name === 'reload')!.frames };
  });
  await page.evaluate(() => {
    const zid = window.sfm.placeThing(14, 8, 'enemy_zombie', { angle: 0 })!;
    window.sfm.setThingProps(zid, { speed: 0, damage: 0, aggression: 0, ambush: true });
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  const look = (x: number, y: number, face: number) =>
    page.evaluate(
      ([x, y, face]) => {
        const p = window.sfm.play;
        p.teleport(x, y);
        p.face(face);
        const e = p.simulate({}, 0.05).enemies[0];
        return { frame: e.frame, flip: e.flip, awake: e.awake };
      },
      [x, y, face] as const,
    );
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const info0 = await page.evaluate((id) => window.sfm.art().find((a) => a.id === id)!.sheet!, ids.enemy);
  const framesOf = (name: string) => info0.animations.find((a) => a.name === name)!.frames.map((f) => `${ids.enemy}#${f}`);
  // The zombie faces east (angle 0). From the east the player sees its front.
  const front = await look(19.5, 8.5, 180);
  expect(framesOf('idle')).toContain(front.frame);
  // From the north and the south: its side, mirrored on one of the two.
  const north = await look(14.5, 5.5, 90);
  const south = await look(14.5, 11.5, 270);
  expect(framesOf('idle-side')).toContain(north.frame);
  expect(framesOf('idle-side')).toContain(south.frame);
  expect(north.flip).not.toBe(south.flip);
  // From the west: its back.
  const back = await look(6.5, 8.5, 0);
  expect(framesOf('idle-back')).toContain(back.frame);
  await page.getByTestId('play-view').screenshot({ path: `${SHOTS}/studio-back.png` });

  // The pistol in hand is the purple gun; reloading plays its reload frames.
  const reloadFrames = await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(6.5, 11.5);
    p.face(0);
    p.simulate({ weapon: 'pistol' }, 0.8);
    const idle = p.state()!.viewFrame;
    p.fire(0.05);
    p.simulate({}, 0.4);
    p.simulate({ reload: true }, 0.05);
    const seen: string[] = [];
    for (let i = 0; i < 24; i++) seen.push(p.simulate({}, 0.05).viewFrame ?? '');
    return { idle, seen };
  });
  expect(reloadFrames.idle).toBe(`own/${ids.weapon}#0`);
  const shown = new Set(reloadFrames.seen.filter((f) => f.startsWith(`own/${ids.weapon}#`)).map((f) => Number(f.split('#')[1])));
  const reloadShown = ids.reload.filter((f) => shown.has(f));
  expect(reloadShown.length).toBeGreaterThanOrEqual(3);
  expect(errors).toEqual([]);
});
