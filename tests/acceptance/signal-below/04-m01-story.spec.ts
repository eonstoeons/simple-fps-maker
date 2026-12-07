/**
 * THE SIGNAL BELOW, part 5 (3 of 3): MISSION 01's story, made in the Story tab, the Music window and Game settings:
 * two tunes kept in My files, two radio speakers, the emergency transmission and the radio dialogue (3 choices and
 * a keycard-conditional answer), the opening and ending cutscenes, the events, the objectives and the start weapon.
 * Opens the backup of 03; ends with Save and a backup: .agents/acceptance/signal-below-04-m01-story.sfm.
 * Read-only checks: sfm.getProject / getLevel / problems.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { BACKUPS, backup, clickCell, collectErrors, commit, dragCells, importBackup, note, openGameSettings, openTab, pickFloor, save, serious, setToggle, shot } from './helpers';
import { MAPS } from './names';

type Spot = [number, number];

/** Pick the option whose text starts with "Line n:" (a dialogue's "goes to" lists). */
async function toLine(select: Locator, n: number): Promise<void> {
  const value = await select
    .locator('option')
    .filter({ hasText: new RegExp(`^Line ${n}:`) })
    .first()
    .getAttribute('value');
  expect(value, `option Line ${n}`).toBeTruthy();
  await select.selectOption(value!);
}

/** A story window's "Pick …" button, then a click on the map; the window comes back. */
async function pickCell(page: Page, testId: string, [x, y]: Spot, dialog: string): Promise<void> {
  await page.getByTestId(testId).click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  await clickCell(page, x, y);
  await expect(page.getByTestId(dialog)).toBeVisible();
}

async function pickArea(page: Page, testId: string, from: Spot, to: Spot, dialog: string): Promise<void> {
  await page.getByTestId(testId).click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  await dragCells(page, from, to);
  await expect(page.getByTestId(dialog)).toBeVisible();
}

async function number(input: Locator, v: number): Promise<void> {
  await input.fill(String(v));
  await input.press('Enter');
}

// ------------------------------------------------------------------ speakers and dialogues

async function speaker(page: Page, name: string, color: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-speakers-new').click();
  await expect(page.getByTestId('story-speaker-dialog')).toBeVisible();
  await commit(page, 'speaker-name', name);
  await page.getByTestId('speaker-color').fill(color);
  await page.getByTestId('speaker-style').selectOption('radio');
  await setToggle(page, 'speaker-radio', true);
  await shot(page.getByTestId('story-speaker-dialog'), `p5-sp-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`);
  await page.getByTestId('story-speaker-done').click();
}

async function line(page: Page, i: number, who: string, text: string): Promise<void> {
  if ((await page.getByTestId(`dlg-line-${i}`).count()) === 0) await page.getByTestId('dialogue-add-line').click();
  await expect(page.getByTestId(`dlg-line-${i}`)).toBeVisible();
  await page.getByTestId(`dlg-line-${i}-speaker`).selectOption({ label: who });
  await commit(page, `dlg-line-${i}-text`, text);
}

async function newDialogue(page: Page, name: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-dialogues-new').click();
  await expect(page.getByTestId('story-dialogue-dialog')).toBeVisible();
  await commit(page, 'dialogue-name', name);
}

const BROADCAST = 'FACILITY 09 BROADCAST';
const OPERATOR = 'RADIO OPERATOR';
const TRANSMISSION = [
  'This is an emergency transmission from Research Facility 09.',
  'Containment has failed on the lower research levels. All personnel must evacuate.',
  'Do not attempt to reach the lower levels. Repeat: do not go below.',
];
const RADIO = {
  ask: 'Are you inside the facility?',
  choices: ["I'm at the main entrance.", 'Something is moving in here.', 'Who are you?'],
  answers: [
    'Good. Find the security office. Every door to the lower levels needs a Level 1 card now.',
    "Don't stop to look at it. Whatever it is, it came up from below.",
    "Facility 09 emergency relay. I'm the last one still on the radio.",
  ],
  noCard: 'Find the SECURITY KEYCARD — LEVEL 1. Security kept one in the upper security office.',
  card: 'You have the Level 1 card. The research access door is past the stairwell landing.',
};

/** Read the dialogue box until it changes: returns the words shown (the preview types them out). */
async function words(page: Page): Promise<string> {
  const t = page.getByTestId('dialogue-text');
  await expect(t).toHaveAttribute('data-full', 'yes', { timeout: 15_000 });
  return (await t.innerText()).trim();
}

