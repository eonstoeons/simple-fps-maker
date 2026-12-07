/**
 * Story gauntlet: dialogues, cutscenes, events, the music and the voices in
 * the hard corners — a dialogue started by another's first line, a cutscene
 * at the exit, dying during a goodbye, pausing an over-the-action dialogue,
 * flag events that turn each other on, skipped walks, the made tune after a
 * quick load and a restart, the music at the start of a map, title music
 * and the sound URLs a playtest makes.
 */
import { expect, test, type Browser, type Page } from '@playwright/test';
import { collectErrors, markMapsFor, titleButton, type MpMode } from './helpers';

// The online co-op check runs two browsers on one computer: plain local addresses, so they find each other without a network.
test.use({ launchOptions: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] } });

declare global {
  interface Window {
    __musicTargets: number[];
    __loops: { dur: number; rate: number; stopped: boolean }[];
    __blobs: { made: { url: string; type: string; size: number }[]; revoked: string[] };
    __played: string[];
  }
}

async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** A mono 16-bit WAV of a sine tone. */
function wav(seconds: number, freq: number, rate = 8000): Buffer {
  const n = Math.round(seconds * rate);
  const b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write('WAVE', 8);
  b.write('fmt ', 12);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / rate) * 8000), 44 + i * 2);
  return b;
}

async function importSounds(page: Page, files: { name: string; buffer: Buffer }[]): Promise<void> {
  await page.getByTestId('tab-library').click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('lib-import-sound').click();
  await (await chooser).setFiles(files.map((f) => ({ ...f, mimeType: 'audio/wav' })));
  await expect.poll(() => page.evaluate(() => window.sfm.getProject()!.assets.filter((a) => a.kind === 'sound').length)).toBe(files.length);
}

/** Watch audio blob URLs made and freed. */
async function watchBlobs(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__blobs = { made: [], revoked: [] };
    const make = URL.createObjectURL.bind(URL);
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.createObjectURL = (o: Blob | MediaSource) => {
      const url = make(o);
      if (o instanceof Blob && o.type.startsWith('audio/')) window.__blobs.made.push({ url, type: o.type, size: o.size });
      return url;
    };
    URL.revokeObjectURL = (url: string) => {
      window.__blobs.revoked.push(url);
      revoke(url);
    };
  });
}

const liveBlobs = (page: Page) => page.evaluate(() => window.__blobs.made.filter((b) => !window.__blobs.revoked.includes(b.url)).length);

/** Watch the music: the volumes asked of the made tune's gains, and every looping source started and stopped. */
async function watchAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__musicTargets = [];
    window.__loops = [];
    const musicParams = new WeakSet<AudioParam>();
    const rec = new WeakMap<AudioNode, { dur: number; rate: number; stopped: boolean }>();
    const connect = AudioNode.prototype.connect as (this: AudioNode, ...a: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      const dest = a[0];
      if (this instanceof AudioBufferSourceNode && this.loop && this.buffer && dest instanceof GainNode && this.buffer.sampleRate === 22050)
        musicParams.add(dest.gain);
      return connect.apply(this, a);
    } as typeof AudioNode.prototype.connect;
    const target = AudioParam.prototype.setTargetAtTime;
    AudioParam.prototype.setTargetAtTime = function (this: AudioParam, v: number, t: number, c: number) {
      if (musicParams.has(this)) window.__musicTargets.push(v);
      return target.call(this, v, t, c);
    };
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (this: AudioBufferSourceNode, ...a: number[]) {
      if (this.loop && this.buffer) {
        const r = { dur: Math.round(this.buffer.duration * 10) / 10, rate: this.buffer.sampleRate, stopped: false };
        rec.set(this, r);
        window.__loops.push(r);
      }
      return start.apply(this, a as [number, number, number]);
    };
    const stop = AudioScheduledSourceNode.prototype.stop;
    AudioScheduledSourceNode.prototype.stop = function (this: AudioScheduledSourceNode, w?: number) {
      const r = rec.get(this);
      if (r) r.stopped = true;
      return stop.call(this, w);
    };
  });
}

