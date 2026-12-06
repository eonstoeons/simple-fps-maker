/** Story, episodes and campaigns, exports, phone controls and windows: the rules under the 0.6 features. */
import { describe, expect, it } from 'vitest';
import { createProject } from './defaults';
import { makePlan, newCampaign, newEpisode, nextPos, parseTarget, targetKey } from './campaign';
import { exportProblems, packageIdProblem } from './exporting';
import { validateLevel as levelProblems } from './validate';
import { normalizeProject, serializeProject } from './normalize';
import { cellAt, createRoom, placeWindow, removeWindow } from './ops';
import { setMapPlayerStart } from './maps';
import { newCutscene, newDocument, newEvent, newSequence, newSlide } from './story';
import { defaultTouchLayout, normalizeTouchLayout, stickInput } from './touch';
import { buildTemplateLevel } from './templates';
import { StoryRunner, type Cam, type StoryHost } from '../runtime/storyRunner';
import type { EventAction } from './story';

const roundTrip = <T>(p: T) => normalizeProject(JSON.parse(serializeProject(p as never))).project;

function project() {
  const p = createProject('Test', buildTemplateLevel('two-rooms', 'One'));
  p.levels.push(buildTemplateLevel('starter-room', 'Two'));
  return p;
}

describe('story data', () => {
  it('keeps sequences, documents, events and cutscenes through save and load', () => {
    const p = project();
    const seq = { ...newSequence('Opening'), slides: [newSlide({ title: 'Hello', text: 'World' })] };
    const doc = { ...newDocument('Diary', 'diary'), title: 'Day 1' };
    p.story = { sequences: [seq], documents: [doc], speakers: [], dialogues: [] };
    const cut = { ...newCutscene('Look'), steps: [{ do: 'wait' as const, seconds: 2 }] };
    const ev = {
      ...newEvent('Start', 'start'),
      actions: [
        { do: 'sequence' as const, id: seq.id },
        { do: 'cutscene' as const, id: cut.id },
      ],
    };
    p.levels[0].story = { intro: seq.id, outro: null, events: [ev], cutscenes: [cut] };
    const back = roundTrip(p);
    expect(back.story.sequences[0].slides[0].title).toBe('Hello');
    expect(back.story.documents[0].title).toBe('Day 1');
    expect(back.levels[0].story.intro).toBe(seq.id);
    expect(back.levels[0].story.events[0].actions).toHaveLength(2);
    expect(back.levels[0].story.cutscenes[0].steps).toEqual([{ do: 'wait', seconds: 2 }]);
  });

  it('drops references to story that no longer exists, and repairs damaged parts', () => {
    const p = project();
    const raw = JSON.parse(serializeProject(p));
    raw.levels[0].story = {
      intro: 'seq_gone',
      outro: 42,
      events: [
        {
          id: 'e1',
          name: 'Bad',
          trigger: { kind: 'nonsense' },
          actions: [{ do: 'sequence', id: 'seq_gone' }, { do: 'explode' }, { do: 'message', text: 'ok' }],
        },
      ],
      cutscenes: 'nope',
    };
    raw.story = { sequences: [{ id: 's1', slides: 'x' }], documents: null };
    const { project: back } = normalizeProject(raw);
    const ls = back.levels[0].story;
    expect(ls.intro).toBeNull();
    expect(ls.outro).toBeNull();
    expect(ls.cutscenes).toEqual([]);
    expect(ls.events[0].actions).toEqual([{ do: 'message', text: 'ok' }]);
    // A sequence always has at least one slide.
    expect(back.story.sequences[0].slides.length).toBeGreaterThan(0);
    expect(back.story.documents).toEqual([]);
  });
});

describe('episodes and campaigns', () => {
  it('plans every map in order, starting with the start map', () => {
    const p = project();
    p.settings.startLevelId = p.levels[1].id;
    const plan = makePlan(p, { kind: 'maps' });
    expect(plan.episodes[0].levels).toEqual([p.levels[1].id, p.levels[0].id]);
  });

  it('goes through a campaign episode by episode', () => {
    const p = project();
    const a = newEpisode('A', [p.levels[0].id, p.levels[1].id]);
    const b = newEpisode('B', [p.levels[1].id]);
    p.episodes = [a, b];
    const c = newCampaign('C', [a.id, b.id], 'hard');
    p.campaigns = [c];
    const plan = makePlan(p, { kind: 'campaign', id: c.id });
    expect(plan.title).toBe('C');
    expect(plan.difficulty.default).toBe('hard');
    let pos = { episode: 0, level: 0 };
    const steps: boolean[] = [];
    for (let n = nextPos(plan, pos); n; n = nextPos(plan, pos)) {
      steps.push(n.newEpisode);
      pos = n.pos;
    }
    expect(steps).toEqual([false, true]);
    expect(pos).toEqual({ episode: 1, level: 0 });
  });

  it('reads and writes what to play', () => {
    for (const k of ['maps', 'map:lvl_1', 'episode:eps_1', 'campaign:cmp_1']) expect(targetKey(parseTarget(k))).toBe(k);
    expect(parseTarget('rubbish')).toEqual({ kind: 'maps' });
    expect(parseTarget(7)).toEqual({ kind: 'maps' });
  });

  it('removes deleted maps from episodes and deleted episodes from campaigns when loading', () => {
    const p = project();
    const e = newEpisode('E', [p.levels[0].id, 'lvl_gone']);
    p.episodes = [e];
    p.campaigns = [newCampaign('C', [e.id, 'eps_gone'])];
    const back = roundTrip(p);
    expect(back.episodes[0].levels).toEqual([p.levels[0].id]);
    expect(back.campaigns[0].episodes).toEqual([e.id]);
  });
});

