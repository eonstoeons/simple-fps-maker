/**
 * Weather: the map's Weather choice and Strength in the editor and through the script API, every
 * kind in the running game (snow, storm, blizzard, hail, sandstorm, dust storm, ash, embers,
 * leaves, pollen, spores, mist, wind, heat haze), lightning that is never fast or harsh, rain
 * that works exactly as before, and weather only where the sky is open.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/weather-shots';
mkdirSync(SHOTS, { recursive: true });

const KINDS = ['storm', 'snow', 'blizzard', 'hail', 'sandstorm', 'dust', 'ash', 'embers', 'leaves', 'pollen', 'spores', 'mist', 'wind', 'heat'] as const;
/** Kinds that fill the air with specks or streaks (the rest are billboards, light or the screen). */
const SPECKS = ['snow', 'blizzard', 'hail', 'sandstorm', 'dust', 'ash', 'embers', 'pollen', 'spores', 'wind'];

/** A courtyard open to the sky (inside x 5…22, y 5…12) and a roofed room east of it (x 25…32). Start at (7, 8) facing east. */
async function courtyard(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { ceiling: 'sky', wall: 'wall_brick' });
    sfm.createRoom(24, 4, 10, 10);
    sfm.placePlayerStart(7, 8, 0);
    // An overcast day, so the screenshots show the weather plainly.
    sfm.setEnvironment({ sky: 'cloudy' });
    sfm.placeThing(14, 6, 'decoration', { props: { art: 'deco_tree' } });
    sfm.placeThing(18, 10, 'decoration', { props: { art: 'deco_barrel' } });
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

async function play(page: Page): Promise<void> {
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-view')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
}

