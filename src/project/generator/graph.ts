/**
 * The plan as a design graph: each area gets a job from the archetype library, the graph is checked before any
 * geometry is built (every area reachable in key order, the exit reachable, no dead ends in versus maps, a team half
 * that hangs together by itself, horde entries far apart), and it can be described as plain data for people and tools
 * (nodes with their job, size, height, light and encounter; connections with their kind, width, length and rise).
 */
import type { Rng } from '../../music/rng';
import { ROOM_ARCHETYPES, type Personality } from './archetypes';
import type { Area, Link, Plan } from './plan';
import type { GenMode } from './rules';

/**
 * Give every area a job: an archetype that fits its role and kind, never the same as a linked neighbour's when avoidable.
 * `spaces`: the place's own spaces (a place kind's or a mission brief's), favoured, the first ones most.
 */
export function assignArchetypes(plan: Plan, rng: Rng, personality: Personality, theme: string, spaces: readonly string[] = []): void {
  const ids = Object.keys(ROOM_ARCHETYPES);
  const industrial = ['industrial', 'scifi', 'military'].includes(theme);
  for (const a of [...plan.areas].sort((p, q) => p.depth - q.depth || p.id - q.id)) {
    const role = a.role === 'base' ? 'start' : a.role;
    const fits = ids.filter((k) => ROOM_ARCHETYPES[k].roles.includes(role) && ROOM_ARCHETYPES[k].kinds.includes(a.kind));
    const near = new Set(
      plan.links
        .filter((l) => l.a === a.id || l.b === a.id)
        .map((l) => plan.areas[l.a === a.id ? l.b : l.a].archetype)
        .filter(Boolean),
    );
    const fresh = fits.filter((k) => !near.has(k));
    const pool = fresh.length ? fresh : fits;
    if (!pool.length) {
      a.archetype = a.kind === 'cave' ? 'cavern' : a.kind === 'yard' ? 'courtyard' : 'encounter';
      continue;
    }
    const weight = (k: string) => {
      const r = ROOM_ARCHETYPES[k];
      // Personalities lean towards the archetypes whose encounters they favour; industrial themes like halls.
      const enc = r.encounters.reduce((s, e) => s + (personality.encounters[e] ?? 1), 0) / Math.max(1, r.encounters.length);
      const at = spaces.indexOf(k);
      const place = at < 0 ? 1 : 3 - Math.min(1.5, at * 0.3);
      return enc * (industrial && (k === 'hall' || k === 'maintenance') ? 1.6 : 1) * (a.big && r.height === 'tall' ? 1.5 : 1) * place;
    };
    a.archetype = rng.weighted(pool, pool.map(weight));
  }
}

export interface PlanProblem {
  code: string;
  message: string;
}

