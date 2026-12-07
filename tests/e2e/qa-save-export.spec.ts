/**
 * QSV (QA, area H): exported games from three representative projects, each opened from disk (file://) with the
 * network off and every http(s) request refused: it starts, plays, and has its textures, sounds, music and maps.
 * - a campaign-only game (sfm.exportGame), multiplayer off;
 * - a Horde + Deathmatch game (the Export window, with the mouse);
 * - the full project with a release preset that leaves things out (the Export window and sfm.exportGame): what it
 *   leaves out is really not in the file.
 */
import { expect, test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { collectErrors, newProject, openTab } from './helpers';
import { buildRich, fileBytes, inside, openGame, untilPlaying } from './qa-save-helpers';

/** A short WAV tone. */
function wav(seconds: number): Buffer {
  const rate = 8000;
  const n = Math.round(rate * seconds);
  const b = Buffer.alloc(44 + n);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28);
  b.writeUInt16LE(1, 32);
  b.writeUInt16LE(8, 34);
  b.write('data', 36);
  b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(60 * Math.sin((i / rate) * 2 * Math.PI * 440));
  return b;
}

/** The title screen offers these modes (Campaign is New game). */
async function titleOffers(game: Page): Promise<string[]> {
  const out: string[] = [];
  for (const [mode, id] of [
    ['campaign', 'title-new'],
    ['coop', 'title-coop'],
    ['horde', 'title-horde'],
    ['versus', 'title-multiplayer'],
  ])
    if (await game.getByTestId(id).isVisible()) out.push(mode);
  return out;
}

/** Export the web page with the Export window: Export → Web page → Export, saved to `path`. */
async function exportWithWindow(page: Page, path: string, preset?: string): Promise<void> {
  await page.getByTestId('export-button').click();
  await expect(page.getByTestId('export-dialog')).toBeVisible();
  if (preset) await page.getByTestId('export-include-choice').selectOption({ label: `Preset: ${preset}` });
  await page.getByTestId('export-platform-html').click();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), page.getByTestId('export-go').click()]);
  await download.saveAs(path);
  await expect(page.getByTestId('export-done')).toContainText('Saved');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('export-dialog')).toBeHidden();
}

async function exportWithApi(page: Page, path: string, preset?: string): Promise<void> {
  const f = await page.evaluate((p) => window.sfm.exportGame(p ? { preset: p } : {}), preset);
  expect(f, JSON.stringify(await page.evaluate(() => window.sfm.lastError()))).toBeTruthy();
  writeFileSync(path, Buffer.from(f!.base64, 'base64'));
}

/** Walk onto a cell from the cell before it (west of it). */
async function walkOnto(game: Page, x: number, y: number): Promise<void> {
  await game.evaluate(
    ([cx, cy]) => {
      const p = window.sfm.play;
      p.teleport(cx - 0.5, cy + 0.5);
      p.face(0);
      p.simulate({ forward: 1 }, 0.6);
    },
    [x, y],
  );
}

