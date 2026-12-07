/**
 * Critic 3 (API) probes, part 3: the owner holds the mouse in a Room, Corridor, Stairs or Select
 * drag (not a paint stroke). Does a script act meanwhile, and where does the owner's room go?
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint } from './helpers';

async function open(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate((n) => window.sfm.newProject(n, 'empty'), name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

for (const tool of ['room', 'corridor', 'select'] as const) {
  test(`P9 calls while the owner drags with the ${tool} tool`, async ({ page }) => {
    await open(page, `Drag ${tool}`);
    const ids = await page.evaluate(async (tool) => {
      const sfm = window.sfm;
      sfm.createRoom(2, 2, 10, 8);
      if (tool === 'corridor') sfm.createRoom(40, 28, 6, 6);
      const second = sfm.addMap('empty', 'Second');
      sfm.switchMap(sfm.getProject()!.levels[0].id);
      sfm.setTool(tool as never);
      return { first: sfm.getLevel()!.id, second, project: sfm.getProject()!.id };
    }, tool);
    const a = await cellPoint(page, tool === 'corridor' ? 11 : 26, tool === 'corridor' ? 5 : 26);
    const b = await cellPoint(page, tool === 'corridor' ? 42 : 34, tool === 'corridor' ? 30 : 32);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 5 });
    const during = await page.evaluate((second) => {
      const sfm = window.sfm;
      const t = (f: () => unknown) => {
        try {
          const v = f();
          return { v: v === undefined ? 'void' : v, code: sfm.lastError()?.code ?? null };
        } catch (e) {
          return { threw: (e as Error).message.slice(0, 100), code: sfm.lastError()?.code ?? null };
        }
      };
      return {
        createRoom: t(() => sfm.createRoom(50, 2, 6, 6)),
        applyRoomStyle: t(() => sfm.applyRoomStyle({ x: 5, y: 5 }, 'lab')),
        select: t(() => sfm.select([{ x: 4, y: 4 }])),
        switchMap: t(() => sfm.switchMap(second)),
      };
    }, ids.second);
    await page.mouse.up();
    await page.waitForTimeout(200);
    const after = await page.evaluate((ids) => {
      const sfm = window.sfm;
      const here = sfm.getLevel()!.id;
      const cellsOn = (map: string) => {
        sfm.switchMap(map);
        return [sfm.getCell(26, 26)?.kind, sfm.getCell(30, 30)?.kind, sfm.getCell(20, 5)?.kind, sfm.getCell(50, 2)?.kind];
      };
      const first = cellsOn(ids.first);
      const second = cellsOn(ids.second);
      sfm.switchMap(here);
      return { mapShownAfter: here === ids.first ? 'first' : 'second', first, second, undo: sfm.history().undo, selection: sfm.getProject() ? null : null };
    }, ids);
    console.log(JSON.stringify({ tool, during, after }, null, 1));
  });
}

test('P10 newProject while the owner drags a room', async ({ page }) => {
  await open(page, 'Drag newProject');
  const firstId = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    await sfm.save();
    sfm.setTool('room');
    return sfm.getProject()!.id;
  });
  const a = await cellPoint(page, 26, 26);
  const b = await cellPoint(page, 34, 32);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 5 });
  const during = await page.evaluate(async () => {
    const sfm = window.sfm;
    try {
      await sfm.newProject('Made while dragging', 'empty');
      return { ok: true, code: sfm.lastError()?.code ?? null, name: sfm.getProject()!.name };
    } catch (e) {
      return { threw: (e as Error).message, code: sfm.lastError()?.code ?? null };
    }
  });
  await page.mouse.up();
  await page.waitForTimeout(200);
  const after = await page.evaluate(async (firstId) => {
    const sfm = window.sfm;
    const now = { name: sfm.getProject()!.name, room: sfm.getCell(26, 26)?.kind, undo: sfm.history().undo };
    if (sfm.isDirty()) await sfm.save();
    await sfm.openProject(firstId);
    return { now, first: { name: sfm.getProject()!.name, room: sfm.getCell(26, 26)?.kind } };
  }, firstId);
  console.log(JSON.stringify({ during, after }, null, 1));
});

test('P11 objects on other maps and floors, and help edge names', async ({ page }) => {
  await open(page, 'P11');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const t = (f: () => unknown) => {
      try {
        const v = f();
        return { v: v === undefined ? 'void' : typeof v === 'string' ? v.slice(0, 80) : v, code: sfm.lastError()?.code ?? null };
      } catch (e) {
        return { threw: (e as Error).name + ': ' + (e as Error).message.slice(0, 160), code: sfm.lastError()?.code ?? null };
      }
    };
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 4, 0);
    const z1 = sfm.placeThing(8, 8, 'enemy_zombie')!;
    const upper = sfm.addFloor('top')!;
    sfm.createRoom(2, 2, 12, 10);
    const zUp = sfm.placeThing(6, 6, 'enemy_zombie')!;
    sfm.switchFloor(0);
    const m2 = sfm.addMap('empty', 'Other map');
    sfm.createRoom(2, 2, 12, 10);
    const zOther = sfm.placeThing(5, 5, 'enemy_zombie')!;
    const sw = sfm.placeThing(3, 5, 'switch' as never);
    sfm.switchMap(sfm.getProject()!.levels[0].id);
    const d = sfm.addDialogue('D');
    return {
      ids: { z1, zUp, zOther, upper, m2 },
      eventUpperFloor: t(() => sfm.story.addEvent('Up', { kind: 'kill', thing: zUp } as never, [{ do: 'message', text: 'x' }])),
      eventOtherMap: t(() => sfm.story.addEvent('Other', { kind: 'kill', thing: zOther } as never, [{ do: 'message', text: 'x' }])),
      hideOtherMap: t(() => sfm.story.addEvent('Hide', 'start' as never, [{ do: 'hide', thing: zOther }])),
      walkUpper: t(() => sfm.story.addCutscene('Walk', [{ do: 'walk', thing: zUp, x: 4, y: 4 }] as never)),
      walkOtherMap: t(() => sfm.story.addCutscene('Walk2', [{ do: 'walk', thing: zOther, x: 4, y: 4 }] as never)),
      lineKilledNope: t(() => sfm.addLine(d, 'after', { when: { if: 'killed', thing: 'thg_nope' } } as never)),
      lineKilledOther: t(() => sfm.addLine(d, 'after2', { when: { if: 'killed', thing: zOther } } as never)),
      removeOther: t(() => sfm.removeThing(zOther)),
      removeUpper: t(() => sfm.removeThing(zUp)),
      propsOther: t(() => sfm.setThingProps(zOther, { health: 5 } as never)),
      linkSwitchOther: t(() => sfm.linkSwitch(sw as string, 4, 4)),
      triggerUseOther: t(() => sfm.triggerDialogue(d, { use: zOther })),
      helpConstructor: t(() => sfm.help('constructor')),
      helpProto: t(() => sfm.help('__proto__')),
      helpToString: t(() => sfm.help('toString')),
      helpNumber: t(() => sfm.help(5 as never)),
      helpNull: t(() => sfm.help(null as never)),
      helpEmpty: t(() => sfm.help('')),
      helpPlay: t(() => sfm.help('play')),
      helpPlayStart: t(() => sfm.help('play.start').slice(0, 30)),
      helpSfmPrefix: t(() => sfm.help('sfm.applyRoomStyle').slice(0, 30)),
      helpTypo: t(() => sfm.help('applyRoomStyel')),
      helpTypo2: t(() => sfm.help('replaceTextures')),
      unknownCall: t(() => (sfm as unknown as Record<string, () => unknown>).applyRoomstyle()),
    };
  });
  console.log(JSON.stringify(r, null, 1));
});
