import { expect, test, type Page } from '@playwright/test';
/** Host an online co-op game on this page, from its title screen, as a person does. Returns its invite code. */
async function hostOnline(p: Page): Promise<string | null> {
  await p.evaluate(() => window.sfm.play.stop());
  expect(await p.evaluate(() => window.sfm.play.startGame('maps'))).toBe(true);
  await p.getByTestId('title-coop').click();
  await p.getByTestId('mp-name').fill('Hosty');
  await p.getByTestId('mp-host-menu').click();
  await p.getByTestId('mp-mode-coop').click();
  await p.getByTestId('mp-mission').click();
  await p.getByTestId('mp-start-online').click();
  await expect(p.getByTestId('play-view')).toBeVisible();
  await expect.poll(() => p.evaluate(() => window.sfm.play.match()?.online), { timeout: 20_000 }).toBe('host');
  return null;
}
test('dbg net', async ({ page, browser }) => {
  test.setTimeout(200_000);
  page.on('pageerror', (e) => console.log('A err', String(e)));
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const peer: Page = await ctx.newPage();
  peer.on('pageerror', (e) => console.log('B err', String(e)));
  await peer.goto('/');
  await peer.waitForFunction(() => !!window.sfm);
  await peer.evaluate(async () => {
    await window.sfm.newProject('Guest copy', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await page.goto('/');
  await page.waitForFunction(() => !!window.sfm);
  await page.evaluate(async () => {
    await window.sfm.newProject('Ex', 'starter-room');
    window.sfm.setGameSettings({ multiplayer: { enabled: true, internet: false } });
  });
  await hostOnline(page);
  const invite = await page.evaluate(async () => [await window.sfm.play.invite(), window.sfm.lastError()?.message]);
  console.log('invite', invite);
  console.log('B start', await peer.evaluate(() => window.sfm.play.startGame('maps')));
  await peer.getByTestId('title-join').click();
  await peer.getByTestId('mp-name').fill('Guesty');
  const reply = await peer.evaluate(async (c) => [await window.sfm.play.join(c), window.sfm.lastError()?.message], invite[0]!);
  console.log('reply', reply);
  if (reply[0]) console.log('accept', await page.evaluate(async (r) => [await window.sfm.play.acceptReply(r), window.sfm.lastError()?.message], reply[0]));
  console.log('players', JSON.stringify(await page.evaluate(() => window.sfm.play.players())));
  console.log('kick', await page.evaluate(() => [window.sfm.play.kick(1), window.sfm.lastError()?.message]));
  await hostOnline(peer);
  const code = await peer.evaluate(() => window.sfm.play.invite());
  let t = Date.now();
  console.log('A title', await page.evaluate(async () => { window.sfm.play.stop(); return [await window.sfm.play.startGame('maps'), window.sfm.lastError()?.message]; }), Date.now() - t);
  await page.getByTestId('title-join').click();
  console.log('A join', await page.evaluate(async (c) => [await window.sfm.play.join(c), window.sfm.lastError()?.message], code!));
  t = Date.now();
  console.log('A start', await page.evaluate(async () => { window.sfm.play.stop(); return [await window.sfm.play.start(), window.sfm.lastError()?.message]; }), Date.now() - t);
  console.log('A mp', await page.evaluate(async () => { window.sfm.play.stop(); return [await window.sfm.play.testMultiplayer({ mode: 'coop', bots: 1 }), window.sfm.lastError()?.message]; }));
  await ctx.close();
});
