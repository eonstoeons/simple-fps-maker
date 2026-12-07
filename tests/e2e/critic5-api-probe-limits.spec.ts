/**
 * Critic 5 (API) probe for the LOW rows: API-29 (limits kept on reopen), API-31 ('open' and 'sky'
 * only where they go), API-33 (a dialogue line's `when` names a real enemy), API-43 (huge searches),
 * API-44 (40-letter names, emoji, sky ceilings on restyle and reset, step counts).
 */
import { expect, test, type Page } from '@playwright/test';
import * as fs from 'node:fs';

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
}

const log: Record<string, unknown> = {};
test.afterEach(({}, info) => fs.writeFileSync(`.agents/critic5-api/probe-limits-${info.title.split(' ')[0]}.json`, JSON.stringify(log[info.title.split(' ')[0]] ?? null, null, 1)));

test('L1 API-29: at the limit is taken, one over is refused, and what is taken reads the same after reopen', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 'L1');
  const made = await page.evaluate(async () => {
    const sfm = window.sfm;
    const story = (sfm as unknown as { story: Record<string, (...a: unknown[]) => unknown> }).story;
    const tryIt = (f: () => unknown) => {
      try {
        const v = f();
        return v === false || v === null ? `refused: ${sfm.lastError()?.message ?? ''}` : 'taken';
      } catch (e) {
        return `threw: ${String((e as Error).message).slice(0, 120)}`;
      }
    };
    sfm.createRoom(2, 2, 14, 12);
    const r: Record<string, string> = {};
    for (let i = 0; i < 100; i++) story.addObjective(`Objective ${i}`);
    r.objective101 = tryIt(() => story.addObjective('One too many'));
    const map = sfm.getProject()!.levels[0].id;
    const eps: string[] = [];
    for (let i = 0; i < 200; i++) eps.push(story.addEpisode(`Episode ${i}`, [map]) as string);
    r.episode201 = tryIt(() => story.addEpisode('One too many', [map]));
    r.episodeCopy201 = tryIt(() => story.copyEpisode(eps[0], 'A copy too many'));
    for (let i = 0; i < 100; i++) story.addCampaign(`Campaign ${i}`, [eps[i]]);
    r.campaign101 = tryIt(() => story.addCampaign('One too many', [eps[0]]));
    // Lifts: the ends of the range, one past each, and a lift whose floor is then raised to its top.
    r.lift128 = tryIt(() => sfm.setLift([{ x: 4, y: 4 }], { to: 128 }));
    r.lift129 = tryIt(() => sfm.setLift([{ x: 5, y: 4 }], { to: 129 }));
    r.liftMinus64 = tryIt(() => sfm.setLift([{ x: 6, y: 4 }], { to: -64 }));
    r.liftMinus65 = tryIt(() => sfm.setLift([{ x: 7, y: 4 }], { to: -65 }));
    r.lift500 = tryIt(() => sfm.setLift([{ x: 8, y: 4 }], { to: 500 }));
    sfm.setLift([{ x: 4, y: 8 }], { to: 8 });
    sfm.select([{ x: 4, y: 8 }]);
    r.raiseToTop = tryIt(() => sfm.setHeights({ floorHeight: 8 }));
    sfm.setLift([{ x: 6, y: 8 }], { to: 4 });
    sfm.select([{ x: 6, y: 8 }]);
    r.raiseByShift = tryIt(() => (sfm as unknown as { shiftFloors?: (n: number) => unknown }).shiftFloors?.(4) ?? sfm.setHeights({ floorHeight: 4 }));
    sfm.select([{ x: 8, y: 8 }]);
    sfm.setHeights({ floorHeight: 6 });
    r.liftAtRest = tryIt(() => sfm.setLift([{ x: 8, y: 8 }], { to: 6 }));
    sfm.select([]);
    // Names and credits, counted as the game counts them (an emoji is 2).
    const music = (name: string) => tryIt(() => sfm.makeMusic({ name } as never));
    r.music80 = music('m'.repeat(80));
    r.music81 = music('m'.repeat(81));
    r.music40emoji = music('🎵'.repeat(40));
    r.music41emoji = music('🎵'.repeat(41));
    r.credits6000 = tryIt(() => (sfm.setHud({ credits: 'c'.repeat(6000) }), true));
    r.credits6001 = tryIt(() => (sfm.setHud({ credits: 'c'.repeat(6001) }), true));
    r.credits3001emoji = tryIt(() => (sfm.setHud({ credits: '🎬'.repeat(3001) }), true));
    await sfm.save();
    const p = sfm.getProject()!;
    const level = p.levels[0];
    const cells = [
      [4, 4],
      [5, 4],
      [6, 4],
      [7, 4],
      [8, 4],
      [4, 8],
      [6, 8],
      [8, 8],
    ].map(([x, y]) => JSON.stringify(sfm.getCell(x, y)));
    const snap = JSON.stringify({
      objectives: (level as unknown as { objectives?: unknown[] }).objectives?.length ?? (story.objectives() as unknown[]).length,
      episodes: (p as unknown as { episodes?: unknown[] }).episodes?.length,
      campaigns: (p as unknown as { campaigns?: unknown[] }).campaigns?.length,
      music: (p as unknown as { sounds?: { name: string }[] }).sounds?.map((s) => s.name.length),
      credits: sfm.hud().credits?.length,
      cells,
    });
    return { id: p.id, r, snap };
  });
  await page.reload();
  await page.waitForFunction(() => !!window.sfm);
  const after = await page.evaluate(async (id) => {
    const sfm = window.sfm;
    if (sfm.getProject()?.id !== id) await sfm.openProject(id);
    const story = (sfm as unknown as { story: Record<string, (...a: unknown[]) => unknown> }).story;
    const p = sfm.getProject()!;
    const level = p.levels[0];
    const cells = [
      [4, 4],
      [5, 4],
      [6, 4],
      [7, 4],
      [8, 4],
      [4, 8],
      [6, 8],
      [8, 8],
    ].map(([x, y]) => JSON.stringify(sfm.getCell(x, y)));
    return JSON.stringify({
      objectives: (level as unknown as { objectives?: unknown[] }).objectives?.length ?? (story.objectives() as unknown[]).length,
      episodes: (p as unknown as { episodes?: unknown[] }).episodes?.length,
      campaigns: (p as unknown as { campaigns?: unknown[] }).campaigns?.length,
      music: (p as unknown as { sounds?: { name: string }[] }).sounds?.map((s) => s.name.length),
      credits: sfm.hud().credits?.length,
      cells,
    });
  }, made.id);
  log.L1 = { r: made.r, before: JSON.parse(made.snap), after: JSON.parse(after) };
  const r = made.r;
  expect.soft(r.objective101).not.toBe('taken');
  expect.soft(r.episode201).not.toBe('taken');
  expect.soft(r.episodeCopy201).not.toBe('taken');
  expect.soft(r.campaign101).not.toBe('taken');
  expect.soft(r.lift128).toBe('taken');
  expect.soft(r.liftMinus64).toBe('taken');
  for (const k of ['lift129', 'liftMinus65', 'lift500', 'music81', 'music41emoji', 'credits6001', 'credits3001emoji']) expect.soft(r[k], k).not.toBe('taken');
  expect.soft(r.music80).toBe('taken');
  expect.soft(r.music40emoji).toBe('taken');
  expect.soft(r.credits6000).toBe('taken');
  expect(after, 'everything taken reads the same after reopen').toBe(made.snap);
});

