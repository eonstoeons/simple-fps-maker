/**
 * The map generator's last step: check the map with the editor's own map checks (the ones the Problems panel shows),
 * then the generator's own: every key, the exit and every start reachable in the order the game allows, supplies in
 * range, the mode's markers there, and the map inside the frame-rate budget. A map that fails is never handed out
 * as a good one: the generator tries the next variation.
 */
import { getTexture } from '../../assets/builtin';
import { buildSpace, cellSpan, type Space } from '../space';
import { progressReach, validateLevel, type Problem } from '../validate';
import type { Difficulty, Level } from '../types';
import type { StoryDocument, StorySequence } from '../story';
import type { Dialogue, Speaker } from '../dialogue';
import type { Placed } from './populate';
import { RULES, ammoShareFor, type GenMode, type SizeId } from './rules';
import { START_NEAR, badFoeCell } from './enemyCheck';
import { isFoe } from '../rules';

export interface CheckResult {
  ok: boolean;
  /** What makes it fail, in plain words. */
  failures: string[];
  /** The editor's own problems (warnings and notes that do not fail it). */
  problems: Problem[];
}

/** Editor warnings that mean a map is broken (the rest are only advice). */
const BREAKING = [
  'unreachable',
  'thing-unreachable',
  'thing-in-wall',
  'open-to-void',
  'open-pit',
  'stairs-dead-end',
  'enemy-too-tall',
  'door-frame',
  'exit-blocked',
  'exit-unreachable',
  'locked-no-key',
  'low-ceiling',
  'missing-texture',
  'hidden-never-shown',
  'switch-no-wall',
  'remote-no-switch',
  'switch-bad-link',
  'prop-off-wall',
  'story-enemy-left-out',
];

const MUST_REACH = new Set(['exit', 'key_red', 'key_blue', 'key_yellow', 'start_coop', 'start_dm', 'start_red', 'start_blue', 'horde_spawn']);

