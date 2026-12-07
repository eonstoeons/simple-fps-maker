/**
 * Story per map and per episode, as the owner sees it in the editor (STY-43, STY-35):
 * - the Story tab says which map it shows ("Story for", with the map's place in its campaign) and can switch maps;
 * - an event's ⋯ menu moves or copies it to another map, warning first when it refers to things that map lacks;
 * - dialogues and documents say which maps use them ("Used on"), with a "This map / All" filter;
 * - "Plays in" makes a dialogue only for one episode: in another it does not start (in Playtest);
 * - Copy episode copies its maps; Delete episode asks first and leaves no "go to" pointing at it.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors, openTab } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/story-maps';
const shot = (page: Page, name: string) => page.screenshot({ path: `${SHOTS}/story-maps-${name}.png` });

interface Ids {
  reception: string;
  lab: string;
  docks: string;
  e1: string;
  e2: string;
  lobby: string;
  bell: string;
  talk: string;
  note: string;
  gun: string;
}

/** Reception and Lab in "The Signal", Docks in "Below", the campaign "Story Run". */
async function setUp(page: Page): Promise<Ids> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  const ids = await page.evaluate(async () => {
    const sfm = window.sfm;
    await sfm.newProject('Story Run', 'empty');
    const room = () => {
      sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
      sfm.placePlayerStart(6, 8, 0);
      sfm.placeThing(20, 8, 'exit');
      return sfm.getLevel()!.id;
    };
    const reception = room();
    const gun = sfm.placeThing(12, 6, 'weapon_shotgun', { props: { hidden: true } })!;
    const note = sfm.story.addDocument('Night log', { text: 'Nobody came in.' });
    sfm.placeThing(9, 11, 'document', { props: { doc: note } });
    const floor = sfm.floors()[0].id;
    const lobby = sfm.story.addEvent('Lobby', { kind: 'enter', area: { floor, x: 10, y: 5, w: 1, h: 7 } }, [
      { do: 'message', text: 'The lights flicker.' },
      { do: 'show', thing: gun },
    ]);
    const bell = sfm.story.addEvent('Bell', { kind: 'time', seconds: 5 }, [{ do: 'message', text: 'A bell rings.' }]);
    sfm.addMap('empty', 'Lab');
    const lab = room();
    const talk = sfm.addDialogue('Iris talks');
    sfm.addLine(talk, 'The lift goes down to the docks.');
    sfm.placeThing(9, 8, 'npc', { props: { name: 'Dr. Iris', dialogue: talk } });
    sfm.addMap('empty', 'Docks');
    const docks = room();
    const e1 = sfm.story.addEpisode('The Signal', [reception, lab]);
    const e2 = sfm.story.addEpisode('Below', [docks]);
    sfm.story.addCampaign('Story Run', [e1, e2]);
    sfm.switchMap(reception);
    return { reception, lab, docks, e1, e2, lobby, bell, talk, note, gun };
  });
  await expect(page.getByTestId('editor')).toBeVisible();
  // Map 1 is called Reception (double-click its name).
  await openTab(page, 'maps');
  await page.getByTestId('map-row').first().dblclick();
  await page.getByTestId('prompt-dialog').locator('input').fill('Reception');
  await page.getByTestId('prompt-ok').click();
  await expect(page.getByTestId('map-row').first()).toContainText('Reception');
  return ids;
}

const events = (page: Page, level: string) =>
  page.evaluate(
    (id) =>
      window.sfm
        .getProject()!
        .levels.find((l) => l.id === id)!
        .story.events.map((e) => e.name),
    level,
  );