test('L2 API-31: every texture call refuses open walls and ceilings and sky floors and walls; an old file with them is found and fixed', async ({ page }) => {
  await open(page, 'L2');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.createRoom(2, 20, 12, 10);
    sfm.select([{ x: 4, y: 24 }]);
    sfm.setHeights({ floorHeight: 2 }); // a step face to replace on
    sfm.select([]);
    const took: string[] = [];
    const t = (name: string, f: () => unknown) => {
      try {
        const v = f();
        if (v !== false && v !== null && v !== undefined) took.push(name);
        else if (v === undefined) took.push(name + ' (returned nothing)');
      } catch {
        // refused
      }
    };
    t("paint wall 'open'", () => sfm.paint([{ x: 2, y: 5 }], 'wall', 'open'));
    t("paint wall 'sky'", () => sfm.paint([{ x: 2, y: 5 }], 'wall', 'sky'));
    t("paint floor 'sky'", () => sfm.paint([{ x: 5, y: 5 }], 'floor', 'sky'));
    t("fill floor 'sky'", () => sfm.fill(5, 5, 'floor', 'sky'));
    t("fill wall 'open'", () => (sfm.fill as (...a: unknown[]) => unknown)(2, 5, 'wall', 'open'));
    t("fill ceiling 'open'", () => (sfm.fill as (...a: unknown[]) => unknown)(5, 5, 'ceiling', 'open'));
    t("applyRoomStyle wall 'sky'", () => sfm.applyRoomStyle({ x: 5, y: 5 }, { wall: 'sky' }));
    t("applyRoomStyle ceiling 'open'", () => sfm.applyRoomStyle({ x: 5, y: 5 }, { ceiling: 'open' }));
    t("applyRoomStyle floor 'sky'", () => sfm.applyRoomStyle({ x: 5, y: 5 }, { floor: 'sky' }));
    t("replaceTexture wall → 'open'", () => sfm.replaceTexture('wall_concrete', 'open', { surface: 'wall' }));
    t("replaceTexture ceiling → 'open'", () => sfm.replaceTexture('ceil_panels', 'open', { surface: 'ceiling' }));
    t("replaceTexture floor → 'sky'", () => sfm.replaceTexture('floor_concrete', 'sky', { surface: 'floor' }));
    t("replaceTexture step → 'open'", () => sfm.replaceTexture('wall_concrete', 'open', { surface: 'step' }));
    t("replaceTexture step → 'sky'", () => sfm.replaceTexture('wall_concrete', 'sky', { surface: 'step' }));
    t("replaceTexture door → 'sky'", () => sfm.replaceTexture('door_metal', 'sky', { surface: 'door' }));
    t("replaceTexture no surface → 'open'", () => sfm.replaceTexture('wall_concrete', 'open'));
    t("replaceTexture no surface → 'sky'", () => sfm.replaceTexture('floor_concrete', 'sky'));
    sfm.select([{ x: 5, y: 5 }]);
    t("setTexture('step', 'open')", () => sfm.setTexture('step' as never, 'open'));
    t("setTexture('wall', 'sky')", () => sfm.setTexture('wall', 'sky'));
    t("createStairs step 'open'", () => sfm.createStairs({ x: 4, y: 8 }, { x: 8, y: 8 }, { step: 'open' } as never));
    t("addRoomPreset wall 'open'", () => sfm.addRoomPreset(30, 2, 8, 8, 'lab', { wall: 'open' } as never));
    t("addRoomPreset floor 'sky'", () => sfm.addRoomPreset(30, 20, 8, 8, 'lab', { floor: 'sky' } as never));
    t("connect wall 'open'", () => sfm.connect({ x: 13, y: 5 }, { x: 31, y: 5 }, { wall: 'open' } as never));
    t("buildLevel link wall 'sky'", () =>
      sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8 }, { id: 'b', x: 20, y: 2, w: 8, h: 8 }], links: [{ from: 'a', to: 'b', wall: 'sky' }], start: 'a' } as never),
    );
    return { took, problems: sfm.problems().map((p) => p.message) };
  });
  log.L2 = r;
  expect(r.took).toEqual([]);
});

