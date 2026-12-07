/**
 * THE SIGNAL BELOW, phase B, part 7 (2 of 3): MISSION 03's enemies (the strongest kinds), the final boss (the Living
 * reactor made a boss, named THE SOURCE, its own health, hidden until the chamber cutscene shows it), weapons (the
 * minigun and the rocket launcher too), pickups, the Level 2 and FINAL ACCESS cards, documents, signs and decorations.
 * Opens the backup of 08a; ends with Save and a backup: .agents/acceptance/signal-below-08-m03-things.sfm.
 * Read-only checks: sfm.getLevel / getProject / problems.
 */
import { expect, test } from '@playwright/test';
import { resolve } from 'node:path';
import { at, boss, deco, floor, openMap, place, say, sign, tag, writing, type Doc } from './build';
import { BACKUPS, backup, collectErrors, importBackup, save, serious, setToggle, shot } from './helpers';
import { F } from './m03-plan';
import { MAPS } from './names';

export const M03_DOCS: Record<string, Doc> = {
  director: { kind: 'journal', title: "DIRECTOR'S FINAL JOURNAL", author: 'The Director, Facility 09', text: 'We did not discover the signal. We opened a door and something answered.' },
  record: {
    kind: 'research',
    title: 'SIGNAL RESEARCH RECORD',
    author: 'Signal team, deep facility',
    text: 'The transmission is not electromagnetic in the conventional sense. It appears to affect organic matter, electronic systems, and human consciousness simultaneously.',
  },
  security: { kind: 'security', title: 'FINAL SECURITY REPORT', author: 'Security chief, deep facility', text: 'All remaining personnel have been ordered to evacuate. No evacuation team has returned.' },
  note: { kind: 'note', title: "RESEARCHER'S NOTE", author: 'unsigned', text: 'If you can hear it, it can hear you.' },
  terminal: { kind: 'computer', title: 'FINAL TERMINAL MESSAGE', author: 'Signal monitoring', text: 'FACILITY 09 IS NO LONGER UNDER HUMAN CONTROL.' },
};

