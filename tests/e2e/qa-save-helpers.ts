/**
 * QSV (QA, save/load/export/assets): shared helpers for the qa-save-*.spec.ts probes.
 * - buildRich: a project that uses every recent project feature (map types, two campaigns, multiplayer rules, horde
 *   settings, checkpoints, stairs between floors, story events, own pixel art, a made tune, an export preset).
 * - inside / openGame: what is in an exported game, and the game on its own with no network.
 */
import { expect, type Browser, type Locator, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import type { Project } from '../../src/project/types';
import { readZip } from '../../src/project/zip';
import { collectErrors } from './helpers';

export interface Rich {
  maps: Record<'c1' | 'c2' | 'c3' | 'c4' | 'coop' | 'horde' | 'arena', string>;
  episodes: string[];
  campaigns: string[];
  tex: string;
  floorTex: string;
  spr: string;
  tune: string;
  event: string;
  dialogue: string;
  preset: string;
}

/** Build the rich project in the open editor (a project made from the starter room must be open). */
export async function buildRich(page: Page): Promise<Rich> {
  return page.evaluate(async () => {
    const sfm = window.sfm;
    const fail = (what: string) => {
      throw new Error(`${what}: ${JSON.stringify(sfm.lastError())}`);
    };
    sfm.setMultiplayer(true);
    const c1 = sfm.getProject()!.levels[0].id;
    const pattern = (a: string, b: string) => Array.from({ length: 16 }, (_, y) => Array.from({ length: 16 }, (_, x) => ((x + y) % 3 ? a : b)));
    const tex = (await sfm.addArt('QSV Moss', 'texture', pattern('#30a040', '#104010'), 'wall')) ?? fail('addArt texture');
    const floorTex = (await sfm.addArt('QSV Tiles', 'texture', pattern('#a0a0c0', '#404060'), 'floor')) ?? fail('addArt floor');
    const spr = (await sfm.addArt('QSV Lamp', 'sprite', pattern('#ffcc44', ''))) ?? fail('addArt sprite');
    const tune = sfm.makeMusic({ mood: 'dread', genre: 'industrial', energy: 40, seed: 77, name: 'QSV Tune' });

    // Map 1 (Campaign): own art, two checkpoints, an exit, stairs up to a second floor, a story event, music.
    sfm.switchMap(c1);
    if (
      !sfm.paint(
        [
          { x: 17, y: 20 },
          { x: 17, y: 21 },
          { x: 17, y: 22 },
        ],
        'wall',
        tex,
      )
    )
      fail('paint wall');
    if (
      !sfm.paint(
        [
          { x: 20, y: 20 },
          { x: 21, y: 20 },
        ],
        'floor',
        floorTex,
      )
    )
      fail('paint floor');
    sfm.placeThing(22, 20, 'checkpoint') ?? fail('checkpoint 1');
    sfm.placeThing(25, 27, 'checkpoint') ?? fail('checkpoint 2');
    sfm.placeThing(29, 19, 'exit') ?? fail('exit');
    sfm.placeThing(24, 21, 'decoration', { props: { art: spr } }) ?? fail('decoration');
    const ground = sfm.floors()[0].id;
    sfm.addFloor('top') ?? fail('addFloor');
    sfm.switchFloor(ground);
    if (!sfm.createStairs({ x: 20, y: 25 }, { x: 28, y: 25 }, { direction: 'next-floor', wall: tex })) fail('createStairs');
    const event = sfm.story.addEvent('QSV hello', 'start', [{ do: 'message', text: 'Welcome to the gatehouse.' }]);
    const dialogue = sfm.addDialogue('QSV guard');
    sfm.addLine(dialogue, 'Halt, who goes there?');
    sfm.triggerDialogue(dialogue, 'start');
    sfm.setMapMusic(tune);
    sfm.setTitleMusic(tune);

    // More maps, one of each type.
    const c2 = sfm.newMap({ type: 'campaign', name: 'Courtyard' }).id;
    const c3 = sfm.newMap({ type: 'campaign', name: 'Tower' }).id;
    const c4 = sfm.newMap({ type: 'campaign', name: 'Cellar' }).id;
    const coop = sfm.newMap({ type: 'coop', name: 'Coop Yard' }).id;
    const horde = sfm.newMap({ type: 'horde', name: 'The Pit' }).id;
    const arena = sfm.newMap({ type: 'arena', name: 'Arena' }).id;
    sfm.switchMap(arena);
    sfm.paint([{ x: 17, y: 24 }], 'wall', tex);

    // Two campaigns with episodes (episodes made first: a new episode joins a lone campaign by itself).
    const e1 = sfm.story.addEpisode('Episode A1', [c1, c2], { description: 'The way in.' });
    const e2 = sfm.story.addEpisode('Episode A2', [c3]);
    const e3 = sfm.story.addEpisode('Episode B1', [c4]);
    const cA = sfm.story.addCampaign('Campaign A', [e1, e2], { description: 'The first story.', titleMusic: tune });
    const cB = sfm.story.addCampaign('Campaign B', [e3], { description: 'The second story.' });

    // Multiplayer and horde rules away from their defaults.
    sfm.setGameSettings({
      multiplayer: {
        deathmatch: { fragLimit: 7, timeLimit: 4, spawnProtection: 1, startWith: 'pistol', powerups: false, tie: 'draw' },
        team: { fragLimit: 12, autoBalance: false },
        horde: { waves: 4, refill: 'all', toughen: 25, lives: 3, revive: false },
        coop: { revive: false, scaleEnemies: false },
      },
    });
    const preset = sfm.exportPreset.save('QSV demo', { campaigns: [cA], maps: [c1] })?.id ?? fail('preset');
    return {
      maps: { c1, c2, c3, c4, coop, horde, arena },
      episodes: [e1, e2, e3],
      campaigns: [cA, cB],
      tex,
      floorTex,
      spr,
      tune,
      event,
      dialogue,
      preset,
    };
  });
}

/** The project and the files inside a backup file (.sfm) or an exported game (.html). */
export async function inside(bytes: Uint8Array): Promise<{ project: Project; text: string; files: Map<string, Uint8Array> }> {
  let zipBytes = bytes;
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    const html = Buffer.from(bytes).toString('latin1');
    const m = /<script[^>]*id="sfm-game"[^>]*>([^<]*)<\/script>/.exec(html);
    expect(m, 'the game data is inside the page').toBeTruthy();
    zipBytes = new Uint8Array(Buffer.from(m![1], 'base64'));
  }
  const zip = await readZip(zipBytes);
  const text = new TextDecoder().decode(zip.get('project.json')!);
  const files = new Map([...zip].filter(([k]) => k.startsWith('assets/')).map(([k, v]) => [k.slice(7), v] as const));
  return { project: JSON.parse(text) as Project, text, files };
}

