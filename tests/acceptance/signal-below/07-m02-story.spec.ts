/**
 * THE SIGNAL BELOW, phase B, part 6 (3 of 3): MISSION 02's story, all in the Story tab, the Properties panel and Game
 * settings: the radio (a line said only if SIGNAL_DISCOVERED is on), the surviving researcher written in "What they say"
 * (three answers) and then given a fourth answer "Only if" a flag in the full editor, the story sequence THE DESCENT,
 * cutscenes (arrival, Lab B, the signal revelation, the ending that goes to MISSION 03), events (corridor, Lab B, the
 * terminal sets SIGNAL_DISCOVERED, the ambush, the containment alarm, the generator restores power and opens a door on
 * the floor below, the mini-boss's death opens the deepest elevator, reaching the exit), objectives. Opens the backup of
 * 07b; ends with Save and a backup: .agents/acceptance/signal-below-07-m02-story.sfm.
 * Read-only checks: sfm.getLevel / getProject / problems.
 */
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import {
  action,
  camera,
  caption,
  cutDialogue,
  cutLight,
  cutSound,
  cutWait,
  doneCutscene,
  doneEvent,
  fade,
  floor,
  light,
  line,
  lineIfFlag,
  message,
  newCutscene,
  newDialogue,
  newEvent,
  openMap,
  pickArea,
  pickCell,
  say,
  step,
  tag,
  toLine,
  words,
  flagOn,
  type Spot,
} from './build';
import { BACKUPS, backup, clickCell, collectErrors, commit, importBackup, openGameSettings, openTab, save, serious, setToggle, shot } from './helpers';
import { F } from './m02-plan';
import { EPISODES, MAPS } from './names';

const OPERATOR = 'RADIO OPERATOR';
const RESEARCHER = 'RESEARCHER HALE';
const TUNES = { ambient: 'Lost Signal (yours)', alarm: 'Reactor Breach (yours)' };

/** A "Pick …" button whose target is on another floor: the banner says "You can switch floors first". */
async function pickOn(page: Page, testId: string, floorIndex: number, [x, y]: Spot, dialog: string): Promise<void> {
  await page.getByTestId(testId).click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  say(`pick banner: "${(await page.getByTestId('pick-banner').innerText()).replace(/\s+/g, ' ')}"`);
  await floor(page, floorIndex);
  await clickCell(page, x, y);
  await expect(page.getByTestId(dialog)).toBeVisible();
}

async function previewLines(page: Page, pickChoice: number | null): Promise<string[]> {
  const seen: string[] = [];
  for (let n = 0; n < 12; n++) {
    if ((await page.getByTestId('dialogue').count()) === 0) break;
    seen.push(await words(page));
    const choices = page.locator('[data-testid^="dialogue-choice-"]');
    const k = await choices.count();
    if (k) {
      seen.push(`[${k} choices: ${(await choices.allInnerTexts()).map((t) => t.trim()).join(' / ')}]`);
      await page.getByTestId(`dialogue-choice-${pickChoice ?? 0}`).click();
    } else await page.getByTestId('dialogue-next').click();
  }
  return seen;
}