test.describe('dialogues', () => {
  test('a flag set on the first line starts a second dialogue: it follows the first', async ({ page }) => {
    const errors = collectErrors(page);
    await arena(page, 'Dialogue chain');
    const ids = await page.evaluate(() => {
      const sfm = window.sfm;
      const guard = sfm.addDialogue('Guard');
      sfm.addLine(guard, 'Halt! Who goes there?', { set: { met_guard: true }, voiced: false });
      sfm.addLine(guard, 'Fine, go on.', { voiced: false });
      const radio = sfm.addDialogue('Radio');
      sfm.addLine(radio, 'Control here: you met the guard.', { voiced: false });
      sfm.triggerDialogue(radio, { flag: 'met_guard' });
      return { guard, radio };
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await page.evaluate((id) => window.sfm.play.talk(id), ids.guard);
    const seen: string[] = [];
    for (let i = 0; i < 6; i++) {
      const d = await page.evaluate(() => window.sfm.play.dialogue());
      if (!d) break;
      seen.push(d.line.text);
      await page.evaluate(() => window.sfm.play.dialogueNext());
    }
    const st = await page.evaluate(() => window.sfm.play.state()!);
    expect(st.story.flags).toContain('met_guard');
    expect(seen).toEqual(['Halt! Who goes there?', 'Fine, go on.', 'Control here: you met the guard.']);
    expect(errors).toEqual([]);
  });

  test('a dialogue whose first line ends the map: the map waits for the dialogue', async ({ page }) => {
    await arena(page, 'First line ends');
    const d = await page.evaluate(() => {
      const sfm = window.sfm;
      const d = sfm.addDialogue('Last words');
      sfm.addLine(d, 'This is it.', { voiced: false, actions: [{ do: 'end' }] });
      sfm.addLine(d, 'Goodbye, and thanks.', { voiced: false });
      return d;
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await page.evaluate((id) => window.sfm.play.talk(id), d);
    let st = await page.evaluate(() => window.sfm.play.state()!);
    expect(st.finished).toBe(false);
    expect(st.story.dialogue?.line.text).toBe('This is it.');
    await page.evaluate(() => window.sfm.play.dialogueNext());
    await page.evaluate(() => window.sfm.play.dialogueNext());
    st = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
    expect(st.finished).toBe(true);
  });

  test('an over-the-action dialogue holds while the pause menu is open: no lines, no actions, no typing', async ({ page }) => {
    const errors = collectErrors(page);
    await arena(page, 'Paused dialogue');
    const d = await page.evaluate(() => {
      const sfm = window.sfm;
      const d = sfm.addDialogue('Radio chatter', { pause: false });
      sfm.addLine(d, 'One: listen carefully to what I say now.', { voiced: false });
      sfm.addLine(d, 'Two.', { voiced: false });
      sfm.addLine(d, 'Three.', { voiced: false, actions: [{ do: 'give', item: 'key_red' }] });
      return d;
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate((id) => window.sfm.play.talk(id), d);
    await expect(page.getByTestId('dialogue')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('play-menu')).toBeVisible();
    const atPause = await page.evaluate(() => window.sfm.play.said().map((s) => s.text));
    const typedAtPause = await page.getByTestId('dialogue-text').innerText();
    await page.waitForTimeout(6000);
    expect(await page.getByTestId('play-menu').isVisible()).toBe(true);
    expect(await page.evaluate(() => window.sfm.play.said().map((s) => s.text))).toEqual(atPause);
    expect(await page.evaluate(() => window.sfm.play.dialogue()?.line.text)).toContain('One');
    expect(await page.getByTestId('dialogue-text').innerText()).toBe(typedAtPause);
    // Back to the game: it goes on by itself.
    await page.getByTestId('play-resume').click();
    await expect(page.getByTestId('play-menu')).toBeHidden();
    await expect.poll(() => page.evaluate(() => window.sfm.play.said().length), { timeout: 20_000 }).toBe(3);
    expect(errors).toEqual([]);
  });

  test('device speech that never says it has ended: an over-the-action dialogue still goes on', async ({ page }) => {
    await page.addInitScript(() => {
      // A device voice that never finishes (no "end", no "error").
      if (typeof speechSynthesis !== 'undefined') speechSynthesis.speak = () => {};
    });
    await arena(page, 'Silent speech');
    const d = await page.evaluate(() => {
      const sfm = window.sfm;
      const d = sfm.addDialogue('Chatter', { pause: false });
      sfm.addLine(d, 'One.');
      sfm.addLine(d, 'Two.');
      return d;
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate((id) => window.sfm.play.talk(id), d);
    await expect.poll(() => page.evaluate(() => window.sfm.play.said().map((s) => s.text)), { timeout: 20_000 }).toEqual(['One.', 'Two.']);
    await expect.poll(() => page.evaluate(() => window.sfm.play.dialogue()), { timeout: 20_000 }).toBeNull();
  });
});

test.describe('the end of the map', () => {
  test('a cutscene started at the exit plays to its end, then "Map complete" shows', async ({ page }) => {
    await arena(page, 'Finish cutscene');
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.placeThing(20, 8, 'exit');
      const cut = sfm.story.addCutscene('Escape', [{ do: 'text', text: 'You made it out.', seconds: 2 }], false);
      sfm.story.addEvent('At the exit', { kind: 'finish' }, [{ do: 'cutscene', id: cut }]);
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    const at = await page.evaluate(() => {
      window.sfm.play.holdTime(true);
      window.sfm.play.teleport(20.5, 8.5);
      return window.sfm.play.simulate({}, 0.2);
    });
    expect(at.finished).toBe(false);
    expect(at.story.cutscene).toBe('Escape');
    await page.evaluate(() => window.sfm.play.holdTime(false));
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.finished), { timeout: 10_000 }).toBe(true);
    const st = await page.evaluate(() => window.sfm.play.state()!);
    expect(st.story.cutscene).toBeNull();
    await expect(page.getByTestId('play-done')).toBeVisible();
    await expect(page.getByTestId('cutscene')).toBeHidden();
  });

  test('dying while the goodbye is said over the action: "You died", not "Map complete"', async ({ page }) => {
    await arena(page, 'Finish while dead');
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.placeThing(20, 8, 'exit');
      const d = sfm.addDialogue('Goodbye', { pause: false });
      sfm.addLine(d, 'You made it. Hold on.', { voiced: false });
      sfm.addLine(d, 'Pick-up in ten.', { voiced: false });
      sfm.triggerDialogue(d, 'finish');
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => {
      window.sfm.play.holdTime(true);
      window.sfm.play.teleport(20.5, 8.5);
    });
    const at = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
    expect(at.finished).toBe(false);
    expect(at.story.dialogue?.name).toBe('Goodbye');
    const dead = await page.evaluate(() => window.sfm.play.damage(500));
    expect(dead.dead).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(false));
    await expect.poll(() => page.evaluate(() => window.sfm.play.dialogue()), { timeout: 20_000 }).toBeNull();
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => window.sfm.play.state()!);
    expect(st.dead).toBe(true);
    expect(st.finished).toBe(false);
    await expect(page.getByTestId('play-done')).toBeHidden();
  });
});

test.describe('events and cutscenes', () => {
  test('two "every time" flag events that turn each other on: no crash, and the map checker warns', async ({ page }) => {
    const errors = collectErrors(page);
    await arena(page, 'Flag loop');
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.story.addEvent(
        'Ping',
        { kind: 'flag', flag: 'ping' },
        [
          { do: 'flag', flag: 'pong', on: false },
          { do: 'flag', flag: 'pong', on: true },
        ],
        false,
      );
      sfm.story.addEvent(
        'Pong',
        { kind: 'flag', flag: 'pong' },
        [
          { do: 'flag', flag: 'ping', on: false },
          { do: 'flag', flag: 'ping', on: true },
        ],
        false,
      );
      sfm.story.addEvent('Go', { kind: 'time', seconds: 1 }, [{ do: 'flag', flag: 'ping', on: true }]);
    });
    const problems = await page.evaluate(() => window.sfm.problems().map((p) => p.id.split(':')[0]));
    expect(problems).toContain('event-flag-loop');
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    const err = await page.evaluate(() => {
      try {
        window.sfm.play.simulate({}, 1.5);
        return null;
      } catch (e) {
        return String(e);
      }
    });
    expect(err).toBeNull();
    expect(errors).toEqual([]);
  });

  test('skipping a cutscene with a walk: the enemy ends up where the walk leads, and a later cutscene does not move it', async ({ page }) => {
    await arena(page, 'Skip walk');
    const ids = await page.evaluate(() => {
      const sfm = window.sfm;
      const zombie = sfm.placeThing(18, 6, 'enemy_zombie')!;
      const walk = sfm.story.addCutscene('It comes', [
        { do: 'walk', thing: zombie, x: 18.5, y: 11.5 },
        { do: 'wait', seconds: 6 },
      ]);
      const later = sfm.story.addCutscene('Later', [{ do: 'wait', seconds: 3 }]);
      return { zombie, walk, later };
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await page.evaluate((id) => {
      window.sfm.play.playCutscene(id);
      window.sfm.play.simulate({}, 0.1);
      window.sfm.play.skipCutscene();
    }, ids.walk);
    const z1 = await page.evaluate((id) => window.sfm.play.state()!.enemies.find((e) => e.id === id)!, ids.zombie);
    expect(Math.hypot(z1.x - 18.5, z1.y - 11.5)).toBeLessThan(0.2);
    // While a later cutscene with no walk plays, the enemy stays where it is.
    const during = await page.evaluate((id) => {
      window.sfm.play.playCutscene(id);
      return window.sfm.play.simulate({}, 2.5).story.cutscene;
    }, ids.later);
    expect(during).toBe('Later');
    const z2 = await page.evaluate((id) => window.sfm.play.state()!.enemies.find((e) => e.id === id)!, ids.zombie);
    expect(Math.hypot(z2.x - z1.x, z2.y - z1.y)).toBeLessThan(0.05);
  });

  test('skipping a walk behind a wall: walls still stop the enemy', async ({ page }) => {
    await arena(page, 'Skip walk wall');
    const ids = await page.evaluate(() => {
      const sfm = window.sfm;
      const wall: { x: number; y: number }[] = [];
      for (let y = 5; y <= 13; y++) wall.push({ x: 14, y });
      sfm.paint(wall, 'wall');
      const zombie = sfm.placeThing(18, 8, 'enemy_zombie')!;
      const walk = sfm.story.addCutscene('Into the wall', [
        { do: 'walk', thing: zombie, x: 10.5, y: 8.5 },
        { do: 'wait', seconds: 6 },
      ]);
      return { zombie, walk };
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await page.evaluate((id) => {
      window.sfm.play.playCutscene(id);
      window.sfm.play.skipCutscene();
    }, ids.walk);
    const z = await page.evaluate((id) => window.sfm.play.state()!.enemies.find((e) => e.id === id)!, ids.zombie);
    expect(z.x).toBeGreaterThan(15);
  });

  test('a watched cutscene that ends before its walk does: the enemy ends where the walk leads, as when skipped', async ({ page }) => {
    await arena(page, 'Watched walk');
    const ids = await page.evaluate(() => {
      const sfm = window.sfm;
      const zombie = sfm.placeThing(20, 5, 'enemy_zombie')!;
      const walk = sfm.story.addCutscene('It comes', [
        { do: 'walk', thing: zombie, x: 20.5, y: 11.5 },
        { do: 'wait', seconds: 1 },
      ]);
      return { zombie, walk };
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    const half = await page.evaluate(({ walk, zombie }) => {
      window.sfm.play.playCutscene(walk);
      const st = window.sfm.play.simulate({}, 0.5);
      return { cutscene: st.story.cutscene, z: st.enemies.find((e) => e.id === zombie)! };
    }, ids);
    expect(half.cutscene).toBe('It comes');
    // Half way through the cutscene the walk is far from done.
    expect(Math.hypot(half.z.x - 20.5, half.z.y - 11.5)).toBeGreaterThan(2);
    const end = await page.evaluate((zombie) => {
      for (let i = 0; i < 40; i++) {
        const st = window.sfm.play.simulate({}, 1 / 30);
        if (!st.story.cutscene) return st.enemies.find((e) => e.id === zombie)!;
      }
      return null;
    }, ids.zombie);
    expect(end).not.toBeNull();
    expect(Math.hypot(end!.x - 20.5, end!.y - 11.5)).toBeLessThan(0.3);
  });

  test("a cutscene's caption and an over-the-action dialogue do not cover each other", async ({ page }) => {
    await captionAndDialogue(page);
  });

  for (const pause of [0.5, 6])
    test(`a walk in three legs round a wall, ${pause} s between legs: skipped, the enemy ends where the watched walk ends`, async ({ page }) => {
      await arena(page, 'Walk round a wall');
      const ids = await page.evaluate((pause) => {
        const sfm = window.sfm;
        // A wall down from the top, open at the bottom (y 11 and 12).
        const wall: { x: number; y: number }[] = [];
        for (let y = 5; y <= 10; y++) wall.push({ x: 14, y });
        sfm.paint(wall, 'wall');
        const zombie = sfm.placeThing(18, 6, 'enemy_zombie')!;
        const walk = sfm.story.addCutscene('Round the wall', [
          { do: 'walk', thing: zombie, x: 18.5, y: 11.5 },
          { do: 'wait', seconds: pause },
          { do: 'walk', thing: zombie, x: 10.5, y: 11.5 },
          { do: 'wait', seconds: pause },
          { do: 'walk', thing: zombie, x: 10.5, y: 6.5 },
          { do: 'wait', seconds: pause },
        ]);
        return { zombie, walk };
      }, pause);
      const endOf = async (skip: boolean) => {
        expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
        const z = await page.evaluate(
          ({ walk, zombie, skip }) => {
            const p = window.sfm.play;
            p.holdTime(true);
            p.playCutscene(walk);
            p.simulate({}, 0.1);
            if (skip) p.skipCutscene();
            for (let i = 0; i < 30 * 30 && p.state()!.story.cutscene; i++) p.simulate({}, 1 / 30);
            return p.state()!.enemies.find((e) => e.id === zombie)!;
          },
          { ...ids, skip },
        );
        await page.evaluate(() => window.sfm.play.stop());
        await expect(page.getByTestId('editor')).toBeVisible();
        return z;
      };
      const watched = await endOf(false);
      const skipped = await endOf(true);
      // Watched or skipped, it goes round the wall leg by leg and ends at the last point.
      expect(Math.hypot(watched.x - 10.5, watched.y - 6.5)).toBeLessThan(0.3);
      expect(skipped.x).toBeLessThan(14); // past the wall, not stuck behind it
      expect(Math.hypot(skipped.x - watched.x, skipped.y - watched.y)).toBeLessThan(0.3);
    });
});

/** A cutscene caption and an over-the-action dialogue at once: both on screen, and neither covers the other. */
async function captionAndDialogue(page: Page): Promise<void> {
  await arena(page, 'Caption and dialogue');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const cut = sfm.story.addCutscene('Later', [{ do: 'text', text: 'Three days later, at the old mill by the river, after the storm.', seconds: 30 }]);
    const d = sfm.addDialogue('Radio', { pause: false });
    sfm.addLine(d, 'Control here. Do you read me? Answer when you can, we are waiting for your report.', { voiced: false });
    return { cut, d };
  });
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(({ cut, d }) => {
    window.sfm.play.holdTime(true);
    window.sfm.play.playCutscene(cut);
    window.sfm.play.talk(d);
    window.sfm.play.simulate({}, 0.1);
  }, ids);
  await expect(page.getByTestId('cutscene-caption')).toBeVisible();
  await expect(page.getByTestId('dialogue')).toBeVisible();
  // Measured together, once the line is typed out (the box grows as it types).
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 20_000 });
  await page.waitForTimeout(600); // the boxes slide in
  const { cap, box } = await page.evaluate(() => {
    const rect = (id: string) => {
      const r = document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    };
    return { cap: rect('cutscene-caption'), box: rect('dialogue') };
  });
  const apart = cap.y + cap.height <= box.y || box.y + box.height <= cap.y || cap.x + cap.width <= box.x || box.x + box.width <= cap.x;
  expect(apart).toBe(true);
  // Both on screen.
  const view = page.viewportSize()!;
  expect(cap.y).toBeGreaterThanOrEqual(0);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
}

test.describe('on a phone on its side, touch on', () => {
  test.use({ viewport: { width: 640, height: 360 }, hasTouch: true, isMobile: true });

  const prefs = (page: Page, size: 'medium' | 'large') =>
    page.addInitScript((size) => {
      localStorage.setItem('sfm.play.touch', 'on');
      localStorage.setItem('sfm.play.text', JSON.stringify({ subtitles: true, size, speed: 'fast' }));
    }, size);

  test("Large text: a cutscene's caption and an over-the-action dialogue do not cover each other", async ({ page }) => {
    await prefs(page, 'large');
    await captionAndDialogue(page);
    // Touch play is on and the text is Large.
    await expect(page.locator('.touch .dlg')).toHaveCount(1);
    await expect(page.getByTestId('dialogue')).toHaveClass(/size-large/);
  });

  for (const size of ['medium', 'large'] as const)
    test(`${size} text: a long question with 3 choices during a cutscene caption stays on screen, answered by touch or keys`, async ({ page }) => {
      await prefs(page, size);
      await arena(page, 'Phone question');
      const ids = await page.evaluate(() => {
        const sfm = window.sfm;
        const cut = sfm.story.addCutscene('Later', [{ do: 'text', text: 'Three days later, at the old mill by the river, after the storm.', seconds: 60 }]);
        const d = sfm.addDialogue('Radio', { pause: false });
        const q = sfm.addLine(
          d,
          'Control here. The bridge is out, the road is flooded and the mill is the only way across. Which way do you want to go from here, and how fast?',
          { voiced: false },
        );
        sfm.addChoice(d, q, 'Over the bridge, carefully', { set: { bridge: true } });
        sfm.addChoice(d, q, 'Through the old mill', { set: { mill: true } });
        sfm.addChoice(d, q, 'Wait here for help', { set: { wait: true } });
        return { cut, d };
      });
      const onScreen = async () => {
        const view = page.viewportSize()!;
        const box = (await page.getByTestId('dialogue').boundingBox())!;
        const text = (await page.getByTestId('dialogue-text').boundingBox())!;
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(view.height);
        expect(text.y).toBeGreaterThanOrEqual(0);
        for (const i of [0, 1, 2]) await expect(page.getByTestId(`dialogue-choice-${i}`)).toBeAttached();
        return box;
      };
      for (const how of ['touch', 'keys'] as const) {
        expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
        await page.evaluate(({ cut, d }) => {
          window.sfm.play.holdTime(true);
          window.sfm.play.playCutscene(cut);
          window.sfm.play.talk(d);
          window.sfm.play.simulate({}, 0.1);
        }, ids);
        await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 20_000 });
        await expect(page.getByTestId('dialogue-choice-2')).toBeAttached();
        await page.waitForTimeout(400);
        const box = await onScreen();
        const cap = (await page.getByTestId('cutscene-caption').boundingBox())!;
        expect(cap.y).toBeGreaterThanOrEqual(0);
        expect(cap.y + cap.height).toBeLessThanOrEqual(box.y);
        if (how === 'touch') {
          await page.getByTestId('dialogue-choice-2').tap();
        } else {
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('ArrowDown');
          // The picked choice is in sight in the box.
          const on = (await page.locator('.dlg-choice.on').boundingBox())!;
          const list = (await page.getByTestId('dialogue-choices').boundingBox())!;
          expect(await page.locator('.dlg-choice.on').getAttribute('data-testid')).toBe('dialogue-choice-2');
          expect(on.y).toBeGreaterThanOrEqual(list.y - 1);
          expect(on.y + on.height).toBeLessThanOrEqual(list.y + list.height + 1);
          await page.keyboard.press('Enter');
        }
        await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.story.flags)).toEqual(['wait']);
        await page.evaluate(() => window.sfm.play.stop());
        await expect(page.getByTestId('editor')).toBeVisible();
      }
      // The same question with no cutscene: its first line is on screen too.
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await page.evaluate((d) => window.sfm.play.talk(d), ids.d);
      await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes', { timeout: 20_000 });
      await page.waitForTimeout(400);
      await onScreen();
    });
});

