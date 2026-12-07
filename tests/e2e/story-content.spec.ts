/**
 * Story content: every kind of document in its own paper (letters, lab
 * reports, photographs, maps, scrolls, tablets, holograms…), audio logs and
 * radio messages read aloud through the voice system, codex and lore entries
 * in the journal, new sign templates, objective chains, the collectibles
 * counter and the end credits.
 */
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { collectErrors } from './helpers';

const SHOTS = process.env.SFM_SHOTS ?? 'test-results/story-content-shots';
mkdirSync(SHOTS, { recursive: true });

/** Every kind of document, with the paper it opens in. */
const DOCS = [
  { kind: 'note', style: 'paper', title: 'Back soon', text: 'Gone to get more fuel. Do not open the door.' },
  { kind: 'letter', style: 'paper', title: 'Dear Anna', text: 'The mine pays well, but the men are afraid of the lower tunnels.' },
  { kind: 'diary', style: 'aged', title: 'Day 3', text: 'The scratching came back tonight.' },
  { kind: 'journal', style: 'aged', title: 'Expedition journal', text: 'We reached the second camp at dusk.' },
  { kind: 'medical', style: 'medical', title: 'Patient 7', text: 'Fever, no pulse, still walking.' },
  { kind: 'research', style: 'typed', title: 'Study 12', text: 'The samples grow in the dark.' },
  { kind: 'classified', style: 'classified', title: 'Project Lantern', text: 'Eyes only.' },
  { kind: 'audio', style: 'typed', title: 'Confession', text: 'I opened the gate. It was me.' },
  { kind: 'newspaper', style: 'newspaper', title: 'TOWN EVACUATED', text: 'Residents told to leave by noon.' },
  { kind: 'computer', style: 'screen', title: 'MAIL 04', text: 'Reactor offline.' },
  { kind: 'military', style: 'military', title: 'After-action report', text: 'Squad 3 lost contact at 0300.' },
  { kind: 'security', style: 'security', title: 'Night log', text: 'Door 4 found open. Nobody badged in.' },
  { kind: 'incident', style: 'incident', title: 'Spill in lab B', text: 'Two hurt. Area sealed.' },
  { kind: 'personnel', style: 'personnel', title: 'Dr. H. Moreau', text: 'Clearance: level 4. Status: missing.' },
  { kind: 'briefing', style: 'briefing', title: 'Operation Lantern', text: 'Go in, find the core, get out.' },
  { kind: 'email', style: 'email', title: 'Re: the noises', text: 'It is just the pipes. Stop emailing me.' },
  { kind: 'radio', style: 'radio', title: 'Channel 9', text: 'Anyone out there? We are at the old mill.' },
  { kind: 'video', style: 'video', title: 'Lab tape 3', text: 'The subject stands up. It should not.' },
  { kind: 'footage', style: 'cctv', title: 'Camera 03', text: '02:14 — something crosses the hall.' },
  { kind: 'transcript', style: 'transcript', title: 'Interview 2', text: 'Q: What did you see? A: Teeth.' },
  { kind: 'photo', style: 'photo', title: 'Summer, 1987', text: 'The whole crew, before the dig.' },
  { kind: 'map', style: 'map', title: 'Lower levels', text: 'The vault is past the pump room.' },
  { kind: 'schematic', style: 'schematic', title: 'Pump 2', text: 'Valve A, valve B, then the main switch.' },
  { kind: 'blueprint', style: 'blueprint', title: 'Vault door', text: 'Three bolts, one wheel.' },
  { kind: 'lab', style: 'lab', title: 'Sample 44', text: 'Cell growth: three times normal.' },
  { kind: 'logbook', style: 'ledger', title: 'Ship log', text: 'Day 40. Still no wind.' },
  { kind: 'field', style: 'field', title: 'Field notes', text: 'Pottery shards, burnt bone, a coin.' },
  { kind: 'evidence', style: 'evidence', title: 'Exhibit C', text: 'One shoe, size 9, found by the well.' },
  { kind: 'scroll', style: 'scroll', title: 'The old law', text: 'None shall wake the sleeper.' },
  { kind: 'tablet', style: 'stone', title: 'The first kings', text: 'Here the old kings sleep.' },
  { kind: 'charter', style: 'charter', title: 'Town charter', text: 'Given this day, in the year of the flood.' },
  { kind: 'hologram', style: 'hologram', title: 'Captain Reyes', text: 'If you see this, the ship is lost.' },
  { kind: 'codex', style: 'codex', title: 'The Hollow Ones', text: 'They were miners once.' },
  { kind: 'fragment', style: 'torn', title: '…and then the lights', text: 'went out, and we heard it breathing.' },
] as const;