test('L3 API-33: a line waiting for an enemy that is not there, or for an object that cannot be killed, is refused or named', async ({ page }) => {
  await open(page, 'L3');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(10, 8, 'exit');
    const zombie = sfm.placeThing(8, 8, 'enemy_zombie')!;
    const crate = sfm.placeThing(6, 8, 'decoration', { props: { art: 'crate' } } as never)!;
    const medkit = sfm.placeThing(6, 6, 'pickup_health')!;
    const d = sfm.addDialogue('Waits');
    sfm.triggerDialogue(d, 'start');
    const out: Record<string, string> = {};
    const t = (name: string, f: () => unknown) => {
      const before = sfm.problems().length;
      try {
        const v = f();
        out[name] = v === false || v === null ? 'refused' : sfm.problems().length > before ? `named: ${sfm.problems().at(-1)!.message.slice(0, 90)}` : 'taken, checker silent';
      } catch (e) {
        out[name] = 'threw';
      }
    };
    t('missing id', () => sfm.addLine(d, 'a', { when: { if: 'killed', thing: 'nope' } }));
    t('a crate', () => sfm.addLine(d, 'b', { when: { if: 'killed', thing: crate } }));
    t('a medkit', () => sfm.addLine(d, 'c', { when: { if: 'killed', thing: medkit } }));
    const line = sfm.addLine(d, 'd', { when: { if: 'killed', thing: zombie } });
    t('setLine to a missing id', () => (sfm as unknown as { setLine: (...a: unknown[]) => unknown }).setLine(d, line, { when: { if: 'killed', thing: 'gone' } }));
    // An enemy on another map: the line plays here, where it never dies.
    const first = sfm.getProject()!.levels[0].id;
    sfm.addMap('empty', 'Other');
    sfm.createRoom(2, 2, 12, 10);
    const far = sfm.placeThing(8, 8, 'enemy_zombie')!;
    sfm.switchMap(first);
    t('an enemy on another map', () => sfm.addLine(d, 'e', { when: { if: 'killed', thing: far } }));
    // The far enemy is removed afterwards, on its own map.
    // Adapted (FXB): the checker names lines waiting for an enemy that is not on this map in ONE warning per
    // dialogue ("has a line that waits…", "has 2 lines or choices that wait…"), so a line already named does not
    // add a problem, and a second one changes that warning's count. "Named" is read from that warning, not from
    // the number of problems.
    const waiting = () => sfm.problems().find((p) => p.id === `dialogue-thing-gone:${d}`)?.message ?? '';
    const other = sfm.getProject()!.levels[1].id;
    sfm.switchMap(other);
    sfm.removeThing(far);
    sfm.switchMap(first);
    out['the far enemy removed on its map'] = /has a line that waits for an enemy that is not on this map/.test(waiting()) ? 'named' : 'checker silent';
    // The zombie this map's line waits for is removed.
    sfm.removeThing(zombie);
    out['the zombie removed'] = /has 2 lines or choices that wait for an enemy that is not on this map/.test(waiting()) ? 'named' : 'checker silent';
    return out;
  });
  log.L3 = r;
  for (const [k, v] of Object.entries(r)) expect.soft(v, k).not.toMatch(/silent/);
});

