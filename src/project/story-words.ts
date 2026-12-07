/**
 * An event (or a cutscene step) in plain words, for the editor: "When the Zombie at 16, 8 is defeated → show "The
 * first one is down."". The Story tab lists events this way, and the event window sums up what it has saved.
 */
import { storedOrder } from './checkpoints';
import { GAME_SOUNDS } from './media';
import { ACTIONS, GIVE_ITEMS, STEPS, type CutsceneStep, type EventAction, type GameEvent, type Trigger } from './story';
import { thingInfo } from './things';
import type { Level, Project } from './types';

const clip = (s: string, n = 60) => {
  const t = s.trim().replace(/\s+/g, ' ');
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};

/** "the Zombie at 16, 8" (on the map), or null when it is not there. */
function thingWords(level: Level | undefined, id: string | undefined): string | null {
  if (!id || !level) return null;
  for (const f of level.floors) {
    const t = f.things.find((x) => x.id === id);
    if (t?.type === 'checkpoint') return `checkpoint ${storedOrder(t)}`;
    if (t) return `the ${thingInfo(t.type).name} at ${Math.floor(t.x)}, ${Math.floor(t.y)}`;
  }
  return null;
}

/** When an event happens, in words: "When the map starts", "10 seconds after the map starts"… */
export function triggerWords(t: Trigger, level?: Level): string {
  const thing = thingWords(level, t.thing);
  const gone = t.thing && !thing ? 'an object no longer on this map' : null;
  switch (t.kind) {
    case 'start':
      return 'When the map starts';
    case 'enter':
      return t.area ? `When the player walks into the area at ${t.area.x}, ${t.area.y}` : 'When the player walks into an area (none picked yet)';
    case 'use':
      return `When the player uses ${thing ?? gone ?? 'any object'}`;
    case 'door':
      return t.door ? `When the door at ${t.door.x}, ${t.door.y} opens` : 'When a door opens (none picked yet)';
    case 'kill':
      return `When ${thing ?? gone ?? 'any enemy'} is defeated`;
    case 'all_killed':
      return 'When every enemy is defeated';
    case 'pickup':
      return `When ${thing ?? gone ?? 'any item'} is picked up`;
    case 'read':
      return `When ${thing ?? gone ?? 'any document or computer'} is read`;
    case 'artifact':
      return `When ${thing ?? gone ?? 'any artifact'} is collected`;
    case 'time': {
      const s = t.seconds ?? 10;
      return `${s} second${s === 1 ? '' : 's'} after the map starts`;
    }
    case 'finish':
      return 'When the player reaches the exit';
    case 'flag':
      return t.flag ? `When the flag "${t.flag}" turns on` : 'When a flag turns on (none named yet)';
    case 'checkpoint':
      return `When the player reaches ${thing ?? gone ?? 'any checkpoint'}`;
  }
}

/** What one action or cutscene step does, in words: 'show "Run!"', 'open the door at 28, 21'… */
export function actionWords(a: EventAction | CutsceneStep, project: Project, level?: Level): string {
  const story = project.story;
  const named = (list: readonly { id: string; name: string }[], id: string, what: string) => {
    if (!id) return `${what} (none chosen yet)`;
    const x = list.find((q) => q.id === id);
    return x ? `${what} "${x.name}"` : `${what} that was deleted`;
  };
  switch (a.do) {
    case 'message':
      return a.text.trim() ? `show "${clip(a.text)}"` : 'show a message (no words yet)';
    case 'dialogue': {
      const d = story.dialogues.find((q) => q.id === a.id);
      const first = d?.lines.find((l) => l.text.trim());
      return d && first ? `start the dialogue "${d.name}" ("${clip(first.text, 40)}")` : named(story.dialogues, a.id, 'start the dialogue');
    }
    case 'sequence':
      return named(story.sequences, a.id, 'play the story sequence');
    case 'document':
      return named(story.documents, a.id, 'show the document');
    case 'cutscene':
      return named(level?.story.cutscenes ?? [], a.id, 'play the cutscene');
    case 'door':
      return a.floor ? `${a.open ? 'open' : 'close'} the door at ${a.x}, ${a.y}` : `${a.open ? 'open' : 'close'} a door (none picked yet)`;
    case 'show':
      return `show ${thingWords(level, a.thing) ?? (a.thing ? 'an object no longer on this map' : 'a hidden object (none picked yet)')}`;
    case 'hide':
      return `hide ${thingWords(level, a.thing) ?? (a.thing ? 'an object no longer on this map' : 'an object (none picked yet)')}`;
    case 'sound': {
      const own = project.assets.find((x) => x.id === a.sound);
      const game = a.sound.startsWith('game:') ? GAME_SOUNDS.find((g) => `game:${g.id}` === a.sound) : undefined;
      return `play the sound "${own?.name ?? game?.name ?? a.sound}"`;
    }
    case 'music': {
      if (!a.asset) return 'stop the music';
      const own = project.assets.find((x) => x.id === a.asset);
      return `play the music "${own?.name ?? a.asset}"`;
    }
    case 'light':
      return a.level === 0 ? "bring back the map's own light" : `make it ${a.level}% dark`;
    case 'give':
      return `give the player ${(GIVE_ITEMS.find((g) => g.id === a.item)?.name ?? a.item).toLowerCase()}`;
    case 'flag':
      return a.flag ? `turn the flag "${a.flag}" ${a.on ? 'on' : 'off'}` : `turn a flag ${a.on ? 'on' : 'off'} (none named yet)`;
    case 'end':
      return 'finish the map';
    case 'goto': {
      if (a.episode) {
        const e = project.episodes.find((x) => x.id === a.episode);
        return e ? `go to the episode "${e.name}"` : 'go to an episode that was deleted';
      }
      if (a.level) {
        const l = project.levels.find((x) => x.id === a.level);
        return l ? `go to the map "${l.name}"` : 'go to a map that was deleted';
      }
      return 'go to another episode or map (none chosen yet)';
    }
    case 'camera':
      return `move the camera (over ${a.seconds} s)`;
    case 'wait':
      return `wait ${a.seconds} s`;
    case 'fade':
      return a.out ? 'fade to black' : 'fade back from black';
    case 'text':
      return a.text.trim() ? `caption "${clip(a.text)}"` : 'a caption (no words yet)';
    case 'walk':
      return `${thingWords(level, a.thing) ?? 'an enemy (none picked yet)'} walks to ${a.x.toFixed(1)}, ${a.y.toFixed(1)}`;
    default:
      return (STEPS.find((s) => s.id === (a as CutsceneStep).do) ?? ACTIONS.find((s) => s.id === (a as EventAction).do))?.name.toLowerCase() ?? '?';
  }
}

/** An event in words: "When … → show "…", then open the door at 28, 21"; `empty`: it does nothing yet. */
export function eventWords(ev: GameEvent, project: Project, level?: Level): { when: string; does: string[]; text: string; empty: boolean } {
  const when = triggerWords(ev.trigger, level);
  const does = ev.actions.map((a) => actionWords(a, project, level));
  const text = does.length ? `${when} → ${does.join(', then ')}${ev.once ? '' : ' (every time)'}` : `${when} → nothing yet`;
  return { when, does, text, empty: does.length === 0 };
}
