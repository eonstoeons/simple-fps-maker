/**
 * window.sfm, the automation API that AI helpers and scripts drive the editor with. Its promise:
 * a call does what it says, or answers false/null with the reason in sfm.lastError(), or throws a
 * clear message; it never changes anything silently. And every example in sfm.help() runs.
 */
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
  expect(r.far).toMatch(/steps\[0\]\.x must be from 0 to 256/);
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
      wide: threw(() => sfm.buildLevel({ rooms: [room], start: 'a', width: 300 })),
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
  expect(r.wide).toMatch(/plan\.width must be from 8 to 256 cells, not 300/);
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

/** Examples that answer false or null without that being a failure (nothing to show, not a multiplayer game). */
const NOT_FAILURES = ['play.match', 'shell.skipStory', 'shell.position'];
/** Examples that are refused in any single-player scene, with a reason. */
const REFUSED_HERE = ['play.respawn'];

test('every example in sfm.help() runs in a scene that fits it', async ({ page }) => {
  test.setTimeout(300_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  const results = await page.evaluate(async () => {
    const sfm = window.sfm;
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
    const problems = sfm.problems().filter((p) => p.severity === 'error');
    await sfm.save();
    const base64 = (await sfm.backupFile()).base64;
    const vars: Record<string, unknown> = { cells, floor, rows, png, boss, id, keyId, sw, control, d, ask, yes, intro, ep, camp, cut, base64 };
    /** Names that stand for something else in one example. */
    const instead: Record<string, Record<string, unknown>> = { setLook: { id: sheet }, 'story.removeObjective': { id: objective } };
    /** What an example needs just before it runs. */
    const before: Record<string, () => unknown> = {
      undo: () => sfm.placeThing(11, 4, 'barrel'),
      redo: () => (sfm.placeThing(11, 4, 'barrel'), sfm.undo()),
      changes: () => sfm.changes().at(-1)?.floors[0] || sfm.batch('Scene: a barrel', () => sfm.placeThing(11, 4, 'barrel')),
      'play.choose': () => sfm.play.dialogue()?.choices.length || sfm.play.talk(d),
      'play.quickLoad': () => sfm.play.quickSave(),
      getWater: () => sfm.setWater({ x: 13, y: 4, w: 5, h: 7 }, { depth: 'deep', colour: 'murky' }),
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
      const isPlay = name.startsWith('play.') && !['play.start', 'play.startGame', 'play.stop'].includes(name);
      const isShell = name.startsWith('shell.');
      let mark = -1;
      try {
        if ((!isPlay && !isShell) || name === 'play.start' || name === 'play.startGame') if (sfm.play.state() || sfm.shell.screen()) sfm.play.stop();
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
  });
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
});