test('L4 API-43: huge searches answer at once everywhere; the limits are where the message says', async ({ page }) => {
  await open(page, 'L4');
  const r = await page.evaluate(() => {
    const sfm = window.sfm as unknown as Record<string, (f: unknown) => unknown>;
    const out: Record<string, unknown> = {};
    const time = (name: string, f: () => unknown) => {
      const t0 = performance.now();
      let said = 'answered';
      try {
        f();
      } catch (e) {
        said = 'refused: ' + String((e as Error).message).slice(0, 80);
      }
      out[name] = { ms: Math.round(performance.now() - t0), said };
    };
    const huge = 'a '.repeat(50_000);
    for (const fn of ['textures', 'creatures', 'props', 'sounds', 'musicLibrary', 'roomPresets', 'help'])
      if (typeof sfm[fn] === 'function') {
        time(`${fn} object`, () => sfm[fn]({ search: huge, match: 'any' }));
        time(`${fn} string`, () => sfm[fn](huge));
      }
    const words = (n: number) => Array.from({ length: n }, (_, i) => 'w' + i).join(' ');
    time('textures 200 letters', () => sfm.textures({ search: 'a'.repeat(200) }));
    time('textures 201 letters', () => sfm.textures({ search: 'a'.repeat(201) }));
    time('textures 20 words', () => sfm.textures({ search: words(20) }));
    time('textures 21 words', () => sfm.textures({ search: words(21) }));
    time('textures 30 words, 20 different', () => sfm.textures({ search: words(20) + ' w1 w2 w3 w4 w5 w6 w7 w8 w9 w10' }));
    time('textures 199 letters of one emoji-heavy word', () => sfm.textures({ search: '🧱'.repeat(99) }));
    return out;
  });
  log.L4 = r;
  const slow = Object.entries(r).filter(([, v]) => (v as { ms: number }).ms > 1000);
  expect(slow).toEqual([]);
  expect((r['textures 200 letters'] as { said: string }).said).toBe('answered');
  expect((r['textures 201 letters'] as { said: string }).said).toMatch(/refused/);
  expect((r['textures 20 words'] as { said: string }).said).toBe('answered');
  expect((r['textures 21 words'] as { said: string }).said).toMatch(/refused/);
});

