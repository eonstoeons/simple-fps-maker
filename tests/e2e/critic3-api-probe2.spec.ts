/**
 * Critic 3 (API) probes, part 2: the owner's mouse stroke against play calls, async batches and
 * project swaps; play calls' reasons; data kept on reopen; water.
 */
import { expect, test, type Page } from '@playwright/test';
import { cellPoint } from './helpers';

async function open(page: Page, name: string, template: 'empty' | 'starter-room' = 'empty'): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(([n, t]) => window.sfm.newProject(n, t), [name, template] as const);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('P4 play.start and shell calls while the owner holds the mouse', async ({ page }) => {
  await open(page, 'P4');
  await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.placePlayerStart(4, 5, 0);
    sfm.setTool('wall');
  });
  const a = await cellPoint(page, 30, 30);
  const b = await cellPoint(page, 33, 30);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  const during = await page.evaluate(async () => {
    const sfm = window.sfm;
    let started: unknown;
    try {
      started = await sfm.play.start();
    } catch (e) {
      started = `threw ${(e as Error).message}`;
    }
    return { started, code: sfm.lastError()?.code ?? null, playing: !!document.querySelector('[data-testid="game-canvas"], canvas.game, [data-testid="play-view"]') };
  });
  await page.mouse.move(a.x, a.y + 40, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.play.stop();
    await new Promise((r) => setTimeout(r, 300));
    const room = sfm.createRoom(40, 2, 6, 6);
    const code = sfm.lastError()?.code ?? null;
    return {
      room,
      code,
      walls: [30, 31, 32, 33].map((x) => sfm.getCell(x, 30)?.kind),
      undo: sfm.history().undo,
      dirty: sfm.isDirty(),
    };
  });
  console.log(JSON.stringify({ during, after }, null, 1));
  // Ctrl+Z by the owner
  await page.keyboard.press('Control+z');
  const undone = await page.evaluate(() => ({ walls: [30, 31, 32, 33].map((x) => window.sfm.getCell(x, 30)?.kind), undo: window.sfm.history().undo }));
  console.log(JSON.stringify({ undone }, null, 1));
});

test('P5 an async batch that waits while the owner draws', async ({ page }) => {
  await open(page, 'P5');
  await page.evaluate(() => window.sfm.setTool('wall'));
  const a = await cellPoint(page, 30, 30);
  const b = await cellPoint(page, 33, 30);
  // v1: the owner presses and lets go during the batch's wait
  await page.evaluate(() => {
    (window as unknown as { b1: Promise<unknown> }).b1 = window.sfm.batch('AI: slow rooms', async (s) => {
      s.createRoom(2, 2, 6, 6);
      await new Promise((r) => setTimeout(r, 1500));
      return s.createRoom(10, 2, 6, 6);
    });
  });
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  const v1 = await page.evaluate(async () => {
    const sfm = window.sfm;
    const res = await (window as unknown as { b1: Promise<unknown> }).b1;
    const look = () => ({ wall: sfm.getCell(31, 30)?.kind, roomA: sfm.getCell(2, 2)?.kind, roomB: sfm.getCell(10, 2)?.kind });
    const now = look();
    const undo = sfm.history().undo;
    sfm.undo();
    const u1 = look();
    sfm.undo();
    const u2 = look();
    sfm.redo();
    sfm.redo();
    return { res, now, undo, u1, u2, back: look() };
  });
  console.log(JSON.stringify({ v1 }, null, 1));
  // v2: the owner still holds the mouse when the batch goes on
  await page.evaluate(() => {
    (window as unknown as { b2: Promise<unknown> }).b2 = window.sfm.batch('AI: slow rooms 2', async (s) => {
      s.createRoom(2, 12, 6, 6);
      await new Promise((r) => setTimeout(r, 600));
      const second = s.createRoom(10, 12, 6, 6);
      return { second, code: s.lastError()?.code ?? null };
    });
  });
  const c = await cellPoint(page, 30, 36);
  const d = await cellPoint(page, 34, 36);
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(d.x, d.y, { steps: 4 });
  await page.waitForTimeout(1200);
  await page.mouse.up();
  const v2 = await page.evaluate(async () => {
    const sfm = window.sfm;
    let res: unknown;
    try {
      res = await (window as unknown as { b2: Promise<unknown> }).b2;
    } catch (e) {
      res = `threw ${(e as Error).message}`;
    }
    const look = () => ({ wall: sfm.getCell(32, 36)?.kind, roomA: sfm.getCell(2, 12)?.kind, roomB: sfm.getCell(10, 12)?.kind });
    const now = look();
    const undo = sfm.history().undo;
    sfm.undo();
    const u1 = look();
    sfm.undo();
    const u2 = look();
    return { res, now, undo, u1, u2, changes: sfm.changes().slice(-2) };
  });
  console.log(JSON.stringify({ v2 }, null, 1));
});

