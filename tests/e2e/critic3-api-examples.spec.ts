/**
 * Critic 3 (API): the owner's six Part 11 instructions, each run exactly as docs/AI_GUIDE.md
 * writes it (one call, ids found with sfm.textures), then looked at in play (screenshots in
 * .agents/critic3-api/shots).
 */
import { expect, test } from '@playwright/test';
import { collectErrors } from './helpers';

test('the six AI_GUIDE examples, as written, then in play', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = collectErrors(page);
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Part 11 as written', 'empty');
    // The rooms the examples name (the guide says: after finding the room's cell or rectangle).
    sfm.createRoom(2, 2, 16, 5); // the corridor
    sfm.createRoom(2, 9, 8, 7); // the room at (5, 12)
    sfm.createRoom(12, 9, 9, 7); // the laboratory at (14, 10)
    sfm.createRoom(23, 9, 9, 7); // the basement at (27, 12)
    sfm.createRoom(14, 18, 12, 9); // the factory at (16, 20)
    sfm.placePlayerStart(4, 4, 0);
    const searches: Record<string, unknown> = {};
    const find = (surface: string, words: string) => {
      const list = sfm.textures({ surface: surface as never, search: words });
      searches[`${surface}: ${words}`] = list.slice(0, 6).map((t) => `${t.id} (${t.name}; ${t.tags.join(',')})`);
      return list[0].id;
    };
    const out: Record<string, unknown> = {};
    const steps0 = sfm.history().undo.length;
    out.ex1 = sfm.applyRoomStyle({ x: 2, y: 2, w: 16, h: 5 }, 'abandoned_hospital');
    out.ex2 = sfm.applyRoomStyle({ x: 5, y: 12 }, { floor: find('floor', 'cracked concrete'), ceiling: find('ceiling', 'suspended') });
    out.ex3 = sfm.applyRoomStyle({ x: 14, y: 10 }, { floor: find('floor', 'white epoxy'), ceiling: find('ceiling', 'light panel') });
    out.ex4 = sfm.applyRoomStyle({ x: 27, y: 12 }, {
      floor: find('floor', 'damp concrete'),
      ceiling: find('ceiling', 'concrete'),
      wall: find('wall', 'cracked concrete'),
      light: 25,
    });
    sfm.createRoom(2, 18, 10, 8);
    out.ex5 = sfm.applyRoomStyle({ x: 4, y: 20 }, 'dungeon_cell', { furniture: true });
    out.ex6 = sfm.applyRoomStyle({ x: 16, y: 20 }, { floor: find('floor', 'metal grating'), ceiling: find('ceiling', 'industrial steel') });
    out.steps = sfm.history().undo.length - steps0;
    const look = (x: number, y: number) => {
      const c = sfm.getCell(x, y)!;
      return `${c.floor} / ${c.ceiling} / light ${c.light}${c.lightFx ? ` ${c.lightFx}` : ''}`;
    };
    out.looks = {
      corridor: look(9, 4),
      corridorWall: sfm.getCell(9, 2)!.wall,
      room2: look(5, 12),
      lab: look(14, 10),
      basement: look(27, 12),
      basementWall: sfm.getCell(23, 12)!.wall,
      dungeon: look(4, 20),
      factory: look(16, 20),
    };
    out.problems = sfm.problems().map((p) => `${p.severity} ${p.id}: ${p.message}`);
    out.searches = searches;
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
  // In play: stand in each room, look down at the floor and up at the ceiling.
  const views: [string, number, number, number][] = [
    ['corridor', 9.5, 4.5, 0],
    ['room2', 5.5, 12.5, 0],
    ['lab', 16.5, 12.5, 0],
    ['basement', 27.5, 12.5, 0],
    ['dungeon', 6.5, 22.5, 0],
    ['factory', 19.5, 22.5, 0],
  ];
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const samples: Record<string, unknown> = {};
  for (const [name, x, y, angle] of views) {
    for (const [what, pitch] of [
      ['floor', -0.7],
      ['ceiling', 0.7],
    ] as const) {
      samples[`${name} ${what}`] = await page.evaluate(
        ([x, y, angle, pitch]) => {
          window.sfm.play.teleport(x, y, 0);
          window.sfm.play.face(angle, pitch);
          return window.sfm.play.sample();
        },
        [x, y, angle, pitch] as const,
      );
      await page.screenshot({ path: `.agents/critic3-api/shots/ex-${name}-${what}.png` });
    }
  }
  await page.evaluate(() => window.sfm.play.stop());
  console.log(JSON.stringify(samples));
  expect(errors).toEqual([]);
});