test('a campaign-only game: own art, own sound and a made tune, played offline from its first map into the next', async ({ page, browser }, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Campaign', 'starter-room');
  // An own sound, through the library's Import sound button.
  await openTab(page, 'library');
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.getByTestId('lib-import-sound').click()]);
  await chooser.setFiles({ name: 'Chime.wav', mimeType: 'audio/wav', buffer: wav(0.4) });
  await expect.poll(() => page.evaluate(() => window.sfm.sounds().length)).toBe(1);
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.setMultiplayer(false);
    const chime = sfm.sounds()[0].id;
    const rows = Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x ^ y) & 4 ? '#c04020' : '#401008')));
    const tex = (await sfm.addArt('QSV Brick', 'texture', rows, 'wall'))!;
    const tune = sfm.makeMusic({ mood: 'tense', genre: 'horror', seed: 3, name: 'QSV Dread' });
    const m1 = sfm.getProject()!.levels[0].id;
    sfm.paint(
      Array.from({ length: 9 }, (_, i) => ({ x: 17, y: 19 + i })),
      'wall',
      tex,
    );
    sfm.placeThing(29, 23, 'exit');
    sfm.setMapMusic(tune);
    sfm.story.addEvent('Chime', 'start', [{ do: 'sound', sound: chime }]);
    const m2 = sfm.newMap({ type: 'campaign', name: 'Second' }).id;
    sfm.placeThing(29, 23, 'exit');
    sfm.setMapMusic(chime); // the own sound as this map's music: it plays only if its file is in the game
    const ep = sfm.story.addEpisode('Only Episode', [m1, m2]);
    const camp = sfm.story.addCampaign('Solo Story', [ep]);
    return { chime, tex, tune, m1, m2, camp };
  });
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const path = info.outputPath('QSV Campaign.html');
  await exportWithApi(page, path);
  const g = await inside(fileBytes(path));
  expect(g.project.levels.map((l) => l.name)).toEqual(['Map 1', 'Second']);
  const tex = g.project.assets.find((a) => a.id === ids.tex)!;
  const chime = g.project.assets.find((a) => a.id === ids.chime)!;
  expect(g.files.has(tex.file!), 'the own texture file').toBe(true);
  expect(g.files.has(chime.file!), 'the own sound file').toBe(true);
  expect(g.project.assets.find((a) => a.id === ids.tune)?.kind).toBe('music');
  expect(errors).toEqual([]);

  const { game, errors: gameErrors, requests, close } = await openGame(browser, path);
  expect(await titleOffers(game)).toEqual(['campaign']);
  await game.getByTestId('title-new').click();
  await untilPlaying(game, ids.m1);
  // Its music plays (the made tune), its own sound played at the start, its own texture is on the walls.
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()!.audio.music), { timeout: 20_000 }).toBe('playing');
  expect(await game.evaluate(() => window.sfm.play.state()!.audio.musicLayer)).toBeGreaterThanOrEqual(0);
  await game.evaluate(() => {
    window.sfm.play.teleport(19.5, 23.5);
    window.sfm.play.face(180, 0);
  });
  await game.waitForTimeout(300);
  await game.screenshot({ path: info.outputPath('campaign-own-wall.png') });
  const px = await game.evaluate(() => window.sfm.play.sample());
  expect(px.coverage).toBeGreaterThan(0.5);
  await walkOnto(game, 29, 23);
  await untilPlaying(game, ids.m2);
  // The own sound (a WAV file in the game) plays as the second map's music.
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()!.audio.music), { timeout: 20_000 }).toBe('playing');
  expect(await game.evaluate(() => window.sfm.play.state()!.audio.musicLayer)).toBe(-1);
  await close();
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
});

test('a Horde + Deathmatch game exported with the Export window: only those modes, its rules kept, played offline with bots', async ({
  page,
  browser,
}, info) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Versus', 'starter-room');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.setMultiplayer(true);
    const duel = sfm.getProject()!.levels[0].id;
    sfm.setMapTypes(duel, { campaign: false, coop: false, deathmatch: true, team: false, horde: false });
    for (const [x, y] of [
      [20, 20],
      [28, 20],
      [20, 26],
      [28, 26],
    ])
      sfm.placeThing(x, y, 'start_dm');
    const pit = sfm.newMap({ type: 'horde', name: 'The Pit' }).id;
    sfm.setGameSettings({ multiplayer: { deathmatch: { fragLimit: 5, timeLimit: 3 }, horde: { waves: 3, refill: 'none', lives: 2 } } });
    return { duel, pit }; // (ids of the two maps)
  });
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const path = info.outputPath('QSV Versus.html');
  await exportWithWindow(page, path);
  const g = await inside(fileBytes(path));
  expect(g.project.settings.multiplayer.deathmatch).toMatchObject({ fragLimit: 5, timeLimit: 3 });
  expect(g.project.settings.multiplayer.horde).toMatchObject({ waves: 3, refill: 'none', lives: 2 });
  expect(errors).toEqual([]);

  for (const [mode, button, map] of [
    ['horde', 'title-horde', 'The Pit'],
    ['deathmatch', 'title-multiplayer', 'Map 1'],
  ] as const) {
    const { game, errors: gameErrors, requests, close } = await openGame(browser, path);
    expect(await titleOffers(game)).toEqual(['horde', 'versus']);
    await game.getByTestId(button).click();
    await game.getByTestId('mp-bots-menu').click();
    const pick = game.getByTestId(`mp-mode-${mode}`);
    if (await pick.isVisible()) await pick.click();
    const card = game.getByTestId('mp-map').getByRole('radio', { name: map });
    await card.click();
    await expect(card).toHaveAttribute('aria-checked', 'true');
    await game.getByTestId('mp-start-bots').click();
    await expect.poll(() => game.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 30_000 }).toBeGreaterThan(2);
    const match = await game.evaluate(() => window.sfm.play.match() as unknown as Record<string, unknown>);
    expect(match.mode).toBe(mode);
    writeFileSync(info.outputPath(`match-${mode}.json`), JSON.stringify(match, null, 2));
    await game.screenshot({ path: info.outputPath(`versus-${mode}.png`) });
    await close();
    expect(gameErrors).toEqual([]);
    expect(requests).toEqual([]);
  }
});

