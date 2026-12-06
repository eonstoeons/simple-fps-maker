/** The map's scroll bars: how big the handle is, where it sits, and how far a drag moves the view. */
import { describe, expect, it } from 'vitest';
import { clampPos, scrollRange, thumbFor } from './scroll';

describe('map scroll bars', () => {
  it('reach a quarter of a view past each edge of the map', () => {
    // A 1000 px map in a 400 px view, its left edge at the view's left edge.
    const r = scrollRange(1000, 0, 400);
    expect(r).toEqual({ pos: 0, min: -100, max: 1100 });
    expect(clampPos(-999, r, 400)).toBe(-100);
    expect(clampPos(5000, r, 400)).toBe(700);
  });

  it('always include where the view is now, even far from the map', () => {
    const r = scrollRange(1000, -3000, 400);
    expect(r.max).toBe(3400);
    expect(clampPos(r.pos, r, 400)).toBe(3000);
  });

  it('size and place the handle by how much of the map is in view', () => {
    const r = scrollRange(1000, 0, 400); // 1200 px to scroll through, 400 in view
    const t = thumbFor(r, 400, 300);
    expect(t.scrollable).toBe(true);
    expect(t.size).toBeCloseTo(100);
    expect(t.start).toBeCloseTo((200 * 100) / 800);
    // Dragging the handle from one end to the other scrolls through everything.
    expect(t.perPixel * (300 - t.size)).toBeCloseTo(1200 - 400);
  });

  it('keep the handle big enough to grab', () => {
    const t = thumbFor(scrollRange(100000, 0, 400), 400, 300);
    expect(t.size).toBe(32);
  });

  it('fill the bar when the whole map is in view', () => {
    // A small map in the middle of a big view.
    const t = thumbFor(scrollRange(200, 400, 1000), 1000, 900);
    expect(t.scrollable).toBe(false);
    expect(t.size).toBe(900);
  });
});