describe('export checks', () => {
  it('refuses an empty campaign or episode, and map errors', () => {
    const p = project();
    const e = newEpisode('Empty', []);
    p.episodes = [e];
    const c = newCampaign('C', [e.id]);
    p.campaigns = [c];
    const none = () => [] as string[];
    const has = () => true;
    expect(exportProblems(p, { kind: 'maps' }, 'html', none, has).filter((x) => x.severity === 'error')).toEqual([]);
    const errs = exportProblems(p, { kind: 'campaign', id: c.id }, 'html', none, has).filter((x) => x.severity === 'error');
    expect(errs.map((x) => x.message).join(' ')).toContain('has no maps');
    const broken = exportProblems(p, { kind: 'maps' }, 'html', (id) => (id === p.levels[0].id ? ['No player start.'] : []), has);
    expect(broken.some((x) => x.severity === 'error' && x.message.includes('No player start.'))).toBe(true);
  });

  it('checks Android app ids', () => {
    expect(packageIdProblem('com.example.game')).toBe('');
    expect(packageIdProblem('game')).not.toBe('');
    expect(packageIdProblem('com.1bad.game')).not.toBe('');
    expect(packageIdProblem('com.example.my-game')).not.toBe('');
  });
});

describe('phone controls', () => {
  it('repairs a damaged layout and keeps positions on the screen', () => {
    const l = normalizeTouchLayout({ size: 99, opacity: -1, positions: { fire: { x: 5, y: -2 }, jump: 'x' } });
    expect(l.size).toBeLessThanOrEqual(1.6);
    expect(l.opacity).toBeGreaterThanOrEqual(0.2);
    expect(l.positions.fire!.x).toBeLessThanOrEqual(1);
    expect(l.positions.fire!.y).toBeGreaterThanOrEqual(0);
    expect(l.positions.jump).toEqual(defaultTouchLayout().positions.jump);
  });

  it('ignores small stick movements and runs at full throw', () => {
    const layout = { deadZone: 0.15, moveSpeed: 1 };
    expect(stickInput(5, 0, 100, layout)).toEqual({ x: 0, y: 0, run: false });
    const full = stickInput(0, -100, 100, layout);
    expect(full.y).toBeLessThan(-0.9);
    expect(full.run).toBe(true);
  });
});

describe('windows', () => {
  it('cuts a window into a wall between two rooms, refuses other places, and fills it back in', () => {
    let f = buildTemplateLevel('empty', 'W').floors[0];
    f = createRoom(f, { x: 2, y: 2, w: 6, h: 6 }, { wall: 'w', floor: 'f', ceiling: 'c', floorHeight: 0, ceilingHeight: 8 });
    f = createRoom(f, { x: 7, y: 2, w: 6, h: 6 }, { wall: 'w', floor: 'f', ceiling: 'c', floorHeight: 0, ceilingHeight: 8 });
    expect(cellAt(f, 7, 4)!.kind).toBe('wall');
    expect(typeof placeWindow(f, { x: 4, y: 4 }, 'small')).toBe('string'); // open floor
    expect(typeof placeWindow(f, { x: 2, y: 4 }, 'small')).toBe('string'); // outer wall, nothing outside
    const w = placeWindow(f, { x: 7, y: 4 }, 'small');
    if (typeof w === 'string') throw new Error(w);
    const c = cellAt(w, 7, 4)!;
    expect(c).toMatchObject({ kind: 'floor', window: true, floorHeight: 3, ceilingHeight: 6, wall: 'w' });
    const large = placeWindow(f, { x: 7, y: 4 }, 'large');
    if (typeof large === 'string') throw new Error(large);
    expect(cellAt(large, 7, 4)!.ceilingHeight).toBe(7);
    // A window is not a problem: not a low ceiling, not a place the player cannot reach.
    const base = buildTemplateLevel('empty', 'W');
    const level = setMapPlayerStart({ ...base, floors: [{ ...w, id: base.floors[0].id }] }, base.floors[0].id, { x: 4, y: 4 }, 0);
    const probs = levelProblems(level, () => true).filter((x) => (x.cells ?? []).includes(4 * w.width + 7));
    expect(probs.map((x) => x.message)).toEqual([]);
    const back = removeWindow(w, { x: 7, y: 4 });
    expect(cellAt(back, 7, 4)!.kind).toBe('wall');
    expect(cellAt(back, 7, 4)!.window).toBeFalsy();
  });
});

