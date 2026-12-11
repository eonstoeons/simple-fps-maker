/**
 * Dialogue and narration: a scene written by script (an intercom voice, two
 * lines, a choice and a branch) started by an event, with its text, voice,
 * subtitles and flags; a person to talk to; and the editor.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/dialogue-shots';
const state = (page: Page) => page.evaluate(() => window.sfm.play.state()!);

declare global {
  interface Window {
    // One shape for every spec that logs speech (dialogue: rate; voice-types: the voice): global declarations must match (AUD-8).
    __spoken: { text: string; pitch: number; rate?: number; voice?: string }[];
    __holdSpeech: boolean;
    __endSpeech: () => void;
  }
}

/**
 * The device voice, made predictable: every line is recorded; it ends after
 * a moment, or (with __holdSpeech) when the test says so.
 */
async function fakeSpeech(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__spoken = [];
    window.__holdSpeech = false;
    let held: SpeechSynthesisUtterance | null = null;
    window.__endSpeech = () => {
      const u = held;
      held = null;
      u?.onend?.(new Event('end') as SpeechSynthesisEvent);
    };
    if (typeof speechSynthesis === 'undefined') return;
    speechSynthesis.speak = (u: SpeechSynthesisUtterance) => {
      window.__spoken.push({ text: u.text, pitch: u.pitch, rate: u.rate });
      if (window.__holdSpeech) held = u;
      else setTimeout(() => u.onend?.(new Event('end') as SpeechSynthesisEvent), 150);
    };
    speechSynthesis.cancel = () => {};
  });
}

/** An empty project with one long room: inside is x 5…22, y 5…12. The start is at (6, 8) facing east. */
async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

/** The intercom scene, as an AI or a script would write it. */
function writeScene(page: Page) {
  return page.evaluate(() => {
    const sfm = window.sfm;
    const control = sfm.addSpeaker('Control', { style: 'radio', radio: true, pitch: 0.8, rate: 1.1, color: '#7dff9a' });
    const d = sfm.addDialogue('Intercom');
    sfm.addLine(d, 'This is Control. Can you hear me?', { speaker: control });
    const ask = sfm.addLine(d, 'The east door is sealed. Want me to open it?', { speaker: 'Control' });
    const yes = sfm.addLine(d, 'Opening it now. Stay sharp.', { speaker: control, set: { door_open: true }, next: 'end' });
    const no = sfm.addLine(d, 'Suit yourself. I will be here.', { speaker: control, set: { stayed: true } });
    sfm.addChoice(d, ask, 'Open it', { goto: yes });
    sfm.addChoice(d, ask, 'Leave it shut', { goto: no });
    const floor = sfm.floors()[0].id;
    const event = sfm.triggerDialogue(d, { enter: { x: 12, y: 5, w: 2, h: 8 } });
    // A flag turned on by the dialogue starts another event.
    sfm.story.addEvent('Door hums', { kind: 'flag', flag: 'door_open' }, [{ do: 'message', text: 'Somewhere a door hums open.' }]);
    return { d, ask, yes, no, event, floor, control };
  });
}

