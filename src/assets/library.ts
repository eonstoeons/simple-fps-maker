/**
 * The built-in creature and prop library: every pack in
 * src/assets/builtin/creatures/ and src/assets/builtin/props/ (see
 * docs/ASSET_PIPELINE.md). The pack files are read once at start-up; the
 * pictures are only URLs here, decoded when a map or the editor needs them.
 *
 * A creature or prop with a mistake is left out with a console warning
 * (never a crash); src/assets/library.test.ts reports every mistake.
 *
 * Tests can add their own small packs before the app starts, by setting
 * `globalThis.__SFM_TEST_PACKS__ = { creatures: [{ json, files }], props: [...] }`
 * in an init script (`files`: picture file name → data: URL).
 */
import { CREATURE_GROUPS, countsAsEnemy, frameCell, parseCreaturePack, type CreatureData, type CreatureGroup, type PackProblem } from './creatures';
import { parsePropPack, type PropData } from './props';
import spriteManifest from './builtin/sprites/sprites.json';
import { creatureId } from './renamed';

/** The game's own nine enemies: pack creatures may not use their ids. */
export const CLASSIC_ENEMY_IDS: readonly string[] = ['soldier', 'zombie', 'demon', 'skitter', 'boss', 'alien', 'gunner', 'hound', 'bloater'];

export interface Creature extends CreatureData {
  /** The sheet picture (a data: URL in builds). */
  url: string;
  /** It counts as an enemy (hostile or defensive). */
  counts: boolean;
}

export interface Prop extends PropData {
  url: string;
}

interface TestPack {
  json: unknown;
  files: Record<string, string>;
}

const creatureJson = import.meta.glob('./builtin/creatures/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const creaturePng = import.meta.glob('./builtin/creatures/**/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const propJson = import.meta.glob('./builtin/props/*.json', { eager: true, import: 'default' }) as Record<string, unknown>;
const propPng = import.meta.glob('./builtin/props/**/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;

const testPacks = (globalThis as { __SFM_TEST_PACKS__?: { creatures?: TestPack[]; props?: TestPack[] } }).__SFM_TEST_PACKS__ ?? {};

/** Every problem found in the packs (creatures and props). */
export const PACK_PROBLEMS: PackProblem[] = [];

const warn = (p: PackProblem) => {
  PACK_PROBLEMS.push(p);
  console.warn(`Simple FPS Maker - Retro: ${p.pack}${p.id ? `, "${p.id}"` : ''}: ${p.message}. It is left out.`);
};

/** The picture for a pack file's picture name: in the folder named like the pack file, or like its "pack" name. */
function findUrl(urls: Record<string, string>, dir: string, base: string, pack: string, file: string): string {
  return urls[`${dir}/${base}/${file}`] ?? urls[`${dir}/${pack}/${file}`] ?? '';
}

const creatures = new Map<string, Creature>();
{
  const reserved = new Set(CLASSIC_ENEMY_IDS);
  const sources: { source: string; json: unknown; url: (pack: string, file: string) => string }[] = [
    ...Object.entries(creatureJson)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, json]) => {
        const base = path.replace(/^.*\//, '').replace(/\.json$/, '');
        return { source: `creatures/${base}.json`, json, url: (pack: string, file: string) => findUrl(creaturePng, './builtin/creatures', base, pack, file) };
      }),
    ...(testPacks.creatures ?? []).map((t, i) => ({
      source: `test creatures ${i + 1}`,
      json: t.json,
      url: (_pack: string, file: string) => t.files[file] ?? '',
    })),
  ];
  for (const s of sources) {
    const { creatures: list, problems } = parseCreaturePack(s.json, s.source, reserved);
    for (const p of problems) warn(p);
    for (const c of list) {
      if (creatures.has(c.id)) {
        warn({ pack: s.source, id: c.id, message: `the id is already used by the pack "${creatures.get(c.id)!.pack}"` });
        continue;
      }
      const url = s.url(c.pack, c.sheet.file);
      if (!url) {
        warn({ pack: s.source, id: c.id, message: `its sheet "${c.sheet.file}" is not in the pack's folder` });
        continue;
      }
      creatures.set(c.id, { ...c, url, counts: countsAsEnemy(c.temper) });
    }
  }
}

