/**
 * CKQA: a generated story campaign (campaigngen) played through a checkpoint after a scripted event, in Normal
 * Checkpoints and in Persistent World Respawn. Deaths go through Game.backToCheckpoint as the death screen does.
 * - Event, then checkpoint, then death: the event stays played in both modes and does not play again when its place
 *   is crossed again (no second line, message or gift).
 * - Checkpoint, then event, then death: Normal rewinds it (it can play again, once, and gives the same as before);
 *   Persistent keeps it played (no second time).
 * - The map's opening events (start, time) never play again after a comeback.
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planCampaign } from './campaigngen/bible';
import { buildCampaign } from './campaigngen/build';
import { createProjectFromTemplate } from './templates';
import { headlessGame } from './playable/headless';
import { isEnemy } from './things';
import type { GameEvent } from './story';
import type { Level, Project } from './types';
import type { Game } from '../runtime/game';

type Mode = 'normal' | 'persistent';
const CAMPAIGNS = [
  { genre: 'horror', seed: 'CKQA-ST-1' },
  { genre: 'zombie', seed: 'CKQA-ST-2' },
] as const;

const built = new Map<string, { project: Project; maps: Level[] }>();
function campaign(i: number): { project: Project; maps: Level[] } {
  const c = CAMPAIGNS[i];
  let b = built.get(c.seed);
  if (!b) {
    const plan = planCampaign({ length: 2, genre: c.genre, seed: c.seed, mapSize: 'small', checkpoints: 'many' }).bible;
    const r = buildCampaign(createProjectFromTemplate('CKQA story campaign', 'starter-room'), plan);
    const maps = r.record.built.map((x) => r.project.levels.find((l) => l.id === x.levelId)!).filter(Boolean);
    b = { project: r.project, maps };
    built.set(c.seed, b);
  }
  return b;
}

/**
 * The map without the enemies its story does not name (so a player waiting for a timed line, or standing in a room,
 * is not killed first): a test of the story, not of the fights. Enemies an event shows, or a kill triggers on, stay.
 */
function calm(level: Level): Level {
  const named = new Set<string>();
  for (const e of level.story.events) {
    if (e.trigger.thing) named.add(e.trigger.thing);
    for (const a of e.actions) if ('thing' in a && typeof a.thing === 'string') named.add(a.thing);
  }
  for (const o of level.story.objectives ?? []) if (o.thing) named.add(o.thing);
  return { ...level, floors: level.floors.map((f) => ({ ...f, things: f.things.filter((t) => !isEnemy(t.type) || named.has(t.id)) })) };
}

function play(project: Project, level: Level, mode: Mode): { g: Game; messages: string[]; runs: string[] } {
  const settings = { ...project.settings };
  // The comeback top-up (a knife, some ammo) is its own feature (ckqa-world covers it); left out so gifts count only the story's.
  delete settings.preventResourceSoftlocks;
  if (mode === 'persistent') settings.checkpointRespawn = 'persistent';
  else delete settings.checkpointRespawn;
  const g = headlessGame(calm(level), { settings, story: project.story });
  const messages: string[] = [];
  g.onMessage = (m) => messages.push(m);
  // Every time an event actually runs its actions (the fired list alone cannot show a second run). The runner is asked
  // each time its trigger happens (walking into its area again, say); a one-time event already fired does nothing then.
  const runs: string[] = [];
  const runner = g.storyRunner as unknown as { fire: (e: GameEvent) => void; fired: Set<string> };
  const fire0 = runner.fire.bind(runner);
  runner.fire = (e) => {
    if (!(e.once && runner.fired.has(e.id))) runs.push(e.id);
    fire0(e);
  };
  g.simulate({}, 0.2);
  settle(g);
  return { g, messages, runs };
}

/** Lines, questions and cutscenes run to their ends (talk does not move on by itself without a screen). */
function settle(g: Game): void {
  for (let i = 0; i < 400; i++) {
    if (g.dead) return;
    if (g.talk.active) {
      g.talk.next();
      g.talk.choose(0);
    } else if (g.storyRunner.busy) g.skipCutscene();
    else return;
    g.simulate({}, 0.05);
  }
}