test('a scripted intercom scene: text, voice, subtitles and a branch', async ({ page }) => {
  const errors = collectErrors(page);
  await fakeSpeech(page);
  await arena(page, 'Intercom Test');
  const ids = await writeScene(page);
  const dialogues = await page.evaluate(() => window.sfm.dialogues());
  expect(dialogues[0].lines.map((l) => l.choices.length)).toEqual([0, 2, 0, 0]);
  expect(await page.evaluate(() => window.sfm.problems().filter((p) => p.severity === 'error').length)).toBe(0);
  // Mistakes get plain answers.
  expect(
    await page.evaluate(() =>
      (() => {
        try {
          window.sfm.addLine('nope', 'x');
          return '';
        } catch (e) {
          return String(e);
        }
      })(),
    ),
  ).toContain('no dialogue');

  // The Story tab lists the dialogue, its speaker and the event.
  await openTab(page, 'story');
  await expect(page.getByTestId('story-dialogues')).toContainText('Intercom');
  await expect(page.getByTestId('story-dialogues')).toContainText('4 lines · choices');
  await expect(page.getByTestId('story-speakers')).toContainText('Control');
  await expect(page.getByTestId('story-events')).toContainText('Say: Intercom');

  // Play: walk into the area and the intercom speaks; the game waits.
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await page.evaluate(() => {
    window.sfm.play.teleport(12.5, 8.5);
    return window.sfm.play.simulate({}, 0.1);
  });
  const box = page.getByTestId('dialogue');
  await expect(box).toBeVisible();
  await expect(box).toHaveClass(/radio/);
  await expect(page.getByTestId('dialogue-speaker')).toContainText('Control');
  await expect(page.getByTestId('dialogue-speaker')).toContainText('RADIO');
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  await expect(page.getByTestId('dialogue-text')).toHaveText('This is Control. Can you hear me?');
  await page.screenshot({ path: `${SHOTS}/01-intercom.png` });
  let s = await state(page);
  expect(s.story.dialogue?.line.text).toBe('This is Control. Can you hear me?');
  // Its voice: the speaker's pitch and speed, with the radio sound.
  await expect
    .poll(() => page.evaluate(() => window.sfm.play.voices().at(-1)))
    .toMatchObject({
      kind: 'speech',
      text: 'This is Control. Can you hear me?',
      pitch: 0.8,
      rate: 1.1,
      radio: true,
    });
  expect(await page.evaluate(() => window.__spoken.at(-1))).toMatchObject({ text: 'This is Control. Can you hear me?' });
  // The game is held: walking does nothing while Control talks.
  const before = { x: s.x, y: s.y };
  s = await page.evaluate(() => window.sfm.play.simulate({ forward: 1 }, 0.5));
  expect(s.x).toBeCloseTo(before.x, 3);

  // Next line: two choices.
  await page.getByTestId('dialogue-next').click();
  await expect(page.getByTestId('dialogue-text')).toHaveAttribute('data-full', 'yes');
  await expect(page.getByTestId('dialogue-choice-0')).toHaveText(/Open it/);
  await expect(page.getByTestId('dialogue-choice-1')).toHaveText(/Leave it shut/);
  await page.screenshot({ path: `${SHOTS}/02-choice.png` });
  // Pick "Open it" with the 1 key: the branch, its flag, and the flag's event.
  await page.keyboard.press('Digit1');
  await expect(page.getByTestId('dialogue-text')).toHaveText(/Opening it now/);
  s = await state(page);
  expect(s.story.flags).toEqual(['door_open']);
  await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
  await expect(page.getByTestId('play-message')).toContainText('Somewhere a door hums open.');
  await page.keyboard.press('Space'); // show all
  await page.keyboard.press('Space'); // go on: the end
  await expect(box).toBeHidden();
  s = await page.evaluate(() => window.sfm.play.simulate({}, 0.05));
  expect(s.story.dialogue).toBeNull();
  expect(await page.evaluate(() => window.sfm.play.said().map((l) => l.text))).toEqual([
    'This is Control. Can you hear me?',
    'The east door is sealed. Want me to open it?',
    'Opening it now. Stay sharp.',
  ]);

  // Subtitles off (pause menu): a spoken line shows who speaks, not the words.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('play-menu')).toBeVisible();
  await page.getByTestId('play-subtitles').uncheck({ force: true });
  await page.getByTestId('play-text-size-large').click();
  await page.getByTestId('play-resume').click();
  await expect(page.getByTestId('play-menu')).toBeHidden();
  await page.evaluate(() => (window.__holdSpeech = true));
  expect(await page.evaluate((d) => window.sfm.play.talk(d), ids.d)).toBe(true);
  await expect(box).toBeVisible();
  await expect(box).toHaveClass(/size-large/);
  await expect(page.getByTestId('dialogue-speaker')).toContainText('Control');
  await expect(page.getByTestId('dialogue-text')).toHaveText('…');
  await page.evaluate(() => window.__endSpeech());
  await expect(page.getByTestId('dialogue-text')).toHaveText('…');
  await page.screenshot({ path: `${SHOTS}/03-no-subtitles.png` });
  await page.evaluate(() => (window.__holdSpeech = false));

  // The other branch, by script this time.
  await page.evaluate(() => window.sfm.play.dialogueNext());
  await expect(page.getByTestId('dialogue-choice-1')).toBeVisible();
  expect(await page.evaluate(() => window.sfm.play.choose(1))).toBe(true);
  await expect.poll(() => page.evaluate(() => window.sfm.play.dialogue()?.line.text)).toBe('Suit yourself. I will be here.');
  await page.evaluate(() => window.sfm.play.dialogueNext());
  await expect(box).toBeHidden();
  s = await state(page);
  expect(s.story.flags).toEqual(['door_open', 'stayed']);
  await page.evaluate(() => window.sfm.play.stop());
  // The player's text settings are remembered.
  expect(JSON.parse((await page.evaluate(() => localStorage.getItem('sfm.play.text'))) ?? '{}')).toMatchObject({ subtitles: false, size: 'large' });
  expect(errors).toEqual([]);
});

