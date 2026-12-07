import { describe, expect, it } from 'vitest';
import { conditionMet, flagName, type DialogueWorld } from '../project/dialogue';
import { newObjective, type EventAction, type GameEvent } from '../project/story';
import { goalMet, type GoalWorld } from '../player/hudProbe';
import { StoryRunner, type StoryHost } from './storyRunner';

const world = (flags: string[]): GoalWorld => ({
  x: 0,
  y: 0,
  floor: 0,
  finished: false,
  enemies: [],
  pickups: [],
  secrets: { found: 0, total: 0 },
  read: new Set(),
  collected: new Set(),
  flags: new Set(flags),
  fired: new Set(),
});

describe('a flag is one flag however it is typed (ACC-12)', () => {
  it('flagName: capitals, spaces and dashes give the stored name', () => {
    expect(flagName('SIGNAL_DISCOVERED')).toBe('signal_discovered');
    expect(flagName(' Signal discovered ')).toBe('signal_discovered');
    expect(flagName('signal-discovered')).toBe('signal_discovered');
  });

  it('an objective on a flag typed in capitals completes when the event turns it on', () => {
    // As the HUD tab stored it while typing (before it is made the stored name on leaving the box), or an older project.
    const o = { ...newObjective('Find out where the signal comes from', 'flag'), flag: 'SIGNAL_DISCOVERED' };
    expect(goalMet(o, world([]), new Map(), [])).toBe(false);
    expect(goalMet(o, world(['signal_discovered']), new Map(), [])).toBe(true);
    expect(goalMet({ ...o, flag: 'Signal Discovered' }, world(['signal_discovered']), new Map(), [])).toBe(true);
    expect(goalMet({ ...o, flag: '  ' }, world(['signal_discovered']), new Map(), [])).toBe(false);
  });

  it('a flag event waiting for SIGNAL_DISCOVERED runs when signal_discovered goes on, and the other way round', () => {
    const ran: string[] = [];
    const host = {
      act: (a: EventAction) => a.do === 'message' && ran.push(a.text),
    } as unknown as StoryHost;
    const ev = (id: string, flag: string): GameEvent =>
      ({
        id,
        name: id,
        trigger: { kind: 'flag', flag },
        actions: [{ do: 'message', text: id }],
        once: false,
      }) as unknown as GameEvent;
    const r = new StoryRunner(host, [ev('upper', 'SIGNAL_DISCOVERED'), ev('lower', 'signal_discovered'), ev('other', 'something_else')], []);
    r.notify('flag', { flag: 'signal_discovered' });
    expect(ran).toEqual(['upper', 'lower']);
    ran.length = 0;
    r.notify('flag', { flag: 'Signal_Discovered' });
    expect(ran).toEqual(['upper', 'lower']);
  });

  it('a condition on a flag typed in capitals asks for the stored name', () => {
    const asked: string[] = [];
    const w = { flag: (f: string) => (asked.push(f), f === 'signal_discovered') } as unknown as DialogueWorld;
    // The game's world matches by flagName (game.ts); here the condition passes the name on as it is stored.
    expect(conditionMet({ if: 'flag', flag: 'signal_discovered' }, w)).toBe(true);
    expect(conditionMet({ if: 'no_flag', flag: 'signal_discovered' }, w)).toBe(false);
    expect(asked).toEqual(['signal_discovered', 'signal_discovered']);
  });
});
