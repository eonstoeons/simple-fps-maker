import { describe, expect, it } from 'vitest';
import { layerRank, packLayers, type LayerImage } from './renderer';

// How the world's pictures are packed into texture layers when a graphics card cannot hold them all.

const pic = (id: string): LayerImage => ({ id, source: { width: 64, height: 64 } as unknown as TexImageSource });
/** A big prop view cut into n × n tiles, as textures.ts loadPropImages makes them. */
const tiles = (view: string, n: number): LayerImage[] => Array.from({ length: n * n }, (_, i) => pic(`${view}#${i % n},${Math.floor(i / n)}`));
const creature = (id: string, frames: number): LayerImage[] => Array.from({ length: frames }, (_, i) => pic(`enemy/${id}/f${i}`));

describe('packing pictures into layers', () => {
  it('what the player fights comes first, props and decorations last', () => {
    expect(layerRank('enemy/soldier/idle_r0')).toBe(0);
    expect(layerRank('fighter/1/walk_r2')).toBe(0);
    expect(layerRank('wall_brick')).toBe(1);
    expect(layerRank('pickup_shotgun')).toBe(1);
    expect(layerRank('sign/0#0,0')).toBe(2);
    expect(layerRank('prop/crate/v0')).toBe(3);
    expect(layerRank('deco_lamp')).toBe(3);
  });

  it('everything fits: nothing shrunk or dropped, creatures first, the rest in order', () => {
    const all = [pic('deco_lamp'), pic('wall_brick'), ...creature('zombie', 2)];
    const { layers, merged, dropped } = packLayers(all, 100);
    expect(layers.map((l) => l.id)).toEqual(['enemy/zombie/f0', 'enemy/zombie/f1', 'wall_brick', 'deco_lamp']);
    expect([merged, dropped]).toEqual([0, 0]);
  });

  it('too full: big props are shrunk to one layer a view before anything is left out', () => {
    const all = [...tiles('prop/tank/v0', 3), ...tiles('prop/tank/v1', 3), ...tiles('prop/desk/v0', 2), pic('wall_brick'), ...creature('boss', 20)];
    // 9 + 9 + 4 + 1 + 20 = 43 pictures in 30 layers: the two 3 x 3 views are shrunk (43 - 16 = 27), the desk stays in tiles.
    const { layers, merged, dropped } = packLayers(all, 30);
    expect(merged).toBe(2);
    expect(dropped).toBe(0);
    const ids = layers.map((l) => l.id);
    expect(ids).toContain('prop/tank/v0');
    expect(ids).toContain('prop/tank/v1');
    expect(ids.some((id) => id.startsWith('prop/tank/v0#'))).toBe(false);
    expect(ids.filter((id) => id.startsWith('prop/desk/v0#'))).toHaveLength(4);
    const tank = layers.find((l) => l.id === 'prop/tank/v0')!;
    expect(tank.n).toBe(3);
    expect(tank.tiles).toHaveLength(9);
    expect(ids.filter((id) => id.startsWith('enemy/'))).toHaveLength(20);
  });

  it('still too full: the least important are left out, never a creature while anything else is in', () => {
    const all = [pic('deco_a'), pic('deco_b'), pic('sign/0#0,0'), pic('wall_brick'), ...creature('hound', 6)];
    const { layers, dropped } = packLayers(all, 8);
    expect(dropped).toBe(2);
    const ids = layers.map((l) => l.id);
    expect(ids.filter((id) => id.startsWith('enemy/'))).toHaveLength(6);
    expect(ids).toContain('wall_brick');
    expect(ids).not.toContain('deco_a');
    expect(ids).not.toContain('deco_b');
  });
});