test('the full project with a release preset that leaves things out: only what it includes is in the game', async ({ page, browser }, info) => {
  test.setTimeout(300_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Full', 'starter-room');
  const rich = await buildRich(page);
  // Pictures only the left-out maps use.
  const only = await page.evaluate(async (r) => {
    const sfm = window.sfm;
    const rows = (c: string) => Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => c));
    const cellar = (await sfm.addArt('QSV Cellar Wall', 'texture', rows('#552200'), 'wall'))!;
    sfm.switchMap(r.maps.c4);
    sfm.paint([{ x: 17, y: 22 }], 'wall', cellar);
    const pit = (await sfm.addArt('QSV Pit Wall', 'texture', rows('#225500'), 'wall'))!;
    sfm.switchMap(r.maps.horde);
    sfm.paint([{ x: 17, y: 22 }], 'wall', pit);
    sfm.switchMap(r.maps.c1);
    sfm.exportPreset.save('Campaign A only', { campaigns: [r.campaigns[0]] });
    return { cellar, pit };
  }, rich);
  expect(await page.evaluate(() => window.sfm.save())).toBe(true);
  const sum = (await page.evaluate(() => window.sfm.exportSummary('Campaign A only')))!;
  expect(sum.summary).toMatchObject({ campaigns: 1, episodes: 2, uniqueMaps: 3, hordeMaps: 0, deathmatchMaps: 0, teamMaps: 0 });

  // The Export window with the preset chosen; and the API with the same preset: the same game.
  const viaWindow = info.outputPath('QSV Full (Campaign A only).html');
  await exportWithWindow(page, viaWindow, 'Campaign A only');
  const viaApi = info.outputPath('QSV Full (api).html');
  await exportWithApi(page, viaApi, 'Campaign A only');
  const w = await inside(fileBytes(viaWindow));
  const a = await inside(fileBytes(viaApi));
  expect(a.project.levels.map((l) => l.id)).toEqual(w.project.levels.map((l) => l.id));
  expect([...a.files.keys()].sort()).toEqual([...w.files.keys()].sort());

  // Only Campaign A: its three maps, its two episodes, its pictures and music.
  expect(w.project.levels.map((l) => l.name)).toEqual(['Map 1', 'Courtyard', 'Tower']);
  expect(w.project.campaigns.map((c) => c.name)).toEqual(['Campaign A']);
  expect(w.project.episodes.map((e) => e.name)).toEqual(['Episode A1', 'Episode A2']);
  expect(w.project.assets.map((x) => x.name).sort()).toEqual(['QSV Lamp', 'QSV Moss', 'QSV Tiles', 'QSV Tune']);
  for (const x of w.project.assets.filter((y) => y.kind !== 'music')) expect(w.files.has(x.file!), x.name).toBe(true);
  expect([...w.files.keys()].sort()).toEqual(
    w.project.assets
      .filter((y) => y.kind !== 'music')
      .map((y) => y.file!)
      .sort(),
  );
  // Nothing left out is named anywhere in it.
  for (const gone of [
    rich.maps.c4,
    rich.maps.coop,
    rich.maps.horde,
    rich.maps.arena,
    rich.episodes[2],
    rich.campaigns[1],
    only.cellar,
    only.pit,
    'Campaign B',
    'Cellar',
  ])
    expect(w.text, gone).not.toContain(gone);
  expect(w.project.settings.export.presets).toBeUndefined();
  // Kept: multiplayer rules, checkpoints, stairs, the second floor, events, dialogue, music.
  expect(w.project.settings.multiplayer.deathmatch).toMatchObject({ fragLimit: 7, startWith: 'pistol' });
  const c1 = w.project.levels[0];
  expect(c1.floors.length).toBe(2);
  expect(c1.floors.flatMap((f) => f.things).filter((t) => t.type === 'checkpoint').length).toBe(2);
  expect(c1.environment.music).toBe(rich.tune);
  expect(errors).toEqual([]);

  // The game offline: only Campaign and Co-op (Campaign A's maps are both); the first map plays with its story.
  const { game, errors: gameErrors, requests, close } = await openGame(browser, viaWindow);
  expect(await titleOffers(game)).toEqual(['campaign', 'coop']);
  await game.getByTestId('title-new').click();
  const said = await untilPlaying(game, rich.maps.c1);
  expect(said).toContain('Halt, who goes there?');
  const st = await game.evaluate(() => window.sfm.play.state()!);
  expect(st.checkpoints.length).toBe(2);
  await expect.poll(() => game.evaluate(() => window.sfm.play.state()!.audio.music), { timeout: 20_000 }).toBe('playing');
  // Up the stairs to the floor above.
  const z0 = st.z;
  const up = await game.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(19.5, 25.5);
    p.face(0, 0);
    return p.simulate({ forward: 1 }, 4);
  });
  writeFileSync(info.outputPath('stairs.json'), JSON.stringify({ z0, up }, null, 2));
  expect(up.z).toBeGreaterThan(z0 + 1);
  await game.screenshot({ path: info.outputPath('full-preset-playing.png') });
  await close();
  expect(gameErrors).toEqual([]);
  expect(requests).toEqual([]);
});