const props = new Map<string, Prop>();
{
  const sources: { source: string; json: unknown; url: (pack: string, file: string) => string }[] = [
    ...Object.entries(propJson)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([path, json]) => {
        const base = path.replace(/^.*\//, '').replace(/\.json$/, '');
        return { source: `props/${base}.json`, json, url: (pack: string, file: string) => findUrl(propPng, './builtin/props', base, pack, file) };
      }),
    ...(testPacks.props ?? []).map((t, i) => ({ source: `test props ${i + 1}`, json: t.json, url: (_pack: string, file: string) => t.files[file] ?? '' })),
  ];
  // A prop's id names its picture, like a built-in decoration's: they may not be the same.
  const reserved = new Set(Object.keys((spriteManifest as { sprites: Record<string, unknown> }).sprites));
  for (const s of sources) {
    const { props: list, problems } = parsePropPack(s.json, s.source, reserved);
    for (const p of problems) warn(p);
    for (const p of list) {
      if (props.has(p.id) || creatures.has(p.id)) {
        warn({ pack: s.source, id: p.id, message: 'the id is already used by another prop or creature' });
        continue;
      }
      const url = s.url(p.pack, p.file);
      if (!url) {
        warn({ pack: s.source, id: p.id, message: `its picture "${p.file}" is not in the pack's folder` });
        continue;
      }
      props.set(p.id, { ...p, url });
    }
  }
}

/** Every pack creature, by id (the nine classic enemies are not in it). */
export const CREATURES: ReadonlyMap<string, Creature> = creatures;
/** Every pack creature, in the editor's order: by group, then family, then name. */
export const CREATURE_LIST: readonly Creature[] = [...creatures.values()].sort(
  (a, b) =>
    CREATURE_GROUPS.findIndex((g) => g.id === a.group) - CREATURE_GROUPS.findIndex((g) => g.id === b.group) ||
    a.family.localeCompare(b.family) ||
    a.name.localeCompare(b.name),
);
/** A pack creature by id (an old id of a renamed one finds it too: src/assets/renamed.ts). */
export const getCreature = (id: string): Creature | undefined => creatures.get(creatureId(id));

/** Every pack prop, by id. */
export const PROPS: ReadonlyMap<string, Prop> = props;
/** Every pack prop, by group and then name. */
export const PROP_LIST: readonly Prop[] = [...props.values()].sort((a, b) => a.group.localeCompare(b.group) || a.name.localeCompare(b.name));
export const getProp = (id: string): Prop | undefined => props.get(id);
/**
 * Where a library prop's front view is in a loaded picture `w` × `h` of it: a square from the left (x, y, width,
 * height). Its sheet holds every view side by side, so drawn whole it shows a row of small copies (owner,
 * 2026-12-11: vehicles "spawn 4"). null: not a library prop, or the picture is that one view already.
 */
export function propFrontView(id: string, w: number, h: number): [number, number, number, number] | null {
  if (!getProp(id) || !w || !h || w === h) return null;
  // A sheet is one view tall, at whatever scale it was loaded.
  const side = Math.min(w, h);
  return [0, 0, side, side];
}
/** The prop groups, in order. */
export const PROP_GROUPS: readonly string[] = [...new Set(PROP_LIST.map((p) => p.group))];

/** The group name shown for a creature group id. */
export const groupName = (g: CreatureGroup): string => CREATURE_GROUPS.find((x) => x.id === g)?.name ?? g;

/** Where a creature's front-facing standing picture is in its sheet (for thumbnails). */
export function creatureThumbCell(c: Creature): { x: number; y: number; size: number } {
  return frameCell(c.sheet, 'idle_r0') ?? { x: 0, y: 0, size: 64 * c.sheet.tiles };
}

export type { CreatureGroup, PackProblem };
