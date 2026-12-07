/** The HUD settings, the new story documents and signs, and objectives: the rules under Game settings → HUD and the story HUD. */
import { describe, expect, it } from 'vitest';
import { ammoLow, bossBarOf, DEFAULT_HUD, HUD_STYLES, hudOf, normalizeHud, relativeAngle } from './hud';
import { createProject } from './defaults';
import { normalizeProject, serializeProject } from './normalize';
import { buildTemplateLevel } from './templates';
import {
  CODEX_DOC_KINDS,
  currentObjective,
  DOC_KINDS,
  DOC_STYLES,
  emptyLevelStory,
  newObjective,
  normalizeLevelStory,
  SIGN_TEMPLATES,
  SPOKEN_DOC_KINDS,
  visibleObjectives,
} from './story';

const roundTrip = <T>(p: T) => normalizeProject(JSON.parse(serializeProject(p as never))).project;

describe('HUD settings', () => {
  it('has eight styles, and projects without HUD settings get the standard HUD', () => {
    expect(HUD_STYLES.map((s) => s.id)).toEqual(['standard', 'boomer', 'pixel', 'military', 'minimal', 'scifi', 'horror', 'fantasy']);
    const p = createProject('Test', buildTemplateLevel('starter-room', 'One'));
    delete (p.settings as { hud?: unknown }).hud;
    expect(hudOf(p.settings)).toEqual(DEFAULT_HUD);
    // Left out when saved without one, so old projects load unchanged; hudOf() fills it in.
    expect(hudOf(roundTrip(p).settings)).toEqual(DEFAULT_HUD);
  });

  it('repairs wrong values and keeps good ones through save and load', () => {
    expect(normalizeHud({ style: 'nope', crosshair: 'star', crosshairColor: 'red', crosshairSize: 999, compass: 'yes', bossBar: 'huge' })).toEqual({
      ...DEFAULT_HUD,
      crosshairSize: 200,
    });
    expect(normalizeHud({ crosshairSize: 3 }).crosshairSize).toBe(50);
    const p = createProject('Test', buildTemplateLevel('starter-room', 'One'));
    p.settings.hud = { ...DEFAULT_HUD, style: 'scifi', crosshair: 'circle', crosshairColor: '#7FF6FF', compass: true, credits: 'Made by me' };
    const back = roundTrip(p).settings.hud!;
    expect(back.style).toBe('scifi');
    expect(back.crosshair).toBe('circle');
    expect(back.crosshairColor).toBe('#7ff6ff');
    expect(back.compass).toBe(true);
    expect(back.credits).toBe('Made by me');
  });

  it('picks a boss bar to match the style unless one is chosen', () => {
    expect(bossBarOf({ ...DEFAULT_HUD, style: 'scifi' })).toBe('segmented');
    expect(bossBarOf({ ...DEFAULT_HUD, style: 'fantasy' })).toBe('ornate');
    expect(bossBarOf({ ...DEFAULT_HUD, style: 'minimal' })).toBe('thin');
    expect(bossBarOf({ ...DEFAULT_HUD, style: 'standard' })).toBe('classic');
    expect(bossBarOf({ ...DEFAULT_HUD, style: 'fantasy', bossBar: 'thin' })).toBe('thin');
  });

  it('warns about ammunition: a quarter of a magazine or less, or nothing left at all', () => {
    expect(ammoLow(null, 0, null)).toBeNull();
    expect(ammoLow(12, 12, 50)).toBeNull();
    expect(ammoLow(3, 12, 50)).toBe('low');
    expect(ammoLow(1, 8, 0)).toBe('low');
    expect(ammoLow(0, 8, 0)).toBe('empty');
    expect(ammoLow(0, 8, 16)).toBe('low');
    // A one-round weapon (a rocket launcher) is not "low" with its round in.
    expect(ammoLow(1, 1, 0)).toBeNull();
  });

  it('measures angles from the view: right is positive, the map y points down', () => {
    expect(relativeAngle(0, 0, 0, 10, 0)).toBeCloseTo(0);
    expect(relativeAngle(0, 0, 0, 0, 10)).toBeCloseTo(90);
    expect(relativeAngle(0, 0, 0, 0, -10)).toBeCloseTo(-90);
    expect(Math.abs(relativeAngle(0, 0, 0, -10, 0))).toBeCloseTo(180);
    expect(relativeAngle(0, 0, 270, 0, -10)).toBeCloseTo(0);
    expect(relativeAngle(0, 0, 350, 10, 0)).toBeCloseTo(10);
  });
});

describe('story documents and signs', () => {
  it('has the new document kinds, each with a paper style of its own', () => {
    const ids = DOC_KINDS.map((k) => k.id);
    for (const k of ['photo', 'map', 'lab', 'scroll', 'tablet', 'radio', 'codex', 'fragment', 'email', 'blueprint', 'hologram', 'evidence'] as const)
      expect(ids).toContain(k);
    const styles = new Set(DOC_STYLES.map((s) => s.id));
    for (const k of DOC_KINDS) expect(styles.has(k.style)).toBe(true);
    expect(SPOKEN_DOC_KINDS).toContain('audio');
    expect(CODEX_DOC_KINDS).toEqual(['codex', 'fragment']);
  });

  it('has sign templates for notices, posters, hazards and plaques', () => {
    const ids = SIGN_TEMPLATES.map((t) => t.id);
    for (const t of [
      'notice',
      'poster',
      'recruit',
      'wanted',
      'biohazard',
      'radiation',
      'voltage',
      'quarantine',
      'scrawl',
      'plaque',
      'street',
      'stone',
      'sector',
    ])
      expect(ids).toContain(t);
  });
});

describe('objectives', () => {
  const a = newObjective('Find the key', 'take', { thing: 'k1' });
  const b = newObjective('Open the vault', 'event', { event: 'e1' });
  const side = newObjective('Find the secret', 'secrets', { optional: true });
  const c = newObjective('Reach the exit', 'exit');
  const list = [a, side, b, c];

  it('in a chain, shows those done, the next one and side objectives', () => {
    expect(visibleObjectives(list, true, new Set()).map((o) => o.text)).toEqual(['Find the key', 'Find the secret']);
    expect(visibleObjectives(list, true, new Set([a.id])).map((o) => o.text)).toEqual(['Find the key', 'Find the secret', 'Open the vault']);
    expect(currentObjective(list, true, new Set([a.id]))?.id).toBe(b.id);
    expect(visibleObjectives(list, false, new Set())).toHaveLength(4);
  });

  it('are kept through save and load, and repaired', () => {
    const p = createProject('Test', buildTemplateLevel('starter-room', 'One'));
    p.levels[0].story = { ...emptyLevelStory(), objectives: list, chain: false };
    const back = roundTrip(p).levels[0].story;
    expect(back.objectives?.map((o) => o.text)).toEqual(list.map((o) => o.text));
    expect(back.chain).toBe(false);
    // An event goal whose event is not on the map loses the event; a wrong goal becomes "reach the exit".
    const fixed = normalizeLevelStory(
      {
        objectives: [
          { text: 'x', goal: 'event', event: 'missing' },
          { text: 'y', goal: 'dance' },
        ],
      },
      () => null,
    );
    expect(fixed.objectives?.[0].event).toBeNull();
    expect(fixed.objectives?.[1].goal).toBe('exit');
    expect(fixed.chain).toBe(true);
  });
});
