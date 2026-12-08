/**
 * RECOV: compare two versions of a project (spec Phase 4) and say what differs in plain words, not raw data.
 *
 * Everything in the project is looked at: what has a section of its own is itemised (maps, their squares and
 * objects, checkpoints, episodes and campaigns, story, settings, pictures and sounds, generator records), and any
 * other part is still compared as a whole, so "no differences" is only said when nothing differs at all. What
 * cannot be compared reliably is named in `notCompared`.
 */
import { cellKey, serializeProject } from '../normalize';
import type { Cell, Floor, Level, Project, Thing } from '../types';

export interface CompareSection {
  title: string;
  lines: string[];
}

export interface Comparison {
  /** Nothing differs at all (every part of both projects was compared). */
  same: boolean;
  sections: CompareSection[];
  /** What this comparison cannot judge. */
  notCompared: string[];
}

const NOT_COMPARED = [
  'Pictures and sounds are compared by which file each one uses, not by how they look or sound.',
  'Whether each map can still be finished is not tested here: open the version and use Check map for that.',
];

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const json = (v: unknown) => JSON.stringify(v ?? null);
const list = (names: string[], max = 6) => (names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`);

/** What kind of object a thing is, for the summary. */
export function thingGroup(type: string): string {
  if (type.startsWith('enemy_')) return 'enemies';
  if (type.startsWith('weapon_')) return 'weapons';
  if (type.startsWith('ammo_') || type.startsWith('pickup_') || type === 'charger' || type === 'medic_station' || type === 'artifact') return 'items';
  if (type.startsWith('key_')) return 'keys';
  if (type === 'switch' || type === 'button') return 'switches';
  if (type === 'checkpoint') return 'checkpoints';
  if (type === 'exit') return 'exits';
  if (type === 'player_start' || type.startsWith('start_')) return 'player starts';
  if (type === 'npc' || type === 'document' || type === 'terminal' || type === 'computer' || type === 'sign' || type === 'sign_post') return 'story objects';
  return 'other objects';
}

/** Generic: items of two lists by id: added, removed, changed (names). */
function byId<T extends { id: string }>(a: readonly T[] | undefined, b: readonly T[] | undefined, name: (x: T) => string) {
  const ma = new Map((a ?? []).map((x) => [x.id, x]));
  const mb = new Map((b ?? []).map((x) => [x.id, x]));
  const added = [...mb.values()].filter((x) => !ma.has(x.id)).map(name);
  const removed = [...ma.values()].filter((x) => !mb.has(x.id)).map(name);
  const changed = [...mb.values()].filter((x) => ma.has(x.id) && json(ma.get(x.id)) !== json(x)).map(name);
  const orderA = (a ?? []).filter((x) => mb.has(x.id)).map((x) => x.id);
  const orderB = (b ?? []).filter((x) => ma.has(x.id)).map((x) => x.id);
  return { added, removed, changed, reordered: json(orderA) !== json(orderB) };
}

function cellText(c: Cell): string {
  return c.kind === 'empty' ? 'empty' : cellKey(c);
}

function compareFloor(fa: Floor, fb: Floor, out: string[], where: string): void {
  if (fa.width !== fb.width || fa.height !== fb.height) out.push(`${where}: size ${fa.width} × ${fa.height} → ${fb.width} × ${fb.height}.`);
  else {
    let shape = 0;
    let doors = 0;
    let look = 0;
    for (let i = 0; i < fa.cells.length; i++) {
      const x = fa.cells[i];
      const y = fb.cells[i];
      if (x === y || !x || !y || cellText(x) === cellText(y)) continue;
      if (json(x.door) !== json(y.door)) doors++;
      if (x.kind !== y.kind || x.floorHeight !== y.floorHeight || x.ceilingHeight !== y.ceilingHeight || x.stairs !== y.stairs || json(x.lift) !== json(y.lift))
        shape++;
      else look++;
    }
    if (shape) out.push(`${where}: ${plural(shape, 'square')} of walls, floors or heights changed.`);
    if (doors) out.push(`${where}: ${plural(doors, 'door')} added, removed or changed.`);
    if (look) out.push(`${where}: ${plural(look, 'square')} repainted or relit.`);
  }
  // Objects, by kind.
  const ta = new Map(fa.things.map((t) => [t.id, t]));
  const tb = new Map(fb.things.map((t) => [t.id, t]));
  const groups = new Map<string, { added: number; removed: number; moved: number; changed: number }>();
  const g = (t: Thing) => {
    const k = thingGroup(t.type);
    let e = groups.get(k);
    if (!e) groups.set(k, (e = { added: 0, removed: 0, moved: 0, changed: 0 }));
    return e;
  };
  for (const t of fb.things) if (!ta.has(t.id)) g(t).added++;
  for (const t of fa.things) if (!tb.has(t.id)) g(t).removed++;
  const renumbered: string[] = [];
  for (const t of fb.things) {
    const o = ta.get(t.id);
    if (!o) continue;
    if (o.type === 'checkpoint' && t.type === 'checkpoint' && o.props.order !== t.props.order && o.props.order !== undefined && t.props.order !== undefined)
      renumbered.push(`${o.props.order} → ${t.props.order}`);
    if (o.x !== t.x || o.y !== t.y) g(t).moved++;
    else if (o.type !== t.type || json(o.props) !== json(t.props) || o.angle !== t.angle || json(o.links) !== json(t.links)) g(t).changed++;
  }
  for (const [k, e] of [...groups].sort()) {
    const parts = [
      e.added ? `${e.added} added` : '',
      e.removed ? `${e.removed} removed` : '',
      e.moved ? `${e.moved} moved` : '',
      e.changed ? `${e.changed} changed` : '',
    ].filter(Boolean);
    if (parts.length) out.push(`${where}: ${k}: ${parts.join(', ')}.`);
  }
  if (renumbered.length) out.push(`${where}: checkpoints renumbered (${list(renumbered)}).`);
}

function compareLevel(a: Level, b: Level, out: string[]): void {
  const name = `"${b.name}"`;
  if (a.name !== b.name) out.push(`"${a.name}" renamed to "${b.name}".`);
  if (a.width !== b.width || a.height !== b.height) out.push(`${name}: map size ${a.width} × ${a.height} → ${b.width} × ${b.height}.`);
  const fl = byId(a.floors, b.floors, (f) => `"${f.name}"`);
  if (fl.added.length) out.push(`${name}: floors added: ${list(fl.added)}.`);
  if (fl.removed.length) out.push(`${name}: floors removed: ${list(fl.removed)}.`);
  const fa = new Map(a.floors.map((f) => [f.id, f]));
  const many = b.floors.length > 1;
  for (const f of b.floors) {
    const o = fa.get(f.id);
    if (o) compareFloor(o, f, out, many ? `${name}, floor "${f.name}"` : name);
  }
  if (json(a.story) !== json(b.story)) out.push(`${name}: its story events or objectives changed.`);
  if (json(a.environment) !== json(b.environment)) out.push(`${name}: its sky, light, fog or music changed.`);
  if (json(a.modes) !== json(b.modes)) out.push(`${name}: what the map is for (game modes) changed.`);
  if (json(a.generated) !== json(b.generated)) out.push(`${name}: its generator settings changed.`);
  if (json(a.startWeapons) !== json(b.startWeapons)) out.push(`${name}: its starting weapons changed.`);
  if (a.checkpointNumbers !== b.checkpointNumbers)
    out.push(`${name}: checkpoint numbering is now ${b.checkpointNumbers === 'manual' ? 'by hand' : 'by the player’s path'}.`);
  const other = (l: Level) => {
    const {
      name: _n,
      width: _w,
      height: _h,
      floors: _f,
      story: _s,
      environment: _e,
      modes: _m,
      generated: _g,
      startWeapons: _sw,
      checkpointNumbers: _c,
      ...rest
    } = l;
    return json(rest);
  };
  if (other(a) !== other(b)) out.push(`${name}: its picture, description or other details changed.`);
}

const SETTING_NAMES: Record<string, string> = {
  title: 'game title',
  startLevelId: 'start map',
  checkpointRespawn: 'checkpoint behavior (Normal Checkpoints or Persistent World Respawn)',
  difficulty: 'difficulty',
  export: 'export settings',
  hud: 'on-screen display',
  endless: 'Endless mode',
  touch: 'touch controls',
  stuckHelp: 'help when stuck',
  allowJump: 'jumping',
  titleMusic: 'title music',
  preventResourceSoftlocks: 'running-out-of-supplies protection',
};

/** Compare `a` (older, say) with `b`. Every part of both projects is compared. */
export function compareProjects(a: Project, b: Project): Comparison {
  const norm = (p: Project) => serializeProject({ ...p, updatedAt: 0, createdAt: 0 });
  if (norm(a) === norm(b)) return { same: true, sections: [], notCompared: NOT_COMPARED };
  const sections: CompareSection[] = [];
  const add = (title: string, lines: string[]) => {
    if (lines.length) sections.push({ title, lines });
  };

  // Project
  const proj: string[] = [];
  if (a.name !== b.name) proj.push(`Project renamed from "${a.name}" to "${b.name}".`);
  if (a.id !== b.id) proj.push('These are versions of two different projects.');
  add('Project', proj);

  // Maps
  const maps: string[] = [];
  const lv = byId(a.levels, b.levels, (l) => `"${l.name}"`);
  if (lv.added.length) maps.push(`Maps added: ${list(lv.added)}.`);
  if (lv.removed.length) maps.push(`Maps removed: ${list(lv.removed)}.`);
  if (lv.reordered) maps.push('The order of the maps changed.');
  const la = new Map(a.levels.map((l) => [l.id, l]));
  for (const l of b.levels) {
    const o = la.get(l.id);
    if (o && json(o) !== json(l)) {
      const before = maps.length;
      compareLevel(o, l, maps);
      if (maps.length === before) maps.push(`"${l.name}": small changes.`);
    }
  }
  add('Maps', maps);

  // Episodes and campaigns (progression and order)
  const camp: string[] = [];
  const nameOfLevel = (id: string) => b.levels.find((l) => l.id === id)?.name ?? a.levels.find((l) => l.id === id)?.name ?? 'a map';
  const ep = byId(a.episodes, b.episodes, (e) => `"${e.name}"`);
  if (ep.added.length) camp.push(`Episodes added: ${list(ep.added)}.`);
  if (ep.removed.length) camp.push(`Episodes removed: ${list(ep.removed)}.`);
  if (ep.reordered) camp.push('The order of the episodes changed.');
  const ea = new Map(a.episodes.map((e) => [e.id, e]));
  for (const e of b.episodes) {
    const o = ea.get(e.id);
    if (!o || json(o) === json(e)) continue;
    if (json(o.levels) !== json(e.levels)) camp.push(`Episode "${e.name}": its maps or their order changed (now: ${list(e.levels.map(nameOfLevel))}).`);
    else camp.push(`Episode "${e.name}": its name, pictures or story changed.`);
  }
  const cp = byId(a.campaigns, b.campaigns, (c) => `"${c.name}"`);
  if (cp.added.length) camp.push(`Campaigns added: ${list(cp.added)}.`);
  if (cp.removed.length) camp.push(`Campaigns removed: ${list(cp.removed)}.`);
  const ca = new Map(a.campaigns.map((c) => [c.id, c]));
  for (const c of b.campaigns) {
    const o = ca.get(c.id);
    if (!o || json(o) === json(c)) continue;
    camp.push(
      json(o.episodes) !== json(c.episodes) ? `Campaign "${c.name}": its episodes or their order changed.` : `Campaign "${c.name}": its details changed.`,
    );
  }
  add('Episodes and campaigns', camp);

  // Story and dialogue
  const story: string[] = [];
  const sa = (a.story ?? {}) as unknown as Record<string, unknown>;
  const sb = (b.story ?? {}) as unknown as Record<string, unknown>;
  const STORY_NAMES: Record<string, string> = { sequences: 'Story sequences', documents: 'Documents', speakers: 'Speakers', dialogues: 'Dialogues' };
  for (const k of new Set([...Object.keys(sa), ...Object.keys(sb)])) {
    const x = sa[k];
    const y = sb[k];
    if (json(x) === json(y)) continue;
    const label = STORY_NAMES[k] ?? `Story (${k})`;
    if (Array.isArray(x) && Array.isArray(y) && [...x, ...y].every((i) => i && typeof i === 'object' && typeof (i as { id?: unknown }).id === 'string')) {
      const d = byId(x as { id: string; name?: string }[], y as { id: string; name?: string }[], (i) => `"${i.name ?? i.id}"`);
      if (d.added.length) story.push(`${label} added: ${list(d.added)}.`);
      if (d.removed.length) story.push(`${label} removed: ${list(d.removed)}.`);
      if (d.changed.length) story.push(`${label} changed: ${list(d.changed)}.`);
      if (!d.added.length && !d.removed.length && !d.changed.length) story.push(`${label}: their order changed.`);
    } else story.push(`${label} changed.`);
  }
  add('Story and dialogue', story);

  // Game settings (game modes, checkpoints, difficulty…)
  const set: string[] = [];
  const ga = a.settings as unknown as Record<string, unknown>;
  const gb = b.settings as unknown as Record<string, unknown>;
  for (const k of new Set([...Object.keys(ga), ...Object.keys(gb)])) {
    if (json(ga[k]) === json(gb[k])) continue;
    if (k === 'checkpointRespawn') {
      const n = (v: unknown) => (v === 'persistent' ? 'Persistent World Respawn' : 'Normal Checkpoints');
      set.push(`Checkpoint behavior: ${n(ga[k])} → ${n(gb[k])}.`);
    } else if (k === 'startLevelId') set.push(`Start map: "${nameOfLevel(String(ga[k]))}" → "${nameOfLevel(String(gb[k]))}".`);
    else if (k === 'title') set.push(`Game title: "${String(ga[k] ?? '')}" → "${String(gb[k] ?? '')}".`);
    else set.push(`Changed: ${SETTING_NAMES[k] ?? k}.`);
  }
  add('Game settings', set);

  // Pictures and sounds
  const assets: string[] = [];
  const as = byId(a.assets, b.assets, (x) => `"${x.name}"`);
  if (as.added.length) assets.push(`Added: ${list(as.added)}.`);
  if (as.removed.length) assets.push(`Removed: ${list(as.removed)}.`);
  const aa = new Map(a.assets.map((x) => [x.id, x]));
  const replaced = b.assets.filter((x) => aa.has(x.id) && (aa.get(x.id)!.file ?? x.id) !== (x.file ?? x.id)).map((x) => `"${x.name}"`);
  if (replaced.length) assets.push(`Picture or sound replaced: ${list(replaced)}.`);
  const other = as.changed.filter((n) => !replaced.includes(n));
  if (other.length) assets.push(`Name, size or details changed: ${list(other)}.`);
  add('Pictures and sounds', assets);

  // Generator records and packs
  const gen: string[] = [];
  if (json(a.generationHistory) !== json(b.generationHistory))
    gen.push(`Map generation history: ${a.generationHistory?.length ?? 0} → ${b.generationHistory?.length ?? 0} entries.`);
  if (json(a.campaignPlans) !== json(b.campaignPlans))
    gen.push(`Campaign generator records: ${a.campaignPlans?.length ?? 0} → ${b.campaignPlans?.length ?? 0}.`);
  if (json(a.packs) !== json(b.packs)) gen.push(`Game packs: ${a.packs?.length ?? 0} → ${b.packs?.length ?? 0}.`);
  if (json(a.originality) !== json(b.originality)) gen.push('The generator’s memory of what it made before changed.');
  add('Generators', gen);

  // Anything else in the project is still compared, as a whole.
  const known = new Set([
    'format',
    'version',
    'id',
    'name',
    'createdAt',
    'updatedAt',
    'settings',
    'levels',
    'assets',
    'story',
    'episodes',
    'campaigns',
    'generationHistory',
    'campaignPlans',
    'packs',
    'originality',
  ]);
  const ra = a as unknown as Record<string, unknown>;
  const rb = b as unknown as Record<string, unknown>;
  const rest = [...new Set([...Object.keys(ra), ...Object.keys(rb)])].filter((k) => !known.has(k) && json(ra[k]) !== json(rb[k]));
  if (a.version !== b.version) rest.unshift(`project format ${a.version} → ${b.version}`);
  add(
    'Other project data',
    rest.map((k) => `Changed: ${k}.`),
  );

  if (!sections.length) sections.push({ title: 'Other', lines: ['Small differences that are not itemised here (the versions are not identical).'] });
  return { same: false, sections, notCompared: NOT_COMPARED };
}