test('part 6: MISSION 02 story: radio, researcher, cutscenes, events, objectives', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  tag('07c');
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-07-m02-things.sfm'));
  await openMap(page, MAPS[1]);
  await openTab(page, 'story');
  say(`Story tab: story for "${await page.getByTestId('story-map-pick').locator('option:checked').innerText()}"; ${await page.getByTestId('story-where').innerText()}`);
  await shot(page, 'b07-12-story-tab');

  // ---- Dialogues: the radio (line 2 only if the signal was found in Mission 01), the last transmission.
  await newDialogue(page, 'Containment radio');
  await line(page, 0, OPERATOR, "You're in. Research level. Everything under you is containment, and it's been quiet for nine days.");
  await line(page, 1, OPERATOR, 'You read that journal upstairs, so you know something down there is answering.');
  await line(page, 2, OPERATOR, 'Find a Level 2 research keycard. Nothing goes deeper without one.');
  await lineIfFlag(page, 1, 'SIGNAL_DISCOVERED');
  await page.getByTestId('dlg-line-2-next').selectOption('end');
  await shot(page.getByTestId('story-dialogue-dialog'), 'b07-13-dlg-radio');
  await page.getByTestId('story-dialogue-preview').click();
  const radio = await previewLines(page, null);
  say(`radio preview (flags start off) → ${JSON.stringify(radio)}`);
  expect(radio.join(' ')).not.toContain('You read that journal');
  await page.getByTestId('story-dialogue-done').click();

  await newDialogue(page, 'Last transmission');
  await line(page, 0, OPERATOR, "You found it. Now whatever you do, don't let it hear you.");
  await page.getByTestId('dlg-line-0-next').selectOption('end');
  await page.getByTestId('story-dialogue-done').click();

  // ---- The researcher: Select tool on him (B1, observation room), "What they say" in Properties.
  await floor(page, F.B1);
  await page.locator('[data-tool="select"]').click();
  await clickCell(page, 18, 9);
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await commit(page, 'talk-line-0', "You shouldn't have come down here.");
  await page.getByTestId('talk-add-line').click();
  await commit(page, 'talk-line-1', 'They opened the chambers so they could listen better. Then the listening went both ways.');
  const answers = [
    { q: 'What happened?', a: 'The specimens woke up all at once, like someone called them. Take this. I won’t need it.', does: 'give' },
    { q: 'Where is everyone?', a: 'Some went down to the generator chamber. The one called 09-B came back up instead.', does: '' },
    { q: 'What is the signal?', a: "It isn't coming from outside. It never was. Read the terminal in the research office.", does: 'flag' },
  ];
  for (const [j, x] of answers.entries()) {
    await page.getByTestId('talk-add-answer').click();
    await commit(page, `talk-answer-${j}-text`, x.q);
    await commit(page, `talk-answer-${j}-reply`, x.a);
    if (x.does) await page.getByTestId(`talk-answer-${j}-does`).selectOption(x.does);
    if (x.does === 'give') await page.getByTestId(`talk-answer-${j}-give`).selectOption('health');
    if (x.does === 'flag') await commit(page, `talk-answer-${j}-flag`, 'asked_about_signal');
  }
  await shot(page.getByTestId('talk-section'), 'b07-14-what-they-say');
  await page.getByTestId('talk-play').click();
  const talk = await previewLines(page, 0);
  say(`"What they say" → Play it → ${JSON.stringify(talk)}`);
  expect(talk.join(' ')).toContain('3 choices');
  const hale = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const d = p.story.dialogues.find((x) => x.name.includes('HALE'));
    return d && { name: d.name, lines: d.lines.map((l) => ({ text: l.text, next: l.next, choices: l.choices.map((c) => `${c.text} → ${c.goto} acts ${JSON.stringify(c.actions)}`) })) };
  });
  say(`researcher's dialogue (read-only) → ${JSON.stringify(hale)}`);

  // A fourth answer only if he knows you read the journal: the full editor (What they say has no conditions).
  await page.getByTestId('prop-npc-edit').click();
  await expect(page.getByTestId('story-dialogue-dialog')).toBeVisible();
  const nLines = await page.getByTestId('story-dialogue-dialog').locator('.dlg-line').count();
  let ask = -1;
  for (let i = 0; i < nLines; i++) if ((await page.getByTestId(`dlg-line-${i}-choice-0`).count()) > 0) ask = i;
  say(`full editor: ${nLines} lines, the answers are on line ${ask + 1}`);
  expect(ask).toBeGreaterThanOrEqual(0);
  for (let i = 0; i < nLines; i++) {
    const nx = page.getByTestId(`dlg-line-${i}-next`);
    if ((await nx.count()) && (await nx.inputValue()) === 'next' && i === nLines - 1) await nx.selectOption('end');
  }
  await page.getByTestId('dialogue-add-line').click();
  await expect(page.getByTestId(`dlg-line-${nLines}`)).toBeVisible();
  await page.getByTestId(`dlg-line-${nLines}-speaker`).selectOption({ label: RESEARCHER });
  await commit(page, `dlg-line-${nLines}-text`, "Then you know. It isn't a signal. It's a voice, and it has learned our names.");
  await page.getByTestId(`dlg-line-${nLines}-next`).selectOption('end');
  await page.getByTestId(`dlg-line-${ask}-add-choice`).click();
  const c4 = `dlg-line-${ask}-choice-3`;
  await commit(page, `${c4}-text`, 'I read your research journal.');
  await page.getByTestId(`${c4}-when-if`).selectOption('flag');
  await commit(page, `${c4}-when-flag`, 'read_research_journal');
  await toLine(page.getByTestId(`${c4}-goto`), nLines + 1);
  await shot(page.getByTestId('story-dialogue-dialog'), 'b07-15-researcher-full-editor');
  await page.getByTestId('story-dialogue-preview').click();
  const talk2 = await previewLines(page, 2);
  say(`full editor preview (flags off: the 4th answer must not show) → ${JSON.stringify(talk2)}`);
  expect(talk2.join(' ')).toContain('3 choices');
  await page.getByTestId('story-dialogue-done').click();
  await page.keyboard.press('Escape');
  await clickCell(page, 18, 9);
  const branches = await page.getByTestId('talk-branches').count();
  say(`Properties after the full editor: ${branches ? '"This conversation branches (made in the full editor)" — the simple answers can no longer be edited there' : 'still the simple editor'}`);
  await shot(page.getByTestId('talk-section'), 'b07-16-what-they-say-after');

  // ---- The story between Mission 02 and 03.
  await openTab(page, 'story');
  await page.getByTestId('story-seqs-new').click();
  await expect(page.getByTestId('story-seq-dialog')).toBeVisible();
  await commit(page, 'seq-name', 'THE DESCENT');
  await page.getByTestId('seq-advance').getByRole('radio', { name: 'By itself', exact: true }).click();
  await commit(page, 'slide-title-0', 'THE DESCENT');
  await commit(page, 'slide-text-0', 'The deepest elevator falls for a long time. Longer than the shaft should allow.');
  await page.getByTestId('seq-add-slide').click();
  await commit(page, 'slide-title-1', 'BELOW FACILITY 09');
  await commit(page, 'slide-text-1', 'The signal is louder here. It sounds almost like breathing.');
  await shot(page.getByTestId('story-seq-dialog'), 'b07-17-seq-descent');
  await page.getByTestId('story-seq-done').click();

  // ---- Cutscenes.
  await floor(page, F.G);
  await newCutscene(page, 'Containment arrival');
  await fade(page, true, 0);
  await camera(page, [27, 32], 'North', 0);
  await fade(page, false, 2);
  await caption(page, 'MISSION 02 — CONTAINMENT', 3);
  await caption(page, 'FACILITY 09 · RESEARCH LEVEL', 2);
  await cutDialogue(page, 'Containment radio');
  await doneCutscene(page, 'Containment arrival');

  await newCutscene(page, 'Lab B breach');
  await camera(page, [20, 9], 'North-west', 1);
  await cutSound(page, 'game:explosion');
  await caption(page, 'SPECIMEN TANK 3 — BREACHED', 2);
  {
    const card = await step(page, 'show');
    await pickCell(page, `${await card.getAttribute('data-testid')}-thing`, [17, 5], 'story-cutscene-dialog');
  }
  await cutSound(page, 'game:skitter_sight');
  await doneCutscene(page, 'Lab B breach');

  await newCutscene(page, 'Signal revelation');
  for (const [dark, wait] of [
    [0, 0.25],
    [60, 0.25],
    [0, 0.4],
  ] as const) {
    await cutLight(page, dark);
    await cutWait(page, wait);
  }
  await caption(page, 'THE SIGNAL IS NOT COMING FROM THE FACILITY.', 3);
  await caption(page, 'THE FACILITY IS TRANSMITTING IT.', 3);
  await cutSound(page, 'game:zombie_idle');
  await doneCutscene(page, 'Signal revelation');

  await floor(page, F.B2);
  await newCutscene(page, 'Mission 02 ending');
  await camera(page, [40, 14], 'North', 1);
  for (const [dark, wait] of [
    [0, 0.3],
    [70, 0.3],
    [0, 0.5],
  ] as const) {
    await cutLight(page, dark);
    await cutWait(page, wait);
  }
  await cutSound(page, 'game:lift');
  await cutDialogue(page, 'Last transmission');
  await fade(page, true, 2);
  await caption(page, 'MISSION 02 COMPLETE', 3);
  {
    const card = await step(page, 'goto');
    const id = await card.getAttribute('data-testid');
    const opts = await page.getByTestId(`${id}-goto`).locator('option').allInnerTexts();
    say(`cutscene "Go to another episode or map" choices: ${JSON.stringify(opts)}`);
    await page.getByTestId(`${id}-goto`).selectOption({ label: `Go to episode: ${EPISODES[2]}` });
    await page.getByTestId(`${id}-transition`).selectOption({ label: 'THE DESCENT' });
  }
  await doneCutscene(page, 'Mission 02 ending');

  // ---- Events. G first.
  await floor(page, F.G);
  await newEvent(page, 'E0 Arrival', 'start');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Containment arrival' });
  await doneEvent(page, 'E0 Arrival');

  await newEvent(page, 'E1 Main research corridor', 'enter');
  await pickArea(page, 'event-pick-area', [1, 13], [39, 17], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:locked');
  await page.getByTestId(`event-action-${await action(page, 'music')}-music`).selectOption({ label: TUNES.ambient });
  await message(page, 'OBJECTIVE: Find out what the research team found. Then find a way down.');
  await doneEvent(page, 'E1 Main research corridor');

  await newEvent(page, 'E2 Lab B', 'enter');
  await pickArea(page, 'event-pick-area', [13, 1], [23, 11], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Lab B breach' });
  await doneEvent(page, 'E2 Lab B');

  await newEvent(page, 'E3 Signal analysis', 'read');
  await pickCell(page, 'event-pick-thing', [6, 30], 'story-event-dialog');
  await flagOn(page, 'SIGNAL_DISCOVERED');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Signal revelation' });
  await doneEvent(page, 'E3 Signal analysis');

  await newEvent(page, 'E3b Research journal', 'read');
  await pickCell(page, 'event-pick-thing', [9, 3], 'story-event-dialog');
  await flagOn(page, 'read_research_journal');
  await message(page, 'The last page has been torn out.');
  await doneEvent(page, 'E3b Research journal');

  await newEvent(page, 'E4 Maintenance ambush', 'enter');
  await pickArea(page, 'event-pick-area', [27, 35], [39, 39], 'story-event-dialog');
  for (const s of [
    [30, 37],
    [33, 36],
    [36, 38],
  ] as Spot[])
    await pickCell(page, `event-action-${await action(page, 'show')}-thing`, s, 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:zombie_idle');
  await doneEvent(page, 'E4 Maintenance ambush');

  // B1.
  await floor(page, F.B1);
  await newEvent(page, 'E5 Containment alarm', 'enter');
  await pickArea(page, 'event-pick-area', [36, 19], [46, 23], 'story-event-dialog');
  {
    const i = await action(page, 'door');
    await pickCell(page, `event-action-${i}-door`, [44, 24], 'story-event-dialog');
    await page.getByTestId(`event-action-${i}`).getByRole('radio', { name: 'Close' }).click();
  }
  for (const s of [
    [38, 21],
    [36, 22],
    [40, 20],
  ] as Spot[])
    await pickCell(page, `event-action-${await action(page, 'show')}-thing`, s, 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'music')}-music`).selectOption({ label: TUNES.alarm });
  await message(page, 'ALARM: CONTAINMENT FAILURE ON LEVEL B1. DECONTAMINATION SEALED.');
  await doneEvent(page, 'E5 Containment alarm');

  await newEvent(page, 'E6 Generator restores power', 'use');
  await pickCell(page, 'event-pick-thing', [13, 30], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:lever');
  {
    // The owner wants the lights up; the slider's words say "% dark", so a low number reads as "bright" (ACC-9 check).
    const i = await action(page, 'light');
    await light(page, page.getByTestId(`event-action-${i}`), `event-action-${i}-light`, 15);
  }
  {
    const i = await action(page, 'door');
    await pickOn(page, `event-action-${i}-door`, F.B2, [20, 18], 'story-event-dialog');
    say(`generator event's door: ${(await page.getByTestId(`event-action-${i}`).innerText()).replace(/\s+/g, ' ')}`);
  }
  await message(page, 'POWER RESTORED. ELEVATOR CONTROL ONLINE ON LEVEL B2.');
  await doneEvent(page, 'E6 Generator restores power');

  // B2.
  await floor(page, F.B2);
  await newEvent(page, 'E7 Generator chamber', 'enter');
  await pickArea(page, 'event-pick-area', [1, 9], [19, 27], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'music')}-music`).selectOption({ label: TUNES.alarm });
  await message(page, 'SPECIMEN 09-B — CONTAINMENT FAILED.');
  await doneEvent(page, 'E7 Generator chamber');

  await newEvent(page, 'E8 Specimen 09-B defeated', 'kill');
  await pickCell(page, 'event-pick-thing', [10, 15], 'story-event-dialog');
  {
    const i = await action(page, 'door');
    await pickCell(page, `event-action-${i}-door`, [40, 20], 'story-event-dialog');
  }
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:secret');
  await message(page, 'SPECIMEN 09-B TERMINATED. The deepest elevator is unlocked.');
  await doneEvent(page, 'E8 Specimen 09-B defeated');

  await newEvent(page, 'E9 Reaching the deepest elevator', 'finish');
  await message(page, 'MISSION 02 COMPLETE');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Mission 02 ending' });
  await doneEvent(page, 'E9 Reaching the deepest elevator');
  await openTab(page, 'story');
  await shot(page, 'b07-18-events');

  // ---- Objectives (Game settings → HUD) for this map, in order, plus two side objectives.
  await openGameSettings(page, 'HUD');
  await expect(page.getByTestId('gs-objectives')).toBeVisible();
  say(`HUD objectives section says: ${(await page.getByTestId('gs-objectives').innerText()).replace(/\s+/g, ' ').slice(0, 200)}`);
  const objectives: { text: string; goal: string; event?: string; thing?: RegExp; flag?: string; optional?: boolean }[] = [
    { text: 'Find out where the signal comes from', goal: 'flag', flag: 'SIGNAL_DISCOVERED' },
    { text: 'Take the RESEARCH KEYCARD — LEVEL 2', goal: 'take', thing: /Blue key/ },
    { text: 'Restore power in the generator room', goal: 'event', event: 'E6 Generator restores power' },
    { text: 'Defeat SPECIMEN 09-B', goal: 'kill', thing: /SPECIMEN 09-B|brute/i },
    { text: 'Take the deepest elevator down', goal: 'exit' },
    { text: 'Optional: read the research journal', goal: 'read', thing: /9,3$/, optional: true },
    { text: 'Optional: take the spare SECURITY KEYCARD — LEVEL 1', goal: 'take', thing: /Red key/, optional: true },
  ];
  const before = await page.locator('[data-testid^="gs-objective-text-"]').count();
  expect(before, 'Mission 02 starts with no objectives (they are per map)').toBe(0);
  for (const [i, o] of objectives.entries()) {
    await page.getByTestId('gs-objective-add').click();
    await page.getByTestId(`gs-objective-text-${i}`).fill(o.text);
    await page.getByTestId(`gs-objective-goal-${i}`).selectOption(o.goal);
    if (o.event) await page.getByTestId(`gs-objective-event-${i}`).selectOption({ label: o.event });
    if (o.flag) await commit(page, `gs-objective-flag-${i}`, o.flag);
    if (o.thing) {
      const pick = page.getByTestId(`gs-objective-thing-${i}`);
      const opts = await pick.locator('option').allInnerTexts();
      say(`objective ${i + 1} object choices: ${JSON.stringify(opts)}`);
      const want = opts.find((t) => o.thing!.test(t));
      expect(want, `objective ${i + 1} object`).toBeTruthy();
      await pick.selectOption({ label: want! });
    }
    if (o.optional) await setToggle(page, `gs-objective-optional-${i}`, true);
  }
  await setToggle(page, 'gs-objectives-chain', true);
  await shot(page.getByTestId('game-settings'), 'b07-19-objectives');
  await page.getByTestId('game-settings-done').click();

  // ---- Read-only summary, problems, save, backup.
  const sum = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const l = window.sfm.getLevel()!;
    return {
      map: l.name,
      speakers: p.story.speakers.map((s) => s.name),
      dialogues: p.story.dialogues.map((d) => `${d.name}: ${d.lines.length} lines, ${d.lines.reduce((n, x) => n + x.choices.length, 0)} choices`),
      documents: p.story.documents.map((d) => d.title),
      sequences: p.story.sequences.map((s) => `${s.name}: ${s.slides.length} slides`),
      events: l.story.events.map((e) => `${e.name} [${e.trigger.kind}] ${e.actions.map((a) => a.do).join('+')}`),
      cutscenes: l.story.cutscenes.map((c) => `${c.name}: ${c.steps.map((s) => s.do).join(',')}`),
      objectives: (l.story.objectives ?? []).map((o) => `${o.text} (${o.goal}${o.flag ? ` flag "${o.flag}"` : ''}${o.optional ? ', side' : ''})`),
      chain: l.story.chain,
      m01objectives: (p.levels.find((x) => x.name.startsWith('M01'))?.story.objectives ?? []).length,
    };
  });
  say(`story now: ${JSON.stringify(sum)}`);
  const problems = await serious(page);
  say(`problems: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'b07-20-problems');
  await save(page);
  await backup(page, 'signal-below-07-m02-story.sfm');
  say(`console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
