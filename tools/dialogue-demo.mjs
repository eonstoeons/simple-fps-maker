/**
 * A worked example of a dialogue scene written by script (see docs/SFM_API.md).
 *
 *   npm run build                          (makes release/Simple FPS Maker.html)
 *   npm run map:dialogue [-- out.sfm]      (builds the scene, checks it, plays it, saves it)
 *
 * Two rooms and a sealed door. Walking into the middle of the first room, the
 * intercom (Control) asks whether to open the door: "Open it" turns on the
 * door_open flag, and an event opens the door when it does. Dr. Vance talks
 * when you press E next to him, over the action. Control says goodbye at the
 * exit. Open the .sfm file in Simple FPS Maker - Retro with Open → Import.
 */
import { chromium } from '@playwright/test';
import { existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const app = resolve(process.env.SFM_APP ?? 'release/Simple FPS Maker.html');
const out = resolve(process.argv[2] ?? 'release/Dialogue Demo.sfm');
if (!existsSync(app)) {
  console.error(`No app at ${app}. Run "npm run build" first, or set SFM_APP to the app's .html file.`);
  process.exit(1);
}

async function launch() {
  try {
    return await chromium.launch({ channel: 'chrome' });
  } catch {
    return chromium.launch(); // Playwright's own Chromium: npx playwright install chromium
  }
}

const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
page.on('pageerror', (e) => console.error('page error:', e.message));
await page.goto(pathToFileURL(app).href);
await page.waitForFunction(() => window.sfm && document.querySelector('[data-testid="home"]'));

const report = await page.evaluate(async () => {
  const sfm = window.sfm;
  await sfm.newProject('Dialogue Demo', 'empty');

  // Two rooms (inside x 3…12 and 19…28, y 3…10) and a corridor with a door only an event opens.
  sfm.createRoom(2, 2, 12, 10, { roomHeight: 24 });
  sfm.createRoom(18, 2, 12, 10, { roomHeight: 24, wall: 'wall_brick' });
  sfm.connect({ x: 13, y: 6 }, { x: 18, y: 6 }, { width: 1 });
  sfm.placeDoor(15, 6, { remote: true });
  sfm.placePlayerStart(4, 6, 0);
  sfm.placeThing(27, 6, 'exit');
  const floor = sfm.floors()[0].id;

  // Who talks.
  const control = sfm.addSpeaker('Control', { style: 'radio', radio: true, pitch: 0.8, color: '#7dff9a' });
  const vance = sfm.addSpeaker('Dr. Vance', { color: '#ffb35a', pitch: 1.1 });

  // The intercom. Its lines are only said while the door is shut, so walking back
  // through the area asks again until the player says yes.
  const shut = { if: 'no_flag', flag: 'door_open' };
  const intercom = sfm.addDialogue('Intercom: the sealed door');
  sfm.addLine(intercom, 'This is Control. Can you hear me?', { speaker: control, when: shut });
  const ask = sfm.addLine(intercom, 'The east door is sealed. Want me to open it?', { speaker: control, when: shut });
  const yes = sfm.addLine(intercom, 'Opening it now. Stay sharp.', { speaker: control, when: shut, set: { door_open: true }, next: 'end' });
  const no = sfm.addLine(intercom, 'Suit yourself. Walk back through here if you change your mind.', { speaker: control, next: 'end' });
  sfm.addChoice(intercom, ask, 'Open it', { goto: yes });
  sfm.addChoice(intercom, ask, 'Leave it shut', { goto: no });
  sfm.triggerDialogue(intercom, { enter: { x: 9, y: 3, w: 1, h: 8 } }, { once: false });

  // When the flag turns on, the door opens.
  sfm.story.addEvent('Control opens the door', { kind: 'flag', flag: 'door_open' }, [{ do: 'door', floor, x: 15, y: 6, open: true }]);

  // A person to talk to (E), over the action: what he says depends on the flag.
  const talk = sfm.addDialogue('Dr. Vance', { pause: false });
  sfm.addLine(talk, 'If Control asks, say yes. I want out of here.', { speaker: vance, when: shut });
  sfm.addLine(talk, 'The door is open. Go!', { speaker: vance, when: { if: 'flag', flag: 'door_open' } });
  sfm.placeThing(6, 9, 'npc', { angle: 270, props: { name: 'Dr. Vance', dialogue: talk, color: 6 } });

  // Goodbye at the exit: the map ends after it.
  const bye = sfm.addDialogue('Control: goodbye');
  sfm.addLine(bye, 'Good work. Control out.', { speaker: control });
  sfm.triggerDialogue(bye, 'finish');

  return { problems: sfm.problems().map((p) => `${p.severity}: ${p.message}`) };
});
console.log('Map checker:', report.problems.length ? report.problems : 'no problems');

// ---- play-test: the intercom, "Open it", the door, the exit and the goodbye.
const played = await page.evaluate(async () => {
  const p = window.sfm.play;
  if (!(await p.start())) return { started: false };
  p.holdTime(true);
  p.teleport(9.5, 6.5);
  p.simulate({}, 0.1);
  const first = p.dialogue()?.line.text;
  p.dialogueNext();
  const choices = p.dialogue()?.choices;
  p.choose(0);
  p.dialogueNext();
  const flags = p.state().story.flags;
  p.simulate({}, 2);
  p.teleport(27.5, 6.5);
  p.simulate({}, 0.1);
  const goodbye = p.dialogue()?.line.text;
  const waiting = p.state().finished;
  p.dialogueNext();
  const end = p.simulate({}, 0.1);
  p.stop();
  return { first, choices, flags, goodbye, waitedForGoodbye: !waiting, finished: end.finished };
});
console.log('Play test:', played);

const file = await page.evaluate(() => window.sfm.backupFile());
writeFileSync(out, Buffer.from(file.base64, 'base64'));
console.log(`Saved ${out} (${file.bytes} bytes). Open it in Simple FPS Maker - Retro with Open → Import.`);

await browser.close();
if (report.problems.some((p) => p.startsWith('error')) || !played.finished) process.exit(1);
