/**
 * Mission briefs (brief.ts) and place kinds (places.ts): the campaign planner's one interface with the map generator.
 * A brief's place, condition, mood, enemies, documents, people, objective and ending must all show in the map.
 */
import { describe, expect, it } from 'vitest';
import { buildOnce, generateMap, normalizeOptions, DEFAULT_CONTEXT } from './index';
import { addGenerated } from './project';
import { unknownIds } from './catalog';
import { PLACE_KINDS, PLACE_LIST, placeKindById } from './places';
import { ROOM_ARCHETYPES, LAYOUT_IDS } from './archetypes';
import { SETTING_IDS, THEMES } from './themes';
import type { MissionBrief } from './brief';
import { createProject } from '../defaults';
import { isEnemy } from '../things';
import { validateLevel } from '../validate';

const BRIEF: MissionBrief = {
  missionId: 'm03',
  title: 'The Night Ward',
  place: 'quarantined county hospital',
  placeKind: 'hospital',
  condition: 'damaged',
  atmosphere: 'tense',
  landmark: 'The broken atrium clock',
  objective: 'Find the ward records and get out through the ambulance bay.',
  enemies: ['zombie', 'bloater'],
  documents: [
    { id: 'chart', title: 'Patient chart 114', text: 'Fever, then nothing. Moved to the east wing at 02:10.', author: 'Dr. Vale', date: 'Day 004, 02:10', essential: true },
    { id: 'memo', title: 'Staff memo', text: 'Do not open the quarantine ward for anyone.', essential: true },
    { id: 'diary', title: 'A nurse’s diary', text: 'They told us it was the flu.', essential: false },
  ],
  characters: [
    { id: 'ines', name: 'Ines', role: 'nurse', friendly: true, lines: ['You came from outside?', 'The records are in the ward office.'] },
    { id: 'harlan', name: 'Harlan Moss', role: 'the one who caused it', friendly: false, lines: ['Nobody leaves.'] },
  ],
  ending: 'The ambulance bay door grinds open. The city beyond is dark.',
};

const opts = (brief?: MissionBrief, code = 'BRIF-0001') => ({ theme: 'zombie', mode: 'campaign' as const, size: 'medium' as const, complexity: 3, code, brief });
const things = (r: ReturnType<typeof generateMap>) => r.level.floors[0].things;

describe('place kinds', () => {
  it('cover every theme, with the zombie and horror places the owner asked for', () => {
    for (const t of THEMES) expect(PLACE_KINDS[t.id]?.length ?? 0, t.id).toBeGreaterThanOrEqual(5);
    const ids = PLACE_LIST.map((p) => p.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ['hospital', 'mall', 'prison', 'suburb', 'quarantine_zone', 'transit_hub', 'airport', 'bunker', 'lab', 'farmstead', 'settlement'])
      expect(placeKindById(id)?.theme, id).toBe('zombie');
    for (const id of ['haunted_house', 'asylum', 'monastery', 'research_station', 'excavation', 'ship']) expect(placeKindById(id)?.theme, id).toBe('horror');
  });

  it('only name rooms, props, archetypes, settings and layouts that exist', () => {
    expect(unknownIds()).toEqual([]);
    for (const p of PLACE_LIST) {
      expect(p.spaces.length, p.id).toBeGreaterThan(2);
      for (const s of p.spaces) expect(ROOM_ARCHETYPES[s], `${p.id}: ${s}`).toBeTruthy();
      for (const s of p.settings) expect(SETTING_IDS, p.id).toContain(s);
      for (const l of p.layouts) expect(LAYOUT_IDS, p.id).toContain(l);
      expect(p.rooms.core.length, p.id).toBeGreaterThan(0);
    }
  });
});