test.describe('questions are never skipped', () => {
  test("skipping a cutscene's dialogue: its question is still asked, and the answer opens the exit", async ({ page }) => {
    await arena(page, 'Skipped question');
    const ids = await page.evaluate(() => {
      const sfm = window.sfm;
      const d = sfm.addDialogue('Guard');
      sfm.addLine(d, 'Hello.', { voiced: false });
      const ask = sfm.addLine(d, 'Open the exit?', { voiced: false });
      sfm.addChoice(d, ask, 'Open it', { set: { exit_open: true } });
      sfm.addChoice(d, ask, 'Not yet');
      const cut = sfm.story.addCutscene('Meeting', [{ do: 'dialogue', id: d }]);
      sfm.story.addEvent('Exit opens', { kind: 'flag', flag: 'exit_open' }, [{ do: 'end' }]);
      return { d, cut };
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate((cut) => {
      window.sfm.play.holdTime(true);
      window.sfm.play.playCutscene(cut);
      window.sfm.play.simulate({}, 0.1);
      window.sfm.play.skipCutscene();
    }, ids.cut);
    const st = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
    expect(st.story.cutscene).toBeNull();
    expect(st.story.dialogue?.line.text).toBe('Open the exit?');
    expect(st.story.dialogue?.choices).toEqual(['Open it', 'Not yet']);
    await expect(page.getByTestId('dialogue-choice-0')).toBeVisible();
    await expect(page.getByTestId('dialogue-skip')).toBeHidden();
    expect(await page.evaluate(() => window.sfm.play.choose(0))).toBe(true);
    const after = await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
    expect(after.story.flags).toContain('exit_open');
    expect(after.finished).toBe(true);
  });

  test('Esc on a dialogue: the lines skipped still do their actions, and a question stops the skip', async ({ page }) => {
    await arena(page, 'Esc skip');
    const d = await page.evaluate(() => {
      const sfm = window.sfm;
      const d = sfm.addDialogue('Keeper');
      sfm.addLine(d, 'One.', { voiced: false });
      sfm.addLine(d, 'Two.', { voiced: false, set: { heard_two: true } });
      const ask = sfm.addLine(d, 'Ready?', { voiced: false });
      const take = sfm.addLine(d, 'Then take this.', { voiced: false });
      sfm.addLine(d, 'Good luck.', { voiced: false, actions: [{ do: 'give', item: 'key_red' }], set: { got_key: true } });
      sfm.addChoice(d, ask, 'Yes', { set: { ready: true }, goto: take });
      return d;
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate((id) => {
      window.sfm.play.holdTime(true);
      window.sfm.play.talk(id);
    }, d);
    await expect(page.getByTestId('dialogue-text')).toHaveText('One.');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dialogue-choice-0')).toBeVisible();
    let st = await page.evaluate(() => window.sfm.play.state()!);
    expect(st.story.dialogue?.line.text).toBe('Ready?');
    expect(st.story.flags).toContain('heard_two');
    await expect(page.getByTestId('dialogue-skip')).toBeHidden();
    await page.getByTestId('dialogue-choice-0').click();
    await expect(page.getByTestId('dialogue-text')).toHaveText('Then take this.');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('dialogue')).toBeHidden();
    // The key is given at the player's feet: picked up on the next step.
    st = await page.evaluate(() => window.sfm.play.simulate({}, 0.1));
    expect(st.story.flags).toEqual(expect.arrayContaining(['heard_two', 'ready', 'got_key']));
    expect(st.keys).toContain('red');
  });

  test('skipped at a question: the dialogue after it waits for the answer, and goes with it (both answers)', async ({ page }) => {
    await arena(page, 'Ask then reward');
    const cut = await page.evaluate(() => {
      const sfm = window.sfm;
      const ask = sfm.addDialogue('Ask');
      const q = sfm.addLine(ask, 'Will you help us?', { voiced: false });
      sfm.addChoice(ask, q, 'Yes', { set: { helps: true } });
      sfm.addChoice(ask, q, 'No');
      const reward = sfm.addDialogue('Reward');
      sfm.addLine(reward, 'Take this.', {
        voiced: false,
        when: { if: 'flag', flag: 'helps' },
        actions: [{ do: 'give', item: 'key_red' }],
        set: { got_key: true },
      });
      sfm.addLine(reward, 'Then go.', { voiced: false, when: { if: 'no_flag', flag: 'helps' }, set: { sent_away: true } });
      return sfm.story.addCutscene('Meeting', [
        { do: 'dialogue', id: ask },
        { do: 'dialogue', id: reward },
      ]);
    });
    for (const [answer, flags, keys] of [
      [0, ['got_key', 'helps'], ['red']],
      [1, ['sent_away'], []],
    ] as const) {
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      const at = await page.evaluate((cut) => {
        const p = window.sfm.play;
        p.holdTime(true);
        p.playCutscene(cut);
        p.simulate({}, 0.1);
        p.skipCutscene();
        return p.simulate({}, 0.2);
      }, cut);
      expect(at.story.cutscene).toBeNull();
      expect(at.story.dialogue?.line.text).toBe('Will you help us?');
      expect(at.story.flags).toEqual([]);
      await expect(page.getByTestId('dialogue-choice-0')).toBeVisible();
      await page.getByTestId(`dialogue-choice-${answer}`).click();
      await expect(page.getByTestId('dialogue')).toBeHidden();
      const st = await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
      expect(st.story.dialogue).toBeNull();
      expect([...st.story.flags].sort()).toEqual([...flags]);
      expect(st.keys).toEqual([...keys]);
      // The skipped dialogue's lines were not shown.
      expect(await page.evaluate(() => window.sfm.play.said().map((l) => l.text))).toEqual(['Will you help us?']);
      await page.evaluate(() => window.sfm.play.stop());
      await expect(page.getByTestId('editor')).toBeVisible();
    }
  });

  test('skipped: a question in a dialogue another one starts (a chain of 1 or 2) still holds back what comes after it', async ({ page }) => {
    await arena(page, 'Chained question');
    const cuts = await page.evaluate(() => {
      const sfm = window.sfm;
      const question = sfm.addDialogue('Question');
      const q = sfm.addLine(question, 'Yes or no?', { voiced: false });
      sfm.addChoice(question, q, 'Yes', { set: { said_yes: true } });
      sfm.addChoice(question, q, 'No');
      const middle = sfm.addDialogue('Middle');
      sfm.addLine(middle, 'Hold on.', { voiced: false, actions: [{ do: 'dialogue', id: question }] });
      const make = (name: string, next: string) => {
        const intro = sfm.addDialogue(name);
        sfm.addLine(intro, 'Hello.', { voiced: false, actions: [{ do: 'dialogue', id: next }] });
        sfm.addLine(intro, 'Listen.', { voiced: false });
        return sfm.story.addCutscene(name, [
          { do: 'dialogue', id: intro },
          { do: 'flag', flag: 'after_answer', on: true },
          { do: 'wait', seconds: 1 },
        ]);
      };
      return [make('Chain of 1', question), make('Chain of 2', middle)];
    });
    for (const cut of cuts) {
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      const at = await page.evaluate((cut) => {
        const p = window.sfm.play;
        p.holdTime(true);
        p.playCutscene(cut);
        p.simulate({}, 0.1);
        p.skipCutscene();
        return p.simulate({}, 0.5);
      }, cut);
      expect(at.story.cutscene).toBeNull();
      expect(at.story.dialogue?.line.text).toBe('Yes or no?');
      expect(at.story.flags).not.toContain('after_answer');
      await page.getByTestId('dialogue-choice-0').click();
      const st = await page.evaluate(() => window.sfm.play.simulate({}, 0.2));
      expect([...st.story.flags].sort()).toEqual(['after_answer', 'said_yes']);
      expect(await page.evaluate(() => window.sfm.play.said().map((l) => l.text))).toEqual(['Hello.', 'Yes or no?']);
      await page.evaluate(() => window.sfm.play.stop());
      await expect(page.getByTestId('editor')).toBeVisible();
    }
  });
});

test.describe('music', () => {
  test('after dying and loading a quick save, the made tune is calm and at full volume again', async ({ page }) => {
    await watchAudio(page);
    await arena(page, 'Quick load music');
    await page.evaluate(() => window.sfm.setMapMusic(window.sfm.makeMusic({ mood: 'tense', genre: 'horror', seed: 7 })));
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.audio.layersReady), { timeout: 30_000 }).toBe(true);
    expect(await page.evaluate(() => window.sfm.play.quickSave())).toBe(true);
    const before = await page.evaluate(() => window.sfm.play.simulate({}, 120).audio);
    expect(before.musicLayer).toBe(0);
    const dead = await page.evaluate(() => window.sfm.play.damage(500));
    expect(dead.dead).toBe(true);
    expect(dead.audio.stings).toContain('death');
    await page.evaluate(() => window.sfm.play.quickLoad());
    const after = await page.evaluate(() => window.sfm.play.simulate({}, 10));
    const targets = await page.evaluate(() => {
      window.__musicTargets.length = 0;
      window.sfm.play.setRain(false);
      return window.__musicTargets.slice();
    });
    expect(after.audio.musicLayer).toBe(0);
    expect(Math.max(...targets)).toBeCloseTo(0.42, 2);
  });

  test('a "change the music" event at the start wins over the map music, and only one music plays', async ({ page }) => {
    await watchAudio(page);
    await arena(page, 'Music race');
    await importSounds(page, [
      { name: 'Big bang.wav', buffer: wav(40, 220, 44100) },
      { name: 'Boss loop.wav', buffer: wav(3, 330, 44100) },
    ]);
    const ids = await page.evaluate(() => {
      const s = window.sfm.getProject()!.assets.filter((a) => a.kind === 'sound');
      return { bang: s.find((a) => a.name === 'Big bang')!.id, loop: s.find((a) => a.name === 'Boss loop')!.id };
    });
    await page.keyboard.press('Escape');
    await page.getByTestId('open-game-settings').click();
    await page.getByTestId('game-settings-tabs').getByText('Sounds').click();
    await page.getByTestId('gs-sound-pistol').selectOption(ids.bang);
    await page.getByTestId('game-settings-done').click();
    await page.evaluate((loop) => {
      const sfm = window.sfm;
      sfm.setMapMusic(sfm.makeMusic({ mood: 'calm', genre: 'horror', seed: 3 }));
      sfm.story.addEvent('Boss music', { kind: 'start' }, [{ do: 'music', asset: loop }]);
    }, ids.loop);
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.waitForTimeout(8000);
    const st = await page.evaluate(() => window.sfm.play.state()!);
    const loops = await page.evaluate(() => window.__loops.filter((l) => l.dur !== 2 && !l.stopped));
    expect(st.story.fired.length).toBe(1);
    expect(st.audio.musicLayer).toBe(-1);
    expect(st.audio.music).toBe('playing');
    expect(loops.length).toBe(1);
    expect(loops[0].dur).toBe(3);
  });

  test('a restart after "change the music" brings back the map\'s own music', async ({ page }) => {
    await arena(page, 'Restart music');
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.setMapMusic(sfm.makeMusic({ mood: 'calm', genre: 'horror', seed: 11 }));
      const floor = sfm.floors()[0].id;
      sfm.story.addEvent('Silence', { kind: 'enter', area: { floor, x: 15, y: 5, w: 2, h: 8 } }, [
        { do: 'music', asset: null },
        { do: 'light', level: 0 },
      ]);
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.audio.music), { timeout: 30_000 }).toBe('playing');
    const inArea = await page.evaluate(() => {
      window.sfm.play.teleport(15.5, 8.5);
      return window.sfm.play.simulate({}, 0.2);
    });
    expect(inArea.audio.music).toBe('none');
    await page.evaluate(() => window.sfm.play.restart());
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.audio.music), { timeout: 30_000 }).toBe('playing');
  });

  test('the made tune dips under the victory sting, then comes back to full volume on the "Map complete" screen', async ({ page }) => {
    await watchAudio(page);
    await arena(page, 'Victory music');
    await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.setMapMusic(sfm.makeMusic({ mood: 'calm', genre: 'horror', seed: 5 }));
      sfm.placeThing(20, 8, 'exit');
    });
    expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
    await page.evaluate(() => window.sfm.play.holdTime(true));
    await expect.poll(() => page.evaluate(() => window.sfm.play.state()!.audio.layersReady), { timeout: 30_000 }).toBe(true);
    const st = await page.evaluate(() => {
      window.__musicTargets.length = 0;
      window.sfm.play.teleport(20.5, 8.5);
      return window.sfm.play.simulate({}, 0.2);
    });
    expect(st.finished).toBe(true);
    expect(st.audio.stings).toContain('victory');
    const dipped = await page.evaluate(() => window.__musicTargets.slice());
    expect(dipped.some((v) => Math.abs(v - 0.42 * 0.3) < 0.005)).toBe(true);
    expect(dipped.some((v) => Math.abs(v - 0.42) < 0.005)).toBe(false);
    await expect(page.getByTestId('play-done')).toBeVisible();
    await expect.poll(() => page.evaluate(() => Math.round(Math.max(0, ...window.__musicTargets.slice(-3)) * 100) / 100), { timeout: 20_000 }).toBe(0.42);
  });
});