const story = (g: Game) => {
  const s = g.state().story;
  return { fired: [...s.fired].sort(), flags: [...s.flags].sort(), hidden: [...s.hidden].sort(), read: [...s.read].sort() };
};
const goods = (g: Game) => {
  const s = g.state();
  return { owned: [...s.owned].sort(), reserve: s.reserve, keys: [...s.keys].sort() };
};

/**
 * The map's one-time scripted events this test can make happen, as a player would: the map starting ('start'), a
 * time into the map ('time', up to 130 s), walking into an area or onto a thing ('enter', 'pickup', 'artifact'),
 * reading or using a thing ('read', 'use'). Never ones that leave the map. Kill, door and flag triggers are left out.
 */
type Scripted = { ev: GameEvent; how: 'start' | 'time' | 'walk' | 'use'; floor: number; x: number; y: number; seconds: number };
function scripted(level: Level): Scripted[] {
  const out: Scripted[] = [];
  const thing = (id: string | undefined) => {
    for (const [floor, f] of level.floors.entries()) {
      const th = f.things.find((q) => q.id === id);
      if (th) return { floor, x: th.x, y: th.y };
    }
    return null;
  };
  for (const ev of level.story.events) {
    if (!ev.once || ev.actions.some((a) => a.do === 'end' || a.do === 'goto')) continue;
    const t = ev.trigger;
    if (t.kind === 'start') out.push({ ev, how: 'start', floor: 0, x: 0, y: 0, seconds: 0 });
    else if (t.kind === 'time' && (t.seconds ?? 0) <= 310) out.push({ ev, how: 'time', floor: 0, x: 0, y: 0, seconds: t.seconds ?? 0 });
    else if (t.kind === 'enter' && t.area) {
      const floor = level.floors.findIndex((f) => f.id === t.area!.floor);
      if (floor >= 0) out.push({ ev, how: 'walk', floor, x: t.area.x + t.area.w / 2, y: t.area.y + t.area.h / 2, seconds: 0 });
    } else if (t.kind === 'pickup' || t.kind === 'artifact') {
      // Taken by pressing use beside it, or by walking onto it (the use step ends by walking onto it).
      const at = thing(t.thing);
      if (at) out.push({ ev, how: 'use', ...at, seconds: 0 });
    } else if (t.kind === 'read' || t.kind === 'use') {
      const at = thing(t.thing);
      if (at) out.push({ ev, how: 'use', ...at, seconds: 0 });
    }
  }
  return out;
}
/**
 * Events whose actions can all happen twice (doors, show/hide, light, sound, music, a message): by the lock-in rule
 * (ST-08, CKP-23; game.ts reopenLockIns) such a trap is re-armed after a death that it shut the player off by, and goes
 * off again when they walk back in ("the fight starts again"). Never one with a line, a gift, a document or a flag.
 */
const REARMABLE = new Set(['door', 'show', 'hide', 'light', 'sound', 'music', 'message']);
const rearmable = (ev: GameEvent | undefined) => !!ev && ev.actions.every((a) => REARMABLE.has(a.do));
const fired = (g: Game, e: Scripted) => g.state().story.fired.includes(e.ev.id);
/** Make the event happen (or try to again). True when it has happened. */
function fire(g: Game, e: Scripted): boolean {
  if (e.how === 'time') {
    for (let i = 0; i < (e.seconds + 3) * 2 && !fired(g, e) && !g.dead; i++) {
      g.simulate({}, 0.5);
      settle(g);
    }
  } else if (e.how === 'walk') goTo(g, e);
  else if (e.how === 'use') {
    // Stand next to it, facing it, and press use (E): each side in turn, near and a little further.
    for (const r of [0.9, 1.3])
      for (let k = 0; k < 8 && !fired(g, e) && !g.dead; k++) {
        const a = (k * Math.PI) / 4;
        g.teleport(e.x + Math.cos(a) * r, e.y + Math.sin(a) * r, e.floor);
        g.simulate({}, 0.05);
        g.player.yaw = Math.atan2(e.y - g.player.y, e.x - g.player.x);
        g.use();
        g.simulate({}, 0.1);
        settle(g);
      }
    if (!fired(g, e)) goTo(g, e);
  }
  settle(g);
  return fired(g, e);
}
function checkpoints(level: Level): { n: number; floor: number; x: number; y: number }[] {
  const out: { n: number; floor: number; x: number; y: number }[] = [];
  level.floors.forEach((f, floor) => {
    for (const t of f.things) if (t.type === 'checkpoint') out.push({ n: Number(t.props.order) || 0, floor, x: t.x, y: t.y });
  });
  return out.sort((a, b) => a.n - b.n);
}

