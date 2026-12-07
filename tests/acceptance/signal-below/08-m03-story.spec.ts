/**
 * THE SIGNAL BELOW, phase B, part 7 (3 of 3): MISSION 03's story: a new speaker (THE SOURCE), the radio at the start,
 * the FINAL DECISION dialogue (a line only if SIGNAL_DISCOVERED is on, a line only if Mission 02's researcher was asked
 * about the signal, three choices that each turn a flag on), cutscenes (arrival, "YOU WERE NEVER SUPPOSED TO FIND THIS
 * PLACE." showing the hidden boss, the boss's fall, three endings), events (start, corridor, the monitoring room, the
 * final terminal, the chamber, the boss's death opens the reactor chamber, the control platform starts the decision,
 * one event per ending flag: A and B play their ending and finish the map, C opens the exit route and the final
 * elevator plays its ending), objectives, and the map's ending story (AFTERMATH). Events have no conditions, so the
 * branching goes through the choices' flags and "When a flag turns on" events.
 * Opens the backup of 08b; ends with Save and a backup: .agents/acceptance/signal-below-08-m03-story.sfm.
 * Read-only checks: sfm.getLevel / getProject / problems.
 */
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import {
  action,
  at,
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
  speaker,
  step,
  tag,
  words,
  flagOn,
  type Spot,
} from './build';
import { BACKUPS, backup, clickCell, collectErrors, commit, dragCells, importBackup, openGameSettings, openTab, save, serious, setToggle, shot } from './helpers';
import { F } from './m03-plan';
import { MAPS } from './names';

const OPERATOR = 'RADIO OPERATOR';
const SOURCE = 'THE SOURCE';
const TUNES = { ambient: 'Lost Signal (yours)', alarm: 'Reactor Breach (yours)' };
const CHOICES = [
  { text: 'DESTROY THE SOURCE (overload the facility)', flag: 'ending_destroy' },
  { text: 'CONTAIN THE SOURCE (seal the chamber)', flag: 'ending_contain' },
  { text: 'LEAVE IT ALONE (escape)', flag: 'ending_leave' },
];

async function previewLines(page: Page): Promise<string[]> {
  const seen: string[] = [];
  for (let n = 0; n < 12; n++) {
    if ((await page.getByTestId('dialogue').count()) === 0) break;
    seen.push(await words(page));
    const choices = page.locator('[data-testid^="dialogue-choice-"]');
    const k = await choices.count();
    if (k) {
      seen.push(`[${k} choices: ${(await choices.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).join(' / ')}]`);
      await page.getByTestId('dialogue-choice-0').click();
    } else await page.getByTestId('dialogue-next').click();
  }
  return seen;
}

