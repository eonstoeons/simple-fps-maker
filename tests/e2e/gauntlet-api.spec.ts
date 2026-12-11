/**
 * window.sfm, the automation API that AI helpers and scripts drive the editor with. Its promise:
 * a call does what it says, or answers false/null with the reason in sfm.lastError(), or throws a
 * clear message; it never changes anything silently. And every example in sfm.help() runs.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { cellPoint } from './helpers';

async function open(page: Page, name: string, template: 'empty' | 'starter-room' = 'empty'): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(([n, t]) => window.sfm.newProject(n, t), [name, template] as const);
}

test('a call made while the owner draws with the mouse changes nothing, and says so', async ({ page }) => {
  await open(page, 'Stroke');
  await page.evaluate(() => {
    window.sfm.createRoom(2, 2, 8, 8);
    window.sfm.setTool('wall');
  });
  const p = await cellPoint(page, 30, 30);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down(); // the owner is painting walls
  const during = await page.evaluate(() => {
    const sfm = window.sfm;
    const tryIt = (f: () => unknown) => {
      try {
        return { answer: f(), code: sfm.lastError()?.code };
      } catch (e) {
        return { threw: (e as Error).message, code: sfm.lastError()?.code };
      }
    };
    return {
      room: tryIt(() => sfm.createRoom(14, 2, 8, 8)),
      thing: tryIt(() => sfm.placeThing(4, 4, 'pickup_health')),
      undo: tryIt(() => sfm.undo()),
      cell: sfm.getCell(14, 2)?.kind,
      things: sfm.things().length,
    };
  });
  await page.mouse.up();
  const after = await page.evaluate(() => ({ answer: window.sfm.createRoom(14, 2, 8, 8), cell: window.sfm.getCell(14, 2)?.kind }));
  expect(during.room).toEqual({ answer: false, code: 'busy' });
  expect(during.thing).toEqual({ answer: null, code: 'busy' });
  expect(during.undo.code).toBe('busy');
  expect(during.undo.threw).toMatch(/drawing on the map/);
  expect(during.cell).toBe('empty');
  expect(during.things).toBe(0);
  expect(after).toEqual({ answer: true, cell: 'wall' });
});

test('special-cell calls and teleporters leave the owner’s selection alone; a teleporter onto its own pad is refused', async ({ page }) => {
  await open(page, 'Selection');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10); // inside x 3..12, y 3..10
    const owner = sfm.selectRoom(5, 5);
    sfm.setHazard([{ x: 4, y: 4 }], 'lava');
    sfm.setLift([{ x: 6, y: 6 }], { to: 8 });
    sfm.setSecret([{ x: 7, y: 7 }]);
    sfm.setLightEffect([{ x: 8, y: 8 }], 'flicker');
    sfm.setWater({ x: 9, y: 4, w: 1, h: 1 });
    sfm.placeTeleporter(3, 3, 10, 9);
    const same = sfm.placeTeleporter(5, 9, 5, 9);
    const sameError = sfm.lastError()?.code;
    sfm.setLight(10); // the owner darkens "their selection"
    return { owner, corner: sfm.getCell(12, 10)?.light, middle: sfm.getCell(6, 9)?.light, same, sameError, pads: sfm.things().length };
  });
  expect(r.owner).toBe(80);
  expect(r.corner).toBe(10);
  expect(r.middle).toBe(10);
  expect(r.same).toBeNull();
  expect(r.sameError).toBe('same_point');
  expect(r.pads).toBe(2); // only the first teleporter and its destination
});

test('a trigger must be given whole: half an area, door or time throws, and nothing is stored', async ({ page }) => {
  await open(page, 'Triggers');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    const d = sfm.addDialogue('D');
    sfm.addLine(d, 'Hello');
    const threw = (f: () => unknown) => {
      try {
        f();
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const say = [{ do: 'message', text: 'hi' }] as never;
    const out = {
      enter: threw(() => sfm.triggerDialogue(d, { enter: { x: 5, y: 5 } } as never)),
      door: threw(() => sfm.triggerDialogue(d, { door: {} } as never)),
      time: threw(() => sfm.triggerDialogue(d, { time: 'soon' } as never)),
      tooLate: threw(() => sfm.triggerDialogue(d, { time: 99999 })),
      offMap: threw(() => sfm.triggerDialogue(d, { enter: { x: 500, y: 5, w: 2, h: 2 } })),
      two: threw(() => sfm.triggerDialogue(d, { enter: { x: 5, y: 5, w: 2, h: 2 }, flag: 'x' } as never)),
      fullArea: threw(() => sfm.story.addEvent('E', { kind: 'enter', area: {} } as never, say)),
      noSeconds: threw(() => sfm.story.addEvent('E', { kind: 'time' } as never, say)),
      stray: threw(() => sfm.story.addEvent('E', { kind: 'start', seconds: 4 } as never, say)),
      stored: sfm.getLevel()!.story.events.length,
    };
    sfm.triggerDialogue(d, { enter: { x: 5, y: 5, w: 2, h: 3 } });
    sfm.story.addEvent('Soon', { kind: 'time', seconds: 3 }, say);
    const events = sfm.getLevel()!.story.events;
    return { ...out, triggers: events.map((e) => e.trigger), floor: sfm.floors()[0].id };
  });
  expect(r.enter).toMatch(/enter\.w must be a whole number/);
  expect(r.door).toMatch(/door\.x must be a whole number/);
  expect(r.time).toMatch(/must be a number, not "soon"/);
  expect(r.tooLate).toMatch(/from 0 to 3600/);
  expect(r.offMap).toMatch(/off the map/);
  expect(r.two).toMatch(/is not a trigger/);
  expect(r.fullArea).toMatch(/area has no|area\.x must be/);
  expect(r.noSeconds).toMatch(/seconds must be a number/);
  expect(r.stray).toMatch(/has no "seconds"/);
  expect(r.stored).toBe(0);
  expect(r.triggers).toEqual([
    { kind: 'enter', area: { floor: r.floor, x: 5, y: 5, w: 2, h: 3 } },
    { kind: 'time', seconds: 3 },
  ]);
});

test('a misspelt object setting or event field throws, naming the right one', async ({ page }) => {
  await open(page, 'Typos');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 10);
    sfm.placePlayerStart(4, 5, 0);
    const z = sfm.placeThing(9, 8, 'enemy_zombie')!;
    const sw = sfm.placeThing(4, 3, 'switch', { angle: 270 })!;
    const threw = (f: () => unknown) => {
      try {
        f();
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    };
    return {
      prop: threw(() => sfm.setThingProps(z, { helth: 500 })),
      notAnEnemyProp: threw(() => sfm.setThingProps(z, { exit: true })),
      place: threw(() => sfm.placeThing(10, 8, 'enemy_zombie', { props: { ambsh: true } })),
      action: threw(() => sfm.story.addEvent('Say', 'start' as never, [{ do: 'message', txt: 'Hello' } as never])),
      step: threw(() => sfm.story.addCutscene('Wait', [{ do: 'wait', second: 2 } as never])),
      plan: threw(() =>
        sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8 }], start: 'a', things: [{ type: 'enemy_zombie', room: 'a', props: { helth: 9 } }] }),
      ),
      fine: [
        threw(() => sfm.setThingProps(z, { health: 200, ambush: true, hard: false })),
        threw(() => sfm.setThingProps(z, { health: undefined })),
        threw(() => sfm.setThingProps(sw, { exit: true })),
      ],
      stored: sfm.getLevel()!.floors[0].things.find((t) => t.id === z)!.props,
      things: sfm.things().length,
      events: sfm.getLevel()!.story.events.length,
    };
  });
  expect(r.prop).toMatch(/has no "helth". Did you mean "health"\?/);
  expect(r.notAnEnemyProp).toMatch(/has no "exit"/);
  expect(r.place).toMatch(/has no "ambsh". Did you mean "ambush"\?/);
  expect(r.action).toMatch(/has no "txt". Did you mean "text"\?/);
  expect(r.step).toMatch(/has no "second". Did you mean "seconds"\?/);
  expect(r.plan).toMatch(/has no "helth"/);
  expect(r.fine).toEqual(['', '', '']);
  expect(r.stored).toEqual({ ambush: true, hard: false });
  expect(r.things).toBe(3); // the player start, the zombie and the switch
  expect(r.events).toBe(0);
});

test('settings and speakers out of range throw naming the range; what is kept is what a saved game plays', async ({ page }) => {
  await open(page, 'Settings');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const threw = (f: () => unknown) => {
      try {
        f();
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const before = JSON.stringify(sfm.gameSettings());
    const out = {
      health: threw(() => sfm.setGameSettings({ enemies: { zombie: { health: -50 } } })),
      speed: threw(() => sfm.setGameSettings({ player: { walkSpeed: 1e9 } } as never)),
      knife: threw(() => sfm.setGameSettings({ weapons: { knife: { magazine: 5 } } } as never)),
      hands: threw(() => sfm.setHands({ size: 9999 })),
      unchanged: JSON.stringify(sfm.gameSettings()) === before,
      pitch: threw(() => sfm.addSpeaker('Robot', { pitch: 99 })),
      rate: threw(() => sfm.addSpeaker('Robot', { rate: 50 })),
      color: threw(() => sfm.addSpeaker('Robot', { color: 'red' })),
      portrait: threw(() => sfm.addSpeaker('Robot', { portrait: 'nope' })),
      speakers: sfm.speakers().length,
    };
    sfm.setGameSettings({ enemies: { zombie: { health: 40.4 } } }); // rounded, as the game keeps it
    sfm.addSpeaker('Robot', { pitch: 1.5, rate: 0.75 });
    const id = sfm.getProject()!.id;
    const now = JSON.stringify([sfm.gameSettings(), sfm.speakers()]);
    await sfm.save();
    await sfm.newProject('Other', 'empty');
    await sfm.openProject(id);
    return { ...out, zombie: sfm.gameSettings().enemies.zombie.health, same: JSON.stringify([sfm.gameSettings(), sfm.speakers()]) === now };
  });
  expect(r.health).toMatch(/enemies\.zombie\.health must be from 1 to \d+, not -50/);
  expect(r.speed).toMatch(/player\.walkSpeed must be from [\d.]+ to [\d.]+, not 1000000000/);
  expect(r.knife).toMatch(/weapons\.knife\.magazine cannot be 5: the game keeps 0/);
  expect(r.hands).toMatch(/setHands: size must be from/);
  expect(r.unchanged).toBe(true);
  expect(r.pitch).toMatch(/pitch must be from 0 to 2/);
  expect(r.rate).toMatch(/rate must be from 0.5 to 2/);
  expect(r.color).toMatch(/colour like/);
  expect(r.portrait).toMatch(/not one of your pictures/);
  expect(r.speakers).toBe(0);
  expect(r.zombie).toBe(40);
  expect(r.same).toBe(true);
});

test('an event or cutscene made by a script is stored as reopening keeps it, or refused saying why', async ({ page }) => {
  await open(page, 'Long texts', 'starter-room');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const id = sfm.getProject()!.id;
    const floor = sfm.floors()[0].id;
    const threw = (f: () => unknown) => {
      try {
        f();
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const out = {
      long: threw(() => sfm.story.addEvent('Long', 'start' as never, [{ do: 'message', text: 'Read this. '.repeat(70) }])),
      bright: threw(() => sfm.story.addEvent('Bright', 'start' as never, [{ do: 'light', level: 250 }])),
      name: threw(() => sfm.story.addEvent('N'.repeat(81), 'start' as never, [])),
      nothing: threw(() => sfm.story.addEvent('Show', 'start' as never, [{ do: 'sequence', id: 'seq_nope' }])),
      far: threw(() => sfm.story.addCutscene('Far', [{ do: 'camera', floor, x: 900, y: 2, angle: 0, pitch: 0, seconds: 1 }])),
      tune: threw(() => sfm.story.addEvent('Tune', 'start' as never, [{ do: 'music', asset: 'snd_nope' }])),
    };
    sfm.story.addEvent('Dim', 'start' as never, [
      { do: 'message', text: 'Read this. '.repeat(50) },
      { do: 'light', level: 10.4 },
    ]);
    sfm.story.addCutscene('Look', [{ do: 'camera', floor, x: 3.5, y: 4.5, angle: 90, pitch: 0, seconds: 1 }]);
    const before = JSON.stringify(sfm.getLevel()!.story);
    await sfm.save();
    await sfm.newProject('Other', 'empty');
    await sfm.openProject(id);
    return { ...out, before, after: JSON.stringify(sfm.getLevel()!.story), level: sfm.getLevel()!.story.events[0].actions[1] };
  });
  expect(r.long).toMatch(/actions\[0\]\.text is 770 letters long; the game keeps up to 600/);
  expect(r.bright).toMatch(/actions\[0\]\.level must be from 0 to 100, not 250/);
  expect(r.name).toMatch(/name is 81 letters long; the game keeps up to 80/);
  expect(r.nothing).toMatch(/"seq_nope" is not a sequence/);
  expect(r.far).toMatch(/steps\[0\]\.x must be from 0 to 512/);
  expect(r.tune).toMatch(/asset cannot be "snd_nope"/);
  expect(r.level).toEqual({ do: 'light', level: 10 });
  expect(JSON.parse(r.after)).toEqual(JSON.parse(r.before));
});

test('play calls that answer false say why, and a map that is not ready leaves no notice behind', async ({ page }) => {
  await open(page, 'Play false');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    const out: Record<string, unknown> = {};
    const answer = async (f: () => unknown) => [await f(), sfm.lastError()?.code];
    out.notReady = await answer(() => sfm.play.start());
    out.notice = !!document.querySelector('[data-testid="notice-dialog"]');
    sfm.placePlayerStart(4, 5, 0);
    await sfm.play.start();
    out.talk = await answer(() => sfm.play.talk('dlg_nope'));
    out.cutscene = await answer(() => sfm.play.playCutscene('cut_nope'));
    out.choose = await answer(() => sfm.play.choose(0));
    out.respawn = await answer(() => sfm.play.respawn());
    out.startGame = await answer(() => sfm.play.startGame('maps', 500));
    try {
      await sfm.play.startGame('episode:nope');
    } catch (e) {
      out.target = (e as Error).message;
    }
    try {
      sfm.play.simulate({}, 1e6);
    } catch (e) {
      out.forever = (e as Error).message;
    }
    sfm.play.stop();
    return out;
  });
  expect(r.notReady).toEqual([false, 'not_ready']);
  expect(r.notice).toBe(false);
  expect(r.talk).toEqual([false, 'no_such_dialogue']);
  expect(r.cutscene).toEqual([false, 'no_such_cutscene']);
  expect(r.choose).toEqual([false, 'no_dialogue']);
  expect(r.respawn).toEqual([false, 'not_multiplayer']);
  expect(r.startGame).toEqual([false, 'already_playing']);
  expect(r.target).toMatch(/is not something to play/);
  expect(r.forever).toMatch(/seconds must be from 0 to 600/);
});

test('asking for what is already so answers true', async ({ page }) => {
  await open(page, 'Music');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    return [
      sfm.setMapMusic('hospital-ward'),
      sfm.setMapMusic('hospital-ward'),
      sfm.setEnvironment({ sky: 'night', fogDensity: 30 }),
      sfm.setEnvironment({ sky: 'night', fogDensity: 30 }),
      sfm.setWeather('snow', 40),
      sfm.setWeather('snow', 40),
      sfm.lastError(),
    ];
  });
  expect(r).toEqual([true, true, true, true, true, true, null]);
});

test('areas, lists and plans: huge areas cost nothing, nulls and out-of-range values throw', async ({ page }) => {
  await open(page, 'Plans');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    const threw = (f: () => unknown) => {
      try {
        f();
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const t0 = performance.now();
    const water = threw(() => sfm.setWater({ x: -1_000_000, y: 3, w: 2_000_000, h: 2 }));
    const copy = sfm.copyArea({ x: -5, y: -5, w: 1e7, h: 1e7 });
    const ms = performance.now() - t0;
    const room = { id: 'a', x: 0, y: 0, w: 8, h: 8 };
    return {
      ms,
      water,
      copy,
      link: threw(() => sfm.buildLevel({ rooms: [room], start: 'a', links: [null as never] })),
      thing: threw(() => sfm.buildLevel({ rooms: [room], start: 'a', things: [null as never] })),
      select: threw(() => sfm.select([null as never])),
      wide: threw(() => sfm.buildLevel({ rooms: [room], start: 'a', width: 600 })),
      sky: threw(() => sfm.buildLevel({ rooms: [room], start: 'a', environment: { sky: 'purple' as never } })),
      fog: threw(() => sfm.buildLevel({ rooms: [room], start: 'a', environment: { fogDensity: 900 } })),
      music: threw(() => sfm.setEnvironment({ music: 'snd_nope' })),
      maps: sfm.getProject()!.levels.length,
      small: (() => {
        sfm.buildLevel({ rooms: [room], start: 'a', width: 8, height: 8 });
        return [sfm.getLevel()!.width, sfm.getLevel()!.height];
      })(),
    };
  });
  expect(r.ms).toBeLessThan(2000);
  expect(r.water).toBe('');
  expect(r.copy).not.toBeNull();
  expect(r.link).toMatch(/every link must be an object/);
  expect(r.thing).toMatch(/every thing must be an object/);
  expect(r.select).toMatch(/select: cells\[0\] must be a cell/);
  expect(r.wide).toMatch(/plan\.width must be from 8 to 512 cells, not 600/);
  expect(r.sky).toMatch(/sky/);
  expect(r.fog).toMatch(/fogDensity must be from 0 to 100, not 900/);
  expect(r.music).toMatch(/not one of the project's sounds or tunes/);
  expect(r.maps).toBe(1);
  expect(r.small).toEqual([8, 8]);
});

test('save says why it saved nothing; a sprite sheet that is too big is refused saying how big it may be', async ({ page, context }) => {
  await open(page, 'Two tabs');
  const other = await context.newPage();
  await other.goto('/'); // reopens the last project: the same one
  await expect(other.getByTestId('editor')).toBeVisible();
  expect(await page.evaluate(() => (window.sfm.createRoom(2, 2, 8, 8), window.sfm.save()))).toBe(true);
  const second = await other.evaluate(async () => {
    window.sfm.createRoom(20, 2, 8, 8);
    return [await window.sfm.save(), window.sfm.lastError()?.message];
  });
  expect(second[0]).toBe(false);
  expect(second[1]).toMatch(/saved in another tab or window/);
  await other.close();
  const big = await page.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 4100;
    c.height = 16;
    c.getContext('2d')!.fillRect(0, 0, 4100, 16);
    try {
      await window.sfm.addSheet('Wide', c.toDataURL('image/png'), { frameW: 16, frameH: 16, animations: [] } as never);
      return '';
    } catch (e) {
      return (e as Error).message;
    }
  });
  expect(big).toMatch(/4100 × 16 pixels; a sprite sheet can be up to 4096/);
});

test('while the owner draws, every call that changes the project, a map, a floor, the selection or the view answers busy', async ({ page }) => {
  await open(page, 'Held');
  const before = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.placeThing(5, 5, 'pickup_health');
    const second = sfm.addMap('empty', 'Second');
    sfm.switchMap(sfm.getProject()!.levels[0].id);
    sfm.addFloor('top');
    sfm.switchFloor(0);
    sfm.setTool('wall');
    const backup = (await sfm.backupFile()).base64;
    return {
      id: sfm.getProject()!.id,
      map: sfm.getLevel()!.id,
      second,
      backup,
      maps: sfm.getProject()!.levels.length,
      floors: sfm.floors().length,
      things: sfm.things().length,
      projects: sfm.listProjects().length,
    };
  });
  const p = await cellPoint(page, 30, 30);
  const q = await cellPoint(page, 33, 30);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down(); // the owner paints walls
  await page.mouse.move(q.x, q.y, { steps: 4 });
  const during = await page.evaluate(
    async ([second, backup]) => {
      const sfm = window.sfm;
      const calls: Record<string, () => unknown> = {
        newProject: () => sfm.newProject('B', 'empty'),
        openProject: () => sfm.openProject(sfm.listProjects()[0].id),
        importBackup: () => sfm.importBackup(backup),
        save: () => sfm.save(),
        addMap: () => sfm.addMap('empty', 'Third'),
        switchMap: () => sfm.switchMap(second!),
        addFloor: () => sfm.addFloor('top'),
        switchFloor: () => sfm.switchFloor(1),
        createRoom: () => sfm.createRoom(14, 2, 8, 8),
        buildLevel: () => sfm.buildLevel({ rooms: [{ id: 'a', x: 2, y: 2, w: 8, h: 8 }], start: 'a' }),
        paint: () => sfm.paint([{ x: 40, y: 40 }], 'wall'),
        select: () => sfm.select([{ x: 4, y: 4 }]),
        selectRoom: () => sfm.selectRoom(4, 4),
        setTool: () => sfm.setTool('select'),
        setView: () => sfm.setView({ zoom: 24 }),
        placeThing: () => sfm.placeThing(4, 4, 'pickup_health'),
        removeThing: () => sfm.removeThing(sfm.things()[0].id),
        addDocument: () => sfm.story.addDocument('Note', { text: 'Hello' }),
        addDialogue: () => sfm.addDialogue('Talk'),
        setGameSettings: () => sfm.setGameSettings({ enemies: { zombie: { health: 40 } } }),
        setEnvironment: () => sfm.setEnvironment({ sky: 'night' }),
        setMapMusic: () => sfm.setMapMusic('hospital-ward'),
        makeMusic: () => sfm.makeMusic({ mood: 'tense' }),
        addArt: () => sfm.addArt('Dot', 'sprite', [['#ff0000']]),
        batch: () => sfm.batch('AI: two rooms', (s) => s.createRoom(14, 2, 8, 8)),
        undo: () => sfm.undo(),
      };
      const out: Record<string, unknown> = {};
      for (const [name, call] of Object.entries(calls)) {
        try {
          const answer = await call();
          out[name] = { answer: answer ?? null, code: sfm.lastError()?.code };
        } catch (e) {
          out[name] = { threw: /drawing on the map/.test((e as Error).message), code: sfm.lastError()?.code };
        }
      }
      // Reading goes on.
      out.reads = [sfm.getProject()!.id, sfm.getLevel()!.id, sfm.floors().length, sfm.things().length];
      return out;
    },
    [before.second, before.backup] as const,
  );
  await page.mouse.up();
  for (const [name, r] of Object.entries(during)) if (name !== 'reads') expect(r, name).toMatchObject({ code: 'busy' });
  expect(during.reads).toEqual([before.id, before.map, before.floors, before.things]);
  // The owner's walls are in their project, as one undo step of theirs, and it saves.
  const after = await page.evaluate(async () => {
    const sfm = window.sfm;
    return {
      id: sfm.getProject()!.id,
      maps: sfm.getProject()!.levels.length,
      floors: sfm.floors().length,
      things: sfm.things().length,
      walls: [30, 31, 32, 33].map((x) => sfm.getCell(x, 30)?.kind),
      undo: sfm.history().undo.at(-1),
      projects: sfm.listProjects().length,
      saved: await sfm.save(),
    };
  });
  expect(after).toMatchObject({ id: before.id, maps: before.maps, floors: before.floors, things: before.things, projects: before.projects, saved: true });
  expect(after.walls).toEqual(['wall', 'wall', 'wall', 'wall']);
  expect(after.undo).toMatch(/wall/i);
});

test('a release the browser never reported (the window lost focus) ends the hold: a newProject waiting for it goes on, and moving the mouse paints nothing', async ({
  page,
}) => {
  await open(page, 'Lost release');
  await page.evaluate(() => {
    window.sfm.createRoom(2, 2, 12, 10); // unsaved: leaving writes its recovery copy first
    window.sfm.setTool('wall');
  });
  // Slow storage, so newProject is still writing that copy when the owner presses the mouse.
  await page.evaluate(() => {
    const was = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, 'oncomplete')!;
    Object.defineProperty(IDBTransaction.prototype, 'oncomplete', {
      configurable: true,
      get() {
        return was.get!.call(this);
      },
      set(fn: ((ev: Event) => void) | null) {
        was.set!.call(this, fn && ((ev: Event) => setTimeout(() => fn.call(this, ev), 1500)));
      },
    });
  });
  const cdp = await page.context().newCDPSession(page);
  const mouse = (type: string, x: number, y: number, held: boolean) =>
    cdp.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: held || type !== 'mouseMoved' ? 'left' : 'none',
      buttons: held ? 1 : 0,
      clickCount: 1,
    } as never);
  const a = await cellPoint(page, 20, 20);
  await mouse('mouseMoved', a.x, a.y, false);
  await page.evaluate(() => {
    const w = window as unknown as { made: Promise<string> };
    w.made = window.sfm.newProject('After the hold', 'empty').then(() => 'done');
  });
  await mouse('mousePressed', a.x, a.y, true);
  await page.waitForTimeout(2500);
  const waiting = await page.evaluate(() => window.sfm.getProject()!.name);
  // Alt+Tab while the button is held: the release never comes.
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  const made = await page.evaluate(() => (window as unknown as { made: Promise<string> }).made);
  const now = await page.evaluate(() => {
    window.sfm.select([{ x: 1, y: 1 }]);
    return { name: window.sfm.getProject()!.name, code: window.sfm.lastError()?.code ?? null };
  });
  expect(waiting, 'newProject waits while the owner holds the mouse').toBe('Lost release');
  expect(made).toBe('done');
  expect(now).toEqual({ name: 'After the hold', code: null });
  // Moving the mouse with no button held draws nothing.
  await page.evaluate(() => window.sfm.setTool('wall'));
  const b = await cellPoint(page, 24, 20);
  await mouse('mouseMoved', b.x, b.y, false);
  expect(await page.evaluate(() => window.sfm.getCell(24, 20)?.kind)).not.toBe('wall');
});

test('a room, corridor or select drag holds the API off too: no map or project swap, and the owner’s shape lands where they drew it', async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, 'Drags');
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 10, 8);
    sfm.placeThing(5, 5, 'pickup_health');
    const second = sfm.addMap('empty', 'Second');
    sfm.switchMap(sfm.getProject()!.levels[0].id);
    await sfm.save();
    return { project: sfm.getProject()!.id, first: sfm.getLevel()!.id, second };
  });
  /** Hold the mouse down from one cell to another with a tool, try the calls, then let go. */
  const during = async (tool: string, from: [number, number], to: [number, number]) => {
    await page.evaluate((t) => window.sfm.setTool(t as never), tool);
    const a = await cellPoint(page, ...from);
    const b = await cellPoint(page, ...to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 5 });
    const r = await page.evaluate(async (ids) => {
      const sfm = window.sfm;
      const out: Record<string, unknown> = {};
      const code = () => sfm.lastError()?.code ?? null;
      const tryIt = async (name: string, f: () => unknown) => {
        try {
          const v = await f();
          out[name] = { answer: v ?? null, code: code() };
        } catch (e) {
          out[name] = { threw: /drawing on the map/.test((e as Error).message), code: code() };
        }
      };
      await tryIt('switchMap', () => sfm.switchMap(ids.second));
      await tryIt('newProject', () => sfm.newProject('Script project', 'empty'));
      await tryIt('openProject', () => sfm.openProject(ids.project));
      await tryIt('createRoom', () => sfm.createRoom(14, 20, 6, 6));
      await tryIt('applyRoomStyle', () => sfm.applyRoomStyle({ x: 5, y: 5 }, 'lab'));
      await tryIt('select', () => sfm.select([{ x: 5, y: 5 }]));
      return { out, project: sfm.getProject()!.id, map: sfm.getLevel()!.id };
    }, ids);
    await page.mouse.up();
    return r;
  };
  for (const [tool, from, to] of [
    ['room', [24, 4], [32, 10]],
    ['corridor', [12, 6], [20, 6]],
    ['select', [3, 3], [8, 8]],
  ] as const) {
    const r = await during(tool, [...from], [...to]);
    expect(r.project, tool).toBe(ids.project);
    expect(r.map, tool).toBe(ids.first);
    for (const [name, v] of Object.entries(r.out)) expect(v, `${name} during a ${tool} drag`).toMatchObject({ code: 'busy' });
  }
  const after = await page.evaluate((ids) => {
    const sfm = window.sfm;
    const out = {
      project: sfm.getProject()!.id,
      map: sfm.getLevel()!.id,
      room: sfm.getCell(24, 4)?.kind,
      corridor: sfm.getCell(16, 6)?.kind,
      scriptRoom: sfm.getCell(14, 20)?.kind,
      projects: sfm.listProjects().filter((p) => p.name === 'Script project').length,
    };
    sfm.switchMap(ids.second);
    return { ...out, second: sfm.getCell(24, 4)?.kind };
  }, ids);
  // The owner's room and corridor are on the map they drew them on, and no script change slipped in.
  expect(after).toMatchObject({ project: ids.project, map: ids.first, room: 'wall', corridor: 'floor', scriptRoom: 'empty', projects: 0, second: 'empty' });
  // Once the mouse is let go, calls work again.
  expect(await page.evaluate(() => window.sfm.createRoom(14, 20, 6, 6))).toBe(true);
});