test('a person to talk to with the use key, over the action', async ({ page }) => {
  const errors = collectErrors(page);
  await fakeSpeech(page);
  await arena(page, 'Person Test');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const ann = sfm.addSpeaker('Ann', { color: '#ff9a5a', speak: false });
    const d = sfm.addDialogue('Ann talks', { pause: false });
    sfm.addLine(d, 'Keep moving. They are coming.', { speaker: ann });
    sfm.addLine(d, 'I already told you.', { speaker: ann, when: { if: 'flag', flag: 'met_ann' } });
    sfm.addLine(d, 'Go.', { speaker: ann, set: { met_ann: true } });
    const npc = sfm.placeThing(9, 8, 'npc', { angle: 180, props: { name: 'Ann', dialogue: d, color: 1 } })!;
    return { d, npc };
  });
  expect(await page.evaluate(() => window.sfm.problems().some((p) => p.id.startsWith('npc-silent')))).toBe(false);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await page.evaluate(() => {
    window.sfm.play.teleport(8.2, 8.5);
    window.sfm.play.face(0);
    return window.sfm.play.simulate({}, 0.05);
  });
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Ann');
  await page.evaluate(() => window.sfm.play.use());
  const box = page.getByTestId('dialogue');
  await expect(box).toBeVisible();
  await expect(box).toHaveClass(/over/);
  await expect(page.getByTestId('dialogue-speaker')).toHaveText('Ann');
  await page.screenshot({ path: `${SHOTS}/04-person.png` });
  // Text only for Ann: nothing read aloud.
  expect(await page.evaluate(() => window.__spoken.length)).toBe(0);
  // Over the action: the game goes on while she talks.
  const s0 = await state(page);
  const s1 = await page.evaluate(() => window.sfm.play.simulate({ strafe: -1 }, 0.4));
  expect(Math.hypot(s1.x - s0.x, s1.y - s0.y)).toBeGreaterThan(0.3);
  // It goes on by itself, skipping the line for later, and ends.
  await expect(page.getByTestId('dialogue-text')).toHaveText('Go.', { timeout: 10_000 });
  await expect(box).toBeHidden({ timeout: 10_000 });
  expect((await state(page)).story.flags).toEqual(['met_ann']);
  expect(await page.evaluate(() => window.sfm.play.said().map((l) => l.text))).toEqual(['Keep moving. They are coming.', 'Go.']);
  await page.evaluate(() => window.sfm.play.stop());
  void ids;
  expect(errors).toEqual([]);
});

test('the dialogue editor: write lines, a choice, reorder, play it in place', async ({ page }) => {
  const errors = collectErrors(page);
  await fakeSpeech(page);
  await arena(page, 'Editor Test');
  await openTab(page, 'story');
  // An intercom voice in one click.
  await page.getByTestId('story-speakers-intercom').click();
  await expect(page.getByTestId('story-speaker-dialog')).toBeVisible();
  await page.getByTestId('speaker-pitch').fill('0.7');
  await page.getByTestId('speaker-pitch').press('Enter');
  await page.getByTestId('story-speaker-done').click();
  expect(await page.evaluate(() => window.sfm.speakers()[0])).toMatchObject({ name: 'Intercom', style: 'radio', pitch: 0.7 });

  await page.getByTestId('story-dialogues-new').click();
  const dlg = page.getByTestId('story-dialogue-dialog');
  await expect(dlg).toBeVisible();
  await page.getByTestId('dlg-line-0-text').fill('Second line.');
  await page.getByTestId('dlg-line-0-text').blur();
  await page.getByTestId('dialogue-add-line').click();
  await page.getByTestId('dlg-line-1-text').fill('First line. Ready?');
  await page.getByTestId('dlg-line-1-text').blur();
  // Move it up: it is said first.
  await page.getByTestId('dlg-line-1').getByRole('button', { name: /up/i }).click();
  await expect(page.getByTestId('dlg-line-0-text')).toHaveValue('First line. Ready?');
  await page.getByTestId('dlg-line-0-add-choice').click();
  await page.getByTestId('dlg-line-0-choice-0-text').fill('Yes');
  await page.getByTestId('dlg-line-0-choice-0-text').blur();
  await page.getByTestId('dlg-line-0-choice-0-goto').selectOption({ label: 'Line 2: Second line.' });
  const d = await page.evaluate(() => window.sfm.dialogues()[0]);
  expect(d.lines.map((l) => l.text)).toEqual(['First line. Ready?', 'Second line.']);
  expect(d.lines[0].speaker).toBe((await page.evaluate(() => window.sfm.speakers()[0])).id);
  expect(d.lines[0].choices[0].goto).toBe(d.lines[1].id);
  await page.screenshot({ path: `${SHOTS}/05-editor.png` });

  // Play it in place.
  await page.getByTestId('story-dialogue-preview').click();
  await expect(page.getByTestId('dialogue')).toBeVisible();
  await expect(page.getByTestId('dialogue-text')).toHaveText('First line. Ready?');
  await page.getByTestId('dialogue-choice-0').click();
  await expect(page.getByTestId('dialogue-text')).toHaveText('Second line.');
  await page.screenshot({ path: `${SHOTS}/06-preview.png` });
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('dialogue')).toBeHidden();
  await expect(dlg).toBeVisible();
  // Undo works on dialogue edits too.
  await page.getByTestId('story-dialogue-done').click();
  await page.evaluate(() => window.sfm.undo());
  expect((await page.evaluate(() => window.sfm.dialogues()[0])).lines[0].choices[0].goto).toBeNull();
  expect(errors).toEqual([]);
});