test('part 7: MISSION 03 story: the decision, cutscenes, endings, events, objectives', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  tag('08c');
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-08-m03-things.sfm'));
  await openMap(page, MAPS[2]);

  // ---- The Problems tab's note from 08b: "A hell knight on Deep facility is 8.2 steps tall, but its room is only 8 steps
  // high … raise the ceiling in the right panel". Select tool, drag over the security room, Ceiling height 10.
  await floor(page, F.F2);
  await page.locator('[data-tool="select"]').click();
  {
    // A drag that starts on an object moves it, so start from a corner with nothing on it (read-only check).
    const pairs: [Spot, Spot][] = [
      [[35, 5], [46, 17]],
      [[46, 5], [35, 17]],
      [[35, 17], [46, 5]],
      [[46, 17], [35, 5]],
      [[35, 6], [46, 17]],
      [[36, 5], [46, 17]],
    ];
    let pick: [Spot, Spot] | null = null;
    for (const pr of pairs) if ((await at(page, pr[0])).length === 0) {
      pick = pr;
      break;
    }
    say(`security room selection dragged from ${JSON.stringify(pick?.[0])} to ${JSON.stringify(pick?.[1])}`);
    expect(pick).toBeTruthy();
    await dragCells(page, pick![0], pick![1]);
  }
  const ch = page.getByTestId('prop-ceiling-height').locator('input');
  say(`security room selected: Ceiling height box shows "${await ch.inputValue()}"`);
  await ch.fill('10');
  await ch.press('Enter');
  await page.keyboard.press('Escape');
  const tall = await page.evaluate(() => window.sfm.problems().filter((p) => /tall/.test(p.message)).map((p) => p.message));
  say(`after raising the security room's ceiling: "too tall" notes ${JSON.stringify(tall)}; cell 40,10 → ${JSON.stringify(await page.evaluate(() => window.sfm.getCell(40, 10)))}`);
  expect(tall).toEqual([]);

  // ---- 08b's Problems tab: "Solid objects stand in the way: … the deco_rock at (23, 37), the deco_rock at (27, 33) …".
  // The Cave style lined the underground corridor's edges with solid rocks and bones, some right in front of the doors
  // cut afterwards. Clear them as an owner would: Select tool, click one, Delete.
  const before = await page.evaluate(() => window.sfm.problems().filter((p) => /stand in the way/.test(p.message)).map((p) => p.message));
  say(`before clearing: ${JSON.stringify(before)}`);
  const rubble = await page.evaluate(() => {
    const f = window.sfm.getLevel()!.floors[1];
    const solid = new Set(window.sfm.props().filter((p) => p.solid).map((p) => p.id));
    return f.things
      .filter((t) => t.type === 'decoration' && t.x > 22 && t.x < 47 && t.y > 32 && t.y < 38 && (t.props.solid === true || (t.props.solid !== false && solid.has(String(t.props.art)))))
      .map((t) => ({ x: Math.floor(t.x), y: Math.floor(t.y), art: String(t.props.art) }));
  });
  say(`solid decorations in the underground corridor (read-only): ${JSON.stringify(rubble)}`);
  for (const r of rubble) {
    await clickCell(page, r.x, r.y);
    await page.keyboard.press('Delete');
    await page.waitForTimeout(80);
  }
  const after = await page.evaluate(() => window.sfm.problems().filter((p) => /stand in the way/.test(p.message)).map((p) => p.message));
  const left = await page.evaluate(() => window.sfm.getLevel()!.floors[1].things.filter((t) => t.type === 'decoration' && t.x > 22 && t.x < 47 && t.y > 32 && t.y < 38).map((t) => `${t.props.art}@${Math.floor(t.x)},${Math.floor(t.y)}`));
  say(`after Delete on each: "stand in the way" problems ${JSON.stringify(after)}; decorations left in the corridor ${JSON.stringify(left)}`);
  await shot(page, 'b08-10b-corridor-cleared');
  // The security room's style put a solid chair right in front of the door from the research archive (37, 18): the
  // FINAL ACCESS card would be out of reach (the first 08c run's Problems tab: "Solid objects stand in the way").
  {
    const chair = await at(page, [37, 17]);
    say(`in front of the security room door (37,17): ${JSON.stringify(chair.map((t) => `${t.type}:${t.props.art} solid ${t.props.solid}`))}`);
    await clickCell(page, 37, 17);
    await page.keyboard.press('Delete');
    say(`after Delete: ${JSON.stringify((await at(page, [37, 17])).map((t) => `${t.type}:${t.props.art}`))}`);
  }

  await openTab(page, 'story');
  say(`Story tab: ${await page.getByTestId('story-where').innerText()}`);

  // ---- A new speaker and the dialogues.
  await speaker(page, SOURCE, '#c46bff', false);
  await newDialogue(page, 'Static');
  await line(page, 0, OPERATOR, "…can you hear me? The signal is louder down there. If it talks to you, don't answer it.");
  await page.getByTestId('dlg-line-0-next').selectOption('end');
  await page.getByTestId('story-dialogue-done').click();

  await newDialogue(page, 'FINAL DECISION');
  await line(page, 0, SOURCE, 'You came all this way to listen.');
  await line(page, 1, SOURCE, 'You heard me on the floors above. You knew what this place had become, and you came down anyway.');
  await line(page, 2, OPERATOR, 'Hale told you the truth: the facility was never receiving. End it, any way you can.');
  await line(page, 3, OPERATOR, 'This is the control platform. Whatever you choose, choose now.');
  await lineIfFlag(page, 1, 'SIGNAL_DISCOVERED');
  await lineIfFlag(page, 2, 'asked_about_signal');
  for (const [j, c] of CHOICES.entries()) {
    await page.getByTestId('dlg-line-3-add-choice').click();
    const id = `dlg-line-3-choice-${j}`;
    await commit(page, `${id}-text`, c.text);
    await page.getByTestId(`${id}-set-add`).click();
    await commit(page, `${id}-set-0`, c.flag);
  }
  await shot(page.getByTestId('story-dialogue-dialog'), 'b08-11-dlg-final-decision');
  await page.getByTestId('story-dialogue-preview').click();
  const preview = await previewLines(page);
  say(`FINAL DECISION preview (flags start off) → ${JSON.stringify(preview)}`);
  expect(preview.join(' ')).toContain('3 choices');
  expect(preview.join(' ')).not.toContain('Hale told you');
  await page.getByTestId('story-dialogue-done').click();
  const fd = await page.evaluate(() => {
    const d = window.sfm.getProject()!.story.dialogues.find((x) => x.name === 'FINAL DECISION');
    return d?.lines.map((l) => ({ text: l.text.slice(0, 30), when: l.when, choices: l.choices.map((c) => ({ text: c.text, set: c.set, goto: c.goto })) }));
  });
  say(`FINAL DECISION (read-only) → ${JSON.stringify(fd)}`);

  // ---- The map's ending story (plays after every ending).
  await page.getByTestId('story-seqs-new').click();
  await expect(page.getByTestId('story-seq-dialog')).toBeVisible();
  await commit(page, 'seq-name', 'AFTERMATH');
  await page.getByTestId('seq-advance').getByRole('radio', { name: 'By itself', exact: true }).click();
  await commit(page, 'slide-title-0', 'FACILITY 09');
  await commit(page, 'slide-text-0', 'Case file closed. Whatever you chose down there, the signal has stopped. For now.');
  await page.getByTestId('story-seq-done').click();
  await page.getByTestId('story-map-outro').selectOption({ label: 'AFTERMATH' });
  say(`map ending set to: ${await page.getByTestId('story-map-outro').locator('option:checked').innerText()}`);

  // ---- Cutscenes.
  await floor(page, F.F1);
  await newCutscene(page, 'Into the deep');
  await fade(page, true, 0);
  await camera(page, [40, 45], 'North', 0);
  await fade(page, false, 2);
  await caption(page, 'MISSION 03 — THE SOURCE', 3);
  await caption(page, 'FACILITY 09 · LOWER ACCESS', 2);
  await cutDialogue(page, 'Static');
  await doneCutscene(page, 'Into the deep');

  await floor(page, F.F3);
  await newCutscene(page, 'Never supposed to find this place');
  await camera(page, [12, 24], 'South', 1);
  for (const [dark, wait] of [
    [0, 0.3],
    [80, 0.2],
    [0, 0.4],
  ] as const) {
    await cutLight(page, dark);
    await cutWait(page, wait);
  }
  await cutSound(page, 'game:teleport');
  await caption(page, 'YOU WERE NEVER SUPPOSED TO FIND THIS PLACE.', 3);
  {
    const card = await step(page, 'show');
    await pickCell(page, `${await card.getAttribute('data-testid')}-thing`, [12, 36], 'story-cutscene-dialog');
    say(`chamber cutscene "show" step: ${(await card.innerText()).replace(/\s+/g, ' ')}`);
  }
  {
    const card = await step(page, 'music');
    await page.getByTestId(`${await card.getAttribute('data-testid')}-music`).selectOption({ label: TUNES.alarm });
  }
  await cutWait(page, 1);
  await doneCutscene(page, 'Never supposed to find this place');

  await newCutscene(page, 'The source falls');
  await cutSound(page, 'game:explosion');
  await caption(page, 'THE SOURCE — SILENCED.', 2);
  await cutLight(page, 40);
  await doneCutscene(page, 'The source falls');

  await newCutscene(page, 'Ending A — Destroy');
  for (const [dark, wait] of [
    [0, 0.2],
    [90, 0.2],
    [0, 0.2],
    [90, 0.3],
  ] as const) {
    await cutLight(page, dark);
    await cutWait(page, wait);
  }
  await cutSound(page, 'game:explosion');
  await caption(page, 'OVERLOAD SEQUENCE INITIATED.', 2);
  await cutSound(page, 'game:explosion');
  await fade(page, true, 2);
  await caption(page, 'CONNECTION TERMINATED.', 3);
  await doneCutscene(page, 'Ending A — Destroy');

  await newCutscene(page, 'Ending B — Contain');
  await cutSound(page, 'game:lift');
  await caption(page, 'CHAMBER SEALED.', 2);
  await cutLight(page, 5);
  await fade(page, true, 2);
  await caption(page, 'FACILITY 09 — STATUS: SILENT.', 3);
  await doneCutscene(page, 'Ending B — Contain');

  await newCutscene(page, 'Ending C — Leave');
  await camera(page, [41, 46], 'North', 1);
  await cutSound(page, 'game:lift');
  await caption(page, 'YOU ESCAPED.', 2);
  await fade(page, true, 2);
  await caption(page, 'OTHER SIGNALS DETECTED.', 3);
  await fade(page, false, 1);
  await doneCutscene(page, 'Ending C — Leave');

  // ---- Events. F1.
  await floor(page, F.F1);
  await newEvent(page, 'E0 Arrival', 'start');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Into the deep' });
  await doneEvent(page, 'E0 Arrival');

  await newEvent(page, 'E1 Security corridor', 'enter');
  await pickArea(page, 'event-pick-area', [23, 33], [45, 37], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'music')}-music`).selectOption({ label: TUNES.ambient });
  await message(page, 'OBJECTIVE: Get through the restricted access door. It needs a Level 2 card.');
  await doneEvent(page, 'E1 Security corridor');

  // F2.
  await floor(page, F.F2);
  await newEvent(page, 'E2 Signal monitoring room', 'enter');
  await pickArea(page, 'event-pick-area', [41, 19], [46, 31], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'sound')}-sound`).selectOption('game:zap');
  await message(page, 'THE SIGNAL IS EVERYWHERE NOW.');
  await doneEvent(page, 'E2 Signal monitoring room');

  await newEvent(page, 'E3 Final terminal', 'read');
  await pickCell(page, 'event-pick-thing', [44, 25], 'story-event-dialog');
  await flagOn(page, 'final_terminal_read');
  await message(page, 'The screen keeps repeating it.');
  await doneEvent(page, 'E3 Final terminal');

  // F3.
  await floor(page, F.F3);
  await newEvent(page, 'E4 The source chamber', 'enter');
  await pickArea(page, 'event-pick-area', [3, 21], [21, 27], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Never supposed to find this place' });
  await doneEvent(page, 'E4 The source chamber');

  await newEvent(page, 'E5 THE SOURCE defeated', 'kill');
  await pickCell(page, 'event-pick-thing', [12, 36], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'The source falls' });
  {
    const i = await action(page, 'door');
    await pickCell(page, `event-action-${i}-door`, [22, 31], 'story-event-dialog');
  }
  await message(page, 'The way to the reactor chamber is open.');
  await doneEvent(page, 'E5 THE SOURCE defeated');

  await newEvent(page, 'E6 Control platform', 'enter');
  await pickArea(page, 'event-pick-area', [35, 25], [45, 33], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'dialogue')}-dialogue`).selectOption({ label: 'FINAL DECISION' });
  await doneEvent(page, 'E6 Control platform');

  for (const [name, flag, cut] of [
    ['E7 Ending A: destroy', 'ending_destroy', 'Ending A — Destroy'],
    ['E8 Ending B: contain', 'ending_contain', 'Ending B — Contain'],
  ] as const) {
    await newEvent(page, name, 'flag');
    await commit(page, 'event-flag', flag);
    await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: cut });
    await action(page, 'end');
    await doneEvent(page, name);
  }
  await newEvent(page, 'E9 Ending C: leave it alone', 'flag');
  await commit(page, 'event-flag', 'ending_leave');
  {
    const i = await action(page, 'door');
    await pickCell(page, `event-action-${i}-door`, [40, 34], 'story-event-dialog');
  }
  await message(page, "Get to the final elevator. Don't look back.");
  await doneEvent(page, 'E9 Ending C: leave it alone');

  await newEvent(page, 'E10 The final elevator', 'enter');
  await pickArea(page, 'event-pick-area', [37, 41], [45, 43], 'story-event-dialog');
  await page.getByTestId(`event-action-${await action(page, 'cutscene')}-cut`).selectOption({ label: 'Ending C — Leave' });
  await doneEvent(page, 'E10 The final elevator');
  await openTab(page, 'story');
  await shot(page, 'b08-12-events');

  // ---- Objectives for this map.
  await openGameSettings(page, 'HUD');
  await expect(page.getByTestId('gs-objectives')).toBeVisible();
  const objectives: { text: string; goal: string; event?: string; thing?: RegExp; optional?: boolean }[] = [
    { text: 'Find a Level 2 card for the restricted access door', goal: 'take', thing: /Blue key/ },
    { text: 'Find the FINAL ACCESS card', goal: 'take', thing: /Yellow key/ },
    { text: 'Reach the source', goal: 'event', event: 'E4 The source chamber' },
    { text: 'Destroy THE SOURCE', goal: 'kill', thing: /^(THE SOURCE \(|Living reactor)/ },
    { text: 'Make the final decision', goal: 'event', event: 'E6 Control platform' },
    { text: 'Optional: read the FINAL TERMINAL MESSAGE', goal: 'read', thing: /44,25$/, optional: true },
  ];
  expect(await page.locator('[data-testid^="gs-objective-text-"]').count(), 'Mission 03 starts with no objectives').toBe(0);
  for (const [i, o] of objectives.entries()) {
    await page.getByTestId('gs-objective-add').click();
    await page.getByTestId(`gs-objective-text-${i}`).fill(o.text);
    await page.getByTestId(`gs-objective-goal-${i}`).selectOption(o.goal);
    if (o.event) await page.getByTestId(`gs-objective-event-${i}`).selectOption({ label: o.event });
    if (o.thing) {
      const pick = page.getByTestId(`gs-objective-thing-${i}`);
      const opts = await pick.locator('option').allInnerTexts();
      const want = opts.find((t) => o.thing!.test(t));
      say(`objective ${i + 1}: ${opts.length} object choices; picked "${want}"`);
      expect(want, `objective ${i + 1} object`).toBeTruthy();
      await pick.selectOption({ label: want! });
    }
    if (o.optional) await setToggle(page, `gs-objective-optional-${i}`, true);
  }
  await setToggle(page, 'gs-objectives-chain', true);
  await shot(page.getByTestId('game-settings'), 'b08-13-objectives');
  await page.getByTestId('game-settings-done').click();

  const sum = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const l = window.sfm.getLevel()!;
    return {
      map: l.name,
      speakers: p.story.speakers.map((s) => s.name),
      dialogues: p.story.dialogues.map((d) => `${d.name}: ${d.lines.length} lines, ${d.lines.reduce((n, x) => n + x.choices.length, 0)} choices`),
      documents: p.story.documents.length,
      sequences: p.story.sequences.map((s) => `${s.name}: ${s.slides.length} slides`),
      outro: l.story.outro,
      events: l.story.events.map((e) => `${e.name} [${e.trigger.kind}${e.trigger.flag ? ` ${e.trigger.flag}` : ''}] ${e.actions.map((a) => a.do).join('+')}`),
      cutscenes: l.story.cutscenes.map((c) => `${c.name}: ${c.steps.map((s) => s.do).join(',')}`),
      objectives: (l.story.objectives ?? []).map((o) => `${o.text} (${o.goal}${o.optional ? ', side' : ''})`),
      chain: l.story.chain,
    };
  });
  say(`story now: ${JSON.stringify(sum)}`);
  const problems = await serious(page);
  say(`problems: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'b08-14-problems');
  await save(page);
  await backup(page, 'signal-below-08-m03-story.sfm');
  say(`console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