test('a project swap asked for just before the owner starts drawing waits until they let go', async ({ page }) => {
  await open(page, 'First');
  await page.evaluate(() => window.sfm.setTool('wall'));
  const p = await cellPoint(page, 30, 30);
  await page.mouse.move(p.x, p.y);
  const press = (type: 'pointerdown' | 'pointerup') =>
    page.evaluate(
      ([type, x, y]) => {
        const canvas = document.querySelector('[data-testid="map-canvas"]')!;
        const init = { clientX: x, clientY: y, button: 0, buttons: type === 'pointerdown' ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true };
        canvas.dispatchEvent(new PointerEvent(type as string, { ...init, bubbles: true, cancelable: true }));
      },
      [type, p.x, p.y] as const,
    );
  // The call is asked for first; the owner presses the mouse in the same moment, before the recovery copy is written.
  const mid = await page.evaluate(
    async ([x, y]) => {
      const w = window as unknown as { swap: Promise<void> };
      w.swap = window.sfm.newProject('Second', 'empty');
      const canvas = document.querySelector('[data-testid="map-canvas"]')!;
      const init = { clientX: x, clientY: y, button: 0, buttons: 1, pointerId: 1, pointerType: 'mouse', isPrimary: true };
      canvas.dispatchEvent(new PointerEvent('pointerdown', { ...init, bubbles: true, cancelable: true }));
      await new Promise((r) => setTimeout(r, 400));
      return { name: window.sfm.getProject()!.name, wall: window.sfm.getCell(30, 30)?.kind };
    },
    [p.x, p.y] as const,
  );
  await press('pointerup');
  await page.evaluate(() => (window as unknown as { swap: Promise<void> }).swap);
  expect(mid).toEqual({ name: 'First', wall: 'wall' });
  expect(await page.evaluate(() => [window.sfm.getProject()!.name, window.sfm.history().undo.length])).toEqual(['Second', 0]);
});