test('a preset that names a deleted episode: no crash, a plain warning in Export, and saving it again fixes it', async ({ page }, info) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await newProject(page, 'QSV Presets', 'starter-room');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const m1 = sfm.getProject()!.levels[0].id;
    const m2 = sfm.newMap({ type: 'campaign', name: 'Second' }).id;
    const e1 = sfm.story.addEpisode('One', [m1]);
    const e2 = sfm.story.addEpisode('Two', [m2]);
    sfm.story.addCampaign('Story', [e1, e2]);
    sfm.exportPreset.save('Both episodes', { episodes: [e1, e2] });
    sfm.story.deleteEpisode(e2);
    return { m1, m2, e1, e2 };
  });
  const listed = await page.evaluate(() => window.sfm.exportPreset.list());
  expect(listed[0].problems.join(' ')).toMatch(/1 episode that was deleted/);
  await page.getByTestId('export-button').click();
  await page.getByTestId('export-include-choice').selectOption({ label: 'Preset: Both episodes' });
  const warn = page.getByTestId('export-preset-problem');
  await expect(warn).toContainText('was deleted');
  await expect(warn).not.toContainText(ids.e2);
  await page.getByTestId('export-choose').click();
  await expect(page.getByTestId('export-preset-update')).toBeEnabled();
  await page.getByTestId('export-dialog').screenshot({ path: info.outputPath('preset-problem.png') });
  await page.getByTestId('export-preset-update').click();
  await expect(warn).toHaveCount(0);
  expect((await page.evaluate(() => window.sfm.exportPreset.list()))[0]).toMatchObject({ episodes: [ids.e1], problems: [] });
  await page.keyboard.press('Escape');
  const out = await page.evaluate(() => window.sfm.exportGame({ preset: 'Both episodes' }));
  const g = await inside(new Uint8Array(Buffer.from(out!.base64, 'base64')));
  expect(g.project.levels.map((l) => l.id)).toEqual([ids.m1]);
  expect(errors).toEqual([]);
});