test('the Story tab: which map it shows, switching maps, moving and copying an event, "Used on" and the filter', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await setUp(page);
  await openTab(page, 'story');

  // Which map: Reception, map 1 of 2 of "The Signal" in the campaign. Only its events are listed.
  await expect(page.getByTestId('story-map-pick')).toHaveValue(ids.reception);
  await expect(page.getByTestId('story-where')).toContainText('Reception (Story Run › The Signal › map 1 of 2)');
  await expect(page.getByTestId('story-events')).toContainText('Lobby');
  await expect(page.getByTestId('story-events')).toContainText('Bell');
  await shot(page, 'reception');

  // Switch to the Lab there: the editor is on the Lab, and the list is the Lab's (none yet).
  await page.getByTestId('story-map-pick').selectOption({ label: 'Lab' });
  await expect(page.getByTestId('story-where')).toContainText('Lab (Story Run › The Signal › map 2 of 2)');
  expect(await page.evaluate(() => window.sfm.getLevel()!.name)).toBe('Lab');
  await expect(page.getByTestId('story-events')).not.toContainText('Lobby');
  // A new event goes on the map shown.
  await page.getByTestId('story-events-new').click();
  await page.getByTestId('story-event-done').click();
  expect((await events(page, ids.lab)).length).toBe(1);
  expect(await events(page, ids.reception)).toEqual(['Lobby', 'Bell']);

  // "Used on": the dialogue is used on the Lab (Dr. Iris), the document on Reception.
  await expect(page.getByTestId(`story-dialogues-used-${ids.talk}`)).toHaveText('Used on: Lab');
  await expect(page.getByTestId(`story-docs-used-${ids.note}`)).toHaveText('Used on: Reception');
  // "This map" on the Lab: the Lab's dialogue, not Reception's document.
  await page.getByTestId('story-filter').getByRole('radio', { name: 'This map' }).click();
  await expect(page.getByTestId(`story-dialogues-open-${ids.talk}`)).toBeVisible();
  await expect(page.getByTestId(`story-docs-open-${ids.note}`)).toHaveCount(0);
  await shot(page, 'lab-this-map');
  await page.getByTestId('story-filter').getByRole('radio', { name: 'All' }).click();
  await expect(page.getByTestId(`story-docs-open-${ids.note}`)).toBeVisible();

  // Back to Reception. "Copy to map: Docks" on Lobby: it shows the shotgun, which the Docks do not have; it says so first.
  await page.getByTestId('story-map-pick').selectOption({ label: 'Reception' });
  await page.getByTestId(`story-events-more-${ids.lobby}`).click();
  await page.getByRole('menuitem', { name: 'Copy to map: Docks' }).click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('the object it shows (Shotgun)');
  await page.waitForTimeout(400);
  await shot(page, 'copy-warning');
  await page.getByTestId('confirm-ok').click();
  expect(await events(page, ids.reception)).toEqual(['Lobby', 'Bell']);
  expect(await events(page, ids.docks)).toEqual(['Lobby']);
  const copy = await page.evaluate((id) => window.sfm.getProject()!.levels.find((l) => l.id === id)!.story.events[0], ids.docks);
  expect(copy.id).not.toBe(ids.lobby);
  expect(copy.actions).toEqual([
    { do: 'message', text: 'The lights flicker.' },
    { do: 'show', thing: '' },
  ]);
  const docksFloor = await page.evaluate((id) => window.sfm.getProject()!.levels.find((l) => l.id === id)!.floors[0].id, ids.docks);
  expect(copy.trigger.area).toEqual({ floor: docksFloor, x: 10, y: 5, w: 1, h: 7 });

  // "Move to map: Lab" on Bell: nothing missing there, so no question; it leaves Reception.
  await page.getByTestId(`story-events-more-${ids.bell}`).click();
  await page.getByRole('menuitem', { name: 'Move to map: Lab' }).click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  expect(await events(page, ids.reception)).toEqual(['Lobby']);
  expect((await events(page, ids.lab)).slice(-1)).toEqual(['Bell']);
  await expect(page.getByTestId('story-events')).not.toContainText('Bell');
  // Undo puts it back.
  await page.keyboard.press('Control+z');
  expect(await events(page, ids.reception)).toEqual(['Lobby', 'Bell']);
  expect(errors).toEqual([]);
});