test('pixel art has a size limit and square rows; a bad row says which', async ({ page }) => {
  await open(page, 'Art');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const tryIt = async (rows: unknown) => {
      const t0 = performance.now();
      try {
        await sfm.addArt('X', 'sprite', rows as string[][]);
        return { ok: true, ms: performance.now() - t0 };
      } catch (e) {
        return { threw: (e as Error).message, code: sfm.lastError()?.code, ms: performance.now() - t0 };
      }
    };
    return {
      huge: await tryIt(new Array(10_000)),
      million: await tryIt(new Array(1e6)),
      holes: await tryIt(new Array(64)),
      ragged: await tryIt([['#ff0000', '#ff0000'], ['#ff0000']]),
      gap: await tryIt([['#ff0000', ''], new Array(2)]),
      fine: await tryIt([
        ['#ff0000', ''],
        ['#00ff00', '#0000ff80'],
      ]),
      art: sfm.art().length,
    };
  });
  expect(r.huge).toMatchObject({ code: 'bad_input' });
  expect(r.huge.threw).toMatch(/rows has 10000 rows; a picture can be up to 4096 × 4096/);
  expect(r.huge.ms).toBeLessThan(500);
  expect(r.million.threw).toMatch(/rows has 1000000 rows/);
  expect(r.million.code).toBe('bad_input');
  expect(r.holes.threw).toMatch(/rows\[0\] must be a list of colours, not nothing/);
  expect(r.ragged.threw).toMatch(/rows\[1\] has 1 colours, but there are 2 rows/);
  expect(r.gap.threw).toMatch(/rows\[1\]\[0\] must be a colour/);
  expect(r.fine).toMatchObject({ ok: true });
  expect(r.art).toBe(1);
});

