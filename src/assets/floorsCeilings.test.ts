/**
 * The floor and ceiling library (docs/catalog/requests/floors-ceilings-2026-12-06.md):
 * the textures and floor and ceiling details added for it, and the twenty beginner room
 * styles the list names. Pictures are read straight from src/assets/builtin.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { getRoomPreset } from '../project/presets';
import { BUILTIN_TEXTURES, getTexture, texturesFor } from './builtin';
import { getProp } from './library';

const ROOT = join(__dirname, 'builtin');

const NEW_FLOORS = [
  'floor_concrete_polished',
  'floor_concrete_rough',
  'floor_concrete_damp',
  'floor_concrete_rebar',
  'floor_stone_large',
  'floor_stone_small',
  'floor_tile_black',
  'floor_tile_grey',
  'floor_tile_quarry',
  'floor_tile_mosaic',
  'floor_tile_encaustic',
  'floor_tile_persian',
  'floor_tile_medieval',
  'floor_tile_cracked',
  'floor_granite',
  'floor_terrazzo',
  'floor_wood_dark',
  'floor_wood_light',
  'floor_wood_painted',
  'floor_wood_rotten',
  'floor_barn',
  'floor_ship_deck',
  'floor_laminate',
  'floor_tatami',
  'floor_bamboo',
  'floor_metal_rusted',
  'floor_perforated',
  'floor_tread_alu',
  'floor_carpet_plain',
  'floor_carpet_blue',
  'floor_carpet_bloody',
  'floor_carpet_burned',
  'floor_carpet_moldy',
  'floor_epoxy',
  'floor_drain_channel',
  'floor_vct',
  'floor_operating',
  'floor_morgue',
  'floor_lab_contaminated',
  'floor_biohazard',
  'floor_cleanroom',
  'floor_raised_access',
  'floor_asphalt_cracked',
  'floor_asphalt_wet',
  'floor_snow_packed',
  'floor_pine_needles',
  'floor_overgrown',
  'floor_runes',
  'floor_crystal',
  'floor_bones',
  'floor_dragon_lair',
  'floor_dwarven',
  'floor_cathedral',
  'floor_tomb',
  'floor_glass',
  'floor_scifi_hex',
  'floor_scifi_white',
  'floor_alien_metal',
  'floor_neon',
  'floor_cryo',
  // Part 11, example 3: "sterile white epoxy" for a laboratory.
  'floor_epoxy_white',
];

const NEW_CEILINGS = [
  'ceil_plaster',
  'ceil_mold',
  'ceil_soot',
  'ceil_blood',
  'ceil_tiles_black',
  'ceil_tin',
  'ceil_grid_exposed',
  'ceil_steel_beams',
  'ceil_waffle',
  'ceil_cable_tray',
  'ceil_timber_dark',
  'ceil_logs',
  'ceil_attic',
  'ceil_wood_rotten',
  'ceil_japanese',
  'ceil_carved_wood',
  'ceil_beadboard',
  'ceil_fresco',
  'ceil_ornate',
  'ceil_mosaic',
  'ceil_runes',
  'ceil_crystal',
  'ceil_dwarven',
  'ceil_inscriptions',
  'ceil_scifi_hex',
  'ceil_machinery',
  'ceil_light_strips',
  'ceil_neon',
  'ceil_cleanroom',
  'ceil_conduit',
  'ceil_station',
  'ceil_alien_metal',
  'ceil_roots',
  'ceil_webs',
  'ceil_infested',
  'ceil_contaminated',
  'ceil_occult',
  'ceil_bullet',
];

/** Walls and stair steps made to match the style sets (cyberpunk, alien, prehistoric, ruins, palace). */
const NEW_WALLS = ['wall_neon'];
const NEW_TRIMS = ['trim_neon', 'trim_alien', 'trim_rock', 'trim_broken', 'trim_marble'];

const FLOOR_DETAILS = [
  'vent_grille_floor',
  'hatch_floor',
  'trapdoor_wood',
  'exit_arrow_floor',
  'biohazard_floor',
  'radiation_floor',
  'medical_cross_floor',
  'red_line_floor',
  'restricted_floor',
  'landing_pad',
  'star_stencil_floor',
  'missing_tiles',
  'cables_floor',
  'roots_floor',
];
const CEILING_DETAILS = [
  'sprinkler',
  'smoke_detector',
  'dome_camera',
  'pa_speaker',
  'hanging_wires',
  'hanging_chains',
  'cobweb_hanging',
  'exit_sign_hanging',
  'hanging_debris',
  'ceiling_fan',
  'track_spotlights',
  'beacon_ceiling',
  'hanging_roots',
];
/** Marks laid flat on the ceiling, face down (mount ceiling_flat). */
const CEILING_MARKS = ['water_stain_ceiling', 'crack_ceiling', 'scorch_ceiling', 'mold_ceiling', 'blood_ceiling', 'inscription_ceiling'];