/** Check the plan before building it. Empty: fine. */
export function validatePlan(plan: Plan, mode: GenMode): PlanProblem[] {
  const out: PlanProblem[] = [];
  const versus = mode === 'deathmatch' || mode === 'team' || mode === 'horde';
  const n = plan.areas.length;
  if (!n) return [{ code: 'empty', message: 'The plan has no areas.' }];
  // Progress: gates open once their key's area is reached; shortcuts only count once their far side is reached.
  const reached = new Set([plan.start]);
  const keys = new Set<string>();
  for (let changed = true; changed;) {
    changed = false;
    for (const l of plan.links) {
      const open = l.kind === 'open' || (l.kind === 'gate' && l.key && keys.has(l.key));
      if (!open) continue;
      for (const [x, y] of [
        [l.a, l.b],
        [l.b, l.a],
      ])
        if (reached.has(x) && !reached.has(y)) {
          reached.add(y);
          changed = true;
        }
    }
    for (const k of plan.keys)
      if (reached.has(k.area) && !keys.has(k.key)) {
        keys.add(k.key);
        changed = true;
      }
  }
  const lost = plan.areas.filter((a) => !reached.has(a.id));
  if (lost.length)
    out.push({ code: 'unreachable', message: `${lost.length} area${lost.length === 1 ? '' : 's'} cannot be reached from the start in key order.` });
  if ((mode === 'campaign' || mode === 'coop') && (plan.exit === null || !reached.has(plan.exit)))
    out.push({ code: 'no-exit', message: 'The exit cannot be reached.' });
  for (const k of plan.keys) {
    const gate = plan.links[k.gate];
    if (!gate) continue;
    // The key must be reachable without going through its own gate.
    const behind = gate.a === k.area || gate.b === k.area ? plan.areas[k.area].zone > Math.min(plan.areas[gate.a].zone, plan.areas[gate.b].zone) : false;
    if (behind) out.push({ code: 'key-behind-gate', message: `The ${k.key} key lies behind its own door.` });
  }
  if (versus && n >= 3) {
    const deg = (id: number) => plan.links.filter((l) => l.a === id || l.b === id).length;
    const dead = plan.areas.filter((a) => deg(a.id) < 2);
    if (dead.length) out.push({ code: 'dead-end', message: `${dead.length} dead end${dead.length === 1 ? '' : 's'} in a versus map.` });
  }
  if (plan.mirrored) {
    // The left half (and the middle) must hang together without the right half, which is its mirror.
    const mid = (plan.cols - 1) / 2;
    const left = new Set(plan.areas.filter((a) => Math.min(...a.plots.map((p) => p.c)) <= mid).map((a) => a.id));
    const seen = new Set([plan.start]);
    const q = [plan.start];
    while (q.length) {
      const x = q.pop()!;
      for (const l of plan.links) {
        const y = l.a === x ? l.b : l.b === x ? l.a : -1;
        if (y >= 0 && left.has(y) && !seen.has(y)) {
          seen.add(y);
          q.push(y);
        }
      }
    }
    if ([...left].some((id) => !seen.has(id))) out.push({ code: 'team-half', message: 'One team’s half does not hang together by itself.' });
  }
  if (mode === 'horde' && plan.areas.filter((a) => a.depth >= 1).length < 2)
    out.push({ code: 'horde-entries', message: 'Too few areas away from the middle for the horde entries.' });
  return out;
}

export interface GraphNode {
  id: number;
  kind: Area['kind'];
  role: Area['role'];
  archetype: string;
  job: string;
  zone: number;
  main: boolean;
  rect: Area['rect'];
  elevation: number;
  connections: number[];
}

export interface GraphLink {
  from: number;
  to: number;
  type: 'open' | 'locked door' | 'switch door';
  key: string | null;
  width: number;
  /** Cells between the two areas' walls (0: they share ground). */
  length: number;
  /** Height steps climbed from `from` to `to`. */
  rise: number;
  traversal: 'walk' | 'stairs' | 'key' | 'switch';
}

/** The plan as plain data (what sfm.generator.inspect returns). */
export function describePlan(plan: Plan): { nodes: GraphNode[]; links: GraphLink[]; zones: number; start: number; exit: number | null } {
  const gap = (l: Link) => {
    const a = plan.areas[l.a].rect;
    const b = plan.areas[l.b].rect;
    const dx = Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w));
    const dy = Math.max(0, Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h));
    return dx + dy;
  };
  const nodes = plan.areas.map((a) => ({
    id: a.id,
    kind: a.kind,
    role: a.role,
    archetype: a.archetype ?? '',
    job: a.archetype ? (ROOM_ARCHETYPES[a.archetype]?.name ?? a.archetype) : a.role,
    zone: a.zone,
    main: a.main,
    rect: a.rect,
    elevation: a.floorHeight,
    connections: plan.links.filter((l) => l.a === a.id || l.b === a.id).map((l) => (l.a === a.id ? l.b : l.a)),
  }));
  const links = plan.links.map((l) => {
    const rise = plan.areas[l.b].floorHeight - plan.areas[l.a].floorHeight;
    return {
      from: l.a,
      to: l.b,
      type: l.kind === 'gate' ? ('locked door' as const) : l.kind === 'shortcut' ? ('switch door' as const) : ('open' as const),
      key: l.key ?? null,
      width: l.width,
      length: gap(l),
      rise,
      traversal: l.kind === 'gate' ? ('key' as const) : l.kind === 'shortcut' ? ('switch' as const) : rise !== 0 ? ('stairs' as const) : ('walk' as const),
    };
  });
  return { nodes, links, zones: plan.zones, start: plan.start, exit: plan.exit };
}