/** The new sign templates. */
const SIGNS = [
  { template: 'notice' },
  { template: 'poster' },
  { template: 'recruit' },
  { template: 'wanted' },
  { template: 'biohazard' },
  { template: 'radiation' },
  { template: 'voltage' },
  { template: 'quarantine' },
  { template: 'scrawl' },
  { template: 'plaque' },
  { template: 'street' },
  { template: 'stone' },
  { template: 'sector' },
] as const;

async function arena(page: Page, name: string): Promise<void> {
  await page.goto('/');
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible();
  await page.evaluate(async (name) => {
    const sfm = window.sfm;
    await sfm.newProject(name, 'empty');
    sfm.createRoom(4, 4, 20, 10, { roomHeight: 32 });
    sfm.placePlayerStart(6, 8, 0);
  }, name);
  await expect(page.getByTestId('editor')).toBeVisible();
}

test('every kind of document opens in its own paper; recordings are read aloud; the codex has its own list', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = collectErrors(page);
  await arena(page, 'Documents');
  // Two rows of documents to pick up: y 6 and y 11, x 6 to 22.
  const placed = await page.evaluate((docs) => {
    const sfm = window.sfm;
    return docs.map((d, i) => {
      const id = sfm.story.addDocument(d.title, { kind: d.kind, title: d.title, author: 'R. Vance', text: d.text });
      const x = 6 + (i % 17);
      const y = i < 17 ? 6 : 11;
      sfm.placeThing(x, y, 'document', { props: { doc: id } });
      return { id, x, y };
    });
  }, DOCS);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-status')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));

  for (const [i, d] of DOCS.entries()) {
    const at = placed[i];
    // Stand a step away, facing it.
    await page.evaluate(
      ([x, y, north]) => {
        const p = window.sfm.play;
        p.teleport(x + 0.5, north ? y + 1.8 : y - 0.8);
        p.face(north ? 270 : 90);
        p.simulate({}, 0.05);
        return p.use();
      },
      [at.x, at.y, at.y === 6] as const,
    );
    await expect(page.getByTestId('doc-reader'), d.kind).toBeVisible();
    await expect(page.getByTestId('doc-title')).toHaveText(d.title);
    await expect(page.locator(`.doc-sheet.doc-${d.style}`), d.kind).toBeVisible();
    await page.screenshot({ path: `${SHOTS}/doc-${String(i).padStart(2, '0')}-${d.kind}.png`, animations: 'disabled' });
    // Recordings without a sound file are read aloud by the device voice: radio ones with the radio sound.
    if (['audio', 'radio', 'video', 'footage', 'hologram'].includes(d.kind)) await expect(page.getByTestId('doc-voice')).toBeVisible();
    else await expect(page.getByTestId('doc-voice')).toBeHidden();
    await page.getByTestId('doc-close').click();
    await expect(page.getByTestId('doc-reader')).toBeHidden();
  }
  const voices = await page.evaluate(() => window.sfm.play.voices());
  expect(voices.find((v) => v.text.includes('old mill'))?.radio).toBe(true);
  expect(voices.find((v) => v.text.includes('I opened the gate'))?.radio).toBe(false);
  expect(voices.some((v) => v.text.includes('Captain') || v.text.includes('the ship is lost'))).toBe(true);
  expect(voices.some((v) => v.text.includes('Pottery'))).toBe(false);

  // The journal: documents in one list, codex and lore fragments in their own.
  await page.keyboard.press('j');
  await expect(page.getByTestId('journal')).toBeVisible();
  await expect(page.getByTestId('journal-codex')).toContainText('The Hollow Ones');
  await expect(page.getByTestId('journal-codex')).toContainText('and then the lights');
  await expect(page.getByTestId('journal-documents')).toContainText('Ship log');
  await expect(page.getByTestId('journal-documents')).not.toContainText('The Hollow Ones');
  await page.screenshot({ path: `${SHOTS}/journal-codex.png`, animations: 'disabled' });
  // A recording opened from the journal waits for Listen.
  const codexIds = placed.filter((_, i) => DOCS[i].kind === 'radio').map((p) => p.id);
  const before = (await page.evaluate(() => window.sfm.play.voices())).length;
  await page.getByTestId(`journal-item-${codexIds[0]}`).click();
  await expect(page.getByTestId('doc-voice')).toHaveText(/Listen/);
  expect((await page.evaluate(() => window.sfm.play.voices())).length).toBe(before);
  await page.getByTestId('doc-voice').click();
  expect((await page.evaluate(() => window.sfm.play.voices())).length).toBe(before + 1);
  await page.getByTestId('doc-close').click();
  await page.getByTestId('journal-close').click();
  expect(errors).toEqual([]);
});