// ------------------------------------------------------------------ cutscenes and events

async function step(page: Page, kind: string): Promise<Locator> {
  const n = await page.getByTestId('story-cutscene-dialog').locator('.story-card.compact').count();
  await page.getByTestId('cutscene-add-kind').selectOption(kind);
  await page.getByTestId('cutscene-add-step').click();
  const card = page.getByTestId(`cutscene-step-${n}`);
  await expect(card).toBeVisible();
  return card;
}

async function fade(page: Page, out: boolean, seconds: number): Promise<void> {
  const card = await step(page, 'fade');
  await card.getByRole('radio', { name: out ? 'To black' : 'Back from black' }).click();
  await number(card.locator('input.num'), seconds);
}

async function caption(page: Page, text: string, seconds: number): Promise<void> {
  const card = await step(page, 'text');
  const id = await card.getAttribute('data-testid');
  await commit(page, `${id}-text`, text);
  await number(card.locator('input.num'), seconds);
}

async function camera(page: Page, spot: Spot, looks: string, seconds: number): Promise<void> {
  const card = await step(page, 'camera');
  const id = await card.getAttribute('data-testid');
  await pickCell(page, `${id}-place`, spot, 'story-cutscene-dialog');
  await card.locator('label.mini-field', { hasText: 'Looks' }).locator('select').selectOption({ label: looks });
  await number(card.locator('label.mini-field', { hasText: 'Over' }).locator('input'), seconds);
  note(`04: camera step → ${(await card.innerText()).replace(/\s+/g, ' ').slice(0, 120)}`);
}

async function newEvent(page: Page, name: string, trigger: string): Promise<void> {
  await openTab(page, 'story');
  await page.getByTestId('story-events-new').click();
  await expect(page.getByTestId('story-event-dialog')).toBeVisible();
  await commit(page, 'event-name', name);
  await page.getByTestId('event-trigger').selectOption(trigger);
}

/** Add an action to the open event; returns its index. */
async function action(page: Page, kind: string): Promise<number> {
  const n = await page.getByTestId('story-event-dialog').locator('.story-card.compact').count();
  await page.getByTestId('event-add-kind').selectOption(kind);
  await page.getByTestId('event-add-action').click();
  await expect(page.getByTestId(`event-action-${n}`)).toBeVisible();
  return n;
}

async function message(page: Page, text: string): Promise<void> {
  const i = await action(page, 'message');
  await commit(page, `event-action-${i}-text`, text);
}

async function doneEvent(page: Page, name: string): Promise<void> {
  await shot(page.getByTestId('story-event-dialog'), `p5-ev-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`);
  await page.getByTestId('story-event-done').click();
  const ev = await page.evaluate((n) => window.sfm.getLevel()!.story.events.find((e) => e.name === n), name);
  note(`04: event "${name}" → ${JSON.stringify(ev)}`);
  expect(ev, name).toBeTruthy();
}

const TUNES = { ambient: 'Lost Signal', alarm: 'Reactor Breach' };