/** Stand on a spot (a short wait for what is there to happen). */
function goTo(g: Game, p: { floor: number; x: number; y: number }): void {
  g.teleport(p.x, p.y, p.floor);
  for (let i = 0; i < 10; i++) g.simulate({}, 0.1);
  settle(g);
}
function reach(g: Game, cp: { n: number; floor: number; x: number; y: number }): boolean {
  g.teleport(cp.x, cp.y, cp.floor);
  for (let i = 0; i < 30 && g.state().checkpoint !== cp.n && !g.dead; i++) {
    g.simulate({}, 0.1);
    settle(g);
  }
  return g.state().checkpoint === cp.n;
}
function dieAndComeBack(g: Game): void {
  g.damage(100000);
  g.simulate({}, 0.5);
  expect(g.dead).toBe(true);
  expect(g.backToCheckpoint()).toBe(true);
  g.simulate({}, 0.2);
  settle(g);
}

/** Every (campaign, map, event, checkpoint) case this test plays, with what was seen (written to LOG). */
const seen: string[] = [];
const LOG = '.agents/ckqa/story.txt';
writeFileSync(LOG, '');

describe('CKQA: a story campaign through a checkpoint after a scripted event', () => {
  for (const [ci] of CAMPAIGNS.entries())
    for (const mode of ['normal', 'persistent'] as const) {
      it(`campaign ${CAMPAIGNS[ci].seed} (${CAMPAIGNS[ci].genre}), ${mode}: an event played before the checkpoint stays played after dying and never plays again`, () => {
        const { project, maps } = campaign(ci);
        expect(maps.length).toBe(2);
        let played = 0;
        for (const level of maps) {
          const cps = checkpoints(level);
          const evs = scripted(level);
          if (mode === 'normal')
            seen.push(
              `${CAMPAIGNS[ci].seed} ${level.name}: ${cps.length} checkpoints; events ${level.story.events.map((e) => `${e.trigger.kind}${e.once ? '' : '(again)'}:${e.actions.map((a) => a.do).join('+')}`).join(', ')}`,
            );
          if (!cps.length) continue;
          for (const e of evs.slice(0, 4)) {
            const { g, messages, runs } = play(project, level, mode);
            const opening = story(g).fired;
            if (!fire(g, e) || g.dead) {
              seen.push(`  ${mode} ${e.ev.name} (${e.ev.trigger.kind}): could not make it happen${g.dead ? ' (died)' : ''}`);
              continue;
            }
            const cp = cps[cps.length - 1];
            if (!reach(g, cp) || g.dead) {
              seen.push(`  ${mode} ${e.ev.name}: checkpoint ${cp.n} not reached`);
              continue;
            }
            const atCp = { story: story(g), goods: goods(g) };
            dieAndComeBack(g);
            const back = { story: story(g), goods: goods(g) };
            expect(back.story, `${level.name} ${mode}: the story after the comeback (event ${e.ev.name} before checkpoint ${cp.n})`).toEqual(atCp.story);
            expect(back.goods.owned).toEqual(atCp.goods.owned);
            for (const id of opening) expect(back.story.fired).toContain(id);
            expect(g.talk.active, 'a line playing again right after the comeback').toBe(false);
            // Do what set it off again (cross the place, read it again, wait): nothing happens a second time.
            const msgs = messages.length;
            const before = { story: story(g), goods: goods(g) };
            fire(g, e);
            expect(g.talk.active).toBe(false);
            if (!rearmable(e.ev)) expect(messages.slice(msgs), `${level.name} ${mode}: messages when ${e.ev.name} is crossed again`).toEqual([]);
            expect(story(g).fired).toEqual(before.story.fired);
            expect(goods(g).owned).toEqual(before.goods.owned);
            expect(goods(g).reserve, `${level.name} ${mode}: ${e.ev.name} gave again`).toEqual(before.goods.reserve);
            // Each one-time event ran once in all: this one and the map's opening ones.
            const many = [...new Set(runs)].filter((id) => runs.filter((x) => x === id).length > 1);
            const twice = many.filter((id) => {
              const v = level.story.events.find((q) => q.id === id);
              return v?.once && !rearmable(v);
            });
            expect(twice, `${level.name} ${mode}: one-time events with a line, gift or flag run more than once`).toEqual([]);
            if (!rearmable(e.ev)) expect(runs.filter((x) => x === e.ev.id).length).toBe(1);
            played++;
            seen.push(
              `  ${mode} ${e.ev.name} (${e.ev.trigger.kind}; ${e.ev.actions.map((a) => a.do).join('+')}) then checkpoint ${cp.n}, died: kept, ran ${runs.filter((x) => x === e.ev.id).length}x${many.length ? `; ran again: ${many.join(', ')}` : ''}`,
            );
          }
        }
        appendFileSync(LOG, `${CAMPAIGNS[ci].seed} ${mode}, event then checkpoint (${played} played):\n${seen.splice(0).join('\n')}\n`);
        expect(played, 'events played through a checkpoint').toBeGreaterThan(0);
      }, 240_000);

      it(`campaign ${CAMPAIGNS[ci].seed} (${CAMPAIGNS[ci].genre}), ${mode}: an event played after the checkpoint is ${mode === 'normal' ? 'rewound and can play again once' : 'kept and never plays again'}`, () => {
        const { project, maps } = campaign(ci);
        let played = 0;
        for (const level of maps) {
          const cps = checkpoints(level);
          if (!cps.length) continue;
          for (const e of scripted(level).filter((x) => x.how !== 'start').slice(0, 4)) {
            const { g, messages, runs } = play(project, level, mode);
            const cp = cps[0];
            if (!reach(g, cp)) {
              seen.push(`  ${mode} checkpoint ${cp.n} not reached`);
              continue;
            }
            const s0 = { story: story(g), goods: goods(g) };
            if (s0.story.fired.includes(e.ev.id)) continue; // the checkpoint's own place set it off
            if (!fire(g, e) || g.dead) {
              seen.push(`  ${mode} ${e.ev.name} (${e.ev.trigger.kind}): could not make it happen after the checkpoint${g.dead ? ' (died)' : ''}`);
              continue;
            }
            const s1 = { story: story(g), goods: goods(g) };
            dieAndComeBack(g);
            const back = story(g);
            if (mode === 'normal') expect(back, `${level.name}: Normal rewinds ${e.ev.name}`).toEqual(s0.story);
            else expect(back, `${level.name}: Persistent keeps ${e.ev.name}`).toEqual(s1.story);
            const msgs = messages.length;
            fire(g, e);
            if (mode === 'normal') {
              // It plays again (once), and ends as it did the first time.
              expect(story(g).fired, `${level.name}: ${e.ev.name} played again`).toEqual(s1.story.fired);
              expect(story(g).flags).toEqual(s1.story.flags);
              expect(goods(g).owned).toEqual(s1.goods.owned);
              fire(g, e);
              if (!rearmable(e.ev)) expect(runs.filter((x) => x === e.ev.id).length, `${level.name}: ${e.ev.name} runs (first, again after the rewind, then no more)`).toBe(2);
            } else {
              expect(story(g), `${level.name}: ${e.ev.name} crossed again`).toEqual(s1.story);
              expect(g.talk.active).toBe(false);
              expect(goods(g).owned).toEqual(s1.goods.owned);
              if (!rearmable(e.ev)) {
                expect(messages.slice(msgs)).toEqual([]);
                expect(runs.filter((x) => x === e.ev.id).length, `${level.name}: ${e.ev.name} runs`).toBe(1);
              }
            }
            played++;
            seen.push(
              `  ${mode} checkpoint ${cp.n} then ${e.ev.name} (${e.ev.trigger.kind}; ${e.ev.actions.map((a) => a.do).join('+')}), died: ${mode === 'normal' ? 'rewound, played again' : 'kept'}; ran ${runs.filter((x) => x === e.ev.id).length}x`,
            );
          }
        }
        appendFileSync(LOG, `${CAMPAIGNS[ci].seed} ${mode}, checkpoint then event (${played} played):\n${seen.splice(0).join('\n')}\n`);
        expect(played, 'events played after a checkpoint').toBeGreaterThan(0);
      }, 240_000);
    }
});
