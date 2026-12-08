/**
 * The objects an objective can be about (Game settings → HUD): enemies and bosses, people, keys, pickups, switches,
 * documents and computers, artifacts. Lights, signs and the like are left out; each goal lists the groups that suit
 * it (an enemy to defeat, a document to read…), and documents are named by their title. Decorations (furniture, a
 * statue, a tree) only for "get to an object", last, as landmarks.
 */
import { BUILTIN_DECORATIONS } from '../assets/builtin';
import { getProp } from '../assets/library';
import { canTalk } from './conversation';
import type { GoalKind, Story } from './story';
import { creatureOf, isEnemy, isItem, isSwitch, thingInfo } from './things';
import type { Level, Thing } from './types';

export type TargetGroup = 'enemy' | 'person' | 'key' | 'pickup' | 'switch' | 'document' | 'artifact' | 'landmark';

export const TARGET_GROUPS: readonly { id: TargetGroup; name: string }[] = [
  { id: 'enemy', name: 'Enemies' },
  { id: 'person', name: 'People' },
  { id: 'key', name: 'Keys' },
  { id: 'pickup', name: 'Weapons and pickups' },
  { id: 'switch', name: 'Switches and buttons' },
  { id: 'document', name: 'Documents and computers' },
  { id: 'artifact', name: 'Artifacts' },
  { id: 'landmark', name: 'Landmarks (decorations)' },
];

/** Which group a placed object is in, or null when no objective would be about it. */
export function targetGroup(t: Pick<Thing, 'type' | 'props'>): TargetGroup | null {
  if (canTalk(t)) return 'person';
  if (isEnemy(t.type)) return 'enemy';
  if (t.type.startsWith('key_')) return 'key';
  if (isItem(t.type)) return 'pickup';
  if (isSwitch(t.type)) return 'switch';
  if (t.type === 'document' || t.type === 'computer') return 'document';
  if (t.type === 'artifact') return 'artifact';
  if (t.type === 'decoration') return 'landmark';
  return null;
}

/**
 * The groups that suit each goal; a goal not listed (a marker) takes any of them but landmarks, which only "get to an
 * object" takes (ACC-4: a map's furniture is in no other list).
 */
const ANY: readonly TargetGroup[] = ['enemy', 'person', 'key', 'pickup', 'switch', 'document', 'artifact'];
const FOR_GOAL: Partial<Record<GoalKind, readonly TargetGroup[]>> = {
  reach: [...ANY, 'landmark'],
  take: ['key', 'pickup', 'artifact'],
  kill: ['enemy'],
  read: ['document'],
};

export interface ObjectiveTarget {
  id: string;
  /** Null: the object chosen before, which does not suit the goal (kept so the choice shows). */
  group: TargetGroup | null;
  label: string;
}

/** An object's name for the list: its own name, a document's title, else what it is; then its floor and cell. */
export function targetLabel(level: Level, story: Story | undefined, t: Thing, floorName: string): string {
  const doc = typeof t.props.doc === 'string' ? story?.documents.find((d) => d.id === t.props.doc) : undefined;
  const own =
    typeof t.props.name === 'string' && t.props.name.trim()
      ? t.props.name.trim()
      : doc
        ? doc.title.trim() || doc.name
        : typeof t.props.title === 'string' && t.props.title.trim()
          ? t.props.title.trim()
          : '';
  // A decoration by its picture's name ("Statue", not "Decoration").
  const art = t.type === 'decoration' && typeof t.props.art === 'string' ? t.props.art : '';
  const look = art ? (getProp(art)?.name ?? BUILTIN_DECORATIONS.find((d) => d.id === art)?.name) : undefined;
  const kind = look ?? creatureOf(t.type)?.name ?? thingInfo(t.type)?.name ?? t.type;
  return `${own ? `${own} (${kind.toLowerCase()})` : kind}${level.floors.length > 1 ? ` · ${floorName}` : ''} · ${Math.floor(t.x)},${Math.floor(t.y)}`;
}

/** The objects of a map an objective with this goal can be about, by group then name; `keep` stays listed whatever it is. */
export function objectiveTargets(level: Level, story: Story | undefined, goal: GoalKind, keep: string | null = null): ObjectiveTarget[] {
  const groups = FOR_GOAL[goal] ?? ANY;
  const out: ObjectiveTarget[] = [];
  for (const f of level.floors)
    for (const t of f.things) {
      const g = targetGroup(t);
      const fits = !!g && groups.includes(g);
      if (!fits && t.id !== keep) continue;
      out.push({ id: t.id, group: fits ? g : null, label: targetLabel(level, story, t, f.name) });
    }
  const order = (g: TargetGroup | null) => (g ? TARGET_GROUPS.findIndex((x) => x.id === g) : TARGET_GROUPS.length);
  return out.sort((a, b) => order(a.group) - order(b.group) || a.label.localeCompare(b.label, undefined, { numeric: true }));
}

/** Does a target's name match a search (every word, in any order)? */
export function matchesSearch(label: string, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const l = label.toLowerCase();
  return words.every((w) => l.includes(w));
}