describe('story runner', () => {
  function host(at: { x: number; y: number }, acted: EventAction[]): StoryHost {
    const cam: Cam = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
    return {
      playerAt: () => ({ ...at, floor: 0 }),
      floorIndex: () => 0,
      enemiesLeft: () => 1,
      act: (a) => acted.push(a),
      camera: () => cam,
      eyeAt: () => 5,
      walk: () => {},
      talking: () => false,
      stopTalk: () => {},
    };
  }

  it('fires start, area, time and use events, once or every time', () => {
    const acted: EventAction[] = [];
    const at = { x: 1, y: 1 };
    const msg = (text: string): EventAction => ({ do: 'message', text });
    const events = [
      { ...newEvent('s', 'start'), actions: [msg('start')] },
      { ...newEvent('e', 'enter'), trigger: { kind: 'enter' as const, area: { floor: 'f', x: 5, y: 5, w: 2, h: 2 } }, actions: [msg('enter')] },
      { ...newEvent('t', 'time'), trigger: { kind: 'time' as const, seconds: 3 }, actions: [msg('time')] },
      { ...newEvent('u', 'use'), trigger: { kind: 'use' as const, thing: 'sw1' }, actions: [msg('use')], once: false },
    ];
    const r = new StoryRunner(host(at, acted), events, []);
    r.start();
    r.tick(1);
    at.x = 5.5;
    at.y = 5.5;
    r.tick(1);
    r.tick(1.5);
    r.notify('use', { thing: 'sw1' });
    r.notify('use', { thing: 'other' });
    r.notify('use', { thing: 'sw1' });
    expect(acted.map((a) => (a.do === 'message' ? a.text : a.do))).toEqual(['start', 'enter', 'time', 'use', 'use']);
  });

  it('plays a cutscene step by step and runs what is left when skipped', () => {
    const acted: EventAction[] = [];
    const cut = {
      ...newCutscene('c'),
      steps: [
        { do: 'text' as const, text: 'Hello', seconds: 2 },
        { do: 'message' as const, text: 'after' },
      ],
    };
    const r = new StoryRunner(host({ x: 1, y: 1 }, acted), [], [cut]);
    r.start();
    expect(r.playById(cut.id)).toBe(true);
    r.tickCutscene(0.5);
    expect(r.cutscene?.caption).toBe('Hello');
    r.skip();
    expect(r.cutscene).toBeNull();
    expect(acted).toEqual([{ do: 'message', text: 'after' }]);
  });

  it('waits for a dialogue in a cutscene, and runs flag and finish events', () => {
    const acted: EventAction[] = [];
    let talking = false;
    let stopped = 0;
    const h = { ...host({ x: 1, y: 1 }, acted), talking: () => talking, stopTalk: () => stopped++ };
    h.act = (a) => {
      acted.push(a);
      if (a.do === 'dialogue') talking = true;
    };
    const cut = {
      ...newCutscene('c'),
      steps: [
        { do: 'dialogue' as const, id: 'dlg_1' },
        { do: 'message' as const, text: 'after' },
      ],
    };
    const events = [
      { ...newEvent('f', 'flag'), trigger: { kind: 'flag' as const, flag: 'door_open' }, actions: [{ do: 'message' as const, text: 'flag' }] },
      { ...newEvent('x', 'finish'), actions: [{ do: 'message' as const, text: 'finish' }] },
    ];
    const r = new StoryRunner(h, events, [cut]);
    r.start();
    r.playById(cut.id);
    r.tickCutscene(5);
    expect(r.cutscene).not.toBeNull(); // still talking
    talking = false;
    r.tickCutscene(0.1);
    r.tickCutscene(0.1);
    expect(r.cutscene).toBeNull();
    r.notify('flag', { flag: 'other' });
    r.notify('flag', { flag: 'door_open' });
    r.notify('finish', {});
    expect(acted.map((a) => (a.do === 'message' ? a.text : a.do))).toEqual(['dialogue', 'after', 'flag', 'finish']);
    // Skipping a cutscene stops its dialogue.
    r.playById(cut.id);
    expect(talking).toBe(true);
    r.skip();
    expect(stopped).toBe(1);
  });
});
