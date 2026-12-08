/** The bar above the map: the active tool's name, a hint, and its options. */
import { Eraser, Focus, Grid3x3, Layers, Layers2, Maximize, Mountain, TriangleAlert, ZoomIn, ZoomOut } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { store, useEditor } from '../store';
import { toolInfo } from '../tools';
import { Segmented, Stepper } from './controls';
import { TexturePicker } from './TexturePicker';
import { commands } from '../commands';
import { deleteHere } from '../view3d/build';
import { PLACEABLE, thingInfo } from '../../project/things';
import { getRoomPreset, ROOM_PRESET_GROUPS, ROOM_PRESETS } from '../../project/presets';
import { ArtThumb } from './ArtThumb';
import { SpriteThumb } from './SpriteThumb';
import { CheckpointPic } from './CheckpointPic';
import { CheckpointButtons, CheckpointOrderNote, ProjectRespawnSelect } from './CheckpointPanel';

function Opt({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="opt">
      <span className="opt-label">{label}</span>
      {children}
    </div>
  );
}

const SIZES = [1, 2, 3, 5].map((v) => ({ value: v, label: String(v), tip: `${v} × ${v} brush` }));
const WIDTHS = [1, 2, 3, 4].map((v) => ({ value: v, label: String(v) }));

export function ToolOptionsBar() {
  const tool = useEditor((s) => s.tool);
  const brush = useEditor((s) => s.brush);
  const o = useEditor((s) => s.options);
  const selCount = useEditor((s) => s.selection.cells.length + s.selection.things.length);
  const info = toolInfo(tool);
  const setB = store.setBrush.bind(store);
  const setO = store.setOptions.bind(store);
  // The Stairs tool's extras stay folded away: dragging works without them. When one is changed, the button says so.
  const [stairsMore, setStairsMore] = useState(false);
  const stairsChanges = [
    o.stairsMode !== 'steps' && o.stairsDirection === 'up' ? 'up' : o.stairsMode !== 'steps' && o.stairsDirection === 'down' ? 'down' : '',
    o.stairsStep === 2 ? 'tall steps' : '',
    o.stairsWidth > 1 ? `${o.stairsWidth} wide` : '',
  ].filter(Boolean);

  let opts: ReactNode = null;
  switch (tool) {
    case 'select':
      opts = selCount ? (
        <>
          <span className="opt-note">{selCount} selected</span>
          <button className="mini-btn" onClick={() => commands.paintSelection('wall')}>
            Make wall
          </button>
          <button className="mini-btn" onClick={() => commands.paintSelection('floor')}>
            Make floor
          </button>
          <button className="mini-btn danger" onClick={() => deleteHere()}>
            <Eraser size={13} /> Erase
          </button>
        </>
      ) : null;
      break;
    case 'room':
      opts = (
        <>
          <Opt label="Style">
            <select
              className="select"
              value={o.roomPreset}
              data-testid="opt-room-style"
              data-tip={
                getRoomPreset(o.roomPreset)?.description ?? 'A plain room with the textures beside. Or choose a style: its textures, light and furniture.'
              }
              onChange={(e) => {
                const p = getRoomPreset(e.target.value);
                setO({ roomPreset: p?.id ?? '' });
                if (p) setB({ wall: p.wall, floor: p.floor, ceiling: p.ceiling });
              }}
            >
              <option value="">Plain room</option>
              {/* Nearly 200 styles: listed under their groups (Modern, Industrial, Sci-fi…), A to Z in each. */}
              {ROOM_PRESET_GROUPS.map((g) => (
                <optgroup key={g} label={g}>
                  {ROOM_PRESETS.filter((p) => p.group === g)
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </Opt>
          <Opt label="Walls">
            <TexturePicker compact use="wall" value={brush.wall} onChange={(wall) => setB({ wall })} testId="opt-wall" />
          </Opt>
          <Opt label="Floor">
            <TexturePicker compact use="floor" value={brush.floor} onChange={(floor) => setB({ floor })} testId="opt-floor" />
          </Opt>
          <Opt label="Ceiling">
            <TexturePicker compact use="ceiling" value={brush.ceiling} onChange={(ceiling) => setB({ ceiling })} />
          </Opt>
          <Opt label="Floor height">
            <Stepper value={o.roomFloorHeight} min={-32} max={64} onChange={(v) => setO({ roomFloorHeight: v })} testId="opt-room-floor" />
          </Opt>
          <Opt label="Room height">
            <Stepper value={o.roomCeilingHeight} min={6} max={64} onChange={(v) => setO({ roomCeilingHeight: v })} />
          </Opt>
        </>
      );
      break;
    case 'corridor':
      opts = (
        <>
          <Opt label="Walls">
            <TexturePicker compact use="wall" value={brush.wall} onChange={(wall) => setB({ wall })} />
          </Opt>
          <Opt label="Floor">
            <TexturePicker compact use="floor" value={brush.floor} onChange={(floor) => setB({ floor })} />
          </Opt>
          <Opt label="Ceiling">
            <TexturePicker compact use="ceiling" value={brush.ceiling} onChange={(ceiling) => setB({ ceiling })} />
          </Opt>
          <Opt label="Width">
            <Segmented value={o.corridorWidth} options={WIDTHS} onChange={(corridorWidth) => setO({ corridorWidth })} testId="opt-corridor-width" />
          </Opt>
          <Opt label="Turn">
            <Segmented
              value={o.corridorBend}
              options={[
                { value: 'horizontal-first', label: '→ then ↓', tip: 'Go sideways first, then up or down' },
                { value: 'vertical-first', label: '↓ then →', tip: 'Go up or down first, then sideways' },
              ]}
              onChange={(corridorBend) => setO({ corridorBend })}
            />
          </Opt>
        </>
      );
      break;
    case 'stairs':
      opts = (
        <>
          <Opt label="Build">
            <Segmented
              value={o.stairsMode}
              options={[
                {
                  value: 'drag',
                  label: 'Drag a staircase',
                  tip: 'Drag from where the stairs start to where they end and let go: the whole staircase at once.',
                },
                {
                  value: 'steps',
                  label: 'One step at a time',
                  tip: 'Click to put down a step. Click in front of the top step for the next one, one higher; or drag from the top step to add a step a cell.',
                },
              ]}
              onChange={(stairsMode) => setO({ stairsMode })}
              testId="opt-stairs-mode"
            />
          </Opt>
          <Opt label="Steps">
            <TexturePicker compact use="step" value={brush.step} onChange={(step) => setB({ step })} />
          </Opt>
          <Opt label="Floor">
            <TexturePicker compact use="floor" value={brush.floor} onChange={(floor) => setB({ floor })} />
          </Opt>
          <Opt label="Side walls">
            <TexturePicker compact use="wall" value={brush.wall} onChange={(wall) => setB({ wall })} />
          </Opt>
          <button
            className={`mini-btn${stairsMore ? ' on' : ''}`}
            aria-expanded={stairsMore}
            data-testid="opt-stairs-more"
            data-tip="Optional: direction, step height and width. The stairs work without them: drag and let go."
            onClick={() => setStairsMore(!stairsMore)}
          >
            {stairsMore ? 'Fewer options' : `Optional${stairsChanges.length ? `: ${stairsChanges.join(', ')}` : '…'}`}
          </button>
          {stairsMore && (
            <>
              {o.stairsMode !== 'steps' && (
                <Opt label="Direction">
                  <Segmented
                    value={o.stairsDirection === 'next-floor' ? 'auto' : o.stairsDirection}
                    options={[
                      {
                        value: 'auto',
                        label: 'Auto',
                        tip: 'Fit themselves: up or down to a room at another height where you let go, up to the floor above when it has floor there, or else down to the floor below (the way you drag is the way down). Otherwise one stair up per cell.',
                      },
                      { value: 'up', label: 'Up', tip: 'One stair up per cell (they still meet a room at another height). Never to the floor above.' },
                      { value: 'down', label: 'Down', tip: 'One stair down per cell (they still meet a room at another height).' },
                    ]}
                    onChange={(stairsDirection) => setO({ stairsDirection })}
                    testId="opt-stairs-dir"
                  />
                </Opt>
              )}
              <Opt label="Step height">
                <Segmented
                  value={o.stairsStep}
                  options={[
                    { value: 1, label: 'Low', tip: '1 height step per stair: gentle, more stairs' },
                    { value: 2, label: 'Tall', tip: '2 height steps per stair: steep, fewer stairs' },
                  ]}
                  onChange={(stairsStep) => setO({ stairsStep })}
                  testId="opt-stairs-step"
                />
              </Opt>
              <Opt label="Width">
                <Segmented value={o.stairsWidth} options={WIDTHS} onChange={(stairsWidth) => setO({ stairsWidth })} testId="opt-stairs-width" />
              </Opt>
            </>
          )}
        </>
      );
      break;
    case 'door':
      opts = (
        <>
          <Opt label="Door">
            <TexturePicker compact use="door" value={brush.door} onChange={(door) => setB({ door })} />
          </Opt>
          <Opt label="Needs key">
            <Segmented
              value={o.doorKey}
              options={[
                { value: 'none', label: 'None', tip: 'No key. Click a door that is already there to take its key away.' },
                { value: 'red', label: <span className="key-dot red">Red</span>, tip: 'Click a door that is already there to give it the red key.' },
                { value: 'blue', label: <span className="key-dot blue">Blue</span>, tip: 'Click a door that is already there to give it the blue key.' },
                {
                  value: 'yellow',
                  label: <span className="key-dot yellow">Yellow</span>,
                  tip: 'Click a door that is already there to give it the yellow key.',
                },
              ]}
              onChange={(doorKey) => setO({ doorKey })}
            />
          </Opt>
        </>
      );
      break;
    case 'window':
      opts = (
        <>
          <Opt label="Size">
            <Segmented
              value={o.windowSize}
              testId="opt-window-size"
              options={[
                { value: 'small', label: 'Small', tip: 'A small window at eye height' },
                { value: 'large', label: 'Large', tip: 'A taller window' },
              ]}
              onChange={(windowSize) => setO({ windowSize })}
            />
          </Opt>
        </>
      );
      break;
    case 'wall':
      opts = (
        <>
          <Opt label="Wall">
            <TexturePicker use="wall" value={brush.wall} onChange={(wall) => setB({ wall })} testId="opt-wall-brush" />
          </Opt>
          <Opt label="Brush">
            <Segmented value={brush.size} options={SIZES} onChange={(size) => setB({ size })} />
          </Opt>
        </>
      );
      break;
    case 'floor':
      opts = (
        <>
          <Opt label="Floor">
            <TexturePicker use="floor" value={brush.floor} onChange={(floor) => setB({ floor })} />
          </Opt>
          <Opt label="New ceilings">
            <TexturePicker compact use="ceiling" value={brush.ceiling} onChange={(ceiling) => setB({ ceiling })} />
          </Opt>
          <Opt label="Brush">
            <Segmented value={brush.size} options={SIZES} onChange={(size) => setB({ size })} />
          </Opt>
        </>
      );
      break;
    case 'ceiling':
      opts = (
        <>
          <Opt label="Ceiling">
            <TexturePicker use="ceiling" value={brush.ceiling} onChange={(ceiling) => setB({ ceiling })} />
          </Opt>
          <Opt label="Brush">
            <Segmented value={brush.size} options={SIZES} onChange={(size) => setB({ size })} />
          </Opt>
        </>
      );
      break;
    case 'fill':
      opts = (
        <>
          <Opt label="Fill">
            <Segmented
              value={o.fillLayer}
              options={[
                { value: 'floor', label: 'Floors' },
                { value: 'wall', label: 'Walls' },
                { value: 'ceiling', label: 'Ceilings' },
              ]}
              onChange={(fillLayer) => setO({ fillLayer })}
              testId="opt-fill-layer"
            />
          </Opt>
          <Opt label="With">
            {o.fillLayer === 'wall' ? (
              <TexturePicker use="wall" value={brush.wall} onChange={(wall) => setB({ wall })} />
            ) : o.fillLayer === 'ceiling' ? (
              <TexturePicker use="ceiling" value={brush.ceiling} onChange={(ceiling) => setB({ ceiling })} />
            ) : (
              <TexturePicker use="floor" value={brush.floor} onChange={(floor) => setB({ floor })} />
            )}
          </Opt>
        </>
      );
      break;
    case 'thing':
      opts =
        brush.thing === 'decoration' ? (
          <Opt label="Decoration">
            <span className="thing-pick on deco-thumb" data-tip="Pick another in the Decorations tab">
              <ArtThumb id={brush.art ?? ''} size={24} />
            </span>
          </Opt>
        ) : (
          <Opt label="Object">
            <div className="thing-picks" role="radiogroup" aria-label="Object to place">
              {/* Only the group the chosen object is in (enemies, weapons or objects), so the bar stays short. */}
              {PLACEABLE.filter((t) => t.tab === thingInfo(brush.thing).tab).map((t) => (
                <button
                  key={t.type}
                  role="radio"
                  aria-checked={brush.thing === t.type}
                  aria-label={t.name}
                  className={`thing-pick${brush.thing === t.type ? ' on' : ''}`}
                  data-tip={t.name}
                  data-testid={`pick-${t.type}`}
                  onClick={() => setB({ thing: t.type as typeof brush.thing })}
                >
                  {t.type === 'checkpoint' ? <CheckpointPic size={24} /> : <SpriteThumb id={t.sprite} size={24} />}
                </button>
              ))}
            </div>
          </Opt>
        );
      // CKGEN (Part 8, Block 7): placing checkpoints: the checkpoint buttons and how they are numbered, at hand.
      if (brush.thing === 'checkpoint')
        opts = (
          <>
            {opts}
            <CheckpointButtons compact />
            <ProjectRespawnSelect />
            <CheckpointOrderNote compact />
          </>
        );
      break;
    case 'erase':
      opts = (
        <Opt label="Brush">
          <Segmented value={brush.size} options={SIZES} onChange={(size) => setB({ size })} />
        </Opt>
      );
      break;
    default:
      opts = null;
  }

  return (
    <div className="tool-options" data-testid="tool-options">
      <div className="tool-title">
        <span className="tool-name">{info.name}</span>
        <kbd>{info.key}</kbd>
      </div>
      <div className="tool-opts">{opts ?? <span className="tool-hint">{info.hint}</span>}</div>
      {opts && (
        <span className="tool-hint-icon" data-tip={info.hint}>
          ?
        </span>
      )}
    </div>
  );
}

export function ViewControls() {
  const zoom = useEditor((s) => (s.levelId && s.views[s.levelId]?.zoom) || 20);
  // One button, two jobs in turn: fit what is drawn, then the whole map. It always says which comes next.
  const nextFit = useEditor(() => store.nextFit());
  const fitTip = nextFit === 'drawn' ? "Fit what's drawn in view. Press again for the whole map." : 'Show the whole map';
  const layers = useEditor((s) => s.layers);
  const rightErase = useEditor((s) => s.settings.rightErase);
  const toggle = (k: keyof typeof layers, icon: ReactNode, tip: string, key?: string) => (
    <button
      className={`vc-btn${layers[k] !== false ? ' on' : ''}`}
      aria-pressed={layers[k] !== false}
      data-testid={`layer-${k}`}
      data-tip={tip}
      data-key={key}
      data-tip-side="above"
      onClick={() => store.toggleLayer(k)}
    >
      {icon}
    </button>
  );
  return (
    <div className="view-controls" data-testid="view-controls">
      <button className="vc-btn" data-tip="Zoom out" data-key="−" data-tip-side="above" onClick={() => store.zoomAt(1 / 1.25)}>
        <ZoomOut size={15} />
      </button>
      <span className="vc-zoom">{Math.round((zoom / 20) * 100)}%</span>
      <button className="vc-btn" data-tip="Zoom in" data-key="+" data-tip-side="above" onClick={() => store.zoomAt(1.25)}>
        <ZoomIn size={15} />
      </button>
      <button
        className="vc-btn"
        data-testid="view-fit"
        data-fit={nextFit}
        aria-label={nextFit === 'drawn' ? "Fit what's drawn in view" : 'Show the whole map'}
        data-tip={fitTip}
        data-key="0"
        data-tip-side="above"
        onClick={() => store.toggleFit()}
      >
        {nextFit === 'drawn' ? <Focus size={15} /> : <Maximize size={15} />}
      </button>
      <span className="vc-sep" />
      {toggle('grid', <Grid3x3 size={15} />, 'Show the grid', 'Shift+G')}
      {toggle('heights', <Mountain size={15} />, 'Show floor heights (ceiling heights in ceiling view)', 'Shift+H')}
      {toggle('ceilings', <Layers size={15} />, 'Show ceilings instead of floors', 'Shift+C')}
      {toggle('below', <Layers2 size={15} />, 'Show floor below: its rooms outlined in blue and its stairs in violet, over this floor')}
      {toggle('problems', <TriangleAlert size={15} />, 'Mark problem areas on the map')}
      <span className="vc-sep" />
      <button
        className={`vc-btn${rightErase ? ' on' : ''}`}
        aria-pressed={rightErase}
        aria-label="Right-click erase"
        data-testid="right-erase"
        data-tip={
          rightErase
            ? 'Right-click erase is on: hold the right mouse button and drag to erase cells (Shift + right-click for the menu). Click to turn it off.'
            : 'Right-click erase: turn on to erase cells by holding the right mouse button and dragging. Off: right-click opens the menu.'
        }
        data-tip-side="above"
        onClick={() => store.updateSettings({ rightErase: !rightErase })}
      >
        <Eraser size={15} />
      </button>
    </div>
  );
}