/** The beginner presets the list asks for, and the room style that is each one. */
const BEGINNER_PRESETS: [string, string][] = [
  ['Abandoned hospital', 'abandoned_hospital'],
  ['Research laboratory', 'lab'],
  ['Underground bunker', 'bunker'],
  ['Industrial warehouse', 'warehouse'],
  ['Military facility', 'military_facility'],
  ['Spaceship corridor', 'ship_corridor'],
  ['Space station', 'space_station'],
  ['Medieval dungeon', 'dungeon_cell'],
  ['Ancient temple', 'temple'],
  ['Castle interior', 'castle_hall'],
  ['Modern apartment', 'apartment'],
  ['Abandoned house', 'abandoned_house'],
  ['Office building', 'office'],
  ['Underground parking garage', 'parking'],
  ['Sewer system', 'sewer'],
  ['Underground tunnel', 'maintenance'],
  ['Cave system', 'cavern'],
  ['Alien facility', 'alien_facility'],
  ['Post-apocalyptic building', 'ruined_building'],
  ['Cyberpunk interior', 'cyberpunk'],
];

/** An 8-bit RGB or RGBA PNG (what tools/art writes) as rows of [r, g, b] values. */
function readPng(path: string): { w: number; h: number; px: number[][][] } {
  const b = readFileSync(path);
  let i = 8;
  let w = 0;
  let h = 0;
  let type = 0;
  const idat: Buffer[] = [];
  while (i < b.length) {
    const n = b.readUInt32BE(i);
    const kind = b.toString('ascii', i + 4, i + 8);
    const data = b.subarray(i + 8, i + 8 + n);
    if (kind === 'IHDR') {
      w = data.readUInt32BE(0);
      h = data.readUInt32BE(4);
      expect(data[8], `${path}: bit depth`).toBe(8);
      type = data[9];
      expect(data[12], `${path}: interlaced`).toBe(0);
    } else if (kind === 'IDAT') idat.push(data);
    i += 12 + n;
  }
  expect([2, 6], `${path}: colour type`).toContain(type);
  const bpp = type === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * bpp;
  let prev = new Uint8Array(stride);
  const px: number[][][] = [];
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)];
    const line = new Uint8Array(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? line[x - bpp] : 0;
      const up = prev[x];
      const c = x >= bpp ? prev[x - bpp] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = up;
      else if (f === 3) p = (a + up) >> 1;
      else if (f === 4) {
        const pa = Math.abs(up - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + up - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      line[x] = (line[x] + p) & 255;
    }
    px.push(Array.from({ length: w }, (_, x) => [line[x * bpp], line[x * bpp + 1], line[x * bpp + 2]]));
    prev = line;
  }
  return { w, h, px };
}

/**
 * How sharp the wrap edge (last column against the first) is, against lines already in
 * the texture. A tile, plank or panel joint may lie on the edge by design, so the edge is
 * compared with the line one half, quarter and eighth of the texture away (where a
 * repeating joint falls) and with twice the texture's usual neighbour difference. Above 1
 * the edge is sharper than both. This catches a clear break (a cut-off pattern, a
 * gradient); fine judgement of the look was done by eye on 2 x 2 tiled sheets.
 */
function seam(px: number[][][], across: boolean): number {
  const h = px.length;
  const w = px[0].length;
  const at = (x: number, y: number) => (across ? px[x][y] : px[y][x]);
  const n = across ? h : w;
  const rows = across ? w : h;
  const d: number[] = [];
  for (let x = 0; x < n; x++) {
    let s = 0;
    for (let y = 0; y < rows; y++) {
      const p = at(x, y);
      const q = at((x + 1) % n, y);
      s += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]);
    }
    d.push(s / rows);
  }
  const edge = d[n - 1];
  const samePlace = Math.max(d[n - 1 - n / 2], d[n - 1 - n / 4], d[n - 1 - n / 8]);
  const inside = d.slice(0, -1).sort((a, b) => a - b);
  const median = inside[inside.length >> 1];
  return edge / Math.max(samePlace, 2 * median, 1);
}

