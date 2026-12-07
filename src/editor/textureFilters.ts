/**
 * Quick filters for the Floors and Ceilings tabs: a texture's condition (clean, worn, damaged…)
 * and what it is made of or how it is built (tiles, wood, beams…). Each filter is a list of the
 * built-in textures' own tags (textures.json), so a filter only finds what the tags say.
 */
import { PACKS } from './search';

export interface TextureGroup {
  id: string;
  name: string;
  /** Tags of the built-in textures: a texture with any of them is in the group. */
  tags: readonly string[];
}

/** How worn the surface is: the same choices on floors and ceilings. */
export const CONDITIONS: readonly TextureGroup[] = [
  { id: 'clean', name: 'Clean', tags: ['clean', 'polished', 'glossy', 'sterile', 'new', 'waxed', 'cleanroom'] },
  { id: 'worn', name: 'Worn', tags: ['worn', 'old', 'weathered', 'chipped', 'peeling', 'sagging', 'abandoned', 'eroded', 'trampled'] },
  {
    id: 'damaged',
    name: 'Damaged',
    tags: [
      'damaged',
      'damage',
      'broken',
      'cracked',
      'crack',
      'collapsed',
      'rubble',
      'spalled',
      'pothole',
      'hole',
      'holes',
      'missing',
      'scorched',
      'burned',
      'burnt',
      'charred',
      'crater',
      'debris',
      'explosion',
      'blast',
    ],
  },
  {
    id: 'dirty',
    name: 'Dirty',
    tags: [
      'dirty',
      'stain',
      'stained',
      'stains',
      'grime',
      'dust',
      'dusty',
      'mold',
      'moldy',
      'mould',
      'mildew',
      'rot',
      'rotten',
      'rust',
      'rusted',
      'corroded',
      'soot',
      'contaminated',
      'leak',
    ],
  },
  { id: 'bloody', name: 'Bloody', tags: ['blood', 'bloodstained', 'gore', 'splatter', 'arterial', 'massacre', 'murder', 'slaughterhouse'] },
  { id: 'overgrown', name: 'Overgrown', tags: ['overgrown', 'moss', 'weeds', 'lichen', 'roots', 'reclaimed', 'algae'] },
];

/** What a floor or ceiling is made of, or how it is built. */
export const STRUCTURES: Readonly<Record<'floor' | 'ceiling', readonly TextureGroup[]>> = {
  floor: [
    {
      id: 'tiles',
      name: 'Tiles',
      tags: ['tile', 'tiles', 'mosaic', 'checker', 'terracotta', 'ceramic', 'porcelain', 'linoleum', 'vinyl', 'vct', 'tesserae', 'encaustic', 'terrazzo'],
    },
    {
      id: 'wood',
      name: 'Wood',
      tags: ['wood', 'planks', 'plank', 'floorboards', 'boards', 'parquet', 'hardwood', 'decking', 'laminate', 'bamboo', 'boardwalk'],
    },
    {
      id: 'stone',
      name: 'Stone',
      tags: [
        'stone',
        'stones',
        'flagstone',
        'flagstones',
        'marble',
        'granite',
        'cobblestones',
        'cobble',
        'slab',
        'slabs',
        'paving',
        'limestone',
        'sandstone',
        'slate',
        'travertine',
        'basalt',
      ],
    },
    { id: 'concrete', name: 'Concrete', tags: ['concrete', 'asphalt', 'tarmac', 'cement', 'epoxy', 'pavement'] },
    {
      id: 'metal',
      name: 'Metal',
      tags: ['metal', 'steel', 'grate', 'grating', 'mesh', 'plate', 'plates', 'diamond', 'tread', 'catwalk', 'perforated', 'aluminium'],
    },
    { id: 'soft', name: 'Carpet & mats', tags: ['carpet', 'straw', 'rush', 'woven', 'tatami', 'mat', 'rubber', 'hay'] },
    {
      id: 'ground',
      name: 'Earth & nature',
      tags: ['soil', 'dirt', 'earth', 'mud', 'sand', 'gravel', 'grass', 'leaves', 'snow', 'ground', 'ice', 'rock', 'pebbles'],
    },
    { id: 'liquid', name: 'Liquids', tags: ['water', 'lava', 'slime', 'acid', 'tar'] },
    { id: 'organic', name: 'Organic & alien', tags: ['organic', 'flesh', 'alien', 'hive', 'resin', 'meat'] },
  ],
  ceiling: [
    { id: 'panels', name: 'Panels & tiles', tags: ['panels', 'panel', 'tiles', 'tile', 'acoustic', 't-bar', 'suspended', 'drop', 'tin', 'pressed'] },
    {
      id: 'beams',
      name: 'Beams & wood',
      tags: ['beams', 'beam', 'timber', 'rafters', 'joists', 'wood', 'wooden', 'boards', 'logs', 'trusses', 'truss', 'planks'],
    },
    { id: 'plaster', name: 'Plaster & ornate', tags: ['plaster', 'drywall', 'stipple', 'fresco', 'mural', 'ornate', 'coffered', 'vault', 'dome'] },
    { id: 'concrete', name: 'Concrete', tags: ['concrete', 'slab', 'rebar', 'brutalist', 'waffle'] },
    {
      id: 'metal',
      name: 'Metal & pipes',
      tags: ['metal', 'steel', 'pipes', 'pipe', 'ducts', 'duct', 'vents', 'vent', 'cables', 'girders', 'i-beam', 'corrugated', 'grate', 'grille', 'machinery'],
    },
    { id: 'rock', name: 'Rock & cave', tags: ['rock', 'cave', 'stalactites', 'cavern', 'earth', 'soil', 'stone'] },
    { id: 'open', name: 'Glass & sky', tags: ['sky', 'glass', 'skylight', 'skylights', 'canopy', 'stars', 'tent', 'canvas'] },
    { id: 'organic', name: 'Organic', tags: ['organic', 'membrane', 'hive', 'resin', 'ribs', 'roots', 'webs', 'cobwebs'] },
  ],
};

/** Is a texture in the group (by its own tags)? */
export function inGroup(t: { tags?: readonly string[] }, g: TextureGroup): boolean {
  return !!t.tags?.some((tag) => g.tags.includes(tag));
}

/** One line saying what a built-in texture is, from its own tags and theme packs ("concrete, grey, crack, stain · Industrial, Urban"). */
export function textureBlurb(t: { tags?: readonly string[]; packs?: readonly string[] }): string {
  const tags = (t.tags ?? []).filter((tag) => tag !== 'floor' && tag !== 'ceiling').slice(0, 6);
  const packs = (t.packs ?? []).map((p) => PACKS.find((x) => x.id === p)?.name ?? p).slice(0, 3);
  return [tags.join(', '), packs.join(', ')].filter(Boolean).join(' · ');
}
