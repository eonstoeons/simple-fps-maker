/**
 * The originality memory and asset credits are saved with the project: they survive save → reopen, packages and
 * export, and an older project without them still loads unchanged.
 */
import { describe, expect, it } from 'vitest';
import { createProjectFromTemplate } from '../templates';
import { normalizeProject, parseProjectJson, serializeProject } from '../normalize';
import { buildPackage, readPackage } from '../package';
import { forGame } from '../exporting';
import { trimProject } from '../release';
import { fingerprint, remember } from './memory';
import { creditText, gameCredits, normalizeCredit } from './credits';

const camp = {
  settings: { seed: 'tallow-9', genre: 'industrial' },
  plan: {
    title: 'The Singing Brine',
    premise: 'A pump mechanic keeps the salt works running.',
    structure: 'siege',
    ending: { kind: 'hopeful' },
    characters: [{ name: 'Odette Farrow' }],
  },
};

function project() {
  const p = createProjectFromTemplate('Credits', 'starter-room');
  p.assets.push({
    id: 'tex_a',
    name: 'Moss',
    kind: 'texture',
    mime: 'image/png',
    size: 2,
    width: 16,
    height: 16,
    credit: { creator: 'Ana Ruiz', license: 'CC BY 4.0', source: 'my sketchbook' },
  });
  p.assets.push({ id: 'snd_b', name: 'Drip', kind: 'sound', mime: 'audio/wav', size: 2 });
  p.originality = remember(null, fingerprint(camp, 'plan-a', 123));
  return p;
}

describe('originality memory and credits in the project', () => {
  it('survive save and reopen', () => {
    const p = project();
    const back = parseProjectJson(serializeProject(p)).project;
    expect(back.originality).toEqual(p.originality);
    expect(back.assets.find((a) => a.id === 'tex_a')?.credit).toEqual({ creator: 'Ana Ruiz', license: 'CC BY 4.0', source: 'my sketchbook' });
    expect(back.assets.find((a) => a.id === 'snd_b')?.credit).toBeUndefined();
  });

  it('an older project without them loads unchanged (no memory, no credits)', () => {
    const old = JSON.parse(serializeProject(createProjectFromTemplate('Old', 'starter-room')));
    delete old.originality;
    const p = normalizeProject(old).project;
    expect(p.originality).toBeUndefined();
    expect(p.assets.every((a) => a.credit === undefined)).toBe(true);
    // Damaged values are left out rather than breaking the project.
    const bad = normalizeProject({
      ...old,
      originality: 'x',
      assets: [{ id: 't', name: 'T', kind: 'texture', mime: 'image/png', size: 1, credit: 7 }],
    }).project;
    expect(bad.originality).toBeUndefined();
    expect(bad.assets[0].credit).toBeUndefined();
  });

  it('credits are cleaned: trimmed, empty parts left out, nothing at all is none', () => {
    expect(normalizeCredit({ creator: '  Ana  Ruiz ', license: '', source: 3 })).toEqual({ creator: 'Ana Ruiz' });
    expect(normalizeCredit({ creator: ' ' })).toBeNull();
    expect(creditText({ creator: 'Ana Ruiz', license: 'CC BY 4.0', source: 'my sketchbook' })).toBe('by Ana Ruiz · CC BY 4.0 · from my sketchbook');
  });

  it('survive packages and the exported game, and are listed in its credits', async () => {
    const p = project();
    // Exporting everything (no selection), as the Export window does by default.
    const game = forGame(trimProject(p, null).project);
    const back = await readPackage(await buildPackage(game, new Map([['tex_a', new Uint8Array([1, 2])]])));
    const credits = gameCredits(back.project);
    expect(credits).toContainEqual({ what: 'Picture "Moss"', text: 'by Ana Ruiz · CC BY 4.0 · from my sketchbook' });
  });

  it('generated campaigns say they were made by the generator, from which seed, once built', () => {
    const p = project();
    p.campaigns.push({
      id: 'cmp1',
      name: 'The Singing Brine',
      description: '',
      episodes: [],
      cover: null,
      titleImage: null,
      titleMusic: null,
      intro: null,
      ending: null,
    } as never);
    expect(gameCredits(p).some((l) => l.what.startsWith('Campaign'))).toBe(false);
    p.originality = remember(p.originality, { ...p.originality!.campaigns[0], campaignId: 'cmp1' });
    expect(gameCredits(p)).toContainEqual({
      what: 'Campaign "The Singing Brine"',
      text: 'story and maps made by the Simple FPS Maker - Retro generator from seed "tallow-9"',
    });
  });
});