describe('floor and ceiling library', () => {
  it('adds 61 floors, 38 ceilings, a wall and 5 stair steps, each new and named', () => {
    const all = [...NEW_FLOORS, ...NEW_CEILINGS, ...NEW_WALLS, ...NEW_TRIMS];
    expect(all).toHaveLength(105);
    expect(new Set(all).size).toBe(all.length);
    const names = new Set(BUILTIN_TEXTURES.map((t) => t.name));
    expect(names.size, 'every built-in texture has its own name').toBe(BUILTIN_TEXTURES.length);
    for (const [ids, category] of [
      [NEW_FLOORS, 'floor'],
      [NEW_CEILINGS, 'ceiling'],
      [NEW_WALLS, 'wall'],
      [NEW_TRIMS, 'trim'],
    ] as const)
      for (const id of ids) {
        const t = getTexture(id);
        expect(t, id).toBeDefined();
        expect(t!.category, id).toBe(category);
        expect(t!.name.length, id).toBeGreaterThan(3);
        expect(t!.packs?.length ?? 0, `${id} packs`).toBeGreaterThan(0);
        expect(t!.tags?.length ?? 0, `${id} tags`).toBeGreaterThan(0);
        expect(existsSync(join(ROOT, 'textures', `${id}.png`)), `${id}.png`).toBe(true);
      }
  });

  it('lists every new texture in the editor, under its own tab', () => {
    const ids = (use: Parameters<typeof texturesFor>[0]) => new Set(texturesFor(use).map((t) => t.id));
    const floors = ids('floor');
    const ceilings = ids('ceiling');
    const walls = ids('wall');
    const steps = ids('step');
    for (const id of NEW_FLOORS) expect(floors.has(id), id).toBe(true);
    for (const id of NEW_CEILINGS) expect(ceilings.has(id), id).toBe(true);
    for (const id of NEW_WALLS) expect(walls.has(id), id).toBe(true);
    for (const id of NEW_TRIMS) expect(steps.has(id), id).toBe(true);
  });

  it('every new texture is a 64 x 64 picture that tiles: floors and ceilings both ways, walls and steps side by side', () => {
    const bad: string[] = [];
    for (const id of [...NEW_FLOORS, ...NEW_CEILINGS, ...NEW_WALLS, ...NEW_TRIMS]) {
      const { w, h, px } = readPng(join(ROOT, 'textures', `${id}.png`));
      expect([w, h], id).toEqual([64, 64]);
      const lr = seam(px, false);
      if (lr > 3) bad.push(`${id}: left and right edges (${lr.toFixed(2)})`);
      if (id.startsWith('floor_') || id.startsWith('ceil_')) {
        const tb = seam(px, true);
        if (tb > 3) bad.push(`${id}: top and bottom edges (${tb.toFixed(2)})`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('the seam check does catch a broken edge', () => {
    // A painted texture cut short (its right edge no longer meets its left) and a smooth gradient.
    // It is a coarse check: a cut through fine noise or along a joint can pass, and looks fine too.
    const { px } = readPng(join(ROOT, 'textures', 'ceil_fresco.png'));
    const cut = px.map((row) => row.slice(0, 40));
    expect(seam(cut, false)).toBeGreaterThan(3);
    const ramp = Array.from({ length: 64 }, () => Array.from({ length: 64 }, (_, x) => [x * 3, x * 3, x * 3]));
    expect(seam(ramp, false)).toBeGreaterThan(3);
    expect(seam(ramp, true)).toBeLessThanOrEqual(3);
  });

  it('floor details lie flat on the floor, ceiling details hang from the ceiling or lie flat on it, none in the way', () => {
    for (const [ids, mount, group] of [
      [FLOOR_DETAILS, 'floor', 'Floor details'],
      [CEILING_DETAILS, 'ceiling', 'Ceiling details'],
      [CEILING_MARKS, 'ceiling_flat', 'Ceiling details'],
    ] as const)
      for (const id of ids) {
        const p = getProp(id);
        expect(p, id).toBeDefined();
        expect(p!.mount, id).toBe(mount);
        expect(p!.group, id).toBe(group);
        expect(p!.solid, id).toBe(false);
        const { w, h } = readPng(join(ROOT, 'props', 'props-surfaces', `${id}.png`));
        expect([w, h], id).toEqual([64, 64]);
      }
  });

  it('every beginner preset is a room style with a matching floor, ceiling and walls', () => {
    for (const [name, id] of BEGINNER_PRESETS) {
      const p = getRoomPreset(id);
      expect(p, `${name}: ${id}`).toBeDefined();
      expect(getTexture(p!.wall)?.category, `${id} wall`).toBe('wall');
      expect(getTexture(p!.floor)?.category, `${id} floor`).toBe('floor');
      expect(getTexture(p!.ceiling)?.category, `${id} ceiling`).toMatch(/^(ceiling|sky)$/);
    }
    // The seven made for the list use the new floors and ceilings.
    const made = ['abandoned_hospital', 'military_facility', 'space_station', 'abandoned_house', 'alien_facility', 'ruined_building', 'cyberpunk'];
    for (const id of made) {
      const p = getRoomPreset(id)!;
      expect(p.name, id).toBe(BEGINNER_PRESETS.find(([, x]) => x === id)![0]);
      expect(
        [...NEW_FLOORS, ...NEW_CEILINGS].some((t) => t === p.floor || t === p.ceiling),
        id,
      ).toBe(true);
    }
  });
});
