/**
 * Scroll bars along the bottom and right edges of the map. Drag a bar's
 * handle to move the view, click the bar beside the handle to move a page,
 * or press the arrows at the ends. They move the same view as the Grab tool,
 * Space + drag and the arrow keys.
 */
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { store, useEditor } from '../store';
import { clampPos, scrollRange, thumbFor, type ScrollRange } from './scroll';

type Axis = 'x' | 'y';

/** The size of an element, kept up to date. */
function useSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

export function MapScrollbars({ viewport }: { viewport: RefObject<HTMLDivElement | null> }) {
  const size = useSize(viewport);
  return (
    <>
      <ScrollBar axis="x" viewLen={size.w} />
      <ScrollBar axis="y" viewLen={size.h} />
      <div className="map-scroll-corner" aria-hidden="true" />
    </>
  );
}

function ScrollBar({ axis, viewLen }: { axis: Axis; viewLen: number }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const track = useSize(trackRef);
  const trackLen = axis === 'x' ? track.w : track.h;
  // The view and the map's size, so the bar follows every zoom, scroll and resize.
  const view = useEditor((s) => (s.levelId ? s.views[s.levelId] : undefined)) ?? store.view;
  const cells = useEditor(() => (axis === 'x' ? store.floor?.width : store.floor?.height)) ?? 0;
  const offset = axis === 'x' ? view.x : view.y;
  const range = scrollRange(cells * view.zoom, offset, viewLen);
  const thumb = thumbFor(range, viewLen, trackLen);
  const drag = useRef<{ from: number; pos: number; perPixel: number; range: ScrollRange } | null>(null);
  const [dragging, setDragging] = useState(false);
  const repeat = useRef<{ wait: ReturnType<typeof setTimeout>; every?: ReturnType<typeof setInterval> } | null>(null);

  const scrollTo = (pos: number, r: ScrollRange = scrollRange(cells * store.view.zoom, axis === 'x' ? store.view.x : store.view.y, viewLen)) => {
    const v = store.view;
    const p = clampPos(pos, r, viewLen);
    store.setView(axis === 'x' ? { ...v, x: -p } : { ...v, y: -p });
  };
  const scrollBy = (d: number) => {
    const v = store.view;
    const r = scrollRange(cells * v.zoom, axis === 'x' ? v.x : v.y, viewLen);
    scrollTo(r.pos + d, r);
  };
  const along = (e: { clientX: number; clientY: number }) => (axis === 'x' ? e.clientX : e.clientY);

  const stopRepeat = () => {
    if (repeat.current) {
      clearTimeout(repeat.current.wait);
      clearInterval(repeat.current.every);
    }
    repeat.current = null;
  };
  useEffect(() => stopRepeat, []);
  /** Do it once now, then again and again while the button is held. */
  const holdRepeat = (step: () => void) => {
    stopRepeat();
    step();
    const r: { wait: ReturnType<typeof setTimeout>; every?: ReturnType<typeof setInterval> } = {
      wait: setTimeout(() => {
        r.every = setInterval(step, 45);
      }, 350),
    };
    repeat.current = r;
  };

  const onThumbDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !thumb.scrollable) return;
    e.stopPropagation();
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    // The range is fixed for the whole drag, so the handle stays under the pointer.
    drag.current = { from: along(e), pos: range.pos, perPixel: thumb.perPixel, range };
    setDragging(true);
  };
  const onThumbMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) scrollTo(d.pos + (along(e) - d.from) * d.perPixel, d.range);
  };
  const onThumbUp = () => {
    drag.current = null;
    setDragging(false);
  };

  /** A click on the bar beside the handle moves one page that way (and keeps going while held). */
  const onTrackDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !thumb.scrollable) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const at = along(e) - (axis === 'x' ? rect.left : rect.top);
    const dir = at < thumb.start ? -1 : 1;
    holdRepeat(() => scrollBy(dir * viewLen * 0.8));
  };

  const onWheel = (e: React.WheelEvent) => {
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    scrollBy(e.deltaMode === 1 ? d * 30 : d);
  };

  const step = viewLen / 10;
  const [Back, Forward] = axis === 'x' ? [ChevronLeft, ChevronRight] : [ChevronUp, ChevronDown];
  const names = axis === 'x' ? ['left', 'right'] : ['up', 'down'];
  const percent = Math.round(range.max - range.min - viewLen > 0 ? ((range.pos - range.min) / (range.max - range.min - viewLen)) * 100 : 0);
  const arrow = (dir: -1 | 1, Icon: typeof Back, name: string) => (
    <button
      className="ms-arrow"
      tabIndex={-1}
      aria-label={`Move the view ${name}`}
      data-testid={`map-scroll-${axis}-${dir < 0 ? 'back' : 'forward'}`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        holdRepeat(() => scrollBy(dir * step));
      }}
      onPointerUp={stopRepeat}
      onPointerLeave={stopRepeat}
      onPointerCancel={stopRepeat}
    >
      <Icon size={12} strokeWidth={2.5} />
    </button>
  );

  return (
    <div
      className={`map-scroll map-scroll-${axis}${thumb.scrollable ? '' : ' all-in-view'}`}
      role="scrollbar"
      aria-orientation={axis === 'x' ? 'horizontal' : 'vertical'}
      aria-label={axis === 'x' ? 'Move the view left and right' : 'Move the view up and down'}
      aria-controls="map-canvas"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      data-testid={`map-scroll-${axis}`}
      onWheel={onWheel}
    >
      {arrow(-1, Back, names[0])}
      <div className="ms-track" ref={trackRef} onPointerDown={onTrackDown} onPointerUp={stopRepeat} onPointerLeave={stopRepeat} onPointerCancel={stopRepeat}>
        <div
          className={`ms-thumb${dragging ? ' dragging' : ''}`}
          data-testid={`map-scroll-${axis}-thumb`}
          data-tip={dragging ? undefined : axis === 'x' ? 'Drag to see more of the map to the left or right' : 'Drag to see more of the map above or below'}
          data-tip-side={axis === 'x' ? 'above' : 'left'}
          style={axis === 'x' ? { left: thumb.start, width: thumb.size } : { top: thumb.start, height: thumb.size }}
          onPointerDown={onThumbDown}
          onPointerMove={onThumbMove}
          onPointerUp={onThumbUp}
          onPointerCancel={onThumbUp}
        />
      </div>
      {arrow(1, Forward, names[1])}
    </div>
  );
}
