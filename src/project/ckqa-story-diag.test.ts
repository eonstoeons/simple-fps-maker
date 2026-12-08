/** CKQA diagnosis (temporary): which one-time event ran twice in the story campaign test, when, and why. Writes .agents/ckqa/story-diag.txt. */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { planCampaign } from './campaigngen/bible';
import { buildCampaign } from './campaigngen/build';
import { createProjectFromTemplate } from './templates';
import { headlessGame } from './playable/headless';
import type { GameEvent } from './story';
import type { Game } from '../runtime/game';

it('diagnosis', () => {
  const out: string[] = [];
  const plan = planCampaign({ length: 2, genre: 'horror', seed: 'CKQA-ST-1', mapSize: 'small', checkpoints: 'many' }).bible;
  const r = buildCampaign(createProjectFromTemplate('CKQA story campaign', 'starter-room'), plan);
  for (const b of r.record.built) {
    const level = r.project.levels.find((l) => l.id === b.levelId)!;
    out.push(`MAP ${level.name}`);
    const things = level.floors.flatMap((f, i) => f.things.map((t) => ({ ...t, fl: i })));
    for (const t of things.filter((q) => q.type === 'checkpoint')) out.push(`  checkpoint ${t.props.order} at ${t.x},${t.y} floor ${t.fl}`);
    for (const e of level.story.events)
      out.push(
        `  event ${e.id} "${e.name}" once=${e.once} trigger=${JSON.stringify(e.trigger)} actions=${JSON.stringify(e.actions)} shows=${e.actions
          .filter((a) => a.do === 'show')
          .map((a) => {
            const t = things.find((q) => q.id === (a as { thing: string }).thing);
            return t ? `${t.type}@${t.x},${t.y}${t.props.hidden ? ' hidden' : ''}` : '?';
          })
          .join(' ')}`,
      );
    const walkIn = level.story.events.filter((e) => e.trigger.kind === 'enter' && e.once);
    for (const e of walkIn) {
      const a = e.trigger.area!;
      const fl = level.floors.findIndex((f) => f.id === a.floor);
      const cps = things.filter((q) => q.type === 'checkpoint').sort((p, q) => Number(p.props.order) - Number(q.props.order));
      for (const mode of ['normal', 'persistent'] as const)
        for (const order of ['event-then-cp', 'cp-then-event'] as const) {
          const settings = { ...r.project.settings };
          delete settings.preventResourceSoftlocks;
          if (mode === 'persistent') settings.checkpointRespawn = 'persistent';
          else delete settings.checkpointRespawn;
          const g: Game = headlessGame(level, { settings, story: r.project.story });
          const runs: string[] = [];
          const runner = g.storyRunner as unknown as { fire: (x: GameEvent) => void };
          const f0 = runner.fire.bind(runner);
          runner.fire = (x) => {
            runs.push(x.id);
            f0(x);
          };
          const settle = () => {
            for (let i = 0; i < 200 && (g.talk.active || g.storyRunner.busy) && !g.dead; i++) {
              if (g.talk.active) {
                g.talk.next();
                g.talk.choose(0);
              } else g.skipCutscene();
              g.simulate({}, 0.05);
            }
          };
          const n = () => runs.filter((x) => x === e.id).length;
          const log: string[] = [];
          const step = (what: string) => {
            const s = g.state();
            log.push(`${what}: runs=${n()} cp=${s.checkpoint} at=${s.x.toFixed(1)},${s.y.toFixed(1)} dead=${s.dead} hidden=${s.story.hidden.length}`);
          };
          g.simulate({}, 0.2);
          settle();
          const enter = () => {
            g.teleport(a.x + a.w / 2, a.y + a.h / 2, fl);
            for (let i = 0; i < 10; i++) g.simulate({}, 0.1);
            settle();
          };
          const cp = order === 'event-then-cp' ? cps[cps.length - 1] : cps[0];
          const reach = () => {
            g.teleport(cp.x, cp.y, cp.fl);
            for (let i = 0; i < 30 && g.state().checkpoint !== Number(cp.props.order); i++) {
              g.simulate({}, 0.1);
              settle();
            }
          };
          if (order === 'event-then-cp') {
            enter();
            step('entered');
            reach();
            step(`at checkpoint ${cp.props.order}`);
          } else {
            reach();
            step(`at checkpoint ${cp.props.order}`);
            enter();
            step('entered');
          }
          g.damage(100000);
          g.simulate({}, 0.5);
          step('died');
          g.backToCheckpoint();
          step('back (immediately)');
          g.simulate({}, 0.2);
          settle();
          step('back (0.2 s)');
          enter();
          step('entered again');
          enter();
          step('entered a third time');
          out.push(`  ${mode} ${order} "${e.name}": ${log.join(' | ')}`);
        }
    }
  }
  writeFileSync('.agents/ckqa/story-diag.txt', out.join('\n'));
  expect(out.length).toBeGreaterThan(0);
}, 120_000);