test('dialogue lines, documents, sequences and planned rooms are refused when reopening would change them', async ({ page }) => {
  await open(page, 'Kept');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const threw = (f: () => unknown) => {
      try {
        f();
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const d = sfm.addDialogue('Talk');
    const flags = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`f${i}`, true]));
    const acts = Array.from({ length: 21 }, () => ({ do: 'message' as const, text: 'Hi' }));
    const room = { id: 'a', x: 2, y: 2, w: 8, h: 8 };
    const out = {
      flags: threw(() => sfm.addLine(d, 'Hi', { set: flags })),
      actions: threw(() => sfm.addLine(d, 'Hi', { actions: acts as never })),
      audio: threw(() => sfm.addLine(d, 'Hi', { audio: 'snd_nope' })),
      longLine: threw(() => sfm.addLine(d, 'x'.repeat(2001))),
      docName: threw(() => sfm.story.addDocument('N'.repeat(81))),
      docTitle: threw(() => sfm.story.addDocument('Doc', { title: 'T'.repeat(121) })),
      page: threw(() => sfm.story.addDocument('Doc', { text: 'p'.repeat(20001) })),
      pages: threw(() => sfm.story.addDocument('Doc', { pages: Array.from({ length: 101 }, () => 'page') as never })),
      seqName: threw(() => sfm.story.addSequence('S'.repeat(81))),
      slideTitle: threw(() => sfm.story.addSequence('Seq', [{ title: 'T'.repeat(201) }])),
      seconds: threw(() => sfm.story.addSequence('Seq', [{ seconds: 0.5 }])),
      slides: threw(() =>
        sfm.story.addSequence(
          'Seq',
          Array.from({ length: 10_000 }, () => ({})),
        ),
      ),
      textType: threw(() => sfm.story.addSequence('Seq', [{ text: 5 as never }])),
      light: threw(() => sfm.buildLevel({ rooms: [{ ...room, light: 500 }], start: 'a' })),
      high: threw(() => sfm.buildLevel({ rooms: [{ ...room, floorHeight: 1e6 }], start: 'a' })),
      low: threw(() => sfm.buildLevel({ rooms: [{ ...room, ceilingHeight: -5 }], start: 'a' })),
      maps: sfm.getProject()!.levels.length,
      story: JSON.stringify([sfm.dialogues()[0].lines, sfm.getProject()!.story.documents, sfm.getProject()!.story.sequences]),
    };
    // What is accepted is stored as reopening keeps it.
    const line = sfm.addLine(d, 'Hello', { set: { met: true } });
    sfm.addChoice(d, line, 'Bye');
    sfm.story.addDocument('Diary', { pages: [] });
    sfm.story.addSequence('Intro', [{ title: 'Night', seconds: 3 }]);
    sfm.buildLevel({ rooms: [{ ...room, light: 33.3, floorHeight: 2.2, ceilingHeight: 10 }], start: 'a' });
    const map = sfm.getLevel()!.id;
    const kept = () => JSON.stringify([sfm.getProject()!.story, sfm.getCell(4, 4)]);
    const before = kept();
    const id = sfm.getProject()!.id;
    await sfm.save();
    await sfm.newProject('Other', 'empty');
    await sfm.openProject(id);
    sfm.switchMap(map);
    return { ...out, before, after: kept(), cell: sfm.getCell(4, 4) };
  });
  expect(r.flags).toMatch(/addLine: set has 21 entries; the game keeps only 20/);
  expect(r.actions).toMatch(/addLine: actions has 21 entries; the game keeps only 20/);
  expect(r.audio).toMatch(/addLine: opts\.audio must be one of your sounds, not "snd_nope"/);
  expect(r.longLine).toMatch(/text is 2001 letters long; the game keeps up to 2000/);
  expect(r.docName).toMatch(/story\.addDocument: name is 81 letters long; the game keeps up to 80/);
  expect(r.docTitle).toMatch(/title is 121 letters long; the game keeps up to 120/);
  expect(r.page).toMatch(/pages\[0\]\.text is 20001 letters long; the game keeps up to 20000/);
  expect(r.pages).toMatch(/pages has 101 entries; the game keeps only 100/);
  expect(r.seqName).toMatch(/story\.addSequence: name is 81 letters long/);
  expect(r.slideTitle).toMatch(/slides\[0\]\.title is 201 letters long; the game keeps up to 200/);
  expect(r.seconds).toMatch(/slides\[0\]\.seconds must be from 1 to 120, not 0\.5/);
  expect(r.slides).toMatch(/slides has 10000 entries; the game keeps only 200/);
  expect(r.textType).toMatch(/slides\[0\]\.text must be a string, not 5/);
  expect(r.light).toMatch(/rooms\[0\]\.light must be from 0 to 100, not 500/);
  expect(r.high).toMatch(/rooms\[0\]\.floorHeight must be from -64 to 122/);
  expect(r.low).toMatch(/rooms\[0\]\.ceilingHeight must be at least 6/);
  expect(r.maps).toBe(1);
  expect(JSON.parse(r.story)).toEqual([[], [], []]);
  expect(r.cell).toMatchObject({ light: 33, floorHeight: 2, ceilingHeight: 10 });
  expect(JSON.parse(r.after)).toEqual(JSON.parse(r.before));
});