export function checkMap(
  level: Level,
  mode: GenMode,
  stats: Placed['stats'],
  documents: StoryDocument[] = [],
  sizeId: SizeId = 'huge',
  hybrid = false,
  difficulty: Difficulty = 'medium',
  /** `space`: the space the gate built for this very map (DQA-31: not built again). */
  extra: { dialogues?: Dialogue[]; speakers?: Speaker[]; sequences?: StorySequence[]; space?: Space } = {},
): CheckResult {
  const failures: string[] = [];
  const story = { sequences: extra.sequences ?? [], documents, speakers: extra.speakers ?? [], dialogues: extra.dialogues ?? [] };
  const problems = validateLevel(level, (id) => !!getTexture(id), story);
  for (const p of problems) {
    const kind = p.id.split(':')[0];
    if (p.severity === 'error') failures.push(`${kind}: ${p.message}`);
    else if (BREAKING.includes(kind)) failures.push(`${kind}: ${p.message}`);
  }

  // Everything that matters reachable, opening doors only as the game allows (keys first, switches first).
  const space = extra.space ?? buildSpace(level);
  // (VERT: things on every floor, the ground's first; the ground is floors[0].)
  const placedOn = level.floors.flatMap((fl, fi) => fl.things.map((t) => ({ t, fi })));
  const all = placedOn.map((p) => p.t);
  const start = placedOn.find((p) => p.t.type === 'player_start');
  if (start) {
    const s = cellSpan(space, start.fi, Math.floor(start.t.x), Math.floor(start.t.y));
    if (s >= 0) {
      const { reach } = progressReach(level, space, s);
      for (const { t, fi } of placedOn) {
        if (!MUST_REACH.has(t.type) && !t.type.startsWith('weapon_')) continue;
        const sp = cellSpan(space, fi, Math.floor(t.x), Math.floor(t.y));
        const on = fi ? ` on ${level.floors[fi].name}` : '';
        if (sp < 0 || !reach[sp]) failures.push(`cannot reach the ${t.type.replace(/_/g, ' ')} at (${Math.floor(t.x)}, ${Math.floor(t.y)})${on}`);
      }
      // DENS (S7): enemies and pickups on the floors above: reachable (a fight that can be finished, a reward that can
      // be taken); an enemy never on stairs, a door, a lift or a floor it cannot stand on, never right over the start,
      // and never at an open edge (it looks down) within twice that of the start: no shot at the player from above
      // before the game has begun.
      for (const { t, fi } of placedOn) {
        if (!fi) continue;
        const foe = isFoe(t);
        if (!foe && !t.type.startsWith('ammo_') && !t.type.startsWith('pickup_') && !t.type.startsWith('weapon_')) continue;
        const x = Math.floor(t.x);
        const y = Math.floor(t.y);
        const fl = level.floors[fi];
        const what = `the ${t.type.replace(/_/g, ' ')} at (${x}, ${y}) on ${fl.name}`;
        const sp = cellSpan(space, fi, x, y);
        if (sp < 0 || !reach[sp]) failures.push(`cannot reach ${what}`);
        if (!foe) continue;
        if (badFoeCell(fl.cells[y * fl.width + x])) failures.push(`${what} stands where it cannot`);
        const d = Math.hypot(t.x - start.t.x, t.y - start.t.y);
        const edge = [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].some(([dx, dy]) => {
          const c = fl.cells[(y + dy) * fl.width + x + dx];
          return x + dx >= 0 && x + dx < fl.width && y + dy >= 0 && y + dy < fl.height && c?.kind === 'empty';
        });
        if (d < START_NEAR) failures.push(`${what} is right over the start`);
        else if (edge && d < 2 * START_NEAR) failures.push(`${what} looks down on the start`);
      }
    }
  }

  // The mode's own markers.
  const count = (type: string) => all.filter((t) => t.type === type).length;
  if ((mode === 'campaign' || mode === 'coop') && count('exit') === 0) failures.push('no exit');
  if (mode === 'coop' && count('start_coop') < 1) failures.push('no co-op starts');
  if ((mode === 'deathmatch' || (mode === 'horde' && hybrid)) && count('start_dm') < 4) failures.push(`only ${count('start_dm')} deathmatch starts`);
  if (mode === 'team' && (count('start_red') < 2 || count('start_blue') < 2)) failures.push('team starts missing on one side');
  if ((mode === 'horde' || (mode === 'deathmatch' && hybrid)) && count('horde_spawn') < 2) failures.push(`only ${count('horde_spawn')} horde entries`);

  // Supplies: enough ammunition for the enemies, but not a flood (the range follows the difficulty's supplies).
  if ((mode === 'campaign' || mode === 'coop') && stats.enemyHealth > 0) {
    const share = stats.ammoDamage / stats.enemyHealth;
    const scale = ammoShareFor(mode, difficulty) / RULES.ammoShare;
    if (share < RULES.ammoRange[0] * scale) failures.push(`too little ammunition (${share.toFixed(2)}× the enemies' health)`);
    // (A single pickup is never a flood: a small fight on Insane can be less than one box of shells. LVL, DQA-26.)
    if (share > RULES.ammoRange[1] * scale * (mode === 'coop' ? RULES.coop.supplies : 1) && !(stats.ammoUnit && stats.ammoDamage <= stats.ammoUnit))
      failures.push(`too much ammunition (${share.toFixed(2)}× the enemies' health)`);
  }

  // Frame-rate budget: things on the map.
  const size = RULES.sizes[sizeId];
  // (DENS: a denser map's own budget, from populate: Increased and Heavy allow more enemies, rules.ts thingBudget.)
  const budget = stats.budget ?? size.props + Math.round(size.enemies * (mode === 'coop' ? RULES.coop.enemies : 1)) * 2;
  if (all.length > budget) failures.push(`too many things (${all.length}, budget ${budget})`);

  return { ok: failures.length === 0, failures, problems: problems.filter((p) => p.severity !== 'error') };
}
