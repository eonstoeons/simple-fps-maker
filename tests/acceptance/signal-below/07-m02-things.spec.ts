/**
 * THE SIGNAL BELOW, phase B, part 6 (2 of 3): MISSION 02's enemies, mini-boss, weapons, pickups, keycards, the generator
 * switch, signs, documents, the research terminal, the surviving researcher and decorations, each picked in a library
 * tab and clicked onto the map, then set in the Properties panel or its writing window. Opens the backup of 07a; ends
 * with Save and a backup: .agents/acceptance/signal-below-07-m02-things.sfm.
 * Read-only checks: sfm.getLevel / getProject / problems.
 */
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { at, boss, deco, floor, openMap, place, say, sign, tag, writing, type Doc } from './build';
import { BACKUPS, backup, clickCell, collectErrors, commit, importBackup, openTab, save, serious, shot } from './helpers';
import { F } from './m02-plan';
import { MAPS } from './names';

export const M02_DOCS: Record<string, Doc> = {
  journal: {
    kind: 'journal',
    title: 'RESEARCH JOURNAL',
    author: 'Lab A, signal team',
    text: 'The signal was first detected beneath the facility. It appears to be transmitting from somewhere that does not exist on our geological scans.',
  },
  patient: {
    kind: 'medical',
    title: 'PATIENT EXAMINATION REPORT',
    author: 'Medical examination room',
    text: 'Subject demonstrates abnormal neurological activity. Subject repeatedly describes hearing voices from below the containment level.',
  },
  breach: {
    kind: 'incident',
    title: 'CONTAINMENT BREACH REPORT',
    author: 'Containment control',
    text: 'Containment procedures failed. Multiple specimens have escaped. All personnel are instructed to avoid the lower service corridors.',
  },
  audio: {
    kind: 'audio',
    title: 'AUDIO TRANSMISSION',
    author: 'Observation room recorder',
    text: "We thought it was a recording. It isn't. It knows when we're listening.",
  },
  director: {
    kind: 'letter',
    title: "DIRECTOR'S MESSAGE",
    author: 'The Director, Facility 09',
    text: 'All research personnel are to cease communication with external authorities. The project cannot be allowed to become public.',
  },
  terminal: {
    kind: 'computer',
    title: 'RESEARCH TERMINAL 4: SIGNAL ANALYSIS',
    author: 'Facility 09 signal team',
    text: 'Source triangulated. Origin: directly beneath Facility 09. Depth: undefined. The facility is not receiving the signal. It is sending it.',
  },
};