test('water goes when its cell becomes a wall, a doorway or a lift', async ({ page }) => {
  await open(page, 'Wet');
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    sfm.createRoom(2, 2, 12, 8);
    sfm.setWater({ x: 3, y: 3, w: 10, h: 6 });
    sfm.paint([{ x: 4, y: 4 }], 'wall');
    sfm.setLift([{ x: 8, y: 4 }], { to: 16 });
    const wet = (x: number, y: number) => !!sfm.getCell(x, y)?.water;
    const now = [wet(4, 4), wet(8, 4), wet(6, 6)];
    const id = sfm.getProject()!.id;
    const level = JSON.stringify(sfm.getLevel()!.floors[0].cells);
    await sfm.save();
    await sfm.newProject('Other', 'empty');
    await sfm.openProject(id);
    return { now, same: JSON.stringify(sfm.getLevel()!.floors[0].cells) === level };
  });
  expect(r.now).toEqual([false, false, true]);
  expect(r.same).toBe(true);
});

test('a misspelt plan key throws naming it; an event on an object that is not there is refused', async ({ page }) => {
  await open(page, 'Typos', 'starter-room');
  const r = await page.evaluate(() => {
    const sfm = window.sfm;
    const threw = (f: () => unknown) => {
      try {
        f();
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    };
    const room = { id: 'a', x: 2, y: 2, w: 8, h: 8 };
    const b = { id: 'b', x: 12, y: 2, w: 8, h: 8 };
    const d = sfm.addDialogue('Talk');
    const events = () => sfm.getLevel()!.story.events.length;
    const was = events();
    return {
      prest: threw(() => sfm.buildLevel({ rooms: [{ ...room, prest: 'lab' } as never], start: 'a' })),
      widht: threw(() => sfm.buildLevel({ rooms: [room, b], links: [{ from: 'a', to: 'b', widht: 2 } as never], start: 'a' })),
      dor: threw(() => sfm.buildLevel({ rooms: [room, b], links: [{ from: 'a', to: 'b', dor: true } as never], start: 'a' })),
      cuont: threw(() => sfm.buildLevel({ rooms: [room], things: [{ type: 'pickup_health', room: 'a', cuont: 3 } as never], start: 'a' })),
      wide: threw(() => sfm.buildLevel({ rooms: [room, b], links: [{ from: 'a', to: 'b', width: 9 }], start: 'a' })),
      use: threw(() => sfm.triggerDialogue(d, { use: 'thg_nope' })),
      pickup: threw(() => sfm.story.addEvent('Take', { kind: 'pickup', thing: 'thg_nope' }, [])),
      show: threw(() => sfm.story.addEvent('Show', 'start' as never, [{ do: 'show', thing: 'thg_nope' }])),
      stored: events() - was,
      maps: sfm.getProject()!.levels.length,
    };
  });
  expect(r.prest).toMatch(/rooms\[0\] has no "prest". Did you mean "preset"\?/);
  expect(r.widht).toMatch(/links\[0\] has no "widht". It takes: from, to, door, key, width/);
  expect(r.dor).toMatch(/links\[0\] has no "dor". Did you mean "door"\?/);
  expect(r.cuont).toMatch(/things\[0\] has no "cuont". It takes: type, room, count, props/);
  expect(r.wide).toMatch(/links\[0\]\.width must be 1, 2 or 3 cells, not 9/);
  expect(r.use).toMatch(/"thg_nope" is not an object on this map/);
  expect(r.pickup).toMatch(/trigger\.thing "thg_nope" is not an object on this map/);
  expect(r.show).toMatch(/actions\[0\]\.thing "thg_nope" is not an object on this map/);
  expect(r.stored).toBe(0);
  expect(r.maps).toBe(1);
});

test('the command-line tool: --help is an answer, a bad help name is a plain message, --out makes its folder', async () => {
  const run = (args: string[]) => spawnSync(process.execPath, ['tools/sfm.mjs', ...args], { encoding: 'utf8' });
  const help = run(['--help']);
  expect(help.status).toBe(0);
  expect(help.stdout).toContain('Usage:');
  expect(run([]).status).toBe(1);
  const app = resolve(process.env.SFM_APP ?? 'release/Simple FPS Maker.html');
  test.skip(!existsSync(app), 'needs the built app');
  const bad = run(['help', 'creatRoom', '--app', app]);
  expect(bad.status).toBe(1);
  expect(bad.stderr).toMatch(/There is no sfm\.creatRoom\. Did you mean 'createRoom'\?/);
  expect(bad.stderr).not.toMatch(/\n\s+at /);
  // A folder where a file belongs is a plain message, not EISDIR.
  for (const args of [
    ['run', 'tools', '--app', app],
    ['run', 'tools/examples/two-rooms.js', '--app', 'tools'],
    ['run', 'tools/examples/two-rooms.js', '--in', 'tools', '--app', app],
    ['run', 'tools/examples/two-rooms.js', '--out', 'tools', '--app', app],
  ]) {
    const r = run(args);
    expect(r.status, args.join(' ')).toBe(1);
    expect(r.stderr, args.join(' ')).toMatch(/tools is a folder, not .*Give the file itself\./);
    expect(r.stderr, args.join(' ')).not.toMatch(/EISDIR|\n\s+at /);
  }
  const dir = mkdtempSync(join(tmpdir(), 'sfm-out-'));
  const out = join(dir, 'new', 'deeper', 'two-rooms.sfm');
  const made = run(['run', 'tools/examples/two-rooms.js', '--out', out, '--app', app]);
  expect(made.status, made.stderr).toBe(0);
  expect(existsSync(out)).toBe(true);
  rmSync(dir, { recursive: true, force: true });
});

/** Examples that answer false or null without that being a failure (nothing to show, not a multiplayer game). */
// backups.status().problem: null while saving and Version History work (API-47).
const NOT_FAILURES = ['play.match', 'shell.position', 'backups.status'];
/** Examples that are refused in this scene, with a reason (the player is alive; no story screen shows). */
const REFUSED_HERE = ['play.respawn', 'shell.skipStory'];
/** Host an online co-op game on this page from its title screen, as a person does. */
async function hostOnline(p: Page): Promise<void> {
  await p.evaluate(() => window.sfm.play.stop());
  expect(await p.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await p.getByTestId('title-coop').click();
  await p.getByTestId('mp-name').fill('Hosty');
  await p.getByTestId('mp-host-menu').click();
  await p.getByTestId('mp-mode-coop').click();
  await p.getByTestId('mp-mission').click();
  await p.getByTestId('mp-start-online').click();
  await expect(p.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => p.evaluate(() => window.sfm.play.match()?.online), { timeout: 20_000 }).toBe('host');
}
/** This page on its Join a Game screen. */
async function joinScreen(p: Page, name: string): Promise<void> {
  await p.evaluate(() => window.sfm.play.stop());
  expect(await p.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await p.getByTestId('title-join').click();
  await p.getByTestId('mp-name').fill(name);
}

/** Examples that start a playtest of their own (the scene stops any other first). */
const STARTERS = ['play.start', 'play.startGame', 'play.stop', 'play.fromTitle', 'play.testMultiplayer', 'play.splitScreen'];

test('every example in sfm.help() runs in a scene that fits it', async ({ page, browser }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // The other computer of the online examples (invite, join, reply, kick): a second browser with its own game.
  let peer: Page | null = null;
  const peerErrors: string[] = [];
  const otherComputer = async () => {
    if (peer) return peer;
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    peer = await ctx.newPage();
    peer.on('pageerror', (e) => peerErrors.push(String(e)));
    await peer.goto('/');
    await peer.waitForFunction(() => !!window.sfm);
    await peer.evaluate(async () => {
      await window.sfm.newProject('Guest copy', 'starter-room');
      window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    });
    return peer;
  };
  // What the people at the two computers do with the mouse, for the examples' scenes ('here': this page).
  await page.exposeFunction('examplePeer', async (op: 'host here' | 'join here' | 'host' | 'join', code?: string): Promise<string | null> => {
    if (op === 'host here') return hostOnline(page).then(() => null);
    if (op === 'join here') return joinScreen(page, 'Examples').then(() => null);
    const other = await otherComputer();
    if (op === 'host') return hostOnline(other).then(() => other.evaluate(() => window.sfm.play.invite()));
    // On its Join a Game screen, it pastes the invite and gives back its reply.
    await joinScreen(other, 'Guesty');
    return other.evaluate((c) => window.sfm.play.join(c), code!);
  });
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const results = await page.evaluate(async (STARTERS) => {
    const sfm = window.sfm;
    const peer = (window as unknown as { examplePeer: (op: 'host here' | 'join here' | 'host' | 'join', code?: string) => Promise<string | null> })
      .examplePeer;
    // ---- another project to import from: a map, an episode and a campaign of its own.
    await sfm.newProject('Hospital Pack', 'empty');
    const other = sfm.getProject()!.id;
    sfm.createRoom(2, 2, 8, 8);
    sfm.placePlayerStart(4, 4, 0);
    const hospital = sfm.addMap('empty', 'Hospital');
    sfm.createRoom(2, 2, 8, 8);
    sfm.placePlayerStart(4, 4, 0);
    const campaignOther = sfm.story.addCampaign('Hospital', [sfm.story.addEpisode('Hospital', [hospital])]);
    await sfm.save();
    // ---- a scene where the examples' names stand for something: three rooms side by side, a
    // corridor-like middle room, two floors, a story, an episode and a campaign.
    await sfm.newProject('Examples', 'empty');
    const fixture = sfm.getProject()!.id;
    const fixtureMap = sfm.getLevel()!.id;
    sfm.createRoom(2, 2, 12, 10, { roomHeight: 24 }); // A: inside x 3..12, y 3..10
    sfm.createRoom(13, 2, 3, 10); // B: inside x 14, y 3..10 (the window in 13, 5 looks into it)
    sfm.createRoom(15, 2, 10, 8); // C: inside x 16..23, y 3..8 (the door goes in 15, 6)
    sfm.createRoom(10, 14, 8, 8); // D: inside x 11..16, y 15..20 (where the teleporter sends the player)
    sfm.setLift([{ x: 16, y: 4 }], { to: 8 }); // what the switch examples link to
    sfm.placePlayerStart(4, 6, 0);
    sfm.placeThing(3, 10, 'exit');
    const boss = sfm.placeThing(20, 6, 'enemy_zombie')!;
    const id = sfm.placeThing(9, 9, 'pickup_health')!;
    const keyId = sfm.placeThing(10, 4, 'key_red')!;
    const sw = sfm.placeThing(4, 3, 'switch', { angle: 270 })!;
    const floor = sfm.floors()[0].id;
    sfm.addFloor('top');
    sfm.switchFloor(0);
    const cells = [
      { x: 6, y: 9 },
      { x: 7, y: 9 },
    ];
    const rows = Array.from({ length: 16 }, () => Array.from({ length: 16 }, () => '#556b2f'));
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 48;
    c.getContext('2d')!.fillRect(4, 4, 20, 40);
    const png = c.toDataURL('image/png');
    const sheet = await sfm.addSheet('Stomper', png, { frameW: 32, frameH: 48, animations: [{ name: 'idle', frames: [0], fps: 4, loop: true }] });
    const control = sfm.addSpeaker('Control', { style: 'radio' });
    const d = sfm.addDialogue('Intercom');
    const ask = sfm.addLine(d, 'Open it?', { speaker: control })!;
    const yes = sfm.addLine(d, 'Opening.', { next: 'end' })!;
    sfm.addChoice(d, ask, 'Open it', { goto: yes });
    const intro = sfm.story.addSequence('Opening', [{ title: 'Hi' }]);
    const cut = sfm.story.addCutscene('Cut', [{ do: 'wait', seconds: 0.5 }]);
    const objective = sfm.story.addObjective('Find the red key', 'take', { thing: keyId });
    const ep = sfm.story.addEpisode('Ep', [fixtureMap]);
    const camp = sfm.story.addCampaign('Camp', [ep]);
    sfm.batch('Scene: a barrel', () => sfm.placeThing(11, 9, 'barrel'));
    // An event on this map, and a second map (the lab) in an episode of its own.
    const ev = sfm.story.addEvent('Hello', { kind: 'start' }, [{ do: 'message', text: 'Hello.' }]);
    const lab = sfm.addMap('empty', 'Lab');
    sfm.createRoom(2, 2, 8, 8);
    sfm.placePlayerStart(4, 4, 0);
    sfm.placeThing(6, 6, 'exit');
    const ep2 = sfm.story.addEpisode('Ep 2', [lab]);
    sfm.switchMap(fixtureMap);
    sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    const problems = sfm.problems().filter((p) => p.severity === 'error');
    await sfm.save();
    const base64 = (await sfm.backupFile()).base64;
    const vars: Record<string, unknown> = {
      cells,
      floor,
      rows,
      png,
      boss,
      id,
      keyId,
      sw,
      control,
      d,
      ask,
      yes,
      intro,
      ep,
      camp,
      cut,
      base64,
      other,
      campaignId: camp,
      firstMapId: fixtureMap,
      mapId: lab,
      lab,
      ep2,
      talk: d,
      ev,
    };
    /** Names that stand for something else in one example. */
    const instead: Record<string, Record<string, unknown>> = {
      setLook: { id: sheet },
      'story.removeObjective': { id: objective },
      importProject: { campaignId: campaignOther },
    };
    const demo = () => sfm.exportPreset.save('itch demo', { campaigns: [camp], maps: [fixtureMap] });
    /** Host an online game here, invite the other computer, and take its reply (also in vars.reply). */
    const replyFromOther = async () => {
      await peer('host here');
      const invite = await sfm.play.invite();
      if (!invite) throw new Error(`no invite: ${sfm.lastError()?.message}`);
      const reply = await peer('join', invite);
      if (!reply) throw new Error('no reply from the other computer');
      vars.reply = reply;
      return reply;
    };
    /** A bot match on this map (co-op, one bot), running. */
    const botMatch = async () => {
      sfm.play.stop();
      if (!(await sfm.play.testMultiplayer({ mode: 'coop', bots: 1 }))) throw new Error(`no bot match: ${sfm.lastError()?.message}`);
      (document.querySelector('[data-testid="mp-start-bots"]') as HTMLElement).click();
      for (let i = 0; i < 100 && !sfm.play.match()?.fighters.some((f) => f.kind === 'bot'); i++) await new Promise((r) => setTimeout(r, 100));
      sfm.play.holdTime(true);
    };
    /** API-47: a version in Version History for the examples that name one (id), made just before. */
    const version = (name: string) => async () => {
      const v = await sfm.backups.create('Example version');
      if (!v) throw new Error(`no version: ${sfm.lastError()?.message}`);
      instead[name] = { id: v.id };
    };
    /** What an example needs just before it runs. */
    const before: Record<string, () => unknown> = {
      // API-47 (examples added 2026-12-08, after this test): a change since the newest version, a version, a pack.
      'backups.auto': async () => {
        await sfm.backups.create('Example version');
        sfm.placeThing(11, 4, 'barrel');
      },
      'backups.restore': version('backups.restore'),
      'backups.compare': version('backups.compare'),
      'backups.rename': version('backups.rename'),
      checkPack: () => sfm.packs()?.length || sfm.generatePack({ title: 'Example pack', campaign: { count: 1 } }) || Promise.reject(new Error(`no pack: ${sfm.lastError()?.message}`)),
      undo: () => sfm.placeThing(11, 4, 'barrel'),
      redo: () => (sfm.placeThing(11, 4, 'barrel'), sfm.undo()),
      changes: () => sfm.changes().at(-1)?.floors[0] || sfm.batch('Scene: a barrel', () => sfm.placeThing(11, 4, 'barrel')),
      'play.choose': () => sfm.play.dialogue()?.choices.length || sfm.play.talk(d),
      'play.quickLoad': () => sfm.play.quickSave(),
      getWater: () => sfm.setWater({ x: 13, y: 4, w: 5, h: 7 }, { depth: 'deep', colour: 'murky' }),
      'exportPreset.delete': demo,
      exportSummary: demo,
      mapTypes: () => sfm.setMapTypes(fixtureMap, { horde: true }),
      addMapToEpisode: () => sfm.switchMap(lab),
      removeMapFromEpisode: () => sfm.addMapToEpisode(ep, lab),
      moveMapInEpisode: () => sfm.addMapToEpisode(ep, lab),
      // Looking at the spot from a few cells west of it.
      'view.screenPoint': () => sfm.view.setCamera({ x: 5.5, y: 6.5, z: 5, yaw: 0, pitch: -10 }),
      'play.testMultiplayer': () => sfm.setMapTypes(fixtureMap, { horde: true }),
      // This computer hosts an online game (each play example has a game of its own); the other one joins with the
      // invite and sends its reply back; then the host lets them in.
      'play.invite': () => peer('host here'),
      'play.acceptReply': () => replyFromOther(),
      'play.kick': async () => {
        if (!(await sfm.play.acceptReply(await replyFromOther()))) throw new Error(`no guest: ${sfm.lastError()?.message}`);
        // In the game (slot 1) once it has loaded the map.
        for (let i = 0; i < 200 && !sfm.play.players().some((p) => p.slot === 1); i++) await new Promise((r) => setTimeout(r, 100));
      },
      // This computer, on its Join a Game screen; the other one hosts.
      'play.join': async () => {
        await peer('join here');
        vars.code = await peer('host');
      },
      'play.hurtFighter': botMatch,
    };

    // ---- the examples, in sfm.help() order
    const names = sfm
      .help()
      .split('\n')
      .map((l) => /^ {2}([\w.]+)\(/.exec(l)?.[1])
      .filter((n): n is string => !!n);
    const exampleOf = (name: string) => {
      const lines = sfm.help(name).split('\n');
      return lines
        .slice(lines.indexOf('Example:') + 1)
        .map((l) => l.replace(/^ {2}/, ''))
        .join('\n');
    };
    const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor as new (...a: string[]) => (...a: unknown[]) => Promise<unknown>;
    const out: { name: string; result: string; detail?: string; code?: string }[] = [];
    for (const name of names) {
      const code = exampleOf(name);
      const isPlay = name.startsWith('play.') && !STARTERS.includes(name);
      const isShell = name.startsWith('shell.');
      let mark = -1;
      try {
        if ((!isPlay && !isShell) || (STARTERS.includes(name) && name !== 'play.stop')) if (sfm.play.state() || sfm.shell.screen()) sfm.play.stop();
        if (sfm.getProject()?.id !== fixture) {
          if (sfm.isDirty()) await sfm.save();
          await sfm.openProject(fixture);
        }
        if (sfm.getLevel()?.id !== fixtureMap) sfm.switchMap(fixtureMap);
        if (!sfm.floors()[0].current) sfm.switchFloor(0);
        if (isShell && !sfm.shell.screen()) {
          sfm.play.stop();
          await sfm.play.startGame('maps');
        }
        if (isPlay) {
          if (!sfm.play.state() || sfm.shell.screen()) {
            sfm.play.stop();
            await sfm.play.start();
          }
          sfm.play.holdTime(true);
          if (sfm.play.state()!.health <= 0) sfm.play.restart();
        }
        mark = sfm.history().undo.length;
        await before[name]?.();
      } catch (e) {
        out.push({ name, result: 'setup failed', detail: String(e) });
        continue;
      }
      const given = { ...vars, ...instead[name] };
      let fn: (...a: unknown[]) => Promise<unknown>;
      try {
        fn = new AsyncFunction('sfm', ...Object.keys(given), `return (${code}\n);`);
      } catch {
        // Statements (const x = …; a; b): in a block of their own, so a name they make stays theirs.
        fn = new AsyncFunction('sfm', ...Object.keys(given), `{\n${code}\n}`);
      }
      try {
        const v = await fn(sfm, ...Object.values(given));
        const last = sfm.lastError();
        if (v === false || v === null)
          out.push({ name, result: last ? 'refused' : 'refused without a reason', detail: last ? `${last.code}: ${last.message}` : '', code });
        else out.push({ name, result: 'ok' });
      } catch (e) {
        out.push({ name, result: 'threw', detail: (e as Error).message, code });
      }
      // Take back what it changed, so the next example finds the scene as it was.
      try {
        if (sfm.getProject()?.id === fixture && !sfm.play.state() && !sfm.shell.screen())
          for (let i = 0; i < 50 && mark >= 0 && sfm.history().undo.length > mark; i++) sfm.undo();
      } catch {
        // an example that leaves nothing to undo
      }
    }
    sfm.play.stop();
    return { out, problems: problems.map((p) => p.message) };
  }, STARTERS);
  const bad = results.out.filter(
    (r) =>
      r.result !== 'ok' &&
      !(r.result === 'refused' && REFUSED_HERE.includes(r.name)) &&
      !(r.result === 'refused without a reason' && NOT_FAILURES.includes(r.name)),
  );
  for (const r of bad) console.log(`${r.result}: ${r.name}: ${r.code?.split('\n')[0]} -> ${r.detail}`);
  expect(results.problems).toEqual([]);
  expect(results.out.length).toBeGreaterThan(140);
  expect(bad).toEqual([]);
  expect(errors).toEqual([]);
  expect(peerErrors).toEqual([]);
  await (peer as Page | null)?.context().close();
});