test.describe('title music and sound URLs', () => {
  test("a campaign with no title music of its own plays the game's title music", async ({ page }) => {
    await page.addInitScript(() => {
      window.__played = [];
      const play = HTMLMediaElement.prototype.play;
      HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
        window.__played.push(this.src);
        return play.call(this);
      };
    });
    await arena(page, 'Campaign title music');
    const camp = await page.evaluate(() => {
      const sfm = window.sfm;
      sfm.setTitleMusic(sfm.makeMusic({ genre: 'menu', mood: 'mysterious', seed: 5 }));
      const ep = sfm.story.addEpisode(
        'Episode 1',
        sfm.getProject()!.levels.map((l) => l.id),
      );
      return sfm.story.addCampaign('The campaign', [ep]);
    });
    const played = () => page.evaluate(() => window.__played.length);
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await expect.poll(played, { timeout: 30_000 }).toBe(1);
    await page.evaluate(() => window.sfm.play.stop());
    await expect(page.getByTestId('editor')).toBeVisible();
    expect(await page.evaluate((id) => window.sfm.play.startGame(`campaign:${id}`), camp)).toBe(true);
    await expect(page.getByTestId('title-name')).toHaveText('The campaign');
    await expect.poll(played, { timeout: 30_000 }).toBe(2);
  });

  test('title tunes tried one after another: their WAVs are let go', async ({ page }) => {
    await watchBlobs(page);
    await arena(page, 'Title blobs');
    for (let i = 1; i <= 3; i++) {
      await page.evaluate((seed) => window.sfm.setTitleMusic(window.sfm.makeMusic({ genre: 'menu', mood: 'calm', seed })), i);
      expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
      await expect.poll(() => page.evaluate(() => window.__blobs.made.length), { timeout: 30_000 }).toBe(i);
      await page.evaluate(() => window.sfm.play.stop());
      await expect(page.getByTestId('editor')).toBeVisible();
    }
    expect(await liveBlobs(page)).toBeLessThanOrEqual(1);
  });

  test('a recorded line and a title music file: each playtest frees the sound URLs it made', async ({ page }) => {
    await watchBlobs(page);
    await arena(page, 'Line blobs');
    await importSounds(page, [
      { name: 'Hello.wav', buffer: wav(1, 300) },
      { name: 'Theme.wav', buffer: wav(2, 440) },
    ]);
    const d = await page.evaluate(() => {
      const sfm = window.sfm;
      const sounds = sfm.getProject()!.assets.filter((a) => a.kind === 'sound');
      sfm.setTitleMusic(sounds.find((a) => a.name === 'Theme')!.id);
      const d = sfm.addDialogue('Hello');
      sfm.addLine(d, 'Hello there.', { audio: sounds.find((a) => a.name === 'Hello')!.id });
      return d;
    });
    for (let i = 1; i <= 3; i++) {
      expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
      await page.evaluate((id) => window.sfm.play.talk(id), d);
      await expect(page.getByTestId('dialogue')).toBeVisible();
      await expect.poll(() => liveBlobs(page)).toBe(1);
      await page.evaluate(() => window.sfm.play.stop());
      await expect(page.getByTestId('editor')).toBeVisible();
      expect(await liveBlobs(page)).toBe(0);
    }
    const live: number[] = [];
    for (let i = 0; i < 4; i++) {
      expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
      await expect(page.getByTestId('title-screen')).toBeVisible();
      await page.waitForTimeout(300);
      await page.evaluate(() => window.sfm.play.stop());
      await expect(page.getByTestId('editor')).toBeVisible();
      live.push(await liveBlobs(page));
    }
    expect(live).toEqual([0, 0, 0, 0]);
  });
});