for (const kind of ['newProject', 'openProject', 'importBackup'] as const) {
  test(`P6 ${kind} asked just before the owner draws: the drawing is kept in the first project`, async ({ page }) => {
    await open(page, 'Other');
    const other = await page.evaluate(async () => {
      await window.sfm.save();
      return { id: window.sfm.getProject()!.id, b64: (await window.sfm.backupFile()).base64 };
    });
    await page.evaluate(async () => {
      await window.sfm.newProject('First', 'empty');
      window.sfm.createRoom(2, 2, 8, 8);
      await window.sfm.save();
      window.sfm.setTool('wall');
    });
    const firstId = await page.evaluate(() => window.sfm.getProject()!.id);
    const p = await cellPoint(page, 30, 30);
    const mid = await page.evaluate(
      async ([x, y, kind, otherId, b64]) => {
        const w = window as unknown as { swap: Promise<unknown> };
        w.swap =
          kind === 'newProject'
            ? window.sfm.newProject('Second', 'empty')
            : kind === 'openProject'
              ? window.sfm.openProject(otherId as string)
              : window.sfm.importBackup(b64 as string);
        const canvas = document.querySelector('[data-testid="map-canvas"]')!;
        const init = { clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
        canvas.dispatchEvent(new PointerEvent('pointerdown', { ...init, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 400));
        return { name: window.sfm.getProject()!.name, wall: window.sfm.getCell(30, 30)?.kind };
      },
      [p.x, p.y, kind, other.id, other.b64] as const,
    );
    await page.evaluate(([x, y]) => {
      const canvas = document.querySelector('[data-testid="map-canvas"]')!;
      canvas.dispatchEvent(new PointerEvent('pointerup', { clientX: x, clientY: y, button: 0, buttons: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true }));
    }, [p.x, p.y] as const);
    const res = await page.evaluate(async () => {
      const r = await (window as unknown as { swap: Promise<unknown> }).swap;
      return { r: typeof r === 'string' ? 'id' : r ?? null, code: window.sfm.lastError()?.code ?? null, name: window.sfm.getProject()!.name, undo: window.sfm.history().undo.length };
    });
    // Back to the first project: is the owner's wall there (or offered back)?
    const back = await page.evaluate(async (id) => {
      const sfm = window.sfm;
      await sfm.openProject(id);
      await new Promise((r) => setTimeout(r, 300));
      const dialog = document.querySelector('[role="dialog"]')?.textContent?.slice(0, 200) ?? null;
      return { name: sfm.getProject()!.name, wall: sfm.getCell(30, 30)?.kind, dialog, undo: sfm.history().undo };
    }, firstId);
    console.log(JSON.stringify({ kind, mid, res, back }, null, 1));
  });
}

test('P7 play calls that answer false or null say why', async ({ page }) => {
  await open(page, 'P7');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.placePlayerStart(4, 5, 0);
    sfm.placeThing(8, 5, 'exit');
    const out: Record<string, unknown> = {};
    await sfm.play.start();
    sfm.play.holdTime(true);
    const ans = async (f: () => unknown) => {
      try {
        const v = await f();
        return [v === null ? null : typeof v === 'object' ? 'state' : v, sfm.lastError()];
      } catch (e) {
        return ['threw', (e as Error).message];
      }
    };
    out.quickLoadNone = await ans(() => sfm.play.quickLoad());
    sfm.play.damage(1000);
    out.quickSaveDead = await ans(() => sfm.play.quickSave());
    sfm.play.restart();
    out.difficultyBad = await ans(() => sfm.play.setDifficulty('banana' as never));
    out.difficultySame = await ans(() => sfm.play.setDifficulty('medium'));
    out.choose = await ans(() => sfm.play.choose(0));
    out.cut = await ans(() => sfm.play.playCutscene('nope'));
    sfm.play.stop();
    out.stoppedState = await ans(() => sfm.play.state());
    out.stoppedQuickSave = await ans(() => sfm.play.quickSave());
    out.stoppedTalk = await ans(() => sfm.play.talk('x'));
    out.shellScreen = await ans(() => sfm.shell.screen());
    out.shellSkip = await ans(() => sfm.shell.skipStory());
    out.shellPosition = await ans(() => sfm.shell.position());
    return out;
  });
  console.log(JSON.stringify(r, null, 1));
});