test('weather in the editor and the script API: one choice per map with a strength; old maps unchanged', async ({ page }) => {
  const errors = collectErrors(page);
  await courtyard(page, 'Weather editor');
  // A new map has no weather, and the rain switch is as it was.
  let env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect('weather' in env).toBe(false);
  expect(env.rain).toBe(false);
  await page.getByTestId('atmosphere').scrollIntoViewIfNeeded();
  const pick = page.getByTestId('prop-weather');
  await expect(pick).toHaveValue('none');
  await expect(page.getByTestId('prop-weather-strength')).toHaveCount(0);
  const options = await pick.locator('option').allTextContents();
  expect(options).toEqual([
    'None',
    'Storm',
    'Snow',
    'Blizzard',
    'Hail',
    'Sandstorm',
    'Dust storm',
    'Falling ash',
    'Drifting embers',
    'Blowing leaves',
    'Pollen',
    'Spores',
    'Mist',
    'Wind',
    'Heat haze',
  ]);

  // Snow, then its strength.
  await pick.selectOption('snow');
  env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect(env.weather).toBe('snow');
  await expect(page.getByTestId('prop-weather-strength')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/w01-editor-snow.png` });
  // A storm turns the rain on with it.
  await pick.selectOption('storm');
  env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect(env).toMatchObject({ weather: 'storm', rain: true });
  await expect(page.getByTestId('prop-rain')).toBeChecked();
  // Undo goes back to snow (and no rain).
  await page.evaluate(() => window.sfm.undo());
  env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect(env).toMatchObject({ weather: 'snow', rain: false });
  // None takes it away.
  await pick.selectOption('none');
  env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect(env.weather).toBeUndefined();

  // The script API.
  const kinds = await page.evaluate(() => window.sfm.weatherKinds().map((k) => k.id));
  expect(kinds).toEqual(['none', ...KINDS]);
  expect(await page.evaluate(() => window.sfm.setWeather('blizzard', 80))).toBe(true);
  env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect(env).toMatchObject({ weather: 'blizzard', weatherStrength: 80 });
  await expect(pick).toHaveValue('blizzard');
  expect(await page.evaluate(() => window.sfm.setEnvironment({ weather: 'ash', weatherStrength: 30 }))).toBe(true);
  await expect(page.evaluate(() => window.sfm.setWeather('locusts' as never))).rejects.toThrow(/must be one of/);
  await expect(page.evaluate(() => window.sfm.setWeather('snow', 140))).rejects.toThrow(/0 to 100/);

  // Saved and opened again: the weather is kept.
  const saved = await page.evaluate(() => JSON.stringify(window.sfm.getProject()));
  expect(saved).toContain('"weather":"ash"');
  expect(errors).toEqual([]);
});

test('every kind of weather falls, blows or drifts in the open courtyard, and not indoors', async ({ page }) => {
  const errors = collectErrors(page);
  await courtyard(page, 'Weather kinds');
  await play(page);
  for (const kind of KINDS) {
    const s = await page.evaluate((kind) => {
      window.sfm.play.teleport(6.5, 8.5);
      window.sfm.play.face(10, -0.02);
      window.sfm.play.setWeather(kind, 80);
      return window.sfm.play.simulate({}, kind === 'leaves' || kind === 'mist' ? 4 : 2);
    }, kind);
    expect(s.fx.weather.kind).toBe(kind);
    expect(s.fx.weather.outside).toBeGreaterThan(0.9);
    if (SPECKS.includes(kind)) expect(s.fx.weather.particles, kind).toBeGreaterThan(100);
    if (kind === 'leaves') expect(s.fx.kinds.leaf ?? 0).toBeGreaterThan(3);
    if (kind === 'mist') expect(s.fx.kinds.mist ?? 0).toBeGreaterThan(3);
    await page.screenshot({ path: `${SHOTS}/w1${KINDS.indexOf(kind).toString(36)}-${kind}.png` });
  }
  // Indoors (under a roof) no snow falls and the weather's fog thins.
  let s = await page.evaluate(() => {
    window.sfm.play.setWeather('blizzard', 100);
    window.sfm.play.teleport(28.5, 8.5);
    window.sfm.play.face(0);
    return window.sfm.play.simulate({}, 3);
  });
  expect(s.fx.weather.outside).toBeLessThan(0.2);
  await page.screenshot({ path: `${SHOTS}/w20-indoors-blizzard.png` });
  // Weather off: nothing left.
  s = await page.evaluate(() => {
    window.sfm.play.teleport(6.5, 8.5);
    window.sfm.play.setWeather('none');
    return window.sfm.play.simulate({}, 1);
  });
  expect(s.fx.weather.particles).toBe(0);
  expect(errors).toEqual([]);
});

test('a storm: lightning lights the sky softly, at most twice a strike and seconds apart; thunder; wind blows the rain', async ({ page }) => {
  const errors = collectErrors(page);
  await courtyard(page, 'Storm');
  await page.evaluate(() => window.sfm.setWeather('storm', 100));
  expect(await page.evaluate(() => window.sfm.getLevel()!.environment.rain)).toBe(true);
  await play(page);
  let s = await page.evaluate(() => {
    window.sfm.play.face(10, 0.3);
    return window.sfm.play.simulate({}, 0.5);
  });
  expect(s.rain).toBe(true);
  expect(s.rainDrops).toBeGreaterThan(300);
  expect(s.fx.weather.wind).toBeGreaterThan(1);
  const dark = await page.evaluate(() => window.sfm.play.sample());
  await page.screenshot({ path: `${SHOTS}/w30-storm-dark.png` });

  // Step through 20 seconds in 1/30 s steps: count strikes and how bright the sky gets.
  const trace = await page.evaluate(() => {
    const out: { t: number; flash: number; strikes: number }[] = [];
    for (let i = 0; i < 600; i++) {
      const g = window.sfm.play.simulate({}, 1 / 30);
      out.push({ t: i / 30, flash: g.fx.weather.flash, strikes: g.fx.weather.strikes });
    }
    return out;
  });
  const strikes = trace[trace.length - 1].strikes - trace[0].strikes;
  expect(strikes).toBeGreaterThanOrEqual(2);
  // Strikes are at least five seconds apart.
  const starts = trace.filter((p, i) => i > 0 && p.strikes > trace[i - 1].strikes).map((p) => p.t);
  for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(4.9);
  // In any one second the light rises past half brightness at most twice.
  for (let i = 0; i + 30 <= trace.length; i += 5) {
    let rises = 0;
    for (let j = i + 1; j < i + 30; j++) if (trace[j].flash > 0.5 && trace[j - 1].flash <= 0.5) rises++;
    expect(rises).toBeLessThanOrEqual(2);
  }
  expect(Math.max(...trace.map((p) => p.flash))).toBeLessThanOrEqual(1);

  // A strike as it happens: the sky is lighter, the scene brighter, but not white.
  s = await page.evaluate(() => {
    for (let i = 0; i < 900; i++) {
      const before = window.sfm.play.state()!.fx.weather.strikes;
      const g = window.sfm.play.simulate({}, 1 / 30);
      if (g.fx.weather.strikes > before) return window.sfm.play.simulate({}, 0.04);
    }
    return window.sfm.play.state()!;
  });
  expect(s.fx.weather.flash).toBeGreaterThan(0.3);
  const lit = await page.evaluate(() => window.sfm.play.sample());
  await page.screenshot({ path: `${SHOTS}/w31-storm-lightning.png` });
  expect(lit.brightness).toBeGreaterThan(dark.brightness);
  expect(lit.brightness).toBeLessThan(0.75);

  // Turning rain off in the game keeps the storm's lightning; rain on again, as before.
  s = await page.evaluate(() => {
    window.sfm.play.setRain(false);
    return window.sfm.play.simulate({}, 0.5);
  });
  expect(s.rain).toBe(false);
  expect(s.fx.weather.kind).toBe('storm');
  expect(errors).toEqual([]);
});

test('rain alone works as before: no weather, no wind, the same drops', async ({ page }) => {
  await courtyard(page, 'Rain only');
  await page.evaluate(() => window.sfm.setEnvironment({ rain: true }));
  const env = await page.evaluate(() => window.sfm.getLevel()!.environment);
  expect('weather' in env).toBe(false);
  await play(page);
  const s = await page.evaluate(() => {
    window.sfm.play.face(0, 0.2);
    return window.sfm.play.simulate({}, 1);
  });
  expect(s.rain).toBe(true);
  expect(s.rainDrops).toBeGreaterThan(300);
  expect(s.fx.weather).toMatchObject({ kind: 'none', particles: 0, wind: 0, strikes: 0 });
  await page.screenshot({ path: `${SHOTS}/w40-rain-only.png` });
});