test.describe('online co-op', () => {
  async function openMultiplayer(page: Page, name: string, mode: MpMode = 'coop'): Promise<void> {
    // Spec 1 §6.1: the title screen offers a mode only when a map is for it.
    await markMapsFor(page, mode);
    expect(await page.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
    await page.getByTestId(titleButton(mode)).click();
    await expect(page.getByTestId('mp-screen')).toBeVisible();
    await page.getByTestId('mp-name').fill(name);
  }

  async function guestPage(browser: Browser) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    return { ctx, page: await ctx.newPage() };
  }

  test("the host's pause menu does not hold an over-the-action dialogue: the game goes on", async ({ page, browser }) => {
    test.setTimeout(180_000);
    await page.goto('/');
    await expect(page.getByTestId('home')).toBeVisible();
    const d = await page.evaluate(async () => {
      const sfm = window.sfm;
      await sfm.newProject('Coop radio', 'empty');
      sfm.createRoom(4, 4, 22, 14, { roomHeight: 32 });
      sfm.placePlayerStart(6, 10, 0);
      sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
      sfm.placeThing(23, 15, 'exit');
      const d = sfm.addDialogue('Radio', { pause: false });
      sfm.addLine(d, 'One.', { voiced: false });
      sfm.addLine(d, 'Two.', { voiced: false });
      sfm.addLine(d, 'Three.', { voiced: false });
      return d;
    });
    await expect(page.getByTestId('editor')).toBeVisible();
    await openMultiplayer(page, 'Hosty');
    await page.getByTestId('mp-host-menu').click();
    await page.getByTestId('mp-mode-coop').click();
    await page.getByTestId('mp-mission').click();
    await page.getByTestId('mp-invite').click();
    const invite = await page.getByTestId('mp-invite-code').inputValue();

    const { ctx, page: guest } = await guestPage(browser);
    await guest.goto('/');
    await expect(guest.getByTestId('home')).toBeVisible();
    await guest.evaluate(async () => {
      await window.sfm.newProject('Guest copy', 'starter-room');
      window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
    });
    await openMultiplayer(guest, 'Guesty');
    await guest.getByTestId('mp-join-menu').click();
    await guest.getByTestId('mp-invite-input').fill(invite);
    await guest.getByTestId('mp-make-reply').click();
    const reply = await guest.getByTestId('mp-reply-code').inputValue({ timeout: 20_000 });
    await page.getByTestId('mp-reply-input').fill(reply);
    await page.getByTestId('mp-connect').click();
    await expect(page.getByTestId('mp-start-online')).toBeEnabled({ timeout: 30_000 });
    await page.getByTestId('mp-start-online').click();
    await expect(guest.getByTestId('play-view')).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await guest.evaluate(() => window.sfm.play.match()))?.online).toBe('guest');

    expect(await page.evaluate((id) => window.sfm.play.talk(id), d)).toBe(true);
    await expect(page.getByTestId('dialogue-text')).toHaveText('One.');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('play-menu')).toBeVisible();
    // With the menu open on the host, the lines still go on by themselves, for both players.
    await expect.poll(() => page.evaluate(() => window.sfm.play.said().map((s) => s.text)), { timeout: 30_000 }).toEqual(['One.', 'Two.', 'Three.']);
    expect(await page.getByTestId('play-menu').isVisible()).toBe(true);
    await expect.poll(() => page.evaluate(() => window.sfm.play.dialogue()), { timeout: 20_000 }).toBeNull();
    await ctx.close();
  });
});
