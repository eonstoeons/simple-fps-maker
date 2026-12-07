/**
 * Changing built stairs from Properties (the owner's spec 7, §13): turn them 90°, make them wider or
 * narrower, longer or shorter, choose where they go (the floor above, or a height), and move them a cell
 * at a time. Each button says what it does, or why it cannot (greyed out); each change is one undo step.
 * In the 3D view a selected staircase is also moved by dragging it with the Select tool.
 */
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Minus, Plus, RotateCcw, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { changeStairs, climbsToward, stairsShape, type StairsChange } from '../../project/stairsEdit';
import type { StairRun } from '../../project/stairs';
import type { Floor, Level } from '../../project/types';
import { stairsOptions } from '../commands';
import { editStairs } from '../stairsEdit';
import { useEditor } from '../store';
import { Field } from './controls';

export function StairsEdit({ map, floor, run }: { map: Level; floor: Floor; run: StairRun }) {
  // In the 3D view and Map + 3D (the map keeps its own ways: Turn around, Remove stairs, drawing them again).
  const mode = useEditor((s) => s.viewMode);
  const f = map.floors.indexOf(floor);
  const shape = mode === 'map' ? null : stairsShape(map, f, run);
  if (!shape) return null;
  const wall = stairsOptions().wall;
  const above = map.floors[f + 1];
  const try_ = (c: StairsChange) => changeStairs(map, f, run, c, wall);
  const btn = (id: string, c: StairsChange, does: string, icon: ReactNode, text?: string) => {
    const r = try_(c);
    return (
      <button
        className="btn"
        data-testid={`stairs-${id}`}
        disabled={!r.ok}
        data-tip={r.ok ? does : r.why}
        aria-label={does}
        onClick={() => editStairs(c)}
      >
        {icon}
        {text}
      </button>
    );
  };
  const aboveTop = above ? try_({ top: 'above' }) : null;
  const toAbove = aboveTop?.ok ? aboveTop.shape.top : null;
  const heights: number[] = [];
  for (let h = shape.base + 1; h <= Math.max(shape.base + 24, shape.top); h++) heights.push(h);
  const goes = shape.top === toAbove ? 'above' : String(shape.top);
  return (
    <section className="prop-section" data-testid="stairs-edit">
      <p className="prop-summary">
        {shape.width} wide, {shape.length} long, climbing {climbsToward(shape)}
      </p>
      <Field plain label="Turn 90°" hint="A quarter turn about the bottom stair.">
        <div className="prop-row-buttons">
          {btn('turn-left', { turn: -1 }, 'Turn the stairs 90° left', <RotateCcw size={14} />, ' Left')}
          {btn('turn-right', { turn: 1 }, 'Turn the stairs 90° right', <RotateCw size={14} />, ' Right')}
        </div>
      </Field>
      <Field plain label="Width" hint="Cells side by side (1 to 4).">
        <div className="prop-row-buttons">
          {btn('width-less', { width: shape.width - 1 }, 'Make the stairs one cell narrower', <Minus size={14} />)}
          <span className="prop-readout" data-testid="stairs-width">
            {shape.width}
          </span>
          {btn('width-more', { width: shape.width + 1 }, 'Make the stairs one cell wider', <Plus size={14} />)}
        </div>
      </Field>
      <Field plain label="Stairs" hint="How many stairs, one per cell: fewer make them steeper (never steeper than a player can climb).">
        <div className="prop-row-buttons">
          {btn('length-less', { length: shape.length - 1 }, 'One stair fewer (steeper)', <Minus size={14} />)}
          <span className="prop-readout" data-testid="stairs-length">
            {shape.length}
          </span>
          {btn('length-more', { length: shape.length + 1 }, 'One stair more (gentler)', <Plus size={14} />)}
        </div>
      </Field>
      <Field label="Goes to" hint="The floor above (they open it where they come up), or a height on this floor.">
        <select
          className="select"
          value={goes}
          data-testid="stairs-goes"
          onChange={(e) => editStairs({ top: e.target.value === 'above' ? 'above' : Number(e.target.value) })}
        >
          {above && (
            <option value="above" disabled={toAbove === null}>
              {above.name}
              {toAbove === null ? ' (no floor over them there)' : ''}
            </option>
          )}
          {heights
            .filter((h) => h !== toAbove || goes !== 'above')
            .map((h) => (
              <option key={h} value={h}>
                Height {h}
              </option>
            ))}
        </select>
      </Field>
      <Field plain label="Move" hint="One cell at a time (north is up on the map). In 3D, drag the selected stairs with the Select tool.">
        <div className="prop-row-buttons">
          {btn('move-west', { move: { x: -1, y: 0 } }, 'Move the stairs one cell west', <ArrowLeft size={14} />)}
          {btn('move-north', { move: { x: 0, y: -1 } }, 'Move the stairs one cell north', <ArrowUp size={14} />)}
          {btn('move-south', { move: { x: 0, y: 1 } }, 'Move the stairs one cell south', <ArrowDown size={14} />)}
          {btn('move-east', { move: { x: 1, y: 0 } }, 'Move the stairs one cell east', <ArrowRight size={14} />)}
        </div>
      </Field>
    </section>
  );
}
