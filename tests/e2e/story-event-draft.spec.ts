/**
 * Owner (2026-12-07):
 * - "i test it by setting it for when an enemy is killed to display a message but theres no input box for what to type"
 * - "and when i try and change the event to change the darkness it doesnt save it"
 * The event window now shows the chosen action's box (or slider) at once; filling it in adds the action, no Add press needed.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

async function roomWithZombie(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Event draft', 'empty');
    sfm.createRoom(4, 4, 20, 10);
    sfm.placePlayerStart(6, 8, 0);
    sfm.placeThing(16, 8, 'enemy_zombie', { angle: 180, props: { health: 5 } });
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  await openTab(page, 'story');
}

const actions = (page: Page) => page.evaluate(() => window.sfm.getProject()!.levels[0].story.events[0]?.actions ?? []);

test('"An enemy is defeated" → the message box is there at once; typing adds the message, and Done keeps a half-typed one', async ({ page }) => {
  const errors = collectErrors(page);
  await roomWithZombie(page);
  await page.getByTestId('story-events-new').click();
  const dlg = page.getByTestId('story-event-dialog');
  await expect(dlg).toBeVisible();
  await dlg.getByTestId('event-trigger').selectOption('kill');
  const box = dlg.getByTestId('event-draft-text');
  await expect(box).toBeVisible();
  await box.fill('The first one is down.');
  await box.press('Enter');
  await expect(dlg.getByTestId('event-action-0-text')).toHaveValue('The first one is down.');
  await expect(dlg.getByTestId('event-draft-text')).toHaveValue('');
  // Typed, then straight to Done: kept as well.
  await dlg.getByTestId('event-draft-text').fill('Keep going.');
  await dlg.getByTestId('story-event-done').click();
  await expect(dlg).toBeHidden();
  expect(await actions(page)).toEqual([
    { do: 'message', text: 'The first one is down.' },
    { do: 'message', text: 'Keep going.' },
  ]);
  // In the game: killing the zombie shows the message.
  await page.keyboard.press('Shift+F5');
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 60_000 }).toBeGreaterThan(2);
  const dead = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.play.holdTime(true);
    sfm.play.give('shotgun');
    sfm.play.teleport(13.5, 8.5);
    sfm.play.face(0);
    for (let i = 0; i < 20; i++) {
      if (sfm.play.state()!.enemies.every((e) => e.health <= 0)) return true;
      sfm.play.fire(0.05);
      sfm.play.simulate({}, 0.5);
    }
    return false;
  });
  expect(dead).toBe(true);
  await page.evaluate(() => window.sfm.play.simulate({}, 0.3));
  await expect(page.getByTestId('play-message')).toContainText(/The first one is down\.|Keep going\./, { timeout: 10_000 });
  expect(errors).toEqual([]);
});

test('"Change the darkness" → the slider is there at once; letting it go adds one action at that darkness, and moving it later saves', async ({ page }) => {
  const errors = collectErrors(page);
  await roomWithZombie(page);
  await page.getByTestId('story-events-new').click();
  const dlg = page.getByTestId('story-event-dialog');
  await dlg.getByTestId('event-add-kind').selectOption('light');
  const draft = dlg.getByTestId('event-draft-light');
  await expect(draft).toBeVisible();
  // A real mouse drag: one action, not one per step of the drag.
  const b = (await draft.boundingBox())!;
  await page.mouse.move(b.x + b.width * 0.5, b.y + b.height / 2);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(b.x + b.width * (0.5 + i * 0.03), b.y + b.height / 2);
  await page.mouse.up();
  await expect.poll(async () => (await actions(page)).length).toBe(1);
  const first = (await actions(page))[0] as { do: string; level: number };
  expect(first.do).toBe('light');
  expect(first.level).toBeGreaterThan(70);
  // The added action's own slider: moving it changes the saved darkness.
  const own = dlg.getByTestId('event-action-0-light');
  await own.fill('25');
  await expect(dlg).toContainText('25% dark');
  await dlg.getByTestId('story-event-done').click();
  expect(await actions(page)).toEqual([{ do: 'light', level: 25 }]);
  // Reopen: still there.
  const id = await page.evaluate(() => window.sfm.getProject()!.levels[0].story.events[0].id);
  await page.getByTestId(`story-events-open-${id}`).click();
  await expect(page.getByTestId('event-action-0-light')).toHaveValue('25');
  expect(errors).toEqual([]);
});

test('pressing Add still works as before (one action of the chosen kind)', async ({ page }) => {
  await roomWithZombie(page);
  await page.getByTestId('story-events-new').click();
  const dlg = page.getByTestId('story-event-dialog');
  await dlg.getByTestId('event-add-kind').selectOption('message');
  await dlg.getByTestId('event-add-action').click();
  await expect(dlg.getByTestId('event-action-0-text')).toBeVisible();
  await dlg.getByTestId('event-add-kind').selectOption('light');
  await dlg.getByTestId('event-add-action').click();
  await expect(dlg.getByTestId('event-action-1-light')).toHaveValue('50');
  expect((await actions(page)).length).toBe(2);
});