test('part 6: MISSION 02, enemies, mini-boss, weapons, pickups, keycards, signs, documents, the researcher', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  tag('07b');
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-07-m02-floors.sfm'));
  await openMap(page, MAPS[1]);

  // ---- G, Research labs.
  await floor(page, F.G);
  // Elevator arrival: a dead guard's pistol and bullets.
  await place(page, 'weapons', 'weapon_pistol', [24, 28]);
  await place(page, 'objects', 'ammo_bullets', [25, 29]);
  await deco(page, 'deco_body_bag', 'body bag', [30, 31]);
  // Lab A: a zombie scientist, the RESEARCH JOURNAL, the shotgun, a specimen tank.
  await place(page, 'enemies', 'enemy_undead_scientist', [6, 5], { search: 'zombie scientist' });
  await writing(page, 'document', [9, 3], M02_DOCS.journal);
  await place(page, 'weapons', 'weapon_shotgun', [3, 9]);
  // Lab B: a zombie, the breached specimen tank, and a hidden skittering spider (event 2 lets it out).
  await place(page, 'enemies', 'enemy_zombie', [20, 8]);
  await deco(page, 'deco_specimen_tank', 'specimen tank', [16, 3]);
  await place(page, 'enemies', 'enemy_bug_spiderling', [17, 5], { hidden: true, search: 'skittering spider' });
  // Medical examination: the PATIENT EXAMINATION REPORT and a health pack.
  await writing(page, 'document', [26, 3], M02_DOCS.patient);
  await place(page, 'objects', 'pickup_health', [32, 9]);
  // Specimen storage: a zombie patient and shells.
  await place(page, 'enemies', 'enemy_undead_patient', [41, 6], { search: 'zombie patient' });
  await place(page, 'objects', 'ammo_shells', [45, 9]);
  // Research office: the research terminal (a computer console) and the DIRECTOR'S MESSAGE.
  await writing(page, 'computer', [6, 30], M02_DOCS.terminal);
  await writing(page, 'document', [9, 21], M02_DOCS.director);
  // Security station: a spare SECURITY KEYCARD — LEVEL 1 (red key), the assault rifle, bullets, a helmet.
  await place(page, 'objects', 'key_red', [17, 22]);
  await place(page, 'weapons', 'weapon_rifle', [15, 28]);
  await place(page, 'objects', 'ammo_bullets', [20, 31]);
  await place(page, 'objects', 'pickup_helmet', [14, 31]);
  // Maintenance corridor: the scripted ambush (three hidden undead).
  await place(page, 'enemies', 'enemy_zombie', [30, 37], { hidden: true });
  await place(page, 'enemies', 'enemy_undead_runner', [33, 36], { hidden: true, search: 'runner' });
  await place(page, 'enemies', 'enemy_zombie', [36, 38], { hidden: true });
  // Stairwell and corridor dressing.
  await place(page, 'objects', 'pickup_vial', [41, 20]);
  await deco(page, 'deco_emergency_light', 'emergency beacon', [46, 30]);
  await deco(page, 'deco_crates', 'stacked crates', [25, 15]);
  // Signs (two with a kind chosen in Properties, the rest plain words: ACC-5 is said to be fixed).
  await sign(page, 'BIOLOGICAL RESEARCH', [14, 13]);
  await sign(page, 'SPECIMEN STORAGE', [38, 13]);
  await sign(page, 'AUTHORIZED PERSONNEL ONLY', [16, 17], 'RESTRICTED AREA');
  await sign(page, 'EMERGENCY LOCKDOWN', [39, 15], 'WARNING');
  await shot(page, 'b07-08-g-things');

  // ---- B1, Containment.
  await floor(page, F.B1);
  // Containment corridor: three hidden skitters (event 4 lets them out of the chambers).
  await place(page, 'enemies', 'enemy_skitter', [38, 21], { hidden: true });
  await place(page, 'enemies', 'enemy_skitter', [36, 22], { hidden: true });
  await place(page, 'enemies', 'enemy_skitter', [40, 20], { hidden: true });
  // Specimen chambers: a failed experiment, a zombie, tanks.
  await place(page, 'enemies', 'enemy_mutant_experiment', [30, 8], { search: 'failed experiment' });
  await place(page, 'enemies', 'enemy_zombie', [40, 10]);
  await deco(page, 'deco_specimen_tank', 'specimen tank', [28, 3]);
  await deco(page, 'deco_alien_pod', 'alien egg', [44, 14]);
  // Observation room: the surviving researcher (a friendly library person) and the AUDIO TRANSMISSION.
  await place(page, 'enemies', 'enemy_ppl_researcher', [18, 9], { search: 'researcher' });
  await expect(page.getByTestId('talk-section')).toBeVisible();
  await commit(page, 'prop-npc-name', 'RESEARCHER HALE');
  await writing(page, 'document', [21, 15], M02_DOCS.audio);
  // Control room: the CONTAINMENT BREACH REPORT on a wall computer (click the wall), the RESEARCH KEYCARD — LEVEL 2.
  await writing(page, 'terminal', [0, 9], M02_DOCS.breach);
  await place(page, 'objects', 'key_blue', [6, 4]);
  // Medical storage: a medkit and a health pack.
  await place(page, 'objects', 'pickup_medkit', [4, 30]);
  await place(page, 'objects', 'pickup_health', [8, 32]);
  // Generator room: a fire demon guards it (the stronger encounter); the generator switch on the west wall.
  await place(page, 'enemies', 'enemy_demon', [20, 34]);
  await deco(page, 'deco_generator', 'diesel generator', [24, 37]);
  await openTab(page, 'objects');
  await page.getByTestId('thing-switch').click();
  await clickCell(page, 13, 30);
  say(`generator switch at 13,30 → ${JSON.stringify((await at(page, [13, 30])).map((t) => ({ type: t.type, angle: t.angle })))}`);
  // Security checkpoint (red door): armour, shells, bullets. Restricted stairwell: a health vial.
  await place(page, 'objects', 'pickup_armor', [31, 30]);
  await place(page, 'objects', 'ammo_shells', [37, 27]);
  await place(page, 'objects', 'ammo_bullets', [37, 33]);
  await place(page, 'objects', 'pickup_vial', [38, 45]);
  await sign(page, 'CONTAINMENT', [42, 23], 'QUARANTINE');
  await sign(page, 'DECONTAMINATION', [43, 25]);
  await sign(page, 'DANGER — BIOHAZARD', [36, 19], 'BIOHAZARD');
  await sign(page, 'GENERATOR ROOM', [21, 23]);
  await sign(page, 'LEVEL 2 ACCESS REQUIRED', [33, 35], 'RESTRICTED AREA');
  await shot(page, 'b07-09-b1-things');

  // ---- B2, Lower maintenance.
  await floor(page, F.B2);
  await place(page, 'enemies', 'enemy_undead_worker', [15, 31], { search: 'zombie worker' });
  await place(page, 'enemies', 'enemy_bug_spiderling', [20, 30], { search: 'skittering spider' });
  await place(page, 'objects', 'ammo_shells', [4, 40]);
  await place(page, 'objects', 'ammo_bullets', [10, 40]);
  await place(page, 'objects', 'pickup_health', [7, 44]);
  await place(page, 'objects', 'pickup_battery', [11, 44]);
  // The mini-boss in the generator chamber: a mutant brute made a boss, named, with its own health.
  await boss(page, 'enemy_mutant_brute', [10, 15], 'SPECIMEN 09-B', 600, 'mutant brute');
  await deco(page, 'deco_generator', 'diesel generator', [3, 11]);
  await place(page, 'objects', 'pickup_medkit', [24, 12]);
  await place(page, 'objects', 'ammo_bullets', [28, 25]);
  await deco(page, 'deco_electric_cabinet', 'electrical cabinet', [38, 30]);
  await deco(page, 'deco_emergency_light', 'emergency beacon', [36, 10]);
  await shot(page, 'b07-10-b2-things');

  const sum = await page.evaluate(() =>
    window.sfm.getLevel()!.floors.map((f) => ({
      floor: f.name,
      things: f.things.filter((t) => t.type !== 'decoration').map((t) => `${t.type}${t.props.hidden ? '(hidden)' : ''}${t.props.boss ? '(boss)' : ''}@${Math.floor(t.x)},${Math.floor(t.y)}`),
    })),
  );
  say(`placed: ${JSON.stringify(sum)}`);
  const problems = await serious(page);
  say(`problems: ${JSON.stringify(problems)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'b07-11-problems');
  await save(page);
  await backup(page, 'signal-below-07-m02-things.sfm');
  say(`console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
