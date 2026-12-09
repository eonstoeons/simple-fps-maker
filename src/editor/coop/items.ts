/**
 * The controller's previous / next tool and previous / next item (the object a tool places, the texture it paints),
 * and the words a player's part of the screen shows ("Paint wall · Brick"). Pure: the brush and tool go in, the change
 * comes out (items.test.ts).
 */
import { BUILTIN_TEXTURES, SKY_TEXTURE, getTexture } from '../../assets/builtin';
import type { FillLayer } from '../../project/ops';
import { PLACEABLE, thingInfo } from '../../project/things';
import type { AssetMeta } from '../../project/types';
import { toolInfo } from '../tools';
import type { Brush, ToolId } from '../types';

/** The tools a controller steps through (Grab is Build mode off: View + Y). */
export const PAD_TOOLS: readonly ToolId[] = [
  'select',
  'room',
  'corridor',
  'stairs',
  'door',
  'window',
  'wall',
  'floor',
  'ceiling',
  'fill',
  'erase',
  'start',
  'exit',
  'thing',
  'pick',
];

/** The tool before or after `tool` (Grab, or a tool not in the list: the first or last). */
export function nextTool(tool: ToolId, dir: 1 | -1): ToolId {
  const i = PAD_TOOLS.indexOf(tool);
  if (i < 0) return dir > 0 ? PAD_TOOLS[0] : PAD_TOOLS[PAD_TOOLS.length - 1];
  return PAD_TOOLS[(i + dir + PAD_TOOLS.length) % PAD_TOOLS.length];
}

/** Objects that open a window to write in when placed (a document, a computer) or Properties (a sign): not on a controller. */
const WRITING = new Set(['document', 'terminal', 'computer', 'sign', 'sign_post']);

/** The objects a controller steps through: the library's enemies, weapons, objects and power-ups. */
export const PAD_THINGS: readonly Brush['thing'][] = PLACEABLE.filter(
  (t) => (t.tab === 'enemies' || t.tab === 'weapons' || t.tab === 'objects' || t.tab === 'powerups') && !WRITING.has(t.type) && !t.broken,
).map((t) => t.type as Brush['thing']);

/** Which brush a tool's item is (null: the tool has none to choose). */
export type ItemSlot = 'thing' | 'wall' | 'floor' | 'ceiling' | 'door' | 'step';

export function itemSlot(tool: ToolId, fillLayer: FillLayer = 'floor'): ItemSlot | null {
  switch (tool) {
    case 'thing':
      return 'thing';
    case 'wall':
    case 'room':
    case 'corridor':
      return 'wall';
    case 'floor':
      return 'floor';
    case 'ceiling':
      return 'ceiling';
    case 'door':
      return 'door';
    case 'stairs':
      return 'step';
    case 'fill':
      return fillLayer;
    default:
      return null;
  }
}

/** The textures for a brush: the built-in ones of its kind, then the project's own. */
export function textureIds(slot: Exclude<ItemSlot, 'thing'>, assets: readonly AssetMeta[] = []): string[] {
  const own = assets.filter((a) => a.kind === 'texture');
  const builtin = (c: string) => BUILTIN_TEXTURES.filter((t) => t.category === c).map((t) => t.id);
  const mine = (c: 'wall' | 'floor' | 'ceiling') => own.filter((a) => (a.category ?? 'wall') === c).map((a) => a.id);
  switch (slot) {
    case 'wall':
      return [...builtin('wall'), ...mine('wall')];
    case 'floor':
      return [...builtin('floor'), ...mine('floor')];
    case 'ceiling':
      return [SKY_TEXTURE.id, ...builtin('ceiling'), ...mine('ceiling')];
    case 'door':
      return [...builtin('door'), ...own.map((a) => a.id)];
    case 'step':
      return builtin('trim');
  }
}

/** The brush change for the next (1) or previous (-1) item of the tool, or null when the tool has none. */
export function nextItem(brush: Brush, tool: ToolId, dir: 1 | -1, assets: readonly AssetMeta[] = [], fillLayer: FillLayer = 'floor'): Partial<Brush> | null {
  const slot = itemSlot(tool, fillLayer);
  if (!slot) return null;
  const list: readonly string[] = slot === 'thing' ? PAD_THINGS : textureIds(slot, assets);
  if (!list.length) return null;
  const now = brush[slot] as string;
  const i = list.indexOf(now);
  const next = list[i < 0 ? (dir > 0 ? 0 : list.length - 1) : (i + dir + list.length) % list.length];
  return { [slot]: next } as Partial<Brush>;
}

/** A texture's name (the project's own, or a built-in one). */
export function textureName(id: string, assets: readonly AssetMeta[] = []): string {
  return assets.find((a) => a.id === id)?.name ?? getTexture(id)?.name ?? id;
}

/** What the tool is called on a player's label ("Paint wall"). */
export function toolLabel(tool: ToolId): string {
  if (tool === 'wall') return 'Paint wall';
  if (tool === 'floor') return 'Paint floor';
  if (tool === 'ceiling') return 'Paint ceiling';
  if (tool === 'hand') return 'Looking (Build mode off)';
  return toolInfo(tool).name;
}

/** The item a tool uses now, in words ("Brick"; null: the tool has none). */
export function itemLabel(brush: Brush, tool: ToolId, assets: readonly AssetMeta[] = [], fillLayer: FillLayer = 'floor'): string | null {
  const slot = itemSlot(tool, fillLayer);
  if (!slot) return null;
  if (slot === 'thing') return brush.thing === 'decoration' ? 'Decoration' : thingInfo(brush.thing).name;
  return textureName(brush[slot], assets);
}