test('part 5: MISSION 01 story: radio, dialogue, cutscenes, events, objectives', async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-03-m01-things.sfm'));
  await openTab(page, 'maps');
  await page.getByTestId('map-row').filter({ hasText: MAPS[0] }).click();
  await pickFloor(page, 0);

  // ---- Music: two built-in tunes go into My files (an event can only play own files), the map starts silent.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: /^Music…$/ }).first().click();
  await expect(page.getByTestId('music-library')).toBeVisible();
  for (const name of [TUNES.alarm, TUNES.ambient]) {
    await page.getByTestId('music-search').fill(name);
    await page.getByTestId('music-list').getByRole('button', { name: 'Use on this map' }).first().click();
    note(`04: music window → ${await page.getByTestId('music-note').innerText()}`);
  }
  await shot(page, 'p5-09-music');
  await page.getByTestId('music-done').click();
  await page.keyboard.press('Escape');
  await page.getByTestId('prop-music').selectOption({ label: 'No music' });
  const tunes = await page.evaluate(() => window.sfm.getProject()!.assets.map((a) => `${a.kind}:${a.name}`));
  note(`04: My files after the Music window: ${JSON.stringify(tunes)}`);

  // ---- Speakers and dialogues.
  await speaker(page, OPERATOR, '#7dff9a');
  await speaker(page, BROADCAST, '#ffb347');

  await newDialogue(page, 'Emergency transmission');
  for (const [i, t] of TRANSMISSION.entries()) await line(page, i, BROADCAST, t);
  await page.getByTestId('dlg-line-2-next').selectOption('end');
  await shot(page.getByTestId('story-dialogue-dialog'), 'p5-dlg-transmission');
  await page.getByTestId('story-dialogue-done').click();

  await newDialogue(page, 'Radio check-in');
  await line(page, 0, OPERATOR, RADIO.ask);
  for (const [i, t] of RADIO.answers.entries()) await line(page, i + 1, OPERATOR, t);
  await line(page, 4, OPERATOR, RADIO.noCard);
  await line(page, 5, OPERATOR, RADIO.card);
  // Line 1: three answers, each to its own reply.
  for (const [j, t] of RADIO.choices.entries()) {
    await page.getByTestId('dlg-line-0-add-choice').click();
    await commit(page, `dlg-line-0-choice-${j}-text`, t);
    await toLine(page.getByTestId(`dlg-line-0-choice-${j}-goto`), j + 2);
  }
  // Each reply goes on to line 5; line 5 (only without the card) goes on to line 6; line 6 (only with the card) ends.
  for (const i of [1, 2, 3]) await toLine(page.getByTestId(`dlg-line-${i}-next`), 5);
  await page.getByTestId('dlg-line-5-next').selectOption('end');
  await page.getByTestId('dlg-line-4-more').click();
  await page.getByTestId('dlg-line-4-when-if').selectOption('no_flag');
  await commit(page, 'dlg-line-4-when-flag', 'has_keycard');
  await page.getByTestId('dlg-line-5-more').click();
  await page.getByTestId('dlg-line-5-when-if').selectOption('key');
  const keyPick = page.getByTestId('dlg-line-5-when-if').locator('xpath=following-sibling::select[1]');
  await expect(keyPick).toHaveValue('red');
  await shot(page.getByTestId('story-dialogue-dialog'), 'p5-dlg-radio');
  const problemsNote = await page.getByTestId('story-dialogue-dialog').locator('.panel-note.warn').allInnerTexts();
  note(`04: radio dialogue warnings in its window: ${JSON.stringify(problemsNote)}`);

  // Preview every answer (the preview plays it as players see it, without the card).
  for (const [j, t] of RADIO.choices.entries()) {
    await page.getByTestId('story-dialogue-preview').click();
    expect(await words(page)).toBe(RADIO.ask);
    await expect(page.getByTestId('dialogue-choice-' + j)).toContainText(t);
    await page.getByTestId(`dialogue-choice-${j}`).click();
    const reply = await words(page);
    await page.getByTestId('dialogue-next').click();
    const after = await words(page);
    note(`04: preview choice ${j + 1} "${t}" → "${reply}" → "${after}"`);
    expect(reply).toBe(RADIO.answers[j]);
    expect(after).toBe(RADIO.noCard);
    if (j === 2) await shot(page, 'p5-dlg-preview');
    await page.getByTestId('dialogue-next').click();
    await expect(page.getByTestId('dialogue')).toHaveCount(0);
  }
  await page.getByTestId('story-dialogue-done').click();

  // ---- Cutscenes.
  await openTab(page, 'story');
  await page.getByTestId('story-cutscenes-new').click();
  await expect(page.getByTestId('story-cutscene-dialog')).toBeVisible();
  await commit(page, 'cutscene-name', 'Opening');
  await fade(page, true, 0);
  await camera(page, [19, 41], 'North', 0);
  await fade(page, false, 2);
  await caption(page, 'RESEARCH FACILITY 09', 3);
  {
    const card = await step(page, 'dialogue');
    await page.getByTestId(`${await card.getAttribute('data-testid')}-dialogue`).selectOption({ label: 'Emergency transmission' });
  }
  await caption(page, 'MISSION 01 — THE ARRIVAL', 3);
  await fade(page, true, 1);
  await camera(page, [19, 44], 'North', 0);
  await fade(page, false, 1);
  await shot(page.getByTestId('story-cutscene-dialog'), 'p5-cut-opening');
  await page.getByTestId('story-cutscene-done').click();

  await pickFloor(page, 1);
  await page.getByTestId('story-cutscenes-new').click();
  await expect(page.getByTestId('story-cutscene-dialog')).toBeVisible();
  await commit(page, 'cutscene-name', 'Ending');
  await camera(page, [33, 43], 'East', 1);
  await caption(page, 'CONTAINMENT STATUS: CRITICAL', 3);
  for (const [dark, wait] of [
    [90, 0.3],
    [20, 0.3],
    [90, 0.5],
  ] as const) {
    const card = await step(page, 'light');
    await page.getByTestId(`${await card.getAttribute('data-testid')}-light`).fill(String(dark));
    await number((await step(page, 'wait')).locator('input.num'), wait);
  }
  {
    const card = await step(page, 'sound');
    await page.getByTestId(`${await card.getAttribute('data-testid')}-sound`).selectOption('game:zombie_idle');
  }
  await caption(page, 'Something moves behind the elevator doors...', 3);
  await fade(page, true, 2);
  await shot(page.getByTestId('story-cutscene-dialog'), 'p5-cut-ending');
  await page.getByTestId('story-cutscene-done').click();
  const cuts = await page.evaluate(() => window.sfm.getLevel()!.story.cutscenes);
  note(`04: cutscenes → ${JSON.stringify(cuts)}`);

  // ---- Events. Ground floor first.
  await pickFloor(page, 0);
  await newEvent(page, 'E0 Opening', 'start');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Opening' });
  await doneEvent(page, 'E0 Opening');

  await newEvent(page, 'E1 Entering reception', 'enter');
  await pickArea(page, 'event-pick-area', [10, 20], [29, 37], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'music')}-music`).selectOption({ label: `${TUNES.ambient} (yours)` });
  await message(page, 'OBJECTIVE: Find the security keycard. The lower levels are locked down.');
  await page.getByTestId(`event-action-${await action(page, 'dialogue')}-dialogue`).selectOption({ label: 'Radio check-in' });
  await doneEvent(page, 'E1 Entering reception');

  await newEvent(page, 'E6 Maintenance (hidden encounter)', 'enter');
  await pickArea(page, 'event-pick-area', [46, 13], [41, 3], 'story-event-dialog');
  await pickCell(page, `event-action-${await action(page, 'show')}-thing`, [45, 10], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:skitter_sight');
  await doneEvent(page, 'E6 Maintenance (hidden encounter)');

  // Floor 2.
  await pickFloor(page, 1);
  await newEvent(page, 'E2 Entering the upper security office', 'enter');
  await pickArea(page, 'event-pick-area', [31, 20], [39, 26], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:secret');
  await message(page, 'A SECURITY KEYCARD — LEVEL 1 lies on the desk.');
  await doneEvent(page, 'E2 Entering the upper security office');

  await newEvent(page, 'E3 Collecting the keycard', 'pickup');
  await pickCell(page, 'event-pick-thing', [35, 23], 'story-event-dialog');
  await message(page, 'SECURITY KEYCARD — LEVEL 1 acquired. The research access door will accept it.');
  {
    const i = await action(page, 'flag');
    await commit(page, `event-action-${i}-flag`, 'has_keycard');
  }
  await doneEvent(page, 'E3 Collecting the keycard');

  await newEvent(page, 'E4 Entering the restricted corridor', 'enter');
  await pickArea(page, 'event-pick-area', [31, 35], [46, 38], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'music')}-music`).selectOption({ label: `${TUNES.alarm} (yours)` });
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:hound_sight');
  await pickCell(page, `event-action-${await action(page, 'show')}-thing`, [33, 36], 'story-event-dialog');
  await pickCell(page, `event-action-${await action(page, 'show')}-thing`, [32, 37], 'story-event-dialog');
  await message(page, 'ALARM: CONTAINMENT BREACH IN THE RESTRICTED CORRIDOR.');
  await doneEvent(page, 'E4 Entering the restricted corridor');

  await newEvent(page, 'E5 Reaching the elevator', 'finish');
  await message(page, 'MISSION 01 COMPLETE');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Ending' });
  await doneEvent(page, 'E5 Reaching the elevator');

  await newEvent(page, 'E7 Reading the journal', 'read');
  await pickCell(page, 'event-pick-thing', [24, 14], 'story-event-dialog');
  {
    const i = await action(page, 'flag');
    await commit(page, `event-action-${i}-flag`, 'SIGNAL_DISCOVERED');
  }
  await message(page, 'Something is answering from below.');
  await doneEvent(page, 'E7 Reading the journal');

  await newEvent(page, 'E8 Comms room radio', 'enter');
  await pickArea(page, 'event-pick-area', [19, 10], [29, 18], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'dialogue')}-dialogue`).selectOption({ label: 'Radio check-in' });
  await doneEvent(page, 'E8 Comms room radio');
  await openTab(page, 'story');
  await shot(page, 'p5-10-events');

  // ---- Objectives (Game settings → HUD), in order, plus two side objectives.
  await openGameSettings(page, 'HUD');
  await expect(page.getByTestId('gs-objectives')).toBeVisible();
  const objectives: { text: string; goal: string; event?: string; thing?: RegExp; optional?: boolean }[] = [
    { text: 'Get inside the facility', goal: 'event', event: 'E1 Entering reception' },
    { text: 'Find the upper security office', goal: 'event', event: 'E2 Entering the upper security office' },
    { text: 'Take the SECURITY KEYCARD — LEVEL 1', goal: 'take', thing: /Red key/ },
    { text: 'Open the research access door', goal: 'event', event: 'E4 Entering the restricted corridor' },
    { text: 'Reach the research elevator', goal: 'exit' },
    { text: 'Optional: open the storage room', goal: 'take', thing: /Yellow key/, optional: true },
    { text: 'Optional: read the personal journal', goal: 'read', thing: /Floor 2 · 24,14$/, optional: true },
  ];
  for (const [i, o] of objectives.entries()) {
    await page.getByTestId('gs-objective-add').click();
    await page.getByTestId(`gs-objective-text-${i}`).fill(o.text);
    await page.getByTestId(`gs-objective-goal-${i}`).selectOption(o.goal);
    if (o.event) await page.getByTestId(`gs-objective-event-${i}`).selectOption({ label: o.event });
    if (o.thing) {
      const pick = page.getByTestId(`gs-objective-thing-${i}`);
      const opts = await pick.locator('option').allInnerTexts();
      note(`04: objective ${i + 1} object choices: ${JSON.stringify(opts)}`);
      const want = opts.find((t) => o.thing!.test(t));
      expect(want, `objective ${i + 1} object`).toBeTruthy();
      await pick.selectOption({ label: want! });
    }
    if (o.optional) await setToggle(page, `gs-objective-optional-${i}`, true);
  }
  await setToggle(page, 'gs-objectives-chain', true);
  await shot(page.getByTestId('game-settings'), 'p5-11-objectives');

  // ---- Start weapon: the knife only (the pistol is found in the security office).
  await page.getByTestId('game-settings-tabs').getByText('Weapons', { exact: true }).click();
  note(`04: start weapons before: ${await page.getByTestId('gs-start-weapons').innerText()}`);
  const pistol = page.getByTestId('gs-weapon-pistol-start');
  if (await pistol.isChecked()) await pistol.click();
  await expect(pistol).not.toBeChecked();
  note(`04: start weapons after: ${await page.getByTestId('gs-start-weapons').innerText()}`);
  await expect(page.getByTestId('gs-start-weapons')).toContainText('Knife');
  await shot(page.getByTestId('game-settings'), 'p5-12-start-weapons');
  await page.getByTestId('game-settings-done').click();

  // ---- Read-only summary, problems, save, backup.
  const sum = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const l = window.sfm.getLevel()!;
    return {
      speakers: p.story.speakers.map((s) => s.name),
      dialogues: p.story.dialogues.map((d) => `${d.name}: ${d.lines.length} lines, ${d.lines.reduce((n, x) => n + x.choices.length, 0)} choices`),
      documents: p.story.documents.map((d) => d.title),
      events: l.story.events.map((e) => `${e.name} [${e.trigger.kind}] ${e.actions.map((a) => a.do).join('+')}`),
      cutscenes: l.story.cutscenes.map((c) => `${c.name}: ${c.steps.map((s) => s.do).join(',')}`),
      objectives: (l.story.objectives ?? []).map((o) => `${o.text} (${o.goal}${o.optional ? ', side' : ''})`),
      chain: l.story.chain,
    };
  });
  note(`04: story now: ${JSON.stringify(sum)}`);
  const problems = await serious(page);
  note(`04: problems: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'p5-13-problems');
  await save(page);
  await backup(page, 'signal-below-04-m01-story.sfm');
  note(`04: console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