test('L5 API-44: names over 40 refused by every call, emoji counted as the message says; sky ceilings on restyle and reset; step counts', async ({ page }) => {
  await open(page, 'L5');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    const out: Record<string, unknown> = {};
    const t = (name: string, f: () => unknown) => {
      try {
        const v = f();
        out[name] = v === false || v === null ? 'refused' : 'taken';
      } catch (e) {
        out[name] = 'threw: ' + String((e as Error).message).slice(0, 110);
      }
    };
    t('boss 40', () => sfm.placeThing(5, 5, 'enemy_zombie', { props: { boss: true, name: 'b'.repeat(40) } } as never));
    t('boss 41', () => sfm.placeThing(5, 6, 'enemy_zombie', { props: { boss: true, name: 'b'.repeat(41) } } as never));
    t('boss 100k', () => sfm.placeThing(5, 7, 'enemy_zombie', { props: { boss: true, name: 'b'.repeat(100_000) } } as never));
    t('boss 20 emoji', () => sfm.placeThing(6, 5, 'enemy_zombie', { props: { boss: true, name: '👹'.repeat(20) } } as never));
    t('boss 21 emoji', () => sfm.placeThing(6, 6, 'enemy_zombie', { props: { boss: true, name: '👹'.repeat(21) } } as never));
    t('boss 41 with spaces round 40', () => sfm.placeThing(6, 7, 'enemy_zombie', { props: { boss: true, name: ' ' + 'b'.repeat(40) } } as never));
    const z = sfm.placeThing(7, 5, 'enemy_zombie')!;
    t('setThingProps boss 41', () => sfm.setThingProps(z, { boss: true, name: 'b'.repeat(41) } as never));
    t('person name 41', () => sfm.placeThing(7, 7, 'npc' as never, { props: { name: 'p'.repeat(41) } } as never));
    t('buildLevel enemy name 41', () =>
      sfm.buildLevel({ rooms: [{ id: 'a', x: 20, y: 20, w: 8, h: 8 }], things: [{ type: 'enemy_zombie', room: 'a', props: { boss: true, name: 'b'.repeat(41) } }], start: 'a' } as never),
    );
    // The message when emoji are counted.
    try {
      sfm.placeThing(8, 5, 'enemy_zombie', { props: { boss: true, name: '👹'.repeat(21) } } as never);
    } catch (e) {
      out.emojiMessage = String((e as Error).message);
    }
    // Sky ceilings: restyle and reset.
    sfm.select([{ x: 5, y: 5 }, { x: 6, y: 5 }]);
    sfm.setTexture('ceiling', 'sky');
    sfm.select([]);
    sfm.applyRoomStyle({ x: 4, y: 4 }, 'lab');
    out.skyAfterRestyle = sfm.getCell(5, 5)!.ceiling;
    sfm.undo();
    sfm.resetRoomTextures({ x: 4, y: 4 });
    out.skyAfterReset = sfm.getCell(5, 5)!.ceiling;
    sfm.undo();
    // Steps: one raised cell in a flat room; replaceTexture('step') counts only faces that show.
    sfm.select([{ x: 9, y: 9 }]);
    sfm.setHeights({ floorHeight: 2 });
    sfm.select([]);
    const rep = sfm.replaceTexture('wall_concrete', 'wall_brick', { surface: 'step' }) as { replaced: number; surfaces: Record<string, number> } | null;
    out.stepReplace = rep;
    return out;
  });
  log.L5 = r;
  const docs = fs.readFileSync('docs/SFM_API.md', 'utf8');
  const style = docs.slice(docs.indexOf('#### `applyRoomStyle('), docs.indexOf('#### `resetRoomTextures('));
  const reset = docs.slice(docs.indexOf('#### `resetRoomTextures('), docs.indexOf('#### `resetRoomTextures(') + 1500);
  (log.L5 as Record<string, unknown>).docsSaySkyOnRestyle = /sky/i.test(style.replace(/'sky': open to the sky/g, ''));
  (log.L5 as Record<string, unknown>).docsSaySkyOnReset = /sky/i.test(reset);
  expect.soft(r['boss 40']).toBe('taken');
  expect.soft(r['boss 20 emoji']).toBe('taken');
  for (const k of ['boss 41', 'boss 100k', 'boss 21 emoji', 'setThingProps boss 41', 'person name 41', 'buildLevel enemy name 41']) expect.soft(r[k], k).not.toBe('taken');
  expect.soft(String(r.emojiMessage)).toMatch(/emoji/);
  expect.soft(r.skyAfterRestyle === 'sky' || !!(log.L5 as Record<string, unknown>).docsSaySkyOnRestyle, 'restyle keeps sky ceilings or the docs say it replaces them').toBe(true);
  expect.soft(r.skyAfterReset === 'sky' || !!(log.L5 as Record<string, unknown>).docsSaySkyOnReset, 'reset keeps sky ceilings or the docs say it replaces them').toBe(true);
  expect.soft((r.stepReplace as { surfaces: { step: number } }).surfaces.step).toBe(4);
});