test('P8 data kept on reopen: limits the first round did not try', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 'P8');
  const made = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 20, 12);
    sfm.placePlayerStart(4, 4, 0);
    const out: Record<string, string> = {};
    const reads: Record<string, string> = {};
    const tryIt = async (name: string, f: () => unknown, read: () => unknown) => {
      try {
        const v = await f();
        out[name] = `made ${typeof v === 'string' ? 'id' : JSON.stringify(v)?.slice(0, 60)}`;
        reads[name] = JSON.stringify(read()) ?? 'undefined';
      } catch (e) {
        out[name] = `refused: ${(e as Error).message.slice(0, 140)}`;
      }
    };
    const P = () => sfm.getProject()!;
    const L = () => sfm.getLevel()!;
    await tryIt('sign text 81', () => sfm.placeThing(3, 8, 'sign' as never, { props: { text: 'S'.repeat(81) } } as never), () => sfm.getLevel()!.floors[0].things.find((t) => t.type === ('sign' as never))?.props);
    await tryIt('artifact name 61 / text 401', () => sfm.placeThing(7, 6, 'artifact' as never, { props: { name: 'A'.repeat(61), text: 'T'.repeat(401) } } as never), () => sfm.getLevel()!.floors[0].things.find((t) => t.type === ('artifact' as never))?.props);
    await tryIt('201 cutscenes', () => { for (let i = 0; i < 201; i++) sfm.story.addCutscene(`C${i}`, [{ do: 'wait', seconds: 1 }]); }, () => L().story.cutscenes.length);
    await tryIt('cutscene 201 steps', () => sfm.story.addCutscene('Long', Array.from({ length: 201 }, () => ({ do: 'wait', seconds: 1 })) as never), () => L().story.cutscenes.find((c) => c.name === 'Long')?.steps.length);
    await tryIt('501 events', () => { for (let i = 0; i < 501; i++) sfm.story.addEvent(`E${i}`, 'start' as never, [{ do: 'message', text: 'x' }]); }, () => L().story.events.length);
    await tryIt('101 objectives', () => { for (let i = 0; i < 101; i++) sfm.story.addObjective(`O${i}`); }, () => sfm.story.objectives().list.length);
    await tryIt('201 speakers', () => { for (let i = 0; i < 201; i++) sfm.addSpeaker(`Sp${i}`); }, () => sfm.speakers().length);
    await tryIt('501 dialogues', () => { for (let i = 0; i < 501; i++) sfm.addDialogue(`D${i}`); }, () => sfm.dialogues().length);
    await tryIt('flag 41 letters', () => sfm.addLine(sfm.dialogues()[0].id, 'f', { set: { ['g'.repeat(41)]: true } }), () => sfm.dialogues()[0].lines.at(-1)?.set);
    await tryIt('flag with spaces', () => sfm.addLine(sfm.dialogues()[0].id, 'g', { set: { 'Door Open': true } }), () => sfm.dialogues()[0].lines.at(-1)?.set);
    await tryIt('music name 81', () => sfm.makeMusic({ name: 'M'.repeat(81) } as never), () => P().assets.filter((a) => a.kind === 'music').map((a) => a.name.length));
    await tryIt('hud credits 6001', () => sfm.setHud({ credits: 'c'.repeat(6001) } as never), () => (P().settings as unknown as { hud?: { credits?: string } }).hud?.credits?.length);
    await tryIt('difficulty name 41', () => sfm.setGameSettings({ difficulty: { levels: { easy: { name: 'E'.repeat(41) } } } } as never), () => JSON.stringify(sfm.gameSettings()).length);
    await tryIt('episode 201', () => { for (let i = 0; i < 201; i++) sfm.story.addEpisode(`Ep${i}`, [L().id]); }, () => P().episodes.length);
    await tryIt('campaign 101', () => { const e = P().episodes[0]?.id; for (let i = 0; i < 101; i++) sfm.story.addCampaign(`Ca${i}`, [e]); }, () => P().campaigns.length);
    await tryIt('emoji dialogue name 80 chars', () => sfm.addDialogue('a'.repeat(79) + '😀'), () => sfm.dialogues().at(-1)?.name);
    await tryIt('dialogue name padded', () => sfm.addDialogue('  Padded  '), () => sfm.dialogues().at(-1)?.name);
    await tryIt('line text emoji 2000', () => sfm.addLine(sfm.dialogues()[0].id, 'b'.repeat(1999) + '😀'), () => sfm.dialogues()[0].lines.at(-1)?.text.length);
    await tryIt('buildLevel room 255 wide', () => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 255, h: 8 }], start: 'a' }), () => sfm.getLevel()!.floors[0].width);
    await tryIt('buildLevel thing count 1000', () => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 10, h: 10 }], things: [{ type: 'pickup_health', room: 'a', count: 1000 }], start: 'a' }), () => sfm.things().length);
    await tryIt('buildLevel ceiling 6 floor 0', () => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8, floorHeight: 0, ceilingHeight: 6 }], start: 'a' }), () => sfm.getCell(4, 4));
    await tryIt('buildLevel floor 122 ceiling 128', () => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8, floorHeight: 122, ceilingHeight: 128 }], start: 'a' }), () => sfm.getCell(4, 4));
    await tryIt('buildLevel floor -64 ceiling -58', () => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8, floorHeight: -64, ceilingHeight: -58 }], start: 'a' }), () => sfm.getCell(4, 4));
    await tryIt('buildLevel name 81', () => sfm.buildLevel({ name: 'N'.repeat(81), rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8 }], start: 'a' } as never), () => sfm.getLevel()!.name);
    await tryIt('addMap name 81', () => sfm.addMap('empty', 'M'.repeat(81)), () => sfm.getLevel()!.name);
    await tryIt('speaker pitch 2.4', () => sfm.addSpeaker('Pitchy', { pitch: 2.4 } as never), () => sfm.speakers().find((s) => s.name === 'Pitchy'));
    await tryIt('lift to its own height', () => { sfm.switchMap(P().levels[0].id); sfm.createRoom(30, 2, 8, 8); sfm.setLift([{ x: 32, y: 4 }], { to: 0 }); }, () => sfm.getCell(32, 4)?.lift ?? null);
    await tryIt('lift then floor raised to its top', () => { sfm.setLift([{ x: 33, y: 4 }], { to: 8 }); sfm.select([{ x: 33, y: 4 }]); sfm.setHeights({ floorHeight: 8 }); }, () => sfm.getCell(33, 4));
    await tryIt('lift wait 61', () => sfm.setLift([{ x: 34, y: 4 }], { to: 8, wait: 61 }), () => sfm.getCell(34, 4)?.lift ?? null);
    await tryIt('lift speed 100', () => sfm.setLift([{ x: 35, y: 4 }], { to: 8, speed: 100 }), () => sfm.getCell(35, 4)?.lift ?? null);
    await tryIt('lift to 500', () => sfm.setLift([{ x: 32, y: 6 }], { to: 500 }), () => sfm.getCell(32, 6)?.lift ?? null);
    await tryIt('water then window', () => { sfm.setWater([{ x: 31, y: 5 }]); return sfm.placeWindow(30, 5); }, () => [sfm.getCell(30, 5), sfm.getCell(31, 5)?.water ?? null]);
    await tryIt('water then door', () => { sfm.setWater([{ x: 36, y: 7 }]); return sfm.placeDoor(36, 7); }, () => sfm.getCell(36, 7));
    await tryIt('water then stairs over it', () => { sfm.setWater([{ x: 33, y: 7 }]); return sfm.createStairs({ x: 32, y: 7 }, { x: 35, y: 7 }); }, () => sfm.getCell(33, 7));
    await tryIt('water then room drawn over it', () => { sfm.setWater([{ x: 31, y: 8 }, { x: 32, y: 8 }]); return sfm.createRoom(31, 8, 4, 4); }, () => [sfm.getCell(31, 8), sfm.getCell(32, 8)?.water ?? null]);
    await tryIt('water then fill wall', () => { sfm.setWater([{ x: 34, y: 8 }]); return sfm.fill(34, 8, 'wall' as never, 'wall_brick' as never); }, () => sfm.getCell(34, 8));
    await tryIt('water then hole', () => { sfm.setWater([{ x: 35, y: 8 }]); return sfm.paint([{ x: 35, y: 8 }], 'floor', 'open'); }, () => sfm.getCell(35, 8));
    await tryIt('water then paste a lift', () => { sfm.setWater([{ x: 36, y: 5 }]); sfm.copyArea([{ x: 32, y: 6 }]); return sfm.pasteArea(36, 5); }, () => sfm.getCell(36, 5));
    await sfm.save();
    return { out, reads, id: P().id, maps: P().levels.map((l) => l.id) };
  });
  await page.reload();
  await page.waitForFunction((id) => !!window.sfm && window.sfm.getProject()?.id === id, made.id, { timeout: 60_000 }).catch(async () => {
    await page.evaluate((id) => window.sfm.openProject(id), made.id);
  });
  console.log(JSON.stringify(made.out, null, 1));
  console.log(JSON.stringify(made.reads, null, 1).slice(0, 6000));
  const back = await page.evaluate((maps) => {
    const sfm = window.sfm;
    sfm.switchMap(maps[0]);
    const cells: Record<string, unknown> = {};
    for (const [x, y] of [[32, 4], [33, 4], [34, 4], [35, 4], [32, 6], [30, 5], [31, 5], [36, 7], [33, 7], [31, 8], [32, 8], [34, 8], [35, 8], [36, 5]]) cells[`${x},${y}`] = sfm.getCell(x, y);
    return {
      cutscenes: sfm.getLevel()!.story.cutscenes.length,
      events: sfm.getLevel()!.story.events.length,
      objectives: sfm.story.objectives().list.length,
      speakers: sfm.speakers().length,
      dialogues: sfm.dialogues().length,
      episodes: sfm.getProject()!.episodes.length,
      campaigns: sfm.getProject()!.campaigns.length,
      lastDialogue: sfm.dialogues().at(-1)?.name,
      cells,
    };
  }, made.maps);
  console.log(JSON.stringify(back, null, 1).slice(0, 8000));
});