test('"Plays in": a dialogue only for episode 2 does not start in episode 1 (Playtest), and the map check says so', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await setUp(page);
  await page.evaluate((id) => window.sfm.switchMap(id), ids.lab);
  await openTab(page, 'story');
  await page.getByTestId(`story-dialogues-open-${ids.talk}`).click();
  await page.getByTestId('dialogue-scope').selectOption({ label: 'Only in Below' });
  await page.getByTestId('story-dialogue-done').click();
  expect(await page.evaluate((id) => window.sfm.dialogues().find((d) => d.id === id)!.scope, ids.talk)).toEqual({ episode: ids.e2 });
  const warn = await page.evaluate((id) => window.sfm.problems().find((p) => p.id === `story-other-episode:${id}`)?.message, ids.talk);
  expect(warn).toBe('The dialogue "Iris talks" plays only in the episode "Below", and "Lab" is in "The Signal": here it does not start.');

  // Play the Lab (map 2 of episode 1: straight in), walk up to Dr. Iris and press E: she has nothing to say.
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 15_000 }).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(8.3, 8.5);
    window.sfm.play.face(0);
  });
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Dr. Iris');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('play-message')).toContainText('Dr. Iris has nothing to say.');
  await expect(page.getByTestId('dialogue-text')).toHaveCount(0);
  await shot(page, 'not-in-this-episode');
  await page.keyboard.press('Escape');
  await page.getByTestId('play-exit').click();
  await expect(page.getByTestId('editor')).toBeVisible();

  // Shared again ("Every episode"): she talks.
  await page.getByTestId(`story-dialogues-open-${ids.talk}`).click();
  await page.getByTestId('dialogue-scope').selectOption({ label: 'Every episode (shared)' });
  await page.getByTestId('story-dialogue-done').click();
  expect(await page.evaluate((id) => 'scope' in window.sfm.dialogues().find((d) => d.id === id)!, ids.talk)).toBe(false);
  await page.getByTestId('play-button').click();
  await expect.poll(() => page.evaluate(() => window.sfm.play.state()?.frames ?? 0), { timeout: 15_000 }).toBeGreaterThan(2);
  await page.evaluate(() => {
    window.sfm.play.teleport(8.3, 8.5);
    window.sfm.play.face(0);
  });
  await expect(page.getByTestId('play-prompt')).toContainText('Talk to Dr. Iris');
  await page.keyboard.press('KeyE');
  await expect(page.getByTestId('dialogue-text')).toHaveText('The lift goes down to the docks.');
  expect(errors).toEqual([]);
});

test('Copy episode copies its maps; Delete episode asks first and leaves no "go to" pointing at it', async ({ page }) => {
  test.setTimeout(120_000);
  const errors = collectErrors(page);
  const ids = await setUp(page);
  // A "go to Below" on Reception.
  await page.evaluate((e2) => window.sfm.story.addEvent('Down', 'start', [{ do: 'goto', episode: e2 }]), ids.e2);
  await openTab(page, 'campaigns');

  // Copy "Below": a new episode with a copy of the Docks, not the Docks themselves.
  await page.getByRole('button', { name: 'Copy Below' }).click();
  const after = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    return { episodes: p.episodes.map((e) => ({ name: e.name, maps: e.levels.map((id) => p.levels.find((l) => l.id === id)!.name) })), maps: p.levels.length };
  });
  expect(after.episodes).toEqual([
    { name: 'The Signal', maps: ['Reception', 'Lab'] },
    { name: 'Below', maps: ['Docks'] },
    { name: 'Below 2', maps: ['Docks (Below 2)'] },
  ]);
  expect(after.maps).toBe(4);

  // Delete "Below": it is in the campaign and a "go to" leads there, so it asks first.
  await page.getByRole('button', { name: 'Delete Below', exact: true }).click();
  await expect(page.getByTestId('confirm-dialog')).toContainText('the campaign "Story Run"');
  await expect(page.getByTestId('confirm-dialog')).toContainText('1 "go to" action');
  await page.waitForTimeout(400);
  await shot(page, 'delete-episode');
  await page.getByTestId('confirm-ok').click();
  const left = await page.evaluate(() => {
    const p = window.sfm.getProject()!;
    const gotos = p.levels.flatMap((l) => l.story.events.flatMap((e) => e.actions)).filter((a) => a.do === 'goto');
    return { episodes: p.episodes.map((e) => e.name), campaign: p.campaigns[0].episodes.length, gotos, maps: p.levels.length };
  });
  expect(left.episodes).toEqual(['The Signal', 'Below 2']);
  expect(left.campaign).toBe(1);
  expect(left.gotos).toEqual([{ do: 'goto', episode: null, level: null, transition: null }]);
  expect(left.maps).toBe(4);
  expect(errors).toEqual([]);
});