test('new sign templates: notices, posters, hazard signs, plaques and carved stone', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Signs');
  await page.evaluate((signs) => {
    const sfm = window.sfm;
    // On the north wall, side by side.
    signs.forEach((s, i) => sfm.placeThing(5 + i, 5, 'sign', { angle: 270, props: { template: s.template } }));
  }, SIGNS);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-status')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  const s = await page.evaluate(() => window.sfm.play.state()!);
  expect(s.story.walls).toBe(SIGNS.length);
  for (const [x, name] of [
    [7, 'notices'],
    [12, 'hazards'],
    [16, 'plaques'],
  ] as const) {
    await page.evaluate((x) => {
      const p = window.sfm.play;
      p.teleport(x + 0.5, 9.5);
      p.face(270, 0.15);
      return p.simulate({}, 0.05);
    }, x);
    await page.screenshot({ path: `${SHOTS}/signs-${name}.png` });
  }
  expect(errors).toEqual([]);
});

test('an objective chain, the collectibles counter and the end credits', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Credits');
  const ids = await page.evaluate(() => {
    const sfm = window.sfm;
    const idol = sfm.placeThing(12, 8, 'artifact', { props: { name: 'Clay Idol' } })!;
    sfm.placeThing(20, 8, 'exit');
    const flagged = sfm.story.addEvent('Halfway', { kind: 'enter', area: { floor: sfm.floors()[0].id, x: 15, y: 5, w: 1, h: 8 } }, [
      { do: 'message', text: 'Almost there.' },
    ]);
    const a = sfm.story.addObjective('Take the clay idol', 'take', { thing: idol });
    const b = sfm.story.addObjective('Cross the hall', 'event', { event: flagged });
    const c = sfm.story.addObjective('Reach the exit', 'exit');
    sfm.setHud({ credits: 'Made by\nThe Tester\n\nThanks for playing!' });
    return { idol, a, b, c };
  });
  expect(await page.evaluate(() => window.sfm.story.objectives().chain)).toBe(true);
  expect(await page.evaluate(() => window.sfm.play.start())).toBe(true);
  await expect(page.getByTestId('play-status')).toBeVisible();
  await page.evaluate(() => window.sfm.play.holdTime(true));
  await expect(page.getByTestId(`play-objective-${ids.a}`)).toBeVisible();
  await expect(page.getByTestId(`play-objective-${ids.b}`)).toBeHidden();
  await expect(page.getByTestId('play-collectibles')).toContainText('0 / 1');

  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(11.2, 8.5);
    p.face(0);
    p.simulate({}, 0.05);
    return p.use();
  });
  await page.getByTestId('artifact-take').click();
  await expect(page.getByTestId('play-collectibles')).toContainText('1 / 1');
  await expect(page.getByTestId(`play-objective-${ids.b}`)).toBeVisible();
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(15.5, 8.5);
    return p.simulate({}, 0.1);
  });
  await expect(page.getByTestId(`play-objective-${ids.b}`)).toHaveAttribute('data-done', 'yes');
  await expect(page.getByTestId(`play-objective-${ids.c}`)).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/chain.png` });

  // The exit: the last objective, the collectibles on the done screen, and the credits.
  await page.evaluate(() => {
    const p = window.sfm.play;
    p.teleport(20.5, 8.5);
    return p.simulate({}, 0.05);
  });
  await expect(page.getByTestId('play-done')).toContainText('You finished the game!');
  await expect(page.getByTestId('play-done-collectibles')).toHaveText('1 / 1');
  await expect(page.getByTestId('play-credits')).toContainText('The Tester');
  await page.waitForTimeout(1500); // the screen fades in and the credits start to roll
  await page.screenshot({ path: `${SHOTS}/credits.png` });
  expect(errors).toEqual([]);
});

test('a campaign of two episodes: the title screen lets the player pick one', async ({ page }) => {
  const errors = collectErrors(page);
  await arena(page, 'Two Parts');
  const camp = await page.evaluate(() => {
    const sfm = window.sfm;
    sfm.placeThing(20, 8, 'exit');
    sfm.addMap('empty', 'The Mines');
    sfm.createRoom(4, 4, 12, 8);
    sfm.placePlayerStart(6, 7, 0);
    sfm.placeThing(13, 7, 'exit');
    const [a, b] = sfm.getProject()!.levels.map((l) => l.id);
    const one = sfm.story.addEpisode('Part One: The Town', [a]);
    const two = sfm.story.addEpisode('Part Two: The Mines', [b]);
    return sfm.story.addCampaign('Two Parts', [one, two]);
  });
  expect(await page.evaluate((c) => window.sfm.play.startGame(`campaign:${c}`), camp)).toBe(true);
  await expect(page.getByTestId('title-screen')).toBeVisible();
  await expect(page.getByTestId('title-episode-0')).toContainText('Part One');
  await page.getByTestId('title-episode-1').click();
  await expect(page.getByTestId('title-episode-1')).toHaveClass(/on/);
  await page.screenshot({ path: `${SHOTS}/campaign-select.png` });
  await page.getByTestId('title-new').click();
  await expect(page.getByTestId('episode-card-title')).toHaveText('Part Two: The Mines');
  expect(errors).toEqual([]);
});