test('part 7: MISSION 03, enemies, the final boss, weapons, pickups, keycards, documents, signs', async ({ page }) => {
  test.setTimeout(30 * 60_000);
  tag('08b');
  const errors = collectErrors(page);
  await importBackup(page, resolve(BACKUPS, 'signal-below-08-m03-floors.sfm'));
  await openMap(page, MAPS[2]);

  // ---- F1, Lower access.
  await floor(page, F.F1);
  await place(page, 'weapons', 'weapon_pistol', [37, 42]);
  await place(page, 'objects', 'ammo_bullets', [38, 45]);
  await sign(page, 'LOWER ACCESS', [36, 39]);
  await place(page, 'weapons', 'weapon_shotgun', [30, 35]);
  await place(page, 'objects', 'ammo_shells', [32, 36]);
  await place(page, 'enemies', 'enemy_zombie', [25, 35]);
  await place(page, 'enemies', 'enemy_zombie', [44, 34]);
  await sign(page, 'FACILITY STATUS: UNKNOWN', [35, 33], 'WARNING');
  await sign(page, 'DO NOT PROCEED', [26, 37], 'DANGER');
  // Storage: skitters, ammo, a battery.
  await place(page, 'enemies', 'enemy_skitter', [25, 24]);
  await place(page, 'enemies', 'enemy_skitter', [29, 26]);
  await place(page, 'objects', 'ammo_bullets', [24, 30]);
  await place(page, 'objects', 'ammo_shells', [30, 22]);
  await place(page, 'objects', 'pickup_battery', [27, 22]);
  // Maintenance: a failed experiment guards the RESEARCH KEYCARD — LEVEL 2 (blue) and the researcher's note.
  await place(page, 'enemies', 'enemy_mutant_experiment', [36, 25], { search: 'failed experiment' });
  await place(page, 'objects', 'key_blue', [38, 22]);
  await writing(page, 'document', [34, 22], M03_DOCS.note);
  // Medical preparation: supplies.
  await place(page, 'objects', 'pickup_medkit', [44, 24]);
  await place(page, 'objects', 'pickup_armor', [45, 28]);
  await place(page, 'objects', 'pickup_health', [42, 22]);
  await shot(page, 'b08-07-f1-things');

  // ---- F2, Deep facility.
  await floor(page, F.F2);
  await place(page, 'objects', 'pickup_vial', [24, 45]);
  await place(page, 'enemies', 'enemy_bug_spiderling', [38, 35], { search: 'skittering spider' });
  await place(page, 'enemies', 'enemy_bug_spiderling', [42, 36], { search: 'skittering spider' });
  await place(page, 'weapons', 'weapon_rifle', [24, 22]);
  await writing(page, 'document', [30, 20], M03_DOCS.record);
  await place(page, 'enemies', 'enemy_undead_patient', [28, 27], { search: 'zombie patient' });
  await writing(page, 'document', [34, 20], M03_DOCS.director);
  await place(page, 'enemies', 'enemy_demon_possessed_scientist', [37, 26], { search: 'possessed scientist' });
  await place(page, 'objects', 'ammo_bullets', [38, 30]);
  await writing(page, 'computer', [44, 25], M03_DOCS.terminal);
  await sign(page, 'WARNING: SIGNAL EXPOSURE', [41, 19], 'RADIATION');
  await place(page, 'objects', 'pickup_health', [45, 30]);
  await place(page, 'enemies', 'enemy_mutant_abomination', [28, 10], { search: 'abomination' });
  await sign(page, 'EMERGENCY POWER', [23, 5], 'HIGH VOLTAGE');
  await place(page, 'objects', 'ammo_shells', [32, 16]);
  // Security room: the FINAL ACCESS card (yellow), the minigun, a hell knight.
  await place(page, 'objects', 'key_yellow', [40, 8]);
  await place(page, 'weapons', 'weapon_minigun', [44, 14]);
  await place(page, 'objects', 'ammo_bullets', [45, 6]);
  await place(page, 'objects', 'pickup_armor', [36, 6]);
  await writing(page, 'document', [38, 15], M03_DOCS.security);
  await place(page, 'enemies', 'enemy_demon_knight', [42, 10], { search: 'hell knight' });
  await place(page, 'objects', 'pickup_health', [6, 6]);
  await shot(page, 'b08-08-f2-things');

  // ---- F3, The source.
  await floor(page, F.F3);
  await place(page, 'enemies', 'enemy_skitter', [5, 10]);
  await place(page, 'enemies', 'enemy_skitter', [8, 16]);
  await place(page, 'enemies', 'enemy_demon', [5, 16]);
  await sign(page, 'FINAL CONTAINMENT', [13, 18], 'RESTRICTED AREA');
  await place(page, 'weapons', 'weapon_rocket', [19, 8]);
  await place(page, 'objects', 'ammo_rockets', [22, 6]);
  await place(page, 'objects', 'ammo_rockets', [22, 10]);
  await place(page, 'objects', 'pickup_medkit', [16, 6]);
  await place(page, 'objects', 'pickup_medkit', [16, 15]);
  await place(page, 'objects', 'pickup_armor', [21, 15]);
  await place(page, 'objects', 'ammo_bullets', [19, 12]);
  await sign(page, 'SIGNAL CHAMBER', [17, 19], 'DANGER');
  // The final boss: hidden until the chamber's cutscene shows it.
  await boss(page, 'enemy_boss_reactor', [12, 36], 'THE SOURCE', 1500, 'living reactor');
  await setToggle(page, 'prop-hidden', true);
  {
    const t = (await at(page, [12, 36])).find((x) => x.type === 'enemy_boss_reactor');
    say(`THE SOURCE: ${JSON.stringify(t?.props)}`);
    expect(t?.props.hidden).toBe(true);
  }
  await place(page, 'objects', 'pickup_health', [4, 22]);
  await place(page, 'objects', 'pickup_health', [20, 44]);
  await place(page, 'objects', 'ammo_rockets', [4, 44]);
  await place(page, 'objects', 'ammo_bullets', [20, 22]);
  await deco(page, 'emit_runes', 'rune circle', [12, 40]);
  await place(page, 'enemies', 'enemy_demon_possessed_scientist', [28, 28], { search: 'possessed scientist' });
  await place(page, 'objects', 'pickup_health', [44, 37]);
  await sign(page, 'EVACUATION ROUTE', [36, 35], 'Direction');
  await deco(page, 'deco_emergency_light', 'emergency beacon', [45, 36]);
  await shot(page, 'b08-09-f3-things');

  const sum = await page.evaluate(() =>
    window.sfm.getLevel()!.floors.map((f) => ({
      floor: f.name,
      things: f.things.filter((t) => t.type !== 'decoration').map((t) => `${t.type}${t.props.hidden ? '(hidden)' : ''}${t.props.boss ? '(boss)' : ''}@${Math.floor(t.x)},${Math.floor(t.y)}`),
    })),
  );
  say(`placed: ${JSON.stringify(sum)}`);
  const problems = await serious(page);
  say(`problems: ${JSON.stringify(problems)}`);
  const info = await page.evaluate(() => window.sfm.problems().filter((p) => /tall/.test(p.message)).map((p) => p.message));
  say(`"too tall" notes (read-only problems): ${JSON.stringify(info)}`);
  await page.getByTestId('bottom-tab-problems').click();
  await shot(page, 'b08-10-problems');
  await save(page);
  await backup(page, 'signal-below-08-m03-things.sfm');
  say(`console errors: ${JSON.stringify(errors)}`);
  expect(errors).toEqual([]);
});