export const fileBytes = (path: string) => new Uint8Array(readFileSync(path));

/**
 * The exported game on its own: offline, and every http(s) request refused and recorded (none should be made).
 */
export async function openGame(browser: Browser, file: string): Promise<{ game: Page; errors: string[]; requests: string[]; close: () => Promise<void> }> {
  const ctx = await browser.newContext();
  await ctx.setOffline(true);
  const requests: string[] = [];
  await ctx.route(/^(https?|wss?):/, (r) => {
    requests.push(r.request().url());
    return r.abort();
  });
  const game = await ctx.newPage();
  const errors = collectErrors(game);
  game.on('request', (r) => {
    if (!/^(file|data|blob):/.test(r.url())) requests.push(r.url());
  });
  await game.goto(pathToFileURL(file).href);
  await expect(game.getByTestId('title-screen')).toBeVisible({ timeout: 60_000 });
  return { game, errors, requests: requests, close: () => ctx.close() };
}

/** Past story slides, cards and dialogues until a map plays (and, when given, it is that map). Returns the dialogue lines read on the way. */
export async function untilPlaying(game: Page, levelId?: string): Promise<string[]> {
  const said: string[] = [];
  for (let i = 0; i < 60; i++) {
    const sc = await game.evaluate(() => window.sfm.shell.screen());
    if (sc === 'episode-done') await game.getByTestId('episode-done-go').click();
    else if (sc === 'card') await game.getByTestId('episode-card-go').click();
    else if (sc !== 'play') await game.evaluate(() => window.sfm.shell.skipStory());
    else if (await game.evaluate(() => window.sfm.shell.skipStory())) {
      // a story over the map, skipped
    } else if (await game.evaluate(() => !!window.sfm.play.dialogue())) {
      said.push(await game.evaluate(() => window.sfm.play.dialogue()?.line.text ?? ''));
      await game.evaluate(() => window.sfm.play.dialogueNext());
    } else if (await game.getByTestId('play-next').isVisible())
      await game.getByTestId('play-next').click(); // the map's score, then on
    else {
      const at = await game.evaluate(() => window.sfm.shell.position()?.levelId ?? null);
      if ((!levelId || at === levelId) && (await game.evaluate(() => (window.sfm.play.state()?.frames ?? 0) > 2))) return said;
    }
    await game.waitForTimeout(250);
  }
  throw new Error(`Not playing ${levelId ?? 'a map'}: ${await game.evaluate(() => window.sfm.shell.screen())}`);
}

/** Go back to the projects list (the editor's Open button), wait for it. */
export async function toHome(page: Page): Promise<void> {
  await page.locator('[data-tip="Open another project"]').click();
  await expect(page.getByTestId('home')).toBeVisible();
}

/** A thumbnail (an image, or the canvas own pixel art is drawn on) really shows a picture: loaded, or with drawn pixels. */
export function thumbDrawn(loc: Locator): Promise<boolean> {
  return loc.evaluate((e) => {
    if (e instanceof HTMLImageElement) return e.complete && e.naturalWidth > 0;
    if (!(e instanceof HTMLCanvasElement)) return false;
    const d = e.getContext('2d')!.getImageData(0, 0, e.width, e.height).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
    return false;
  });
}
