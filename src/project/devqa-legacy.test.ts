/**
 * DEVQA: older projects stay as they were through the generator overhaul round (new saved fields: a Pure Boomer Shooter
 * map's record, the generation history, campaign plans). Each real older file opens without any of the new fields, and
 * save -> reopen -> save writes the same text (nothing added, moved or dropped on the second pass).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { normalizeProject, serializeProject } from './normalize';
import { readPackage } from './package';

const LEGACY = ['old.sfm', 'two.sfm', 'rich.sfm', 'no-multiplayer-field.sfm', 'campaign-3-episodes.sfm'];
const fixture = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/legacy/${name}`, import.meta.url)));
const NEW_PROJECT_FIELDS = ['generationHistory', 'campaignPlans', 'campaignGen'];
const NEW_LEVEL_FIELDS = ['generated'];

describe('DEVQA: older projects through the generator round', () => {
  it.each(LEGACY)('%s: no new fields appear, and save -> reopen -> save is the same text', async (name) => {
    const { project } = await readPackage(fixture(name));
    for (const k of NEW_PROJECT_FIELDS) expect(Object.keys(project), `project.${k}`).not.toContain(k);
    for (const l of project.levels) for (const k of NEW_LEVEL_FIELDS) expect(Object.keys(l), `${l.name}.${k}`).not.toContain(k);
    const once = serializeProject(project);
    const again = serializeProject(normalizeProject(JSON.parse(once)).project);
    expect(again.length).toBe(once.length);
    expect(again).toBe(once);
  });

  it('junk in the new fields of an old file is dropped or tidied, never a crash', () => {
    const base = JSON.parse(serializeProject(normalizeProject({ levels: [] }).project)) as Record<string, unknown>;
    for (const junk of [null, 7, 'x', [], [null, 3, 'y', { a: 1 }], { kind: 'boomer' }, { kind: 'boomer', locked: 'yes', settings: 5 }]) {
      const raw = JSON.parse(JSON.stringify(base));
      raw.generationHistory = junk;
      raw.campaignPlans = junk;
      for (const l of raw.levels as Record<string, unknown>[]) l.generated = junk;
      const out = normalizeProject(raw).project;
      const text = serializeProject(out);
      expect(() => normalizeProject(JSON.parse(text))).not.toThrow();
      expect(serializeProject(normalizeProject(JSON.parse(text)).project)).toBe(text);
    }
  });
});
