/**
 * VOICE (owner's narration brief): a female or male voice that works on any device. The device's voices are faked
 * (a Windows-like list) so the test knows which voice should be heard: the picker offers the voice types and marks the
 * device's voices; a speaker set to "Female voice 2" speaks with the device's second female voice; a narrated intro
 * reads with its own; save keeps them.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

declare global {
  interface Window {
    // One shape for every spec that logs speech (dialogue: rate; voice-types: the voice): global declarations must match (AUD-8).
    __spoken: { text: string; pitch: number; rate?: number; voice?: string }[];
  }
}

async function fakeVoices(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.__spoken = [];
    const list = [
      { name: 'Microsoft David - English (United States)', lang: 'en-US', default: true, localService: true, voiceURI: 'David' },
      { name: 'Microsoft Mark - English (United States)', lang: 'en-US', default: false, localService: true, voiceURI: 'Mark' },
      { name: 'Microsoft Zira - English (United States)', lang: 'en-US', default: false, localService: true, voiceURI: 'Zira' },
      { name: 'Microsoft Hazel - English (United Kingdom)', lang: 'en-GB', default: false, localService: true, voiceURI: 'Hazel' },
    ];
    class FakeUtterance {
      text: string;
      voice: { name: string } | null = null;
      pitch = 1;
      rate = 1;
      volume = 1;
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
      constructor(text: string) {
        this.text = text;
      }
    }
    const synth = {
      getVoices: () => list,
      speak: (u: FakeUtterance) => {
        window.__spoken.push({ text: u.text, voice: u.voice?.name ?? '', pitch: u.pitch });
        setTimeout(() => u.onend?.(), 100);
      },
      cancel: () => {},
      pause: () => {},
      resume: () => {},
      speaking: false,
      addEventListener: () => {},
      removeEventListener: () => {},
      onvoiceschanged: null,
    };
    Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
    Object.defineProperty(window, 'SpeechSynthesisUtterance', { value: FakeUtterance, configurable: true });
  });
}

test('voice types: the picker, a female speaker, a narrated intro, saved', async ({ page }) => {
  const errors = collectErrors(page);
  await fakeVoices(page);
  await page.goto('/');
  await expect(page.getByTestId('home')).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Voices', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
  });
  await expect(page.getByTestId('editor')).toBeVisible();

  // The picker: the device's usual voice, the voice types, then this device's voices marked by kind.
  await openTab(page, 'story');
  await page.getByTestId('story-speakers-intercom').click();
  await expect(page.getByTestId('story-speaker-dialog')).toBeVisible();
  const pick = page.getByTestId('speaker-voice');
  const options = await pick.locator('option').allTextContents();
  expect(options[0]).toBe("The device's usual voice");
  expect(options).toContain('Female voice (any device)');
  expect(options).toContain('Female voice 2 (any device)');
  expect(options).toContain('Male voice (any device)');
  expect(options.some((o) => o.includes('Zira') && o.endsWith('· female'))).toBe(true);
  expect(options.some((o) => o.includes('David') && o.endsWith('· male'))).toBe(true);
  await pick.selectOption('@female:2');
  await page.getByTestId('story-speaker-done').click();
  const speaker = await page.evaluate(() => window.sfm.speakers()[0]);
  expect(speaker.voice).toBe('@female:2');

  // A line from that speaker, and a narrated intro with a male voice.
  await page.evaluate((spk) => {
    const sfm = window.sfm;
    const d = sfm.addDialogue('Hello');
    sfm.addLine(d, 'Can you hear me down there?', { speaker: spk });
    sfm.triggerDialogue(d, { enter: { x: 12, y: 5, w: 2, h: 8 } });
    const intro = sfm.story.addSequence('Opening', [{ title: 'Arrival', text: 'The lights went out at nine.' }], { speak: true, voice: '@male', advance: 'click' });
    sfm.story.setMapStory({ intro });
  }, speaker.id);

  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('story-sequence')).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__spoken.find((s) => s.text.includes('nine')))).toMatchObject({ voice: 'Microsoft David - English (United States)', pitch: 1 });
  expect(await page.evaluate(() => window.sfm.play.voices().find((v) => v.text.includes('nine')))).toMatchObject({ voice: '@male', device: 'Microsoft David - English (United States)' });
  // Skip it: the game starts.
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('story-sequence')).toBeHidden();
  await expect(page.getByTestId('play-status')).toBeVisible();
  await page.evaluate(() => {
    window.sfm.play.teleport(12.5, 8.5);
    return window.sfm.play.simulate({}, 0.1);
  });
  await expect(page.getByTestId('dialogue')).toBeVisible();
  // The second female voice in a fixed order: Hazel, then Zira (both English, by name).
  await expect.poll(() => page.evaluate(() => window.__spoken.find((s) => s.text.includes('down there'))?.voice)).toBe('Microsoft Zira - English (United States)');
  expect(errors).toEqual([]);

  // Save and reopen: the voice types are kept.
  const json = await page.evaluate(async () => {
    await window.sfm.play.stop?.();
    return JSON.stringify(window.sfm.getProject());
  });
  expect(json).toContain('"voice":"@female:2"');
  expect(json).toContain('"voice":"@male"');
});
