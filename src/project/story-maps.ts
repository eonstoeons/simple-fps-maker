/**
 * Which map story belongs to. Events, cutscenes, objectives and a map's intro and ending belong to one map; the
 * project's dialogues, documents, speakers and story sequences can be used on any. This module moves or copies an
 * event to another map (saying what it refers to that the other map does not have), and finds the maps that use a
 * dialogue, document, speaker or story sequence ("Used on: Reception, Lab").
 */
import { canTalk } from './conversation';
import { makeId } from './ids';
import { creatureOf, thingInfo } from './things';
import type { CutsceneStep, EventAction, GameEvent, Story } from './story';
import type { Level } from './types';

/** An event made for another map: its places on the same floor (by number), its references to this map's things and cutscenes checked. */
export interface EventForMap {
  event: GameEvent;
  /** What it referred to that the other map does not have (left empty there), in plain words. */
  lost: string[];
}

function thingName(level: Level, id: string): string {
  for (const f of level.floors) {
    const t = f.things.find((x) => x.id === id);
    if (!t) continue;
    if (typeof t.props.name === 'string' && t.props.name.trim()) return t.props.name.trim();
    return creatureOf(t.type)?.name ?? thingInfo(t.type)?.name ?? t.type.replace(/^enemy_/, '').replace(/_/g, ' ');
  }
  return 'an object';
}

const hasThing = (level: Level, id: string) => level.floors.some((f) => f.things.some((t) => t.id === id));

/**
 * `ev` (an event of `from`) for the map `to`: a new id when `copy`. A place (an area, a door) stays on the same cells of
 * the floor with the same number; an object or a cutscene of `from` that `to` does not have is left empty.
 */
export function eventForMap(ev: GameEvent, from: Level, to: Level, copy: boolean): EventForMap {
  const lost: string[] = [];
  const floorIndex = (id: string) => from.floors.findIndex((f) => f.id === id);
  const floorOn = (id: string, what: string): string | null => {
    const i = floorIndex(id);
    const f = to.floors[i < 0 ? 0 : i];
    if (!f) {
      lost.push(what);
      return null;
    }
    return f.id;
  };
  const e: GameEvent = structuredClone(ev);
  if (copy) e.id = makeId('evt');
  const t = e.trigger;
  if (t.area) {
    const floor = floorOn(t.area.floor, 'the area it waits for (that floor)');
    if (floor) t.area = { ...t.area, floor };
    else delete t.area;
  }
  if (t.door) {
    const floor = floorOn(t.door.floor, 'the door it waits for (that floor)');
    if (floor) t.door = { ...t.door, floor };
    else delete t.door;
  }
  if (t.thing && !hasThing(to, t.thing)) {
    lost.push(`the object it waits for (${thingName(from, t.thing)})`);
    delete t.thing;
  }
  const cutscenes = new Set(to.story.cutscenes.map((c) => c.id));
  e.actions = e.actions.map((a): EventAction => {
    if ((a.do === 'show' || a.do === 'hide') && a.thing && !hasThing(to, a.thing)) {
      lost.push(`the object it ${a.do}s (${thingName(from, a.thing)})`);
      return { ...a, thing: '' };
    }
    if (a.do === 'cutscene' && a.id && !cutscenes.has(a.id)) {
      lost.push(`the cutscene “${from.story.cutscenes.find((c) => c.id === a.id)?.name ?? a.id}” (a cutscene belongs to one map)`);
      return { ...a, id: '' };
    }
    if (a.do === 'door') {
      const floor = floorOn(a.floor, 'the door it opens (that floor)');
      return floor ? { ...a, floor } : { ...a, floor: '' };
    }
    return a;
  });
  return { event: e, lost };
}

/** Every action and cutscene step of a map's story. */
function mapActions(level: Level): (EventAction | CutsceneStep)[] {
  return [...level.story.events.flatMap((e) => e.actions), ...level.story.cutscenes.flatMap((c) => c.steps)];
}

/** The maps that use each dialogue, document, story sequence and speaker (by id), in map order. */
export function storyUse(levels: readonly Level[], story: Story): Map<string, Level[]> {
  const use = new Map<string, Level[]>();
  const add = (id: unknown, l: Level) => {
    if (typeof id !== 'string' || !id) return;
    const list = use.get(id) ?? [];
    if (!list.includes(l)) list.push(l);
    use.set(id, list);
  };
  const byId = new Map(story.dialogues.map((d) => [d.id, d]));
  for (const l of levels) {
    const dialogues = new Set<string>();
    for (const f of l.floors)
      for (const t of f.things) {
        if (canTalk(t.type) && typeof t.props.dialogue === 'string') dialogues.add(t.props.dialogue);
        add(t.props.doc, l);
        add(t.props.sequence, l);
      }
    for (const a of mapActions(l)) {
      if (a.do === 'dialogue') dialogues.add(a.id);
      else if (a.do === 'document' || a.do === 'sequence') add(a.id, l);
      else if (a.do === 'goto') add(a.transition, l);
    }
    add(l.story.intro, l);
    add(l.story.outro, l);
    // A dialogue's own lines can start other dialogues, documents and story sequences.
    const seen = new Set<string>();
    const walk = (id: string) => {
      const d = byId.get(id);
      if (!d || seen.has(id)) return;
      seen.add(id);
      add(id, l);
      for (const line of d.lines) {
        add(line.speaker, l);
        for (const a of [...line.actions, ...line.choices.flatMap((c) => c.actions ?? [])]) {
          if (a.do === 'dialogue') walk(a.id);
          else if (a.do === 'document' || a.do === 'sequence') add(a.id, l);
        }
      }
    };
    for (const id of dialogues) walk(id);
  }
  return use;
}
