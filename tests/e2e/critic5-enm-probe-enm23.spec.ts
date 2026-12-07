/**
 * Critic 5 (enemies) probe for ENM-23: the map check on a creature taller than its room. For every classic enemy and every
 * library creature, in rooms 6, 7 and 8 steps high (and open to the sky): the warning appears exactly when it is taller,
 * says a height above the room's, uses "a"/"an" right, names bosses without "(boss)", and names the floor upstairs.
 */
import { expect, test, type Page } from '@playwright/test';
import { collectErrors } from './helpers';

test.describe.configure({ timeout: 600_000 });

async function home(page: Page): Promise<void> {
  await page.goto('/', { timeout: 120_000 });
  await expect(page.getByTestId('home').or(page.getByTestId('editor'))).toBeVisible({ timeout: 120_000 });
}

test('ENM-23 probe: every creature in low rooms: the map check says the truth in good words', async ({ page }) => {
  const errors = collectErrors(page);
  await home(page);
  const r = await page.evaluate(async () => {
    const sfm = window.sfm;
    const classic: [string, number][] = [
      ['enemy_soldier', 6.4],
      ['enemy_zombie', 6.2],
      ['enemy_demon', 7.8],
      ['enemy_boss', 13],
      ['enemy_alien', 7.4],
      ['enemy_gunner', 7],
      ['enemy_bloater', 6.4],
    ];
    const kinds: [string, number][] = [...classic, ...sfm.creatures().map((c) => [c.type, c.height] as [string, number])];
    const bad: string[] = [];
    let warned = 0;
    for (const room of [6, 7, 8]) {
      await sfm.newProject('Low', 'empty');
      sfm.buildLevel({ width: 72, height: 72, rooms: [{ id: 'r', x: 0, y: 0, w: 72, h: 72, ceilingHeight: room }], start: 'r' }, { replace: true });
      const ids = new Map<string, [string, number]>();
      let i = 0;
      for (const k of kinds) {
        const x = 2 + (i % 34) * 2;
        const y = 2 + Math.floor(i / 34) * 3;
        i++;
        const id = sfm.placeThing(x, y, k[0] as 'enemy_zombie');
        if (id) ids.set(id, k);
      }
      const probs = new Map(sfm.problems().map((p) => [p.id, p.message]));
      for (const [id, [type, h]] of ids) {
        const msg = probs.get(`enemy-too-tall:${id}`);
        const taller = h > room;
        if (!!msg !== taller) {
          bad.push(`${type} (${h}) in a ${room}-step room: ${msg ? 'warned' : 'NOT warned'}`);
          continue;
        }
        if (!msg) continue;
        warned++;
        const m = /^(A|An) (.+?) is (\d+(?:\.\d+)?) steps tall, but its room is only (\d+(?:\.\d+)?) steps high\.$/.exec(msg);
        if (!m) {
          bad.push(`${type}: odd words "${msg}"`);
          continue;
        }
        const [, art, name, said, roomSaid] = m;
        if (Number(said) <= Number(roomSaid)) bad.push(`${type}: says ${said} tall in a ${roomSaid} room: "${msg}"`);
        if (Math.abs(Number(said) - h) > 0.051) bad.push(`${type}: says ${said} but is ${h}: "${msg}"`);
        if (/\(boss\)/i.test(name)) bad.push(`${type}: "(boss)" in "${msg}"`);
        // "an" before a vowel sound: flag "an" before u- sounding "you" (utahraptor, unicorn, unique…) and "a" before a vowel.
        const first = name[0].toLowerCase();
        const vowel = 'aeiou'.includes(first);
        const youSound = /^(u[^n]|uni|eu|use)/i.test(name);
        if (art === 'An' && (!vowel || youSound)) bad.push(`${type}: "${msg}"`);
        if (art === 'A' && vowel && !youSound) bad.push(`${type}: "${msg}"`);
      }
    }
    // Open to the sky: never a warning. Upstairs: the floor is named.
    await sfm.newProject('Sky', 'empty');
    sfm.createRoom(0, 0, 20, 20, { roomHeight: 8 });
    sfm.placePlayerStart(1, 1, 0);
    const sky = [];
    for (let y = 1; y < 19; y++) for (let x = 1; x < 19; x++) sky.push({ x, y });
    sfm.paint(sky, 'ceiling', 'sky');
    const w = sfm.placeThing(10, 10, 'enemy_boss')!;
    const skyMsg = sfm.problems().find((p) => p.id === `enemy-too-tall:${w}`)?.message ?? null;
    await sfm.newProject('Up', 'empty');
    sfm.createRoom(0, 0, 20, 20);
    sfm.placePlayerStart(1, 1, 0);
    sfm.addFloor('top');
    sfm.createRoom(0, 0, 20, 20);
    const up = sfm.placeThing(10, 10, 'enemy_boss')!;
    const upMsg = sfm.problems().find((p) => p.id === `enemy-too-tall:${up}`)?.message ?? null;
    return { bad, warned, skyMsg, upMsg };
  });
  console.log(`[ENM-23] warned ${r.warned}; sky: ${r.skyMsg}; upstairs: ${r.upMsg}\n  ` + r.bad.join('\n  '));
  expect(r.warned).toBeGreaterThan(100);
  expect(r.skyMsg, 'open to the sky: no warning').toBeNull();
  expect(r.upMsg ?? '', 'upstairs: the floor is named').toMatch(/^A Warlord on .+ is 13 steps tall, but its room is only 8 steps high\.$/);
  expect(r.bad).toEqual([]);
  expect(errors).toEqual([]);
});