describe('mission briefs', () => {
  it('a map without a brief is the same as one with brief: undefined, and a brief is deterministic', () => {
    const a = generateMap(opts());
    const b = generateMap({ ...opts(), brief: undefined });
    expect(JSON.stringify(a.level)).toBe(JSON.stringify(b.level));
    const c = generateMap(opts(BRIEF));
    const d = generateMap(opts(BRIEF));
    expect(JSON.stringify([c.level, c.documents, c.dialogues, c.sequences])).toBe(JSON.stringify([d.level, d.documents, d.dialogues, d.sequences]));
  });

  it('builds the place the brief names, and the map passes every check', () => {
    const r = buildOnce(normalizeOptions(opts(BRIEF)), DEFAULT_CONTEXT, 0);
    expect(r.resolved.place).toBe('hospital');
    const place = placeKindById('hospital')!;
    const own = new Set(Object.values(place.rooms).flat());
    const rooms = r.plan.areas.filter((a) => a.kind === 'room');
    const fromPlace = rooms.filter((a) => own.has(r.built.looks[a.id].preset)).length;
    expect(fromPlace / rooms.length).toBeGreaterThan(0.9);
    const full = generateMap(opts(BRIEF));
    expect(full.check.failures).toEqual([]);
    expect(full.ok).toBe(true);
  });

  it('keeps to the enemies it lists', () => {
    const r = generateMap(opts(BRIEF));
    const foes = things(r).filter((t) => isEnemy(t.type) && !t.props.boss);
    expect(foes.length).toBeGreaterThan(3);
    for (const t of foes) expect(['enemy_zombie', 'enemy_bloater']).toContain(t.type);
  });

  it('places essential documents on the main route and optional ones off it, with ids made from the brief', () => {
    const b = buildOnce(normalizeOptions(opts(BRIEF)), DEFAULT_CONTEXT, 0);
    const docs = b.level.floors[0].things.filter((t) => t.type === 'document');
    expect(docs.length).toBe(3);
    const areaOf = (t: { x: number; y: number }) => b.plan.areas.find((a) => t.x >= a.rect.x && t.x < a.rect.x + a.rect.w && t.y >= a.rect.y && t.y < a.rect.y + a.rect.h);
    for (const t of docs) {
      const d = b.documents.find((x) => x.id === t.props.doc)!;
      expect(d.id).toMatch(/^doc_b_m03_/);
      const a = areaOf(t);
      if (d.title === 'Patient chart 114' || d.title === 'Staff memo') expect(a?.main, d.title).toBe(true);
      else expect(a?.main ?? false, d.title).toBe(false);
    }
    expect(b.documents.find((d) => d.id === 'doc_b_m03_chart')?.author).toBe('Dr. Vale');
  });

  it('turns friendly people into people to talk to, names the boss after the foe, and uses the objective and ending', () => {
    const r = generateMap({ ...opts(BRIEF), boss: true });
    const npc = things(r).find((t) => t.type === 'npc')!;
    expect(npc.props.name).toBe('Ines');
    const dlg = r.dialogues!.find((d) => d.id === npc.props.dialogue)!;
    expect(dlg.lines.map((l) => l.text)).toEqual(BRIEF.characters![0].lines);
    expect(r.speakers!.some((s) => s.id === dlg.lines[0].speaker && s.name === 'Ines')).toBe(true);
    expect(things(r).find((t) => t.props.boss)?.props.name).toBe('Harlan Moss');
    const obj = r.level.story.objectives![0];
    expect(obj.text).toBe(BRIEF.objective);
    expect(things(r).find((t) => t.id === obj.thing)?.type).toBe('exit');
    expect(r.sequences![0].slides[0].text).toBe(BRIEF.ending);
    expect(r.level.story.outro).toBe(r.sequences![0].id);
    expect(things(r).some((t) => t.type === 'sign_post' && t.props.text === BRIEF.landmark)).toBe(true);
    const story = { sequences: r.sequences!, documents: r.documents, speakers: r.speakers!, dialogues: r.dialogues! };
    expect(validateLevel(r.level, () => true, story).filter((p) => /npc-silent|dialogue|document/.test(p.id))).toEqual([]);
  });

  it('a ruined place is darker and more broken than an intact one; an action map has more enemies than a calm one', () => {
    const light = (r: ReturnType<typeof generateMap>) => {
      const c = r.level.floors[0].cells.filter((x) => x.kind === 'floor');
      return c.reduce((s, x) => s + x.light, 0) / c.length;
    };
    const decay = /debris|cracks|plaster|glass|puddle|moss|leak/;
    const ruined = generateMap(opts({ ...BRIEF, condition: 'ruined' }, 'BRIF-0002'));
    const intact = generateMap(opts({ ...BRIEF, condition: 'intact' }, 'BRIF-0002'));
    expect(light(ruined)).toBeLessThan(light(intact));
    const broken = (r: ReturnType<typeof generateMap>) => things(r).filter((t) => decay.test(String(t.props.art ?? ''))).length;
    expect(broken(ruined)).toBeGreaterThan(broken(intact) + 5);
    expect(things(intact).some((t) => /body|corpse/.test(String(t.props.art ?? '')))).toBe(false);
    const foes = (r: ReturnType<typeof generateMap>) => things(r).filter((t) => isEnemy(t.type)).length;
    const calm = generateMap(opts({ ...BRIEF, atmosphere: 'calm', combat: 0.2 }, 'BRIF-0003'));
    const action = generateMap(opts({ ...BRIEF, atmosphere: 'action', combat: 0.9 }, 'BRIF-0003'));
    expect(foes(action)).toBeGreaterThan(foes(calm) * 1.4);
  });

  it('adding the same mission twice to a project updates its story items instead of copying them', () => {
    const r = generateMap(opts(BRIEF));
    const p0 = createProject('Brief test');
    let p = addGenerated(p0, r).project;
    p = addGenerated(p, generateMap(opts(BRIEF))).project;
    expect(p.levels.length).toBe(p0.levels.length + 2);
    expect(p.story.documents.filter((d) => d.id === 'doc_b_m03_chart').length).toBe(1);
    expect(p.story.dialogues.filter((d) => d.id.startsWith('dlg_b_m03_')).length).toBe(1);
    expect(p.story.sequences.filter((s) => s.id === 'seq_b_m03_end').length).toBe(1);
  });
});
